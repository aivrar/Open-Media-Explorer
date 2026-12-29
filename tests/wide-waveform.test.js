import { readCss } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createPlayerWaveform, formatChapterLength } from '../src/lib/player-waveform.js';
import { mountNowPlaying, NOW_PLAYING_MODE } from '../src/modes/now-playing.js';
import { NOW_PLAYING_OPTIONS_TEXT } from '../src/modes/now-playing-options.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { resetMpvClientForTests } from '../src/lib/mpv-client.js';
import {
  beginMpvPlayback, endMpvScrub, getMpvSnapshot, noteMpvScrub, resetMpvPlaybackForTests,
} from '../src/lib/mpv-playback.js';
import { bindDurationToggle, updateDuration } from '../src/lib/player-ui.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { initState, getState, saveSettings, clearCache, STORAGE_KEYS } from '../src/lib/state.js';
import { EXTRA_SETTINGS_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { createPlayClock } from '../src/lib/play-clock.js';
import { fakeMotion, fakeResizeObserverWin } from './helpers/visualizer-fakes.js';
import { FakeElement } from './helpers/fake-dom.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

function memoryStorage(entries = []) {
  const values = new Map(entries);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function makeRichCanvas(width = 240, height = 32) {
  const fills = [];
  const polygons = [];
  let pathPoints = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    save() {},
    restore() {},
    scale() {},
    clearRect() { fills.length = 0; polygons.length = 0; },
    beginPath() { pathPoints = []; },
    moveTo(x, y) { pathPoints.push([x, y]); },
    lineTo(x, y) { pathPoints.push([x, y]); },
    closePath() {},
    arc(x, y, r) { fills.push({ x, y, r, color: this.fillStyle, alpha: this.globalAlpha }); },
    roundRect(x, y, w, h) { fills.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha }); },
    fill() {
      if (pathPoints.length >= 3) {
        polygons.push({ points: [...pathPoints], color: this.fillStyle, alpha: this.globalAlpha });
      }
      pathPoints = [];
    },
    fillRect(x, y, w, h) { fills.push({ x, y, w, h, color: this.fillStyle, alpha: this.globalAlpha }); },
  };
  const canvas = new FakeElement('', 'canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.clientWidth = width;
  canvas.clientHeight = height;
  canvas.getBoundingClientRect = () => ({ left: 0, width, height });
  canvas.getContext = () => ctx;
  return { canvas, fills, polygons };
}

function findByClass(root, cls) {
  if (!root) return null;
  if (typeof root.className === 'string' && root.className.split(/\s+/).includes(cls)) return root;
  for (const child of root.children || []) {
    const found = findByClass(child, cls);
    if (found) return found;
  }
  return null;
}

function fakeCardDoc() {
  return {
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.className = '';
      el.replaceChildren = (...nodes) => { el.children = nodes; };
      return el;
    },
  };
}

class TabFakeEl extends EventTarget {
  constructor(tag = 'div') {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.className = '';
    this.textContent = '';
    this.title = '';
    this.hidden = false;
    this.disabled = false;
    this.value = '';
    this.min = '';
    this.max = '';
    this.step = '';
    this.dataset = {};
    this.listeners = 0;
    this.removed = false;
    this.width = 640;
    this.height = 40;
    this.clientWidth = 640;
    this.clientHeight = 40;
    const props = new Map();
    this.style = { props, setProperty: (name, value) => props.set(name, value) };
    const names = new Set();
    this.classList = {
      add: (...list) => list.forEach((name) => names.add(name)),
      remove: (...list) => list.forEach((name) => names.delete(name)),
      contains: (name) => names.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !names.has(name) : Boolean(force);
        if (on) names.add(name); else names.delete(name);
        return on;
      },
    };
  }
  addEventListener(type, fn, options) { this.listeners += 1; super.addEventListener(type, fn, options); }
  removeEventListener(type, fn, options) { this.listeners -= 1; super.removeEventListener(type, fn, options); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  insertBefore(child, ref) {
    child.parentElement = this;
    const at = this.children.indexOf(ref);
    if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
    return child;
  }
  contains(node) { return node === this || this.all().includes(node); }
  replaceChildren(...children) { this.children = children; }
  remove() { this.removed = true; }
  set innerHTML(html) { this.html = html; }
  get innerHTML() { return this.html || ''; }
  click() { this.dispatchEvent(new Event('click')); }
  getBoundingClientRect() { return { left: 0, width: this.clientWidth || 640, height: this.clientHeight || 40 }; }
  getContext(kind) {
    if (this.tagName !== 'CANVAS' || kind !== '2d') return null;
    this.ctx ||= {
      draws: 0, globalAlpha: 1, fillStyle: '',
      save() {}, restore() {}, scale() {},
      clearRect() { this.draws += 1; },
      beginPath() {}, rect() {}, arc() {}, fill() {},
      fillRect() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, stroke() {}, roundRect() {},
      createLinearGradient: () => ({ addColorStop() {} }),
    };
    return this.ctx;
  }
  all() { return this.children.flatMap((child) => (child instanceof TabFakeEl ? [child, ...child.all()] : [])); }
  listenerTotal() { return this.listeners + this.all().reduce((sum, child) => sum + child.listeners, 0); }
}

