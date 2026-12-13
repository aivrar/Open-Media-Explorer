"""Clip pack install and playback through a fake release and the real HTTP handler."""

import contextlib
import hashlib
import http.client
import io
import json
import os
import re
import stat
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from unittest.mock import Mock

import worldmedia_clips as clips
import worldmedia_clips_packs as packs
import worldmedia_server as server
from worldmedia_media import MediaError
from worldmedia_security import ApiError

MP4 = b"\x00\x00\x00\x14ftypisom\x00\x00\x00\x00isom"
WEBM = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm0123456789"
MANIFEST = json.dumps({
    "version": 1, "category": "dance", "count": 2, "clips": [
        {"file": "a.webm", "title": "Dancer", "tags": ["Dance"], "duration": 3, "alpha": True},
    ],
}).encode()


def archive(entries):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as bundle:
        for name, data in entries.items():
            bundle.writestr(name, data)
    return output.getvalue()


class Release:
    def __init__(self):
        self.calls = []
        self.gate = None
        self.offline = False
        self.redirect = None
        self.publish({"a.webm": WEBM, "b.mp4": MP4, "manifest.json": MANIFEST})

    def publish(self, files, version="1"):
        self.body = archive(files)
        self.pack = {
            "id": "dance", "folder": "dance", "title": "Dance", "version": version, "description": "Dancers",
            "count": len(files) - int("manifest.json" in files), "bytes": len(self.body),
            "unpackedBytes": sum(map(len, files.values())), "sha256": hashlib.sha256(self.body).hexdigest(),
            "asset": "dance.zip", "url": packs.PACK_DOWNLOAD_PREFIX + "dance.zip", "preview": ["Dancer"],
        }

    def open(self, url, *, headers, cancel):
        self.calls.append(url)
        if self.offline:
            raise MediaError(503, "MEDIA_CONNECT_FAILED", "offline")
        catalog = url == packs.CLIPS_PACKS_CATALOG_URL
        assert catalog or url == self.pack["url"]
        body = json.dumps({"packs": [self.pack]}).encode() if catalog else self.body

        def chunks(*, cancel):
            yield body[:10]
            if not catalog and self.gate:
                self.gate.set()
                assert cancel.wait(3)
            yield body[10:]

        return SimpleNamespace(url=self.redirect or url, iter_chunks=chunks, close=lambda: None,
                               response=SimpleNamespace(status=200, getheader=lambda key: str(len(body))))


def finish(manager, expected="done"):
    manager._thread.join(3)
    job = manager.job_snapshot()
    assert job["state"] == expected, job
    assert not list(manager.packs_dir().glob(".pack-*"))
    return job


class ClipPacksManagerTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.manager = packs.ClipPackManager(packs.clips_packs_dir(self.tmp_path), connector=Release())

    def tearDown(self):
        self.assertTrue(self.manager.close())
        self._tmp.cleanup()

    def test_catalog_and_release_policy(self):
        release = self.manager.connector
        good = release.pack
        invalid = [
            {"id": "../bad"}, {"folder": "aux"}, {"count": True}, {"sha256": "xyz"}, {"preview": "bad"},
            {"bytes": packs.MAX_PACK_ZIP_BYTES + 1}, {"unpackedBytes": packs.MAX_PACK_UNPACKED_BYTES + 1},
            {"url": good["url"].replace("clips-packs", "models3d-packs")}, {"url": good["url"] + "?a=b"},
            {"url": good["url"].replace("https:", "http:")}, {"asset": "../dance.zip"},
        ]
        for fields in invalid:
            self.assertFalse(packs.parse_pack_catalog({"packs": [dict(good, **fields)]}))
        self.assertEqual(packs.parse_pack_catalog({"packs": [good, good, dict(good, id="other")]}), [good])
        self.assertIs(self.manager.get_catalog()["packs"][0]["installed"], False)
        self.assertEqual(self.manager.get_catalog()["packs"][0]["preview"], ["Dancer"])
        self.assertEqual(release.calls, [packs.CLIPS_PACKS_CATALOG_URL])
        release.offline = True
        cached = self.manager.get_catalog(refresh=True)
        self.assertTrue(cached["offline"] and cached["packs"])
        self.assertFalse(self.manager.packs_dir().exists())
        connector = packs.packs_connector()
        for address in ("127.0.0.1", "192.168.1.1", "::1"):
            self.assertFalse(connector.address_policy(address))
        for host in ("github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com",
                     "github-releases.githubusercontent.com", "example.org"):
            target = SimpleNamespace(scheme="https", host=host, url=f"https://{host}/a")
            self.assertEqual(connector.target_policy(target), host != "example.org")

    def test_install_update_remove_and_failed_update(self):
        mine = clips.clips_dir(self.tmp_path) / "dance"
        mine.mkdir(parents=True)
        (mine / "a.webm").write_bytes(WEBM)
        self.assertEqual(self.manager.start_install("dance")["state"], "running")
        self.assertEqual(finish(self.manager)["percent"], 100)
        folder = self.manager.packs_dir() / "dance"
        self.assertEqual(packs.read_pack_marker(folder, "dance")["count"], 2)
        self.assertTrue(self.manager.get_catalog()["packs"][0]["installed"])
        self.manager.connector.publish({"new.m4v": b"not video"}, "2")
        self.assertTrue(self.manager.get_catalog(refresh=True)["packs"][0]["updateAvailable"])
        self.manager.start_install("dance")
        self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_ARCHIVE_REJECTED")
        self.assertEqual((folder / "a.webm").read_bytes(), WEBM)
        self.manager.connector.publish({"new.m4v": MP4}, "2")
        self.manager.get_catalog(refresh=True)
        self.manager.start_install("dance")
        finish(self.manager)
        self.assertEqual(self.manager.installed()[0]["version"], "2")
        self.assertEqual(sorted(p.name for p in folder.iterdir()), [packs.PACK_MARKER_FILENAME, "new.m4v"])
        self.assertEqual(self.manager.remove_pack("dance"), {"removed": "dance", "installed": []})
        self.assertTrue(not folder.exists() and (mine / "a.webm").read_bytes() == WEBM)

    def test_unmarked_folders_are_private(self):
        folder = self.manager.packs_dir() / "dance"
        folder.mkdir(parents=True)
        (folder / "mine.mp4").write_bytes(MP4)
        self.assertEqual(self.manager.manifest()["clips"], [])
        with self.assertRaises(ApiError):
            self.manager.media.register(self.manager.packs_dir(), "dance/mine.mp4")
        with self.assertRaisesRegex(ApiError, "already exists"):
            self.manager.start_install("dance")
        with self.assertRaises(ApiError):
            self.manager.remove_pack("dance")
        self.assertEqual((folder / "mine.mp4").read_bytes(), MP4)

    def test_recover_interrupted_update_and_preserve_unmarked_work_folders(self):
        self.manager.start_install("dance")
        finish(self.manager)
        root = self.manager.packs_dir()
        folder = root / "dance"
        backup = root / ".pack-old-dance-123456789abc"
        folder.rename(backup)
        orphan = root / ".pack-stage-dance-123456789abc"
        orphan.mkdir()
        (orphan / "my-clip.mp4").write_bytes(MP4)
        self.manager.connector.publish({"new.m4v": b"not video"}, "2")
        self.manager.get_catalog(refresh=True)
        self.manager.start_install("dance")
        self.manager._thread.join(3)
        self.assertEqual(self.manager.job_snapshot()["state"], "error")
        self.assertEqual(self.manager.installed()[0]["version"], "1")
        self.assertFalse(backup.exists())
        self.assertEqual((orphan / "my-clip.mp4").read_bytes(), MP4)

    def test_update_rejects_a_changed_pack_folder(self):
        self.manager.start_install("dance")
        finish(self.manager)
        self.manager.connector.publish({"new.m4v": MP4}, "2")
        self.manager.connector.pack["folder"] = "dance-new"
        self.manager.get_catalog(refresh=True)
        with self.assertRaisesRegex(ApiError, "previous version"):
            self.manager.start_install("dance")
        self.assertEqual(self.manager.installed()[0]["folder"], "dance")

    def test_update_and_remove_close_active_pack_streams(self):
        root = self.manager.packs_dir()

        def token():
            return self.manager.media.register(root, "dance/b.mp4")["url"].rsplit("/", 1)[1]

        self.manager.start_install("dance")
        finish(self.manager)
        old_token = token()
        with self.manager.open_media(old_token) as (handle, _, _):
            self.manager.connector.publish({"b.mp4": MP4}, "2")
            self.manager.get_catalog(refresh=True)
            self.manager.start_install("dance")
            finish(self.manager)
            self.assertTrue(handle.closed)
        with self.assertRaises(ApiError):
            with self.manager.open_media(old_token):
                self.fail("An updated pack accepted the old file token.")
        with self.manager.open_media(token()) as (handle, _, _):
            self.manager.remove_pack("dance")
            self.assertTrue(handle.closed)

    def test_junctions_never_count_as_installed(self):
        outside = self.tmp_path / "other"
        outside.mkdir()
        (outside / "mine.mp4").write_bytes(MP4)
        (outside / packs.PACK_MARKER_FILENAME).write_text(json.dumps(self.manager.connector.pack))
        self.manager.packs_dir().mkdir()
        link = self.manager.packs_dir() / "dance"
        if os.name == "nt":
            import _winapi
            _winapi.CreateJunction(str(outside), str(link))
        else:
            link.symlink_to(outside, target_is_directory=True)
        self.assertTrue(not self.manager.installed() and not self.manager.manifest()["clips"])
        with self.assertRaises(ApiError):
            self.manager.start_install("dance")
        with self.assertRaises(ApiError):
            self.manager.remove_pack("dance")
        self.assertTrue((outside / "mine.mp4").exists())

    def test_checksum_before_zip_and_redirects(self):
        self.manager.connector.body = b"not a ZIP"
        self.manager.start_install("dance")
        self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_CHECKSUM_MISMATCH")
        self.manager.connector.redirect = "https://example.org/dance.zip"
        self.manager.start_install("dance")
        self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_URL_REJECTED")
        self.assertFalse(self.manager.installed())

    def test_reject_bad_archive(self):
        bad_cases = [
            ("../escape.mp4", MP4), ("sub/movie.mp4", MP4), ("C:bad.mp4", MP4), ("bad\\path.mp4", MP4),
            ("nul.mp4", MP4), ("a.exe", MP4), ("bad.mp4", WEBM), ("bad.webm", MP4),
            ("bad.webm", b"\x1a\x45\xdf\xa3not webm"), ("manifest.json", b"[]"), (".worldmedia-pack.json", b"{}"),
            ("OK.MP4", MP4), ("short.mp4", b"\x00\x00\x00\x10ftyp"),
        ]
        for name, body in bad_cases:
            with self.subTest(name=name):
                self.manager.connector.publish({"ok.mp4": MP4, name: body})
                self.manager.get_catalog(refresh=True)
                self.manager.start_install("dance")
                self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_ARCHIVE_REJECTED")
                self.assertFalse(self.manager.installed())

    def test_reject_links_and_size_limits(self):
        info = zipfile.ZipInfo("movie.webm")
        info.file_size = len(WEBM)
        info.external_attr = stat.S_IFLNK << 16
        with self.assertRaises(packs.PackInstallError):
            packs.check_pack_entries([info])
        info.external_attr = 0
        info.file_size = clips.MAX_CLIP_FILE_BYTES + 1
        with self.assertRaises(packs.PackInstallError):
            packs.check_pack_entries([info])
        info.file_size = 20
        with mock.patch.object(packs, "MAX_PACK_UNPACKED_BYTES", 19):
            with self.assertRaises(packs.PackInstallError):
                packs.check_pack_entries([info])

    def test_central_directory_limits_apply_before_zip_indexing(self):
        data = io.BytesIO(archive({"a.mp4": MP4, "b.mp4": MP4}))
        out = self.tmp_path / "extract"
        out.mkdir()
        with mock.patch.object(packs, "MAX_PACK_FILES", 1):
            with self.assertRaisesRegex(packs.PackInstallError, "ZIP directory"):
                packs.extract_pack_zip(data, out)
        with mock.patch.object(packs, "MAX_CENTRAL_DIRECTORY_BYTES", 1), mock.patch.object(packs, "MAX_PACK_FILES", 10):
            with self.assertRaisesRegex(packs.PackInstallError, "ZIP directory"):
                packs.extract_pack_zip(data, out)
        self.assertEqual(list(out.iterdir()), [])


class ClipPacksHttpTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.manager = packs.ClipPackManager(packs.clips_packs_dir(self.tmp_path), connector=Release())
        self._p1 = mock.patch.object(server, "CLIPS_PACKS", self.manager)
        self._p2 = mock.patch.object(server, "CLIPS_DIR", clips.clips_dir(self.tmp_path))
        self._p1.start()
        self._p2.start()
        self.httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
        self.port = self.httpd.server_port
        self.thread = threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()
        with server._rate_lock:
            server._rate_log.clear()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        self._p2.stop()
        self._p1.stop()
        self.assertTrue(self.manager.close())
        self._tmp.cleanup()

    def call(self, method, path, body=None, auth=True, **extra):
        headers = {"Content-Type": "application/json"}
        if auth:
            headers.update({"Origin": f"http://127.0.0.1:{self.port}", "X-WorldMedia-Token": server.SESSION_TOKEN})
        headers.update(extra)
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request(method, path if path.startswith("/") else packs.CLIPS_PACKS_PREFIX + path,
                               json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    def test_control_auth_and_limits(self):
        for method, names in [("GET", ("manifest", "catalog", "status")), ("HEAD", ("manifest",)),
                              ("POST", ("play", "release", "install", "remove", "cancel"))]:
            for name in names:
                self.assertEqual(self.call(method, name, auth=False)[0], 403)
                self.assertEqual(self.call(method, name, Origin="http://example.org")[0], 403)
                self.assertEqual(self.call(method, name, **{"X-WorldMedia-Token": "bad"})[0], 403)
                self.assertEqual(self.call(method, name + "?x=1")[0], 400)
                if method == "POST":
                    self.assertEqual(self.call(method, name, **{"Content-Length": "1025"})[0], 413)
                    self.assertEqual(self.call(method, name, {"extra": True})[0], 400)
        self.assertEqual(self.call("GET", "install")[0], 405)
        self.assertEqual(self.call("GET", "status")[0], 200)
        status, headers, _ = self.call("GET", "status", {})
        self.assertTrue(status == 400 and headers["Connection"] == "close")
        self.assertFalse(self.manager.connector.calls)

    def test_install_manifest_and_token_ranges(self):
        err_buf = io.StringIO()
        with contextlib.redirect_stderr(err_buf):
            self.assertEqual(self.call("GET", "catalog?refresh=1")[0], 200)
            self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 200)
            finish(self.manager)
            root = self.manager.packs_dir()
            (root / "loose.mp4").write_bytes(MP4)
            (root / "dance" / "deep").mkdir()
            (root / "dance" / "deep" / "x.mp4").write_bytes(MP4)
            self.assertEqual(self.call("HEAD", "manifest")[::2], (200, b""))
            manifest = json.loads(self.call("GET", "manifest")[2])["data"]
            self.assertTrue(manifest["folders"] == ["dance"] and len(manifest["clips"]) == 2)
            item = manifest["clips"][0]
            self.assertTrue(item["alpha"] and item["title"] == "Dancer" and item["tags"] == ["dance"])
            self.assertFalse(json.loads(self.call("GET", "/api/v1/clips/manifest")[2])["data"]["clips"])
            for bad in ("../x.mp4", "loose.mp4", "dance/deep/x.mp4"):
                self.assertEqual(self.call("POST", "play", {"id": bad})[0], 404)
            url = json.loads(self.call("POST", "play", {"id": item["id"]})[2])["data"]["url"]
            self.assertIsNotNone(re.fullmatch("/api/v1/clips-packs/media/[a-f0-9]{64}", url))
            token = url.split("/")[-1]
            self.assertEqual(self.call("GET", clips.CLIPS_MEDIA_ROUTE + token, auth=False)[0], 404)
            self.assertEqual(self.call("GET", url, auth=False, Origin="http://example.org")[0], 403)
            self.assertEqual(self.call("GET", url + "?x=1", auth=False)[0], 400)
            status, headers, body = self.call("HEAD", url, auth=False)
            self.assertTrue(status == 200 and not body and int(headers["Content-Length"]) == len(WEBM))
            status, headers, body = self.call("GET", url, auth=False, Range="bytes=1-7")
            self.assertTrue(status == 206 and body == WEBM[1:8])
            self.assertEqual(headers["Content-Range"], f"bytes 1-7/{len(WEBM)}")
            self.assertEqual(headers["Content-Type"], "video/webm")
            self.assertTrue(headers["X-Content-Type-Options"] == "nosniff" and headers["Cache-Control"] == "no-store")
            self.assertEqual(headers["Cross-Origin-Resource-Policy"], "same-origin")
            self.assertEqual(self.call("HEAD", url, auth=False, Range="bytes=1-7")[::2], (200, b""))
            self.assertEqual(self.call("GET", url, auth=False, Range="bytes=999-")[0], 416)
            self.assertEqual(self.call("POST", "release", {"token": token})[0], 200)
            self.assertEqual(self.call("GET", url, auth=False)[0], 404)
        self.assertNotIn(token, err_buf.getvalue())
        other = json.loads(self.call("POST", "play", {"id": "dance/b.mp4"})[2])["data"]["url"]
        self.assertEqual(self.call("GET", other, auth=False)[2], MP4)
        self.assertEqual(self.call("POST", "remove", {"id": "dance"})[0], 200)
        self.assertEqual(self.call("GET", other, auth=False)[0], 404)

    def test_cancel_and_shutdown(self):
        self.manager.start_install("dance")
        finish(self.manager)
        self.manager.media.register(self.manager.packs_dir(), "dance/a.webm")
        for shutdown in (False, True):
            self.manager.connector.gate = threading.Event()
            self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 200)
            self.assertTrue(self.manager.connector.gate.wait(2))
            self.assertTrue(0 < self.manager.job_snapshot()["percent"] < 100)
            self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 409)
            if shutdown:
                names = (
                    "CLIP_MEDIA COMPUTER_PRECACHE COMPUTER_MEDIA COMPUTER_ART COMPUTER_WAVEFORM COMPUTER_FOLDERS "
                    "MPV_HOST BROWSER_HOST CATALOG_SERVICE PROXY_CATALOG_CACHE ASSET_REGISTRY RECORDING_SERVICE "
                    "JOB_REGISTRY DOWNLOAD_SERVICE FFMPEG_SERVICE MPV_MANAGER SELF_UPDATER MODELS3D_PACKS "
                    "MEDIA_REGISTRY"
                ).split()
                with contextlib.ExitStack() as stack:
                    for name in names:
                        stack.enter_context(mock.patch.object(server, name, Mock()))
                    stack.enter_context(mock.patch.object(server, "load_cache_policy", lambda root: {}))
                    self.assertTrue(server.shutdown_services(timeout=2))
            else:
                self.assertEqual(self.call("POST", "cancel", {})[0], 200)
            finish(self.manager, "cancelled")
            self.assertEqual(len(self.manager.installed()), 1)
        self.assertFalse(self.manager.media._tokens)
        self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 503)


if __name__ == "__main__":
    unittest.main()
