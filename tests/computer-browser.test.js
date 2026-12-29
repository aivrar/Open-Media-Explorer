import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getEventListeners } from 'node:events';
import { assignComputerPins } from '../src/lib/eq-computer-pins.js';
import { loadComputerEqPins } from '../src/lib/eq-store.js';
import { closeEqQuickMenu, openEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import { loadArtworkImage } from '../src/lib/artwork.js';
import { addBookBookmark } from '../src/lib/book-bookmarks.js';
import { PART_RESUME_KEY, partResumeGeneration, rememberPartResume } from '../src/lib/part-resume.js';
import { createComputerLibrary } from '../src/lib/computer-library.js';
import {
  clearComputerQueue, computerQueueState, describeComputerShuffleScope, isComputerShuffle,
  makeComputerItem, moveComputerQueue, playComputerEntries, setComputerQueue, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { clearPersistenceFailure } from '../src/lib/persistence-notice.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import {
  addFavorite, getState, initState, isFavorite, loadComputerStars, moveFavorite,
  removeFavorite, STORAGE_KEYS, subscribe,
} from '../src/lib/state.js';
import { renderComputer } from '../src/modes/computer.js';
import { computerAnchorTop, computerWindow, mountComputerWindow } from '../src/modes/computer-window.js';
import { FakeElement, closestTagOrClass } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };
const settle = () => new Promise(setImmediate);

class Node extends FakeElement {
  closest = closestTagOrClass;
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
const tableRows = (host) => tag(host, 'tbody').children.filter((row) => row.getAttribute('aria-hidden') !== 'true'
  && row.className !== 'computer-inline-header');
const songTitles = (host) => tableRows(host).flatMap((row) =>
  row.children.filter((cell) => cell.dataset.column === 'title').map((cell) => cell.textContent));
const dataCells = (row) => row.children.filter((cell) => cell.className !== 'computer-star-column');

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
    rescanFolder: t.mock.fn(),
    rescanFolders: t.mock.fn(),
    cancel: t.mock.fn(),
    retry: t.mock.fn(),
    refreshAvailability: t.mock.fn(),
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
  win.matchMedia = options.matchMedia;
  win.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
  win.cancelAnimationFrame = (key) => frames.delete(key);
  win.ResizeObserver = class {
    constructor(callback) { this.resize = callback; }
    observe(node) { this.node = node; observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const listeners = new Map();
  function onState(name, fn) {
    if (options.appState && ['favorites-change', 'computer-stars-order', 'computer-stars-status'].includes(name)) return subscribe(name, fn);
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

test('tile anchors retain their offset or use the nearest position that shows the row', () => {
  assert.equal(computerAnchorTop(968, 42, 230, 396, 2408), 926);
  assert.equal(computerAnchorTop(968, -24, 230, 396, 2408), 968);
  assert.equal(computerAnchorTop(968, 200, 230, 396, 2408), 802);
  assert.equal(computerAnchorTop(0, 42, 230, 396, 2408), 0);
  assert.equal(computerAnchorTop(2178, 42, 230, 396, 2408), 2012);
  assert.equal(computerAnchorTop(2178, -50, 230, 206, 2408), 2202);
});

test('empty state, folder toggle, scan phases, Retry and FFmpeg hint', async (t) => {
  const { host, library } = setup(t, { folders: [] }, {
    pickComputerFolder: async () => ({ available: true, path: saved[0].path }),
    addComputerFolder: async () => ({ folders: saved }),
  });
  assert.ok(isVisible(text(host, 'Add folder...')));
  assert.ok(isVisible(text(host, 'No folders added yet.')));
  assert.equal(klass(host, 'computer-folders').getAttribute('data-empty-state'), 'true');
  assert.ok(isVisible(klass(host, 'computer-kinds')));
  assert.ok(isVisible(text(host, 'Favorites 0')));
  assert.ok(isVisible(text(host, '+ New playlist')));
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
  assert.equal(folders.getAttribute('data-empty-state'), 'false');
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
  const rescan = text(host, 'Rescan all');
  assert.equal(rescan.title, 'Rescan all saved folders');
  event(rescan);
  assert.equal(library.rescan.mock.callCount(), 1);
});

test('locating an offline folder refreshes its row and shows the usual scan progress', async (t) => {
  const offline = { ...saved[0], available: false };
  const relocated = { ...offline, path: 'E:\\Relocated Music', available: true };
  let folders = [offline];
  let status = idle;
  const library = createComputerLibrary({
    computerStatus: async () => status,
    startComputerScan: async () => status,
    loadComputerLibrary: async () => ({ revision: status.revision, folders, items: [] }),
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  const relocate = t.mock.fn(async () => {
    folders = [relocated];
    status = { ...idle, revision: 2, scanning: true, phase: 'walking', files_found: 40 };
    return { folder: relocated, folders };
  });
  const { host } = setup(t, {}, {
    library, listComputerFolders: async () => ({ folders }),
    pickComputerFolder: async () => ({ available: true, path: relocated.path }),
    relocateComputerFolder: relocate,
  });
  await settle();
  const folderBtn = text(host, 'Folders (1 offline)');
  assert.ok(folderBtn.classList.contains('has-offline'));
  event(folderBtn);
  event(text(host, 'Locate...'));
  await settle();
  assert.deepEqual(relocate.mock.calls[0].arguments.slice(0, 2), [offline.id, relocated.path]);
  assert.ok(isVisible(text(host, relocated.path)));
  assert.equal(text(host, 'Locate...'), undefined);
  assert.equal(folderBtn.textContent, 'Folders (1)');
  assert.equal(folderBtn.classList.contains('has-offline'), false);
  assert.equal(folderBtn.title, '');
  assert.ok(isVisible(text(host, 'Looking for files... 40 found')));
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
  const loadImage = async (image, source, { signal }) => {
    artwork.push({ image, source, signal });
    image.setAttribute('src', 'blob:decoded-cover');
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
  assert.equal(artwork[0].image.getAttribute('src'), null);
  assert.equal(artwork[0].image.loading, 'lazy');
  assert.equal(artwork[0].image.decoding, 'async');
  assert.ok(grid.children.length <= 24);
  const card = text(grid, 'Album 48').parentElement.parentElement;
  card.focus();
  event(viewport, 'keydown', { target: card, key: 'ArrowRight' });
  assert.equal(doc.activeElement.title, 'Album 49 \u00b7 Artist');
  assert.ok(event(card, 'keydown', { key: 'Enter' }).defaultPrevented);
  assert.equal(doc.activeElement.textContent, 'Close');
  assert.equal(card.getAttribute('aria-expanded'), 'true');
  assert.ok(isVisible(text(host, 'Disc 1')));
  assert.ok(isVisible(text(host, 'Disc 2')));
  assert.ok(isVisible(text(host, 'Mixed formats')));
  assert.ok(isVisible(text(host, '2019 \u00b7 Rock \u00b7 2 songs \u00b7 6 min')));
  assert.ok(isVisible(text(host, 'FLAC 24/96')));
  assert.ok(isVisible(text(host, 'MP3 320 kbps')));
  assert.ok(isVisible(text(host, 'Guest')));
  const row = tableRows(host).find((item) => text(item, 'Track two'));
  assert.equal(row.title, 'Cannot read tags');
  assert.ok(row.classList.contains('has-error'));
  assert.ok(klass(row, 'placeholder'));
  assert.equal(tag(row, 'img'), undefined);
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
  assert.equal(restored, viewport);
  assert.equal(restored.scrollTop, 8 * 242);
  assert.ok(doc.activeElement.classList.contains('has-error'));
  assert.equal(doc.activeElement.title, 'Cannot read tags');
  assert.ok(text(doc.activeElement, 'Album 48'));
  event(doc.activeElement);
  event(ui.win, 'mouseup', { button: 3 });
  assert.equal(klass(host, 'computer-album-scroll').scrollTop, 8 * 242);
  event(doc.activeElement);
  event(text(host, 'Close'));
  const resized = klass(host, 'computer-album-scroll');
  resized.clientWidth = 322;
  [...ui.observers][0].resize();
  assert.equal(klass(host, 'computer-album-grid').style.gridTemplateColumns, 'repeat(1, minmax(0, 156px))');
});

test('music tiles swap one songs panel, keep grid scroll and use the full-area sheet when the layout is narrow', (t) => {
  const items = Array.from({ length: 80 }, (_, index) => audio(`Track ${index}`, {
    album: `Record ${index} with a title that will overflow a narrow album column`,
    artist: `Artist ${index % 2}`, genre: index % 2 ? 'Folk' : 'Rock',
  }));
  const { host, doc, play, observers, flushFrame, emit, mount } = setup(t, { items });
  const layout = klass(host, 'computer-results-layout');
  const panel = klass(host, 'computer-music-panel');
  const grid = regions(host, 'Albums');
  const observerFor = (node) => [...observers].find((observer) => observer.node === node);
  assert.ok(panel.hidden);
  assert.ok(observerFor(layout), 'the rail watches the results area while a tile view shows');
  // A results area with no laid-out box never docks: the narrow sheet applies.
  assert.equal(layout.classList.contains('has-docked-rail'), false);
  assert.equal(layout.classList.contains('is-music-panel-compact'), true);
  grid.scrollTop = 3 * 242;
  event(grid, 'scroll');
  flushFrame();
  const [first, second] = cardsOf(grid).filter((card) => Number(card.dataset.index) >= 18);
  event(first);
  assert.equal(panel.hidden, false);
  assert.equal(first.getAttribute('aria-expanded'), 'true');
  assert.equal(first.getAttribute('aria-controls'), panel.id);
  assert.equal(regions(host, `Songs in ${klass(first, 'computer-card-title').textContent}`), panel);
  assert.equal(panel.style.width, undefined, 'the panel width comes from CSS, not from the grid');
  assert.equal(layout.style.columnGap, undefined, 'the layout keeps no side-by-side gap');
  assert.equal(klass(panel, 'computer-album-hero').contains(klass(panel, 'computer-music-panel-header')), true,
    'panel Back and Close controls sit inside the hero row to leave more height for songs');
  assert.equal(layout.classList.contains('has-music-panel'), true);
  assert.equal(layout.classList.contains('is-music-panel-compact'), true);
  const resize = observerFor(layout).resize;
  const app = doc.createElement('div');
  doc.getElementById = (id) => id === 'app' ? app : null;
  app.classList.add('has-video');
  layout.getBoundingClientRect = () => ({ left: 0, right: layout.clientWidth, width: layout.clientWidth });
  // 719px keeps the sheet; 720px docks the rail with whole tile columns.
  layout.clientWidth = 719;
  resize();
  assert.equal(layout.classList.contains('is-music-panel-compact'), true);
  assert.equal(layout.classList.contains('has-docked-rail'), false);
  layout.clientWidth = 720;
  resize();
  assert.equal(layout.classList.contains('is-music-panel-compact'), false);
  assert.equal(layout.classList.contains('has-docked-rail'), true);
  assert.equal(layout.dataset.rail, 'music');
  assert.equal(layout.style['--computer-grid-w'], '358px');
  assert.equal(app.style['--computer-rail-w'], '350px');
  assert.equal(panel.hidden, false, 'the pinned album stays in the docked rail');
  layout.clientWidth = 719;
  resize();
  assert.equal(layout.classList.contains('is-music-panel-compact'), true);
  assert.equal(layout.classList.contains('has-docked-rail'), false);
  assert.equal(app.style['--computer-rail-w'] || '', '');

  const close = text(panel, 'Close');
  event(second, 'click', { detail: 1 });
  event(second, 'click', { detail: 2 });
  event(second, 'dblclick');
  assert.equal(first.getAttribute('aria-expanded'), 'false');
  assert.equal(second.getAttribute('aria-expanded'), 'true');
  assert.equal(text(panel, 'Close'), close);
  assert.equal(play.mock.calls[0].arguments[0][0].album, klass(second, 'computer-card-title').textContent);
  assert.equal(play.mock.calls[0].arguments[1], 0);
  assert.equal(doc.activeElement, close);
  assert.equal(grid.scrollTop, 3 * 242);
  event(second);
  assert.ok(panel.hidden, 'Close shuts the narrow sheet');
  assert.equal(doc.activeElement, second);
  assert.equal(second.getAttribute('aria-expanded'), 'false');
  assert.equal(grid.scrollTop, 3 * 242);
  assert.ok(observerFor(layout), 'the rail keeps watching so a wider window docks it again');
  assert.equal(layout.classList.contains('has-music-panel'), false);
  assert.equal(layout.classList.contains('is-music-panel-compact'), true);

  event(second, 'click', { detail: 1 });
  assert.equal(panel.hidden, false);
  event(layout, 'mousedown', { target: close, button: 0, detail: 2 });
  assert.ok(event(layout, 'click', { target: close, detail: 1 }).defaultPrevented);
  assert.equal(play.mock.callCount(), 2);
  assert.equal(play.mock.calls[1].arguments[0][0].album, klass(second, 'computer-card-title').textContent);
  select(host, 'Music view', 'artists');
  app.classList.remove('has-video');
  assert.ok(panel.hidden);
  event(cardsOf(host)[0]);
  const artistSongs = regions(panel, 'Artist songs');
  const albumCell = dataCells(tableRows(artistSongs)[0])[2];
  assert.match(albumCell.textContent, /^Record /);
  assert.equal(albumCell.dataset.column, 'album');
  assert.equal(albumCell.title, albumCell.textContent);
  assert.equal(klass(albumCell, 'computer-cell-wrap'), undefined);
  assert.ok(text(panel, 'Play all'));
  select(host, 'Music view', 'genres');
  assert.ok(panel.hidden);
  event(cardsOf(host)[0], 'click', { clientX: 700 });
  assert.equal(panel.hidden, false);
  assert.ok(regions(panel, 'Genre songs'));
  const albumHeading = klass(panel, 'computer-disc').children[0];
  assert.match(albumHeading.textContent, /^Record /);
  assert.equal(albumHeading.title, albumHeading.textContent);
  emit('mode-change', 'library');
  assert.equal(observers.size, 0);
  mount();
  const reopened = klass(host, 'computer-music-panel');
  assert.equal(reopened.hidden, false, 'the open genre panel comes back after a tab switch');
  assert.ok(regions(reopened, 'Genre songs'));
  assert.equal(cardsOf(host)[0].getAttribute('aria-expanded'), 'true');
  doc.body.focus();
  assert.ok(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented);
  assert.ok(reopened.hidden);
  emit('mode-change', 'library');
  mount();
  assert.ok(klass(host, 'computer-music-panel').hidden, 'Escape forgets the panel for the next visit');
});

test('opening, swapping and closing the floating songs panel never moves or redraws the tile grid', (t) => {
  const items = Array.from({ length: 80 }, (_, index) => audio(`track-${index}`, { album: `Record ${index}` }));
  const { host, observers, flushFrame } = setup(t, { items });
  event(text(host, 'Music 80'));
  select(host, 'Music view', 'albums');
  const layout = klass(host, 'computer-results-layout');
  const grid = regions(host, 'Albums');
  const tiles = klass(grid, 'computer-album-grid');
  grid.scrollTop = 3 * 242 - 40;
  event(grid, 'scroll');
  flushFrame();
  const columns = tiles.style.gridTemplateColumns;
  const before = [...tiles.children];
  const sameTiles = () => tiles.children.length === before.length
    && before.every((node, index) => tiles.children[index] === node);
  const target = cardsOf(grid).find((card) => Number(card.dataset.index) === 18);
  event(target);
  assert.equal(layout.classList.contains('has-music-panel'), true);
  assert.equal(target.getAttribute('aria-expanded'), 'true');
  assert.equal(grid.scrollTop, 3 * 242 - 40);
  assert.equal(tiles.style.gridTemplateColumns, columns);
  assert.ok(sameTiles(), 'the same tile nodes stay in place');
  [...observers].find(({ node }) => node === grid).resize();
  assert.equal(grid.scrollTop, 3 * 242 - 40);
  assert.ok(sameTiles());

  const swap = cardsOf(grid).find((card) => Number(card.dataset.index) === 20);
  event(swap);
  assert.equal(swap.getAttribute('aria-expanded'), 'true');
  assert.equal(target.getAttribute('aria-expanded'), 'false');
  assert.equal(grid.scrollTop, 3 * 242 - 40);
  assert.ok(sameTiles());

  event(text(klass(host, 'computer-music-panel'), 'Close'));
  assert.equal(layout.classList.contains('has-music-panel'), false);
  assert.equal(grid.scrollTop, 3 * 242 - 40);
  assert.equal(tiles.style.gridTemplateColumns, columns);
  assert.ok(sameTiles());
});

test('closing the songs panel after scrolling past its opener preserves the mounted albums', (t) => {
  const items = Array.from({ length: 160 }, (_, index) => audio(`track-${index}`, { album: `Record ${index}` }));
  const { host, doc, flushFrame } = setup(t, { items });
  select(host, 'Music view', 'albums');
  const grid = regions(host, 'Albums');
  const panel = klass(host, 'computer-music-panel');
  const opener = cardsOf(grid)[0];
  event(opener);
  assert.equal(panel.hidden, false);
  grid.scrollTop = 2000;
  event(grid, 'scroll');
  flushFrame();
  assert.equal(grid.contains(opener), false);
  const mounted = cardsOf(grid);
  event(text(panel, 'Close'));
  flushFrame();
  assert.equal(panel.hidden, true);
  assert.equal(grid.scrollTop, 2000);
  const after = cardsOf(grid);
  assert.equal(after.length, mounted.length);
  mounted.forEach((card, index) => assert.equal(after[index], card));
  assert.equal(doc.activeElement, grid);
});

test('opening and closing at the bottom preserves the grid spacer, scroll and mounted albums', (t) => {
  const items = Array.from({ length: 80 }, (_, index) => audio(`track-${index}`, { album: `Record ${index}` }));
  const { host, flushFrame } = setup(t, { items });
  select(host, 'Music view', 'albums');
  const grid = regions(host, 'Albums');
  const space = klass(grid, 'computer-grid-space');
  const height = space.style.height;
  const top = parseInt(height, 10) - grid.clientHeight;
  grid.scrollTop = top;
  event(grid, 'scroll');
  flushFrame();
  const before = cardsOf(grid);
  function assertGridUnchanged() {
    assert.equal(space.style.height, height);
    assert.equal(space.style.marginBottom || '', '');
    assert.equal(grid.style.paddingBottom || '', '');
    assert.equal(grid.scrollTop, top);
    assert.equal(cardsOf(grid).length, before.length);
    cardsOf(grid).forEach((card, i) => assert.equal(card, before[i]));
  }
  event(before.at(-1));
  flushFrame();
  assertGridUnchanged();
  event(text(klass(host, 'computer-music-panel'), 'Close'));
  flushFrame();
  assertGridUnchanged();
});

test('song headers sort and report aria-sort, search survives remounts, and 50,000 songs keep a bounded DOM', async (t) => {
  const items = Array.from({ length: 50_000 }, (_, index) => audio(`Song ${index}`, {
    artist: index % 2 === 0 ? 'Caf\u00e9' : 'Bj\u00f6rk', duration: 80,
  }));
  const play = t.mock.fn(async () => { throw new Error('File route not installed'); });
  const ui = setup(t, { items }, { play });
  const { host, doc } = ui;
  const state = getState();
  const previous = state.favorites;
  state.favorites = [makeComputerItem(items[0])];
  t.after(() => { state.favorites = previous; });
  let lookups = 0;
  const has = Set.prototype.has;
  const lookup = t.mock.method(Set.prototype, 'has', function (id) {
    if (typeof id === 'string' && id.startsWith('computer:')) lookups += 1;
    return has.call(this, id);
  });
  select(host, 'Music view', 'songs');
  const viewport = klass(host, 'computer-table-scroll');
  const table = tag(host, 'table');
  assert.equal(table.getAttribute('aria-label'), 'Songs');
  assert.equal(table.getAttribute('aria-rowcount'), '50001');
  assert.equal(text(tag(table, 'thead'), 'Title').parentElement.getAttribute('aria-sort'), 'ascending');
  assert.equal(tableRows(host).length, 11);
  assert.equal(lookups, 11, 'one set lookup per visible file');
  assert.equal(dataCells(tableRows(host)[0])[0].textContent, 'Song 0');
  assert.equal(klass(tableRows(host)[0], 'computer-star').getAttribute('aria-pressed'), 'true');

  const first = tableRows(host)[0];
  viewport.scrollTop = 36;
  event(viewport, 'scroll');
  ui.flushFrame();
  assert.equal(tableRows(host)[0], first, 'overlapping rows are reused');
  viewport.scrollTop = 1_800_000;
  event(viewport, 'scroll');
  ui.flushFrame();
  assert.equal(dataCells(tableRows(host).at(-1))[0].textContent, 'Song 49999');
  assert.ok(tableRows(host).length <= 12);
  assert.equal(lookups, 23, 'one bind for the first scroll and 11 at the end');
  assert.ok(tableRows(host).includes(first), 'non-overlapping windows recycle existing rows');
  lookup.mock.restore();

  const artist = text(tag(table, 'thead'), 'Artist');
  event(artist);
  assert.equal(artist.parentElement.getAttribute('aria-sort'), 'ascending');
  assert.equal(text(tag(table, 'thead'), 'Title').parentElement.getAttribute('aria-sort'), null);
  assert.equal(dataCells(tableRows(host)[0])[1].textContent, 'Bj\u00f6rk');
  event(artist);
  assert.equal(artist.parentElement.getAttribute('aria-sort'), 'descending');
  assert.equal(dataCells(tableRows(host)[0])[1].textContent, 'Caf\u00e9');

  assert.ok(event(doc, 'keydown', { key: 'f', ctrlKey: true }).defaultPrevented);
  const search = labelled(host, 'Search music');
  assert.equal(doc.activeElement, search);
  assert.equal(event(doc, 'keydown', { key: '/' }).defaultPrevented, false);
  search.value = 'cafe song 4999';
  event(search, 'input');
  const rows = tableRows(host);
  assert.equal(rows.length, 5);
  assert.ok(isVisible(text(host, '5 songs \u00b7 6 min')));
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
  assert.ok(isVisible(text(host, '5 songs \u00b7 6 min')));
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
  assert.deepEqual(dataCells(row).map(({ textContent }) => textContent), [
    'Show Name \u00b7 S02E05', '2025', '1:02:45', `${(1.4).toLocaleString()} GB`, '4K',
  ]);
  ui.app.settings.showTechnicalDetails = true;
  ui.emit('settings-change');
  const updated = tableRows(ui.host)[0];
  assert.equal(updated.children.at(-1).textContent, '4K \u00b7 HEVC');
  event(updated, 'keydown', { key: 'Enter' });
  assert.deepEqual(ui.play.mock.calls[0].arguments.slice(0, 2), [[video], 0]);
  searchFor(ui.host, 'Search videos', 'missing');
  assert.ok(text(ui.host, 'No matching videos.'));
  searchFor(ui.host, 'Search videos', '');
  ui.emit('mode-change', 'library');
  ui.mount();
  assert.ok(isVisible(labelled(ui.host, 'Search videos')));
});

test('only blank space goes back in an open video folder without focusing its origin card', t => {
  const { host, doc, play } = setup(t, { items: [video('Film')] });
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'folders');
  event(cardsOf(host)[0]);
  const back = text(host, 'Back');
  event(back, 'dblclick');
  event(klass(host, 'computer-detail-header'), 'dblclick');
  event(klass(host, 'computer-inline-header'), 'dblclick');
  event(tableRows(host)[0], 'dblclick');
  assert.equal(play.mock.callCount(), 1);
  assert.equal(text(host, 'Back'), back);
  event(klass(host, 'computer-album-page'), 'dblclick');
  assert.equal(text(host, 'Back'), undefined);
  assert.ok(cardsOf(host).length);
  assert.equal(doc.activeElement, klass(host, 'computer-results'));
});

test('All videos, Movies and Folders pass a dimmed row and its error to playback', (t) => {
  const message = 'This file is too short to play.';
  const still = video('Still', { rel: 'Still.vob', duration: null, error: message });
  const { host, play } = setup(t, { items: [still] });
  event(text(host, 'Videos 1'));
  for (const view of ['videos', 'movies', 'folders']) {
    select(host, 'Video view', view);
    if (view === 'folders') event(cardsOf(host)[0]);
    const row = view === 'movies' ? cardsOf(host)[0] : tableRows(host)[0];
    assert.equal(row.title, message);
    assert.ok(row.classList.contains('has-error'));
    event(row, 'dblclick');
    assert.equal(play.mock.callCount(), 1);
    const [entries, index] = play.mock.calls[0].arguments;
    assert.equal(entries[index], still);
    play.mock.resetCalls();
  }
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
  const closeButton = () => {
    const button = text(host, 'Close');
    return isVisible(button) ? button : undefined;
  };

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
        closeButton().focus();
      }
    };
    assert.equal(event(doc, 'keydown', { key: 'BrowserBack' }).defaultPrevented, false, panel);
    doc.addEventListener('keydown', close, { once: true });
    assert.equal(event(win, 'mouseup', { button: 3 }).defaultPrevented, false, panel);
    assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false, panel);
    assert.ok(closeButton(), panel);
  }

  const outside = doc.createElement('button');
  outside.focus();
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false);
  assert.ok(closeButton());
  doc.body.focus();
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, true);
  assert.equal(closeButton(), undefined);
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
    assert.equal(dataCells(row)[0].textContent, expected);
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
  assert.equal(dataCells(row)[1].textContent, 'second');
  event(row, 'keydown', { key: 'Enter' });
  const [entries, index] = play.mock.calls[0].arguments;
  assert.equal(entries[index].id, 'second');
  event(text(host, 'Close'));
  assert.equal(doc.activeElement.title, 'B \u00b7 Artist');
  event(doc.activeElement);
  text(host, 'second').parentElement.focus();
  library.change({ items: [last] });
  assert.equal(doc.activeElement.title, 'C \u00b7 Artist');
});

