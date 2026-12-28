import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { folderTree, showsOf } from '../src/lib/computer-catalog.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import {
  bindComputerSelection, COMPUTER_DRAG_TYPE, createComputerSelection, peekComputerDragPayload,
} from '../src/lib/computer-selection.js';
import {
  addFavorite, getState, initState, loadComputerStars,
  normalizeSettings, STORAGE_KEYS, subscribe,
} from '../src/lib/state.js';
import { createFavoriteGroup } from '../src/lib/favorite-groups.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { COMPUTER_FOLDER_VIEWS_KEY } from '../src/lib/computer-folder-views.js';
import {
  mountBookPage, mountFolderBrowser, mountGenres, mountShowPage,
} from '../src/modes/computer-browse.js';
import { mountComputerFileGrid } from '../src/modes/computer-file-grid.js';
import { mountComputerFavorites } from '../src/modes/computer-favorites.js';
import { mountComputerPlaylist } from '../src/modes/computer-playlist-view.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { FakeElement, closestTagOrClass } from './helpers/fake-dom.js';

const settle = () => new Promise(setImmediate);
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
  clientHeight = 520;

  get textContent() {
    if ((this.tagName === 'TD' || this.tagName === 'BUTTON' || this.tagName === 'SPAN') && this.children.length) {
      return this.children.map((child) => child.textContent).join('') || this.text;
    }
    return this.text;
  }
  set textContent(value) { this.text = value; }

  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }

  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === this.ownerDocument?.body) return true;
      cur = cur.parentElement;
    }
    return false;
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
    if (this.contains(this.ownerDocument?.activeElement)) this.ownerDocument.activeElement = null;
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
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  querySelectorAll(selector) {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    return walk(this).filter((node) => parts.some((part) => (
      part.startsWith('.') ? hasClass(node, part.slice(1)) : node.tagName === part.toUpperCase()
    )));
  }
}

class Doc extends EventTarget {
  constructor() {
    super();
    this.activeElement = null;
    this.body = this.createElement('body');
    this.documentElement = this.createElement('html');
    this.documentElement.append(this.body);
  }
  createElement(tag) {
    const node = new Node('', tag);
    node.ownerDocument = this;
    return node;
  }
  createElementNS(_ns, tag) { return this.createElement(tag); }
  getElementById(id) { return walk(this.body).find((node) => node.id === id) || null; }
  querySelector(selector) { return this.body.querySelector(selector); }
}

function walk(root, out = []) {
  for (const child of root.children || []) {
    out.push(child);
    walk(child, out);
  }
  return out;
}

const hasClass = (node, cls) => String(node?.className || '').split(/\s+/).includes(cls) || Boolean(node?.classList?.contains?.(cls));
const byTag = (root, tag) => walk(root).filter((node) => node.tagName === tag.toUpperCase());
const byClass = (root, cls) => walk(root).filter((node) => hasClass(node, cls));
const headerOf = (root, col) => byTag(root, 'th').find((node) => node.dataset.column === col);
const tableRows = (root) => {
  const tbody = byTag(root, 'tbody')[0];
  if (!tbody) return [];
  return tbody.children.filter((row) => row.getAttribute('aria-hidden') !== 'true'
    && !hasClass(row, 'computer-inline-header')
    && !hasClass(row, 'computer-disc'));
};
const rowTitles = (root) => tableRows(root).flatMap((row) =>
  row.children.filter((cell) => cell.dataset.column === 'title').map((cell) => {
    const label = byClass(cell, 'computer-cell-wrap')[0];
    return label ? label.textContent : cell.textContent;
  }));
const cardTitles = (root) => byClass(root, 'computer-card-title').map((node) => node.textContent);
const fire = (node, type = 'click', extra = {}) => {
  const evt = new Event(type, { bubbles: true, cancelable: true });
  for (const [k, v] of Object.entries(extra)) Object.defineProperty(evt, k, { value: v, configurable: true });
  Object.defineProperty(evt, 'target', { value: extra.target ?? node, configurable: true });
  for (let cur = node; cur; cur = evt.bubbles && !evt.cancelBubble ? cur.parentElement : null) {
    cur.dispatchEvent(evt);
  }
  return evt;
};

function fakeLibrary(t, initial) {
  let state = {
    revision: 1, loaded: true, folders: [], items: [], error: '', status: idle, ...initial,
  };
  const listeners = new Set();
  function change(next) {
    state = { ...state, ...next };
    for (const fn of listeners) fn(state);
  }
  return {
    change,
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

async function makeEnv(t) {
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
  };
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear(),
  };
  const stars = fakeComputerStars();
  globalThis.fetch = stars.fetch;
  resetControlSession();
  const doc = new Doc();
  const win = Object.assign(new EventTarget(), {
    document: doc,
    innerWidth: 1280,
    innerHeight: 800,
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({}),
  });
  doc.defaultView = win;
  globalThis.document = doc;
  globalThis.window = win;
  resetComputerSessionViewForTests();
  await initState();
  await loadComputerStars();
  t.after(() => {
    resetComputerSessionViewForTests();
    resetControlSession();
    Object.assign(globalThis, prev);
  });
  return { doc, win, storage };
}

function videoEntry(id, title, extra = {}) {
  return {
    id,
    kind: 'video',
    folder: 'vids',
    rel: `Music Videos/${title}.mp4`,
    ext: 'mp4',
    title,
    year: 2020,
    duration: 210,
    size: 50_000_000,
    width: 1920,
    height: 1080,
    vcodec: 'h264',
    has_cover: true,
    mtime: 100,
    ...extra,
  };
}

function audioEntry(id, title, extra = {}) {
  return {
    id,
    kind: 'audio',
    folder: 'music',
    rel: `Artist/${title}.flac`,
    ext: 'flac',
    title,
    artist: 'Band',
    album: 'Record',
    year: 2021,
    duration: 180,
    size: 20_000_000,
    acodec: 'flac',
    has_cover: true,
    mtime: 100,
    ...extra,
  };
}

test('Videos folder headers sort by Title, Year, Length, Size, and Quality, preserve keyboard focus, and play in sorted order', async (t) => {
  const { doc, win } = await makeEnv(t);
  const play = t.mock.fn();
  const folders = [{ id: 'vids', path: 'D:\\Videos', available: true }];
  const items = [
    videoEntry('v1', 'Zeta Clip', { year: 2005, duration: 300, size: 150_000_000, height: 720, vcodec: 'av1' }),
    videoEntry('v2', 'Alpha Clip', { year: 2024, duration: 120, size: 25_000_000, height: 2160, vcodec: 'hevc' }),
    videoEntry('v3', 'Mid Clip', { year: 2015, duration: 200, size: 80_000_000, height: 1080, vcodec: 'vp9' }),
  ];
  const tree = folderTree(folders, items);
  const mvFolder = tree.roots[0].children.values().next().value;
  const host = doc.createElement('section');
  doc.body.append(host);

  const screen = mountFolderBrowser(host, tree, mvFolder, {
    kind: 'videos',
    query: '',
    onBack() {},
    goToFolder() {},
    play,
    currentId: () => null,
    technical: () => true,
    windowOptions: { win },
    empty: () => '',
    videoTitleSource: () => 'metadata',
  });

  for (const col of ['title', 'year', 'length', 'size', 'quality']) {
    const th = headerOf(host, col);
    assert.ok(th, `${col} header exists`);
    assert.ok(byTag(th, 'button').length > 0, `${col} header is sortable`);
  }

  // Keyboard sort keeps focus on the inline header button across repeated presses
  const yearBtn = byTag(headerOf(host, 'year'), 'button')[0];
  yearBtn.focus();
  fire(yearBtn, 'keydown', { key: 'Enter' });
  assert.equal(headerOf(host, 'year').getAttribute('aria-sort'), 'ascending');
  assert.equal(doc.activeElement, yearBtn);
  assert.deepEqual(rowTitles(host), ['Zeta Clip', 'Mid Clip', 'Alpha Clip']);
  fire(yearBtn, 'keydown', { key: 'Enter' });
  assert.equal(headerOf(host, 'year').getAttribute('aria-sort'), 'descending');
  assert.equal(doc.activeElement, yearBtn);
  assert.deepEqual(rowTitles(host), ['Alpha Clip', 'Mid Clip', 'Zeta Clip']);

  // Sort by Size ascending
  const sizeBtn = byTag(headerOf(host, 'size'), 'button')[0];
  fire(sizeBtn);
  assert.equal(headerOf(host, 'size').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(host), ['Alpha Clip', 'Mid Clip', 'Zeta Clip']);

  // Sort by Quality descending (4K -> 1080p -> 720p)
  const qualBtn = byTag(headerOf(host, 'quality'), 'button')[0];
  fire(qualBtn);
  fire(qualBtn);
  assert.equal(headerOf(host, 'quality').getAttribute('aria-sort'), 'descending');
  assert.deepEqual(rowTitles(host), ['Alpha Clip', 'Mid Clip', 'Zeta Clip']);

  // Clicking a row plays in the current sorted order
  fire(tableRows(host)[1], 'click');
  assert.deepEqual(play.mock.calls.at(-1).arguments[0].map((e) => e.id), ['v2', 'v3', 'v1']);
  assert.equal(play.mock.calls.at(-1).arguments[1], 1);

  screen.destroy();
});

