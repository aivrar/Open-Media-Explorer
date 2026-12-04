"""Portable, additive media packs. Archive member names never become disk paths."""
import base64
import hashlib
import ipaddress
import io
import json
import os
import re
import stat
import subprocess
import tempfile
import zipfile
import zlib
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlsplit

from worldmedia_backup import (
    FAVORITE_GROUPS_KEY, MAX_PROFILE_FILE_BYTES, SOURCE_NAMES, _check_state_folder, _clean_text, _destination,
    _stream_candidates, _export_url, _favorites_from_profile, _publish, _read_state_file,
    _extra_profile_copy, _profile_copy, _station_stream_edits, favorite_names, safe_export_name,
)
from worldmedia_playlist_tables import clean_export_station, export_station_lines
from worldmedia_playlists import (
    BACKUP_STREAM_TAG, MAX_BACKUP_STREAMS, MAX_IMPORT_CHANNELS, MAX_PLAYLIST_BYTES,
    MAX_STORE_BYTES, _extinf_parts, normalized_stream_key, parse_playlist, parse_saved_playlist,
)
from worldmedia_runtime import (
    PROFILE_FILES_LOCK, PROFILE_TRANSFER_COPY_FILENAME, PROFILE_TRANSFER_EXTRA_FILENAME,
    PROFILE_TRANSFER_FILENAME, copied_profile_values,
)
from worldmedia_computer_art import find_art_ffmpeg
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
_LOCAL_HOST = re.compile(r'(?:^|\.)(?:local|localhost|localdomain|lan|internal|home|arpa)$', re.I)
_CREDENTIAL_KEYS = set((
    'token key apikey auth sig signature pass password passwd pwd secret session sess sid jwt bearer cookie '
    'cred credentials hmac hash nonce exp expires user username email account login pin code clientsecret '
    'accesstoken refreshtoken idtoken hdnts hdnea'
).split())
_PUBLIC_KEYS = set((
    'format codec type channel ch stream station quality bitrate br lang language region country profile mount '
    'feed live audio video resolution res ext output mode playlist hls mp3 aac kbps bandwidth variant category '
    'genre sort limit page version v id '
    'channel_id ch_id stream_id station_id service network provider source src device platform app client player '
    'program content media protocol proto vcodec acodec abr adaptive auto hd sd fps rate channels sub subtitle '
    'captions cc audio_only dvr timeshift lowlatency ll locale tz timezone geo market affiliate dist partner '
    'callsign freq band fm am dab epg guide group list cat subcat tag tags name title slug index master manifest '
    'track m3u8 dash mp4 ts ogg opus flac '
    'w h width height size s q f c r p m l d scale crop fit bg color theme icon logo img image thumb cover art '
    'poster raw dl ver rev rel'
).split())
_PRIVATE_PATH = re.compile(
    r'(?:^|[/;~&])(?:hdnts|hdnea)[=/]|/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+'
    r'|/(?:live|movie|series)/[^/]+/[^/]+/[0-9]+(?:\.[A-Za-z0-9]{1,5})?$', re.I,
)


def _credential_key(key):
    return key.lower().replace('_', '').replace('-', '') in _CREDENTIAL_KEYS or key.lower().startswith('x-amz-')


def _public_parameter(pair):
    raw_key, sep, raw_value = pair.partition('=')
    key, value = unquote(raw_key).lower(), unquote(raw_value)
    if not sep or _credential_key(key) or key not in _PUBLIC_KEYS:
        return False
    if not re.fullmatch(r'[A-Za-z0-9._-]{1,32}', value):
        return False
    # Short numeric selections and simple slugs are common. Treat opaque
    # alphanumeric identifiers, long hex runs and mixed-case blobs as tokens.
    if value.isdecimal():
        return len(value) <= 12
    compact = re.sub(r'[._-]', '', value)
    if len(set(compact.lower())) > 12:
        return False
    if len(value) >= 8 and (re.search(r'[a-z]', value) and re.search(r'[A-Z]', value)
                            or re.fullmatch(r'[0-9a-fA-F]{8,}', compact)):
        return False
    if len(value) > 12 or key == 'id' and len(value) >= 8:
        return all(re.fullmatch(r'[A-Za-z]{1,10}|[0-9]{1,8}', part) for part in re.split(r'[._-]', value))
    return True


