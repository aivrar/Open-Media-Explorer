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
from typing import Any, Callable

import worldmedia_models3d as models3d
from worldmedia_media import MediaError, ResolvedTarget, SafeConnector
from worldmedia_security import ApiError

MODELS3D_PACKS_DIRNAME = "models3d-packs"
MODELS3D_PACKS_PREFIX = "/api/v1/models3d-packs/"
MODELS3D_PACKS_MANIFEST_ROUTE = "/api/v1/models3d-packs/manifest"
MODELS3D_PACKS_FILES_PREFIX = "/api/v1/models3d-packs/files/"
MODELS3D_PACKS_CATALOG_URL = "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/packs.json"
PACK_DOWNLOAD_PREFIX = "https://github.com/aivrar/Open-Media-Explorer/releases/download/models3d-packs/"
_PACK_DOWNLOAD_PATH = "/aivrar/Open-Media-Explorer/releases/download/models3d-packs/"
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


def safe_pack_download_url(url: object, asset: object) -> str | None:
    """``url`` when it is exactly this release's download address for the zip
    ``asset`` (HTTPS, github.com, no port, no credentials, no query)."""
    if not isinstance(url, str) or not isinstance(asset, str):
        return None
    if not PACK_ASSET_RE.fullmatch(asset) or ".." in asset:
        return None
    if len(url) > 2048 or url != PACK_DOWNLOAD_PREFIX + asset:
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
    if parsed.path != _PACK_DOWNLOAD_PATH + asset:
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


def parse_pack(item: object) -> dict | None:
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
    url = safe_pack_download_url(item.get("url"), asset)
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


