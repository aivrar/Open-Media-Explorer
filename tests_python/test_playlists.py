from __future__ import annotations

import json
import unittest
import tempfile
from types import SimpleNamespace
from pathlib import Path
from unittest import mock

from worldmedia_playlist_tables import clean_export_station, export_station_lines, read_csv_playlist, read_json_playlist
from worldmedia_playlists import xspf_to_m3u, MAX_IMPORT_CHANNELS, MAX_PLAYLIST_BYTES, PlaylistStore, parse_playlist
from worldmedia_catalog import BoundedFetcher
from worldmedia_media import SafeConnector
from worldmedia_security import ApiError
from worldmedia_runtime import PROFILE_TRANSFER_MAX_BYTES, load_profile_transfer

SIMPLE = '#EXTM3U\n#EXTINF:-1,Music\nhttps://example.org/live\n'


class PlaylistTests(unittest.TestCase):
    def link_store(self, fetcher=None):
        store = PlaylistStore(Path('unused.json'), fetcher=fetcher)
        records = []
        store._read = lambda: records.copy()
        store._save = lambda entries: records.__setitem__(slice(None), entries)
        return store, records

    def test_direct_link_saves_without_fetching_and_preserves_stable_identity(self):
        fetcher = mock.Mock()
        store, records = self.link_store(fetcher)
        payload = {'url': 'https://example.org/live.m3u8?token=private', 'name': 'My TV', 'kind': 'stream', 'default_type': 'tv'}
        first = store.import_link(payload)
        item = first['playlist']['items'][0]
        self.assertEqual(item['title'], 'My TV')
        self.assertEqual(item['stream_kind'], 'hls')
        self.assertEqual(first['kind'], 'stream')
        payload['name'] = 'Renamed TV'
        second = store.import_link(payload)
        self.assertTrue(second['replaced'])
        self.assertEqual(item['id'], second['playlist']['items'][0]['id'])
        self.assertEqual(len(records), 1)
        fetcher.fetch.assert_not_called()

    def test_trailing_next_line_matches_existing_playlist(self):
        url = 'https://example.org/list.m3u'
        fetcher = mock.Mock()
        fetcher.fetch.return_value = SimpleNamespace(data=SIMPLE.encode(), url=url)
        store, records = self.link_store(fetcher)
        payload = {'url': url, 'name': 'My list', 'kind': 'playlist', 'default_type': 'tv'}
        original = store.import_link(payload)
        replacement = store.import_link({**payload, 'url': payload['url'] + '?\u0085'})
        self.assertTrue(replacement['replaced'])
        self.assertEqual(replacement['playlist']['id'], original['playlist']['id'])
        self.assertEqual(len(records), 1)

    def test_generated_m3u_omits_logos_with_format_marks(self):
        url = 'https://example.org/live'
        for mark in '\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\x85\u2028\u2029':
            for logo in (f'https://example.org/a{mark}.png', f'logo.png{mark}'):
                station = {'url': url, 'type': 'tv', 'logo': logo}
                track = f'<track><location>{url}</location><image>{logo}</image></track>'
                for source, text in (
                    ('xspf', xspf_to_m3u(f'<playlist><trackList>{track}</trackList></playlist>')),
                    ('json', read_json_playlist(json.dumps([station])).text),
                    ('csv', read_csv_playlist(f'url,logo\n{url},{logo}\n').text),
                    ('export', '\n'.join(export_station_lines(clean_export_station(station)))),
                ):
                    with self.subTest(source=source, logo=ascii(logo)):
                        self.assertIn(url, text.splitlines())
                        self.assertNotIn('tvg-logo=', text)
                        self.assertNotIn(mark, text)

    def test_link_name_is_one_clean_m3u_label(self):
        store, records = self.link_store()
        name = 'One\u200e\u0085\u2028\u061c\u200f\u2029\u009fFM'
        for kind in ('auto', 'radio'):
            payload = {'url': 'https://example.org/live', 'name': name, 'kind': 'stream', 'default_type': kind}
            playlist = store.import_link(payload)['playlist']
            self.assertEqual(playlist['name'], 'OneFM')
            self.assertEqual([item['title'] for item in playlist['items']], ['OneFM'])
            lines = records[0]['text'].splitlines()
            self.assertEqual(len(lines), 3)
            self.assertTrue(lines[1].endswith(',OneFM'))
            self.assertTrue(store.import_link({**payload, 'url': payload['url'] + '?#now'})['replaced'])

    def test_link_default_name_does_not_display_url_tokens(self):
        store, _ = self.link_store()
        saved = store.import_link({'url': 'https://radio.example.org/private-key?token=secret', 'name': '', 'kind': 'stream', 'default_type': 'radio'})
        self.assertEqual(saved['playlist']['name'], 'radio.example.org')
        self.assertEqual(saved['playlist']['items'][0]['type'], 'radio')
        self.assertNotIn('secret', saved['playlist']['id'])

    def test_remote_list_resolves_relative_streams_and_logos_against_final_url(self):
        fetcher = mock.Mock()
        fetcher.fetch.return_value = SimpleNamespace(data=b'#EXTM3U\n#EXTINF:-1 tvg-logo="../logo.png",Channel\nstreams/live.ts\n', url='https://cdn.example.org/lists/current.m3u')
        store, records = self.link_store(fetcher)
        saved = store.import_link({'url': 'https://example.org/playlist', 'name': 'My list', 'kind': 'playlist', 'default_type': 'tv'})
        item = saved['playlist']['items'][0]
        self.assertEqual(item['stream_url'], 'https://cdn.example.org/lists/streams/live.ts')
        self.assertEqual(item['_extra']['artworkUrl'], 'https://cdn.example.org/logo.png')
        self.assertEqual(store.list()[0]['items'][0]['stream_url'], item['stream_url'])
        self.assertEqual(records[0]['base_url'], 'https://cdn.example.org/lists/current.m3u')
        self.assertEqual(fetcher.fetch.call_args.kwargs['max_decoded'], MAX_PLAYLIST_BYTES)

    def test_file_and_online_wrappers_expand_one_level_with_child_base(self):
        text = '#EXTM3U\nhttps://example.org/channels.m3u?key=1\n'
        child = SimpleNamespace(
            data=b'#EXTM3U\n#EXTINF:-1 tvg-logo="../logo.png",News\nnews.m3u\n#EXTINF:-1,Radio\nfm.mp3\n',
            url='https://cdn.example.org/lists/all.m3u',
        )
        for online in (False, True):
            with self.subTest(online=online):
                fetcher = mock.Mock()
                store, records = self.link_store(fetcher)
                if online:
                    fetcher.fetch.side_effect = [SimpleNamespace(data=text.encode(), url='https://example.org/root'), child]
                    answer = store.import_link({'url': 'https://example.org/root', 'name': '', 'kind': 'playlist', 'default_type': 'auto'})
                else:
                    fetcher.fetch.return_value = child
                    answer = store.import_file({'name': 'wrapper.m3u', 'text': text, 'default_type': 'auto'})
                playlist = answer['playlist']
                self.assertEqual(playlist['linked_playlists'], 1)
                self.assertEqual(playlist['linked_failed'], 0)
                self.assertEqual(playlist['default_type'], 'radio')
                self.assertEqual([item['title'] for item in playlist['items']], ['News', 'Radio'])
                self.assertEqual(playlist['items'][0]['stream_url'], 'https://cdn.example.org/lists/news.m3u')
                self.assertEqual(playlist['items'][0]['_extra']['artworkUrl'], 'https://cdn.example.org/logo.png')
                self.assertEqual(PlaylistStore._entries(json.dumps({'version': 1, 'playlists': records})), records)
                self.assertEqual(store.list()[0]['items'], playlist['items'])
                self.assertEqual(fetcher.fetch.call_count, 2 if online else 1)

    def test_hls_manifests_and_failed_fetch_keep_original_entries(self):
        text = '#EXTM3U\n#EXTINF:-1,Station\nhttps://example.org/stream.m3u8\n'
        for data in (b'#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1280000\nstream.m3u8',
                     b'#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nsegment.ts',
                     b'<html>Unavailable</html>', None):
            with self.subTest(data=data):
                fetcher = mock.Mock()
                if data is None:
                    fetcher.fetch.side_effect = TimeoutError()
                else:
                    fetcher.fetch.return_value = SimpleNamespace(data=data, url='https://example.org/stream.m3u8')
                store, _ = self.link_store(fetcher)
                playlist = store.import_file({'name': 'list', 'text': text, 'default_type': 'tv'})['playlist']
                self.assertEqual(playlist['items'], parse_playlist(text)['items'])
                self.assertEqual(playlist['linked_playlists'], 0)
                self.assertEqual(playlist['linked_failed'], int(data is None or data.startswith(b'<')))

    def test_only_first_four_m3u_candidates_and_no_fetch_for_normal_stream_lists(self):
        fetcher = mock.Mock()
        fetcher.fetch.side_effect = TimeoutError()
        store, _ = self.link_store(fetcher)
        for extension, calls in [('m3u', 4), ('m3u8', 0), ('ts', 0)]:
            fetcher.reset_mock()
            urls = [f'https://example.org/{i}.{extension}?key=1' for i in range(5)]
            text = '#EXTM3U\n' + '\n'.join(urls)
            playlist = store.import_file({'name': 'list', 'text': text, 'default_type': 'tv'})['playlist']
            self.assertEqual([call.args[0] for call in fetcher.fetch.call_args_list], urls[:calls])
            self.assertEqual(playlist['items'], parse_playlist(text)['items'])

    def test_import_caps_result_count_and_aggregate_bytes(self):
        text = '#EXTM3U\nhttps://example.org/one.m3u\nhttps://example.org/two.m3u\nhttps://example.org/three.m3u\n'
        child = '#EXTM3U\n' + ''.join(f'#EXTINF:-1,Channel {i}\n{i}.mp3\n' for i in range(MAX_IMPORT_CHANNELS + 2))
        fetcher = mock.Mock()
        store, _ = self.link_store(fetcher)
        fetcher.fetch.side_effect = [
            SimpleNamespace(data=child.encode(), url='https://example.org/one.m3u'),
            ApiError(502, 'CATALOG_BODY_TOO_LARGE', 'Too large'),
        ]
        playlist = store.import_file({'name': 'list', 'text': text, 'default_type': 'tv'})['playlist']
        self.assertEqual(len(playlist['items']), MAX_IMPORT_CHANNELS)
        self.assertEqual(len(store.list()[0]['items']), MAX_IMPORT_CHANNELS)
        self.assertEqual(playlist['truncated'], 4)
        self.assertEqual(playlist['linked_byte_limited'], 2)
        self.assertEqual(fetcher.fetch.call_count, 2)
        for call, remaining in zip(fetcher.fetch.call_args_list, [MAX_PLAYLIST_BYTES - len(text),
                                                                  MAX_PLAYLIST_BYTES - len(text) - len(child)]):
            self.assertEqual(call.kwargs['max_decoded'], remaining)
            self.assertEqual(call.kwargs['max_compressed'], remaining)

    def test_partial_failed_fetch_still_uses_the_shared_byte_budget(self):
        text = '#EXTM3U\nhttps://example.org/one.m3u\nhttps://example.org/two.m3u\n'
        response = SimpleNamespace(
            status=200,
            getheader=lambda name, default='': 'text/plain' if name == 'Content-Type' else default,
        )

        def stalled(*, cancel):
            yield b'x' * 100
            raise TimeoutError()

        upstream = SimpleNamespace(response=response, url='https://example.org/list', iter_chunks=stalled, close=lambda: None)
        connector = mock.Mock()
        connector.open.return_value = upstream
        fetcher = BoundedFetcher(connector)
        store, _ = self.link_store(fetcher)
        with mock.patch.object(fetcher, 'fetch', wraps=fetcher.fetch) as fetch:
            answer = store.import_file({'name': 'wrapper', 'text': text, 'default_type': 'tv'})['playlist']
        self.assertEqual(answer['linked_failed'], 2)
        self.assertEqual(answer['items'], parse_playlist(text)['items'])
        self.assertEqual([call.kwargs['max_decoded'] for call in fetch.call_args_list],
                         [MAX_PLAYLIST_BYTES - len(text), MAX_PLAYLIST_BYTES - len(text) - 100])

    def test_bad_link_and_remote_failures_do_not_change_existing_lists(self):
        fetcher = mock.Mock()
        store, records = self.link_store(fetcher)
        store.import_file({'name': 'Keep.m3u', 'text': SIMPLE, 'default_type': 'tv'})
        prior = records.copy()
        for url in ['file:///c:/x', 'javascript:alert(1)', 'http://127.0.0.1/a', 'http://[::1]/a', 'https://name:pass@example.org/a', 'https://example.org/a\nb']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                store.import_link({'url': url, 'name': '', 'kind': 'playlist', 'default_type': 'tv'})
        fetcher.fetch.assert_not_called()
        payload = {'url': 'https://example.org/list', 'name': '', 'kind': 'playlist', 'default_type': 'tv'}
        fetcher.fetch.side_effect = TimeoutError('Timed out')
        with self.assertRaises(TimeoutError):
            store.import_link(payload)
        self.assertEqual(records, prior)
        fetcher.fetch.side_effect = None
        for body in [b'<html>Login</html>', b'#EXTM3U\n#EXT-X-TARGETDURATION:10\nhttps://example.org/segment.ts']:
            fetcher.fetch.return_value = SimpleNamespace(data=body, url=payload['url'])
            with self.assertRaises(ValueError):
                store.import_link(payload)
            self.assertEqual(records, prior)

    def test_online_fetch_rejects_hostname_resolving_to_private_address_before_connect(self):
        connector = SafeConnector(resolver=lambda _host, _port: [(2, 1, 6, '', ('127.0.0.1', 80))])
        store, records = self.link_store(BoundedFetcher(connector))
        with self.assertRaises(ApiError) as rejected:
            store.import_link({'url': 'https://example.org/channels.m3u', 'name': '', 'kind': 'playlist', 'default_type': 'tv'})
        self.assertEqual(rejected.exception.code, 'NON_GLOBAL_MEDIA_TARGET')
        self.assertEqual(records, [])

    def test_url_list_schema_reads_older_file_lists_and_rejects_bad_relative_targets(self):
        result = parse_playlist('#EXTM3U\n../ok.m3u8\n//127.0.0.1/private\nfile:///private\nhttps://example.org/a\tb\n', base_url='https://example.org/lists/test.m3u')
        self.assertEqual(result['items'][0]['stream_url'], 'https://example.org/ok.m3u8')
        self.assertEqual(result['skipped'], 3)

    def test_short_names_keep_file_and_channel_ids_and_rename_atomically(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'playlists.json'
            store = PlaylistStore(path)
            payload = {'filename': 'plex-tv-234.m3u', 'name': 'PLEX', 'text': SIMPLE, 'default_type': 'tv'}
            first = store.import_file(payload)['playlist']
            renamed = store.rename(first['id'], '  My TV  ')
            self.assertEqual((renamed['id'], renamed['items'], renamed['name']), (first['id'], first['items'], 'My TV'))
            self.assertEqual(PlaylistStore(path).list(), [renamed])
            original = path.read_bytes()
            with mock.patch('worldmedia_playlists._atomic_write_json', side_effect=OSError('Disk full')) as writer:
                with self.assertRaises(OSError):
                    store.rename(first['id'], 'Unwritten')
                writer.assert_called_once()
            self.assertEqual(path.read_bytes(), original)
            repeated = store.import_file({**payload, 'name': 'my tv'})
            self.assertTrue(repeated['replaced'])
            self.assertEqual(repeated['playlist']['id'], first['id'])
            self.assertEqual(list(path.parent.iterdir()), [path])

    def test_unnamed_links_from_one_host_receive_distinct_suggestions(self):
        store, _ = self.link_store()
        payload = {'url': 'https://example.org/one', 'kind': 'stream', 'name': '', 'default_type': 'tv'}
        self.assertEqual(store.import_link(payload)['playlist']['name'], 'example.org')
        payload['url'] = 'https://example.org/two'
        self.assertEqual(store.import_link(payload)['playlist']['name'], 'example.org (2)')
        self.assertTrue(store.import_link(payload)['replaced'])

    def test_invalid_reserved_and_conflicting_names_cannot_modify_the_store(self):
        store, records = self.link_store()
        payload = {'filename': 'one.m3u', 'name': 'My TV', 'text': SIMPLE, 'default_type': 'tv'}
        first = store.import_file(payload)['playlist']
        link = {'url': 'https://example.org/radio', 'kind': 'stream', 'name': 'Music', 'default_type': 'radio'}
        second = store.import_link(link)['playlist']
        old = records.copy()
        for value in ['', '  ', 'x' * 41, None, 123]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                store.rename(first['id'], value)
        for update in (
            lambda: store.rename(first['id'], ' music '),
            lambda: store.import_file({**payload, 'filename': 'two.m3u', 'name': ' MY TV '}),
            lambda: store.import_link({**link, 'name': 'mY Tv'}),
            lambda: store.import_file({**payload, 'name': ' Web '}),
            lambda: store.import_link({**link, 'name': 'Computer'}),
        ):
            with self.assertRaises(ApiError) as error:
                update()
            self.assertEqual((error.exception.status, error.exception.code), (409, 'PLAYLIST_NAME_CONFLICT'))
        for reserved in [' iptv-ORG ', 'Radio Browser', 'Internet Archive', 'My Playlists', 'Favorites', 'NASA']:
            with self.subTest(reserved=reserved), self.assertRaises(ApiError) as error:
                store.rename(second['id'], reserved)
            self.assertEqual(error.exception.status, 409)
        self.assertEqual(old, records)

    def test_real_portable_store_survives_reload_and_removal(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / 'playlists.json'
            saved = PlaylistStore(path).import_file({'name': 'Music.m3u', 'text': SIMPLE, 'default_type': 'radio'})
            reloaded = PlaylistStore(path).list()
            self.assertEqual(reloaded[0]['items'][0]['type'], 'radio')
            self.assertEqual(reloaded[0]['items'][0]['id'], saved['playlist']['items'][0]['id'])
            PlaylistStore(path).remove(saved['playlist']['id'])
            self.assertEqual(PlaylistStore(path).list(), [])
            self.assertEqual(list(root.iterdir()), [path])  # No abandoned atomic-write files.

    def test_extended_mixed_playlist_and_capture_headers(self):
        result = parse_playlist('''\ufeff#EXTM3U
#EXTINF:-1 tvg-name="Fallback" tvg-logo="https://example.org/logo.png" group-title="News, local" tvg-country="US",News <script>
#EXTVLCOPT:http-referrer=https://example.org/
#EXTVLCOPT:http-user-agent=Example Player
https://example.org/tv.m3u8?key=secret
#EXTINF:-1 radio="true" group-title="Music",Radio
https://example.org/audio.m3u8
#EXTINF:-1,Plain audio
https://example.org/live.mp3
''')
        tv, radio, audio = result['items']
        self.assertEqual([tv['type'], radio['type'], audio['type']], ['tv', 'radio', 'radio'])
        self.assertEqual(tv['tags'], ['News, local'])
        self.assertEqual(tv['title'], 'News <script>')  # UI uses textContent, never HTML.
        self.assertEqual(tv['capture_headers'], {'referer': 'https://example.org/', 'userAgent': 'Example Player'})
        self.assertEqual(radio['capture_headers'], {})
        self.assertEqual(tv['_extra']['artworkUrl'], 'https://example.org/logo.png')
        self.assertEqual(tv['thumbnail'], '')  # Never render raw remote logos.
        self.assertNotIn('secret', tv['id'])
        self.assertEqual(tv['source_url'], '')

    def test_exported_title_and_url_stay_adjacent_with_all_optional_comments(self):
        station = clean_export_station({
            'name': 'One', 'type': 'tv', 'url': 'https://example.org/main',
            'group': 'The "live" station\'s group',
            'headers': {'referer': 'https://example.org/ref', 'userAgent': 'World Media'},
            'backups': ['https://example.org/first', 'https://example.org/second'],
        })
        lines = export_station_lines(station)
        self.assertTrue(lines[-2].startswith('#EXTINF:-1'))
        self.assertTrue(lines[-2].endswith(',One'))
        self.assertEqual(lines[-1], station['url'])
        self.assertEqual([s for s in lines[:-2] if s.startswith('#WORLDMEDIA-BACKUP:')], [
            '#WORLDMEDIA-BACKUP:https://example.org/first', '#WORLDMEDIA-BACKUP:https://example.org/second',
        ])
        item, = parse_playlist('\n'.join(lines))['items']
        self.assertEqual(item['capture_headers'], station['headers'])
        self.assertEqual(item['description'], station['group'])

    def test_backup_limit_counts_distinct_nonprimary_urls(self):
        for scheme, port in [('https', 443), ('http', 80)]:
            with self.subTest(scheme=scheme):
                base = f'{scheme}://example.org'
                variant = f'{scheme}://EXAMPLE.ORG.:{port}'
                urls = [variant + '/main', base + '/a', variant + '/a']
                urls += [base + '/' + suffix for suffix in 'bcdef']
                lines = ['#WORLDMEDIA-BACKUP:' + url for url in urls] + [base + '/main']
                item, = parse_playlist('\n'.join(lines))['items']
                self.assertEqual(item['_extra']['backupStreamUrls'], [base + '/' + c for c in 'abcde'])

    def test_user_agent_requires_printable_ascii_in_either_layout(self):
        for value in ['Player\u202etest', 'Player\u2603', 'Caf\u00e9', 'Player\u00a0', '\u00a0Player', '']:
            for before in [True, False]:
                with self.subTest(value=value, before=before):
                    option = '#EXTVLCOPT:http-user-agent=' + value
                    title = '#EXTINF:-1,Station'
                    lines = [option, title] if before else [title, option]
                    item, = parse_playlist('\n'.join(lines + ['https://example.org/live']))['items']
                    self.assertEqual(item['capture_headers'], {})

    def test_backup_comments_belong_to_one_entry_in_either_layout(self):
        text = """#EXTM3U
#WORLDMEDIA-BACKUP:https://example.org/pre
#EXTINF:-1,New
https://example.org/one
#EXTINF:-1,Legacy
#WORLDMEDIA-BACKUP:https://example.org/post
https://example.org/two
#WORLDMEDIA-BACKUP:https://example.org/skipped
#EXTINF:-1,Private
http://127.0.0.1/private
https://example.org/bare
#EXTINF:-1,
#WORLDMEDIA-BACKUP:https://example.org/orphan
#EXTINF:-1,No backup
https://example.org/three
#EXTINF:-1,Legacy
#WORLDMEDIA-BACKUP:https://example.org/duplicate
https://example.org/two
https://example.org/four"""
        result = parse_playlist(text)
        self.assertEqual((result['skipped'], result['duplicates']), (1, 1))
        self.assertEqual([i['_extra'].get('backupStreamUrls', []) for i in result['items']], [
            ['https://example.org/pre'], ['https://example.org/post'], [], [], [],
        ])

    def test_linked_list_consumes_parent_metadata_and_its_own_trailing_tags(self):
        text = """#WORLDMEDIA-BACKUP:https://example.org/parent
https://example.org/list.m3u
#WORLDMEDIA-BACKUP:https://example.org/next
#EXTINF:-1,Next
https://example.org/main"""
        child = """https://example.org/bare
#WORLDMEDIA-BACKUP:https://example.org/orphan"""
        items = parse_playlist(text, linked={'1': {'text': child, 'base_url': ''}})['items']
        self.assertEqual([i['_extra'].get('backupStreamUrls', []) for i in items], [[], ['https://example.org/next']])

    def test_unsafe_entries_skipped_without_inheriting_metadata(self):
        result = parse_playlist(SIMPLE + '''#EXTINF:-1,Unsafe
file:///c:/private.mp3
javascript:alert(1)
http://127.0.0.1/private
http://[::1]/private
http://10.0.0.1/private
http://localhost/private
https://name:pass@example.org/private
../relative.ts
https://example.org/live|User-Agent=unsupported
https://example.org/other
''')
        self.assertEqual(result['skipped'], 9)
        self.assertEqual(len(result['items']), 2)
        self.assertEqual(result['items'][1]['title'], 'Channel 2')

    def test_hls_segment_and_master_manifests_are_not_channel_lists(self):
        for tag in ['#EXT-X-TARGETDURATION:10', '#EXT-X-STREAM-INF:BANDWIDTH=1234', '#EXT-X-ENDLIST']:
            with self.subTest(tag=tag), self.assertRaisesRegex(ValueError, 'playback manifest'):
                parse_playlist(SIMPLE + tag)

    def test_deduplication_and_stable_ids(self):
        first = parse_playlist(SIMPLE)['items'][0]
        duplicate = parse_playlist(SIMPLE + SIMPLE)
        self.assertEqual(duplicate['duplicates'], 1)
        changed = parse_playlist(SIMPLE.replace('Music', 'Renamed'))['items'][0]
        self.assertEqual(first['id'], changed['id'])
        self.assertNotEqual(first['id'], parse_playlist(SIMPLE, 'radio')['items'][0]['id'])

    def test_default_type_extgrp_and_unquoted_attributes(self):
        result = parse_playlist('#EXTM3U\n#EXTINF:-1 radio=false tvg-name=Name,\n#EXTGRP:Talk\nhttps://example.org/live.mpd', 'radio')
        item = result['items'][0]
        self.assertEqual(item['type'], 'tv')
        self.assertEqual(item['stream_kind'], 'dash')
        self.assertEqual(item['title'], 'Name')
        self.assertEqual(item['tags'], ['Talk'])

    def test_invalid_input_is_rejected_not_silently_truncated(self):
        for text, kind in [('', 'tv'), (None, 'tv'), ('#EXTM3U', 'tv'), (SIMPLE, []), (SIMPLE, 'video'), ('x' * (MAX_PLAYLIST_BYTES + 1), 'tv')]:
            with self.subTest(kind=kind), self.assertRaises(ValueError):
                parse_playlist(text, kind)

    def test_store_replace_remove_and_failed_write(self):
        store = PlaylistStore(Path('unused-playlists.json'))
        records = []
        def save(_path, data):
            records[:] = data['playlists']
        with mock.patch.object(store, '_read', side_effect=lambda: records.copy()), mock.patch('worldmedia_playlists._atomic_write_json', side_effect=save) as writer:
            result = store.import_file({'name': 'Music.m3u', 'text': SIMPLE, 'default_type': 'tv'})
            self.assertFalse(result['replaced'])
            again = store.import_file({'name': 'music.m3u', 'text': SIMPLE.replace('Music', 'New name'), 'default_type': 'tv'})
            self.assertTrue(again['replaced'])
            self.assertEqual(len(records), 1)
            self.assertEqual(store.list()[0]['items'][0]['title'], 'New name')
            writer.side_effect = OSError('Disk full')
            with self.assertRaises(OSError):
                store.remove(again['playlist']['id'])
            self.assertEqual(len(records), 1)
            writer.side_effect = save
            store.remove(again['playlist']['id'])
            self.assertEqual(records, [])

    def test_corrupt_saved_store_cannot_be_overwritten(self):
        path = mock.Mock()
        path.exists.return_value = True
        path.stat.return_value.st_size = 50
        path.read_text.return_value = '{invalid'
        store = PlaylistStore(path)
        with mock.patch('worldmedia_playlists._atomic_write_json') as writer:
            with self.assertRaisesRegex(ValueError, 'has not been changed'):
                store.import_file({'name': 'test.m3u', 'text': SIMPLE, 'default_type': 'tv'})
            writer.assert_not_called()

    def test_escaped_profile_backup_is_not_rejected_as_oversized_on_load(self):
        values = {'worldmedia.favorites.v1': '\x00' * (PROFILE_TRANSFER_MAX_BYTES // 2)}
        raw = json.dumps({'version': 1, 'values': values})
        self.assertGreater(len(raw), PROFILE_TRANSFER_MAX_BYTES)
        path = mock.Mock()
        path.is_file.return_value = True
        path.stat.return_value.st_size = len(raw)
        path.read_text.return_value = raw
        with mock.patch('worldmedia_runtime.profile_transfer_path', return_value=path):
            self.assertEqual(load_profile_transfer(), values)


if __name__ == '__main__':
    unittest.main()
