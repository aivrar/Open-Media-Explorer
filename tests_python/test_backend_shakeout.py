from __future__ import annotations

import json
import socket
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import worldmedia_packs as packs
from tests_python.test_backup import BackupTestCase, DATA, favorite
from tests_python.test_catalog import FIXTURES, FakeClock, FakeConnector, response
from tests_python.test_packs import archive, playlist
from tests_python.test_station_images import png
from worldmedia_catalog import BoundedFetcher, CatalogError, CatalogService, parse_podcast_feed
from worldmedia_media import MediaError, MediaRegistry, SafeConnector, Upstream, _RelayResponse
from worldmedia_runtime import PROFILE_TRANSFER_EXTRA_FILENAME
from worldmedia_security import ApiError
from worldmedia_station_images import StationImages


class ProfileAndPackTests(BackupTestCase):
    def test_opaque_extra_preferences_are_private_and_recognized_fields_survive(self):
        self.write_profile([favorite()])
        fields = {
            "worldmedia.uiLayout.v1": '{"dock":"left"}',
            "worldmedia.favgroups.v1": '{"groups":[]}',
            "worldmedia.filmoverrides.v1": '{"private":"details"}',
            "worldmedia.computerFolderViews.v1": '{"private":"folder"}',
            "future": {"data": ["private", 1, True, None]},
            "worldmedia.jobs.v1": "old jobs",
        }
        (self.state / PROFILE_TRANSFER_EXTRA_FILENAME).write_text(
            json.dumps({"version": 1, "values": fields}), encoding="utf-8",
        )
        _, backup = self.backup()
        saved = json.loads(backup.read(DATA + PROFILE_TRANSFER_EXTRA_FILENAME))
        del fields["worldmedia.jobs.v1"]
        self.assertEqual(saved["values"], fields)
        public = packs._pack_profile(self.paths)
        self.assertEqual(set(public), {"worldmedia.favorites.v1", "worldmedia.favgroups.v1"})
        self.assertEqual(public["worldmedia.favgroups.v1"], fields["worldmedia.favgroups.v1"])

    def test_pack_rollback_continues_after_one_locked_image(self):
        images = StationImages(self.paths.state_root)
        unlink = images._unlink
        attempted = []

        def locked_first(folder, name):
            attempted.append(name)
            if len(attempted) == 1:
                raise ApiError(500, "STATION_IMAGE_NOT_REMOVED", "locked")
            return unlink(folder, name)

        with mock.patch.object(images, "_unlink", locked_first), self.assertRaisesRegex(RuntimeError, "commit failed"):
            with images.import_batch() as save:
                for station_id in ("one", "two", "three"):
                    save(station_id, png(), station_id=station_id)
                raise RuntimeError("commit failed")
        self.assertEqual(len(attempted), 3)
        self.assertEqual([path.name for path in images.folder.iterdir()], [attempted[0]])

    def test_failed_second_picture_rolls_back_first_and_leaves_playlists_untouched(self):
        images = StationImages(self.paths.state_root)
        images.save("Existing", png(), station_id="existing")
        original = images.listing()["images"]
        desc = playlist()
        rows = [favorite(id=f"radio:{i}", stream_url=f"https://example.org/{i}", title=f"FM {i}",
                         image="images/one.png") for i in range(2)]
        data = archive({"playlists": [desc], "favorites": rows}, [
            (desc["file"], "#EXTM3U\n#EXTINF:-1,New\nhttps://example.org/radio\n"), ("images/one.png", png()),
        ])
        save = images.save
        calls = []

        def fail_second(*args, **kwargs):
            calls.append(kwargs["station_id"])
            if len(calls) == 2:
                raise ApiError(500, "STATION_IMAGE_NOT_SAVED", "disk full")
            return save(*args, **kwargs)

        with mock.patch.object(images, "save", fail_second), mock.patch.object(self.store, "_save") as commit:
            with self.assertRaisesRegex(ApiError, "disk full"):
                packs.import_pack(data, self.store, images)
            commit.assert_not_called()
        self.assertEqual(self.store.list(), [])
        self.assertEqual(images.listing()["images"], original)
        with mock.patch.object(self.store, "_save", side_effect=OSError("playlist write failed")):
            with self.assertRaises(OSError):
                packs.import_pack(data, self.store, images)
        self.assertEqual(images.listing()["images"], original)
        result = packs.import_pack(data, self.store, images)
        self.assertEqual(result["summary"]["images"], 2)
        self.assertEqual(len(self.store.list()), 1)