test('a changed snapshot invalidates cached Songs even while an album is open', (t) => {
  const { host, library } = setup(t, { items: [audio('Original')] });
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'songs');
  searchFor(host, 'Search music', 'original');
  assert.equal(dataCells(tableRows(host)[0])[0].textContent, 'Original');
  select(host, 'Music view', 'albums');
  event(cardsOf(host)[0]);
  library.change({ items: [audio('Replacement')], revision: 2 });
  select(host, 'Music view', 'songs');
  assert.ok(text(host, 'No matching songs.'));
  searchFor(host, 'Search music', '');
  assert.equal(dataCells(tableRows(host)[0])[0].textContent, 'Replacement');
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
function cardStar(card) {
  const wrapper = card.parentElement;
  assert.match(wrapper.className, /\bcomputer-file-card\b/);
  const star = klass(wrapper, 'computer-star');
  assert.equal(star?.parentElement, wrapper, 'the star is a sibling of the card button');
  return star;
}
const regions = (host, label) => children(host).find((node) => node.getAttribute('role') === 'region' && node.getAttribute('aria-label') === label);
const video = (id, fields = {}) => ({
  id, kind: 'video', title: id, folder: 'music', rel: `Films/${id}.mkv`, duration: 2520, ...fields,
});

test('known offline files in Songs, Albums, Folders and Videos use the transient path before playback', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const songs = [audio('Offline song'), audio('Next song')];
  const film = video('Offline film');
  const { host, library, play } = setup(t, {
    items: [...songs, film], folders: saved.map((folder) => ({ ...folder, available: false })),
  });
  event(text(host, 'Music 2'));
  searchFor(host, 'Search music', '');
  function refuse(row) {
    assert.ok(row.classList.contains('has-error'));
    assert.equal(row.title, 'The folder is not connected.');
    event(row, 'dblclick');
    assert.ok(isVisible(text(host, 'That folder is not connected.')));
    assert.equal(play.mock.callCount(), 0);
  }
  select(host, 'Music view', 'songs');
  refuse(tableRows(host).find((row) => text(row, 'Offline song')));
  select(host, 'Music view', 'albums');
  event(cardsOf(host)[0]);
  refuse(tableRows(host).find((row) => text(row, 'Offline song')));
  select(host, 'Music view', 'folders');
  event(cardsOf(host)[0]);
  event(klass(host, 'computer-directory-row'));
  refuse(tableRows(host).find((row) => text(row, 'Offline song')));
  event(text(host, 'Videos 1'));
  searchFor(host, 'Search videos', '');
  select(host, 'Video view', 'movies');
  refuse(cardsOf(host)[0]);
  select(host, 'Video view', 'videos');
  refuse(tableRows(host)[0]);
  t.mock.timers.tick(5_000);
  assert.equal(text(host, 'That folder is not connected.'), undefined);
  library.change({ folders: saved });
  const row = tableRows(host)[0];
  assert.equal(row.classList.contains('has-error'), false);
  event(row, 'dblclick');
  assert.equal(play.mock.callCount(), 1);
  event(text(host, 'Music 2'));
  select(host, 'Music view', 'albums');
});

test('50 cycles through every Computer view release observers, listeners, frames, artwork and polling', async (t) => {
  const items = [
    audio('Song', { genre: 'Rock', has_cover: true, rel: 'Artist/Record/Song.flac' }),
    audio('Book', { ext: 'm4b', album: 'Book', has_cover: true }),
    video('Film'), video('Episode', { season: 1, episode: 1 }),
  ];
  const timers = new Set();
  const scanning = { ...idle, scanning: true, phase: 'reading' };
  const library = createComputerLibrary({
    startComputerScan: async () => scanning,
    computerStatus: async () => scanning,
    loadComputerLibrary: async () => ({ items, folders: saved, revision: 1 }),
    setTimeout(fn) { timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    now: () => 0,
  });
  await library.ensureComputerLibrary();
  const images = new Set();
  const ui = setup(t, {}, {
    library,
    loadImage(image, _source, { signal }) {
      images.add(image);
      return new Promise((_, reject) => signal.addEventListener('abort', () => {
        images.delete(image);
        reject(signal.reason);
      }, { once: true }));
    },
  });
  const { host, doc, win, frames, observers, listeners } = ui;
  const viewports = () => [...observers].map(({ node }) => node);
  function assertReleased(viewport) {
    assert.equal(getEventListeners(viewport, 'scroll').length, 0);
    assert.equal(getEventListeners(viewport, 'keydown').length, 0);
  }
  async function visit(action, label, keep) {
    const old = viewports().filter((viewport) => viewport !== regions(host, keep));
    for (const viewport of old) event(viewport, 'scroll');
    action();
    await Promise.resolve();
    for (const viewport of old) assertReleased(viewport);
    assert.equal(frames.size, 0);
    assert.ok(regions(host, label), label);
    assert.ok(viewports().every((viewport) => host.contains(viewport)));
    assert.ok([...images].every((image) => host.contains(image)));
  }
  const choice = (label, value) => () => select(host, label, value);
  const clickText = (name) => () => event(text(host, name));
  const openCard = () => event(cardsOf(host)[0]);
  // A Music view shows the tile it had pinned when it was left (Issue #6),
  // so a tile already open is closed first and opened again.
  const openTile = () => {
    if (cardsOf(host)[0].getAttribute('aria-expanded') === 'true') {
      event(text(klass(host, 'computer-music-panel'), 'Close'));
    }
    openCard();
  };
  const openFolder = openCard;
  for (let cycle = 0; cycle < 50; cycle++) {
    if (cycle) ui.mount();
    if (!regions(host, 'Albums')) {
      event(text(host, 'Music 1'));
      searchFor(host, 'Search music', '');
      select(host, 'Music view', 'albums');
    }
    await settle();
    assert.equal(timers.size, 1);
    assert.ok(regions(host, 'Albums'));
    await visit(openTile, 'Album tracks', 'Albums');
    await visit(choice('Music view', 'artists'), 'Artists');
    await visit(openTile, 'Artist songs', 'Artists');
    await visit(choice('Music view', 'songs'), 'Songs');
    await visit(choice('Music view', 'genres'), 'Genres');
    await visit(openTile, 'Genre songs', 'Genres');
    await visit(choice('Music view', 'folders'), 'Folders');
    await visit(openTile, 'Songs in Artist', 'Folders');
    await visit(() => event(klass(host, 'computer-directory-row')), 'Songs in Record', 'Folders');
    event(text(host, 'Videos 2'));
    select(host, 'Video view', 'movies');
    assert.ok(regions(host, 'Movies'));
    openCard();
    assert.ok(labelled(host, 'Movie details'));
    await visit(choice('Video view', 'shows'), 'Shows');
    await visit(openCard, 'Show episodes');
    await visit(choice('Video view', 'videos'), 'Videos');
    await visit(choice('Video view', 'folders'), 'Folders');
    await visit(openFolder, 'Films');
    await visit(clickText('Audiobooks 1'), 'Audiobooks');
    await visit(openCard, 'Book files');
    await visit(clickText('Favorites 0'), 'Favorites');
    const last = viewports();
    for (const viewport of last) event(viewport, 'scroll');
    ui.emit('mode-change', 'now-playing');
    assert.equal(host.children.length, 0);
    for (const viewport of last) assertReleased(viewport);
    assert.equal(getEventListeners(doc, 'keydown').length, 0);
    assert.equal(getEventListeners(win, 'mouseup').length, 0);
    assert.ok([...listeners.values()].every((subscribers) => subscribers.size === 0));
    for (const resources of [observers, frames, images, timers]) assert.equal(resources.size, 0);
  }
});

test('Songs keeps the latest sort and reuses it across many query changes', (t) => {
  const items = Array.from({ length: 60 }, (_, index) => audio(`Song ${index}`));
  const { host } = setup(t, { items });
  event(text(host, 'Music 60'));
  searchFor(host, 'Search music', '');
  const sort = Array.prototype.sort;
  let sorts = 0;
  Array.prototype.sort = function (...args) {
    if (this.length === items.length) sorts++;
    return sort.apply(this, args);
  };
  t.after(() => { Array.prototype.sort = sort; });
  select(host, 'Music view', 'songs');
  const header = tag(host, 'thead');
  event(text(header, 'Artist'));
  event(text(header, 'Title'));
  assert.equal(sorts, 3);
  for (let query = 0; query < 60; query++) searchFor(host, 'Search music', String(query));
  assert.equal(sorts, 3);
  Array.prototype.sort = sort;
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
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
  // No artist is named Guest, but Band 48 holds a song by Guest.
  assert.deepEqual(cardsOf(host).map((card) => card.title), ['Band 48']);
  searchFor(host, 'Search music', 'absent name');
  assert.ok(text(host, 'No matching artists.'));
  searchFor(host, 'Search music', 'band 48');
  assert.equal(cardsOf(host).length, 1);
  assert.ok(text(cardsOf(host)[0], '3 albums \u00b7 3 songs'));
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
  assert.deepEqual(songTitles(host), ['New song', 'Old song', 'Track 48']);
  event(text(host, 'Play all'));
  event(text(host, 'Shuffle'));
  assert.equal(play.mock.calls[0].arguments[0].length, 3);
  assert.deepEqual(play.mock.calls[1].arguments[2], { shuffle: true });
  searchFor(host, 'Search music', 'new song');
  assert.equal(cardsOf(host).length, 1);
  assert.equal(tableRows(host).length, 1);
  regions(host, 'Albums').scrollTop = 12;
  regions(host, 'Artist songs').scrollTop = 7;
  event(cardsOf(host)[0]);
  assert.ok(regions(host, 'Album tracks'));
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(regions(host, 'Albums').scrollTop, 12);
  assert.equal(regions(host, 'Artist songs').scrollTop, 7);
  assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'New');
  assert.equal(labelled(host, 'Search music').value, 'new song');
  event(win, 'mouseup', { button: 3 });
  assert.equal(doc.activeElement.title, 'Band 48');
  assert.equal(regions(host, 'Artists').scrollTop, 8 * 242);
  assert.equal(labelled(host, 'Search music').value, 'band');
});

