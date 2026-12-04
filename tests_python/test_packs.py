import base64
import http.client
import io
import json
import stat
import subprocess
import threading
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch
from urllib.parse import quote

import worldmedia_packs as packs
import worldmedia_server as server
from tests_python.test_backup import BackupTestCase, favorite
from tests_python.test_station_images import gif, png
from worldmedia_playlists import PlaylistStore
from worldmedia_runtime import save_profile_transfer
from worldmedia_station_images import StationImages


def archive(manifest=None, extra=()):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, 'w', zipfile.ZIP_DEFLATED) as out:
        out.writestr('pack.json', json.dumps({'format': 'worldmedia-pack', 'version': 1, 'name': 'Community',
                                            **(manifest or {})}))
        for key, data in extra:
            out.writestr(key, data)
    return stream.getvalue()


def playlist(name='Community', path='playlists/community.m3u8'):
    return {'name': name, 'file': path, 'default_type': 'tv'}


class PackTests(BackupTestCase):
    def setUp(self):
        super().setUp()
        self.images = StationImages(self.paths.state_root)
        self.row = favorite(id='radio:one', stream_url='https://example.org/radio')
        self.stream = '#EXTM3U\n#EXTINF:-1,One\nhttps://example.org/radio\n'

    def save_list(self, name='Community', text=None, filename='first.m3u8'):
        return self.store.import_file({'filename': filename, 'name': name, 'text': text or self.stream,
                                       'default_type': 'tv'})['playlist']

    def export(self, **body):
        return packs.export_pack({'name': 'Community', **body}, self.paths, self.store, self.images)

    def load(self, raw):
        return packs.import_pack(raw, self.store, self.images)

    def test_export_layout_filtering_profile_multigroup_and_custom_art(self):
        mixed = self.stream + '#EXTINF:-1 radio="true",Radio\nhttps://example.org/fm\n'
        saved = self.save_list(text=mixed)
        self.save_list('Other', filename='second.m3u8')
        group_data = {'version': 1, 'groups': [{'name': n, 'id': n} for n in ['News', 'Music']],
                      'assign': {'radio:one': ['Music', 'News']}}
        save_profile_transfer({
            'worldmedia.favorites.v1': json.dumps([self.row, favorite(id='tv:a', type='tv')]),
            'worldmedia.favgroups.v1': json.dumps(group_data),
            'worldmedia.favnames.v1': json.dumps({'version': 1, 'names': {'radio:one': 'My FM'}}),
        }, self.paths)
        self.images.save('One FM', png(), station_id='radio:one')
        result = self.export(media_types=['radio'], playlist_ids=[saved['id']])
        self.assertEqual(result['summary'], dict(playlists=1, favorites=1, categories=2, images=1))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual((doc['format'], doc['version']), ('worldmedia-pack', 1))
            self.assertEqual(doc['media_types'], ['radio'])
            item, = doc['favorites']
            self.assertEqual((item['custom_name'], item['categories']), ('My FM', ['Music', 'News']))
            desc, = doc['playlists']
            self.assertEqual(set(out.namelist()), {'pack.json', item['image'], desc['file']})
            self.assertEqual(out.read(item['image']), png())
            m3u = out.read(desc['file']).decode()
            self.assertIn('https://example.org/fm', m3u)
            self.assertNotIn('https://example.org/radio', m3u)
        self.assertEqual(self.export(playlist_ids=[], include_images=False, include_favorites=False)['summary'],
                         dict(playlists=0, favorites=0, categories=0, images=0))
        self.assertTrue(Path(result['path']).exists())
        self.assertEqual(len(self.download_files()), 2)

    def test_sparse_heavy_profile_exports_with_unreadable_picture(self):
        rows = [favorite(id=f'favorite:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(145)]
        self.write_profile(rows, **{packs.FAVORITE_GROUPS_KEY: '  ', 'worldmedia.stationimageowners.v1': ''})
        for item in rows[:2]:
            self.images.save(item['title'], png(), station_id=item['id'])
        self.save_list()
        self.save_list('Other', filename='second.m3u8')
        read = self.images.read
        good = read(self.images.listing()['images'][0]['id'])
        for failure in (packs.ApiError(404, 'MISSING', 'Missing'), OSError('unreadable'), ValueError('invalid')):
            with self.subTest(failure=failure), patch.object(self.images, 'read', side_effect=[failure, good]):
                result = self.export()
                self.assertEqual(result['skipped_images'], 1)
                self.assertEqual(result['summary'], dict(playlists=2, categories=0, favorites=145, images=1))
                with zipfile.ZipFile(result['path']) as out:
                    manifest = json.loads(out.read('pack.json'))
                    self.assertFalse(manifest['favorites'][0].get('image'))
                    self.assertEqual(out.read(manifest['favorites'][1]['image']), png())

    def test_export_reserves_playlist_and_manifest_before_adding_pictures(self):
        rows = [favorite(id=f'station:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(4)]
        for index, row in enumerate(rows):
            self.images.save(row['title'], png(shade=index), station_id=row['id'])
        self.save_list()
        base = Path(self.export(favorites=rows, include_images=False)['path'])
        with zipfile.ZipFile(base) as out:
            required = sum(info.file_size for info in out.infolist())
        for limit, cap, kept in [('MAX_MEMBERS', 3, 1), ('MAX_TOTAL', required + 32, 0),
                                 ('MAX_ZIP', base.stat().st_size + 32, 0)]:
            with self.subTest(limit=limit), patch.object(packs, limit, cap):
                result = self.export(favorites=rows)
                self.assertEqual(result['skipped_images'], 4 - kept)
                with zipfile.ZipFile(result['path']) as out:
                    doc = json.loads(out.read('pack.json'))
                    self.assertEqual(len(doc['favorites']), 4)
                    self.assertIn(doc['playlists'][0]['file'], out.namelist())
                    self.assertEqual(sum(bool(row.get('image')) for row in doc['favorites']), kept)
                    self.assertEqual(sum(key.startswith('images/') for key in out.namelist()), kept)

    def test_oversized_image_leaves_room_for_a_later_small_image(self):
        rows = [favorite(id=f'station:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(2)]
        small = png()
        large = png(512, 512)
        for row, data in zip(rows, (large, small)):
            self.images.save(row['title'], data, station_id=row['id'])
        base = self.export(favorites=rows, include_images=False)
        with zipfile.ZipFile(base['path']) as out:
            manifest_size = out.getinfo('pack.json').file_size
        with patch.object(packs, 'MAX_TOTAL', manifest_size + len(small) + 256):
            result = self.export(favorites=rows)
        self.assertEqual(result['skipped_images'], 1)
        self.assertEqual(result['summary']['images'], 1)
        with zipfile.ZipFile(result['path']) as out:
            first, second = json.loads(out.read('pack.json'))['favorites']
            self.assertNotIn('image', first)
            self.assertEqual(out.read(second['image']), small)

    def test_share_only_sanitized_fields_and_live_profile_override(self):
        self.write_profile([favorite(id='stale')])
        rows = [favorite(stream_url='https://example.org/play?token=SECRET'),
                favorite(stream_url='http://127.0.0.1/test'),
                favorite(id='new', title='One\u202e\nFM', backup_urls=['http://localhost/a', 'https://example.org/ok'],
                         artwork_url='https://a.example/p.jpg?key=SECRET', capture_headers={'userAgent': 'SECRET'})]
        self.save_list(text=self.stream + '#EXTINF:-1,Bad\nhttps://example.org/media?token=SECRET\n')
        result = self.export(favorites=rows, categories=['News'], favorite_names={'new': 'Latest'})
        with zipfile.ZipFile(result['path']) as out:
            self.assertNotIn(b'SECRET', b''.join(out.read(n) for n in out.namelist()))
            row, = json.loads(out.read('pack.json'))['favorites']
            self.assertEqual((row['id'], row['title'], row['custom_name']), ('new', 'One FM', 'Latest'))
            self.assertEqual(row['backup_urls'], ['https://example.org/ok'])
            self.assertFalse(row['artwork_url'])

    def test_public_parameters_and_withheld_addresses_on_export_and_import(self):
        base = 'https://example.org/fm'
        public = [base + '?format=aac', base + '?channel=123']
        withheld = [';session=private', '/pass=private', '/secret=private', '/%74oken/private',
                    '/auth/private', '/api_key/private', '/key/private', '/session/private',
                    '?token=abc', '?sig=xyz', '?custom_sig=9876543210abcdef', '?format=aac&password=p',
                    '?id=0123456789abcdef', '?id=aBcDeFgHiJkLmnop', '?id=deadbeef-face-feed-beef', '/fm;provider_signature=private']
        rows = [favorite(id='r' + str(i), stream_url=base + suffix) for i, suffix in enumerate(withheld)]
        rows += [favorite(id='promote', stream_url=base + '?sig=xyz',
                          backup_urls=[public[0], base + ';session=private', public[1]]),
                 favorite(id='public', stream_url=public[1])]
        text = ('#EXTM3U\n#EXTINF:-1,One\n#WORLDMEDIA-BACKUP:' + public[1] +
                '\n#WORLDMEDIA-BACKUP:' + base + '?token=abc\n' + base + '/pass=private\n')
        self.save_list(text=text)
        exported = self.export(favorites=rows)
        with zipfile.ZipFile(exported['path']) as out:
            doc = json.loads(out.read('pack.json'))
            bundle = b''.join(out.read(n) for n in out.namelist())
            for suffix in withheld:
                self.assertNotIn((base + suffix).encode(), bundle)
            self.assertIn(public[1].encode(), out.read(doc['playlists'][0]['file']))
        # Import independently authored, unfiltered rows and playlist bytes.
        desc = playlist()
        result = self.load(archive({'favorites': rows, 'playlists': [desc]}, [(desc['file'], text)]))
        for report in (exported, result):
            self.assertEqual(report['omitted_urls'], len(withheld) + 4)
            self.assertEqual(report['promoted_backups'], 2)
            self.assertEqual(report['omitted_streams'], len(withheld))
        for favorites in (doc['favorites'], result['favorites']):
            self.assertEqual([f['stream_url'] for f in favorites], public)
            self.assertEqual(favorites[0]['backup_urls'], [public[1]])
        item, = result['playlists'][0]['items']
        self.assertEqual(item['stream_url'], public[1])
        self.assertNotIn('backupStreamUrls', item['_extra'])

    def test_embedded_playlist_metadata_urls_are_filtered_and_counted_both_ways(self):
        # The country limit would cut this address before the query.
        url = 'https://x.example/a?token=SECRET'
        public = 'http://x.fm/en'
        text = (f'#EXTM3U\n#EXTINF:-1 tvg-language="en {url}" tvg-country="{url}" '
                f'group-title="News {url} {public}" tvg-logo="{url}",First {url}\nhttps://example.org/a\n'
                f'#EXTINF:-1 tvg-name="Second {url}" tvg-language="{public}",\n'
                f'#EXTGRP:Talk {url}\nhttps://example.org/b\n')
        self.save_list(text=text)
        exported = self.export()
        desc = playlist()
        dest = PlaylistStore(self.root / 'recipient.json')
        imported = packs.import_pack(archive({'playlists': [desc]}, [(desc['file'], text)]), dest, self.images)
        with zipfile.ZipFile(exported['path']) as out:
            saved = json.loads(out.read('pack.json'))['playlists'][0]
            published = out.read(saved['file']).decode()
        received = json.loads(dest.path.read_text(encoding='utf-8'))['playlists'][0]['text']
        for report, m3u in ((exported, published), (imported, received)):
            self.assertEqual(report['omitted_urls'], 7)
            self.assertNotIn('x.example', m3u)
            self.assertNotIn('SECRET', m3u)
            first, second = packs.parse_playlist(m3u)['items']
            self.assertTrue(first['title'].startswith('First'))
            self.assertTrue(first['language'].startswith('en'))
            self.assertFalse(first['_extra']['artworkUrl'])
            self.assertIn(public, first['description'])
            self.assertTrue(second['title'].startswith('Second'))
            self.assertEqual(second['language'], public)

    def test_playlist_image_follows_promoted_backup_and_omitted_row_has_no_image(self):
        ref = 'images/station.png'
        desc = playlist()
        text = ('#EXTM3U\n#EXTINF:-1,Drop\nhttps://example.org/a;session=private\n'
                '#EXTINF:-1,Keep\n#WORLDMEDIA-BACKUP:https://example.org/b?channel=123\n'
                'https://example.org/b?custom_sig=private\n')
        original = packs.parse_playlist(text)['items']
        desc['images'] = {row['id']: ref for row in original}
        result = self.load(archive({'playlists': [desc]}, [(desc['file'], text), (ref, png())]))
        item, = result['playlists'][0]['items']
        self.assertEqual(item['stream_url'], 'https://example.org/b?channel=123')
        self.assertEqual((result['omitted_urls'], result['omitted_streams'], result['promoted_backups']), (2, 1, 1))
        image, = self.images.listing()['images']
        self.assertEqual(image['key'], packs._save_stem('', item['id'])[0])

    def test_pack_imports_both_backup_layouts_and_exports_adjacent_title_and_url(self):
        desc = playlist()
        text = """#EXTM3U
#WORLDMEDIA-BACKUP:https://example.org/new
#EXTINF:-1,One
https://example.org/one
#EXTINF:-1,Two
#WORLDMEDIA-BACKUP:https://example.org/legacy
https://example.org/two
#EXTINF:-1,Orphan
#WORLDMEDIA-BACKUP:https://example.org/orphan
#EXTINF:-1,Withheld
https://example.org/private?token=secret
#EXTINF:-1,Three
https://example.org/three"""
        result = self.load(archive({'playlists': [desc]}, [(desc['file'], text)]))
        saved, = result['playlists']
        self.assertEqual([(i['title'], i['_extra'].get('backupStreamUrls', [])) for i in saved['items']], [
            ('One', ['https://example.org/new']), ('Two', ['https://example.org/legacy']), ('Three', []),
        ])
        with zipfile.ZipFile(self.export(playlist_ids=[saved['id']])['path']) as out:
            path = json.loads(out.read('pack.json'))['playlists'][0]['file']
            lines = out.read(path).decode().splitlines()
        self.assertEqual(len(lines), 9)
        for index, name in [(2, 'One'), (5, 'Two'), (7, 'Three')]:
            self.assertTrue(lines[index].startswith('#EXTINF:-1'))
            self.assertTrue(lines[index].endswith(',' + name))
            self.assertEqual(lines[index + 1], 'https://example.org/' + name.lower())
        self.assertEqual((lines[1], lines[4]), ('#WORLDMEDIA-BACKUP:https://example.org/new',
                                                '#WORLDMEDIA-BACKUP:https://example.org/legacy'))

    def test_public_download_address_survives_unshareable_local_stream(self):
        result = self.export(favorites=[favorite(stream_url='file:///temporary',
                                                 download_url='https://example.org/audio?format=aac')])
        with zipfile.ZipFile(result['path']) as out:
            item, = json.loads(out.read('pack.json'))['favorites']
        self.assertEqual(item['stream_url'], 'https://example.org/audio?format=aac')
        self.assertEqual((result['omitted_urls'], result['omitted_streams']), (1, 0))

    def test_custom_name_legacy_art_and_normalized_duplicate_plan(self):
        ref = 'images/pack.png'
        existing = favorite(id='mine', stream_url='https://EXAMPLE.org.:443/radio')
        self.images.save('My custom station', png(shade=200))
        save_profile_transfer({
            'worldmedia.favorites.v1': json.dumps([existing]),
            'worldmedia.favnames.v1': json.dumps({'version': 1, 'names': {'mine': 'My custom station'}}),
        }, self.paths)
        with zipfile.ZipFile(self.export()['path']) as out:
            item, = json.loads(out.read('pack.json'))['favorites']
            self.assertEqual(out.read(item['image']), png(shade=200))
        rows = [{**self.row, 'image': ref}, {**self.row, 'id': 'mine', 'stream_url': 'https://example.org/alias'},
                {**self.row, 'id': 'second', 'stream_url': 'https://example.org/alias', 'image': ref}]
        raw = archive({'favorites': rows}, [(ref, png())])
        result = packs.import_upload({'data': base64.b64encode(raw).decode()}, self.paths, self.store, self.images)
        self.assertEqual([row['destination_id'] for row in result['favorites']], ['mine'] * 3)
        self.assertEqual(result['summary']['images'], 0)
        own, = self.images.listing()['images']
        self.assertEqual(self.images.read(own['id'])[0], png(shade=200))

    def test_duplicate_with_edited_main_and_intra_pack_duplicate_get_only_canonical_images(self):
        first = {**self.row, 'id': 'alias'}
        fresh = {**self.row, 'id': 'fresh', 'stream_url': 'https://example.org/new'}
        ref = 'images/pack.png'
        rows = [{**first, 'image': ref}, fresh, {**fresh, 'id': 'discard', 'image': ref}]
        raw = archive({'favorites': rows}, [(ref, png())])
        existing = favorite(id='mine', effective_main='https://EXAMPLE.org:443/radio')
        with self.assertRaisesRegex(ValueError, 'favorite limit'):
            packs.import_pack(raw, self.store, self.images, local_favorites=[existing], favorite_room=0)
        self.assertEqual(self.images.listing()['images'], [])
        result = packs.import_pack(raw, self.store, self.images, local_favorites=[existing], favorite_room=1)
        self.assertEqual([row['destination_id'] for row in result['favorites']], ['mine', 'fresh', 'fresh'])
        self.assertEqual({i['key'] for i in self.images.listing()['images']},
                         {packs._save_stem('', i)[0] for i in ('mine', 'fresh')})

    def test_gif_station_picture_roundtrip(self):
        for header in (b'GIF87a', b'GIF89a'):
            identity = header.decode()
            data = header + gif()[6:]
            self.images.save('Station', data, station_id=identity)
            exported = self.export(favorites=[{**self.row, 'id': identity}])
            with zipfile.ZipFile(exported['path']) as out:
                row, = json.loads(out.read('pack.json'))['favorites']
                self.assertTrue(row['image'].endswith('.gif'))
                self.assertEqual(out.read(row['image']), data)
            root = self.root / identity
            root.mkdir()
            images = StationImages(root)
            result = packs.import_pack(Path(exported['path']).read_bytes(), self.store, images)
            self.assertEqual(result['summary']['images'], 1)
            image, = images.listing()['images']
            self.assertEqual(images.read(image['id'])[:2], (data, 'image/gif'))
        with self.assertRaisesRegex(ValueError, 'file type'):
            self.load(archive({'favorites': [{**self.row, 'image': 'images/wrong.gif'}]},
                              [('images/wrong.gif', png())]))

    def test_finite_media_types_survive_playlist_roundtrip(self):
        mixed = ('#EXTM3U\n#EXTINF:-1 worldmedia-type="audio",Interview\nhttps://example.org/interview.mp3\n'
                 '#EXTINF:-1 worldmedia-type="video",Film\nhttps://example.org/film.mp4\n')
        self.save_list(text=mixed)
        for kind in ('audio', 'video'):
            result = self.export(media_types=[kind], include_images=False)
            dest = PlaylistStore(self.root / kind / 'playlists.json')
            imported = packs.import_pack(Path(result['path']).read_bytes(), dest, self.images)
            item, = imported['playlists'][0]['items']
            self.assertEqual(item['type'], kind)

    def test_no_session_token_in_publication_or_partial_file(self):
        with self.assertRaisesRegex(ValueError, 'session token'):
            packs.export_pack({'name': 'My Pack', 'description': 'Example secret-test-token'},
                              self.paths, self.store, self.images, token='secret-test-token')
        self.assertEqual(self.download_files(), [])
        with patch.object(packs, 'MAX_ZIP', 64), self.assertRaisesRegex(ValueError, '32 MiB'):
            self.export()
        self.assertEqual(self.download_files(), [])

    def test_duplicate_url_image_uses_existing_favorite_identity(self):
        existing = {**self.row, 'id': 'mine', 'title': 'My station'}
        self.images.save('My station', png(shade=200), station_id='mine')
        ref = 'images/one.png'
        raw = archive({'favorites': [{**self.row, 'image': ref}]}, [(ref, png())])
        result = packs.import_pack(raw, self.store, self.images, local_favorites=[existing])
        self.assertEqual(result['summary']['images'], 0)
        own, = self.images.listing()['images']
        self.assertEqual(self.images.read(own['id'])[0], png(shade=200))

    def test_duplicate_identity_normalized_stream_set_and_name_collision(self):
        original = self.save_list()
        original_bytes = self.store.path.read_bytes()
        desc = playlist()
        entry = desc['file']
        for meta, url in [({'id': original['id']}, 'https://example.org/other'),
                          ({}, 'https://EXAMPLE.org:443/radio')]:
            result = self.load(archive({'playlists': [{**desc, **meta}]}, [(entry, url)]))
            self.assertEqual((result['summary']['playlists_skipped'], result['playlists']), (1, []))
            self.assertEqual(self.store.path.read_bytes(), original_bytes)
        for title, expected in [('Community', 'Community (2)'), ('Favorites', 'Favorites (2)')]:
            ref = playlist(title)
            raw = archive({'playlists': [ref], 'favorites': [{**self.row, 'playlist_name': title}]},
                          [(entry, 'https://example.org/' + title)])
            result = self.load(raw)
            self.assertEqual(result['playlists'][0]['name'], expected)
            self.assertEqual(result['favorites'][0]['playlist_name'], expected)
            self.assertEqual(self.load(raw)['summary']['playlists_skipped'], 1)

    def test_duplicate_playlist_picture_only_uses_a_retained_channel(self):
        text = self.stream + '#EXTINF:-1,Local Art\nhttps://example.org/local\n'
        original = self.save_list(text=text)
        retained, pictured = original['items']
        self.images.save(pictured['title'], png(shade=200))
        incoming = text.replace('example.org', 'EXAMPLE.ORG.:443').replace('Local Art', 'Incoming Name')
        discarded = packs.parse_playlist(incoming)['items']
        self.assertNotEqual(retained['id'], discarded[0]['id'])
        ref = 'images/station.png'
        desc = {**playlist(), 'images': {item['id']: ref for item in discarded}}
        raw = archive({'playlists': [desc]}, [(desc['file'], incoming), (ref, png())])
        result = self.load(raw)
        self.assertEqual((result['summary']['playlists_skipped'], result['summary']['images']), (1, 1))
        self.assertEqual(self.load(raw)['summary']['images'], 0)
        # An ID-only playlist duplicate with an unrelated stream has no destination.
        unmatched = self.stream.replace('/radio', '/other')
        other, = packs.parse_playlist(unmatched)['items']
        desc.update(id=original['id'], images={other['id']: ref})
        result = self.load(archive({'playlists': [desc]}, [(desc['file'], unmatched), (ref, png())]))
        self.assertEqual((result['summary']['playlists_skipped'], result['summary']['images']), (1, 0))
        self.assertEqual({p['key']: self.images.read(p['id'])[0] for p in self.images.listing()['images']},
                         {packs._save_stem('', retained['id'])[0]: png(), 'local art': png(shade=200)})

    def test_concurrent_imports_save_one_playlist(self):
        raw = archive({'playlists': [playlist()]}, [(playlist()['file'], self.stream)])
        with ThreadPoolExecutor(2) as executor:
            results = list(executor.map(self.load, [raw, raw]))
        self.assertEqual(sum(r['summary']['playlists'] for r in results), 1)
        self.assertEqual(len(self.store.list()), 1)

    def test_playlist_only_images_roundtrip_and_existing_art_survives(self):
        original = self.save_list()
        channel, = original['items']
        self.images.save('One', png(), station_id=channel['id'])
        raw = Path(self.export(include_favorites=False)['path']).read_bytes()
        dest = self.root / 'recipient'
        dest.mkdir()
        images = StationImages(dest)
        store = PlaylistStore(dest / 'state' / 'playlists.json')
        result = packs.import_pack(raw, store, images)
        self.assertEqual(result['summary']['images'], 1)
        own, = images.listing()['images']
        self.assertEqual(images.read(own['id'])[0], png())
        self.assertEqual(packs.import_pack(raw, store, images)['summary']['images'], 0)
        for station_id in [None, 'radio:one']:
            with self.subTest(station_id=station_id):
                title = 'Legacy' if station_id is None else 'Scoped'
                identity = station_id or 'radio:legacy'
                images.save(title, png(shade=200), station_id=station_id)
                ref = 'images/new.png'
                pack = archive({'favorites': [{**self.row, 'id': identity, 'title': title, 'image': ref}]}, [(ref, png())])
                self.assertEqual(packs.import_pack(pack, store, images)['summary']['images'], 0)
        self.assertEqual(sum(images.read(p['id'])[0] == png(shade=200) for p in images.listing()['images']), 2)

    def test_archive_validation_precedes_all_mutation(self):
        good = playlist()
        ref = 'images/pic.png'
        row = {**self.row, 'image': ref}
        doc = {'playlists': [good], 'favorites': [row]}
        files = [(good['file'], self.stream), (ref, png())]
        link = zipfile.ZipInfo('images/link.png')
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        fifo = zipfile.ZipInfo('images/pipe.png')
        fifo.external_attr = (stat.S_IFIFO | 0o600) << 16
        for path in ['../pack.json', '/images/a.png', 'C:/images/a.png', 'images/../a.png',
                     'images\\file.png', 'images/AUX.png', 'images/PIC.png', link, fifo]:
            with self.subTest(path=path):
                with self.assertRaises(ValueError):
                    self.load(archive(doc, files + [(path, b'x')]))
        for invalid in [archive({**doc, 'format': 'other'}, files), archive({**doc, 'version': True}, files),
                        archive(doc, files[:1]), archive(doc, [files[0], (ref, b'not a PNG')]),
                        archive(doc, files + [('images/unused.png', png())])]:
            with self.assertRaises(ValueError):
                self.load(invalid)
        self.assertFalse(self.store.path.exists())
        self.assertFalse(self.images.listing()['images'])

    def test_accepts_2000_members_and_refuses_the_next_one(self):
        entries = [(f'images/{i}.png', b'x') for i in range(1999)]
        self.assertEqual(len(packs._archive_files(archive(extra=entries))), 2000)
        with self.assertRaises(ValueError):
            packs._archive_files(archive(extra=[*entries, ('images/extra.png', b'x')]))

    def test_zip_file_count_compressed_and_uncompressed_budgets(self):
        raw = archive(extra=[('images/a.png', b'0' * 65536)])
        for attr, limit in [('MAX_ZIP', 40), ('MAX_TOTAL', 65535), ('MAX_MEMBERS', 1)]:
            with self.subTest(attr=attr), patch.object(packs, attr, limit), self.assertRaises(ValueError):
                self.load(raw)

    def test_refuses_private_urls_credentials_bidi_and_excess_channels(self):
        for bad in ['http://192.168.1.1/video', 'http://localhost/fm', 'http://127.1/one', 'http://127\u30020\u30020\u30021/video', 'file:///a',
                    'https://example.org/hdnts=SECRET/stream', 'https://example.org/eyJ0eXAi.payload.signature/one',
                    'https://user:pw@example.org/fm', 'https://example.org/a\u202eb', 'http://intranet.lan/fm']:
            for field in ['stream_url', 'backup_urls', 'artwork_url']:
                with self.subTest(bad=bad, field=field), self.assertRaises(ValueError):
                    self.load(archive({'favorites': [{**self.row, field: [bad] if field == 'backup_urls' else bad}]}))
            for text in [self.stream + bad, f'#EXTINF:-1 tvg-logo="{bad}",Station\nhttps://example.org/fm',
                         '#WORLDMEDIA-BACKUP:' + bad + '\nhttps://example.org/fm']:
                with self.subTest(bad=bad), self.assertRaises(ValueError):
                    self.load(archive({'playlists': [playlist()]}, [(playlist()['file'], text)]))
        with patch.object(packs, 'MAX_IMPORT_CHANNELS', 1), self.assertRaises(ValueError):
            self.load(archive({'playlists': [playlist()]}, [(playlist()['file'], self.stream + 'https://example.org/two')]))
        self.assertFalse(self.store.path.exists())

    def test_public_hls_live_paths_allowed_while_xtream_credential_paths_withheld(self):
        text = (
            '#EXTM3U\n'
            '#EXTINF:-1 tvg-logo="https://cdn.example.org/logo.png?width=200",Public News\n'
            'https://cdn.example.org/live/us/news/index.m3u8?device=web\n'
            '#EXTINF:-1,Xtream Private\n'
            'http://provider.example/live/alice/secret99/12345.ts\n'
        )
        self.save_list(text=text)
        result = self.export()
        self.assertEqual(result['summary']['playlists'], 1)
        self.assertEqual(result['omitted_streams'], 1)
        with zipfile.ZipFile(result['path']) as out:
            path = json.loads(out.read('pack.json'))['playlists'][0]['file']
            exported = out.read(path).decode()
        self.assertIn('https://cdn.example.org/live/us/news/index.m3u8?device=web', exported)
        self.assertIn('https://cdn.example.org/logo.png?width=200', exported)
        self.assertNotIn('secret99', exported)

    def test_public_fast_tv_and_iptv_addresses_export_and_import(self):
        pluto = ('https://service-stitcher.clusters.pluto.tv/stitch/hls/channel/5ca673e4d0bd6c2689c94ce3/master.m3u8'
                 '?advertisingId={PSID}&appName=rokuchannel&appVersion=1.0&deviceType=roku-web&deviceId='
                 '&sid=[UUID]&deviceMake=$DEVICE_MAKE&content_rating=ROKU_ADS_CONTENT_RATING'
                 '&channel_id=5ca673e4d0bd6c2689c94ce3&serverSideAds=true&us_privacy=1YNN&')
        public = [pluto,
                  'https://stitcher-ipv4.pluto.tv/v1/stitch/embed/hls/channel/64c109a4798def0008a6e03e/master.m3u8'
                  '?advertisingId=%7BPSID%7D&deviceType=samsung-tvplus&profileFloor=&profileLimit=&us_privacy=1YNY',
                  'https://linear-12.frequency.stream/dist/plex/12/hls/master/playlist.m3u8',
                  'https://xumo-drct-ch812-n4996.fast.nbcuni.com/live/master.m3u8?advertisingId=',
                  'https://d21x3vavxu7p2x.cloudfront.net/DistroTV/416.m3u8?ads.vf=nn5CUAdOxVu',
                  'https://aegis-cloudfront-1.tubi.video/a53514a7-f2aa-4d34-802e-c2b5594fc0d7/playlist.m3u8',
                  'http://stream.example.com/mp3_128?icy=http',
                  'https://iptv.example.net/news/index.m3u8?hd',
                  'https://redirect.example.org/play?url=https%3A%2F%2Fcdn.example.org%2Flive.m3u8&&',
                  'https://cdn.example.org/play?imafw__fw_did=tifa%3A%7BPSID%7D&imafw__fw_vcid2=%7BPSID%7D&dai-ah=1']
        logo = 'https://images.example.tv/logos/news.png?width=200&h=300&fit=crop&tz=Europe-London'
        text = '#EXTM3U\n' + ''.join(f'#EXTINF:-1 tvg-logo="{logo}",Channel {i}\n{url}\n' for i, url in enumerate(public))
        self.save_list(text=text)
        rows = [favorite(id=f'fast:{i}', stream_url=url, artwork_url=logo) for i, url in enumerate(public)]
        exported = self.export(favorites=rows)
        self.assertEqual((exported['omitted_urls'], exported['omitted_streams'], exported['withheld_reasons']), (0, 0, {}))
        with zipfile.ZipFile(exported['path']) as out:
            doc = json.loads(out.read('pack.json'))
            m3u = out.read(doc['playlists'][0]['file']).decode()
        self.assertEqual([f['stream_url'] for f in doc['favorites']], public)
        self.assertEqual({f['artwork_url'] for f in doc['favorites']}, {logo})
        for url in public + [logo]:
            self.assertIn(url, m3u)
        dest = PlaylistStore(self.root / 'fast' / 'playlists.json')
        imported = packs.import_pack(Path(exported['path']).read_bytes(), dest, self.images)
        self.assertEqual((imported['omitted_urls'], imported['omitted_streams']), (0, 0))
        self.assertEqual([i['stream_url'] for i in imported['playlists'][0]['items']], public)
        self.assertEqual([f['stream_url'] for f in imported['favorites']], public)

    def test_credentials_opaque_tokens_and_private_addresses_stay_withheld(self):
        base = 'https://example.org/fm'
        uuid = '0b7c1e52-3f0a-4c55-9d7e-0a1b2c3d4e5f'
        withheld = ['?token=abc', '?sig=xyz', '?custom_sig=9876543210abcdef', '?provider_signature=abc',
                    '?clientSecret=abc', '?apiKey=abc', '?sid=' + uuid, '?key=SECRET', '?format=aac&password=p',
                    '?token', ';session=private', '/pass=private', '/fm;provider_signature=private',
                    '?id=0123456789abcdef', '?id=aBcDeFgHiJkLmnop', '?id=deadbeef-face-feed-beef', '?ref=' + uuid,
                    '?v=k3j4h5g6f7d8s9a0', '?next=http://127.0.0.1/x', '?X-Amz-Signature=abc', '?name=a%0ab',
                    '?%74oken=abc', '?token=%7Bdefault%7D', '?api%2Ekey=abc', '?token=', '?X-Plex-Token=abc',
                    '?format=aac;token=abc', '?format=aac%3Btoken%3Dabc', '?format=%2561ac', '?%2574oken=abc',
                    '?url=https%3A%2F%2Fcdn.example.org%2Fx%3F%2574oken%3Dabc', '?url=%2F%2F127.0.0.1/x',
                    '?url=https://127.0.0.1/x', '?channel_id=1234567890abcdef', '/provider_signature/abc']
        private = ['http://provider.example/live/alice/secret99/12345.ts', 'http://192.168.1.10/live.m3u8',
                   'http://10.0.0.2/fm']
        for url in [base + suffix for suffix in withheld] + private:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        rows = [favorite(id=f'w{i}', stream_url=base + suffix) for i, suffix in enumerate(withheld)]
        rows += [favorite(id=f'p{i}', stream_url=url) for i, url in enumerate(private)]
        exported = self.export(favorites=rows)
        reasons = exported['withheld_reasons']
        self.assertEqual((exported['summary']['favorites'], exported['omitted_urls']), (0, len(rows)))
        self.assertEqual(sum(reasons.values()), len(rows))
        self.assertEqual(reasons['not_public_address'], len(private))
        self.assertGreaterEqual(reasons['credential'], 10)
        self.assertNotIn('example', json.dumps(reasons))
        with zipfile.ZipFile(exported['path']) as out:
            bundle = b''.join(out.read(n) for n in out.namelist())
        for marker in (b'example.org/fm', b'secret99', b'192.168', b'10.0.0.2'):
            self.assertNotIn(marker, bundle)
        # Independently authored rows are filtered the same way on import.
        result = self.load(archive({'favorites': rows[:len(withheld)]}))
        self.assertEqual((result['favorites'], result['omitted_urls']), ([], len(withheld)))

    def test_nested_url_checks_stop_at_the_depth_limit(self):
        url = 'https://example.org/fm?hd'
        for _ in range(packs._MAX_NESTED_URLS):
            url = 'https://example.org/fm?url=' + quote(url, safe='')
        self.assertEqual(packs._share_url(url), url)
        url = 'https://example.org/fm?url=' + quote(url, safe='')
        self.assertEqual(packs._share_url(url), '')
        result = self.export(favorites=[favorite(stream_url=url)])
        self.assertEqual(result['withheld_reasons'], {'nested_address': 1})

    def big_pictures(self, sides):
        import random
        from worldmedia_catalog import _encode_png_rgba
        pictures = []
        for side in sides:
            noise = random.Random(side)
            pictures.append(_encode_png_rgba(side, side, [noise.randbytes(side * 4) for _ in range(side)]))
        return pictures

    def test_over_budget_pack_compacts_largest_first_and_keeps_every_image(self):
        big, mid, medium = self.big_pictures((200, 180, 150))
        small = png()
        rows = [favorite(id=f'station:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(4)]
        for row, data in zip(rows, (medium, big, small, mid)):
            self.images.save(row['title'], data, station_id=row['id'])
        base = Path(self.export(favorites=rows, include_images=False)['path']).stat().st_size
        tiny = iter(png(shade=shade) for shade in range(1, 10))
        calls = []

        def shrink(data, mime, ffmpeg_path, **options):
            calls.append((data, options))
            return next(tiny), 'image/png', '.png'

        with patch.object(packs, 'MAX_ZIP', base + len(medium) + 16 * 1024), \
                patch.object(packs, '_SHRINK_WORKERS', 1), \
                patch.object(packs, 'find_art_ffmpeg', return_value='ffmpeg'), \
                patch.object(packs, '_shrink_pack_image', side_effect=shrink):
            result = self.export(favorites=rows)
            self.assertLessEqual(Path(result['path']).stat().st_size, packs.MAX_ZIP)
        self.assertEqual([data for data, _ in calls], [big, mid])
        self.assertEqual((calls[0][1]['edge'], calls[0][1]['codec']), (512, 'png'))
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 4))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            stored = [out.read(row['image']) for row in doc['favorites']]
        self.assertEqual(stored, [medium, png(shade=1), small, png(shade=2)])

    def test_compaction_reuses_matching_bytes_before_shrinking_another_picture(self):
        big, medium = self.big_pictures((200, 150))
        small = png()
        rows = [favorite(id=f'station:{i}', stream_url=f'https://example.org/{i}') for i in range(3)]
        for row, data in zip(rows, (big, medium, small)):
            self.images.save(row['title'], data, station_id=row['id'])
        base = Path(self.export(favorites=rows, include_images=False)['path']).stat().st_size
        with patch.object(packs, 'MAX_ZIP', base + len(medium) + 4096), \
                patch.object(packs, '_SHRINK_WORKERS', 1), \
                patch.object(packs, 'find_art_ffmpeg', return_value='ffmpeg'), \
                patch.object(packs, '_shrink_pack_image', return_value=(small, 'image/png', '.png')) as shrink:
            result = self.export(favorites=rows)
            self.assertLessEqual(Path(result['path']).stat().st_size, packs.MAX_ZIP)
        shrink.assert_called_once()
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 2))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual([out.read(row['image']) for row in doc['favorites']], [small, medium, small])

    def test_shrink_deadline_limits_ffmpeg_and_cleans_up_temporary_files(self):
        inputs = []

        def time_out(cmd, **options):
            self.assertEqual(options['timeout'], 0.5)
            folder = Path(cmd[-1]).parent
            inputs.append(folder)
            self.assertEqual((folder / 'input.bin').read_bytes(), png())
            Path(cmd[-1]).write_bytes(b'partial')
            raise subprocess.TimeoutExpired(cmd, options['timeout'])

        with patch.object(packs.time, 'monotonic', return_value=10), \
                patch.object(packs.subprocess, 'run', side_effect=time_out) as run:
            self.assertIsNone(packs._shrink_pack_image(png(), 'image/png', 'ffmpeg', deadline=10.5))
            self.assertIsNone(packs._shrink_pack_image(png(), 'image/png', 'ffmpeg', deadline=10))
        run.assert_called_once()
        self.assertFalse(inputs[0].exists())

    def test_exact_zip_budget_includes_playlist_refs_and_multibyte_member_names(self):
        saved = self.save_list(name='Caf\u00e9', text=self.stream + '#EXTINF:-1,Two\nhttps://example.org/two\n')
        for index, item in enumerate(saved['items']):
            self.images.save(item['title'], png(shade=index), station_id=item['id'])
        self.images.save(self.row['title'], png(shade=1), station_id=self.row['id'])
        first = self.export(favorites=[self.row])
        cap = Path(first['path']).stat().st_size
        with patch.object(packs, 'MAX_ZIP', cap), patch.object(packs, 'find_art_ffmpeg') as finder:
            result = self.export(favorites=[self.row])
        finder.assert_not_called()
        self.assertEqual(Path(result['path']).stat().st_size, cap)
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 2))

    def test_picture_mapping_recovers_when_reparse_drops_a_row(self):
        saved = self.save_list(text=self.stream + '#EXTINF:-1,Two\nhttps://example.org/two\n')
        for index, item in enumerate(saved['items']):
            self.images.save(item['title'], png(shade=index), station_id=item['id'])
        parse = packs.parse_playlist

        def deduplicate(*args, **kwargs):
            result = parse(*args, **kwargs)
            result['items'] = result['items'][1:]
            return result

        with patch.object(packs, 'parse_playlist', side_effect=deduplicate):
            result = self.export()
        with zipfile.ZipFile(result['path']) as out:
            desc, = json.loads(out.read('pack.json'))['playlists']
            self.assertEqual(list(desc['images']), [saved['items'][1]['id']])
            self.assertEqual(out.read(desc['images'][saved['items'][1]['id']]), png(shade=1))

    def test_small_pack_stays_verbatim_without_ffmpeg_and_shares_identical_pictures(self):
        big, medium = self.big_pictures((200, 150))
        rows = [favorite(id=f'station:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(3)]
        for row, data in zip(rows, (big, medium, big)):
            self.images.save(row['title'], data, station_id=row['id'])
        with patch.object(packs, 'find_art_ffmpeg') as finder, patch.object(packs, '_shrink_pack_image') as shrink:
            result = self.export(favorites=rows)
        finder.assert_not_called()
        shrink.assert_not_called()
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 2))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual([out.read(row['image']) for row in doc['favorites']], [big, medium, big])
            self.assertEqual(sum(name.startswith('images/') for name in out.namelist()), 2)


class PackRouteTests(BackupTestCase):
    def setUp(self):
        super().setUp()
        self.enterContext(patch.object(server, '_rate_log', {}))

    def test_real_routes_require_post_origin_and_token(self):
        images = StationImages(self.paths.state_root)
        with server.ThreadingServer(('127.0.0.1', 0), server.WorldMediaHandler) as httpd:
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                with patch.object(server, 'RUNTIME_PATHS', self.paths), patch.object(server, 'PLAYLIST_STORE', self.store), \
                        patch.object(server, 'STATION_IMAGES', images):
                    for route in ('export', 'import'):
                        data = {'name': 'Test'} if route == 'export' else {'data': base64.b64encode(archive()).decode()}
                        valid = {'Origin': f'http://127.0.0.1:{httpd.server_port}', 'X-WorldMedia-Token': server.SESSION_TOKEN,
                                 'Content-Type': 'application/json'}
                        for method, changes, status in [('POST', {'Origin': ''}, 403), ('POST', {'Origin': 'https://example.org'}, 403),
                                                        ('POST', {'X-WorldMedia-Token': ''}, 403), ('POST', {'X-WorldMedia-Token': 'wrong'}, 403),
                                                        ('GET', {}, 405), ('POST', {}, 200)]:
                            headers = {k: v for k, v in {**valid, **changes}.items() if v}
                            conn = http.client.HTTPConnection('127.0.0.1', httpd.server_port, timeout=5)
                            conn.request(method, '/api/v1/packs/' + route, json.dumps(data) if method == 'POST' else None, headers)
                            response = conn.getresponse()
                            payload = json.loads(response.read())
                            conn.close()
                            self.assertEqual(response.status, status, payload)
            finally:
                httpd.shutdown()
                thread.join()
