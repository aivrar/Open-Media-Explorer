import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { moveFavoritesToNewIds } from '../src/lib/favorite-migration.js';
import { createStreamAddressEditor } from '../src/modes/library/stream-addresses.js';
import { applyStreamCandidate, connectMediaRelay, streamCandidatesForItem } from '../src/lib/media-failover.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { markDidNotPlay, didNotPlayAt, forgetLoadedDidNotPlay } from '../src/lib/did-not-play.js';
import {
  forgetLoadedPlayedStreams, lastPlayedStationAddress, rememberPlayedStationAddress, rememberPlayedStream, stationStreamLabel,
} from '../src/lib/played-streams.js';
import { addFavorite, clearCache, emit, getState, removeFavorite, setCurrentItem } from '../src/lib/state.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { importPlaylistFile, playlistForStream, removePlaylist } from '../src/lib/playlists.js';
import { MAX_STATION_STREAM_BYTES, stationStreamAddresses, stationStreamNotes, streamSourceNote, STATION_STREAMS_KEY } from '../src/lib/station-stream-addresses.js';
import { saveStationStreams } from '../src/lib/station-stream-edit.js';
import { refreshFailoverBadge } from '../src/modes/library/render.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';

const original = 'https://station.example/live.mp3';
const replacement = 'http://station.example/new.aac';
const backup1 = 'https://backup.example/one';
const backup2 = 'https://backup.example/two';
const station = {
  id: 'radio-browser:test-station', source: 'radio-browser', type: 'radio', title: 'Test FM',
  stream_url: original, stream_kind: 'audio', delivery: 'live',
  _extra: { codec: 'MP3', bitrate: 128 },
};

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function setup(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const favorites = getState().favorites;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  forgetLoadedPlayedStreams();
  forgetLoadedDidNotPlay();
  t.after(() => {
    getState().favorites = favorites;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
}

test('saved addresses follow the station ID, transfer with the profile, and clear with local cache', async (t) => {
  setup(t);
  assert.equal(addFavorite(station), true);
  markDidNotPlay(station.id);
  rememberPlayedStream(station.id, { codec: 'MP3', bitrate: 128 });
  const calls = [];
  const request = async (path, options) => calls.push([path, options.body]);
  assert.equal(await saveStationStreams(station, { main: replacement, backups: [backup2, backup1] }, { request }), true);
  assert.deepEqual(calls, [['/api/v1/playlists/validate-stream-addresses', { urls: [replacement, backup2, backup1] }]]);
  assert.equal(didNotPlayAt(station.id), 0);
  assert.equal(stationStreamLabel(station), '');
  assert.equal(station.stream_url, original);
  assert.equal(getState().favorites.find((item) => item.id === station.id).stream_url, original);

  const newOrigin = memoryStorage();
  assert.equal(restoreProfileStorageValues(captureProfileStorage(localStorage), newOrigin), true);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: newOrigin });
  assert.deepEqual(stationStreamAddresses({ ...station }), { main: replacement, backups: [backup2, backup1], ordered: true });
  assert.equal(await saveStationStreams(station, { main: original, backups: [backup2, backup1] }, { request }), true);
  assert.deepEqual(stationStreamAddresses(station), { main: '', backups: [backup2, backup1], ordered: true });
  await clearCache();
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
  assert.deepEqual(stationStreamAddresses(station), { main: '', backups: [], ordered: false });
});

test('the successful address survives reload and clears when the station addresses change', async (t) => {
  setup(t);
  const item = { ...station, _extra: { ...station._extra, backupStreamUrls: [backup1, backup2] } };
  const options = { request: async () => {} };
  assert.equal(rememberPlayedStationAddress(item, backup2), false, 'the station is not saved yet');
  assert.equal(addFavorite(item), true);
  applyStreamCandidate(item, { url: backup2, kind: 'audio' });
  assert.equal(lastPlayedStationAddress(item), null, 'a relay connection alone records nothing');
  assert.equal(rememberPlayedStationAddress(item, backup2), true);
  assert.equal(lastPlayedStationAddress(item), 2);
  forgetLoadedPlayedStreams();
  assert.equal(lastPlayedStationAddress(item), 2);
  assert.equal(rememberPlayedStationAddress(item, original), true);
  assert.equal(lastPlayedStationAddress(item), 0);
  assert.equal(rememberPlayedStationAddress(item, backup1), true);
  assert.equal(await saveStationStreams(item, { main: original, backups: [backup2, backup1] }, options), true);
  assert.equal(lastPlayedStationAddress(item), null);
  assert.equal(await saveStationStreams(item, { main: original, backups: [backup1, backup2] }, options), true);
  forgetLoadedPlayedStreams();
  assert.equal(lastPlayedStationAddress(item), null, 'restoring the old addresses does not restore the old result');
});

