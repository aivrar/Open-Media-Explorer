#!/usr/bin/env python3
"""Open Media Explorer local HTTP server.

The Windows-native build keeps the browser UI and the CORS-bypass proxy from
the Linux version, but drops the bundled WSL distro, setup scripts, bridge, and
rootfs. This server is imported by worldmedia_native.py for the desktop build
and can also run directly for development.
"""
from __future__ import annotations

import gzip
import http.server
import json
import math
import os
import re
import socket
import socketserver
import struct
import sys
import threading
import time
import urllib.parse
import zlib
from collections import deque
from http import HTTPStatus
from pathlib import Path
from typing import Callable

from worldmedia_backup import BackupError, create_backup
from worldmedia_browser import NativeBrowserHost
from worldmedia_browser_store import (
    BrowserBookmarkStore,
    extract_page_artwork_candidates,
    normalize_web_url,
    origin_artwork_fallbacks,
    youtube_thumbnail_url,
)
from worldmedia_cache_policy import cache_stats, load_cache_policy, prune_caches, save_cache_policy
from worldmedia_proxy_cache import MAX_PROXY_CACHE_RAW_BYTES, ProxyCatalogCache, WebPreviewCache, is_cacheable_proxy_url
from worldmedia_catalog import AssetRegistry, CatalogService, FIXED_METADATA_HOSTS
from worldmedia_computer import COMPUTER_FOLDERS_FILENAME, ComputerFolders, FolderMismatch
from worldmedia_computer_art import ART_ROUTE as COMPUTER_ART_ROUTE, ComputerArt, find_art_ffmpeg
from worldmedia_computer_waveform import WAVEFORM_ROUTE as COMPUTER_WAVEFORM_ROUTE, ComputerWaveform
from worldmedia_computer_convert import ComputerConvert
from worldmedia_computer_video import HLS_ROUTE, ComputerVideo
from worldmedia_computer_media import MEDIA_CHUNK_SIZE, MEDIA_ROUTE as COMPUTER_MEDIA_ROUTE, ComputerMedia, media_range
from worldmedia_computer_subtitles import SUBTITLE_ROUTE, serve_subtitle
from worldmedia_downloads import DownloadError, DownloadService
from worldmedia_ffmpeg import FfmpegError, FfmpegService
from worldmedia_jobs import (
    DuplicateJobError,
    JobError,
    JobLimitError,
    JobNotFoundError,
    JobRegistry,
    JobStateError,
)
from worldmedia_icy import (
    ADTS_CONTENT_TYPES,
    AdtsAligner,
    ICY_REQUEST_HEADER,
    IcyStripper,
    RefusedIcyHosts,
    clean_stream_title,
    parse_metaint,
    parse_stream_title,
)
from worldmedia_media import (
    MEDIA_RELAY_SUFFIX_PATTERN,
    MAX_MANIFEST_BYTES,
    RELAY_CHUNK_SIZE,
    MediaError,
    MediaProtocolError,
    MediaRegistration,
    MediaRegistry,
    SafeConnector,
    Upstream,
    rewrite_dash_manifest,
    rewrite_hls_manifest,
)
from worldmedia_recording import RecordingError, RecordingService, normalize_recording_eq
from worldmedia_stream_probe import ProbeBusy, client_went_away, probe_pair
from worldmedia_stream_title import peek_stream_title
from worldmedia_processor import PROCESSOR_USE
from worldmedia_playlists import PlaylistStore, validate_stream_addresses
from worldmedia_playlist_export import EXPORT_BODY_LIMIT as PLAYLIST_EXPORT_BODY_LIMIT, export_library_playlist
from worldmedia_station_images import MAX_SAVE_BODY_BYTES as STATION_IMAGE_SAVE_BODY_LIMIT
from worldmedia_station_images import StationImages, decode_picture_data
from worldmedia_songlog import (
    MAX_BODY_BYTES as SONG_LOG_BODY_LIMIT,
    SongLogError,
    export_song_log,
    load_song_log,
    save_song_log,
)
from worldmedia_starred import (
    MAX_BODY_BYTES as STARRED_SONGS_BODY_LIMIT,
    StarredSongsError,
    export_starred_songs,
    load_starred_songs,
    save_starred_songs,
)
from worldmedia_runtime import (
    DEFAULT_SERVER_PORT,
    PROFILE_SEQUENCE_HEADER,
    PROFILE_WRITER_HEADER,
    get_runtime_paths,
    load_profile_transfer_report,
    parse_profile_write_order,
    runtime_status,
    save_profile_transfer,
    save_server_port,
)
from worldmedia_security import (
    ApiError,
    error_envelope,
    new_request_id,
    new_session_token,
    redact_text,
    success_envelope,
    validate_authenticated_get,
    validate_control_host,
    validate_control_origin,
    validate_mutation,
    validate_token,
)
from worldmedia_updates import UpdateCheckError, check_latest_release


APP_NAME = "World Media"
APP_VERSION = "0.1.23"
BASE_DIR = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("WORLDMEDIA_FRONTEND", BASE_DIR / "frontend")).resolve()
PORT = int(os.environ.get("WORLDMEDIA_PORT") or os.environ.get("WORLDMEDIA_WINDOWS_PORT") or DEFAULT_SERVER_PORT)
USER_AGENT = "WorldMediaWindows/0.1.23 (https://github.com/aivrar/Open-Media-Explorer)"
MAX_SIZE = 50 * 1024 * 1024

ALLOWED_HOSTS = frozenset(
    {
        "all.api.radio-browser.info",
        "iptv-org.github.io",
        "archive.org",
        "www.archive.org",
        "images-api.nasa.gov",
        "images-assets.nasa.gov",
        "commons.wikimedia.org",
        "upload.wikimedia.org",
        "en.wikipedia.org",
        "librivox.org",
        "www.librivox.org",
    }
    | (FIXED_METADATA_HOSTS - {"directory.owncast.online", "owncast.directory"})
)

ALLOWED_SUFFIXES: tuple[str, ...] = (
    ".api.radio-browser.info",
    ".archive.org",
)

_rate_lock = threading.Lock()
_rate_log: dict[str, deque[float]] = {}
RATE_WINDOW_SEC = 1.0
RATE_MAX_PER_WINDOW = 240

SESSION_TOKEN = new_session_token()
JOB_REGISTRY = JobRegistry()
MEDIA_REGISTRY = MediaRegistry()
RUNTIME_PATHS = get_runtime_paths()
PLAYLIST_STORE = PlaylistStore(RUNTIME_PATHS.state_root / "state" / "playlists.json")
CATALOG_SERVICE = CatalogService(RUNTIME_PATHS.state_root / "cache")
ASSET_REGISTRY = AssetRegistry(RUNTIME_PATHS.state_root / "cache")
FFMPEG_SERVICE = FfmpegService(RUNTIME_PATHS)
COMPUTER_FOLDERS = ComputerFolders(
    RUNTIME_PATHS.state_root / "state" / COMPUTER_FOLDERS_FILENAME,
    ffprobe=lambda refresh: FFMPEG_SERVICE.status(refresh=refresh).ffprobe_path,
)
COMPUTER_ART = ComputerArt(RUNTIME_PATHS.state_root / "cache" / "computer-art",
                           ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths))
COMPUTER_WAVEFORM = ComputerWaveform(ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths))
COMPUTER_MEDIA = ComputerMedia(
    ComputerConvert(RUNTIME_PATHS.state_root / "cache" / "computer-convert",
                    ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths)),
    video=ComputerVideo(RUNTIME_PATHS.state_root / "cache" / "computer-video",
                        ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths)),
)
_COMPUTER_MEDIA_LOG_PATH = re.compile(r"(/api/v1/computer/(?:media|hls)/)[^\s]*", re.IGNORECASE)
DOWNLOAD_SERVICE = DownloadService(MEDIA_REGISTRY, JOB_REGISTRY, RUNTIME_PATHS)
RECORDING_SERVICE = RecordingService(MEDIA_REGISTRY, JOB_REGISTRY, FFMPEG_SERVICE, RUNTIME_PATHS)
RELAY_SLOTS = threading.BoundedSemaphore(16)
ASSET_SLOTS = threading.BoundedSemaphore(16)
# The user's own station pictures (worldmedia_station_images.py).
STATION_IMAGES = StationImages(RUNTIME_PATHS.state_root)
STATION_IMAGE_SLOTS = threading.BoundedSemaphore(8)
# Hosts whose servers broke when asked for icy metadata; asked again after a while.
ICY_REFUSED_HOSTS = RefusedIcyHosts()
# Isolated Browser tab bookmarks and native WebView2 / WASAPI loopback host.
BROWSER_BOOKMARKS = BrowserBookmarkStore(RUNTIME_PATHS.state_root / "state" / "browser-bookmarks.json")
PROXY_CATALOG_CACHE = ProxyCatalogCache(RUNTIME_PATHS.state_root / "cache")
WEB_PREVIEW_CACHE = WebPreviewCache(RUNTIME_PATHS.state_root / "cache")
_WEB_PREVIEW_MAX_BYTES = 128 * 1024


def _fetch_web_page_artwork_candidates(url: str, *, cancel: threading.Event | None = None) -> list[str]:
    """Safely fetch up to 128 KiB of a public web page's HTML head and return ranked artwork candidates."""
    upstream = None
    final_url = url
    try:
        upstream = CATALOG_SERVICE.connector.open(
            url,
            method="GET",
            headers={
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                ),
            },
            cancel=cancel,
            accept_gzip=True,
        )
        final_url = upstream.url or url
        response = upstream.response
        status = int(response.status)
        if status < 200 or status >= 300:
            return origin_artwork_fallbacks(final_url)
        content_type = (response.getheader("Content-Type", "") or "").split(";", 1)[0].strip().lower()
        if content_type and content_type not in {"text/html", "application/xhtml+xml"}:
            return origin_artwork_fallbacks(final_url)
        encoding = (response.getheader("Content-Encoding", "identity") or "identity").strip().lower()
        if encoding not in {"identity", "gzip", "deflate"}:
            return origin_artwork_fallbacks(final_url)
        raw = response.read(_WEB_PREVIEW_MAX_BYTES)
        if encoding == "gzip":
            try:
                decompressor = zlib.decompressobj(16 + zlib.MAX_WBITS)
                data = decompressor.decompress(raw, _WEB_PREVIEW_MAX_BYTES)
            except zlib.error:
                return origin_artwork_fallbacks(final_url)
        elif encoding == "deflate":
            try:
                decompressor = zlib.decompressobj(zlib.MAX_WBITS)
                data = decompressor.decompress(raw, _WEB_PREVIEW_MAX_BYTES)
            except zlib.error:
                try:
                    decompressor = zlib.decompressobj(-zlib.MAX_WBITS)
                    data = decompressor.decompress(raw, _WEB_PREVIEW_MAX_BYTES)
                except zlib.error:
                    return origin_artwork_fallbacks(final_url)
        else:
            data = raw
        return extract_page_artwork_candidates(data, final_url, include_origin_fallbacks=True)
    except Exception:
        return origin_artwork_fallbacks(final_url)
    finally:
        if upstream is not None:
            try:
                upstream.close()
            except Exception:
                pass


def _fetch_web_page_artwork(url: str) -> str:
    """Return the top candidate feature image or icon URL for a public web page."""
    candidates = _fetch_web_page_artwork_candidates(url)
    return candidates[0] if candidates else ""
BROWSER_HOST = NativeBrowserHost(RUNTIME_PATHS.state_root / "webview2_browser_data")

CATALOG_BODY_LIMITS = {
    "/api/v1/browser/action": 16 * 1024,
    "/api/v1/browser/bookmarks/save": 16 * 1024,
    "/api/v1/browser/bookmarks/remove": 2 * 1024,
    "/api/v1/browser/bookmarks/restore-defaults": 1024,
    "/api/v1/browser/preview-artwork": 4 * 1024,
    "/api/v1/cache/policy": 2 * 1024,
    "/api/v1/cache/purge": 1024,
    "/api/v1/streams/probe": 8 * 1024,
    "/api/v1/playlists/import": 48 * 1024 * 1024 + 8 * 1024,
    "/api/v1/playlists/export": PLAYLIST_EXPORT_BODY_LIMIT,
    "/api/v1/playlists/validate-stream-addresses": 128 * 1024,
    "/api/v1/catalog/feed/resolve": 12 * 1024,
    "/api/v1/catalog/peertube/resolve": 16 * 1024,
    "/api/v1/catalog/cache/clear": 1024,
    "/api/v1/assets/register": 24 * 1024,
    "/api/v1/runtime/server-port": 1024,
    "/api/v1/backup/create": 1024,
    "/api/v1/computer/folders/add": 16 * 1024,
    "/api/v1/computer/folders/remove": 1024,
    "/api/v1/computer/scan": 1024,
    "/api/v1/computer/stars": 4 * 1024 * 1024,
    "/api/v1/computer/play": 1024,
    "/api/v1/computer/loudness": 1024,
    "/api/v1/song-log": SONG_LOG_BODY_LIMIT,
    "/api/v1/song-log/export": SONG_LOG_BODY_LIMIT,
    "/api/v1/starred-songs": STARRED_SONGS_BODY_LIMIT,
    "/api/v1/starred-songs/export": STARRED_SONGS_BODY_LIMIT,
    # Preferences are JSON strings inside JSON: escaping expands the payload.
    "/api/v1/profile/preferences": 12 * 1024 * 1024 + 8 * 1024,
    # A station picture (2 MB at most) as base64, with the station's name.
    "/api/v1/station-images/save": STATION_IMAGE_SAVE_BODY_LIMIT,
    # The picture's id and up to 20 file names it is made of.
    "/api/v1/station-images/remove": 32 * 1024,
}


