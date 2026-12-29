"""Portable, additive media packs. Archive member names never become disk paths."""
import base64
import hashlib
import ipaddress
import io
import json
import os
import posixpath
import re
import stat
import subprocess
import tempfile
import time
import zipfile
import zlib
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from datetime import datetime, timezone
from pathlib import Path
from threading import Event
from urllib.parse import unquote, unquote_plus, unquote_to_bytes, urlsplit

from worldmedia_backup import (
    FAVORITE_GROUPS_KEY, FAVORITE_NAMES_KEY, FAVORITES_KEY, STATION_STREAMS_KEY,
    MAX_PROFILE_FILE_BYTES, SOURCE_NAMES, BackupError, _check_state_folder, _clean_text, _destination,
    _stream_candidates, _export_url, _favorites_from_profile, _publish, _read_state_file,
    _extra_profile_copy, _profile_copy, _station_stream_edits, favorite_names, safe_export_name,
)
from worldmedia_playlist_tables import clean_export_station, export_station_lines
from worldmedia_playlists import (
    BACKUP_STREAM_TAG, MAX_BACKUP_STREAMS, MAX_IMPORT_CHANNELS, MAX_PLAYLIST_BYTES,
    MAX_STORE_BYTES, _extinf_parts, _label, normalized_stream_key, parse_playlist, parse_saved_playlist,
)
from worldmedia_runtime import (
    PROFILE_FILES_LOCK, PROFILE_TRANSFER_COPY_FILENAME,
    PROFILE_TRANSFER_EXTRA_FILENAME, PROFILE_TRANSFER_FILENAME, copied_profile_values,
)
from worldmedia_computer_art import find_art_ffmpeg
from worldmedia_computer_stars import COMPUTER_STARS_FILENAME
from worldmedia_ffmpeg import ffmpeg_lease
from worldmedia_media import _is_global_address
from worldmedia_security import ApiError, sanitize_filename
from worldmedia_station_images import (
    MAX_FILE_BYTES, _Refused, _save_stem, filename_allowed, picture_key, picture_stem, validated_picture,
)

