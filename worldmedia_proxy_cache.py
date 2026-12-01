"""Stale-While-Revalidate disk cache for catalog proxy responses and Web preview artwork.

All cached files live strictly inside ``<state_root>/cache/`` so the existing
Settings > Cache policy (enable/disable, auto-dump age, size limit, and Purge)
governs them automatically without ever touching user data.
"""
from __future__ import annotations

import concurrent.futures
import gzip
import hashlib
import json
import os
import re
import threading
import time
import urllib.parse
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any


MAX_PROXY_CACHE_RAW_BYTES = 25 * 1024 * 1024
MAX_PROXY_CACHE_GZ_BYTES = 12 * 1024 * 1024
MAX_WEB_PREVIEW_ENTRIES = 512
WEB_PREVIEW_HIT_TTL_SECONDS = 7 * 86400.0
WEB_PREVIEW_MISS_TTL_SECONDS = 6 * 3600.0

_RADIO_BROWSER_MIRROR_RE = re.compile(r"^[a-z0-9-]+\.api\.radio-browser\.info$")
_SAFE_HEADER_VALUE_RE = re.compile(r"^[^\r\n\0]{1,512}$")


def is_cacheable_proxy_url(url: str) -> bool:
    """Return True only for stable public catalog GET URLs safe to cache on disk."""
    try:
        parsed = urllib.parse.urlsplit(str(url or "").strip())
    except ValueError:
        return False
    if parsed.scheme != "https":
        return False
    host = (parsed.hostname or "").lower()
    path = parsed.path or ""
    if host == "iptv-org.github.io":
        return path.startswith("/api/") and path.endswith(".json")
    if _RADIO_BROWSER_MIRROR_RE.fullmatch(host) and host != "all.api.radio-browser.info":
        if not path.startswith("/json/stations/search"):
            return False
        qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
        order = [v.strip().lower() for v in qs.get("order", [])]
        if "random" in order:
            return False
        return True
    if host == "archive.org":
        return path in {"/advancedsearch.php"} or path.startswith("/metadata/")
    if host == "images-api.nasa.gov":
        return path == "/search"
    if host == "commons.wikimedia.org":
        return path == "/w/api.php"
    if host in {"librivox.org", "www.librivox.org"}:
        return path.rstrip("/") == "/api/feed/audiobooks"
    return False


def canonical_proxy_cache_key(url: str) -> str:
    """Build a stable SHA-256 cache key that survives Radio Browser mirror rotation."""
    parsed = urllib.parse.urlsplit(str(url or "").strip())
    host = (parsed.hostname or "").lower()
    if _RADIO_BROWSER_MIRROR_RE.fullmatch(host) and host != "all.api.radio-browser.info":
        host = "radio-browser.canonical"
    elif host == "www.librivox.org":
        host = "librivox.org"
    params = sorted(urllib.parse.parse_qsl(parsed.query, keep_blank_values=True))
    norm_query = urllib.parse.urlencode(params, doseq=True)
    canonical = f"https://{host}{parsed.path}" + (f"?{norm_query}" if norm_query else "")
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def decompress_gzip_bounded(raw: bytes, max_bytes: int = MAX_PROXY_CACHE_RAW_BYTES) -> bytes:
    """Decompress a complete gzip body, refusing to inflate past ``max_bytes``.

    Raises ValueError for a gzip bomb and for corrupt or truncated data, so a
    tiny hostile upstream body can never balloon into gigabytes in memory.
    """
    data = bytes(raw)
    out = bytearray()
    while True:
        decompressor = zlib.decompressobj(16 + zlib.MAX_WBITS)
        try:
            out += decompressor.decompress(data, max_bytes - len(out) + 1)
        except zlib.error as error:
            raise ValueError("gzip payload is corrupt") from error
        if len(out) > max_bytes or decompressor.unconsumed_tail:
            raise ValueError("gzip payload exceeds limit")
        if not decompressor.eof:
            raise ValueError("gzip payload is truncated")
        data = decompressor.unused_data
        if not data:
            return bytes(out)


_decompress_gzip_bounded = decompress_gzip_bounded


def _clean_header(value: str | None) -> str:
    text = str(value or "").strip()
    if not text or not _SAFE_HEADER_VALUE_RE.fullmatch(text):
        return ""
    return text


@dataclass(frozen=True)
class CachedProxyResponse:
    key: str
    url: str
    status: int
    content_type: str
    etag: str
    last_modified: str
    extra_headers: dict[str, str]
    gz_body: bytes
    fetched_at: float
    stale: bool


