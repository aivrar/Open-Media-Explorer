"""Routes, security, and WinForms host lifecycle for the embedded mpv add-on."""
from __future__ import annotations

import http.client
import json
import math
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Queue
from types import SimpleNamespace
from unittest import mock

import worldmedia_routes_mpv
import worldmedia_server
from worldmedia_mpv import InstallCancelled, MpvError, MpvManager, MpvStatus
from worldmedia_mpv_host import MpvVideoHost, scale_css_rect
from worldmedia_mpv_player import MpvPlayer
from worldmedia_security import ApiError


VIDEO_ID = "a" * 24
AUDIO_ID = "b" * 24
UNKNOWN_ID = "c" * 24
OFFLINE_ID = "d" * 24
MISSING_ID = "e" * 24
TRAVERSAL_ID = "f" * 24
ROOT = Path(__file__).resolve().parent.parent


class EventHook:
    def __init__(self) -> None:
        self.handlers = []

    def __iadd__(self, handler):
        self.handlers.append(handler)
        return self

    def __isub__(self, handler):
        self.handlers.remove(handler)
        return self


class FakeControls:
    def __init__(self) -> None:
        self.items = []

    def Add(self, control) -> None:
        self.items.append(control)

    def Remove(self, control) -> None:
        if control in self.items:
            self.items.remove(control)


class FakePanel:
    def __init__(self, handle: int = 42) -> None:
        self.Handle = handle
        self.Visible = True
        self.TabStop = True
        self.BackColor = None
        self.IsDisposed = False
        self.Bounds = None
        self.front = 0
        self.Invalidate = mock.Mock()
        self.Update = mock.Mock()
        self.MouseDown = EventHook()
        self.MouseWheel = EventHook()

    def BringToFront(self) -> None:
        self.front += 1

    def Dispose(self) -> None:
        self.IsDisposed = True
        self.Visible = False


class FakeForm:
    def __init__(self, width: int = 800, height: int = 600, *, invoke_required: bool = False) -> None:
        self.IsDisposed = False
        self.Disposing = False
        self.IsHandleCreated = True
        self.InvokeRequired = invoke_required
        self.Controls = FakeControls()
        self.Resize = EventHook()
        self.FormClosing = EventHook()
        self.Disposed = EventHook()
        self.WindowState = "Normal"
        self.ClientSize = SimpleNamespace(Width=width, Height=height)
        self.ui_calls = 0

    def resize(self, state):
        self.WindowState = state
        for handler in self.Resize.handlers:
            handler(self, None)

    def BeginInvoke(self, action) -> None:
        self.ui_calls += 1
        invoke = getattr(action, "Invoke", None)
        if callable(invoke):
            invoke()
            return
        action()


def rect_tuple(panel) -> tuple[int, int, int, int]:
    bounds = panel.Bounds
    if isinstance(bounds, tuple):
        return bounds
    return (int(bounds.X), int(bounds.Y), int(bounds.Width), int(bounds.Height))


def make_window(width: int = 800, height: int = 600, *, invoke_required: bool = False, native=None):
    panel = FakePanel()
    form = FakeForm(width, height, invoke_required=invoke_required) if native is None else native
    window = SimpleNamespace(native=form, events=SimpleNamespace(shown=EventHook()))
    return panel, form, window


class FakePlayer:
    def current_load_gen(self):
        return self.load_gen

    def cancel_load(self):
        self.load_gen += 1

    def __init__(self) -> None:
        self.load_gen = 0
        self.started = []
        self.loads = []
        self.commands = []
        self.shutdown_calls = 0
        self._state = {
            "running": False,
            "playing": False,
            "paused": False,
            "active": False,
            "position": None,
            "duration": None,
            "volume": None,
            "muted": False,
            "speed": 1.0,
            "path": None,
            "error": None,
        }

    def state(self) -> dict:
        return dict(self._state)

    def ensure_started(self, wid=None, *, cancelled=None) -> None:
        self.started.append(wid)
        self._state["running"] = True

    def load(self, path, **kwargs) -> None:
        self.loads.append((str(path), kwargs))
        self._state.update({
            "running": True,
            "active": True,
            "playing": not kwargs.get("paused"),
            "paused": bool(kwargs.get("paused")),
            "path": str(path),
            "volume": kwargs.get("volume"),
            "muted": bool(kwargs.get("muted")),
        })

    def play(self) -> None:
        self.commands.append(("play",))
        self._state["playing"] = True
        self._state["paused"] = False
        self._state["active"] = True

    def pause(self) -> None:
        self.commands.append(("pause",))
        self._state["playing"] = False
        self._state["paused"] = True

    def stop(self) -> None:
        self.commands.append(("stop",))
        self._state["playing"] = False
        self._state["paused"] = False
        self._state["active"] = False

    def seek(self, seconds) -> None:
        self.commands.append(("seek", seconds))
        self._state["position"] = seconds

    def set_picture(self, picture) -> None:
        self.commands.append(("picture", picture))

    def set_volume(self, value) -> None:
        self.commands.append(("volume", value))
        self._state["volume"] = value

    def set_flip_h(self, flipped) -> None:
        self.commands.append(("flip_h", flipped))
        self._state["flip_h"] = flipped

    def set_mute(self, muted) -> None:
        self.commands.append(("mute", muted))
        self._state["muted"] = muted

    def set_speed(self, speed) -> None:
        self.commands.append(("speed", speed))
        self._state["speed"] = speed

    def set_audio_track(self, track_id) -> None:
        self.commands.append(("audio", track_id))

    def set_subtitle_track(self, track_id) -> None:
        self.commands.append(("sub", track_id))

    def shutdown(self) -> None:
        self.shutdown_calls += 1
        self._state["running"] = False
        self._state["playing"] = False
        self._state["paused"] = False


class FakeManager:
    def __init__(self) -> None:
        self.calls = []
        self.executable = None
        self._status = {
            "state": "missing",
            "source": None,
            "mpv_path": None,
            "version": None,
            "progress": None,
            "error": None,
            "managed": False,
            "actionable_reason": "Install the optional mpv add-on.",
        }

    def status(self, refresh: bool = False) -> dict:
        self.calls.append(("status", refresh))
        return dict(self._status)

    def mpv_executable(self):
        self.calls.append(("executable",))
        return self.executable

    def start_install(self, destination: str = "portable") -> dict:
        self.calls.append(("install", destination))
        self._status = {
            **self._status,
            "state": "installing",
            "source": destination,
            "managed": True,
            "progress": 0.0,
        }
        return dict(self._status)

    def cancel_install(self) -> dict:
        self.calls.append(("cancel",))
        self._status = {**self._status, "state": "cancelled", "managed": True}
        return dict(self._status)

    def uninstall(self, destination=None, *, before_remove=None) -> dict:
        if before_remove:
            before_remove()
        self.calls.append(("uninstall", destination))
        self._status = {
            **self._status,
            "state": "missing",
            "source": None,
            "mpv_path": None,
            "managed": False,
        }
        return dict(self._status)

    def shutdown(self, timeout: float = 10.0) -> bool:
        self.calls.append(("shutdown", timeout))
        return True


class FakeLibrary:
    def __init__(self, items: dict) -> None:
        self.items = items
        self.calls = []

    def entry_with_folder(self, identity):
        self.calls.append(identity)
        found = self.items.get(str(identity).lower())
        if found is None:
            return None
        return found


class FakeFolders:
    def __init__(self, root: Path, items: dict) -> None:
        self.root = root
        self.library = FakeLibrary(items)
        self.allowed = []

    def connected_root(self, folder):
        if not isinstance(folder, dict) or folder.get("available") is False:
            return None
        return folder.get("real")

    def allowed_path(self, folder, rel):
        self.allowed.append(rel)
        if not isinstance(rel, str) or not isinstance(folder, dict):
            return None
        if rel.startswith(("/", "\\")) or ":" in rel or "\0" in rel:
            return None
        parts = tuple(rel.replace("\\", "/").split("/"))
        if any(part in {"", ".", ".."} for part in parts):
            return None
        candidate = self.root.joinpath(*parts)
        try:
            resolved = candidate.resolve()
            resolved.relative_to(self.root.resolve())
        except (OSError, ValueError):
            return None
        if not resolved.is_file():
            return None
        return str(resolved)


def library_items(root: Path) -> dict:
    folder = {"id": "folder-1", "real": str(root), "path": str(root), "available": True}
    offline = {"id": "folder-off", "real": str(root), "path": str(root), "available": False}
    return {
        VIDEO_ID: ({"id": VIDEO_ID, "folder": "folder-1", "rel": "movie.mkv", "kind": "video", "ext": "mkv"}, folder),
        AUDIO_ID: ({"id": AUDIO_ID, "folder": "folder-1", "rel": "song.mp3", "kind": "audio", "ext": "mp3"}, folder),
        OFFLINE_ID: ({"id": OFFLINE_ID, "folder": "folder-off", "rel": "movie.mkv", "kind": "video", "ext": "mkv"}, offline),
        MISSING_ID: ({"id": MISSING_ID, "folder": "folder-1", "rel": "gone.mkv", "kind": "video", "ext": "mkv"}, folder),
        TRAVERSAL_ID: (
            {"id": TRAVERSAL_ID, "folder": "folder-1", "rel": "../outside.mkv", "kind": "video", "ext": "mkv"},
            folder,
        ),
    }


def write_library(root: Path) -> None:
    (root / "movie.mkv").write_bytes(b"mkv")
    (root / "song.mp3").write_bytes(b"mp3")
    (root / "movie.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nHello\n", encoding="utf-8")
    (root / "movie.en.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nHi\n", encoding="utf-8")
    (root / "movie.vtt").write_text("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n", encoding="utf-8")
    (root / "movie.ass").write_text("[Script Info]\n", encoding="utf-8")
    (root / "movie.ssa").write_text("[Script Info]\n", encoding="utf-8")
    (root / "notes.srt").write_text("1\n00:00:00,000 --> 00:00:01,000\nNo\n", encoding="utf-8")


class HostTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        write_library(self.root)
        self.manager = FakeManager()
        self.player = FakePlayer()
        self.panel_box = []
        self.host = MpvVideoHost(self.manager, player=self.player, panel_factory=self._panel)
        self.host._double_click_seconds = 0.05
        self.folders = FakeFolders(self.root, library_items(self.root))

    def _panel(self) -> FakePanel:
        panel = FakePanel()
        self.panel_box.append(panel)
        return panel

    def attach(self, width: int = 800, height: int = 600, *, invoke_required: bool = False):
        _panel, form, window = make_window(width, height, invoke_required=invoke_required)
        self.host._panel_factory = lambda: self._panel()
        self.host.attach(window)
        panel = self.panel_box[-1]
        return panel, form, window

    def test_loopback_follows_only_audible_live_mpv_processes(self):
        capture = mock.Mock(available=True)
        capture.encode_binary_packet.return_value = b"pcm"
        self.host = MpvVideoHost(self.manager, player=self.player, loopback=capture)
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        self.host.load_computer_file(self.folders, VIDEO_ID, volume=40)
        self.assertIsNone(self.host.audio_pcm_packet())  # no PID yet
        self.player._state["pid"] = 1234
        self.assertEqual(self.host.audio_pcm_packet(0), b"pcm")
        capture.encode_binary_packet.assert_called_once_with(pid=1234, since_seq=0)

        for action, params, resume, restored in (
            ("pause", {}, "play", {}),
            ("mute", {"muted": True}, "mute", {"muted": False}),
            ("volume", {"value": 0}, "volume", {"value": 25}),
        ):
            with self.subTest(action=action):
                capture.reset_mock()
                self.host.control(action, **params)
                capture.request_stop.assert_called_once()
                self.assertIsNone(self.host.audio_pcm_packet())
                capture.encode_binary_packet.assert_not_called()
                self.host.control(resume, **restored)
                self.assertEqual(self.host.audio_pcm_packet(), b"pcm")
        for state in ({"running": False}, {"active": False}, {"playing": False}, {"pid": 0}):
            with mock.patch.dict(self.player._state, state):
                capture.reset_mock()
                self.assertIsNone(self.host.audio_pcm_packet())
                capture.request_stop.assert_called_once()
            self.assertEqual(self.host.audio_pcm_packet(), b"pcm")

        capture.reset_mock()
        self.host.control("stop")
        capture.request_stop.assert_called_once()
        self.assertIsNone(self.host.audio_pcm_packet())
        self.player._state["pid"] = 5678
        self.host.load_computer_file(self.folders, VIDEO_ID, volume=50)
        self.assertEqual(self.host.audio_pcm_packet(), b"pcm")
        capture.encode_binary_packet.assert_called_once_with(pid=5678, since_seq=-1)
        capture.reset_mock()
        self.host.release_player()
        capture.request_stop.assert_called_once()
        self.assertIsNone(self.host.audio_pcm_packet())

    def test_loopback_close_prevents_late_activation_and_shutdown_joins_capture(self):
        capture = mock.Mock(available=True)
        self.player._state.update(running=True, active=True, playing=True, pid=42, volume=20)
        host = MpvVideoHost(self.manager, player=self.player, loopback=capture)
        self.assertIsNotNone(host.audio_pcm_packet())
        host.begin_close_on_ui()
        capture.close_async.assert_called_once()
        self.assertIsNone(host.audio_pcm_packet())
        capture.stop.return_value = False
        self.assertFalse(host.shutdown(timeout=1))
        capture.stop.assert_called_once_with(timeout=1, permanent=True)
        capture.encode_binary_packet.assert_called_once()

    def test_scale_matches_browser_client_ratio_and_clamps(self) -> None:
        for scale in (1, 1.25, 1.5, 1.75, 2.25):
            self.assertEqual(scale_css_rect(4, 8, 100, 40, 1, int(800 * scale), int(600 * scale), 800, 600),
                             tuple(round(n * scale) for n in (4, 8, 100, 40)))
        self.assertEqual(scale_css_rect(10, 20, 100, 40, 2, 800, 600), (20, 40, 200, 80))
        self.assertEqual(scale_css_rect(10, 5, 100, 50, 2, 100, 80), (20, 10, 80, 70))
        self.assertEqual(scale_css_rect(-4, 1.5, 10, 8, 1, None, None), (0, 2, 10, 8))

    def test_headless_window_is_not_embedded_until_the_form_exists(self) -> None:
        form = FakeForm()
        window = SimpleNamespace(native=None, events=SimpleNamespace(shown=EventHook()))
        self.host.attach(window)
        self.assertFalse(self.host.embedded_supported)
        self.assertEqual(self.host.status()["embedded_supported"], False)
        window.native = form
        self.assertEqual(len(window.events.shown.handlers), 1)
        window.events.shown.handlers[0]()
        self.assertTrue(self.host.embedded_supported)
        self.assertFalse(form.Controls.items[0].Visible)
        self.assertEqual(form.Controls.items[0].front, 0)

    def test_ui_thread_marshal_creates_the_panel(self) -> None:
        panel, form, _window = self.attach(invoke_required=True)
        self.assertGreaterEqual(form.ui_calls, 1)
        self.assertIn(panel, form.Controls.items)
        self.assertEqual(panel.Handle, self.host.status() and self.host._wid)
        self.assertIn(self.host._on_mouse_down, panel.MouseDown.handlers)
        self.assertFalse(panel.TabStop)

    def test_bounds_scale_show_and_hide(self) -> None:
        panel, _form, _window = self.attach()
        shown = self.host.set_bounds(10, 20, 100, 40, dpr=2, visible=True)
        self.assertEqual(rect_tuple(panel), (20, 40, 200, 80))
        self.assertTrue(panel.Visible)
        self.assertEqual(panel.front, 1)
        self.assertTrue(shown["visible"])
        hidden = self.host.set_bounds(10, 20, 100, 40, dpr=2, visible=False)
        self.assertFalse(panel.Visible)
        self.assertFalse(hidden["visible"])
        self.assertEqual(panel.front, 1)
        too_small = self.host.set_bounds(0, 0, 1, 40, dpr=1, visible=True)
        self.assertFalse(panel.Visible)
        self.assertFalse(too_small["visible"])
        for args in (
            (0, 0, float("nan"), 10, 1, True),
            (0, 0, 10, float("inf"), 1, True),
            (0, 0, -1, 10, 1, True),
            (0, 0, 10, 10, 0.49, True),
            (0, 0, 10, 10, 4.01, False),
            (0, 0, 10, 10, True, True),
            (0, 0, 10, 10, 1, "yes"),
        ):
            with self.subTest(args=args):
                with self.assertRaises(ApiError) as caught:
                    self.host.set_bounds(*args[:4], dpr=args[4], visible=args[5])
                self.assertEqual(caught.exception.code, "INVALID_BOUNDS")
        edge = self.host.set_bounds(0, 0, 10, 10, dpr=4.0, visible=True)
        self.assertTrue(edge["visible"])
        self.assertEqual(rect_tuple(panel)[2:], (40, 40))

    def test_bounds_clamp_inside_the_client(self) -> None:
        panel, _form, _window = self.attach(100, 80)
        self.host.set_bounds(10, 5, 100, 50, dpr=2, visible=True)
        self.assertEqual(rect_tuple(panel), (20, 10, 80, 70))

    def test_browser_hwnd_takes_priority_and_latest_bounds_win_on_return(self) -> None:
        panel, _form, _window = self.attach(1000, 750)
        self.host.set_bounds(10.2, 42.2, 100, 40, viewport_w=800, viewport_h=600)
        self.assertEqual(rect_tuple(panel), (13, 53, 125, 50))
        self.host.set_browser_visible_on_ui(True)
        self.assertFalse(panel.Visible)
        self.host.set_bounds(20, 60, 100, 40, viewport_w=800, viewport_h=600)
        self.assertFalse(panel.Visible)
        self.host.set_browser_visible_on_ui(False)
        self.assertTrue(panel.Visible)
        self.assertEqual(rect_tuple(panel), (25, 75, 125, 50))
        self.host.set_browser_visible_on_ui(True)
        self.host.set_bounds(0, 0, 0, 0, visible=False)
        self.host.set_browser_visible_on_ui(False)
        self.assertFalse(panel.Visible)

    def test_control_corner_scales_with_panel_and_clears_on_hide(self):
        panel, form, _ = self.attach()
        bounds = dict(left=10.4, top=42.4, width=320.5, height=180.5, viewport_w=800, viewport_h=600,
                      controls_w=64, controls_h=32)
        with mock.patch("worldmedia_mpv_host._set_panel_region") as region:
            for scale, expected in ((1, (10, 42, 321, 181)), (1.25, (13, 53, 401, 226)),
                                    (1.5, (16, 64, 480, 270)), (2, (21, 85, 641, 361))):
                with self.subTest(scale=scale):
                    w, h = int(800 * scale), int(600 * scale)
                    form.ClientSize.Width, form.ClientSize.Height = w, h
                    self.host.control("bounds", **bounds)
                    self.assertEqual(rect_tuple(panel), expected)
                    self.assertEqual(region.call_args.args, (panel, *expected[2:], int(64 * scale), int(32 * scale), 0))
                    self.host.set_bounds(**dict(bounds, left=0, top=0, width=800, height=600, controls_w=32))
                    self.assertEqual(rect_tuple(panel), (0, 0, w, h))
                    self.assertEqual(region.call_args.args, (panel, w, h, int(32 * scale), int(32 * scale), 0))
            self.host.control("bounds", **bounds)
            calls = region.call_count
            self.host.set_bounds(**dict(bounds, left=50.4))
            self.assertEqual(region.call_count, calls)
            self.host.hide_for_minimize()
            self.assertEqual(region.call_args.args, (panel, 0, 0, 0, 0))
            self.host.restore_after_minimize()
            self.assertEqual(region.call_args.args, (panel, 641, 361, 128, 64, 0))
            self.host.set_bounds(0, 0, 800, 600)
            self.assertEqual(region.call_args.args, (panel, 800, 600, 0, 0, 0))
        for bad in ({"controls_w": -1}, {"controls_h": 0}, {"controls_w": float("nan")},
                    {"controls_h": True}, {"controls_w": 321}, {"controls_w": 320.5, "controls_h": 180.5}):
            with self.assertRaises(ApiError):
                self.host.control("bounds", **dict(bounds, **bad))

    def test_rounded_bounds_scale_cache_and_restore(self):
        panel, form, _ = self.attach()
        bounds = dict(left=0, top=0, width=120, height=80, dpr=1.25, controls_w=32, controls_h=24)
        with mock.patch("worldmedia_mpv_host._set_panel_region") as region:
            self.assertEqual(self.host._parse_bounds_mapping(dict(bounds, corner_radius=10))[-1], 10)
            self.host.control("bounds", **bounds, corner_radius=10)
            region.assert_called_once_with(panel, 150, 100, 40, 30, 13)
            self.host.set_bounds(**bounds, corner_radius=10)
            self.assertEqual(region.call_count, 1)
            self.host.set_bounds(**bounds, corner_radius=8)
            self.assertEqual(region.call_count, 2)
            region.assert_called_with(panel, 150, 100, 40, 30, 10)
            self.host.hide_for_minimize()
            self.host.restore_after_minimize()
            self.assertEqual(region.call_count, 4)
            region.assert_called_with(panel, 150, 100, 40, 30, 10)
            form.ClientSize.Width, form.ClientSize.Height = 1200, 900
            self.host.set_bounds(**bounds, corner_radius=8, viewport_w=800, viewport_h=600)
            region.assert_called_with(panel, 180, 120, 48, 36, 12)
            self.host.set_bounds(0, 0, 50, 31, corner_radius=500)
            region.assert_called_with(panel, 50, 31, 0, 0, 15)
            self.host.set_bounds(0, 0, 50, 31)
            region.assert_called_with(panel, 50, 31, 0, 0, 0)

    def test_rounded_path_and_region_cleanup(self):
        from worldmedia_mpv_host import _set_panel_region

        path, region = mock.Mock(), mock.Mock()
        drawing = SimpleNamespace(Rectangle=lambda *args: args, Region=mock.Mock(return_value=region))
        modules = {"System": SimpleNamespace(Object=SimpleNamespace(ReferenceEquals=lambda a, b: a is b)),
                   "System.Drawing": drawing,
                   "System.Drawing.Drawing2D": SimpleNamespace(GraphicsPath=lambda: path)}
        with mock.patch.dict("sys.modules", modules):
            panel = SimpleNamespace(Region=None)
            _set_panel_region(panel, 160, 90, 40, 20, 10)
            self.assertEqual(path.AddArc.call_args_list, [
                mock.call(0, 0, 20, 20, 180, 90), mock.call(140, 0, 20, 20, 270, 90),
                mock.call(140, 70, 20, 20, 0, 90), mock.call(0, 70, 20, 20, 90, 90)])
            path.CloseFigure.assert_called_once_with()
            drawing.Region.assert_called_once_with(path)
            path.Dispose.assert_called_once_with()
            region.Exclude.assert_called_once_with((120, 0, 40, 20))
            self.assertIs(panel.Region, region)
            region.Dispose.assert_not_called()
            _set_panel_region(panel, 160, 90, 0, 0)
            self.assertIsNone(panel.Region)

            class Reject:
                Region = property(lambda self: None)

            with self.assertRaises(AttributeError):
                _set_panel_region(Reject(), 160, 90, 0, 0, 10)
            region.Dispose.assert_called_once_with()
            path.AddArc.side_effect = ValueError("drawing failed")
            with self.assertRaises(ValueError):
                _set_panel_region(panel, 160, 90, 0, 0, 10)
            self.assertEqual(path.Dispose.call_count, 3)

    def test_native_panel_exposes_only_the_button_corner(self):
        try:
            import clr
        except ImportError:
            self.skipTest("requires WinForms")
        from worldmedia_mpv_host import create_video_panel, _set_panel_region
        panel = create_video_panel()
        from System import ArgumentException
        from ctypes import windll, wintypes
        self.addCleanup(panel.Dispose)
        panel.Width, panel.Height = 640, 360
        self.assertTrue(panel.Handle.ToInt64())
        _set_panel_region(panel, 640, 360, 64, 32)
        for x, y in ((0, 0), (575, 0), (639, 32), (639, 359)):
            self.assertTrue(panel.Region.IsVisible(x, y))
        for x, y in ((576, 0), (639, 31)):
            self.assertFalse(panel.Region.IsVisible(x, y))
        _set_panel_region(panel, 640, 360, 64, 32, 12)
        for x, y in ((0, 0), (639, 359), (0, 359), (576, 12)):
            self.assertFalse(panel.Region.IsVisible(x, y))
        for x, y in ((0, 12), (639, 32), (320, 359), (575, 12)):
            self.assertTrue(panel.Region.IsVisible(x, y))
        gdi, user = windll.gdi32, windll.user32
        gdi.CreateRectRgn.restype = wintypes.HANDLE
        gdi.PtInRegion.argtypes = (wintypes.HANDLE, wintypes.INT, wintypes.INT)
        gdi.DeleteObject.argtypes = (wintypes.HANDLE,)
        user.GetWindowRgn.argtypes = (wintypes.HWND, wintypes.HANDLE)
        for dpr in (1, 1.25, 1.5, 2):
            with self.subTest(dpr=dpr):
                width, height, cw, ch, radius = (int(px * dpr + 0.5) for px in (296, 166, 64, 32, 10))
                panel.Width, panel.Height = width, height
                _set_panel_region(panel, width, height, cw, ch, radius)
                handle = gdi.CreateRectRgn(0, 0, 0, 0)
                self.assertTrue(handle)
                try:
                    self.assertGreater(user.GetWindowRgn(panel.Handle.ToInt64(), handle), 0)
                    self.assertTrue(all(gdi.PtInRegion(handle, x, height - 1)
                                        for x in range(radius, width - radius)))
                    self.assertTrue(all(gdi.PtInRegion(handle, width - 1, y)
                                        for y in range(ch, height - radius)))
                    self.assertFalse(gdi.PtInRegion(handle, width - cw, ch - 1))
                    self.assertFalse(gdi.PtInRegion(handle, 0, 0))
                finally:
                    gdi.DeleteObject(handle)
        for width in range(640, 768):
            previous = panel.Region
            _set_panel_region(panel, width, 360, 64, 32, 12)
            with self.assertRaises(ArgumentException):
                previous.IsVisible(0, 0)
        previous = panel.Region
        _set_panel_region(panel, 640, 360, 0, 0)
        self.assertIsNone(panel.Region)
        with self.assertRaises(ArgumentException):
            previous.IsVisible(0, 0)

    def test_small_client_still_keeps_a_one_pixel_panel(self) -> None:
        panel, _form, _window = self.attach(30, 20)
        self.host.set_bounds(40, 0, 20, 10, dpr=2, visible=True)
        rect = rect_tuple(panel)
        self.assertGreaterEqual(rect[2], 1)
        self.assertGreaterEqual(rect[3], 1)

    def test_panel_wheel_forwards_bounded_whole_notches_to_webview(self) -> None:
        panel, form, _window = self.attach()
        self.host.set_bounds(30, 40, 320, 180)
        core = mock.Mock()
        form.webview = SimpleNamespace(IsDisposed=False, CoreWebView2=core)
        self.assertEqual(panel.MouseWheel.handlers, [self.host._on_mouse_wheel])
        wheel = panel.MouseWheel.handlers[0]
        for delta in (0, 120, -240, 60, 60, None, float("inf"), 999999, -999999):
            wheel(panel, SimpleNamespace(Delta=delta))
        form.webview.IsDisposed = True
        wheel(panel, SimpleNamespace(Delta=120))
        self.assertEqual(core.ExecuteScriptAsync.call_args_list, [
            mock.call(f"window.__worldMediaVideoWheel?.({steps})") for steps in (1, -2, 1, 10, -10)
        ])
        self.assertFalse(self.player.commands)
        self.host.shutdown(timeout=1)
        self.assertFalse(panel.MouseWheel.handlers)

    def test_panel_ctrl_wheel_does_not_forward_or_change_partial_notches(self) -> None:
        panel, form, _window = self.attach()
        self.host.set_bounds(30, 40, 320, 180)
        core = mock.Mock()
        form.webview = SimpleNamespace(IsDisposed=False, CoreWebView2=core)
        wheel = panel.MouseWheel.handlers[0]
        keys = SimpleNamespace(Control=0x20000, Shift=0x10000)
        control = SimpleNamespace(ModifierKeys=0)
        forms = SimpleNamespace(Control=control, Keys=keys)
        with mock.patch.dict("sys.modules", {"System.Windows.Forms": forms}):
            wheel(panel, SimpleNamespace(Delta=60))
            control.ModifierKeys = keys.Control
            wheel(panel, SimpleNamespace(Delta=-120))
            control.ModifierKeys |= keys.Shift
            wheel(panel, SimpleNamespace(Delta=60))
            core.ExecuteScriptAsync.assert_not_called()
            control.ModifierKeys = 0
            wheel(panel, SimpleNamespace(Delta=60))
            core.ExecuteScriptAsync.assert_called_once_with("window.__worldMediaVideoWheel?.(1)")
        self.host.shutdown(timeout=1)

    def test_partial_wheel_notches_do_not_cross_dock_or_hidden_boundaries(self) -> None:
        panel, form, _window = self.attach()
        core = mock.Mock()
        form.webview = SimpleNamespace(IsDisposed=False, CoreWebView2=core)
        wheel = panel.MouseWheel.handlers[0]
        self.host.set_bounds(0, 0, 800, 600)
        wheel(panel, SimpleNamespace(Delta=60))
        self.host.set_bounds(30, 40, 300, 200)
        wheel(panel, SimpleNamespace(Delta=60))
        self.host.set_bounds(0, 0, 800, 600)
        wheel(panel, SimpleNamespace(Delta=60))
        self.host.set_bounds(0, 0, 800, 600, visible=False)
        wheel(panel, SimpleNamespace(Delta=120))
        self.host._on_video_wheel(-120)
        self.host.set_bounds(0, 0, 800, 600)
        wheel(panel, SimpleNamespace(Delta=60))
        core.ExecuteScriptAsync.assert_not_called()
        with mock.patch("worldmedia_mpv_host._set_panel_region"):
            self.host.set_bounds(0, 0, 800, 600, controls_w=100, controls_h=32)
        wheel(panel, SimpleNamespace(Delta=60))
        core.ExecuteScriptAsync.assert_called_once_with("window.__worldMediaVideoWheel?.(1)")
        self.host.shutdown(timeout=1)

    def test_partial_wheel_notches_do_not_cross_position_only_moves(self) -> None:
        panel, form, _window = self.attach()
        self.addCleanup(self.host.shutdown, timeout=1)
        core = mock.Mock()
        form.webview = SimpleNamespace(IsDisposed=False, CoreWebView2=core)
        wheel = panel.MouseWheel.handlers[0]
        for left, top in ((30, 40), (60, 40), (60, 80)):
            self.host.set_bounds(left, top, 320, 180)
            self.assertTrue(panel.Visible)
            wheel(panel, SimpleNamespace(Delta=60))
            core.ExecuteScriptAsync.assert_not_called()

        # Another half-notch at the same position still completes one step.
        self.host.set_bounds(60, 80, 320, 180)
        wheel(panel, SimpleNamespace(Delta=60))
        core.ExecuteScriptAsync.assert_called_once_with("window.__worldMediaVideoWheel?.(1)")

    def test_child_wheel_ipc_forwards_scaled_notches_once_on_ui_and_stops_on_dispose(self) -> None:
        self.host = MpvVideoHost(self.manager, panel_factory=self._panel)
        panel, form, _window = self.attach(invoke_required=True)
        self.host.set_bounds(30, 40, 320, 180)
        core = mock.Mock()
        form.webview = SimpleNamespace(IsDisposed=False, CoreWebView2=core)
        player = self.host._player
        player._ipc_ready = True

        def child(key, scale, state="pm-", binding="worldmedia-wheel"):
            args = ["key-binding", binding, state, key, "", scale, ""]
            player._handle_line(json.dumps({"event": "client-message", "args": args}).encode())

        before = form.ui_calls
        child("WHEEL_UP", "1.000000")
        child("WHEEL_DOWN", "0.250000")
        child("WHEEL_DOWN", "0.750000")
        child("WHEEL_UP", "2.000000")
        child("WHEEL_DOWN", "100.000000")
        self.assertGreater(form.ui_calls, before)
        child("WHEEL_LEFT", "1")
        child("Ctrl+WHEEL_UP", "1")
        child("Ctrl+WHEEL_DOWN", "1")
        child("WHEEL_UP", "1", state="um-")
        child("WHEEL_UP", "1", binding="other")
        for invalid in (None, "", "NaN", "inf", "-1", "0", "bad"):
            child("WHEEL_UP", invalid)
        # Simulate a message still queued on the UI thread during shutdown.
        with mock.patch.object(self.host, "_begin_invoke") as invoke:
            child("WHEEL_UP", "1")
            queued = invoke.call_args.args[1]
        self.host.shutdown(timeout=1)
        queued()
        child("WHEEL_UP", "1")
        self.assertFalse(panel.MouseWheel.handlers)
        self.assertEqual(core.ExecuteScriptAsync.call_args_list, [
            mock.call(f"window.__worldMediaVideoWheel?.({steps})") for steps in (1, -1, 2, -10)
        ])

    def test_single_click_toggles_and_double_click_does_not(self) -> None:
        panel, form, _window = self.attach()
        form.webview = SimpleNamespace(IsDisposed=False, Focus=mock.Mock())
        self.player._state["playing"] = True
        panel.MouseDown.handlers[0](panel, SimpleNamespace(Clicks=1))
        panel.MouseDown.handlers[0](panel, SimpleNamespace(Clicks=2))
        time.sleep(0.2)
        status = self.host.status()
        self.assertEqual(form.webview.Focus.call_count, 2)
        self.assertEqual(status["dblclick_seq"], 1)
        self.assertEqual(status["click_seq"], 0)
        self.assertNotIn(("pause",), self.player.commands)

        panel.MouseDown.handlers[0](panel, SimpleNamespace(Clicks=1))
        deadline = time.monotonic() + 1
        while self.host.status()["click_seq"] == 0 and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.host.status()["click_seq"], 1)
        self.assertIn(("pause",), self.player.commands)
        self.assertTrue(self.player.state()["paused"])

        panel.MouseDown.handlers[0](panel, SimpleNamespace(Clicks=1))
        deadline = time.monotonic() + 1
        while self.host.status()["click_seq"] == 1 and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertEqual(self.host.status()["click_seq"], 2)
        self.assertIn(("play",), self.player.commands)

    def test_load_rejects_paths_and_plays_only_an_allowed_video_with_sidecars(self) -> None:
        self.manager.executable = Path("mpv-test.exe")
        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, r"C:\Windows\notepad.exe")
        self.assertEqual(caught.exception.code, "INVALID_COMPUTER_ITEM")
        self.assertEqual(self.folders.library.calls, [])
        self.assertEqual(self.player.loads, [])

        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, UNKNOWN_ID)
        self.assertEqual(caught.exception.code, "COMPUTER_ENTRY_NOT_FOUND")

        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, AUDIO_ID)
        self.assertEqual(caught.exception.code, "MPV_NOT_VIDEO")

        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, OFFLINE_ID)
        self.assertEqual(caught.exception.code, "COMPUTER_FOLDER_OFFLINE")

        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, MISSING_ID)
        self.assertEqual(caught.exception.code, "COMPUTER_FILE_GONE")

        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, TRAVERSAL_ID)
        self.assertEqual(caught.exception.code, "COMPUTER_FILE_GONE")
        self.assertIn("../outside.mkv", self.folders.allowed)
        self.assertEqual(self.player.loads, [])

        self.manager.executable = None
        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, VIDEO_ID)
        self.assertEqual(caught.exception.code, "MPV_NOT_INSTALLED")
        self.assertEqual(self.player.started, [])

        self.manager.executable = Path("mpv-test.exe")
        with self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(self.folders, VIDEO_ID)
        self.assertEqual(caught.exception.code, "MPV_HOST_UNAVAILABLE")
        self.assertEqual(self.player.started, [])

        panel, _form, _window = self.attach()
        status = self.host.load_computer_file(
            self.folders,
            VIDEO_ID,
            start_seconds=12.5,
            paused=True,
            volume=40,
            muted=True,
            bounds={"left": 10, "top": 20, "width": 100, "height": 40, "dpr": 2, "visible": True},
        )
        self.assertEqual(self.player.started, [42])
        loaded, kwargs = self.player.loads[0]
        self.assertTrue(Path(loaded).resolve().is_relative_to(self.root.resolve()))
        self.assertEqual(Path(loaded).name.casefold(), "movie.mkv")
        self.assertEqual(kwargs["start_seconds"], 12.5)
        self.assertTrue(kwargs["paused"])
        self.assertEqual(kwargs["volume"], 40)
        self.assertTrue(kwargs["muted"])
        names = [Path(item).name.casefold() for item in kwargs["external_subtitles"]]
        self.assertEqual(names, ["movie.ass", "movie.en.srt", "movie.srt", "movie.vtt"])
        self.assertTrue(all(Path(item).resolve().is_relative_to(self.root.resolve()) for item in kwargs["external_subtitles"]))
        self.assertEqual(rect_tuple(panel), (20, 40, 200, 80))
        self.assertEqual(status["item_id"], VIDEO_ID)
        self.assertTrue(status["embedded_supported"])
        self.assertTrue(status["visible"])

    def test_stop_interrupts_load_before_operation_lock_and_prevents_showing_panel(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        started = threading.Event()
        cancelled = threading.Event()
        server = SimpleNamespace(MPV_HOST=self.host, COMPUTER_FOLDERS=self.folders)
        handler = SimpleNamespace(_send_api_success=lambda data: data)

        def load(path, **kwargs):
            started.set()
            self.assertTrue(cancelled.wait(2))
            self.assertNotEqual(kwargs["load_gen"], self.player.load_gen)

        def cancel():
            self.player.load_gen += 1
            cancelled.set()

        body = {"item_id": VIDEO_ID, "bounds": {
            "left": 10, "top": 20, "width": 100, "height": 40, "dpr": 2, "visible": True,
        }}
        with mock.patch.object(self.player, "load", load), mock.patch.object(self.player, "cancel_load", cancel), \
                mock.patch.object(self.host, "_apply_bounds_on_ui") as apply_bounds, ThreadPoolExecutor(1) as pool:
            loading = pool.submit(worldmedia_routes_mpv.handle_post, handler, server, "/api/v1/mpv/player/load", body)
            self.assertTrue(started.wait(2))
            worldmedia_routes_mpv.handle_post(handler, server, "/api/v1/mpv/player/control", {"action": " STOP "})
            self.assertTrue(loading.result(timeout=1)["cancelled"])
            apply_bounds.assert_not_called()
        self.assertIsNone(self.host.status()["item_id"])
        self.assertFalse(self.host.status()["visible"])
        self.assertEqual(self.player.commands, [("stop",)])

    def test_newer_load_overtakes_stop_waiting_for_operation_lock(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        server = SimpleNamespace(MPV_HOST=self.host, COMPUTER_FOLDERS=self.folders)
        cancelled = threading.Event()
        cancel = self.player.cancel_load

        def interrupt():
            cancel()
            cancelled.set()

        with mock.patch.object(self.player, "cancel_load", interrupt), ThreadPoolExecutor(1) as pool:
            with self.host.operation_lock:
                stopping = pool.submit(worldmedia_routes_mpv._control, server, {"action": "stop"},
                                       client_id="1000-aaa", seq=2)
                self.assertTrue(cancelled.wait(2))
                self.host.load_computer_file(self.folders, VIDEO_ID, client_id="1000-aaa", seq=3)
            self.assertTrue(stopping.result(timeout=2)["playing"])
        self.assertEqual(self.player.commands, [])
        self.assertEqual(self.host.status()["item_id"], VIDEO_ID)

    def test_invalid_newer_load_does_not_invalidate_waiting_stop(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        client = "1000-aaa"
        self.assertTrue(self.host.load_computer_file(self.folders, VIDEO_ID, client_id=client, seq=1)["playing"])
        server = SimpleNamespace(MPV_HOST=self.host, COMPUTER_FOLDERS=self.folders)
        cancelled = threading.Event()
        cancel = self.player.cancel_load

        def interrupt():
            cancel()
            cancelled.set()

        with mock.patch.object(self.player, "cancel_load", interrupt), ThreadPoolExecutor(1) as pool:
            with self.host.operation_lock:
                stopping = pool.submit(worldmedia_routes_mpv._control, server, {"action": "stop"},
                                       client_id=client, seq=2)
                self.assertTrue(cancelled.wait(2))
                with self.assertRaises(ApiError) as caught:
                    self.host.load_computer_file(self.folders, VIDEO_ID, client_id=client, seq=3, start_seconds=-1)
                self.assertEqual((caught.exception.status, caught.exception.code), (400, "INVALID_ARGUMENT"))
            self.assertFalse(stopping.result(timeout=2)["playing"])
        self.assertEqual(self.player.commands, [("stop",)])
        self.assertIsNone(self.host.status()["item_id"])

    def test_newer_stop_after_validation_cancels_load_while_previous_video_plays(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        self.assertTrue(self.host.load_computer_file(self.folders, VIDEO_ID, seq=1)["playing"])
        with mock.patch.object(self.host, "ensure_panel", side_effect=lambda: self.host.cancel_load(seq=3)):
            result = self.host.load_computer_file(self.folders, VIDEO_ID, seq=2)
        cancelled = {"active": False, "playing": False, "cancelled": True}
        self.assertEqual(result, cancelled)
        self.assertEqual(self.host.load_computer_file(self.folders, VIDEO_ID, seq=2), cancelled)
        self.assertEqual(len(self.player.loads), 1)

    def test_sequenced_stop_during_startup_prevents_player_load(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()
        with mock.patch.object(self.player, "ensure_started", side_effect=lambda **kw: self.host.cancel_load(seq=2)):
            result = self.host.load_computer_file(self.folders, VIDEO_ID, seq=1)
        self.assertTrue(result["cancelled"])
        self.assertEqual(self.player.loads, [])
        self.assertIsNone(self.host.status()["item_id"])
        self.assertFalse(self.host.status()["visible"])

    def test_load_accepts_computerfolders_extended_disk_paths(self):
        from worldmedia_computer_probe import absolute_disk_path
        allowed = self.folders.allowed_path
        with mock.patch.object(self.folders, "allowed_path",
                               side_effect=lambda folder, rel: absolute_disk_path(allowed(folder, rel))):
            _, media, subs = self.host._resolve_video(self.folders, VIDEO_ID)
        self.assertEqual(media.name, "movie.mkv")
        self.assertTrue(subs)

    def test_subtitles_stay_in_the_video_root_when_two_folders_are_allowed(self):
        with tempfile.TemporaryDirectory() as other:
            outside = Path(other) / "movie.en.srt"
            outside.write_text("other folder", encoding="ascii")
            original = self.folders.allowed_path
            def allowed(folder, rel):
                return str(outside) if rel == "movie.en.srt" else original(folder, rel)
            with mock.patch.object(self.folders, "allowed_path", side_effect=allowed):
                _, _, sidecars = self.host._resolve_video(self.folders, VIDEO_ID)
            self.assertNotIn(str(outside), sidecars)
            self.assertTrue(any(Path(path).name == "movie.srt" for path in sidecars))

    def test_control_actions_and_invalid_numbers(self) -> None:
        self.attach()
        self.host.control("play")
        self.host.control("pause")
        self.host.control("toggle_pause")
        self.player._state["playing"] = True
        self.player._state["paused"] = False
        self.host.control("toggle_pause")
        self.host.control("seek", seconds=3)
        self.host.control("volume", value=80)
        self.host.control("mute", muted=True)
        self.host.control("speed", speed=1.5)
        self.host.control("audio_track", id=2)
        self.host.control("sub_track", id=False)
        self.host.control("sub_track", id="no")
        self.host.control("stop")
        self.assertEqual(
            self.player.commands,
            [
                ("play",),
                ("pause",),
                ("play",),
                ("pause",),
                ("seek", 3),
                ("volume", 80),
                ("mute", True),
                ("speed", 1.5),
                ("audio", 2),
                ("sub", False),
                ("sub", "no"),
                ("stop",),
            ],
        )
        self.assertFalse(self.panel_box[-1].Visible)
        for action, params, code in (
            ("seek", {"seconds": -0.1}, "INVALID_ARGUMENT"),
            ("seek", {"seconds": float("nan")}, "INVALID_ARGUMENT"),
            ("volume", {"value": 101}, "INVALID_ARGUMENT"),
            ("volume", {"value": True}, "INVALID_ARGUMENT"),
            ("mute", {"muted": "yes"}, "INVALID_ARGUMENT"),
            ("speed", {"speed": 0.24}, "INVALID_ARGUMENT"),
            ("speed", {"speed": 4.01}, "INVALID_ARGUMENT"),
            ("audio_track", {"id": 0}, "INVALID_ARGUMENT"),
            ("audio_track", {"id": True}, "INVALID_ARGUMENT"),
            ("sub_track", {"id": True}, "INVALID_ARGUMENT"),
            ("bounds", {"left": 0, "top": 0, "width": float("nan"), "height": 10}, "INVALID_BOUNDS"),
            ("nope", {}, "INVALID_MPV_ACTION"),
            ("play", {"path": r"C:\secret.mkv"}, "UNEXPECTED_FIELDS"),
        ):
            with self.subTest(action=action, params=params):
                with self.assertRaises(ApiError) as caught:
                    self.host.control(action, **params)
                self.assertEqual(caught.exception.code, code)

    def test_minimize_hides_and_restore_shows_the_same_rect(self) -> None:
        panel, _form, _window = self.attach()
        self.host.set_bounds(10, 20, 100, 40, dpr=2, visible=True)
        self.host.hide_for_minimize()
        self.assertFalse(panel.Visible)
        self.assertFalse(self.host.status()["visible"])
        self.host.restore_after_minimize()
        self.assertTrue(panel.Visible)
        self.assertEqual(rect_tuple(panel), (20, 40, 200, 80))

    def test_form_restore_repaints_once_per_minimize_cycle(self):
        panel, form, _ = self.attach()
        self.host.set_bounds(10, 20, 320, 180, viewport_w=800, viewport_h=600)
        for state in ("Maximized", "Normal"):
            with self.subTest(state=state):
                form.resize("Minimized")
                form.resize("Minimized")
                self.assertFalse(panel.Visible)
                panel.Invalidate.reset_mock()
                panel.Update.reset_mock()
                front = panel.front
                form.resize(state)
                form.resize(state)
                self.assertTrue(panel.Visible)
                self.assertEqual(rect_tuple(panel), (10, 20, 320, 180))
                self.assertEqual(panel.front, front + 1)
                panel.Invalidate.assert_called_once_with(True)
                panel.Update.assert_called_once_with()
        self.assertFalse(self.player.commands)
        self.host.shutdown()
        self.assertFalse(form.Resize.handlers)
        self.assertFalse(form.FormClosing.handlers)

    def test_restore_honors_an_explicit_hide_while_minimized(self):
        panel, form, _ = self.attach()
        self.host.set_bounds(10, 20, 320, 180)
        form.resize("Minimized")
        self.host.set_bounds(0, 0, 0, 0, visible=False)
        form.resize("Normal")
        self.assertFalse(panel.Visible)
        self.host.set_bounds(10, 20, 320, 180)
        self.assertTrue(panel.Visible)

    def test_restore_respects_browser_and_stop_while_minimized(self):
        panel, form, _ = self.attach()
        self.host.set_bounds(10, 20, 320, 180)
        form.resize("Minimized")
        self.host.set_browser_visible_on_ui(True)
        self.host.set_bounds(30, 40, 200, 100)
        form.resize("Maximized")
        self.assertFalse(panel.Visible)
        panel.Update.side_effect = RuntimeError("repaint unavailable")
        self.host.set_browser_visible_on_ui(False)
        self.assertTrue(panel.Visible)
        self.assertEqual(rect_tuple(panel), (30, 40, 200, 100))
        form.resize("Minimized")
        self.host.control("stop")
        self.host.set_bounds(10, 20, 320, 180)
        form.resize("Normal")
        self.assertFalse(panel.Visible)
        self.host.set_bounds(10, 20, 320, 180)
        self.assertFalse(panel.Visible)
        self.manager.executable = Path("mpv-test.exe")
        self.host.load_computer_file(self.folders, VIDEO_ID)
        self.host.set_bounds(10, 20, 320, 180)
        self.assertTrue(panel.Visible)

    def test_release_quits_mpv_without_destroying_the_panel(self) -> None:
        panel, _form, _window = self.attach()
        self.manager.executable = Path("mpv-test.exe")
        self.host.load_computer_file(self.folders, VIDEO_ID)
        self.host.set_bounds(0, 0, 20, 20, dpr=1, visible=True)
        self.host.release_player()
        self.assertEqual(self.player.shutdown_calls, 1)
        self.assertFalse(panel.Visible)
        self.assertFalse(panel.IsDisposed)
        self.assertIsNone(self.host.status()["item_id"])
        self.assertTrue(self.host.embedded_supported)

    def test_restore_cannot_overtake_stop_waiting_on_the_ui_thread(self):
        panel, form, _ = self.attach()
        self.host.set_bounds(10, 20, 320, 180)
        form.resize("Minimized")
        scheduled = Queue()
        form.InvokeRequired = True
        with ThreadPoolExecutor(max_workers=1) as worker, mock.patch.object(form, "BeginInvoke", scheduled.put):
            stopped = worker.submit(self.host.control, "stop")
            hide = scheduled.get(timeout=2)
            try:
                form.InvokeRequired = False
                form.resize("Normal")
                self.assertFalse(panel.Visible)
            finally:
                getattr(hide, "Invoke", hide)()
            self.assertFalse(stopped.result(timeout=2)["visible"])

    def test_shutdown_disposes_the_panel_and_is_repeatable(self) -> None:
        panel, form, _window = self.attach()
        self.assertTrue(self.host.shutdown(timeout=1))
        self.assertEqual(self.player.shutdown_calls, 1)
        self.assertTrue(panel.IsDisposed)
        self.assertNotIn(panel, form.Controls.items)
        self.assertFalse(panel.MouseDown.handlers)
        self.assertFalse(panel.MouseWheel.handlers)
        self.assertFalse(form.Resize.handlers)
        self.assertFalse(form.FormClosing.handlers)
        self.assertFalse(form.Disposed.handlers)
        self.assertFalse(_window.events.shown.handlers)
        self.assertFalse(self.host.embedded_supported)
        self.assertTrue(self.host.shutdown(timeout=1))
        self.assertEqual(self.player.shutdown_calls, 2)

    def test_begin_close_disposes_on_the_ui_thread_and_stops_mpv(self) -> None:
        panel, form, _window = self.attach()
        form.InvokeRequired = True
        self.host.begin_close_on_ui()
        self.assertTrue(panel.IsDisposed)
        self.assertGreaterEqual(form.ui_calls, 1)
        self.assertFalse(self.host.embedded_supported)
        deadline = time.monotonic() + 1
        while self.player.shutdown_calls == 0 and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertGreaterEqual(self.player.shutdown_calls, 1)

    def test_form_closing_unhooks_resize_and_ignores_a_late_callback(self):
        panel, form, _ = self.attach()
        self.host.set_bounds(10, 20, 320, 180)
        form.resize("Minimized")
        resize, = form.Resize.handlers
        close, = form.FormClosing.handlers
        close(form, SimpleNamespace(Cancel=True))
        self.assertFalse(panel.IsDisposed)
        close(form, SimpleNamespace(Cancel=False))
        self.assertFalse(form.Resize.handlers)
        self.assertFalse(form.FormClosing.handlers)
        self.assertFalse(form.Disposed.handlers)
        form.WindowState = "Normal"
        resize(form, None)
        self.assertTrue(panel.IsDisposed)
        self.assertFalse(panel.Visible)

    def test_direct_form_disposal_detaches_hooks(self):
        panel, form, _ = self.attach()
        disposed, = form.Disposed.handlers
        panel.Dispose()
        form.IsDisposed = True
        disposed(form, None)
        self.assertFalse(form.Resize.handlers)
        self.assertFalse(form.FormClosing.handlers)
        self.assertFalse(form.Disposed.handlers)
        self.assertFalse(self.host.embedded_supported)


class RouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = worldmedia_server.ThreadingServer(("127.0.0.1", 0), worldmedia_server.WorldMediaHandler)
        cls.port = cls.server.server_port
        cls.origin = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self) -> None:
        with worldmedia_server._rate_lock:
            worldmedia_server._rate_log.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        write_library(self.root)
        self.manager = FakeManager()
        self.player = FakePlayer()
        self.panel_box = []
        self.host = MpvVideoHost(self.manager, player=self.player, panel_factory=self._panel)
        self.host._double_click_seconds = 0.05
        self.folders = FakeFolders(self.root, library_items(self.root))
        for name, value in (
            ("MPV_MANAGER", self.manager),
            ("MPV_HOST", self.host),
            ("COMPUTER_FOLDERS", self.folders),
        ):
            patch = mock.patch.object(worldmedia_server, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        response, payload = self.request("GET", "/api/v1/session")
        self.assertEqual(response.status, 200)
        self.token = payload["data"]["token"]

    def _panel(self) -> FakePanel:
        panel = FakePanel()
        self.panel_box.append(panel)
        return panel

    def attach(self) -> FakePanel:
        _panel, _form, window = make_window()
        self.host.attach(window)
        return self.panel_box[-1]

    def request(self, method, path, *, headers=None, body=None, declared_length=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        connection.putrequest(method, path, skip_host=True, skip_accept_encoding=True)
        request_headers = {"Host": f"127.0.0.1:{self.port}", **(headers or {})}
        for name, value in request_headers.items():
            connection.putheader(name, value)
        if declared_length is not None:
            connection.putheader("Content-Length", str(declared_length))
        elif body is not None:
            connection.putheader("Content-Length", str(len(body)))
        connection.endheaders(body)
        response = connection.getresponse()
        raw = response.read()
        payload = json.loads(raw) if response.getheader("Content-Type", "").startswith("application/json") else raw
        connection.close()
        return response, payload

    def mutation_headers(self, **overrides) -> dict:
        headers = {
            "Origin": self.origin,
            "X-WorldMedia-Token": self.token,
            "Content-Type": "application/json",
        }
        headers.update(overrides)
        return headers

    def assert_api_error(self, response, payload, status: int, code: str) -> None:
        self.assertEqual(response.status, status)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["error"]["code"], code)

    def test_post_routes_reject_missing_wrong_and_foreign_credentials(self) -> None:
        routes = (
            "/api/v1/mpv/install",
            "/api/v1/mpv/install/cancel",
            "/api/v1/mpv/uninstall",
            "/api/v1/mpv/player/load",
            "/api/v1/mpv/player/control",
        )
        for path in routes:
            for headers in (
                {"Content-Type": "application/json"},
                {"Origin": self.origin, "Content-Type": "application/json"},
                {"Origin": self.origin, "X-WorldMedia-Token": "wrong", "Content-Type": "application/json"},
                self.mutation_headers(Origin="https://evil.example"),
            ):
                with self.subTest(path=path, origin=headers.get("Origin"), token=headers.get("X-WorldMedia-Token")):
                    # Declare a body without sending it. Authentication must
                    # reject the headers before waiting for JSON, and the closed
                    # socket has no unread bytes for Windows to reset.
                    response, payload = self.request("POST", path, headers=headers, declared_length=2)
                    self.assertEqual(response.status, 403)
                    self.assertFalse(payload["ok"])
        self.assertEqual(self.manager.calls, [])
        self.assertEqual(self.player.commands, [])
        self.assertEqual(self.player.loads, [])
        self.assertEqual(self.folders.library.calls, [])

    def test_mpv_pcm_requires_auth_and_returns_uncached_binary_packets(self):
        path = "/api/v1/mpv/audio-pcm"
        headers = {"X-WorldMedia-Token": self.token}
        capture = mock.Mock(available=True)
        packet = b"\x01\x00\xff\x00"
        capture.encode_binary_packet.side_effect = [packet, None]
        self.player._state.update(running=True, active=True, playing=True, pid=42, volume=50)
        host = MpvVideoHost(self.manager, player=self.player, loopback=capture)
        self.enterContext(mock.patch.object(worldmedia_server, "MPV_HOST", host))
        response, payload = self.request("GET", "/api/v1/mpv/player/status", headers=headers)
        self.assertIs(payload["data"]["loopback_available"], True)
        capture.available = False
        self.assertIs(host.status()["loopback_available"], False)
        self.assertIsNone(host.audio_pcm_packet())
        capture.available = True
        self.enterContext(mock.patch.object(worldmedia_server, "rate_limit", return_value=False))
        for invalid in ({}, {"X-WorldMedia-Token": "wrong"}, {**headers, "Origin": "https://other.test"}):
            response, _ = self.request("GET", path, headers=invalid)
            self.assertEqual(response.status, 403)
        for invalid in ("-1", "1.5", "xyz", "%EF%BC%91"):
            response, payload = self.request("GET", path + "?since=" + invalid, headers=headers)
            self.assert_api_error(response, payload, 400, "INVALID_QUERY")
        response, payload = self.request("POST", path, headers=self.mutation_headers(), body=b"{}")
        self.assert_api_error(response, payload, 405, "METHOD_NOT_ALLOWED")
        capture.encode_binary_packet.assert_not_called()
        for since, status, expected in ((0, 200, packet), (1, 204, b"")):
            response, raw = self.request("GET", f"{path}?since={since}", headers=headers)
            self.assertEqual(response.status, status)
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertEqual(raw, expected)
            if status == 200:
                self.assertEqual(response.getheader("Content-Type"), "application/octet-stream")
                self.assertEqual(response.getheader("Content-Length"), str(len(packet)))
            capture.encode_binary_packet.assert_called_with(pid=42, since_seq=since)

    def test_status_reports_tool_state_and_embedded_support(self) -> None:
        for path in ("/api/v1/mpv/status", "/api/v1/mpv/player/status"):
            for headers in ({"X-WorldMedia-Token": self.token, "Origin": "https://other.test"},
                            {"X-WorldMedia-Token": self.token, "Host": "other.test"}):
                response, payload = self.request("GET", path, headers=headers)
                self.assertEqual(response.status, 403)
        response, payload = self.request("GET", "/api/v1/mpv/status")
        self.assert_api_error(response, payload, 403, "INVALID_TOKEN")
        self.assertEqual(self.manager.calls, [])
        response, payload = self.request(
            "GET", "/api/v1/mpv/status?refresh=1", headers={"X-WorldMedia-Token": self.token},
        )
        self.assert_api_error(response, payload, 400, "QUERY_NOT_ALLOWED")
        self.manager._status = {**self.manager._status, "state": "ready", "version": "0.40.0-test", "managed": True}
        response, payload = self.request("GET", "/api/v1/mpv/status", headers={"X-WorldMedia-Token": self.token})
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["data"]["state"], "ready")
        self.assertEqual(payload["data"]["version"], "0.40.0-test")
        self.assertIs(payload["data"]["embedded_supported"], False)
        self.attach()
        response, payload = self.request("GET", "/api/v1/mpv/status", headers={"X-WorldMedia-Token": self.token})
        self.assertIs(payload["data"]["embedded_supported"], True)
        response, payload = self.request("GET", "/api/v1/mpv/player/status", headers={"X-WorldMedia-Token": self.token})
        self.assertEqual(response.status, 200)
        self.assertIs(payload["data"]["embedded_supported"], True)
        self.assertIn("dblclick_seq", payload["data"])
        self.assertIn("click_seq", payload["data"])
        response, payload = self.request("POST", "/api/v1/mpv/status", headers=self.mutation_headers(), body=b"{}")
        self.assert_api_error(response, payload, 405, "METHOD_NOT_ALLOWED")
        response, payload = self.request("GET", "/api/v1/mpv/install", headers={"X-WorldMedia-Token": self.token})
        self.assert_api_error(response, payload, 405, "METHOD_NOT_ALLOWED")

    def test_ready_install_and_cancel_return_existing_mpv(self):
        manager = MpvManager()
        ready = MpvStatus(state="ready", source="portable", managed=True, mpv_path="mpv.exe")

        def download(*args, cancel, **kwargs):
            cancel.wait(3)
            raise InstallCancelled("Cancelled")

        with mock.patch.object(worldmedia_server, "MPV_MANAGER", manager), \
                mock.patch("worldmedia_mpv.discover_mpv", return_value=(ready, None)), \
                mock.patch("worldmedia_mpv.install_managed", side_effect=download) as install:
            response, payload = self.request(
                "POST", "/api/v1/mpv/install", headers=self.mutation_headers(), body=b"{}",
            )
            self.assertEqual(response.status, 200)
            self.assertEqual(payload["data"], ready.as_data())
            install.assert_not_called()
            manager.start_install(force=True)
            response, payload = self.request(
                "POST", "/api/v1/mpv/install/cancel", headers=self.mutation_headers(), body=b"{}",
            )
            self.assertEqual(response.status, 200)
            self.assertEqual(payload["data"], ready.as_data())
            self.assertEqual(manager.mpv_executable(), Path("mpv.exe"))

    def test_install_cancel_and_uninstall_stop_playback_first(self) -> None:
        panel = self.attach()
        self.manager.executable = Path("mpv-test.exe")
        self.host.load_computer_file(self.folders, VIDEO_ID)
        self.host.set_bounds(0, 0, 30, 20, dpr=1, visible=True)
        self.assertTrue(panel.Visible)
        response, payload = self.request(
            "POST", "/api/v1/mpv/install", headers=self.mutation_headers(),
            body=b'{"destination":"user"}',
        )
        self.assertEqual(response.status, 202)
        self.assertEqual(payload["data"]["state"], "installing")
        self.assertEqual(payload["data"]["source"], "user")
        response, payload = self.request(
            "POST", "/api/v1/mpv/install", headers=self.mutation_headers(), body=b"{}",
        )
        self.assertEqual(response.status, 202)
        self.assertIn(("install", "portable"), self.manager.calls)
        response, payload = self.request(
            "POST", "/api/v1/mpv/install/cancel", headers=self.mutation_headers(), body=b"{}",
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["data"]["state"], "cancelled")
        for body, code in (
            (b'{"destination":"LocalAppData"}', "INVALID_DESTINATION"),
            (b'{"destination":"portable","url":"https://evil.test/mpv.7z"}', "UNEXPECTED_FIELDS"),
            (b'{"confirmed":true}', "UNEXPECTED_FIELDS"),
        ):
            response, payload = self.request("POST", "/api/v1/mpv/install", headers=self.mutation_headers(), body=body)
            self.assert_api_error(response, payload, 400, code)
        self.manager.cancel_install = mock.Mock(side_effect=MpvError("already active", code="INSTALL_ACTIVE"))
        response, payload = self.request(
            "POST", "/api/v1/mpv/install/cancel", headers=self.mutation_headers(), body=b"{}",
        )
        self.assert_api_error(response, payload, 409, "INSTALL_ACTIVE")
        response, payload = self.request(
            "POST", "/api/v1/mpv/install/cancel", headers=self.mutation_headers(), body=b'{"extra":1}',
        )
        self.assert_api_error(response, payload, 400, "UNEXPECTED_FIELDS")

        before = self.player.shutdown_calls
        response, payload = self.request(
            "POST", "/api/v1/mpv/uninstall", headers=self.mutation_headers(),
            body=b'{"destination":"portable"}',
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["data"]["state"], "missing")
        self.assertGreater(self.player.shutdown_calls, before)
        self.assertFalse(panel.Visible)
        self.assertIn(("uninstall", "portable"), self.manager.calls)
        self.assertFalse(panel.IsDisposed)

        self.manager.uninstall = mock.Mock(side_effect=MpvError("not managed", code="NOT_MANAGED"))
        response, payload = self.request("POST", "/api/v1/mpv/uninstall", headers=self.mutation_headers(), body=b"{}")
        self.assert_api_error(response, payload, 409, "NOT_MANAGED")
        self.manager.uninstall.assert_called_once_with(None, before_remove=self.host.release_player)

    def test_load_security_and_success_over_http(self) -> None:
        self.manager.executable = Path("mpv-test.exe")
        headers = self.mutation_headers()
        cases = (
            (b'{"path":"C:\\\\secret.mkv"}', 400, "INVALID_MPV_LOAD"),
            (json.dumps({"item_id": VIDEO_ID, "path": r"C:\secret.mkv"}).encode(), 400, "INVALID_MPV_LOAD"),
            (json.dumps({"item_id": r"C:\Windows\notepad.exe"}).encode(), 400, "INVALID_COMPUTER_ITEM"),
            (json.dumps({"item_id": "file:///C:/secret.mkv"}).encode(), 400, "INVALID_COMPUTER_ITEM"),
            (json.dumps({"item_id": UNKNOWN_ID}).encode(), 404, "COMPUTER_ENTRY_NOT_FOUND"),
            (json.dumps({"item_id": AUDIO_ID}).encode(), 400, "MPV_NOT_VIDEO"),
            (json.dumps({"item_id": OFFLINE_ID}).encode(), 409, "COMPUTER_FOLDER_OFFLINE"),
            (json.dumps({"item_id": MISSING_ID}).encode(), 404, "COMPUTER_FILE_GONE"),
            (json.dumps({"item_id": TRAVERSAL_ID}).encode(), 404, "COMPUTER_FILE_GONE"),
            (json.dumps({"item_id": VIDEO_ID, "start": -1}).encode(), 400, "INVALID_ARGUMENT"),
            (json.dumps({"item_id": VIDEO_ID, "flip_h": 1}).encode(), 400, "INVALID_ARGUMENT"),
            (json.dumps({"item_id": VIDEO_ID, "flip_h": None}).encode(), 400, "INVALID_ARGUMENT"),
            (json.dumps({"item_id": VIDEO_ID, "bounds": {"left": 0, "top": 0, "width": -5, "height": 10}}).encode(), 400, "INVALID_BOUNDS"),
            (json.dumps({"item_id": VIDEO_ID, "bounds": {"left": 0, "top": 0, "width": 100, "height": 40,
                                                         "controls_w": "64", "controls_h": 32}}).encode(), 400, "INVALID_BOUNDS"),
            (json.dumps({"item_id": VIDEO_ID, "bounds": {"left": 0, "top": 0, "width": 100, "height": 40,
                                                         "cutout": {}}}).encode(), 400, "INVALID_BOUNDS"),
            (json.dumps({"item_id": VIDEO_ID, "bounds": {"left": 0, "top": 0, "width": 100, "height": 40,
                                                         "corner_radius": -1}}).encode(), 400, "INVALID_BOUNDS"),
        )
        for body, status, code in cases:
            with self.subTest(body=body, code=code):
                response, payload = self.request("POST", "/api/v1/mpv/player/load", headers=headers, body=body)
                self.assert_api_error(response, payload, status, code)
        self.assertEqual(self.player.loads, [])
        self.assertNotIn(r"C:\Windows\notepad.exe", self.folders.library.calls)

        self.manager.executable = None
        response, payload = self.request(
            "POST", "/api/v1/mpv/player/load", headers=headers,
            body=json.dumps({"item_id": VIDEO_ID}).encode(),
        )
        self.assert_api_error(response, payload, 409, "MPV_NOT_INSTALLED")

        self.manager.executable = Path("mpv-test.exe")
        response, payload = self.request(
            "POST", "/api/v1/mpv/player/load", headers=headers,
            body=json.dumps({"item_id": VIDEO_ID}).encode(),
        )
        self.assert_api_error(response, payload, 409, "MPV_HOST_UNAVAILABLE")
        self.assertEqual(self.player.started, [])

        panel = self.attach()
        response, payload = self.request(
            "POST", "/api/v1/mpv/player/load", headers=headers,
            body=json.dumps({
                "item_id": VIDEO_ID,
                "start": 8,
                "paused": False,
                "volume": 25,
                "picture": {"brightness": 125, "fit": "zoom-110"},
                "flip_h": True,
                "muted": False,
                "bounds": {"left": 10, "top": 20, "width": 100, "height": 40, "dpr": 2, "visible": True},
            }).encode(),
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(payload["data"]["item_id"], VIDEO_ID)
        self.assertTrue(payload["data"]["visible"])
        loaded, kwargs = self.player.loads[-1]
        self.assertEqual(Path(loaded).name.casefold(), "movie.mkv")
        self.assertTrue(str(self.root.resolve()) in str(Path(loaded).resolve()))
        names = [Path(item).name.casefold() for item in kwargs["external_subtitles"]]
        self.assertEqual(names, ["movie.ass", "movie.en.srt", "movie.srt", "movie.vtt"])
        self.assertNotIn("movie.ssa", names)
        self.assertNotIn("notes.srt", names)
        self.assertEqual(kwargs["start_seconds"], 8)
        self.assertEqual(kwargs["volume"], 25)
        self.assertEqual(kwargs["picture"], {"brightness": 125, "fit": "zoom-110"})
        self.assertIs(kwargs["flip_h"], True)
        self.assertEqual(self.player.started[-1], 42)
        self.assertEqual(rect_tuple(panel), (20, 40, 200, 80))

    def test_invalid_picture_preserves_the_active_native_video(self) -> None:
        self.manager.executable = Path("mpv-test.exe")
        panel = self.attach()
        headers = self.mutation_headers()
        path = "/api/v1/mpv/player"
        bounds = dict(left=10, top=20, width=100, height=40, dpr=1, visible=True)
        response, payload = self.request(
            "POST", path + "/load", headers=headers,
            body=json.dumps(dict(item_id=VIDEO_ID, bounds=bounds)).encode(),
        )
        self.assertEqual(response.status, 200, payload)
        for picture in (None, [], {"fit": []}, {"fit": "stretch"}, {"hue": 181},
                        {"brightness": float("nan")}, {"contrast": float("inf")},
                        {"saturation": -1}, {"hue": "-10"}, {"brightness": True},
                        {"video-zoom": 1}, {"brightness": 10**100}):
            for action, body in (("load", dict(item_id=VIDEO_ID, picture=picture)),
                                 ("control", dict(action="picture", picture=picture))):
                with self.subTest(action=action, picture=picture):
                    response, payload = self.request(
                        "POST", path + "/" + action, headers=headers, body=json.dumps(body).encode(),
                    )
                    self.assertEqual(response.status, 400, payload)
        self.assertEqual(len(self.player.loads), 1)
        self.assertEqual(len(self.player.started), 1)
        self.assertFalse(any(cmd[0] == "picture" for cmd in self.player.commands))
        self.assertTrue(panel.Visible)

    def test_seek_route_dispatches_one_exact_ipc_command_without_reloading(self) -> None:
        self.attach()
        player = MpvPlayer()
        with mock.patch.object(player, "send_command") as send, mock.patch.object(self.player, "seek", player.seek):
            response, payload = self.request(
                "POST", "/api/v1/mpv/player/control", headers=self.mutation_headers(),
                body=b'{"action":"seek","seconds":72.375}',
            )
            self.assertEqual(response.status, 200, payload)
            for _ in range(2):
                response, payload = self.request(
                    "GET", "/api/v1/mpv/player/status", headers={"X-WorldMedia-Token": self.token},
                )
                self.assertEqual(response.status, 200, payload)
            send.assert_called_once_with(["seek", 72.375, "absolute", "exact"])
            self.assertEqual(self.player.loads, [])
            self.assertEqual(self.player.commands, [])

    def test_control_route_covers_every_action_and_rejects_bad_values(self) -> None:
        self.attach()
        headers = self.mutation_headers()
        actions = (
            ({"action": "play"}, ("play",)),
            ({"action": "pause"}, ("pause",)),
            ({"action": "toggle_pause"}, ("play",)),
            ({"action": "seek", "seconds": 4.5}, ("seek", 4.5)),
            ({"action": "flip_h", "flipped": True}, ("flip_h", True)),
            ({"action": "flip_h", "flipped": False}, ("flip_h", False)),
            ({"action": "picture", "picture": {"hue": -90}}, ("picture", {"hue": -90})),
            ({"action": "volume", "value": 0}, ("volume", 0)),
            ({"action": "volume", "value": 100}, ("volume", 100)),
            ({"action": "mute", "muted": True}, ("mute", True)),
            ({"action": "speed", "speed": 0.25}, ("speed", 0.25)),
            ({"action": "speed", "speed": 4}, ("speed", 4)),
            ({"action": "audio_track", "id": 2}, ("audio", 2)),
            ({"action": "sub_track", "id": False}, ("sub", False)),
            ({"action": "sub_track", "id": "no"}, ("sub", "no")),
        )
        for body, expected in actions:
            with self.subTest(action=body["action"], expected=expected):
                before = len(self.player.commands)
                response, payload = self.request(
                    "POST", "/api/v1/mpv/player/control", headers=headers, body=json.dumps(body).encode(),
                )
                self.assertEqual(response.status, 200, payload)
                self.assertEqual(self.player.commands[before:], [expected])
                self.assertIn("dblclick_seq", payload["data"])
                if body["action"] == "flip_h":
                    self.assertIs(payload["data"]["flip_h"], body["flipped"])
        self.player._state["playing"] = True
        self.player._state["paused"] = False
        response, _payload = self.request(
            "POST", "/api/v1/mpv/player/control", headers=headers, body=b'{"action":"toggle_pause"}',
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(self.player.commands[-1], ("pause",))
        response, payload = self.request(
            "POST", "/api/v1/mpv/player/control", headers=headers,
            body=b'{"action":"bounds","left":10,"top":20,"width":100,"height":40,"dpr":2,"visible":true}',
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(rect_tuple(self.panel_box[-1]), (20, 40, 200, 80))
        self.assertTrue(payload["data"]["visible"])
        response, _payload = self.request(
            "POST", "/api/v1/mpv/player/control", headers=headers, body=b'{"action":"stop"}',
        )
        self.assertEqual(response.status, 200)
        self.assertEqual(self.player.commands[-1], ("stop",))
        self.assertFalse(self.panel_box[-1].Visible)

        rejected = (
            (b'{"action":"seek","seconds":-1}', "INVALID_ARGUMENT"),
            (b'{"action":"seek","seconds":"5"}', "INVALID_ARGUMENT"),
            (b'{"action":"volume","value":-1}', "INVALID_ARGUMENT"),
            (b'{"action":"volume","value":101}', "INVALID_ARGUMENT"),
            (b'{"action":"mute","muted":1}', "INVALID_ARGUMENT"),
            (b'{"action":"flip_h"}', "INVALID_ARGUMENT"),
            (b'{"action":"flip_h","flipped":0}', "INVALID_ARGUMENT"),
            (b'{"action":"flip_h","flipped":"true"}', "INVALID_ARGUMENT"),
            (b'{"action":"flip_h","flipped":true,"extra":1}', "UNEXPECTED_FIELDS"),
            (b'{"action":"speed","speed":0.2}', "INVALID_ARGUMENT"),
            (b'{"action":"speed","speed":null}', "INVALID_ARGUMENT"),
            (b'{"action":"audio_track","id":0}', "INVALID_ARGUMENT"),
            (b'{"action":"sub_track","id":true}', "INVALID_ARGUMENT"),
            (b'{"action":"bounds","left":0,"top":0,"width":null,"height":10}', "INVALID_BOUNDS"),
            (b'{"action":"bounds","left":0,"top":0,"width":-2,"height":10,"dpr":1}', "INVALID_BOUNDS"),
            (b'{"action":"bounds","left":0,"top":0,"width":10,"height":10,"dpr":9}', "INVALID_BOUNDS"),
            (b'{"action":"bounds","left":0,"top":0,"width":100,"height":40,"corner_radius":1e999}', "INVALID_BOUNDS"),
            (b'{"action":"bounds","left":0,"top":0,"width":100,"height":40,"controls_w":64}', "INVALID_BOUNDS"),
            (b'{"action":"bounds","left":0,"top":0,"width":100,"height":40,"cutout":null}', "UNEXPECTED_FIELDS"),
            (b'{"action":"play","path":"C:\\\\secret.mkv"}', "UNEXPECTED_FIELDS"),
            (b'{"action":"stop","stop_token":null}', "UNEXPECTED_FIELDS"),
            (b'{"action":"explode"}', "INVALID_MPV_ACTION"),
            (b"{}", "INVALID_MPV_ACTION"),
        )
        for radius in (-1, True, 501, 10 ** 60, "4", None, float("nan")):
            bounds = {"left": 0, "top": 0, "width": 100, "height": 40, "corner_radius": radius}
            with self.subTest(radius=radius):
                with self.assertRaises(ApiError) as caught:
                    self.host.control("bounds", **bounds)
                self.assertEqual((caught.exception.status, caught.exception.code), (400, "INVALID_BOUNDS"))
                response, payload = self.request("POST", "/api/v1/mpv/player/control", headers=headers,
                                                 body=json.dumps({"action": "bounds", **bounds}).encode())
                # Literal NaN is rejected by the shared JSON reader before routing.
                expected = "MALFORMED_JSON" if isinstance(radius, float) and math.isnan(radius) else "INVALID_BOUNDS"
                self.assert_api_error(response, payload, 400, expected)
        for body, code in rejected:
            with self.subTest(body=body):
                response, payload = self.request("POST", "/api/v1/mpv/player/control", headers=headers, body=body)
                self.assert_api_error(response, payload, 400, code)
        huge = json.dumps({"action": "play", "pad": "x" * 5000}).encode()
        response, payload = self.request("POST", "/api/v1/mpv/player/control", headers=headers, body=huge)
        self.assert_api_error(response, payload, 413, "BODY_TOO_LARGE")

    def test_load_and_stop_order_across_webview_reloads(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()

        def post(client, seq, action):
            headers = self.mutation_headers(**{"X-WorldMedia-Mpv-Client": client, "X-WorldMedia-Mpv-Seq": str(seq)})
            route, body = ("load", {"item_id": VIDEO_ID}) if action == "load" else ("control", {"action": "stop"})
            response, payload = self.request("POST", "/api/v1/mpv/player/" + route,
                                             headers=headers, body=json.dumps(body).encode())
            self.assertEqual(response.status, 200, payload)
            return payload["data"]

        old, new = "1000-aaa", "2000-bbb"
        post(old, 2, "stop")
        self.assertTrue(post(old, 1, "load")["cancelled"])
        self.assertEqual(self.player.loads, [])
        self.assertTrue(post(old, 3, "load")["playing"])
        self.assertTrue(post(old, 2, "stop")["playing"])
        self.assertTrue(post(old, 3, "load")["cancelled"])
        self.assertTrue(post(new, 1, "load")["playing"])
        # Include a previously unseen old page and a different token with an equal epoch.
        for client in (old, "1500-ccc"):
            self.assertTrue(post(client, 100, "stop")["playing"])
            self.assertTrue(post(client, 101, "load")["cancelled"])
        self.assertTrue(post("2000-ddd", 1, "load")["playing"])
        self.assertTrue(post(new, 2, "stop")["playing"])
        self.assertTrue(post(new, 3, "load")["cancelled"])
        self.assertEqual(self.player.load_gen, 1)
        self.assertEqual(self.player.commands, [("stop",)])
        self.assertEqual(len(self.player.loads), 3)
        self.assertEqual(self.host.status()["item_id"], VIDEO_ID)

    def test_invalid_command_headers_do_not_cancel_or_load(self):
        for header, value in (("Client", "1000-nohex"), ("Client", "bad-aaa"), ("Client", "1-" + "a" * 65),
                              ("Seq", "0"), ("Seq", "-1"), ("Seq", "9007199254740992")):
            headers = self.mutation_headers(**{"X-WorldMedia-Mpv-" + header: value})
            for route, body in (("load", {"item_id": VIDEO_ID}), ("control", {"action": "stop"})):
                with self.subTest(header=header, value=value, route=route):
                    response, payload = self.request("POST", "/api/v1/mpv/player/" + route,
                                                     headers=headers, body=json.dumps(body).encode())
                    self.assert_api_error(response, payload, 400, "INVALID_ARGUMENT")
        self.assertEqual(self.player.load_gen, 0)
        self.assertEqual(self.player.commands, [])
        self.assertEqual(self.player.loads, [])

    def test_stop_delivered_before_older_load_rejects_it_before_startup(self):
        self.manager.executable = Path("mpv-test.exe")
        self.attach()

        def post(action, body, seq):
            headers = self.mutation_headers(**{"X-WorldMedia-Mpv-Seq": str(seq)})
            response, payload = self.request("POST", "/api/v1/mpv/player/" + action,
                                             headers=headers, body=json.dumps(body).encode())
            self.assertEqual(response.status, 200, payload)
            return payload["data"]

        post("control", {"action": "stop"}, 2)
        for seq in (1, 2):
            result = post("load", {"item_id": VIDEO_ID}, seq)
            self.assertEqual(result, {"active": False, "playing": False, "cancelled": True})
        self.assertEqual(self.player.started, [])
        self.assertEqual(self.player.loads, [])
        self.assertTrue(post("load", {"item_id": VIDEO_ID}, 3)["playing"])

    def test_server_shutdown_stops_the_player_and_the_manager(self) -> None:
        self.attach()
        self.player._state["running"] = True
        owners = (
            ("COMPUTER_PRECACHE", "close"),
            ("COMPUTER_MEDIA", "shutdown"),
            ("COMPUTER_ART", "shutdown"),
            ("COMPUTER_WAVEFORM", "shutdown"),
            ("BROWSER_HOST", "shutdown"),
            ("CATALOG_SERVICE", "shutdown"),
            ("PROXY_CATALOG_CACHE", "shutdown"),
            ("ASSET_REGISTRY", "shutdown"),
            ("RECORDING_SERVICE", "shutdown"),
            ("JOB_REGISTRY", "shutdown"),
            ("DOWNLOAD_SERVICE", "shutdown"),
            ("FFMPEG_SERVICE", "shutdown"),
            ("SELF_UPDATER", "close"),
            ("MODELS3D_PACKS", "close"),
        )
        patches = [mock.patch.object(getattr(worldmedia_server, name), method, return_value=True) for name, method in owners]
        library = mock.patch.object(worldmedia_server.COMPUTER_FOLDERS.library, "shutdown", return_value=True)
        # COMPUTER_FOLDERS itself is the fake from setUp, whose library has no shutdown.
        library_shutdown = mock.Mock(return_value=True)
        self.folders.library.shutdown = library_shutdown
        clear = mock.patch.object(worldmedia_server.MEDIA_REGISTRY, "clear")
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        clear.start()
        self.addCleanup(clear.stop)
        self.assertTrue(worldmedia_server.shutdown_services(timeout=2))
        self.assertGreaterEqual(self.player.shutdown_calls, 1)
        self.assertFalse(self.host.embedded_supported)
        self.assertTrue(self.panel_box[-1].IsDisposed)
        self.assertTrue(any(call[0] == "shutdown" for call in self.manager.calls))
        library_shutdown.assert_called()


class WiringTests(unittest.TestCase):
    def test_webview_fullscreen_defers_resize_and_restores_window(self):
        from worldmedia_native import _bind_webview_fullscreen

        def rectangle(x, y, width, height):
            return SimpleNamespace(X=x, Y=y, Width=width, Height=height)

        screen = SimpleNamespace(Bounds=rectangle(-1920, 0, 1920, 1080),
                                 WorkingArea=rectangle(-1920, 40, 1920, 1040))
        screens = SimpleNamespace(FromControl=lambda _: screen, FromRectangle=lambda _: screen)
        forms = SimpleNamespace(FormWindowState=SimpleNamespace(Normal="Normal"), Screen=screens,
                                FormBorderStyle=SimpleNamespace(**{"None": "None"}))
        clr = {"System": SimpleNamespace(Action=lambda fn: fn), "System.Windows.Forms": forms,
               "System.Drawing": SimpleNamespace(Rectangle=rectangle, Size=lambda w, h: (w, h))}
        normal = rectangle(-1500, 40, 1100, 700)
        for state in ("Normal", "Maximized"):
            with self.subTest(state=state):
                posted = []
                core = SimpleNamespace(ContainsFullScreenElementChanged=EventHook())
                form = SimpleNamespace(IsDisposed=False, Disposing=False, IsHandleCreated=True,
                                       BeginInvoke=posted.append, SuspendLayout=mock.Mock(), ResumeLayout=mock.Mock(),
                                       FormBorderStyle="Sizable", WindowState=state, RestoreBounds=normal, DeviceDpi=96,
                                       Bounds=normal if state == "Normal" else screen.WorkingArea)
                self.enterContext(mock.patch.dict("sys.modules", clr))
                _bind_webview_fullscreen(form, core)
                changed, = core.ContainsFullScreenElementChanged.handlers
                core.ContainsFullScreenElement = True
                changed(core, None)
                changed(core, None)
                self.assertEqual(len(posted), 1)
                self.assertEqual(form.FormBorderStyle, "Sizable")
                posted.pop()()
                self.assertEqual((form.Bounds, form.FormBorderStyle, form.WindowState), (screen.Bounds, "None", "Normal"))
                core.ContainsFullScreenElement = False
                changed(core, None)
                posted.pop()()
                self.assertEqual((form.Bounds, form.FormBorderStyle, form.WindowState), (normal, "Sizable", state))
                core.ContainsFullScreenElement = True
                changed(core, None)
                core.ContainsFullScreenElement = False
                changed(core, None)
                posted.pop()()
                self.assertEqual(form.SuspendLayout.call_count, 2)
                self.assertEqual(form.ResumeLayout.call_count, 2)
                changed(core, None)
                form.Disposing = True
                posted.pop()()
                changed(core, None)
                self.assertFalse(posted)

                form.Disposing = False
                core.ContainsFullScreenElement = True
                changed(core, None)
                posted.pop()()
                core.ContainsFullScreenElement = False
                with mock.patch.object(screen, "WorkingArea", rectangle(0, 40, 1920, 1040)):
                    changed(core, None)
                    posted.pop()()
                self.assertEqual((form.Bounds.X, form.Bounds.Y, form.Bounds.Width, form.Bounds.Height),
                                 (410, 210, 1100, 700))
                self.assertEqual(form.MinimumSize, (980, 660))
                self.assertEqual(form.WindowState, state)

    def test_server_registers_mpv_and_imports_it_for_packaging(self) -> None:
        prefixes = dict(worldmedia_server.CONTROL_ROUTE_PREFIXES)
        self.assertIs(prefixes["/api/v1/mpv/"], worldmedia_routes_mpv)
        source = (ROOT / "worldmedia_server.py").read_text(encoding="utf-8")
        self.assertIn("from worldmedia_mpv import MpvError, MpvManager", source)
        self.assertIn("from worldmedia_mpv_host import MpvVideoHost", source)
        self.assertIn("import worldmedia_routes_mpv as routes_mpv", source)
        self.assertIsInstance(worldmedia_server.MPV_MANAGER, MpvManager)
        self.assertIsInstance(worldmedia_server.MPV_HOST, MpvVideoHost)

    def test_native_window_attaches_the_video_host(self) -> None:
        text = (ROOT / "worldmedia_native.py").read_text(encoding="utf-8")
        self.assertIn("MPV_HOST.attach(window)", text)

    def test_build_scripts_follow_imports_instead_of_an_mpv_allowlist(self) -> None:
        for name in ("build_windows.py", "build_single_exe.py"):
            text = (ROOT / name).read_text(encoding="utf-8")
            self.assertNotIn("worldmedia_mpv", text)
            self.assertNotIn("worldmedia_browser.py", text)


if __name__ == "__main__":
    unittest.main()
