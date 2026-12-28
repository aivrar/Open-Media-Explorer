import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { closestTagOrClass, FakeElement } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { recordRecentPlay, resetRecentPlaysForTests } from '../src/lib/recent-plays.js';
import {
  applyStationImageList, loadStationImages, onStationImagesChange, stationImageSourceFor,
  stationImagesSnapshot, stationPictureFileKey, STATION_IMAGES_ROUTE,
} from '../src/lib/station-images.js';
import { clearCache, emit, getState, initState, loadComputerStars, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { mountFilmShowcase, showcaseMovie } from '../src/modes/computer-film-showcase.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import {
  clearComputerFolderViews, COMPUTER_FOLDER_VIEWS_KEY, setComputerFolderView,
} from '../src/lib/computer-folder-views.js';
import { mountComputerFolders } from '../src/modes/computer-folders.js';

const settle = () => new Promise(setImmediate);
function fire(el, type = 'click', fields = {}) {
  assert.ok(el, 'missing target for ' + type);
  const event = new Event(type, { cancelable: true });
  Object.assign(event, fields);
  el.dispatchEvent(event);
  return event;
}

class Element extends FakeElement {
  closest = closestTagOrClass;
  clientWidth = 1024;
  clientHeight = 520;
  scrollTop = 0;
  scrollLeft = 0;
  style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } };
  get className() { return [...this.classList.values].join(' '); }
  set className(value) { this.classList.values = new Set(value.split(/\s+/)); }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set textContent(value) { this.text = value; this.children?.splice(0); }
  get isConnected() { return this.ownerDocument.body?.contains(this); }
  get parentNode() { return this.parentElement; }
  appendChild(child) { return this.insertBefore(child, null); }
  append(...children) { for (const child of children) this.appendChild(child); }
  insertBefore(child, next) {
    child.remove();
    child.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  remove() {
    const siblings = this.parentElement?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(el) { return el === this || this.children.some(child => child.contains(el)); }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
  querySelectorAll(selector) {
    return this.children.flatMap(el => [
      ...(el.closest(selector) === el ? [el] : []), ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function environment(t) {
  const previous = globalThis.localStorage;
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  t.after(() => { globalThis.localStorage = previous; });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = () => null;
  const win = doc.defaultView = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  const host = doc.createElement('main');
  doc.body.append(host);
  const one = selector => host.querySelector(selector);
  const all = selector => host.querySelectorAll(selector);
  const button = name => all('button').find(el => el.textContent === name);
  return { doc, win, host, one, all, button, storage };
}

const station = (id, title, thumbnail = '') => ({
  id, title, thumbnail, type: id === 'tv' ? 'tv' : 'radio', source: id === 'tv' ? 'iptv-org' : 'radio-browser',
  stream_url: 'https://example.org/' + id, delivery: 'live',
});
const picture = (title, v = '1') => ({ key: stationPictureFileKey(title), id: 'a'.repeat(32), v });

test('empty startup hydrates recent IPTV pictures using live favorite names and tracks replacements and removal', async t => {
  const { host, doc, win, one } = environment(t);
  resetRecentPlaysForTests();
  t.after(() => { resetRecentPlaysForTests(); applyStationImageList({ images: [] }); });
  const saved = station('tv', 'News Network');
  const createElement = doc.createElement;
  doc.createElement = tag => Object.assign(createElement(tag), { style: {} });
  recordRecentPlay(station('tv', 'Old channel name'));
  const request = t.mock.fn(async () => ({ images: [picture(saved.title)] }));
  const removed = t.mock.fn();
  assert.equal(stationImagesSnapshot().loaded, false);
  const view = mountNowPlaying(host, {
    doc, win, getSettings: () => ({}), getCurrentItem: () => null, getNowPlaying: () => null,
    getMode: () => 'now-playing', attachBackdrop: null, bindSongStar: () => null,
    getFavorites: () => [saved], favoriteNames: () => new Map([['tv', 'My News']]),
    loadStationImages: () => loadStationImages({ request }),
    onStationImagesChange(fn) {
      const stop = onStationImagesChange(fn);
      return () => { stop(); removed(); };
    },
    loadImage: async (image, source) => image.setAttribute('src', source),
  });
  const image = () => one('.np-recent-art').querySelector('img');
  assert.equal(image(), null);
  assert.equal(one('.np-recent-title').textContent, 'My News');
  await settle();
  assert.deepEqual(request.mock.calls.map(call => call.arguments[0]), [STATION_IMAGES_ROUTE]);
  assert.ok(stationImagesSnapshot().loaded);
  assert.equal(image().getAttribute('src'), stationImageSourceFor(saved));
  assert.ok(image().classList.contains('is-station-image') && image().classList.contains('loaded'));
  one('.np-recent-card').focus();
  applyStationImageList({ images: [picture('My News', '2')] });
  await settle();
  assert.match(image().getAttribute('src'), /:2$/);
  assert.ok(doc.activeElement === one('.np-recent-card'));
  applyStationImageList({ images: [] });
  assert.equal(image(), null);
  applyStationImageList({ images: [picture('My News', '3')] });
  await settle();
  assert.match(image().getAttribute('src'), /:3$/);
  view.destroy();
  assert.equal(removed.mock.callCount(), 1);
});

test('a newly explicit favorite blocks stale recent clicks and hides its card until allowed', t => {
  const { host, doc, win, one } = environment(t);
  resetRecentPlaysForTests();
  recordRecentPlay(station('fm', 'Original'));
  const favorite = station('fm', 'Updated');
  const settings = { showExplicitContent: false };
  const playItem = t.mock.fn();
  const view = mountNowPlaying(host, {
    doc, win, getSettings: () => settings, getCurrentItem: () => null, getNowPlaying: () => null,
    getMode: () => 'now-playing', attachBackdrop: null, bindSongStar: () => null,
    getFavorites: () => [favorite], playItem,
  });
  t.after(() => { view.destroy(); resetRecentPlaysForTests(); });
  const card = () => one('.np-recent-card');
  const stale = card();
  favorite.isExplicit = true;
  fire(stale);
  assert.equal(playItem.mock.callCount(), 0);
  emit('favorites-change');
  assert.equal(card(), null);
  favorite.isExplicit = false;
  favorite.content_rating = 'explicit';
  emit('favorites-change');
  assert.equal(card(), null);
  settings.showExplicitContent = true;
  emit('settings-change', settings);
  assert.equal(one('.np-recent-title').textContent, 'Updated');
  fire(card());
  assert.equal(playItem.mock.callCount(), 1);
});

test('recent radio pictures take precedence and fall back to relay thumbnails or initials on failure', async t => {
  const { host, doc, win, all } = environment(t);
  resetRecentPlaysForTests();
  const fm = station('fm', 'Jazz FM', 'https://example.org/logo.png');
  const bare = station('am', 'Talk AM');
  recordRecentPlay(fm);
  recordRecentPlay(bare);
  applyStationImageList({ images: [picture(fm.title), picture(bare.title, '2')] });
  const relay = '/api/v1/assets/registered_logo_001';
  const resolveArtwork = t.mock.fn(async item => { item.thumbnail = relay; });
  const view = mountNowPlaying(host, {
    doc, win, getSettings: () => ({}), getCurrentItem: () => null, getNowPlaying: () => null,
    getMode: () => 'now-playing', attachBackdrop: null, bindSongStar: () => null, resolveArtwork,
    loadImage: async (image, source) => {
      if (source.endsWith(':2')) throw new Error('bad image');
      image.setAttribute('src', source);
    },
  });
  t.after(() => { view.destroy(); resetRecentPlaysForTests(); applyStationImageList({ images: [] }); });
  await settle();
  const [initials, logo] = all('.np-recent-art');
  assert.ok(initials.textContent && initials.querySelector('img').hidden);
  const img = logo.querySelector('img');
  assert.equal(img.getAttribute('src'), stationImageSourceFor(fm));
  assert.equal(resolveArtwork.mock.callCount(), 0);
  fire(img, 'error');
  await settle();
  assert.equal(img.getAttribute('src'), relay);
  assert.ok(!img.hidden && !img.classList.contains('is-station-image'));
  fire(img, 'error');
  assert.ok(img.hidden && logo.textContent);
  applyStationImageList({ images: [picture(fm.title, '2')] });
  await settle();
  const fallback = all('.np-recent-art')[1].querySelector('img');
  assert.equal(fallback.getAttribute('src'), relay);
  assert.ok(!fallback.hidden && !fallback.classList.contains('is-station-image'));
});

const video = (title, rel = title + '.mkv') => ({ id: title, title, kind: 'video', folder: 'drive', rel, ext: 'mkv' });

test('horizontal scrubbing snaps ties in travel direction, captures one pointer and preserves keyboard activation', t => {
  const { host, one, button, doc } = environment(t);
  const view = mountFilmShowcase(host, {
    appState: () => ({ settings: { nowPlayingWikipedia: false } }), loadImage: async () => {},
  });
  view.update(['1917', 'Alpha', 'Charlie', 'Zulu'].map(title => showcaseMovie(video(title))));
  const choices = one('.computer-showcase-choices');
  const callout = one('.computer-showcase-callout');
  choices.getBoundingClientRect = () => ({ left: 50, width: 270 });
  choices.setPointerCapture = t.mock.fn();
  choices.releasePointerCapture = t.mock.fn();
  const pointer = (type, bucket, options) => fire(choices, type, {
    button: 0, pointerId: 7, clientX: 55 + bucket * 10, ...options,
  });
  pointer('pointerdown', 3, { button: 2 });
  assert.ok(callout.hidden);
  pointer('pointerdown', 1);
  assert.ok(choices.classList.contains('is-scrubbing') && !callout.hidden);
  assert.deepEqual(choices.setPointerCapture.mock.calls[0].arguments, [7]);
  assert.equal(view.location().key, 'Alpha');
  pointer('pointermove', 2);
  assert.equal(callout.textContent, 'C');
  assert.equal(view.location().key, 'Charlie');
  pointer('pointermove', 31);
  assert.equal(view.location().key, 'Zulu');
  pointer('pointermove', 2);
  assert.equal(view.location().key, 'Alpha');
  pointer('pointerup', 2, { pointerId: 8 });
  assert.ok(!callout.hidden);
  pointer('pointerup', 2);
  assert.ok(callout.hidden && !choices.classList.contains('is-scrubbing'));
  assert.deepEqual(choices.releasePointerCapture.mock.calls[0].arguments, [7]);
  fire(button('Z'), 'click', { detail: 1 });
  assert.equal(view.location().key, 'Alpha');
  fire(button('C'), 'click', { detail: 0 });
  assert.equal(view.location().key, 'Charlie');
  assert.ok(!fire(choices, 'keydown', { key: 'Tab' }).defaultPrevented);
  fire(choices, 'keydown', { key: 'ArrowLeft' });
  assert.ok(doc.activeElement === button('A'));
  fire(choices, 'keydown', { key: 'ArrowRight' });
  assert.equal(view.location().key, 'Charlie');
  for (const type of ['pointercancel', 'lostpointercapture']) {
    pointer('pointerdown', -5);
    assert.equal(view.location().key, '1917');
    pointer(type, 0);
    assert.ok(callout.hidden);
  }
  pointer('pointerdown', 3);
  fire(button('Genre'));
  assert.ok(callout.hidden && !choices.classList.contains('is-scrubbing'));
  pointer('pointerdown', 1);
  assert.ok(callout.hidden);
  fire(button('A–Z'));
  choices.getBoundingClientRect = () => ({ width: 0 });
  // FakeElement does not bubble events. Supply the button target to the delegated handler.
  const [press] = getEventListeners(choices, 'pointerdown');
  press({ pointerId: 7, button: 0, target: button('A'), preventDefault() {} });
  assert.equal(view.location().key, 'Alpha');
  pointer('pointerup', 1);
  choices.getBoundingClientRect = () => ({ left: 50, width: 270 });
  pointer('pointerdown', 26);
  view.destroy();
  assert.ok(callout.hidden && !host.children.length);
  assert.equal(getEventListeners(choices, 'pointerdown').length, 0);
});

test('narrow alphabet strips keep 24px targets and scrub in scrolled content coordinates', t => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-showcase-choices\s*\{[^}]*scrollbar-width:\s*thin/);
  const rule = css.match(/\.computer-showcase-choices:not\(\.is-genres\) button\s*\{([^}]*)\}/)[1];
  assert.match(rule, /min-width:\s*24px/);
  assert.match(rule, /min-height:\s*24px/);
  assert.match(rule, /flex:\s*1 0 24px/);

  const { host, one } = environment(t);
  const view = mountFilmShowcase(host, {
    appState: () => ({ settings: { nowPlayingWikipedia: false } }), loadImage: async () => {},
  });
  t.after(() => view.destroy());
  view.update(['Alpha', 'Mike', 'November', 'Zulu'].map(title => showcaseMovie(video(title))));
  const choices = one('.computer-showcase-choices');
  choices.getBoundingClientRect = () => ({ left: 50, width: 240 });
  choices.scrollWidth = 27 * 24;
  choices.scrollLeft = 12 * 24;
  const point = (type, column) => fire(choices, type, { pointerId: 1, clientX: 50 + column * 24 + 12 });
  point('pointerdown', 1);
  assert.equal(view.location().key, 'Mike');
  point('pointermove', 2);
  assert.equal(view.location().key, 'November');
  const callout = one('.computer-showcase-callout');
  assert.equal(callout.style.left, `clamp(20px, ${348 - choices.scrollLeft}px, 100% - 20px)`);
  point('pointermove', 9);
  assert.equal(view.location().key, 'Zulu');
  point('pointerup', 9);
});

test('touch dragging across 240px reaches the whole 648px alphabet and keeps the callout aligned', t => {
  const { host, one, doc, button } = environment(t);
  const view = mountFilmShowcase(host, {
    appState: () => ({ settings: { nowPlayingWikipedia: false } }), loadImage: async () => {},
  });
  t.after(() => view.destroy());
  view.update(['1917', 'Alpha', 'Bravo', 'India', 'Mike', 'Zulu'].map(title => showcaseMovie(video(title))));
  const choices = one('.computer-showcase-choices');
  const callout = one('.computer-showcase-callout');
  choices.getBoundingClientRect = () => ({ left: 0, width: 240 });
  choices.scrollWidth = 648;
  const touch = (type, clientX) => fire(choices, type, { pointerId: 1, pointerType: 'touch', clientX });
  touch('pointerdown', 12);
  assert.equal(callout.textContent, '#');
  assert.equal(view.location().key, '1917');
  assert.equal(choices.scrollLeft, 0);
  touch('pointermove', 120);
  assert.ok(choices.scrollLeft > 0 && choices.scrollLeft < 408);
  assert.equal(view.location().key, 'Mike');
  assert.equal(callout.style.left, `clamp(20px, ${324 - choices.scrollLeft}px, 100% - 20px)`);
  touch('pointermove', 239);
  assert.equal(choices.scrollLeft, 408);
  assert.equal(view.location().key, 'Zulu');
  assert.equal(callout.textContent, 'Z');
  assert.equal(callout.style.left, 'clamp(20px, 228px, 100% - 20px)');
  touch('pointerup', 239);
  touch('pointerdown', 228);
  touch('pointermove', 0);
  assert.equal(choices.scrollLeft, 0);
  assert.equal(view.location().key, '1917');
  touch('pointerup', 0);

  const stage = one('.computer-showcase-stage');
  stage.focus();
  fire(stage, 'keydown', { key: 'End' });
  assert.equal(choices.scrollLeft, 408);
  fire(stage, 'keydown', { key: 'Home' });
  assert.equal(choices.scrollLeft, 0);
  assert.ok(doc.activeElement === stage);

  // Pointer selection leaves focus on A. ArrowRight must reveal the already selected B.
  button('A').focus();
  touch('pointerdown', 60);
  touch('pointerup', 60);
  assert.equal(view.location().key, 'Bravo');
  assert.ok(doc.activeElement === button('A'));
  choices.scrollLeft = 408;
  const [keydown] = getEventListeners(choices, 'keydown');
  keydown({ key: 'ArrowRight', target: doc.activeElement, preventDefault() {} });
  assert.ok(doc.activeElement === button('B'));
  assert.ok(choices.scrollLeft <= 48);
});

async function computer(t, fileView = 'list') {
  const env = environment(t);
  const { host, doc, win, button, all, one } = env;
  const before = globalThis.fetch;
  globalThis.fetch = fakeComputerStars().fetch;
  resetComputerSessionViewForTests();
  resetControlSession();
  await initState();
  await loadComputerStars();
  saveSettings({
    computerFileView: fileView, computerVideoView: 'folders', computerFolderLayout: 'inline',
    computerMusicView: 'songs', computerAudiobookView: 'folders', nowPlayingWikipedia: false,
  });
  const items = [
    video('Alpha', 'Movies/Action/Young.mkv'), video('Delta', 'Movies/Drama/Blue.mkv'),
    video('Nested', 'Movies/Drama/More/Nested.mkv'), video('Clip', 'Clips/Clip.mkv'),
    { ...video('Pilot', 'TV/Show S01E01.mkv'), season: 1, episode: 1 },
    { kind: 'audio', id: 'song', title: 'Song', folder: 'drive', rel: 'Song.mp3', ext: 'mp3' },
    { kind: 'audio', id: 'book', title: 'Book', folder: 'drive', rel: 'Book.m4b', ext: 'm4b' },
  ];
  let snapshot = {
    loaded: true, revision: 1, items, folders: [{ id: 'drive', path: 'D:\\Media', available: true }],
    status: { scanning: false, ffprobe: true },
  };
  let publish;
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary(fn) { publish = fn; return () => {}; },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const play = t.mock.fn();
  const images = [];
  const loadImage = async (_, source, { signal }) => { images.push({ source, signal }); };
  const deps = { doc, win, library, play, loadImage };
  let destroy = renderComputer(host, deps);
  function remount() {
    destroy();
    destroy = renderComputer(host, deps);
  }
  async function restart() {
    destroy();
    resetComputerSessionViewForTests();
    await initState();
    // Use a fresh host so no navigation history survives the restart.
    const fresh = doc.createElement('main');
    host.replaceChildren(fresh);
    destroy = renderComputer(fresh, deps);
    await settle();
  }
  t.after(() => {
    destroy();
    resetComputerSessionViewForTests();
    resetControlSession();
    globalThis.fetch = before;
  });
  const switcher = one('.computer-file-view-switch');
  const view = mode => one('.computer-file-view-switch').children.find(el => el.dataset.fileView === mode);
  function switchView(mode) {
    const control = view(mode);
    fire(control, 'pointerdown');
    control.focus();
    fire(control);
  }
  const folder = name => fire(all('.computer-album-card').find(el => el.textContent.includes(name)));
  const select = (label, value) => {
    const el = all('select').find(el => el.getAttribute('aria-label') === label);
    el.value = value;
    fire(el, 'change');
  };
  const search = value => {
    const el = all('input').find(el => el.getAttribute('aria-label') === 'Search videos');
    el.value = value;
    fire(el, 'input');
  };
  const center = () => all('.computer-showcase-slot').find(el => el.classList.contains('is-active'));
  const titles = () => all('.computer-showcase-slot').map(el => el.title).sort();
  const chip = name => all('.computer-folder-chip').find(el => el.querySelector('.computer-folder-chip-title').textContent === name);
  function rescan(items = snapshot.items, folders = snapshot.folders) {
    snapshot = { ...snapshot, revision: snapshot.revision + 1, items, folders };
    publish(snapshot);
  }
  const availability = (available, items) => rescan(items, snapshot.folders.map(folder => ({ ...folder, available })));
  const videos = () => fire(button('Videos 5'));
  await settle();
  return { ...env, view, switchView, switcher, videos, folder, select, search, center, titles, chip, rescan, availability, play, images, destroy: () => destroy(), remount, restart };
}

test('selecting the inherited Showcase pins the child without rebuilding its screen', async t => {
  const { videos, folder, switchView, chip, button, storage, one, titles } = await computer(t);
  videos();
  folder('Movies');
  switchView('showcase');
  fire(chip('Drama'));
  const stage = one('.computer-showcase-stage');
  assert.ok(stage);
  switchView('showcase');
  assert.ok(one('.computer-showcase-stage') === stage);
  assert.equal(JSON.parse(storage.get(COMPUTER_FOLDER_VIEWS_KEY)).views.videos['["drive","Movies","Drama"]'], 'showcase');
  fire(button('Back'));
  switchView('list');
  folder('Drama');
  assert.deepEqual(titles(), ['Delta', 'Nested']);
});

test('external global file view changes keep keyboard focus on the same video', async t => {
  const { videos, select, all, doc, one, center } = await computer(t);
  videos();
  select('Video view', 'videos');
  all('tr').find(row => row.dataset.rowIdentity === 'Nested').focus();
  saveSettings({ computerFileView: 'grid' });
  assert.ok(one('.computer-file-grid').contains(doc.activeElement));
  assert.equal(doc.activeElement.dataset.key, 'Nested');
  saveSettings({ computerFileView: 'showcase' });
  assert.equal(center().title, 'Nested');
  assert.ok(doc.activeElement === center());
  saveSettings({ computerFileView: 'list' });
  assert.ok(doc.activeElement.isConnected);
  assert.equal(doc.activeElement.dataset.rowIdentity, 'Nested');
});

test('an external folder change moves file row focus to the matching Showcase poster', async t => {
  const { videos, folder, all, doc, center } = await computer(t);
  videos();
  folder('Movies');
  folder('Drama');
  all('tr').find(row => row.dataset.rowIdentity === 'Delta').focus();
  assert.ok(setComputerFolderView('videos', '["drive","Movies","Drama"]', 'showcase'));
  assert.equal(center().title, 'Delta');
  assert.ok(doc.activeElement === center());
});

test('external ancestor view changes preserve a nested film, detail scroll and keyboard focus', async t => {
  const { videos, folder, one, center, doc } = await computer(t);
  videos();
  folder('Movies');
  folder('Drama');
  const setParent = mode => setComputerFolderView('videos', '["drive","Movies"]', mode);
  setParent('showcase');
  fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
  assert.equal(center().title, 'Nested');
  center().focus();
  one('.computer-showcase-detail').scrollTop = 75;
  setParent('list');
  assert.ok(one('.computer-folder-table-scroll'));
  assert.ok(doc.activeElement.isConnected);
  setParent('showcase');
  assert.equal(center().title, 'Nested');
  assert.equal(one('.computer-showcase-detail').scrollTop, 75);
  assert.ok(doc.activeElement === center());
});

test('without localStorage a folder choice survives remount and clears on reset', async t => {
  const { videos, folder, switchView, view, titles, remount, storage } = await computer(t);
  videos();
  folder('Movies');
  globalThis.localStorage = undefined;
  switchView('showcase');
  assert.equal(view('showcase').getAttribute('aria-pressed'), 'true');
  remount();
  assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
  assert.equal(view('showcase').getAttribute('aria-pressed'), 'true');
  assert.equal(storage.has(COMPUTER_FOLDER_VIEWS_KEY), false);
  clearComputerFolderViews({ sync: false });
  remount();
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
});

test('remount reads changed storage and live storage events refresh the folder until destroy', async t => {
  const { videos, folder, storage, win, view, one, remount, destroy } = await computer(t);
  const replace = mode => storage.set(COMPUTER_FOLDER_VIEWS_KEY, JSON.stringify({
    v: 1, views: { videos: { '["drive","Movies"]': mode } },
  }));
  videos();
  folder('Movies');
  folder('Drama');
  replace('grid');
  remount();
  assert.equal(view('grid').getAttribute('aria-pressed'), 'true');
  assert.ok(one('.computer-file-grid'));
  assert.equal(getEventListeners(win, 'storage').length, 1);
  replace('showcase');
  fire(win, 'storage', { key: 'unrelated' });
  assert.equal(one('.computer-showcase'), null);
  fire(win, 'storage', { key: COMPUTER_FOLDER_VIEWS_KEY });
  assert.ok(one('.computer-showcase'));
  storage.clear();
  fire(win, 'storage', { key: null });
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
  assert.ok(one('.computer-folder-table-scroll'));
  destroy();
  assert.equal(getEventListeners(win, 'storage').length, 0);
});

test('Movies and Music Videos keep independent views across browsing, global changes and a fresh mount', async t => {
  const { videos, folder, chip, button, rescan, switchView, view, select, storage, restart, one, titles } = await computer(t);
  rescan([
    video('Alpha', 'Movies/Action/Young.mkv'), video('Delta', 'Movies/Drama/Blue.mkv'),
    video('Nested', 'Movies/Drama/More/Nested.mkv'), video('Clip', 'Clips/Clip.mkv'),
    video('Concert', 'Music Videos/Concert.mkv'),
  ]);
  const pressed = mode => assert.equal(view(mode).getAttribute('aria-pressed'), 'true', mode);
  const back = () => fire(button('Back'));
  videos();
  folder('Movies');
  switchView('showcase');
  back();
  folder('Music Videos');
  pressed('list');
  switchView('grid');
  back();
  const saved = () => JSON.parse(storage.get(STORAGE_KEYS.settings)).computerFileView;
  assert.equal(saved(), 'list');

  function checkFolders(defaultMode) {
    folder('Movies');
    pressed('showcase');
    assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
    fire(chip('Drama'));
    pressed('showcase');
    assert.deepEqual(titles(), ['Delta', 'Nested']);
    back();
    back();
    folder('Clips');
    pressed(defaultMode);
    assert.ok(one(defaultMode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid'));
    back();
    folder('Music Videos');
    pressed('grid');
    assert.match(one('.computer-file-grid').textContent, /Concert/);
    back();
  }
  checkFolders('list');
  select('Video view', 'videos');
  pressed('list');
  switchView('large');
  assert.equal(saved(), 'large');
  select('Video view', 'folders');
  checkFolders('large');
  await restart();
  videos();
  checkFolders('large');
  assert.deepEqual(JSON.parse(storage.get(COMPUTER_FOLDER_VIEWS_KEY)).views.videos, {
    '["drive","Movies"]': 'showcase', '["drive","Music Videos"]': 'grid',
  });
});

test('a nested List override preserves the parent’s inherited Showcase film and detail scroll on Back', async t => {
  const { videos, folder, chip, button, switchView, view, one, center, titles } = await computer(t);
  videos();
  folder('Movies');
  switchView('showcase');
  fire(chip('Drama'));
  fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
  assert.equal(center().title, 'Nested');
  one('.computer-showcase-detail').scrollTop = 83;
  fire(chip('More'));
  assert.deepEqual(titles(), ['Nested']);
  switchView('list');
  for (let visit = 0; visit < 2; visit++) {
    if (visit) fire(chip('More'));
    assert.equal(view('list').getAttribute('aria-pressed'), 'true');
    assert.match(one('.computer-folder-table-scroll').textContent, /Nested/);
    fire(button('Back'));
    assert.deepEqual(titles(), ['Delta', 'Nested']);
    assert.equal(center().title, 'Nested');
    assert.equal(one('.computer-showcase-detail').scrollTop, 83);
  }
  fire(button('Back'));
  assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
  assert.equal(getState().settings.computerFileView, 'list');
});

test('the same saved root remembers separate views in Videos, Music and Audiobooks', async t => {
  const { rescan, button, folder, select, view, switchView, switcher, storage, all } = await computer(t);
  function openMusicFolder() {
    // Search opens the folder page instead of pinning the tile in the Music panel.
    select('Music view', 'folders');
    const search = all('input').find(el => el.getAttribute('aria-label') === 'Search music');
    search.value = 'Media';
    fire(search, 'input');
    folder('Media');
    assert.ok(!switcher.hidden);
  }
  rescan([video('Movie'), ...['One.m4b', 'Two.m4b', 'Song.mp3'].map(rel => ({
    id: rel, kind: 'audio', title: rel, folder: 'drive', rel, ext: rel.split('.')[1],
  }))]);
  fire(button('Videos 1'));
  folder('Media');
  switchView('showcase');
  fire(button('Music 1'));
  openMusicFolder();
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
  switchView('grid');
  fire(button('Back'));
  fire(button('Clear search'));
  fire(button('Audiobooks 2'));
  folder('Media');
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
  switchView('large');
  assert.deepEqual(JSON.parse(storage.get(COMPUTER_FOLDER_VIEWS_KEY)).views, {
    videos: { '["drive"]': 'showcase' }, music: { '["drive"]': 'grid' }, audiobooks: { '["drive"]': 'large' },
  });
  assert.equal(getState().settings.computerFileView, 'list');
  fire(button('Music 1'));
  select('Music view', 'songs');
  switchView('large');
  assert.equal(JSON.parse(storage.get(STORAGE_KEYS.settings)).computerFileView, 'large');
  openMusicFolder();
  assert.equal(view('grid').getAttribute('aria-pressed'), 'true');
});

test('external changes to an ancestor and clearing views remount the current folder', async t => {
  const { videos, folder, titles, one, view } = await computer(t);
  videos();
  folder('Movies');
  folder('Drama');
  setComputerFolderView('videos', '["drive","Movies"]', 'showcase');
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  assert.equal(view('showcase').getAttribute('aria-pressed'), 'true');
  clearComputerFolderViews();
  assert.equal(one('.computer-showcase'), null);
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
  assert.match(one('.computer-folder-table-scroll').textContent, /Delta/);
  saveSettings({ computerFileView: 'large' });
  assert.ok(one('.computer-file-grid'));
  setComputerFolderView('videos', '["drive","Movies"]', 'showcase');
  saveSettings({ computerFileView: 'grid' });
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  await clearCache();
  assert.equal(view('list').getAttribute('aria-pressed'), 'true');
  assert.match(one('.computer-folder-table-scroll').textContent, /Delta/);
});

test('removing a saved folder clears its views only after removal succeeds', async t => {
  const { host, button, storage } = environment(t);
  resetComputerSessionViewForTests();
  t.after(resetComputerSessionViewForTests);
  setComputerFolderView('videos', '["drive","Movies"]', 'showcase');
  setComputerFolderView('music', '["drive"]', 'grid');
  let refuse = true;
  const panel = mountComputerFolders(host, {
    initialFolders: [{ id: 'drive', path: 'D:\\Media', available: true }],
    async removeComputerFolder() {
      if (refuse) throw new Error('Failed to remove');
      return { folders: [] };
    },
  });
  t.after(() => panel.destroy());
  fire(button('Remove'));
  await settle();
  assert.ok(storage.has(COMPUTER_FOLDER_VIEWS_KEY));
  refuse = false;
  fire(button('Remove'));
  await settle();
  assert.ok(!storage.has(COMPUTER_FOLDER_VIEWS_KEY));
});

test('the Videos folder root only offers file views for search hits and an emptied folder hides them', async t => {
  const { one, view, switcher, folder, videos, search, titles, rescan } = await computer(t);
  videos();
  assert.ok(switcher.hidden);
  search('Nested');
  assert.ok(!switcher.hidden && !view('showcase').hidden);
  fire(view('showcase'));
  assert.deepEqual(titles(), ['Nested']);
  search('');
  assert.ok(switcher.hidden && one('.computer-showcase').hidden);
  // Empty saved folders are omitted from the root, so empty one while it is open.
  rescan([video('Clip')]);
  folder('Media');
  assert.ok(!switcher.hidden);
  rescan([]);
  assert.equal(one('.computer-detail-title').textContent, 'Media');
  assert.ok(switcher.hidden && one('.computer-showcase').hidden);
});

test('a subfolder-only video folder showcases its whole tree and restores folder cards in other views', async t => {
  const { one, all, doc, button, view, switchView, switcher, folder, videos, titles, center, chip } = await computer(t);
  videos();
  folder('Movies');
  assert.ok(!switcher.hidden && !view('showcase').hidden && view('showcase').querySelector('svg'));
  fire(view('showcase'));
  assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
  assert.match(one('.computer-breadcrumbs').textContent, /Folders.*Movies/);
  assert.ok(chip('Action') && chip('Drama') && !one('.computer-folder-strip-shell').hidden);
  fire(button('Genre'));
  assert.ok(button('Action (1)') && button('Drama (2)'));
  fire(button('Drama (2)'));
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  fire(button('All (3)'));
  assert.equal(center().title, 'Delta');
  one('.computer-showcase-detail').scrollTop = 75;
  fire(chip('Drama'));
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  fire(chip('More'));
  assert.deepEqual(titles(), ['Nested']);
  fire(button('Movies'));
  assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
  assert.equal(center().title, 'Delta');
  assert.equal(one('.computer-showcase-detail').scrollTop, 75);
  assert.ok(doc.activeElement === chip('Drama'));
  for (const mode of ['list', 'grid', 'large']) {
    fire(view(mode));
    assert.ok(!switcher.hidden && !one('.computer-album-scroll').hidden);
    assert.equal(one('.computer-showcase'), null);
    assert.ok(one(mode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid-wrap').hidden);
    const cards = all('.computer-album-card');
    assert.equal(cards.length, 2);
    assert.ok(cards.some(card => card.textContent.includes('Drama') && card.contains(doc.activeElement)));
    fire(view('showcase'));
    assert.ok(doc.activeElement === chip('Drama'));
    assert.deepEqual(titles(), ['Alpha', 'Delta', 'Nested']);
    assert.equal(center().title, 'Delta');
    assert.equal(one('.computer-showcase-detail').scrollTop, 75);
  }
  // A focused nested film has no direct file row to restore in the hidden file view.
  for (const mode of ['list', 'grid', 'large']) {
    center().focus();
    switchView(mode);
    assert.ok(doc.activeElement === view(mode));
    switchView('showcase');
    assert.equal(center().title, 'Delta');
    assert.equal(one('.computer-showcase-detail').scrollTop, 75);
  }
});

test('a folder with 30 subfolders keeps its film and detail scroll across the A-Z index layout change', async t => {
  const { one, videos, rescan, folder, center, switchView } = await computer(t);
  videos();
  rescan(Array.from({ length: 30 }, (_, i) => {
    const number = String(i).padStart(2, '0');
    return video('Film ' + number, 'Movies/Genre ' + number + '/Film.mkv');
  }));
  folder('Movies');
  switchView('showcase');
  fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
  assert.equal(center().title, 'Film 29');
  one('.computer-showcase-detail').scrollTop = 75;
  switchView('list');
  assert.ok(one('.computer-alpha-index'));
  switchView('showcase');
  assert.equal(getState().settings.computerFileView, 'list');
  assert.equal(one('.computer-alpha-index'), null);
  assert.equal(center().title, 'Film 29');
  assert.equal(one('.computer-showcase-detail').scrollTop, 75);
});

test('a nested poster never transfers focus to an unrelated direct file in a mixed folder', async t => {
  const { one, all, doc, videos, rescan, folder, center, view, switchView } = await computer(t, 'showcase');
  videos();
  rescan([video('Alpha', 'Drama/A.mkv'), video('Delta', 'Drama/D.mkv'), video('Nested', 'Drama/More/N.mkv')]);
  folder('Drama');
  for (const mode of ['list', 'grid', 'large']) {
    fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
    assert.equal(center().title, 'Nested');
    center().focus();
    switchView(mode);
    assert.ok(doc.activeElement === view(mode), mode);
    const direct = mode === 'list' ? all('tr').find(row => row.dataset.rowIdentity === 'Delta')
      : all('.computer-album-card').find(card => card.dataset.key === 'Delta');
    direct.focus();
    switchView('showcase');
    assert.equal(center().title, 'Delta');
  }
});

test('Back restores the parent List and returning to Showcase restores its film independently', async t => {
  const { one, videos, folder, center, switchView, button } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
  one('.computer-showcase-detail').scrollTop = 75;
  switchView('list');
  folder('Drama');
  switchView('showcase');
  assert.equal(center().title, 'Delta');
  assert.equal(one('.computer-showcase-detail').scrollTop, 0);
  fire(button('Back'));
  assert.equal(one('.computer-showcase'), null);
  switchView('showcase');
  assert.equal(center().title, 'Nested');
  assert.equal(one('.computer-showcase-detail').scrollTop, 75);
});

test('switching from a distant poster scrolls the matching file into view and focuses it', async t => {
  const { one, doc, videos, rescan, folder, center, switchView } = await computer(t, 'showcase');
  videos();
  rescan(Array.from({ length: 60 }, (_, i) => {
    const title = 'Film ' + String(i + 1).padStart(2, '0');
    return video(title, 'Drama/' + title + '.mkv');
  }));
  folder('Drama');
  const stage = one('.computer-showcase-stage');
  fire(stage, 'keydown', { key: 'End' });
  for (let i = 0; i < 10; i++) fire(stage, 'keydown', { key: 'ArrowLeft' });
  for (const mode of ['list', 'grid', 'large']) {
    assert.equal(center().title, 'Film 50');
    center().focus();
    switchView(mode);
    const files = one(mode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid');
    assert.ok(files.scrollTop > 0 && files.contains(doc.activeElement), mode);
    assert.equal(doc.activeElement.dataset.rowIdentity ?? doc.activeElement.dataset.key, 'Film 50');
    switchView('showcase');
  }
});

test('the rebuilt Showcase stage keeps keyboard focus and responds to arrow keys', async t => {
  const { one, doc, videos, folder, center, availability } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  const stage = one('.computer-showcase-stage');
  stage.focus();
  fire(stage, 'keydown', { key: 'ArrowRight' });
  assert.equal(center().title, 'Delta');
  availability(false);
  assert.ok(!stage.isConnected && doc.activeElement === one('.computer-showcase-stage'));
  assert.equal(center().title, 'Delta');
  fire(doc.activeElement, 'keydown', { key: 'ArrowRight' });
  assert.equal(center().title, 'Nested');
});

for (const layout of ['compact', 'cards']) {
  test('an availability rebuild replaces a removed subfolder focus target in ' + layout, async t => {
    const { all, doc, videos, folder, chip, availability, button } = await computer(t, 'showcase');
    videos();
    folder('Movies');
    if (layout === 'cards') fire(all('.computer-folder-layout-btn').find(el => el.dataset.folderLayout === layout));
    const target = name => layout === 'compact' ? chip(name)
      : all('.computer-album-card').find(card => card.textContent.includes(name));
    const original = target('Action');
    original.focus();
    availability(false, [video('Delta', 'Movies/Drama/Blue.mkv')]);
    assert.ok(!original.isConnected && target('Drama') && doc.activeElement === target('Drama'));
    availability(true, [video('Delta', 'Movies/Blue.mkv')]);
    assert.ok(doc.activeElement === button('Back'));
  });
}

test('an availability rebuild falls back to the folder when a keyed control has no focus target', async t => {
  const { all, doc, videos, folder, availability, button } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  const next = all('.computer-showcase-arrow').find(el => el.getAttribute('aria-label') === 'Next movie');
  next.focus();
  availability(false);
  assert.ok(!next.isConnected && doc.activeElement === button('Back'));
});

test('availability rebuilds restore keyboard focus and detail scroll on the recursive poster', async t => {
  const { one, doc, videos, folder, center, availability } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  fire(one('.computer-showcase-stage'), 'keydown', { key: 'End' });
  center().focus();
  one('.computer-showcase-detail').scrollTop = 75;
  for (const available of [false, true]) {
    const previous = center();
    availability(available);
    assert.ok(!previous.isConnected && doc.activeElement === center());
    assert.equal(center().title, 'Nested');
    assert.equal(one('.computer-showcase-detail').scrollTop, 75);
  }
});

test('an in-place rescan moves focus from the deleted film’s Play button to the surviving poster', async t => {
  const { all, doc, videos, folder, center, rescan } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  assert.equal(center().title, 'Alpha');
  const play = all('button').find(el => el.dataset.showcaseAction === 'play');
  play.focus();
  rescan([video('Delta', 'Movies/Drama/Blue.mkv'), video('Nested', 'Movies/Drama/More/Nested.mkv')]);
  assert.equal(center().title, 'Delta');
  assert.ok(!play.isConnected && doc.activeElement === center());
});

test('availability and content changes together restore focus to the replacement poster or Back', async t => {
  const { doc, videos, folder, center, rescan, availability, button, switcher } = await computer(t, 'showcase');
  videos();
  const remaining = video('Delta', 'Drama/Blue.mkv');
  rescan([video('Alpha'), remaining]);
  folder('Media');
  const original = center();
  assert.equal(original.title, 'Alpha');
  original.focus();
  availability(false, [remaining]);
  assert.equal(center().title, 'Delta');
  assert.ok(!original.isConnected && doc.activeElement === center());
  availability(true, []);
  assert.ok(!center() && switcher.hidden);
  assert.ok(doc.activeElement === button('Back'));
});

test('an availability rebuild with no remaining search hits focuses a surviving folder chip', async t => {
  const { doc, videos, folder, center, availability, chip, search } = await computer(t, 'showcase');
  videos();
  folder('Movies');
  search('Alpha');
  center().focus();
  availability(false, [video('Delta', 'Movies/Drama/Blue.mkv')]);
  assert.ok(!center() && chip('Drama') && doc.activeElement === chip('Drama'));
  search('');
});

test('rescans move focus from removed chips and the last poster to surviving controls', async t => {
  const { doc, videos, folder, chip, center, rescan, switcher, button, search } = await computer(t, 'showcase');
  videos();
  const clips = [video('Alpha', 'Action/A.mkv'), video('Delta', 'Drama/D.mkv'), video('Nested', 'More/N.mkv')];
  rescan([video('Clip'), ...clips]);
  folder('Media');
  chip('Drama').focus();
  rescan([clips[0], clips[2]]);
  assert.ok(doc.activeElement === chip('More'));
  rescan(clips);
  assert.ok(doc.activeElement === chip('More'));
  search('Alpha');
  center().focus();
  rescan(clips.slice(1));
  assert.ok(!center() && doc.activeElement === chip('Drama'));
  rescan(clips);
  assert.ok(center() && doc.activeElement === chip('Drama'));
  search('');
  center().focus();
  rescan([]);
  assert.ok(switcher.hidden && doc.activeElement === button('Back'));
  rescan(clips);
  assert.ok(!switcher.hidden && chip('Drama') && center());
  assert.ok(doc.activeElement === button('Back'));
});

test('removing an open audiobook returns focus to a surviving row in its multi-book folder', async t => {
  const { one, all, doc, rescan, folder, button } = await computer(t);
  const books = ['Alpha', 'Bravo', 'Charlie'].map(title => ({
    kind: 'audio', id: title, title, folder: 'drive', rel: 'Books/' + title + '.m4b', ext: 'm4b',
  }));
  rescan(books);
  fire(button('Audiobooks 3'));
  folder('Books');
  const row = all('tr').find(el => el.dataset.rowIdentity === 'Bravo');
  row.focus();
  fire(row, 'keydown', { key: 'Enter' });
  assert.ok(one('.computer-book-hero'));
  rescan([books[0], books[2]]);
  assert.equal(one('.computer-book-hero'), null);
  assert.equal(one('.computer-detail-title').textContent, 'Books');
  assert.ok(one('.computer-folder-table-scroll').contains(doc.activeElement));
  assert.ok(['Alpha', 'Charlie'].includes(doc.activeElement.dataset.rowIdentity));
});

test('a folder with only nested videos can switch recursive search results into and out of Showcase', async t => {
  const { one, view, switcher, folder, videos, titles, search, chip } = await computer(t);
  videos();
  folder('Movies');
  search('Nested');
  fire(view('showcase'));
  assert.deepEqual(titles(), ['Nested']);
  search('Blue');
  assert.deepEqual(titles(), ['Delta']);
  search('no match');
  assert.equal(one('.computer-showcase-empty').textContent, 'No matching videos.');
  assert.ok(!one('.computer-showcase').hidden && !switcher.hidden);
  assert.ok(chip('Drama') && !one('.computer-folder-strip-shell').hidden);
  search('Nested');
  assert.deepEqual(titles(), ['Nested']);
  fire(view('list'));
  assert.equal(one('.computer-showcase'), null);
  assert.match(one('.computer-folder-table-scroll').textContent, /Nested/);
  search('');
  assert.ok(!switcher.hidden && one('.computer-folder-table-scroll').hidden);
});

test('mixed video folders show the whole tree in Showcase and only direct files in other views until searched', async t => {
  const { one, all, doc, button, view, switcher, folder, videos, center, titles, select, search, play, images, storage } = await computer(t);
  videos();
  folder('Movies');
  folder('Drama');
  assert.ok(!switcher.hidden);
  const icon = view('showcase');
  assert.ok(!icon.hidden && icon.querySelector('svg'));
  assert.equal(icon.title, 'Film showcase view');
  assert.equal(icon.getAttribute('aria-label'), icon.title);
  assert.equal(icon.textContent, '');
  fire(icon);
  assert.equal(icon.getAttribute('aria-pressed'), 'true');
  assert.equal(getState().settings.computerFileView, 'list');
  assert.equal(JSON.parse(storage.get(COMPUTER_FOLDER_VIEWS_KEY)).views.videos['["drive","Movies","Drama"]'], 'showcase');
  const layout = mode => all('.computer-folder-layout-btn').find(el => el.dataset.folderLayout === mode);
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  assert.ok(one('.computer-folder-files').classList.contains('is-embedded'));
  assert.match(one('.computer-breadcrumbs').textContent, /Folders.*Movies.*Drama/);
  for (const label of ['Back', 'Play folder', 'Shuffle', 'Rename']) assert.ok(button(label));
  assert.ok(one('.computer-detail-header').children.some(el => el.dataset.heroAction === 'star'));
  assert.ok(layout('inline').hidden && !one('.computer-folder-strip-shell').hidden);
  assert.equal(layout('compact').getAttribute('aria-pressed'), 'true');
  assert.equal(getState().settings.computerFolderLayout, 'inline');
  fire(all('.computer-showcase-arrow').find(el => el.getAttribute('aria-label') === 'Next movie'));
  assert.equal(center().title, 'Nested');
  fire(center());
  assert.deepEqual(play.mock.calls[0].arguments[0].map(entry => entry.id), ['Nested']);
  one('.computer-showcase-detail').scrollTop = 42;
  fire(one('.computer-folder-chip'));
  assert.deepEqual(titles(), ['Nested']);
  fire(button('Back'));
  assert.equal(center().title, 'Nested');
  assert.equal(one('.computer-showcase-detail').scrollTop, 42);
  assert.ok(doc.activeElement === one('.computer-folder-chip'));
  fire(layout('cards'));
  folder('More');
  fire(button('Drama'));
  assert.deepEqual(titles(), ['Delta', 'Nested']);
  fire(layout('compact'));
  select('Video titles', 'filename');
  assert.deepEqual(titles(), ['Blue', 'Nested']);
  search('Blue');
  assert.deepEqual(titles(), ['Blue']);
  search('Nested');
  assert.deepEqual(titles(), ['Nested']);
  search('Young');
  assert.deepEqual(titles(), []);
  assert.equal(one('.computer-showcase-empty').textContent, 'No matching videos.');
  assert.ok(!switcher.hidden && !one('.computer-folder-strip-shell').hidden);
  search('');
  assert.deepEqual(titles(), ['Blue', 'Nested']);
  await settle();
  const choices = one('.computer-showcase-choices');
  const posters = images.filter(({ source }) => source.includes('size=large'));
  for (const mode of ['list', 'grid', 'large', 'showcase']) {
    fire(view(mode));
    assert.equal(view(mode).getAttribute('aria-pressed'), 'true');
    assert.ok(!one('.computer-folder-strip-shell').hidden);
    assert.match(one('.computer-breadcrumbs').textContent, /Movies.*Drama/);
    assert.equal(all('.computer-showcase').length, Number(mode === 'showcase'));
    if (mode === 'showcase') {
      assert.deepEqual(titles(), ['Blue', 'Nested']);
    } else {
      const files = one(mode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid');
      assert.ok(!files.hidden && one('.computer-folder-chip').textContent.includes('More'));
      assert.match(files.textContent, /Blue/);
      assert.doesNotMatch(files.textContent, /Nested/);
      search('Nested');
      assert.match(files.textContent, /Nested/);
      search('');
    }
  }
  assert.ok(posters.length && posters.every(({ signal }) => signal.aborted));
  assert.equal(getEventListeners(choices, 'pointerdown').length, 0);
  fire(button('Back'));
  assert.ok(!switcher.hidden);
  fire(button('Back'));
  assert.ok(switcher.hidden);
});

test('saved showcase falls back to List outside Videos, includes episodes in All videos and leaves Movies alone', async t => {
  const { view, button, videos, switcher, storage, select, one, all, search, destroy } = await computer(t, 'showcase');
  const saved = () => JSON.parse(storage.get(STORAGE_KEYS.settings)).computerFileView;
  for (const section of ['Music 1', 'Audiobooks 1']) {
    fire(button(section));
    if (section === 'Music 1') assert.ok(!switcher.hidden);
    assert.ok(view('showcase').hidden);
    assert.equal(view('list').getAttribute('aria-pressed'), 'true');
    assert.equal(switcher.children.filter(el => !el.hidden).length, 3);
    assert.equal(saved(), 'showcase');
  }
  videos();
  select('Video view', 'videos');
  assert.ok(!switcher.hidden && !view('showcase').hidden);
  assert.equal(view('showcase').getAttribute('aria-pressed'), 'true');
  assert.match(one('.computer-showcase-status').textContent, /of 5$/);
  search('S01E01');
  assert.equal(all('.computer-showcase-slot').length, 1);
  search('');
  for (const mode of ['grid', 'large', 'list', 'showcase']) {
    fire(view(mode));
    assert.equal(saved(), mode);
    assert.equal(Boolean(one('.computer-showcase')), mode === 'showcase');
  }
  select('Video view', 'movies');
  assert.ok(switcher.hidden && one('.computer-movie-side'));
  select('Video view', 'showcase');
  assert.ok(switcher.hidden);
  assert.match(one('.computer-showcase-status').textContent, /of 4$/);
  assert.equal(saved(), 'showcase');
  destroy();
  assert.equal(one('.computer-showcase'), null);
});