test('artist songs restore a short scroll range in both layouts when returning from an album', async (t) => {
  for (const compact of [false, true]) {
    await t.test(compact ? 'compact with Back' : 'regular with Escape', (subtest) => {
      const items = Array.from({ length: 12 }, (_, index) => audio(`Song ${index}`));
      const { host, doc, app } = setup(subtest, { items }, {
        matchMedia: () => ({ matches: compact }),
      });
      app.currentItem = makeComputerItem(items[0]);
      const rowHeight = 36;
      const scrollRange = compact ? 52 : 36;
      const createElement = doc.createElement;
      doc.createElement = (tagName) => {
        const node = createElement(tagName);
        if (tagName !== 'div') return node;
        const setAttribute = node.setAttribute.bind(node);
        node.setAttribute = (name, value) => {
          setAttribute(name, value);
          if (name !== 'aria-label' || value !== 'Artist songs') return;
          let top = 0;
          Object.defineProperties(node, {
            clientHeight: { get() {
              // The regular strip takes its height from the grid space.
              const grid = klass(node.parentElement, 'computer-grid-space');
              const extraHeight = compact ? 0 : 74 - (parseInt(grid?.style.height, 10) || 0);
              return (items.length + 1) * rowHeight - scrollRange + extraHeight;
            } },
            scrollTop: {
              get: () => top,
              set(value) {
                const height = tag(node, 'tbody').children.reduce((sum, row) => sum
                  + (row.className === 'computer-spacer' ? parseInt(row.children[0].style.height, 10) : rowHeight), rowHeight);
                top = Math.max(0, Math.min(value, height - node.clientHeight));
              },
            },
          });
        };
        return node;
      };

      searchFor(host, 'Search music', '');
      select(host, 'Music view', 'artists');
      searchFor(host, 'Search music', 'artist');
      event(cardsOf(host)[0]);
      const songs = regions(host, 'Artist songs');
      songs.scrollTop = 1_000;
      assert.equal(songs.scrollTop, scrollRange);
      assert.ok(tableRows(songs).some((row) => row.getAttribute('aria-current') === 'true'));
      event(cardsOf(host)[0]);
      assert.ok(regions(host, 'Album tracks'));
      if (compact) event(text(host, 'Back'));
      else event(doc, 'keydown', { key: 'Escape' });
      assert.equal(regions(host, 'Artist songs').scrollTop, scrollRange);
      assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'Record');
    });
  }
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

test('Music folders show subfolders first and keep Back inside the panel while video folders keep breadcrumbs', (t) => {
  const folders = [...saved, { id: 'backup', path: 'E:\\Backup\\Music' }];
  const items = [
    ...Array.from({ length: 30 }, (_, i) => audio(`Track ${i}`, { rel: `Set ${i}/Track ${i}.flac` })),
    audio('Deep track', { rel: 'Set 18/Disc 2/Deep track.flac' }),
    audio('Root track', { rel: 'Root track.flac' }),
    audio('Backup track', { folder: 'backup', rel: 'Backup track.flac' }),
    video('Film'),
  ];
  const { host, doc, flushFrame, library, play } = setup(t, { items, folders });
  event(text(host, 'Music 33'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'folders');
  const roots = cardsOf(host);
  assert.equal(klass(host, 'computer-inline-header'), undefined);
  assert.deepEqual(roots.map((row) => row.title), folders.map(({ path }) => path));
  assert.notEqual(klass(roots[0], 'computer-card-title').textContent, klass(roots[1], 'computer-card-title').textContent);
  const grid = regions(host, 'Folders');
  event(roots[0]);
  assert.equal(doc.activeElement.textContent, 'Close');
  const panel = regions(host, 'Songs in Music (D:\\Music)');
  const list = regions(panel, 'Folder songs');
  list.scrollTop = 16 * 36;
  event(list, 'scroll');
  flushFrame();
  const set = tableRows(list).find((row) => row.title.endsWith('Set 18'));
  assert.ok(text(set, '2 songs'));
  set.focus();
  event(set, 'keydown', { key: 'Enter' });
  assert.equal(regions(host, 'Songs in Set 18'), panel);
  const rescan = labelled(panel, 'Rescan this folder');
  assert.equal(rescan.textContent, 'Rescan');
  assert.equal(rescan.nextElementSibling, text(panel, 'Close'));
  assert.equal(isVisible(rescan), true);
  event(rescan);
  assert.deepEqual(library.rescanFolder.mock.calls[0].arguments, ['music', 'Set 18']);
  library.change({ status: { scanning: true, phase: 'walking' } });
  assert.equal(rescan.disabled, true);
  library.change({ status: idle });
  assert.equal(rescan.disabled, false);
  const [folder, song] = tableRows(panel);
  assert.ok(folder.title.endsWith('Disc 2'));
  assert.equal(dataCells(song)[1].textContent, 'Track 18');
  assert.equal(klass(panel, 'computer-inline-header').nextElementSibling, song);
  event(text(panel, 'Play folder'));
  assert.deepEqual(play.mock.calls[0].arguments[0].map(({ id }) => id), ['Deep track', 'Track 18']);
  event(folder);
  assert.equal(dataCells(tableRows(panel)[0])[1].textContent, 'Deep track');
  event(labelled(panel, 'Back to Set 18'));
  assert.equal(doc.activeElement.title, folder.title);
  event(labelled(panel, 'Back to Music (D:\\Music)'));
  assert.equal(regions(panel, 'Folder songs').scrollTop, 16 * 36);
  assert.ok(doc.activeElement.title.endsWith('Set 18'));
  assert.equal(roots[0].getAttribute('aria-expanded'), 'true');
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(doc.activeElement, roots[0]);
  assert.equal(regions(host, 'Folders'), grid);

  event(roots[0]);
  searchFor(host, 'Search music', 'disc 2 deep');
  assert.ok(panel.hidden);
  assert.deepEqual(songTitles(host), ['Deep track']);
  searchFor(host, 'Search music', 'backup');
  assert.deepEqual(songTitles(host), ['Backup track']);
  searchFor(host, 'Search music', '');
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'folders');
  assert.equal(klass(host, 'computer-inline-header'), undefined);
  event(cardsOf(host)[0]);
  assert.equal(klass(host, 'computer-inline-header').nextElementSibling, tableRows(host)[0]);
  searchFor(host, 'Search videos', 'film');
  assert.equal(klass(host, 'computer-inline-header').nextElementSibling, tableRows(host)[0]);
  assert.equal(dataCells(tableRows(host)[0])[0].textContent, 'Film');
  event(text(host, 'Back'));
  assert.ok(doc.activeElement.title.endsWith('Films'));
});

test('Shuffle all plays the entire playable collection even with a filtered view', (t) => {
  const first = audio('First');
  const other = audio('Other', { album: 'Other album' });
  const film = video('Film');
  const book = audio('Book', { ext: 'm4b' });
  const missing = audio('Missing');
  const items = [first, other, film, book, missing, audio('Snippet', { duration: 1 }), audio('Broken', { error: 'Unreadable' })];
  const { host, play, app, emit, library } = setup(t, { items, missingFiles: new Set([missing.id]) });
  event(text(host, 'Music 4'));
  searchFor(host, 'Search music', 'First');
  const shuffle = text(host, 'Shuffle all');
  t.mock.method(Math, 'random', () => 0.99);
  function check(expected) {
    assert.ok(isVisible(shuffle));
    event(shuffle);
    const [entries, index, opts] = play.mock.calls.at(-1).arguments;
    assert.deepEqual(entries, expected);
    assert.equal(index, expected.length - 1);
    assert.deepEqual(opts, { shuffle: true });
  }
  check([first, other]);
  event(text(host, 'Videos 1'));
  check([film]);
  event(text(host, 'Audiobooks 1'));
  assert.equal(isVisible(shuffle), false);
  app.favorites = [first, film, missing].map(makeComputerItem);
  emit('favorites-change');
  event(text(host, 'Favorites 3'));
  check([first, film]);
  library.change({ items: [] });
  assert.equal(isVisible(shuffle), false);
  searchFor(host, 'Search favorites', '');
});

test('Music keeps snippets in folders and out of collections and automatic queues', async (t) => {
  const folders = [...saved, { id: 'solo', path: 'E:/Snippets' }];
  const boundary = audio('Boundary track', { rel: '01 - Boundary track.flac', duration: 2, genre: 'Rock' });
  const pending = audio('Pending track', {
    id: 'pending', rel: '02 - Pending track.flac', duration: undefined, probed: false, genre: 'Rock', has_cover: true,
  });
  const snippet = audio('Pre-gap', { id: '00', rel: '00 - (HTOA).flac', duration: 0.4, has_cover: true });
  const solo = audio('Only snippet', {
    folder: 'solo', rel: '00.flac', duration: 1.999, album: 'Ghost album',
    artist: 'Ghost artist', genre: 'Ghost genre', has_cover: true,
  });
  const items = [snippet, boundary, pending, solo];
  const loadImage = t.mock.fn(async () => {});
  const play = t.mock.fn(async () => {});
  const { host } = setup(t, { items, folders }, {
    loadImage,
    play: (entries, index, opts) => playComputerEntries(entries, index, { ...opts, play }),
  });
  event(text(host, 'Music 2'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
  const titles = () => cardsOf(host).map((card) => klass(card, 'computer-card-title').textContent);
  assert.deepEqual(titles(), ['Record']);
  event(cardsOf(host)[0]);
  const panel = klass(host, 'computer-music-panel');
  const played = () => play.mock.calls.at(-1).arguments[1].computerQueue;
  event(text(panel, 'Play'));
  assert.deepEqual(played().entries, [boundary, pending]);
  const rng = t.mock.method(Math, 'random', () => 0.99);
  event(text(panel, 'Shuffle'));
  rng.mock.restore();
  assert.deepEqual(played().entries, [pending, boundary]);

  select(host, 'Music view', 'artists');
  assert.deepEqual(titles(), ['Artist']);
  select(host, 'Music view', 'genres');
  assert.deepEqual(titles(), ['Rock']);
  select(host, 'Music view', 'songs');
  assert.deepEqual(tableRows(host).map((row) => dataCells(row)[0].textContent), ['Boundary track', 'Pending track']);

  await settle();
  loadImage.mock.resetCalls();
  select(host, 'Music view', 'folders');
  const [mixed, only] = cardsOf(host);
  assert.ok(text(mixed, '2 songs'));
  assert.ok(text(only, '1 song'));
  await settle();
  assert.deepEqual(loadImage.mock.calls.map(({ arguments: [, source] }) => source),
    ['/api/v1/computer/art/pending?folder=0']);
  event(mixed);
  const [first, second, last] = tableRows(panel);
  assert.ok(text(first, 'Boundary track'));
  assert.ok(text(second, 'Pending track'));
  assert.ok(text(last, 'Pre-gap'));
  assert.ok(text(last, '<1 s'));
  event(text(panel, 'Play folder'));
  assert.deepEqual(played().entries, [boundary, pending]);
  event(second, 'keydown', { key: 'Enter' });
  assert.deepEqual(played().entries, [boundary, pending]);
  assert.equal(played().index, 1);
  event(last, 'keydown', { key: 'Enter' });
  assert.deepEqual(played().entries, [snippet]);
  assert.equal(played().index, 0);
  event(only);
  assert.equal(text(panel, 'Play folder').disabled, true);
  event(tableRows(panel)[0], 'keydown', { key: 'Enter' });
  assert.deepEqual(played().entries, [solo]);

  searchFor(host, 'Search music', 'flac');
  assert.deepEqual(songTitles(host),
    ['Boundary track', 'Pending track', 'Pre-gap', 'Only snippet']);
  searchFor(host, 'Search music', '');
});

test('Favorites keeps direct access to snippets and omits them from play-all and shuffle', (t) => {
  const snippet = audio('Pre-gap', { duration: 0.4 });
  const track = audio('Track');
  const favorites = [snippet, track].map(makeComputerItem);
  const { host, play } = setup(t, { items: [snippet, track] }, { appState: () => ({ settings: {}, favorites }) });
  event(text(host, 'Favorites 2'));
  searchFor(host, 'Search favorites', '');
  event(text(host, 'Play all'));
  assert.deepEqual(play.mock.calls.at(-1).arguments, [[track], 0, undefined]);
  event(text(host, 'Shuffle'));
  assert.deepEqual(play.mock.calls.at(-1).arguments, [[track], 0, { shuffle: true }]);
  event(labelled(host, 'Play Pre-gap'));
  assert.deepEqual(play.mock.calls.at(-1).arguments, [[snippet], 0, undefined]);
});

test('visible folder tiles request indexed artwork and artless folders use initials', async (t) => {
  const error = 'This file could not be read.';
  const items = [
    audio('child', { rel: 'Music/c.flac', folder_art: ['Music/Folder.png'] }),
    audio('bad-song', { rel: 'Not Media/a.flac', error }),
    video('bare', { folder: 'bare', rel: 'a.mkv', error }),
    video('clip', { rel: 'Videos/a.mkv', error, folder_art: ['Videos/Folder.png'] }),
  ];
  const loadImage = t.mock.fn(async () => {});
  const folders = [{ id: 'music', path: 'D:/Generated' }, { id: 'bare', path: 'D:/Bare' }];
  const { host } = setup(t, { items, folders }, { loadImage });
  event(text(host, 'Music 2'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'folders');
  await settle();
  const sources = () => loadImage.mock.calls.map(({ arguments: [, source] }) => source);
  assert.deepEqual(sources(), ['/api/v1/computer/art/child?folder=1']);
  const card = (title) => cardsOf(host).find((tile) => text(tile, title));
  assert.ok(tag(card('Music'), 'img').classList.contains('loaded'));
  assert.equal(card('Music').classList.contains('has-error'), false);
  assert.notEqual(card('Music').title, error);
  assert.ok(klass(card('Not Media'), 'ph-initials'));
  assert.equal(card('Not Media').classList.contains('has-error'), false);

  loadImage.mock.resetCalls();
  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'folders');
  await settle();
  assert.deepEqual(sources(), ['/api/v1/computer/art/child?folder=0']);
  const bare = card('Bare');
  assert.ok(klass(bare, 'ph-initials'));
  assert.equal(children(bare).some((node) => node.tagName === 'IMG'), false);
  assert.equal(bare.classList.contains('has-error'), false);
  assert.notEqual(bare.title, error);
  assert.ok(tag(card('Generated'), 'img').classList.contains('loaded'));
});

test('folder tiles and songs headers reuse one fetch and skip subfolders without art', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  const folders = [
    { id: 'folder-covers-main', path: 'D:/Main' }, { id: 'folder-covers-films', path: 'D:/Films' },
  ];
  const items = [
    audio('song-with-folder-art', {
      folder: folders[0].id, rel: 'Plain/Sub/song.flac', folder_art: ['Plain/Folder.png'],
    }),
    audio('other-song', { folder: folders[0].id, rel: 'Plain/Sub/other.flac' }),
    ...Array.from({ length: 9 }, (_, index) => video(`film-${index}`, { folder: folders[index % 2].id })),
  ];
  const fetchImpl = t.mock.fn(async (url) => url === '/api/v1/session'
    ? Response.json({ ok: true, data: { token: 'folder-token' } })
    : new Response('picture', { headers: { 'Content-Type': 'image/jpeg' } }));
  const { host, library } = setup(t, { items, folders }, {
    loadImage(image, url, opts) {
      Object.defineProperty(image, 'src', { set(value) {
        image.setAttribute('src', value);
        image.complete = true;
        image.naturalWidth = 64;
      } });
      return loadArtworkImage(image, url, { ...opts, fetchImpl, requireConnected: false });
    },
  });
  const requests = () => fetchImpl.mock.calls.map(({ arguments: [url] }) => url).filter((url) => url.includes('/art/'));
  select(host, 'Video view', 'folders');
  event(text(host, 'Videos 9'));
  await settle();
  assert.equal(cardsOf(host).length, 2);
  assert.deepEqual(requests().sort(), [
    '/api/v1/computer/art/film-0?folder=0', '/api/v1/computer/art/film-1?folder=0',
  ]);
  event(text(host, 'Music 2'));
  select(host, 'Music view', 'folders');
  await settle();
  assert.equal(requests().length, 3);
  event(cardsOf(host).find((tile) => text(tile, 'Plain')));
  await settle();
  const panel = regions(host, 'Songs in Plain');
  assert.ok(tag(panel, 'img').classList.contains('loaded'));
  event(tableRows(panel).find((row) => row.title.endsWith('Sub')));
  await settle();
  assert.equal(tag(panel, 'img'), undefined);
  assert.equal(requests().length, 3);

  select(host, 'Music view', 'songs');
  select(host, 'Music view', 'folders');
  event(text(host, 'Videos 9'));
  await settle();
  assert.equal(requests().length, 3);
  library.change({ items: [video('early-film', { folder: folders[1].id }), ...items] });
  await settle();
  assert.equal(requests().length, 3);
  assert.ok(cardsOf(host).every((tile) => tag(tile, 'img').classList.contains('loaded')));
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
  assert.ok(text(cardsOf(host)[0], '2019 \u00b7 1 h 52 min'));
  assert.deepEqual(klass(cardsOf(host)[0], 'computer-badges').children.map((node) => node.textContent), ['4K', '10-bit', '5.1']);
  app.settings.showTechnicalDetails = true;
  emit('settings-change');
  assert.ok(text(cardsOf(host)[0], 'HEVC \u00b7 E-AC-3'));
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
  for (const value of ['1 KB', '3840 \u00d7 1600 \u00b7 4K', 'HEVC \u00b7 E-AC-3', 'eng \u00b7 E-AC-3 \u00b7 5.1',
    'Commentary \u00b7 AAC \u00b7 Stereo', 'spa', 'Film 18.en.srt', 'Films/Film 18.mkv']) {
    assert.ok(text(side, value), value);
  }
  await settle();
  assert.ok(loadImage.mock.callCount() > 0, 'the surrounding movies still load artwork');
  assert.ok(loadImage.mock.calls.every(({ arguments: [, url] }) => !url.startsWith('/api/v1/computer/art/film-18')));
  assert.ok(klass(card, 'placeholder'));
  assert.ok(klass(side, 'placeholder'));
  assert.equal(tag(card, 'img'), undefined);
  assert.equal(tag(side, 'img'), undefined);
  event(card, 'dblclick');
  event(card, 'keydown', { key: 'Enter' });
  event(text(side, 'Play from the beginning'));
  assert.deepEqual(play.mock.calls.map(({ arguments: [entries, index, options] }) =>
    [entries[index].title, options]), [
    ['Film 18', { startAt: 0 }], ['Film 18', { startAt: 0 }], ['Film 18', { startAt: 0 }],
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
  // With nothing picked, the side shows the movie overview instead of a bare hint.
  assert.ok(text(side, 'Your movies'));
  assert.ok(text(side, '42 movies'));
  assert.ok(text(side, 'Select a movie to see its details.'));
  assert.equal(text(side, 'Recently added') && klass(side, 'computer-rail-card').title, 'Film 41');
});

test('Shows search cleaned names and episode titles, and play through the following seasons', (t) => {
  const episodes = [
    video('s2', { title: 'Test Show', episode_title: '', rel: 'Test.Show.S02E01.720p.mkv', season: 2, episode: 1 }),
    video('s1e3', { title: 'Later', rel: 'Test.Show.S01E03.mkv', season: 1, episode: 3 }),
    video('s1e2', { title: 'E03 Pilot', episode_title: 'Pilot', rel: 'Test.Show.S01E02E03.Pilot.mkv', season: 1, episode: 2 }),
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
  assert.ok(text(cardsOf(host)[0], '2 seasons \u00b7 3 episodes'));
  searchFor(host, 'Search videos', 'show');
  const shows = regions(host, 'Shows');
  shows.scrollTop = 4 * 302;
  event(shows, 'scroll');
  flushFrame();
  event(cardsOf(host).find((card) => card.title === 'Test Show'));
  assert.ok(text(host, 'Season 1'));
  assert.ok(text(host, 'Season 2'));
  assert.equal(doc.activeElement.textContent, 'Back');
  const pilot = tableRows(host).find((row) => dataCells(row)[0].textContent === 'S01E02-E03');
  assert.equal(dataCells(pilot)[1].textContent, 'Pilot');
  assert.equal(dataCells(pilot)[2].textContent, '42 min');
  const untitled = tableRows(host).find((row) => dataCells(row)[0].textContent === 'S02E01');
  assert.equal(dataCells(untitled)[1].textContent, '');
  assert.ok(labelled(untitled, 'Play Test Show \u00b7 S02E01'));
  event(labelled(host, 'Play Later'));
  assert.deepEqual(play.mock.calls[0].arguments.slice(0, 2), [[episodes[2], episodes[1], episodes[0]], 1]);
  searchFor(host, 'Search videos', 'pilot');
  assert.equal(tableRows(host).length, 2, 'one season heading and one episode');
  event(labelled(host, 'Play Pilot'));
  assert.deepEqual(play.mock.calls[1].arguments.slice(0, 2), [[episodes[2], episodes[1], episodes[0]], 0]);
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
    title: 'A Book', album: 'A Book', artist: 'The Author', rel: 'Books/A Book.m4b', ext: 'm4b', composer: 'The Narrator',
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
  const badge = klass(cardsOf(host)[0].parentElement, 'computer-eq-card');
  assert.equal(badge.title, 'Pin EQ to A Book');
  event(cardsOf(host)[0]);
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.ok(text(host, 'Narrator The Narrator'));
  assert.equal(klass(klass(host, 'computer-detail-header'), 'computer-eq').title, badge.title);
  assert.deepEqual(tableRows(host).map((row) => row.children.slice(0, 3).map((cell) => cell.textContent)), [
    ['1', 'First', '0:00'], ['2', 'Second', '3:00'],
  ]);
  event(labelled(host, 'Play from start'));
  searchFor(host, 'Search audiobooks', 'second');
  assert.equal(tableRows(host).length, 1);
  event(tableRows(host)[0], 'keydown', { key: 'Enter' });
  const bookKey = '["a book","the author"]';
  assert.deepEqual(play.mock.calls[0].arguments, [[book], 0, { bookKey, startAt: 0 }]);
  assert.deepEqual(play.mock.calls[1].arguments, [[book], 0, { bookKey, startAt: 180 }]);
  event(text(host, 'Back'));
  assert.equal(doc.activeElement.title, 'A Book \u00b7 The Author');
  assert.equal(labelled(host, 'Search audiobooks').value, 'the author');
  searchFor(host, 'Search audiobooks', 'book');
  const books = regions(host, 'Audiobooks');
  books.scrollTop = 4 * 242;
  event(books, 'scroll');
  flushFrame();
  event(cardsOf(host).find((card) => text(card, 'Other Book')));
  assert.ok(regions(host, 'Book files'));
  assert.deepEqual(tableRows(host).map((row) => dataCells(row)[0].textContent), ['Part 1', 'Part 2']);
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

test('a short artist page windows one sideways row of albums and keeps 36px song rows', (t) => {
  const items = Array.from({ length: 100 }, (_, index) => audio(`Song ${index}`, {
    album: `Record ${index}`, duration: 240, year: 2021,
  }));
  const compact = { matches: true };
  const { host, doc, observers } = setup(t, { items }, {
    matchMedia(query) {
      assert.equal(query, '(height < 760px)');
      return compact;
    },
  });
  searchFor(host, 'Search music', 'artist');
  select(host, 'Music view', 'artists');
  event(cardsOf(host)[0]);
  const albums = regions(host, 'Albums');
  const row = klass(albums, 'computer-album-grid');
  assert.equal(row.style.gridTemplateColumns, '');
  assert.equal(row.style.gridAutoColumns, '170px');
  assert.ok(cardsOf(albums).length < 12);
  cardsOf(albums)[0].focus();
  event(albums, 'keydown', { key: 'ArrowRight', target: doc.activeElement });
  assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'Record 1');
  event(albums, 'keydown', { key: 'End', target: doc.activeElement });
  assert.ok(albums.scrollLeft > 0);
  assert.equal(albums.scrollTop, 0);
  assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'Record 99');
  const left = albums.scrollLeft;
  event(doc.activeElement);
  event(text(host, 'Back'));
  const restored = regions(host, 'Albums');
  assert.equal(restored.scrollLeft, left);
  assert.equal(klass(doc.activeElement, 'computer-card-title').textContent, 'Record 99');

  const css = readCssSync('src/styles/computer.css');
  assert.match(css, /\.computer-card-facts\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*white-space:\s*normal;/);
  assert.match(css, /\.computer-artist-albums\s*\{[^}]*max-height: calc\(var\(--computer-artist-card-height\) \* 2 \+ 12px\);[^}]*overflow-y: auto;/);
  assert.match(css, /@media \(height < 760px\)[\s\S]*\.computer-artist-albums \.computer-album-grid \{ grid-auto-flow: column; \}/);
  assert.match(css, /\.computer-artist-page \.computer-artist-albums \{\s*--computer-artist-card-height: 52px;\s*flex-basis: calc\(var\(--computer-artist-card-height\) \+ 8px\);/);
  const songs = regions(host, 'Artist songs');
  assert.match(css, /\.computer-table :is\(th, td\)\s*\{[^}]*height: 36px;/);
  assert.doesNotMatch(css, /@media \(height < 760px\)[\s\S]*\.computer-artist-page \.computer-table[^\n]*height:/);
  songs.clientHeight = 36 * 7; // Column header and six complete song rows.
  [...observers].find(({ node }) => node === songs).resize();
  assert.equal(tableRows(host)[5].getAttribute('aria-rowindex'), '7');
  assert.equal(tag(songs, 'tbody').children.at(-1).children[0].style.height, `${93 * 36}px`);

  compact.matches = false;
  [...observers].find(({ node }) => node === restored).resize();
  assert.match(klass(restored, 'computer-album-grid').style.gridTemplateColumns, /^repeat\(\d+, minmax\(0, 224px\)\)$/);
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
  assert.equal(dataCells(tableRows(host).at(-1))[1].textContent, 'Song 49999');
  assert.ok(tableRows(host).length < 15);
  select(host, 'Music view', 'folders');
  event(cardsOf(host)[0]);
  event(klass(host, 'computer-directory-row'));
  assert.equal(tag(host, 'table').getAttribute('aria-rowcount'), '50001');
  assert.ok(tableRows(host).length < 15);
  const folder = regions(host, 'Folder songs');
  folder.scrollTop = 1_800_000;
  event(folder, 'scroll');
  flushFrame();
  assert.equal(dataCells(tableRows(host).at(-1))[1].textContent, 'Song 49999');
  assert.ok(tableRows(host).length < 15);
  assert.ok(create.mock.callCount() < 1600);
});

test('typing five characters reuses sort orders and search keys in 50,000-file views', (t) => {
  const items = Array.from({ length: 50_000 }, (_, index) => audio(`Track ${index}`, {
    artist: 'Track Artist', album: `Record ${index % 25}`, rel: `Tracks/Track ${index}.flac`,
  }));
  const { host, library } = setup(t, { items: [] });
  event(text(host, 'Music 0'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'songs');
  library.change({ items });
  const nativeNormalize = String.prototype.normalize;
  let keyBuilds = 0;
  let sorts = 0;
  const nativeSort = Array.prototype.sort;

  function type() {
    const input = labelled(host, 'Search music');
    input.focus();
    searchFor(host, 'Search music', 't');
    keyBuilds = sorts = 0;
    for (const query of ['tr', 'tra', 'trac', 'track']) searchFor(host, 'Search music', query);
    assert.equal(sorts, 0);
    assert.equal(keyBuilds, 0);
    searchFor(host, 'Search music', '');
  }

  t.mock.method(String.prototype, 'normalize', function (...args) {
    if (this.length > 5) keyBuilds++;
    return nativeNormalize.apply(this, args);
  });
  Array.prototype.sort = function (...args) {
    sorts++;
    return nativeSort.apply(this, args);
  };
  t.after(() => { Array.prototype.sort = nativeSort; });
  type();
  select(host, 'Music view', 'artists');
  type();
  searchFor(host, 'Search music', 'artist');
  event(cardsOf(host)[0]);
  type();
  select(host, 'Music view', 'folders');
  type();
});

test('typing in All videos and Movies searches video files only', (t) => {
  const songs = Array.from({ length: 40 }, (_, index) => audio(`Unrelated song ${index}`));
  const film = { id: 'film', title: 'Film title', kind: 'video', folder: 'music', rel: 'Film.mkv' };
  const { host } = setup(t, { items: [...songs, film] });
  event(text(host, 'Videos 1'));
  const includes = String.prototype.includes;
  const matchingSongKeys = t.mock.method(String.prototype, 'includes', function (query, ...args) {
    if (query === 'film' && includes.call(this, 'unrelated song')) {
      assert.fail('typing a video search must not scan any of the music search keys');
    }
    return includes.call(this, query, ...args);
  });
  for (const view of ['videos', 'movies']) {
    select(host, 'Video view', view);
    searchFor(host, 'Search videos', 'film');
    assert.ok(text(host, 'Film title'));
    searchFor(host, 'Search videos', '');
  }
  assert.ok(matchingSongKeys.mock.callCount() > 0);
});

test('opening from Library goes directly to an album, video folder or audiobook', (t) => {
  const song = audio('Deep track', { album: 'Deep record', rel: 'Deep record/CD 1/Track.flac' });
  const video = { id: 'film', title: 'Deep film', kind: 'video', folder: 'music', rel: 'Deep folder/Film.mp4' };
  const book = audio('Deep part', { album: 'Deep book', rel: 'Books/Part.m4b', ext: 'm4b' });
  const items = [song, video, book];
  const albumPage = setup(t, { items }, { entry: song });
  assert.ok(text(albumPage.host, 'Deep record'));
  assert.ok(text(albumPage.host, 'Deep track'));
  const folderPage = setup(t, { items }, { entry: video });
  assert.ok(text(folderPage.host, 'Deep folder'));
  assert.ok(text(folderPage.host, 'Deep film'));
  event(text(folderPage.host, 'Music'));
  assert.ok(text(folderPage.host, 'Deep folder'), 'the parent breadcrumb opens the approved root');
  const bookPage = setup(t, { items }, { entry: book });
  assert.ok(text(bookPage.host, 'Deep book'));
  assert.ok(text(bookPage.host, 'Deep part'));
});

// Issue #6: "Switching between tabs always moves you to a new location when
// you return to the Computer tab to view your songs."
test('Issue #6: Songs and an artist song list keep the exact spot over repeated tab switches while tracks change', (t) => {
  const tracks = Array.from({ length: 3000 }, (_, index) => audio(`Song ${String(index).padStart(4, '0')}`, {
    artist: index < 900 ? 'Big artist' : `Artist ${index}`, album: `Album ${Math.floor(index / 12)}`,
    rel: `Album ${Math.floor(index / 12)}/${index}.flac`,
  }));
  const { host, mount, emit, app, flushFrame } = setup(t, { items: tracks });
  const firstTitle = (label) => dataCells(tableRows(regions(host, label))[0])[0].textContent;
  const tabs = ['now-playing', 'library', 'tuner', 'visualizer', 'about'];
  function visits(label, top) {
    const first = firstTitle(label);
    for (let visit = 0; visit < tabs.length; visit++) {
      emit('mode-change', tabs[visit]);
      assert.equal(host.children.length, 0);
      // The next track starts while the user is on another tab.
      app.currentItem = { id: `computer:Song ${String(visit * 400 + 7).padStart(4, '0')}` };
      app.isPlaying = true;
      mount();
      assert.equal(regions(host, label).scrollTop, top, `${label} keeps its spot after visit ${visit + 1}`);
      assert.equal(firstTitle(label), first, `${label} shows the same rows after visit ${visit + 1}`);
      emit('current-item', app.currentItem);
      emit('playing-change', true);
      flushFrame();
      assert.equal(regions(host, label).scrollTop, top, 'the playing song never pulls the list to it');
      assert.equal(firstTitle(label), first);
    }
  }

  event(text(host, `Music ${(3000).toLocaleString()}`));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'songs');
  const songsTop = 1234 * 36 + 13;
  regions(host, 'Songs').scrollTop = songsTop;
  event(regions(host, 'Songs'), 'scroll');
  flushFrame();
  assert.notEqual(firstTitle('Songs'), 'Song 0000');
  visits('Songs', songsTop);

  select(host, 'Music view', 'artists');
  searchFor(host, 'Search music', 'Big artist');
  event(cardsOf(host)[0]);
  searchFor(host, 'Search music', '');
  const artistTop = 500 * 36 + 20;
  regions(host, 'Artist songs').scrollTop = artistTop;
  event(regions(host, 'Artist songs'), 'scroll');
  flushFrame();
  visits('Artist songs', artistTop);
  // Back still returns to the Artists grid after all those visits.
  event(text(host, 'Back'));
  assert.ok(regions(host, 'Artists'));
});

test('Issue #6: Audiobooks, book chapters, Shows, video Folders and All videos keep the exact spot', (t) => {
  const books = Array.from({ length: 180 }, (_, index) => audio(`Book ${String(index).padStart(3, '0')}`, {
    album: `Book ${String(index).padStart(3, '0')}`, artist: `Author ${String(Math.floor(index / 5)).padStart(3, '0')}`,
    genre: 'Audiobook', ext: 'm4b', rel: `Book ${index}/book.m4b`, duration: 3600,
    chapters: index === 90 ? Array.from({ length: 80 }, (_, chapter) => ({
      start: chapter * 60, title: `Chapter ${String(chapter).padStart(2, '0')}`,
    })) : undefined,
  }));
  const shows = Array.from({ length: 80 }, (_, index) => video(`Show ${String(index).padStart(3, '0')}`, {
    title: `Show ${String(index).padStart(3, '0')}`, season: 1, episode: 1,
    rel: `Shows/Show ${index}/S01E01.mkv`,
  }));
  const clips = Array.from({ length: 80 }, (_, index) => video(`Clip ${String(index).padStart(3, '0')}`, {
    title: `Clip ${String(index).padStart(3, '0')}`, rel: `Folder ${String(index).padStart(3, '0')}/clip.mkv`,
  }));
  const { host, doc, mount, emit, library, flushFrame } = setup(t, { items: [...books, ...shows, ...clips] });
  const tabs = ['now-playing', 'library', 'tuner'];
  const firstTitle = (label) => {
    const area = regions(host, label);
    assert.ok(area, `${label} is on screen`);
    const cards = cardsOf(area);
    if (cards.length) return klass(cards[0], 'computer-card-title').textContent;
    const rows = tableRows(area);
    assert.ok(rows.length, `${label} has rows`);
    return dataCells(rows[0])[0].textContent;
  };
  function keep(label, top) {
    const first = firstTitle(label);
    for (const tab of tabs) {
      emit('mode-change', tab);
      assert.equal(host.children.length, 0);
      mount();
      assert.equal(regions(host, label).scrollTop, top, `${label} keeps its spot after ${tab}`);
      assert.equal(firstTitle(label), first);
    }
  }

  event(text(host, 'Audiobooks 180'));
  searchFor(host, 'Search audiobooks', '');
  select(host, 'Audiobook view', 'books');
  assert.ok(cardsOf(regions(host, 'Audiobooks')).length, 'Audiobooks cards are drawn');
  const booksTop = 11 * 242 + 37;
  regions(host, 'Audiobooks').scrollTop = booksTop;
  event(regions(host, 'Audiobooks'), 'scroll');
  flushFrame();
  keep('Audiobooks', booksTop);

  const grid = regions(host, 'Audiobooks');
  const card = cardsOf(grid)[2];
  card.focus();
  const before = klass(card, 'computer-card-title').textContent;
  event(grid, 'keydown', { key: 'ArrowDown', target: card });
  assert.notEqual(klass(doc.activeElement, 'computer-card-title')?.textContent, before);
  event(doc.activeElement);
  assert.ok(text(host, 'Back'));
  event(text(host, 'Back'));
  assert.ok(regions(host, 'Audiobooks'));

  searchFor(host, 'Search audiobooks', 'Book 090');
  event(cardsOf(host)[0]);
  const chapterTop = 20 * 36 + 13;
  regions(host, 'Chapters').scrollTop = chapterTop;
  event(regions(host, 'Chapters'), 'scroll');
  flushFrame();
  keep('Chapters', chapterTop);
  event(text(host, 'Back'));

  select(host, 'Audiobook view', 'authors');
  searchFor(host, 'Search audiobooks', '');
  const authorsTop = 3 * 242 + 40;
  regions(host, 'Authors').scrollTop = authorsTop;
  event(regions(host, 'Authors'), 'scroll');
  flushFrame();
  keep('Authors', authorsTop);

  select(host, 'Audiobook view', 'folders');
  const bookFoldersTop = 5 * 242 + 80;
  regions(host, 'Folders').scrollTop = bookFoldersTop;
  event(regions(host, 'Folders'), 'scroll');
  flushFrame();
  keep('Folders', bookFoldersTop);

  event(text(host, 'Videos 160'));
  select(host, 'Video view', 'shows');
  const showsTop = 4 * 302 + 40;
  regions(host, 'Shows').scrollTop = showsTop;
  event(regions(host, 'Shows'), 'scroll');
  flushFrame();
  keep('Shows', showsTop);

  select(host, 'Video view', 'folders');
  const videoFoldersTop = 6 * 242 + 55;
  regions(host, 'Folders').scrollTop = videoFoldersTop;
  event(regions(host, 'Folders'), 'scroll');
  flushFrame();
  keep('Folders', videoFoldersTop);

  select(host, 'Video view', 'videos');
  const videosTop = 40 * 36 + 18;
  regions(host, 'Videos').scrollTop = videosTop;
  event(regions(host, 'Videos'), 'scroll');
  flushFrame();
  keep('Videos', videosTop);

  event(text(host, 'Audiobooks 180'));
  select(host, 'Audiobook view', 'books');
  searchFor(host, 'Search audiobooks', '');
  regions(host, 'Audiobooks').scrollTop = booksTop;
  event(regions(host, 'Audiobooks'), 'scroll');
  flushFrame();
  emit('mode-change', 'library');
  library.change({ items: [...books.slice(0, 8), ...shows, ...clips] });
  mount();
  assert.ok(regions(host, 'Audiobooks'));
  assert.equal(regions(host, 'Audiobooks').scrollTop >= 0, true);
});

test('a top row half above the edge comes back at the same offset; a chosen row is pulled into view', () => {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  const viewport = doc.createElement('div');
  const list = doc.createElement('div');
  viewport.append(list);
  const keys = Array.from({ length: 100 }, (_, index) => `row ${index}`);
  const windowed = mountComputerWindow(viewport, list, {
    stride: 50, doc, win: null, makeRow: (index) => ({ node: doc.createElement('div'), key: keys[index] }),
    indexOfKey: (key) => keys.indexOf(key), placeWindow() {},
  });
  windowed.update(100, 1020);
  const anchor = windowed.captureAnchor();
  assert.deepEqual(anchor, { anchorKey: 'row 20', anchorOffset: -20, anchorExact: true });
  windowed.update(100, 0, anchor);
  assert.equal(viewport.scrollTop, 1020, 'the same offset, not the row pulled into full view');
  const chosen = windowed.captureAnchor('row 20');
  assert.deepEqual(chosen, { anchorKey: 'row 20', anchorOffset: -20 });
  windowed.update(100, 0, chosen);
  assert.equal(viewport.scrollTop, 1000, 'a chosen row is shown whole');
  windowed.destroy();
});

test('an exact spot clamps when the list shrinks, follows a column change, and destroy drops listeners', () => {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  const viewport = doc.createElement('div');
  const list = doc.createElement('div');
  viewport.append(list);
  viewport.clientHeight = 100;
  const keys = Array.from({ length: 40 }, (_, index) => `row ${index}`);
  let size = 40;
  const windowed = mountComputerWindow(viewport, list, {
    stride: 50, columnWidth: 200, columnGap: 10, doc, win: null,
    makeRow: (index) => ({ node: doc.createElement('div'), key: keys[index] }),
    indexOfKey: (key) => {
      const index = keys.indexOf(key);
      return index >= 0 && index < size ? index : -1;
    },
    placeWindow() {},
  });
  viewport.clientWidth = 430;
  windowed.update(size, 80);
  const exact = windowed.captureAnchor();
  assert.equal(exact.anchorExact, true);
  viewport.clientWidth = 210;
  windowed.update(size, 0, exact);
  const rowTop = keys.indexOf(exact.anchorKey) * 50;
  assert.equal(viewport.scrollTop, rowTop - exact.anchorOffset, 'same offset after the column count changes');

  size = 3;
  windowed.update(size, 1020, { anchorKey: 'row 20', anchorOffset: -20, anchorExact: true });
  assert.equal(viewport.scrollTop, 1020, 'a missing row keeps the saved pixel offset');
  windowed.update(size, 0, { anchorKey: 'row 2', anchorOffset: -500, anchorExact: true });
  assert.equal(viewport.scrollTop, 40, 'an exact spot past the end is clamped');

  assert.ok(getEventListeners(viewport, 'scroll').length > 0);
  assert.ok(getEventListeners(viewport, 'keydown').length > 0);
  windowed.destroy();
  assert.equal(getEventListeners(viewport, 'scroll').length, 0);
  assert.equal(getEventListeners(viewport, 'keydown').length, 0);
});

test('reopening Computer restores the artist detail search and scroll, then falls back when it is gone', (t) => {
  const tracks = Array.from({ length: 30 }, (_, index) => audio(`A song ${index}`));
  const { host, mount, emit, library } = setup(t, { items: tracks });
  event(text(host, 'Music 30'));
  select(host, 'Music view', 'artists');
  searchFor(host, 'Search music', 'artist');
  event(cardsOf(host)[0]);
  searchFor(host, 'Search music', 'song');
  regions(host, 'Artist songs').scrollTop = 300;
  emit('mode-change', 'now-playing');
  mount();
  assert.equal(regions(host, 'Artist songs').scrollTop, 300);
  assert.equal(labelled(host, 'Search music').value, 'song');
  emit('mode-change', 'now-playing');
  library.change({ items: [audio('Replacement', { artist: 'New artist' })] });
  mount();
  assert.ok(regions(host, 'Artists'));
  assert.equal(labelled(host, 'Search music').value, 'artist');
  searchFor(host, 'Search music', '');
});

test('docked video keeps a card-height viewport and room after the grid', (t) => {
  const { host } = setup(t, { items: [audio('song'), video('film')] });
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'movies');
  assert.equal(regions(host, 'Movies').style['--computer-card-height'], '310px');
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'albums');
  assert.equal(regions(host, 'Albums').style['--computer-card-height'], '230px');
  const css = readCssSync('src/styles/computer.css');
  assert.match(css, /#app\.has-video \.computer-root\s*\{[^}]*--computer-dock-clearance:/);
  assert.match(css, /\.computer-viewport:not\(\.computer-artist-albums\)\s*\{[^}]*padding-bottom: var\(--computer-clearance\);/);
  assert.match(css, /#app\.has-video \.computer-album-scroll[^\n]+\{\s*min-height: var\(--computer-card-height\);/);
});

test('split folder and artist views keep pane heights independent of video dock clearance', () => {
  const css = readCssSync('src/styles/computer.css');
  assert.match(
    css,
    /\.computer-album-page > \.computer-album-scroll:has\(~ \.computer-folder-table-scroll:not\(\[hidden\]\)\)\s*\{\s*padding-bottom: 0;\s*scroll-padding-bottom: 0;\s*\}/,
  );
  assert.match(
    css,
    /\.computer-album-page > \.computer-folder-table-scroll,\s*\.computer-artist-page > \.computer-table-scroll\s*\{\s*padding-bottom: 0;\s*\}/,
  );
  assert.match(
    css,
    /\.computer-album-page > \.computer-folder-table-scroll::after,\s*\.computer-artist-page > \.computer-table-scroll::after\s*\{\s*content: '';\s*display: block;\s*height: var\(--computer-clearance\);\s*\}/,
  );
  assert.match(
    css,
    /#app\.has-video:not\(:has\(#video-dock:is\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\)\)\) \.has-docked-rail > \.computer-results \.computer-viewport:not\(\.computer-artist-albums\)::after\s*\{\s*height: 0;\s*\}/,
  );
});

test('album cards reserve two title lines and Library uses one high-contrast starred style', () => {
  const computer = readCssSync('src/styles/computer.css');
  const library = readFileSync(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  assert.match(computer, /\.computer-card-body\s*\{[^}]*grid-template-rows: 32px 14px 26px;/);
  assert.match(computer, /\.computer-album-grid[^\n]*\.computer-card-body\s*\{[^}]*row-gap: 1px;/);
  assert.match(library, /\.card-star\.is-fav\s*\{[^}]*color: var\(--accent\);[^}]*background: var\(--bg-elev-1\);/);
});

test('short albums share duration formatting, omit varying bitrate and hide the redundant artist', (t) => {
  const items = [101, 106, 108].map((rate) => audio('Long track title ' + rate, {
    acodec: 'mp3', bitrate: rate * 1000, sample_rate: 44100, channels: 2, duration: 13,
    error: 'Tags could not be read.',
  }));
  const { host } = setup(t, { items });
  event(text(host, 'Music 3'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
  const [card] = cardsOf(host);
  assert.equal(card.title, 'Tags could not be read.');
  assert.equal(klass(card, 'computer-card-title').title, 'Record');
  assert.equal(klass(card, 'computer-card-facts').title, '3 songs \u00b7 39 s');
  event(card);
  assert.ok(text(host, '3 songs \u00b7 39 s'));
  assert.ok(text(host, 'MP3 \u00b7 44.1 kHz \u00b7 Stereo'));
  const headers = dataCells(tag(host, 'thead').children[0]);
  assert.deepEqual(headers.map((cell) => tag(cell, 'button').textContent), ['#', 'Title', 'Length']);
  assert.equal(headers[0].getAttribute('aria-label'), 'Track number');
  const row = tableRows(host)[0];
  assert.equal(row.title, 'Tags could not be read.');
  assert.equal(klass(row, 'computer-cell-wrap').title, items[0].title);
});

async function favoriteStorage(t, records, { failRead = false } = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalFetch = globalThis.fetch;
  const favorites = getState().favorites;
  const settings = getState().settings;
  const values = new Map();
  const writes = new Map();
  const server = fakeComputerStars(records);
  server.failRead = failRead;
  resetControlSession();
  globalThis.fetch = server.fetch;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      values.set(key, value);
      writes.set(key, (writes.get(key) || 0) + 1);
    },
    removeItem: (key) => values.delete(key),
  } });
  await initState();
  await loadComputerStars();
  t.after(async () => {
    await settle();
    getState().favorites = favorites;
    getState().settings = settings;
    resetControlSession();
    globalThis.fetch = originalFetch;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
    clearPersistenceFailure('computer-stars');
    clearPersistenceFailure('favorites');
  });
  return { values, writes, server };
}

function rowStar(region, title) {
  const row = tableRows(region).find((candidate) => dataCells(candidate).some((cell) => cell.textContent === title));
  const star = klass(row.children[0], 'computer-star');
  assert.equal(star.tagName, 'BUTTON');
  assert.equal(star.title, 'Favorite (F)');
  return star;
}

test('file stars work in Computer rows and cards without opening or playing them', async (t) => {
  await favoriteStorage(t);
  const song = audio('Song', { rel: 'Song.flac' });
  const film = video('Film', { ext: 'mkv' });
  const episode = video('Pilot', { rel: 'Series.S01E02.Pilot.mkv', season: 1, episode: 2 });
  const solo = audio('Solo book', { album: 'Solo book', ext: 'm4b' });
  const parts = [1, 2].map((track) => audio(`Part ${track}`, { album: 'Parts', ext: 'm4b', track }));
  const { host, doc, play } = setup(t, { items: [song, film, episode, solo, ...parts] }, { appState: getState });
  event(text(host, 'Music 1'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'songs');

  const row = tableRows(host)[0];
  const star = rowStar(host, 'Song');
  const viewport = regions(host, 'Songs');
  const pressed = (button) => button.getAttribute('aria-pressed');
  assert.equal(star.getAttribute('aria-label'), 'Add Song to favorites');
  star.focus();
  viewport.scrollTop = 6;
  assert.equal(event(star).cancelBubble, true);
  const bubbled = t.mock.fn();
  row.addEventListener('dblclick', bubbled);
  const icon = doc.createElement('svg');
  star.append(icon);
  assert.equal(event(icon, 'dblclick').cancelBubble, true);
  assert.equal(bubbled.mock.callCount(), 0);
  assert.equal(play.mock.callCount(), 0);
  event(dataCells(row)[0], 'dblclick');
  assert.equal(bubbled.mock.callCount(), 1);
  assert.equal(play.mock.callCount(), 1);
  play.mock.resetCalls();
  assert.equal(pressed(star), 'true');
  assert.equal(isFavorite('computer:Song'), true);
  assert.equal(getState().favorites[0]._extra.computer.id, 'Song');
  assert.equal(star.getAttribute('aria-label'), 'Remove Song from favorites');
  assert.equal(tableRows(host)[0], row);
  assert.equal(doc.activeElement, star);
  assert.equal(viewport.scrollTop, 6);
  assert.ok(text(host, 'Favorites 1'));
  removeFavorite('computer:Song');
  assert.equal(pressed(star), 'false');
  assert.equal(tableRows(host)[0], row);
  assert.equal(doc.activeElement, star);

  row.focus();
  doc.querySelector = (selector) => selector === 'dialog[open]' ? {} : null;
  assert.equal(event(doc, 'keydown', { key: 'F' }).defaultPrevented, false);
  doc.querySelector = () => null;
  assert.equal(event(doc, 'keydown', { key: 'F', isComposing: true }).defaultPrevented, false);
  assert.equal(event(doc, 'keydown', { key: 'F', repeat: true }).defaultPrevented, false);
  for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
    row.focus();
    event(doc, 'keydown', { key: 'F', [modifier]: true });
    assert.equal(pressed(star), 'false', modifier);
  }
  labelled(host, 'Search music').focus();
  assert.equal(event(doc, 'keydown', { key: 'F' }).defaultPrevented, false);
  row.focus();
  assert.equal(event(doc, 'keydown', { key: 'F' }).defaultPrevented, true);
  assert.equal(pressed(star), 'true');

  select(host, 'Music view', 'albums');
  event(cardsOf(host)[0]);
  assert.equal(pressed(rowStar(regions(host, 'Album tracks'), 'Song')), 'true');
  event(text(host, 'Close'));
  select(host, 'Music view', 'artists');
  event(cardsOf(host)[0]);
  const artistStar = labelled(host, 'Remove artist from favorites');
  event(artistStar);
  assert.equal(pressed(rowStar(regions(host, 'Artist songs'), 'Song')), 'false');
  event(artistStar);
  assert.equal(pressed(rowStar(regions(host, 'Artist songs'), 'Song')), 'true');

  select(host, 'Music view', 'folders');
  const rootFolder = cardsOf(host)[0];
  assert.equal(klass(rootFolder, 'computer-star'), undefined);
  event(rootFolder);
  assert.equal(pressed(rowStar(host, 'Song')), 'true');

  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'movies');
  const [movie] = cardsOf(host);
  const movieStar = cardStar(movie);
  const side = klass(host, 'computer-movie-side');
  const recent = klass(side, 'computer-rail-card');
  assert.equal(klass(recent.parentElement, 'computer-eq-card').parentElement, recent.parentElement);
  assert.equal(klass(side, 'computer-star'), undefined, 'recent tiles have no duplicate star');
  movie.focus();
  assert.equal(event(doc, 'keydown', { key: 'f' }).defaultPrevented, true);
  assert.equal(pressed(movieStar), 'true');
  assert.equal(movie.getAttribute('aria-pressed'), 'false');
  event(movieStar);
  assert.equal(pressed(movieStar), 'false');
  assert.equal(event(movieStar, 'dblclick').cancelBubble, true);
  assert.equal(movie.getAttribute('aria-pressed'), 'false');
  event(movie);
  assert.ok(text(side, 'Play from the beginning'));
  assert.equal(klass(side, 'computer-star'), undefined, 'movie details have no duplicate star');

  select(host, 'Video view', 'videos');
  event(rowStar(host, 'Film'));
  assert.equal(isFavorite('computer:Film'), true);
  select(host, 'Video view', 'shows');
  event(cardsOf(host)[0]);
  const showStar = labelled(host, 'Add show to favorites');
  const episodeStar = rowStar(host, 'Pilot');
  event(showStar);
  assert.equal(pressed(episodeStar), 'true');
  event(episodeStar);
  assert.equal(pressed(showStar), 'false');
  select(host, 'Video view', 'folders');
  event(cardsOf(host)[0]);
  searchFor(host, 'Search videos', 'Film');
  assert.equal(pressed(rowStar(host, 'Film')), 'true');

  event(text(host, 'Audiobooks 3'));
  searchFor(host, 'Search audiobooks', '');
  const soloCard = cardsOf(host).find((card) => text(card, 'Solo book'));
  const soloStar = cardStar(soloCard);
  event(soloStar);
  assert.equal(isFavorite('computer:Solo book'), true);
  event(soloCard);
  assert.equal(pressed(rowStar(host, 'Solo book')), 'true');
  event(text(host, 'Back'));
  event(cardsOf(host).find((card) => text(card, 'Parts')));
  event(rowStar(host, 'Part 2'));
  assert.equal(isFavorite('computer:Part 2'), true);
  assert.equal(play.mock.callCount(), 0);
});

test('an album star adds and removes all 200 tracks with one server call and event per action', async (t) => {
  const { writes, server } = await favoriteStorage(t);
  const tracks = Array.from({ length: 200 }, (_, index) => audio(`Track ${index + 1}`, { track: index + 1 }));
  const { host, doc } = setup(t, { items: tracks }, { appState: getState });
  event(text(host, 'Music 200'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
  event(cardsOf(host)[0]);
  const star = labelled(host, 'Add album to favorites');
  const row = tableRows(host)[0];
  const first = rowStar(host, 'Track 1');
  const change = t.mock.fn();
  t.after(subscribe('favorites-change', change));
  star.focus();
  event(star);
  assert.ok(doc.activeElement === star, 'the album star retains focus');
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.equal(event(first, 'dblclick').cancelBubble, true);
  assert.equal(first.getAttribute('aria-pressed'), 'true');
  assert.ok(tableRows(host)[0] === row, 'the first row is reused');
  assert.ok(text(host, 'Favorites 200'));
  await settle();
  assert.equal(server.requests.at(-1).add.length, 200);
  assert.equal(writes.get(STORAGE_KEYS.favorites), undefined);
  assert.equal(change.mock.callCount(), 1);
  event(star);
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  assert.equal(first.getAttribute('aria-pressed'), 'false');
  assert.ok(tableRows(host)[0] === row, 'the first row is reused');
  assert.ok(text(host, 'Favorites 0'));
  assert.equal(getState().favorites.length, 0);
  await settle();
  assert.equal(server.requests.at(-1).remove.length, 200);
  assert.equal(writes.get(STORAGE_KEYS.favorites), undefined);
  assert.equal(change.mock.callCount(), 2);
});

test('Favorites shows the same album track order before and after the star write', async (t) => {
  const { server } = await favoriteStorage(t);
  const tracks = [1, 2, 3].map((track) => audio('Track ' + track, { track }));
  const { host } = setup(t, { items: tracks }, { appState: getState });
  event(text(host, 'Music 3'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
  event(cardsOf(host)[0]);
  event(labelled(host, 'Add album to favorites'));
  event(text(host, 'Favorites 3'));
  const order = () => tableRows(host).map((row) =>
    dataCells(row).map((cell) => cell.textContent).find((label) => label.startsWith('Track ')));
  assert.deepEqual(order(), tracks.map(({ title }) => title));
  assert.deepEqual(server.requests, [{ method: 'GET' }]);
  await settle();
  assert.equal(server.requests.at(-1).method, 'POST');
  assert.deepEqual(order(), tracks.map(({ title }) => title));
});

test('Favorites uses star order, searches, queues playable files and keeps missing favorites removable', async (t) => {
  const { values, server } = await favoriteStorage(t);
  t.after(clearComputerQueue);
  const song = audio('Song');
  const film = video('Film', { ext: 'mkv' });
  const offline = audio('Drive track', { folder: 'drive', album: 'Old record', artist: 'Old artist' });
  const removed = audio('Deleted track');
  for (const entry of [song, film, offline, removed]) assert.equal(addFavorite(makeComputerItem(entry)), true);
  assert.equal(moveFavorite('computer:Song', 'top'), false);
  addFavorite({ id: 'radio:test', source: 'radio', title: 'Station', type: 'radio' });

  const play = t.mock.fn(async (_item, { computerQueue }) => setComputerQueue(computerQueue));
  const { host, doc, library } = setup(t, {
    items: [song, film, { ...offline, duration: 222, duration_estimated: true }],
    folders: [...saved, { id: 'drive', path: 'E:\\Music', available: false }],
  }, {
    appState: getState,
    play: (entries, index, opts) => playComputerEntries(entries, index, { ...opts, play, random: () => 0 }),
  });
  event(text(host, 'Favorites 4'));
  searchFor(host, 'Search favorites', '');
  const titles = () => tableRows(host).map((row) => klass(row, 'computer-cell-wrap').textContent);
  assert.deepEqual(titles(), ['Deleted track', 'Drive track', 'Film', 'Song']);
  assert.equal(tableRows(host)[0].classList.contains('has-error'), true);
  assert.ok(text(tableRows(host)[0], 'Not found'));
  assert.equal(text(tableRows(host)[1], 'Not connected').title, 'The folder is not connected.');
  assert.equal(tableRows(host)[1].title, 'The folder is not connected.');
  event(tableRows(host)[1], 'dblclick');
  assert.ok(isVisible(text(host, 'That folder is not connected.')));
  assert.equal(play.mock.callCount(), 0);
  assert.equal(dataCells(tableRows(host)[1])[1].textContent, 'Old artist');
  assert.equal(dataCells(tableRows(host)[1])[2].textContent, 'Old record');
  assert.equal(dataCells(tableRows(host)[1])[3].textContent, '~3:42');
  assert.equal(dataCells(tableRows(host)[1])[4].textContent, 'FLAC');
  assert.equal(dataCells(tableRows(host)[2])[4].textContent, 'Movie \u00b7 MKV');
  const missing = tableRows(host)[0];
  for (const activate of [
    () => event(missing, 'keydown', { key: 'Enter' }),
    () => event(missing, 'dblclick'),
    () => event(labelled(missing, 'Play Deleted track')),
  ]) {
    activate();
    const message = text(host, 'That file is no longer there.');
    assert.ok(isVisible(message));
    message.textContent = '';
    assert.equal(play.mock.callCount(), 0);
    assert.equal(computerQueueState(), null);
  }

  event(text(host, 'Play all'));
  assert.deepEqual(computerQueueState().entries, [film, song]);
  assert.equal(play.mock.calls.at(-1).arguments[0].id, 'computer:Film');
  event(tableRows(host)[2], 'dblclick');
  await moveComputerQueue(1);
  assert.equal(play.mock.calls.at(-1).arguments[0].id, 'computer:Song');
  event(tableRows(host)[3], 'keydown', { key: 'Enter' });
  assert.equal(computerQueueState().index, 1);

  const rng = t.mock.method(Math, 'random', () => 0.99);
  event(text(host, 'Shuffle'));
  rng.mock.restore();
  assert.deepEqual(computerQueueState().entries, [song, film]);
  assert.equal(computerQueueState().index, 0);
  searchFor(host, 'Search favorites', 'old artist');
  assert.deepEqual(titles(), ['Drive track']);
  assert.equal(text(host, 'Play all').disabled, true);
  assert.equal(text(host, 'Shuffle').disabled, true);
  searchFor(host, 'Search favorites', '');
  const [deletedRow, driveRow, filmRow] = tableRows(host);
  assert.equal(deletedRow.title, 'Not found');
  assert.equal(klass(deletedRow, 'computer-cell-wrap').title, 'Deleted track');
  const deletedStar = labelled(deletedRow, 'Remove Deleted track from favorites');
  const driveStar = labelled(driveRow, 'Remove Drive track from favorites');
  deletedStar.focus();
  event(deletedStar);
  assert.deepEqual(titles(), ['Drive track', 'Film', 'Song']);
  assert.ok(tableRows(host)[0] === driveRow, 'expected the same row or focused control');
  assert.ok(tableRows(host)[1] === filmRow, 'expected the same row or focused control');
  assert.ok(doc.activeElement === driveStar, 'expected the same row or focused control');
  assert.equal(filmRow.getAttribute('aria-rowindex'), '3');
  assert.ok(text(host, 'Favorites 3'));

  library.change({ items: [song, film, { ...offline, duration: 210 }], folders: [] });
  assert.equal(tableRows(host).every((row) => row.classList.contains('has-error')), true);
  assert.equal(dataCells(tableRows(host)[0])[3].textContent, '3:30');

  library.change({ items: [song, film] });
  assert.equal(dataCells(tableRows(host)[0])[3].textContent, '3:00');
  assert.ok(isVisible(text(host, 'Favorites 3')));
  const diskItems = JSON.parse(values.get(STORAGE_KEYS.favorites));
  assert.deepEqual(diskItems.map(({ id }) => id), ['radio:test']);
  await settle();
  const { snap } = server.stars.get('Drive track');
  assert.equal(snap.format, 'FLAC');
  assert.equal(snap.formatDetails, undefined);
  assert.equal(snap.title, 'Drive track');
});

test('Favorites search reuses the resolved order for 10,000 stars', async (t) => {
  const records = Array.from({ length: 10_000 }, (_, seq) => ({
    id: `song-${seq}`, seq, t: 10, snap: { title: `Song ${seq}`, kind: 'audio' },
  }));
  await favoriteStorage(t, records);
  const { host } = setup(t, {}, { appState: getState });
  event(text(host, 'Favorites 10,000'));
  searchFor(host, 'Search favorites', '');
  assert.equal(tag(host, 'table').getAttribute('aria-rowcount'), '10001');
  assert.ok(tableRows(host).length < 30);
  const sort = Array.prototype.sort;
  let sorts = 0;
  Array.prototype.sort = function (...args) { sorts++; return sort.apply(this, args); };
  try {
    for (const query of ['s', 'so', 'son', 'song', 'song 9999']) searchFor(host, 'Search favorites', query);
  } finally {
    Array.prototype.sort = sort;
  }
  assert.equal(sorts, 0);
  assert.equal(tableRows(host).length, 1);
  assert.ok(text(tableRows(host)[0], 'Song 9999'));
});

test('a cold Favorites drop resolves the captured path before starring the indexed file', async t => {
  const { server } = await favoriteStorage(t);
  const track = audio('a'.repeat(24), { rel: 'Song.flac' });
  const { host, library } = setup(t, { loaded: false }, { appState: getState });
  const gate = Promise.withResolvers();
  library.ensureComputerLibrary = () => gate.promise;
  const file = { name: 'Song.flac', pywebviewFullPath: 'D:/Music/Song.flac' };
  const dataTransfer = { files: [file], types: ['Files'] };
  event(text(host, 'Favorites 0'), 'drop', { dataTransfer });
  dataTransfer.files.length = 0;
  file.pywebviewFullPath = '';
  library.change({ loaded: true, items: [track] });
  gate.resolve();
  await settle();
  assert.ok(server.stars.has(track.id));
});

test('removing the last local favorite with the personal strip hidden focuses search', async t => {
  await favoriteStorage(t);
  const track = audio('Last');
  addFavorite(makeComputerItem(track));
  const ui = setup(t, { items: [track] }, { appState: getState });
  event(text(ui.host, 'Favorites 1'));
  searchFor(ui.host, 'Search favorites', '');
  ui.emit('mode-change', 'library');
  const { host, doc } = setup(t, { items: [track] }, { appState: getState, showPersonalStrip: false });
  const star = rowStar(host, 'Last');
  star.focus();
  event(star);
  assert.ok(doc.activeElement === labelled(host, 'Search favorites'));
});

test('Favorites moves focus to search or the chip when the focused last result is unstarred', async (t) => {
  await favoriteStorage(t);
  const item = audio('One');
  const another = audio('Two');
  addFavorite(makeComputerItem(item));
  addFavorite(makeComputerItem(another));
  const { host, doc, library } = setup(t, { items: [item, another] }, { appState: getState });
  event(text(host, 'Music 2'));
  library.refreshAvailability.mock.resetCalls();
  const chip = text(host, 'Favorites 2');
  event(chip);
  assert.equal(library.refreshAvailability.mock.callCount(), 1);
  searchFor(host, 'Search favorites', 'One');
  const one = rowStar(host, 'One');
  one.focus();
  event(one);
  assert.ok(doc.activeElement === labelled(host, 'Search favorites'), 'expected the same row or focused control');
  searchFor(host, 'Search favorites', '');
  const two = rowStar(host, 'Two');
  two.focus();
  event(two);
  assert.ok(doc.activeElement === chip, 'expected the same row or focused control');
  assert.equal(chip.textContent, 'Favorites 0');
});

test('Favorites shows failed loads, retries on reopen, and loads before a file star toggle', async (t) => {
  const song = audio('Already starred', { rel: 'Song.flac' });
  const { server } = await favoriteStorage(t, [
    { id: song.id, t: 1, seq: 1, snap: { kind: 'audio', title: song.title } },
  ], { failRead: true });
  const { host, mount, emit } = setup(t, { items: [song] }, { appState: getState });
  event(text(host, 'Favorites 0'));
  await settle();
  assert.ok(isVisible(text(host, 'Starred files could not be loaded.')));
  const retry = children(host).find((node) => node.textContent === 'Retry' && isVisible(node));
  assert.ok(retry);
  const attempts = server.requests.length;
  event(retry);
  await settle();
  assert.equal(server.requests.length, attempts + 1);

  emit('mode-change', 'library');
  mount();
  await settle();
  assert.equal(server.requests.length, attempts + 2);
  assert.ok(isVisible(text(host, 'Starred files could not be loaded.')));
  event(text(host, 'Music 1'));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'songs');
  server.failRead = false;
  event(rowStar(host, song.title));
  await settle();
  assert.deepEqual(server.requests.slice(-2), [
    { method: 'GET' }, { method: 'POST', add: [], remove: [song.id] },
  ]);
  assert.equal(rowStar(host, song.title).getAttribute('aria-pressed'), 'false');
});

test('Issue 6: Favorites Shuffle leaves audiobooks out, and a lone audiobook cannot be shuffled', async (t) => {
  await favoriteStorage(t);
  t.after(clearComputerQueue);
  const song = audio('Song');
  const other = audio('Other');
  const book = audio('Book part', { ext: 'm4b', rel: 'Books/Book part.m4b', album: 'A Book', genre: 'Audiobook' });
  for (const entry of [song, other, book]) assert.equal(addFavorite(makeComputerItem(entry)), true);
  const play = t.mock.fn(async (_item, { computerQueue }) => setComputerQueue(computerQueue));
  const { host } = setup(t, { items: [song, other, book] }, {
    appState: getState,
    play: (entries, index, opts) => playComputerEntries(entries, index, { ...opts, play, random: () => 0 }),
  });
  event(text(host, 'Favorites 3'));
  try {
    searchFor(host, 'Search favorites', '');
    event(text(host, 'Shuffle'));
    assert.equal(computerQueueState().entries.length, 2);
    assert.equal(computerQueueState().entries.includes(book), false);
    assert.equal(computerQueueState().shuffled, true);
    searchFor(host, 'Search favorites', 'Book part');
    assert.equal(text(host, 'Play all').disabled, false);
    assert.equal(text(host, 'Shuffle').disabled, true);
  } finally {
    // The Computer tab remembers its view and search across mounts.
    searchFor(host, 'Search favorites', '');
    event(text(host, 'Music 2'));
  }
});

test('Music Folders omits empty root folders, unwraps a single root into subfolders, and empty Favorites hides Play all and Shuffle', (t) => {
  const song1 = audio('Track One', { folder: 'music-root', rel: 'Band A/Album 1/Track One.flac', has_cover: true });
  const song2 = audio('Track Two', { folder: 'music-root', rel: 'Band B/Album 2/Track Two.flac', has_cover: true });
  const clip = video('Film One', { folder: 'video-root', rel: 'Film One.mkv' });
  const { host } = setup(t, {
    folders: [
      { id: 'music-root', path: 'D:\\Music', available: true },
      { id: 'video-root', path: 'D:\\Movies', available: true },
      { id: 'empty-root', path: 'D:\\Empty', available: true },
    ],
    items: [song1, song2, clip],
  }, { appState: () => ({ settings: {}, favorites: [] }) });

  event(text(host, 'Music 2'));
  select(host, 'Music view', 'folders');
  const musicTiles = cardsOf(host).map((card) => klass(card, 'computer-card-title').textContent);
  assert.deepEqual(musicTiles, ['Band A', 'Band B']);
  assert.equal(text(host, '0 songs'), undefined);
  // Clicking an artist subfolder opens its albums and songs on the right side.
  event(cardsOf(host)[0]);
  const panel = regions(host, 'Songs in Band A');
  assert.ok(panel);
  const hero = klass(panel, 'computer-album-hero');
  assert.equal(hero.dataset.eqDropZone, 'true');
  assert.equal(klass(hero, 'computer-eq').title, 'Pin EQ to Band A');
  const albumRow = tableRows(panel).find((row) => row.title.endsWith('Album 1'));
  assert.ok(albumRow);
  event(albumRow);
  assert.equal(dataCells(tableRows(panel)[0])[1].textContent, 'Track One');

  event(text(host, 'Favorites 0'));
  assert.equal(isVisible(text(host, 'Play all')), false);
  assert.equal(isVisible(text(host, 'Shuffle')), false);
});

test('clicking an already-playing album keeps its sidebar open without restarting track 1, and dropdown remembers Folder view', (t) => {
  const track1 = audio('Song 1', { album: 'Active Record', rel: 'Active Record/01.flac' });
  const track2 = audio('Song 2', { album: 'Active Record', rel: 'Active Record/02.flac' });
  const other = audio('Other 1', { album: 'Other Record', rel: 'Other Record/01.flac' });
  const { host, app, play } = setup(t, { items: [track1, track2, other] });
  event(text(host, 'Music 3'));
  select(host, 'Music view', 'albums');

  const panel = klass(host, 'computer-music-panel');
  const activeCard = cardsOf(host).find((c) => klass(c, 'computer-card-title').textContent === 'Active Record');
  // Open Active Record's sidebar and simulate track 2 currently playing.
  event(activeCard, 'click', { detail: 1 });
  assert.equal(panel.hidden, false);
  app.currentItem = { id: `computer:${track2.id}` };

  // Clicking or double-clicking the already-playing album must keep the sidebar open and NOT restart track 1.
  event(activeCard, 'mousedown', { button: 0, detail: 1 });
  event(activeCard, 'click', { detail: 1 });
  assert.equal(panel.hidden, false);
  event(activeCard, 'mousedown', { button: 0, detail: 2 });
  event(activeCard, 'click', { detail: 2 });
  event(activeCard, 'dblclick');
  assert.equal(panel.hidden, false);
  assert.equal(play.mock.callCount(), 0);

  // Saved computerMusicView setting restores Folder view on remount.
  const folderUi = setup(t, { items: [track1, track2, other] }, {
    appState: () => ({ settings: { computerMusicView: 'folders' }, favorites: [] }),
  });
  assert.equal(labelled(folderUi.host, 'Music view').value, 'folders');
});

test('returning to Computer Music Folders from Now Playing anchors the playing folder instead of dropping down rows', (t) => {
  const items = Array.from({ length: 80 }, (_, index) => {
    const folder = `Band ${String(index).padStart(2, '0')}`;
    return audio(`Song ${index}`, { album: folder, rel: `${folder}/01.flac` });
  });
  const { host, mount, emit, flushFrame } = setup(t, { items });
  event(text(host, 'Music 80'));
  select(host, 'Music view', 'folders');

  const layout = klass(host, 'computer-results-layout');
  const grid = regions(host, 'Folders');
  // Scroll so Band 18 (row 3 in 5 cols) is near the top of the viewport.
  grid.scrollTop = 3 * 242 - 40;
  event(grid, 'scroll');
  flushFrame();
  const band18 = cardsOf(grid).find((c) => klass(c, 'computer-card-title').textContent === 'Band 18');
  assert.ok(band18, 'Band 18 should be rendered at row 3 in 5-column layout');

  // The floating panel opens over the grid without moving it.
  event(band18, 'click', { detail: 1 });
  assert.equal(klass(host, 'computer-music-panel').hidden, false);
  assert.equal(layout.classList.contains('has-music-panel'), true);
  assert.equal(grid.scrollTop, 3 * 242 - 40);

  // Switch away to Now Playing and return to Computer.
  emit('mode-change', 'now-playing');
  assert.equal(host.children.length, 0);
  mount();

  const restoredGrid = regions(host, 'Folders');
  assert.equal(restoredGrid.scrollTop, 3 * 242 - 40, 'Band 18 must return to its exact scroll position');
  const restoredBand18 = cardsOf(restoredGrid).find((c) => klass(c, 'computer-card-title').textContent === 'Band 18');
  assert.ok(restoredBand18, 'Band 18 must remain visible in the viewport on return');
  const panel = klass(host, 'computer-music-panel');
  assert.equal(panel.hidden, false, 'the open folder panel comes back');
  assert.equal(regions(host, 'Songs in Band 18'), panel);
  assert.equal(restoredBand18.getAttribute('aria-expanded'), 'true');
  assert.equal(klass(host, 'computer-results-layout').classList.contains('has-music-panel'), true);

  // Close forgets it: the next return keeps the panel shut.
  event(text(panel, 'Close'));
  assert.ok(panel.hidden);
  emit('mode-change', 'now-playing');
  mount();
  assert.ok(klass(host, 'computer-music-panel').hidden);
  assert.equal(regions(host, 'Folders').scrollTop, 3 * 242 - 40);
});

test('a folder panel drilled into a subfolder comes back at the same subfolder after a tab switch', (t) => {
  const items = [
    audio('Top song', { album: 'Band', rel: 'Band/01.flac' }),
    audio('Live one', { album: 'Band live', rel: 'Band/Live/01.flac' }),
    audio('Live two', { album: 'Band live', rel: 'Band/Live/02.flac' }),
    audio('Other song', { album: 'Other', rel: 'Other/01.flac' }),
  ];
  const { host, doc, mount, emit } = setup(t, { items });
  event(text(host, 'Music 4'));
  select(host, 'Music view', 'folders');
  const band = cardsOf(host).find((c) => klass(c, 'computer-card-title').textContent === 'Band');
  event(band, 'click', { detail: 1 });
  const panel = klass(host, 'computer-music-panel');
  const live = tableRows(panel).find((row) => text(row, 'Live'));
  assert.ok(live, 'the Live subfolder is listed in the panel');
  event(live, 'keydown', { key: 'Enter' });
  assert.equal(regions(host, 'Songs in Live'), panel);
  const backButton = children(panel).find((node) => node.getAttribute?.('aria-label') === 'Back to Band');
  assert.ok(backButton && !backButton.hidden);

  emit('mode-change', 'now-playing');
  mount();
  const restored = klass(host, 'computer-music-panel');
  assert.equal(restored.hidden, false);
  assert.equal(regions(host, 'Songs in Live'), restored);
  const restoredRows = tableRows(restored);
  assert.equal(restoredRows.length, 2);
  assert.ok(text(restoredRows[0], 'Live one'));
  assert.ok(text(restoredRows[1], 'Live two'));
  const restoredBack = children(restored).find((node) => node.getAttribute?.('aria-label') === 'Back to Band');
  assert.ok(restoredBack && !restoredBack.hidden);
  event(restoredBack);
  assert.equal(regions(host, 'Songs in Band'), restored);
  assert.ok(restoredBack.hidden);

  doc.body.focus();
  assert.ok(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented);
  assert.ok(restored.hidden);
  emit('mode-change', 'now-playing');
  mount();
  assert.ok(klass(host, 'computer-music-panel').hidden);
});

test('single-clicking a Computer album track row plays immediately without restarting on double-click or star click', async (t) => {
  await favoriteStorage(t);
  const items = [
    audio('Fortunate Son', { album: 'Greatest Hits', artist: 'CCR', track: 1 }),
    audio('Come Together', { album: 'Greatest Hits', artist: 'Beatles', track: 2 }),
  ];
  const { host, play } = setup(t, { items }, { appState: getState });
  event(text(host, 'Music 2'));
  select(host, 'Music view', 'albums');
  const [card] = cardsOf(host);
  event(card, 'click', { detail: 1 });
  const rows = tableRows(host);
  assert.equal(rows.length, 2);

  // Single click on row 2 plays immediately at index 1.
  event(rows[1], 'click', { detail: 1 });
  assert.equal(play.mock.callCount(), 1);
  assert.equal(play.mock.calls[0].arguments[1], 1);

  // Rapid second click + dblclick from an accidental double-click must not restart the track.
  event(rows[1], 'click', { detail: 2 });
  event(rows[1], 'dblclick');
  assert.equal(play.mock.callCount(), 1);

  // Clicking the star button inside row 1 toggles favorite without starting playback.
  const starButton = rowStar(host, 'Fortunate Son');
  assert.ok(starButton, 'track row should have a star button');
  assert.equal(event(starButton, 'click', { detail: 1 }).cancelBubble, true);
  // Even if a click from a child button reached the row listener, it must be ignored.
  event(rows[0], 'click', { detail: 1, target: starButton });
  assert.equal(play.mock.callCount(), 1);
  assert.equal(isFavorite('computer:Fortunate Son'), true);

  // Single click on row 1 plays track 0.
  event(rows[0], 'click', { detail: 1 });
  assert.equal(play.mock.callCount(), 2);
  assert.equal(play.mock.calls[1].arguments[1], 0);
});

test('Computer keeps Favorites visible across changes to the local star count', async (t) => {
  await favoriteStorage(t);
  const items = [audio('Solo Track', { album: 'Only Album', artist: 'Artist', track: 1 })];
  const { host } = setup(t, { items }, { appState: getState });
  const favChip = text(host, 'Favorites 0');
  assert.ok(favChip);
  assert.ok(isVisible(favChip));

  event(text(host, 'Music 1'));
  select(host, 'Music view', 'songs');
  const star = rowStar(host, 'Solo Track');
  event(star, 'click', { detail: 1 });
  assert.equal(favChip.textContent, 'Favorites 1');
  assert.equal(isVisible(favChip), true, 'Favorites chip should appear once count >= 1');

  event(star, 'click', { detail: 1 });
  assert.equal(favChip.textContent, 'Favorites 0');
  assert.ok(isVisible(favChip));
});

test('refreshing a drilled-in folder panel keeps focus on the Back button even when moving the header blurs it', (t) => {
  const items = [
    audio('Top song', { album: 'Band', rel: 'Band/01.flac' }),
    audio('Live one', { album: 'Band live', rel: 'Band/Live/01.flac' }),
  ];
  const { host, doc, library } = setup(t, { items });
  event(text(host, 'Music 2'));
  select(host, 'Music view', 'folders');
  const band = cardsOf(host).find((c) => klass(c, 'computer-card-title').textContent === 'Band');
  event(band, 'click', { detail: 1 });
  const panel = klass(host, 'computer-music-panel');
  const live = tableRows(panel).find((row) => text(row, 'Live'));
  event(live, 'keydown', { key: 'Enter' });
  const backButton = labelled(panel, 'Back to Band');
  assert.ok(backButton && !backButton.hidden);
  backButton.focus();
  assert.equal(doc.activeElement, backButton);

  library.change({
    revision: 2,
    items: [
      ...items,
      audio('Live two', { album: 'Band live', rel: 'Band/Live/02.flac' }),
    ],
  });
  assert.equal(doc.activeElement, backButton, 'library refresh preserves Back button focus');
  assert.equal(klass(panel, 'computer-album-hero').contains(klass(panel, 'computer-music-panel-header')), true);
});

// Book page, audiobook views and the floating Folders panel.

function bookStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return values;
}

function eqBrowser(t, items) {
  bookStorage(t);
  const { host, doc, win } = setup(t, { items });
  const previous = globalThis.document;
  doc.documentElement = doc.createElement('html');
  doc.defaultView = win;
  globalThis.document = doc;
  t.after(() => {
    win.dispatchEvent(new Event('blur'));
    closeEqQuickMenu();
    globalThis.document = previous;
  });
  doc.getElementById = id => children(doc.body).find(node => node.id === id);
  doc.querySelectorAll = selector => children(host).filter(node => node.className?.split(' ').includes(selector.slice(1)));
  return { host, menu: () => doc.body.children.findLast(node => node.dataset.eqQuickMenu) };
}

function dragEq(zone, child, preset = 'rock') {
  assert.equal(zone.dataset.eqDropZone, 'true');
  const menu = openEqQuickMenu(zone.ownerDocument.createElement('button'));
  const source = children(menu).find(button => button.dataset.eqQuickPreset === preset);
  event(source, 'dragstart');
  for (const name of ['dragenter', 'dragover', 'drop']) {
    const dataTransfer = {};
    const evt = event(child, name, { dataTransfer, bubbles: true });
    assert.ok(evt.defaultPrevented, name);
    if (name !== 'drop') {
      assert.equal(dataTransfer.dropEffect, 'copy');
      assert.ok(zone.classList.contains('is-eq-drop-target'));
    }
  }
  assert.equal(zone.classList.contains('is-eq-drop-target'), false);
}

for (const [view, kind, label] of [['authors', 'author', 'Writer'], ['genres', 'genre', 'Mystery']]) {
  test('Audiobook ' + kind + ' cards and pages pin, clear and inherit from the section', t => {
    const { host, menu } = eqBrowser(t, [audio('Book', { ext: 'm4b', artist: 'Writer', genre: 'Mystery', album: 'Book' })]);
    const id = 'computer:group:audiobooks:' + kind + ':' + label.toLowerCase();
    event(text(host, 'Audiobooks 1'));
    select(host, 'Audiobook view', view);
    const card = cardsOf(host)[0];
    const badge = klass(card.parentElement, 'computer-eq-card');
    assignComputerPins(['computer:section:audiobooks'], 'jazz');
    assert.ok(badge.classList.contains('is-inherited'));
    dragEq(card.parentElement, card);
    assert.equal(loadComputerEqPins()[id], 'rock');
    assert.ok(badge.classList.contains('is-pinned'));
    event(card);
    const header = klass(host, 'computer-detail-header');
    const button = klass(header, 'computer-eq');
    assert.ok(button.classList.contains('is-pinned'));
    const book = cardsOf(host)[0];
    const bookBadge = klass(book.parentElement, 'computer-eq-card');
    assert.ok(bookBadge.title.includes('from ' + label));
    event(button);
    event(text(menu(), 'Clear EQ pin'));
    assert.ok(button.classList.contains('is-inherited'));
    assert.match(bookBadge.title, /All Audiobooks/);
    event(button);
    event(children(menu()).find(node => node.dataset.eqQuickPreset === 'night'));
    assert.equal(loadComputerEqPins()[id], 'night');
    dragEq(header, text(header, 'Back'), 'vocal');
    assert.equal(loadComputerEqPins()[id], 'vocal');
    event(book);
    const bookHeader = klass(host, 'computer-detail-header');
    const bookRegion = bookHeader.parentElement;
    const media = text(bookHeader, 'Media');
    const transfer = { types: ['application/x-worldmedia-eq-preset'] };
    for (const name of ['dragover', 'drop']) {
      assert.equal(event(media, name, { dataTransfer: transfer }).defaultPrevented, false);
    }
    for (const type of ['dragenter', 'dragover']) {
      const dataTransfer = { types: ['Files'] };
      assert.ok(event(media, type, { dataTransfer, bubbles: true }).defaultPrevented);
      assert.equal(dataTransfer.dropEffect, 'copy');
      assert.equal(bookRegion.classList.contains('is-eq-drop-target'), false);
    }
    for (const child of [text(bookHeader, 'Back'), labelled(bookHeader, 'Play from start'), text(bookHeader, 'Notes'), media]) {
      dragEq(bookRegion, child);
      assert.ok(klass(bookHeader, 'computer-eq').classList.contains('is-pinned'));
    }
    const hero = klass(host, 'computer-book-hero');
    dragEq(bookRegion, text(hero, 'Book'), 'jazz');
    assert.equal(klass(bookHeader, 'computer-eq').title, 'EQ: Jazz (right-click to clear)');
    assert.equal(loadComputerEqPins()[id], 'vocal');
  });
}

for (const [view, kind, label] of [['artists', 'artist', 'Band'], ['genres', 'genre', 'Folk']]) {
  test('Music ' + kind + ' cards, panel heroes, search results and full pages share one EQ pin', t => {
    const { host } = eqBrowser(t, [audio('Track', { artist: 'Band', genre: 'Folk' })]);
    const id = 'computer:group:music:' + kind + ':' + label.toLowerCase();
    event(text(host, 'Music 1'));
    searchFor(host, 'Search music', '');
    select(host, 'Music view', view);
    const card = cardsOf(host)[0];
    dragEq(card.parentElement, card);
    assert.equal(loadComputerEqPins()[id], 'rock');
    event(card);
    const hero = klass(klass(host, 'computer-music-panel'), 'computer-album-hero');
    const button = klass(klass(hero, 'computer-album-actions'), 'computer-eq');
    assert.ok(button.classList.contains('is-pinned'));
    dragEq(hero, button, 'vocal');
    assert.equal(loadComputerEqPins()[id], 'vocal');
    searchFor(host, 'Search music', label);
    const result = kind === 'genre' ? tableRows(host)[0] : cardsOf(host)[0].parentElement;
    assert.ok(klass(result, 'computer-eq').classList.contains('is-pinned'));
    dragEq(result, text(result, label), 'jazz');
    assert.equal(loadComputerEqPins()[id], 'jazz');
    event(kind === 'genre' ? result : cardsOf(host)[0]);
    const header = klass(host, 'computer-detail-header');
    assert.equal(klass(header, 'computer-eq').title, 'EQ: Jazz (right-click to clear)');
    dragEq(header, text(header, 'Back'), 'night');
    assert.equal(loadComputerEqPins()[id], 'night');
  });
}

test('album Back and hero share a drop region, leaving track pins independent', async t => {
  const { mountAlbumPage } = await import('../src/modes/computer-albums.js');
  const { albumsOf } = await import('../src/lib/computer-catalog.js');
  const track = audio('Track');
  const [album] = albumsOf([track]);
  const { host } = eqBrowser(t, []);
  let backClicks = 0;
  const screen = mountAlbumPage(host, album, {
    onBack: () => { backClicks++; }, onPlay() {}, currentId: () => null, technical: () => false,
  });
  t.after(() => screen.destroy());
  const back = klass(host, 'computer-album-back');
  const region = back.parentElement;
  const hero = klass(region, 'computer-album-hero');
  dragEq(region, back);
  assert.equal(klass(hero, 'computer-eq').title, 'EQ: Rock (right-click to clear)');
  dragEq(region, text(hero, 'Play'), 'night');
  assert.equal(klass(hero, 'computer-eq').title, 'EQ: Night (right-click to clear)');
  const rowEq = klass(screen.viewport, 'computer-eq');
  const row = rowEq.parentElement.parentElement;
  dragEq(row, rowEq, 'jazz');
  assert.equal(loadComputerEqPins()['computer:Track'], 'jazz');
  assert.equal(klass(hero, 'computer-eq').title, 'EQ: Night (right-click to clear)');
  event(back);
  assert.equal(backClicks, 1);
});

const cardTitles = (host) => cardsOf(host).map((card) => klass(card, 'computer-card-title').textContent);
const bookmarkChips = (host) => klass(host, 'computer-book-bookmarks').children;
const chipTime = (chip) => klass(chip, 'computer-book-bookmark-time').textContent;

test('Book page resumes, plays from the start, shows progress and keeps live manual bookmarks', (t) => {
  bookStorage(t);
  const book = audio('book', {
    title: 'A Book', album: 'A Book', artist: 'The Author', rel: 'Books/A Book.m4b', ext: 'm4b',
    duration: 29520, chapters: [{ start: 180, title: 'Second' }, { start: 0, title: 'First' }],
  });
  const bookKey = '["a book","the author"]';
  let live = null;
  const seekTo = t.mock.fn(() => true);
  const { host, doc, play, app, emit } = setup(t, { items: [book] }, { playbackPosition: () => live, seekTo });
  event(text(host, 'Audiobooks 1'));
  select(host, 'Audiobook view', 'books');
  event(cardsOf(host)[0]);

  // Nothing heard yet: compact Play icon in header, Resume hidden until progress exists.
  const playButton = klass(host, 'computer-book-play');
  const fromStart = labelled(host, 'Play from start');
  const extrasBtn = klass(host, 'computer-book-extras-btn');
  const marksRow = klass(host, 'computer-book-marks-row');
  const add = klass(host, 'computer-book-add-bookmark');
  assert.equal(isVisible(playButton), false);
  assert.equal(playButton.parentElement, marksRow);
  assert.equal(isVisible(fromStart), true);
  assert.equal(fromStart.title, 'Play from start');
  assert.equal(fromStart.getAttribute('aria-label'), 'Play from start');
  assert.equal(extrasBtn.textContent, 'Media');
  assert.equal(isVisible(klass(host, 'computer-book-progress-row')), false);
  assert.equal(isVisible(klass(host, 'computer-book-bookmarks')), false);
  assert.equal(add.disabled, true);
  assert.equal(add.title, 'Play this book to add a bookmark');

  // A saved spot one hour in updates the page without a reload.
  rememberPartResume(`computer:book:${bookKey}`, 'computer:book', 3_600, partResumeGeneration());
  assert.equal(isVisible(playButton), true);
  assert.equal(playButton.textContent, 'Resume 1:00:00');
  assert.equal(playButton.title, 'Resume from Second');
  assert.ok(isVisible(fromStart));
  assert.ok(isVisible(klass(host, 'computer-book-progress-row')));
  assert.equal(klass(host, 'computer-book-progress-text').textContent, '12% - 7 h 12 min left');
  assert.equal(klass(host, 'computer-book-progress').getAttribute('aria-valuenow'), '12');
  assert.equal(klass(host, 'computer-book-progress-fill').style.width, '12.20%');
  assert.equal(add.disabled, false);
  assert.equal(add.title, 'Bookmark 1:00:00');

  event(playButton);
  event(fromStart);
  assert.deepEqual(play.mock.calls[0].arguments, [[book], 0, { bookKey }]);
  assert.deepEqual(play.mock.calls[1].arguments, [[book], 0, { bookKey, startAt: 0 }]);

  // While THIS book is actively playing, Resume hides so it does not tick in place.
  app.currentItem = { id: 'computer:book' };
  app.isPlaying = true;
  emit('current-item');
  emit('playing-change', true);
  assert.equal(isVisible(playButton), false);
  assert.equal(isVisible(fromStart), true);
  // Pausing or stopping brings Resume back beside + Bookmark.
  app.isPlaying = false;
  emit('playing-change', false);
  assert.equal(isVisible(playButton), true);
  assert.equal(playButton.textContent, 'Resume 1:00:00');
  // Another playing item does not hide this book's Resume button.
  app.currentItem = { id: 'computer:other' };
  app.isPlaying = true;
  emit('current-item');
  emit('playing-change', true);
  assert.equal(isVisible(playButton), true);
  app.currentItem = null;
  app.isPlaying = false;
  emit('current-item');
  emit('playing-change', false);

  // Not playing: + Bookmark uses the saved spot and its chapter.
  event(add);
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:00:00']);
  const saved = klass(bookmarkChips(host)[0], 'computer-book-bookmark');
  assert.equal(saved.getAttribute('aria-label'), 'Go to bookmark 1:00:00, Second');
  assert.equal(saved.title, 'Second - 1:00:00');

  // Playing: the live position and chapter win over the saved spot.
  live = { itemId: 'computer:book', position: 100.4, duration: 29520, bookKey };
  emit('current-item');
  assert.equal(add.title, 'Bookmark 1:40');
  event(add);
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:40', '1:00:00']);
  assert.equal(klass(bookmarkChips(host)[0], 'computer-book-bookmark').getAttribute('aria-label'), 'Go to bookmark 1:40, First');
  event(add);
  assert.equal(bookmarkChips(host).length, 2, 'the same spot twice is one bookmark');

  // Another file plays: the bookmark starts the book there.
  event(klass(bookmarkChips(host)[1], 'computer-book-bookmark'));
  assert.deepEqual(play.mock.calls[2].arguments, [[book], 0, { bookKey, startAt: 3_600 }]);
  // This book's file plays: the bookmark seeks in place.
  app.currentItem = { id: 'computer:book' };
  event(klass(bookmarkChips(host)[0], 'computer-book-bookmark'));
  assert.deepEqual(seekTo.mock.calls.map((call) => call.arguments), [[100]]);
  assert.equal(play.mock.callCount(), 3);
  // If the seek fails the book plays from the bookmark instead.
  seekTo.mock.mockImplementation(() => false);
  event(klass(bookmarkChips(host)[0], 'computer-book-bookmark'));
  assert.deepEqual(play.mock.calls[3].arguments, [[book], 0, { bookKey, startAt: 100 }]);

  // Remove, then Undo.
  event(labelled(host, 'Remove bookmark at 1:40'));
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:00:00']);
  const status = klass(host, 'computer-book-bookmark-status');
  assert.equal(status.children[0].textContent, 'Bookmark removed');
  assert.equal(doc.activeElement.textContent, 'Undo');
  event(doc.activeElement);
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:40', '1:00:00']);
  assert.equal(status.children.length, 0);
  assert.equal(doc.activeElement.getAttribute('aria-label'), 'Go to bookmark 1:40, First', 'Undo focuses the restored bookmark');

  // The removed message and its Undo clear themselves after 6 s.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  event(labelled(host, 'Remove bookmark at 1:00:00'));
  assert.equal(status.children[0].textContent, 'Bookmark removed');
  t.mock.timers.tick(5_999);
  assert.equal(status.children.length, 2);
  t.mock.timers.tick(1);
  assert.equal(status.children.length, 0);
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:40']);

  // The cards show the saved progress as a strip on the cover.
  event(text(host, 'Back'));
  assert.equal(klass(cardsOf(host)[0], 'computer-card-progress-fill').style.width, '12.20%');
});

test('Book page Undo says so when the removed bookmark cannot be saved back', (t) => {
  bookStorage(t);
  const book = audio('solo', { album: 'Solo Book', artist: 'Writer', genre: 'Audiobook', duration: 4_000 });
  assert.ok(addBookBookmark('["solo book","writer"]', { fileId: 'computer:solo', position: 100 }));
  const { host, doc } = setup(t, { items: [book] });
  event(text(host, 'Audiobooks 1'));
  select(host, 'Audiobook view', 'books');
  event(cardsOf(host)[0]);
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['1:40']);
  event(labelled(host, 'Remove bookmark at 1:40'));
  const status = klass(host, 'computer-book-bookmark-status');
  assert.equal(status.children[0].textContent, 'Bookmark removed');
  const storage = globalThis.localStorage;
  const setItem = storage.setItem;
  storage.setItem = () => { throw new Error('storage full'); };
  try {
    event(doc.activeElement);
  } finally {
    storage.setItem = setItem;
  }
  assert.equal(status.children.length, 1);
  assert.equal(status.children[0].textContent, 'Bookmark could not be restored.');
  assert.equal(bookmarkChips(host).length, 0);
});

test('a Book page stops listening for bookmark and resume changes when it closes', (t) => {
  bookStorage(t);
  const book = audio('solo', { album: 'Solo Book', artist: 'Writer', genre: 'Audiobook', duration: 4_000 });
  const { host } = setup(t, { items: [book] });
  event(text(host, 'Audiobooks 1'));
  select(host, 'Audiobook view', 'books');
  event(cardsOf(host)[0]);
  const playButton = klass(host, 'computer-book-play');
  const bookKey = '["solo book","writer"]';
  event(text(host, 'Back'));
  assert.equal(klass(host, 'computer-book-play'), undefined);
  // A closed page ignores later changes instead of redrawing detached nodes.
  rememberPartResume(`computer:book:${bookKey}`, 'computer:solo', 600, partResumeGeneration());
  addBookBookmark(bookKey, { fileId: 'computer:solo', position: 600 });
  assert.equal(playButton.hidden, true);
  assert.equal(playButton.textContent, 'Resume');
  event(cardsOf(host)[0]);
  assert.equal(isVisible(klass(host, 'computer-book-play')), true);
  assert.equal(klass(host, 'computer-book-play').textContent, 'Resume 10:00');
  assert.deepEqual(bookmarkChips(host).map(chipTime), ['10:00']);
});

test('Audiobooks switch between Books, Authors, Genres and Folders and sort books', (t) => {
  bookStorage(t);
  const book = (id, album, artist, genre, rel, fields = {}) => audio(id, {
    album, artist, genre: `Audiobook; ${genre}`, rel, ext: 'mp3', ...fields,
  });
  const alpha = book('a1', 'Alpha', 'Ann Author', 'Mystery', 'Books/Ann/Alpha/01.mp3', { duration: 3_600, mtime: 100 });
  const zulu = book('z1', 'Zulu', 'Ann Author', 'Fantasy', 'Books/Ann/Zulu/01.mp3', { duration: 36_000, mtime: 300 });
  const middle = [1, 2].map((track) => book(`m${track}`, 'Middle', 'Bob Writer', 'Mystery',
    `Books/Bob/Middle/0${track}.mp3`, { track, duration: 7_200, mtime: 200 }));
  const { host, doc, play, app, mount } = setup(t, { items: [alpha, zulu, ...middle, audio('Song')] });
  event(text(host, 'Audiobooks 4'));
  select(host, 'Audiobook view', 'books');
  select(host, 'Sort audiobooks', '0');
  assert.ok(isVisible(labelled(host, 'Audiobook view')));
  assert.ok(isVisible(labelled(host, 'Sort audiobooks')));

  // Books and their sorts.
  assert.deepEqual(cardTitles(host), ['Alpha', 'Middle', 'Zulu']);
  select(host, 'Sort audiobooks', '1');
  assert.deepEqual(cardTitles(host), ['Alpha', 'Zulu', 'Middle']);
  select(host, 'Sort audiobooks', '2');
  assert.deepEqual(cardTitles(host), ['Zulu', 'Middle', 'Alpha']);
  select(host, 'Sort audiobooks', '3');
  assert.deepEqual(cardTitles(host), ['Zulu', 'Middle', 'Alpha']);
  searchFor(host, 'Search audiobooks', 'bob');
  assert.deepEqual(cardTitles(host), ['Middle']);
  searchFor(host, 'Search audiobooks', '');
  select(host, 'Sort audiobooks', '0');

  // Authors drill into one author's books, then into a book, and Back returns.
  select(host, 'Audiobook view', 'authors');
  assert.equal(isVisible(labelled(host, 'Sort audiobooks')), false);
  assert.ok(regions(host, 'Authors'));
  assert.deepEqual(cardTitles(host), ['Ann Author', 'Bob Writer']);
  const annFacts = klass(cardsOf(host)[0], 'computer-card-facts').textContent;
  assert.ok(annFacts.startsWith('2 books'), annFacts);
  assert.ok(annFacts.endsWith('11 h 00 min'), annFacts);
  assert.ok(klass(cardsOf(host)[1], 'computer-card-facts').textContent.startsWith('1 book'));
  event(cardsOf(host)[0]);
  assert.equal(doc.activeElement.textContent, 'Back');
  assert.ok(text(host, 'Ann Author'));
  assert.ok(regions(host, 'Author audiobooks'));
  assert.deepEqual(cardTitles(host), ['Alpha', 'Zulu']);
  assert.equal(isVisible(labelled(host, 'Sort audiobooks')), false);
  searchFor(host, 'Search audiobooks', 'zulu');
  assert.deepEqual(cardTitles(host), ['Zulu']);
  searchFor(host, 'Search audiobooks', '');
  event(cardsOf(host).find((card) => text(card, 'Zulu')));
  assert.ok(regions(host, 'Book files'));
  event(labelled(host, 'Play from start'));
  assert.deepEqual(play.mock.calls[0].arguments.slice(0, 2), [[zulu], 0]);
  event(text(host, 'Back'));
  assert.ok(regions(host, 'Author audiobooks'));
  assert.ok(text(doc.activeElement, 'Zulu'));
  event(text(host, 'Back'));
  assert.ok(regions(host, 'Authors'));
  assert.ok(text(doc.activeElement, 'Ann Author'));
  searchFor(host, 'Search audiobooks', 'bob');
  assert.deepEqual(cardTitles(host), ['Bob Writer']);
  searchFor(host, 'Search audiobooks', '');

  // Genres.
  select(host, 'Audiobook view', 'genres');
  assert.ok(regions(host, 'Genres'));
  assert.deepEqual(cardTitles(host), ['Fantasy', 'Mystery']);
  assert.ok(klass(cardsOf(host)[1], 'computer-card-facts').textContent.startsWith('2 books'));
  event(cardsOf(host)[1]);
  assert.ok(regions(host, 'Genre audiobooks'));
  assert.deepEqual(cardTitles(host), ['Alpha', 'Middle']);
  event(text(host, 'Back'));
  assert.deepEqual(cardTitles(host), ['Fantasy', 'Mystery']);

  // Folders skip a single empty root, count books, drill in with breadcrumbs and open single-book folders directly.
  select(host, 'Audiobook view', 'folders');
  assert.deepEqual(cardTitles(host), ['Books']);
  assert.equal(klass(cardsOf(host)[0], 'computer-card-facts').textContent, '3 books');
  event(cardsOf(host).find((card) => text(card, 'Books')));
  assert.deepEqual(cardTitles(host), ['Ann', 'Bob']);
  assert.deepEqual(cardsOf(host).map((card) => klass(card, 'computer-card-facts').textContent), ['2 books', '1 book']);
  event(cardsOf(host).find((card) => text(card, 'Bob')));
  assert.ok(labelled(host, 'Folder path'));
  assert.deepEqual(cardTitles(host), ['Middle']);
  event(text(host, 'Play folder'));
  assert.deepEqual(play.mock.calls[1].arguments.slice(0, 2), [middle, 0]);
  // A folder holding one book plays as that book, so its resume follows the book.
  assert.equal(play.mock.calls[1].arguments[2]?.bookKey, '["middle","bob writer"]');
  event(cardsOf(host).find((card) => text(card, 'Middle')));
  assert.ok(regions(host, 'Book files'), 'a single-book leaf folder opens its book page directly');
  assert.equal(labelled(host, 'Folder path'), undefined);
  assert.deepEqual(tableRows(host).map((row) => dataCells(row)[0].textContent), ['m1', 'm2']);
  assert.equal(play.mock.callCount(), 2);
  event(text(host, 'Back'));
  assert.equal(regions(host, 'Book files'), undefined);
  assert.ok(text(host, 'Play folder'));
  assert.deepEqual(cardTitles(host), ['Middle']);
  assert.ok(text(doc.activeElement, 'Middle'));

  // The saved view comes back on the next visit; other kinds hide the view menu.
  event(text(host, 'Music 1'));
  assert.equal(isVisible(labelled(host, 'Audiobook view')), false);
  event(text(host, 'Audiobooks 4'));
  app.settings.computerAudiobookView = 'genres';
  mount();
  assert.equal(labelled(host, 'Audiobook view').value, 'genres');
  assert.deepEqual(cardTitles(host), ['Fantasy', 'Mystery']);
  app.settings.computerAudiobookView = 'books';
  select(host, 'Audiobook view', 'books');
  assert.deepEqual(cardTitles(host), ['Alpha', 'Middle', 'Zulu']);
});

test('the floating Folders panel stays inside the page, above the video, and removes its listeners and observer', (t) => {
  const { host, doc, win, observers, emit } = setup(t, { items: [audio('Song')] });
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'albums');
  const folders = klass(host, 'computer-folders');
  const toggle = text(host, 'Folders (1)');
  const root = klass(host, 'computer-root');
  const toolbar = klass(host, 'computer-toolbar');
  root.clientWidth = 500;
  root.clientHeight = 600;
  root.getBoundingClientRect = () => ({ top: 100, right: 500, bottom: 700, left: 0 });
  folders.getBoundingClientRect = () => ({ width: 484 });
  // A wrapped toolbar puts the Folders button near the left edge.
  toggle.getBoundingClientRect = () => ({ top: 180, right: 120, bottom: 210, left: 20 });
  let dockBox = { top: 500, bottom: 690, left: 200, right: 490 };
  const dock = doc.createElement('div');
  dock.getBoundingClientRect = () => dockBox;
  doc.querySelector = (selector) => (selector === '.video-dock' ? dock : null);

  event(toggle);
  const style = folders.style;
  assert.equal(style['--computer-folders-left'], '8px', 'never past the left edge');
  assert.equal(style['--computer-folders-right'], 'auto');
  assert.equal(style['--computer-folders-top'], '116px');
  assert.equal(style['--computer-folders-max-height'], '276px', 'stops above the floating video');

  // A narrower panel lines up with the button but never passes the right edge.
  folders.getBoundingClientRect = () => ({ width: 300 });
  toggle.getBoundingClientRect = () => ({ top: 140, right: 480, bottom: 170, left: 380 });
  dockBox = { top: 500, bottom: 690, left: 0, right: 100 };
  const toolbarWatch = [...observers].find((observer) => observer.node === toolbar || observer.node === root);
  assert.ok(toolbarWatch, 'the toolbar is watched while the tab is open');
  toolbarWatch.resize();
  assert.equal(style['--computer-folders-left'], '180px');
  assert.equal(style['--computer-folders-top'], '76px');
  assert.equal(style['--computer-folders-max-height'], '516px', 'a video off to the side leaves the full height');
  toggle.getBoundingClientRect = () => ({ top: 140, right: 560, bottom: 170, left: 460 });
  win.dispatchEvent(new Event('resize'));
  assert.equal(style['--computer-folders-left'], '192px');

  // The panel sits above the video dock (z-index 20).
  const css = readCssSync('src/styles/computer.css');
  const rule = css.match(/\.computer-folders\[data-floating="true"\] \{[^}]*\}/)[0];
  assert.ok(Number(rule.match(/z-index: (\d+)/)[1]) > 20, rule);

  assert.equal(getEventListeners(doc, 'keydown').length, 1);
  assert.equal(getEventListeners(doc, 'pointerdown').length, 1);
  emit('mode-change', 'library');
  assert.equal(getEventListeners(doc, 'keydown').length, 0);
  assert.equal(getEventListeners(doc, 'pointerdown').length, 0);
  assert.equal(getEventListeners(win, 'resize').length, 0);
  assert.equal(getEventListeners(win, 'mouseup').length, 0);
  assert.equal([...observers].some((observer) => observer === toolbarWatch), false);
});

test('the Folders panel floats over the results and closes with Escape, Close, outside clicks or a tab switch', (t) => {
  const { host, doc, win, mount } = setup(t, { items: [audio('Song')] });
  event(text(host, 'Music 1'));
  select(host, 'Music view', 'albums');
  const folders = klass(host, 'computer-folders');
  const toggle = text(host, 'Folders (1)');
  const root = klass(host, 'computer-root') || host.children[0];
  root.getBoundingClientRect = () => ({ top: 100, right: 900, bottom: 700, left: 0 });
  toggle.getBoundingClientRect = () => ({ top: 140, right: 820, bottom: 170, left: 720 });
  assert.equal(folders.hidden, true);
  assert.equal(labelled(host, 'Close folders'), undefined);

  event(toggle);
  assert.equal(folders.hidden, false);
  assert.equal(folders.getAttribute('data-floating'), 'true');
  assert.equal(folders.getAttribute('data-empty-state'), 'false');
  // The fake root is 1024 wide; the panel is 620 wide, right-aligned to the button.
  assert.equal(folders.style['--computer-folders-top'], '76px');
  assert.equal(folders.style['--computer-folders-left'], '200px');
  assert.equal(folders.style['--computer-folders-right'], 'auto');
  assert.ok(labelled(host, 'Close folders'));
  toggle.getBoundingClientRect = () => ({ top: 140, right: 700, bottom: 180, left: 600 });
  win.dispatchEvent(new Event('resize'));
  assert.equal(folders.style['--computer-folders-top'], '86px');
  assert.equal(folders.style['--computer-folders-left'], '80px');

  // Escape closes the panel and returns focus to its button.
  assert.ok(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented);
  assert.equal(folders.hidden, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, toggle);

  // Close does the same.
  event(toggle);
  event(labelled(host, 'Close folders'));
  assert.equal(folders.hidden, true);
  assert.equal(doc.activeElement, toggle);
  assert.equal(labelled(host, 'Close folders'), undefined);

  // Presses inside the panel or on its button keep it open; others close it.
  event(toggle);
  event(doc, 'pointerdown', { target: klass(folders, 'computer-folder-list') });
  event(doc, 'pointerdown', { target: toggle });
  assert.equal(folders.hidden, false);
  event(doc, 'pointerdown', { target: klass(host, 'computer-results') });
  assert.equal(folders.hidden, true);

  // Escape closes the panel before it closes the songs panel.
  event(cardsOf(host)[0], 'click', { detail: 1 });
  const songs = klass(host, 'computer-music-panel');
  assert.equal(songs.hidden, false);
  event(toggle);
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(folders.hidden, true);
  assert.equal(songs.hidden, false);
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(songs.hidden, true);

  // Leaving and returning starts with the panel closed.
  event(toggle);
  assert.equal(folders.hidden, false);
  mount();
  const next = klass(host, 'computer-folders');
  assert.equal(next.hidden, true);
  assert.equal(text(host, 'Folders (1)').getAttribute('aria-expanded'), 'false');
});

test('Issue #6: playing a movie or a live scan keeps the Movies grid, details and pictures where they were', (t) => {
  const items = Array.from({ length: 60 }, (_, i) => video(`film-${i}`, {
    title: `Film ${i}`, rel: `Films/Film ${i}.mkv`, has_cover: true, probed: true,
  }));
  const loadImage = t.mock.fn(async () => {});
  const { host, doc, library, flushFrame } = setup(t, { items }, { loadImage });
  event(text(host, 'Videos 60'));
  select(host, 'Video view', 'movies');
  select(host, 'Sort movies', '0');
  const viewport = regions(host, 'Movies');
  viewport.scrollTop = 3 * 322;
  event(viewport, 'scroll');
  flushFrame();
  const card = cardsOf(host).find((node) => text(node, 'Film 18'));
  event(card);
  const side = labelled(host, 'Movie details');
  const heading = klass(side, 'computer-detail-title');
  side.scrollTop = 120;
  text(side, 'Back').focus();
  const neighbour = cardsOf(host).find((node) => text(node, 'Film 20'));

  // A played file comes back with its real length and probe result.
  const played = items.with(20, { ...items[20], duration: 5400, duration_validated: true, width: 1920, height: 1080 });
  library.change({ items: played });
  assert.equal(regions(host, 'Movies').scrollTop, 3 * 322, 'the grid stays where it was');
  assert.equal(side.scrollTop, 120, 'the details keep their scroll');
  assert.equal(klass(side, 'computer-detail-title'), heading, 'the open details are not redrawn');
  assert.equal(doc.activeElement, text(side, 'Back'), 'focus stays on Back');
  assert.equal(host.contains(card), true, 'an unchanged card stays mounted with its picture');
  assert.equal(host.contains(neighbour), false, 'only the changed card is drawn again');
  assert.ok(text(cardsOf(host).find((node) => text(node, 'Film 20')), '1 h 30 min'));

  // The open movie itself gets a new length: its details redraw at the same scroll.
  const openPlayed = played.with(18, { ...played[18], duration: 6000 });
  library.change({ items: openPlayed });
  assert.equal(side.scrollTop, 120);
  assert.equal(doc.activeElement, text(side, 'Back'));
  assert.equal(regions(host, 'Movies').scrollTop, 3 * 322);

  // A scan adds twelve movies that sort above the open one; the row stays in view.
  const added = Array.from({ length: 12 }, (_, i) => video(`new-${i}`, { title: `Aaa ${i}`, rel: `Films/Aaa ${i}.mkv` }));
  library.change({ items: [...added, ...openPlayed] });
  assert.equal(regions(host, 'Movies').scrollTop, 5 * 322, 'the open movie keeps its place on screen');
  assert.ok(cardsOf(host).some((node) => text(node, 'Film 18')));
  assert.equal(labelled(host, 'Movie details'), side);
  assert.equal(side.scrollTop, 120);
});

test('Discussion #8: Video titles switch Movies, All videos, Shows and video folders between metadata and file names', async (t) => {
  await favoriteStorage(t);
  const items = [
    video('tx10', { title: '10 - Conclusion // MeGaTroN', rel: 'Anime/Texhnolyze/Texhnolyze - Episode 10 - Conclusion.mkv' }),
    video('ep1', { title: 'Pilot tag', rel: 'Show/Show.S01E01.Pilot.File.mkv', season: 1, episode: 1, episode_title: 'Pilot tag' }),
  ];
  const { host, emit, mount } = setup(t, { items }, { appState: getState });
  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'movies');
  const titles = labelled(host, 'Video titles');
  assert.equal(isVisible(titles), true);
  assert.equal(titles.value, 'metadata');
  assert.deepEqual(titles.children.map((option) => option.textContent), ['Titles: Metadata', 'Titles: File name']);
  const cardTitle = () => klass(cardsOf(host)[0], 'computer-card-title').textContent;
  assert.equal(cardTitle(), '10 - Conclusion // MeGaTroN');

  select(host, 'Video titles', 'filename');
  assert.equal(cardTitle(), 'Texhnolyze - Episode 10 - Conclusion');
  assert.equal(getState().settings.computerVideoTitles, 'filename');

  select(host, 'Video view', 'videos');
  const titleCells = () => tableRows(host).map((row) => dataCells(row)[0].textContent);
  assert.ok(titleCells().includes('Texhnolyze - Episode 10 - Conclusion'));
  assert.ok(titleCells().includes('Show.S01E01.Pilot.File'));

  select(host, 'Video view', 'folders');
  event(cardsOf(host).find((node) => text(node, 'Anime')));
  event(cardsOf(host).find((node) => text(node, 'Texhnolyze')));
  assert.deepEqual(titleCells(), ['Texhnolyze - Episode 10 - Conclusion']);

  // Another window changes the setting: the open view follows at once.
  getState().settings = { ...getState().settings, computerVideoTitles: 'metadata' };
  emit('settings-change');
  assert.equal(labelled(host, 'Video titles').value, 'metadata');
  assert.deepEqual(titleCells(), ['10 - Conclusion // MeGaTroN']);

  select(host, 'Video view', 'shows');
  event(cardsOf(host)[0]);
  assert.ok(text(host, 'Pilot tag'));
  select(host, 'Video titles', 'filename');
  assert.ok(text(host, 'Show.S01E01.Pilot.File'));

  // Music hides the choice; a new Computer tab starts with the saved one.
  event(text(host, 'Music 0'));
  assert.equal(isVisible(labelled(host, 'Video titles')), false);
  mount();
  assert.equal(labelled(host, 'Video titles').value, 'filename');
});