function nowPlayingHarness({
  item = null, playing = true, settings = {}, playbackPosition = null, deps: extraDeps = {},
} = {}) {
  const busMap = new Map();
  const bus = {
    subscribe(event, fn) {
      if (!busMap.has(event)) busMap.set(event, new Set());
      busMap.get(event).add(fn);
      return () => busMap.get(event)?.delete(fn);
    },
    emit(event, payload) { for (const fn of [...(busMap.get(event) || [])]) fn(payload); },
  };
  const appEl = new TabFakeEl('div');
  const playerSeekEl = new TabFakeEl('input');
  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    getElementById: (id) => (id === 'app' ? appEl : id === 'player-seek' ? playerSeekEl : null),
    createElement: (tag) => new TabFakeEl(tag),
    addEventListener: (name, fn) => {
      if (!docListeners.has(name)) docListeners.set(name, new Set());
      docListeners.get(name).add(fn);
    },
    removeEventListener: (name, fn) => docListeners.get(name)?.delete(fn),
    emitCapture: (name) => {
      for (const fn of [...(docListeners.get(name) || [])]) fn(new Event(name));
    },
  };
  const win = fakeResizeObserverWin(fakeMotion(false));
  const clock = createPlayClock({ now: () => 0 });
  const seeks = [];
  const state = {
    mode: NOW_PLAYING_MODE,
    item,
    playing,
    position: playbackPosition,
    settings: { ...settings },
  };
  const host = new TabFakeEl('main');
  const view = mountNowPlaying(host, {
    doc,
    win,
    subscribe: bus.subscribe,
    getCurrentItem: () => state.item,
    getPlaybackPosition: () => state.position,
    seekToPosition: (seconds) => {
      seeks.push(seconds);
      if (state.position) state.position = { ...state.position, position: seconds };
      return true;
    },
    getNowPlaying: () => null,
    isPlaying: () => state.playing,
    isAdvancing: () => state.playing,
    isSilent: () => false,
    getSettings: () => state.settings,
    getMode: () => state.mode,
    saveSettings: (partial) => {
      Object.assign(state.settings, partial);
      bus.emit('settings-change', state.settings);
    },
    isFavorite: () => false,
    getFavorites: () => [],
    addFavorite: () => {},
    removeFavorite: () => {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ namesOf: () => [] }),
    signal: { subscribe: () => () => {} },
    starred: { starredFor: () => null, onChange: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, setAppearance() {}, destroy() {} }),
    playClock: clock,
    loadImage: () => Promise.resolve(),
    resolveArtwork: () => Promise.resolve(),
    customSourceFor: () => '',
    onStationImagesChange: () => () => {},
    getComputerLibrary: () => ({ artGeneration: 0 }),
    subscribeComputerLibrary: () => () => {},
    getBrowserState: () => null,
    isBrowserLeadingBar: () => false,
    fetchBrowserState: () => Promise.resolve(null),
    subscribeBrowserState: () => () => {},
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    playedStream: () => null,
    bestStream: () => null,
    fetchWikipedia: () => Promise.resolve(null),
    attachBackdrop: () => () => {},
    listBookBookmarks: () => [],
    onBookBookmarksChange: () => () => {},
    readBookResumeByKey: () => null,
    ...extraDeps,
  });
  return {
    view, appEl, playerSeekEl, doc, docListeners, win, bus, state, seeks,
    docListenerCount: () => [...docListeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

test('nowPlayingWideWaveform and nowPlayingShowSurprise default to false and persist in extraSettings only', async (t) => {
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    cancelScheduledProfileHandoff();
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });

  await initState();
  assert.equal(getState().settings.nowPlayingWideWaveform, false);
  assert.equal(getState().settings.nowPlayingShowSurprise, false);

  saveSettings({ nowPlayingWideWaveform: true, nowPlayingShowSurprise: true });
  assert.equal(getState().settings.nowPlayingWideWaveform, true);
  assert.equal(getState().settings.nowPlayingShowSurprise, true);

  const legacy = JSON.parse(storage.getItem(STORAGE_KEYS.settings) || '{}');
  const extra = JSON.parse(storage.getItem(EXTRA_SETTINGS_STORAGE_KEY) || '{}');
  assert.equal(Object.hasOwn(legacy, 'nowPlayingWideWaveform'), false);
  assert.equal(Object.hasOwn(legacy, 'nowPlayingShowSurprise'), false);
  assert.equal(extra.nowPlayingWideWaveform, true);
  assert.equal(extra.nowPlayingShowSurprise, true);

  await initState();
  assert.equal(getState().settings.nowPlayingWideWaveform, true);
  assert.equal(getState().settings.nowPlayingShowSurprise, true);

  await clearCache();
  assert.equal(getState().settings.nowPlayingWideWaveform, false);
  assert.equal(getState().settings.nowPlayingShowSurprise, false);
});

