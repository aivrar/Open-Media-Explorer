"""Fast, read-only audio waveform peak extraction for local Computer files."""
from __future__ import annotations

import array
import hashlib
import json
import math
import os
import re
import stat
import subprocess
import sys
import tempfile
import threading
import time
from collections import OrderedDict
from http import HTTPStatus
from pathlib import Path

from worldmedia_computer_art import _ordinary_path, _stderr_reader
from worldmedia_computer_probe import _FORMATS
from worldmedia_computer_video import _launch
from worldmedia_ffmpeg import ffmpeg_lease
from worldmedia_security import ApiError

WAVEFORM_ROUTE = "/api/v1/computer/waveform/"
DEFAULT_BUCKETS = 120
MAX_WAVEFORM_DURATION = 3600.0
_CACHE_LIMIT = 128
_TIMEOUT_SECONDS = 12.0
_MAX_PCM_BYTES = 8 * 1024 * 1024
_READ_CHUNK = 65536
_DISK_VERSION = 1
_DISK_MAX_BYTES = 64 * 1024
_DISK_FILE = re.compile(r"[0-9a-f]{64}\.json")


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


@ffmpeg_lease()
def _extract_pcm(
    executable: str,
    path: str,
    sample_rate: int,
    cancel: threading.Event,
    client_gone,
    active_processes=None,
) -> bytes | None:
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
        stdout = process.stdout
        assert stdout is not None
        if active_processes is not None:
            active_processes(process, True)
        read_done = threading.Event()
        buf_lock = threading.Lock()

        def read_stdout() -> None:
            try:
                while not cancel.is_set() and not client_gone():
                    chunk = stdout.read(_READ_CHUNK)
                    if not chunk:
                        break
                    with buf_lock:
                        buf.extend(chunk)
                        if len(buf) >= _MAX_PCM_BYTES:
                            break
            except (OSError, ValueError):
                pass
            finally:
                read_done.set()

        out_reader = threading.Thread(target=read_stdout, daemon=True)
        out_reader.start()
        try:
            while not read_done.wait(0.05):
                if cancel.is_set() or client_gone() or time.monotonic() > deadline:
                    try:
                        process.kill()
                    except ProcessLookupError:
                        pass
                    return None
            if cancel.is_set() or client_gone():
                return None
            with buf_lock:
                data = bytes(buf)
            if len(data) >= _MAX_PCM_BYTES:
                return data
            remaining = max(0.05, deadline - time.monotonic())
            rc = process.wait(timeout=remaining)
            if rc != 0 and not data:
                return None
            return data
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
            out_reader.join(timeout=1)
            if err_reader.ident is not None:
                err_reader.join(timeout=1)
            if active_processes is not None:
                active_processes(process, False)


def _disk_name(key: tuple[str, int, int, int]) -> str:
    fields = [*key, _DISK_VERSION]
    return hashlib.sha256(json.dumps(fields).encode("ascii")).hexdigest() + ".json"


def _valid_peaks(value, buckets: int) -> list[float] | None:
    if not isinstance(value, list) or len(value) != buckets:
        return None
    peaks = []
    for item in value:
        if type(item) not in (int, float) or not 0 <= item <= 1:
            return None
        peaks.append(float(item))
    return peaks


