"""The user's own 3D models for the Visualizer's 3D Overlays (read only).

Models dropped into ``WorldMediaWindows-data/models3d/`` show up in the
Visualizer as the "My 3D Folder" source. This module lists them and serves
them, and nothing else:

* ``GET /api/v1/models3d/manifest``: ``{"version": 1, "models": [...]}``
  from an optional ``manifest.json`` (safe fields only) and every loose
  ``.glb`` file in the folder. A missing or empty folder is an empty list;
  the folder is never created here.
* ``GET`` / ``HEAD /api/v1/models3d/<name>.glb``: one file, by a strict name
  (letters, digits, dot, dash, underscore; no folders, no ``..``), only a
  regular file directly inside the folder (no symbolic link, nothing that
  resolves outside), at most ``MAX_MODEL3D_FILE_BYTES``, starting with the
  GLB magic. Never written, renamed, moved or deleted.

Both routes are checked like the other local GET routes (the session token,
and the Origin when one is sent): see ``handle_models3d_route``.
"""

from __future__ import annotations

import json
import os
import re
import stat
from http import HTTPStatus
from pathlib import Path
from typing import Callable

from worldmedia_security import ApiError

MODELS3D_DIRNAME = "models3d"
MODELS3D_MANIFEST_ROUTE = "/api/v1/models3d/manifest"
MODELS3D_FILE_PREFIX = "/api/v1/models3d/"
MAX_MODEL3D_FILE_BYTES = 25 * 1024 * 1024
# Room for a big folder: 500 models (a 123-model manifest is about 45 KB).
MAX_MANIFEST_BYTES = 1024 * 1024
MAX_MODELS = 500
MANIFEST_FILENAME = "manifest.json"
FILENAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,120}\.glb$")
_RESERVED_WINDOWS_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"}
    | {f"COM{index}" for index in range(1, 10)}
    | {f"LPT{index}" for index in range(1, 10)}
)
GLB_MAGIC = b"glTF"
# How much of a GLB's description is read to see whether it has a skeleton.
_MAX_GLB_JSON_PEEK = 4 * 1024 * 1024
_TAG_RE = re.compile(r"^[a-z0-9][a-z0-9 _-]{0,39}$")
_RIG_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")
_STREAM_CHUNK = 256 * 1024


def models3d_dir(state_root: Path) -> Path:
    """The user's 3D folder inside the data folder (it may not exist)."""
    return Path(state_root) / MODELS3D_DIRNAME


def valid_model3d_name(name: object) -> bool:
    """A plain ``.glb`` file name: no folders, no ``..``, no reserved device names."""
    if not isinstance(name, str) or not FILENAME_RE.fullmatch(name) or name.startswith(".") or ".." in name:
        return False
    return name.split(".", 1)[0].upper() not in _RESERVED_WINDOWS_NAMES


def _title_from(name: str) -> str:
    """``my_robot.glb`` -> ``My Robot``."""
    words = [word for word in re.split(r"[._\-\s]+", name[: -len(".glb")]) if word]
    return " ".join(word[:1].upper() + word[1:] for word in words)[:120] or name


def _clean_title(value: object, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    text = " ".join(_CONTROL_CHARS.sub("", value).split())[:120]
    return text or fallback


def safe_model3d_file(models_dir: Path, name: str) -> Path | None:
    """The regular ``.glb`` file ``name`` directly inside ``models_dir``, or None.

    Refused: a bad name, a symbolic link, anything that resolves outside the
    folder, anything not a regular file, an empty or oversized file, and a
    file that does not start with the GLB magic."""
    if not valid_model3d_name(name):
        return None
    try:
        root = Path(models_dir).resolve(strict=True)
        candidate = root / name
        info = os.lstat(candidate)
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode):
            return None
        resolved = candidate.resolve(strict=True)
        if resolved.parent != root or not resolved.is_relative_to(root):
            return None
        if info.st_size < 12 or info.st_size > MAX_MODEL3D_FILE_BYTES:
            return None
        with open(resolved, "rb") as handle:
            if handle.read(4) != GLB_MAGIC:
                return None
        return resolved
    except (OSError, ValueError, RuntimeError):
        return None


def _glb_has_skin(path: Path) -> bool:
    """Whether the GLB's description has a skin (a skeleton that dances)."""
    try:
        with open(path, "rb") as handle:
            header = handle.read(20)
            if len(header) < 20 or header[:4] != GLB_MAGIC or header[16:20] != b"JSON":
                return False
            length = int.from_bytes(header[12:16], "little")
            if length <= 0 or length > _MAX_GLB_JSON_PEEK:
                return False
            description = json.loads(handle.read(length).decode("utf-8").rstrip("\x00 "))
        skins = description.get("skins") if isinstance(description, dict) else None
        return isinstance(skins, list) and len(skins) > 0
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
        return False


def _reject_constant(_value: str):
    raise ValueError("non-finite number")


