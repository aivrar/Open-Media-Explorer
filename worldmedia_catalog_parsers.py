"""Parse and normalize podcast feeds, PeerTube video details and Owncast directories."""
from __future__ import annotations

import datetime as _datetime
import email.utils
import hashlib
import html
import io
import json
import re
import urllib.parse
from html.parser import HTMLParser
from http import HTTPStatus
from typing import Any, Mapping

from worldmedia_catalog_cache import (
    CatalogError, _CONTROL, _error, _is_public_url_literal, _origin, canonical_http_url,
)


# Podcast feeds only (resolve_feed and parse_podcast_feed). Popular feeds with
# 1,000 to 3,000 episodes measure 17k to 85k elements and 3 to 9 MB of text.
MAX_FEED_COMPRESSED_BYTES = 4 * 1024 * 1024
MAX_FEED_DECODED_BYTES = 16 * 1024 * 1024
MAX_XML_ELEMENTS = 250_000
MAX_XML_DEPTH = 64
# Five per element on average, as before; a real item averages well under one.
MAX_XML_ATTRIBUTES = 1_250_000
MAX_XML_TEXT = MAX_FEED_DECODED_BYTES
MAX_FEED_ITEMS = 1_000
MAX_OWNCAST_ITEMS = 5_000

_UUID = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
    re.IGNORECASE,
)
_WHITESPACE = re.compile(r"\s")
_BIDI_CONTROL = re.compile(r"[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
_PODCAST_NS = "https://podcastindex.org/namespace/1.0"
_ATOM_NS = "http://www.w3.org/2005/Atom"


class _PlainText(HTMLParser):
    def __init__(self, limit: int) -> None:
        super().__init__(convert_charrefs=True)
        self.limit = limit
        self.parts: list[str] = []
        self.length = 0

    def handle_data(self, data: str) -> None:
        if self.length >= self.limit:
            return
        value = data[: self.limit - self.length]
        self.parts.append(value)
        self.length += len(value)


def bounded_text(value: Any, limit: int = 4096) -> str:
    parser = _PlainText(max(0, int(limit)))
    try:
        parser.feed(str(value or ""))
        parser.close()
    except (ValueError, RecursionError):
        return ""
    value = html.unescape(" ".join(parser.parts))
    value = _BIDI_CONTROL.sub("", value)
    # Every whitespace character becomes a space, then the other control
    # characters go. Regex \s matches exactly what str.isspace() accepts (all
    # code points checked); this replaced a per-character loop that took
    # seconds on a large feed's descriptions.
    value = _CONTROL.sub("", _WHITESPACE.sub(" ", value))
    return re.sub(r"\s+", " ", value).strip()[:limit]


def podcast_identifier(value: Any, limit: int = 1024) -> str:
    """Normalize an identity without display-text/HTML transformations."""

    if not isinstance(value, str):
        return ""
    value = value.strip(" \t\r\n\f\v")
    if (
        not value
        or len(value) > max(1, int(limit))
        or _CONTROL.search(value)
        or _BIDI_CONTROL.search(value)
    ):
        return ""
    return value


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _namespace(tag: str) -> str:
    return tag[1:].split("}", 1)[0] if isinstance(tag, str) and tag.startswith("{") and "}" in tag else ""


def _element_text(element: Any, limit: int = 4096) -> str:
    if element is None:
        return ""
    parts: list[str] = []
    size = 0
    for value in element.itertext():
        if not isinstance(value, str):
            continue
        value = value[: max(0, limit - size)]
        parts.append(value)
        size += len(value)
        if size >= limit:
            break
    return bounded_text(" ".join(parts), limit)


def _identifier_text(element: Any, limit: int = 1024) -> str:
    if element is None:
        return ""
    parts: list[str] = []
    size = 0
    for value in element.itertext():
        if not isinstance(value, str):
            continue
        remaining = limit + 1 - size
        if remaining <= 0:
            break
        parts.append(value[:remaining])
        size += len(parts[-1])
    return podcast_identifier("".join(parts), limit)


def _children(element: Any, name: str, namespace: str | None = None) -> list[Any]:
    return [
        child for child in list(element)
        if _local(child.tag).lower() == name.lower()
        and (namespace is None or _namespace(child.tag) == namespace)
    ]


def _first(element: Any, name: str, namespace: str | None = None) -> Any | None:
    values = _children(element, name, namespace)
    return values[0] if values else None


def _is_itunes_namespace(value: str) -> bool:
    """Accept the deployed HTTP/HTTPS and case variants of Apple's namespace."""

    try:
        parsed = urllib.parse.urlsplit(value)
    except (TypeError, ValueError):
        return False
    return (
        parsed.scheme.lower() in {"http", "https"}
        and (parsed.hostname or "").rstrip(".").lower() in {"itunes.com", "www.itunes.com"}
        and parsed.path.rstrip("/").lower() == "/dtds/podcast-1.0.dtd"
        and not parsed.query
        and not parsed.fragment
    )


def _first_itunes(element: Any, name: str) -> Any | None:
    for child in list(element):
        if _local(child.tag).lower() == name.lower() and _is_itunes_namespace(_namespace(child.tag)):
            return child
    return None


def _optional_url(value: str, *, base: str = "") -> str:
    try:
        candidate = urllib.parse.urljoin(base, value.strip()) if base else value.strip()
        return canonical_http_url(candidate)
    except CatalogError:
        return ""


def _rating(value: str) -> str:
    normalized = bounded_text(value, 64).lower()
    if normalized in {"true", "yes", "explicit", "1"}:
        return "explicit"
    if normalized in {"false", "no", "clean", "not-explicit", "0"}:
        return "not-explicit"
    return "unrated"


def _date(value: str) -> str:
    value = bounded_text(value, 128)
    if not value:
        return ""
    try:
        parsed = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError, OverflowError):
        try:
            parsed = _datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (TypeError, ValueError, OverflowError):
            return ""
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=_datetime.timezone.utc)
    return parsed.astimezone(_datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def safe_xml_iterparse(*args, **kwargs):
    """Load the hardened parser only when a feed actually needs XML."""
    from defusedxml.ElementTree import iterparse

    return iterparse(*args, **kwargs)


def _parse_feed_xml(data: bytes) -> Any:
    """Parse a feed, refusing it as soon as it passes the element, depth or
    attribute limits, so a hostile feed never grows a tree past them.

    defusedxml's iterparse builds the same DefusedXMLParser as its fromstring
    with the same three forbid flags, so it is exactly as strict. It reads 16
    KiB at a time: the tree holds at most one such slice beyond the limit.
    _validate_xml_tree() still runs on the finished tree.
    """
    # Resolve XML limits and hooks through the public module at call time so
    # overrides there apply to both the streaming and completed-tree checks.
    from worldmedia_catalog import MAX_XML_ATTRIBUTES, MAX_XML_DEPTH, MAX_XML_ELEMENTS, safe_xml_iterparse

    elements = 0
    attributes = 0
    depth = 0
    root = None
    events = safe_xml_iterparse(
        io.BytesIO(data), events=("start", "end"),
        forbid_dtd=True, forbid_entities=True, forbid_external=True,
    )
    try:
        for event, element in events:
            if event == "end":
                depth -= 1
                continue
            if root is None:
                root = element
            elements += 1
            depth += 1
            attributes += len(element.attrib)
            if elements > MAX_XML_ELEMENTS or depth > MAX_XML_DEPTH or attributes > MAX_XML_ATTRIBUTES:
                raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
    finally:
        close = getattr(events, "close", None)
        if callable(close):
            close()
    if root is None:
        raise SyntaxError("no element found")
    return root


def _validate_xml_tree(root: Any) -> None:
    from worldmedia_catalog import MAX_XML_ATTRIBUTES, MAX_XML_DEPTH, MAX_XML_ELEMENTS, MAX_XML_TEXT

    elements = 0
    attributes = 0
    text_size = 0
    stack = [(root, 1)]
    while stack:
        element, depth = stack.pop()
        elements += 1
        if elements > MAX_XML_ELEMENTS or depth > MAX_XML_DEPTH:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
        tag = str(getattr(element, "tag", ""))
        if len(tag) > 512:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
        values = getattr(element, "attrib", {})
        attributes += len(values)
        if len(values) > 32 or attributes > MAX_XML_ATTRIBUTES:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
        for name, value in values.items():
            if len(str(name)) > 512 or len(str(value)) > 8192 or _CONTROL.search(str(value)):
                raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
        text_size += len(element.text or "") + len(element.tail or "")
        if text_size > MAX_XML_TEXT:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_TOO_COMPLEX", "Podcast feed XML is too complex.")
        stack.extend((child, depth + 1) for child in reversed(list(element)))


# Podcast enclosure formats. An episode is listed when its file is one the
# page's embedded browser (WebView2, Chromium) plays itself: MP3, AAC/M4A, Ogg
# Vorbis or Opus, FLAC, WAV and WebM audio; H.264 in MP4/M4V/MOV, and VP8, VP9
# or AV1 video; HLS. Refused: Theora (.ogv, video/ogg), HEVC, Matroska (.mkv),
# BitTorrent and any other declared type. src/adapters/gpodder.js applies the
# same rules on the page (enclosureKind) and must be kept in step.
_ENCLOSURE_AUDIO_TYPES = frozenset({
    "audio/mpeg", "audio/mp3", "audio/x-mp3", "audio/mpeg3", "audio/x-mpeg",
    "audio/mp4", "audio/x-m4a", "audio/m4a",
    "audio/aac", "audio/aacp", "audio/x-aac",
    "audio/ogg", "audio/opus", "audio/vorbis",
    "audio/flac", "audio/x-flac",
    "audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave",
    "audio/webm",
})
_ENCLOSURE_VIDEO_TYPES = frozenset({"video/mp4", "video/x-m4v", "video/quicktime", "video/webm"})
_ENCLOSURE_GENERIC_TYPES = frozenset({"", "application/octet-stream", "binary/octet-stream"})
_ENCLOSURE_AUDIO_EXTENSIONS = (".mp3", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac", ".wav")
_ENCLOSURE_VIDEO_EXTENSIONS = (".mp4", ".m4v", ".mov", ".webm")
_ENCLOSURE_REFUSED_EXTENSIONS = (".mkv", ".ogv", ".torrent")
# Video containers that also carry audio-only files: with one of these audio
# types the file is audio, not a contradiction (an AAC episode named .mp4).
_ENCLOSURE_CONTAINER_AUDIO_TYPES = {
    ".mp4": frozenset({"audio/mp4", "audio/x-m4a", "audio/m4a"}),
    ".webm": frozenset({"audio/webm"}),
}
# application/ogg says only "Ogg": it is listed with an audio Ogg file name.
_ENCLOSURE_OGG_AUDIO_EXTENSIONS = (".ogg", ".oga", ".opus")
_ENCLOSURE_REFUSED_CODECS = re.compile(r"\b(?:theora|hev1|hvc1|dvh1|dvhe)\b")
_ENCLOSURE_VIDEO_CODECS = re.compile(r"(?:^|[ ,])(?:avc1|avc3|h264|vp8|vp08|vp9|vp09|av01)(?:[., ]|$)")
_ENCLOSURE_AUDIO_CODECS = re.compile(
    r"(?:^|[ ,])(?:mp3|mpga|mpeg|mp4a|aac|opus|vorbis|flac|pcm[a-z0-9_-]*|1)(?:[., ]|$)"
)


def _enclosure_kind(path: str, mime_base: str, codecs: str) -> str:
    """Return "audio", "video" or "hls" for a listable enclosure, or "".

    path is the lower-case URL path, mime_base the lower-case type without
    parameters, codecs the lower-case Podcasting 2.0 codecs value. A declared
    type and the file name must not disagree about audio, video or HLS.
    """
    if "mpegurl" in mime_base:
        mime_kind = "hls"
    elif mime_base in _ENCLOSURE_AUDIO_TYPES:
        mime_kind = "audio"
    elif mime_base in _ENCLOSURE_VIDEO_TYPES:
        mime_kind = "video"
    elif mime_base == "application/ogg":
        if not path.endswith(_ENCLOSURE_OGG_AUDIO_EXTENSIONS):
            return ""
        mime_kind = "audio"
    elif mime_base in _ENCLOSURE_GENERIC_TYPES:
        mime_kind = ""
    else:
        return ""
    if path.endswith(_ENCLOSURE_REFUSED_EXTENSIONS):
        return ""
    if path.endswith(".m3u8"):
        extension_kind = "hls"
    elif path.endswith(_ENCLOSURE_AUDIO_EXTENSIONS):
        extension_kind = "audio"
    elif path.endswith(_ENCLOSURE_VIDEO_EXTENSIONS):
        extension_kind = "video"
        for suffix, audio_types in _ENCLOSURE_CONTAINER_AUDIO_TYPES.items():
            if path.endswith(suffix) and mime_base in audio_types:
                extension_kind = "audio"
    else:
        extension_kind = ""
    if mime_kind and extension_kind and mime_kind != extension_kind:
        return ""
    kind = mime_kind or extension_kind
    if kind not in {"audio", "video", "hls"}:
        return ""
    if codecs and _ENCLOSURE_REFUSED_CODECS.search(codecs):
        return ""
    if kind == "video" and codecs and not _ENCLOSURE_VIDEO_CODECS.search(codecs):
        return ""
    if kind == "audio" and codecs and not _ENCLOSURE_AUDIO_CODECS.search(codecs):
        return ""
    return kind


def _enclosure_listed_before(value: Mapping[str, Any]) -> bool:
    """True for an enclosure the earlier, narrower rule listed (MP3, H.264 MP4, HLS).

    That rule is kept only for ordering: such enclosures come first in an
    episode's list (_preferred_enclosures_first), so what played before still
    plays first, and an episode without a GUID keeps the identity it had (the
    address of its first enclosure). Listing itself follows _enclosure_kind.
    """
    path = urllib.parse.urlsplit(str(value.get("url", ""))).path.lower()
    mime_base = str(value.get("type", ""))
    codecs = str(value.get("codecs", ""))
    if "mpegurl" in mime_base:
        mime_kind = "hls"
    elif mime_base in {"audio/mpeg", "audio/mp3"}:
        mime_kind = "audio"
    elif mime_base == "video/mp4":
        mime_kind = "video"
    elif mime_base in _ENCLOSURE_GENERIC_TYPES:
        mime_kind = ""
    else:
        return False
    if path.endswith(".m3u8"):
        extension_kind = "hls"
    elif path.endswith(".mp3"):
        extension_kind = "audio"
    elif path.endswith(".mp4"):
        extension_kind = "video"
    elif path.endswith((
        ".aac", ".flac", ".m4a", ".m4v", ".mkv", ".mov", ".oga",
        ".ogg", ".opus", ".torrent", ".wav", ".webm",
    )):
        return False
    else:
        extension_kind = ""
    if mime_kind and extension_kind and mime_kind != extension_kind:
        return False
    kind = mime_kind or extension_kind
    if kind not in {"audio", "video", "hls"}:
        return False
    if codecs and re.search(r"\b(?:av01|flac|hev1|hvc1|opus|theora|vorbis|vp0?[89])\b", codecs):
        return False
    if kind == "video" and codecs and not re.search(r"(?:^|[ ,])(?:avc1|avc3|h264)(?:[., ]|$)", codecs):
        return False
    if kind == "audio" and codecs and not re.search(r"(?:^|[ ,])(?:mp3|mpga|mpeg)(?:[., ]|$)", codecs):
        return False
    return True


def _preferred_enclosures_first(values: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Enclosures the earlier rule listed first, each group in feed order."""
    return sorted(values, key=lambda value: not _enclosure_listed_before(value))


def _enclosure(
    url: str,
    mime: str,
    length: Any,
    *,
    base: str = "",
    relation: str = "enclosure",
    preferred: bool = False,
    codecs: str = "",
) -> dict[str, Any] | None:
    normalized_url = _optional_url(url, base=base)
    mime = bounded_text(mime, 128).lower()
    if not normalized_url:
        return None
    try:
        byte_length = int(length or 0)
    except (TypeError, ValueError):
        byte_length = 0
    byte_length = max(0, min(byte_length, 10**15))
    path = urllib.parse.urlsplit(normalized_url).path.lower()
    mime_base = mime.split(";", 1)[0].strip()
    normalized_codecs = bounded_text(codecs, 256).lower()
    # A codec named inside the type itself (video/mp4; codecs="hvc1...") is
    # refused like one named in the codecs field. Nothing more is read from it.
    named_in_type = re.search(r';\s*codecs\s*=\s*"?([^";]*)', mime)
    if named_in_type and _ENCLOSURE_REFUSED_CODECS.search(named_in_type.group(1)):
        return None
    kind = _enclosure_kind(path, mime_base, normalized_codecs)
    if not kind:
        return None
    return {
        "url": normalized_url,
        "type": mime_base,
        "length": byte_length,
        "kind": kind,
        "relation": relation,
        "default": bool(preferred),
        "codecs": normalized_codecs,
    }


def _rss_artwork(element: Any, base: str) -> str:
    image = _first_itunes(element, "image")
    if image is not None:
        value = image.attrib.get("href", "")
        if value:
            return _optional_url(value, base=base)
    image = _first(element, "image")
    if image is not None:
        url = _first(image, "url")
        if url is not None:
            return _optional_url(_element_text(url, 8192), base=base)
    return ""


def _rss_license(channel: Any, base: str) -> dict[str, str]:
    node = _first(channel, "license", _PODCAST_NS)
    if node is None:
        return {"label": "", "url": ""}
    url = _optional_url(node.attrib.get("url", ""), base=base)
    return {"label": _element_text(node, 256), "url": url}


def _rss_enclosures(item: Any, base: str) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for node in _children(item, "enclosure"):
        value = _enclosure(
            node.attrib.get("url", ""), node.attrib.get("type", ""),
            node.attrib.get("length", 0), base=base,
        )
        if value:
            result.append(value)
    for alternate in _children(item, "alternateEnclosure", _PODCAST_NS):
        mime = alternate.attrib.get("type", "")
        length = alternate.attrib.get("length", 0)
        preferred = bounded_text(alternate.attrib.get("default", ""), 16).lower() in {"true", "yes", "1"}
        codecs = alternate.attrib.get("codecs", "")
        direct = alternate.attrib.get("uri", "") or alternate.attrib.get("url", "")
        if direct:
            value = _enclosure(
                direct, mime, length, base=base, relation="alternate",
                preferred=preferred, codecs=codecs,
            )
            if value:
                result.append(value)
        for source in _children(alternate, "source", _PODCAST_NS):
            source_type = source.attrib.get("contentType", "") or mime
            value = _enclosure(
                source.attrib.get("uri", ""), source_type, length,
                base=base, relation="alternate", preferred=preferred,
                codecs=codecs,
            )
            if value:
                result.append(value)
    deduped: list[dict[str, Any]] = []
    seen: set[str] = set()
    for value in _preferred_enclosures_first(result):
        if value["url"] not in seen:
            seen.add(value["url"])
            deduped.append(value)
        if len(deduped) >= 16:
            break
    return deduped


def parse_podcast_feed(data: bytes, feed_url: str) -> dict[str, Any]:
    if not isinstance(data, bytes) or not data:
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_EMPTY", "Podcast feed was empty.")
    # <?xml-stylesheet?> is allowed: the feed is turned into JSON here and is
    # never rendered, so the processing instruction does nothing.
    upper = data[: min(len(data), 128 * 1024)].upper()
    if b"<!DOCTYPE" in upper or b"<!ENTITY" in upper:
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_UNSAFE", "Podcast feed contains unsafe XML declarations.")
    from defusedxml.common import DefusedXmlException
    from worldmedia_catalog import _parse_feed_xml, _validate_xml_tree

    try:
        root = _parse_feed_xml(data)
    except DefusedXmlException:
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_UNSAFE", "Podcast feed contains unsafe XML declarations.") from None
    except (ValueError, SyntaxError, RecursionError, LookupError):
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_XML_INVALID", "Podcast feed XML is malformed.") from None
    _validate_xml_tree(root)
    base = canonical_http_url(feed_url)
    root_name = _local(root.tag).lower()
    if root_name == "rss":
        channel = _first(root, "channel")
        if channel is None:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast RSS channel is missing.")
        title = _element_text(_first(channel, "title"), 512)
        homepage = _optional_url(_element_text(_first(channel, "link"), 8192), base=base)
        language = _element_text(_first(channel, "language"), 64)
        description = _element_text(_first(channel, "description"), 8192)
        explicit_node = _first_itunes(channel, "explicit")
        feed_rating = _rating(_element_text(explicit_node, 64))
        artwork = _rss_artwork(channel, base)
        license_data = _rss_license(channel, base)
        # A long archive must not crowd a currently-live broadcast out of the
        # bounded 1,000-entry parser window. Pending/ended schedule records do
        # not consume that window; current live entries intentionally lead the
        # normalized result before ordinary archived episodes.
        live_entries = [
            item for item in _children(channel, "liveItem", _PODCAST_NS)
            if bounded_text(item.attrib.get("status", ""), 32).lower() == "live"
        ][:MAX_FEED_ITEMS]
        remaining = MAX_FEED_ITEMS - len(live_entries)
        entries: list[tuple[Any, bool]] = [(item, True) for item in live_entries]
        entries.extend((item, False) for item in _children(channel, "item")[:remaining])
        items: list[dict[str, Any]] = []
        for element, live in entries[:MAX_FEED_ITEMS]:
            # Pending and ended Podcasting 2.0 entries are schedule metadata,
            # not currently playable live media.
            if live and bounded_text(element.attrib.get("status", ""), 32).lower() != "live":
                continue
            enclosures = _rss_enclosures(element, base)
            if not enclosures:
                continue
            guid = _identifier_text(_first(element, "guid"), 1024) or enclosures[0]["url"]
            item_rating_node = _first_itunes(element, "explicit")
            item_rating = _rating(_element_text(item_rating_node, 64))
            effective_rating = item_rating if item_rating != "unrated" else feed_rating
            item_artwork = _rss_artwork(element, base) or artwork
            item_license = _rss_license(element, base)
            item = {
                "guid": guid,
                "title": _element_text(_first(element, "title"), 512) or title,
                "description": _element_text(_first(element, "description"), 8192),
                "published": _date(_element_text(_first(element, "pubDate"), 128)),
                "language": _element_text(_first(element, "language"), 64) or language,
                "content_rating": effective_rating,
                "episode_content_rating": item_rating,
                "artwork_url": item_artwork,
                "homepage_url": _optional_url(_element_text(_first(element, "link"), 8192), base=base) or homepage,
                "license": item_license if item_license["label"] else license_data,
                "enclosures": enclosures,
                "live": live,
            }
            if live:
                item["live_status"] = bounded_text(element.attrib.get("status", ""), 32).lower()
                item["start"] = _date(element.attrib.get("start", ""))
                item["end"] = _date(element.attrib.get("end", ""))
            items.append(item)
        if not title:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast feed title is missing.")
        return {
            "format": "rss",
            "feed_url": base,
            "title": title,
            "description": description,
            "language": language,
            "content_rating": feed_rating,
            "artwork_url": artwork,
            "homepage_url": homepage,
            "license": license_data,
            "items": items,
        }
    if root_name == "feed" and _namespace(root.tag) in {"", _ATOM_NS}:
        atom_namespace = _namespace(root.tag)
        title = _element_text(_first(root, "title", atom_namespace), 512)
        feed_id = _element_text(_first(root, "id", atom_namespace), 8192)
        language = bounded_text(root.attrib.get("{http://www.w3.org/XML/1998/namespace}lang", ""), 64)
        description = _element_text(_first(root, "subtitle", atom_namespace), 8192)
        feed_rating = _rating(_element_text(_first_itunes(root, "explicit"), 64))
        homepage = ""
        artwork = _optional_url(_element_text(_first(root, "logo", atom_namespace), 8192), base=base) or _rss_artwork(root, base)
        license_data = _rss_license(root, base)
        for link in _children(root, "link", atom_namespace):
            if link.attrib.get("rel", "alternate").lower() == "alternate":
                homepage = _optional_url(link.attrib.get("href", ""), base=base)
                if homepage:
                    break
        items: list[dict[str, Any]] = []
        for entry in _children(root, "entry", atom_namespace)[:MAX_FEED_ITEMS]:
            enclosures: list[dict[str, Any]] = []
            entry_home = ""
            for link in _children(entry, "link", atom_namespace):
                relation = link.attrib.get("rel", "alternate").lower()
                if relation == "enclosure":
                    value = _enclosure(
                        link.attrib.get("href", ""), link.attrib.get("type", ""),
                        link.attrib.get("length", 0), base=base,
                    )
                    if value:
                        enclosures.append(value)
                elif relation == "alternate" and not entry_home:
                    entry_home = _optional_url(link.attrib.get("href", ""), base=base)
            if not enclosures:
                continue
            enclosures = _preferred_enclosures_first(enclosures)
            guid = _identifier_text(_first(entry, "id", atom_namespace), 1024) or enclosures[0]["url"]
            summary = _first(entry, "summary", atom_namespace)
            if summary is None:
                summary = _first(entry, "content", atom_namespace)
            item_rating = _rating(_element_text(_first_itunes(entry, "explicit"), 64))
            effective_rating = item_rating if item_rating != "unrated" else feed_rating
            item_license = _rss_license(entry, base)
            items.append({
                "guid": guid,
                "title": _element_text(_first(entry, "title", atom_namespace), 512) or title,
                "description": _element_text(summary, 8192),
                "published": _date(_element_text(_first(entry, "published", atom_namespace), 128) or _element_text(_first(entry, "updated", atom_namespace), 128)),
                "language": bounded_text(entry.attrib.get("{http://www.w3.org/XML/1998/namespace}lang", ""), 64) or language,
                "content_rating": effective_rating,
                "episode_content_rating": item_rating,
                "artwork_url": _rss_artwork(entry, base) or artwork,
                "homepage_url": entry_home or homepage,
                "license": item_license if item_license["label"] else license_data,
                "enclosures": enclosures[:16],
                "live": False,
            })
        if not title:
            raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast feed title is missing.")
        return {
            "format": "atom",
            "feed_url": base,
            "feed_id": feed_id,
            "title": title,
            "description": description,
            "language": language,
            "content_rating": feed_rating,
            "artwork_url": artwork,
            "homepage_url": homepage,
            "license": license_data,
            "items": items,
        }
    raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast feed must be RSS 2.0 or Atom 1.0.")


def attach_podcast_identities(
    value: Mapping[str, Any],
    requested_url: str,
    resolved_url: str | None = None,
    *,
    identity_url: str | None = None,
) -> dict[str, Any]:
    """Attach deterministic feed/episode identities and redirect aliases.

    The final resolved feed URL is the default identity so an HTTP directory
    URL and its HTTPS redirect produce the same favorite/EQ key.  A prior
    cached identity can be supplied during refresh to keep a moved redirect
    stable for callers that continue using the original directory alias.
    """

    if not isinstance(value, Mapping):
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast feed is malformed.")
    requested = canonical_http_url(requested_url)
    resolved = canonical_http_url(
        resolved_url
        or (value.get("resolved_feed_url") if isinstance(value.get("resolved_feed_url"), str) else "")
        or requested
    )
    try:
        identity = canonical_http_url(identity_url or "") if identity_url else resolved
    except CatalogError:
        identity = resolved

    aliases: list[str] = []
    # Current mandatory identities come first so a long redirect history can
    # never crowd the requested/resolved/stable identity out of the 8-entry
    # public contract.
    for candidate in [
        requested,
        resolved,
        identity,
        *(value.get("feed_aliases", []) if isinstance(value.get("feed_aliases"), list) else []),
    ]:
        if not isinstance(candidate, str):
            continue
        try:
            canonical = canonical_http_url(candidate)
        except CatalogError:
            continue
        if canonical not in aliases:
            aliases.append(canonical)
        if len(aliases) >= 8:
            break

    raw_items = value.get("items")
    if not isinstance(raw_items, list) or len(raw_items) > MAX_FEED_ITEMS:
        raise _error(HTTPStatus.BAD_GATEWAY, "FEED_SCHEMA_INVALID", "Podcast feed items are malformed.")
    items: list[dict[str, Any]] = []
    for raw in raw_items:
        if not isinstance(raw, Mapping):
            continue
        item = dict(raw)
        guid = podcast_identifier(item.get("guid"), 1024)
        enclosures = item.get("enclosures")
        if not guid and isinstance(enclosures, list) and enclosures:
            first = enclosures[0]
            if isinstance(first, Mapping):
                guid = podcast_identifier(first.get("url"), 8192)
        if not guid:
            continue
        item["guid"] = guid
        item["stable_id"] = hashlib.sha256(f"{identity}\n{guid}".encode("utf-8")).hexdigest()
        items.append(item)

    result = dict(value)
    result["feed_url"] = requested
    result["resolved_feed_url"] = resolved
    result["feed_identity_url"] = identity
    result["feed_aliases"] = aliases
    result["items"] = items
    return result


def parse_json_object(data: bytes, *, code: str = "CATALOG_JSON_INVALID") -> dict[str, Any]:
    try:
        value = json.loads(
            data.decode("utf-8"),
            parse_constant=lambda _value: (_ for _ in ()).throw(ValueError("non-finite number")),
        )
    except (UnicodeDecodeError, json.JSONDecodeError, ValueError, RecursionError):
        raise _error(HTTPStatus.BAD_GATEWAY, code, "Catalog JSON is malformed.") from None
    if not isinstance(value, dict):
        raise _error(HTTPStatus.BAD_GATEWAY, code, "Catalog JSON must be an object.")
    return value


def _integer(value: Any, *, minimum: int = 0, maximum: int = 10**15) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        return 0
    return max(minimum, min(value, maximum))


def _peertube_choice(value: Any, *, relation: str) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    url_value = value.get("fileDownloadUrl") if relation == "download" else value.get("fileUrl")
    if not isinstance(url_value, str):
        return None
    url = _optional_url(url_value)
    if not url or not urllib.parse.urlsplit(url).path.lower().endswith(".mp4"):
        return None
    resolution = value.get("resolution")
    height = 0
    label = ""
    if isinstance(resolution, dict):
        height = _integer(resolution.get("id"), maximum=100_000)
        label = bounded_text(resolution.get("label"), 64)
    return {
        "url": url,
        "relation": relation,
        "height": height,
        "label": label,
        "size": _integer(value.get("size")),
    }


def normalize_peertube_detail(detail: Mapping[str, Any], watch_url: str, expected_uuid: str) -> dict[str, Any]:
    """Validate one exact-origin PeerTube detail response and choose media."""

    if not isinstance(detail, Mapping):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube detail is malformed.")
    expected_uuid = expected_uuid.lower()
    if not _UUID.fullmatch(expected_uuid):
        raise _error(HTTPStatus.BAD_REQUEST, "PEERTUBE_UUID_INVALID", "PeerTube video UUID is invalid.")
    actual_uuid = detail.get("uuid")
    if not isinstance(actual_uuid, str) or actual_uuid.lower() != expected_uuid:
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_ID_MISMATCH", "PeerTube detail did not match the requested video.")
    expected_origin = _origin(watch_url)
    detail_url = detail.get("url")
    if not isinstance(detail_url, str):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube detail URL is missing.")
    try:
        canonical_detail_url = canonical_http_url(detail_url)
    except CatalogError:
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube detail URL is invalid.") from None
    input_path = urllib.parse.unquote(urllib.parse.urlsplit(canonical_http_url(watch_url)).path)
    detail_path = urllib.parse.unquote(urllib.parse.urlsplit(canonical_detail_url).path)
    input_match = re.fullmatch(r"/(videos/watch|w)/([A-Za-z0-9_-]{8,64})/?", input_path)
    detail_match = re.fullmatch(r"/(videos/watch|w)/([A-Za-z0-9_-]{8,64})/?", detail_path)
    detail_identity_ok = False
    if detail_match:
        route, identifier = detail_match.groups()
        if route == "videos/watch":
            detail_identity_ok = identifier.lower() == expected_uuid
        elif _UUID.fullmatch(identifier):
            detail_identity_ok = identifier.lower() == expected_uuid
        elif input_match and input_match.groups() == detail_match.groups():
            detail_identity_ok = True
    if _origin(canonical_detail_url) != expected_origin or not detail_identity_ok:
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_ID_MISMATCH", "PeerTube detail did not match the requested origin.")
    privacy = detail.get("privacy")
    state = detail.get("state")
    if (
        not isinstance(privacy, Mapping)
        or isinstance(privacy.get("id"), bool)
        or privacy.get("id") != 1
    ):
        raise _error(HTTPStatus.UNPROCESSABLE_ENTITY, "PEERTUBE_NOT_PUBLIC", "PeerTube video is not public.")
    if (
        not isinstance(state, Mapping)
        or isinstance(state.get("id"), bool)
        or state.get("id") != 1
    ):
        raise _error(HTTPStatus.UNPROCESSABLE_ENTITY, "PEERTUBE_NOT_PUBLISHED", "PeerTube video is not published.")
    nsfw = detail.get("nsfw")
    if not isinstance(nsfw, bool):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_RATING_INVALID", "PeerTube content rating is malformed.")
    nsfw_flags = detail.get("nsfwFlags", 0)
    if (
        isinstance(nsfw_flags, bool)
        or not isinstance(nsfw_flags, int)
        or nsfw_flags < 0
        or nsfw_flags > 7
        or (not nsfw and nsfw_flags != 0)
    ):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_RATING_INVALID", "PeerTube content rating flags are malformed.")
    is_live = detail.get("isLive")
    if not isinstance(is_live, bool):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube live state is malformed.")
    title = bounded_text(detail.get("name"), 512)
    if not title:
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube title is missing.")

    hls_choices: list[dict[str, Any]] = []
    file_choices: list[dict[str, Any]] = []
    download_choices: list[dict[str, Any]] = []
    playlists = detail.get("streamingPlaylists", [])
    files = detail.get("files", [])
    if not isinstance(playlists, list) or not isinstance(files, list):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube media choices are malformed.")
    if len(playlists) > 64 or len(files) > 256:
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_TOO_LARGE", "PeerTube detail has too many media choices.")
    for playlist in playlists:
        if not isinstance(playlist, dict):
            continue
        playlist_url = playlist.get("playlistUrl")
        if isinstance(playlist_url, str):
            normalized = _optional_url(playlist_url)
            if normalized and urllib.parse.urlsplit(normalized).path.lower().endswith(".m3u8"):
                hls_choices.append({"url": normalized, "relation": "hls"})
        playlist_files = playlist.get("files", [])
        if not isinstance(playlist_files, list):
            raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube playlist files are malformed.")
        if len(playlist_files) > 64:
            raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_TOO_LARGE", "PeerTube playlist has too many media choices.")
        for value in playlist_files:
            choice = _peertube_choice(value, relation="play")
            if choice:
                file_choices.append(choice)
            choice = _peertube_choice(value, relation="download")
            if choice:
                download_choices.append(choice)
    for value in files:
        choice = _peertube_choice(value, relation="play")
        if choice:
            file_choices.append(choice)
        choice = _peertube_choice(value, relation="download")
        if choice:
            download_choices.append(choice)

    def dedupe(values: list[dict[str, Any]]) -> list[dict[str, Any]]:
        result: list[dict[str, Any]] = []
        seen: set[str] = set()
        for value in values:
            if value["url"] in seen:
                continue
            seen.add(value["url"])
            result.append(value)
        return result

    hls_choices = sorted(dedupe(hls_choices), key=lambda item: item["url"])
    file_choices = sorted(
        dedupe(file_choices),
        key=lambda item: (-item.get("height", 0), -item.get("size", 0), item["url"]),
    )
    download_choices = sorted(
        dedupe(download_choices),
        key=lambda item: (-item.get("height", 0), -item.get("size", 0), item["url"]),
    )
    # An active live broadcast is recordable only from a real adaptive live
    # playlist. A stale/static MP4 rendition must never be relabelled as live.
    playback_url = hls_choices[0]["url"] if hls_choices else (
        file_choices[0]["url"] if file_choices and not is_live else ""
    )
    download_permission = detail.get("downloadEnabled")
    if not isinstance(download_permission, bool):
        raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube download permission is malformed.")
    download_enabled = download_permission and not is_live
    download_url = download_choices[0]["url"] if download_enabled and download_choices else ""
    licence = detail.get("licence")
    licence_id: int | None = None
    licence_label = ""
    if licence is not None:
        if not isinstance(licence, Mapping):
            raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube license metadata is malformed.")
        raw_licence_id = licence.get("id")
        if raw_licence_id is None:
            if licence.get("label") is not None and not isinstance(licence.get("label"), str):
                raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube license metadata is malformed.")
        elif (
            isinstance(raw_licence_id, bool)
            or not isinstance(raw_licence_id, int)
            or not 1 <= raw_licence_id <= 9
        ):
            raise _error(HTTPStatus.BAD_GATEWAY, "PEERTUBE_SCHEMA_INVALID", "PeerTube license metadata is malformed.")
        else:
            licence_id = int(raw_licence_id)
            licence_label = bounded_text(licence.get("label"), 256)
            if licence_id == 9:
                licence_label = "All Rights Reserved"
    return {
        "provider": "peertube",
        "origin": expected_origin,
        "uuid": expected_uuid,
        "watch_url": canonical_detail_url,
        "title": title,
        "description": bounded_text(detail.get("description"), 8192),
        "content_rating": "explicit" if nsfw or nsfw_flags else "not-explicit",
        "nsfw_flags": nsfw_flags,
        "is_live": is_live,
        "delivery": "live" if is_live else "on-demand",
        "media_type": "hls" if hls_choices else "video",
        "recording_kind": "video",
        "playback_url": playback_url,
        "download_url": download_url,
        "download_enabled": bool(download_url),
        "download_permission": download_permission,
        "hls_choices": hls_choices,
        "file_choices": file_choices[:64],
        "download_choices": download_choices[:64] if download_enabled else [],
        "license": licence_label,
        "license_id": licence_id,
    }


def _split_unquoted(value: str, separator: str = ",") -> list[str]:
    result: list[str] = []
    start = 0
    quoted = False
    escaped = False
    for index, char in enumerate(value):
        if escaped:
            escaped = False
            continue
        if char == "\\" and quoted:
            escaped = True
            continue
        if char == '"':
            quoted = not quoted
        elif char == separator and not quoted:
            result.append(value[start:index])
            start = index + 1
    result.append(value[start:])
    return result


def _m3u_metadata(value: str) -> tuple[dict[str, str], str]:
    attributes: dict[str, str] = {}
    matches = list(re.finditer(r"(?is)([a-z0-9-]{1,64})\s*=\s*\"((?:[^\"\\]|\\.)*)\"", value))
    for match in matches:
        raw = match.group(2).replace("\\\"", '"').replace("\\\\", "\\")
        attributes[match.group(1).lower()] = bounded_text(raw, 2048)
    if matches:
        remainder = value[matches[-1].end():].lstrip()
        title = bounded_text(remainder[1:] if remainder.startswith(",") else remainder, 512)
    else:
        parts = _split_unquoted(value)
        title = bounded_text(",".join(parts[1:]), 512) if len(parts) > 1 else ""
    return attributes, title


def _m3u_quotes_balanced(value: str) -> bool:
    quoted = False
    escaped = False
    for char in value:
        if escaped:
            escaped = False
        elif char == "\\" and quoted:
            escaped = True
        elif char == '"':
            quoted = not quoted
    return not quoted


def parse_owncast_playlist(data: bytes) -> list[dict[str, Any]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_PLAYLIST_INVALID", "Owncast playlist is not UTF-8.") from None
    if not text.lstrip().startswith("#EXTM3U"):
        raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_PLAYLIST_INVALID", "Owncast playlist header is invalid.")
    physical = text.splitlines()
    if len(physical) > 20_000 or any(len(line) > 16_384 for line in physical):
        raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_PLAYLIST_TOO_LARGE", "Owncast playlist is too complex.")
    result: list[dict[str, Any]] = []
    index = 0
    while index < len(physical):
        line = physical[index].strip()
        index += 1
        if not line.upper().startswith("#EXTINF:"):
            continue
        metadata = line.split(":", 1)[1]
        continuation_count = 0
        while not _m3u_quotes_balanced(metadata) and index < len(physical) and continuation_count < 8:
            if physical[index].lstrip().upper().startswith("#EXTINF:"):
                break
            metadata += "\n" + physical[index]
            index += 1
            continuation_count += 1
        if not _m3u_quotes_balanced(metadata):
            continue
        uri = ""
        while index < len(physical):
            candidate = physical[index].strip()
            index += 1
            if not candidate:
                continue
            if candidate.upper().startswith("#EXTINF:"):
                index -= 1
                break
            if candidate.startswith("#"):
                continue
            uri = candidate
            break
        if not uri:
            continue
        try:
            stream_url = canonical_http_url(uri)
        except CatalogError:
            continue
        if not _is_public_url_literal(stream_url):
            continue
        if not urllib.parse.urlsplit(stream_url).path.lower().endswith(".m3u8"):
            continue
        attributes, title = _m3u_metadata(metadata)
        instance = _origin(stream_url) + "/"
        logo = _optional_url(attributes.get("tvg-logo", ""), base=instance)
        tags = [bounded_text(item, 64) for item in attributes.get("tvg-tags", "").split(",")]
        result.append({
            "instance_url": instance,
            "stream_url": stream_url,
            "name": attributes.get("tvg-id") or title,
            "title": title or attributes.get("tvg-id", ""),
            "logo_url": logo,
            "tags": [item for item in tags if item][:16],
        })
        if len(result) >= MAX_OWNCAST_ITEMS:
            break
    return result


def parse_owncast_home(data: bytes) -> dict[str, dict[str, Any]]:
    payload = parse_json_object(data, code="OWNCAST_DIRECTORY_INVALID")
    sections = payload.get("sections")
    if not isinstance(sections, list) or len(sections) > 256:
        raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_DIRECTORY_INVALID", "Owncast rating directory is malformed.")
    result: dict[str, dict[str, Any]] = {}
    candidates: list[Any] = []
    featured = payload.get("featured")
    if isinstance(featured, dict):
        candidates.append(featured)
    for section in sections:
        if len(candidates) >= MAX_OWNCAST_ITEMS:
            break
        if not isinstance(section, dict):
            continue
        instances = section.get("instances", [])
        if isinstance(instances, list):
            candidates.extend(instances[:MAX_OWNCAST_ITEMS - len(candidates)])
    for item in candidates[:MAX_OWNCAST_ITEMS]:
        if not isinstance(item, dict) or not isinstance(item.get("nsfw"), bool) or not isinstance(item.get("url"), str):
            continue
        try:
            base = canonical_http_url(item["url"], trailing_slash=True)
        except CatalogError:
            continue
        if not _is_public_url_literal(base):
            continue
        parsed = urllib.parse.urlsplit(base)
        base = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, "/", "", ""))
        tags = item.get("tags", [])
        normalized_tags: list[str] = []
        seen_tags: set[str] = set()
        if isinstance(tags, list):
            # The directory has used both plain strings and current
            # `{name, slug}` objects. Only the bounded display name matters;
            # malformed objects are metadata loss, never a rating bypass.
            for raw_tag in tags[:64]:
                candidate = raw_tag if isinstance(raw_tag, str) else (
                    raw_tag.get("name", "") if isinstance(raw_tag, dict) else ""
                )
                tag = bounded_text(candidate, 64)
                key = tag.casefold()
                if not tag or key in seen_tags:
                    continue
                seen_tags.add(key)
                normalized_tags.append(tag)
                if len(normalized_tags) >= 16:
                    break
        existing = result.get(base)
        if existing and existing.get("nsfw") != item["nsfw"]:
            raise _error(
                HTTPStatus.BAD_GATEWAY,
                "OWNCAST_RATING_CONFLICT",
                "Owncast rating metadata contains conflicting entries.",
            )
        result[base] = {
            "instance_url": base,
            "name": bounded_text(item.get("name"), 512),
            "description": bounded_text(item.get("description"), 8192),
            "stream_title": bounded_text(item.get("streamTitle"), 512),
            "content_rating": "explicit" if item["nsfw"] else "not-explicit",
            "nsfw": item["nsfw"],
            "tags": normalized_tags,
            "logo_url": _optional_url(item.get("logo", ""), base=base) if isinstance(item.get("logo"), str) else "",
            "last_seen": _date(item.get("lastSeen", "")) if isinstance(item.get("lastSeen"), str) else "",
            "streaming_since": _date(item.get("streamingSince", "")) if isinstance(item.get("streamingSince"), str) else "",
        }
    if not result:
        raise _error(HTTPStatus.BAD_GATEWAY, "OWNCAST_RATINGS_MISSING", "Owncast rating metadata is unavailable.", True)
    return result


def normalize_owncast_snapshot(playlist_data: bytes, home_data: bytes) -> dict[str, Any]:
    playlist = parse_owncast_playlist(playlist_data)
    ratings = parse_owncast_home(home_data)
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for stream in playlist:
        rating = ratings.get(stream["instance_url"])
        if not rating or stream["instance_url"] in seen:
            continue
        seen.add(stream["instance_url"])
        merged = {
            **rating,
            "stream_url": stream["stream_url"],
            "name": rating["name"] or stream["name"] or stream["title"],
            "stream_title": rating["stream_title"] or stream["title"],
            "logo_url": rating["logo_url"] or stream["logo_url"],
            "tags": list(dict.fromkeys([*rating["tags"], *stream["tags"]]))[:16],
            "delivery": "live",
            "media_type": "hls",
            "recording_kind": "video",
        }
        items.append(merged)
    return {"provider": "owncast", "items": items}
