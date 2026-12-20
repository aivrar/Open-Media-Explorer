import test from 'node:test';
import { getEventListeners } from 'node:events';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { resetControlSession } from '../src/lib/capture-client.js';
import { arrangeComputerFavorites, normalizeComputerFavoritesOrder } from '../src/lib/computer-favorites-order.js';
import { makeComputerItem, setComputerQueue } from '../src/lib/computer-play.js';
import {
  clearComputerDragPayload, COMPUTER_DRAG_TYPE, peekComputerDragPayload,
} from '../src/lib/computer-selection.js';
import {
  computerSessionPlaylist, computerSessionPlaylists, createComputerSessionPlaylist, ensureComputerSessionPlaylists,
  nudgeComputerSessionPlaylistItems, removeComputerSessionPlaylistItems,
  reorderComputerSessionPlaylistItems, resetComputerSessionPlaylistsForTests,
} from '../src/lib/computer-session-playlists.js';
import { addFavoriteToGroup, createFavoriteGroup } from '../src/lib/favorite-groups.js';
import { clearPersistenceFailure } from '../src/lib/persistence-notice.js';
import {
  addFavorites, getState, initState, isFavorite, loadComputerStars, normalizeSettings,
  removeFavorite, setCurrentItem, subscribe,
} from '../src/lib/state.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { clearComputerQueue } from '../src/lib/computer-play.js';
import { FakeElement } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';

const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');

