import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FakeElement } from './helpers/fake-dom.js';
import {
  checkDueDynamicPlaylists,
  getPlaylistItems,
  getPlaylists,
  isDynamicPlaylist,
  isDynamicPlaylistDue,
  loadPlaylists,
  looksLikeOnlinePlaylistUrl,
  normalizeOnlinePlaylistUrl,
  playlistImportId,
  refreshPlaylist,
  resetPlaylistCacheForTests,
  updatePlaylistRefreshSettings,
} from '../src/lib/playlists.js';
import { addFavorite, getState, isFavorite, removeFavorite } from '../src/lib/state.js';
import { assignFavoriteToGroup, createFavoriteGroup, deleteFavoriteGroup, favoriteGroupsSnapshot } from '../src/lib/favorite-groups.js';
import { favoriteNamesSnapshot } from '../src/lib/favorite-names.js';
import { renameFavorite } from '../src/lib/favorite-rename.js';
import {
  buildPersonalControls,
  clearPersonalControls,
  formatUpdatedAgo,
  refreshResultMessage,
  syncPersonalControls,
} from '../src/modes/library/personal-controls.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
  };
}

test('normalizeOnlinePlaylistUrl and playlistImportId normalize GitHub blob links to raw URLs', async () => {
  const blobUrl = 'https://github.com/OwnerPlugins/pluto-tv-m3u/blob/main/pluto-vod-US.m3u';
  const rawUrl = 'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u';
  assert.equal(normalizeOnlinePlaylistUrl(blobUrl), rawUrl);
  assert.equal(normalizeOnlinePlaylistUrl(blobUrl + '?raw=true#L1'), rawUrl);
  assert.equal(
    normalizeOnlinePlaylistUrl('https://gist.github.com/alice/0123456789abcdef'),
    'https://gist.githubusercontent.com/alice/0123456789abcdef/raw',
  );
  assert.equal(looksLikeOnlinePlaylistUrl(blobUrl), true);
  assert.equal(looksLikeOnlinePlaylistUrl('https://example.org/live.m3u8'), false);
  const expectedId = createHash('sha256').update('link\n' + rawUrl).digest('hex');
  assert.equal(await playlistImportId(blobUrl, true), expectedId);
  assert.equal(await playlistImportId(rawUrl, true), expectedId);
});

test('refreshPlaylist updates matching Favorite stream_url while keeping Favorite membership, category and custom name', async (t) => {
  const prevStorage = globalThis.localStorage;
  const storage = createMemoryStorage();
  globalThis.localStorage = storage;
  const state = getState();
  const prevFavorites = state.favorites;
  state.favorites = [];
  await resetPlaylistCacheForTests();
  t.after(async () => {
    await resetPlaylistCacheForTests();
    state.favorites = prevFavorites;
    globalThis.localStorage = prevStorage;
  });

  const itemId = 'playlist:' + 'a'.repeat(64);
  const playlistId = '1'.repeat(64);
  const initialPlaylist = {
    id: playlistId,
    name: 'Pluto VOD',
    source_url: 'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u',
    refresh_mode: 'launch',
    refreshed_at: '2026-12-06T10:00:00Z',
    items: [{
      id: itemId,
      source: 'playlist',
      type: 'tv',
      title: 'Star Movie',
      description: 'Movies',
      stream_url: 'https://stitcher.pluto.tv/hls/ep1/master.m3u8?jwt=OLD_JWT',
      stream_kind: 'hls',
      delivery: 'live',
      _extra: { artworkUrl: 'https://images.pluto.tv/old.png' },
    }],
  };
  await loadPlaylists(async () => ({ playlists: [initialPlaylist] }));

  // Star the item, put it in a custom category, and give it a custom display name.
  const loadedItem = getPlaylistItems(playlistId)[0];
  assert.equal(addFavorite(loadedItem), true);
  const createdGroup = createFavoriteGroup('Sci-Fi');
  const groupId = createdGroup.group.id;
  assignFavoriteToGroup(itemId, groupId);
  renameFavorite(itemId, 'My Star Movie');

  const refreshedPlaylist = {
    ...initialPlaylist,
    refreshed_at: '2026-12-06T12:00:00Z',
    items: [{
      ...initialPlaylist.items[0],
      stream_url: 'https://stitcher.pluto.tv/hls/ep1/master.m3u8?jwt=FRESH_JWT',
      _extra: { artworkUrl: 'https://images.pluto.tv/new.png' },
    }],
  };

  let requested;
  const result = await refreshPlaylist(playlistId, async (path, options) => {
    requested = { path, options };
    return { playlist: refreshedPlaylist, stats: { total: 1, added: 0, updated: 1, removed: 0 } };
  });

  assert.equal(requested.path, '/api/v1/playlists/refresh');
  assert.deepEqual(requested.options, { method: 'POST', body: { id: playlistId } });
  assert.equal(result.stats.updated, 1);
  assert.equal(getPlaylistItems(playlistId)[0].stream_url, 'https://stitcher.pluto.tv/hls/ep1/master.m3u8?jwt=FRESH_JWT');

  // Favorite stays starred with its category and custom name, and now has the fresh JWT URL.
  assert.equal(isFavorite(itemId), true);
  const fav = getState().favorites.find((f) => f.id === itemId);
  assert.equal(fav.stream_url, 'https://stitcher.pluto.tv/hls/ep1/master.m3u8?jwt=FRESH_JWT');
  assert.equal(fav._extra.artworkUrl, 'https://images.pluto.tv/new.png');
  assert.equal(favoriteGroupsSnapshot().groupOf(itemId), groupId);
  assert.equal(favoriteNamesSnapshot().names.get(itemId), 'My Star Movie');

  // Failed refresh keeps existing items intact and records error.
  await assert.rejects(
    refreshPlaylist(playlistId, async () => { throw new Error('Network offline'); }),
    /Network offline/,
  );
  assert.equal(getPlaylistItems(playlistId).length, 1);
  assert.equal(getPlaylists()[0].last_refresh_error, 'Network offline');

  removeFavorite(itemId);
  deleteFavoriteGroup(groupId);
});