test('Show episodes, Audiobook chapters, and Genres tables all support header sorting', async (t) => {
  const { doc, win } = await makeEnv(t);
  const play = t.mock.fn();

  // 1. Show episodes
  const episodes = [
    videoEntry('e1', 'Pilot', { rel: 'Show/S01E01 - Pilot.mp4', season: 1, episode: 1, duration: 2400 }),
    videoEntry('e2', 'Finale', { rel: 'Show/S01E10 - Finale.mp4', season: 1, episode: 10, duration: 3600 }),
    videoEntry('e3', 'Awakening', { rel: 'Show/S01E02 - Awakening.mp4', season: 1, episode: 2, duration: 1800 }),
  ];
  const [show] = showsOf(episodes);
  const showHost = doc.createElement('section');
  doc.body.append(showHost);
  const showPage = mountShowPage(showHost, show, {
    onBack() {}, play, currentId: () => null, technical: () => false, windowOptions: { win }, query: '', empty: () => '',
  });
  fire(byTag(headerOf(showHost, 'length'), 'button')[0]);
  assert.equal(headerOf(showHost, 'length').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(showHost), ['Awakening', 'Pilot', 'Finale']);
  fire(byTag(headerOf(showHost, 'episode'), 'button')[0]);
  assert.equal(headerOf(showHost, 'episode').getAttribute('aria-sort'), 'ascending');
  assert.ok(byClass(showHost, 'computer-disc').length > 0, 'ascending Episode keeps season headings');
  showPage.destroy();

  // 2. Genres
  const genreHost = doc.createElement('section');
  doc.body.append(genreHost);
  const genres = [
    { key: 'rock', title: 'Rock', entries: [1, 2] },
    { key: 'ambient', title: 'Ambient', entries: [1, 2, 3, 4, 5] },
    { key: 'jazz', title: 'Jazz', entries: [1] },
  ];
  const genreView = mountGenres(genreHost, genres, {
    open() {}, currentId: () => null, technical: () => false, windowOptions: { win }, empty: () => '',
  });
  fire(byTag(headerOf(genreHost, 'songs'), 'button')[0]);
  assert.equal(headerOf(genreHost, 'songs').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(tableRows(genreHost).map((r) => r.children[0].textContent), ['Jazz', 'Rock', 'Ambient']);
  genreView.destroy();

  // 3. Audiobook chapters
  const bookEntry = audioEntry('b1', 'Novel', {
    ext: 'm4b', genre: 'Audiobook', rel: 'Novel.m4b',
    chapters: [
      { title: 'Zebra', start: 0 },
      { title: 'Apple', start: 600 },
      { title: 'Middle', start: 300 },
    ],
  });
  const bookHost = doc.createElement('section');
  doc.body.append(bookHost);
  const bookPage = mountBookPage(bookHost, {
    key: 'book:b1', title: 'Novel', author: 'Author', entries: [bookEntry], duration: 1200,
  }, {
    onBack() {}, playBook() {}, currentId: () => null, technical: () => false, windowOptions: { win }, query: '', empty: () => '',
  });
  fire(byTag(headerOf(bookHost, 'title'), 'button')[0]);
  assert.equal(headerOf(bookHost, 'title').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(bookHost), ['Apple', 'Middle', 'Zebra']);
  bookPage.destroy();
});

test('Favorites and Playlists support non-destructive 3-state header sorting and offline/category/reorder parity in thumbnail mode', async (t) => {
  const { doc, win } = await makeEnv(t);
  const unbindSel = bindComputerSelection(createComputerSelection());
  t.after(unbindSel);
  const items = [
    audioEntry('a1', 'Bravo', { artist: 'Zulu', duration: 200, size: 30_000 }),
    audioEntry('a2', 'Alpha', { artist: 'Echo', duration: 100, size: 10_000 }),
    videoEntry('v9', 'Charlie Clip', { folder: 'offline_drv', height: 1080, vcodec: 'hevc' }),
  ];

  // Favorites: 3-state cycle asc -> desc -> custom
  const favHost = doc.createElement('section');
  const selBar = doc.createElement('div');
  doc.body.append(favHost, selBar);
  const favs = items.map((e) => makeComputerItem(e));
  for (const f of favs) await addFavorite(f);
  const { group } = createFavoriteGroup('Best', { assign: favs[0].id });

  const reorderFav = t.mock.fn();
  const favView = mountComputerFavorites(favHost, {
    play() {}, onMissing() {}, currentId: () => null, technical: () => false,
    windowOptions: { win }, empty: () => '', selectionBar: selBar, onReorder: reorderFav,
  });
  const snap = {
    revision: 1,
    items,
    folders: [{ id: 'music', available: true }, { id: 'offline_drv', available: false }],
    missingFiles: new Set(),
  };
  favView.update(favs, snap, '', true, null, favs.map((f) => f.id));
  assert.deepEqual(rowTitles(favHost), ['Bravo', 'Alpha', 'Charlie Clip']);

  const favTitleBtn = byTag(headerOf(favHost, 'title'), 'button')[0];
  fire(favTitleBtn);
  assert.equal(headerOf(favHost, 'title').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(favHost), ['Alpha', 'Bravo', 'Charlie Clip']);
  fire(favTitleBtn);
  assert.equal(headerOf(favHost, 'title').getAttribute('aria-sort'), 'descending');
  assert.deepEqual(rowTitles(favHost), ['Charlie Clip', 'Bravo', 'Alpha']);
  fire(favTitleBtn);
  assert.equal(headerOf(favHost, 'title').getAttribute('aria-sort'), null);
  assert.deepEqual(rowTitles(favHost), ['Bravo', 'Alpha', 'Charlie Clip']);
  favView.destroy();

  // Favorites in Grid view: keeps cached artwork for offline favorite, renders Lists category button, preserves selected list
  const favGridHost = doc.createElement('section');
  doc.body.append(favGridHost);
  const loadedFavArt = [];
  const favGrid = mountComputerFavorites(favGridHost, {
    play() {}, onMissing() {}, currentId: () => null, technical: () => true,
    loadImage: async (img, src) => { loadedFavArt.push(src); img.src = src; },
    windowOptions: { win }, empty: () => '', selectionBar: selBar, onReorder: reorderFav,
    fileView: 'grid', saved: { group: '' },
  });
  favGrid.update(favs, snap, '', true, null, favs.map((f) => f.id));
  await settle();
  assert.ok(loadedFavArt.includes('/api/v1/computer/art/v9'), 'offline favorite retains cached artwork in thumbnail view');
  assert.ok(byClass(favGridHost, 'computer-row-lists').some((b) => b.textContent === 'Best'), 'Favorites thumbnail card renders category list pill');
  const listSelect = byClass(favGridHost, 'computer-sort')[0];
  listSelect.value = group.id;
  fire(listSelect, 'change');
  assert.equal(favGrid.location().group, group.id, 'selected Favorites list preserved in location()');
  assert.deepEqual(cardTitles(favGridHost), ['Bravo']);
  favGrid.destroy();

  // Playlist: Grip/Actions non-sortable; Title/Length/Size sortable with 3-state cycle
  const plHost = doc.createElement('section');
  doc.body.append(plHost);
  const plView = mountComputerPlaylist(plHost, {
    bindDrop() {}, onPlay() {}, currentId: () => null, windowOptions: { win },
  });
  plView.update({ id: 'p1', name: 'Mix', locked: false }, items.slice(0, 2).concat([audioEntry('a3', 'Charlie', { size: 20_000 })]), null);
  const sortBtns = (th) => byTag(th, 'button').filter((b) => !hasClass(b, 'computer-columns-button'));
  assert.equal(sortBtns(headerOf(plHost, 'grip')).length, 0);
  assert.equal(sortBtns(headerOf(plHost, 'actions')).length, 0);
  const plSizeBtn = byTag(headerOf(plHost, 'size'), 'button')[0];
  fire(plSizeBtn);
  assert.equal(headerOf(plHost, 'size').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(plHost), ['Alpha', 'Charlie', 'Bravo']);
  fire(plSizeBtn);
  assert.equal(headerOf(plHost, 'size').getAttribute('aria-sort'), 'descending');
  assert.deepEqual(rowTitles(plHost), ['Bravo', 'Charlie', 'Alpha']);
  fire(plSizeBtn);
  assert.equal(headerOf(plHost, 'size').getAttribute('aria-sort'), null);
  assert.deepEqual(rowTitles(plHost), ['Bravo', 'Alpha', 'Charlie']);
  plView.destroy();
});

test('File thumbnail grid supports Ctrl/Shift multi-select, multi-item drag, and live technical badge refresh', async (t) => {
  const { doc, win } = await makeEnv(t);
  const selection = createComputerSelection();
  const unbindSel = bindComputerSelection(selection);
  t.after(unbindSel);

  let tech = false;
  const play = t.mock.fn();
  const host = doc.createElement('section');
  doc.body.append(host);
  const items = [
    videoEntry('v1', 'Clip One', { height: 1080, vcodec: 'hevc' }),
    videoEntry('v2', 'Clip Two', { height: 720, vcodec: 'vp9' }),
    videoEntry('v3', 'Clip Three', { height: 2160, vcodec: 'av1' }),
    videoEntry('v4', 'Offline Clip', { height: 1080, vcodec: 'h264', offline: true }),
  ];

  const grid = mountComputerFileGrid(host, {
    label: 'Videos', viewMode: 'grid', isVideo: true,
    currentId: () => null, technical: () => tech,
    loadImage: async () => {}, windowOptions: { win },
    offline: (entry) => Boolean(entry?.offline),
    onPlay: play,
  });
  grid.update(items, null, 0, null);

  // Technical badges update immediately when technical() flips
  assert.deepEqual(byClass(host, 'computer-badge').map((b) => b.textContent), ['1080p', '720p', '4K', '1080p']);
  tech = true;
  grid.update(items, null, 0, null);
  assert.deepEqual(byClass(host, 'computer-badge').map((b) => b.textContent), ['1080p \u00b7 HEVC', '720p \u00b7 VP9', '4K \u00b7 AV1', '1080p \u00b7 H264']);

  // Ctrl+click and Shift+click multi-select available cards without starting playback; offline cards cannot be selected or dragged outside Favorites
  const cards = byClass(host, 'computer-album-card');
  fire(cards[3], 'click', { ctrlKey: true });
  assert.equal(selection.size(), 0);
  const blockedTransfer = { setData: t.mock.fn(), clearData: t.mock.fn(), effectAllowed: '' };
  fire(cards[3], 'dragstart', { dataTransfer: blockedTransfer });
  assert.equal(blockedTransfer.setData.mock.callCount(), 0);
  fire(cards[0], 'click', { ctrlKey: true });
  fire(cards[2], 'click', { shiftKey: true });
  assert.equal(play.mock.callCount(), 0);
  assert.equal(selection.size(), 3);
  assert.ok(cards[0].classList.contains('is-multi-selected'));
  assert.ok(cards[2].classList.contains('is-multi-selected'));

  // Dragging a selected card drags all 3 selected items
  const transfer = { setData: t.mock.fn(), clearData: t.mock.fn(), effectAllowed: '' };
  fire(cards[0], 'dragstart', { dataTransfer: transfer });
  assert.equal(peekComputerDragPayload()?.count, 3);
  assert.equal(transfer.setData.mock.calls[0].arguments[0], COMPUTER_DRAG_TYPE);

  // Plain click clears selection and plays
  fire(cards[1], 'click');
  assert.equal(selection.size(), 0);
  assert.equal(play.mock.callCount(), 1);
  assert.equal(play.mock.calls[0].arguments[1].id, 'v2');

  grid.destroy();
});

test('Computer file view switches between List, Grid, and Large thumbnails, loads artwork, preserves sort, and persists setting', async (t) => {
  const { doc, win, storage } = await makeEnv(t);
  assert.equal(normalizeSettings({ computerFileView: 'grid' }).computerFileView, 'grid');
  assert.equal(normalizeSettings({ computerFileView: 'large' }).computerFileView, 'large');
  assert.equal(normalizeSettings({ computerFileView: 'bogus' }).computerFileView, 'list');

  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-results\.has-alpha-index[^}]*> \.computer-file-grid-wrap > \.computer-viewport/);

  const items = [
    videoEntry('mv1', 'Zeta Video', { rel: 'Music Videos/Zeta File.mp4', year: 2010, height: 720, size: 40_000_000 }),
    videoEntry('mv2', 'Alpha Video', { rel: 'Music Videos/Alpha File.mp4', year: 2024, height: 2160, size: 180_000_000 }),
    audioEntry('s1', 'Song One'),
  ];
  const library = fakeLibrary(t, {
    folders: [{ id: 'vids', path: 'D:\\Videos', available: true }, { id: 'music', path: 'D:\\Music', available: true }],
    items,
  });

  const loadedSources = [];
  const loadImage = async (img, source) => {
    loadedSources.push(source);
    img.src = source;
  };
  getState().currentItem = { id: 'computer:mv2' };
  const play = t.mock.fn();
  const host = doc.createElement('div');
  doc.body.append(host);

  const destroy = renderComputer(host, {
    library,
    doc,
    win,
    play,
    loadImage,
    windowOptions: { win },
    onState: subscribe,
  });
  await settle();

  // Switch to Videos -> Folders -> Music Videos
  const videosChip = byTag(host, 'button').find((b) => b.textContent.startsWith('Videos'));
  fire(videosChip);
  await settle();

  // Movies view (container cards) hides the file view switcher
  const switcher = byClass(host, 'computer-file-view-switch')[0];
  assert.ok(switcher, 'file view switcher mounted');
  assert.equal(switcher.hidden, true);

  const videoSelect = byTag(host, 'select').find((s) => s.getAttribute('aria-label') === 'Video view');
  videoSelect.value = 'folders';
  fire(videoSelect, 'change');
  await settle();

  // Open Music Videos folder card
  const mvCard = byClass(host, 'computer-album-card').find((c) => c.textContent.includes('Music Videos'));
  assert.ok(mvCard, 'Music Videos folder card rendered');
  fire(mvCard);
  await settle();

  // Inside folder with video files: file view switcher is visible and defaults to List
  assert.equal(switcher.hidden, false);
  const viewBtn = (mode) => byClass(switcher, 'computer-file-view-btn').find((b) => b.dataset.fileView === mode);
  assert.equal(viewBtn('list').getAttribute('aria-pressed'), 'true');
  assert.equal(tableRows(host).length, 2);

  // Sort by Year descending in List view
  const yearBtn = byTag(headerOf(host, 'year'), 'button')[0];
  fire(yearBtn);
  fire(yearBtn);
  assert.deepEqual(rowTitles(host), ['Alpha Video', 'Zeta Video']);

  // Switch to Grid thumbnails
  loadedSources.length = 0;
  fire(viewBtn('grid'));
  await settle();
  assert.equal(viewBtn('grid').getAttribute('aria-pressed'), 'true');
  const savedView = () => JSON.parse(storage.get(COMPUTER_FOLDER_VIEWS_KEY)).views.videos['["vids","Music Videos"]'];
  assert.equal(savedView(), 'grid');
  assert.equal(getState().settings.computerFileView, 'list');
  assert.equal(JSON.parse(storage.get(STORAGE_KEYS.settings)).computerFileView, 'list');
  assert.deepEqual(cardTitles(host), ['Alpha Video', 'Zeta Video']);
  assert.ok(loadedSources.includes('/api/v1/computer/art/mv2'));
  assert.ok(loadedSources.includes('/api/v1/computer/art/mv1'));
  assert.equal(loadedSources.some((src) => src.includes('size=large')), false);

  // Active playing card is highlighted
  const playingCards = byClass(host, 'computer-album-card').filter((c) => hasClass(c, 'is-playing'));
  assert.equal(playingCards.length, 1);
  assert.ok(playingCards[0].textContent.includes('Alpha Video'));

  // Inline sort bar flips direction cleanly
  const dirBtn = byClass(host, 'computer-file-sort-dir')[0];
  fire(dirBtn);
  await settle();
  assert.deepEqual(cardTitles(host), ['Zeta Video', 'Alpha Video']);

  // Switch to Large thumbnails -> requests size=large artwork
  loadedSources.length = 0;
  fire(viewBtn('large'));
  await settle();
  assert.equal(viewBtn('large').getAttribute('aria-pressed'), 'true');
  assert.equal(savedView(), 'large');
  assert.ok(loadedSources.includes('/api/v1/computer/art/mv1?size=large'));
  assert.ok(loadedSources.includes('/api/v1/computer/art/mv2?size=large'));

  // Clicking a file thumbnail card plays it in the current sorted order
  const firstCard = byClass(host, 'computer-album-card')[0];
  fire(firstCard);
  assert.equal(play.mock.callCount(), 1);
  assert.deepEqual(play.mock.calls[0].arguments[0].map((e) => e.id), ['mv1', 'mv2']);
  assert.equal(play.mock.calls[0].arguments[1], 0);

  // Switch back to List -> preserves ascending Year sort
  fire(viewBtn('list'));
  await settle();
  assert.equal(headerOf(host, 'year').getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(rowTitles(host), ['Zeta Video', 'Alpha Video']);
  assert.equal(savedView(), 'list');

  videoSelect.value = 'videos';
  fire(videoSelect, 'change');
  fire(viewBtn('grid'));
  assert.equal(getState().settings.computerFileView, 'grid');
  assert.equal(JSON.parse(storage.get(STORAGE_KEYS.settings)).computerFileView, 'grid');
  assert.equal(savedView(), 'list');

  destroy();
});

