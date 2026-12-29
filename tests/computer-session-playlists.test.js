import test from 'node:test';
import assert from 'node:assert/strict';

import { getState, initState, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { peekComputerDragPayload, tracksInCollection } from '../src/lib/computer-selection.js';
import {
  addComputerSessionPlaylistItems, computerSessionPlaylist, computerSessionPlaylists,
  createComputerSessionPlaylist, deleteComputerSessionPlaylist, ensureComputerSessionPlaylists,
  lockedComputerSessionPlaylists, moveComputerSessionPlaylistItem, removeComputerSessionPlaylistItem,
  renameComputerSessionPlaylist, resetComputerSessionPlaylistsForTests, resolveComputerPlaylistEntries,
  setComputerSessionPlaylistLocked,
} from '../src/lib/computer-session-playlists.js';
import {
  advanceComputerCueQueue, clearComputerQueue, computerCueAction, makeComputerItem, playComputerEntries,
} from '../src/lib/computer-play.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { matchComputerM3u } from '../src/lib/computer-m3u.js';
import { exportComputerPlaylist } from '../src/lib/computer-client.js';
import { FakeElement } from './helpers/fake-dom.js';

test('session playlists stay in memory until locked, then reload from settings', () => {
  resetComputerSessionPlaylistsForTests();
  const settings = { computerSessionPlaylists: [] };
  const persist = (locked) => { settings.computerSessionPlaylists = locked; };
  ensureComputerSessionPlaylists(() => settings.computerSessionPlaylists, persist);
  const created = createComputerSessionPlaylist({ name: 'Study', items: [{ ref: 'a' }, { ref: 'b' }] });
  assert.equal(created.name, 'Study');
  assert.equal(created.locked, false);
  assert.equal(settings.computerSessionPlaylists.length, 0);
  assert.equal(created.items.length, 2);
  assert.notEqual(created.items[0].key, created.items[1].key);

  setComputerSessionPlaylistLocked(created.id, true);
  assert.equal(settings.computerSessionPlaylists.length, 1);
  assert.equal(settings.computerSessionPlaylists[0].name, 'Study');
  assert.equal(settings.computerSessionPlaylists[0].items[0].ref, 'a');
  assert.equal(settings.computerSessionPlaylists[0].items[0].key, created.items[0].key);

  renameComputerSessionPlaylist(created.id, '   ');
  assert.equal(computerSessionPlaylist(created.id).name, 'Study');
  renameComputerSessionPlaylist(created.id, 'Evening');
  assert.equal(settings.computerSessionPlaylists[0].name, 'Evening');

  addComputerSessionPlaylistItems(created.id, [{ ref: 'c', cueTitle: 'Cue', cueStart: 12.5, cueEnd: 40 }]);
  removeComputerSessionPlaylistItem(created.id, created.items[0].key);
  moveComputerSessionPlaylistItem(created.id, 1, 0);
  assert.deepEqual(computerSessionPlaylist(created.id).items.map((item) => item.ref), ['c', 'b']);
  assert.equal(settings.computerSessionPlaylists[0].items[0].cueTitle, 'Cue');
  assert.equal(settings.computerSessionPlaylists[0].items[0].cueStart, 12.5);

  setComputerSessionPlaylistLocked(created.id, false);
  assert.deepEqual(settings.computerSessionPlaylists, []);
  assert.equal(computerSessionPlaylists().length, 1);

  setComputerSessionPlaylistLocked(created.id, true);
  resetComputerSessionPlaylistsForTests();
  ensureComputerSessionPlaylists(() => settings.computerSessionPlaylists, persist);
  assert.equal(computerSessionPlaylists().length, 1);
  assert.equal(computerSessionPlaylist(created.id).name, 'Evening');
  assert.equal(computerSessionPlaylist(created.id).locked, true);
  deleteComputerSessionPlaylist(created.id);
  assert.deepEqual(lockedComputerSessionPlaylists(), []);
  assert.deepEqual(settings.computerSessionPlaylists, []);
  resetComputerSessionPlaylistsForTests();
});

test('new playlists are named Playlist A, then Playlist B, and a taken drop name gets a suffix', () => {
  resetComputerSessionPlaylistsForTests();
  ensureComputerSessionPlaylists([], () => {});
  const first = createComputerSessionPlaylist();
  const second = createComputerSessionPlaylist({ name: 'Playlist A' });
  const third = createComputerSessionPlaylist({ name: 'Notes' });
  assert.equal(first.name, 'Playlist A');
  assert.equal(second.name, 'Playlist B');
  assert.equal(third.name, 'Notes');
  const again = createComputerSessionPlaylist({ name: 'Notes' });
  assert.equal(again.name, 'Notes 2');
  resetComputerSessionPlaylistsForTests();
});

test('resolveComputerPlaylistEntries keeps cue timing and reports a missing file', () => {
  const playlist = {
    items: [
      { key: 'i-1', ref: 'song', cueTitle: 'Intro', cuePerformer: 'Band', cueTrack: 1, cueStart: 0, cueEnd: 30 },
      { key: 'i-2', ref: 'gone', cueTitle: 'Lost' },
    ],
  };
  const library = [{ id: 'song', title: 'File title', artist: 'File artist', album: 'Album', kind: 'audio', rel: 'a.flac' }];
  const [found, missing] = resolveComputerPlaylistEntries(playlist, library);
  assert.equal(found.title, 'Intro');
  assert.equal(found.artist, 'Band');
  assert.equal(found.cueStart, 0);
  assert.equal(found.cueEnd, 30);
  assert.equal(found.playlistKey, 'i-1');
  assert.equal(library[0].title, 'File title');
  assert.equal(missing.missing, true);
  assert.equal(missing.error, 'Not found');
  assert.equal(missing.title, 'Lost');
});

test('a folder drag uses that folder slice and skips errors and snippets', () => {
  const root = [
    { id: 'a', kind: 'audio', duration: 20 },
    { id: 'b', kind: 'audio', duration: 20, error: 'bad' },
    { id: 'c', kind: 'audio', duration: 1 },
    { id: 'd', kind: 'audio', duration: 40 },
  ];
  assert.deepEqual(tracksInCollection({ title: 'Sub', entries: root, start: 1, end: 4 }).map((entry) => entry.id), ['d']);
  assert.deepEqual(tracksInCollection({ title: 'Album', tracks: root }).map((entry) => entry.id), ['a', 'd']);
});

test('cue playback seeks to cueStart and advances when cueEnd is reached', async () => {
  const played = [];
  const entries = [
    {
      id: 'song', kind: 'audio', title: 'File', artist: 'Band', album: 'Album', duration: 180,
      cueTitle: 'Intro', cuePerformer: 'Band', cueTrack: 1, cueStart: 0, cueEnd: 60.4, playlistKey: 'i-1',
    },
    {
      id: 'song', kind: 'audio', title: 'File', artist: 'Band', album: 'Album', duration: 180,
      cueTitle: 'Next', cueStart: 60.4, cueEnd: 120, playlistKey: 'i-2',
    },
  ];
  await playComputerEntries(entries, 0, {
    shuffle: false,
    play: async (item, options) => played.push({ item, options }),
  });
  assert.equal(played[0].options.startAt, 0);
  assert.equal(played[0].item.title, 'Intro');
  assert.equal(played[0].item._extra.computer.cueEnd, 60.4);
  assert.equal(played[0].item._extra.computer.cueStart, 0);
  assert.equal(computerCueAction(entries[0], 10), null);
  assert.equal(computerCueAction(entries[0], 60.4, { seeking: true }), null);
  assert.equal(computerCueAction(entries[0], 1), null);
  assert.equal(computerCueAction({ cueStart: 10, cueEnd: 20 }, 0), null);
  assert.equal(computerCueAction(entries[0], 60.4), 'advance');
  assert.deepEqual(advanceComputerCueQueue({ index: 0, entries }, 60.4), { action: 'seek', index: 1, startAt: 60.4 });
  assert.deepEqual(advanceComputerCueQueue({ index: 1, entries }, 120), { action: 'stop', index: 1 });
  const other = [
    { ...entries[0], id: 'a' },
    { id: 'b', kind: 'audio', title: 'Other', cueStart: 3, cueEnd: 9 },
  ];
  assert.equal(advanceComputerCueQueue({ index: 0, entries: other }, 60.4).action, 'advance');
  assert.equal(advanceComputerCueQueue({ index: 0, entries: other }, 60.4).startAt, 3);
  const plain = makeComputerItem({ id: 'plain', kind: 'audio', title: 'Plain' });
  assert.equal(plain._extra.computer.cueStart, undefined);
  clearComputerQueue();
});

class Node extends FakeElement {
  style = { setProperty(name, value) { this[name] = value; } };
  dataset = {};
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 1024;
  clientHeight = 396;

  get textContent() {
    return this.tagName === 'TD' && this.children.length ? this.children.map((child) => child.textContent).join('') : this.text;
  }
  set textContent(value) { this.text = value; }

  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(node, next) {
    node.remove();
    node.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) {
    return node === this || this.children.some((child) => child.contains?.(node));
  }
  focus() { this.ownerDocument.activeElement = this; }
}

function event(node, name = 'click', fields = {}) {
  const evt = new Event(name, { cancelable: true, bubbles: name === 'drop' || name === 'dragstart' || name === 'dragover' });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(evt, key, { value, configurable: true });
  node.dispatchEvent(evt);
  return evt;
}

const walk = (node) => [node, ...(node.children || []).flatMap(walk)];
const labelled = (node, label) => walk(node).find((child) => child.getAttribute?.('aria-label') === label);
const textOf = (node, value) => walk(node).find((child) => child.textContent === value);
const klass = (node, name) => walk(node).find((child) => String(child.className || '').split(' ').includes(name));
const pills = (host) => walk(host).filter((node) => node.getAttribute?.('data-playlist-id'));
const fileRows = (host) => walk(host).filter((node) => node.tagName === 'TR'
  && node.getAttribute?.('aria-hidden') !== 'true'
  && node.className !== 'computer-spacer'
  && node.className !== 'computer-inline-header'
  && node.children?.some?.((cell) => cell.tagName === 'TD'));

function dragTransfer() {
  const store = new Map();
  return {
    effectAllowed: 'copy',
    dropEffect: 'none',
    setData(type, value) { store.set(type, value); },
    getData(type) { return store.get(type) || ''; },
    get types() { return [...store.keys()]; },
    setDragImage() {},
  };
}

function setup(t, items, exportPlaylist) {
  resetComputerSessionViewForTests();
  resetComputerSessionPlaylistsForTests();
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  doc.body.focus();
  const win = new EventTarget();
  const frames = new Map();
  let frameId = 0;
  win.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
  win.cancelAnimationFrame = (key) => frames.delete(key);
  win.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  const listeners = new Map();
  const onState = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  };
  const emit = (name, value) => { for (const fn of listeners.get(name) || []) fn(value); };
  const app = { currentItem: null, settings: {}, favorites: [] };
  const library = {
    getComputerLibrary: () => ({
      revision: 1, loaded: true, folders: [{ id: 'music', path: 'D:\\Music', available: true }],
      items, error: '', status: { scanning: false, phase: 'idle', ffprobe: true, revision: 1 },
    }),
    subscribeComputerLibrary(fn) { return () => {}; fn; },
    openComputerLibrary() {},
    closeComputerLibrary() {},
    refreshAvailability() {},
  };
  const play = t.mock.fn(async () => {});
  const mount = (droppedPlaylist) => renderComputer(host, { doc, win, library, appState: () => app, onState, play, droppedPlaylist, exportPlaylist });
  mount();
  t.after(() => {
    resetComputerSessionViewForTests();
    resetComputerSessionPlaylistsForTests();
    clearComputerQueue();
    emit('mode-change', 'library');
  });
  return {
    host, doc, app, play, emit, mount, library,
    flush() { for (const fn of [...frames.values()]) fn(); frames.clear(); },
  };
}

