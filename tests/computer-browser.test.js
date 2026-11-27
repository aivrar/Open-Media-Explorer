import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getEventListeners } from 'node:events';
import { createComputerLibrary } from '../src/lib/computer-library.js';
import { renderComputer } from '../src/modes/computer.js';
import { computerWindow } from '../src/modes/computer-window.js';
import { FakeElement } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };
const settle = () => new Promise(setImmediate);

class Node extends FakeElement {
  dataset = {};
  scrollTop = 0;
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
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null;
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
  const evt = new Event(name, { cancelable: true });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(evt, key, { value });
  node.dispatchEvent(evt);
  return evt;
}
const children = (node) => node.children.flatMap((child) => [child, ...children(child)]);
const text = (node, value) => children(node).find((child) => child.textContent === value);
const klass = (node, name) => children(node).find((child) => child.className?.split(' ').includes(name));
const labelled = (node, label) => children(node).find((child) => child.getAttribute('aria-label') === label);
const tag = (node, name) => children(node).find((child) => child.tagName === name.toUpperCase());
const isVisible = (node) => Boolean(node && !node.hidden && (!node.parentElement || isVisible(node.parentElement)));
const tableRows = (host) => tag(host, 'tbody').children.filter((row) => row.getAttribute('aria-hidden') !== 'true');

