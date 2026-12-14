"""Downloadable 3D model packs for the Visualizer's "Built-in" source.

Packs are zip files published on the ``models3d-packs`` GitHub Release of
the app's own repository, listed by that release's ``packs.json``. An
installed pack is one plain folder ``models3d-packs/<folder>/`` inside the
app's data folder, separate from the user's own ``models3d/`` folder. Each
pack folder holds the pack's ``.glb`` models, its optional ``manifest.json``
(titles and tags, read by ``worldmedia_models3d``) and a hidden
``.worldmedia-pack.json`` marker that says the app put it there. Only such
marked folders are ever replaced or removed.

Routes (``handle_models3d_packs_route``), checked like the other control
routes (session token, Origin):

* ``GET`` / ``HEAD /api/v1/models3d-packs/manifest``: read-only manifest of
  all installed packs' ``.glb`` models.
* ``GET`` / ``HEAD /api/v1/models3d-packs/files/<rel_path>``: serve one
  installed pack ``.glb`` file (read only, strict path and magic checks).
* ``GET  /api/v1/models3d-packs/catalog[?refresh=1]``: the catalog with each
  pack's installed state, the installed packs and the current job.
* ``GET  /api/v1/models3d-packs/status``: the job and the installed packs
  (no network).
* ``POST /api/v1/models3d-packs/install`` ``{"id": ...}``: start one install.
* ``POST /api/v1/models3d-packs/cancel`` ``{}``: cancel the running install.
* ``POST /api/v1/models3d-packs/remove`` ``{"id": ...}``: remove a pack.

Downloads are HTTPS only, start at this release's download address and may
only be redirected to GitHub's release hosts (``pack_target_allowed``); the
connector also refuses private and local addresses. A pack is checked
against its catalog SHA-256 before it is opened, and every zip entry must be
a flat ``.glb`` (GLB magic, size limits) or ``manifest.json``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import stat
import sys
import tempfile
import threading
import time
import urllib.parse
import zipfile
import zlib
from datetime import datetime, timezone
from http import HTTPStatus
from pathlib import Path
from typing import Any, BinaryIO, Callable

import worldmedia_clips as local_files
import worldmedia_models3d as models3d
from worldmedia_media import MediaError, ResolvedTarget, SafeConnector
from worldmedia_security import ApiError

MODELS3D_PACKS_DIRNAME = "models3d-packs"
MODELS3D_PACKS_PREFIX = "/api/v1/models3d-packs/"
MODELS3D_PACKS_MANIFEST_ROUTE = "/api/v1/models3d-packs/manifest"
MODELS3D_PACKS_FILES_PREFIX = "/api/v1/models3d-packs/files/"
MODELS3D_PACKS_CATALOG_URL = "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/packs.json"
PACK_DOWNLOAD_PREFIX = "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/"
PACK_DOWNLOAD_HOSTS = frozenset({
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
})
DEFAULT_USER_AGENT = "WorldMediaWindows (https://github.com/aivrar/Open-Media-Explorer)"

PACK_CATALOG_CACHE_SECONDS = 600
MAX_CATALOG_BYTES = 512 * 1024
MAX_PACK_ZIP_BYTES = 1024 * 1024 * 1024
MAX_PACK_UNPACKED_BYTES = 1200 * 1024 * 1024
MAX_PACK_FILES = 1000
MAX_PACKS = 200
MAX_MARKER_BYTES = 16 * 1024
MAX_PREVIEW_ITEMS = 8
PACK_MARKER_FILENAME = ".worldmedia-pack.json"
PACK_DOWNLOADS_DIRNAME = ".pack-downloads"
# Hidden working folders inside models3d/ (never listed as models).
_STAGE_PREFIX = ".pack-stage-"
_BACKUP_PREFIX = ".pack-old-"
_TRASH_PREFIX = ".pack-trash-"

PACK_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,60}$")
PACK_FOLDER_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,60}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
PACK_ASSET_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.zip$")
PACK_VERSION_RE = re.compile(r"^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$")
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")
_CHUNK = 256 * 1024

JOB_STATES = ("idle", "running", "done", "cancelled", "error")


class PackInstallError(Exception):
    """A pack install that failed for a reason the user can be told."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class PackInstallCancelled(PackInstallError):
    def __init__(self) -> None:
        super().__init__("PACK_CANCELLED", "The pack download was canceled.")


def models3d_packs_dir(state_root: Path) -> Path:
    """The downloaded 3D model packs folder inside the data folder (it may not exist)."""
    return Path(state_root) / MODELS3D_PACKS_DIRNAME


class _CatalogUnavailable(Exception):
    def __init__(self, message: str, *, offline: bool) -> None:
        super().__init__(message)
        self.message = message
        self.offline = offline


def _reject_constant(_value: str):
    raise ValueError("non-finite number")


def _clean_text(value: object, limit: int) -> str | None:
    """Plain one-line text (control characters removed, spaces collapsed), or
    None when ``value`` is not a string."""
    if not isinstance(value, str):
        return None
    return " ".join(_CONTROL_CHARS.sub(" ", value).split())[:limit]


def _int_in(value: object, low: int, high: int) -> int | None:
    if isinstance(value, bool) or not isinstance(value, int) or value < low or value > high:
        return None
    return value


def valid_pack_id(value: object) -> bool:
    return isinstance(value, str) and bool(PACK_ID_RE.fullmatch(value))