test('a playlist reorder outlines the row, not the whole playlist view', () => {
  assert.match(css, /\.computer-playlist-view > \.computer-viewport\.is-drop-target \{/);
  assert.equal(css.includes('.computer-playlist-view.is-drop-target'), false);
});

test('playlist remove highlights follow hover and visible keyboard focus only', () => {
  assert.doesNotMatch(css, /tr:focus-within\s+\.computer-playlist-remove\b/);
  assert.match(css, /@media \(hover: hover\)\s*\{\s*\.computer-reorder-host:not\(\.is-reordering\) \.computer-table-playlist :is\(tr:hover \.computer-playlist-remove, \.computer-playlist-remove:hover\)\s*\{/);
  assert.match(css, /\.computer-table-playlist tr:focus-visible \.computer-playlist-remove,\s*\.computer-playlist-remove:focus-visible\s*\{/);
});

test('reorder moves a playlist block without duplicating keys', () => {
  resetComputerSessionPlaylistsForTests();
  ensureComputerSessionPlaylists([], () => {});
  const playlist = createComputerSessionPlaylist({
    items: [{ ref: 'a' }, { ref: 'b' }, { ref: 'c' }, { ref: 'd' }],
  });
  const keys = playlist.items.map((item) => item.key);
  reorderComputerSessionPlaylistItems(playlist.id, [keys[0], keys[1]], 4);
  assert.deepEqual(playlist.items.map((item) => item.ref), ['c', 'd', 'a', 'b']);
  assert.deepEqual(playlist.items.map((item) => item.key), [keys[2], keys[3], keys[0], keys[1]]);
  nudgeComputerSessionPlaylistItems(playlist.id, [keys[0], keys[1]], -1);
  assert.deepEqual(playlist.items.map((item) => item.ref), ['c', 'a', 'b', 'd']);
  assert.equal(playlist.items.length, 4);
  removeComputerSessionPlaylistItems(playlist.id, [keys[0], keys[3]]);
  assert.deepEqual(playlist.items.map((item) => item.ref), ['c', 'b']);
  resetComputerSessionPlaylistsForTests();
});

test('saved Computer favorites order keeps known ids and appends new ones', () => {
  const order = normalizeComputerFavoritesOrder(['computer:b', 'nope', 'computer:b', 'computer:a', 4]);
  assert.deepEqual(order, ['computer:b', 'computer:a']);
  const favorites = [
    { id: 'computer:a' },
    { id: 'computer:c' },
    { id: 'computer:b' },
  ];
  const shown = arrangeComputerFavorites(favorites, order, (item) => item.id, (left, right) => left.id.localeCompare(right.id));
  assert.deepEqual(shown.map((item) => item.id), ['computer:b', 'computer:a', 'computer:c']);
  const large = Array.from({ length: 26000 }, (_, i) => `computer:${i}`);
  assert.deepEqual(normalizeComputerFavoritesOrder(large), large);
  const stored = normalizeSettings({ computerFavoritesOrder: ['computer:a', 'computer:a', 'computer:b'] });
  assert.deepEqual(stored.computerFavoritesOrder, ['computer:a', 'computer:b']);
  assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(stored))).computerFavoritesOrder, stored.computerFavoritesOrder);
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
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body; }
  select() { this.selected = true; }
}

function event(node, name = 'click', fields = {}) {
  const bubbles = name === 'drop' || name === 'dragover' || name === 'dragstart' || name === 'keydown' || name === 'dragenter';
  const evt = new Event(name, { cancelable: true, bubbles });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(evt, key, { value, configurable: true });
  if (!Object.hasOwn(evt, 'target')) Object.defineProperty(evt, 'target', { value: node, configurable: true });
  for (let current = node; current && !evt.cancelBubble; current = evt.bubbles ? current.parentElement : null) {
    current.dispatchEvent(evt);
  }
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
const columnText = (row, name) => row.children.find((cell) => cell.dataset?.column === name)?.textContent || '';
const titles = (host) => fileRows(host).map((row) => columnText(row, 'title'));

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

function song(id, extra = {}) {
  return {
    id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
    rel: `Record/${id}.flac`, duration: 180, ext: 'flac', probed: true, ...extra,
  };
}

function video(id, extra = {}) {
  return { id, kind: 'video', title: id, folder: 'music', rel: `Films/${id}.mkv`, duration: 2520, ...extra };
}

function setup(t, items, { realState = false } = {}) {
  resetComputerSessionViewForTests();
  resetComputerSessionPlaylistsForTests();
  clearComputerDragPayload();
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  const appNode = doc.createElement('div');
  doc.getElementById = (id) => (id === 'app' ? appNode : null);
  const win = new EventTarget();
  const frames = new Map();
  let frameId = 0;
  const observers = new Set();
  win.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
  win.cancelAnimationFrame = (key) => frames.delete(key);
  win.ResizeObserver = class {
    constructor(callback) { this.resize = callback; }
    observe(node) { this.node = node; observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const listeners = new Map();
  const onState = realState ? subscribe : (name, fn) => {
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
  const play = t.mock.fn(async () => {});
  let destroy = () => {};
  const mount = () => {
    destroy = renderComputer(host, {
      doc, win, library, appState: realState ? getState : () => app, onState, play, loadImage: async () => {},
    }) || (() => {});
  };
  t.after(() => {
    destroy();
    if (!realState) emit('mode-change', 'library');
    resetComputerSessionViewForTests();
    resetComputerSessionPlaylistsForTests();
    clearComputerQueue();
    clearComputerDragPayload();
  });
  return {
    host, doc, win, app, play, emit, mount, appNode, observers, frames,
    step(pending = 1) {
      assert.equal(frames.size, pending);
      const [[id, callback]] = frames;
      frames.delete(id);
      callback();
    },
    destroy() { destroy(); },
    flush() { for (const fn of [...frames.values()]) fn(); frames.clear(); },
    size(width) {
      const layout = klass(host, 'computer-results-layout');
      layout.clientWidth = width;
      layout.getBoundingClientRect = () => ({ left: 0, right: width, top: 0, bottom: 600, width, height: 600 });
      appNode.getBoundingClientRect = () => ({ left: 0, right: width + 20, top: 0, bottom: 700, width: width + 20, height: 700 });
      [...observers].find((observer) => observer.node === layout)?.resize();
    },
  };
}

function showSongs(host) {
  const field = labelled(host, 'Music view');
  field.value = 'songs';
  event(field, 'change');
}

function openPlaylist(host, id) {
  event(pills(host).find((pill) => pill.getAttribute('data-playlist-id') === id), 'click');
}

function refsOf(id) {
  return computerSessionPlaylist(id).items.map((item) => item.ref);
}

function keysOf(id) {
  return computerSessionPlaylist(id).items.map((item) => item.key);
}

function box(node, top, height) {
  node.getBoundingClientRect = () => ({ top, height, bottom: top + height, left: 0, right: 240, width: 240 });
}

function scrollablePlaylist(t) {
  const items = Array.from({ length: 30 }, (_, i) => song('Track ' + i));
  const ui = setup(t, items);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: items.map(({ id }) => ({ ref: id })) });
  openPlaylist(ui.host, list.id);
  ui.flush();
  const viewport = klass(ui.host, 'computer-reorder-host');
  const head = walk(viewport).find(node => node.tagName === 'THEAD');
  const line = klass(viewport, 'computer-drop-line');
  box(viewport, 100, viewport.clientHeight);
  box(head, 100, 34);
  viewport.scrollHeight = 34 + items.length * 36;
  viewport.scrollTop = 144;
  const dataTransfer = dragTransfer();
  const source = fileRows(viewport)[8];
  const over = (target, clientY) => event(target, 'dragover', { dataTransfer, clientY });
  return { ui, list, viewport, head, line, dataTransfer, source, over };
}

test('drag scroll ramps up below the sticky header, continues on it and drops at the first row', t => {
  const { ui, list, viewport, head, line, dataTransfer, source, over } = scrollablePlaylist(t);
  const row = fileRows(viewport)[4];
  box(row, 134, 36);
  event(source, 'dragstart', { dataTransfer });
  over(row, 166);
  ui.step();
  const slow = 144 - viewport.scrollTop;
  assert.ok(slow > 0);
  const before = viewport.scrollTop;
  over(row, 136);
  ui.step();
  assert.ok(before - viewport.scrollTop > slow);
  const th = head.children[0].children[0];
  event(viewport, 'dragleave', { relatedTarget: th });
  over(th, 113);
  assert.equal(line.getAttribute('data-drop-index'), '3');
  assert.equal(line.style.top, (viewport.scrollTop + 34) + 'px');
  for (let i = 0; i < 20 && ui.frames.size; i++) ui.step();
  assert.equal(viewport.scrollTop, 0);
  assert.equal(ui.frames.size, 0);
  assert.equal(line.style.top, '34px');
  assert.equal(line.getAttribute('data-drop-index'), '0');
  event(th, 'drop', { dataTransfer, clientY: 113 });
  assert.equal(refsOf(list.id)[0], 'Track 8');
  assert.doesNotMatch(line.className, /is-visible/);
});

test('drag scrolling updates the insertion line between events and stops at the bottom or in the middle', t => {
  const { ui, viewport, line, dataTransfer, source, over } = scrollablePlaylist(t);
  event(source, 'dragstart', { dataTransfer });
  over(viewport, 495);
  const start = Number(line.getAttribute('data-drop-index'));
  ui.step();
  ui.step();
  assert.ok(viewport.scrollTop > 144);
  assert.ok(Number(line.getAttribute('data-drop-index')) > start);
  over(viewport, 300);
  assert.equal(ui.frames.size, 0);
  const limit = viewport.scrollHeight - viewport.clientHeight;
  viewport.scrollTop = limit - 2;
  over(viewport, 494);
  ui.step();
  assert.equal(viewport.scrollTop, limit);
  assert.equal(line.getAttribute('data-drop-index'), '30');
  assert.equal(ui.frames.size, 0);
});

test('dragenter retargets edge scrolling and viewport scroll repaints the line', t => {
  const { ui, viewport, head, line, dataTransfer, source, over } = scrollablePlaylist(t);
  viewport.clientTop = 1;
  box(viewport, 100, viewport.clientHeight + 2);
  box(head, 101, 34);
  event(source, 'dragstart', { dataTransfer });
  over(viewport, 495);
  viewport.scrollTop += 10;
  event(viewport, 'scroll');
  assert.equal(line.getAttribute('data-drop-index'), '14');
  ui.step(2);
  assert.equal(viewport.scrollTop, 170);
  ui.step(2);
  box(source, 253, 36);
  over(source, 495);
  assert.equal(line.getAttribute('data-drop-index'), '15');
  event(head, 'dragenter', { dataTransfer, clientY: 120 });
  ui.step();
  assert.equal(viewport.scrollTop, 154);
  assert.equal(line.getAttribute('data-drop-index'), '4');
  assert.equal(line.style.top, '188px');
});

test('playlist edge scrolling cancels its pending frame on every exit', t => {
  const { ui, viewport, head, line, dataTransfer, source, over } = scrollablePlaylist(t);
  const [reorderDragover] = getEventListeners(viewport, 'dragover');
  for (const exit of ['dragleave', 'dragend', 'blur', 'drop', 'destroy']) {
    event(source, 'dragstart', { dataTransfer });
    over(head, 115);
    over(head, 116);
    event(viewport, 'dragleave', { relatedTarget: source });
    assert.equal(ui.frames.size, 1);
    assert.equal(viewport.classList.contains('is-drag-scrolling'), true);
    if (exit === 'destroy') ui.destroy();
    else if (exit === 'blur') event(ui.win, exit);
    else if (exit === 'dragend') event(ui.doc, exit);
    else if (exit === 'drop') event(source, exit, { dataTransfer });
    else event(viewport, exit, { relatedTarget: ui.doc.body });
    assert.equal(ui.frames.size, 0, exit);
    assert.equal(viewport.classList.contains('is-drag-scrolling'), false, exit);
    assert.doesNotMatch(line.className, /is-visible/, exit);
  }
  assert.equal(getEventListeners(viewport, 'dragover').includes(reorderDragover), false);
  assert.equal(getEventListeners(viewport, 'scroll').length, 0);
  assert.equal(getEventListeners(ui.doc, 'dragend').length, 0);
  assert.equal(getEventListeners(ui.win, 'blur').length, 0);
});

test('only accepted playlist copies scroll, with no reorder marker or move effect', t => {
  const { ui, viewport, head, line, over } = scrollablePlaylist(t);
  const nonMedia = over(head, 115);
  assert.equal(nonMedia.defaultPrevented, false);
  assert.equal(nonMedia.cancelBubble, false);
  assert.equal(ui.frames.size, 0);
  const files = { types: ['Files'] };
  event(head, 'dragover', { dataTransfer: files, clientY: 115 });
  ui.step();
  assert.ok(viewport.scrollTop < 144);
  assert.equal(files.dropEffect, 'copy');
  assert.doesNotMatch(line.className, /is-visible/);
  event(viewport, 'drop', { dataTransfer: files });
  assert.equal(ui.frames.size, 0);
  const copy = dragTransfer();
  copy.setData(COMPUTER_DRAG_TYPE, JSON.stringify({ kind: 'tracks', items: [{ ref: 'Track 0' }],
    source: { list: 'playlist', playlistId: 'other' } }));
  const before = viewport.scrollTop;
  event(viewport, 'dragover', { dataTransfer: copy, clientY: 488 });
  ui.step();
  assert.ok(viewport.scrollTop > before);
  assert.equal(copy.dropEffect, 'copy');
  assert.doesNotMatch(line.className, /is-visible/);
  event(viewport, 'dragleave');
  assert.equal(ui.frames.size, 0);
});

test('dragging inside a playlist moves the row and a multi-selected block', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C'), song('Song D'), song('Song E')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    name: 'Mix',
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }, { ref: 'Song D' }],
  });
  openPlaylist(ui.host, playlist.id);
  let rows = fileRows(ui.host);
  assert.deepEqual(titles(ui.host), ['Song A', 'Song B', 'Song C', 'Song D']);
  const before = keysOf(playlist.id);
  box(rows[1], 100, 40);
  const viewport = klass(ui.host, 'computer-reorder-host');
  box(viewport, 80, 400);
  const transfer = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: transfer });
  const payload = peekComputerDragPayload();
  assert.equal(payload.source.list, 'playlist');
  assert.equal(payload.source.playlistId, playlist.id);
  assert.equal(transfer.types.includes(COMPUTER_DRAG_TYPE), true);
  assert.equal(transfer.types.includes('text/plain'), false);
  const over = event(rows[1], 'dragover', { dataTransfer: transfer, clientY: 130 });
  assert.equal(over.defaultPrevented, true);
  const line = klass(ui.host, 'computer-drop-line');
  assert.equal(String(line.className).split(' ').includes('is-visible'), true);
  assert.equal(line.getAttribute('data-drop-index'), '2');
  const playlistView = klass(ui.host, 'computer-playlist-view');
  const playlistViewport = walk(playlistView).find((node) => String(node.className || '').split(' ').includes('computer-viewport'));
  event(playlistViewport, 'dragenter', { dataTransfer: transfer });
  assert.equal(String(playlistView.className).split(' ').includes('is-drop-target'), false);
  assert.equal(String(playlistViewport.className).split(' ').includes('is-drop-target'), false);
  event(rows[1], 'drop', { dataTransfer: transfer, clientY: 130 });
  assert.deepEqual(refsOf(playlist.id), ['Song B', 'Song A', 'Song C', 'Song D']);
  assert.deepEqual(keysOf(playlist.id), [before[1], before[0], before[2], before[3]]);
  assert.equal(ui.play.mock.calls.length, 0);

  rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { ctrlKey: true });
  const block = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: block });
  assert.deepEqual(peekComputerDragPayload().source.keys, [before[1], before[0]]);
  event(rows[3], 'drop', { dataTransfer: block, clientY: 10 });
  assert.deepEqual(refsOf(playlist.id), ['Song C', 'Song B', 'Song A', 'Song D']);
  assert.equal(computerSessionPlaylist(playlist.id).items.length, 4);

  rows = fileRows(ui.host);
  const end = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: end });
  event(viewport, 'drop', { dataTransfer: end, target: viewport });
  assert.deepEqual(refsOf(playlist.id), ['Song B', 'Song A', 'Song D', 'Song C']);
  assert.equal(new Set(keysOf(playlist.id)).size, 4);
});

