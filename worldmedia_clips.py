"""Read-only Visualizer clips. Only authenticated controls mint local video URLs."""

from __future__ import annotations

import json
import os
import re
import secrets
import stat
import threading
import time
from collections import OrderedDict
from contextlib import ExitStack, contextmanager
from http import HTTPStatus
from pathlib import Path

from worldmedia_security import ApiError

if os.name == "nt":
    import ctypes
    import msvcrt
    from ctypes import wintypes

    _final_path = ctypes.WinDLL("kernel32", use_last_error=True).GetFinalPathNameByHandleW
    _final_path.argtypes = (wintypes.HANDLE, wintypes.LPWSTR, wintypes.DWORD, wintypes.DWORD)
    _final_path.restype = wintypes.DWORD

CLIPS_MEDIA_ROUTE = "/api/v1/clips/media/"
MAX_SUBDIR_DEPTH = 4
MAX_CLIP_FILE_BYTES = 100 * 1024 * 1024
MAX_MANIFEST_BYTES = 5 * 1024 * 1024
MAX_EBML_HEADER_BYTES = 4096
MAX_CLIPS = 5000
MAX_TOKENS = 64
TOKEN_TTL = 15 * 60  # idle seconds, renewed by range requests
_TOKEN = re.compile(r"[0-9a-f]{64}")
_DEVICE = re.compile(r"CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]", re.I | re.ASCII)
_FOLDER = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}")
_FILE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9 ._-]{0,119}\.(?:mp4|m4v|webm)", re.I | re.ASCII)
_TAG = re.compile(r"[a-z0-9][a-z0-9 _-]{0,39}")


def clips_dir(state_root: Path) -> Path:
    return Path(state_root) / "clips"


def _valid_segment(name: str, pattern: re.Pattern) -> bool:
    return bool(pattern.fullmatch(name) and ".." not in name and not name.endswith((" ", "."))
                and not _DEVICE.fullmatch(name.split(".", 1)[0].rstrip()))


def _valid_folder(name: object) -> bool:
    if not isinstance(name, str) or not 0 < len(name) <= 240:
        return False
    parts = name.split("/")
    return len(parts) <= MAX_SUBDIR_DEPTH and all(_valid_segment(part, _FOLDER) for part in parts)


def valid_clip_name(name: object) -> bool:
    if not isinstance(name, str) or not 0 < len(name) <= 240:
        return False
    parent, slash, leaf = name.rpartition("/")
    return (not slash or _valid_folder(parent)) and _valid_segment(leaf, _FILE)


def _is_link(info: os.stat_result) -> bool:
    # Windows junctions and symbolic links are name-surrogate reparse points.
    return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_reparse_tag", 0) & 0x20000000)


def _directory(path: Path) -> Path:
    info = path.lstat()
    if _is_link(info) or not stat.S_ISDIR(info.st_mode) or path.resolve(strict=True) != path:
        raise ValueError("Invalid clips folder")
    return path


def _root(folder: Path) -> Path:
    root = Path(folder).absolute()
    for part in (*reversed(root.parents), root):
        info = part.lstat()
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise ValueError("Invalid clips folder")
    if root.resolve(strict=True) != root:
        raise ValueError("Invalid clips folder")
    return root


def _windows_opened_path(handle) -> Path:
    # Check the opened handle itself, even if a junction was put back before lstat.
    buffer = ctypes.create_unicode_buffer(32768)
    length = _final_path(msvcrt.get_osfhandle(handle.fileno()), buffer, len(buffer), 0)
    if not 0 < length < len(buffer):
        raise ValueError("Could not verify opened file path")
    name = buffer.value
    return Path("\\\\" + name[8:] if name.startswith("\\\\?\\UNC\\") else name.removeprefix("\\\\?\\"))


def _open_without_links(path: Path) -> int:
    # Directory-relative opens refuse symlinks even if a component changes mid-walk.
    with ExitStack() as stack:
        directory = None
        for part in path.parts[:-1]:
            directory = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            stack.callback(os.close, directory)
        return os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)


