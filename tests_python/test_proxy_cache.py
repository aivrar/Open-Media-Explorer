"""Unit tests for the SWR catalog proxy cache, persistent Web preview cache, and refresh policy."""
from __future__ import annotations

import gzip
import io
import tempfile
import time
import unittest
from pathlib import Path

from worldmedia_cache_policy import DEFAULT_CACHE_POLICY, load_cache_policy, save_cache_policy
from worldmedia_proxy_cache import (
    ProxyCatalogCache,
    WebPreviewCache,
    canonical_proxy_cache_key,
    is_cacheable_proxy_url,
)


class _FakeClock:
    def __init__(self, now: float = 1_700_000_000.0) -> None:
        self.now = now

    def time(self) -> float:
        return self.now


class _FakeResponse:
    def __init__(self, status: int, body: bytes = b"", headers: dict[str, str] | None = None) -> None:
        self.status = status
        self._buf = io.BytesIO(body)
        self._headers = {k.lower(): v for k, v in (headers or {}).items()}

    def getheader(self, name: str, default: str = "") -> str:
        return self._headers.get(name.lower(), default)

    def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)


class _FakeUpstream:
    def __init__(self, response: _FakeResponse) -> None:
        self.response = response
        self.closed = False

    def close(self) -> None:
        self.closed = True


class _FakeConnector:
    def __init__(self, handler) -> None:
        self.handler = handler
        self.calls: list[dict] = []

    def open(self, url: str, method: str = "GET", headers=None, cancel=None, accept_gzip: bool = False):
        self.calls.append({"url": url, "method": method, "headers": dict(headers or {})})
        return _FakeUpstream(self.handler(url, headers or {}))


