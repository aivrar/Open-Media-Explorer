"""Browser tab control routes: page actions, bookmarks, PCM audio and preview artwork.

Every function takes the request handler and the worldmedia_server module
(`server`) and reads services and helpers through `server.<NAME>` at call
time, so patches and reassignments on worldmedia_server stay in effect.
"""
from __future__ import annotations

import math
from http import HTTPStatus

from worldmedia_browser_filters import FilterFetchError
from worldmedia_security import ApiError


_FILTERS = "/api/v1/browser/filters"
_FILTER_POSTS = {_FILTERS + "/" + action for action in
                 ("add-url", "import-text", "toggle", "refresh", "remove", "custom")}


def handle_get(handler, server, path: str, query: str):
    """Answer an authenticated GET for a browser route; ROUTE_NOT_HANDLED otherwise."""
    if path == "/api/v1/browser/state":
        return handler._send_api_success(server.BROWSER_HOST.state())
    if path == _FILTERS:
        return handler._send_api_success(server.BROWSER_FILTERS.state())
    if path in _FILTER_POSTS:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    if path == "/api/v1/browser/bookmarks":
        return handler._send_api_success({"bookmarks": server.BROWSER_BOOKMARKS.list()})
    if path == "/api/v1/browser/audio-pcm":
        return handler._send_audio_pcm(query, server.BROWSER_HOST.read_audio_pcm)
    if path in {"/api/v1/browser/action", "/api/v1/browser/bookmarks/save", "/api/v1/browser/bookmarks/remove", "/api/v1/browser/bookmarks/reorder", "/api/v1/browser/bookmarks/restore-defaults", "/api/v1/browser/preview-artwork"}:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "POST is required.")
    return server.ROUTE_NOT_HANDLED


def handle_post(handler, server, path: str, body: dict):
    """Answer a validated POST (body already read) for a browser route; ROUTE_NOT_HANDLED otherwise."""
    if path == "/api/v1/browser/action":
        return handler._send_api_success(handle_browser_action(handler, server, body))
    if path == _FILTERS:
        raise ApiError(HTTPStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "GET is required.")
    if path in _FILTER_POSTS:
        return handler._send_api_success(_change_filters(server, path.rsplit("/", 1)[1], body))
    if path == "/api/v1/browser/bookmarks/save":
        try:
            return handler._send_api_success(server.BROWSER_BOOKMARKS.save(body))
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOKMARK", str(error)) from error
    if path == "/api/v1/browser/bookmarks/remove":
        try:
            if set(body) != {"id"}:
                raise ValueError("Bookmark removal requires only its ID.")
            return handler._send_api_success({"bookmarks": server.BROWSER_BOOKMARKS.remove(body["id"])})
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOKMARK", str(error)) from error
    if path == "/api/v1/browser/bookmarks/reorder":
        try:
            if set(body) != {"ids"}:
                raise ValueError("Bookmark reordering requires only an ids list.")
            return handler._send_api_success({"bookmarks": server.BROWSER_BOOKMARKS.reorder(body["ids"])})
        except ValueError as error:
            raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BOOKMARK", str(error)) from error
    if path == "/api/v1/browser/bookmarks/restore-defaults":
        return handler._send_api_success({"bookmarks": server.BROWSER_BOOKMARKS.restore_defaults()})
    if path == "/api/v1/browser/preview-artwork":
        return handler._send_api_success(handle_browser_preview_artwork(handler, server, body))
    return server.ROUTE_NOT_HANDLED


def _change_filters(server, action: str, body: dict) -> dict:
    store = server.BROWSER_FILTERS
    fields = set(body)
    try:
        if action == "add-url" and fields in ({"url"}, {"url", "title"}):
            result = store.add_url(body["url"], body.get("title", ""))
        elif action == "import-text" and fields == {"title", "content"}:
            result = store.import_text(body["title"], body["content"])
        elif action == "toggle" and fields == {"builtin_enabled"}:
            result = store.set_builtin(body["builtin_enabled"])
        elif action == "toggle" and fields == {"id", "enabled"}:
            result = store.toggle(body["id"], body["enabled"])
        elif action == "refresh" and (not fields or (fields == {"id"} and isinstance(body["id"], str))):
            # A batch can update some lists even if another download fails.
            try:
                return store.refresh(body.get("id"))
            finally:
                server.BROWSER_HOST.filters_changed()
        elif action == "remove" and fields == {"id"}:
            result = store.remove(body["id"])
        elif action == "custom" and fields == {"content"}:
            result = store.set_custom(body["content"])
        else:
            raise ValueError("Missing or unexpected Shield filter fields.")
    except ValueError as error:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_FILTER", str(error)) from error
    except FilterFetchError as error:
        raise ApiError(HTTPStatus.BAD_GATEWAY, "FILTER_DOWNLOAD_FAILED", str(error), retryable=True) from error
    except OSError as error:
        raise ApiError(HTTPStatus.INTERNAL_SERVER_ERROR, "FILTER_STORAGE_FAILED",
                       "Could not save Shield filters in the data folder.", retryable=True) from error
    server.BROWSER_HOST.filters_changed()
    return result


