from __future__ import annotations

import json
import tempfile
import unittest
from http import HTTPStatus
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import worldmedia_routes_catalog as routes_catalog
from worldmedia_playlists import (
    DEFAULT_ONLINE_REFRESH_MODE,
    PlaylistStore,
    normalize_online_playlist_url,
)
from worldmedia_security import ApiError


PLUTO_V1 = (
    '#EXTM3U\n'
    '#EXTINF:-1 tvg-id="ep-1" tvg-logo="https://images.pluto.tv/ep1.png" group-title="Movies",Star Movie\n'
    'https://stitcher.pluto.tv/v2/stitch/hls/episode/5f7631c8aaaa/master.m3u8?jwt=OLD_TOKEN_1\n'
    '#EXTINF:-1 tvg-id="news-24" group-title="News",News 24\n'
    'https://cdn1.example.org/old-path/news.m3u8?token=OLD_TOKEN_2\n'
    '#EXTINF:-1 group-title="Comedy",Classic Comedy\n'
    'https://cdn1.example.org/comedy/v1.m3u8?sig=OLD_SIG\n'
    '#EXTINF:-1 group-title="Docs",Steady Doc\n'
    'https://cdn1.example.org/docs/steady.m3u8\n'
    '#EXTINF:-1 group-title="Sports",Removed Channel\n'
    'https://stitcher.pluto.tv/v2/stitch/hls/episode/9999removed/master.m3u8?jwt=OLD_TOKEN_3\n'
)

PLUTO_V2 = (
    '#EXTM3U\n'
    '#EXTINF:-1 tvg-id="ep-1" tvg-logo="https://images.pluto.tv/ep1-hd.png" group-title="Movies",Star Movie\n'
    'https://stitcher.pluto.tv/v2/stitch/hls/episode/5f7631c8aaaa/master.m3u8?jwt=NEW_TOKEN_1\n'
    '#EXTINF:-1 tvg-id="news-24" group-title="News",News 24 HD\n'
    'https://cdn2.example.org/new-path/news.m3u8?token=NEW_TOKEN_2\n'
    '#EXTINF:-1 group-title="Comedy",Classic Comedy\n'
    'https://cdn2.example.org/comedy/v2.m3u8?sig=NEW_SIG\n'
    '#EXTINF:-1 group-title="Docs",Steady Doc\n'
    'https://cdn1.example.org/docs/steady.m3u8\n'
    '#EXTINF:-1 tvg-id="ep-new" group-title="Sci-Fi",Brand New Show\n'
    'https://stitcher.pluto.tv/v2/stitch/hls/episode/7777newshow/master.m3u8?jwt=NEW_TOKEN_4\n'
)

PLUTO_V3 = PLUTO_V2.replace('NEW_TOKEN_1', 'THIRD_TOKEN_1')


