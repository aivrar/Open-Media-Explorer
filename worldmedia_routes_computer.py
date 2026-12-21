"""Computer tab routes: saved folders, library index, stars, pictures, waveforms and local media.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services and helpers through `server.<NAME>` at call
time, so patches and reassignments on worldmedia_server stay in effect.
"""
from __future__ import annotations

import json
import re
import struct
import urllib.parse
import zlib
from http import HTTPStatus

from worldmedia_computer import FolderMismatch
from worldmedia_playlist_export import export_computer_playlist
from worldmedia_security import ApiError


def handle_get(handler, server, path: str, query: str):
    """Answer an authenticated GET for a computer route; ROUTE_NOT_HANDLED otherwise."""
    if path == "/api/v1/computer/folders":
        return handler._send_api_success({"folders": server.COMPUTER_FOLDERS.list()})
    if path == "/api/v1/computer/status":
        return handler._send_api_success(_computer_library_call(server.COMPUTER_FOLDERS.library.status))
    if path == "/api/v1/computer/library":
        return handle_computer_library(handler, server, query)
    if path == "/api/v1/computer/stars":
        data = _computer_stars_call(server.COMPUTER_FOLDERS.stars.snapshot)
        return handler._send_api_success(data, compress=True)
    if path == "/api/v1/computer/book-extras":
        return handle_computer_book_extras_list(handler, server, query)
    if path == "/api/v1/computer/precache/status":
        return handler._send_api_success(server.COMPUTER_PRECACHE.status())
    if path in {"/api/v1/computer/folders/add", "/api/v1/computer/folders/remove",
                "/api/v1/computer/folders/relocate", "/api/v1/computer/scan", "/api/v1/computer/play",
                "/api/v1/computer/playlist/export",
                "/api/v1/computer/loudness", "/api/v1/computer/book-extras/add", "/api/v1/computer/book-extras/remove",
                "/api/v1/computer/precache/start", "/api/v1/computer/precache/cancel"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/computer/precache/start":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Precache start accepts an empty JSON object.")
        return handler._send_api_success(server.COMPUTER_PRECACHE.start())
    if path == "/api/v1/computer/precache/cancel":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Precache cancel accepts an empty JSON object.")
        return handler._send_api_success(server.COMPUTER_PRECACHE.cancel())
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path: str, body: dict):
    """Answer a validated POST (body already read) for a computer route; ROUTE_NOT_HANDLED otherwise."""
    if path in {"/api/v1/computer/folders", "/api/v1/computer/status", "/api/v1/computer/library",
                "/api/v1/computer/book-extras", "/api/v1/computer/precache/status"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    if path in {"/api/v1/computer/folders/add", "/api/v1/computer/folders/remove",
                "/api/v1/computer/folders/relocate"}:
        return handle_computer_folders(handler, server, path, body)
    if path == "/api/v1/computer/scan":
        action = body.get("action")
        manual = body.get("manual", False)
        folder_ids = body.get("folder_ids")
        if (
            not set(body).issubset({"action", "manual", "folder_id", "folder_ids", "subdir"})
            or ("folder_id" in body and "folder_ids" in body)
            or ("folder_id" in body and not isinstance(body["folder_id"], str))
            or ("folder_ids" in body and (not isinstance(folder_ids, list) or not folder_ids
                                          or any(not isinstance(item, str) for item in folder_ids)))
            or ("subdir" in body and "folder_id" not in body)
            or (action == "cancel" and ("folder_id" in body or "folder_ids" in body or "subdir" in body))
            or action not in ("start", "cancel")
            or type(manual) is not bool
        ):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_SCAN", "Choose start or cancel.")
        library = server.COMPUTER_FOLDERS.library
        if action == "start":
            if manual and "folder_id" not in body and "folder_ids" not in body:
                server.COMPUTER_ART.purge(remove_files=True)
                invalidate = getattr(getattr(server, "COMPUTER_PRECACHE", None), "invalidate_caches", None)
                if callable(invalidate):
                    invalidate(artwork=True)
            try:
                status = _computer_library_call(lambda: library.start_scan(
                    manual=manual, folder_id=body.get("folder_id"), folder_ids=folder_ids,
                    subdir=body.get("subdir", "")))
            except ValueError as error:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_SCAN", str(error)) from error
            return handler._send_api_success(status)
        return handler._send_api_success(_computer_library_call(library.cancel))
    if path == "/api/v1/computer/stars":
        return handler._send_api_success(_computer_stars_call(server.COMPUTER_FOLDERS.stars.update, body))
    if path == "/api/v1/computer/loudness":
        if set(body) != {"id"} or not isinstance(body["id"], str):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_LOUDNESS", "Choose a file to measure.")
        try:
            data = _computer_library_call(server.COMPUTER_MEDIA.loudness, server.COMPUTER_FOLDERS, body["id"],
                                               lambda: server.client_went_away(handler.connection))
            return handler._send_api_success(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return handler._abort_relay_response()
    if path == "/api/v1/computer/book-extras/add":
        if set(body) != {"book_key", "filename", "data"}:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA", "Provide book_key, filename, and data.")
        data = server.BOOK_EXTRAS.add_extra(
            book_key=body["book_key"], filename=body["filename"], data_b64=body["data"],
        )
        return handler._send_api_success(data)
    if path == "/api/v1/computer/book-extras/remove":
        if set(body) != {"book_key", "storage_name"}:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA", "Provide book_key and storage_name.")
        data = server.BOOK_EXTRAS.remove_extra(
            book_key=body["book_key"], storage_name=body["storage_name"],
        )
        return handler._send_api_success(data)
    if path == "/api/v1/computer/playlist/export":
        data = _computer_library_call(export_computer_playlist, body, server.RUNTIME_PATHS, server.COMPUTER_FOLDERS)
        return handler._send_api_success(data)
    if path == "/api/v1/computer/play":
        if ("id" not in body or set(body) - {"id", "convert", "audio", "standby"}
                or type(body.get("convert", False)) is not bool or type(body.get("standby", False)) is not bool
                or ("audio" in body and (type(body["audio"]) is not int or body["audio"] < 0))):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_PLAY", "Choose a file to play.")
        try:
            data = _computer_library_call(server.COMPUTER_MEDIA.register, server.COMPUTER_FOLDERS, body["id"],
                                               lambda: server.client_went_away(handler.connection),
                                               body.get("convert", False), body.get("audio"),
                                               body.get("standby", False), retryable=False)
            return handler._send_api_success(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return handler._abort_relay_response()
    if path == "/api/v1/computer/precache/start":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Precache start accepts an empty JSON object.")
        return handler._send_api_success(server.COMPUTER_PRECACHE.start())
    if path == "/api/v1/computer/precache/cancel":
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "Precache cancel accepts an empty JSON object.")
        return handler._send_api_success(server.COMPUTER_PRECACHE.cancel())
    return server.ROUTE_NOT_HANDLED


def handle_computer_folders(handler, server, path: str, body: dict) -> None:
    folder = None
    removed = False
    library = server.COMPUTER_FOLDERS.library
    try:
        if path.endswith("/add"):
            if set(body) != {"path"}:
                raise ValueError("Enter a folder path.")
            folder = server.COMPUTER_FOLDERS.add(body["path"])
        elif path.endswith("/relocate"):
            if set(body) != {"id", "path"}:
                raise ValueError("Choose a saved folder and its new location.")
            folder = server.COMPUTER_FOLDERS.relocate(body["id"], body["path"])
        else:
            if set(body) != {"id"}:
                raise ValueError("Choose a folder to remove.")
            removed = server.COMPUTER_FOLDERS.remove(body["id"])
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
        server.COMPUTER_MEDIA.cancel_folder(folder["id"])
    else:
        if removed:
            server.COMPUTER_MEDIA.cancel_folder(body["id"])
        library.remove_folder(body["id"], removed)
    folders = server.COMPUTER_FOLDERS.list()
    data = {"folders": folders}
    if folder is not None:
        # A concurrent removal can take the folder out of this listing.
        data["folder"] = next((entry for entry in folders if entry["id"] == folder["id"]),
                              {"id": folder["id"], "path": folder["path"], "added": folder["added"],
                               "available": False})
    return handler._send_api_success(data)


def _computer_library_call(operation, *args, retryable=True):
    try:
        return operation(*args)
    except ConnectionAbortedError:
        raise
    except OSError as error:
        raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_LIBRARY_UNAVAILABLE",
                       "The library index could not be opened or saved.", retryable=retryable) from error


def _computer_stars_call(operation, *args):
    try:
        return operation(*args)
    except OSError as error:
        raise ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_STARS_UNAVAILABLE",
                       "Starred files could not be opened or saved.", retryable=True) from error