test('Issue 6: single-book Audiobook folders skip the intermediary table while multi-book and nested folders open normally', (t) => {
  bookStorage(t);
  const psycho = audio('American Psycho', {
    album: 'American Psycho', artist: 'Bret Easton Ellis', ext: 'm4b',
    rel: 'Audiobooks/Bret Easton Ellis/American Psycho.m4b', duration: 54_000,
    chapters: [{ start: 0, title: 'Chapter 1' }, { start: 600, title: 'Chapter 2' }],
  });
  const dune1 = audio('Dune', {
    album: 'Dune', artist: 'Frank Herbert', ext: 'm4b',
    rel: 'Audiobooks/Frank Herbert/Dune.m4b', duration: 75_000,
  });
  const dune2 = audio('Dune Messiah', {
    album: 'Dune Messiah', artist: 'Frank Herbert', ext: 'm4b',
    rel: 'Audiobooks/Frank Herbert/Dune Messiah.m4b', duration: 32_000,
  });
  const multiPart = [1, 2].map((track) => audio(`Part ${track}`, {
    album: 'Multi Part', artist: 'Bob Writer', genre: 'Audiobook', ext: 'mp3', track,
    rel: `Audiobooks/Bob/Multi Part/0${track}.mp3`, duration: 3_600,
  }));
  const { host, doc } = setup(t, { items: [psycho, dune1, dune2, ...multiPart] });
  event(text(host, 'Audiobooks 5'));
  select(host, 'Audiobook view', 'folders');
  assert.deepEqual(cardTitles(host), ['Audiobooks']);
  event(cardsOf(host).find((card) => text(card, 'Audiobooks')));
  assert.deepEqual(cardTitles(host), ['Bob', 'Bret Easton Ellis', 'Frank Herbert']);
  assert.deepEqual(cardsOf(host).map((card) => klass(card, 'computer-card-facts').textContent),
    ['1 book', '1 book', '2 books']);

  // Single-file 1-book folder with no subfolders skips the 1-row table straight to Chapters.
  event(cardsOf(host).find((card) => text(card, 'Bret Easton Ellis')));
  assert.ok(regions(host, 'Chapters'), 'opens Book/Chapter view directly');
  assert.equal(labelled(host, 'Folder path'), undefined, 'skips intermediary folder table');
  assert.ok(text(host, 'American Psycho'));
  // Back returns cleanly to the parent Folders grid with no loop.
  event(text(host, 'Back'));
  assert.equal(regions(host, 'Chapters'), undefined);
  assert.deepEqual(cardTitles(host), ['Bob', 'Bret Easton Ellis', 'Frank Herbert']);
  assert.ok(text(doc.activeElement, 'Bret Easton Ellis'));

  // Folder with a subfolder still opens the folder view; clicking the 1-book leaf opens the Book page.
  event(cardsOf(host).find((card) => text(card, 'Bob')));
  assert.ok(labelled(host, 'Folder path'));
  assert.deepEqual(cardTitles(host), ['Multi Part']);
  event(cardsOf(host).find((card) => text(card, 'Multi Part')));
  assert.ok(regions(host, 'Book files'), 'single multi-file book leaf opens Book view directly');
  assert.equal(labelled(host, 'Folder path'), undefined);
  event(text(host, 'Back'));
  assert.ok(labelled(host, 'Folder path'));
  assert.deepEqual(cardTitles(host), ['Multi Part']);
  assert.ok(text(doc.activeElement, 'Multi Part'));
  event(text(host, 'Back'));
  assert.deepEqual(cardTitles(host), ['Bob', 'Bret Easton Ellis', 'Frank Herbert']);

  // Multi-book folder (2+ books) still opens the folder table normally.
  event(cardsOf(host).find((card) => text(card, 'Frank Herbert')));
  assert.ok(labelled(host, 'Folder path'));
  assert.deepEqual(tableRows(host).map((row) => dataCells(row)[0].textContent), ['Dune Messiah', 'Dune']);
  event(tableRows(host)[0], 'keydown', { key: 'Enter' });
  assert.ok(regions(host, 'Book files'));
  event(text(host, 'Back'));
  assert.ok(labelled(host, 'Folder path'));
  assert.deepEqual(tableRows(host).map((row) => dataCells(row)[0].textContent), ['Dune Messiah', 'Dune']);
});

test('toolbar Rescan targets the active tab, folder, subfolder, or single book instead of scanning all roots', (t) => {
  const roots = [
    { id: 'music', path: 'D:\\Music', available: true },
    { id: 'videos', path: 'D:\\Videos', available: true },
    { id: 'books', path: 'D:\\Audiobooks', available: true },
    { id: 'extra', path: 'E:\\MoreBooks', available: true },
  ];
  const items = [
    audio('Song 1', { folder: 'music', rel: 'Rock/Song 1.mp3' }),
    { id: 'vid1', kind: 'video', folder: 'videos', title: 'Movie', rel: 'Action/Movie.mp4', duration: 3600, ext: 'mp4', probed: true },
    audio('Part 1', { folder: 'books', ext: 'm4b', album: 'Dune', artist: 'Frank Herbert', rel: 'Frank Herbert/Dune/01.m4b', duration: 1800 }),
    audio('Part 2', { folder: 'books', ext: 'm4b', album: 'Dune', artist: 'Frank Herbert', rel: 'Frank Herbert/Dune/02.m4b', duration: 1800 }),
    audio('Other', { folder: 'books', ext: 'm4b', album: 'Dune Messiah', artist: 'Frank Herbert', rel: 'Frank Herbert/Messiah/01.m4b', duration: 1800 }),
  ];
  const { host, library } = setup(t, { folders: roots, items });
  const toolbarRescan = () => klass(host, 'computer-scan').children.find((node) => node.tagName === 'BUTTON' && node.textContent !== 'Cancel');

  // Music tab top level only has songs in D:\Music -> Rescan music (only 'music', never full rescan).
  event(text(host, 'Music 1'));
  assert.equal(toolbarRescan().textContent, 'Rescan music');
  assert.equal(toolbarRescan().title, 'Rescan folders with music (Music)');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['music']);
  assert.equal(library.rescan.mock.callCount(), 0);

  // Audiobooks tab top level only has books in D:\Audiobooks -> Rescan audiobooks.
  event(text(host, 'Audiobooks 3'));
  assert.equal(toolbarRescan().textContent, 'Rescan audiobooks');
  assert.equal(toolbarRescan().title, 'Rescan folders with audiobooks (Audiobooks)');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['books']);
  assert.equal(library.rescan.mock.callCount(), 0);

  // Inside a single audiobook page -> Rescan folder scoped to that book's subfolder.
  select(host, 'Audiobook view', 'books');
  event(cardsOf(host).find((card) => text(card, 'Dune')));
  assert.equal(toolbarRescan().textContent, 'Rescan folder');
  assert.equal(toolbarRescan().title, 'Rescan only "Dune"');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['books', 'Frank Herbert/Dune']);
  assert.equal(library.rescan.mock.callCount(), 0);

  // Inside an Audiobooks folder/subfolder -> Rescan folder scoped to that subfolder.
  select(host, 'Audiobook view', 'folders');
  event(cardsOf(host).find((card) => text(card, 'Frank Herbert')));
  assert.equal(toolbarRescan().textContent, 'Rescan folder');
  assert.equal(toolbarRescan().title, 'Rescan only "Frank Herbert"');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['books', 'Frank Herbert']);
  assert.equal(library.rescan.mock.callCount(), 0);

  // Videos tab top level -> Rescan videos scoped only to D:\Videos.
  event(text(host, 'Videos 1'));
  assert.equal(toolbarRescan().textContent, 'Rescan videos');
  assert.equal(toolbarRescan().title, 'Rescan folders with videos (Videos)');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['videos']);
  assert.equal(library.rescan.mock.callCount(), 0);

  // Multiple audiobook folders (2 of 4 roots) -> rescanFolders(['books', 'extra']).
  library.change({
    items: [
      ...items,
      audio('Extra Book', { folder: 'extra', ext: 'm4b', album: 'Extra', artist: 'Someone', rel: 'Extra.m4b', duration: 1800 }),
    ],
  });
  event(text(host, 'Audiobooks 4'));
  select(host, 'Audiobook view', 'books');
  assert.equal(toolbarRescan().textContent, 'Rescan audiobooks');
  assert.equal(toolbarRescan().title, 'Rescan folders with audiobooks (Audiobooks, MoreBooks)');
  event(toolbarRescan());
  assert.deepEqual(library.rescanFolders.mock.calls.at(-1).arguments, [['books', 'extra']]);
  assert.equal(library.rescan.mock.callCount(), 0);
});

