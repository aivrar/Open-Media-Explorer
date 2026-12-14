"""Optional, verified WebGL2 packs. Personal shaders live in a separate read-only tree."""

from __future__ import annotations

import json
import threading
import zipfile
import zlib
from http import HTTPStatus
from pathlib import Path
from typing import BinaryIO

import worldmedia_clips as clips
import worldmedia_shaders as shaders
import worldmedia_models3d_packs as packs
from worldmedia_models3d_packs import (
    MAX_PACK_FILES, PACK_MARKER_FILENAME,
    PackInstallCancelled, PackInstallError, pack_target_allowed, packs_connector, read_pack_marker,
)
from worldmedia_security import ApiError

SHADERS_PACKS_DIRNAME = "shaders-packs"
SHADERS_PACKS_PREFIX = "/api/v1/shaders-packs/"
SHADERS_PACKS_MANIFEST_ROUTE = SHADERS_PACKS_PREFIX + "manifest"
PACK_DOWNLOAD_PREFIX = "https://github.com/aivrar/Open-Media-Explorer/releases/download/shader-packs/"
SHADERS_PACKS_CATALOG_URL = PACK_DOWNLOAD_PREFIX + "packs.json"
MAX_CENTRAL_DIRECTORY_BYTES = 1024 * 1024
MAX_PACK_ZIP_BYTES = 16 * 1024 * 1024
MAX_PACK_UNPACKED_BYTES = 64 * 1024 * 1024


def shaders_packs_dir(state_root: Path) -> Path:
    return Path(state_root) / SHADERS_PACKS_DIRNAME


def safe_pack_download_url(url, asset):
    return packs.safe_pack_download_url(url, asset, prefix=PACK_DOWNLOAD_PREFIX)


def parse_pack_catalog(data: object) -> list[dict]:
    return [pack for pack in packs.parse_pack_catalog(data, prefix=PACK_DOWNLOAD_PREFIX)
            if clips._valid_folder(pack["folder"]) and pack["bytes"] <= MAX_PACK_ZIP_BYTES
            and pack["count"] > 0 and 0 < pack["unpackedBytes"] <= MAX_PACK_UNPACKED_BYTES]


def _root(path):
    try:
        return clips._root(path)
    except (OSError, ValueError, RuntimeError):
        return None


def installed_packs(path: Path) -> list[dict]:
    root = _root(path)
    return packs.installed_packs(root, marker_reader=_shader_marker) if root else []


def _shader_marker(folder, expected_folder):
    marker = read_pack_marker(folder, expected_folder)
    return marker if marker and marker["sha256"] and marker["count"] else None


NOTICES = {"LICENSE", "THIRD_PARTY_NOTICES.md"}


def check_pack_entries(infos):
    packs.check_flat_entries(infos, max_files=MAX_PACK_FILES, max_bytes=MAX_PACK_UNPACKED_BYTES)
    names = {info.filename for info in infos}
    if not (NOTICES | {"manifest.json"}) <= names:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack is missing its manifest or license notices.")
    names.difference_update(NOTICES | {"manifest.json"})
    for info in infos:
        name = info.filename
        if name in names and not shaders.valid_shader_name(name):
            raise packs._entry_rejected(name)
        limit = clips.MAX_MANIFEST_BYTES if name == "manifest.json" else shaders.MAX_SHADER_BYTES
        if not 0 < info.file_size <= limit:
            raise packs._entry_rejected(name)
    if not names:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack contains no shaders.")
    return names


def check_manifest(stage, names):
    try:
        data = json.loads(shaders.read_text(stage / "manifest.json", clips.MAX_MANIFEST_BYTES))
        rows = data.get("shaders") if isinstance(data, dict) else None
        if not isinstance(rows, list) or len(rows) != len(names):
            raise ValueError
        listed = {row.get("file") for row in rows if isinstance(row, dict) and isinstance(row.get("file"), str)}
        if listed != names:
            raise ValueError
    except (OSError, ValueError, RuntimeError):
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack manifest does not match its shader files.") from None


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
            names = check_pack_entries(infos)
            for info in infos:
                if cancel is not None and cancel.is_set():
                    raise PackInstallCancelled()
                packs.extract_flat_entry(bundle, info, stage, cancel, manifest_limit=clips.MAX_MANIFEST_BYTES)
                if info.filename != "manifest.json":
                    try:
                        path = stage / info.filename
                        if info.filename in NOTICES:
                            if not shaders.read_text(path).strip():
                                raise ValueError("Empty license notice")
                        else:
                            shaders.read_shader(path)
                    except (OSError, ValueError, RuntimeError) as error:
                        raise packs._entry_rejected(info.filename) from error
            check_manifest(stage, names)
            return len(names)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, RuntimeError, EOFError,
            zlib.error, ValueError) as error:
        raise PackInstallError("PACK_ARCHIVE_INVALID", "The pack file is not a valid zip archive.") from error


class ShaderPackManager(packs.PackManager):
    dirname = SHADERS_PACKS_DIRNAME
    download_prefix = PACK_DOWNLOAD_PREFIX
    parse_catalog = staticmethod(parse_pack_catalog)
    extract_zip = staticmethod(extract_pack_zip)
    max_zip_bytes = MAX_PACK_ZIP_BYTES
    marker_reader = staticmethod(_shader_marker)

    def _validate_staged_pack(self, pack, count):
        if count != pack["count"]:
            raise PackInstallError("PACK_ARCHIVE_REJECTED", "The shader count differs from the release catalog.")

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
            raise PackInstallError("PACK_UNSAFE_TARGET", "The shader packs folder is not safe to use.")
        return super()._prepare_root()

    def manifest(self):
        with self._fs_lock:
            data = shaders.build_shaders_manifest(self.packs_dir(), installed=self.installed(),
                                                  prefix=SHADERS_PACKS_PREFIX)
            return {**data, "job": self.job_snapshot()}

    def file(self, encoded):
        with self._fs_lock:
            return shaders.shader_file(self.packs_dir(), encoded, managed=self.managed_folder)


def handle_get(handler, server, path, query):
    manager = server.SHADERS_PACKS
    name = path[len(SHADERS_PACKS_PREFIX):]
    if name == "manifest":
        return handler._send_api_success(manager.manifest(), compress=True)
    if name.startswith("files/"):
        return shaders.send_shader(handler, manager.file(name[6:]))
    if name == "catalog":
        return handler._send_api_success(manager.get_catalog(refresh=packs._refresh_query(query)))
    if name == "status":
        return handler._send_api_success(manager.status())
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path, body):
    manager = server.SHADERS_PACKS
    name = path[len(SHADERS_PACKS_PREFIX):]
    if name == "install":
        return handler._send_api_success({"job": manager.start_install(packs._pack_id_from(body))})
    if name == "remove":
        return handler._send_api_success(manager.remove_pack(packs._pack_id_from(body)))
    if name == "cancel":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_REQUEST", "Cancel accepts an empty JSON object.")
        return handler._send_api_success({"job": manager.cancel_install()})
    return server.ROUTE_NOT_HANDLED


def allowed_methods(name):
    if name in {"install", "remove", "cancel"}:
        return ("POST",)
    if name in {"catalog", "status"}:
        return ("GET", "HEAD")
    return shaders.allowed_methods(name)
