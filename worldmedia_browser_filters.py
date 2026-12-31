"""Opt-in Browser Shield lists. Build indexes off the WebView thread and publish whole snapshots."""
from __future__ import annotations

import http.client
import json
import os
import re
import secrets
import stat
import threading
from contextlib import closing, suppress
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from worldmedia_browser_store import (
    BLOCKED_AD_DOMAINS, MAX_URL_LEN, _is_private_or_local_host, _registrable_base, clean_text, is_blocked_ad_request,
    normalize_web_url,
)
from worldmedia_media import SafeConnector
from worldmedia_psl import normalize_host
from worldmedia_security import ApiError
from worldmedia_stream_probe import Deadline, abandonable_resolver

FILTERS_FILENAME = "browser-shield-filters.json"
LISTS_FOLDER = "browser-shield-lists"
MAX_LIST_BYTES = 5 * 1024 * 1024
MAX_CUSTOM_BYTES = 64 * 1024
MAX_METADATA_BYTES = 1024 * 1024
MAX_LISTS = 20
MAX_ACTIVE_RULES = 250_000
MAX_CSS_BYTES = 64 * 1024
MAX_GENERIC_SELECTORS = 500
FETCH_SECONDS = 20
_DNS_SLOTS = threading.BoundedSemaphore(4)
_LOWTECH_URL = "https://filter.futa.gg/filter.txt"
PRESET_FILTER_LISTS = (
    {"id": "abp-anti-cv", "title": "ABP Anti-Circumvention",
     "url": "https://easylist-downloads.adblockplus.org/v3/full/abp-filters-anti-cv.txt"},
    {"id": "futaguard-lowtech", "title": "FutaGuard LowTechFilter", "url": _LOWTECH_URL},
    {"id": "easylist", "title": "EasyList (Ads)", "url": "https://easylist.to/easylist/easylist.txt"},
    {"id": "easyprivacy", "title": "EasyPrivacy (Trackers)", "url": "https://easylist.to/easylist/easyprivacy.txt"},
)
_PAGE_TYPES = frozenset(("document", "elemhide", "generichide"))
_TYPES = _PAGE_TYPES | {"script", "image", "stylesheet", "xmlhttprequest", "subdocument", "media",
                        "font", "ping", "websocket", "other"}
_DOMAIN = re.compile(r"[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*")
_BAD_TEXT = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff]")
_BAD_SELECTOR = re.compile(
    r"[{}<;@\\\x00-\x1f\x7f-\x9f]|/\*|\*/|(?:expression|url|:has-text|:style|:matches-css|:xpath|\+js)\s*\("
    r"|javascript\s*:|:-abp-",
    re.I,
)
_COUNTS = ("network_rules", "cosmetic_rules", "ignored_rules")


class FilterFetchError(RuntimeError):
    """Network failure with a message safe to display in the dialog."""


def normalize_filter_url(value: str) -> str:
    if not isinstance(value, str) or len(value) > MAX_URL_LEN or _BAD_TEXT.search(value):
        raise ValueError("Enter a public HTTP or HTTPS filter list URL.")
    value = value.strip()
    if value.lower().rstrip("/") == "futaguard/lowtechfilter":
        return _LOWTECH_URL
    if not value.lower().startswith(("https://", "http://")) or clean_text(value, MAX_URL_LEN) != value:
        raise ValueError("Enter a public HTTP or HTTPS filter list URL.")
    parsed = urlsplit(normalize_web_url(value))
    if _is_private_or_local_host(parsed.hostname or "") or "%" in parsed.netloc:
        raise ValueError("Filter lists must use a public web address.")
    if parsed.hostname == "github.com" and parsed.port in (None, 443):
        if parsed.path.lower().rstrip("/") == "/futaguard/lowtechfilter":
            return _LOWTECH_URL
        parts = parsed.path.strip("/").split("/")
        if len(parts) >= 5 and parts[2] == "blob" and all(parts):
            return "https://raw.githubusercontent.com/" + "/".join(parts[:2] + parts[3:])
    return parsed._replace(fragment="").geturl()