class ProxyCatalogCache:
    """Disk-backed SWR cache with conditional ETag/Last-Modified background refresh."""

    def __init__(self, cache_root: Path, *, clock: Any = time) -> None:
        self.root = Path(cache_root) / "proxy-catalog"
        self.clock = clock
        self._lock = threading.Lock()
        self._inflight: set[str] = set()
        self._revalidated: set[str] = set()
        self._generation = 0
        self._closed = False
        self._cancel = threading.Event()
        self._executor = concurrent.futures.ThreadPoolExecutor(
            max_workers=2,
            thread_name_prefix="wm-proxy-swr",
        )

    @property
    def generation(self) -> int:
        """Bumped by clear(); snapshot it before a fetch and pass it to store()."""
        with self._lock:
            return self._generation

    def _paths(self, key: str) -> tuple[Path, Path]:
        return self.root / f"{key}.json", self.root / f"{key}.bin.gz"

    def get(self, url: str, *, refresh_hours: int, save_caches: bool) -> CachedProxyResponse | None:
        if not save_caches or not is_cacheable_proxy_url(url):
            return None
        key = canonical_proxy_cache_key(url)
        meta_path, body_path = self._paths(key)
        with self._lock:
            if self._closed or not meta_path.is_file() or not body_path.is_file():
                return None
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                gz_body = body_path.read_bytes()
            except (OSError, ValueError):
                return None
            if not isinstance(meta, dict) or not gz_body:
                return None
            fetched_at = float(meta.get("fetched_at") or 0.0)
            now = float(self.clock.time())
            if refresh_hours <= 0:
                stale = key not in self._revalidated
            else:
                stale = (now - fetched_at) >= (refresh_hours * 3600.0)
            extra = meta.get("headers") if isinstance(meta.get("headers"), dict) else {}
            clean_extra = {str(k): str(v) for k, v in extra.items() if isinstance(k, str) and isinstance(v, str)}
            return CachedProxyResponse(
                key=key,
                url=url,
                status=int(meta.get("status") or 200),
                content_type=str(meta.get("content_type") or "application/json"),
                etag=str(meta.get("etag") or ""),
                last_modified=str(meta.get("last_modified") or ""),
                extra_headers=clean_extra,
                gz_body=gz_body,
                fetched_at=fetched_at,
                stale=stale,
            )

    def store(
        self,
        url: str,
        *,
        status: int,
        content_type: str,
        etag: str = "",
        last_modified: str = "",
        extra_headers: dict[str, str] | None = None,
        body: bytes,
        is_gzipped: bool = False,
        save_caches: bool = True,
        expected_generation: int | None = None,
    ) -> bool:
        if not save_caches or status != 200 or not body or not is_cacheable_proxy_url(url):
            return False
        if len(body) > MAX_PROXY_CACHE_RAW_BYTES:
            return False
        gz_body = body if is_gzipped else gzip.compress(body, compresslevel=4, mtime=0)
        if len(gz_body) > MAX_PROXY_CACHE_GZ_BYTES:
            return False
        key = canonical_proxy_cache_key(url)
        meta_path, body_path = self._paths(key)
        meta = {
            "url": url,
            "status": 200,
            "content_type": _clean_header(content_type) or "application/json",
            "etag": _clean_header(etag),
            "last_modified": _clean_header(last_modified),
            "headers": {
                k: _clean_header(v)
                for k, v in (extra_headers or {}).items()
                if _clean_header(v)
            },
            "fetched_at": float(self.clock.time()),
            "gz_size": len(gz_body),
        }
        with self._lock:
            if self._closed or (expected_generation is not None and self._generation != expected_generation):
                return False
            try:
                self.root.mkdir(parents=True, exist_ok=True)
                tmp_body = body_path.with_suffix(".gz.tmp")
                tmp_meta = meta_path.with_suffix(".json.tmp")
                tmp_body.write_bytes(gz_body)
                os.replace(tmp_body, body_path)
                tmp_meta.write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
                os.replace(tmp_meta, meta_path)
                self._revalidated.add(key)
                return True
            except OSError:
                return False

    def _touch_fetched_at(self, key: str, expected_generation: int | None = None) -> None:
        meta_path, _body_path = self._paths(key)
        with self._lock:
            if self._closed or (expected_generation is not None and self._generation != expected_generation) or not meta_path.is_file():
                return
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                if not isinstance(meta, dict):
                    return
                meta["fetched_at"] = float(self.clock.time())
                tmp_meta = meta_path.with_suffix(".json.tmp")
                tmp_meta.write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
                os.replace(tmp_meta, meta_path)
                self._revalidated.add(key)
            except (OSError, ValueError):
                pass

    def _delete_entry(self, key: str, expected_generation: int | None = None) -> None:
        meta_path, body_path = self._paths(key)
        with self._lock:
            if expected_generation is not None and self._generation != expected_generation:
                return
            self._revalidated.discard(key)
            for path in (meta_path, body_path):
                try:
                    path.unlink(missing_ok=True)
                except OSError:
                    pass

    def schedule_revalidate(
        self,
        url: str,
        entry: CachedProxyResponse,
        connector: Any,
        *,
        user_agent: str,
        save_caches: bool = True,
    ) -> bool:
        if not save_caches or not entry.stale:
            return False
        with self._lock:
            if self._closed or entry.key in self._inflight:
                return False
            self._inflight.add(entry.key)
            generation = self._generation
        try:
            self._executor.submit(self._run_revalidate, url, entry, connector, user_agent, generation)
            return True
        except RuntimeError:
            with self._lock:
                self._inflight.discard(entry.key)
            return False

    def _run_revalidate(
        self,
        url: str,
        entry: CachedProxyResponse,
        connector: Any,
        user_agent: str,
        generation: int,
    ) -> None:
        upstream = None
        try:
            if self._cancel.is_set():
                return
            headers = {
                "User-Agent": user_agent,
                "Accept": "application/json, text/plain, */*",
            }
            if entry.etag:
                headers["If-None-Match"] = entry.etag
            if entry.last_modified:
                headers["If-Modified-Since"] = entry.last_modified
            upstream = connector.open(url, method="GET", headers=headers, cancel=self._cancel, accept_gzip=True)
            status = int(upstream.response.status or 0)
            if status == 304:
                self._touch_fetched_at(entry.key, expected_generation=generation)
                return
            if status in {404, 410}:
                # Upstream removed the resource: clean the stale entry from disk.
                self._delete_entry(entry.key, expected_generation=generation)
                return
            if status != 200:
                return
            encoding = (upstream.response.getheader("Content-Encoding", "") or "").strip().lower()
            if encoding not in {"", "identity", "gzip"}:
                return
            buf = bytearray()
            while True:
                if self._cancel.is_set():
                    return
                chunk = upstream.response.read(65536)
                if not chunk:
                    break
                buf.extend(chunk)
                if len(buf) > MAX_PROXY_CACHE_RAW_BYTES:
                    return
            remaining = getattr(upstream.response, "length", None)
            if isinstance(remaining, int) and remaining > 0:
                return
            if encoding == "gzip":
                try:
                    decompress_gzip_bounded(buf)
                except ValueError:
                    return
            extra = {}
            for name in ("Link",):
                val = _clean_header(upstream.response.getheader(name))
                if val:
                    extra[name] = val
            self.store(
                url,
                status=200,
                content_type=upstream.response.getheader("Content-Type", "application/json"),
                etag=upstream.response.getheader("ETag", ""),
                last_modified=upstream.response.getheader("Last-Modified", ""),
                extra_headers=extra,
                body=bytes(buf),
                is_gzipped=(encoding == "gzip"),
                save_caches=True,
                expected_generation=generation,
            )
        except Exception:
            # Keep the existing cached copy on transient network failures.
            pass
        finally:
            if upstream is not None:
                try:
                    upstream.close()
                except Exception:
                    pass
            with self._lock:
                self._inflight.discard(entry.key)

    def clear(self) -> int:
        removed = 0
        with self._lock:
            self._generation += 1
            self._revalidated.clear()
            if self.root.is_dir():
                for child in list(self.root.iterdir()):
                    try:
                        if child.is_file():
                            child.unlink()
                            removed += 1
                    except OSError:
                        pass
        return removed

    def shutdown(self, timeout: float = 2.0) -> bool:
        with self._lock:
            self._closed = True
        self._cancel.set()
        try:
            self._executor.shutdown(wait=False, cancel_futures=True)
        except Exception:
            pass
        deadline = time.monotonic() + max(0.1, float(timeout))
        while time.monotonic() < deadline:
            with self._lock:
                if not self._inflight:
                    return True
            time.sleep(0.05)
        with self._lock:
            return not self._inflight