class CatalogAndRegistrationTests(unittest.TestCase):
    url = "https://feeds.example.test/show.xml"

    def test_unrecognized_xml_encoding_returns_feed_error_and_stale_cache(self):
        malformed = b'<?xml version="1.0" encoding="unknown-feed-encoding"?><rss><channel/></rss>'
        with self.assertRaises(CatalogError) as caught:
            parse_podcast_feed(malformed, self.url)
        self.assertEqual(caught.exception.code, "FEED_XML_INVALID")
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        clock = FakeClock()
        connector = FakeConnector({self.url: [
            response(200, (FIXTURES / "podcast-rss.xml").read_bytes(), "application/rss+xml"),
            response(200, malformed, "application/rss+xml"),
        ]})
        service = CatalogService(root, connector=connector, clock=clock)
        self.addCleanup(service.shutdown)
        saved = service.resolve_feed({"url": self.url})
        clock.advance(1801)
        result = service.resolve_feed({"url": self.url})
        self.assertEqual(result["cache"]["state"], "stale")
        self.assertEqual(result["cache"]["reason"], "FEED_XML_INVALID")
        self.assertEqual(result["items"], saved["items"])

    def test_https_rebudgets_after_tcp_tls_send_and_headers(self):
        clock = FakeClock()
        clock.value = 0
        context = mock.Mock()
        connector = SafeConnector(ssl_context=context, resolver=lambda host, port: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port)),
        ])
        client, server = socket.socketpair()
        self.addCleanup(client.close)
        self.addCleanup(server.close)
        stream = mock.Mock(wraps=client)
        budgets = {}

        def dial(address, timeout):
            budgets["tcp"] = timeout
            clock.advance(.08)
            return stream

        def wrap(sock, **kwargs):
            budgets["wrap"] = sock.gettimeout()
            clock.advance(.01)
            return sock

        def handshake():
            budgets["handshake"] = stream.gettimeout()
            clock.advance(.02)

        def send(data):
            budgets["send"] = stream.gettimeout()
            clock.advance(.01)
            server.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\n")

        def receive(buffer):
            if "headers" not in budgets:
                budgets["headers"] = stream.gettimeout()
                size = client.recv_into(buffer)
                clock.advance(.01)
                server.sendall(b"OK")
                return size
            budgets["body"] = stream.gettimeout()
            return client.recv_into(buffer)

        context.wrap_socket.side_effect = wrap
        stream.do_handshake = handshake
        stream.sendall.side_effect = send
        stream.recv_into.side_effect = receive
        with mock.patch("worldmedia_catalog_cache.MAX_UPSTREAM_SECONDS", .15), \
                mock.patch("worldmedia_media.socket.create_connection", side_effect=dial):
            fetched = BoundedFetcher(connector, clock=clock).fetch(
                self.url, accept="text/plain", allowed_types=["text/plain"],
            )
        self.assertEqual(fetched.data, b"OK")
        for phase, expected in dict(tcp=.15, wrap=.07, handshake=.06, send=.04, headers=.03, body=.02).items():
            self.assertAlmostEqual(budgets[phase], expected, delta=.001, msg=phase)

    def test_expired_tcp_budget_never_starts_tls(self):
        clock = FakeClock()
        context = mock.Mock()
        connector = SafeConnector(ssl_context=context, resolver=lambda host, port: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port)),
        ])
        stream = mock.Mock()

        def dial(address, timeout):
            clock.advance(timeout + .001)
            return stream

        with mock.patch("worldmedia_catalog_cache.MAX_UPSTREAM_SECONDS", .15), \
                mock.patch("worldmedia_media.socket.create_connection", side_effect=dial), \
                self.assertRaises(CatalogError) as caught:
            BoundedFetcher(connector, clock=clock).fetch(self.url, accept="text/plain", allowed_types=["text/plain"])
        self.assertEqual(caught.exception.code, "CATALOG_TOTAL_TIMEOUT")
        context.wrap_socket.assert_not_called()
        stream.close.assert_called_once()

    def test_remaining_deadline_caps_every_socket_read(self):
        clock = FakeClock()
        stream = mock.Mock()
        stream.gettimeout.return_value = 10
        reply = response(200, b"", "text/plain")
        reply.read = mock.Mock(side_effect=AssertionError("buffered read"))
        chunks = iter([b"one", b"two", b""])

        def read_one(size):
            chunk = next(chunks)
            clock.advance(12)
            return chunk

        reply.read1 = read_one
        connector = mock.Mock()
        connector.open.return_value = Upstream(reply, mock.Mock(), self.url, stream)
        with self.assertRaises(CatalogError) as caught:
            BoundedFetcher(connector, clock=clock).fetch(self.url, accept="text/plain", allowed_types=["text/plain"])
        self.assertEqual(caught.exception.code, "CATALOG_TOTAL_TIMEOUT")
        self.assertEqual(stream.settimeout.call_args_list, [mock.call(10), mock.call(10), mock.call(6)])

    def test_stalled_or_trickling_chunk_header_is_interrupted(self):
        for cancelled in (True, False):
            with self.subTest(cancelled=cancelled), mock.patch(
                    "worldmedia_catalog_cache.MAX_UPSTREAM_SECONDS", 2 if cancelled else 0.15):
                client, server = socket.socketpair()
                self.addCleanup(client.close)
                self.addCleanup(server.close)
                client.settimeout(2)
                server.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n")
                reply = _RelayResponse(client)
                reply.begin()
                connector = mock.Mock()
                connector.open.return_value = Upstream(reply, mock.Mock(), self.url, client)
                cancel = threading.Event()
                done = threading.Event()

                def send():
                    for _ in range(60):
                        if done.wait(0.01):
                            return
                        if cancelled:
                            cancel.set()
                            return
                        try:
                            server.sendall(b"1")
                        except OSError:
                            return

                sender = threading.Thread(target=send, daemon=True)
                sender.start()
                started = time.monotonic()
                try:
                    with self.assertRaises(CatalogError) as caught:
                        BoundedFetcher(connector, cancel=cancel).fetch(
                            self.url, accept="text/plain", allowed_types=["text/plain"],
                        )
                    self.assertLess(time.monotonic() - started, 1)
                    self.assertEqual(caught.exception.code, "CATALOG_CANCELLED" if cancelled else "CATALOG_TOTAL_TIMEOUT")
                finally:
                    done.set()
                    sender.join(1)

    def test_invalid_registration_types_have_field_specific_bad_requests(self):
        registry = MediaRegistry()
        payload = {"item_id": "example", "url": self.url, "delivery": "live", "media_type": "audio"}
        for name, code in (("delivery", "INVALID_MEDIA_DELIVERY"), ("media_type", "INVALID_MEDIA_TYPE"),
                           ("recording_kind", "INVALID_RECORDING_KIND")):
            for value in ([], {}, None, 12, False):
                with self.subTest(name=name, value=value), self.assertRaises(MediaError) as caught:
                    registry.register({**payload, name: value})
                self.assertEqual((caught.exception.status, caught.exception.code), (400, code))