def _fetch(url: str) -> bytes:
    deadline = Deadline(FETCH_SECONDS)
    # SafeConnector pins validated public DNS answers at every hop. Also
    # reject local host names even if a resolver maps one to a global IP.
    connector = SafeConnector(target_policy=lambda target: not _is_private_or_local_host(target.host))
    connector.resolver = abandonable_resolver(connector.resolver, deadline, slots=_DNS_SLOTS)
    try:
        with closing(connector.open(url, time_left=deadline.left, headers={"Accept": "text/plain, */*;q=0.1"})) as upstream:
            response = upstream.response
            if response.status != 200:
                raise FilterFetchError(f"The filter server returned HTTP {response.status}. Check the list URL.")
            if "text/html" in (response.getheader("Content-Type") or "").lower():
                raise ValueError("The URL returned HTML. Use a direct link to a plain text filter list.")
            if response.length is not None and response.length > MAX_LIST_BYTES:
                raise ValueError("Filter lists cannot exceed 5 MiB.")
            data = bytearray()
            for chunk in upstream.iter_chunks(time_left=deadline.left):
                if len(data) + len(chunk) > MAX_LIST_BYTES:
                    raise ValueError("Filter lists cannot exceed 5 MiB.")
                data.extend(chunk)
            return bytes(data)
    except ApiError as error:
        if deadline.expired():
            raise FilterFetchError("The filter list download timed out.") from error
        if error.status in (400, 403):
            raise ValueError("The filter URL or a redirect is not a public HTTP or HTTPS address.") from error
        raise FilterFetchError("Could not download this list. Check the URL and your connection.") from error
    except (OSError, http.client.HTTPException, UnicodeError) as error:
        raise FilterFetchError("Could not download this list. Check the URL and your connection.") from error


def _plain_text(value: str | bytes, *, custom=False) -> str:
    if not isinstance(value, (str, bytes)):
        raise ValueError("Filter content must be text.")
    try:
        data = value.encode("utf-8") if isinstance(value, str) else value
        if len(data) > (MAX_CUSTOM_BYTES if custom else MAX_LIST_BYTES):
            raise ValueError("Custom rules cannot exceed 64 KiB." if custom else "Filter lists cannot exceed 5 MiB.")
        text = data.decode("utf-8-sig")
    except UnicodeError:
        raise ValueError("Use a UTF-8 plain text filter list.") from None
    if _BAD_TEXT.search(text):
        raise ValueError("The list contains binary data. Use UTF-8 plain text.")
    if re.search(r"<(?:!doctype\s+html|html\b)", text, re.I):
        raise ValueError("This is HTML. Use a plain text filter list.")
    return text


def _suffixes(host: str) -> tuple[str, ...]:
    if not host or len(host) > 253:
        return ()
    return (host, *(host[i + 1:] for i, char in enumerate(host) if char == "."))


@dataclass(frozen=True, slots=True)
class _Scope:
    include: frozenset[str] = frozenset()
    exclude: frozenset[str] = frozenset()

    def matches(self, domains):
        return (not self.include or not self.include.isdisjoint(domains)) and self.exclude.isdisjoint(domains)


def _scope(raw: str, delimiter: str) -> _Scope:
    positive, negative = set(), set()
    for item in raw.lower().split(delimiter):
        domain = item.removeprefix("~")
        if len(domain) > 253 or not _DOMAIN.fullmatch(domain):
            raise ValueError
        (negative if item.startswith("~") else positive).add(domain)
    return _Scope(frozenset(positive), frozenset(negative))


def _safe_selector(selector: str) -> bool:
    if not selector or len(selector) > 300 or _BAD_SELECTOR.search(selector):
        return False
    stack = []
    quote = ""
    for ch in selector:
        if quote:
            if ch == quote:
                quote = ""
        elif ch in "'\"":
            quote = ch
        elif ch in "([":
            stack.append(")" if ch == "(" else "]")
        elif ch in ")]" and (not stack or stack.pop() != ch):
            return False
    return not stack and not quote and not selector.startswith(("+", ",", ":contains(")) and not selector.endswith(",")


