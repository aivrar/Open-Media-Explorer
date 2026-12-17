import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addFavorite, clearCache, getState, initState, isFavorite, removeFavorite,
} from '../src/lib/state.js';
import {
  assignFavoriteToGroup, createFavoriteGroup, favoriteGroupsSnapshot,
} from '../src/lib/favorite-groups.js';
import { favoriteNamesSnapshot } from '../src/lib/favorite-names.js';
import { renameFavorite } from '../src/lib/favorite-rename.js';
import { loadEqState, persistFavoriteEq, saveEqState } from '../src/lib/eq-store.js';
import { removedFavorites } from '../src/lib/removed-favorites.js';
import { FakeElement } from './helpers/fake-dom.js';
import { createFavoriteUndoManager, initFavoriteUndoToast } from '../src/lib/favorite-undo.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); },
    key(index) { return [...map.keys()][index] ?? null; },
    get length() { return map.size; },
  };
}

test('undoing a removed IPTV favorite restores its exact order, category, custom name, and EQ curve', async () => {
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  try {
    await initState();
    const ch1 = { id: 'iptv-org:ch1', title: 'Alpha TV', source: 'iptv-org', type: 'tv', stream_url: 'https://a/1.m3u8' };
    const ch2 = { id: 'iptv-org:ch2', title: 'Beta News', source: 'iptv-org', type: 'tv', stream_url: 'https://a/2.m3u8' };
    const ch3 = { id: 'iptv-org:ch3', title: 'Gamma Sports', source: 'iptv-org', type: 'tv', stream_url: 'https://a/3.m3u8' };
    // addFavorite prepends, so order is [ch3, ch2, ch1] -> ch2 sits at index 1.
    assert.equal(addFavorite(ch1), true);
    assert.equal(addFavorite(ch2), true);
    assert.equal(addFavorite(ch3), true);

    const created = createFavoriteGroup('Live TV');
    assert.equal(created.ok, true);
    const groupId = created.group.id;
    assert.equal(assignFavoriteToGroup(ch2.id, groupId).ok, true);
    assert.equal(renameFavorite(ch2.id, 'My Beta Channel').ok, true);
    const eqBefore = loadEqState();
    eqBefore.assignments[ch2.id] = 'rock';
    saveEqState(eqBefore);

    const shown = [];
    let hiddenCount = 0;
    const manager = createFavoriteUndoManager({
      timeoutMs: 0,
      onShow: (info) => shown.push(info),
      onHide: () => { hiddenCount += 1; },
    });

    try {
      assert.equal(removeFavorite(ch2.id), true);
      assert.equal(isFavorite(ch2.id), false);
      assert.equal(shown.length, 1);
      assert.equal(shown[0].label, 'Removed "My Beta Channel" from Favorites');
      assert.equal(manager.hasPending(), true);
      assert.equal(removedFavorites()[0].customName, 'My Beta Channel');

      // Click Undo: restores exact position (index 1), category, custom name, and station EQ preset!
      const res = manager.undo();
      assert.equal(res.failed, false);
      assert.equal(res.restored, 1);
      assert.equal(isFavorite(ch2.id), true);
      assert.deepEqual(getState().favorites.map((item) => item.id), [ch3.id, ch2.id, ch1.id]);
      assert.deepEqual(favoriteGroupsSnapshot().groupsOf(ch2.id), [groupId]);
      assert.equal(favoriteNamesSnapshot().names.get(ch2.id), 'My Beta Channel');
      assert.equal(loadEqState().assignments[ch2.id], 'rock');
      assert.equal(hiddenCount, 1);
      assert.equal(manager.hasPending(), false);
      assert.deepEqual(removedFavorites(), []);

      // Also verify per-item EQ curve restore for on-demand favorites.
      const doc = { id: 'nasa:doc1', title: 'Moon Walk', source: 'nasa', type: 'video', stream_url: 'https://nasa.gov/m.mp4' };
      assert.equal(addFavorite(doc), true);
      persistFavoriteEq(doc.id, { preamp: 2, bands: [4, 0, 0, 0, 0, 0, 0, 0, 0, -2], bypassed: false });
      assert.equal(removeFavorite(doc.id), true);
      assert.equal(manager.undo().restored, 1);
      assert.equal(loadEqState().favorites[doc.id]?.bands?.[0], 4);
    } finally {
      manager.destroy();
      clearCache();
    }
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('Undo follows a native modal instead of remaining in its inert background', async t => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = createMemoryStorage();
  await initState();
  class Node extends FakeElement {
    append(...children) { for (const child of children) this.appendChild(child); }
    appendChild(child) { child.parentNode = this; return super.appendChild(child); }
  }
  const dialog = new Node('modal', 'dialog');
  const doc = {
    body: new Node('body'), createElement: tag => new Node('', tag),
    querySelectorAll: selector => selector === 'dialog:modal' ? [dialog] : [],
  };
  const toast = initFavoriteUndoToast({ doc });
  t.after(() => { toast.destroy(); clearCache(); globalThis.localStorage = previous; });
  const item = { id: 'radio:undo', type: 'radio', title: 'Jazz' };
  addFavorite(item);
  removeFavorite(item.id);
  assert.equal(toast.element.parentNode, dialog);
  assert.equal(toast.element.hidden, false);
  toast.element.children[1].dispatchEvent(new Event('click'));
  assert.equal(isFavorite(item.id), true);
  assert.equal(toast.element.hidden, true);
  assert.equal(toast.element.parentNode, doc.body);
});
