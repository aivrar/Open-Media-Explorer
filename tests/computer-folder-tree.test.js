import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { purgeComputerArtworkCaches, purgeComputerArtworkFor } from '../src/lib/artwork.js';
import { getState, initState, normalizeSettings, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import {
  computerSessionPlaylist, createComputerSessionPlaylist, deleteComputerSessionPlaylist, renameComputerSessionPlaylist,
  setComputerSessionPlaylistLocked,
} from '../src/lib/computer-session-playlists.js';
import { clearComputerDragPayload, COMPUTER_DRAG_TYPE } from '../src/lib/computer-selection.js';
import { renderComputer } from '../src/modes/computer.js';
import { COMPUTER_FOLDER_ORDER_KEY, resetFolderOrderCache, setFolderOrder } from '../src/lib/computer-folder-order.js';
import { getComputerFolderName, setComputerFolderName } from '../src/lib/computer-folder-names.js';
import { FakeElement, closestTagOrClass } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };

class Node extends FakeElement {
  closest = closestTagOrClass;
  style = {
    setProperty(name, value) { this[name] = value; },
    removeProperty(name) { delete this[name]; },
  };
  dataset = {};
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 1024;
  clientHeight = 396;

  get textContent() {
    return this.tagName === 'TD' && this.children.length ? this.children.map((child) => child.textContent).join('') : this.text;
  }
  set textContent(value) { this.text = value; }

  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }

  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(node, next) {
    node.remove();
    node.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) {
    return node === this || this.children.some((child) => child.contains(node));
  }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
}

function event(node, name = 'click', fields = {}) {
  const evt = new Event(name, { cancelable: true, bubbles: name === 'dblclick' });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(evt, key, { value, configurable: true });
  if (evt.bubbles) Object.defineProperty(evt, 'target', { value: fields.target ?? node, configurable: true });
  for (let current = node; current; current = evt.bubbles && !evt.cancelBubble ? current.parentElement : null) {
    current.dispatchEvent(evt);
  }
  return evt;
}

const children = (node) => node.children.flatMap((child) => [child, ...children(child)]);
const text = (node, value) => children(node).find((child) => child.textContent === value);
const klass = (node, name) => children(node).find((child) => child.className?.split(' ').includes(name));
const labelled = (node, label) => children(node).find((child) => child.getAttribute('aria-label') === label);
const tag = (node, name) => children(node).find((child) => child.tagName === name.toUpperCase());
const isVisible = (node) => Boolean(node && !node.hidden && (!node.parentElement || isVisible(node.parentElement)));
const regions = (host, label) => children(host).find((node) => node.getAttribute('role') === 'region' && node.getAttribute('aria-label') === label);
const cardsOf = (host) => children(host).filter((node) => node.className?.split(' ').includes('computer-album-card'));
const cardTitled = (host, title) => cardsOf(host).find((card) => klass(card, 'computer-card-title')?.textContent === title);
const tableRows = (host) => tag(host, 'tbody').children.filter((row) => row.getAttribute('aria-hidden') !== 'true'
  && row.className !== 'computer-inline-header');
const rowTitled = (host, title) => tableRows(host).find((row) => text(row, title));
const toggles = (host) => children(host).filter((node) => node.className?.split(' ').includes('computer-folder-toggle'));
const rowOf = (node) => {
  let current = node;
  while (current && current.tagName !== 'TR') current = current.parentElement;
  return current;
};
const hasClass = (node, name) => Boolean(node?.className?.split(' ').includes(name) || node?.classList?.contains(name));

function track(id, rel) {
  return {
    id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
    rel, duration: 180, ext: 'flac', probed: true,
  };
}

function libraryItems() {
  return [
    track('One', 'Creed/My Own Prison/One.flac'),
    track('Two', 'Creed/My Own Prison/Two.flac'),
    track('Alpha', 'Creed/Weathered/Disc/Part/Alpha.flac'),
    track('Beta', 'Creed/Weathered/Disc/Part/Beta.flac'),
    track('Hello', 'Adele/21/Hello.flac'),
    track('Someone', 'Adele/21/Someone.flac'),
    track('Inner one', 'Other/Inner/Inner one.flac'),
    track('Inner two', 'Other/Inner/Inner two.flac'),
    track('Only', 'Singles/Only.flac'),
    track('Also', 'Singles/Also.flac'),
    ...Array.from({ length: 40 }, (_, index) => track(`Loose ${index}`, `Creed/Loose ${index}.flac`)),
    { id: 'clip', kind: 'video', title: 'Nested clip', folder: 'music', rel: 'Films/Nested/Clip.mkv', duration: 80 },
    { id: 'top-clip', kind: 'video', title: 'Top clip', folder: 'music', rel: 'Films/Top.mkv', duration: 90 },
  ];
}

function setup(t, { folders = saved, items = libraryItems() } = {}) {
  const doc = new EventTarget();
  doc.createElement = (tagName) => Object.assign(new Node('', tagName), { ownerDocument: doc });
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
    constructor(callback) { this.resize = callback; }
    observe(node) { this.node = node; }
    disconnect() {}
  };
  const listeners = new Map();
  function onState(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  }
  const emit = (name, value) => { for (const fn of listeners.get(name) || []) fn(value); };
  const app = { currentItem: null, settings: {} };
  let state = { revision: 1, loaded: true, folders, items, error: '', status: idle };
  const subscribers = new Set();
  const library = {
    getComputerLibrary: () => state,
    subscribeComputerLibrary(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
    change(next) { state = { ...state, ...next }; for (const fn of subscribers) fn(state); },
    openComputerLibrary() {},
    closeComputerLibrary() {},
    foldersChanged() {},
    rescan: t.mock.fn(),
    rescanFolder: t.mock.fn(),
    cancel() {},
    retry() {},
    refreshAvailability() {},
  };
  const play = t.mock.fn(async () => {});
  const mount = () => renderComputer(host, { doc, win, library, appState: () => app, onState, play });
  mount();
  t.after(() => emit('mode-change', 'library'));
  return {
    doc, host, app, play, emit, mount, library,
    flushFrame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const fn of pending) fn();
    },
  };
}

function select(host, label, value) {
  const field = labelled(host, label);
  field.value = value;
  event(field, 'change');
}

function searchFor(host, label, value) {
  const field = labelled(host, label);
  field.value = value;
  event(field, 'input');
}

function showFolders(host) {
  event(text(host, 'Music 50'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'folders');
}

function openFolder(host, title) {
  event(cardTitled(host, title));
  const panel = klass(host, 'computer-music-panel');
  assert.equal(panel.getAttribute('aria-label'), `Songs in ${title}`);
  return panel;
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('a folder icon expands indented tracks in place and the folder name still drills in', (t) => {
  const { host, play } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  const songs = regions(panel, 'Folder songs');
  assert.equal(klass(panel, 'computer-detail-title').textContent, 'Creed');
  assert.equal(labelled(panel, 'Back to Creed'), undefined);
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), true);
  assert.equal(labelled(panel, 'Always expand subfolders'), undefined);
  assert.equal(klass(panel, 'computer-expand-lock'), undefined);
  assert.equal(klass(panel, 'computer-tree-lock'), undefined);
  assert.equal(text(panel, 'One'), undefined);
  assert.equal(text(panel, 'Alpha'), undefined);
  const actions = klass(panel, 'computer-album-actions');
  assert.equal(text(actions, 'Play folder').textContent, 'Play folder');
  assert.equal(text(actions, 'Shuffle').textContent, 'Shuffle');
  const header = klass(panel, 'computer-music-panel-header');
  assert.deepEqual(header.children.filter((node) => !node.hidden).map((node) => node.getAttribute('aria-label') || node.textContent), [
    'Expand all subfolders', 'Rescan this folder', 'Close',
  ]);

  const prison = labelled(panel, 'Expand folder');
  assert.equal(prison.tagName, 'BUTTON');
  assert.equal(prison.type, 'button');
  assert.equal(prison.getAttribute('aria-expanded'), 'false');
  assert.equal(prison.title, 'Expand folder');
  assert.ok(klass(prison, 'computer-folder-chevron'));
  assert.ok(klass(prison, 'computer-folder-mark'));
  songs.scrollTop = 10;
  event(prison);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(klass(panel, 'computer-detail-title').textContent, 'Creed');
  assert.equal(songs.scrollTop, 10);
  const opened = labelled(panel, 'Collapse folder');
  assert.equal(opened.getAttribute('aria-expanded'), 'true');
  assert.equal(opened.getAttribute('aria-label'), 'Collapse folder');
  assert.equal(rowTitled(panel, 'One').getAttribute('data-tree-depth'), '1');
  assert.equal(rowTitled(panel, 'Two').getAttribute('data-tree-depth'), '1');
  assert.equal(rowTitled(panel, 'One').style['--computer-tree-depth'], '1');
  assert.equal(rowTitled(panel, 'One').classList.contains('is-tree-child'), true);
  assert.equal(hasClass(rowTitled(panel, 'My Own Prison'), 'is-expanded'), true);
  assert.equal(text(panel, 'Alpha'), undefined, 'a collapsed nested folder stays folded');
  const weathered = toggles(panel).find((node) => node.getAttribute('aria-expanded') === 'false');
  assert.equal(hasClass(rowOf(weathered), 'is-expanded'), false);
  assert.equal(weathered.getAttribute('aria-label'), 'Expand folder');
  assert.equal(play.mock.callCount(), 0);

  event(rowTitled(panel, 'One'));
  assert.equal(play.mock.callCount(), 1);
  assert.deepEqual(play.mock.calls[0].arguments[0].map((entry) => entry.id), ['One', 'Two']);
  assert.equal(play.mock.calls[0].arguments[1], 0);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(klass(panel, 'computer-detail-title').textContent, 'Creed');

  event(labelled(panel, 'Open My Own Prison'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in My Own Prison');
  assert.equal(klass(panel, 'computer-detail-title').textContent, 'My Own Prison');
  assert.equal(isVisible(labelled(panel, 'Back to Creed')), true);
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), false);
  assert.equal(rowTitled(panel, 'One').getAttribute('data-tree-depth'), null);
  event(rowTitled(panel, 'Two'));
  assert.deepEqual(play.mock.calls[1].arguments[0].map((entry) => entry.id), ['One', 'Two']);
  assert.equal(play.mock.calls[1].arguments[1], 1);

  event(labelled(panel, 'Back to Creed'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  const weatheredRow = rowTitled(panel, 'Weathered');
  assert.ok(weatheredRow);
  event(weatheredRow);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.equal(isVisible(labelled(panel, 'Back to Creed')), true);
  const disc = labelled(panel, 'Expand folder');
  const key = event(disc, 'keydown', { key: ' ' });
  assert.equal(key.defaultPrevented, true);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.equal(labelled(panel, 'Collapse folder').getAttribute('aria-expanded'), 'true');
  assert.equal(rowTitled(panel, 'Part').getAttribute('data-tree-depth'), '1');
  assert.equal(text(panel, 'Alpha'), undefined);
  event(labelled(panel, 'Expand folder'), 'keydown', { key: 'Enter' });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '2');
  assert.equal(rowTitled(panel, 'Beta').getAttribute('data-tree-depth'), '2');
});

test('double-clicking blank space goes up one music folder without focusing a row', t => {
  const { host, doc, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Open Weathered'));
  const back = labelled(panel, 'Back to Creed');
  event(back, 'dblclick');
  event(klass(panel, 'computer-folder-sort'), 'dblclick');
  event(rowTitled(panel, 'Disc'), 'dblclick');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  event(regions(panel, 'Folder songs'), 'dblclick', { button: 2 });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  event(regions(panel, 'Folder songs'), 'dblclick', { detail: 2 });
  flushFrame();
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(doc.activeElement, panel);
  assert.equal(rowTitled(panel, 'Weathered').contains(doc.activeElement), false);
  event(panel, 'dblclick');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
});

test('pointer Back restores the folder tree without leaving focus on a row and its EQ control', (t) => {
  const { host, doc, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Expand folder'));
  regions(panel, 'Folder songs').scrollTop = 24;
  panel.scrollTop = 12;
  event(labelled(panel, 'Open Weathered'));
  event(labelled(panel, 'Open Disc'));
  const back = labelled(panel, 'Back to Weathered');
  event(back, 'click', { detail: 1, pointerType: 'mouse' });
  flushFrame();
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.equal(isVisible(back), true);
  assert.ok(doc.activeElement === back, 'Back keeps focus while there is another parent');
  assert.equal(rowTitled(panel, 'Disc').contains(doc.activeElement), false);

  event(back, 'click', { detail: 1, pointerType: 'touch' });
  flushFrame();
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(regions(panel, 'Folder songs').scrollTop, 24);
  assert.equal(panel.scrollTop, 12);
  assert.equal(hasClass(rowTitled(panel, 'My Own Prison'), 'is-expanded'), true);
  assert.equal(hasClass(rowTitled(panel, 'Weathered'), 'is-expanded'), false);
  assert.equal(isVisible(back), false);
  assert.ok(doc.activeElement === panel, 'the panel takes focus when Back is hidden');
  assert.equal(rowTitled(panel, 'Weathered').contains(doc.activeElement), false);

  event(labelled(panel, 'Open Weathered'));
  event(back, 'click', { detail: 0, pointerType: 'pen' });
  flushFrame();
  assert.equal(doc.activeElement, panel);
});

test('keyboard Back restores focus to the subfolder row for continued navigation', (t) => {
  const { host, doc, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Open Weathered'));
  event(labelled(panel, 'Open Disc'));
  event(labelled(panel, 'Back to Weathered'), 'click', { detail: 0, pointerType: '' });
  flushFrame();
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.ok(doc.activeElement === rowTitled(panel, 'Disc'));
  event(labelled(panel, 'Back to Creed'), 'click', { detail: 0 });
  flushFrame();
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.ok(doc.activeElement === rowTitled(panel, 'Weathered'));
});

test('Escape closes a drilled-in folder panel and returns to its root tile', (t) => {
  const { host, doc, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Open Weathered'));
  event(labelled(panel, 'Open Disc'));
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, true);
  flushFrame();
  assert.equal(panel.hidden, true);
  assert.equal(doc.activeElement, cardTitled(host, 'Creed'));
});

test('expanded child tracks indent the whole row and expanded folders take the accent', (t) => {
  const { host } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Expand folder'));
  const one = rowTitled(panel, 'One');
  assert.equal(one.getAttribute('data-tree-depth'), '1');
  assert.equal(one.style['--computer-tree-depth'], '1');
  assert.equal(hasClass(one.children[0], 'computer-star-column'), true);
  assert.ok(klass(one.children[0], 'computer-star'));
  assert.equal(one.children[1].dataset.column, 'track');
  assert.equal(one.children[2].dataset.column, 'title');
  assert.equal(text(one.children[2], 'One').textContent, 'One');
  const prison = rowTitled(panel, 'My Own Prison');
  assert.equal(prison.getAttribute('data-tree-depth'), null);
  assert.equal(hasClass(prison, 'is-expanded'), true);
  assert.equal(klass(prison, 'computer-folder-toggle').getAttribute('aria-expanded'), 'true');
  const weathered = rowTitled(panel, 'Weathered');
  assert.equal(hasClass(weathered, 'is-expanded'), false);
  assert.equal(weathered.getAttribute('data-tree-depth'), null);
  assert.equal(klass(weathered, 'computer-folder-toggle').getAttribute('aria-expanded'), 'false');

  event(klass(weathered, 'computer-folder-toggle'));
  const disc = rowTitled(panel, 'Disc');
  assert.equal(disc.getAttribute('data-tree-depth'), '1');
  assert.equal(disc.style['--computer-tree-depth'], '1');
  assert.equal(hasClass(disc, 'is-expanded'), false);
  event(klass(disc, 'computer-folder-toggle'));
  const openedDisc = rowTitled(panel, 'Disc');
  assert.equal(hasClass(openedDisc, 'is-expanded'), true);
  assert.equal(klass(openedDisc, 'computer-folder-toggle').getAttribute('aria-expanded'), 'true');
  const deeper = rowTitled(panel, 'Part');
  assert.equal(deeper.getAttribute('data-tree-depth'), '2');
  assert.equal(deeper.style['--computer-tree-depth'], '2');
  assert.equal(hasClass(deeper, 'is-expanded'), false);

  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-folder-tree tr\[data-tree-depth\] \{[^}]*padding-inline-start: var\(--computer-tree-indent\);/);
  assert.match(css, /--computer-tree-step: 32px;/);
  assert.match(css, /--computer-tree-cap: 96px;/);
  assert.match(css, /\.computer-folder-tree tr\[data-tree-depth\]::before \{[^}]*width: 1px;/);
  assert.match(css, /\.computer-folder-tree tr\.computer-directory-row\.is-expanded \{[^}]*background: var\(--accent\);[^}]*color: var\(--accent-contrast\);/);
  assert.match(css, /\.computer-folder-chevron,\s*\.computer-folder-mark,\s*\.computer-quiet/);
  assert.doesNotMatch(css, /tr\[data-tree-depth\] > td\[data-column="title"\]/);
});

test('expand all and collapse all fold every nested subfolder without moving the list', (t) => {
  const { host, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  const songs = regions(panel, 'Folder songs');
  songs.scrollTop = 200;
  event(labelled(panel, 'Expand all subfolders'));
  assert.equal(songs.scrollTop, 200);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(labelled(panel, 'Expand all subfolders'), undefined);
  songs.scrollTop = 0;
  event(songs, 'scroll');
  flushFrame();
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
  assert.ok(toggles(panel).length >= 3);
  assert.ok(toggles(panel).every((node) => node.getAttribute('aria-expanded') === 'true'));
  assert.equal(rowTitled(panel, 'One').getAttribute('data-tree-depth'), '1');
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '3');
  assert.equal(rowTitled(panel, 'Beta').getAttribute('data-tree-depth'), '3');
  assert.equal(rowTitled(panel, 'Loose 0').getAttribute('data-tree-depth'), null);

  songs.scrollTop = 36;
  event(labelled(panel, 'Collapse all subfolders'));
  assert.equal(songs.scrollTop, 36);
  assert.equal(text(panel, 'One'), undefined);
  assert.equal(text(panel, 'Alpha'), undefined);
  assert.ok(toggles(panel).every((node) => node.getAttribute('aria-expanded') === 'false'));
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), true);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
});

