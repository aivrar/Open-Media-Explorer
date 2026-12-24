"""Catalog routes: metadata proxy, artwork and media relays, station pictures, playlists,
stream checks, song log, starred songs, backup and cache controls.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services and helpers through `server.<NAME>` at call
time, so patches and reassignments on worldmedia_server stay in effect.
"""
from __future__ import annotations

import re
import socket
import sys
import urllib.parse
from http import HTTPStatus

from worldmedia_backup import BackupError
from worldmedia_packs import export_pack, import_upload
from worldmedia_media import MediaError
from worldmedia_proxy_cache import decompress_gzip_bounded as _decompress_gzip_bounded
from worldmedia_security import ApiError
from worldmedia_songlog import SongLogError
from worldmedia_starred import StarredSongsError
from worldmedia_stream_probe import ProbeBusy
from worldmedia_updates import SelfUpdateError, UpdateCheckError


def handle_get(handler, server, path: str, query: str):
    """Answer an authenticated GET for a catalog route; ROUTE_NOT_HANDLED otherwise."""
    if path == "/api/v1/cache/status":
        return handler._send_api_success(server.cache_stats(server.RUNTIME_PATHS.state_root))
    if path in {"/api/v1/cache/policy", "/api/v1/cache/purge"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/playlists":
        try:
            playlists = server.PLAYLIST_STORE.list()
        except ValueError as error:
            handler.log_message("playlists could not be read type=%s", type(error.__cause__ or error).__name__)
            raise ApiError(HTTPStatus.CONFLICT, "PLAYLIST_STORE_ERROR", str(error)) from error
        # Counts only (no names or addresses): enough to tell a
        # short list from a failed or partial load in native.log.
        handler.log_message(
            "playlists listed playlists=%d channels=%d",
            len(playlists), sum(len(entry.get("items") or ()) for entry in playlists),
        )
        return handler._send_api_success({"playlists": playlists})
    if path == "/api/v1/song-log":
        try:
            return handler._send_api_success(server.load_song_log(server.RUNTIME_PATHS))
        except SongLogError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
    if path == "/api/v1/starred-songs":
        try:
            return handler._send_api_success(server.load_starred_songs(server.RUNTIME_PATHS))
        except StarredSongsError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
    if path == "/api/v1/station-images":
        # Read-only: scans the folder (new or changed files only are read).
        return handler._send_api_success(server.STATION_IMAGES.listing())
    if path in {
        "/api/v1/station-images/open-folder", "/api/v1/station-images/save",
        "/api/v1/station-images/remove",
    }:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/catalog/owncast/snapshot":
        return handler._send_api_success(server.CATALOG_SERVICE.owncast_snapshot())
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
        "/api/v1/backup/create", "/api/v1/song-log/export", "/api/v1/starred-songs/export",
        "/api/v1/playlists/export", "/api/v1/playlists/refresh", "/api/v1/playlists/refresh-settings",
        "/api/v1/packs/export", "/api/v1/packs/import",
        "/api/v1/updates/download", "/api/v1/updates/cancel", "/api/v1/updates/apply",
    }:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/updates/check":
        try:
            result = server.check_latest_release(server.APP_VERSION, user_agent=server.USER_AGENT)
        except UpdateCheckError as error:
            raise ApiError(
                HTTPStatus.BAD_GATEWAY, error.code, str(error), retryable=True
            ) from error
        return handler._send_api_success(result)
    if path == "/api/v1/updates/status":
        return handler._send_api_success(server.SELF_UPDATER.status())
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path: str, body: dict):
    """Answer a validated POST (body already read) for a catalog route; ROUTE_NOT_HANDLED otherwise."""
    if path in {"/api/v1/packs/export", "/api/v1/packs/import"}:
        args = (body, server.RUNTIME_PATHS, server.PLAYLIST_STORE, server.STATION_IMAGES)
        try:
            result = export_pack(*args, token=server.SESSION_TOKEN) if path.endswith("/export") else import_upload(*args)
        except BackupError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        except (ValueError, RecursionError) as error:
            raise ApiError(400, "INVALID_MEDIA_PACK", str(error)) from error
        return handler._send_api_success(result)
    if path == "/api/v1/playlists/export":
        return handler._send_api_success(server.export_library_playlist(body, server.RUNTIME_PATHS))
    if path == "/api/v1/playlists/validate-stream-addresses":
        try:
            server.validate_stream_addresses(body)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PLAYLIST", str(error)) from error
        return handler._send_api_success({"valid": True})
    if path == "/api/v1/cache/policy":
        try:
            policy = server.save_cache_policy(server.RUNTIME_PATHS.state_root, body)
            browser_live = server.BROWSER_HOST.is_running()
            if policy["save_caches"] is False:
                server.CATALOG_SERVICE.clear_cache()
                server.ASSET_REGISTRY.clear_cache()
                server.PROXY_CATALOG_CACHE.clear()
                server.WEB_PREVIEW_CACHE.clear()
                server.COMPUTER_ART.purge()
                server.COMPUTER_WAVEFORM.clear()
                if browser_live:
                    server.BROWSER_HOST.clear_disk_cache()
            result = server.prune_caches(
                server.RUNTIME_PATHS.state_root,
                force_all=not policy["save_caches"],
                protect_active_computer=True,
                include_browser_cache=not browser_live,
                on_computer_eviction=server.COMPUTER_PRECACHE.invalidate_caches,
            )
            if not policy["save_caches"]:
                server.COMPUTER_PRECACHE.invalidate_caches(artwork=True, waveforms=True)
            return handler._send_api_success(result)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_CACHE_POLICY", str(error)) from error
    if path == "/api/v1/cache/purge":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Cache purge accepts an empty JSON object.")
        server.CATALOG_SERVICE.clear_cache()
        server.ASSET_REGISTRY.clear_cache()
        server.PROXY_CATALOG_CACHE.clear()
        server.WEB_PREVIEW_CACHE.clear()
        server.COMPUTER_ART.purge()
        server.COMPUTER_WAVEFORM.clear()
        browser_live = server.BROWSER_HOST.is_running()
        if browser_live:
            server.BROWSER_HOST.clear_disk_cache()
        result = server.prune_caches(
            server.RUNTIME_PATHS.state_root,
            force_all=True,
            protect_active_computer=True,
            include_browser_cache=not browser_live,
        )
        server.COMPUTER_PRECACHE.invalidate_caches(artwork=True, waveforms=True)
        return handler._send_api_success(result)
    if path in {
        "/api/v1/playlists/import", "/api/v1/playlists/link", "/api/v1/playlists/remove",
        "/api/v1/playlists/rename", "/api/v1/playlists/refresh", "/api/v1/playlists/refresh-settings",
    }:
        try:
            if path.endswith("/link") or path.endswith("/import"):
                result = (server.PLAYLIST_STORE.import_link(body) if path.endswith("/link")
                          else server.PLAYLIST_STORE.import_file(body))
                imported = result.get("playlist") or {}
                handler.log_message(
                    "playlist saved channels=%d skipped=%d private=%d duplicates=%d defaulted=%d as=%s auto=%s replaced=%s",
                    len(imported.get("items") or ()), int(imported.get("skipped") or 0),
                    int(imported.get("private") or 0),
                    int(imported.get("duplicates") or 0), int(imported.get("defaulted") or 0),
                    str(imported.get("default_type") or "-")[:8], str(imported.get("auto") or "-")[:8],
                    result.get("replaced") is True,
                )
                return handler._send_api_success(result)
            if path.endswith("/refresh"):
                if set(body) != {"id"}:
                    raise ValueError("Playlist refresh requires only its ID.")
                result = server.PLAYLIST_STORE.refresh_playlist(body["id"])
                stats = result.get("stats") or {}
                handler.log_message(
                    "playlist refreshed total=%d added=%d updated=%d removed=%d",
                    int(stats.get("total") or 0), int(stats.get("added") or 0),
                    int(stats.get("updated") or 0), int(stats.get("removed") or 0),
                )
                return handler._send_api_success(result)
            if path.endswith("/refresh-settings"):
                playlist = server.PLAYLIST_STORE.update_refresh_settings(body)
                return handler._send_api_success({"playlist": playlist})
            if path.endswith("/rename"):
                if set(body) != {"id", "name"}:
                    raise ValueError("Playlist rename requires its ID and a name.")
                playlist = server.PLAYLIST_STORE.rename(body["id"], body["name"])
                return handler._send_api_success({"playlist": playlist})
            if set(body) != {"id"}:
                raise ValueError("Playlist removal requires only its ID.")
            server.PLAYLIST_STORE.remove(body["id"])
            return handler._send_api_success({"removed": True})
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_PLAYLIST", str(error)) from error
        except (OSError, TimeoutError, MediaError) as error:
            raise ApiError(
                HTTPStatus.BAD_GATEWAY,
                "PLAYLIST_REFRESH_FAILED",
                str(error) or "Could not refresh the online playlist.",
                retryable=True,
            ) from error
    if path == "/api/v1/streams/title-peek":
        try:
            return handler._send_api_success(server.peek_stream_title(
                server.MEDIA_REGISTRY, body, client_gone=lambda: server.client_went_away(handler.connection),
            ))
        except ProbeBusy as error:
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "STREAM_TITLE_BUSY", "Stream checks are busy.") from error
    if path == "/api/v1/streams/probe":
        # "Pick the best stream: Auto (verified)": a short look at
        # two streams through the relay's connector, one at a time
        # (worldmedia_stream_probe.py).
        try:
            return handler._send_api_success(server.probe_pair(
                server.MEDIA_REGISTRY.connector, body, client_gone=lambda: server.client_went_away(handler.connection),
            ))
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_STREAM_PROBE", str(error)) from error
        except ProbeBusy as error:
            raise ApiError(HTTPStatus.CONFLICT, "STREAM_PROBE_BUSY", "Another stream check is running.") from error
    if path == "/api/v1/catalog/feed/resolve":
        return handler._send_api_success(server.CATALOG_SERVICE.resolve_feed(body))
    if path == "/api/v1/catalog/peertube/resolve":
        return handler._send_api_success(server.CATALOG_SERVICE.resolve_peertube(body))
    if path == "/api/v1/catalog/owncast/snapshot":
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    if path == "/api/v1/catalog/cache/clear":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Catalog cache clearing accepts an empty JSON object.")
        data = server.CATALOG_SERVICE.clear_cache()
        data["asset_files_removed"] = server.ASSET_REGISTRY.clear_cache()
        data["proxy_cache_removed"] = server.PROXY_CATALOG_CACHE.clear()
        server.WEB_PREVIEW_CACHE.clear()
        return handler._send_api_success(data)
    if path == "/api/v1/assets/register":
        registration = server.ASSET_REGISTRY.register(body)
        return handler._send_api_success(registration.public_data(), status=HTTPStatus.CREATED)
    asset_expire = re.fullmatch(r"/api/v1/assets/([A-Za-z0-9_-]{22,128})/expire", path)
    if asset_expire:
        server.ASSET_REGISTRY.expire(asset_expire.group(1), body)
        return handler._send_api_success({"expired": True})
    if path == "/api/v1/station-images/open-folder":
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                "Open station images folder accepts an empty JSON object.",
            )
        # A fixed location: the folder is made when there is none yet.
        return handler._send_api_success({"opened": True, "path": server.STATION_IMAGES.open_folder()})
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
            return handler._send_api_success(server.STATION_IMAGES.replace_files(
                body["station"], body.get("current"), station_id=body.get("station_id"),
            ))
        if not {"station", "data"}.issubset(body) or set(body) - {"station", "station_id", "data", "replace", "current", "files"}:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_STATION_IMAGE",
                "A station picture needs only the station's name, the picture and the answer to replace.",
            )
        result = server.STATION_IMAGES.save(
            body["station"], server.decode_picture_data(body["data"]),
            replace=body.get("replace", False), current=body.get("current"), files=body.get("files"),
            station_id=body.get("station_id"),
        )
        handler.log_message("station picture saved replaced=%s", result["replaced"])
        return handler._send_api_success(result)
    if path == "/api/v1/station-images/remove":
        # First {"id", "preview": true}: the files it would delete,
        # for the question; then {"id", "files"}: those files only.
        if set(body) == {"id", "preview"} and body["preview"] is True:
            return handler._send_api_success(server.STATION_IMAGES.removal_files(body["id"]))
        if set(body) != {"id", "files"}:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_STATION_IMAGE",
                "Removing a station picture needs its id and the files the user agreed to.",
            )
        result = server.STATION_IMAGES.remove(body["id"], body["files"])
        handler.log_message("station picture removed files=%d", result["removed"])
        return handler._send_api_success(result)
    if path == "/api/v1/backup/create":
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                "Backup accepts an empty JSON object.",
            )
        try:
            # Fixed locations only: nothing in a request names a file.
            result = server.create_backup(
                server.RUNTIME_PATHS, server.PLAYLIST_STORE, secrets_to_exclude=(server.SESSION_TOKEN,),
            )
        except BackupError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        return handler._send_api_success(result)
    if path == "/api/v1/song-log":
        try:
            # A stale revision is answered (not an error) with what is stored.
            result = server.save_song_log(body, server.RUNTIME_PATHS)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_SONG_LOG", str(error)) from error
        except SongLogError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        except OSError as error:
            raise ApiError(
                HTTPStatus.INTERNAL_SERVER_ERROR, "SONG_LOG_SAVE_FAILED",
                "The song log could not be saved in your data folder.", retryable=True,
            ) from error
        return handler._send_api_success(result)
    if path == "/api/v1/song-log/export":
        try:
            # The server names the file; nothing in a request is a path.
            result = server.export_song_log(body, server.RUNTIME_PATHS)
        except SongLogError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        return handler._send_api_success(result)
    if path == "/api/v1/starred-songs":
        try:
            # A stale revision is answered (not an error) with what is stored.
            result = server.save_starred_songs(body, server.RUNTIME_PATHS)
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_STARRED_SONGS", str(error)) from error
        except StarredSongsError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        except OSError as error:
            raise ApiError(
                HTTPStatus.INTERNAL_SERVER_ERROR, "STARRED_SONGS_SAVE_FAILED",
                "The starred songs could not be saved in your data folder.", retryable=True,
            ) from error
        return handler._send_api_success(result)
    if path == "/api/v1/starred-songs/export":
        try:
            # The server names the file; nothing in a request is a path.
            result = server.export_starred_songs(body, server.RUNTIME_PATHS)
        except StarredSongsError as error:
            raise ApiError(error.status, error.code, str(error), error.retryable) from error
        return handler._send_api_success(result)
    if path in {"/api/v1/updates/check", "/api/v1/updates/status"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    if path in {"/api/v1/updates/download", "/api/v1/updates/cancel", "/api/v1/updates/apply"}:
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                "This update action accepts an empty JSON object.",
            )
        try:
            if path == "/api/v1/updates/download":
                result = server.SELF_UPDATER.start_download()
            elif path == "/api/v1/updates/cancel":
                result = server.SELF_UPDATER.cancel()
            else:
                result = server.SELF_UPDATER.apply(server.schedule_process_exit)
        except SelfUpdateError as error:
            raise ApiError(HTTPStatus(error.status), error.code, str(error), retryable=error.retryable) from error
        return handler._send_api_success(result)
    return server.ROUTE_NOT_HANDLED


