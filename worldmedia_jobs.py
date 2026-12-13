"""Thread-safe capture job registry and monotonic state machine."""
from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable
from urllib.parse import urlsplit, urlunsplit

from worldmedia_security import safe_message


RECORD_KINDS = frozenset({"record-audio", "record-video"})
JOB_KINDS = RECORD_KINDS | {"download", "ffmpeg-install"}
ACTIVE_STATES = frozenset({"queued", "preparing", "running", "stopping", "finalizing"})
TERMINAL_STATES = frozenset({"completed", "cancelled", "failed"})
ALLOWED_TRANSITIONS = {
    "queued": frozenset({"preparing", "cancelled", "failed"}),
    "preparing": frozenset({"running", "cancelled", "failed"}),
    "running": frozenset({"stopping", "finalizing", "cancelled", "failed"}),
    "stopping": frozenset({"finalizing", "failed"}),
    "finalizing": frozenset({"completed", "failed"}),
    "completed": frozenset(),
    "cancelled": frozenset(),
    "failed": frozenset(),
}


class JobError(RuntimeError):
    code = "JOB_ERROR"


class JobNotFoundError(JobError):
    code = "JOB_NOT_FOUND"


class JobStateError(JobError):
    code = "INVALID_JOB_STATE"


class DuplicateJobError(JobError):
    code = "DUPLICATE_ACTIVE_JOB"

    def __init__(self, existing_id: str) -> None:
        super().__init__("An equivalent job is already active.")
        self.existing_id = existing_id


class JobLimitError(JobError):
    code = "JOB_LIMIT_REACHED"


def _recording_stream_digest(source_url: str | None) -> bytes | None:
    address = (source_url or "").strip()
    if not address:
        return None
    # Match relay host and port normalization. Keep path and query intact
    # because their spelling and ordering can matter to signed stream URLs.
    try:
        parts = urlsplit(address)
        if parts.scheme in {"http", "https"} and parts.hostname and parts.username is None:
            host = parts.hostname.rstrip(".").encode("idna").decode("ascii").lower()
            authority = f"[{host}]" if ":" in host else host
            default_port = 443 if parts.scheme == "https" else 80
            if parts.port and parts.port != default_port:
                authority += f":{parts.port}"
            address = urlunsplit((parts.scheme, authority, parts.path or "/", parts.query, ""))
    except (ValueError, UnicodeError):
        pass
    return hashlib.sha256(address.encode()).digest()


@dataclass(slots=True)
class Job:
    id: str
    kind: str
    title: str
    media_id: str | None
    item_id: str | None
    source: str | None
    profile: str | None
    download_part: str = ""
    state: str = "queued"
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    progress: float | None = 0.0
    bytes_written: int = 0
    output_path: str | None = None
    error: dict | None = None
    return_code: int | None = None
    _stream_digest: bytes | None = field(default=None, repr=False)
    _started_monotonic: float = field(default_factory=time.monotonic, repr=False)
    _elapsed_final: float | None = field(default=None, repr=False)
    _stop_callback: Callable[[], None] | None = field(default=None, repr=False)
    _cancel_callback: Callable[[], None] | None = field(default=None, repr=False)

    def elapsed_seconds(self) -> float:
        if self._elapsed_final is not None:
            return self._elapsed_final
        return max(0.0, time.monotonic() - self._started_monotonic)

    def to_public(self) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "state": self.state,
            "title": self.title,
            "media_id": self.media_id,
            "item_id": self.item_id,
            **({"download_part": self.download_part} if self.download_part else {}),
            "profile": self.profile,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "progress": self.progress,
            "bytes_written": self.bytes_written,
            "elapsed_seconds": self.elapsed_seconds(),
            "output_path": self.output_path,
            "error": self.error,
        }


