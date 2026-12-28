import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import {
  clearComputerFolderViews, COMPUTER_FOLDER_VIEWS_KEY, getComputerFolderView, MAX_FOLDER_VIEWS, onComputerFolderViewsChange,
  removeComputerFolderViewsForRoot, resetComputerFolderViewsCache, setComputerFolderView,
} from '../src/lib/computer-folder-views.js';
import { MAX_PROFILE_BYTES, readProfileStorage } from '../src/lib/profile-storage.js';
import { getPersistenceWarnings } from '../src/lib/persistence-notice.js';
import { clearCache, STORAGE_KEYS } from '../src/lib/state.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { purgeDisposableCache } from '../src/lib/settings.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';

const root = { key: '["drive"]' };
const movies = { key: '["drive","Movies"]', parent: root };
const drama = { key: '["drive","Movies","Drama"]', parent: movies };
const more = { key: '["drive","Movies","Drama","More"]', parent: drama };
const clips = { key: '["drive","Clips"]', parent: root };

function storage(t) {
  const previous = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  resetComputerFolderViewsCache();
  t.after(() => {
    globalThis.localStorage = previous;
    resetComputerFolderViewsCache();
  });
  return globalThis.localStorage;
}

test('nodes and history keys inherit the nearest saved view without copying it to descendants', t => {
  const store = storage(t);
  assert.equal(COMPUTER_FOLDER_VIEWS_KEY, 'worldmedia.computerFolderViews.v1');
  assert.ok(setComputerFolderView('videos', movies.key, 'showcase'));
  for (const folder of [movies, drama, more]) {
    assert.equal(getComputerFolderView('videos', folder), 'showcase');
    assert.equal(getComputerFolderView('videos', folder.key), 'showcase');
  }
  assert.equal(getComputerFolderView('videos', clips), null);
  assert.equal(getComputerFolderView('videos', root), null);
  assert.deepEqual(JSON.parse(readProfileStorage(store)[COMPUTER_FOLDER_VIEWS_KEY]), {
    v: 1, views: { videos: { [movies.key]: 'showcase' } },
  });
  assert.ok(setComputerFolderView('videos', more.key, 'list'));
  assert.ok(setComputerFolderView('videos', movies.key, 'large'));
  resetComputerFolderViewsCache();
  assert.equal(getComputerFolderView('videos', more.key), 'list');
  assert.equal(getComputerFolderView('videos', drama), 'large');
  assert.equal(getComputerFolderView('videos', { key: 'child', parent: movies }), 'large');
});

test('choices are independent by kind and removing a root preserves similarly named drives', t => {
  const store = storage(t);
  const changes = t.mock.fn();
  const unsubscribe = onComputerFolderViewsChange(changes);
  t.after(unsubscribe);
  assert.ok(setComputerFolderView('videos', root.key, 'showcase'));
  assert.equal(getComputerFolderView('music', root), null);
  assert.equal(getComputerFolderView('audiobooks', root), null);
  assert.ok(setComputerFolderView('music', root.key, 'grid'));
  assert.ok(setComputerFolderView('audiobooks', movies.key, 'large'));
  assert.equal(getComputerFolderView('videos', more), 'showcase');
  assert.equal(getComputerFolderView('music', more), 'grid');
  assert.equal(getComputerFolderView('audiobooks', more), 'large');
  assert.ok(setComputerFolderView('videos', '["drive2"]', 'list'));
  assert.ok(removeComputerFolderViewsForRoot('drive'));
  assert.equal(removeComputerFolderViewsForRoot('drive'), false);
  assert.equal(changes.mock.callCount(), 5);
  resetComputerFolderViewsCache();
  for (const kind of ['videos', 'music', 'audiobooks']) assert.equal(getComputerFolderView(kind, more), null);
  assert.equal(getComputerFolderView('videos', '["drive2"]'), 'list');
  unsubscribe();
  assert.ok(removeComputerFolderViewsForRoot('drive2'));
  assert.equal(store.getItem(COMPUTER_FOLDER_VIEWS_KEY), null);
  assert.equal(changes.mock.callCount(), 5);
});

test('removing a root shrinks an oversized profile without evicting other folder choices', t => {
  const store = storage(t);
  const other = '["drive2","Music"]';
  assert.ok(setComputerFolderView('music', other, 'large'));
  assert.ok(setComputerFolderView('videos', movies.key, 'showcase'));
  assert.ok(setComputerFolderView('audiobooks', root.key, 'grid'));
  assert.ok(setComputerFolderView('videos', '["drive2"]', 'list'));
  store.setItem(STORAGE_KEYS.settings, 'x'.repeat(MAX_PROFILE_BYTES + 1));
  assert.ok(removeComputerFolderViewsForRoot('drive'));
  assert.deepEqual(JSON.parse(store.getItem(COMPUTER_FOLDER_VIEWS_KEY)).views, {
    music: { [other]: 'large' }, videos: { '["drive2"]': 'list' },
  });
  assert.equal(getComputerFolderView('videos', drama), null);
  assert.equal(getComputerFolderView('audiobooks', root), null);
  assert.equal(getComputerFolderView('music', other, { refresh: true }), 'large');
});

