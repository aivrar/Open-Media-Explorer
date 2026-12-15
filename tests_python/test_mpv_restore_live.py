"""Opt-in desktop test. Set WORLDMEDIA_MPV_PATH to mpv.exe on an interactive Windows desktop."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from types import SimpleNamespace
import unittest

from worldmedia_mpv_host import MpvVideoHost
from worldmedia_mpv_player import MpvPlayer


MPV_PATH = os.environ.get("WORLDMEDIA_MPV_PATH")
FFMPEG = shutil.which("ffmpeg")


@unittest.skipUnless(os.name == "nt" and MPV_PATH, "set WORLDMEDIA_MPV_PATH on a Windows desktop to opt in")
class MpvRestoreTest(unittest.TestCase):
    def test_live_frame_returns_playing_and_paused(self):
        mpv = Path(MPV_PATH)
        self.assertTrue(mpv.is_file(), f"WORLDMEDIA_MPV_PATH does not point to a file: {mpv}")
        if not FFMPEG:
            self.skipTest("ffmpeg is not installed")
        try:
            import clr
        except ImportError:
            self.skipTest("pythonnet is not installed")
        clr.AddReference("System.Windows.Forms")
        clr.AddReference("System.Drawing")
        from System.Drawing import Bitmap, Color, Graphics, Size
        from System.Windows.Forms import Application, Form, FormWindowState, SystemInformation
        from ctypes import c_void_p, windll

        if not SystemInformation.UserInteractive:
            self.skipTest("WinForms requires an interactive desktop")
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        movie = Path(temp.name) / "red.mp4"
        # The center stays red. The small blue square changes every half
        # second so a restored but frozen frame cannot pass while playing.
        video = "color=red:s=320x180,drawbox=20:20:24:24:blue:fill:enable='lt(mod(t,1),0.5)'"
        subprocess.run([FFMPEG, "-loglevel", "error", "-f", "lavfi", "-i", video,
                        "-f", "lavfi", "-i", "sine=frequency=440", "-t", "30", "-c:v", "mpeg4",
                        "-c:a", "aac", str(movie)], check=True, timeout=15)
        form = Form()
        self.addCleanup(form.Dispose)
        form.Text = "MPV restore test"
        form.BackColor = Color.Lime
        form.ShowInTaskbar = False
        form.MaximumSize = Size(600, 400)
        form.ClientSize = Size(340, 200)
        form.Show()
        player = MpvPlayer(mpv)
        host = MpvVideoHost(None, player=player)

        def close_host():
            process = player._process
            try:
                self.assertTrue(host.shutdown(), "mpv host shutdown failed")
            finally:
                if process is not None and process.poll() is None:
                    process.kill()
                    process.wait(timeout=5)

        self.addCleanup(close_host)
        host.attach(SimpleNamespace(native=form))
        self.assertTrue(host.embedded_supported)
        frame = Bitmap(340, 200)
        self.addCleanup(frame.Dispose)
        graphics = Graphics.FromImage(frame)
        self.addCleanup(graphics.Dispose)
        hwnd = c_void_p(form.Handle.ToInt64())

        def red_frame():
            # Capture the form including child HWNDs, independent of other
            # desktop windows. An mpv IPC screenshot would miss a hidden panel.
            graphics.Clear(Color.Black)
            dc = graphics.GetHdc()
            try:
                # PW_CLIENTONLY | PW_RENDERFULLCONTENT
                if not windll.user32.PrintWindow(hwnd, c_void_p(dc.ToInt64()), 3):
                    return False
            finally:
                graphics.ReleaseHdc(dc)
            color = frame.GetPixel(170, 100)
            return frame.GetPixel(5, 5).G > 180 and color.R > 180 and color.G < 60 and color.B < 60

        def wait_until(condition):
            deadline = time.monotonic() + 6
            while time.monotonic() < deadline:
                Application.DoEvents()
                if condition():
                    return
                time.sleep(0.02)
            self.fail(f"Timed out waiting for {condition.__name__} in {form.WindowState}")

        def start_video():
            player.ensure_started(wid=host._wid)
            player.load(movie, paused=True, muted=True)

        with ThreadPoolExecutor(max_workers=1) as worker:
            started = worker.submit(start_video)
            wait_until(started.done)
            started.result()
            wait_until(lambda: player.state()["video_ready"])
            self.assertTrue(player.state()["paused"])
            self.assertAlmostEqual(player.state()["display_aspect"], 16 / 9)
            self.assertFalse(host.status()["visible"])
            host.set_bounds(10, 10, 320, 180, corner_radius=10)
            wait_until(red_frame)
            # Exercise both explicit state changes and the system menu
            # restore, which remembers whether the form was maximized.
            wm_syscommand, sc_minimize, sc_restore = 0x0112, 0xF020, 0xF120
            for state in (FormWindowState.Normal, FormWindowState.Maximized):
                form.WindowState = state
                for paused in (False, True):
                    if paused:
                        player.pause()
                    else:
                        player.play()
                    wait_until(lambda: player.state()["paused"] == paused)
                    if paused:
                        windll.user32.SendMessageW(hwnd, wm_syscommand, sc_minimize, 0)
                    else:
                        form.WindowState = FormWindowState.Minimized
                    self.assertEqual(form.WindowState, FormWindowState.Minimized)
                    wait_until(lambda: not host.status()["visible"])
                    position = player.state()["position"]
                    if not paused:
                        wait_until(lambda: player.state()["position"] > position + 0.4)
                    if paused:
                        windll.user32.SendMessageW(hwnd, wm_syscommand, sc_restore, 0)
                    else:
                        form.WindowState = state
                    settle = time.monotonic() + 0.35
                    wait_until(lambda: time.monotonic() >= settle)
                    self.assertEqual(form.WindowState, state)
                    wait_until(lambda: host.status()["visible"])
                    wait_until(red_frame)
                    self.assertIsNotNone(host._panel.Region)
                    self.assertFalse(host._panel.Region.IsVisible(0, 0))
                    self.assertTrue(host._panel.Region.IsVisible(20, 0))
                    if not paused:
                        blue = frame.GetPixel(42, 42).B > 180
                        wait_until(lambda: red_frame() and (frame.GetPixel(42, 42).B > 180) != blue)
                    else:
                        self.assertEqual(player.state()["position"], position)
                    self.assertEqual(player.state()["paused"], paused)
            form.WindowState = FormWindowState.Minimized
            stopped = worker.submit(host.control, "stop")
            wait_until(stopped.done)
            stopped.result()
            host.set_bounds(10, 10, 320, 180)
            form.WindowState = FormWindowState.Normal
            Application.DoEvents()
            self.assertFalse(host.status()["visible"])
            form.Close()
            self.assertFalse(host.embedded_supported)
