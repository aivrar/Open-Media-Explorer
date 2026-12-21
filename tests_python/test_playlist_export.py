import json
import os
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from worldmedia_computer import ComputerFolders
from worldmedia_playlist_export import export_computer_playlist, export_library_playlist
from worldmedia_routes_computer import handle_post
from worldmedia_playlists import BACKUP_STREAM_TAG, PlaylistStore
from worldmedia_runtime import get_runtime_paths, runtime_status
from worldmedia_security import ApiError

NOW = datetime(2026, 11, 25)


class ComputerExportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.paths = get_runtime_paths(portable=root, state=root)
        self.folders = ComputerFolders(root / 'folders.json')
        music = root / 'Music'
        music.mkdir()
        folder = self.folders.add(str(music))
        self.song = music / 'Caf\u00e9 \u2603.flac'
        self.song.write_bytes(b'audio')
        self.ref = 'a' * 24
        self.entry = {'folder': folder['id'], 'rel': self.song.name, 'artist': 'Bj\u00f6rk\x00',
                      'title': 'Intro\r\n#EXTINF:0,\u6771\u2028end\x7f', 'duration': 180.6}
        self.folders.library.load()
        self.folders.library._items[self.ref] = self.entry
        self.body = {'name': 'Caf\u00e9', 'items': [{'ref': self.ref}]}

    def export(self):
        return export_computer_playlist(self.body, self.paths, self.folders)

    def test_route_uses_library_paths_utf8_atomic_publish_and_collision_names(self):
        server = SimpleNamespace(RUNTIME_PATHS=self.paths, COMPUTER_FOLDERS=self.folders)
        handler = SimpleNamespace(_send_api_success=lambda result: result)
        chapter = {'ref': self.ref, 'cue': True}
        self.body['items'] = [chapter, chapter, {'ref': 'dropped:session'}, {'ref': 'b' * 24}]
        with mock.patch('worldmedia_playlist_export.os.fsync', wraps=os.fsync) as sync:
            result = handle_post(handler, server, '/api/v1/computer/playlist/export', self.body)
            sync.assert_called_once()
        first = self.paths.downloads_root / 'Caf\u00e9.m3u8'
        self.assertEqual(result, {'filename': first.name, 'path': str(first), 'exported': 1, 'skipped': 3})
        expected = f'#EXTM3U\r\n#EXTINF:181,Bj\u00f6rk - Intro  #EXTINF:0,\u6771 end\r\n{self.song}\r\n'
        self.assertEqual(first.read_bytes(), expected.encode('utf-8'))
        self.body['items'] = [{'ref': self.ref}] * 2
        self.entry.pop('duration')
        self.entry.pop('artist')
        second = self.export()
        self.assertEqual(second['filename'], 'Caf\u00e9 - 2.m3u8')
        self.assertEqual(Path(second['path']).read_bytes().count(b'#EXTINF:-1,Intro'), 2)
        self.assertEqual(first.read_bytes(), expected.encode('utf-8'))
        self.assertEqual(len(list(first.parent.iterdir())), 2)

    def test_no_arbitrary_paths_empty_exports_or_control_characters(self):
        for item in [{'ref': self.ref, 'path': str(self.song)}, {'ref': str(self.song)},
                     {'ref': 'dropped:1'}, {'ref': self.ref, 'cue': 1}, {'ref': None}]:
            self.body['items'] = [item]
            with self.assertRaises(ApiError):
                self.export()
        self.body['items'] = [{'ref': self.ref}]
        for path in ['', 'relative.mp3', 'https://example.org/music', str(self.song) + '\r\n#EXTINF',
                     str(self.song) + '\x00', str(self.song) + '\u2028', str(self.song) + '\x01']:
            with mock.patch.object(self.folders, 'allowed_path', return_value=path), self.assertRaises(ApiError):
                self.export()
        self.entry['rel'] = '../folders.json'
        with self.assertRaises(ApiError):
            self.export()
        self.assertFalse(self.paths.downloads_root.exists())

    def test_limits_and_failed_write_leave_no_partial_export(self):
        with mock.patch('worldmedia_playlist_export.MAX_PLAYLIST_BYTES', 32), self.assertRaises(ApiError):
            self.export()
        with mock.patch('worldmedia_playlist_export.os.fsync', side_effect=OSError), self.assertRaises(ApiError):
            self.export()
        self.body['items'] *= 50001
        with self.assertRaises(ApiError):
            self.export()
        self.assertEqual(list(self.paths.downloads_root.iterdir()), [])

    def test_indexed_file_replaced_by_a_junction_cannot_escape_the_library(self):
        try:
            from _winapi import CreateJunction
        except ImportError:
            self.skipTest('Junctions are a Windows feature.')
        outside = self.song.parent.with_name('Outside')
        outside.mkdir()
        (outside / 'outside.flac').write_bytes(b'audio')
        CreateJunction(str(outside), str(self.song.parent / 'Junction'))
        self.entry['rel'] = 'Junction/outside.flac'
        with self.assertRaisesRegex(ApiError, 'No local tracks'):
            self.export()
        self.assertFalse(self.paths.downloads_root.exists())

    def test_unknown_durations_and_unicode_playlist_labels(self):
        self.body['name'] = 'Mix \U0001f3b5 \u65e5\u672c'
        self.entry['artist'] = 'Bj\u00f6rk'
        self.entry['title'] = '\u201c\u65e5\u672c\u201d \U0001f3b5'
        for invalid in (-3, True, float('nan'), float('inf'), float('-inf')):
            self.entry['duration'] = invalid
            result = self.export()
            self.assertTrue(result['filename'].startswith(self.body['name']))
            self.assertIn('#EXTINF:-1,Bj\u00f6rk - \u201c\u65e5\u672c\u201d \U0001f3b5',
                          Path(result['path']).read_text(encoding='utf-8'))


class PlaylistExportTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name)
        self.paths = get_runtime_paths(portable=root, state=root)
        self.store = PlaylistStore(root / 'playlists.json')
        self.channels = [
            {'name': 'TV: Caf\u00e9, "live"', 'type': 'tv', 'group': 'News "Today" & Today\'s',
             'url': 'https://tv.example.org/edited', 'kind': 'hls', 'delivery': 'live',
             'logo': 'https://img.example.org/tv.png?x=1&y=2',
             'backups': ['https://tv.example.org/a.m3u8', 'https://tv.example.org/b.m3u8'],
             'country': 'MX', 'language': 'es', 'headers': {'referer': 'https://tv.example.org/watch'}},
            {'name': 'Radio', 'type': 'radio', 'group': 'Music', 'url': 'https://radio.example.org/live'},
            {'name': 'Audio', 'type': 'audio', 'group': 'Podcasts', 'delivery': 'on-demand',
             'url': 'https://media.example.org/audio.mp3'},
            {'name': 'Video', 'type': 'video', 'group': 'Shows', 'delivery': 'on-demand', 'content_rating': 'explicit',
             'url': 'https://media.example.org/video.mp4'},
        ]
        self.body = {'collection': 'Favorites', 'type': 'All', 'stations': self.channels}

    def test_both_saved_formats_round_trip_through_playlist_import(self):
        imported = {}
        for kind in ('m3u8', 'json'):
            with self.subTest(kind=kind):
                answer = export_library_playlist({**self.body, 'format': kind}, self.paths, now=NOW)
                self.assertEqual(answer, {'name': f'World Media - Favorites - All - 2026-11-25.{kind}',
                                          'count': 4, 'skipped': 0})
                content = (self.paths.downloads_root / answer['name']).read_bytes().decode('utf-8')
                if kind == 'm3u8':
                    self.assertTrue(content.startswith('#EXTM3U\n'))
                    self.assertIn('tvg-name=', content)
                    self.assertIn('group-title=', content)
                    self.assertIn(f"{BACKUP_STREAM_TAG}{self.channels[0]['backups'][0]}\n", content)
                else:
                    self.assertEqual(json.loads(content)['stations'][0]['backups'], self.channels[0]['backups'])
                result = self.store.import_file({'name': answer['name'], 'text': content, 'default_type': 'auto'})
                imported[kind] = result['playlist']['items']
                for station, item in zip(self.channels, imported[kind], strict=True):
                    self.assertEqual((item['title'], item['type'], item['stream_url'], item['description']),
                                     (station['name'], station['type'], station['url'], station['group']))
                    self.assertEqual(item['delivery'], station.get('delivery', 'live'))
                    self.assertEqual(item['content_rating'], station.get('content_rating', 'unrated'))
                    self.assertEqual(item['capture_headers'], station.get('headers', {}))
                    self.assertEqual(item['_extra']['artworkUrl'], station.get('logo', ''))
                    self.assertEqual(item['_extra'].get('backupStreamUrls', []), station.get('backups', []))
                self.assertEqual(imported[kind][0]['stream_kind'], 'hls')
        self.assertEqual(imported['m3u8'], imported['json'])

    def test_repeated_exports_keep_both_files_and_duplicate_displayed_items(self):
        station = self.channels[0]
        second = {**station, 'group': 'Another category', 'backups': []}
        body = {**self.body, 'format': 'm3u8', 'type': 'TV', 'stations': [station, second]}
        first_answer = export_library_playlist(body, self.paths, now=NOW)
        other_answer = export_library_playlist(body, self.paths, now=NOW)
        self.assertEqual(first_answer['name'], 'World Media - Favorites - TV - 2026-11-25.m3u8')
        self.assertEqual(other_answer['name'], 'World Media - Favorites - TV - 2026-11-25 - 2.m3u8')
        files = sorted(self.paths.downloads_root.iterdir())
        self.assertEqual(len(files), 2)
        self.assertEqual(files[0].read_bytes(), files[1].read_bytes())
        playlist = self.store.import_file({'name': first_answer['name'], 'text': files[0].read_text(encoding='utf-8'),
                                           'default_type': 'auto'})['playlist']
        self.assertEqual([item['description'] for item in playlist['items']], [station['group'], second['group']])
        self.assertEqual(playlist['duplicates'], 0)

    def test_all_formats_skip_unresolved_favorites_and_reimport_playable_entries(self):
        pending = {'name': 'Waiting for URL', 'type': 'tv', 'url': ''}
        station = self.channels[0]
        for kind in ('m3u', 'm3u8', 'pls', 'xspf', 'json', 'csv'):
            with self.subTest(format=kind):
                body = {**self.body, 'format': kind, 'stations': [pending, station]}
                result = export_library_playlist(body, self.paths, now=NOW)
                self.assertEqual((result['count'], result['skipped']), (1, 1))
                text = (self.paths.downloads_root / result['name']).read_text(encoding='utf-8')
                self.assertNotIn(pending['name'], text)
                item, = self.store.import_file({'name': result['name'], 'text': text,
                                                'default_type': 'auto'})['playlist']['items']
                self.assertEqual((item['title'], item['stream_url']), (station['name'], station['url']))

    def test_csv_formula_prefixes_are_exported_as_text(self):
        station = {**self.channels[0], 'name': '=1+1', 'group': '@Example'}
        result = export_library_playlist({**self.body, 'format': 'csv', 'stations': [station]}, self.paths, now=NOW)
        text = (self.paths.downloads_root / result['name']).read_text(encoding='utf-8')
        self.assertIn("'=1+1,", text)
        self.assertIn(",'@Example,", text)

    def test_unimportable_addresses_are_reported_and_empty_export_creates_no_file(self):
        invalid = {**self.channels[0], 'url': 'http://localhost/stream', 'backups': []}
        body = {**self.body, 'format': 'json', 'stations': [invalid]}
        with self.assertRaisesRegex(ApiError, '1 item was left out because it had no playable stream address'):
            export_library_playlist(body, self.paths, now=NOW)
        self.assertFalse(self.paths.downloads_root.exists())
        answer = export_library_playlist({**body, 'stations': [invalid, self.channels[1]]}, self.paths, now=NOW)
        self.assertEqual((answer['count'], answer['skipped']), (1, 1))

    def test_dangling_downloads_link_cannot_create_its_target(self):
        paths = get_runtime_paths(portable=self.paths.portable_root / 'portable', state=self.paths.state_root)
        paths.portable_root.mkdir()
        target = self.paths.portable_root / 'outside'
        try:
            paths.downloads_root.symlink_to(target, target_is_directory=True)
        except (NotImplementedError, OSError) as error:
            self.skipTest(f'Directory symlinks are unavailable: {error}')
        self.assertFalse(paths.downloads_root.exists())
        self.assertTrue(paths.downloads_root.is_symlink())

        with self.assertRaises(ApiError) as caught:
            export_library_playlist({**self.body, 'format': 'json'}, paths, now=NOW)
        self.assertEqual(caught.exception.code, 'UNSAFE_DOWNLOAD_ROOT')
        self.assertFalse(runtime_status(paths)['portable_writable'])
        self.assertFalse(target.exists())

    def test_resolved_downloads_path_must_stay_inside_portable_root(self):
        paths = get_runtime_paths(portable=self.paths.portable_root / 'portable', state=self.paths.state_root)
        target = self.paths.portable_root / 'outside'
        paths = replace(paths, downloads_root=paths.portable_root / '..' / target.name)
        with self.assertRaisesRegex(ApiError, 'outside the portable root'):
            export_library_playlist({**self.body, 'format': 'json'}, paths, now=NOW)
        self.assertFalse(target.exists())
        self.assertFalse(paths.portable_root.exists())

    def test_dangling_downloads_junction_is_refused(self):
        try:
            from _winapi import CreateJunction
        except ImportError:
            self.skipTest('Junctions are a Windows feature.')
        paths = get_runtime_paths(portable=self.paths.portable_root / 'portable', state=self.paths.state_root)
        paths.portable_root.mkdir()
        target = self.paths.portable_root / 'outside'
        target.mkdir()
        CreateJunction(str(target), str(paths.downloads_root))
        target.rmdir()
        with self.assertRaises(ApiError) as caught:
            export_library_playlist({**self.body, 'format': 'json'}, paths, now=NOW)
        self.assertEqual(caught.exception.code, 'UNSAFE_DOWNLOAD_ROOT')
        self.assertFalse(target.exists())