function fakeLibrary(t, initial) {
  let state = {
    revision: 1, loaded: true, folders: saved, items: [], error: '', status: idle, ...initial,
  };
  const listeners = new Set();
  function change(next) {
    state = { ...state, ...next };
    for (const fn of listeners) fn(state);
  }
  return {
    change, listeners,
    getComputerLibrary: () => state,
    subscribeComputerLibrary(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    openComputerLibrary: t.mock.fn(),
    closeComputerLibrary: t.mock.fn(),
    foldersChanged: t.mock.fn((folders) => change({ folders })),
    rescan: t.mock.fn(),
    cancel: t.mock.fn(),
    retry: t.mock.fn(),
  };
}

function setup(t, initial, options = {}) {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  doc.body.focus();
  const win = new EventTarget();
  const frames = new Map();
  const observers = new Set();
  let frameId = 0;
  win.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
  win.cancelAnimationFrame = (key) => frames.delete(key);
  win.ResizeObserver = class {
    constructor(callback) { this.resize = callback; }
    observe(node) { this.node = node; observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const listeners = new Map();
  function onState(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  }
  const emit = (name, value) => { for (const fn of listeners.get(name) || []) fn(value); };
  const app = { currentItem: null, settings: {} };
  const library = options.library || fakeLibrary(t, initial);
  const play = options.play || t.mock.fn(async () => {});
  const deps = { doc, win, library, appState: () => app, onState, play, ...options };
  const mount = () => renderComputer(host, deps);
  mount();
  t.after(() => emit('mode-change', 'library'));

  return {
    doc, win, host, library, play, listeners, emit, app, frames, observers, mount,
    flushFrame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const fn of pending) fn();
    },
  };
}

const audio = (id, fields = {}) => ({
  id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
  rel: `Record/${id}.flac`, duration: 180, ext: 'flac', probed: true,
  ...fields,
});

function select(host, label, value) {
  const field = labelled(host, label);
  field.value = value;
  event(field, 'change');
}

test('window geometry handles partial rows, column changes, empty views and the bottom of 50,000 entries', () => {
  assert.deepEqual(computerWindow(50_000, 36, 360, 0), { start: 0, end: 11, total: 1_800_000 });
  assert.deepEqual(computerWindow(50_000, 36, 360, 365), { start: 9, end: 22, total: 1_800_000 });
  assert.deepEqual(computerWindow(50_000, 36, 360, 5_000_000), { start: 49_989, end: 50_000, total: 1_800_000 });
  assert.deepEqual(computerWindow(13, 242, 200, 0, 3), { start: 0, end: 6, total: 1210 });
  assert.deepEqual(computerWindow(10, 36, 0, 5), { start: 0, end: 0, total: 360 });
  assert.deepEqual(computerWindow(0, 36, 400, 5), { start: 0, end: 0, total: 0 });
});

test('empty state, folder toggle, scan phases, Retry and FFmpeg hint', async (t) => {
  const { host, library } = setup(t, { folders: [] }, {
    pickComputerFolder: async () => ({ available: true, path: saved[0].path }),
    addComputerFolder: async () => ({ folders: saved }),
  });
  assert.ok(isVisible(text(host, 'Add folder...')));
  assert.ok(isVisible(text(host, 'No folders added yet.')));
  assert.equal(isVisible(klass(host, 'computer-kinds')), false);
  assert.equal(isVisible(klass(host, 'computer-toolbar')), false);
  event(text(host, 'Add folder...'));
  await settle();
  assert.equal(library.foldersChanged.mock.callCount(), 1);
  assert.ok(isVisible(text(host, 'No music or videos were found in your folders.')));
  const folders = klass(host, 'computer-folders');
  assert.equal(folders.hidden, false);
  const toggle = klass(host, 'computer-toolbar').children.find((node) => node.textContent === 'Folders (1)');
  event(toggle);
  assert.equal(folders.hidden, true);
  event(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(folders.hidden, false);
  event(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(folders.hidden, true);

  const items = [audio('Song', { probed: false }), audio('Book', { ext: 'm4b' }), { id: 'video', kind: 'video' }];
  library.change({ items, status: { ...idle, ffprobe: false, scanning: true, phase: 'walking', files_found: 1240 } });
  assert.ok(isVisible(text(host, 'Music 1')));
  assert.ok(isVisible(text(host, 'Videos 1')));
  assert.equal(text(host, 'Music 1').getAttribute('aria-pressed'), 'true');
  assert.ok(isVisible(text(host, `Looking for files... ${(1240).toLocaleString()} found`)));
  const hint = text(host, 'Install FFmpeg in Settings to read tags, covers and lengths.');
  assert.ok(isVisible(hint));
  assert.equal(isVisible(tag(host, 'progress')), false);

  library.change({ status: { ...idle, scanning: true, phase: 'reading', files_read: 1240, files_to_read: 5300 } });
  assert.equal(isVisible(hint), false);
  assert.ok(isVisible(text(host, `Reading tags ${(1240).toLocaleString()} of ${(5300).toLocaleString()}`)));
  const progress = tag(host, 'progress');
  assert.equal(progress.max, 5300);
  assert.equal(progress.value, 1240);
  event(klass(host, 'computer-scan').children.find((node) => node.textContent === 'Cancel'));
  assert.equal(library.cancel.mock.callCount(), 1);

  library.change({ status: { ...idle, scanning: true, phase: 'cancelling' } });
  assert.ok(isVisible(text(host, 'Stopping...')));
  assert.equal(isVisible(progress), false);
  library.change({ status: null, error: 'Scan status is not available.' });
  assert.equal(isVisible(progress), false);
  assert.equal(isVisible(klass(host, 'computer-scan-progress')), false);
  assert.ok(isVisible(text(host, 'Scan status is not available.')));
  assert.ok(isVisible(text(host, 'Retry')));
  library.change({ status: { ...idle, last_error: 'One folder was offline.' }, error: 'Connection lost.' });
  assert.ok(isVisible(text(host, 'One folder was offline.')));
  assert.ok(isVisible(text(host, 'Connection lost.')));
  event(text(host, 'Retry'));
  assert.equal(library.retry.mock.callCount(), 1);
  const rescan = text(host, 'Rescan');
  assert.equal(rescan.title, 'Look for new, changed and removed files');
  event(rescan);
  assert.equal(library.rescan.mock.callCount(), 1);
});

test('albums use a window, cancel scrolled-off covers, and open tracks with disc headings and playing state', async (t) => {
  const items = Array.from({ length: 110 }, (_, index) => audio(`song-${index}`, {
    rel: `Artist/${index}/file.flac`, album: `Album ${index}`, has_cover: true,
  }));
  Object.assign(items[48], {
    rel: 'Artist/48/CD1/file.flac', track: 1, album_artist: 'Artist', year: 2019, genre: 'Rock',
    acodec: 'flac', lossless: true, bits: 24, sample_rate: 96000,
  });
  items.push(audio('Track two', {
    rel: 'Artist/48/CD2/file.mp3', album: 'Album 48', album_artist: 'Artist', artist: 'Guest',
    track: 1, acodec: 'mp3', bitrate: 320000, error: 'Cannot read tags',
  }));
  const artwork = [];
  const loadImage = (_image, source, { signal }) => {
    artwork.push({ source, signal });
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  };
  const ui = setup(t, { items }, { loadImage });
  const { host, doc } = ui;
  const viewport = klass(host, 'computer-album-scroll');
  const grid = klass(host, 'computer-album-grid');
  assert.equal(grid.children.length, 18);
  await settle();
  assert.equal(artwork.length, 18);
  viewport.scrollTop = 8 * 242;
  event(viewport, 'scroll');
  event(viewport, 'scroll');
  assert.equal(ui.frames.size, 1);
  ui.flushFrame();
  assert.equal(artwork[0].signal.aborted, true);
  assert.ok(grid.children.length <= 24);
  const card = text(grid, 'Album 48').parentElement.parentElement;
  card.focus();
  event(viewport, 'keydown', { target: card, key: 'ArrowRight' });
  assert.equal(doc.activeElement.title, 'Album 49 · Artist');
  event(card); // Native buttons activate on Enter as well as click.
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.ok(isVisible(text(host, 'Disc 1')));
  assert.ok(isVisible(text(host, 'Disc 2')));
  assert.ok(isVisible(text(host, 'Mixed formats')));
  assert.ok(isVisible(text(host, '2019 · Rock · 2 songs · 6 min')));
  assert.ok(isVisible(text(host, 'FLAC 24/96')));
  assert.ok(isVisible(text(host, 'MP3 320 kbps')));
  assert.ok(isVisible(text(host, 'Guest')));
  const row = text(host, 'Track two').parentElement;
  assert.equal(row.title, 'Cannot read tags');
  assert.ok(row.classList.contains('has-error'));
  ui.app.currentItem = { id: 'computer:Track two' };
  ui.emit('current-item', ui.app.currentItem);
  assert.equal(row.getAttribute('aria-current'), 'true');
  event(row, 'keydown', { key: 'Enter' });
  assert.equal(ui.play.mock.calls[0].arguments[1], 1);
  const random = t.mock.method(Math, 'random', () => 0.75);
  event(text(host, 'Shuffle'));
  random.mock.restore();
  assert.equal(ui.play.mock.calls[1].arguments[1], 1);
  assert.deepEqual(ui.play.mock.calls[1].arguments[2], { shuffle: true });
  event(text(host, 'Play'));
  assert.equal(ui.play.mock.calls[2].arguments[1], 0);

  assert.ok(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented);
  const restored = klass(host, 'computer-album-scroll');
  assert.equal(restored.scrollTop, 8 * 242);
  assert.ok(doc.activeElement.classList.contains('has-error'));
  assert.equal(doc.activeElement.title, 'Cannot read tags');
  assert.ok(text(doc.activeElement, 'Album 48'));
  event(doc.activeElement);
  event(ui.win, 'mouseup', { button: 3 });
  assert.equal(klass(host, 'computer-album-scroll').scrollTop, 8 * 242);
  event(doc.activeElement);
  event(text(host, 'Back'));
  const resized = klass(host, 'computer-album-scroll');
  resized.clientWidth = 322;
  [...ui.observers][0].resize();
  assert.equal(klass(host, 'computer-album-grid').style.gridTemplateColumns, 'repeat(1, minmax(0, 156px))');
});

test('song headers sort and report aria-sort, search survives remounts, and 50,000 songs keep a bounded DOM', async (t) => {
  const items = Array.from({ length: 50_000 }, (_, index) => audio(`Song ${index}`, {
    artist: index % 2 === 0 ? 'Café' : 'Björk', duration: 80,
  }));
  const play = t.mock.fn(async () => { throw new Error('File route not installed'); });
  const ui = setup(t, { items }, { play });
  const { host, doc } = ui;
  select(host, 'Music view', 'songs');
  const viewport = klass(host, 'computer-table-scroll');
  const table = tag(host, 'table');
  assert.equal(table.getAttribute('aria-label'), 'Songs');
  assert.equal(table.getAttribute('aria-rowcount'), '50001');
  assert.equal(text(tag(table, 'thead'), 'Title').parentElement.getAttribute('aria-sort'), 'ascending');
  assert.equal(tableRows(host).length, 11);
  assert.equal(tableRows(host)[0].children[0].textContent, 'Song 0');

  const first = tableRows(host)[0];
  viewport.scrollTop = 36;
  event(viewport, 'scroll');
  ui.flushFrame();
  assert.equal(tableRows(host)[0], first, 'overlapping rows are reused');
  viewport.scrollTop = 1_800_000;
  event(viewport, 'scroll');
  ui.flushFrame();
  assert.equal(tableRows(host).at(-1).children[0].textContent, 'Song 49999');
  assert.ok(tableRows(host).length <= 12);

  const artist = text(tag(table, 'thead'), 'Artist');
  event(artist);
  assert.equal(artist.parentElement.getAttribute('aria-sort'), 'ascending');
  assert.equal(text(tag(table, 'thead'), 'Title').parentElement.getAttribute('aria-sort'), null);
  assert.equal(tableRows(host)[0].children[1].textContent, 'Björk');
  event(artist);
  assert.equal(artist.parentElement.getAttribute('aria-sort'), 'descending');
  assert.equal(tableRows(host)[0].children[1].textContent, 'Café');

  assert.ok(event(doc, 'keydown', { key: 'f', ctrlKey: true }).defaultPrevented);
  const search = labelled(host, 'Search music');
  assert.equal(doc.activeElement, search);
  assert.equal(event(doc, 'keydown', { key: '/' }).defaultPrevented, false);
  search.value = 'cafe song 4999';
  event(search, 'input');
  const rows = tableRows(host);
  assert.equal(rows.length, 5);
  assert.ok(isVisible(text(host, '5 songs · 6 min')));
  event(rows[1], 'dblclick');
  await settle();
  assert.equal(play.mock.calls[0].arguments[1], 1);
  assert.deepEqual(play.mock.calls[0].arguments[0].map(({ title }) => title),
    ['Song 49990', 'Song 49992', 'Song 49994', 'Song 49996', 'Song 49998']);
  assert.ok(isVisible(text(host, 'This file could not be played.')));
  ui.app.currentItem = { id: 'computer:Song 49992' };
  ui.emit('current-item', ui.app.currentItem);
  assert.ok(rows[1].classList.contains('is-playing'));
  ui.app.currentItem = { id: 'computer:Song 49994' };
  ui.emit('current-item', ui.app.currentItem);
  assert.equal(rows[1].classList.contains('is-playing'), false);
  assert.equal(rows[1].getAttribute('aria-current'), null);
  assert.equal(rows[2].getAttribute('aria-current'), 'true');
  ui.emit('mode-change', 'library');
  assert.equal(getEventListeners(doc, 'keydown').length, 0);
  ui.mount();
  assert.equal(labelled(host, 'Search music').value, 'cafe song 4999');
  assert.ok(isVisible(text(host, '5 songs · 6 min')));
  event(labelled(host, 'Clear search'));
  assert.equal(labelled(host, 'Search music').value, '');
});

test('videos show episodes, lengths, sizes and quality including the optional codec', (t) => {
  const video = {
    id: 'v1', kind: 'video', title: 'Show Name', season: 2, episode: 5, height: 2160,
    duration: 3765, size: 1_500_000_000, year: 2025, vcodec: 'hevc',
  };
  const ui = setup(t, { items: [video] });
  event(text(ui.host, 'Videos 1'));
  assert.equal(text(ui.host, 'Videos 1').getAttribute('aria-pressed'), 'true');
  assert.equal(isVisible(labelled(ui.host, 'Music view')), false);
  select(ui.host, 'Video view', 'videos');
  const row = tableRows(ui.host)[0];
  assert.deepEqual(row.children.map(({ textContent }) => textContent), [
    'Show Name · S02E05', '2025', '1:02:45', `${(1.4).toLocaleString()} GB`, '4K',
  ]);
  ui.app.settings.showTechnicalDetails = true;
  ui.emit('settings-change');
  const updated = tableRows(ui.host)[0];
  assert.equal(updated.children.at(-1).textContent, '4K · HEVC');
  event(updated, 'keydown', { key: 'Enter' });
  assert.deepEqual(ui.play.mock.calls[0].arguments.slice(0, 2), [[video], 0]);
  searchFor(ui.host, 'Search videos', 'missing');
  assert.ok(text(ui.host, 'No matching videos.'));
  searchFor(ui.host, 'Search videos', '');
  ui.emit('mode-change', 'library');
  ui.mount();
  assert.ok(isVisible(labelled(ui.host, 'Search videos')));
});

test('Computer shortcuts leave overlays and outside Escape alone', (t) => {
  const { doc, host, win } = setup(t, { items: [audio('Song')] });
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'albums');
  const app = doc.createElement('div');
  const picture = doc.createElement('div');
  const panelButton = doc.createElement('button');
  picture.append(panelButton);
  doc.getElementById = (id) => ({ app, 'picture-panel': picture })[id];
  let pictureOpen = false;
  picture.matches = (selector) => selector === ':popover-open' && pictureOpen;
  const card = klass(host, 'computer-album-card');
  const search = labelled(host, 'Search music');
  const back = () => text(host, 'Back');

  for (const panel of ['Settings', 'Equalizer', 'Song log']) {
    app.inert = true;
    const overlay = doc.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.focus();
    for (const keys of [{ key: '/' }, { key: 'f', ctrlKey: true }]) {
      assert.equal(event(doc, 'keydown', keys).defaultPrevented, false, panel);
      assert.equal(doc.activeElement, overlay);
    }
    app.inert = false;
  }
  pictureOpen = true;
  doc.body.focus();
  assert.equal(event(doc, 'keydown', { key: '/' }).defaultPrevented, false);
  panelButton.focus();
  for (const keys of [{ key: '/' }, { key: 'f', ctrlKey: true }]) {
    assert.equal(event(doc, 'keydown', keys).defaultPrevented, false);
    assert.equal(doc.activeElement, panelButton);
  }
  pictureOpen = false;
  doc.body.focus();
  assert.equal(event(doc, 'keydown', { key: '/' }).defaultPrevented, true);
  assert.equal(doc.activeElement, search);
  event(card);

  for (const panel of ['Settings', 'Equalizer', 'Song log', 'Picture']) {
    const isPicture = panel === 'Picture';
    app.inert = !isPicture;
    pictureOpen = isPicture;
    (isPicture ? panelButton : doc.createElement('button')).focus();
    const close = (e) => {
      if (e.key === 'Escape') {
        app.inert = pictureOpen = false;
        back().focus();
      }
    };
    assert.equal(event(doc, 'keydown', { key: 'BrowserBack' }).defaultPrevented, false, panel);
    doc.addEventListener('keydown', close, { once: true });
    assert.equal(event(win, 'mouseup', { button: 3 }).defaultPrevented, false, panel);
    assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false, panel);
    assert.ok(back(), panel);
  }

  const outside = doc.createElement('button');
  outside.focus();
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false);
  assert.ok(back());
  doc.body.focus();
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, true);
  assert.equal(back(), undefined);
});