class DynamicPlaylistTests(unittest.TestCase):
    def test_github_blob_and_gist_url_normalization_and_safety(self):
        self.assertEqual(
            normalize_online_playlist_url('https://github.com/OwnerPlugins/pluto-tv-m3u/blob/main/pluto-vod-US.m3u'),
            'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u',
        )
        self.assertEqual(
            normalize_online_playlist_url('https://www.github.com/owner/repo/blob/refs/heads/main/sub/list.m3u?raw=true#L10'),
            'https://raw.githubusercontent.com/owner/repo/refs/heads/main/sub/list.m3u',
        )
        self.assertEqual(
            normalize_online_playlist_url('https://github.com/owner/repo/raw/main/list.m3u'),
            'https://raw.githubusercontent.com/owner/repo/main/list.m3u',
        )
        self.assertEqual(
            normalize_online_playlist_url('https://gist.github.com/alice/0123456789abcdef'),
            'https://gist.githubusercontent.com/alice/0123456789abcdef/raw',
        )
        self.assertEqual(
            normalize_online_playlist_url('https://gist.github.com/alice/0123456789abcdef/raw/rev1/list.m3u'),
            'https://gist.githubusercontent.com/alice/0123456789abcdef/raw/rev1/list.m3u',
        )
        for unsafe in (
            'file:///c:/pluto.m3u',
            'http://127.0.0.1/github.com/a/b/blob/main/list.m3u',
            'http://localhost/list.m3u',
            'http://192.168.1.5/list.m3u',
            'https://user:pass@github.com/a/b/blob/main/list.m3u',
            'https://github.com/a/b/blob/main/list.m3u\nX',
        ):
            with self.subTest(unsafe=unsafe):
                self.assertEqual(normalize_online_playlist_url(unsafe), '')

    def test_online_import_stores_dynamic_metadata_and_normalizes_github_blob(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            raw_url = 'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u'
            blob_url = 'https://github.com/OwnerPlugins/pluto-tv-m3u/blob/main/pluto-vod-US.m3u'
            fetcher = mock.Mock()
            fetcher.fetch.return_value = SimpleNamespace(data=PLUTO_V1.encode('utf-8'), url=raw_url)
            store = PlaylistStore(path, fetcher=fetcher)

            result = store.import_link({
                'url': blob_url,
                'name': 'Pluto VOD',
                'kind': 'playlist',
                'default_type': 'tv',
            })
            playlist = result['playlist']
            fetcher.fetch.assert_called_once()
            self.assertEqual(fetcher.fetch.call_args.args[0], raw_url)
            self.assertEqual(playlist['source_url'], raw_url)
            self.assertEqual(playlist['refresh_mode'], DEFAULT_ONLINE_REFRESH_MODE)
            self.assertRegex(playlist['refreshed_at'], r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$')

            # Re-importing the raw URL directly matches the exact same playlist ID.
            again = store.import_link({
                'url': raw_url,
                'name': 'Pluto VOD',
                'kind': 'playlist',
                'default_type': 'tv',
            })
            self.assertTrue(again['replaced'])
            self.assertEqual(again['playlist']['id'], playlist['id'])

            # Static file and direct single-stream imports do not carry dynamic metadata.
            static_file = store.import_file({'name': 'Local', 'text': PLUTO_V1, 'default_type': 'tv'})['playlist']
            self.assertNotIn('source_url', static_file)
            self.assertNotIn('refresh_mode', static_file)
            single = store.import_link({
                'url': 'https://example.org/stream.m3u8',
                'name': 'Single',
                'kind': 'stream',
                'default_type': 'tv',
            })['playlist']
            self.assertNotIn('source_url', single)
            self.assertNotIn('refresh_mode', single)

    def test_refresh_preserves_item_ids_across_token_rotations_and_reports_stats(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            raw_url = 'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u'
            fetcher = mock.Mock()
            fetcher.fetch.side_effect = [
                SimpleNamespace(data=PLUTO_V1.encode('utf-8'), url=raw_url),
                SimpleNamespace(data=PLUTO_V2.encode('utf-8'), url=raw_url),
                SimpleNamespace(data=PLUTO_V2.encode('utf-8'), url=raw_url),
                SimpleNamespace(data=PLUTO_V3.encode('utf-8'), url=raw_url),
            ]
            store = PlaylistStore(path, fetcher=fetcher)
            created = store.import_link({
                'url': 'https://github.com/OwnerPlugins/pluto-tv-m3u/blob/main/pluto-vod-US.m3u',
                'name': 'Pluto VOD',
                'kind': 'playlist',
                'default_type': 'tv',
            })['playlist']
            renamed = store.rename(created['id'], 'My Pluto TV')
            original_ids = {item['title']: item['id'] for item in renamed['items']}

            # First refresh: tokens rotate, News 24 changes path/title (matched by tvg-id),
            # Classic Comedy changes path (matched by group+title), 1 added, 1 removed.
            refreshed = store.refresh_playlist(created['id'])
            playlist = refreshed['playlist']
            stats = refreshed['stats']
            self.assertEqual(playlist['name'], 'My Pluto TV')
            self.assertEqual(playlist['id'], created['id'])
            self.assertEqual(stats, {'total': 5, 'added': 1, 'updated': 3, 'removed': 1})

            by_title = {item['title']: item for item in playlist['items']}
            self.assertEqual(by_title['Star Movie']['id'], original_ids['Star Movie'])
            self.assertIn('jwt=NEW_TOKEN_1', by_title['Star Movie']['stream_url'])
            self.assertEqual(by_title['News 24 HD']['id'], original_ids['News 24'])
            self.assertIn('token=NEW_TOKEN_2', by_title['News 24 HD']['stream_url'])
            self.assertEqual(by_title['Classic Comedy']['id'], original_ids['Classic Comedy'])
            self.assertIn('sig=NEW_SIG', by_title['Classic Comedy']['stream_url'])

            # Reload from disk: preserved IDs survive persistence and backup snapshot validation.
            reloaded = PlaylistStore(path).list()[0]
            self.assertEqual(
                {item['title']: item['id'] for item in reloaded['items']},
                {item['title']: item['id'] for item in playlist['items']},
            )
            _, entries = store.backup_snapshot(lambda p: p.read_bytes())
            self.assertIsNotNone(entries)
            self.assertEqual(len(entries), 1)

            # Second refresh with identical content: already up to date.
            noop = store.refresh_playlist(created['id'])
            self.assertEqual(noop['stats'], {'total': 5, 'added': 0, 'updated': 0, 'removed': 0})

            # Third refresh: another token rotation still keeps the original first-import ID.
            third = store.refresh_playlist(created['id'])
            third_by_title = {item['title']: item for item in third['playlist']['items']}
            self.assertEqual(third_by_title['Star Movie']['id'], original_ids['Star Movie'])
            self.assertIn('jwt=THIRD_TOKEN_1', third_by_title['Star Movie']['stream_url'])
            self.assertEqual(third['stats'], {'total': 5, 'added': 0, 'updated': 1, 'removed': 0})

    def test_failed_refresh_preserves_existing_items_and_records_error(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            url = 'https://example.org/live.m3u'
            fetcher = mock.Mock()
            fetcher.fetch.return_value = SimpleNamespace(data=PLUTO_V1.encode('utf-8'), url=url)
            store = PlaylistStore(path, fetcher=fetcher)
            created = store.import_link({
                'url': url,
                'name': 'Live List',
                'kind': 'playlist',
                'default_type': 'tv',
            })['playlist']

            fetcher.fetch.side_effect = TimeoutError('Connection timed out')
            with self.assertRaises(TimeoutError):
                store.refresh_playlist(created['id'])
            after_timeout = store.list()[0]
            self.assertEqual(after_timeout['items'], created['items'])
            self.assertIn('timed out', after_timeout['last_refresh_error'].lower())

            # Invalid HTML body also preserves previous items intact.
            fetcher.fetch.side_effect = None
            fetcher.fetch.return_value = SimpleNamespace(data=b'<html>Maintenance</html>', url=url)
            with self.assertRaises(ValueError):
                store.refresh_playlist(created['id'])
            after_html = store.list()[0]
            self.assertEqual(after_html['items'], created['items'])
            self.assertTrue(after_html['last_refresh_error'])

            # Subsequent healthy refresh clears last_refresh_error.
            fetcher.fetch.return_value = SimpleNamespace(data=PLUTO_V2.encode('utf-8'), url=url)
            recovered = store.refresh_playlist(created['id'])['playlist']
            self.assertNotIn('last_refresh_error', recovered)
            self.assertEqual(len(recovered['items']), 5)

    def test_update_refresh_settings_persists_and_validates(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            url = 'https://example.org/channels.m3u'
            fetcher = mock.Mock()
            fetcher.fetch.return_value = SimpleNamespace(data=PLUTO_V1.encode('utf-8'), url=url)
            store = PlaylistStore(path, fetcher=fetcher)
            created = store.import_link({
                'url': url,
                'name': 'Channels',
                'kind': 'playlist',
                'default_type': 'tv',
            })['playlist']
            static = store.import_file({'name': 'Static', 'text': PLUTO_V1, 'default_type': 'tv'})['playlist']

            for mode in ('manual', '6h', '24h', 'launch'):
                updated = store.update_refresh_settings({'id': created['id'], 'refresh_mode': mode})
                self.assertEqual(updated['refresh_mode'], mode)
            self.assertEqual(PlaylistStore(path).list()[0]['refresh_mode'], 'launch')

            # Updating source_url normalizes GitHub /blob/ links.
            updated_url = store.update_refresh_settings({
                'id': created['id'],
                'source_url': 'https://github.com/OwnerPlugins/pluto-tv-m3u/blob/main/pluto-vod-US.m3u',
            })
            self.assertEqual(
                updated_url['source_url'],
                'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u',
            )

            with self.assertRaises(ValueError):
                store.update_refresh_settings({'id': created['id'], 'refresh_mode': 'hourly'})
            with self.assertRaises(ValueError):
                store.update_refresh_settings({'id': created['id'], 'source_url': 'http://127.0.0.1/local.m3u'})
            with self.assertRaises(ValueError):
                store.update_refresh_settings({'id': static['id'], 'refresh_mode': '24h'})
            with self.assertRaises(ValueError):
                store.refresh_playlist(static['id'])

    def test_catalog_routes_handle_refresh_and_refresh_settings(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            url = 'https://example.org/channels.m3u'
            fetcher = mock.Mock()
            fetcher.fetch.side_effect = [
                SimpleNamespace(data=PLUTO_V1.encode('utf-8'), url=url),
                SimpleNamespace(data=PLUTO_V2.encode('utf-8'), url=url),
            ]
            store = PlaylistStore(path, fetcher=fetcher)
            created = store.import_link({
                'url': url,
                'name': 'Channels',
                'kind': 'playlist',
                'default_type': 'tv',
            })['playlist']

            responses = []
            handler = SimpleNamespace(
                _send_api_success=lambda data, status=HTTPStatus.OK: responses.append((status, data)),
                log_message=lambda *args, **kwargs: None,
            )
            server = SimpleNamespace(PLAYLIST_STORE=store, ROUTE_NOT_HANDLED=object())

            for route in ('/api/v1/playlists/refresh', '/api/v1/playlists/refresh-settings'):
                with self.assertRaises(ApiError) as err:
                    routes_catalog.handle_get(handler, server, route, '')
                self.assertEqual(err.exception.status, HTTPStatus.METHOD_NOT_ALLOWED)

            routes_catalog.handle_post(handler, server, '/api/v1/playlists/refresh', {'id': created['id']})
            self.assertEqual(responses[-1][0], HTTPStatus.OK)
            self.assertEqual(responses[-1][1]['stats']['updated'], 3)

            routes_catalog.handle_post(
                handler, server, '/api/v1/playlists/refresh-settings',
                {'id': created['id'], 'refresh_mode': '6h'},
            )
            self.assertEqual(responses[-1][1]['playlist']['refresh_mode'], '6h')


if __name__ == '__main__':
    unittest.main()
