from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_native as native
import worldmedia_window_state as placement
from worldmedia_browser import WebViewFullscreenWindow
from worldmedia_window_state import WindowBounds, resolve_window_bounds


PRIMARY = (0, 0, 1920, 1040)
NORMAL = dict(v=1, x=130, y=90, width=1100, height=720, maximized=False)


class GeometryTests(unittest.TestCase):
    def test_dpi_scales_preferences_once_and_keeps_saved_physical_bounds(self):
        desktop = (0, 0, 2560, 1440)
        self.assertEqual(resolve_window_bounds(None, [], desktop, scale=1.5),
                         WindowBounds(320, 75, 1920, 1290, False, (1470, 990)))
        saved = dict(NORMAL, width=1500, height=1000)
        self.assertEqual(resolve_window_bounds(saved, [], desktop, scale=1.5),
                         WindowBounds(130, 90, 1500, 1000, False, (1470, 990)))
        self.assertEqual(resolve_window_bounds(None, [], (0, 40, 1366, 728), scale=1.25),
                         WindowBounds(0, 40, 1366, 728, False, (1225, 728)))
        self.assertEqual(resolve_window_bounds(NORMAL, [], (0, 0, 1280, 680), scale=1.5),
                         WindowBounds(0, 0, 1280, 680, False, (1280, 680)))

    def test_small_working_areas_clamp_defaults_and_minimum(self):
        for area, expected in (
            ((0, 0, 1366, 728), WindowBounds(43, 0, 1280, 728, False, (980, 660))),
            ((0, 40, 1280, 680), WindowBounds(0, 40, 1280, 680, False, (980, 660))),
            ((0, 0, 1024, 600), WindowBounds(0, 0, 1024, 600, False, (980, 600))),
            ((12, 20, 850, 480), WindowBounds(12, 20, 850, 480, False, (850, 480))),
        ):
            with self.subTest(area=area):
                self.assertEqual(resolve_window_bounds(None, [area], area), expected)
                large = dict(NORMAL, width=2000, height=1200, maximized=True)
                self.assertEqual(resolve_window_bounds(large, [area], area),
                                 WindowBounds(*area, True, expected.min_size))

    def test_largest_intersection_negative_coordinates_and_title_bar(self):
        left = (-1600, 40, 1600, 860)
        saved = dict(NORMAL, x=-910, y=-100, maximized=True)
        self.assertEqual(resolve_window_bounds(saved, [PRIMARY, left], PRIMARY),
                         WindowBounds(-1100, 40, 1100, 720, True, (980, 660)))
        saved.update(x=-1550, y=140)
        self.assertEqual(resolve_window_bounds(saved, [left, PRIMARY], PRIMARY),
                         WindowBounds(-1550, 140, 1100, 720, True, (980, 660)))

    def test_capped_minimum_and_custom_defaults(self):
        small = (1920, 0, 900, 500)
        saved = dict(NORMAL, x=2000, y=100, width=300, height=100)
        self.assertEqual(resolve_window_bounds(saved, [small], PRIMARY),
                         WindowBounds(*small, False, (900, 500)))
        self.assertEqual(resolve_window_bounds(None, [], PRIMARY, (500, 400), (800, 450)),
                         WindowBounds(560, 295, 800, 450, False, (800, 450)))

    def test_disconnected_and_barely_visible_rectangles_recenter_on_primary(self):
        for x, y in ((-3500, 0), (1821, 0), (10, 981)):
            saved = dict(NORMAL, x=x, y=y, maximized=True)
            self.assertEqual(resolve_window_bounds(saved, [], PRIMARY),
                             WindowBounds(410, 160, 1100, 720, True, (980, 660)))
        saved = dict(NORMAL, x=1820, y=980)
        self.assertEqual(resolve_window_bounds(saved, [PRIMARY], PRIMARY),
                         WindowBounds(820, 320, 1100, 720, False, (980, 660)))


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory())) / "state"
        self.path = self.folder / "window-state.json"

    def test_atomic_replace_and_failed_write_preserves_last_good_state(self):
        self.assertIsNone(placement.load_window_state(self.folder))
        placement.save_window_state(self.folder, NORMAL)
        self.assertEqual(json.loads(self.path.read_text()), NORMAL)
        updated = dict(NORMAL, x=-1400, maximized=True)
        with mock.patch("worldmedia_runtime.os.replace", side_effect=OSError("busy")):
            with self.assertRaises(OSError):
                placement.save_window_state(self.folder, updated)
        self.assertEqual(list(self.folder.iterdir()), [self.path])
        self.assertEqual(placement.load_window_state(self.folder), NORMAL)
        placement.save_window_state(self.folder, updated)
        self.assertEqual(placement.load_window_state(self.folder), updated)

    def test_malformed_or_unsupported_state_uses_centered_defaults(self):
        self.folder.mkdir()
        for raw in (b"{", b"\xff", b" " * 4097):
            self.path.write_bytes(raw)
            self.assertIsNone(placement.load_window_state(self.folder))
        for invalid in ([], {}, dict(NORMAL, v=2), dict(NORMAL, v=True), dict(NORMAL, x=False),
                        dict(NORMAL, height=0), dict(NORMAL, width=-1), dict(NORMAL, y=3.5),
                        dict(NORMAL, maximized="false")):
            self.path.write_text(json.dumps(invalid))
            self.assertIsNone(placement.load_window_state(self.folder))
            self.assertEqual(resolve_window_bounds(invalid, [], PRIMARY),
                             WindowBounds(320, 90, 1280, 860, False, (980, 660)))