def _manifest_entries(root: Path) -> list[dict]:
    """The models ``manifest.json`` lists, safe fields only (none when it is
    missing, a link, too large or not valid JSON)."""
    path = root / MANIFEST_FILENAME
    try:
        info = os.lstat(path)
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode) or info.st_size > MAX_MANIFEST_BYTES:
            return []
        resolved = path.resolve(strict=True)
        if resolved.parent != root or not resolved.is_relative_to(root):
            return []
        with open(resolved, "rb") as handle:
            raw = handle.read(MAX_MANIFEST_BYTES + 1)
        if len(raw) > MAX_MANIFEST_BYTES:
            return []
        data = json.loads(raw.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
        return []
    models = data.get("models") if isinstance(data, dict) else None
    if not isinstance(models, list):
        return []
    entries = []
    for item in models[:MAX_MODELS]:
        if not isinstance(item, dict) or not valid_model3d_name(item.get("file")):
            continue
        name = item["file"]
        tags = []
        for tag in item.get("tags") if isinstance(item.get("tags"), list) else []:
            text = tag.strip().lower() if isinstance(tag, str) else ""
            if _TAG_RE.fullmatch(text) and text not in tags:
                tags.append(text)
        entry = {
            "id": f"user3d:{name}",
            "title": _clean_title(item.get("title"), _title_from(name)),
            "file": name,
            "tags": tags[:16],
            "animated": item.get("animated") is True,
        }
        rig = item.get("rig")
        if isinstance(rig, str) and _RIG_RE.fullmatch(rig):
            entry["rig"] = rig
        entries.append(entry)
    return entries


def build_user_models3d_manifest(models_dir: Path) -> dict:
    """``{"version": 1, "models": [...]}`` for the user's 3D folder.

    The manifest's models first (each only when its file passes
    ``safe_model3d_file``), then every other valid loose ``.glb`` by name. A
    folder that does not exist (yet) is simply an empty list."""
    root = Path(models_dir)
    empty = {"version": 1, "models": []}
    try:
        if not root.is_dir():
            return empty
        root = root.resolve(strict=True)
    except (OSError, RuntimeError):
        return empty
    models: list[dict] = []
    seen: set[str] = set()
    for entry in _manifest_entries(root):
        key = entry["file"].lower()
        if key in seen:
            continue
        path = safe_model3d_file(root, entry["file"])
        if path is None:
            continue
        seen.add(key)
        if not entry["animated"]:
            entry["animated"] = _glb_has_skin(path)
        models.append(entry)
    try:
        names = sorted(os.listdir(root), key=str.lower)
    except OSError:
        names = []
    for name in names:
        if len(models) >= MAX_MODELS:
            break
        key = name.lower()
        if key in seen or not valid_model3d_name(name):
            continue
        path = safe_model3d_file(root, name)
        if path is None:
            continue
        seen.add(key)
        models.append({
            "id": f"user3d:{name}", "title": _title_from(name), "file": name, "tags": [], "animated": _glb_has_skin(path),
        })
    return {"version": 1, "models": models[:MAX_MODELS]}


def serve_user_model3d_file(handler, method: str, filename: str, models_dir: Path) -> None:
    """Sends one model file (GET) or its headers (HEAD); ApiError otherwise.

    ``filename`` is the raw last part of the request path: it is never
    decoded, so ``%2e%2e`` and friends fail the name check like ``..``."""
    if method not in {"GET", "HEAD"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "3D models support GET and HEAD only.")
    path = safe_model3d_file(models_dir, filename)
    if path is None:
        raise ApiError(HTTPStatus.NOT_FOUND, "MODEL3D_NOT_FOUND", "That 3D model is not in the 3D folder.")
    try:
        handle = open(path, "rb")
    except OSError:
        raise ApiError(HTTPStatus.NOT_FOUND, "MODEL3D_NOT_FOUND", "That 3D model is not in the 3D folder.") from None
    with handle:
        fd_info = os.fstat(handle.fileno())
        size = fd_info.st_size
        if not stat.S_ISREG(fd_info.st_mode) or size < 12 or size > MAX_MODEL3D_FILE_BYTES or handle.read(4) != GLB_MAGIC:
            raise ApiError(HTTPStatus.NOT_FOUND, "MODEL3D_NOT_FOUND", "That 3D model is not in the 3D folder.")
        handle.seek(0)
        handler.send_response(HTTPStatus.OK)
        handler.send_header("Content-Type", "model/gltf-binary")
        handler.send_header("Content-Length", str(size))
        handler.send_header("Cache-Control", "no-store")
        handler.send_header("X-Content-Type-Options", "nosniff")
        handler.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        request_id = getattr(handler, "request_id", None)
        if request_id:
            handler.send_header("X-Request-ID", request_id)
        handler.end_headers()
        if method == "HEAD":
            return
        remaining = size
        while remaining > 0:
            chunk = handle.read(min(_STREAM_CHUNK, remaining))
            if not chunk:
                handler.close_connection = True
                break
            handler.wfile.write(chunk)
            remaining -= len(chunk)
        handler.wfile.flush()


def handle_models3d_route(handler, method: str, path: str, query: str, *, models_dir: Path,
                          authorize: Callable[[], None]) -> None:
    """``/api/v1/models3d/...``: the folder's manifest or one of its files.

    ``authorize`` checks the request like the other local GET routes and
    raises ApiError when it fails."""
    try:
        if query:
            raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "3D models do not accept query parameters.")
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "3D models support GET and HEAD only.")
        authorize()
        if path == MODELS3D_MANIFEST_ROUTE:
            return handler._send_api_success(build_user_models3d_manifest(models_dir))
        if not path.startswith(MODELS3D_FILE_PREFIX):
            raise ApiError(HTTPStatus.NOT_FOUND, "MODEL3D_NOT_FOUND", "That 3D model is not in the 3D folder.")
        return serve_user_model3d_file(handler, method, path[len(MODELS3D_FILE_PREFIX):], models_dir)
    except ApiError as error:
        return handler._send_api_error(error)
    except OSError:
        # The window went away mid-file (or the file did): end this connection.
        handler.close_connection = True
        return None