test('auto-refresh due-check respects manual, launch once-per-session, 6h and 24h schedules', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);

  const now = Date.parse('2026-12-06T12:00:00Z');
  const makeEntry = (id, mode, refreshedAt) => ({
    id,
    name: id,
    source_url: `https://example.org/${id}.m3u`,
    refresh_mode: mode,
    refreshed_at: refreshedAt,
    items: [],
  });

  const staticEntry = { id: 'static', name: 'Local', items: [] };
  const manualEntry = makeEntry('manual', 'manual', '2020-01-01T00:00:00Z');
  const launchEntry = makeEntry('launch', 'launch', '2026-12-06T11:59:00Z');
  const sixHourFresh = makeEntry('6h-fresh', '6h', '2026-12-06T08:00:00Z');
  const sixHourDue = makeEntry('6h-due', '6h', '2026-12-06T05:00:00Z');
  const dailyFresh = makeEntry('24h-fresh', '24h', '2026-12-06T00:00:00Z');
  const dailyDue = makeEntry('24h-due', '24h', '2026-12-05T10:00:00Z');

  assert.equal(isDynamicPlaylist(staticEntry), false);
  assert.equal(isDynamicPlaylist(manualEntry), true);
  assert.equal(isDynamicPlaylistDue(staticEntry, { now }), false);
  assert.equal(isDynamicPlaylistDue(manualEntry, { now }), false);
  assert.equal(isDynamicPlaylistDue(launchEntry, { now }), true);
  assert.equal(isDynamicPlaylistDue(sixHourFresh, { now }), false);
  assert.equal(isDynamicPlaylistDue(sixHourDue, { now }), true);
  assert.equal(isDynamicPlaylistDue(dailyFresh, { now }), false);
  assert.equal(isDynamicPlaylistDue(dailyDue, { now }), true);

  const all = [staticEntry, manualEntry, launchEntry, sixHourFresh, sixHourDue, dailyFresh, dailyDue];
  await loadPlaylists(async () => ({ playlists: all }));

  const refreshedIds = [];
  let active = 0;
  let maxActive = 0;
  const requestImpl = async (path, options) => {
    assert.equal(path, '/api/v1/playlists/refresh');
    const { id } = options.body;
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
    refreshedIds.push(id);
    if (id === '24h-due') throw new Error('Offline');
    const entry = all.find((p) => p.id === id);
    return {
      playlist: { ...entry, refreshed_at: new Date(now).toISOString() },
      stats: { total: 0, added: 0, updated: 0, removed: 0 },
    };
  };

  const firstRun = await checkDueDynamicPlaylists({ requestImpl, concurrency: 2, now: () => now });
  assert.deepEqual(refreshedIds.sort(), ['24h-due', '6h-due', 'launch']);
  assert.equal(firstRun.refreshed, 2);
  assert.equal(firstRun.failed, 1);
  assert.ok(maxActive <= 2);

  // Second run in the same session: launch does NOT run again, 6h-due was updated, only failed 24h-due is still due.
  refreshedIds.length = 0;
  const secondRun = await checkDueDynamicPlaylists({ requestImpl, concurrency: 2, now: () => now });
  assert.deepEqual(refreshedIds, ['24h-due']);
  assert.equal(secondRun.failed, 1);
});

