import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addFavorite, addFavorites, clearCache, getState, initState, removeAllFavorites, removeFavorite, STORAGE_KEYS,
} from '../src/lib/state.js';
import {
  addFavoriteToGroup, createFavoriteGroup, deleteFavoriteGroup, favoriteGroupsSnapshot, renameFavoriteGroup,
} from '../src/lib/favorite-groups.js';
import { favoriteName } from '../src/lib/favorite-names.js';
import { renameFavorite } from '../src/lib/favorite-rename.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { MAX_PROFILE_BYTES, REMOVED_FAVORITES_KEY } from '../src/lib/profile-storage.js';
import { getPersistenceWarnings } from '../src/lib/persistence-notice.js';
import { stationStreamDocument, writeStationStreamEdits } from '../src/lib/station-stream-addresses.js';
import { removedFavorites, restoreRemovedEntries } from '../src/lib/removed-favorites.js';

function storage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
}

test.beforeEach(async t => {
  const old = globalThis.localStorage;
  globalThis.localStorage = storage();
  await initState();
  t.after(() => { clearCache(); globalThis.localStorage = old; });
});

const tv = {
  id: 'playlist:tv', title: 'Cinemax', source: 'playlist', type: 'tv', stream_url: 'https://tv.example/live',
  _extra: { artworkUrl: 'https://tv.example/logo.png', playlistName: 'Local channels' },
};
const edit = {
  main: 'https://tv.example/custom', backups: ['https://tv.example/alt'],
  notes: { 'https://tv.example/alt': 'Local feed' },
};

for (const bulk of [false, true]) {
  test((bulk ? 'Remove all' : 'Un-star') + ' saves metadata across profile reload and restores in order', async () => {
    addFavorite(tv);
    addFavorite({ ...tv, id: 'other', title: 'Other', stream_url: '', needsUrl: true });
    const news = createFavoriteGroup('News').group;
    const films = createFavoriteGroup('Films').group;
    addFavoriteToGroup(tv.id, news.id);
    addFavoriteToGroup(tv.id, films.id);
    renameFavorite(tv.id, 'Movie night');
    writeStationStreamEdits(new Map([[tv.id, edit]]));
    const original = structuredClone(getState().favorites[1]);
    const start = Date.now();
    if (bulk) assert.equal(removeAllFavorites().removed, 2);
    else assert.ok(removeFavorite(tv.id));
    const entries = removedFavorites();
    assert.equal(entries.length, bulk ? 2 : 1);
    if (bulk) assert.equal(entries[0].item.needsUrl, true);
    const entry = entries.at(-1);
    assert.deepEqual(entry.item, original);
    assert.equal(entry.index, 1);
    assert.equal(entry.customName, 'Movie night');
    assert.deepEqual(entry.groupNames, ['News', 'Films']);
    assert.deepEqual(entry.groupIds, [news.id, films.id]);
    assert.deepEqual(entry.streamEdit, edit);
    assert.ok(entry.removedAt >= start && entry.removedAt <= Date.now());
    renameFavoriteGroup(news.id, 'Headlines');
    deleteFavoriteGroup(films.id);
    const profile = captureProfileStorage(localStorage);
    globalThis.localStorage = storage();
    restoreProfileStorageValues(profile, localStorage);
    await initState();
    assert.deepEqual(removedFavorites(), entries);
    const result = restoreRemovedEntries(removedFavorites(), { bulk: true });
    assert.equal(result.restored, entries.length);
    assert.equal(result.incomplete, false);
    assert.deepEqual(getState().favorites.map(item => item.id), ['other', tv.id]);
    assert.equal(favoriteName(tv.id), 'Movie night');
    assert.deepEqual(favoriteGroupsSnapshot().namesOf(tv.id), ['Headlines', 'Films']);
    assert.deepEqual(stationStreamDocument().edits.get(tv.id), edit);
    assert.deepEqual(removedFavorites(), []);
  });
}