def handle_browser_action(handler, server, body: dict) -> dict:
    action = str(body.get("action") or "").strip().lower()
    try:
        if action == "navigate":
            return server.BROWSER_HOST.navigate(str(body.get("url") or ""))
        if action == "back":
            return server.BROWSER_HOST.go_back()
        if action == "forward":
            return server.BROWSER_HOST.go_forward()
        if action == "reload":
            return server.BROWSER_HOST.reload()
        if action == "stop":
            return server.BROWSER_HOST.stop()
        if action == "mute":
            return server.BROWSER_HOST.set_muted(bool(body.get("muted")))
        if action == "video_flip":
            if set(body) != {"action", "flipped"} or not isinstance(body.get("flipped"), bool):
                raise ValueError("Video flip flag must be a boolean.")
            return server.BROWSER_HOST.set_video_flip(body["flipped"])
        if action == "volume":
            return server.BROWSER_HOST.set_volume(body.get("volume"), cmd_seq=body.get("seq"))
        if action == "seek":
            return server.BROWSER_HOST.seek_media(body.get("position"), cmd_seq=body.get("seq"))
        if action == "adblock":
            return server.BROWSER_HOST.set_adblock(bool(body.get("enabled", True)))
        if action == "fullscreen-mode":
            if set(body) != {"action", "mode"}:
                raise ValueError("Choose a video full screen mode.")
            return server.BROWSER_HOST.set_fullscreen_mode(body["mode"])
        if action == "bounds":
            def _num(key: str) -> float:
                val = body.get(key, 0)
                if type(val) is bool:
                    raise ValueError(f"Invalid bounds value for {key}.")
                num = float(0 if val is None else val)
                if not math.isfinite(num):
                    raise ValueError(f"Non-finite bounds value for {key}.")
                return num

            return server.BROWSER_HOST.set_bounds(
                _num("left"),
                _num("top"),
                _num("width"),
                _num("height"),
                _num("viewport_w"),
                _num("viewport_h"),
                bool(body.get("visible", False)),
            )
        if action == "pause_media":
            return server.BROWSER_HOST.pause_media(auto_mute_fallback=bool(body.get("auto_mute_fallback", True)))
        if action == "toggle_play":
            raw_play = body.get("play")
            return server.BROWSER_HOST.toggle_play(play=None if raw_play is None else bool(raw_play))
        if action == "eq":
            return server.BROWSER_HOST.set_eq(body.get("curve"))
        if action == "inspect":
            return {"page": server.BROWSER_HOST.inspect_page(), "state": server.BROWSER_HOST.state()}
        if action == "collect":
            return {"collected": server.BROWSER_HOST.collect_links(), "state": server.BROWSER_HOST.state()}
        if action == "capture_preview":
            return {"preview": server.BROWSER_HOST.capture_preview(), "state": server.BROWSER_HOST.state()}
        if action == "clear_cookies":
            return server.BROWSER_HOST.clear_cookies()
    except (ValueError, TypeError) as error:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_ACTION", str(error)) from error
    except TimeoutError as error:
        raise ApiError(HTTPStatus.GATEWAY_TIMEOUT, "BROWSER_TIMEOUT", str(error), retryable=True) from error
    raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_ACTION", "Unknown browser action.")


def handle_browser_preview_artwork(handler, server, body: dict) -> dict:
    if not isinstance(body, dict) or not set(body).issubset({"url", "item_id"}):
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", "Preview artwork requires url and item_id.")
    raw_url = str(body.get("url") or "").strip()
    item_id = str(body.get("item_id") or "").strip() or "browser-preview"
    if len(item_id) > 512:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", "Preview item ID is too long.")
    try:
        clean_url = server.normalize_web_url(raw_url)
    except ValueError as error:
        raise ApiError(HTTPStatus.BAD_REQUEST, "INVALID_BROWSER_PREVIEW", str(error)) from error

    save_caches = bool(server.load_cache_policy(server.RUNTIME_PATHS.state_root).get("save_caches", True))
    direct_art = server.youtube_thumbnail_url(clean_url)
    if direct_art:
        try:
            registration = server.ASSET_REGISTRY.register({
                "url": direct_art,
                "source_id": "browser",
                "item_id": item_id,
            })
            relay_url = registration.public_data()["relay_url"]
            return {"relay_url": relay_url, "artwork_url": direct_art}
        except Exception:
            return {"relay_url": "", "artwork_url": ""}

    cached = server.WEB_PREVIEW_CACHE.get(clean_url) if save_caches else None
    if cached is not None:
        if not cached:
            return {"relay_url": "", "artwork_url": ""}
        try:
            registration = server.ASSET_REGISTRY.register({
                "url": cached,
                "source_id": "browser",
                "item_id": item_id,
            })
            relay_url = registration.public_data()["relay_url"]
            return {"relay_url": relay_url, "artwork_url": cached}
        except Exception:
            return {"relay_url": "", "artwork_url": ""}

    candidates = server._fetch_web_page_artwork_candidates(clean_url, cancel=server.CATALOG_SERVICE._cancel)[:5]
    slots_exhausted = False
    for cand in candidates:
        acquired = server.ASSET_SLOTS.acquire(timeout=2.0)
        if not acquired:
            slots_exhausted = True
            break
        registration = None
        try:
            registration = server.ASSET_REGISTRY.register({
                "url": cand,
                "source_id": "browser",
                "item_id": item_id,
            })
            server.ASSET_REGISTRY.read(registration.token)
            relay_url = registration.public_data()["relay_url"]
            server.WEB_PREVIEW_CACHE.set(clean_url, cand, save_caches=save_caches)
            return {"relay_url": relay_url, "artwork_url": cand}
        except Exception:
            if registration is not None:
                try:
                    server.ASSET_REGISTRY.expire(registration.token)
                except Exception:
                    pass
            continue
        finally:
            server.ASSET_SLOTS.release()

    if not slots_exhausted:
        server.WEB_PREVIEW_CACHE.set(clean_url, "", save_caches=save_caches)
    return {"relay_url": "", "artwork_url": ""}