def handle_proxy(handler, server, method: str, query: str) -> None:
    try:
        server.validate_control_origin(handler.headers, handler.server.server_port, required=(method == "POST"))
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
        if target.scheme != "https" or not server.is_allowed_host(host):
            raise ApiError(HTTPStatus.FORBIDDEN, "PROXY_TARGET_REJECTED", "Metadata proxy target is not approved.")

        body = None
        headers = {"User-Agent": server.USER_AGENT, "Accept": "application/json, text/plain, */*"}
        if method == "POST":
            transfer_values = handler.headers.get_all("Transfer-Encoding", [])
            length_values = handler.headers.get_all("Content-Length", [])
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
            body = handler.rfile.read(length)
            if len(body) != length:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INCOMPLETE_BODY", "Metadata proxy body was incomplete.")
            content_type = handler.headers.get("Content-Type")
            if content_type and len(content_type) <= 256 and not re.search(r"[\r\n\0]", content_type):
                headers["Content-Type"] = content_type

        # Metadata only: when the client says it takes gzip, ask for gzip
        # and pass a gzip body on unchanged (the page's browser decodes it
        # and bounds the decoded size). Otherwise ask for identity.
        client_gzip = handler._client_accepts_gzip(handler.headers.get_all("Accept-Encoding", []))
        cache_url = ""
        cache_gen = None
        if method == "GET" and server.is_cacheable_proxy_url(url):
            policy = server.load_cache_policy(server.RUNTIME_PATHS.state_root)
            save_caches = bool(policy.get("save_caches", True))
            refresh_hours = int(policy.get("catalog_refresh_hours", 6))
            if save_caches:
                cache_url = url
                # Snapshot before the upstream fetch: a Purge mid-download must win.
                cache_gen = server.PROXY_CATALOG_CACHE.generation
                cached = server.PROXY_CATALOG_CACHE.get(url, refresh_hours=refresh_hours, save_caches=True)
                if cached is not None:
                    if cached.stale:
                        server.PROXY_CATALOG_CACHE.schedule_revalidate(
                            url,
                            cached,
                            server.PROXY_CONNECTOR,
                            user_agent=server.USER_AGENT,
                            save_caches=True,
                        )
                    return _send_cached_proxy(handler, server, cached, client_gzip=client_gzip)
        upstream = server.PROXY_CONNECTOR.open(url, method=method, headers=headers, body=body, accept_gzip=client_gzip)
        if upstream.response.status == HTTPStatus.NOT_FOUND and _is_expected_librivox_empty(target, upstream.response):
            upstream.close()
            return handler._send_json({"books": []})
        encoding = _proxy_content_encoding(upstream.response, allow_gzip=client_gzip)
        if encoding is None:
            upstream.close()
            raise ApiError(
                HTTPStatus.BAD_GATEWAY, "PROXY_ENCODING_UNSUPPORTED", "Metadata source answered in an unsupported encoding."
            )
        return _stream_upstream(handler, server, 
            upstream,
            upstream.response.status or 200,
            content_encoding=encoding,
            cache_url=cache_url,
            cache_generation=cache_gen,
        )
    except (ApiError, MediaError) as error:
        return handler._send_api_error(error)
    except (TypeError, ValueError):
        return handler._send_api_error(ApiError(
            HTTPStatus.BAD_REQUEST, "INVALID_PROXY_QUERY", "Metadata proxy query is invalid."
        ))