test('Clear local cache removes imported station edits and describes what it removes', async (t) => {
  setup(t);
  const item = { ...station, id: 'playlist:clear-cache', source: 'playlist' };
  const file = new File(['stations'], 'cache.m3u');
  const request = async (path) => path.endsWith('/import')
    ? { playlist: { id: 'cache', items: [item] } }
    : { playlists: [] };
  await importPlaylistFile(file, 'radio', request);
  await saveStationStreams(item, { main: replacement, backups: [backup1] }, { request });
  await clearCache();
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
  assert.equal(stationStreamAddresses(item).main, '');
  assert.equal(await saveStationStreams(item, { main: replacement, backups: [] }, { request }), true);

  const settings = await readFile(new URL('../src/lib/settings.js', import.meta.url), 'utf8');
  assert.match(settings, /Reset saved profile &amp; favorites<\/label>\s*<span class="description">Removes favorites, stream address edits,/);
});

test('a My Playlists edit is kept when the same station is reimported', async (t) => {
  setup(t);
  const entry = { ...station, id: 'playlist:one', source: 'playlist', _extra: { backupStreamUrls: [backup1] } };
  let title = 'First name';
  const request = async (_path, options) => !options ? { playlists: [] } : {
    playlist: { id: 'list', items: [{ ...entry, title }] },
  };
  const file = new File(['not parsed by the client'], 'stations.json');
  const first = await importPlaylistFile(file, 'radio', request);
  assert.equal(await saveStationStreams(first.playlist.items[0], { main: replacement, backups: [] }, { request }), true);
  title = 'New name';
  const second = await importPlaylistFile(file, 'radio', request);
  const refreshed = second.playlist.items[0];
  assert.equal(refreshed.title, 'New name');
  assert.deepEqual(streamCandidatesForItem(refreshed, { preferBest: false }).map((c) => c.url), [replacement]);
  await saveStationStreams(refreshed, { main: original, backups: [] }, { request });
  assert.deepEqual(streamCandidatesForItem(refreshed, { preferBest: false }).map((c) => c.url), [original]);
});

test('unfavoriting a directory station removes its edit and orphaned edits are ignored', async (t) => {
  setup(t);
  addFavorite(station);
  await saveStationStreams(station, { main: replacement, backups: [backup1] }, { request: async () => {} });
  const raw = localStorage.getItem(STATION_STREAMS_KEY);
  applyStreamCandidate(station, { url: replacement, kind: 'audio' });
  removeFavorite(station.id);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
  assert.equal(streamCandidatesForItem(station, { preferBest: false })[0].url, original);
  assert.equal(streamCandidatesForItem(station)[0].url, original);

  localStorage.setItem(STATION_STREAMS_KEY, raw);
  assert.deepEqual(stationStreamAddresses(station), { main: '', backups: [], ordered: false });
});

test('removing a playlist preserves edits until the last saved copy is removed', async (t) => {
  setup(t);
  const item = { ...station, id: 'playlist:shared', source: 'playlist' };
  const file = new File(['stations'], 'shared.m3u');
  let listId = 'first';
  const request = async (path) => path.endsWith('/import')
    ? { playlist: { id: listId, items: [item] } }
    : { playlists: [] };
  await importPlaylistFile(file, 'radio', request);
  listId = 'second';
  await importPlaylistFile(file, 'radio', request);
  addFavorite(item);
  await saveStationStreams(item, { main: replacement, backups: [backup1] }, { request });
  await removePlaylist('first', request);
  removeFavorite(item.id);
  assert.equal(stationStreamAddresses(item).main, replacement);

  addFavorite(item);
  await removePlaylist('second', request);
  assert.equal(stationStreamAddresses(item).main, replacement);
  removeFavorite(item.id);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);

  await importPlaylistFile(file, 'radio', request);
  await saveStationStreams(item, { main: replacement, backups: [backup1] }, { request });
  await removePlaylist('second', request);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
  assert.equal(stationStreamAddresses(item).main, '');
});

