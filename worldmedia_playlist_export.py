"""Save Library and Computer playlists in the app's downloads folder."""

import csv
import io
import json
import math
import os
import re
import tempfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree

from worldmedia_computer import _disk_path
from worldmedia_downloads import DownloadError, _validated_download_root
from worldmedia_playlist_tables import (
    MAX_TABLE_ENTRIES, TOO_LARGE, TOO_MANY, _export_text, clean_export_station, export_station_lines,
)
from worldmedia_playlists import MAX_PLAYLIST_BYTES, XSPF_NS
from worldmedia_security import ApiError, sanitize_filename
from worldmedia_songlog import _publish

EXPORT_BODY_LIMIT = 6 * MAX_PLAYLIST_BYTES + 8 * 1024
TYPE_LABELS = {'All', 'Radio', 'TV', 'Audio', 'Video', 'Web'}
CSV_FIELDS = ('name', 'url', 'logo', 'group', 'type', 'country', 'language')
_PATH_CONTROLS = re.compile(r'[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]')


def _csv_data(stations):
    def cell(value):
        # Spreadsheet apps evaluate formulas even in quoted CSV fields.
        return "'" + value if value.startswith(('=', '+', '-', '@')) else value

    out = io.StringIO(newline='')
    writer = csv.writer(out)
    writer.writerow(CSV_FIELDS)
    writer.writerows([cell(station[field]) for field in CSV_FIELDS] for station in stations)
    return out.getvalue().encode('utf-8')


def _xspf_data(stations, collection):
    playlist = ElementTree.Element('playlist', xmlns=XSPF_NS, version='1')
    ElementTree.SubElement(playlist, 'title').text = collection
    tracks = ElementTree.SubElement(playlist, 'trackList')
    for station in stations:
        track = ElementTree.SubElement(tracks, 'track')
        ElementTree.SubElement(track, 'location').text = station['url']
        ElementTree.SubElement(track, 'title').text = station['name']
        if station['logo']:
            ElementTree.SubElement(track, 'image').text = station['logo']
    return ElementTree.tostring(playlist, encoding='utf-8', xml_declaration=True)


def _pls_data(stations):
    lines = ['[playlist]']
    for index, station in enumerate(stations, 1):
        lines.extend((f"File{index}={station['url']}", f"Title{index}={station['name']}", f'Length{index}=-1'))
    lines.extend((f'NumberOfEntries={len(stations)}', 'Version=2', ''))
    return '\r\n'.join(lines).encode('utf-8')


