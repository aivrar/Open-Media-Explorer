import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getState, initState, normalizeSettings, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { renderComputer } from '../src/modes/computer.js';
import { FakeElement } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };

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

function setup(t) {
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
  let state = { revision: 1, loaded: true, folders: saved, items: libraryItems(), error: '', status: idle };
  const subscribers = new Set();
  const library = {
    getComputerLibrary: () => state,
    subscribeComputerLibrary(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
    change(next) { state = { ...state, ...next }; for (const fn of subscribers) fn(state); },
    openComputerLibrary() {},
    closeComputerLibrary() {},
    foldersChanged() {},
    rescan() {},
    rescanFolder() {},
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
  assert.equal(isVisible(labelled(panel, 'Lock subfolders expanded')), true);
  assert.equal(text(panel, 'One'), undefined);
  assert.equal(text(panel, 'Alpha'), undefined);
  const actions = klass(panel, 'computer-album-actions');
  assert.equal(text(actions, 'Play folder').textContent, 'Play folder');
  assert.equal(text(actions, 'Shuffle').textContent, 'Shuffle');
  const header = klass(panel, 'computer-music-panel-header');
  assert.deepEqual(header.children.filter((node) => !node.hidden).map((node) => node.getAttribute('aria-label') || node.textContent), [
    'Expand all subfolders', 'Lock subfolders expanded', 'Rescan this folder', 'Close',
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
  assert.equal(text(panel, 'Alpha'), undefined, 'a collapsed nested folder stays folded');
  const weathered = toggles(panel).find((node) => node.getAttribute('aria-expanded') === 'false');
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

test('the expand lock is saved and opens the next folder with its subfolders expanded', (t) => {
  const { host, app, emit, mount } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  const lock = labelled(panel, 'Lock subfolders expanded');
  assert.equal(lock.getAttribute('aria-pressed'), 'false');
  event(lock);
  assert.equal(lock.getAttribute('aria-pressed'), 'true');
  assert.equal(lock.getAttribute('aria-label'), 'Always keep subfolders expanded');
  assert.equal(lock.title, 'Always keep subfolders expanded');
  assert.equal(app.settings.computerFoldersExpandLock, true);
  assert.equal(rowTitled(panel, 'Alpha').getAttribute('data-tree-depth'), '3');

  event(labelled(panel, 'Collapse all subfolders'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(text(panel, 'Alpha'), undefined);
  assert.equal(lock.getAttribute('aria-pressed'), 'true');

  emit('mode-change', 'now-playing');
  mount();
  const restored = klass(host, 'computer-music-panel');
  assert.equal(restored.getAttribute('aria-label'), 'Songs in Creed');
  assert.equal(labelled(restored, 'Always keep subfolders expanded').getAttribute('aria-pressed'), 'true');
  assert.equal(rowTitled(restored, 'Alpha').getAttribute('data-tree-depth'), '3');
  assert.equal(app.settings.computerFoldersExpandLock, true);

  event(labelled(restored, 'Always keep subfolders expanded'));
  assert.equal(app.settings.computerFoldersExpandLock, false);
  assert.equal(labelled(restored, 'Lock subfolders expanded').getAttribute('aria-pressed'), 'false');
  assert.equal(rowTitled(restored, 'Alpha').getAttribute('data-tree-depth'), '3');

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
  assert.equal(isVisible(labelled(panel, 'Lock subfolders expanded')), false);
  assert.equal(toggles(panel).length, 0);
  assert.equal(tag(panel, 'table').getAttribute('aria-rowcount'), '3');
  event(rowTitled(panel, 'Only'));
  assert.deepEqual(play.mock.calls[0].arguments[0].map((entry) => entry.id), ['Also', 'Only']);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Singles');

  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'folders');
  event(cardTitled(host, 'Films'));
  assert.ok(text(host, 'Nested'));
  assert.ok(text(host, 'Top clip'));
  assert.equal(isVisible(labelled(host, 'Expand all subfolders')), false);
  assert.equal(isVisible(labelled(host, 'Lock subfolders expanded')), false);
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
  assert.match(css, /tr\[data-tree-depth\] > td\[data-column="title"\] \{/);
  assert.match(css, /\.computer-music-panel-header \.btn\.computer-tree-btn\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.computer-tree-lock\[aria-pressed="true"\]/);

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

test('locked rescan expands new descendants and virtualizes 600 additional songs', (t) => {
  const { host, library } = setup(t);
  showFolders(host);
  const panel = openFolder(host, 'Creed');
  event(labelled(panel, 'Lock subfolders expanded'));
  const extra = Array.from({ length: 600 }, (_, i) => track('New ' + i, 'Creed/New/Sub/' + i + '.flac'));
  library.change({ items: [...libraryItems(), ...extra], revision: 2 });
  assert.equal(isVisible(labelled(panel, 'Collapse all subfolders')), true);
  const table = tag(regions(panel, 'Folder songs'), 'table');
  assert.ok(Number(table.getAttribute('aria-rowcount')) > 600);
  assert.ok(children(panel).filter((node) => node.tagName === 'TR').length < 100);
});