def _public_parameters(url):
    parsed = urlsplit(url)
    if parsed.query and not all(_public_parameter(pair) for pair in parsed.query.split('&')):
        return False
    path = unquote(parsed.path)
    if '%' in path or '?' in path or '#' in path:
        return False
    for segment in path.split('/'):
        head, *matrix = segment.split(';')
        if not all(_public_parameter(pair) for pair in matrix):
            return False
        for part in re.split(r'[~&]', head):
            if '=' in part and not _public_parameter(part):
                return False
    parts = re.split(r'[/;~&]', path)
    return not any(_credential_key(part) for part in parts[:-1])


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _list(value, limit, label):
    _require(isinstance(value, list) and len(value) <= limit, f'Invalid or oversized {label} list.')
    return value


def _text(value, limit, policy=None):
    if isinstance(value, str):
        # Display names occasionally contain a pasted playlist or file URL.
        def replace(match):
            url = _share_url(match[0])
            if not url and policy is not None:
                policy.omitted_urls += 1
                return '[withheld]'
            return url or '[private address]'

        value = re.sub(r'(?:https?|file)://[^\s<>"]*?(?=(?:https?|file)://|[\s<>"]|$)',
                       replace, value.replace('\u061c', ''), flags=re.I)
    return _clean_text(value, limit).strip()


def _name(value):
    name = _text(value, 80)
    _require(name, 'Enter a pack name.')
    return name


def _types(value):
    values = _list(value, 4, 'media types')
    _require(values and all(v in TYPES for v in values), 'Choose at least one valid media type.')
    return list(dict.fromkeys(values))


def _public_address(value):
    url = _export_url(value)
    if not url:
        return ''
    parsed = urlsplit(url)
    try:
        host = parsed.hostname.encode('idna').decode('ascii').lower().rstrip('.')
    except UnicodeError:
        return ''
    decoded = unquote(parsed.path)
    if (parsed.fragment or '%' in parsed.netloc or _LOCAL_HOST.search(host)
            or ('.' not in host and ':' not in host) or _PRIVATE_PATH.search(decoded)
            or re.search(r'[\x00-\x1f\x7f\\\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]', decoded)):
        return ''
    if ':' not in host and not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]*[a-z0-9])?', label)
                                   for label in host.split('.')):
        return ''
    # Browsers also accept short, octal and hexadecimal IPv4 spellings.
    if re.fullmatch(r'(?:0x[0-9a-f]+|[0-9]+)(?:\.(?:0x[0-9a-f]+|[0-9]+))*', host, re.I):
        try:
            if not _is_global_address(str(ipaddress.IPv4Address(host))):
                return ''
        except ValueError:
            return ''
    return url


def _share_url(value):
    url = _public_address(value)
    return url if url and _public_parameters(url) else ''


class _PackFilter:
    def __init__(self, *, importing=False):
        self.importing = importing
        self.omitted_urls = self.omitted_streams = self.promoted_backups = 0

    def address(self, value):
        if not value:
            return ''
        public = _public_address(value)
        if self.importing:
            _require(public, 'Invalid public pack address.')
        if public and _public_parameters(public):
            return public
        self.omitted_urls += 1
        return ''

    def streams(self, main, backups, fallback=None):
        url = self.address(main)
        backups = list(dict.fromkeys(filter(None, map(self.address, backups))))
        if not url and backups:
            url = backups.pop(0)
            self.promoted_backups += 1
        if not url and fallback:
            url = self.address(fallback)
        if not url:
            self.omitted_streams += 1
        return url, [b for b in backups if b != url]

    def counts(self):
        return dict(omitted_urls=self.omitted_urls, omitted_streams=self.omitted_streams,
                    promoted_backups=self.promoted_backups)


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
            and value not in ('__proto__', 'constructor', 'prototype'))