test('CUE slices keep their keys on split selection, self, body and pill drops', (t) => {
  const ui = setup(t, [song('Same'), song('Other')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [
    { ref: 'Same', cueStart: 0, cueEnd: 60 }, { ref: 'Other' },
    { ref: 'Same', cueStart: 60, cueEnd: 120 }, { ref: 'Other' },
  ] });
  openPlaylist(ui.host, list.id);
  const original = structuredClone(list.items);
  const rows = fileRows(ui.host);
  event(rows[2], 'click', { metaKey: true });
  event(rows[0], 'click', { ctrlKey: true });
  const transfer = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: transfer });
  assert.deepEqual(peekComputerDragPayload().source.keys, [original[0].key, original[2].key]);
  event(rows[2], 'drop', { dataTransfer: transfer });
  assert.deepEqual(list.items, original);
  event(pills(ui.host)[0], 'drop', { dataTransfer: transfer });
  assert.deepEqual(list.items, [original[1], original[3], original[0], original[2]]);
  event(fileRows(ui.host)[0], 'click');
  assert.equal(ui.play.mock.calls.length, 1);
  assert.equal(fileRows(ui.host).some((row) => row.classList.contains('is-multi-selected')), false);
});

test('playlist insertion line clears on leaving a child, Escape, dragend and drop', (t) => {
  const ui = setup(t, [song('A'), song('B')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [{ ref: 'A' }, { ref: 'B' }] });
  openPlaylist(ui.host, list.id);
  const viewport = klass(ui.host, 'computer-reorder-host');
  const line = klass(viewport, 'computer-drop-line');
  for (const end of ['dragleave', 'Escape', 'dragend', 'drop']) {
    const [a, b] = fileRows(ui.host);
    const transfer = dragTransfer();
    event(a, 'dragstart', { dataTransfer: transfer });
    event(b, 'dragover', { dataTransfer: transfer });
    assert.match(line.className, /is-visible/);
    if (end === 'Escape') event(ui.win, 'keydown', { key: end });
    else if (end === 'dragleave') event(viewport, end, { target: b, relatedTarget: null });
    else if (end === 'dragend') event(ui.doc, end);
    else event(b, end, { dataTransfer: transfer });
    assert.doesNotMatch(line.className, /is-visible/);
  }
});

test('failed locked reorder and bulk remove keep saved rows and selection available for retry', (t) => {
  const ui = setup(t, [song('A'), song('B'), song('C')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [{ ref: 'A' }, { ref: 'B' }, { ref: 'C' }] });
  openPlaylist(ui.host, list.id);
  event(textOf(ui.host, 'Lock'), 'click');
  const persisted = structuredClone(ui.app.settings.computerSessionPlaylists);
  let saved = false;
  ensureComputerSessionPlaylists(persisted, (next) => {
    if (!saved) return false;
    ui.app.settings.computerSessionPlaylists = next;
    return true;
  });
  const rows = fileRows(ui.host);
  event(rows[1], 'click', { ctrlKey: true });
  event(rows[0], 'click', { shiftKey: true });
  const transfer = dragTransfer();
  event(rows[1], 'dragstart', { dataTransfer: transfer });
  event(pills(ui.host)[0], 'drop', { dataTransfer: transfer });
  event(labelled(rows[0], 'Remove track'), 'click');
  assert.deepEqual(list, persisted[0]);
  const bulk = labelled(ui.host, 'Remove selected (2)');
  assert.equal(bulk.hidden, false);
  saved = true;
  event(pills(ui.host)[0], 'drop', { dataTransfer: transfer });
  assert.deepEqual(ui.app.settings.computerSessionPlaylists[0].items.map((item) => item.ref), ['C', 'A', 'B']);
  event(bulk, 'click');
  assert.deepEqual(ui.app.settings.computerSessionPlaylists[0].items.map((item) => item.ref), ['C']);
  assert.equal(bulk.hidden, true);
});

