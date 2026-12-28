import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderComputer } from '../src/modes/computer.js';
import { purgeComputerArtworkCaches, purgeComputerArtworkFor } from '../src/lib/artwork.js';
import { computerSearchHits, folderTree, prepareEntrySearch } from '../src/lib/computer-catalog.js';
import { folderCoverSource, searchFolders, topFolders } from '../src/modes/computer-browse.js';
import {
  computerRailGeometry, computerRailMinimum, DEFAULT_GUTTER, MOVIE_TILE_STRIDE, MUSIC_TILE_STRIDE,
  RAIL_GAP, RAIL_MIN_LAYOUT_WIDTH, TILE_GAP,
} from '../src/modes/computer-music-panel.js';
import { clearComputerDragPayload, COMPUTER_DRAG_TYPE } from '../src/lib/computer-selection.js';
import { FakeElement } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a folder on a drive that is not connected still asks for its cached cover', () => {
  const folder = { key: JSON.stringify(['music', 'Albums']), artEntryId: 'abc123', start: 0, end: 4 };
  assert.equal(folderCoverSource(folder), '/api/v1/computer/art/abc123?folder=1');
  assert.equal(folderCoverSource({ ...folder, offline: true }), '/api/v1/computer/art/abc123?folder=1');
  assert.equal(folderCoverSource({ ...folder, offline: true, end: 0 }), '');
  // Offline album cards keep the item's own art rule instead of hiding the picture.
  assert.match(read('src/modes/computer-albums.js'),
    /disconnected \? \{ \.\.\.item, error, artError: 'artError' in item \? item\.artError : item\.error \}/);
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
const regions = (host, label) => children(host).find((node) => node.getAttribute('role') === 'region' && node.getAttribute('aria-label') === label);
const cardsOf = (host) => children(host).filter((node) => node.className?.split(' ').includes('computer-album-card'));
const cardTitled = (host, title) => cardsOf(host).find((card) => klass(card, 'computer-card-title')?.textContent === title);
const tableRows = (host) => tag(host, 'tbody').children.filter((row) => row.getAttribute('aria-hidden') !== 'true'
  && row.className !== 'computer-inline-header');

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

const audio = (id, fields = {}) => ({
  id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
  rel: `Record/${id}.flac`, duration: 180, ext: 'flac', probed: true,
  ...fields,
});
const video = (id, fields = {}) => ({
  id, kind: 'video', title: id, folder: 'music', rel: `Films/${id}.mkv`, duration: 2520, ...fields,
});

// Twelve one-song albums, added in order, plus a starred-style audiobook that
// Shuffle all must leave out.
function library12() {
  return [
    ...Array.from({ length: 12 }, (_, index) => audio(`Song ${index}`, {
      album: `Album ${index}`, rel: `Album ${index}/01.flac`, mtime: index + 1,
    })),
    audio('Book', { ext: 'm4b', album: 'Book', rel: 'Books/Book.m4b' }),
  ];
}

function setup(t, items, folders = saved, { loadImage = async () => {} } = {}) {
  const doc = new EventTarget();
  doc.createElement = (tagName) => Object.assign(new Node('', tagName), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  doc.body.focus();
  const app = doc.createElement('div');
  doc.getElementById = (id) => (id === 'app' ? app : null);
  const win = new EventTarget();
  const observers = new Set();
  win.requestAnimationFrame = () => 0;
  win.cancelAnimationFrame = () => {};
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
  const appState = { currentItem: null, settings: {} };
  let state = { revision: 1, artGeneration: 0, loaded: true, folders, items, error: '', status: idle };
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
  const mount = (extra = {}) => renderComputer(host, {
    doc, win, library, appState: () => appState, onState, play, loadImage, ...extra,
  });
  mount();
  t.after(() => emit('mode-change', 'library'));
  const music = items.filter((item) => item.kind === 'audio' && item.ext !== 'm4b').length;
  event(text(host, `Music ${music}`));
  searchFor(host, 'Search music', '');
  select(host, 'Music view', 'albums');
  const layout = klass(host, 'computer-results-layout');
  const observerFor = (node) => [...observers].find((observer) => observer.node === node);
  // Gives the results area a laid-out box and lets its ResizeObserver fire.
  function size(width) {
    layout.clientWidth = width;
    layout.getBoundingClientRect = () => ({ left: 0, right: width, top: 0, bottom: 600, width, height: 600 });
    // The Computer page has 20px of padding on the right of the results.
    app.getBoundingClientRect = () => ({ left: 0, right: width + 20, top: 0, bottom: 700, width: width + 20, height: 700 });
    observerFor(layout)?.resize();
  }
  return { doc, host, app, appState, emit, play, layout, observers, observerFor, size, library, mount };
}

// As in a browser: every results area (also the one built on a return to the
// tab) has a box of the given width, and a grid viewport is only as wide as
// the column the docked rail leaves it.
function trackDockedWidth(doc, host, width) {
  const gridWidth = () => {
    const layout = klass(host, 'computer-results-layout');
    return layout?.classList.contains('has-docked-rail') ? Number.parseFloat(layout.style['--computer-grid-w']) : width;
  };
  const fit = (node) => {
    Object.defineProperty(node, 'clientWidth', {
      configurable: true,
      get() { return this.className?.split(' ').includes('computer-viewport') ? gridWidth() : width; },
      set(value) { Object.defineProperty(this, 'clientWidth', { value, writable: true, configurable: true }); },
    });
    node.getBoundingClientRect = () => ({ left: 0, right: width, top: 0, bottom: 600, width, height: 600 });
  };
  for (const node of children(host)) fit(node);
  const create = doc.createElement;
  doc.createElement = (tagName) => {
    const node = create(tagName);
    fit(node);
    return node;
  };
}

test('rail geometry snaps the grid to whole tile columns with no dead strip at common widths', () => {
  assert.equal(MUSIC_TILE_STRIDE, 156 + TILE_GAP);
  assert.equal(MOVIE_TILE_STRIDE, 144 + TILE_GAP);
  const expected = {
    1024: { columns: 4, grid: 670, rail: 342 },
    1280: { columns: 5, grid: 838, rail: 430 },
    1440: { columns: 6, grid: 1006, rail: 422 },
    1920: { columns: 8, grid: 1342, rail: 566 },
    2560: { columns: 11, grid: 1846, rail: 702 },
    3840: { columns: 19, grid: 3190, rail: 638 },
  };
  for (const [key, want] of Object.entries(expected)) {
    const width = Number(key);
    const geometry = computerRailGeometry(width);
    assert.deepEqual({ columns: geometry.columns, grid: geometry.grid, rail: geometry.rail }, want, `width ${width}`);
    // The grid holds exactly N cards and N - 1 gaps beside its scrollbar gutter.
    const content = geometry.grid - DEFAULT_GUTTER;
    assert.equal(content, geometry.columns * 156 + (geometry.columns - 1) * TILE_GAP, `no dead strip at ${width}`);
    // The tile window (computer-window.js) fits the same number of columns.
    assert.equal(Math.floor((content + TILE_GAP) / MUSIC_TILE_STRIDE), geometry.columns);
    // The rail takes all the rest, at least its minimum and less than one more column.
    assert.equal(geometry.grid + RAIL_GAP + geometry.rail, width);
    assert.ok(geometry.rail >= geometry.railMin, `rail minimum at ${width}`);
    assert.ok(geometry.rail < geometry.railMin + MUSIC_TILE_STRIDE, `no spare column at ${width}`);
    assert.equal(geometry.railMin, Math.min(580, Math.max(320, width * 0.24 - 48)));
    // Same inputs, same answer: only a resize can change the split.
    assert.deepEqual(computerRailGeometry(width), geometry);
  }
});

test('rail geometry covers Large video, movie posters, other gutters and the narrow cut-off', () => {
  const large = computerRailGeometry(1920, { large: true });
  assert.equal(computerRailMinimum(1920, true), 768);
  assert.deepEqual({ columns: large.columns, grid: large.grid, rail: large.rail }, { columns: 6, grid: 1006, rail: 902 });
  assert.ok(large.rail >= 0.4 * 1920);
  for (const width of [1024, 1280, 1440, 1920, 2560, 3840]) {
    const normal = computerRailGeometry(width);
    const wide = computerRailGeometry(width, { large: true });
    assert.ok(wide.rail >= normal.rail, `Large video never shrinks the rail at ${width}`);
    assert.equal((wide.grid - DEFAULT_GUTTER + TILE_GAP) % MUSIC_TILE_STRIDE, 0);
  }
  const movies = computerRailGeometry(1920, { stride: MOVIE_TILE_STRIDE });
  assert.deepEqual({ columns: movies.columns, grid: movies.grid, rail: movies.rail }, { columns: 9, grid: 1402, rail: 506 });
  assert.equal(movies.grid - DEFAULT_GUTTER, 9 * 144 + 8 * TILE_GAP);
  const overlay = computerRailGeometry(1920, { gutter: 0 });
  assert.equal(overlay.grid, 8 * MUSIC_TILE_STRIDE - TILE_GAP);
  assert.equal(RAIL_MIN_LAYOUT_WIDTH, 720);
  assert.equal(computerRailGeometry(719), null);
  assert.equal(computerRailGeometry(0), null);
  const smallest = computerRailGeometry(720);
  assert.deepEqual({ columns: smallest.columns, grid: smallest.grid, rail: smallest.rail }, { columns: 2, grid: 334, rail: 374 });
});

test('the docked rail keeps the grid width through pin, swap, Close and Escape', (t) => {
  const { doc, host, app, layout, size } = setup(t, library12());
  const panel = klass(host, 'computer-music-panel');
  assert.ok(panel.hidden, 'an unmeasured results area has no rail yet');
  size(1920);
  assert.ok(layout.classList.contains('has-docked-rail'));
  assert.equal(layout.classList.contains('is-music-panel-compact'), false);
  assert.equal(layout.dataset.rail, 'music');
  assert.equal(layout.style['--computer-grid-w'], '1366px');
  assert.equal(layout.style['--computer-rail-w'], '542px');
  assert.equal(app.style['--computer-rail-w'], '542px');
  assert.equal(app.style['--computer-rail-right'], '20px');
  assert.equal(panel.hidden, false, 'the rail is never empty');

  const writes = [];
  const setProperty = layout.style.setProperty;
  layout.style.setProperty = function (name, value) {
    writes.push(name);
    return setProperty.call(this, name, value);
  };
  const tiles = klass(host, 'computer-album-grid');
  const columns = tiles.style.gridTemplateColumns;
  const card = cardTitled(host, 'Album 3');
  event(card);
  assert.equal(regions(host, 'Songs in Album 3'), panel);
  assert.equal(card.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, text(panel, 'Close'));
  event(cardTitled(host, 'Album 4'));
  assert.equal(regions(host, 'Songs in Album 4'), panel);
  event(text(panel, 'Close'));
  assert.equal(panel.hidden, false, 'Close unpins instead of collapsing the rail');
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  assert.equal(doc.activeElement, cardTitled(host, 'Album 4'));
  event(cardTitled(host, 'Album 5'));
  doc.body.focus();
  doc.fullscreenElement = { id: 'video-dock' };
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, false);
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Album 5');
  doc.fullscreenElement = null;
  assert.ok(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented);
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  assert.deepEqual(writes, [], 'pinning and closing never touch the grid or rail widths');
  assert.equal(tiles.style.gridTemplateColumns, columns);
  assert.ok(layout.classList.contains('has-docked-rail'));

  // Only a resize or the Large video switch moves the split.
  app.classList.add('video-large');
  size(1920);
  assert.equal(layout.style['--computer-grid-w'], '1030px');
  assert.equal(app.style['--computer-rail-w'], '878px');
  app.classList.remove('video-large');
  size(2560);
  assert.equal(layout.style['--computer-grid-w'], '1870px');
  assert.equal(app.style['--computer-rail-w'], '678px');
});