MAX_ZIP = 32 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
MAX_MEMBERS = 2000
MAX_MANIFEST = 8 * 1024 * 1024
MAX_ENCODED_ZIP = 4 * ((MAX_ZIP + 2) // 3)
IMPORT_BODY_LIMIT = MAX_ENCODED_ZIP + MAX_PROFILE_FILE_BYTES
TYPES = ('radio', 'tv', 'audio', 'video')
PICTURE_EXT = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif'}
_ID = re.compile(r'[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,255}\Z')
_LOCAL_HOST = re.compile(r'(?:^|\.)(?:local|localhost|localdomain|lan|internal|intranet|corp|home|arpa)$', re.I)
# Keys that name a secret, a signature, a session or the account holder. Any key
# whose compact form or any camelCase/_/-/. word is listed here is withheld.
_CREDENTIAL_KEYS = set((
    'token key apikey auth oauth sig sign signature pass password passwd pwd secret session sess sid jwt bearer '
    'cookie cred credential credentials hmac hash md5 nonce exp expires policy user username email login pin code '
    'account authorization authz access authorizationcode ticket sec otp secretkey signed sts srt srtpassphrase '
    'clientsecret accesstoken refreshtoken idtoken authtoken hdnts hdnea hdntl jsessionid phpsessid '
    'wmsauthsign wowzatokenhash sessionid sessid sessionkey accesskey authkey privatekey streamkey passkey '
    'userpass usertoken'
).split())
# Public stream, picture and ad selectors observed in portable feeds.
_PUBLIC_QUERY_KEYS = frozenset((
    'format codec type channel ch stream station quality bitrate br lang language region country profile mount '
    'app app_bundle app_domain app_name app_version artist audio audio_only auto banner bandwidth direct '
    'brand cachebuster callsign captions category cb cc channel_id channels ch_id client client_model client_time '
    'color content content_rating content_type coppa crop dai_ah dash device device_dnt device_id '
    'device_lat device_lon device_make device_model device_type device_version dist dnt dpr dvr embed_partner '
    'epg ext f feed file fit fm fps freq gdpr geo genre group guide h hd height hls i icy icy_metadata id '
    'imafw_csid imafw_description_url imafw_fw_app_bundle imafw_fw_did imafw_fw_h_referer imafw_fw_is_lat '
    'imafw_fw_us_privacy imafw_fw_vcid2 imafw_is_lat include_device_ua include_extended_events index is_lat '
    'ixlib kbps l limit list live ll locale logo lowlatency m manifest market master media mode '
    'mp mp3 mp4 m3u8 name network next ogg opus output page partner partner_name platform player playlist playlist_id poster '
    'profile_floor profile_limit program proto protocol provider q r radio rate raw rdid rect redirect '
    'redirect_uri ref rel res resolution rev samsung_app_domain samsung_app_name scale sd server_side_ads '
    'service size slug sort source src station_id stream_id studio_id sub subcat subtitle tag tags terminate '
    'theme thumb timeshift title track ts tz timezone updated url us_privacy usqp v variant vcodec ver version '
    'video w width x audio_lang acodec abr advertising_id affiliate am art aw_collection_id aw_episode_id '
    'awparams bg bmodel c cat cover dab dl flac icon image img s utm_source utm_medium utm_campaign '
    'utm_content utm_term'
).split())
_PUBLIC_VENDOR_KEYS = frozenset((
    'ads.vf ads.xumo_channel_id ads.appname ads.appversion ads.device_id ads.gdpr '
    'ads._fw_app_bundle ads._fw_content_language ads._fw_did ads._fw_content_rating '
    'aw_0_awz.listenerid aw_0_1st.playerid listenerid'
).split())
# Substrings that mark a secret even inside a single run-together word (wowzatokenhash, txSecret, sessionid).
_CREDENTIAL_PARTS = ('token', 'secret', 'passw', 'signature', 'credential', 'session')
# A path segment with one of these names is followed by the secret itself (/token/abc/...).
# Plain words such as user, session, channel or live are public directory names.
_PATH_SECRET_SEGMENTS = frozenset((
    'token key apikey auth oauth sig signature pass password passwd pwd secret jwt bearer cookie cred '
    'credential credentials accesstoken authtoken refreshtoken idtoken clientsecret hdnts hdnea hdntl '
    'wmsauthsign authorization ticket passphrase username account'
).split())
_PATH_SECRET_WORDS = frozenset(('token', 'secret', 'signature', 'password', 'passwd', 'credential', 'credentials'))
# Session-named path segments only hide a secret when an opaque value follows them.
_PATH_SESSION_SEGMENTS = frozenset(('session', 'sessionid', 'sess', 'sid'))
# Xtream Codes subscriber URLs carry a numeric stream ID after two credentials.
_XTREAM_PATH = re.compile(r'/(?:live|movie|series)/([^/;]+)/([^/;]+)/[0-9]+(?:\.[A-Za-z0-9]+)?(?=[/;]|$)', re.I)
_XTREAM_BARE_PATH = re.compile(r'^/([^/;]+)/([^/;]+)/[0-9]+(?:\.(?:ts|m3u8|mp4|mkv)(?=[/;]|$)|(?=;|/?$))', re.I)
# Public CDN paths on a standard DNS host use named folders or rendition numbers.
_PUBLIC_CDN_PATH = re.compile(
    r'^/(?:(?:hls|dash|tv|channels?|streams?|playlists?|videos?|radio|audio|vod)/[\w-]+/[0-9]{1,4}\.(?:m3u8|ts)'
    r'|[a-z]/[a-z]/(?:360|480|540|576|720|1080|1440|2160)\.mp4'
    r'|live/[\w-]+/[\w-]+/[0-9]{1,4}/(?:index|master|playlist)\.m3u8)/?$', re.I)
# Public HLS event manifests use a numeric event ID and a named rendition directory.
_PUBLIC_EVENT_PATH = re.compile(r'/hls/live/[0-9]+/[A-Za-z0-9_-]+/[0-9]+\.m3u8/?$', re.I)
_SIGNED_PATH = re.compile(r'(?:^|[/;~&])(?:hdnts|hdnea|hdntl)[=/]', re.I)


_KEY_WORD = re.compile(r'[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|[0-9]+')
# Ad and app template placeholders: {PSID}, {{DEVICE_ID}}, [UUID], $DEVICE_MAKE, ${X}, ~LSID~ (AdsWizz/Triton).
_MACRO = re.compile(r'(?:tifa:)?(?:\{\{?[A-Za-z0-9_.]{1,64}\}\}?|\[[A-Za-z0-9_]{1,64}\]|\$[A-Za-z_][A-Za-z0-9_]{0,63}'
                    r'|\$\{[A-Za-z_][A-Za-z0-9_]{0,63}\}|~[A-Za-z0-9_]{1,64}~)')
_ANY_MACRO = re.compile(r'\{\{?[A-Za-z0-9_.]{1,64}\}\}?|\[[A-Za-z0-9_.]{1,64}\]|\$\{?[A-Za-z_][A-Za-z0-9_]{0,63}\}?'
                        r'|~[A-Za-z0-9_]{1,64}~')
_SESSION_MACROS = re.compile(r'(?:\{(?:uuid|psid)\}|\[(?:uuid|psid)\]|\$(?:uuid|psid)|\$\{(?:uuid|psid)\})', re.I)
_JWT_SEGMENT = r'[A-Za-z0-9_-]'
_JWT_BODY = (rf'\.(?:{_JWT_SEGMENT}*\.{_JWT_SEGMENT}{{8,}}\.{_JWT_SEGMENT}{{3,}}\.{_JWT_SEGMENT}{{8,}}'
             rf'|{_JWT_SEGMENT}{{3,}}\.{_JWT_SEGMENT}*)')
_JWT = re.compile(r'eyJ' + _JWT_SEGMENT + r'{3,}' + _JWT_BODY)
_SECRET_PATTERN = (
    r'(?:(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35}|gh[pousr]_[A-Za-z0-9]{20,}|'
    r'(?:sk_live_|rk_live_|glpat-|xox[baprs]-)[A-Za-z0-9_-]{12,})'
)
_SECRET_VALUE = re.compile(r'(?<![A-Za-z0-9])' + _SECRET_PATTERN)
# Require room for the JOSE algorithm header when scanning arbitrary binary data.
# The final JWS segment can be empty for an unsecured JWT.
_SECRET_BYTES = re.compile(('eyJ' + _JWT_SEGMENT + r'{15,}' + _JWT_BODY + '|' + _SECRET_PATTERN).encode())
_ASSIGNMENT_START = re.compile(r'[A-Za-z0-9_.%-]+=')
_ASSIGNMENT_LEFT = r'(?<![A-Za-z0-9_.%-])'
_ASSIGNMENT_RIGHT = r'(?![A-Za-z0-9_.%+-])'
_EMBEDDED_ADDRESS = re.compile(r'[A-Za-z][A-Za-z0-9+.-]*:/|(?<![\w.-])(?:file|data|javascript|vbscript|blob):|//', re.I)
_IPV4_SYNTAX = re.compile(r'(?:0x[0-9a-f]+|[0-9]+)(?:\.(?:0x[0-9a-f]+|[0-9]+))*', re.I)
_NESTED_ADDRESS_KEYS = frozenset(('url', 'next', 'redirect', 'redirect_uri', 'src'))
_TEXT_ADDRESS = re.compile(r'(?<![\w/])(?:[A-Za-z][A-Za-z0-9+.-]*://|//)[^\s<>"]*', re.I)
_EMAIL = re.compile(r'[^\s@:/]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+')
_RETINA_SUFFIX = re.compile(r'(?<=[A-Za-z0-9_-])@[0-9]x(?=\.(?:png|jpe?g|gif|webp|svg|ico)$)', re.I)
_UUID = re.compile(
    r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', re.I)
# Keys whose words collide with credential words (code, user) but carry public selectors.
_LANGUAGE_CODE = r'[a-z]{2,3}(?:[-_][a-z]{2,4}){0,2}'
_PUBLIC_CODE_VALUES = {
    'country_code': r'[a-z]{2,3}', 'currency_code': r'[a-z]{3}',
    'lang_code': _LANGUAGE_CODE, 'language_code': _LANGUAGE_CODE,
    'region_code': r'[a-z0-9]{1,3}(?:-[a-z0-9]{1,3})?', 'area_code': r'[0-9]{1,5}',
    'zip_code': r'[0-9]{5}(?:-[0-9]{4})?', 'postal_code': r'[a-z0-9]{1,6}(?:[ -][a-z0-9]{1,4})?',
    'user_agent': r'[\w. /()+-]{1,128}', 'ua': r'[\w. /()+-]{1,128}',
    'hash': r'[0-9]{10}(?:[0-9]{3})?',
}

# Public values may include an apostrophe or an encoded ampersand in a title.
# Assignment characters, angle brackets, backslashes and controls stay blocked.
_PUBLIC_VALUE = re.compile(r"[\w.~,:/+ ()!*|$\[\]{}'&-]{1,512}")
_MAX_NESTED_URLS = 4


def _key_words(key):
    """Split a parameter key on _, -, . and camelCase: clientSecret -> client, secret."""
    return [word.lower() for part in re.split(r'[_.-]+', key) for word in _KEY_WORD.findall(part)]


def _credential_key(key):
    lowered = key.lower()
    compact = re.sub(r'[_.-]', '', lowered)
    return (compact in _CREDENTIAL_KEYS or lowered.startswith(('x-amz-', 'x-goog-', 'x-oss-'))
            or any(part in compact for part in _CREDENTIAL_PARTS)
            or any(word in _CREDENTIAL_KEYS for word in _key_words(key)))


def _credential_segment(part):
    key = part.lower()
    compact = re.sub(r'[_.-]', '', key)
    return (compact in _PATH_SECRET_SEGMENTS or key.startswith('x-amz-')
            or bool(_PATH_SECRET_WORDS.intersection(_key_words(part))))


def _opaque(value):
    """True for a value shaped like a digest, signature or random secret.

    Public channel, device, content and cache IDs (UUIDs, 24-hex channel IDs,
    32-hex MD5 cache keys, 11-character video IDs, timestamps) stay shareable.
    """
    for run in re.findall(r'[A-Za-z0-9+/_=-]+', value):
        bare = re.sub(r'[-_=]', '', run)
        if len(bare) >= 40 and re.fullmatch(r'[0-9a-fA-F]+', bare):
            return True
        if (len(bare) >= 40 and re.search(r'[a-z]', bare) and re.search(r'[A-Z]', bare)
                and re.search(r'[0-9]', bare)):
            return True
    return False


def _random_token(value):
    """Withhold long alphanumeric runs, digests and encoded tokens on unlisted keys."""
    for run in re.findall(r'[A-Za-z0-9+/_=-]{16,}', value):
        if re.search(r'[A-Za-z0-9]{16}', run) or re.fullmatch(r'[0-9a-fA-F]{16,}', re.sub(r'[-_=]', '', run)):
            return True
        # Keep slugs such as my-station-2024 and News-Radio2. A separator alone
        # does not make a mixed-case or mixed-alphanumeric token a slug.
        pieces = re.split(r'[-_/]+', run.strip('/'))
        if any(not re.fullmatch(r'(?:[A-Z]?[a-z]+|[A-Z]+)?[0-9]*', piece) for piece in pieces):
            return True
    return False


def _parameter_problem(pair, depth=0, *, query=True, host='', shoutcast=False):
    """Return '' for a shareable query or matrix pair, otherwise a short withheld reason.

    Withhold credential keys, even for short values. Unlisted query keys pass
    with short plain values (vid=12345) but not with token-shaped ones, and
    every value still goes through the checks below.
    """
    # Empty pairs and the bare '?/' some Shoutcast redirectors append carry nothing.
    if not pair or (query and re.fullmatch(r'=?/?', pair)):
        return ''
    raw_key, sep, raw_value = pair.partition('=')
    decode = unquote_plus if query else unquote
    key, value = decode(raw_key), decode(raw_value)
    if _JWT.search(key) or _SECRET_VALUE.search(key):
        return 'credential'
    if not query and not sep:
        # A bare matrix part is a Shoutcast file name: /;stream.mp3, /;*.mp3
        return 'credential' if _credential_key(key) or _opaque(key) else ''
    # Path keys may be long public picture IDs (googleusercontent .../<id>=w300).
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,64}' if query else r'[A-Za-z0-9._-]{1,256}', key):
        return 'unsafe_value'
    lower_key = key.lower()
    if query:
        if lower_key == 'sid' and (_SESSION_MACROS.fullmatch(value)
                                   or (shoutcast and re.fullmatch(r'[0-9]{1,4}', value))):
            return ''
        # An empty value (&userId=, &token=) is a placeholder and carries no secret.
        if sep and not value:
            return ''
    public_account = (query and lower_key == 'account' and host == 'takeoff.jetstre.am'
                      and re.fullmatch(r'[A-Za-z][A-Za-z0-9-]{0,31}', value))
    public_timestamp = query and lower_key == 'aw_0_1st.skey' and re.fullmatch(r'[0-9]{10}', value)
    public_selector = public_account or public_timestamp
    code_key = re.sub(r'[_.-]+', '_', re.sub(r'(?<=[a-z])(?=[A-Z])', '_', key)).lower()
    code_value = _PUBLIC_CODE_VALUES.get(code_key)
    public_code = query and code_value and re.fullmatch(code_value, value, re.I | re.ASCII)
    if _credential_key(key) and not public_selector and not public_code:
        return 'credential'
    words = '_'.join(_key_words(key))
    if query and not public_selector:
        public_key = re.sub(r'[_.-]+', '_', lower_key)
        vendor_key = re.sub(r'(?<=[a-z])(?=[A-Z])', '_', key).lower()
        unlisted = (public_key not in _PUBLIC_QUERY_KEYS and words not in _PUBLIC_QUERY_KEYS
                    and vendor_key not in _PUBLIC_VENDOR_KEYS)
        public_tracking = (lower_key == 'trk' and _UUID.fullmatch(value)
                           or lower_key == 'rnd' and re.fullmatch(r'[0-9]{1,16}', value))
        if unlisted and not public_tracking:
            # A raw '+' can be part of Base64 or a separator between words.
            token_value = unquote(raw_value.replace('+', '-'))
            if _random_token(_ANY_MACRO.sub('', token_value)):
                return 'opaque_token'
    if not value or _MACRO.fullmatch(value):
        return ''
    if _JWT.search(value) or _EMAIL.search(value) or _SECRET_VALUE.search(value):
        return 'credential'
    if re.match(r'https?://', value, re.I):
        if depth < _MAX_NESTED_URLS and '#' not in value and value == value.strip() and _share_url(value, depth + 1):
            return ''
        return 'nested_address'
    # A mount point (?mp=/stream) is public; a protocol-relative //host or ~home path is not.
    # Selectors such as urn:bbc:..., companionAds:true or tifa:... are not addresses.
    if (not _PUBLIC_VALUE.fullmatch(value) or value != value.strip() or value.startswith('~')
            or _EMBEDDED_ADDRESS.search(value) or _private_path(value)):
        return 'unsafe_value'
    if query:
        schemeless_url = '/' in value and not value.startswith('/')
        if (words in _NESTED_ADDRESS_KEYS or schemeless_url) and _private_nested_host(value):
            return 'nested_address'
        if '/' in value and (problem := _path_parameters_problem(value)):
            return problem
    # Google Images thumbnails (encrypted-tbn0.gstatic.com/images?q=tbn:ANd9Gc...) are public picture IDs.
    if query and host.endswith('.gstatic.com') and key == 'q' and re.fullmatch(r'tbn:ANd9Gc[A-Za-z0-9_-]{20,120}', value):
        return ''
    return 'opaque_token' if _opaque(_ANY_MACRO.sub('', value)) else ''


def _path_pairs(part):
    """key=value selectors inside one path segment.

    Packagers chain them: x=4, manifest(format=m3u8-cmaf),
    main-audio_spa=128000-video=1500000.m3u8 (pairs audio_spa=128000 and
    video=1500000.m3u8). Every key in the chain is checked, so 1-token=abc is
    still a credential. Base64 padding (chunklist_t64MjQwcA==.m3u8) is no pair.
    """
    if '=' not in part:
        return []
    if not _credential_key(part.split('=', 1)[0]) and re.fullmatch(
            r'[A-Za-z0-9+_-]+={1,2}(?:\.[A-Za-z0-9]{1,5})?', part):
        return []
    tokens = part.split('=')
    pairs = []
    for index in range(len(tokens) - 1):
        key = tokens[index]
        if index and not _credential_key(key):
            key = key.rsplit('-', 1)[-1]
        value = tokens[index + 1]
        if index + 1 < len(tokens) - 1 and '-' in value:
            value = value.rsplit('-', 1)[0]
        pairs.append(key + '=' + value)
    return pairs


def _private_ipv4(host):
    # Browsers also accept short, octal and hexadecimal IPv4 spellings.
    if not _IPV4_SYNTAX.fullmatch(host):
        return False
    try:
        return not _is_global_address(str(ipaddress.IPv4Address(host)))
    except ValueError:
        return True


def _private_nested_host(value):
    # A redirect-like selector can contain an address without a scheme.
    authority = value.lstrip('/').split('/', 1)[0]
    if authority.startswith('['):
        host, _, _ = authority[1:].partition(']')
        return not _is_global_address(host)
    host, _, port = authority.lower().partition(':')
    if (port and not port.isdecimal()) or ('.' not in host and '/' not in value and host != 'localhost'):
        return False
    try:
        host = host.encode('idna').decode('ascii').rstrip('.')
    except UnicodeError:
        return True
    return bool(_LOCAL_HOST.search(host)) or _private_ipv4(host)


def _private_path(path, host='', standard_host=False, *, include_tokens=False):
    if (_SECRET_VALUE.search(path) or _EMAIL.search(_RETINA_SUFFIX.sub('', path))
            or (not include_tokens and (_JWT.search(path) or _SIGNED_PATH.search(path)))):
        return True
    event_host = host.endswith('.akamaized.net') or host == 'vidaa.kableone.com'
    collapsed = re.sub(r'/+', '/', path)
    for candidate in (collapsed, posixpath.normpath(collapsed)):
        if event_host and _PUBLIC_EVENT_PATH.search(candidate):
            continue
        if standard_host and _PUBLIC_CDN_PATH.fullmatch(candidate):
            continue
        if _xtream_credentials(candidate):
            return True
    return False


# Private transfers allow stream signatures, never account passwords, nested
# addresses, arbitrary URL fragments or credentials in artwork and metadata.
_STREAM_TOKEN_KEYS = frozenset((
    'token key apikey auth sig sign signature hmac hash md5 nonce exp expires policy jwt bearer '
    'accesstoken authtoken xplextoken accesskey authkey streamkey hdnts hdnea hdntl wmsauthsign wowzatokenhash signed session sid '
    'sessionid sess ticket sec authorization'
).split())
_SIGNING_FIELDS = frozenset(('algorithm', 'credential', 'date', 'expires', 'security-token',
                             'signature', 'signedheaders'))
_ACCOUNT_WORDS = frozenset(('user', 'username', 'password', 'passwd', 'pass', 'pwd', 'secret',
                            'account', 'email', 'login', 'refresh', 'oauth', 'cookie', 'credential'))
_UNSAFE_TOKEN_TEXT = re.compile(r'[\x00-\x1f\x7f-\x9f\\\ufffd\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]')
_DOT_SEGMENT = re.compile(r'(?:^|[/=;])\.\.?(?:$|[/;?&#])')
_SCHEMELESS_ADDRESS = re.compile(r'(?:^|[=~&;])(?:[a-z0-9-]+\.)+[a-z0-9-]+(?::[0-9]+)?/', re.I)
_TOKEN_ASSIGNMENT = re.compile(r'(?:^|[~/])([a-z0-9._-]+)=', re.I)


def _stream_token_key(key):
    prefix, _, field = key.lower().partition('-')
    if prefix == 'x' and field.startswith(('amz-', 'goog-', 'oss-')):
        return field.split('-', 1)[1] in _SIGNING_FIELDS
    words = set(_key_words(key))
    compact = re.sub(r'[_.-]', '', key.lower())
    return (not words.intersection(_ACCOUNT_WORDS)
            and not any(word in compact for word in ('password', 'secret', 'refresh', 'credential', 'oauth'))
            and (compact in _STREAM_TOKEN_KEYS or bool(words.intersection(('token', 'sig', 'signature')))))


def _unsafe_token_component(value):
    # Inspect encoded separators before allowing any credential exception.
    # Limit repeated decoding and reject deeper encodings outright.
    for _ in range(4):
        if (_UNSAFE_TOKEN_TEXT.search(value) or _EMBEDDED_ADDRESS.search(value)
                or _SCHEMELESS_ADDRESS.search(value) or _DOT_SEGMENT.search(value)):
            return True
        decoded = unquote(value)
        if decoded == value:
            return False
        value = decoded
    return True


def _stream_token_pair(pair, problem):
    if problem not in ('credential', 'opaque_token'):
        return False
    key, _, value = pair.partition('=')
    key, value = unquote(key), unquote(value)
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,64}', key) or not re.fullmatch(r'[A-Za-z0-9._~+/=*-]+', value):
        return False
    authority = value.lstrip('/').split('/', 1)[0]
    if (_SECRET_VALUE.search(value)
            or any(_ACCOUNT_WORDS.intersection(_key_words(nested)) for nested in _TOKEN_ASSIGNMENT.findall(value))
            or '/' in value and (_private_nested_host(value) or '.' in authority)):
        return False
    return _stream_token_key(key)