def _is_expected_librivox_empty(target: urllib.parse.SplitResult, response) -> bool:
    host = (target.hostname or "").lower()
    return (
        response.status == HTTPStatus.NOT_FOUND
        and host in {"librivox.org", "www.librivox.org"}
        and target.path.rstrip("/") == "/api/feed/audiobooks"
    )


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


def _send_cached_proxy(handler, server, cached, *, client_gzip: bool) -> None:
    if client_gzip:
        payload = cached.gz_body
    else:
        try:
            payload = _decompress_gzip_bounded(cached.gz_body, server.MAX_PROXY_CACHE_RAW_BYTES)
        except ValueError:
            return handler.send_error(HTTPStatus.BAD_GATEWAY, "corrupt cache entry")
    handler.send_response(cached.status)
    handler.send_header("Content-Type", server.safe_upstream_content_type(cached.content_type))
    handler._send_upstream_safety_headers()
    if client_gzip:
        handler.send_header("Content-Encoding", "gzip")
    handler.send_header("Content-Length", str(len(payload)))
    for header_name, value in (cached.extra_headers or {}).items():
        if header_name == "Link" and value and not re.search(r"[\r\n\0]", value):
            handler.send_header(header_name, value)
    handler.send_header("X-WorldMedia-Cache", "stale" if cached.stale else "hit")
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    try:
        handler.wfile.write(payload)
        handler.wfile.flush()
    except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
        handler.close_connection = True


