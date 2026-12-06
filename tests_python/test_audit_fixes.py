from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import build_windows
import worldmedia_updates
from worldmedia_media import MediaRegistry
from worldmedia_security import sanitize_filename


class _StubConnector:
    def resolve(self, url):
        return SimpleNamespace(url=url)


def _payload(index: int) -> dict:
    return {
        "item_id": f"item-{index}",
        "url": f"https://example.com/{index}.mp3",
        "delivery": "on-demand",
        "media_type": "audio",
    }


class MediaRegistryAuditTests(unittest.TestCase):
    def test_ordinary_register_release_churn_compacts_expiry_heap(self) -> None:
        registry = MediaRegistry(_StubConnector(), ttl_seconds=300)
        for index in range(2500):
            registration = registry.register(_payload(index))
            registry.expire(registration.token)
        # Without compaction every cycle leaves one dead heap record behind.
        self.assertLess(len(registry._expiry_heap), 1500)

    def test_clear_resets_playing_relays(self) -> None:
        registry = MediaRegistry(_StubConnector(), ttl_seconds=300)
        registry._playing_relays["token"] = 2
        registry.clear()
        self.assertEqual(registry._playing_relays, {})
        self.assertEqual(registry._expiry_heap, [])


class _ResettingUpstream:
    response = SimpleNamespace(status=200)

    def __init__(self) -> None:
        self.closed = False

    def iter_chunks(self):
        yield b"{"
        raise ConnectionResetError("peer reset")

    def close(self) -> None:
        self.closed = True


class UpdateCheckAuditTests(unittest.TestCase):
    def test_mid_read_connection_reset_is_a_clean_update_error(self) -> None:
        upstream = _ResettingUpstream()
        connector = SimpleNamespace(open=lambda *args, **kwargs: upstream)
        with self.assertRaises(worldmedia_updates.UpdateCheckError):
            worldmedia_updates.check_latest_release("0.2.15", connector=connector)
        self.assertTrue(upstream.closed)


class SanitizeFilenameAuditTests(unittest.TestCase):
    def test_console_and_superscript_device_names_are_prefixed(self) -> None:
        names = ["CONIN$", "CONOUT$", "COM" + chr(0xB9), "LPT" + chr(0xB2), "COM" + chr(0xB3)]
        for name in names:
            result = sanitize_filename(name, ".mp3")
            self.assertTrue(result.startswith("_"), (name, result))

    def test_ordinary_names_are_unchanged(self) -> None:
        self.assertEqual(sanitize_filename("Song", ".mp3"), "Song.mp3")


class PortableStagingAuditTests(unittest.TestCase):
    def _patched(self, root: Path):
        dist = root / "dist"
        dist.mkdir()
        output = dist / "WorldMediaWindows"
        return (
            mock.patch.object(build_windows, "DIST_DIR", dist),
            mock.patch.object(build_windows, "OUTPUT_DIR", output),
            mock.patch.object(build_windows, "ARCHIVE_PATH", dist / "WorldMediaWindows-test-portable.zip"),
        )

    def test_failed_assembly_keeps_existing_folder_data_and_archive(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            patches = self._patched(root)
            with patches[0], patches[1], patches[2]:
                output = build_windows.OUTPUT_DIR
                (output / "WorldMediaWindows-data").mkdir(parents=True)
                (output / "WorldMediaWindows-data" / "settings.json").write_text("{}", encoding="ascii")
                (output / "marker.txt").write_text("old", encoding="ascii")
                build_windows.ARCHIVE_PATH.write_bytes(b"old archive")

                def fail(stage: Path) -> None:
                    stage.mkdir(parents=True)
                    (stage / "partial.txt").write_text("x", encoding="ascii")
                    raise RuntimeError("assembly failed")

                with mock.patch.object(build_windows, "populate_portable_folder", fail):
                    with self.assertRaises(RuntimeError):
                        build_windows.assemble_portable_folder()

                self.assertEqual((output / "marker.txt").read_text(encoding="ascii"), "old")
                self.assertTrue((output / "WorldMediaWindows-data" / "settings.json").is_file())
                self.assertEqual(build_windows.ARCHIVE_PATH.read_bytes(), b"old archive")
                self.assertFalse(build_windows._staging_dir().exists())

    def test_successful_assembly_carries_runtime_data_but_not_into_archive(self) -> None:
        import zipfile

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            patches = self._patched(root)
            with patches[0], patches[1], patches[2]:
                output = build_windows.OUTPUT_DIR
                (output / "WorldMediaWindows-data").mkdir(parents=True)
                (output / "WorldMediaWindows-data" / "settings.json").write_text("{}", encoding="ascii")
                (output / "marker.txt").write_text("old", encoding="ascii")

                def populate(stage: Path) -> None:
                    stage.mkdir(parents=True)
                    (stage / "marker.txt").write_text("new", encoding="ascii")

                with mock.patch.object(build_windows, "populate_portable_folder", populate):
                    build_windows.assemble_portable_folder()

                self.assertEqual((output / "marker.txt").read_text(encoding="ascii"), "new")
                self.assertTrue((output / "WorldMediaWindows-data" / "settings.json").is_file())
                self.assertFalse(build_windows._previous_dir().exists())
                with zipfile.ZipFile(build_windows.ARCHIVE_PATH) as archive:
                    names = archive.namelist()
                self.assertIn("WorldMediaWindows/marker.txt", names)
                self.assertFalse(any("WorldMediaWindows-data" in name for name in names))


if __name__ == "__main__":
    unittest.main()
