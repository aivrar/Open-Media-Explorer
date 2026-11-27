"""The Computer tab's local media index and background scanner."""
from __future__ import annotations

import bisect
import hashlib
import json
import math
import os
import re
import secrets
import stat
import threading
import time
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from worldmedia_computer_probe import (
    ProbeError, RetryableProbeError, name_fields, numbered_audio_names, probe_fields, run_ffprobe, tag_text,
)
from worldmedia_runtime import _atomic_write_json

COMPUTER_LIBRARY_FILENAME = "computer-library.json"
AUDIO_EXTENSIONS = frozenset("mp3 m4a m4b aac flac wav aiff aif ape wv dsf dff wma opus ogg oga mka ac3 dts mp2 mpc tta".split())
VIDEO_EXTENSIONS = frozenset("mp4 m4v mkv webm avi wmv mov mpg mpeg ts m2ts mts vob flv ogv 3gp divx asf".split())
_MEDIA_EXTENSIONS = AUDIO_EXTENSIONS | VIDEO_EXTENSIONS
_SUBTITLE_EXTENSIONS = {"srt", "vtt", "ass", "ssa"}
_IMAGE_EXTENSIONS = ("jpg", "jpeg", "png", "webp")
_SKIP_DIRECTORIES = {"$recycle.bin", "system volume information", "@eadir"}
_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
_SAVE_INTERVAL = 30
_MAX_WORKERS = min(3, max(1, (os.cpu_count() or 1) // 2))
_IDENTITY = re.compile(r"[0-9a-f]{24}")
_FOLDER_ID = re.compile(r"[0-9a-f]{32}")
_SYNC_FIELDS = ("size", "mtime")
_COUNT_LIMIT = 2**53
_TEXT_FIELDS = frozenset("error title artist album album_artist genre composer container acodec vcodec pix_fmt".split())
_INT_FIELDS = frozenset("track track_total disc year season episode bitrate sample_rate bits channels width height cover_stream".split())
_FLOAT_FIELDS = frozenset("duration fps rg_track_gain rg_track_peak rg_album_gain rg_album_peak".split())
_BOOL_FIELDS = {"lossless", "has_cover", "retry"}
_TRACK_FIELDS = {"audio_tracks", "subtitle_tracks"}
_ITEM_FIELDS = (_TEXT_FIELDS | _INT_FIELDS | _FLOAT_FIELDS | _BOOL_FIELDS | _TRACK_FIELDS
                | {"id", "folder", "rel", "size", "mtime", "kind", "ext", "probed", "chapters", "art", "subs"})


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _absolute_disk_path(path: str) -> str:
    if os.name != "nt":
        return path
    path = os.path.normpath(path)
    if path.startswith("\\\\?\\"):
        return path
    if path.startswith("\\\\"):
        return "\\\\?\\UNC\\" + path[2:]
    return "\\\\?\\" + path


def _ordinary_path(path: str) -> str:
    if os.name == "nt":
        if path[:8].lower() == "\\\\?\\unc\\":
            return "\\\\" + path[8:]
        if path.startswith("\\\\?\\"):
            return path[4:]
    return path


def _file_id(real: str) -> str:
    return hashlib.sha256(_ordinary_path(real).casefold().encode("utf-8", "surrogatepass")).hexdigest()[:24]


def _is_reparse(info: os.stat_result) -> bool:
    return bool(getattr(info, "st_file_attributes", 0) & _REPARSE_POINT)


def _split(name: str) -> tuple[str, str]:
    stem, ext = os.path.splitext(name)
    return stem.casefold(), ext[1:].casefold()


def _relative(value) -> bool:
    return (isinstance(value, str) and "\0" not in value and "\\" not in value
            and not re.match(r"^[a-zA-Z]:", value)
            and all(part not in {"", ".", ".."} for part in value.split("/")))


def _count(value) -> bool:
    return type(value) is int and 0 <= value < _COUNT_LIMIT


def _finite(value) -> bool:
    return (type(value) is int and abs(value) < _COUNT_LIMIT) or (type(value) is float and math.isfinite(value))


def _valid_tracks(value) -> bool:
    return isinstance(value, list) and all(
        isinstance(track, dict) and not track.keys() - {"index", "default", "codec", "language", "title"}
        and _count(track.get("index")) and type(track.get("default")) is bool
        and all(tag_text(track[key]) is not None for key in track.keys() & {"codec", "language", "title"})
        for track in value
    )


def _valid_chapters(value) -> bool:
    return isinstance(value, list) and len(value) <= 500 and all(
        isinstance(chapter, dict) and not chapter.keys() - {"start", "title"} and _finite(chapter.get("start"))
        and ("title" not in chapter or tag_text(chapter["title"]) is not None)
        for chapter in value
    )


def _read_index(path: Path) -> tuple[dict[str, dict], int, int]:
    if not stat.S_ISREG(path.stat().st_mode):
        raise OSError("The library index is not a regular file.")
    with path.open(encoding="utf-8") as handle:
        data = json.load(handle)
    if (not isinstance(data, dict) or type(data.get("version")) is not int or data["version"] != 1
            or not _count(data.get("revision"))
            or not isinstance(data.get("items"), list)):
        raise ValueError("Invalid library index.")
    items = {}
    skipped = 0
    for item in data["items"]:
        if not isinstance(item, dict) or item.keys() - _ITEM_FIELDS:
            skipped += 1
            continue
        identity = item.get("id")
        art = item.get("art", {})
        subs = item.get("subs", [])
        if (not isinstance(identity, str) or not _IDENTITY.fullmatch(identity) or identity in items
                or not isinstance(item.get("folder"), str) or not _FOLDER_ID.fullmatch(item["folder"])
                or not _relative(item.get("rel")) or item.get("kind") not in ("audio", "video")
                or not _count(item.get("size")) or type(item.get("mtime")) is not int
                or not -2**63 <= item["mtime"] < 2**63
                or type(item.get("probed")) is not bool or not isinstance(item.get("ext"), str)
                or item["ext"] not in _MEDIA_EXTENSIONS
                or not isinstance(art, dict) or (art and (art.keys() != {"file"} or not _relative(art["file"])))
                or not isinstance(subs, list) or len(subs) > 20 or not all(map(_relative, subs))
                or any(not isinstance(item[key], str) for key in item.keys() & _TEXT_FIELDS)
                or any(not _count(item[key]) for key in item.keys() & _INT_FIELDS)
                or any(not _finite(item[key]) for key in item.keys() & _FLOAT_FIELDS)
                or not 0 <= item.get("duration", 0) <= 10_000_000
                or any(type(item[key]) is not bool for key in item.keys() & _BOOL_FIELDS)
                or any(not _valid_tracks(item[key]) for key in item.keys() & _TRACK_FIELDS)
                or ("chapters" in item and not _valid_chapters(item["chapters"]))):
            skipped += 1
            continue
        items[identity] = item
    return items, data["revision"], skipped


def _files_in_directory(path: str, cancel: threading.Event) -> tuple[list, list, list, list, int]:
    directories, media, subtitles, images = [], [], [], []
    skipped = 0
    with os.scandir(path) as entries:
        for entry in entries:
            if cancel.is_set():
                break
            if entry.name.startswith("._"):
                skipped += 1
                continue
            stem, ext = _split(entry.name)
            try:
                if entry.is_dir(follow_symlinks=False):
                    if entry.name.startswith(".") or entry.name.casefold() in _SKIP_DIRECTORIES:
                        skipped += 1
                    else:
                        directories.append(entry.name)
                    continue
                if ext not in _MEDIA_EXTENSIONS and ext not in _SUBTITLE_EXTENSIONS and ext not in _IMAGE_EXTENSIONS:
                    continue
                info = entry.stat(follow_symlinks=False)
                if not stat.S_ISREG(info.st_mode) or _is_reparse(info):
                    continue
                if ext in _MEDIA_EXTENSIONS:
                    media.append((entry.name, stem, ext, info))
                elif ext in _SUBTITLE_EXTENSIONS:
                    subtitles.append((entry.name.casefold(), entry.name))
                else:
                    images.append((stem, ext, entry.name))
            except OSError:
                skipped += 1
                if ext in _MEDIA_EXTENSIONS:
                    media.append((entry.name, stem, ext, None))
    return directories, media, sorted(subtitles), sorted(images), skipped


def _sidecars(stem: str, subtitles: list, images: dict, album_art: str | None, only_image: str | None) -> tuple:
    prefix = stem + "."
    start = bisect.bisect_left(subtitles, (prefix,))
    exact, variants = [], []
    for index in range(start, len(subtitles)):
        folded, name = subtitles[index]
        if not folded.startswith(prefix):
            break
        qualifier, dot, _ = folded[len(prefix):].rpartition(".")
        if not dot:
            exact.append(name)
        elif qualifier:
            variants.append(name)
    subs = (exact + variants)[:20]
    video = next((images[key] for key in (stem, stem + "-poster", "poster", "folder", "cover", "movie")
                  if key in images), None)
    audio = next((images[key] for key in ("cover", "folder", "front", "album") if key in images),
                 album_art or only_image)
    return subs, audio, video


def _apply_sidecars(item: dict, subs: list[str], art: str | None) -> dict:
    updated = dict(item)
    updated.pop("subs", None)
    updated.pop("art", None)
    if subs:
        updated["subs"] = subs
    if art:
        updated["art"] = {"file": art}
    return updated


class ComputerLibrary:
    def __init__(self, path: Path, folders, *, ffprobe=None,
                 runner=run_ffprobe, clock=time.monotonic) -> None:
        self.path = path
        self.folders = folders
        self._ffprobe = ffprobe or (lambda refresh: None)
        self._runner = runner
        self._clock = clock
        self._lock = threading.Lock()
        self._load_lock = threading.Lock()
        self._save_lock = threading.Lock()
        self._loaded = False
        self._damaged = False
        self._saved_revision = None
        self._items: dict[str, dict] = {}
        self._revision = 0
        self._counts: Counter[tuple[str, str]] = Counter()
        self._folder_view: list[dict] | None = None
        self._folder_generation = 0
        self._removed: set[str] = set()
        self._retried: set[str] = set()
        self._thread: threading.Thread | None = None
        self._cancel = threading.Event()
        self._closing = False
        self._rescan = False
        self._progress = {"ffprobe": False, **self._scan_progress(scanning=False)}

    @staticmethod
    def _scan_progress(*, scanning: bool) -> dict:
        return {
            "scanning": scanning, "phase": "walking" if scanning else "idle", "folders_done": 0, "folders_total": 0,
            "files_found": 0, "files_to_read": 0, "files_read": 0, "skipped": 0,
            "started": _now() if scanning else None, "finished": None, "last_error": None,
        }

    def load(self) -> None:
        with self._load_lock:
            if self._loaded:
                return
            try:
                items, revision, skipped = _read_index(self.path)
            except FileNotFoundError:
                pass
            except (ValueError, RecursionError):
                self._damaged = True
            else:
                self._items = items
                self._revision = revision
                self._saved_revision = revision
                self._progress["skipped"] = skipped
                self._counts = Counter((item["folder"], item["kind"]) for item in items.values())
            self._loaded = True

    def _save(self) -> None:
        with self._save_lock:
            with self._lock:
                revision = self._revision
                if revision == self._saved_revision:
                    return
                items = list(self._items.values())
            if self._damaged:
                backup = self.path.with_name(f"{self.path.stem}-unreadable-{secrets.token_hex(8)}.json")
                self.path.replace(backup)
                self._damaged = False
            _atomic_write_json(self.path, {"version": 1, "revision": revision, "items": items})
            self._saved_revision = revision

    def _saved_folder_ids(self) -> set[str]:
        return {folder["id"] for folder in self.folders._snapshot()}

    def _status(self, folder_ids: set[str]) -> dict:
        counts = {kind: sum(self._counts[identity, kind] for identity in folder_ids) for kind in ("audio", "video")}
        return {**self._progress, "revision": self._revision, "counts": counts}

    def _load_for_status(self) -> bool:
        try:
            self.load()
        except OSError:
            with self._lock:
                self._progress["last_error"] = "The library index could not be opened."
            return False
        return True

    def status(self) -> dict:
        loaded = self._load_for_status()
        with self._lock:
            check_ffprobe = loaded and not self._progress["scanning"] and not self._closing
        executable = self._ffprobe(False) if check_ffprobe else None
        folder_ids = self._saved_folder_ids()
        with self._lock:
            if check_ffprobe and not self._progress["scanning"]:
                self._progress["ffprobe"] = bool(executable)
            return self._status(folder_ids)

    def entry(self, identity: object) -> dict | None:
        result = self.entry_with_folder(identity)
        return result[0] if result else None

    def entry_with_folder(self, identity: object) -> tuple[dict, dict] | None:
        if not isinstance(identity, str) or not _IDENTITY.fullmatch(identity.lower()):
            return None
        self.load()
        with self._lock:
            # Published items are replaced, so this reference survives a scan.
            item = self._items.get(identity.lower())
        if item is not None:
            folder = self.folders.saved_folder(item["folder"])
            if folder is not None:
                return item, folder
        return None

    def snapshot(self, since: int | None = None) -> dict:
        self.load()
        while True:
            with self._lock:
                generation = self._folder_generation
            folders = [{key: folder[key] for key in ("id", "path", "available")} for folder in self.folders.list()]
            with self._lock:
                if generation != self._folder_generation:
                    continue
                if self._folder_view is not None and self._folder_view != folders:
                    self._revision += 1
                self._folder_view = folders
                if since == self._revision:
                    return {"revision": self._revision, "unchanged": True}
                folder_ids = {folder["id"] for folder in folders}
                items = [item for item in self._items.values() if item["folder"] in folder_ids]
                return {"revision": self._revision, "items": items, "folders": folders}

    def start(self, *, folder_added: bool = False) -> dict:
        """Start a scan, or queue one after a folder change or while cancelling.

        Repeated requests share one queued scan. Cancel clears that queue.
        """
        loaded = self._load_for_status()
        folder_ids = self._saved_folder_ids()
        with self._lock:
            if not loaded or self._closing:
                return self._status(folder_ids)
            if folder_added:
                self._folder_generation += 1
                self._revision += 1
            if self._progress["scanning"]:
                self._rescan |= folder_added or self._cancel.is_set()
            else:
                self._start()
            return self._status(folder_ids)

    def _start(self) -> None:
        self._prepare_scan()
        try:
            thread = threading.Thread(target=self._run, name="computer-library-scan", daemon=True)
            thread.start()
        except Exception:
            self._progress.update(scanning=False, phase="idle", finished=_now(),
                                  last_error="The library scan could not start.")
        else:
            self._thread = thread

    def _prepare_scan(self) -> None:
        self._cancel.clear()
        self._removed.clear()
        self._progress.update(self._scan_progress(scanning=True))

    def remove_folder(self, identity: str, folder_removed: bool = True) -> None:
        if not self._load_for_status():
            return
        with self._lock:
            if folder_removed:
                self._folder_generation += 1
                self._revision += 1
            scanning = self._progress["scanning"]
            if scanning:
                self._removed.add(identity)
            if folder_removed:
                try:
                    remaining = self.folders._snapshot(strict=True)
                except OSError:
                    self._progress["last_error"] = "The folder list could not be read."
                    return
                if remaining:
                    # Keep existing rows for the next walk to reuse under a remaining root.
                    if scanning:
                        self._rescan = True
                    elif not self._closing:
                        self._start()
                    return
                self._replace_items({})
            else:
                self._replace_items({key: item for key, item in self._items.items() if item["folder"] != identity})
        try:
            self._save()
        except OSError:
            with self._lock:
                self._progress["last_error"] = "The library could not be saved."

    def _request_cancel(self) -> None:
        self._rescan = False
        if self._progress["scanning"]:
            self._cancel.set()
            self._progress["phase"] = "cancelling"

    def cancel(self) -> dict:
        self.load()
        folder_ids = self._saved_folder_ids()
        with self._lock:
            self._request_cancel()
            return self._status(folder_ids)

    def shutdown(self, timeout: float = 12.0) -> bool:
        with self._lock:
            self._closing = True
            self._request_cancel()
            thread = self._thread
        if thread:
            thread.join(timeout=timeout)
            if thread.is_alive():
                return False
        try:
            if self._loaded and self._saved_revision != self._revision:
                self._save()
        except OSError:
            return False
        return True

    def _replace_items(self, items: dict[str, dict]) -> None:
        # Published items are replaced rather than mutated so shallow snapshots
        # can be serialized after the lock has been released.
        if items == self._items:
            return
        self._items = items
        self._counts = Counter((item["folder"], item["kind"]) for item in items.values())
        self._revision += 1

    def _run(self) -> None:
        while True:
            error = None
            can_rescan = True
            try:
                error = self._scan()
            except OSError:
                error = "The library scan could not finish."
            except Exception:
                error = "The library scan failed."
            except BaseException:
                can_rescan = False
                error = "The library scan failed."
                raise
            finally:
                with self._lock:
                    self._progress.update(scanning=False, phase="idle", finished=_now(), last_error=error)
                    rescan = can_rescan and self._rescan and not self._closing
                    self._rescan = False
                    if rescan:
                        self._prepare_scan()
            if not rescan:
                return

    def _scan(self) -> str | None:
        try:
            folders = self.folders.list(include_real=True, strict=True)
        except OSError:
            return "The folder list could not be read."
        pending = self._walk(folders)
        self._save()
        if pending and not self._cancel.is_set():
            try:
                executable = self._ffprobe(True)
                with self._lock:
                    self._progress["ffprobe"] = bool(executable)
                if executable:
                    self._read_tags(pending, executable)
                elif not self._cancel.is_set():
                    return "Tags are waiting for FFmpeg."
            finally:
                self._save()
        return None

    def _walk(self, folders: list[dict]) -> list[tuple]:
        with self._lock:
            previous = self._items.copy()
            self._progress["folders_total"] = len(folders)
        old_by_folder = {}
        for key, item in previous.items():
            old_by_folder.setdefault(item["folder"], {})[key] = item

        found, pending, kept = {}, {}, {}
        for folder in folders:
            identity = folder["id"]
            old = old_by_folder.get(identity, {})
            root = None
            skipped, unreadable = 0, set()
            if folder["available"] and not self._cancel.is_set():
                root = _absolute_disk_path(folder["real"])
            elif not folder["available"]:
                skipped = 1
            if root is not None:
                self._walk_root(root, identity, found, pending, previous, unreadable, kept)
            if root is None or unreadable or self._cancel.is_set():
                for key, item in old.items():
                    if root is None or self._cancel.is_set() or any(
                        part in unreadable for part in PurePosixPath(item["rel"]).parents
                    ):
                        kept[key] = item
            with self._lock:
                self._progress["skipped"] += skipped
                if not self._cancel.is_set():
                    self._progress["folders_done"] += 1
        with self._lock:
            found = {key: item for key, item in found.items() if item["folder"] not in self._removed}
            work = [(item, *pending[key]) for key, item in found.items() if key in pending]
            for key, item in kept.items():
                if item["folder"] not in self._removed:
                    found.setdefault(key, item)
            # A removal during this walk leaves its existing rows for the queued walk.
            for key, item in self._items.items():
                if item["folder"] in self._removed:
                    found.setdefault(key, item)
            self._replace_items(found)
            self._progress["files_to_read"] = len(work)
        return work

    def _walk_root(self, root: str, identity: str, found: dict, pending: dict, previous: dict,
                   unreadable: set, kept: dict) -> None:
        root_name = os.path.basename(root)
        remaining = [""]
        while remaining and not self._cancel.is_set():
            prefix = remaining.pop()
            path = os.path.normpath(os.path.join(root, prefix))
            try:
                info = os.lstat(path)
                if not stat.S_ISDIR(info.st_mode) or _is_reparse(info):
                    if not prefix:
                        unreadable.add(PurePosixPath(prefix))
                    self._advance_walk(skipped=1)
                    continue
                directories, media, subtitles, images, skipped = _files_in_directory(path, self._cancel)
            except OSError:
                unreadable.add(PurePosixPath(prefix))
                self._advance_walk(skipped=1)
                continue
            for name in directories:
                remaining.append(prefix + name + "/")
            pictures = {}
            for stem, ext, name in sorted(images, key=lambda image: _IMAGE_EXTENSIONS.index(image[1])):
                pictures.setdefault(stem, name)
            album_art = next((name for stem, name in pictures.items() if stem.startswith("albumart")), None)
            numbered = numbered_audio_names([name for name, _, ext, _ in media if ext in AUDIO_EXTENSIONS])
            scanned = 0
            for name, stem, ext, info in media:
                rel = prefix + name
                full_path = os.path.join(path, name)
                key = _file_id(full_path)
                if key in found:
                    continue
                old = previous.get(key)
                if info is None:
                    if old:
                        kept[key] = old
                    continue
                kind = "audio" if ext in AUDIO_EXTENSIONS else "video"
                item = {"id": key, "folder": identity, "rel": rel, "size": info.st_size,
                        "mtime": info.st_mtime_ns, "kind": kind, "ext": ext, "probed": False}
                if old and all(old[field] == item[field] for field in _SYNC_FIELDS):
                    item = {**old, "folder": identity, "rel": rel}
                else:
                    item.update(name_fields(rel, kind, root_name, numbered=numbered))
                subs, audio, video = _sidecars(stem, subtitles, pictures, album_art,
                                               images[0][2] if len(images) == 1 else None)
                if audio:
                    audio = prefix + audio
                if video:
                    video = prefix + video
                found[key] = _apply_sidecars(item, [prefix + name for name in subs],
                                             audio if item["kind"] == "audio" else video)
                if not item["probed"] or (item.get("retry") and key not in self._retried):
                    pending[key] = (full_path, root_name, audio, video, numbered)
                scanned += 1
            self._advance_walk(files=scanned, skipped=skipped)

    def _advance_walk(self, *, files: int = 0, skipped: int = 0) -> None:
        with self._lock:
            self._progress["files_found"] += files
            self._progress["skipped"] += skipped

    def _probe_item(self, executable: str, item: dict, path: str, root_name: str,
                    audio_art: str | None, video_art: str | None, numbered: bool) -> dict | None:
        if self._cancel.is_set():
            return None
        try:
            real = os.path.realpath(path, strict=True)
            if _file_id(real) != item["id"]:
                return None
            info = os.stat(real)
            if (not stat.S_ISREG(info.st_mode)
                    or (info.st_size, info.st_mtime_ns) != (item["size"], item["mtime"])):
                return None
        except OSError:
            return None
        if item.get("retry"):
            with self._lock:
                self._retried.add(item["id"])
        try:
            data = self._runner(executable, real, self._cancel)
        except (OSError, ProbeError) as error:
            if self._cancel.is_set():
                return None
            # Only messages from the built-in runner are suitable for display.
            message = str(error) if self._runner is run_ffprobe and isinstance(error, ProbeError) else (
                "FFprobe could not read this file."
            )
            updated = {**item, "probed": True, "error": message}
            updated.pop("retry", None)
            if isinstance(error, RetryableProbeError):
                updated["retry"] = True
            return updated
        if data is None:
            return None
        fields = probe_fields(data, item["rel"], root_name, numbered=numbered)
        updated = {key: item[key] for key in ("id", "folder", "rel", "size", "mtime", "ext")}
        return _apply_sidecars({**updated, **fields, "probed": True}, item.get("subs", []),
                               audio_art if fields["kind"] == "audio" else video_art)

    def _read_tags(self, pending: list[tuple], executable: str) -> None:
        with self._lock:
            if not self._cancel.is_set():
                self._progress["phase"] = "reading"
        next_save = self._clock() + _SAVE_INTERVAL
        records = iter(pending)
        with ThreadPoolExecutor(max_workers=_MAX_WORKERS, thread_name_prefix="computer-ffprobe") as workers:
            active = set()
            while True:
                while len(active) < _MAX_WORKERS and not self._cancel.is_set():
                    record = next(records, None)
                    if record is None:
                        break
                    with self._lock:
                        if record[0]["folder"] in self._removed:
                            continue
                    active.add(workers.submit(self._probe_item, executable, *record))
                if not active:
                    return
                done, active = wait(active, timeout=0.1, return_when=FIRST_COMPLETED)
                results = [item for future in done if (item := future.result()) is not None]
                if results:
                    with self._lock:
                        changed = 0
                        for item in results:
                            old = self._items.get(item["id"])
                            if old is None or item["folder"] in self._removed:
                                continue
                            self._items[item["id"]] = item
                            self._counts[old["folder"], old["kind"]] -= 1
                            self._counts[item["folder"], item["kind"]] += 1
                            changed += 1
                        self._revision += bool(changed)
                        self._progress["files_read"] += len(results)
                if self._clock() >= next_save:
                    self._save()
                    next_save = self._clock() + _SAVE_INTERVAL