test('Folder split-view gap, video Resume pill positioning, and walking status without premature 0 found', async (t) => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(
    css,
    /\.computer-album-page > \.computer-album-scroll:not\(\.computer-artist-albums\):has\(~ :is\(\.computer-folder-table-scroll, \.computer-file-grid-wrap\):not\(\[hidden\]\)\)\s*\{[^}]*flex:\s*0 1 auto;[^}]*max-height:\s*min\(46%/,
    'subfolder grid shrinks to its rendered rows above files instead of leaving a 50% gap',
  );
  assert.match(
    css,
    /\.computer-file-card:has\(> \.computer-video-resume\)\s*\{\s*container-type:\s*inline-size;\s*\}/,
    'file cards with Resume enable container query sizing so offsets track narrow columns',
  );
  assert.match(
    css,
    /\.computer-file-grid\s*\{\s*--computer-resume-top:\s*max\(4px,\s*calc\(100cqw - 34px\)\);\s*\}/,
    'square file cards position Resume relative to live thumbnail height',
  );
  assert.match(
    css,
    /\.computer-file-grid\.computer-file-grid-video\s*\{\s*--computer-resume-top:\s*max\(4px,\s*calc\(75cqw - 34px\)\);\s*\}/,
    '4:3 video cards position Resume inside the thumbnail at any card width',
  );
  assert.match(
    css,
    /\.computer-file-card > \.computer-video-resume\s*\{[^}]*top:\s*var\(--computer-resume-top,\s*max\(4px,\s*calc\(150cqw - 38px\)\)\);/,
    'Resume button scales with card width across 2:3 posters, 1:1 tiles, and 4:3 video thumbs',
  );

  const { doc, win } = await makeEnv(t);
  const host = doc.createElement('section');
  doc.body.append(host);
  const listeners = new Set();
  let snap = {
    loaded: true,
    revision: 1,
    folders: [{ id: 'vid', path: 'D:\\Movies', available: true }],
    items: [videoEntry('mv1', 'Cube (1997)', { folder: 'vid', rel: 'Horror/Cube (1997).mkv' })],
    missingFiles: new Set(),
    status: { scanning: true, phase: 'walking', files_found: 0, files_read: 0, files_to_read: 0, ffprobe: true },
  };
  const emitSnap = (next) => {
    snap = next;
    for (const fn of listeners) fn(snap);
  };
  const destroy = renderComputer(host, {
    play() {},
    currentId: () => null,
    loadImage: async () => {},
    windowOptions: { win },
    library: {
      openComputerLibrary() {},
      closeComputerLibrary() {},
      getComputerLibrary: () => snap,
      subscribeComputerLibrary(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      rescan() {},
      rescanFolder() {},
      rescanFolders() {},
      cancel() {},
      retry() {},
      foldersChanged() {},
      refreshAvailability() {},
    },
    folderDeps: {
      listComputerFolders: async () => ({ folders: snap.folders }),
      addComputerFolder: async () => ({ folders: snap.folders }),
      removeComputerFolder: async () => ({ folders: snap.folders }),
      relocateComputerFolder: async () => ({ folders: snap.folders }),
      pickComputerFolder: async () => ({ available: false }),
    },
  });
  await settle();
  const phaseNode = byClass(host, 'computer-scan-text')[0];
  assert.equal(phaseNode.textContent, 'Looking for files...');
  emitSnap({ ...snap, status: { ...snap.status, files_found: 10 } });
  assert.equal(phaseNode.textContent, 'Looking for files... 10 found');
  destroy();
});
