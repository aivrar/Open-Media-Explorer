"""Image validation, artwork normalization, disk cache and opaque relay registrations."""
from __future__ import annotations

import contextlib
import hashlib
import heapq
import json
import os
import re
import secrets
import struct
import tempfile
import threading
import time
import urllib.parse
import zlib
from dataclasses import dataclass
from http import HTTPStatus
from pathlib import Path
from typing import Any, Mapping

from worldmedia_catalog_cache import (
    BoundedFetcher, CatalogError, ChallengeHolds, _CONTROL, _KeyLocks, _SOURCE_ID,
    _clone_connector, _error, canonical_http_url,
)
from worldmedia_media import SafeConnector


ASSET_CACHE_VERSION = 1
MAX_ASSET_REGISTRATIONS = 65_536
# Still bounded by MAX_ASSET_TOTAL_BYTES and the Storage size limit.
MAX_ASSET_ENTRIES = 4096
MAX_ASSET_BYTES = 5 * 1024 * 1024
MAX_ASSET_TOTAL_BYTES = 256 * 1024 * 1024
MAX_IMAGE_DIMENSION = 8192
MAX_IMAGE_PIXELS = 40_000_000
# Relay tokens stay short-lived; the artwork they fetched stays fresh on disk much longer.
ASSET_TTL_SECONDS = 6 * 60 * 60
ASSET_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60

_ASSET_FILE = re.compile(r"^[0-9a-f]{64}\.(?:json|bin)$")
_ASSET_TEMP = re.compile(r"^\.asset-[A-Za-z0-9_-]+\.tmp$")
_ALLOWED_IMAGE_TYPES = {
    "image/jpeg": "jpeg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
}


@dataclass(slots=True)
class AssetBlob:
    data: bytes
    content_type: str
    width: int
    height: int
    etag: str
    fresh_until: float


def validate_image(data: bytes, content_type: str) -> tuple[int, int]:
    """Validate MIME, magic, dimensions, and decoded pixel budget."""

    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    expected = _ALLOWED_IMAGE_TYPES.get(media_type)
    if not expected or not isinstance(data, bytes) or not data or len(data) > MAX_ASSET_BYTES:
        raise _error(HTTPStatus.BAD_GATEWAY, "ASSET_TYPE_REJECTED", "Artwork response is not a supported image.")
    kind = ""
    width = height = 0
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24 and data[12:16] == b"IHDR":
        kind = "png"
        offset = 8
        chunks = 0
        saw_header = False
        saw_data = False
        saw_end = False
        while offset + 12 <= len(data) and chunks < 10_000:
            length = int.from_bytes(data[offset:offset + 4], "big")
            chunk_type = data[offset + 4:offset + 8]
            end = offset + 12 + length
            if length > MAX_ASSET_BYTES or end > len(data) or not re.fullmatch(rb"[A-Za-z]{4}", chunk_type):
                break
            chunk_data = data[offset + 8:offset + 8 + length]
            expected_crc = int.from_bytes(data[offset + 8 + length:end], "big")
            if zlib.crc32(chunk_type + chunk_data) & 0xFFFFFFFF != expected_crc:
                break
            if chunks == 0:
                if chunk_type != b"IHDR" or length != 13:
                    break
                width, height = struct.unpack(">II", chunk_data[:8])
                saw_header = True
            elif chunk_type == b"IDAT":
                saw_data = True
            if chunk_type == b"IEND":
                saw_end = saw_data and length == 0 and end == len(data)
                offset = end
                break
            offset = end
            chunks += 1
        if not saw_header or not saw_data or not saw_end:
            width = height = 0
    elif data[:6] in {b"GIF87a", b"GIF89a"} and len(data) >= 10:
        kind = "gif"
        width, height = struct.unpack("<HH", data[6:10])
        if data[-1:] != b"\x3b":
            width = height = 0
    elif data.startswith(b"\xff\xd8"):
        kind = "jpeg"
        index = 2
        while index + 4 <= len(data):
            if data[index] != 0xFF:
                index += 1
                continue
            while index < len(data) and data[index] == 0xFF:
                index += 1
            if index >= len(data):
                break
            marker = data[index]
            index += 1
            if marker in {0xD8, 0xD9} or 0xD0 <= marker <= 0xD7:
                continue
            if index + 2 > len(data):
                break
            segment_length = int.from_bytes(data[index:index + 2], "big")
            if segment_length < 2 or index + segment_length > len(data):
                break
            if marker in {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}:
                if segment_length < 7:
                    break
                height = int.from_bytes(data[index + 3:index + 5], "big")
                width = int.from_bytes(data[index + 5:index + 7], "big")
                break
            index += segment_length
        if not data.endswith(b"\xff\xd9"):
            width = height = 0
    elif len(data) >= 30 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        kind = "webp"
        if int.from_bytes(data[4:8], "little") + 8 != len(data):
            kind = ""
        chunk = data[12:16]
        if chunk == b"VP8X" and len(data) >= 30:
            width = 1 + int.from_bytes(data[24:27], "little")
            height = 1 + int.from_bytes(data[27:30], "little")
        elif chunk == b"VP8L" and len(data) >= 25 and data[20] == 0x2F:
            bits = int.from_bytes(data[21:25], "little")
            width = 1 + (bits & 0x3FFF)
            height = 1 + ((bits >> 14) & 0x3FFF)
        elif chunk == b"VP8 " and len(data) >= 30 and data[23:26] == b"\x9d\x01\x2a":
            width = int.from_bytes(data[26:28], "little") & 0x3FFF
            height = int.from_bytes(data[28:30], "little") & 0x3FFF
    if kind != expected or width <= 0 or height <= 0:
        raise _error(HTTPStatus.BAD_GATEWAY, "ASSET_MAGIC_MISMATCH", "Artwork MIME and image bytes do not match.")
    if width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION or width * height > MAX_IMAGE_PIXELS:
        raise _error(HTTPStatus.BAD_GATEWAY, "ASSET_DIMENSIONS_REJECTED", "Artwork dimensions are too large.")
    return width, height


