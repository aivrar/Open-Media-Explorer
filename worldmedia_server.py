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
import os
import re
import socket
import socketserver
import sys
import threading
import time
import urllib.parse
import zlib
from collections import deque
from http import HTTPStatus
from pathlib import Path
from typing import Callable

# Imports written `NAME as NAME` are not used here: worldmedia_routes_*.py read
# them as server.NAME at call time, so tests can patch them on this module.
from worldmedia_backup import create_backup as create_backup
from worldmedia_browser import NativeBrowserHost
from worldmedia_browser_filters import BrowserFilterStore, MAX_CUSTOM_BYTES, MAX_LIST_BYTES
from worldmedia_browser_store import (
    BrowserBookmarkStore,
    extract_page_artwork_candidates,
    normalize_web_url as normalize_web_url,
    origin_artwork_fallbacks,
    youtube_thumbnail_url as youtube_thumbnail_url,
)
from worldmedia_cache_policy import (
    cache_stats as cache_stats,
    load_cache_policy,
    prune_caches,
    save_cache_policy as save_cache_policy,
)
from worldmedia_proxy_cache import (
    MAX_PROXY_CACHE_RAW_BYTES as MAX_PROXY_CACHE_RAW_BYTES,
    ProxyCatalogCache,
    WebPreviewCache,
    is_cacheable_proxy_url as is_cacheable_proxy_url,
)
from worldmedia_catalog import AssetRegistry, CatalogService, FIXED_METADATA_HOSTS
from worldmedia_computer import COMPUTER_FOLDERS_FILENAME, ComputerFolders
from worldmedia_computer_art import ART_ROUTE as COMPUTER_ART_ROUTE, ComputerArt, find_art_ffmpeg
from worldmedia_book_extras import (
    BOOK_EXTRA_ROUTE as COMPUTER_BOOK_EXTRA_ROUTE,
    BookExtrasService,
    MAX_UPLOAD_BODY_BYTES as BOOK_EXTRA_UPLOAD_BODY_LIMIT,
)
from worldmedia_computer_waveform import WAVEFORM_ROUTE as COMPUTER_WAVEFORM_ROUTE, ComputerWaveform
from worldmedia_computer_precache import ComputerPrecache
from worldmedia_computer_convert import ComputerConvert
from worldmedia_computer_video import HLS_ROUTE, ComputerVideo
from worldmedia_computer_media import (
    MEDIA_CHUNK_SIZE as MEDIA_CHUNK_SIZE,
    MEDIA_ROUTE as COMPUTER_MEDIA_ROUTE,
    ComputerMedia,
    media_range as media_range,
)
from worldmedia_computer_subtitles import SUBTITLE_ROUTE, serve_subtitle
from worldmedia_downloads import DownloadError, DownloadService
from worldmedia_ffmpeg import FfmpegError, FfmpegService
from worldmedia_mpv import MpvError, MpvManager
from worldmedia_mpv_host import MpvVideoHost
from worldmedia_mpv_player import MpvPlayerError
from worldmedia_power import PowerController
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
    MP3_CONTENT_TYPES,
    Mp3Aligner,
    ICY_REQUEST_HEADER,
    IcyStripper as IcyStripper,
    RefusedIcyHosts,
    clean_stream_title,
    parse_metaint,
    parse_stream_title,
)
from worldmedia_media import (
    MEDIA_RELAY_SUFFIX_PATTERN,
    MAX_MANIFEST_BYTES as MAX_MANIFEST_BYTES,
    RELAY_CHUNK_SIZE as RELAY_CHUNK_SIZE,
    MediaError,
    MediaProtocolError,
    MediaRegistration,
    MediaRegistry,
    SafeConnector,
    Upstream,
    rewrite_dash_manifest as rewrite_dash_manifest,
    rewrite_hls_manifest as rewrite_hls_manifest,
)
from worldmedia_models3d import MODELS3D_FILE_PREFIX, handle_models3d_route, models3d_dir
from worldmedia_models3d_packs import (
    MODELS3D_PACKS_FILES_PREFIX,
    MODELS3D_PACKS_MANIFEST_ROUTE,
    MODELS3D_PACKS_PREFIX,
    Model3dPackManager,
    handle_models3d_packs_route,
    models3d_packs_dir,
)
from worldmedia_recording import RecordingError, RecordingService, normalize_recording_eq as normalize_recording_eq
from worldmedia_stream_probe import client_went_away, probe_pair as probe_pair
from worldmedia_stream_title import peek_stream_title as peek_stream_title
from worldmedia_processor import PROCESSOR_USE
from worldmedia_packs import IMPORT_BODY_LIMIT as PACK_IMPORT_BODY_LIMIT
from worldmedia_playlists import PlaylistStore, validate_stream_addresses as validate_stream_addresses
from worldmedia_playlist_export import (
    EXPORT_BODY_LIMIT as PLAYLIST_EXPORT_BODY_LIMIT,
    export_library_playlist as export_library_playlist,
)
from worldmedia_station_images import MAX_SAVE_BODY_BYTES as STATION_IMAGE_SAVE_BODY_LIMIT
from worldmedia_station_images import StationImages, decode_picture_data as decode_picture_data
from worldmedia_songlog import (
    MAX_BODY_BYTES as SONG_LOG_BODY_LIMIT,
    export_song_log as export_song_log,
    load_song_log as load_song_log,
    save_song_log as save_song_log,
)
from worldmedia_starred import (
    MAX_BODY_BYTES as STARRED_SONGS_BODY_LIMIT,
    export_starred_songs as export_starred_songs,
    load_starred_songs as load_starred_songs,
    save_starred_songs as save_starred_songs,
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
    validate_token as validate_token,
)
from worldmedia_updates import (
    SelfUpdateError,
    SelfUpdater,
    UpdateCheckError,
    check_latest_release,
    cleanup_old_update_artifacts,
)

