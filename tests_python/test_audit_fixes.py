from __future__ import annotations

import gzip
import io
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from worldmedia_browser import NativeBrowserHost
from worldmedia_cache_policy import _remove_empty_dirs
from worldmedia_downloads import DownloadService
from worldmedia_ffmpeg import _github_target_allowed
import worldmedia_media
from worldmedia_media import _connect_first, _is_global_address
from worldmedia_proxy_cache import _decompress_gzip_bounded
from worldmedia_security import ApiError, read_json_body


class AuditFixesTests(unittest.TestCase):
    def test_github_target_rejects_http_downgrade(self) -> None:
        self.assertTrue(_github_target_allowed(SimpleNamespace(scheme="https", host="github.com")))
        self.assertTrue(_github_target_allowed(SimpleNamespace(scheme="https", host="api.github.com")))
        self.assertFalse(_github_target_allowed(SimpleNamespace(scheme="http", host="github.com")))
        self.assertFalse(_github_target_allowed(SimpleNamespace(scheme="http", host="api.github.com")))

    def test_is_global_address_blocks_nat64_multicast_and_mapped_private(self) -> None:
        self.assertTrue(_is_global_address("93.184.216.34"))
        self.assertFalse(_is_global_address("224.0.0.1"))
        self.assertFalse(_is_global_address("ff02::1"))
        self.assertFalse(_is_global_address("64:ff9b::8.8.8.8"))
        self.assertFalse(_is_global_address("::ffff:127.0.0.1"))
        self.assertFalse(_is_global_address("::ffff:10.0.0.1"))

    def test_read_json_body_rejects_unicode_digits_in_content_length(self) -> None:
        headers = {"Content-Type": "application/json", "Content-Length": "\u00b2"}
        with self.assertRaises(ApiError) as ctx:
            read_json_body(headers, io.BytesIO(b"{}"))
        self.assertEqual(ctx.exception.status, 400)

    def test_download_reserve_paths_prevents_concurrent_same_title_collision(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dl_dir = root / "downloads"
            dl_dir.mkdir(parents=True)
            svc = DownloadService(
                None,
                None,
                paths=SimpleNamespace(downloads_root=dl_dir, portable_root=root, state_root=root),
            )
            reg = SimpleNamespace(source="test", title="Same Song", download_name="Same Song.mp3")
            p1 = svc._reserve_paths(SimpleNamespace(id="job1"), reg, "mp3")
            p2 = svc._reserve_paths(SimpleNamespace(id="job2"), reg, "mp3")
            self.assertNotEqual(p1.final, p2.final)
            with svc._lock:
                svc._reserved_finals.discard(p1.final)
                svc._reserved_finals.discard(p2.final)

    def test_remove_empty_dirs_cleans_nested_parents_in_one_pass(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            base = root / "cache"
            nested = base / "a" / "b" / "c"
            nested.mkdir(parents=True)
            _remove_empty_dirs([base], root)
            self.assertFalse((base / "a").exists())
            self.assertTrue(base.exists())

    def test_browser_host_volume_sequence_and_mute_protection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp) / "browser")
            host.set_volume(70, cmd_seq=5)
            self.assertEqual(host.state()["volume"], 70)
            host.set_volume(20, cmd_seq=3)
            self.assertEqual(host.state()["volume"], 70)
            host.set_volume(45, cmd_seq=6)
            self.assertEqual(host.state()["volume"], 45)

            # User-muted tab must NEVER be unmuted by a page volume report.
            host.set_muted(True)
            with host._lock:
                cmd_gen = host._vol_cmd_gen
            host._apply_page_volume_report({"seq": 1, "volume": 60, "muted": False}, cmd_gen)
            snap = host.state()
            self.assertTrue(snap["muted"])
            self.assertEqual(snap["volume"], 60)

            # Failed _run_on_ui in state() must reset _vol_poll_inflight.
            with host._lock:
                host._core = object()
                host._state["visible"] = True
                host._state["ready"] = True
                host._last_vol_poll_at = 0.0
                host._vol_poll_inflight = False
            host.state()
            self.assertFalse(host._vol_poll_inflight)



class _Generic:
    """Stands in for pythonnet generics such as Action[Task[String]]."""

    def __class_getitem__(cls, _item):
        return lambda fn: fn


def _fake_dotnet_modules() -> dict:
    system = types.ModuleType("System")
    system.Action = _Generic
    system.String = str
    threading_mod = types.ModuleType("System.Threading")
    tasks = types.ModuleType("System.Threading.Tasks")
    tasks.Task = _Generic
    return {"System": system, "System.Threading": threading_mod, "System.Threading.Tasks": tasks}