test('floating chapter hover card renders chapter badge, title, time range, duration, snap highlight, clamping, and compact pill', (t) => {
  assert.equal(formatChapterLength(373), '6m 13s');
  assert.equal(formatChapterLength(3900), '1h 05m');
  assert.equal(formatChapterLength(42), '42s');

  const doc = fakeCardDoc();
  const container = doc.createElement('div');
  container.getBoundingClientRect = () => ({ left: 0, width: 400, height: 40 });
  const { canvas } = makeRichCanvas(400, 40);
  const seek = new FakeElement('', 'input');
  seek.parentElement = container;
  seek.getBoundingClientRect = () => ({ left: 0, width: 400, height: 40 });
  const hoverCard = doc.createElement('div');
  hoverCard.className = 'waveform-hover-card';
  hoverCard.offsetParent = container;
  hoverCard.offsetWidth = 180;
  container.appendChild(hoverCard);

  const wf = createPlayerWaveform({ canvas, seek, hoverCard, wide: true, doc, win: { innerWidth: 1000 } });
  t.after(() => wf.destroy());

  // Chaptered audiobook (duration 1000s, 3 chapters).
  wf.setItem({
    id: 'computer:book-1',
    source: 'computer',
    _extra: {
      computer: {
        chapters: [
          { start: 0, title: 'Opening' },
          { start: 300, title: 'Chapter 2' },
          { start: 600, title: 'The Long Road' },
        ],
      },
    },
  });
  wf.setState({ enabled: true, position: 50, total: 1000 });
  assert.equal(hoverCard.hidden, true);

  // Hover snapped to chapter 3 start (600s -> 60% of 400px = 240px; hover at 243px snaps).
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 243, shiftKey: false }));
  assert.equal(hoverCard.hidden, false);
  assert.equal(hoverCard.classList.contains('is-chapter'), true);
  assert.equal(hoverCard.dataset.snapped, 'true');
  assert.equal(findByClass(hoverCard, 'waveform-hover-chapter').textContent, 'Chapter 3 of 3');
  assert.equal(findByClass(hoverCard, 'waveform-hover-chapter').classList.contains('is-snapped'), true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-time').textContent, '10:00');
  assert.equal(findByClass(hoverCard, 'waveform-hover-title').hidden, false);
  assert.equal(findByClass(hoverCard, 'waveform-hover-title').textContent, 'The Long Road');
  assert.equal(findByClass(hoverCard, 'waveform-hover-range').textContent, '10:00 - 16:40 (6m 40s)');

  // Hover inside chapter 2 whose title is generic "Chapter 2" -> hides duplicate title line.
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 180, shiftKey: false }));
  assert.equal(findByClass(hoverCard, 'waveform-hover-chapter').textContent, 'Chapter 2 of 3');
  assert.equal(findByClass(hoverCard, 'waveform-hover-chapter').classList.contains('is-snapped'), false);
  assert.equal(findByClass(hoverCard, 'waveform-hover-title').hidden, true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-range').textContent, '5:00 - 10:00 (5m 00s)');

  // Clamping near far-left (8px viewport margin -> 90 + 8 = 98px) and far-right (4px container margin -> 400 - 94 = 306px).
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 5, shiftKey: true }));
  assert.equal(hoverCard.style.left, '98px');
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 398, shiftKey: true }));
  assert.equal(hoverCard.style.left, '306px');

  // Pointer leave hides card cleanly.
  seek.dispatchEvent(new Event('pointerleave'));
  assert.equal(hoverCard.hidden, true);

  // Non-chaptered track renders compact timestamp pill.
  wf.setItem({ id: 'internet-archive:song-1', source: 'internet-archive', delivery: 'on-demand' });
  wf.setState({ enabled: true, position: 30, total: 223 });
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 200, shiftKey: false }));
  assert.equal(hoverCard.hidden, false);
  assert.equal(hoverCard.classList.contains('is-compact'), true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-chapter').hidden, true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-title').hidden, true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-range').hidden, true);
  assert.equal(findByClass(hoverCard, 'waveform-hover-time').textContent, '1:51 / 3:43');

  // mouseleave also hides cleanly.
  seek.dispatchEvent(new Event('mouseleave'));
  assert.equal(hoverCard.hidden, true);
});

test('bottom player bar auto-binds to .waveform-hover-card on seek.parentElement', (t) => {
  const doc = fakeCardDoc();
  const progress = doc.createElement('div');
  progress.getBoundingClientRect = () => ({ left: 100, width: 300, height: 32 });
  const card = doc.createElement('div');
  card.className = 'waveform-hover-card';
  card.hidden = true;
  progress.appendChild(card);
  progress.querySelector = (sel) => (sel === '.waveform-hover-card' ? card : null);

  const { canvas } = makeRichCanvas(240, 32);
  const seek = new FakeElement('', 'input');
  seek.parentElement = progress;
  seek.getBoundingClientRect = () => ({ left: 140, width: 200, height: 32 });

  const wf = createPlayerWaveform({ canvas, seek, doc, win: { innerWidth: 1000 } });
  t.after(() => wf.destroy());

  wf.setItem({
    id: 'computer:bar-book',
    source: 'computer',
    _extra: { computer: { chapters: [{ start: 0, title: 'Intro' }, { start: 100, title: 'Chapter Two: Dawn' }] } },
  });
  wf.setState({ enabled: true, position: 10, total: 200 });

  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 240, shiftKey: false }));
  assert.equal(card.hidden, false);
  assert.equal(findByClass(card, 'waveform-hover-chapter').textContent, 'Chapter 2 of 2');
  assert.equal(findByClass(card, 'waveform-hover-title').textContent, 'Chapter Two: Dawn');
  assert.equal(findByClass(card, 'waveform-hover-range').textContent, '1:40 - 3:20 (1m 40s)');
  seek.dispatchEvent(new Event('pointerleave'));
  assert.equal(card.hidden, true);
});

