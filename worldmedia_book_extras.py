"""Supplemental audiobook artwork, maps, and CBZ/CBR archive reader.

Discovers companion images and CBZ/CBR archives strictly inside the book's
configured Computer folder (plus companion subfolders such as "Artwork & Maps"),
and stores user-added drag-and-drop companions portably under
`<state_root>/book-extras/<book_hash>/`.
"""
from __future__ import annotations

import base64
import hashlib
import os
import re
import shutil
import stat
import subprocess
import threading
import zipfile
import zlib
from collections import OrderedDict
from http import HTTPStatus
from pathlib import Path, PurePosixPath

from worldmedia_computer_library import _is_reparse, _relative
from worldmedia_computer_probe import absolute_disk_path
from worldmedia_security import ApiError


BOOK_EXTRA_ROUTE = "/api/v1/computer/book-extra/"
MAX_UPLOAD_RAW_BYTES = 40 * 1024 * 1024
MAX_UPLOAD_BODY_BYTES = 56 * 1024 * 1024
MAX_IMAGE_READ_BYTES = 32 * 1024 * 1024
MAX_DISCOVERED_ITEMS = 80
MAX_ARCHIVE_PAGES = 1000
MAX_TOKEN_CACHE = 2048
_CBR_TIMEOUT = 15.0

_IMAGE_MIMES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
_ARCHIVE_EXTS = {".cbz", ".cbr"}
_ALLOWED_EXTS = set(_IMAGE_MIMES) | _ARCHIVE_EXTS
_COVER_STEMS = {"cover", "folder", "front", "album", "albumart", "albumartsmall", "thumb", "thumbnail"}
# Whole words only, so "Part 2" or "Martin" never count as companion folders.
_COMPANION_DIR_RE = re.compile(
    r"(?<![a-z])(?:art|arts|artwork|artworks|maps?|extras?|bonus|booklets?|illustrat[a-z]*"
    r"|images?|gallery|galleries|companion[a-z]*|appendi[a-z]*|supplement[a-z]*)(?![a-z])",
    re.IGNORECASE,
)
_NATURAL_SPLIT_RE = re.compile(r"([0-9]+)")
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._() -]+")


def _natural_key(name: str) -> tuple:
    parts = _NATURAL_SPLIT_RE.split(name.lower())
    return tuple((0, int(p)) if p.isdigit() else (1, p) for p in parts)


def _image_mime_for_name(name: str) -> str | None:
    ext = Path(name).suffix.lower()
    return _IMAGE_MIMES.get(ext)


def _sniff_image_mime(data: bytes, fallback: str = "image/jpeg") -> str:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    return fallback