@contextmanager
def _open_regular(path: Path, limit: int):
    info = os.lstat(path)
    if (_is_link(info) or not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= limit
            or path.resolve(strict=True) != path):
        raise ValueError("Invalid file")
    opener = None if os.name == "nt" else lambda *_: _open_without_links(path)
    with open(path, "rb", opener=opener) as handle:
        opened = os.fstat(handle.fileno())
        if (not os.path.samestat(info, opened) or not stat.S_ISREG(opened.st_mode)
                or not 0 < opened.st_size <= limit):
            raise ValueError("File changed")
        if os.name == "nt" and _windows_opened_path(handle) != path:
            raise ValueError("File changed")
        _root(path.parent)
        current = os.lstat(path)
        if _is_link(current) or not os.path.samestat(current, opened):
            raise ValueError("File changed")
        yield handle, opened


def _ebml_vint(data: bytes, start: int, *, element_id=False) -> tuple[int, int]:
    first = data[start] if start < len(data) else 0
    if not first:
        raise ValueError("Invalid EBML integer")
    width = 9 - first.bit_length()
    end = start + width
    if end > len(data) or (element_id and width > 4):
        raise ValueError("Invalid EBML integer")
    value = int.from_bytes(data[start:end], "big")
    if not element_id:
        mask = (1 << (width * 7)) - 1
        value &= mask
        if value == mask:
            raise ValueError("Unbounded EBML header element")
    return value, end


def _has_webm_header(handle) -> bool:
    prefix = handle.read(12)
    if not prefix.startswith(b"\x1a\x45\xdf\xa3"):
        return False
    size, start = _ebml_vint(prefix, 4)
    if not 0 < size <= MAX_EBML_HEADER_BYTES:
        return False
    handle.seek(start)
    header = handle.read(size)
    if len(header) != size:
        return False
    pos = 0
    doc_type = None
    while pos < size:
        element, pos = _ebml_vint(header, pos, element_id=True)
        length, pos = _ebml_vint(header, pos)
        end = pos + length
        if end > size:
            return False
        if element == 0x4282:
            if doc_type is not None:
                return False
            doc_type = header[pos:end]
        pos = end
    return doc_type in {b"webm", b"matroska"}


@contextmanager
def _open_video(path: Path):
    with _open_regular(path, MAX_CLIP_FILE_BYTES) as (handle, info):
        webm = path.suffix.lower() == ".webm"
        if not (_has_webm_header(handle) if webm else handle.read(8)[4:] == b"ftyp"):
            raise ValueError("Invalid video header")
        handle.seek(0)
        yield handle, info, "video/webm" if webm else "video/mp4"


def _metadata(folder: Path, relative: str = "") -> dict:
    """The root may name relative paths. Subfolder manifests describe direct children only."""
    try:
        with _open_regular(folder / "manifest.json", MAX_MANIFEST_BYTES) as (handle, _):
            raw = handle.read(MAX_MANIFEST_BYTES + 1)
        if len(raw) > MAX_MANIFEST_BYTES:
            return {}
        data = json.loads(raw.decode("utf-8-sig"))
    except (OSError, ValueError, RuntimeError):
        return {}
    items = data.get("clips") if isinstance(data, dict) else data
    result = {}
    for item in items[:MAX_CLIPS] if isinstance(items, list) else ():
        name = item.get("file") if isinstance(item, dict) else None
        if not valid_clip_name(name):
            continue
        if relative:
            parent, _, leaf = name.rpartition("/")
            if parent and parent.lower() != relative.lower():
                continue
            name = leaf
        result.setdefault(name.lower(), item)
    return result