def handle_computer_library(handler, server, query: str) -> None:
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
    data, encoded = _computer_library_call(
        server.COMPUTER_FOLDERS.library.response_snapshot, int(since) if since is not None else None, gen,
        server._encode_computer_library)
    if encoded is None:
        return handler._send_api_success(data, compress="items" in data)
    prefix, compressed, crc = encoded
    request_id = getattr(handler, "request_id", None) or server.new_request_id()
    suffix = (json.dumps(request_id) + "}").encode("utf-8")
    gzipped = handler._client_accepts_gzip(handler.headers.get_all("Accept-Encoding", []))
    if gzipped:
        tail = zlib.compress(suffix, level=3, wbits=-15)
        trailer = struct.pack("<II", zlib.crc32(suffix, crc), (len(prefix) + len(suffix)) % 2**32)
        body = (compressed, tail, trailer)
    else:
        body = (prefix, suffix)
    handler._send_json_body(body, HTTPStatus.OK, request_id, compress=True, gzipped=gzipped)


# The queries the app makes: a folder cover, or a file picture at small or large size, optionally
# one of the file's embedded pictures (index 0 is the first in the file and the default).
_ART_FOLDER_QUERY = re.compile(r"folder=([0-9]{1,5})")
_ART_FILE_QUERY = re.compile(r"(size=large)?(?:(?(1)&)index=(0|[1-9][0-9]?))?")
ART_COUNT_HEADER = "X-WorldMedia-Art-Count"