def _export_data(body):
    if not isinstance(body, dict) or set(body) != {'format', 'collection', 'type', 'stations'}:
        raise ValueError('Choose a collection and export format.')
    kind, collection, type_label, values = (body[key] for key in ('format', 'collection', 'type', 'stations'))
    if (kind not in ('m3u', 'm3u8', 'json', 'pls', 'xspf', 'csv') or not isinstance(type_label, str)
            or type_label not in TYPE_LABELS or not isinstance(values, list)):
        raise ValueError('Choose a collection and export format.')
    collection = _export_text(collection, 75)
    if not collection:
        raise ValueError('Choose a collection to export.')
    stations = [station for value in values if (station := clean_export_station(value))
                and (kind == 'json' or station['type'] != 'web')]
    if not stations:
        if not values:
            raise ValueError('No items match this view.')
        if len(values) == 1:
            raise ValueError('1 item was left out because it had no playable stream address.')
        raise ValueError(f'{len(values)} items were left out because they had no playable stream address.')
    if kind in ('json', 'csv') and len(stations) > MAX_TABLE_ENTRIES:
        raise ValueError(TOO_MANY)
    if kind in ('m3u', 'm3u8', 'json'):
        lines = ['#EXTM3U']
        for station in stations:
            lines.extend(export_station_lines(station))
        data = ('\n'.join(lines) + '\n').encode('utf-8')
        if len(data) > MAX_PLAYLIST_BYTES:
            raise ValueError(TOO_LARGE)
    if kind == 'json':
        data = (json.dumps({'worldmedia': 1, 'name': collection, 'stations': stations},
                           ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8')
    elif kind == 'csv':
        data = _csv_data(stations)
    elif kind == 'xspf':
        data = _xspf_data(stations, collection)
    elif kind == 'pls':
        data = _pls_data(stations)
    if len(data) > MAX_PLAYLIST_BYTES:
        raise ValueError(TOO_LARGE)
    return data, kind, collection, type_label, len(stations), len(values) - len(stations)


def export_library_playlist(body, paths, *, now=None):
    try:
        data, kind, collection, type_label, count, skipped = _export_data(body)
    except ValueError as error:
        raise ApiError(400, 'INVALID_PLAYLIST_EXPORT', str(error)) from error

    date = (now or datetime.now()).date().isoformat()
    name = sanitize_filename(f'World Media - {collection} - {type_label} - {date}', kind)
    final = _save_playlist(paths, name, kind, data)
    return {'name': final.name, 'count': count, 'skipped': skipped}


def _computer_data(body, folders):
    if (not isinstance(body, dict) or set(body) != {'name', 'items'}
            or not isinstance(body['items'], list) or not _export_text(body['name'], 80)):
        raise ValueError('Choose a Computer playlist.')
    if len(body['items']) > MAX_TABLE_ENTRIES:
        raise ValueError(TOO_MANY)
    data = bytearray(b'#EXTM3U\r\n')
    exported = 0
    previous_cue = None
    for item in body['items']:
        if (not isinstance(item, dict) or item.keys() - {'ref', 'cue'}
                or not isinstance(item.get('ref'), str) or type(item.get('cue', False)) is not bool):
            raise ValueError('Invalid Computer playlist entry.')
        # Never accept filenames or metadata from the client. Use playback's
        # current saved-root checks, including junctions and missing files.
        if item['ref'].startswith('dropped:'):
            continue
        found = folders.library.entry_with_folder(item['ref'])
        if not found:
            continue
        entry, folder = found
        path = folders.allowed_path(folder, entry['rel'])
        if not path or not os.path.isabs(path) or _PATH_CONTROLS.search(path):
            continue
        path = _disk_path(path)  # Remove Windows extended-length prefixes for players.
        # M3U has no portable chapter offsets. Play a run of chapters once.
        if item.get('cue') and previous_cue == path:
            continue
        previous_cue = path if item.get('cue') else None
        title = _export_text(entry.get('title')) or _export_text(Path(path).stem)
        artist = _export_text(entry.get('artist'))
        label = f'{artist} - {title}' if artist else title
        duration = entry.get('duration')
        seconds = round(duration) if type(duration) in (int, float) and 0 < duration < math.inf else -1
        data.extend(f'#EXTINF:{seconds},{label}\r\n'.encode('utf-8', errors='replace'))
        data.extend(path.encode('utf-8') + b'\r\n')
        if len(data) > MAX_PLAYLIST_BYTES:
            raise ValueError(TOO_LARGE)
        exported += 1
    if not exported:
        raise ValueError('No local tracks are available to export.')
    return data, exported


def export_computer_playlist(body, paths, folders):
    try:
        data, exported = _computer_data(body, folders)
    except ValueError as error:
        raise ApiError(400, 'INVALID_PLAYLIST_EXPORT', str(error)) from error
    name = sanitize_filename(_export_text(body['name'], 80), 'm3u8')
    final = _save_playlist(paths, name, 'm3u8', data)
    return {'filename': final.name, 'path': str(final), 'exported': exported, 'skipped': len(body['items']) - exported}


def _save_playlist(paths, name, kind, data):
    stem = name[:-len(kind) - 1]
    temporary = None
    try:
        root = _validated_download_root(paths)
        root.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=root, prefix='.playlist-', suffix='.partial', delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        for attempt in range(1, 101):
            suffix = '' if attempt == 1 else f' - {attempt}'
            final = root / f'{stem}{suffix}.{kind}'
            try:
                _publish(temporary, final)
            except FileExistsError:
                continue
            return final
        raise ApiError(409, 'PLAYLIST_EXPORT_NAME_COLLISION', 'Too many copies of this export. Choose a different view.')
    except DownloadError as error:
        raise ApiError(409, 'UNSAFE_DOWNLOAD_ROOT', str(error)) from error
    except OSError as error:
        raise ApiError(500, 'PLAYLIST_EXPORT_FAILED', 'Could not save the playlist in Downloads.', retryable=True) from error
    finally:
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass
