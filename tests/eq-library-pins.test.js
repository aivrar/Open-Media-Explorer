import test from 'node:test';
import assert from 'node:assert/strict';
import { assignEqPin, resolveEqPin } from '../src/lib/eq-station-pins.js';
import { clearEqOnContext, openEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import { createFakeDocument } from './helpers/fake-dom.js';
import { trackEqStations } from '../src/lib/eq-stations.js';
import {
  COMPUTER_EQ_KEY, loadComputerEqPins, loadEqState, removeCustomEqPreset, saveEqState, setCustomEqPreset,
} from '../src/lib/eq-store.js';
import { customEqPresetId } from '../src/lib/eq-presets.js';
import { EQ_EXTRA_STORAGE_KEY, EQ_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { captureProfileStorage, restoreProfileStorageValues, cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { emit, getState, initState, subscribe } from '../src/lib/state.js';

function memory() {
  const values = new Map();
  const writes = [];
  return {
    values, writes,
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      writes.push(key);
      if (this.reject === key) throw new Error('Quota exceeded');
      values.set(key, value);
    },
    removeItem(key) {
      if (this.reject === key) throw new Error('Storage unavailable');
      values.delete(key);
    },
  };
}

const local = 'computer:private-file';
const group = { kind: 'stations', name: 'News', ids: ['tv:one', 'radio:two', local] };
const single = id => ({ kind: 'stations', name: id, ids: [id] });

function setup(t) {
  const previous = globalThis.localStorage;
  const current = getState().currentItem;
  const storage = globalThis.localStorage = memory();
  const changes = [];
  const gestures = [];
  t.after(subscribe('eq-change', event => changes.push(event)));
  t.after(subscribe('eq-user-gesture', event => gestures.push(event.item.id)));
  t.after(() => {
    cancelScheduledProfileHandoff();
    globalThis.localStorage = previous;
    getState().currentItem = current;
  });
  return { storage, changes, gestures };
}

test('mixed drop commits once, applies immediately to current playback and transfers only online IDs', t => {
  const { storage, changes, gestures } = setup(t);
  getState().currentItem = { id: 'tv:one' };
  assert.ok(assignEqPin(group, 'rock'));
  assert.equal(storage.writes.filter(key => key === EQ_EXTRA_STORAGE_KEY).length, 1);
  assert.equal(storage.writes.filter(key => key === COMPUTER_EQ_KEY).length, 1);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].immediate, true);
  assert.deepEqual(gestures, ['tv:one']);
  assert.equal(resolveEqPin(group, loadComputerEqPins(), loadEqState()).preset.id, 'rock');
  const profile = captureProfileStorage(storage);
  assert.ok(!Object.hasOwn(profile, COMPUTER_EQ_KEY));
  assert.ok(!JSON.stringify(profile).includes(local));
  const other = memory();
  assert.ok(restoreProfileStorageValues({ ...profile, [COMPUTER_EQ_KEY]: storage.getItem(COMPUTER_EQ_KEY) }, other));
  assert.deepEqual(loadEqState(other).assignments, { 'tv:one': 'rock', 'radio:two': 'rock' });
  assert.deepEqual(loadComputerEqPins(other), {});
  assert.ok(assignEqPin(single(local), 'jazz'));
  assert.equal(resolveEqPin(group, loadComputerEqPins(), loadEqState()), null);
  assert.equal(changes.at(-1).immediate, false);
  assert.deepEqual(gestures, ['tv:one']);
  getState().currentItem = { id: local };
  assert.ok(assignEqPin(group, ''));
  assert.deepEqual(gestures, ['tv:one', local]);
  assert.deepEqual(loadEqState().assignments, {});
  assert.deepEqual(loadComputerEqPins(), {});
});

test('device write failure rolls back the whole mixed assignment and emits no success events', t => {
  const { storage, changes, gestures } = setup(t);
  assert.ok(assignEqPin(group, 'night'));
  const before = new Map(storage.values);
  storage.reject = COMPUTER_EQ_KEY;
  assert.equal(assignEqPin(group, 'jazz'), false);
  assert.deepEqual(storage.values, before);
  assert.equal(assignEqPin(group, ''), false);
  assert.deepEqual(storage.values, before);
  assert.equal(changes.length, 1);
  assert.deepEqual(gestures, []);
});

test('portable EQ write failure leaves the existing device pin untouched', t => {
  const { storage, changes } = setup(t);
  assert.ok(assignEqPin(group, 'rock'));
  const before = new Map(storage.values);
  const writes = storage.writes.length;
  storage.reject = EQ_EXTRA_STORAGE_KEY;
  assert.equal(assignEqPin(group, 'jazz'), false);
  assert.deepEqual(storage.values, before);
  assert.ok(!storage.writes.slice(writes).includes(COMPUTER_EQ_KEY));
  assert.equal(changes.length, 1);
});

