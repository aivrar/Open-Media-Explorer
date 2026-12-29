import { readCssSync } from './helpers/read-css.js';
import { readSettingsSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { closestTagOrClass, createPlayerDom, FakeElement } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import {
  addFavorite, removeFavorite, persistFavoriteMetadata, initState, loadComputerStars, getState, saveSettings, STORAGE_KEYS, clearCache,
} from '../src/lib/state.js';
import { saveStationStreams } from '../src/lib/station-stream-edit.js';
import { stationStreamAddresses } from '../src/lib/station-stream-addresses.js';
import { PROFILE_STORAGE_KEYS } from '../src/lib/profile-storage.js';
import { makeComputerItem, playComputerEntries } from '../src/lib/computer-play.js';
import { streamCandidatesForItem } from '../src/lib/media-failover.js';
import { hasPartsSource } from '../src/lib/media-parts.js';
import { bindClearCache, purgeDisposableCache, runCachePurge } from '../src/lib/settings.js';
import { COMPUTER_LOCK_EVENT, markComputerMediaUnlocked, resetComputerMediaLockSessionForTests } from '../src/lib/computer-lock.js';
import { getItemForDownload, initPlayer, playItem, stop } from '../src/lib/player.js';
import { refreshMpvStatus, resetMpvClientForTests } from '../src/lib/mpv-client.js';
import { resetMpvPlaybackForTests } from '../src/lib/mpv-playback.js';
import {
  clearRecentPlays, getRecentPlays, MAX_RECENT_PLAYS, onRecentPlaysChange, RECENT_PLAYS_KEY,
  recordRecentPlay, removeRecentPlay, resetRecentPlaysForTests,
} from '../src/lib/recent-plays.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { mountComputerFolders } from '../src/modes/computer-folders.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';

const settle = () => new Promise(setImmediate);
const fire = (node, type = 'click') => node.dispatchEvent(new Event(type));
const css = readCssSync('src/styles/computer.css');
const lock = { v: 1, salt: '1'.repeat(32), hash: '2'.repeat(64) };
const folder = { id: 'drive', path: 'D:\\Media', available: true };
const file = { id: 'song', title: 'My Song', kind: 'audio', rel: 'My Song.mp3', folder: 'drive',
  ext: 'mp3', artist: 'Singer', duration: 120, has_cover: true };
const station = id => ({ id: String(id), title: 'Station ' + id, type: 'radio', source: 'manual',
  stream_url: 'https://example.org/live/' + id, stream_kind: 'audio', delivery: 'live' });

function storage(t) {
  const data = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  resetRecentPlaysForTests();
  t.after(() => {
    resetRecentPlaysForTests();
    resetComputerMediaLockSessionForTests();
    globalThis.localStorage = previous;
  });
  return data;
}

// Both views need real node moves and focus events when virtual rows are reused.
class Element extends FakeElement {
  get className() { return [...this.classList.values].join(' '); }
  set className(value) { this.classList.values = new Set(value.split(/\s+/)); }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this.text = value; this.children?.splice(0); }
  closest = closestTagOrClass;
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 1024;
  clientHeight = 520;
  style = {
    setProperty(key, value) { this[key] = value; },
    removeProperty(key) { delete this[key]; },
  };
  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }
  get isConnected() { return this.ownerDocument.body?.contains(this); }
  get parentNode() { return this.parentElement; }
  appendChild(child) { return this.insertBefore(child, null); }
  append(...children) { for (const child of children) this.appendChild(child); }
  insertBefore(child, ref) {
    child.remove();
    child.parentElement = this;
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  remove() {
    if (!this.parentElement) return;
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    fire(this, 'focus');
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.closest(selector) === child ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function environment() {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = () => null;
  const win = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  doc.defaultView = win;
  const host = doc.createElement('main');
  doc.body.append(host);
  return { doc, win, host };
}

test('List displays Compact without changing Inline, and each layout survives view and library updates', async t => {
  const data = storage(t);
  const { doc, host, win } = environment();
  const previous = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  Object.assign(globalThis, { document: doc, window: win, fetch: fakeComputerStars().fetch });
  resetControlSession();
  resetComputerSessionViewForTests();
  let destroy;
  t.after(() => {
    destroy?.();
    resetComputerSessionViewForTests();
    resetControlSession();
    Object.assign(globalThis, previous);
  });
  await initState();
  await loadComputerStars();
  saveSettings({ computerFileView: 'list', computerVideoView: 'folders', computerFolderLayout: 'inline' });
  const items = ['Drama/Series/Pilot', ...Array.from({ length: 85 }, (_, i) => 'Drama/Film' + i)]
    .map((title, i) => ({ id: 'v' + i, title, rel: title + '.mp4', ext: 'mp4', folder: 'drive', kind: 'video' }));
  let snapshot = { revision: 1, loaded: true, folders: [folder], items, status: { scanning: false, phase: 'idle' } };
  let publish;
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary(fn) { publish = fn; return () => {}; },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  destroy = renderComputer(host, { library, doc, win, loadImage: async () => {}, play() {} });
  await settle();
  fire(host.querySelectorAll('button').find(btn => btn.textContent.startsWith('Videos')));
  await settle();
  fire(host.querySelector('.computer-album-card'));
  await settle();
  const group = () => host.querySelector('.computer-folder-layout-switch');
  const buttons = () => group().querySelectorAll('.computer-folder-layout-btn');
  const button = mode => buttons().find(btn => btn.dataset.folderLayout === mode);
  const view = mode => fire(host.querySelectorAll('.computer-file-view-btn').find(btn => btn.dataset.fileView === mode));
  const saved = () => JSON.parse(data.get(STORAGE_KEYS.settings)).computerFolderLayout;
  const pressed = mode => assert.deepEqual(buttons().map(btn => btn.getAttribute('aria-pressed')),
    ['inline', 'compact', 'cards'].map(value => String(value === mode)));
  assert.equal(group().getAttribute('role'), 'group');
  assert.equal(group().getAttribute('aria-label'), 'Subfolder layout');
  assert.equal(group().hidden, false);
  assert.deepEqual(buttons().map(btn => btn.dataset.folderLayout), ['inline', 'compact', 'cards']);
  assert.deepEqual(buttons().map(btn => btn.title), ['Folders: Inline', 'Folders: Compact bar', 'Folders: Top cards']);
  assert.deepEqual(buttons().map(btn => btn.getAttribute('aria-label')),
    ['Folders inline in grid', 'Folders in compact bar', 'Folders as top cards']);
  assert.equal(new Set(buttons().map(btn => btn.querySelector('path').getAttribute('d'))).size, 3);
  for (const btn of buttons()) {
    assert.equal(btn.type, 'button');
    assert.equal(btn.textContent, '');
    assert.equal(btn.dataset.heroAction, 'layout-' + btn.dataset.folderLayout);
    assert.equal(btn.querySelector('svg').getAttribute('viewBox'), '0 0 15 15');
  }
  assert.deepEqual(buttons().map(btn => btn.hidden), [true, false, false]);
  pressed('compact');
  assert.equal(saved(), 'inline');
  fire(button('compact'), 'pointerdown');
  fire(button('compact'));
  pressed('compact');
  assert.equal(saved(), 'inline');
  assert.equal(getState().settings.computerFolderLayout, 'inline');
  for (const mode of ['grid', 'large', 'grid']) {
    view(mode);
    pressed('inline');
    assert.equal(button('inline').hidden, false);
    assert.ok(host.querySelector('.is-folder-card'));
    assert.ok(host.querySelector('.computer-file-sort-bar').nextElementSibling === group());
  }
  const grid = host.querySelector('.computer-file-grid');
  grid.scrollTop = 5 * 226 + 7;
  fire(grid, 'scroll');
  await new Promise(resolve => win.requestAnimationFrame(resolve));
  for (const mode of ['compact', 'cards', 'inline']) {
    const btn = button(mode);
    fire(btn, 'pointerdown');
    btn.focus();
    fire(btn);
    pressed(mode);
    assert.equal(saved(), mode);
    assert.equal(getState().settings.computerFolderLayout, mode);
    assert.equal(host.querySelector('.computer-file-grid').scrollTop % 226, 7);
    assert.equal(host.querySelector('.computer-folder-strip').hidden, mode !== 'compact');
    assert.equal(host.querySelector('.computer-album-scroll').hidden, mode !== 'cards');
    assert.ok(doc.activeElement === button(mode));
    for (const patch of [
      { folders: [{ ...folder, available: !snapshot.folders[0].available }] },
      { revision: snapshot.revision + 1, items: items.map(entry => ({ ...entry, title: entry.title + mode })) },
    ]) {
      snapshot = { ...snapshot, ...patch };
      publish(snapshot);
      await settle();
      assert.ok(doc.activeElement === button(mode), 'restored ' + mode);
    }
  }
  const refreshedGrid = host.querySelector('.computer-file-grid');
  refreshedGrid.scrollTop = 0;
  fire(refreshedGrid, 'scroll');
  await new Promise(resolve => win.requestAnimationFrame(resolve));
  const inline = host.querySelector('.is-folder-card');
  inline.focus();
  fire(button('compact'), 'pointerdown');
  button('compact').focus();
  fire(button('compact'));
  assert.ok(doc.activeElement === host.querySelector('.computer-folder-chip'));
  view('list');
  for (const mode of ['cards', 'compact']) {
    fire(button(mode));
    pressed(mode);
    assert.equal(saved(), mode);
  }
});

test('Folders pop-out swaps the red badge for neutral progress and restores it after cancel or failure', async t => {
  const { host } = environment();
  let picker;
  const panel = mountComputerFolders(host, {
    initialFolders: [folder, { id: 'off', path: 'E:\\Media', available: false }],
    pickComputerFolder: () => picker.promise,
  });
  t.after(() => panel.destroy());
  panel.setOpen(true);
  const [connected, status] = host.querySelectorAll('.computer-folder-status');
  assert.equal(connected.getAttribute('aria-hidden'), 'true');
  assert.ok(!connected.classList.contains('computer-offline-badge'));
  assert.match(css, /\.computer-folder-status\[aria-hidden="true"\] \{ visibility: hidden;/);
  function check(locating) {
    assert.equal(status.textContent, locating ? 'Locating...' : 'Not connected');
    for (const name of ['computer-offline-badge', 'is-compact']) assert.equal(status.classList.contains(name), !locating);
  }
  check(false);
  for (const failed of [false, true]) {
    picker = Promise.withResolvers();
    fire(host.querySelector('.computer-folder-locate'));
    check(true);
    picker.resolve({ available: true, failed, path: '' });
    await settle();
    check(false);
  }
});

test('Computer top bar has the same 8px clearance on both sides including docked video', () => {
  const root = css.match(/\.computer-root\s*\{([^}]+)}/)[1];
  assert.match(root, /gap: 8px;/);
  assert.match(root, /padding: 8px 16px 10px;/);
  const dock = css.match(/#app\.has-video \.computer-root\s*\{([^}]+)}/)[1];
  assert.match(dock, /--computer-dock-clearance: calc\(var\(--video-height, 0px\) \+ var\(--video-gap\)\)/);
  assert.doesNotMatch(dock, /(?:padding(?:-top|-block)?|gap):/);
  for (const match of css.matchAll(/\.(?:computer-content|computer-results|computer-notes|computer-album-grid|computer-file-grid|computer-detail-header)\s*\{([^}]+)}/g)) {
    assert.doesNotMatch(match[1], /(?:padding|margin)(?:-top|-block-start)?:\s*[1-9]/);
  }
});

test('inline folder cards have a distinct frame, divider, title and high contrast folder tab', () => {
  const frame = css.match(/\.computer-file-grid \.computer-album-card\.is-folder-card \{([^}]+)}/)[1];
  assert.match(frame, /border: 2px solid color-mix\(in srgb, var\(--accent\) 72%/);
  assert.match(frame, /background: color-mix\(in srgb, var\(--accent\) 13%/);
  assert.match(frame, /inset 0 4px 0 0 var\(--accent\)/);
  assert.match(frame, /overflow: hidden/);
  assert.match(css, /\.is-folder-card\.has-error \{[^}]*var\(--danger\)/);
  assert.match(css, /\.is-folder-card \.computer-cover \{[^}]*border-bottom: 2px solid/);
  assert.match(css, /\.is-folder-card \.computer-card-title \{ font-weight: 700/);
  const tab = css.match(/\.computer-folder-emblem \{([^}]+)}/)[1];
  assert.match(tab, /top: 0;\s*inset-inline-start: 0;/);
  assert.match(tab, /background: var\(--accent\);/);
  assert.match(tab, /color: var\(--accent-contrast\);/);
  assert.match(tab, /border-radius: 0 0 10px 0;/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.computer-file-grid \.computer-album-card\.is-folder-card[^{]*\{[^}]*border: 2px solid Highlight;[^}]*}\s*\.computer-folder-emblem \{\s*background: Highlight;\s*color: HighlightText;\s*forced-color-adjust: none;/);
});

test('recent plays are bounded, deduplicated, most recent first, persisted outside profiles and clearable', t => {
  const data = storage(t);
  assert.equal(RECENT_PLAYS_KEY, 'worldmedia.recentplays.v1');
  assert.equal(MAX_RECENT_PLAYS, 12);
  assert.ok(!PROFILE_STORAGE_KEYS.includes(RECENT_PLAYS_KEY));
  const listener = t.mock.fn();
  const unsubscribe = onRecentPlaysChange(listener);
  for (let i = 1; i <= 14; i++) recordRecentPlay(station(i));
  recordRecentPlay({ ...station(5), id: ' 5 ', title: 'Updated' });
  const ids = () => getRecentPlays().map(item => item.id);
  assert.deepEqual(ids(), [5, 14, 13, 12, 11, 10, 9, 8, 7, 6, 4, 3].map(String));
  assert.equal(listener.mock.callCount(), 15);
  unsubscribe();
  removeRecentPlay(' 14 ');
  assert.equal(listener.mock.callCount(), 15);
  resetRecentPlaysForTests();
  assert.equal(ids().length, 11);
  assert.deepEqual(getRecentPlays({ limit: 2 }).map(item => item.title), ['Updated', 'Station 13']);
  assert.equal(getRecentPlays({ limit: 0 }).length, 0);
  assert.equal(clearRecentPlays(), true);
  assert.ok(!data.has(RECENT_PLAYS_KEY));
  assert.deepEqual(ids(), []);
});

test('recent metadata is sanitized on write and read, and temporary media never enters history', t => {
  const data = storage(t);
  for (const patch of [
    { source: 'browser' }, { stream_kind: 'web' }, { id: 'dropped:1' }, { ephemeral: true },
    { _extra: { ephemeral: true } }, { id: '  ' },
    { stream_url: 'javascript:bad' }, { stream_url: 'file:///private' }, { stream_url: 'data:text/html,foo' },
    { stream_url: 'https://name:password@example.org/' }, { stream_url: 'blob:https://example.org/a' },
    { stream_url: '/api/v1/media/transient' },
  ]) recordRecentPlay({ ...station(1), ...patch });
  recordRecentPlay(makeComputerItem({ ...file, ephemeral: true }));
  recordRecentPlay(makeComputerItem({ ...file, id: 'dropped:42' }));
  assert.deepEqual(getRecentPlays(), []);
  recordRecentPlay({ ...station(2), capture_headers: { referer: 'secret' }, _extra: { secret: true },
    thumbnail: 'javascript:bad', webpage_url: 'file:///private', stream_urls: ['data:text/plain,foo', 'https://example.org/alt'] });
  recordRecentPlay(makeComputerItem({ ...file, secret: 'ignore', chapters: [{ title: 'ignore', start: 0 }] }));
  const raw = data.get(RECENT_PLAYS_KEY);
  assert.doesNotMatch(raw, /secret|ignore|javascript:|file:|data:|capture_headers|chapters/);
  const [local, online] = getRecentPlays();
  assert.equal(local.stream_url, 'computer:song');
  assert.equal(local._extra.computer.has_cover, true);
  assert.equal(local._extra.computer.rel, file.rel);
  assert.deepEqual(online.stream_urls, ['https://example.org/alt']);
  local._extra.computer.artist = 'changed';
  assert.equal(getRecentPlays()[0]._extra.computer.artist, file.artist);
  data.set(RECENT_PLAYS_KEY, JSON.stringify([{ ...station(4), stream_url: 'javascript:bad' }, station(3)]));
  resetRecentPlaysForTests();
  assert.deepEqual(getRecentPlays().map(item => item.id), ['3']);
  data.set(RECENT_PLAYS_KEY, '{bad');
  resetRecentPlaysForTests();
  assert.deepEqual(getRecentPlays(), []);
});

test('native candidates, ordered backups and provider identities survive without unsafe nested data', t => {
  const data = storage(t);
  const headers = { referer: 'https://example.org/player', userAgent: 'TV player' };
  const streams = [
    { url: 'https://example.org/main.m3u8', kind: 'hls', headers, quality: '720p' },
    { url: 'https://example.org/alt.m3u8', kind: 'hls', headers: {}, quality: '480p' },
  ];
  const tv = { ...station('channel'), source: 'iptv-org', type: 'tv', stream_kind: 'hls',
    stream_url: streams[0].url, capture_headers: { ...headers, cookie: 'private' },
    _extra: { streamCandidates: [...streams, { url: 'javascript:bad' }],
      streams: [{ url: 'file:///private' }], rss: 'javascript:bad', feedUrl: 'https://me:password@example.org/',
      parts: [{ url: 'data:bad' }], raw: 'x'.repeat(1000000) } };
  recordRecentPlay(tv);
  assert.doesNotMatch(data.get(RECENT_PLAYS_KEY), /private|password|javascript:|data:|x{100}/);
  const backupStreamUrls = ['https://example.org/b', 'https://example.org/c'];
  recordRecentPlay({ ...station('playlist'), source: 'playlist', _extra: { backupStreamUrls } });
  const feedUrl = 'https://example.org/feed.xml';
  recordRecentPlay({ ...station('podcast'), type: 'audio', source: 'gpodder', delivery: 'on-demand',
    _extra: { feedUrl, feedAliases: [feedUrl], restartResolve: true, needsResolve: false } });
  recordRecentPlay({ ...station('radio'), source: 'radio-browser', _extra: { stationuuid: 'abc123' } });
  resetRecentPlaysForTests();
  const [radio, podcast, playlist, channel] = getRecentPlays();
  assert.equal(radio._extra.stationuuid, 'abc123');
  assert.equal(podcast.stream_url, '');
  assert.equal(podcast._extra.needsResolve, true);
  assert.equal(podcast._extra.feedUrl, feedUrl);
  assert.deepEqual(podcast._extra.feedAliases, [feedUrl]);
  assert.deepEqual(streamCandidatesForItem(playlist).map(c => c.url), [playlist.stream_url, ...backupStreamUrls]);
  assert.deepEqual(channel.capture_headers, headers);
  assert.deepEqual(channel._extra.streamCandidates, streams);
  assert.deepEqual(streamCandidatesForItem(channel), streamCandidatesForItem(tv));
  data.set(RECENT_PLAYS_KEY, JSON.stringify([{ ...tv, capture_headers: { userAgent: 'bad\r\nline' },
    _extra: { streamCandidates: [{ url: streams[1].url, headers: { referer: 'file:///private', cookie: 'private' } }] } }]));
  resetRecentPlaysForTests();
  assert.deepEqual(streamCandidatesForItem(getRecentPlays()[0]).map(c => c.headers), [{}, {}]);
});

test('headerless and partially specified alternate streams keep only their own headers after reload', t => {
  storage(t);
  const primary = { url: 'https://example.org/main.mp4', http_referrer: 'https://example.org/player', user_agent: 'Primary' };
  const alternate = { url: 'https://other.example/live.mp4' };
  const partial = { url: 'https://third.example/live.mp4', user_agent: 'Third' };
  recordRecentPlay({ ...station('headers'), type: 'tv', stream_kind: 'video', stream_url: primary.url,
    http_referrer: primary.http_referrer, user_agent: primary.user_agent,
    _extra: { streams: [primary, alternate, partial] } });
  resetRecentPlaysForTests();
  const [item] = getRecentPlays();
  assert.deepEqual(item._extra.streams[1], { ...alternate, headers: {} });
  assert.deepEqual(streamCandidatesForItem(item).map(c => [c.url, c.headers]), [
    [primary.url, { referer: primary.http_referrer, userAgent: primary.user_agent }],
    [alternate.url, {}], [partial.url, { userAgent: partial.user_agent }],
  ]);
});

test('explicit and locked entries are filtered before the card limit and restored without rewriting history', t => {
  const data = storage(t);
  recordRecentPlay(station(1));
  recordRecentPlay({ ...station(2), content_rating: 'explicit' });
  recordRecentPlay({ ...station(3), isExplicit: true });
  recordRecentPlay(makeComputerItem(file));
  const raw = data.get(RECENT_PLAYS_KEY);
  const settings = { computerMediaLock: lock, showExplicitContent: 'true' };
  assert.deepEqual(getRecentPlays({ settings, limit: 1 }).map(item => item.id), ['1']);
  settings.showExplicitContent = true;
  assert.deepEqual(getRecentPlays({ settings }).map(item => item.id), ['3', '2', '1']);
  markComputerMediaUnlocked(lock);
  assert.equal(getRecentPlays({ settings })[0].id, 'computer:song');
  assert.equal(data.get(RECENT_PLAYS_KEY), raw);
});

function nowPlaying(t, { startPlayback = false, seed } = {}) {
  storage(t);
  if (seed) {
    seed();
    resetRecentPlaysForTests();
  }
  const { host, doc, win } = environment();
  const settings = {};
  const listeners = new Map();
  const library = new Set();
  const timers = new Set();
  let snapshot = { loaded: false, items: [], folders: [] };
  let current = null;
  const play = t.mock.fn(item => {
    if (startPlayback) {
      current = item;
      emit('current-item');
    }
  });
  const local = t.mock.fn(), missing = t.mock.fn(), offline = t.mock.fn();
  const load = t.mock.fn((image, source) => image.setAttribute('src', source));
  const view = mountNowPlaying(host, {
    doc, win, getSettings: () => settings, getCurrentItem: () => current, isPlaying: () => !!current,
    bestStream: () => null,
    getNowPlaying: () => null, getMode: () => 'now-playing', attachBackdrop: null, bindSongStar: () => null,
    setTimer(fn) { timers.add(fn); return fn; }, clearTimer: fn => timers.delete(fn),
    playItem: play, playComputerEntries: local, reportMissingComputerFile: missing,
    reportOfflineComputerFolder: offline, loadImage: load,
    resolveArtwork: async item => { item.thumbnail = '/api/v1/assets/registered_logo_001'; },
    subscribe(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(fn) { library.add(fn); return () => library.delete(fn); },
  });
  t.after(() => view.destroy());
  const update = next => { snapshot = next; library.forEach(fn => fn(next)); };
  const emit = name => listeners.get(name).forEach(fn => fn(settings));
  const cards = () => host.querySelectorAll('.np-recent-card');
  return { host, doc, settings, timers, library, listeners, view, cards, update, emit, play, local, missing, offline, load };
}

test('empty Now Playing stays idle, shows eight accessible cards, replays, and restores focus on Clear', async t => {
  const h = nowPlaying(t);
  const { empty, libraryBtn, tunerBtn } = h.view.parts;
  const section = empty.querySelector('.np-recent');
  assert.equal(empty.children[0].tagName, 'H2');
  assert.ok(empty.contains(libraryBtn) && empty.contains(tunerBtn));
  assert.ok(section.hidden);
  assert.equal(h.timers.size, 0);
  assert.equal(h.load.mock.callCount(), 0);
  assert.equal(h.view.timerPending, false);
  assert.equal(h.library.size, 0);
  for (let id = 1; id <= 10; id++) recordRecentPlay({ ...station(id), thumbnail: 'https://example.org/logo.png' });
  assert.equal(section.hidden, false);
  assert.equal(h.cards().length, 8);
  assert.equal(section.querySelector('h3').textContent, 'Recently played');
  const card = h.cards()[0];
  assert.equal(card.tagName, 'BUTTON');
  assert.equal(card.getAttribute('type'), 'button');
  assert.equal(card.querySelector('.np-recent-title').textContent, 'Station 10');
  assert.equal(card.querySelector('.np-recent-sub').textContent, 'Custom URL');
  assert.equal(card.querySelector('.np-recent-meta').textContent, 'Radio station');
  const image = card.querySelector('img');
  assert.equal(image.getAttribute('loading'), 'lazy');
  await settle();
  assert.equal(image.getAttribute('src'), '/api/v1/assets/registered_logo_001');
  assert.equal(h.load.mock.callCount(), 8);
  fire(image, 'error');
  assert.ok(image.hidden);
  assert.ok(card.querySelector('.np-recent-art').textContent);
  fire(card);
  assert.equal(h.play.mock.calls[0].arguments[0].id, '10');
  recordRecentPlay({ ...station(11), content_rating: 'explicit' });
  assert.equal(h.cards()[0].dataset.recentId, '10');
  h.settings.showExplicitContent = true;
  h.emit('settings-change');
  assert.equal(h.cards()[0].dataset.recentId, '11');
  const clear = section.querySelector('.np-recent-clear');
  assert.equal(clear.getAttribute('aria-label'), 'Clear recently played');
  clear.focus();
  fire(clear);
  assert.ok(h.doc.activeElement === libraryBtn);
  assert.ok(section.hidden);
  assert.deepEqual(getRecentPlays({ settings: h.settings }), []);
  assert.equal(getEventListeners(card, 'click').length, 0);
});

test('recent Computer cards track live files, offline and missing states, lock changes and teardown', async t => {
  const h = nowPlaying(t);
  const section = h.host.querySelector('.np-recent');
  const first = () => h.cards()[0];
  recordRecentPlay(makeComputerItem(file));
  assert.equal(h.library.size, 1);
  await settle();
  assert.equal(first().querySelector('img').getAttribute('src'), '/api/v1/computer/art/song');
  fire(first());
  assert.equal(h.play.mock.calls[0].arguments[0].id, 'computer:song');
  const live = { ...file, title: 'Renamed' };
  const snapshot = { loaded: true, items: [live], folders: [folder] };
  h.update(snapshot);
  fire(first());
  assert.deepEqual(h.local.mock.calls[0].arguments, [[live], 0]);
  first().focus();
  h.update({ ...snapshot, folders: [{ ...folder, available: false }] });
  assert.ok(h.doc.activeElement === first());
  const badge = first().querySelector('.computer-offline-badge');
  assert.equal(badge.textContent, 'Not connected');
  assert.ok(badge.classList.contains('is-compact'));
  fire(first());
  assert.equal(h.offline.mock.callCount(), 1);
  assert.match(section.querySelector('.np-recent-status').textContent, /not connected/);
  h.update({ ...snapshot, items: [] });
  fire(first());
  h.update({ ...snapshot, missingFiles: new Set([file.id]) });
  fire(first());
  assert.equal(h.missing.mock.callCount(), 2);
  assert.equal(h.local.mock.callCount(), 1);
  assert.equal(h.play.mock.callCount(), 1);
  h.settings.computerMediaLock = lock;
  h.emit('settings-change');
  assert.ok(section.hidden && !section.querySelector('img') && !first());
  assert.equal(h.library.size, 0);
  markComputerMediaUnlocked(lock);
  h.emit(COMPUTER_LOCK_EVENT);
  const card = first();
  assert.equal(card.dataset.recentId, 'computer:song');
  assert.equal(h.library.size, 1);
  h.view.destroy();
  assert.ok([...h.listeners.values()].every(set => set.size === 0));
  assert.equal(h.library.size, 0);
  assert.equal(getEventListeners(card, 'click').length, 0);
  assert.equal(getEventListeners(card.querySelector('img'), 'error').length, 0);
  assert.equal(getEventListeners(section.querySelector('.np-recent-clear'), 'click').length, 0);
  clearRecentPlays();
  assert.ok(section.contains(card));
});

test('CUE cards keep separate slices, replay with live metadata and retain their focus identity', async t => {
  const first = { cueStart: 0, cueEnd: 45.25, cueTitle: 'Intro', cueTrack: 1 };
  const second = { cueStart: 45.25, cueEnd: 112, cueTitle: 'Finale', cueTrack: '02',
    cuePerformer: 'Soloist', cueArtist: 'Artist', cueAlbum: 'Live' };
  const track = cue => makeComputerItem({ ...file, ...cue });
  const h = nowPlaying(t, { seed() {
    recordRecentPlay(makeComputerItem(file));
    recordRecentPlay(track(second));
    recordRecentPlay(track(first));
    recordRecentPlay(track(second));
  } });
  assert.deepEqual(getRecentPlays().map(item => item._extra.computer.cueStart), [45.25, 0, undefined]);
  assert.deepEqual(h.cards().map(card => card.querySelector('.np-recent-title').textContent),
    ['Finale', 'Intro', file.title]);
  h.cards()[1].focus();
  const live = { ...file, title: 'Updated', duration: 125, has_cover: false };
  h.update({ loaded: true, items: [live], folders: [folder] });
  assert.ok(h.doc.activeElement === h.cards()[1]);
  for (const [index, cue] of [second, first].entries()) {
    fire(h.cards()[index]);
    const args = h.local.mock.calls[index].arguments;
    assert.deepEqual(args, [[{ ...live, ...cue }], 0]);
    const play = t.mock.fn();
    await playComputerEntries(...args, { play });
    const [item, options] = play.mock.calls[0].arguments;
    assert.equal(item.title, cue.cueTitle);
    assert.equal(options.startAt, cue.cueStart);
    assert.equal(options.computerQueue.entries[0].cueEnd, cue.cueEnd);
  }
  assert.equal(live.cueStart, undefined);
  removeRecentPlay(h.cards()[1].dataset.recentId);
  assert.deepEqual(getRecentPlays().map(item => item.title), ['Finale', file.title]);
});

test('LibriVox and Archive retain multipart sources, safe chapter metadata and deferred resolution after reload', t => {
  const rss = 'https://example.org/book.rss';
  const parts = [1, 2].map(i => ({ key: String(i), title: 'Chapter ' + i, duration: 30,
    url: 'https://example.org/' + i + '.mp3', downloadName: i + '.mp3' }));
  const h = nowPlaying(t, { seed() {
    recordRecentPlay({ ...station('archive'), source: 'internet-archive', type: 'audio',
      _extra: { identifier: 'album_01', needsResolve: false } });
    recordRecentPlay({ ...station('book'), source: 'librivox', type: 'audio', delivery: 'on-demand',
      stream_url: '', _extra: { rss, url_rss: rss, needsResolve: true, parts } });
  } });
  const [book, album] = getRecentPlays();
  assert.ok(hasPartsSource(book) && hasPartsSource(album));
  assert.equal(album._extra.identifier, 'album_01');
  assert.equal(book._extra.rssUrl, rss);
  assert.equal(book._extra.rss, rss);
  assert.equal(book._extra.url_rss, rss);
  assert.equal(book._extra.needsResolve, true);
  assert.deepEqual(book._extra.parts, parts);
  book._extra.parts[0].title = 'changed';
  fire(h.cards()[0]);
  const replayed = h.play.mock.calls[0].arguments[0];
  assert.ok(hasPartsSource(replayed));
  assert.deepEqual(replayed._extra.parts, parts);
});

test('local recent artwork responds to live cover availability, full purges and scoped invalidation', async t => {
  const h = nowPlaying(t);
  recordRecentPlay(makeComputerItem({ ...file, has_cover: false }));
  const image = () => h.cards()[0].querySelector('img');
  assert.equal(image(), null);
  const snapshot = { loaded: true, items: [file], folders: [folder], artGeneration: 1 };
  h.update(snapshot);
  await settle();
  assert.equal(h.load.mock.callCount(), 1);
  fire(image(), 'error');
  assert.ok(image().hidden);
  h.update({ ...snapshot });
  assert.ok(image().hidden);
  snapshot.artGeneration++;
  for (const [index, change] of [null, { ids: new Set([file.id]) }, { ids: new Set([file.id]) }].entries()) {
    const old = image();
    const previous = h.load.mock.calls[index].arguments[2].signal;
    h.update({ ...snapshot, artChange: change });
    await settle();
    assert.ok(previous.aborted && image() !== old && !image().hidden);
    assert.equal(h.load.mock.callCount(), index + 2);
    assert.equal(image().getAttribute('src'), '/api/v1/computer/art/song');
  }
  h.update({ ...snapshot, items: [{ ...file, has_cover: false }] });
  assert.equal(image(), null);
});

function activateRecentCard(t, disabled) {
  const h = nowPlaying(t, { startPlayback: true });
  const play = h.doc.createElement('button');
  play.id = 'player-play';
  play.disabled = disabled;
  h.doc.body.append(play);
  h.doc.getElementById = id => id === play.id ? play : null;
  const focus = t.mock.method(play, 'focus');
  recordRecentPlay(station(1));
  const [card] = h.cards();
  card.focus();
  fire(card);
  assert.ok(h.view.parts.empty.hidden && !h.view.parts.layout.hidden);
  return { h, play, focus };
}

test('activating a focused recent card focuses Play/Pause with scrolling enabled', t => {
  const { h, play, focus } = activateRecentCard(t, false);
  assert.equal(h.doc.activeElement, play);
  assert.deepEqual(focus.mock.calls.map(call => call.arguments), [[]]);
});

test('recent playback waits for setMeta to enable Play after current-item', async t => {
  const { h, play } = activateRecentCard(t, true);
  play.disabled = false;
  await Promise.resolve();
  assert.ok(h.doc.activeElement === play);
});

test('recent playback falls back to Favorite if Play stays disabled', async t => {
  const { h } = activateRecentCard(t, true);
  await Promise.resolve();
  assert.ok(h.doc.activeElement === h.view.parts.fav);
});

for (const change of ['focus moved', 'stopped', 'unmounted']) {
  test('deferred recent playback focus is cancelled when ' + change, async t => {
    const { h, play, focus } = activateRecentCard(t, true);
    play.disabled = false;
    if (change === 'focus moved') h.view.parts.fav.focus();
    if (change === 'stopped') h.play(null);
    if (change === 'unmounted') h.view.destroy();
    await Promise.resolve();
    assert.equal(focus.mock.callCount(), 0);
  });
}

test('without a player bar, a focused recent card transfers focus to the visible Now Playing favorite button', t => {
  const h = nowPlaying(t, { startPlayback: true });
  const { empty, layout, fav } = h.view.parts;
  const focus = t.mock.method(fav, 'focus');
  recordRecentPlay(station(1));
  const card = h.cards()[0];
  card.focus();
  assert.ok(empty.contains(h.doc.activeElement));
  fire(card);
  assert.ok(empty.hidden && !layout.hidden);
  assert.ok(h.doc.activeElement === fav && layout.contains(fav));
  assert.equal(fav.tagName, 'BUTTON');
  assert.ok(!fav.disabled && fav.isConnected);
  for (let node = fav; node; node = node.parentElement) assert.ok(!node.hidden);
  assert.deepEqual(focus.mock.calls[0].arguments, []);
  h.doc.body.focus();
  h.emit('current-item');
  assert.ok(h.doc.activeElement === h.doc.body);
});

function failHistoryRemoval(t) {
  const remove = localStorage.removeItem;
  return t.mock.method(localStorage, 'removeItem', key => {
    if (key === RECENT_PLAYS_KEY) throw new Error('Storage unavailable');
    return remove(key);
  });
}

test('failed history removal preserves cards, announces the error and keeps Clear focused for a retry', t => {
  const h = nowPlaying(t);
  recordRecentPlay(station(1));
  const saved = localStorage.getItem(RECENT_PLAYS_KEY);
  const before = getRecentPlays();
  const listener = t.mock.fn();
  onRecentPlaysChange(listener);
  const remove = failHistoryRemoval(t);
  assert.equal(clearRecentPlays(), false);
  assert.deepEqual(getRecentPlays(), before);
  assert.equal(localStorage.getItem(RECENT_PLAYS_KEY), saved);
  const clear = h.host.querySelector('.np-recent-clear');
  const status = h.host.querySelector('.np-recent-status');
  clear.focus();
  fire(clear);
  assert.equal(status.getAttribute('role'), 'status');
  assert.match(status.textContent, /Could not clear recently played history/);
  assert.equal(h.doc.activeElement, clear);
  assert.ok(!h.host.querySelector('.np-recent').hidden);
  assert.equal(h.cards().length, 1);
  assert.equal(listener.mock.callCount(), 0);
  assert.deepEqual(getRecentPlays(), before);
  assert.equal(localStorage.getItem(RECENT_PLAYS_KEY), saved);
  remove.mock.restore();
  fire(clear);
  assert.equal(listener.mock.callCount(), 1);
  assert.equal(h.cards().length, 0);
  assert.equal(localStorage.getItem(RECENT_PLAYS_KEY), null);
});

test('Settings discloses Recently Played deletion for both actions and the reset confirmation', () => {
  const settings = readSettingsSourceSync();
  for (const label of ['Purge disposable cache', 'Reset saved profile &amp; favorites']) {
    const description = settings.split('<label>' + label + '</label>')[1]?.split('</span>')[0];
    assert.match(description, /Recently Played history/);
  }
  assert.match(settings, /confirmClear: \(\) => confirm\('[^']*Recently Played history/);
});

test('Settings disposable cache purge clears stored and in-memory history', async t => {
  const data = storage(t);
  const previous = globalThis.fetch;
  resetControlSession();
  t.after(() => { globalThis.fetch = previous; resetControlSession(); });
  globalThis.fetch = async path => Response.json({ ok: true, data: path === '/api/v1/session'
    ? { token: 'purge' } : { removed_files: 1 } });
  recordRecentPlay(station(1));
  assert.equal((await purgeDisposableCache()).removed_files, 1);
  assert.ok(!data.has(RECENT_PLAYS_KEY));
  assert.deepEqual(getRecentPlays(), []);
});

function playerEnvironment(t, register) {
  const data = storage(t);
  const { document, elements } = createPlayerDom();
  const previous = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  const response = data => Response.json({ ok: true, data });
  Object.assign(globalThis, {
    document, window: Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
    async fetch(path, options) {
      if (path === '/api/v1/session') return response({ token: 'recent-test' });
      if (path === '/api/v1/mpv/status') return response({ state: 'ready', embedded_supported: true });
      if (path === '/api/v1/mpv/player/load') return response({ running: true, active: true, playing: true, duration: 120 });
      if (path === '/api/v1/computer/stars') return response({ stars: [], count: 0 });
      if (path === '/api/v1/computer/play') return response({ url: '/api/v1/computer/media/song', kind: 'audio', duration: 120 });
      if (path === '/api/v1/media/register') {
        register?.(JSON.parse(options.body));
        return response({ media_id: 'online1234567890123456', relay_url: '/api/v1/media/online1234567890123456' });
      }
      return response({});
    },
  });
  resetControlSession();
  initPlayer();
  t.after(() => {
    stop();
    resetMpvPlaybackForTests();
    resetMpvClientForTests();
    resetControlSession();
    Object.assign(globalThis, previous);
  });
  const audio = elements['audio-el'];
  audio.autoEvents = false;
  return { data, audio };
}

test('Settings reports a history removal failure on both disposable cache purge and profile reset', async t => {
  playerEnvironment(t);
  recordRecentPlay(station(1));
  failHistoryRemoval(t);
  assert.equal((await purgeDisposableCache()).recentPlaysCleared, false);
  const { doc } = environment();
  const status = doc.createElement('div');
  const onDone = t.mock.fn();
  await bindClearCache({ button: doc.createElement('button'), status, confirmClear: () => true,
    clear: clearCache, onDone }).run();
  assert.equal(onDone.mock.callCount(), 0);
  assert.ok(!status.hidden);
  assert.match(status.textContent, /Could not clear recently played history/);
  assert.equal(getRecentPlays()[0].id, '1');
  assert.ok(localStorage.getItem(RECENT_PLAYS_KEY));
});

test('Settings reports both a failed disposable cache purge and failed history removal', async t => {
  storage(t);
  recordRecentPlay(station(1));
  const remove = failHistoryRemoval(t);
  resetControlSession();
  t.after(resetControlSession);
  t.mock.method(globalThis, 'fetch', async path => {
    if (path === '/api/v1/session') return Response.json({ ok: true, data: { token: 'purge' } });
    throw new Error('Cache unavailable');
  });
  const status = new FakeElement();
  const onPurged = t.mock.fn();
  await runCachePurge({ status, onPurged });
  assert.equal(status.textContent, 'Could not purge disposable cache. Could not clear recently played history.');
  assert.equal(getRecentPlays()[0].id, '1');
  remove.mock.restore();
  await runCachePurge({ status, onPurged });
  assert.equal(status.textContent, 'Could not purge disposable cache.');
  assert.equal(onPurged.mock.callCount(), 0);
  assert.deepEqual(getRecentPlays(), []);
});

test('Settings reports both a failed data folder reset and failed history removal', async t => {
  playerEnvironment(t);
  recordRecentPlay(station(1));
  failHistoryRemoval(t);
  const previousLocation = globalThis.location;
  globalThis.location = { protocol: 'http:' };
  t.after(() => { globalThis.location = previousLocation; });
  const fetch = globalThis.fetch;
  globalThis.fetch = async (path, options) => {
    if (path === '/api/v1/profile/preferences') {
      return Response.json({ ok: false, error: { code: 'DISK', message: 'Disk full' } }, { status: 500 });
    }
    return fetch(path, options);
  };
  const status = new FakeElement();
  const onDone = t.mock.fn();
  await bindClearCache({ button: new FakeElement(), status, confirmClear: () => true, clear: clearCache, onDone }).run();
  assert.equal(onDone.mock.callCount(), 0);
  assert.ok(!status.hidden);
  assert.match(status.textContent, /could not clear .*data folder/i);
  assert.match(status.textContent, /Could not clear recently played history/);
  assert.doesNotMatch(status.textContent, /cleared in this window/i);
  assert.equal(getRecentPlays()[0].id, '1');
});

for (const backups of [[], ['https://backup.example/live']]) {
  test('recent replay preserves the provider through edits and restore (' + backups.length + ' backups)', async t => {
    const registered = [];
    const { audio, data } = playerEnvironment(t, request => registered.push([request.url, request.capture_headers]));
    const headers = { referer: 'https://provider.example/player', userAgent: 'Provider' };
    const provider = { url: 'https://provider.example/live', kind: 'video', headers };
    const alternate = { url: 'https://provider.example/alt', kind: 'video', headers: { userAgent: 'Alternate' } };
    const item = { ...station('restore-' + backups.length), source: 'iptv-org', type: 'tv', stream_kind: 'video',
      stream_url: provider.url, headers, capture_headers: headers,
      _extra: { streamCandidates: [provider, alternate], streams: [alternate] } };
    const favorite = () => getState().favorites.find(entry => entry.id === item.id);
    const edit = (main, backups) => saveStationStreams(favorite(), { main, backups }, { request: async () => {} });
    const main = 'https://edited.example/live';
    assert.equal(addFavorite(item), true);
    const original = structuredClone(favorite());
    const saved = data.get(STORAGE_KEYS.favorites);
    await edit(main, backups);
    await playItem(favorite());
    audio.emit('playing');
    stop();
    resetRecentPlaysForTests();
    const [recent] = getRecentPlays();
    assert.equal(recent.stream_url, main);
    await playItem(recent);
    audio.emit('playing');
    stop();
    assert.deepEqual(registered, [[main, {}], [main, {}]]);
    assert.deepEqual(favorite(), original);
    assert.equal(data.get(STORAGE_KEYS.favorites), saved);
    persistFavoriteMetadata({ ...recent });
    assert.deepEqual(favorite(), original);

    const changed = 'https://changed.example/live';
    await edit(changed, []);
    await playItem(recent);
    assert.deepEqual(registered.at(-1), [changed, {}]);
    assert.deepEqual(stationStreamAddresses(getState().currentItem), { main: changed, backups: [], ordered: true });
    stop();
    await edit(provider.url, []);
    assert.deepEqual(stationStreamAddresses(recent), { main: '', backups: [], ordered: false });
    assert.deepEqual(streamCandidatesForItem(recent, { preferBest: false }), [provider, alternate]);
    await playItem(recent);
    assert.deepEqual(registered.at(-1), [provider.url, headers]);
    assert.deepEqual(streamCandidatesForItem(getState().currentItem, { preferBest: false }), [provider, alternate]);
    assert.deepEqual(favorite(), original);
    assert.equal(data.get(STORAGE_KEYS.favorites), saved);
    stop();
    removeFavorite(item.id);
  });
}

test('an edited main with no backups stays ahead of refreshed provider streams after unfavoriting', async t => {
  const registered = [];
  const { audio, data } = playerEnvironment(t, request => registered.push(request.url));
  const main = 'https://edited.example/live';
  const provider = { url: 'https://provider.example/live', quality: '1080p' };
  const item = { ...station('main-only'), source: 'iptv-org', type: 'tv', stream_kind: 'video',
    stream_url: provider.url, _extra: { backupStreamUrls: [], streamCandidates: [provider] } };
  assert.equal(addFavorite(item), true);
  await saveStationStreams(item, { main, backups: [] }, { request: async () => {} });
  await playItem(item);
  audio.emit('playing');
  stop();
  removeFavorite(item.id);
  resetRecentPlaysForTests();
  const [recent] = getRecentPlays();
  assert.equal(recent.stream_url, main);
  assert.deepEqual(recent._extra.backupStreamUrls, []);
  recent._extra.streamCandidates = [provider];
  assert.deepEqual(stationStreamAddresses(recent), { main, backups: [], ordered: true });
  assert.equal(streamCandidatesForItem(recent, { preferBest: true })[0].url, main);
  await playItem(recent);
  assert.deepEqual(registered, [main, main]);
  assert.equal(addFavorite(recent), true);
  assert.equal(getState().favorites[0].stream_url, main);
  assert.doesNotMatch(data.get(STORAGE_KEYS.favorites), /recentMainStreamUrl|__recentPlay/);
  removeFavorite(item.id);
});

test('unedited recent stations with empty backups still rank provider candidates', t => {
  storage(t);
  const provider = { url: 'https://provider.example/live', bitrate: 320 };
  recordRecentPlay({ ...station('unedited'), _extra: { backupStreamUrls: [], streamCandidates: [provider] } });
  const [recent] = getRecentPlays();
  assert.equal(stationStreamAddresses(recent).ordered, false);
  assert.equal(streamCandidatesForItem(recent, { preferBest: true })[0].url, provider.url);
});

test('played station keeps edited main and ordered backups after removing the favorite and reloading', async t => {
  const registered = [];
  const { audio } = playerEnvironment(t, request => registered.push(request.url));
  const item = { ...station('edited'), capture_headers: { userAgent: 'Original' },
    _extra: { backupStreamUrls: ['https://example.org/obsolete'] } };
  const main = 'https://edited.example/live';
  const backups = ['https://second.example/live', 'https://third.example/live'];
  assert.equal(addFavorite(item), true);
  await saveStationStreams(item, { main, backups }, { request: async () => {} });
  assert.deepEqual(stationStreamAddresses(item), { main, backups, ordered: true });
  await playItem(item);
  audio.emit('playing');
  assert.equal(registered[0], main);
  stop();
  removeFavorite(item.id);
  assert.equal(stationStreamAddresses(item).main, '');
  resetRecentPlaysForTests();
  const [recent] = getRecentPlays();
  assert.equal(recent.stream_url, main);
  recent._extra.streamCandidates = [{ url: item.stream_url, bitrate: 320 }];
  assert.deepEqual(stationStreamAddresses(recent), { main, backups, ordered: true });
  assert.deepEqual(streamCandidatesForItem(recent, { preferBest: true }).map(c => [c.url, c.headers]),
    [main, ...backups].map(url => [url, {}]));
  await playItem(recent);
  assert.deepEqual(registered, [main, main]);
  assert.equal(item.stream_url, station('edited').stream_url);
});

test('editing only backups retains the original main headers without sending them to the backups', async t => {
  const { audio } = playerEnvironment(t);
  const headers = { referer: 'https://example.org/player', userAgent: 'Station player' };
  const item = { ...station('backups'), capture_headers: headers };
  const backups = ['https://other.example/live'];
  assert.equal(addFavorite(item), true);
  await saveStationStreams(item, { main: item.stream_url, backups }, { request: async () => {} });
  await playItem(item);
  audio.emit('playing');
  stop();
  const [snapshot] = getRecentPlays();
  persistFavoriteMetadata(snapshot);
  assert.equal(getState().favorites[0]._extra?.backupStreamUrls, undefined);
  await playItem(snapshot);
  assert.equal(getState().favorites[0]._extra?.backupStreamUrls, undefined);
  stop();
  removeFavorite(item.id);
  resetRecentPlaysForTests();
  const [recent] = getRecentPlays();
  assert.deepEqual(streamCandidatesForItem(recent, { preferBest: false }).map(c => [c.url, c.headers]),
    [[item.stream_url, headers], [backups[0], {}]]);
});

test('replaying a LibriVox book after chapter two downloads the newly playing first chapter', async t => {
  const registered = [];
  const { audio } = playerEnvironment(t, request => registered.push(request.url));
  const rssUrl = 'https://example.org/recent-book.rss';
  const urls = [1, 2].map(i => 'https://example.org/chapter-' + i + '.mp3');
  const feed = '<rss>' + urls.map(url => '<item><enclosure url="' + url + '"/></item>').join('') + '</rss>';
  const fetchMedia = globalThis.fetch;
  globalThis.fetch = (url, options) => String(url) === rssUrl ? Promise.resolve(new Response(feed)) : fetchMedia(url, options);
  const book = { id: 'librivox:recent', title: 'Book', source: 'librivox', type: 'audio',
    stream_kind: 'audio', delivery: 'on-demand', _extra: { rssUrl, needsResolve: true } };
  await playItem(book, { index: 1 });
  audio.emit('playing');
  assert.equal(getItemForDownload(book).download_url, urls[1]);
  audio.ended = true;
  audio.emit('ended');
  stop();
  resetRecentPlaysForTests();
  const [recent] = getRecentPlays();
  assert.notEqual(recent.stream_url, urls[1]);
  assert.notEqual(recent.download_url, urls[1]);
  await playItem(recent);
  assert.deepEqual(registered, [urls[1], urls[0]]);
  assert.equal(getItemForDownload(recent).download_url, urls[0]);
});

test('IPTV replay sends each candidate and its own required headers to the player relay after reload', async t => {
  const registered = [];
  const { data } = playerEnvironment(t, request => {
    registered.push([request.url, request.capture_headers]);
    if (registered.length < 3) throw new Error('Unavailable stream');
  });
  const streams = [1, 2].map(i => ({ url: 'https://example.org/' + i + '.mp4',
    http_referrer: 'https://example.org/watch/' + i, user_agent: 'Player/' + i }));
  const backup = 'https://example.org/backup.mp4';
  const headers = stream => ({ referer: stream.http_referrer, userAgent: stream.user_agent });
  const expected = [...streams.map(stream => [stream.url, headers(stream)]), [backup, {}]];
  recordRecentPlay({ ...station('iptv'), source: 'iptv-org', type: 'tv', stream_kind: 'video',
    stream_url: streams[0].url, http_referrer: streams[0].http_referrer, user_agent: streams[0].user_agent,
    backup_urls: [backup, 'file:///unsafe'], mime: 'video/mp4', _extra: { streams, needsResolve: false } });
  assert.doesNotMatch(data.get(RECENT_PLAYS_KEY), /unsafe/);
  resetRecentPlaysForTests();
  const [item] = getRecentPlays();
  assert.equal(item.mime, 'video/mp4');
  assert.equal(item.http_referrer, streams[0].http_referrer);
  assert.equal(item.user_agent, streams[0].user_agent);
  assert.deepEqual(item.backup_urls, [backup]);
  assert.deepEqual(item._extra.streams.map(stream => [stream.url, stream.headers]), expected.slice(0, 2));
  assert.deepEqual(streamCandidatesForItem(item, { preferBest: false }).map(c => [c.url, c.headers]), expected);
  await playItem(item);
  assert.deepEqual(registered, expected);
  recordRecentPlay(item);
  resetRecentPlaysForTests();
  assert.equal(getRecentPlays()[0]._extra.streamCandidates.length, expected.length);
});

test('each playing CUE slice is recorded when the player seeks within the same audio file', async t => {
  const { audio } = playerEnvironment(t);
  audio.autoEvents = true;
  const tracks = [
    { ...file, cueStart: 0, cueEnd: 15, cueTitle: 'First' },
    { ...file, cueStart: 20, cueEnd: 60, cueTitle: 'Second' },
  ];
  await playComputerEntries(tracks, 0);
  audio.readyState = 4;
  audio.duration = 120;
  audio.emit('loadedmetadata');
  assert.deepEqual(getRecentPlays().map(item => item.title), ['First']);
  audio.currentTime = 16;
  audio.emit('timeupdate');
  await settle();
  assert.equal(audio.currentTime, 20);
  audio.currentTime = 21;
  audio.emit('timeupdate');
  assert.deepEqual(getRecentPlays().map(item => item.title), ['Second', 'First']);
  clearRecentPlays();
  audio.currentTime = 22;
  audio.emit('timeupdate');
  assert.deepEqual(getRecentPlays(), []);
});

test('only actual HTML5 and MPV playback adds history, and Clear cache removes it while playing', async t => {
  const { data, audio } = playerEnvironment(t);
  await playItem({ ...station(1), content_rating: 'explicit' });
  assert.deepEqual(getRecentPlays({ settings: { showExplicitContent: true } }), []);
  await playItem(station(2));
  assert.deepEqual(getRecentPlays(), []);
  audio.emit('playing');
  assert.deepEqual(getRecentPlays().map(item => item.id), ['2']);
  stop();
  await playItem(makeComputerItem(file));
  assert.deepEqual(getRecentPlays().map(item => item.id), ['2']);
  audio.emit('playing');
  assert.deepEqual(getRecentPlays().map(item => item.id), ['computer:song', '2']);
  await clearCache();
  assert.ok(!data.has(RECENT_PLAYS_KEY));
  audio.emit('playing');
  assert.deepEqual(getRecentPlays(), []);
  stop();
  await refreshMpvStatus();
  const movie = makeComputerItem({ ...file, id: 'a'.repeat(24), kind: 'video', ext: 'mkv', rel: 'Movie.mkv' });
  await playItem(movie);
  assert.deepEqual(getRecentPlays().map(item => item.id), [movie.id]);
});