test('Folders pop-out panel exposes per-folder Rescan and Rescan all folders actions', (t) => {
  const roots = [
    { id: 'music', path: 'D:\\Music', available: true },
    { id: 'books', path: 'D:\\Audiobooks', available: true },
    { id: 'offline', path: 'E:\\External', available: false },
  ];
  const { host, library } = setup(t, {
    folders: roots,
    items: [audio('Song 1', { folder: 'music', rel: 'Song 1.mp3' })],
  });
  const toggle = klass(host, 'computer-toolbar').children.find((node) => node.textContent === 'Folders (3, 1 offline)');
  event(toggle);
  const panel = klass(host, 'computer-folders');
  assert.equal(panel.hidden, false);

  const rescanAll = text(panel, 'Rescan all folders');
  assert.ok(isVisible(rescanAll));
  event(rescanAll);
  assert.equal(library.rescan.mock.callCount(), 1);

  const rescanBooks = labelled(panel, 'Rescan Audiobooks');
  assert.equal(rescanBooks.title, 'Rescan only this folder');
  assert.equal(rescanBooks.disabled, false);
  event(rescanBooks);
  assert.deepEqual(library.rescanFolder.mock.calls.at(-1).arguments, ['books']);

  const rescanOffline = labelled(panel, 'Rescan External');
  assert.equal(rescanOffline.disabled, true);
  assert.equal(rescanOffline.title, 'Folder is not connected');
  event(rescanOffline);
  assert.equal(library.rescanFolder.mock.callCount(), 1);

  // Scanning disables per-folder Rescan and Rescan all folders.
  library.change({ status: { ...idle, scanning: true, phase: 'walking', files_found: 5 } });
  assert.equal(rescanBooks.disabled, true);
  assert.equal(rescanAll.disabled, true);
  library.change({ status: idle });
  assert.equal(rescanBooks.disabled, false);
  assert.equal(rescanAll.disabled, false);
});