test('a song from outside the playlist still appends, including from another playlist', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C'), song('Song D')]);
  ui.mount();
  const left = createComputerSessionPlaylist({ name: 'Left', items: [{ ref: 'Song A' }, { ref: 'Song B' }] });
  const right = createComputerSessionPlaylist({ name: 'Right', items: [{ ref: 'Song C' }] });
  showSongs(ui.host);
  const songRow = fileRows(ui.host).find((row) => columnText(row, 'title') === 'Song D');
  const transfer = dragTransfer();
  event(songRow, 'dragstart', { dataTransfer: transfer });
  assert.equal(peekComputerDragPayload().source, undefined);
  openPlaylist(ui.host, left.id);
  const before = keysOf(left.id).slice();
  const view = klass(ui.host, 'computer-playlist-view');
  const viewport = walk(view).find((node) => String(node.className || '').split(' ').includes('computer-viewport'));
  event(viewport, 'dragenter', { dataTransfer: transfer });
  assert.equal(String(view.className).split(' ').includes('is-drop-target'), false);
  assert.match(viewport.className, /is-drop-target/);
  event(viewport, 'drop', { dataTransfer: transfer });
  assert.deepEqual(refsOf(left.id), ['Song A', 'Song B', 'Song D']);
  assert.deepEqual(keysOf(left.id).slice(0, 2), before);
  assert.notEqual(keysOf(left.id)[2], before[0]);

  const rows = fileRows(ui.host);
  const copy = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: copy });
  const other = pills(ui.host).find((pill) => pill.getAttribute('data-playlist-id') === right.id);
  event(other, 'drop', { dataTransfer: copy });
  assert.deepEqual(refsOf(left.id), ['Song A', 'Song B', 'Song D']);
  assert.deepEqual(refsOf(right.id), ['Song C', 'Song A']);
  assert.notEqual(keysOf(right.id)[1], keysOf(left.id)[0]);
  assert.match(textOf(ui.host, 'Added 1 track to Right.').textContent, /Added 1 track to Right/);
});

test('playlist ctrl and shift select, and remove clears every highlighted row', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C'), song('Song D')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    name: 'Mix',
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }, { ref: 'Song D' }],
  });
  openPlaylist(ui.host, playlist.id);
  const rows = fileRows(ui.host);
  const down = event(rows[2], 'mousedown', { shiftKey: true });
  assert.equal(down.defaultPrevented, true);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[2], 'click', { shiftKey: true });
  assert.equal(ui.play.mock.calls.length, 0);
  assert.equal(rows.filter((row) => row.classList.contains('is-multi-selected')).length, 3);
  const bulk = textOf(ui.host, 'Remove selected (3)');
  assert.equal(bulk.hidden, false);
  event(bulk, 'click');
  assert.deepEqual(refsOf(playlist.id), ['Song D']);
  assert.equal(textOf(ui.host, 'Remove selected (3)'), undefined);

  const again = fileRows(ui.host);
  const remove = labelled(again[0], 'Remove track');
  event(remove, 'click');
  assert.deepEqual(refsOf(playlist.id), []);
});

test('row X removes only its own track and preserves other selected tracks', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C'), song('Song D')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }, { ref: 'Song D' }],
  });
  openPlaylist(ui.host, playlist.id);
  let rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { ctrlKey: true });
  event(labelled(rows[1], 'Remove track'), 'click');
  assert.deepEqual(refsOf(playlist.id), ['Song A', 'Song C', 'Song D']);
  checkSelection(ui.host, [0]);

  rows = fileRows(ui.host);
  event(labelled(rows[1], 'Remove track'), 'click');
  assert.deepEqual(refsOf(playlist.id), ['Song A', 'Song D']);
  checkSelection(ui.host, [0]);
});

test('deselecting the last playlist row clears the Shift anchor', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C'), song('Song D')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }, { ref: 'Song D' }],
  });
  openPlaylist(ui.host, playlist.id);
  const rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[0], 'click', { ctrlKey: true });
  checkSelection(ui.host, []);
  event(rows[3], 'click', { shiftKey: true });
  checkSelection(ui.host, [3]);
});

test('Delete and Backspace remove the playlist selection and skip the rename field', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    name: 'Mix',
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }],
  });
  openPlaylist(ui.host, playlist.id);
  const root = klass(ui.host, 'computer-playlist-view');
  const viewport = klass(ui.host, 'computer-reorder-host');
  let rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[2], 'click', { ctrlKey: true });
  const search = walk(ui.host).find((node) => node.tagName === 'INPUT' && node.type === 'search');
  event(root, 'keydown', { key: 'Backspace', target: search });
  assert.equal(refsOf(playlist.id).length, 3);
  for (const key of ['Delete', 'Backspace']) {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'repeat']) {
      const modified = event(root, 'keydown', { key, target: viewport, [modifier]: true });
      assert.equal(modified.defaultPrevented, false);
    }
  }
  assert.deepEqual(refsOf(playlist.id), ['Song A', 'Song B', 'Song C']);
  event(root, 'keydown', { key: 'Delete', target: viewport });
  assert.deepEqual(refsOf(playlist.id), ['Song B']);

  rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(root, 'keydown', { key: 'Backspace', target: viewport });
  assert.deepEqual(refsOf(playlist.id), []);

  const refilled = createComputerSessionPlaylist({
    name: 'Keep',
    items: [{ ref: 'Song A' }, { ref: 'Song B' }],
  });
  openPlaylist(ui.host, refilled.id);
  rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { ctrlKey: true });
  event(klass(ui.host, 'computer-playlist-rename-btn'), 'click');
  const input = labelled(ui.host, 'Playlist name');
  input.value = 'Renamed';
  event(root, 'keydown', { key: 'Delete', target: input });
  event(root, 'keydown', { key: 'Backspace', target: input });
  assert.deepEqual(refsOf(refilled.id), ['Song A', 'Song B']);
  event(input, 'keydown', { key: 'Enter' });
  assert.equal(computerSessionPlaylist(refilled.id).name, 'Renamed');
});

test('pointer reorders release playlist focus while Alt+Arrow keeps focus on the moved track', t => {
  const ui = setup(t, [song('A'), song('B'), song('C')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [{ ref: 'A' }, { ref: 'B' }, { ref: 'C' }] });
  openPlaylist(ui.host, list.id);
  const viewport = klass(ui.host, 'computer-reorder-host');
  for (const focusButton of [false, true]) {
    const [first, , last] = fileRows(viewport);
    (focusButton ? klass(first, 'computer-playlist-remove') : first).focus();
    const dataTransfer = dragTransfer();
    event(first, 'dragstart', { dataTransfer });
    event(last, 'dragover', { dataTransfer });
    event(last, 'drop', { dataTransfer });
    assert.equal(viewport.contains(ui.doc.activeElement), false);
    assert.equal(viewport.classList.contains('is-reordering'), true);
    event(viewport, 'pointermove');
    assert.equal(viewport.classList.contains('is-reordering'), false);
  }
  fileRows(viewport)[0].focus();
  for (const [key, index] of [['ArrowDown', 1], ['ArrowUp', 0]]) {
    event(ui.doc.activeElement, 'keydown', { key, altKey: true });
    assert.equal(ui.doc.activeElement === fileRows(viewport)[index], true, key);
    assert.equal(columnText(ui.doc.activeElement, 'title'), 'A');
  }
});

