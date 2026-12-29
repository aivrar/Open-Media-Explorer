import test from 'node:test';
import assert from 'node:assert/strict';
import { folderTree } from '../src/lib/computer-catalog.js';
import {
  COMPUTER_FOLDER_NAMES_KEY,
  cleanFolderDisplayName,
  getComputerFolderName,
  onComputerFolderNamesChange,
  removeComputerFolderNamesForRoot,
  resetComputerFolderNamesCache,
  setComputerFolderName,
} from '../src/lib/computer-folder-names.js';
import { PROFILE_STORAGE_KEYS } from '../src/lib/profile-storage.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { closeBookReader, isBookReaderOpen, openBookReader } from '../src/modes/book-reader.js';
import { mountBookPage } from '../src/modes/computer-browse.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { partResumeGeneration, rememberPartResume } from '../src/lib/part-resume.js';
import { FakeElement } from './helpers/fake-dom.js';

function withLocalStorage(t) {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  resetComputerFolderNamesCache();
  t.after(() => {
    globalThis.localStorage = prev;
    resetComputerFolderNamesCache();
  });
  return store;
}

test('Discussion #8: custom folder display names persist, disambiguate duplicate roots, and clean up', (t) => {
  const store = withLocalStorage(t);
  assert.ok(PROFILE_STORAGE_KEYS.includes(COMPUTER_FOLDER_NAMES_KEY));
  assert.equal(cleanFolderDisplayName('  Anime\t\u200B  Collection  '), 'Anime Collection');

  const events = [];
  const stop = onComputerFolderNamesChange((key) => events.push(key));
  t.after(stop);

  const rootA = JSON.stringify(['r1']);
  const rootB = JSON.stringify(['r2']);
  const sub = JSON.stringify(['r1', 'Shows']);
  setComputerFolderName(rootA, 'Anime Drive');
  setComputerFolderName(sub, 'Classic Shows');
  assert.equal(getComputerFolderName(rootA), 'Anime Drive');
  assert.equal(getComputerFolderName(sub), 'Classic Shows');
  assert.equal(events.length, 2);

  const saved = [
    { id: 'r1', path: 'D:\\Videos', available: true },
    { id: 'r2', path: 'E:\\Videos', available: true },
  ];
  const entries = [
    { id: 'v1', folder: 'r1', kind: 'video', rel: 'Shows/Ep1.mkv', title: 'Ep1' },
    { id: 'v2', folder: 'r2', kind: 'video', rel: 'Film.mkv', title: 'Film' },
  ];
  const tree = folderTree(saved, entries, { folderName: getComputerFolderName });
  assert.equal(tree.nodes.get(rootA).title, 'Anime Drive');
  assert.equal(tree.nodes.get(rootA).defaultTitle, 'Videos');
  assert.equal(tree.nodes.get(rootB).title, 'Videos');
  assert.equal(tree.nodes.get(sub).title, 'Classic Shows');

  removeComputerFolderNamesForRoot('r1');
  assert.equal(getComputerFolderName(rootA), '');
  assert.equal(getComputerFolderName(sub), '');
  assert.equal(store.has(COMPUTER_FOLDER_NAMES_KEY), false);
});

class ReaderNode extends FakeElement {
  style = {};
  scrollTop = 0;
  scrollLeft = 0;
  naturalWidth = 800;
  append(...nodes) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) {
    for (let cur = node; cur; cur = cur.parentElement) if (cur === this) return true;
    return false;
  }
  focus() { this.ownerDocument.activeElement = this; }
}