test('Shuffle scope highlights active Computer button and moves highlight between Shuffle all, Folder, and Album', async (t) => {
  const prevShuffle = isComputerShuffle();
  t.after(() => {
    setComputerShuffle(prevShuffle);
    clearComputerQueue();
  });
  setComputerShuffle(false);
  clearComputerQueue();

  const pf1 = audio('Time', { album: 'Dark Side', artist: 'Pink Floyd', rel: 'Pink Floyd/Time.flac' });
  const pf2 = audio('Money', { album: 'Dark Side', artist: 'Pink Floyd', rel: 'Pink Floyd/Money.flac' });
  const other = audio('Solo', { album: 'Other Album', artist: 'Other Band', rel: 'Other Band/Solo.flac' });

  const { host, app, emit } = setup(t, { items: [pf1, pf2, other] }, {
    play: (entries, index, opts) => {
      if (opts?.shuffle === true) setComputerShuffle(true);
      return playComputerEntries(entries, index, {
        ...opts,
        random: () => 0,
        play: async (item, { computerQueue }) => {
          setComputerQueue(computerQueue);
          app.currentItem = item;
          emit('current-item', item);
        },
      });
    },
  });

  event(text(host, 'Music 3'));
  select(host, 'Music view', 'folders');
  const shuffleAllBtn = text(host, 'Shuffle all');
  assert.equal(shuffleAllBtn.classList.contains('is-active'), false);
  assert.equal(shuffleAllBtn.getAttribute('aria-pressed'), 'false');

  // Clicking Shuffle all highlights Shuffle all with 'all' scope.
  event(shuffleAllBtn);
  await settle();
  assert.equal(isComputerShuffle(), true);
  assert.equal(shuffleAllBtn.classList.contains('is-active'), true);
  assert.equal(shuffleAllBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(shuffleAllBtn.title, 'Shuffling all songs');
  assert.deepEqual(describeComputerShuffleScope(), {
    kind: 'all',
    key: 'all',
    label: 'All songs',
    shortLabel: 'All',
  });

  // Open Pink Floyd folder in the panel: its Shuffle button starts inactive while Shuffle all is active.
  const pfCard = cardsOf(host).find((card) => klass(card, 'computer-card-title').textContent === 'Pink Floyd');
  event(pfCard);
  const panel = klass(host, 'computer-music-panel');
  const folderShuffleBtn = text(panel, 'Shuffle');
  assert.equal(folderShuffleBtn.classList.contains('is-active'), false);
  assert.equal(folderShuffleBtn.getAttribute('aria-pressed'), 'false');

  // Clicking Folder Shuffle moves highlight off Shuffle all and onto Pink Floyd's Shuffle button.
  event(folderShuffleBtn);
  await settle();
  assert.equal(shuffleAllBtn.classList.contains('is-active'), false);
  assert.equal(shuffleAllBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(shuffleAllBtn.title, 'Shuffle all songs');
  assert.equal(folderShuffleBtn.classList.contains('is-active'), true);
  assert.equal(folderShuffleBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(describeComputerShuffleScope().kind, 'folder');
  assert.equal(describeComputerShuffleScope().label, 'Folder: Pink Floyd');
  assert.equal(klass(pfCard, 'computer-shuffle-indicator').title, 'Shuffling Pink Floyd');
  assert.equal(describeComputerShuffleScope().shortLabel, 'Folder');

  // Opening a different folder shows its Shuffle button NOT active.
  const otherCard = cardsOf(host).find((card) => klass(card, 'computer-card-title').textContent === 'Other Band');
  event(otherCard);
  const otherFolderShuffleBtn = text(panel, 'Shuffle');
  assert.equal(otherFolderShuffleBtn.classList.contains('is-active'), false);
  assert.equal(otherFolderShuffleBtn.getAttribute('aria-pressed'), 'false');

  // Returning to Pink Floyd shows its Shuffle button still highlighted.
  event(pfCard);
  const pfShuffleAgain = text(panel, 'Shuffle');
  assert.equal(pfShuffleAgain.classList.contains('is-active'), true);
  assert.equal(pfShuffleAgain.getAttribute('aria-pressed'), 'true');

  // Toggling shuffle off from the bottom player bar clears highlights on both Computer buttons immediately.
  setComputerShuffle(false);
  assert.equal(shuffleAllBtn.classList.contains('is-active'), false);
  assert.equal(shuffleAllBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(pfShuffleAgain.classList.contains('is-active'), false);
  assert.equal(klass(pfCard, 'computer-shuffle-indicator'), undefined);
  assert.equal(pfShuffleAgain.getAttribute('aria-pressed'), 'false');

  // Toggling shuffle back on restores the Pink Floyd folder highlight (scope preserved on queue).
  setComputerShuffle(true);
  assert.equal(pfShuffleAgain.classList.contains('is-active'), true);
  assert.equal(pfShuffleAgain.getAttribute('aria-pressed'), 'true');
  assert.equal(shuffleAllBtn.classList.contains('is-active'), false);
});

test('Folders button surfaces offline folders with a class and tooltip and Locate explains preserved caches', (t) => {
  const music = { id: 'music', path: 'D:\\Music', available: true };
  const movies = { id: 'movies', path: 'E:\\Movies', available: false };
  const books = { id: 'books', path: 'F:\\Books', available: false };
  const { host, library } = setup(t, { folders: [movies], items: [] });
  const folderBtn = klass(host, 'computer-toolbar').children.find((node) => node.className.includes('computer-folders-btn'));
  assert.ok(folderBtn);
  assert.equal(folderBtn.textContent, 'Folders (1 offline)');
  assert.equal(folderBtn.classList.contains('has-offline'), true);
  assert.equal(
    folderBtn.title,
    '1 saved folder is not found. Open Folders and click Locate... to relink without losing cached waveforms, artwork, or bookmarks.',
  );

  // Open Folders and verify Locate... button styling and cache-preserving tooltip.
  event(folderBtn);
  const locate = text(host, 'Locate...');
  assert.ok(locate);
  assert.equal(locate.className, 'btn btn-primary computer-folder-locate');
  assert.equal(
    locate.title,
    'Point this folder to its new location while keeping cached artwork, waveforms, bookmarks, and notes',
  );

  // Multiple folders with 2 offline uses plural tooltip and mixed total/offline count.
  library.change({ folders: [music, movies, books] });
  assert.equal(folderBtn.textContent, 'Folders (3, 2 offline)');
  assert.equal(folderBtn.classList.contains('has-offline'), true);
  assert.equal(
    folderBtn.title,
    '2 saved folders are not found. Open Folders and click Locate... to relink without losing cached waveforms, artwork, or bookmarks.',
  );

  // When all folders are back online, indicator, class, and tooltip clear.
  library.change({
    folders: [music, { ...movies, available: true }, { ...books, available: true }],
  });
  assert.equal(folderBtn.textContent, 'Folders (3)');
  assert.equal(folderBtn.classList.contains('has-offline'), false);
  assert.equal(folderBtn.title, '');
});

test('folder breadcrumbs truncate long names on a single line without line-clamp padding bleed', (t) => {
  const css = readCssSync('src/styles/computer.css');
  assert.doesNotMatch(
    css,
    /\.computer-breadcrumbs\s+button[^{]*\{[^}]*-webkit-line-clamp:\s*2/,
    'breadcrumb buttons must not apply -webkit-line-clamp over .btn padding',
  );
  assert.match(
    css,
    /\.computer-detail-title,\r?\n\.computer-cell-wrap\s*\{[^}]*-webkit-line-clamp:\s*2;/,
    'non-breadcrumb detail titles and wrapped table cells keep 2-line clamping',
  );
  assert.match(
    css,
    /\.computer-breadcrumbs > :is\(button, \[aria-current\]\)\s*\{[^}]*display:\s*inline-block;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*white-space:\s*nowrap;[^}]*vertical-align:\s*middle;/,
  );
  assert.match(css, /\.computer-breadcrumbs > button\s*\{\s*max-width:\s*min\(100%, 24ch\);\s*\}/);
  assert.match(
    css,
    /\.computer-breadcrumbs > \[aria-current\]\s*\{[^}]*max-width:\s*min\(100%, 36ch\);[^}]*-webkit-line-clamp:\s*unset;/,
  );
  assert.match(css, /\.computer-card-body\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);

  const longParent = 'Fate-Stay Night - Unlimited Blade Works';
  const longChild = 'Season 02 - Complete Blu-Ray Remastered Edition';
  const { host } = setup(t, {
    folders: [{ id: 'anime', path: 'D:\\Anime', available: true }],
    items: [video('Episode 01', {
      folder: 'anime',
      rel: `${longParent}/${longChild}/Episode 01.mkv`,
    })],
  });
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'folders');
  event(cardsOf(host)[0]);
  event(cardsOf(host)[0]);
  const nav = klass(host, 'computer-breadcrumbs');
  assert.ok(nav);
  const parentBtn = nav.children.find((node) => node.tagName === 'BUTTON' && node.textContent === longParent);
  const currentCrumb = nav.children.find((node) => node.getAttribute('aria-current') === 'location');
  assert.ok(parentBtn, 'long ancestor folder renders as a breadcrumb button');
  assert.equal(parentBtn.title, `D:\\Anime\\${longParent}`);
  assert.ok(currentCrumb, 'current folder renders with aria-current="location"');
  assert.equal(currentCrumb.textContent, longChild);
  assert.equal(currentCrumb.title, `D:\\Anime\\${longParent}\\${longChild}`);
});

test('Computer video row, search, folder and poster use separate live Resume and start actions', (t) => {
  bookStorage(t);
  const movie = video('movie', { rel: 'Films/movie.mkv', duration: 3600 });
  const { host, play } = setup(t, { items: [movie], folders: saved });
  const save = seconds => rememberPartResume('computer:movie', seconds ? 'file' : null, seconds, partResumeGeneration());
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'videos');
  const row = tableRows(host)[0];
  assert.equal(klass(row, 'computer-video-resume'), undefined);
  save(862);
  const resume = klass(row, 'computer-video-resume');
  assert.equal(resume.textContent, 'Resume 14:22');
  assert.match(row.title, /beginning/);
  event(row);
  event(row, 'dblclick');
  event(row, 'keydown', { key: 'Enter' });
  event(resume);
  event(resume, 'dblclick');
  assert.deepEqual(play.mock.calls.map(c => c.arguments[2]), [{ startAt: 0 }, { startAt: 0 }, { startAt: 859 }]);
  save(1200);
  assert.equal(klass(row, 'computer-video-resume'), resume);
  assert.equal(resume.textContent, 'Resume 20:00');
  save(3580);
  assert.equal(klass(row, 'computer-video-resume'), undefined);
  save(900);
  searchFor(host, 'Search videos', 'movie');
  assert.ok(klass(tableRows(host)[0], 'computer-video-resume'));
  searchFor(host, 'Search videos', '');
  select(host, 'Video view', 'folders');
  event(cardsOf(host)[0]);
  event(klass(tableRows(host)[0], 'computer-video-resume'));
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 897);
  select(host, 'Video view', 'movies');
  const poster = cardsOf(host)[0];
  const wrapper = poster.parentElement;
  event(klass(wrapper, 'computer-video-resume'));
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 897);
  event(poster);
  const side = labelled(host, 'Movie details');
  assert.equal(klass(side, 'computer-video-resume').textContent, 'Resume 15:00');
  save(0);
  assert.equal(klass(host, 'computer-video-resume'), undefined);
  event(text(side, 'Play from the beginning'));
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 0);
});

test('an evicted video bookmark clears its mounted Resume button and returns focus to the row', t => {
  const storage = bookStorage(t);
  const records = Array.from({ length: 199 }, (_, i) => ({ id: 'computer:other-' + i, partKey: 'file', position: 300 }));
  records.push({ id: 'computer:movie', partKey: 'file', position: 600 });
  storage.set(PART_RESUME_KEY, JSON.stringify(records));
  const { host, doc } = setup(t, {
    items: [video('movie', { duration: 3600 })], folders: saved,
  });
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'videos');
  const row = tableRows(host)[0];
  klass(row, 'computer-video-resume').focus();
  rememberPartResume('computer:new', 'file', 900, partResumeGeneration());
  assert.equal(klass(row, 'computer-video-resume'), undefined);
  assert.equal(doc.activeElement, row);
});

test('opening a changed song scopes artwork invalidation and later selections keep every mounted cover', async (t) => {
  const entries = ['Alpha', 'Beta'].flatMap(name => [1, 2].map(n => audio(name + n, {
    rel: name + '/' + n + '.flac', album: name, has_cover: true, art_ver: 'before', mtime: 1,
  })));
  const library = createComputerLibrary({
    loadComputerLibrary: async () => ({ generation: 'live', revision: 1, folders: saved, items: [...entries] }),
    computerStatus: async () => idle,
    startComputerScan: async () => idle,
  });
  await library.openComputerLibrary();
  t.after(library.closeComputerLibrary);
  const replacement = Promise.withResolvers();
  const loadImage = t.mock.fn(async (_img, _source, { requireConnected }) => {
    if (!requireConnected) await replacement.promise;
  });
  const { host, app, emit } = setup(t, {}, { library, loadImage });
  event(text(host, 'Music 4'));
  select(host, 'Music view', 'folders');
  await settle();
  const cover = name => tag(cardsOf(host).find(card => text(card, name)), 'img');
  const before = [cover('Alpha'), cover('Beta')];
  const edited = { ...entries[0], mtime: 2, art_ver: 'after' };
  // The availability request on mount still holds the pre-edit snapshot.
  entries[0] = edited;
  const generation = library.getComputerLibrary().artGeneration;
  library.acceptPlayedEntry(edited.id, edited);
  await settle();
  assert.equal(library.getComputerLibrary().artGeneration, generation + 1, 'no stale rollback');
  assert.equal(cover('Alpha'), before[0], 'old pixels stay mounted until the replacement is ready');
  replacement.resolve();
  await settle();
  assert.ok(before[0] && before[1] && cover('Alpha') !== before[0], 'edited cover changed');
  assert.ok(cover('Beta') === before[1], 'sibling cover preserved');
  assert.deepEqual([...library.getComputerLibrary().artChange.ids], [edited.id]);
  event(cardsOf(host).find(card => text(card, 'Alpha')));
  await settle();
  const after = cover('Alpha');
  assert.ok(after, 'folder thumbnail alongside the open panel');
  const loads = loadImage.mock.callCount();
  const rows = tableRows(host).filter(row => text(row, 'Alpha1') || text(row, 'Alpha2'));
  assert.equal(rows.length, 2);
  event(rows[0], 'click', { ctrlKey: true });
  event(rows[1], 'click', { shiftKey: true });
  for (const row of rows) {
    event(row);
    app.currentItem = { id: text(row, 'Alpha1') ? 'computer:Alpha1' : 'computer:Alpha2' };
    emit('current-item', app.currentItem);
    emit('playing-change', true);
    library.acceptPlayedEntry(edited.id, { ...edited });
  }
  await settle();
  const hero = tag(klass(host, 'computer-album-hero'), 'img');
  assert.ok(hero);
  library.acceptPlayedEntry(edited.id, { ...edited, duration: 209, probed: true });
  await settle();
  assert.ok(tag(klass(host, 'computer-album-hero'), 'img') === hero, 'probe preserves the panel cover');
  assert.ok(cover('Alpha') === after, 'updated cover preserved');
  assert.equal(library.getComputerLibrary().items[0].art_ver, 'after');
  assert.ok(cover('Beta') === before[1], 'sibling cover preserved');
  assert.equal(loadImage.mock.callCount(), loads);
});

test('episode, favorite and duplicate playlist video actions preserve the selected queue index', async (t) => {
  const { mountComputerPlaylist } = await import('../src/modes/computer-playlist-view.js');
  await favoriteStorage(t);
  const episode = video('ep2', { title: 'Series', rel: 'Series.S01E02.mkv', season: 1, episode: 2 });
  const first = video('ep1', { title: 'Series', rel: 'Series.S01E01.mkv', season: 1, episode: 1 });
  addFavorite(makeComputerItem(episode));
  rememberPartResume('computer:ep2', 'file', 745, partResumeGeneration());
  const { host, play, doc } = setup(t, { items: [first, episode] }, { appState: getState });
  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'shows');
  event(cardsOf(host)[0]);
  const resume = node => klass(node, 'computer-video-resume');
  event(resume(host));
  assert.equal(play.mock.calls.at(-1).arguments[1], 1);
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 742);
  event(text(host, 'Favorites 1'));
  const favorite = tableRows(host)[0];
  event(favorite);
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 0);
  event(resume(favorite));
  assert.equal(play.mock.calls.at(-1).arguments[2].startAt, 742);
  const listHost = doc.createElement('div');
  const onPlay = t.mock.fn();
  const view = mountComputerPlaylist(listHost, { bindDrop() {}, onPlay, currentId: () => null });
  t.after(() => view.destroy());
  const playlist = { id: 'movies', name: 'Movies' };
  const entries = ['one', 'two'].map(playlistKey => ({ ...episode, playlistKey }));
  view.update(playlist, entries);
  const duplicate = tableRows(listHost)[1];
  event(duplicate);
  event(resume(duplicate));
  assert.deepEqual(onPlay.mock.calls.map(call => call.arguments.slice(2)), [
    [1, { startAt: 0 }], [1, { startAt: 742 }],
  ]);
  rememberPartResume('computer:ep2', null, 0, partResumeGeneration());
  assert.equal(Boolean(resume(favorite) || resume(listHost)), false);
});

