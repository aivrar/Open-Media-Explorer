import base64
import http.client
import io
import json
import os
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
from tests_python.test_artwork_icons import JPEG_1X1
from tests_python.test_backup import DATA, BackupTestCase, favorite
from tests_python.test_station_images import gif, png
from worldmedia_backup import BackupError
from worldmedia_playlists import PlaylistStore
from worldmedia_runtime import load_profile_transfer, save_profile_transfer
from worldmedia_station_images import StationImages


HEX64 = '967e33767f592e1aaf3d4019f38f380bf784e113b193d89c412d047059d6300d'
MIXED48 = '3FZxZQeceI08NWbQwAxAKdpdnH8gYPtFSg2hr2m8v11h5bGwJYFZy9'
JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJl'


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

    def test_device_eq_pins_are_rejected_by_profile_transfer_and_absent_from_media_packs(self):
        key = 'worldmedia.eqcomputerpins.v1'
        pins = json.dumps({'computer:folder:c:/private/blood meridian': 'spoken-word',
                           'computer:group:audiobooks:author:private author': 'vocal',
                           'computer:group:music:genre:private genre': 'rock'})
        with self.assertRaisesRegex(ValueError, 'unsupported key'):
            save_profile_transfer({key: pins}, self.paths)
        # A hand-edited handoff is filtered on restore and refused on export.
        self.write_profile([self.row], **{key: pins})
        self.assertNotIn(key, load_profile_transfer(self.paths))
        for include_tokens in (False, True):
            with self.assertRaisesRegex(BackupError, 'could not be read'):
                self.export(include_tokens=include_tokens)
        self.write_profile([self.row])
        (self.state / key).write_text(pins, encoding='ascii')
        for include_tokens in (False, True):
            with zipfile.ZipFile(self.export(include_tokens=include_tokens)['path']) as out:
                for member in out.namelist():
                    raw = out.read(member)
                    self.assertNotIn(key.encode(), raw)
                    self.assertNotIn(b'c:/private/blood meridian', raw)
                    self.assertNotIn(b'computer:group:', raw)

    def test_computer_folder_order_is_kept_in_profile_and_never_enters_a_pack(self):
        key = 'worldmedia.computerFolderOrder.v1'
        parent = json.dumps(['private-root'])
        child = json.dumps(['private-root', 'Private album directory'])
        order = json.dumps({'v': 1, 'folders': {
            parent: {'sort': 'custom', 'order': [child]}, child: {'year': 1984},
        }})
        views_key = 'worldmedia.computerFolderViews.v1'
        movies = json.dumps(['private-root', 'Private movie directory'])
        views = json.dumps({'v': 1, 'views': {'videos': {movies: 'showcase'}}})
        save_profile_transfer({'worldmedia.favorites.v1': json.dumps([self.row]), key: order, views_key: views}, self.paths)
        self.assertEqual(load_profile_transfer(self.paths)[key], order)
        self.assertEqual(load_profile_transfer(self.paths)[views_key], views)
        _, backup = self.backup()
        restored = json.loads(backup.read(DATA + 'profile-preferences-extra.json'))
        self.assertEqual(restored['values'][key], order)
        for include_tokens in (False, True):
            result = self.export(include_tokens=include_tokens)
            with zipfile.ZipFile(result['path']) as out:
                for member in out.namelist():
                    raw = out.read(member)
                    self.assertNotIn(key.encode(), raw)
                    self.assertNotIn(b'Private album directory', raw)
                    self.assertNotIn(views_key.encode(), raw)
                    self.assertNotIn(b'Private movie directory', raw)

    def test_removed_favorites_and_their_addresses_never_enter_a_pack(self):
        private = 'https://history.example/live?token=removed-only-token'
        history = [{'item': {'id': 'tv:removed', 'title': 'History only', 'stream_url': private},
                    'streamEdit': {'main': private, 'backups': [private], 'notes': {private: 'History note'}},
                    'removedAt': 123}]
        save_profile_transfer({'worldmedia.favorites.v1': json.dumps([self.row]),
                               'worldmedia.removedfavorites.v1': json.dumps(history)}, self.paths)
        for include_tokens in (False, True):
            result = self.export(include_tokens=include_tokens)
            self.assertEqual(result['summary']['favorites'], 1)
            with zipfile.ZipFile(result['path']) as out:
                for member in out.namelist():
                    raw = out.read(member)
                    for marker in (b'removedfavorites', b'History only', b'History note', b'removed-only-token'):
                        self.assertNotIn(marker, raw)

    def test_private_transfer_round_trip_and_default_reporting(self):
        # Exercise an exact regression sample locally without committing its credential.
        token = os.environ.get('OME_TEST_PACK_TOKEN', 'testOnlyAccessToken1')
        url = ('https://epg.provider.plex.tv/library/parts/6a1610bebdf296985fd95603-6785867ad3749c9bdd4d2ed1/'
               '?X-Plex-Token=' + token)
        name = 'ONE Championship TV'
        self.images.save(name, png(), station_id='tv:one')
        row = favorite(id='tv:one', title=name, type='tv', stream_url=url, delivery='live',
                       categories=['Sports', 'Live'], custom_name='My ONE',
                       backup_urls=['https://media.example.org/token/abc/index.m3u8',
                                    'https://media.example.org/part?expires=456&sig=a%2Bb%3D'],
                       thumbnail='https://images.example.org/logo?token=secret')
        for options in ({}, {'include_tokens': False}):
            public = self.export(favorites=[row], **options)
            self.assertEqual(public['withheld_names'], ['My ONE'])
            self.assertEqual(public['placeholder_names'], ['My ONE'])
            self.assertEqual(public['token_streams'], 1)
            self.assertEqual(public['summary']['favorites'], 1)
            self.assertEqual(public['summary']['placeholders'], 1)
            self.assertEqual(public['placeholders'], 1)
            self.assertNotIn(token, json.dumps(public))
            with zipfile.ZipFile(public['path']) as out:
                for member in out.namelist():
                    data = member.encode() + out.read(member)
                    for marker in [token, url, 'X-Plex-Token', 'epg.provider.plex.tv', 'secret', 'a%2Bb%3D',
                                   'media.example.org', *row['backup_urls']]:
                        self.assertNotIn(marker.encode(), data)
                pending, = json.loads(out.read('pack.json'))['favorites']
                self.assertIs(pending['needs_url'], True)
                self.assertEqual(pending['stream_url'], '')
                self.assertNotIn('backup_urls', pending)
                for field in ('title', 'type', 'delivery', 'id', 'custom_name', 'categories'):
                    self.assertEqual(pending[field], row[field])
                self.assertEqual(out.read(pending['image']), png())
                self.assertFalse(pending['artwork_url'])
        private = self.export(favorites=[row], include_tokens=True)
        self.assertEqual(private['withheld_names'], [])
        self.assertEqual(private['summary']['favorites'], 1)
        imported, = self.load(Path(private['path']).read_bytes())['favorites']
        self.assertEqual((imported['title'], imported['stream_url']), (name, url))
        self.assertNotIn('needs_url', imported)
        self.assertEqual(private['placeholders'], 0)
        self.assertEqual(imported['backup_urls'], row['backup_urls'])
        self.assertFalse(imported['artwork_url'])

    def test_placeholder_destinations_are_id_only_and_reexport_with_art(self):
        rows = [favorite(id=key, needs_url=True, stream_url='', custom_name='My FM', categories=['Music'],
                         artwork_url='https://images.example.org/logo.png') for key in ('one', 'two', 'mine')]
        rows[0]['image'] = 'images/one.png'
        raw = archive({'favorites': rows}, [('images/one.png', png())])
        mine = {**self.row, 'id': 'mine', 'effective_main': 'https://example.org/my-edited-station.m3u8'}
        result = packs.import_pack(raw, self.store, self.images, local_favorites=[mine], favorite_room=2)
        self.assertEqual([row['destination_id'] for row in result['favorites']], ['one', 'two', 'mine'])
        self.assertEqual(mine['stream_url'], self.row['stream_url'])
        self.assertEqual((result['placeholders'], result['summary']['placeholders']), (2, 2))
        image, = self.images.listing()['images']
        self.assertEqual(image['key'], packs._save_stem('', 'one')[0])
        self.assertEqual(self.images.read(image['id'])[0], png())
        self.write_profile([{**rows[0], 'needsUrl': True, 'needs_url': False}, rows[1]])
        exported = self.export()
        self.assertEqual(exported['placeholders'], 2)
        self.assertEqual(exported['omitted_streams'], 0)
        with zipfile.ZipFile(exported['path']) as out:
            first, second = json.loads(out.read('pack.json'))['favorites']
            self.assertTrue(first['needs_url'] and second['needs_url'])
            self.assertEqual(first['artwork_url'], rows[0]['artwork_url'])
            self.assertEqual(out.read(first['image']), png())

    def test_public_pack_with_mixed_iptv_playlists_and_binary_art(self):
        names = ['WEB RADIO', 'PLEX', 'XUMO', 'AFTERMATH', 'VIZIO', 'LIVE SPORTS', 'TCL', 'TUBI',
                 'LG', 'VIDA', 'PLUTO - VOD', 'PLUTO - LIVE', 'ROKU', 'AMAZON FIRE']
        pairs = [
            'signed=1', 'auth=0', 'sid=12', 'code=us', 'key=hd', 'user=tv', 'auth=true', 'signed=false',
            'user=guest', 'user=anonymous', 'account=pluto', 'account=plex', 'account=sports', 'key=live',
            'token=null', 'pass=test', 'user=stream', 'sid=1080', 'pass=none', 'hash=1234', 'token=test',
            'user=demo', 'user=test', 'key=test', 'pass=1234', 'auth=1', 'signed=true', 'sid=0',
            'token=version', 'token=categories', 'token=favorites', 'token=playlists', 'token=images',
            'token=stream_url', 'token=needs_url', 'token=worldmedia-pack', 'token=EXTINF', 'token=EXTM3U',
            'token=copiedSampleKey', 'token=' + JWT,
        ]
        base = 'https://cdn.example.org/'
        withheld = [base + 'watch?' + pair for pair in pairs]
        withheld += [base + path for path in (
            'token/v1/live.m3u8', 'live/roku/us/1080.m3u8', 'live/pluto/live/720.m3u8',
            'v1/channels/1234.m3u8', 'live/sports/stream/555.m3u8', 'movie/pluto/en/5678.mp4',
            'live/test/hd/1.m3u8', 'watch?quality=%3Cbad%3E',
            'watch?next=http%3A%2F%2F192.168.1.5%2Flive.m3u8')]
        # The playlist parser drops private IPs before the pack filter sees them.
        local = 'http://192.168.1.5/live.m3u8'
        public = []
        ids = []
        for i, name in enumerate(names):
            url = f'{base}live/{i}/index.m3u8'
            public.append(url)
            text = (f'#EXTM3U\n#EXTINF:-1 tvg-logo="relative.png" group-title="live sports" '
                    f'tvg-country="us" tvg-language="en",{name} tv hd 1080\n{url}\n')
            for j, address in enumerate(withheld[i::len(names)]):
                text += f'#EXTINF:-1,Private {j}\n{address}\n'
            if not i:
                text += f'#EXTINF:-1,Local\n{local}\n'
            ids.append(self.save_list(name, text, f'list{i}.m3u8')['id'])

        plex = 'https://epg.provider.plex.tv/library/parts/123?X-Plex-Token=testOnlyAccessToken1'
        categories = ['test', 'live', 'sports', 'stream', 'channels', 'guest', 'anonymous', 'pluto', 'roku']
        rows = [favorite(id='tv:plex', type='tv', title='plex live sports', custom_name='test tv', delivery='live',
                         playlist_name='PLEX', stream_url=plex, artwork_url=base + 'plex/hd.png', categories=categories),
                favorite(id='radio:roku', title='roku us radio', custom_name='pluto', playlist_name='WEB RADIO',
                         stream_url=base + 'stream', artwork_url=base + 'live/roku.jpg', categories=categories)]
        pictures = [png(7, 7), JPEG_1X1]
        for row, data in zip(rows, pictures):
            self.images.save(row['title'], data, station_id=row['id'])
        description = 'TEST PACK DESCRIPTINO'
        result = self.export(name='TEST PACK', description=description, categories=categories, favorites=rows,
                             playlist_ids=ids, include_tokens=False)
        self.assertEqual(result['summary'], dict(playlists=len(names), favorites=2, categories=len(categories),
                                                 images=2, placeholders=1))
        self.assertEqual(result['omitted_logos'], len(names))
        self.assertEqual(result['omitted_streams'], len(withheld) + 1)
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual((doc['name'], doc['description'], doc['categories']), ('TEST PACK', description, categories))
            self.assertCountEqual([p['name'] for p in doc['playlists']], names)
            for desc in doc['playlists']:
                playlist_text = out.read(desc['file']).decode()
                self.assertIn(public[names.index(desc['name'])], playlist_text)
                self.assertIn(desc['name'] + ' tv hd 1080', playlist_text)
                self.assertNotIn('relative.png', playlist_text)
            self.assertTrue(doc['favorites'][0]['needs_url'])
            for saved, row, data in zip(doc['favorites'], rows, pictures):
                for field in ('id', 'title', 'custom_name', 'categories', 'playlist_name', 'artwork_url'):
                    self.assertEqual(saved[field], row[field])
                self.assertEqual(out.read(saved['image']), data)
            bundle = b'\n'.join(n.encode() + b'\n' + out.read(n) for n in out.namelist())
            for marker in [*withheld, *pairs, local, plex, 'X-Plex-Token', 'testOnlyAccessToken1', 'copiedSampleKey', JWT]:
                self.assertNotIn(marker.encode(), bundle)

    def test_omissions_do_not_blacklist_public_selectors_or_nested_backups(self):
        radio = 'https://radio.example.org:8000/stream?sid=12'
        account = 'https://takeoff.jetstre.am/?account=RadioSampleToken&country_code=us'
        thumbnail = self.REAL_PUBLIC_ART[2]
        rows = [favorite(id=f'selector:{i}', stream_url=url + '&sig=s42', backup_urls=[url])
                for i, url in enumerate((radio, account, thumbnail))]
        rows += [favorite(id='other-host', stream_url='https://cdn.example.org/a?sid=12&account=RadioSampleToken',
                          backup_urls=[radio, account]),
                 favorite(id='nested', stream_url='https://cdn.example.org/b?token=test&next=' + quote(account, safe=''),
                          backup_urls=[account])]
        with zipfile.ZipFile(self.export(favorites=rows)['path']) as out:
            one, two, three, other, nested = json.loads(out.read('pack.json'))['favorites']
            self.assertEqual([row['stream_url'] for row in (one, two, three, other, nested)],
                             [radio, account, thumbnail, radio, account])
            self.assertEqual(other['backup_urls'], [account])
        policy = packs._PackFilter()
        for url in (radio, account, thumbnail):
            self.assertFalse(policy.address(url + '&sig=s42'))
        self.assertFalse(any(marker in policy.private_values for marker in (
            'sid=12', 'account=RadioSampleToken', 'RadioSampleToken', thumbnail.split('&')[0].split('?')[1])))
        policy = packs._PackFilter()
        for value in ('relative.png', 'http://192.168.1.5/live.m3u8', 'https://cdn.example.org/a?q=%3Cbad%3E',
                      'https://cdn.example.org/a?next=http%3A%2F%2Flocalhost%2Fstream'):
            self.assertFalse(policy.address(value))
        self.assertFalse(policy.private_values)

    def test_fast_provider_identifiers_survive_cross_playlist_collisions(self):
        device = '6c2d1028-30d3-11ef-9cf5-e9ddff8ff496'
        channel = '6a1610bebdf296985fd95603'
        cache = 'f2b073e495322d52deec159c8bdcaf20'
        plex = ('https://epg.provider.plex.tv/library/parts/' + channel + '-6785867ad3749c9bdd4d2ed1/')
        pluto = ('https://service-stitcher.clusters.pluto.tv/v2/stitch/hls/channel/' + channel
                 + '/master.m3u8?appName=web&appVersion=1&deviceId=' + device + '&serverSideAds=false')
        news = 'https://cdn.example.org/'
        public_news = news + 'live/FoxNews24/index.m3u8?channel_id=' + channel
        # Some rows use repo fixtures from real feeds, while the signed variants
        # and example.org endpoints use synthetic credentials and selectors.
        rows = [
            ('WEB RADIO', 'https://radio.example.org:8000/stream?sid=12&aw_0_1st.playerid=~PLAYER_ID~', '&sig=xyz'),
            ('PLEX', plex + '?channel_id=' + channel, '&X-Plex-Token=AbCdEfGh1234567890XY'),
            ('XUMO', 'https://xumo-drct-ch812-n4996.fast.nbcuni.com/live/master.m3u8?ads.device_id=' + device,
             '&hdnts=exp%3D1835898688~hmac%3DxumoSignatureSample'),
            ('AFTERMATH', news + 'aftermath.m3u8?monkey=xyz', '&key=xyz&key=' + channel),
            ('VIZIO', news + 'vizio.m3u8?appBundle=com.vizio.smartcast&device_id=' + device, '&session_id=' + device),
            ('LIVE SPORTS', public_news, '&sig=sportsSignatureSample'),
            ('TCL', news + 'tcl.m3u8?channel_id=' + channel, '&wmsAuthSign=c2VydmVyX3RpbWU9MTIvMDEvMjAyNg'),
            ('TUBI', 'https://aegis-cloudfront-1.tubi.video/a53514a7-f2aa-4d34-802e-c2b5594fc0d7/playlist.m3u8'
             '?device_id=' + device, '&token=tubiAccessTokenSample'),
            ('LG', news + 'lg.m3u8?device_id=' + cache, '&key=' + cache),
            ('VIDA', 'https://vidaa.kableone.com/hls/live/2111218/YrfMusic/1.m3u8?country=us', '&sig=vidaSignatureSample'),
            ('PLUTO - VOD', pluto + '&partnerName=PlutoTVStreamingWeb', '&jwt=' + JWT),
            ('PLUTO - LIVE', pluto, '&sid=' + device),
            ('ROKU', news + 'roku.m3u8?clientModel=AmazonFireTVStick&device_id=' + device, '&sig=rokuSignatureSample'),
            ('AMAZON FIRE', news + 'fire.m3u8?clientModel=FireTVStick4K', '&expires=1835898688&sig=fireSignatureSample'),
        ]
        titles = ['FoxNews24', 'PlutoTV24', 'PlutoTVStreamingWeb', 'AmazonFireTVStick', 'LiveSportsNetwork',
                  'CBSNews24', 'OneChampionship1', 'SportsNetwork247', 'com.pluto.android.tv', 'FireTVStick4K']
        blocked = [url + query for _, url, query in rows]
        xtream = [news + f'live/{title}/hd/1080.m3u8' for title in titles]
        ids = []
        for i, (name, url, _) in enumerate(rows):
            title = titles[i % len(titles)]
            logo = news + f'logos/{(channel, device, cache, title)[i % 4]}.png'
            text = (f'#EXTM3U\n#WORLDMEDIA-BACKUP:{url}\n#EXTINF:-1 tvg-logo="{logo}" group-title="{title}",Born public\n'
                    f'{blocked[i]}\n#EXTINF:-1,{title}\n{news}stream/{i}/index.m3u8\n')
            if i == 3:
                text += f'#EXTINF:-1,key=xyz2\n{news}second.m3u8\n'
            if i == 5:
                text += ''.join(f'#EXTINF:-1,Withheld\n{address}\n' for address in xtream)
            ids.append(self.save_list(name, text, f'fast{i}.m3u8')['id'])
        # A playlist's manifest name can also collide with an omitted path value.
        ids.append(self.save_list('FoxNews24', filename='fox.m3u8')['id'])
        result = self.export(name='TEST PACK', description='TEST PACK DESCRIPTINO', playlist_ids=ids,
                             include_favorites=True, include_images=True, include_tokens=False)
        self.assertEqual((result['omitted_streams'], result['promoted_backups']), (len(xtream), len(rows)))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertCountEqual([p['name'] for p in doc['playlists']], [name for name, _, _ in rows] + ['FoxNews24'])
            exported = {p['name']: out.read(p['file']).decode() for p in doc['playlists']}
            for i, (name, url, _) in enumerate(rows):
                title = titles[i % len(titles)]
                with self.subTest(playlist=name):
                    self.assertIn('\n' + url + '\n', exported[name])
                    self.assertIn(',' + title + '\n', exported[name])
                    self.assertIn(f'group-title="{title}"', exported[name])
                    self.assertIn(f'/logos/{(channel, device, cache, title)[i % 4]}.png', exported[name])
            bundle = '\n'.join(exported.values())
            self.assertIn(',key=xyz2\n', exported['AFTERMATH'])
            for marker in blocked + xtream + [JWT, 'X-Plex-Token=', 'hdnts=', 'wmsAuthSign=', 'sig=', 'session_id=',
                                             'sid=' + device, '&key=' + channel, '&key=' + cache]:
                self.assertNotIn(marker, bundle)

    def test_binary_art_with_empty_jwt_segments_is_preserved(self):
        comment = b'ordinary image comment eyJ.. eyJabcdefgh...'
        picture = JPEG_1X1[:2] + b'\xff\xfe' + (len(comment) + 2).to_bytes(2, 'big') + comment + JPEG_1X1[2:]
        self.images.save('One', picture, station_id=self.row['id'])
        with zipfile.ZipFile(self.export(favorites=[self.row])['path']) as out:
            row, = json.loads(out.read('pack.json'))['favorites']
            self.assertEqual(out.read(row['image']), picture)

    def test_promoted_playlist_station_scrubs_its_own_short_credential(self):
        text = ('#EXTM3U\n#WORLDMEDIA-BACKUP:https://example.org/radio\n'
                '#EXTINF:-1 group-title="xyz" tvg-logo="https://images.example.org/xyz.png",Station xyz\n'
                'https://example.org/main?sig=xyz\n'
                '#EXTINF:-1,Edited p42\nhttps://example.org/edited?sig=p42\n')
        self.save_list(text=text)
        edited_id = self.store.list()[0]['items'][1]['id']
        edits = {'version': 1, 'stations': {edited_id: {'main': 'https://example.org/replacement'}}}
        self.write_profile([], **{'worldmedia.stationstreams.v1': json.dumps(edits)})
        result = self.export()
        self.assertEqual(result['promoted_backups'], 1)
        with zipfile.ZipFile(result['path']) as out:
            desc, = json.loads(out.read('pack.json'))['playlists']
            m3u = out.read(desc['file']).decode()
            self.assertIn('https://example.org/radio', m3u)
            self.assertIn('https://example.org/replacement', m3u)
            self.assertNotIn('xyz', m3u)
            self.assertNotIn('p42', m3u)

    def test_short_secret_is_local_and_real_secret_scrubs_other_favorites(self):
        secret = 'OriginalProviderAccessToken'
        fields = dict(title='Station xyz', custom_name='xyz', playlist_name='xyz', categories=['xyz', 'Music'],
                      artwork_url='https://example.org/xyz.png')
        rows = [favorite(id='one:xyz', stream_url='https://example.org/a?sig=xyz', **fields),
                favorite(id='two:xyz', **fields),
                favorite(id='three:' + secret, title=secret, custom_name=secret, categories=[secret], playlist_name=secret,
                         artwork_url='https://example.org/' + secret + '.png')]
        self.save_list(text=self.stream + '#EXTINF:-1,Hidden\nhttps://example.org/a?token=' + secret + '\n')
        result = self.export(favorites=rows, name=secret, description=secret, categories=['xyz', secret])
        self.assertNotIn('xyz', result['withheld_names'] + result['placeholder_names'])
        with zipfile.ZipFile(result['path']) as out:
            raw = out.read('pack.json')
            self.assertNotIn(secret.encode(), raw)
            doc = json.loads(raw)
            self.assertEqual((doc['name'], doc['description'], doc['categories']), ('Media Pack', '', ['xyz']))
            one, two, three = doc['favorites']
            self.assertNotIn('xyz', json.dumps(one))
            self.assertEqual(one['categories'], ['Music'])
            for field, value in fields.items():
                self.assertEqual(two[field], value)
            self.assertEqual(three['title'], 'Untitled')

    def test_publication_guard_rejects_real_signatures_in_images_and_playlist_text(self):
        signed = 'https://example.org/live?sig=xyz'
        plex = 'https://example.org/part?X-Plex-Token=testOnlyAccessToken1'
        path = 'https://example.org/live/subscriber/passwordSample/420.ts'
        selector = '6a1610bebdf296985fd95603'
        urls = [signed, plex, path, 'https://example.org/a?apikey=rotating%26access',
                'https://example.org/a?token=' + MIXED48, 'https://user:pw@example.org/a',
                'https://example.org/a?hdnea=exp%3D123~hmac%3DqueryHmacExample',
                'https://example.org/a?next=' + quote('https://nested.example.org/a?sig=s42', safe=''),
                'https://example.org/hdnts=exp=999~hmac=privateHmacExample/live.m3u8',
                'https://example.org/a?key=' + selector]
        rows = [self.row] + [favorite(id=f'hidden{i}', stream_url=url) for i, url in enumerate(urls)]
        self.images.save('One', png(), station_id=self.row['id'])
        session = 'local-test-session'
        unsigned = 'eyJhbGciOiJub25lIn0.e30.'
        encrypted = 'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4R0NNIn0..aW5pdGlhbC12ZWN0.Y2lwaGVydGV4dA.dGFnLXRhZy10YWc'
        for marker in (session, '%6c' + session[1:], signed, quote(signed, safe=''), 'sig=xyz', 'sig%3dxyz',
                       'key=' + selector, plex, 'X-Plex-Token=testOnlyAccessToken1',
                       'testOnlyAccessToken1', 'passwordSample', 'rotating&access', 'rotating%26access', MIXED48,
                       'user:pw', 'privateHmacExample', 'queryHmacExample', 'sig=s42', JWT, unsigned, encrypted,
                       'ghp_' + 'A' * 24):
            with self.subTest(marker=marker), patch.object(
                    self.images, 'read', return_value=(png() + marker.encode(), 'image/png', '.png')):
                with self.assertRaisesRegex(ValueError, 'session token'):
                    packs.export_pack({'name': 'Guard', 'favorites': rows}, self.paths, self.store, self.images,
                                      token=session)
        self.save_list(text=self.stream.replace(',One', ',One ' + MIXED48))
        with self.assertRaisesRegex(ValueError, 'session token'):
            self.export(favorites=rows)
        self.assertEqual(self.download_files(), [])

    def test_placeholder_guards_copied_tokens_in_metadata_and_picture_bytes(self):
        token = 'copiedSampleKey'
        row = favorite(id='one', title='Station ' + token, stream_url='https://example.org/a/token/' + token,
                       custom_name='Sports', categories=['Games', token], playlist_name=token)
        with zipfile.ZipFile(self.export(favorites=[row])['path']) as out:
            raw = out.read('pack.json')
            self.assertNotIn(token.encode(), raw)
            pending, = json.loads(raw)['favorites']
            self.assertEqual((pending['custom_name'], pending['categories']), ('Sports', ['Games']))
        self.images.save('One', png(), station_id='one')
        signed = 'https://example.org/live?sig=xyz'
        for copied in (token, signed, 'sig=xyz'):
            with patch.object(self.images, 'read', return_value=(png() + copied.encode(), 'image/png', '.png')):
                with self.assertRaisesRegex(ValueError, 'session token'):
                    self.export(favorites=[{**row, 'backup_urls': [signed]}])
        self.assertEqual(len(self.download_files()), 1)

    def test_placeholder_import_rejects_conflicting_or_invalid_fields(self):
        row = favorite(needs_url=True, stream_url='')
        for fields in [dict(stream_url='https://example.org/?token=secret'), dict(backup_urls=['file:///x']),
                       dict(streamUrl='javascript:bad'), dict(artwork_url='https://example.org/?token=secret'),
                       dict(needs_url=1), dict(id='computer:x'), dict(title=' '), dict(type='web'),
                       dict(title='x' * 301), dict(custom_name='x' * 81), dict(delivery='invalid'),
                       dict(source='computer'), dict(source='browser'), dict(needsUrl=True),
                       dict(categories=[None]), dict(custom_name=[]), dict(image='images/missing.png')]:
            with self.subTest(fields=fields), self.assertRaises(ValueError):
                self.load(archive({'favorites': [{**row, **fields}]}))

    def test_public_placeholders_scrub_query_and_path_credentials(self):
        samples = [
            ('https://example.org/a?apikey=rotating%26access', 'rotating&access'),
            ('https://example.org/a?src=' + JWT, JWT),
            ('https://example.org/a/hdnts=exp=999~hmac=privateHmacExample/live.m3u8', 'privateHmacExample'),
            ('https://example.org/live/subscriber/passwordSample/420.ts', 'passwordSample'),
        ]
        rows = [favorite(id=f'protected:{i}', title='Channel ' + secret, custom_name='X' * 79 + secret,
                         artwork_url='https://images.example.org/' + quote(secret, safe='') + '.png',
                         stream_url=url) for i, (url, secret) in enumerate(samples)]
        report = self.export(favorites=rows, categories=['Sports', samples[0][1]])
        self.assertEqual(report['placeholders'], len(samples))
        with zipfile.ZipFile(report['path']) as out:
            raw = out.read('pack.json')
            for url, secret in samples:
                for value in (url, secret, quote(secret, safe='')):
                    self.assertNotIn(value.encode(), raw)
                    self.assertNotIn(value, json.dumps(report))
            doc = json.loads(raw)
            self.assertEqual(doc['categories'], ['Sports'])
            for row in doc['favorites']:
                self.assertEqual((row['title'], row['custom_name'], row['artwork_url']), ('Untitled', '', ''))

    def test_private_main_with_token_backup_does_not_become_placeholder(self):
        local = ['computer:recording', 'http://localhost/a', 'http://127.0.0.1/a', 'http://10.27.1.1/a',
                 'file:///C:/song.mp3', 'javascript:play()', 'data:text/plain,x', 'https://user:pass@example.org/a']
        rows = [favorite(id=f'private:{i}', stream_url=url,
                         backup_urls=['https://example.org/a?token=sampleBackupToken']) for i, url in enumerate(local)]
        self.assertEqual(self.export(favorites=rows)['summary']['favorites'], 0)

    def test_withheld_public_favorites_round_trip_without_merging_empty_links(self):
        base = 'https://tv.example.org/'
        paths = ['a?' + key + '=privateSample' for key in ('user', 'pass', 'account', 'sid', 'auth', 'token')]
        paths += ['a?next=https%3A%2F%2Fexample.org%2Fgo%3Ftoken%3DprivateSample',
                  'a?url=http://localhost/test', 'a#token=privateSample', 'a?quality=<bad>',
                  'a?x=unescaped space', 'a%5Cb', 'a?x=' + HEX64, 'pass/privateSample/extra/index.m3u8']
        paths += ['a#', 'a?token=%2525252525252540']
        bases = [base, 'http://8.8.8.8/', 'https://[2606:4700::1111]:8443/']
        backups = [base + 'backup?user=otherAccount', 'http://192.168.1.2/secret',
                   'https://login:password@example.org/backup', 'file:///home/private']
        rows = [favorite(id=f'tv:{i}', type='tv', stream_url=bases[i % len(bases)] + paths[i % len(paths)],
                         backup_urls=[backups[i % len(backups)]]) for i in range(121)]
        self.write_profile(rows + [self.row])
        result = self.export(media_types=['tv'])
        self.assertEqual((result['summary']['favorites'], result['placeholders']), (121, 121))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual(doc['media_types'], ['tv'])
            for marker in (*bases, 'privateSample', 'otherAccount', HEX64):
                self.assertNotIn(marker, json.dumps(doc))
            for row in doc['favorites']:
                self.assertTrue(row['needs_url'])
                self.assertEqual(row['stream_url'], '')
                self.assertNotIn('backup_urls', row)
        restored = self.load(Path(result['path']).read_bytes())
        self.assertEqual(restored['placeholders'], 121)
        self.assertEqual([row['destination_id'] for row in restored['favorites']], [row['id'] for row in rows])

    def test_copied_account_is_scrubbed_from_new_placeholder_but_remains_local(self):
        row = favorite(id='tv:channel', title='My AccountAlice', stream_url='https://example.org/a?account=AccountAlice')
        result = self.export(favorites=[row, favorite(title='AccountAlice')])
        with zipfile.ZipFile(result['path']) as out:
            pending, public = json.loads(out.read('pack.json'))['favorites']
        self.assertTrue(pending['needs_url'])
        self.assertEqual((pending['title'], public['title']), ('Untitled', 'AccountAlice'))

    def test_unescaped_withheld_address_is_scrubbed_when_copied_into_placeholder_metadata(self):
        address = 'https://example.org/a?quality=unescaped space'
        row = favorite(id='tv:raw', title=address, stream_url=address, custom_name='Copy of ' + address)
        result = self.export(favorites=[row])
        with zipfile.ZipFile(result['path']) as out:
            pending, = json.loads(out.read('pack.json'))['favorites']
        self.assertTrue(pending['needs_url'])
        self.assertEqual((pending['title'], pending['custom_name']), ('Untitled', ''))

    def test_placeholder_authority_and_control_exclusions(self):
        hosts = ['tv.lan', 'tv.local', 'localhost', '127.1', '0x7f000001', '169.254.1.2', '10.0.0.4',
                 '[::1]', '[fe80::1]', '[fd00::1]', '[::ffff:192.168.1.2]', 'user:pass@example.org',
                 '[2606:4700::1111]extra', '[v1.example.org]']
        urls = ['https://' + host + '/a?token=abc' for host in hosts]
        urls += ['blob:https://example.org/a', 'file:///music/a', 'javascript:alert(1)', 'data:audio/mp3,x',
                 'https://example.org/a\r', 'https://example.org/a%0d', 'https://example.org/a?token=x\x01',
                 'https://example.org/a?token=a%250Ab', 'https://example.org/a?token=%25252525250A',
                 'https://example.org/a?token=x\u202ey', 'https://example.org/a?token=x%E2%80%AEy']
        rows = [favorite(id=f'bad{i}', stream_url=u, backup_urls=['https://example.org/a?user=hidden'])
                for i, u in enumerate(urls)]
        rows += [favorite(id='browser:page', stream_url='https://example.org/page', source='browser'),
                 favorite(id='web:page', stream_url='https://example.org/page', stream_kind='web')]
        rows += [favorite(id=f'other{i}', stream_url='https://example.org/a?user=private', **fields)
                 for i, fields in enumerate([dict(source='browser'), dict(source='computer'), dict(stream_kind='web')])]
        self.assertEqual(self.export(favorites=rows)['summary']['favorites'], 0)

    def test_playlist_results_cover_partial_skipped_duplicate_and_scrubbed_names(self):
        hidden = '#EXTINF:-1,Hidden\nhttps://example.org/a?user=Sam42\n'
        self.save_list('Mixed', self.stream + hidden)
        self.save_list('Sam42', '#EXTM3U\n' + hidden, 'second.m3u8')
        self.save_list('Ready', self.stream.replace('/radio', '/tv'), 'third.m3u8')
        result = self.export()
        self.assertCountEqual(result['playlist_results'], [
            dict(name='Mixed', status='partial', added=1, skipped=1),
            dict(name='Untitled playlist', status='skipped', added=0, skipped=1),
            dict(name='Ready', status='added', added=1, skipped=0)])
        raw = Path(result['path']).read_bytes()
        target = PlaylistStore(self.paths.state_root / 'other')
        added = packs.import_pack(raw, target, self.images)['playlist_results']
        self.assertEqual([(r['status'], r['added']) for r in added], [('added', 1)] * 2)
        repeated = packs.import_pack(raw, target, self.images)['playlist_results']
        self.assertEqual([(r['status'], r['added'], r['duplicate']) for r in repeated], [('skipped', 0, True)] * 2)
        desc = playlist('Sam42')
        report = self.load(archive({'playlists': [desc]}, [(desc['file'], '#EXTM3U\n' + hidden)]))
        self.assertEqual(report['playlist_results'], [dict(name='Untitled playlist', status='skipped', added=0, skipped=1)])

    def test_playlist_reports_scrub_cross_playlist_credentials_and_encoded_addresses(self):
        hidden = '#EXTINF:-1,Hidden\nhttps://example.org/other?user=Sam42\n'
        self.save_list('Sam42')
        self.save_list('Provider', '#EXTM3U\n' + hidden, 'provider.m3u8')
        self.save_list('https%253A%252F%252Fexample.org%252F', self.stream.replace('/radio', '/tv'), 'url.m3u8')
        results = self.export()['playlist_results']
        self.assertEqual([r['name'] for r in results].count('Untitled playlist'), 2)
        private = self.export(include_tokens=True)['playlist_results']
        self.assertEqual([r['name'] for r in private].count('Untitled playlist'), 2)
        descriptions = [playlist('Sam42', 'playlists/ready.m3u8'), playlist('Provider', 'playlists/provider.m3u8'),
                        playlist('https%253A%252F%252Fexample.org%252F', 'playlists/url.m3u8')]
        for include_tokens in (False, True):
            rows = [self.stream, '#EXTM3U\n' + hidden, '#EXTM3U\n']
            raw = archive({'playlists': descriptions, 'include_tokens': include_tokens},
                          [(desc['file'], text) for desc, text in zip(descriptions, rows)])
            result = packs.import_pack(raw, PlaylistStore(self.paths.state_root / str(include_tokens)), self.images)
            self.assertEqual([r['name'] for r in result['playlist_results']],
                             ['Untitled playlist', 'Provider', 'Untitled playlist'])
            self.assertEqual(result['playlist_results'][-1],
                             dict(name='Untitled playlist', status='skipped', added=0, skipped=0))

    def test_playlist_reports_match_the_added_streams_when_an_id_is_repeated(self):
        self.save_list()
        duplicate = {**playlist('Same streams', 'playlists/duplicate.m3u8'), 'id': HEX64}
        partial = {**playlist('New streams', 'playlists/new.m3u8'), 'id': HEX64}
        hidden = '#EXTINF:-1,Hidden\nhttps://example.org/other?user=Sam42\n'
        raw = archive({'playlists': [duplicate, partial]}, [
            (duplicate['file'], self.stream),
            (partial['file'], self.stream.replace('/radio', '/tv') + hidden)])
        self.assertEqual(self.load(raw)['playlist_results'], [
            dict(name='Same streams', status='skipped', added=0, skipped=1, duplicate=True),
            dict(name='New streams', status='partial', added=1, skipped=1)])
        expected = dict(name='Community', status='skipped', added=0, skipped=0)
        self.assertIn(expected, self.export(media_types=['audio'])['playlist_results'])

    def test_saved_public_override_does_not_export_original_stream_token_as_metadata(self):
        secret = 'OriginalProviderAccessToken'
        original = 'https://example.org/original?token=' + secret
        replacement = 'https://example.org/replacement'
        row = favorite(title='Channel ' + secret, stream_url=original)
        edits = {'version': 1, 'stations': {row['id']: {'main': replacement}}}
        self.write_profile([row], **{'worldmedia.stationstreams.v1': json.dumps(edits)})
        result = self.export()
        self.assertEqual(result['placeholders'], 0)
        with zipfile.ZipFile(result['path']) as out:
            raw = out.read('pack.json')
            self.assertNotIn(secret.encode(), raw)
            saved, = json.loads(raw)['favorites']
            self.assertEqual(saved['stream_url'], replacement)

    def test_private_playlist_and_withheld_name_limit(self):
        url = ('https://epg.provider.plex.tv/library/parts/6a1610bebdf296985fd95603-6785867ad3749c9bdd4d2ed1/'
               '?X-Plex-Token=testOnlyAccessToken1')
        text = '#EXTM3U\n#EXTINF:-1,ONE Championship TV\n' + url + '\n'
        self.save_list(text=text)
        rows = [favorite(id=f'tv:{i}', title=f'Channel {i}', stream_url=url) for i in range(15)]
        report = self.export(favorites=rows)
        self.assertEqual(len(report['withheld_names']), 10)
        self.assertIn('ONE Championship TV', report['withheld_names'])
        self.assertEqual(report['omitted_streams'], 16)
        private = self.export(include_tokens=True)
        with zipfile.ZipFile(private['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertIn(url, out.read(doc['playlists'][0]['file']).decode())
        target = PlaylistStore(self.paths.state_root / 'second')
        result = packs.import_pack(Path(private['path']).read_bytes(), target, self.images)
        self.assertEqual(result['summary']['playlists'], 1)
        self.assertEqual(result['omitted_urls'], 0)
        self.assertEqual(target.list()[0]['items'][0]['stream_url'], url)

    def test_private_transfer_still_filters_unsafe_addresses(self):
        unsafe = ['http://localhost/x', 'http://127.1/x', 'http://192.168.0.25/live', 'http://[::1]/a',
                  'file:///C:/music/a.mp3', 'javascript:play()', 'data:text/plain,x', 'C:\\media\\a.mp3',
                  'https://user:pass@cdn.example.org/x', 'https://cdn.example.org/a\n',
                  'https://cdn.example.org/a%0d', 'https://cdn.example.org/play?token=abc&next=http://localhost',
                  'https://cdn.example.org/play?token=abc&password=secret', 'https://cdn.example.org/play?sig=a%0Ab']
        result = self.export(favorites=[favorite(id=f'bad{i}', stream_url=u) for i, u in enumerate(unsafe)],
                             include_tokens=True)
        public = self.export(favorites=[favorite(id=f'bad{i}', stream_url=u) for i, u in enumerate(unsafe[:10])])
        self.assertEqual((public['placeholders'], public['summary']['favorites']), (0, 0))
        self.assertEqual(result['omitted_streams'], len(unsafe))
        self.assertEqual((result['placeholders'], result['summary']['favorites']), (2, 2))
        restored = self.load(Path(result['path']).read_bytes())
        self.assertEqual([row['id'] for row in restored['favorites']], ['bad11', 'bad12'])
        self.assertTrue(all(row['needs_url'] and not row['stream_url'] for row in restored['favorites']))
        with self.assertRaisesRegex(ValueError, 'Invalid pack options'):
            self.export(include_tokens='true')
        with self.assertRaisesRegex(ValueError, 'Invalid pack options'):
            self.load(archive({'include_tokens': 1}))
        for url in unsafe[:11]:
            with self.subTest(url=url), self.assertRaises(ValueError):
                self.load(archive({'include_tokens': True, 'favorites': [favorite(stream_url=url)]}))

    def test_private_token_exceptions_preserve_address_guards_and_banner_privacy(self):
        base = 'https://cdn.example.org/'
        unsafe = [
            'blob:https://cdn.example.org/asset', 'http://169.254.2.3/stream',
            base + 'a/%252e%252e/stream?token=abc',
            base + 'play?token=a/../b',
            base + 'play?token=a%2F%250Ab',
            base + 'play?password-token=secret',
            base + 'play?token=abc~password=secret',
            base + 'play?url=https%3A%2F%2Fother.example.org%2Fstream&token=abc',
            base + 'https%3A%2F%2Fother.example.org%2Fstream?token=abc',
        ]
        for url in unsafe:
            with self.subTest(url=url):
                self.assertFalse(packs._PackFilter(include_tokens=True).address(url))
        url = base + 'play?X-Plex-Token=testOnlyAccessToken1'
        titles = [url, 'cdn.example.org/play?token=short', 'token=short', 'testOnlyAccessToken1',
                  'Channel testOnlyAccessToken1', 'https%3A%2F%2Fcdn.example.org', 'Local News']
        result = self.export(favorites=[favorite(id=f'row{i}', title=title, stream_url=url)
                                        for i, title in enumerate(titles)])
        self.assertEqual(result['withheld_names'], ['Local News'])
        with zipfile.ZipFile(result['path']) as out:
            self.assertNotIn(b'testOnlyAccessToken1', out.read('pack.json'))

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
        self.assertEqual(result['summary'], dict(playlists=1, favorites=1, categories=2, images=1, placeholders=0))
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
                         dict(playlists=0, favorites=0, categories=0, images=0, placeholders=0))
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
                self.assertEqual(result['summary'], dict(playlists=2, categories=0, favorites=145, images=1, placeholders=0))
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
            pending, row = json.loads(out.read('pack.json'))['favorites']
            self.assertTrue(pending['needs_url'])
            self.assertEqual((row['id'], row['title'], row['custom_name']), ('new', 'One FM', 'Latest'))
            self.assertEqual(row['backup_urls'], ['https://example.org/ok'])
            self.assertFalse(row['artwork_url'])

    def test_public_parameters_and_withheld_addresses_on_export_and_import(self):
        base = 'https://example.org/fm'
        public = [base + '?format=aac', base + '?channel=123']
        withheld = [';session=private', '/pass=private', '/secret=private', '/%74oken/private',
                    '/auth/private', '/api_key/private', '/key/private', '/session/a1b2c3d4e5f6a7b8c9d0',
                    '?token=abc', '?sig=xyz', '?custom_sig=9876543210abcdef', '?format=aac&password=p',
                    '?p=' + HEX64, '?sec=' + MIXED48, '?data=' + JWT, '/fm;provider_signature=private']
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
        pending = [row for row in doc['favorites'] if row.get('needs_url')]
        self.assertGreaterEqual(len(pending), 2)
        self.assertTrue(all(row['stream_url'] == '' and 'backup_urls' not in row for row in pending))
        for favorites in ([row for row in doc['favorites'] if row['stream_url']], result['favorites']):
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
                    '?p=' + HEX64, '?sec=' + MIXED48, '?data=' + JWT, '?contact=listener%40example.com',
                    '?wmsAuthSign=c2VydmVyX3RpbWU9', '?next=http://127.0.0.1/x', '?X-Amz-Signature=abc', '?name=a%0ab',
                    '?%74oken=abc', '?token=%7Bdefault%7D', '?api%2Ekey=abc', '?X-Plex-Token=abc',
                    '?format=aac;token=abc', '?format=aac%3Btoken%3Dabc', '?format=%2561ac', '?%2574oken=abc',
                    '?url=https%3A%2F%2Fcdn.example.org%2Fx%3F%2574oken%3Dabc', '?url=%2F%2F127.0.0.1/x',
                    '?url=https://127.0.0.1/x', '?hdnea=exp%3D1~acl%3D*~hmac%3Dabc', '/provider_signature/abc']
        private = ['http://provider.example/live/alice/secret99/12345.ts', 'http://192.168.1.10/live.m3u8',
                   'http://10.0.0.2/fm']
        for url in [base + suffix for suffix in withheld] + private:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        rows = [favorite(id=f'w{i}', stream_url=base + suffix) for i, suffix in enumerate(withheld)]
        rows += [favorite(id=f'p{i}', stream_url=url) for i, url in enumerate(private)]
        exported = self.export(favorites=rows)
        reasons = exported['withheld_reasons']
        self.assertGreater(exported['placeholders'], 0)
        self.assertEqual((exported['summary']['favorites'], exported['omitted_urls']), (exported['placeholders'], len(rows)))
        self.assertEqual(sum(reasons.values()), len(rows))
        self.assertEqual(reasons['not_public_address'], 2)
        self.assertGreaterEqual(reasons['credential_path'], 1)
        self.assertGreaterEqual(reasons['credential'], 10)
        self.assertNotIn('example', json.dumps(reasons))
        with zipfile.ZipFile(exported['path']) as out:
            bundle = b''.join(out.read(n) for n in out.namelist())
        for marker in (b'example.org/fm', b'secret99', b'192.168', b'10.0.0.2'):
            self.assertNotIn(marker, bundle)
        # Independently authored rows are filtered the same way on import.
        result = self.load(archive({'favorites': rows[:len(withheld)]}))
        self.assertEqual((result['favorites'], result['omitted_urls']), ([], len(withheld)))
        self.assertEqual(sum(result['withheld_reasons'].values()), len(withheld))

    # Real-world public addresses from iptv-org, Free-TV, Radio Browser and FAST-TV
    # services. v0.2.10 withheld every one of these (issue report: 2717 withheld).
    REAL_PUBLIC = [
        # AWS MediaPackage: 32-hex channel ID in the path.
        'https://d2abcxyz.cloudfront.net/out/v1/1a2b3c4d5e6f7890abcdef1234567890/index.m3u8',
        # AWS MediaTailor / Rakuten / Xumo: 40-hex playback configuration ID in the path.
        'https://d39g1vxj2ef6in.cloudfront.net/v1/master/3fec3e5cac39a52b2132f9c66c83dae043dc17d4/'
        'prod-rakuten-stitched/master.m3u8?ads.xumo_channelId=88883104',
        # DistroTV on MediaTailor with its ad video selector.
        'https://d35j504z0x2vu2.cloudfront.net/v1/master/0bc8e8376bd8417a1b6761138aa41c26c7309312/'
        'jbn-anime/playlist.m3u8?ads.vf=nn5CUAdOxVu',
        # Amagi playout with ad template macros.
        'https://amg30483-amg30483c23-amgplt0794.playout.now3.amagi.tv/ts-ap-s1-n1/playlist/'
        'amg30483-amg30483c23-amgplt0794/playlist.m3u8?ads.appname=[APP_NAME]&ads.appversion=[APP_VERSION]'
        '&ads.device_id={{DEVICE_ID}}&ads.gdpr=0',
        # Wurl (Samsung TV Plus) and Samsung's FreeWheel parameters.
        'https://fueltv-fueltv-5-nl.samsung.wurl.tv/playlist.m3u8',
        'https://d4whmvwm0rdvi.cloudfront.net/10007/99951318/hls/master.m3u8?ads._fw_app_bundle=web.xumo.com'
        '&ads._fw_content_language=en&ads._fw_did={DEVICE_ID}&ads._fw_content_rating=',
        # Pluto TV with a concrete device UUID and a session macro.
        'http://cfd-v4-service-channel-stitcher-use1-1.prd.pluto.tv/stitch/hls/channel/5d2cb7ac552e3773bc48982e/'
        'master.m3u8?appName=web&appVersion=unknown&clientTime=0&deviceDNT=0'
        '&deviceId=6c2d1028-30d3-11ef-9cf5-e9ddff8ff496&deviceMake=Chrome&serverSideAds=false&sid=%7BPSID%7D',
        # Plex, Stirr (Google DAI), Tubi.
        'https://epg.provider.plex.tv/library/parts/5e20b730f2f8d5003d739db7-646fab0a6a3b8a0001fe8ab3.m3u8',
        'https://dai.google.com/linear/hls/event/cb1zPkuvTzO6-AqvXsZ3xw/master.m3u8',
        'https://aegis-cloudfront-1.tubi.video/a53514a7-f2aa-4d34-802e-c2b5594fc0d7/playlist.m3u8',
        # Akamai /hls/live/<event id>/<name>/<variant> is not an Xtream subscriber path.
        'https://racingvic-i.akamaized.net/hls/live/598695/racingvic/1500.m3u8',
        'https://vidaa.kableone.com/hls/live/2111218/YrfMusic/1.m3u8',
        # Unified Streaming, Azure Media Services and BBC packager selectors.
        'https://directos.divinity.es/orilinear04/live/linear04/main/main.isml/main-audio_spa=128000-video=1500000.m3u8',
        'https://aprende-usea.streaming.media.azure.net/9317ea3f-03a0-4266-9292-ac97a0e41c4d/'
        'output-manifest.ism/manifest(format=m3u8-cmaf).m3u8',
        'https://vs-hls-pushb-uk-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_one_scotland_hd/pc_hd_abr_v2.m3u8',
        'https://sabconetanw.cdn.mangomolo.com/news/smil:news.stream.smil/chunklist_b250000_t64MjQwcA==.m3u8',
        # YouTube and public directory names that are not secrets.
        'https://www.youtube.com/watch?v=oUdd3CsxYaE',
        'https://www.youtube.com/user/euronewsit/live',
        'https://emisja.btb.j00r.us/iptv/session/2/hls.m3u8',
        'https://takeoff.jetstre.am/?account=OmroepAssen&file=OmroepAssenTV/playlist.m3u8&output=playlist.m3u8'
        '&protocol=https&service=webdav&type=live',
        # Radio Browser / Icecast / Shoutcast / StreamTheWorld / AdsWizz.
        'https://icecast.radiofrance.fr/franceinter-hifi.aac?id=radiofrance',
        'https://server9.emitironline.com:19482/stream?cb=1708722000350',
        'https://breakz-high.rautemusik.fm/?ref=rb-djclubcharts0326',
        'https://stream.radios.rs:9038/;*.mp3',
        'http://usa9.fastcast4u.com/proxy/jamz?mp=/1',
        'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURK_SC?/',
        'https://kexp.streamguys1.com/kexp160.aac?listenerid=f4bcb5c771d830fbdd4195088a946ea6&awparams=companionAds%3Atrue',
        'https://stream-al.hellorayo.co.uk/kerrang.aac?direct=true&aw_0_1st.skey=1602676850'
        '&aw_0_awz.listenerid=~LSID~&aw_0_1st.playerid=~PLAYER_ID~',
        'https://tv.mitvparaguay.com/hls?device_id=dev-461bff6d-cacc-48ea-94b8-02271afb3525&id=snt',
        # Podcast enclosure with tracking parameters, and an Internet Archive file.
        'https://dts.podtrac.com/redirect.mp3/traffic.megaphone.fm/NPR1234567890.mp3?updated=1700000000'
        '&utm_source=podcast&awCollectionId=1234&awEpisodeId=5678',
        'https://archive.org/download/old_time_radio_01/episode_01.mp3',
    ]
    REAL_PUBLIC_ART = [
        'https://static.wikia.nocookie.net/logopedia/images/2/27/TRT_Radyo_1_logo.svg/revision/latest/'
        'scale-to-width-down/300?cb=20211026160210',
        'https://play-lh.googleusercontent.com/dPiQ01OUKZVfRZUbbb-EVK5g9miS_K-xrxHgmBbynGG-GQ53yt3GzFKr0zUTnb-xswQ=s200-rw',
        'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRLDeG4UfceNKx39_KEr8RQhM3QX5kSdpK6zQ&usqp=CAU',
        'https://nl.nostalgie.be/icons/icon-144x144.png?v=f2b073e495322d52deec159c8bdcaf20',
        'http://www.r101.it/favicon_7.ico?v=1722509814243',
    ]
    SENSITIVE_URLS = [
        # Signed JWTs in the path or in any query value.
        'https://fastly.live.brightcove.com/123/us-east-1/456/' + JWT + '/master.m3u8',
        'https://cache1a.netplus.ch/tok_' + JWT + '/live/eds/tvm3/browser-HLS8/tvm3.m3u8',
        'https://cdn.example.net/live.m3u8?data=' + JWT,
        # Credential, signature and session keys.
        'https://cdn.example.net/live/mono.m3u8?token=test-only-token',
        'https://cdn.example.net/live/index.m3u8?wmsAuthSign=c2VydmVyX3RpbWU9MTIvMDEvMjAyNg',
        'https://cdn.example.net/181224/smil:x.smil/playlist.m3u8?hdnts=st=1735898689~exp=1835898688~acl=*~hmac=f5fe24',
        'https://cdn.example.net/a.m3u8?hdnea=exp%3D1~acl%3D*~hmac%3Dabc',
        'https://bucket.s3.amazonaws.com/a.mp3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIA%2F20261204'
        '&X-Amz-Signature=abc123',
        'https://bucket.s3.amazonaws.com/a.mp3?X-Amz-Security-Token=FwoGZXIvYXdzE',
        'https://d1.cloudfront.net/a.m3u8?Policy=eyJTdGF0ZW1lbnQiOltd&Signature=abc&Key-Pair-Id=K2JCJMDEHXQW5F',
        'rtmp://splay-qukan.cztv.com/live/1792059352668052?auth_key=1886667371-a351173879224e5f-0-de13c2186941',
        'https://cdn.example.net/live.flv?auth_key=1886667371-a351173879224e5f-0-de13c2186941',
        'https://cdn.example.net/live.flv?txSecret=abc&txTime=65A0',
        'https://cdn.example.net/live/playlist.m3u8?wowzatokenhash=abc',
        'https://cdn.example.net/live.m3u8?md5=abc&expires=1700000000',
        'https://cdn.example.net/live.m3u8?sign=abc&t=1700000000',
        'https://api.example.net/play?access_token=abc', 'https://api.example.net/play?refresh_token=abc',
        'https://api.example.net/play?client_secret=abc', 'https://api.example.net/play?oauth_token=abc',
        'https://api.example.net/play?apikey=abc', 'https://api.example.net/play?api_key=abc',
        'https://api.example.net/play?key=abc', 'https://api.example.net/play?secret=abc',
        'https://api.example.net/play?bearer=abc', 'https://api.example.net/play?cookie=abc',
        'https://api.example.net/play?session=abc', 'https://api.example.net/play?session_id=abc',
        'https://api.example.net/play?sessionid=abc', 'https://api.example.net/play?sig=abc',
        'https://api.example.net/play?signature=abc', 'https://api.example.net/play?hmac=abc',
        'https://api.example.net/play?hash=abc', 'https://api.example.net/play?exp=1',
        'https://api.example.net/play?policy=abc', 'https://api.example.net/play?jwt=abc',
        'https://api.example.net/play?username=bob&password=pw', 'https://api.example.net/play?user=bob',
        'https://api.example.net/play?pass=pw', 'https://api.example.net/play?pwd=pw',
        'https://api.example.net/play?passwd=pw', 'https://api.example.net/play?login=bob',
        'https://api.example.net/play?email=bob%40mail.example', 'https://api.example.net/play?pin=1234',
        'https://api.example.net/play?code=abc', 'https://api.example.net/play?auth=abc',
        'https://api.example.net/play?auth_token=abc', 'https://api.example.net/play?token={TOKEN}',
        'https://api.example.net/play?contact=bob%40mail.example',
        # Digest-shaped secrets and signed tickets on any key.
        'https://cdn.example.net/stream/tv/master.m3u8?p=' + HEX64 + '&u=sample-user',
        'http://cdn.example.net:9981/stream/channelid/123?profile=pass&ticket=' + 'AB' * 20,
        'https://www.dailymotion.com/cdn/live/video/x98rt88.m3u8?sec=' + MIXED48,
        # Credentials in the path and chained packager selectors.
        'https://cdn.example.net/token/abc123/live.m3u8', 'https://cdn.example.net/session/9f8e7d6c5b4a39281706/index.m3u8',
        'https://cdn.example.net/main.isml/main-audio=1-token=abc.m3u8',
        # Userinfo, Xtream Codes subscriber paths, private hosts, fragments, nested private URLs.
        'https://user:pass@cdn.example.net/live.m3u8', 'https://user@cdn.example.net/live.m3u8',
        'http://provider.example/live/alice/secret99/12345.ts', 'http://provider.example/live/alice/secret99/12345',
        'http://provider.example/movie/alice/secret99/777.mkv', 'http://provider.example/series/alice/secret99/42.mp4',
        'http://provider.example:8080/live/1234567890/example-password/10208.m3u8',
        'http://192.168.1.5/live.m3u8', 'http://10.0.0.2/fm', 'http://172.16.0.1/fm', 'http://127.0.0.1/fm',
        'http://localhost/fm', 'http://tuner.local/fm', 'http://intranet.lan/fm', 'http://[::1]/fm',
        'file:///C:/music/a.mp3', 'data:audio/mpeg;base64,AAAA', 'https://cdn.example.net/live.m3u8#token=abc',
        'https://cdn.example.net/play?src=rtmp%3A%2F%2Fuser%3Apw%40origin.example%2Flive',
        'https://cdn.example.net/play?u=file%3A%2F%2F%2FC%3A%2Fprivate.m3u8',
        'https://cdn.example.net/play?url=http%3A%2F%2F192.168.1.5%2Flive.m3u8',
    ]

    def test_real_world_public_streams_and_art_are_shared_on_export_and_import(self):
        for url in self.REAL_PUBLIC + self.REAL_PUBLIC_ART:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), url)
        art = self.REAL_PUBLIC_ART
        text = '#EXTM3U\n' + ''.join(f'#EXTINF:-1 tvg-logo="{art[i % len(art)]}",Channel {i}\n{url}\n'
                                     for i, url in enumerate(self.REAL_PUBLIC))
        self.save_list(text=text)
        rows = [favorite(id=f'real:{i}', stream_url=url, artwork_url=art[i % len(art)])
                for i, url in enumerate(self.REAL_PUBLIC)]
        exported = self.export(favorites=rows)
        self.assertEqual((exported['omitted_urls'], exported['omitted_streams'], exported['withheld_reasons']), (0, 0, {}))
        self.assertEqual(exported['summary']['favorites'], len(rows))
        with zipfile.ZipFile(exported['path']) as out:
            doc = json.loads(out.read('pack.json'))
            m3u = out.read(doc['playlists'][0]['file']).decode()
        self.assertEqual([f['stream_url'] for f in doc['favorites']], self.REAL_PUBLIC)
        for url in self.REAL_PUBLIC + art:
            self.assertIn(url, m3u)
        dest = PlaylistStore(self.root / 'real' / 'playlists.json')
        imported = packs.import_pack(Path(exported['path']).read_bytes(), dest, self.images)
        self.assertEqual((imported['omitted_urls'], imported['omitted_streams']), (0, 0))
        self.assertEqual([i['stream_url'] for i in imported['playlists'][0]['items']], self.REAL_PUBLIC)
        self.assertEqual([f['stream_url'] for f in imported['favorites']], self.REAL_PUBLIC)

    def test_real_secrets_and_private_targets_stay_withheld(self):
        for url in self.SENSITIVE_URLS:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        public = 'https://archive.org/download/old_time_radio_01/episode_01.mp3'
        rows = [favorite(id=f's{i}', stream_url=url) for i, url in enumerate(self.SENSITIVE_URLS)]
        # A secret main address with a public backup keeps the favorite through backup promotion.
        rows.append(favorite(id='kept', stream_url=self.SENSITIVE_URLS[0], backup_urls=[public]))
        exported = self.export(favorites=rows)
        self.assertEqual(exported['summary']['favorites'], 1 + exported['placeholders'])
        self.assertEqual(exported['omitted_streams'], len(self.SENSITIVE_URLS))
        self.assertEqual(exported['promoted_backups'], 1)
        self.assertGreaterEqual(exported['withheld_reasons']['credential'], 40)
        with zipfile.ZipFile(exported['path']) as out:
            bundle = b''.join(out.read(n) for n in out.namelist())
            *pending, kept = json.loads(out.read('pack.json'))['favorites']
            self.assertTrue(pending)
            self.assertTrue(all(row['needs_url'] and row['stream_url'] == '' for row in pending))
        self.assertEqual((kept['id'], kept['stream_url']), ('kept', public))
        for marker in (b'eyJ', b'test-only-token', b'wmsAuthSign', b'hdnts', b'X-Amz', b'secret99', b'192.168', b'sample-user',
                       b'user:pass', b'abc123', b'mail.example', b'127.0.0.1', b'localhost'):
            self.assertNotIn(marker, bundle)
        # Import refuses a pack with a private host outright; parameter secrets are withheld per row.
        hidden = [row for row in rows[:-1] if packs._public_address(row['stream_url'])]
        self.assertGreaterEqual(len(hidden), 50)
        result = self.load(archive({'favorites': hidden}))
        self.assertEqual((result['favorites'], result['omitted_streams']), ([], len(hidden)))
        for row in rows[:-1]:
            if not packs._public_address(row['stream_url']):
                with self.subTest(url=row['stream_url']), self.assertRaises(ValueError):
                    self.load(archive({'favorites': [row]}))

    def test_unlisted_query_keys_pass_plain_values_but_not_tokens(self):
        shared = [
            'https://racingvic-i.akamaized.net/hls/live/598695/racingvic/1500.m3u8?utm_source=guide&vid=12345',
            'https://stream.example.org/live.m3u8?ads.partner=roku',
            'https://stream.example.org/live.m3u8?aw_0_1st.station=fip&aw_0_1st.genre=rock',
            'https://stream.example.org/live.m3u8?t=120&ads.foo=roku',
            'https://stream.example.org/live.m3u8?slot=my-station-name-2024',
            'https://stream.example.org/live.m3u8?slot=News-Talk-Radio2-2024',
            'https://stream.example.org/live.m3u8?vid=1.0&mp=/1',
            'https://stream.example.org/live.m3u8?vid=publicselectors',
            'https://stream.example.org/live.m3u8?slot=Classic+Rock+Music',
            'https://stream.example.org/live.m3u8?vid={DEVICE_ID}',
        ]
        for url in shared:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), url)
        withheld = [
            'https://stream.example.org/live.m3u8?custom_sig_val=9f86d081884c7d659a2feaa0c55ad015',
            'https://stream.example.org/live.m3u8?token=12345',
            'https://stream.example.org/live.m3u8?vid=9f86d081884c7d659a2feaa0c55ad015',
            'https://stream.example.org/live.m3u8?blob=a1B2c3D4e5F6g7H8',
            'https://stream.example.org/live.m3u8?blob=QWxhZGRpbjpvcGVu/c2VzYW1l',
            'https://stream.example.org/live.m3u8?blob=9876543210abcdef',
            'https://stream.example.org/live.m3u8?blob=qZvKpRmWxTnYsJbH',
            'https://stream.example.org/live.m3u8?blob=qzvkprmwxtnysjbh',
            'https://stream.example.org/live.m3u8?blob=QZVKPRMWXTNYSJBH',
            'https://stream.example.org/live.m3u8?blob=qZvKpRmW-xTnYsJb',
            'https://stream.example.org/live.m3u8?blob=qZvKpRmW_xTnYsJb',
            'https://stream.example.org/live.m3u8?blob=a1b2c3d4-e5f6g7h8',
            'https://stream.example.org/live.m3u8?blob=qzvkprmw%2Bxtnysjb',
            'https://stream.example.org/live.m3u8?blob=qZvKpRm+WxTnYsJb',
            'https://stream.example.org/live.m3u8?vid=a%40b.example',
        ]
        for url in withheld:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        self.assertEqual(packs._parameter_problem('vid=9f86d081884c7d659a2feaa0c55ad015'), 'opaque_token')

    def test_withholds_short_secrets_and_nested_or_disguised_private_addresses(self):
        base = 'https://stream.example.org'
        unsafe = [
            base + '/live.m3u8?authorization=abc',
            base + '/live.m3u8?account=short',
            base + '/live.m3u8?ticket=short',
            base + '/live.m3u8?unknown=Zm9vYmFyYmF6cXV4MTIz',
            base + '/live.m3u8#',
            base + '/session/short/live.m3u8',
            base + '/live/u/p/123.ts;variant=1',
            base + '/hls/live/123/p/456.m3u8',
            base + '/u/p/123.ts',
            base + '/password==.mp3',
            base + '/audio=128000-auth-token-id=abc.m3u8',
            base + '/redirect/https%3A%2F%2F127.0.0.1/stream',
            base + '/play?url=' + quote('https://public.example.org/a#', safe=''),
            base + '/play?src=' + quote('prefix:https://localhost/a', safe=''),
            base + '/play?url=127.0.0.1/live',
            base + '/play?redirect=tuner.local/live',
            base + '/play?next=0x7f000001/live',
            base + '/play?vid=127.0.0.1/live',
            base + '/play?vid=tuner.local/live',
            base + '/play?vid=/token/short/live',
            base + '/play?vid=/session/short/live',
            base + '/play?redirectUri=%5B::1%5D/live',
            base + '/play?url=' + quote('https://public.example.org/play?url=http://127.0.0.1/a', safe=''),
            'https://\uff11\uff12\uff17.\uff10.\uff10.\uff11/fm',
            'https://[::ffff:127.0.0.1]/fm',
        ]
        for url in unsafe:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        marker = 'private-sample'
        row = favorite(id=JWT, title=f'News rtmp://user:{marker}@stream.example.org/live',
                       custom_name=f'Name //user:{marker}@stream.example.org/live',
                       stream_url=base + '/live.m3u8', backup_urls=[base + '/play?ticket=' + marker])
        result = self.export(favorites=[row])
        with zipfile.ZipFile(result['path']) as out:
            bundle = b''.join(out.read(name) for name in out.namelist())
        self.assertNotIn(marker.encode(), bundle)
        self.assertNotIn(JWT.encode(), bundle)

    def test_every_portable_favorite_type_exports_and_local_files_are_counted(self):
        rows = [
            favorite(id='rb:fip', type='radio', source='radio-browser',
                     stream_url='https://icecast.radiofrance.fr/fip-hifi.aac?id=radiofrance'),
            favorite(id='iptv:pluto', type='tv', source='iptv-org',
                     stream_url='https://service-stitcher.clusters.pluto.tv/stitch/hls/channel/5ca673e4d0bd6c2689c94ce3/'
                                'master.m3u8?deviceId=6c2d1028-30d3-11ef-9cf5-e9ddff8ff496&sid=%7BPSID%7D'),
            favorite(id='ia:otr', type='audio', source='internet-archive',
                     stream_url='https://archive.org/download/old_time_radio_01/episode_01.mp3'),
            favorite(id='pod:ep', type='audio', source='gpodder',
                     stream_url='https://dts.podtrac.com/redirect.mp3/traffic.megaphone.fm/NPR1.mp3?utm_source=podcast'),
            favorite(id='lv:book', type='audio', source='librivox',
                     stream_url='https://archive.org/download/book_librivox/book_01_64kb.mp3'),
            favorite(id='nasa:clip', type='video', source='nasa',
                     stream_url='https://images-assets.nasa.gov/video/a1b2c3d4e5f60718293a4b5c6d7e8f90/orig.mp4?v=1'),
            favorite(id='pt:clip', type='video', source='peertube',
                     stream_url='https://peertube.example.org/static/streaming-playlists/hls/'
                                '0b7c1e52-3f0a-4c55-9d7e-0a1b2c3d4e5f/master.m3u8'),
            favorite(id='yt:live', type='video', source='playlist', stream_url='https://www.youtube.com/watch?v=oUdd3CsxYaE'),
            favorite(id='computer:abc', type='audio', source='computer', stream_url='computer:abc'),
            favorite(id='computer:def', type='video', source='computer', stream_url='computer:def'),
        ]
        exported = self.export(favorites=rows)
        self.assertEqual(exported['summary']['favorites'], len(rows) - 2)
        self.assertEqual((exported['local_favorites'], exported['omitted_urls'], exported['omitted_streams']), (2, 0, 0))
        with zipfile.ZipFile(exported['path']) as out:
            doc = json.loads(out.read('pack.json'))
        self.assertEqual([f['id'] for f in doc['favorites']], [r['id'] for r in rows[:-2]])
        self.assertEqual({f['type'] for f in doc['favorites']}, {'radio', 'tv', 'audio', 'video'})
        self.assertEqual(self.export(favorites=rows[:2])['local_favorites'], 0)

    def test_local_favorites_in_computer_stars_file_are_counted_once_per_type(self):
        audio, video, movie, legacy = ('a' * 24, 'b' * 24, 'c' * 24, 'd' * 24)
        folder = self.paths.state_root / 'state'
        folder.mkdir(parents=True, exist_ok=True)
        stars = [{'id': key, 't': 1, 'seq': seq, 'snap': {'kind': kind, 'title': 'T'}}
                 for seq, (key, kind) in enumerate([(audio, 'audio'), (video, 'video'), (movie, 'Movie'),
                                                    (legacy, 'audio')], 1)]
        (folder / 'computer-stars.json').write_text(json.dumps({'version': 1, 'seq': 4, 'stars': stars}))
        save_profile_transfer({'worldmedia.favorites.v1': json.dumps([
            self.row, favorite(id='computer:' + legacy.upper(), type='audio', source='computer',
                               stream_url='computer:' + legacy)])}, self.paths)
        self.assertEqual(self.export()['local_favorites'], 4)
        self.assertEqual(self.export(media_types=['audio'])['local_favorites'], 2)
        self.assertEqual(self.export(media_types=['video'])['local_favorites'], 2)
        self.assertEqual(self.export(media_types=['radio'])['local_favorites'], 0)
        self.assertEqual(self.export(include_favorites=False)['local_favorites'], 0)
        self.assertEqual(self.export(favorites=[self.row])['local_favorites'], 0)
        (folder / 'computer-stars.json').write_text('{not json')
        exported = self.export()
        self.assertEqual((exported['local_favorites'], exported['summary']['favorites']), (1, 1))

    def test_compaction_keeps_transparent_pictures_png_at_every_tier(self):
        from worldmedia_catalog import _encode_png_rgba
        clear = _encode_png_rgba(2, 2, [b'\x00\x00\x00\x00' * 2] * 2)
        opaque = bytearray(png())
        self.assertTrue(packs._has_alpha(clear, 'image/png'))
        self.assertEqual(packs._has_alpha(bytes(opaque), 'image/png'), opaque[25] in (4, 6) or b'tRNS' in opaque)
        opaque[25] = 2
        self.assertFalse(packs._has_alpha(bytes(opaque).replace(b'tRNS', b'tEXt'), 'image/png'))
        self.assertFalse(packs._has_alpha(b'\xff\xd8\xff' + b'\x00' * 40, 'image/jpeg'))
        self.assertTrue(packs._has_alpha(b'RIFF\x00\x00\x00\x00WEBPVP8X\x0a\x00\x00\x00\x10' + b'\x00' * 20, 'image/webp'))
        self.assertFalse(packs._has_alpha(b'RIFF\x00\x00\x00\x00WEBPVP8 ' + b'\x00' * 20, 'image/webp'))
        with patch.object(packs, '_shrink_pack_image', return_value=None) as shrink:
            for tier in packs._SHRINK_TIERS:
                packs._tier_shrink(clear, 'image/png', tier, 'ffmpeg', float('inf'), threading.Event())
                self.assertEqual((shrink.call_args.kwargs['edge'], shrink.call_args.kwargs['codec']), (tier[0], 'png'))
            packs._tier_shrink(b'\xff\xd8\xff', 'image/jpeg', packs._SHRINK_TIERS[1], 'ffmpeg', float('inf'),
                               threading.Event())
            self.assertEqual((shrink.call_args.kwargs['edge'], shrink.call_args.kwargs['codec'],
                              shrink.call_args.kwargs['quality']), (384, 'mjpeg', 8))

    def test_compaction_applies_one_tier_to_all_oversized_pictures_and_spares_small_icons(self):
        pictures = self.big_pictures((210, 190, 170, 160))
        small, = self.big_pictures((112,))
        self.assertTrue(32 * 1024 < len(small) < 64 * 1024)
        rows = [favorite(id=f'station:{i}', title=f'Station {i}', stream_url=f'https://example.org/{i}')
                for i in range(5)]
        for row, data in zip(rows, pictures + [small]):
            self.images.save(row['title'], data, station_id=row['id'])
        base = Path(self.export(favorites=rows, include_images=False)['path']).stat().st_size
        calls = []

        def shrink(data, mime, ffmpeg_path, **options):
            calls.append((len(data), options['edge']))
            return png(shade=len(calls)), 'image/png', '.png'

        # Over budget by a little: v0.2.10 shrank only the single largest picture here.
        with patch.object(packs, 'MAX_ZIP', base + sum(map(len, pictures)) - 1024), \
                patch.object(packs, '_SHRINK_WORKERS', 1), \
                patch.object(packs, 'find_art_ffmpeg', return_value='ffmpeg'), \
                patch.object(packs, '_shrink_pack_image', side_effect=shrink):
            result = self.export(favorites=rows)
        self.assertEqual([edge for _, edge in calls], [512] * len(pictures))
        self.assertEqual([size for size, _ in calls], sorted(map(len, pictures), reverse=True))
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 5))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual(out.read(doc['favorites'][-1]['image']), small)

        # Force a second tier with distinct first-tier images. The same icon
        # remains untouched even though its size exceeds the old 32 KiB floor.
        first_tier = dict(zip(pictures, self.big_pictures((105, 103, 101, 99))))
        calls.clear()

        def shrink_again(data, mime, ffmpeg_path, **options):
            calls.append((len(data), options['edge']))
            value = first_tier[data] if options['edge'] == 512 else png(shade=len(calls))
            return value, 'image/png', '.png'

        with patch.object(packs, 'MAX_ZIP', base + len(small) + 24 * 1024), \
                patch.object(packs, '_SHRINK_WORKERS', 1), \
                patch.object(packs, 'find_art_ffmpeg', return_value='ffmpeg'), \
                patch.object(packs, '_shrink_pack_image', side_effect=shrink_again):
            result = self.export(favorites=rows)
        self.assertEqual([edge for _, edge in calls], [512] * 4 + [384] * 4)
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 5))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual(out.read(doc['favorites'][-1]['image']), small)

    # Public shapes the v0.2.11 filter withheld (issue #6: 2119 addresses, 22 favorites).
    FALSE_POSITIVES = [
        'http://s1.example-radio.com:8000/stream?sid=1', 'http://s1.example-radio.com:8000/;?sid=2',
        'https://service-stitcher.clusters.pluto.tv/stitch/hls/channel/5ca673e4d0bd6c2689c94ce3/master.m3u8'
        '?advertisingId=&appName=web&userId=&sid=&token=&deviceId=',
        'http://host.example.com:8000//stream', 'https://cdn.example.com//live/index.m3u8',
        'https://www.youtube.com/@LofiGirl/live', 'https://www.youtube.com/@some.handle-1/streams',
        'https://cdn.example.com/img/logo@2x.png', 'https://cdn.example.com/img/logo@3x.jpg',
        'https://cdn.example.com/hls/channel/1.m3u8', 'https://cdn.example.com/a/b/720.mp4',
        'https://cdn.example.com/live/x/y/1/index.m3u8', 'https://cdn.example.com/tv/news/2.m3u8',
        'https://cdn.example.com/channels/news/2.ts', 'https://cdn.example.com/playlist/news/3.m3u8',
        'https://cdn.example.com/live.m3u8?country_code=US&lang_code=en&region_code=CA&area_code=212&zip_code=90210',
        'https://cdn.example.com/live.m3u8?user_agent=Roku&ua=web', 'https://cdn.example.com/live.m3u8?hash=1700000000123',
        'https://cdn.example.com/live.m3u8?rnd=1234567890123456',
        'https://cdn.example.com/live.m3u8?trk=0b7c1e52-3f0a-4c55-9d7e-0a1b2c3d4e5f',
        'https://cdn.example.com/live.m3u8?title=Rock%20%26%20Roll', 'https://cdn.example.com/live.m3u8?title=Joe%27s',
        'https://cdn.example.com/live.m3u8?x=profile:main&y=metadata:1',
        'https://cdn.example.com/stream.mp3#.mp3', 'https://cdn.example.com/stream#live',
        'https://my_radio.example.com/stream',
    ]
    STILL_BLOCKED = [
        'http://s1.example.com:8000/stream?sid=12345', 'http://s1.example.com:8000/stream?sid=abc',
        'http://s1.example.com:8000/stream?sid=0b7c1e52-3f0a-4c55-9d7e-0a1b2c3d4e5f',
        'http://s1.example.com:8000/stream?sid=\u0661',
        'https://cdn.example.com/live.m3u8?userId=abc123', 'https://cdn.example.com/live.m3u8?token=secret',
        'https://cdn.example.com/live.m3u8?token', 'https://cdn.example.com/live.m3u8?api_key=abc',
        'https://cdn.example.com/live.m3u8?access_token=abc', 'https://cdn.example.com/live.m3u8?auth=abc',
        'https://cdn.example.com/live.m3u8?password=abc', 'https://cdn.example.com/live.m3u8?pass=abc',
        'https://cdn.example.com/live.m3u8?secret=abc', 'https://cdn.example.com/live.m3u8?sig=abc',
        'https://cdn.example.com/live.m3u8?signature=abc', 'https://cdn.example.com/live.m3u8?jwt=abc',
        'https://cdn.example.com/live.m3u8?session_id=abc', 'https://cdn.example.com/live.m3u8?hash=abc',
        'https://cdn.example.com/live.m3u8?hash=9f86d081884c7d659a2feaa0c55ad015', 'https://cdn.example.com/live.m3u8?code=abc',
        'https://cdn.example.com/live.m3u8?country_code=' + JWT, 'https://cdn.example.com/live.m3u8?rnd=' + HEX64,
        'https://cdn.example.com/live.m3u8?blob=' + JWT, 'https://cdn.example.com/live.m3u8?blob=qZvKpRmWxTnYsJbH',
        'https://cdn.example.com/live.m3u8?blob=9876543210abcdef', 'https://cdn.example.com/live.m3u8?blob=' + MIXED48,
        'https://cdn.example.com/live.m3u8?title=a%3Btoken%3Dabc', 'https://cdn.example.com/live.m3u8?x=file:///c',
        'https://cdn.example.com/live.m3u8?x=data:text/html', 'https://cdn.example.com/live.m3u8?x=%2F%2Fevil.example/a',
        'https://cdn.example.com/live.m3u8#token=abc', 'https://cdn.example.com/live.m3u8#access_token=abc',
        'https://cdn.example.com/live.m3u8#', 'https://cdn.example.com/live.m3u8#' + MIXED48,
        'https://cdn.example.com/live/redirect://evil.example/a', 'https://cdn.example.com/x/http://127.0.0.1/a',
        'https://cdn.example.com/user@mail.example/live', 'https://cdn.example.com/@a@mail.example/live',
        'https://cdn.example.com/mail@example.com', 'https://cdn.example.com/user:pass@host.example/live',
        'https://user:pass@cdn.example.com/live', 'https://cdn.example.com/@/live@home.example.org',
        'http://127.0.0.1:8000/stream?sid=1', 'http://localhost/x', 'http://my_radio.local/x', 'http://192.168.0.5/hls/channel/1.m3u8',
        'http://203.0.113.9:8080/live/user/pass/12345.ts', 'http://203.0.113.9:8080/movie/user/pass/123.mkv',
        'http://host.example.com:8080/user/pass/12345', 'http://host.example.com:8080/user/pass/12345.ts',
        'http://203.0.113.9/user/pass/12345', 'http://203.0.113.9/user/pass/12345.m3u8',
        'http://host.example.com:8080/hls/channel/1.m3u8', 'http://host.example.com:8080/a/b/720.mp4',
        'http://provider.example/live/user/pass/12345.ts', 'http://provider.example/series/user/pass/42',
        'https://cdn.example.com/user/pass/12345.ts', 'https://cdn.example.com//live/user/pass/12345.ts',
        'https://cdn.example.com/token/abc/live.m3u8', 'https://cdn.example.com/session/9f8e7d6c5b4a39281706/index.m3u8',
    ]

    def test_public_url_exceptions_do_not_mask_credentials_or_private_hosts(self):
        base = 'https://cdn.example.com'
        google_key = 'AIza' + 'A' * 35
        private = [
            base + '/watch.m3u8?sid=1234',
            base + '/watch.m3u8?country_code=sample-secret',
            base + '/watch.m3u8?blob=0b7c1e52-3f0a-4c55-9d7e-0a1b2c3d4e5f',
            base + '/watch.m3u8?blob=1234567890123456',
            base + '/watch.m3u8?' + JWT + '=',
            base + '/watch.m3u8?' + google_key + '=',
            base + '/watch.m3u8?channel=' + google_key,
            base + '/watch.m3u8#' + google_key,
            base + '/watch.m3u8#%74oken=abc',
            base + '/watch.m3u8?title=Rock%26token%3Dabc',
            base + '/watch.m3u8?channel=192.168.1.10/live',
            base + '/watch.m3u8?url=' + quote(base + '/watch.m3u8#token=abc', safe=''),
            base + '//192.168.1.10/live',
            base + '/session//sample/live',
            base + '/img/listener@2x.png.example/live',
            base + '/alice/sample/12345',
            base + '/alice/sample/720.mp4',
            base + '//live/alice/sample/12345/index.m3u8',
            base + '/hls/alice/12345.m3u8',
            'http://0x7f000001/live', 'http://[::1]/live', 'http://feeds.internal/live',
        ]
        for url in private:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')

    def test_public_shapes_that_were_withheld_are_shared_and_secrets_stay_blocked(self):
        for url in self.FALSE_POSITIVES:
            with self.subTest(url=url):
                shared = packs._share_url(url)
                self.assertEqual(shared, url.split('#', 1)[0])
        for url in self.STILL_BLOCKED:
            with self.subTest(url=url):
                self.assertEqual(packs._share_url(url), '')
        self.assertEqual(packs._parameter_problem('userId='), '')
        self.assertEqual(packs._parameter_problem('userId=abc123'), 'credential')
        self.assertEqual(packs._parameter_problem('sid=1', shoutcast=True), '')
        self.assertEqual(packs._parameter_problem('sid=1'), 'credential')
        self.assertEqual(packs._parameter_problem('sid=abc1'), 'credential')
        self.assertEqual(packs._parameter_problem('token'), 'credential')
        self.assertEqual(packs._parameter_problem('token=x'), 'credential')

    def test_false_positive_streams_export_and_logo_shapes_are_counted_apart(self):
        rows = [favorite(id=f'fp{i}', stream_url=url, artwork_url='//cdn.example.com/logo@2x.png')
                for i, url in enumerate(self.FALSE_POSITIVES)]
        rows.append(favorite(id='sp', stream_url='https://cdn.example.com/a.mp3',
                             artwork_url='/relative/logo.png'))
        rows.append(favorite(id='sp2', stream_url='https://cdn.example.com/b.mp3',
                             artwork_url='https://cdn.example.com/my logo.png'))
        exported = self.export(favorites=rows)
        self.assertEqual(exported['summary']['favorites'], len(rows))
        self.assertEqual((exported['omitted_urls'], exported['omitted_streams']), (0, 0))
        self.assertEqual(exported['omitted_logos'], 1)
        with zipfile.ZipFile(exported['path']) as out:
            doc = json.loads(out.read('pack.json'))
        by_id = {f['id']: f for f in doc['favorites']}
        self.assertEqual(by_id['fp0']['artwork_url'], 'https://cdn.example.com/logo@2x.png')
        self.assertEqual(by_id['sp']['artwork_url'], '')
        self.assertEqual(by_id['sp2']['artwork_url'], 'https://cdn.example.com/my%20logo.png')
        secret = self.export(favorites=[favorite(id='x', stream_url='https://cdn.example.com/a.mp3',
                                                 artwork_url='https://cdn.example.com/l.png?token=abc')])
        self.assertEqual((secret['omitted_urls'], secret['omitted_logos']), (1, 0))
        self.assertEqual(secret['withheld_reasons'], {'credential': 1})
        secret_paths = [
            'https://cdn.example.com/l.png#token=abc', 'https://user:pw@cdn.example.com/l.png',
            'https://cdn.example.com/token/abc/l.png', 'https://cdn.example.com/l.png?contact=listener%402x.png',
        ]
        secret = self.export(favorites=[favorite(id=f'secret{i}', stream_url='https://cdn.example.com/a.mp3',
                                                 artwork_url=url) for i, url in enumerate(secret_paths)])
        self.assertEqual((secret['omitted_urls'], secret['omitted_logos']), (len(secret_paths), 0))
        with zipfile.ZipFile(secret['path']) as out:
            self.assertTrue(all(not row['artwork_url'] for row in json.loads(out.read('pack.json'))['favorites']))
        # Imported packs stay strict about every address.
        with self.assertRaises(ValueError):
            self.load(archive({'favorites': [{**self.row, 'artwork_url': '//cdn.example.com/logo.png'}]}))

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
        # One uniform tier: every oversized picture (largest first) gets the same 512 px edge,
        # transparent RGBA pictures stay PNG, and the small icon stays byte-for-byte.
        self.assertEqual([data for data, _ in calls], [big, mid, medium])
        self.assertEqual({(o['edge'], o['codec']) for _, o in calls}, {(512, 'png')})
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 4))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            stored = [out.read(row['image']) for row in doc['favorites']]
        self.assertEqual(stored, [png(shade=3), png(shade=1), small, png(shade=2)])

    def test_compaction_shares_matching_shrunk_bytes_as_one_member(self):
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
        self.assertEqual(shrink.call_count, 2)
        self.assertEqual((result['skipped_images'], result['summary']['images']), (0, 1))
        with zipfile.ZipFile(result['path']) as out:
            doc = json.loads(out.read('pack.json'))
            self.assertEqual([out.read(row['image']) for row in doc['favorites']], [small, small, small])
            self.assertEqual(sum(name.startswith('images/') for name in out.namelist()), 1)

    def test_shrink_deadline_limits_ffmpeg_using_pipes(self):
        def time_out(cmd, **options):
            self.assertEqual(options['timeout'], 0.5)
            self.assertEqual(options['input'], png())
            self.assertEqual(cmd[cmd.index('-protocol_whitelist') + 1], 'pipe')
            self.assertEqual(cmd[cmd.index('-i') + 1], 'pipe:0')
            self.assertEqual(cmd[-1], 'pipe:1')
            raise subprocess.TimeoutExpired(cmd, options['timeout'], output=b'partial')

        with patch.object(packs.time, 'monotonic', return_value=10), \
                patch.object(packs.subprocess, 'run', side_effect=time_out) as run:
            self.assertIsNone(packs._shrink_pack_image(png(), 'image/png', 'ffmpeg', deadline=10.5))
            self.assertIsNone(packs._shrink_pack_image(png(), 'image/png', 'ffmpeg', deadline=10))
        run.assert_called_once()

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