def parse_pack_catalog(data: object) -> list[dict]:
    """The valid packs of a ``packs.json`` (``{"packs": [...]}``); malformed
    entries and later duplicates of an id or folder are left out."""
    packs = data.get("packs") if isinstance(data, dict) else None
    if not isinstance(packs, list):
        raise ValueError("packs.json has no packs list")
    result: list[dict] = []
    ids: set[str] = set()
    folders: set[str] = set()
    for item in packs[:MAX_PACKS * 4]:
        pack = parse_pack(item)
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
        info = os.lstat(path)
        if _is_link(info) or not stat.S_ISREG(info.st_mode) or info.st_size > MAX_MARKER_BYTES:
            return None
        with open(path, "rb") as handle:
            raw = handle.read(MAX_MARKER_BYTES + 1)
        if len(raw) > MAX_MARKER_BYTES:
            return None
        data = json.loads(raw.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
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


def _managed_folder(root: Path, name: str) -> dict | None:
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
    return read_pack_marker(folder, name)


def installed_packs(models_dir: Path) -> list[dict]:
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
        marker = _managed_folder(root, name)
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


def _entry_rejected(name: str) -> PackInstallError:
    return PackInstallError("PACK_ARCHIVE_REJECTED", f"The pack contains a file that is not allowed ({name[:60]!r}).")


def check_pack_entries(infos: list[zipfile.ZipInfo]) -> int:
    """Checks every entry of a pack zip before anything is written; returns
    the number of models. Allowed: flat ``.glb`` files (valid model names,
    12 bytes to ``MAX_MODEL3D_FILE_BYTES``) and one ``manifest.json``."""
    if len(infos) > MAX_PACK_FILES:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack has too many files.")
    seen: set[str] = set()
    total = 0
    models = 0
    for info in infos:
        name = info.filename
        printable = isinstance(name, str) and name.isascii() and not _CONTROL_CHARS.search(name)
        if (not printable or not name or len(name) > 160 or "/" in name or "\\" in name or ".." in name
                or ":" in name or name.startswith(".") or info.is_dir()):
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
        if name == models3d.MANIFEST_FILENAME:
            if info.file_size > models3d.MAX_MANIFEST_BYTES:
                raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack's manifest.json is too large.")
        elif models3d._valid_file_segment(name) and models3d.valid_model3d_name(name):
            if info.file_size < 12 or info.file_size > models3d.MAX_MODEL3D_FILE_BYTES:
                raise PackInstallError("PACK_ARCHIVE_REJECTED", f"The model {name[:60]!r} has a size that is not allowed.")
            models += 1
        else:
            raise _entry_rejected(name)
        total += info.file_size
        if total > MAX_PACK_UNPACKED_BYTES:
            raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack unpacks to more than the safety limit.")
    if models == 0:
        raise PackInstallError("PACK_ARCHIVE_REJECTED", "The pack has no 3D models.")
    return models


def extract_pack_zip(archive: Path, stage: Path, *, cancel: threading.Event | None = None) -> int:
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
    name = info.filename
    destination = stage / name
    if destination.parent != stage:
        raise _entry_rejected(name)
    with bundle.open(info) as source:
        if name == models3d.MANIFEST_FILENAME:
            raw = source.read(models3d.MAX_MANIFEST_BYTES + 1)
            if len(raw) != info.file_size or len(raw) > models3d.MAX_MANIFEST_BYTES:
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
        head = source.read(4)
        if head != models3d.GLB_MAGIC:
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


class Model3dPackManager:
    """The pack catalog (cached), the installed packs and one install job at
    a time. ``models_dir`` is the 3D folder or a callable returning it (read
    on every use, so a changed folder is followed)."""

    def __init__(
        self,
        models_dir: Callable[[], Path] | Path,
        *,
        connector: SafeConnector | None = None,
        catalog_url: str = MODELS3D_PACKS_CATALOG_URL,
        user_agent: str = DEFAULT_USER_AGENT,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._models_dir_source = models_dir
        self._connector = connector
        self._catalog_url = catalog_url
        self._user_agent = user_agent
        self._clock = clock
        self._lock = threading.RLock()
        self._fetch_lock = threading.Lock()
        self._fs_lock = threading.Lock()
        self._closing = threading.Event()
        self._catalog_packs: list[dict] | None = None
        self._catalog_at = 0.0
        self._job = _idle_job()
        self._cancel: threading.Event | None = None
        self._thread: threading.Thread | None = None

    # -- basics -----------------------------------------------------------

    def models_dir(self) -> Path:
        source = self._models_dir_source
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
        return installed_packs(self.models_dir())

    def status(self) -> dict:
        """The job and the installed packs; never touches the network."""
        return {"job": self.job_snapshot(), "installed": self.installed()}

    def _running(self) -> bool:
        return self._job["state"] == "running"

    # -- catalog ----------------------------------------------------------

    def _fetch_catalog(self) -> list[dict]:
        try:
            upstream = self.connector.open(
                self._catalog_url,
                headers={"User-Agent": self._user_agent, "Accept": "application/json"},
                cancel=self._closing,
            )
        except MediaError as error:
            raise _CatalogUnavailable("GitHub could not be reached for the 3D pack list.", offline=True) from error
        chunks: list[bytes] = []
        try:
            if not _url_allowed(upstream.url):
                raise _CatalogUnavailable("The 3D pack list came from an address that is not allowed.", offline=False)
            status = int(upstream.response.status)
            if status != 200:
                raise _CatalogUnavailable(f"GitHub answered HTTP {status} for the 3D pack list.", offline=False)
            declared = _content_length(upstream.response)
            if declared is not None and declared > MAX_CATALOG_BYTES:
                raise _CatalogUnavailable("The 3D pack list is too large.", offline=False)
            total = 0
            for chunk in upstream.iter_chunks(cancel=self._closing):
                total += len(chunk)
                if total > MAX_CATALOG_BYTES:
                    raise _CatalogUnavailable("The 3D pack list is too large.", offline=False)
                chunks.append(chunk)
        except MediaError as error:
            raise _CatalogUnavailable("The 3D pack list could not be read from GitHub.", offline=True) from error
        except OSError as error:
            raise _CatalogUnavailable("The 3D pack list could not be read from GitHub.", offline=True) from error
        finally:
            upstream.close()
        try:
            data = json.loads(b"".join(chunks).decode("utf-8-sig"), parse_constant=_reject_constant)
            return parse_pack_catalog(data)
        except (ValueError, UnicodeDecodeError, RecursionError) as error:
            raise _CatalogUnavailable("The 3D pack list is not valid.", offline=False) from error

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
        installed = self.installed()
        by_id = {entry["id"]: entry for entry in installed}
        root = _resolved_root(self.models_dir())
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
            "job": self.job_snapshot(),
            "offline": offline,
            "catalogError": error,
        }

    # -- install ----------------------------------------------------------

    def _check_target(self, pack: dict) -> None:
        """Refuses (409) when the pack's folder exists and is a link, not a
        folder, or not this pack's own marked folder. Creates nothing."""
        root = _resolved_root(self.models_dir())
        if root is None:
            return
        target = root / pack["folder"]
        try:
            info = os.lstat(target)
        except FileNotFoundError:
            return
        except OSError:
            raise ApiError(HTTPStatus.CONFLICT, "PACK_UNSAFE_TARGET", "The pack's folder cannot be checked.") from None
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise ApiError(HTTPStatus.CONFLICT, "PACK_UNSAFE_TARGET",
                           f"models3d-packs/{pack['folder']} is a link or a file, so the pack cannot be put there.")
        marker = read_pack_marker(target, pack["folder"])
        if marker is None or marker["id"] != pack["id"]:
            raise ApiError(HTTPStatus.CONFLICT, "PACK_FOLDER_IN_USE",
                           f"models3d-packs/{pack['folder']} already exists and is not managed by this pack.")

    def start_install(self, pack_id: object) -> dict:
        if not valid_pack_id(pack_id):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_ID", "That is not a valid 3D pack id.")
        with self._lock:
            if self._closing.is_set():
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACKS_CLOSING", "The app is closing.")
            if self._running():
                raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "Another 3D pack is being installed.")
        packs, _offline, error = self._catalog(False)
        if packs is None:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "PACK_CATALOG_UNAVAILABLE",
                           error or "The 3D pack list is not available.", True)
        pack = next((entry for entry in packs if entry["id"] == pack_id), None)
        if pack is None:
            raise ApiError(HTTPStatus.NOT_FOUND, "PACK_NOT_FOUND", "That 3D pack is not in the pack list.")
        self._check_target(pack)
        with self._lock:
            if self._running():
                raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "Another 3D pack is being installed.")
            cancel = threading.Event()
            self._cancel = cancel
            self._job = _idle_job()
            self._job.update(state="running", packId=pack["id"], title=pack["title"], phase="downloading",
                             total=pack["bytes"])
            thread = threading.Thread(
                target=self._run_install, args=(dict(pack), cancel), name=f"models3d-pack-{pack['id']}", daemon=True,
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
        part: Path | None = None
        stage: Path | None = None
        downloads: Path | None = None
        outcome: dict = {"state": "error", "error": "The 3D pack could not be installed.",
                         "errorCode": "PACK_INSTALL_FAILED"}
        try:
            root = self._prepare_root()
            with self._fs_lock:
                self._clean_leftovers(root)
            downloads = self._private_dir(root / PACK_DOWNLOADS_DIRNAME, root)
            handle, name = tempfile.mkstemp(prefix=f"{pack['id']}-", suffix=".zip.part", dir=downloads)
            part = Path(name)
            with os.fdopen(handle, "wb") as output:
                digest = self._download(pack, output, cancel)
            self._set_job(phase="verifying")
            if not hmac.compare_digest(digest, pack["sha256"]):
                raise PackInstallError("PACK_CHECKSUM_MISMATCH",
                                       "The downloaded pack does not match its SHA-256 checksum.")
            if cancel.is_set():
                raise PackInstallCancelled()
            self._set_job(phase="extracting")
            stage = root / f"{_STAGE_PREFIX}{pack['folder']}-{secrets.token_hex(6)}"
            os.mkdir(stage)
            count = extract_pack_zip(part, stage, cancel=cancel)
            part.unlink(missing_ok=True)
            part = None
            self._write_marker(stage, pack, count)
            if cancel.is_set():
                raise PackInstallCancelled()
            with self._fs_lock:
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
            if part is not None:
                try:
                    part.unlink(missing_ok=True)
                except OSError:
                    pass
            if stage is not None:
                _remove_tree(stage)
            if downloads is not None:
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
        """The 3D folder, made now if needed (only when a pack is installed)."""
        root = self.models_dir()
        try:
            root.mkdir(parents=True, exist_ok=True)
            resolved = root.resolve(strict=True)
        except (OSError, RuntimeError) as error:
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The 3D folder could not be made.") from error
        if not resolved.is_dir():
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The 3D folder is not a folder.")
        return resolved

    @staticmethod
    def _private_dir(path: Path, root: Path) -> Path:
        """A real hidden working folder directly inside ``root``."""
        try:
            path.mkdir(exist_ok=True)
            info = os.lstat(path)
            if _is_link(info) or not stat.S_ISDIR(info.st_mode) or path.resolve(strict=True).parent != root:
                raise PackInstallError("PACK_UNSAFE_TARGET", "The pack download folder is not safe to use.")
        except OSError as error:
            raise PackInstallError("PACK_FOLDER_UNAVAILABLE", "The pack download folder could not be made.") from error
        return path

    def _clean_leftovers(self, root: Path) -> None:
        """Removes working files a closed or crashed install left behind."""
        try:
            names = os.listdir(root)
        except OSError:
            return
        for name in names:
            if not name.startswith((_STAGE_PREFIX, _BACKUP_PREFIX, _TRASH_PREFIX)):
                continue
            path = root / name
            try:
                info = os.lstat(path)
            except OSError:
                continue
            if stat.S_ISDIR(info.st_mode) and not _is_link(info):
                _remove_tree(path)
        downloads = root / PACK_DOWNLOADS_DIRNAME
        try:
            info = os.lstat(downloads)
            if _is_link(info) or not stat.S_ISDIR(info.st_mode):
                return
            for name in os.listdir(downloads):
                path = downloads / name
                if name.endswith(".part") and stat.S_ISREG(os.lstat(path).st_mode):
                    path.unlink(missing_ok=True)
        except OSError:
            return

    def _download(self, pack: dict, output, cancel: threading.Event) -> str:
        """Streams the pack zip into ``output``; returns its SHA-256 (hex)."""
        url = safe_pack_download_url(pack.get("url"), pack.get("asset"))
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
            if declared is not None and declared > MAX_PACK_ZIP_BYTES:
                raise PackInstallError("PACK_TOO_LARGE", "The pack is larger than the safety limit.")
            total = declared if declared else pack["bytes"]
            self._set_job(total=total)
            for chunk in upstream.iter_chunks(cancel=cancel):
                if cancel.is_set():
                    raise PackInstallCancelled()
                downloaded += len(chunk)
                if downloaded > MAX_PACK_ZIP_BYTES:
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

    @staticmethod
    def _replace_folder(root: Path, stage: Path, pack: dict) -> None:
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
                raise PackInstallError("PACK_REPLACE_FAILED", "The pack could not be put in the 3D folder.") from error
            return
        if _is_link(info) or not stat.S_ISDIR(info.st_mode):
            raise PackInstallError("PACK_UNSAFE_TARGET",
                                   f"models3d-packs/{folder} is a link or a file, so the pack cannot be put there.")
        marker = _managed_folder(root, folder)
        if marker is None or marker["id"] != pack["id"]:
            raise PackInstallError("PACK_FOLDER_IN_USE",
                                   f"models3d-packs/{folder} already exists and is not managed by this pack.")
        backup = root / f"{_BACKUP_PREFIX}{folder}-{secrets.token_hex(6)}"
        try:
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
        _remove_tree(backup)

    # -- remove -----------------------------------------------------------

    def remove_pack(self, pack_id: object) -> dict:
        if not valid_pack_id(pack_id):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PACK_ID", "That is not a valid 3D pack id.")
        with self._lock:
            if self._running() and self._job["packId"] == pack_id:
                raise ApiError(HTTPStatus.CONFLICT, "PACK_BUSY", "That 3D pack is being installed.")
        not_installed = ApiError(HTTPStatus.NOT_FOUND, "PACK_NOT_INSTALLED", "That 3D pack is not installed.")
        root = _resolved_root(self.models_dir())
        if root is None:
            raise not_installed
        with self._fs_lock:
            match = next((entry for entry in installed_packs(root) if entry["id"] == pack_id), None)
            if match is None:
                raise not_installed
            target = root / match["folder"]
            marker = _managed_folder(root, match["folder"])
            if marker is None or marker["id"] != pack_id:
                raise not_installed
            trash = root / f"{_TRASH_PREFIX}{match['folder']}-{secrets.token_hex(6)}"
            try:
                os.rename(target, trash)
            except OSError:
                raise ApiError(HTTPStatus.CONFLICT, "PACK_REMOVE_FAILED",
                               "The pack is in use; close what uses it and try again.", True) from None
            _remove_tree(trash)
        return {"removed": pack_id, "installed": installed_packs(root)}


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
