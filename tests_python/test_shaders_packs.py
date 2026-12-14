"""Shader install and serving through a fake release and the real HTTP handler."""

import hashlib
import http.client
import io
import json
import stat
import tempfile
import threading
import unittest
import zipfile
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_shaders as shaders
import worldmedia_shaders_packs as packs
import worldmedia_server as server
from worldmedia_media import MediaError
from worldmedia_security import ApiError

GLSL = b"#version 300 es\nprecision highp float;\nuniform float uTime, uOpen;\nvoid main() {}"
MANIFEST = json.dumps({"shaders": [{"file": "dance.glsl", "title": "Twist", "slug": "dance",
                                    "collection": "music", "style": "study"}]}).encode()
FILES = {"dance.glsl": GLSL, "manifest.json": MANIFEST, "LICENSE": b"MIT", "THIRD_PARTY_NOTICES.md": b"MIT"}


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
        self.publish(FILES)

    def publish(self, files, version="1"):
        self.body = archive(files)
        self.pack = {
            "id": "dance", "folder": "dance", "title": "Dance", "version": version, "description": "Dancers",
            "count": sum(name.endswith(".glsl") for name in files), "bytes": len(self.body),
            "unpackedBytes": sum(map(len, files.values())), "sha256": hashlib.sha256(self.body).hexdigest(),
            "asset": "dance.zip", "url": packs.PACK_DOWNLOAD_PREFIX + "dance.zip", "preview": ["Dancer"],
        }

    def open(self, url, *, headers, cancel):
        self.calls.append(url)
        if self.offline:
            raise MediaError(503, "MEDIA_CONNECT_FAILED", "offline")
        catalog = url == packs.SHADERS_PACKS_CATALOG_URL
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


class ShaderPacksManagerTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.manager = packs.ShaderPackManager(packs.shaders_packs_dir(self.tmp_path), connector=Release())

    def tearDown(self):
        self.assertTrue(self.manager.close())
        self._tmp.cleanup()

    def test_catalog_and_release_policy(self):
        release = self.manager.connector
        good = release.pack
        invalid = [
            {"id": "../bad"}, {"folder": "aux"}, {"count": True}, {"sha256": "xyz"}, {"preview": "bad"},
            {"bytes": packs.MAX_PACK_ZIP_BYTES + 1}, {"unpackedBytes": packs.MAX_PACK_UNPACKED_BYTES + 1},
            {"url": good["url"].replace("shader-packs", "models3d-packs")}, {"url": good["url"] + "?a=b"},
            {"url": good["url"].replace("https:", "http:")}, {"asset": "../dance.zip"},
        ]
        for fields in invalid:
            self.assertFalse(packs.parse_pack_catalog({"packs": [dict(good, **fields)]}))
        self.assertEqual(packs.parse_pack_catalog({"packs": [good, good, dict(good, id="other")]}), [good])
        self.assertIs(self.manager.get_catalog()["packs"][0]["installed"], False)
        self.assertEqual(self.manager.get_catalog()["packs"][0]["preview"], ["Dancer"])
        self.assertEqual(release.calls, [packs.SHADERS_PACKS_CATALOG_URL])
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
        self.manager.start_install("dance")
        finish(self.manager)
        folder = self.manager.packs_dir() / "dance"
        self.assertEqual(packs.read_pack_marker(folder, "dance")["count"], 1)
        self.assertEqual(set(p.name for p in folder.iterdir()), {*FILES, packs.PACK_MARKER_FILENAME})
        first = self.manager.manifest()["shaders"][0]
        self.assertEqual(first["title"], "Twist")
        self.manager.connector.publish({**FILES, "dance.glsl": b"bad"}, "2")
        self.assertTrue(self.manager.get_catalog(refresh=True)["packs"][0]["updateAvailable"])
        self.manager.start_install("dance")
        self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_ARCHIVE_REJECTED")
        self.assertEqual((folder / "dance.glsl").read_bytes(), GLSL)
        self.manager.connector.publish({**FILES, "dance.glsl": GLSL + b"\n"}, "2")
        self.manager.get_catalog(refresh=True)
        self.manager.start_install("dance")
        finish(self.manager)
        self.assertEqual(self.manager.installed()[0]["version"], "2")
        self.assertEqual(self.manager.manifest()["shaders"][0]["id"], first["id"])
        self.assertEqual((folder / "LICENSE").read_bytes(), FILES["LICENSE"])
        self.assertEqual(self.manager.remove_pack("dance"), {"removed": "dance", "installed": []})
        self.assertFalse(folder.exists())

    def test_checksum_before_extract(self):
        self.manager.connector.pack["sha256"] = "0" * 64
        with mock.patch.object(self.manager, "extract_zip") as extract:
            self.manager.start_install("dance")
            self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_CHECKSUM_MISMATCH")
            extract.assert_not_called()
        self.assertEqual(self.manager.installed(), [])

    def test_swap_failure_restores_previous_pack(self):
        self.manager.start_install("dance")
        finish(self.manager)
        self.manager.connector.publish({**FILES, "dance.glsl": GLSL + b"\n"}, "2")
        self.manager.get_catalog(refresh=True)
        rename = packs.packs.os.rename

        def fault(source, target):
            if source.name.startswith(".pack-stage-"):
                raise PermissionError("staged rename refused")
            return rename(source, target)

        with mock.patch.object(packs.packs.os, "rename", side_effect=fault):
            self.manager.start_install("dance")
            self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_REPLACE_FAILED")
        self.assertEqual(self.manager.installed()[0]["version"], "1")
        self.assertEqual(self.manager.file("dance/dance.glsl"), GLSL)

    def test_unmarked_folder_is_private(self):
        folder = self.manager.packs_dir() / "dance"
        folder.mkdir(parents=True)
        (folder / "dance.glsl").write_bytes(GLSL)
        self.assertFalse(self.manager.manifest()["shaders"])
        with self.assertRaises(ApiError):
            self.manager.file("dance/dance.glsl")
        with self.assertRaises(ApiError):
            self.manager.start_install("dance")
        with self.assertRaises(ApiError):
            self.manager.remove_pack("dance")
        (folder / packs.PACK_MARKER_FILENAME).write_text(
            json.dumps({"id": "dance", "folder": "dance", "version": "1"}), encoding="utf-8")
        self.assertEqual(self.manager.installed(), [])
        with self.assertRaises(ApiError):
            self.manager.remove_pack("dance")
        self.assertEqual((folder / "dance.glsl").read_bytes(), GLSL)

    def test_bad_entries(self):
        link = zipfile.ZipInfo("link.glsl")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for name in (link, "a.js", "../bad.glsl", "folder/file.glsl", "bad\\file.glsl", "/bad.glsl",
                     "a.glsl:bad", "CON.glsl", "DANCE.GLSL", "folder/", ".worldmedia-pack.json"):
            with self.subTest(name=name), self.assertRaises(packs.PackInstallError):
                packs.extract_pack_zip(io.BytesIO(archive({**FILES, name: GLSL})), self.tmp_path)

    def test_bad_contents(self):
        invalid = [{**FILES, "dance.glsl": value} for value in [
            GLSL + b"\xff", GLSL + b"\x00", GLSL + b" " * shaders.MAX_SHADER_BYTES,
            b"#version 100\nvoid main() {}", b"#version 300 es\n// void main() {}",
            b"// #version 300 es\nvoid main() {}", b"#version 300 es\nvoid mainImage() {}",
        ]]
        invalid += [{key: value for key, value in FILES.items() if key != missing} for missing in FILES]
        invalid += [{**FILES, "LICENSE": b"\0"}, {**FILES, "manifest.json": b"["},
                    {**FILES, "manifest.json": b'{"shaders": [{"file": "other.glsl"}]}'},
                    {**FILES, "THIRD_PARTY_NOTICES.md": b"\xff"}]
        for i, files in enumerate(invalid):
            stage = self.tmp_path / str(i)
            stage.mkdir()
            with self.subTest(case=i), self.assertRaises(packs.PackInstallError):
                packs.extract_pack_zip(io.BytesIO(archive(files)), stage)

    def test_mismatched_catalog_count_and_shutdown(self):
        self.manager.connector.pack["count"] = 2
        self.manager.start_install("dance")
        self.assertEqual(finish(self.manager, "error")["errorCode"], "PACK_ARCHIVE_REJECTED")
        self.assertEqual(self.manager.installed(), [])
        self.manager.connector.gate = threading.Event()
        self.manager.start_install("dance")
        self.assertTrue(self.manager.connector.gate.wait(2))
        self.assertTrue(self.manager.close())
        finish(self.manager, "cancelled")
        with self.assertRaises(ApiError) as err:
            self.manager.start_install("dance")
        self.assertEqual(err.exception.code, "PACKS_CLOSING")


class ShaderPacksHttpTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self._tmp.name)
        self.manager = packs.ShaderPackManager(packs.shaders_packs_dir(self.tmp_path), connector=Release())
        self._p1 = mock.patch.object(server, "SHADERS_PACKS", self.manager)
        self._p2 = mock.patch.object(server, "SHADERS_DIR", shaders.shaders_dir(self.tmp_path))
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
            connection.request(method, path if path.startswith("/") else packs.SHADERS_PACKS_PREFIX + path,
                               json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            return response.status, response.headers, response.read()
        finally:
            connection.close()

    def test_control_auth_and_limits(self):
        for method, names in [("GET", ("manifest", "catalog", "status")), ("HEAD", ("manifest", "files/dance/dance.glsl", "/api/v1/shaders/files/a.glsl", "/api/v1/shaders/manifest")),
                              ("POST", ("install", "remove", "cancel"))]:
            for name in names:
                self.assertEqual(self.call(method, name, auth=False)[0], 403)
                self.assertEqual(self.call(method, name, Origin="http://example.org")[0], 403)
                self.assertEqual(self.call(method, name, **{"X-WorldMedia-Token": "bad"})[0], 403)
                self.assertEqual(self.call(method, name + "?x=1")[0], 400)
                if method == "POST":
                    self.assertEqual(self.call(method, name, **{"Content-Length": "1025"})[0], 413)
                    self.assertEqual(self.call(method, name, {"extra": True})[0], 400)
        for method, path, allowed in [
            ("GET", "install", "POST"), ("HEAD", "remove", "POST"), ("PATCH", "cancel", "POST"),
            ("POST", "manifest", "GET, HEAD"), ("PUT", "files/dance/a.glsl", "GET, HEAD"),
            ("OPTIONS", "catalog", "GET, HEAD"), ("DELETE", "status", "GET, HEAD"),
            ("POST", "/api/v1/shaders/manifest", "GET, HEAD"),
            ("TRACE", "/api/v1/shaders/files/a.glsl", "GET, HEAD"),
        ]:
            with self.subTest(method=method, path=path):
                self.assertEqual(self.call(method, path, auth=False)[0], 403)
                status, headers, _ = self.call(method, path)
                self.assertEqual((status, headers["Allow"]), (405, allowed))
        self.assertEqual(self.call("GET", "status")[0], 200)
        self.assertEqual(self.call("HEAD", "status")[::2], (200, b""))
        status, headers, _ = self.call("GET", "status", {})
        self.assertTrue(status == 400 and headers["Connection"] == "close")
        self.assertFalse(self.manager.connector.calls)

    def test_http_install_shader_and_remove(self):
        self.assertEqual(self.call("GET", "catalog?refresh=1")[0], 200)
        self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 200)
        finish(self.manager)
        self.assertEqual(self.call("HEAD", "manifest")[::2], (200, b""))
        item, = json.loads(self.call("GET", "manifest")[2])["data"]["shaders"]
        self.assertEqual(item, {
            "id": item["id"], "slug": "dance", "title": "Twist", "collection": "music",
            "folder": "dance", "packId": "dance", "packTitle": "Dance", "style": "study",
            "bytes": len(GLSL), "has_time": True, "has_open": True, "has_light": False, "has_cam": False,
            "url": "/api/v1/shaders-packs/files/dance/dance.glsl",
        })
        self.assertRegex(item["id"], r"^shader_[0-9a-f]{32}$")
        url = item["url"]
        self.assertEqual(self.call("GET", url)[::2], (200, GLSL))
        status, headers, body = self.call("HEAD", url)
        self.assertEqual((status, body), (200, b""))
        self.assertEqual(int(headers["Content-Length"]), len(GLSL))
        self.assertEqual(headers["Content-Type"], "text/plain; charset=utf-8")
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        extra = self.manager.packs_dir() / "dance" / "extra.glsl"
        extra.write_bytes(GLSL)
        self.assertEqual(len(self.manager.manifest()["shaders"]), 1)
        for bad in ("dance/LICENSE", "dance/%2e%2e/dance.glsl", "dance.glsl", "dance/deep/a.glsl",
                    "dance/%64ance.glsl", "dance%2Fdance.glsl", "dance/dance.glsl%00", "dance%5Cdance.glsl",
                    "dance/CON.glsl", "dance/extra.glsl"):
            self.assertEqual(self.call("GET", "files/" + bad)[0], 404)
        self.assertEqual(self.call("POST", "remove", {"id": "dance"})[0], 200)
        self.assertEqual(self.call("GET", url)[0], 404)

    def test_personal(self):
        folder = server.SHADERS_DIR / "My Work"
        folder.mkdir(parents=True)
        raw = GLSL.replace(b"uTime", b"iTime").replace(b"\n", b"\r\n")
        (folder / "day one.glsl").write_bytes(raw)
        (folder / "bad.glsl").write_bytes(b"bad")
        item, = json.loads(self.call("GET", "/api/v1/shaders/manifest")[2])["data"]["shaders"]
        self.assertEqual(item["style"], "shadertoy")
        self.assertEqual(item["url"], "/api/v1/shaders/files/My%20Work/day%20one.glsl")
        self.assertEqual(self.call("GET", item["url"])[::2], (200, raw))
        self.assertEqual(self.call("GET", "/api/v1/shaders/files/%2e%2e/a.glsl")[0], 404)
        self.assertFalse(self.manager.installed())
        (folder / "day one.glsl").write_bytes(b"invalid")
        self.assertEqual(self.call("GET", item["url"])[0], 404)

    def test_cancel(self):
        self.manager.start_install("dance")
        finish(self.manager)
        self.manager.connector.gate = threading.Event()
        self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 200)
        self.assertTrue(self.manager.connector.gate.wait(2))
        self.assertEqual(self.call("POST", "install", {"id": "dance"})[0], 409)
        self.assertEqual(self.call("POST", "cancel", {})[0], 200)
        finish(self.manager, "cancelled")
        self.assertEqual(self.manager.file("dance/dance.glsl"), GLSL)
