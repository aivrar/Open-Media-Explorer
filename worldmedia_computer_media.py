"""Short-lived playback URLs for files in the Computer library."""
from __future__ import annotations

import re
import secrets
import stat
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass
from http import HTTPStatus
from os import fstat

from worldmedia_security import ApiError


MEDIA_ROUTE = "/api/v1/computer/media/"
MEDIA_CHUNK_SIZE = 256 * 1024
TOKEN_TTL = 12 * 60 * 60
MAX_TOKENS = 64
_TOKEN = re.compile(r"[0-9a-f]{64}")
_RANGE = re.compile(r"bytes=([0-9]*)-([0-9]*)", re.IGNORECASE | re.ASCII)

# MIME type, extensions, and ffprobe format names for each media kind.
_MIME_TYPES = (
    ("audio/mpeg", "mp3 mp2", "mp3 mp2"),
    ("audio/mp4", "m4a m4b", "mov mp4 m4a m4b"),
    ("audio/aac", "aac", "aac"),
    ("audio/flac", "flac", "flac"),
    ("audio/wav", "wav", "wav"),
    ("audio/aiff", "aiff aif", "aiff"),
    ("audio/ogg", "ogg oga opus", "ogg oga opus"),
    ("audio/x-ms-wma", "wma", "asf asf_o wma"),
    ("audio/x-matroska", "mka", "matroska mka"),
    ("video/mp4", "mp4 m4v", "mp4 m4v"),
    ("video/quicktime", "mov", "mov"),
    ("video/webm", "webm", "webm"),
    ("video/x-matroska", "mkv", "matroska mkv"),
    ("video/x-msvideo", "avi", "avi"),
    ("video/x-ms-wmv", "wmv", "asf asf_o wmv"),
    ("video/mpeg", "mpg mpeg vob", "mpeg mpegvideo mpg vob"),
    ("video/mp2t", "ts m2ts mts", "mpegts mpegtsraw ts m2ts mts"),
    ("video/x-flv", "flv", "flv"),
    ("video/ogg", "ogv", "ogg ogv"),
    ("video/3gpp", "3gp 3gpp", "3gp 3gpp"),
)
_EXTENSION_MIME = {ext: mime for mime, extensions, _ in _MIME_TYPES for ext in extensions.split()}
_CONTAINER_MIME = {
    (mime.split("/")[0], alias): mime
    for mime, _, aliases in _MIME_TYPES for alias in aliases.split()
}


def media_mime(entry: dict) -> str:
    extension = _EXTENSION_MIME.get(entry.get("ext", "").lower())
    matches = [mime for name in entry.get("container", "").lower().split(",")
               if (mime := _CONTAINER_MIME.get((entry["kind"], name.strip())))]
    # ffprobe reports all aliases for shared demuxers such as mov/mp4 and matroska/webm.
    if matches and extension not in matches:
        return matches[0]
    return extension or "application/octet-stream"


def media_range(headers: list[str], size: int) -> tuple[int, int, int]:
    """Return status, starting offset, and response length for a Range request."""
    match = _RANGE.fullmatch(headers[0].strip()) if len(headers) == 1 else None
    if match is None or not any(match.groups()):
        return HTTPStatus.OK, 0, size
    # Only numbers up to size matter. This also handles arbitrarily long digit strings.
    digits = len(str(size)) + 1
    first, last = (int(value.lstrip("0")[:digits] or "0") for value in match.groups())
    if match[1]:
        start, end = first, min(last, size - 1) if match[2] else size - 1
    else:
        start, end = max(0, size - last), size - 1
    if end < start:
        return HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, 0, 0
    return HTTPStatus.PARTIAL_CONTENT, start, end - start + 1


def _missing_file() -> ApiError:
    return ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_FILE_GONE", "That file is no longer there.")


def _open_file(folders, folder: dict | None, entry: dict):
    path = folders.allowed_path(folder, entry["rel"])
    if path is None:
        raise _missing_file()
    try:
        handle = open(path, "rb")
        try:
            info = fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode):
                raise _missing_file()
            return handle, info.st_size
        except BaseException:
            handle.close()
            raise
    except OSError:
        raise _missing_file() from None


@dataclass
class _Playback:
    entry: str
    folder: str
    rel: str
    expires: float
    active: int = 0


class ComputerMedia:
    def __init__(self, *, clock=time.monotonic) -> None:
        self._clock = clock
        self._tokens: OrderedDict[str, _Playback] = OrderedDict()
        self._lock = threading.Lock()

    def register(self, folders, identity: object) -> dict:
        result = folders.library.entry_with_folder(identity)
        if result is None:
            raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_ENTRY_NOT_FOUND", "That file is not in the library.")
        entry, folder = result
        try:
            handle, size = _open_file(folders, folder, entry)
        except ApiError:
            if folder and folders.connected_root(folder) is None:
                raise ApiError(HTTPStatus.CONFLICT, "COMPUTER_FOLDER_OFFLINE", "That folder is not connected.") from None
            raise
        handle.close()

        token = secrets.token_hex(32)
        with self._lock:
            now = self._clock()
            self._prune(now)
            if len(self._tokens) >= MAX_TOKENS:
                oldest = next((key for key, value in self._tokens.items() if not value.active), None)
                if oldest is None:
                    raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_MEDIA_BUSY",
                                   "Too many files are playing.", retryable=True)
                del self._tokens[oldest]
            self._tokens[token] = _Playback(entry["id"], entry["folder"], entry["rel"], now + TOKEN_TTL)
        return {"url": MEDIA_ROUTE + token, "mime": media_mime(entry), "size": size,
                **{key: entry.get(key) for key in ("kind", "container", "vcodec", "acodec", "duration")}}

    @contextmanager
    def open(self, folders, token: str):
        with self._lock:
            now = self._clock()
            self._prune(now)
            playback = self._tokens.get(token) if _TOKEN.fullmatch(token) else None
            if playback is None:
                raise ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_MEDIA_EXPIRED", "This play link has expired.")
            playback.active += 1
            self._touch(token, playback, now)
        try:
            result = folders.library.entry_with_folder(playback.entry)
            if result is None:
                raise _missing_file()
            entry, folder = result
            if (entry["folder"], entry["rel"]) != (playback.folder, playback.rel):
                raise _missing_file()
            handle, size = _open_file(folders, folder, entry)
            with handle:
                yield handle, size, media_mime(entry)
        finally:
            with self._lock:
                playback.active -= 1
                if token in self._tokens:
                    self._touch(token, playback, self._clock())

    def _touch(self, token: str, playback: _Playback, now: float) -> None:
        playback.expires = now + TOKEN_TTL
        self._tokens.move_to_end(token)

    def _prune(self, now: float) -> None:
        for token in [key for key, value in self._tokens.items() if not value.active and value.expires <= now]:
            del self._tokens[token]

    def clear(self) -> None:
        with self._lock:
            self._tokens.clear()