const song = (id, extra = {}) => ({
  id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
  rel: `Record/${id}.flac`, duration: 180, ext: 'flac', probed: true, ...extra,
});

function showSongs(host) {
  const field = labelled(host, 'Music view');
  field.value = 'songs';
  event(field, 'change');
}

test('ctrl and shift select songs without playing, and escape clears the selection', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C')]);
  showSongs(ui.host);
  const rows = fileRows(ui.host);
  assert.equal(rows.length, 3);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[2], 'click', { shiftKey: true });
  assert.equal(ui.play.mock.calls.length, 0);
  assert.equal(rows.filter((row) => row.classList.contains('is-multi-selected')).length, 3);
  assert.equal(rows[1].getAttribute('aria-selected'), 'true');
  const bar = klass(ui.host, 'computer-selection-bar');
  assert.equal(bar.hidden, false);
  assert.equal(textOf(bar, '3 selected').textContent, '3 selected');
  event(ui.doc, 'keydown', { key: 'Escape' });
  assert.equal(rows.some((row) => row.classList.contains('is-multi-selected')), false);
  assert.equal(bar.hidden, true);
  event(rows[0], 'click');
  assert.equal(ui.play.mock.calls.length, 1);
});

test('dragging a selection onto + and onto a pill builds session playlists', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C')]);
  showSongs(ui.host);
  const rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { ctrlKey: true });
  const transfer = dragTransfer();
  event(rows[1], 'dragstart', { dataTransfer: transfer });
  const add = klass(ui.host, 'computer-playlist-add');
  const media = labelled(ui.host, 'Media type');
  const personal = labelled(ui.host, 'Personal collections');
  assert.equal(media.getAttribute('role'), 'group');
  assert.equal(personal.getAttribute('role'), 'group');
  assert.equal(media.parentElement, personal.parentElement);
  assert.deepEqual(media.children.map(node => node.textContent.split(' ')[0]), ['Music', 'Videos', 'Audiobooks']);
  assert.match(personal.children[0].textContent, /^Favorites/);
  const tray = klass(personal, 'computer-playlist-tray');
  assert.equal(labelled(personal, 'Session playlists').parentElement, tray);
  assert.equal(add.parentElement, tray);
  assert.equal(add.textContent, '+ New playlist');
  assert.equal(personal.children[0].hidden, false);
  assert.ok(peekComputerDragPayload());
  event(add, 'drop', { dataTransfer: transfer });
  assert.equal(peekComputerDragPayload(), null);
  assert.equal(add.textContent, '+ Playlist');
  assert.equal(pills(ui.host).length, 1);
  assert.match(pills(ui.host)[0].getAttribute('aria-label'), /Playlist A, 2 tracks/);
  assert.equal(textOf(ui.host, 'Playlist A')?.textContent, 'Playlist A');
  const back = walk(ui.host).find((node) => node.textContent?.startsWith?.('Music '));
  event(back, 'click');
  showSongs(ui.host);
  const again = fileRows(ui.host);
  event(again[2], 'click', { ctrlKey: true });
  const second = dragTransfer();
  event(again[2], 'dragstart', { dataTransfer: second });
  event(pills(ui.host)[0], 'drop', { dataTransfer: second });
  assert.match(pills(ui.host)[0].getAttribute('aria-label'), /Playlist A, 3 tracks/);
  assert.match(textOf(ui.host, 'Added 1 track to Playlist A.')?.textContent || '', /Added 1 track/);
});

