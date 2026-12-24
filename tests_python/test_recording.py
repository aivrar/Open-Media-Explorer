from __future__ import annotations

import io
import json
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from worldmedia_ffmpeg import ToolStatus
from worldmedia_jobs import DuplicateJobError, JobLimitError, JobRegistry, JobStateError
from worldmedia_media import MediaError, MediaRegistry, SafeConnector
from worldmedia_recording import (
    PROFILES,
    RecordingController,
    RecordingError,
    RecordingService,
    RecordingTool,
    _has_video_fragment,
    build_probe_args,
    build_record_args,
    build_remux_args,
    build_validate_args,
    choose_recording_kind,
    normalize_recording_eq,
    parse_probe_json,
    recording_eq_filter,
    validate_output_probe,
)
from worldmedia_runtime import get_runtime_paths
from worldmedia_security import MAX_FILENAME_STEM


class FakeFfmpegService:
    def __init__(self, root: Path) -> None:
        self.ffmpeg = root / "ffmpeg.exe"
        self.ffprobe = root / "ffprobe.exe"
        self.ffmpeg.touch()
        self.ffprobe.touch()

    def status(self):
        return ToolStatus(
            state="ready", source="PATH", ffmpeg_path=str(self.ffmpeg),
            ffprobe_path=str(self.ffprobe), version="ffmpeg test",
        )


class FakeStdin:
    def __init__(self, process) -> None:
        self.process = process
        self.writes = []

    def write(self, value):
        self.writes.append(value)
        if "q" in value and not self.process.ignore_q:
            self.process.returncode = 0
        return len(value)

    def flush(self):
        return None


class ControlledProcess:
    def __init__(self, output: Path, *, returncode=None, ignore_q=False, stderr="") -> None:
        if output.suffix == ".mp4":
            output.write_bytes(b"\x00\x00\x00\x08moof\x00\x00\x00\x0cmdatdata")
        else:
            output.write_bytes(b"recoverable-working-media")
        self.returncode = returncode
        self.ignore_q = ignore_q
        self.stdin = FakeStdin(self)
        self.stdout = io.StringIO("total_size=2048\nout_time_us=100000\nprogress=continue\n")
        self.stderr = io.StringIO(stderr)
        self.terminated = False
        self.killed = False

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        if self.returncode is None:
            raise subprocess.TimeoutExpired("ffmpeg", timeout)
        return self.returncode

    def terminate(self):
        self.terminated = True
        self.returncode = -15

    def kill(self):
        self.killed = True
        self.returncode = -9


class ProcessFactory:
    def __init__(self, *, returncode=None, ignore_q=False, stderr="") -> None:
        self.returncode = returncode
        self.ignore_q = ignore_q
        self.stderr = stderr
        self.calls = []
        self.processes = []

    def __call__(self, args, **kwargs):
        self.calls.append((args, kwargs))
        process = ControlledProcess(
            Path(args[-1]), returncode=self.returncode, ignore_q=self.ignore_q, stderr=self.stderr,
        )
        self.processes.append(process)
        return process


class Runner:
    def __init__(self, kind="audio") -> None:
        self.kind = kind
        self.calls = []

    def __call__(self, args, **kwargs):
        self.calls.append((args, kwargs))
        executable = Path(args[0]).name.lower()
        if "ffprobe" in executable:
            if str(args[-1]).startswith("http://127.0.0.1:"):
                streams = [{"codec_type": self.kind, "codec_name": "h264" if self.kind == "video" else "mp3"}]
            elif self.kind == "video":
                streams = [
                    {"codec_type": "video", "codec_name": "h264", "width": 640, "height": 480},
                    {"codec_type": "audio", "codec_name": "aac"},
                ]
            else:
                streams = [{"codec_type": "audio", "codec_name": "mp3"}]
            return SimpleNamespace(
                returncode=0, stdout=json.dumps({"streams": streams, "format": {"duration": "1.25"}}), stderr="",
            )
        Path(args[-1]).write_bytes(b"finalized-media")
        return SimpleNamespace(returncode=0, stdout="", stderr="")


class RecordingArgumentTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tool = RecordingTool(Path("C:/tools/ffmpeg.exe"), Path("C:/tools/ffprobe.exe"))
        self.relay = "http://127.0.0.1:9124/api/v1/media/opaque_media_token_1234567890"

    def test_profiles_generate_exact_fixed_audio_and_video_arguments(self) -> None:
        for name, profile in PROFILES.items():
            audio = build_record_args(self.tool, self.relay, Path("C:/safe/out.mp3"), kind="audio", profile=name)
            video = build_record_args(self.tool, self.relay, Path("C:/safe/out.mp4"), kind="video", profile=name)
            self.assertIn(f"{profile['audio']}k", audio)
            self.assertIn("libmp3lame", audio)
            self.assertIn(str(profile["crf"]), video)
            self.assertIn(f"{profile['video_audio']}k", video)
            self.assertTrue(any(f"min(ih\\,{profile['height']})" in value for value in video))
            self.assertIn("frag_keyframe+empty_moov+default_base_moof", video)
            self.assertEqual(video[video.index("-probesize") + 1], "1000000")
            self.assertEqual(video[video.index("-analyzeduration") + 1], "2000000")
            self.assertEqual(audio[audio.index("-i") + 1], self.relay)
            self.assertFalse(any(value.startswith("https://") for value in audio + video))
            required = build_record_args(
                self.tool, self.relay, Path("C:/safe/out.mp4"), kind="video", profile=name,
                require_audio=True,
            )
            self.assertIn("0:a:0", required)
            self.assertNotIn("0:a:0?", required)

    def test_reconnect_options_precede_input_and_only_endless_raw_audio_reconnects_at_eof(self) -> None:
        for kind, delivery, media_type, endless, reconnect_eof in (
            ("audio", "live", "audio", True, True),
            ("audio", "unknown", "audio", True, True),
            ("audio", "live", "audio", False, False),
            ("audio", "on-demand", "audio", True, False),
            ("audio", "live", "hls", True, False),
            ("audio", "live", "dash", True, False),
            ("video", "live", "video", True, False),
        ):
            args = build_record_args(
                self.tool, self.relay, Path("out"), kind=kind, delivery=delivery, media_type=media_type,
                profile=next(iter(PROFILES)), endless=endless,
            )
            inputs = args[:args.index("-i")]
            for flag, value in {
                "-rw_timeout": "30000000", "-reconnect": "1", "-reconnect_streamed": "1",
                "-reconnect_delay_max": "10", "-reconnect_on_network_error": "1",
                "-reconnect_on_http_error": "408,429,500,502,503,504",
            }.items():
                self.assertEqual(inputs[inputs.index(flag) + 1], value)
            if reconnect_eof:
                self.assertEqual(inputs[inputs.index("-reconnect_at_eof") + 1], "1")
            else:
                self.assertNotIn("-reconnect_at_eof", args)

    def test_all_builders_reject_remote_or_injected_inputs_and_use_no_shell(self) -> None:
        hostile = [
            "https://example.test/live", "http://127.0.0.1:9124/api/v1/media/x;calc",
            "http://localhost:9124/api/v1/media/opaque_media_token_1234567890",
        ]
        for value in hostile:
            with self.subTest(value=value), self.assertRaises(RecordingError):
                build_probe_args(self.tool, value)
        self.assertEqual(build_remux_args(self.tool, Path("in.mp4"), Path("out.mp4"))[-2:], ["+faststart", "out.mp4"])
        self.assertEqual(build_validate_args(self.tool, Path("out.mp4"))[-1], "out.mp4")

    def test_eq_snapshot_builds_fixed_audio_filters_for_mp3_and_mp4(self) -> None:
        curve = {
            "preamp": -3,
            "bands": [2, 0, -1, 0, 0, 1.5, 0, 0, 0, 3],
            "bypassed": False,
        }
        expected = (
            "volume=-3dB,bass=f=31:t=q:w=1:g=2,"
            "equalizer=f=125:t=q:w=1.414214:g=-1,"
            "equalizer=f=1000:t=q:w=1.414214:g=1.5,"
            "treble=f=16000:t=q:w=1:g=3,alimiter=limit=0.95:level=false"
        )
        self.assertEqual(recording_eq_filter(curve), expected)
        for kind, suffix in (("audio", "mp3"), ("video", "mp4")):
            args = build_record_args(
                self.tool, self.relay, Path(f"C:/safe/out.{suffix}"),
                kind=kind, profile="balanced", eq=curve,
            )
            self.assertEqual(args[args.index("-af") + 1], expected)
        self.assertNotIn("-af", build_record_args(
            self.tool, self.relay, Path("C:/safe/flat.mp3"), kind="audio", profile="balanced",
            eq={"preamp": 6, "bands": [12] * 10, "bypassed": True},
        ))

    def test_recording_eq_uses_custom_q_and_shelf_resonance(self) -> None:
        curve = {
            "preamp": 0, "bands": [8, 0, 0, 0, 0, 6, 0, 0, 0, 0],
            "bypassed": False, "q": [3, 1, 1, 1, 1, 2.5, 1, 1, 1, 1],
        }
        filters = recording_eq_filter(curve)
        self.assertIn("bass=f=31:t=q:w=1:g=8", filters)
        self.assertIn("equalizer=f=31:t=q:w=3:g=4", filters)
        self.assertIn("equalizer=f=1000:t=q:w=2.5:g=6", filters)
        self.assertEqual(recording_eq_filter({**curve, "bypassed": True}), "")
        for bad in (["bad"] * 10, [True] * 10, [9] * 10, [1] * 9, [float("nan")] * 10):
            with self.subTest(q=bad), self.assertRaises(RecordingError):
                normalize_recording_eq({**curve, "q": bad})

    def test_eq_validation_rejects_malformed_nonfinite_and_out_of_range_values(self) -> None:
        valid = {"preamp": 0, "bands": [0] * 10, "bypassed": False}
        self.assertEqual(normalize_recording_eq(valid)["bands"], [0.0] * 10)
        invalid = [
            {},
            {**valid, "filter": "volume=99"},
            {**valid, "preamp": True},
            {**valid, "preamp": float("nan")},
            {**valid, "preamp": 7},
            {**valid, "bands": [0] * 9},
            {**valid, "bands": [0] * 9 + [13]},
            {**valid, "bands": [0] * 9 + [True]},
            {**valid, "bypassed": 0},
        ]
        for value in invalid:
            with self.subTest(value=value), self.assertRaisesRegex(RecordingError, "EQ is invalid"):
                normalize_recording_eq(value)

    def test_output_validation_requires_duration_codecs_and_even_height_ceiling(self) -> None:
        validate_output_probe({
            "streams": [{"codec_type": "video", "codec_name": "h264", "width": 1280, "height": 720},
                        {"codec_type": "audio", "codec_name": "aac"}],
            "format": {"duration": "2"},
        }, "video", 720)
        with self.assertRaises(RecordingError):
            validate_output_probe({
                "streams": [{"codec_type": "video", "codec_name": "h264", "width": 640, "height": 480}],
                "format": {"duration": "2"},
            }, "video", 720, require_audio=True)
        invalid = [
            ({"streams": [], "format": {"duration": "2"}}, "video"),
            ({"streams": [{"codec_type": "audio", "codec_name": "aac"}], "format": {"duration": "0"}}, "audio"),
            ({"streams": [{"codec_type": "video", "codec_name": "h264", "width": 641, "height": 481}], "format": {"duration": "2"}}, "video"),
        ]
        for probe, kind in invalid:
            with self.assertRaises(RecordingError):
                validate_output_probe(probe, kind, 720 if kind == "video" else None)

    def test_hls_program_only_ffprobe_shape_selects_video(self) -> None:
        probe = parse_probe_json(json.dumps({
            "programs": [{
                "streams": [
                    {"codec_type": "audio", "codec_name": "aac"},
                    {"codec_type": "video", "codec_name": "h264", "width": 1280, "height": 720},
                ],
            }],
            "streams": [],
        }))
        self.assertEqual(choose_recording_kind(probe), "video")
        self.assertEqual({stream["codec_type"] for stream in probe["streams"]}, {"audio", "video"})


class RecordingServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        base = Path(self.temporary.name)
        self.paths = get_runtime_paths(portable=base / "portable", state=base / "state")
        self.registry = MediaRegistry(SafeConnector(address_policy=lambda _address: True), ttl_seconds=300)
        self.jobs = JobRegistry()
        self.ffmpeg = FakeFfmpegService(base)
        # An HLS registration makes the recorder read the master playlist
        # first. Nothing serves the fixture URL, and on Windows a refused
        # localhost connect takes about two seconds, which used most of the
        # wait budget. Refuse at once; the recorder falls back to the root
        # relay exactly as it does when the real fetch fails.
        refuse = mock.patch.object(
            self.registry.connector, "open",
            side_effect=ConnectionRefusedError("fixture stream is not served"),
        )
        refuse.start()
        self.addCleanup(refuse.stop)

    def tearDown(self) -> None:
        self.jobs.shutdown(timeout=2)
        self.temporary.cleanup()

    def registration(self, media_type="audio", recording_kind="", **overrides):
        payload = {
            "item_id": f"fixture:{media_type}", "url": "http://127.0.0.1:18080/stream",
            "delivery": "live", "media_type": media_type, "capture_headers": {},
            "title": f"Fixture {media_type}", "source": "radio-browser" if media_type == "audio" else "iptv-org",
            "download_name": "",
        }
        if recording_kind:
            payload["recording_kind"] = recording_kind
        return self.registry.register({**payload, **overrides})

    def wait_state(self, job_id, states, timeout=15):
        # Polls, so a generous deadline costs nothing when the machine is quick.
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            value = self.jobs.snapshot(job_id)
            if value["state"] in states:
                return value
            time.sleep(0.01)
        self.fail(self.jobs.snapshot(job_id))

    def test_recording_refuses_delivery_that_differs_from_the_approved_registration(self) -> None:
        registration = self.registration()
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)
        with self.assertRaises(RecordingError) as rejected:
            service.start(registration.token, "balanced", "http://127.0.0.1:18080", delivery="unknown")
        self.assertEqual(rejected.exception.code, "RECORDING_DELIVERY_CHANGED")
        self.assertEqual(self.jobs.list(), [])
        self.assertFalse(registration.capture)

    def test_on_demand_audio_is_rejected_without_claiming_the_registration(self) -> None:
        registration = self.registration(delivery="on-demand", recording_kind="audio")
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)
        with self.assertRaises(RecordingError) as rejected:
            service.start(registration.token, "balanced", "http://127.0.0.1:18080")
        self.assertEqual(rejected.exception.code, "RECORDING_NOT_LIVE")
        self.assertFalse(registration.capture)
        self.assertEqual(self.jobs.list(), [])

    def test_long_capture_keeps_the_reconnect_token_alive_without_new_http_requests(self) -> None:
        now = [1000.0]
        with mock.patch("worldmedia_media.time.time", side_effect=lambda: now[0]):
            self.registry = MediaRegistry(self.registry.connector, ttl_seconds=60)
            registration = self.registration(delivery="unknown", recording_kind="audio")
            self.registry.mark_capture(registration.token)
            child = self.registry.child(registration, "http://127.0.0.1:18080/child.mp3")
            initial_expiry = registration.expires_at
            process = mock.Mock()
            process.poll.side_effect = lambda: 0 if now[0] > initial_expiry + 240 else None
            process.returncode = 0
            service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)

            def tick(_):
                now[0] += 15

            with mock.patch("worldmedia_recording.time.monotonic", side_effect=lambda: now[0]), \
                    mock.patch("worldmedia_recording.time.sleep", side_effect=tick):
                self.assertEqual(service._wait_escalating(process, RecordingController(), registration), 0)
            self.assertIs(self.registry.get(registration.token), registration)
            self.assertIs(self.registry.get(child.token), child)
            self.assertGreater(registration.expires_at, now[0])
            self.registry.release_root(registration.token, grace_seconds=0)
            with self.assertRaises(MediaError):
                self.registry.get(registration.token)

    def test_start_gate_uses_audio_progress_and_requires_a_complete_video_fragment(self) -> None:
        service = object.__new__(RecordingService)
        service.jobs = mock.Mock()

        video_started = threading.Event()
        service._drain_progress(
            "job-video",
            io.StringIO("frame=1\nout_time_us=1500000\ntotal_size=2048\n"),
            video_started,
            "video",
        )
        self.assertFalse(video_started.is_set())

        video = Path(self.temporary.name) / "fragmented.mp4"
        header = b"\x00\x00\x00\x08ftyp\x00\x00\x00\x08moov"
        fragment = b"\x00\x00\x00\x08moof\x00\x00\x00\x0cmdatdata"
        for data in (header, header + fragment[:-1]):
            video.write_bytes(data)
            self.assertFalse(_has_video_fragment(video))
        video.write_bytes(header + fragment)
        self.assertTrue(_has_video_fragment(video))

        audio_started = threading.Event()
        service._drain_progress(
            "job-audio", io.StringIO("out_time_us=1000000\n"), audio_started, "audio",
        )
        self.assertTrue(audio_started.is_set())

    def test_audio_and_video_stop_finalize_with_fixed_process_contract(self) -> None:
        for kind in ("audio", "video"):
            with self.subTest(kind=kind):
                factory = ProcessFactory()
                runner = Runner(kind)
                service = RecordingService(
                    self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=runner,
                )
                registration = self.registration("hls" if kind == "video" else "audio")
                started = service.start(registration.token, "balanced", "http://127.0.0.1:9124")
                self.wait_state(started["id"], {"running"})
                self.assertTrue(registration.capture)
                self.jobs.request_stop(started["id"])
                completed = self.wait_state(started["id"], {"completed", "failed"})
                self.assertEqual(completed["state"], "completed", completed)
                output = Path(completed["output_path"])
                self.assertTrue(output.is_file())
                self.assertEqual(output.suffix, ".mp4" if kind == "video" else ".mp3")
                self.assertRegex(output.name, r" - \d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?: \(\d+\))?\.(?:mp3|mp4)$")
                args, kwargs = factory.calls[0]
                self.assertFalse(kwargs["shell"])
                if sys.platform == "win32":
                    self.assertTrue(
                        kwargs["creationflags"] & getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
                    )
                self.assertEqual(args[args.index("-i") + 1], f"http://127.0.0.1:9124/api/v1/media/{started['media_id']}")
                self.assertEqual(factory.processes[0].stdin.writes, ["q\n"])
                self.assertFalse(factory.processes[0].killed)

    def test_concurrent_same_title_recordings_stop_and_shutdown_independently(self) -> None:
        factory = ProcessFactory()
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=Runner())
        origin = "http://127.0.0.1:9124"

        def start(number, address=None):
            registration = self.registration(
                item_id=f"radio:{number}", url=f"{origin}/radio/{address or number}", title="Same title",
            )
            return service.start(registration.token, "compact", origin)["id"]

        try:
            with mock.patch("worldmedia_recording.time.strftime", return_value="2026-07-14_09-08-07"):
                ids = [start(n) for n in range(1, 5)]
                for job_id in ids:
                    self.wait_state(job_id, {"running"})
            with self.assertRaises(DuplicateJobError):
                start(1, 5)
            with self.assertRaises(DuplicateJobError):
                start(5, 1)
            with self.assertRaises(JobLimitError):
                start(5)
            processes = [service._controllers[job_id]._process for job_id in ids]
            self.assertEqual(len(set(processes)), 4)
            self.assertEqual(len({args[-1] for args, _ in factory.calls}), 4)
            if sys.platform == "win32":
                for _, options in factory.calls:
                    self.assertTrue(options["creationflags"] & subprocess.BELOW_NORMAL_PRIORITY_CLASS)
            self.jobs.request_stop(ids[0])
            self.wait_state(ids[0], {"completed"})
            # Each remaining encoder withholds its acknowledgement until all
            # of them have received the graceful stop command.
            stop_barrier = threading.Barrier(3)
            for job_id, process in zip(ids[1:], processes[1:]):
                self.assertEqual(self.jobs.get(job_id).state, "running")
                self.assertIsNone(process.poll())
                self.assertFalse(process.stdin.writes)
                registration = self.registry.get(self.jobs.get(job_id).media_id)
                self.assertFalse(registration.released)

                def wait_for_other_stops(line, write=process.stdin.write):
                    stop_barrier.wait(timeout=5)
                    return write(line)

                process.stdin.write = wait_for_other_stops
        finally:
            self.assertTrue(service.shutdown())
        self.assertFalse(service._controllers or service._workers or service._reserved_finals)
        outputs = {Path(self.jobs.get(job_id).output_path) for job_id in ids}
        self.assertEqual(len(outputs), 4)
        self.assertTrue(all(path.is_file() for path in outputs))
        self.assertTrue(all(process.stdin.writes == ["q\n"] for process in processes))
        self.assertTrue(all(self.jobs.get(job_id).state == "completed" for job_id in ids))

    def test_cancel_one_preparation_leaves_other_encoder_running(self) -> None:
        origin = "http://127.0.0.1:9124"
        factory = ProcessFactory()
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=Runner())
        gate = threading.Event()
        probing = threading.Event()

        def probe(*_args):
            probing.set()
            gate.wait(5)
            return {"streams": [{"codec_type": "video"}]}

        try:
            audio = service.start(self.registration().token, "compact", origin)["id"]
            self.wait_state(audio, {"running"})
            with mock.patch.object(service, "_probe_input", side_effect=probe):
                video = service.start(self.registration("hls", url=origin + "/tv").token, "compact", origin)["id"]
                self.assertTrue(probing.wait(5))
                self.jobs.request_cancel(video)
                self.assertEqual(self.jobs.get(video).state, "cancelled")
                self.assertEqual(self.jobs.get(audio).state, "running")
                self.assertIsNone(factory.processes[0].poll())
        finally:
            gate.set()
            self.assertTrue(service.shutdown())
        self.assertEqual(len(factory.processes), 1)
        self.assertEqual(self.jobs.get(audio).state, "completed")

    def test_explicit_hls_recording_kind_avoids_duplicate_input_probe(self) -> None:
        factory = ProcessFactory()
        runner = Runner("video")
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=runner,
        )
        started = service.start(
            self.registration("hls", "video").token,
            "compact",
            "http://127.0.0.1:9124",
        )
        self.wait_state(started["id"], {"running"})
        self.jobs.request_stop(started["id"])
        completed = self.wait_state(started["id"], {"completed", "failed"})
        self.assertEqual(completed["state"], "completed", completed)
        self.assertFalse(any(
            str(args[-1]).startswith("http://127.0.0.1:")
            for args, _kwargs in runner.calls
        ))

    def test_early_exit_preserves_recoverable_and_hang_escalates_without_orphan(self) -> None:
        early = ProcessFactory(returncode=1, stderr="token=secret https://example.test/path?key=secret\nfailed")
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=early, runner=Runner("audio"),
        )
        started = service.start(self.registration().token, "compact", "http://127.0.0.1:9124")
        failed = self.wait_state(started["id"], {"failed"})
        self.assertEqual(failed["error"]["code"], "FFMPEG_RECORDING_FAILED")
        self.assertTrue(Path(failed["output_path"]).is_file())
        self.assertNotIn("secret", failed["error"]["message"])

        hanging = ProcessFactory(ignore_q=True)
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=hanging, runner=Runner("audio"),
        )
        started = service.start(self.registration().token, "high", "http://127.0.0.1:9124")
        self.wait_state(started["id"], {"running"})
        with mock.patch("worldmedia_recording.GRACEFUL_STOP_TIMEOUT", 0.01), \
             mock.patch("worldmedia_recording.TERMINATE_TIMEOUT", 0.01):
            self.jobs.request_stop(started["id"])
            completed = self.wait_state(started["id"], {"completed", "failed"})
        self.assertTrue(hanging.processes[0].terminated)
        self.assertIsNotNone(hanging.processes[0].poll())
        self.assertEqual(completed["state"], "completed", completed)

    def test_stderr_flood_is_drained_bounded_and_redacted_without_deadlock(self) -> None:
        flood = "".join(f"warning-{index}\n" for index in range(5000))
        flood += "https://user:password@example.test/live?token=secret-value\n"
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths,
            popen=ProcessFactory(returncode=1, stderr=flood), runner=Runner("audio"),
        )
        started = service.start(self.registration().token, "compact", "http://127.0.0.1:9124")
        failed = self.wait_state(started["id"], {"failed"})
        rendered = json.dumps(failed)
        self.assertNotIn("password", rendered)
        self.assertNotIn("secret-value", rendered)

    def test_controller_stop_is_idempotent_and_cancel_terminates(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            process = ControlledProcess(Path(temporary) / "working")
            controller = RecordingController()
            controller.attach(process)
            controller.stop()
            controller.stop()
            self.assertEqual(process.stdin.writes, [])
            service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)
            self.assertEqual(service._wait_escalating(process, controller), 0)
            self.assertEqual(process.stdin.writes, ["q\n"])
            second = ControlledProcess(Path(temporary) / "another-working")
            controller.attach(second)
            controller.cancel()
            self.assertTrue(second.terminated)

    def test_service_shutdown_reaps_a_recorder_that_ignores_graceful_stop(self) -> None:
        hanging = ProcessFactory(ignore_q=True)
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=hanging, runner=Runner("audio"),
        )
        started = service.start(self.registration().token, "balanced", "http://127.0.0.1:9124")
        self.wait_state(started["id"], {"running"})
        with mock.patch("worldmedia_recording.GRACEFUL_STOP_TIMEOUT", 0.01):
            self.assertTrue(service.shutdown(timeout=0.05))
        self.assertIsNotNone(hanging.processes[0].poll())
        with service._lock:
            self.assertFalse(service._workers)
            self.assertFalse(service._controllers)

    def test_shutdown_reaps_a_hung_probe_or_finalization_child(self) -> None:
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)
        finished = threading.Event()

        def run_utility() -> None:
            service._run([sys.executable, "-c", "import time; time.sleep(60)"], timeout=120)
            finished.set()

        thread = threading.Thread(target=run_utility)
        thread.start()
        # Starting a child interpreter and tearing it down can be slow on a
        # busy machine. Every wait below polls, so generous deadlines only
        # matter when the machine is slow.
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            with service._lock:
                if service._utility_processes:
                    break
            time.sleep(0.01)
        else:
            self.fail("utility process was not tracked")
        # KILL_TIMEOUT is how long shutdown waits for a killed child to be
        # reaped; it returns as soon as the child is gone.
        with mock.patch("worldmedia_recording.KILL_TIMEOUT", 15):
            self.assertTrue(service.shutdown(timeout=0.05))
        thread.join(timeout=15)
        self.assertTrue(finished.is_set())
        with service._lock:
            self.assertFalse(service._utility_processes)

    def test_a_utility_child_started_as_shutdown_runs_is_terminated(self) -> None:
        popen_entered = threading.Event()
        release_popen = threading.Event()

        class HungUtility:
            def __init__(self) -> None:
                self.returncode = None
                self.terminated = False
                self.ended = threading.Event()

            def poll(self):
                return self.returncode

            def communicate(self, timeout=None):
                if not self.ended.wait(timeout):
                    raise subprocess.TimeoutExpired("ffprobe", timeout)
                return "", ""

            def wait(self, timeout=None):
                return self.communicate(timeout)

            def terminate(self):
                self.terminated = True
                self.returncode = -15
                self.ended.set()

            kill = terminate

        child = HungUtility()

        def slow_popen(_args, **_kwargs):
            popen_entered.set()
            release_popen.wait()  # The child exists but _run() has not tracked it yet.
            return child

        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths, utility_popen=slow_popen)
        results = []
        thread = threading.Thread(target=lambda: results.append(service._run(["ffprobe"], timeout=60)))
        thread.start()
        try:
            self.assertTrue(popen_entered.wait(5))
            self.assertTrue(service.shutdown(timeout=0.05))  # Nothing tracked yet: shutdown sees no child.
        finally:
            release_popen.set()
        thread.join(5)  # Bounds a failure; with the fix the child ends at once.
        self.assertFalse(thread.is_alive())
        self.assertTrue(child.terminated)
        self.assertEqual(results[0].returncode, -15)
        with service._lock:
            self.assertFalse(service._utility_processes)

    def test_a_job_cancelled_before_its_controller_attaches_cleans_up(self) -> None:
        factory = ProcessFactory()
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=Runner("audio"),
        )
        created = threading.Event()
        proceed = threading.Event()
        attach = self.jobs.attach_controller

        def wait_then_attach(*args, **kwargs):
            created.set()  # The job exists; its controller is not attached yet.
            proceed.wait()
            return attach(*args, **kwargs)

        registration = self.registration()
        outcome = []

        def start() -> None:
            try:
                outcome.append(service.start(registration.token, "compact", "http://127.0.0.1:9124"))
            except JobStateError as error:
                outcome.append(error)

        with mock.patch.object(self.jobs, "attach_controller", side_effect=wait_then_attach):
            thread = threading.Thread(target=start)
            thread.start()
            try:
                self.assertTrue(created.wait(5))
                self.assertTrue(self.jobs.shutdown(timeout=0.05))  # Cancels the queued job.
            finally:
                proceed.set()
            thread.join(5)
        self.assertFalse(thread.is_alive())
        self.assertIsInstance(outcome[0], JobStateError)
        self.assertEqual(self.jobs.list()[0].state, "cancelled")  # Kept as it was.
        self.assertTrue(self.registry._entries[registration.token].released)
        self.assertEqual(factory.calls, [])
        with service._lock:
            self.assertFalse(service._workers)

    def test_shutdown_cannot_report_success_while_a_worker_is_still_cleaning_up(self) -> None:
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths,
            popen=ProcessFactory(returncode=1, stderr="failed"), runner=Runner("audio"),
        )
        in_cleanup = threading.Event()
        allow_cleanup = threading.Event()
        release_root = self.registry.release_root

        def blocked_release(token, **kwargs):
            in_cleanup.set()
            allow_cleanup.wait()
            return release_root(token, **kwargs)

        with mock.patch.object(self.registry, "release_root", side_effect=blocked_release), \
                mock.patch("worldmedia_recording.GRACEFUL_STOP_TIMEOUT", 0.01), \
                mock.patch("worldmedia_recording.KILL_TIMEOUT", 0.05):
            token = self.registration().token
            job = service.start(token, "compact", "http://127.0.0.1:9124")
            try:
                self.assertTrue(in_cleanup.wait(5))
                with self.assertRaises(DuplicateJobError) as duplicate:
                    service.start(token, "compact", "http://127.0.0.1:9124")
                self.assertEqual(duplicate.exception.existing_id, job["id"])
                self.assertFalse(service.shutdown(timeout=0.05))
            finally:
                allow_cleanup.set()
            with service._lock:
                workers = list(service._workers.values())
            for worker in workers:
                worker.join(5)
            self.assertTrue(service.shutdown(timeout=1))

    def test_a_start_racing_shutdown_is_refused_and_records_nothing(self) -> None:
        factory = ProcessFactory()
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths, popen=factory, runner=Runner("audio"),
        )
        in_start = threading.Event()
        shutdown_done = threading.Event()
        attach = self.jobs.attach_controller

        def attach_then_wait(*args, **kwargs):
            attach(*args, **kwargs)
            in_start.set()  # Past start()'s first check, before its worker is registered.
            shutdown_done.wait()

        registration = self.registration()
        outcome = []

        def start() -> None:
            try:
                outcome.append(service.start(registration.token, "compact", "http://127.0.0.1:9124"))
            except RecordingError as error:
                outcome.append(error)

        with mock.patch.object(self.jobs, "attach_controller", side_effect=attach_then_wait):
            thread = threading.Thread(target=start)
            thread.start()
            try:
                self.assertTrue(in_start.wait(5))
                self.assertTrue(service.shutdown(timeout=0.05))
            finally:
                shutdown_done.set()
            thread.join(5)
        self.assertFalse(thread.is_alive())
        self.assertIsInstance(outcome[0], RecordingError)
        self.assertEqual(outcome[0].code, "RECORDING_SERVICE_STOPPED")
        job = self.jobs.list()[0]
        self.assertEqual(job.state, "failed")
        self.assertEqual(job.error["code"], "RECORDING_SERVICE_STOPPED")
        self.assertEqual(factory.calls, [])  # FFmpeg never started.
        self.assertTrue(self.registry._entries[registration.token].released)
        with service._lock:
            self.assertFalse(service._workers)
            self.assertFalse(service._controllers)
        # Once shut down, a start is refused before any job is created.
        with self.assertRaises(RecordingError) as refused:
            service.start(self.registration().token, "compact", "http://127.0.0.1:9124")
        self.assertEqual(refused.exception.code, "RECORDING_SERVICE_STOPPED")
        self.assertEqual(len(self.jobs.list()), 1)

    def test_recoverable_failures_in_the_same_second_never_overwrite_each_other(self) -> None:
        service = RecordingService(
            self.registry, self.jobs, self.ffmpeg, self.paths,
            popen=ProcessFactory(returncode=1, stderr="failed"), runner=Runner("audio"),
        )
        outputs = []
        with mock.patch("worldmedia_recording.time.strftime", return_value="2026-01-01_00-00-00"):
            for _index in range(2):
                started = service.start(
                    self.registration(title="Long title " * 40).token, "compact", "http://127.0.0.1:9124",
                )
                failed = self.wait_state(started["id"], {"failed"})
                outputs.append(Path(failed["output_path"]))
        self.assertEqual(len(set(outputs)), 2)
        self.assertTrue(all(path.is_file() for path in outputs))

    def test_long_recording_titles_retain_readable_timestamp_and_collision_suffix(self) -> None:
        service = RecordingService(self.registry, self.jobs, self.ffmpeg, self.paths)
        with mock.patch("worldmedia_recording.time.strftime", return_value="2026-07-14_09-08-07"):
            first = service._reserve_paths("job_long_first", "Very Long Channel " * 30, "video")
            first.final.touch()
            second = service._reserve_paths("job_long_second", "Very Long Channel " * 30, "video")
        self.assertIn(" - 2026-07-14_09-08-07", first.final.stem)
        self.assertIn(" - 2026-07-14_09-08-07 (2)", second.final.stem)
        self.assertLessEqual(len(first.final.stem), MAX_FILENAME_STEM)


if __name__ == "__main__":
    unittest.main()