import worldmedia_routes_browser as routes_browser
import worldmedia_routes_capture as routes_capture
import worldmedia_routes_catalog as routes_catalog
import worldmedia_shaders as shaders
import worldmedia_shaders_packs as shaders_packs
import worldmedia_clips as clips
import worldmedia_clips_packs as clips_packs
from worldmedia_clips_packs import ClipPackManager, clips_packs_dir
import worldmedia_routes_computer as routes_computer
import worldmedia_routes_mpv as routes_mpv

# Returned by a route module's handle_get/handle_post when the path is not one of its own.
ROUTE_NOT_HANDLED = object()

# Control routes by path prefix. Every other /api/v1 route (session, runtime,
# updates, processor use, profile preferences, media registrations) is answered
# by WorldMediaHandler._handle_control_api itself.
LOCAL_LIBRARY_PREFIXES = ("/api/v1/clips/", clips_packs.CLIPS_PACKS_PREFIX)
SHADER_ROUTE_PREFIXES = (shaders.SHADERS_PREFIX, shaders_packs.SHADERS_PACKS_PREFIX)
CONTROL_ROUTE_PREFIXES = (
    (shaders.SHADERS_PREFIX, shaders),
    (shaders_packs.SHADERS_PACKS_PREFIX, shaders_packs),
    ("/api/v1/browser/", routes_browser),
    ("/api/v1/mpv/", routes_mpv),
    ("/api/v1/computer/", routes_computer),
    ("/api/v1/clips/", clips),
    (clips_packs.CLIPS_PACKS_PREFIX, clips_packs),
    ("/api/v1/jobs", routes_capture),
    ("/api/v1/downloads/", routes_capture),
    ("/api/v1/ffmpeg/", routes_capture),
    ("/api/v1/tools/ffmpeg/", routes_capture),
    ("/api/v1/cache/", routes_catalog),
    ("/api/v1/catalog/", routes_catalog),
    ("/api/v1/assets/", routes_catalog),
    ("/api/v1/streams/", routes_catalog),
    ("/api/v1/playlists", routes_catalog),
    ("/api/v1/station-images", routes_catalog),
    ("/api/v1/song-log", routes_catalog),
    ("/api/v1/starred-songs", routes_catalog),
    ("/api/v1/packs/", routes_catalog),
    ("/api/v1/backup/", routes_catalog),
    ("/api/v1/updates/", routes_catalog),
)


def _control_routes_for(path: str):
    for prefix, routes in CONTROL_ROUTE_PREFIXES:
        if path.startswith(prefix):
            return routes
    return None


def _server_module():
    """This module as route code sees it (also when run as __main__)."""
    return sys.modules[__name__]


APP_NAME = "World Media"
APP_VERSION = "0.3.4"
BASE_DIR = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("WORLDMEDIA_FRONTEND", BASE_DIR / "frontend")).resolve()
PORT = int(os.environ.get("WORLDMEDIA_PORT") or os.environ.get("WORLDMEDIA_WINDOWS_PORT") or DEFAULT_SERVER_PORT)
USER_AGENT = "WorldMediaWindows/0.3.4 (https://github.com/aivrar/Open-Media-Explorer)"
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
        "www.wikidata.org",
        "itunes.apple.com",
        "api.deezer.com",
        "librivox.org",
        "www.librivox.org",
        "api.polyhaven.com",
        "dl.polyhaven.org",
        "dl.polyhaven.com",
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


def _save_caches() -> bool:
    # The user's Storage switch; read on each write so turning it off takes effect at once.
    return bool(load_cache_policy(RUNTIME_PATHS.state_root).get("save_caches", True))


ASSET_REGISTRY = AssetRegistry(RUNTIME_PATHS.state_root / "cache", cache_enabled=_save_caches)
FFMPEG_SERVICE = FfmpegService(RUNTIME_PATHS)
COMPUTER_FOLDERS = ComputerFolders(
    RUNTIME_PATHS.state_root / "state" / COMPUTER_FOLDERS_FILENAME,
    ffprobe=lambda refresh: FFMPEG_SERVICE.status(refresh=refresh).ffprobe_path,
)
COMPUTER_ART = ComputerArt(RUNTIME_PATHS.state_root / "cache" / "computer-art",
                           ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths),
                           cache_enabled=_save_caches)
BOOK_EXTRAS = BookExtrasService(RUNTIME_PATHS.state_root)
COMPUTER_WAVEFORM = ComputerWaveform(ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths),
                                     cache=RUNTIME_PATHS.state_root / "cache" / "computer-waveforms",
                                     cache_enabled=_save_caches)