def _entry(name: str, size: int, item: dict) -> dict:
    parent, _, leaf = name.rpartition("/")
    stem, ext = leaf.rsplit(".", 1)
    title = item.get("title")
    title = " ".join(title.split())[:120] if isinstance(title, str) else ""
    title = re.sub(r"[\x00-\x1f\x7f\ud800-\udfff]", "", title)
    category = item.get("folder") or item.get("category")
    # The actual subfolder takes precedence. Loose clips can have a genre too.
    folder = parent or (category if _valid_folder(category) else "")
    tags = []
    for tag in item.get("tags") if isinstance(item.get("tags"), list) else ():
        text = tag.strip().lower() if isinstance(tag, str) else ""
        if _TAG.fullmatch(text) and text not in tags:
            tags.append(text)
            if len(tags) == 16:
                break
    entry = {
        "id": "folder:" + name, "file": name, "folder": folder,
        "title": title or re.sub(r"[._ -]+", " ", stem).strip().title() or leaf,
        "tags": tags, "ext": ext.lower(), "size_bytes": size,
        "alpha": item.get("alpha", item.get("transparent")) is True,
    }
    duration = item.get("duration")
    if type(duration) in (int, float) and 0 < duration <= 86400:
        entry["duration"] = duration
    return entry


def build_clips_manifest(clips_dir: Path, *, pack_folders: set[str] | None = None) -> dict:
    """Discover on disk first. A manifest can never add a file or supply its size."""
    clips = []
    seen = set()
    result = {"version": 1, "folders": [], "clips": clips}
    try:
        root = _root(clips_dir)
    except (OSError, ValueError, RuntimeError):
        return result
    metadata = _metadata(root) if pack_folders is None else {}

    def scan(folder: Path, depth: int) -> None:
        try:
            _directory(folder)
            with os.scandir(folder) as entries:
                names = sorted(entries, key=lambda entry: (entry.name.lower(), entry.name))
        except (OSError, ValueError, RuntimeError):
            return
        local = _metadata(folder, folder.relative_to(root).as_posix()) if depth else {}
        children = []
        for entry in names:
            leaf = entry.name
            try:
                directory = entry.is_dir(follow_symlinks=False)
            except OSError:
                continue
            path = folder / leaf
            name = path.relative_to(root).as_posix()
            key = name.lower()
            if directory:
                if pack_folders is None and depth < MAX_SUBDIR_DEPTH and len(name) < 240 and _valid_segment(leaf, _FOLDER):
                    children.append(path)
            elif valid_clip_name(name) and key not in seen:
                try:
                    with _open_video(path) as (_, info, _mime):
                        item = {**local.get(leaf.lower(), {}), **metadata.get(key, {})}
                        clip = _entry(name, info.st_size, item)
                        if pack_folders is not None:
                            clip["id"] = name
                        clips.append(clip)
                        seen.add(key)
                except (OSError, ValueError, RuntimeError):
                    pass
                if len(clips) >= MAX_CLIPS:
                    return
        for child in children:
            if len(clips) >= MAX_CLIPS:
                break
            scan(child, depth + 1)

    if pack_folders is None:
        scan(root, 0)
    else:
        # A pack owns one flat folder. Never consult root metadata or descend
        # into nested directories, even if a user adds files after installation.
        for name in sorted(pack_folders, key=str.lower):
            if len(clips) >= MAX_CLIPS:
                break
            if _valid_segment(name, _FOLDER):
                scan(root / name, 1)
    result["folders"] = sorted({clip["folder"] for clip in clips if clip["folder"]}, key=str.lower)
    return result


def _missing() -> ApiError:
    return ApiError(HTTPStatus.NOT_FOUND, "CLIP_NOT_FOUND", "This clip is unavailable.")


@contextmanager
def _checked_video(folder: Path, name: str):
    if not valid_clip_name(name):
        raise _missing()
    with ExitStack() as stack:
        try:
            parent = _root(folder)
            *parts, leaf = name.split("/")
            for part in parts:
                parent = _directory(parent / part)
            video = stack.enter_context(_open_video(parent / leaf))
        except (OSError, ValueError, RuntimeError):
            raise _missing() from None
        # Leave socket and streaming failures to the shared media handler.
        yield video


