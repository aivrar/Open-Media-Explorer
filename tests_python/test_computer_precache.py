from __future__ import annotations

import hashlib
import http.client
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import worldmedia_server
from worldmedia_computer import ComputerFolders
from worldmedia_computer_art import ComputerArt
from worldmedia_computer_precache import CACHE_DISABLED_MESSAGE, ComputerPrecache, _durable_checkpoint_path
from worldmedia_computer_waveform import ComputerWaveform
from worldmedia_mpv import InstallCancelled, MpvManager, MpvStatus
from worldmedia_runtime import get_runtime_paths
from worldmedia_security import ApiError

JPEG = b"\xff\xd8\xff\xd9"
PNG = b"\x89PNG\r\n\x1a\n"
PCM = (1000).to_bytes(2, "little", signed=True) * 200 + (22000).to_bytes(2, "little", signed=True) * 200


def _fake_art_render(command, *, timeout, cancelled):
    if cancelled():
        return False
    source = Path(command[command.index("-i") + 1])
    if not source.is_file():
        return False
    Path(command[-1]).write_bytes(JPEG + source.read_bytes()[:32])
    return True


def _wait_done(precache: ComputerPrecache, timeout: float = 5.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        st = precache.status()
        if not st["running"]:
            return st
        time.sleep(0.01)
    raise AssertionError(f"Precache did not finish within {timeout}s: {precache.status()}")


class ComputerPrecacheTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.media = self.root / "music"
        self.media.mkdir()
        self.art_cache = self.root / "cache" / "computer-art"
        self.wave_cache = self.root / "cache" / "computer-waveforms"
        self.folders = ComputerFolders(
            self.root / "state" / "computer-folders.json",
            ffprobe=lambda _=False: None,
        )
        self.addCleanup(self.folders.library.shutdown)
        self.folder = self.folders.add(str(self.media))
        self.song1 = self.media / "Track1.mp3"
        self.song2 = self.media / "Track2.mp3"
        self.video1 = self.media / "Clip.mp4"
        self.cover = self.media / "cover.png"
        self.song1.write_bytes(b"mp3-data-one" * 16)
        self.song2.write_bytes(b"mp3-data-two" * 16)
        self.video1.write_bytes(b"mp4-video-data" * 128)
        self.cover.write_bytes(PNG + b"cover-pixels")

        self.art_runner = mock.Mock(side_effect=_fake_art_render)
        self.art = ComputerArt(
            self.art_cache,
            ffmpeg=lambda: "ffmpeg",
            runner=self.art_runner,
            cache_enabled=lambda: True,
        )
        self.addCleanup(self.art.shutdown)

        self.extract_pcm = self.enterContext(
            mock.patch("worldmedia_computer_waveform._extract_pcm", return_value=PCM)
        )
        self.waveform = ComputerWaveform(
            ffmpeg=lambda: "ffmpeg",
            cache=self.wave_cache,
            cache_enabled=lambda: True,
        )
        self.addCleanup(self.waveform.shutdown)

    def make_precache(self, **kwargs) -> ComputerPrecache:
        precache = ComputerPrecache(
            self.folders,
            self.art,
            self.waveform,
            ffmpeg=kwargs.pop("ffmpeg", lambda: "ffmpeg"),
            yield_seconds=0.0,
            scan_poll_interval=0.005,
            **kwargs,
        )
        self.addCleanup(precache.close)
        return precache

    def fresh_folders(self, *, generation="shipped-update", revision=10**18):
        """A new process: new folder list object, new library, same files on disk."""
        folders = ComputerFolders(self.folders.path, ffprobe=lambda _=False: None)
        self.addCleanup(folders.library.shutdown)
        folders.library._generation = generation
        folders.library._revision = revision
        return folders

    def open_precache(self, folders) -> ComputerPrecache:
        precache = ComputerPrecache(
            folders,
            self.art,
            self.waveform,
            ffmpeg=lambda: "ffmpeg",
            yield_seconds=0.0,
            scan_poll_interval=0.005,
            workers=1,
        )
        self.addCleanup(precache.close)
        return precache

    def test_full_pipeline_scans_caches_artwork_and_waveforms_and_skips_cached_on_rerun(self):
        precache = self.make_precache(workers=1)
        initial = precache.status()
        self.assertEqual(initial["phase"], "idle")
        self.assertFalse(initial["running"])

        started = precache.start()
        self.assertTrue(started["running"])
        # Idempotent start while already running returns current status.
        again = precache.start()
        self.assertTrue(again["running"] or again["phase"] == "done")

        st = _wait_done(precache)
        self.assertEqual(st["phase"], "done")
        self.assertFalse(st["running"])
        self.assertIsNone(st["error"])
        self.assertIsNotNone(st["finished_at"])
        # All 3 media files have art sources (2 audio with cover.png + 1 video with frame/cover.png).
        self.assertEqual(st["art_total"], 3)
        self.assertEqual(st["art_done"], 3)
        self.assertEqual(st["art_failed"], 0)
        # cover.png is shared by the 2 tracks (1 cached, 1 skipped) + video uses cover.png or frame.
        self.assertGreaterEqual(st["art_cached"], 1)
        self.assertEqual(st["art_cached"] + st["art_skipped"], 3)
        # 2 audio items get waveforms cached; video does not.
        self.assertEqual(st["waveforms_total"], 2)
        self.assertEqual(st["waveforms_done"], 2)
        self.assertEqual(st["waveforms_cached"], 2)
        self.assertEqual(st["waveforms_skipped"], 0)
        self.assertEqual(st["waveforms_failed"], 0)
        self.assertEqual(st["done"], st["total"])
        self.assertIn("Ready -- cached", st["message"])
        self.assertTrue(st["scan_completed"])
        self.assertTrue(st["artwork_completed"])
        self.assertTrue(st["waveforms_completed"])
        self.assertEqual(len(list(self.wave_cache.glob("*.json"))), 2)

        art_calls_after_first = self.art_runner.call_count
        pcm_calls_after_first = self.extract_pcm.call_count

        # Second run should hit O(1) disk caches for everything -- zero redundant FFmpeg calls!
        precache.start()
        st2 = _wait_done(precache)
        self.assertEqual(st2["phase"], "done")
        self.assertEqual(st2["art_cached"], 0)
        self.assertEqual(st2["art_skipped"], 3)
        self.assertEqual(st2["waveforms_cached"], 0)
        self.assertEqual(st2["waveforms_skipped"], 2)
        self.assertEqual(self.art_runner.call_count, art_calls_after_first)
        self.assertEqual(self.extract_pcm.call_count, pcm_calls_after_first)
        self.assertIn("(5 already cached)", st2["message"])

    def test_mpv_only_upgrade_keeps_content_v2_and_completed_steps(self):
        path = self.root / "precache_state.json"
        old = self.make_precache(state_path=path)
        old.start()
        self.assertEqual(_wait_done(old)["phase"], "done")
        before = json.loads(path.read_text())
        before.pop("mpv_ready", None)
        path.write_text(json.dumps(before))
        manager = mock.Mock()
        manager.status.return_value = {"state": "missing"}
        manager.start_install.return_value = {"state": "installing", "progress": 0.44}
        job = self.make_precache(mpv=manager, mpv_destination="user", state_path=path)
        self.assertFalse(job.status()["mpv_ready"])
        self.assertTrue(job.status()["waveforms_completed"])

        def complete(timeout):
            self.assertEqual(job.status()["mpv_progress"], 0.44)
            manager.status.return_value = {"state": "ready"}
            return manager.status()

        manager.wait.side_effect = complete
        with mock.patch.object(self.folders.library, "start_scan") as scan, mock.patch.object(job, "_collect_items") as collect:
            self.assertEqual(job.start()["phase"], "mpv")
            status = _wait_done(job)
            self.assertEqual(status["phase"], "done")
            self.assertTrue(status["mpv_ready"])
            scan.assert_not_called()
            collect.assert_not_called()
        manager.start_install.assert_called_once_with("user", if_missing=True)
        after = json.loads(path.read_text())
        self.assertTrue(after.pop("mpv_ready"))
        self.assertEqual(before, after)
        self.assertEqual(after["digest_kind"], "content-v2")
        manager.status.return_value = {"state": "missing"}
        self.assertFalse(job.status()["mpv_ready"])

    def test_mpv_ready_skips_installer_and_missing_runs_before_scan(self):
        manager = mock.Mock()
        manager.status.return_value = {"state": "ready"}
        job = self.make_precache(mpv=manager)
        self.assertTrue(job.status()["mpv_ready"])
        job.start()
        self.assertEqual(_wait_done(job)["phase"], "done")
        manager.start_install.assert_not_called()
        manager.status.return_value = {"state": "missing"}
        manager.start_install.return_value = {"state": "error", "error": {"message": "Offline"}}
        job.start()
        failed = _wait_done(job)
        self.assertEqual(failed["phase"], "error")
        self.assertIn("Offline", failed["error"])
        self.assertTrue(failed["artwork_completed"])
        self.assertTrue(failed["mpv_error"])
        manager.start_install.assert_called_once_with("portable", if_missing=True)
        manager.start_install.return_value = {"state": "ready"}
        job.start()
        self.assertEqual(_wait_done(job)["phase"], "done")
        self.assertEqual(manager.start_install.call_count, 2)

    def test_prepare_cancel_keeps_mpv_that_became_available_during_download(self):
        paths = get_runtime_paths(portable=self.root / "portable", state=self.root / "state")
        manager = MpvManager(paths)
        ready = MpvStatus(state="ready", source="PATH", mpv_path="mpv.exe")
        available = threading.Event()
        downloading = threading.Event()

        def discover(*args, **kwargs):
            return (ready if available.is_set() else MpvStatus(state="missing")), None

        def download(*args, cancel, **kwargs):
            downloading.set()
            cancel.wait(3)
            raise InstallCancelled("Cancelled")

        with mock.patch("worldmedia_mpv.discover_mpv", side_effect=discover), \
                mock.patch("worldmedia_mpv.install_managed", side_effect=download) as install:
            job = self.make_precache(mpv=manager)
            self.assertEqual(job.start()["phase"], "mpv")
            self.assertTrue(downloading.wait(3))
            available.set()
            job.cancel()
            finished = _wait_done(job)
            self.assertEqual(finished["phase"], "cancelled")
            self.assertTrue(finished["mpv_ready"])
            self.assertEqual(manager.mpv_executable(), Path("mpv.exe"))
            install.assert_called_once()

    def test_cancel_during_mpv_install_stops_download_before_scanning(self):
        manager = mock.Mock()
        manager.status.return_value = {"state": "missing"}
        manager.start_install.return_value = {"state": "installing", "progress": 0.25}
        job = self.make_precache(mpv=manager)
        waiting = threading.Event()

        def wait(timeout=None):
            if timeout is None:
                return {"state": "cancelled"}
            waiting.set()
            job._cancel.wait(timeout)
            return manager.start_install.return_value

        manager.wait.side_effect = wait
        with mock.patch.object(self.folders.library, "start_scan") as scan:
            job.start()
            self.assertTrue(waiting.wait(2))
            self.assertIn("25%", job.status()["message"])
            job.cancel()
            self.assertEqual(_wait_done(job)["phase"], "cancelled")
            manager.cancel_install.assert_called_once()
            scan.assert_not_called()

    def test_blocked_mpv_download_still_prepares_uncached_folders(self):
        manager = mock.Mock()
        manager.status.return_value = {"state": "missing"}
        manager.start_install.return_value = {"state": "error", "error": {"message": "GitHub is blocked"}}
        job = self.make_precache(mpv=manager)
        job.start()
        status = _wait_done(job)
        self.assertTrue(status["scan_completed"])
        self.assertTrue(status["artwork_completed"])
        self.assertTrue(status["waveforms_completed"])
        self.assertFalse(status["mpv_ready"])
        self.assertTrue(status["mpv_error"])
        self.assertIn("GitHub is blocked", status["error"])

    def test_skips_offline_roots_cleanly(self):
        offline_dir = self.root / "offline_drive"
        offline_dir.mkdir()
        (offline_dir / "OfflineSong.mp3").write_bytes(b"offline-mp3" * 16)
        (offline_dir / "cover.png").write_bytes(PNG + b"offline-cover")
        offline_folder = self.folders.add(str(offline_dir))

        # First scan both folders so items are indexed.
        self.folders.library.start(manual=False)
        for _ in range(100):
            if not self.folders.library.status()["scanning"]:
                break
            time.sleep(0.01)

        # Now mark the second folder as offline via offline_roots().
        with mock.patch.object(
            self.folders.library, "offline_roots", return_value={offline_folder["id"]}
        ), mock.patch.object(
            self.folders.library, "start", return_value={"scanning": False}
        ):
            precache = self.make_precache(workers=1)
            precache.start()
            st = _wait_done(precache)
            self.assertEqual(st["phase"], "done")
            # Only the 2 online songs + 1 online video should be counted, never the offline song.
            self.assertEqual(st["waveforms_total"], 2)
            self.assertEqual(st["waveforms_cached"], 2)
            self.assertEqual(st["art_total"], 3)

    def test_individual_file_errors_do_not_abort_precache(self):
        # Make art fail for one item and waveform fail for one item.
        real_art_read = self.art.read
        art_calls = {"n": 0}

        def flaky_art(folders, identity, **kwargs):
            art_calls["n"] += 1
            if art_calls["n"] == 1:
                raise OSError("corrupt image")
            return real_art_read(folders, identity, **kwargs)

        real_wf_read = self.waveform.read
        wf_calls = {"n": 0}

        def flaky_wf(folders, identity, **kwargs):
            wf_calls["n"] += 1
            if wf_calls["n"] == 1:
                raise RuntimeError("corrupt audio")
            return real_wf_read(folders, identity, **kwargs)

        with mock.patch.object(self.art, "read", side_effect=flaky_art), \
             mock.patch.object(self.waveform, "read", side_effect=flaky_wf):
            precache = self.make_precache(workers=1)
            precache.start()
            st = _wait_done(precache)
            self.assertEqual(st["phase"], "done")
            self.assertIsNone(st["error"])
            self.assertEqual(st["art_failed"], 1)
            self.assertGreaterEqual(st["art_cached"], 1)
            self.assertFalse(st["artwork_completed"])
            self.assertFalse(st["waveforms_completed"])
            self.assertEqual(st["waveforms_failed"], 1)
            self.assertEqual(st["waveforms_cached"], 1)
            self.assertEqual(st["waveforms_done"], 2)

    def test_missing_ffmpeg_skips_waveforms_with_friendly_note(self):
        precache = self.make_precache(ffmpeg=lambda: None, workers=1)
        precache.start()
        st = _wait_done(precache)
        self.assertEqual(st["phase"], "done")
        self.assertIsNone(st["error"])
        self.assertEqual(st["waveforms_total"], 2)
        self.assertEqual(st["waveforms_done"], 2)
        self.assertEqual(st["waveforms_cached"], 0)
        self.assertEqual(st["waveforms_skipped"], 2)
        self.assertEqual(st["waveforms_failed"], 0)
        self.assertIn("FFmpeg is not installed", st["message"])
        self.assertTrue(st["scan_completed"])
        self.assertTrue(st["artwork_completed"])
        self.assertFalse(st["waveforms_completed"])
        self.extract_pcm.assert_not_called()

    def test_cancellation_mid_run_stops_cleanly(self):
        entered = threading.Event()
        release = threading.Event()

        def slow_wf(folders, identity, *, buckets=120, client_gone=lambda: False, require_disk=False):
            entered.set()
            while not release.is_set():
                if client_gone():
                    raise ConnectionAbortedError()
                time.sleep(0.005)
            return [0.5] * buckets

        with mock.patch.object(self.waveform, "read", side_effect=slow_wf):
            precache = self.make_precache(workers=1)
            precache.start()
            self.assertTrue(entered.wait(timeout=3.0))
            cancel_resp = precache.cancel()
            self.assertIn(cancel_resp["phase"], ("waveforms", "cancelled"))
            st = _wait_done(precache)
            release.set()
            self.assertEqual(st["phase"], "cancelled")
            self.assertFalse(st["running"])
            self.assertIsNotNone(st["finished_at"])

    def test_save_caches_false_refuses_to_start(self):
        precache = self.make_precache(cache_enabled=lambda: False)
        with self.assertRaises(ApiError) as ctx:
            precache.start()
        self.assertEqual(ctx.exception.status, 400)
        self.assertEqual(ctx.exception.code, "CACHE_DISABLED")
        self.assertEqual(str(ctx.exception), CACHE_DISABLED_MESSAGE)
        self.assertFalse(precache.status()["running"])

    def test_no_saved_folders_completes_with_helpful_message(self):
        empty_folders = ComputerFolders(
            self.root / "state" / "empty-folders.json",
            ffprobe=lambda _=False: None,
        )
        self.addCleanup(empty_folders.library.shutdown)
        precache = ComputerPrecache(
            empty_folders,
            self.art,
            self.waveform,
            ffmpeg=lambda: "ffmpeg",
            yield_seconds=0.0,
        )
        self.addCleanup(precache.close)
        precache.start()
        st = _wait_done(precache)
        self.assertEqual(st["phase"], "done")
        self.assertIn("No saved local folders", st["message"])

    def test_close_stops_worker_and_refuses_subsequent_start(self):
        precache = self.make_precache()
        self.assertTrue(precache.close(timeout=1.0))
        with self.assertRaises(ApiError) as ctx:
            precache.start()
        self.assertEqual(ctx.exception.status, 503)

    def test_status_reports_ffmpeg_ready_and_updates_live_scan_progress_without_leaking_paths(self):
        # Idle status reflects live ffmpeg availability.
        precache_ready = self.make_precache(ffmpeg=lambda: "ffmpeg", workers=1)
        self.assertTrue(precache_ready.status()["ffmpeg_ready"])
        precache_missing = self.make_precache(ffmpeg=lambda: None, workers=1)
        self.assertFalse(precache_missing.status()["ffmpeg_ready"])

        # Simulate a multi-folder scan where library.status() emits live counters
        # including raw Windows/UNC paths that must be stripped to display names only.
        snapshots = []
        poll_steps = [
            {
                "scanning": True,
                "phase": "walking",
                "folders_done": 1,
                "folders_total": 5,
                "files_found": 1240,
                "current_folder": r"C:\Users\PrivateUser\Media\Audiobooks",
            },
            {
                "scanning": True,
                "phase": "walking",
                "folders_done": 2,
                "folders_total": 5,
                "files_found": 1500,
                "current_folder": r"D:\\",
            },
            {
                "scanning": True,
                "phase": "reading",
                "folders_done": 5,
                "folders_total": 5,
                "files_found": 1800,
                "files_read": 120,
                "files_to_read": 450,
                "current_folder": None,
            },
            {
                "scanning": False,
                "phase": "idle",
                "folders_done": 5,
                "folders_total": 5,
                "files_found": 1800,
                "files_read": 450,
                "files_to_read": 450,
                "current_folder": None,
            },
        ]
        step_index = {"i": 0}
        step_gate = threading.Event()
        step_seen = threading.Event()

        def fake_start(manual=False):
            return {
                "scanning": True,
                "phase": "walking",
                "folders_done": 0,
                "folders_total": 5,
                "files_found": 0,
                "current_folder": r"\\nas-host\private-share\Music",
            }

        def fake_status():
            idx = step_index["i"]
            step_index["i"] = min(idx + 1, len(poll_steps) - 1)
            if idx < len(poll_steps) - 1:
                step_seen.set()
                step_gate.wait(timeout=2.0)
                step_gate.clear()
            return poll_steps[idx]

        precache = self.make_precache(ffmpeg=lambda: "ffmpeg", workers=1)
        with mock.patch.object(self.folders.library, "start", side_effect=fake_start), \
             mock.patch.object(self.folders.library, "status", side_effect=fake_status), \
             mock.patch.object(precache, "_collect_items", return_value=([], [], False)):
            started = precache.start()
            self.assertTrue(started["ffmpeg_ready"])

            # Capture each intermediate state cleanly while scanning is paused on the gate.
            for _ in range(3):
                self.assertTrue(step_seen.wait(timeout=2.0))
                step_seen.clear()
                # Wait briefly for _sync_scan_status to publish the previous poll tick.
                time.sleep(0.01)
                snapshots.append(precache.status())
                step_gate.set()

            done_state = _wait_done(precache)
            self.assertEqual(done_state["phase"], "done")
            self.assertTrue(done_state["ffmpeg_ready"])

        # Snapshot 0 is after fake_start (or poll_steps[0] depending on timing); collect all seen messages.
        all_states = [*snapshots, done_state]
        for st in all_states:
            self.assertNotIn("PrivateUser", st["message"])
            self.assertNotIn("PrivateUser", st["scan_current_folder"])
            self.assertNotIn("nas-host", st["message"])
            self.assertNotIn("nas-host", st["scan_current_folder"])
            self.assertNotIn(":\\", st["message"])
            self.assertNotIn(":\\", st["scan_current_folder"])

        # Also directly validate _sync_scan_status formatting and path sanitization on every step.
        inspector = self.make_precache(ffmpeg=lambda: "ffmpeg", workers=1)
        inspector._sync_scan_status(poll_steps[0], fallback_folders_total=5)
        st0 = inspector.status()
        self.assertEqual(st0["scan_folders_done"], 1)
        self.assertEqual(st0["scan_folders_total"], 5)
        self.assertEqual(st0["scan_items_found"], 1240)
        self.assertEqual(st0["scan_current_folder"], "Audiobooks")
        self.assertEqual(st0["done"], 1)
        self.assertEqual(st0["total"], 5)
        self.assertEqual(st0["message"], "Scanning folder 2 of 5 (Audiobooks) - 1,240 items found...")

        inspector._sync_scan_status(poll_steps[1], fallback_folders_total=5)
        st1 = inspector.status()
        self.assertEqual(st1["scan_current_folder"], "")
        self.assertEqual(st1["done"], 2)
        self.assertEqual(st1["total"], 5)
        self.assertEqual(st1["message"], "Scanning local folders (2 / 5 folders, 1,500 items)...")

        inspector._sync_scan_status(poll_steps[2], fallback_folders_total=5)
        st2 = inspector.status()
        self.assertEqual(st2["scan_phase"], "reading")
        self.assertEqual(st2["done"], 120)
        self.assertEqual(st2["total"], 450)
        self.assertEqual(st2["message"], "Reading tags (120 / 450 files across 5 folders)...")

        # Single folder case with item count.
        inspector._sync_scan_status(
            {"scanning": True, "phase": "walking", "folders_done": 0, "folders_total": 1, "files_found": 420},
            fallback_folders_total=1,
        )
        st_single = inspector.status()
        self.assertEqual(st_single["message"], "Scanning local folders (420 items found)...")

    def test_real_library_scan_populates_safe_current_folder_and_counts(self):
        extra_dir = self.root / "audiobooks"
        extra_dir.mkdir()
        (extra_dir / "Chapter1.mp3").write_bytes(b"mp3-chapter-one" * 16)
        self.folders.add(str(extra_dir))

        precache = self.make_precache(ffmpeg=lambda: "ffmpeg", workers=1)
        precache.start()
        st = _wait_done(precache)
        self.assertEqual(st["phase"], "done")
        self.assertEqual(st["scan_folders_total"], 2)
        self.assertEqual(st["scan_folders_done"], 2)
        self.assertEqual(st["scan_items_found"], 4)
        self.assertEqual(st["scan_current_folder"], "")
        self.assertTrue(st["ffmpeg_ready"])
        self.assertNotIn(str(self.root), st["message"])

    def test_art_is_cached_repairs_missing_sidecar_offline_pointer(self):
        precache = self.make_precache(workers=1)
        precache.start()
        st1 = _wait_done(precache)
        self.assertEqual(st1["phase"], "done")
        pointers = list(self.art_cache.glob("*.json"))
        self.assertGreaterEqual(len(pointers), 1)
        calls_before = self.art_runner.call_count

        # Delete offline sidecar pointers while leaving the cached image files intact.
        for pointer in pointers:
            pointer.unlink()
        self.assertEqual(list(self.art_cache.glob("*.json")), [])

        art_items, _, _ = precache._collect_items()
        sidecar_items = [
            (entry, folder) for entry, folder in art_items
            if entry.get("art", {}).get("file")
        ]
        self.assertTrue(sidecar_items)
        for entry, folder in sidecar_items:
            self.assertFalse(precache._art_is_cached(entry, folder))

        # Re-running Prepare library must NOT skip the sidecar; it must recreate the offline pointer
        # from the existing image cache without re-running FFmpeg.
        precache.start()
        st2 = _wait_done(precache)
        self.assertEqual(st2["phase"], "done")
        self.assertGreaterEqual(st2["art_cached"], 1)
        self.assertEqual(self.art_runner.call_count, calls_before)
        self.assertGreaterEqual(len(list(self.art_cache.glob("*.json"))), 1)

        # Verify the repaired pointer serves the sidecar offline when the drive disconnects.
        track_id = sidecar_items[0][0]["id"]
        with mock.patch.object(self.folders, "allowed_path", return_value=None), \
             mock.patch.object(self.folders, "connected_root", return_value=None):
            data, mime, _ = self.art.read(self.folders, track_id, large=True)
            self.assertEqual(mime, "image/jpeg")
            self.assertTrue(data.startswith(JPEG))


    def test_cancel_after_artwork_persists_flags_across_status_and_restart(self):
        entered = threading.Event()
        release = threading.Event()

        def slow_wf(folders, identity, *, buckets=120, client_gone=lambda: False, require_disk=False):
            entered.set()
            while not release.is_set():
                if client_gone():
                    raise ConnectionAbortedError()
                time.sleep(0.005)
            return [0.5] * buckets

        with mock.patch.object(self.waveform, "read", side_effect=slow_wf):
            precache = self.make_precache(workers=1)
            precache.start()
            self.assertTrue(entered.wait(timeout=3.0))
            st = precache.status()
            self.assertEqual(st["phase"], "waveforms")
            self.assertTrue(st["scan_completed"])
            self.assertTrue(st["artwork_completed"])
            self.assertFalse(st["waveforms_completed"])
            precache.cancel()
            cancelled = _wait_done(precache)
            release.set()
            self.assertEqual(cancelled["phase"], "cancelled")
            self.assertTrue(cancelled["scan_completed"])
            self.assertTrue(cancelled["artwork_completed"])
            self.assertFalse(cancelled["waveforms_completed"])
            self.assertIn("Completed steps are saved", cancelled["message"])
            later = precache.status()
            self.assertTrue(later["scan_completed"])
            self.assertTrue(later["artwork_completed"])
            self.assertFalse(later["waveforms_completed"])
            self.assertTrue((self.root / "precache_state.json").is_file())
            self.assertFalse((self.root / "cache" / "precache_state.json").exists())

        restarted = ComputerPrecache(
            self.folders,
            self.art,
            self.waveform,
            ffmpeg=lambda: "ffmpeg",
            yield_seconds=0.0,
            scan_poll_interval=0.005,
            workers=1,
        )
        self.addCleanup(restarted.close)
        idle = restarted.status()
        self.assertFalse(idle["running"])
        self.assertTrue(idle["scan_completed"])
        self.assertTrue(idle["artwork_completed"])
        self.assertFalse(idle["waveforms_completed"])

    def test_resume_after_artwork_skips_scan_and_artwork_and_cached_waveforms(self):
        entered = threading.Event()
        release = threading.Event()
        wf_calls = {"n": 0}

        def first_run_wf(folders, identity, *, buckets=120, client_gone=lambda: False, require_disk=False):
            wf_calls["n"] += 1
            if wf_calls["n"] == 1:
                return self.waveform.__class__.read(
                    self.waveform, folders, identity, buckets=buckets, client_gone=client_gone
                )
            entered.set()
            while not release.is_set():
                if client_gone():
                    raise ConnectionAbortedError()
                time.sleep(0.005)
            return [0.5] * buckets

        with mock.patch.object(self.waveform, "read", side_effect=first_run_wf):
            first = self.make_precache(workers=1)
            first.start()
            self.assertTrue(entered.wait(timeout=3.0))
            self.assertTrue(first.status()["artwork_completed"])
            first.cancel()
            cancelled = _wait_done(first)
            release.set()
            self.assertEqual(cancelled["phase"], "cancelled")
            self.assertTrue(cancelled["artwork_completed"])
            self.assertFalse(cancelled["waveforms_completed"])
            self.assertGreaterEqual(len(list(self.wave_cache.glob("*.json"))), 1)

        art_calls_before = self.art_runner.call_count
        pcm_calls_before = self.extract_pcm.call_count
        fresh = self.fresh_folders()
        resumed = self.open_precache(fresh)
        with mock.patch.object(fresh.library, "start") as scan_start, \
             mock.patch.object(self.art, "read") as art_read:
            started = resumed.start()
            self.assertEqual(started["phase"], "waveforms")
            self.assertTrue(started["scan_completed"])
            self.assertTrue(started["artwork_completed"])
            st = _wait_done(resumed)
            scan_start.assert_not_called()
            art_read.assert_not_called()
        self.assertEqual(st["phase"], "done")
        self.assertTrue(st["scan_completed"])
        self.assertTrue(st["artwork_completed"])
        self.assertTrue(st["waveforms_completed"])
        self.assertEqual(self.art_runner.call_count, art_calls_before)
        self.assertGreater(self.extract_pcm.call_count, pcm_calls_before)
        self.assertEqual(st["waveforms_done"], 2)
        self.assertEqual(st["waveforms_cached"] + st["waveforms_skipped"], 2)
        self.assertGreaterEqual(st["waveforms_skipped"], 1)

    def test_cache_clear_and_new_library_items_invalidate_completion_flags(self):
        precache = self.make_precache(workers=1)
        precache.start()
        st = _wait_done(precache)
        self.assertTrue(st["scan_completed"])
        self.assertTrue(st["artwork_completed"])
        self.assertTrue(st["waveforms_completed"])

        precache.invalidate_caches(artwork=True)
        after_art = precache.status()
        self.assertTrue(after_art["scan_completed"])
        self.assertFalse(after_art["artwork_completed"])
        self.assertTrue(after_art["waveforms_completed"])

        precache.invalidate_caches(waveforms=True)
        after_wf = precache.status()
        self.assertFalse(after_wf["waveforms_completed"])
        self.assertFalse(after_wf["artwork_completed"])
        self.assertTrue(after_wf["scan_completed"])

        precache.start()
        restored = _wait_done(precache)
        self.assertTrue(restored["artwork_completed"])
        self.assertTrue(restored["waveforms_completed"])

        extra = self.root / "more_music"
        extra.mkdir()
        (extra / "Track3.mp3").write_bytes(b"mp3-data-three" * 16)
        self.folders.add(str(extra))
        changed = precache.status()
        self.assertFalse(changed["scan_completed"])
        self.assertFalse(changed["artwork_completed"])
        self.assertFalse(changed["waveforms_completed"])

        precache.start()
        again = _wait_done(precache)
        self.assertTrue(again["scan_completed"])
        self.assertTrue(again["artwork_completed"])
        self.assertTrue(again["waveforms_completed"])

        (self.media / "Track4.mp3").write_bytes(b"mp3-data-four" * 16)
        self.folders.library.start(manual=False)
        for _ in range(200):
            if not self.folders.library.status()["scanning"]:
                break
            time.sleep(0.01)
        items_changed = precache.status()
        self.assertTrue(items_changed["scan_completed"])
        self.assertFalse(items_changed["artwork_completed"])
        self.assertFalse(items_changed["waveforms_completed"])


    def test_corrupt_checkpoint_and_interrupted_replace_leave_recoverable_state(self):
        path = self.root / "new" / "nested" / "precache_state.json"
        job = self.make_precache(state_path=path)
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        old = path.read_bytes()
        with mock.patch("worldmedia_runtime.os.replace", side_effect=OSError("interrupted")):
            with self.assertRaises(OSError):
                job.invalidate_caches(artwork=True)
        self.assertEqual(path.read_bytes(), old)
        self.assertEqual(list(path.parent.glob("*.tmp")), [])
        job.status()
        self.assertFalse(json.loads(path.read_text())["artwork_completed"])
        path.write_bytes(b'{"version":1,')
        restarted = self.make_precache(state_path=path)
        self.assertFalse(restarted.status()["scan_completed"])
        restarted.start()
        self.assertTrue(_wait_done(restarted)["scan_completed"])
        self.assertTrue(json.loads(path.read_text())["waveforms_completed"])

    def test_restart_stable_digest_ignores_revision_generation_and_art_version(self):
        job = self.make_precache()
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        job.invalidate_caches(waveforms=True)
        item = next(iter(self.folders.library._items.values()))
        item["art_ver"] = str(item.get("art_ver") or "") + "ff"
        self.folders.library._full_snapshot = None
        self.folders.library._generation = "shipped-update"
        self.folders.library._revision = 10**15
        restarted = self.make_precache()
        status = restarted.status()
        self.assertTrue(status["scan_completed"])
        self.assertTrue(status["artwork_completed"])
        self.assertFalse(status["waveforms_completed"])
        with mock.patch.object(restarted, "_run_artwork_phase") as artwork:
            restarted.start()
            self.assertTrue(_wait_done(restarted)["waveforms_completed"])
            artwork.assert_not_called()

    def test_completed_steps_survive_a_new_library_and_precache_after_update(self):
        job = self.make_precache(workers=1)
        job.start()
        done = _wait_done(job)
        self.assertTrue(done["scan_completed"])
        self.assertTrue(done["artwork_completed"])
        self.assertTrue(done["waveforms_completed"])
        path = self.root / "precache_state.json"
        self.assertTrue(path.is_file())
        self.assertFalse((self.root / "cache" / "precache_state.json").exists())
        saved = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(saved["digest_kind"], "content-v2")
        self.assertEqual(saved["version"], 1)
        self.assertNotIn("generation", saved)
        self.assertNotIn("revision", saved)
        self.assertEqual(len(saved["digest"]), 64)

        fresh = self.fresh_folders()
        restarted = self.open_precache(fresh)
        status = restarted.status()
        self.assertEqual(fresh.library._generation, "shipped-update")
        self.assertGreaterEqual(fresh.library._revision, 10**18)
        self.assertTrue(status["scan_completed"])
        self.assertTrue(status["artwork_completed"])
        self.assertTrue(status["waveforms_completed"])
        rewritten = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(rewritten["digest"], saved["digest"])
        self.assertEqual(rewritten["scan_completed"], True)
        self.assertEqual(rewritten["artwork_completed"], True)
        self.assertEqual(rewritten["waveforms_completed"], True)

    def test_status_waits_for_disk_load_and_keeps_offline_items(self):
        job = self.make_precache()
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        checkpoint = self.root / "precache_state.json"
        saved = checkpoint.read_bytes()
        self.media.rename(self.root / "disconnected")
        fresh = self.fresh_folders()
        resumed = self.open_precache(fresh)
        self.assertFalse(fresh.library._loaded)
        with fresh.library._load_lock:
            entered = threading.Event()
            def poll():
                entered.set()
                resumed.status()
            thread = threading.Thread(target=poll)
            thread.start()
            self.assertTrue(entered.wait(2))
            self.assertTrue(thread.is_alive())
            self.assertEqual(checkpoint.read_bytes(), saved)
        thread.join(3)
        self.assertFalse(thread.is_alive())
        snap = fresh.library.snapshot()
        self.assertFalse(snap["folders"][0]["available"])
        self.assertEqual(len(snap["items"]), 3)
        self.assertTrue(resumed.status()["waveforms_completed"])
        self.assertEqual(checkpoint.read_bytes(), saved)

        resumed.invalidate_caches(waveforms=True)
        resumed.start()
        offline = _wait_done(resumed)
        self.assertTrue(offline["scan_completed"])
        self.assertTrue(offline["artwork_completed"])
        self.assertFalse(offline["waveforms_completed"])
        self.assertIn("Offline folders", offline["message"])
        (self.root / "disconnected").rename(self.media)
        # The scanner checks the drive again after reconnection.
        fresh.library.start()
        while fresh.library.status()["scanning"]:
            time.sleep(0.005)
        resumed.start()
        self.assertTrue(_wait_done(resumed)["waveforms_completed"])

    def test_idle_poll_hashes_26000_rows_once_per_published_revision(self):
        job = self.make_precache()
        snap = {"generation": "session", "revision": 1, "folders": [self.folder],
                "items": [{"id": str(i), "mtime": 1, "size": i} for i in range(26000)]}
        def status():
            return {"generation": snap["generation"], "revision": snap["revision"], "scanning": False}
        with mock.patch.object(self.folders.library, "status", side_effect=status), \
             mock.patch.object(self.folders.library, "snapshot", return_value=snap) as read, \
             mock.patch("worldmedia_computer_precache.hashlib.sha256", wraps=hashlib.sha256) as digest:
            for _ in range(10):
                job.status()
            self.assertEqual(digest.call_count, 1)
            read.assert_called_once()
            snap["revision"] += 1
            snap["items"][0]["size"] += 1
            job.status()
            self.assertEqual(digest.call_count, 2)

    def test_legacy_checkpoint_adopts_content_digest_without_clearing_steps(self):
        job = self.make_precache(workers=1)
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        path = self.root / "precache_state.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        folder_ids = list(data["folder_ids"])
        data["digest"] = "a" * 64
        data.pop("digest_kind", None)
        data["scan_completed"] = True
        data["artwork_completed"] = True
        data["waveforms_completed"] = False
        path.write_text(json.dumps(data), encoding="utf-8")

        fresh = self.fresh_folders(generation="legacy-update", revision=10**17)
        restarted = self.open_precache(fresh)
        status = restarted.status()
        self.assertTrue(status["scan_completed"])
        self.assertTrue(status["artwork_completed"])
        self.assertFalse(status["waveforms_completed"])
        rewritten = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(rewritten["digest_kind"], "content-v2")
        self.assertNotEqual(rewritten["digest"], "a" * 64)
        self.assertEqual(sorted(rewritten["folder_ids"]), sorted(folder_ids))
        self.assertTrue(rewritten["scan_completed"])
        self.assertTrue(rewritten["artwork_completed"])
        self.assertFalse(rewritten["waveforms_completed"])
        with mock.patch.object(fresh.library, "start") as scan_start:
            started = restarted.start()
            self.assertEqual(started["phase"], "waveforms")
            self.assertTrue(_wait_done(restarted)["waveforms_completed"])
            scan_start.assert_not_called()

    def test_partial_artwork_survives_a_new_library_and_resume_skips_the_scan(self):
        entered = threading.Event()
        release = threading.Event()
        calls = {"n": 0}

        def slow_art(folders, identity, **kwargs):
            calls["n"] += 1
            if calls["n"] == 1:
                return ComputerArt.read(self.art, folders, identity, **kwargs)
            entered.set()
            client_gone = kwargs.get("client_gone") or (lambda: False)
            while not release.is_set():
                if client_gone():
                    raise ConnectionAbortedError()
                time.sleep(0.005)
            raise ConnectionAbortedError()

        with mock.patch.object(self.art, "read", side_effect=slow_art):
            job = self.make_precache(workers=1)
            job.start()
            self.assertTrue(entered.wait(timeout=3.0), "artwork did not reach a second file")
            self.assertTrue(job.status()["scan_completed"])
            self.assertFalse(job.status()["artwork_completed"])
            job.cancel()
            cancelled = _wait_done(job)
            release.set()
            self.assertEqual(cancelled["phase"], "cancelled")
            self.assertTrue(cancelled["scan_completed"])
            self.assertFalse(cancelled["artwork_completed"])

        fresh = self.fresh_folders(generation="partial-artwork-update")
        restarted = self.open_precache(fresh)
        idle = restarted.status()
        self.assertTrue(idle["scan_completed"])
        self.assertFalse(idle["artwork_completed"])
        self.assertFalse(idle["waveforms_completed"])
        with mock.patch.object(fresh.library, "start") as scan_start:
            started = restarted.start()
            self.assertEqual(started["phase"], "artwork")
            self.assertTrue(started["scan_completed"])
            self.assertFalse(started["artwork_completed"])
            done = _wait_done(restarted)
            scan_start.assert_not_called()
        self.assertTrue(done["scan_completed"])
        self.assertTrue(done["artwork_completed"])
        self.assertGreaterEqual(done["art_skipped"], 1)

    def test_partial_scan_cancel_does_not_award_scan_across_restart(self):
        started = threading.Event()

        def hang_start(*_args, **_kwargs):
            started.set()
            return {"scanning": True, "phase": "walking", "folders_done": 0, "folders_total": 1, "files_found": 12000}

        def hang_status():
            return {"scanning": True, "phase": "reading", "folders_done": 0, "folders_total": 1, "files_found": 12000}

        with mock.patch.object(self.folders.library, "start", side_effect=hang_start), \
             mock.patch.object(self.folders.library, "status", side_effect=hang_status), \
             mock.patch.object(self.folders.library, "cancel"):
            job = self.make_precache(workers=1)
            job.start()
            self.assertTrue(started.wait(timeout=3.0))
            job.cancel()
            cancelled = _wait_done(job)
            self.assertEqual(cancelled["phase"], "cancelled")
            self.assertFalse(cancelled["scan_completed"])
            self.assertFalse(cancelled["artwork_completed"])

        fresh = self.fresh_folders()
        restarted = self.open_precache(fresh)
        status = restarted.status()
        self.assertFalse(status["scan_completed"])
        self.assertFalse(status["artwork_completed"])
        self.assertFalse(status["waveforms_completed"])

    def test_scanning_status_and_first_status_do_not_wipe_or_create_a_checkpoint(self):
        job = self.make_precache(workers=1)
        self.assertFalse(job.status()["scan_completed"])
        self.assertFalse((self.root / "precache_state.json").exists())
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        with mock.patch.object(self.folders.library, "status", return_value={"scanning": True, "phase": "reading"}):
            status = job.status()
        self.assertTrue(status["scan_completed"])
        self.assertTrue(status["artwork_completed"])
        self.assertTrue(status["waveforms_completed"])
        saved = json.loads((self.root / "precache_state.json").read_text(encoding="utf-8"))
        self.assertTrue(saved["scan_completed"])
        self.assertTrue(saved["artwork_completed"])
        self.assertTrue(saved["waveforms_completed"])

    def test_checkpoint_path_leaves_cache_dirs_and_refuses_mei_temp(self):
        self.assertIsNone(_durable_checkpoint_path(Path("C:/_MEI12345/precache_state.json")))
        self.assertIsNone(_durable_checkpoint_path(Path("C:/app/_MEIPASS/data/precache_state.json")))
        nested = self.root / "cache" / "computer-art" / "precache_state.json"
        inside = self.make_precache(state_path=nested)
        self.assertEqual(inside._state_path, self.root / "precache_state.json")
        outside = self.root / "kept" / "precache_state.json"
        other = self.make_precache(state_path=outside)
        self.assertEqual(other._state_path, outside)

    def test_invalidation_during_artwork_cannot_recommit_a_cleared_step(self):
        entered = threading.Event()
        def wait_for_cancel(*args, client_gone, **kwargs):
            entered.set()
            while not client_gone():
                time.sleep(0.001)
            raise ConnectionAbortedError()
        job = self.make_precache(workers=1)
        with mock.patch.object(self.art, "read", side_effect=wait_for_cancel):
            job.start()
            self.assertTrue(entered.wait(3))
            job.invalidate_caches(artwork=True)
            status = _wait_done(job)
        self.assertEqual(status["phase"], "cancelled")
        self.assertTrue(status["scan_completed"])
        self.assertFalse(status["artwork_completed"])
        self.assertFalse(self.make_precache().status()["artwork_completed"])

    def test_scan_error_is_retryable_without_awarding_any_steps(self):
        job = self.make_precache()
        with mock.patch.object(self.folders.library, "start", return_value={
            "scanning": False, "last_error": "Drive unavailable",
        }):
            job.start()
            status = _wait_done(job)
        self.assertEqual(status["phase"], "error")
        self.assertFalse(status["scan_completed"])
        self.assertFalse(status["artwork_completed"])

    def test_verified_scan_detects_size_mtime_and_deletion_even_at_constant_file_count(self):
        job = self.make_precache()
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        original = job._fingerprint["digest"]
        self.song1.write_bytes(self.song1.read_bytes() + b"edited")
        job.start()
        self.assertEqual(_wait_done(job)["waveforms_cached"], 1)
        self.assertNotEqual(job._fingerprint["digest"], original)
        self.song1.unlink()
        (self.media / "Replacement.mp3").write_bytes(self.song2.read_bytes())
        job.start()
        self.assertEqual(_wait_done(job)["waveforms_cached"], 1)

    def test_corrupt_waveform_is_repaired_from_memory_on_full_verification(self):
        job = self.make_precache()
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        path = next(self.wave_cache.glob("*.json"))
        path.write_bytes(b"truncated")
        calls = self.extract_pcm.call_count
        job.start()
        self.assertTrue(_wait_done(job)["waveforms_completed"])
        self.assertEqual(len(json.loads(path.read_text())["peaks"]), 120)
        self.assertEqual(self.extract_pcm.call_count, calls)


class ComputerPrecacheRouteTests(unittest.TestCase):
    def setUp(self):
        self.token = "precache-test-token"
        self.server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        self.port = self.server.server_port
        self.origin = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.enterContext(mock.patch.object(worldmedia_server, "SESSION_TOKEN", self.token))
        self.addCleanup(self._stop_server)

    def _stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def _request(self, method: str, path: str, *, headers=None, body: bytes | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            resp = conn.getresponse()
            raw = resp.read()
            return resp.status, json.loads(raw.decode("utf-8"))
        finally:
            conn.close()

    def _get_headers(self):
        return {"X-WorldMedia-Token": self.token}

    def _post_headers(self):
        return {
            "Origin": self.origin,
            "X-WorldMedia-Token": self.token,
            "Content-Type": "application/json",
        }

    def test_precache_routes_auth_method_allowlist_and_handlers(self):
        fake = mock.Mock()
        fake.status.return_value = {"running": False, "phase": "idle", "done": 0, "total": 0}
        fake.start.return_value = {"running": True, "phase": "scanning", "done": 0, "total": 0}
        fake.cancel.return_value = {"running": False, "phase": "cancelled", "done": 0, "total": 0}

        with mock.patch.object(worldmedia_server, "COMPUTER_PRECACHE", fake):
            # Missing auth rejected with 403.
            status, _ = self._request("GET", "/api/v1/computer/precache/status")
            self.assertEqual(status, 403)
            status, _ = self._request("POST", "/api/v1/computer/precache/start", body=b"{}")
            self.assertEqual(status, 403)

            # Wrong HTTP methods return 405.
            status, payload = self._request(
                "POST", "/api/v1/computer/precache/status", headers=self._post_headers(), body=b"{}"
            )
            self.assertEqual(status, 405)
            self.assertEqual(payload["error"]["code"], "METHOD_NOT_ALLOWED")

            for post_route in ("/api/v1/computer/precache/start", "/api/v1/computer/precache/cancel"):
                status, payload = self._request("GET", post_route, headers=self._get_headers())
                self.assertEqual(status, 405)
                self.assertEqual(payload["error"]["code"], "METHOD_NOT_ALLOWED")

            # Unexpected body fields return 400.
            status, payload = self._request(
                "POST", "/api/v1/computer/precache/start",
                headers=self._post_headers(), body=b'{"extra": true}',
            )
            self.assertEqual(status, 400)
            self.assertEqual(payload["error"]["code"], "UNEXPECTED_FIELDS")

            status, payload = self._request(
                "POST", "/api/v1/computer/precache/cancel",
                headers=self._post_headers(), body=b'{"extra": 1}',
            )
            self.assertEqual(status, 400)
            self.assertEqual(payload["error"]["code"], "UNEXPECTED_FIELDS")

            # Valid GET status, POST start, POST cancel succeed.
            status, payload = self._request("GET", "/api/v1/computer/precache/status", headers=self._get_headers())
            self.assertEqual(status, 200)
            self.assertEqual(payload["data"]["phase"], "idle")

            status, payload = self._request(
                "POST", "/api/v1/computer/precache/start", headers=self._post_headers(), body=b"{}"
            )
            self.assertEqual(status, 200)
            self.assertTrue(payload["data"]["running"])

            status, payload = self._request(
                "POST", "/api/v1/computer/precache/cancel", headers=self._post_headers(), body=b"{}"
            )
            self.assertEqual(status, 200)
            self.assertEqual(payload["data"]["phase"], "cancelled")

            # save_caches=False ApiError surfaces cleanly as HTTP 400.
            fake.start.side_effect = ApiError(400, "CACHE_DISABLED", CACHE_DISABLED_MESSAGE)
            status, payload = self._request(
                "POST", "/api/v1/computer/precache/start", headers=self._post_headers(), body=b"{}"
            )
            self.assertEqual(status, 400)
            self.assertEqual(payload["error"]["code"], "CACHE_DISABLED")
            self.assertEqual(payload["error"]["message"], CACHE_DISABLED_MESSAGE)


if __name__ == "__main__":
    unittest.main()