# An ABP separator consumes one character or matches the end. A wildcard
# separates independent, ordered searches. No part can backtrack into an
# earlier part, and no user input is interpreted as regex syntax.
_SEPARATOR = r"(?:[^a-z0-9_.%-]|\Z)"


def _compile_parts(pattern: str) -> tuple[str | re.Pattern, ...]:
    if pattern.count("*") > 12 or pattern.count("^") > 12 or len(pattern) > 512:
        raise ValueError
    start, end = pattern.startswith("|"), pattern.endswith("|")
    literal = pattern.strip("|")
    if "|" in literal or not literal.strip("*^"):
        raise ValueError
    parts = literal.split("*")
    result = []
    for index, part in enumerate(parts):
        if not part:
            continue
        if "^" not in part and not (start and index == 0 or end and index == len(parts) - 1):
            result.append(part)
            continue
        expr = _SEPARATOR.join(re.escape(token) for token in part.split("^"))
        if start and index == 0:
            expr = r"\A" + expr
        if end and index == len(parts) - 1:
            expr += r"\Z"
        result.append(re.compile(expr))
    return tuple(result)


@dataclass(slots=True)
class _Rule:
    parts: tuple = ()
    types: frozenset[str] = frozenset()
    excluded: frozenset[str] = frozenset()
    scope: _Scope = _Scope()
    third_party: bool | None = None

    def matches(self, url, domains, kind, third):
        if kind in self.excluded or (self.types and kind not in self.types):
            return False
        if self.third_party is not None and self.third_party != third:
            return False
        if not self.scope.matches(domains):
            return False
        pos = 0
        for part in self.parts:
            if isinstance(part, str):
                offset = url.find(part, pos)
                if offset < 0:
                    return False
                pos = offset + len(part)
                continue
            found = part.search(url, pos)
            if not found:
                return False
            pos = found.end()
        return True


def _options(raw: str) -> _Rule:
    rule = _Rule()
    if not raw:
        return rule
    for option in raw.split(","):
        if option in ("third-party", "~first-party"):
            rule.third_party = True
        elif option in ("~third-party", "first-party"):
            rule.third_party = False
        elif option.startswith("domain="):
            rule.scope = _scope(option[7:], "|")
        elif option in _TYPES:
            rule.types |= {option}
        elif option.startswith("~") and option[1:] in _TYPES:
            rule.excluded |= {option[1:]}
        else:
            raise ValueError
    return rule


# Fold non-ASCII characters to '?' and translate all delimiters to spaces
# for a single native split, even on long query strings.
_TOKEN_BYTES = bytes(i if 48 <= i <= 57 or 97 <= i <= 122 else 32 for i in range(256))
# Only a delimiter, ABP separator or anchor guarantees a whole word.
# A wildcard or open end may match in the middle of a longer word.
_WHOLE_TOKEN = re.compile(r"(?<=[^a-z0-9*])[a-z0-9]{2,}(?=[^a-z0-9*])")


def _extend_index(target, source):
    for key, values in source.items():
        target.setdefault(key, []).extend(values)