def valid_pack_folder(value: object) -> bool:
    """A pack's folder name: lower-case letters, digits, dash, underscore; never
    a reserved Windows device name."""
    return (isinstance(value, str) and bool(PACK_FOLDER_RE.fullmatch(value))
            and models3d._valid_folder_segment(value) and not models3d._reserved(value))


def safe_pack_download_url(url: object, asset: object, *, prefix: str = PACK_DOWNLOAD_PREFIX) -> str | None:
    """``url`` when it is exactly this release's download address for the zip
    ``asset`` (HTTPS, github.com, no port, no credentials, no query)."""
    if not isinstance(url, str) or not isinstance(asset, str):
        return None
    if not PACK_ASSET_RE.fullmatch(asset) or ".." in asset:
        return None
    if len(url) > 2048 or url != prefix + asset:
        return None
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) > 126 for ch in url) or "%" in url:
        return None
    try:
        parsed = urllib.parse.urlsplit(url)
        port = parsed.port
    except ValueError:
        return None
    if (parsed.scheme != "https" or (parsed.hostname or "") != "github.com" or port is not None
            or parsed.username is not None or parsed.password is not None or parsed.query or parsed.fragment):
        return None
    if parsed.path != urllib.parse.urlsplit(prefix).path + asset:
        return None
    return url


def _url_allowed(url: object) -> bool:
    """An HTTPS address on one of GitHub's release hosts, default port."""
    if not isinstance(url, str):
        return False
    try:
        parsed = urllib.parse.urlsplit(url)
        port = parsed.port
    except ValueError:
        return False
    host = (parsed.hostname or "").rstrip(".").lower()
    return (parsed.scheme.lower() == "https" and host in PACK_DOWNLOAD_HOSTS and port in (None, 443)
            and parsed.username is None and parsed.password is None)


def pack_target_allowed(target: ResolvedTarget) -> bool:
    """Every hop (the first address and each redirect) must be HTTPS to one of
    GitHub's release hosts on the default port."""
    return target.scheme == "https" and target.host in PACK_DOWNLOAD_HOSTS and _url_allowed(target.url)


def packs_connector() -> SafeConnector:
    """Public addresses only (the connector's default), GitHub release hosts only."""
    return SafeConnector(target_policy=pack_target_allowed, idle_timeout=30)


def parse_pack(item: object, *, prefix: str = PACK_DOWNLOAD_PREFIX) -> dict | None:
    """One catalog pack with safe fields only, or None when anything required
    is missing or malformed."""
    if not isinstance(item, dict):
        return None
    pack_id = item.get("id")
    folder = item.get("folder")
    if not valid_pack_id(pack_id) or not valid_pack_folder(folder):
        return None
    title = _clean_text(item.get("title"), 120)
    description = _clean_text(item.get("description"), 600)
    version = item.get("version")
    if not title or description is None:
        return None
    if not isinstance(version, str) or not PACK_VERSION_RE.fullmatch(version):
        return None
    count = _int_in(item.get("count"), 0, MAX_PACK_FILES)
    size = _int_in(item.get("bytes"), 1, MAX_PACK_ZIP_BYTES)
    unpacked = _int_in(item.get("unpackedBytes"), 0, MAX_PACK_UNPACKED_BYTES)
    if count is None or size is None or unpacked is None:
        return None
    sha = item.get("sha256")
    if not isinstance(sha, str) or not SHA256_RE.fullmatch(sha):
        return None
    asset = item.get("asset")
    url = safe_pack_download_url(item.get("url"), asset, prefix=prefix)
    if url is None:
        return None
    preview_raw = item.get("preview", [])
    if not isinstance(preview_raw, list):
        return None
    preview = []
    for entry in preview_raw:
        text = _clean_text(entry, 80)
        if text:
            preview.append(text)
        if len(preview) >= MAX_PREVIEW_ITEMS:
            break
    return {
        "id": pack_id, "folder": folder, "title": title, "description": description, "version": version,
        "count": count, "bytes": size, "unpackedBytes": unpacked, "sha256": sha, "asset": asset, "url": url,
        "preview": preview,
    }


def parse_pack_catalog(data: object, *, prefix: str = PACK_DOWNLOAD_PREFIX) -> list[dict]:
    """The valid packs of a ``packs.json`` (``{"packs": [...]}``); malformed
    entries and later duplicates of an id or folder are left out."""
    packs = data.get("packs") if isinstance(data, dict) else None
    if not isinstance(packs, list):
        raise ValueError("packs.json has no packs list")
    result: list[dict] = []
    ids: set[str] = set()
    folders: set[str] = set()
    for item in packs[:MAX_PACKS * 4]:
        pack = parse_pack(item, prefix=prefix)
        if pack is None or pack["id"] in ids or pack["folder"] in folders:
            continue
        ids.add(pack["id"])
        folders.add(pack["folder"])
        result.append(pack)
        if len(result) >= MAX_PACKS:
            break
    return result


def _is_link(info: os.stat_result) -> bool:
    return models3d._is_link(info)