test('the editor store refuses a save over its UTF-8 budget and keeps saved addresses', async (t) => {
  setup(t);
  const request = async () => {};
  const stationAt = (index) => ({ ...station, id: `budget:${index}` });
  const valueAt = (index) => ({
    main: `https://station.example/${index}/${'\u00e9'.repeat(4000)}`,
    backups: Array.from({ length: 5 }, (_, backup) => `https://backup.example/${backup}/${'x'.repeat(4000)}`),
  });
  const count = Math.floor(MAX_STATION_STREAM_BYTES / 28_200);
  for (let index = 0; index < count; index++) {
    const item = stationAt(index);
    addFavorite(item);
    assert.equal(await saveStationStreams(item, valueAt(index), { request }), true);
  }
  const saved = localStorage.getItem(STATION_STREAMS_KEY);
  const item = stationAt(count);
  addFavorite(item);
  await assert.rejects(saveStationStreams(item, valueAt(count), { request }), /Saved stream addresses are full/);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), saved);
  const first = stationAt(0);
  assert.equal(await saveStationStreams(first, { main: original, backups: [] }, { request }), true);
  assert.equal(await saveStationStreams(item, valueAt(count), { request }), true);
});

test('invalid URLs and failed validation never change the saved addresses', async (t) => {
  setup(t);
  const request = t.mock.fn(async () => { throw new Error('Public address required.'); });
  const save = (main, backups = []) => saveStationStreams(station, { main, backups }, { request });
  await assert.rejects(save(replacement), /Save this station/);
  addFavorite(station);
  await assert.rejects(save('file:///a'), /HTTP or HTTPS/);
  await assert.rejects(save('https://user:pass@example.com/a'), /HTTP or HTTPS/);
  await assert.rejects(save(replacement, [replacement]), /different address/);
  await assert.rejects(save(replacement, Array(6).fill(backup1)), /up to 5/);
  assert.equal(request.mock.callCount(), 0);
  await assert.rejects(save('http://127.0.0.1/live'), /Public address required/);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
});

test('saved addresses take precedence over best-stream ranking and use the existing relay in order', async (t) => {
  setup(t);
  addFavorite(station);
  await saveStationStreams(station, { main: replacement, backups: [backup2, backup1] }, { request: async () => {} });
  const item = {
    ...station, capture_headers: { userAgent: 'Original/1' },
    _extra: { ...station._extra, streamCandidates: [{ url: original, kind: 'audio', bitrate: 320 }] },
  };
  const extraStreams = [{ url: 'https://verified.example/fm', kind: 'audio', bitrate: 320 }];
  const candidates = streamCandidatesForItem(item, { preferBest: true, extraStreams });
  assert.deepEqual(candidates.map((c) => c.url), [replacement, backup2, backup1]);
  assert.deepEqual(candidates[0], { url: replacement, kind: 'audio', headers: {} });
  const tried = [];
  const relay = await connectMediaRelay(item, {
    preferBest: true, extraStreams,
    registerImpl: async (candidate) => {
      tried.push(candidate.stream_url);
      assert.equal(candidate.capture_headers.userAgent, undefined);
      if (candidate.stream_url !== backup1) throw new Error('No connection');
      return { media_id: 'winner', relay_url: '/winner' };
    },
    probeImpl: async () => {},
  });
  assert.deepEqual(tried, [replacement, backup2, backup1]);
  assert.equal(relay.media_id, 'winner');
  assert.equal(streamCandidatesForItem(item)[0].url, backup1, 'recording still selects the stream that played');
  applyStreamCandidate(item, candidates[1]);
  assert.equal(streamCandidatesForItem(item, { preferBest: false })[0].url, replacement, 'a new playback starts at the main address');
});