test('locking a playlist reloads it, and unlocking or deleting drops it', (t) => {
  const ui = setup(t, [song('Song A')]);
  event(klass(ui.host, 'computer-playlist-add'), 'click');
  assert.equal(ui.app.settings.computerSessionPlaylists, undefined);
  const lock = textOf(ui.host, 'Lock');
  assert.equal(lock.getAttribute('aria-pressed'), 'false');
  assert.match(lock.title, /click lock to save/);
  event(lock, 'click');
  assert.equal(ui.app.settings.computerSessionPlaylists.length, 1);
  assert.equal(ui.app.settings.computerSessionPlaylists[0].locked, true);
  assert.equal(textOf(ui.host, 'Unlock').getAttribute('aria-pressed'), 'true');
  assert.match(textOf(ui.host, 'Unlock').title, /persists across restarts/);

  const rename = labelled(ui.host, 'Rename playlist');
  event(rename, 'click');
  const input = labelled(ui.host, 'Playlist name');
  input.value = 'Kept';
  event(input, 'keydown', { key: 'Enter' });
  assert.equal(ui.app.settings.computerSessionPlaylists[0].name, 'Kept');

  ui.emit('mode-change', 'library');
  resetComputerSessionPlaylistsForTests();
  ui.mount();
  assert.equal(pills(ui.host).length, 1);
  assert.match(pills(ui.host)[0].getAttribute('aria-label'), /Kept/);
  event(pills(ui.host)[0], 'click');
  event(textOf(ui.host, 'Unlock'), 'click');
  assert.deepEqual(ui.app.settings.computerSessionPlaylists, []);
  ui.emit('mode-change', 'library');
  resetComputerSessionPlaylistsForTests();
  ui.mount();
  assert.equal(pills(ui.host).length, 0);
});

