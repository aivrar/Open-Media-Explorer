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

MAX_DEPTH = models3d.MAX_SUBDIR_DEPTH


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
                {"title": "Missing in a folder", "file": "sub/file.glb"},
                {"title": "Up and out", "file": "sub/../zebra.glb"},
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
        for name in ("../ok.glb", "..", "sub\\ok.glb", "%2e%2e%2fok.glb", "ok.glb.txt", "ok.stl", ".glb", "",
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

    def test_a_big_folder_lists_every_model_up_to_max_models(self) -> None:
        self.assertEqual(models3d.MAX_MODELS, 5000)
        root = self.make()
        model = glb()
        for index in range(520):
            (root / f"model_{index:03d}.glb").write_bytes(model)
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 520, "more than the old 500")
        self.assertEqual([m["file"] for m in models], [f"model_{index:03d}.glb" for index in range(520)])
        # The cap (made small here to keep the test quick) counts subfolder models too.
        (root / "zoo").mkdir()
        for index in range(20):
            (root / "zoo" / f"animal_{index:02d}.glb").write_bytes(model)
        with mock.patch.object(models3d, "MAX_MODELS", 530):
            models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 530, "at most MAX_MODELS")
        self.assertEqual(models[519]["file"], "model_519.glb", "the top folder's files come first")
        self.assertEqual(models[-1]["file"], "zoo/animal_09.glb")
        self.assertEqual(len({m["id"] for m in models}), 530)

    def test_the_real_cap_takes_more_than_2000_models_and_stops_at_5000(self) -> None:
        # MAX_MODELS unpatched. The walk and the per-file check are stood in
        # for, so thousands of files need not be written.
        root = self.make()
        names = [f"model_{index:04d}.glb" for index in range(5100)]

        def passes(top, name, _folders, *, skin=False):
            return top / name, False

        with mock.patch.object(models3d, "_checked_model", passes):
            with mock.patch.object(models3d, "_walk_folders", lambda _root: iter([((), names)])):
                walked = models3d.build_user_models3d_manifest(root)["models"]
            (root / "manifest.json").write_text(
                json.dumps({"models": [{"file": name, "title": "Named"} for name in names]}), encoding="utf-8")
            listed = models3d.build_user_models3d_manifest(root)["models"]
        for models in (walked, listed):
            self.assertEqual(len(models), 5000)
            self.assertEqual(models[2000]["file"], "model_2000.glb", "past the old 2000")
            self.assertEqual(models[-1]["file"], "model_4999.glb")
        self.assertEqual({m["title"] for m in listed}, {"Named"}, "all from the manifest")

    def test_a_manifest_of_hundreds_of_models_over_256_kb_is_read(self) -> None:
        self.assertEqual(models3d.MAX_MANIFEST_BYTES, 5 * 1024 * 1024)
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
        (root / "manifest.json").write_text(json.dumps({"models": entries, "notes": "n" * (3 * 1024 * 1024)}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertTrue(models[0]["title"].startswith("Named "), "over the old 2 MB: still read")
        (root / "manifest.json").write_text(json.dumps({"models": entries, "notes": "n" * (5 * 1024 * 1024)}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(root)["models"]
        self.assertEqual(len(models), 450, "a manifest over 5 MB is ignored; the loose files still show")
        self.assertEqual(models[0]["title"], "Model 000")


class SubfolderTests(unittest.TestCase):
    """Models sorted into subfolders: found, named and served; nothing outside."""

    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.root = self.base / "WorldMediaWindows-data" / "models3d"
        self.root.mkdir(parents=True)

    def put(self, relative: str, body: bytes | None = None) -> Path:
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(glb() if body is None else body)
        return path

    def test_subfolders_are_found_in_order_with_their_folder(self) -> None:
        self.put("zebra.glb")
        self.put("robot.glb")
        self.put("aliens/alien_gray.glb", glb({"asset": {"version": "2.0"}, "skins": [{"joints": [0]}]}))
        self.put("aliens/Alien-Blue.glb")
        self.put("dancers/duos/club_pair.glb")
        self.put("dancers/solo.glb")
        self.put("My Dancers/duo_punk.glb")
        self.put("a/b/c/d/deepest.glb")
        self.put("a/b/c/d/e/too_deep.glb")
        self.put(".hidden/secret.glb")
        self.put("aliens/.hidden.glb")
        self.put("aliens/notes.txt", b"hello")
        self.put("aliens/fake.glb", b"not a model at all")
        self.put("bad..dots/x.glb")
        self.put("_under/x.glb")
        models = models3d.build_user_models3d_manifest(self.root)["models"]
        self.assertEqual([m["file"] for m in models], [
            "robot.glb", "zebra.glb",
            "a/b/c/d/deepest.glb",
            "aliens/Alien-Blue.glb", "aliens/alien_gray.glb",
            "dancers/solo.glb", "dancers/duos/club_pair.glb",
            "My Dancers/duo_punk.glb",
        ])
        by_file = {m["file"]: m for m in models}
        self.assertEqual(by_file["robot.glb"], {
            "id": "user3d:robot.glb", "title": "Robot", "file": "robot.glb", "tags": [], "animated": False,
        }, "a top-folder model has no folder field")
        self.assertEqual(by_file["aliens/alien_gray.glb"], {
            "id": "user3d:aliens/alien_gray.glb", "title": "Alien Gray", "file": "aliens/alien_gray.glb", "tags": [],
            "animated": True, "folder": "aliens",
        })
        self.assertEqual(by_file["dancers/duos/club_pair.glb"]["folder"], "dancers/duos")
        self.assertEqual(by_file["dancers/duos/club_pair.glb"]["title"], "Club Pair", "the title is the file name alone")
        self.assertEqual(by_file["My Dancers/duo_punk.glb"]["folder"], "My Dancers")
        self.assertEqual(by_file["a/b/c/d/deepest.glb"]["folder"], "a/b/c/d")
        for relative in ("aliens/alien_gray.glb", "My Dancers/duo_punk.glb", "a/b/c/d/deepest.glb"):
            self.assertEqual(models3d.safe_model3d_file(self.root, relative), (self.root / relative).resolve(), relative)
        self.assertIsNone(models3d.safe_model3d_file(self.root, "a/b/c/d/e/too_deep.glb"), "deeper than MAX_SUBDIR_DEPTH")
        self.assertIsNone(models3d.safe_model3d_file(self.root, ".hidden/secret.glb"))
        self.assertIsNone(models3d.safe_model3d_file(self.root, "aliens/fake.glb"))
        self.assertIsNone(models3d.safe_model3d_file(self.root, "aliens"), "a folder is not a model")
        self.assertIsNone(models3d.safe_model3d_file(self.root, "robot.glb/x.glb"), "a file is not a folder")

    def test_paths_are_strict(self) -> None:
        self.put("sub/ok.glb")
        self.put("ok.glb")
        self.assertEqual(MAX_DEPTH, 4)
        for name in ("sub/ok.glb", "My Dancers/ok.glb", "a/b/c/d/ok.glb", "x.y/ok.glb", "A1 b_c-d.e/ok.glb", "f" * 60 + "/ok.glb"):
            self.assertTrue(models3d.valid_model3d_name(name), name)
        for name in (
            "../ok.glb", "sub/../ok.glb", "sub/..", "sub\\ok.glb", "%2e%2e%2fok.glb", "sub/%2e%2e/ok.glb", "sub%2fok.glb",
            "My%20Dancers/ok.glb", "/ok.glb", "sub/", "sub//ok.glb", ".hidden/ok.glb", "_sub/ok.glb", " sub/ok.glb", "sub /ok.glb",
            "sub./ok.glb", "a..b/ok.glb", "CON/ok.glb", "con.d/ok.glb", "nul /ok.glb", "LPT1/ok.glb", "sub/CON.glb", "sub/ok .glb",
            "sub/.ok.glb", "a/b/c/d/e/ok.glb", "f" * 61 + "/ok.glb", "sub\x00/ok.glb", "sub\n/ok.glb", "sub\t/ok.glb", "C:/ok.glb",
            "sub:x/ok.glb", "sub/ok.glb/", "/".join(["d" * 58] * 4) + "/ok.glb", None, 7,
        ):
            self.assertFalse(models3d.valid_model3d_name(name), repr(name))
            if isinstance(name, str):
                self.assertIsNone(models3d.safe_model3d_file(self.root, name), repr(name))

    def test_a_manifest_may_name_subfolder_models(self) -> None:
        self.put("aliens/alien_gray.glb")
        self.put("robot.glb")
        (self.root / "manifest.json").write_text(json.dumps({"models": [
            {"file": "aliens/alien_gray.glb", "title": "The Gray One", "tags": ["alien"]},
            {"file": "aliens/missing.glb", "title": "Missing"},
            {"file": "aliens/../robot.glb", "title": "Escape"},
            {"file": "ALIENS/ALIEN_GRAY.GLB", "title": "Again"},
        ]}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(self.root)["models"]
        self.assertEqual(models[0], {
            "id": "user3d:aliens/alien_gray.glb", "title": "The Gray One", "file": "aliens/alien_gray.glb", "tags": ["alien"],
            "animated": False, "folder": "aliens",
        })
        self.assertEqual([m["file"] for m in models], ["aliens/alien_gray.glb", "robot.glb"], "each model once")

    def test_linked_subfolders_and_files_are_refused(self) -> None:
        outside = self.base / "outside"
        outside.mkdir()
        (outside / "secret.glb").write_bytes(glb())
        inside = self.put("real/inside.glb")
        try:
            os.symlink(outside, self.root / "linked", target_is_directory=True)
            os.symlink(self.root / "real", self.root / "alias", target_is_directory=True)
            os.symlink(inside, self.root / "real" / "alias.glb")
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available here")
        self.assertIsNone(models3d.safe_model3d_file(self.root, "linked/secret.glb"))
        self.assertIsNone(models3d.safe_model3d_file(self.root, "alias/inside.glb"), "a link inside is refused too")
        self.assertIsNone(models3d.safe_model3d_file(self.root, "real/alias.glb"))
        self.assertEqual([m["file"] for m in models3d.build_user_models3d_manifest(self.root)["models"]], ["real/inside.glb"])

    def test_a_linked_or_junction_subfolder_is_refused_without_real_links(self) -> None:
        # The same checks where this computer cannot make links or junctions.
        self.put("aliens/alien_gray.glb")
        self.assertIsNotNone(models3d.safe_model3d_file(self.root, "aliens/alien_gray.glb"))
        real_lstat = os.lstat

        def faked(extra: dict | None, mode: int | None):
            def fake_lstat(path, *args, **kwargs):
                info = real_lstat(path, *args, **kwargs)
                if Path(path).name == "aliens":
                    values = list(info)
                    if mode is not None:
                        values[0] = mode
                    return os.stat_result(values, extra or {})
                return info
            return fake_lstat

        cases = (
            ("a symbolic link", None, stat.S_IFLNK | 0o777),
            ("a junction", {"st_reparse_tag": 0xA0000003}, None),
            ("not a folder", None, stat.S_IFREG | 0o644),
        )
        for label, extra, mode in cases:
            with mock.patch.object(models3d.os, "lstat", faked(extra, mode)):
                self.assertIsNone(models3d.safe_model3d_file(self.root, "aliens/alien_gray.glb"), label)
                self.assertEqual(models3d.build_user_models3d_manifest(self.root)["models"], [], label)
        outside = self.base / "elsewhere"
        outside.mkdir()
        real_resolve = Path.resolve

        def escaping_resolve(path, *args, **kwargs):
            return outside if path.name == "aliens" else real_resolve(path, *args, **kwargs)

        with mock.patch.object(Path, "resolve", escaping_resolve):
            self.assertIsNone(models3d.safe_model3d_file(self.root, "aliens/alien_gray.glb"), "a folder resolving outside")
        # A junction / name-surrogate reparse point on a .glb file or manifest.json is refused too.
        (self.root / "manifest.json").write_text(json.dumps({"models": [{"file": "aliens/alien_gray.glb", "title": "From Manifest"}]}), encoding="utf-8")

        def surrogate_on(target_name: str):
            def fake_lstat(path, *args, **kwargs):
                info = real_lstat(path, *args, **kwargs)
                if Path(path).name == target_name:
                    return os.stat_result(list(info), {"st_reparse_tag": 0xA000000C})
                return info
            return fake_lstat

        with mock.patch.object(models3d.os, "lstat", surrogate_on("alien_gray.glb")):
            self.assertIsNone(models3d.safe_model3d_file(self.root, "aliens/alien_gray.glb"), "file junction")
            self.assertEqual(models3d.build_user_models3d_manifest(self.root)["models"], [], "file junction unlisted")
        with mock.patch.object(models3d.os, "lstat", surrogate_on("manifest.json")):
            models = models3d.build_user_models3d_manifest(self.root)["models"]
            self.assertEqual(len(models), 1)
            self.assertEqual(models[0]["title"], "Alien Gray", "junction manifest.json is ignored")
        # A models_dir that is a regular file is refused cleanly.
        not_a_dir = self.base / "plain.txt"
        not_a_dir.write_text("hi", encoding="utf-8")
        self.assertIsNone(models3d.safe_model3d_file(not_a_dir, "aliens/alien_gray.glb"))

    def test_a_subfolder_manifest_names_only_its_own_models_with_titles_and_tags(self) -> None:
        self.put("root.glb")
        self.put("other/x.glb")
        self.put("aaa_showcase/aaa_head_demon_skull.glb")
        self.put("aaa_showcase/loose_one.glb")
        self.put("aaa_showcase/sub/deep.glb")
        (self.root / "aaa_showcase" / "manifest.json").write_text(json.dumps({"models": [
            {"file": "../root.glb", "title": "Escaped"},
            {"file": "..\\root.glb", "title": "Escaped Backslash"},
            {"file": "other/x.glb", "title": "Cross Folder"},
            {"file": "aaa_showcase/aaa_head_demon_skull.glb", "title": "Prefixed"},
            {"file": "sub/deep.glb", "title": "Nested"},
            {"file": "missing.glb", "title": "Missing"},
            {"file": "/root.glb", "title": "Absolute"},
            {"file": "C:root.glb", "title": "Drive"},
            {"file": "aaa_head_demon_skull.glb", "title": "  Demon   Skull ", "tags": ["Horror", "head", "bad/tag", 7],
             "animated": True, "rig": "mixamo", "extra": "dropped"},
        ]}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(self.root)["models"]
        self.assertEqual([m["file"] for m in models], [
            "root.glb", "aaa_showcase/aaa_head_demon_skull.glb", "aaa_showcase/loose_one.glb",
            "aaa_showcase/sub/deep.glb", "other/x.glb",
        ])
        self.assertEqual(models[1], {
            "id": "user3d:aaa_showcase/aaa_head_demon_skull.glb", "title": "Demon Skull",
            "file": "aaa_showcase/aaa_head_demon_skull.glb", "tags": ["horror", "head"], "animated": True,
            "folder": "aaa_showcase", "rig": "mixamo",
        })
        by_file = {m["file"]: m for m in models}
        self.assertEqual(by_file["root.glb"]["title"], "Root", "../ cannot name a file above the folder")
        self.assertEqual(by_file["other/x.glb"]["title"], "X", "another folder's file cannot be named")
        self.assertEqual(by_file["aaa_showcase/sub/deep.glb"]["title"], "Deep", "only plain names in the folder")
        self.assertEqual(by_file["aaa_showcase/loose_one.glb"]["title"], "Loose One")
        self.assertEqual(by_file["aaa_showcase/loose_one.glb"]["folder"], "aaa_showcase")

    def test_the_top_manifest_wins_over_a_subfolder_manifest(self) -> None:
        self.put("packs/robot.glb")
        self.put("packs/alien.glb")
        (self.root / "manifest.json").write_text(json.dumps({"models": [
            {"file": "packs/robot.glb", "title": "From Top", "tags": ["top"]},
        ]}), encoding="utf-8")
        (self.root / "packs" / "manifest.json").write_text(json.dumps({"models": [
            {"file": "robot.glb", "title": "From Pack", "tags": ["pack"]},
            {"file": "alien.glb", "title": "Pack Alien", "tags": ["pack"]},
            {"file": "alien.glb", "title": "Second Alien"},
        ]}), encoding="utf-8")
        models = models3d.build_user_models3d_manifest(self.root)["models"]
        self.assertEqual([(m["file"], m["title"], m["tags"]) for m in models], [
            ("packs/robot.glb", "From Top", ["top"]),
            ("packs/alien.glb", "Pack Alien", ["pack"]),
        ])

    def test_a_broken_hidden_or_linked_subfolder_manifest_is_ignored(self) -> None:
        self.put("packs/robot.glb")
        self.put(".hidden/secret.glb")
        manifest = self.root / "packs" / "manifest.json"
        (self.root / ".hidden" / "manifest.json").write_text(
            json.dumps({"models": [{"file": "secret.glb", "title": "Secret"}]}), encoding="utf-8")
        def listed() -> list:
            return [(m["file"], m["title"]) for m in models3d.build_user_models3d_manifest(self.root)["models"]]

        manifest.write_text("{not json", encoding="utf-8")
        self.assertEqual(listed(), [("packs/robot.glb", "Robot")])
        manifest.write_text(json.dumps({"models": [{"file": "robot.glb", "title": "Named"}]}), encoding="utf-8")
        self.assertEqual(listed(), [("packs/robot.glb", "Named")])
        with mock.patch.object(models3d, "MAX_MANIFEST_BYTES", 8):
            self.assertEqual(listed(), [("packs/robot.glb", "Robot")], "an oversized manifest is ignored")
        real_lstat = os.lstat

        def surrogate_manifest(path, *args, **kwargs):
            info = real_lstat(path, *args, **kwargs)
            if Path(path).name == "manifest.json" and Path(path).parent.name == "packs":
                return os.stat_result(list(info), {"st_reparse_tag": 0xA000000C})
            return info

        with mock.patch.object(models3d.os, "lstat", surrogate_manifest):
            self.assertEqual(listed(), [("packs/robot.glb", "Robot")], "a junction manifest.json is ignored")
        outside = self.base / "outside.json"
        outside.write_text(json.dumps({"models": [{"file": "robot.glb", "title": "Linked"}]}), encoding="utf-8")
        manifest.unlink()
        try:
            os.symlink(outside, manifest)
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available here")
        self.assertEqual(listed(), [("packs/robot.glb", "Robot")], "a symbolic-link manifest.json is ignored")

    def test_a_linked_subfolder_with_its_own_manifest_is_refused(self) -> None:
        self.put("packs/robot.glb")
        (self.root / "packs" / "manifest.json").write_text(
            json.dumps({"models": [{"file": "robot.glb", "title": "Named"}]}), encoding="utf-8")
        real_lstat = os.lstat

        def junction_folder(path, *args, **kwargs):
            info = real_lstat(path, *args, **kwargs)
            if Path(path).name == "packs":
                return os.stat_result(list(info), {"st_reparse_tag": 0xA0000003})
            return info

        with mock.patch.object(models3d.os, "lstat", junction_folder):
            self.assertEqual(models3d.build_user_models3d_manifest(self.root)["models"], [], "a junction folder")
        self.assertEqual(models3d.build_user_models3d_manifest(self.root)["models"][0]["title"], "Named")
        outside = self.base / "outside"
        outside.mkdir()
        (outside / "secret.glb").write_bytes(glb())
        (outside / "manifest.json").write_text(
            json.dumps({"models": [{"file": "secret.glb", "title": "Secret"}]}), encoding="utf-8")
        try:
            os.symlink(outside, self.root / "linked", target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symbolic links are not available here")
        self.assertEqual([m["file"] for m in models3d.build_user_models3d_manifest(self.root)["models"]],
                         ["packs/robot.glb"])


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
            "/api/v1/models3d/sub%2ffile.glb", "/api/v1/models3d/sub%2Ffile.glb", "/api/v1/models3d/sub%5cfile.glb",
            "/api/v1/models3d/sub/%2e%2e/robot.glb", "/api/v1/models3d/sub/../robot.glb", "/api/v1/models3d/sub/..%2fsecret.glb",
            "/api/v1/models3d//sub/file.glb", "/api/v1/models3d/sub//file.glb", "/api/v1/models3d/sub/", "/api/v1/models3d/sub",
            "/api/v1/models3d/notes.txt", "/api/v1/models3d/%2520sub/file.glb", "/api/v1/models3d/sub%2520/file.glb",
            "/api/v1/models3d/fake.glb", "/api/v1/models3d/missing.glb", "/api/v1/models3d/", "/api/v1/models3d/..%5csecret.glb",
            "/api/v1/models3d/CON.glb", "/api/v1/models3d/NUL.glb", "/api/v1/models3d/a..b.glb", "/api/v1/models3d/CON/file.glb",
        ):
            response, data = self.request("GET", path, self.headers())
            self.assertIn(response.status, {400, 403, 404}, path)
            self.assertNotEqual(response.getheader("Content-Type"), "model/gltf-binary", path)

    def test_subfolder_models_are_served_with_spaces_as_percent_20(self) -> None:
        body = glb(padding=24)
        for relative in ("aliens/alien_gray.glb", "My Dancers/robot.glb", "dancers/duos/club.glb"):
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
        for url in (
            "/api/v1/models3d/aliens/alien_gray.glb", "/api/v1/models3d/My%20Dancers/robot.glb",
            "/api/v1/models3d/dancers/duos/club.glb",
        ):
            response, data = self.request("GET", url, self.headers())
            self.assertEqual(response.status, 200, url)
            self.assertEqual(data, body, url)
            self.assertEqual(response.getheader("Content-Type"), "model/gltf-binary", url)
        response, data = self.request("HEAD", "/api/v1/models3d/My%20Dancers/robot.glb", self.headers())
        self.assertEqual((response.status, data), (200, b""))
        response, data = self.request("GET", models3d.MODELS3D_MANIFEST_ROUTE, self.headers())
        models = json.loads(data)["data"]["models"]
        self.assertEqual([(m["file"], m.get("folder")) for m in models], [
            ("aliens/alien_gray.glb", "aliens"), ("dancers/duos/club.glb", "dancers/duos"), ("My Dancers/robot.glb", "My Dancers"),
        ])
        for url in (
            "/api/v1/models3d/My%2520Dancers/robot.glb", "/api/v1/models3d/My%2fDancers/robot.glb", "/api/v1/models3d/My+Dancers/robot.glb",
            "/api/v1/models3d/My%20%2e%2e/robot.glb", "/api/v1/models3d/My%20/robot.glb", "/api/v1/models3d/%20My/robot.glb",
            "/api/v1/models3d/My%20Dancers/ro%20bot.glb", "/api/v1/models3d/My%20Dancers./robot.glb",
        ):
            response, _ = self.request("GET", url, self.headers())
            self.assertIn(response.status, {400, 403, 404}, url)
        self.assertEqual((self.root / "My Dancers" / "robot.glb").read_bytes(), body, "never changed")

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
