"""The user's own 3D models for the Visualizer's 3D Overlays (read only).

Models dropped into ``WorldMediaWindows-data/models3d/`` show up in the
Visualizer as the "My 3D Folder" source. This module lists them and serves
them, and nothing else:

* ``GET /api/v1/models3d/manifest``: ``{"version": 1, "models": [...]}``
  from an optional ``manifest.json`` (safe fields only) and every ``.glb``
  file in the folder and its subfolders (up to ``MAX_SUBDIR_DEPTH`` deep;
  a model in a subfolder also has ``"folder"``, e.g. ``"dancers/duos"``).
  A subfolder may have its own ``manifest.json`` (a downloaded model pack
  has one) naming plain file names in that subfolder only. A missing or
  empty folder is an empty list; the folder is never created here.
* ``GET`` / ``HEAD /api/v1/models3d/<folder>/<name>.glb``: one file, by a
  strict relative path (folder names: letters, digits, space, dot, dash,
  underscore; file names: no space; no ``..``, no backslash, no ``%``
  except ``%20`` for a space), only a regular file inside the folder (no
  symbolic link at any step, nothing that resolves outside), at most
  ``MAX_MODEL3D_FILE_BYTES``, starting with the GLB magic. Never written,
  renamed, moved or deleted.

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
# Room for a big sorted collection: 5000 models, and manifests of up to 5 MB
# (a 123-model manifest is about 45 KB, so 5000 such entries are under 2 MB).
MAX_MANIFEST_BYTES = 5 * 1024 * 1024
MAX_MODELS = 5000
# Most folder levels above a model: ``a/b/c/d/model.glb`` is the deepest.
MAX_SUBDIR_DEPTH = 4
MAX_MODEL3D_PATH = 240
MANIFEST_FILENAME = "manifest.json"
FILENAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,120}\.glb$")
FOLDER_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$")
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
# Windows reparse points that stand for another path (symbolic links and
# junctions) carry this bit in their tag; cloud placeholders do not.
_NAME_SURROGATE = 0x20000000
_SPACE_ESCAPE = re.compile("%20", re.IGNORECASE)


def models3d_dir(state_root: Path) -> Path:
    """The user's 3D folder inside the data folder (it may not exist)."""
    return Path(state_root) / MODELS3D_DIRNAME


def _reserved(segment: str) -> bool:
    return segment.split(".", 1)[0].rstrip(" ").upper() in _RESERVED_WINDOWS_NAMES


def _valid_file_segment(name: str) -> bool:
    """A plain ``.glb`` file name: no ``..``, no reserved device names."""
    return bool(FILENAME_RE.fullmatch(name)) and not name.startswith(".") and ".." not in name and not _reserved(name)


def _valid_folder_segment(name: str) -> bool:
    """One folder name: starts with a letter or digit, no ``..``, no
    trailing dot or space, no reserved device name."""
    return (bool(FOLDER_RE.fullmatch(name)) and not name.endswith((".", " ")) and ".." not in name
            and not _reserved(name))


def valid_model3d_name(name: object) -> bool:
    """A ``.glb`` file name, or a relative path to one (``aliens/gray.glb``,
    ``My Dancers/duos/punk.glb``): forward slashes only, at most
    ``MAX_SUBDIR_DEPTH`` folders, no ``..``, no ``%``, no backslash, no
    control characters, no reserved device names."""
    if not isinstance(name, str) or not name or len(name) > MAX_MODEL3D_PATH:
        return False
    if (name.startswith("/") or name.endswith("/") or "//" in name or "\\" in name or "%" in name or ".." in name
            or _CONTROL_CHARS.search(name)):
        return False
    parts = name.split("/")
    if len(parts) > MAX_SUBDIR_DEPTH + 1:
        return False
    return all(_valid_folder_segment(part) for part in parts[:-1]) and _valid_file_segment(parts[-1])