test('the editor supports ownership, cancel, adding, reordering, removing, and restoring', async (t) => {
  setup(t);
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => Object.assign(new FakeElement('', tag), {
    replaceChildren() { this.children = []; },
    focus() {},
  }) };
  t.after(() => { globalThis.document = previous; });

  const draft = [];
  const editor = createStreamAddressEditor(station, {
    save: async (_item, values) => {
      await saveStationStreams(station, values, { request: async () => {} });
      draft.push(values);
      return true;
    },
  });
  t.after(() => editor.destroy());
  const find = (node, match) => match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);
  const button = (name) => find(editor.form, (node) => node.tagName === 'BUTTON' && node.textContent === name);
  const byAria = (name) => find(editor.form, (node) => node.getAttribute('aria-label') === name);
  const main = find(editor.form, (node) => node.getAttribute('id') === 'library-detail-main-stream-address');
  const click = (node) => node.dispatchEvent(new Event('click'));
  const submit = async () => {
    editor.form.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setImmediate(resolve));
  };

  assert.equal(editor.button.hidden, true);
  addFavorite(station);
  assert.equal(editor.button.hidden, false);
  click(editor.button);
  assert.equal(main.value, original);
  assert.equal(button('Restore original').hidden, true);
  main.value = replacement;
  click(button('Cancel'));
  assert.equal(editor.form.hidden, true);
  click(editor.button);
  assert.equal(main.value, original);
  main.value = replacement;
  click(button('Add backup'));
  byAria('Backup address 1').value = backup1;
  click(button('Add backup'));
  const secondBackup = byAria('Backup address 2');
  secondBackup.value = backup2;
  const list = byAria('Backup addresses');
  const [field, controls] = list.children[1].children;
  assert.equal(field, secondBackup);
  assert.equal(controls.className, 'detail-backup-controls');
  assert.deepEqual(controls.children.map((node) => [
    node.tagName, node.getAttribute('aria-label'), node.getAttribute('title'),
  ]), [
    ['BUTTON', 'Play backup 2', 'Play this backup stream directly'],
    ['BUTTON', 'Move backup 2 up', 'Move up'],
    ['BUTTON', 'Move backup 2 down', 'Move down'],
    ['BUTTON', 'Remove backup 2', 'Remove backup'],
  ]);
  click(byAria('Move backup 2 up'));
  click(byAria('Remove backup 2'));
  await submit();
  assert.deepEqual(draft, [{ main: replacement, backups: [backup2] }]);
  click(editor.button);
  assert.equal(main.value, replacement);
  assert.equal(button('Restore original').hidden, false);
  click(button('Restore original'));
  await submit();
  assert.deepEqual(draft.at(-1), { main: original, backups: [backup2] });

  click(editor.button);
  const promote = byAria('Make this the main address');
  assert.equal(promote.getAttribute('title'), 'Make this the main address');
  assert.notEqual(promote.disabled, true);
  click(promote);
  assert.equal(main.value, backup2);
  assert.equal(byAria('Backup address 1').value, original);
  click(button('Restore original'));
  assert.equal(main.value, original);
  assert.equal(byAria('Backup address 1').value, backup2);
  click(promote);
  click(button('Cancel'));
  click(editor.button);
  assert.equal(main.value, original);
  assert.equal(byAria('Backup address 1').value, backup2);
  assert.equal(rememberPlayedStationAddress(station, backup2), true);
  assert.equal(list.children[0].children[2].textContent, 'Last used');
  assert.equal(list.children[0].children[2].hidden, false);

  rememberPlayedStream(station.id, { codec: 'MP3', bitrate: 128 });
  click(byAria('Make this the main address'));
  await submit();
  assert.deepEqual(draft.at(-1), { main: backup2, backups: [original] });
  assert.equal(stationStreamLabel(station), '', 'a promoted main clears the learned format');
  click(editor.button);
  click(button('Restore original'));
  await submit();
  assert.deepEqual(draft.at(-1), { main: original, backups: [backup2] });
});

test('editor shows imported sources, omits backup note inputs and follows live progress until destroyed', async t => {
  setup(t);
  const item = { ...station, _extra: { backupStreamUrls: [backup1, backup2] } };
  addFavorite(item);
  const src = { ...station, id: 'playlist:badge', stream_url: 'https://BACKUP.example.:443/one' };
  await importPlaylistFile(new File(['one'], 'sources.m3u'), 'radio', async path => path.endsWith('/import')
    ? { playlist: { id: 'test-badges', name: 'XUMO', items: [src] } } : { playlists: [] });
  t.after(() => removePlaylist('test-badges', async () => {}));
  const previous = globalThis.document;
  globalThis.document = { createElement: tag => Object.assign(new FakeElement('', tag), {
    replaceChildren() { this.children = []; }, focus() {},
  }) };
  t.after(() => { globalThis.document = previous; });
  const editor = createStreamAddressEditor(item, {
    save: (item, edits) => saveStationStreams(item, edits, { request: async () => {} }),
  });
  t.after(editor.destroy);
  const find = (node, label) => node.getAttribute('aria-label') === label ? node
    : node.children.map(child => find(child, label)).find(Boolean);
  const click = node => node.dispatchEvent(new Event('click'));
  click(editor.button);
  const list = find(editor.form, 'Backup addresses');
  const badge = index => list.children[index].children.find(el => el.className === 'detail-stream-source');
  const pill = index => list.children[index].children.find(el => el.className === 'detail-address-status');
  assert.equal(badge(0).textContent, 'XUMO');
  assert.equal(badge(1).hidden, true);
  assert.equal(find(editor.form, 'Note for backup 1'), undefined);
  click(find(editor.form, 'Move backup 1 down'));
  assert.equal(badge(1).textContent, 'XUMO');
  editor.form.dispatchEvent(new Event('submit', { cancelable: true }));
  await new Promise(resolve => setImmediate(resolve));
  click(editor.button);
  assert.equal(badge(1).textContent, 'XUMO');
  const status = { itemId: item.id, index: 3, total: 3, url: backup1, failedUrls: [original, backup2],
    sourceNote: 'Regional', state: 'trying' };
  emit('stream-failover-status', status);
  assert.equal(pill(0).textContent, 'Failed');
  assert.equal(pill(1).textContent, 'Trying...');
  emit('stream-failover-status', { ...status, state: 'playing', failedUrls: [] });
  assert.equal(pill(1).textContent, 'Playing');
  assert.equal(pill(0).hidden, true);
  emit('stream-failover-status', null);
  assert.equal(pill(1).hidden, true);
  editor.destroy();
  emit('stream-failover-status', status);
  assert.equal(editor.summary.textContent, '');
});

