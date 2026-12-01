"""Fast, read-only audio waveform peak extraction for local Computer files."""
from __future__ import annotations

import array
import math
import os
import stat
import subprocess
import sys
import threading
import time
from collections import OrderedDict
from http import HTTPStatus

from worldmedia_computer_art import _ordinary_path, _stderr_reader
from worldmedia_computer_probe import _FORMATS
from worldmedia_computer_video import _launch
from worldmedia_security import ApiError

WAVEFORM_ROUTE = "/api/v1/computer/waveform/"
DEFAULT_BUCKETS = 120
MAX_WAVEFORM_DURATION = 3600.0
_CACHE_LIMIT = 128
_TIMEOUT_SECONDS = 12.0
_MAX_PCM_BYTES = 8 * 1024 * 1024
_READ_CHUNK = 65536


def _no_waveform() -> ApiError:
    return ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_WAVEFORM_NOT_FOUND", "Waveform is unavailable for this file.")


def peaks_from_pcm(raw: bytes, buckets: int = DEFAULT_BUCKETS) -> list[float]:
    """Compute normalized perceptual bar heights (0.08..1.00) from mono s16le PCM."""
    count = len(raw) // 2
    if count <= 0 or buckets <= 0:
        return []
    samples = array.array("h")
    samples.frombytes(raw[:count * 2])
    if sys.byteorder != "little":
        samples.byteswap()
    bars = min(buckets, count)
    step = count / bars
    raw_levels: list[float] = []
    for index in range(bars):
        start = int(index * step)
        end = max(start + 1, min(count, int((index + 1) * step)))
        peak = 0
        sq_sum = 0.0
        n = end - start
        for s in samples[start:end]:
            a = -s if s < 0 else s
            if a > peak:
                peak = a
            sq_sum += s * s
        rms = math.sqrt(sq_sum / n) / 32768.0
        pk = peak / 32768.0
        raw_levels.append(0.65 * rms + 0.35 * pk)
    top = max(raw_levels) if raw_levels else 0.0
    if top <= 1e-6:
        return [0.08] * buckets
    # Normalize against near-max so one isolated transient doesn't flatten the track.
    ordered = sorted(raw_levels)
    ref = max(ordered[int(len(ordered) * 0.96)], top * 0.72, 1e-6)
    shaped = [round(max(0.08, min(1.0, (min(1.0, v / ref) ** 0.72))), 3) for v in raw_levels]
    if len(shaped) < buckets:
        # Stretch very short clips evenly across the requested bar count.
        out = [shaped[min(len(shaped) - 1, int(i * len(shaped) / buckets))] for i in range(buckets)]
        return out
    return shaped


def _extract_pcm(executable: str, path: str, sample_rate: int, cancel: threading.Event, client_gone) -> bytes | None:
    if cancel.is_set() or client_gone():
        return None
    ordinary = _ordinary_path(path)
    source = ordinary if len(ordinary.encode("utf-16-le", errors="surrogatepass")) < 260 * 2 else path
    command = [
        executable, "-nostdin", "-hide_banner", "-v", "error", "-threads", "1",
        "-protocol_whitelist", "file", "-format_whitelist", _FORMATS,
        "-i", source, "-vn", "-sn", "-dn", "-ac", "1", "-ar", str(sample_rate),
        "-f", "s16le", "pipe:1",
    ]
    deadline = time.monotonic() + _TIMEOUT_SECONDS
    buf = bytearray()
    with _launch(command, stdout=subprocess.PIPE) as process:
        _tail, err_reader = _stderr_reader(process)
        err_reader.start()
        try:
            stdout = process.stdout
            assert stdout is not None
            while not cancel.is_set() and not client_gone():
                if time.monotonic() > deadline:
                    return None
                chunk = stdout.read(_READ_CHUNK)
                if not chunk:
                    break
                buf.extend(chunk)
                if len(buf) >= _MAX_PCM_BYTES:
                    break
            if cancel.is_set() or client_gone():
                return None
            if len(buf) >= _MAX_PCM_BYTES:
                return bytes(buf)
            remaining = max(0.05, deadline - time.monotonic())
            rc = process.wait(timeout=remaining)
            if rc != 0 and not buf:
                return None
            return bytes(buf)
        except subprocess.TimeoutExpired:
            return None
        finally:
            if process.poll() is None:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass
            try:
                process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                pass
            if err_reader.ident is not None:
                err_reader.join(timeout=1)


class ComputerWaveform:
    """In-memory bounded LRU waveform peak extractor for approved Computer files."""

    def __init__(self, *, ffmpeg=lambda: None, max_running: int = 2):
        self._ffmpeg = ffmpeg
        self._cancel = threading.Event()
        self._lock = threading.Lock()
        self._cache: OrderedDict[tuple[str, int, int, int], list[float]] = OrderedDict()
        self._slots = threading.Semaphore(max(1, max_running))

    def shutdown(self, timeout: float = 2.0) -> bool:
        self._cancel.set()
        with self._lock:
            self._cache.clear()
        return True

    def purge(self) -> None:
        with self._lock:
            self._cache.clear()

    def read(self, folders, identity: str, *, buckets: int = DEFAULT_BUCKETS, client_gone=lambda: False) -> list[float]:
        if self._cancel.is_set():
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_WAVEFORM_STOPPED", "The app is closing.", retryable=True)
        result = folders.library.entry_with_folder(identity)
        if result is None:
            raise _no_waveform()
        entry, folder = result
        if entry.get("error"):
            raise _no_waveform()
        duration = entry.get("duration")
        if isinstance(duration, (int, float)) and duration > MAX_WAVEFORM_DURATION:
            raise _no_waveform()
        path = folders.allowed_path(folder, entry["rel"])
        if path is None:
            raise _no_waveform()
        try:
            info = os.stat(path)
        except OSError:
            raise _no_waveform() from None
        if not stat.S_ISREG(info.st_mode) or info.st_size <= 0:
            raise _no_waveform()

        key = (entry["id"], info.st_size, info.st_mtime_ns, buckets)
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached

        executable = self._ffmpeg()
        if not executable:
            raise _no_waveform()

        sample_rate = 400 if (isinstance(duration, (int, float)) and duration > 600) else 1000
        acquired = self._slots.acquire(timeout=4.0)
        if not acquired:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_WAVEFORM_BUSY", "Waveform busy.", retryable=True)
        try:
            with self._lock:
                cached = self._cache.get(key)
                if cached is not None:
                    self._cache.move_to_end(key)
                    return cached
            raw = _extract_pcm(executable, path, sample_rate, self._cancel, client_gone)
        finally:
            self._slots.release()

        if self._cancel.is_set():
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_WAVEFORM_STOPPED", "The app is closing.", retryable=True)
        if client_gone():
            raise ConnectionAbortedError()
        if not raw:
            raise _no_waveform()

        peaks = peaks_from_pcm(raw, buckets=buckets)
        if not peaks:
            raise _no_waveform()
        with self._lock:
            self._cache[key] = peaks
            self._cache.move_to_end(key)
            while len(self._cache) > _CACHE_LIMIT:
                self._cache.popitem(last=False)
        return peaks