def _stream_upstream(
    handler,
    server,
    upstream,
    status: int,
    *,
    content_encoding: str = "",
    cache_url: str = "",
    cache_generation: int | None = None,
) -> None:
    try:
        response = getattr(upstream, "response", upstream)
        upstream_type = server.validated_upstream_content_type(
            response.headers.get("Content-Type", "application/octet-stream"),
        )
        content_type = server.safe_upstream_content_type(upstream_type)
        content_length = response.headers.get("Content-Length")
        valid_length = bool(content_length and content_length.isascii() and content_length.isdigit())
        if valid_length and int(content_length) > server.MAX_SIZE:
            handler.close_connection = True
            return handler.send_error(HTTPStatus.BAD_GATEWAY, "upstream response too large")

        handler.send_response(status)
        handler.send_header("Content-Type", content_type)
        handler._send_upstream_safety_headers()
        if content_encoding:
            # Compressed bytes pass through unchanged; Content-Length
            # below is the upstream's compressed length.
            handler.send_header("Content-Encoding", content_encoding)
        if valid_length:
            handler.send_header("Content-Length", content_length)
        else:
            handler.send_header("Connection", "close")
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
                handler.send_header(header_name, value)
                if header_name == "Link":
                    cached_extra[header_name] = value
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()

        should_cache = bool(cache_url) and status == 200 and content_encoding in {"", "gzip"}
        capture = bytearray() if should_cache else None
        total = 0
        truncated = False
        while True:
            chunk = response.read(64 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > server.MAX_SIZE:
                sys.stderr.write(f"[proxy] response > {server.MAX_SIZE} bytes; truncating\n")
                handler.close_connection = True
                truncated = True
                break
            if capture is not None:
                if len(capture) + len(chunk) > server.MAX_PROXY_CACHE_RAW_BYTES:
                    capture = None
                else:
                    capture.extend(chunk)
            try:
                handler.wfile.write(chunk)
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                handler.close_connection = True
                return
        remaining = getattr(response, "length", None)
        if isinstance(remaining, int) and remaining > 0:
            handler.close_connection = True
            truncated = True
        if capture is not None and not truncated and len(capture) > 0:
            cache_ok = True
            if content_encoding == "gzip":
                try:
                    _decompress_gzip_bounded(capture, server.MAX_PROXY_CACHE_RAW_BYTES)
                except ValueError:
                    cache_ok = False
            if cache_ok:
                try:
                    policy = server.load_cache_policy(server.RUNTIME_PATHS.state_root)
                    cache_ok = bool(policy.get("save_caches", True))
                except Exception:
                    cache_ok = False
            if cache_ok:
                server.PROXY_CATALOG_CACHE.store(
                    cache_url,
                    status=status,
                    content_type=content_type,
                    etag=response.headers.get("ETag", ""),
                    last_modified=response.headers.get("Last-Modified", ""),
                    extra_headers=cached_extra,
                    body=bytes(capture),
                    is_gzipped=(content_encoding == "gzip"),
                    save_caches=True,
                    expected_generation=cache_generation,
                )
    finally:
        try:
            upstream.close()
        except Exception:
            pass


def handle_asset_relay(handler, server, method: str, token: str) -> None:
    try:
        server.validate_control_origin(handler.headers, handler.server.server_port, required=False)
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Artwork relay supports GET and HEAD only.")
        ranges = list(handler.headers.get_all("Range", []))
        validators = list(handler.headers.get_all("If-None-Match", []))
        if_ranges = list(handler.headers.get_all("If-Range", []))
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
        if not server.ASSET_SLOTS.acquire(blocking=False):
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "ASSET_RELAY_BUSY", "Artwork relay is busy.", retryable=True)
        try:
            blob = server.ASSET_REGISTRY.read(token)
        finally:
            server.ASSET_SLOTS.release()
        if validator in {"*", blob.etag}:
            handler.send_response(HTTPStatus.NOT_MODIFIED)
            handler.send_header("ETag", blob.etag)
            handler.send_header("Cache-Control", "private, max-age=300")
            handler._send_upstream_safety_headers()
            handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
            handler.end_headers()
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
        handler.send_response(status)
        handler.send_header("Content-Type", blob.content_type)
        handler.send_header("Content-Length", str(len(data)))
        handler.send_header("Accept-Ranges", "bytes")
        if status == HTTPStatus.PARTIAL_CONTENT:
            handler.send_header("Content-Range", f"bytes {start}-{end}/{len(blob.data)}")
        handler.send_header("ETag", blob.etag)
        handler.send_header("Cache-Control", "private, max-age=300")
        handler._send_upstream_safety_headers()
        handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
        handler.end_headers()
        if method != "HEAD":
            handler.wfile.write(data)
            handler.wfile.flush()
    except (ApiError, MediaError) as error:
        return handler._send_api_error(error)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
        return None
    except Exception as error:
        handler.log_message("asset relay failure type=%s", type(error).__name__)
        return handler._send_api_error(ApiError(
            HTTPStatus.BAD_GATEWAY,
            "ASSET_RELAY_FAILED",
            "Artwork relay could not complete the request.",
            retryable=True,
        ))