test('Discussion #8: Companion Media reader steps through CBZ pages, cycles zoom, and closes cleanly', async (t) => {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new ReaderNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const app = doc.createElement('div');
  doc.body.append(app);
  doc.getElementById = id => id === 'app' ? app : null;
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  const revoked = [];
  let urlSeq = 0;
  URL.createObjectURL = () => `blob:test-${++urlSeq}`;
  URL.revokeObjectURL = (u) => revoked.push(u);
  t.after(() => {
    closeBookReader();
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  });

  const fetched = [];
  let countSeen = -1;
  let finishDelayedPage;
  let delayedSignal;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const reader = openBookReader({
    doc,
    bookKey: 'book:perdido',
    entryId: 'e1',
    bookTitle: 'Perdido Street Station',
    onCountChange: (n) => { countSeen = n; },
    api: {
      list: async () => ({
        items: [
          { token: 'a'.repeat(32), kind: 'archive', name: 'Bas-Lag Art', folder: 'Artwork & Maps', source: 'folder', page_count: 3 },
          { token: 'b'.repeat(32), kind: 'image', name: 'Cover', source: 'folder', page_count: 1 },
        ],
      }),
      fetchBlob: async (token, page, { signal }) => {
        fetched.push([token, page]);
        if (page === 2) {
          delayedSignal = signal;
          return new Promise((resolve) => { finishDelayedPage = resolve; });
        }
        return { size: 10 };
      },
      add: async () => ({ item: null }),
      remove: async () => ({ removed: true }),
    },
  });
  await settle();
  assert.equal(isBookReaderOpen(), true);
  assert.ok(app.contains(reader.backdrop), 'the reader inherits the live player height');
  assert.equal(countSeen, 2);
  assert.deepEqual(fetched, [['a'.repeat(32), 0]]);

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const nodes = () => findAll(reader.dialog);
  const select = nodes().find(n => n.tagName === 'SELECT');
  const last = nodes().find(n => n.getAttribute('aria-label') === 'Page 3');
  for (const node of [select, last]) {
    node.tabIndex = 0;
    node.getClientRects = () => [{}];
    node.closest = () => null;
  }
  reader.dialog.querySelectorAll = () => [select, last];
  const key = (value, shiftKey = false) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: value, shiftKey });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  };
  last.focus();
  assert.ok(key('Tab'));
  assert.ok(doc.activeElement === select);
  select.matches = selector => selector === ':open';
  assert.equal(key('Escape'), false);
  assert.ok(isBookReaderOpen());
  select.matches = () => false;
  assert.ok(key('Tab', true));
  assert.ok(doc.activeElement === last);
  app.inert = true;
  assert.equal(key('Tab'), false);
  app.inert = false;
  doc.querySelector = () => ({ id: 'eq-overlay' });
  assert.equal(key('Escape'), false);
  assert.ok(isBookReaderOpen());
  doc.querySelector = () => null;
  const titleEl = nodes().find((n) => n.className === 'book-reader-title');
  assert.equal(titleEl.textContent, 'Perdido Street Station - Media');
  assert.equal(reader.dialog.getAttribute('aria-label'), 'Perdido Street Station - Media');
  const pageInfo = nodes().find((n) => n.className === 'book-reader-page-info');
  assert.equal(pageInfo.textContent, '1 / 3');

  const nextBtn = nodes().find((n) => n.getAttribute('aria-label') === 'Next page');
  nextBtn.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(pageInfo.textContent, '2 / 3');
  assert.deepEqual(fetched, [['a'.repeat(32), 0], ['a'.repeat(32), 1]]);

  const zoomBtn = nodes().find((n) => n.textContent === 'Fit');
  const stageEl = nodes().find((n) => n.className === 'book-reader-stage');
  const imgEl = nodes().find((n) => n.className === 'book-reader-img');
  assert.equal(imgEl.style.width, '');
  assert.equal(stageEl.classList.contains('is-zoomed'), false);
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(zoomBtn.textContent, '100%');
  assert.equal(imgEl.style.width, '800px');
  assert.equal(imgEl.style.maxWidth, 'none');
  assert.equal(stageEl.classList.contains('is-zoomed'), true);
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(imgEl.style.width, '1200px');
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(imgEl.style.width, '1600px');
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(zoomBtn.textContent, 'Fit');
  assert.equal(imgEl.style.width, '');
  assert.equal(imgEl.style.height, '');
  assert.equal(imgEl.style.maxWidth, '');
  assert.equal(stageEl.classList.contains('is-zoomed'), false);
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(zoomBtn.textContent, '100%');

  nextBtn.dispatchEvent(new Event('click'));
  assert.equal(imgEl.hidden, true);
  nodes().find((n) => n.getAttribute('aria-label') === 'Page 1').dispatchEvent(new Event('click'));
  assert.equal(delayedSignal.aborted, true, 'a cached page cancels the outstanding request');
  assert.equal(imgEl.src, 'blob:test-1');
  imgEl.naturalWidth = 1600;
  imgEl.dispatchEvent(new Event('load'));
  assert.equal(imgEl.style.width, '1600px');
  finishDelayedPage({ size: 10 });
  await settle();
  assert.equal(imgEl.src, 'blob:test-1', 'discard the superseded page response');

  const itemSelect = nodes().find((n) => n.tagName === 'SELECT');
  itemSelect.value = '1';
  itemSelect.dispatchEvent(new Event('change'));
  assert.equal(zoomBtn.textContent, 'Fit');
  assert.equal(stageEl.classList.contains('is-zoomed'), false);
  await settle();
  imgEl.naturalWidth = 600;
  imgEl.dispatchEvent(new Event('load'));
  assert.equal(imgEl.style.width, '', 'late load uses the current Fit mode');
  assert.equal(imgEl.src, 'blob:test-3');

  itemSelect.focus();
  assert.ok(key('Escape'), 'a closed companion select lets Escape close the reader');
  assert.equal(isBookReaderOpen(), false);
  assert.equal(revoked.length, 3);
});

