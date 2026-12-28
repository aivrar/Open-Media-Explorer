import { readCss } from './helpers/read-css.js';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  COMPUTER_DRAG_TYPE, blockComputerDragOnField, clearComputerDragPayload, isInternalComputerDrag,
  readComputerDragPayload, writeComputerDrag,
} from '../src/lib/computer-selection.js';
import { initPlaylistDrop } from '../src/lib/playlist-drop.js';
import { clearComputerQueue, makeComputerItem } from '../src/lib/computer-play.js';
import {
  computerSessionPlaylists, createComputerSessionPlaylist, resetComputerSessionPlaylistsForTests,
} from '../src/lib/computer-session-playlists.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { FakeElement } from './helpers/fake-dom.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

function block(css, selector) {
  const source = css.replace(/\r\n/g, '\n');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*\\{([^}]*)\\}'));
  assert.ok(match, `missing rule ${selector}`);
  return match[1];
}

function dropHarness() {
  const listeners = [];
  const target = {
    addEventListener(type, fn, capture) {
      const useCapture = capture === true || capture?.capture === true;
      listeners.push({ type, fn, capture: useCapture });
    },
    removeEventListener(type, fn, capture) {
      const useCapture = capture === true || capture?.capture === true;
      const index = listeners.findIndex((item) => item.type === type && item.fn === fn && item.capture === useCapture);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const classes = new Set();
  const hint = {
    hidden: true,
    textContent: '',
    classList: {
      toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name),
    },
    setAttribute() {},
    remove() { hint.removed = true; },
  };
  const documentImpl = { body: { appendChild() {} }, createElement: () => hint };
  const imported = [];
  const dispose = initPlaylistDrop({ onPlaylist: (file) => imported.push(file), target, documentImpl });
  const fire = (type, dataTransfer, extra = {}) => {
    const event = {
      type,
      dataTransfer,
      target: extra.target ?? null,
      relatedTarget: extra.relatedTarget,
      buttons: extra.buttons,
      key: extra.key,
      prevented: false,
      stopped: false,
      preventDefault() { event.prevented = true; },
      stopPropagation() { event.stopped = true; },
    };
    const phase = extra.phase || 'both';
    const matching = listeners.filter((item) => item.type === type);
    const run = (capture) => {
      for (const item of matching) {
        if (item.capture !== capture) continue;
        item.fn(event);
      }
    };
    if (phase === 'capture' || phase === 'both') run(true);
    if ((phase === 'bubble' || phase === 'both') && !event.stopped) run(false);
    return event;
  };
  return { fire, hint, imported, dispose, listeners };
}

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

test('Issue #10: an internal Computer drag never raises the playlist-file hint, and drop or dragend clears it', async () => {
  const { fire, hint, imported, dispose, listeners } = dropHarness();
  const payload = { kind: 'tracks', items: [{ key: 'song', ref: 'song' }], count: 1 };
  const transfer = dragTransfer();
  writeComputerDrag({ dataTransfer: transfer }, payload);
  const internal = { types: ['Files', COMPUTER_DRAG_TYPE], files: [] };
  assert.equal(isInternalComputerDrag(internal), true);
  assert.equal(fire('dragenter', internal).prevented, false);
  assert.equal(fire('dragover', internal).prevented, false);
  assert.equal(hint.hidden, true, 'an in-app track drag must not show the import banner');

  clearComputerDragPayload();
  assert.equal(isInternalComputerDrag({ types: ['Files', COMPUTER_DRAG_TYPE] }), true);
  assert.equal(fire('dragover', { types: ['Files', COMPUTER_DRAG_TYPE], files: [] }).prevented, false);
  assert.equal(hint.hidden, true);

  const external = { types: ['Files'], files: [] };
  assert.equal(fire('dragover', external).prevented, true);
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent, /Drop a playlist file/);
  fire('keydown', null, { key: 'Escape' });
  assert.equal(hint.hidden, true, 'Escape clears the file hint without a picture handler');
  fire('dragover', external, { phase: 'capture' });
  assert.equal(hint.hidden, false, 'a pill stopping dragover in bubble still shows the hint');
  fire('dragend', external);
  assert.equal(hint.hidden, true, 'dragend clears the import banner');

  assert.equal(fire('dragover', external).prevented, true);
  assert.equal(hint.hidden, false);
  fire('blur', external);
  assert.equal(hint.hidden, true, 'blur clears the import banner');

  assert.equal(fire('dragover', external).prevented, true);
  fire('pointermove', external, { buttons: 1 });
  assert.equal(hint.hidden, false, 'a pointer move with a button down keeps the banner');
  fire('pointermove', external, { buttons: 0 });
  assert.equal(hint.hidden, true, 'a pointer move after the drag clears a stuck banner');

  const cue = { name: 'album.cue' };
  assert.equal(fire('dragover', external).prevented, true);
  assert.equal(hint.hidden, false);
  // A playlist pill calls stopPropagation on drop, so the window bubble never runs.
  fire('drop', { types: ['Files'], files: [cue] }, { phase: 'capture' });
  assert.equal(hint.hidden, true, 'capture-phase drop clears the banner when the pill stops the bubble');
  assert.deepEqual(imported, []);

  assert.equal(fire('dragover', external).prevented, true);
  assert.equal(fire('drop', { types: ['Files'], files: [cue] }, { phase: 'both' }).prevented, true);
  await Promise.resolve();
  assert.deepEqual(imported, [cue]);
  assert.equal(hint.hidden, true);

  assert.equal(fire('drop', { types: ['Files'], files: [{ name: 'photo.png' }] }, { phase: 'both' }).prevented, true);
  await Promise.resolve();
  assert.equal(hint.hidden, false);
  assert.equal(hint.classList.contains('is-rejected'), true);
  fire('dragend', { types: ['Files'], files: [] });
  assert.equal(hint.hidden, false, 'dragend leaves the rejection message up');
  fire('pointermove', external, { buttons: 0 });
  assert.equal(hint.hidden, false, 'a later pointer move leaves the rejection message up');

  writeComputerDrag({ dataTransfer: dragTransfer() }, payload);
  fire('drop', { types: ['Files', COMPUTER_DRAG_TYPE], files: [] }, { phase: 'both' });
  assert.equal(hint.hidden, true, 'an internal drop clears a banner that was left up');
  assert.equal(imported.length, 1);
  dispose();
  assert.equal(listeners.length, 0);
  assert.equal(hint.removed, true);
  clearComputerDragPayload();
});