test('the latest 100 unique removals survive, and re-starring prunes history', () => {
  const items = Array.from({ length: 101 }, (_, i) => ({ ...tv, id: 'tv:' + i }));
  addFavorite(tv);
  removeFavorite(tv.id);
  addFavorites(items);
  removeAllFavorites();
  assert.equal(removedFavorites().length, 100);
  assert.ok(!removedFavorites().some(entry => entry.item.id === tv.id));
  const item = removedFavorites()[10].item;
  addFavorite({ ...item, title: 'Fresh' });
  assert.equal(removedFavorites().length, 99);
  removeFavorite(item.id);
  assert.equal(removedFavorites()[0].item.title, 'Fresh');
  assert.equal(new Set(removedFavorites().map(entry => entry.item.id)).size, 100);
  clearCache();
  assert.equal(localStorage.getItem(REMOVED_FAVORITES_KEY), null);
});

test('failed favorite writes leave history untouched and bulk restore respects available room', () => {
  addFavorite(tv);
  const save = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    if (key === STORAGE_KEYS.favorites) throw new Error('disk full');
    save(key, value);
  };
  assert.equal(removeFavorite(tv.id), false);
  assert.deepEqual(removedFavorites(), []);
  localStorage.setItem = save;
  removeFavorite(tv.id);
  addFavorites(Array.from({ length: 1000 }, (_, i) => ({ ...tv, id: 'full:' + i })));
  assert.equal(restoreRemovedEntries(removedFavorites()).leftOut, 1);
  assert.equal(removedFavorites()[0].item.id, tv.id);
  assert.ok(!getState().favorites.some(item => item.id === tv.id));
});

test('restore all reverses separate removals using the indices at each removal', () => {
  const items = ['a', 'b', 'c', 'd'].map(id => ({ ...tv, id }));
  addFavorites(items);
  removeFavorite('a');
  removeFavorite('c');
  assert.deepEqual(removedFavorites().map(entry => entry.item.id), ['c', 'a']);
  restoreRemovedEntries(removedFavorites(), { bulk: true });
  assert.deepEqual(getState().favorites.map(item => item.id), ['a', 'b', 'c', 'd']);
});

test('restoring filtered entries in either order uses the surviving neighbors', () => {
  addFavorites(['a', 'b', 'c', 'd'].map(id => ({ ...tv, id })));
  removeFavorite('a');
  removeFavorite('c');
  const [c, a] = removedFavorites();
  assert.equal(restoreRemovedEntries([a]).restored, 1);
  assert.equal(restoreRemovedEntries([a]).restored, 0);
  assert.equal(restoreRemovedEntries([c]).restored, 1);
  assert.deepEqual(getState().favorites.map(item => item.id), ['a', 'b', 'c', 'd']);
});

test('oversized history leaves the rest of the profile transferable and budget failures are visible', () => {
  localStorage.setItem(REMOVED_FAVORITES_KEY, '[' + ' '.repeat(MAX_PROFILE_BYTES) + ']');
  assert.deepEqual(removedFavorites(), []);
  addFavorite(tv);
  assert.equal(captureProfileStorage(localStorage)[REMOVED_FAVORITES_KEY], undefined);
  localStorage.setItem(STORAGE_KEYS.settings, ' '.repeat(MAX_PROFILE_BYTES - 80));
  assert.ok(removeFavorite(tv.id));
  assert.deepEqual(removedFavorites(), []);
  assert.match(JSON.stringify(getPersistenceWarnings()), /Profile storage is full/);
});

test('profile transfer excludes local files, discards malformed entries and deduplicates by ID', () => {
  const local = { item: { id: 'computer:local', type: 'audio', title: 'Local' }, removedAt: 3 };
  const portable = { item: tv, removedAt: 2 };
  localStorage.setItem(REMOVED_FAVORITES_KEY, JSON.stringify([
    { item: tv, removedAt: 1 }, local, portable, null, { item: {} },
  ]));
  assert.deepEqual(removedFavorites(), [local, portable]);
  assert.ok(!captureProfileStorage(localStorage)[REMOVED_FAVORITES_KEY].includes('computer:local'));
  localStorage.setItem(REMOVED_FAVORITES_KEY, 'bad data');
  assert.deepEqual(removedFavorites(), []);
  addFavorite(tv);
  removeFavorite(tv.id);
  assert.equal(removedFavorites()[0].item.title, tv.title);
});
