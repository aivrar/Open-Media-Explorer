"""The user's own 3D folder for the Visualizer (worldmedia_models3d.py): read
only, strict names, nothing outside the folder, GET and HEAD only."""

from __future__ import annotations

import http.client
import json
import os
import stat
import struct
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

import worldmedia_models3d as models3d
import worldmedia_server


def glb(description: dict | None = None, padding: int = 0) -> bytes:
    """A small binary glTF: the header, a JSON chunk and `padding` bytes."""
    text = json.dumps(description or {"asset": {"version": "2.0"}}).encode("utf-8")
    text += b" " * ((4 - len(text) % 4) % 4)
    body = struct.pack("<II", len(text), 0x4E4F534A) + text
    if padding:
        extra = b"\0" * (padding + (4 - padding % 4) % 4)
        body += struct.pack("<II", len(extra), 0x004E4942) + extra
    return struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body


class FolderTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / "WorldMediaWindows-data" / "models3d"

    def make(self) -> Path:
        self.root.mkdir(parents=True)
        return self.root

    def test_a_missing_or_empty_folder_is_an_empty_list_and_is_never_created(self) -> None:
        self.assertEqual(models3d.build_user_models3d_manifest(self.root), {"version": 1, "models": []})
        self.assertFalse(self.root.exists(), "the folder is not made by listing it")
        self.make()
        self.assertEqual(models3d.build_user_models3d_manifest(self.root), {"version": 1, "models": []})
        self.assertEqual(models3d.models3d_dir(self.base / "data"), self.base / "data" / "models3d")

    def test_loose_glb_files_are_found_with_clean_titles_and_others_ignored(self) -> None:
        root = self.make()
        (root / "my_robot.glb").write_bytes(glb())
        (root / "dancer-2.glb").write_bytes(glb({"asset": {"version": "2.0"}, "skins": [{"joints": [0]}]}))
        (root / "notes.txt").write_text("hello", encoding="utf-8")
        (root / "cover.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"\0" * 16)
        (root / "fake.glb").write_bytes(b"not a model at all")
        (root / "empty.glb").write_bytes(b"")
        (root / ".hidden.glb").write_bytes(glb())
        (root / "UPPER.GLB").write_bytes(glb())
        (root / "folder.glb").mkdir()
        manifest = models3d.build_user_models3d_manifest(root)
        self.assertEqual(manifest["version"], 1)
        self.assertEqual(
            [(m["id"], m["title"], m["file"], m["animated"]) for m in manifest["models"]],
            [("user3d:dancer-2.glb", "Dancer 2", "dancer-2.glb", True), ("user3d:my_robot.glb", "My Robot", "my_robot.glb", False)],
        )

    def test_oversized_files_are_left_out(self) -> None:
        root = self.make()
        (root / "small.glb").write_bytes(glb())
        (root / "big.glb").write_bytes(glb())
        with mock.patch.object(models3d, "MAX_MODEL3D_FILE_BYTES", 64):
            (root / "big.glb").write_bytes(glb(padding=128))
            names = [m["file"] for m in models3d.build_user_models3d_manifest(root)["models"]]
            self.assertEqual(names, ["small.glb"])
            self.assertIsNone(models3d.safe_model3d_file(root, "big.glb"))

    def test_the_manifest_keeps_safe_fields_only_and_lists_its_models_first(self) -> None:
        root = self.make()
        (root / "zebra.glb").write_bytes(glb())
        (root / "alpha.glb").write_bytes(glb())
        (root / "manifest.json").write_text(json.dumps({
            "version": 1,
            "models": [
                {"id": "evil:../../x", "title": "  Zebra\u0007 Dancer  ", "file": "zebra.glb", "tags": ["Dancer", "a/b", 7, "dancer"],
                 "rig": "humanoid", "animated": True, "script": "alert(1)"},
                {"title": "Missing", "file": "missing.glb"},
                {"title": "Escape", "file": "../secret.glb"},
                {"title": "Folder", "file": "sub/file.glb"},
                "nonsense",
            ],
        }), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(models[0], {
            "id": "user3d:zebra.glb", "title": "Zebra Dancer", "file": "zebra.glb", "tags": ["dancer"], "animated": True, "rig": "humanoid",
        })
        self.assertEqual([m["file"] for m in models], ["zebra.glb", "alpha.glb"], "loose files after the manifest's, each once")

    def test_a_broken_or_huge_manifest_is_ignored_and_the_loose_files_still_show(self) -> None:
        root = self.make()
        (root / "one.glb").write_bytes(glb())
        for text in ("{not json", json.dumps({"models": "nope"}), json.dumps([1, 2]), '{"models": [NaN]}'):
            (root / "manifest.json").write_text(text, encoding="utf-8")
            self.assertEqual([m["file"] for m in models3d.build_user_models3d_manifest(root)["models"]], ["one.glb"], text)
        with mock.patch.object(models3d, "MAX_MANIFEST_BYTES", 8):
            (root / "manifest.json").write_text(json.dumps({"models": [{"file": "one.glb", "title": "Named"}]}), encoding="utf-8")
            self.assertEqual(models3d.build_user_models3d_manifest(root)["models"][0]["title"], "One")

    def test_names_are_strict(self) -> None:
        root = self.make()
        (root / "ok.glb").write_bytes(glb())
        self.assertEqual(models3d.safe_model3d_file(root, "ok.glb"), (root / "ok.glb").resolve())
        for name in ("../ok.glb", "..", "sub/ok.glb", "sub\\ok.glb", "%2e%2e%2fok.glb", "ok.glb.txt", "ok.stl", ".glb", "",
                     "a" * 121 + ".glb", "ok.glb\0", "ok .glb", "C:ok.glb", "a..b.glb", "foo..glb",
                     "CON.glb", "con.glb", "NUL.glb", "nul.extra.glb", "PRN.glb", "AUX.glb", "COM1.glb", "LPT9.glb"):
            self.assertIsNone(models3d.safe_model3d_file(root, name), name)
            self.assertFalse(models3d.valid_model3d_name(name), name)

    def test_manifest_deduplicates_case_insensitively(self) -> None:
        root = self.make()
        (root / "robot.glb").write_bytes(glb())
        (root / "manifest.json").write_text(json.dumps({
            "version": 1,
            "models": [{"title": "My Robot", "file": "Robot.glb"}],
        }), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 1)
        self.assertEqual(models[0]["file"].lower(), "robot.glb")

    def test_links_that_leave_the_folder_are_refused(self) -> None:
        root = self.make()
        outside = self.base / "secret.glb"
        outside.write_bytes(glb())
        link = root / "secret.glb"
        try:
            os.symlink(outside, link)
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available here")
        self.assertIsNone(models3d.safe_model3d_file(root, "secret.glb"))
        self.assertEqual(models3d.build_user_models3d_manifest(root)["models"], [])
        inside = root / "real.glb"
        inside.write_bytes(glb())
        os.symlink(inside, root / "alias.glb")
        self.assertIsNone(models3d.safe_model3d_file(root, "alias.glb"), "any link at all is refused")

    def test_a_link_or_a_file_resolving_outside_is_refused_without_real_links(self) -> None:
        # The same checks where this computer cannot make symbolic links.
        root = self.make()
        (root / "ok.glb").write_bytes(glb())
        outside = self.base / "elsewhere.glb"
        outside.write_bytes(glb())
        self.assertIsNotNone(models3d.safe_model3d_file(root, "ok.glb"))
        real_lstat = os.lstat

        def link_lstat(path, *args, **kwargs):
            info = real_lstat(path, *args, **kwargs)
            if str(path).endswith("ok.glb"):
                values = list(info)
                values[0] = stat.S_IFLNK | 0o777
                return os.stat_result(values)
            return info

        with mock.patch.object(models3d.os, "lstat", link_lstat):
            self.assertIsNone(models3d.safe_model3d_file(root, "ok.glb"))
            self.assertEqual(models3d.build_user_models3d_manifest(root)["models"], [])
        real_resolve = Path.resolve

        def escaping_resolve(path, *args, **kwargs):
            return outside if path.name == "ok.glb" else real_resolve(path, *args, **kwargs)

        with mock.patch.object(Path, "resolve", escaping_resolve):
            self.assertIsNone(models3d.safe_model3d_file(root, "ok.glb"))

    def test_a_big_folder_lists_every_model_up_to_500(self) -> None:
        self.assertEqual(models3d.MAX_MODELS, 500)
        root = self.make()
        model = glb()
        for index in range(260):
            (root / f"model_{index:03d}.glb").write_bytes(model)
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 260, "more than the old 200")
        self.assertEqual([m["file"] for m in models], [f"model_{index:03d}.glb" for index in range(260)])
        for index in range(260, 520):
            (root / f"model_{index:03d}.glb").write_bytes(model)
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 500, "at most MAX_MODELS")
        self.assertEqual(models[-1]["file"], "model_499.glb")
        self.assertEqual(len({m["id"] for m in models}), 500)

    def test_a_manifest_of_hundreds_of_models_over_256_kb_is_read(self) -> None:
        self.assertEqual(models3d.MAX_MANIFEST_BYTES, 1024 * 1024)
        root = self.make()
        model = glb()
        entries = []
        for index in range(450):
            name = f"model_{index:03d}.glb"
            (root / name).write_bytes(model)
            entries.append({"file": name, "title": f"Named {index} " + "x" * 100, "tags": [f"tag{tag}" for tag in range(16)]})
        text = json.dumps({"version": 1, "models": entries, "notes": "n" * 200_000})
        self.assertGreater(len(text), 256 * 1024)
        self.assertLess(len(text), models3d.MAX_MANIFEST_BYTES)
        (root / "manifest.json").write_text(text, encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 450)
        self.assertTrue(all(m["title"].startswith("Named ") for m in models), "the manifest's titles, not the file names")
        self.assertEqual(models[449]["tags"], [f"tag{tag}" for tag in range(16)])
        (root / "manifest.json").write_text(json.dumps({"models": entries, "notes": "n" * (1024 * 1024)}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 450, "a manifest over 1 MB is ignored; the loose files still show")
        self.assertEqual(models[0]["title"], "Model 000")


class RouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        cls.port = cls.server.server_port
        cls.origin = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self) -> None:
        with worldmedia_server._rate_lock:
            worldmedia_server._rate_log.clear()
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / "WorldMediaWindows-data" / "models3d"
        patcher = mock.patch.object(worldmedia_server, "MODELS3D_DIR", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.token = worldmedia_server.SESSION_TOKEN

    def request(self, method: str, path: str, headers: dict[str, str] | None = None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        connection.putheader("Host", f"127.0.0.1:{self.port}")
        for name, value in (headers or {}).items():
            connection.putheader(name, value)
        connection.endheaders()
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response, data

    def headers(self, **overrides: str) -> dict[str, str]:
        headers = {"Origin": self.origin, "X-WorldMedia-Token": self.token}
        headers.update(overrides)
        return {name: value for name, value in headers.items() if value}

    def test_an_empty_folder_lists_nothing(self) -> None:
        response, data = self.request("GET", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(data)["data"], {"version": 1, "models": []})
        self.assertFalse(self.root.exists())

    def test_the_routes_are_checked_like_other_get_routes(self) -> None:
        self.root.mkdir(parents=True)
        (self.root / "robot.glb").write_bytes(glb())
        for path in (models3d.MODELS3D_MANIFEST_ROUTE, "/api/v1/models3d/robot.glb"):
            for headers, code in (
                (self.headers(**{"X-WorldMedia-Token": ""}), "INVALID_TOKEN"),
                (self.headers(**{"X-WorldMedia-Token": "wrong"}), "INVALID_TOKEN"),
                (self.headers(Origin="http://evil.example"), "INVALID_ORIGIN"),
            ):
                response, data = self.request("GET", path, headers)
                self.assertEqual(response.status, 403, path)
                self.assertEqual(json.loads(data)["error"]["code"], code, path)
            response, data = self.request("GET", path + "?x=1", self.headers())
            self.assertEqual(response.status, 400)
            for method in ("POST", "PUT", "DELETE"):
                response, _ = self.request(method, path, self.headers())
                self.assertIn(response.status, {403, 405}, (method, path))

    def test_a_model_is_served_read_only_with_safe_headers(self) -> None:
        self.root.mkdir(parents=True)
        body = glb(padding=40)
        (self.root / "robot.glb").write_bytes(body)
        response, data = self.request("GET", "/api/v1/models3d/robot.glb", self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual(data, body)
        self.assertEqual(response.getheader("Content-Type"), "model/gltf-binary")
        self.assertEqual(response.getheader("Content-Length"), str(len(body)))
        self.assertEqual(response.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        response, data = self.request("HEAD", "/api/v1/models3d/robot.glb", self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual(data, b"")
        self.assertEqual(response.getheader("Content-Length"), str(len(body)))
        self.assertEqual((self.root / "robot.glb").read_bytes(), body, "never changed")
        response, data = self.request("GET", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        self.assertEqual([m["file"] for m in json.loads(data)["data"]["models"]], ["robot.glb"])
        head_resp, head_data = self.request("HEAD", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        self.assertEqual(head_resp.status, 200)
        self.assertEqual(head_data, b"")
        self.assertEqual(head_resp.getheader("Content-Length"), str(len(data)))

    def test_paths_outside_the_folder_and_other_files_are_refused(self) -> None:
        self.root.mkdir(parents=True)
        (self.root / "robot.glb").write_bytes(glb())
        (self.root / "notes.txt").write_text("hi", encoding="utf-8")
        (self.root / "fake.glb").write_bytes(b"nope nope nope")
        (self.base / "WorldMediaWindows-data" / "secret.glb").write_bytes(glb())
        sub = self.root / "sub"
        sub.mkdir()
        (sub / "file.glb").write_bytes(glb())
        for path in (
            "/api/v1/models3d/../secret.glb", "/api/v1/models3d/%2e%2e/secret.glb", "/api/v1/models3d/%2e%2e%2fsecret.glb",
            "/api/v1/models3d/sub/file.glb", "/api/v1/models3d/sub%2ffile.glb", "/api/v1/models3d/notes.txt",
            "/api/v1/models3d/fake.glb", "/api/v1/models3d/missing.glb", "/api/v1/models3d/", "/api/v1/models3d/..%5csecret.glb",
            "/api/v1/models3d/CON.glb", "/api/v1/models3d/NUL.glb", "/api/v1/models3d/a..b.glb",
        ):
            response, data = self.request("GET", path, self.headers())
            self.assertIn(response.status, {400, 403, 404}, path)
            self.assertNotEqual(response.getheader("Content-Type"), "model/gltf-binary", path)

    def test_a_big_folder_is_listed_whole_over_the_route(self) -> None:
        self.root.mkdir(parents=True)
        model = glb()
        for index in range(230):
            (self.root / f"model_{index:03d}.glb").write_bytes(model)
        response, data = self.request("GET", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        self.assertEqual(response.status, 200)
        models = json.loads(data)["data"]["models"]
        self.assertEqual(len(models), 230)
        self.assertEqual(models[229]["id"], "user3d:model_229.glb")
        response, data = self.request("GET", f"{models3d.MODELS3D_FILE_PREFIX}model_229.glb", self.headers())
        self.assertEqual(response.status, 200)
        self.assertEqual(data, model)


if __name__ == "__main__":
    unittest.main()
