from __future__ import annotations

import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests_python.test_mpv import FakeProcess, ScriptedIpc
from worldmedia_browser import NativeBrowserHost
from worldmedia_mpv_host import MpvVideoHost
from worldmedia_mpv_player import MpvPlayer, MpvPlayerError
from worldmedia_security import ApiError


class FullscreenTests(unittest.TestCase):
    def setUp(self):
        def rectangle(x, y, w, h):
            return SimpleNamespace(X=x, Y=y, Width=w, Height=h)

        screen = SimpleNamespace(Bounds=rectangle(-900, 0, 900, 600), WorkingArea=rectangle(-900, 0, 900, 560))
        forms = SimpleNamespace(
            FormWindowState=SimpleNamespace(Normal="Normal"), FormBorderStyle=SimpleNamespace(**{"None": "None"}),
            Screen=SimpleNamespace(FromControl=lambda form: screen, FromRectangle=lambda rect: screen),
        )
        self.enterContext(mock.patch.dict("sys.modules", {
            "System.Drawing": SimpleNamespace(Size=lambda w, h: (w, h), Rectangle=rectangle),
            "System.Windows.Forms": forms,
        }))
        self.form = SimpleNamespace(
            WindowState="Normal", FormBorderStyle="Sizable", Bounds=rectangle(-900, 0, 1400, 900),
            MinimumSize=(1400, 900), DeviceDpi=144, SuspendLayout=mock.Mock(), ResumeLayout=mock.Mock(),
        )
        self.host = NativeBrowserHost(Path("unused"), loopback=mock.Mock())
        self.enterContext(mock.patch.object(self.host, "_get_form", return_value=self.form))
        self.window = self.host.fullscreen_window

    def test_smaller_display_clears_minimum_until_last_owner_exits(self):
        self.window.set_on_ui(self.form, self.host, True)
        self.window.set_on_ui(self.form, "app", True)
        self.assertEqual(self.form.MinimumSize, (0, 0))
        self.assertEqual((self.form.Bounds.Width, self.form.Bounds.Height), (900, 600))
        self.window.set_on_ui(self.form, "app", False)
        self.assertEqual(self.form.MinimumSize, (0, 0))
        self.window.set_on_ui(self.form, self.host, False)
        self.assertEqual(self.form.MinimumSize, (900, 560))

    def test_failed_restore_keeps_child_index_and_active_state_until_retry(self):
        self.window.set_on_ui(self.form, self.host, True)
        self.host._fullscreen_child_index = 0
        self.host._state["fullscreen_active"] = True
        with mock.patch.object(self.window, "_exit_on_ui", side_effect=RuntimeError("busy")):
            self.host._exit_fullscreen_on_ui()
        self.assertEqual(self.host._fullscreen_child_index, 0)
        self.assertTrue(self.host.state()["fullscreen_active"])
        self.host._exit_fullscreen_on_ui()
        self.assertIsNone(self.host._fullscreen_child_index)
        self.assertFalse(self.host.state()["fullscreen_active"])
        self.assertFalse(self.window.is_fullscreen())


