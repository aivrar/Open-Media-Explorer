"""Read-only local WebGL2 fragment shaders and metadata for Visualizer scenes."""

from __future__ import annotations

import hashlib
import json
import re
import stat
from http import HTTPStatus
from pathlib import Path
from urllib.parse import quote

import worldmedia_clips as files
from worldmedia_security import ApiError

SHADERS_PREFIX = "/api/v1/shaders/"
MAX_SHADER_BYTES = 512 * 1024
MAX_SHADERS = 5000
_FILE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9 ._-]{0,153}\.glsl", re.I | re.ASCII)
_VERSION = re.compile(r"\A[ \t\r\n]*#version[ \t]+300[ \t]+es[ \t]*(?:\r?\n|\Z)")
_MAIN = re.compile(r"\bvoid\s+main\s*\(\s*(?:void\s*)?\)\s*\{")
_COMMENTS = re.compile(r"//[^\n]*|/\*.*?\*/", re.S)


def shaders_dir(state_root: Path) -> Path:
    return Path(state_root) / "shaders"


def valid_shader_name(name):
    if not isinstance(name, str) or not 0 < len(name) <= 240:
        return False
    parent, slash, leaf = name.rpartition("/")
    return (not slash or files._valid_folder(parent)) and files._valid_segment(leaf, _FILE)


def read_text(path, limit=MAX_SHADER_BYTES):
    with files._open_regular(path, limit) as (handle, info):
        raw = handle.read(limit + 1)
        if len(raw) != info.st_size or b"\0" in raw:
            raise ValueError("Invalid text file")
        return raw.decode("utf-8-sig")


def read_shader(path):
    source = read_text(path)
    code = _COMMENTS.sub(lambda match: " " + "\n" * match[0].count("\n"), source)
    if not _VERSION.match(code) or not _MAIN.search(code):
        raise ValueError("Expected a WebGL2 fragment shader")
    return source


def _metadata(folder):
    try:
        data = json.loads(read_text(folder / "manifest.json", files.MAX_MANIFEST_BYTES))
        rows = data.get("shaders") if isinstance(data, dict) else None
        if isinstance(rows, list):
            return {row["file"]: row for row in rows[:MAX_SHADERS]
                    if isinstance(row, dict) and isinstance(row.get("file"), str)}
    except (OSError, ValueError, RuntimeError):
        pass
    return {}


def _text(item, key, fallback):
    value = item.get(key)
    return value.strip()[:160] if isinstance(value, str) and value.isprintable() and value.strip() else fallback


def _properties(path, item, pack):
    # All installed files were checked during staging. Read only the directory
    # and metadata here, then validate source again when a scene is requested.
    if pack and item:
        info = path.lstat()
        if files._is_link(info) or not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_SHADER_BYTES:
            raise ValueError("Invalid shader file")
        flags = ("has_time", "has_open", "has_light", "has_cam")
        if (item.get("bytes") == info.st_size and item.get("style") in ("study", "shadertoy")
                and all(isinstance(item.get(key), bool) for key in flags)):
            return {key: item[key] for key in ("style", "bytes", *flags)}
    source = read_shader(path)
    return {
        "style": "shadertoy" if "iResolution" in source or "iTime" in source else "study",
        "has_time": "uTime" in source or "iTime" in source, "has_open": "uOpen" in source,
        "has_light": "uLight" in source, "has_cam": "uCam" in source or "uView" in source,
        "bytes": len(source.encode()),
    }


def _entry(relative, path, item, pack, prefix):
    folder, _, leaf = relative.rpartition("/")
    stem = leaf[:-5]
    # Keep IDs stable across updates and within the existing scene/favourite grammar.
    identity = ("pack/" + pack["id"] + "/" + leaf) if pack else "personal/" + relative
    key = hashlib.sha256(identity.encode()).hexdigest()[:32]
    return {
        "id": "shader_" + key, "slug": _text(item, "slug", stem),
        "title": _text(item, "title", stem.replace("_", " ")),
        "packId": pack["id"] if pack else "", "packTitle": pack["title"] if pack else "My Shaders",
        "folder": folder, "collection": _text(item, "collection", folder),
        **_properties(path, item, pack), "url": prefix + "files/" + quote(relative),
    }


def build_shaders_manifest(root, *, installed=None, prefix=SHADERS_PREFIX):
    result = []

    def scan(folder, pack=None):
        try:
            files._directory(folder)
            items = _metadata(folder)
            for path in sorted(folder.iterdir(), key=lambda p: p.name.lower()):
                if len(result) >= MAX_SHADERS:
                    break
                rel = path.relative_to(root).as_posix()
                if valid_shader_name(rel) and (not pack or path.name in items):
                    try:
                        result.append(_entry(rel, path, items.get(path.name, {}), pack, prefix))
                    except (OSError, ValueError, RuntimeError):
                        continue
                elif not pack and files._valid_folder(rel):
                    scan(path)
        except (OSError, ValueError, RuntimeError):
            return

    try:
        root = files._root(root)
    except (OSError, ValueError, RuntimeError):
        return {"shaders": []}
    if installed is None:
        scan(root)
    else:
        for pack in installed:
            scan(root / pack["folder"], pack)
    return {"shaders": result}


def shader_file(root, encoded, *, managed=None):
    try:
        # The manifest only escapes spaces. Refuse aliases for separators,
        # dots, control characters and percent escapes before path handling.
        name = encoded.replace("%20", " ")
        if not valid_shader_name(name):
            raise ValueError
        root = files._root(root)
        if managed:
            folder, _, leaf = name.partition("/")
            if name.count("/") != 1 or not managed(root, folder) or leaf not in _metadata(root / folder):
                raise ValueError
        return read_shader(root / name).encode()
    except (OSError, ValueError, RuntimeError):
        raise ApiError(HTTPStatus.NOT_FOUND, "SHADER_NOT_FOUND", "Shader not found.") from None


def send_shader(handler, body):
    handler.send_response(HTTPStatus.OK)
    handler.send_header("Content-Type", "text/plain; charset=utf-8")
    handler.send_header("X-Content-Type-Options", "nosniff")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    if handler.command != "HEAD":
        handler.wfile.write(body)


def handle_get(handler, server, path, query):
    name = path[len(SHADERS_PREFIX):]
    if name == "manifest":
        return handler._send_api_success(build_shaders_manifest(server.SHADERS_DIR), compress=True)
    if name.startswith("files/"):
        return send_shader(handler, shader_file(server.SHADERS_DIR, name[6:]))
    return server.ROUTE_NOT_HANDLED


def allowed_methods(name):
    return ("GET", "HEAD") if name == "manifest" or name.startswith("files/") else ()