test('Issue #10: an in-page drag clears an abandoned external hover, and text drops keep their default', () => {
  const { fire, hint, dispose } = dropHarness();
  const files = { types: ['Files'] };
  fire('dragover', files);
  fire('dragstart', null, { phase: 'capture' });
  assert.equal(hint.hidden, true);
  const text = { types: ['text/plain'] };
  for (const type of ['dragover', 'drop']) {
    const result = fire(type, text, { target: { tagName: 'INPUT' } });
    assert.equal(result.prevented, false);
    assert.equal(result.stopped, false);
  }
  fire('dragover', files);
  fire('dragleave', files, { relatedTarget: {} });
  assert.equal(hint.hidden, false);
  fire('dragleave', files, { relatedTarget: null });
  assert.equal(hint.hidden, true);
  dispose();
});

test('Issue #10: the playlist view fills the Computer column instead of one row', async () => {
  const css = await readCss('src/styles/computer.css');
  const root = block(css, '.computer-root');
  assert.match(root, /display:\s*flex/);
  assert.match(root, /flex-direction:\s*column/);
  assert.match(root, /height:\s*100%/);
  assert.match(css, /\.computer-content,\s*\.computer-results,\s*\.computer-album-page\s*\{[^}]*display:\s*flex;[^}]*flex:\s*1\s+1\s+0;[^}]*flex-direction:\s*column;[^}]*min-height:\s*0;/);
  assert.match(css, /\.computer-results-layout\s*\{[^}]*display:\s*flex;[^}]*flex:\s*1\s+1\s+0;[^}]*min-height:\s*0;/);

  const view = block(css, '.computer-playlist-view');
  assert.match(view, /display:\s*flex/);
  assert.match(view, /flex-direction:\s*column/);
  assert.match(view, /flex:\s*1\s+1\s+auto/);
  assert.match(view, /min-height:\s*0/);
  assert.match(css, /\.computer-playlist-header\s*\{[^}]*flex:\s*0\s+0\s+auto;/);
  const viewport = block(css, '.computer-playlist-view > .computer-viewport');
  assert.match(viewport, /flex:\s*1\s+1\s+auto/);
  assert.match(viewport, /min-height:\s*0/);
  assert.doesNotMatch(viewport, /min-height:\s*80px/);
});