test('a type migration moves the addresses and rolls back if they cannot be saved', async (t) => {
  setup(t);
  addFavorite(station);
  await saveStationStreams(station, { main: replacement, backups: [backup1] }, { request: async () => {} });
  const storage = globalThis.localStorage;
  const originalSet = storage.setItem;
  const oldRaw = storage.getItem(STATION_STREAMS_KEY);
  const tv = { ...station, id: 'playlist:tv-new', type: 'tv' };
  const moves = new Map([[station.id, tv]]);
  storage.setItem = (key, value) => {
    if (key === STATION_STREAMS_KEY) throw new Error('write refused');
    originalSet(key, value);
  };
  t.mock.method(console, 'warn', () => {});
  assert.deepEqual(moveFavoritesToNewIds(moves), { moved: 0, failed: true });
  assert.equal(getState().favorites[0].id, station.id);
  assert.equal(JSON.parse(storage.getItem('worldmedia.favorites.v1'))[0].id, station.id);
  assert.equal(storage.getItem(STATION_STREAMS_KEY), oldRaw);

  storage.setItem = originalSet;
  assert.deepEqual(moveFavoritesToNewIds(moves), { moved: 1, failed: false });
  assert.deepEqual(stationStreamAddresses(tv), { main: replacement, backups: [backup1], ordered: true });
  assert.equal(Object.hasOwn(JSON.parse(storage.getItem(STATION_STREAMS_KEY)).stations, station.id), false);
});

test('address edits cannot grow the combined UTF-8 profile past the handoff limit', async (t) => {
  setup(t);
  addFavorite(station);
  const bytes = new TextEncoder();
  const before = Object.values(captureProfileStorage()).reduce((total, value) => total + bytes.encode(value).length, 0);
  localStorage.setItem('worldmedia.settings.v1', '\u00e9'.repeat(Math.floor((2 * 1024 * 1024 - before - 200) / 2)));
  assert.doesNotThrow(() => captureProfileStorage());
  const main = `https://station.example/${'\u00e9'.repeat(150)}`;
  await assert.rejects(saveStationStreams(station, { main, backups: [] }, { request: async () => {} }), /profile is full/i);
  assert.equal(localStorage.getItem(STATION_STREAMS_KEY), null);
});

test('stream address editor ignores blank backup fields on save and rejects duplicate URLs immediately', async (t) => {
  setup(t);
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => Object.assign(new FakeElement('', tag), {
    replaceChildren() { this.children = []; },
    focus() {},
  }) };
  t.after(() => { globalThis.document = previous; });

  addFavorite(station);
  const calls = [];
  const request = async (_path, options) => { calls.push(options.body.urls); };

  // Blank / whitespace-only backup rows are ignored cleanly by saveStationStreams.
  assert.equal(await saveStationStreams(station, { main: replacement, backups: ['', '   ', backup1, ' '] }, { request }), true);
  assert.deepEqual(stationStreamAddresses(station), { main: replacement, backups: [backup1], ordered: true });
  assert.deepEqual(calls, [[replacement, backup1]]);

  const editor = createStreamAddressEditor(station, {
    save: (item, values) => saveStationStreams(item, values, { request }),
  });
  t.after(() => editor.destroy());
  const find = (node, match) => match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);
  const button = (name) => find(editor.form, (node) => node.tagName === 'BUTTON' && node.textContent === name);
  const byAria = (name) => find(editor.form, (node) => node.getAttribute('aria-label') === name);
  const alertNode = () => find(editor.form, (node) => node.getAttribute('role') === 'alert');
  const click = (node) => node.dispatchEvent(new Event('click'));
  const submit = async () => {
    editor.form.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setImmediate(resolve));
  };

  click(editor.button);
  // Add a blank backup row and immediately type a duplicate of the main URL.
  click(button('Add backup'));
  const backup2Input = byAria('Backup address 2');
  backup2Input.value = `  ${replacement.toUpperCase().replace('/NEW.AAC', '/new.aac')}  `;
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(alertNode().hidden, false);
  assert.match(alertNode().textContent, /different address/);
  assert.equal(backup2Input.getAttribute('aria-invalid'), 'true');
  assert.equal(button('Save').disabled, true);

  // Clear the duplicate back to blank -> alert clears, Save re-enables and succeeds ignoring the blank row.
  backup2Input.value = '   ';
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(alertNode().hidden, true);
  assert.equal(backup2Input.getAttribute('aria-invalid'), null);
  assert.equal(button('Save').disabled, false);

  byAria('Backup address 1').value = backup2;
  editor.form.dispatchEvent(new Event('input'));
  await submit();
  assert.equal(editor.form.hidden, true);
  assert.deepEqual(stationStreamAddresses(station), { main: replacement, backups: [backup2], ordered: true });
});

