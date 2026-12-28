from __future__ import annotations

import os
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_native


@unittest.skipUnless(os.name == "nt", "Zone.Identifier streams exist only on NTFS")
class UnblockBundledAssembliesTests(unittest.TestCase):
    """Issue #3: a zip extracted by Explorer marks every DLL as downloaded."""

    @staticmethod
    def _mark(path: Path) -> bool:
        try:
            with open(f"{path}:Zone.Identifier", "w", encoding="ascii") as stream:
                stream.write("[ZoneTransfer]\nZoneId=3\n")
        except OSError:
            return False
        return True

    @staticmethod
    def _marked(path: Path) -> bool:
        return os.path.exists(f"{path}:Zone.Identifier")

    def test_only_the_apps_own_net_assemblies_are_unblocked(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            owned = [
                root / "pythonnet" / "runtime" / "Python.Runtime.dll",
                root / "clr_loader" / "ffi" / "dlls" / "amd64" / "ClrLoader.dll",
                root / "webview" / "lib" / "Microsoft.Web.WebView2.Core.dll",
            ]
            untouched = [
                root / "other_package" / "thing.dll",
                root / "webview" / "lib" / "notes.txt",
            ]
            for path in (*owned, *untouched):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"test")
                if not self._mark(path):
                    self.skipTest("filesystem does not support alternate data streams")

            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), len(owned))

            self.assertTrue(all(not self._marked(path) for path in owned))
            self.assertTrue(all(path.read_bytes() == b"test" for path in owned))
            self.assertTrue(all(self._marked(path) for path in untouched))
            # Running again (nothing left to clear) is harmless.
            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), 0)

    def test_clean_launch_does_not_hide_a_later_partial_extraction(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            library = root / "webview" / "lib"
            loader = library / "runtimes" / "win-x64" / "native" / "WebView2Loader.DLL"
            loader.parent.mkdir(parents=True)
            (library / "Microsoft.Web.WebView2.Core.dll").write_bytes(b"clean")
            loader.write_bytes(b"loader")
            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), 0)
            if not self._mark(loader):
                self.skipTest("filesystem does not support alternate data streams")
            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), 1)
            self.assertFalse(self._marked(loader))
            self.assertEqual(loader.read_bytes(), b"loader")

    def test_missing_folders_are_ignored(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(Path(directory) / "absent"), 0)

    def test_python_311_entries_without_is_junction_still_skip_directory_links(self) -> None:
        import _winapi

        scandir = os.scandir

        @contextmanager
        def legacy_entries(folder):
            with scandir(folder) as entries:
                yield (SimpleNamespace(name=e.name, path=e.path, is_file=e.is_file, is_dir=e.is_dir, stat=e.stat)
                       for e in entries)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "packages"
            owned = root / "pythonnet" / "runtime" / "Python.Runtime.dll"
            external = Path(directory) / "other" / "external.dll"
            for path in (owned, external):
                path.parent.mkdir(parents=True)
                path.write_bytes(b"test")
                if not self._mark(path):
                    self.skipTest("filesystem does not support alternate data streams")
            _winapi.CreateJunction(str(external.parent), str(root / "pythonnet" / "link"))
            with mock.patch.object(os, "scandir", legacy_entries):
                self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), 1)
            self.assertFalse(self._marked(owned))
            self.assertTrue(self._marked(external))

    def test_package_and_nested_junctions_cannot_unblock_an_external_dll(self) -> None:
        import _winapi

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "site-packages"
            (root / "webview").mkdir(parents=True)
            external = Path(directory) / "other" / "external.dll"
            external.parent.mkdir()
            external.write_bytes(b"external")
            if not self._mark(external):
                self.skipTest("filesystem does not support alternate data streams")
            for link in (root / "pythonnet", root / "webview" / "lib"):
                _winapi.CreateJunction(str(external.parent), str(link))
            self.assertEqual(worldmedia_native.unblock_bundled_assemblies(root), 0)
            self.assertTrue(self._marked(external))


if __name__ == "__main__":
    unittest.main()