def _favorite(row, policy):
    _require(isinstance(row, dict), 'Invalid favorite.')
    media_type = row.get('type')
    identity = row.get('id')
    backups = _list(row.get('backup_urls', []), MAX_BACKUP_STREAMS, 'backup URLs')
    if policy.importing:
        _require(media_type in TYPES and _valid_id(identity) and row.get('stream_url'),
                 'Invalid favorite identity, type or public stream.')
        _require(all(isinstance(b, str) and b for b in backups), 'Invalid public backup address.')
    main = row.get('stream_url')
    fallback = row.get('download_url') if not policy.importing and not _export_url(main) else None
    url, clean_backups = policy.streams(main, backups, fallback)
    logo = policy.address(row.get('artwork_url'))
    if not url or media_type not in TYPES:
        return None
    if not _valid_id(identity):
        identity = 'pack:' + hashlib.sha256(url.encode()).hexdigest()
    source = row.get('source')
    return {
        'id': identity, 'title': _text(row.get('title'), 300) or 'Untitled',
        'custom_name': _text(row.get('custom_name'), 80), 'type': media_type,
        'source': source if isinstance(source, str) and source in SOURCE_NAMES else 'playlist',
        'stream_url': url, 'backup_urls': clean_backups,
        'artwork_url': logo, 'playlist_name': _text(row.get('playlist_name'), 40),
        'categories': _categories(row.get('categories', [])),
        'content_rating': row.get('content_rating') if row.get('content_rating') in ('explicit', 'not-explicit') else 'unrated',
    }


def _m3u(items, edits, policy, *, stream_policy=None):
    stream_policy = stream_policy or policy
    lines = ['#EXTM3U']
    written = []
    for item in items:
        original, candidates = _stream_candidates(item, edits)
        main, backups = stream_policy.streams(original, candidates)
        extra = item['_extra']
        metadata = extra['rawMetadata']
        station = clean_export_station({
            'url': main, 'backups': backups,
            'logo': stream_policy.address(extra.get('artworkUrl') or metadata['logo']),
            'group': _text(metadata['group'], 200, policy),
            'name': _text(metadata['name'] or item['title'], 300, policy), 'type': item['type'],
            'kind': item['stream_kind'] if main == _export_url(original) else '',
            'delivery': item['delivery'], 'content_rating': item['content_rating'],
            'country': _text(metadata['country'], 16, policy), 'language': _text(metadata['language'], 32, policy),
        })
        if station:
            lines.extend(export_station_lines(station))
            written.append(item)
    data = '\n'.join(lines) + '\n'
    _require(len(data.encode()) <= MAX_PLAYLIST_BYTES and len(written) <= MAX_IMPORT_CHANNELS,
             'A selected playlist exceeds the channel or size limit.')
    return data, written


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
    return {**values, **extras, **copied_profile_values(values, extras, second)}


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


def _shrink_pack_image(data, mime, ffmpeg_path):
    """Re-encode an oversized non-GIF station image to a compact 512px JPEG when raw bytes exceed pack headroom."""
    pipe = {'image/png': 'png_pipe', 'image/jpeg': 'jpeg_pipe', 'image/webp': 'webp_pipe'}.get(mime)
    if not ffmpeg_path or not pipe or len(data) <= 64 * 1024:
        return None
    flags = subprocess.CREATE_NO_WINDOW | subprocess.BELOW_NORMAL_PRIORITY_CLASS if os.name == 'nt' else 0
    src_path = dst_path = None
    try:
        fd1, src_path = tempfile.mkstemp(prefix='pack-img-in-', suffix='.bin')
        with os.fdopen(fd1, 'wb') as handle:
            handle.write(data)
        fd2, dst_path = tempfile.mkstemp(prefix='pack-img-out-', suffix='.jpg')
        os.close(fd2)
        cmd = [
            ffmpeg_path, '-nostdin', '-hide_banner', '-v', 'error', '-y', '-filter_threads', '1',
            '-protocol_whitelist', 'file', '-format_whitelist', pipe, '-f', pipe, '-i', src_path,
            '-frames:v', '1', '-an', '-sn', '-dn', '-map_metadata', '-1',
            '-vf', "scale=w='min(iw,512)':h='min(ih,512)':force_original_aspect_ratio=decrease",
            '-c:v', 'mjpeg', '-threads', '1', '-q:v', '4', '-f', 'image2', '-update', '1', dst_path,
        ]
        result = subprocess.run(cmd, shell=False, creationflags=flags, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10.0)
        if result.returncode != 0:
            return None
        raw = Path(dst_path).read_bytes()
        if not raw or len(raw) >= len(data):
            return None
        clean, out_mime = validated_picture(raw)
        ext = PICTURE_EXT.get(out_mime)
        return (clean, out_mime, ext) if ext else None
    except (OSError, subprocess.SubprocessError, _Refused, ValueError):
        return None
    finally:
        for temp in (src_path, dst_path):
            if temp:
                try:
                    os.unlink(temp)
                except OSError:
                    pass


