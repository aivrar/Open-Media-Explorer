"""One-touch bounded background pre-cache orchestrator for the Computer library."""
from __future__ import annotations

import hashlib
import json
import os
import stat
import threading
import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
from http import HTTPStatus
from pathlib import Path

from worldmedia_computer_art import _CACHE_TYPES, _file_sources
from worldmedia_computer_waveform import DEFAULT_BUCKETS, MAX_WAVEFORM_DURATION
from worldmedia_runtime import _atomic_write_json
from worldmedia_security import ApiError

CACHE_DISABLED_MESSAGE = (
    "Enable 'Save caches' first so prepared artwork and waveforms can be saved on disk."
)
_SCAN_POLL_INTERVAL = 0.05
_YIELD_SECONDS = 0.005
_CHECKPOINT_VERSION = 1
_CHECKPOINT_NAME = "precache_state.json"
_DIGEST_KIND = "content-v2"
_CANCEL_MESSAGE = "Library preparation cancelled."
_CANCEL_SAVED_MESSAGE = (
    "Library preparation cancelled. Completed steps are saved -- click Resume to continue."
)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _is_ephemeral_path(path: Path) -> bool:
    """PyInstaller unpacks each launch into a fresh _MEI* directory."""
    try:
        parts = path.parts
    except (TypeError, ValueError):
        return True
    return any(part.upper().startswith("_MEI") for part in parts)


def _durable_checkpoint_path(path: Path) -> Path | None:
    """Keep the checkpoint beside user data, never inside a wiped cache or _MEI temp dir."""
    try:
        resolved = Path(path)
    except (TypeError, ValueError):
        return None
    if _is_ephemeral_path(resolved):
        return None
    cursor = resolved.parent
    seen: set[Path] = set()
    while cursor not in seen:
        seen.add(cursor)
        if cursor.name.lower() == "cache":
            resolved = cursor.parent / _CHECKPOINT_NAME
            break
        parent = cursor.parent
        if parent == cursor:
            break
        cursor = parent
    if _is_ephemeral_path(resolved):
        return None
    return resolved


def _content_number(value: object):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value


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
    failed = state.get("art_failed", 0) + state.get("waveforms_failed", 0)
    if failed:
        text = f"{failed:,} cache operations failed. Click Resume to retry."
    if extra_note:
        text = f"{text} {extra_note}"
    return text