class _Network:
    """Hash domain suffixes and index generic patterns by a mandatory token."""

    def __init__(self):
        self.hosts = set()
        self.by_host = {}
        self.by_token = {}
        self.fragments = set()
        self.all_pages = []

    def extend(self, other):
        self.hosts.update(other.hosts)
        _extend_index(self.by_host, other.by_host)
        _extend_index(self.by_token, other.by_token)
        self.fragments.update(other.fragments)
        self.all_pages.extend(other.all_pages)

    def add(self, pattern: str, rule: _Rule):
        if pattern in ("", "*") and not rule.types.isdisjoint(_PAGE_TYPES):
            self.all_pages.append(rule)
            return
        if pattern.startswith("||"):
            match = re.fullmatch(r"\|\|([a-z0-9_.-]+)(.*)", pattern)
            if not match or len(match[1]) > 253 or not _DOMAIN.fullmatch(match[1]):
                raise ValueError
            domain, tail = match.groups()
            if tail in ("", "^", "^*"):
                if rule == _Rule():
                    self.hosts.add(domain)
                    return
            elif tail.startswith(("/", "^", ":", "?")):
                rule.parts = _compile_parts("|" + tail)
            else:
                raise ValueError
            self.by_host.setdefault(domain, []).append(rule)
            return
        # Plain slash-delimited paths (e.g. /adbanner/) are literal.
        if pattern.startswith("/") and pattern.endswith("/") and re.search(r"[\\()[\]{}+?^$|*]", pattern):
            raise ValueError
        literal = max(re.split(r"[*^|]", pattern), key=len)
        if len(literal) < 2:
            raise ValueError
        rule.parts = _compile_parts(pattern)
        words = _WHOLE_TOKEN.findall(pattern)
        if words:
            key = max(words, key=lambda word: (word not in ("http", "https", "www", "com"), len(word)))
        else:
            # Open-ended patterns (e.g. *adslot*) can match inside a word.
            key = literal[:9]
            self.fragments.add(key)
        self.by_token.setdefault(key, []).append(rule)

    def matches(self, url, suffixes, tail, domains, kind, third, tokens):
        if not self.hosts.isdisjoint(suffixes):
            return True
        for rule in self.all_pages:
            if rule.matches(url, domains, kind, third):
                return True
        for host in suffixes:
            for rule in self.by_host.get(host, ()):
                if rule.matches(tail, domains, kind, third):
                    return True
        for token in tokens:
            for rule in self.by_token.get(token, ()):
                if rule.matches(url, domains, kind, third):
                    return True
        return False


class _ListIndex:
    def __init__(self, text: str, limit: int):
        self.title = ""
        self.counts = dict.fromkeys(_COUNTS, 0)
        self.block = _Network()
        self.allow = _Network()
        self.pages = _Network()
        self.selectors = {}
        self.exceptions = {}
        for raw in text.splitlines():
            line = raw.strip()
            if line.lower().startswith("! title:") and not self.title:
                self.title = clean_text(line[8:])
            if not line or line.startswith(("!", "[", "# ", "#\t")) or line == "#":
                continue
            try:
                key = self._add_line(line)
            except ValueError:
                self.counts["ignored_rules"] += 1
                continue
            self.counts[key] += 1
            if self.size > limit:
                raise ValueError(f"Shield supports up to {MAX_ACTIVE_RULES:,} active rules. Disable a list first.")

    @property
    def size(self):
        return self.counts["network_rules"] + self.counts["cosmetic_rules"]

    def _add_line(self, line):
        if len(line) > 2048 or any(marker in line for marker in ("#$#", "#?#", "#@$#", "#@?#", "#%#")):
            raise ValueError
        marker = "#@#" if "#@#" in line else "##"
        if marker in line:
            sites, selector = line.split(marker, 1)
            selector = selector.strip()
            if not _safe_selector(selector):
                raise ValueError
            scope = _scope(sites, ",") if sites else _Scope()
            target = self.exceptions if marker == "#@#" else self.selectors
            for domain in scope.include or ("",):
                target.setdefault(domain, []).append((selector, scope.exclude))
            return "cosmetic_rules"
        if line.startswith(("0.0.0.0", "127.0.0.1", "::1")):
            fields = line.partition("#")[0].split()
            if len(fields) != 2 or fields[0] not in ("0.0.0.0", "127.0.0.1", "::1"):
                raise ValueError
            line = "||" + fields[1].rstrip(".") + "^"
        exception = line.startswith("@@")
        pattern, _, options = line.removeprefix("@@").lower().partition("$")
        if pattern.startswith(("#", "@")) or re.search(r"[\s<>\\]", pattern):
            raise ValueError
        rule = _options(options)
        if exception and not rule.types.isdisjoint(_PAGE_TYPES):
            self.pages.add(pattern, rule)
            if rule.types - _PAGE_TYPES:
                self.allow.add(pattern, rule)
        else:
            if pattern in ("", "*"):
                raise ValueError
            (self.allow if exception else self.block).add(pattern, rule)
        return "network_rules"