class ComputerWaveform:
    """Waveform peak extractor for approved Computer files: a bounded RAM LRU, then small JSON files on disk."""

    def __init__(self, *, ffmpeg=lambda: None, max_running: int = 2, cache: Path | None = None,
                 cache_enabled=lambda: True):
        self._ffmpeg = ffmpeg
        self._disk = Path(cache) if cache is not None else None
        self._cache_enabled = cache_enabled
        self._generation = 0
        self._cancel = threading.Event()
        self._lock = threading.Lock()
        self._cache: OrderedDict[tuple[str, int, int, int], list[float]] = OrderedDict()
        self._slots = threading.Semaphore(max(1, max_running))
        self._active_processes: set = set()

    def _track_process(self, process, active: bool) -> None:
        with self._lock:
            if active:
                self._active_processes.add(process)
            else:
                self._active_processes.discard(process)

    def shutdown(self, timeout: float = 2.0) -> bool:
        self._cancel.set()
        with self._lock:
            self._cache.clear()
            procs = list(self._active_processes)
        deadline = time.monotonic() + max(0.2, float(timeout))
        all_stopped = True
        for proc in procs:
            try:
                if proc.poll() is None:
                    proc.kill()
            except Exception:
                pass
        for proc in procs:
            remaining = max(0.05, deadline - time.monotonic())
            try:
                proc.wait(timeout=remaining)
            except Exception:
                all_stopped = False
        return all_stopped

    def purge(self) -> None:
        """Forget the in-memory waveforms; one being made now is not kept."""
        with self._lock:
            self._generation += 1
            self._cache.clear()

    def clear(self) -> int:
        """Forget every waveform, in memory and on disk. Returns the number of files removed."""
        self.purge()
        removed = 0
        if self._disk is None:
            return removed
        try:
            with os.scandir(self._disk) as entries:
                for item in entries:
                    if not _DISK_FILE.fullmatch(item.name):
                        continue
                    try:
                        if item.is_file(follow_symlinks=False):
                            os.unlink(item.path)
                            removed += 1
                    except OSError:
                        pass
        except OSError:
            pass
        return removed

    def _remember(self, key, peaks: list[float]) -> None:
        with self._lock:
            self._cache[key] = peaks
            self._cache.move_to_end(key)
            while len(self._cache) > _CACHE_LIMIT:
                self._cache.popitem(last=False)

    def _disk_read(self, key) -> list[float] | None:
        if self._disk is None:
            return None
        try:
            with open(self._disk / _disk_name(key), "rb") as handle:
                raw = handle.read(_DISK_MAX_BYTES + 1)
            if len(raw) > _DISK_MAX_BYTES:
                return None
            data = json.loads(raw.decode("ascii"))
        except (OSError, ValueError, RecursionError):
            return None
        if not isinstance(data, dict) or data.get("version") != _DISK_VERSION:
            return None
        return _valid_peaks(data.get("peaks"), key[3])

    def _disk_write(self, key, peaks: list[float], generation: int) -> None:
        if self._disk is None or not self._cache_enabled():
            return
        with self._lock:
            if generation != self._generation or self._cancel.is_set():
                return
        temporary = None
        try:
            self._disk.mkdir(parents=True, exist_ok=True)
            fd, temporary = tempfile.mkstemp(prefix="wave-", suffix=".tmp", dir=self._disk)
            with os.fdopen(fd, "wb") as handle:
                handle.write(json.dumps({"version": _DISK_VERSION, "peaks": peaks}).encode("ascii"))
            with self._lock:
                if generation == self._generation and not self._cancel.is_set():
                    os.replace(temporary, self._disk / _disk_name(key))
                    temporary = None
        except OSError:
            pass
        finally:
            if temporary is not None:
                try:
                    os.unlink(temporary)
                except OSError:
                    pass

    def read(self, folders, identity: str, *, buckets: int = DEFAULT_BUCKETS, client_gone=lambda: False,
             require_disk: bool = False) -> list[float]:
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
            generation = self._generation
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
        if cached is not None:
            if require_disk and self._disk_read(key) is None:
                self._disk_write(key, cached, generation)
            return cached
        stored = self._disk_read(key)
        if stored is not None:
            self._remember(key, stored)
            return stored

        executable = self._ffmpeg()
        if not executable:
            raise _no_waveform()

        sample_rate = 400 if (isinstance(duration, (int, float)) and duration > 600) else 1000
        acquired = self._slots.acquire(timeout=4.0)
        if not acquired:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_WAVEFORM_BUSY", "Waveform busy.", retryable=True)
        try:
            if self._cancel.is_set():
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_WAVEFORM_STOPPED", "The app is closing.", retryable=True)
            with self._lock:
                cached = self._cache.get(key)
                if cached is not None:
                    self._cache.move_to_end(key)
                    return cached
            rechecked = folders.allowed_path(folder, entry["rel"])
            if rechecked is None:
                raise _no_waveform()
            raw = _extract_pcm(executable, rechecked, sample_rate, self._cancel, client_gone, active_processes=self._track_process)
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
            current = generation == self._generation
        if current:
            self._remember(key, peaks)
            self._disk_write(key, peaks, generation)
        return peaks
