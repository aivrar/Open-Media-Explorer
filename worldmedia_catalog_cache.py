"""Shared catalog URL policy, bounded fetching and persistent JSON cache."""
from __future__ import annotations

import contextlib
import datetime as _datetime
import email.utils
import hashlib
import ipaddress
import json
import os
import re
import tempfile
import threading
import time
import urllib.parse
import zlib
from dataclasses import dataclass, field
from http import HTTPStatus
from http.client import IncompleteRead
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping

from worldmedia_media import ResolvedTarget, SafeConnector, Upstream
from worldmedia_security import ApiError


CATALOG_CACHE_VERSION = 1
MAX_CACHE_ENTRIES = 256
MAX_PROVIDER_CACHE_ENTRIES = 64
MAX_CACHE_ENTRY_BYTES = 2 * 1024 * 1024
MAX_CACHE_TOTAL_BYTES = 64 * 1024 * 1024
MAX_UPSTREAM_SECONDS = 30.0
SOURCE_CHALLENGE_RETRY_SECONDS = 60 * 60
_CHALLENGE_STATUSES = frozenset({HTTPStatus.FORBIDDEN, HTTPStatus.TOO_MANY_REQUESTS, HTTPStatus.SERVICE_UNAVAILABLE})

_CACHE_FILE = re.compile(r"^[a-z0-9-]{1,64}-[0-9a-f]{64}\.json$")
_CATALOG_TEMP = re.compile(r"^\.catalog-[A-Za-z0-9_-]+\.tmp$")
_SOURCE_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
_SENSITIVE_QUERY = re.compile(
    r"(?i)(?:^|[_-])(?:access|auth|credential|key|pass|password|secret|sig|signature|token)(?:$|[_-])"
)
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_LOCAL_PATH = re.compile(r"(?i)(?:[a-z]:[\\/](?:users|windows|programdata)|/(?:home|users|etc|proc|sys)/)")
_IPV4_TEXT = re.compile(r"(?<![0-9.])(?:\d{1,3}\.){3}\d{1,3}(?![0-9.])")
_ETAG = re.compile(r'^(?:W/)?"[^\x00-\x20"\x7f]{0,1000}"$')


class CatalogError(ApiError):
    """Safe public failure raised at the catalog boundary."""

    __slots__ = ("retry_after",)

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        retryable: bool = False,
        retry_after: int | None = None,
    ) -> None:
        super().__init__(status, code, message, retryable)
        self.retry_after = (
            max(0, min(int(retry_after), 24 * 60 * 60))
            if isinstance(retry_after, int) and not isinstance(retry_after, bool)
            else None
        )


def _error(
    status: int,
    code: str,
    message: str,
    retryable: bool = False,
    *,
    retry_after: int | None = None,
) -> CatalogError:
    return CatalogError(status, code, message, retryable, retry_after)


def canonical_http_url(value: str, *, trailing_slash: bool = False) -> str:
    """Return a deterministic HTTP(S) URL without credentials or a fragment."""

    if not isinstance(value, str):
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_URL", "Catalog URL is invalid.")
    value = value.strip()
    if not value or len(value) > 8192 or _CONTROL.search(value) or "\\" in value:
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_URL", "Catalog URL is invalid.")
    if re.search(r"%(?![0-9a-fA-F]{2})", value):
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_URL", "Catalog URL is invalid.")
    try:
        parsed = urllib.parse.urlsplit(value)
        port = parsed.port
    except (TypeError, ValueError):
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_URL", "Catalog URL is invalid.") from None
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise _error(HTTPStatus.BAD_REQUEST, "UNSUPPORTED_CATALOG_SCHEME", "Catalog URL must use HTTP or HTTPS.")
    if parsed.username is not None or parsed.password is not None or "%" in parsed.netloc.rsplit("@", 1)[-1]:
        raise _error(HTTPStatus.BAD_REQUEST, "CATALOG_CREDENTIALS_REJECTED", "Credentials and encoded hosts are not allowed.")
    host = (parsed.hostname or "").rstrip(".").lower()
    if not host:
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_HOST", "Catalog host is missing.")
    try:
        ascii_host = host.encode("idna").decode("ascii")
    except UnicodeError:
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_HOST", "Catalog host is invalid.") from None
    try:
        ipaddress.ip_address(ascii_host.split("%", 1)[0])
        is_ip = True
    except ValueError:
        is_ip = False
    if not is_ip:
        labels = ascii_host.split(".")
        if (
            len(ascii_host) > 253
            or any(not label or len(label) > 63 for label in labels)
            or any(not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", label) for label in labels)
        ):
            raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_HOST", "Catalog host is invalid.")
    if port == 0:
        raise _error(HTTPStatus.BAD_REQUEST, "INVALID_CATALOG_PORT", "Catalog port is invalid.")
    default_port = 443 if scheme == "https" else 80
    display_host = f"[{ascii_host}]" if ":" in ascii_host else ascii_host
    netloc = display_host if not port or port == default_port else f"{display_host}:{port}"
    path = parsed.path or "/"
    if trailing_slash:
        path = path.rstrip("/") + "/"
    return urllib.parse.urlunsplit((scheme, netloc, path, parsed.query, ""))


def _origin(url: str) -> str:
    parsed = urllib.parse.urlsplit(canonical_http_url(url))
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, "", "", ""))


