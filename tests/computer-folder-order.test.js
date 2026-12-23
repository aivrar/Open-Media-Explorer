import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoFolderYear, COMPUTER_FOLDER_ORDER_KEY, effectiveFolderYear, folderOrder,
  removeFolderOrderForRoot, resetFolderOrderCache, setFolderOrder, sortChildFolders,
} from '../src/lib/computer-folder-order.js';
import { MAX_PROFILE_BYTES, PROFILE_STORAGE_KEYS, readProfileStorage } from '../src/lib/profile-storage.js';
import { exportMediaPack } from '../src/lib/packs.js';
import { folderPlaybackEntries } from '../src/modes/computer-browse.js';

function storage(t) {
  const old = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  resetFolderOrderCache();
  t.after(() => { globalThis.localStorage = old; resetFolderOrderCache(); });
  return globalThis.localStorage;
}

const node = (title, years = [], children = []) => ({
  title, key: JSON.stringify(['root', title]), children: new Map(children.map(child => [child.title, child])),
  files: years.map(year => ({ year, title })),
});
const titles = parent => sortChildFolders(parent).map(child => child.title);

test('year detection ignores bad tags, requires consensus across all descendants and supports clearing', t => {
  storage(t);
  const disc = node('Disc', [null, 999, 3000, 2019.5, '2000-01', '']);
  const album = node('Album', ['2019', 2019], [disc]);
  assert.equal(autoFolderYear(disc), null);
  assert.equal(autoFolderYear(album), 2019);
  disc.files.push({ year: 2018 });
  assert.equal(autoFolderYear(album), null);
  setFolderOrder(album.key, { year: 2001 });
  assert.equal(effectiveFolderYear(album), 2001);
  disc.files.push({ year: 2019 });
  setFolderOrder(disc.key, { year: 2019 });
  assert.equal(autoFolderYear(album), null, 'track tags alone determine consensus');
  disc.files = [{ year: 2019 }];
  setFolderOrder(album.key, { year: null });
  assert.equal(effectiveFolderYear(album), 2019);
});

test('natural titles, both year directions, ties, unknowns and custom order survive reload and rescans', t => {
  storage(t);
  const a = node('album 2', [2005]);
  const b = node('Album 10', [2005]);
  const c = node('New', [2020]);
  const parent = node('Band', [1990], [node('Z'), c, b, a, node('Other')]);
  assert.deepEqual(titles(parent), ['album 2', 'Album 10', 'New', 'Other', 'Z']);
  setFolderOrder(parent.key, { sort: 'year' });
  setFolderOrder(a.key, { year: 2010 });
  assert.deepEqual(titles(parent), ['Album 10', 'album 2', 'New', 'Other', 'Z']);
  setFolderOrder(parent.key, { yearDir: 'desc' });
  setFolderOrder(a.key, { year: null });
  assert.deepEqual(titles(parent), ['New', 'album 2', 'Album 10', 'Other', 'Z']);
  setFolderOrder(parent.key, { sort: 'custom', order: [b.key, c.key, a.key, b.key] });
  parent.children.delete('New');
  parent.children.set('Added', node('Added', [2000]));
  resetFolderOrderCache();
  assert.deepEqual(titles(parent), ['Album 10', 'album 2', 'Added', 'Other', 'Z']);
  assert.equal(folderOrder(parent.key).yearDir, 'desc');
  assert.deepEqual(folderPlaybackEntries(parent).map(e => e.title), ['Album 10', 'album 2', 'Added', 'Band']);
  assert.deepEqual([...parent.children.keys()], ['Z', 'Album 10', 'album 2', 'Other', 'Added']);
});

test('private preferences travel with the portable profile, stay out of packs and clear by root', async t => {
  const store = storage(t);
  store.setItem(COMPUTER_FOLDER_ORDER_KEY, '{');
  const key = node('Hidden album').key;
  assert.equal(folderOrder(key).sort, 'alpha');
  setFolderOrder(key, { year: 1000, sort: 'custom' });
  const other = JSON.stringify(['other']);
  setFolderOrder(other, { year: 2999 });
  assert.ok(PROFILE_STORAGE_KEYS.includes(COMPUTER_FOLDER_ORDER_KEY));
  assert.match(readProfileStorage(store)[COMPUTER_FOLDER_ORDER_KEY], /Hidden album/);
  await exportMediaPack({ include_images: false }, (_, { body }) => {
    assert.deepEqual(body, { include_images: false });
  });
  removeFolderOrderForRoot('root');
  resetFolderOrderCache();
  assert.equal(folderOrder(key).year, null);
  assert.equal(folderOrder(other).year, 2999);
});

test('invalid years and failed writes keep the saved order and year', t => {
  const store = storage(t);
  const key = node('Album').key;
  assert.ok(setFolderOrder(key, { year: 2000, sort: 'year' }));
  assert.equal(setFolderOrder(key, { year: '3000' }), false);
  assert.equal(folderOrder(key).year, 2000);
  const saved = store.getItem(COMPUTER_FOLDER_ORDER_KEY);
  store.setItem('worldmedia.settings.v1', 'x'.repeat(MAX_PROFILE_BYTES));
  assert.equal(setFolderOrder(key, { sort: 'custom', order: [node('Another folder').key] }), false);
  store.removeItem('worldmedia.settings.v1');
  t.mock.method(store, 'setItem', () => { throw new Error('quota'); });
  assert.equal(setFolderOrder(key, { year: 2001 }), false);
  assert.equal(folderOrder(key).year, 2000);
  assert.equal(folderOrder(key).sort, 'year');
  assert.equal(store.getItem(COMPUTER_FOLDER_ORDER_KEY), saved);
  assert.ok(setFolderOrder(key, { year: null, sort: 'alpha' }));
  assert.equal(store.getItem(COMPUTER_FOLDER_ORDER_KEY), null);
});

test('a Custom-only write checks the latest saved mode before replacing the order', t => {
  const store = storage(t);
  const key = node('Band').key;
  const order = [node('Second').key, node('First').key];
  assert.ok(setFolderOrder(key, { sort: 'custom', order }));
  for (const sort of ['alpha', 'year']) {
    const raw = JSON.stringify({ v: 1, folders: { [key]: { sort, order } } });
    store.setItem(COMPUTER_FOLDER_ORDER_KEY, raw);
    assert.equal(setFolderOrder(key, { order: [...order].reverse() }, { requiredSort: 'custom' }), false);
    assert.equal(store.getItem(COMPUTER_FOLDER_ORDER_KEY), raw);
  }
});