def _is_valid_image_bytes(data: bytes) -> bool:
    return (
        data.startswith(b"\xff\xd8\xff")
        or data.startswith(b"\x89PNG\r\n\x1a\n")
        or (len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP")
        or data.startswith((b"GIF87a", b"GIF89a"))
    )


def _is_valid_rar_bytes(data: bytes) -> bool:
    return data.startswith(b"Rar!\x1a\x07\x00") or data.startswith(b"Rar!\x1a\x07\x01\x00")


def _is_valid_zip_bytes(data: bytes) -> bool:
    return data.startswith((b"PK\x03\x04", b"PK\x05\x06"))


def _safe_rel(rel: object) -> bool:
    """Same relative-path rules as the Computer tab, plus no control characters or colons."""
    return (
        _relative(rel)
        and not rel.startswith("/")
        and ":" not in rel
        and not any(ord(ch) < 32 or ord(ch) == 127 for ch in rel)
        and (os.name != "nt" or not os.path.isreserved(rel))
    )


def _resolve_dir(folder: dict | None, rel: str) -> Path | None:
    """Return a directory inside the folder's real root, or None.

    `folders.allowed_path` only accepts regular files, so directories are
    checked here: every hop below the root must be a plain directory (no
    symlinks or junctions) and the result must stay inside the real root.
    """
    if not folder or (rel not in ("", ".") and not _safe_rel(rel)):
        return None
    saved_root = folder.get("real")
    root = saved_root or folder.get("path")
    if not isinstance(root, str) or not os.path.isabs(root):
        return None
    try:
        disk_root = absolute_disk_path(root)
        root_real = absolute_disk_path(os.path.realpath(disk_root, strict=True))
        if saved_root and os.path.normcase(root_real) != os.path.normcase(disk_root):
            return None
        current = root_real
        info = os.lstat(current)
        if not stat.S_ISDIR(info.st_mode) or _is_reparse(info):
            return None
        for part in rel.split("/") if rel not in ("", ".") else ():
            current = os.path.join(current, part)
            info = os.lstat(current)
            if not stat.S_ISDIR(info.st_mode) or _is_reparse(info):
                return None
        resolved = absolute_disk_path(os.path.realpath(current, strict=True))
        return Path(resolved) if os.path.normcase(resolved) == os.path.normcase(current) else None
    except (OSError, ValueError):
        return None


def _verified_file(folders, folder: dict | None, rel: str) -> Path | None:
    """Accept plain files in this root, even when other roots are also saved."""
    if not folder or not _safe_rel(rel):
        return None
    parent, _, name = rel.rpartition("/")
    directory = _resolve_dir(folder, parent)
    if directory is None:
        return None
    candidate = directory / name
    try:
        info = candidate.lstat()
        if not stat.S_ISREG(info.st_mode) or _is_reparse(info):
            return None
        verified = folders.allowed_path(folder, rel)
        if verified and os.path.normcase(absolute_disk_path(verified)) == os.path.normcase(str(candidate)):
            return candidate
    except (OSError, ValueError):
        pass
    return None


def _book_bucket(book_key: str) -> str:
    return hashlib.sha256(book_key.encode("utf-8")).hexdigest()[:24]


def _sanitize_filename(filename: str) -> tuple[str, str]:
    raw_name = Path(filename.replace("\\", "/")).name.strip()
    ext = Path(raw_name).suffix.lower()
    if ext not in _ALLOWED_EXTS:
        raise ApiError(
            HTTPStatus.BAD_REQUEST,
            "INVALID_BOOK_EXTRA_TYPE",
            "Only JPG, PNG, WebP, GIF, CBZ, and CBR files are supported.",
        )
    stem = _SAFE_NAME_RE.sub("_", Path(raw_name).stem).strip(" ._-")
    if not stem:
        stem = "extra"
    stem = stem[:96]
    return f"{stem}{ext}", ext


def _is_archive_image_member(member: str) -> bool:
    if not member or member.endswith(("/", "\\")):
        return False
    norm = member.replace("\\", "/")
    if norm.startswith("@") or not _safe_rel(norm):
        return False
    parts = norm.split("/")
    if any(p == "__MACOSX" or p.startswith(".") or p == ".." for p in parts):
        return False
    return _image_mime_for_name(parts[-1]) is not None


def _find_cbr_tool() -> tuple[str, str] | None:
    """Return ('tar', exe) or ('7z', exe) or ('unrar', exe) for RAR/CBR reading."""
    if os.name == "nt":
        system_root = os.environ.get("SystemRoot") or os.environ.get("WINDIR")
        if system_root:
            # Git's GNU tar can come first on PATH, but Windows bsdtar reads RAR.
            system_tar = Path(system_root) / "System32" / "tar.exe"
            if system_tar.is_absolute() and system_tar.is_file():
                return ("tar", str(system_tar))
    tar = shutil.which("tar")
    if tar:
        return ("tar", tar)
    seven_z = shutil.which("7z") or shutil.which("7za")
    if seven_z:
        return ("7z", seven_z)
    unrar = shutil.which("unrar")
    if unrar:
        return ("unrar", unrar)
    return None


def _subprocess_flags() -> int:
    return subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0


def _list_archive_pages(path: Path) -> tuple[list[str], str]:
    """Return (sorted_image_member_names, error_message)."""
    if zipfile.is_zipfile(path):
        try:
            with zipfile.ZipFile(path, "r") as zf:
                names = [
                    info.filename
                    for info in zf.infolist()
                    if not info.is_dir() and _is_archive_image_member(info.filename)
                ]
            names.sort(key=_natural_key)
            return names[:MAX_ARCHIVE_PAGES], ""
        except (zipfile.BadZipFile, OSError):
            return [], "This CBZ archive could not be opened."

    if path.suffix.lower() == ".cbr":
        tool = _find_cbr_tool()
        if not tool:
            return [], "CBR (RAR) archive support requires Windows tar or 7-Zip. Convert to CBZ for built-in support."
        kind, exe = tool
        try:
            if kind == "tar":
                cmd = [exe, "-tf", str(path)]
            elif kind == "7z":
                cmd = [exe, "l", "-ba", "-slt", str(path)]
            else:
                cmd = [exe, "lb", "--", str(path)]
            proc = subprocess.run(
                cmd, capture_output=True, text=True, errors="replace", timeout=_CBR_TIMEOUT,
                creationflags=_subprocess_flags(),
            )
            if proc.returncode != 0:
                return [], "This CBR archive could not be read (it may be RAR5-encrypted or unsupported)."
            if kind == "7z":
                raw_names = [
                    line[len("Path = "):]
                    for line in proc.stdout.splitlines()
                    if line.startswith("Path = ")
                ]
            else:
                raw_names = proc.stdout.splitlines()
            names = [n for n in raw_names if _is_archive_image_member(n)]
            names.sort(key=_natural_key)
            return names[:MAX_ARCHIVE_PAGES], ""
        except (OSError, subprocess.TimeoutExpired):
            return [], "This CBR archive could not be read."
    return [], "Archive format is not supported."


def _read_archive_page(path: Path, member: str) -> bytes:
    if zipfile.is_zipfile(path):
        try:
            with zipfile.ZipFile(path, "r") as zf:
                info = zf.getinfo(member)
                if info.file_size > MAX_IMAGE_READ_BYTES:
                    raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "This image is too large to display.")
                with zf.open(info, "r") as handle:
                    data = handle.read(MAX_IMAGE_READ_BYTES + 1)
                    if len(data) > MAX_IMAGE_READ_BYTES:
                        raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "This image is too large to display.")
                    return data
        except (KeyError, RuntimeError, EOFError, zipfile.BadZipFile, zlib.error) as exc:
            raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "The archive page could not be read.") from exc

    if path.suffix.lower() == ".cbr":
        tool = _find_cbr_tool()
        if not tool:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "CBR_UNSUPPORTED", "CBR reading is unavailable on this machine.")
        kind, exe = tool
        if kind == "tar":
            cmd = [exe, "-xOf", str(path), "--", member]
        elif kind == "7z":
            cmd = [exe, "x", "-so", "-spd", "--", str(path), member]
        else:
            cmd = [exe, "p", "-inul", "--", str(path), member]
        try:
            proc = subprocess.run(
                cmd, capture_output=True, timeout=_CBR_TIMEOUT,
                creationflags=_subprocess_flags(),
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "BOOK_EXTRA_UNAVAILABLE", "The archive page could not be read.") from exc
        if proc.returncode != 0 or not proc.stdout:
            raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "The archive page could not be extracted.")
        if len(proc.stdout) > MAX_IMAGE_READ_BYTES:
            raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "This image is too large to display.")
        return proc.stdout

    raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "Archive could not be read.")


