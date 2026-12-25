"""Portable Browser tab bookmarks, URL validation, and ad/tracker filtering."""
from __future__ import annotations

import hashlib
import ipaddress
import json
import os
import re
import threading
import urllib.parse
from html.parser import HTMLParser
from pathlib import Path


MAX_BOOKMARKS = 200
MAX_TITLE_LEN = 160
MAX_URL_LEN = 2048
MAX_ARTWORK_LEN = 2048
_CTRL_CHARS = re.compile(r"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]")

DEFAULT_BOOKMARKS: tuple[dict[str, str], ...] = (
    {"id": "web-youtube", "title": "YouTube", "url": "https://www.youtube.com/", "category": "Video"},
    {"id": "web-soundcloud", "title": "SoundCloud", "url": "https://soundcloud.com/discover", "category": "Music"},
    {"id": "web-bandcamp", "title": "Bandcamp", "url": "https://bandcamp.com/", "category": "Music"},
    {"id": "web-mixcloud", "title": "Mixcloud", "url": "https://www.mixcloud.com/", "category": "Music"},
    {"id": "web-twitch", "title": "Twitch", "url": "https://www.twitch.tv/", "category": "Video"},
    {"id": "web-somafm", "title": "SomaFM", "url": "https://somafm.com/player/#/all-stations", "category": "Radio"},
    {"id": "web-radioparadise", "title": "Radio Paradise", "url": "https://radioparadise.com/", "category": "Radio"},
    {"id": "web-pluto", "title": "Pluto TV", "url": "https://pluto.tv/", "category": "TV"},
    {"id": "web-tubi", "title": "Tubi", "url": "https://tubitv.com/", "category": "TV"},
)

# Curated third-party ad network, tracker, and pop-under domains.
# Never includes primary media/CDN hosts (youtube.com, googlevideo.com,
# soundcloud.com, sndcdn.com, bandcamp.com, bcbits.com, twitch.tv, etc.).
BLOCKED_AD_DOMAINS: frozenset[str] = frozenset({
    "doubleclick.net",
    "googlesyndication.com",
    "googleadservices.com",
    "adservice.google.com",
    "google-analytics.com",
    "googletagmanager.com",
    "2mdn.net",
    "adnxs.com",
    "adsrvr.org",
    "amazon-adsystem.com",
    "taboola.com",
    "outbrain.com",
    "criteo.com",
    "criteo.net",
    "pubmatic.com",
    "rubiconproject.com",
    "openx.net",
    "casalemedia.com",
    "scorecardresearch.com",
    "quantserve.com",
    "moatads.com",
    "mgid.com",
    "revcontent.com",
    "popads.net",
    "popcash.net",
    "propellerads.com",
    "exoclick.com",
    "trafficjunky.net",
    "adsterra.com",
    "bidswitch.net",
    "sharethrough.com",
    "smartadserver.com",
    "zedo.com",
    "serving-sys.com",
    "adroll.com",
    "adform.net",
    "adsafeprotected.com",
    "doubleverify.com",
    "chartbeat.com",
    "chartbeat.net",
    "hotjar.com",
    "fullstory.com",
    "branch.io",
    "appsflyer.com",
    "mixpanel.com",
    "segment.io",
    "kissmetrics.com",
    "newrelic.com",
    "nr-data.net",
    "omtrdc.net",
    "demdex.net",
    "krxd.net",
    "bluekai.com",
    "rlcdn.com",
    "tapad.com",
    "liadm.com",
    "indexww.com",
    "3lift.com",
    "yieldmo.com",
    "teads.tv",
    "gumgum.com",
    "zemanta.com",
    "nativo.com",
    "spotxchange.com",
    "springserve.com",
    "fwmrm.net",
    "innovid.com",
    "flashtalking.com",
    "sizmek.com",
    "medialytics.com",
    "media.net",
    "contextweb.com",
    "undertone.com",
    "kargo.com",
    "connatix.com",
    "aniview.com",
    "clickadu.com",
    "juicyads.com",
    "hilltopads.net",
    "pushame.com",
})

