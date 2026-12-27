"""Authenticated mpv install and embedded-player routes.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services through `server.<NAME>` at call time, so tests
can patch those names. Playback never accepts a filesystem path: load takes a
Computer library id and the host resolves it.
"""
from __future__ import annotations

import re
from http import HTTPStatus

from worldmedia_security import ApiError


_POST_ONLY = {
    "/api/v1/mpv/install",
    "/api/v1/mpv/install/cancel",
    "/api/v1/mpv/uninstall",
    "/api/v1/mpv/player/load",
    "/api/v1/mpv/player/control",
}
_GET_ONLY = {
    "/api/v1/mpv/audio-pcm",
    "/api/v1/mpv/status",
    "/api/v1/mpv/player/status",
}
_DESTINATIONS = {"portable", "user"}
_LOAD_FIELDS = {"item_id", "start", "paused", "volume", "muted", "bounds", "picture", "keep_awake", "flip_h"}


def handle_get(handler, server, path: str, query: str):
    """Answer an authenticated GET for an mpv route; ROUTE_NOT_HANDLED otherwise."""

    if path in _POST_ONLY:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/mpv/status":
        data = dict(server.MPV_MANAGER.status())
        data["embedded_supported"] = bool(server.MPV_HOST.ensure_panel())
        return handler._send_api_success(data)
    if path == "/api/v1/mpv/player/status":
        return handler._send_api_success(server.MPV_HOST.status())
    if path == "/api/v1/mpv/audio-pcm":
        return handler._send_audio_pcm(query, server.MPV_HOST.audio_pcm_packet)
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path: str, body: dict):
    """Answer a validated POST (body already read) for an mpv route; ROUTE_NOT_HANDLED otherwise."""

    if path in _GET_ONLY:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    if path == "/api/v1/mpv/install":
        destination = _destination(body, default="portable")
        result = server.MPV_MANAGER.start_install(destination)
        return handler._send_api_success(
            result, status=HTTPStatus.OK if result["state"] == "ready" and not result.get("installing") else HTTPStatus.ACCEPTED,
        )
    if path == "/api/v1/mpv/install/cancel":
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST,
                "UNEXPECTED_FIELDS",
                "mpv cancellation accepts an empty JSON object.",
            )
        return handler._send_api_success(server.MPV_MANAGER.cancel_install())
    if path == "/api/v1/mpv/uninstall":
        destination = _destination(body, default=None)
        with server.MPV_HOST.operation_lock:
            result = server.MPV_MANAGER.uninstall(destination, before_remove=server.MPV_HOST.release_player)
        return handler._send_api_success(result)
    if path == "/api/v1/mpv/player/load":
        load_gen = server.MPV_HOST.current_load_gen()
        client_id, seq = _request_order(handler)
        with server.MPV_HOST.operation_lock:
            result = _load(server, body, load_gen=load_gen, client_id=client_id, seq=seq)
        return handler._send_api_success(result)
    if path == "/api/v1/mpv/player/control":
        client_id, seq = _request_order(handler)
        result = _control(server, body, client_id=client_id, seq=seq)
        return handler._send_api_success(result)
    return server.ROUTE_NOT_HANDLED


def _request_order(handler) -> tuple[str | None, int | None]:
    headers = getattr(handler, "headers", {})
    client_id = headers.get("X-WorldMedia-Mpv-Client")
    if client_id is not None and not (
        isinstance(client_id, str) and re.fullmatch(r"[0-9]{1,16}-[0-9a-fA-F]{1,64}", client_id)
    ):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Invalid mpv client identifier.")
    raw = headers.get("X-WorldMedia-Mpv-Seq")
    if raw is None:
        return client_id, None
    if not (isinstance(raw, str) and re.fullmatch(r"[0-9]{1,16}", raw) and 0 < int(raw) < 2**53):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Invalid mpv request sequence.")
    return client_id, int(raw)


def _destination(body: dict, *, default: str | None) -> str | None:
    if set(body) - {"destination"}:
        raise ApiError(
            HTTPStatus.BAD_REQUEST,
            "UNEXPECTED_FIELDS",
            "mpv request contains unsupported fields.",
        )
    if "destination" not in body:
        return default
    destination = body.get("destination")
    if not isinstance(destination, str) or destination not in _DESTINATIONS:
        raise ApiError(
            HTTPStatus.BAD_REQUEST,
            "INVALID_DESTINATION",
            "mpv destination must be portable or user.",
        )
    return destination


def _load(server, body: dict, *, load_gen: int, client_id: str | None = None, seq: int | None = None) -> dict:
    if not isinstance(body, dict) or set(body) - _LOAD_FIELDS or "item_id" not in body:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_LOAD", "Choose a library video.")
    if not isinstance(body.get("item_id"), str):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ITEM", "Choose a library video.")
    if "flip_h" in body and not isinstance(body["flip_h"], bool):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Flip flag is invalid.")
    if "picture" in body and not isinstance(body["picture"], dict):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Picture settings are invalid.")
    return server.MPV_HOST.load_computer_file(
        server.COMPUTER_FOLDERS,
        body["item_id"],
        load_gen=load_gen,
        client_id=client_id,
        seq=seq,
        start_seconds=body["start"] if "start" in body else 0.0,
        paused=body["paused"] if "paused" in body else False,
        volume=body["volume"] if "volume" in body else None,
        muted=body["muted"] if "muted" in body else None,
        flip_h=body.get("flip_h"),
        picture=body.get("picture"),
        keep_awake=body["keep_awake"] if "keep_awake" in body else None,
        bounds=body["bounds"] if "bounds" in body else None,
    )


def _control(server, body: dict, *, client_id: str | None = None, seq: int | None = None) -> dict:
    if not isinstance(body, dict) or "action" not in body or not isinstance(body.get("action"), str):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_ACTION", "Unknown mpv action.")
    params = {key: value for key, value in body.items() if key != "action"}
    if "stop_token" in params:
        raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "mpv control contains unsupported fields.")
    if body["action"].strip().lower() == "stop" and not params:
        # Wake a load that owns operation_lock before waiting to clean up the host.
        stop_token = server.MPV_HOST.cancel_load(client_id=client_id, seq=seq)
        if stop_token is None:
            return server.MPV_HOST.status()
        params["stop_token"] = stop_token
    with server.MPV_HOST.operation_lock:
        return server.MPV_HOST.control(body["action"], **params)