def handle_station_image(handler, server, method: str, picture_id: str, query: str) -> None:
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
        server.validate_authenticated_get(handler.headers, handler.server.server_port, server.SESSION_TOKEN)
        validators = list(handler.headers.get_all("If-None-Match", []))
        if len(validators) > 1:
            raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "If-None-Match must appear at most once.")
        validator = validators[0].strip() if validators else ""
        if validator and (len(validator) > 1024 or re.search(r"[\r\n\0]", validator)):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Picture cache validator is invalid.")
        if not server.STATION_IMAGE_SLOTS.acquire(timeout=1.5):
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "STATION_IMAGES_BUSY",
                           "Station pictures are busy.", retryable=True)
        try:
            data, content_type, etag = server.STATION_IMAGES.read(picture_id)
        finally:
            server.STATION_IMAGE_SLOTS.release()
        status = HTTPStatus.NOT_MODIFIED if validator in {"*", etag} else HTTPStatus.OK
        handler.send_response(status)
        if status == HTTPStatus.OK:
            handler.send_header("Content-Type", content_type)
            handler.send_header("Content-Length", str(len(data)))
        handler.send_header("ETag", etag)
        handler.send_header("Cache-Control", "private, max-age=60")
        handler._send_upstream_safety_headers()
        handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
        handler.end_headers()
        if status == HTTPStatus.OK and method != "HEAD":
            handler.wfile.write(data)
            handler.wfile.flush()
    except ApiError as error:
        return handler._send_api_error(error)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
        return None
    except Exception as error:
        handler.log_message("station picture failure type=%s", type(error).__name__)
        return handler._send_api_error(ApiError(
            HTTPStatus.INTERNAL_SERVER_ERROR, "STATION_IMAGE_FAILED",
            "The station picture could not be read.", retryable=True,
        ))