def is_allowed_host(host: str) -> bool:
    host = host.lower().rstrip(".")
    if host in ALLOWED_HOSTS:
        return True
    return any(host.endswith(suffix) for suffix in ALLOWED_SUFFIXES)


PROXY_CONNECTOR = SafeConnector(
    target_policy=lambda target: target.scheme == "https" and is_allowed_host(target.host),
)


# Client errors a server may answer because of the Icy-MetaData header itself.
# Anything else (401/403/404/410, 5xx) is the same without the header, so it
# is never retried: that would only double the wait on a dead station.
ICY_REJECTION_STATUSES = frozenset({400, 406, 412, 415, 431})


def wants_icy_metadata(
    registration: MediaRegistration, method: str, *, dash: bool, range_value: str = "",
) -> bool:
    """Ask a station for in-band song titles only for plain live audio playback.

    Never for HEAD, DASH templates, HLS/DASH/video registrations, the children
    a manifest lists (never their own root), on-demand items, a capture job's
    root (FFmpeg recording), or a host that broke when asked recently.
    Downloads open their own upstream connections and never come here.
    Only a request from the start asks: no Range, or exactly "bytes=0-" (what
    a media element sends first); a seek or resumed read never asks.
    """
    return (
        method == "GET"
        and not dash
        and range_value in {"", "bytes=0-"}
        and registration.media_type == "audio"
        and registration.delivery != "on-demand"
        and registration.token == registration.root_token
        and not registration.capture
        and ICY_REFUSED_HOSTS.should_ask(registration.url)
    )


def _strippable_metaint(response) -> tuple[bool, int | None]:
    """(blocks may be present, interval to strip or None).

    Strip only a reply that looks like an endless stream: a plain 200 with a
    valid icy-metaint, no content encoding, and no Content-Length or
    Content-Range (a finite file keeps its length and seeking). A reply with
    no icy-metaint, or that is not a 2xx, has no blocks.
    """
    raw_metaint = response.getheader("icy-metaint")
    if raw_metaint is None or not 200 <= response.status < 300:
        return False, None
    metaint = parse_metaint(raw_metaint)
    encoding = (response.getheader("Content-Encoding") or "identity").strip().lower()
    if (
        response.status == HTTPStatus.OK
        and metaint is not None
        and encoding == "identity"
        and response.getheader("Content-Length") is None
        and response.getheader("Content-Range") is None
    ):
        return True, metaint
    return True, None


def open_relay_upstream(
    registration: MediaRegistration,
    method: str,
    headers: dict[str, str],
    *,
    ask_icy: bool,
) -> tuple[Upstream, int | None]:
    """Open the relay's upstream (see _open_relay_upstream). A registration
    that requires https (a stream verified by "Pick the best stream: Auto")
    fails when a redirect took it to plain http."""
    upstream, metaint = _open_relay_upstream(registration, method, headers, ask_icy=ask_icy)
    if registration.require_https and not str(upstream.url).lower().startswith("https:"):
        upstream.close()
        raise MediaError(HTTPStatus.BAD_GATEWAY, "MEDIA_HTTPS_REQUIRED", "The stream left https.", False)
    return upstream, metaint


def _open_relay_upstream(
    registration: MediaRegistration,
    method: str,
    headers: dict[str, str],
    *,
    ask_icy: bool,
) -> tuple[Upstream, int | None]:
    """Open the relay's upstream; the int is the icy-metaint to strip, if any.

    Without ask_icy this is exactly the request the relay always made. With
    it, the station is asked for metadata, and its reply is used as is unless:
    - it carries blocks this relay will not strip (see _strippable_metaint);
    - the server answered with something that is neither HTTP nor an old
      Shoutcast "ICY 200 OK", or reset or closed the connection after the
      request was sent and before any reply (MediaProtocolError);
    - it answered one of ICY_REJECTION_STATUSES.
    Then the request is repeated once, exactly as before, and that host is not
    asked again for a while, but only if that repeat succeeded (so a dead
    station never lands on the list). Timeouts, DNS and connect failures and
    every other status are never repeated.
    """
    connector = MEDIA_REGISTRY.connector
    if not ask_icy:
        return connector.open(registration.url, method=method, headers=headers), None
    try:
        upstream = connector.open(
            registration.url, method=method, headers={**headers, ICY_REQUEST_HEADER: "1"},
        )
    except MediaProtocolError:
        return _open_without_icy(registration, method, headers), None
    if upstream.response.status in ICY_REJECTION_STATUSES:
        upstream.close()
        return _open_without_icy(registration, method, headers), None
    has_blocks, metaint = _strippable_metaint(upstream.response)
    if not has_blocks or metaint is not None:
        return upstream, metaint
    upstream.close()
    return _open_without_icy(registration, method, headers), None


def _open_without_icy(registration: MediaRegistration, method: str, headers: dict[str, str]) -> Upstream:
    """The one repeat without the header; remembers the host only if it worked."""
    upstream = MEDIA_REGISTRY.connector.open(registration.url, method=method, headers=headers)
    if upstream.response.status < 400:
        ICY_REFUSED_HOSTS.refuse(registration.url)
    return upstream


_STREAM_AUDIO_TYPE = re.compile(r"audio/[a-z0-9.+-]{1,40}|application/ogg")
_STREAM_BITRATE = re.compile(r"[0-9]{1,6}")


def stream_facts(response) -> tuple[str, int]:
    """What a station's reply says its stream is: the audio content type
    (lower case, no parameters) and the icy-br bitrate in kbps; "" and 0 for
    anything missing or odd. Only read, never forwarded."""
    raw_type = str(response.getheader("Content-Type") or "").split(";", 1)[0].strip().lower()
    content_type = raw_type if _STREAM_AUDIO_TYPE.fullmatch(raw_type) else ""
    raw_bitrate = str(response.getheader("icy-br") or "").split(",", 1)[0].strip()
    bitrate = int(raw_bitrate) if _STREAM_BITRATE.fullmatch(raw_bitrate) else 0
    return content_type, bitrate if 0 < bitrate <= 100_000 else 0


def note_stream_facts(registration: MediaRegistration, method: str, response, *, dash: bool) -> None:
    """Keep the stream facts of plain live audio on its playback root, for
    the page's now-playing poll (MediaRegistry.now_playing)."""
    if (
        method == "GET"
        and not dash
        and registration.media_type == "audio"
        and registration.token == registration.root_token
        and 200 <= response.status < 300
    ):
        MEDIA_REGISTRY.note_stream_facts(registration.root_token, *stream_facts(response))


def relay_frame_aligner(
    registration: MediaRegistration, method: str, response, *, dash: bool, range_value: str = "",
) -> AdtsAligner | None:
    """An AdtsAligner for the start of a live AAC stream the player opens:
    a GET from the start (no Range, or "bytes=0-") of a live audio playback
    root (never a capture job's), answered 200 with an ADTS content type, no
    length, no range and no content encoding. Anything else: None, and the
    body is relayed exactly as before."""
    if not (
        method == "GET"
        and not dash
        and range_value in {"", "bytes=0-"}
        and registration.media_type == "audio"
        and registration.delivery != "on-demand"
        and registration.token == registration.root_token
        and not registration.capture
        and response.status == HTTPStatus.OK
    ):
        return None
    content_type = str(response.getheader("Content-Type") or "").split(";", 1)[0].strip().lower()
    encoding = str(response.getheader("Content-Encoding") or "identity").strip().lower()
    if (
        content_type not in ADTS_CONTENT_TYPES
        or encoding != "identity"
        or response.getheader("Content-Length") is not None
        or response.getheader("Content-Range") is not None
    ):
        return None
    return AdtsAligner()


def validated_upstream_content_type(value: str) -> str:
    if len(value) > 2048 or re.search(r"[\r\n\0]", value):
        return "application/octet-stream"
    return value


def safe_upstream_content_type(value: str) -> str:
    types = {part.split(";", 1)[0].strip().lower() for part in value.split(",")}
    if types & {"text/html", "application/xhtml+xml", "image/svg+xml"}:
        return "text/plain; charset=utf-8"
    return value


def stream_title_recorder(registration: MediaRegistration, response) -> Callable[[bytes], None]:
    """Store each block's StreamTitle as this playback root's latest song."""
    names = [registration.title]
    icy_name = response.getheader("icy-name")
    if isinstance(icy_name, str) and len(icy_name) <= 512:
        names.append(icy_name)
    root_token = registration.root_token

    def record(block: bytes) -> None:
        raw = parse_stream_title(block)
        if raw is not None:  # A block without StreamTitle says nothing about the song.
            MEDIA_REGISTRY.note_stream_title(root_token, clean_stream_title(raw, names))

    return record


def rate_limit(client_ip: str) -> bool:
    now = time.monotonic()
    with _rate_lock:
        q = _rate_log.setdefault(client_ip, deque())
        while q and q[0] < now - RATE_WINDOW_SEC:
            q.popleft()
        if len(q) >= RATE_MAX_PER_WINDOW:
            return False
        q.append(now)
    return True


_exit_schedule_lock = threading.Lock()
_exit_scheduled = False


def finish_process_shutdown(delay: float = 0.25) -> None:
    try:
        graceful = shutdown_services(timeout=3.0)
        print(f"Shutdown cleanup finished: graceful={graceful}", file=sys.stderr, flush=True)
        BROWSER_HOST.destroy_host_window()
    finally:
        time.sleep(delay)
        os._exit(0)


def schedule_process_exit(delay: float = 0.25) -> None:
    global _exit_scheduled
    with _exit_schedule_lock:
        if _exit_scheduled:
            return
        _exit_scheduled = True
    def exit_later() -> None:
        finish_process_shutdown(delay)

    threading.Thread(target=exit_later, daemon=True).start()


def shutdown_services(timeout: float = 12.0) -> bool:
    """Stop all media work within one shared deadline before accepting exit."""

    deadline = time.monotonic() + max(0.0, timeout)

    def remaining() -> float:
        return max(0.0, deadline - time.monotonic())

    computer_media_stopped = COMPUTER_MEDIA.shutdown(timeout=remaining())
    computer_art_stopped = COMPUTER_ART.shutdown(timeout=remaining())
    computer_waveform_stopped = COMPUTER_WAVEFORM.shutdown(timeout=remaining())
    computer_stopped = COMPUTER_FOLDERS.library.shutdown(timeout=remaining())
    browser_stopped = BROWSER_HOST.shutdown(timeout=remaining())
    # Cancel metadata/artwork reads first; their registries contain only
    # ephemeral opaque IDs and never browser-profile favorites or EQ state.
    catalogs_stopped = CATALOG_SERVICE.shutdown(timeout=remaining())
    proxy_cache_stopped = PROXY_CATALOG_CACHE.shutdown(timeout=remaining())
    assets_stopped = ASSET_REGISTRY.shutdown(timeout=remaining())
    recordings_stopped = RECORDING_SERVICE.shutdown(timeout=remaining())
    # Job cancellation signals active downloads without blocking on their
    # worker joins; DownloadService owns the bounded reaping below.
    jobs_stopped = JOB_REGISTRY.shutdown(timeout=remaining())
    downloads_stopped = DOWNLOAD_SERVICE.shutdown(timeout=remaining())
    ffmpeg_stopped = FFMPEG_SERVICE.shutdown(timeout=remaining())
    MEDIA_REGISTRY.clear()
    try:
        if load_cache_policy(RUNTIME_PATHS.state_root).get("save_caches") is False:
            prune_caches(RUNTIME_PATHS.state_root, force_all=True, include_browser_cache=not BROWSER_HOST.is_running())
    except Exception:
        pass
    return (
        computer_media_stopped
        and computer_art_stopped
        and computer_waveform_stopped
        and computer_stopped
        and browser_stopped
        and catalogs_stopped
        and proxy_cache_stopped
        and assets_stopped
        and recordings_stopped
        and jobs_stopped
        and downloads_stopped
        and ffmpeg_stopped
    )


def _encode_computer_library(data: dict) -> tuple[bytes, bytes, int]:
    # Cache the envelope up to its per-request ID. End the gzip prefix on a
    # DEFLATE block boundary so the ID can finish the same gzip member.
    prefix = json.dumps(success_envelope(data, ""), separators=(",", ":")).encode("utf-8")[:-3]
    compressor = zlib.compressobj(level=3, wbits=31)
    compressed = compressor.compress(prefix) + compressor.flush(zlib.Z_FULL_FLUSH)
    return prefix, compressed, zlib.crc32(prefix)


class WorldMediaHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def handle_one_request(self) -> None:
        self.request_id = new_request_id()
        super().handle_one_request()

    def log_request(self, code="-", size="-") -> None:
        try:
            path = urllib.parse.urlsplit(getattr(self, "path", "")).path
        except ValueError:
            path = "<invalid-request-target>"
        try:
            status = int(code)
        except (TypeError, ValueError):
            status = 0
        high_volume = (
            path in {"/api/health", "/api/ping", "/api/proxy"}
            or path.startswith("/api/v1/assets/")
            or path.startswith("/api/v1/station-images/")
            or path.startswith("/api/v1/catalog/")
            or path.startswith("/api/v1/media/")
            or path.startswith("/api/v1/dash/")
            or path.startswith("/api/v1/browser/")
            or path.startswith((COMPUTER_MEDIA_ROUTE, HLS_ROUTE))
        )
        if high_volume and 200 <= status < 400:
            return
        path = redact_text(_COMPUTER_MEDIA_LOG_PATH.sub(r"\1<redacted>", path), limit=256)
        request_id = getattr(self, "request_id", "-")
        method = (getattr(self, "command", None) or "-")[:16]
        sys.stderr.write(
            f"[{time.strftime('%H:%M:%S')}] request={request_id} client={self.client_address[0]} "
            f"method={method} path={path} status={code} size={size}\n"
        )

    def log_message(self, fmt: str, *args) -> None:
        request_id = getattr(self, "request_id", "-")
        try:
            message = fmt % args
        except (TypeError, ValueError):
            message = fmt
        sys.stderr.write(
            f"[{time.strftime('%H:%M:%S')}] request={request_id} "
            f"message={redact_text(_COMPUTER_MEDIA_LOG_PATH.sub(r'\1<redacted>', message))}\n"
        )

    def handle(self) -> None:
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # Browser timeouts and window shutdowns routinely close localhost
            # sockets while the proxy thread is finishing. They are not server
            # faults and should not flood native.log with tracebacks.
            self.close_connection = True

    def do_GET(self) -> None:
        if self.path.startswith("/api/"):
            return self._dispatch_api("GET")
        try:
            validate_control_host(self.headers, self.server.server_port)
        except ApiError:
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return None
        return super().do_GET()

    def do_HEAD(self) -> None:
        if self.path.startswith("/api/"):
            return self._dispatch_api("HEAD")
        try:
            validate_control_host(self.headers, self.server.server_port)
        except ApiError:
            self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return None
        return super().do_HEAD()

    def do_POST(self) -> None:
        if self.path.startswith("/api/"):
            return self._dispatch_api("POST")
        self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def do_OPTIONS(self) -> None:
        if self.path.startswith("/api/v1/") or self.path == "/api/shutdown":
            return self._send_api_error(ApiError(
                HTTPStatus.FORBIDDEN,
                "CORS_PREFLIGHT_REJECTED",
                "Cross-origin control requests are not authorized.",
            ))
        self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def do_PUT(self) -> None:
        return self._unsupported_method("PUT")

    def do_PATCH(self) -> None:
        return self._unsupported_method("PATCH")

    def do_DELETE(self) -> None:
        return self._unsupported_method("DELETE")

    def do_TRACE(self) -> None:
        return self._unsupported_method("TRACE")

    def do_CONNECT(self) -> None:
        return self._unsupported_method("CONNECT")

    def _unsupported_method(self, method: str) -> None:
        if self.path.startswith("/api/"):
            return self._dispatch_api(method)
        self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)

    def send_response(self, code, message=None):
        super().send_response(code, message)
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store, must-revalidate")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")

    def end_headers(self):
        # Ensure clickjacking and MIME-sniffing defenses are present on every
        # response without duplicating headers that specialized routes already
        # emit (e.g. sandbox CSP on media/asset/proxy routes).
        raw_headers = b"".join(getattr(self, "_headers_buffer", ()))
        lower_headers = raw_headers.lower()
        if b"\nx-frame-options:" not in lower_headers and not lower_headers.startswith(b"x-frame-options:"):
            self.send_header("X-Frame-Options", "DENY")
        if b"\ncontent-security-policy:" not in lower_headers and not lower_headers.startswith(b"content-security-policy:"):
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        if b"\nx-content-type-options:" not in lower_headers and not lower_headers.startswith(b"x-content-type-options:"):
            self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _dispatch_api(self, method: str) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        media_match = re.fullmatch(
            rf"/api/v1/media/([A-Za-z0-9_-]{{22,128}})(?:\.({MEDIA_RELAY_SUFFIX_PATTERN}))?",
            parsed.path,
        )
        if media_match and not parsed.query:
            return self._handle_media_relay(method, media_match.group(1))
        dash_match = re.fullmatch(
            rf"/api/v1/dash/([A-Za-z0-9_-]{{22,128}})(?:\.({MEDIA_RELAY_SUFFIX_PATTERN}))?",
            parsed.path,
        )
        if dash_match:
            return self._handle_media_relay(method, dash_match.group(1), dash_query=parsed.query)
        asset_match = re.fullmatch(r"/api/v1/assets/([A-Za-z0-9_-]{22,128})", parsed.path)
        if asset_match:
            if parsed.query:
                return self._send_api_error(ApiError(
                    HTTPStatus.BAD_REQUEST,
                    "QUERY_NOT_ALLOWED",
                    "Artwork relay does not accept query parameters.",
                ))
            return self._handle_asset_relay(method, asset_match.group(1))
        # A page shows many station pictures at once, so like artwork they have
        # their own small slot pool instead of the control rate limit.
        station_image_match = re.fullmatch(r"/api/v1/station-images/([0-9a-f]{32})", parsed.path)
        if station_image_match:
            return self._handle_station_image(method, station_image_match.group(1), parsed.query)
        if parsed.path.startswith(COMPUTER_ART_ROUTE):
            return self._handle_computer_art(method, parsed.path[len(COMPUTER_ART_ROUTE):], parsed.query)
        if parsed.path.startswith(COMPUTER_WAVEFORM_ROUTE):
            return self._handle_computer_waveform(method, parsed.path[len(COMPUTER_WAVEFORM_ROUTE):])
        if parsed.path.startswith(HLS_ROUTE):
            return self._handle_computer_media(method, parsed.path[len(HLS_ROUTE):], parsed.query, hls=True)
        if parsed.path == SUBTITLE_ROUTE:
            return serve_subtitle(self, method, parsed.query, media=COMPUTER_MEDIA, folders=COMPUTER_FOLDERS,
                                  session_token=SESSION_TOKEN, client_gone=lambda: client_went_away(self.connection))
        if parsed.path.startswith(COMPUTER_MEDIA_ROUTE):
            return self._handle_computer_media(method, parsed.path[len(COMPUTER_MEDIA_ROUTE):], parsed.query)
        if parsed.path == "/api/v1/browser/audio-pcm":
            return self._handle_control_api(method, parsed.path, parsed.query)
        if not rate_limit(self.client_address[0]):
            if parsed.path == "/api/v1" or parsed.path.startswith("/api/v1/"):
                return self._send_api_error(ApiError(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    "RATE_LIMITED",
                    "Too many localhost requests. Try again shortly.",
                    retryable=True,
                ))
            return self.send_error(HTTPStatus.TOO_MANY_REQUESTS, "rate limit")

        if parsed.path == "/api/v1" or parsed.path.startswith("/api/v1/"):
            if method == "GET" and parsed.path == "/api/v1/computer/library":
                return self._handle_control_api(method, parsed.path, parsed.query)
            if parsed.query:
                return self._send_api_error(ApiError(
                    HTTPStatus.BAD_REQUEST,
                    "QUERY_NOT_ALLOWED",
                    "Control routes do not accept query parameters.",
                ))
            return self._handle_control_api(method, parsed.path)
        if parsed.path == "/api/proxy":
            return self._handle_proxy(method, parsed.query)
        if parsed.path in ("/api/health", "/api/ping"):
            try:
                validate_control_host(self.headers, self.server.server_port)
            except ApiError as error:
                return self._send_api_error(error)
            return self._send_json({"ok": True, "app": APP_NAME, "port": PORT})
        if parsed.path == "/api/shutdown":
            if parsed.query:
                return self._send_api_error(ApiError(
                    HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "Shutdown does not accept query parameters."
                ))
            if method != "POST":
                return self._send_api_error(ApiError(
                    HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required for shutdown."
                ))
            try:
                body = validate_mutation(
                    self.headers, self.rfile, self.server.server_port, SESSION_TOKEN
                )
                if body:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Shutdown accepts an empty JSON object.")
            except ApiError as error:
                return self._send_api_error(error)
            # Shutdown is terminal.  The worker owners are deliberately given
            # a bounded grace period, but a worker still winding down must not
            # leave the native app alive after its registries have already
            # been closed.  That former "retry shutdown" path stranded the
            # UI with catalog/artwork services disabled, so thumbnails and
            # subsequent catalog requests could only return 503.
            try:
                self._send_api_success(
                    {"shutdown": "in_progress", "graceful": None},
                    status=HTTPStatus.ACCEPTED,
                )
            finally:
                # Acknowledge before cleanup so a busy worker cannot make the
                # browser time out and display a false Retry shutdown state.
                # Once an authenticated shutdown is accepted, a disconnected
                # WebView (or cleanup exception) must not strand stopped services
                # in a still-running process.
                schedule_process_exit()
            return None
        return self.send_error(HTTPStatus.NOT_FOUND)

    def _handle_control_api(self, method: str, path: str, query: str = "") -> None:
        try:
            if path == "/api/v1/session":
                validate_control_origin(self.headers, self.server.server_port, required=False)
                if method != "GET":
                    if method in {"POST", "PUT", "PATCH", "DELETE"}:
                        validate_mutation(self.headers, self.rfile, self.server.server_port, SESSION_TOKEN)
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
                host = self.headers.get("Host", "").strip().lower()
                return self._send_api_success({
                    "api_version": "v1",
                    "token": SESSION_TOKEN,
                    "origin": f"http://{host}",
                    "poll_interval_ms": 750,
                })

            if method == "GET":
                validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN)
                if path == "/api/v1/browser/state":
                    return self._send_api_success(BROWSER_HOST.state())
                if path == "/api/v1/browser/bookmarks":
                    return self._send_api_success({"bookmarks": BROWSER_BOOKMARKS.list()})
                if path == "/api/v1/browser/audio-pcm":
                    since = -1
                    if query:
                        params = urllib.parse.parse_qs(query, keep_blank_values=False)
                        raw_since = (params.get("since") or [""])[0]
                        if raw_since:
                            if not (raw_since.isascii() and raw_since.isdigit()):
                                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_QUERY", "Invalid since sequence number.")
                            since = int(raw_since)
                    packet = BROWSER_HOST.read_audio_pcm(since_seq=since)
                    if packet is None:
                        self.send_response(HTTPStatus.NO_CONTENT)
                        self.send_header("Cache-Control", "no-store")
                        self.end_headers()
                        return None
                    self.send_response(HTTPStatus.OK)
                    self.send_header("Content-Type", "application/octet-stream")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", str(len(packet)))
                    self.end_headers()
                    self.wfile.write(packet)
                    return None
                if path in {"/api/v1/browser/action", "/api/v1/browser/bookmarks/save", "/api/v1/browser/bookmarks/remove", "/api/v1/browser/bookmarks/restore-defaults", "/api/v1/browser/preview-artwork"}:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path == "/api/v1/cache/status":
                    return self._send_api_success(cache_stats(RUNTIME_PATHS.state_root))
                if path in {"/api/v1/cache/policy", "/api/v1/cache/purge"}:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path == "/api/v1/playlists":
                    try:
                        playlists = PLAYLIST_STORE.list()
                    except ValueError as error:
                        self.log_message("playlists could not be read type=%s", type(error.__cause__ or error).__name__)
                        raise ApiError(HTTPStatus.CONFLICT, "PLAYLIST_STORE_ERROR", str(error)) from error
                    # Counts only (no names or addresses): enough to tell a
                    # short list from a failed or partial load in native.log.
                    self.log_message(
                        "playlists listed playlists=%d channels=%d",
                        len(playlists), sum(len(entry.get("items") or ()) for entry in playlists),
                    )
                    return self._send_api_success({"playlists": playlists})
                if path == "/api/v1/runtime":
                    return self._send_api_success(
                        runtime_status(RUNTIME_PATHS, active_port=self.server.server_port)
                    )
                if path == "/api/v1/updates/check":
                    try:
                        result = check_latest_release(APP_VERSION, user_agent=USER_AGENT)
                    except UpdateCheckError as error:
                        raise ApiError(
                            HTTPStatus.BAD_GATEWAY, error.code, str(error), retryable=True
                        ) from error
                    return self._send_api_success(result)
                if path == "/api/v1/runtime/server-port":
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path == "/api/v1/system/processor-use":
                    # Read on request only (processor-budget.js asks while the
                    # Visualizer steers by it); nothing runs in between.
                    return self._send_api_success(PROCESSOR_USE.reading())
                if path == "/api/v1/profile/preferences":
                    # "copied": keys taken from the second copy of the newer
                    # keys (worldmedia_runtime.load_profile_transfer_report).
                    values, copied = load_profile_transfer_report(RUNTIME_PATHS)
                    return self._send_api_success({"values": values, "copied": copied})
                if path == "/api/v1/computer/folders":
                    return self._send_api_success({"folders": COMPUTER_FOLDERS.list()})
                if path == "/api/v1/computer/status":
                    return self._send_api_success(self._computer_library_call(COMPUTER_FOLDERS.library.status))
                if path == "/api/v1/computer/library":
                    return self._handle_computer_library(query)
                if path == "/api/v1/computer/stars":
                    data = self._computer_stars_call(COMPUTER_FOLDERS.stars.snapshot)
                    return self._send_api_success(data, compress=True)
                if path in {"/api/v1/computer/folders/add", "/api/v1/computer/folders/remove",
                            "/api/v1/computer/folders/relocate", "/api/v1/computer/scan", "/api/v1/computer/play", "/api/v1/computer/loudness"}:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path == "/api/v1/song-log":
                    try:
                        return self._send_api_success(load_song_log(RUNTIME_PATHS))
                    except SongLogError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                if path == "/api/v1/starred-songs":
                    try:
                        return self._send_api_success(load_starred_songs(RUNTIME_PATHS))
                    except StarredSongsError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                if path == "/api/v1/ffmpeg/status":
                    return self._send_api_success(FFMPEG_SERVICE.status().as_data())
                if path == "/api/v1/station-images":
                    # Read-only: scans the folder (new or changed files only are read).
                    return self._send_api_success(STATION_IMAGES.listing())
                if path in {
                    "/api/v1/station-images/open-folder", "/api/v1/station-images/save",
                    "/api/v1/station-images/remove",
                }:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path == "/api/v1/catalog/owncast/snapshot":
                    return self._send_api_success(CATALOG_SERVICE.owncast_snapshot())
                if path in {
                    "/api/v1/catalog/feed/resolve",
                    "/api/v1/catalog/peertube/resolve",
                    "/api/v1/catalog/cache/clear",
                    "/api/v1/assets/register",
                } or re.fullmatch(r"/api/v1/assets/[A-Za-z0-9_-]{22,128}/expire", path):
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path in {"/api/v1/streams/probe", "/api/v1/streams/title-peek"}:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                if path in {
                    "/api/v1/jobs/download", "/api/v1/jobs/record", "/api/v1/backup/create",
                    "/api/v1/song-log/export", "/api/v1/starred-songs/export", "/api/v1/playlists/export",
                }:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                now_playing = re.fullmatch(r"/api/v1/media/([A-Za-z0-9_-]{22,128})/now-playing", path)
                if now_playing:
                    # Read-only: the latest station-announced song of a playback
                    # relay token; title and changed_at are null when unknown,
                    # released or expired. Plain text, never fetched or rendered.
                    return self._send_api_success(MEDIA_REGISTRY.now_playing(now_playing.group(1)))
                if path == "/api/v1/jobs":
                    return self._send_api_success({"jobs": JOB_REGISTRY.snapshots()})
                if path.startswith("/api/v1/jobs/"):
                    if path.endswith("/stop") or path.endswith("/cancel"):
                        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
                    job_id = path.removeprefix("/api/v1/jobs/")
                    if not job_id or "/" in job_id:
                        raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")
                    return self._send_api_success(JOB_REGISTRY.snapshot(job_id))
                raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")

            if method == "POST":
                body_limit = CATALOG_BODY_LIMITS.get(path, 64 * 1024)
                if re.fullmatch(r"/api/v1/assets/[A-Za-z0-9_-]{22,128}/expire", path):
                    body_limit = 4 * 1024
                body = validate_mutation(
                    self.headers,
                    self.rfile,
                    self.server.server_port,
                    SESSION_TOKEN,
                    max_bytes=body_limit,
                )
                if path in {"/api/v1/computer/folders", "/api/v1/computer/status", "/api/v1/computer/library"}:
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
                if path in {"/api/v1/computer/folders/add", "/api/v1/computer/folders/remove",
                            "/api/v1/computer/folders/relocate"}:
                    return self._handle_computer_folders(path, body)
                if path == "/api/v1/computer/scan":
                    action = body.get("action")
                    manual = body.get("manual", False)
                    if (
                        not set(body).issubset({"action", "manual"})
                        or action not in ("start", "cancel")
                        or type(manual) is not bool
                    ):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_SCAN", "Choose start or cancel.")
                    library = COMPUTER_FOLDERS.library
                    if action == "start":
                        if manual:
                            COMPUTER_ART.purge(remove_files=True)
                        return self._send_api_success(
                            self._computer_library_call(lambda: library.start(manual=manual))
                        )
                    return self._send_api_success(self._computer_library_call(library.cancel))
                if path == "/api/v1/computer/stars":
                    return self._send_api_success(self._computer_stars_call(COMPUTER_FOLDERS.stars.update, body))
                if path == "/api/v1/computer/loudness":
                    if set(body) != {"id"} or not isinstance(body["id"], str):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_LOUDNESS", "Choose a file to measure.")
                    try:
                        data = self._computer_library_call(COMPUTER_MEDIA.loudness, COMPUTER_FOLDERS, body["id"],
                                                           lambda: client_went_away(self.connection))
                        return self._send_api_success(data)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        return self._abort_relay_response()
                if path == "/api/v1/computer/play":
                    if ("id" not in body or set(body) - {"id", "convert", "audio", "standby"}
                            or type(body.get("convert", False)) is not bool or type(body.get("standby", False)) is not bool
                            or ("audio" in body and (type(body["audio"]) is not int or body["audio"] < 0))):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_PLAY", "Choose a file to play.")
                    try:
                        data = self._computer_library_call(COMPUTER_MEDIA.register, COMPUTER_FOLDERS, body["id"],
                                                           lambda: client_went_away(self.connection),
                                                           body.get("convert", False), body.get("audio"),
                                                           body.get("standby", False), retryable=False)
                        return self._send_api_success(data)
                    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                        return self._abort_relay_response()
                if path == "/api/v1/playlists/export":
                    return self._send_api_success(export_library_playlist(body, RUNTIME_PATHS))
                if path == "/api/v1/playlists/validate-stream-addresses":
                    try:
                        validate_stream_addresses(body)
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PLAYLIST", str(error)) from error
                    return self._send_api_success({"valid": True})
                if path == "/api/v1/browser/action":
                    return self._send_api_success(self._handle_browser_action(body))
                if path == "/api/v1/browser/bookmarks/save":
                    try:
                        return self._send_api_success(BROWSER_BOOKMARKS.save(body))
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOKMARK", str(error)) from error
                if path == "/api/v1/browser/bookmarks/remove":
                    try:
                        if set(body) != {"id"}:
                            raise ValueError("Bookmark removal requires only its ID.")
                        return self._send_api_success({"bookmarks": BROWSER_BOOKMARKS.remove(body["id"])})
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOKMARK", str(error)) from error
                if path == "/api/v1/browser/bookmarks/restore-defaults":
                    return self._send_api_success({"bookmarks": BROWSER_BOOKMARKS.restore_defaults()})
                if path == "/api/v1/browser/preview-artwork":
                    return self._send_api_success(self._handle_browser_preview_artwork(body))
                if path == "/api/v1/cache/policy":
                    try:
                        policy = save_cache_policy(RUNTIME_PATHS.state_root, body)
                        browser_live = BROWSER_HOST.is_running()
                        if policy["save_caches"] is False:
                            CATALOG_SERVICE.clear_cache()
                            ASSET_REGISTRY.clear_cache()
                            PROXY_CATALOG_CACHE.clear()
                            WEB_PREVIEW_CACHE.clear()
                            COMPUTER_ART.purge()
                            if browser_live:
                                BROWSER_HOST.clear_disk_cache()
                        result = prune_caches(
                            RUNTIME_PATHS.state_root,
                            force_all=not policy["save_caches"],
                            protect_active_computer=True,
                            include_browser_cache=not browser_live,
                        )
                        return self._send_api_success(result)
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_CACHE_POLICY", str(error)) from error
                if path == "/api/v1/cache/purge":
                    if body:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Cache purge accepts an empty JSON object.")
                    CATALOG_SERVICE.clear_cache()
                    ASSET_REGISTRY.clear_cache()
                    PROXY_CATALOG_CACHE.clear()
                    WEB_PREVIEW_CACHE.clear()
                    COMPUTER_ART.purge()
                    browser_live = BROWSER_HOST.is_running()
                    if browser_live:
                        BROWSER_HOST.clear_disk_cache()
                    return self._send_api_success(
                        prune_caches(
                            RUNTIME_PATHS.state_root,
                            force_all=True,
                            protect_active_computer=True,
                            include_browser_cache=not browser_live,
                        )
                    )
                if path in {"/api/v1/playlists/import", "/api/v1/playlists/link", "/api/v1/playlists/remove"}:
                    try:
                        if path.endswith("/link") or path.endswith("/import"):
                            result = (PLAYLIST_STORE.import_link(body) if path.endswith("/link")
                                      else PLAYLIST_STORE.import_file(body))
                            imported = result.get("playlist") or {}
                            self.log_message(
                                "playlist saved channels=%d skipped=%d private=%d duplicates=%d defaulted=%d as=%s auto=%s replaced=%s",
                                len(imported.get("items") or ()), int(imported.get("skipped") or 0),
                                int(imported.get("private") or 0),
                                int(imported.get("duplicates") or 0), int(imported.get("defaulted") or 0),
                                str(imported.get("default_type") or "-")[:8], str(imported.get("auto") or "-")[:8],
                                result.get("replaced") is True,
                            )
                            return self._send_api_success(result)
                        if set(body) != {"id"}:
                            raise ValueError("Playlist removal requires only its ID.")
                        PLAYLIST_STORE.remove(body["id"])
                        return self._send_api_success({"removed": True})
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PLAYLIST", str(error)) from error
                if path == "/api/v1/streams/title-peek":
                    try:
                        return self._send_api_success(peek_stream_title(
                            MEDIA_REGISTRY, body, client_gone=lambda: client_went_away(self.connection),
                        ))
                    except ProbeBusy as error:
                        raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "STREAM_TITLE_BUSY", "Stream checks are busy.") from error
                if path == "/api/v1/streams/probe":
                    # "Pick the best stream: Auto (verified)": a short look at
                    # two streams through the relay's connector, one at a time
                    # (worldmedia_stream_probe.py).
                    try:
                        return self._send_api_success(probe_pair(
                            MEDIA_REGISTRY.connector, body, client_gone=lambda: client_went_away(self.connection),
                        ))
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_STREAM_PROBE", str(error)) from error
                    except ProbeBusy as error:
                        raise ApiError(HTTPStatus.CONFLICT, "STREAM_PROBE_BUSY", "Another stream check is running.") from error
                if path == "/api/v1/catalog/feed/resolve":
                    return self._send_api_success(CATALOG_SERVICE.resolve_feed(body))
                if path == "/api/v1/catalog/peertube/resolve":
                    return self._send_api_success(CATALOG_SERVICE.resolve_peertube(body))
                if path == "/api/v1/catalog/owncast/snapshot" or re.fullmatch(
                    r"/api/v1/media/[A-Za-z0-9_-]{22,128}/now-playing", path,
                ):
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
                if path == "/api/v1/catalog/cache/clear":
                    if body:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Catalog cache clearing accepts an empty JSON object.")
                    data = CATALOG_SERVICE.clear_cache()
                    data["asset_files_removed"] = ASSET_REGISTRY.clear_cache()
                    data["proxy_cache_removed"] = PROXY_CATALOG_CACHE.clear()
                    WEB_PREVIEW_CACHE.clear()
                    return self._send_api_success(data)
                if path == "/api/v1/runtime/server-port":
                    if set(body) != {"port"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST,
                            "INVALID_SERVER_PORT",
                            "Server port settings require only a port number.",
                        )
                    try:
                        next_port = save_server_port(body.get("port"), RUNTIME_PATHS)
                    except ValueError as error:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_SERVER_PORT", str(error)
                        ) from error
                    return self._send_api_success({
                        "server_port": self.server.server_port,
                        "next_launch_port": next_port,
                        "restart_required": True,
                    })
                if path == "/api/v1/profile/preferences":
                    if set(body) != {"values"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST,
                            "INVALID_PROFILE_PREFERENCES",
                            "Profile preferences require only a values object.",
                        )
                    try:
                        # Write order headers from newer pages; none from older ones.
                        order = parse_profile_write_order(
                            self.headers.get(PROFILE_WRITER_HEADER), self.headers.get(PROFILE_SEQUENCE_HEADER),
                        )
                        if order is None:
                            saved_values = save_profile_transfer(body.get("values"), RUNTIME_PATHS)
                        else:
                            saved_values = save_profile_transfer(body.get("values"), RUNTIME_PATHS, order=order)
                    except ValueError as error:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST,
                            "INVALID_PROFILE_PREFERENCES",
                            str(error),
                        ) from error
                    if saved_values is None:
                        # A later write from the same page is already on disk.
                        return self._send_api_success({"saved": False, "superseded": True, "keys": []})
                    return self._send_api_success({
                        "saved": True,
                        "keys": sorted(saved_values),
                    })
                if path == "/api/v1/assets/register":
                    registration = ASSET_REGISTRY.register(body)
                    return self._send_api_success(registration.public_data(), status=HTTPStatus.CREATED)
                asset_expire = re.fullmatch(r"/api/v1/assets/([A-Za-z0-9_-]{22,128})/expire", path)
                if asset_expire:
                    ASSET_REGISTRY.expire(asset_expire.group(1), body)
                    return self._send_api_success({"expired": True})
                if path == "/api/v1/jobs/download":
                    if set(body) != {"media_id"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_DOWNLOAD_REQUEST",
                            "Download start requires only a media registration ID.",
                        )
                    media_id = body.get("media_id")
                    if not isinstance(media_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{22,128}", media_id):
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_MEDIA_ID", "Media registration ID is invalid."
                        )
                    return self._send_api_success(
                        DOWNLOAD_SERVICE.start(media_id), status=HTTPStatus.ACCEPTED,
                    )
                if path == "/api/v1/jobs/record":
                    if (
                        not {"media_id", "profile"}.issubset(body)
                        or set(body) - {"media_id", "profile", "eq", "delivery"}
                    ):
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_RECORDING_REQUEST",
                            "Recording start requires a media registration ID and quality profile."
                        )
                    media_id = body.get("media_id")
                    profile = body.get("profile")
                    if not isinstance(media_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{22,128}", media_id):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MEDIA_ID", "Media registration ID is invalid.")
                    if profile not in {"compact", "balanced", "high"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_RECORDING_PROFILE", "Recording quality is invalid."
                        )
                    delivery = body.get("delivery")
                    if "delivery" in body and (
                        not isinstance(delivery, str) or delivery not in {"live", "on-demand", "unknown"}
                    ):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MEDIA_DELIVERY", "Media delivery is invalid.")
                    eq = normalize_recording_eq(body.get("eq"))
                    relay_origin = f"http://127.0.0.1:{self.server.server_port}"
                    return self._send_api_success(
                        RECORDING_SERVICE.start(media_id, profile, relay_origin, eq, delivery=delivery),
                        status=HTTPStatus.ACCEPTED,
                    )
                if path == "/api/v1/downloads/open-folder":
                    if body:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "Open downloads folder accepts an empty JSON object.",
                        )
                    return self._send_api_success({
                        "opened": True, "path": DOWNLOAD_SERVICE.open_downloads_folder(),
                    })
                if path == "/api/v1/station-images/open-folder":
                    if body:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "Open station images folder accepts an empty JSON object.",
                        )
                    # A fixed location: the folder is made when there is none yet.
                    return self._send_api_success({"opened": True, "path": STATION_IMAGES.open_folder()})
                if path == "/api/v1/station-images/save":
                    # Preview lists the files a save would replace. The server
                    # derives the filename from the saved station ID.
                    if "preview" in body:
                        if (body["preview"] is not True or "station" not in body
                                or set(body) - {"station", "station_id", "current", "preview"}):
                            raise ApiError(
                                HTTPStatus.BAD_REQUEST, "INVALID_STATION_IMAGE",
                                "Asking what a picture would replace needs only the station's name.",
                            )
                        return self._send_api_success(STATION_IMAGES.replace_files(
                            body["station"], body.get("current"), station_id=body.get("station_id"),
                        ))
                    if not {"station", "data"}.issubset(body) or set(body) - {"station", "station_id", "data", "replace", "current", "files"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_STATION_IMAGE",
                            "A station picture needs only the station's name, the picture and the answer to replace.",
                        )
                    result = STATION_IMAGES.save(
                        body["station"], decode_picture_data(body["data"]),
                        replace=body.get("replace", False), current=body.get("current"), files=body.get("files"),
                        station_id=body.get("station_id"),
                    )
                    self.log_message("station picture saved replaced=%s", result["replaced"])
                    return self._send_api_success(result)
                if path == "/api/v1/station-images/remove":
                    # First {"id", "preview": true}: the files it would delete,
                    # for the question; then {"id", "files"}: those files only.
                    if set(body) == {"id", "preview"} and body["preview"] is True:
                        return self._send_api_success(STATION_IMAGES.removal_files(body["id"]))
                    if set(body) != {"id", "files"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_STATION_IMAGE",
                            "Removing a station picture needs its id and the files the user agreed to.",
                        )
                    result = STATION_IMAGES.remove(body["id"], body["files"])
                    self.log_message("station picture removed files=%d", result["removed"])
                    return self._send_api_success(result)
                if path == "/api/v1/backup/create":
                    if body:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "Backup accepts an empty JSON object.",
                        )
                    try:
                        # Fixed locations only: nothing in a request names a file.
                        result = create_backup(
                            RUNTIME_PATHS, PLAYLIST_STORE, secrets_to_exclude=(SESSION_TOKEN,),
                        )
                    except BackupError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                    return self._send_api_success(result)
                if path == "/api/v1/song-log":
                    try:
                        # A stale revision is answered (not an error) with what is stored.
                        result = save_song_log(body, RUNTIME_PATHS)
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_SONG_LOG", str(error)) from error
                    except SongLogError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                    except OSError as error:
                        raise ApiError(
                            HTTPStatus.INTERNAL_SERVER_ERROR, "SONG_LOG_SAVE_FAILED",
                            "The song log could not be saved in your data folder.", retryable=True,
                        ) from error
                    return self._send_api_success(result)
                if path == "/api/v1/song-log/export":
                    try:
                        # The server names the file; nothing in a request is a path.
                        result = export_song_log(body, RUNTIME_PATHS)
                    except SongLogError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                    return self._send_api_success(result)
                if path == "/api/v1/starred-songs":
                    try:
                        # A stale revision is answered (not an error) with what is stored.
                        result = save_starred_songs(body, RUNTIME_PATHS)
                    except ValueError as error:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_STARRED_SONGS", str(error)) from error
                    except StarredSongsError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                    except OSError as error:
                        raise ApiError(
                            HTTPStatus.INTERNAL_SERVER_ERROR, "STARRED_SONGS_SAVE_FAILED",
                            "The starred songs could not be saved in your data folder.", retryable=True,
                        ) from error
                    return self._send_api_success(result)
                if path == "/api/v1/starred-songs/export":
                    try:
                        # The server names the file; nothing in a request is a path.
                        result = export_starred_songs(body, RUNTIME_PATHS)
                    except StarredSongsError as error:
                        raise ApiError(error.status, error.code, str(error), error.retryable) from error
                    return self._send_api_success(result)
                if path in {"/api/v1/ffmpeg/install", "/api/v1/ffmpeg/repair"}:
                    allowed = {"confirmed", "destination"}
                    if set(body) - allowed:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "FFmpeg installation contains unsupported fields.",
                        )
                    if body.get("confirmed") is not True:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "CONFIRMATION_REQUIRED",
                            "Explicit confirmation is required before downloading FFmpeg.",
                        )
                    destination = body.get("destination", "portable")
                    if destination not in {"portable", "LocalAppData"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_DESTINATION",
                            "FFmpeg destination must be portable or LocalAppData.",
                        )
                    return self._send_api_success(
                        FFMPEG_SERVICE.start_install(destination).as_data(),
                        status=HTTPStatus.ACCEPTED,
                    )
                if path == "/api/v1/ffmpeg/cancel":
                    if body:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "FFmpeg cancellation accepts an empty JSON object.",
                        )
                    return self._send_api_success(FFMPEG_SERVICE.cancel_install().as_data())
                if path == "/api/v1/ffmpeg/remove":
                    allowed = {"confirmed", "destination"}
                    if set(body) - allowed:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                            "FFmpeg removal contains unsupported fields.",
                        )
                    if body.get("confirmed") is not True:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "CONFIRMATION_REQUIRED",
                            "Explicit confirmation is required before removing managed FFmpeg.",
                        )
                    destination = body.get("destination")
                    if destination not in {"portable", "LocalAppData"}:
                        raise ApiError(
                            HTTPStatus.BAD_REQUEST, "INVALID_DESTINATION",
                            "FFmpeg destination must be portable or LocalAppData.",
                        )
                    return self._send_api_success(FFMPEG_SERVICE.remove(destination).as_data())
                if path == "/api/v1/media/register":
                    registration = MEDIA_REGISTRY.register(body)
                    return self._send_api_success(registration.public_data(), status=HTTPStatus.CREATED)
                expire_match = re.fullmatch(r"/api/v1/media/([A-Za-z0-9_-]{22,128})/expire", path)
                if expire_match:
                    allowed = {"grace_seconds"}
                    if set(body) - allowed:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Media expiry contains unsupported fields.")
                    grace = body.get("grace_seconds", 0)
                    if not isinstance(grace, (int, float)) or isinstance(grace, bool):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_GRACE", "Media expiry grace is invalid.")
                    MEDIA_REGISTRY.expire(expire_match.group(1), grace_seconds=grace)
                    return self._send_api_success({"expired": True})
                if body:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "This operation accepts an empty JSON object.")
                match = re.fullmatch(r"/api/v1/jobs/([A-Za-z0-9_-]{16,128})/(stop|cancel)", path)
                if not match:
                    raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")
                job_id, action = match.groups()
                job = JOB_REGISTRY.request_stop(job_id) if action == "stop" else JOB_REGISTRY.request_cancel(job_id)
                return self._send_api_success(job.to_public())

            if method in {"PUT", "PATCH", "DELETE"}:
                validate_mutation(self.headers, self.rfile, self.server.server_port, SESSION_TOKEN)
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "HTTP method is not supported.")
        except JobNotFoundError as error:
            return self._send_api_error(ApiError(HTTPStatus.NOT_FOUND, error.code, str(error)))
        except (JobStateError, DuplicateJobError, JobLimitError) as error:
            return self._send_api_error(ApiError(HTTPStatus.CONFLICT, error.code, str(error)))
        except JobError as error:
            return self._send_api_error(ApiError(HTTPStatus.BAD_REQUEST, error.code, str(error)))
        except FfmpegError as error:
            status = HTTPStatus.CONFLICT if error.code in {
                "INSTALL_ACTIVE", "NO_ACTIVE_INSTALL", "DESTINATION_NOT_WRITABLE"
            } else HTTPStatus.BAD_REQUEST
            return self._send_api_error(ApiError(status, error.code, str(error), error.retryable))
        except DownloadError as error:
            status = HTTPStatus.CONFLICT if error.code in {
                "DOWNLOAD_NOT_FINITE", "DOWNLOAD_NAME_COLLISION"
            } else HTTPStatus.BAD_REQUEST
            if error.code == "DOWNLOAD_SERVICE_STOPPED":
                status = HTTPStatus.SERVICE_UNAVAILABLE
            return self._send_api_error(ApiError(status, error.code, str(error), error.retryable))
        except RecordingError as error:
            status = HTTPStatus.CONFLICT if error.code in {
                "RECORDING_NOT_LIVE", "RECORDING_TOOL_UNAVAILABLE", "RECORDING_NAME_COLLISION"
            } else HTTPStatus.BAD_REQUEST
            if error.code == "RECORDING_SERVICE_STOPPED":
                status = HTTPStatus.SERVICE_UNAVAILABLE
            return self._send_api_error(ApiError(status, error.code, str(error), error.retryable))
        except ApiError as error:
            return self._send_api_error(error)
        except Exception as error:
            self.log_message("control failure type=%s", type(error).__name__)
            return self._send_api_error(ApiError(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "INTERNAL_ERROR",
                "The local control service could not complete the request.",
                retryable=path != "/api/v1/computer/play",
            ))

    def _handle_computer_folders(self, path: str, body: dict) -> None:
        folder = None
        removed = False
        library = COMPUTER_FOLDERS.library
        try:
            if path.endswith("/add"):
                if set(body) != {"path"}:
                    raise ValueError("Enter a folder path.")
                folder = COMPUTER_FOLDERS.add(body["path"])
            elif path.endswith("/relocate"):
                if set(body) != {"id", "path"}:
                    raise ValueError("Choose a saved folder and its new location.")
                folder = COMPUTER_FOLDERS.relocate(body["id"], body["path"])
            else:
                if set(body) != {"id"}:
                    raise ValueError("Choose a folder to remove.")
                removed = COMPUTER_FOLDERS.remove(body["id"])
        except FolderMismatch as error:
            raise ApiError(HTTPStatus.CONFLICT, "COMPUTER_FOLDER_MISMATCH", str(error)) from error
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_FOLDER", str(error)) from error
        except OSError as error:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_FOLDERS_UNAVAILABLE",
                           "The saved folders could not be updated.", retryable=True) from error
        if path.endswith("/add"):
            library.start(folder_added=True)
        elif folder is not None:
            COMPUTER_MEDIA.cancel_folder(folder["id"])
        else:
            if removed:
                COMPUTER_MEDIA.cancel_folder(body["id"])
            library.remove_folder(body["id"], removed)
        folders = COMPUTER_FOLDERS.list()
        data = {"folders": folders}
        if folder is not None:
            # A concurrent removal can take the folder out of this listing.
            data["folder"] = next((entry for entry in folders if entry["id"] == folder["id"]),
                                  {"id": folder["id"], "path": folder["path"], "added": folder["added"],
                                   "available": False})
        return self._send_api_success(data)

    @staticmethod
    def _computer_library_call(operation, *args, retryable=True):
        try:
            return operation(*args)
        except ConnectionAbortedError:
            raise
        except OSError as error:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_LIBRARY_UNAVAILABLE",
                           "The library index could not be opened or saved.", retryable=retryable) from error

    @staticmethod
    def _computer_stars_call(operation, *args):
        try:
            return operation(*args)
        except OSError as error:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_STARS_UNAVAILABLE",
                           "Starred files could not be opened or saved.", retryable=True) from error

    def _handle_computer_library(self, query: str) -> None:
        try:
            params = urllib.parse.parse_qs(query, keep_blank_values=True, strict_parsing=True, max_num_fields=2)
            if params.keys() - {"since", "gen"} or any(len(values) != 1 for values in params.values()):
                raise ValueError
            since = params.get("since", [None])[0]
            if since is not None and not re.fullmatch(r"[0-9]{1,16}", since):
                raise ValueError
        except ValueError:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_REVISION", "Enter a valid library revision.") from None
        gen = params.get("gen", [None])[0]
        data, encoded = self._computer_library_call(
            COMPUTER_FOLDERS.library.response_snapshot, int(since) if since is not None else None, gen,
            _encode_computer_library)
        if encoded is None:
            return self._send_api_success(data, compress="items" in data)
        prefix, compressed, crc = encoded
        request_id = getattr(self, "request_id", None) or new_request_id()
        suffix = (json.dumps(request_id) + "}").encode("utf-8")
        gzipped = self._client_accepts_gzip(self.headers.get_all("Accept-Encoding", []))
        if gzipped:
            tail = zlib.compress(suffix, level=3, wbits=-15)
            trailer = struct.pack("<II", zlib.crc32(suffix, crc), (len(prefix) + len(suffix)) % 2**32)
            body = (compressed, tail, trailer)
        else:
            body = (prefix, suffix)
        self._send_json_body(body, HTTPStatus.OK, request_id, compress=True, gzipped=gzipped)

    def _handle_computer_art(self, method: str, identity: str, query: str) -> None:
        response_started = False
        try:
            validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN)
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Pictures support GET and HEAD only.")
            folder_art = re.fullmatch(r"folder=([0-9]{1,5})", query)
            if query not in {"", "size=large"} and not folder_art:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ART_SIZE", "Choose a valid picture size.")
            validators = self.headers.get_all("If-None-Match", [])
            if len(validators) > 1:
                raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "If-None-Match must appear at most once.")
            validator = validators[0] if validators else ""
            if not validator.isascii() or len(validator) > 1024 or re.search(r"[\r\n\0]", validator):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Picture cache validator is invalid.")
            data, mime, etag = COMPUTER_ART.read(COMPUTER_FOLDERS, identity, large=query == "size=large",
                                                 folder_depth=int(folder_art[1]) if folder_art else None,
                                                 client_gone=lambda: client_went_away(self.connection))
            not_modified = any(value.strip().removeprefix("W/") in {"*", etag} for value in validator.split(","))
            self.send_response(HTTPStatus.NOT_MODIFIED if not_modified else HTTPStatus.OK)
            if not not_modified:
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(data)))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "private, max-age=86400")
            self._send_upstream_safety_headers()
            self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
            response_started = True
            self.end_headers()
            if not not_modified and method == "GET":
                self.wfile.write(data)
        except ApiError as error:
            self._send_api_error(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
        except OSError as error:
            if response_started:
                self._abort_relay_response()
            else:
                self.log_message("computer picture failure type=%s", type(error).__name__)
                self._send_api_error(ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_UNAVAILABLE",
                                              "The picture could not be read.", retryable=True))
        except Exception as error:
            self._computer_response_failed("picture", error, response_started)

    def _handle_computer_waveform(self, method: str, identity: str) -> None:
        try:
            validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN)
            if method != "GET":
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Waveforms support GET only.")
            peaks = COMPUTER_WAVEFORM.read(
                COMPUTER_FOLDERS, identity, client_gone=lambda: client_went_away(self.connection)
            )
            self._send_api_success({"id": identity, "peaks": peaks})
        except ApiError as error:
            self._send_api_error(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
        except Exception as error:
            self._computer_response_failed("waveform", error, False)

    def _handle_computer_media(self, method: str, token: str, query: str, *, hls=False) -> None:
        response_started = False
        try:
            action = re.fullmatch(r"([0-9a-f]{64})/(release|keep)", token)
            if action and method == "POST" and not query and (not hls or action[2] == "release"):
                validate_control_origin(self.headers, self.server.server_port, required=True)
                validate_token(self.headers, SESSION_TOKEN)
                # A beacon may include a body. Close after replying to discard it.
                self.close_connection = True
                if action[2] == "keep":
                    COMPUTER_MEDIA.keep(action[1])
                else:
                    COMPUTER_MEDIA.release(action[1], hls=hls)
                self.send_response(HTTPStatus.NO_CONTENT)
                self.send_header("Cache-Control", "no-store")
                self._send_upstream_safety_headers()
                self.send_header("X-Request-ID", self.request_id)
                return self.end_headers()
            validate_control_origin(self.headers, self.server.server_port, required=False)
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Media supports GET and HEAD only.")
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "Media does not accept query parameters.")
            ranges = self.headers.get_all("Range", []) if method == "GET" else []
            if any(not value.isascii() for value in ranges):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_RANGE", "Media byte range is invalid.")
            options = {"hls": True, "head": method == "HEAD",
                       "client_gone": lambda: client_went_away(self.connection)} if hls else {}
            if not hls and ranges and self.headers.get_all("X-Computer-Start") == ["1"]:
                options["start"] = True
            with COMPUTER_MEDIA.open(COMPUTER_FOLDERS, token, **options) as (handle, size, mime):
                status, start, length = media_range([] if hls else ranges, size)
                if start:
                    handle.seek(start)
                self.send_response(status)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(length))
                self.send_header("Accept-Ranges", "bytes")
                if status == HTTPStatus.PARTIAL_CONTENT:
                    self.send_header("Content-Range", f"bytes {start}-{start + length - 1}/{size}")
                if status == HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE:
                    self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Cache-Control", "no-store")
                self._send_upstream_safety_headers()
                self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
                response_started = True
                self.end_headers()
                if method == "GET":
                    remaining = length
                    while remaining:
                        wanted = min(remaining, MEDIA_CHUNK_SIZE)
                        chunk = handle.read(wanted)
                        if chunk:
                            self.wfile.write(chunk)
                            remaining -= len(chunk)
                        if len(chunk) < wanted:
                            self._abort_relay_response()
                            break
        except ApiError as error:
            self._send_api_error(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
        except OSError:
            if response_started:
                self._abort_relay_response()
            else:
                self._send_api_error(ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_MEDIA_UNAVAILABLE",
                                              "The file could not be read.", retryable=True))
        except Exception as error:
            self._computer_response_failed("media", error, response_started)

    def _computer_response_failed(self, resource: str, error: Exception, response_started: bool) -> None:
        self.log_message("computer %s failure type=%s", resource, type(error).__name__)
        if response_started:
            self._abort_relay_response()
            return
        self.close_connection = True
        self._headers_buffer = []
        self._send_api_error(ApiError(HTTPStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
                                      "The request could not be completed."))

    def _handle_station_image(self, method: str, picture_id: str, query: str) -> None:
        """One of the user's station pictures, by the id the folder listing gave.

        Checked like other GET routes (session token, and the Origin when one is
        sent). The id only selects an entry of the last folder scan; no part of
        the request is ever used as a path."""
        try:
            if query:
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED",
                               "Station pictures do not accept query parameters.")
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED",
                               "Station pictures support GET and HEAD only.")
            validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN)
            validators = list(self.headers.get_all("If-None-Match", []))
            if len(validators) > 1:
                raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "If-None-Match must appear at most once.")
            validator = validators[0].strip() if validators else ""
            if validator and (len(validator) > 1024 or re.search(r"[\r\n\0]", validator)):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Picture cache validator is invalid.")
            if not STATION_IMAGE_SLOTS.acquire(timeout=1.5):
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "STATION_IMAGES_BUSY",
                               "Station pictures are busy.", retryable=True)
            try:
                data, content_type, etag = STATION_IMAGES.read(picture_id)
            finally:
                STATION_IMAGE_SLOTS.release()
            status = HTTPStatus.NOT_MODIFIED if validator in {"*", etag} else HTTPStatus.OK
            self.send_response(status)
            if status == HTTPStatus.OK:
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(data)))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "private, max-age=60")
            self._send_upstream_safety_headers()
            self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
            self.end_headers()
            if status == HTTPStatus.OK and method != "HEAD":
                self.wfile.write(data)
                self.wfile.flush()
        except ApiError as error:
            return self._send_api_error(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
            return None
        except Exception as error:
            self.log_message("station picture failure type=%s", type(error).__name__)
            return self._send_api_error(ApiError(
                HTTPStatus.INTERNAL_SERVER_ERROR, "STATION_IMAGE_FAILED",
                "The station picture could not be read.", retryable=True,
            ))

    def _handle_asset_relay(self, method: str, token: str) -> None:
        try:
            validate_control_origin(self.headers, self.server.server_port, required=False)
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Artwork relay supports GET and HEAD only.")
            ranges = list(self.headers.get_all("Range", []))
            validators = list(self.headers.get_all("If-None-Match", []))
            if_ranges = list(self.headers.get_all("If-Range", []))
            if len(ranges) > 1 or len(validators) > 1 or len(if_ranges) > 1:
                raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "Artwork request headers must appear at most once.")
            range_value = ranges[0].strip() if ranges else ""
            validator = validators[0].strip() if validators else ""
            if_range = if_ranges[0].strip() if if_ranges else ""
            if range_value and (
                len(range_value) > 128 or not re.fullmatch(r"bytes=(?:\d+-\d*|-\d+)", range_value)
            ):
                raise ApiError(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "INVALID_RANGE", "Artwork byte range is invalid.")
            if validator and (len(validator) > 1024 or re.search(r"[\r\n\0]", validator)):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Artwork cache validator is invalid.")
            if if_range and (len(if_range) > 1024 or re.search(r"[\r\n\0]", if_range)):
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Artwork range validator is invalid.")
            if not ASSET_SLOTS.acquire(blocking=False):
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_RELAY_BUSY", "Artwork relay is busy.", retryable=True)
            try:
                blob = ASSET_REGISTRY.read(token)
            finally:
                ASSET_SLOTS.release()
            if validator in {"*", blob.etag}:
                self.send_response(HTTPStatus.NOT_MODIFIED)
                self.send_header("ETag", blob.etag)
                self.send_header("Cache-Control", "private, max-age=300")
                self._send_upstream_safety_headers()
                self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
                self.end_headers()
                return None
            data = blob.data
            status = HTTPStatus.OK
            start = 0
            end = len(data) - 1
            if range_value and if_range and if_range != blob.etag:
                range_value = ""
            if range_value:
                spec = range_value.removeprefix("bytes=")
                first, last = spec.split("-", 1)
                if first:
                    start = int(first)
                    end = int(last) if last else end
                else:
                    suffix = int(last)
                    if suffix <= 0:
                        raise ApiError(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "INVALID_RANGE", "Artwork byte range is invalid.")
                    start = max(0, len(data) - suffix)
                if start >= len(data) or end < start:
                    raise ApiError(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "INVALID_RANGE", "Artwork byte range is outside the image.")
                end = min(end, len(data) - 1)
                data = data[start:end + 1]
                status = HTTPStatus.PARTIAL_CONTENT
            self.send_response(status)
            self.send_header("Content-Type", blob.content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Accept-Ranges", "bytes")
            if status == HTTPStatus.PARTIAL_CONTENT:
                self.send_header("Content-Range", f"bytes {start}-{end}/{len(blob.data)}")
            self.send_header("ETag", blob.etag)
            self.send_header("Cache-Control", "private, max-age=300")
            self._send_upstream_safety_headers()
            self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
            self.end_headers()
            if method != "HEAD":
                self.wfile.write(data)
                self.wfile.flush()
        except (ApiError, MediaError) as error:
            return self._send_api_error(error)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
            return None
        except Exception as error:
            self.log_message("asset relay failure type=%s", type(error).__name__)
            return self._send_api_error(ApiError(
                HTTPStatus.BAD_GATEWAY,
                "ASSET_RELAY_FAILED",
                "Artwork relay could not complete the request.",
                retryable=True,
            ))

    def _handle_media_relay(self, method: str, token: str, *, dash_query: str | None = None) -> None:
        response_started = False
        try:
            validate_control_origin(self.headers, self.server.server_port, required=False)
            if method not in {"GET", "HEAD"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Media relay supports GET and HEAD only.")
            ranges = list(self.headers.get_all("Range", []))
            if len(ranges) > 1:
                raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "Range must appear at most once.")
            range_value = ranges[0].strip() if ranges else ""
            if range_value and not re.fullmatch(r"bytes=(?:\d+-\d*|-\d+)", range_value):
                raise ApiError(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "INVALID_RANGE", "Media byte range is invalid.")
            registration = (
                MEDIA_REGISTRY.expand_dash_template(token, dash_query)
                if dash_query is not None else MEDIA_REGISTRY.get(token)
            )
            manifest_probe = registration.media_type in {"hls", "dash"} and range_value == "bytes=0-"
            if registration.media_type in {"hls", "dash"} and range_value and not manifest_probe:
                code = "HLS_RANGE_REJECTED" if registration.media_type == "hls" else "DASH_RANGE_REJECTED"
                raise ApiError(
                    HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
                    code,
                    "Streaming manifests do not accept byte ranges.",
                )
            if not RELAY_SLOTS.acquire(timeout=1.5):
                raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "RELAY_BUSY", "Media relay is busy.", retryable=True)
            playing_audio = (
                method == "GET" and dash_query is None and registration.media_type == "audio"
                and registration.delivery in {"live", "unknown"} and registration.token == registration.root_token
                and not registration.capture
            )
            try:
                if playing_audio:
                    MEDIA_REGISTRY.begin_playing_relay(registration.token)
                headers = dict(registration.headers)
                if range_value and not manifest_probe:
                    headers["Range"] = range_value
                upstream, metaint = open_relay_upstream(
                    registration, method, headers,
                    ask_icy=wants_icy_metadata(
                        registration, method, dash=dash_query is not None, range_value=range_value,
                    ),
                )
                try:
                    upstream_type = validated_upstream_content_type(
                        upstream.response.getheader("Content-Type", "application/octet-stream"),
                    )
                    content_type_lower = upstream_type.lower()
                    is_hls = registration.media_type == "hls" or "mpegurl" in content_type_lower
                    is_dash = registration.media_type == "dash" or "dash+xml" in content_type_lower
                    is_manifest = is_hls or is_dash
                    if not is_manifest:
                        note_stream_facts(registration, method, upstream.response, dash=dash_query is not None)
                    if is_manifest and method == "GET" and 200 <= upstream.response.status < 300:
                        encoding = (upstream.response.getheader("Content-Encoding") or "identity").lower()
                        if encoding != "identity":
                            raise ApiError(
                                HTTPStatus.BAD_GATEWAY,
                                "MANIFEST_ENCODING_UNSUPPORTED",
                                "Streaming manifest used an unsupported content encoding.",
                            )
                        manifest = upstream.response.read(MAX_MANIFEST_BYTES + 1)
                        if len(manifest) > MAX_MANIFEST_BYTES:
                            raise ApiError(HTTPStatus.BAD_GATEWAY, "MANIFEST_TOO_LARGE", "Streaming manifest is too large.")
                        try:
                            text = manifest.decode("utf-8-sig")
                        except UnicodeDecodeError:
                            raise ApiError(HTTPStatus.BAD_GATEWAY, "INVALID_MANIFEST", "Streaming manifest is not UTF-8.") from None
                        if is_dash:
                            rewritten = rewrite_dash_manifest(
                                text, upstream.url, registration, MEDIA_REGISTRY,
                            )
                            rewritten_type = "application/dash+xml"
                        else:
                            rewritten = rewrite_hls_manifest(
                                text, upstream.url, registration, MEDIA_REGISTRY,
                            ).encode("utf-8")
                            rewritten_type = "application/vnd.apple.mpegurl"
                        return self._send_relay_headers(
                            upstream.response.status,
                            rewritten_type,
                            len(rewritten),
                            body=rewritten,
                        )
                    content_type = safe_upstream_content_type(upstream_type)
                    if metaint is not None and not is_manifest:
                        # The stripped body is shorter than upstream's and its byte
                        # offsets differ, so no Content-Length, Content-Range,
                        # Accept-Ranges or validators; no icy-* header is ever
                        # forwarded (icy-metaint would announce blocks that are
                        # gone). The connection close ends the body.
                        self.send_response(HTTPStatus.OK)
                        self.send_header("Content-Type", content_type)
                        self._send_upstream_safety_headers()
                        self.send_header("Cache-Control", "no-store")
                        self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
                        self.send_header("Connection", "close")
                        self.close_connection = True
                        self.end_headers()
                        response_started = True
                        stripper = IcyStripper(metaint, stream_title_recorder(registration, upstream.response))
                        aligner = relay_frame_aligner(
                            registration, method, upstream.response,
                            dash=dash_query is not None, range_value=range_value,
                        )
                        self._copy_relay_body(upstream, available=True, aligner=aligner, stripper=stripper)
                        return None
                    self.send_response(upstream.response.status)
                    self.send_header("Content-Type", content_type)
                    self._send_upstream_safety_headers()
                    for name in ("Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag", "Content-Encoding"):
                        value = upstream.response.getheader(name)
                        if value and len(value) <= 2048 and not re.search(r"[\r\n\0]", value):
                            self.send_header(name, value)
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
                    if not upstream.response.getheader("Content-Length"):
                        self.send_header("Connection", "close")
                        self.close_connection = True
                    self.end_headers()
                    response_started = True
                    if method == "HEAD":
                        return None
                    aligner = relay_frame_aligner(
                        registration, method, upstream.response,
                        dash=dash_query is not None, range_value=range_value,
                    )
                    # Live audio needs its first bytes without a full 64 KiB read.
                    available = playing_audio and not is_manifest and 200 <= upstream.response.status < 300
                    self._copy_relay_body(upstream, available=available, aligner=aligner)
                    return None
                finally:
                    upstream.close()
            finally:
                if playing_audio:
                    MEDIA_REGISTRY.end_playing_relay(registration.token)
                RELAY_SLOTS.release()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            self._abort_relay_response()
            return None
        except socket.timeout:
            if response_started:
                self._abort_relay_response()
                return None
            return self._send_api_error(ApiError(
                HTTPStatus.GATEWAY_TIMEOUT,
                "MEDIA_IDLE_TIMEOUT",
                "Media source stopped responding.",
                retryable=True,
            ))
        except MediaError as error:
            if response_started:
                self._abort_relay_response()
                return None
            return self._send_api_error(error)
        except ApiError as error:
            if response_started:
                self._abort_relay_response()
                return None
            return self._send_api_error(error)
        except Exception as error:
            if response_started:
                self._abort_relay_response()
                return None
            self.log_message("relay failure type=%s", type(error).__name__)
            return self._send_api_error(ApiError(
                HTTPStatus.BAD_GATEWAY, "RELAY_FAILED", "Media relay could not complete the request.", retryable=True
            ))

    def _abort_relay_response(self) -> None:
        self.close_connection = True
        try:
            self.connection.shutdown(socket.SHUT_WR)
        except OSError:
            pass

    def _copy_relay_body(self, upstream, *, available: bool, aligner=None, stripper=None) -> None:
        def write(chunk: bytes) -> None:
            if chunk:
                self.wfile.write(chunk)
                self.wfile.flush()

        chunks = upstream.iter_available if available else upstream.iter_chunks
        if aligner is not None:
            upstream.set_read_deadline(aligner.time_left, lambda: write(aligner.finish()))
        for chunk in chunks(chunk_size=RELAY_CHUNK_SIZE):
            if stripper is not None:
                chunk = stripper.feed(chunk)
            if aligner is not None and chunk:
                chunk = aligner.feed(chunk)
            write(chunk)
        if aligner is not None:
            write(aligner.finish())

    def _send_upstream_safety_headers(self) -> None:
        self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")

    def _send_relay_headers(
        self,
        status: int,
        content_type: str,
        content_length: int,
        *,
        body: bytes | None = None,
    ) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(content_length))
        self._send_upstream_safety_headers()
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Request-ID", getattr(self, "request_id", new_request_id()))
        self.end_headers()
        if body is not None and getattr(self, "command", "") != "HEAD":
            self.wfile.write(body)
            self.wfile.flush()

    def _handle_browser_action(self, body: dict) -> dict:
        action = str(body.get("action") or "").strip().lower()
        try:
            if action == "navigate":
                return BROWSER_HOST.navigate(str(body.get("url") or ""))
            if action == "back":
                return BROWSER_HOST.go_back()
            if action == "forward":
                return BROWSER_HOST.go_forward()
            if action == "reload":
                return BROWSER_HOST.reload()
            if action == "stop":
                return BROWSER_HOST.stop()
            if action == "mute":
                return BROWSER_HOST.set_muted(bool(body.get("muted")))
            if action == "volume":
                return BROWSER_HOST.set_volume(body.get("volume"), cmd_seq=body.get("seq"))
            if action == "adblock":
                return BROWSER_HOST.set_adblock(bool(body.get("enabled", True)))
            if action == "bounds":
                def _num(key: str) -> float:
                    val = body.get(key, 0)
                    if type(val) is bool:
                        raise ValueError(f"Invalid bounds value for {key}.")
                    num = float(0 if val is None else val)
                    if not math.isfinite(num):
                        raise ValueError(f"Non-finite bounds value for {key}.")
                    return num

                return BROWSER_HOST.set_bounds(
                    _num("left"),
                    _num("top"),
                    _num("width"),
                    _num("height"),
                    _num("viewport_w"),
                    _num("viewport_h"),
                    bool(body.get("visible", False)),
                )
            if action == "pause_media":
                return BROWSER_HOST.pause_media(auto_mute_fallback=bool(body.get("auto_mute_fallback", True)))
            if action == "toggle_play":
                raw_play = body.get("play")
                return BROWSER_HOST.toggle_play(play=None if raw_play is None else bool(raw_play))
            if action == "eq":
                return BROWSER_HOST.set_eq(body.get("curve"))
            if action == "inspect":
                return {"page": BROWSER_HOST.inspect_page(), "state": BROWSER_HOST.state()}
            if action == "collect":
                return {"collected": BROWSER_HOST.collect_links(), "state": BROWSER_HOST.state()}
            if action == "capture_preview":
                return {"preview": BROWSER_HOST.capture_preview(), "state": BROWSER_HOST.state()}
            if action == "clear_cookies":
                return BROWSER_HOST.clear_cookies()
        except (ValueError, TypeError) as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_ACTION", str(error)) from error
        except TimeoutError as error:
            raise ApiError(HTTPStatus.GATEWAY_TIMEOUT, "BROWSER_TIMEOUT", str(error), retryable=True) from error
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_ACTION", "Unknown browser action.")

    def _handle_browser_preview_artwork(self, body: dict) -> dict:
        if not isinstance(body, dict) or not set(body).issubset({"url", "item_id"}):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", "Preview artwork requires url and item_id.")
        raw_url = str(body.get("url") or "").strip()
        item_id = str(body.get("item_id") or "").strip() or "browser-preview"
        if len(item_id) > 512:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", "Preview item ID is too long.")
        try:
            clean_url = normalize_web_url(raw_url)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", str(error)) from error

        save_caches = bool(load_cache_policy(RUNTIME_PATHS.state_root).get("save_caches", True))
        direct_art = youtube_thumbnail_url(clean_url)
        if direct_art:
            try:
                registration = ASSET_REGISTRY.register({
                    "url": direct_art,
                    "source_id": "browser",
                    "item_id": item_id,
                })
                relay_url = registration.public_data()["relay_url"]
                return {"relay_url": relay_url, "artwork_url": direct_art}
            except Exception:
                return {"relay_url": "", "artwork_url": ""}

        cached = WEB_PREVIEW_CACHE.get(clean_url) if save_caches else None
        if cached is not None:
            if not cached:
                return {"relay_url": "", "artwork_url": ""}
            try:
                registration = ASSET_REGISTRY.register({
                    "url": cached,
                    "source_id": "browser",
                    "item_id": item_id,
                })
                relay_url = registration.public_data()["relay_url"]
                return {"relay_url": relay_url, "artwork_url": cached}
            except Exception:
                return {"relay_url": "", "artwork_url": ""}

        candidates = _fetch_web_page_artwork_candidates(clean_url, cancel=CATALOG_SERVICE._cancel)[:5]
        for cand in candidates:
            acquired = ASSET_SLOTS.acquire(timeout=2.0)
            if not acquired:
                break
            try:
                registration = ASSET_REGISTRY.register({
                    "url": cand,
                    "source_id": "browser",
                    "item_id": item_id,
                })
                ASSET_REGISTRY.read(registration.token)
                relay_url = registration.public_data()["relay_url"]
                WEB_PREVIEW_CACHE.set(clean_url, cand, save_caches=save_caches)
                return {"relay_url": relay_url, "artwork_url": cand}
            except Exception:
                continue
            finally:
                ASSET_SLOTS.release()

        WEB_PREVIEW_CACHE.set(clean_url, "", save_caches=save_caches)
        return {"relay_url": "", "artwork_url": ""}

    def _send_api_success(self, data, status: HTTPStatus = HTTPStatus.OK, *, compress: bool = False) -> None:
        self._send_json(success_envelope(data, getattr(self, "request_id", new_request_id())),
                        status=status, compress=compress)

    def _send_api_error(self, error: ApiError) -> None:
        # Header/auth/size failures may occur before a request body is read.
        # Closing prevents unread bytes from becoming a second request on the
        # persistent HTTP/1.1 connection.
        if getattr(self, "command", "") not in {"GET", "HEAD"}:
            self.close_connection = True
        retry_after = getattr(error, "retry_after", None)
        response_headers = (
            {"Retry-After": str(retry_after)}
            if isinstance(retry_after, int) and 0 <= retry_after <= 24 * 60 * 60
            else None
        )
        self._send_json(
            error_envelope(error, getattr(self, "request_id", new_request_id())),
            status=HTTPStatus(error.status),
            response_headers=response_headers,
        )

    def _send_json(
        self,
        payload: dict,
        status: HTTPStatus = HTTPStatus.OK,
        *,
        response_headers: dict[str, str] | None = None,
        compress: bool = False,
    ) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        gzipped = compress and self._client_accepts_gzip(self.headers.get_all("Accept-Encoding", []))
        if gzipped:
            body = gzip.compress(body, compresslevel=3, mtime=0)
        self._send_json_body((body,), status, getattr(self, "request_id", None) or new_request_id(),
                             response_headers=response_headers, compress=compress, gzipped=gzipped)

    def _send_json_body(self, body, status, request_id, *, response_headers=None, compress=False, gzipped=False):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(sum(map(len, body))))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Request-ID", request_id)
        if compress:
            self.send_header("Vary", "Accept-Encoding")
        if gzipped:
            self.send_header("Content-Encoding", "gzip")
        for name, value in (response_headers or {}).items():
            if name == "Retry-After" and value.isdecimal():
                self.send_header(name, value)
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if getattr(self, "command", "") != "HEAD":
            for chunk in body:
                self.wfile.write(chunk)
            self.wfile.flush()

    def _handle_proxy(self, method: str, query: str) -> None:
        try:
            validate_control_origin(self.headers, self.server.server_port, required=(method == "POST"))
            if method not in {"GET", "POST"}:
                raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Metadata proxy supports GET and POST only.")
            if not isinstance(query, str) or len(query) > 16_384:
                raise ApiError(HTTPStatus.REQUEST_URI_TOO_LONG, "QUERY_TOO_LARGE", "Metadata proxy query is too large.")
            try:
                qs = urllib.parse.parse_qs(query, keep_blank_values=True, strict_parsing=True, max_num_fields=1)
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PROXY_QUERY", "Metadata proxy query is invalid.") from None
            if set(qs) != {"url"} or len(qs["url"]) != 1 or not qs["url"][0]:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PROXY_QUERY", "Metadata proxy requires one URL.")
            url = qs["url"][0]
            target = urllib.parse.urlsplit(url)
            host = (target.hostname or "").lower()
            if target.scheme != "https" or not is_allowed_host(host):
                raise ApiError(HTTPStatus.FORBIDDEN, "PROXY_TARGET_REJECTED", "Metadata proxy target is not approved.")

            body = None
            headers = {"User-Agent": USER_AGENT, "Accept": "application/json, text/plain, */*"}
            if method == "POST":
                transfer_values = self.headers.get_all("Transfer-Encoding", [])
                length_values = self.headers.get_all("Content-Length", [])
                if transfer_values:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "CHUNKED_BODY_REJECTED", "Chunked proxy requests are not supported.")
                if len(length_values) > 1:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "Content-Length must appear at most once.")
                raw_length = length_values[0] if length_values else "0"
                if not raw_length.isascii() or not raw_length.isdecimal():
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_CONTENT_LENGTH", "Content-Length is invalid.")
                length = int(raw_length)
                if length > 64 * 1024:
                    raise ApiError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "BODY_TOO_LARGE", "Metadata proxy body is too large.")
                body = self.rfile.read(length)
                if len(body) != length:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INCOMPLETE_BODY", "Metadata proxy body was incomplete.")
                content_type = self.headers.get("Content-Type")
                if content_type and len(content_type) <= 256 and not re.search(r"[\r\n\0]", content_type):
                    headers["Content-Type"] = content_type

            # Metadata only: when the client says it takes gzip, ask for gzip
            # and pass a gzip body on unchanged (the page's browser decodes it
            # and bounds the decoded size). Otherwise ask for identity.
            client_gzip = self._client_accepts_gzip(self.headers.get_all("Accept-Encoding", []))
            cache_url = ""
            if method == "GET" and is_cacheable_proxy_url(url):
                policy = load_cache_policy(RUNTIME_PATHS.state_root)
                save_caches = bool(policy.get("save_caches", True))
                refresh_hours = int(policy.get("catalog_refresh_hours", 6))
                if save_caches:
                    cache_url = url
                    cached = PROXY_CATALOG_CACHE.get(url, refresh_hours=refresh_hours, save_caches=True)
                    if cached is not None:
                        if cached.stale:
                            PROXY_CATALOG_CACHE.schedule_revalidate(
                                url,
                                cached,
                                PROXY_CONNECTOR,
                                user_agent=USER_AGENT,
                                save_caches=True,
                            )
                        return self._send_cached_proxy(cached, client_gzip=client_gzip)
            upstream = PROXY_CONNECTOR.open(url, method=method, headers=headers, body=body, accept_gzip=client_gzip)
            if upstream.response.status == HTTPStatus.NOT_FOUND and self._is_expected_librivox_empty(target, upstream.response):
                upstream.close()
                return self._send_json({"books": []})
            encoding = self._proxy_content_encoding(upstream.response, allow_gzip=client_gzip)
            if encoding is None:
                upstream.close()
                raise ApiError(
                    HTTPStatus.BAD_GATEWAY, "PROXY_ENCODING_UNSUPPORTED", "Metadata source answered in an unsupported encoding."
                )
            return self._stream_upstream(
                upstream,
                upstream.response.status or 200,
                content_encoding=encoding,
                cache_url=cache_url,
            )
        except (ApiError, MediaError) as error:
            return self._send_api_error(error)
        except (TypeError, ValueError):
            return self._send_api_error(ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_PROXY_QUERY", "Metadata proxy query is invalid."
            ))

    @staticmethod
    def _is_expected_librivox_empty(target: urllib.parse.SplitResult, response) -> bool:
        host = (target.hostname or "").lower()
        return (
            response.status == HTTPStatus.NOT_FOUND
            and host in {"librivox.org", "www.librivox.org"}
            and target.path.rstrip("/") == "/api/feed/audiobooks"
        )

    @staticmethod
    def _client_accepts_gzip(values) -> bool:
        """True when the client's Accept-Encoding lists gzip without q=0.

        A plain token check: "*" does not count, and any q-value other than
        zero is ignored. An unreadable q-value counts as a refusal.
        """
        listed = False
        for value in values or ():
            if not isinstance(value, str) or len(value) > 1024:
                return False
            for token in value.split(","):
                name, _, params = token.partition(";")
                if name.strip().lower() != "gzip":
                    continue
                listed = True
                for param in params.split(";"):
                    key, _, raw = param.partition("=")
                    if key.strip().lower() != "q":
                        continue
                    try:
                        if not float(raw.strip()) > 0:
                            return False
                    except ValueError:
                        return False
        return listed

    @staticmethod
    def _proxy_content_encoding(response, *, allow_gzip: bool = True) -> str | None:
        """Empty string for an uncompressed body, "gzip" for gzip (only when
        allow_gzip), None otherwise."""
        headers = response.headers
        get_all = getattr(headers, "get_all", None)
        if callable(get_all):
            values = list(get_all("Content-Encoding") or [])
        else:
            values = [headers.get("Content-Encoding")]
        values = [value for value in values if value is not None]
        if not values:
            return ""
        if len(values) != 1 or not isinstance(values[0], str):
            return None
        value = values[0].strip().lower()
        if value in {"", "identity"}:
            return ""
        return "gzip" if value == "gzip" and allow_gzip else None

    def _send_cached_proxy(self, cached, *, client_gzip: bool) -> None:
        if client_gzip:
            payload = cached.gz_body
        else:
            try:
                payload = gzip.decompress(cached.gz_body)
            except OSError:
                return self.send_error(HTTPStatus.BAD_GATEWAY, "corrupt cache entry")
        self.send_response(cached.status)
        self.send_header("Content-Type", safe_upstream_content_type(cached.content_type))
        self._send_upstream_safety_headers()
        if client_gzip:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(payload)))
        for header_name, value in (cached.extra_headers or {}).items():
            if header_name == "Link" and value and not re.search(r"[\r\n\0]", value):
                self.send_header(header_name, value)
        self.send_header("X-WorldMedia-Cache", "stale" if cached.stale else "hit")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(payload)
            self.wfile.flush()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            self.close_connection = True

    def _stream_upstream(self, upstream, status: int, *, content_encoding: str = "", cache_url: str = "") -> None:
        try:
            response = getattr(upstream, "response", upstream)
            upstream_type = validated_upstream_content_type(
                response.headers.get("Content-Type", "application/octet-stream"),
            )
            content_type = safe_upstream_content_type(upstream_type)
            content_length = response.headers.get("Content-Length")
            valid_length = bool(content_length and content_length.isascii() and content_length.isdigit())
            if valid_length and int(content_length) > MAX_SIZE:
                self.close_connection = True
                return self.send_error(HTTPStatus.BAD_GATEWAY, "upstream response too large")

            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self._send_upstream_safety_headers()
            if content_encoding:
                # Compressed bytes pass through unchanged; Content-Length
                # below is the upstream's compressed length.
                self.send_header("Content-Encoding", content_encoding)
            if valid_length:
                self.send_header("Content-Length", content_length)
            else:
                self.send_header("Connection", "close")
            # Catalog pagination and scheduler backoff depend on these exact
            # passive headers. Never forward arbitrary upstream headers (for
            # example cookies, CORS policy, redirects, or active content).
            cached_extra: dict[str, str] = {}
            for header_name, max_length in (("Link", 16_384), ("Retry-After", 128)):
                value = response.headers.get(header_name)
                if (
                    isinstance(value, str)
                    and 0 < len(value) <= max_length
                    and not re.search(r"[\r\n\0]", value)
                ):
                    self.send_header(header_name, value)
                    if header_name == "Link":
                        cached_extra[header_name] = value
            self.send_header("Cache-Control", "no-store")
            self.end_headers()

            should_cache = bool(cache_url) and status == 200 and content_encoding in {"", "gzip"}
            capture = bytearray() if should_cache else None
            total = 0
            truncated = False
            while True:
                chunk = response.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_SIZE:
                    sys.stderr.write(f"[proxy] response > {MAX_SIZE} bytes; truncating\n")
                    self.close_connection = True
                    truncated = True
                    break
                if capture is not None:
                    if len(capture) + len(chunk) > MAX_PROXY_CACHE_RAW_BYTES:
                        capture = None
                    else:
                        capture.extend(chunk)
                try:
                    self.wfile.write(chunk)
                except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                    self.close_connection = True
                    return
            remaining = getattr(response, "length", None)
            if isinstance(remaining, int) and remaining > 0:
                self.close_connection = True
                truncated = True
            if capture is not None and not truncated and len(capture) > 0:
                gzip_ok = True
                if content_encoding == "gzip":
                    try:
                        zlib.decompress(bytes(capture), 16 + zlib.MAX_WBITS)
                    except zlib.error:
                        gzip_ok = False
                if gzip_ok:
                    PROXY_CATALOG_CACHE.store(
                        cache_url,
                        status=status,
                        content_type=content_type,
                        etag=response.headers.get("ETag", ""),
                        last_modified=response.headers.get("Last-Modified", ""),
                        extra_headers=cached_extra,
                        body=bytes(capture),
                        is_gzipped=(content_encoding == "gzip"),
                        save_caches=True,
                    )
        finally:
            try:
                upstream.close()
            except Exception:
                pass


