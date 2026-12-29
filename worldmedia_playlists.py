"""User-owned M3U channel lists. Never fetched as catalogs or stored in cache.

Online playlists and linked lists use the bounded, DNS-pinned public-network
fetcher. Playback and artwork use safe relays.
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlunsplit

from worldmedia_catalog import BoundedFetcher
from worldmedia_media import SafeConnector
from worldmedia_runtime import _atomic_write_json
from worldmedia_security import ApiError

MAX_PLAYLIST_BYTES = 8 * 1024 * 1024
MAX_IMPORT_CHANNELS = 5_000
MAX_LINKED_PLAYLISTS = 4
_HLS_TAG = re.compile(r'^\s*#EXT-X-', re.MULTILINE | re.IGNORECASE)
MAX_STORE_BYTES = 64 * 1024 * 1024
MAX_BACKUP_STREAMS = 5
PLAYLIST_TYPES = frozenset({'radio', 'tv', 'audio', 'video'})
REFRESH_MODES = frozenset({'manual', 'launch', '6h', '24h'})
DEFAULT_ONLINE_REFRESH_MODE = 'launch'
MAX_REFRESH_ERROR_LEN = 240
BACKUP_STREAM_TAG = '#WORLDMEDIA-BACKUP:'  # Older readers ignore this comment in converted JSON lists.
_ATTR = re.compile(r'([\w-]+)\s*=\s*(?:"([^"]*)"|\x27([^\x27]*)\x27|([^\s,]+))')
_GITHUB_BLOB_HOSTS = frozenset({'github.com', 'www.github.com'})
_GIST_HOSTS = frozenset({'gist.github.com'})
_ITEM_ID_RE = re.compile(r'^playlist:[a-f0-9]{64}$')
_ISO_UTC_RE = re.compile(r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$')
_GENERIC_CHANNEL_TITLE_RE = re.compile(r'^channel \d+$', re.IGNORECASE)


def _label(value: str, limit: int = 512) -> str:
    return re.sub(r'[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]', '', value).strip()[:limit]


# Built-in source labels and personal collections shown in the Library.
_RESERVED_NAMES = frozenset({
    'iptv-org', 'radio browser', 'internet archive', 'my playlists', 'favorites', 'computer', 'web',
    'browser', 'nasa', 'wikimedia commons', 'librivox', 'media.ccc.de', 'gpodder podcasts',
    'peertube', 'owncast', 'library of congress', 'all sources',
})


def _display_name(value: str) -> str:
    name = _label(value, 41) if isinstance(value, str) else ''
    if not 1 <= len(name) <= 40:
        raise ValueError('Enter a playlist name of 1 to 40 characters.')
    return name


def _available_name(entries: list[dict], identity: str, name: str, *, suggested=False) -> str:
    taken = _RESERVED_NAMES.union(e['name'].strip().casefold() for e in entries if e['id'] != identity)
    if name.casefold() not in taken:
        return name
    if not suggested:
        raise ApiError(409, 'PLAYLIST_NAME_CONFLICT', 'That name is already in use. Choose another playlist name.')
    # Two unnamed links from the same host can still be saved.
    suffix = 2
    while True:
        ending = f' ({suffix})'
        candidate = name[:40 - len(ending)] + ending
        if candidate.casefold() not in taken:
            return candidate
        suffix += 1


_URL_FORMAT_MARK = re.compile(r'[\x85\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]')


def _web_url(value: str) -> str:
    if not value or len(value) > 4096 or _URL_FORMAT_MARK.search(value) or re.search(r'[\x00-\x20\x7f\\|]', value):
        return ''
    try:
        url = urlsplit(value)
        host = (url.hostname or '').lower().rstrip('.')
        if (url.scheme not in {'http', 'https'} or not host or url.username is not None or url.password is not None
                or host == 'localhost' or host.endswith('.localhost') or url.port == 0):
            return ''
        try:
            ipaddress.ip_address(host)
            from worldmedia_media import _is_global_address
            if not _is_global_address(host):
                return ''
        except ValueError:
            pass  # Hostnames are DNS-checked when played, not during import.
        return value
    except ValueError:
        return ''


def normalized_stream_key(value: str) -> tuple:
    url = urlsplit(value)
    port = url.port or (443 if url.scheme == 'https' else 80)
    return (url.scheme, url.hostname.rstrip('.').lower(), port, url.path or '/', url.query)


def _stream_path_key(value: str) -> tuple:
    url = urlsplit(value)
    port = url.port or (443 if url.scheme == 'https' else 80)
    return (url.scheme.lower(), (url.hostname or '').rstrip('.').lower(), port, url.path or '/')


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')


def normalize_online_playlist_url(value: str) -> str:
    """Normalize supported online playlist web links (such as GitHub /blob/ and
    Gist URLs) to their raw file URL while preserving public HTTP(S) safety."""
    cleaned = _web_url(value.strip()) if isinstance(value, str) else ''
    if not cleaned:
        return ''
    parts = urlsplit(cleaned)._replace(fragment='')
    host = (parts.hostname or '').lower().rstrip('.')
    if host in _GITHUB_BLOB_HOSTS and parts.port in (None, 80, 443):
        segments = [seg for seg in parts.path.split('/') if seg]
        if (len(segments) >= 5 and segments[2] in {'blob', 'raw'}
                and all(seg not in {'.', '..'} for seg in segments)):
            raw_path = '/' + '/'.join([segments[0], segments[1], *segments[3:]])
            query = '' if parts.query.lower() in {'raw=true', 'raw=1', 'plain=1'} else parts.query
            return _web_url(urlunsplit(('https', 'raw.githubusercontent.com', raw_path, query, '')))
    if host in _GIST_HOSTS and parts.port in (None, 80, 443):
        segments = [seg for seg in parts.path.split('/') if seg]
        if len(segments) >= 2 and all(seg not in {'.', '..'} for seg in segments):
            raw_path = ''
            if len(segments) == 2:
                raw_path = f'/{segments[0]}/{segments[1]}/raw'
            elif segments[2] == 'raw':
                raw_path = '/' + '/'.join(segments)
            if raw_path:
                return _web_url(urlunsplit(('https', 'gist.githubusercontent.com', raw_path, '', '')))
    return _web_url(urlunsplit(parts))


def validate_stream_addresses(payload: dict) -> None:
    urls = payload.get('urls')
    if set(payload) != {'urls'} or not isinstance(urls, list) or not 1 <= len(urls) <= 1 + MAX_BACKUP_STREAMS:
        raise ValueError('Enter a main address and up to five backup addresses.')
    if any(not isinstance(url, str) or not _web_url(url) for url in urls):
        raise ValueError('Enter a public HTTP or HTTPS address without a username or password.')


def _playlist_url(value: str, base_url: str) -> str:
    # Validate before urljoin: URL parsers can silently strip control characters.
    if not value or re.search(r'[\x00-\x20\x7f\\|]', value):
        return ''
    try:
        return _web_url(urljoin(base_url, value) if base_url else value)
    except ValueError:
        return ''


def _points_at_private(value: str, base_url: str) -> bool:
    """True for an entry _playlist_url refuses only because its address is
    this computer or a private network (localhost, 127.0.0.1, 192.168.x.x...),
    so the import can say why. The rule itself is _web_url's and is unchanged."""
    if not value or re.search(r'[\x00-\x20\x7f\\|]', value):
        return False
    try:
        url = urlsplit(urljoin(base_url, value) if base_url else value)
        host = (url.hostname or '').lower().rstrip('.')
        if url.scheme not in {'http', 'https'} or not host or url.username is not None or url.password is not None:
            return False
        if host == 'localhost' or host.endswith('.localhost'):
            return True
        try:
            return not ipaddress.ip_address(host).is_global
        except ValueError:
            return False
    except ValueError:
        return False


