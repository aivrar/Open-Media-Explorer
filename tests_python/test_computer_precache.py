from __future__ import annotations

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
from worldmedia_computer_precache import CACHE_DISABLED_MESSAGE, ComputerPrecache
from worldmedia_computer_waveform import ComputerWaveform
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
        self.extract_pcm.assert_not_called()

    def test_cancellation_mid_run_stops_cleanly(self):
        entered = threading.Event()
        release = threading.Event()

        def slow_wf(folders, identity, *, buckets=120, client_gone=lambda: False):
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
