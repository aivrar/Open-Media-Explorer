import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from worldmedia_computer import ComputerFolders
from worldmedia_computer_waveform import ComputerWaveform, DEFAULT_BUCKETS, peaks_from_pcm

FFMPEG = shutil.which("ffmpeg")
PCM = (1000).to_bytes(2, "little", signed=True) * 200 + (24000).to_bytes(2, "little", signed=True) * 200


def one_file_folders(path: Path, identity: str):
    entry = {"id": identity, "rel": path.name, "duration": 30}
    library = SimpleNamespace(entry_with_folder=lambda wanted: (entry, {}) if wanted == identity else None)
    return SimpleNamespace(library=library, allowed_path=lambda _folder, _rel: str(path))


class ComputerWaveformDiskCacheTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.song = self.root / "song.mp3"
        self.song.write_bytes(b"x" * 100)
        self.identity = "a" * 24
        self.folders = one_file_folders(self.song, self.identity)
        self.cache = self.root / "cache" / "computer-waveforms"
        self.extract = self.enterContext(mock.patch("worldmedia_computer_waveform._extract_pcm", return_value=PCM))

    def service(self, **kwargs):
        waveform = ComputerWaveform(ffmpeg=lambda: "ffmpeg", cache=self.cache, **kwargs)
        self.addCleanup(waveform.shutdown)
        return waveform

    def read(self, waveform):
        return waveform.read(self.folders, self.identity, buckets=20)

    def test_peaks_survive_a_restart_and_bad_files_are_made_again(self):
        peaks = self.read(self.service())
        [stored] = self.cache.glob("*.json")
        self.assertEqual(json.loads(stored.read_text(encoding="ascii")), {"version": 1, "peaks": peaks})
        self.assertLess(stored.stat().st_size, 1024)
        self.assertEqual(self.read(self.service()), peaks)
        self.assertEqual(self.extract.call_count, 1)
        for bad in ({"version": 1, "peaks": [0.5] * 19}, {"version": 1, "peaks": [1.5] * 20},
                    {"version": 1, "peaks": [float("nan")] * 20}, {"version": 1, "peaks": [True] * 20},
                    {"version": 2, "peaks": peaks}, ["not", "a", "dict"]):
            with self.subTest(bad=bad):
                stored.write_text(json.dumps(bad), encoding="ascii")
                calls = self.extract.call_count
                self.assertEqual(self.read(self.service()), peaks)
                self.assertEqual(self.extract.call_count, calls + 1)
        self.assertEqual(json.loads(stored.read_text(encoding="ascii"))["peaks"], peaks)

    def test_a_changed_file_gets_new_peaks(self):
        self.read(self.service())
        self.song.write_bytes(b"y" * 200)
        self.read(self.service())
        self.assertEqual(self.extract.call_count, 2)
        self.assertEqual(len(list(self.cache.glob("*.json"))), 2)

    def test_clear_removes_disk_and_memory_and_caches_off_writes_nothing(self):
        waveform = self.service()
        self.read(waveform)
        unrelated = self.cache / "keep.txt"
        unrelated.write_text("x", encoding="ascii")
        self.assertEqual(waveform.clear(), 1)
        self.assertEqual(list(self.cache.glob("*.json")), [])
        self.assertTrue(unrelated.exists())
        self.read(waveform)
        self.assertEqual(self.extract.call_count, 2)
        waveform.clear()
        off = self.service(cache_enabled=lambda: False)
        self.read(off)
        self.read(off)
        self.assertEqual(self.extract.call_count, 3, "memory still works with caches off")
        self.assertEqual(list(self.cache.glob("*.json")), [])


class ComputerWaveformTests(unittest.TestCase):
    def test_peaks_from_pcm_normalizes_dynamics_and_handles_silence(self):
        # Silent buffer yields baseline floor bars
        silent = peaks_from_pcm(b"\x00\x00" * 400, buckets=24)
        self.assertEqual(len(silent), 24)
        self.assertTrue(all(v == 0.08 for v in silent))

        # Quiet first half, loud second half
        quiet = (1000).to_bytes(2, "little", signed=True) * 200
        loud = (24000).to_bytes(2, "little", signed=True) * 200
        bars = peaks_from_pcm(quiet + loud, buckets=20)
        self.assertEqual(len(bars), 20)
        self.assertLess(max(bars[:10]), min(bars[10:]))
        self.assertGreaterEqual(min(bars), 0.08)
        self.assertLessEqual(max(bars), 1.0)

    @unittest.skipUnless(FFMPEG, "ffmpeg is required")
    def test_extracts_and_caches_waveform_for_real_mp3(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            media = root / "music"
            media.mkdir()
            mp3 = media / "tone.mp3"
            subprocess.run(
                [FFMPEG, "-nostdin", "-y", "-v", "error", "-f", "lavfi",
                 "-i", "sine=frequency=440:duration=2", "-c:a", "libmp3lame", "-b:a", "96k", str(mp3)],
                check=True, capture_output=True, timeout=15,
            )
            folders = ComputerFolders(root / "folders.json", ffprobe=lambda _=False: shutil.which("ffprobe"))
            try:
                folders.add(str(media))
                folders.library.start()
                for _ in range(80):
                    if not folders.library.status()["scanning"] and folders.library.snapshot()["items"]:
                        break
                    import time
                    time.sleep(0.05)
                [entry] = folders.library.snapshot()["items"]
                wf = ComputerWaveform(ffmpeg=lambda: FFMPEG)
                peaks = wf.read(folders, entry["id"])
                self.assertEqual(len(peaks), DEFAULT_BUCKETS)
                self.assertGreater(max(peaks), 0.7)
                # Second read hits in-memory cache cleanly.
                self.assertIs(wf.read(folders, entry["id"]), peaks)
                wf.shutdown()
            finally:
                folders.library.shutdown()


if __name__ == "__main__":
    unittest.main()