test('an ephemeral playlist survives a tab change and disappears after a fresh session', (t) => {
  const ui = setup(t, [song('Song A')]);
  event(klass(ui.host, 'computer-playlist-add'), 'click');
  ui.emit('mode-change', 'library');
  ui.mount();
  assert.equal(pills(ui.host).length, 1);
  ui.emit('mode-change', 'library');
  resetComputerSessionPlaylistsForTests();
  resetComputerSessionViewForTests();
  ui.mount();
  assert.equal(pills(ui.host).length, 0);
  assert.equal(labelled(ui.host, 'Music view') != null, true);
});

test('importing a cue sheet onto a playlist seeks by cue fields and reports a missing file', async (t) => {
  const ui = setup(t, [song('Song A', { rel: 'Record/album.flac', title: 'File title' })]);
  event(klass(ui.host, 'computer-playlist-add'), 'click');
  const input = walk(ui.host).find((node) => node.getAttribute?.('accept') === '.m3u,.m3u8,.cue');
  const cue = [
    'TITLE "Session"',
    'PERFORMER "Band"',
    'FILE "album.flac" WAVE',
    'TRACK 01 AUDIO',
    'TITLE "Intro"',
    'INDEX 01 00:00:00',
    'TRACK 02 AUDIO',
    'TITLE "Later"',
    'INDEX 01 01:00:00',
    'FILE "missing.flac" WAVE',
    'TRACK 03 AUDIO',
    'TITLE "Gone"',
    'INDEX 01 00:00:00',
  ].join('\n');
  input.files = [new File([cue], 'album.cue')];
  event(input, 'change');
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(pills(ui.host)[0].getAttribute('aria-label'), /Session, 2 tracks/);
  assert.match(walk(ui.host).map((node) => node.textContent).join('\n'), /Could not find: missing\.flac/);
  event(textOf(ui.host, 'Play'), 'click');
  const entries = ui.play.mock.calls[0].arguments[0];
  assert.equal(entries[0].cueTitle, 'Intro');
  assert.equal(entries[0].cueStart, 0);
  assert.equal(entries[0].cueEnd, 60);
  assert.equal(entries[1].cueStart, 60);
  assert.equal(entries[0].id, 'Song A');
  assert.equal(entries[0].playlistKey !== entries[1].playlistKey, true);
  const remove = labelled(ui.host, 'Remove track');
  event(remove, 'click');
  assert.match(pills(ui.host)[0].getAttribute('aria-label'), /1 track/);
  const files = [new File([], 'album.flac'), new File([cue], 'album.cue')];
  const drop = event(klass(ui.host, 'computer-table-scroll'), 'drop', { dataTransfer: { types: ['Files'], files } });
  assert.ok(drop.defaultPrevented);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(computerSessionPlaylists()[0].items.map(item => item.cueTitle), ['Later', 'Intro', 'Later']);
});

test('Add to playlist creates a session list without leaving the song table', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B')]);
  showSongs(ui.host);
  const rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(textOf(ui.host, 'Add to playlist'), 'click');
  assert.equal(pills(ui.host).length, 1);
  assert.equal(labelled(ui.host, 'Music view') != null, true);
  assert.equal(fileRows(ui.host).length, 2);
});