# Station favicons are often Windows .ico files, or PNGs served with an icon
# MIME type. Neither is relayed as-is: icons are decoded and re-encoded as a
# fresh PNG, and the result still passes the strict validate_image() check.
_ICON_IMAGE_TYPES = frozenset({"image/x-icon", "image/vnd.microsoft.icon", "image/ico", "image/icon"})
_GENERIC_BINARY_TYPES = frozenset({"application/octet-stream", "binary/octet-stream"})
_ARTWORK_FETCH_TYPES = (*_ALLOWED_IMAGE_TYPES, *_ICON_IMAGE_TYPES, *_GENERIC_BINARY_TYPES)
_KIND_MIME = {kind: mime for mime, kind in _ALLOWED_IMAGE_TYPES.items()}
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_ICO_SIGNATURE = b"\x00\x00\x01\x00"
MAX_ICON_ENTRIES = 64
MAX_ICON_DIMENSION = 256


def _icon_error() -> CatalogError:
    return _error(HTTPStatus.BAD_GATEWAY, "ASSET_ICON_REJECTED", "Artwork icon could not be decoded.")


def _encode_png_rgba(width: int, height: int, rows: list[bytes]) -> bytes:
    def chunk(kind: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(kind + payload) & 0xFFFFFFFF
        return len(payload).to_bytes(4, "big") + kind + payload + crc.to_bytes(4, "big")

    raw = b"".join(b"\x00" + row for row in rows)
    return (
        _PNG_SIGNATURE
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def _dib_icon_to_png(blob: bytes) -> bytes:
    """Decode an uncompressed BMP-style icon image (1/4/8/24/32 bpp) to PNG."""

    if len(blob) < 40:
        raise _icon_error()
    header_size = int.from_bytes(blob[0:4], "little")
    width = int.from_bytes(blob[4:8], "little", signed=True)
    double_height = int.from_bytes(blob[8:12], "little", signed=True)
    bpp = int.from_bytes(blob[14:16], "little")
    compression = int.from_bytes(blob[16:20], "little")
    colors_used = int.from_bytes(blob[32:36], "little")
    if (
        header_size < 40 or header_size > len(blob) or compression != 0
        or bpp not in {1, 4, 8, 24, 32} or double_height <= 0 or double_height % 2
        or not 1 <= width <= MAX_ICON_DIMENSION or not 1 <= double_height // 2 <= MAX_ICON_DIMENSION
    ):
        raise _icon_error()
    height = double_height // 2
    offset = header_size
    palette: list[bytes] = []
    if bpp <= 8:
        entries = colors_used or (1 << bpp)
        if entries > (1 << bpp) or offset + 4 * entries > len(blob):
            raise _icon_error()
        palette = [bytes((blob[o + 2], blob[o + 1], blob[o])) for o in range(offset, offset + 4 * entries, 4)]
        offset += 4 * entries
    stride = ((width * bpp + 31) // 32) * 4
    mask_stride = ((width + 31) // 32) * 4
    pixels_end = offset + stride * height
    if pixels_end > len(blob):
        raise _icon_error()
    has_mask = pixels_end + mask_stride * height <= len(blob)
    use_alpha = bpp == 32 and any(blob[offset + i] for i in range(3, stride * height, 4))

    rows: list[bytes] = []
    for y in range(height):
        source_row = height - 1 - y  # DIB rows are stored bottom-up
        start = offset + source_row * stride
        mask_start = pixels_end + source_row * mask_stride
        out = bytearray()
        for x in range(width):
            if bpp == 32:
                b, g, r, a = blob[start + 4 * x:start + 4 * x + 4]
                rgb = bytes((r, g, b))
            elif bpp == 24:
                b, g, r = blob[start + 3 * x:start + 3 * x + 3]
                rgb, a = bytes((r, g, b)), 255
            else:
                bit = x * bpp
                byte = blob[start + bit // 8]
                index = (byte >> (8 - bpp - bit % 8)) & ((1 << bpp) - 1)
                if index >= len(palette):
                    raise _icon_error()
                rgb, a = palette[index], 255
            if not use_alpha:
                transparent = has_mask and (blob[mask_start + x // 8] >> (7 - x % 8)) & 1
                a = 0 if transparent else 255
            out += rgb + bytes((a,))
        rows.append(bytes(out))
    return _encode_png_rgba(width, height, rows)


def _ico_to_png(data: bytes) -> bytes:
    """Pick the largest, deepest image in an .ico file and return it as PNG bytes."""

    if len(data) < 6 or not data.startswith(_ICO_SIGNATURE):
        raise _icon_error()
    count = int.from_bytes(data[4:6], "little")
    directory_end = 6 + 16 * count
    if not 1 <= count <= MAX_ICON_ENTRIES or directory_end > len(data):
        raise _icon_error()
    best: tuple[tuple[int, int], int, int] | None = None
    for index in range(count):
        entry = data[6 + 16 * index:6 + 16 * (index + 1)]
        width = entry[0] or 256
        height = entry[1] or 256
        bpp = int.from_bytes(entry[6:8], "little")
        size = int.from_bytes(entry[8:12], "little")
        start = int.from_bytes(entry[12:16], "little")
        if size <= 0 or start < directory_end or start + size > len(data):
            continue
        rank = (width * height, bpp)
        if best is None or rank > best[0]:
            best = (rank, start, size)
    if best is None:
        raise _icon_error()
    image = data[best[1]:best[1] + best[2]]
    if image.startswith(_PNG_SIGNATURE):
        return bytes(image)
    return _dib_icon_to_png(image)


def _sniff_image_kind(data: bytes) -> str:
    if data.startswith(_PNG_SIGNATURE):
        return "png"
    if data.startswith(b"\xff\xd8"):
        return "jpeg"
    if data[:6] in {b"GIF87a", b"GIF89a"}:
        return "gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return ""


def _trim_trailing_bytes(data: bytes, kind: str) -> bytes:
    """Drop junk some servers append after a complete PNG or JPEG.

    Browsers ignore it; validate_image() requires the file to end at its
    terminator. Only the bytes after the image's own end marker are removed.
    """

    if kind == "png":
        offset = len(_PNG_SIGNATURE)
        for _ in range(10_000):
            if offset + 12 > len(data):
                return data
            length = int.from_bytes(data[offset:offset + 4], "big")
            end = offset + 12 + length
            if end > len(data):
                return data
            if data[offset + 4:offset + 8] == b"IEND":
                return data[:end]
            offset = end
        return data
    if kind == "jpeg" and not data.endswith(b"\xff\xd9"):
        marker = data.rfind(b"\xff\xd9")
        if marker > 2:
            return data[:marker + 2]
    return data


def normalize_artwork(data: bytes, content_type: str) -> tuple[bytes, str]:
    """Repair common favicon/logo serving mistakes; anything else is unchanged.

    - .ico icons (or PNGs served with an icon MIME type) become PNG;
    - images served as application/octet-stream get their real image type;
    - junk after a complete PNG/JPEG is trimmed.
    The returned pair must still pass validate_image(); this never relaxes the
    MIME/magic agreement (a PNG labelled image/jpeg is still rejected).
    """

    media_type = (content_type or "").split(";", 1)[0].strip().lower()
    if not isinstance(data, bytes) or len(data) > MAX_ASSET_BYTES:
        return data, content_type
    if media_type in _ICON_IMAGE_TYPES:
        if data.startswith(_PNG_SIGNATURE):
            return _trim_trailing_bytes(data, "png"), "image/png"
        if data.startswith(_ICO_SIGNATURE):
            return _ico_to_png(data), "image/png"
        raise _error(HTTPStatus.BAD_GATEWAY, "ASSET_TYPE_REJECTED", "Artwork response is not a supported image.")
    # A common favicon mistake: an .ico file served as image/png.
    if media_type == "image/png" and data.startswith(_ICO_SIGNATURE):
        return _ico_to_png(data), "image/png"
    if media_type in _GENERIC_BINARY_TYPES:
        kind = _sniff_image_kind(data)
        if kind:
            return _trim_trailing_bytes(data, kind), _KIND_MIME[kind]
        if data.startswith(_ICO_SIGNATURE):
            return _ico_to_png(data), "image/png"
        raise _error(HTTPStatus.BAD_GATEWAY, "ASSET_TYPE_REJECTED", "Artwork response is not a supported image.")
    expected = _ALLOWED_IMAGE_TYPES.get(media_type)
    if expected and _sniff_image_kind(data) == expected:
        return _trim_trailing_bytes(data, expected), content_type
    return data, content_type


class AssetCache:
    """Bounded binary cache stored only under native cache/assets-v1."""

    def __init__(
        self,
        cache_root: Path,
        *,
        clock: Any = time,
        max_entries: int = MAX_ASSET_ENTRIES,
        max_total_bytes: int = MAX_ASSET_TOTAL_BYTES,
    ) -> None:
        self.cache_root = Path(cache_root).resolve()
        self.root = (self.cache_root / "assets-v1").resolve()
        self.root.relative_to(self.cache_root)
        self.clock = clock
        self.max_entries = max(1, int(max_entries))
        self.max_total_bytes = max(MAX_ASSET_BYTES, int(max_total_bytes))
        self._lock = threading.RLock()
        self._entry_sizes: dict[str, int] = {}
        self._total_bytes = 0
        self._available = False
        self._ensure_storage()

    def _ensure_storage(self) -> bool:
        """Open/prune the optional asset cache, degrading safely if unavailable."""

        with self._lock:
            try:
                if self._available and self.root.is_dir() and not self.root.is_symlink():
                    return True
                self._available = False
                self.root.mkdir(parents=True, exist_ok=True)
                if self.root.is_symlink() or not self.root.is_dir():
                    return False
                self._cleanup_temps()
                self._prune_locked()
                self._available = True
                return True
            except OSError:
                self._available = False
                return False

    def _cleanup_temps(self) -> None:
        for path in self.root.iterdir():
            if path.is_file() and not path.is_symlink() and _ASSET_TEMP.fullmatch(path.name):
                path.unlink(missing_ok=True)

    @staticmethod
    def _key(url: str) -> str:
        return hashlib.sha256(url.encode("utf-8")).hexdigest()

    def _paths(self, url: str) -> tuple[Path, Path]:
        digest = self._key(url)
        return self.root / f"{digest}.json", self.root / f"{digest}.bin"

    def _delete_pair(self, meta: Path, binary: Path) -> None:
        meta.unlink(missing_ok=True)
        binary.unlink(missing_ok=True)

    def _forget_locked(self, digest: str) -> None:
        self._total_bytes = max(0, self._total_bytes - self._entry_sizes.pop(digest, 0))

    def get(self, url: str, *, allow_stale: bool = False) -> AssetBlob | None:
        """Return validated cached artwork, or None.

        Expired artwork is kept on disk (not served) until a refresh replaces
        it, so it can stand in when that refresh meets a browser check;
        `allow_stale` returns it then, after the same full validation.
        """
        meta, binary = self._paths(url)
        if not self._ensure_storage():
            return None
        now = float(self.clock.time())
        with self._lock:
            if any(path.is_symlink() for path in (meta, binary)) or not meta.is_file() or not binary.is_file():
                return None
            try:
                meta_size = meta.stat().st_size
                binary_size = binary.stat().st_size
                if meta_size > 16 * 1024 or binary_size > MAX_ASSET_BYTES:
                    raise ValueError("oversize asset cache")
                payload = json.loads(meta.read_text(encoding="utf-8"))
                with binary.open("rb") as handle:
                    data = handle.read(MAX_ASSET_BYTES + 1)
                if len(data) > MAX_ASSET_BYTES:
                    raise ValueError("oversize asset cache")
                content_sha256 = hashlib.sha256(data).hexdigest()
                if (
                    not isinstance(payload, dict)
                    or payload.get("version") != ASSET_CACHE_VERSION
                    or payload.get("key_digest") != self._key(url)
                    or payload.get("content_sha256") != content_sha256
                    or payload.get("size") != len(data)
                    or payload.get("etag") != '"' + content_sha256 + '"'
                    or not isinstance(payload.get("fresh_until"), (int, float))
                ):
                    raise ValueError("invalid asset cache")
                if float(payload["fresh_until"]) <= now and not allow_stale:
                    return None  # Expired: kept until its refresh succeeds.
                content_type = payload.get("content_type")
                if content_type not in _ALLOWED_IMAGE_TYPES:
                    raise ValueError("invalid asset type")
                width, height = validate_image(data, content_type)
                if width != payload.get("width") or height != payload.get("height"):
                    raise ValueError("invalid asset dimensions")
                digest = self._key(url)
                size = meta_size + binary_size
                self._total_bytes += size - self._entry_sizes.get(digest, 0)
                self._entry_sizes[digest] = size
                os.utime(meta, None)
                os.utime(binary, None)
                return AssetBlob(data, content_type, width, height, payload["etag"], float(payload["fresh_until"]))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, TypeError, ValueError, CatalogError):
                with contextlib.suppress(OSError):
                    self._delete_pair(meta, binary)
                self._forget_locked(self._key(url))
                return None

    def put(self, url: str, data: bytes, content_type: str, *, ttl: float) -> AssetBlob:
        width, height = validate_image(data, content_type)
        if not self._ensure_storage():
            raise OSError("asset cache is unavailable")
        now = float(self.clock.time())
        content_sha256 = hashlib.sha256(data).hexdigest()
        etag = '"' + content_sha256 + '"'
        meta, binary = self._paths(url)
        payload = {
            "version": ASSET_CACHE_VERSION,
            "key_digest": self._key(url),
            "content_sha256": content_sha256,
            "content_type": content_type,
            "width": width,
            "height": height,
            "size": len(data),
            "etag": etag,
            "stored_at": now,
            "fresh_until": now + max(1.0, float(ttl)),
        }
        encoded = (json.dumps(payload, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
        try:
            with self._lock:
                digest = self._key(url)
                self._atomic_write(binary, data)
                try:
                    self._atomic_write(meta, encoded)
                except Exception:
                    self._delete_pair(meta, binary)
                    self._forget_locked(digest)
                    raise
                size = len(data) + len(encoded)
                self._total_bytes += size - self._entry_sizes.get(digest, 0)
                self._entry_sizes[digest] = size
                if len(self._entry_sizes) > self.max_entries or self._total_bytes > self.max_total_bytes:
                    self._prune_locked()
        except OSError:
            self._available = False
            raise
        return AssetBlob(data, content_type, width, height, etag, payload["fresh_until"])

    def _atomic_write(self, path: Path, data: bytes) -> None:
        path.resolve().relative_to(self.root)
        descriptor, temporary_name = tempfile.mkstemp(prefix=".asset-", suffix=".tmp", dir=self.root)
        temporary = Path(temporary_name)
        try:
            with os.fdopen(descriptor, "wb") as handle:
                descriptor = -1
                handle.write(data)
                handle.flush()
                # Artwork is a disposable cache, not user data. Atomic replace
                # protects readers; forcing two physical disk flushes per image
                # only delays the visible thumbnail and serializes the relay.
            os.replace(temporary, path)
        finally:
            if descriptor >= 0:
                with contextlib.suppress(OSError):
                    os.close(descriptor)
            temporary.unlink(missing_ok=True)

    def _prune_locked(self) -> None:
        entries: list[tuple[float, int, Path, Path]] = []
        for meta in self.root.glob("*.json"):
            if meta.is_symlink() or not _ASSET_FILE.fullmatch(meta.name):
                continue
            binary = meta.with_suffix(".bin")
            if binary.is_symlink() or not binary.is_file():
                meta.unlink(missing_ok=True)
                continue
            try:
                stat = meta.stat()
                size = stat.st_size + binary.stat().st_size
            except OSError:
                continue
            entries.append((stat.st_mtime, size, meta, binary))
        total = sum(entry[1] for entry in entries)
        entries.sort(key=lambda entry: entry[0], reverse=True)
        over_limit = len(entries) > self.max_entries or total > self.max_total_bytes
        target_entries = max(1, int(self.max_entries * 0.90)) if over_limit else self.max_entries
        target_bytes = max(MAX_ASSET_BYTES, int(self.max_total_bytes * 0.90)) \
            if over_limit else self.max_total_bytes
        # Prune with hysteresis so a full long-running cache does not rescan
        # and sort the directory again for every single newly viewed image.
        while len(entries) > target_entries or total > target_bytes:
            _mtime, size, meta, binary = entries.pop()
            self._delete_pair(meta, binary)
            total -= size
        known = {path for entry in entries for path in entry[2:]}
        for path in self.root.iterdir():
            if path in known or path.is_symlink() or not path.is_file() or not _ASSET_FILE.fullmatch(path.name):
                continue
            # Orphaned recognized cache files are safe to remove; unrelated files
            # are never touched.
            path.unlink(missing_ok=True)
        self._entry_sizes = {meta.stem: size for _mtime, size, meta, _binary in entries}
        self._total_bytes = total

    def clear(self) -> int:
        removed = 0
        if not self._ensure_storage():
            return removed
        with self._lock:
            try:
                paths = list(self.root.iterdir())
            except OSError:
                self._available = False
                return removed
            for path in paths:
                if path.is_symlink() or not path.is_file() or not (
                    _ASSET_FILE.fullmatch(path.name) or _ASSET_TEMP.fullmatch(path.name)
                ):
                    continue
                path.resolve().relative_to(self.root)
                try:
                    path.unlink(missing_ok=True)
                    removed += 1
                except OSError:
                    continue
            self._prune_locked()
        return removed


@dataclass(slots=True)
class AssetRegistration:
    token: str
    url: str
    source_id: str
    item_id: str
    expires_at: float

    @property
    def scope(self) -> tuple[str, str]:
        return self.source_id, self.item_id

    def public_data(self) -> dict[str, Any]:
        return {
            "asset_id": self.token,
            "relay_url": f"/api/v1/assets/{self.token}",
            "expires_at": self.expires_at,
        }


class AssetRegistry:
    def __init__(
        self,
        cache_root: Path,
        *,
        connector: Any | None = None,
        clock: Any = time,
        ttl_seconds: float | None = None,
        cache: AssetCache | None = None,
        cache_ttl_seconds: float | None = None,
        cache_enabled: Any = lambda: True,
    ) -> None:
        self.connector = connector or SafeConnector()
        self._song_art_connector = None
        self.clock = clock
        self.ttl_seconds = max(60.0, min(float(ASSET_TTL_SECONDS if ttl_seconds is None else ttl_seconds), 24 * 60 * 60))
        # A caller that sets only the token lifetime keeps the cache on the same lifetime.
        if cache_ttl_seconds is None:
            cache_ttl_seconds = ASSET_CACHE_TTL_SECONDS if ttl_seconds is None else self.ttl_seconds
        self.cache_ttl_seconds = max(60.0, min(float(cache_ttl_seconds), ASSET_CACHE_TTL_SECONDS))
        self.cache_enabled = cache_enabled
        self.cache = cache or AssetCache(cache_root, clock=clock)
        self._cancel = threading.Event()
        self._challenge_holds = ChallengeHolds()
        self._lock = threading.RLock()
        self._condition = threading.Condition(self._lock)
        self._active = 0
        self._entries: dict[str, AssetRegistration] = {}
        self._index: dict[tuple[str, str, str], str] = {}
        self._expiry_heap: list[tuple[float, str]] = []
        self._fetch_locks = _KeyLocks()
        self._closed = False
        self._cache_epoch = 0

    def register(self, payload: Mapping[str, Any]) -> AssetRegistration:
        if not isinstance(payload, Mapping) or set(payload) != {"url", "source_id", "item_id"}:
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_ASSET_REQUEST", "Artwork registration requires URL, source ID, and item ID only.")
        url = payload.get("url")
        source_id = payload.get("source_id")
        item_id = payload.get("item_id")
        if not isinstance(source_id, str) or not _SOURCE_ID.fullmatch(source_id):
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_ASSET_SCOPE", "Artwork source scope is invalid.")
        if not isinstance(item_id, str) or not item_id.strip() or len(item_id) > 512 or _CONTROL.search(item_id):
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_ASSET_SCOPE", "Artwork item scope is invalid.")
        canonical = canonical_http_url(url)
        if source_id == "song-art":
            target = urllib.parse.urlsplit(canonical)
            if not _song_art_origin(target.scheme, target.hostname, target.port or 443):
                raise _error(HTTPStatus.FORBIDDEN, "ASSET_TARGET_REJECTED", "Song cover artwork must use Apple's image CDN.")
        # Resolve at registration so rejected/private targets never become
        # apparently valid opaque URLs.
        self.connector.resolve(canonical)
        now = float(self.clock.time())
        key = (source_id, item_id, canonical)
        with self._lock:
            if self._closed:
                raise _error(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_SERVICE_STOPPED", "Artwork service is stopping.", True)
            self._prune_locked(now)
            existing = self._index.get(key)
            if existing and existing in self._entries:
                reg = self._entries[existing]
                refreshed = now + self.ttl_seconds
                if refreshed - reg.expires_at >= 60.0:
                    reg.expires_at = refreshed
                    heapq.heappush(self._expiry_heap, (reg.expires_at, existing))
                return reg
            if len(self._entries) >= MAX_ASSET_REGISTRATIONS:
                raise _error(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_REGISTRY_FULL", "Artwork relay is temporarily full.", True)
            token = secrets.token_urlsafe(32)
            registration = AssetRegistration(token, canonical, source_id, item_id.strip(), now + self.ttl_seconds)
            self._entries[token] = registration
            self._index[key] = token
            heapq.heappush(self._expiry_heap, (registration.expires_at, token))
            return registration

    def get(self, token: str, *, source_id: str | None = None, item_id: str | None = None) -> AssetRegistration:
        now = float(self.clock.time())
        with self._lock:
            self._prune_locked(now)
            registration = self._entries.get(token)
            if not registration or registration.expires_at <= now:
                raise _error(HTTPStatus.NOT_FOUND, "ASSET_TOKEN_EXPIRED", "Artwork relay token is invalid or expired.")
            if source_id is not None and (source_id, item_id) != registration.scope:
                raise _error(HTTPStatus.FORBIDDEN, "ASSET_SCOPE_MISMATCH", "Artwork relay scope does not match.")
            refreshed = now + self.ttl_seconds
            if refreshed - registration.expires_at >= 60.0:
                registration.expires_at = refreshed
                heapq.heappush(self._expiry_heap, (registration.expires_at, token))
            return registration

    @contextlib.contextmanager
    def _operation(self):
        with self._condition:
            if self._closed:
                raise _error(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_SERVICE_STOPPED", "Artwork service is stopping.", True)
            self._active += 1
        try:
            yield
        finally:
            with self._condition:
                self._active -= 1
                self._condition.notify_all()

    def read(self, token: str) -> AssetBlob:
        with self._operation():
            return self._read(token)

    def _read(self, token: str) -> AssetBlob:
        registration = self.get(token)
        song_art = registration.source_id == "song-art"
        cache_key = f"song-art:{registration.url}" if song_art else registration.url
        cached = self.cache.get(cache_key)
        if cached:
            return cached
        with self._fetch_locks.lease(cache_key):
            registration = self.get(token)
            cached = self.cache.get(cache_key)
            if cached:
                return cached
            with self._lock:
                if self._closed:
                    raise _error(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_SERVICE_STOPPED", "Artwork service is stopping.", True)
                cache_epoch = self._cache_epoch
                if song_art and self._song_art_connector is None:
                    self._song_art_connector = _clone_connector(
                        self.connector, lambda target: _song_art_origin(target.scheme, target.host, target.port),
                    )
                connector = self._song_art_connector if song_art else self.connector
            try:
                fetched = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                    registration.url,
                    accept="image/webp,image/png,image/jpeg,image/gif;q=0.9,image/x-icon;q=0.5",
                    allowed_types=_ARTWORK_FETCH_TYPES,
                    max_compressed=MAX_ASSET_BYTES,
                    max_decoded=MAX_ASSET_BYTES,
                )
            except CatalogError as error:
                # A browser check is not an answer about the image: keep showing the
                # validated artwork from the last successful fetch, if there is any.
                if error.code == "CATALOG_SOURCE_CHALLENGE":
                    stale = self.cache.get(cache_key, allow_stale=True)
                    if stale:
                        return stale
                raise
            data, content_type = normalize_artwork(fetched.data, fetched.content_type)
            width, height = validate_image(data, content_type)
            save = bool(self.cache_enabled())
            with self._lock:
                if cache_epoch != self._cache_epoch or self._closed or not save:
                    etag = '"' + hashlib.sha256(data).hexdigest() + '"'
                    return AssetBlob(
                        data,
                        content_type,
                        width,
                        height,
                        etag,
                        float(self.clock.time()) + self.ttl_seconds,
                    )
                try:
                    return self.cache.put(cache_key, data, content_type, ttl=self.cache_ttl_seconds)
                except OSError:
                    etag = '"' + hashlib.sha256(data).hexdigest() + '"'
                    return AssetBlob(
                        data,
                        content_type,
                        width,
                        height,
                        etag,
                        float(self.clock.time()) + self.ttl_seconds,
                    )

    def expire(self, token: str, payload: Mapping[str, Any]) -> None:
        if not isinstance(payload, Mapping) or set(payload) != {"source_id", "item_id"}:
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_ASSET_EXPIRY", "Artwork expiry requires its exact scope.")
        registration = self.get(token, source_id=payload.get("source_id"), item_id=payload.get("item_id"))
        with self._lock:
            self._entries.pop(registration.token, None)
            self._index.pop((registration.source_id, registration.item_id, registration.url), None)

    def _prune_locked(self, now: float) -> None:
        while self._expiry_heap and self._expiry_heap[0][0] <= now:
            _expires_at, token = heapq.heappop(self._expiry_heap)
            value = self._entries.get(token)
            if not value or value.expires_at > now:
                continue
            self._entries.pop(token, None)
            self._index.pop((value.source_id, value.item_id, value.url), None)

    def clear_registrations(self) -> int:
        with self._lock:
            count = len(self._entries)
            self._entries.clear()
            self._index.clear()
            self._expiry_heap.clear()
            return count

    def clear_cache(self) -> int:
        with self._lock:
            self._cache_epoch += 1
            return self.cache.clear()

    def shutdown(self, timeout: float = 5.0) -> bool:
        deadline = time.monotonic() + max(0.0, float(timeout))
        with self._condition:
            self._closed = True
            self._cache_epoch += 1
            self._cancel.set()
            self._entries.clear()
            self._index.clear()
            self._expiry_heap.clear()
            while self._active:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return False
                self._condition.wait(min(remaining, 0.1))
            return True


def _song_art_origin(scheme: str, host: str, port: int) -> bool:
    return scheme == "https" and port == 443 and host.endswith(".mzstatic.com")