test('Issue #10: an active playlist pill count inherits the chip text color', async () => {
  const css = await readCss('src/styles/computer.css');
  const library = await read('src/styles/library.css');
  const base = await readCss('src/styles/base.css');
  assert.match(css, /\.computer-playlist-pill \.computer-playlist-count\s*\{\s*color:\s*inherit;/);
  assert.match(css, /\.computer-playlist-header \.computer-playlist-count\s*\{\s*color:\s*var\(--text-dim\);/);
  const shared = css.match(/\.computer-playlist-pill \.computer-playlist-count,\s*\.computer-playlist-header \.computer-playlist-count\s*\{[^}]*\}/);
  assert.ok(shared);
  assert.doesNotMatch(shared[0], /color:/);
  const active = block(library, '.chip.is-active');
  assert.match(active, /background:\s*var\(--accent\)/);
  assert.match(active, /color:\s*var\(--accent-contrast\)/);
  const studio = block(base, ":root[data-theme='studio']");
  assert.match(studio, /--accent:\s*#f7b944/);
  assert.match(studio, /--accent-contrast:\s*#1a1102/);
  assert.match(studio, /--text-dim:\s*#c9c1b4/);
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
const klass = (node, name) => walk(node).find((child) => String(child.className || '').split(' ').includes(name));
const pills = (host) => walk(host).filter((node) => node.getAttribute?.('data-playlist-id'));
const fileRows = (host) => walk(host).filter((node) => node.tagName === 'TR'
  && node.getAttribute?.('aria-hidden') !== 'true'
  && node.className !== 'computer-spacer'
  && node.className !== 'computer-inline-header'
  && node.children?.some?.((cell) => cell.tagName === 'TD'));

function setup(t, items) {
  resetComputerSessionViewForTests();
  resetComputerSessionPlaylistsForTests();
  clearComputerDragPayload();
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
  win.ResizeObserver = class { observe() {} disconnect() {} };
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
    subscribeComputerLibrary() { return () => {}; },
    openComputerLibrary() {},
    closeComputerLibrary() {},
    refreshAvailability() {},
  };
  const mount = () => renderComputer(host, { doc, win, library, appState: () => app, onState, play: async () => {} });
  mount();
  t.after(() => {
    resetComputerSessionViewForTests();
    resetComputerSessionPlaylistsForTests();
    clearComputerQueue();
    clearComputerDragPayload();
    emit('mode-change', 'library');
  });
  return {
    host, doc, win, app, emit, mount,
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

test('Issue #10: dragging a track does not put JSON into the search box', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C')]);
  showSongs(ui.host);
  const rows = fileRows(ui.host);
  assert.equal(rows.length, 3);
  const transfer = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: transfer });
  assert.deepEqual([...transfer.types], [COMPUTER_DRAG_TYPE]);
  assert.equal(transfer.getData('text/plain'), '');
  const parsed = JSON.parse(transfer.getData(COMPUTER_DRAG_TYPE));
  assert.equal(parsed.kind, 'tracks');
  assert.equal(parsed.count, 1);
  assert.equal(readComputerDragPayload(transfer)?.items[0].ref, 'Song A');

  const search = labelled(ui.host, 'Search music');
  assert.equal(search.tagName, 'INPUT');
  search.value = 'keep';
  search.addEventListener('drop', (dropEvent) => {
    if (dropEvent.defaultPrevented) return;
    const text = dropEvent.dataTransfer?.getData?.('text/plain');
    if (text) search.value = text;
  });
  transfer.setData('text/plain', JSON.stringify(parsed));
  const dropped = event(search, 'drop', { dataTransfer: transfer });
  assert.equal(dropped.defaultPrevented, true);
  assert.equal(search.value, 'keep');

  const field = { tagName: 'TEXTAREA' };
  const guarded = { type: 'drop', target: field, dataTransfer: transfer, defaultPrevented: false, preventDefault() { guarded.defaultPrevented = true; }, stopPropagation() { guarded.stopped = true; } };
  assert.equal(blockComputerDragOnField(guarded), true);
  assert.equal(guarded.defaultPrevented, true);
  assert.equal(guarded.stopped, true);
  clearComputerDragPayload();
  const external = { type: 'drop', target: search, dataTransfer: { types: ['Files'] }, preventDefault() { external.prevented = true; } };
  assert.equal(blockComputerDragOnField(external), false);
  assert.equal(external.prevented, undefined);
});

test('Issue #10: cycling Computer tabs keeps each list where it was scrolled', (t) => {
  const songs = Array.from({ length: 40 }, (_, index) => song(`Song ${index}`, {
    album: `Album ${index}`, artist: `Artist ${index}`, genre: `Genre ${index}`, rel: `Album ${index}/track.flac`,
  }));
  const videos = Array.from({ length: 40 }, (_, index) => ({
    id: `vid-${index}`, kind: 'video', folder: 'music', title: `Video ${index}`,
    rel: `Video ${index}.mp4`, duration: 100, ext: 'mp4', probed: true,
  }));
  const books = Array.from({ length: 24 }, (_, index) => song(`Book ${index}`, {
    album: `Book ${index}`, artist: `Author ${index}`, genre: 'Audiobook', ext: 'm4b',
    rel: `Book ${index}/book.m4b`, duration: 3600,
  }));
  const ui = setup(t, [...songs, ...videos, ...books]);
  ui.app.favorites = songs.map((entry) => makeComputerItem(entry));
  ui.emit('favorites-change');

  const songsTop = 15 * 36 + 7;
  const videosTop = 20 * 36 + 3;
  const booksTop = 242 + 20;
  const favoritesTop = 8 * 36 + 19;
  const firstPlaylistTop = 16 * 36 + 5;
  const secondPlaylistTop = 9 * 36 + 6;
  const albumsTop = 4 * 242 + 12;
  const artistsTop = 5 * 242 + 8;
  const genresTop = 2 * 242 + 33;

  const chip = (prefix) => walk(ui.host).find((node) => node.tagName === 'BUTTON' && String(node.textContent || '').startsWith(prefix));
  const clickChip = (prefix) => {
    const node = chip(prefix);
    assert.ok(node, prefix);
    event(node, 'click');
  };
  const choose = (label, value) => {
    const field = labelled(ui.host, label);
    assert.ok(field, label);
    field.value = value;
    event(field, 'change');
  };
  const place = (label, top) => {
    const node = labelled(ui.host, label);
    assert.ok(node, label);
    node.scrollTop = top;
    event(node, 'scroll');
    ui.flush();
    assert.equal(node.scrollTop, top, `${label} accepts the scroll`);
    return node;
  };

  choose('Music view', 'songs');
  place('Songs', songsTop);
  clickChip('Videos ');
  choose('Video view', 'videos');
  place('Videos', videosTop);
  clickChip('Audiobooks ');
  place('Audiobooks', booksTop);
  clickChip('Favorites ');
  place('Favorites', favoritesTop);

  const items = songs.slice(0, 30).map((entry) => ({ ref: entry.id }));
  createComputerSessionPlaylist({ name: 'Mix', items });
  createComputerSessionPlaylist({ name: 'Later', items });
  assert.equal(pills(ui.host).length, 2);
  event(pills(ui.host)[0], 'click');
  place('Playlist tracks', firstPlaylistTop);
  const view = klass(ui.host, 'computer-playlist-view');
  const viewport = labelled(view, 'Playlist tracks');
  assert.ok(String(viewport.className).includes('computer-viewport'));
  assert.ok(String(viewport.className).includes('computer-table-scroll'));
  assert.equal(viewport.parentElement, view);
  assert.ok(String(view.parentElement.className).includes('computer-results'));
  assert.ok(String(view.parentElement.parentElement.className).includes('computer-results-layout'));
  const active = pills(ui.host).find((node) => String(node.className).includes('is-active'));
  assert.ok(String(active.className).includes('chip'));
  assert.equal(klass(active, 'computer-playlist-count').textContent, '30');

  event(pills(ui.host)[1], 'click');
  place('Playlist tracks', secondPlaylistTop);
  event(pills(ui.host)[0], 'click');
  assert.equal(labelled(ui.host, 'Playlist tracks').scrollTop, firstPlaylistTop, 'each playlist keeps its own scroll');
  event(pills(ui.host)[1], 'click');
  assert.equal(labelled(ui.host, 'Playlist tracks').scrollTop, secondPlaylistTop);

  clickChip('Music ');
  assert.equal(labelled(ui.host, 'Songs').scrollTop, songsTop);
  clickChip('Videos ');
  assert.equal(labelled(ui.host, 'Videos').scrollTop, videosTop);
  clickChip('Audiobooks ');
  assert.equal(labelled(ui.host, 'Audiobooks').scrollTop, booksTop);
  clickChip('Favorites ');
  assert.equal(labelled(ui.host, 'Favorites').scrollTop, favoritesTop);
  event(pills(ui.host)[0], 'click');
  assert.equal(labelled(ui.host, 'Playlist tracks').scrollTop, firstPlaylistTop);
  clickChip('Music ');
  assert.equal(labelled(ui.host, 'Songs').scrollTop, songsTop);

  choose('Music view', 'albums');
  place('Albums', albumsTop);
  choose('Music view', 'artists');
  place('Artists', artistsTop);
  choose('Music view', 'genres');
  place('Genres', genresTop);
  choose('Music view', 'folders');
  assert.ok(labelled(ui.host, 'Folders'));
  choose('Music view', 'songs');
  assert.equal(labelled(ui.host, 'Songs').scrollTop, songsTop);
  choose('Music view', 'albums');
  assert.equal(labelled(ui.host, 'Albums').scrollTop, albumsTop);
  choose('Music view', 'artists');
  assert.equal(labelled(ui.host, 'Artists').scrollTop, artistsTop);
  choose('Music view', 'genres');
  assert.equal(labelled(ui.host, 'Genres').scrollTop, genresTop);
  choose('Music view', 'songs');
  assert.equal(labelled(ui.host, 'Songs').scrollTop, songsTop);

  clickChip('Videos ');
  assert.equal(labelled(ui.host, 'Videos').scrollTop, videosTop);
  ui.emit('mode-change', 'library');
  assert.equal(ui.host.children.length, 0);
  ui.mount();
  assert.equal(labelled(ui.host, 'Videos').scrollTop, videosTop, 'leaving Computer and coming back keeps the video scroll');
  clickChip('Music ');
  assert.equal(labelled(ui.host, 'Songs').scrollTop, songsTop, 'section scroll survives a primary-tab round trip');
  clickChip('Audiobooks ');
  assert.equal(labelled(ui.host, 'Audiobooks').scrollTop, booksTop);
});

test('Issue #10: cancelled and intercepted drops release Computer state and capture listeners', (t) => {
  const ui = setup(t, [song('One')]);
  const target = klass(ui.host, 'computer-playlist-add');
  const dataTransfer = dragTransfer();
  for (const [surface, signal, fields] of [
    [ui.win, 'keydown', { key: 'Escape' }], [ui.win, 'blur', {}],
    [ui.doc, 'dragend', {}], [ui.doc, 'drop', {}], [ui.doc, 'pointermove', { buttons: 0 }],
  ]) {
    writeComputerDrag({ dataTransfer }, { kind: 'tracks', items: [{ ref: 'One' }] });
    event(target, 'dragenter', { dataTransfer });
    assert.ok(target.classList.contains('is-drop-target'));
    event(surface, signal, fields);
    assert.equal(target.classList.contains('is-drop-target'), false);
    assert.equal(isInternalComputerDrag({ types: ['text/plain'] }), false);
  }
  ui.emit('mode-change', 'library');
  for (const [surface, signals] of [[ui.doc, ['dragend', 'dragleave', 'drop', 'pointermove']], [ui.win, ['keydown', 'blur']]]) {
    for (const signal of signals) assert.equal(getEventListeners(surface, signal).length, 0, signal);
  }
});

test('Issue #10: a new query starts fresh across Music views and keeps the unfiltered playlist place', (t) => {
  const songs = Array.from({ length: 90 }, (_, i) => song(`Track ${i}`, { album: `Record ${i}` }));
  const { host, flush } = setup(t, songs);
  const choose = (value) => {
    const field = labelled(host, 'Music view');
    field.value = value;
    event(field, 'change');
  };
  const place = (label, top) => {
    const viewport = labelled(host, label);
    viewport.scrollTop = top;
    event(viewport, 'scroll');
    flush();
  };
  const clearSearch = labelled(host, 'Search music');
  const query = (value) => { clearSearch.value = value; event(clearSearch, 'input'); };
  choose('albums');
  place('Albums', 600);
  choose('songs');
  createComputerSessionPlaylist({ name: 'Query mix', items: songs.map(({ id }) => ({ ref: id })) });
  event(pills(host)[0]);
  place('Playlist tracks', 430);
  event(walk(host).find((node) => node.tagName === 'BUTTON' && node.textContent.startsWith('Music ')));
  place('Songs', 301);
  query('Record');
  assert.equal(labelled(host, 'Songs').scrollTop, 0);
  choose('albums');
  assert.equal(labelled(host, 'Albums').scrollTop, 0);
  event(pills(host)[0]);
  assert.equal(labelled(host, 'Playlist tracks').scrollTop, 430);
  event(walk(host).find((node) => node.tagName === 'BUTTON' && node.textContent.startsWith('Music ')));
  query('');
});

test('Issue #10: a captured drop uses its custom data first and keeps the memory fallback for that drop only', (t) => {
  const { host, doc } = setup(t, [song('One'), song('Two')]);
  const add = klass(host, 'computer-playlist-add');
  const payload = (ref) => ({ kind: 'tracks', items: [{ ref }], count: 1 });
  for (const custom of [true, false]) {
    writeComputerDrag({}, payload('One'));
    const dataTransfer = dragTransfer();
    if (custom) dataTransfer.setData(COMPUTER_DRAG_TYPE, JSON.stringify(payload('Two')));
    // The DOM double has no event path. Run document capture, then the target.
    const drop = event(doc, 'drop', { dataTransfer });
    assert.equal(isInternalComputerDrag({ types: [] }), false);
    add.dispatchEvent(drop);
    assert.equal(computerSessionPlaylists().at(-1).items[0].ref, custom ? 'Two' : 'One');
  }
  event(add, 'drop', { dataTransfer: dragTransfer() });
  assert.equal(computerSessionPlaylists().length, 2);
});