_PLS_KEY = re.compile(r'(file|title)(\d{1,9})')


def is_pls(text: str) -> bool:
    """True when the first line that is not blank or a comment is [playlist].
    Text that starts with #EXTM3U is always M3U."""
    if not isinstance(text, str):
        return False
    for raw in text.lstrip('\ufeff').splitlines():
        line = raw.strip()
        if line.upper().startswith('#EXTM3U'):
            return False
        if line and line[0] not in ';#':
            return line.lower() == '[playlist]'
    return False


def pls_to_m3u(text: str) -> str:
    """Rewrite a PLS playlist as the equivalent M3U text.

    Only M3U is ever stored, so older releases can still read playlists.json,
    and every entry then goes through parse_playlist's URL checks and limits.
    """
    if len(text.encode('utf-8')) > MAX_PLAYLIST_BYTES:
        raise ValueError('Playlist file exceeds the 8 MiB import limit; split it into smaller files.')
    entries: dict[int, dict[str, str]] = {}
    for raw in text.lstrip('\ufeff').splitlines():
        line = raw.strip()
        if not line or line[0] in ';#[':
            continue
        key, sep, value = line.partition('=')
        match = _PLS_KEY.fullmatch(key.strip().lower())
        if sep and match:
            entries.setdefault(int(match[2]), {})[match[1]] = value.strip()
    lines = ['#EXTM3U']
    for number in sorted(entries):
        url = entries[number].get('file', '')
        # A '#' line is a comment or directive in M3U, never an entry.
        if not url or url.startswith('#'):
            continue
        # The first comma after "-1" starts the name, so commas and '=' in it are kept as text.
        lines += [f"#EXTINF:-1,{_label(entries[number].get('title', ''))}", url]
    return '\n'.join(lines) + '\n'


XSPF_NS = 'http://xspf.org/ns/0/'
_XSPF_FIELDS = {'location', 'title', 'creator', 'image'}
_XSPF_MAX_DEPTH = 64
_XSPF_NOT_PLAYLIST = 'This file is XML or a web page, not an M3U, PLS or XSPF playlist.'
_XML_START = re.compile('\ufeff?\\s*<')
# Every character str.splitlines() breaks on: none may reach a stored M3U line.
_LINE_BREAK = re.compile('[\\n\\r\\x0b\\x0c\\x1c-\\x1e\\x85\\u2028\\u2029]')
_URL_SCHEME = re.compile(r'[A-Za-z][A-Za-z0-9+.-]*:')


class _NotXspf(ValueError):
    """XML (or HTML) whose root is not an XSPF <playlist>."""


def is_xml(text: str) -> bool:
    """True when the first non-blank character, after an optional BOM, is '<'.

    M3U and PLS never start that way, so such text is only ever read as XSPF:
    anything else that looks like XML is refused, never parsed as M3U."""
    return isinstance(text, str) and bool(_XML_START.match(text))


def _xspf_link(value: object) -> str:
    """A value that can sit on one M3U line; parse_playlist still checks it."""
    if not isinstance(value, str) or _URL_FORMAT_MARK.search(value):
        return ''
    value = value.strip()
    if not value or len(value) > 4096 or _LINE_BREAK.search(value) or value.startswith('#'):
        return ''
    return value


def _xspf_name(value: str) -> str:
    return _label(re.sub(r'\s+', ' ', value or ''))


class _XspfReader:
    """Streaming parser target. Never builds an XML tree: each track is turned
    into its two M3U lines when it ends, and dropped if it has no location."""

    def __init__(self):
        self.path: list[str] = []
        self.namespace = ''
        self.root_seen = False
        self.title = ''
        self.lines: list[str] = ['#EXTM3U']
        self._track: dict | None = None
        self._text: list[str] | None = None
        self._text_depth = 0

    def start(self, tag, attrib):
        namespace, _, local = tag[1:].partition('}') if tag.startswith('{') else ('', '', tag)
        if not self.path:
            if local != 'playlist' or namespace not in {'', XSPF_NS}:
                raise _NotXspf(_XSPF_NOT_PLAYLIST)
            self.namespace = namespace
            self.root_seen = True
        if len(self.path) >= _XSPF_MAX_DEPTH:
            raise ValueError('This XSPF playlist is nested too deeply to import.')
        # Extension elements in other namespaces are kept out of the path match.
        self.path.append(local if namespace == self.namespace else '')
        if self._text is not None:
            return
        if self.path == ['playlist', 'trackList', 'track']:
            # Only the chosen location is kept, however many a track lists.
            self._track = {'web': '', 'relative': '', 'other': ''}
        elif self.path == ['playlist', 'title'] or (
                self._track is not None and len(self.path) == 4 and local in _XSPF_FIELDS and self.path[3]):
            self._text = []
            self._text_depth = len(self.path)

    def data(self, text):
        if self._text is not None:
            self._text.append(text)

    def end(self, tag):
        depth = len(self.path)
        local = self.path.pop()
        if self._text is not None and depth == self._text_depth:
            value = ''.join(self._text)
            self._text = None
            if depth == 2:
                self.title = self.title or _xspf_name(value)[:160]
            elif local == 'location':
                self._location(value)
            elif local not in self._track:
                self._track[local] = value
        elif depth == 3 and self._track is not None:
            self._finish(self._track)
            self._track = None

    def _location(self, value: str) -> None:
        # First public web address; else the first relative one (resolved for
        # online lists); else the first other one, so parse_playlist counts the
        # track as skipped instead of it vanishing.
        value = _xspf_link(value)
        track = self._track
        if not value or track['web']:
            return
        if _web_url(value):
            track['web'] = value
        elif not _URL_SCHEME.match(value):
            track['relative'] = track['relative'] or value
        else:
            track['other'] = track['other'] or value

    def _finish(self, track: dict) -> None:
        url = track['web'] or track['relative'] or track['other']
        if not url:
            return
        image = _xspf_link(track.get('image', ''))
        logo = f' tvg-logo="{image}"' if image and '"' not in image and (
            _web_url(image) or not _URL_SCHEME.match(image)) else ''
        name = _xspf_name(track.get('title', '')) or _xspf_name(track.get('creator', ''))
        self.lines += [f'#EXTINF:-1{logo},{name}', url]

    def close(self):
        return None


def DefusedXMLParser(*args, **kwargs):
    """Keep the playlist parser constructor patchable without importing XML at startup."""
    from defusedxml.ElementTree import DefusedXMLParser as parser

    return parser(*args, **kwargs)