def read_pack_marker(folder: Path, expected_folder: str) -> dict | None:
    """The ``.worldmedia-pack.json`` marker of the pack folder ``folder``
    (named ``expected_folder``), or None when it is missing, a link, not a
    regular file, too large, not JSON, or names another folder."""
    path = Path(folder) / PACK_MARKER_FILENAME
    try:
        with local_files._open_regular(path.absolute(), MAX_MARKER_BYTES) as (handle, info):
            raw = handle.read(MAX_MARKER_BYTES + 1)
        if len(raw) != info.st_size:
            return None
        data = json.loads(raw.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (OSError, ValueError, RuntimeError):
        return None
    if not isinstance(data, dict):
        return None
    pack_id = data.get("id")
    version = data.get("version")
    if not valid_pack_id(pack_id) or data.get("folder") != expected_folder or not valid_pack_folder(expected_folder):
        return None
    if not isinstance(version, str) or not PACK_VERSION_RE.fullmatch(version):
        return None
    sha = data.get("sha256")
    return {
        "id": pack_id,
        "folder": expected_folder,
        "version": version,
        "title": _clean_text(data.get("title"), 120) or pack_id,
        "count": _int_in(data.get("count"), 0, MAX_PACK_FILES) or 0,
        "sha256": sha if isinstance(sha, str) and SHA256_RE.fullmatch(sha) else "",
        "installedAt": _clean_text(data.get("installedAt"), 40) or "",
    }


def _resolved_root(models_dir: Path) -> Path | None:
    try:
        root = Path(models_dir)
        if not root.is_dir():
            return None
        return root.resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        return None


def _managed_folder(root: Path, name: str, *, marker_reader=read_pack_marker) -> dict | None:
    """The marker of ``root/name`` when that is a real folder (no link or
    junction) directly inside ``root`` holding a valid marker for itself."""
    if not valid_pack_folder(name):
        return None
    folder = root / name
    try:
        info = os.lstat(folder)
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            return None
        if folder.resolve(strict=True).parent != root:
            return None
    except (OSError, RuntimeError, ValueError):
        return None
    return marker_reader(folder, name)


def installed_packs(models_dir: Path, *, marker_reader=read_pack_marker) -> list[dict]:
    """The packs installed in ``models_dir`` (folders with a valid marker),
    sorted by folder; nothing is created."""
    root = _resolved_root(models_dir)
    if root is None:
        return []
    try:
        names = sorted(os.listdir(root))
    except OSError:
        return []
    found: list[dict] = []
    ids: set[str] = set()
    for name in names:
        if name.startswith("."):
            continue
        marker = _managed_folder(root, name, marker_reader=marker_reader)
        if marker is None or marker["id"] in ids:
            continue
        ids.add(marker["id"])
        found.append(marker)
    return found


def _remove_tree(path: Path) -> bool:
    """Deletes a folder this module made (links inside are removed, never
    followed); True when it is gone."""
    def retry_writable(function, target, _error):
        try:
            if _is_link(os.lstat(target)):
                return
            os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
            function(target)
        except OSError:
            pass

    try:
        if sys.version_info >= (3, 12):
            shutil.rmtree(path, onexc=retry_writable)
        else:  # pragma: no cover - older Pythons
            shutil.rmtree(path, onerror=lambda function, target, info: retry_writable(function, target, info))
    except OSError:
        pass
    return not os.path.lexists(path)


def _same_directory(path: Path, original: os.stat_result) -> bool:
    try:
        current = os.lstat(path)
        return not _is_link(current) and stat.S_ISDIR(current.st_mode) and os.path.samestat(current, original)
    except OSError:
        return False


def _entry_rejected(name: str) -> PackInstallError:
    return PackInstallError("PACK_ARCHIVE_REJECTED", f"The pack contains a file that is not allowed ({name[:60]!r}).")


def check_flat_entries(infos, *, max_files, max_bytes):
    """Common ZIP constraints, before format-specific name, size and magic checks."""
    if len(infos) > max_files:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack has too many files.")
    seen: set[str] = set()
    total = 0
    for info in infos:
        name = info.filename
        printable = isinstance(name, str) and name.isascii() and not _CONTROL_CHARS.search(name)
        if (not printable or info.orig_filename != name or not name or len(name) > 160
                or "/" in name or "\\" in name or ".." in name or ":" in name or name.startswith(".")
                or info.is_dir() or info.external_attr & (stat.FILE_ATTRIBUTE_DIRECTORY | stat.FILE_ATTRIBUTE_REPARSE_POINT)):
            raise _entry_rejected(str(name))
        mode = (info.external_attr >> 16) & 0xFFFF
        if stat.S_IFMT(mode) not in (0, stat.S_IFREG):
            raise _entry_rejected(name)
        if info.flag_bits & 0x1 or info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise _entry_rejected(name)
        key = name.lower()
        if key in seen:
            raise _entry_rejected(name)
        seen.add(key)
        total += info.file_size
        if info.file_size < 0 or total > max_bytes:
            raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack unpacks to more than the safety limit.")


def check_pack_entries(infos: list[zipfile.ZipInfo]) -> int:
    """Checks every entry of a pack zip before anything is written; returns
    the number of models. Allowed: flat ``.glb`` files (valid model names,
    12 bytes to ``MAX_MODEL3D_FILE_BYTES``) and one ``manifest.json``."""
    check_flat_entries(infos, max_files=MAX_PACK_FILES, max_bytes=MAX_PACK_UNPACKED_BYTES)
    models = 0
    for info in infos:
        name = info.filename
        if name == models3d.MANIFEST_FILENAME:
            if info.file_size > models3d.MAX_MANIFEST_BYTES:
                raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's manifest.json is too large.")
        elif models3d._valid_file_segment(name) and models3d.valid_model3d_name(name):
            if info.file_size < 12 or info.file_size > models3d.MAX_MODEL3D_FILE_BYTES:
                raise PackInstallError("PACK_ARCHIVE_REJECTED", f"The model {name[:60]!r} has a size that is not allowed.")
            models += 1
        else:
            raise _entry_rejected(name)
    if models == 0:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack has no 3D models.")
    return models


def extract_pack_zip(archive: Path | BinaryIO, stage: Path, *, cancel: threading.Event | None = None) -> int:
    """Checks the pack zip ``archive`` and writes its files into the empty
    folder ``stage``; returns the number of models. Raises PackInstallError
    (the caller deletes ``stage``)."""
    stage = Path(stage)
    try:
        with zipfile.ZipFile(archive) as bundle:
            infos = bundle.infolist()
            models = check_pack_entries(infos)
            for info in infos:
                if cancel is not None and cancel.is_set():
                    raise PackInstallCancelled()
                _extract_entry(bundle, info, stage, cancel)
            return models
    except PackInstallError:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, NotImplementedError, RuntimeError, EOFError, zlib.error,
            ValueError) as error:
        raise PackInstallError("PACK_ARCHIVE_INVALID", "The pack file is not a valid zip archive.") from error