def _write_pack(archive, members, manifest, attachments, images, token, *, paths=None):
    def manifest_bytes():
        return (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()

    def write(path, data, compression=zipfile.ZIP_DEFLATED):
        if token and (token.encode() in data or token in path):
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
    refs = set()
    skipped_images = 0
    ready = []
    for picture, targets in attachments.items():
        try:
            data, mime, _ = images.read(picture)
            ext = PICTURE_EXT[mime]
        except (ApiError, OSError, ValueError, KeyError):
            skipped_images += 1
            continue
        ready.append((len(data), data, mime, ext, targets))
    # Pack smaller images first so a few huge PNGs never crowd out dozens of normal station logos.
    ready.sort(key=lambda item: item[0])
    ffmpeg_checked = False
    ffmpeg_path = None
    for _, data, mime, ext, targets in ready:
        ref = 'images/' + hashlib.sha256(data).hexdigest() + ext
        fresh = ref not in refs
        size = len(data) if fresh else 0
        # Allow for JSON quoting, indentation and delimiters at each use.
        growth = sum(len(json.dumps(key)) + len(ref) + 24 for _, key in targets)
        next_manifest = manifest_bound + growth
        cost = size + headers + 2 * len(ref) if fresh else 0
        too_large = (total_used + size + next_manifest > MAX_TOTAL
                     or zip_used + cost + next_manifest > MAX_ZIP)
        if too_large and fresh and paths is not None and len(data) > 64 * 1024:
            if not ffmpeg_checked:
                ffmpeg_path = find_art_ffmpeg(paths)
                ffmpeg_checked = True
            shrunk = _shrink_pack_image(data, mime, ffmpeg_path)
            if shrunk is not None:
                data, mime, ext = shrunk
                ref = 'images/' + hashlib.sha256(data).hexdigest() + ext
                fresh = ref not in refs
                size = len(data) if fresh else 0
                growth = sum(len(json.dumps(key)) + len(ref) + 24 for _, key in targets)
                next_manifest = manifest_bound + growth
                cost = size + headers + 2 * len(ref) if fresh else 0
        if (len(members) + len(refs) + int(fresh) + 1 > MAX_MEMBERS
                or next_manifest > MAX_MANIFEST or total_used + size + next_manifest > MAX_TOTAL
                or zip_used + cost + next_manifest > MAX_ZIP):
            skipped_images += 1
            continue
        if fresh:
            write(ref, data, zipfile.ZIP_STORED)
            refs.add(ref)
        for target, key in targets:
            target[key] = ref
        total_used += size
        zip_used += cost
        manifest_bound = next_manifest
    for desc in manifest['playlists']:
        if not desc.get('images'):
            desc.pop('images', None)
    raw = manifest_bytes()
    members.add('pack.json', raw)
    # A deflated manifest can be slightly larger than the original when
    # incompressible. Use stored bytes when pictures consumed ZIP headroom.
    write('pack.json', raw, zipfile.ZIP_STORED if refs else zipfile.ZIP_DEFLATED)
    return len(refs), skipped_images


def export_pack(body, paths, store, images, *, token=''):
    _require(not set(body) - {'name', 'description', 'media_types', 'playlist_ids', 'include_favorites', 'include_images',
                              'favorites', 'categories', 'favorite_names', 'picture_keys'}, 'Unknown media pack export option.')
    name = _name(body.get('name'))
    types = _types(body.get('media_types', list(TYPES)))
    ids = body.get('playlist_ids')
    if ids is not None:
        ids = _list(ids, MAX_MEMBERS, 'playlist IDs')
        _require(all(isinstance(i, str) for i in ids), 'Invalid playlist selection.')
    for flag in ('include_images', 'include_favorites'):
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

    def request_picture(item, target, field):
        item = {**item, 'custom_name': names.get(item['id'], item.get('custom_name'))}
        keys = _picture_keys(item, owners, bound, hidden, displayed)
        picture = next((pictures[k] for k in keys if k in pictures), None)
        if picture:
            attachments.setdefault(picture, []).append((target, field))
        return picture

    playlists = []
    policy = _PackFilter()
    used = set()
    _, entries = store.backup_snapshot(lambda path: _read_state_file(path, MAX_STORE_BYTES))
    _require(entries is not None, 'Saved playlists could not be read.')
    for entry in entries:
        if ids is not None and entry['id'] not in ids:
            continue
        items = parse_saved_playlist(entry, include_raw_metadata=True)['items']
        selected = [i for i in items if i['type'] in types]
        text, originals = _m3u(selected, edits, policy)
        if not originals:
            continue
        title = _text(entry['name'], 40, policy)
        path = 'playlists/' + safe_export_name(title, used)
        members.add(path, text.encode())
        desc = {'id': entry['id'], 'file': path, 'name': title, 'default_type': entry['default_type']}
        if pictures:
            portable = parse_playlist(text, entry['default_type'])['items']
            desc['images'] = {}
            # Filtering or promoting a backup can give two rows the same portable ID.
            attached = set()
            for original, row in zip(originals, portable):
                key = row['id']
                if key not in attached and request_picture(original, desc['images'], key):
                    attached.add(key)
        playlists.append(desc)

    favorites, categories = [], []
    if body.get('include_favorites', True):
        categories, assignments = _profile_groups(values)
        categories = _categories(body.get('categories', categories))
        saved, readable = _favorites_from_profile(values)
        _require(readable or 'favorites' in body, 'Saved favorites could not be read.')
        for item in _list(body.get('favorites', saved), 5000, 'favorites'):
            if not isinstance(item, dict) or item.get('type') not in types:
                continue
            key = item.get('id')
            if not isinstance(key, str) or key.startswith('computer:'):
                continue
            main, backups = _stream_candidates(item, edits)
            extra = item.get('_extra') if isinstance(item.get('_extra'), dict) else {}
            row = _favorite({**item, 'stream_url': main,
                             'backup_urls': item.get('backup_urls', backups),
                             'artwork_url': item.get('artwork_url') or extra.get('artworkUrl') or item.get('thumbnail'),
                             'playlist_name': item.get('playlist_name') or extra.get('playlistName'),
                             'custom_name': names.get(key, item.get('custom_name')),
                             'categories': item.get('categories', assignments.get(key, []))}, policy)
            if row:
                if pictures:
                    request_picture(item, row, 'image')
                favorites.append(row)
    manifest = {'format': 'worldmedia-pack', 'version': 1, 'name': name, 'description': _text(body.get('description'), 240),
                'exported_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'media_types': types,
                'playlists': playlists, 'categories': categories, 'favorites': favorites}
    root = _destination(paths)
    stem = sanitize_filename(name + '-pack', 'zip')[:-4]
    if not filename_allowed(stem + '.zip'):
        stem = '_' + stem
    with tempfile.NamedTemporaryFile(dir=root, suffix='.partial', delete=False) as handle:
        temporary = Path(handle.name)
    try:
        with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED) as archive:
            image_count, skipped_images = _write_pack(archive, members, manifest, attachments, images, token, paths=paths)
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
    return {'ok': True, 'filename': final.name, 'path': str(final), 'skipped_images': skipped_images, **policy.counts(),
            'summary': {'playlists': len(playlists), 'categories': len(categories), 'favorites': len(favorites),
                        'images': image_count}}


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
                policy.address(logo)
        elif line.startswith(BACKUP_STREAM_TAG):
            backup = line[len(BACKUP_STREAM_TAG):]
            _require(backup, 'Invalid public playlist backup address.')
            policy.address(backup)
        elif line and not line.startswith('#'):
            policy.address(line)
    parsed = parse_playlist(text, default, max_channels=MAX_IMPORT_CHANNELS, include_raw_metadata=True)
    _require(not parsed['skipped'] and not parsed['truncated'] and all(i['type'] in types for i in parsed['items']),
             'Invalid playlist channels or channel limit exceeded.')
    # Count every supplied address above, even redundant backups which the
    # playlist parser deduplicates. Count promotions and omissions per station.
    rebuilt = _PackFilter()
    text, kept = _m3u(parsed['items'], {}, policy, stream_policy=rebuilt)
    policy.omitted_streams += rebuilt.omitted_streams
    policy.promoted_backups += rebuilt.promoted_backups
    channels = dict.fromkeys(item['id'] for item in parsed['items'])
    if kept and desc.get('images'):
        portable = parse_playlist(text, default)['items']
        _require(len(portable) == len(kept), 'Invalid rebuilt playlist.')
        channels.update((old['id'], new) for old, new in zip(kept, portable))
    identity = desc.get('id', hashlib.sha256(text.encode()).hexdigest())
    _require(isinstance(identity, str) and re.fullmatch('[a-f0-9]{64}', identity), 'Invalid saved playlist ID.')
    name = _text(desc.get('name'), 40, policy)
    _require(name, 'Invalid playlist name.')
    entry = {'id': identity, 'name': name, 'default_type': default, 'text': text} if kept else None
    return entry, channels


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
    policy = _PackFilter(importing=True)

    def attach(ref, item):
        _require(isinstance(ref, str) and ref.startswith('images/') and ref in files, 'Missing station image.')
        if ref not in pictures:
            pictures[ref] = _picture(files[ref], ref)
        referenced.add(ref)
        if item:
            targets.setdefault(item['id'], (item, ref))

    playlists = []
    for desc in _list(manifest.get('playlists', []), MAX_MEMBERS, 'playlists'):
        _require(isinstance(desc, dict), 'Invalid playlist description.')
        ref = desc.get('file')
        _require(isinstance(ref, str) and ref.startswith('playlists/') and ref in files and ref not in referenced,
                 'Missing or repeated playlist file.')
        entry, channels = _read_playlist(files[ref], desc, types, policy)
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
        for field in ('stream_url', 'effective_main'):
            if url := _export_url(item.get(field)):
                by_url[normalized_stream_key(url)] = item
    # A playlist-only picture may also belong to a previously saved favorite.
    playlist_matches = {station_id: by_url.get(normalized_stream_key(item['stream_url']))
                        for station_id, (item, _) in targets.items()}
    favorites = []
    fresh = 0
    for row in _list(manifest.get('favorites', []), 5000, 'favorites'):
        favorite = _favorite(row, policy)
        _require(row.get('type') in types, 'Favorite has an unselected media type.')
        match = None
        if favorite:
            key = normalized_stream_key(favorite['stream_url'])
            match = local.get(favorite['id']) or by_url.get(key)
            if match is None:
                match = favorite
                fresh += 1
            local[favorite['id']] = match
            by_url.setdefault(key, match)
            favorite['destination_id'] = match['id']
            favorites.append(favorite)
        if 'image' in row:
            attach(row['image'], {**favorite, 'id': match['id']} if match else None)
    _require(referenced == files.keys(), 'Unreferenced files in media pack.')
    _require(favorite_room is None or fresh <= favorite_room, 'Pack exceeds the remaining favorite limit.')
    owners = owners or {}
    bound = {key for keys in owners.values() for key in keys}
    existing = {p['key'] for p in images.listing()['images']} if targets else set()
    added, names, channels = store.merge_pack(playlists, set(playlist_matches)) if playlists else ([], {}, {})
    saved_images = 0
    for original, (item, ref) in targets.items():
        match = local.get(original) or playlist_matches.get(original) or channels.get(original)
        if not match:
            continue
        identity, local_title = match['id'], match.get('title') or item['title']
        keys = list(_picture_keys(match, owners, bound, hidden, displayed or {}, item['title']))
        if existing.intersection(keys):
            continue
        try:
            images.save(local_title, pictures[ref], station_id=identity)
        except ApiError as error:
            if error.code != 'STATION_IMAGE_EXISTS':
                raise
        else:
            saved_images += 1
            existing.add(keys[0])
    for item in favorites:
        original = item['playlist_name']
        item['playlist_name'] = names.get(original, original)
    return {'ok': True, 'name': name, 'favorites': favorites, 'categories': categories, 'playlists': added, **policy.counts(),
            'favorite_names': {f['id']: f['custom_name'] for f in favorites if f['custom_name']},
            'summary': {'playlists': len(added), 'playlists_skipped': len(playlists) - len(added),
                        'favorites': len(favorites), 'categories': len(categories), 'images': saved_images}}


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
