import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from worldmedia_computer import ComputerFolders
from worldmedia_computer_waveform import ComputerWaveform, DEFAULT_BUCKETS, peaks_from_pcm

FFMPEG = shutil.which("ffmpeg")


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
