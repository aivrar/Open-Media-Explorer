"""Hardened catalog resolvers, bounded caches, and opaque artwork relay.

All dynamic provider URLs cross this module instead of the generic metadata
proxy.  The boundary deliberately keeps browser profile data (favorites,
settings, and EQ state) outside its storage tree.
"""
from __future__ import annotations

# The service module also exposes the original catalog API, including helpers
# used by the native adapters and their tests.
# ruff: noqa: F401
import contextlib
import datetime as _datetime
import email.utils
import hashlib
import heapq
import html
import io
import ipaddress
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
from dataclasses import dataclass, field
from html.parser import HTMLParser
from http import HTTPStatus
from http.client import IncompleteRead
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping

from worldmedia_catalog_assets import (
    ASSET_CACHE_TTL_SECONDS, ASSET_CACHE_VERSION, ASSET_TTL_SECONDS,
    MAX_ASSET_BYTES, MAX_ASSET_ENTRIES, MAX_ASSET_REGISTRATIONS, MAX_ASSET_TOTAL_BYTES,
    MAX_ICON_DIMENSION, MAX_ICON_ENTRIES, MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS,
    AssetBlob, AssetCache, AssetRegistration, AssetRegistry, normalize_artwork, validate_image,
    _ALLOWED_IMAGE_TYPES, _ARTWORK_FETCH_TYPES, _ASSET_FILE, _ASSET_TEMP, _GENERIC_BINARY_TYPES,
    _ICON_IMAGE_TYPES, _ICO_SIGNATURE, _KIND_MIME, _PNG_SIGNATURE, _dib_icon_to_png,
    _encode_png_rgba, _ico_to_png, _icon_error, _sniff_image_kind, _song_art_origin, _trim_trailing_bytes,
)
from worldmedia_catalog_cache import (
    CATALOG_CACHE_VERSION, MAX_CACHE_ENTRIES, MAX_CACHE_ENTRY_BYTES, MAX_CACHE_TOTAL_BYTES,
    MAX_PROVIDER_CACHE_ENTRIES, MAX_UPSTREAM_SECONDS, SOURCE_CHALLENGE_RETRY_SECONDS,
    BoundedFetcher, CacheRecord, CatalogCache, CatalogError, ChallengeHolds, Fetched, canonical_http_url,
    _CACHE_FILE, _CATALOG_TEMP, _CHALLENGE_STATUSES, _CONTROL, _ETAG, _IPV4_TEXT, _KeyLocks,
    _LOCAL_PATH, _SENSITIVE_QUERY, _SOURCE_ID, _challenge_error, _clone_connector,
    _contains_sensitive_persistence, _error, _exact_target, _fixed_url_target, _is_public_url_literal,
    _json_digest, _origin, _retry_after, _safe_etag, _safe_last_modified,
)
from worldmedia_catalog_parsers import (
    MAX_FEED_COMPRESSED_BYTES, MAX_FEED_DECODED_BYTES, MAX_FEED_ITEMS, MAX_OWNCAST_ITEMS,
    MAX_XML_ATTRIBUTES, MAX_XML_DEPTH, MAX_XML_ELEMENTS, MAX_XML_TEXT,
    attach_podcast_identities, bounded_text, normalize_owncast_snapshot, normalize_peertube_detail,
    parse_json_object, parse_owncast_home, parse_owncast_playlist, parse_podcast_feed,
    podcast_identifier, safe_xml_iterparse,
    _ATOM_NS, _BIDI_CONTROL, _ENCLOSURE_AUDIO_CODECS, _ENCLOSURE_AUDIO_EXTENSIONS, _ENCLOSURE_AUDIO_TYPES,
    _ENCLOSURE_CONTAINER_AUDIO_TYPES, _ENCLOSURE_GENERIC_TYPES, _ENCLOSURE_OGG_AUDIO_EXTENSIONS,
    _ENCLOSURE_REFUSED_CODECS, _ENCLOSURE_REFUSED_EXTENSIONS, _ENCLOSURE_VIDEO_CODECS,
    _ENCLOSURE_VIDEO_EXTENSIONS, _ENCLOSURE_VIDEO_TYPES, _PODCAST_NS, _PlainText, _UUID, _WHITESPACE,
    _children, _date, _element_text, _enclosure, _enclosure_kind, _enclosure_listed_before,
    _first, _first_itunes, _identifier_text, _integer, _is_itunes_namespace, _local, _m3u_metadata,
    _m3u_quotes_balanced, _namespace, _optional_url, _parse_feed_xml, _peertube_choice,
    _preferred_enclosures_first, _rating, _rss_artwork, _rss_enclosures, _rss_license,
    _split_unquoted, _validate_xml_tree,
)
from worldmedia_media import ResolvedTarget, SafeConnector
from worldmedia_security import ApiError