def read_xspf(text: str) -> tuple[str, str]:
    """Parse XSPF with DTDs and entities forbidden. Returns (playlist title, M3U text).

    Like PLS, only the equivalent M3U is ever stored, so older releases can still
    read playlists.json and every entry goes through parse_playlist's checks.
    Raises _NotXspf when the text is XML or HTML but not an XSPF playlist.
    """
    if len(text.encode('utf-8')) > MAX_PLAYLIST_BYTES:
        raise ValueError('Playlist file exceeds the 8 MiB import limit; split it into smaller files.')
    from defusedxml.common import DefusedXmlException, DTDForbidden

    reader = _XspfReader()
    parser = DefusedXMLParser(target=reader, forbid_dtd=True, forbid_entities=True, forbid_external=True)
    text = text.lstrip('\ufeff')
    try:
        for start in range(0, len(text), 1 << 20):
            parser.feed(text[start:start + (1 << 20)])
        parser.close()
    except DTDForbidden as error:
        # A DOCTYPE comes before the root, so its name tells a web page from XSPF.
        if str(error.name).rpartition(':')[2] != 'playlist':
            raise _NotXspf(_XSPF_NOT_PLAYLIST) from None
        raise ValueError('This XSPF playlist contains a DTD or entity declarations, which are not allowed.') from None
    except DefusedXmlException:
        raise ValueError('This XSPF playlist contains a DTD or entity declarations, which are not allowed.') from None
    except (SyntaxError, RecursionError):
        if not reader.root_seen:
            raise _NotXspf(_XSPF_NOT_PLAYLIST) from None
        raise ValueError('This XSPF playlist is not valid XML.') from None
    return reader.title, '\n'.join(reader.lines) + '\n'


def xspf_to_m3u(text: str) -> str:
    """Rewrite an XSPF playlist as the equivalent M3U text."""
    return read_xspf(text)[1]


def as_m3u(text: str) -> str:
    """Playlist text as M3U: PLS and XSPF are converted, M3U is returned unchanged.

    Text that starts like XML is converted as XSPF or refused, never read as M3U."""
    if is_xml(text):
        return xspf_to_m3u(text)
    return pls_to_m3u(text) if is_pls(text) else text


TRUE_MARKS = frozenset({'true', '1', 'yes'})
FALSE_MARKS = frozenset({'false', '0', 'no'})
AUTO_FALLBACK_TYPE = 'tv'
_AUDIO_PATH = re.compile(r'\.(mp3|aac|ogg|oga|flac|wav|m4a)$')


def _extinf_parts(line: str) -> tuple[dict, str]:
    """The attributes (lower-case names) and the raw display name of an
    #EXTINF line. Only a comma outside a quoted attribute starts the name."""
    quote = ''
    split_at = len(line)
    for index, char in enumerate(line):
        if char in {'"', "'"}:
            if not quote:
                quote = char
            elif quote == char:
                quote = ''
        elif char == ',' and not quote:
            split_at = index
            break
    attrs = {m[1].lower(): next((v for v in m.groups()[1:] if v is not None), '')
             for m in _ATTR.finditer(line[:split_at])}
    return attrs, line[split_at + 1:]


def auto_type(text: str, base_url: str = '') -> str:
    """The type "Add as: Auto" gives a channel whose file entry does not say
    radio or TV: the type most entries of the same file do say (a radio="..."
    mark, or an audio file ending for radio). A tie, or a file where no entry
    says, gives TV, the type every import used before Auto existed.

    The result is what gets saved as the playlist's default type, so the saved
    store only ever holds 'tv' or 'radio' and older versions can still read it."""
    radio, tv = typed_counts(text, base_url)
    if radio > tv:
        return 'radio'
    if tv > radio:
        return 'tv'
    return AUTO_FALLBACK_TYPE


def _playlist_lines(text: str, base_url: str, linked=None):
    for index, raw in enumerate(text.lstrip('\ufeff').splitlines()):
        child = linked.get(str(index)) if linked else None
        if child is None:
            yield raw, base_url
        else:
            # The linked address consumes any metadata pending in the parent.
            yield '#EXTM3U', base_url
            yield from _playlist_lines(child['text'], child['base_url'])
            yield '#EXTM3U', base_url


def typed_counts(text: str, base_url: str = '', *, linked=None) -> tuple[int, int]:
    """How many entries of an M3U text say radio and how many say TV."""
    radio = tv = 0
    marked = ''
    for raw, base_url in _playlist_lines(text, base_url, linked):
        line = raw.strip()
        if not line:
            continue
        if line.upper().startswith('#EXTINF:'):
            marked = _extinf_parts(line)[0].get('radio', '').lower()
            continue
        if line.upper() == '#EXTM3U':
            marked = ''
            continue
        if line.startswith('#'):
            continue
        url = _playlist_url(line, base_url)
        if url:
            if marked in TRUE_MARKS or (marked not in FALSE_MARKS and _AUDIO_PATH.search(urlsplit(url).path.lower())):
                radio += 1
            elif marked in FALSE_MARKS:
                tv += 1
        marked = ''
    return radio, tv