def _query_context(parsed, path):
    host = (parsed.hostname or '').rstrip('.').lower()
    try:
        shoutcast = parsed.port is not None and re.fullmatch(r'/*(?:stream/?|;)?', path, re.I)
    except ValueError:
        shoutcast = False
    return dict(host=host, shoutcast=shoutcast)


def _parameters_problem(url, depth=0, *, include_tokens=False):
    parsed = urlsplit(url)
    path = unquote(parsed.path)
    context = _query_context(parsed, path)
    for pair in re.split(r'[&;]', parsed.query) if parsed.query else ():
        if include_tokens:
            _, _, value = pair.partition('=')
            decoded_value = unquote(value)
            if (_unsafe_token_component(pair)
                    or ('/' in decoded_value and _private_nested_host(decoded_value))):
                return 'unsafe_value'
        problem = _parameter_problem(pair, depth, **context)
        if problem and not (include_tokens and _stream_token_pair(pair, problem)):
            return problem
    return _path_parameters_problem(path, depth, include_tokens=include_tokens)


def _xtream_credentials(path):
    if re.fullmatch(r'/stream/channelid/[0-9]+/?', path, re.I):
        return None
    return _XTREAM_PATH.search(path) or _XTREAM_BARE_PATH.match(path)


def _path_parameters_problem(path, depth=0, *, include_tokens=False):
    # Leading @handle folders (/@Channel/live) and @2x picture suffixes are public.
    plain = re.sub(r'(?<=/)@[A-Za-z0-9._-]+(?=/|$)', '', path)
    plain = _RETINA_SUFFIX.sub('', plain)
    if any(marker in plain for marker in ('%', '?', '#', '@', '://')):
        return 'unsafe_path'
    if any(_private_nested_host(suffix) for suffix in re.split(r'/{2,}', path)[1:]):
        return 'nested_address'
    path = re.sub(r'/+', '/', path)
    for segment in path.split('/'):
        head, *matrix = segment.split(';')
        pairs = matrix
        for part in re.split(r'[~&,()]', head):
            pairs.extend(_path_pairs(part))
        for pair in pairs:
            problem = _parameter_problem(pair, depth, query=False)
            if problem and not (include_tokens and _stream_token_pair(pair, problem)):
                return problem
    parts = re.split(r'[/;~&]', path)
    for index, part in enumerate(parts[:-1]):
        if _credential_segment(part) and not (include_tokens and _stream_token_key(part)):
            return 'credential_path'
        following = parts[index + 1]
        if not include_tokens and re.sub(r'[_.-]', '', part.lower()) in _PATH_SESSION_SEGMENTS and (
                following and not (following.isascii() and following.isdecimal())):
            return 'credential_path'
    return ''


def _public_parameters(url, depth=0):
    return not _parameters_problem(url, depth)


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _list(value, limit, label):
    _require(isinstance(value, list) and len(value) <= limit, f'Invalid or oversized {label} list.')
    return value


def _text(value, limit, policy=None, *, secrets=()):
    if isinstance(value, str):
        # Display names occasionally contain a pasted playlist or file URL.
        def replace(match):
            url, problem = _public_address_result(match[0])
            if url:
                problem = _parameters_problem(url)
            if problem and policy is not None:
                policy.withhold(problem)
                policy.record_secrets(match[0], problem)
                return '[withheld]'
            return '[private address]' if problem else url

        value = _TEXT_ADDRESS.sub(replace, value.replace('\u061c', ''))
        value = _JWT.sub('[withheld]', value)
        value = _EMAIL.sub('[withheld]', value)
        value = _SECRET_VALUE.sub('[withheld]', value)
        if _exposes_secret(value, secrets):
            return ''
    return _clean_text(value, limit).strip()


def _withheld_title(value, addresses):
    if not isinstance(value, str) or len(value) > 300 or _UNSAFE_TOKEN_TEXT.search(value):
        return ''
    label = value.strip()
    # Skip ambiguous labels, including pasted or encoded addresses and
    # credential assignments. Compare bare labels with the omitted links too.
    if (not re.fullmatch(r"[\w .,'&()+!-]+", label) or re.search(r'\w\.[a-z]{2,}\b', label, re.I)
            or _JWT.search(label) or _SECRET_VALUE.search(label) or _random_token(label)):
        return ''
    for address in addresses:
        if not isinstance(address, str):
            continue
        decoded = unquote(address)
        parts = re.split(r'[/@?=&;#:\s]+', decoded.split('://', 1)[-1])
        secrets = {part for key, part in zip(parts, parts[1:]) if _credential_key(key)}
        for part in parts:
            if part and (part.casefold() == label.casefold()
                         or (len(part) >= 4 or part in secrets)
                         and re.search(r'(?<!\w)' + re.escape(part) + r'(?!\w)', label, re.I)):
                return ''
    return _clean_text(label, 100)


def _name(value):
    name = _text(value, 80)
    _require(name, 'Enter a pack name.')
    return name


def _types(value):
    values = _list(value, 4, 'media types')
    _require(values and all(v in TYPES for v in values), 'Choose at least one valid media type.')
    return list(dict.fromkeys(values))


def _public_address(value):
    return _public_address_result(value)[0]


def _public_address_result(value, *, include_tokens=False):
    if isinstance(value, str) and re.search(r'[\x00-\x1f\x7f-\x9f]', value):
        return '', 'unsafe_value'
    url = _export_url(value)
    if not url:
        if isinstance(value, str):
            try:
                parsed = urlsplit(value)
                if parsed.username is not None:
                    return '', 'credential'
            except ValueError:
                pass
        return '', 'not_public_address'
    parsed = urlsplit(url)
    try:
        host = parsed.hostname.encode('idna').decode('ascii').lower().rstrip('.')
    except UnicodeError:
        return '', 'not_public_address'
    if _JWT.search(parsed.netloc) or _SECRET_VALUE.search(parsed.netloc):
        return '', 'credential'
    if include_tokens and _unsafe_token_component(parsed.path):
        return '', 'unsafe_path'
    decoded = unquote(parsed.path)
    if '#' in url:
        # A plain anchor (.../stream#.mp3) is not sent to the server; drop it. Empty or
        # parameter-like fragments (#token=abc) withhold the whole address.
        fragment = url.split('#', 1)[1]
        if _JWT.search(fragment) or _SECRET_VALUE.search(fragment):
            return '', 'credential'
        if not re.fullmatch(r'[A-Za-z0-9._-]{1,64}', fragment) or _opaque(fragment) or _random_token(fragment):
            return '', _parameter_problem(fragment, query=False) or 'unsafe_value'
        url = url.split('#', 1)[0]
    standard_host = parsed.port is None and ':' not in host and not _IPV4_SYNTAX.fullmatch(host)
    if _private_path(decoded, host, standard_host, include_tokens=include_tokens):
        return '', 'credential_path'
    if re.search(r'[\x00-\x1f\x7f\\\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]', decoded):
        return '', 'unsafe_path'
    if ('%' in parsed.netloc or _LOCAL_HOST.search(host) or ('.' not in host and ':' not in host)
            or _private_ipv4(host)):
        return '', 'not_public_address'
    if ':' not in host and not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?', label)
                                   for label in host.split('.')):
        return '', 'not_public_address'
    return url, ''