test('replacement keeps the same focused song and Enter plays the visible fallback when it is gone or offscreen', (t) => {
  const original = Array.from({ length: 30 }, (_, i) => audio('Song ' + i));
  const { doc, host, library, play } = setup(t, { items: original });
  event(text(host, 'Music 30'));
  select(host, 'Music view', 'songs');
  const titleHeader = text(tag(host, 'thead'), 'Title');
  if (titleHeader.parentElement.getAttribute('aria-sort') !== 'ascending') event(titleHeader);
  text(host, 'Song 3').parentElement.focus();
  const activate = (expected) => {
    const row = doc.activeElement;
    assert.equal(row.children[0].textContent, expected);
    assert.equal(row.tabIndex, 0);
    event(row, 'keydown', { key: 'Enter' });
    const [entries, index] = play.mock.calls.at(-1).arguments;
    assert.equal(entries[index].title, expected);
  };

  const revised = [audio('First'), ...original];
  library.change({ items: revised });
  activate('Song 3');
  const removed = revised.filter(({ id }) => id !== 'Song 3');
  library.change({ items: removed });
  activate('Song 4');
  library.change({ items: removed.map((item) => item.id === 'Song 4' ? { ...item, title: 'Zebra' } : item) });
  activate('Song 10');
});

test('a scan restores album cards and open album tracks by identity', (t) => {
  const first = audio('first', { album: 'B', track: 1 });
  const second = audio('second', { album: 'B', track: 2 });
  const last = audio('last', { album: 'C', rel: 'C/last.flac' });
  const { doc, host, library, play } = setup(t, { items: [first, second, last] });
  event(text(host, 'Music 3'));
  select(host, 'Music view', 'albums');
  children(host).find((node) => node.title === 'B \u00b7 Artist').focus();
  const earlier = audio('earlier', { album: 'A', rel: 'A/song.flac' });
  library.change({ items: [earlier, first, second, last] });
  assert.equal(doc.activeElement.title, 'B \u00b7 Artist');
  event(doc.activeElement);
  text(host, 'second').parentElement.focus();
  const inserted = audio('added', { album: 'B', track: 1 });
  library.change({ items: [first, second, inserted, last] });
  const row = doc.activeElement;
  assert.equal(row.children[1].textContent, 'second');
  event(row, 'keydown', { key: 'Enter' });
  const [entries, index] = play.mock.calls[0].arguments;
  assert.equal(entries[index].id, 'second');
  event(text(host, 'Back'));
  assert.equal(doc.activeElement.title, 'B \u00b7 Artist');
  event(doc.activeElement);
  text(host, 'second').parentElement.focus();
  library.change({ items: [last] });
  assert.equal(doc.activeElement.title, 'C \u00b7 Artist');
});