test('wide waveform scales bar count up to 360 on ultrawide canvases and draws diamond chapter markers', (t) => {
  const { canvas, fills, polygons } = makeRichCanvas(2500, 40);
  const seek = new FakeElement('', 'input');
  seek.getBoundingClientRect = () => ({ left: 0, width: 2500, height: 40 });
  const palette = { '--accent': 'played', '--accent-strong': 'strong', '--slider-track': 'unplayed' };
  const win = { getComputedStyle: () => ({ getPropertyValue: (k) => palette[k] }) };
  const wf = createPlayerWaveform({ canvas, seek, wide: true, win });
  t.after(() => wf.destroy());

  wf.setItem({
    id: 'computer:wide-book',
    source: 'computer',
    _extra: { computer: { chapters: [{ start: 0, title: 'Ch 1' }, { start: 120, title: 'Ch 2' }] } },
  });
  wf.setState({ enabled: true, position: 60, total: 240 });

  // Resampled bars capped cleanly at 360 across 2500px (bar width > 2, not chunky blocks).
  const bars = fills.filter((f) => f.w > 2.5 && f.h >= 3);
  assert.equal(bars.length, 360);
  assert.equal(polygons.length, 2, 'two chapter diamond caps drawn');

  // Hovering chapter 2 highlights its diamond cap in accent-strong.
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 1250, shiftKey: false }));
  assert.equal(polygons[1].color, 'strong');
  assert.equal(polygons[1].alpha, 1);
});

test('Now Playing hides Surprise me by default, toggles it via Options, and clears nowPlayingSurprise when turned off', (t) => {
  const h = nowPlayingHarness({
    item: { id: 'radio-browser:1', title: 'Jazz FM', source: 'radio-browser', type: 'radio', delivery: 'live' },
    settings: {},
  });
  t.after(() => h.view.destroy());
  const { surpriseBar, surpriseToggle, options } = h.view.parts;

  assert.equal(surpriseBar.hidden, true, 'Surprise bar is hidden by default');
  assert.equal(options.showSurpriseSwitch.checked, false);

  // Enable Surprise me via Options.
  options.showSurpriseSwitch.checked = true;
  options.showSurpriseSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingShowSurprise, true);
  assert.equal(surpriseBar.hidden, false);

  // Turn Surprise me active.
  surpriseToggle.checked = true;
  surpriseToggle.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingSurprise, true);

  // Turning Surprise me OFF also disables nowPlayingSurprise so it never runs invisibly.
  options.showSurpriseSwitch.checked = false;
  options.showSurpriseSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingShowSurprise, false);
  assert.equal(h.state.settings.nowPlayingSurprise, false);
  assert.equal(surpriseBar.hidden, true);
  assert.equal(surpriseToggle.checked, false);
});

test('Now Playing full-width waveform shows only when toggle ON + finite media, deduplicates bottom bar, scrubs with chapter snap, and cleans up on unmount', (t) => {
  const book = makeComputerItem({
    id: 'book-wide',
    kind: 'audio',
    ext: 'm4b',
    title: 'Dune',
    duration: 600,
    chapters: [{ start: 0, title: 'Caladan' }, { start: 300, title: 'Arrakis' }],
  });
  const radio = { id: 'radio-browser:live', title: 'Live FM', source: 'radio-browser', type: 'radio', delivery: 'live' };
  const tv = { id: 'iptv-org:tv', title: 'Live TV', source: 'iptv-org', type: 'tv', delivery: 'live' };

  const h = nowPlayingHarness({
    item: book,
    playing: true,
    playbackPosition: { itemId: book.id, position: 60, duration: 600 },
    settings: {},
  });
  const { wideWaveformBar, wfSeek, wfCurrent, wfDuration, options, part } = h.view.parts;

  // Toggle OFF by default -> hidden and app attribute unset.
  assert.equal(options.wideWaveformSwitch.checked, false);
  assert.equal(options.wideWaveformSwitch.getAttribute('title'), NOW_PLAYING_OPTIONS_TEXT.wideWaveformDesc);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);

  // Toggle ON -> visible for finite audiobook, sets #app[data-wide-waveform="true"].
  options.wideWaveformSwitch.checked = true;
  options.wideWaveformSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingWideWaveform, true);
  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');
  assert.equal(wfCurrent.textContent, '1:00');
  assert.equal(wfDuration.textContent, '10:00');
  assert.equal(wfSeek.disabled, false);
  assert.equal(wfDuration.tagName, 'BUTTON');
  assert.equal(wfDuration.getAttribute('type'), 'button');
  assert.match(part.textContent, /Chapter 1 of 2.*Caladan/);

  wfDuration.dispatchEvent(new Event('click'));
  assert.equal(wfDuration.textContent, '-9:00');
  assert.equal(wfDuration.getAttribute('aria-pressed'), 'true');
  assert.equal(wfDuration.title, 'Show total duration');

  // Scrubbing near chapter 2 (300s / 600s = 50% of 640px = 320px; pointer at 324px snaps to 300s).
  wfSeek.dispatchEvent(Object.assign(new Event('pointerdown'), {
    button: 0, isPrimary: true, clientX: 324, pointerId: 1, shiftKey: false,
  }));
  assert.equal(h.seeks.at(-1), 300);
  assert.equal(wfCurrent.textContent, '5:00');
  assert.equal(wfDuration.textContent, '-5:00');
  assert.match(part.textContent, /Chapter 2 of 2.*Arrakis/);
  wfDuration.dispatchEvent(new Event('click'));
  assert.equal(wfDuration.textContent, '10:00');
  wfSeek.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 1 }));

  // Shift disables snap for free scrubbing.
  wfSeek.dispatchEvent(Object.assign(new Event('pointerdown'), {
    button: 0, isPrimary: true, clientX: 324, pointerId: 2, shiftKey: true,
  }));
  assert.ok(Math.abs(h.seeks.at(-1) - (324 / 640) * 600) < 0.01);
  wfSeek.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 2 }));

  // Live media capture event updates readout.
  h.state.position = { itemId: book.id, position: 325, duration: 600 };
  h.doc.emitCapture('timeupdate');
  assert.equal(wfCurrent.textContent, '5:25');
  assert.match(part.textContent, /Chapter 2 of 2.*Arrakis/);

  // Switching to live Radio hides wide waveform and clears #app[data-wide-waveform].
  h.state.item = radio;
  h.state.position = { itemId: radio.id, position: 10, duration: 0 };
  h.bus.emit('current-item', radio);
  assert.equal(wfDuration.disabled, true);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);

  // Live TV stays hidden.
  h.state.item = tv;
  h.state.position = { itemId: tv.id, position: 10, duration: 60 };
  h.bus.emit('current-item', tv);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);

  // Back to finite audiobook -> visible again.
  h.state.item = book;
  h.state.position = { itemId: book.id, position: 90, duration: 600 };
  h.bus.emit('current-item', book);
  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');

  // Unmounting Now Playing clears #app[data-wide-waveform] and every listener/observer.
  h.view.destroy();
  assert.equal(h.appEl.dataset.wideWaveform, undefined);
  assert.equal(h.docListenerCount(), 0);
  assert.equal(h.view.root.listenerTotal(), 0);
  assert.ok(h.win.observers.every((observer) => observer.disconnected));
});