def _extract_entry(bundle: zipfile.ZipFile, info: zipfile.ZipInfo, stage: Path, cancel) -> None:
    extract_flat_entry(bundle, info, stage, cancel, manifest_limit=models3d.MAX_MANIFEST_BYTES,
                       magic=models3d.GLB_MAGIC)


def extract_flat_entry(bundle, info, stage, cancel, *, manifest_limit, magic=None):
    """Write a prechecked entry exclusively. Video callers validate the finished file."""
    name = info.filename
    destination = stage / name
    if destination.parent != stage:
        raise _entry_rejected(name)
    with bundle.open(info) as source:
        if name == "manifest.json":
            raw = source.read(manifest_limit + 1)
            if len(raw) != info.file_size or len(raw) > manifest_limit:
                raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's manifest.json is not what it claims.")
            try:
                data = json.loads(raw.decode("utf-8-sig"), parse_constant=_reject_constant)
            except (ValueError, UnicodeDecodeError, RecursionError):
                raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's manifest.json is not valid JSON.") from None
            if not isinstance(data, dict):
                raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's manifest.json is not valid.")
            with open(destination, "xb") as output:
                output.write(raw)
            return
        head = source.read(len(magic)) if magic else b""
        if magic and head != magic:
            raise PackInstallError("PACK_ARCHIVE_REJECTED", f"{name[:60]!r} is not a GLB model.")
        written = len(head)
        with open(destination, "xb") as output:
            output.write(head)
            while True:
                if cancel is not None and cancel.is_set():
                    raise PackInstallCancelled()
                chunk = source.read(_CHUNK)
                if not chunk:
                    break
                written += len(chunk)
                if written > info.file_size:
                    raise PackInstallError("PACK_ARCHIVE_REJECTED", f"{name[:60]!r} is larger than it claims.")
                output.write(chunk)
    if written != info.file_size:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", f"{name[:60]!r} is not the size it claims.")


def _content_length(response: Any) -> int | None:
    getheader = getattr(response, "getheader", None)
    raw = getheader("Content-Length") if callable(getheader) else None
    if isinstance(raw, str):
        text = raw.strip()
        if text.isascii() and text.isdigit():
            return int(text)
    return None


def _idle_job() -> dict:
    return {
        "state": "idle", "packId": "", "title": "", "phase": "", "downloaded": 0, "total": 0, "percent": 0.0,
        "error": "", "errorCode": "", "cancelling": False,
    }