test('replacement drops the sorted and filtered caches before the open album can return early', async () => {
  const source = await readFile(new URL('../src/modes/computer.js', import.meta.url), 'utf8');
  assert.match(source, /if \(source !== snapshot\.items\) \{\s*source = snapshot\.items;\s*sorted = filtered = null;/);
});

test('leaving Computer removes listeners and observers and cancels frames, cover work and scanning work', async (t) => {
  const timers = new Map();
  const signals = [];
  const currentPoll = Promise.withResolvers();
  const library = createComputerLibrary({
    loadComputerLibrary: async (_since, { signal }) => {
      signals.push(signal);
      return { items: [audio('Song', { has_cover: true })], folders: saved, revision: 1 };
    },
    computerStatus: ({ signal }) => { signals.push(signal); return currentPoll.promise; },
    startComputerScan: async () => ({ ...idle, scanning: true, phase: 'reading' }),
    setTimeout: (fn) => { timers.set(1, fn); return 1; },
    clearTimeout: (id) => timers.delete(id),
  });
  const loadImage = t.mock.fn((_image, _source, { signal }) => {
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const ui = setup(t, {}, { library, loadImage, listComputerFolders: async () => ({ folders: saved }) });
  await settle();
  event(text(ui.host, 'Music 1'));
  select(ui.host, 'Music view', 'albums');
  await settle();
  assert.equal(loadImage.mock.callCount(), 1);
  assert.equal(timers.size, 1);
  const viewport = klass(ui.host, 'computer-album-scroll');
  event(viewport, 'scroll');
  assert.equal(ui.frames.size, 1);
  const tick = timers.get(1);
  timers.delete(1);
  tick();
  await settle();
  assert.equal(signals.length, 3);
  ui.emit('mode-change', 'library');
  assert.equal(ui.host.children.length, 0);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.equal(getEventListeners(viewport, 'scroll').length, 0);
  assert.equal(getEventListeners(ui.doc, 'keydown').length, 0);
  assert.equal(getEventListeners(ui.win, 'mouseup').length, 0);
  assert.ok([...ui.listeners.values()].every((subscribers) => subscribers.size === 0));
  assert.equal(ui.frames.size, 0);
  assert.equal(ui.observers.size, 0);
  currentPoll.resolve(idle);
  await settle();
  assert.equal(timers.size, 0);
});

function searchFor(host, label, value) {
  const field = labelled(host, label);
  field.value = value;
  event(field, 'input');
}
const cardsOf = (host) => children(host).filter((node) => node.className?.split(' ').includes('computer-album-card'));
const regions = (host, label) => children(host).find((node) => node.getAttribute('role') === 'region' && node.getAttribute('aria-label') === label);
const video = (id, fields = {}) => ({
  id, kind: 'video', title: id, folder: 'music', rel: `Films/${id}.mkv`, duration: 2520, ...fields,
});

test('Artists search names, open albums and songs, and restore both levels of navigation', async (t) => {
  const many = Array.from({ length: 65 }, (_, i) => audio(`Track ${i}`, { artist: `Band ${i}` }));
  const featured = [
    audio('Old song', { artist: 'Guest', album_artist: 'Band 48', album: 'Old', year: 1985 }),
    audio('New song', { artist: 'Band 48', album: 'New', year: 2022, has_cover: true, id: 'new' }),
  ];
  const loadImage = t.mock.fn(async () => {});
  const { host, doc, win, flushFrame, play } = setup(t, { items: [...many, ...featured] }, { loadImage });
  event(text(host, 'Music 67'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'artists');
  searchFor(host, 'Search music', 'guest');
  assert.ok(text(host, 'No matching artists.'));
  searchFor(host, 'Search music', 'band 48');
  assert.equal(cardsOf(host).length, 1);
  assert.ok(text(cardsOf(host)[0], '3 albums · 3 songs'));
  await settle();
  assert.ok(loadImage.mock.calls.some(({ arguments: [, url] }) => url === '/api/v1/computer/art/new'));
  searchFor(host, 'Search music', 'band');
  const artists = regions(host, 'Artists');
  artists.scrollTop = 8 * 242;
  event(artists, 'scroll');
  flushFrame();
  const card = cardsOf(host).find((node) => node.title === 'Band 48');
  card.focus();
  event(card, 'click');
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.deepEqual(cardsOf(host).slice(0, 2).map((node) => klass(node, 'computer-card-title').textContent), ['New', 'Old']);
  assert.deepEqual(tableRows(host).map((row) => row.children[0].textContent), ['New song', 'Old song', 'Track 48']);
  event(text(host, 'Play all'));
  event(text(host, 'Shuffle'));
  assert.equal(play.mock.calls[0].arguments[0].length, 3);
  assert.deepEqual(play.mock.calls[1].arguments[2], { shuffle: true });
  searchFor(host, 'Search music', 'new song');
  assert.equal(cardsOf(host).length, 1);
  assert.equal(tableRows(host).length, 1);
  event(cardsOf(host)[0]);
  assert.ok(regions(host, 'Album tracks'));
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'New');
  assert.equal(labelled(host, 'Search music').value, 'new song');
  event(win, 'mouseup', { button: 3 });
  assert.equal(doc.activeElement.title, 'Band 48');
  assert.equal(regions(host, 'Artists').scrollTop, 8 * 242);
  assert.equal(labelled(host, 'Search music').value, 'band');
});

test('Genres list multi-tag counts, filter by name, and reopen the filtered position after Back', (t) => {
  const items = Array.from({ length: 30 }, (_, i) => audio(`Song ${i}`, { genre: `Genre ${i}`, album: `Album ${i}` }));
  items[18].genre += ' ; Folk/Pop';
  const { host, doc, flushFrame } = setup(t, { items });
  event(text(host, 'Music 30'));
  searchFor(host, 'Search music', 'pop');
  select(host, 'Music view', 'genres');
  assert.deepEqual(tableRows(host)[0].children.map((cell) => cell.textContent), ['Pop', '1 song']);
  searchFor(host, 'Search music', 'genre');
  const viewport = regions(host, 'Genres');
  viewport.scrollTop = 15 * 36;
  event(viewport, 'scroll');
  flushFrame();
  const row = tableRows(host).find((row) => row.children[0].textContent === 'Genre 18');
  row.focus();
  event(row, 'keydown', { key: 'Enter' });
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.ok(text(host, 'Album 18'));
  searchFor(host, 'Search music', 'absent');
  assert.ok(text(host, 'No matching albums.'));
  event(text(host, 'Back'));
  assert.equal(regions(host, 'Genres').scrollTop, 15 * 36);
  assert.equal(doc.activeElement.children[0].textContent, 'Genre 18');
  assert.equal(labelled(host, 'Search music').value, 'genre');
});

test('Music and video Folders browse direct files, search descendants and keep breadcrumbs and return focus', (t) => {
  const folders = [...saved, { id: 'backup', path: 'E:\\Backup\\Music' }];
  const items = [
    ...Array.from({ length: 30 }, (_, i) => audio(`Track ${i}`, { rel: `Set ${i}/Track ${i}.flac` })),
    audio('Deep track', { rel: 'Set 18/Disc 2/Deep track.flac' }),
    audio('Root track', { rel: 'Root track.flac' }),
    audio('Backup track', { folder: 'backup', rel: 'Backup track.flac' }),
    video('Film'),
  ];
  const { host, doc, win, flushFrame, play } = setup(t, { items, folders });
  event(text(host, 'Music 33'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'folders');
  const roots = tableRows(host);
  assert.deepEqual(roots.map((row) => row.title), folders.map(({ path }) => path));
  assert.notEqual(klass(roots[0], 'computer-cell-wrap').textContent, klass(roots[1], 'computer-cell-wrap').textContent);
  event(roots[0]);
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.equal(labelled(host, 'Folder path').children.at(-1).getAttribute('aria-current'), 'location');
  searchFor(host, 'Search music', 'disc 2 deep');
  assert.deepEqual(tableRows(host).map((row) => row.children[0].textContent), ['Deep track']);
  searchFor(host, 'Search music', 'backup');
  assert.ok(text(host, 'No matching songs.'));
  searchFor(host, 'Search music', '');
  const sub = regions(host, 'Music (D:\\Music)');
  sub.scrollTop = 16 * 36;
  event(sub, 'scroll');
  flushFrame();
  const set = tableRows(host).find((row) => row.title.endsWith('Set 18'));
  set.focus();
  assert.ok(text(set, '2 songs'));
  event(set, 'keydown', { key: 'Enter' });
  const [folder, song] = tableRows(host);
  assert.ok(folder.title.endsWith('Disc 2'));
  assert.equal(song.children[0].textContent, 'Track 18');
  event(text(host, 'Play folder'));
  assert.deepEqual(play.mock.calls[0].arguments[0].map(({ id }) => id), ['Deep track', 'Track 18']);
  event(folder);
  assert.equal(tableRows(host)[0].children[0].textContent, 'Deep track');
  event(labelled(host, 'Folder path').children.find((node) => node.textContent === 'Music (D:\\Music)'));
  assert.equal(regions(host, 'Music (D:\\Music)').scrollTop, 16 * 36);
  assert.ok(doc.activeElement.title.endsWith('Set 18'));
  event(win, 'mouseup', { button: 3 });
  assert.equal(doc.activeElement.title, 'D:\\Music');
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'folders');
  event(tableRows(host)[0]);
  searchFor(host, 'Search videos', 'film');
  assert.equal(tableRows(host)[0].children[0].textContent, 'Film');
  event(text(host, 'Back'));
  assert.equal(doc.activeElement.title, 'D:\\Music');
});

test('Movies sort and search posters, expose details and both play actions, and keep grid focus and scroll', async (t) => {
  const items = Array.from({ length: 42 }, (_, i) => video(`film-${i}`, {
    title: `Film ${i}`, rel: `Films/Film ${i}.mkv`, year: 1970, mtime: i,
  }));
  Object.assign(items[18], {
    year: 2019, duration: 6720, size: 1024, width: 3840, height: 1600, pix_fmt: 'yuv420p10le',
    vcodec: 'hevc', acodec: 'eac3', channels: 6, error: 'Some tags failed',
    audio_tracks: [{ language: 'eng', codec: 'eac3', default: true }, { title: 'Commentary', codec: 'aac', layout: 'Stereo' }],
    subtitle_tracks: [{ language: 'spa' }], subs: ['Films/Film 18.en.srt'],
  });
  items[5].year = 2024;
  const loadImage = t.mock.fn(async () => {});
  const { host, doc, flushFrame, play, app, emit } = setup(t, { items }, { loadImage });
  event(text(host, 'Music 0'));
  searchFor(host, 'Search music', '');
  assert.equal(isVisible(text(host, 'Audiobooks 0')), false);
  event(text(host, 'Videos 42'));
  select(host, 'Video view', 'movies');
  select(host, 'Sort movies', '0');
  assert.equal(klass(cardsOf(host)[0], 'computer-card-title').textContent, 'Film 0');
  for (const [option, title] of [['1', 'Film 5'], ['2', 'Film 41'], ['3', 'Film 18']]) {
    select(host, 'Sort movies', option);
    assert.equal(klass(cardsOf(host)[0], 'computer-card-title').textContent, title);
  }
  searchFor(host, 'Search videos', 'film 18');
  assert.equal(cardsOf(host).length, 1);
  assert.ok(text(cardsOf(host)[0], '2019 · 1 h 52 min'));
  assert.deepEqual(klass(cardsOf(host)[0], 'computer-badges').children.map((node) => node.textContent), ['4K', 'HDR', '5.1']);
  app.settings.showTechnicalDetails = true;
  emit('settings-change');
  assert.ok(text(cardsOf(host)[0], 'HEVC · E-AC-3'));
  select(host, 'Sort movies', '0');
  searchFor(host, 'Search videos', '');
  const viewport = regions(host, 'Movies');
  viewport.scrollTop = 3 * 322;
  event(viewport, 'scroll');
  flushFrame();
  const card = cardsOf(host).find((node) => text(node, 'Film 18'));
  card.focus();
  assert.ok(card.classList.contains('has-error'));
  assert.equal(card.title, 'Some tags failed');
  event(card);
  assert.equal(card.getAttribute('aria-pressed'), 'true');
  const side = labelled(host, 'Movie details');
  for (const value of ['1 KB', '3840 × 1600 · 4K', 'HEVC · E-AC-3', 'eng · E-AC-3 · 5.1',
    'Commentary · AAC · Stereo', 'spa', 'Film 18.en.srt', 'Films/Film 18.mkv']) {
    assert.ok(text(side, value), value);
  }
  await settle();
  assert.ok(loadImage.mock.calls.some(({ arguments: [, url] }) => url === '/api/v1/computer/art/film-18?size=large'));
  event(card, 'dblclick');
  event(card, 'keydown', { key: 'Enter' });
  event(text(side, 'Play'));
  event(text(side, 'Play from the beginning'));
  assert.deepEqual(play.mock.calls.map(({ arguments: [entries, index, options] }) =>
    [entries[index].title, options]), [
    ['Film 18', undefined], ['Film 18', undefined], ['Film 18', undefined], ['Film 18', { startAt: 0 }],
  ]);
  text(side, 'Back').focus();
  doc.querySelector = () => side;
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false);
  assert.ok(text(side, 'Back'));
  doc.querySelector = () => null;
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(doc.activeElement.title, 'Some tags failed');
  assert.equal(regions(host, 'Movies').scrollTop, 3 * 322);
  assert.equal(doc.activeElement.getAttribute('aria-pressed'), 'false');
  assert.ok(text(side, 'Select a movie.'));
});

test('Shows search cleaned names and episode titles, and play the rest of the selected season', (t) => {
  const episodes = [
    video('s2', { title: 'Test Show', rel: 'Test.Show.S02E01.mkv', season: 2, episode: 1 }),
    video('s1e3', { title: 'Later', rel: 'Test.Show.S01E03.mkv', season: 1, episode: 3 }),
    video('s1e2', { title: 'Pilot', rel: 'Test.Show.S01E02.mkv', season: 1, episode: 2 }),
  ];
  const filler = Array.from({ length: 30 }, (_, i) => video(`show-${i}`, { title: `Extra Show ${i}`, season: 1, episode: 1 }));
  const { host, doc, play, library, flushFrame } = setup(t, { items: [...episodes, ...filler, video('Film')] });
  event(text(host, 'Videos 34'));
  searchFor(host, 'Search videos', '');
  select(host, 'Video view', 'shows');
  searchFor(host, 'Search videos', 'pilot');
  assert.ok(text(host, 'No matching shows.'));
  searchFor(host, 'Search videos', 'test show');
  assert.equal(cardsOf(host).length, 1);
  assert.ok(text(cardsOf(host)[0], '2 seasons · 3 episodes'));
  searchFor(host, 'Search videos', 'show');
  const shows = regions(host, 'Shows');
  shows.scrollTop = 4 * 302;
  event(shows, 'scroll');
  flushFrame();
  event(cardsOf(host).find((card) => card.title === 'Test Show'));
  assert.ok(text(host, 'Season 1'));
  assert.ok(text(host, 'Season 2'));
  assert.equal(doc.activeElement.textContent, 'Back');
  const pilot = tableRows(host).find((row) => row.children[0].textContent === 'S01E02');
  assert.equal(pilot.children[1].textContent, 'Pilot');
  assert.equal(pilot.children[2].textContent, '42 min');
  searchFor(host, 'Search videos', 'pilot');
  assert.equal(tableRows(host).length, 2, 'one season heading and one episode');
  event(labelled(host, 'Play Pilot'));
  assert.deepEqual(play.mock.calls[0].arguments.slice(0, 2), [[episodes[2], episodes[1]], 0]);
  event(text(host, 'Back'));
  assert.equal(doc.activeElement.title, 'Test Show');
  assert.equal(labelled(host, 'Search videos').value, 'show');
  assert.equal(regions(host, 'Shows').scrollTop, 4 * 302);
  searchFor(host, 'Search videos', '');
  library.change({ items: [video('Film')] });
  assert.ok(text(host, 'No shows found.'));
});

test('Audiobooks search by title and author, show chapter and part lists, and hide their empty chip', (t) => {
  const book = audio('book', {
    title: 'Book file', album: 'A Book', artist: 'The Author', ext: 'm4b', composer: 'The Narrator',
    duration: 29520, chapters: [{ start: 180, title: 'Second' }, { start: 0, title: 'First' }],
  });
  const parts = [audio('Part 2', { album: 'Other Book', genre: 'Audiobook', track: 2 }),
    audio('Part 1', { album: 'Other Book', genre: 'Audiobook', track: 1 })];
  const filler = Array.from({ length: 30 }, (_, i) => audio(`book-${i}`, { album: `Background Book ${i}`, ext: 'm4b' }));
  const { host, doc, play, library, flushFrame } = setup(t, { items: [book, ...parts, ...filler] });
  event(text(host, 'Audiobooks 33'));
  searchFor(host, 'Search audiobooks', 'the author');
  assert.equal(cardsOf(host).length, 1);
  assert.ok(text(cardsOf(host)[0], '8 h 12 min'));
  event(cardsOf(host)[0]);
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.ok(text(host, 'Narrator The Narrator'));
  assert.deepEqual(tableRows(host).map((row) => row.children.slice(0, 3).map((cell) => cell.textContent)), [
    ['1', 'First', '0:00'], ['2', 'Second', '3:00'],
  ]);
  event(text(host, 'Play'));
  searchFor(host, 'Search audiobooks', 'second');
  assert.equal(tableRows(host).length, 1);
  event(tableRows(host)[0], 'keydown', { key: 'Enter' });
  assert.deepEqual(play.mock.calls[0].arguments, [[book], 0, undefined]);
  assert.deepEqual(play.mock.calls[1].arguments, [[book], 0, { startAt: 180 }]);
  event(text(host, 'Back'));
  assert.equal(doc.activeElement.title, 'A Book · The Author');
  assert.equal(labelled(host, 'Search audiobooks').value, 'the author');
  searchFor(host, 'Search audiobooks', 'book');
  const books = regions(host, 'Audiobooks');
  books.scrollTop = 4 * 242;
  event(books, 'scroll');
  flushFrame();
  event(cardsOf(host).find((card) => text(card, 'Other Book')));
  assert.ok(regions(host, 'Book files'));
  assert.deepEqual(tableRows(host).map((row) => row.children[0].textContent), ['Part 1', 'Part 2']);
  event(tableRows(host)[1], 'dblclick');
  assert.deepEqual(play.mock.calls[2].arguments.slice(0, 2), [[parts[1], parts[0]], 1]);
  event(text(host, 'Back'));
  assert.ok(text(doc.activeElement, 'Other Book'));
  assert.equal(regions(host, 'Audiobooks').scrollTop, 4 * 242);
  searchFor(host, 'Search audiobooks', '');
  library.change({ items: [audio('Only music')] });
  assert.ok(text(host, 'No audiobooks found.'));
  assert.equal(isVisible(text(host, 'Audiobooks 0')), false);
  assert.equal(isVisible(text(host, 'Videos 0')), false);
  assert.equal(isVisible(text(host, 'Music 1')), true);
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'albums');
});

test('50,000 files in Artists and Folders create only visible cards and rows, including at the end', (t) => {
  const items = Array.from({ length: 50_000 }, (_, index) => audio(`Song ${index}`, {
    rel: `All/Song ${index}.flac`, artist: 'One Artist', album: `Record ${index}`,
  }));
  const { host, doc, flushFrame, library } = setup(t, { items: [] });
  // Mount the large fixture only after choosing Artists so the album view does not precompute it.
  event(text(host, 'Music 0'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'artists');
  const create = t.mock.method(doc, 'createElement');
  library.change({ items });
  assert.ok(create.mock.callCount() < 400);
  event(cardsOf(host)[0]);
  assert.ok(cardsOf(host).length <= 36);
  assert.ok(tableRows(host).length < 15);
  const artistSongs = regions(host, 'Artist songs');
  artistSongs.scrollTop = 1_800_000;
  event(artistSongs, 'scroll');
  flushFrame();
  assert.equal(tableRows(host).at(-1).children[0].textContent, 'Song 49999');
  assert.ok(tableRows(host).length < 15);
  select(host, 'Music view', 'folders');
  event(tableRows(host)[0]);
  event(tableRows(host)[0]);
  assert.equal(tag(host, 'table').getAttribute('aria-rowcount'), '50001');
  assert.ok(tableRows(host).length < 15);
  const folder = regions(host, 'All');
  folder.scrollTop = 1_800_000;
  event(folder, 'scroll');
  flushFrame();
  assert.equal(tableRows(host).at(-1).children[0].textContent, 'Song 49999');
  assert.ok(tableRows(host).length < 15);
  assert.ok(create.mock.callCount() < 1600);
});