test('locked playlists, folder expansion lock and custom Favorites order survive a real profile handoff', async (t) => {
  const storage = () => {
    const values = new Map();
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
  };
  const original = globalThis.localStorage;
  const previous = getState().settings;
  t.after(() => {
    globalThis.localStorage = original;
    getState().settings = previous;
    resetComputerSessionPlaylistsForTests();
  });
  globalThis.localStorage = storage();
  await initState();
  resetComputerSessionPlaylistsForTests();
  ensureComputerSessionPlaylists([], (locked) => saveSettings({ computerSessionPlaylists: locked }));
  createComputerSessionPlaylist({ name: 'Temporary' });
  const list = createComputerSessionPlaylist({ name: '<Saved>', items: [{ ref: 'file', cueStart: 2 }] });
  setComputerSessionPlaylistLocked(list.id, true);
  const { droppedPlaylistItems } = await import('../src/lib/computer-dropped-files.js');
  const file = Object.assign(new File(['one'], 'Secret.mp3'), { path: 'C:\\Private\\Secret.mp3' });
  addComputerSessionPlaylistItems(list.id, droppedPlaylistItems([file], { items: [], folders: [] }));
  assert.equal(list.items.length, 2);
  const saved = lockedComputerSessionPlaylists();
  ensureComputerSessionPlaylists([...saved, {
    id: 'unrelated', name: 'Another saved list', locked: true, items: [{ ref: 'folder/private.mp3' }],
  }], locked => saveSettings({ computerSessionPlaylists: locked }));
  assert.equal(computerSessionPlaylist(list.id), list);
  assert.equal(resolveComputerPlaylistEntries(list, [])[1].title, 'Secret');
  assert.deepEqual(computerSessionPlaylist('unrelated').items, []);
  ensureComputerSessionPlaylists(saved, locked => saveSettings({ computerSessionPlaylists: locked }));
  const customOrder = ['computer:b', 'computer:a'];
  saveSettings({ computerFoldersExpandLock: true, computerFavoritesOrder: customOrder });
  const values = captureProfileStorage(globalThis.localStorage);
  assert.ok(!values[STORAGE_KEYS.settings].includes('Temporary'));
  assert.doesNotMatch(JSON.stringify(values), /Secret|Private|dropped:|blob:|eqcomputerpins/);
  globalThis.localStorage = storage();
  assert.equal(restoreProfileStorageValues(values, globalThis.localStorage), true);
  await initState();
  assert.deepEqual(getState().settings.computerFavoritesOrder, customOrder);
  assert.equal(getState().settings.computerFoldersExpandLock, true);
  assert.deepEqual(getState().settings.computerSessionPlaylists, [{ ...list, items: list.items.slice(0, 1) }]);
  setComputerSessionPlaylistLocked(list.id, false);
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem(STORAGE_KEYS.settings)).computerSessionPlaylists, []);
});

test('appending to a restored playlist cannot collide with a large imported row key', () => {
  resetComputerSessionPlaylistsForTests();
  const items = ['i-999999999999', 'i-1000000000000'].map((key) => ({ key, ref: 'cue-file' }));
  const [list] = ensureComputerSessionPlaylists([{ id: 'old', name: 'CUE', locked: true, items }]);
  addComputerSessionPlaylistItems(list.id, [{ ref: 'cue-file', cueStart: 90 }]);
  assert.equal(new Set(list.items.map((item) => item.key)).size, 3);
  resetComputerSessionPlaylistsForTests();
});

test('large collections keep every row and a refused lock keeps the playlist ephemeral', () => {
  resetComputerSessionPlaylistsForTests();
  ensureComputerSessionPlaylists([], () => false);
  const items = Array.from({ length: 26000 }, (_, i) => ({ ref: 'file-' + i }));
  const list = createComputerSessionPlaylist({ items });
  assert.equal(list.items.length, items.length);
  assert.equal(list.items.at(-1).ref, 'file-25999');
  assert.equal(setComputerSessionPlaylistLocked(list.id, true), null);
  assert.equal(list.locked, false);
  assert.deepEqual(lockedComputerSessionPlaylists(), []);
  resetComputerSessionPlaylistsForTests();
});

test('cold file drops wait for the latest catalog, retain host paths and ignore a closed surface', async t => {
  const ui = setup(t, [song('Song')]);
  const snapshot = ui.library.getComputerLibrary();
  let gate = Promise.withResolvers();
  ui.library.ensureComputerLibrary = () => gate.promise;
  const start = node => {
    ui.library.getComputerLibrary = () => ({ ...snapshot, loaded: false, items: [] });
    const file = Object.assign(new File(['song'], 'Song.flac'), { path: 'D:/Music/Record/Song.flac' });
    const files = [file];
    assert.ok(event(node, 'drop', { dataTransfer: { types: ['Files'], files } }).defaultPrevented);
    file.path = '';
    files.length = 0;
  };
  const finish = async () => {
    ui.library.getComputerLibrary = () => snapshot;
    gate.resolve();
    await new Promise(setImmediate);
    gate = Promise.withResolvers();
  };
  const add = klass(ui.host, 'computer-playlist-add');
  start(add);
  assert.equal(computerSessionPlaylists().length, 0);
  await finish();
  const [list] = computerSessionPlaylists();
  start(pills(ui.host)[0]);
  await finish();
  assert.deepEqual(list.items.map(row => row.ref), ['Song', 'Song']);
  event(textOf(ui.host, 'Lock'));
  assert.equal(ui.app.settings.computerSessionPlaylists[0].items.length, 2);
  start(add);
  ui.emit('mode-change', 'library');
  await finish();
  assert.equal(computerSessionPlaylists().length, 1);
});

