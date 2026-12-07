"""Artwork for the Computer library, with bounded local FFmpeg work."""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import stat
import struct
import subprocess
import tempfile
import threading
import time
import zlib
from collections import OrderedDict, deque
from contextlib import contextmanager
from enum import Enum
from http import HTTPStatus
from pathlib import Path, PurePosixPath

from worldmedia_computer_library import _ordinary_path
from worldmedia_computer_probe import _FORMATS
from worldmedia_ffmpeg import discovery_candidates
from worldmedia_security import ApiError


ART_ROUTE = "/api/v1/computer/art/"
ART_TIMEOUT = 20.0
MAX_RUNNING = 4
MAX_WAITING = 200
FAILURE_TTL = 10 * 60
TRIM_INTERVAL = 60.0
CACHE_LIMIT = 400 * 1024 * 1024
CACHE_TARGET = 320 * 1024 * 1024
_FORMAT_VERSION = 3
_FOLDER_FORMAT_VERSION = 4
_MAX_IMAGE_BYTES = 6 * 1024 * 1024
_DIRECT_IMAGE_MAX_BYTES = 1024 * 1024
_DIRECT_PNG_MAX_BYTES = 512 * 1024
_DIRECT_IMAGE_MAX_PIXELS = 16 * 1024 * 1024
_IMAGE_FORMATS = {"image/jpeg": "jpeg_pipe", "image/png": "png_pipe", "image/webp": "webp_pipe"}
# Pictures are kept as <key>.jpg/.png/.webp. A sidecar picture also gets a small <key>.json
# pointer so a drive that is not connected can still show it.
_CACHE_FILE = re.compile(r"[0-9a-f]{64}\.(?:jpg|png|webp|json)")
_CACHE_PICTURE = re.compile(r"[0-9a-f]{64}\.(?:jpg|png|webp)")
_CACHE_TYPES = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
_CACHE_SUFFIX = {content_type: suffix for suffix, content_type in _CACHE_TYPES.items()}
_POINTER_VERSION = 1
_POINTER_MAX_BYTES = 1024
_POLL_INTERVAL = 0.02


_FOUND_FFMPEG: tuple[float, str] | None = None
_FOUND_FFMPEG_SECONDS = 30.0


def find_art_ffmpeg(paths) -> str | None:
    # Artwork only needs the FFmpeg executable. Reuse the app's discovery order
    # without launching the recording service's separate capability probes.
    # Every picture, play and subtitle request asks: remember a found one for a short while.
    global _FOUND_FFMPEG
    found = _FOUND_FFMPEG
    if found is not None and time.monotonic() - found[0] < _FOUND_FFMPEG_SECONDS and os.path.isfile(found[1]):
        return found[1]
    for candidate in discovery_candidates(paths):
        path = candidate.ffmpeg_path
        if candidate.source == "PATH" and not path.is_absolute():
            continue
        if path.is_file():
            _FOUND_FFMPEG = (time.monotonic(), str(path.resolve()))
            return _FOUND_FFMPEG[1]
    _FOUND_FFMPEG = None
    return None


class FfmpegResult(Enum):
    SUCCESS = "success"
    FAILED = "failed"
    TIMEOUT = "timed out"
    CANCELLED = "cancelled"

    def __bool__(self) -> bool:
        return self is FfmpegResult.SUCCESS


def _stderr_reader(process):
    """Drain FFmpeg without allowing a long encode to accumulate a large log."""
    tail = bytearray()

    def drain():
        try:
            while block := process.stderr.read1(8192):
                tail.extend(block)
                del tail[:-2048]
        except OSError:
            pass

    return tail, threading.Thread(target=drain, name="computer-ffmpeg-stderr", daemon=True)


def _run_ffmpeg(command: list[str], *, timeout: float, cancelled) -> FfmpegResult:
    if cancelled():
        return FfmpegResult.CANCELLED
    flags = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS if os.name == "nt" else 0
    deadline = time.monotonic() + timeout
    with subprocess.Popen(command, shell=False, creationflags=flags, stdin=subprocess.DEVNULL,
                          stdout=subprocess.DEVNULL, stderr=subprocess.PIPE) as process:
        tail, reader = _stderr_reader(process)
        try:
            reader.start()
            while True:
                if cancelled():
                    result = FfmpegResult.CANCELLED
                    break
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    result = FfmpegResult.TIMEOUT
                    break
                try:
                    result = FfmpegResult.FAILED if process.wait(timeout=min(remaining, _POLL_INTERVAL)) else FfmpegResult.SUCCESS
                    break
                except subprocess.TimeoutExpired:
                    continue
        finally:
            if process.poll() is None:
                try:
                    process.kill()
                except ProcessLookupError:
                    pass
            process.wait()
            if reader.ident is not None:
                reader.join()
        if result in (FfmpegResult.FAILED, FfmpegResult.TIMEOUT):
            logging.getLogger(__name__).warning("Computer FFmpeg %s (exit %s). stderr tail: %r",
                                               result.value, process.returncode, tail.decode("utf-8", "replace"))
        return result


