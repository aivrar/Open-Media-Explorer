"""One-touch bounded background pre-cache orchestrator for the Computer library."""
from __future__ import annotations

import os
import stat
import threading
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
from http import HTTPStatus

from worldmedia_computer_art import _CACHE_TYPES, _file_sources
from worldmedia_computer_waveform import DEFAULT_BUCKETS, MAX_WAVEFORM_DURATION, _disk_name
from worldmedia_security import ApiError

CACHE_DISABLED_MESSAGE = (
    "Enable 'Save caches' first so prepared artwork and waveforms can be saved on disk."
)
_SCAN_POLL_INTERVAL = 0.05
_YIELD_SECONDS = 0.005


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _safe_folder_label(value: object) -> str:
    """Return only a safe single-segment display name, never a full filesystem path."""
    if not isinstance(value, str):
        return ""
    text = value.strip()
    if not text:
        return ""
    if text[:8].lower() == "\\\\?\\unc\\":
        text = "\\\\" + text[8:]
    elif text.startswith("\\\\?\\"):
        text = text[4:]
    cleaned = text.rstrip("\\/")
    if not cleaned:
        return ""
    parts = [part for part in cleaned.replace("\\", "/").split("/") if part]
    if not parts:
        return ""
    if len(parts) == 1 and len(parts[0]) == 2 and parts[0][1] == ":":
        return ""
    if text.startswith("\\\\") and len(parts) <= 2:
        return ""
    label = parts[-1].strip()
    if not label or "\\" in label or "/" in label or ":" in label:
        return ""
    return label


def _format_scan_message(
    *,
    folders_done: int,
    folders_total: int,
    items_found: int,
    current_folder: str = "",
    scan_phase: str = "",
    files_read: int = 0,
    files_to_read: int = 0,
) -> str:
    if scan_phase == "reading" and files_to_read > 0:
        if folders_total > 1:
            return (
                f"Reading tags ({files_read:,} / {files_to_read:,} files across "
                f"{folders_total:,} folders)..."
            )
        return f"Reading tags ({files_read:,} / {files_to_read:,} files)..."

    item_word = "item" if items_found == 1 else "items"
    if folders_total > 1:
        if current_folder and folders_done < folders_total:
            active_index = folders_done + 1
            if items_found > 0:
                return (
                    f"Scanning folder {active_index:,} of {folders_total:,} "
                    f"({current_folder}) - {items_found:,} {item_word} found..."
                )
            return f"Scanning folder {active_index:,} of {folders_total:,} ({current_folder})..."
        done_clamped = min(folders_done, folders_total)
        if items_found > 0:
            return (
                f"Scanning local folders ({done_clamped:,} / {folders_total:,} folders, "
                f"{items_found:,} {item_word})..."
            )
        return f"Scanning local folders ({done_clamped:,} / {folders_total:,} folders)..."

    if folders_total == 1:
        if current_folder:
            if items_found > 0:
                return f"Scanning local folders ({current_folder}, {items_found:,} {item_word} found)..."
            return f"Scanning local folders ({current_folder})..."
        if items_found > 0:
            return f"Scanning local folders ({items_found:,} {item_word} found)..."
        return "Scanning local folders..."

    if items_found > 0:
        return f"Scanning local folders ({items_found:,} {item_word} found)..."
    return "Scanning local folders..."


def _done_summary(state: dict, *, extra_note: str = "") -> str:
    art_cached = int(state.get("art_cached", 0))
    wf_cached = int(state.get("waveforms_cached", 0))
    already = int(state.get("art_skipped", 0)) + int(state.get("waveforms_skipped", 0))
    thumb_word = "thumbnail" if art_cached == 1 else "thumbnails"
    wave_word = "waveform" if wf_cached == 1 else "waveforms"
    text = f"Ready -- cached {art_cached:,} {thumb_word} and {wf_cached:,} {wave_word}"
    if already > 0:
        text += f" ({already:,} already cached)"
    text += "."
    if extra_note:
        text = f"{text} {extra_note}"
    return text