test('unlock restores the selected playlist without replaying the original global drop', t => {
  const ui = setup(t, [song('One'), song('Two')]);
  const first = createComputerSessionPlaylist({ items: [{ ref: 'One' }] });
  const next = createComputerSessionPlaylist({ items: [{ ref: 'One' }, { ref: 'Two' }] });
  ui.mount(first);
  const create = ui.doc.createElement;
  ui.doc.createElement = tag => {
    const node = create(tag);
    if (tag === 'section') node.querySelector = () => create('input');
    return node;
  };
  for (const count of [1, 2]) {
    if (count === 2) event(pills(ui.host).find(pill => pill.dataset.playlistId === next.id));
    ui.app.settings.computerMediaLock = { v: 1, salt: '1'.repeat(32), hash: '2'.repeat(64) };
    ui.emit('computer-lock-change');
    assert.equal(ui.host.children[0].className, 'computer-lock-gate');
    delete ui.app.settings.computerMediaLock;
    ui.emit('computer-lock-change');
    assert.equal(fileRows(ui.host).length, count);
    assert.doesNotMatch(klass(ui.host, 'computer-playlist-status').textContent, /Created/);
  }
});

test('local files drop on add, pill, open view and via Computer navigation without persisting paths', async t => {
  const ui = setup(t, [song('Song')]);
  const local = Object.assign(new File(['clip'], 'Clip.mp4'), { pywebviewFullPath: 'D:\\Private\\Clip.mp4' });
  const known = Object.assign(new File(['song'], 'Song.flac'), { pywebviewFullPath: 'd:\\music\\Record\\Song.flac' });
  const drop = (node, ...files) => event(node, 'drop', { dataTransfer: { types: ['Files'], files } });
  const add = klass(ui.host, 'computer-playlist-add');
  assert.ok(drop(add, local).defaultPrevented);
  assert.ok(textOf(ui.host, 'Clip'));
  assert.equal(textOf(ui.host, 'Export').disabled, true);
  assert.ok(textOf(ui.host, 'MP4'));
  assert.ok(drop(pills(ui.host)[0], known).defaultPrevented);
  assert.ok(drop(klass(ui.host, 'computer-playlist-view'), new File(['x'], 'Audio.wav')).defaultPrevented);
  assert.equal(drop(add, new File([], 'radio.m3u'), local).defaultPrevented, false);
  const list = computerSessionPlaylists()[0];
  assert.equal(list.items[1].ref, 'Song');
  assert.equal(list.items.length, 3);
  event(textOf(ui.host, 'Lock'));
  assert.match(klass(ui.host, 'computer-playlist-status').textContent, /session-only/);
  assert.deepEqual(ui.app.settings.computerSessionPlaylists[0].items, [list.items[1]]);
  assert.doesNotMatch(JSON.stringify(ui.app.settings), /blob:|dropped:|Private|Clip|Audio.wav/);
  event(fileRows(ui.host)[0]);
  assert.equal(ui.play.mock.calls[0].arguments[0][0].ephemeral, true);
  const created = createComputerSessionPlaylist({ items: [list.items[0]] });
  ui.mount(created);
  assert.equal(computerSessionPlaylists().length, 2);
  assert.equal(fileRows(ui.host).length, 1);
  assert.match(klass(ui.host, 'computer-playlist-status').textContent, /Created Playlist B/);
  ui.mount(created);
  assert.equal(fileRows(ui.host).length, 1, 'an already selected playlist renders on remount');
});

test('empty playlist offers live smart filters, creates tracks, toggles and appends without duplicates', t => {
  const { host, app } = setup(t, [
    song('A', { genre: 'Rock' }), song('B', { genre: 'Jazz' }),
    song('C', { artist: 'Other', genre: 'Rock' }), song('D', { missing: true }),
  ]);
  event(klass(host, 'computer-playlist-add'));
  const builder = () => klass(host, 'computer-smart-playlist');
  const toggle = klass(host, 'computer-smart-toggle');
  const summary = () => klass(builder(), 'computer-smart-summary').textContent;
  const choose = (name, checked) => {
    const box = labelled(builder(), name);
    box.checked = checked;
    event(box, 'change');
  };
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.match(summary(), /3 matching songs .*9 min/);
  choose('Artist', true);
  assert.match(summary(), /2 matching songs/);
  choose('Rock', true);
  assert.match(summary(), /3 matching songs by any selected artist or in any selected genre .*9 min/);
  choose('Favorites only', true);
  assert.equal(textOf(builder(), 'Create playlist').disabled, true);
  assert.equal(labelled(builder(), 'Artist').checked, true);
  assert.equal(labelled(builder(), 'Rock').getAttribute('aria-description'), '0 available');
  choose('Favorites only', false);
  event(textOf(builder(), 'Music'));
  assert.equal(labelled(builder(), 'Rock').checked, true);
  event(textOf(builder(), 'Videos'));
  assert.equal(labelled(builder(), 'Rock'), undefined);
  assert.equal(labelled(builder(), 'Target tracks').value, '25');
  event(textOf(builder(), 'Music'));
  assert.match(summary(), /3 matching songs/);
  choose('Artist', true);
  choose('Rock', true);
  event(textOf(builder(), 'Hours'));
  const slider = labelled(builder(), 'Playlist length');
  assert.equal(slider.step, '0.25');
  assert.match(summary(), /3 selected \(9 min\)/);
  choose('Artist', false);
  choose('Rock', false);
  choose('Jazz', true);
  assert.match(summary(), /1 selected \(3 min\)/);
  slider.value = '1.5';
  event(slider, 'input');
  assert.equal(labelled(builder(), 'Target hours').value, '1.5');
  event(textOf(builder(), 'Count'));
  assert.equal(slider.value, '25');
  event(textOf(builder(), 'Create playlist'));
  assert.equal(builder(), undefined);
  assert.equal(fileRows(host).length, 1);
  assert.equal(computerSessionPlaylists()[0].items[0].ref, 'B');
  assert.equal(klass(host, 'computer-playlist-status').textContent, 'Added 1 song (3 min)');
  event(toggle);
  assert.match(summary(), /2 matching songs/);
  event(toggle);
  assert.equal(builder(), undefined);
  event(toggle);
  event(textOf(builder(), 'Add smart tracks'));
  assert.equal(fileRows(host).length, 3);
  assert.equal(builder(), undefined);
  assert.deepEqual(computerSessionPlaylists()[0].items.map(item => item.ref).sort(), ['A', 'B', 'C']);
  assert.deepEqual(app.settings, {});
  event(toggle);
  assert.equal(textOf(builder(), 'Add smart tracks').disabled, true);
  choose('Replace existing tracks', true);
  choose('Jazz', true);
  event(textOf(builder(), 'Replace tracks'));
  assert.deepEqual(computerSessionPlaylists()[0].items.map(item => item.ref), ['B']);
  assert.equal(builder(), undefined);
});