def parse_playlist(text: str, default_type: str = 'tv', base_url: str = '', *,
                   count_defaulted: bool = False, linked=None, max_channels=None, include_raw_metadata=False) -> dict:
    """Channels of an M3U text. With ``count_defaulted``, the result also says
    how many channels took ``default_type`` (the "Add as" choice) because
    neither a radio="..." mark nor an audio file ending told their type
    (``defaulted``), and how many of the skipped entries point at this
    computer or a private network (``private``).

    ``default_type`` 'auto' is resolved with auto_type() first; the result then
    has ``default_type`` (what was used) and ``auto``: 'majority' when most
    entries that say their type decided it, 'fallback' when none said or it
    was a tie (TV then).

    Two entries with the same address and type are one channel when their
    names are the same too. With different names both are kept: the first
    keeps the id it always had (type + address), each later one gets an id
    that also includes its name, so saved favorites keep pointing at the same
    channel."""
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Choose a non-empty M3U, M3U8, PLS, XSPF, JSON or CSV channel playlist.')
    if len(text.encode('utf-8')) > MAX_PLAYLIST_BYTES:
        raise ValueError('Playlist file exceeds the 8 MiB import limit; split it into smaller files.')
    auto = ''
    if default_type == 'auto':
        radio_count, tv_count = typed_counts(text, base_url if base_url and _web_url(base_url) else '', linked=linked)
        auto = 'majority' if radio_count != tv_count else 'fallback'
        default_type = ('radio' if radio_count > tv_count else 'tv' if tv_count > radio_count
                        else AUTO_FALLBACK_TYPE)
    if not isinstance(default_type, str) or default_type not in {'tv', 'radio'}:
        raise ValueError('Default channel type must be Auto, TV or Radio.')
    if base_url and not _web_url(base_url):
        raise ValueError('Playlist base URL is invalid.')
    if _HLS_TAG.search(text):
        raise ValueError('This is an HLS playback manifest. Use Add link and choose Single channel for its public URL.')
    items, seen, names_at = [], set(), {}
    attrs, title, group, headers = {}, '', '', {}
    skipped = duplicates = defaulted = private = truncated = 0
    backups = {}
    pending_extinf = False
    exported_duplicates = {}
    for raw, base_url in _playlist_lines(text, base_url, linked):
        line = raw.strip()
        if not line:
            continue
        if line.upper() == '#EXTM3U':
            # A linked list starts and ends a separate metadata scope.
            attrs, title, group, headers, backups = {}, '', '', {}, {}
            pending_extinf = False
            continue
        if line.upper().startswith('#EXTINF:'):
            if pending_extinf:
                # A second title abandons the entry that never supplied a URL.
                group, headers, backups = '', {}, {}
            pending_extinf = True
            attrs, title = _extinf_parts(line)
            group = group or attrs.get('group-title', '')
            continue
        if line.upper().startswith('#EXTGRP:'):
            group = line.partition(':')[2]
            continue
        if line.lower().startswith('#extvlcopt:'):
            raw_opt = raw.lstrip(' \t').rstrip('\r\n')
            key, _, value = raw_opt.partition(':')[2].partition('=')
            mapped = {'http-referrer': 'referer', 'http-referer': 'referer', 'http-user-agent': 'userAgent'}.get(key.lower())
            if len(value) <= 1024:
                if mapped == 'referer' and _web_url(value.strip()):
                    headers[mapped] = value.strip()
                elif mapped == 'userAgent' and re.fullmatch(r'[\x20-\x7e]+', value):
                    headers[mapped] = value
            continue
        if line.startswith(BACKUP_STREAM_TAG):
            # One extra distinct address allows the primary to appear anywhere.
            if len(backups) <= MAX_BACKUP_STREAMS:
                backup = _playlist_url(line[len(BACKUP_STREAM_TAG):], base_url)
                if backup:
                    backups.setdefault(normalized_stream_key(backup), backup)
            continue
        if line.startswith('#'):
            continue
        pending_extinf = False
        url = _playlist_url(line, base_url)
        if not url:
            skipped += 1
            if count_defaulted and _points_at_private(line, base_url):
                private += 1
        else:
            path = urlsplit(url).path.lower()
            audio = bool(_AUDIO_PATH.search(path))
            radio = attrs.get('radio', '').lower()
            marked_type = attrs.get('worldmedia-type')
            media_type = (marked_type if marked_type in PLAYLIST_TYPES else
                          'radio' if radio in TRUE_MARKS else 'tv' if radio in FALSE_MARKS else
                          'radio' if audio else default_type)
            kind = ('hls' if path.endswith('.m3u8') else 'dash' if path.endswith('.mpd')
                    else 'audio' if media_type in {'radio', 'audio'} else 'video')
            delivery, rating = 'live', 'unrated'
            if marked_type in PLAYLIST_TYPES:
                if attrs.get('worldmedia-kind') in {'audio', 'video', 'hls', 'dash'}:
                    kind = attrs['worldmedia-kind']
                if attrs.get('worldmedia-delivery') in {'live', 'on-demand', 'unknown'}:
                    delivery = attrs['worldmedia-delivery']
                if attrs.get('worldmedia-rating') in {'explicit', 'not-explicit'}:
                    rating = attrs['worldmedia-rating']
            name = _label(title)
            if not name:
                title = attrs.get('tvg-name', '')
                name = _label(title)
            address = 'playlist:' + hashlib.sha256((media_type + '\n' + url).encode('utf-8')).hexdigest()
            identity = address
            if address in seen:
                # Same address and type: the same channel again unless it has
                # another name (then it gets an id of its own; see above).
                identity = ('playlist:' + hashlib.sha256((media_type + '\n' + url + '\n' + name).encode('utf-8')).hexdigest()
                            if name and name not in names_at.get(address, ()) else '')
            if not identity and marked_type in PLAYLIST_TYPES:
                # Two saved items can have the same name and edited address.
                key = (address, name)
                occurrence = exported_duplicates.get(key, 0) + 1
                exported_duplicates[key] = occurrence
                identity = 'playlist:' + hashlib.sha256(
                    f"{media_type}\n{url}\n{name}\n{occurrence}".encode('utf-8')
                ).hexdigest()
            if not identity or identity in seen:
                duplicates += 1
            else:
                seen.add(identity)
                names_at.setdefault(address, set()).add(name)
                if max_channels is not None and len(items) >= max_channels:
                    truncated += 1
                    attrs, title, group, headers, backups = {}, '', '', {}, {}
                    continue
                if radio not in TRUE_MARKS | FALSE_MARKS and not audio:
                    defaulted += 1
                extra = {'artworkUrl': _playlist_url(attrs.get('tvg-logo', ''), base_url)}
                tvg_id = _label(attrs.get('tvg-id', ''), 128)
                if tvg_id:
                    extra['tvgId'] = tvg_id
                if include_raw_metadata:
                    # Packs filter embedded addresses before display limits can cut off their credentials.
                    extra['rawMetadata'] = {
                        'name': title, 'group': group,
                        'country': attrs.get('tvg-country', ''), 'language': attrs.get('tvg-language', ''),
                        'logo': attrs.get('tvg-logo', ''),
                    }
                group = _label(group)
                if backups:
                    backups.pop(normalized_stream_key(url), None)
                alternates = list(backups.values())[:MAX_BACKUP_STREAMS]
                if alternates:
                    extra['backupStreamUrls'] = alternates
                items.append({
                    'id': identity, 'source': 'playlist', 'title': name or f'Channel {len(items) + 1}',
                    'description': group, 'type': media_type, 'stream_url': url,
                    'stream_kind': kind, 'delivery': delivery, 'download_url': '',
                    'download_name': '', 'thumbnail': '', 'source_url': '',
                    'country': _label(attrs.get('tvg-country', ''), 16),
                    'language': _label(attrs.get('tvg-language', ''), 32),
                    'year': None, 'license': 'See provider terms', 'tags': [group] if group else [],
                    'content_rating': rating, 'capture_headers': dict(headers),
                    '_extra': extra,
                })
        attrs, title, group, headers = {}, '', '', {}
        backups = {}
    if not items:
        raise ValueError('No supported public HTTP(S) channels found. Local files, relative paths, private IPs and non-web streams are not supported.')
    result = {'items': items, 'skipped': skipped, 'duplicates': duplicates}
    if count_defaulted:
        result['defaulted'] = defaulted
        # Part of ``skipped``: entries pointing at this computer or a private network.
        result['private'] = private
    if max_channels is not None:
        result['truncated'] = truncated
    if auto:
        result['default_type'] = default_type
        result['auto'] = auto
    return result


def _linked_candidates(text: str, base_url: str) -> dict:
    m3u, m3u8 = {}, {}
    entries = 0
    for index, raw in enumerate(text.lstrip('\ufeff').splitlines()):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        entries += 1
        if len(m3u) >= MAX_LINKED_PLAYLISTS and entries > MAX_LINKED_PLAYLISTS:
            break
        url = _playlist_url(line, base_url)
        if not url:
            continue
        path = urlsplit(url).path.lower()
        if path.endswith('.m3u') and len(m3u) < MAX_LINKED_PLAYLISTS:
            m3u[index] = url
        elif path.endswith('.m3u8') and entries <= MAX_LINKED_PLAYLISTS:
            m3u8[index] = url
    candidates = m3u | m3u8 if entries <= MAX_LINKED_PLAYLISTS else m3u
    return {str(index): candidates[index] for index in sorted(candidates)[:MAX_LINKED_PLAYLISTS]}


def _linked_list(text: str, base_url: str) -> bool:
    if not text.lstrip().upper().startswith('#EXTM3U'):
        return False
    marked = False
    for raw in text.splitlines():
        line = raw.strip()
        if line.upper().startswith('#EXTINF:'):
            marked = True
        elif line and not line.startswith('#'):
            if marked and _playlist_url(line, base_url):
                return True
            marked = False
    return False