def handle_media_relay(handler, server, method: str, token: str, *, dash_query: str | None = None) -> None:
    response_started = False
    try:
        server.validate_control_origin(handler.headers, handler.server.server_port, required=False)
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Media relay supports GET and HEAD only.")
        ranges = list(handler.headers.get_all("Range", []))
        if len(ranges) > 1:
            raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "Range must appear at most once.")
        range_value = ranges[0].strip() if ranges else ""
        if range_value and not re.fullmatch(r"bytes=(?:\d+-\d*|-\d+)", range_value):
            raise ApiError(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, "INVALID_RANGE", "Media byte range is invalid.")
        registration = (
            server.MEDIA_REGISTRY.expand_dash_template(token, dash_query)
            if dash_query is not None else server.MEDIA_REGISTRY.get(token)
        )
        manifest_probe = registration.media_type in {"hls", "dash"} and range_value == "bytes=0-"
        if registration.media_type in {"hls", "dash"} and range_value and not manifest_probe:
            code = "HLS_RANGE_REJECTED" if registration.media_type == "hls" else "DASH_RANGE_REJECTED"
            raise ApiError(
                HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
                code,
                "Streaming manifests do not accept byte ranges.",
            )
        if not server.RELAY_SLOTS.acquire(timeout=1.5):
            raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "RELAY_BUSY", "Media relay is busy.", retryable=True)
        live_audio = (
            method == "GET" and dash_query is None and registration.media_type == "audio"
            and registration.delivery in {"live", "unknown"}
        )
        playing_audio = live_audio and registration.token == registration.root_token and not registration.capture
        try:
            if playing_audio:
                server.MEDIA_REGISTRY.begin_playing_relay(registration.token)
            headers = dict(registration.headers)
            if range_value and not manifest_probe:
                headers["Range"] = range_value
            upstream, metaint = server.open_relay_upstream(
                registration, method, headers,
                ask_icy=server.wants_icy_metadata(
                    registration, method, dash=dash_query is not None, range_value=range_value,
                ),
            )
            try:
                upstream_type = server.validated_upstream_content_type(
                    upstream.response.getheader("Content-Type", "application/octet-stream"),
                )
                content_type_lower = upstream_type.lower()
                is_hls = registration.media_type == "hls" or "mpegurl" in content_type_lower
                is_dash = registration.media_type == "dash" or "dash+xml" in content_type_lower
                is_manifest = is_hls or is_dash
                if not is_manifest:
                    server.note_stream_facts(registration, method, upstream.response, dash=dash_query is not None)
                if is_manifest and method == "GET" and 200 <= upstream.response.status < 300:
                    encoding = (upstream.response.getheader("Content-Encoding") or "identity").lower()
                    if encoding != "identity":
                        raise ApiError(
                            HTTPStatus.BAD_GATEWAY,
                            "MANIFEST_ENCODING_UNSUPPORTED",
                            "Streaming manifest used an unsupported content encoding.",
                        )
                    manifest = upstream.response.read(server.MAX_MANIFEST_BYTES + 1)
                    if len(manifest) > server.MAX_MANIFEST_BYTES:
                        raise ApiError(HTTPStatus.BAD_GATEWAY, "MANIFEST_TOO_LARGE", "Streaming manifest is too large.")
                    try:
                        text = manifest.decode("utf-8-sig")
                    except UnicodeDecodeError:
                        raise ApiError(HTTPStatus.BAD_GATEWAY, "INVALID_MANIFEST", "Streaming manifest is not UTF-8.") from None
                    if is_dash:
                        rewritten = server.rewrite_dash_manifest(
                            text, upstream.url, registration, server.MEDIA_REGISTRY,
                        )
                        rewritten_type = "application/dash+xml"
                    else:
                        rewritten = server.rewrite_hls_manifest(
                            text, upstream.url, registration, server.MEDIA_REGISTRY,
                        ).encode("utf-8")
                        rewritten_type = "application/vnd.apple.mpegurl"
                    return _send_relay_headers(handler, server, 
                        upstream.response.status,
                        rewritten_type,
                        len(rewritten),
                        body=rewritten,
                    )
                content_type = server.safe_upstream_content_type(upstream_type)
                if metaint is not None and not is_manifest:
                    # The stripped body is shorter than upstream's and its byte
                    # offsets differ, so no Content-Length, Content-Range,
                    # Accept-Ranges or validators; no icy-* header is ever
                    # forwarded (icy-metaint would announce blocks that are
                    # gone). The connection close ends the body.
                    handler.send_response(HTTPStatus.OK)
                    handler.send_header("Content-Type", content_type)
                    handler._send_upstream_safety_headers()
                    handler.send_header("Cache-Control", "no-store")
                    handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
                    handler.send_header("Connection", "close")
                    handler.close_connection = True
                    handler.end_headers()
                    response_started = True
                    stripper = server.IcyStripper(metaint, server.stream_title_recorder(registration, upstream.response))
                    aligner = server.relay_frame_aligner(
                        registration, method, upstream.response,
                        dash=dash_query is not None, range_value=range_value,
                    )
                    _copy_relay_body(handler, server, upstream, available=True, aligner=aligner, stripper=stripper)
                    return None
                lengths = upstream.response.headers.get_all("Content-Length", [])
                length = lengths[0].strip(" \t") if lengths and not upstream.response.chunked else None
                if length is not None and (len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,20}", length)):
                    raise ApiError(HTTPStatus.BAD_GATEWAY, "INVALID_UPSTREAM_LENGTH", "Media source returned an invalid length.")
                handler.send_response(upstream.response.status)
                handler.send_header("Content-Type", content_type)
                handler._send_upstream_safety_headers()
                if length is not None:
                    handler.send_header("Content-Length", length)
                for name in ("Content-Range", "Accept-Ranges", "Last-Modified", "ETag", "Content-Encoding"):
                    if length is None and name == "Accept-Ranges":
                        continue
                    value = upstream.response.getheader(name)
                    if value and len(value) <= 2048 and not re.search(r"[\r\n\0]", value):
                        handler.send_header(name, value)
                handler.send_header("Cache-Control", "no-store")
                handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
                if length is None:
                    handler.send_header("Connection", "close")
                    handler.close_connection = True
                handler.end_headers()
                response_started = True
                if method == "HEAD":
                    return None
                aligner = server.relay_frame_aligner(
                    registration, method, upstream.response,
                    dash=dash_query is not None, range_value=range_value,
                )
                # Live audio needs its first bytes without a full 64 KiB read.
                available = (
                    (playing_audio or (live_audio and registration.capture))
                    and not is_manifest and 200 <= upstream.response.status < 300
                )
                _copy_relay_body(handler, server, upstream, available=available, aligner=aligner)
                return None
            finally:
                upstream.close()
        finally:
            if playing_audio:
                server.MEDIA_REGISTRY.end_playing_relay(registration.token)
            server.RELAY_SLOTS.release()
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
        return None
    except socket.timeout:
        if response_started:
            handler._abort_relay_response()
            return None
        return handler._send_api_error(ApiError(
            HTTPStatus.GATEWAY_TIMEOUT,
            "MEDIA_IDLE_TIMEOUT",
            "Media source stopped responding.",
            retryable=True,
        ))
    except MediaError as error:
        if response_started:
            handler._abort_relay_response()
            return None
        return handler._send_api_error(error)
    except ApiError as error:
        if response_started:
            handler._abort_relay_response()
            return None
        return handler._send_api_error(error)
    except Exception as error:
        if response_started:
            handler._abort_relay_response()
            return None
        handler.log_message("relay failure type=%s", type(error).__name__)
        return handler._send_api_error(ApiError(
            HTTPStatus.BAD_GATEWAY, "RELAY_FAILED", "Media relay could not complete the request.", retryable=True
        ))


def _copy_relay_body(handler, server, upstream, *, available: bool, aligner=None, stripper=None) -> None:
    def write(chunk: bytes) -> None:
        if chunk:
            handler.wfile.write(chunk)
            handler.wfile.flush()

    chunks = upstream.iter_available if available else upstream.iter_chunks
    if aligner is not None:
        upstream.set_read_deadline(aligner.time_left, lambda: write(aligner.finish()))
    for chunk in chunks(chunk_size=server.RELAY_CHUNK_SIZE):
        if stripper is not None:
            chunk = stripper.feed(chunk)
        if aligner is not None and chunk:
            chunk = aligner.feed(chunk)
        write(chunk)
    if aligner is not None:
        write(aligner.finish())


def _send_relay_headers(
    handler, server,
    status: int,
    content_type: str,
    content_length: int,
    *,
    body: bytes | None = None,
) -> None:
    handler.send_response(status)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Content-Length", str(content_length))
    handler._send_upstream_safety_headers()
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
    handler.end_headers()
    if body is not None and getattr(handler, "command", "") != "HEAD":
        handler.wfile.write(body)
        handler.wfile.flush()