test('Discussion #8: Audiobook header uses compact Play icon, Media label, and hides Resume while playing', async (t) => {
  withLocalStorage(t);
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new ReaderNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('div');
  doc.body.append(host);

  const bookKey = '["perdido street station","china mieville"]';
  const entry = {
    id: 'b1',
    kind: 'audio',
    folder: 'books',
    title: 'Perdido Street Station',
    album: 'Perdido Street Station',
    artist: 'China Mieville',
    rel: 'Books/Perdido.m4b',
    ext: 'm4b',
    duration: 36000,
    probed: true,
    chapters: [{ start: 0, title: 'Part 1' }, { start: 1800, title: 'Part 2' }],
  };
  const book = {
    key: bookKey,
    title: 'Perdido Street Station',
    author: 'China Mieville',
    entries: [entry],
    duration: 36000,
  };

  let activeId = null;
  let playing = false;
  const playCalls = [];
  const screen = mountBookPage(host, book, {
    onBack: () => {},
    playBook: (target, index, opts) => playCalls.push({ target, index, opts }),
    currentId: () => activeId,
    isPlaying: () => playing,
    technical: () => false,
    loadImage: () => {},
    windowOptions: { doc, win: new EventTarget() },
    query: '',
    empty: () => '',
    offline: () => false,
    onOffline: () => {},
    playbackPosition: () => null,
    seekTo: () => false,
  });
  t.after(() => {
    closeBookReader();
    screen.destroy();
  });

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const hasClass = (n, name) => String(n.className || '').split(/\s+/).includes(name);
  const all = findAll(host);
  const header = all.find((n) => n.className === 'computer-detail-header');
  const marksRow = all.find((n) => n.className === 'computer-book-marks-row');
  const fromStart = all.find((n) => hasClass(n, 'computer-book-from-start'));
  const resumeBtn = all.find((n) => hasClass(n, 'computer-book-play'));
  const mediaBtn = all.find((n) => hasClass(n, 'computer-book-extras-btn'));

  assert.equal(fromStart.parentElement, header);
  assert.equal(fromStart.getAttribute('aria-label'), 'Play from start');
  assert.equal(fromStart.title, 'Play from start');
  assert.equal(fromStart.hidden, false);
  assert.equal(mediaBtn.textContent, 'Media');
  assert.equal(resumeBtn.parentElement, marksRow);
  assert.equal(resumeBtn.hidden, true);

  // Clicking compact Play icon always plays from start (0).
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(playCalls.length, 1);
  assert.deepEqual(playCalls[0], { target: book, index: 0, opts: { startAt: 0 } });

  // Saved progress shows Resume beside + Bookmark when stopped.
  rememberPartResume(`computer:book:${bookKey}`, 'computer:b1', 2400, partResumeGeneration());
  assert.equal(resumeBtn.hidden, false);
  assert.equal(resumeBtn.textContent, 'Resume 40:00');

  // Actively playing THIS book hides Resume immediately.
  activeId = 'computer:b1';
  playing = true;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, true);

  // Stopping playback brings Resume back immediately.
  activeId = null;
  playing = false;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, false);
  assert.equal(resumeBtn.textContent, 'Resume 40:00');

  // Now Playing tab also labels the companion button "Media" and updates to "Media (N)".
  const npHost = doc.createElement('div');
  doc.body.append(npHost);
  const npItem = {
    id: 'computer:b1',
    source: 'computer',
    type: 'audio',
    title: 'Perdido Street Station',
    _extra: { computer: { id: 'b1', entryId: 'b1', kind: 'Audiobook', bookKey } },
  };
  resetControlSession();
  const prevOrigin = globalThis.location;
  const prevFetch = globalThis.fetch;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: 'http://127.0.0.1:4199' },
  });
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('/api/v1/session')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { token: 'test-token', header: 'X-WorldMedia-Token' } }),
      };
    }
    if (href.includes('/computer/book-extras')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: {
            items: [
              { token: 'c'.repeat(32), kind: 'image', name: 'Map', source: 'folder', page_count: 1 },
              { token: 'd'.repeat(32), kind: 'archive', name: 'Art', source: 'folder', page_count: 2 },
            ],
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({ ok: false }) };
  };
  const np = mountNowPlaying(npHost, {
    doc,
    win: new EventTarget(),
    subscribe: () => () => {},
    getCurrentItem: () => npItem,
    getPlaybackPosition: () => null,
    seekToPosition: () => true,
    listBookBookmarks: () => [],
    addBookBookmark: () => null,
    removeBookBookmark: () => null,
    onBookBookmarksChange: () => () => {},
    readBookResumeByKey: () => null,
    getBrowserState: () => null,
    isBrowserLeadingBar: () => false,
    fetchBrowserState: async () => null,
    subscribeBrowserState: () => () => {},
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => false,
    isAdvancing: () => false,
    isSilent: () => false,
    getSettings: () => ({}),
    getMode: () => 'now-playing',
    saveSettings: () => {},
    isFavorite: () => false,
    getFavorites: () => [],
    addFavorite: () => {},
    removeFavorite: () => {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ namesOf: () => [] }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ destroy() {}, setAppearance() {}, resize() {}, start() {}, stop() {}, setMuted() {} }),
    createWaveform: () => ({ destroy() {}, setAppearance() {}, resize() {}, start() {}, stop() {}, setMuted() {} }),
    playClock: { played: () => null, subscribe: () => () => {} },
    loadImage: () => () => {},
    resolveArtwork: async () => null,
    customSourceFor: () => null,
    onStationImagesChange: () => () => {},
    getComputerLibrary: () => ({ items: [] }),
    subscribeComputerLibrary: () => () => {},
    playedStream: () => null,
    bestStream: () => ({ node: doc.createElement('div'), update() {}, destroy() {} }),
    fetchWikipedia: async () => null,
    attachBackdrop: () => ({ destroy() {}, setMode() {} }),
    isBrowserPlaying: () => false,
  });
  t.after(() => {
    np.destroy();
    resetControlSession();
    if (prevOrigin === undefined) delete globalThis.location;
    else Object.defineProperty(globalThis, 'location', { configurable: true, value: prevOrigin });
    globalThis.fetch = prevFetch;
  });

  const npExtras = findAll(npHost).find((n) => hasClass(n, 'np-book-extras-btn'));
  assert.equal(npExtras.textContent, 'Media');
  for (let i = 0; i < 6 && npExtras.textContent !== 'Media (2)'; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(npExtras.textContent, 'Media (2)');
});

