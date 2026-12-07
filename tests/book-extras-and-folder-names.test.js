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
  assert.equal(countSeen, 2);
  assert.deepEqual(fetched, [['a'.repeat(32), 0]]);

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const nodes = () => findAll(reader.dialog);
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

  closeBookReader();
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