test('the toolbar always-expand control is saved and opens the next folder with its subfolders expanded', (t) => {
  const { host, app, emit, mount } = setup(t);
  showFolders(host);
  select(host, 'Music view', 'albums');
  assert.equal(isVisible(labelled(host, 'Always expand subfolders')), false);
  select(host, 'Music view', 'folders');
  const panel = openFolder(host, 'Creed');
  const lock = labelled(host, 'Always expand subfolders');
  assert.equal(isVisible(lock), true);
  assert.equal(klass(host, 'computer-shuffle-toggle').nextElementSibling, lock);
  assert.equal(klass(host, 'computer-toolbar').contains(lock), true);
  assert.equal(klass(panel, 'computer-music-panel-header').contains(lock), false);
  assert.equal(klass(panel, 'computer-expand-lock'), undefined);
  const bars = children(tag(lock, 'svg')).filter((node) => node.tagName === 'RECT');
  assert.equal(tag(lock, 'svg').getAttribute('viewBox'), '0 0 18 16');
  assert.equal(tag(lock, 'svg').getAttribute('fill'), 'currentColor');
  assert.equal(tag(lock, 'svg').getAttribute('shape-rendering'), 'crispEdges');
  assert.deepEqual(bars.map((bar) => bar.getAttribute('width')), ['14', '9', '9', '9', '14']);
  assert.equal(children(tag(lock, 'svg')).some((node) => node.tagName === 'PATH'), false);
  assert.equal(lock.getAttribute('aria-pressed'), 'false');
  const header = klass(panel, 'computer-music-panel-header');
  assert.deepEqual(header.children.filter((node) => !node.hidden).map((node) => node.getAttribute('aria-label') || node.textContent), [
    'Expand all subfolders', 'Rescan this folder', 'Close',
  ]);
  event(lock);
  assert.equal(lock.getAttribute('aria-pressed'), 'true');
  assert.equal(lock.getAttribute('aria-label'), 'Always expand subfolders');
  assert.equal(lock.title, 'Always expand subfolders: on');
  assert.equal(app.settings.computerFoldersExpandLock, true);
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '3');

  event(labelled(panel, 'Open Weathered'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '2');
  event(labelled(panel, 'Back to Creed'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');

  event(labelled(panel, 'Collapse all subfolders'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(text(panel, 'Alpha'), undefined);
  assert.equal(lock.getAttribute('aria-pressed'), 'true');

  emit('mode-change', 'now-playing');
  mount();
  const restored = klass(host, 'computer-music-panel');
  assert.equal(restored.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(labelled(host, 'Always expand subfolders').getAttribute('aria-pressed'), 'true');
  assert.equal(klass(restored, 'computer-expand-lock'), undefined);
  assert.equal(rowTitled(restored, 'Alpha').getAttribute('data-tree-depth'), '3');
  assert.equal(app.settings.computerFoldersExpandLock, true);

  const adele = openFolder(host, 'Adele');
  assert.equal(rowTitled(adele, 'Hello').getAttribute('data-tree-depth'), '1');
  event(cardTitled(host, 'Creed'));
  assert.equal(rowTitled(host, 'Alpha').getAttribute('data-tree-depth'), '3');

  event(labelled(host, 'Always expand subfolders'));
  assert.equal(app.settings.computerFoldersExpandLock, false);
  assert.equal(labelled(host, 'Always expand subfolders').getAttribute('aria-pressed'), 'false');
  assert.equal(rowTitled(host, 'Alpha').getAttribute('data-tree-depth'), '3');

  const other = openFolder(host, 'Other');
  assert.equal(text(other, 'Inner one'), undefined);
  assert.equal(labelled(other, 'Expand folder').getAttribute('aria-expanded'), 'false');
  event(cardTitled(host, 'Creed'));
  assert.equal(klass(host, 'computer-music-panel').getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(rowTitled(host, 'Alpha').getAttribute('data-tree-depth'), '3', 'a folder remembers the expansion it already had');
});

test('a folder with no subfolders and a video folder leave the tree controls hidden', (t) => {
  const { host, play } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Singles');
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), false);
  assert.equal(labelled(panel, 'Always expand subfolders'), undefined);
  assert.equal(isVisible(labelled(host, 'Always expand subfolders')), true);
  assert.equal(toggles(panel).length, 0);
  assert.equal(tag(panel, 'table').getAttribute('aria-rowcount'), '3');
  event(rowTitled(panel, 'Only'));
  assert.deepEqual(play.mock.calls[0].arguments[0].map((entry) => entry.id), ['Also', 'Only']);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Singles');

  select(host, 'Music view', 'songs');
  assert.equal(isVisible(labelled(host, 'Always expand subfolders')), false);
  select(host, 'Music view', 'folders');
  assert.equal(isVisible(labelled(host, 'Always expand subfolders')), true);

  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'folders');
  event(cardTitled(host, 'Films'));
  assert.ok(text(host, 'Nested'));
  assert.ok(text(host, 'Top clip'));
  assert.equal(isVisible(labelled(host, 'Expand all subfolders')), false);
  assert.equal(isVisible(labelled(host, 'Always expand subfolders')), false);
  assert.equal(toggles(host).length, 0);
});

test('Show in Computer still finds a track while a subfolder is expanded', (t) => {
  const { host, app, emit } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Expand all subfolders'));
  assert.equal(rowTitled(panel, 'One').getAttribute('data-tree-depth'), '1');

  app.currentItem = { id: 'computer:Loose 0' };
  emit('computer-locate-playing');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(host.ownerDocument.activeElement.getAttribute('aria-current'), 'true');
  assert.ok(text(host.ownerDocument.activeElement, 'Loose 0'));

  app.currentItem = { id: 'computer:Alpha' };
  emit('computer-locate-playing');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Part');
  assert.equal(host.ownerDocument.activeElement.getAttribute('aria-current'), 'true');
  assert.ok(text(host.ownerDocument.activeElement, 'Alpha'));
});

test('computerFoldersExpandLock defaults off and round-trips in saved settings', async () => {
  assert.equal(normalizeSettings({}).computerFoldersExpandLock, false);
  assert.equal(normalizeSettings({ computerFoldersExpandLock: true }).computerFoldersExpandLock, true);
  assert.equal(normalizeSettings({ computerFoldersExpandLock: 'yes' }).computerFoldersExpandLock, false);

  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-folder-toggle\[aria-expanded="true"\] \.computer-folder-chevron \{ transform: rotate\(90deg\); \}/);
  assert.match(css, /\.computer-folder-tree tr\[data-tree-depth\] \{[^}]*padding-inline-start: var\(--computer-tree-indent\);/);
  assert.match(css, /\.computer-music-panel-header \.btn\.computer-tree-btn\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.computer-toolbar \.computer-expand-lock\[aria-pressed="true"\] \{[^}]*background: var\(--accent\);[^}]*color: var\(--accent-contrast\);/);
  assert.doesNotMatch(css, /computer-tree-lock/);

  const oldStorage = globalThis.localStorage;
  const oldSettings = getState().settings;
  const storage = memoryStorage();
  try {
    globalThis.localStorage = storage;
    await initState();
    assert.equal(getState().settings.computerFoldersExpandLock, false);
    saveSettings({ computerFoldersExpandLock: true });
    const legacy = JSON.parse(storage.getItem(STORAGE_KEYS.settings));
    assert.equal(legacy.computerFoldersExpandLock, true);
    await initState();
    assert.equal(getState().settings.computerFoldersExpandLock, true);
  } finally {
    globalThis.localStorage = oldStorage;
    getState().settings = oldSettings;
  }
});

test('expanded descendants support range selection and return directly to the browsing folder', (t) => {
  const { host, play, mount, emit } = setup(t);
  showFolders(host);
  let panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Expand all subfolders'));
  event(rowTitled(panel, 'Alpha'), 'click', { metaKey: true });
  event(rowTitled(panel, 'Beta'), 'click', { shiftKey: true });
  assert.equal(play.mock.callCount(), 0);
  assert.equal(klass(host, 'computer-selection-label').textContent, '2 selected');
  event(labelled(panel, 'Open Part'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Part');
  emit('mode-change', 'library');
  mount();
  panel = klass(host, 'computer-music-panel');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Part');
  event(labelled(panel, 'Back to Creed'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.ok(rowTitled(panel, 'Alpha'));
});

function openLockedFolder(t, title = 'Creed', options) {
  const view = setup(t, options);
  showFolders(view.host);
  const panel = openFolder(view.host, title);
  event(labelled(view.host, 'Always expand subfolders'));
  return { ...view, panel };
}

function assertCollapsed(host, panel, count) {
  assert.equal(toggles(panel).length, count);
  assert.ok(toggles(panel).every((node) => node.getAttribute('aria-expanded') === 'false'));
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), true);
  assert.equal(labelled(host, 'Always expand subfolders').getAttribute('aria-pressed'), 'true');
}

for (const [label, scope] of [
  ['Rescan this folder', ['music', '']],
  ['Rescan Music', ['music']],
  ['Rescan all folders', null],
]) {
  test(`${label} preserves a main folder collapse with and without library changes`, (t) => {
    const folders = [...saved, { id: 'backup', path: 'E:\\Backup', available: true }];
    const items = libraryItems();
    items[0].has_cover = true;
    items.find(({ id }) => id === 'Inner one').folder = 'backup';
    const { host, panel, library } = openLockedFolder(t, 'Music', { folders, items });
    event(labelled(panel, 'Collapse all subfolders'));
    if (label !== 'Rescan this folder') event(text(host, 'Folders (2)'));
    const rescan = labelled(host, label) || text(host, label);
    assert.equal(isVisible(rescan), true);
    event(rescan);
    assert.deepEqual(library.rescanFolder.mock.calls.map(({ arguments: args }) => args), scope ? [scope] : []);
    assert.equal(library.rescan.mock.callCount(), scope ? 0 : 1);

    const songs = regions(panel, 'Folder songs');
    library.change({ status: { ...idle, scanning: true, phase: 'walking' } });
    assert.equal(rescan.disabled, true);
    assertCollapsed(host, panel, 4);
    library.change({ status: { ...idle, revision: 2 } });
    assert.equal(rescan.disabled, false);
    assert.equal(regions(panel, 'Folder songs'), songs);
    assertCollapsed(host, panel, 4);

    if (scope) {
      t.after(purgeComputerArtworkCaches);
      const artChange = { ids: new Set(['One']), subtrees: [['music']], dirs: [] };
      assert.equal(purgeComputerArtworkFor(artChange), true);
      library.change({ artGeneration: 1, artChange, revision: 2 });
    } else {
      library.change({ artGeneration: 1, revision: 2 });
    }
    assert.notEqual(regions(panel, 'Folder songs'), songs);
    assertCollapsed(host, panel, 4);

    event(rescan);
    library.change({ status: { ...idle, scanning: true, phase: 'reading' } });
    const changed = [...items.filter(({ id }) => id !== 'Inner two'), track('New', 'Bonus/New.flac')];
    library.change({ items: changed, revision: 3 });
    assert.equal(rowTitled(panel, 'Other'), undefined);
    assert.ok(rowTitled(panel, 'Bonus'));
    assertCollapsed(host, panel, 4);
    library.change({ status: { ...idle, revision: 3 } });
    assertCollapsed(host, panel, 4);
  });
}

test('locked rescans keep Collapse all through forced refreshes and new subfolders', (t) => {
  const { host, panel, library } = openLockedFolder(t);
  event(labelled(panel, 'Collapse all subfolders'));
  const songs = regions(panel, 'Folder songs');
  library.change({ artGeneration: 1 });
  assert.notEqual(regions(panel, 'Folder songs'), songs);
  assertCollapsed(host, panel, 2);

  const items = [...libraryItems(), track('Higher', 'Creed/Human Clay/Higher.flac')];
  library.change({ items, revision: 2 });
  assert.ok(rowTitled(panel, 'Human Clay'));
  assertCollapsed(host, panel, 3);
  library.change({ items: [...items, track('Three', 'Creed/My Own Prison/Three.flac')], revision: 3 });
  assertCollapsed(host, panel, 3);
});

test('a locked manual collapse survives a flat intermediate snapshot during a rescan', (t) => {
  const { host, panel, library } = openLockedFolder(t);
  event(labelled(panel, 'Collapse all subfolders'));
  event(labelled(panel, 'Rescan this folder'));
  const scanning = { ...idle, scanning: true, phase: 'reading' };
  library.change({ status: scanning });
  assertCollapsed(host, panel, 2);
  const items = library.getComputerLibrary().items.filter(({ rel }) => !/^Creed\/[^/]+\//.test(rel));
  library.change({ items, revision: 2 });
  assert.equal(toggles(panel).length, 0);
  library.change({ folders: [...saved] });
  assert.equal(toggles(panel).length, 0);
  library.change({ status: { ...idle, revision: 3 } });
  assert.equal(toggles(panel).length, 0);
  library.change({ items: [...items, track('Higher', 'Creed/Human Clay/Higher.flac')], revision: 3 });
  assertCollapsed(host, panel, 1);
});

test('locked rescan keeps individual subfolders collapsed and their siblings expanded', (t) => {
  const { host, panel, library } = openLockedFolder(t);
  const toggle = (title) => klass(rowTitled(panel, title), 'computer-folder-toggle');
  event(toggle('My Own Prison'));
  library.change({ items: [...libraryItems(), track('Three', 'Creed/My Own Prison/Three.flac')], revision: 2 });
  assert.equal(toggle('My Own Prison').getAttribute('aria-expanded'), 'false');
  assert.equal(rowTitled(panel, 'One'), undefined);
  assert.equal(toggle('Weathered').getAttribute('aria-expanded'), 'true');
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '3');
  assert.equal(isVisible(labelled(panel, 'Expand all subfolders')), true);
  assert.equal(labelled(host, 'Always expand subfolders').getAttribute('aria-pressed'), 'true');

  const items = library.getComputerLibrary().items;
  library.change({ items: items.filter(({ rel }) => !rel.startsWith('Creed/My Own Prison/')), revision: 3 });
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
  library.change({ items, revision: 4 });
  assert.equal(toggle('My Own Prison').getAttribute('aria-expanded'), 'false');
  assert.equal(toggle('Weathered').getAttribute('aria-expanded'), 'true');
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '3');
});

test('Expand all restores automatic expansion of new subfolders on a locked rescan', (t) => {
  const { panel, library } = openLockedFolder(t);
  event(labelled(panel, 'Collapse all subfolders'));
  event(labelled(panel, 'Expand all subfolders'));
  library.change({ items: [...libraryItems(), track('Higher', 'Creed/Human Clay/Higher.flac')], revision: 2 });
  assert.equal(rowTitled(panel, 'Higher').getAttribute('data-tree-depth'), '1');
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
});

test('locked rescan expands the first subfolder of a previously flat folder', (t) => {
  const { panel, library } = openLockedFolder(t, 'Singles');
  assert.equal(toggles(panel).length, 0);
  library.change({ items: [...libraryItems(), track('New', 'Singles/Bonus/New.flac')], revision: 2 });
  assert.equal(rowTitled(panel, 'New').getAttribute('data-tree-depth'), '1');
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
});

test('locked rescan keeps a followed folder collapsed until playback switches folders', (t) => {
  const { host, app, emit, library } = setup(t);
  const panel = klass(host, 'computer-music-panel');
  panel.parentElement.getBoundingClientRect = () => ({ width: 1024 });
  showFolders(host);
  app.currentItem = { id: 'computer:Loose 0' };
  emit('current-item', app.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Creed');
  assert.equal(text(panel, 'Close').hidden, true);
  event(labelled(host, 'Always expand subfolders'));
  event(labelled(panel, 'Collapse all subfolders'));
  const title = () => text(klass(panel, 'computer-inline-header'), 'Title');
  event(title());
  event(title());
  regions(panel, 'Folder songs').scrollTop = 36;
  panel.scrollTop = 20;
  const songs = regions(panel, 'Folder songs');
  library.change({ folders: [...saved] });
  assert.notEqual(regions(panel, 'Folder songs'), songs);
  assertCollapsed(host, panel, 2);
  library.change({ artGeneration: 1 });
  assertCollapsed(host, panel, 2);

  const items = [...libraryItems(), track('Higher', 'Creed/Human Clay/Higher.flac'), track('Live', 'Adele/Live.flac')];
  library.change({ items, revision: 2 });
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Creed');
  assertCollapsed(host, panel, 3);
  assert.equal(regions(panel, 'Folder songs').scrollTop, 36);
  assert.equal(panel.scrollTop, 20);
  assert.equal(title().parentElement.getAttribute('aria-sort'), 'descending');

  app.currentItem = { id: 'computer:Live' };
  emit('current-item', app.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Adele');
  assert.equal(rowTitled(panel, 'Hello').getAttribute('data-tree-depth'), '1');

  app.currentItem = { id: 'computer:Loose 0' };
  emit('current-item', app.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Creed');
  assert.equal(rowTitled(panel, 'Higher').getAttribute('data-tree-depth'), '1');

  event(labelled(panel, 'Collapse all subfolders'));
  event(labelled(panel, 'Open Weathered'));
  event(labelled(panel, 'Collapse all subfolders'));
  app.currentItem = { id: 'computer:Live' };
  emit('current-item', app.currentItem);
  library.change({ folders: [...saved] });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assertCollapsed(host, panel, 1);
  event(labelled(panel, 'Back to Creed'));
  assertCollapsed(host, panel, 3);
});

test('renaming a locked folder keeps its manual collapse during the forced refresh', (t) => {
  const { host, panel, library } = openLockedFolder(t);
  event(labelled(panel, 'Collapse all subfolders'));
  const key = JSON.stringify(['music', 'Creed']);
  const previous = getComputerFolderName(key);
  t.after(() => setComputerFolderName(key, previous));
  setComputerFolderName(key, 'Creed collection');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed collection');
  assertCollapsed(host, panel, 2);
  const items = [...library.getComputerLibrary().items, track('Higher', 'Creed/Human Clay/Higher.flac')];
  library.change({ items, revision: 2 });
  assertCollapsed(host, panel, 3);
});

test('locked rescans preserve a drilled folder and restore its collapsed parent if removed', (t) => {
  const { host, panel, library } = openLockedFolder(t);
  event(labelled(panel, 'Collapse all subfolders'));
  event(labelled(panel, 'Open Weathered'));
  event(labelled(panel, 'Collapse all subfolders'));
  const items = [...libraryItems(), track('Live', 'Creed/Weathered/Live.flac')];
  library.change({ items, revision: 2 });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Weathered');
  assertCollapsed(host, panel, 1);
  event(labelled(panel, 'Back to Creed'));
  assertCollapsed(host, panel, 2);
  library.change({ items: items.filter(({ rel }) => !rel.startsWith('Creed/') || /^Creed\/[^/]+$/.test(rel)), revision: 3 });
  assert.equal(toggles(panel).length, 0);
  library.change({ items, revision: 4 });
  assertCollapsed(host, panel, 2);

  event(labelled(panel, 'Open Weathered'));
  library.change({ items: items.filter(({ rel }) => !rel.startsWith('Creed/Weathered/')), revision: 5 });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assertCollapsed(host, panel, 1);
});

test('locked rescan expands new descendants and virtualizes 600 additional songs', (t) => {
  const { host, library } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(host, 'Always expand subfolders'));
  const extra = Array.from({ length: 600 }, (_, i) => track('New ' + i, 'Creed/New/Sub/' + i + '.flac'));
  library.change({ items: [...libraryItems(), ...extra], revision: 2 });
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
  const table = tag(regions(panel, 'Folder songs'), 'table');
  assert.ok(Number(table.getAttribute('aria-rowcount')) > 600);
  assert.ok(children(panel).filter((node) => node.tagName === 'TR').length < 100);
});

test('scrolling rebinds expanded child rows to neutral root rows and back', (t) => {
  const { host, library, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  const extra = Array.from({ length: 300 }, (_, i) => track('Bulk ' + i, 'Creed/My Own Prison/' + i + '.flac'));
  library.change({ items: [...libraryItems(), ...extra], revision: 2 });
  event(labelled(panel, 'Expand folder'));
  const songs = regions(panel, 'Folder songs');
  const original = new Set(tableRows(panel));
  assert.equal(hasClass(rowTitled(panel, 'My Own Prison'), 'is-expanded'), true);
  function scroll(top) {
    songs.scrollTop = top;
    event(songs, 'scroll');
    flushFrame();
  }
  scroll(303 * 36);
  const collapsed = rowTitled(panel, 'Weathered');
  const direct = rowTitled(panel, 'Loose 0');
  for (const node of [collapsed, direct]) {
    assert.ok(original.has(node), 'must exercise an actual recycled node');
    assert.equal(node.getAttribute('data-tree-depth'), null);
    assert.equal(node.style['--computer-tree-depth'], undefined);
    assert.equal(hasClass(node, 'is-tree-child'), false);
    assert.equal(hasClass(node, 'is-expanded'), false);
  }
  scroll(0);
  assert.equal(hasClass(rowTitled(panel, 'My Own Prison'), 'is-expanded'), true);
  assert.equal(rowTitled(panel, 'Bulk 0').getAttribute('data-tree-depth'), '1');
});

test('the toolbar reflects settings changes and its detached button cannot change the preference', (t) => {
  const { host, app, emit } = setup(t);
  showFolders(host);
  const lock = labelled(host, 'Always expand subfolders');
  app.settings.computerFoldersExpandLock = true;
  emit('settings-change', app.settings);
  assert.equal(lock.getAttribute('aria-pressed'), 'true');
  emit('mode-change', 'library');
  event(lock);
  assert.equal(app.settings.computerFoldersExpandLock, true);
});

test('locked playlist edits still save after the Computer toolbar is released', (t) => {
  const { app, emit } = setup(t);
  const list = createComputerSessionPlaylist({ name: 'Before close' });
  t.after(() => deleteComputerSessionPlaylist(list.id));
  setComputerSessionPlaylistLocked(list.id, true);
  emit('mode-change', 'library');
  renameComputerSessionPlaylist(list.id, 'After close');
  assert.equal(app.settings.computerSessionPlaylists.find((item) => item.id === list.id).name, 'After close');
});

test('sorting the folder tree keeps directories first and orders expanded and loose queues separately', (t) => {
  const { host, play } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Expand folder'));
  const header = klass(panel, 'computer-inline-header');
  const title = text(header, 'Title');
  event(title);
  event(title);
  assert.equal(title.parentElement.getAttribute('aria-sort'), 'descending');
  const rows = tableRows(panel);
  assert.ok(header.parentElement.children.indexOf(header) < header.parentElement.children.indexOf(rows[1]));
  for (const [index, name] of ['My Own Prison', 'Two', 'One', 'Weathered', 'Loose 39', 'Loose 38'].entries()) {
    assert.ok(text(rows[index], name), name);
  }
  event(rows[1]);
  assert.deepEqual(play.mock.calls.at(-1).arguments[0].map(entry => entry.id), ['Two', 'One']);
  event(rows[5]);
  assert.equal(play.mock.calls.at(-1).arguments[0][0].id, 'Loose 39');
  assert.equal(play.mock.calls.at(-1).arguments[1], 1);
  event(text(panel, 'Play folder'));
  const queue = play.mock.calls.at(-1).arguments[0];
  assert.deepEqual(queue.slice(0, 5).map(entry => entry.id), ['Two', 'One', 'Beta', 'Alpha', 'Loose 39']);
  event(labelled(panel, 'Collapse folder'));
  assert.equal(title.parentElement.getAttribute('aria-sort'), 'descending');
  event(labelled(panel, 'Expand folder'));
  assert.equal(title.parentElement.getAttribute('aria-sort'), 'descending');
  event(tableRows(panel)[2]);
  const [files, index] = play.mock.calls.at(-1).arguments;
  assert.deepEqual(files.map(entry => entry.id), ['Two', 'One']);
  assert.equal(index, 1);
});

test('shuffle follows only the active subfolder, including after row reuse', async t => {
  const { setComputerQueue, clearComputerQueue, setComputerShuffle } = await import('../src/lib/computer-play.js');
  t.after(() => { clearComputerQueue(); setComputerShuffle(false); });
  const { host, library, flushFrame } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  const badge = node => klass(node, 'computer-shuffle-indicator');
  const shuffle = text(klass(panel, 'computer-album-actions'), 'Shuffle');
  const activate = key => setComputerQueue({
    entries: libraryItems(), index: 0, shuffled: true, scope: { kind: 'folder', key: 'folder:' + key },
  });
  const [first, second] = toggles(panel);
  const firstKey = first.dataset.folderKey;
  activate(firstKey);
  assert.equal(shuffle.getAttribute('aria-pressed'), 'false');
  assert.equal(badge(first).getAttribute('aria-label'), 'Shuffling My Own Prison');
  activate(second.dataset.folderKey);
  assert.equal(badge(first), undefined);
  assert.equal(badge(second).title, 'Shuffling Weathered');
  activate(firstKey);
  const extra = Array.from({ length: 300 }, (_, i) => track('Extra ' + i, 'Creed/My Own Prison/' + i + '.flac'));
  library.change({ items: [...libraryItems(), ...extra], revision: 2 });
  event(labelled(panel, 'Expand folder'));
  const songs = regions(panel, 'Folder songs');
  for (const top of [303 * 36, 0]) {
    songs.scrollTop = top;
    event(songs, 'scroll');
    flushFrame();
    assert.equal(badge(panel)?.title, top ? undefined : 'Shuffling My Own Prison');
  }
  clearComputerQueue();
  assert.equal(badge(panel), undefined);
});

function setupFolderSort(t) {
  const old = globalThis.localStorage;
  globalThis.localStorage = memoryStorage();
  resetFolderOrderCache();
  t.after(() => { globalThis.localStorage = old; resetFolderOrderCache(); });
  const view = setup(t);
  showFolders(view.host);
  return view;
}

function folderDrag() {
  const data = new Map();
  return {
    get types() { return [...data.keys()]; },
    setData(type, value) { data.set(type, value); },
    getData(type) { return data.get(type) || ''; },
    clearData() { data.clear(); },
    dropEffect: 'none',
  };
}

test('folder sort, inline years, keyboard and sibling drops drive the displayed and played order', t => {
  const { host, play } = setupFolderSort(t);
  const panel = openFolder(host, 'Creed');
  const names = () => toggles(panel).map(toggle => klass(rowOf(toggle), 'computer-cell-wrap').textContent);
  const first = 'My Own Prison';
  const last = 'Weathered';
  const row = title => rowTitled(panel, title);
  const year = title => klass(row(title), 'computer-folder-year');
  const edit = (title, value, key = 'Enter') => {
    event(year(title));
    const input = klass(row(title), 'computer-folder-year-input');
    assert.equal(input.hidden, false);
    assert.equal(input.inputMode, 'numeric');
    assert.equal(input.maxLength, 4);
    input.value = value;
    event(input, 'keydown', { key });
    return input;
  };
  assert.deepEqual(names(), [first, last]);
  event(text(panel, 'Year'));
  assert.equal(edit(last, '3000').hidden, false);
  event(klass(row(last), 'computer-folder-year-input'), 'keydown', { key: 'Escape' });
  edit(last, '2001');
  assert.deepEqual(names(), [last, first]);
  edit(first, '1997');
  assert.deepEqual(names(), [first, last]);
  event(text(panel, 'Year \u2191'));
  assert.deepEqual(names(), [last, first]);
  edit(last, '1990', 'Escape');
  assert.equal(year(last).textContent, '2001');
  event(edit(last, '2010', '1'), 'blur');
  assert.equal(year(last).textContent, '2001');
  edit(last, '');
  assert.equal(year(last).textContent, '+ Year');
  assert.deepEqual(names(), [first, last]);
  event(text(panel, 'Custom'));
  assert.equal(row(first).getAttribute('aria-keyshortcuts'), 'Alt+ArrowUp Alt+ArrowDown');
  event(row(first), 'keydown', { altKey: true, key: 'ArrowDown' });
  assert.equal(text(panel, 'Custom').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(names(), [last, first]);
  event(text(panel, 'Play folder'));
  assert.deepEqual(play.mock.calls.at(-1).arguments[0].slice(0, 4).map(entry => entry.id), ['Alpha', 'Beta', 'One', 'Two']);
  event(text(panel, 'Shuffle'));
  assert.deepEqual(play.mock.calls.at(-1).arguments[0].slice(0, 4).map(entry => entry.id), ['Alpha', 'Beta', 'One', 'Two']);
  assert.equal(play.mock.calls.at(-1).arguments[2].shuffle, true);
  event(row(first), 'keydown', { altKey: true, key: 'ArrowUp' });
  assert.deepEqual(names(), [first, last]);
  event(klass(row(last), 'computer-folder-toggle'));
  const dataTransfer = folderDrag();
  event(row(first), 'dragstart', { dataTransfer });
  assert.ok(dataTransfer.types.includes('application/x-worldmedia-computer'), 'retain the playlist payload');
  const track = { types: ['application/x-worldmedia-computer'] };
  assert.equal(event(row(last), 'dragover', { dataTransfer: track }).defaultPrevented, false);
  const preset = { types: ['application/x-worldmedia-eq-preset'] };
  assert.equal(event(row(last), 'dragover', { dataTransfer: preset }).defaultPrevented, false);
  assert.equal(event(row('Disc'), 'dragover', { dataTransfer }).defaultPrevented, false);
  const target = row(last);
  target.getBoundingClientRect = () => ({ top: 40, height: 36 });
  assert.equal(event(target, 'dragover', { dataTransfer, clientY: 42 }).defaultPrevented, true);
  assert.equal(target.dataset.folderDrop, 'before');
  const data = { dataTransfer, clientY: 70 };
  assert.equal(event(target, 'dragover', data).defaultPrevented, true);
  assert.equal(dataTransfer.dropEffect, 'move');
  assert.equal(target.dataset.folderDrop, 'after');
  const drop = Object.assign(new Event('drop', { cancelable: true }), data);
  drop.preventDefault(); // playlist-drop.js handles internal drops in capture.
  target.dispatchEvent(drop);
  assert.equal(target.dataset.folderDrop, undefined);
  assert.equal(hasClass(text(panel, 'Custom'), 'is-reorder-hint'), false);
  assert.equal(text(panel, 'Custom').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(names(), [last, 'Disc', first]);
  assert.equal(event(row(first), 'dragover', { dataTransfer }).defaultPrevented, false);
  assert.equal(year(first).textContent, '1997');
});

for (const mode of ['A\u2013Z', 'Year']) {
  test(mode + ' rejects sibling moves and preserves the saved Custom order and playlist payload', t => {
    const { host, library, play } = setupFolderSort(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const playlist = createComputerSessionPlaylist({ name: 'Folder drag destination' });
    t.after(() => deleteComputerSessionPlaylist(playlist.id));
    const pill = labelled(host, 'Folder drag destination, 0 tracks');
    const items = libraryItems();
    items[0].year = 1997;
    items[2].year = 2001;
    items.push(track('Higher', 'Creed/Human Clay/Higher.flac'));
    library.change({ items, revision: 2 });
    const panel = openFolder(host, 'Creed');
    const group = labelled(panel, 'Sort subfolders');
    const custom = text(group, 'Custom');
    const status = klass(group, 'sr-only');
    const hinted = () => hasClass(custom, 'is-reorder-hint');
    const names = () => toggles(panel).map(toggle => klass(rowOf(toggle), 'computer-cell-wrap').textContent);
    const savedOrder = () => globalThis.localStorage.getItem(COMPUTER_FOLDER_ORDER_KEY);
    const checkPlayback = expected => {
      for (const action of ['Play folder', 'Shuffle']) {
        event(text(panel, action));
        const [queue] = play.mock.calls.at(-1).arguments;
        assert.deepEqual(queue.slice(0, 5).map(entry => entry.id), expected);
      }
    };
    event(custom);
    event(rowTitled(panel, 'Weathered'), 'keydown', { key: 'ArrowUp', altKey: true });
    const manual = ['Human Clay', 'Weathered', 'My Own Prison'];
    assert.deepEqual(names(), manual);
    const savedCustom = savedOrder();
    assert.ok(savedCustom);
    const sort = text(group, mode);
    event(sort);
    const sorted = mode === 'Year' ? ['My Own Prison', 'Weathered', 'Human Clay']
      : ['Human Clay', 'My Own Prison', 'Weathered'];
    assert.deepEqual(names(), sorted);
    const savedSorted = savedOrder();
    const source = rowTitled(panel, sorted[0]);
    const target = rowTitled(panel, sorted[1]);
    target.getBoundingClientRect = () => ({ top: 40, height: 36 });
    assert.equal(source.getAttribute('aria-keyshortcuts'), null);
    assert.equal(status.getAttribute('role'), 'status');
    assert.equal(status.getAttribute('aria-live'), 'polite');
    assert.equal(status.getAttribute('aria-atomic'), 'true');
    assert.equal(status.textContent, '');

    function hoverSibling() {
      const dataTransfer = folderDrag();
      event(source, 'dragstart', { dataTransfer });
      const payload = JSON.parse(dataTransfer.getData(COMPUTER_DRAG_TYPE));
      assert.equal(payload.name, sorted[0]);
      assert.deepEqual(payload.items.map(item => item.ref), mode === 'Year' ? ['One', 'Two'] : ['Higher']);
      assert.equal(event(target, 'dragover', { dataTransfer }).defaultPrevented, true);
      assert.equal(target.dataset.folderDrop, undefined);
      assert.equal(hinted(), false);
      return dataTransfer;
    }

    const canceled = hoverSibling();
    canceled.dropEffect = 'none';
    event(target, 'dragleave', { relatedTarget: null });
    event(source, 'dragend', { dataTransfer: canceled });
    assert.equal(hinted(), false);

    const self = hoverSibling();
    event(target, 'dragleave', { relatedTarget: null });
    assert.equal(event(source, 'dragover', { dataTransfer: self }).defaultPrevented, false);
    assert.equal(event(source, 'drop', { dataTransfer: self }).defaultPrevented, false);
    event(source, 'dragend', { dataTransfer: self });
    assert.equal(hinted(), false);

    const copied = hoverSibling();
    const json = copied.getData(COMPUTER_DRAG_TYPE);
    event(target, 'dragleave', { relatedTarget: null });
    clearComputerDragPayload(); // Require the pill to read the actual DataTransfer payload.
    assert.equal(event(pill, 'dragover', { dataTransfer: copied }).defaultPrevented, true);
    assert.equal(copied.dropEffect, 'copy');
    assert.equal(event(pill, 'drop', { dataTransfer: copied }).defaultPrevented, true);
    assert.deepEqual(computerSessionPlaylist(playlist.id).items.map(item => item.ref),
      JSON.parse(json).items.map(item => item.ref));
    assert.equal(copied.getData(COMPUTER_DRAG_TYPE), json);
    event(source, 'dragend', { dataTransfer: copied });
    assert.equal(hinted(), false);
    assert.equal(status.textContent, '');

    const direct = hoverSibling();
    event(target, 'dragleave', { relatedTarget: null });
    assert.equal(event(target, 'drop', { dataTransfer: direct }).defaultPrevented, true);
    assert.equal(hinted(), true);
    t.mock.timers.tick(50);
    assert.equal(status.textContent, 'Switch to Custom to reorder folders.');
    direct.dropEffect = 'none';
    event(source, 'dragend', { dataTransfer: direct });
    assert.equal(status.textContent, 'Switch to Custom to reorder folders.', 'dragend must not restart the announcement');
    t.mock.timers.tick(1150);
    assert.equal(hinted(), false, 'drop and dragend must only notify once');
    assert.equal(status.textContent, '');

    for (const [node, key] of [[source, 'ArrowDown'], [target, 'ArrowUp']]) {
      const pressed = event(node, 'keydown', { key, altKey: true });
      assert.equal(pressed.defaultPrevented, true);
      assert.equal(pressed.cancelBubble, true);
      assert.equal(hinted(), true);
    }
    assert.equal(sort.getAttribute('aria-pressed'), 'true');
    assert.equal(savedOrder(), savedSorted);
    assert.deepEqual(names(), sorted);
    checkPlayback(mode === 'Year' ? ['One', 'Two', 'Alpha', 'Beta', 'Higher']
      : ['Higher', 'One', 'Two', 'Alpha', 'Beta']);
    event(custom);
    assert.equal(hinted(), false);
    assert.equal(status.textContent, '');
    assert.equal(savedOrder(), savedCustom);
    assert.deepEqual(names(), manual);
    checkPlayback(['Higher', 'Alpha', 'Beta', 'One', 'Two']);
  });
}

test('a stale Custom row cannot overwrite a newer sort preference', t => {
  const { host } = setupFolderSort(t);
  const panel = openFolder(host, 'Creed');
  const custom = text(panel, 'Custom');
  event(custom);
  const source = rowTitled(panel, 'My Own Prison');
  const target = rowTitled(panel, 'Weathered');
  assert.ok(source.hasAttribute('aria-keyshortcuts'));
  const parent = JSON.stringify(['music', 'Creed']);
  const order = toggles(panel).map(toggle => toggle.dataset.folderKey);
  target.getBoundingClientRect = () => ({ top: 40, height: 36 });
  for (const sort of ['alpha', 'year']) {
    assert.ok(setFolderOrder(parent, { sort: 'custom', order }));
    const dataTransfer = folderDrag();
    event(source, 'dragstart', { dataTransfer });
    event(target, 'dragover', { dataTransfer, clientY: 70 });
    assert.equal(target.dataset.folderDrop, 'after');
    const before = JSON.stringify({ v: 1, folders: { [parent]: { sort, order } } });
    globalThis.localStorage.setItem(COMPUTER_FOLDER_ORDER_KEY, before);
    event(target, 'drop', { dataTransfer, clientY: 70 });
    event(source, 'dragend', { dataTransfer });
    assert.equal(target.dataset.folderDrop, undefined);
    assert.equal(hasClass(custom, 'is-reorder-hint'), true);
    assert.equal(globalThis.localStorage.getItem(COMPUTER_FOLDER_ORDER_KEY), before);
    assert.ok(setFolderOrder(parent, { sort: 'custom', order }));
    globalThis.localStorage.setItem(COMPUTER_FOLDER_ORDER_KEY, before);
    event(source, 'keydown', { key: 'ArrowDown', altKey: true });
    assert.equal(globalThis.localStorage.getItem(COMPUTER_FOLDER_ORDER_KEY), before);
  }
});

test('nested sibling moves use their own parent sort and announce where to enable Custom', t => {
  const { host, library } = setupFolderSort(t);
  library.change({ items: [...libraryItems(), track('Extra', 'Creed/Weathered/Encore/Extra.flac')], revision: 2 });
  const parent = JSON.stringify(['music', 'Creed', 'Weathered']);
  const disc = JSON.stringify(['music', 'Creed', 'Weathered', 'Disc']);
  const encore = JSON.stringify(['music', 'Creed', 'Weathered', 'Encore']);
  assert.ok(setFolderOrder(parent, { sort: 'year', order: [disc, encore] }));
  const panel = openFolder(host, 'Creed');
  const custom = text(panel, 'Custom');
  const status = klass(labelled(panel, 'Sort subfolders'), 'sr-only');
  const row = title => rowTitled(panel, title);
  const expand = () => event(klass(row('Weathered'), 'computer-folder-toggle'));
  const dataTransfer = folderDrag();
  const saved = () => globalThis.localStorage.getItem(COMPUTER_FOLDER_ORDER_KEY);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  event(custom);
  expand();
  assert.equal(row('Disc').getAttribute('data-tree-depth'), '1');
  assert.equal(row('Encore').getAttribute('data-tree-depth'), '1');
  row('Encore').getBoundingClientRect = () => ({ top: 40, height: 36 });
  const before = saved();
  event(row('Disc'), 'dragstart', { dataTransfer });
  assert.equal(event(row('Weathered'), 'dragover', { dataTransfer }).defaultPrevented, false);
  assert.equal(event(row('Weathered'), 'drop', { dataTransfer }).defaultPrevented, false);
  assert.equal(event(row('Encore'), 'dragover', { dataTransfer }).defaultPrevented, true);
  event(row('Encore'), 'drop', { dataTransfer });
  event(row('Disc'), 'dragend', { dataTransfer });
  assert.equal(saved(), before);
  assert.equal(hasClass(custom, 'is-reorder-hint'), false);
  t.mock.timers.tick(50);
  assert.equal(status.textContent, 'Open Weathered and switch to Custom to reorder its subfolders.');

  assert.ok(setFolderOrder(parent, { sort: 'custom' }));
  event(text(panel, 'A\u2013Z'));
  event(row('Disc'), 'keydown', { altKey: true, key: 'ArrowDown' });
  const folderPrefs = JSON.parse(saved()).folders;
  assert.deepEqual(folderPrefs[parent].order, [encore, disc]);
  assert.equal(folderPrefs[JSON.stringify(['music', 'Creed'])], undefined);
});

test('repeated reorder hints restart the fallback timer and closing the folder clears the hint', t => {
  const { host, emit } = setupFolderSort(t);
  const panel = openFolder(host, 'Creed');
  const group = labelled(panel, 'Sort subfolders');
  const custom = text(group, 'Custom');
  const status = klass(group, 'sr-only');
  const attempt = () => event(rowTitled(panel, 'My Own Prison'), 'keydown', { key: 'ArrowDown', altKey: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let reflows = 0;
  Object.defineProperty(custom, 'offsetWidth', { get() {
    assert.equal(hasClass(custom, 'is-reorder-hint'), false);
    return ++reflows;
  } });
  attempt();
  t.mock.timers.tick(800);
  assert.equal(status.textContent, 'Switch to Custom to reorder folders.');
  attempt();
  assert.equal(reflows, 2);
  assert.equal(status.textContent, '');
  t.mock.timers.tick(500);
  assert.equal(status.textContent, 'Switch to Custom to reorder folders.');
  assert.equal(hasClass(custom, 'is-reorder-hint'), true);
  t.mock.timers.tick(1000);
  assert.equal(hasClass(custom, 'is-reorder-hint'), false);
  assert.equal(status.textContent, '');
  attempt();
  event(custom);
  t.mock.timers.tick(1200);
  assert.equal(hasClass(custom, 'is-reorder-hint'), false);
  assert.equal(status.textContent, '');
  event(text(group, 'A\u2013Z'));
  attempt();
  emit('mode-change', 'library');
  t.mock.timers.tick(1200);
  assert.equal(hasClass(custom, 'is-reorder-hint'), false);
  assert.equal(status.textContent, '');
});

test('Custom reorder hint pulses twice with static reduced-motion and forced-colors alternatives', () => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-folder-sort \.btn\.is-reorder-hint \{[^}]*animation: computer-folder-sort-blink [^;]* 2;/);
  assert.match(css, /@keyframes computer-folder-sort-blink \{[^}]*var\(--accent\)[^}]*var\(--accent-contrast\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.computer-folder-sort \.btn\.is-reorder-hint \{[^}]*animation: none;[^}]*background: var\(--accent\)/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.computer-folder-sort \.btn\.is-reorder-hint \{[^}]*animation: none;[^}]*outline: 2px solid Highlight/);
});

test('folder song counts reserve a fixed column so Year badges align vertically across rows', () => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-directory-name \.computer-quiet \{[^}]*flex: 0 0 84px;[^}]*white-space: nowrap;[^}]*overflow: hidden;[^}]*text-overflow: ellipsis;/);
});
