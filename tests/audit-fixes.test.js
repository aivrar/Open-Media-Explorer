import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  addFavorite,
  clearCache,
  getState,
  initState,
  isFavorite,
  removeFavorite,
  STORAGE_KEYS,
} from '../src/lib/state.js';
import { createFavoriteUndoManager } from '../src/lib/favorite-undo.js';
import { loadEqState, saveEqState, setScopedEq } from '../src/lib/eq-store.js';
import {
  stationStreamDocument,
  STATION_STREAMS_KEY,
  writeStationStreamEdits,
} from '../src/lib/station-stream-addresses.js';
import { createDashPlayback } from '../src/lib/dash-player.js';
import {
  addFavoriteToGroup,
  createFavoriteGroup,
  favoriteGroupsSnapshot,
  pruneFavoriteGroups,
} from '../src/lib/favorite-groups.js';
import { renameFavorite, pruneFavoriteNames } from '../src/lib/favorite-rename.js';
import { favoriteNamesSnapshot } from '../src/lib/favorite-names.js';

function installMemoryStorage() {
  const map = new Map();
  const storage = {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
  };
  const prev = globalThis.localStorage;
  globalThis.localStorage = storage;
  return {
    storage,
    restore() { globalThis.localStorage = prev; },
  };
}

test('Favorite Undo restores custom stream edits, station EQ curves, and dismisses on clearCache', () => {
  const { restore } = installMemoryStorage();
  try {
    clearCache();
    const station = {
      id: 'radio-browser:undo-station-1',
      title: 'Test FM',
      source: 'radio-browser',
      type: 'radio',
      stream_url: 'https://orig.example/live.mp3',
      stream_kind: 'audio',
    };
    assert.equal(addFavorite(station), true);

    // Assign custom category, custom name, custom station EQ curve, and custom stream address.
    const grp = createFavoriteGroup('News');
    assert.equal(grp.ok, true);
    addFavoriteToGroup(station.id, grp.group.id);
    renameFavorite(station.id, 'My Test FM');
    const eq = loadEqState();
    const updatedEq = setScopedEq(
      eq,
      station.id,
      true,
      { preamp: 2, bands: [3, 1, 0, 0, 0, 0, 0, 0, 1, 2], q: Array(10).fill(1), bypassed: false },
    );
    saveEqState(updatedEq);
    const edits = new Map();
    edits.set(station.id, { main: 'https://custom.example/stream.aac', backups: ['https://backup.example/stream.mp3'] });
    writeStationStreamEdits(edits);

    let shown = 0;
    let hidden = 0;
    const undoMgr = createFavoriteUndoManager({
      timeoutMs: 0,
      onShow: () => { shown += 1; },
      onHide: () => { hidden += 1; },
    });

    assert.equal(removeFavorite(station.id), true);
    assert.equal(isFavorite(station.id), false);
    assert.equal(shown, 1);
    assert.equal(stationStreamDocument().edits.has(station.id), false);

    // Undo should restore favorite, custom stream edit, custom station EQ curve, group, and custom name.
    const res = undoMgr.undo();
    assert.equal(res.failed, false);
    assert.equal(res.restored, 1);
    assert.equal(isFavorite(station.id), true);
    assert.equal(favoriteGroupsSnapshot().inGroup(station.id, grp.group.id), true);
    assert.equal(favoriteNamesSnapshot().names.get(station.id), 'My Test FM');
    const restoredEdit = stationStreamDocument().edits.get(station.id);
    assert.equal(restoredEdit?.main, 'https://custom.example/stream.aac');
    assert.deepEqual(restoredEdit?.backups, ['https://backup.example/stream.mp3']);
    const restoredEq = loadEqState();
    assert.equal(restoredEq.favorites[station.id]?.preamp, 2);
    assert.equal(restoredEq.favorites[station.id]?.bands?.[0], 3);

    // Removing again and then clearing cache must dismiss the pending Undo toast.
    assert.equal(removeFavorite(station.id), true);
    assert.equal(undoMgr.hasPending(), true);
    clearCache();
    assert.equal(undoMgr.hasPending(), false);
    assert.ok(hidden >= 2);
    undoMgr.destroy();
  } finally {
    restore();
  }
});

test('createDashPlayback aborts before player.initialize when ownership is lost during load', async () => {
  let initialized = false;
  let owned = true;
  const fakeLibrary = {
    supportsMediaSource: () => true,
    MediaPlayer: () => ({
      create: () => ({
        initialize() { initialized = true; },
        destroy() {},
      }),
    }),
  };
  owned = false;
  const session = await createDashPlayback({}, '/api/v1/media/abc', {
    library: fakeLibrary,
    owns: () => owned,
  });
  assert.equal(initialized, false, 'stale DASH session must never initialize video element');
  assert.equal(session.player, null);
  session.destroy();
});

test('corrupt favorites JSON on initState does not prune portable categories or custom names', async () => {
  const { storage, restore } = installMemoryStorage();
  try {
    storage.setItem(STORAGE_KEYS.favorites, '{corrupt json');
    storage.setItem(STORAGE_KEYS.favoriteGroups, JSON.stringify({
      version: 1,
      groups: [{ id: 'g1', name: 'Jazz' }],
      assign: { 'radio-browser:keep-me': 'g1' },
    }));
    storage.setItem(STORAGE_KEYS.favoriteNames, JSON.stringify({
      version: 1,
      names: { 'radio-browser:keep-me': 'Smooth Jazz' },
    }));
    await initState();
    assert.equal(pruneFavoriteGroups(), false);
    assert.equal(pruneFavoriteNames(), false);
    assert.equal(favoriteGroupsSnapshot().inGroup('radio-browser:keep-me', 'g1'), true);
    assert.equal(favoriteNamesSnapshot().names.get('radio-browser:keep-me'), 'Smooth Jazz');
  } finally {
    clearCache();
    restore();
  }
});

test('CSS and overlay contracts for results-status width and Undo toast overlay', async () => {
  const libraryCss = await readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  const resultsStatusBlock = libraryCss.match(/\.results-status\s*\{[\s\S]*?\}/)?.[0] || '';
  assert.match(resultsStatusBlock, /flex:\s*1\s+1\s+auto;/);
  assert.match(resultsStatusBlock, /min-width:\s*0;/);
  assert.match(resultsStatusBlock, /block-size:\s*26px;/);
  assert.match(resultsStatusBlock, /overflow:\s*hidden;/);
  assert.doesNotMatch(resultsStatusBlock, /flex:\s*0\s+0\s+26px;/);

  const browserJs = await readFile(new URL('../src/modes/browser.js', import.meta.url), 'utf8');
  assert.match(browserJs, /\.favorite-undo-toast:not\(\[hidden\]\)/);

  const peertubeJs = await readFile(new URL('../src/adapters/peertube.js', import.meta.url), 'utf8');
  assert.match(peertubeJs, /if \(host\.includes\(':'\)\)/);
});