class ClipMedia:
    """Short-lived capabilities bound to a single unchanged file. No open handles kept."""

    def __init__(self, clock=time.monotonic, *, media_route=CLIPS_MEDIA_ROUTE, id_prefix="folder:", allowed=None):
        self.media_route = media_route
        self._id_prefix = id_prefix
        self._allowed = allowed
        self._clock = clock
        self._lock = threading.Lock()
        self._tokens = OrderedDict()
        self._closed = False

    def _prune(self, now):
        while self._tokens and next(iter(self._tokens.values()))[0] <= now:
            self._tokens.popitem(last=False)

    def _video(self, folder, name):
        if self._allowed is not None and not self._allowed(folder, name):
            raise _missing()
        return _checked_video(folder, name)

    def register(self, folder: Path, identity: str) -> dict:
        if not isinstance(identity, str) or not identity.startswith(self._id_prefix):
            raise _missing()
        name = identity[len(self._id_prefix):]
        with self._video(folder, name) as (_, info, _mime):
            token = secrets.token_hex(32)
        with self._lock:
            if self._closed:
                raise _missing()
            now = self._clock()
            self._prune(now)
            if len(self._tokens) >= MAX_TOKENS:
                self._tokens.popitem(last=False)
            self._tokens[token] = (now + TOKEN_TTL, name, info)
        return {"url": self.media_route + token}

    @contextmanager
    def open(self, folder: Path, token: str):
        with self._lock:
            self._prune(self._clock())
            entry = self._tokens.get(token) if _TOKEN.fullmatch(token) else None
            if not entry:
                raise _missing()
            _, name, original = entry
        with ExitStack() as stack:
            try:
                handle, info, mime = stack.enter_context(self._video(folder, name))
                if (not os.path.samestat(original, info) or original.st_size != info.st_size
                        or original.st_mtime_ns != info.st_mtime_ns or original.st_ctime_ns != info.st_ctime_ns):
                    raise _missing()
            except ApiError:
                self.release(token)
                raise
            with self._lock:
                now = self._clock()
                self._prune(now)
                if token not in self._tokens:
                    raise _missing()
                self._tokens[token] = (now + TOKEN_TTL, name, original)
                self._tokens.move_to_end(token)
            yield handle, info.st_size, mime

    def release(self, token: str) -> None:
        with self._lock:
            self._tokens.pop(token, None)

    def shutdown(self) -> None:
        with self._lock:
            self._closed = True
            self._tokens.clear()


def handle_get(handler, server, path, query):
    if path == "/api/v1/clips/manifest":
        return handler._send_api_success(build_clips_manifest(server.CLIPS_DIR), compress=True)
    if path in {"/api/v1/clips/play", "/api/v1/clips/release"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    return server.ROUTE_NOT_HANDLED


def handle_playback(handler, registry, root, action, body):
    if action == "play":
        if set(body) != {"id"} or not isinstance(body["id"], str):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_CLIP", "Choose a clip to play.")
        result = registry.register(root, body["id"])
        try:
            return handler._send_api_success(result)
        except OSError:
            registry.release(result["url"][len(registry.media_route):])
            return handler._abort_relay_response()
    if action == "release":
        if set(body) != {"token"} or not isinstance(body["token"], str) or not _TOKEN.fullmatch(body["token"]):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_CLIP_TOKEN", "Invalid clip token.")
        registry.release(body["token"])
        return handler._send_api_success({"released": True})


def handle_post(handler, server, path, body):
    if path in {"/api/v1/clips/play", "/api/v1/clips/release"}:
        return handle_playback(handler, server.CLIP_MEDIA, server.CLIPS_DIR, path.rsplit("/", 1)[1], body)
    if path == "/api/v1/clips/manifest":
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    return server.ROUTE_NOT_HANDLED