class MpvDeadlineTests(unittest.TestCase):
    def setUp(self):
        self.player = MpvPlayer("unused.exe")
        self.player._process = self.process = FakeProcess()
        self.player._ipc = self.ipc = mock.Mock()
        self.host = MpvVideoHost(mock.Mock(), player=self.player)
        self.release = threading.Event()
        self.addCleanup(self.player.shutdown, 0.5)

    def block(self, lock):
        acquired = threading.Event()

        def hold():
            with lock:
                acquired.set()
                self.release.wait(3)

        thread = threading.Thread(target=hold, daemon=True)
        thread.start()
        self.addCleanup(thread.join, 1)
        self.addCleanup(self.release.set)
        self.assertTrue(acquired.wait(1))
        return thread

    def test_operation_lock_timeout_interrupts_load_and_terminates_process(self):
        self.block(self.host.operation_lock)
        generation = self.player.current_load_gen()
        started = time.monotonic()
        self.assertFalse(self.host.shutdown(timeout=0.05))
        self.assertLess(time.monotonic() - started, 0.5)
        self.assertGreater(self.player.current_load_gen(), generation)
        self.assertTrue(self.player._file_ready.is_set())
        self.ipc.interrupt.assert_called()
        self.assertTrue(self.process.terminated)

    def test_pending_load_cannot_restart_mpv_after_operation_lock_timeout(self):
        entered = threading.Event()
        start = self.player.ensure_started
        spawn = self.player._process_factory = mock.Mock(side_effect=lambda cmd: FakeProcess())
        self.player._ipc_factory = lambda name: ScriptedIpc(lambda: self.player._process)

        def delayed_start(*args, **kwargs):
            entered.set()
            self.assertTrue(self.release.wait(3))
            return start(*args, **kwargs)

        def load():
            with self.host.operation_lock:
                self.player.load(Path(__file__))

        with mock.patch.object(self.player, "ensure_started", delayed_start), ThreadPoolExecutor(1) as pool:
            pending = pool.submit(load)
            try:
                self.assertTrue(entered.wait(1))
                self.assertFalse(self.host.shutdown(timeout=0.05))
            finally:
                self.release.set()
            pending.result(timeout=2)
        spawn.assert_not_called()
        self.assertIsNotNone(self.process.poll())
        self.assertFalse(self.player.state()["running"])
        self.assertTrue(self.player._stopping.is_set())
        with self.assertRaises(MpvPlayerError):
            self.player.ensure_started()
        spawn.assert_not_called()

    def test_shutdown_reaps_a_process_returned_after_the_deadline(self):
        entered = threading.Event()
        child = FakeProcess()

        def launch(command):
            entered.set()
            self.assertTrue(self.release.wait(3))
            return child

        player = MpvPlayer("unused.exe", process_factory=launch, ipc_factory=mock.Mock())
        self.addCleanup(player.shutdown)
        with ThreadPoolExecutor(1) as pool:
            starting = pool.submit(player.ensure_started)
            try:
                self.assertTrue(entered.wait(1))
                self.assertFalse(player.shutdown(timeout=0.05))
            finally:
                self.release.set()
            with self.assertRaises(MpvPlayerError):
                starting.result(timeout=2)
        self.assertIsNotNone(child.poll())
        player._ipc_factory.assert_not_called()
        self.assertFalse(player.state()["running"])

    def test_cancelled_host_command_cannot_launch_after_resolving_executable(self):
        spawn = mock.Mock(side_effect=lambda cmd: FakeProcess())
        player = MpvPlayer("unused.exe", process_factory=spawn,
                           ipc_factory=lambda name: ScriptedIpc(lambda: player._process))
        self.addCleanup(player.shutdown)
        host = MpvVideoHost(mock.Mock(), player=player)
        host._wid = 42
        host._panel = host._form = SimpleNamespace()

        def resolve():
            host.cancel_load(seq=2)
            return Path("unused.exe")

        with mock.patch.object(host, "_resolve_video", return_value=("movie", Path(__file__), [])), \
                mock.patch.object(player, "_resolve_path", side_effect=resolve):
            result = host.load_computer_file(None, "movie", seq=1)
        self.assertTrue(result["cancelled"])
        spawn.assert_not_called()
        player.ensure_started()
        host.release_player()
        player.ensure_started()
        self.assertEqual(spawn.call_count, 2)
        self.assertTrue(player.state()["running"])

    def test_host_lock_timeout_seals_the_host_against_new_loads(self):
        owner = self.block(self.host._lock)
        token = self.host._command_token
        generation = self.player.current_load_gen()
        self.assertFalse(self.host.shutdown(timeout=0.05))
        self.assertTrue(self.host._closing)
        self.assertIsNot(self.host._command_token, token)
        self.assertGreater(self.player.current_load_gen(), generation)
        self.release.set()
        owner.join(1)
        with mock.patch.object(self.player, "ensure_started") as start, self.assertRaises(ApiError) as caught:
            self.host.load_computer_file(mock.Mock(), "video")
        self.assertEqual(caught.exception.code, "MPV_HOST_UNAVAILABLE")
        start.assert_not_called()

    def test_hung_reader_and_close_do_not_take_another_timeout(self):
        self.player._reader = self.block(threading.Lock())
        self.ipc.close.side_effect = lambda: self.release.wait(3)
        started = time.monotonic()
        self.assertFalse(self.host.shutdown(timeout=0.05))
        self.assertLess(time.monotonic() - started, 0.5)
        self.ipc.interrupt.assert_called()
        self.assertTrue(self.process.terminated)

    def test_start_lock_timeout_falls_back_without_waiting_for_ipc(self):
        self.block(self.player._start_lock)
        started = time.monotonic()
        self.assertFalse(self.player.shutdown(timeout=0.05))
        self.assertLess(time.monotonic() - started, 0.5)
        self.assertIsNotNone(self.process.poll())

    def test_replacing_an_old_window_does_not_cancel_the_requested_load(self):
        player = MpvPlayer("unused.exe", process_factory=lambda cmd: FakeProcess(),
                           ipc_factory=lambda name: ScriptedIpc(lambda: player._process))
        self.addCleanup(player.shutdown)
        player.ensure_started(wid=12)
        generation = player.current_load_gen()
        player.ensure_started(wid=34)
        self.assertEqual(player.current_load_gen(), generation)
        self.assertTrue(player.state()["running"])