class JobRegistry:
    def __init__(self, *, max_history: int = 200, max_downloads: int = 2, max_recordings: int = 4) -> None:
        if (max_history < 1 or max_downloads < 1
                or type(max_recordings) is not int or max_recordings < 1):
            raise ValueError("job registry limits must be positive")
        self.max_history = max_history
        self.max_downloads = max_downloads
        self.max_recordings = max_recordings
        self._jobs: OrderedDict[str, Job] = OrderedDict()
        self._lock = threading.RLock()
        self._changed = threading.Condition(self._lock)

    def create(
        self,
        *,
        kind: str,
        title: str,
        media_id: str | None = None,
        item_id: str | None = None,
        source: str | None = None,
        source_url: str | None = None,
        profile: str | None = None,
        download_part: str = "",
    ) -> Job:
        if kind not in JOB_KINDS:
            raise ValueError("unsupported job kind")
        normalized_title = str(title or "").strip()[:512]
        if not normalized_title:
            raise ValueError("job title is required")
        normalized_media = str(media_id)[:512] if media_id else None
        normalized_item = (str(item_id).strip()[:512] or None) if item_id is not None else None
        if kind != "ffmpeg-install" and not normalized_media:
            raise ValueError("media_id is required for capture jobs")
        # Registrations are disposable. Compare the full resolved URL without
        # retaining signed stream addresses in job history or public snapshots.
        digest = _recording_stream_digest(source_url) if kind in RECORD_KINDS else None
        with self._changed:
            duplicate = self._find_duplicate(kind, normalized_media, normalized_item, digest)
            if duplicate:
                raise DuplicateJobError(duplicate.id)
            self._enforce_limits(kind)
            self._prune_terminal_locked()
            job = Job(
                id=f"job_{secrets.token_urlsafe(18)}",
                kind=kind,
                title=normalized_title,
                media_id=normalized_media,
                item_id=normalized_item,
                _stream_digest=digest,
                download_part=download_part,
                source=str(source)[:128] if source else None,
                profile=profile if profile in {"compact", "balanced", "high"} else None,
            )
            self._jobs[job.id] = job
            self._changed.notify_all()
            return job

    def get(self, job_id: str) -> Job:
        with self._lock:
            try:
                return self._jobs[job_id]
            except KeyError:
                raise JobNotFoundError("Job was not found.") from None

    def list(self) -> list[Job]:
        with self._lock:
            return list(reversed(self._jobs.values()))

    def snapshot(self, job_id: str) -> dict:
        with self._lock:
            return self._get_locked(job_id).to_public()

    def snapshots(self) -> list[dict]:
        with self._lock:
            return [job.to_public() for job in reversed(self._jobs.values())]

    def active(self) -> list[Job]:
        with self._lock:
            return [job for job in self._jobs.values() if job.state in ACTIVE_STATES]

    def transition(
        self,
        job_id: str,
        new_state: str,
        *,
        error_code: str | None = None,
        error_message: str | None = None,
        retryable: bool = False,
        return_code: int | None = None,
    ) -> Job:
        with self._changed:
            job = self._get_locked(job_id)
            if new_state == job.state:
                return job
            if new_state not in ALLOWED_TRANSITIONS[job.state]:
                raise JobStateError(f"Cannot transition job from {job.state} to {new_state}.")
            job.state = new_state
            job.updated_at = time.time()
            if new_state == "completed":
                job.progress = 1.0
            if new_state == "failed":
                code = error_code if error_code and re.fullmatch(r"[A-Z0-9_]{2,64}", error_code) else "JOB_FAILED"
                job.error = {
                    "code": code.upper()[:64],
                    "message": safe_message(error_message or "The job failed."),
                    "retryable": bool(retryable),
                }
            if new_state in TERMINAL_STATES:
                job._elapsed_final = job.elapsed_seconds()
                job.return_code = return_code
                job._stop_callback = None
                job._cancel_callback = None
            self._changed.notify_all()
            return job

    def update_progress(
        self,
        job_id: str,
        *,
        progress: float | None = None,
        bytes_written: int | None = None,
        indeterminate: bool = False,
    ) -> Job:
        with self._changed:
            job = self._get_locked(job_id)
            if job.state not in ACTIVE_STATES:
                raise JobStateError("A terminal job cannot receive progress updates.")
            if indeterminate:
                job.progress = None
            elif progress is not None:
                job.progress = max(0.0, min(1.0, float(progress)))
            if bytes_written is not None:
                job.bytes_written = max(job.bytes_written, int(bytes_written), 0)
            job.updated_at = time.time()
            self._changed.notify_all()
            return job

    def set_validated_output_path(self, job_id: str, output_path: Path, allowed_root: Path) -> Job:
        """Publish only a backend-resolved path contained by its approved root."""

        resolved_root = Path(allowed_root).resolve()
        resolved_output = Path(output_path).resolve()
        try:
            resolved_output.relative_to(resolved_root)
        except ValueError:
            raise ValueError("output path is outside its approved root") from None
        if resolved_output == resolved_root:
            raise ValueError("output path must name a file")
        with self._changed:
            job = self._get_locked(job_id)
            if job.state not in ACTIVE_STATES:
                raise JobStateError("A terminal job cannot change its output path.")
            job.output_path = str(resolved_output)
            job.updated_at = time.time()
            self._changed.notify_all()
            return job

    def set_recording_kind(self, job_id: str, kind: str) -> Job:
        if kind not in RECORD_KINDS:
            raise ValueError("recording kind is invalid")
        with self._changed:
            job = self._get_locked(job_id)
            if job.kind not in RECORD_KINDS or job.state not in {"queued", "preparing"}:
                raise JobStateError("Recording kind can only be refined while preparing.")
            job.kind = kind
            job.updated_at = time.time()
            self._changed.notify_all()
            return job

    def attach_controller(
        self,
        job_id: str,
        *,
        stop: Callable[[], None] | None = None,
        cancel: Callable[[], None] | None = None,
    ) -> None:
        with self._lock:
            job = self._get_locked(job_id)
            if job.state in TERMINAL_STATES:
                raise JobStateError("Cannot attach a controller to a terminal job.")
            job._stop_callback = stop
            job._cancel_callback = cancel

    def request_stop(self, job_id: str) -> Job:
        callback: Callable[[], None] | None
        with self._changed:
            job = self._get_locked(job_id)
            if job.kind not in RECORD_KINDS:
                raise JobStateError("Only a recording job can be stopped.")
            if job.state == "stopping":
                return job
            if job.state != "running":
                raise JobStateError("Recording is not running.")
            self.transition(job_id, "stopping")
            callback = job._stop_callback
        if callback:
            try:
                callback()
            except Exception:
                with self._changed:
                    if job.state in ACTIVE_STATES:
                        self.transition(
                            job.id,
                            "failed",
                            error_code="STOP_FAILED",
                            error_message="The recording controller could not stop cleanly.",
                            retryable=True,
                        )
        return job

    def request_cancel(self, job_id: str) -> Job:
        callback: Callable[[], None] | None
        with self._changed:
            job = self._get_locked(job_id)
            if job.state == "cancelled":
                return job
            if job.state not in {"queued", "preparing", "running"}:
                raise JobStateError("Job cannot be cancelled in its current state.")
            if job.state == "running" and job.kind in RECORD_KINDS:
                raise JobStateError("Use Stop Recording to finalize an active recording.")
            callback = job._cancel_callback
            if job.kind in RECORD_KINDS:
                # Claim cancellation before releasing the lock so preparation
                # cannot publish a running state while the controller exits.
                self.transition(job_id, "cancelled")
        if callback:
            try:
                callback()
            except Exception:
                with self._changed:
                    if job.state in ACTIVE_STATES:
                        self.transition(
                            job.id,
                            "failed",
                            error_code="CANCEL_FAILED",
                            error_message="The job controller could not cancel cleanly.",
                            retryable=True,
                        )
                    return job
        with self._changed:
            if job.state == "cancelled":
                return job
            if job.state in TERMINAL_STATES:
                return job
            if job.state not in {"queued", "preparing", "running"}:
                raise JobStateError("Job cannot be cancelled in its current state.")
            self.transition(job_id, "cancelled")
            return job

    def shutdown(self, timeout: float = 5.0) -> bool:
        """Request cancellation/finalization, then wait a bounded interval."""

        with self._lock:
            active = [(job.id, job.kind, job.state) for job in self._jobs.values() if job.state in ACTIVE_STATES]
        for job_id, kind, state in active:
            try:
                if kind in RECORD_KINDS and state == "running":
                    self.request_stop(job_id)
                elif state in {"queued", "preparing"} or (
                    state == "running" and kind not in RECORD_KINDS
                ):
                    self.request_cancel(job_id)
            except JobError:
                # A worker may have advanced concurrently. The bounded wait
                # below observes its current state and handles any leftovers.
                pass

        deadline = time.monotonic() + max(0.0, timeout)
        with self._changed:
            while any(job.state in ACTIVE_STATES for job in self._jobs.values()):
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._changed.wait(remaining)
            leftovers = [job for job in self._jobs.values() if job.state in ACTIVE_STATES]
            for job in leftovers:
                self.transition(
                    job.id,
                    "failed",
                    error_code="SHUTDOWN_TIMEOUT",
                    error_message="The job did not stop before application shutdown.",
                    retryable=True,
                )
            return not leftovers

    def _find_duplicate(
        self, kind: str, media_id: str | None, item_id: str | None, digest: bytes | None,
    ) -> Job | None:
        for job in self._jobs.values():
            if job.state not in ACTIVE_STATES:
                continue
            if kind in RECORD_KINDS and job.kind in RECORD_KINDS:
                # Audio/video can be refined after probing. Both share one identity.
                if (job.media_id == media_id or (item_id and job.item_id == item_id)
                        or (digest and job._stream_digest == digest)):
                    return job
            elif media_id and job.kind == kind and job.media_id == media_id:
                return job
        return None

    def _enforce_limits(self, kind: str) -> None:
        active = [job for job in self._jobs.values() if job.state in ACTIVE_STATES]
        if kind == "download" and sum(job.kind == "download" for job in active) >= self.max_downloads:
            raise JobLimitError("At most two downloads can run at once.")
        if kind in RECORD_KINDS and sum(job.kind in RECORD_KINDS for job in active) >= self.max_recordings:
            raise JobLimitError(
                f"Live recording limit reached ({self.max_recordings}). Stop a recording before starting another."
            )
        if kind == "ffmpeg-install" and any(job.kind == "ffmpeg-install" for job in active):
            raise JobLimitError("An FFmpeg installation is already active.")

    def _prune_terminal_locked(self) -> None:
        while len(self._jobs) >= self.max_history:
            terminal_id = next(
                (job_id for job_id, job in self._jobs.items() if job.state in TERMINAL_STATES),
                None,
            )
            if terminal_id is None:
                raise JobLimitError("Job history is full of active jobs.")
            del self._jobs[terminal_id]

    def _get_locked(self, job_id: str) -> Job:
        try:
            return self._jobs[job_id]
        except KeyError:
            raise JobNotFoundError("Job was not found.") from None
