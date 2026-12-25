"""Authenticated mpv install and embedded-player routes.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services through `server.<NAME>` at call time, so tests
can patch those names. Playback never accepts a filesystem path: load takes a
Computer library id and the host resolves it.
"""
from __future__ import annotations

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
    "/api/v1/mpv/status",
    "/api/v1/mpv/player/status",
}
_DESTINATIONS = {"portable", "user"}
_LOAD_FIELDS = {"item_id", "start", "paused", "volume", "muted", "bounds", "picture", "keep_awake"}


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
        with server.MPV_HOST.operation_lock:
            result = _load(server, body)
        return handler._send_api_success(result)
    if path == "/api/v1/mpv/player/control":
        with server.MPV_HOST.operation_lock:
            result = _control(server, body)
        return handler._send_api_success(result)
    return server.ROUTE_NOT_HANDLED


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


def _load(server, body: dict) -> dict:
    if not isinstance(body, dict) or set(body) - _LOAD_FIELDS or "item_id" not in body:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_LOAD", "Choose a library video.")
    if not isinstance(body.get("item_id"), str):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_COMPUTER_ITEM", "Choose a library video.")
    if "picture" in body and not isinstance(body["picture"], dict):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_ARGUMENT", "Picture settings are invalid.")
    return server.MPV_HOST.load_computer_file(
        server.COMPUTER_FOLDERS,
        body["item_id"],
        start_seconds=body["start"] if "start" in body else 0.0,
        paused=body["paused"] if "paused" in body else False,
        volume=body["volume"] if "volume" in body else None,
        muted=body["muted"] if "muted" in body else None,
        picture=body.get("picture"),
        keep_awake=body["keep_awake"] if "keep_awake" in body else None,
        bounds=body["bounds"] if "bounds" in body else None,
    )


def _control(server, body: dict) -> dict:
    if not isinstance(body, dict) or "action" not in body or not isinstance(body.get("action"), str):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MPV_ACTION", "Unknown mpv action.")
    params = {key: value for key, value in body.items() if key != "action"}
    return server.MPV_HOST.control(body["action"], **params)