def _fetch_playlist(fetcher, url: str, limit: int):
    return fetcher.fetch(url, accept='application/vnd.apple.mpegurl, audio/x-mpegurl, audio/x-scpls, application/xspf+xml, '
                         'application/json, text/csv, text/plain, */*;q=0.5',
                         allowed_types=('application/vnd.apple.mpegurl', 'application/x-mpegurl', 'application/mpegurl',
                                        'audio/x-mpegurl', 'audio/mpegurl', 'text/plain', 'text/x-mpegurl',
                                        'audio/x-scpls', 'audio/scpls', 'application/xspf+xml', 'application/xml', 'text/xml',
                                        'application/json', 'text/json', 'text/csv', 'text/comma-separated-values',
                                        'application/octet-stream', 'binary/octet-stream'),
                         max_compressed=limit, max_decoded=limit)


def _decode_playlist(data: bytes) -> str:
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return data.decode('cp1252', errors='replace')


def _expand_linked(fetcher, candidates: dict, remaining: int) -> tuple[dict, dict]:
    linked = {}
    failed = byte_limited = 0
    for index, url in candidates.items():
        if remaining <= 0:
            byte_limited += 1
            continue
        try:
            fetched = _fetch_playlist(fetcher, url, remaining)
        except (ApiError, OSError, ValueError) as error:
            remaining -= getattr(error, 'body_bytes', 0)
            if remaining < 0 or getattr(error, 'code', '') in {'CATALOG_BODY_TOO_LARGE', 'CATALOG_DECODED_TOO_LARGE'}:
                byte_limited += 1
                remaining = 0
            else:
                failed += 1
            continue
        text = _decode_playlist(fetched.data)
        remaining -= max(len(fetched.data), len(text.encode('utf-8')), getattr(fetched, 'body_bytes', 0))
        if remaining < 0:
            byte_limited += 1
        elif not _HLS_TAG.search(text):
            if _web_url(fetched.url) and _linked_list(text, fetched.url):
                linked[index] = {'text': text, 'base_url': fetched.url}
            else:
                failed += 1
    return linked, {'linked_playlists': len(linked), 'linked_failed': failed, 'linked_byte_limited': byte_limited}


def _apply_item_ids(items: list[dict], item_ids: dict | None) -> None:
    if not item_ids:
        return
    used = {item['id'] for item in items if item['id'] not in item_ids}
    for item in items:
        mapped = item_ids.get(item['id'])
        if mapped and mapped not in used:
            item['id'] = mapped
            used.add(mapped)
        else:
            used.add(item['id'])


def _item_changed(old_item: dict, new_item: dict) -> bool:
    old_extra = old_item.get('_extra') or {}
    new_extra = new_item.get('_extra') or {}
    return (
        old_item.get('stream_url') != new_item.get('stream_url')
        or old_item.get('title') != new_item.get('title')
        or old_item.get('description') != new_item.get('description')
        or old_item.get('type') != new_item.get('type')
        or old_item.get('stream_kind') != new_item.get('stream_kind')
        or old_item.get('country') != new_item.get('country')
        or old_item.get('language') != new_item.get('language')
        or old_item.get('capture_headers') != new_item.get('capture_headers')
        or old_extra.get('artworkUrl') != new_extra.get('artworkUrl')
        or old_extra.get('backupStreamUrls') != new_extra.get('backupStreamUrls')
    )


def _match_refreshed_items(old_items: list[dict], new_items: list[dict]) -> tuple[dict[str, str], dict[str, int]]:
    """Match refreshed playlist items against previous items so rotating stream
    URLs (such as short-lived ?jwt=... tokens) keep their stable item IDs."""
    matches: dict[int, int] = {}
    matched_old: set[int] = set()

    def pair(key_fn, *, allow_fifo: bool = False) -> None:
        old_buckets: dict[tuple, list[int]] = {}
        new_buckets: dict[tuple, list[int]] = {}
        for old_idx, item in enumerate(old_items):
            if old_idx in matched_old:
                continue
            key = key_fn(item)
            if key is not None:
                old_buckets.setdefault(key, []).append(old_idx)
        for new_idx, item in enumerate(new_items):
            if new_idx in matches:
                continue
            key = key_fn(item)
            if key is not None:
                new_buckets.setdefault(key, []).append(new_idx)
        for key, new_list in new_buckets.items():
            old_list = old_buckets.get(key)
            if not old_list:
                continue
            if len(old_list) == 1 and len(new_list) == 1:
                matches[new_list[0]] = old_list[0]
                matched_old.add(old_list[0])
            elif allow_fifo:
                for new_idx, old_idx in zip(new_list, old_list):
                    matches[new_idx] = old_idx
                    matched_old.add(old_idx)

    def _title_key(item: dict) -> str:
        return (item.get('title') or '').strip().casefold()

    def _group_key(item: dict) -> str:
        return (item.get('description') or '').strip().casefold()

    def _tvg_id_key(item: dict) -> str:
        return ((item.get('_extra') or {}).get('tvgId') or '').strip().casefold()

    # 1. Exact stream URL (with title first, then URL alone).
    pair(lambda item: (item['type'], normalized_stream_key(item['stream_url']), _title_key(item)), allow_fifo=True)
    pair(lambda item: (item['type'], normalized_stream_key(item['stream_url'])))
    # 2. Path-only URL ignoring volatile query params like ?jwt=...
    pair(lambda item: (item['type'], _stream_path_key(item['stream_url']), _title_key(item)), allow_fifo=True)
    pair(lambda item: (item['type'], _stream_path_key(item['stream_url'])))
    # 3. tvg-id attribute when present.
    pair(lambda item: (item['type'], _tvg_id_key(item), _title_key(item)) if _tvg_id_key(item) else None)
    pair(lambda item: (item['type'], _tvg_id_key(item)) if _tvg_id_key(item) else None)
    # 4. Normalized (group-title, title).
    pair(lambda item: (item['type'], _group_key(item), _title_key(item)) if _group_key(item) and _title_key(item) else None)
    # 5. Normalized title alone (skip generic placeholder names like "Channel 1").
    pair(lambda item: (item['type'], _title_key(item))
         if _title_key(item) and not _GENERIC_CHANNEL_TITLE_RE.fullmatch(_title_key(item)) else None)

    used_ids = {new_items[i]['id'] for i in range(len(new_items)) if i not in matches}
    item_ids: dict[str, str] = {}
    updated = 0
    for new_idx, old_idx in sorted(matches.items()):
        new_item = new_items[new_idx]
        old_item = old_items[old_idx]
        raw_id = new_item['id']
        stable_id = old_item['id']
        if (stable_id != raw_id and stable_id not in used_ids
                and _ITEM_ID_RE.fullmatch(stable_id) and _ITEM_ID_RE.fullmatch(raw_id)):
            item_ids[raw_id] = stable_id
            used_ids.add(stable_id)
        else:
            used_ids.add(raw_id)
        if _item_changed(old_item, new_item):
            updated += 1
    stats = {
        'total': len(new_items),
        'added': len(new_items) - len(matches),
        'updated': updated,
        'removed': len(old_items) - len(matches),
    }
    return item_ids, stats