test('the Smart Playlist preview shows the duration of the balanced tracks it will add', t => {
  const { host } = setup(t, [
    ...Array.from({ length: 20 }, (_, i) => song('Metal ' + i, { artist: 'Metallica', genre: 'Metal', duration: 480 })),
    song('Punk', { artist: 'The Clash', genre: 'Punk', duration: 120 }),
  ]);
  event(klass(host, 'computer-playlist-add'));
  const builder = klass(host, 'computer-smart-playlist');
  for (const name of ['Metallica', 'Punk']) {
    const checkbox = labelled(builder, name);
    checkbox.checked = true;
    event(checkbox, 'change');
  }
  const count = labelled(builder, 'Target songs');
  count.value = '2';
  event(count, 'input');
  assert.match(klass(builder, 'computer-smart-summary').textContent, /2 selected \(10 min\)/);
  event(textOf(builder, 'Create playlist'));
  assert.equal(klass(host, 'computer-playlist-status').textContent, 'Added 2 songs (10 min)');
  assert.ok(computerSessionPlaylists()[0].items.some(item => item.ref === 'Punk'));
});

test('replacing tracks is atomic if locked playlist persistence fails', () => {
  resetComputerSessionPlaylistsForTests();
  let writable = true;
  ensureComputerSessionPlaylists([], () => writable);
  const playlist = createComputerSessionPlaylist({ items: [{ ref: 'original' }] });
  setComputerSessionPlaylistLocked(playlist.id, true);
  writable = false;
  const result = addComputerSessionPlaylistItems(playlist.id, [{ ref: 'new' }], { replace: true });
  assert.equal(result, null);
  assert.equal(playlist.items[0].ref, 'original');
  resetComputerSessionPlaylistsForTests();
});

test('dropping a local file on the empty smart workspace opens the track list and stays session-only', t => {
  const { host, app } = setup(t, []);
  event(klass(host, 'computer-playlist-add'));
  const local = Object.assign(new File(['sample'], 'Local.wav'), { pywebviewFullPath: 'D:\\Private\\Local.wav' });
  const builder = klass(host, 'computer-smart-playlist');
  const dataTransfer = { types: ['Files'], files: [local] };
  assert.ok(event(builder, 'dragover', { dataTransfer }).defaultPrevented);
  assert.ok(event(builder, 'drop', { dataTransfer }).defaultPrevented);
  assert.equal(klass(host, 'computer-smart-playlist'), undefined);
  assert.equal(fileRows(host).length, 1);
  event(textOf(host, 'Lock'));
  assert.deepEqual(app.settings.computerSessionPlaylists[0].items, []);
  assert.doesNotMatch(JSON.stringify(app.settings), /dropped:|Private|Local.wav/);
});

test('Computer M3U handles file URIs, Unicode, duplicate filenames, suffixes and remote URLs', () => {
  const items = [
    song('a', { rel: 'Disc 1/Caf\u00e9.flac' }),
    song('b', { rel: 'Disc 1/Caf\u00e9.flac', folder: 'other' }),
    song('c', { rel: 'Disc 2/Caf\u00e9.flac' }),
    song('unique', { rel: 'Album/100%.mp3' }),
    song('punctuation', { rel: 'Album/\u65e5\u672c #1.flac' }),
    song('space', { rel: ' leading.mp3' }),
    song('dropped:1', { rel: 'Dropped.mp3', ephemeral: true }),
  ];
  const roots = [{ id: 'music', path: 'D:\\Music' }, { id: 'other', path: 'E:/Other' }];
  const lines = [
    '\ufeff#EXTM3U', '', '# comment', '#EXTINF:32,Title', 'd:\\MUSIC\\disc 1\\CAF\u00c9.flac',
    'file:///E:/Other/Disc%201/Caf%C3%A9.flac', '..\\disc 2/Caf\u00e9.flac',
    '100%.mp3', 'X:/Moved/100%.mp3', 'Disc 1/Caf\u00e9.flac', 'Caf\u00e9.flac', 'Dropped.mp3',
    'http://radio/100%.mp3', 'https://test/100%.mp3', 'file:///broken%ZZ/100%.mp3', 'file:///bad%00/100%.mp3',
    'file:///D:/Music/Album/%E6%97%A5%E6%9C%AC%20%231.flac', ' leading.mp3',
    'file:///D:/Music/Album/100%25.mp3?other', 'file:///D:/Music/Album/100%25.mp3#other',
    'file:///D:/Mu\tsic/Album/100%25.mp3', 'file:///D:/Music/Album/100%25.mp3/',
  ];
  const result = matchComputerM3u(lines.join('\r\n'), items, roots);
  assert.deepEqual(result.items.map(item => item.ref), ['a', 'b', 'c', 'unique', 'unique', 'punctuation', 'space']);
  assert.equal(result.missing.length, 3);
  assert.equal(result.skipped, 8);
  assert.throws(() => matchComputerM3u('a\n'.repeat(50001), []), /50,000/);
});

