"""Built-in Clip Scenes packs, kept separate from personal clips.

Share the model pack release policy, job lifecycle and atomic swaps. Only
marked, flat folders participate in clip discovery and token playback.
"""

from __future__ import annotations

import threading
import time
import zipfile
import zlib
from contextlib import ExitStack, contextmanager
from http import HTTPStatus
from pathlib import Path
from typing import BinaryIO

import worldmedia_clips as clips
import worldmedia_models3d_packs as packs
from worldmedia_models3d_packs import (
    MAX_PACK_FILES, MAX_PACK_UNPACKED_BYTES, MAX_PACK_ZIP_BYTES, PACK_MARKER_FILENAME,
    PackInstallCancelled, PackInstallError, pack_target_allowed, packs_connector, read_pack_marker,
)
from worldmedia_security import ApiError

CLIPS_PACKS_DIRNAME = "clips-packs"
CLIPS_PACKS_PREFIX = "/api/v1/clips-packs/"
CLIPS_PACKS_MANIFEST_ROUTE = CLIPS_PACKS_PREFIX + "manifest"
CLIPS_PACKS_MEDIA_ROUTE = CLIPS_PACKS_PREFIX + "media/"
PACK_DOWNLOAD_PREFIX = "https://github.com/aivrar/Open-Media-Explorer/releases/download/clips-packs/"
CLIPS_PACKS_CATALOG_URL = PACK_DOWNLOAD_PREFIX + "packs.json"
MAX_CENTRAL_DIRECTORY_BYTES = 1024 * 1024


def clips_packs_dir(state_root: Path) -> Path:
    return Path(state_root) / CLIPS_PACKS_DIRNAME


def safe_pack_download_url(url, asset):
    return packs.safe_pack_download_url(url, asset, prefix=PACK_DOWNLOAD_PREFIX)


def parse_pack_catalog(data: object) -> list[dict]:
    return [pack for pack in packs.parse_pack_catalog(data, prefix=PACK_DOWNLOAD_PREFIX)
            if clips._valid_folder(pack["folder"])]


def _root(path):
    try:
        return clips._root(path)
    except (OSError, ValueError, RuntimeError):
        return None


def installed_packs(path: Path) -> list[dict]:
    root = _root(path)
    return packs.installed_packs(root) if root else []


def _installed_clip(path: Path, name: str) -> bool:
    if name.count("/") != 1 or not clips.valid_clip_name(name):
        return False
    root = _root(path)
    return root is not None and packs._managed_folder(root, name.split("/")[0]) is not None


def check_pack_entries(infos: list[zipfile.ZipInfo]) -> int:
    packs.check_flat_entries(infos, max_files=MAX_PACK_FILES, max_bytes=MAX_PACK_UNPACKED_BYTES)
    count = 0
    for info in infos:
        name = info.filename
        if name == "manifest.json":
            if not 0 < info.file_size <= clips.MAX_MANIFEST_BYTES:
                raise packs._entry_rejected(name)
        elif clips.valid_clip_name(name) and 8 <= info.file_size <= clips.MAX_CLIP_FILE_BYTES:
            count += 1
        else:
            raise packs._entry_rejected(name)
    if not count:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack contains no video clips.")
    return count


def _validate_video(path: Path) -> None:
    with clips._open_video(path) as (handle, info, mime):
        if mime == "video/mp4":
            header = handle.read(16)
            size = int.from_bytes(header[:4], "big")
            minimum = 16
            if size == 1:
                size = int.from_bytes(header[8:16], "big")
                minimum += 8
            if not minimum <= size <= info.st_size or (size - minimum) % 4:
                raise ValueError("Invalid MP4 file type box")


def extract_pack_zip(archive: Path | BinaryIO, stage: Path, *, cancel: threading.Event | None = None) -> int:
    if isinstance(archive, (str, Path)):
        with open(archive, "rb") as handle:
            return extract_pack_zip(handle, stage, cancel=cancel)
    try:
        stage = clips._root(stage)
        # ZipFile reads and indexes the whole central directory during construction.
        # Use its EOCD reader (including ZIP64) to bound that allocation first.
        end = zipfile._EndRecData(archive)
        if end is None:
            raise zipfile.BadZipFile("Missing ZIP end record")
        if (end[zipfile._ECD_ENTRIES_TOTAL] > MAX_PACK_FILES
                or not 0 <= end[zipfile._ECD_SIZE] <= MAX_CENTRAL_DIRECTORY_BYTES):
            raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's ZIP directory is too large.")
        with zipfile.ZipFile(archive) as bundle:
            infos = bundle.infolist()
            count = check_pack_entries(infos)
            for info in infos:
                if cancel is not None and cancel.is_set():
                    raise PackInstallCancelled()
                packs.extract_flat_entry(bundle, info, stage, cancel, manifest_limit=clips.MAX_MANIFEST_BYTES)
                if info.filename != "manifest.json":
                    try:
                        _validate_video(stage / info.filename)
                    except (OSError, ValueError, RuntimeError) as error:
                        raise packs._entry_rejected(info.filename) from error
            return count
    except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, RuntimeError, EOFError,
            zlib.error, ValueError) as error:
        raise PackInstallError("PACK_ARCHIVE_INVALID", "The pack file is not a valid zip archive.") from error