test('Recently added follows root availability even when the indexed files do not change', (t) => {
  const folders = [...saved, { id: 'backup', path: 'E:\\Backup', available: false }];
  const { host, library, size } = setup(t, [
    audio('copy', { folder: 'backup', album: 'RECORD', mtime: 10 }),
    audio('original', { album: 'Record', mtime: 1 }),
    video('film-copy', { folder: 'backup', title: 'FILM', year: 2000, mtime: 10 }),
    video('film', { title: 'Film', year: 2000, mtime: 1 }),
  ], folders);
  size(1440);
  const recentTitles = panel => children(panel).filter(node => node.className === 'computer-rail-card')
    .map(node => klass(node, 'computer-rail-card-title').textContent);
  const swapped = folders.map(folder => ({ ...folder, available: !folder.available }));
  const music = klass(host, 'computer-music-panel');
  assert.deepEqual(recentTitles(music), ['Record']);
  library.change({ folders: swapped });
  assert.deepEqual(recentTitles(music), ['RECORD']);
  library.change({ folders });
  assert.deepEqual(recentTitles(music), ['Record']);
  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'movies');
  assert.deepEqual(recentTitles(labelled(host, 'Movie details')), ['Film']);
  library.change({ folders: swapped });
  assert.deepEqual(recentTitles(labelled(host, 'Movie details')), ['FILM']);
  library.change({ folders });
  assert.deepEqual(recentTitles(labelled(host, 'Movie details')), ['Film']);
});

test('Recently added movies keep the same groups when switching title sources', (t) => {
  const { host, size } = setup(t, [
    video('first', { title: 'Film', year: 2001, rel: 'Films/Original.mkv', mtime: 8 }),
    video('copy', { title: 'FILM', year: 2001, rel: 'Backup/Copy.mp4', mtime: 7 }),
    video('remake', { title: 'Film', year: 2021, rel: 'Films/Remake.mkv', mtime: 6 }),
    video('undated', { title: 'Film', rel: 'Films/Undated.mkv', mtime: 5 }),
    video('filename', { title: ' ', rel: 'Films/Only Filename.mkv', mtime: 4 }),
    video('filename-copy', { title: '', rel: 'Backup/Only Filename.mp4', mtime: 3 }),
    video('unknown-a', { title: '', rel: '', mtime: 2 }),
    video('unknown-b', { title: '', rel: '', mtime: 1 }),
  ]);
  size(1440);
  event(text(host, 'Videos 8'));
  select(host, 'Video view', 'movies');
  const recentTitles = () => children(labelled(host, 'Movie details'))
    .filter(node => node.className === 'computer-rail-card-title').map(node => node.textContent);
  assert.deepEqual(recentTitles(), ['Film', 'Film', 'Film', 'Only Filename.mkv', 'Unknown movie', 'Unknown movie']);
  select(host, 'Video titles', 'filename');
  assert.deepEqual(recentTitles(), ['Original', 'Remake', 'Undated', 'Only Filename', 'Unknown movie', 'Unknown movie']);
});