class PackManager:
    """Shared release catalog, downloads and atomic install/remove for Visualizer packs."""

    dirname: str
    download_prefix: str
    max_zip_bytes = MAX_PACK_ZIP_BYTES
    marker_reader = staticmethod(read_pack_marker)

    def managed_folder(self, root, name):
        return _managed_folder(root, name, marker_reader=self.marker_reader)

    def resolved_root(self) -> Path | None:
        return _resolved_root(self.packs_dir())

    def parse_catalog(self, data: object) -> list[dict]:
        return parse_pack_catalog(data, prefix=self.download_prefix)

    def extract_zip(self, archive, stage, *, cancel):
        raise NotImplementedError

    def close_pack_readers(self, folder: str) -> None:
        """Let subclasses close file handles before Windows renames a pack."""

    def _validate_staged_pack(self, pack, count):
        """Check format-specific agreement with the release catalog."""

    def __init__(
        self,
        packs_dir: Callable[[], Path] | Path,
        *,
        connector: SafeConnector | None = None,
        catalog_url: str | None = None,
        user_agent: str = DEFAULT_USER_AGENT,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._packs_dir_source = packs_dir
        self._connector = connector
        self._catalog_url = catalog_url or self.download_prefix + "packs.json"
        self._user_agent = user_agent
        self._clock = clock
        self._lock = threading.RLock()
        self._fetch_lock = threading.Lock()
        self._fs_lock = threading.RLock()
        self._closing = threading.Event()
        self._catalog_packs: list[dict] | None = None
        self._catalog_at = 0.0
        self._job = _idle_job()
        self._cancel: threading.Event | None = None
        self._thread: threading.Thread | None = None

    # -- basics -----------------------------------------------------------

    def packs_dir(self) -> Path:
        source = self._packs_dir_source
        return Path(source() if callable(source) else source)

    @property
    def connector(self) -> SafeConnector:
        if self._connector is None:
            self._connector = packs_connector()
        return self._connector

    def job_snapshot(self) -> dict:
        with self._lock:
            return dict(self._job)

    def _set_job(self, **fields: Any) -> None:
        with self._lock:
            self._job.update(fields)

    def installed(self) -> list[dict]:
        with self._fs_lock:
            root = self.resolved_root()
            return installed_packs(root, marker_reader=self.marker_reader) if root is not None else []

    def status(self) -> dict:
        """The job and the installed packs; never touches the network."""
        with self._fs_lock:
            return {"installed": self.installed(), "job": self.job_snapshot()}

    def _running(self) -> bool:
        return self._job["state"] == "running"

    # -- catalog ----------------------------------------------------------

    def _fetch_catalog(self) -> list[dict]:
        if not _url_allowed(self._catalog_url):
            raise _CatalogUnavailable("The pack list address is not allowed.", offline=False)
        try:
            upstream = self.connector.open(
                self._catalog_url,
                headers={"User-Agent": self._user_agent, "Accept": "application/json"},
                cancel=self._closing,
            )
        except MediaError as error:
            raise _CatalogUnavailable("GitHub could not be reached for the pack list.", offline=True) from error
        chunks: list[bytes] = []
        try:
            if not _url_allowed(upstream.url):
                raise _CatalogUnavailable("The pack list came from an address that is not allowed.", offline=False)
            status = int(upstream.response.status)
            if status != 200:
                raise _CatalogUnavailable(f"GitHub answered HTTP {status} for the pack list.", offline=False)
            declared = _content_length(upstream.response)
            if declared is not None and declared > MAX_CATALOG_BYTES:
                raise _CatalogUnavailable("The pack list is too large.", offline=False)
            total = 0
            for chunk in upstream.iter_chunks(cancel=self._closing):
                total += len(chunk)
                if total > MAX_CATALOG_BYTES:
                    raise _CatalogUnavailable("The pack list is too large.", offline=False)
                chunks.append(chunk)
        except MediaError as error:
            raise _CatalogUnavailable("The pack list could not be read from GitHub.", offline=True) from error
        except OSError as error:
            raise _CatalogUnavailable("The pack list could not be read from GitHub.", offline=True) from error
        finally:
            upstream.close()
        try:
            data = json.loads(b"".join(chunks).decode("utf-8-sig"), parse_constant=_reject_constant)
            return self.parse_catalog(data)
        except (ValueError, UnicodeDecodeError, RecursionError) as error:
            raise _CatalogUnavailable("The pack list is not valid.", offline=False) from error

    def _catalog(self, refresh: bool) -> tuple[list[dict] | None, bool, str]:
        """``(packs or None, offline, error message)``: the cached catalog
        while it is fresh (unless ``refresh``), else a new copy; on failure
        the last good copy, if any."""
        with self._fetch_lock:
            with self._lock:
                cached = self._catalog_packs
                fresh = (cached is not None and not refresh
                         and self._clock() - self._catalog_at < PACK_CATALOG_CACHE_SECONDS)
            if fresh:
                return cached, False, ""
            try:
                packs = self._fetch_catalog()
            except _CatalogUnavailable as error:
                return cached, error.offline, error.message
            with self._lock:
                self._catalog_packs = packs
                self._catalog_at = self._clock()
            return packs, False, ""

    def get_catalog(self, refresh: bool = False) -> dict:
        packs, offline, error = self._catalog(refresh)
        state = self.status()
        installed = state["installed"]
        by_id = {entry["id"]: entry for entry in installed}
        root = self.resolved_root()
        listed = []
        for pack in packs or []:
            local = by_id.get(pack["id"])
            item = {key: (list(value) if isinstance(value, list) else value) for key, value in pack.items()}
            item["installed"] = local is not None
            item["installedVersion"] = local["version"] if local else ""
            item["updateAvailable"] = local is not None and local["version"] != pack["version"]
            item["folderInUse"] = local is None and root is not None and os.path.lexists(root / pack["folder"])
            listed.append(item)
        return {
            "packs": listed,
            "installed": installed,
            "job": state["job"],
            "offline": offline,
            "catalogError": error,
        }

    # -- install ----------------------------------------------------------

    def _check_target(self, pack: dict) -> None:
        """Refuses (409) when the pack's folder exists and is a link, not a
        folder, or not this pack's own marked folder. Creates nothing."""
        root = self.resolved_root()
        if root is None:
            return
        if any(entry["id"] == pack["id"] and entry["folder"] != pack["folder"] for entry in self.installed()):
            raise ApiError(HTTPStatus.CONFLICT, "PACK_FOLDER_CHANGED",
                           "Remove the previous version before installing this pack in a different folder.")
        target = root / pack["folder"]
        try:
            info = os.lstat(target)
        except FileNotFoundError:
            return
        except OSError:
            raise ApiError(HTTPStatus.CONFLICT, "PACK_UNSAFE_TARGET", "The pack's folder cannot be checked.") from None
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise ApiError(HTTPStatus.CONFLICT, "PACK_UNSAFE_TARGET",
                           f"{self.dirname}/{pack['folder']} is a link or a file, so the pack cannot be put there.")
        marker = self.managed_folder(root, pack["folder"])
        if marker is None or marker["id"] != pack["id"]:
            raise ApiError(HTTPStatus.CONFLICT, "PACK_FOLDER_IN_USE",
                           f"{self.dirname}/{pack['folder']} already exists and is not managed by this pack.")

    def start_install(self, pack_id: object) -> dict:
        if not valid_pack_id(pack_id):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_ID", "That is not a valid pack id.")
        with self._lock:
            if self._closing.is_set():
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACKS_CLOSING", "The app is closing.")
            if self._running():
                raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "Another pack is being installed.")
        packs, _offline, error = self._catalog(False)
        if packs is None:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACK_CATALOG_UNAVAILABLE",
                           error or "The pack list is not available.", True)
        pack = next((entry for entry in packs if entry["id"] == pack_id), None)
        if pack is None:
            raise ApiError(HTTPStatus.NOT_FOUND, "PACK_NOT_FOUND", "That pack is not in the pack list.")
        with self._fs_lock:
            self._check_target(pack)
            with self._lock:
                if self._closing.is_set():
                    raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACKS_CLOSING", "The app is closing.")
                if self._running():
                    raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "Another pack is being installed.")
                cancel = threading.Event()
                self._cancel = cancel
                self._job = _idle_job()
                self._job.update(state="running", jobId=secrets.token_hex(12), packId=pack["id"],
                                 title=pack["title"], phase="downloading",
                                 total=pack["bytes"])
                thread = threading.Thread(
                    target=self._run_install, args=(dict(pack), cancel), name=f"{self.dirname}-{pack['id']}", daemon=True,
                )
                self._thread = thread
                thread.start()
                return dict(self._job)

    def cancel_install(self) -> dict:
        with self._lock:
            if self._running() and self._cancel is not None:
                self._cancel.set()
                self._job["cancelling"] = True
            return dict(self._job)

    def close(self, timeout: float = 5.0) -> bool:
        """Cancels a running install and waits for it (up to ``timeout``)."""
        self._closing.set()
        with self._lock:
            if self._cancel is not None:
                self._cancel.set()
            thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(max(0.0, timeout))
            return not thread.is_alive()
        return True

    def _run_install(self, pack: dict, cancel: threading.Event) -> None:
        stage: Path | None = None
        stage_info = None
        downloads: Path | None = None
        downloads_info = None
        root_info = None
        outcome: dict = {"state": "error", "error": "The pack could not be installed.",
                         "errorCode": "PACK_INSTALL_FAILED"}
        try:
            root = self._prepare_root()
            root_info = os.lstat(root)
            with self._fs_lock:
                self._clean_leftovers(root)
            downloads = root / PACK_DOWNLOADS_DIRNAME
            downloads_info = self._prepare_download_dir(downloads, root)
            with tempfile.NamedTemporaryFile(prefix=f"{pack['id']}-", suffix=".zip.part", dir=downloads) as output:
                digest = self._download(pack, output, cancel)
                self._set_job(phase="verifying")
                if not hmac.compare_digest(digest, pack["sha256"]):
                    raise PackInstallError("PACK_CHECKSUM_MISMATCH",
                                           "The downloaded pack does not match its SHA-256 checksum.")
                if cancel.is_set():
                    raise PackInstallCancelled()
                if self.resolved_root() != root or not _same_directory(root, root_info):
                    raise PackInstallError("PACK_UNSAFE_TARGET", "The packs folder changed during the download.")
                self._set_job(phase="extracting")
                candidate = root / f"{_STAGE_PREFIX}{pack['folder']}-{secrets.token_hex(6)}"
                os.mkdir(candidate)
                stage_info = os.lstat(candidate)
                stage = candidate
                output.flush()
                count = self.extract_zip(output, stage, cancel=cancel)
                self._validate_staged_pack(pack, count)
            with self._fs_lock:
                if cancel.is_set():
                    raise PackInstallCancelled()
                if (self.resolved_root() != root or not _same_directory(root, root_info)
                        or not _same_directory(stage, stage_info)):
                    raise PackInstallError("PACK_UNSAFE_TARGET", "The packs folder changed during installation.")
                try:
                    self._check_target(pack)
                except ApiError as error:
                    raise PackInstallError(error.code, str(error)) from error
                self._write_marker(stage, pack, count)
                self._replace_folder(root, stage, pack)
            stage = None
            outcome = {"state": "done", "error": "", "errorCode": ""}
        except PackInstallCancelled:
            outcome = {"state": "cancelled", "error": "", "errorCode": ""}
        except PackInstallError as error:
            outcome = {"state": "error", "error": error.message, "errorCode": error.code}
        except Exception:  # noqa: BLE001 - a worker must always finish its job
            if cancel.is_set():
                outcome = {"state": "cancelled", "error": "", "errorCode": ""}
        finally:
            safe_root = root_info is not None and _same_directory(root, root_info)
            if safe_root and stage is not None and _same_directory(stage, stage_info):
                _remove_tree(stage)
            if safe_root and downloads_info is not None and _same_directory(downloads, downloads_info):
                try:
                    downloads.rmdir()
                except OSError:
                    pass
            with self._lock:
                self._job.update(outcome)
                self._job["cancelling"] = False
                if outcome["state"] == "done":
                    self._job["percent"] = 100.0

    def _prepare_root(self) -> Path:
        """The packs folder, made now if needed (only when a pack is installed)."""
        root = self.packs_dir()
        try:
            root.mkdir(parents=True, exist_ok=True)
            resolved = self.resolved_root()
        except (OSError, RuntimeError) as error:
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The packs folder could not be made.") from error
        if resolved is None:
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The packs folder is not a folder.")
        return resolved

    @staticmethod
    def _prepare_download_dir(path: Path, root: Path) -> os.stat_result | None:
        """Check the working folder and return its identity if we created it."""
        try:
            created = True
            try:
                path.mkdir()
            except FileExistsError:
                created = False
            info = os.lstat(path)
            if _is_link(info) or not stat.S_ISDIR(info.st_mode) or path.resolve(strict=True).parent != root:
                raise PackInstallError("PACK_UNSAFE_TARGET", "The pack download folder is not safe to use.")
        except OSError as error:
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The pack download folder could not be made.") from error
        return info if created else None

    def _clean_leftovers(self, root: Path) -> None:
        """Recover or clear marked folders an interrupted operation left behind."""
        try:
            names = os.listdir(root)
        except OSError:
            return
        for name in names:
            match = re.fullmatch(r"\.pack-(stage|old|trash)-([a-z0-9_-]+)-[0-9a-f]{12}", name)
            if not match:
                continue
            path = root / name
            try:
                info = os.lstat(path)
            except OSError:
                continue
            if not stat.S_ISDIR(info.st_mode) or _is_link(info):
                continue
            if self.marker_reader(path, match[2]) is None:
                continue
            if not _same_directory(path, info):
                continue
            if match[1] == "old" and not self.managed_folder(root, match[2]):
                target = root / match[2]
                if not os.path.lexists(target):
                    try:
                        os.rename(path, target)
                    except OSError:
                        pass
            else:
                _remove_tree(path)

    def _download(self, pack: dict, output, cancel: threading.Event) -> str:
        """Streams the pack zip into ``output``; returns its SHA-256 (hex)."""
        url = safe_pack_download_url(pack.get("url"), pack.get("asset"), prefix=self.download_prefix)
        if url is None:
            raise PackInstallError("PACK_URL_REJECTED", "The pack's download address is not allowed.")
        try:
            upstream = self.connector.open(
                url, headers={"User-Agent": self._user_agent, "Accept": "application/octet-stream"}, cancel=cancel,
            )
        except MediaError as error:
            if cancel.is_set():
                raise PackInstallCancelled() from error
            if getattr(error, "code", "") in {"MEDIA_TARGET_REJECTED", "NON_GLOBAL_MEDIA_TARGET"}:
                raise PackInstallError("PACK_URL_REJECTED",
                                       "The pack download went to an address that is not allowed.") from error
            raise PackInstallError("PACK_DOWNLOAD_FAILED", "The pack could not be downloaded from GitHub.") from error
        digest = hashlib.sha256()
        downloaded = 0
        try:
            if not _url_allowed(upstream.url):
                raise PackInstallError("PACK_URL_REJECTED", "The pack download went to an address that is not allowed.")
            status = int(upstream.response.status)
            if status != 200:
                raise PackInstallError("PACK_DOWNLOAD_FAILED", f"GitHub answered HTTP {status} for the pack.")
            declared = _content_length(upstream.response)
            if declared is not None and declared > self.max_zip_bytes:
                raise PackInstallError("PACK_TOO_LARGE", "The pack is larger than the safety limit.")
            total = declared if declared else pack["bytes"]
            self._set_job(total=total)
            for chunk in upstream.iter_chunks(cancel=cancel):
                if cancel.is_set():
                    raise PackInstallCancelled()
                downloaded += len(chunk)
                if downloaded > self.max_zip_bytes:
                    raise PackInstallError("PACK_TOO_LARGE", "The pack is larger than the safety limit.")
                output.write(chunk)
                digest.update(chunk)
                if downloaded > total:
                    total = downloaded
                self._set_job(downloaded=downloaded, total=total,
                              percent=round(min(100.0, downloaded * 100.0 / total), 1) if total else 0.0)
        except MediaError as error:
            if cancel.is_set():
                raise PackInstallCancelled() from error
            raise PackInstallError("PACK_DOWNLOAD_FAILED", "The pack download stopped before it finished.") from error
        except OSError as error:
            if cancel.is_set():
                raise PackInstallCancelled() from error
            raise PackInstallError("PACK_DOWNLOAD_FAILED", "The pack could not be saved.") from error
        finally:
            upstream.close()
        if cancel.is_set():
            raise PackInstallCancelled()
        return digest.hexdigest()

    @staticmethod
    def _write_marker(stage: Path, pack: dict, count: int) -> None:
        marker = {
            "id": pack["id"],
            "folder": pack["folder"],
            "version": pack["version"],
            "title": pack["title"],
            "count": count,
            "sha256": pack["sha256"],
            "installedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        with open(stage / PACK_MARKER_FILENAME, "x", encoding="utf-8", newline="\n") as handle:
            json.dump(marker, handle, ensure_ascii=True, indent=2)
            handle.write("\n")

    def _replace_folder(self, root: Path, stage: Path, pack: dict) -> None:
        """Moves the staged pack to ``root/<folder>``. An existing folder is
        replaced only when it is this pack's own marked folder (moved aside,
        then deleted; moved back if the new one cannot be put in place)."""
        folder = pack["folder"]
        target = root / folder
        try:
            info = os.lstat(target)
        except FileNotFoundError:
            info = None
        except OSError as error:
            raise PackInstallError("PACK_UNSAFE_TARGET", "The pack's folder cannot be checked.") from error
        if info is None:
            try:
                os.rename(stage, target)
            except OSError as error:
                raise PackInstallError("PACK_REPLACE_FAILED", "The pack could not be put in the packs folder.") from error
            return
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise PackInstallError("PACK_UNSAFE_TARGET",
                                   f"{self.dirname}/{folder} is a link or a file, so the pack cannot be put there.")
        marker = self.managed_folder(root, folder)
        if marker is None or marker["id"] != pack["id"]:
            raise PackInstallError("PACK_FOLDER_IN_USE",
                                   f"{self.dirname}/{folder} already exists and is not managed by this pack.")
        backup = root / f"{_BACKUP_PREFIX}{folder}-{secrets.token_hex(6)}"
        try:
            self.close_pack_readers(folder)
            if not _same_directory(target, info):
                raise OSError("Pack directory changed")
            os.rename(target, backup)
        except OSError as error:
            raise PackInstallError("PACK_REPLACE_FAILED",
                                   "The installed pack is in use; close what uses it and try again.") from error
        try:
            os.rename(stage, target)
        except OSError as error:
            try:
                os.rename(backup, target)
            except OSError:
                pass
            raise PackInstallError("PACK_REPLACE_FAILED", "The new pack could not be put in place.") from error
        if _same_directory(backup, info) and self.marker_reader(backup, folder) == marker:
            _remove_tree(backup)

    # -- remove -----------------------------------------------------------

    def remove_pack(self, pack_id: object) -> dict:
        if not valid_pack_id(pack_id):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_ID", "That is not a valid pack id.")
        not_installed = ApiError(HTTPStatus.NOT_FOUND, "PACK_NOT_INSTALLED", "That pack is not installed.")
        with self._fs_lock:
            with self._lock:
                if self._closing.is_set():
                    raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACKS_CLOSING", "The app is closing.")
                if self._running() and self._job["packId"] == pack_id:
                    raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "That pack is being installed.")
            root = self.resolved_root()
            if root is None:
                raise not_installed
            match = next((entry for entry in self.installed() if entry["id"] == pack_id), None)
            if match is None:
                raise not_installed
            target = root / match["folder"]
            trash = root / f"{_TRASH_PREFIX}{match['folder']}-{secrets.token_hex(6)}"
            try:
                info = os.lstat(target)
                marker = self.managed_folder(root, match["folder"])
                if marker is None or marker["id"] != pack_id:
                    raise not_installed
                self.close_pack_readers(match["folder"])
                if not _same_directory(target, info):
                    raise OSError("Pack directory changed")
                os.rename(target, trash)
            except OSError:
                raise ApiError(HTTPStatus.CONFLICT, "PACK_REMOVE_FAILED",
                               "The pack is in use; close what uses it and try again.", True) from None
            if _same_directory(trash, info) and self.marker_reader(trash, match["folder"]) == marker:
                _remove_tree(trash)
            return {"removed": pack_id, "installed": self.installed()}