test('album, folder, artist and genre headers sort the visible queue and restore headings', async (t) => {
  const { albumsOf, folderTree } = await import('../src/lib/computer-catalog.js');
  const { mountAlbumPage } = await import('../src/modes/computer-albums.js');
  const { mountFolderBrowser, mountMusicCollection, mountGroupedSongs, mountFolderSongs } =
    await import('../src/modes/computer-browse.js');
  const { doc, win, play } = setup(t, {});
  const first = audio('Tune 10', { track: '01', duration: 120, artist: 'Artist 2', rel: 'Z.flac' });
  const second = audio('tune 2', { track: '2/13', duration: 30, artist: 'artist 10', rel: 'B.flac' });
  const last = audio('Alpha', { track: '13', duration: 90, rel: 'A.flac', acodec: 'mp3', ext: 'mp3' });
  const next = audio('Final', { disc: '2/2', track: 1, duration: 12, rel: 'F.flac' });
  const items = [last, next, first, second];
  const [album] = albumsOf(items);
  const tree = folderTree(saved, items);
  const folder = tree.roots[0];
  const group = { key: 'band', title: 'Band', songs: items, entries: items };
  const opts = { play, currentId: () => null, technical: () => false, windowOptions: { win },
    query: '', empty: () => '', onBack() {}, onPlay: (i, opts, entries) => play(entries, i, opts) };
  const byTrack = [first, second, last, next];
  for (const [view, mount] of Object.entries({
    album: host => mountAlbumPage(host, album, opts),
    folder: host => mountFolderBrowser(host, tree, folder, { ...opts, kind: 'music' }),
    tree: host => mountFolderSongs(host, folder, opts),
    artist: host => mountMusicCollection(host, group, [album], { ...opts, type: 'artist' }),
    docked: host => mountGroupedSongs(host, 'artist', group, [album], opts),
    genre: host => mountGroupedSongs(host, 'genre', group, [album], opts),
  })) {
    const host = doc.createElement('section');
    doc.body.append(host);
    const screen = mount(host);
    const headings = view === 'genre' || view === 'album';
    const check = (column, expected, direction = 'ascending') => {
      const header = children(host).find(node => node.tagName === 'TH' && node.dataset.column === column);
      event(tag(header, 'button'));
      assert.equal(header.getAttribute('aria-sort'), direction, view);
      assert.equal(children(host).filter(node => node.getAttribute('aria-sort')).length, 1);
      assert.deepEqual(songTitles(host), expected.map(entry => entry.title), view + ' ' + column);
      const row = tableRows(host).find(row => text(row, expected[1].title));
      event(row, 'keydown', { key: 'Enter' });
      assert.deepEqual(play.mock.calls.at(-1).arguments.slice(0, 2), [expected, 1], view);
    };
    if (view === 'folder' || view === 'tree') {
      event(text(host, 'Play folder'));
      assert.deepEqual(play.mock.calls.at(-1).arguments[0], byTrack);
    }
    assert.equal(Boolean(klass(host, 'computer-disc')), headings);
    check('track', byTrack);
    check('track', [...byTrack].reverse(), 'descending');
    assert.equal(klass(host, 'computer-disc'), undefined);
    check('title', [last, next, second, first]);
    check('title', [first, second, next, last], 'descending');
    check('format', view === 'artist' || view === 'docked' ? [next, first, second, last] : [first, second, next, last]);
    if (view === 'folder' || view === 'artist') check('artist', [last, next, first, second]);
    check('length', [next, second, last, first]);
    if (view === 'album' || view === 'artist' || view === 'folder') {
      screen.updateQuery('tune');
      assert.deepEqual(songTitles(host), [second.title, first.title], view);
      const header = children(host).find(node => node.tagName === 'TH' && node.dataset.column === 'length');
      assert.equal(header.getAttribute('aria-sort'), 'ascending', view);
      event(tableRows(host).at(-1), 'click');
      assert.deepEqual(play.mock.calls.at(-1).arguments.slice(0, 2), [[second, first], 1], view);
      screen.updateQuery('alpha');
      event(tableRows(host).at(-1), 'click');
      assert.deepEqual(play.mock.calls.at(-1).arguments.slice(0, 2), [[last], 0], view);
      screen.updateQuery('');
    }
    assert.equal(klass(host, 'computer-disc'), undefined);
    const action = text(host, 'Play folder') || text(host, 'Play all') || text(host, 'Play');
    if (action) {
      event(action);
      assert.deepEqual(play.mock.calls.at(-1).arguments[0], [next, second, last, first]);
    }
    check('track', byTrack);
    assert.equal(Boolean(klass(host, 'computer-disc')), headings);
    assert.deepEqual(album.tracks, byTrack);
    screen.destroy();
    host.remove();
  }
});

test('song columns fit content and resize independently without sorting', async t => {
  const { mountComputerTable, AUDIO_COLUMNS } = await import('../src/modes/computer-table.js');
  const { doc } = setup(t, {});
  const host = doc.createElement('div');
  let refit;
  doc.defaultView = { ResizeObserver: class {
    constructor(fn) { refit ||= fn; }
    observe() {}
    disconnect() {}
  } };
  const onSort = t.mock.fn();
  const mount = () => mountComputerTable(host, {
    columns: AUDIO_COLUMNS, layout: 'resize-test', label: 'Songs', onSort, technical: () => false, currentId: () => '',
  });
  const data = Array.from({ length: 100 }, (_, index) => audio('Track ' + index, { album: 'Album', year: 2020 }));
  data[51].artist = 'The longest artist name in the table';
  const table = mount();
  table.update(data);
  const cols = () => tag(host, 'colgroup').children.map(col => parseInt(col.style.width, 10));
  assert.equal(cols().reduce((a, b) => a + b), 1024);
  assert.ok(cols()[3] >= data[51].artist.length * 8 + 24);
  const first = cols()[2];
  table.viewport.clientWidth = 800;
  refit();
  assert.ok(cols()[2] < first);
  const handle = labelled(host, 'Resize Title');
  assert.equal(handle.getAttribute('role'), 'separator');
  assert.equal(labelled(host, 'Resize Favorite'), undefined);
  const pointer = (type, clientX) => event(handle, type, { button: 0, pointerId: 1, clientX, bubbles: true });
  let captured;
  handle.setPointerCapture = id => { captured = id; };
  handle.hasPointerCapture = id => id === captured;
  handle.releasePointerCapture = () => { captured = null; };
  pointer('pointerdown', 100);
  pointer('pointermove', -500);
  assert.ok(cols()[2] >= 120);
  pointer('pointermove', 750);
  pointer('pointerup', 750);
  const wide = cols()[2];
  table.viewport.clientWidth = 1200;
  refit();
  assert.equal(cols()[2], wide);
  pointer('click', 750);
  pointer('dblclick', 750);
  assert.ok(cols()[2] < wide);
  assert.ok(cols()[2] >= data[0].title.length * 8 + 24);
  assert.equal(onSort.mock.callCount(), 0);
  const fitted = cols();
  table.destroy();
  const again = mount();
  again.update(data);
  assert.equal(cols()[2], fitted[2]);
  assert.notDeepEqual(cols(), fitted, 'automatic columns adapt to the remounted viewport');
  again.destroy();
});

test('Track sort follows numbered search hits and ignores clicks without a valid tag', async t => {
  const { mountFolderBrowser } = await import('../src/modes/computer-browse.js');
  const { folderTree } = await import('../src/lib/computer-catalog.js');
  const { doc, win } = setup(t, {});
  const host = doc.createElement('section');
  const tree = folderTree(saved, [0, -1, '99bad', '3/12'].map((track, index) =>
    audio(index === 3 ? 'Tagged' : 'Plain ' + index, { track, rel: index + '.flac' })));
  const page = mountFolderBrowser(host, tree, tree.roots[0], {
    kind: 'music', query: '', onBack() {}, windowOptions: { win }, currentId: () => '', technical: () => false,
  });
  const header = name => children(host).find(node => node.tagName === 'TH' && node.dataset.column === name);
  const track = header('track');
  const button = tag(track, 'button');
  assert.equal(button.disabled, false);
  event(button);
  assert.equal(track.getAttribute('aria-sort'), 'ascending');
  page.updateQuery('Plain');
  assert.ok(button.disabled);
  assert.equal(button.title, 'No track numbers in this list');
  assert.equal(track.getAttribute('aria-sort'), null);
  for (const key of ['title', 'artist', 'album', 'length', 'format']) {
    event(tag(header(key), 'button'));
    event(button);
    assert.equal(header(key).getAttribute('aria-sort'), 'ascending');
  }
  page.updateQuery('');
  assert.equal(button.disabled, false);
  event(button);
  assert.equal(track.getAttribute('aria-sort'), 'ascending');
  page.destroy();
});

test('Computer card actions and row EQ hide only at rest on fine hover pointers outside forced colors', () => {
  const css = readCssSync('src/styles/computer.css').replace(/\s+/g, ' ');
  const hide = css.match(/@media \(hover: hover\) and \(pointer: fine\) and \(forced-colors: none\) \{ ([^{}]+) \{ ([^{}]+) \} \}/);
  assert.ok(hide, 'primary mouse capabilities govern visibility even with a secondary touchscreen');
  const idle = ':not(:hover):not(:focus-within)';
  const inactiveEq = ':not(.is-pinned):not(.is-inherited)';
  assert.deepEqual(new Set(hide[1].split(/, (?![^()]*\))/)), new Set([
    `.computer-file-card${idle} > .computer-star:not(.is-fav)`,
    `.computer-folder-card${idle} > .computer-folder-rename`,
    `:is(.computer-file-card, .computer-rail-recent > li)${idle} > .computer-eq-card${inactiveEq}`,
    `.computer-table tr${idle} .computer-eq-row${inactiveEq}`,
  ]));
  assert.match(hide[2], /\bopacity: 0;/);
  assert.match(hide[2], /\bpointer-events: none;/);
  assert.doesNotMatch(css.replace(hide[0], ''), /\.(?:computer-star|computer-folder-rename|computer-eq-card|computer-eq-row)\b[^{}]*\{[^{}]*(?:\bopacity|\bpointer-events):/,
    'the idle rule is the only visibility and hit-testing override for these controls');
  for (const rule of [
    /\.computer-file-card > \.computer-star \{[^}]*transition: opacity /,
    /\.computer-folder-rename \{[^}]*transition: opacity /,
    /\.btn\.computer-eq-card, \.btn\.computer-eq-row \{[^}]*transition: opacity /,
  ]) assert.match(css, rule);
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{ ([^{}]+) \{ transition: none; \} \}/g);
  assert.ok(reduced?.some(rule => ['.computer-file-card > .computer-star', '.computer-folder-rename', '.btn.computer-eq-card', '.btn.computer-eq-row']
    .every(selector => rule.includes(selector))), 'reduced motion disables each action fade');
});

test('music group cards, heroes and subfolders share partial and full favorites', async t => {
  await favoriteStorage(t);
  const items = ['A', 'B', 'C'].map(id => audio(id, {
    album: id === 'C' ? 'Other' : 'Record',
    rel: 'Band/' + (id === 'C' ? 'Other' : 'Record') + '/' + id + '.flac', genre: 'Rock',
  }));
  const { host, play } = setup(t, { items }, { appState: getState });
  event(text(host, 'Music 3'));
  searchFor(host, 'Search music', '');
  const check = (button, active) => {
    assert.equal(button.getAttribute('aria-pressed'), String(active));
    assert.equal(button.classList.contains('is-fav'), active);
  };
  for (const view of ['albums', 'artists', 'genres', 'folders']) {
    select(host, 'Music view', view);
    const card = view === 'albums' ? cardsOf(host).find(tile => text(tile, 'Record')) : cardsOf(host)[0];
    const wrapper = card.parentElement;
    assert.equal(klass(wrapper, 'computer-eq-card').parentElement, wrapper);
    if (view === 'folders') {
      assert.match(wrapper.className, /\bcomputer-folder-card\b/);
      assert.equal(klass(wrapper, 'computer-folder-rename').parentElement, wrapper);
    }
    const star = cardStar(card);
    check(star, false);
    assert.ok(event(star, 'click', { bubbles: true }).cancelBubble);
    check(star, true);
    assert.equal(getState().favorites.length, view === 'albums' ? 2 : 3, view);
    event(card);
    const panel = klass(host, 'computer-music-panel');
    const hero = klass(klass(panel, 'computer-album-actions'), 'computer-star');
    check(hero, true);
    if (view === 'albums') {
      const row = tableRows(panel).find(node => text(node, 'A'));
      const songStar = klass(row, 'computer-star');
      event(songStar);
      check(star, false);
      check(hero, false);
      event(songStar);
      check(star, true);
      check(hero, true);
    }
    if (view === 'folders') {
      const row = tableRows(panel).find(node => text(node, 'Record'));
      const sub = klass(klass(row, 'computer-star-column'), 'computer-star');
      check(sub, true);
      event(sub);
      assert.deepEqual(getState().favorites.map(item => item.id), ['computer:C']);
      check(star, false);
      check(hero, false);
      event(hero);
      check(sub, true);
    }
    event(hero);
    check(star, false);
    assert.equal(getState().favorites.length, 0);
    event(text(panel, 'Close'));
  }
  assert.equal(play.mock.callCount(), 0);
  const css = readCssSync('src/styles/computer.css');
  assert.match(css, /\.computer-folder-card > \.computer-star \{ inset-inline-end: 42px;/);
  assert.match(css, /\.computer-folder-rename \{[^}]+inset-inline-end: 8px;[^}]+width: 28px;/);
  assert.match(css, /\.computer-eq-card \{[^}]+inset-inline-start: 6px;/);
});

test('book author, genre, multi-file book and show cards and headers toggle whole groups', async t => {
  await favoriteStorage(t);
  const books = [1, 2].map(track => audio('Part ' + track, { track, ext: 'm4b', artist: 'Writer', genre: 'Mystery' }));
  const episodes = [1, 2].map(episode => video('Episode ' + episode, {
    rel: 'Series.S01E0' + episode + '.mkv', season: 1, episode, show: 'Series',
  }));
  const { host } = setup(t, { items: [...books, ...episodes] }, { appState: getState });
  for (const view of ['authors', 'genres', 'books', 'shows']) {
    const shows = view === 'shows';
    event(text(host, shows ? 'Videos 2' : 'Audiobooks 2'));
    select(host, shows ? 'Video view' : 'Audiobook view', view);
    const card = cardsOf(host)[0];
    const star = cardStar(card);
    event(star);
    assert.equal(getState().favorites.length, 2, view);
    assert.equal(star.getAttribute('aria-pressed'), 'true');
    event(card);
    const header = klass(klass(host, 'computer-detail-header'), 'computer-star');
    assert.equal(header.getAttribute('aria-pressed'), 'true');
    event(header);
    assert.equal(getState().favorites.length, 0);
    event(text(host, 'Back'));
  }
});

test('reused album cards and folder rows replace their favorite targets', async t => {
  await favoriteStorage(t);
  const { mountAlbumGrid } = await import('../src/modes/computer-albums.js');
  const { mountComputerTable, AUDIO_COLUMNS } = await import('../src/modes/computer-table.js');
  const { albumsOf } = await import('../src/lib/computer-catalog.js');
  const { doc, win } = setup(t, {});
  const host = doc.createElement('div');
  const options = { windowOptions: { win }, currentId: () => null, technical: () => false };
  const grid = mountAlbumGrid(host, options);
  const a = audio('First');
  const b = audio('Second');
  grid.update(albumsOf([a]));
  const star = klass(host, 'computer-star');
  event(star);
  grid.markFavorites();
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  grid.update(albumsOf([b]), 0, null, { reuse: true });
  assert.ok(star === klass(host, 'computer-star'));
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  event(star);
  assert.ok(isFavorite('computer:Second'));
  grid.destroy();
  const table = mountComputerTable(host, { ...options, tree: true, columns: AUDIO_COLUMNS,
    layout: 'panel-songs', folderEntries: folder => folder.entries });
  const bind = entry => table.update([], null, 0, null, [{
    key: entry.id, folder: { title: entry.title, path: entry.title, entries: [entry] },
  }]);
  bind(a);
  const rowStar = klass(host, 'computer-star');
  bind(b);
  const rebound = klass(host, 'computer-star');
  assert.ok(rowStar === rebound);
  assert.match(rebound.getAttribute('aria-label'), /Second/);
  event(rebound);
  assert.ok(isFavorite('computer:First'));
  assert.ok(!isFavorite('computer:Second'));
  table.update([], null, 0, null, [{
    key: 'offline', folder: { title: 'Offline', path: 'offline', offline: true, entries: [] },
  }]);
  assert.ok(rowStar === klass(host, 'computer-star'));
  assert.equal(rowStar.hidden, true);
  assert.equal(rowStar.getAttribute('aria-pressed'), 'false');
  event(rowStar);
  assert.ok(isFavorite('computer:First'));
  table.destroy();
});

test('video and audiobook folder cards stay in sync with the folder detail star', async t => {
  await favoriteStorage(t);
  const items = [video('First'), video('Last'), ...['Novel', 'Story'].map(album =>
    audio(album, { album, ext: 'm4b', rel: 'Books/' + album + '.m4b' }))];
  const { host } = setup(t, { items }, { appState: getState });
  for (const [tab, view] of [['Videos 2', 'Video view'], ['Audiobooks 2', 'Audiobook view']]) {
    event(text(host, tab));
    select(host, view, 'folders');
    const card = cardsOf(host)[0];
    const star = cardStar(card);
    event(star);
    assert.equal(getState().favorites.length, 2);
    event(card);
    const header = klass(klass(host, 'computer-detail-header'), 'computer-star');
    assert.equal(header.getAttribute('aria-pressed'), 'true');
    event(header);
    assert.equal(getState().favorites.length, 0);
    event(text(host, 'Back'));
    assert.equal(klass(cardsOf(host)[0].parentElement, 'computer-star').getAttribute('aria-pressed'), 'false');
  }
});

test('movie Resume follows startup, play, pause, switch and stop without live ticks', async t => {
  const { setCurrentItem, setPlaying, setStartingVideo } = await import('../src/lib/state.js');
  bookStorage(t);
  const movie = video('movie', { duration: 3600 });
  const item = makeComputerItem(movie);
  const { host, doc } = setup(t, { items: [movie], folders: saved });
  t.after(() => { setStartingVideo(null); setPlaying(false); setCurrentItem(null); });
  event(text(host, 'Videos 1'));
  select(host, 'Video view', 'videos');
  const row = tableRows(host)[0];
  const resume = () => klass(row, 'computer-video-resume');
  const save = seconds => rememberPartResume(item.id, 'file', seconds, partResumeGeneration());
  save(200);
  resume().focus();
  setStartingVideo(item.id);
  assert.equal(doc.activeElement, row);
  setCurrentItem(item);
  assert.equal(resume(), undefined);
  setPlaying(true);
  setStartingVideo(null);
  save(300);
  assert.equal(resume(), undefined);
  setPlaying(false);
  assert.equal(resume().textContent, 'Resume 5:00');
  setPlaying(true);
  save(400);
  assert.equal(resume(), undefined);
  setCurrentItem({ id: 'computer:other' });
  assert.equal(resume().textContent, 'Resume 6:40');
  setCurrentItem(item);
  assert.equal(resume(), undefined);
  setCurrentItem(null);
  assert.equal(resume().textContent, 'Resume 6:40');
});

test('column picker keeps sort fields stable across visibility changes, remount and resets', async t => {
  const { normalizeSettings } = await import('../src/lib/state.js');
  const { resetComputerSessionViewForTests } = await import('../src/modes/computer.js');
  resetComputerSessionViewForTests();
  const { host, doc, app } = setup(t, { items: [
    audio('A', { size: 9999, bitrate: 128000, genre: 'Rock' }),
    audio('B', { size: 100, bitrate: 320000, genre: 'Jazz' }),
  ] });
  select(host, 'Music view', 'songs');
  const header = () => tag(host, 'thead').children[0];
  const fields = () => dataCells(header()).map(th => th.dataset.column);
  const defaults = fields();
  const dialog = () => klass(doc.body, 'computer-columns-picker');
  assert.equal(event(header(), 'contextmenu').defaultPrevented, true);
  assert.equal(labelled(dialog(), 'Title').disabled, true);
  assert.equal(labelled(dialog(), 'Title').checked, true);
  for (const name of ['Size', 'Genre', 'Artist', 'Bitrate', 'Year', 'Format']) {
    const input = labelled(dialog(), name);
    assert.ok(input, name + ' missing from ' + children(dialog()).map(node => node.getAttribute('aria-label')).filter(Boolean));
    input.checked = !input.checked;
    event(input, 'change');
    assert.equal(fields().includes(name.toLowerCase()), input.checked);
  }
  assert.deepEqual(app.settings.computerTableColumns.audio, fields());
  assert.deepEqual(normalizeSettings({ computerTableColumns: {
    audio: ['artist', 'artist', 'computer:local', 'D:\\Music', 'quality'], videos: ['bitrate', 'size'],
    'D:\\Music': ['title'], playlist: 'bad',
  } }).computerTableColumns, { audio: ['title', 'artist'], videos: ['title', 'size'] });
  event(doc, 'keydown', { key: 'Escape' });
  assert.equal(dialog(), undefined);
  assert.equal(doc.activeElement, labelled(host, 'Columns'));
  event(text(header(), 'Size'));
  assert.deepEqual(songTitles(host), ['B', 'A']);
  assert.equal(text(header(), 'Size').parentElement.getAttribute('aria-sort'), 'ascending');
  event(text(header(), 'Bitrate'));
  assert.deepEqual(songTitles(host), ['A', 'B']);
  const saved = fields();
  select(host, 'Music view', 'albums');
  select(host, 'Music view', 'songs');
  assert.deepEqual(fields(), saved);
  event(labelled(host, 'Columns'));
  event(text(dialog(), 'Reset defaults'));
  assert.deepEqual(fields(), defaults);
  assert.deepEqual(app.settings.computerTableColumns, {});
  event(doc, 'pointerdown', { target: host });
  assert.equal(dialog(), undefined);
});

test('manual shrink, drag expansion, fit, reset and wheel gestures respect viewport boundaries', async t => {
  const { mountComputerTable, SONG_COLUMNS } = await import('../src/modes/computer-table.js');
  const { doc } = setup(t, {});
  const host = doc.createElement('div');
  const table = mountComputerTable(host, {
    columns: SONG_COLUMNS, layout: 'songs', label: 'Songs', technical: () => false, currentId: () => '',
    windowOptions: { appState: () => ({ settings: {} }) },
  });
  const view = table.viewport;
  view.clientWidth = 1300;
  table.update([audio('Song')]);
  const handle = labelled(host, 'Resize Title');
  const widths = () => tag(host, 'colgroup').children.map(col => parseInt(col.style.width, 10));
  const total = () => widths().reduce((a, b) => a + b);
  const original = widths();
  event(handle, 'keydown', { key: 'ArrowLeft' });
  assert.equal(widths()[1], original[1] - 10);
  assert.equal(total(), view.clientWidth);
  event(handle, 'dblclick');
  assert.equal(total(), view.clientWidth);
  event(labelled(host, 'Columns'));
  event(text(doc.body, 'Reset column widths'));
  assert.deepEqual(widths(), original);
  event(doc, 'keydown', { key: 'Escape' });
  handle.setPointerCapture = () => {};
  event(handle, 'pointerdown', { pointerId: 1, button: 0, clientX: 200 });
  event(handle, 'pointermove', { pointerId: 1, clientX: 100 });
  assert.equal(total(), view.clientWidth);
  event(handle, 'pointermove', { pointerId: 1, clientX: 500 });
  event(handle, 'pointerup', { pointerId: 1 });
  assert.equal(total(), 1600);
  view.scrollWidth = total();
  view.scrollHeight = 900;
  const wheel = extra => event(view, 'wheel', { deltaY: 50, ...extra }).defaultPrevented;
  assert.equal(wheel({}), false);
  assert.equal(wheel({ shiftKey: true }), true);
  assert.equal(view.scrollLeft, 50);
  assert.equal(wheel({ target: handle }), true);
  assert.equal(view.scrollLeft, 100);
  assert.equal(wheel({ deltaX: 12 }), false);
  view.scrollHeight = view.clientHeight + 1;
  assert.equal(wheel({ deltaMode: 1, deltaY: 2 }), true);
  assert.equal(view.scrollLeft, 132);
  assert.equal(wheel({ deltaY: 400 }), true);
  assert.equal(view.scrollLeft, 300);
  assert.equal(wheel({}), false);
  assert.equal(wheel({ shiftKey: true }), false);
  assert.equal(wheel({ shiftKey: true, deltaY: -10 }), true);
  assert.equal(view.scrollLeft, 290);
  event(handle, 'dblclick');
  assert.equal(total(), 1300);
  event(handle, 'keydown', { key: 'ArrowRight' });
  table.destroy();
  assert.equal(getEventListeners(view, 'wheel').length, 0);
});

test('video picker preserves the title, formats, manual refit and dialog cleanup', async t => {
  const { mountComputerTable, VIDEO_COLUMNS } = await import('../src/modes/computer-table.js');
  const { doc } = setup(t, {});
  const host = doc.createElement('div');
  const app = { settings: { computerTableColumns: { audio: ['title', 'genre'] } } };
  const table = mountComputerTable(host, {
    columns: VIDEO_COLUMNS, layout: 'videos', label: 'Videos', technical: () => false, currentId: () => '',
    windowOptions: { appState: () => app },
  });
  const rows = [video('Movie', { year: 2020, ext: 'mp4' })];
  table.update(rows);
  event(tag(host, 'thead'), 'contextmenu');
  const dialog = klass(doc.body, 'computer-columns-picker');
  assert.equal(labelled(dialog, 'Bitrate'), undefined);
  for (const name of ['Format', 'Quality', 'Year', 'Size', 'Length']) {
    const check = labelled(dialog, name);
    check.checked = !check.checked;
    event(check, 'change');
  }
  assert.deepEqual(app.settings.computerTableColumns, { audio: ['title', 'genre'], videos: ['title', 'format'] });
  assert.deepEqual(dataCells(tableRows(host)[0]).map(cell => cell.dataset.column), ['title', 'format']);
  for (const name of ['Title', 'Format']) event(labelled(host, 'Resize ' + name), 'dblclick');
  table.viewport.clientWidth = 1440;
  table.update(rows);
  assert.equal(tag(host, 'table').style.width, '1440px');
  const format = labelled(dialog, 'Format');
  format.checked = false;
  event(format, 'change');
  event(labelled(host, 'Resize Title'), 'keydown', { key: 'ArrowLeft' });
  assert.equal(tag(host, 'table').style.width, '1440px');
  table.destroy();
  assert.equal(klass(doc.body, 'computer-columns-picker'), undefined);
});

test('portable column preferences omit all non-generic values even before settings load', async () => {
  const { portableProfileValue } = await import('../src/lib/profile-storage.js');
  const raw = JSON.stringify({ theme: 'dark', computerTableColumns: {
    audio: ['C:/Music', 'computer:local', 'dropped:test', 'genre', 'genre', { title: 'secret' }],
    videos: ['bitrate', 'size'], 'C:/Music': ['title'],
  } });
  for (const key of ['worldmedia.settings.v1', 'worldmedia.settings-extra.v1']) {
    assert.deepEqual(JSON.parse(portableProfileValue(key, raw)), {
      theme: 'dark', computerTableColumns: { audio: ['title', 'genre'], videos: ['title', 'size'] },
    });
  }
});