test('the rail shows the pinned tile, then the playing album, then the overview', (t) => {
  const { host, appState, emit, play, size } = setup(t, library12());
  size(1440);
  const panel = klass(host, 'computer-music-panel');

  // Overview: counts, total length and the newest albums (Shuffle all stays in the top toolbar).
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  assert.ok(text(panel, 'Your music'));
  assert.equal(text(panel, 'Shuffle all'), undefined, 'Shuffle all is already in the top toolbar');
  for (const line of ['12 albums', '12 songs', '1 artist', '1 folder']) assert.ok(text(panel, line), line);
  assert.ok(children(klass(panel, 'computer-rail-stats')).some((node) => / in total$/.test(node.textContent)));
  const recent = children(panel).filter((node) => node.className === 'computer-rail-card');
  assert.equal(recent.length, 12);
  assert.equal(klass(recent[0], 'computer-rail-card-title').textContent, 'Album 11', 'the newest file comes first');
  assert.equal(recent[0].draggable, true, 'Recently Added albums can be dragged');
  const recentDrag = dragTransfer();
  event(recent[0], 'dragstart', { dataTransfer: recentDrag });
  assert.ok(recentDrag.types.includes(COMPUTER_DRAG_TYPE));
  assert.equal(recentDrag.types.includes('text/plain'), false);
  clearComputerDragPayload();
  const random = t.mock.method(Math, 'random', () => 0.99);
  event(text(host, 'Shuffle all'));
  random.mock.restore();
  const [entries, index, opts] = play.mock.calls.at(-1).arguments;
  assert.equal(entries.length, 12);
  assert.equal(entries.some((entry) => entry.id === 'Book'), false, 'audiobooks stay out of Shuffle all');
  assert.equal(index, entries.length - 1);
  assert.deepEqual(opts, { shuffle: true });

  // Local playback before anything was opened: the rail follows the playing
  // album and marks the row.
  appState.currentItem = { id: 'computer:Song 5' };
  emit('current-item', appState.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Album 5');
  assert.equal(text(panel, 'Close').hidden, true, 'nothing is pinned, so there is nothing to close');
  assert.equal(tableRows(panel)[0].getAttribute('aria-current'), 'true');

  // Folders follow the playing folder.
  select(host, 'Music view', 'folders');
  assert.equal(panel.hidden, false);
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Album 5');
  select(host, 'Music view', 'albums');
  assert.equal(panel.getAttribute('aria-label'), 'Now playing from Album 5');

  // A pin wins over playback.
  event(cardTitled(host, 'Album 7'));
  assert.equal(regions(host, 'Songs in Album 7'), panel);
  emit('current-item', appState.currentItem);
  assert.equal(regions(host, 'Songs in Album 7'), panel, 'playback does not move a pin');

  // Issue #6: once the user has opened something, Close and later tracks
  // never pull the rail back to the playing music.
  event(text(panel, 'Close'));
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  appState.currentItem = { id: 'computer:Song 3' };
  emit('current-item', appState.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');

  // A recently added album pins in the rail; Close goes back to the overview
  // and to its card.
  const card = (title) => children(panel).find((node) => node.className === 'computer-rail-card'
    && klass(node, 'computer-rail-card-title').textContent === title);
  event(card('Album 9'));
  assert.equal(regions(host, 'Songs in Album 9'), panel);
  event(text(panel, 'Close'));
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  assert.ok(panel.ownerDocument.activeElement === card('Album 9'));

  // Non-local playback keeps the overview.
  appState.currentItem = { id: 'radio:station' };
  emit('current-item', appState.currentItem);
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
});

test('below 720px the rail drops and a picked tile opens the full-area sheet', (t) => {
  const { host, app, layout, size } = setup(t, library12());
  const panel = klass(host, 'computer-music-panel');
  size(1280);
  assert.equal(panel.hidden, false);
  size(719);
  assert.equal(layout.classList.contains('has-docked-rail'), false);
  assert.ok(layout.classList.contains('is-music-panel-compact'));
  assert.equal(layout.dataset.rail, undefined);
  assert.equal(layout.style['--computer-grid-w'], '');
  assert.equal(app.style['--computer-rail-w'], '');
  assert.ok(panel.hidden, 'no overview in the narrow layout');
  event(cardTitled(host, 'Album 2'));
  assert.equal(panel.hidden, false);
  assert.equal(regions(host, 'Songs in Album 2'), panel);
  assert.ok(layout.classList.contains('has-music-panel'));
  event(text(panel, 'Close'));
  assert.ok(panel.hidden);
  assert.equal(layout.classList.contains('has-music-panel'), false);
  // Widening again docks the rail with the overview.
  size(1280);
  assert.ok(layout.classList.contains('has-docked-rail'));
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
});

test('search keeps the docked rail and its pin; the narrow layout keeps the search pages', (t) => {
  const { host, layout, size } = setup(t, library12());
  const panel = klass(host, 'computer-music-panel');
  size(1920);
  event(cardTitled(host, 'Album 3'));
  searchFor(host, 'Search music', 'album 3');
  assert.ok(layout.classList.contains('has-docked-rail'));
  assert.equal(layout.style['--computer-grid-w'], '1366px');
  assert.equal(regions(host, 'Songs in Album 3'), panel, 'the pin survives typing');
  searchFor(host, 'Search music', 'album');
  const card = cardTitled(host, 'Album 6');
  assert.equal(card.getAttribute('aria-controls'), panel.id, 'search results still pin in the rail');
  event(card);
  assert.equal(regions(host, 'Songs in Album 6'), panel);
  assert.ok(regions(host, 'Albums'), 'the grid stays; no album page replaces it');

  // Narrowing while searching redraws the tiles for the search pages.
  size(700);
  assert.ok(panel.hidden);
  const narrowCard = cardTitled(host, 'Album 6');
  assert.equal(narrowCard.getAttribute('aria-controls'), null);
  event(narrowCard);
  const tracks = regions(host, 'Album tracks');
  assert.ok(tracks);
  assert.equal(panel.contains(tracks), false);
});

// ATB is an artist in two folders (one of them a nested folder named ATB);
// 2 Chainz and 50 Cent are unrelated; a loose file sits in the saved folder.
function searchLibrary() {
  return [
    audio('Ecstasy', { artist: 'ATB', album: 'Addicted to Music', genre: 'Trance', rel: 'Trance/Mixes/Ecstasy.flac' }),
    audio('9 PM', { artist: 'ATB', album: 'Two Worlds', genre: 'Trance', rel: 'Dance/ATB/Two Worlds/9 PM.flac' }),
    audio('No Lie', { artist: '2 Chainz', album: 'Based', genre: 'Hip Hop', rel: '2 Chainz/Based/No Lie.flac' }),
    audio('In da Club', { artist: '50 Cent', album: 'Get Rich', genre: 'Hip Hop', rel: '50 Cent/Get Rich/In da Club.flac' }),
    audio('Loose song', { artist: 'Solo', album: 'Loose', genre: 'Folk', rel: 'Loose song.flac' }),
  ];
}
const cardTitles = (viewport) => cardsOf(viewport).map((card) => klass(card, 'computer-card-title').textContent);
const jumpPills = (host) => children(klass(host, 'computer-search-jumps'))
  .filter((node) => node.className === 'computer-search-jump');

test('the search hit index narrows the last query and counts folder hits in O(1) from prefix sums', () => {
  const items = searchLibrary();
  prepareEntrySearch(items);
  let scans = 0;
  const iterate = items[Symbol.iterator].bind(items);
  items[Symbol.iterator] = () => {
    scans++;
    return iterate();
  };
  assert.equal(computerSearchHits(items, '  '), null, 'no words, no search');
  const wide = computerSearchHits(items, 'a');
  assert.equal(scans, 1);
  assert.equal(computerSearchHits(items, 'A'), wide, 'the same query is cached');
  const atb = computerSearchHits(items, 'atb');
  assert.equal(scans, 1, 'a longer query only re-checks the previous hits');
  assert.deepEqual(atb.hits.map(({ id }) => id), ['Ecstasy', '9 PM']);
  assert.equal(atb.has(items[0]), true);
  assert.equal(atb.has(items[2]), false);
  computerSearchHits(items, 'chainz');
  assert.equal(scans, 2, 'an unrelated query scans the list again');

  const tree = folderTree(saved, items);
  const hits = computerSearchHits(tree.entries, 'atb');
  const [root] = tree.roots;
  const node = (...path) => tree.nodes.get(JSON.stringify(['music', ...path]));
  assert.equal(hits.folderHits(root), 2);
  assert.equal(hits.folderHits(node('Dance')), 1);
  assert.equal(hits.folderHits(node('Dance', 'ATB', 'Two Worlds')), 1);
  assert.equal(hits.folderHits(node('Trance', 'Mixes')), 1);
  assert.equal(hits.folderHits(node('2 Chainz')), 0);
  assert.equal(hits.folderHits(node('50 Cent', 'Get Rich')), 0);
  const prefix = hits.rootPrefixes(root.entries);
  assert.equal(prefix.length, root.entries.length + 1);
  assert.equal(prefix.at(-1), 2);

  // Docked (the saved folder unwrapped): name matches first, then holders.
  const docked = topFolders(tree, null, { docked: true });
  assert.deepEqual(docked.map(({ title }) => title), ['2 Chainz', '50 Cent', 'Dance', 'Trance', 'Music']);
  assert.deepEqual(searchFolders(tree.roots, 'atb', hits).map(({ title }) => title),
    ['ATB', 'Two Worlds', 'Mixes']);
  const loose = computerSearchHits(tree.entries, 'loose');
  assert.deepEqual(searchFolders(tree.roots, 'loose', loose).map(({ title }) => title), ['Music'],
    'the saved folder card stands for its own loose files');
  assert.equal(searchFolders(docked, '', null), docked);
  assert.deepEqual(topFolders(tree, null), [root], 'the compact unfiltered view starts at the saved folder');
});

test('Issue #10: a double-click on the selected folder keeps its expanded tree mounted and plays once', (t) => {
  const { host, layout, size, play, appState, emit } = setup(t, [
    audio('One', { rel: 'Alpha/Disc/One.flac' }),
    audio('Two', { rel: 'Alpha/Disc/Two.flac' }),
    audio('Three', { rel: 'Beta/Three.flac' }),
  ]);
  size(1200);
  select(host, 'Music view', 'folders');
  const card = cardTitled(host, 'Alpha');
  event(card, 'click', { detail: 1, clientX: 20, clientY: 30 });
  const panel = regions(host, 'Songs in Alpha');
  event(labelled(panel, 'Expand folder'));
  const tree = regions(panel, 'Folder songs');
  assert.ok(text(tree, 'One'));
  const stillOpen = () => {
    assert.equal(card.getAttribute('aria-expanded'), 'true');
    assert.equal(panel.getAttribute('aria-label'), 'Songs in Alpha');
    assert.ok(regions(panel, 'Folder songs') === tree, 'no flash or tree rebuild');
    assert.ok(text(tree, 'One'));
  };

  // The fake DOM has no capture phase. Dispatch to the layout first, then
  // to the card only if the layout let the press through.
  function press(detail) {
    const fields = { target: card, button: 0, detail, clientX: 90, clientY: 30 };
    event(layout, 'mousedown', fields);
    const click = event(layout, 'click', fields);
    if (!click.cancelBubble) event(card, 'click', fields);
    stillOpen();
    return click;
  }
  press(1);
  assert.equal(play.mock.callCount(), 0);
  assert.ok(press(2).defaultPrevented);
  assert.ok(event(layout, 'dblclick', { target: card, detail: 2 }).cancelBubble);
  assert.equal(play.mock.callCount(), 1);
  assert.deepEqual(play.mock.calls[0].arguments[0].map(entry => entry.id), ['One', 'Two']);
  appState.currentItem = { id: 'computer:Two' };
  emit('current-item', appState.currentItem);
  stillOpen();
  press(1);
  press(2);
  event(card, 'dblclick');
  assert.equal(play.mock.callCount(), 1, 'playing the folder again would restart track one');
  stillOpen();
  event(cardTitled(host, 'Beta'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Beta');
  event(text(panel, 'Close'));
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
});

test('Issue #10: native folder double-click without layout capture also keeps the pin', (t) => {
  const { host, size, play } = setup(t, searchLibrary());
  size(1200);
  select(host, 'Music view', 'folders');
  const tile = cardTitled(host, 'Dance');
  event(tile);
  event(tile, 'click', { detail: 1 });
  event(tile, 'click', { detail: 2 });
  event(tile, 'dblclick');
  assert.equal(tile.getAttribute('aria-expanded'), 'true');
  assert.ok(regions(host, 'Songs in Dance'));
  assert.equal(play.mock.callCount(), 1);
});

test('Issue #10: a second press with a reset click count plays the pinned folder without closing it', (t) => {
  const { host, layout, size, play, doc } = setup(t, searchLibrary());
  size(1200);
  select(host, 'Music view', 'folders');
  const tile = cardTitled(host, 'Dance');
  event(tile);
  const press = { target: tile, button: 0, detail: 1, clientX: 100, clientY: 50 };
  event(tile, 'click', press);
  event(layout, 'mousedown', { ...press, clientX: 101 });
  assert.ok(event(layout, 'click', press).defaultPrevented);
  assert.equal(play.mock.callCount(), 1);
  assert.ok(regions(host, 'Songs in Dance'));
  event(doc, 'keydown', { key: 'Escape' });
  assert.ok(regions(host, 'Music overview'));
  assert.equal(tile.getAttribute('aria-expanded'), 'false');
});

test('Issue #10: a nearby folder chevron is independent of the previous grid click', (t) => {
  const { host, layout, size, play } = setup(t, [audio('One', { rel: 'Alpha/Disc/One.flac' })]);
  size(1200);
  select(host, 'Music view', 'folders');
  const card = cardTitled(host, 'Alpha');
  event(card, 'click', { detail: 1, clientX: 100, clientY: 50 });
  const panel = regions(host, 'Songs in Alpha');
  const expand = labelled(panel, 'Expand folder');
  const press = { target: expand, button: 0, detail: 1, clientX: 105, clientY: 50 };
  event(layout, 'mousedown', press);
  assert.equal(event(layout, 'click', press).defaultPrevented, false);
  event(expand, 'click', press);
  assert.ok(text(panel, 'One'));
  assert.equal(play.mock.callCount(), 0);
});

test('Issue #10: double-clicking a pinned album or artist keeps its details and plays once', (t) => {
  const { host, layout, size, play } = setup(t, [audio('One'), audio('Two')]);
  size(1200);
  for (const [view, title] of [['albums', 'Record'], ['artists', 'Artist']]) {
    select(host, 'Music view', view);
    const card = cardTitled(host, title);
    event(card);
    const panel = regions(host, `Songs in ${title}`);
    const press = { target: card, button: 0, detail: 1, clientX: 100, clientY: 50 };
    event(layout, 'mousedown', press);
    event(card, 'click', press);
    assert.equal(regions(host, `Songs in ${title}`), panel);
    const second = { ...press, detail: 2 };
    event(layout, 'mousedown', second);
    assert.ok(event(layout, 'click', second).defaultPrevented);
    assert.ok(event(layout, 'dblclick', second).cancelBubble);
    assert.equal(regions(host, `Songs in ${title}`), panel);
  }
  assert.equal(play.mock.callCount(), 2);
});

test('Issue #10: a double-click on Recently Added plays the album before an exposed row can handle it', (t) => {
  const { host, layout, size, play } = setup(t, [audio('One'), audio('Two')]);
  size(1200);
  const card = klass(host, 'computer-rail-card');
  const press = { button: 0, detail: 1, clientX: 800, clientY: 200 };
  event(card, 'click', { ...press, target: card });
  const panel = regions(host, 'Songs in Record');
  const second = { ...press, target: tableRows(panel)[1] };
  event(layout, 'mousedown', second);
  assert.ok(event(layout, 'click', second).defaultPrevented, 'also catches a reset click count');
  assert.ok(event(layout, 'dblclick', { ...second, detail: 2 }).cancelBubble);
  assert.equal(play.mock.callCount(), 1);
  assert.equal(play.mock.calls[0].arguments[0][0].id, 'One');
  assert.equal(regions(host, 'Songs in Record'), panel);
});

test('docked Music Folders search filters by folder name and the songs inside, in place, and keeps the rail', (t) => {
  const { host, layout, size } = setup(t, searchLibrary());
  size(1920);
  select(host, 'Music view', 'folders');
  assert.ok(layout.classList.contains('has-docked-rail'));
  const panel = klass(host, 'computer-music-panel');
  const grid = regions(host, 'Folders');
  const all = ['2 Chainz', '50 Cent', 'Dance', 'Music', 'Trance'];
  assert.deepEqual(cardTitles(grid).sort(), all);
  event(cardTitled(host, '50 Cent'));
  assert.equal(regions(host, 'Songs in 50 Cent'), panel);

  searchFor(host, 'Search music', 'ATB');
  assert.equal(regions(host, 'Folders'), grid, 'typing filters the same grid: no remount');
  assert.deepEqual(cardTitles(grid), ['ATB', 'Two Worlds', 'Mixes'], 'the named folder, then folders holding songs');
  assert.equal(regions(host, 'Songs in 50 Cent'), panel, 'the pin survives typing');
  event(cardTitled(host, 'ATB'));
  assert.equal(regions(host, 'Songs in ATB'), panel, 'a surfaced nested folder pins in the rail');

  searchFor(host, 'Search music', 'atb two');
  assert.deepEqual(cardTitles(grid), ['Two Worlds']);
  searchFor(host, 'Search music', 'chainz');
  assert.deepEqual(cardTitles(grid), ['2 Chainz', 'Based']);
  searchFor(host, 'Search music', 'nothing like this');
  assert.deepEqual(cardTitles(grid), []);
  assert.equal(grid.hidden, true);
  assert.ok(text(host, 'No matching folders.'));

  searchFor(host, 'Search music', '');
  assert.equal(regions(host, 'Folders'), grid);
  assert.equal(grid.hidden, false);
  assert.deepEqual(cardTitles(grid).sort(), all, 'clearing restores every folder');
  assert.equal(regions(host, 'Songs in ATB'), panel, 'and the rail keeps its pin');
  assert.ok(layout.classList.contains('has-docked-rail'));
});

test('Artists and Genres filter in place by name or by the songs they hold', (t) => {
  const { host, size } = setup(t, searchLibrary());
  size(1920);
  select(host, 'Music view', 'artists');
  const artists = regions(host, 'Artists');
  searchFor(host, 'Search music', 'atb');
  assert.equal(regions(host, 'Artists'), artists, 'no remount per keystroke');
  assert.deepEqual(cardTitles(artists), ['ATB']);
  searchFor(host, 'Search music', 'club');
  assert.deepEqual(cardTitles(artists), ['50 Cent'], 'an artist holding a matching song');
  searchFor(host, 'Search music', '');
  assert.equal(regions(host, 'Artists'), artists);
  assert.equal(cardTitles(artists).length, 4);

  select(host, 'Music view', 'genres');
  const genres = regions(host, 'Genres');
  searchFor(host, 'Search music', 'hip');
  assert.equal(regions(host, 'Genres'), genres);
  assert.deepEqual(cardTitles(genres), ['Hip Hop']);
  searchFor(host, 'Search music', 'atb');
  assert.deepEqual(cardTitles(genres), ['Trance']);
  searchFor(host, 'Search music', '');
  assert.equal(regions(host, 'Genres'), genres);
  assert.deepEqual(cardTitles(genres).sort(), ['Folk', 'Hip Hop', 'Trance']);
});

test('23,891 songs across four roots filter in place and pin the actual matching folder', (t) => {
  const folders = [
    { id: 'root0', path: 'D:\\Zulu' },
    { id: 'root1', path: 'E:\\Alpha' },
    { id: 'root2', path: 'F:\\Beta' },
    { id: 'root3', path: 'G:\\Gamma' },
  ];
  const tracks = [
    audio('First', { folder: 'root0', artist: 'Duo', rel: 'Electronic/Trance/ATB/First.flac' }),
    audio('Second', { folder: 'root2', artist: 'Duo', rel: 'Various/Trance/ATB - 9PM.flac' }),
    audio('Third', { folder: 'root3', artist: 'Duo', rel: 'Electronic/Trance/ATB/Third.flac' }),
  ];
  const items = [...tracks, ...Array.from({ length: 23_888 }, (_, index) => audio('Noise ' + index, {
    folder: folders[index % folders.length].id, artist: 'Duo', album: 'Misc',
    ext: 'mp3', rel: 'Other/Noise ' + index + '.mp3',
  }))];
  const tree = folderTree(folders, items);
  const hits = computerSearchHits(items, 'ATB');
  assert.deepEqual(tree.roots.map((root) => hits.folderHits(root)), [0, 1, 0, 0]);
  const nodes = folders.map(({ id }) => tree.nodes.get(JSON.stringify([id])));
  assert.notEqual(hits.rootPrefixes(nodes[0].entries), hits.rootPrefixes(nodes[1].entries));
  assert.equal(hits.folderHits(nodes[2].children.get('Various').children.get('Trance')), 1);

  const { host, size } = setup(t, items, folders);
  size(1920);
  select(host, 'Music view', 'folders');
  const grid = regions(host, 'Folders');
  const wholeLibrary = ['Alpha', 'Beta', 'Gamma', 'Zulu'];
  for (const query of ['A', 'AT', 'ATB', 'AT', 'A', '', 'A', 'AT', 'ATB']) {
    searchFor(host, 'Search music', query);
    assert.equal(regions(host, 'Folders'), grid, 'the same grid updates on every keystroke');
    assert.deepEqual(cardTitles(grid), query === 'A'
      ? ['Alpha', 'Beta', 'Various', 'Trance', 'Gamma', 'Trance', 'ATB', 'Trance', 'ATB']
      : query ? ['ATB', 'ATB', 'Trance'] : wholeLibrary);
  }
  const copies = cardsOf(grid).filter((card) => klass(card, 'computer-card-title').textContent === 'ATB');
  assert.deepEqual(copies.map((card) => klass(card, 'computer-card-artist').textContent),
    ['G:\\Gamma\\Electronic\\Trance', 'D:\\Zulu\\Electronic\\Trance']);
  event(copies[0]);
  const panel = regions(host, 'Songs in ATB');
  assert.ok(text(panel, 'Third'));
  assert.equal(text(panel, 'First'), undefined);
  event(copies[1]);
  assert.equal(regions(host, 'Songs in ATB'), panel);
  assert.ok(text(panel, 'First'));
  assert.equal(text(panel, 'Third'), undefined);
  event(cardTitled(grid, 'Trance'));
  assert.ok(text(regions(host, 'Songs in Trance'), 'Second'));
  event(labelled(host, 'Clear search'));
  assert.deepEqual(cardTitles(grid), wholeLibrary);
  assert.ok(text(regions(host, 'Songs in Trance'), 'Second'), 'clearing keeps the nested folder pinned');
});

test('"Also in" pills count the other Music views and switch view keeping the search', (t) => {
  const { doc, host, size } = setup(t, searchLibrary());
  size(1920);
  select(host, 'Music view', 'folders');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const jumps = klass(host, 'computer-search-jumps');
  assert.equal(jumps.hidden, true);
  assert.equal(jumps.getAttribute('role'), 'group');

  searchFor(host, 'Search music', 'ATB');
  assert.equal(jumps.hidden, true, 'counts wait for a pause in typing');
  t.mock.timers.tick(1_000);
  assert.equal(jumps.hidden, false);
  assert.equal(children(jumps)[0].textContent, 'Also in:');
  assert.deepEqual(jumpPills(host).map((pill) => pill.textContent),
    ['Artists (1)', 'Albums (2)', 'Songs (2)', 'Genres (1)'], 'every view but the current one, with matches');
  assert.ok(jumpPills(host).every((pill) => pill.tagName === 'BUTTON' && pill.type === 'button'));

  const artistPill = jumpPills(host)[0];
  artistPill.focus();
  event(artistPill);
  assert.equal(labelled(host, 'Music view').value, 'artists');
  assert.equal(labelled(host, 'Search music').value, 'ATB', 'the search stays');
  assert.deepEqual(cardTitles(regions(host, 'Artists')), ['ATB']);
  assert.equal(doc.activeElement, cardTitled(host, 'ATB'), 'activation moves focus into the destination');
  assert.deepEqual(jumpPills(host).map((pill) => pill.textContent),
    ['Albums (2)', 'Folders (3)', 'Songs (2)', 'Genres (1)'], 'known counts redraw at once for the new view');

  event(jumpPills(host).find((pill) => pill.textContent === 'Songs (2)'));
  assert.equal(labelled(host, 'Music view').value, 'songs');
  assert.equal(tableRows(regions(host, 'Songs')).length, 2);
  assert.equal(labelled(host, 'Search music').value, 'ATB');

  // A search no other view matches shows no strip; clearing hides it at once.
  searchFor(host, 'Search music', 'chainz');
  t.mock.timers.tick(1_000);
  assert.deepEqual(jumpPills(host).map((pill) => pill.textContent),
    ['Artists (1)', 'Albums (1)', 'Folders (2)', 'Genres (1)']);
  searchFor(host, 'Search music', '');
  assert.equal(jumps.hidden, true);
  assert.deepEqual(jumpPills(host), []);
  select(host, 'Music view', 'albums');
});

test('search shortcuts hide stale counts and cancel pending work on clear, tab switches and teardown', (t) => {
  const entries = [...searchLibrary(), video('Film', { rel: 'Shows/Thriller/Film.mkv' }),
    audio('Book', { ext: 'm4b', rel: 'Books/Adventure/Book.m4b' })];
  const { doc, host, size, library, emit } = setup(t, entries);
  size(640);
  select(host, 'Music view', 'folders');
  const jumps = klass(host, 'computer-search-jumps');
  const field = labelled(host, 'Search music');
  t.mock.timers.enable({ apis: ['setTimeout'] });

  searchFor(host, 'Search music', 'atb');
  t.mock.timers.tick(179);
  assert.equal(jumps.hidden, true);
  t.mock.timers.tick(1);
  assert.equal(jumps.hidden, false);
  const songsPill = jumpPills(host).find((pill) => pill.dataset.view === 'songs');
  songsPill.focus();
  library.change({
    revision: 2,
    items: entries.map((entry) => entry.id === 'Ecstasy' ? { ...entry, artist: 'Guest' } : entry),
  });
  assert.equal(jumps.hidden, true, 'a rescan invalidates the stale shortcuts immediately');
  assert.equal(doc.activeElement, field, 'focus has a destination when a shortcut disappears');
  assert.deepEqual(cardTitles(regions(host, 'Folders')), ['ATB', 'Two Worlds']);
  t.mock.timers.tick(180);
  assert.ok(jumpPills(host).some((pill) => pill.textContent === 'Songs (1)'));

  searchFor(host, 'Search music', 'chainz');
  assert.equal(jumps.hidden, true, 'an old shortcut cannot be used for a newer query');
  field.focus();
  assert.equal(event(doc, 'keydown', { key: 'Escape' }).defaultPrevented, true);
  assert.equal(field.value, '');
  assert.equal(doc.activeElement, field);
  t.mock.timers.tick(180);
  assert.equal(jumps.hidden, true);

  searchFor(host, 'Search music', 'atb');
  event(labelled(host, 'Clear search'));
  t.mock.timers.tick(180);
  assert.equal(jumps.hidden, true);
  assert.equal(field.value, '');
  assert.equal(doc.activeElement, field);

  for (const [chip, view, query] of [
    ['Videos 1', 'Video view', 'thriller'], ['Audiobooks 1', 'Audiobook view', 'adventure'],
  ]) {
    searchFor(host, 'Search music', 'atb');
    event(text(host, chip));
    select(host, view, 'folders');
    searchFor(host, field.getAttribute('aria-label'), query);
    t.mock.timers.tick(180);
    assert.equal(jumps.hidden, true);
    assert.equal(regions(host, 'Folders').hidden, true, 'video and audiobook folder search still shows only files');
    assert.equal(tableRows(regions(host, 'Folder files')).length, 1);
    event(text(host, 'Music 5'));
  }
  searchFor(host, 'Search music', 'atb');
  const replace = t.mock.method(jumps, 'replaceChildren');
  emit('mode-change', 'tuner');
  t.mock.timers.tick(180);
  assert.equal(host.contains(jumps), false);
  assert.equal(replace.mock.callCount(), 0, 'the pending timer never writes to the detached strip');
});

test('Movies share the stride-snapped rail and show an overview when nothing is picked', (t) => {
  const items = [
    ...library12(),
    video('Old film', { title: 'Old film', mtime: 1, duration: 3600 }),
    video('New film', { title: 'New film', mtime: 9, duration: 5400 }),
  ];
  const { host, app, layout, size, library, doc } = setup(t, items);
  size(1920);
  event(text(host, 'Videos 2'));
  select(host, 'Video view', 'movies');
  assert.equal(layout.dataset.rail, 'movies');
  assert.equal(layout.style['--computer-grid-w'], '1426px');
  assert.equal(app.style['--computer-rail-w'], '482px');
  assert.ok(klass(host, 'computer-music-panel').hidden);
  const side = labelled(host, 'Movie details');
  assert.ok(text(side, 'Your movies'));
  assert.ok(text(side, '2 movies'));
  assert.ok(text(side, '2 h 30 min in total') || children(side).some((node) => / in total$/.test(node.textContent)));
  const [newest] = children(side).filter((node) => node.className === 'computer-rail-card');
  assert.equal(newest.title, 'New film');
  assert.equal(newest.draggable, true, 'Recently Added movies can be dragged');
  const movieDrag = dragTransfer();
  event(newest, 'dragstart', { dataTransfer: movieDrag });
  assert.ok(movieDrag.types.includes(COMPUTER_DRAG_TYPE));
  assert.equal(movieDrag.types.includes('text/plain'), false);
  clearComputerDragPayload();
  searchFor(host, 'Search videos', 'no matching title');
  assert.ok(layout.classList.contains('has-docked-rail'));
  assert.equal(klass(host, 'computer-movies').hidden, false);
  event(newest);
  assert.ok(text(side, 'Play from the beginning'), 'a recent movie opens outside the current search');
  event(text(side, 'Back'));
  assert.equal(doc.activeElement.title, 'New film');
  library.change({ items: [...items, video('Latest film', { title: 'Latest film', mtime: 12 })] });
  assert.ok(text(side, '3 movies'));
  assert.equal(children(side).find((node) => node.className === 'computer-rail-card').title, 'Latest film');
  event(text(host, 'Music 12'));
  select(host, 'Music view', 'albums');
  assert.equal(layout.dataset.rail, 'music');
});

test('an unpinned music overview updates as the library changes', (t) => {
  const items = library12();
  const { host, library, size } = setup(t, items);
  size(1440);
  const panel = klass(host, 'computer-music-panel');
  assert.ok(text(panel, '12 songs'));
  library.change({ items: items.filter((item) => item.id !== 'Song 11') });
  assert.ok(text(panel, '11 songs'));
  assert.equal(text(panel, 'Album 11'), undefined);
});

test('leaving Computer disconnects the rail observer and clears the rail values', (t) => {
  const { app, observers, size, emit } = setup(t, library12());
  size(1920);
  assert.equal(app.style['--computer-rail-w'], '542px');
  emit('mode-change', 'library');
  assert.equal(observers.size, 0);
  assert.equal(app.style['--computer-rail-w'], '');
  assert.equal(app.style['--computer-rail-right'], '');
});

test('Issue #6: selecting artists or subfolders and non-artwork updates keep main-screen and rail artwork mounted', async (t) => {
  const settle = () => new Promise(setImmediate);
  const items = [
    audio('song-a1', { title: 'Song A1', artist: 'Alpha', album: 'Alpha One', rel: 'Alpha/Disc 1/01.flac', has_cover: true, folder_art: ['Alpha/folder.jpg', 'Alpha/Disc 1/folder.jpg'] }),
    audio('song-a2', { title: 'Song A2', artist: 'Alpha', album: 'Alpha Two', rel: 'Alpha/Disc 2/01.flac', has_cover: true, folder_art: ['Alpha/Disc 2/folder.jpg'] }),
    audio('song-b1', { title: 'Song B1', artist: 'Beta', album: 'Beta One', rel: 'Beta/Sub/01.flac', has_cover: true, folder_art: ['Beta/folder.jpg', 'Beta/Sub/folder.jpg'] }),
    audio('song-c1', { title: 'Song C1', artist: 'Gamma', album: 'Gamma One', rel: 'Gamma/01.flac', has_cover: true, folder_art: ['Gamma/folder.jpg'] }),
  ];
  const loadCalls = [];
  const loadImage = async (img, source) => { loadCalls.push({ img, source }); };
  const { host, size, library } = setup(t, items, saved, { loadImage });
  size(1920);
  const panel = klass(host, 'computer-music-panel');
  const results = klass(host, 'computer-results');
  await settle();

  // Unpinned overview survives a loudness update on a played track without rebuilding cards.
  const overviewCard = children(panel).find((node) => node.className === 'computer-rail-card');
  const overviewImg = tag(overviewCard, 'img');
  assert.ok(overviewImg, 'overview card renders a cover image');
  const withLoudness0 = items.with(0, { ...items[0], rg_track_gain: -6.2, rg_track_peak: 0.9, rg_measured: true });
  library.change({ items: withLoudness0 });
  await settle();
  assert.equal(panel.contains(overviewCard), true, 'overview card stays mounted across loudness update');
  assert.equal(panel.contains(overviewImg), true, 'overview image stays mounted across loudness update');

  // Artists view: selecting new artists never rebuilds main-screen tiles or re-requests their images.
  select(host, 'Music view', 'artists');
  await settle();
  const alphaCard = cardTitled(results, 'Alpha');
  const betaCard = cardTitled(results, 'Beta');
  const alphaImg = tag(alphaCard, 'img');
  const betaImg = tag(betaCard, 'img');
  assert.ok(alphaImg && betaImg, 'artist tiles render cover images');
  loadCalls.length = 0;

  event(alphaCard);
  await settle();
  assert.equal(regions(host, 'Songs in Alpha'), panel);
  assert.equal(cardTitled(results, 'Alpha'), alphaCard);
  assert.equal(tag(alphaCard, 'img'), alphaImg);
  assert.equal(cardTitled(results, 'Beta'), betaCard);
  assert.equal(tag(betaCard, 'img'), betaImg);
  assert.equal(loadCalls.filter(({ img }) => results.contains(img)).length, 0, 'selecting Alpha does not re-render main-screen artist images');

  event(betaCard);
  await settle();
  assert.equal(regions(host, 'Songs in Beta'), panel);
  assert.equal(cardTitled(results, 'Alpha'), alphaCard);
  assert.equal(tag(alphaCard, 'img'), alphaImg);
  assert.equal(loadCalls.filter(({ img }) => results.contains(img)).length, 0, 'selecting Beta does not re-render main-screen artist images');

  // Loudness finishing on an Alpha track while Beta is pinned keeps BOTH main screen and Beta rail mounted.
  const betaRailHeroImg = tag(panel, 'img');
  assert.ok(betaRailHeroImg, 'pinned artist rail renders a hero cover image');
  loadCalls.length = 0;
  const withLoudness1 = withLoudness0.with(1, { ...withLoudness0[1], rg_track_gain: -5.1, rg_measured: true });
  library.change({ items: withLoudness1 });
  await settle();
  assert.equal(cardTitled(results, 'Alpha'), alphaCard, 'Alpha card stays mounted after loudness update');
  assert.equal(tag(alphaCard, 'img'), alphaImg, 'Alpha image stays mounted after loudness update');
  assert.equal(cardTitled(results, 'Beta'), betaCard, 'Beta card stays mounted after loudness update');
  assert.equal(tag(panel, 'img'), betaRailHeroImg, 'pinned Beta rail hero image stays mounted when Alpha updates');
  assert.equal(loadCalls.length, 0, 'no artwork reloads for unaffected artists');

  // Folders view: selecting folders and drilling into subfolders keeps main-screen folder tiles untouched.
  select(host, 'Music view', 'folders');
  await settle();
  const alphaFolderCard = cardTitled(results, 'Alpha');
  const betaFolderCard = cardTitled(results, 'Beta');
  const alphaFolderImg = tag(alphaFolderCard, 'img');
  const betaFolderImg = tag(betaFolderCard, 'img');
  assert.ok(alphaFolderImg && betaFolderImg, 'folder tiles render cover images');
  loadCalls.length = 0;

  event(alphaFolderCard);
  await settle();
  assert.equal(regions(host, 'Songs in Alpha'), panel);
  assert.equal(cardTitled(results, 'Alpha'), alphaFolderCard);
  assert.equal(tag(alphaFolderCard, 'img'), alphaFolderImg);
  assert.equal(loadCalls.filter(({ img }) => results.contains(img)).length, 0, 'selecting a folder does not re-render main-screen folder images');

  // Drill into Disc 1 subfolder in the right-side track bar.
  event(tableRows(panel).find((row) => text(row, 'Disc 1')));
  await settle();
  assert.equal(regions(host, 'Songs in Disc 1'), panel);
  assert.equal(cardTitled(results, 'Alpha'), alphaFolderCard);
  assert.equal(tag(alphaFolderCard, 'img'), alphaFolderImg);
  assert.equal(loadCalls.filter(({ img }) => results.contains(img)).length, 0, 'drilling into a subfolder does not re-render main-screen folder images');

  // Loudness finishing on a Beta song while Alpha/Disc 1 is open keeps both main folder grid and Disc 1 rail mounted.
  const disc1HeroImg = tag(panel, 'img');
  assert.ok(disc1HeroImg, 'open subfolder rail renders a hero cover image');
  loadCalls.length = 0;
  const withLoudness2 = withLoudness1.with(2, { ...withLoudness1[2], rg_track_gain: -7.4, rg_measured: true });
  library.change({ items: withLoudness2 });
  await settle();
  assert.equal(cardTitled(results, 'Alpha'), alphaFolderCard, 'main folder tile stays mounted after loudness update');
  assert.equal(cardTitled(results, 'Beta'), betaFolderCard, 'other folder tile stays mounted after loudness update');
  assert.equal(tag(betaFolderCard, 'img'), betaFolderImg);
  assert.equal(tag(panel, 'img'), disc1HeroImg, 'open subfolder rail hero image stays mounted when another folder updates');
  assert.equal(loadCalls.length, 0, 'no artwork reloads on loudness update');

  // Explicit artGeneration bump (manual rescan / art purge) still reloads artwork cleanly.
  library.change({ artGeneration: 1 });
  await settle();
  assert.notEqual(cardTitled(results, 'Alpha'), alphaFolderCard, 'artGeneration bump rebuilds cards for fresh artwork');
  assert.ok(loadCalls.some(({ img }) => results.contains(img)), 'artGeneration bump reloads main-screen artwork');
  assert.ok(loadCalls.some(({ img }) => panel.contains(img)), 'artGeneration bump reloads right-side rail artwork');
});

test('Issue #6: rescanning one folder refreshes only its own cards; other folder thumbnails stay mounted', async (t) => {
  purgeComputerArtworkCaches();
  t.after(purgeComputerArtworkCaches);
  const settle = () => new Promise(setImmediate);
  const items = [
    audio('song-a1', { title: 'Song A1', artist: 'Alpha', album: 'Alpha One', rel: 'Alpha/01.flac', has_cover: true, folder_art: ['Alpha/folder.jpg'] }),
    audio('song-b1', { title: 'Song B1', artist: 'Beta', album: 'Beta One', rel: 'Beta/01.flac', has_cover: true, folder_art: ['Beta/folder.jpg'] }),
    audio('song-c1', { title: 'Song C1', artist: 'Gamma', album: 'Gamma One', rel: 'Gamma/01.flac', has_cover: true, folder_art: ['Gamma/folder.jpg'] }),
  ];
  const loadCalls = [];
  const loadImage = async (img, source) => { loadCalls.push({ img, source }); };
  const { host, size, library } = setup(t, items, saved, { loadImage });
  size(1920);
  const results = klass(host, 'computer-results');
  let generation = 0;
  // What computer-library publishes when a rescan of music/Beta finishes.
  function rescanBeta(next = {}) {
    const change = { ids: new Set(['song-b1']), subtrees: [['music', 'Beta']], dirs: [] };
    assert.equal(purgeComputerArtworkFor(change), true);
    library.change({ artGeneration: ++generation, artChange: change, ...next });
  }
  const snapshotCards = (titles) => Object.fromEntries(titles.map((title) => {
    const card = cardTitled(results, title);
    return [title, { card, img: tag(card, 'img') }];
  }));

  for (const [view, titles] of [['folders', ['Alpha', 'Beta', 'Gamma']], ['albums', ['Alpha One', 'Beta One', 'Gamma One']]]) {
    select(host, 'Music view', view);
    await settle();
    const [alpha, beta, gamma] = titles;
    let before = snapshotCards(titles);
    for (const title of titles) assert.ok(before[title].img, `${view}: ${title} shows a cover`);
    loadCalls.length = 0;

    // Nothing changed on disk: only the rescanned folder's card reloads.
    rescanBeta();
    await settle();
    let now = snapshotCards(titles);
    for (const title of [alpha, gamma]) {
      assert.equal(now[title].card, before[title].card, `${view}: ${title} card stays mounted`);
      assert.equal(now[title].img, before[title].img, `${view}: ${title} thumbnail stays mounted`);
    }
    assert.ok(results.contains(now[alpha].img) && results.contains(now[gamma].img));
    assert.notEqual(now[beta].card, before[beta].card, `${view}: the rescanned folder card refreshes`);
    assert.notEqual(now[beta].img, before[beta].img);
    const mainLoads = loadCalls.filter(({ img }) => results.contains(img));
    assert.deepEqual(mainLoads.map(({ img }) => img), [now[beta].img], `${view}: only the rescanned folder picture loads again`);

    // A changed cover inside the folder (new items) also refreshes only that card.
    before = now;
    loadCalls.length = 0;
    const changed = library.getComputerLibrary().items.map((entry) => (entry.id === 'song-b1' ? { ...entry, art_ver: `v${generation}` } : entry));
    rescanBeta({ items: changed });
    await settle();
    now = snapshotCards(titles);
    for (const title of [alpha, gamma]) {
      assert.equal(now[title].card, before[title].card, `${view}: ${title} card survives a changed cover elsewhere`);
      assert.equal(now[title].img, before[title].img);
    }
    assert.notEqual(now[beta].img, before[beta].img);
    assert.deepEqual(loadCalls.filter(({ img }) => results.contains(img)).map(({ img }) => img), [now[beta].img]);

    // Rescan all (artGeneration with no scoped change) still reloads every card.
    before = now;
    loadCalls.length = 0;
    purgeComputerArtworkCaches();
    library.change({ artGeneration: ++generation });
    await settle();
    now = snapshotCards(titles);
    for (const title of titles) assert.notEqual(now[title].img, before[title].img, `${view}: Rescan all reloads ${title}`);
    assert.equal(loadCalls.filter(({ img }) => results.contains(img)).length, titles.length);
  }

  // Docked rail: pinned sibling folder Alpha stays intact when Beta (same saved folder) is rescanned,
  // pinned Beta refreshes when Beta is rescanned, and unpinned overview refreshes when a recent album's folder is rescanned.
  select(host, 'Music view', 'folders');
  await settle();
  const panel = klass(host, 'computer-music-panel');
  event(cardTitled(results, 'Alpha'));
  await settle();
  let railImg = tag(panel, 'img');
  assert.ok(railImg, 'pinned Alpha shows cover in rail');
  loadCalls.length = 0;
  rescanBeta();
  await settle();
  assert.equal(tag(panel, 'img'), railImg, 'pinned sibling folder Alpha in rail stays mounted when Beta rescans');
  assert.equal(loadCalls.filter(({ img }) => panel.contains(img)).length, 0);

  event(cardTitled(results, 'Beta'));
  await settle();
  railImg = tag(panel, 'img');
  loadCalls.length = 0;
  rescanBeta();
  await settle();
  assert.notEqual(tag(panel, 'img'), railImg, 'pinned Beta in rail refreshes when Beta rescans');
  assert.equal(loadCalls.filter(({ img }) => panel.contains(img)).length, 1);

  // Unpin to Music overview ("Recently added"): rescanning Beta refreshes the overview rail.
  event(text(panel, 'Close'));
  await settle();
  const overviewImgsBefore = children(panel).filter((node) => node.tagName === 'IMG');
  assert.ok(overviewImgsBefore.length >= 3, 'unpinned rail shows Recently added album covers');
  loadCalls.length = 0;
  rescanBeta();
  await settle();
  const overviewImgsAfter = children(panel).filter((node) => node.tagName === 'IMG');
  assert.notEqual(overviewImgsAfter[0], overviewImgsBefore[0], 'overview rail refreshes when a recent album folder is rescanned');
});

test('Issue #6 hardening: Videos folder pages and Movies view keep untouched thumbnails mounted on single-folder rescan', async (t) => {
  purgeComputerArtworkCaches();
  t.after(purgeComputerArtworkCaches);
  const settle = () => new Promise(setImmediate);
  const video = (id, fields = {}) => ({
    id, folder: 'vid1', kind: 'video', title: id, rel: `Alpha/${id}.mp4`, duration: 3600, mtime: 100, has_cover: true, ...fields,
  });
  const videoSaved = [
    { id: 'vid1', path: 'D:\\Videos', available: true },
    { id: 'vid2', path: 'E:\\OtherVideos', available: true },
  ];
  const items = [
    video('v-a1', { title: 'Movie Alpha', rel: 'Alpha/alpha.mp4', folder_art: ['Alpha/folder.jpg'] }),
    video('v-b1', { title: 'Movie Beta', rel: 'Beta/beta.mp4', folder_art: ['Beta/folder.jpg'] }),
    video('v-c1', { title: 'Movie Gamma', rel: 'Gamma/gamma.mp4', folder_art: ['Gamma/folder.jpg'] }),
    video('v-o1', { folder: 'vid2', title: 'Movie Other', rel: 'Other/other.mp4', folder_art: ['Other/folder.jpg'] }),
  ];
  const loadCalls = [];
  const loadImage = async (img, source) => { loadCalls.push({ img, source }); };
  const { host, size, library } = setup(t, items, videoSaved, { loadImage });
  size(1920);
  const results = klass(host, 'computer-results');
  let generation = 0;

  // Switch to Videos -> Movies.
  event(children(host).find((node) => node.tagName === 'BUTTON' && node.textContent.startsWith('Videos')));
  await settle();
  select(host, 'Video view', 'movies');
  await settle();
  const movieAlphaCard = cardTitled(results, 'Movie Alpha');
  const movieBetaCard = cardTitled(results, 'Movie Beta');
  const movieAlphaImg = tag(movieAlphaCard, 'img');
  const movieBetaImg = tag(movieBetaCard, 'img');
  // Select Movie Beta so its large poster is open in the movie side panel.
  event(movieBetaCard);
  await settle();
  const side = klass(results, 'computer-movie-side');
  const sideImgBefore = tag(side, 'img');
  assert.ok(sideImgBefore, 'selected movie shows poster in side panel');

  loadCalls.length = 0;
  const changeBeta = { ids: new Set(['v-b1']), subtrees: [['vid1', 'Beta']], dirs: [] };
  assert.equal(purgeComputerArtworkFor(changeBeta), true);
  library.change({ artGeneration: ++generation, artChange: changeBeta });
  await settle();
  assert.equal(tag(cardTitled(results, 'Movie Alpha'), 'img'), movieAlphaImg, 'untouched movie card keeps its img');
  assert.notEqual(tag(cardTitled(results, 'Movie Beta'), 'img'), movieBetaImg, 'rescanned movie card refreshes');
  assert.notEqual(tag(side, 'img'), sideImgBefore, 'selected rescanned movie side poster refreshes');

  // Switch to Videos -> Folders -> open vid1 (showing subfolders Alpha, Beta, Gamma).
  select(host, 'Video view', 'folders');
  await settle();
  event(cardTitled(results, 'Videos'));
  await settle();
  const subAlphaImg = tag(cardTitled(results, 'Alpha'), 'img');
  const subBetaImg = tag(cardTitled(results, 'Beta'), 'img');
  const subGammaImg = tag(cardTitled(results, 'Gamma'), 'img');
  assert.ok(subAlphaImg && subBetaImg && subGammaImg, 'subfolder cards inside Videos folder show thumbnails');

  // Rescan an UNRELATED saved folder vid2 with an added file (items changes!): vid1's subfolder cards stay mounted!
  loadCalls.length = 0;
  const changeOther = { ids: new Set(['v-o1', 'v-o2']), subtrees: [['vid2']], dirs: [['vid2', 'Other']] };
  assert.equal(purgeComputerArtworkFor(changeOther), true);
  library.change({
    artGeneration: ++generation,
    artChange: changeOther,
    items: [...items, video('v-o2', { folder: 'vid2', title: 'Movie Other 2', rel: 'Other/other2.mp4' })],
  });
  await settle();
  assert.equal(tag(cardTitled(results, 'Alpha'), 'img'), subAlphaImg, 'inside folder X: Alpha stays mounted when unrelated folder Y changes');
  assert.equal(tag(cardTitled(results, 'Beta'), 'img'), subBetaImg, 'inside folder X: Beta stays mounted when unrelated folder Y changes');
  assert.equal(tag(cardTitled(results, 'Gamma'), 'img'), subGammaImg, 'inside folder X: Gamma stays mounted when unrelated folder Y changes');
  assert.equal(loadCalls.length, 0, 'unrelated folder change causes zero image loads inside folder X');

  // Rescan subfolder Beta inside vid1: only Beta reloads; Alpha and Gamma stay mounted.
  const changeBeta2 = { ids: new Set(['v-b1']), subtrees: [['vid1', 'Beta']], dirs: [] };
  assert.equal(purgeComputerArtworkFor(changeBeta2), true);
  library.change({ artGeneration: ++generation, artChange: changeBeta2 });
  await settle();
  assert.equal(tag(cardTitled(results, 'Alpha'), 'img'), subAlphaImg, 'inside folder X: Alpha stays mounted when Beta rescans');
  assert.equal(tag(cardTitled(results, 'Gamma'), 'img'), subGammaImg, 'inside folder X: Gamma stays mounted when Beta rescans');
  assert.notEqual(tag(cardTitled(results, 'Beta'), 'img'), subBetaImg, 'inside folder X: Beta refreshes when Beta rescans');
});

test('the docked video and rail share one right edge and width in Computer CSS', () => {
  const css = readCssSync('src/styles/computer.css');
  assert.match(css, /\.computer-results-layout\.has-docked-rail \{ gap: 12px; \}/);
  assert.match(css, /\.has-docked-rail\[data-rail="music"\] > \.computer-results \{ flex: 0 0 var\(--computer-grid-w\); \}/);
  assert.match(css, /#view-host\[data-mode="computer"\]:has\(\.computer-results-layout\.has-docked-rail\) ~ \.video-dock:not\(:fullscreen\):not\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\) \{\s*right: var\(--computer-rail-right, 20px\);\s*width: var\(--computer-rail-w, var\(--video-w\)\);/);
  assert.match(css, /#app\.has-video:not\(:has\(#video-dock:is\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\)\)\) \.has-docked-rail > \.computer-music-panel \{ margin-bottom: var\(--computer-clearance\); \}/);
  assert.match(css, /\.has-docked-rail\[data-rail="movies"\] \.computer-movies \{\s*grid-template-columns: var\(--computer-grid-w\) minmax\(0, 1fr\);/);
  assert.doesNotMatch(css, /\.computer-music-panel \.computer-table \[data-column="(?:format|album)"\] \{ display: none;/);
  assert.match(css, /\.computer-folder-tree tr > \[data-column="format"\] \{ flex: 0 0 var\(--width-format\);/);
  assert.doesNotMatch(css, /is-panel-start|is-music-panel-video-stack/);
  assert.equal(RAIL_GAP, 12);
});

test('Computer and Tuner windowed dock rules cannot constrain fullscreen geometry', () => {
  const base = readCssSync('src/styles/base.css');
  assert.match(base, /#video-dock:fullscreen \{[^}]*position: fixed;[^}]*inset: 0;[^}]*width: 100%;[^}]*height: 100%;[^}]*max-width: none;/);
  for (const path of ['src/styles/computer.css', 'src/styles/tuner.css']) {
    const css = readCssSync(path);
    const rules = [...css.matchAll(/(^[^{}\r\n]*~ \.video-dock[^{}\r\n]*) \{/gm)].map(([, selector]) => selector);
    assert.ok(rules.length > 1, path);
    for (const selector of rules) assert.match(selector, /\.video-dock(?::not\(:fullscreen\)|:where\(:not\(:fullscreen\)\))/, path);
  }
});

// Issue #6: "Switching between tabs always moves you to a new location when
// you return to the Computer tab." The grid used to take its saved spot back
// while it still had the full width, then the rail docked and took columns
// away, so each return landed rows higher up (5000 -> 3548 -> 2338 px).
test('Issue #6: returning to Computer puts the docked Albums, Artists, Genres and Folders grids back on the exact spot every time', (t) => {
  const items = Array.from({ length: 400 }, (_, index) => audio(`Song ${index}`, {
    album: `Album ${String(index).padStart(3, '0')}`, artist: `Artist ${String(Math.floor(index / 2)).padStart(3, '0')}`,
    genre: `Genre ${String(Math.floor(index / 3)).padStart(3, '0')}`,
    rel: `Folder ${String(index).padStart(3, '0')}/01.flac`, mtime: index + 1,
  }));
  const { doc, host, appState, emit, size, observerFor, mount } = setup(t, items);
  size(1920);
  trackDockedWidth(doc, host, 1920);
  const tabs = ['now-playing', 'library', 'tuner', 'visualizer', 'about'];
  for (const [view, label, top] of [
    ['albums', 'Albums', 23 * 242 + 101],
    ['artists', 'Artists', 11 * 242 + 37],
    ['genres', 'Genres', 11 * 242 + 37],
    ['folders', 'Folders', 17 * 242 + 200],
  ]) {
    select(host, 'Music view', view);
    const grid = () => regions(host, label);
    const columns = () => klass(grid(), 'computer-album-grid').style.gridTemplateColumns;
    // The first card drawn (the overscan row above the edge included).
    const firstCard = () => klass(cardsOf(grid())[0], 'computer-card-title').textContent;
    observerFor(grid()).resize();
    const docked = columns();
    assert.ok(klass(host, 'computer-results-layout').classList.contains('has-docked-rail'));
    grid().scrollTop = top;
    observerFor(grid()).resize();
    const first = firstCard();
    assert.equal(grid().scrollTop, top);
    assert.notEqual(first, klass(cardsOf(grid()).at(-1), 'computer-card-title').textContent);
    for (let visit = 0; visit < tabs.length; visit++) {
      emit('mode-change', tabs[visit]);
      assert.equal(host.children.length, 0);
      // A track starts or changes while the user is on another tab.
      appState.currentItem = { id: `computer:Song ${visit * 70 + 3}` };
      appState.isPlaying = true;
      mount();
      assert.equal(grid().scrollTop, top, `${label} keeps its spot after visit ${visit + 1}`);
      assert.equal(columns(), docked, `${label} is laid out for the docked column after visit ${visit + 1}`);
      assert.equal(firstCard(), first);
      // The browser measures the grid again after the return: nothing moves.
      observerFor(grid()).resize();
      assert.equal(grid().scrollTop, top);
      assert.equal(firstCard(), first);
      emit('current-item', appState.currentItem);
      assert.equal(grid().scrollTop, top, 'the playing song never pulls the grid to it');
    }
  }
});

test('Issue #6: a pinned tile and the Movies grid come back on the exact spot after a tab switch', (t) => {
  const items = [
    ...Array.from({ length: 200 }, (_, index) => audio(`Song ${index}`, {
      album: `Album ${String(index).padStart(3, '0')}`, rel: `Album ${index}/01.flac`, mtime: index + 1,
    })),
    ...Array.from({ length: 120 }, (_, index) => video(`Film ${index}`, {
      title: `Film ${String(index).padStart(3, '0')}`, rel: `Films/Film ${index}/film.mkv`, mtime: index + 1,
    })),
  ];
  const { doc, host, emit, size, observerFor, mount } = setup(t, items);
  size(1920);
  trackDockedWidth(doc, host, 1920);
  const albums = () => regions(host, 'Albums');
  observerFor(albums()).resize();
  albums().scrollTop = 10 * 242 + 60;
  observerFor(albums()).resize();
  // Pin a tile in the row that is half above the top edge.
  const perRow = Number(/repeat\((\d+)/.exec(klass(albums(), 'computer-album-grid').style.gridTemplateColumns)[1]);
  const pinned = cardsOf(albums()).find((card) => Number(card.dataset.index) === 10 * perRow);
  assert.ok(pinned, 'the half-hidden row is drawn');
  const pinnedTitle = klass(pinned, 'computer-card-title').textContent;
  event(pinned);
  assert.equal(regions(host, `Songs in ${pinnedTitle}`), klass(host, 'computer-music-panel'));
  for (const tab of ['now-playing', 'library', 'now-playing']) {
    emit('mode-change', tab);
    mount();
    assert.equal(albums().scrollTop, 10 * 242 + 60, 'the pinned tile is not pulled into full view');
    assert.equal(regions(host, `Songs in ${pinnedTitle}`), klass(host, 'computer-music-panel'));
  }

  event(text(host, 'Videos 120'));
  select(host, 'Video view', 'movies');
  const movies = () => regions(host, 'Movies');
  observerFor(movies()).resize();
  const top = 7 * 322 + 45;
  movies().scrollTop = top;
  observerFor(movies()).resize();
  const firstMovie = () => Math.min(...cardsOf(movies()).map((card) => Number(card.dataset.index)));
  const first = firstMovie();
  for (const tab of ['library', 'now-playing', 'tuner']) {
    emit('mode-change', tab);
    mount();
    assert.ok(klass(host, 'computer-results-layout').classList.contains('has-docked-rail'));
    assert.equal(movies().scrollTop, top, `Movies keep their spot after a visit to ${tab}`);
    assert.equal(firstMovie(), first);
  }
});

// Issue #6 (after v0.2.43): "you can go from a folder in Computer to another
// folder and the media moves (usually resets to the top moving from folder to
// folder)". In Chromium the grid stayed put, but the docked song list of the
// tile opened again started at its top instead of where it was left.
test('Issue #6: a tile opened again brings its song list back where it was left, also after a tab switch', (t) => {
  const items = Array.from({ length: 6 * 40 }, (_, index) => audio(`Song ${index}`, {
    album: `Album ${Math.floor(index / 40)}`, track: (index % 40) + 1,
    rel: `Album ${Math.floor(index / 40)}/${String(index % 40).padStart(2, '0')}.flac`, mtime: index + 1,
  }));
  const { doc, host, emit, size, observerFor, mount, appState } = setup(t, items);
  size(1440);
  trackDockedWidth(doc, host, 1440);
  const albums = () => regions(host, 'Albums');
  observerFor(albums()).resize();
  const gridTop = albums().scrollTop;
  const tracks = () => labelled(host, 'Album tracks');
  const open = (title) => {
    event(cardTitled(albums(), title));
    assert.equal(regions(host, `Songs in ${title}`), klass(host, 'computer-music-panel'));
  };
  const scrollTracks = (top) => {
    tracks().scrollTop = top;
    event(tracks(), 'scroll');
  };

  open('Album 1');
  scrollTracks(20 * 36 + 7);
  // A song plays from it, as the reporter had.
  appState.currentItem = { id: 'computer:Song 62' };
  emit('current-item', appState.currentItem);
  open('Album 2');
  assert.equal(tracks().scrollTop, 0, 'a tile opened for the first time starts at its top');
  scrollTracks(5 * 36);
  open('Album 1');
  assert.equal(tracks().scrollTop, 20 * 36 + 7, 'back on Album 1, the list is where it was left');
  open('Album 2');
  assert.equal(tracks().scrollTop, 5 * 36, 'Album 2 kept its own spot');
  assert.equal(albums().scrollTop, gridTop, 'the grid never moves');

  // Close and open again, and a tab switch in between.
  event(text(host, 'Close'));
  open('Album 2');
  assert.equal(tracks().scrollTop, 5 * 36);
  for (const tab of ['now-playing', 'library']) {
    emit('mode-change', tab);
    mount();
    assert.equal(tracks().scrollTop, 5 * 36, `the pinned list comes back after ${tab}`);
  }
  open('Album 1');
  assert.equal(tracks().scrollTop, 20 * 36 + 7, 'the spots survive the tab switch');
  assert.equal(albums().scrollTop, gridTop);
});

test('Issue 6: a fractional results width never makes the docked grid a pixel too narrow for its columns', (t) => {
  const { host, layout, size } = setup(t, library12());
  // Windows at 175%: the undocked grid box is 1815.429px wide, offsetWidth
  // rounds it to 1815 and clientWidth to 1806, a 9px gutter for a 10px bar.
  const grid = regions(host, 'Albums');
  grid.offsetWidth = 1815;
  grid.clientWidth = 1806;
  grid.getBoundingClientRect = () => ({ left: 0, right: 1815.429, top: 0, bottom: 600, width: 1815.429, height: 600 });
  const width = 1839.429;
  size(width);
  const geometry = computerRailGeometry(width, { gutter: 10, index: 24 });
  assert.equal(layout.style['--computer-grid-w'], `${geometry.grid}px`);
  // The docked list inside it holds the full column count.
  const inner = geometry.grid - 10 - 24;
  assert.equal(Math.floor((inner + TILE_GAP) / MUSIC_TILE_STRIDE), geometry.columns);
});

test('Issue 6: each Music view, Videos and back, and a tab switch keep the pinned tile; the rail never jumps to the playing music', (t) => {
  const items = [...library12(), video('Film')];
  const { doc, host, appState, emit, size, mount } = setup(t, items);
  trackDockedWidth(doc, host, 1440);
  size(1440);
  const panel = () => klass(host, 'computer-music-panel');
  const label = () => panel().getAttribute('aria-label');
  appState.currentItem = { id: 'computer:Song 5' };
  emit('current-item', appState.currentItem);
  assert.equal(label(), 'Now playing from Album 5', 'nothing opened yet: the rail follows playback');

  event(cardTitled(host, 'Album 7'));
  assert.equal(label(), 'Songs in Album 7');
  select(host, 'Music view', 'folders');
  assert.equal(label(), 'Music overview', 'another view does not jump to the playing folder');
  event(cardTitled(host, 'Album 2'));
  assert.equal(label(), 'Songs in Album 2');
  select(host, 'Music view', 'albums');
  assert.equal(label(), 'Songs in Album 7', 'Albums shows its own pin again');
  assert.equal(cardTitled(host, 'Album 7').getAttribute('aria-expanded'), 'true');

  event(text(host, 'Videos 1'));
  event(text(host, 'Music 12'));
  assert.equal(label(), 'Songs in Album 7', 'Music after Videos shows the same pin');
  appState.currentItem = { id: 'computer:Song 3' };
  emit('current-item', appState.currentItem);
  assert.equal(label(), 'Songs in Album 7', 'a new track moves nothing');

  emit('mode-change', 'now-playing');
  mount();
  assert.equal(label(), 'Songs in Album 7', 'after Now Playing');
  select(host, 'Music view', 'folders');
  assert.equal(label(), 'Songs in Album 2', 'Folders kept its pin through the tab switch');

  // Close shows the overview, also after the next tab switch.
  event(text(panel(), 'Close'));
  assert.equal(label(), 'Music overview');
  emit('mode-change', 'now-playing');
  mount();
  assert.equal(label(), 'Music overview');
  select(host, 'Music view', 'albums');
  assert.equal(label(), 'Songs in Album 7');
});

test('Issue 6: Show in Computer pins the playing tile, brings it into view and shows its row, from any view or tab', (t) => {
  const items = Array.from({ length: 60 }, (_, index) => audio(`Song ${index}`, {
    album: `Album ${index}`, rel: `Album ${index}/01.flac`, mtime: index + 1,
  }));
  const { doc, host, appState, emit, size, mount } = setup(t, items);
  trackDockedWidth(doc, host, 1440);
  size(1440);
  const panel = () => klass(host, 'computer-music-panel');
  const label = () => panel().getAttribute('aria-label');
  event(cardTitled(host, 'Album 1'));
  appState.currentItem = { id: 'computer:Song 50' };
  emit('current-item', appState.currentItem);
  assert.equal(label(), 'Songs in Album 1', 'playback alone moves nothing');
  assert.equal(regions(host, 'Albums').scrollTop, 0);

  emit('computer-locate-playing');
  assert.equal(label(), 'Songs in Album 50');
  assert.ok(regions(host, 'Albums').scrollTop > 0, 'the grid scrolled to the playing album');
  assert.equal(cardTitled(host, 'Album 50')?.getAttribute('aria-expanded'), 'true');
  assert.equal(tableRows(panel())[0].getAttribute('aria-current'), 'true');

  // Folders: the playing folder's tile; a search is cleared first.
  select(host, 'Music view', 'folders');
  searchFor(host, 'Search music', 'Album 3');
  emit('computer-locate-playing');
  assert.equal(labelled(host, 'Search music').value, '');
  assert.equal(label(), 'Songs in Album 50');
  assert.equal(cardTitled(host, 'Album 50')?.getAttribute('aria-expanded'), 'true');

  // Songs: the playing row comes into view.
  select(host, 'Music view', 'songs');
  emit('computer-locate-playing');
  assert.ok(tableRows(host).some((row) => text(row, 'Song 50')));

  // From another tab: the Computer tab opens on it.
  select(host, 'Music view', 'albums');
  event(text(panel(), 'Close'));
  emit('mode-change', 'now-playing');
  mount({ locate: true });
  assert.equal(label(), 'Songs in Album 50');
  assert.equal(cardTitled(host, 'Album 50')?.getAttribute('aria-expanded'), 'true');

  // Radio playing: nothing to show, nothing moves.
  event(text(panel(), 'Close'));
  appState.currentItem = { id: 'radio:station' };
  emit('computer-locate-playing');
  assert.equal(label(), 'Music overview');
});

test('fractional gutters distinguish classic and overlay scrollbars and reject invalid boxes', (t) => {
  const { host, layout, size } = setup(t, library12());
  const grid = regions(host, 'Albums');
  const check = (outer, inner, exact, expected) => {
    grid.offsetWidth = outer;
    grid.clientWidth = inner;
    grid.getBoundingClientRect = () => ({ width: exact });
    size(1440);
    const geometry = computerRailGeometry(1440, { gutter: expected, index: 24 });
    assert.equal(layout.style['--computer-grid-w'], `${geometry.grid}px`);
  };
  for (const [scale, physicalWidth] of [[1.25, 1004], [1.5, 1202], [1.75, 1404], [2.25, 1803]]) {
    const exact = physicalWidth / scale;
    const outer = Math.round(exact);
    check(outer, outer, exact, 0);
    check(outer, outer - 9, exact, 10);
  }
  for (const [outer, inner, exact] of [[0, 0, 0], [800, 0, 800], [800, 791, 0],
    [800, 802, 800], [800, 791, NaN], [800, 791, Infinity], [NaN, 790, 800]]) {
    check(outer, inner, exact, DEFAULT_GUTTER);
  }
});

test('locate drills into the closest listed ancestor, remembers Back and recovers from removed folders', (t) => {
  const items = [audio('Loose', { rel: 'loose.flac' }), audio('Target', { rel: 'Parent/Child/target.flac' }),
    audio('Other', { rel: 'Parent/other.flac' }), audio('Sibling', { rel: 'Sibling/file.flac' }), video('Film')];
  const { host, appState, size, emit, library } = setup(t, items);
  size(1440);
  select(host, 'Music view', 'folders');
  const panel = klass(host, 'computer-music-panel');
  appState.currentItem = { id: 'computer:Target' };
  emit('current-item');
  event(cardTitled(host, 'Sibling'));
  event(cardTitled(host, 'Sibling'));
  assert.equal(panel.getAttribute('aria-label'), 'Music overview', 'a playing sibling cannot lock this tile open');
  event(cardTitled(host, 'Parent'));
  regions(panel, 'Folder songs').scrollTop = 8;
  emit('computer-locate-playing');
  assert.equal(cardTitled(host, 'Parent').getAttribute('aria-expanded'), 'true');
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Child');
  assert.equal(panel.ownerDocument.activeElement.getAttribute('aria-current'), 'true');
  event(text(host, 'Videos 1'));
  event(text(host, 'Music 4'));
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Child');
  event(labelled(panel, 'Back to Parent'));
  assert.equal(regions(panel, 'Folder songs').scrollTop, 8);
  emit('computer-locate-playing');
  library.change({ items: items.filter((item) => item.id !== 'Target') });
  assert.equal(panel.getAttribute('aria-label'), 'Songs in Parent');
  assert.equal(regions(panel, 'Folder songs').scrollTop, 8);
  library.change({ items: items.filter((item) => !item.rel.startsWith('Parent/')) });
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
  library.change({ items: [], folders: [] });
  library.change({ items, folders: saved });
  assert.equal(panel.getAttribute('aria-label'), 'Music overview');
});

test('Artists, Genres, video, clips and both audiobook layouts reveal and focus the playing row', (t) => {
  const chapters = Array.from({ length: 65 }, (_, i) => ({ start: i * 60, title: 'Chapter ' + i }));
  const files = Array.from({ length: 40 }, (_, track) => audio('Part ' + track, { ext: 'm4b', album: 'Parts', track }));
  const items = [audio('Music track', { artist: 'Player', genre: 'Rock' }), video('Film'),
    audio('Clip', { duration: 1, rel: 'FX/deep/clip.flac' }),
    audio('Long book', { ext: 'm4b', album: 'Long book', duration: 6500, chapters }),
    audio('Solo', { ext: 'm4b', album: 'Solo' }), ...files];
  // The setup's Music chip count omits snippets.
  const { host, doc, appState, emit, mount, library } = setup(t, items.filter((item) => item.id !== 'Clip'));
  library.change({ items });
  const locate = (id, label = id) => {
    appState.currentItem = { id: 'computer:' + id };
    emit('current-item');
    emit('computer-locate-playing');
    assert.ok(doc.activeElement && text(doc.activeElement, label), 'focused row: ' + label);
    assert.equal(doc.activeElement.getAttribute('aria-current'), 'true');
  };
  mount({ playbackPosition: () => ({ itemId: 'computer:Long book', position: 3601 }) });
  for (const view of ['artists', 'genres']) {
    select(host, 'Music view', view);
    locate('Music track');
  }
  locate('Film');
  locate('Clip');
  locate('Part 39');
  locate('Solo');
  locate('Long book', 'Chapter 60');
});

test('a locate click while Computer is loading survives until the library arrives', (t) => {
  const items = library12();
  const { host, appState, emit, library, size } = setup(t, items);
  size(1440);
  library.change({ loaded: false, items: [] });
  appState.currentItem = { id: 'computer:Song 9' };
  emit('computer-locate-playing');
  library.change({ loaded: true, items });
  assert.equal(klass(host, 'computer-music-panel').getAttribute('aria-label'), 'Songs in Album 9');

  library.change({ loaded: false, items: [] });
  emit('computer-locate-playing');
  appState.currentItem = { id: 'computer:Song 10' };
  emit('current-item');
  library.change({ loaded: true, items });
  assert.equal(klass(host, 'computer-music-panel').getAttribute('aria-label'), 'Music overview');
});

test('rail files are ASCII with consistent line endings and no trailing spaces', () => {
  for (const path of [
    'src/modes/computer-music-panel.js', 'src/modes/computer-window.js', 'src/modes/computer-alpha-scrubber.js',
    'tests/computer-docked-rail.test.js', 'tests/computer-alpha-scrubber.test.js',
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /[^\x00-\x7f]/, `${path} is ASCII`);
    assert.doesNotMatch(source, /[ \t]+\r?$/m, `${path} has no trailing whitespace`);
  }
  for (const path of [
    'src/modes/computer-music-panel.js', 'src/modes/computer.js', 'src/modes/computer-browse.js',
    ...['surface', 'lock-gate', 'drag-drop', 'play-feedback', 'catalog-view',
      'folder-rename', 'groups', 'folder-browser', 'book-page', 'video-pages']
      .map(name => 'src/modes/computer-' + name + '.js'),
    'src/modes/computer-window.js', 'src/modes/computer-alpha-scrubber.js', 'src/styles/computer.css',
    'tests/computer-docked-rail.test.js', 'tests/computer-alpha-scrubber.test.js', 'tests/computer-browser.test.js',
  ]) {
    const source = path.endsWith('.css') ? readCssSync(path) : read(path);
    const crlf = (source.match(/\r\n/g) || []).length;
    const lf = (source.match(/\n/g) || []).length;
    assert.equal(crlf, lf, `${path} uses CRLF`);
  }
});