class ProxyCatalogCacheTests(unittest.TestCase):
    def test_cacheable_url_rules_and_mirror_canonicalization(self) -> None:
        self.assertTrue(is_cacheable_proxy_url("https://iptv-org.github.io/api/streams.json"))
        self.assertTrue(is_cacheable_proxy_url("https://de1.api.radio-browser.info/json/stations/search?limit=300&offset=0&order=clickcount"))
        self.assertFalse(is_cacheable_proxy_url("https://de1.api.radio-browser.info/json/stations/search?limit=20&order=random"))
        self.assertFalse(is_cacheable_proxy_url("https://all.api.radio-browser.info/json/servers"))
        self.assertFalse(is_cacheable_proxy_url("https://de1.api.radio-browser.info/json/stats"))
        self.assertFalse(is_cacheable_proxy_url("http://iptv-org.github.io/api/streams.json"))

        # Different Radio Browser mirrors and query param orders share one disk key!
        k1 = canonical_proxy_cache_key("https://de1.api.radio-browser.info/json/stations/search?offset=0&limit=300")
        k2 = canonical_proxy_cache_key("https://fi1.api.radio-browser.info/json/stations/search?limit=300&offset=0")
        self.assertEqual(k1, k2)

    def test_swr_hit_stale_revalidate_304_200_and_404_cleanup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            clock = _FakeClock()
            cache = ProxyCatalogCache(Path(tmp), clock=clock)
            url = "https://iptv-org.github.io/api/channels.json"
            try:
                self.assertTrue(cache.store(
                    url,
                    status=200,
                    content_type="application/json",
                    etag='"v1"',
                    body=b'[{"id":"ch1"}]',
                    save_caches=True,
                ))
                # Fresh within 6h window.
                hit = cache.get(url, refresh_hours=6, save_caches=True)
                self.assertIsNotNone(hit)
                self.assertFalse(hit.stale)
                self.assertEqual(gzip.decompress(hit.gz_body), b'[{"id":"ch1"}]')

                # Disabled save_caches bypasses disk cache completely.
                self.assertIsNone(cache.get(url, refresh_hours=6, save_caches=False))

                # Advance 7 hours -> stale! Revalidate with 304 Not Modified bumps timestamp without re-downloading.
                clock.now += 7 * 3600
                stale = cache.get(url, refresh_hours=6, save_caches=True)
                self.assertIsNotNone(stale)
                self.assertTrue(stale.stale)

                conn_304 = _FakeConnector(lambda _u, _h: _FakeResponse(304))
                self.assertTrue(cache.schedule_revalidate(url, stale, conn_304, user_agent="test"))
                deadline = time.monotonic() + 2.0
                while time.monotonic() < deadline and not conn_304.calls:
                    time.sleep(0.02)
                time.sleep(0.1)
                self.assertEqual(conn_304.calls[0]["headers"].get("If-None-Match"), '"v1"')
                refreshed = cache.get(url, refresh_hours=6, save_caches=True)
                self.assertIsNotNone(refreshed)
                self.assertFalse(refreshed.stale)

                # Advance 7 hours again -> revalidate with 200 replaces old body with fresh data!
                clock.now += 7 * 3600
                stale2 = cache.get(url, refresh_hours=6, save_caches=True)
                conn_200 = _FakeConnector(lambda _u, _h: _FakeResponse(
                    200,
                    b'[{"id":"ch2"}]',
                    {"Content-Type": "application/json", "ETag": '"v2"'},
                ))
                self.assertTrue(cache.schedule_revalidate(url, stale2, conn_200, user_agent="test"))
                deadline = time.monotonic() + 2.0
                while time.monotonic() < deadline:
                    cur = cache.get(url, refresh_hours=6, save_caches=True)
                    if cur and not cur.stale and gzip.decompress(cur.gz_body) == b'[{"id":"ch2"}]':
                        break
                    time.sleep(0.02)
                updated = cache.get(url, refresh_hours=6, save_caches=True)
                self.assertEqual(gzip.decompress(updated.gz_body), b'[{"id":"ch2"}]')
                self.assertEqual(updated.etag, '"v2"')

                # Advance 7 hours -> 404 removes dead cache entry automatically.
                clock.now += 7 * 3600
                stale3 = cache.get(url, refresh_hours=6, save_caches=True)
                conn_404 = _FakeConnector(lambda _u, _h: _FakeResponse(404))
                cache.schedule_revalidate(url, stale3, conn_404, user_agent="test")
                deadline = time.monotonic() + 2.0
                while time.monotonic() < deadline:
                    if cache.get(url, refresh_hours=6, save_caches=True) is None:
                        break
                    time.sleep(0.02)
                self.assertIsNone(cache.get(url, refresh_hours=6, save_caches=True))
            finally:
                self.assertTrue(cache.shutdown(timeout=2.0))

    def test_every_launch_refresh_zero_hours_revalidates_once_per_session(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            clock = _FakeClock()
            url = "https://de1.api.radio-browser.info/json/stations/search?limit=300&offset=0"
            c1 = ProxyCatalogCache(Path(tmp), clock=clock)
            try:
                c1.store(url, status=200, content_type="application/json", body=b'[{"stationuuid":"1"}]', save_caches=True)
            finally:
                c1.shutdown(timeout=1.0)

            # New launch (new instance) with refresh_hours=0 gets instant hit marked stale!
            c2 = ProxyCatalogCache(Path(tmp), clock=clock)
            try:
                entry = c2.get(url, refresh_hours=0, save_caches=True)
                self.assertIsNotNone(entry)
                self.assertTrue(entry.stale)
            finally:
                c2.shutdown(timeout=1.0)

    def test_web_preview_cache_persists_across_restarts_and_clears(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            clock = _FakeClock()
            w1 = WebPreviewCache(Path(tmp), clock=clock)
            w1.set("https://example.org/page", "https://example.org/og.jpg", save_caches=True)
            self.assertEqual(w1.get("https://example.org/page"), "https://example.org/og.jpg")

            # Reload from disk in fresh instance.
            w2 = WebPreviewCache(Path(tmp), clock=clock)
            self.assertEqual(w2.get("https://example.org/page"), "https://example.org/og.jpg")
            w2.clear()
            self.assertIsNone(w2.get("https://example.org/page"))

    def test_cache_policy_normalizes_catalog_refresh_hours(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assertEqual(load_cache_policy(root)["catalog_refresh_hours"], DEFAULT_CACHE_POLICY["catalog_refresh_hours"])
            saved = save_cache_policy(root, {"catalog_refresh_hours": 0})
            self.assertEqual(saved["catalog_refresh_hours"], 0)
            saved2 = save_cache_policy(root, {"catalog_refresh_hours": 24})
            self.assertEqual(saved2["catalog_refresh_hours"], 24)
            # Invalid / bool values fall back to default (6).
            bad = save_cache_policy(root, {"catalog_refresh_hours": True})
            self.assertEqual(bad["catalog_refresh_hours"], 6)
            bad2 = save_cache_policy(root, {"catalog_refresh_hours": 999})
            self.assertEqual(bad2["catalog_refresh_hours"], 6)


if __name__ == "__main__":
    unittest.main()