def _art_query(query: str) -> tuple[bool, int | None, int]:
    """(large, folder depth, embedded picture index) for a picture query."""
    folder_art = _ART_FOLDER_QUERY.fullmatch(query)
    if folder_art:
        return False, int(folder_art[1]), 0
    file_art = _ART_FILE_QUERY.fullmatch(query)
    if file_art:
        return file_art[1] is not None, None, int(file_art[2] or 0)
    if "index=" in query:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ART_INDEX", "Choose a valid picture number.")
    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ART_SIZE", "Choose a valid picture size.")


def handle_computer_art(handler, server, method: str, identity: str, query: str) -> None:
    response_started = False
    try:
        server.validate_authenticated_get(handler.headers, handler.server.server_port, server.SESSION_TOKEN)
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Pictures support GET and HEAD only.")
        large, folder_depth, index = _art_query(query)
        validators = handler.headers.get_all("If-None-Match", [])
        if len(validators) > 1:
            raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "If-None-Match must appear at most once.")
        validator = validators[0] if validators else ""
        if not validator.isascii() or len(validator) > 1024 or re.search(r"[\r\n\0]", validator):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Picture cache validator is invalid.")
        answer = server.COMPUTER_ART.read(server.COMPUTER_FOLDERS, identity, large=large, folder_depth=folder_depth,
                                          index=index, client_gone=lambda: server.client_went_away(handler.connection))
        data, mime, etag = answer
        count = getattr(answer, "count", None)
        not_modified = any(value.strip().removeprefix("W/") in {"*", etag} for value in validator.split(","))
        handler.send_response(HTTPStatus.NOT_MODIFIED if not_modified else HTTPStatus.OK)
        if not not_modified:
            handler.send_header("Content-Type", mime)
            handler.send_header("Content-Length", str(len(data)))
        handler.send_header("ETag", etag)
        if type(count) is int and count > 0:
            # How many embedded pictures the file offers, so Now Playing can page through them.
            handler.send_header(ART_COUNT_HEADER, str(count))
        handler.send_header("Cache-Control", "private, max-age=86400")
        handler._send_upstream_safety_headers()
        handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
        response_started = True
        handler.end_headers()
        if not not_modified and method == "GET":
            handler.wfile.write(data)
    except ApiError as error:
        handler._send_api_error(error)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
    except OSError as error:
        if response_started:
            handler._abort_relay_response()
        else:
            handler.log_message("computer picture failure type=%s", type(error).__name__)
            handler._send_api_error(ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_ART_UNAVAILABLE",
                                          "The picture could not be read.", retryable=True))
    except Exception as error:
        computer_response_failed(handler, server, "picture", error, response_started)