test('switching finite tracks keeps wide waveform and #app[data-wide-waveform] steady without collapsing during metadata load', (t) => {
  const trackA = makeComputerItem({ id: 'track-a', kind: 'audio', ext: 'mp3', title: 'Track A', duration: 240 });
  const trackB = makeComputerItem({ id: 'track-b', kind: 'audio', ext: 'mp3', title: 'Track B', duration: 315 });
  const trackC = makeComputerItem({ id: 'track-c', kind: 'audio', ext: 'flac', title: 'Track C', duration: 0 });
  const podcast = {
    id: 'gpodder:ep-1',
    title: 'Episode 1',
    source: 'gpodder',
    type: 'podcast',
    delivery: 'on-demand',
  };
  const radio = { id: 'radio-browser:live-2', title: 'Live FM', source: 'radio-browser', type: 'radio', delivery: 'live' };
  const tv = { id: 'iptv-org:tv-2', title: 'Live TV', source: 'iptv-org', type: 'tv', delivery: 'live' };

  const h = nowPlayingHarness({
    item: trackA,
    playing: true,
    playbackPosition: { itemId: trackA.id, position: 80, duration: 240 },
    settings: { nowPlayingWideWaveform: true },
  });
  t.after(() => h.view.destroy());
  const { wideWaveformBar, wfSeek, wfCurrent, wfDuration } = h.view.parts;

  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');
  assert.equal(wfCurrent.textContent, '1:20');
  assert.equal(wfDuration.textContent, '4:00');

  // Track every write to wideWaveformBar.hidden and appEl.dataset.wideWaveform across switches.
  let hiddenCollapsed = false;
  let hiddenValue = wideWaveformBar.hidden;
  Object.defineProperty(wideWaveformBar, 'hidden', {
    configurable: true,
    get: () => hiddenValue,
    set: (v) => {
      hiddenValue = Boolean(v);
      if (hiddenValue) hiddenCollapsed = true;
    },
  });
  let wideAttrCleared = false;
  let wideAttrValue = h.appEl.dataset.wideWaveform;
  Object.defineProperty(h.appEl.dataset, 'wideWaveform', {
    configurable: true,
    enumerable: true,
    get: () => wideAttrValue,
    set: (v) => { wideAttrValue = v; },
  });
  const origDataset = h.appEl.dataset;
  h.appEl.dataset = new Proxy(origDataset, {
    deleteProperty(target, prop) {
      if (prop === 'wideWaveform') {
        wideAttrCleared = true;
        wideAttrValue = undefined;
        return true;
      }
      return Reflect.deleteProperty(target, prop);
    },
    has(target, prop) {
      if (prop === 'wideWaveform') return wideAttrValue !== undefined;
      return Reflect.has(target, prop);
    },
  });

  // Begin an active scrub on Track A, then press Next (>) while playback position is null and #player-seek briefly has is-live.
  wfSeek.dispatchEvent(Object.assign(new Event('pointerdown'), {
    button: 0, isPrimary: true, clientX: 320, pointerId: 11, shiftKey: true,
  }));
  h.playerSeekEl.classList.add('is-live');
  h.state.item = trackB;
  h.state.position = null;
  h.bus.emit('current-item', trackB);
  h.bus.emit('playing-change', false);

  assert.equal(hiddenCollapsed, false, 'wide waveform bar must never collapse during Track A -> Track B switch');
  assert.equal(wideAttrCleared, false, '#app[data-wide-waveform] must never clear during Track A -> Track B switch');
  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');
  assert.equal(wfSeek.disabled, false, 'known Computer duration keeps scrubbing ready immediately');
  assert.equal(wfCurrent.textContent, '0:00');
  assert.equal(wfDuration.textContent, '5:15');
  assert.equal(wfSeek.value, '0', 'scrub position resets cleanly for new track');

  // Switch to an un-probed Computer file (duration: 0) with position null, then duration: 0, then loadedmetadata.
  h.state.item = trackC;
  h.state.position = null;
  h.bus.emit('current-item', trackC);
  assert.equal(hiddenCollapsed, false);
  assert.equal(wideAttrCleared, false);
  assert.equal(wfSeek.disabled, true);
  assert.equal(wfCurrent.textContent, '0:00');
  assert.equal(wfDuration.textContent, '--:--');

  h.state.position = { itemId: trackC.id, position: 0, duration: 0 };
  h.doc.emitCapture('durationchange');
  assert.equal(hiddenCollapsed, false);
  assert.equal(wideAttrCleared, false);
  assert.equal(wfSeek.disabled, true);

  h.state.position = { itemId: trackC.id, position: 3, duration: 180 };
  h.doc.emitCapture('loadedmetadata');
  assert.equal(wfSeek.disabled, false);
  assert.equal(wfCurrent.textContent, '0:03');
  assert.equal(wfDuration.textContent, '3:00');

  // Switch to a remote on-demand podcast before metadata loads (null position, stale is-live, duration: 0).
  h.state.item = podcast;
  h.state.position = null;
  h.bus.emit('current-item', podcast);
  assert.equal(hiddenCollapsed, false, 'remote on-demand switch keeps wide waveform steady');
  assert.equal(wideAttrCleared, false, 'remote on-demand switch keeps #app[data-wide-waveform] steady');
  assert.equal(wfSeek.disabled, true);
  assert.equal(wfCurrent.textContent, '0:00');
  assert.equal(wfDuration.textContent, '--:--');

  h.playerSeekEl.classList.remove('is-live');
  h.state.position = { itemId: podcast.id, position: 12, duration: 1200 };
  h.doc.emitCapture('loadedmetadata');
  assert.equal(wfSeek.disabled, false);
  assert.equal(wfCurrent.textContent, '0:12');
  assert.equal(wfDuration.textContent, '20:00');

  // Switching to live Radio immediately hides wide waveform and clears #app[data-wide-waveform].
  h.state.item = radio;
  h.state.position = { itemId: radio.id, position: 0, duration: 0 };
  h.bus.emit('current-item', radio);
  assert.equal(wfDuration.disabled, true);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);

  // Back to Track A, then live TV -> immediately hides.
  h.state.item = trackA;
  h.state.position = { itemId: trackA.id, position: 10, duration: 240 };
  h.bus.emit('current-item', trackA);
  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');

  h.state.item = tv;
  h.state.position = { itemId: tv.id, position: 5, duration: 60 };
  h.bus.emit('current-item', tv);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);

  // Back to Track B, then Stop (item = null) -> immediately hides.
  h.state.item = trackB;
  h.state.position = { itemId: trackB.id, position: 5, duration: 315 };
  h.bus.emit('current-item', trackB);
  assert.equal(wideWaveformBar.hidden, false);
  assert.equal(h.appEl.dataset.wideWaveform, 'true');

  h.state.item = null;
  h.state.position = null;
  h.bus.emit('current-item', null);
  assert.equal(wideWaveformBar.hidden, true);
  assert.equal(h.appEl.dataset.wideWaveform, undefined);
});