test('updatePlaylistRefreshSettings persists schedule and UI shows dynamic controls only for dynamic playlists', async (t) => {
  await resetPlaylistCacheForTests();
  const prevDocument = globalThis.document;
  const prevUi = { ...ui };
  const prevSource = view.activeSource;
  const prevPlaylistId = view.playlistId;
  t.after(async () => {
    clearPersonalControls();
    Object.assign(ui, prevUi);
    view.activeSource = prevSource;
    view.playlistId = prevPlaylistId;
    globalThis.document = prevDocument;
    await resetPlaylistCacheForTests();
  });

  globalThis.document = {
    body: new FakeElement(),
    createElement(tag) {
      const node = new FakeElement('', tag);
      node.append = (...children) => children.forEach((child) => node.appendChild(child));
      node.replaceChildren = (...children) => { node.children = children; };
      return node;
    },
  };

  const dynamicList = {
    id: '2'.repeat(64),
    name: 'Pluto VOD',
    source_url: 'https://raw.githubusercontent.com/OwnerPlugins/pluto-tv-m3u/main/pluto-vod-US.m3u',
    refresh_mode: 'launch',
    refreshed_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
    items: [],
  };
  const staticList = {
    id: '3'.repeat(64),
    name: 'Local M3U',
    items: [],
  };
  await loadPlaylists(async () => ({ playlists: [dynamicList, staticList] }));

  view.activeSource = 'playlists';
  view.playlistId = staticList.id;
  buildPersonalControls();
  assert.equal(ui.playlistDynamicBar.hidden, true);

  view.playlistId = dynamicList.id;
  syncPersonalControls();
  assert.equal(ui.playlistDynamicBar.hidden, false);
  assert.equal(ui.playlistRefreshMode.value, 'launch');
  assert.match(ui.playlistDynamicBadge.textContent, /^Live - Updated 5m ago$/);

  // Changing to All playlists with multiple lists hides the single-playlist dynamic bar.
  view.playlistId = '';
  syncPersonalControls();
  assert.equal(ui.playlistDynamicBar.hidden, true);

  // Updating refresh settings updates the cached playlist.
  const updated = await updatePlaylistRefreshSettings(
    dynamicList.id,
    { refreshMode: '24h' },
    async (path, options) => {
      assert.equal(path, '/api/v1/playlists/refresh-settings');
      assert.deepEqual(options, { method: 'POST', body: { id: dynamicList.id, refresh_mode: '24h' } });
      return { playlist: { ...dynamicList, refresh_mode: '24h' } };
    },
  );
  assert.equal(updated.refresh_mode, '24h');
  view.playlistId = dynamicList.id;
  syncPersonalControls();
  assert.equal(ui.playlistRefreshMode.value, '24h');

  // Helper formatting checks.
  assert.equal(refreshResultMessage({ stats: { total: 480, added: 12, updated: 0, removed: 3 } }),
    'Updated 480 items (12 new, 3 removed).');
  assert.equal(refreshResultMessage({ stats: { total: 10, added: 0, updated: 0, removed: 0 } }),
    'Already up to date.');
  const base = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(formatUpdatedAgo('2026-12-06T11:59:40Z', base), 'just now');
  assert.equal(formatUpdatedAgo('2026-12-06T11:45:00Z', base), '15m ago');
  assert.equal(formatUpdatedAgo('2026-12-06T09:00:00Z', base), '3h ago');
  assert.equal(formatUpdatedAgo('2026-12-04T12:00:00Z', base), '2d ago');
});
