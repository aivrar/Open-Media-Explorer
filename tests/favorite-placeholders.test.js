import test from 'node:test';
import assert from 'node:assert/strict';
import { importMediaPack } from '../src/lib/packs.js';
import { getState, initState, savePlaceholderUrl, syncPlaylistFavorites } from '../src/lib/state.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { favoriteName } from '../src/lib/favorite-names.js';
import { favoriteGroupsSnapshot } from '../src/lib/favorite-groups.js';
import { applyStationImageList, prepareStationPictureKey, stationImageSourceFor } from '../src/lib/station-images.js';
import { isPlaceholderFavorite } from '../src/lib/station-stream-addresses.js';
import { saveStationStreams } from '../src/lib/station-stream-edit.js';
import { loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { playlistMatches } from '../src/modes/library/stream-addresses.js';
import { nextPlayableLibraryItem } from '../src/modes/library/computer.js';

const row = id => ({
  id, destination_id: id, title: 'ONE Championship TV', source: 'playlist', type: 'tv',
  needs_url: true, stream_url: '', delivery: 'live', categories: ['Sports'], custom_name: 'ONE HD',
});

test('import and restore keep unresolved favorites distinct and protect existing streams', async t => {
  const previous = globalThis.localStorage;
  const values = new Map();
  const storage = globalThis.localStorage = {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  t.after(async () => {
    globalThis.localStorage = previous;
    applyStationImageList({ images: [] });
    await resetPlaylistCacheForTests();
  });
  const working = { ...row('working'), stream_url: 'https://example.org/live', needs_url: false };
  storage.setItem('worldmedia.favorites.v1', JSON.stringify([working]));
  await initState();
  const img = { key: await prepareStationPictureKey('one'), id: '1'.repeat(32), v: '1' };
  const file = { name: 'test.zip', size: 1, arrayBuffer: async () => Uint8Array.of(1).buffer };
  const send = async path => {
    if (path === '/api/v1/station-images') return { images: [img] };
    if (path === '/api/v1/playlists') return { playlists: [] };
    assert.equal(path, '/api/v1/packs/import');
    return { name: 'Sports', categories: ['Sports'], favorites: [row('one'), row('working'), row('two')],
      summary: { placeholders: 2, images: 1 } };
  };
  const result = await importMediaPack(file, send);
  assert.equal(result.summary.placeholders, 2);
  assert.equal((await importMediaPack(file, send)).summary.placeholders, 0);
  const backup = captureProfileStorage(storage);
  values.clear();
  assert.equal(restoreProfileStorageValues(backup, storage), true);
  await initState();
  const [one, two, existing] = getState().favorites;
  assert.deepEqual(getState().favorites.map(f => f.id), ['one', 'two', 'working']);
  assert.equal(existing.stream_url, working.stream_url);
  assert.equal(one.needsUrl, true);
  assert.equal(one.stream_url, '');
  assert.equal(one.streamUrl, '');
  assert.equal(isPlaceholderFavorite(one), true);
  assert.equal(isPlaceholderFavorite(two), true);
  assert.equal(nextPlayableLibraryItem([one, two, existing], 'one'), existing);
  for (const change of [{ source: 'browser' }, { source: 'computer' }, { stream_kind: 'web' },
    { streamUrl: working.stream_url }, { stream_url: working.stream_url }]) {
    assert.equal(isPlaceholderFavorite({ ...one, ...change }), false);
  }
  await saveStationStreams(one, { main: working.stream_url }, { request: async (path, { body }) => {
    assert.equal(path, '/api/v1/playlists/validate-stream-addresses');
    assert.deepEqual(body.urls, [working.stream_url]);
  } });
  assert.equal(isPlaceholderFavorite(one), false);
  await saveStationStreams(one, { main: '' });
  assert.equal(isPlaceholderFavorite(one), true);
  const art = stationImageSourceFor(one);
  assert.ok(art);
  const url = 'https://media.example.org/live.mpd?token=local-only';
  let finishValidation;
  const inFlight = saveStationStreams(one, { main: working.stream_url }, {
    request: () => new Promise(resolve => { finishValidation = resolve; }),
  });
  savePlaceholderUrl('one', url);
  finishValidation();
  await assert.rejects(inFlight, /saved station changed/);
  assert.equal(syncPlaylistFavorites([{ ...one, title: 'Replacement', stream_url: working.stream_url }]), 0);
  await initState();
  const saved = getState().favorites[0];
  assert.equal(saved.id, 'one');
  assert.equal(saved.title, one.title);
  assert.equal(saved.streamUrl, url);
  assert.equal(saved.stream_url, url);
  assert.equal(saved.stream_kind, 'dash');
  assert.equal(saved.needsUrl, false);
  assert.equal(stationImageSourceFor(saved), art);
  assert.deepEqual(favoriteGroupsSnapshot().namesOf(saved.id), ['Sports']);
  assert.equal(favoriteName(saved.id), 'ONE HD');
  assert.throws(() => savePlaceholderUrl('working', url), /changed/);
});

test('playlist matches rank normalized titles across lists and exclude unusable and hidden rows', async t => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const channel = (id, title, extra = {}) => ({ id, title, type: 'tv', stream_url: 'https://example.org/' + id, ...extra });
  await loadPlaylists(async () => ({ playlists: [
    { id: 'a', name: 'Primary', items: [
      channel('bad', 'ONE Championship', { stream_url: 'javascript:x' }),
      channel('hidden', 'ONE Championship', { content_rating: 'explicit' }),
      ...Array.from({ length: 8 }, (_, i) => channel('other' + i, 'ONE: Championship - Extra ' + i)),
    ] },
    { id: 'b', name: 'Secondary', items: [channel('best', 'ONE-Championship [HD]'), channel('new', 'Cafe\u0301')] },
  ] }));
  const matches = playlistMatches('one championship TV', 'tv');
  assert.equal(matches.length, 6);
  assert.equal(matches[0].channel.id, 'best');
  assert.ok(matches.slice(1).every(({ channel }) => channel.id.startsWith('other')));
  assert.equal(playlistMatches('CAFE', 'tv')[0].channel.id, 'new');
  assert.deepEqual(playlistMatches('missing', 'tv'), []);
});
