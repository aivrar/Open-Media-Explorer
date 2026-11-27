from contextlib import closing, contextmanager
from email.message import Message
import http.client
import io
import json
import os
from pathlib import Path
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest import mock

import worldmedia_server
from worldmedia_computer import ComputerFolders
from worldmedia_computer_art import ComputerArt
from worldmedia_computer_library import _absolute_disk_path, _file_id
from worldmedia_computer_media import MAX_TOKENS, MEDIA_CHUNK_SIZE, TOKEN_TTL, ComputerMedia, media_mime, media_range


def link_directory(link, target):
    if os.name == "nt":
        import _winapi

        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


class ComputerMediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        cls.addClassCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        cls.addClassCleanup(thread.join, 5)
        cls.addClassCleanup(server.shutdown)
        cls.port = server.server_port
        cls.origin = f"http://127.0.0.1:{cls.port}"

    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.folder = self.root / "Private Collection"
        self.folder.mkdir()
        self.folders = ComputerFolders(self.root / "state" / "computer-folders.json")
        self.saved = self.folders.add(str(self.folder))
        self.track = self.folder / "Björk ♫.wav"
        self.data = bytes(range(10))
        self.track.write_bytes(self.data)
        self.identity = self.index(self.track, container="wav", acodec="pcm_s16le", duration=12.5)
        self.now = 0
        self.media = ComputerMedia(clock=lambda: self.now)
        self.ffmpeg = mock.Mock(side_effect=self.render)
        self.art = ComputerArt(self.root / "cache" / "computer-art", ffmpeg=lambda: "ffmpeg", runner=self.ffmpeg)
        self.enterContext(mock.patch.multiple(worldmedia_server, COMPUTER_FOLDERS=self.folders,
                                              COMPUTER_ART=self.art, COMPUTER_MEDIA=self.media))
        self.enterContext(mock.patch.object(worldmedia_server, "rate_limit", return_value=True))
        self.addCleanup(self.art.shutdown)
        self.auth = {"X-WorldMedia-Token": worldmedia_server.SESSION_TOKEN}
        self.mutation = {**self.auth, "Origin": self.origin, "Content-Type": "application/json"}

    def index(self, path, **fields):
        identity = _file_id(str(path))
        entry = {"id": identity, "folder": self.saved["id"], "rel": path.relative_to(self.folder).as_posix(),
                 "ext": "wav", "kind": "audio", **fields}
        self.folders.library.load()
        with self.folders.library._lock:
            self.folders.library._items[identity] = entry
        return identity

    @staticmethod
    def render(command, **kwargs):
        Path(command[-1]).write_bytes(b"\xff\xd8\xff\xd9")
        return True

    def request(self, method, url, headers=None, body=None):
        with closing(http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)) as connection:
            if isinstance(headers, list):
                connection.putrequest(method, url)
                for key, value in headers:
                    connection.putheader(key, value)
                connection.endheaders()
            else:
                connection.request(method, url, body, headers or {})
            response = connection.getresponse()
            return response.status, response.headers, response.read()

    def play(self, identity=None, headers=None):
        status, _, body = self.request("POST", "/api/v1/computer/play",
                                       self.mutation if headers is None else headers,
                                       json.dumps({"id": self.identity if identity is None else identity}))
        return status, json.loads(body)

    def url(self, identity=None):
        status, result = self.play(identity)
        self.assertEqual(status, 200, result)
        return result["data"]["url"]

    def test_play_url_binding_metadata_and_separate_tokens(self):
        status, payload = self.play()
        self.assertEqual(status, 200)
        answer = payload["data"]
        self.assertRegex(answer["url"], r"^/api/v1/computer/media/[0-9a-f]{64}$")
        self.assertEqual(answer, {"url": answer["url"], "mime": "audio/wav", "size": 10, "kind": "audio",
                                  "container": "wav", "vcodec": None, "acodec": "pcm_s16le", "duration": 12.5})
        another_url = self.url(self.identity.upper())
        self.assertNotEqual(another_url, answer["url"])
        other = self.folder / "Other.wav"
        other.write_bytes(b"other track")
        other_url = self.url(self.index(other))
        for url, data in ((answer["url"], self.data), (another_url, self.data), (other_url, b"other track")):
            status, _, content = self.request("GET", url)
            self.assertEqual((status, content), (200, data))

    def test_tokens_expire_twelve_hours_after_the_last_use(self):
        used = self.url()
        unused = self.url()
        self.now = TOKEN_TTL - 1
        with self.media.open(self.folders, used.split("/")[-1]) as (handle, _, _):
            self.assertEqual(handle.read(), self.data)
        self.now = TOKEN_TTL
        self.assertEqual(self.request("GET", unused)[0], 404)
        self.now = TOKEN_TTL * 2 - 1
        self.assertEqual(self.request("GET", used)[0], 404)

    def test_cap_evicts_least_recently_used_and_preserves_active_tokens(self):
        self.assertEqual(MAX_TOKENS, 64)
        urls = [self.media.register(self.folders, self.identity)["url"] for _ in range(64)]
        self.assertEqual(self.request("HEAD", urls[0])[0], 200)
        with self.media.open(self.folders, urls[1].split("/")[-1]):
            self.url()
            self.assertEqual(self.request("HEAD", urls[2])[0], 404)
            self.assertEqual(self.request("HEAD", urls[1])[0], 200)
        self.assertEqual(self.request("HEAD", urls[0])[0], 200)
        self.assertEqual(len(self.media._tokens), 64)

    def test_play_refusals_and_rechecks_after_removal(self):
        url = self.url()
        self.assertEqual(self.play("a" * 24)[0], 404)
        self.assertEqual(self.play("not-an-id")[0], 404)
        self.assertEqual(self.play(headers={"Content-Type": "application/json", "Origin": self.origin})[0], 403)
        self.assertEqual(self.play(headers={**self.mutation, "Origin": "https://example.com"})[0], 403)
        self.assertEqual(self.play(headers={**self.mutation, "Host": "example.com"})[0], 403)
        self.assertEqual(self.play(headers=self.auth)[0], 403)
        self.track.unlink()
        status, payload = self.play()
        self.assertEqual((status, payload["error"]["message"]), (404, "That file is no longer there."))
        self.assertEqual(self.request("GET", url)[0], 404)
        self.folder.rmdir()
        status, payload = self.play()
        self.assertEqual((status, payload["error"]["message"]), (409, "That folder is not connected."))
        self.folder.mkdir()
        self.track.write_bytes(self.data)
        self.assertEqual(self.request("GET", url)[0], 200)
        self.folders.remove(self.saved["id"])
        self.assertEqual(self.request("GET", url)[0], 404)
        self.assertEqual(self.play()[0], 404)

    def test_media_range_forms_and_head(self):
        url = self.url()
        cases = (
            (None, 200, None, self.data),
            ("bytes=2-5", 206, "bytes 2-5/10", self.data[2:6]),
            ("bytes=8-", 206, "bytes 8-9/10", self.data[8:]),
            ("bytes=-3", 206, "bytes 7-9/10", self.data[7:]),
            ("bytes=9-100", 206, "bytes 9-9/10", self.data[9:]),
            ("bytes=-100", 206, "bytes 0-9/10", self.data),
            ("bytes=10-", 416, "bytes */10", b""),
            ("bytes=5-4", 416, "bytes */10", b""),
            ("bytes=-0", 416, "bytes */10", b""),
            ("bytes=0-1,4-5", 200, None, self.data),
            ("bytes=one-two", 200, None, self.data),
            ("items=1-2", 200, None, self.data),
            ("bytes=-", 200, None, self.data),
        )
        for header, expected, content_range, data in cases:
            with self.subTest(range=header):
                headers = {} if header is None else {"Range": header}
                status, response, body = self.request("GET", url, headers)
                self.assertEqual((status, response.get("Content-Range")), (expected, content_range))
                self.assertEqual(response["Content-Length"], str(len(data)))
                self.assertEqual(body, data)
                status, response, body = self.request("HEAD", url, headers)
                self.assertEqual((status, response.get("Content-Range"), body), (200, None, b""))
                self.assertEqual(response["Content-Length"], str(len(self.data)))
        status, _, body = self.request("GET", url, [("Range", "bytes=0-1"), ("Range", "bytes=4-5")])
        self.assertEqual((status, body), (200, self.data))
        self.track.write_bytes(b"")
        self.assertEqual(self.request("GET", url, {"Range": "bytes=0-"})[0], 416)
        self.assertEqual(self.request("GET", url)[2], b"")

    def test_media_headers_host_origin_and_redacted_log(self):
        url = self.url()
        status, response, body = self.request("GET", url, {"Origin": self.origin})
        self.assertEqual((status, body), (200, self.data))
        for name, value in {"Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Cache-Control": "no-store",
                            "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'"}.items():
            self.assertEqual(response[name], value)
        self.assertNotIn("Access-Control-Allow-Origin", response)
        log = io.StringIO()
        with mock.patch.object(worldmedia_server.sys, "stderr", log):
            for headers in ({"Host": "example.com"}, {"Origin": "https://example.com"}):
                self.assertEqual(self.request("GET", url, headers)[0], 403)
            self.assertEqual(self.request("POST", url)[0], 405)
            self.assertEqual(self.request("GET", url + "?x=1")[0], 400)
        self.assertIn("/api/v1/computer/media/<redacted>", log.getvalue())
        self.assertNotIn(url.split("/")[-1], log.getvalue())
        self.assertNotIn(self.folder.name, log.getvalue())
        self.assertNotIn(self.track.name, log.getvalue())

    def test_non_ascii_headers_get_normal_errors(self):
        media_url = self.url()
        art_url = "/api/v1/computer/art/" + self.identity
        cases = (
            (media_url, {"Origin": self.origin + "\u00a0"}, 403, "INVALID_ORIGIN"),
            (media_url, {"Host": f"127.0.0.1:{self.port}\u00a0"}, 403, "INVALID_HOST"),
            (media_url, {"Range": "bytes=\xe9-"}, 400, "INVALID_RANGE"),
            (art_url, {**self.auth, "Origin": "\xe9"}, 403, "INVALID_ORIGIN"),
            (art_url, {"X-WorldMedia-Token": "\xe9"}, 403, "INVALID_TOKEN"),
            (art_url, {**self.auth, "If-None-Match": '"\xe9"'}, 400, "INVALID_VALIDATOR"),
        )
        for url, headers, expected_status, code in cases:
            with self.subTest(header=list(headers)[-1]):
                status, _, body = self.request("GET", url, headers)
                self.assertEqual((status, json.loads(body)["error"]["code"]), (expected_status, code))

    def test_unexpected_failures_are_logged_and_return_closed_500_responses(self):
        media_url = self.url()
        art_url = "/api/v1/computer/art/" + self.identity
        log = io.StringIO()
        with mock.patch.object(worldmedia_server.sys, "stderr", log):
            for url, headers, service, operation in (
                (art_url, self.auth, self.art, "read"), (media_url, {}, self.media, "open"),
            ):
                with self.subTest(operation=operation), mock.patch.object(
                    service, operation, side_effect=RuntimeError("private details\nsecond line")
                ):
                    status, response, body = self.request("GET", url, headers)
                    self.assertEqual((status, response["Connection"]), (500, "close"))
                    self.assertEqual(json.loads(body)["error"]["code"], "INTERNAL_ERROR")
        self.assertEqual([line.split("message=")[1] for line in log.getvalue().splitlines() if "message=" in line],
                         ["computer picture failure type=RuntimeError", "computer media failure type=RuntimeError"])
        self.assertNotIn("private details", log.getvalue())
        self.assertNotIn("Traceback", log.getvalue())

    def test_unexpected_media_failure_during_write_closes_started_response(self):
        url = self.url()

        @contextmanager
        def failing_file(*_):
            handle = mock.Mock()
            handle.read.side_effect = RuntimeError
            yield handle, 20, "audio/wav"

        log = io.StringIO()
        with mock.patch.object(worldmedia_server.sys, "stderr", log), mock.patch.object(
            self.media, "open", failing_file
        ):
            with self.assertRaises(http.client.IncompleteRead):
                self.request("GET", url)
        self.assertIn("computer media failure type=RuntimeError", log.getvalue())
        self.assertNotIn("Traceback", log.getvalue())

    def test_five_chunks_stream_in_order_and_file_is_shared_for_reading(self):
        self.assertEqual(MEDIA_CHUNK_SIZE, 256 * 1024)
        data = b"".join(bytes([index]) * MEDIA_CHUNK_SIZE for index in range(5))
        self.track.write_bytes(data)
        url = self.url()
        with self.track.open("rb") as other_handle:
            self.assertEqual(other_handle.read(1), b"\0")
            self.assertEqual(self.request("GET", url)[2], data)
        start, end = MEDIA_CHUNK_SIZE - 3, 4 * MEDIA_CHUNK_SIZE + 7
        status, _, body = self.request("GET", url, {"Range": f"bytes={start}-{end}"})
        self.assertEqual((status, body), (206, data[start:end + 1]))

    def test_media_file_shrinking_ends_the_connection(self):
        url = self.url()

        @contextmanager
        def changed_file(*_):
            yield io.BytesIO(b"short"), 20, "audio/wav"

        with mock.patch.object(self.media, "open", changed_file):
            with self.assertRaises(http.client.IncompleteRead) as error:
                self.request("GET", url)
        self.assertEqual(error.exception.partial, b"short")

    def test_media_client_disconnect_ends_the_request_quietly(self):
        token = self.url().split("/")[-1]
        handler = object.__new__(worldmedia_server.WorldMediaHandler)
        handler.headers = Message()
        handler.headers["Host"] = f"127.0.0.1:{self.port}"
        handler.server = SimpleNamespace(server_port=self.port)
        handler.send_response = mock.Mock()
        handler.send_header = mock.Mock()
        handler.end_headers = mock.Mock()
        handler.connection = mock.Mock()
        handler.wfile = mock.Mock()
        handler.wfile.write.side_effect = BrokenPipeError
        handler._send_api_error = mock.Mock()
        handler._handle_computer_media("GET", token, "")
        self.assertTrue(handler.close_connection)
        handler.connection.shutdown.assert_called_once()
        handler._send_api_error.assert_not_called()
        self.assertEqual(self.media._tokens[token].active, 0)

    @unittest.skipUnless(os.name == "nt", "Extended Windows paths are platform-specific.")
    def test_long_unicode_media_path(self):
        path = self.folder / ("é" * 100) / ("文" * 100) / "Sample 🎵.wav"
        disk_path = Path(_absolute_disk_path(str(path)))
        disk_path.parent.mkdir(parents=True)
        disk_path.write_bytes(self.data)
        self.addCleanup(disk_path.parent.parent.rmdir)
        self.addCleanup(disk_path.parent.rmdir)
        self.addCleanup(disk_path.unlink)
        self.assertGreater(len(str(path)), 260)
        self.assertEqual(self.request("GET", self.url(self.index(path)))[2], self.data)

    def test_link_outside_saved_roots_is_refused_for_media_and_art(self):
        external = self.root / "external"
        external.mkdir()
        (external / "track.wav").write_bytes(b"private")
        (external / "cover.png").write_bytes(b"private")
        link = self.folder / "link"
        link.mkdir()
        linked_track = link / "track.wav"
        linked_track.write_bytes(b"public")
        identity = self.index(linked_track)
        active = self.url(identity)
        linked_track.unlink()
        link.rmdir()
        try:
            link_directory(link, external)
        except OSError as error:
            self.skipTest(f"Directory links are unavailable: {error}")
        self.addCleanup(link.rmdir if os.name == "nt" else link.unlink)
        self.assertEqual(self.play(identity)[0], 404)
        self.assertEqual(self.request("GET", active)[0], 404)
        self.assertEqual(self.request("GET", "/api/v1/computer/art/" + identity, self.auth)[0], 404)
        self.index(self.track, art={"file": "link/cover.png"})
        self.assertEqual(self.request("GET", "/api/v1/computer/art/" + self.identity, self.auth)[0], 404)
        self.ffmpeg.assert_not_called()

    def test_art_auth_status_etag_headers_and_head(self):
        path = self.folder / "cover.png"
        path.write_bytes(b"\x89PNG\r\n\x1a\n")
        self.index(self.track, art={"file": path.name})
        route = "/api/v1/computer/art/" + self.identity
        for headers in ({}, {**self.auth, "Host": "example.com"}, {**self.auth, "Origin": "https://example.com"}):
            self.assertEqual(self.request("GET", route, headers)[0], 403)
        self.assertEqual(self.request("POST", route, self.auth)[0], 405)
        self.assertEqual(self.request("GET", route + "?size=small", self.auth)[0], 400)
        for identity in ("g" * 24, "a" * 23, "b" * 24):
            status, _, body = self.request("GET", "/api/v1/computer/art/" + identity, self.auth)
            self.assertEqual((status, json.loads(body)["error"]["code"]), (404, "COMPUTER_ART_NOT_FOUND"))
        self.ffmpeg.assert_not_called()
        status, headers, data = self.request("GET", route, {**self.auth, "Origin": self.origin})
        self.assertEqual((status, data), (200, b"\xff\xd8\xff\xd9"))
        self.assertEqual(headers["Content-Type"], "image/jpeg")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Cache-Control"], "private, max-age=86400")
        etag = headers["ETag"]
        self.assertRegex(etag, r'^"[0-9a-f]{64}"$')
        status, head, body = self.request("HEAD", route, self.auth)
        self.assertEqual((status, head["ETag"], head["Content-Length"], body), (200, etag, "4", b""))
        for tag in (etag, "*", '"different", W/' + etag):
            status, headers, body = self.request("GET", route, {**self.auth, "If-None-Match": tag})
            self.assertEqual((status, headers["ETag"], body), (304, etag, b""))
            self.assertEqual(headers["Cache-Control"], "private, max-age=86400")
        self.ffmpeg.assert_called_once()
        self.assertEqual(self.request("HEAD", route + "?size=large", self.auth)[0], 200)
        self.assertEqual(self.ffmpeg.call_count, 2)


