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
import { emit, getState, initState, loadComputerStars, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { mountFilmShowcase, showcaseMovie } from '../src/modes/computer-film-showcase.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';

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
  focus() { this.ownerDocument.activeElement = this; }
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
    video('Alpha', 'Movies/Drama/Young.mkv'), video('Delta', 'Movies/Drama/Blue.mkv'),
    video('Nested', 'Movies/Drama/More/Nested.mkv'), video('Clip', 'Clips/Clip.mkv'),
    { ...video('Pilot', 'TV/Show S01E01.mkv'), season: 1, episode: 1 },
    { kind: 'audio', id: 'song', title: 'Song', folder: 'drive', rel: 'Song.mp3', ext: 'mp3' },
    { kind: 'audio', id: 'book', title: 'Book', folder: 'drive', rel: 'Book.m4b', ext: 'm4b' },
  ];
  const snapshot = {
    loaded: true, revision: 1, items, folders: [{ id: 'drive', path: 'D:\\Media', available: true }],
    status: { scanning: false, ffprobe: true },
  };
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary: () => () => {},
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const play = t.mock.fn();
  const images = [];
  const loadImage = async (_, source, { signal }) => { images.push({ source, signal }); };
  const destroy = renderComputer(host, { doc, win, library, play, loadImage });
  t.after(() => {
    destroy();
    resetComputerSessionViewForTests();
    resetControlSession();
    globalThis.fetch = before;
  });
  const switcher = one('.computer-file-view-switch');
  const view = mode => switcher.children.find(el => el.dataset.fileView === mode);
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
  const videos = () => fire(button('Videos 5'));
  await settle();
  return { ...env, view, switcher, videos, folder, select, search, center, play, images, destroy };
}

test('a folder with only nested videos can switch recursive search results into and out of Showcase', async t => {
  const { one, view, switcher, folder, videos, center, search } = await computer(t);
  videos();
  folder('Movies');
  assert.ok(switcher.hidden);
  search('Nested');
  assert.ok(!switcher.hidden && !view('showcase').hidden);
  fire(view('showcase'));
  assert.equal(center().title, 'Nested');
  search('Blue');
  assert.equal(center().title, 'Delta');
  search('no match');
  assert.ok(switcher.hidden);
  search('Nested');
  assert.ok(!switcher.hidden);
  assert.equal(center().title, 'Nested');
  fire(view('list'));
  assert.equal(one('.computer-showcase'), null);
  assert.match(one('.computer-folder-table-scroll').textContent, /Nested/);
  search('');
  assert.ok(switcher.hidden);
});

test('video folder showcase keeps breadcrumbs, subfolders, direct matches and navigation while changing file views', async t => {
  const { one, all, button, view, switcher, folder, videos, center, select, search, play, images } = await computer(t);
  videos();
  folder('Movies');
  assert.ok(switcher.hidden);
  folder('Drama');
  assert.ok(!switcher.hidden);
  const icon = view('showcase');
  assert.ok(!icon.hidden && icon.querySelector('svg'));
  assert.equal(icon.title, 'Film showcase view');
  assert.equal(icon.getAttribute('aria-label'), icon.title);
  assert.equal(icon.textContent, '');
  fire(icon);
  assert.equal(icon.getAttribute('aria-pressed'), 'true');
  assert.equal(getState().settings.computerFileView, 'showcase');
  const layout = mode => all('.computer-folder-layout-btn').find(el => el.dataset.folderLayout === mode);
  const titles = () => all('.computer-showcase-slot').map(el => el.title).sort();
  assert.deepEqual(titles(), ['Alpha', 'Delta']);
  assert.ok(one('.computer-folder-files').classList.contains('is-embedded'));
  assert.match(one('.computer-breadcrumbs').textContent, /Folders.*Movies.*Drama/);
  for (const label of ['Back', 'Play folder', 'Shuffle', 'Rename']) assert.ok(button(label));
  assert.ok(layout('inline').hidden && !one('.computer-folder-strip-shell').hidden);
  assert.equal(layout('compact').getAttribute('aria-pressed'), 'true');
  assert.equal(getState().settings.computerFolderLayout, 'inline');
  fire(all('.computer-showcase-arrow').find(el => el.getAttribute('aria-label') === 'Next movie'));
  assert.equal(center().title, 'Delta');
  fire(center());
  assert.deepEqual(play.mock.calls[0].arguments[0].map(entry => entry.id), ['Delta']);
  fire(one('.computer-folder-chip'));
  assert.deepEqual(titles(), ['Nested']);
  fire(button('Back'));
  assert.equal(center().title, 'Delta');
  fire(layout('cards'));
  folder('More');
  fire(button('Drama'));
  assert.deepEqual(titles(), ['Alpha', 'Delta']);
  fire(layout('compact'));
  select('Video titles', 'filename');
  assert.deepEqual(titles(), ['Blue', 'Young']);
  search('Young');
  assert.deepEqual(titles(), ['Young']);
  search('Nested');
  assert.deepEqual(titles(), []);
  assert.equal(one('.computer-showcase-empty').textContent, 'No matching videos.');
  assert.ok(!switcher.hidden && !one('.computer-folder-strip-shell').hidden);
  search('');
  assert.deepEqual(titles(), ['Blue', 'Young']);
  await settle();
  const choices = one('.computer-showcase-choices');
  const posters = images.filter(({ source }) => source.includes('size=large'));
  for (const mode of ['list', 'grid', 'large', 'showcase']) {
    fire(view(mode));
    assert.equal(view(mode).getAttribute('aria-pressed'), 'true');
    assert.ok(!one('.computer-folder-strip-shell').hidden);
    assert.match(one('.computer-breadcrumbs').textContent, /Movies.*Drama/);
    assert.equal(all('.computer-showcase').length, Number(mode === 'showcase'));
    if (mode !== 'showcase') assert.ok(one(mode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid'));
  }
  assert.ok(posters.length && posters.every(({ signal }) => signal.aborted));
  assert.equal(getEventListeners(choices, 'pointerdown').length, 0);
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