def _placeholder_host(value):
    """Validate only the authority. Never return a link from this check."""
    if not isinstance(value, str):
        return False
    decoded = value
    while True:
        if re.search(r'[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]', decoded):
            return False
        next_value = unquote(decoded)
        if decoded == next_value:
            break
        decoded = next_value
    try:
        parsed = urlsplit(value.strip())
    except ValueError:
        return False
    # Reuse the full public host, port and userinfo checks even when an
    # unescaped path/query prevented parsing this as a playable stream.
    if parsed.netloc.startswith('[') and not re.fullmatch(r'\[[0-9a-fA-F:.]+\](?::[0-9]+)?', parsed.netloc):
        return False
    return bool(_public_address(f'{parsed.scheme}://{parsed.netloc}/'))


def _share_url(value, depth=0):
    url = _public_address(value)
    return url if url and _public_parameters(url, depth) else ''


class _PackFilter:
    def __init__(self, *, importing=False, include_tokens=False):
        self.importing = importing
        self.include_tokens = include_tokens
        self.withheld_names = []
        self.token_streams = 0
        self.placeholder_names = []
        self.private_values = set()
        self.report_secrets = None
        self.omitted_urls = self.omitted_streams = self.promoted_backups = self.omitted_logos = 0
        # Reason names only, never the addresses themselves.
        self.withheld_reasons = Counter()

    def withhold(self, reason):
        self.omitted_urls += 1
        self.withheld_reasons[reason] += 1

    def record_secrets(self, value, problem, local=None):
        if self.report_secrets is not None:
            _address_secrets(value, problem, self.report_secrets, include_ambiguous=True)
        if self.importing or self.include_tokens:
            return
        self.private_values.update(_address_secrets(value, problem, local))

    def address(self, value, *, logo=False, secrets=None):
        if not value:
            return ''
        if logo and not self.importing and isinstance(value, str):
            # Exporting only: tidy harmless picture-address shapes (//cdn/x.png, spaces).
            value = value.strip()
            if value.startswith('//'):
                value = 'https:' + value
            value = value.replace(' ', '%20')
        tokens = self.include_tokens and not logo
        public, problem = _public_address_result(value, include_tokens=tokens)
        if self.importing:
            _require(public, 'Invalid public pack address.')
        if public:
            problem = _parameters_problem(public, include_tokens=tokens)
        # Keep copied credentials out of checklist labels too, including
        # private transfers where the link itself is allowed in the ZIP.
        issue = _address_problem(value) if tokens and self.report_secrets is not None else problem
        self.record_secrets(value, issue, secrets)
        if not problem:
            return public
        if logo and not self.importing and problem == 'not_public_address':
            # A relative or private picture path never removes a station and hides no secret;
            # count it apart from withheld stream addresses.
            self.omitted_logos += 1
        else:
            self.withhold(problem)
        return ''

    def streams(self, main, backups, fallback=None, *, name='', secrets=None):
        candidates = (main, *backups, fallback)
        url = self.address(main, secrets=secrets)
        backups = list(dict.fromkeys(filter(None, (self.address(b, secrets=secrets) for b in backups))))
        if not url and backups:
            url = backups.pop(0)
            self.promoted_backups += 1
        if not url and fallback:
            url = self.address(fallback, secrets=secrets)
        if not url:
            self.omitted_streams += 1
            if not self.importing and len(self.withheld_names) < 10:
                label = '' if secrets and _exposes_secret(name, secrets) else _withheld_title(name, candidates)
                if label and label not in self.withheld_names:
                    self.withheld_names.append(label)
            if not self.importing and not self.include_tokens:
                for candidate in filter(None, candidates):
                    private, _ = _public_address_result(candidate, include_tokens=True)
                    if private and not _parameters_problem(private, include_tokens=True):
                        self.token_streams += 1
                        break
        return url, [b for b in backups if b != url]

    def counts(self):
        return dict(omitted_urls=self.omitted_urls, omitted_streams=self.omitted_streams,
                    promoted_backups=self.promoted_backups, omitted_logos=self.omitted_logos)


def _categories(value):
    names = []
    seen = set()
    for raw in _list(value, 50, 'categories'):
        name = _text(raw, 40)
        _require(name, 'Invalid category name.')
        if name.casefold() not in seen:
            names.append(name)
            seen.add(name.casefold())
    return names


def _valid_id(value):
    return (isinstance(value, str) and _ID.fullmatch(value) and not value.startswith('computer:')
            and value not in ('__proto__', 'constructor', 'prototype')
            and not _JWT.search(value) and not _SECRET_VALUE.search(value))


def _address_problem(address, depth=0):
    public, problem = _public_address_result(address)
    return _parameters_problem(public, depth) if public else problem


def _selector_id(value):
    # The same IDs appear in device/channel selectors and artwork filenames.
    return _UUID.fullmatch(value) or re.fullmatch(r'(?:[A-Fa-f0-9]{24}|[A-Fa-f0-9]{32})', value)


def _bare_secret(value, key):
    """Only promote bare values with independent evidence to the archive guard."""
    if _JWT.search(value) or _SECRET_VALUE.search(value) or _EMAIL.fullmatch(value) or _opaque(value):
        return True
    if len(value) < 8 or not key or value.lower() in _CREDENTIAL_KEYS:
        return False
    if key == 'xplextoken' and re.fullmatch(r'[A-Za-z0-9_-]{20}', value):
        return True
    words = set(_key_words(value))
    return bool(re.search(r'[&+=!$%*]', value) or words.intersection(('password', 'secret', 'token', 'hmac'))
                or ('key' in words and _credential_segment(key)))


def _address_secrets(address, problem, local=None, depth=0, *, include_ambiguous=False):
    """Return publication signatures, keeping ambiguous bare values local to their row."""
    secrets = set()
    if not problem or not isinstance(address, str) or '://' not in address:
        return secrets
    try:
        parsed = urlsplit(address)
    except ValueError:
        return secrets

    def remember(value, key=''):
        if not value or _ANY_MACRO.fullmatch(value) or '://' in value or _selector_id(value):
            return
        if local is not None:
            local.add(value)
        if _bare_secret(value, key):
            secrets.add(value)

    def assignment(pair, *, query, explicit=True):
        key, _, raw = pair.partition('=')
        key = (unquote_plus if query else unquote)(key).lower()
        value = unquote_plus(raw) if query else unquote(raw)
        if not value or _ANY_MACRO.fullmatch(value):
            return
        # A copied selector can be valid on another host. Timing fields and
        # boolean flags carry no authorization on their own.
        if ((query and key in ('sid', 'account') and not _parameter_problem(
                pair, depth, host='takeoff.jetstre.am', shoutcast=True))
                or (query and key == 'q' and not _parameter_problem(pair, depth, host='tbn.gstatic.com'))
                or (key in ('exp', 'expires') and value.isdecimal())
                or (key in ('auth', 'signed') and value.lower() in ('0', '1', 'true', 'false'))
                or (key == 'user' and (value.isdecimal() or value.lower() in ('guest', 'anonymous')))):
            if local is not None:
                local.update((pair, unquote(pair)))
            return
        secrets.update((pair, unquote(pair)))
        if explicit:
            role = re.sub(r'[_.-]', '', key)
            remember(value, role)
            if query and '+' in raw:
                remember(unquote(raw), role)
        elif _bare_secret(value, ''):
            remember(value)
        # Signed CDN queries can carry a second set of tilde-separated fields.
        if query and key in ('hdnts', 'hdnea', 'hdntl'):
            for field in value.split('~'):
                if '=' in field and _credential_key(field.partition('=')[0]):
                    assignment(field, query=False)

    if parsed.username is not None:
        userinfo = parsed.netloc.rsplit('@', 1)[0]
        if parsed.username and parsed.password:
            secrets.update((userinfo, unquote(userinfo)))
        remember(unquote(parsed.username))
        remember(unquote(parsed.password or ''), 'password')

    # Split URL structure before decoding values, including escaped separators.
    path = unquote(parsed.path)
    context = _query_context(parsed, path)
    for component, query in ((parsed.query, True), (parsed.fragment, False)):
        for pair in re.split(r'[&;]', component):
            _, _, raw = pair.partition('=')
            decoded = (unquote_plus if query else unquote)(raw)
            if depth < _MAX_NESTED_URLS and re.match(r'[a-z][a-z0-9+.-]*://|//', decoded, re.I):
                if decoded.startswith('//'):
                    decoded = 'https:' + decoded
                nested = _address_problem(decoded, depth + 1)
                secrets.update(_address_secrets(decoded, nested, local, depth + 1,
                                                include_ambiguous=include_ambiguous))
            reason = _parameter_problem(pair, depth, query=query, **context)
            if include_ambiguous and decoded and reason in ('credential', 'opaque_token'):
                local.add(decoded)
            if raw and reason in ('credential', 'opaque_token'):
                assignment(pair, query=query, explicit=reason == 'credential')
    for segment in re.split(r'[/;~&,()]', path):
        for pair in _path_pairs(segment):
            key, _, value = pair.partition('=')
            if value and f'={value}=' not in segment and _credential_key(key):
                assignment(pair, query=False)
    parts = re.split(r'[/;~&]', path)
    for key, value in zip(parts, parts[1:]):
        if '=' not in key and (_credential_segment(key) or (
                re.sub(r'[_.-]', '', key.lower()) in _PATH_SESSION_SEGMENTS and not value.isdecimal())):
            remember(value, key.lower())
    if problem == 'credential_path':
        if match := _xtream_credentials(posixpath.normpath(re.sub(r'/+', '/', path))):
            username, password = match.groups()
            remember(username)
            remember(password, 'password')
    decoded = unquote(address)
    if include_ambiguous and parsed.fragment and _random_token(unquote(parsed.fragment)):
        local.add(unquote(parsed.fragment))
    secrets.update(_JWT.findall(decoded))
    secrets.update(_SECRET_VALUE.findall(decoded))
    # A relative logo, LAN address or unsafe selector is not itself a credential.
    if secrets or problem in ('credential', 'credential_path', 'opaque_token'):
        secrets.update((address, decoded))
    if local is not None:
        local.update(secrets)
    return secrets


def _exposes_secret(text, secrets):
    if not secrets or not isinstance(text, str):
        return False
    decoded = unquote(text)
    for value in secrets:
        if _ASSIGNMENT_START.match(value):
            if any(value in field and re.search(_ASSIGNMENT_LEFT + re.escape(value) + _ASSIGNMENT_RIGHT, field)
                   for field in (text, decoded)):
                return True
        elif len(value) >= 8 or '=' in value or ':' in value:
            if value in text or value in decoded:
                return True
        elif re.search(r'(?<!\w)' + re.escape(value) + r'(?!\w)', decoded):
            return True
    return False


