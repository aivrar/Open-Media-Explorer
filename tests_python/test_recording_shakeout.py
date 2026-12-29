from __future__ import annotations

import errno
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import worldmedia_server as server
from tests_python.test_computer_convert import FLAC_AUDIO
from tests_python.test_recording import FakeFfmpegService, ProcessFactory, Runner
from worldmedia_computer_convert import ComputerConvert
from worldmedia_ffmpeg import FfmpegError, FfmpegService
from worldmedia_jobs import JobRegistry
from worldmedia_media import MediaRegistry, SafeConnector
from worldmedia_recording import RecordingService
from worldmedia_runtime import get_runtime_paths


class RecordingShakeoutTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.paths = get_runtime_paths(portable=self.root / "portable", state=self.root / "state")
        self.jobs = JobRegistry()
        self.addCleanup(self.jobs.shutdown, timeout=2)
        self.registry = MediaRegistry(SafeConnector(address_policy=lambda address: True))
        self.tools = FfmpegService(self.paths)
        self.enterContext(mock.patch.object(self.tools, "status", return_value=FakeFfmpegService(self.root).status()))
        self.remove = self.enterContext(mock.patch("worldmedia_ffmpeg.remove_managed"))

    def record(self, *, media_type="audio", runner=None):
        registration = self.registry.register({
            "item_id": "recording", "media_type": media_type, "url": "http://127.0.0.1:18080/stream",
            "delivery": "live", "title": "Test",
        })
        service = RecordingService(self.registry, self.jobs, self.tools, self.paths,
                                   runner=runner or Runner(media_type), popen=ProcessFactory(returncode=0))
        self.addCleanup(service.shutdown, timeout=2)
        job = service.start(registration.token, "compact", "http://127.0.0.1:9124")
        return service, job["id"]

    def finish(self, service, job_id):
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            with service._lock:
                if not service._workers:
                    break
            time.sleep(0.01)
        self.assertTrue(service.shutdown(timeout=1))
        return self.jobs.snapshot(job_id)

    def test_disk_full_on_publish_and_recovery_keeps_working_media(self):
        original = os.open

        def disk_full(path, flags, *args, **kwargs):
            if str(path).endswith(".mp3") and flags & os.O_EXCL:
                raise OSError(errno.ENOSPC, "disk full")
            return original(path, flags, *args, **kwargs)

        with mock.patch("worldmedia_recording.os.open", disk_full):
            result = self.finish(*self.record())
        self.assertEqual(result["state"], "failed")
        path = Path(result["output_path"])
        self.assertIn(".working.", path.name)
        self.assertEqual(path.read_bytes(), b"recoverable-working-media")
        self.assertIn(path.name, result["error"]["message"])

    def test_recovery_rename_failure_leaves_only_original_recording(self):
        with mock.patch("worldmedia_recording.os.replace", side_effect=PermissionError("locked")):
            result = self.finish(*self.record())
        self.assertEqual(result["state"], "failed")
        working = Path(result["output_path"])
        self.assertEqual(working.read_bytes(), b"recoverable-working-media")
        self.assertEqual(list(working.parent.glob("*.mp3")), [working])

    def assert_busy(self):
        with self.assertRaises(FfmpegError) as caught:
            self.tools.remove("portable")
        self.assertEqual(caught.exception.code, "FFMPEG_IN_USE")
        self.remove.assert_not_called()

    def test_removal_route_reports_retryable_conflict_when_busy(self):
        handler = object.__new__(server.WorldMediaHandler)
        handler.headers = {}
        handler.rfile = None
        handler.server = mock.Mock(server_port=9124)
        handler._send_api_error = mock.Mock()
        body = {"confirmed": True, "destination": "portable"}
        with self.tools.lease(), mock.patch.object(server, "FFMPEG_SERVICE", self.tools), \
                mock.patch.object(server, "validate_mutation", return_value=body):
            handler._handle_control_api("POST", "/api/v1/ffmpeg/remove")
        error = handler._send_api_error.call_args.args[0]
        self.assertEqual((error.status, error.code, error.retryable), (409, "FFMPEG_IN_USE", True))
        self.remove.assert_not_called()

    def test_recording_lease_covers_remux_and_output_validation(self):
        remuxing, release = threading.Event(), threading.Event()
        run = Runner("video")

        def blocked(args, **kwargs):
            if Path(args[0]).name == "ffmpeg.exe":
                remuxing.set()
                release.wait(3)
            return run(args, **kwargs)

        service, job_id = self.record(media_type="video", runner=blocked)
        try:
            self.assertTrue(remuxing.wait(2))
            self.assertEqual(self.jobs.snapshot(job_id)["state"], "finalizing")
            self.assert_busy()
        finally:
            release.set()
        self.assertEqual(self.finish(service, job_id)["state"], "completed")
        self.tools.remove("portable")
        self.remove.assert_called_once()

    def test_nested_leases_and_audio_conversion_release_after_use(self):
        with self.tools.lease():
            with self.tools.lease():
                self.assert_busy()
            self.assert_busy()

        def render(cmd, **kwargs):
            self.assert_busy()
            Path(cmd[-1]).write_bytes(FLAC_AUDIO)
            return True

        converter = ComputerConvert(self.root / "cache", ffmpeg=lambda: "ffmpeg.exe", runner=render)
        self.addCleanup(converter.shutdown, 2)
        source = self.root / "song.aiff"
        source.write_bytes(b"audio")
        entry = {"id": "track", "folder": "folder", "rel": source.name, "kind": "audio",
                 "ext": "aiff", "acodec": "pcm_s16be", "sample_rate": 44100}
        target = converter.target("track", source.stat(), entry)
        converter.prepare(entry, str(source), target, current=source.is_file)
        self.assertTrue(target.exists())
        self.tools.remove("portable")
        self.remove.assert_called_once()