test('Issue #6: Resume sits after + Bookmark and does not flash while a Play click starts the book', async (t) => {
  withLocalStorage(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new ReaderNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('div');
  doc.body.append(host);

  const bookKey = '["the long walk home","test author"]';
  const entry = {
    id: 'b1', kind: 'audio', folder: 'books', title: 'The Long Walk Home', album: 'The Long Walk Home',
    artist: 'Test Author', rel: 'Books/Walk.m4b', ext: 'm4b', duration: 36000, probed: true,
    chapters: [{ start: 0, title: 'Part 1' }, { start: 1800, title: 'Part 2' }],
  };
  const book = { key: bookKey, title: 'The Long Walk Home', author: 'Test Author', entries: [entry], duration: 36000 };
  rememberPartResume(`computer:book:${bookKey}`, 'computer:b1', 2400, partResumeGeneration());

  let activeId = null;
  let playing = false;
  const pending = [];
  const screen = mountBookPage(host, book, {
    onBack: () => {},
    // Like the real player: a promise that settles some time after the click.
    playBook: () => new Promise((resolve) => pending.push(resolve)),
    currentId: () => activeId,
    isPlaying: () => playing,
    technical: () => false,
    loadImage: () => {},
    windowOptions: { doc, win: new EventTarget() },
    query: '',
    empty: () => '',
    offline: () => false,
    onOffline: () => {},
    playbackPosition: () => null,
    seekTo: () => false,
  });
  t.after(() => screen.destroy());

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const hasClass = (n, name) => String(n.className || '').split(/\s+/).includes(name);
  const all = findAll(host);
  const marksRow = all.find((n) => n.className === 'computer-book-marks-row');
  const fromStart = all.find((n) => hasClass(n, 'computer-book-from-start'));
  const resumeBtn = all.find((n) => hasClass(n, 'computer-book-play'));
  const addMark = all.find((n) => hasClass(n, 'computer-book-add-bookmark'));
  const marks = all.find((n) => n.className === 'computer-book-bookmarks');

  // (a) Persistent controls come first, so Resume coming and going never moves them.
  const order = marksRow.children;
  assert.ok(order.indexOf(addMark) < order.indexOf(resumeBtn), '+ Bookmark must precede Resume');
  assert.ok(order.indexOf(marks) < order.indexOf(resumeBtn), 'bookmark chips must precede Resume');
  assert.equal(order[0], addMark);

  // Record every value Resume's hidden flag takes, to catch a one-frame flash.
  const proto = Object.getPrototypeOf(resumeBtn);
  const hiddenDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(proto), 'hidden')
    || Object.getOwnPropertyDescriptor(proto, 'hidden');
  const seen = [];
  Object.defineProperty(resumeBtn, 'hidden', {
    configurable: true,
    get() { return hiddenDesc.get.call(this); },
    set(value) { seen.push(Boolean(value)); hiddenDesc.set.call(this, value); },
  });
  const resumeChange = () => rememberPartResume(`computer:book:${bookKey}`, 'computer:b1', 2460, partResumeGeneration());

  // The book is playing: Resume is hidden.
  activeId = 'computer:b1';
  playing = true;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, true);

  // (b) Play from start while it plays: the player saves the spot, stops the old
  // stream and reloads, all with isPlaying() false, before "playing" fires.
  seen.length = 0;
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(pending.length, 1);
  resumeChange();
  playing = false;
  screen.markPlaying();
  screen.markPlaying();
  pending.shift()();
  await Promise.resolve();
  await Promise.resolve();
  screen.markPlaying();
  playing = true;
  screen.markPlaying();
  assert.deepEqual([...new Set(seen)], [true], 'Resume must not unhide while playback starts');
  assert.equal(resumeBtn.hidden, true);

  // Pausing after playback started shows Resume right away.
  playing = false;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, false);
  assert.match(resumeBtn.textContent, /^Resume /);

  // Clicking Resume hides it at once, moves focus to + Bookmark, and it stays
  // hidden through startup even when the book was not current before.
  activeId = 'computer:other';
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, false);
  resumeBtn.focus();
  seen.length = 0;
  resumeBtn.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, true);
  assert.equal(doc.activeElement, addMark);
  activeId = 'computer:b1';
  screen.markPlaying();
  resumeChange();
  playing = true;
  screen.markPlaying();
  assert.deepEqual([...new Set(seen)], [true]);
  pending.shift()();
  await Promise.resolve();
  await Promise.resolve();
  playing = false;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, false, 'a pause after startup still shows Resume');

  // A play request that ends without this book becoming current brings Resume back.
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, true);
  activeId = null;
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, true, 'still waiting on the play request');
  pending.shift()();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(resumeBtn.hidden, false, 'a failed start shows Resume again');

  // Playback that never begins stops hiding Resume after the grace period.
  fromStart.dispatchEvent(new Event('click'));
  activeId = 'computer:b1';
  pending.shift()();
  await Promise.resolve();
  await Promise.resolve();
  screen.markPlaying();
  assert.equal(resumeBtn.hidden, true);
  t.mock.timers.tick(8_000);
  assert.equal(resumeBtn.hidden, false, 'a stalled start shows Resume again');
});