class ComputerPrecache:
    """Sequential, cancellable pre-cache orchestrator: MPV -> scan -> artwork -> waveforms."""

    def __init__(
        self,
        folders,
        art,
        waveform,
        *,
        cache_enabled=lambda: True,
        ffmpeg=None,
        mpv=None,
        mpv_destination="portable",
        workers: int = 2,
        clock=time.monotonic,
        yield_seconds: float = _YIELD_SECONDS,
        scan_poll_interval: float = _SCAN_POLL_INTERVAL,
        state_path=None,
    ) -> None:
        self._folders = folders
        self._art = art
        self._waveform = waveform
        self._cache_enabled = cache_enabled
        self._ffmpeg = ffmpeg if ffmpeg is not None else getattr(waveform, "_ffmpeg", lambda: None)
        self._mpv = mpv
        self._mpv_destination = mpv_destination
        self._workers = max(1, min(2, int(workers)))
        self._clock = clock
        self._yield_seconds = max(0.0, float(yield_seconds))
        self._scan_poll_interval = max(0.005, float(scan_poll_interval))
        self._state_path = self._resolve_state_path(art, state_path)
        self._lock = threading.RLock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self._closing = False
        self._fingerprint: dict = {}
        self._digest_version = None
        self._cached_fingerprint = None
        self._checkpoint_dirty = False
        self._art_count = 0
        self._state = self._initial_state()
        self._load_checkpoint()

    @staticmethod
    def _resolve_state_path(art, state_path) -> Path | None:
        if state_path is not None:
            try:
                candidate = Path(state_path)
            except (TypeError, ValueError):
                return None
        else:
            cache_dir = getattr(art, "cache", None)
            if cache_dir is None:
                return None
            try:
                candidate = Path(cache_dir).parent / _CHECKPOINT_NAME
            except (TypeError, ValueError):
                return None
        return _durable_checkpoint_path(candidate)

    @staticmethod
    def _initial_state() -> dict:
        return {
            "running": False,
            "phase": "idle",
            "done": 0,
            "total": 0,
            "ffmpeg_ready": False,
            "mpv_ready": False,
            "mpv_progress": 0.0,
            "mpv_error": False,
            "scan_completed": False,
            "artwork_completed": False,
            "waveforms_completed": False,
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

    def _cache_is_enabled(self) -> bool:
        try:
            return bool(self._cache_enabled())
        except Exception:
            return False

    def _library_fingerprint(self) -> dict | None:
        # Identity is the saved folder ids plus each item's id, size and mtime.
        # Revision, generation, availability, art version and the app version
        # change across a restart or an update and must not wipe a checkpoint.
        try:
            library = self._folders.library
            library_status = library.status()
        except Exception:
            return None
        if not isinstance(library_status, dict) or library_status.get("scanning") or library_status.get("loading"):
            return None
        try:
            version = (library_status.get("generation"), library_status.get("revision"))
            if None not in version and version == self._digest_version:
                # The folder store can change before the next scan. Checking its
                # saved IDs does not probe disconnected drives like snapshot().
                ids = sorted(folder["id"] for folder in self._saved_folders())
                if ids == self._cached_fingerprint["folder_ids"]:
                    return self._cached_fingerprint
            snap = library.snapshot()
        except Exception:
            return None
        if not isinstance(snap, dict) or snap.get("unchanged") or snap.get("delta"):
            return None
        # snapshot() waits for load() and publishes immutable rows per revision.
        # Use the version on the snapshot itself, not the earlier status poll.
        version = (snap.get("generation"), snap.get("revision"))
        if None not in version and version == self._digest_version:
            return self._cached_fingerprint
        folders = snap.get("folders")
        items = snap.get("items")
        if not isinstance(folders, list) or not isinstance(items, list):
            return None
        # A scan may have started while snapshot() resolved the saved roots.
        if library.status().get("scanning"):
            return None
        if not folders and self._fingerprint.get("folder_ids"):
            # The display snapshot tolerates folder-store I/O errors as empty.
            # Only a confirmed empty store can retire the previous checkpoint.
            try:
                if self._saved_folders():
                    return None
            except OSError:
                return None
        folder_ids = sorted({
            str(folder.get("id")) for folder in folders
            if isinstance(folder, dict) and isinstance(folder.get("id"), str) and folder.get("id")
        })
        rows = []
        for item in items:
            if not isinstance(item, dict):
                continue
            identity = item.get("id")
            if not isinstance(identity, str) or not identity:
                continue
            rows.append([identity, _content_number(item.get("size")), _content_number(item.get("mtime"))])
        rows.sort(key=lambda row: row[0])
        payload = json.dumps([folder_ids, rows], separators=(",", ":"), ensure_ascii=True)
        digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        self._cached_fingerprint = {"folder_ids": folder_ids, "digest": digest, "digest_kind": _DIGEST_KIND}
        self._digest_version = version
        return self._cached_fingerprint

    def _load_checkpoint(self) -> None:
        if self._state_path is None:
            return
        try:
            data = json.loads(self._state_path.read_text(encoding="utf-8"))
        except (OSError, ValueError, RecursionError):
            return
        if not isinstance(data, dict) or data.get("version") != _CHECKPOINT_VERSION:
            return
        ids, digest = data.get("folder_ids"), data.get("digest")
        if (not isinstance(ids, list) or not all(isinstance(key, str) for key in ids)
                or not isinstance(digest, str) or len(digest) != 64):
            return
        if any(char not in "0123456789abcdefABCDEF" for char in digest):
            return
        kind = data.get("digest_kind")
        if kind not in (None, "legacy", _DIGEST_KIND):
            return
        with self._lock:
            self._fingerprint = {
                "folder_ids": ids,
                "digest": digest,
                "digest_kind": kind if kind == _DIGEST_KIND else "legacy",
            }
            self._state["mpv_ready"] = data.get("mpv_ready") is True
            count = data.get("art_count")
            self._art_count = count if isinstance(count, int) and count >= 0 else 0
            for key in ("scan_completed", "artwork_completed", "waveforms_completed"):
                self._state[key] = bool(ids) and data.get("scan_completed") is True and data.get(key) is True

    def _save_checkpoint(self) -> None:
        # Callers hold the lock through replace so older flags cannot win a race.
        if self._state_path is None:
            return
        digest = self._fingerprint.get("digest") or ""
        if not isinstance(digest, str) or len(digest) != 64:
            return
        payload = {key: self._state[key] for key in
                   ("scan_completed", "artwork_completed", "waveforms_completed")}
        payload.update(version=_CHECKPOINT_VERSION, mpv_ready=self._state["mpv_ready"], art_count=self._art_count,
                       folder_ids=self._fingerprint.get("folder_ids", []),
                       digest=digest, digest_kind=self._fingerprint["digest_kind"])
        self._checkpoint_dirty = True
        _atomic_write_json(self._state_path, payload)
        self._checkpoint_dirty = False

    @staticmethod
    def _sorted_folder_ids(ids) -> list[str]:
        found = []
        seen = set()
        for item in ids or []:
            if isinstance(item, str) and item and item not in seen:
                seen.add(item)
                found.append(item)
        return sorted(found)

    def _sync_fingerprint(self, fingerprint: dict | None) -> None:
        if not fingerprint:
            return
        previous = self._fingerprint
        stored = previous.get("digest")
        had = isinstance(stored, str) and len(stored) == 64
        same_folders = self._sorted_folder_ids(previous.get("folder_ids")) == fingerprint["folder_ids"]
        # A checkpoint written before the content digest used revision and
        # artwork fields. Adopting it on the same folders keeps completed steps
        # across the update that introduces this digest.
        if had and previous.get("digest_kind") != _DIGEST_KIND and same_folders:
            self._fingerprint = fingerprint
            self._save_checkpoint()
            return
        folders_changed = had and not same_folders
        files_changed = had and previous.get("digest_kind") == _DIGEST_KIND and stored != fingerprint["digest"]
        self._fingerprint = fingerprint
        if not had or not (folders_changed or files_changed):
            return
        if folders_changed:
            self._state["scan_completed"] = False
            self._state["artwork_completed"] = False
            self._state["waveforms_completed"] = False
        elif files_changed:
            self._state["artwork_completed"] = False
            self._state["waveforms_completed"] = False
        if self._state["phase"] == "done":
            self._state.update(phase="idle", message="")
        if self._state_path and self._state_path.exists():
            self._save_checkpoint()

    def _mark_step(self, name: str) -> None:
        with self._lock:
            if self._cancel.is_set():
                return
            self._state[name] = True
            if name == "artwork_completed":
                self._art_count = self._state["art_total"]
            self._save_checkpoint()

    def _cancel_message(self) -> str:
        with self._lock:
            saved = bool(
                self._state.get("scan_completed")
                or self._state.get("artwork_completed")
                or self._state.get("waveforms_completed")
            )
        return _CANCEL_SAVED_MESSAGE if saved else _CANCEL_MESSAGE

    def _finish_cancelled(self) -> None:
        self._finish("cancelled", message=self._cancel_message())

    def invalidate_caches(self, *, artwork: bool = False, waveforms: bool = False) -> None:
        """Drop persisted completion flags when the matching on-disk cache is cleared."""
        with self._lock:
            if self._state["running"] and (artwork or waveforms):
                self._cancel.set()
            changed = False
            if artwork and self._state["artwork_completed"]:
                self._state["artwork_completed"] = False
                changed = True
            if waveforms and self._state["waveforms_completed"]:
                self._state["waveforms_completed"] = False
                changed = True
            if changed:
                if not self._state["running"]:
                    self._state.update(phase="idle", message="", error=None)
                self._save_checkpoint()

    def status(self) -> dict:
        with self._lock:
            if not self._state["running"]:
                self._state["ffmpeg_ready"] = self._check_ffmpeg()
                if self._mpv is not None:
                    self._state["mpv_ready"] = self._mpv.status()["state"] == "ready"
                self._sync_fingerprint(self._library_fingerprint())
                if self._checkpoint_dirty:
                    self._save_checkpoint()
            return dict(self._state)

    def start(self) -> dict:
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
            ffmpeg_ready = self._check_ffmpeg()
            fingerprint = self._library_fingerprint()
            self._sync_fingerprint(fingerprint)
            mpv_ready = self._mpv is not None and self._mpv.status()["state"] == "ready"
            install_mpv = self._mpv is not None and not mpv_ready
            # An older complete library can add just MPV. An intentional rerun
            # with all tools installed still verifies the library as before.
            force_rescan = not install_mpv and all(self._state[key] for key in
                               ("scan_completed", "artwork_completed", "waveforms_completed"))
            skip_scan = fingerprint is not None and self._state["scan_completed"] and not force_rescan
            skip_artwork = skip_scan and self._state["artwork_completed"]
            if install_mpv:
                phase, message = "mpv", "Installing MPV..."
            elif not skip_scan:
                phase, message = "scanning", "Scanning local folders..."
            elif not skip_artwork:
                phase, message = "artwork", "Caching artwork..."
            else:
                phase, message = "waveforms", "Building waveforms..."
            cancel = threading.Event()
            self._cancel = cancel
            self._state = {
                **self._initial_state(),
                "running": True,
                "phase": phase,
                "ffmpeg_ready": ffmpeg_ready,
                "mpv_ready": mpv_ready,
                "scan_completed": bool(self._state.get("scan_completed")),
                "artwork_completed": bool(self._state.get("artwork_completed")),
                "waveforms_completed": bool(self._state.get("waveforms_completed")),
                "message": message,
            }
            thread = threading.Thread(
                target=self._run,
                args=(cancel, skip_scan, skip_artwork, skip_scan and self._state["waveforms_completed"]),
                name="computer-precache",
                daemon=True,
            )
            self._thread = thread
            try:
                thread.start()
            except RuntimeError:
                self._state["running"] = False
                self._thread = None
                raise
            return dict(self._state)

    def cancel(self) -> dict:
        with self._lock:
            if self._state["running"]:
                self._cancel.set()
                self._state["message"] = "Cancelling..."
            return dict(self._state)

    def close(self, timeout: float = 5.0) -> bool:
        deadline = time.monotonic() + max(0.0, float(timeout))
        if not self._lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
            self._cancel.set()
            return False
        try:
            self._closing = True
            self._cancel.set()
            thread = self._thread
        finally:
            self._lock.release()
        if thread is not None and thread.is_alive():
            thread.join(timeout=max(0.0, deadline - time.monotonic()))
            return not thread.is_alive()
        return True

    shutdown = close

    def _update(self, **fields) -> None:
        with self._lock:
            self._state.update(fields)

    def _finish(self, phase: str, *, message: str = "", error: str | None = None) -> None:
        with self._lock:
            self._state.update(
                phase=phase,
                message=message,
                error=error,
                finished_at=_now(),
            )

    def _saved_folders(self) -> list[dict]:
        snapshot = getattr(self._folders, "_snapshot", None)
        if callable(snapshot):
            return [root for root in snapshot(strict=True) if root.get("enabled", True)]
        return [root for root in self._folders.list() if root.get("enabled", True)]

    def _collect_items(self, *, skip_artwork=False) -> tuple[list[tuple[dict, dict]], list[tuple[dict, dict]], bool]:
        library = self._folders.library
        offline = set(library.offline_roots()) if hasattr(library, "offline_roots") else set()
        snap = library.snapshot()
        available_ids = {
            folder["id"]
            for folder in snap.get("folders", ())
            if folder.get("enabled", True) and folder.get("available", True) and folder["id"] not in offline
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
            if not skip_artwork and any(True for _ in _file_sources(entry)):
                art_items.append((entry, folder))
            if entry.get("kind") == "audio":
                duration = entry.get("duration")
                if not (isinstance(duration, (int, float)) and duration > MAX_WAVEFORM_DURATION):
                    waveform_items.append((entry, folder))
        deferred = any(folder.get("enabled", True) and folder["id"] not in available_ids
                       for folder in snap.get("folders", ()))
        return art_items, waveform_items, deferred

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
        return self._waveform._disk_read(key) is not None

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

    def _record_skipped_phase(self, *, art_total: int = 0, wf_total: int = 0, artwork: bool = False, waveforms: bool = False) -> None:
        fields: dict = {"scan_current_folder": ""}
        if artwork:
            fields.update(
                art_total=art_total,
                art_done=art_total,
                art_skipped=art_total,
                art_cached=0,
                art_failed=0,
            )
        if waveforms:
            fields.update(
                waveforms_total=wf_total,
                waveforms_done=wf_total,
                waveforms_skipped=wf_total,
                waveforms_cached=0,
                waveforms_failed=0,
            )
        with self._lock:
            if artwork:
                self._state["done"] = max(int(self._state.get("done") or 0), art_total)
            if waveforms:
                self._state["done"] = art_total + wf_total
            if "total" in self._state:
                self._state["total"] = max(int(self._state.get("total") or 0), art_total + wf_total)
            self._state.update(fields)

    def _prepare_mpv(self, cancel: threading.Event) -> str | None:
        """Return an install failure message, or None when preparation was cancelled."""
        if cancel.is_set():
            self._finish_cancelled()
            return None
        try:
            status = self._mpv.start_install(self._mpv_destination, if_missing=True)
            while status["state"] == "installing":
                if cancel.is_set():
                    # The installer owns staging cleanup. Wait for it before
                    # allowing Resume to launch another download.
                    try:
                        self._mpv.cancel_install()
                    except Exception:
                        # Activation can finish just before the cancel request.
                        pass
                    status = self._mpv.wait()
                    self._update(mpv_ready=status["state"] == "ready")
                    self._finish_cancelled()
                    return None
                progress = status.get("progress") or 0.0
                self._update(mpv_progress=progress, message=f"Installing MPV ({progress:.0%})...")
                status = self._mpv.wait(timeout=0.15)
            if cancel.is_set() or status["state"] == "cancelled":
                self._update(mpv_ready=status["state"] == "ready")
                self._finish_cancelled()
                return None
            if status["state"] != "ready":
                raise RuntimeError((status.get("error") or {}).get("message")
                                   or status.get("actionable_reason") or "Check your connection and retry.")
        except Exception as error:
            if cancel.is_set():
                self._finish_cancelled()
                return None
            self._update(mpv_error=True)
            return f"MPV installation failed. {error}"
        with self._lock:
            self._state.update(mpv_ready=True, mpv_progress=1.0)
            self._save_checkpoint()
        return ""

    def _run(self, cancel: threading.Event, skip_scan: bool = False, skip_artwork: bool = False, skip_waveforms: bool = False) -> None:
        started_scan = False
        mpv_error = ""
        try:
            if self._mpv is not None and not self._state["mpv_ready"]:
                mpv_error = self._prepare_mpv(cancel)
                if mpv_error is None:
                    return
                if skip_scan and skip_artwork and skip_waveforms:
                    if cancel.is_set():
                        self._finish_cancelled()
                    elif mpv_error:
                        self._finish("error", message=mpv_error, error=mpv_error)
                    else:
                        self._finish("done", message="MPV installed. Your library is ready.")
                    return
            library = self._folders.library
            saved_folders = self._saved_folders()
            if not saved_folders:
                self._update(scan_completed=False, artwork_completed=False, waveforms_completed=False)
                with self._lock:
                    self._save_checkpoint()
                self._finish(
                    "error" if mpv_error else "done",
                    message=mpv_error or "No saved local folders to prepare. Add folders in the Computer tab first.",
                    error=mpv_error or None,
                )
                return
            if cancel.is_set():
                self._finish_cancelled()
                return
            if not self._cache_enabled():
                self._finish("error", error=CACHE_DISABLED_MESSAGE, message=CACHE_DISABLED_MESSAGE)
                return

            scan_folders_total = len(saved_folders)
            if not skip_scan:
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
                        self._finish_cancelled()
                        return
                    cancel.wait(self._scan_poll_interval)
                    if cancel.is_set():
                        if hasattr(library, "cancel"):
                            try:
                                library.cancel()
                            except Exception:
                                pass
                        self._finish_cancelled()
                        return
                    scan_status = library.status()
                    self._sync_scan_status(scan_status, fallback_folders_total=scan_folders_total)
                started_scan = False

                if cancel.is_set():
                    self._finish_cancelled()
                    return

                if scan_status.get("cancelled"):
                    self._finish_cancelled()
                    return
                error = scan_status.get("last_error")
                if error and error != "Tags are waiting for FFmpeg.":
                    self._finish("error", error=error, message=error)
                    return
                with self._lock:
                    self._sync_fingerprint(self._library_fingerprint())
                    self._mark_step("scan_completed")
            else:
                self._update(
                    ffmpeg_ready=self._check_ffmpeg(),
                    scan_folders_done=scan_folders_total,
                    scan_folders_total=scan_folders_total,
                    scan_current_folder="",
                    scan_phase="",
                    scan_completed=True,
                )

            if cancel.is_set():
                self._finish_cancelled()
                return

            art_items, waveform_items, offline = self._collect_items(skip_artwork=skip_artwork)
            art_total = self._art_count if skip_artwork else len(art_items)
            wf_total = len(waveform_items)
            total = art_total + wf_total
            self._update(
                art_total=art_total,
                waveforms_total=wf_total,
                done=0,
                total=total,
                scan_current_folder="",
            )

            if skip_artwork:
                self._record_skipped_phase(art_total=art_total, wf_total=wf_total, artwork=True)
            else:
                if art_total:
                    self._update(phase="artwork", message=f"Caching artwork (0 / {art_total:,})...")
                    if not self._run_artwork_phase(art_items, cancel):
                        return
                if cancel.is_set():
                    self._finish_cancelled()
                    return
                with self._lock:
                    if not self._state["art_failed"]:
                        if not offline:
                            self._mark_step("artwork_completed")
                    else:
                        self._state["artwork_completed"] = False
                        self._save_checkpoint()

            if cancel.is_set():
                self._finish_cancelled()
                return

            ffmpeg_missing_note = ""
            if skip_waveforms:
                self._record_skipped_phase(art_total=art_total, wf_total=wf_total, waveforms=True)
            elif wf_total:
                self._update(phase="waveforms", message=f"Building waveforms (0 / {wf_total:,})...")
                ok, ffmpeg_missing_note = self._run_waveform_phase(waveform_items, cancel)
                if not ok:
                    return
                with self._lock:
                    if not ffmpeg_missing_note and not self._state["waveforms_failed"]:
                        if not offline:
                            self._mark_step("waveforms_completed")
                    else:
                        self._state["waveforms_completed"] = False
                        self._save_checkpoint()
            elif not offline:
                self._mark_step("waveforms_completed")

            if cancel.is_set():
                self._finish_cancelled()
                return

            with self._lock:
                snapshot = dict(self._state)
            notes = [ffmpeg_missing_note, mpv_error]
            if offline:
                notes.append("Offline folders were skipped. Reconnect them to finish preparation.")
            self._finish("error" if mpv_error else "done",
                         message=_done_summary(snapshot, extra_note=" ".join(filter(None, notes))),
                         error=mpv_error or None)
        except Exception as error:
            if cancel.is_set():
                self._finish_cancelled()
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

            self._update(running=False)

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
                    self._finish_cancelled()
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
            self._finish_cancelled()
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
                    self._finish_cancelled()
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
                    require_disk=True,
                    client_gone=cancel.is_set,
                )
                if not cancel.is_set() and not self._waveform_is_cached(entry, folder):
                    return "failed"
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
                    self._finish_cancelled()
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
            self._finish_cancelled()
            return False, ""
        return True, ""