test('floating hover card portals to document.body in fixed viewport coordinates above #video-dock and cleans up on destroy', (t) => {
  const wireDomNode = (el) => {
    el.appendChild = (node) => {
      if (node.parentElement && node.parentElement !== el) node.parentElement.removeChild?.(node);
      if (!el.children.includes(node)) el.children.push(node);
      node.parentElement = el;
      return node;
    };
    el.removeChild = (node) => {
      const idx = el.children.indexOf(node);
      if (idx >= 0) el.children.splice(idx, 1);
      if (node.parentElement === el) node.parentElement = null;
      return node;
    };
    el.replaceChildren = (...nodes) => {
      el.children = [];
      for (const node of nodes) el.appendChild(node);
    };
    return el;
  };
  const body = wireDomNode(new FakeElement('', 'body'));
  const doc = {
    body,
    createElement: (tag) => {
      const el = wireDomNode(new FakeElement('', tag));
      el.className = '';
      return el;
    },
  };
  const container = doc.createElement('div');
  const { canvas } = makeRichCanvas(800, 40);
  const seek = new FakeElement('', 'input');
  seek.parentElement = container;
  seek.getBoundingClientRect = () => ({ left: 60, top: 610, width: 800, height: 40 });
  const hoverCard = doc.createElement('div');
  hoverCard.className = 'waveform-hover-card';
  hoverCard.offsetWidth = 200;
  container.appendChild(hoverCard);

  const wf = createPlayerWaveform({
    canvas, seek, hoverCard, wide: true, doc,
    win: { innerWidth: 1000, innerHeight: 720 },
  });
  t.after(() => wf.destroy());

  // Portaled out of .np-root / container directly onto doc.body so it sits above #video-dock.
  assert.equal(hoverCard.parentElement, body);
  assert.equal(body.children.includes(hoverCard), true);
  assert.equal(container.children.includes(hoverCard), false);
  assert.equal(hoverCard.classList.contains('is-fixed'), true);

  wf.setItem({
    id: 'computer:film-1',
    source: 'computer',
    _extra: {
      computer: {
        chapters: [{ start: 0, title: 'Opening' }, { start: 300, title: 'Act II' }],
      },
    },
  });
  wf.setState({ enabled: true, position: 20, total: 600 });

  // Hover midpoint (60 + 400 = 460px); bottom is 720 - 610 + 10 = 120px.
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 460, shiftKey: false }));
  assert.equal(hoverCard.hidden, false);
  assert.equal(hoverCard.style.position, 'fixed');
  assert.equal(hoverCard.style.left, '460px');
  assert.equal(hoverCard.style.bottom, '120px');

  // Viewport edge clamping: 200px card with 8px margin clamps left to 108px and right to 892px.
  seek.getBoundingClientRect = () => ({ left: 10, top: 610, width: 800, height: 40 });
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 12, shiftKey: true }));
  assert.equal(hoverCard.style.left, '108px');
  seek.getBoundingClientRect = () => ({ left: 160, top: 610, width: 820, height: 40 });
  seek.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 970, shiftKey: true }));
  assert.equal(hoverCard.style.left, '892px');

  // Destroy removes portaled card cleanly from doc.body.
  wf.destroy();
  assert.equal(body.children.includes(hoverCard), false);
  assert.equal(hoverCard.hidden, true);
  assert.equal(hoverCard.classList.contains('is-fixed'), false);
});