def _is_link(info: os.stat_result) -> bool:
    """A symbolic link, or (Windows) a junction or other name surrogate."""
    return stat.S_ISLNK(info.st_mode) or bool((getattr(info, "st_reparse_tag", 0) or 0) & _NAME_SURROGATE)


def _title_from(name: str) -> str:
    """``my_robot.glb`` -> ``My Robot`` (a file name, never a path)."""
    words = [word for word in re.split(r"[._\-\s]+", name[: -len(".glb")]) if word]
    return " ".join(word[:1].upper() + word[1:] for word in words)[:120] or name


def _clean_title(value: object, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    text = " ".join(_CONTROL_CHARS.sub("", value).split())[:120]
    return text or fallback


def _checked_folder(root: Path, parts: tuple[str, ...], folders: dict) -> Path | None:
    """The resolved folder ``root/parts...``, or None: every step must be a
    real folder (no symbolic link or junction) whose resolved path is its
    resolved parent plus its own name, inside ``root``. ``folders`` keeps
    the answers for one listing (each folder checked once)."""
    if not parts:
        return root
    if parts in folders:
        return folders[parts]
    result = None
    parent = _checked_folder(root, parts[:-1], folders)
    if parent is not None:
        try:
            current = parent / parts[-1]
            info = os.lstat(current)
            if not _is_link(info) and stat.S_ISDIR(info.st_mode):
                resolved = current.resolve(strict=True)
                if resolved.parent == parent and resolved != root and resolved.is_relative_to(root):
                    result = resolved
        except (OSError, ValueError, RuntimeError):
            result = None
    folders[parts] = result
    return result


def _checked_model(root: Path, name: str, folders: dict, *, skin: bool = False) -> tuple[Path, bool] | None:
    """``(resolved path, has a skin)`` for the model ``name`` inside the
    resolved folder ``root``, or None (see ``safe_model3d_file``). The skin
    is only looked for when ``skin`` is true (in the same read)."""
    if not valid_model3d_name(name):
        return None
    parts = name.split("/")
    try:
        parent = _checked_folder(root, tuple(parts[:-1]), folders)
        if parent is None:
            return None
        candidate = parent / parts[-1]
        info = os.lstat(candidate)
        if _is_link(info) or not stat.S_ISREG(info.st_mode):
            return None
        resolved = candidate.resolve(strict=True)
        if resolved.parent != parent or not resolved.is_relative_to(root):
            return None
        if info.st_size < 12 or info.st_size > MAX_MODEL3D_FILE_BYTES:
            return None
        with open(resolved, "rb") as handle:
            if handle.read(4) != GLB_MAGIC:
                return None
            return resolved, (_skin_after_magic(handle) if skin else False)
    except (OSError, ValueError, RuntimeError):
        return None


def safe_model3d_file(models_dir: Path, name: str) -> Path | None:
    """The regular ``.glb`` file at relative path ``name`` inside
    ``models_dir`` (directly or in its subfolders), or None.

    Every step from the folder down is checked: each folder must be a real
    folder (no symbolic link or junction) that resolves inside the 3D
    folder. Refused: a bad name, a link anywhere on the way, anything that
    resolves outside the folder, anything not a regular file, an empty or
    oversized file, and a file that does not start with the GLB magic."""
    if not valid_model3d_name(name):
        return None
    try:
        root = Path(models_dir).resolve(strict=True)
        if not root.is_dir():
            return None
    except (OSError, ValueError, RuntimeError):
        return None
    checked = _checked_model(root, name, {})
    return checked[0] if checked else None


def _skin_after_magic(handle) -> bool:
    """Whether the GLB open in ``handle`` (just past its 4-byte magic) has a
    skin (a skeleton that dances) in its description."""
    try:
        header = handle.read(16)
        if len(header) < 16 or header[12:16] != b"JSON":
            return False
        length = int.from_bytes(header[8:12], "little")
        if length <= 0 or length > _MAX_GLB_JSON_PEEK:
            return False
        description = json.loads(handle.read(length).decode("utf-8").rstrip("\x00 "))
        skins = description.get("skins") if isinstance(description, dict) else None
        return isinstance(skins, list) and len(skins) > 0
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
        return False


def _glb_has_skin(path: Path) -> bool:
    """Whether the GLB's description has a skin (a skeleton that dances)."""
    try:
        with open(path, "rb") as handle:
            return handle.read(4) == GLB_MAGIC and _skin_after_magic(handle)
    except OSError:
        return False


def _reject_constant(_value: str):
    raise ValueError("non-finite number")


def _manifest_models(folder: Path, root: Path) -> list:
    """The ``"models"`` list of ``folder/manifest.json`` (``folder`` is a
    resolved, checked folder inside ``root``), or none when the file is
    missing, a link or junction, not a regular file, too large, resolves
    anywhere but directly in ``folder`` or is not valid JSON."""
    path = folder / MANIFEST_FILENAME
    try:
        info = os.lstat(path)
        if _is_link(info) or not stat.S_ISREG(info.st_mode) or info.st_size > MAX_MANIFEST_BYTES:
            return []
        resolved = path.resolve(strict=True)
        if resolved.parent != folder or not resolved.is_relative_to(root):
            return []
        with open(resolved, "rb") as handle:
            raw = handle.read(MAX_MANIFEST_BYTES + 1)
        if len(raw) > MAX_MANIFEST_BYTES:
            return []
        data = json.loads(raw.decode("utf-8-sig"), parse_constant=_reject_constant)
    except (OSError, ValueError, UnicodeDecodeError, RecursionError):
        return []
    models = data.get("models") if isinstance(data, dict) else None
    return models if isinstance(models, list) else []


def _manifest_entries(root: Path, prefix: tuple[str, ...] = (), folder: Path | None = None) -> list[dict]:
    """The models a ``manifest.json`` lists, safe fields only.

    With no ``prefix`` this is the top folder's manifest, whose ``"file"``
    may be a path into a subfolder. Otherwise it is the manifest of the
    subfolder ``prefix`` (``folder``: that folder, resolved and checked),
    whose ``"file"`` must be a plain file name in that same folder (no
    ``/``, no ``..``): ``"robot.glb"`` in ``packs/manifest.json`` becomes
    ``"packs/robot.glb"``, and nothing outside the folder can be named."""
    if prefix and folder is None:
        return []
    models = _manifest_models(folder if prefix else root, root)
    entries = []
    for item in models[:MAX_MODELS]:
        if not isinstance(item, dict):
            continue
        raw = item.get("file")
        if prefix:
            if not isinstance(raw, str) or not _valid_file_segment(raw):
                continue
            name = "/".join((*prefix, raw))
        else:
            name = raw
        if not valid_model3d_name(name):
            continue
        tags = []
        for tag in item.get("tags") if isinstance(item.get("tags"), list) else []:
            text = tag.strip().lower() if isinstance(tag, str) else ""
            if _TAG_RE.fullmatch(text) and text not in tags:
                tags.append(text)
        entry = {
            "id": f"user3d:{name}",
            "title": _clean_title(item.get("title"), _title_from(name.rsplit("/", 1)[-1])),
            "file": name,
            "tags": tags[:16],
            "animated": item.get("animated") is True,
        }
        if "/" in name:
            entry["folder"] = name.rsplit("/", 1)[0]
        rig = item.get("rig")
        if isinstance(rig, str) and _RIG_RE.fullmatch(rig):
            entry["rig"] = rig
        entries.append(entry)
    return entries


def _walk_model_names(root: Path):
    """Every candidate ``.glb`` path under ``root`` (relative, with forward
    slashes): each folder's files first, then its subfolders, both sorted
    case-insensitively. Hidden names, links and junctions, bad names and
    folders deeper than ``MAX_SUBDIR_DEPTH`` are skipped."""
    for _prefix, names in _walk_folders(root):
        yield from names


def _walk_folders(root: Path):
    """``(folder path parts, [candidate .glb paths in it])`` for ``root`` and
    each subfolder, in ``_walk_model_names`` order (a folder before its
    subfolders, each level sorted case-insensitively)."""
    stack: list[tuple[Path, tuple[str, ...]]] = [(root, ())]
    while stack:
        folder, prefix = stack.pop()
        try:
            names = sorted(os.listdir(folder), key=lambda text: (text.lower(), text))
        except OSError:
            continue
        subfolders = []
        files = []
        for name in names:
            if name.startswith("."):
                continue
            try:
                info = os.lstat(folder / name)
            except OSError:
                continue
            if _is_link(info):
                continue
            if stat.S_ISDIR(info.st_mode):
                if len(prefix) < MAX_SUBDIR_DEPTH and _valid_folder_segment(name):
                    subfolders.append(name)
            elif stat.S_ISREG(info.st_mode) and _valid_file_segment(name):
                relative = "/".join((*prefix, name))
                if valid_model3d_name(relative):
                    files.append(relative)
        yield prefix, files
        # Pushed in reverse so the first folder (by name) is walked first.
        for name in reversed(subfolders):
            stack.append((folder / name, (*prefix, name)))


def build_user_models3d_manifest(models_dir: Path) -> dict:
    """``{"version": 1, "models": [...]}`` for the user's 3D folder.

    The top folder's ``manifest.json`` models first (each only when its file
    passes ``safe_model3d_file``). Then, folder by folder in
    ``_walk_model_names`` order, the models a subfolder's own
    ``manifest.json`` lists (plain file names in that folder only, e.g. a
    downloaded pack's titles and tags), then that folder's other valid
    ``.glb`` files. A model is listed once (the first time, compared
    case-insensitively by its path), at most ``MAX_MODELS`` in all. A model
    in a subfolder has ``"folder"`` (its folder path on disk); one in the top
    folder has none. A folder that does not exist (yet) is simply an empty
    list."""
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
    folders: dict = {}

    def add_listed(entry: dict) -> None:
        key = entry["file"].lower()
        if key in seen:
            return
        checked = _checked_model(root, entry["file"], folders, skin=not entry["animated"])
        if checked is None:
            return
        seen.add(key)
        if not entry["animated"]:
            entry["animated"] = checked[1]
        models.append(entry)

    for entry in _manifest_entries(root):
        add_listed(entry)
    for prefix, names in _walk_folders(root):
        if len(models) >= MAX_MODELS:
            break
        if prefix:
            for entry in _manifest_entries(root, prefix, _checked_folder(root, prefix, folders)):
                if len(models) >= MAX_MODELS:
                    break
                add_listed(entry)
        for name in names:
            if len(models) >= MAX_MODELS:
                break
            key = name.lower()
            if key in seen:
                continue
            checked = _checked_model(root, name, folders, skin=True)
            if checked is None:
                continue
            seen.add(key)
            folder, _, filename = name.rpartition("/")
            entry = {
                "id": f"user3d:{name}", "title": _title_from(filename), "file": name, "tags": [],
                "animated": checked[1],
            }
            if folder:
                entry["folder"] = folder
            models.append(entry)
    return {"version": 1, "models": models[:MAX_MODELS]}


def serve_user_model3d_file(handler, method: str, filename: str, models_dir: Path) -> None:
    """Sends one model file (GET) or its headers (HEAD); ApiError otherwise.

    ``filename`` is the raw rest of the request path: only ``%20`` (a space
    in a folder name) is decoded, so ``%2e%2e``, ``%2f``, ``%5c`` and friends
    keep their ``%`` and fail the name check like ``..``."""
    if method not in {"GET", "HEAD"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "3D models support GET and HEAD only.")
    path = safe_model3d_file(models_dir, _SPACE_ESCAPE.sub(" ", filename))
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