test('root cleanup keeps older mixed-kind profiles without adding recency data that exceeds the budget', t => {
  const store = storage(t);
  const music = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [JSON.stringify(['other', String(i)]), 'list']));
  const kept = { videos: { '["other"]': 'grid' }, music };
  const views = { ...kept, videos: { ...kept.videos, [root.key]: 'list' } };
  store.setItem(COMPUTER_FOLDER_VIEWS_KEY, JSON.stringify({ v: 1, views }));
  store.setItem(STORAGE_KEYS.settings, 'x'.repeat(MAX_PROFILE_BYTES + 1));
  assert.ok(removeComputerFolderViewsForRoot('drive'));
  assert.deepEqual(JSON.parse(store.getItem(COMPUTER_FOLDER_VIEWS_KEY)).views, kept);
});

test('cache refresh keeps session choices until the session is explicitly reset', t => {
  storage(t);
  globalThis.localStorage = undefined;
  t.after(() => resetComputerFolderViewsCache({ clearSession: true }));
  assert.ok(setComputerFolderView('videos', movies.key, 'showcase'));
  resetComputerFolderViewsCache();
  assert.equal(getComputerFolderView('videos', drama, { refresh: true }), 'showcase');
  resetComputerFolderViewsCache({ clearSession: true });
  assert.equal(getComputerFolderView('videos', drama), null);
});

test('500 choices share one eviction order across kinds and reselecting a view promotes it', t => {
  const store = storage(t);
  assert.equal(MAX_FOLDER_VIEWS, 500);
  const key = i => JSON.stringify(['drive', String(i)]);
  const kinds = ['music', 'videos', 'audiobooks'];
  for (let i = 0; i < MAX_FOLDER_VIEWS; i++) {
    assert.ok(setComputerFolderView(kinds[i % 3], key(i), 'grid'));
  }
  assert.ok(setComputerFolderView('music', key(0), 'grid'));
  resetComputerFolderViewsCache();
  assert.ok(setComputerFolderView('videos', key(500), 'showcase'));
  assert.equal(getComputerFolderView('videos', key(1)), null);
  assert.equal(getComputerFolderView('audiobooks', key(2)), 'grid');
  assert.ok(setComputerFolderView('music', key(501), 'large'));
  resetComputerFolderViewsCache();
  assert.equal(getComputerFolderView('audiobooks', key(2)), null);
  assert.equal(getComputerFolderView('music', key(0)), 'grid');
  assert.equal(getComputerFolderView('music', key(3)), 'grid');
  assert.equal(getComputerFolderView('videos', key(500)), 'showcase');
  assert.equal(getComputerFolderView('music', key(501)), 'large');
  const { views } = JSON.parse(store.getItem(COMPUTER_FOLDER_VIEWS_KEY));
  assert.equal(Object.values(views).flatMap(Object.keys).length, MAX_FOLDER_VIEWS);
});

test('shared profile pressure evicts only as many old choices as the UTF-8 byte limit requires', t => {
  const store = storage(t);
  const key = JSON.stringify(['drive', '映画'.repeat(100)]);
  const pair = { [more.key]: 'list', [key]: 'showcase' };
  const bytes = Buffer.byteLength(JSON.stringify({ v: 1, views: { videos: pair } }));
  for (const spare of [0, -1]) {
    store.removeItem(STORAGE_KEYS.settings);
    clearComputerFolderViews({ sync: false });
    assert.ok(setComputerFolderView('music', root.key, 'grid'));
    assert.ok(setComputerFolderView('audiobooks', clips.key, 'large'));
    assert.ok(setComputerFolderView('videos', more.key, 'list'));
    store.setItem(STORAGE_KEYS.settings, 'x'.repeat(MAX_PROFILE_BYTES - bytes - spare));
    assert.ok(setComputerFolderView('videos', key, 'showcase'));
    const raw = store.getItem(COMPUTER_FOLDER_VIEWS_KEY);
    assert.ok(Buffer.byteLength(raw) <= bytes + spare);
    assert.deepEqual(JSON.parse(raw).views, { videos: spare === 0 ? pair : { [key]: 'showcase' } });
    resetComputerFolderViewsCache();
    assert.equal(getComputerFolderView('videos', key), 'showcase');
    assert.equal(getComputerFolderView('music', root), null);
  }
});

