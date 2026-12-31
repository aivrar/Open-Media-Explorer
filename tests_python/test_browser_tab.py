"""Unit tests for the Browser tab bookmark store, ad/tracker filter, and WASAPI loopback."""
from __future__ import annotations

import http.client
import json
import os
import struct
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_server
from worldmedia_routes_browser import handle_browser_action
from worldmedia_security import ApiError
from worldmedia_browser import (
    NativeBrowserHost,
    normalize_eq_curve_payload,
    normalize_seek_seconds,
    normalize_volume_pct,
    youtube_thumbnail_for_url,
)
from worldmedia_cache_policy import cache_stats, load_cache_policy, prune_caches, save_cache_policy
from worldmedia_browser_store import (
    BrowserBookmarkStore,
    DEFAULT_BOOKMARKS,
    extract_page_artwork_candidates,
    extract_page_artwork_url,
    is_auth_popup_url,
    is_blocked_ad_request,
    normalize_web_url,
    origin_artwork_fallbacks,
    youtube_thumbnail_url,
)
from worldmedia_loopback import PCM_SAMPLE_RATE, PCM_SAMPLES, PcmRingBuffer, ProcessAudioLoopback


class BrowserStoreTests(unittest.TestCase):
    def test_url_normalization_accepts_http_https_and_bare_domains(self) -> None:
        self.assertEqual(normalize_web_url("youtube.com"), "https://youtube.com/")
        self.assertEqual(normalize_web_url("https://soundcloud.com/discover?q=1"), "https://soundcloud.com/discover?q=1")
        for bad in ("", "   ", "javascript:alert(1)", "file:///C:/Windows", "data:text/html,hi", "http://user:pass@example.com"):
            with self.assertRaises(ValueError, msg=f"should reject {bad!r}"):
                normalize_web_url(bad)

    def test_ad_filter_blocks_third_party_ad_networks_and_keeps_media_cdns(self) -> None:
        page = "https://www.youtube.com/watch?v=abc"
        self.assertTrue(is_blocked_ad_request("https://googleads.g.doubleclick.net/pagead/ads", page))
        self.assertTrue(is_blocked_ad_request("https://cdn.taboola.com/libtrc/loader.js", page))
        self.assertTrue(is_blocked_ad_request("https://ib.adnxs.com/ut/v3", page))
        # Media and primary site hosts are never blocked.
        self.assertFalse(is_blocked_ad_request("https://rr1---sn.googlevideo.com/videoplayback", page))
        self.assertFalse(is_blocked_ad_request("https://i.ytimg.com/vi/abc/hqdefault.jpg", page))
        self.assertFalse(is_blocked_ad_request("https://cf-media.sndcdn.com/track.mp3", "https://soundcloud.com/"))
        # Same-site requests are exempt.
        self.assertFalse(is_blocked_ad_request("https://www.doubleclick.net/info", "https://doubleclick.net/"))

    def test_auth_popup_detection(self) -> None:
        self.assertTrue(is_auth_popup_url("https://accounts.google.com/o/oauth2/v2/auth"))
        self.assertTrue(is_auth_popup_url("https://tenant.auth0.com/authorize"))
        self.assertFalse(is_auth_popup_url("https://example.com/oauth/authorize"))
        self.assertFalse(is_auth_popup_url("https://www.youtube.com/watch?v=123"))

    def test_bookmark_store_seeds_defaults_and_persists_save_and_remove(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "browser-bookmarks.json"
            store = BrowserBookmarkStore(path)
            initial = store.list()
            self.assertEqual(len(initial), len(DEFAULT_BOOKMARKS))

            saved = store.save({"title": "KEXP", "url": "kexp.org", "category": "Radio"})
            self.assertFalse(saved["replaced"])
            self.assertEqual(saved["bookmark"]["url"], "https://kexp.org/")
            self.assertTrue(path.is_file())

            # Updating same URL replaces in place.
            updated = store.save({"title": "KEXP 90.3 FM", "url": "https://kexp.org/", "category": "Radio"})
            self.assertTrue(updated["replaced"])
            self.assertEqual(updated["bookmark"]["id"], saved["bookmark"]["id"])

            remaining = store.remove(saved["bookmark"]["id"])
            self.assertEqual(len(remaining), len(DEFAULT_BOOKMARKS))

    def test_bookmark_store_restore_defaults_brings_back_missing_starters_and_keeps_custom(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "browser-bookmarks.json"
            store = BrowserBookmarkStore(path)
            store.save({"title": "My Blog", "url": "https://example.org/blog", "category": "Web"})
            store.remove("web-youtube")
            store.remove("web-tubi")
            ids_before = {item["id"] for item in store.list()}
            self.assertNotIn("web-youtube", ids_before)
            self.assertNotIn("web-tubi", ids_before)

            restored = store.restore_defaults()
            ids_after = {item["id"] for item in restored}
            urls_after = {item["url"] for item in restored}
            self.assertIn("web-youtube", ids_after)
            self.assertIn("web-tubi", ids_after)
            self.assertIn("https://example.org/blog", urls_after)
            self.assertEqual(len(restored), len(DEFAULT_BOOKMARKS) + 1)

    def test_extract_page_artwork_url_prefers_og_image_skips_svg_and_blocks_private(self) -> None:
        html = (
            b'<html><head>'
            b'<link rel="icon" type="image/svg+xml" href="/logo.svg">'
            b'<link rel="apple-touch-icon" href="/apple-touch.png">'
            b'<meta property="og:image" content="/media/hero.jpg">'
            b'</head><body></body></html>'
        )
        self.assertEqual(
            extract_page_artwork_url(html, "https://example.org/watch/1"),
            "https://example.org/media/hero.jpg",
        )
        # Skips SVG and private loopback hosts, falls back to raster icon.
        html_fallback = (
            b'<html><head>'
            b'<meta property="og:image" content="http://127.0.0.1/secret.png">'
            b'<meta name="twitter:image" content="https://example.org/card.svg">'
            b'<link rel="icon" href="/favicon-32.png">'
            b'</head></html>'
        )
        self.assertEqual(
            extract_page_artwork_url(html_fallback, "https://example.org/"),
            "https://example.org/favicon-32.png",
        )
        self.assertEqual(
            youtube_thumbnail_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        )
        self.assertEqual(youtube_thumbnail_url("https://www.youtube.com/"), "")
        self.assertEqual(
            extract_page_artwork_candidates(html, "https://example.org/watch/1"),
            [
                "https://example.org/media/hero.jpg",
                "https://example.org/apple-touch.png",
                "https://example.org/apple-touch-icon.png",
                "https://example.org/favicon.ico",
            ],
        )
        self.assertEqual(
            origin_artwork_fallbacks("https://mixcloud.com/live"),
            ["https://mixcloud.com/apple-touch-icon.png", "https://mixcloud.com/favicon.ico"],
        )

    def test_preview_artwork_handler_returns_public_relay_url_and_falls_back(self) -> None:
        from unittest import mock
        from worldmedia_catalog import AssetRegistration

        class _DummyHandler:
            _handle_browser_preview_artwork = worldmedia_server.WorldMediaHandler._handle_browser_preview_artwork

        candidates = [
            "https://cdn.example.org/broken-og.jpg",
            "https://cdn.example.org/working-icon.png",
        ]
        token_urls: dict[str, str] = {}
        read_calls: list[str] = []

        def fake_register(payload):
            token = f"tok-{len(token_urls) + 1}"
            token_urls[token] = payload["url"]
            return AssetRegistration(
                token=token,
                url=payload["url"],
                source_id=payload["source_id"],
                item_id=payload["item_id"],
                expires_at=time.time() + 300.0,
            )

        def fake_read(token: str):
            url = token_urls[token]
            read_calls.append(url)
            if "broken-og" in url:
                raise RuntimeError("404 upstream")
            return object()

        worldmedia_server.WEB_PREVIEW_CACHE.clear()
        with (
            mock.patch.object(worldmedia_server, "_fetch_web_page_artwork_candidates", return_value=candidates),
            mock.patch.object(worldmedia_server.ASSET_REGISTRY, "register", side_effect=fake_register),
            mock.patch.object(worldmedia_server.ASSET_REGISTRY, "read", side_effect=fake_read),
            mock.patch.object(worldmedia_server, "load_cache_policy", return_value={"save_caches": False}),
        ):
            res = _DummyHandler()._handle_browser_preview_artwork({
                "url": "https://example.org/",
                "item_id": "web-example",
            })
        self.assertEqual(res["relay_url"], "/api/v1/assets/tok-2")
        self.assertEqual(res["artwork_url"], "https://cdn.example.org/working-icon.png")
        self.assertEqual(read_calls, candidates)


class LoopbackBufferTests(unittest.TestCase):
    def test_ring_buffer_preserves_order_and_handles_silence(self) -> None:
        buf = PcmRingBuffer(size=8)
        raw = struct.pack("<6f", 1.0, 2.0, 3.0, 4.0, 5.0, 6.0)
        buf.write_bytes(raw)
        buf.write_bytes(struct.pack("<4f", 7.0, 8.0, 9.0, 10.0))
        seq, snap, has_audio = buf.snapshot()
        self.assertTrue(has_audio)
        self.assertEqual(seq, 2)
        self.assertEqual(struct.unpack("<8f", snap), (3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0))

        buf.write_bytes(b"\x00" * (8 * 4), silent=True)
        _seq2, snap2, _ = buf.snapshot()
        self.assertEqual(struct.unpack("<8f", snap2), (0.0,) * 8)

    def test_process_loopback_activates_cleanly_on_windows_10_2004_plus(self) -> None:
        cap = ProcessAudioLoopback(idle_timeout=1.0)
        if not cap.available:
            self.skipTest("WASAPI Process Loopback requires Windows 10 2004+.")
        try:
            packet = cap.encode_binary_packet(pid=os.getpid())
            self.assertIsNotNone(packet)
            self.assertEqual(len(packet), 8 + PCM_SAMPLES * 4)
            _seq, rate = struct.unpack("<II", packet[:8])
            self.assertEqual(rate, PCM_SAMPLE_RATE)
        finally:
            self.assertTrue(cap.stop(timeout=2.0))


class BrowserAudioHttpTests(unittest.TestCase):
    def setUp(self) -> None:
        self.enterContext(mock.patch.object(worldmedia_server, "_rate_log", {}))

    def test_audio_pcm_route_accepts_since_query_and_returns_binary_frames(self) -> None:
        browser_data = Path(self.enterContext(tempfile.TemporaryDirectory()))
        browser_host = NativeBrowserHost(browser_data)
        self.enterContext(mock.patch.object(worldmedia_server, "BROWSER_HOST", browser_host))
        fake_packet = struct.pack("<II", 7, PCM_SAMPLE_RATE) + (b"\x00" * (PCM_SAMPLES * 4))

        def fake_read(*, since_seq: int = -1):
            return None if since_seq >= 7 else fake_packet

        self.enterContext(mock.patch.object(browser_host, "read_audio_pcm", fake_read))
        server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        port = server.server_port
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            conn.request("GET", "/api/v1/session")
            resp = conn.getresponse()
            self.assertEqual(resp.status, 200)
            token = json.loads(resp.read())["data"]["token"]

            headers = {"X-WorldMedia-Token": token}
            conn.request("GET", "/api/v1/browser/audio-pcm", headers=headers)
            r1 = conn.getresponse()
            body1 = r1.read()
            self.assertEqual(r1.status, 200)
            self.assertEqual(len(body1), 8 + PCM_SAMPLES * 4)
            self.assertEqual(struct.unpack("<II", body1[:8]), (7, PCM_SAMPLE_RATE))

            # Query parameter ?since=0 must be accepted (not rejected with 400 QUERY_NOT_ALLOWED).
            conn.request("GET", "/api/v1/browser/audio-pcm?since=0", headers=headers)
            r2 = conn.getresponse()
            body2 = r2.read()
            self.assertEqual(r2.status, 200)
            self.assertEqual(len(body2), 8 + PCM_SAMPLES * 4)

            # Up-to-date ?since=7 returns 204 No Content.
            conn.request("GET", "/api/v1/browser/audio-pcm?since=7", headers=headers)
            r3 = conn.getresponse()
            r3.read()
            self.assertEqual(r3.status, 204)

            flip_headers = {**headers, "Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"}
            for fields in ({"flipped": True}, {}, {"flipped": 0}, {"flipped": "false"},
                           {"flipped": None}, {"flipped": False, "extra": 1}, {"flipped": False}):
                with self.subTest(fields=fields):
                    body = json.dumps({"action": "video_flip", **fields}).encode()
                    conn.request("POST", "/api/v1/browser/action", body=body, headers=flip_headers)
                    response = conn.getresponse()
                    payload = json.loads(response.read())
                    if len(fields) == 1 and isinstance(fields.get("flipped"), bool):
                        self.assertEqual(response.status, 200, payload)
                        self.assertIs(payload["data"]["video_flipped"], fields["flipped"])
                    else:
                        self.assertEqual(response.status, 400, payload)
                        self.assertEqual(payload["error"]["code"], "INVALID_BROWSER_ACTION")
                        self.assertIs(browser_host.state()["video_flipped"], True)

            # EQ action validates and applies curve over authenticated POST.
            eq_body = json.dumps({
                "action": "eq",
                "curve": {"preamp": 3.5, "bands": [6, 3, 0, -2, 0, 1, 2, 3, 4, 5], "bypassed": False},
            }).encode("utf-8")
            conn.request(
                "POST",
                "/api/v1/browser/action",
                body=eq_body,
                headers={
                    "X-WorldMedia-Token": token,
                    "Origin": f"http://127.0.0.1:{port}",
                    "Content-Type": "application/json",
                },
            )
            r4 = conn.getresponse()
            payload4 = json.loads(r4.read())
            self.assertEqual(r4.status, 200)
            self.assertTrue(payload4["ok"])

            # Volume action validates and applies 0..100 integer over authenticated POST.
            vol_body = json.dumps({"action": "volume", "volume": 42.4}).encode("utf-8")
            conn.request(
                "POST",
                "/api/v1/browser/action",
                body=vol_body,
                headers={
                    "X-WorldMedia-Token": token,
                    "Origin": f"http://127.0.0.1:{port}",
                    "Content-Type": "application/json",
                },
            )
            r5 = conn.getresponse()
            payload5 = json.loads(r5.read())
            self.assertEqual(r5.status, 200)
            self.assertTrue(payload5["ok"])
            self.assertEqual(payload5["data"]["volume"], 42)

            bad_vol_body = json.dumps({"action": "volume", "volume": True}).encode("utf-8")
            conn.request(
                "POST",
                "/api/v1/browser/action",
                body=bad_vol_body,
                headers={
                    "X-WorldMedia-Token": token,
                    "Origin": f"http://127.0.0.1:{port}",
                    "Content-Type": "application/json",
                },
            )
            r6 = conn.getresponse()
            r6.read()
            self.assertEqual(r6.status, 400)

            # Seek action validates non-negative seconds over authenticated POST.
            seek_body = json.dumps({"action": "seek", "position": 125.5, "seq": 2}).encode("utf-8")
            conn.request(
                "POST",
                "/api/v1/browser/action",
                body=seek_body,
                headers={
                    "X-WorldMedia-Token": token,
                    "Origin": f"http://127.0.0.1:{port}",
                    "Content-Type": "application/json",
                },
            )
            r7 = conn.getresponse()
            payload7 = json.loads(r7.read())
            self.assertEqual(r7.status, 200)
            self.assertTrue(payload7["ok"])
            self.assertAlmostEqual(payload7["data"]["media_position"], 125.5, places=2)

            for bad_pos in (-5, True, "bad", None):
                bad_seek = json.dumps({"action": "seek", "position": bad_pos}).encode("utf-8")
                conn.request(
                    "POST",
                    "/api/v1/browser/action",
                    body=bad_seek,
                    headers={
                        "X-WorldMedia-Token": token,
                        "Origin": f"http://127.0.0.1:{port}",
                        "Content-Type": "application/json",
                    },
                )
                r_bad = conn.getresponse()
                r_bad.read()
                self.assertEqual(r_bad.status, 400, f"expected 400 for seek position {bad_pos!r}")
            conn.close()
        finally:
            server.shutdown()
            server.server_close()


class BrowserFullscreenTests(unittest.TestCase):
    def setUp(self):
        class Hook:
            def __iadd__(self, callback):
                self.callback = callback
                return self

        def rectangle(x, y, width, height):
            return SimpleNamespace(X=x, Y=y, Width=width, Height=height)

        self.rect = rectangle
        self.screen = SimpleNamespace(Bounds=rectangle(-1920, 0, 1920, 1080),
                                      WorkingArea=rectangle(-1920, 0, 1920, 1040))
        screens = SimpleNamespace(FromControl=lambda form: self.screen, FromRectangle=lambda bounds: self.screen)
        forms = SimpleNamespace(FormWindowState=SimpleNamespace(Normal="Normal"), Screen=screens,
                                FormBorderStyle=SimpleNamespace(**{"None": "None"}))
        clr = {"System": SimpleNamespace(Action=lambda fn: fn), "System.Windows.Forms": forms,
               "System.Drawing": SimpleNamespace(Rectangle=rectangle, Size=lambda w, h: (w, h)),
               "Microsoft.Web.WebView2.Core": mock.MagicMock()}
        self.enterContext(mock.patch.dict("sys.modules", clr))
        self.normal = rectangle(-1400, 100, 1000, 700)
        self.posted = []
        self.form = SimpleNamespace(
            IsDisposed=False, Disposing=False, IsHandleCreated=True, InvokeRequired=False,
            BeginInvoke=self.posted.append, SuspendLayout=mock.Mock(), ResumeLayout=mock.Mock(),
            WindowState="Normal", FormBorderStyle="Sizable", Bounds=self.normal, RestoreBounds=self.normal, DeviceDpi=96,
            ClientSize=SimpleNamespace(Width=1000, Height=700), Controls=mock.Mock())
        self.core = mock.MagicMock(ContainsFullScreenElement=False, BrowserProcessId=123)
        self.core.ContainsFullScreenElementChanged = Hook()
        self.view = mock.Mock(CoreWebView2=self.core)
        self.host = NativeBrowserHost(Path("unused"), loopback=mock.Mock())
        self.host.bind_window(SimpleNamespace(native=self.form))
        self.host.attach_on_ui()
        self.form.Controls.GetChildIndex.return_value = 3
        self.view.IsDisposed = False
        self.host._webview = self.view
        self.host._on_ready(self.view, None)
        self.assertTrue(self.host.state()["ready"])
        self.host.set_bounds(10, 40, 950, 600, 1000, 700, True)
        self.docked = self.view.Bounds

    def mode(self, mode):
        return handle_browser_action(None, SimpleNamespace(BROWSER_HOST=self.host),
                                     {"action": "fullscreen-mode", "mode": mode})

    def change(self, active):
        self.core.ContainsFullScreenElement = active
        self.core.ContainsFullScreenElementChanged.callback(self.core, None)

    def test_default_and_mode_switch_during_dom_fullscreen(self):
        self.assertEqual(self.host.state()["fullscreen_mode"], "in-app")
        for bad in (None, False, [], "WHOLE-SCREEN", "whole-screen ", "window"):
            with self.assertRaises(ApiError):
                self.mode(bad)
        self.change(True)
        self.posted.pop()()
        self.assertFalse(self.host.state()["fullscreen_active"])
        self.form.SuspendLayout.assert_not_called()
        self.assertEqual(self.view.Bounds, self.docked)
        self.assertTrue(self.mode("whole-screen")["fullscreen_active"])
        self.assertEqual((self.form.Bounds, self.form.FormBorderStyle), (self.screen.Bounds, "None"))
        self.assertEqual(self.view.Bounds, self.rect(0, 0, 1000, 700))
        self.assertFalse(self.mode("in-app")["fullscreen_active"])
        self.assertEqual((self.form.Bounds, self.form.FormBorderStyle), (self.normal, "Sizable"))
        self.assertEqual(self.view.Bounds, self.docked)
        self.form.Controls.SetChildIndex.assert_called_once_with(self.view, 3)
        self.assertTrue(self.core.ContainsFullScreenElement)

    def test_main_and_browser_share_the_window_restore_state(self):
        from worldmedia_native import _bind_webview_fullscreen

        main = SimpleNamespace(ContainsFullScreenElement=False,
                               ContainsFullScreenElementChanged=type(self.core.ContainsFullScreenElementChanged)())
        _bind_webview_fullscreen(self.form, main, self.host.fullscreen_window)
        self.mode("whole-screen")
        for browser_first in (True, False):
            with self.subTest(browser_first=browser_first):
                def main_changed(active):
                    main.ContainsFullScreenElement = active
                    main.ContainsFullScreenElementChanged.callback(main, None)

                first, second = (self.change, main_changed) if browser_first else (main_changed, self.change)
                for change, active in ((first, True), (second, True), (first, False)):
                    change(active)
                    self.posted.pop()()
                    self.assertEqual(self.form.FormBorderStyle, "None")
                second(False)
                self.posted.pop()()
                self.assertEqual((self.form.Bounds, self.form.FormBorderStyle), (self.normal, "Sizable"))

    def test_worker_bounds_are_applied_only_on_ui_thread(self):
        import threading

        worker = threading.Thread(target=self.host.set_bounds, args=(50, 70, 600, 400, 1000, 700, True))
        worker.start()
        worker.join()
        self.assertEqual(self.view.Bounds, self.docked)
        self.posted.pop()()
        self.assertEqual(self.view.Bounds, self.rect(50, 70, 600, 400))

    def test_fullscreen_exit_reclamps_minimum_and_bounds_on_same_monitor(self):
        self.screen.DeviceName = "unchanged"
        self.form.MinimumSize = (980, 660)
        self.form.Bounds = self.rect(-1800, 80, 1280, 860)
        self.mode("whole-screen")
        self.change(True)
        self.posted.pop()()
        self.screen.WorkingArea = self.rect(-1920, 40, 850, 480)
        self.change(False)
        self.posted.pop()()
        self.assertEqual(self.form.MinimumSize, (850, 480))
        self.assertEqual(self.form.Bounds, self.screen.WorkingArea)

    def test_fullscreen_exit_uses_new_form_dpi_before_maximizing(self):
        self.form.WindowState = "Maximized"
        self.mode("whole-screen")
        self.change(True)
        self.posted.pop()()
        self.form.DeviceDpi = 144
        self.change(False)
        self.posted.pop()()
        self.assertEqual(self.form.MinimumSize, (1470, 990))
        self.assertEqual(self.form.Bounds, self.rect(-1470, 50, 1470, 990))
        self.assertEqual(self.form.WindowState, "Maximized")

    def test_queued_escape_maximized_restore_latest_dock_and_disconnected_screen(self):
        self.mode("whole-screen")
        self.change(True)
        self.change(False)
        self.assertEqual(len(self.posted), 1)
        self.posted.pop()()
        self.form.SuspendLayout.assert_not_called()
        self.form.WindowState = "Maximized"
        self.form.Bounds = self.screen.WorkingArea
        self.form.ClientSize = SimpleNamespace(Width=1920, Height=1080)
        self.change(True)
        self.assertEqual(self.form.WindowState, "Maximized")
        self.view.BringToFront.reset_mock()
        self.posted.pop()()
        self.assertEqual(self.form.WindowState, "Normal")
        self.view.BringToFront.assert_called_once()
        self.view.Focus.assert_called_once()
        self.host.set_bounds(20, 50, 850, 450, 960, 540, True)
        self.assertEqual(self.view.Bounds, self.rect(0, 0, 1920, 1080))
        self.host.set_bounds(0, 0, 0, 0, 0, 0, True)
        self.assertTrue(self.host.state()["fullscreen_active"])
        self.screen.WorkingArea = self.rect(0, 40, 900, 800)
        self.change(False)
        self.posted.pop()()
        self.assertEqual(self.form.Bounds, self.rect(0, 90, 900, 700))
        self.assertEqual((self.form.WindowState, self.form.FormBorderStyle), ("Maximized", "Sizable"))
        self.assertEqual(self.view.Bounds, self.rect(40, 100, 1700, 900))
        self.assertFalse(self.host.state()["fullscreen_active"])

    def test_hide_show_and_close_with_pending_event(self):
        self.mode("whole-screen")
        self.change(True)
        self.posted.pop()()
        self.host.set_bounds(0, 0, 0, 0, 0, 0, False)
        self.assertFalse(self.view.Visible)
        self.assertEqual(self.view.Bounds, self.docked)
        self.assertEqual(self.form.Bounds, self.normal)
        self.assertFalse(self.mode("whole-screen")["fullscreen_active"])
        self.host.set_bounds(10, 40, 950, 600, 1000, 700, True)
        self.assertTrue(self.host.state()["fullscreen_active"])
        self.change(True)
        self.host.begin_close_on_ui()
        self.posted.pop()()
        self.assertEqual(self.form.Bounds, self.normal)
        self.assertEqual(self.form.FormBorderStyle, "Sizable")
        self.assertEqual(self.view.Bounds, self.docked)
        self.view.Dispose.assert_called_once()
        self.assertFalse(self.host.state()["fullscreen_active"])


class BrowserEqAndHandoffTests(unittest.TestCase):
    def test_normalize_eq_curve_clamps_ranges_and_handles_invalid_values(self) -> None:
        curve = normalize_eq_curve_payload({
            "preamp": 99,
            "bands": [20, -25, "bad", float("nan"), 3.5],
            "q": [0.01, 50, "x"],
            "highPassHz": 9999,
            "lowPassHz": 200,
            "passSlope": 48,
            "bypassed": False,
        })
        self.assertEqual(curve["preamp"], 6.0)
        self.assertEqual(curve["bands"][:5], [12.0, -12.0, 0.0, 0.0, 3.5])
        self.assertEqual(len(curve["bands"]), 10)
        self.assertEqual(curve["q"][0], 0.25)
        self.assertEqual(curve["q"][1], 8.0)
        self.assertEqual(curve["highPassHz"], 600)
        self.assertEqual(curve["lowPassHz"], 1000)
        self.assertEqual(curve["passSlope"], 48)
        self.assertFalse(curve["bypassed"])
        legacy = normalize_eq_curve_payload({"bypassed": False})
        self.assertEqual(legacy["highPassHz"], 0)
        self.assertEqual(legacy["lowPassHz"], 0)
        self.assertEqual(legacy["passSlope"], 12)
        self.assertEqual(normalize_eq_curve_payload({"passSlope": 24})["passSlope"], 24)
        self.assertEqual(normalize_eq_curve_payload({"passSlope": True})["passSlope"], 12)
        self.assertEqual(normalize_eq_curve_payload({"passSlope": 96})["passSlope"], 12)

    def test_pause_media_auto_mutes_when_browser_still_reports_audio(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp) / "wv2")
            try:
                with host._lock:
                    host._state["playing_audio"] = True
                    host._state["muted"] = False
                host.pause_media(auto_mute_fallback=True)
                time.sleep(0.32)
                self.assertTrue(host.state()["muted"])
                self.assertTrue(host._auto_muted)

                # Navigating to a fresh URL clears auto-mute automatically.
                host.navigate("https://bandcamp.com/")
                self.assertFalse(host.state()["muted"])
                self.assertFalse(host._auto_muted)
            finally:
                host.shutdown()

    def test_youtube_thumbnail_extraction(self) -> None:
        self.assertEqual(
            youtube_thumbnail_for_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123"),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        )
        self.assertEqual(
            youtube_thumbnail_for_url("https://youtu.be/dQw4w9WgXcQ"),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        )
        self.assertEqual(
            youtube_thumbnail_for_url("https://www.youtube.com/shorts/dQw4w9WgXcQ"),
            "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        )
        self.assertEqual(youtube_thumbnail_for_url("https://www.youtube.com/"), "")
        self.assertEqual(youtube_thumbnail_for_url("https://bandcamp.com/"), "")

    def test_non_auth_sized_popup_navigates_in_tab_and_toggle_play_resumes(self) -> None:
        class FakeCore:
            def __init__(self) -> None:
                self.IsMuted = False
                self.scripts: list[str] = []
                self.navigated: list[str] = []

            def ExecuteScriptAsync(self, script: str) -> None:
                self.scripts.append(script)

            def Navigate(self, url: str) -> None:
                self.navigated.append(url)

        class FakeArgs:
            def __init__(self, uri: str, user_initiated: bool = True) -> None:
                self.Uri = uri
                self.IsUserInitiated = user_initiated
                self.Handled = False

        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp))
            fake_core = FakeCore()
            host._core = fake_core
            host._run_on_ui = lambda fn, wait=False, timeout=2.0: fn()

            # SomaFM web player popup stays in the tab instead of spawning a floating window.
            soma_args = FakeArgs("https://somafm.com/player/#/now-playing/groovesalad", user_initiated=True)
            host._on_new_window_requested(fake_core, soma_args)
            self.assertTrue(soma_args.Handled)
            self.assertEqual(fake_core.navigated, ["https://somafm.com/player/#/now-playing/groovesalad"])

            # OAuth popups also stay inside our hardened isolated WebView2 (no unmanaged popup escape).
            oauth_args = FakeArgs("https://accounts.google.com/o/oauth2/v2/auth", user_initiated=True)
            host._on_new_window_requested(fake_core, oauth_args)
            self.assertTrue(oauth_args.Handled)
            self.assertEqual(fake_core.navigated[-1], "https://accounts.google.com/o/oauth2/v2/auth")

            # toggle_play(play=True) clears auto-mute and runs the resume script.
            with host._lock:
                host._auto_muted = True
                host._state["muted"] = True
                host._state["playing_audio"] = False
                fake_core.IsMuted = True
            host.toggle_play(play=True)
            self.assertFalse(fake_core.IsMuted)
            self.assertFalse(host.state()["muted"])
            self.assertTrue(any("resumeLast" in s for s in fake_core.scripts))
            host.shutdown(timeout=0.2)

    def test_stale_eq_sequence_never_overwrites_a_newer_curve(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp))
            host._run_on_ui = lambda fn, wait=False, timeout=2.0: None
            newer = {"preamp": 0, "bands": [5] * 10, "bypassed": False, "seq": 7}
            older = {"preamp": 0, "bands": [-5] * 10, "bypassed": False}
            host.set_eq(newer)
            host.set_eq(older, cmd_seq=3)
            self.assertEqual(host._eq_curve["bands"], [5.0] * 10)
            host.set_eq({**older, "seq": 2})
            self.assertEqual(host._eq_curve["bands"], [5.0] * 10)
            host.set_eq({**older, "seq": 8})
            self.assertEqual(host._eq_curve["bands"], [-5.0] * 10)

    def script_callbacks(self):
        host = NativeBrowserHost(Path(self.enterContext(tempfile.TemporaryDirectory())))
        self.addCleanup(host.shutdown, timeout=0.2)
        host._core = mock.Mock()
        host._run_on_ui = lambda fn, **kwargs: fn() or True
        host._sync_scheduler = object()
        callbacks = []
        host._core.ExecuteScriptAsync.return_value.ContinueWith.side_effect = (
            lambda fn, scheduler: callbacks.append(fn)
        )
        generic = mock.MagicMock()
        generic.__getitem__.return_value = lambda fn: fn
        modules = {"System": SimpleNamespace(Action=generic, String=str),
                   "System.Threading.Tasks": SimpleNamespace(Task=generic)}
        self.enterContext(mock.patch.dict("sys.modules", modules))
        return host, callbacks

    def test_seek_returns_page_clamped_position_after_async_acknowledgment(self):
        host, callbacks = self.script_callbacks()
        report = {"position": 25.0, "duration": 90, "seekable": True, "paused": True}
        task = SimpleNamespace(IsFaulted=False, IsCanceled=False, Result=json.dumps(json.dumps(report)))
        done = threading.Event()

        def deliver_result(timeout):
            self.assertEqual(timeout, 0.35)
            callbacks.pop()(task)
            self.assertTrue(done.is_set())
            return True

        with mock.patch("worldmedia_browser.threading.Event", return_value=done), \
                mock.patch.object(done, "wait", side_effect=deliver_result):
            result = host.seek_media(30.0)
        self.assertEqual(result["media_position"], 25.0)
        self.assertTrue(result["media_seekable"])

    def test_null_seek_ack_waits_for_metadata_without_returning_the_target(self):
        host, callbacks = self.script_callbacks()
        host._core.Source = "https://example.org/video"
        host._core.DocumentTitle = "Video"
        host._state.update(url=host._core.Source, media_position=12.0, media_duration=90.0)
        done = threading.Event()

        def deliver_result(timeout):
            callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="null"))
            self.assertFalse(done.is_set())
            self.assertIsNone(host.state()["media_position"])
            callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result='{"playback":null}'))
            self.assertTrue(done.is_set())
            return True

        with mock.patch("worldmedia_browser.threading.Event", return_value=done), \
                mock.patch.object(done, "wait", side_effect=deliver_result):
            result = host.seek_media(30.0)
        self.assertIsNone(result["media_position"])
        self.assertIsNone(result["media_duration"])

    def test_unscheduled_seek_restores_previous_position(self):
        host, _ = self.script_callbacks()
        host._state.update(media_position=12.0, media_duration=90.0)
        host._run_on_ui = mock.Mock(return_value=False)
        with mock.patch("worldmedia_browser.threading.Event") as event:
            result = host.seek_media(80)
            event.return_value.wait.assert_not_called()
        self.assertEqual(result["media_position"], 12.0)
        self.assertEqual(host.state()["media_position"], 12.0)
        self.assertEqual(host._seek_settle_until, 0.0)

    def test_failed_seek_restores_position_even_if_metadata_refresh_times_out(self):
        host, callbacks = self.script_callbacks()
        host._state.update(playing_audio=True, media_position=12.0)
        done = threading.Event()

        def deliver_failure(timeout):
            callbacks.pop()(SimpleNamespace(IsFaulted=True))
            self.assertFalse(done.is_set())
            return False

        with mock.patch("worldmedia_browser.threading.Event", return_value=done), \
                mock.patch.object(done, "wait", side_effect=deliver_failure):
            result = host.seek_media(30.0)
        self.assertEqual(result["media_position"], 12.0)
        callbacks.pop()(SimpleNamespace(IsFaulted=True))
        self.assertTrue(done.is_set())

    def test_seek_timeout_still_reconciles_the_late_page_result(self):
        host, callbacks = self.script_callbacks()
        done = threading.Event()
        with mock.patch("worldmedia_browser.threading.Event", return_value=done), \
                mock.patch.object(done, "wait", return_value=False) as wait:
            result = host.seek_media(30.0)
            wait.assert_called_once_with(timeout=0.35)
        self.assertEqual(result["media_position"], 30.0)
        self.assertFalse(done.is_set())
        callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result='{"position":25}'))
        self.assertTrue(done.is_set())
        self.assertEqual(host.state()["media_position"], 25.0)

    def test_seek_result_applies_clamped_position_and_ignores_older_callbacks(self):
        host, callbacks = self.script_callbacks()
        host._refresh_media_meta_on_ui = mock.Mock()
        host.seek_media(10)
        optimistic = host.seek_media(30)
        callbacks.pop(0)(SimpleNamespace(IsFaulted=True))
        host._refresh_media_meta_on_ui.assert_not_called()
        self.assertGreater(host._seek_settle_until, 0)
        report = {"position": 25.0, "duration": 90, "seekable": True, "paused": True, "hasVideo": True}
        callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result=json.dumps(json.dumps(report))))
        self.assertEqual(host._seek_settle_until, 0)
        self.assertEqual(host.state()["media_position"], 25.0)
        self.assertGreater(host.state()["rev"], optimistic["rev"])
        self.assertTrue(host.state()["media_has_video"])
        for task in (SimpleNamespace(IsFaulted=True), SimpleNamespace(IsFaulted=False, IsCanceled=True),
                     SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="null")):
            host.seek_media(35)
            callbacks.pop()(task)
            self.assertEqual(host._seek_settle_until, 0)
            host._refresh_media_meta_on_ui.assert_called_once()
            host._refresh_media_meta_on_ui.reset_mock()

    def test_navigation_invalidates_failed_unflip_even_when_new_page_needs_no_flip(self):
        for event in ("_on_navigation_completed", "_on_source_changed"):
            host, callbacks = self.script_callbacks()
            host._refresh_media_meta_on_ui = mock.Mock()
            host.set_video_flip(True)
            callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="true"))
            self.assertTrue(host._confirmed_video_flip)
            host.set_video_flip(False)
            unflip = callbacks.pop()
            old_gen = host._video_flip_gen
            core = SimpleNamespace(Source="https://example.org/new", DocumentTitle="New",
                                   CanGoBack=True, CanGoForward=False)
            with mock.patch.object(host, "_push_video_flip_on_ui", wraps=host._push_video_flip_on_ui) as push:
                getattr(host, event)(core, None)
                if event == "_on_source_changed":
                    push.assert_called_once_with(False, gen=old_gen + 1)
                    callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="false"))
                else:
                    push.assert_not_called()
            unflip(SimpleNamespace(IsFaulted=True))
            self.assertFalse(host.state()["video_flipped"])
            self.assertFalse(host._confirmed_video_flip)

    def test_core_source_sync_reissues_pending_unflip_before_source_changed(self):
        host, callbacks = self.script_callbacks()
        host._refresh_media_meta_on_ui = mock.Mock()
        host._state["url"] = "https://example.org/old"
        host.set_video_flip(True)
        callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="true"))
        self.assertTrue(host._confirmed_video_flip)
        host.set_video_flip(False)
        old_unflip = callbacks.pop()
        old_gen = host._video_flip_gen
        core = SimpleNamespace(Source="https://example.org/new", DocumentTitle="New",
                               CanGoBack=True, CanGoForward=False)
        with mock.patch.object(host, "_push_video_flip_on_ui", wraps=host._push_video_flip_on_ui) as push:
            self.assertTrue(host._sync_core_source_on_ui(core))
            push.assert_called_once_with(False, gen=old_gen + 1)
            host._on_source_changed(core, None)
            push.assert_called_once()
        callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="false"))
        old_unflip(SimpleNamespace(IsFaulted=True))
        self.assertFalse(host.state()["video_flipped"])
        self.assertFalse(host._confirmed_video_flip)

    def test_flip_success_while_newer_request_is_pending_is_the_rollback_target(self):
        host, callbacks = self.script_callbacks()
        host.set_video_flip(True)
        host.set_video_flip(False)
        callbacks.pop(0)(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="true"))
        self.assertFalse(host.state()["video_flipped"])
        callbacks.pop(0)(SimpleNamespace(IsFaulted=True))
        self.assertTrue(host.state()["video_flipped"])
        self.assertTrue(host._confirmed_video_flip)
        self.assertIn("setVideoFlip(true)", host._core.ExecuteScriptAsync.call_args.args[0])
        callbacks.pop(0)(SimpleNamespace(IsFaulted=True))
        self.assertEqual(callbacks, [], "a failed reconciliation must not retry forever")

    def test_video_flip_rolls_back_failed_execution_and_ignores_stale_callbacks(self):
        host, callbacks = self.script_callbacks()
        with self.subTest("rollback and out-of-order results"):
            fault = SimpleNamespace(IsFaulted=True)
            success = SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="true")
            initial = host.set_video_flip(True)
            self.assertTrue(initial["video_flipped"])
            callbacks.pop()(fault)
            self.assertFalse(host.state()["video_flipped"])
            self.assertGreater(host.state()["rev"], initial["rev"])
            host.set_video_flip(True)
            callbacks.pop()(success)
            for failure in (fault, SimpleNamespace(IsFaulted=False, IsCanceled=True),
                            SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="null")):
                host.set_video_flip(False)
                callbacks.pop()(failure)
                self.assertTrue(host.state()["video_flipped"])
            host.set_video_flip(False)
            host.set_video_flip(True)
            callbacks.pop()(success)
            callbacks.pop()(SimpleNamespace(IsFaulted=False, IsCanceled=False, Result="false"))
            host.set_video_flip(False)
            callbacks.pop()(fault)
            self.assertTrue(host.state()["video_flipped"])

    def test_playback_video_presence_alone_changes_revision_and_resets(self):
        host = NativeBrowserHost(Path(self.enterContext(tempfile.TemporaryDirectory())))
        self.addCleanup(host.shutdown, timeout=0.2)
        self.assertFalse(host.state()["media_has_video"])
        for present in (False, True, False, True):
            before = host.state()["rev"]
            host._apply_page_playback_report({"position": 2, "hasVideo": present}, host._seek_cmd_gen)
            self.assertIs(host.state()["media_has_video"], present)
            self.assertGreater(host.state()["rev"], before)
        with host._lock:
            host._reset_media_timeline_locked()
        self.assertFalse(host.state()["media_has_video"])

    def test_video_flip_injects_script_and_survives_navigation_stop(self):
        host = NativeBrowserHost(Path(self.enterContext(tempfile.TemporaryDirectory())))
        self.addCleanup(host.shutdown, timeout=0.2)
        core = mock.Mock(Source="https://example.org/", DocumentTitle="Video",
                         CanGoBack=False, CanGoForward=False)
        host._core = core
        host._run_on_ui = lambda fn, **kwargs: fn()
        host._refresh_media_meta_on_ui = mock.Mock()
        initial = host.state()
        self.assertIs(initial["video_flipped"], False)
        state = host.set_video_flip(True)
        self.assertGreater(state["rev"], initial["rev"])
        self.assertIs(state["video_flipped"], True)
        script = core.ExecuteScriptAsync.call_args.args[0]
        self.assertIn("wm-browser-video-flip", script)
        self.assertIn("video { scale: -1 1 !important; }", script)
        self.assertIn("window.__wmBrowserMedia.setVideoFlip(true)", script)
        self.assertIs(host.stop()["video_flipped"], True)
        core.Stop.assert_called_once()
        core.ExecuteScriptAsync.reset_mock()
        host._on_navigation_completed(core, None)
        core.ExecuteScriptAsync.assert_any_call(script)
        core.ExecuteScriptAsync.reset_mock()
        host._on_source_changed(core, None)
        core.ExecuteScriptAsync.assert_any_call(script)
        self.assertIs(host.set_video_flip(False)["video_flipped"], False)
        self.assertIn("window.__wmBrowserMedia.setVideoFlip(false)", core.ExecuteScriptAsync.call_args.args[0])
        core.ExecuteScriptAsync.reset_mock()
        host._on_navigation_completed(core, None)
        self.assertFalse(any(".setVideoFlip(" in call.args[0] for call in core.ExecuteScriptAsync.call_args_list))

    def test_two_way_volume_and_mute_sync_guards_stale_polls_and_reapplies_on_nav(self) -> None:
        self.assertEqual(normalize_volume_pct(0), 0)
        self.assertEqual(normalize_volume_pct(54.6), 55)
        self.assertEqual(normalize_volume_pct(180), 100)
        self.assertEqual(normalize_volume_pct(-10), 0)
        for bad in (True, False, "loud", float("nan"), float("inf"), None):
            with self.assertRaises(ValueError, msg=f"must reject {bad!r}"):
                normalize_volume_pct(bad)

        class FakeCore:
            def __init__(self) -> None:
                self.IsMuted = False
                self.Source = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
                self.DocumentTitle = "Test Video - YouTube"
                self.CanGoBack = False
                self.CanGoForward = False
                self.scripts: list[str] = []

            def ExecuteScriptAsync(self, script: str) -> None:
                self.scripts.append(script)

        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp))
            fake_core = FakeCore()
            host._core = fake_core
            host._run_on_ui = lambda fn, wait=False, timeout=2.0: fn()

            # App -> Browser volume pushes setVolume(65) and bumps command generation.
            st = host.set_volume(65)
            self.assertEqual(st["volume"], 65)
            self.assertEqual(st["page_volume_seq"], 0)
            self.assertTrue(any("setVolume(65)" in s for s in fake_core.scripts))
            gen_after_app = host._vol_cmd_gen

            # Stale poll from an older generation must be ignored (no bounce-back).
            host._apply_page_volume_report({"seq": 1, "volume": 90, "muted": False}, gen_after_app - 1)
            self.assertEqual(host.state()["volume"], 65)
            self.assertEqual(host.state()["page_volume_seq"], 0)

            # Fresh page user gesture updates volume + mute + core.IsMuted and bumps page_volume_seq.
            host._apply_page_volume_report({"seq": 1, "volume": 35, "muted": True}, gen_after_app)
            st2 = host.state()
            self.assertEqual(st2["volume"], 35)
            self.assertTrue(st2["muted"])
            self.assertTrue(fake_core.IsMuted)
            self.assertEqual(st2["page_volume_seq"], 1)

            # Duplicate seq is ignored (no double-apply).
            host._apply_page_volume_report({"seq": 1, "volume": 35, "muted": True}, gen_after_app)
            self.assertEqual(host.state()["page_volume_seq"], 1)

            # App -> Browser unmute syncs both core.IsMuted and in-page setMuted(false).
            fake_core.scripts.clear()
            host.set_muted(False)
            self.assertFalse(fake_core.IsMuted)
            self.assertTrue(any("setMuted(false)" in s for s in fake_core.scripts))

            # Navigation completion resets page seq and re-pushes app volume (35) to new document.
            fake_core.scripts.clear()
            host._on_navigation_completed(fake_core, None)
            self.assertEqual(host._last_page_vol_seq, 0)
            self.assertTrue(any("setVolume(35)" in s for s in fake_core.scripts))
            host.shutdown(timeout=0.2)

    def test_browser_timeline_sync_seek_projection_and_navigation_reset(self) -> None:
        self.assertEqual(normalize_seek_seconds(0), 0.0)
        self.assertEqual(normalize_seek_seconds(123.5), 123.5)
        self.assertEqual(normalize_seek_seconds("42.25"), 42.25)
        for bad in (True, False, -0.1, -5, "soon", float("nan"), float("inf"), float("-inf"), None):
            with self.assertRaises(ValueError, msg=f"must reject {bad!r}"):
                normalize_seek_seconds(bad)

        class FakeCore:
            def __init__(self) -> None:
                self.Source = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
                self.DocumentTitle = "Movie - YouTube"
                self.CanGoBack = False
                self.CanGoForward = False
                self.scripts: list[str] = []

            def ExecuteScriptAsync(self, script: str) -> None:
                self.scripts.append(script)

        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp))
            fake_core = FakeCore()
            host._core = fake_core
            poll_calls = []

            def fake_run_on_ui(fn, wait=False, timeout=2.0):
                if fn == host._poll_media_volume_on_ui:
                    poll_calls.append(True)
                    with host._lock:
                        host._vol_poll_inflight = False
                    return True
                fn()
                return True

            host._run_on_ui = fake_run_on_ui

            # Mark Browser ready and playing in the background (visible=False, playing_audio=True).
            with host._lock:
                host._state["ready"] = True
                host._state["visible"] = False
                host._state["playing_audio"] = True
                host._state["url"] = fake_core.Source
                host._last_vol_poll_at = 0.0

            gen0 = host._seek_cmd_gen
            rev0 = host.state()["rev"]
            self.assertEqual(len(poll_calls), 1, "state() should poll while playing audio in background")

            # Report finite seekable video at 1200s / 7200s at 1.5x rate.
            host._apply_page_playback_report(
                {
                    "position": 1200.0,
                    "duration": 7200.0,
                    "paused": False,
                    "live": False,
                    "seekable": True,
                    "rate": 1.5,
                },
                gen0,
            )
            st1 = host.state()
            self.assertGreater(st1["rev"], rev0)
            self.assertEqual(st1["media_duration"], 7200.0)
            self.assertTrue(st1["media_seekable"])
            self.assertFalse(st1["media_live"])
            self.assertFalse(st1["media_paused"])
            self.assertEqual(st1["media_rate"], 1.5)

            # Simulate 2 seconds elapsed since sample: state() projects forward by 2 * 1.5 = 3s.
            with host._lock:
                host._media_sample_mono = time.monotonic() - 2.0
            projected = host.state()["media_position"]
            self.assertGreaterEqual(projected, 1202.8)
            self.assertLessEqual(projected, 1203.5)

            # Projection delta clamps at 3.0s so a stalled poll cannot overshoot wildly.
            with host._lock:
                host._media_sample_mono = time.monotonic() - 60.0
            clamped_proj = host.state()["media_position"]
            self.assertAlmostEqual(clamped_proj, 1204.5, places=1)

            # Projection clamps to duration.
            with host._lock:
                host._state["media_position"] = 7199.0
                host._media_sample_mono = time.monotonic() - 10.0
            self.assertEqual(host.state()["media_position"], 7200.0)

            # Paused playback does not project forward.
            host._apply_page_playback_report(
                {
                    "position": 500.0,
                    "duration": 7200.0,
                    "paused": True,
                    "live": False,
                    "seekable": True,
                    "rate": 1.0,
                },
                gen0,
            )
            with host._lock:
                host._media_sample_mono = time.monotonic() - 5.0
            self.assertEqual(host.state()["media_position"], 500.0)

            # Seek updates optimistic position, bumps rev, dispatches seekTo, and clamps to duration.
            rev_before_seek = host.state()["rev"]
            st_seek = host.seek_media(300.0, cmd_seq=5)
            self.assertGreater(st_seek["rev"], rev_before_seek)
            self.assertAlmostEqual(st_seek["media_position"], 300.0, places=2)
            self.assertTrue(any("seekTo(300.000)" in s for s in fake_core.scripts))
            gen_after_seek = host._seek_cmd_gen

            # Out-of-order cmd_seq is dropped.
            fake_core.scripts.clear()
            st_stale_seq = host.seek_media(100.0, cmd_seq=2)
            self.assertAlmostEqual(st_stale_seq["media_position"], 300.0, places=2)
            self.assertEqual(fake_core.scripts, [])

            # Stale report from older seek_gen OR within settle window is ignored.
            host._apply_page_playback_report(
                {"position": 500.0, "duration": 7200.0, "paused": False, "live": False, "seekable": True, "rate": 1.0},
                gen_after_seek - 1,
            )
            self.assertAlmostEqual(host.state()["media_position"], 300.0, places=2)
            host._apply_page_playback_report(
                {"position": 505.0, "duration": 7200.0, "paused": False, "live": False, "seekable": True, "rate": 1.0},
                gen_after_seek,
            )
            self.assertAlmostEqual(host.state()["media_position"], 300.0, places=2)

            # Once settle window expires, live stream report applies cleanly.
            with host._lock:
                host._seek_settle_until = 0.0
            host._apply_page_playback_report(
                {"position": 42.0, "duration": 0.0, "paused": False, "live": True, "seekable": False, "rate": 1.0},
                gen_after_seek,
            )
            st_live = host.state()
            self.assertTrue(st_live["media_live"])
            self.assertFalse(st_live["media_seekable"])
            self.assertEqual(st_live["media_duration"], 0.0)
            self.assertEqual(st_live["media_position"], 42.0)

            # Navigation to a different URL resets timeline state.
            fake_core.Source = "https://www.youtube.com/watch?v=oHg5SJYRHA0"
            host._on_source_changed(fake_core, None)
            st_nav = host.state()
            self.assertIsNone(st_nav["media_position"])
            self.assertIsNone(st_nav["media_duration"])
            self.assertFalse(st_nav["media_seekable"])
            self.assertFalse(st_nav["media_live"])
            host.shutdown(timeout=0.2)