test('backup notes sanitize, follow reordered addresses and survive profile transfer', async t => {
  setup(t);
  const item = { ...station, _extra: { backupStreamUrls: [backup1, backup2] } };
  addFavorite(item);
  const source = { ...station, id: 'playlist:source', stream_url: 'https://BACKUP.example.:443/one#source' };
  await importPlaylistFile(new File(['one'], 'plex.m3u'), 'radio', async path => path.endsWith('/import')
    ? { playlist: { id: 'plex', name: 'PLEX', items: [source] } } : { playlists: [] });
  assert.equal(playlistForStream(backup1), 'PLEX');
  assert.equal(playlistForStream(backup1 + '/'), '');
  assert.equal(playlistForStream(backup1 + '?alt=1'), '');
  assert.equal(playlistForStream(backup1.replace('https:', 'http:')), '');
  const options = { request: async () => {} };
  await saveStationStreams(item, { main: original, backups: [backup1, backup2], notes: {
    [backup1]: ' \u202eStereo\u0000 ', [backup2]: 'x'.repeat(45),
  } }, options);
  assert.equal(stationStreamNotes(item)[backup2].length, 40);
  assert.equal(streamSourceNote(item, backup1), 'Stereo');
  const transferred = memoryStorage();
  restoreProfileStorageValues(captureProfileStorage(localStorage), transferred);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: transferred });
  assert.equal(stationStreamNotes(item)[backup1], 'Stereo');
  await saveStationStreams(item, { main: original, backups: [backup2, backup1] }, options);
  assert.equal(streamSourceNote(item, backup1), 'Stereo');
  await saveStationStreams(item, { main: original, backups: [backup1, backup2], notes: {} }, options);
  assert.equal(stationStreamNotes(item), undefined);
  assert.equal(streamSourceNote(item, backup1), 'PLEX');
  await removePlaylist('plex', async () => {});
  assert.equal(streamSourceNote(item, backup1), '');
});

test('playback finds saved notes and playlist sources for a Unicode backup URL', async t => {
  setup(t);
  const raw = 'https://example.org/caf\u00e9/live';
  const encoded = 'https://example.org/caf%C3%A9/live';
  const item = { ...station, _extra: { backupStreamUrls: [raw] } };
  addFavorite(item);
  await saveStationStreams(item, { main: original, backups: [raw], notes: { [raw]: 'Cafe feed' } });
  assert.equal(streamSourceNote(item, encoded), 'Cafe feed');
  assert.equal(streamSourceNote(item, 'https://example.org/caf%c3%a9/live'), 'Cafe feed');

  const source = { ...station, id: 'playlist:cafe', stream_url: raw };
  await importPlaylistFile(new File(['one'], 'cafe.m3u'), 'radio', async path => path.endsWith('/import')
    ? { playlist: { id: 'cafe', name: 'Cafe Playlist', items: [source] } } : { playlists: [] });
  t.after(() => removePlaylist('cafe', async () => {}));
  assert.equal(playlistForStream(encoded), 'Cafe Playlist');
  assert.equal(streamSourceNote(item, encoded), 'Cafe feed');
});