MPV_MANAGER = MpvManager(RUNTIME_PATHS)
COMPUTER_PRECACHE = ComputerPrecache(
    COMPUTER_FOLDERS,
    COMPUTER_ART,
    COMPUTER_WAVEFORM,
    cache_enabled=_save_caches,
    ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths),
    mpv=MPV_MANAGER,
    mpv_destination="portable" if RUNTIME_PATHS.state_root.is_relative_to(RUNTIME_PATHS.portable_root) else "user",
    state_path=RUNTIME_PATHS.state_root / "precache_state.json",
)
COMPUTER_MEDIA = ComputerMedia(
    ComputerConvert(RUNTIME_PATHS.state_root / "cache" / "computer-convert",
                    ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths)),
    video=ComputerVideo(RUNTIME_PATHS.state_root / "cache" / "computer-video",
                        ffmpeg=lambda: find_art_ffmpeg(FFMPEG_SERVICE.paths)),
)
_COMPUTER_MEDIA_LOG_PATH = re.compile(r"(/api/v1/(?:computer/(?:media|hls)|clips(?:-packs)?/media)/)[^\s]*", re.IGNORECASE)
DOWNLOAD_SERVICE = DownloadService(MEDIA_REGISTRY, JOB_REGISTRY, RUNTIME_PATHS)
RECORDING_SERVICE = RecordingService(MEDIA_REGISTRY, JOB_REGISTRY, FFMPEG_SERVICE, RUNTIME_PATHS)
RELAY_SLOTS = threading.BoundedSemaphore(16)
ASSET_SLOTS = threading.BoundedSemaphore(16)
# The user's own station pictures (worldmedia_station_images.py).
STATION_IMAGES = StationImages(RUNTIME_PATHS.state_root)
STATION_IMAGE_SLOTS = threading.BoundedSemaphore(8)
# The user's own 3D models for the Visualizer (worldmedia_models3d.py, read only).
MODELS3D_DIR = models3d_dir(RUNTIME_PATHS.state_root)
CLIPS_DIR = clips.clips_dir(RUNTIME_PATHS.state_root)
CLIP_MEDIA = clips.ClipMedia()
SHADERS_DIR = shaders.shaders_dir(RUNTIME_PATHS.state_root)
SHADERS_PACKS_DIR = shaders_packs.shaders_packs_dir(RUNTIME_PATHS.state_root)
SHADERS_PACKS = shaders_packs.ShaderPackManager(lambda: SHADERS_PACKS_DIR, user_agent=USER_AGENT)
CLIPS_PACKS_DIR = clips_packs_dir(RUNTIME_PATHS.state_root)
CLIPS_PACKS = ClipPackManager(lambda: CLIPS_PACKS_DIR, user_agent=USER_AGENT)
# Hosts whose servers broke when asked for icy metadata; asked again after a while.
ICY_REFUSED_HOSTS = RefusedIcyHosts()
# Isolated Browser tab bookmarks and native WebView2 / WASAPI loopback host.
BROWSER_BOOKMARKS = BrowserBookmarkStore(RUNTIME_PATHS.state_root / "state" / "browser-bookmarks.json")
BROWSER_FILTERS = BrowserFilterStore(RUNTIME_PATHS.state_root / "state")
POWER_CONTROLLER = PowerController()
PROXY_CATALOG_CACHE = ProxyCatalogCache(RUNTIME_PATHS.state_root / "cache")
WEB_PREVIEW_CACHE = WebPreviewCache(RUNTIME_PATHS.state_root / "cache")
SELF_UPDATER = SelfUpdater(current_version=APP_VERSION, user_agent=USER_AGENT)
# Downloadable 3D model packs (worldmedia_models3d_packs.py). Stored separately
# from the user's own models3d/ folder so downloaded packs appear in Built-in.
# The folder is read on every use, so a patched MODELS3D_PACKS_DIR is followed.
MODELS3D_PACKS_DIR = models3d_packs_dir(RUNTIME_PATHS.state_root)
MODELS3D_PACKS = Model3dPackManager(lambda: MODELS3D_PACKS_DIR, user_agent=USER_AGENT)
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


# Optional embedded mpv. The panel is attached only in the native desktop window.
MPV_HOST = MpvVideoHost(MPV_MANAGER)
BROWSER_HOST = NativeBrowserHost(
    RUNTIME_PATHS.state_root / "webview2_browser_data",
    filters=BROWSER_FILTERS,
    on_visibility=MPV_HOST.set_browser_visible_on_ui,
)