def handle_computer_waveform(handler, server, method: str, identity: str) -> None:
    try:
        server.validate_authenticated_get(handler.headers, handler.server.server_port, server.SESSION_TOKEN)
        if method != "GET":
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Waveforms support GET only.")
        peaks = server.COMPUTER_WAVEFORM.read(
            server.COMPUTER_FOLDERS, identity, client_gone=lambda: server.client_went_away(handler.connection)
        )
        handler._send_api_success({"id": identity, "peaks": peaks})
    except ApiError as error:
        handler._send_api_error(error)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
    except Exception as error:
        computer_response_failed(handler, server, "waveform", error, False)


def handle_computer_media(handler, server, method: str, token: str, query: str, *, hls=False) -> None:
    return handle_local_media(handler, server, method, token, query, hls=hls)


def handle_local_media(handler, server, method: str, token: str, query: str, *, hls=False, open_clip=None) -> None:
    """Shared origin checks and byte streaming. Clip tokens have separate control routes."""
    response_started = False
    handle = None
    try:
        action = re.fullmatch(r"([0-9a-f]{64})/(release|keep)", token)
        if open_clip is None and action and method == "POST" and not query and (not hls or action[2] == "release"):
            server.validate_control_origin(handler.headers, handler.server.server_port, required=True)
            server.validate_token(handler.headers, server.SESSION_TOKEN)
            # A beacon may include a body. Close after replying to discard it.
            handler.close_connection = True
            if action[2] == "keep":
                server.COMPUTER_MEDIA.keep(action[1])
            else:
                server.COMPUTER_MEDIA.release(action[1], hls=hls)
            handler.send_response(HTTPStatus.NO_CONTENT)
            handler.send_header("Cache-Control", "no-store")
            handler._send_upstream_safety_headers()
            handler.send_header("X-Request-ID", handler.request_id)
            return handler.end_headers()
        server.validate_control_origin(handler.headers, handler.server.server_port, required=False)
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Media supports GET and HEAD only.")
        if query:
            raise ApiError(HTTPStatus.BAD_REQUEST, "QUERY_NOT_ALLOWED", "Media does not accept query parameters.")
        ranges = handler.headers.get_all("Range", []) if method == "GET" else []
        non_ascii_range = any(not value.isascii() for value in ranges)
        if open_clip is None and non_ascii_range:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_RANGE", "Media byte range is invalid.")
        options = {"hls": True, "head": method == "HEAD",
                   "client_gone": lambda: server.client_went_away(handler.connection)} if hls else {}
        if open_clip is None and not hls and ranges and handler.headers.get_all("X-Computer-Start") == ["1"]:
            options["start"] = True
        media = (open_clip(token) if open_clip is not None
                 else server.COMPUTER_MEDIA.open(server.COMPUTER_FOLDERS, token, **options))
        with media as (handle, size, mime):
            status, start, length = server.media_range([] if hls else ranges, size)
            if open_clip is not None and ranges and (non_ascii_range or status == HTTPStatus.OK):
                status, start, length = HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE, 0, 0
            if start:
                handle.seek(start)
            handler.send_response(status)
            handler.send_header("Content-Type", mime)
            handler.send_header("Content-Length", str(length))
            handler.send_header("Accept-Ranges", "bytes")
            if status == HTTPStatus.PARTIAL_CONTENT:
                handler.send_header("Content-Range", f"bytes {start}-{start + length - 1}/{size}")
            if status == HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE:
                handler.send_header("Content-Range", f"bytes */{size}")
            handler.send_header("Cache-Control", "no-store")
            if open_clip is not None:
                handler.send_header("Cross-Origin-Resource-Policy", "same-origin")
            handler._send_upstream_safety_headers()
            handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
            response_started = True
            handler.end_headers()
            if method == "GET":
                remaining = length
                while remaining:
                    wanted = min(remaining, server.MEDIA_CHUNK_SIZE)
                    chunk = handle.read(wanted)
                    if chunk:
                        handler.wfile.write(chunk)
                        remaining -= len(chunk)
                    if len(chunk) < wanted:
                        handler._abort_relay_response()
                        break
    except ApiError as error:
        handler._send_api_error(error)
    except ValueError:
        if open_clip is None or handle is None or not handle.closed:
            raise
        if response_started:
            handler._abort_relay_response()
        else:
            handler._send_api_error(ApiError(HTTPStatus.NOT_FOUND, "CLIP_NOT_FOUND", "This clip is unavailable."))
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
    except OSError:
        if response_started:
            handler._abort_relay_response()
        else:
            handler._send_api_error(ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "COMPUTER_MEDIA_UNAVAILABLE",
                                          "The file could not be read.", retryable=True))
    except Exception as error:
        computer_response_failed(handler, server, "media", error, response_started)