def _favorite(row, policy, *, stored_addresses=()):
    _require(isinstance(row, dict), 'Invalid favorite.')
    media_type = row.get('type')
    identity = row.get('id')
    backups = _list(row.get('backup_urls', []), MAX_BACKUP_STREAMS, 'backup URLs')
    main = row.get('stream_url')
    pending = row.get('needs_url') is True
    if policy.importing:
        _require(media_type in TYPES and _valid_id(identity) and isinstance(row.get('needs_url', False), bool),
                 'Invalid favorite identity or type.')
        if pending:
            _require(main == '' and not backups and not row.get('download_url')
                     and row.get('streamUrl', '') == '' and 'needsUrl' not in row
                     and isinstance(row.get('title'), str) and len(row['title']) <= 300 and _text(row['title'], 300)
                     and isinstance(row.get('custom_name', ''), str) and len(row.get('custom_name', '')) <= 80
                     and row.get('source') not in ('computer', 'browser') and row.get('stream_kind') != 'web'
                     and row.get('delivery', 'unknown') in ('live', 'on-demand', 'unknown')
                     and isinstance(row.get('artwork_url', ''), str)
                     and (not row.get('artwork_url') or _share_url(row['artwork_url'])),
                     'Invalid placeholder favorite.')
        else:
            _require(main, 'Invalid favorite stream.')
        _require(all(isinstance(b, str) and b for b in backups), 'Invalid public backup address.')
    else:
        pending = (pending or row.get('needsUrl') is True) and not (main or backups or row.get('download_url'))
    fallback = row.get('download_url') if not policy.importing and not _export_url(main) else None
    label = row.get('custom_name') or row.get('title')
    secrets = set()
    logo = policy.address(row.get('artwork_url'), logo=True, secrets=secrets)
    if not policy.importing and not policy.include_tokens:
        for address in stored_addresses:
            if address and address != main:
                policy.record_secrets(address, _address_problem(address), secrets)
    url, clean_backups = ('', []) if pending else policy.streams(
        main, backups, fallback, name=label, secrets=secrets)
    placeholder = False
    if not (url or pending or policy.importing):
        # A rejected backup cannot veto a public main or qualify a private main.
        placeholder = any(map(_placeholder_host, (main,) if main else (*backups, fallback)))
        if placeholder:
            for address in (main, *backups, fallback, *stored_addresses):
                if isinstance(address, str) and address:
                    secrets.update((address, unquote(address)))
                    _address_secrets(address, _address_problem(address), secrets, include_ambiguous=True)
    if media_type not in TYPES or not (url or pending or placeholder):
        return None
    source = row.get('source')
    if (source in ('computer', 'browser') or row.get('stream_kind') == 'web'
            or (isinstance(identity, str) and identity.startswith(('computer:', 'browser:')))):
        return None
    if not _valid_id(identity) or _exposes_secret(identity, secrets):
        identity = 'pack:' + hashlib.sha256((url or str(identity)).encode()).hexdigest()

    def display(field, limit):
        value = row.get(field)
        return '' if _exposes_secret(value, secrets) else _text(value, limit)

    favorite = {
        'id': identity, 'title': display('title', 300) or 'Untitled',
        'custom_name': display('custom_name', 80), 'type': media_type,
        'source': source if isinstance(source, str) and source in SOURCE_NAMES else 'playlist',
        'stream_url': url, 'artwork_url': '' if _exposes_secret(logo, secrets) else logo,
        'playlist_name': display('playlist_name', 40),
        'categories': _categories([name for name in _list(row.get('categories', []), 50, 'categories')
                                   if not _exposes_secret(name, secrets)]),
        'content_rating': row.get('content_rating') if row.get('content_rating') in ('explicit', 'not-explicit') else 'unrated',
    }
    if url:
        favorite['backup_urls'] = clean_backups
    else:
        favorite['needs_url'] = True
        if row.get('delivery') in ('live', 'on-demand', 'unknown'):
            favorite['delivery'] = row['delivery']
        if not policy.importing:
            addresses = (main, *backups, fallback, None if logo else row.get('artwork_url'))
            name = '' if _exposes_secret(label, secrets) else _withheld_title(label, addresses)
            if name and name not in policy.placeholder_names and len(policy.placeholder_names) < 10:
                policy.placeholder_names.append(name)
    return favorite


def _m3u(items, edits, policy, *, stream_policy=None):
    stream_policy = stream_policy or policy
    lines = ['#EXTM3U']
    written = []
    for item in items:
        original, candidates = _stream_candidates(item, edits)
        extra = item['_extra']
        metadata = extra['rawMetadata']
        label = metadata['name'] or item['title']
        secrets = set()
        if edits and not policy.include_tokens and not policy.importing:
            stored, stored_backups = _stream_candidates(item, {})
            for address in (stored, *stored_backups):
                if address and address != original and address not in candidates:
                    policy.record_secrets(address, _address_problem(address), secrets)
        logo = stream_policy.address(extra.get('artworkUrl') or metadata['logo'], logo=True, secrets=secrets)
        main, backups = stream_policy.streams(original, candidates, name=label, secrets=secrets)

        station = clean_export_station({
            'url': main, 'backups': backups,
            'logo': '' if _exposes_secret(logo, secrets) else logo,
            'group': _text(metadata['group'], 200, policy, secrets=secrets),
            'name': _text(label, 300, policy, secrets=secrets), 'type': item['type'],
            'kind': item['stream_kind'] if main == _export_url(original) else '',
            'delivery': item['delivery'], 'content_rating': item['content_rating'],
            'country': _text(metadata['country'], 16, policy, secrets=secrets),
            'language': _text(metadata['language'], 32, policy, secrets=secrets),
        })
        if station:
            lines.extend(export_station_lines(station))
            written.append((item, station))
    data = '\n'.join(lines) + '\n'
    _require(len(data.encode()) <= MAX_PLAYLIST_BYTES and len(written) <= MAX_IMPORT_CHANNELS,
             'A selected playlist exceeds the channel or size limit.')
    return data, written


def _portable_picture_rows(written, text, default_type):
    # Rebuilt rows are explicitly typed, so the parser gives duplicate streams
    # separate IDs. Match by the emitted row in case the parser drops entries.
    originals = {}
    for item, station in written:
        signature = (station['type'], station['url'], _label(station['name']))
        originals.setdefault(signature, []).append(item)
    parsed = {}
    for row in parse_playlist(text, default_type)['items']:
        signature = (row['type'], row['stream_url'], row['title'])
        parsed.setdefault(signature, []).append(row)
    for signature, items in originals.items():
        rows = parsed.get(signature, ())
        if len(items) == len(rows):
            yield from zip(items, rows)


def _picture_keys(item, owners, bound, hidden, displayed, extra_title=''):
    identity = item['id']
    scoped, _ = _save_stem('', identity)
    yield picture_key(scoped + '.png')
    # The browser knows its exact loose-name matches too (for example A/B
    # displayed using A_B.png). Only use keys present in the local image index.
    if key := displayed.get(identity):
        yield key
    if identity in hidden:
        return
    own = owners.get(identity, ())
    titles = (item.get('title'), item.get('custom_name'), extra_title)
    keys = [picture_key(picture_stem(title) + '.png') for title in titles if title]
    yield from (key for key in keys if key in own)
    yield from own
    yield from (key for key in keys if key not in bound and not key.startswith('wm-station-id-'))


def _displayed_keys(body):
    keys = body.get('picture_keys', {})
    _require(isinstance(keys, dict) and all(isinstance(key, str) for key in keys.values()),
             'Invalid station picture selection.')
    return keys


class _ArchiveFiles(dict):
    size = 0

    def add(self, name, data):
        if name not in self:
            _require(len(self) < MAX_MEMBERS and self.size + len(data) <= MAX_TOTAL, 'Media pack exceeds its size or file limit.')
            self[name] = data
            self.size += len(data)


def _pack_profile(paths):
    folder = paths.state_root / 'state'
    if not _check_state_folder(folder):
        return {}
    with PROFILE_FILES_LOCK:
        main, extra, copy = (_read_state_file(folder / name, MAX_PROFILE_FILE_BYTES) for name in
                             (PROFILE_TRANSFER_FILENAME, PROFILE_TRANSFER_EXTRA_FILENAME, PROFILE_TRANSFER_COPY_FILENAME))
    values = _profile_copy(main)[1] if main else {}
    extras = (_extra_profile_copy(extra) or (None, {}))[1] if extra else {}
    second = (_extra_profile_copy(copy) or (None, {}))[1] if copy else {}
    public_inputs = {**values, **extras, **copied_profile_values(values, extras, second)}
    fields = {FAVORITES_KEY, FAVORITE_GROUPS_KEY, FAVORITE_NAMES_KEY, STATION_STREAMS_KEY,
              'worldmedia.stationimageowners.v1'}
    return {key: value for key, value in public_inputs.items() if key in fields}


def _profile_groups(values):
    groups = json.loads(values.get(FAVORITE_GROUPS_KEY, '').strip() or '{}')
    if not isinstance(groups, dict) or groups.get('version') != 1:
        return [], {}
    _require(isinstance(groups.get('groups'), list) and isinstance(groups.get('assign', {}), dict),
             'Saved favorite categories could not be read.')
    names = {g['id']: g['name'] for g in groups.get('groups', []) if isinstance(g, dict)
             and isinstance(g.get('id'), str) and isinstance(g.get('name'), str)}
    assignments = {}
    for identity, ids in groups.get('assign', {}).items():
        if isinstance(ids, str):
            ids = [ids]
        if isinstance(ids, list):
            assignments[identity] = [names[i] for i in ids if isinstance(i, str) and i in names]
    return list(names.values()), assignments


def _legacy_images(values):
    doc = json.loads(values.get('worldmedia.stationimageowners.v1', '').strip() or '{}')
    if not isinstance(doc, dict) or doc.get('version') != 1:
        return {}, set()
    owners = {}
    _require(isinstance(doc.get('owners', {}), dict) and isinstance(doc.get('hidden', []), list),
             'Saved station picture assignments could not be read.')
    for key, ids in doc.get('owners', {}).items():
        if isinstance(ids, list):
            for identity in ids:
                if isinstance(identity, str):
                    owners.setdefault(identity, []).append(key)
    return owners, {key for key in doc.get('hidden', []) if isinstance(key, str)}


_SHRINK_PIPES = {'image/png': 'png_pipe', 'image/jpeg': 'jpeg_pipe', 'image/webp': 'webp_pipe'}
_MIN_SHRINK_BYTES = 64 * 1024
# (max edge, JPEG quality). The first tier tries PNG for non-JPEG artwork.
_SHRINK_TIERS = ((512, 4), (384, 8), (256, 12), (192, 18))
_SHRINK_WORKERS = 2
_SHRINK_DEADLINE = 90.0