def parse_saved_playlist(entry: dict, *, include_raw_metadata=False) -> dict:
    parsed = parse_playlist(entry.get('text'), entry.get('default_type'), entry.get('base_url', ''),
                            linked=entry.get('linked'), max_channels=MAX_IMPORT_CHANNELS if 'linked' in entry else None,
                            include_raw_metadata=include_raw_metadata)
    _apply_item_ids(parsed['items'], entry.get('item_ids'))
    return parsed


def _retained_picture_channels(pictured, retained):
    by_id = {item['id']: item for item in retained}
    by_stream = {}
    for item in retained:
        key = (item['type'], normalized_stream_key(item['stream_url']))
        # Several named channels can share a stream. Only remap an unambiguous match.
        by_stream[key] = None if key in by_stream else item
    for item in pictured:
        key = (item['type'], normalized_stream_key(item['stream_url']))
        match = by_id.get(item['id']) or by_stream.get(key)
        if match:
            yield item['id'], match


class PlaylistStore:
    def __init__(self, path: Path, *, fetcher=None):
        self.path = path
        self._lock = threading.RLock()
        self._fetcher = fetcher
        self._import_slots = threading.BoundedSemaphore(2)

    def _read(self) -> list[dict]:
        if not self.path.exists():
            return []
        try:
            if self.path.stat().st_size > MAX_STORE_BYTES:
                raise ValueError('Playlist store is too large.')
            return self._entries(self.path.read_text(encoding='utf-8'))
        except (ValueError, UnicodeError) as error:
            raise ValueError('Saved playlists could not be read. Restore playlists.json from a backup; the existing file has not been changed.') from error

    @staticmethod
    def _entries(text: str) -> list[dict]:
        """Validate the store's JSON text and return its playlists (ValueError if invalid)."""
        data = json.loads(text)
        if not isinstance(data, dict) or data.get('version') != 1 or not isinstance(data.get('playlists'), list):
            raise ValueError('Invalid playlist store.')
        optional_keys = {'base_url', 'linked', 'source_url', 'refresh_mode', 'refreshed_at', 'last_refresh_error', 'item_ids'}
        for entry in data['playlists']:
            required = {'id', 'name', 'text', 'default_type'}
            if (not isinstance(entry, dict) or not required.issubset(entry)
                    or set(entry) - required - optional_keys):
                raise ValueError('Invalid saved playlist.')
            if any(not isinstance(value, str) for key, value in entry.items() if key not in {'linked', 'item_ids'}):
                raise ValueError('Invalid saved playlist values.')
            if 'source_url' in entry and (not entry['source_url'] or not _web_url(entry['source_url'])):
                raise ValueError('Invalid playlist source URL.')
            if 'refresh_mode' in entry and entry['refresh_mode'] not in REFRESH_MODES:
                raise ValueError('Invalid playlist refresh mode.')
            if 'refreshed_at' in entry and (len(entry['refreshed_at']) > 64
                                            or (entry['refreshed_at'] and not _ISO_UTC_RE.fullmatch(entry['refreshed_at']))):
                raise ValueError('Invalid playlist refresh timestamp.')
            if 'last_refresh_error' in entry and len(entry['last_refresh_error']) > MAX_REFRESH_ERROR_LEN:
                raise ValueError('Invalid playlist refresh error.')
            if 'item_ids' in entry:
                mapping = entry['item_ids']
                if (not isinstance(mapping, dict) or len(mapping) > MAX_IMPORT_CHANNELS
                        or any(not isinstance(k, str) or not isinstance(v, str)
                               or not _ITEM_ID_RE.fullmatch(k) or not _ITEM_ID_RE.fullmatch(v)
                               for k, v in mapping.items())):
                    raise ValueError('Invalid saved playlist item IDs.')
            if 'linked' in entry:
                linked = entry['linked']
                if not isinstance(linked, dict) or len(linked) > MAX_LINKED_PLAYLISTS:
                    raise ValueError('Invalid linked playlists.')
                size = len(entry['text'].encode('utf-8'))
                for index, child in linked.items():
                    if (not re.fullmatch(r'[0-9]{1,7}', index)
                            or not isinstance(child, dict) or set(child) != {'text', 'base_url'}
                            or not isinstance(child['text'], str) or not isinstance(child['base_url'], str)
                            or not _web_url(child['base_url'])
                            or _HLS_TAG.search(child['text'])):
                        raise ValueError('Invalid linked playlist.')
                    size += len(child['text'].encode('utf-8'))
                if size > MAX_PLAYLIST_BYTES:
                    raise ValueError('Saved linked playlists exceed the import limit.')
            parse_saved_playlist(entry)
        return data['playlists']

    @staticmethod
    def _dynamic_metadata(entry: dict) -> dict:
        source_url = entry.get('source_url') or entry.get('base_url') or ''
        if not source_url:
            return {}
        meta = {
            'source_url': source_url,
            'refresh_mode': entry.get('refresh_mode', DEFAULT_ONLINE_REFRESH_MODE),
            'refreshed_at': entry.get('refreshed_at', ''),
        }
        if entry.get('last_refresh_error'):
            meta['last_refresh_error'] = entry['last_refresh_error']
        return meta

    @staticmethod
    def _public(entry: dict) -> dict:
        return {'id': entry['id'], 'name': entry['name'], **PlaylistStore._dynamic_metadata(entry),
                **parse_saved_playlist(entry)}

    def list(self) -> list[dict]:
        with self._lock:
            return [self._public(entry) for entry in self._read()]

    def _save(self, entries: list[dict]) -> None:
        data = {'version': 1, 'playlists': entries}
        if len(json.dumps(data).encode('utf-8')) > MAX_STORE_BYTES:
            raise ValueError('Saved playlists exceed 64 MiB. Remove an unused playlist before importing another.')
        _atomic_write_json(self.path, data)

    def _acquire_import_slot(self) -> None:
        if not self._import_slots.acquire(blocking=False):
            raise ValueError('Another playlist import is running. Please wait and try again.')

    def _playlist_fetcher(self):
        return self._fetcher or BoundedFetcher(SafeConnector(
            connect_timeout=8, header_timeout=8, idle_timeout=8,
        ))

    def _parse_import(self, text: str, default_type: str, base_url: str = '', *, fetcher=None, source_size=0):
        # Validate the outer file before making requests for any of its entries.
        parsed = parse_playlist(text, default_type, base_url, count_defaulted=True, max_channels=MAX_IMPORT_CHANNELS)
        candidates = _linked_candidates(text, base_url)
        remaining = MAX_PLAYLIST_BYTES - max(source_size, len(text.encode('utf-8')))
        linked, counts = {}, {'linked_playlists': 0, 'linked_failed': 0, 'linked_byte_limited': 0}
        if candidates:
            if fetcher is not None:
                linked, counts = _expand_linked(fetcher, candidates, remaining)
            else:
                self._acquire_import_slot()
                try:
                    linked, counts = _expand_linked(self._playlist_fetcher(), candidates, remaining)
                finally:
                    self._import_slots.release()
        if linked:
            parsed = parse_playlist(text, default_type, base_url, count_defaulted=True,
                                    linked=linked, max_channels=MAX_IMPORT_CHANNELS)
        return {**parsed, **counts}, linked

    def import_file(self, payload: dict) -> dict:
        if set(payload) - {'filename'} != {'name', 'text', 'default_type'} or not isinstance(payload['name'], str):
            raise ValueError('Import requires a playlist name, text, and default channel type.')
        filename = payload.get('filename', payload['name'])
        if not isinstance(filename, str) or not (filename := _label(filename, 160)):
            raise ValueError('Playlist filename is required.')
        legacy_filename = 'filename' not in payload and filename.lower().endswith(
            ('.m3u', '.m3u8', '.pls', '.xspf', '.csv', '.json')
        )
        name = filename if legacy_filename else _display_name(payload['name'])
        # JSON and CSV lists are stored as M3U too (worldmedia_playlist_tables.py).
        from worldmedia_playlist_tables import read_table_playlist
        table = read_table_playlist(payload['text'], filename)
        text = table.text if table else as_m3u(payload['text'])
        source_size = len(payload['text'].encode('utf-8')) if isinstance(payload['text'], str) else 0
        parsed, linked = self._parse_import(text, payload['default_type'], source_size=source_size)
        if table:
            parsed['skipped'] += table.dropped
        identity = hashlib.sha256(filename.lower().encode('utf-8')).hexdigest()
        # "Auto" is saved as the type it chose, so the store keeps 'tv'/'radio'.
        entry = {'id': identity, 'name': name, 'text': text,
                 'default_type': parsed.get('default_type', payload['default_type'])}
        if linked or parsed['truncated']:
            entry['linked'] = linked
        return self._store(entry, parsed, suggested=legacy_filename)

    def _store(self, entry: dict, parsed: dict, *, suggested=False) -> dict:
        with self._lock:
            entries = self._read()
            entry['name'] = _available_name(entries, entry['id'], entry['name'], suggested=suggested)
            replaced = any(old['id'] == entry['id'] for old in entries)
            entries = [old for old in entries if old['id'] != entry['id']]
            entries.append(entry)
            self._save(entries)
        return {'playlist': {'id': entry['id'], 'name': entry['name'], **self._dynamic_metadata(entry), **parsed},
                'replaced': replaced}

    def _fetch_and_parse_remote(self, url: str, default_type: str) -> tuple[str, str, dict, dict, str]:
        self._acquire_import_slot()
        try:
            fetcher = self._playlist_fetcher()
            fetched = _fetch_playlist(fetcher, url, MAX_PLAYLIST_BYTES)
            text = _decode_playlist(fetched.data)
            not_a_list = ('That URL did not return an M3U, PLS, XSPF, JSON or CSV channel list. For a stream, choose '
                          'Single channel; website pages and login pages cannot be imported.')
            from worldmedia_playlist_tables import read_table_playlist
            inferred_title = ''
            table = read_table_playlist(text, base_url=fetched.url)
            if table:
                inferred_title = table.title or ''
                text = table.text
            elif is_xml(text):
                try:
                    title, text = read_xspf(text)
                except _NotXspf:
                    raise ValueError(not_a_list) from None
                inferred_title = title or ''
            else:
                text = as_m3u(text)
            if not text.lstrip().upper().startswith('#EXTM3U'):
                raise ValueError(not_a_list)
            base_url = fetched.url  # Relative entries follow the final redirect location.
            parsed, linked = self._parse_import(text, default_type, base_url, fetcher=fetcher,
                                                source_size=max(len(fetched.data), getattr(fetched, 'body_bytes', 0)))
            if table:
                parsed['skipped'] += table.dropped
            return text, base_url, parsed, linked, inferred_title
        finally:
            self._import_slots.release()

    def import_link(self, payload: dict) -> dict:
        required = {'url', 'name', 'default_type', 'kind'}
        allowed = required | {'refresh_mode'}
        if (not required.issubset(payload) or set(payload) - allowed
                or not all(isinstance(value, str) for value in payload.values())):
            raise ValueError('Add link requires a URL, optional name, TV/Radio choice, and link type.')
        kind = payload['kind']
        default_type = payload['default_type']
        if kind not in {'stream', 'playlist'} or default_type not in {'auto', 'tv', 'radio'}:
            raise ValueError('Choose Single channel or Online playlist, and Auto, TV or Radio.')
        requested_refresh_mode = payload.get('refresh_mode', '')
        if requested_refresh_mode and requested_refresh_mode not in REFRESH_MODES:
            raise ValueError('Refresh schedule must be On launch, Every 6 hours, Daily, or Manual.')
        raw_url = payload['url'].strip()
        url = normalize_online_playlist_url(raw_url) if kind == 'playlist' else _web_url(raw_url)
        if not url:
            raise ValueError('Paste a public HTTP or HTTPS stream/playlist URL, without embedded login credentials.')
        if kind == 'stream':
            url = urlunsplit(urlsplit(url)._replace(fragment=''))
        custom_name = _display_name(payload['name']) if payload['name'] else ''
        name = custom_name or _label(urlsplit(url).hostname or 'My channel', 160)
        base_url = ''
        linked = {}
        if kind == 'stream':
            # Do not download a live stream just to save its address. A real
            # connection is validated by the media relay when the user plays it.
            if urlsplit(url).path.lower().endswith(('.m3u', '.pls', '.xspf', '.json', '.csv')):
                raise ValueError('This looks like a channel list. Choose Online playlist instead.')
            if default_type == 'auto':
                # Auto: an audio file ending says radio, anything else is TV.
                text = f'#EXTM3U\n#EXTINF:-1,{name}\n{url}\n'
            else:
                radio = 'true' if default_type == 'radio' else 'false'
                text = f'#EXTM3U\n#EXTINF:-1 radio="{radio}",{name}\n{url}\n'
            parsed = parse_playlist(text, default_type, count_defaulted=True)
        else:
            text, base_url, parsed, linked, inferred_title = self._fetch_and_parse_remote(url, default_type)
            if not custom_name and inferred_title:
                name = inferred_title
        identity = hashlib.sha256(('link\n' + url).encode('utf-8')).hexdigest()
        entry = {'id': identity, 'name': name, 'text': text, 'default_type': parsed.get('default_type', default_type)}
        if base_url:
            entry['base_url'] = base_url
        if linked or parsed.get('truncated'):
            entry['linked'] = linked
        if kind == 'playlist':
            entry['source_url'] = url
            entry['refreshed_at'] = _utc_now_iso()
            with self._lock:
                entries = self._read()
                existing = next((old for old in entries if old['id'] == identity), None)
                entry['refresh_mode'] = (
                    requested_refresh_mode
                    or (existing.get('refresh_mode') if existing else '')
                    or DEFAULT_ONLINE_REFRESH_MODE
                )
                if existing:
                    old_items = parse_saved_playlist(existing)['items']
                    item_ids, _ = _match_refreshed_items(old_items, parsed['items'])
                    if item_ids:
                        entry['item_ids'] = item_ids
                        _apply_item_ids(parsed['items'], item_ids)
                entry['name'] = _available_name(entries, entry['id'], entry['name'], suggested=not custom_name)
                replaced = existing is not None
                entries = [old for old in entries if old['id'] != entry['id']]
                entries.append(entry)
                self._save(entries)
            return {'playlist': {'id': entry['id'], 'name': entry['name'], **self._dynamic_metadata(entry), **parsed},
                    'replaced': replaced, 'kind': kind}
        return {**self._store(entry, parsed, suggested=not custom_name), 'kind': kind}

    def _record_refresh_error(self, playlist_id: str, error_text: str) -> None:
        short = _label(error_text, MAX_REFRESH_ERROR_LEN) or 'Could not refresh online playlist.'
        try:
            with self._lock:
                entries = self._read()
                for index, entry in enumerate(entries):
                    if entry['id'] == playlist_id:
                        entries[index] = {**entry, 'last_refresh_error': short}
                        self._save(entries)
                        return
        except (OSError, ValueError):
            pass

    def refresh_playlist(self, playlist_id: str) -> dict:
        if not isinstance(playlist_id, str) or not re.fullmatch(r'[a-f0-9]{64}', playlist_id):
            raise ValueError('Playlist ID is invalid.')
        with self._lock:
            entries = self._read()
            current = next((entry for entry in entries if entry['id'] == playlist_id), None)
            if current is None:
                raise ApiError(404, 'PLAYLIST_NOT_FOUND', 'Playlist no longer exists.')
            raw_source = current.get('source_url') or current.get('base_url') or ''
            if not raw_source:
                raise ValueError('Only online playlists can be refreshed.')
            fetch_url = normalize_online_playlist_url(raw_source)
            if not fetch_url:
                raise ValueError('Playlist source URL is invalid.')
            default_type = current['default_type']
        try:
            text, base_url, parsed, linked, _ = self._fetch_and_parse_remote(fetch_url, default_type)
        except Exception as error:
            self._record_refresh_error(playlist_id, str(error))
            raise
        with self._lock:
            entries = self._read()
            index = next((i for i, entry in enumerate(entries) if entry['id'] == playlist_id), -1)
            if index < 0:
                raise ApiError(404, 'PLAYLIST_NOT_FOUND', 'Playlist no longer exists.')
            latest = entries[index]
            old_items = parse_saved_playlist(latest)['items']
            item_ids, stats = _match_refreshed_items(old_items, parsed['items'])
            updated_entry = {
                'id': latest['id'],
                'name': latest['name'],
                'text': text,
                'default_type': latest['default_type'],
                'base_url': base_url,
                'source_url': fetch_url,
                'refresh_mode': latest.get('refresh_mode', DEFAULT_ONLINE_REFRESH_MODE),
                'refreshed_at': _utc_now_iso(),
            }
            if linked or parsed.get('truncated'):
                updated_entry['linked'] = linked
            if item_ids:
                updated_entry['item_ids'] = item_ids
            entries[index] = updated_entry
            self._save(entries)
            public = self._public(updated_entry)
        return {'playlist': public, 'stats': stats}

    def update_refresh_settings(self, payload: dict) -> dict:
        if (not isinstance(payload, dict) or 'id' not in payload
                or set(payload) - {'id', 'refresh_mode', 'source_url'}
                or not (set(payload) & {'refresh_mode', 'source_url'})
                or not all(isinstance(v, str) for v in payload.values())):
            raise ValueError('Update requires a playlist ID and a refresh schedule or source URL.')
        playlist_id = payload['id']
        if not re.fullmatch(r'[a-f0-9]{64}', playlist_id):
            raise ValueError('Playlist ID is invalid.')
        new_mode = payload.get('refresh_mode')
        if new_mode is not None and new_mode not in REFRESH_MODES:
            raise ValueError('Refresh schedule must be On launch, Every 6 hours, Daily, or Manual.')
        new_source = None
        if 'source_url' in payload:
            new_source = normalize_online_playlist_url(payload['source_url'])
            if not new_source:
                raise ValueError('Paste a public HTTP or HTTPS playlist URL, without embedded login credentials.')
        with self._lock:
            entries = self._read()
            for index, entry in enumerate(entries):
                if entry['id'] == playlist_id:
                    existing_source = entry.get('source_url') or entry.get('base_url') or ''
                    if not existing_source and new_source is None:
                        raise ValueError('Only online playlists support auto-refresh settings.')
                    updated = {**entry}
                    if new_source is not None:
                        updated['source_url'] = new_source
                        updated.pop('last_refresh_error', None)
                    elif existing_source and 'source_url' not in updated:
                        updated['source_url'] = existing_source
                    if new_mode is not None:
                        updated['refresh_mode'] = new_mode
                    result = self._public(updated)
                    entries[index] = updated
                    self._save(entries)
                    return result
            raise ApiError(404, 'PLAYLIST_NOT_FOUND', 'Playlist no longer exists.')

    def merge_pack(self, candidates: list[dict], picture_ids: set[str], *,
                   before_commit=None) -> tuple[list[dict], dict[str, str], dict]:
        """Commit all new playlists together under the ordinary import/rename lock."""
        def stream_set(items):
            return frozenset(normalized_stream_key(item['stream_url']) for item in items)

        with self._lock:
            entries = self._read()
            by_id = {entry['id']: entry for entry in entries}
            by_streams = {stream_set(parse_saved_playlist(e)['items']): e for e in entries}
            added = []
            names = {}
            destinations = {}
            for entry in candidates:
                public = self._public(entry)
                pictured = [item for item in public['items'] if item['id'] in picture_ids]
                streams = stream_set(public['items'])
                existing = by_id.get(entry['id']) or by_streams.get(streams)
                original = entry['name']
                if existing:
                    names[original] = existing['name']
                    if pictured:
                        retained = parse_saved_playlist(existing)['items']
                        for station_id, match in _retained_picture_channels(pictured, retained):
                            destinations.setdefault(station_id, match)
                    continue
                name = _available_name(entries, entry['id'], original, suggested=True)
                saved = {**entry, 'name': name}
                entries.append(saved)
                by_id[entry['id']] = by_streams[streams] = saved
                names[original] = name
                added.append({**public, 'name': name})
                destinations.update((item['id'], item) for item in pictured)
            if before_commit is not None:
                before_commit(destinations)
            if added:
                self._save(entries)
            return added, names, destinations

    def backup_snapshot(self, read_file) -> tuple[bytes | None, list[dict] | None]:
        """For a backup: the saved file's bytes and the playlists parsed from those same
        bytes, read once under the store lock so an import or removal cannot change it.

        ``read_file(path)`` returns the bytes, or None when there is no file. The
        playlists are None when the file cannot be read. Nothing is ever written."""
        with self._lock:
            raw = read_file(self.path)
            if raw is None:
                return None, []
            try:
                if len(raw) > MAX_STORE_BYTES:
                    raise ValueError('Playlist store is too large.')
                return raw, self._entries(raw.decode('utf-8'))
            except (ValueError, UnicodeError, RecursionError):
                return raw, None

    def rename(self, playlist_id: str, new_name: str) -> dict:
        if not isinstance(playlist_id, str) or not re.fullmatch(r'[a-f0-9]{64}', playlist_id):
            raise ValueError('Playlist ID is invalid.')
        name = _display_name(new_name)
        with self._lock:
            entries = self._read()
            for index, entry in enumerate(entries):
                if entry['id'] == playlist_id:
                    _available_name(entries, playlist_id, name)
                    updated = {**entry, 'name': name}
                    result = self._public(updated)
                    entries[index] = updated
                    self._save(entries)
                    return result
            raise ApiError(404, 'PLAYLIST_NOT_FOUND', 'Playlist no longer exists.')

    def remove(self, identity: str) -> None:
        if not isinstance(identity, str) or not re.fullmatch(r'[a-f0-9]{64}', identity):
            raise ValueError('Playlist ID is invalid.')
        with self._lock:
            entries = self._read()
            self._save([entry for entry in entries if entry['id'] != identity])