def handle_computer_book_extras_list(handler, server, query: str) -> None:
    try:
        params = urllib.parse.parse_qs(query, keep_blank_values=True, strict_parsing=True, max_num_fields=4) if query else {}
        if params.keys() - {"entry_id", "book_key"} or any(len(values) != 1 for values in params.values()):
            raise ValueError
        entry_id = params.get("entry_id", [""])[0]
        book_key = params.get("book_key", [""])[0]
        if len(entry_id) > 128 or len(book_key) > 512:
            raise ValueError
    except ValueError:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRAS_QUERY", "Invalid book extras parameters.") from None
    data = server.BOOK_EXTRAS.list_extras(server.COMPUTER_FOLDERS, entry_id=entry_id, book_key=book_key)
    return handler._send_api_success(data)


def handle_computer_book_extra(handler, server, method: str, token: str, query: str) -> None:
    response_started = False
    try:
        server.validate_authenticated_get(handler.headers, handler.server.server_port, server.SESSION_TOKEN)
        if method not in {"GET", "HEAD"}:
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "Companion images support GET and HEAD only.")
        page = 0
        if query:
            match = re.fullmatch(r"page=([0-9]{1,4})", query)
            if not match:
                raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOK_EXTRA_PAGE", "Choose a valid page number.")
            page = int(match[1])
        validators = handler.headers.get_all("If-None-Match", [])
        if len(validators) > 1:
            raise ApiError(HTTPStatus.BAD_REQUEST, "DUPLICATE_HEADER", "If-None-Match must appear at most once.")
        validator = validators[0] if validators else ""
        if not validator.isascii() or len(validator) > 1024 or re.search(r"[\r\n\0]", validator):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_VALIDATOR", "Cache validator is invalid.")
        data, mime, etag = server.BOOK_EXTRAS.read_image(server.COMPUTER_FOLDERS, token, page)
        not_modified = any(value.strip().removeprefix("W/") in {"*", etag} for value in validator.split(","))
        handler.send_response(HTTPStatus.NOT_MODIFIED if not_modified else HTTPStatus.OK)
        if not not_modified:
            handler.send_header("Content-Type", mime)
            handler.send_header("Content-Length", str(len(data)))
        handler.send_header("ETag", etag)
        handler.send_header("Cache-Control", "private, max-age=300")
        handler._send_upstream_safety_headers()
        handler.send_header("X-Request-ID", getattr(handler, "request_id", server.new_request_id()))
        response_started = True
        handler.end_headers()
        if not not_modified and method == "GET":
            handler.wfile.write(data)
    except ApiError as error:
        handler._send_api_error(error)
    except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
        handler._abort_relay_response()
    except OSError as error:
        if response_started:
            handler._abort_relay_response()
        else:
            handler.log_message("computer book extra failure type=%s", type(error).__name__)
            handler._send_api_error(ApiError(HTTPStatus.SERVICE_UNAVAILABLE, "BOOK_EXTRA_UNAVAILABLE",
                                             "The companion image could not be read.", retryable=True))
    except Exception as error:
        computer_response_failed(handler, server, "book-extra", error, response_started)


def computer_response_failed(handler, server, resource: str, error: Exception, response_started: bool) -> None:
    handler.log_message("computer %s failure type=%s", resource, type(error).__name__)
    if response_started:
        handler._abort_relay_response()
        return
    handler.close_connection = True
    handler._headers_buffer = []
    handler._send_api_error(ApiError(HTTPStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR",
                                  "The request could not be completed."))