test('only the active Library card gets the temporary backup badge and it clears when settled', t => {
  const previous = { host: ui.resultsHost, id: view.currentId, document: globalThis.document };
  t.after(() => {
    ui.resultsHost = previous.host;
    view.currentId = previous.id;
    globalThis.document = previous.document;
  });
  globalThis.document = { createElement: tag => new FakeElement('', tag) };
  const card = { dataset: { id: station.id }, __item: station, __thumb: new FakeElement() };
  const neighbor = { dataset: { id: 'other' }, __thumb: new FakeElement() };
  ui.resultsHost = { children: [card, neighbor] };
  view.currentId = station.id;
  const status = { itemId: station.id, index: 2, total: 3, state: 'trying' };
  refreshFailoverBadge(status);
  const badge = card.__thumb.children[0];
  assert.equal(badge.textContent, 'Trying backup 2/3...');
  refreshFailoverBadge({ ...status, state: 'playing' });
  assert.equal(badge.removed, true);
  refreshFailoverBadge(status);
  refreshFailoverBadge(null);
  assert.equal(card.__thumb.children[1].removed, true);
  assert.equal(neighbor.__thumb.children.length, 0);
});

test('backup Play button plays that exact backup URL without changing saved addresses and tracks URL validity', async (t) => {
  setup(t);
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => Object.assign(new FakeElement('', tag), {
    replaceChildren() { this.children = []; },
    focus() {},
  }) };
  t.after(() => { globalThis.document = previous; });

  addFavorite(station);
  await saveStationStreams(station, { main: replacement, backups: [backup1, backup2] }, { request: async () => {} });
  const played = [];
  const editor = createStreamAddressEditor(station, {
    save: (item, values) => saveStationStreams(item, values, { request: async () => {} }),
    play: async (item, options) => { played.push([item.id, options]); },
  });
  t.after(() => editor.destroy());
  const find = (node, match) => match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);
  const button = (name) => find(editor.form, (node) => node.tagName === 'BUTTON' && node.textContent === name);
  const byAria = (name) => find(editor.form, (node) => node.getAttribute('aria-label') === name);
  const click = (node) => node.dispatchEvent(new Event('click'));

  click(editor.button);
  const play1 = byAria('Play backup 1');
  const play2 = byAria('Play backup 2');
  assert.equal(play1.disabled, false);
  assert.equal(play2.disabled, false);

  // Clicking Play on backup 2 plays that exact URL without reordering saved addresses.
  click(play2);
  assert.deepEqual(played, [[station.id, { directStreamUrl: backup2 }]]);
  assert.deepEqual(stationStreamAddresses(station), { main: replacement, backups: [backup1, backup2], ordered: true });

  // Add a blank backup row: Play starts disabled, stays disabled for invalid URLs, enables for valid unsaved URLs.
  click(button('Add backup'));
  const backup3Input = byAria('Backup address 3');
  const play3 = byAria('Play backup 3');
  assert.equal(play3.disabled, true);

  backup3Input.value = 'not-a-url';
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(play3.disabled, true);
  click(play3);
  assert.equal(played.length, 1);

  backup3Input.value = 'ftp://backup.example/three';
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(play3.disabled, true);

  const unsavedBackup = 'https://backup.example/unsaved-three';
  backup3Input.value = `  ${unsavedBackup}  `;
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(play3.disabled, false);
  click(play3);
  assert.deepEqual(played.at(-1), [station.id, { directStreamUrl: unsavedBackup }]);
  assert.deepEqual(stationStreamAddresses(station), { main: replacement, backups: [backup1, backup2], ordered: true });
});