def _check_path(path: Path, *, folder=False):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return
    expected = stat.S_ISDIR if folder else stat.S_ISREG
    if not expected(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise OSError("Unsafe Shield path.")


def _read(path: Path, limit: int) -> bytes:
    _check_path(path.parent, folder=True)
    _check_path(path)
    with path.open("rb") as handle:
        data = handle.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Shield file exceeds its size limit.")
    return data


def _write(path: Path, data: bytes):
    _check_path(path.parent, folder=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    _check_path(path)
    temp = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
    try:
        with temp.open("xb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
    except BaseException:
        with suppress(OSError):
            temp.unlink(missing_ok=True)
        raise


def list_filename(list_id: str) -> str:
    if not isinstance(list_id, str) or not re.fullmatch(r"[a-f0-9]{24}", list_id):
        raise ValueError("Invalid filter list ID.")
    return list_id + ".txt"


@dataclass(frozen=True, slots=True)
class _Subscription:
    id: str
    title: str
    url: str
    enabled: bool
    updated_at: str
    index: _ListIndex | None
    counts: dict | None = None

    def metadata(self):
        return {"id": self.id, "title": self.title, "url": self.url, "enabled": self.enabled,
                "updated_at": self.updated_at, **(self.index.counts if self.index else self.counts or {})}

    def public(self):
        return {**dict.fromkeys(_COUNTS, 0), **self.metadata(), "missing": self.index is None and self.counts is None}


class _TokenScan:
    """Select candidate keys once for all indexes that see the same URL."""

    def __init__(self, *networks):
        self.words = set()
        fragments = set()
        for network in networks:
            self.words.update(network.by_token)
            fragments.update(network.fragments)
        self.words.difference_update(fragments)
        self.windows = []
        # Every nine-character literal contains a five-character chunk
        # aligned on a multiple of five, regardless of where it starts.
        # Index all alignments at compile time and scan in strides at run
        # time. Shorter literals need smaller chunks or a shorter stride.
        for width, stride in ((5, 5), (4, 4), (3, 3), (2, 2), (2, 1)):
            if len(fragments) <= 16:
                break  # A handful of native substring checks is cheaper.
            keys = {key for key in fragments if len(key) >= width + stride - 1}
            if not keys:
                continue
            fragments.difference_update(keys)
            index = {}
            for key in keys:
                for offset in range(stride):
                    chunk = tuple(key[offset:offset + width])
                    index.setdefault(chunk, []).append(key)
            self.windows.append((width, stride, index))
        self.literals = fragments

    def tokens(self, url):
        found = {key for key in self.literals if key in url}
        if self.words:
            words = url.encode("ascii", "replace").translate(_TOKEN_BYTES).decode("ascii").split()
            found.update(self.words.intersection(words))
        for width, stride, index in self.windows:
            chunks = zip(*(url[offset::stride] for offset in range(width)))
            for chunk in index.keys() & chunks:
                found.update(index[chunk])
        return found


class _CompiledRuleset:
    """Merge parsed rules in custom/list order without modifying a published index."""

    def __init__(self, active):
        self.count = sum(index.size for index in active)
        if self.count > MAX_ACTIVE_RULES:
            raise ValueError(f"Shield supports up to {MAX_ACTIVE_RULES:,} active rules. Disable a list first.")
        self.totals = {key: sum(index.counts[key] for index in active) for key in _COUNTS}
        self.block = _Network()
        self.allow = _Network()
        self.pages = _Network()
        self.selectors = {}
        self.exceptions = {}
        for index in active:
            self.block.extend(index.block)
            self.allow.extend(index.allow)
            self.pages.extend(index.pages)
            _extend_index(self.selectors, index.selectors)
            _extend_index(self.exceptions, index.exceptions)
        self.requests = _TokenScan(self.block, self.allow)
        self.documents = _TokenScan(self.pages)


@dataclass(frozen=True, slots=True)
class _Snapshot:
    builtin_enabled: bool
    lists: tuple[_Subscription, ...]
    custom_rules: str
    custom: _ListIndex
    compiled: _CompiledRuleset = field(init=False)

    def __post_init__(self):
        active = (self.custom, *(item.index for item in self.lists if item.enabled and item.index))
        object.__setattr__(self, "compiled", _CompiledRuleset(active))

    @property
    def count(self):
        return self.compiled.count

    def public(self):
        return {
            "builtin_enabled": self.builtin_enabled, "lists": [item.public() for item in self.lists],
            "custom_rules": self.custom_rules, "presets": [dict(item) for item in PRESET_FILTER_LISTS],
            "totals": self.compiled.totals.copy(),
        }


def _url_parts(url):
    try:
        parsed = urlsplit(url)
        host = normalize_host(parsed.hostname or "")
        if not host or parsed.scheme not in ("http", "https", "ws", "wss"):
            return "", "", ""
        # For ||host/path the matcher sees only the part after the host.
        port = parsed.port if ":" in parsed.netloc else None
        tail = (f":{port}" if port else "") + parsed.path
        if parsed.query:
            tail += "?" + parsed.query
        if parsed.fragment:
            tail += "#" + parsed.fragment
        return parsed.scheme, host, tail[:8192].lower()
    except ValueError:
        return "", "", ""


class BrowserFilterStore:
    """Serialize writers only. WebView callbacks never wait on downloads or disk I/O."""

    def __init__(self, state_dir: Path):
        self.path = Path(state_dir) / FILTERS_FILENAME
        self.folder = self.path.parent / LISTS_FOLDER
        self._lock = threading.RLock()
        self._snapshot = self._load()

    def _load(self):
        empty = _Snapshot(True, (), "", _ListIndex("", MAX_ACTIVE_RULES))
        try:
            doc = json.loads(_read(self.path, MAX_METADATA_BYTES))
            if not isinstance(doc, dict) or not isinstance(doc.get("lists"), list):
                return empty
            custom = _plain_text(doc.get("custom_rules", ""), custom=True)
            custom_index = _ListIndex(custom, MAX_ACTIVE_RULES)
        except (OSError, ValueError, RecursionError):
            return empty
        lists = []
        remaining = MAX_ACTIVE_RULES - custom_index.size
        for entry in doc["lists"][:MAX_LISTS]:
            if not isinstance(entry, dict):
                continue
            try:
                list_id = entry.get("id")
                path = self.folder / list_filename(list_id)
                url = normalize_filter_url(entry["url"]) if entry.get("url") else ""
                if any(item.id == list_id or (url and item.url == url) for item in lists):
                    continue
                title = clean_text(entry.get("title")) or "Filter list"
                updated = clean_text(entry.get("updated_at"), 40)
                (title + updated).encode("utf-8")
            except (ValueError, RecursionError):
                continue
            enabled = entry.get("enabled") is True
            index = counts = None
            if enabled:
                try:
                    index = self._parse(_plain_text(_read(path, MAX_LIST_BYTES)), remaining)
                    remaining -= index.size
                except (OSError, ValueError):
                    pass  # Keep subscriptions after a restore. Only an explicit refresh may fetch them.
            else:
                try:
                    _check_path(self.folder, folder=True)
                    _check_path(path)
                    if path.is_file() and all(type(entry.get(k)) is int and 0 <= entry[k] <= MAX_LIST_BYTES
                                              for k in _COUNTS):
                        counts = {key: entry[key] for key in _COUNTS}
                except OSError:
                    pass
            lists.append(_Subscription(list_id, title, url, enabled, updated, index, counts))
        return _Snapshot(doc.get("builtin_enabled") is not False, tuple(lists), custom, custom_index)

    @staticmethod
    def _parse(text, limit):
        index = _ListIndex(text, limit)
        if not index.size:
            raise ValueError("No recognizable ABP or hosts rules found in this list.")
        return index

    def _commit(self, snapshot, *, cache=None):
        doc = {"builtin_enabled": snapshot.builtin_enabled, "custom_rules": snapshot.custom_rules,
               "lists": [item.metadata() for item in snapshot.lists]}
        data = json.dumps(doc, separators=(",", ":")).encode() + b"\n"
        if len(data) > MAX_METADATA_BYTES:
            raise ValueError("Shield settings exceed the storage limit.")
        _check_path(self.path.parent, folder=True)
        previous = None
        if cache:
            path, text = cache
            if path.exists():
                previous = _read(path, MAX_LIST_BYTES)
            _write(path, text.encode("utf-8"))
        try:
            _write(self.path, data)
        except OSError:
            if cache:
                if previous is None:
                    path.unlink(missing_ok=True)
                else:
                    _write(path, previous)
            raise
        self._snapshot = snapshot
        return snapshot.public()

    def state(self):
        return self._snapshot.public()

    def summary(self):
        snap = self._snapshot
        return {"filter_list_count": len(snap.lists), "active_rule_count": snap.count}

    def _find(self, list_id):
        list_filename(list_id)
        for item in self._snapshot.lists:
            if item.id == list_id:
                return item
        raise ValueError("Filter list not found.")

    def _check_add(self, url):
        snap = self._snapshot
        if len(snap.lists) >= MAX_LISTS:
            raise ValueError("Shield supports up to 20 filter lists.")
        if url and any(item.url == url for item in snap.lists):
            raise ValueError("This list has already been added.")
        if snap.count >= MAX_ACTIVE_RULES:
            raise ValueError(f"Shield supports up to {MAX_ACTIVE_RULES:,} active rules. Disable a list first.")

    @staticmethod
    def _list_title(title):
        if not isinstance(title, str) or _BAD_TEXT.search(title):
            raise ValueError("Enter a valid list title.")
        return clean_text(title)

    def _save_list(self, title, content, url="", old=None):
        snap = self._snapshot
        if not old:
            self._check_add(url)
        remaining = MAX_ACTIVE_RULES - snap.count
        if old and old.index and old.enabled:
            remaining += old.index.size
        text = _plain_text(content)
        index = self._parse(text, MAX_ACTIVE_RULES if old and not old.enabled else remaining)
        item = _Subscription(old.id if old else secrets.token_hex(12), title or index.title or urlsplit(url).hostname,
                             url, old.enabled if old else True, datetime.now(timezone.utc).isoformat(), index)
        if not item.enabled:
            item = replace(item, index=None, counts=index.counts)
        lists = tuple(item if entry is old else entry for entry in snap.lists) if old else (*snap.lists, item)
        return self._commit(replace(snap, lists=lists), cache=(self.folder / list_filename(item.id), text))

    def add_url(self, url: str, title: str = ""):
        url = normalize_filter_url(url)
        title = self._list_title(title)
        with self._lock:
            self._check_add(url)
        content = _fetch(url)
        with self._lock:
            return self._save_list(title, content, url)

    def import_text(self, title: str, content: str):
        title = self._list_title(title)
        if not title:
            raise ValueError("Enter a title for the imported list.")
        with self._lock:
            return self._save_list(title, content)

    def set_custom(self, content: str):
        with self._lock:
            snap = self._snapshot
            text = _plain_text(content, custom=True)
            index = _ListIndex(text, MAX_ACTIVE_RULES - snap.count + snap.custom.size)
            return self._commit(replace(snap, custom_rules=text, custom=index))

    def set_builtin(self, enabled: bool):
        if not isinstance(enabled, bool):
            raise ValueError("Built-in list setting must be a boolean.")
        with self._lock:
            return self._commit(replace(self._snapshot, builtin_enabled=enabled))

    def toggle(self, list_id: str, enabled: bool):
        if not isinstance(enabled, bool):
            raise ValueError("Enabled must be a boolean.")
        with self._lock:
            old = self._find(list_id)
            if old.enabled == enabled:
                return self.state()
            if enabled:
                try:
                    data = _read(self.folder / list_filename(list_id), MAX_LIST_BYTES)
                except OSError:
                    raise ValueError("This list is unavailable. Refresh or import it again.") from None
                index = self._parse(_plain_text(data), MAX_ACTIVE_RULES - self._snapshot.count)
                changed = replace(old, enabled=True, index=index, counts=None)
            else:
                changed = replace(old, enabled=False, index=None, counts=old.index.counts if old.index else None)
            lists = tuple(changed if item is old else item for item in self._snapshot.lists)
            return self._commit(replace(self._snapshot, lists=lists))

    def remove(self, list_id: str):
        with self._lock:
            old = self._find(list_id)
            path = self.folder / list_filename(list_id)
            lists = tuple(item for item in self._snapshot.lists if item is not old)
            result = self._commit(replace(self._snapshot, lists=lists))
            # The metadata is authoritative. A locked or inaccessible cache
            # must not turn a committed removal into a failed API response.
            with suppress(OSError):
                _check_path(self.folder, folder=True)
                _check_path(path)
                path.unlink(missing_ok=True)
            return result

    def refresh(self, list_id: str | None = None):
        with self._lock:
            targets = ([list_id] if list_id is not None else
                       [entry.id for entry in self._snapshot.lists if entry.url and entry.enabled])
        failures = []
        for target in targets:
            try:
                with self._lock:
                    item = self._find(target)
                    if not item.url:
                        raise ValueError("Only public URL lists can be refreshed.")
                    if list_id is None and not item.enabled:
                        continue
                content = _fetch(item.url)
                with self._lock:
                    # Use the latest enabled flag and budget. Never resurrect
                    # a removed list or overwrite a newer completed refresh.
                    current = self._find(item.id)
                    if current.updated_at == item.updated_at and current.url == item.url:
                        self._save_list(current.title, content, current.url, current)
            except (FilterFetchError, ValueError) as error:
                failures.append(error)
        if failures:
            raise failures[0]
        return self.state()

    def should_block(self, req_uri: str, page_url: str = "", resource_type: str = "other") -> bool:
        if resource_type == "document":
            return False
        snap = self._snapshot
        if not snap.count:
            return snap.builtin_enabled and is_blocked_ad_request(req_uri, page_url)
        rules = snap.compiled
        scheme, host, tail = _url_parts(req_uri)
        if not host:
            return False
        _, page, page_tail = _url_parts(page_url)
        domains = _suffixes(page)
        if page:
            page_url = page_url[:8192].lower()
            if rules.pages.matches(page_url, domains, page_tail, domains, "document", False,
                                   rules.documents.tokens(page_url)):
                return False
        third = not page or _registrable_base(host) != _registrable_base(page)
        url = req_uri[:8192].lower()
        suffixes = _suffixes(host)
        args = (url, suffixes, tail, domains, resource_type, third, rules.requests.tokens(url))
        if rules.allow.matches(*args):
            return False
        if snap.builtin_enabled and third and scheme in ("http", "https") and not BLOCKED_AD_DOMAINS.isdisjoint(suffixes):
            return True
        return rules.block.matches(*args)

    def cosmetic_css_for_host(self, host: str) -> str:
        # A full page URL also lets a path-specific $document exception apply.
        url = (host if "://" in host else "https://" + host + "/")[:8192].lower()
        _, page, tail = _url_parts(url)
        rules = self._snapshot.compiled
        if not page or not rules.count:
            return ""
        domains = _suffixes(page)
        tokens = rules.documents.tokens(url)

        def excepted(kind):
            return rules.pages.matches(url, domains, tail, domains, kind, False, tokens)

        if excepted("document") or excepted("elemhide"):
            return ""
        keys = domains if excepted("generichide") else (*domains, "")
        exceptions = {selector for key in (*domains, "")
                      for selector, excluded in rules.exceptions.get(key, ()) if excluded.isdisjoint(domains)}
        hidden = {}
        size = generic = 0
        for key in keys:
            for selector, excluded in rules.selectors.get(key, ()):
                if not key and generic >= MAX_GENERIC_SELECTORS:
                    break
                if selector in hidden or selector in exceptions or not excluded.isdisjoint(domains):
                    continue
                size += len(selector.encode()) + 2
                if size > MAX_CSS_BYTES - 32:
                    break
                hidden[selector] = None
                generic += not key
        css = ", ".join(hidden)
        return css + " { display: none !important; }" if css else ""