class ComputerPrecache:
    """Sequential, cancellable pre-cache orchestrator: scan -> artwork -> waveforms."""

    def __init__(
        self,
        folders,
        art,
        waveform,
        *,
        cache_enabled=lambda: True,
        ffmpeg=None,
        workers: int = 2,
        clock=time.monotonic,
        yield_seconds: float = _YIELD_SECONDS,
        scan_poll_interval: float = _SCAN_POLL_INTERVAL,
    ) -> None:
        self._folders = folders
        self._art = art
        self._waveform = waveform
        self._cache_enabled = cache_enabled
        self._ffmpeg = ffmpeg if ffmpeg is not None else getattr(waveform, "_ffmpeg", lambda: None)
        self._workers = max(1, min(2, int(workers)))
        self._clock = clock
        self._yield_seconds = max(0.0, float(yield_seconds))
        self._scan_poll_interval = max(0.005, float(scan_poll_interval))
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self._closing = False
        self._state = self._initial_state()

    @staticmethod
    def _initial_state() -> dict:
        return {
            "running": False,
            "phase": "idle",
            "done": 0,
            "total": 0,
            "ffmpeg_ready": False,
            "scan_folders_done": 0,
            "scan_folders_total": 0,
            "scan_items_found": 0,
            "scan_current_folder": "",
            "scan_phase": "",
            "scan_files_read": 0,
            "scan_files_to_read": 0,
            "art_done": 0,
            "art_total": 0,
            "art_cached": 0,
            "art_skipped": 0,
            "art_failed": 0,
            "waveforms_done": 0,
            "waveforms_total": 0,
            "waveforms_cached": 0,
            "waveforms_skipped": 0,
            "waveforms_failed": 0,
            "message": "",
            "error": None,
            "finished_at": None,
        }

    def _check_ffmpeg(self) -> bool:
        try:
            return bool(self._ffmpeg())
        except Exception:
            return False

    def status(self) -> dict:
        with self._lock:
            snap = dict(self._state)
            check_idle = not snap["running"] and snap["phase"] == "idle"
        if check_idle:
            ready = self._check_ffmpeg()
            with self._lock:
                if not self._state["running"] and self._state["phase"] == "idle":
                    self._state["ffmpeg_ready"] = ready
                snap = dict(self._state)
        return snap

    def start(self) -> dict:
        ffmpeg_ready = self._check_ffmpeg()
        with self._lock:
            if self._closing:
                raise ApiError(
                    HTTPStatus.SERVICE_UNAVAILABLE,
                    "COMPUTER_PRECACHE_STOPPED",
                    "The app is closing.",
                    retryable=True,
                )
            if self._state["running"]:
                return dict(self._state)
            if not self._cache_enabled():
                raise ApiError(HTTPStatus.BAD_REQUEST, "CACHE_DISABLED", CACHE_DISABLED_MESSAGE)
            cancel = threading.Event()
            self._cancel = cancel
            self._state = {
                **self._initial_state(),
                "running": True,
                "phase": "scanning",
                "ffmpeg_ready": ffmpeg_ready,
                "message": "Scanning local folders...",
            }
            thread = threading.Thread(
                target=self._run,
                args=(cancel,),
                name="computer-precache",
                daemon=True,
            )
            self._thread = thread
            thread.start()
            return dict(self._state)

    def cancel(self) -> dict:
        with self._lock:
            if self._state["running"]:
                self._cancel.set()
                self._state["message"] = "Cancelling..."
            return dict(self._state)

    def close(self, timeout: float = 5.0) -> bool:
        with self._lock:
            self._closing = True
            self._cancel.set()
            thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=max(0.0, float(timeout)))
            return not thread.is_alive()
        return True

    shutdown = close

    def _update(self, **fields) -> None:
        with self._lock:
            self._state.update(fields)

    def _finish(self, phase: str, *, message: str = "", error: str | None = None) -> None:
        with self._lock:
            self._state.update(
                running=False,
                phase=phase,
                message=message,
                error=error,
                finished_at=_now(),
            )

    def _saved_folders(self) -> list[dict]:
        snapshot = getattr(self._folders, "_snapshot", None)
        if callable(snapshot):
            return list(snapshot())
        return list(self._folders.list())

    def _collect_items(self) -> tuple[list[tuple[dict, dict]], list[tuple[dict, dict]]]:
        library = self._folders.library
        offline = set(library.offline_roots()) if hasattr(library, "offline_roots") else set()
        snap = library.snapshot()
        available_ids = {
            folder["id"]
            for folder in snap.get("folders", ())
            if folder.get("available", True) and folder["id"] not in offline
        }
        folder_map: dict[str, dict | None] = {}
        art_items: list[tuple[dict, dict]] = []
        waveform_items: list[tuple[dict, dict]] = []

        for entry in snap.get("items", ()):
            folder_id = entry.get("folder")
            if not folder_id or folder_id in offline or folder_id not in available_ids:
                continue
            if entry.get("error"):
                continue
            if folder_id not in folder_map:
                folder_map[folder_id] = self._folders.saved_folder(folder_id)
            folder = folder_map[folder_id]
            if folder is None:
                continue
            if any(True for _ in _file_sources(entry)):
                art_items.append((entry, folder))
            if entry.get("kind") == "audio":
                duration = entry.get("duration")
                if not (isinstance(duration, (int, float)) and duration > MAX_WAVEFORM_DURATION):
                    waveform_items.append((entry, folder))
        return art_items, waveform_items

    def _art_is_cached(self, entry: dict, folder: dict) -> bool:
        cache_dir = getattr(self._art, "cache", None)
        fingerprint_fn = getattr(self._art, "_fingerprint", None)
        if cache_dir is None or fingerprint_fn is None:
            return False
        pointer_fn = getattr(self._art, "_pointer", None)
        for source, rel in _file_sources(entry):
            path = self._folders.allowed_path(folder, rel)
            if path is None:
                continue
            fp = fingerprint_fn(entry, source, rel, path, False, False)
            if fp is None:
                continue
            key = fp[0]
            for suffix in _CACHE_TYPES:
                target = cache_dir / (key + suffix)
                try:
                    info = os.stat(target)
                except OSError:
                    continue
                if stat.S_ISREG(info.st_mode) and info.st_size > 0:
                    if source == "sidecar" and callable(pointer_fn):
                        pointer = pointer_fn(entry, rel, False)
                        if pointer is None or not os.path.isfile(cache_dir / pointer[2]):
                            return False
                    return True
        return False

    def _waveform_is_cached(self, entry: dict, folder: dict) -> bool:
        disk_dir = getattr(self._waveform, "_disk", None)
        if disk_dir is None:
            return False
        path = self._folders.allowed_path(folder, entry["rel"])
        if path is None:
            return False
        try:
            info = os.stat(path)
        except OSError:
            return False
        if not stat.S_ISREG(info.st_mode) or info.st_size <= 0:
            return False
        key = (entry["id"], info.st_size, info.st_mtime_ns, DEFAULT_BUCKETS)
        target = disk_dir / _disk_name(key)
        try:
            cached_info = os.stat(target)
        except OSError:
            return False
        return stat.S_ISREG(cached_info.st_mode) and cached_info.st_size > 0

    def _sync_scan_status(self, scan_status: dict | None, *, fallback_folders_total: int) -> None:
        info = scan_status if isinstance(scan_status, dict) else {}
        raw_total = info.get("folders_total")
        folders_total = max(0, int(raw_total)) if isinstance(raw_total, int) and raw_total > 0 else max(0, int(fallback_folders_total))
        raw_done = info.get("folders_done")
        folders_done = max(0, int(raw_done)) if isinstance(raw_done, int) else 0
        raw_items = info.get("files_found")
        if not isinstance(raw_items, int):
            raw_items = info.get("items_found")
        if not isinstance(raw_items, int):
            raw_items = info.get("scanned_items")
        items_found = max(0, int(raw_items)) if isinstance(raw_items, int) else 0
        raw_folder = info.get("current_folder") or info.get("current_folder_name") or info.get("folder_title") or ""
        current_folder = _safe_folder_label(raw_folder)
        scan_phase = str(info.get("phase") or "")
        raw_read = info.get("files_read")
        files_read = max(0, int(raw_read)) if isinstance(raw_read, int) else 0
        raw_to_read = info.get("files_to_read")
        files_to_read = max(0, int(raw_to_read)) if isinstance(raw_to_read, int) else 0

        if scan_phase == "reading" and files_to_read > 0:
            done = min(files_read, files_to_read)
            total = files_to_read
        elif folders_total > 0:
            done = min(folders_done, folders_total)
            total = folders_total
        else:
            done = 0
            total = 0

        message = _format_scan_message(
            folders_done=folders_done,
            folders_total=folders_total,
            items_found=items_found,
            current_folder=current_folder,
            scan_phase=scan_phase,
            files_read=files_read,
            files_to_read=files_to_read,
        )
        self._update(
            scan_folders_done=folders_done,
            scan_folders_total=folders_total,
            scan_items_found=items_found,
            scan_current_folder=current_folder,
            scan_phase=scan_phase,
            scan_files_read=files_read,
            scan_files_to_read=files_to_read,
            done=done,
            total=total,
            message=message,
        )

    def _run(self, cancel: threading.Event) -> None:
        started_scan = False
        try:
            library = self._folders.library
            saved_folders = self._saved_folders()
            if not saved_folders:
                self._finish(
                    "done",
                    message="No saved local folders to prepare. Add folders in the Computer tab first.",
                )
                return
            if cancel.is_set():
                self._finish("cancelled", message="Library preparation cancelled.")
                return
            if not self._cache_enabled():
                self._finish("error", error=CACHE_DISABLED_MESSAGE, message=CACHE_DISABLED_MESSAGE)
                return

            scan_folders_total = len(saved_folders)
            self._update(
                phase="scanning",
                ffmpeg_ready=self._check_ffmpeg(),
                scan_folders_done=0,
                scan_folders_total=scan_folders_total,
                scan_items_found=0,
                scan_current_folder="",
                scan_phase="walking",
                scan_files_read=0,
                scan_files_to_read=0,
                done=0,
                total=scan_folders_total,
                message=_format_scan_message(
                    folders_done=0,
                    folders_total=scan_folders_total,
                    items_found=0,
                    current_folder="",
                    scan_phase="walking",
                ),
            )
            scan_status = library.start(manual=False)
            started_scan = True
            self._sync_scan_status(scan_status, fallback_folders_total=scan_folders_total)
            while scan_status.get("scanning"):
                if cancel.is_set():
                    if hasattr(library, "cancel"):
                        try:
                            library.cancel()
                        except Exception:
                            pass
                    self._finish("cancelled", message="Library preparation cancelled.")
                    return
                cancel.wait(self._scan_poll_interval)
                if cancel.is_set():
                    if hasattr(library, "cancel"):
                        try:
                            library.cancel()
                        except Exception:
                            pass
                    self._finish("cancelled", message="Library preparation cancelled.")
                    return
                scan_status = library.status()
                self._sync_scan_status(scan_status, fallback_folders_total=scan_folders_total)
            started_scan = False

            if cancel.is_set():
                self._finish("cancelled", message="Library preparation cancelled.")
                return

            art_items, waveform_items = self._collect_items()
            art_total = len(art_items)
            wf_total = len(waveform_items)
            total = art_total + wf_total
            self._update(
                art_total=art_total,
                waveforms_total=wf_total,
                done=0,
                total=total,
                scan_current_folder="",
            )

            if art_total:
                self._update(phase="artwork", message=f"Caching artwork (0 / {art_total:,})...")
                if not self._run_artwork_phase(art_items, cancel):
                    return

            if cancel.is_set():
                self._finish("cancelled", message="Library preparation cancelled.")
                return

            ffmpeg_missing_note = ""
            if wf_total:
                self._update(phase="waveforms", message=f"Building waveforms (0 / {wf_total:,})...")
                ok, ffmpeg_missing_note = self._run_waveform_phase(waveform_items, cancel)
                if not ok:
                    return

            if cancel.is_set():
                self._finish("cancelled", message="Library preparation cancelled.")
                return

            with self._lock:
                snapshot = dict(self._state)
            self._finish("done", message=_done_summary(snapshot, extra_note=ffmpeg_missing_note))
        except Exception as error:
            if cancel.is_set():
                self._finish("cancelled", message="Library preparation cancelled.")
            else:
                msg = str(error) or "Library preparation failed."
                self._finish("error", error=msg, message=msg)
        finally:
            if started_scan and cancel.is_set():
                try:
                    if hasattr(self._folders.library, "cancel"):
                        self._folders.library.cancel()
                except Exception:
                    pass

    def _run_artwork_phase(self, items: list[tuple[dict, dict]], cancel: threading.Event) -> bool:
        total = len(items)
        max_inflight = self._workers * 2

        def process_one(entry: dict, folder: dict) -> str:
            if cancel.is_set():
                return "cancelled"
            if self._art_is_cached(entry, folder):
                return "skipped"
            try:
                self._art.read(
                    self._folders,
                    entry["id"],
                    large=False,
                    client_gone=cancel.is_set,
                )
            except ConnectionAbortedError:
                return "cancelled"
            except Exception:
                return "cancelled" if cancel.is_set() else "failed"
            if self._yield_seconds > 0 and not cancel.is_set():
                cancel.wait(self._yield_seconds)
            return "cached"

        def record(outcome: str) -> None:
            if outcome == "cancelled":
                return
            with self._lock:
                self._state["art_done"] += 1
                self._state["done"] += 1
                if outcome == "cached":
                    self._state["art_cached"] += 1
                elif outcome == "skipped":
                    self._state["art_skipped"] += 1
                else:
                    self._state["art_failed"] += 1
                done = self._state["art_done"]
                self._state["message"] = f"Caching artwork ({done:,} / {total:,})..."

        pending_iter = iter(items)
        in_flight = set()
        with ThreadPoolExecutor(max_workers=self._workers, thread_name_prefix="precache-art") as pool:
            exhausted = False
            while True:
                if cancel.is_set():
                    self._finish("cancelled", message="Library preparation cancelled.")
                    return False
                if not self._cache_enabled():
                    self._finish("error", error=CACHE_DISABLED_MESSAGE, message=CACHE_DISABLED_MESSAGE)
                    return False
                while not exhausted and len(in_flight) < max_inflight and not cancel.is_set():
                    try:
                        entry, folder = next(pending_iter)
                    except StopIteration:
                        exhausted = True
                        break
                    if self._art_is_cached(entry, folder):
                        record("skipped")
                        continue
                    in_flight.add(pool.submit(process_one, entry, folder))
                if not in_flight:
                    break
                done_futs, in_flight = wait(in_flight, timeout=0.05, return_when=FIRST_COMPLETED)
                for fut in done_futs:
                    try:
                        outcome = fut.result()
                    except Exception:
                        outcome = "failed"
                    record(outcome)
        if cancel.is_set():
            self._finish("cancelled", message="Library preparation cancelled.")
            return False
        return True

    def _run_waveform_phase(
        self, items: list[tuple[dict, dict]], cancel: threading.Event
    ) -> tuple[bool, str]:
        total = len(items)
        ffmpeg_exe = self._ffmpeg()
        self._update(ffmpeg_ready=bool(ffmpeg_exe))
        if not ffmpeg_exe:
            uncached_skipped = 0
            for entry, folder in items:
                if cancel.is_set():
                    self._finish("cancelled", message="Library preparation cancelled.")
                    return False, ""
                if not self._waveform_is_cached(entry, folder):
                    uncached_skipped += 1
                with self._lock:
                    self._state["waveforms_done"] += 1
                    self._state["waveforms_skipped"] += 1
                    self._state["done"] += 1
            note = "FFmpeg is not installed; skipped uncached audio waveforms." if uncached_skipped else ""
            return True, note

        max_inflight = self._workers * 2

        def process_one(entry: dict, folder: dict) -> str:
            if cancel.is_set():
                return "cancelled"
            if self._waveform_is_cached(entry, folder):
                return "skipped"
            try:
                self._waveform.read(
                    self._folders,
                    entry["id"],
                    buckets=DEFAULT_BUCKETS,
                    client_gone=cancel.is_set,
                )
            except ConnectionAbortedError:
                return "cancelled"
            except Exception:
                return "cancelled" if cancel.is_set() else "failed"
            if self._yield_seconds > 0 and not cancel.is_set():
                cancel.wait(self._yield_seconds)
            return "cached"

        def record(outcome: str) -> None:
            if outcome == "cancelled":
                return
            with self._lock:
                self._state["waveforms_done"] += 1
                self._state["done"] += 1
                if outcome == "cached":
                    self._state["waveforms_cached"] += 1
                elif outcome == "skipped":
                    self._state["waveforms_skipped"] += 1
                else:
                    self._state["waveforms_failed"] += 1
                done = self._state["waveforms_done"]
                self._state["message"] = f"Building waveforms ({done:,} / {total:,})..."

        pending_iter = iter(items)
        in_flight = set()
        with ThreadPoolExecutor(max_workers=self._workers, thread_name_prefix="precache-wave") as pool:
            exhausted = False
            while True:
                if cancel.is_set():
                    self._finish("cancelled", message="Library preparation cancelled.")
                    return False, ""
                if not self._cache_enabled():
                    self._finish("error", error=CACHE_DISABLED_MESSAGE, message=CACHE_DISABLED_MESSAGE)
                    return False, ""
                while not exhausted and len(in_flight) < max_inflight and not cancel.is_set():
                    try:
                        entry, folder = next(pending_iter)
                    except StopIteration:
                        exhausted = True
                        break
                    if self._waveform_is_cached(entry, folder):
                        record("skipped")
                        continue
                    in_flight.add(pool.submit(process_one, entry, folder))
                if not in_flight:
                    break
                done_futs, in_flight = wait(in_flight, timeout=0.05, return_when=FIRST_COMPLETED)
                for fut in done_futs:
                    try:
                        outcome = fut.result()
                    except Exception:
                        outcome = "failed"
                    record(outcome)
        if cancel.is_set():
            self._finish("cancelled", message="Library preparation cancelled.")
            return False, ""
        return True, ""
