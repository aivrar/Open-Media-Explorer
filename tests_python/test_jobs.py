from __future__ import annotations

import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from worldmedia_jobs import (
    DuplicateJobError,
    JobLimitError,
    JobNotFoundError,
    JobRegistry,
    JobStateError,
)


SCHEMAS = Path(__file__).parent / "fixtures" / "schemas"


def complete_download(registry: JobRegistry, job_id: str) -> None:
    registry.transition(job_id, "preparing")
    registry.transition(job_id, "running")
    registry.transition(job_id, "finalizing")
    registry.transition(job_id, "completed")


class JobRegistryTests(unittest.TestCase):
    def test_monotonic_transitions_progress_and_public_schema(self) -> None:
        registry = JobRegistry()
        job = registry.create(
            kind="download", title="Fixture", media_id="media:one", item_id="fixture:item",
        )
        with self.assertRaises(JobStateError):
            registry.transition(job.id, "completed")
        registry.transition(job.id, "preparing")
        registry.transition(job.id, "running")
        registry.update_progress(job.id, progress=2, bytes_written=200)
        registry.update_progress(job.id, progress=-1, bytes_written=100)
        self.assertEqual(job.progress, 0)
        self.assertEqual(job.bytes_written, 200)
        with tempfile.TemporaryDirectory() as temp:
            allowed = Path(temp) / "downloads"
            allowed.mkdir()
            output = allowed / "fixture.mp3"
            registry.set_validated_output_path(job.id, output, allowed)
            self.assertEqual(job.output_path, str(output.resolve()))
            with self.assertRaises(ValueError):
                registry.set_validated_output_path(job.id, Path(temp) / "escape.mp3", allowed)
        registry.transition(job.id, "finalizing")
        registry.transition(job.id, "completed", return_code=0)
        self.assertEqual(job.progress, 1)
        with self.assertRaises(JobStateError):
            registry.update_progress(job.id, bytes_written=300)

        schema = json.loads((SCHEMAS / "job.schema.json").read_text(encoding="utf-8"))
        public = job.to_public()
        self.assertEqual(set(public), set(schema["required"]) | {"profile"})
        self.assertIn(public["state"], schema["properties"]["state"]["enum"])
        self.assertEqual(public["item_id"], "fixture:item")
        self.assertIn(public["kind"], schema["properties"]["kind"]["enum"])
        self.assertGreaterEqual(public["elapsed_seconds"], 0)

    def test_duplicates_concurrency_limits_and_bounded_history(self) -> None:
        registry = JobRegistry(max_downloads=2)
        first = registry.create(kind="download", title="One", media_id="same")
        with self.assertRaises(DuplicateJobError) as duplicate:
            registry.create(kind="download", title="One again", media_id="same")
        self.assertEqual(duplicate.exception.existing_id, first.id)
        registry.create(kind="download", title="Two", media_id="two")
        with self.assertRaises(JobLimitError):
            registry.create(kind="download", title="Three", media_id="three")

        recordings = JobRegistry(max_recordings=1)
        recordings.create(kind="record-audio", title="Radio", media_id="radio")
        with self.assertRaises(JobLimitError):
            recordings.create(kind="record-video", title="TV", media_id="tv")

        raced = JobRegistry(max_downloads=8)
        barrier = threading.Barrier(8)
        created: list[str] = []
        duplicates: list[str] = []
        lock = threading.Lock()

        def contender() -> None:
            barrier.wait()
            try:
                candidate = raced.create(kind="download", title="Race", media_id="race")
                with lock:
                    created.append(candidate.id)
            except DuplicateJobError as error:
                with lock:
                    duplicates.append(error.existing_id)

        threads = [threading.Thread(target=contender) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=2)
        self.assertEqual(len(created), 1)
        self.assertEqual(duplicates, [created[0]] * 7)
        self.assertEqual(len(raced.list()), 1)

        history = JobRegistry(max_history=2)
        old = history.create(kind="download", title="Old", media_id="old")
        complete_download(history, old.id)
        current = history.create(kind="download", title="Current", media_id="current")
        complete_download(history, current.id)
        newest = history.create(kind="download", title="Newest", media_id="newest")
        self.assertEqual({job.id for job in history.list()}, {current.id, newest.id})
        with self.assertRaises(JobNotFoundError):
            history.get(old.id)

    def test_recording_slots_include_preparation_and_finalization(self) -> None:
        for invalid in (0, -1):
            with self.assertRaises(ValueError):
                JobRegistry(max_recordings=invalid)
        jobs = JobRegistry()
        jobs.create(kind="download", title="File", media_id="0")
        slots = [
            jobs.create(kind=kind, title="Channel", media_id=str(i))
            for i, kind in enumerate(["record-video", "record-audio"] * 2)
        ]
        for state in ("preparing", "running", "stopping", "finalizing"):
            jobs.transition(slots[0].id, state)
            with self.assertRaises(JobLimitError) as limit:
                jobs.create(kind="record-video", title="Fifth", media_id="5")
            self.assertEqual(limit.exception.code, "JOB_LIMIT_REACHED")
            self.assertIn("4", str(limit.exception))
        jobs.transition(slots[0].id, "completed")
        jobs.create(kind="record-video", title="Fifth", media_id="5")

    def test_concurrent_recording_registrations_claim_one_slot_per_stream(self) -> None:
        jobs = JobRegistry()
        barrier = threading.Barrier(8)

        def start(index):
            barrier.wait(timeout=5)
            try:
                return jobs.create(
                    kind="record-video" if index % 2 else "record-audio",
                    title="Channel", media_id=str(index), item_id=f"item:{index}",
                    source_url=(
                        f"https://EXAMPLE.test.:443/live?channel={index // 2}#player"
                        if index % 2 else f"https://example.test/live?channel={index // 2}"
                    ),
                ).id
            except DuplicateJobError as duplicate:
                return duplicate.existing_id

        with ThreadPoolExecutor(max_workers=8) as pool:
            ids = list(pool.map(start, range(8)))
        self.assertEqual(ids[::2], ids[1::2])
        self.assertEqual(len(set(ids)), 4)
        self.assertEqual(len(jobs.active()), 4)

    def test_item_identity_is_atomic_and_missing_ids_are_distinct(self) -> None:
        jobs = JobRegistry()
        barrier = threading.Barrier(2)

        def start(index):
            barrier.wait(timeout=5)
            try:
                return jobs.create(
                    kind="record-audio", title="Channel", media_id=str(index),
                    item_id=" same station ", source_url=f"https://example.test/{index}",
                ).id
            except DuplicateJobError as duplicate:
                return duplicate.existing_id

        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(start, range(2))
        self.assertEqual(first, second)
        for index, item_id in enumerate((None, "", "   "), start=2):
            jobs.create(
                kind="record-video", title="Channel", media_id=str(index), item_id=item_id,
                source_url=f"https://example.test/{index}",
            )
        self.assertEqual(len(jobs.active()), 4)

    def test_recording_cancel_claims_preparing_before_calling_controller(self) -> None:
        jobs = JobRegistry()
        job = jobs.create(kind="record-video", title="Channel", media_id="video")
        jobs.transition(job.id, "preparing")
        entered, release = threading.Event(), threading.Event()

        def cancel():
            entered.set()
            release.wait(5)

        jobs.attach_controller(job.id, cancel=cancel)
        with ThreadPoolExecutor(max_workers=1) as pool:
            result = pool.submit(jobs.request_cancel, job.id)
            try:
                self.assertTrue(entered.wait(5))
                with self.assertRaises(JobStateError):
                    jobs.transition(job.id, "running")
            finally:
                release.set()
            self.assertEqual(result.result().state, "cancelled")

    def test_recording_identity_survives_registration_and_kind_changes(self) -> None:
        jobs = JobRegistry(max_recordings=1)
        url = "https://radio.example/stream?token=private"
        first = jobs.create(kind="record-audio", title="Live", media_id="a", item_id="radio:1", source_url=url)
        jobs.set_recording_kind(first.id, "record-video")
        for media, item, address in [
            ("a", "radio:2", url + "2"), ("b", "radio:1", url + "2"), ("c", "radio:3", url),
        ]:
            with self.assertRaises(DuplicateJobError) as duplicate:
                jobs.create(kind="record-audio", title="Alias", media_id=media, item_id=item, source_url=address)
            self.assertEqual(duplicate.exception.existing_id, first.id)
        self.assertNotIn("private", repr(first) + json.dumps(jobs.snapshots()))
        jobs.request_cancel(first.id)
        jobs.create(kind="record-audio", title="Live", media_id="d", item_id="radio:1", source_url=url)

    def test_stop_cancel_shutdown_and_redacted_errors(self) -> None:
        registry = JobRegistry()
        recording = registry.create(kind="record-audio", title="Radio", media_id="radio")
        registry.transition(recording.id, "preparing")
        registry.transition(recording.id, "running")
        stopped = threading.Event()

        def stop() -> None:
            stopped.set()
            registry.transition(recording.id, "finalizing")
            registry.transition(recording.id, "completed")

        registry.attach_controller(recording.id, stop=stop)
        self.assertTrue(registry.shutdown(timeout=1))
        self.assertTrue(stopped.is_set())
        self.assertEqual(recording.state, "completed")

        timed_out = JobRegistry()
        hanging = timed_out.create(kind="record-video", title="Hanging", media_id="hanging")
        timed_out.transition(hanging.id, "preparing")
        timed_out.transition(hanging.id, "running")
        self.assertFalse(timed_out.shutdown(timeout=0))
        self.assertEqual(hanging.state, "failed")
        self.assertEqual(hanging.error["code"], "SHUTDOWN_TIMEOUT")

        queued = registry.create(kind="download", title="Queued", media_id="queued")
        registry.request_cancel(queued.id)
        self.assertEqual(queued.state, "cancelled")
        self.assertIs(registry.request_cancel(queued.id), queued)

        cancel_failure = registry.create(kind="download", title="Cancel failure", media_id="cancel-failure")
        registry.attach_controller(cancel_failure.id, cancel=lambda: (_ for _ in ()).throw(RuntimeError("secret")))
        registry.request_cancel(cancel_failure.id)
        self.assertEqual(cancel_failure.state, "failed")
        self.assertEqual(cancel_failure.error["code"], "CANCEL_FAILED")

        failed = registry.create(kind="download", title="Failure", media_id="failure")
        registry.transition(
            failed.id,
            "failed",
            error_code="UPSTREAM_FAILED",
            error_message="https://user:password@example.test/file?token=secret-value",
            retryable=True,
        )
        rendered = json.dumps(failed.to_public())
        self.assertNotIn("password", rendered)
        self.assertNotIn("secret-value", rendered)
        self.assertLessEqual(len(failed.error["message"]), 512)


if __name__ == "__main__":
    unittest.main()