_AUTH_POPUP_HOSTS = frozenset({
    "accounts.google.com",
    "login.microsoftonline.com",
    "login.live.com",
    "appleid.apple.com",
    "id.twitch.tv",
    "accounts.spotify.com",
})

_AUTH_POPUP_SUFFIXES = (
    "auth0.com",
    "okta.com",
    "oktapreview.com",
)


def _parse_whatwg_ip(host: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """Parse standard IPv4/IPv6 plus WHATWG short/hex/octal IPv4 forms (e.g. 127.1, 0x7f000001, 0177.0.0.1)."""
    clean = str(host or "").strip().lower().strip(".").strip("[]")
    if not clean:
        return None
    try:
        ip = ipaddress.ip_address(clean)
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
            return ip.ipv4_mapped
        return ip
    except ValueError:
        pass
    parts = clean.split(".")
    if not (1 <= len(parts) <= 4):
        return None
    nums: list[int] = []
    for part in parts:
        if not part:
            return None
        try:
            if part.startswith(("0x", "0X")):
                val = int(part[2:], 16)
            elif len(part) > 1 and part.startswith("0") and all(ch in "01234567" for ch in part):
                val = int(part, 8)
            elif part.isascii() and part.isdigit():
                val = int(part, 10)
            else:
                return None
        except ValueError:
            return None
        if val < 0:
            return None
        nums.append(val)
    # WHATWG IPv4 number assembly: first n-1 parts must be <= 255; last part fills remaining bytes.
    if any(n > 255 for n in nums[:-1]):
        return None
    last = nums[-1]
    shift_bytes = 5 - len(nums)
    if last >= (1 << (8 * shift_bytes)):
        return None
    addr = 0
    for idx, n in enumerate(nums[:-1]):
        addr |= n << (8 * (3 - idx))
    addr |= last
    try:
        return ipaddress.IPv4Address(addr)
    except ValueError:
        return None


def is_loopback_or_unspecified_host(host: str) -> bool:
    """Return True when ``host`` targets localhost, loopback, or unspecified interfaces."""
    clean = str(host or "").strip().lower().strip(".").strip("[]")
    if not clean:
        return True
    if "\\" in clean or any(ch.isspace() for ch in clean):
        return True
    if clean == "localhost" or clean.endswith(".localhost"):
        return True
    ip = _parse_whatwg_ip(clean)
    if ip is None:
        return False
    return ip.is_loopback or ip.is_unspecified


def _is_private_or_local_host(host: str) -> bool:
    if is_loopback_or_unspecified_host(host):
        return True
    clean = str(host or "").strip().lower().strip(".").strip("[]")
    if clean.endswith((".local", ".internal", ".lan")):
        return True
    ip = _parse_whatwg_ip(clean)
    if ip is None:
        return False
    return not ip.is_global


def clean_text(value: object, max_len: int = MAX_TITLE_LEN) -> str:
    text = _CTRL_CHARS.sub("", str(value or "")).strip()
    return text[:max_len]


def normalize_web_url(raw: object) -> str:
    """Validate and normalize an http(s) URL or bare domain for browser navigation."""
    text = clean_text(raw, MAX_URL_LEN)
    if not text:
        raise ValueError("Enter a web address.")
    if "\\" in text or any(ch.isspace() for ch in text):
        raise ValueError("Web addresses cannot contain spaces or backslashes.")
    if "://" not in text:
        if "." in text and not text.startswith("/"):
            text = "https://" + text
        else:
            raise ValueError("Enter a valid http:// or https:// address.")
    parsed = urllib.parse.urlsplit(text)
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError("Only http:// and https:// web addresses are supported.")
    if (
        not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
    ):
        raise ValueError("Enter a valid http:// or https:// address.")
    try:
        _ = parsed.port
    except ValueError as exc:
        raise ValueError("Enter a valid http:// or https:// address.") from exc
    if is_loopback_or_unspecified_host(parsed.hostname):
        raise ValueError("Localhost and loopback addresses are not allowed in the Browser tab.")
    return urllib.parse.urlunsplit((scheme, parsed.netloc, parsed.path or "/", parsed.query, parsed.fragment))


def optional_artwork_url(raw: object) -> str:
    text = clean_text(raw, MAX_ARTWORK_LEN)
    if not text or "\\" in text or any(ch.isspace() for ch in text):
        return ""
    try:
        parsed = urllib.parse.urlsplit(text)
        _ = parsed.port
    except ValueError:
        return ""
    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
    ):
        return ""
    if _is_private_or_local_host(parsed.hostname):
        return ""
    if parsed.path.lower().endswith(".svg"):
        return ""
    return text