class BookExtrasService:
    """Discovers, stores, and serves supplemental audiobook images and CBZ/CBR archives."""

    def __init__(self, state_root: Path):
        self.root = Path(state_root) / "book-extras"
        self._lock = threading.Lock()
        self._tokens: OrderedDict[str, dict] = OrderedDict()

    def _register(self, record: dict) -> str:
        token = hashlib.sha256(record["fingerprint"].encode("utf-8")).hexdigest()[:32]
        with self._lock:
            self._tokens[token] = record
            self._tokens.move_to_end(token)
            while len(self._tokens) > MAX_TOKEN_CACHE:
                self._tokens.popitem(last=False)
        return token

    def _describe_file(
        self,
        path: Path,
        *,
        source: str,
        display_name: str,
        folder_label: str = "",
        storage_name: str = "",
        folder_id: str = "",
        rel: str = "",
    ) -> dict | None:
        try:
            st = path.stat()
        except OSError:
            return None
        if not stat.S_ISREG(st.st_mode) or st.st_size <= 0:
            return None
        ext = path.suffix.lower()
        fp = f"{source}:{folder_id or storage_name}:{rel or path.name}:{st.st_mtime_ns}:{st.st_size}"
        if ext in _IMAGE_MIMES:
            token = self._register({
                "fingerprint": fp,
                "kind": "image",
                "source": source,
                "path": path,
                "folder_id": folder_id,
                "rel": rel,
                "mime": _IMAGE_MIMES[ext],
                "mtime_ns": st.st_mtime_ns,
                "size": st.st_size,
            })
            return {
                "token": token,
                "kind": "image",
                "name": display_name,
                "storage_name": storage_name,
                "folder": folder_label,
                "source": source,
                "page_count": 1,
                "size": st.st_size,
            }
        if ext in _ARCHIVE_EXTS:
            pages, error = _list_archive_pages(path)
            token = self._register({
                "fingerprint": fp,
                "kind": "archive",
                "source": source,
                "path": path,
                "folder_id": folder_id,
                "rel": rel,
                "pages": pages,
                "mtime_ns": st.st_mtime_ns,
                "size": st.st_size,
            })
            return {
                "token": token,
                "kind": "archive",
                "name": display_name,
                "storage_name": storage_name,
                "folder": folder_label,
                "source": source,
                "page_count": len(pages),
                "size": st.st_size,
                **({"error": error} if error else {}),
            }
        return None

    def _scan_dir(
        self,
        folders,
        folder: dict,
        rel_dir: PurePosixPath,
        *,
        include_images: bool,
        exclude_stems: set[str],
        folder_label: str,
        items: list[dict],
        seen_paths: set[str],
    ) -> None:
        if len(items) >= MAX_DISCOVERED_ITEMS:
            return
        rel_str = "" if str(rel_dir) == "." else rel_dir.as_posix()
        disk_dir = _resolve_dir(folder, rel_str)
        if disk_dir is None:
            return
        try:
            entries = sorted(disk_dir.iterdir(), key=lambda p: _natural_key(p.name))
        except OSError:
            return
        for child in entries:
            if len(items) >= MAX_DISCOVERED_ITEMS:
                break
            if child.name.startswith("."):
                continue
            ext = child.suffix.lower()
            if ext not in _ALLOWED_EXTS:
                continue
            if ext in _IMAGE_MIMES:
                if not include_images:
                    continue
                if child.stem.lower() in exclude_stems:
                    continue
            child_rel = (rel_dir / child.name).as_posix() if rel_str else child.name
            verified = _verified_file(folders, folder, child_rel)
            if verified is None:
                continue
            norm_key = os.path.normcase(str(verified))
            if norm_key in seen_paths:
                continue
            seen_paths.add(norm_key)
            item = self._describe_file(
                verified,
                source="folder",
                display_name=child.stem if ext in _ARCHIVE_EXTS else child.name,
                folder_label=folder_label,
                folder_id=folder["id"],
                rel=child_rel,
            )
            if item is not None:
                items.append(item)

    def _scan_companion_subdirs(
        self,
        folders,
        folder: dict,
        base_rel: PurePosixPath,
        items: list[dict],
        seen_paths: set[str],
    ) -> None:
        rel_str = "" if str(base_rel) == "." else base_rel.as_posix()
        disk_base = _resolve_dir(folder, rel_str)
        if disk_base is None:
            return
        try:
            subdirs = sorted(disk_base.iterdir(), key=lambda p: _natural_key(p.name))
        except OSError:
            return
        for sub in subdirs:
            if len(items) >= MAX_DISCOVERED_ITEMS:
                break
            if sub.name.startswith(".") or not _COMPANION_DIR_RE.search(sub.name):
                continue
            sub_rel = (base_rel / sub.name) if rel_str else PurePosixPath(sub.name)
            self._scan_dir(
                folders, folder, sub_rel,
                include_images=True,
                exclude_stems=set(),
                folder_label=sub.name,
                items=items,
                seen_paths=seen_paths,
            )

    def list_extras(self, folders, *, entry_id: str = "", book_key: str = "") -> dict:
        items: list[dict] = []
        seen_paths: set[str] = set()

        if entry_id:
            found = folders.library.entry_with_folder(entry_id)
            if found is not None:
                entry, folder = found
                rel_path = PurePosixPath(entry["rel"])
                book_dir = rel_path.parent
                exclude = set(_COVER_STEMS)
                exclude.add(rel_path.stem.lower())
                # 1. Direct files in the book's own folder (non-cover images + CBZ/CBR).
                self._scan_dir(
                    folders, folder, book_dir,
                    include_images=True,
                    exclude_stems=exclude,
                    folder_label="",
                    items=items,
                    seen_paths=seen_paths,
                )
                # 2. Companion subfolders inside the book's folder (e.g. "Artwork & Maps").
                self._scan_companion_subdirs(folders, folder, book_dir, items, seen_paths)
                # 3. Companion subfolders in the immediate parent (e.g. author folder's "Artwork & Maps").
                if str(book_dir) != ".":
                    parent_dir = book_dir.parent
                    if str(parent_dir) != ".":
                        self._scan_companion_subdirs(folders, folder, parent_dir, items, seen_paths)

        # 4. User-added drag-and-drop / picked files stored portably under state_root/book-extras/<hash>/
        if book_key:
            bucket_dir = self.root / _book_bucket(book_key)
            if bucket_dir.is_dir():
                try:
                    added = sorted(bucket_dir.iterdir(), key=lambda p: _natural_key(p.name))
                except OSError:
                    added = []
                for child in added:
                    if len(items) >= MAX_DISCOVERED_ITEMS:
                        break
                    if child.suffix.lower() not in _ALLOWED_EXTS:
                        continue
                    item = self._describe_file(
                        child,
                        source="added",
                        display_name=child.stem if child.suffix.lower() in _ARCHIVE_EXTS else child.name,
                        folder_label="Added",
                        storage_name=child.name,
                    )
                    if item is not None:
                        items.append(item)

        return {"items": items}

    def add_extra(self, *, book_key: str, filename: str, data_b64: str) -> dict:
        if not isinstance(book_key, str) or not book_key.strip() or len(book_key) > 512:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_KEY", "Choose a book to attach this file to.")
        if not isinstance(filename, str) or not filename.strip():
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_NAME", "Choose a file to attach.")
        if not isinstance(data_b64, str) or not data_b64:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File data is empty.")

        safe_name, ext = _sanitize_filename(filename)
        try:
            raw = base64.b64decode(data_b64, validate=True)
        except Exception as exc:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File data is not valid base64.") from exc
        if not raw:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File is empty.")
        if len(raw) > MAX_UPLOAD_RAW_BYTES:
            raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "File is larger than the 40 MB limit.")

        if ext in _IMAGE_MIMES:
            if not _is_valid_image_bytes(raw):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File does not look like a supported image.")
        elif ext == ".cbz":
            if not _is_valid_zip_bytes(raw):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File is not a valid CBZ (ZIP) archive.")
        elif ext == ".cbr":
            if not (_is_valid_rar_bytes(raw) or _is_valid_zip_bytes(raw)):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_DATA", "File is not a valid CBR archive.")

        bucket_dir = self.root / _book_bucket(book_key)
        bucket_dir.mkdir(parents=True, exist_ok=True)

        target = bucket_dir / safe_name
        stem = Path(safe_name).stem
        suffix = Path(safe_name).suffix
        counter = 2
        while target.exists() and counter < 500:
            target = bucket_dir / f"{stem} ({counter}){suffix}"
            counter += 1
        tmp = target.with_name(f".{target.name}.{os.getpid()}.tmp")
        try:
            tmp.write_bytes(raw)
            tmp.replace(target)
        except OSError as exc:
            try:
                tmp.unlink(missing_ok=True)
            except OSError:
                pass
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "BOOK_EXTRA_SAVE_FAILED", "Could not save the file.") from exc

        item = self._describe_file(
            target,
            source="added",
            display_name=target.stem if ext in _ARCHIVE_EXTS else target.name,
            folder_label="Added",
            storage_name=target.name,
        )
        if item is None:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "BOOK_EXTRA_SAVE_FAILED", "Saved file could not be read back.")
        return {"item": item}

    def remove_extra(self, *, book_key: str, storage_name: str) -> dict:
        if not isinstance(book_key, str) or not book_key.strip() or len(book_key) > 512:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_KEY", "Choose a book first.")
        if (
            not isinstance(storage_name, str)
            or not storage_name
            or "/" in storage_name
            or "\\" in storage_name
            or storage_name in {".", ".."}
            or Path(storage_name).name != storage_name
        ):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_NAME", "Invalid file name.")
        bucket_dir = (self.root / _book_bucket(book_key)).resolve()
        target = (bucket_dir / storage_name).resolve()
        if target.parent != bucket_dir:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_NAME", "Invalid file name.")
        removed = False
        if target.is_file():
            target.unlink(missing_ok=True)
            removed = True
            try:
                if not any(bucket_dir.iterdir()):
                    bucket_dir.rmdir()
            except OSError:
                pass
        return {"removed": removed}

    def read_image(self, folders, token: str, page: int = 0) -> tuple[bytes, str, str]:
        if not re.fullmatch(r"[0-9a-f]{32}", token):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_TOKEN", "Invalid extra image token.")
        with self._lock:
            record = self._tokens.get(token)
            if record is not None:
                self._tokens.move_to_end(token)
        if record is None:
            raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "Companion artwork is no longer loaded.")

        path = record["path"]
        if record["source"] == "folder":
            folder = folders.saved_folder(record["folder_id"])
            verified = _verified_file(folders, folder, record["rel"])
            if verified is None:
                raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "File is no longer available.")
            path = verified
        elif not path.is_file():
            raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "File was removed.")

        if record["kind"] == "image":
            if page != 0:
                raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_PAGE_NOT_FOUND", "Page out of range.")
            try:
                with path.open("rb") as handle:
                    size = os.fstat(handle.fileno()).st_size
                    if size > MAX_IMAGE_READ_BYTES:
                        raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "This image is too large to display.")
                    data = handle.read(MAX_IMAGE_READ_BYTES + 1)
            except (FileNotFoundError, NotADirectoryError) as exc:
                raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_NOT_FOUND", "File is no longer available.") from exc
            if len(data) > MAX_IMAGE_READ_BYTES:
                raise ApiError(HTTPStatus.CONTENT_TOO_LARGE, "BOOK_EXTRA_TOO_LARGE", "This image is too large to display.")
            mime = _sniff_image_mime(data, record.get("mime", "image/jpeg"))
            etag = f'"{token}-0"'
            return data, mime, etag

        pages = record.get("pages") or []
        if page < 0 or page >= len(pages):
            raise ApiError(HTTPStatus.NOT_FOUND, "BOOK_EXTRA_PAGE_NOT_FOUND", "Page out of range.")
        member = pages[page]
        data = _read_archive_page(path, member)
        mime = _sniff_image_mime(data, _image_mime_for_name(member) or "image/jpeg")
        etag = f'"{token}-{page}"'
        return data, mime, etag