class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    """The local server. On Windows SO_REUSEADDR lets a second program listen
    on a port that is already in use, and connections then go to either one
    (two World Media copies, or one still closing, would split the page's
    requests between them). There the port is taken exclusively instead; a
    port left in TIME_WAIT by a closed copy can still be taken again."""

    daemon_threads = True
    allow_reuse_address = os.name != "nt"
    request_queue_size = 128

    def server_bind(self) -> None:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


WorldMediaHandler.protocol_version = "HTTP/1.1"


def main() -> int:
    if not ROOT.is_dir():
        sys.stderr.write(f"[server] frontend dir not found: {ROOT}\n")
        return 2
    if not (ROOT / "index.html").is_file():
        sys.stderr.write(f"[server] {ROOT / 'index.html'} missing\n")
        return 2

    bind_host = os.environ.get("WORLDMEDIA_BIND", "127.0.0.1").strip() or "127.0.0.1"
    is_loopback = bind_host.lower() == "localhost"
    if not is_loopback:
        try:
            import ipaddress
            is_loopback = ipaddress.ip_address(bind_host).is_loopback
        except ValueError:
            is_loopback = False
    if not is_loopback:
        sys.stderr.write(f"[server] refusing non-loopback WORLDMEDIA_BIND: {bind_host!r}\n")
        return 2
    server = ThreadingServer((bind_host, PORT), WorldMediaHandler)
    sys.stderr.write(f"[server] World Media listening on http://{bind_host}:{PORT}/ (frontend={ROOT})\n")
    sys.stderr.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.stderr.write("[server] shutting down\n")
    finally:
        shutdown_services(timeout=5.0)
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