class CachePolicyTests(unittest.TestCase):
    def test_prune_removes_old_disposable_files_but_never_touches_state_or_cookies(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state_file = root / "state" / "playlists.json"
            cookies_file = root / "webview2_browser_data" / "EBWebView" / "Default" / "Network" / "Cookies"
            old_cache = root / "cache" / "old-thumb.bin"
            fresh_cache = root / "cache" / "fresh-thumb.bin"
            browser_cache = root / "webview2_browser_data" / "EBWebView" / "Default" / "Cache" / "f_0001"
            for path in (state_file, cookies_file, old_cache, fresh_cache, browser_cache):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"x" * 2048)

            now = time.time()
            os.utime(old_cache, (now - 20 * 86400, now - 20 * 86400))
            os.utime(fresh_cache, (now - 60, now - 60))
            os.utime(browser_cache, (now - 60, now - 60))

            save_cache_policy(root, {"save_caches": True, "max_age_days": 14, "max_size_mb": 500})
            self.assertEqual(load_cache_policy(root)["max_age_days"], 14)

            pruned = prune_caches(root, now=now)
            self.assertEqual(pruned["removed_files"], 1)
            self.assertFalse(old_cache.exists())
            self.assertTrue(fresh_cache.exists())
            self.assertTrue(browser_cache.exists())
            self.assertTrue(state_file.exists())
            self.assertTrue(cookies_file.exists())

            # Manual purge clears all remaining disposable caches, still keeping state + cookies.
            purged = prune_caches(root, force_all=True, now=now)
            self.assertEqual(purged["removed_files"], 2)
            self.assertEqual(cache_stats(root)["total_bytes"], 0)
            self.assertTrue(state_file.exists())
            self.assertTrue(cookies_file.exists())

    def test_security_and_hardening_guards(self) -> None:
        # Loopback/localhost addresses (including short/hex/octal IPv4 & backslash) and query-only OAuth spoofs are rejected.
        for bad in (
            "http://127.0.0.1:9124/",
            "http://localhost:9124/api/v1/session",
            "http://[::1]:9124/",
            "http://0.0.0.0/",
            "http://127.1/",
            "http://0x7f000001/",
            "http://0177.0.0.1/",
            "http://017700000001/",
            "http://127.0.0.1\\foo",
            "https://@example.com/",
            "https://example.com:99999/",
        ):
            with self.assertRaises(ValueError, msg=f"must reject {bad!r}"):
                normalize_web_url(bad)
        self.assertFalse(is_auth_popup_url("https://evil.example/?next=/login"))
        self.assertFalse(is_auth_popup_url("http://127.0.0.1:9124/login"))
        self.assertTrue(is_auth_popup_url("https://accounts.google.com/o/oauth2/v2/auth"))

        # Cache policy rejects coerced string booleans and bool ints.
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            policy = save_cache_policy(root, {"save_caches": "false", "max_age_days": False, "max_size_mb": True})
            self.assertTrue(policy["save_caches"])
            self.assertEqual(policy["max_age_days"], 14)
            self.assertEqual(policy["max_size_mb"], 500)

        # Shutdown disposes the native WebView2 control before marking _disposed.
        with tempfile.TemporaryDirectory() as tmp:
            host = NativeBrowserHost(Path(tmp))
            disposed_flag = [False]

            class FakeControl:
                Visible = True
                IsDisposed = False

                def Dispose(self) -> None:
                    disposed_flag[0] = True

            class FakeForm:
                IsDisposed = False
                Disposing = False
                IsHandleCreated = True
                InvokeRequired = False

                class Controls:
                    @staticmethod
                    def Remove(_ctrl) -> None:
                        pass

            class FakeWin:
                native = FakeForm()

            host._window = FakeWin()
            host.attach_on_ui()
            host._webview = FakeControl()
            host.shutdown(timeout=0.5)
            self.assertTrue(disposed_flag[0])
            self.assertTrue(host._disposed)