@ffmpeg_lease()
def _shrink_pack_image(data, mime, ffmpeg_path, *, edge=512, codec='mjpeg', quality=4,
                       deadline=float('inf'), stop=None):
    """Re-encode a non-GIF station image within edge px as JPEG (mjpeg) or PNG. None unless strictly smaller."""
    pipe = _SHRINK_PIPES.get(mime)
    if not ffmpeg_path or not pipe:
        return None
    flags = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS if os.name == 'nt' else 0
    encoder = ['-c:v', 'png', '-compression_level', '9'] if codec == 'png' else ['-c:v', 'mjpeg', '-q:v', str(quality)]
    if codec == 'png' and _has_alpha(data, mime):
        encoder += ['-pix_fmt', 'rgba']
    cmd = [
        ffmpeg_path, '-nostdin', '-hide_banner', '-v', 'error', '-filter_threads', '1',
        '-protocol_whitelist', 'pipe', '-format_whitelist', pipe, '-f', pipe, '-i', 'pipe:0',
        '-frames:v', '1', '-an', '-sn', '-dn', '-map_metadata', '-1',
        '-vf', f"scale=w='min(iw,{int(edge)})':h='min(ih,{int(edge)})':force_original_aspect_ratio=decrease",
        *encoder, '-threads', '1', '-f', 'image2pipe', 'pipe:1',
    ]
    timeout = min(10.0, deadline - time.monotonic())
    if timeout <= 0 or (stop is not None and stop.is_set()):
        return None
    try:
        result = subprocess.run(cmd, shell=False, creationflags=flags, input=data,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=timeout)
        raw = result.stdout
        if result.returncode != 0 or not raw or len(raw) >= len(data):
            return None
        clean, out_mime = validated_picture(raw)
        ext = PICTURE_EXT.get(out_mime)
        return (clean, out_mime, ext) if ext else None
    except (OSError, subprocess.SubprocessError, _Refused, ValueError):
        return None


def _has_alpha(data, mime):
    """True when a PNG or WebP picture may carry transparency (logos on clear backgrounds)."""
    if mime == 'image/png':
        if len(data) > 25 and data[25] in (4, 6):
            return True
        offset = 8
        while offset + 8 <= len(data):
            length = int.from_bytes(data[offset:offset + 4], 'big')
            kind = data[offset + 4:offset + 8]
            if kind == b'tRNS':
                return True
            if kind == b'IDAT':
                break
            offset += 12 + length
    if mime == 'image/webp':
        chunk = data[12:16]
        if chunk == b'VP8L':
            return len(data) > 24 and bool(data[24] & 0x10)
        return chunk == b'VP8X' and len(data) > 20 and bool(data[20] & 0x10)
    return False


def _tier_shrink(raw, mime, tier, ffmpeg_path, deadline, stop):
    """Re-encode from the original bytes for one compaction tier.

    Every picture in a tier gets the same edge. Transparent pictures stay PNG at
    every tier so their clear background never turns black; opaque pictures use
    the tier's JPEG quality.
    """
    edge, quality = tier
    limits = {'deadline': deadline, 'stop': stop}
    if _has_alpha(raw, mime):
        return _shrink_pack_image(raw, mime, ffmpeg_path, edge=edge, codec='png', **limits)
    if tier != _SHRINK_TIERS[0] or mime == 'image/jpeg':
        return _shrink_pack_image(raw, mime, ffmpeg_path, edge=edge, codec='mjpeg', quality=quality, **limits)
    best = _shrink_pack_image(raw, mime, ffmpeg_path, edge=edge, codec='png', **limits)
    if (best is None or len(best[0]) > _MIN_SHRINK_BYTES) and not stop.is_set() and time.monotonic() < deadline:
        jpeg = _shrink_pack_image(raw, mime, ffmpeg_path, edge=edge, codec='mjpeg', quality=quality, **limits)
        if jpeg is not None and (best is None or len(jpeg[0]) < len(best[0])):
            best = jpeg
    return best


@ffmpeg_lease()
def _compact_images(entries, paths, fits):
    """Step every oversized picture down together, one tier at a time, until the pack fits.

    Each tier processes all eligible originals, largest first. Only a completed
    tier is published to the pack. Small icons stay byte-for-byte untouched.
    """
    eligible = [e for e in entries if e['raw_mime'] in _SHRINK_PIPES and len(e['raw']) > _MIN_SHRINK_BYTES]
    if not eligible:
        return
    eligible.sort(key=lambda entry: len(entry['raw']), reverse=True)
    deadline = time.monotonic() + _SHRINK_DEADLINE
    ffmpeg_path = find_art_ffmpeg(paths)
    if not ffmpeg_path:
        return
    stop = Event()
    pool = ThreadPoolExecutor(_SHRINK_WORKERS, thread_name_prefix='pack-image')
    try:
        for tier in _SHRINK_TIERS:
            if fits():
                return
            pending = iter(eligible)
            running = {}
            updates = []
            while time.monotonic() < deadline:
                while len(running) < _SHRINK_WORKERS and time.monotonic() < deadline:
                    entry = next(pending, None)
                    if entry is None:
                        break
                    future = pool.submit(_tier_shrink, entry['raw'], entry['raw_mime'], tier, ffmpeg_path, deadline, stop)
                    running[future] = entry
                if not running:
                    break
                done, _ = wait(running, timeout=max(0.0, deadline - time.monotonic()), return_when=FIRST_COMPLETED)
                for future in done:
                    entry = running.pop(future)
                    result = future.result()
                    if result is not None and len(result[0]) < len(entry['data']):
                        updates.append((entry, result))
            if time.monotonic() >= deadline:
                return
            for entry, result in updates:
                entry['data'], entry['mime'], entry['ext'] = result
                entry['digest'] = hashlib.sha256(entry['data']).hexdigest()
    finally:
        # Stop follow-up encodes and wait for active FFmpeg jobs to exit.
        stop.set()
        pool.shutdown(wait=True, cancel_futures=True)


