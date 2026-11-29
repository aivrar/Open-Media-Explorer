import json
import unittest
from types import SimpleNamespace

from worldmedia_media import MediaError, ResolvedTarget
from worldmedia_updates import (
    LATEST_RELEASE_PAGE,
    UpdateCheckError,
    _updates_target_allowed,
    check_latest_release,
    is_newer_version,
    parse_latest_release_payload,
    parse_version,
)


class _FakeUpstream:
    def __init__(self, status: int, body: bytes):
        self.response = SimpleNamespace(status=status)
        self._body = body
        self.closed = False

    def iter_chunks(self):
        yield self._body

    def close(self):
        self.closed = True


class _FakeConnector:
    def __init__(self, upstream=None, error=None):
        self.upstream = upstream
        self.error = error
        self.calls = []

    def open(self, url, headers=None):
        self.calls.append((url, headers))
        if self.error:
            raise self.error
        return self.upstream


class UpdatesTests(unittest.TestCase):
    def test_version_parsing_and_comparison(self):
        self.assertEqual(parse_version("v0.1.20"), (0, 1, 20))
        self.assertEqual(parse_version("0.2.0-beta"), (0, 2, 0))
        self.assertIsNone(parse_version("latest"))
        self.assertTrue(is_newer_version("v0.1.21", "0.1.20"))
        self.assertTrue(is_newer_version("0.2.0", "0.1.99"))
        self.assertFalse(is_newer_version("0.1.20", "0.1.20"))
        self.assertFalse(is_newer_version("0.1.19", "0.1.20"))

    def test_target_policy_allows_only_https_github_api(self):
        self.assertTrue(_updates_target_allowed(
            ResolvedTarget(
                "https://api.github.com/repos/aivrar/Open-Media-Explorer/releases/latest",
                "https", "api.github.com", 443, "/repos/aivrar/Open-Media-Explorer/releases/latest",
                "140.82.112.6", ("140.82.112.6",),
            )
        ))
        self.assertFalse(_updates_target_allowed(
            ResolvedTarget("http://api.github.com/", "http", "api.github.com", 80, "/", "140.82.112.6", ("140.82.112.6",))
        ))
        self.assertFalse(_updates_target_allowed(
            ResolvedTarget("https://example.com/", "https", "example.com", 443, "/", "93.184.216.34", ("93.184.216.34",))
        ))

    def test_parse_payload_sanitizes_release_url(self):
        data = parse_latest_release_payload({
            "tag_name": "v0.1.21",
            "name": "Open Media Explorer v0.1.21",
            "html_url": "https://evil.example/download",
            "published_at": "2026-11-29T00:00:00Z",
        }, "0.1.20")
        self.assertTrue(data["update_available"])
        self.assertEqual(data["latest_version"], "0.1.21")
        self.assertEqual(data["release_url"], LATEST_RELEASE_PAGE)

    def test_check_latest_release_success_and_errors(self):
        body = json.dumps({
            "tag_name": "v0.1.20",
            "name": "Open Media Explorer v0.1.20",
            "html_url": "https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.20",
            "published_at": "2026-11-28T03:00:00Z",
        }).encode("utf-8")
        upstream = _FakeUpstream(200, body)
        connector = _FakeConnector(upstream=upstream)
        result = check_latest_release("0.1.20", user_agent="TestUA", connector=connector)
        self.assertFalse(result["update_available"])
        self.assertEqual(result["latest_version"], "0.1.20")
        self.assertTrue(upstream.closed)

        with self.assertRaises(UpdateCheckError):
            check_latest_release("0.1.20", connector=_FakeConnector(upstream=_FakeUpstream(403, b"{}")))

        with self.assertRaises(UpdateCheckError):
            check_latest_release("0.1.20", connector=_FakeConnector(error=MediaError(502, "MEDIA_OFFLINE", "offline")))


if __name__ == "__main__":
    unittest.main()