class ComputerMediaFormatTests(unittest.TestCase):
    def test_all_mime_extensions(self):
        cases = {
            "audio/mpeg": "mp3 mp2", "audio/mp4": "m4a m4b", "audio/aac": "aac", "audio/flac": "flac",
            "audio/wav": "wav", "audio/aiff": "aiff aif", "audio/ogg": "ogg oga opus", "audio/x-ms-wma": "wma",
            "audio/x-matroska": "mka", "video/mp4": "mp4 m4v", "video/quicktime": "mov", "video/webm": "webm",
            "video/x-matroska": "mkv", "video/x-msvideo": "avi", "video/x-ms-wmv": "wmv",
            "video/mpeg": "mpg mpeg vob", "video/mp2t": "ts m2ts mts", "video/x-flv": "flv", "video/ogg": "ogv",
            "video/3gpp": "3gp", "application/octet-stream": "ape dsf unknown",
        }
        for mime, extensions in cases.items():
            for ext in extensions.split():
                with self.subTest(ext=ext):
                    self.assertEqual(media_mime({"kind": mime.partition("/")[0], "ext": ext.upper()}), mime)

    def test_probed_container_and_kind_override_extension(self):
        cases = (
            ("audio", "flac", "mp3", "audio/flac"),
            ("audio", "asf", "wmv", "audio/x-ms-wma"),
            ("video", "asf", "wma", "video/x-ms-wmv"),
            ("audio", "ogg", "ogv", "audio/ogg"),
            ("video", "ogg", "oga", "video/ogg"),
            ("audio", "mov,mp4,m4a,3gp,3g2,mj2", "mp4", "audio/mp4"),
            ("video", "mov,mp4,m4a,3gp,3g2,mj2", "mp4", "video/mp4"),
            ("video", "mov,mp4,m4a,3gp,3g2,mj2", "mov", "video/quicktime"),
            ("video", "mov,mp4,m4a,3gp,3g2,mj2", "3gp", "video/3gpp"),
            ("video", "matroska,webm", "webm", "video/webm"),
            ("video", "matroska,webm", "mkv", "video/x-matroska"),
            ("audio", "matroska,webm", "mka", "audio/x-matroska"),
        )
        for kind, container, ext, mime in cases:
            with self.subTest(kind=kind, container=container, ext=ext):
                self.assertEqual(media_mime({"kind": kind, "container": container, "ext": ext}), mime)

    def test_range_arithmetic_with_large_offsets_and_long_numbers(self):
        large = 3 * 1024**3
        self.assertEqual(media_range(["bytes=3000000000-3000000005"], large), (206, 3_000_000_000, 6))
        digits = "9" * 10_000
        self.assertEqual(media_range(["bytes=" + digits + "-"], 10), (416, 0, 0))
        self.assertEqual(media_range(["bytes=2-" + digits], 10), (206, 2, 8))
        self.assertEqual(media_range(["bytes=-" + digits], 10), (206, 0, 10))