def _host_matches_domain(host: str, domain: str) -> bool:
    return host == domain or host.endswith("." + domain)


def _registrable_base(host: str) -> str:
    parts = [p for p in host.lower().strip(".").split(".") if p]
    if len(parts) <= 2:
        return ".".join(parts)
    # Keep last two labels for standard TLDs (good enough for same-site exemption).
    return ".".join(parts[-2:])


def is_blocked_ad_request(request_url: str, page_url: str = "") -> bool:
    """Return True when ``request_url`` is a third-party known ad/tracker domain."""
    if not request_url:
        return False
    try:
        req = urllib.parse.urlsplit(request_url)
    except ValueError:
        return False
    if req.scheme.lower() not in {"http", "https"}:
        return False
    req_host = (req.hostname or "").lower().strip(".")
    if not req_host:
        return False
    if page_url:
        try:
            page_host = (urllib.parse.urlsplit(page_url).hostname or "").lower().strip(".")
        except ValueError:
            page_host = ""
        if page_host and _registrable_base(req_host) == _registrable_base(page_host):
            return False
    # Fast suffix walk: check host and every parent domain against the set.
    parts = req_host.split(".")
    for index in range(len(parts) - 1):
        candidate = ".".join(parts[index:])
        if candidate in BLOCKED_AD_DOMAINS:
            return True
    return False


def is_auth_popup_url(url: str) -> bool:
    text = str(url or "").strip()
    if not text or "\\" in text:
        return False
    try:
        parsed = urllib.parse.urlsplit(text)
    except ValueError:
        return False
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.hostname:
        return False
    host = parsed.hostname.lower().strip(".")
    if is_loopback_or_unspecified_host(host):
        return False
    if host in _AUTH_POPUP_HOSTS:
        return True
    return any(_host_matches_domain(host, suffix) for suffix in _AUTH_POPUP_SUFFIXES)


def _bookmark_id(url: str) -> str:
    digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:12]
    return f"web-{digest}"