test('wide waveform CSS and HTML link preserve hygiene, full-width stability, video dock clearance, and hover card z-index', async () => {
  const html = await read('src/index.html');
  assert.equal(html.includes('\r\n'), true, 'src/index.html uses CRLF line endings');
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\/wide-waveform\.css" \/>/);

  const css = await read('src/styles/wide-waveform.css');
  assert.equal(css.includes('\r\n'), true, 'wide-waveform.css uses CRLF');
  assert.doesNotMatch(css, /[^\x00-\x7F]/, 'wide-waveform.css is ASCII-only');
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.match(css, /#app\[data-wide-waveform="true"\][^{]*\.player-progress > :is\(#player-time, #player-waveform, #player-seek, #player-dur, \.waveform-hover-card\)/);
  // Wide waveform preserves player-bar-fit [data-measuring] and [data-fit="stack"] grid rules.
  assert.match(css, /#app\[data-wide-waveform="true"\] \.player-bar:not\(\.is-capture-only\):not\(\[data-measuring\]\):not\(\[data-fit="stack"\]\) \{\s*grid-template-columns: minmax\(var\(--player-meta-min\), 1fr\) auto auto auto auto;\s*\}/);
  assert.match(css, /#app\[data-wide-waveform="true"\] #player-bar\[data-measuring\]:is\(\[data-fit="time"\], \[data-fit="record"\], \[data-fit="eq"\]\)/);
  // Wide waveform NEVER shrinks horizontally under #app.has-video.
  assert.doesNotMatch(css, /#app\.has-video\s+\.np-wide-waveform/);
  assert.match(css, /\.np-wide-waveform \{[^}]*margin-bottom: 0;/);
  // #video-dock lifts vertically above .np-wide-waveform via --player-h (normal, stacked, and collapsed bar).
  assert.match(css, /#app\[data-wide-waveform="true"\] #video-dock:not\(:fullscreen\) \{[^}]*bottom: calc\(var\(--player-h\) \+ var\(--wide-waveform-dock-offset\) \+ var\(--video-gap\)\);/);
  // Hover card renders above #video-dock (z-index: 20) in fixed viewport layer.
  const baseCss = await readCss('src/styles/base.css');
  const dockZ = Number(baseCss.match(/\.video-dock \{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  const cardZ = Number(css.match(/\.waveform-hover-card \{[^}]*z-index:\s*(\d+)/)?.[1] || 0);
  assert.ok(cardZ > dockZ, `hover card z-index (${cardZ}) must exceed #video-dock z-index (${dockZ})`);
  assert.match(css, /\.waveform-hover-card\.is-fixed \{[^}]*position: fixed;/);
  assert.equal(NOW_PLAYING_OPTIONS_TEXT.wideWaveform, 'Wide waveform');
  assert.equal(NOW_PLAYING_OPTIONS_TEXT.showSurprise, 'Surprise me');
});

for (const kind of ['audio', 'video']) test(`wide HTML5 ${kind} waveform previews drag and stops short of the end`, (t) => {
  const track = makeComputerItem({ id: 'edge-track', kind, ext: kind === 'video' ? 'mp4' : 'mp3', title: 'Edge', duration: 180 });
  const scrubs = [];
  const h = nowPlayingHarness({
    item: track,
    playing: true,
    playbackPosition: { itemId: track.id, position: 30, duration: 180 },
    settings: { nowPlayingWideWaveform: true },
    deps: {
      beginSeekScrub: () => scrubs.push('begin'),
      endSeekScrub: () => scrubs.push('end'),
    },
  });
  t.after(() => h.view.destroy());
  const { wfSeek, wfCurrent } = h.view.parts;
  const pointer = (type, clientX, pointerId = 5) => wfSeek.dispatchEvent(Object.assign(new Event(type), {
    button: 0, isPrimary: true, clientX, pointerId, shiftKey: true,
  }));
  const listeners = h.docListenerCount();

  // A click on the right edge lands one second short of the end.
  pointer('pointerdown', 640);
  assert.deepEqual(h.seeks, [179]);
  assert.deepEqual(scrubs, ['begin']);
  pointer('pointerup', 640);
  assert.deepEqual(h.seeks, [179], 'a click is one seek');
  assert.deepEqual(scrubs, ['begin', 'end']);

  // A drag past the edge previews without seeking, then seeks once on release.
  pointer('pointerdown', 320, 6);
  assert.deepEqual(h.seeks, [179, 90]);
  for (const x of [400, 600, 639, 700, 900]) pointer('pointermove', x, 6);
  assert.deepEqual(h.seeks, [179, 90], 'moves do not seek the playing file');
  assert.equal(Number(wfSeek.value), 179);
  assert.equal(wfCurrent.textContent, '2:59');
  assert.equal(h.docListenerCount(), listeners + 2, 'a release outside the bar is watched');
  pointer('pointerup', 900, 6);
  assert.deepEqual(h.seeks, [179, 90, 179], 'one real seek on release, short of the end');
  assert.equal(h.docListenerCount(), listeners);
  assert.deepEqual(scrubs, ['begin', 'end', 'begin', 'end']);

  // A cancelled drag keeps the press position and still ends the scrub.
  pointer('pointerdown', 160, 7);
  pointer('pointermove', 900, 7);
  pointer('pointercancel', 900, 7);
  assert.deepEqual(h.seeks, [179, 90, 179, 45]);
  assert.equal(scrubs.at(-1), 'end');

  pointer('pointerdown', 320, 7);
  pointer('pointermove', 80, 7);
  assert.equal(Number(wfSeek.value), 22.5);
  h.state.position = { itemId: track.id, position: 91, duration: 180 };
  h.doc.emitCapture('timeupdate');
  assert.equal(Number(wfSeek.value), 22.5);
  pointer('blur', 80, 7);
  assert.deepEqual(h.seeks, [179, 90, 179, 45, 90]);
  assert.equal(Number(wfSeek.value), 91);

  // A track change mid-drag drops the drag without seeking the new track.
  pointer('pointerdown', 320, 8);
  pointer('pointermove', 900, 8);
  const next = makeComputerItem({ id: 'edge-next', kind: 'audio', ext: 'mp3', title: 'Next', duration: 200 });
  h.state.item = next;
  h.state.position = { itemId: next.id, position: 0, duration: 200 };
  h.bus.emit('current-item', next);
  pointer('pointerup', 900, 8);
  assert.deepEqual(h.seeks, [179, 90, 179, 45, 90, 90]);
  assert.equal(scrubs.filter((s) => s === 'begin').length, scrubs.filter((s) => s === 'end').length);

  // An unrelated second pointer lifting mid-drag does not abort the active drag,
  // and destroying the view mid-drag cleans up document listeners and ends the scrub.
  pointer('pointerdown', 320, 9);
  pointer('pointermove', 640, 9);
  pointer('pointerup', 100, 99);
  assert.equal(h.docListenerCount(), listeners + 2, 'unrelated pointerup leaves active drag intact');
  h.view.destroy();
  assert.equal(h.docListenerCount(), 0, 'destroy cleans up active drag and view listeners');
  assert.equal(scrubs.filter((s) => s === 'begin').length, scrubs.filter((s) => s === 'end').length, 'destroy balances begin/end scrub');
});

test('wide MPV scrubbing shares the clock preference and sends one seek only on release', async t => {
  const item = makeComputerItem({
    id: 'e'.repeat(24), kind: 'video', ext: 'mkv', title: 'Movie', duration: 600,
    chapters: [{ start: 0, title: 'Opening' }, { start: 300, title: 'Act II' }],
  });
  const seeks = [];
  const position = () => ({ itemId: item.id, ...getMpvSnapshot() });
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const body = options.body && JSON.parse(options.body);
    if (body?.action === 'seek') seeks.push(body.seconds);
    const data = url === '/api/v1/session' ? { token: 'test' } : { position: 60, duration: 600 };
    return Response.json({ ok: true, data });
  });
  t.after(() => {
    resetMpvPlaybackForTests();
    resetMpvClientForTests();
    resetControlSession();
  });
  assert.equal(await beginMpvPlayback({ payload: { item_id: item._extra.computer.id } }), 'started');
  const h = nowPlayingHarness({
    item, settings: { nowPlayingWideWaveform: true }, deps: { getPlaybackPosition: position },
  });
  t.after(() => h.view.destroy());
  const bar = new FakeElement('player-dur', 'button');
  const refresh = () => updateDuration(bar, 600, position().position);
  t.after(bindDurationToggle(bar, refresh));
  refresh();
  const { wfSeek, wfCurrent, wfDuration, part } = h.view.parts;
  assert.match(part.textContent, /Chapter 1 of 2.*Opening/);
  bar.dispatchEvent(new Event('click'));
  assert.equal(wfDuration.textContent, '-9:00');
  const bottomScrub = {};
  noteMpvScrub(330, bottomScrub);
  assert.equal(wfDuration.textContent, '-4:30');
  assert.match(part.textContent, /Chapter 2 of 2.*Act II/);
  endMpvScrub(true, bottomScrub);
  assert.equal(wfDuration.textContent, '-9:00');
  assert.match(part.textContent, /Chapter 1 of 2.*Opening/);
  const pointer = (type, clientX) => wfSeek.dispatchEvent(Object.assign(new Event(type), {
    button: 0, pointerId: 3, clientX, clientY: 100,
  }));
  pointer('pointerdown', 160);
  pointer('pointermove', 325);
  assert.equal(wfCurrent.textContent, '5:00');
  assert.equal(wfDuration.textContent, '-5:00');
  assert.match(part.textContent, /Chapter 2 of 2.*Act II/);
  await new Promise(setImmediate);
  assert.deepEqual(seeks, []);
  h.doc.emitCapture('pointerup');
  pointer('lostpointercapture', 325);
  pointer('change', 325);
  await new Promise(setImmediate);
  assert.deepEqual(seeks, [300]);
  assert.deepEqual(h.seeks, []);
  pointer('pointerdown', 40);
  pointer('pointercancel', 40);
  pointer('pointerdown', 40);
  pointer('pointermove', 20);
  pointer('lostpointercapture', 20);
  pointer('pointerdown', 40);
  pointer('blur', 40);
  await new Promise(setImmediate);
  assert.deepEqual(seeks, [300]);
  assert.equal(wfDuration.textContent, '-5:00');
  wfDuration.dispatchEvent(new Event('click'));
  assert.equal(bar.textContent, '10:00');
  assert.equal(bar.getAttribute('aria-pressed'), 'false');
});