test('legacy portable assignments survive when the extra EQ record only contains band widths', t => {
  setup(t);
  const storage = memory();
  const profile = {
    [EQ_STORAGE_KEY]: JSON.stringify({ version: 1, assignments: { 'tv:one': 'rock', [local]: 'jazz' } }),
    [EQ_EXTRA_STORAGE_KEY]: JSON.stringify({ q: { global: Array(10).fill(2) } }),
    [COMPUTER_EQ_KEY]: JSON.stringify({ [local]: 'night' }),
  };
  assert.ok(restoreProfileStorageValues(profile, storage));
  assert.deepEqual(loadEqState(storage).assignments, { 'tv:one': 'rock' });
  assert.deepEqual(loadComputerEqPins(storage), {});
});

test('Browse and saved audio pins survive unrelated collection changes', async t => {
  setup(t);
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  await initState();
  const audio = { id: 'audio:one', type: 'audio', title: 'One' };
  await loadPlaylists(async () => ({ playlists: [{ id: 'mix', name: 'Mix', items: [audio] }] }));
  t.after(trackEqStations());
  assert.ok(assignEqPin(single('iptv-org:new'), 'jazz'));
  assert.ok(assignEqPin(single(audio.id), 'rock'));
  emit('favorites-change');
  assert.deepEqual(loadEqState().assignments, { 'iptv-org:new': 'jazz', 'audio:one': 'rock' });
  await loadPlaylists(async () => ({ playlists: [] }), { refresh: true });
  assert.deepEqual(loadEqState().assignments, { 'iptv-org:new': 'jazz' });
});

test('Undo preserves other pins when a cleared preset is deleted or the target is pinned again', t => {
  setup(t);
  const prior = globalThis.document;
  const doc = globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = prior; });
  const key = 'custom-test';
  const id = customEqPresetId(key);
  saveEqState(setCustomEqPreset(loadEqState(), key, 'Custom test', { preamp: 2 }));
  assert.ok(assignEqPin(group, id));
  assert.ok(clearEqOnContext(new Event('contextmenu'), group));
  saveEqState(removeCustomEqPreset(loadEqState(), key));
  function undo() {
    const toast = doc.body.children.findLast(node => node.id === 'eq-pin-status');
    toast.children.find(child => child.textContent === 'Undo').dispatchEvent(new Event('click'));
    assert.match(doc.body.children.findLast(node => node.id === 'eq-pin-status').textContent, /could not be restored/);
  }
  undo();
  assert.deepEqual(loadEqState().assignments, {});
  assert.deepEqual(loadComputerEqPins(), {});
  assert.ok(assignEqPin(group, 'rock'));
  assert.ok(clearEqOnContext(new Event('contextmenu'), group));
  assert.ok(assignEqPin(single(local), 'jazz'));
  undo();
  assert.deepEqual(loadEqState().assignments, {});
  assert.deepEqual(loadComputerEqPins(), { [local]: 'jazz' });
});

test('context and menu Undo restore mixed Library presets without rolling back unrelated changes', t => {
  const { changes, storage } = setup(t);
  const prior = globalThis.document;
  const doc = globalThis.document = createFakeDocument();
  t.after(() => { globalThis.document = prior; });
  getState().currentItem = { id: local };
  const trigger = doc.createElement('button');
  for (const target of [single('tv:one'), group]) {
    assignEqPin(single('tv:one'), 'rock');
    assignEqPin(single('radio:two'), 'night');
    assignEqPin(single(local), 'jazz');
    if (target === group) {
      const menu = openEqQuickMenu(trigger, { target });
      menu.children[0].children.find(child => child.textContent === 'Clear EQ pin').dispatchEvent(new Event('click'));
      assert.deepEqual(loadComputerEqPins(), {});
    } else assert.ok(clearEqOnContext(new Event('contextmenu'), target));
    assert.equal(loadEqState().assignments['tv:one'], undefined);
    assignEqPin(single('tv:other'), 'flat');
    const toast = doc.body.children.findLast(node => node.id === 'eq-pin-status');
    toast.children.find(child => child.textContent === 'Undo').dispatchEvent(new Event('click'));
    assert.deepEqual(loadEqState().assignments, { 'tv:one': 'rock', 'radio:two': 'night', 'tv:other': 'flat' });
    assert.deepEqual(loadComputerEqPins(), { [local]: 'jazz' });
    assert.equal(changes.at(-1).immediate, target === group);
    assert.ok(!JSON.stringify(captureProfileStorage(storage)).includes(local));
  }
});