test('Delete still removes the selected block immediately after a pointer reorder', t => {
  const ui = setup(t, [song('A'), song('B'), song('C'), song('D')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: ['A', 'B', 'C', 'D'].map(ref => ({ ref })) });
  openPlaylist(ui.host, list.id);
  const viewport = klass(ui.host, 'computer-reorder-host');
  const [first, second] = fileRows(viewport);
  event(first, 'click', { ctrlKey: true });
  event(second, 'click', { shiftKey: true });
  const dataTransfer = dragTransfer();
  event(first, 'dragstart', { dataTransfer });
  event(viewport, 'drop', { dataTransfer });
  assert.deepEqual(refsOf(list.id), ['C', 'D', 'A', 'B']);
  assert.equal(ui.doc.activeElement, viewport);
  checkSelection(ui.host, [2, 3]);
  event(ui.doc.activeElement, 'keydown', { key: 'Delete' });
  assert.deepEqual(refsOf(list.id), ['C', 'D']);
});

test('Alt+Arrow reorders playlist rows and the row controls are a grip plus x', (t) => {
  const ui = setup(t, [song('Song A'), song('Song B'), song('Song C')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({
    items: [{ ref: 'Song A' }, { ref: 'Song B' }, { ref: 'Song C' }],
  });
  openPlaylist(ui.host, playlist.id);
  const view = klass(ui.host, 'computer-playlist-view');
  const buttons = walk(view).filter((node) => node.tagName === 'BUTTON');
  assert.equal(buttons.some((button) => button.textContent === 'Up' || button.textContent === 'Down'), false);
  const rowButtons = fileRows(view).flatMap((row) => walk(row).filter((node) => node.tagName === 'BUTTON'));
  assert.ok(rowButtons.length >= 3);
  assert.ok(rowButtons.every((button) => button.textContent !== 'Remove'));
  assert.ok(rowButtons.every((button) => button.getAttribute('aria-label') === 'Remove track'));
  assert.ok(rowButtons.every((button) => button.title === 'Remove from playlist'));
  assert.equal(fileRows(view).filter((row) => walk(row).some((node) => String(node.className).includes('computer-playlist-grip'))).length, 3);
  assert.match(css, /\.computer-playlist-grip/);
  assert.match(css, /\.computer-drop-line\.is-visible/);
  assert.match(css, /\.computer-table-playlist tr/);
  assert.match(css, /user-select:\s*none/);

  const root = view;
  const viewport = klass(ui.host, 'computer-reorder-host');
  const keys = keysOf(playlist.id);
  event(fileRows(ui.host)[0], 'click', { ctrlKey: true });
  event(fileRows(ui.host)[1], 'click', { ctrlKey: true });
  event(root, 'keydown', { key: 'ArrowDown', altKey: true, target: viewport });
  assert.deepEqual(keysOf(playlist.id), [keys[2], keys[0], keys[1]]);
  event(root, 'keydown', { key: 'ArrowUp', altKey: true, target: viewport });
  assert.deepEqual(keysOf(playlist.id), keys);
  assert.equal(ui.play.mock.calls.length, 0);
});

test('missing playlist members can be selected, moved and removed without starting playback', (t) => {
  const ui = setup(t, [song('Found')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [{ ref: 'Gone' }, { ref: 'Found' }] });
  openPlaylist(ui.host, list.id);
  const [missing] = fileRows(ui.host);
  event(missing, 'click', { ctrlKey: true });
  const transfer = dragTransfer();
  event(missing, 'dragstart', { dataTransfer: transfer });
  event(pills(ui.host)[0], 'drop', { dataTransfer: transfer });
  assert.deepEqual(refsOf(list.id), ['Found', 'Gone']);
  event(labelled(fileRows(ui.host)[1], 'Remove track'), 'click');
  assert.deepEqual(refsOf(list.id), ['Found']);
  assert.equal(ui.play.mock.calls.length, 0);
});

test('the playlist title has a pencil button and stays plain text', (t) => {
  const ui = setup(t, [song('Song A')]);
  ui.mount();
  const playlist = createComputerSessionPlaylist({ name: 'Mix', items: [{ ref: 'Song A' }] });
  openPlaylist(ui.host, playlist.id);
  const pencil = klass(ui.host, 'computer-playlist-rename-btn');
  assert.equal(pencil.getAttribute('aria-label'), 'Rename playlist');
  assert.equal(pencil.title, 'Rename playlist');
  assert.match(css, /\.computer-playlist-title:hover \.computer-playlist-name/);
  assert.match(css, /border-bottom:\s*1px dashed transparent/);
  assert.match(css, /\.computer-playlist-rename-btn/);
  event(pencil, 'click');
  const input = labelled(ui.host, 'Playlist name');
  assert.equal(input.hidden, false);
  assert.equal(ui.doc.activeElement, input);
  assert.equal(input.selected, true);
  input.value = '   ';
  event(input, 'keydown', { key: 'Enter' });
  assert.equal(computerSessionPlaylist(playlist.id).name, 'Mix');

  event(pencil, 'click');
  input.value = 'Nope';
  event(input, 'keydown', { key: 'Escape' });
  assert.equal(computerSessionPlaylist(playlist.id).name, 'Mix');
  assert.equal(labelled(ui.host, 'Rename playlist').textContent, 'Mix');

  event(labelled(ui.host, 'Rename playlist'), 'click');
  input.value = '<img src=x onerror=alert(1)>';
  const beforeBlur = pills(ui.host)[0];
  event(input, 'blur');
  assert.equal(pills(ui.host)[0], beforeBlur);
  assert.equal(beforeBlur.title, '<img src=x onerror=alert(1)>');
  const title = labelled(ui.host, 'Rename playlist');
  assert.equal(computerSessionPlaylist(playlist.id).name, '<img src=x onerror=alert(1)>');
  assert.equal(title.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(title.children.some((child) => child.tagName === 'IMG'), false);
});

function recentCard(host, title) {
  return walk(host).find((node) => node.className === 'computer-rail-card'
    && walk(node).some((child) => child.className === 'computer-rail-card-title' && child.textContent === title));
}

function favoriteChip(host) {
  return walk(host).find((node) => node.tagName === 'BUTTON' && String(node.textContent || '').startsWith('Favorites'));
}

const recentItems = [
  song('Old', { album: 'Old Album', mtime: 1, rel: 'Old Album/01.flac' }),
  song('New', { album: 'New Album', mtime: 9, rel: 'New Album/01.flac' }),
  video('Film', { title: 'Film', mtime: 8 }),
];

test('Recently Added cards drag onto a new playlist, a playlist pill, and Favorites', async (t) => {
  const ui = setup(t, recentItems);
  ui.mount();
  const musicView = labelled(ui.host, 'Music view');
  musicView.value = 'albums';
  event(musicView, 'change');
  ui.size(1440);
  const card = recentCard(ui.host, 'New Album');
  assert.equal(card.draggable, true);
  const transfer = dragTransfer();
  event(card, 'dragstart', { dataTransfer: transfer });
  assert.equal(transfer.types.includes(COMPUTER_DRAG_TYPE), true);
  assert.equal(transfer.types.includes('text/plain'), false);
  assert.equal(peekComputerDragPayload().items.some((item) => item.ref === 'New'), true);
  const add = klass(ui.host, 'computer-playlist-add');
  event(add, 'dragenter', { dataTransfer: transfer });
  assert.equal(String(add.className).split(' ').includes('is-drop-target'), true);
  event(add, 'drop', { dataTransfer: transfer });
  assert.equal(pills(ui.host).length, 1);
  assert.equal(computerSessionPlaylists()[0].items.some((item) => item.ref === 'New'), true);
  assert.match(walk(ui.host).map((node) => node.textContent).join('\n'), /Created /);

  const back = walk(ui.host).find((node) => String(node.textContent || '').startsWith('Music '));
  event(back, 'click');
  ui.size(1440);
  const again = recentCard(ui.host, 'New Album');
  const second = dragTransfer();
  event(again, 'dragstart', { dataTransfer: second });
  event(pills(ui.host)[0], 'drop', { dataTransfer: second });
  assert.equal(computerSessionPlaylists()[0].items.filter((item) => item.ref === 'New').length, 2);

  const intoView = dragTransfer();
  event(again, 'dragstart', { dataTransfer: intoView });
  const playlist = computerSessionPlaylists()[0];
  openPlaylist(ui.host, playlist.id);
  const view = klass(ui.host, 'computer-playlist-view');
  const viewport = walk(view).find((node) => String(node.className || '').split(' ').includes('computer-viewport'));
  event(viewport, 'dragenter', { dataTransfer: intoView });
  assert.equal(String(view.className).split(' ').includes('is-drop-target'), false);
  assert.match(viewport.className, /is-drop-target/);
  event(viewport, 'drop', { dataTransfer: intoView });
  assert.deepEqual(refsOf(playlist.id), ['New', 'New', 'New']);
  assert.equal(new Set(keysOf(playlist.id)).size, 3);
  assert.doesNotMatch(view.className, /is-drop-target/);
  assert.doesNotMatch(viewport.className, /is-drop-target/);
});

const idle = () => new Promise((resolve) => setImmediate(resolve));

async function starred(t, items) {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const server = fakeComputerStars([]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const previous = { ...getState() };
  t.mock.method(globalThis, 'fetch', (...args) => server.fetch(...args));
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  resetControlSession();
  t.after(async () => {
    await idle();
    Object.assign(getState(), previous);
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
    clearPersistenceFailure('computer-stars');
    resetControlSession();
  });
  const ui = setup(t, items, { realState: true });
  await initState();
  assert.equal(await loadComputerStars(), true);
  ui.mount();
  return ui;
}

function checkSelection(host, indexes) {
  fileRows(host).forEach((row, index) => {
    const selected = indexes.includes(index);
    assert.equal(row.classList.contains('is-multi-selected'), selected, 'highlight ' + index);
    assert.equal(row.getAttribute('aria-selected') === 'true', selected, 'aria-selected ' + index);
  });
  const label = `Remove selected (${indexes.length})`;
  const button = labelled(host, label);
  assert.equal(button.textContent, label);
  assert.equal(button.hidden, !indexes.length);
  return button;
}

async function openFourTracks(t, view) {
  const items = ['A', 'B', 'C', 'D'].map((id, index) => song(id, { track: index + 1 }));
  const ui = await starred(t, items);
  let playlist;
  if (view === 'Favorites') {
    addFavorites(items.map(item => makeComputerItem(item)));
    await idle();
    event(favoriteChip(ui.host));
  } else {
    playlist = createComputerSessionPlaylist({ items: items.map(item => ({ ref: item.id })) });
    openPlaylist(ui.host, playlist.id);
  }
  assert.deepEqual(titles(ui.host), ['A', 'B', 'C', 'D']);
  const rows = fileRows(ui.host);
  event(rows[0]);
  const [entries, index] = ui.play.mock.calls[0].arguments;
  assert.equal(index, 0);
  setComputerQueue({ entries, index, scope: playlist && { kind: 'playlist', key: playlist.id, label: playlist.name } });
  setCurrentItem(makeComputerItem(entries[index]));
  assert.equal(rows[0].getAttribute('aria-current'), 'true');
  checkSelection(ui.host, []);
  return { ...ui, rows, playlist };
}

for (const view of ['Favorites', 'Playlist']) {
  test(`${view}: Clear selection immediately removes highlights and the Shift anchor without removing tracks`, async t => {
    const { host, rows, play } = await openFourTracks(t, view);
    event(rows[0], 'click', { ctrlKey: true });
    event(rows[2], 'click', { shiftKey: true });
    const bulk = checkSelection(host, [0, 1, 2]);
    const bar = klass(host, 'computer-selection-bar');
    assert.equal(bar.hidden, false);
    assert.ok(bar.contains(bulk));
    const clear = labelled(bar, 'Clear selection');
    const star = klass(rows[3], 'computer-star');
    if (view === 'Favorites') assert.match(star.title, /only this item from Favorites/i);
    event(clear);
    checkSelection(host, []);
    if (view === 'Favorites') assert.equal(star.title, 'Favorite (F)');
    assert.equal(bar.hidden, true);
    assert.equal(rows[0].getAttribute('aria-current'), 'true');
    assert.deepEqual(titles(host), ['A', 'B', 'C', 'D']);
    event(rows[3], 'click', { shiftKey: true });
    checkSelection(host, [3]);
    assert.equal(play.mock.callCount(), 1);
    assert.equal(clear.textContent, 'Clear selection');
    assert.match(clear.title, /deselect/i);
  });

  test(`${view}: playing #1 then Ctrl-clicking #4 removes only #4`, async t => {
    const { host, rows, playlist, play } = await openFourTracks(t, view);
    event(rows[3], 'click', { ctrlKey: true });
    assert.equal(play.mock.callCount(), 1);
    const remove = checkSelection(host, [3]);
    if (playlist) {
      const wholeList = labelled(host, 'Remove playlist');
      assert.equal(wholeList.textContent, 'Remove playlist');
      assert.equal(wholeList.disabled, true);
    }
    event(remove);
    await idle();
    assert.deepEqual(titles(host), ['A', 'B', 'C']);
    if (playlist) assert.deepEqual(refsOf(playlist.id), ['A', 'B', 'C']);
    else assert.deepEqual(['A', 'B', 'C', 'D'].map(id => isFavorite('computer:' + id)), [true, true, true, false]);
    checkSelection(host, []);
  });

  test(`${view}: only explicit picks anchor Shift and every selected row is marked`, async t => {
    const { host, rows } = await openFourTracks(t, view);
    event(rows[3], 'click', { shiftKey: true });
    checkSelection(host, [3]);
    event(rows[1], 'click', { metaKey: true });
    checkSelection(host, [1, 3]);
    event(rows[0], 'click', { shiftKey: true });
    checkSelection(host, [0, 1]);
    event(rows[0], 'click', { ctrlKey: true, shiftKey: true });
    checkSelection(host, [1]);
    event(rows[3], 'click', { shiftKey: true });
    checkSelection(host, [0, 1, 2, 3]);
    event(rows[0]);
    checkSelection(host, []);
    event(rows[1], 'click', { shiftKey: true });
    checkSelection(host, [1]);
    event(rows[3], 'click', { ctrlKey: true });
    event(checkSelection(host, [1, 3]));
    await idle();
    assert.deepEqual(titles(host), ['A', 'C']);
  });
}

test('Favorites: Clear search and Clear selection operate independently', async t => {
  const { host } = await openFourTracks(t, 'Favorites');
  const search = labelled(host, 'Search favorites');
  search.value = 'B.flac';
  event(search, 'input');
  assert.deepEqual(titles(host), ['B']);
  event(fileRows(host)[0], 'click', { ctrlKey: true });
  checkSelection(host, [0]);
  const clearSearch = labelled(host, 'Clear search');
  const clearSelection = labelled(host, 'Clear selection');
  event(clearSelection);
  checkSelection(host, []);
  assert.equal(search.value, 'B.flac');
  assert.deepEqual(titles(host), ['B']);
  event(fileRows(host)[0], 'click', { ctrlKey: true });
  event(clearSearch);
  assert.deepEqual(titles(host), ['A', 'B', 'C', 'D']);
  checkSelection(host, [1]);
  assert.equal(clearSearch.textContent, 'Clear search');
  assert.equal(clearSearch.title, 'Clear the search field');
});

test('Favorites: custom lists drop hidden picks and share one bulk action with playlists', async t => {
  const { host } = await openFourTracks(t, 'Favorites');
  const { group } = createFavoriteGroup('Weekend', { assign: 'computer:B' });
  addFavoriteToGroup('computer:D', group.id);
  const rows = fileRows(host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[3], 'click', { shiftKey: true });
  checkSelection(host, [0, 1, 2, 3]);
  const filter = labelled(host, 'Filter favorites by list');
  filter.value = group.id;
  event(filter, 'change');
  assert.deepEqual(titles(host), ['B', 'D']);
  const bulk = checkSelection(host, [0, 1]);
  event(bulk);
  await idle();
  assert.deepEqual(titles(host), ['A', 'C']);
  checkSelection(host, []);
  const bar = klass(host, 'computer-selection-bar');
  const playlist = createComputerSessionPlaylist({ items: [{ ref: 'A' }, { ref: 'C' }] });
  openPlaylist(host, playlist.id);
  event(fileRows(host)[0], 'click', { ctrlKey: true });
  const removeTrack = checkSelection(host, [0]);
  assert.equal(bar.contains(bulk), false);
  assert.ok(bar.contains(removeTrack));
  event(removeTrack);
  assert.deepEqual(refsOf(playlist.id), ['C']);
  assert.ok(isFavorite('computer:A'));
});

test('Favorites: Delete and Backspace remove only highlighted visible favorites and leave typing alone', async t => {
  const { host, rows, play, doc } = await openFourTracks(t, 'Favorites');
  const viewport = klass(host, 'computer-table-scroll');
  assert.equal(event(rows[0], 'keydown', { key: 'Delete' }).defaultPrevented, false);
  event(rows[1], 'click', { ctrlKey: true });
  event(rows[3], 'click', { ctrlKey: true });
  const bulk = checkSelection(host, [1, 3]);
  for (const key of ['Delete', 'Backspace']) {
    assert.equal(event(viewport, 'keydown', { key, target: labelled(host, 'Search favorites') }).defaultPrevented, false);
    for (const tag of ['input', 'textarea', 'select', 'div']) {
      const field = doc.createElement(tag);
      field.isContentEditable = tag === 'div';
      viewport.append(field);
      assert.equal(event(field, 'keydown', { key }).defaultPrevented, false);
      field.remove();
    }
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing', 'repeat']) {
      assert.equal(event(rows[1], 'keydown', { key, [modifier]: true }).defaultPrevented, false);
    }
  }
  checkSelection(host, [1, 3]);
  const del = event(rows[3], 'keydown', { key: 'Delete' });
  assert.ok(del.defaultPrevented && del.cancelBubble);
  await idle();
  assert.deepEqual(titles(host), ['A', 'C']);
  checkSelection(host, []);
  event(fileRows(host)[0], 'click', { ctrlKey: true });
  event(fileRows(host)[1], 'click', { shiftKey: true });
  const search = labelled(host, 'Search favorites');
  search.value = 'C.flac';
  event(search, 'input');
  checkSelection(host, [0]);
  const back = event(fileRows(host)[0], 'keydown', { key: 'Backspace' });
  assert.ok(back.defaultPrevented && back.cancelBubble);
  await idle();
  event(labelled(host, 'Clear search'));
  assert.deepEqual(titles(host), ['A']);
  assert.deepEqual(['A', 'B', 'C', 'D'].map(id => isFavorite('computer:' + id)), [true, false, false, false]);
  checkSelection(host, []);
  assert.equal(play.mock.callCount(), 1);
  assert.match(bulk.title, /Favorites/);
});

test('Favorites: a row star removes only that favorite and filtering drops hidden picks', async t => {
  const { host, rows } = await openFourTracks(t, 'Favorites');
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[3], 'click', { shiftKey: true });
  checkSelection(host, [0, 1, 2, 3]);
  const star = klass(rows[1], 'computer-star');
  assert.match(star.title, /only this item from Favorites/i);
  event(star);
  await idle();
  assert.deepEqual(titles(host), ['A', 'C', 'D']);
  checkSelection(host, [0, 1, 2]);
  const search = walk(host).find(node => node.type === 'search');
  search.value = 'C.flac';
  event(search, 'input');
  assert.deepEqual(titles(host), ['C']);
  event(checkSelection(host, [0]));
  await idle();
  event(labelled(host, 'Clear search'));
  assert.deepEqual(titles(host), ['A', 'D']);
  checkSelection(host, []);
  assert.deepEqual(['A', 'B', 'C', 'D'].map(id => isFavorite('computer:' + id)), [true, false, false, true]);
});

test('playlist selection follows the occurrence key when a file appears twice', t => {
  const ui = setup(t, [song('A'), song('B')]);
  ui.mount();
  const list = createComputerSessionPlaylist({ items: [{ ref: 'A' }, { ref: 'B' }, { ref: 'A' }] });
  openPlaylist(ui.host, list.id);
  const keys = keysOf(list.id);
  event(fileRows(ui.host)[2], 'click', { ctrlKey: true });
  reorderComputerSessionPlaylistItems(list.id, [keys[2]], 0);
  event(checkSelection(ui.host, [0]));
  assert.deepEqual(keysOf(list.id), keys.slice(0, 2));
});

test('Recently Added drops onto the Favorites pill', async (t) => {
  const ui = await starred(t, recentItems);
  const musicView = labelled(ui.host, 'Music view');
  musicView.value = 'albums';
  event(musicView, 'change');
  ui.size(1440);
  const card = recentCard(ui.host, 'New Album');
  const transfer = dragTransfer();
  event(card, 'dragstart', { dataTransfer: transfer });
  const chips = walk(ui.host).find((node) => node.getAttribute?.('aria-label') === 'Media type');
  event(chips, 'dragenter', { dataTransfer: transfer });
  const favorites = favoriteChip(ui.host);
  assert.equal(favorites.hidden, false);
  event(favorites, 'dragenter', { dataTransfer: transfer });
  assert.equal(String(favorites.className).split(' ').includes('is-drop-target'), true);
  event(favorites, 'drop', { dataTransfer: transfer });
  await idle();
  assert.equal(isFavorite('computer:New'), true);
  assert.match(walk(ui.host).map((node) => node.textContent).join('\n'), /Added 1 item to Favorites/);

  event(walk(ui.host).find((node) => String(node.textContent || '').startsWith('Videos ')), 'click');
  const field = labelled(ui.host, 'Video view');
  field.value = 'movies';
  event(field, 'change');
  ui.size(1440);
  const film = recentCard(ui.host, 'Film');
  const movieDrag = dragTransfer();
  event(film, 'dragstart', { dataTransfer: movieDrag });
  event(favoriteChip(ui.host), 'drop', { dataTransfer: movieDrag });
  await idle();
  assert.equal(isFavorite('computer:Film'), true);
  assert.match(walk(ui.host).map((node) => node.textContent).join('\n'), /Added 1 item to Favorites/);
});

test('Computer Favorites scrolls per dragover without RAF and drops at the top visible index', async t => {
  const items = Array.from({ length: 20 }, (_, i) => song('Song ' + i));
  const ui = await starred(t, items);
  addFavorites(items.map(entry => makeComputerItem(entry)));
  await idle();
  delete ui.win.requestAnimationFrame;
  event(favoriteChip(ui.host), 'click');
  ui.flush();
  const viewport = klass(ui.host, 'computer-reorder-host');
  const head = walk(viewport).find(node => node.tagName === 'THEAD');
  box(viewport, 100, viewport.clientHeight);
  box(head, 100, 36);
  viewport.scrollHeight = 36 + items.length * 36;
  viewport.scrollTop = 144;
  const source = fileRows(viewport)[8];
  const title = columnText(source, 'title');
  const dataTransfer = dragTransfer();
  event(source, 'dragstart', { dataTransfer });
  event(viewport, 'dragover', { dataTransfer, clientY: 494 });
  assert.ok(viewport.scrollTop > 144);
  event(head, 'dragover', { dataTransfer, clientY: 110 });
  event(head, 'dragover', { dataTransfer, clientY: 110 });
  assert.ok(viewport.scrollTop < 144);
  assert.equal(ui.frames.size, 0);
  assert.equal(klass(viewport, 'computer-drop-line').getAttribute('data-drop-index'), '3');
  event(head, 'drop', { dataTransfer, clientY: 110 });
  const moved = fileRows(viewport).find(row => Number(row.dataset.index) === 3);
  assert.equal(columnText(moved, 'title'), title);
});

test('Computer Favorites rows reorder and the order survives a reload', async (t) => {
  const items = ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => song(id, { title: `Song ${id}`, album: `Album ${id}`, rel: `${id}.flac` }));
  const ui = await starred(t, items);
  addFavorites(items.slice(0, 4).map((entry) => makeComputerItem(entry)));
  await idle();
  event(favoriteChip(ui.host), 'click');
  assert.deepEqual(titles(ui.host), ['Song A', 'Song B', 'Song C', 'Song D']);

  let rows = fileRows(ui.host);
  const single = dragTransfer();
  event(rows[3], 'dragstart', { dataTransfer: single });
  assert.equal(peekComputerDragPayload().source.list, 'favorites');
  event(rows[0], 'drop', { dataTransfer: single });
  assert.deepEqual(titles(ui.host), ['Song D', 'Song A', 'Song B', 'Song C']);

  rows = fileRows(ui.host);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { ctrlKey: true });
  const block = dragTransfer();
  event(rows[0], 'dragstart', { dataTransfer: block });
  assert.deepEqual(peekComputerDragPayload().source.keys, ['computer:D', 'computer:A']);
  event(rows[3], 'drop', { dataTransfer: block });
  assert.deepEqual(titles(ui.host), ['Song B', 'Song D', 'Song A', 'Song C']);
  assert.deepEqual(getState().settings.computerFavoritesOrder, ['computer:B', 'computer:D', 'computer:A', 'computer:C']);

  event(ui.doc, 'keydown', { key: 'Escape' });
  const viewport = klass(ui.host, 'computer-reorder-host');
  event(fileRows(ui.host)[0], 'click', { ctrlKey: true });
  event(viewport, 'keydown', { key: 'ArrowDown', altKey: true, target: viewport });
  assert.deepEqual(titles(ui.host), ['Song D', 'Song B', 'Song A', 'Song C']);

  ui.destroy();
  assert.equal(getEventListeners(ui.doc, 'dragstart').length, 0);
  for (const type of ['keydown', 'drop', 'dragover', 'dragleave']) {
    assert.equal(getEventListeners(viewport, type).length, 0, type);
  }
  ui.mount();
  event(favoriteChip(ui.host), 'click');
  assert.deepEqual(titles(ui.host), ['Song D', 'Song B', 'Song A', 'Song C']);

  addFavorites([makeComputerItem(items[4])]);
  await idle();
  assert.deepEqual(titles(ui.host), ['Song D', 'Song B', 'Song A', 'Song C', 'Song E']);
  assert.equal(getState().settings.computerFavoritesOrder.at(-1), 'computer:E');
  addFavorites([makeComputerItem(items[5])]);
  await idle();
  assert.deepEqual(titles(ui.host).slice(-2), ['Song E', 'Song F']);
  removeFavorite('computer:A');
  await idle();
  assert.equal(getState().settings.computerFavoritesOrder.includes('computer:A'), false);
  assert.deepEqual(titles(ui.host), ['Song D', 'Song B', 'Song C', 'Song E', 'Song F']);

  const playlist = createComputerSessionPlaylist({ name: 'Kept' });
  const kept = getState().settings.computerFavoritesOrder.slice();
  const row = fileRows(ui.host)[0];
  const onto = dragTransfer();
  event(row, 'dragstart', { dataTransfer: onto });
  event(pills(ui.host).find((pill) => pill.getAttribute('data-playlist-id') === playlist.id), 'drop', { dataTransfer: onto });
  assert.deepEqual(refsOf(playlist.id), ['D']);
  assert.deepEqual(getState().settings.computerFavoritesOrder, kept);
});

test('a movie in Recently Added uses the Computer drag type', (t) => {
  const ui = setup(t, recentItems);
  ui.mount();
  ui.size(1440);
  event(walk(ui.host).find((node) => String(node.textContent || '').startsWith('Videos ')), 'click');
  const field = labelled(ui.host, 'Video view');
  field.value = 'movies';
  event(field, 'change');
  ui.size(1440);
  const card = recentCard(ui.host, 'Film');
  assert.ok(card, 'Recently Added movies render a card');
  assert.equal(card.draggable, true);
  const transfer = dragTransfer();
  event(card, 'dragstart', { dataTransfer: transfer });
  assert.equal(transfer.types.includes(COMPUTER_DRAG_TYPE), true);
  assert.equal(transfer.types.includes('text/plain'), false);
  assert.equal(peekComputerDragPayload().items[0].ref, 'Film');
  clearComputerDragPayload();
});