test('Import appends local playlists from picker, pill and open view and exports a locked list', async t => {
  const save = t.mock.fn(async () => ({ filename: 'Mix.m3u8', exported: 3, skipped: 1 }));
  const ui = setup(t, [song('One'), song('Two')], save);
  event(klass(ui.host, 'computer-playlist-add'));
  const status = () => klass(ui.host, 'computer-playlist-status').textContent;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const input = walk(ui.host).find(node => node.accept === '.m3u,.m3u8,.cue');
  input.click = t.mock.fn();
  const open = textOf(ui.host, 'Import');
  assert.equal(open.getAttribute('aria-label'), 'Import playlist (.m3u, .m3u8, or .cue)');
  event(open);
  assert.equal(input.click.mock.callCount(), 1);
  const output = textOf(ui.host, 'Export');
  assert.equal(output.getAttribute('aria-label'), 'Export playlist (.m3u8)');
  assert.match(output.title, /\.m3u8/);
  assert.equal(output.disabled, true);
  input.files = [{ name: 'big.m3u', size: 8388609 }];
  event(input, 'change');
  assert.match(status(), /8 MiB/);
  input.files = [new File([new Uint8Array([255])], 'invalid.m3u8')];
  event(input, 'change');
  await settle();
  assert.match(status(), /Could not read/);
  input.files = [new File(['https://example.com/One.flac'], 'online.m3u')];
  event(input, 'change');
  await settle();
  assert.match(status(), /No local files.*Library/);
  input.files = [new File(['\ufeff#EXTM3U\nRecord/Two.flac\nhttps://example.com/live'], 'Mix.M3U8')];
  event(input, 'change');
  await settle();
  assert.match(status(), /Skipped 1/);
  const drop = (target, name) => event(target, 'drop', {
    dataTransfer: { types: ['Files'], files: [new File(['One.flac'], name)] },
  });
  assert.ok(drop(pills(ui.host)[0], 'first.m3u').defaultPrevented);
  await settle();
  const view = klass(ui.host, 'computer-playlist-view');
  assert.ok(drop(view, 'second.m3u8').defaultPrevented);
  assert.equal(drop(view, 'library.pls').defaultPrevented, false);
  await settle();
  const list = computerSessionPlaylists()[0];
  assert.equal(list.name, 'Mix');
  assert.deepEqual(list.items.map(item => item.ref), ['Two', 'One', 'One']);
  let finishReading;
  input.files = [{ name: 'pending.m3u', arrayBuffer: () => new Promise(resolve => { finishReading = resolve; }) }];
  event(input, 'change');
  event(textOf(ui.host, 'Lock'));
  finishReading(new TextEncoder().encode('Two.flac').buffer);
  await settle();
  assert.equal(list.locked, true);
  assert.equal(open.disabled, true);
  assert.equal(input.disabled, true);
  event(open);
  assert.equal(input.click.mock.callCount(), 1);
  assert.ok(drop(pills(ui.host)[0], 'locked.m3u').defaultPrevented);
  assert.ok(drop(view, 'locked.cue').defaultPrevented);
  await settle();
  assert.match(status(), /Unlock Mix to import/);
  assert.equal(list.items.length, 3);
  assert.equal(output.disabled, false);
  event(output);
  await settle();
  assert.equal(save.mock.calls[0].arguments[0], list);
  assert.match(status(), /Saved Mix\.m3u8 in Downloads \(3 tracks\)\. Skipped 1/);
  save.mock.mockImplementation(async () => { throw new Error('Downloads unavailable'); });
  event(output);
  await settle();
  assert.equal(status(), 'Downloads unavailable');
});

test('Computer export sends only the playlist name, refs and chapter flags', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/session')) return Response.json({ ok: true, data: { token: 'test' } });
    calls.push([url, options.method, JSON.parse(options.body)]);
    return Response.json({ ok: true, data: { exported: 1 } });
  };
  await exportComputerPlaylist({ name: 'Test', items: [
    { ref: 'song', cueStart: 0, path: 'private', cueTitle: 'chapter' }, { ref: 'dropped:2' },
  ] }, { fetchImpl });
  assert.deepEqual(calls, [['/api/v1/computer/playlist/export', 'POST', {
    name: 'Test', items: [{ ref: 'song', cue: true }, { ref: 'dropped:2', cue: false }],
  }]]);
});