test('storage events invalidate before notifying and share one listener until the last unsubscribe', t => {
  const store = storage(t);
  const target = new EventTarget();
  const receive = t.mock.fn(() => getComputerFolderView('videos', more));
  const second = t.mock.fn();
  const stop = onComputerFolderViewsChange(receive, target);
  const stopSecond = onComputerFolderViewsChange(second, target);
  t.after(stop);
  t.after(stopSecond);
  const send = key => target.dispatchEvent(Object.assign(new Event('storage'), { key }));
  assert.equal(getEventListeners(target, 'storage').length, 1);
  assert.equal(getComputerFolderView('videos', more), null);
  store.setItem(COMPUTER_FOLDER_VIEWS_KEY, JSON.stringify({ v: 1, views: { videos: { [movies.key]: 'grid' } } }));
  send('unrelated');
  assert.equal(receive.mock.callCount(), 0);
  send(COMPUTER_FOLDER_VIEWS_KEY);
  assert.equal(receive.mock.calls[0].result, 'grid');
  stopSecond();
  store.removeItem(COMPUTER_FOLDER_VIEWS_KEY);
  send(null);
  assert.equal(receive.mock.calls[1].result, null);
  assert.equal(second.mock.callCount(), 1);
  stop();
  assert.equal(getEventListeners(target, 'storage').length, 0);
});

test('invalid choices, damaged storage and oversized UTF-8 values fall back safely', t => {
  const store = storage(t);
  for (const [kind, mode] of [['music', 'showcase'], ['audiobooks', 'showcase'], ['videos', 'bad'], ['other', 'grid']]) {
    assert.equal(setComputerFolderView(kind, movies.key, mode), false);
  }
  assert.equal(setComputerFolderView('videos', '', 'list'), false);
  assert.equal(store.getItem(COMPUTER_FOLDER_VIEWS_KEY), null);
  const views = { videos: { [root.key]: 'grid', [movies.key]: 'bad' }, music: { [root.key]: 'showcase' }, other: { [root.key]: 'grid' } };
  for (const raw of ['{', JSON.stringify({ v: 2, views }), JSON.stringify({ v: 1, views: [] }),
    JSON.stringify({ v: 1, views, padding: 'é'.repeat(MAX_PROFILE_BYTES / 2) })]) {
    store.setItem(COMPUTER_FOLDER_VIEWS_KEY, raw);
    assert.equal(getComputerFolderView('videos', movies, { refresh: true }), null);
  }
  store.setItem(COMPUTER_FOLDER_VIEWS_KEY, JSON.stringify({ v: 1, views }));
  assert.equal(getComputerFolderView('videos', movies), null);
  assert.equal(getComputerFolderView('videos', movies, { refresh: true }), 'grid');
  assert.equal(getComputerFolderView('music', movies), null);
  assert.equal(getComputerFolderView('other', movies), null);
  assert.ok(setComputerFolderView('videos', more.key, 'large'));
  assert.deepEqual(JSON.parse(store.getItem(COMPUTER_FOLDER_VIEWS_KEY)).views, {
    videos: { [root.key]: 'grid', [more.key]: 'large' },
  });
});

test('failed writes keep the last saved view and do not notify subscribers', t => {
  const store = storage(t);
  assert.ok(setComputerFolderView('music', clips.key, 'large'));
  assert.ok(setComputerFolderView('videos', movies.key, 'grid'));
  const saved = store.getItem(COMPUTER_FOLDER_VIEWS_KEY);
  const changes = t.mock.fn();
  t.after(onComputerFolderViewsChange(changes));
  store.setItem(STORAGE_KEYS.settings, 'x'.repeat(MAX_PROFILE_BYTES));
  assert.equal(setComputerFolderView('videos', movies.key, 'showcase'), false);
  assert.equal(getComputerFolderView('music', clips), 'large');
  assert.ok(getPersistenceWarnings().some(message => message.includes('profile is full')));
  store.removeItem(STORAGE_KEYS.settings);
  t.mock.method(store, 'setItem', () => { throw new Error('quota'); });
  assert.equal(setComputerFolderView('videos', movies.key, 'list'), false);
  assert.equal(getComputerFolderView('videos', more), 'grid');
  assert.equal(store.getItem(COMPUTER_FOLDER_VIEWS_KEY), saved);
  assert.equal(changes.mock.callCount(), 0);
  assert.ok(clearComputerFolderViews({ sync: false }));
  assert.equal(getComputerFolderView('videos', more), null);
  assert.equal(changes.mock.callCount(), 1);
  assert.ok(!getPersistenceWarnings().some(message => message.includes('Folder views')));
});

test('Purge cache preserves folder views and Reset profile removes them', async t => {
  const store = storage(t);
  const stars = fakeComputerStars();
  resetControlSession();
  t.after(resetControlSession);
  t.mock.method(globalThis, 'fetch', async (path, options) => path === '/api/v1/cache/purge'
    ? Response.json({ ok: true, data: {} }) : stars.fetch(path, options));
  assert.ok(setComputerFolderView('videos', movies.key, 'showcase'));
  await purgeDisposableCache();
  assert.equal(getComputerFolderView('videos', more, { refresh: true }), 'showcase');
  await clearCache();
  assert.equal(store.getItem(COMPUTER_FOLDER_VIEWS_KEY), null);
  assert.equal(getComputerFolderView('videos', movies), null);
});