class BrowserScriptLoaderTests(unittest.TestCase):
    SCRIPT_FILES = {
        "_MEDIA_META_SCRIPT": "media_meta.js",
        "_COLLECT_LINKS_SCRIPT": "collect_links.js",
        "_INSPECT_PAGE_SCRIPT": "inspect_page.js",
        "_PAUSE_MEDIA_SCRIPT": "pause_media.js",
        "_RESUME_MEDIA_SCRIPT": "resume_media.js",
        "_BROWSER_EQ_SCRIPT": "browser_eq_media.js",
        "_VOLUME_POLL_SCRIPT": "volume_poll.js",
        "_SHIELD_SCRIPT": "shield_cosmetic.js",
    }

    def test_source_layout_resolves_scripts_next_to_module(self) -> None:
        import worldmedia_browser

        expected = Path(worldmedia_browser.__file__).resolve().parent / "worldmedia_browser_scripts"
        self.assertEqual(worldmedia_browser._scripts_dir(), expected)
        self.assertTrue(expected.is_dir())

    def test_frozen_layout_resolves_scripts_under_meipass(self) -> None:
        import sys
        from unittest import mock

        import worldmedia_browser

        with tempfile.TemporaryDirectory() as temp:
            with mock.patch.object(sys, "frozen", True, create=True), mock.patch.object(sys, "_MEIPASS", temp, create=True):
                self.assertEqual(worldmedia_browser._scripts_dir(), Path(temp) / "worldmedia_browser_scripts")

    def test_all_scripts_load_non_empty_ascii_and_match_constants(self) -> None:
        import worldmedia_browser

        for constant, filename in self.SCRIPT_FILES.items():
            with self.subTest(script=filename):
                loaded = worldmedia_browser._load_script(filename)
                self.assertTrue(loaded.strip())
                loaded.encode("ascii")
                self.assertNotIn("\r", loaded)
                self.assertEqual(getattr(worldmedia_browser, constant), loaded)
        self.assertIn("resumeLast", worldmedia_browser._RESUME_MEDIA_SCRIPT)
        self.assertIn("__wmBrowserMedia", worldmedia_browser._BROWSER_EQ_SCRIPT)
        self.assertIn("getPlaybackState", worldmedia_browser._BROWSER_EQ_SCRIPT)
        self.assertIn("seekTo", worldmedia_browser._BROWSER_EQ_SCRIPT)
        self.assertIn("playback", worldmedia_browser._MEDIA_META_SCRIPT)


if __name__ == "__main__":
    unittest.main()