class ClipPackManager(packs.PackManager):
    dirname = CLIPS_PACKS_DIRNAME
    download_prefix = PACK_DOWNLOAD_PREFIX
    parse_catalog = staticmethod(parse_pack_catalog)
    extract_zip = staticmethod(extract_pack_zip)

    def __init__(self, clips_dir, **options):
        super().__init__(clips_dir, **options)
        self.media = clips.ClipMedia(media_route=CLIPS_PACKS_MEDIA_ROUTE, id_prefix="", allowed=_installed_clip)
        self._readers = {}

    def resolved_root(self):
        return _root(self.packs_dir())

    def _prepare_root(self):
        # Check the existing ancestors before mkdir can follow a junction.
        parent = self.packs_dir().absolute().parent
        while parent != parent.parent:
            try:
                parent.lstat()
                break
            except FileNotFoundError:
                parent = parent.parent
        if _root(parent) is None:
            raise PackInstallError("PACK_UNSAFE_TARGET", "The clips packs folder is not safe to use.")
        return super()._prepare_root()

    def manifest(self):
        with self._fs_lock:
            folders = {entry["folder"] for entry in self.installed()}
            return clips.build_clips_manifest(self.packs_dir(), pack_folders=folders)

    @contextmanager
    def open_media(self, token):
        with ExitStack() as stack:
            with self._fs_lock:
                video = stack.enter_context(self.media.open(self.packs_dir(), token))
                handle = video[0]
                folder = Path(handle.name).parent.name
                self._readers.setdefault(folder, set()).add(handle)
            try:
                yield video
            finally:
                with self._fs_lock:
                    handle.close()
                    readers = self._readers.get(folder)
                    if readers is not None:
                        readers.discard(handle)
                        if not readers:
                            del self._readers[folder]

    def close_pack_readers(self, folder):
        # On Windows even delete-sharing file handles block a parent rename.
        for handle in self._readers.pop(folder, ()):
            handle.close()

    def close(self, timeout=5.0):
        deadline = time.monotonic() + max(0.0, timeout)
        self.media.shutdown()
        stopped = super().close(timeout)
        if not self._fs_lock.acquire(timeout=max(0.0, deadline - time.monotonic())):
            return False
        try:
            for folder in tuple(self._readers):
                self.close_pack_readers(folder)
        finally:
            self._fs_lock.release()
        return stopped


def handle_get(handler, server, path, query):
    manager = server.CLIPS_PACKS
    name = path[len(CLIPS_PACKS_PREFIX):]
    if name == "manifest":
        return handler._send_api_success(manager.manifest(), compress=True)
    if name == "catalog":
        return handler._send_api_success(manager.get_catalog(refresh=packs._refresh_query(query)))
    if name == "status":
        return handler._send_api_success(manager.status())
    if name in {"install", "remove", "cancel", "play", "release"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path, body):
    manager = server.CLIPS_PACKS
    name = path[len(CLIPS_PACKS_PREFIX):]
    if name == "play":
        with manager._fs_lock:
            return clips.handle_playback(handler, manager.media, manager.packs_dir(), name, body)
    if name == "release":
        return clips.handle_playback(handler, manager.media, manager.packs_dir(), name, body)
    if name == "install":
        return handler._send_api_success({"job": manager.start_install(packs._pack_id_from(body))})
    if name == "remove":
        return handler._send_api_success(manager.remove_pack(packs._pack_id_from(body)))
    if name == "cancel":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_REQUEST", "Cancel accepts an empty JSON object.")
        return handler._send_api_success({"job": manager.cancel_install()})
    if name in {"manifest", "status", "catalog"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    return server.ROUTE_NOT_HANDLED