class BrowserBookmarkStore:
    """Thread-safe portable JSON store for Browser tab bookmarks."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self._lock = threading.Lock()

    def _default_entries(self) -> list[dict[str, str]]:
        return [
            {
                "id": entry["id"],
                "title": entry["title"],
                "url": entry["url"],
                "artwork": "",
                "category": entry.get("category", ""),
            }
            for entry in DEFAULT_BOOKMARKS
        ]

    def _read_locked(self) -> list[dict[str, str]]:
        if not self.path.is_file():
            return self._default_entries()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return self._default_entries()
        raw_items = data.get("bookmarks") if isinstance(data, dict) else None
        if not isinstance(raw_items, list):
            return self._default_entries()
        entries: list[dict[str, str]] = []
        seen: set[str] = set()
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            try:
                url = normalize_web_url(item.get("url", ""))
            except ValueError:
                continue
            bid = clean_text(item.get("id", ""), 64) or _bookmark_id(url)
            if bid in seen:
                continue
            seen.add(bid)
            host = urllib.parse.urlsplit(url).hostname or url
            title = clean_text(item.get("title", "")) or host
            entries.append({
                "id": bid,
                "title": title,
                "url": url,
                "artwork": optional_artwork_url(item.get("artwork", "")),
                "category": clean_text(item.get("category", ""), 40),
            })
            if len(entries) >= MAX_BOOKMARKS:
                break
        return entries

    def _write_locked(self, entries: list[dict[str, str]]) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps({"version": 1, "bookmarks": entries}, indent=2) + "\n"
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(payload, encoding="utf-8")
        os.replace(tmp, self.path)

    def list(self) -> list[dict[str, str]]:
        with self._lock:
            return [dict(item) for item in self._read_locked()]

    def save(self, body: dict) -> dict:
        if not isinstance(body, dict):
            raise ValueError("Bookmark payload must be an object.")
        url = normalize_web_url(body.get("url", ""))
        host = urllib.parse.urlsplit(url).hostname or url
        title = clean_text(body.get("title", "")) or host
        artwork = optional_artwork_url(body.get("artwork", ""))
        category = clean_text(body.get("category", ""), 40)
        requested_id = clean_text(body.get("id", ""), 64)
        with self._lock:
            entries = self._read_locked()
            target_id = requested_id or _bookmark_id(url)
            updated = {
                "id": target_id,
                "title": title,
                "url": url,
                "artwork": artwork,
                "category": category,
            }
            replaced = False
            by_id = next((idx for idx, existing in enumerate(entries) if existing["id"] == target_id), None)
            by_url = next((idx for idx, existing in enumerate(entries) if existing["url"] == url), None)
            if by_id is not None:
                updated["id"] = entries[by_id]["id"]
                entries[by_id] = updated
                if by_url is not None and by_url != by_id:
                    entries.pop(by_url)
                replaced = True
            elif by_url is not None:
                updated["id"] = entries[by_url]["id"]
                entries[by_url] = updated
                replaced = True
            if not replaced:
                if len(entries) >= MAX_BOOKMARKS:
                    raise ValueError(f"Bookmark limit reached ({MAX_BOOKMARKS}). Remove one first.")
                entries.append(updated)
            self._write_locked(entries)
            return {"bookmark": dict(updated), "bookmarks": [dict(item) for item in entries], "replaced": replaced}

    def remove(self, bookmark_id: str) -> list[dict[str, str]]:
        bid = clean_text(bookmark_id, 64)
        if not bid:
            raise ValueError("Choose a bookmark to remove.")
        with self._lock:
            entries = self._read_locked()
            kept = [item for item in entries if item["id"] != bid]
            self._write_locked(kept)
            return [dict(item) for item in kept]

    def reorder(self, ordered_ids: object) -> list[dict[str, str]]:
        if not isinstance(ordered_ids, list) or len(ordered_ids) > MAX_BOOKMARKS:
            raise ValueError("Provide a valid list of bookmark IDs.")
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in ordered_ids:
            if not isinstance(raw, str):
                raise ValueError("Bookmark IDs must be strings.")
            bid = clean_text(raw, 64)
            if not bid or bid in seen:
                continue
            seen.add(bid)
            cleaned.append(bid)
        if not cleaned:
            raise ValueError("Provide at least one bookmark ID to reorder.")
        with self._lock:
            entries = self._read_locked()
            by_id = {item["id"]: item for item in entries}
            reordered: list[dict[str, str]] = []
            placed: set[str] = set()
            for bid in cleaned:
                item = by_id.get(bid)
                if item is not None and bid not in placed:
                    reordered.append(item)
                    placed.add(bid)
            for item in entries:
                if item["id"] not in placed:
                    reordered.append(item)
            self._write_locked(reordered)
            return [dict(item) for item in reordered]

    def restore_defaults(self) -> list[dict[str, str]]:
        with self._lock:
            entries = self._read_locked()
            existing_ids = {item["id"] for item in entries}
            existing_urls = {item["url"].rstrip("/").lower() for item in entries}
            changed = False
            for default in self._default_entries():
                if len(entries) >= MAX_BOOKMARKS:
                    break
                key = default["url"].rstrip("/").lower()
                if default["id"] in existing_ids or key in existing_urls:
                    continue
                entries.append(default)
                existing_ids.add(default["id"])
                existing_urls.add(key)
                changed = True
            if changed or not self.path.is_file():
                self._write_locked(entries)
            return [dict(item) for item in entries]


_YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def youtube_thumbnail_url(url: str) -> str:
    """Return a public raster YouTube thumbnail URL when *url* points to a video."""
    try:
        parsed = urllib.parse.urlsplit(str(url or "").strip())
    except ValueError:
        return ""
    host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    video_id = ""
    if host == "youtu.be":
        seg = parsed.path.strip("/").split("/", 1)[0]
        if _YT_ID_RE.fullmatch(seg):
            video_id = seg
    elif host in {"youtube.com", "music.youtube.com"}:
        parts = [p for p in parsed.path.split("/") if p]
        if parsed.path.startswith("/watch"):
            qs = urllib.parse.parse_qs(parsed.query)
            cand = (qs.get("v") or [""])[0]
            if _YT_ID_RE.fullmatch(cand):
                video_id = cand
        elif len(parts) >= 2 and parts[0] in {"shorts", "embed", "live"} and _YT_ID_RE.fullmatch(parts[1]):
            video_id = parts[1]
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg" if video_id else ""


class _HeadArtworkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.og_images: list[str] = []
        self.twitter_images: list[str] = []
        self.apple_icons: list[str] = []
        self.icons: list[str] = []
        self.done = False

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "head":
            self.done = True

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self.done:
            return
        low = tag.lower()
        if low == "body":
            self.done = True
            return
        if low not in {"meta", "link"}:
            return
        attr_map = {str(k or "").lower(): str(v or "").strip() for k, v in attrs}
        if low == "meta":
            content = attr_map.get("content", "")
            if not content:
                return
            prop = attr_map.get("property", "").lower()
            name = attr_map.get("name", "").lower()
            if prop in {"og:image:secure_url", "og:image"} or name in {"og:image:secure_url", "og:image"}:
                self.og_images.append(content)
            elif name in {"twitter:image:src", "twitter:image"} or prop in {"twitter:image:src", "twitter:image"}:
                self.twitter_images.append(content)
        elif low == "link":
            href = attr_map.get("href", "")
            if not href:
                return
            mime = attr_map.get("type", "").lower()
            if "svg" in mime:
                return
            rels = set(attr_map.get("rel", "").lower().split())
            if "apple-touch-icon" in rels or "apple-touch-icon-precomposed" in rels:
                self.apple_icons.append(href)
            elif "icon" in rels:
                self.icons.append(href)


def origin_artwork_fallbacks(base_url: str) -> list[str]:
    """Return safe public origin fallback icon URLs for *base_url*."""
    try:
        parts = urllib.parse.urlsplit(str(base_url or "").strip())
    except ValueError:
        return []
    if parts.scheme.lower() not in {"http", "https"} or not parts.hostname:
        return []
    origin = f"{parts.scheme.lower()}://{parts.netloc}"
    out: list[str] = []
    for path in ("/apple-touch-icon.png", "/favicon.ico"):
        safe = optional_artwork_url(origin + path)
        if safe and safe not in out:
            out.append(safe)
    return out


def extract_page_artwork_candidates(
    html_bytes: bytes,
    base_url: str,
    *,
    include_origin_fallbacks: bool = True,
) -> list[str]:
    """Return priority-ordered public raster feature-image/icon candidates from HTML head bytes."""
    candidates: list[str] = []
    seen: set[str] = set()

    def add(raw: str) -> None:
        resolved = urllib.parse.urljoin(base_url, raw)
        safe = optional_artwork_url(resolved)
        if not safe or safe in seen:
            return
        path_low = (urllib.parse.urlsplit(safe).path or "").lower()
        if path_low.endswith(".svg") or ".svg/" in path_low:
            return
        seen.add(safe)
        candidates.append(safe)

    if html_bytes:
        try:
            text = html_bytes[:131072].decode("utf-8", errors="ignore")
        except Exception:
            text = ""
        if text:
            parser = _HeadArtworkParser()
            try:
                parser.feed(text)
            except Exception:
                pass
            for bucket in (parser.og_images, parser.twitter_images, parser.apple_icons, parser.icons):
                for raw in bucket:
                    add(raw)

    if include_origin_fallbacks:
        for fallback in origin_artwork_fallbacks(base_url):
            if fallback not in seen:
                seen.add(fallback)
                candidates.append(fallback)
    return candidates


def extract_page_artwork_url(html_bytes: bytes, base_url: str) -> str:
    """Extract the best public raster feature image or icon URL from HTML head bytes."""
    candidates = extract_page_artwork_candidates(html_bytes, base_url, include_origin_fallbacks=False)
    return candidates[0] if candidates else ""