def _write_pack(archive, members, manifest, attachments, images, token, *, paths=None, private_values=()):
    # Catch a copied token in another member, including embedded image metadata.
    secrets = [token.encode()] if token else []
    assignments = []
    for value in private_values:
        encoded = value.encode()
        if _ASSIGNMENT_START.match(value):
            assignments.append((encoded, re.compile(_ASSIGNMENT_LEFT.encode() + re.escape(encoded)
                                                    + _ASSIGNMENT_RIGHT.encode())))
        else:
            secrets.append(encoded)
    public = not manifest.get('include_tokens')

    def manifest_bytes():
        return (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()

    def contains_secret(data):
        return (public and _SECRET_BYTES.search(data) or any(value in data for value in secrets)
                or any(value in data and pattern.search(data) for value, pattern in assignments))

    def write(path, data, compression=zipfile.ZIP_DEFLATED):
        for part in (data, path.encode()):
            if contains_secret(part) or (b'%' in part and contains_secret(unquote_to_bytes(part))):
                raise ValueError('Pack contains a private session token.')
        archive.writestr(path, data, compress_type=compression)

    for path, data in members.items():
        write(path, data)
    # Pictures are already compressed formats. Store them verbatim so their
    # ZIP cost is known before writing. Reserve both headers for each member,
    # the end record, and the manifest (stored verbatim for this estimate).
    directory = zipfile.sizeEndCentDir + sum(zipfile.sizeCentralDir + len(path.encode()) for path in members)
    headers = zipfile.sizeFileHeader + zipfile.sizeCentralDir
    zip_used = archive.fp.tell() + directory + headers + 2 * len('pack.json')
    manifest_bound = len(manifest_bytes())
    total_used = members.size
    _require(manifest_bound <= MAX_MANIFEST, 'Pack manifest is too large.')
    _require(len(members) < MAX_MEMBERS and total_used + manifest_bound <= MAX_TOTAL,
             'Media pack exceeds its size or file limit.')
    skipped_images = 0
    unique = {}
    for picture, targets in attachments.items():
        try:
            data, mime, _ = images.read(picture)
            ext = PICTURE_EXT[mime]
        except (ApiError, OSError, ValueError, KeyError):
            skipped_images += 1
            continue
        # Identical bytes share one archive member, so process each unique image once.
        digest = hashlib.sha256(data).hexdigest()
        entry = unique.setdefault(digest, {
            'digest': digest,
            'raw': data, 'raw_mime': mime, 'data': data, 'mime': mime, 'ext': ext,
            'targets': [], 'playlists': set(), 'key_cost': 0, 'count': 0})
        entry['targets'].extend(targets)
        entry['playlists'].update(id(target) for target, key in targets if key != 'image')
        # Each reference adds a newline, indentation, comma, colon and quotes.
        entry['key_cost'] += sum(len(json.dumps(key)) + (12 if key == 'image' else 14) for _, key in targets)
        entry['count'] += 1

    def needs(entry):
        ref_length = len('images/') + 64 + len(entry['ext'])
        size = len(entry['data'])
        return size, size + headers + 2 * ref_length, entry['key_cost'] + len(entry['targets']) * ref_length

    entries = list(unique.values())
    # A playlist's first reference also adds the enclosing images property and braces.
    playlist_overhead = 26
    all_playlists = set().union(*(entry['playlists'] for entry in entries))

    def bytes_fit():
        size = cost = 0
        growth = playlist_overhead * len(all_playlists)
        seen = set()
        for entry in entries:
            raw_size, zip_size, json_size = needs(entry)
            growth += json_size
            if entry['digest'] not in seen:
                size += raw_size
                cost += zip_size
                seen.add(entry['digest'])
        bound = manifest_bound + growth
        return total_used + size + bound <= MAX_TOTAL and zip_used + cost + bound <= MAX_ZIP

    # Small packs fit verbatim: no FFmpeg at all and every picture stays byte-for-byte lossless.
    if entries and paths is not None and not bytes_fit():
        _compact_images(entries, paths, bytes_fit)
    merged = {}
    for entry in entries:
        digest = entry['digest']
        if same := merged.get(digest):
            same['targets'] += entry['targets']
            same['playlists'].update(entry['playlists'])
            same['key_cost'] += entry['key_cost']
            same['count'] += entry['count']
        else:
            merged[digest] = entry
    # Smaller images first, so anything still over budget drops the largest outliers
    # rather than dozens of normal station logos.
    written = 0
    playlists_with_images = set()
    for entry in sorted(merged.values(), key=lambda item: len(item['data'])):
        size, cost, growth = needs(entry)
        ref = 'images/' + entry['digest'] + entry['ext']
        next_manifest = manifest_bound + growth + playlist_overhead * len(entry['playlists'] - playlists_with_images)
        if (len(members) + written + 2 > MAX_MEMBERS
                or next_manifest > MAX_MANIFEST or total_used + size + next_manifest > MAX_TOTAL
                or zip_used + cost + next_manifest > MAX_ZIP):
            skipped_images += entry['count']
            continue
        write(ref, entry['data'], zipfile.ZIP_STORED)
        written += 1
        playlists_with_images.update(entry['playlists'])
        for target, key in entry['targets']:
            if key == 'image':
                target[key] = ref
            else:
                target.setdefault('images', {})[key] = ref
        total_used += size
        zip_used += cost
        manifest_bound = next_manifest
    raw = manifest_bytes()
    members.add('pack.json', raw)
    compression = zipfile.ZIP_STORED
    payload_size = len(raw)
    if not written:
        # Match ZipFile's raw DEFLATE stream and account for possible expansion.
        encoder = zlib.compressobj(wbits=-zlib.MAX_WBITS)
        compressed_size = len(encoder.compress(raw)) + len(encoder.flush())
        if compressed_size < payload_size:
            payload_size = compressed_size
            compression = zipfile.ZIP_DEFLATED
    _require(zip_used + payload_size <= MAX_ZIP, 'Compressed pack exceeds 32 MiB.')
    write('pack.json', raw, compression)
    return written, skipped_images


MAX_COMPUTER_STARS_BYTES = 256 * 1024 * 1024


def _computer_star_ids(paths, types):
    """Yield 'computer:<id>' for each starred local file whose type is in types.

    Only used to count favorites the pack cannot carry, so any problem reading
    the file counts nothing instead of stopping the export."""
    try:
        raw = _read_state_file(paths.state_root / 'state' / COMPUTER_STARS_FILENAME, MAX_COMPUTER_STARS_BYTES)
        data = json.loads(raw) if raw else None
    except (BackupError, OSError, ValueError, RecursionError):
        return
    stars = data.get('stars') if isinstance(data, dict) else None
    if not isinstance(stars, list):
        return
    for row in stars:
        if not isinstance(row, dict) or not isinstance(row.get('id'), str) or not row['id']:
            continue
        snap = row.get('snap') if isinstance(row.get('snap'), dict) else {}
        # Same mapping as localFavoriteFromRecord in src/lib/state.js.
        kind = 'video' if snap.get('kind') in ('video', 'Movie', 'Episode') else 'audio'
        if kind in types:
            yield 'computer:' + row['id'].lower()


def _playlist_result(name, added, total, secrets):
    # A report can include skipped playlists that never reach the ZIP guard.
    label = ''
    decoded = name
    while True:
        if (_exposes_secret(decoded, secrets) or _EMBEDDED_ADDRESS.search(decoded)
                or re.search(r'[=@?]|\b(?:[\w-]+\.)+(?:[a-z]{2,}|[0-9]+)(?=[/:]|\s|$)', decoded, re.I)
                or _random_token(decoded)):
            break
        next_value = unquote(decoded)
        if decoded == next_value:
            label = _text(name, 40)
            break
        decoded = next_value
    skipped = total - added
    status = 'skipped' if not added else 'partial' if skipped else 'added'
    return dict(name=label or 'Untitled playlist', added=added, skipped=skipped, status=status)


def export_pack(body, paths, store, images, *, token=''):
    _require(not set(body) - {'name', 'description', 'media_types', 'playlist_ids', 'include_favorites', 'include_images',
                              'favorites', 'categories', 'favorite_names', 'picture_keys', 'include_tokens'}, 'Unknown media pack export option.')
    name = _name(body.get('name'))
    types = _types(body.get('media_types', list(TYPES)))
    ids = body.get('playlist_ids')
    if ids is not None:
        ids = _list(ids, MAX_MEMBERS, 'playlist IDs')
        _require(all(isinstance(i, str) for i in ids), 'Invalid playlist selection.')
    for flag in ('include_images', 'include_favorites', 'include_tokens'):
        _require(isinstance(body.get(flag, True), bool), 'Invalid pack options.')
    values = _pack_profile(paths)
    edits = _station_stream_edits(values)
    members = _ArchiveFiles()
    listed = images.listing()['images'] if body.get('include_images', True) else []
    pictures = {p['key']: p['id'] for p in listed}
    attachments = {}
    owners, hidden = _legacy_images(values)
    bound = {key for keys in owners.values() for key in keys}

    displayed = _displayed_keys(body)
    names = body.get('favorite_names', favorite_names(values))
    _require(isinstance(names, dict), 'Invalid favorite names.')

    def request_picture(item, target, field, extra_title=''):
        item = {**item, 'custom_name': names.get(item['id'], item.get('custom_name'))}
        keys = _picture_keys(item, owners, bound, hidden, displayed, extra_title)
        picture = next((pictures[k] for k in keys if k in pictures), None)
        if picture:
            attachments.setdefault(picture, []).append((target, field))
        return picture

    playlists = []
    reports = []
    policy = _PackFilter(include_tokens=body.get('include_tokens', False))
    policy.report_secrets = {token} if token else set()
    used = set()
    _, entries = store.backup_snapshot(lambda path: _read_state_file(path, MAX_STORE_BYTES))
    _require(entries is not None, 'Saved playlists could not be read.')
    for entry in entries:
        if ids is not None and entry['id'] not in ids:
            continue
        items = parse_saved_playlist(entry, include_raw_metadata=True)['items']
        selected = [i for i in items if i['type'] in types]
        text, originals = _m3u(selected, edits, policy)
        reports.append((entry['name'], len(originals), len(selected)))
        if not originals:
            continue
        title = _text(entry['name'], 40, policy)
        path = 'playlists/' + safe_export_name(title, used)
        members.add(path, text.encode())
        desc = {'id': entry['id'], 'file': path, 'name': title, 'default_type': entry['default_type']}
        if pictures:
            for original, row in _portable_picture_rows(originals, text, entry['default_type']):
                extra_title = original['_extra']['rawMetadata'].get('name') or ''
                request_picture(original, desc, row['id'], extra_title)
        playlists.append(desc)

    favorites, categories = [], []
    skipped_favorites = 0
    # Favorites of files on this computer have no address anyone else can open.
    # Count them so the summary explains every favorite that is not in the pack.
    local_favorites = 0
    local_ids = set()
    if body.get('include_favorites', True):
        categories, assignments = _profile_groups(values)
        categories = _categories(body.get('categories', categories))
        saved, readable = _favorites_from_profile(values)
        _require(readable or 'favorites' in body, 'Saved favorites could not be read.')
        for item in _list(body.get('favorites', saved), 5000, 'favorites'):
            if not isinstance(item, dict) or item.get('type') not in types:
                continue
            key = item.get('id')
            if isinstance(key, str) and key.startswith('computer:'):
                key = 'computer:' + key[9:].lower()
                if key not in local_ids:
                    local_ids.add(key)
                    local_favorites += 1
                continue
            if not isinstance(key, str):
                continue
            main, backups = _stream_candidates(item, edits)
            extra = item.get('_extra') if isinstance(item.get('_extra'), dict) else {}
            original_backups = extra.get('backupStreamUrls')
            stored_addresses = (item.get('stream_url'), item.get('streamUrl'), item.get('download_url'),
                                *(original_backups[:MAX_BACKUP_STREAMS] if isinstance(original_backups, list) else ()))
            row = _favorite({**item, 'stream_url': main,
                             'backup_urls': item.get('backup_urls', backups),
                             'artwork_url': item.get('artwork_url') or extra.get('artworkUrl') or item.get('thumbnail'),
                             'playlist_name': item.get('playlist_name') or extra.get('playlistName'),
                             'custom_name': names.get(key, item.get('custom_name')),
                             'categories': item.get('categories', assignments.get(key, []))}, policy,
                            stored_addresses=stored_addresses)
            if row:
                if pictures:
                    request_picture(item, row, 'image')
                favorites.append(row)
            else:
                skipped_favorites += 1
        # The app keeps stars on local files in their own state file, not in the profile.
        if 'favorites' not in body:
            for key in _computer_star_ids(paths, types):
                if key not in local_ids:
                    local_ids.add(key)
                    local_favorites += 1
    secrets = policy.private_values
    if _exposes_secret(body.get('name'), secrets):
        name = 'Media Pack'
    description = body.get('description')
    if _exposes_secret(description, secrets):
        description = ''
    categories = [category for category in categories if not _exposes_secret(category, secrets)]
    for favorite in favorites:
        if _exposes_secret(favorite['id'], secrets):
            favorite['id'] = 'pack:' + hashlib.sha256(favorite['id'].encode()).hexdigest()
        for field in ('title', 'custom_name', 'playlist_name', 'artwork_url'):
            if _exposes_secret(favorite[field], secrets):
                favorite[field] = 'Untitled' if field == 'title' else ''
        favorite['categories'] = [category for category in favorite['categories'] if not _exposes_secret(category, secrets)]
    manifest = {'format': 'worldmedia-pack', 'version': 1, 'name': name, 'description': _text(description, 240),
                'exported_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'media_types': types,
                'playlists': playlists, 'categories': categories, 'favorites': favorites}
    if policy.include_tokens:
        manifest['include_tokens'] = True
    root = _destination(paths)
    stem = sanitize_filename(name + '-pack', 'zip')[:-4]
    if not filename_allowed(stem + '.zip'):
        stem = '_' + stem
    with tempfile.NamedTemporaryFile(dir=root, suffix='.partial', delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED) as archive:
            image_count, skipped_images = _write_pack(
                archive, members, manifest, attachments, images, token, paths=paths,
                private_values=secrets)
        _require(temporary.stat().st_size <= MAX_ZIP, 'Compressed pack exceeds 32 MiB.')
        for copy in range(1, 101):
            suffix = '' if copy == 1 else f' ({copy})'
            final = root / f'{stem}{suffix}.zip'
            try:
                _publish(temporary, final)
                break
            except FileExistsError:
                continue
        else:
            raise ValueError('Choose another pack name.')
    finally:
        temporary.unlink(missing_ok=True)
    placeholders = sum(bool(row.get('needs_url')) for row in favorites)
    return {'ok': True, 'placeholders': placeholders,
            'playlist_results': [_playlist_result(*report, policy.report_secrets) for report in reports],
            'skipped_unsupported_favorites': skipped_favorites,
            'placeholder_names': [label for label in policy.placeholder_names if not _exposes_secret(label, secrets)],
            'filename': final.name, 'path': str(final), 'skipped_images': skipped_images, **policy.counts(),
            'withheld_reasons': dict(policy.withheld_reasons), 'local_favorites': local_favorites,
            'withheld_names': [label for label in policy.withheld_names if not _exposes_secret(label, secrets)],
            'token_streams': policy.token_streams,
            'summary': {'playlists': len(playlists), 'categories': len(categories), 'favorites': len(favorites),
                        'placeholders': placeholders, 'images': image_count}}


def _archive_files(data):
    _require(isinstance(data, bytes) and 0 < len(data) <= MAX_ZIP, 'Choose a ZIP no larger than 32 MiB.')
    stream = io.BytesIO(data)
    # Bound the central directory before ZipFile allocates one ZipInfo per record.
    end = zipfile._EndRecData(stream)
    _require(end and end[zipfile._ECD_ENTRIES_TOTAL] <= MAX_MEMBERS
             and end[zipfile._ECD_SIZE] <= MAX_MEMBERS * 1024, 'Invalid or oversized ZIP directory.')
    files = _ArchiveFiles()
    seen = set()
    with zipfile.ZipFile(stream) as archive:
        infos = archive.infolist()
        _require(len(infos) <= MAX_MEMBERS and sum(i.file_size for i in infos) <= MAX_TOTAL,
                 f'Pack exceeds {MAX_MEMBERS} files or 64 MiB uncompressed.')
        for info in infos:
            path = info.orig_filename
            parent, _, leaf = path.partition('/')
            mode = stat.S_IFMT(info.external_attr >> 16)
            _require(path == info.filename and (path == 'pack.json' or
                     (parent in ('images', 'playlists') and filename_allowed(leaf)
                      and leaf.lower().endswith(tuple(PICTURE_EXT.values()) if parent == 'images' else ('.m3u8',))))
                     and path.casefold() not in seen and mode in (0, stat.S_IFREG)
                     and not (info.external_attr & 0x410 or info.flag_bits & 1)
                     and info.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                     'Unsafe or duplicate ZIP member.')
            seen.add(path.casefold())
            limit = MAX_FILE_BYTES if parent == 'images' else MAX_PLAYLIST_BYTES
            _require(info.file_size <= limit, 'A pack member exceeds its size limit.')
            with archive.open(info) as member:
                raw = member.read(info.file_size + 1)
            _require(len(raw) == info.file_size, 'Incomplete ZIP member.')
            files.add(path, raw)
    return files


def _picture(data, ref):
    try:
        clean, mime = validated_picture(data)
    except _Refused as error:
        raise ValueError('Invalid station image.') from error
    ext = PICTURE_EXT.get(mime)
    _require(ext and ref.lower().endswith(ext) and clean == data, 'Image contents do not match the file type.')
    return clean


def _read_playlist(raw, desc, types, policy):
    default = desc.get('default_type', 'tv')
    _require(default in ('tv', 'radio'), 'Invalid default playlist type.')
    text = raw.decode('utf-8-sig')
    # The general parser tolerates invalid optional artwork/backup URLs. Packs
    # validate these too, then rebuild M3U from portable fields, without headers.
    _require(not re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]|\r(?!\n)', text),
             'Invalid playlist control or direction mark.')
    for raw_line in text.split('\n'):
        line = raw_line.removesuffix('\r')
        if line.upper().startswith('#EXTINF:'):
            attrs, _ = _extinf_parts(line)
            if logo := attrs.get('tvg-logo'):
                policy.address(logo, logo=True)
        elif line.startswith(BACKUP_STREAM_TAG):
            backup = line[len(BACKUP_STREAM_TAG):]
            _require(backup, 'Invalid public playlist backup address.')
            policy.address(backup)
        elif line and not line.startswith('#'):
            policy.address(line)
    # An empty M3U can be reported without admitting malformed channel rows.
    if text.strip().upper() == '#EXTM3U':
        parsed = dict(items=[], skipped=0, truncated=False)
    else:
        parsed = parse_playlist(text, default, max_channels=MAX_IMPORT_CHANNELS, include_raw_metadata=True)
    _require(not parsed['skipped'] and not parsed['truncated'] and all(i['type'] in types for i in parsed['items']),
             'Invalid playlist channels or channel limit exceeded.')
    # Count every supplied address above, even redundant backups which the
    # playlist parser deduplicates. Count promotions and omissions per station.
    rebuilt = _PackFilter(include_tokens=policy.include_tokens)
    text, kept = _m3u(parsed['items'], {}, policy, stream_policy=rebuilt)
    policy.omitted_streams += rebuilt.omitted_streams
    policy.promoted_backups += rebuilt.promoted_backups
    channels = dict.fromkeys(item['id'] for item in parsed['items'])
    if kept and desc.get('images'):
        channels.update((old['id'], new) for old, new in _portable_picture_rows(kept, text, default))
    identity = desc.get('id', hashlib.sha256(text.encode()).hexdigest())
    _require(isinstance(identity, str) and re.fullmatch('[a-f0-9]{64}', identity), 'Invalid saved playlist ID.')
    name = _text(desc.get('name'), 40, policy)
    _require(name, 'Invalid playlist name.')
    entry = {'id': identity, 'name': name, 'default_type': default, 'text': text} if kept else None
    streams = tuple(station['url'] for _, station in kept)
    return entry, channels, len(parsed['items']), streams