def _is_public_url_literal(url: str) -> bool:
    """Reject catalog-provided local/private literals before they reach UI state.

    Hostname DNS is still re-resolved and pinned by the native media/asset
    registries. This early check closes the obvious localhost and literal-IP
    cases without pretending that string validation replaces connect-time SSRF
    enforcement.
    """

    try:
        host = (urllib.parse.urlsplit(canonical_http_url(url)).hostname or "").rstrip(".").lower()
    except CatalogError:
        return False
    if not host or host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return False
    try:
        from worldmedia_media import _is_global_address
        ipaddress.ip_address(host.split("%", 1)[0])
        return _is_global_address(host)
    except ValueError:
        return True


def _retry_after(value: str | None, now: float) -> int | None:
    if not value or len(value) > 128 or _CONTROL.search(value):
        return None
    value = value.strip()
    if value.isdecimal():
        return min(int(value), 24 * 60 * 60)
    try:
        parsed = email.utils.parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=_datetime.timezone.utc)
        return max(0, min(int(parsed.timestamp() - now), 24 * 60 * 60))
    except (TypeError, ValueError, OverflowError):
        return None


def _safe_etag(value: str | None) -> str:
    value = (value or "").strip()
    return value if _ETAG.fullmatch(value) else ""


def _safe_last_modified(value: str | None) -> str:
    value = (value or "").strip()
    if not value or len(value) > 128 or _CONTROL.search(value):
        return ""
    try:
        parsed = email.utils.parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=_datetime.timezone.utc)
        return email.utils.format_datetime(parsed.astimezone(_datetime.timezone.utc), usegmt=True)
    except (TypeError, ValueError, OverflowError):
        return ""


def _json_digest(value: Any) -> str:
    encoded = json.dumps(
        value,
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
        allow_nan=False,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _contains_sensitive_persistence(value: Any) -> bool:
    """Reject values that could place credentials or local details on disk."""

    if isinstance(value, dict):
        return any(_contains_sensitive_persistence(key) or _contains_sensitive_persistence(item) for key, item in value.items())
    if isinstance(value, (list, tuple)):
        return any(_contains_sensitive_persistence(item) for item in value)
    if not isinstance(value, str):
        return False
    lowered = value.lower()
    if any(marker in lowered for marker in (
        "x-worldmedia-token", "authorization:", "cookie:", "set-cookie:", "x-api-key",
        "file://", "\\appdata\\",
        "127.0.0.1", "169.254.169.254", "localhost", "[::1]",
    )):
        return True
    if _LOCAL_PATH.search(value):
        return True
    for candidate in _IPV4_TEXT.findall(value):
        try:
            if not ipaddress.ip_address(candidate).is_global:
                return True
        except ValueError:
            continue
    if lowered.startswith(("http://", "https://")):
        try:
            parsed = urllib.parse.urlsplit(value)
            if parsed.username is not None or parsed.password is not None:
                return True
            try:
                address = ipaddress.ip_address((parsed.hostname or "").split("%", 1)[0])
                if not address.is_global:
                    return True
            except ValueError:
                pass
            for name, _item in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True, max_num_fields=128):
                if _SENSITIVE_QUERY.search(name):
                    return True
        except ValueError:
            return True
    return False


@dataclass(slots=True)
class CacheRecord:
    provider: str
    key_digest: str
    value: Any
    stored_at: float
    fresh_until: float
    validators: dict[str, dict[str, str]]

    def fresh(self, now: float) -> bool:
        return self.fresh_until > now


