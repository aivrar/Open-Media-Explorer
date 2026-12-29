"""Portable build recovery. Every path belongs to the temporary installation."""
from __future__ import annotations

import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import build_windows as build


class PortableRecoveryTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.output = root / "portable"
        self.enterContext(mock.patch.multiple(build, OUTPUT_DIR=self.output, ARCHIVE_PATH=root / "release.zip"))
        self.previous = build._previous_dir()
        self.stage = build._staging_dir()
        self.previous.mkdir()
        (self.previous / "app").write_bytes(b"old")
        self.stage.mkdir()
        for index, name in enumerate(build.PRESERVED_RUNTIME_NAMES):
            folder = (self.stage if index % 2 else self.previous) / name
            folder.mkdir()
            (folder / "personal").write_bytes(name.encode())

    def check_data(self):
        for name in build.PRESERVED_RUNTIME_NAMES:
            self.assertEqual((self.output / name / "personal").read_bytes(), name.encode())

    def test_interrupted_runtime_moves_recovered_even_if_next_build_fails(self):
        with mock.patch.object(build, "populate_portable_folder", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                build.assemble_portable_folder()
        self.check_data()
        self.assertEqual((self.output / "app").read_bytes(), b"old")
        self.assertFalse(self.stage.exists())

    def test_resume_interrupted_build_keeps_data_out_of_archive(self):
        def populate(stage):
            self.check_data()
            stage.mkdir()
            (stage / "app").write_bytes(b"new")

        with mock.patch.object(build, "populate_portable_folder", populate):
            build.assemble_portable_folder()
        self.check_data()
        self.assertEqual((self.output / "app").read_bytes(), b"new")
        with zipfile.ZipFile(build.ARCHIVE_PATH) as archive:
            self.assertEqual(archive.namelist(), ["portable/", "portable/app"])

    def test_failed_rollback_remains_recoverable_on_next_attempt(self):
        build._recover_portable_swap(self.stage)
        rename = Path.rename

        def fail_activation_and_rollback(path, destination):
            if path == self.stage or path.parent == self.stage:
                raise PermissionError("locked")
            return rename(path, destination)

        with mock.patch.object(build, "populate_portable_folder", lambda stage: stage.mkdir()), \
                mock.patch.object(Path, "rename", fail_activation_and_rollback):
            with self.assertRaises(PermissionError):
                build.assemble_portable_folder()
        self.assertTrue((self.stage / "profile" / "personal").exists())
        build._recover_portable_swap(self.stage)
        self.check_data()

    def test_conflicting_runtime_copies_are_never_overwritten(self):
        (self.previous / "profile").mkdir()
        (self.previous / "profile" / "other").touch()
        with self.assertRaisesRegex(RuntimeError, "Merge"):
            build.assemble_portable_folder()
        self.assertTrue((self.previous / "profile" / "other").is_file())
        self.assertTrue((self.stage / "profile" / "personal").is_file())

    def test_access_error_during_inspection_cannot_trigger_cleanup(self):
        lstat = Path.lstat

        def inspect(path):
            if path == self.stage / "profile":
                raise PermissionError("cannot inspect profile")
            return lstat(path)

        with mock.patch.object(Path, "lstat", inspect), mock.patch.object(build.shutil, "rmtree") as remove:
            with self.assertRaises(PermissionError):
                build.assemble_portable_folder()
            remove.assert_not_called()
        self.assertTrue((self.stage / "profile" / "personal").is_file())