class Event:
    def __iadd__(self, handler):
        self.handler = handler
        return self

    def fire(self):
        self.handler(None, None)


def rectangle(x, y, w, h):
    return SimpleNamespace(X=x, Y=y, Width=w, Height=h)


class NativePlacementTests(unittest.TestCase):
    def setUp(self):
        self.timer = mock.Mock(Tick=Event())
        screen = SimpleNamespace(WorkingArea=rectangle(*PRIMARY), Bounds=rectangle(0, 0, 1920, 1080))
        self.forms = SimpleNamespace(
            FormStartPosition=SimpleNamespace(Manual="Manual"),
            FormWindowState=SimpleNamespace(Normal="Normal", Maximized="Maximized", Minimized="Minimized"),
            FormBorderStyle=SimpleNamespace(**{"None": "None"}),
            Timer=lambda: self.timer,
            Screen=SimpleNamespace(PrimaryScreen=screen, AllScreens=[screen],
                                   FromControl=lambda _: screen, FromRectangle=lambda _: screen),
        )
        self.enterContext(mock.patch.dict("sys.modules", {
            "clr": mock.Mock(), "System.Windows.Forms": self.forms,
            "System.Drawing": SimpleNamespace(Rectangle=rectangle, Size=lambda w, h: (w, h)),
        }))
        self.fullscreen = WebViewFullscreenWindow()
        self.form = SimpleNamespace(FormBorderStyle="Sizable", DeviceDpi=96, SuspendLayout=mock.Mock(),
                                    ResumeLayout=mock.Mock(), Move=Event(), Resize=Event(), ResizeEnd=Event(),
                                    FormClosing=Event(), FormClosed=Event())
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def test_screen_query_and_unavailable_winforms(self):
        extra = SimpleNamespace(WorkingArea=rectangle(-1280, 0, 1280, 680))
        self.forms.Screen.AllScreens.append(extra)
        with mock.patch.object(native, "os", name="test"), mock.patch.object(placement, "dpi_scale", return_value=1):
            self.assertEqual(native._initial_window_bounds(dict(NORMAL, x=-1200)),
                             WindowBounds(-1200, 0, 1100, 680, False, (980, 660)))
            self.forms.Screen.PrimaryScreen = None
            self.assertIsNone(native._initial_window_bounds(NORMAL))

    def test_scaled_creation_uses_logical_units_then_form_dpi_and_physical_bounds(self):
        self.forms.Screen.PrimaryScreen.WorkingArea = rectangle(0, 0, 2560, 1440)
        with mock.patch.object(native, "os", name="test"), mock.patch.object(placement, "dpi_scale", return_value=1.5):
            bounds = native._initial_window_bounds(None)
            self.assertEqual(native._webview_geometry(bounds),
                             dict(x=213, y=50, width=1280, height=860, min_size=(980, 660)))
            self.assertEqual(native._webview_geometry(WindowBounds(-2250, 15, 1500, 1050, False, (1470, 990)))["x"],
                             -1500)
        self.form.DeviceDpi = 96
        self.form.Handle = SimpleNamespace(ToInt64=lambda: 1234)
        with mock.patch.object(placement.ctypes, "windll", create=True) as windll:
            windll.user32.GetDpiForWindow.return_value = 120
            actual = native._initial_window_bounds(None, self.form)
        native._bind_window_state(self.form, self.fullscreen, self.folder, actual)
        self.assertEqual(self.form.MinimumSize, (1225, 825))
        self.assertEqual(self.form.Bounds, rectangle(480, 182, 1600, 1075))

    def test_launcher_uses_local_state_before_show_and_flushes_before_browser_teardown(self):
        paths = SimpleNamespace(state_root=self.folder)
        state_dir = self.folder / "state"
        placement.save_window_state(state_dir, dict(NORMAL, maximized=True))
        server, webview = mock.MagicMock(), mock.MagicMock()
        server.BROWSER_HOST.fullscreen_window = self.fullscreen
        events = SimpleNamespace(before_show=Event(), closing=Event(), shown=Event())
        webview.create_window.return_value = SimpleNamespace(native=self.form, events=events, destroy=mock.Mock())
        recorded = []

        def start(**_kwargs):
            events.before_show.handler()
            recorded.append((self.form.WindowState, self.form.Bounds))
            self.form.WindowState = "Normal"
            self.form.Bounds = rectangle(45, 55, 1200, 800)
            self.form.Move.fire()
            events.closing.handler()

        webview.start.side_effect = start
        server.BROWSER_HOST.begin_close_on_ui.side_effect = lambda: recorded.append(
            placement.load_window_state(state_dir))
        modules = {"webview": webview, "worldmedia_server": server, "worldmedia_updates": mock.Mock(),
                   "worldmedia_cache_policy": mock.Mock()}
        self.enterContext(mock.patch.object(placement, "dpi_scale", return_value=1))
        with mock.patch.dict("sys.modules", modules), mock.patch.multiple(
            native, migrate_legacy_state=mock.Mock(), ensure_state_directories=lambda paths: paths,
            configured_server_port=lambda paths: 9124, _forced_port=lambda: None,
            choose_port=mock.Mock(return_value=(9124, "")),
            configure_environment=mock.Mock(return_value=(self.folder, self.folder)),
            unblock_bundled_assemblies=mock.Mock(), NativeWindowBridge=mock.Mock(),
            saved_theme=mock.Mock(), _enable_edit_context_menu=mock.Mock(),
            _initial_window_bounds=lambda saved, form=None: resolve_window_bounds(saved, [], PRIMARY),
        ):
            self.assertEqual(native._run(paths, mock.Mock(), headless=False), 0)
        args = webview.create_window.call_args.kwargs
        self.assertEqual([args[key] for key in ("x", "y", "width", "height", "min_size")],
                         [130, 90, 1100, 720, (980, 660)])
        self.assertEqual(recorded, [("Maximized", rectangle(130, 90, 1100, 720)),
                                    dict(NORMAL, x=45, y=55, width=1200, height=800)])

    def test_restore_move_resize_debounce_and_close(self):
        bounds = resolve_window_bounds(dict(NORMAL, maximized=True), [], PRIMARY)
        flush = native._bind_window_state(self.form, self.fullscreen, self.folder, bounds)
        self.assertEqual(self.form.StartPosition, "Manual")
        self.assertEqual(self.form.MinimumSize, (980, 660))
        self.assertEqual(self.form.Bounds, rectangle(130, 90, 1100, 720))
        self.assertEqual(self.form.WindowState, "Maximized")
        self.form.RestoreBounds = self.form.Bounds
        self.form.Bounds = rectangle(*PRIMARY)
        self.form.Resize.fire()
        self.form.Move.fire()
        self.assertEqual(self.timer.Start.call_count, 2)
        self.assertIsNone(placement.load_window_state(self.folder))
        self.timer.Tick.fire()
        self.assertEqual(placement.load_window_state(self.folder), dict(NORMAL, maximized=True))
        self.form.WindowState = "Normal"
        self.form.Bounds = rectangle(5, 60, 1000, 700)
        self.form.ResizeEnd.fire()
        self.assertEqual(placement.load_window_state(self.folder), dict(NORMAL, x=5, y=60, width=1000, height=700))
        self.form.Bounds.X = 75
        flush()
        self.assertEqual(placement.load_window_state(self.folder)["x"], 75)
        self.form.Bounds.X = 80
        self.form.FormClosing.fire()
        self.assertEqual(placement.load_window_state(self.folder)["x"], 80)
        self.form.FormClosed.fire()
        self.timer.Dispose.assert_called_once()
        self.assertIsNone(self.fullscreen.on_restored)

    def test_immediate_minimize_and_close_saves_initial_placement_without_move_or_resize(self):
        for maximized in (False, True):
            with self.subTest(maximized=maximized):
                initial = dict(NORMAL, maximized=maximized)
                native._bind_window_state(self.form, self.fullscreen, self.folder,
                                          resolve_window_bounds(initial, [], PRIMARY))
                self.form.WindowState = "Minimized"
                self.form.Bounds = rectangle(-32000, -32000, 160, 30)
                self.form.FormClosing.fire()
                self.assertEqual(placement.load_window_state(self.folder), initial)

    def test_fullscreen_exit_then_immediate_minimize_and_close_saves_clamped_placement(self):
        initial = dict(NORMAL, height=700)
        close = native._bind_window_state(self.form, self.fullscreen, self.folder,
                                         resolve_window_bounds(initial, [], PRIMARY))
        self.form.Move.fire()
        self.form.ResumeLayout.side_effect = self.form.Resize.fire
        self.fullscreen.set_on_ui(self.form, "app", True)
        self.forms.Screen.PrimaryScreen.WorkingArea = rectangle(0, 0, 850, 480)
        self.fullscreen.set_on_ui(self.form, "app", False)
        self.assertEqual(self.form.Bounds, rectangle(0, 0, 850, 480))
        self.assertIsNone(placement.load_window_state(self.folder))
        self.form.WindowState = "Minimized"
        self.form.Bounds = rectangle(-32000, -32000, 160, 30)
        self.form.Resize.fire()
        close()
        self.assertEqual(placement.load_window_state(self.folder),
                         dict(NORMAL, x=0, y=0, width=850, height=480))

    def test_immediate_close_after_failed_fullscreen_exit_preserves_saved_normal_bounds(self):
        close = native._bind_window_state(self.form, self.fullscreen, self.folder,
                                         resolve_window_bounds(NORMAL, [], PRIMARY))
        self.form.ResizeEnd.fire()
        self.assertEqual(placement.load_window_state(self.folder), NORMAL)
        self.fullscreen.set_on_ui(self.form, "app", True)
        with mock.patch.object(self.fullscreen, "_exit_on_ui", side_effect=RuntimeError("restore failed")):
            with self.assertRaisesRegex(RuntimeError, "restore failed"):
                self.fullscreen.set_on_ui(self.form, "app", False)
        self.timer.Start.assert_not_called()
        self.assertEqual(self.form.WindowState, "Normal")
        self.assertEqual(self.form.Bounds, rectangle(0, 0, 1920, 1080))
        close()
        self.form.FormClosing.fire()
        self.assertEqual(placement.load_window_state(self.folder), NORMAL)

    def test_minimize_fullscreen_and_restore_events_never_replace_normal_bounds(self):
        flush = native._bind_window_state(self.form, self.fullscreen, self.folder,
                                          resolve_window_bounds(NORMAL, [], PRIMARY))
        flush()
        self.form.WindowState = "Minimized"
        self.form.Bounds = rectangle(-32000, -32000, 160, 30)
        self.form.Move.fire()
        self.form.FormClosing.fire()
        self.form.WindowState = "Normal"
        self.form.Bounds = rectangle(130, 90, 1100, 720)
        self.form.ResumeLayout.side_effect = self.form.ResizeEnd.fire
        self.fullscreen.set_on_ui(self.form, "app", True)
        self.fullscreen.set_on_ui(self.form, "browser", True)
        self.form.Resize.fire()
        self.timer.Tick.fire()
        self.fullscreen.set_on_ui(self.form, "app", False)
        self.assertTrue(self.fullscreen.is_fullscreen())
        flush()
        self.timer.Start.assert_not_called()
        self.assertEqual(placement.load_window_state(self.folder), NORMAL)
        self.fullscreen.set_on_ui(self.form, "browser", False)
        self.assertFalse(self.fullscreen.is_fullscreen())
        self.timer.Start.assert_called_once()
        self.timer.Tick.fire()
        self.assertEqual(placement.load_window_state(self.folder), NORMAL)

    def test_maximize_then_minimize_before_timer_flushes_latest_restore_bounds_on_close(self):
        native._bind_window_state(self.form, self.fullscreen, self.folder,
                                  resolve_window_bounds(NORMAL, [], PRIMARY))
        self.form.Move.fire()
        self.form.WindowState = "Maximized"
        self.form.RestoreBounds = rectangle(55, 66, 1200, 800)
        self.form.Bounds = rectangle(*PRIMARY)
        self.form.Resize.fire()
        self.form.WindowState = "Minimized"
        self.form.RestoreBounds.X = -32000
        self.form.Resize.fire()
        self.assertIsNone(placement.load_window_state(self.folder))
        self.form.FormClosing.fire()
        self.assertEqual(placement.load_window_state(self.folder),
                         dict(NORMAL, x=55, y=66, width=1200, height=800, maximized=True))

    def test_move_then_fullscreen_preserves_pending_snapshot_for_timer_and_close(self):
        close = native._bind_window_state(self.form, self.fullscreen, self.folder,
                                         resolve_window_bounds(NORMAL, [], PRIMARY))
        for x, flush in ((55, self.timer.Tick.fire), (99, close)):
            self.form.Bounds = rectangle(x, 15, 1170, 800)
            self.form.Move.fire()
            with mock.patch.object(self.fullscreen, "is_fullscreen", return_value=True):
                self.form.Bounds = rectangle(0, 0, 1920, 1080)
                self.form.Resize.fire()
                flush()
                self.assertEqual(placement.load_window_state(self.folder),
                                 dict(NORMAL, x=x, y=15, width=1170, height=800))