class CatalogCache:
    """Versioned JSON cache constrained to one dedicated native cache folder."""

    def __init__(
        self,
        cache_root: Path,
        *,
        clock: Any = time,
        max_entries: int = MAX_CACHE_ENTRIES,
        max_total_bytes: int = MAX_CACHE_TOTAL_BYTES,
        max_entry_bytes: int = MAX_CACHE_ENTRY_BYTES,
    ) -> None:
        self.cache_root = Path(cache_root).resolve()
        self.root = (self.cache_root / "catalog-v1").resolve()
        self.root.relative_to(self.cache_root)
        self.clock = clock
        self.max_entries = max(1, int(max_entries))
        self.max_total_bytes = max(1024, int(max_total_bytes))
        self.max_entry_bytes = max(1024, int(max_entry_bytes))
        self._lock = threading.RLock()
        self._entry_sizes: dict[str, tuple[int, str]] = {}
        self._total_bytes = 0
        self._available = False
        self._ensure_storage()

    def _ensure_storage(self) -> bool:
        """Open the optional cache without making app startup depend on disk space."""

        with self._lock:
            try:
                if self._available and self.root.is_dir() and not self.root.is_symlink():
                    return True
                self._available = False
                self.root.mkdir(parents=True, exist_ok=True)
                if self.root.is_symlink() or not self.root.is_dir():
                    return False
                self._cleanup_temps()
                self._prune_locked()
                self._available = True
                return True
            except OSError:
                self._available = False
                return False

    def _cleanup_temps(self) -> None:
        for path in self.root.iterdir():
            if path.is_file() and not path.is_symlink() and _CATALOG_TEMP.fullmatch(path.name):
                path.unlink(missing_ok=True)

    @staticmethod
    def _digest(key: str) -> str:
        return hashlib.sha256(key.encode("utf-8")).hexdigest()

    def _path(self, provider: str, key: str) -> Path:
        if not _SOURCE_ID.fullmatch(provider):
            raise ValueError("invalid cache provider")
        return self.root / f"{provider}-{self._digest(key)}.json"

    def _forget_locked(self, filename: str) -> None:
        previous = self._entry_sizes.pop(filename, None)
        if previous:
            self._total_bytes = max(0, self._total_bytes - previous[0])

    def get(self, provider: str, key: str) -> CacheRecord | None:
        path = self._path(provider, key)
        if not self._ensure_storage():
            return None
        with self._lock:
            if not path.is_file() or path.is_symlink():
                return None
            try:
                size = path.stat().st_size
                if size > self.max_entry_bytes:
                    raise ValueError("oversize cache record")
                with path.open("rb") as handle:
                    raw = handle.read(self.max_entry_bytes + 1)
                if len(raw) > self.max_entry_bytes:
                    raise ValueError("oversize cache record")
                payload = json.loads(raw.decode("utf-8"))
                expected = self._digest(key)
                if (
                    not isinstance(payload, dict)
                    or payload.get("version") != CATALOG_CACHE_VERSION
                    or payload.get("provider") != provider
                    or payload.get("key_digest") != expected
                    or not isinstance(payload.get("stored_at"), (int, float))
                    or not isinstance(payload.get("fresh_until"), (int, float))
                    or "value" not in payload
                    or payload.get("value_sha256") != _json_digest(payload["value"])
                ):
                    raise ValueError("invalid cache record")
                validators = payload.get("validators", {})
                if not isinstance(validators, dict):
                    raise ValueError("invalid validators")
                clean_validators: dict[str, dict[str, str]] = {}
                for slot, item in validators.items():
                    if not isinstance(slot, str) or not _SOURCE_ID.fullmatch(slot) or not isinstance(item, dict):
                        raise ValueError("invalid validators")
                    etag = _safe_etag(item.get("etag") if isinstance(item.get("etag"), str) else "")
                    modified = _safe_last_modified(item.get("last_modified") if isinstance(item.get("last_modified"), str) else "")
                    clean_validators[slot] = {"etag": etag, "last_modified": modified}
                previous = self._entry_sizes.get(path.name)
                self._total_bytes += size - (previous[0] if previous else 0)
                self._entry_sizes[path.name] = (size, provider)
                os.utime(path, None)
                return CacheRecord(
                    provider=provider,
                    key_digest=expected,
                    value=payload["value"],
                    stored_at=float(payload["stored_at"]),
                    fresh_until=float(payload["fresh_until"]),
                    validators=clean_validators,
                )
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, TypeError, ValueError, RecursionError):
                with contextlib.suppress(OSError):
                    path.unlink(missing_ok=True)
                self._forget_locked(path.name)
                return None

    def put(
        self,
        provider: str,
        key: str,
        value: Any,
        *,
        ttl: float,
        validators: Mapping[str, Mapping[str, str]] | None = None,
    ) -> CacheRecord | None:
        if not self._ensure_storage():
            return None
        try:
            if _contains_sensitive_persistence(value):
                return None
        except RecursionError:
            return None
        now = float(self.clock.time())
        clean_validators: dict[str, dict[str, str]] = {}
        for slot, item in (validators or {}).items():
            if not isinstance(slot, str) or not _SOURCE_ID.fullmatch(slot):
                continue
            clean_validators[slot] = {
                "etag": _safe_etag(item.get("etag", "")),
                "last_modified": _safe_last_modified(item.get("last_modified", "")),
            }
        try:
            value_sha256 = _json_digest(value)
        except (TypeError, ValueError, RecursionError):
            return None
        record = {
            "version": CATALOG_CACHE_VERSION,
            "provider": provider,
            "key_digest": self._digest(key),
            "stored_at": now,
            "fresh_until": now + max(1.0, float(ttl)),
            "validators": clean_validators,
            "value_sha256": value_sha256,
            "value": value,
        }
        try:
            encoded = (json.dumps(record, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
        except (TypeError, ValueError, RecursionError):
            return None
        if len(encoded) > self.max_entry_bytes:
            return None
        path = self._path(provider, key)
        try:
            with self._lock:
                self._atomic_write(path, encoded)
                previous = self._entry_sizes.get(path.name)
                self._total_bytes += len(encoded) - (previous[0] if previous else 0)
                self._entry_sizes[path.name] = (len(encoded), provider)
                provider_count = sum(
                    1 for _size, entry_provider in self._entry_sizes.values()
                    if entry_provider == provider
                )
                if (len(self._entry_sizes) > self.max_entries
                        or self._total_bytes > self.max_total_bytes
                        or provider_count > MAX_PROVIDER_CACHE_ENTRIES):
                    self._prune_locked()
        except OSError:
            self._available = False
            return None
        return CacheRecord(provider, record["key_digest"], value, now, record["fresh_until"], clean_validators)

    def refresh(self, provider: str, key: str, *, ttl: float) -> CacheRecord | None:
        current = self.get(provider, key)
        if not current:
            return None
        return self.put(provider, key, current.value, ttl=ttl, validators=current.validators)

    def _atomic_write(self, path: Path, data: bytes) -> None:
        path.resolve().relative_to(self.root)
        descriptor, temporary_name = tempfile.mkstemp(prefix=".catalog-", suffix=".tmp", dir=self.root)
        temporary = Path(temporary_name)
        try:
            with os.fdopen(descriptor, "wb") as handle:
                descriptor = -1
                handle.write(data)
                handle.flush()
                # Catalog responses are validated disposable cache data. The
                # atomic replace is enough for readers; a power-loss fragment
                # is rejected by the stored digest on the next launch.
            os.replace(temporary, path)
        finally:
            if descriptor >= 0:
                with contextlib.suppress(OSError):
                    os.close(descriptor)
            temporary.unlink(missing_ok=True)

    def _prune_locked(self) -> None:
        candidates: list[tuple[float, int, Path, str]] = []
        for path in self.root.glob("*.json"):
            if path.is_symlink() or not _CACHE_FILE.fullmatch(path.name):
                continue
            try:
                stat = path.stat()
            except OSError:
                continue
            provider = path.name.rsplit("-", 1)[0]
            candidates.append((stat.st_mtime, stat.st_size, path, provider))
        provider_counts: dict[str, int] = {}
        keep: list[tuple[float, int, Path, str]] = []
        raw_provider_counts: dict[str, int] = {}
        for _mtime, _size, _path, provider in candidates:
            raw_provider_counts[provider] = raw_provider_counts.get(provider, 0) + 1
        for candidate in sorted(candidates, key=lambda item: item[0], reverse=True):
            provider = candidate[3]
            count = provider_counts.get(provider, 0)
            provider_limit = max(1, int(MAX_PROVIDER_CACHE_ENTRIES * 0.90)) \
                if raw_provider_counts[provider] > MAX_PROVIDER_CACHE_ENTRIES \
                else MAX_PROVIDER_CACHE_ENTRIES
            if count >= provider_limit:
                candidate[2].unlink(missing_ok=True)
                continue
            provider_counts[provider] = count + 1
            keep.append(candidate)
        total = sum(item[1] for item in keep)
        over_limit = len(keep) > self.max_entries or total > self.max_total_bytes
        target_entries = max(1, int(self.max_entries * 0.90)) if over_limit else self.max_entries
        target_bytes = max(1024, int(self.max_total_bytes * 0.90)) \
            if over_limit else self.max_total_bytes
        while len(keep) > target_entries or total > target_bytes:
            _mtime, size, path, _provider = keep.pop()
            path.unlink(missing_ok=True)
            total -= size
        self._entry_sizes = {
            path.name: (size, provider) for _mtime, size, path, provider in keep
        }
        self._total_bytes = total

    def clear(self) -> int:
        """Delete only recognized catalog records below this dedicated root."""

        removed = 0
        if not self._ensure_storage():
            return removed
        with self._lock:
            try:
                paths = list(self.root.iterdir())
            except OSError:
                self._available = False
                return removed
            for path in paths:
                if path.is_symlink() or not path.is_file() or not (
                    _CACHE_FILE.fullmatch(path.name) or _CATALOG_TEMP.fullmatch(path.name)
                ):
                    continue
                path.resolve().relative_to(self.root)
                try:
                    path.unlink(missing_ok=True)
                    removed += 1
                except OSError:
                    continue
            self._prune_locked()
        return removed


@dataclass(slots=True)
class Fetched:
    status: int
    data: bytes
    content_type: str
    url: str
    etag: str
    last_modified: str
    retry_after: int | None = None
    body_bytes: int = field(default=0, compare=False)


def _challenge_error(retry_after: int) -> CatalogError:
    # Retryable like any other upstream outage, so cached data can still be
    # served. The retry-after (at least an hour) spaces any retry, and the
    # caller's ChallengeHolds stops a fresh fetch of the same URL before it ends.
    return _error(
        HTTPStatus.BAD_GATEWAY,
        "CATALOG_SOURCE_CHALLENGE",
        "Catalog source is asking for a browser check and is not answering apps right now.",
        True,
        retry_after=retry_after,
    )


class ChallengeHolds:
    """Memory of browser-check answers, keyed by the exact request URL.

    While a URL's retry-after lasts, BoundedFetcher answers that same URL with
    the challenge error and the time left instead of asking again. Other URLs,
    even on the same host or CDN, are unaffected.
    """

    MAX_URLS = 1024

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._until: dict[str, float] = {}

    def _prune_locked(self, now: float) -> None:
        for key in [key for key, until in self._until.items() if until <= now]:
            del self._until[key]

    def remaining(self, url: str, now: float) -> int:
        with self._lock:
            self._prune_locked(now)  # Every ended hold goes, not only this URL's.
            until = self._until.get(url)
            if until is None:
                return 0
            return max(1, int(until - now + 0.999))

    def hold(self, url: str, now: float, seconds: int) -> None:
        with self._lock:
            self._prune_locked(now)
            self._until[url] = max(self._until.get(url, 0.0), now + max(0, seconds))
            # When full, drop the hold that ends soonest. That one URL may then
            # be asked again a little early, which is acceptable.
            while len(self._until) > self.MAX_URLS:
                del self._until[min(self._until, key=self._until.__getitem__)]

    def __len__(self) -> int:
        with self._lock:
            return len(self._until)


class BoundedFetcher:
    def __init__(
        self,
        connector: Any,
        *,
        clock: Any = time,
        cancel: threading.Event | None = None,
        holds: ChallengeHolds | None = None,
    ) -> None:
        self.connector = connector
        self.clock = clock
        self.cancel = cancel
        self.holds = holds

    def fetch(
        self,
        url: str,
        *,
        accept: str,
        allowed_types: Iterable[str],
        headers: Mapping[str, str] | None = None,
        max_compressed: int = 4 * 1024 * 1024,
        max_decoded: int = 8 * 1024 * 1024,
    ) -> Fetched:
        request_headers = {"Accept": accept, **dict(headers or {})}
        hold_key = ""
        if self.holds is not None:
            try:
                hold_key = canonical_http_url(url)
            except CatalogError:
                hold_key = ""
            held = self.holds.remaining(hold_key, float(self.clock.time())) if hold_key else 0
            if held:
                raise _challenge_error(held)
        deadline = float(self.clock.monotonic()) + MAX_UPSTREAM_SECONDS
        upstream = None

        def time_left():
            if self.cancel is not None and self.cancel.is_set():
                raise _error(HTTPStatus.REQUEST_TIMEOUT, "CATALOG_CANCELLED", "Catalog request was cancelled.")
            remaining = deadline - float(self.clock.monotonic())
            if remaining <= 0:
                raise _error(HTTPStatus.GATEWAY_TIMEOUT, "CATALOG_TOTAL_TIMEOUT",
                             "Catalog source took too long to respond.", True)
            return remaining

        # Ask for gzip: the bounded decoder below enforces both limits, and a
        # large feed or list is often a fifth of its size compressed.
        compressed = 0
        decoded = bytearray()
        try:
            options = {"time_left": time_left} if isinstance(self.connector, SafeConnector) else {}
            upstream = self.connector.open(url, method="GET", headers=request_headers, cancel=self.cancel,
                                           accept_gzip=True, **options)
            time_left()
            response = upstream.response
            status = int(response.status)
            content_type = (response.getheader("Content-Type", "") or "").split(";", 1)[0].strip().lower()
            etag = _safe_etag(response.getheader("ETag"))
            modified = _safe_last_modified(response.getheader("Last-Modified"))
            retry = _retry_after(response.getheader("Retry-After"), float(self.clock.time()))
            if status == HTTPStatus.NOT_MODIFIED:
                return Fetched(status, b"", content_type, upstream.url, etag, modified, retry)
            if status in _CHALLENGE_STATUSES and (
                (response.getheader("Cf-Mitigated", "") or "").strip().lower() == "challenge"
            ):
                # The source answered with a browser check page instead of data.
                # Report it plainly and back off; never try to pass the check.
                delay = min(24 * 60 * 60, max(SOURCE_CHALLENGE_RETRY_SECONDS, retry or 0))
                if self.holds is not None and hold_key:
                    self.holds.hold(hold_key, float(self.clock.time()), delay)
                raise _challenge_error(delay)
            if status == HTTPStatus.TOO_MANY_REQUESTS:
                raise _error(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    "CATALOG_RATE_LIMITED",
                    "Catalog source asked the app to retry later.",
                    True,
                    retry_after=retry,
                )
            if status < 200 or status >= 300:
                retryable = status >= 500 or status in {HTTPStatus.REQUEST_TIMEOUT, HTTPStatus.TOO_MANY_REQUESTS}
                raise _error(
                    HTTPStatus.BAD_GATEWAY,
                    "CATALOG_UPSTREAM_STATUS",
                    "Catalog source returned an unusable response.",
                    retryable,
                    retry_after=retry,
                )
            allowed = tuple(item.lower() for item in allowed_types)
            if not content_type or not any(content_type == item or (item.endswith("/*") and content_type.startswith(item[:-1])) for item in allowed):
                raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_CONTENT_TYPE", "Catalog source returned an unexpected content type.")
            encoding = (response.getheader("Content-Encoding", "identity") or "identity").strip().lower()
            if encoding not in {"identity", "gzip", "deflate"}:
                raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_ENCODING_UNSUPPORTED", "Catalog response encoding is unsupported.")
            # An uncompressed body is already the decoded body, so it is bound
            # by the decoded limit; max_compressed bounds compressed bytes only.
            wire_limit = max_decoded if encoding == "identity" else max_compressed
            length_value = response.getheader("Content-Length")
            if length_value:
                if not length_value.strip().isdecimal() or int(length_value) > wire_limit:
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_BODY_TOO_LARGE", "Catalog response is too large.")
            decoder = None
            if encoding == "gzip":
                decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
            elif encoding == "deflate":
                decoder = zlib.decompressobj()
            read_options = {"time_left": time_left} if isinstance(upstream, Upstream) else {}
            for chunk in upstream.iter_chunks(cancel=self.cancel, **read_options):
                compressed += len(chunk)
                time_left()
                if compressed > wire_limit:
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_BODY_TOO_LARGE", "Catalog response is too large.")
                try:
                    output = decoder.decompress(chunk, max_decoded - len(decoded) + 1) if decoder else chunk
                except zlib.error:
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_DECOMPRESSION_FAILED", "Catalog response compression is invalid.") from None
                decoded.extend(output)
                if len(decoded) > max_decoded or (decoder and decoder.unconsumed_tail):
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_DECODED_TOO_LARGE", "Decoded catalog response is too large.")
            time_left()
            if decoder:
                try:
                    decoded.extend(decoder.flush(max_decoded - len(decoded) + 1))
                except zlib.error:
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_DECOMPRESSION_FAILED", "Catalog response compression is invalid.") from None
                if len(decoded) > max_decoded or not decoder.eof:
                    raise _error(HTTPStatus.BAD_GATEWAY, "CATALOG_DECOMPRESSION_FAILED", "Catalog response compression is invalid.")
            return Fetched(status, bytes(decoded), content_type, upstream.url, etag, modified, retry,
                           body_bytes=max(compressed, len(decoded)))
        except IncompleteRead as error:
            time_left()
            truncated = _error(HTTPStatus.BAD_GATEWAY, "CATALOG_BODY_TRUNCATED",
                               "Catalog source ended before its response was complete.", True)
            truncated.body_bytes = max(compressed + len(error.partial), len(decoded))
            raise truncated from error
        except (ApiError, OSError, ValueError) as error:
            # Imports sharing a byte budget must also charge for bytes read
            # before a failed or interrupted response.
            try:
                time_left()
            except CatalogError as interrupted:
                interrupted.body_bytes = max(compressed, len(decoded))
                raise interrupted from error
            error.body_bytes = max(compressed, len(decoded))
            raise
        finally:
            if upstream is not None:
                upstream.close()


class _KeyLocks:
    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._values: dict[str, tuple[threading.Lock, int]] = {}

    class _Lease:
        def __init__(self, owner: "_KeyLocks", key: str, lock: threading.Lock) -> None:
            self.owner = owner
            self.key = key
            self.lock = lock

        def __enter__(self):
            self.lock.acquire()
            return self

        def __exit__(self, _type, _value, _traceback):
            self.lock.release()
            with self.owner._guard:
                current = self.owner._values.get(self.key)
                if current and current[0] is self.lock:
                    if current[1] <= 1:
                        self.owner._values.pop(self.key, None)
                    else:
                        self.owner._values[self.key] = (self.lock, current[1] - 1)

    def lease(self, key: str) -> "_KeyLocks._Lease":
        with self._guard:
            lock, count = self._values.get(key, (threading.Lock(), 0))
            self._values[key] = (lock, count + 1)
        return self._Lease(self, key, lock)


def _clone_connector(connector: Any, policy: Callable[[ResolvedTarget], bool]) -> Any:
    """Clone the production connector so its redirect checks use *policy*."""

    if isinstance(connector, SafeConnector):
        previous = connector.target_policy

        def combined(target: ResolvedTarget) -> bool:
            return (previous(target) if previous else True) and policy(target)

        return SafeConnector(
            resolver=connector.resolver,
            address_policy=connector.address_policy,
            ssl_context=connector.ssl_context,
            connect_timeout=connector.connect_timeout,
            header_timeout=connector.header_timeout,
            idle_timeout=connector.idle_timeout,
            target_policy=combined,
        )
    factory = getattr(connector, "with_target_policy", None)
    if callable(factory):
        return factory(policy)
    # Test connectors may already model redirects.  Resolve the initial target
    # here; production never reaches this fallback because it is SafeConnector.
    target = connector.resolve

    class Checked:
        def resolve(self, url: str):
            resolved = target(url)
            if not policy(resolved):
                raise _error(HTTPStatus.FORBIDDEN, "CATALOG_TARGET_REJECTED", "Catalog target is not approved.")
            return resolved

        def open(self, url: str, **kwargs):
            self.resolve(url)
            return connector.open(url, **kwargs)

    return Checked()


def _exact_target(origin: str) -> Callable[[ResolvedTarget], bool]:
    parsed = urllib.parse.urlsplit(origin)

    def policy(target: ResolvedTarget) -> bool:
        return target.scheme == parsed.scheme and target.host == parsed.hostname and target.port == (parsed.port or (443 if parsed.scheme == "https" else 80))

    return policy


def _fixed_url_target(urls: Iterable[str]) -> Callable[[ResolvedTarget], bool]:
    approved = frozenset(canonical_http_url(url) for url in urls)
    return lambda target: canonical_http_url(target.url) in approved
