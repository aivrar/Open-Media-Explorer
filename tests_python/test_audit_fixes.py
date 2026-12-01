from __future__ import annotations

import io
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from worldmedia_browser import NativeBrowserHost
from worldmedia_cache_policy import _remove_empty_dirs
from worldmedia_downloads import DownloadService
from worldmedia_ffmpeg import _github_target_allowed
from worldmedia_media import _is_global_address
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


if __name__ == "__main__":
    unittest.main()