test('Issue #6 hardening: startBook restores Resume on rejection or sync throw, replaces rapid clicks, and clears timer on destroy', async (t) => {
  withLocalStorage(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new ReaderNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('div');
  doc.body.append(host);

  const bookKey = '["hardening book","test author"]';
  const entry = {
    id: 'b2', kind: 'audio', folder: 'books', title: 'Hardening Book', album: 'Hardening Book',
    artist: 'Test Author', rel: 'Books/Hardening.m4b', ext: 'm4b', duration: 36000, probed: true,
    chapters: [{ start: 0, title: 'Ch 1' }, { start: 1800, title: 'Ch 2' }],
  };
  const book = { key: bookKey, title: 'Hardening Book', author: 'Test Author', entries: [entry], duration: 36000 };
  rememberPartResume(`computer:book:${bookKey}`, 'computer:b2', 1200, partResumeGeneration());

  let activeId = 'computer:b2';
  let playing = false;
  let nextPlay = () => Promise.resolve();
  const screen = mountBookPage(host, book, {
    onBack: () => {},
    playBook: (...args) => nextPlay(...args),
    currentId: () => activeId,
    isPlaying: () => playing,
    technical: () => false,
    loadImage: () => {},
    windowOptions: { doc, win: new EventTarget() },
    query: '',
    empty: () => '',
    offline: () => false,
    onOffline: () => {},
    playbackPosition: () => null,
    seekTo: () => false,
  });

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const hasClass = (n, name) => String(n.className || '').split(/\s+/).includes(name);
  const all = findAll(host);
  const fromStart = all.find((n) => hasClass(n, 'computer-book-from-start'));
  const resumeBtn = all.find((n) => hasClass(n, 'computer-book-play'));

  // 1) Rejected playBook while this book is already the current (paused) item
  //    must restore Resume immediately, not stay hidden for 8 seconds.
  assert.equal(resumeBtn.hidden, false);
  const rejected = Promise.withResolvers();
  nextPlay = () => rejected.promise;
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, true);
  rejected.reject(new Error('decoder failed'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(resumeBtn.hidden, false, 'rejected playBook restores Resume immediately');

  // 2) Immediate synchronous refusal (non-Promise return, e.g. missing file)
  //    clears guard and restores Resume right away.
  nextPlay = () => undefined;
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, false, 'synchronous refusal restores Resume immediately');

  // 3) Rapid second click cancels the first attempt; settling the first is ignored.
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const calls = [first.promise, second.promise];
  nextPlay = () => calls.shift();
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, true);
  t.mock.timers.tick(5_000);
  resumeBtn.dispatchEvent(new Event('click'));
  first.reject(new Error('superseded'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(resumeBtn.hidden, true, 'rejection of superseded first click does not cancel second');
  t.mock.timers.tick(4_000);
  assert.equal(resumeBtn.hidden, true, 'first click timer was cleared; 4s into second click still guarded');
  t.mock.timers.tick(4_000);
  assert.equal(resumeBtn.hidden, false, 'second click grace period expires at 8s');

  // 4) destroy() clears the pending 8s timer so nothing fires after unmount.
  const hanging = Promise.withResolvers();
  nextPlay = () => hanging.promise;
  fromStart.dispatchEvent(new Event('click'));
  assert.equal(resumeBtn.hidden, true);
  screen.destroy();
  t.mock.timers.tick(10_000);
  assert.equal(resumeBtn.hidden, true, 'destroyed page timer never runs after unmount');
  hanging.reject(new Error('late after unmount'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(resumeBtn.hidden, true, 'late promise settlement after unmount is ignored');
});