def import_pack(data, store, images, *, local_favorites=(), owners=None, hidden=(), displayed=None, favorite_room=None):
    try:
        files = _archive_files(data)
        manifest = json.loads(files.get('pack.json', b'').decode('utf-8'))
    except (zipfile.BadZipFile, zlib.error, UnicodeError, RecursionError, EOFError) as error:
        raise ValueError('Invalid media pack ZIP or manifest.') from error
    _require(isinstance(manifest, dict) and manifest.get('format') == 'worldmedia-pack'
             and type(manifest.get('version')) is int and manifest['version'] == 1, 'Unsupported media pack format.')
    name = _name(manifest.get('name'))
    types = _types(manifest.get('media_types', list(TYPES)))
    categories = _categories(manifest.get('categories', []))
    referenced = {'pack.json'}
    pictures = {}
    targets = {}
    # Unmarked community packs keep their original filtering. Even a marked
    # pack must pass the same public-host and safe-address validation.
    include_tokens = manifest.get('include_tokens', False)
    _require(isinstance(include_tokens, bool), 'Invalid pack options.')
    policy = _PackFilter(importing=True, include_tokens=include_tokens)
    policy.report_secrets = set()

    def attach(ref, item):
        _require(isinstance(ref, str) and ref.startswith('images/') and ref in files, 'Missing station image.')
        if ref not in pictures:
            pictures[ref] = _picture(files[ref], ref)
        referenced.add(ref)
        if item:
            targets.setdefault(item['id'], (item, ref))

    playlists = []
    reports = []
    for desc in _list(manifest.get('playlists', []), MAX_MEMBERS, 'playlists'):
        _require(isinstance(desc, dict), 'Invalid playlist description.')
        ref = desc.get('file')
        _require(isinstance(ref, str) and ref.startswith('playlists/') and ref in files and ref not in referenced,
                 'Missing or repeated playlist file.')
        entry, channels, total, streams = _read_playlist(files[ref], desc, types, policy)
        reports.append((desc['name'], entry and entry['id'], total, streams))
        if entry:
            playlists.append(entry)
        referenced.add(ref)
        refs = desc.get('images', {})
        _require(isinstance(refs, dict) and refs.keys() <= channels.keys(), 'Invalid playlist image references.')
        for key, image in refs.items():
            attach(image, channels[key])

    # Resolve each incoming row exactly once, including aliases from earlier
    # rows of this pack. The client uses destination_id for names and groups.
    local = {item['id']: item for item in local_favorites if isinstance(item, dict) and isinstance(item.get('id'), str)}
    by_url = {}
    for item in local.values():
        for field in ('stream_url', 'streamUrl', 'effective_main'):
            if url := _export_url(item.get(field)):
                by_url[normalized_stream_key(url)] = item
    # A playlist-only picture may also belong to a previously saved favorite.
    playlist_matches = {station_id: by_url.get(normalized_stream_key(item['stream_url']))
                        for station_id, (item, _) in targets.items()}
    favorites = []
    fresh = placeholders = 0
    for row in _list(manifest.get('favorites', []), 5000, 'favorites'):
        favorite = _favorite(row, policy)
        _require(row.get('type') in types, 'Favorite has an unselected media type.')
        match = None
        if favorite:
            key = normalized_stream_key(favorite['stream_url']) if favorite['stream_url'] else None
            match = local.get(favorite['id']) or by_url.get(key)
            if match is None:
                match = favorite
                fresh += 1
                if favorite.get('needs_url'):
                    placeholders += 1
            local[favorite['id']] = match
            if key:
                by_url.setdefault(key, match)
            favorite['destination_id'] = match['id']
            favorites.append(favorite)
        if 'image' in row:
            attach(row['image'], {**favorite, 'id': match['id']} if match else None)
    _require(referenced == files.keys(), 'Unreferenced files in media pack.')
    _require(favorite_room is None or fresh <= favorite_room, 'Pack exceeds the remaining favorite limit.')
    owners = owners or {}
    bound = {key for keys in owners.values() for key in keys}
    saved_images = 0

    def save_pictures(channels):
        nonlocal saved_images
        existing = {p['key'] for p in images.listing()['images']}
        for original, (item, ref) in targets.items():
            match = local.get(original) or playlist_matches.get(original) or channels.get(original)
            if not match:
                continue
            identity, local_title = match['id'], match.get('title') or item['title']
            keys = list(_picture_keys(match, owners, bound, hidden, displayed or {}, item['title']))
            if existing.intersection(keys):
                continue
            try:
                save(local_title, pictures[ref], station_id=identity)
            except ApiError as error:
                if error.code != 'STATION_IMAGE_EXISTS':
                    raise
            else:
                saved_images += 1
                existing.add(keys[0])

    added, names = [], {}
    if targets:
        with images.import_batch() as save:
            if playlists:
                added, names, _ = store.merge_pack(playlists, set(playlist_matches), before_commit=save_pictures)
            else:
                save_pictures({})
    elif playlists:
        added, names, _ = store.merge_pack(playlists, set())
    # An earlier playlist can match a saved stream set while a later playlist
    # with the same ID is added. Match both the ID and the accepted streams.
    imported = {(entry['id'], tuple(item['stream_url'] for item in entry['items'])) for entry in added}
    playlist_results = []
    for title, identity, total, streams in reports:
        key = (identity, streams)
        accepted = key in imported
        imported.discard(key)
        result = _playlist_result(title, len(streams) if accepted else 0, total, policy.report_secrets)
        if identity and not accepted:
            result['duplicate'] = True
        playlist_results.append(result)
    for item in favorites:
        original = item['playlist_name']
        item['playlist_name'] = names.get(original, original)
    return {'ok': True, 'name': name, 'placeholders': placeholders, 'favorites': favorites,
            'playlist_results': playlist_results,
            'skipped_unsupported_favorites': len(manifest.get('favorites', [])) - len(favorites),
            'categories': categories, 'playlists': added, **policy.counts(),
            'withheld_reasons': dict(policy.withheld_reasons),
            'favorite_names': {f['id']: f['custom_name'] for f in favorites if f['custom_name']},
            'summary': {'playlists': len(added), 'playlists_skipped': len(playlists) - len(added),
                        'favorites': len(favorites), 'placeholders': placeholders,
                        'categories': len(categories), 'images': saved_images}}


def import_upload(body, paths, store, images):
    encoded = body.get('data')
    _require(not set(body) - {'data', 'local_favorites', 'favorite_room', 'picture_keys'}
             and isinstance(encoded, str) and len(encoded) <= MAX_ENCODED_ZIP,
             'Choose a ZIP no larger than 32 MiB.')
    data = base64.b64decode(encoded, validate=True)
    values = _pack_profile(paths)
    if 'local_favorites' in body:
        saved = _list(body['local_favorites'], 5000, 'local favorites')
    else:
        saved, readable = _favorites_from_profile(values)
        _require(readable, 'Saved favorites could not be read.')
        names = favorite_names(values)
        edits = _station_stream_edits(values)
        saved = [{**item, 'custom_name': names.get(item.get('id'), item.get('custom_name')),
                  'effective_main': _stream_candidates(item, edits)[0]} for item in saved if isinstance(item.get('id'), str)]
    room = body.get('favorite_room')
    _require(room is None or type(room) is int and room >= 0, 'Invalid remaining favorite limit.')
    owners, hidden = _legacy_images(values)
    return import_pack(data, store, images, local_favorites=saved, owners=owners, hidden=hidden,
                       displayed=_displayed_keys(body), favorite_room=room)
