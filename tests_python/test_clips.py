"""Read-only folder discovery, authorization and local video playback."""

import contextlib
import http.client
import io
import json
import os
import re
import stat
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_clips as clips
import worldmedia_server as server
from worldmedia_security import ApiError

MP4 = b"\x00\x00\x00\x18ftypisom0123456789"
WEBM = b"\x1a\x45\xdf\xa3\x87\x42\x82\x84webm0123456789"
BASE = "/api/v1/clips/"


def put(root, name, data=MP4):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def manifest(root, *entries):
    put(root, "manifest.json", json.dumps({"clips": entries}).encode("utf-8"))


def link_directory(link, target):
    if os.name == "nt":
        import _winapi
        _winapi.CreateJunction(str(target), str(link))
    else:
        link.symlink_to(target, target_is_directory=True)


class ClipsFolderTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def test_read_only_missing_and_empty(self):
        root = clips.clips_dir(self.tmp_path)
        self.assertEqual(root, self.tmp_path / "clips")
        empty = {"version": 1, "folders": [], "clips": []}
        self.assertEqual(clips.build_clips_manifest(root), empty)
        self.assertFalse(root.exists())
        root.mkdir()
        self.assertEqual(clips.build_clips_manifest(root), empty)
        self.assertEqual(list(root.iterdir()), [])

    def test_nested_metadata_and_discovery(self):
        root = self.tmp_path / "clips"
        put(root, "loose clip.M4V")
        put(root, "dance/neon_rave.mp4")
        put(root, "dance/swing.m4v")
        put(root, "cutouts/dancer_alpha.webm", WEBM)
        put(root, "club/duos/set_1/blue/my_movie.MP4")
        put(root, "club/duos/set_1/blue/too/deep.mp4")
        manifest(root, {"file": "loose clip.M4V", "category": "retro", "duration": -1},
                 {"file": "dance/neon_rave.mp4", "title": " Neon\n Rave ", "tags": ["Beat", "beat", 4, "<x>"],
                  "duration": 8.5, "size_bytes": 999, "url": "https://example.org", "folder": "../wrong"},
                 {"file": "missing.mp4"}, {"file": "../outside.mp4"})
        manifest(root / "cutouts", {"file": "dancer_alpha.webm", "transparent": True, "title": "Dancer"},
                 {"file": "../loose clip.M4V", "title": "Wrong"})
        manifest(root / "dance", {"file": "dance/swing.m4v", "title": "After Hours", "tags": ["Swing"]},
                 {"file": "other/neon_rave.mp4", "alpha": True},
                 {"file": "dance/neon_rave.mp4", "title": "Local Title", "alpha": True})
        manifest(root / "club", {"file": "duos/set_1/blue/my_movie.MP4", "title": "Wrong"})
        before = {p: p.read_bytes() for p in root.rglob("*") if p.is_file()}
        result = clips.build_clips_manifest(root)
        self.assertEqual(result["folders"], ["club/duos/set_1/blue", "cutouts", "dance", "retro"])
        self.assertEqual(len(result["clips"]), 5)
        loose, deep, alpha, dance, swing = result["clips"]
        self.assertTrue(loose["folder"] == "retro" and loose["ext"] == "m4v" and "duration" not in loose)
        self.assertEqual(deep["title"], "My Movie")
        self.assertTrue(alpha["alpha"] and alpha["title"] == "Dancer" and alpha["size_bytes"] == len(WEBM))
        self.assertEqual(
            dance,
            {"id": "folder:dance/neon_rave.mp4", "file": "dance/neon_rave.mp4", "title": "Neon Rave",
             "tags": ["beat"], "duration": 8.5, "alpha": True, "folder": "dance", "ext": "mp4",
             "size_bytes": len(MP4)},
        )
        self.assertTrue(swing["title"] == "After Hours" and swing["tags"] == ["swing"])
        self.assertEqual({p: p.read_bytes() for p in root.rglob("*") if p.is_file()}, before)

    def test_untrusted_metadata_and_limits(self):
        put(self.tmp_path, "a.webm", WEBM)
        manifest(self.tmp_path, {"file": "a.webm", "alpha": True, "folder": "trippy", "duration": True,
                                 "tags": ["a" + str(i) for i in range(40)], "title": "x" * 500})
        [clip] = clips.build_clips_manifest(self.tmp_path)["clips"]
        self.assertTrue(clip["alpha"] and clip["folder"] == "trippy" and "duration" not in clip)
        self.assertTrue(len(clip["title"]) == 120 and len(clip["tags"]) == 16)
        with mock.patch.object(clips, "MAX_MANIFEST_BYTES", 20):
            for data in (None, b"{broken", b"\xff", b"null"):
                if data:
                    put(self.tmp_path, "manifest.json", data)
                [clip] = clips.build_clips_manifest(self.tmp_path)["clips"]
                self.assertTrue(clip["title"] == "A" and clip["tags"] == [] and not clip["alpha"])

    def test_reject_bad_names(self):
        bad_names = [
            None, 3, "", "../outside.mp4", "x/../cut.mp4", "/x.mp4", "a//x.mp4", "a\\x.mp4", "x.mp4:stream",
            "a%2fx.mp4", "f..mp4", "a/./x.mp4", ".hidden.mp4", "a./x.mp4", "NUL.mp4", "aux .mp4",
            "con/x.mp4", "LPT1/a.mp4", "COM7.n/x.mp4", "PRN.webm", "a/b/c/d/e/x.mp4", "a" * 121 + ".mp4",
        ]
        for bad in bad_names:
            with self.subTest(bad=bad):
                self.assertFalse(clips.valid_clip_name(bad))

    def test_wrong_type_size_and_signature(self):
        self.assertEqual(clips.MAX_CLIP_FILE_BYTES, 100 * 1024 * 1024)
        with mock.patch.object(clips, "MAX_CLIP_FILE_BYTES", len(MP4)):
            for name, data in [("a.webm", MP4), ("b.mp4", WEBM), ("c.m4v", b"ftyp"), ("bad.mp4", b""),
                               ("large.mp4", MP4 + b"x"), ("other.avi", MP4), ("ok.MP4", MP4)]:
                put(self.tmp_path, name, data)
            (self.tmp_path / "directory.mp4").mkdir()
            [clip] = clips.build_clips_manifest(self.tmp_path)["clips"]
            self.assertEqual(clip["file"], "ok.MP4")
            for name in ("a.webm", "large.mp4", "directory.mp4", "../other.mp4", "c.m4v"):
                with self.assertRaises(ApiError):
                    clips.ClipMedia().register(self.tmp_path, "folder:" + name)

    def test_ebml_requires_a_bounded_webm_or_matroska_doc_type(self):
        magic = b"\x1a\x45\xdf\xa3"
        headers = [
            b"\x87\x42\x82\x84web",
            b"\x87\x42\x83\x84webm",
            b"\x87\x42\x82\x84test",
            b"\xff\x42\x82\x84webm",
            b"\x8e\x42\x82\x84webm\x42\x82\x84webm",
        ]
        for idx, header in enumerate(headers):
            with self.subTest(idx=idx):
                sub = self.tmp_path / f"ebml_{idx}"
                put(sub, "bad.webm", magic + header)
                put(sub, "matroska.webm", magic + b"\x8b\x42\x82\x88matroska")
                self.assertEqual([clip["file"] for clip in clips.build_clips_manifest(sub)["clips"]], ["matroska.webm"])
                with self.assertRaises(ApiError):
                    clips.ClipMedia().register(sub, "folder:bad.webm")

    def test_link_at_root_or_intermediate_component(self):
        root = self.tmp_path / "clips"
        outside = self.tmp_path / "outside"
        root.mkdir()
        put(outside, "dance/x.mp4")
        link_directory(root / "jump", outside)
        link_directory(self.tmp_path / "alias", outside)
        for folder, name in [(root, "jump/dance/x.mp4"), (self.tmp_path / "alias", "dance/x.mp4"),
                             (self.tmp_path / "alias/dance", "x.mp4")]:
            self.assertEqual(clips.build_clips_manifest(folder)["clips"], [])
            with self.assertRaises(ApiError):
                clips.ClipMedia().register(folder, "folder:" + name)

    def test_symlink_file_and_manifest(self):
        root = self.tmp_path / "clips"
        put(root, "real.mp4")
        outside = put(self.tmp_path, "outside.mp4")
        manifest(self.tmp_path, {"file": "real.mp4", "title": "Outside"})
        link = root / "link.mp4"
        metadata_file = root / "manifest.json"
        with contextlib.ExitStack() as stack:
            try:
                link.symlink_to(outside)
                metadata_file.symlink_to(self.tmp_path / "manifest.json")
            except OSError:
                # Exercise the same file guard when Windows denies symlink creation.
                if not link.exists():
                    put(root, link.name)
                if not metadata_file.exists():
                    manifest(root, {"file": "real.mp4", "title": "Outside"})
                original = os.lstat

                def lstat(path, *args, **kwargs):
                    if isinstance(path, (str, Path)) and Path(path) in (link, metadata_file):
                        return SimpleNamespace(st_mode=stat.S_IFLNK)
                    return original(path, *args, **kwargs)

                stack.enter_context(mock.patch.object(os, "lstat", lstat))
            [clip] = clips.build_clips_manifest(root)["clips"]
            self.assertEqual(clip["title"], "Real")
            with self.assertRaises(ApiError):
                clips.ClipMedia().register(root, "folder:link.mp4")

    def test_expiry_eviction_and_shutdown(self):
        with mock.patch.object(clips, "MAX_TOKENS", 2):
            put(self.tmp_path, "a.mp4")
            now = [0]
            registry = clips.ClipMedia(clock=lambda: now[0])

            def issue():
                return registry.register(self.tmp_path, "folder:a.mp4")["url"].split("/")[-1]

            def check(token):
                with registry.open(self.tmp_path, token) as (handle, size, mime):
                    self.assertTrue(handle.read() == MP4 and size == len(MP4) and mime == "video/mp4")

            first, second = issue(), issue()
            now[0] = clips.TOKEN_TTL - 1
            check(first)
            third = issue()
            self.assertEqual(len({first, second, third}), 3)
            with self.assertRaises(ApiError):
                check(second)
            now[0] += 2
            check(first)
            now[0] += clips.TOKEN_TTL
            with self.assertRaises(ApiError):
                check(third)
            last = issue()
            registry.shutdown()
            with self.assertRaises(ApiError):
                check(last)
            with self.assertRaises(ApiError):
                issue()

    def test_disconnected_play_response_releases_token(self):
        put(self.tmp_path, "a.mp4")
        registry = clips.ClipMedia()
        aborted = []

        def disconnect(_data):
            raise BrokenPipeError()

        handler = SimpleNamespace(_send_api_success=disconnect, _abort_relay_response=lambda: aborted.append(True))
        clip_server = SimpleNamespace(CLIP_MEDIA=registry, CLIPS_DIR=self.tmp_path)
        clips.handle_post(handler, clip_server, BASE + "play", {"id": "folder:a.mp4"})
        self.assertTrue(aborted == [True] and not registry._tokens)


class ClipsHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.ThreadingServer(("127.0.0.1", 0), server.WorldMediaHandler)
        cls.port = cls.httpd.server_port
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=2)

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        put(self.tmp_path, "dance/a.mp4")
        put(self.tmp_path, "b.webm", WEBM)
        self._p1 = mock.patch.object(server, "CLIPS_DIR", self.tmp_path)
        self._p2 = mock.patch.object(server, "CLIP_MEDIA", clips.ClipMedia())
        self._p1.start()
        self._p2.start()
        with server._rate_lock:
            server._rate_log.clear()

    def tearDown(self):
        self._p2.stop()
        self._p1.stop()
        self._tmp.cleanup()

    def call(self, method, path, body=None, auth=True, **extra):
        headers = {"Content-Type": "application/json"}
        if auth:
            headers.update({"Origin": f"http://127.0.0.1:{self.port}", "X-WorldMedia-Token": server.SESSION_TOKEN})
        headers.update(extra)
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request(method, path if path.startswith("/") else BASE + path,
                               json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    def test_controls(self):
        status, _, data = self.call("GET", "manifest")
        self.assertTrue(status == 200 and len(json.loads(data)["data"]["clips"]) == 2)
        self.assertEqual(self.call("GET", "manifest?x=1")[0], 400)
        for method, route in [("GET", "manifest"), ("POST", "play"), ("POST", "release")]:
            self.assertEqual(self.call(method, route, auth=False)[0], 403)
            self.assertEqual(self.call(method, route, Origin="http://example.org")[0], 403)
            self.assertEqual(self.call(method, route, **{"X-WorldMedia-Token": "invalid"})[0], 403)
        for route in ["play", "release"]:
            self.assertEqual(self.call("GET", route)[0], 405)
            self.assertEqual(self.call("POST", route, {}, Origin="")[0], 403)
            self.assertEqual(self.call("POST", route, **{"Content-Length": "1025"})[0], 413)
            self.assertEqual(self.call("POST", route, {"extra": True})[0], 400)
        self.assertEqual(self.call("POST", "play", {"id": "folder:../bad.mp4"})[0], 404)
        self.assertEqual(self.call("POST", "play", {"id": "folder:dance/a.mp4", "url": "other"})[0], 400)

    def test_stream_ranges_release_and_headers(self):
        cases = [("dance/a.mp4", MP4, "video/mp4"), ("b.webm", WEBM, "video/webm")]
        for name, content, mime in cases:
            with self.subTest(name=name):
                err_buf = io.StringIO()
                with contextlib.redirect_stderr(err_buf):
                    status, _, data = self.call("POST", "play", {"id": "folder:" + name})
                    self.assertEqual(status, 200)
                    url = json.loads(data)["data"]["url"]
                    self.assertIsNotNone(re.fullmatch(r"/api/v1/clips/media/[a-f0-9]{64}", url))
                    token = url.split("/")[-1]
                    self.assertEqual(self.call("GET", url, auth=False, Host="example.org")[0], 403)
                    self.assertEqual(self.call("GET", url, auth=False, Origin="http://example.org")[0], 403)
                    self.assertEqual(self.call("GET", url + "?x=1", auth=False)[0], 400)
                    self.assertEqual(self.call("POST", url + "/release", {})[0], 405)
                    self.assertEqual(self.call("GET", "media/" + "0" * 64, auth=False)[0], 404)
                    status, headers, data = self.call("HEAD", url, auth=False, Range="bytes=1-2")
                    self.assertTrue(status == 200 and not data and int(headers["Content-Length"]) == len(content))
                    self.assertEqual(self.call("GET", url, auth=False)[2], content)
                    status, headers, data = self.call("GET", url, auth=False, Range="bytes=2-7")
                    self.assertTrue(status == 206 and data == content[2:8])
                    self.assertEqual(headers["Content-Range"], f"bytes 2-7/{len(content)}")
                    self.assertTrue(headers["Content-Type"] == mime and headers["Content-Length"] == "6")
                    self.assertTrue(headers["Accept-Ranges"] == "bytes" and headers["Cache-Control"] == "no-store")
                    self.assertTrue(headers["X-Content-Type-Options"] == "nosniff" and headers["X-Frame-Options"] == "DENY")
                    self.assertTrue(headers["Content-Security-Policy"] == "sandbox; default-src 'none'" and headers["X-Request-ID"])
                    self.assertEqual(self.call("GET", url, auth=False, Range="bytes=-3")[2], content[-3:])
                    status, headers, data = self.call("GET", url, auth=False, Range="bytes=9999-")
                    self.assertTrue(status == 416 and not data and headers["Content-Range"] == f"bytes */{len(content)}")
                    for invalid in ("octets=0-1", "bytes=", "bytes=-", "bytes=0-1,3-4", "bytes=3-1", "bytes=-0", "bytes=\xa01-2"):
                        status, headers, data = self.call("GET", url, auth=False, Range=invalid)
                        self.assertTrue(status == 416 and not data and headers["Content-Range"] == f"bytes */{len(content)}")
                        self.assertTrue(headers["Content-Length"] == "0" and headers["Cache-Control"] == "no-store")
                    self.assertEqual(self.call("POST", "release", {"token": token}, auth=False)[0], 403)
                    self.assertEqual(self.call("GET", url, auth=False)[0], 200)
                    self.assertEqual(self.call("POST", "release", {"token": token})[0], 200)
                    self.assertEqual(self.call("GET", url, auth=False)[0], 404)
                self.assertNotIn(token, err_buf.getvalue())

    def test_rechecks_original_on_range(self):
        _, _, data = self.call("POST", "play", {"id": "folder:dance/a.mp4"})
        url = json.loads(data)["data"]["url"]
        put(self.tmp_path, "dance/a.mp4", MP4 + b"changed")
        self.assertEqual(self.call("GET", url, auth=False, Range="bytes=0-")[0], 404)
        self.assertNotIn(url.split("/")[-1], server.CLIP_MEDIA._tokens)


if __name__ == "__main__":
    unittest.main()