FIXED_METADATA_HOSTS = frozenset({
    "api.media.ccc.de",
    "media.ccc.de",
    "streaming.media.ccc.de",
    "gpodder.net",
    "www.gpodder.net",
    "sepiasearch.org",
    "directory.owncast.online",
    "owncast.directory",
})
OWNCAST_PLAYLIST_URL = "https://directory.owncast.online/api/iptv"
OWNCAST_HOME_URL = "https://owncast.directory/api/home"


def __getattr__(name: str):
    """Keep the former exception import available without loading XML at startup."""
    if name == "DefusedXmlException":
        from defusedxml.common import DefusedXmlException
        return DefusedXmlException
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


class CatalogService:
    """Coalesced, cached resolver service used by authenticated localhost APIs."""

    def __init__(
        self,
        cache_root: Path,
        *,
        connector: Any | None = None,
        clock: Any = time,
        cache: CatalogCache | None = None,
    ) -> None:
        self.connector = connector or SafeConnector()
        self.clock = clock
        self.cache = cache or CatalogCache(cache_root, clock=clock)
        self._cancel = threading.Event()
        self._challenge_holds = ChallengeHolds()
        self._locks = _KeyLocks()
        self._state_lock = threading.RLock()
        self._condition = threading.Condition(self._state_lock)
        self._active = 0
        self._closed = False
        self._cache_epoch = 0
        self._owncast_empty_confirmations = 0

    @staticmethod
    def _conditional(record: CacheRecord | None, slot: str = "primary") -> dict[str, str]:
        if not record:
            return {}
        validators = record.validators.get(slot, {})
        result: dict[str, str] = {}
        if validators.get("etag"):
            result["If-None-Match"] = validators["etag"]
        if validators.get("last_modified"):
            result["If-Modified-Since"] = validators["last_modified"]
        return result

    @staticmethod
    def _validators(fetched: Fetched) -> dict[str, str]:
        return {"etag": fetched.etag, "last_modified": fetched.last_modified}

    def _check_open(self) -> None:
        with self._state_lock:
            if self._closed:
                raise _error(HTTPStatus.SERVICE_UNAVAILABLE, "CATALOG_SERVICE_STOPPED", "Catalog service is stopping.", True)

    @contextlib.contextmanager
    def _operation(self):
        with self._condition:
            self._check_open()
            self._active += 1
        try:
            yield
        finally:
            with self._condition:
                self._active -= 1
                self._condition.notify_all()

    def _epoch(self) -> int:
        with self._state_lock:
            self._check_open()
            return self._cache_epoch

    def _put_if_current(self, epoch: int, *args, **kwargs) -> CacheRecord | None:
        with self._state_lock:
            if self._closed or epoch != self._cache_epoch:
                return None
            return self.cache.put(*args, **kwargs)

    def _refresh_if_current(self, epoch: int, *args, **kwargs) -> CacheRecord | None:
        with self._state_lock:
            if self._closed or epoch != self._cache_epoch:
                return None
            return self.cache.refresh(*args, **kwargs)

    def _result(self, value: Any, state: str, *, reason: str = "") -> Any:
        if not isinstance(value, dict):
            return value
        result = dict(value)
        result["cache"] = {"state": state, "stale": state == "stale"}
        if reason:
            result["cache"]["reason"] = reason[:64]
        return result

    def _stale_or_raise(self, record: CacheRecord | None, error: Exception) -> Any:
        if record is not None:
            code = error.code if isinstance(error, ApiError) else "CATALOG_REFRESH_FAILED"
            return self._result(record.value, "stale", reason=code)
        raise error

    def resolve_feed(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        with self._operation():
            return self._resolve_feed(payload)

    def _resolve_feed(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        if not isinstance(payload, Mapping) or set(payload) != {"url"} or not isinstance(payload.get("url"), str):
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_FEED_REQUEST", "Feed resolution requires one URL.")
        requested_url = canonical_http_url(payload["url"])
        provider = "feed"
        ttl = 30 * 60
        self._check_open()
        with self._locks.lease(f"{provider}:{requested_url}"):
            self._check_open()
            cache_epoch = self._epoch()
            record = self.cache.get(provider, requested_url)
            now = float(self.clock.time())
            if record and record.fresh(now):
                return self._result(attach_podcast_identities(
                    record.value,
                    requested_url,
                    identity_url=record.value.get("feed_identity_url")
                    if isinstance(record.value, Mapping) else None,
                ), "fresh")
            try:
                fetched = BoundedFetcher(self.connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                    requested_url,
                    accept="application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9",
                    allowed_types={"application/rss+xml", "application/atom+xml", "application/xml", "text/xml", "application/octet-stream"},
                    headers=self._conditional(record),
                    max_compressed=MAX_FEED_COMPRESSED_BYTES,
                    max_decoded=MAX_FEED_DECODED_BYTES,
                )
                if fetched.status == HTTPStatus.NOT_MODIFIED:
                    refreshed = self._refresh_if_current(cache_epoch, provider, requested_url, ttl=ttl)
                    if not refreshed:
                        raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_304_WITHOUT_CACHE", "Catalog cache validator had no usable record.", True)
                    return self._result(attach_podcast_identities(
                        refreshed.value,
                        requested_url,
                        identity_url=refreshed.value.get("feed_identity_url")
                        if isinstance(refreshed.value, Mapping) else None,
                    ), "revalidated")
                value = parse_podcast_feed(fetched.data, fetched.url)
                previous_identity = (
                    record.value.get("feed_identity_url")
                    if record and isinstance(record.value, Mapping) else None
                )
                value = attach_podcast_identities(
                    value,
                    requested_url,
                    canonical_http_url(fetched.url),
                    identity_url=previous_identity,
                )
                stored = self._put_if_current(
                    cache_epoch,
                    provider,
                    requested_url,
                    value,
                    ttl=ttl,
                    validators={"primary": self._validators(fetched)},
                )
                return self._result(value, "updated" if stored else "uncached")
            except (ApiError, OSError, ValueError) as error:
                if record is not None:
                    code = error.code if isinstance(error, ApiError) else "CATALOG_REFRESH_FAILED"
                    return self._result(attach_podcast_identities(
                        record.value,
                        requested_url,
                        identity_url=record.value.get("feed_identity_url")
                        if isinstance(record.value, Mapping) else None,
                    ), "stale", reason=code)
                raise

    def resolve_peertube(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        with self._operation():
            return self._resolve_peertube(payload)

    def _resolve_peertube(self, payload: Mapping[str, Any]) -> dict[str, Any]:
        if not isinstance(payload, Mapping) or set(payload) != {"watch_url", "uuid"}:
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_PEERTUBE_REQUEST", "PeerTube resolution requires watch URL and UUID only.")
        watch_value = payload.get("watch_url")
        uuid_value = payload.get("uuid")
        if not isinstance(watch_value, str) or not isinstance(uuid_value, str) or not _UUID.fullmatch(uuid_value.strip()):
            raise _error(HTTPStatus.BAD_REQUEST, "PEERTUBE_UUID_INVALID", "PeerTube video UUID is invalid.")
        video_uuid = uuid_value.strip().lower()
        watch_url = canonical_http_url(watch_value)
        watch_path = urllib.parse.unquote(urllib.parse.urlsplit(watch_url).path)
        watch_match = re.fullmatch(r"/(videos/watch|w)/([A-Za-z0-9_-]{8,64})/?", watch_path)
        if not watch_match:
            raise _error(HTTPStatus.BAD_REQUEST, "PEERTUBE_WATCH_URL_INVALID", "PeerTube watch URL does not match the UUID.")
        watch_route, watch_identifier = watch_match.groups()
        if watch_route == "videos/watch" and (
            not _UUID.fullmatch(watch_identifier) or watch_identifier.lower() != video_uuid
        ):
            raise _error(HTTPStatus.BAD_REQUEST, "PEERTUBE_WATCH_URL_INVALID", "PeerTube watch URL does not match the UUID.")
        if watch_route == "w" and _UUID.fullmatch(watch_identifier) and watch_identifier.lower() != video_uuid:
            raise _error(HTTPStatus.BAD_REQUEST, "PEERTUBE_WATCH_URL_INVALID", "PeerTube watch URL does not match the UUID.")
        origin = _origin(watch_url)
        detail_url = f"{origin}/api/v1/videos/{video_uuid}"
        key = f"{origin}\n{video_uuid}"
        provider = "peertube-detail"
        ttl = 10 * 60
        self._check_open()
        with self._locks.lease(f"{provider}:{key}"):
            self._check_open()
            cache_epoch = self._epoch()
            record = self.cache.get(provider, key)
            now = float(self.clock.time())
            if record and record.fresh(now):
                return self._result(record.value, "fresh")
            connector = _clone_connector(self.connector, _exact_target(origin))
            try:
                fetched = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                    detail_url,
                    accept="application/json",
                    allowed_types={"application/json", "application/problem+json"},
                    headers=self._conditional(record),
                    max_compressed=2 * 1024 * 1024,
                    max_decoded=4 * 1024 * 1024,
                )
                if fetched.status == HTTPStatus.NOT_MODIFIED:
                    refreshed = self._refresh_if_current(cache_epoch, provider, key, ttl=ttl)
                    if not refreshed:
                        raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_304_WITHOUT_CACHE", "Catalog cache validator had no usable record.", True)
                    return self._result(refreshed.value, "revalidated")
                if _origin(fetched.url) != origin:
                    raise _error(HTTPStatus.FORBIDDEN, "PEERTUBE_CROSS_ORIGIN_REDIRECT", "PeerTube detail redirected off its exact origin.")
                detail = parse_json_object(fetched.data, code="PEERTUBE_JSON_INVALID")
                value = normalize_peertube_detail(detail, watch_url, video_uuid)
                stored = self._put_if_current(
                    cache_epoch,
                    provider,
                    key,
                    value,
                    ttl=ttl,
                    validators={"primary": self._validators(fetched)},
                )
                return self._result(value, "updated" if stored else "uncached")
            except (ApiError, OSError, ValueError) as error:
                # A cached public video may survive a temporary transport or
                # provider outage, but it must never override a new,
                # authoritative private/unpublished/malformed response.
                if isinstance(error, ApiError) and not error.retryable:
                    raise
                return self._stale_or_raise(record, error)

    def owncast_snapshot(self) -> dict[str, Any]:
        with self._operation():
            return self._owncast_snapshot()

    def _owncast_snapshot(self) -> dict[str, Any]:
        provider = "owncast-snapshot"
        key = "directory-v1"
        ttl = 2 * 60
        self._check_open()
        with self._locks.lease(f"{provider}:{key}"):
            self._check_open()
            cache_epoch = self._epoch()
            record = self.cache.get(provider, key)
            now = float(self.clock.time())
            if record and record.fresh(now):
                return self._result(record.value, "fresh")
            connector = _clone_connector(
                self.connector,
                _fixed_url_target({OWNCAST_PLAYLIST_URL, OWNCAST_HOME_URL}),
            )
            try:
                playlist = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                    OWNCAST_PLAYLIST_URL,
                    accept="application/vnd.apple.mpegurl,application/x-mpegURL,text/plain;q=0.8",
                    allowed_types={"application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "text/plain", "application/octet-stream"},
                    headers=self._conditional(record, "playlist"),
                    max_compressed=4 * 1024 * 1024,
                    max_decoded=4 * 1024 * 1024,
                )
                home = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                    OWNCAST_HOME_URL,
                    # The fixed Owncast directory endpoint currently serves
                    # its JSON document as text/plain. Bytes still cross the
                    # strict JSON-object parser below; HTML and malformed text
                    # remain failures rather than empty snapshots.
                    accept="application/json,text/plain;q=0.8",
                    allowed_types={"application/json", "text/plain"},
                    headers=self._conditional(record, "home"),
                    max_compressed=4 * 1024 * 1024,
                    max_decoded=8 * 1024 * 1024,
                )
                if playlist.status == HTTPStatus.NOT_MODIFIED and home.status == HTTPStatus.NOT_MODIFIED:
                    refreshed = self._refresh_if_current(cache_epoch, provider, key, ttl=ttl)
                    if not refreshed:
                        raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_304_WITHOUT_CACHE", "Catalog cache validator had no usable record.", True)
                    return self._result(refreshed.value, "revalidated")
                if playlist.status == HTTPStatus.NOT_MODIFIED:
                    playlist = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                        OWNCAST_PLAYLIST_URL,
                        accept="application/vnd.apple.mpegurl,application/x-mpegURL,text/plain;q=0.8",
                        allowed_types={"application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "text/plain", "application/octet-stream"},
                        max_compressed=4 * 1024 * 1024,
                        max_decoded=4 * 1024 * 1024,
                    )
                if home.status == HTTPStatus.NOT_MODIFIED:
                    home = BoundedFetcher(connector, clock=self.clock, cancel=self._cancel, holds=self._challenge_holds).fetch(
                        OWNCAST_HOME_URL,
                        accept="application/json,text/plain;q=0.8",
                        allowed_types={"application/json", "text/plain"},
                        max_compressed=4 * 1024 * 1024,
                        max_decoded=8 * 1024 * 1024,
                    )
                playlist_count = len(parse_owncast_playlist(playlist.data))
                value = normalize_owncast_snapshot(playlist.data, home.data)
                if playlist_count and not value["items"]:
                    raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_RATING_JOIN_FAILED", "Owncast streams could not be joined to trusted rating metadata.", True)
                if record and record.value.get("items") and not value["items"]:
                    self._owncast_empty_confirmations += 1
                    if self._owncast_empty_confirmations < 2:
                        return self._result(record.value, "stale", reason="SUSPICIOUS_EMPTY_REFRESH")
                else:
                    self._owncast_empty_confirmations = 0
                stored = self._put_if_current(
                    cache_epoch,
                    provider,
                    key,
                    value,
                    ttl=ttl,
                    validators={
                        "playlist": self._validators(playlist),
                        "home": self._validators(home),
                    },
                )
                if value["items"]:
                    self._owncast_empty_confirmations = 0
                return self._result(value, "updated" if stored else "uncached")
            except (ApiError, OSError, ValueError) as error:
                self._owncast_empty_confirmations = 0
                return self._stale_or_raise(record, error)

    def clear_cache(self) -> dict[str, int]:
        with self._state_lock:
            self._check_open()
            self._cache_epoch += 1
            return {"catalog_records_removed": self.cache.clear()}

    def shutdown(self, timeout: float = 5.0) -> bool:
        deadline = time.monotonic() + max(0.0, float(timeout))
        with self._condition:
            self._closed = True
            self._cache_epoch += 1
            self._cancel.set()
            while self._active:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    return False
                self._condition.wait(min(remaining, 0.1))
            return True


# Wildcard imports used to include the exception, now provided by __getattr__.
__all__ = [name for name in globals() if not name.startswith("_")] + ["DefusedXmlException"]  # noqa: F822