test('Main Remove button promotes the first non-empty backup in one click and clears cleanly when no backups exist', async (t) => {
  setup(t);
  const previous = globalThis.document;
  globalThis.document = { createElement: (tag) => Object.assign(new FakeElement('', tag), {
    replaceChildren() { this.children = []; },
    focus() {},
  }) };
  t.after(() => { globalThis.document = previous; });

  addFavorite(station);
  await saveStationStreams(station, {
    main: original,
    backups: [backup1, backup2],
    notes: { [backup1]: 'First feed', [backup2]: 'Second feed' },
  }, { request: async () => {} });

  const editor = createStreamAddressEditor(station, {
    save: (item, values) => saveStationStreams(item, values, { request: async () => {} }),
  });
  t.after(() => editor.destroy());
  const find = (node, match) => match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);
  const button = (name) => find(editor.form, (node) => node.tagName === 'BUTTON' && node.textContent === name);
  const byAria = (name) => find(editor.form, (node) => node.getAttribute('aria-label') === name);
  const main = find(editor.form, (node) => node.getAttribute('id') === 'library-detail-main-stream-address');
  const click = (node) => node.dispatchEvent(new Event('click'));
  const submit = async () => {
    editor.form.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((resolve) => setImmediate(resolve));
  };

  click(editor.button);
  const removeMain = byAria('Remove main address');
  assert.equal(removeMain.getAttribute('title'), 'Remove primary stream address');
  assert.equal(removeMain.disabled, false);
  assert.equal(button('Restore original').hidden, true);

  // Removing Main with backups promotes Backup 1 into Main and leaves Backup 2 as Backup 1.
  click(removeMain);
  assert.equal(main.value, backup1);
  assert.equal(byAria('Backup address 1').value, backup2);
  assert.equal(byAria('Backup address 2'), undefined);
  assert.equal(button('Restore original').hidden, false);
  assert.equal(removeMain.disabled, false);

  await submit();
  assert.deepEqual(stationStreamAddresses(station), { main: backup1, backups: [backup2], ordered: true });
  assert.equal(streamSourceNote(station, backup2), 'Second feed');

  // If Backup 1 is blank and Backup 2 has a URL, Remove promotes Backup 2 into Main.
  click(editor.button);
  byAria('Backup address 1').value = '';
  click(button('Add backup'));
  byAria('Backup address 2').value = replacement;
  editor.form.dispatchEvent(new Event('input'));
  click(removeMain);
  assert.equal(main.value, replacement);
  assert.equal(byAria('Backup address 1').value, '');
  assert.equal(byAria('Backup address 2'), undefined);

  // Removing Main when only blank backups (or no backups) remain clears Main and disables Remove.
  click(removeMain);
  assert.equal(main.value, '');
  assert.equal(removeMain.disabled, true);
  assert.equal(button('Restore original').hidden, false);

  // Typing into Main re-enables Remove; clearing it disables Remove again.
  main.value = replacement;
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(removeMain.disabled, false);
  main.value = '   ';
  editor.form.dispatchEvent(new Event('input'));
  assert.equal(removeMain.disabled, true);

  // Restoring original brings back the original URL and re-enables Remove.
  click(button('Restore original'));
  assert.equal(main.value, original);
  assert.equal(removeMain.disabled, false);
});

test('playItem with directStreamUrl plays the requested backup URL directly and lights up playingStationAddress', async (t) => {
  setup(t);
  t.mock.method(console, 'warn', () => {});
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    fetch: globalThis.fetch,
    sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  };
  const { elements, document } = createPlayerDom();
  document.visibilityState = 'visible';
  const win = new EventTarget();
  win.setTimeout = () => 0;
  win.clearTimeout = () => {};
  globalThis.document = document;
  globalThis.window = win;
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: memoryStorage() });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });

  const registeredUrls = [];
  const apiResponse = (status, payload) => new Response(JSON.stringify(payload), {
    status, headers: { 'content-type': 'application/json' },
  });
  globalThis.fetch = async (path, options = {}) => {
    if (path === '/api/v1/session') return apiResponse(200, { ok: true, data: { token: 'direct-backup-token' }, error: null });
    if (path === '/api/v1/media/register' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      registeredUrls.push(body.url);
      const id = `direct_media_${String(registeredUrls.length).padStart(12, '0')}`;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: `/api/v1/media/${id}` }, error: null });
    }
    if (String(path).endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    if (String(path).startsWith('/api/v1/media/direct_media_')) {
      return new Response('', { status: 206, headers: { 'content-type': 'audio/mpeg' } });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  resetControlSession();
  const player = await import(`../src/lib/player.js?directbackup=${Date.now()}-${Math.random()}`);
  player.initPlayer();
  t.after(() => {
    try { player.stop(); } catch (_) {}
    setCurrentItem(null);
    resetControlSession();
    globalThis.document = previous.document;
    globalThis.window = previous.window;
    globalThis.fetch = previous.fetch;
    if (previous.sessionStorage) Object.defineProperty(globalThis, 'sessionStorage', previous.sessionStorage);
    else delete globalThis.sessionStorage;
    if (previous.navigator) Object.defineProperty(globalThis, 'navigator', previous.navigator);
    else delete globalThis.navigator;
  });

  addFavorite(station);
  await saveStationStreams(station, { main: replacement, backups: [backup1, backup2] }, { request: async () => {} });

  await player.playItem(station, { directStreamUrl: backup2 });
  assert.deepEqual(registeredUrls, [backup2]);
  assert.deepEqual(stationStreamAddresses(station), { main: replacement, backups: [backup1, backup2], ordered: true });
  elements['audio-el'].paused = false;
  elements['audio-el'].dispatchEvent(new Event('playing'));
  assert.equal(player.playingStationAddress(station), 2);

  // A subsequent normal play still starts from the saved Main address.
  registeredUrls.length = 0;
  await player.playItem(station);
  assert.equal(registeredUrls[0], replacement);
});
