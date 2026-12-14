"""Capture routes: download and recording jobs, the downloads folder and the FFmpeg tool.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services and helpers through `server.<NAME>` at call
time, so patches and reassignments on worldmedia_server stay in effect.
"""
from __future__ import annotations

import re
from http import HTTPStatus

from worldmedia_security import ApiError


def handle_get(handler, server, path: str, query: str):
    """Answer an authenticated GET for a capture route; ROUTE_NOT_HANDLED otherwise."""
    if path.startswith("/api/v1/tools/ffmpeg/"):
        path = "/api/v1" + path.removeprefix("/api/v1/tools")
    if path == "/api/v1/ffmpeg/status":
        return handler._send_api_success(server.FFMPEG_SERVICE.status().as_data())
    if path in {"/api/v1/jobs/download", "/api/v1/jobs/record"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/jobs":
        return handler._send_api_success({
            "jobs": server.JOB_REGISTRY.snapshots(),
            "recording_limit": server.JOB_REGISTRY.max_recordings,
        })
    if path.startswith("/api/v1/jobs/"):
        if path.endswith("/stop") or path.endswith("/cancel"):
            raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
        job_id = path.removeprefix("/api/v1/jobs/")
        if not job_id or "/" in job_id:
            raise ApiError(HTTPStatus.NOT_FOUND, "ROUTE_NOT_FOUND", "Control route was not found.")
        return handler._send_api_success(server.JOB_REGISTRY.snapshot(job_id))
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path: str, body: dict):
    """Answer a validated POST (body already read) for a capture route; ROUTE_NOT_HANDLED otherwise."""
    if path.startswith("/api/v1/tools/ffmpeg/"):
        path = "/api/v1" + path.removeprefix("/api/v1/tools")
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
        return handler._send_api_success(
            server.DOWNLOAD_SERVICE.start(media_id), status=HTTPStatus.ACCEPTED,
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
        if not isinstance(profile, str) or profile not in {"compact", "balanced", "high"}:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_RECORDING_PROFILE", "Recording quality is invalid."
            )
        delivery = body.get("delivery")
        if "delivery" in body and (
            not isinstance(delivery, str) or delivery not in {"live", "on-demand", "unknown"}
        ):
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_MEDIA_DELIVERY", "Media delivery is invalid.")
        eq = server.normalize_recording_eq(body.get("eq"))
        relay_origin = f"http://127.0.0.1:{handler.server.server_port}"
        return handler._send_api_success(
            server.RECORDING_SERVICE.start(media_id, profile, relay_origin, eq, delivery=delivery),
            status=HTTPStatus.ACCEPTED,
        )
    if path == "/api/v1/downloads/open-folder":
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                "Open downloads folder accepts an empty JSON object.",
            )
        return handler._send_api_success({
            "opened": True, "path": server.DOWNLOAD_SERVICE.open_downloads_folder(),
        })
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
        if not isinstance(destination, str) or destination not in {"portable", "LocalAppData"}:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_DESTINATION",
                "FFmpeg destination must be portable or LocalAppData.",
            )
        result = server.FFMPEG_SERVICE.start_install(destination, force=path.endswith("/repair")).as_data()
        return handler._send_api_success(
            result, status=HTTPStatus.OK if result["state"] == "ready" and not result.get("installing") else HTTPStatus.ACCEPTED,
        )
    if path == "/api/v1/ffmpeg/cancel":
        if body:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS",
                "FFmpeg cancellation accepts an empty JSON object.",
            )
        return handler._send_api_success(server.FFMPEG_SERVICE.cancel_install().as_data())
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
        if not isinstance(destination, str) or destination not in {"portable", "LocalAppData"}:
            raise ApiError(
                HTTPStatus.BAD_REQUEST, "INVALID_DESTINATION",
                "FFmpeg destination must be portable or LocalAppData.",
            )
        return handler._send_api_success(server.FFMPEG_SERVICE.remove(destination).as_data())
    match = re.fullmatch(r"/api/v1/jobs/([A-Za-z0-9_-]{16,128})/(stop|cancel)", path)
    if match:
        if body:
            raise ApiError(HTTPStatus.BAD_REQUEST, "UNEXPECTED_FIELDS", "This operation accepts an empty JSON object.")
        job_id, action = match.groups()
        job = server.JOB_REGISTRY.request_stop(job_id) if action == "stop" else server.JOB_REGISTRY.request_cancel(job_id)
        return handler._send_api_success(job.to_public())
    return server.ROUTE_NOT_HANDLED