class WebPreviewCache:
    """Disk-backed URL -> feature-image cache stored inside <state_root>/cache/web-previews/."""

    def __init__(self, cache_root: Path, *, clock: Any = time) -> None:
        self.path = Path(cache_root) / "web-previews" / "index.json"
        self.clock = clock
        self._lock = threading.Lock()
        self._entries: dict[str, tuple[str, float]] = {}
        self._loaded = False

    def _ensure_loaded_locked(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        if not self.path.is_file():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        now = float(self.clock.time())
        for url, item in list(raw.items())[:MAX_WEB_PREVIEW_ENTRIES]:
            if not isinstance(url, str) or not isinstance(item, dict):
                continue
            art = item.get("art")
            exp = item.get("exp")
            if isinstance(art, str) and isinstance(exp, (int, float)) and float(exp) > now:
                self._entries[url] = (art, float(exp))

    def _persist_locked(self) -> None:
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                url: {"art": art, "exp": exp}
                for url, (art, exp) in self._entries.items()
            }
            tmp = self.path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
            os.replace(tmp, self.path)
        except OSError:
            pass

    def get(self, url: str) -> str | None:
        now = float(self.clock.time())
        with self._lock:
            self._ensure_loaded_locked()
            entry = self._entries.get(url)
            if not entry:
                return None
            if entry[1] <= now:
                self._entries.pop(url, None)
                return None
            return entry[0]

    def set(self, url: str, artwork_url: str, *, save_caches: bool) -> None:
        ttl = WEB_PREVIEW_HIT_TTL_SECONDS if artwork_url else WEB_PREVIEW_MISS_TTL_SECONDS
        exp = float(self.clock.time()) + ttl
        with self._lock:
            self._ensure_loaded_locked()
            if len(self._entries) >= MAX_WEB_PREVIEW_ENTRIES and url not in self._entries:
                oldest = next(iter(self._entries))
                self._entries.pop(oldest, None)
            self._entries[url] = (artwork_url, exp)
            if save_caches:
                self._persist_locked()

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()
            self._loaded = True
            try:
                self.path.unlink(missing_ok=True)
            except OSError:
                pass