def _image_type(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _image_bytes(path, *, limit: int = _MAX_IMAGE_BYTES) -> bytes:
    with open(path, "rb") as handle:
        size = os.fstat(handle.fileno())
        if not stat.S_ISREG(size.st_mode) or size.st_size > limit:
            return b""
        return handle.read(size.st_size + 1)


def _static_png(data: bytes) -> bool:
    if len(data) < 45 or struct.unpack_from(">I4s", data, 8) != (13, b"IHDR"):
        return False
    width, height = struct.unpack_from(">II", data, 16)
    if not 0 < width * height <= _DIRECT_IMAGE_MAX_PIXELS:
        return False
    view = memoryview(data)
    offset = 8
    has_pixels = False
    while offset + 12 <= len(data):
        size, kind = struct.unpack_from(">I4s", data, offset)
        end = offset + 8 + size
        if end + 4 > len(data) or kind in (b"acTL", b"fcTL", b"fdAT"):
            return False
        if zlib.crc32(view[offset + 4:end]) != struct.unpack_from(">I", data, end)[0]:
            return False
        if kind == b"IEND":
            return has_pixels and size == 0 and end + 4 == len(data)
        if kind == b"IDAT" and size:
            has_pixels = True
        offset = end + 4
    return False


def _static_webp(data: bytes) -> bool:
    if int.from_bytes(data[4:8], "little") != len(data) - 8:
        return False
    offset = 12
    canvas = dimensions = None
    while offset + 8 <= len(data):
        kind, size = struct.unpack_from("<4sI", data, offset)
        start = offset + 8
        end = start + size + (size & 1)
        if end > len(data) or kind in (b"ANIM", b"ANMF"):
            return False
        if kind == b"VP8X":
            if offset != 12 or size != 10 or data[start] & 0x02:
                return False
            canvas = (1 + int.from_bytes(data[start + 4:start + 7], "little"),
                      1 + int.from_bytes(data[start + 7:start + 10], "little"))
        elif kind in (b"VP8 ", b"VP8L"):
            if dimensions is not None:
                return False
            if kind == b"VP8 ":
                tag = int.from_bytes(data[start:start + 3], "little")
                if not 0 < tag >> 5 < size - 10 or tag & 1 or data[start + 3:start + 6] != b"\x9d\x01\x2a":
                    return False
                width, height = struct.unpack_from("<HH", data, start + 6)
                dimensions = (width & 0x3fff, height & 0x3fff)
            else:
                if size <= 5 or data[start] != 0x2f:
                    return False
                header = struct.unpack_from("<I", data, start + 1)[0]
                if header >> 29:
                    return False
                dimensions = (1 + (header & 0x3fff), 1 + ((header >> 14) & 0x3fff))
        offset = end
    return (offset == len(data) and dimensions is not None
            and (canvas is None or canvas == dimensions)
            and 0 < dimensions[0] * dimensions[1] <= _DIRECT_IMAGE_MAX_PIXELS)


def _direct_image_type(data: bytes, *, limit: int, png_limit: int) -> str | None:
    if len(data) > limit:
        return None
    content_type = _image_type(data)
    # Check containers without decoding pixels. Leave animation and large rasters to FFmpeg.
    if content_type == "image/png" and (len(data) > png_limit or not _static_png(data)):
        return None
    if content_type == "image/webp" and not _static_webp(data):
        return None
    return content_type


def _synchsafe(data: bytes) -> int:
    if len(data) != 4 or any(b & 0x80 for b in data):
        return -1
    return (data[0] << 21) | (data[1] << 14) | (data[2] << 7) | data[3]


def _parse_flac_picture(payload: bytes, max_bytes: int) -> tuple[int, bytes, str] | None:
    if len(payload) < 32:
        return None
    pic_type, mime_len = struct.unpack_from(">II", payload, 0)
    pos = 8 + mime_len
    if mime_len > 128 or pos + 24 > len(payload):
        return None
    (desc_len,) = struct.unpack_from(">I", payload, pos)
    pos += 4 + desc_len + 16
    if pos + 4 > len(payload):
        return None
    (img_len,) = struct.unpack_from(">I", payload, pos)
    pos += 4
    if not (8 <= img_len <= max_bytes) or pos + img_len > len(payload):
        return None
    raw = payload[pos:pos + img_len]
    mime = _image_type(raw)
    return (pic_type, raw, mime) if mime else None


def _extract_mp3_cover(handle, file_size: int, max_bytes: int) -> tuple[bytes, str] | None:
    header = handle.read(10)
    if len(header) < 10 or header[:3] != b"ID3":
        return None
    version = header[3]
    flags = header[5]
    if version not in (2, 3, 4) or (flags & 0x80):
        return None
    tag_size = _synchsafe(header[6:10])
    if tag_size <= 0:
        return None
    tag_end = min(file_size, 10 + tag_size)
    if tag_end > _MAX_IMAGE_BYTES + 2 * 1024 * 1024:
        return None
    if flags & 0x40:
        # Skip ID3v2.3/v2.4 extended header
        ext_hdr = handle.read(4)
        if len(ext_hdr) < 4:
            return None
        ext_size = _synchsafe(ext_hdr) if version == 4 else int.from_bytes(ext_hdr, "big")
        if ext_size < 0:
            return None
        skip = ext_size - 4 if version == 4 else ext_size
        if skip > 0:
            handle.seek(handle.tell() + skip)
    key_size = 3 if version == 2 else 4
    hdr_size = 6 if version == 2 else 10
    fallback = None
    while handle.tell() + hdr_size <= tag_end:
        fhdr = handle.read(hdr_size)
        if len(fhdr) < hdr_size or not fhdr[0]:
            break
        key = fhdr[:key_size]
        if version == 2:
            frame_len = int.from_bytes(fhdr[3:6], "big")
            frame_flags = 0
        elif version == 4:
            frame_len = _synchsafe(fhdr[4:8])
            frame_flags = fhdr[9]
        else:
            frame_len = int.from_bytes(fhdr[4:8], "big")
            frame_flags = fhdr[9]
        if frame_len <= 0:
            break
        frame_start = handle.tell()
        frame_end = frame_start + frame_len
        if frame_end > tag_end:
            break
        if key in (b"APIC", b"PIC") and not (frame_flags & 0x0E) and frame_len <= max_bytes + 8192:
            data = handle.read(frame_len)
            pos = 4 if (version == 4 and (frame_flags & 0x01)) else 0
            if pos + 4 < len(data):
                encoding = data[pos]
                pos += 1
                if version == 2:
                    pos += 3
                else:
                    nul = data.find(b"\x00", pos, min(len(data), pos + 128))
                    if nul < 0:
                        pos = len(data)
                    else:
                        pos = nul + 1
                if pos + 2 < len(data):
                    pic_type = data[pos]
                    pos += 1
                    if encoding in (1, 2):
                        while pos + 1 < len(data) and not (data[pos] == 0 and data[pos + 1] == 0):
                            pos += 2
                        pos += 2
                    else:
                        nul = data.find(b"\x00", pos, min(len(data), pos + 4096))
                        pos = nul + 1 if nul >= 0 else len(data)
                    if pos + 8 <= len(data):
                        raw = data[pos:]
                        mime = _image_type(raw)
                        if mime and len(raw) <= max_bytes:
                            if pic_type == 3:
                                return raw, mime
                            if fallback is None:
                                fallback = (raw, mime)
        handle.seek(frame_end)
    return fallback


def _extract_flac_cover(handle, file_size: int, max_bytes: int) -> tuple[bytes, str] | None:
    head = handle.read(4)
    if head[:3] == b"ID3":
        rest = handle.read(6)
        if len(rest) < 6:
            return None
        tag_size = _synchsafe(rest[2:6])
        if tag_size < 0:
            return None
        handle.seek(10 + tag_size)
        head = handle.read(4)
    if head != b"fLaC":
        return None
    fallback = None
    for _ in range(128):
        bhdr = handle.read(4)
        if len(bhdr) < 4:
            break
        last_block = bool(bhdr[0] & 0x80)
        btype = bhdr[0] & 0x7F
        blen = int.from_bytes(bhdr[1:4], "big")
        block_end = handle.tell() + blen
        if block_end > file_size:
            break
        if btype == 6 and 32 <= blen <= max_bytes + 8192:
            parsed = _parse_flac_picture(handle.read(blen), max_bytes)
            if parsed is not None:
                pic_type, raw, mime = parsed
                if pic_type == 3:
                    return raw, mime
                if fallback is None:
                    fallback = (raw, mime)
        if last_block:
            break
        handle.seek(block_end)
    return fallback


def _iter_mp4_atoms(handle, start: int, end: int):
    pos = start
    while pos + 8 <= end:
        handle.seek(pos)
        hdr = handle.read(8)
        if len(hdr) < 8:
            break
        size, key = struct.unpack(">I4s", hdr)
        body = pos + 8
        if size == 1:
            ext = handle.read(8)
            if len(ext) < 8:
                break
            (size,) = struct.unpack(">Q", ext)
            body = pos + 16
        elif size == 0:
            size = end - pos
        tail = pos + size
        if tail < body or tail > end:
            break
        yield key, body, tail
        pos = tail


def _extract_mp4_cover(handle, file_size: int, max_bytes: int) -> tuple[bytes, str] | None:
    first = handle.read(8)
    if len(first) < 8 or first[4:8] != b"ftyp":
        return None
    for key, body, tail in _iter_mp4_atoms(handle, 0, file_size):
        if key != b"moov":
            continue
        for atom, abody, atail in _iter_mp4_atoms(handle, body, tail):
            if atom != b"udta":
                continue
            for child, cbody, ctail in _iter_mp4_atoms(handle, abody, atail):
                if child != b"meta" or cbody + 4 > ctail:
                    continue
                for sub, sbody, stail in _iter_mp4_atoms(handle, cbody + 4, ctail):
                    if sub != b"ilst":
                        continue
                    for item, ibody, itail in _iter_mp4_atoms(handle, sbody, stail):
                        if item != b"covr":
                            continue
                        for data_key, dbody, dtail in _iter_mp4_atoms(handle, ibody, itail):
                            if data_key != b"data" or dbody + 8 >= dtail:
                                continue
                            img_len = dtail - (dbody + 8)
                            if not (8 <= img_len <= max_bytes):
                                continue
                            handle.seek(dbody + 8)
                            raw = handle.read(img_len)
                            mime = _image_type(raw)
                            if mime:
                                return raw, mime
    return None


def _extract_ogg_cover(handle, file_size: int, max_bytes: int) -> tuple[bytes, str] | None:
    packet = bytearray()
    headers = []
    limit = min(file_size, max_bytes * 2 + 256 * 1024)
    while handle.tell() < limit and len(headers) < 2:
        page = handle.read(27)
        if len(page) < 27 or page[:5] != b"OggS\0":
            return None
        segs = handle.read(page[26])
        if len(segs) != page[26]:
            return None
        for seg in segs:
            if len(headers) >= 2:
                break
            chunk = handle.read(seg)
            if len(chunk) != seg:
                return None
            packet.extend(chunk)
            if len(packet) > limit:
                return None
            if seg < 255:
                headers.append(bytes(packet))
                packet.clear()
    if len(headers) < 2:
        return None
    comment = headers[1]
    if comment.startswith(b"OpusTags"):
        pos = 8
    elif comment.startswith(b"\x03vorbis"):
        pos = 7
    else:
        return None
    if pos + 8 > len(comment):
        return None
    (vendor_len,) = struct.unpack_from("<I", comment, pos)
    pos += 4 + vendor_len
    if pos + 4 > len(comment):
        return None
    (count,) = struct.unpack_from("<I", comment, pos)
    pos += 4
    fallback = None
    for _ in range(min(count, 256)):
        if pos + 4 > len(comment):
            break
        (length,) = struct.unpack_from("<I", comment, pos)
        pos += 4
        if pos + length > len(comment):
            break
        entry = comment[pos:pos + length]
        pos += length
        if entry[:23].upper() == b"METADATA_BLOCK_PICTURE=":
            try:
                decoded = base64.b64decode(entry[23:], validate=False)
            except Exception:
                continue
            parsed = _parse_flac_picture(decoded, max_bytes)
            if parsed is not None:
                pic_type, raw, mime = parsed
                if pic_type == 3:
                    return raw, mime
                if fallback is None:
                    fallback = (raw, mime)
    return fallback


def extract_embedded_cover(path: str, ext: str, *, max_bytes: int = _DIRECT_IMAGE_MAX_BYTES) -> tuple[bytes, str] | None:
    """Fast pure-Python embedded cover extraction for common audio containers."""
    ext = (ext or os.path.splitext(path)[1]).lower().lstrip(".")
    if ext not in ("mp3", "flac", "m4a", "m4b", "ogg", "opus"):
        return None
    try:
        with open(path, "rb") as handle:
            info = os.fstat(handle.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_size < 32:
                return None
            if ext == "mp3":
                return _extract_mp3_cover(handle, info.st_size, max_bytes)
            if ext == "flac":
                return _extract_flac_cover(handle, info.st_size, max_bytes)
            if ext in ("m4a", "m4b"):
                return _extract_mp4_cover(handle, info.st_size, max_bytes)
            return _extract_ogg_cover(handle, info.st_size, max_bytes)
    except OSError:
        return None


def _frame_time(entry: dict) -> str:
    duration = entry.get("duration") or 0
    seek = max(5, duration * 0.1)
    if seek >= duration:
        fps = entry.get("fps") or 25
        seek = max(0, duration - 1 / (fps if fps > 0 else 25))
    return f"{seek:.6f}"


def _command(executable: str, path: str, source: str, entry: dict, width: int, output: str,
             *, image_format: str | None) -> list[str]:
    # Limit auto-detection to local-file demuxers. Playlists can open other files
    # even with a file-only protocol.
    formats = image_format or _FORMATS
    command = [executable, "-nostdin", "-hide_banner", "-v", "error", "-y", "-filter_threads", "1",
               "-protocol_whitelist", "file", "-format_whitelist", formats]
    ordinary = _ordinary_path(path)
    if len(ordinary.encode("utf-16-le", errors="surrogatepass")) < 260 * 2:
        path = ordinary
    if image_format:
        # The pipe demuxer reads the one file opened by the file protocol.
        command.extend(["-f", image_format])
    scale = f"scale=w='min(iw,{width})':h='min(ih,{width})':force_original_aspect_ratio=decrease"
    filters = ["-vf", scale]
    mapping = ["-map", "0:v:0"]
    if source == "cover":
        stream = entry.get("cover_stream")
        if stream is not None and stream >= 0:
            mapping = ["-map", f"0:{stream}"]
        else:
            # Old index entries only recorded has_cover. Connect a single
            # enabled video stream after discarding all regular video streams.
            command.extend(["-discard:V", "all"])
            filters = ["-filter_complex_threads", "1", "-filter_complex", scale + "[cover]"]
            mapping = ["-map", "[cover]"]
    if source == "frame":
        seek = "0.000000" if entry.get("_seek_zero") else _frame_time(entry)
        command.extend(["-noaccurate_seek", "-ss", seek])
        mapping = ["-map", "0:V:0"]
    return [*command, "-i", path, *mapping, "-frames:v", "1", "-an", "-sn", "-dn",
            "-map_metadata", "-1", *filters, "-c:v", "mjpeg", "-threads", "1", "-q:v", "3",
            "-f", "image2", "-update", "1", output]


def _no_art() -> ApiError:
    return ApiError(HTTPStatus.NOT_FOUND, "COMPUTER_ART_NOT_FOUND", "No picture was found.")


def _answer(data: bytes, content_type: str) -> tuple[bytes, str, str]:
    return data, content_type, '"' + hashlib.sha256(data).hexdigest() + '"'


def _stamp(path) -> tuple[int, int] | None:
    try:
        info = os.stat(path)
    except OSError:
        return None
    if not stat.S_ISREG(info.st_mode):
        return None
    return info.st_size, info.st_mtime_ns


def _pointer_key(entry, rel, large, *, include_art_ver: bool = False) -> str:
    # Stable across changes to the picture file, sibling tracks, and manual rescans,
    # so it can be found offline without reading the drive.
    art_ver = (entry.get("art_ver") or "") if include_art_ver else ""
    fields = ("offline", entry["folder"], "sidecar", rel, "large" if large else "small",
              art_ver, _FORMAT_VERSION)
    return hashlib.sha256(json.dumps(fields).encode("ascii")).hexdigest()


def _prefer_embedded_cover(entry, artwork: str) -> bool:
    if entry.get("kind") != "audio" or not entry.get("has_cover") or not artwork:
        return False
    art_stem = PurePosixPath(artwork).stem.casefold()
    media_stem = PurePosixPath(entry["rel"]).stem.casefold()
    if art_stem == media_stem:
        return False
    if (entry.get("ext") or "").lower() == "m4b" or "audiobook" in (entry.get("genre") or "").lower():
        return True
    return art_stem not in {"cover", "folder", "front", "album"} and not art_stem.startswith("albumart")


def _file_sources(entry):
    artwork = entry.get("art", {}).get("file")
    if artwork and _prefer_embedded_cover(entry, artwork):
        yield "cover", entry["rel"]
        yield "sidecar", artwork
        return
    if artwork:
        yield "sidecar", artwork
    if entry.get("has_cover"):
        yield "cover", entry["rel"]
    if entry["kind"] == "video":
        yield "frame", entry["rel"]


def _folder_sources(entries, parent):
    # Sorting by directory puts each folder's art and direct files before its children.
    # For audiobook folders (and incidental non-cover images next to tracks with embedded art),
    # let embedded covers win over loose folder pictures like maps while keeping them as fallback.
    pictures = {}
    files = []
    dir_files: dict[tuple[str, ...], list[dict]] = {}
    for entry in entries:
        duration = entry.get("duration")
        snippet = entry["kind"] == "audio" and duration is not None and 0 <= duration < 2
        if not snippet and not entry.get("error"):
            directory = tuple(entry["rel"].split("/")[:-1])
            files.append((directory, 1, entry["rel"], entry))
            dir_files.setdefault(directory, []).append(entry)
    for entry in entries:
        for rel in entry.get("folder_art", []):
            directory = tuple(rel.split("/")[:-1])
            if directory[:len(parent)] == parent and rel not in pictures:
                siblings = dir_files.get(directory, ())
                art_stem = PurePosixPath(rel).stem.casefold()
                exact_match = any(PurePosixPath(item["rel"]).stem.casefold() == art_stem for item in siblings)
                defer_picture = (
                    not exact_match
                    and any(_prefer_embedded_cover(item, rel) for item in siblings)
                )
                pictures[rel] = (directory, 2 if defer_picture else 0, rel, entry)
    for _, rank, rel, entry in sorted([*pictures.values(), *files], key=lambda candidate: candidate[:3]):
        is_file = rank == 1
        sources = _file_sources(entry) if is_file else (("sidecar", rel),)
        for source, path in sources:
            yield entry, source, path, not is_file


class ComputerArt:
    def __init__(self, cache: Path, *, ffmpeg, runner=_run_ffmpeg, clock=time.monotonic,
                 cache_enabled=lambda: True) -> None:
        self.cache = cache
        self._cache_enabled = cache_enabled
        self._ffmpeg = ffmpeg
        self._runner = runner
        self._clock = clock
        self._condition = threading.Condition()
        self._cancel = threading.Event()
        self._active: set[str] = set()
        self._waiting: deque[object] = deque()
        self._failures: OrderedDict[str, float] = OrderedDict()
        self._purge_gen = 0
        self._trim_thread: threading.Thread | None = None
        self._trim_pending = False

    def read(self, folders, identity: str, *, large: bool = False, folder_depth: int | None = None,
             client_gone=lambda: False) -> tuple[bytes, str, str]:
        self._check_request(client_gone)
        result = folders.library.entry_with_folder(identity)
        if result is None:
            raise _no_art()
        entry, folder = result
        if folder_depth is None:
            sources = ((entry, source, rel, False) for source, rel in _file_sources(entry))
        else:
            segments = entry["rel"].split("/")
            if not 0 <= folder_depth < len(segments):
                raise _no_art()
            parent = tuple(segments[:folder_depth])
            prefix = "/".join(parent) + "/" if parent else ""
            sources = _folder_sources(folders.library.entries_below(entry["folder"], prefix), parent)
        folder_scope = folder_depth is not None
        executable = None
        checked_ffmpeg = False
        sidecars = set()
        offline_sidecars = set()
        offline = None
        with self._condition:
            purge_gen = self._purge_gen

        def disconnected() -> bool:
            # Asked once, and only when a file is not there: a missing file on a connected
            # drive must not bring back an old picture.
            nonlocal offline
            if offline is None:
                offline = self._disconnected(folders, folder)
            return offline

        for entry, source, rel, folder_picture in sources:
            self._check_request(client_gone)
            if source == "sidecar":
                if rel in sidecars:
                    continue
                if not folder_picture and folders.allowed_path(folder, entry["rel"]) is None:
                    if disconnected():
                        offline_key = (rel, entry.get("art_ver") or "")
                        if offline_key not in offline_sidecars:
                            offline_sidecars.add(offline_key)
                            found = self._offline(entry, source, rel, large, folder_scope)
                            if found is not None:
                                return _answer(*found)
                    continue
            path = folders.allowed_path(folder, rel)
            if path is None:
                if disconnected():
                    if source == "sidecar":
                        offline_key = (rel, entry.get("art_ver") or "")
                        if offline_key in offline_sidecars:
                            continue
                        offline_sidecars.add(offline_key)
                    found = self._offline(entry, source, rel, large, folder_scope)
                    if found is not None:
                        return _answer(*found)
                elif source == "sidecar":
                    sidecars.add(rel)
                continue
            if source == "sidecar":
                sidecars.add(rel)
            stamp = _stamp(path)
            key = None
            if stamp is not None:
                key = self._fingerprint(entry, source, rel, path, large, folder_scope, stamp=stamp)[0]
                found = self._cached_any(key)
                if found is not None:
                    if source == "sidecar":
                        self._point(entry, rel, large, key + _CACHE_SUFFIX[found[1]], stamp, purge_gen)
                    return _answer(*found)
            direct_limit = _MAX_IMAGE_BYTES if large else _DIRECT_IMAGE_MAX_BYTES
            if source == "cover":
                extracted = extract_embedded_cover(path, entry.get("ext") or "", max_bytes=direct_limit)
                if extracted is not None:
                    data, content_type = extracted
                    if key is not None and _stamp(path) == stamp:
                        self._store(key + _CACHE_SUFFIX[content_type], data, purge_gen)
                    return _answer(data, content_type)
            elif source == "sidecar" and self._runner is _run_ffmpeg:
                try:
                    data = _image_bytes(path, limit=direct_limit)
                except OSError:
                    data = b""
                # Let FFmpeg shrink large PNGs for grid tiles.
                png_limit = direct_limit if large else _DIRECT_PNG_MAX_BYTES
                content_type = _direct_image_type(data, limit=direct_limit, png_limit=png_limit)
                if content_type:
                    if key is not None and _stamp(path) == stamp:
                        name = key + _CACHE_SUFFIX[content_type]
                        if self._store(name, data, purge_gen):
                            self._point(entry, rel, large, name, stamp, purge_gen)
                    return _answer(data, content_type)
            if not checked_ffmpeg:
                executable = self._ffmpeg()
                checked_ffmpeg = True
            if executable:
                data = self._thumbnail(folders, entry, executable, source, rel, path, large, client_gone,
                                       folder_picture=folder_picture, folder_scope=folder_scope)
                content_type = "image/jpeg" if data else None
                if data and source == "sidecar":
                    # Point the offline alias at the thumbnail the render kept, if it kept one.
                    stamp = _stamp(path)
                    if stamp is not None:
                        key = self._fingerprint(entry, source, rel, path, large, folder_scope, stamp=stamp)[0]
                        self._point(entry, rel, large, key + ".jpg", stamp, purge_gen)
            elif source == "sidecar":
                try:
                    data = _image_bytes(path)
                except OSError:
                    continue
                content_type = _direct_image_type(data, limit=_MAX_IMAGE_BYTES, png_limit=_MAX_IMAGE_BYTES)
                if content_type and key is not None and _stamp(path) == stamp:
                    name = key + _CACHE_SUFFIX[content_type]
                    if self._store(name, data, purge_gen):
                        self._point(entry, rel, large, name, stamp, purge_gen)
            else:
                continue
            if content_type:
                return data, content_type, '"' + hashlib.sha256(data).hexdigest() + '"'
        raise _no_art()

    def purge(self, *, remove_files: bool = False) -> int:
        """Clear cached failures, invalidate in-flight renders, and optionally remove cached pictures."""
        with self._condition:
            self._purge_gen += 1
            self._failures.clear()
        removed = 0
        if remove_files:
            try:
                with os.scandir(self.cache) as entries:
                    for entry in entries:
                        if not _CACHE_FILE.fullmatch(entry.name):
                            continue
                        try:
                            if entry.is_file(follow_symlinks=False):
                                os.unlink(entry.path)
                                removed += 1
                        except OSError:
                            pass
            except OSError:
                pass
        return removed

    def _thumbnail(self, folders, entry, executable, source, rel, path, large, client_gone,
                   *, folder_picture=False, folder_scope=False) -> bytes | None:
        for _attempt in range(2):
            with self._condition:
                purge_gen = self._purge_gen
            fingerprint = self._fingerprint(entry, source, rel, path, large, folder_scope)
            if fingerprint is None:
                return None
            key, cover_stream = fingerprint
            target = self.cache / (key + ".jpg")
            data = self._cached(target)
            if data is not None:
                return data
            if self._failed(key):
                return None
            source_changed = False
            with self._slot(key, client_gone):
                data = self._cached(target)
                if data is not None or self._failed(key):
                    return data
                # Files or folders can change while the request waits for a worker.
                folder = folders.saved_folder(entry["folder"])
                media = folders.allowed_path(folder, entry["rel"]) if not folder_picture else None
                checked = folders.allowed_path(folder, rel) if source == "sidecar" and (folder_picture or media) else media
                if checked != path or self._fingerprint(entry, source, rel, path, large, folder_scope) != fingerprint:
                    source_changed = True
                else:
                    render_entry = {**entry, "cover_stream": cover_stream} if source == "cover" else entry
                    data = self._render(
                        executable, render_entry, source, path, large, target, client_gone,
                        verify=lambda: self._fingerprint(entry, source, rel, path, large, folder_scope) == fingerprint,
                        can_cache=lambda: self._purge_gen == purge_gen,
                    )
                    if data is not None:
                        return data
                    if self._fingerprint(entry, source, rel, path, large, folder_scope) != fingerprint:
                        source_changed = True
                    else:
                        with self._condition:
                            if self._purge_gen == purge_gen:
                                self._failures[key] = self._clock() + FAILURE_TTL
                        return None
            if not source_changed:
                return None
        return None

    @staticmethod
    def _disconnected(folders, folder) -> bool:
        connected_root = getattr(folders, "connected_root", None)
        if folder is None or connected_root is None:
            return False
        try:
            return connected_root(folder) is None
        except (OSError, ValueError):
            return False

    def _offline(self, entry, source, rel, large, folder_scope) -> tuple[bytes, str] | None:
        """A picture kept from an earlier visit, for a drive that is not connected now. Never reads the drive."""
        if source == "sidecar":
            sizes = (True, False) if large else (False,)
            art_ver_modes = (False, True) if entry.get("art_ver") else (False,)
            for cand_large in sizes:
                for include_art_ver in art_ver_modes:
                    pointer = self._pointer(entry, rel, cand_large, include_art_ver=include_art_ver)
                    if pointer is not None:
                        found = self._cached_name(pointer[2])
                        if found is not None:
                            return found
            return None
        # The index already holds the size and time the cache key was made from.
        stamp = (entry.get("size"), entry.get("mtime"))
        if not all(type(value) is int for value in stamp):
            return None
        candidates = [(large, folder_scope)]
        if folder_scope:
            candidates.append((large, False))
        if large:
            if folder_scope:
                candidates.append((False, True))
            candidates.append((False, False))
        for cand_large, cand_folder_scope in candidates:
            key = self._fingerprint(entry, source, rel, None, cand_large, cand_folder_scope, stamp=stamp)[0]
            found = self._cached_any(key)
            if found is not None:
                return found
        if entry.get("art_ver"):
            bare = {**entry, "art_ver": ""}
            for cand_large, cand_folder_scope in candidates:
                key = self._fingerprint(bare, source, rel, None, cand_large, cand_folder_scope, stamp=stamp)[0]
                found = self._cached_any(key)
                if found is not None:
                    return found
        return None

    def _cached_name(self, name: str) -> tuple[bytes, str] | None:
        if not _CACHE_PICTURE.fullmatch(name):
            return None
        target = self.cache / name
        data = self._cached(target)
        return None if data is None else (data, _CACHE_TYPES[target.suffix])

    def _cached_any(self, key: str) -> tuple[bytes, str] | None:
        for suffix in _CACHE_TYPES:
            found = self._cached_name(key + suffix)
            if found is not None:
                return found
        return None

    def _pointer(self, entry, rel, large, *, include_art_ver: bool = False) -> tuple[int, int, str] | None:
        try:
            with open(self.cache / (_pointer_key(entry, rel, large, include_art_ver=include_art_ver) + ".json"), "rb") as handle:
                raw = handle.read(_POINTER_MAX_BYTES + 1)
            if len(raw) > _POINTER_MAX_BYTES:
                return None
            data = json.loads(raw.decode("ascii"))
        except (OSError, ValueError):
            return None
        if not isinstance(data, dict) or data.get("version") != _POINTER_VERSION:
            return None
        size, mtime, name = data.get("size"), data.get("mtime_ns"), data.get("file")
        if type(size) is not int or type(mtime) is not int or not isinstance(name, str) or not _CACHE_PICTURE.fullmatch(name):
            return None
        return size, mtime, name

    def _point(self, entry, rel, large, name: str, stamp: tuple[int, int], purge_gen: int) -> None:
        """Remember which cached picture a sidecar file gave, under a key that does not need the drive."""
        if not os.path.isfile(self.cache / name) or self._pointer(entry, rel, large) == (*stamp, name):
            return
        body = {"version": _POINTER_VERSION, "size": stamp[0], "mtime_ns": stamp[1], "file": name}
        self._store(_pointer_key(entry, rel, large) + ".json", json.dumps(body).encode("ascii"), purge_gen)

    def _store(self, name: str, data: bytes, purge_gen: int) -> bool:
        """Write one cache file atomically; nothing is written while the user has caches turned off."""
        if not self._cache_enabled():
            return False
        with self._condition:
            if self._purge_gen != purge_gen or self._cancel.is_set():
                return False
        temporary = None
        try:
            self.cache.mkdir(parents=True, exist_ok=True)
            fd, temporary = tempfile.mkstemp(prefix="thumb-", suffix=".tmp", dir=self.cache)
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
            os.replace(temporary, self.cache / name)
            temporary = None
        except OSError:
            return False
        finally:
            if temporary is not None:
                try:
                    os.unlink(temporary)
                except OSError:
                    pass
        self._schedule_trim()
        return True

    @staticmethod
    def _fingerprint(entry, source, rel, path, large, folder_scope: bool = False, *,
                     stamp: tuple[int, int] | None = None) -> tuple[str, int | None] | None:
        if stamp is None:
            stamp = _stamp(path)
            if stamp is None:
                return None
        size, mtime_ns = stamp
        cover_stream = None
        # A file can be replaced before the scanner has read its new streams.
        if source == "cover" and (entry.get("size"), entry.get("mtime")) == (size, mtime_ns):
            cover_stream = entry.get("cover_stream")
        frame_time = _frame_time(entry) if source == "frame" else None
        identity = entry["folder"] if source == "sidecar" else entry["id"]
        art_ver = entry.get("art_ver") or ""
        # File thumbnails keep version 3 so upgrades reuse the disk cache. Folder covers rendered
        # from a track use their own version; sidecar pictures stay shared with the file cache.
        version = _FOLDER_FORMAT_VERSION if folder_scope and source != "sidecar" else _FORMAT_VERSION
        fields = (identity, source, rel, size, mtime_ns, cover_stream, frame_time,
                  "large" if large else "small", art_ver, version)
        key = hashlib.sha256(json.dumps(fields).encode("ascii")).hexdigest()
        return key, cover_stream

    def _cached(self, target: Path) -> bytes | None:
        try:
            with open(target, "rb") as handle:
                info = os.fstat(handle.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size > _MAX_IMAGE_BYTES:
                    return None
                data = handle.read(info.st_size + 1)
        except OSError:
            return None
        if len(data) > _MAX_IMAGE_BYTES or _image_type(data) != _CACHE_TYPES.get(target.suffix, "image/jpeg"):
            return None
        if time.time() - info.st_mtime >= 3600:
            try:
                os.utime(target, None)
            except OSError:
                pass
        self._schedule_trim()
        return data

    def _failed(self, key: str) -> bool:
        with self._condition:
            now = self._clock()
            while self._failures and next(iter(self._failures.values())) <= now:
                self._failures.popitem(last=False)
            return key in self._failures

    def _check_request(self, client_gone) -> None:
        if client_gone():
            raise ConnectionAbortedError()
        if self._cancel.is_set():
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_STOPPED",
                           "Pictures are unavailable during shutdown.", retryable=True)

    @contextmanager
    def _slot(self, key: str, client_gone):
        ticket = object()
        with self._condition:
            self._check_request(client_gone)
            if len(self._waiting) >= MAX_WAITING:
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_BUSY", "Pictures are busy.", retryable=True)
            self._waiting.append(ticket)
            try:
                while True:
                    self._check_request(client_gone)
                    if self._waiting[0] is ticket and len(self._active) < MAX_RUNNING and key not in self._active:
                        self._active.add(key)
                        break
                    self._condition.wait(_POLL_INTERVAL)
            finally:
                self._waiting.remove(ticket)
                self._condition.notify_all()
        try:
            yield
        finally:
            with self._condition:
                self._active.remove(key)
                self._condition.notify_all()

    def _render(self, executable, entry, source, path, large, target, client_gone, *,
                verify=None, can_cache=None) -> bytes | None:
        temporary = None
        try:
            image_format = None
            if source == "sidecar":
                with open(path, "rb") as handle:
                    image_format = _IMAGE_FORMATS.get(_image_type(handle.read(12)))
                if image_format is None:
                    return None
            try:
                if not self._cache_enabled():
                    raise PermissionError("Caches are turned off.")
                self.cache.mkdir(parents=True, exist_ok=True)
                fd, temporary = tempfile.mkstemp(prefix="thumb-", suffix=".jpg", dir=self.cache)
                cacheable = True
            except OSError:
                fd, temporary = tempfile.mkstemp(prefix="thumb-", suffix=".jpg")
                cacheable = False
            os.close(fd)
            command = _command(executable, path, source, entry, 1200 if large else 480, temporary,
                               image_format=image_format)
            self._check_request(client_gone)
            ok = self._runner(command, timeout=ART_TIMEOUT, cancelled=lambda: self._cancel.is_set() or client_gone())
            self._check_request(client_gone)
            if ok is FfmpegResult.TIMEOUT:
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_TIMEOUT",
                               "The picture timed out.", retryable=True)
            data = _image_bytes(temporary) if ok else b""
            if (source == "frame" and not (data and len(data) <= _MAX_IMAGE_BYTES and _image_type(data) == "image/jpeg")
                    and _frame_time(entry) != "0.000000"):
                # Seeking past the last keyframe in an MKV/MP4 can emit zero frames; fall back once to frame 0.
                zero_cmd = _command(executable, path, source, {**entry, "_seek_zero": True},
                                    1200 if large else 480, temporary, image_format=image_format)
                self._check_request(client_gone)
                ok_zero = self._runner(zero_cmd, timeout=ART_TIMEOUT,
                                       cancelled=lambda: self._cancel.is_set() or client_gone())
                self._check_request(client_gone)
                if ok_zero is FfmpegResult.TIMEOUT:
                    raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_TIMEOUT",
                                   "The picture timed out.", retryable=True)
                data = _image_bytes(temporary) if ok_zero else b""
            if data and len(data) <= _MAX_IMAGE_BYTES and _image_type(data) == "image/jpeg":
                still_valid = True if verify is None else bool(verify())
                if not still_valid:
                    return None
                allow_cache = cacheable and (True if can_cache is None else bool(can_cache()))
                if allow_cache:
                    try:
                        os.replace(temporary, target)
                    except OSError:
                        pass
                    else:
                        self._schedule_trim()
                return data
        except ConnectionAbortedError:
            raise
        except (OSError, subprocess.SubprocessError):
            self._check_request(client_gone)
        finally:
            if temporary is not None:
                try:
                    os.unlink(temporary)
                except OSError:
                    pass
        return None

    def _schedule_trim(self) -> None:
        with self._condition:
            if self._cancel.is_set():
                return
            self._trim_pending = True
            if self._trim_thread is None:
                self._trim_thread = threading.Thread(target=self._trim_loop, name="computer-art-cache", daemon=True)
                self._trim_thread.start()
            self._condition.notify_all()

    def _trim_loop(self) -> None:
        next_check = self._clock()
        while not self._cancel.is_set():
            with self._condition:
                while not self._cancel.is_set():
                    delay = next_check - self._clock()
                    if self._trim_pending and delay <= 0:
                        self._trim_pending = False
                        next_check = self._clock() + TRIM_INTERVAL
                        break
                    self._condition.wait(max(0, delay) if self._trim_pending else None)
            if not self._cancel.is_set():
                self._trim_cache()

    def _trim_cache(self) -> None:
        files = []
        try:
            with os.scandir(self.cache) as entries:
                for entry in entries:
                    if self._cancel.is_set():
                        return
                    if not _CACHE_FILE.fullmatch(entry.name):
                        continue
                    try:
                        info = entry.stat(follow_symlinks=False)
                    except OSError:
                        continue
                    if stat.S_ISREG(info.st_mode):
                        files.append((info.st_mtime_ns, entry.path, info.st_size))
        except OSError:
            return
        total = sum(size for _, _, size in files)
        if total <= CACHE_LIMIT:
            return
        for _, path, size in sorted(files):
            if total < CACHE_TARGET or self._cancel.is_set():
                return
            try:
                os.unlink(path)
            except OSError:
                continue
            total -= size

    def shutdown(self, timeout: float = 12.0) -> bool:
        deadline = time.monotonic() + max(0, timeout)
        with self._condition:
            self._cancel.set()
            self._condition.notify_all()
            drained = self._condition.wait_for(lambda: not self._active and not self._waiting,
                                               timeout=max(0, deadline - time.monotonic()))
            worker = self._trim_thread
        if worker is not None:
            worker.join(max(0, deadline - time.monotonic()))
        return drained and (worker is None or not worker.is_alive())