class Model3dPackManager(PackManager):
    dirname = MODELS3D_PACKS_DIRNAME
    download_prefix = PACK_DOWNLOAD_PREFIX
    extract_zip = staticmethod(extract_pack_zip)

    def __init__(self, models_dir: Callable[[], Path] | Path, **options):
        super().__init__(models_dir, **options)

    def models_dir(self) -> Path:
        return self.packs_dir()


# -- route ------------------------------------------------------------------

_GET_ROUTES = frozenset({"catalog", "status"})
_POST_ROUTES = frozenset({"install", "cancel", "remove"})


def _refresh_query(query: str) -> bool:
    """``refresh=1`` (or ``0``) once, nothing else."""
    if not query:
        return False
    try:
        pairs = urllib.parse.parse_qsl(query, keep_blank_values=True, strict_parsing=True)
    except ValueError:
        pairs = None
    if not pairs or len(pairs) != 1 or pairs[0][0] != "refresh" or pairs[0][1] not in {"0", "1"}:
        raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "The pack list accepts only refresh=1.")
    return pairs[0][1] == "1"


def _pack_id_from(body: object) -> str:
    if not isinstance(body, dict) or set(body) != {"id"} or not valid_pack_id(body.get("id")):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_REQUEST", 'Send {"id": "<pack id>"} only.')
    return body["id"]