CATALOG_BODY_LIMITS = {
    "/api/v1/browser/action": 16 * 1024,
    "/api/v1/browser/bookmarks/save": 16 * 1024,
    "/api/v1/browser/bookmarks/remove": 2 * 1024,
    "/api/v1/browser/bookmarks/reorder": 8 * 1024,
    "/api/v1/browser/bookmarks/restore-defaults": 1024,
    "/api/v1/browser/filters/add-url": 16 * 1024,
    # Allow for JSON-escaped line breaks, quotes and backslashes.
    "/api/v1/browser/filters/import-text": MAX_LIST_BYTES * 2 + 4096,
    "/api/v1/browser/filters/toggle": 1024,
    "/api/v1/browser/filters/refresh": 1024,
    "/api/v1/browser/filters/remove": 1024,
    "/api/v1/browser/filters/custom": MAX_CUSTOM_BYTES * 2 + 1024,
    "/api/v1/browser/preview-artwork": 4 * 1024,
    "/api/v1/mpv/install": 2 * 1024,
    "/api/v1/mpv/install/cancel": 1024,
    "/api/v1/mpv/uninstall": 2 * 1024,
    "/api/v1/mpv/player/load": 4 * 1024,
    "/api/v1/mpv/player/control": 4 * 1024,
    "/api/v1/system/power": 1024,
    "/api/v1/cache/policy": 2 * 1024,
    "/api/v1/cache/purge": 1024,
    "/api/v1/streams/probe": 8 * 1024,
    "/api/v1/playlists/import": 48 * 1024 * 1024 + 8 * 1024,
    "/api/v1/playlists/export": PLAYLIST_EXPORT_BODY_LIMIT,
    "/api/v1/playlists/validate-stream-addresses": 128 * 1024,
    "/api/v1/playlists/refresh": 4 * 1024,
    "/api/v1/playlists/refresh-settings": 8 * 1024,
    "/api/v1/catalog/feed/resolve": 12 * 1024,
    "/api/v1/catalog/peertube/resolve": 16 * 1024,
    "/api/v1/catalog/cache/clear": 1024,
    "/api/v1/assets/register": 24 * 1024,
    "/api/v1/runtime/server-port": 1024,
    "/api/v1/packs/import": PACK_IMPORT_BODY_LIMIT,
    "/api/v1/packs/export": 12 * 1024 * 1024,
    "/api/v1/backup/create": 1024,
    "/api/v1/updates/download": 1024,
    "/api/v1/updates/cancel": 1024,
    "/api/v1/updates/apply": 1024,
    "/api/v1/models3d-packs/install": 1024,
    "/api/v1/models3d-packs/cancel": 1024,
    "/api/v1/models3d-packs/remove": 1024,
    "/api/v1/computer/folders/add": 16 * 1024,
    "/api/v1/computer/folders/remove": 1024,
    "/api/v1/computer/scan": 32 * 1024,
    "/api/v1/computer/stars": 4 * 1024 * 1024,
    "/api/v1/computer/playlist/export": PLAYLIST_EXPORT_BODY_LIMIT,
    "/api/v1/computer/play": 1024,
    "/api/v1/clips-packs/install": 1024,
    "/api/v1/clips-packs/remove": 1024,
    "/api/v1/clips-packs/cancel": 1024,
    "/api/v1/clips-packs/play": 1024,
    "/api/v1/clips-packs/release": 1024,
    "/api/v1/clips/play": 1024,
    "/api/v1/clips/release": 1024,
    "/api/v1/computer/loudness": 1024,
    "/api/v1/computer/book-extras/add": BOOK_EXTRA_UPLOAD_BODY_LIMIT,
    "/api/v1/computer/book-extras/remove": 8 * 1024,
    "/api/v1/computer/precache/start": 1024,
    "/api/v1/computer/precache/cancel": 1024,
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
) -> AdtsAligner | Mp3Aligner | None:
    """An aligner for the start of a live AAC or MP3 stream the player opens:
    a GET from the start (no Range, or "bytes=0-") of a live audio playback
    root (never a capture job's), answered 200 with a supported content type, no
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
        encoding != "identity"
        or response.getheader("Content-Length") is not None
        or response.getheader("Content-Range") is not None
    ):
        return None
    if content_type in ADTS_CONTENT_TYPES:
        return AdtsAligner()
    if content_type in MP3_CONTENT_TYPES:
        return Mp3Aligner()
    return None


def validated_upstream_content_type(value: str) -> str:
    if len(value) > 2048 or re.search(r"[\r\n\0]", value):
        return "application/octet-stream"
    return value


def safe_upstream_content_type(value: str) -> str:
    types = {part.split(";", 1)[0].strip().lower() for part in value.split(",")}
    if types & {"text/html", "application/xhtml+xml", "image/svg+xml",
                "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript",
                "text/x-javascript", "application/x-javascript", "text/x-ecmascript", "application/x-ecmascript",
                "text/jscript", "text/livescript"} or any(re.fullmatch(r"text/javascript1\.[0-5]", mime) for mime in types):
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
_main_window_closer: Callable[[], None] | None = None


def register_main_window_closer(closer: Callable[[], None] | None) -> None:
    global _main_window_closer
    with _exit_schedule_lock:
        _main_window_closer = closer


def finish_process_shutdown(
    delay: float = 0.25,
    *,
    graceful_close_timeout: float = 3.5,
) -> None:
    with _exit_schedule_lock:
        closer = _main_window_closer
    if closer is not None:
        time.sleep(delay)
        close_requested = False
        try:
            closer()
            close_requested = True
        except Exception as exc:
            print(f"Graceful window close failed: {exc}", file=sys.stderr, flush=True)
        if close_requested and graceful_close_timeout > 0:
            time.sleep(graceful_close_timeout)
        try:
            graceful = shutdown_services(timeout=3.0)
            print(f"Shutdown cleanup finished: graceful={graceful}", file=sys.stderr, flush=True)
            BROWSER_HOST.destroy_host_window()
        finally:
            os._exit(0)
        return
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


_shutdown_services_lock = threading.Lock()


def shutdown_services(timeout: float = 12.0) -> bool:
    """Stop all media work within one shared deadline before accepting exit.

    Concurrent callers (the exit thread and the native window's finally block)
    run one at a time, so services never shut down twice in parallel.
    """
    deadline = time.monotonic() + max(0.0, timeout)
    if not _shutdown_services_lock.acquire(timeout=max(0.0, timeout)):
        return False
    try:
        return _shutdown_services_locked(deadline)
    finally:
        _shutdown_services_lock.release()


def _shutdown_services_locked(deadline: float) -> bool:

    def remaining() -> float:
        return max(0.0, deadline - time.monotonic())

    CLIP_MEDIA.shutdown()
    shaders_packs_stopped = SHADERS_PACKS.close(timeout=remaining())
    clips_packs_stopped = CLIPS_PACKS.close(timeout=remaining())
    computer_precache_stopped = COMPUTER_PRECACHE.close(timeout=remaining())
    computer_media_stopped = COMPUTER_MEDIA.shutdown(timeout=remaining())
    computer_art_stopped = COMPUTER_ART.shutdown(timeout=remaining())
    computer_waveform_stopped = COMPUTER_WAVEFORM.shutdown(timeout=remaining())
    computer_stopped = COMPUTER_FOLDERS.library.shutdown(timeout=remaining())
    # Keep the rest of the shutdown budget available for recording finalization.
    mpv_stopped = MPV_HOST.shutdown(timeout=min(2.0, remaining()))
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
    mpv_manager_stopped = MPV_MANAGER.shutdown(timeout=remaining())
    POWER_CONTROLLER.shutdown(timeout=min(2.0, remaining()))
    updates_stopped = SELF_UPDATER.close(timeout=remaining())
    models3d_packs_stopped = MODELS3D_PACKS.close(timeout=remaining())
    MEDIA_REGISTRY.clear()
    _prune_shutdown_cache(deadline)
    return (
        computer_precache_stopped
        and computer_media_stopped
        and computer_art_stopped
        and computer_waveform_stopped
        and computer_stopped
        and mpv_stopped
        and browser_stopped
        and catalogs_stopped
        and proxy_cache_stopped
        and assets_stopped
        and recordings_stopped
        and jobs_stopped
        and downloads_stopped
        and ffmpeg_stopped
        and mpv_manager_stopped
        and updates_stopped
        and models3d_packs_stopped
        and shaders_packs_stopped
        and clips_packs_stopped
    )


def _prune_shutdown_cache(deadline: float) -> None:
    timeout = deadline - time.monotonic()
    if timeout <= 0:
        return
    stop_event = threading.Event()

    def purge():
        try:
            prune_caches(
                RUNTIME_PATHS.state_root, force_all=True, include_browser_cache=not BROWSER_HOST.is_running(),
                compute_stats=False, max_seconds=max(0.0, deadline - time.monotonic()),
                stop_event=stop_event, wait_for_lock=False, only_when_disabled=True,
                on_computer_eviction=COMPUTER_PRECACHE.invalidate_caches,
            )
        except Exception:
            pass

    worker = threading.Thread(target=purge, name="shutdown-cache-prune", daemon=True)
    try:
        worker.start()
        worker.join(timeout=max(0.0, deadline - time.monotonic()))
    finally:
        stop_event.set()


_HASHED_ASSET_PATH = re.compile(r"/assets/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|ico|png|svg|webp|woff2?)")


def _is_hashed_static_asset(raw_path: str) -> bool:
    try:
        path = urllib.parse.urlsplit(raw_path or "").path
    except ValueError:
        return False
    return bool(_HASHED_ASSET_PATH.fullmatch(path))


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
            path in {"/api/health", "/api/ping", "/api/proxy", "/api/v1/proxy"}
            or path.startswith("/api/v1/assets/")
            or path.startswith("/api/v1/station-images/")
            or path.startswith("/api/v1/catalog/")
            or path.startswith("/api/v1/media/")
            or path.startswith("/api/v1/dash/")
            or path.startswith("/api/v1/browser/")
            or path == "/api/v1/mpv/player/status"
            or path.startswith((COMPUTER_MEDIA_ROUTE, HLS_ROUTE, clips.CLIPS_MEDIA_ROUTE, clips_packs.CLIPS_PACKS_MEDIA_ROUTE))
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
        message = _COMPUTER_MEDIA_LOG_PATH.sub(r"\1<redacted>", message)
        sys.stderr.write(
            f"[{time.strftime('%H:%M:%S')}] request={request_id} "
            f"message={redact_text(message)}\n"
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
        if self.path.startswith(SHADER_ROUTE_PREFIXES):
            return self._dispatch_api("OPTIONS")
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
        if self.path.startswith("/api/"):
            return
        if code in (HTTPStatus.OK, HTTPStatus.NOT_MODIFIED) and _is_hashed_static_asset(self.path):
            # Vite names every chunk by its content hash, so a cached copy can
            # never go stale; keeping it lets WebView2 reuse its compiled code.
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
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
        if method in {"GET", "HEAD"} and parsed.path.startswith(LOCAL_LIBRARY_PREFIXES):
            if (self.headers.get_all("Transfer-Encoding") is not None
                    or self.headers.get_all("Content-Length", []) not in ([], ["0"])):
                self.close_connection = True
                return self._send_api_error(ApiError(
                    HTTPStatus.BAD_REQUEST, "BODY_NOT_ALLOWED", "This route does not accept a request body."))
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
        if parsed.path.startswith(MODELS3D_FILE_PREFIX):
            return handle_models3d_route(
                self, method, parsed.path, parsed.query, models_dir=MODELS3D_DIR,
                authorize=lambda: validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN),
            )
        if parsed.path == MODELS3D_PACKS_MANIFEST_ROUTE or parsed.path.startswith(MODELS3D_PACKS_FILES_PREFIX):
            return handle_models3d_packs_route(
                self, method, parsed.path, parsed.query, manager=MODELS3D_PACKS,
                authorize_get=lambda: validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN),
                authorize_post=lambda: validate_mutation(
                    self.headers, self.rfile, self.server.server_port, SESSION_TOKEN,
                    max_bytes=CATALOG_BODY_LIMITS.get(parsed.path, 1024),
                ),
            )
        if parsed.path.startswith(COMPUTER_ART_ROUTE):
            return self._handle_computer_art(method, parsed.path[len(COMPUTER_ART_ROUTE):], parsed.query)
        if parsed.path.startswith(COMPUTER_BOOK_EXTRA_ROUTE):
            return self._handle_computer_book_extra(method, parsed.path[len(COMPUTER_BOOK_EXTRA_ROUTE):], parsed.query)
        if parsed.path.startswith(COMPUTER_WAVEFORM_ROUTE):
            return self._handle_computer_waveform(method, parsed.path[len(COMPUTER_WAVEFORM_ROUTE):])
        if parsed.path.startswith(HLS_ROUTE):
            return self._handle_computer_media(method, parsed.path[len(HLS_ROUTE):], parsed.query, hls=True)
        if parsed.path == SUBTITLE_ROUTE:
            return serve_subtitle(self, method, parsed.query, media=COMPUTER_MEDIA, folders=COMPUTER_FOLDERS,
                                  session_token=SESSION_TOKEN, client_gone=lambda: client_went_away(self.connection))
        if parsed.path.startswith(clips_packs.CLIPS_PACKS_MEDIA_ROUTE):
            return routes_computer.handle_local_media(
                self, _server_module(), method, parsed.path[len(clips_packs.CLIPS_PACKS_MEDIA_ROUTE):], parsed.query,
                open_clip=CLIPS_PACKS.open_media,
            )
        if parsed.path.startswith(clips.CLIPS_MEDIA_ROUTE):
            return routes_computer.handle_local_media(
                self, _server_module(), method, parsed.path[len(clips.CLIPS_MEDIA_ROUTE):], parsed.query,
                open_clip=lambda token: CLIP_MEDIA.open(CLIPS_DIR, token),
            )
        if parsed.path.startswith(COMPUTER_MEDIA_ROUTE):
            return self._handle_computer_media(method, parsed.path[len(COMPUTER_MEDIA_ROUTE):], parsed.query)
        if parsed.path in {"/api/v1/browser/audio-pcm", "/api/v1/mpv/audio-pcm"}:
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

        if parsed.path in {"/api/proxy", "/api/v1/proxy"}:
            if parsed.path == "/api/v1/proxy" and method != "GET":
                return self._send_api_error(ApiError(
                    HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Metadata lookup supports GET only.",
                ), allow=("GET",))
            return self._handle_proxy(method, parsed.query)
        if parsed.path.startswith(MODELS3D_PACKS_PREFIX):
            # Control routes (token and Origin like the others); the pack list
            # alone takes one query parameter (refresh=1).
            return handle_models3d_packs_route(
                self, method, parsed.path, parsed.query, manager=MODELS3D_PACKS,
                authorize_get=lambda: validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN),
                authorize_post=lambda: validate_mutation(
                    self.headers, self.rfile, self.server.server_port, SESSION_TOKEN,
                    max_bytes=CATALOG_BODY_LIMITS.get(parsed.path, 1024),
                ),
            )
        if parsed.path == "/api/v1" or parsed.path.startswith("/api/v1/"):
            if parsed.path.startswith(SHADER_ROUTE_PREFIXES):
                return self._handle_shader_api(method, parsed.path, parsed.query)
            if method == "GET" and parsed.path in {
                "/api/v1/computer/library", "/api/v1/computer/book-extras", "/api/v1/clips-packs/catalog",
            }:
                return self._handle_control_api(method, parsed.path, parsed.query)
            if parsed.query:
                return self._send_api_error(ApiError(
                    HTTPStatus.BAD_REQUEST,
                    "QUERY_NOT_ALLOWED",
                    "Control routes do not accept query parameters.",
                ))
            return self._handle_control_api(method, parsed.path)
        if parsed.path in ("/api/health", "/api/ping"):
            try:
                validate_control_host(self.headers, self.server.server_port)
            except ApiError as error:
                return self._send_api_error(error)
            return self._send_json({"ok": True, "app": APP_NAME, "port": getattr(self.server, "server_port", PORT)})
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

    def _handle_shader_api(self, method: str, path: str, query: str) -> None:
        prefix = next(prefix for prefix in SHADER_ROUTE_PREFIXES if path.startswith(prefix))
        routes = _control_routes_for(path)
        allowed = routes.allowed_methods(path[len(prefix):])
        has_body = (self.headers.get_all("Transfer-Encoding") is not None
                    or self.headers.get_all("Content-Length", []) not in ([], ["0"]))
        if method in {"GET", "HEAD"} and has_body:
            self.close_connection = True
        try:
            validate_control_origin(self.headers, self.server.server_port, required=method in {
                "POST", "PUT", "PATCH", "DELETE",
            })
            validate_token(self.headers, SESSION_TOKEN)
            if not allowed:
                raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")
            if method not in allowed:
                return self._send_api_error(ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED",
                                                     "HTTP method is not supported on this route."), allow=allowed)
            if method in {"GET", "HEAD"} and has_body:
                raise ApiError(HTTPStatus.BAD_REQUEST, "BODY_NOT_ALLOWED", "This route does not accept a request body.")
            if query and path != shaders_packs.SHADERS_PACKS_PREFIX + "catalog":
                raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "This route does not accept a query.")
            if method == "POST":
                body = validate_mutation(self.headers, self.rfile, self.server.server_port, SESSION_TOKEN, max_bytes=1024)
                return routes.handle_post(self, _server_module(), path, body)
            return routes.handle_get(self, _server_module(), path, query)
        except ApiError as error:
            return self._send_api_error(error)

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

            if method == "GET" or (method == "HEAD" and path == clips_packs.CLIPS_PACKS_MANIFEST_ROUTE):
                validate_authenticated_get(self.headers, self.server.server_port, SESSION_TOKEN)
                routes = _control_routes_for(path)
                if routes is not None:
                    result = routes.handle_get(self, _server_module(), path, query)
                    if result is not ROUTE_NOT_HANDLED:
                        return result
                if path == "/api/v1/runtime":
                    return self._send_api_success(
                        runtime_status(RUNTIME_PATHS, active_port=self.server.server_port)
                    )
                if path in {"/api/v1/runtime/server-port", "/api/v1/system/power"}:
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
                now_playing = re.fullmatch(r"/api/v1/media/([A-Za-z0-9_-]{22,128})/now-playing", path)
                if now_playing:
                    # Read-only: the latest station-announced song of a playback
                    # relay token; title and changed_at are null when unknown,
                    # released or expired. Plain text, never fetched or rendered.
                    return self._send_api_success(MEDIA_REGISTRY.now_playing(now_playing.group(1)))
                raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")

            if method == "POST":
                max_bytes = 1024 if path.startswith(LOCAL_LIBRARY_PREFIXES) else 64 * 1024
                body_limit = CATALOG_BODY_LIMITS.get(path, max_bytes)
                if re.fullmatch(r"/api/v1/assets/[A-Za-z0-9_-]{22,128}/expire", path):
                    body_limit = 4 * 1024
                body = validate_mutation(
                    self.headers,
                    self.rfile,
                    self.server.server_port,
                    SESSION_TOKEN,
                    max_bytes=body_limit,
                )
                routes = _control_routes_for(path)
                if routes is not None:
                    result = routes.handle_post(self, _server_module(), path, body)
                    if result is not ROUTE_NOT_HANDLED:
                        return result
                if path == "/api/v1/system/power":
                    action = body.get("action")
                    if action == "keep_awake":
                        if set(body) != {"action", "active"} or not isinstance(body.get("active"), bool):
                            raise ApiError(
                                HTTPStatus.BAD_REQUEST,
                                "INVALID_POWER_ACTION",
                                "keep_awake requires a boolean active flag.",
                            )
                        return self._send_api_success(POWER_CONTROLLER.set_keep_awake(body["active"]))
                    if action == "monitor_off":
                        if set(body) != {"action"}:
                            raise ApiError(
                                HTTPStatus.BAD_REQUEST,
                                "INVALID_POWER_ACTION",
                                "monitor_off does not accept extra fields.",
                            )
                        return self._send_api_success(POWER_CONTROLLER.turn_off_monitor())
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_POWER_ACTION", "Unknown power action.")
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
                if re.fullmatch(r"/api/v1/media/[A-Za-z0-9_-]{22,128}/now-playing", path):
                    raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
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
                raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")

            if method in {"PUT", "PATCH", "DELETE"}:
                if path.startswith(LOCAL_LIBRARY_PREFIXES):
                    validate_mutation(self.headers, self.rfile, self.server.server_port, SESSION_TOKEN, max_bytes=1024)
                else:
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
                "INSTALL_ACTIVE", "NO_ACTIVE_INSTALL", "DESTINATION_NOT_WRITABLE", "FFMPEG_IN_USE"
            } else HTTPStatus.BAD_REQUEST
            if error.code == "INSTALL_STOPPED":
                status = HTTPStatus.SERVICE_UNAVAILABLE
            return self._send_api_error(ApiError(status, error.code, str(error), error.retryable))
        except MpvError as error:
            status = HTTPStatus.CONFLICT if error.code in {
                "INSTALL_ACTIVE", "NO_ACTIVE_INSTALL", "NOT_MANAGED",
            } else HTTPStatus.BAD_REQUEST
            if error.code == "INSTALL_STOPPED":
                status = HTTPStatus.SERVICE_UNAVAILABLE
            return self._send_api_error(ApiError(status, error.code, str(error), error.retryable))
        except MpvPlayerError as error:
            status = HTTPStatus.CONFLICT if error.code in {
                "MPV_MISSING", "MPV_SPAWN_FAILED", "NOT_RUNNING",
            } else HTTPStatus.BAD_REQUEST
            return self._send_api_error(ApiError(status, error.code, str(error)))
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
        except SelfUpdateError as error:
            return self._send_api_error(ApiError(HTTPStatus(error.status), error.code, str(error), error.retryable))
        except ApiError as error:
            return self._send_api_error(error)
        except Exception as error:
            self.log_message("control failure type=%s", type(error).__name__)
            return self._send_api_error(ApiError(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                "INTERNAL_ERROR",
                "The local control service could not complete the request.",
                retryable=path not in {"/api/v1/computer/play", "/api/v1/clips/play", "/api/v1/clips-packs/play"},
            ))

    # Route code lives in worldmedia_routes_*.py; these entry points stay on the
    # handler for the dispatcher, worldmedia_computer_subtitles and tests.
    def _handle_computer_art(self, method: str, identity: str, query: str) -> None:
        return routes_computer.handle_computer_art(self, _server_module(), method, identity, query)

    def _handle_computer_book_extra(self, method: str, token: str, query: str) -> None:
        return routes_computer.handle_computer_book_extra(self, _server_module(), method, token, query)

    def _handle_computer_waveform(self, method: str, identity: str) -> None:
        return routes_computer.handle_computer_waveform(self, _server_module(), method, identity)

    def _handle_computer_media(self, method: str, token: str, query: str, *, hls=False) -> None:
        return routes_computer.handle_computer_media(self, _server_module(), method, token, query, hls=hls)

    def _computer_response_failed(self, resource: str, error: Exception, response_started: bool) -> None:
        return routes_computer.computer_response_failed(self, _server_module(), resource, error, response_started)

    def _handle_station_image(self, method: str, picture_id: str, query: str) -> None:
        return routes_catalog.handle_station_image(self, _server_module(), method, picture_id, query)

    def _handle_asset_relay(self, method: str, token: str) -> None:
        return routes_catalog.handle_asset_relay(self, _server_module(), method, token)

    def _handle_media_relay(self, method: str, token: str, *, dash_query: str | None = None) -> None:
        return routes_catalog.handle_media_relay(self, _server_module(), method, token, dash_query=dash_query)

    def _handle_proxy(self, method: str, query: str) -> None:
        return routes_catalog.handle_proxy(self, _server_module(), method, query)

    def _handle_browser_preview_artwork(self, body: dict) -> dict:
        return routes_browser.handle_browser_preview_artwork(self, _server_module(), body)

    def _abort_relay_response(self) -> None:
        self.close_connection = True
        try:
            self.connection.shutdown(socket.SHUT_WR)
        except OSError:
            pass

    def _send_upstream_safety_headers(self) -> None:
        self.send_header("Content-Security-Policy", "sandbox; default-src 'none'")
        self.send_header("X-Content-Type-Options", "nosniff")

    def _send_audio_pcm(self, query: str, read_packet) -> None:
        since = -1
        if query:
            params = urllib.parse.parse_qs(query, keep_blank_values=False)
            raw_since = (params.get("since") or [""])[0]
            if raw_since:
                if not (raw_since.isascii() and raw_since.isdigit()):
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_QUERY", "Invalid since sequence number.")
                try:
                    since = int(raw_since)
                except ValueError as error:
                    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_QUERY", "Invalid since sequence number.") from error
        packet = read_packet(since_seq=since)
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
        try:
            self.wfile.write(packet)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # The visualizer stopped polling mid-packet; nothing to answer.
            self._abort_relay_response()
        return None

    def _send_api_success(self, data, status: HTTPStatus = HTTPStatus.OK, *, compress: bool = False) -> None:
        self._send_json(success_envelope(data, getattr(self, "request_id", new_request_id())),
                        status=status, compress=compress)

    def _send_api_error(self, error: ApiError, *, allow=()) -> None:
        # Header/auth/size failures may occur before a request body is read.
        # Closing prevents unread bytes from becoming a second request on the
        # persistent HTTP/1.1 connection.
        if getattr(self, "command", "") not in {"GET", "HEAD"}:
            self.close_connection = True
        retry_after = getattr(error, "retry_after", None)
        response_headers = (
            {"Retry-After": str(retry_after)}
            if isinstance(retry_after, int) and 0 <= retry_after <= 24 * 60 * 60
            else {}
        )
        if allow:
            response_headers["Allow"] = ", ".join(allow)
        self._send_json(
            error_envelope(error, getattr(self, "request_id", new_request_id())),
            status=HTTPStatus(error.status),
            response_headers=response_headers,
        )
        if getattr(self, "close_connection", False) and hasattr(self, "connection"):
            # Send EOF after the flushed reply. Windows can otherwise reset
            # a socket that closes with unread request bytes, losing the reply.
            self._abort_relay_response()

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
            if (name == "Retry-After" and value.isdecimal()) or name == "Allow":
                self.send_header(name, value)
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        if getattr(self, "command", "") != "HEAD":
            for chunk in body:
                self.wfile.write(chunk)
            self.wfile.flush()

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
    try:
        cleanup_old_update_artifacts()
    except Exception:
        pass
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