class _FakeTask:
    def __init__(self, result) -> None:
        self.IsFaulted = False
        self.IsCanceled = False
        self.Result = result


class _FakePending:
    def __init__(self, core, script: str) -> None:
        self.core = core
        self.script = script

    def ContinueWith(self, callback, _scheduler):
        self.core.callbacks.append((self.script, callback))


class _FakeCore:
    def __init__(self, source: str) -> None:
        self.Source = source
        self.DocumentTitle = "Real Page"
        self.CanGoBack = False
        self.CanGoForward = False
        self.IsMuted = False
        self.callbacks: list = []

    def ExecuteScriptAsync(self, script: str):
        return _FakePending(self, script)


class AuditRoundTwoTests(unittest.TestCase):
    def _host(self, tmp: str, source: str = "https://example.org/real") -> tuple[NativeBrowserHost, _FakeCore]:
        host = NativeBrowserHost(Path(tmp) / "browser")
        core = _FakeCore(source)
        host._core = core
        host._sync_scheduler = object()
        host._run_on_ui = lambda fn, wait=False, timeout=2.0: fn() or True
        return host, core

    def test_media_meta_never_takes_url_from_page(self) -> None:
        import json

        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(sys.modules, _fake_dotnet_modules()):
            host, core = self._host(tmp)
            try:
                host._refresh_media_meta_on_ui()
                self.assertEqual(host.state()["url"], "https://example.org/real")
                script, on_done = core.callbacks[-1]
                spoof = json.dumps({
                    "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                    "doc_title": "Spoofed",
                    "title": "Song",
                    "artist": "Band",
                    "artwork": "https://example.org/art.jpg",
                })
                on_done(_FakeTask(json.dumps(spoof)))
                snap = host.state()
                self.assertEqual(snap["url"], "https://example.org/real")
                self.assertEqual(snap["media_title"], "Song")
                self.assertEqual(snap["artwork"], "https://example.org/art.jpg")
            finally:
                host._core = None
                host.shutdown(timeout=0.2)

    def test_stale_pause_callback_cannot_auto_mute_after_resume(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(sys.modules, _fake_dotnet_modules()):
            host, core = self._host(tmp)
            try:
                with host._lock:
                    host._state["playing_audio"] = True
                    host._state["muted"] = False
                host.pause_media(auto_mute_fallback=True)
                pause_callbacks = [cb for script, cb in core.callbacks if "pause" in script.lower()]
                self.assertTrue(pause_callbacks)
                host.toggle_play(play=True)
                # The pause script reports late, after the user already resumed.
                pause_callbacks[-1](_FakeTask("0"))
                self.assertIsNone(host._mute_fallback_timer)
                time.sleep(0.35)
                self.assertFalse(host.state()["muted"])
                self.assertFalse(host._auto_muted)
                self.assertFalse(core.IsMuted)
            finally:
                host._core = None
                host.shutdown(timeout=0.2)

    def test_bounded_gzip_rejects_bomb_and_accepts_normal_body(self) -> None:
        bomb = gzip.compress(bytes(1) * (4 * 1024 * 1024))
        self.assertLess(len(bomb), 64 * 1024)
        with self.assertRaises(ValueError):
            _decompress_gzip_bounded(bomb, 1024 * 1024)
        body = b'{"ok":true}' * 100
        self.assertEqual(_decompress_gzip_bounded(gzip.compress(body), 1024 * 1024), body)
        self.assertEqual(_decompress_gzip_bounded(gzip.compress(b"ab") + gzip.compress(b"cd"), 16), b"abcd")
        with self.assertRaises(ValueError):
            _decompress_gzip_bounded(gzip.compress(body)[:-12], 1024 * 1024)
        with self.assertRaises(ValueError):
            _decompress_gzip_bounded(b"not gzip at all", 1024)

    def test_connect_first_select_failure_without_cancel_callback_stops_quickly(self) -> None:
        def broken_select(*_args, **_kwargs):
            raise OSError("select failed")

        started = time.monotonic()
        with mock.patch.object(worldmedia_media.select, "select", side_effect=broken_select) as patched:
            with self.assertRaises(OSError) as ctx:
                _connect_first(["192.0.2.1"], 9, 8.0, None)
        self.assertNotIsInstance(ctx.exception, TypeError)
        self.assertLess(time.monotonic() - started, 2.0)
        self.assertLessEqual(patched.call_count, 3)


if __name__ == "__main__":
    unittest.main()