def handle_models3d_packs_route(
    handler,
    method: str,
    path: str,
    query: str,
    *,
    manager: Model3dPackManager,
    authorize_get: Callable[[], None],
    authorize_post: Callable[[], dict],
) -> None:
    """``/api/v1/models3d-packs/...``. ``authorize_get`` checks a GET like
    the other control routes; ``authorize_post`` checks a POST (Origin,
    token, JSON body) and returns its body. Both raise ApiError."""
    try:
        if path == MODELS3D_PACKS_MANIFEST_ROUTE:
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "3D model packs do not accept query parameters.")
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "3D model packs support GET and HEAD only.")
            authorize_get()
            return handler._send_api_success(models3d.build_user_models3d_manifest(manager.models_dir()))
        if path.startswith(MODELS3D_PACKS_FILES_PREFIX):
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "3D model packs do not accept query parameters.")
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "3D model packs support GET and HEAD only.")
            authorize_get()
            return models3d.serve_user_model3d_file(
                handler, method, path[len(MODELS3D_PACKS_FILES_PREFIX):], manager.models_dir(),
            )
        name = path[len(MODELS3D_PACKS_PREFIX):] if path.startswith(MODELS3D_PACKS_PREFIX) else ""
        if name in _GET_ROUTES:
            if method != "GET":
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
            if name == "catalog":
                refresh = _refresh_query(query)
                authorize_get()
                return handler._send_api_success(manager.get_catalog(refresh=refresh))
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "This route accepts no query parameters.")
            authorize_get()
            return handler._send_api_success(manager.status())
        if name in _POST_ROUTES:
            if method != "POST":
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "This route accepts no query parameters.")
            body = authorize_post()
            if name == "install":
                return handler._send_api_success({"job": manager.start_install(_pack_id_from(body))})
            if name == "cancel":
                if body:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_REQUEST", "Cancel accepts an empty JSON object.")
                return handler._send_api_success({"job": manager.cancel_install()})
            return handler._send_api_success(manager.remove_pack(_pack_id_from(body)))
        raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")
    except ApiError as error:
        return handler._send_api_error(error)
    except OSError:
        handler.close_connection = True
        return None
