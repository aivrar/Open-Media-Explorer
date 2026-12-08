import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  DEFAULT_VISUALIZER_TOAST_DURATION, DEFAULT_VISUALIZER_TOAST_MODE, DEFAULT_VISUALIZER_TOAST_POSITION,
  DEFAULT_VISUALIZER_TOAST_STYLE, DEFAULT_VISUALIZER_TOAST_TIMING, VISUALIZER_TOAST_DURATIONS, VISUALIZER_TOAST_MODES,
  VISUALIZER_TOAST_POSITIONS, VISUALIZER_TOAST_STYLES, VISUALIZER_TOAST_TIMINGS, normalizeVisualizerExtras,
  normalizeVisualizerToastDuration, normalizeVisualizerToastMode, normalizeVisualizerToastPosition,
  normalizeVisualizerToastStyle, normalizeVisualizerToastTiming,
} from '../src/lib/visualizer-settings.js';
import {
  TOAST_BG_ALPHA, TOAST_DURATION_CHOICES, TOAST_ENTER_WAIT_MS, TOAST_EXIT_GRACE_MS, TOAST_GLASS_RGB, TOAST_ICY_DEBOUNCE_MS,
  TOAST_MIN_CONTRAST, TOAST_MODE_CHOICES, TOAST_POSITION_CHOICES, TOAST_STYLE_CHOICES, TOAST_SUBTITLE_RGB, TOAST_TEXT,
  TOAST_TIMING_CHOICES, TOAST_TINT_CACHE_MAX, TOAST_TITLE_RGB, blendOver, contrastRatio, createBoundaryWatch,
  createIcyDebouncer, createLru, createTrackToast, extractArtworkTint, pickArtworkRgb, tintFromRgb, trackSignature,
} from '../src/visualizer/track-toast.js';
import { createHud } from '../src/visualizer/hud.js';
import { createVjControls, snapshotLayers } from '../src/visualizer/vj-controls.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { COMPILE_POLL_MS } from '../src/visualizer/scene-renderer.js';
import { SCENES } from '../src/visualizer/scenes.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle,
} from './helpers/visualizer-fakes.js';

/* Phase 2 of the show upgrade (docs/VISUALIZER_SHOW_IDEAS.md 1.5): the
   in-scene Track Toast (track-toast.js), its settings, the track bridge in
   modes/visualizer.js and its place in Stage & VJ Controls. No GPU; fake
   clocks. */

const BRITISH_RE = /colour|favourite|centre|grey|licence/i;
const DOT = ` ${String.fromCharCode(0xb7)} `;
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lines = (file) => (read(file).match(/\n/g) || []).length;
const change = (node, value) => {
  if (typeof value === 'boolean') node.checked = value;
  else node.value = value;
  node.dispatchEvent(new Event('change'));
};
const flush = () => new Promise((done) => setTimeout(done, 0));
const beatAt = (beats, beatInBar, extra = {}) => ({ live: true, confidence: 0.9, beats, beatInBar, ...extra });

const local = (id, title, subtitle = '', artworkUrl = '') => ({
  id, title, subtitle, station: '', artworkUrl, isLiveRadio: false, icyTitle: '',
});
const radio = (id, icy = '', station = 'Jazz FM', artworkUrl = '') => ({
  id, title: icy || station, subtitle: icy ? station : '', station, artworkUrl, isLiveRadio: true, icyTitle: icy,
});

/* ---------------- Settings ---------------- */

test('settings: Track Toast is off by default; the other defaults; an earlier profile sees no change', () => {
  const extras = normalizeVisualizerExtras({});
  assert.deepEqual(
    [extras.visualizerToastMode, extras.visualizerToastPosition, extras.visualizerToastTiming, extras.visualizerToastDuration,
      extras.visualizerToastStyle, extras.visualizerToastArt],
    ['off', 'bottom-left', 'musical', 6, 'cover', true],
  );
  assert.deepEqual(
    [DEFAULT_VISUALIZER_TOAST_MODE, DEFAULT_VISUALIZER_TOAST_POSITION, DEFAULT_VISUALIZER_TOAST_TIMING, DEFAULT_VISUALIZER_TOAST_DURATION,
      DEFAULT_VISUALIZER_TOAST_STYLE],
    ['off', 'bottom-left', 'musical', 6, 'cover'],
  );
  assert.deepEqual([...VISUALIZER_TOAST_MODES], ['off', 'change', 'always']);
  assert.deepEqual([...VISUALIZER_TOAST_POSITIONS], ['bottom-left', 'bottom-right', 'top-left', 'top-right']);
  assert.deepEqual([...VISUALIZER_TOAST_TIMINGS], ['musical', 'immediate']);
  assert.deepEqual([...VISUALIZER_TOAST_DURATIONS], [4, 6, 8, 12]);
  assert.deepEqual([...VISUALIZER_TOAST_STYLES], ['cover', 'glass']);
  for (const list of [VISUALIZER_TOAST_MODES, VISUALIZER_TOAST_POSITIONS, VISUALIZER_TOAST_TIMINGS, VISUALIZER_TOAST_DURATIONS, VISUALIZER_TOAST_STYLES]) {
    assert.ok(Object.isFrozen(list));
  }
  const older = normalizeSettings({ visualizerShuffle: true, visualizerFolded: ['picture'], visualizerVjKeys: false });
  assert.equal(older.visualizerToastMode, 'off', 'a profile from an earlier release: no toast until chosen');
  assert.equal(older.visualizerToastArt, true);
});

test('settings: every normalizer keeps the known values and falls back on anything else', () => {
  for (const value of VISUALIZER_TOAST_MODES) assert.equal(normalizeVisualizerToastMode(value), value);
  for (const value of ['ON', 'on', '', null, undefined, 1, true]) assert.equal(normalizeVisualizerToastMode(value), 'off');
  for (const value of VISUALIZER_TOAST_POSITIONS) assert.equal(normalizeVisualizerToastPosition(value), value);
  for (const value of ['center', 'bottom', null, 3]) assert.equal(normalizeVisualizerToastPosition(value), 'bottom-left');
  for (const value of VISUALIZER_TOAST_TIMINGS) assert.equal(normalizeVisualizerToastTiming(value), value);
  for (const value of ['beat', null, 0]) assert.equal(normalizeVisualizerToastTiming(value), 'musical');
  for (const [input, expected] of [[4, 4], ['4', 4], [6, 6], [8, 8], ['12', 12], [12, 12], [5, 6], [0, 6], [-4, 6], ['', 6],
    [null, 6], [undefined, 6], [true, 6], [false, 6], ['x', 6], [Number.NaN, 6]]) {
    assert.equal(normalizeVisualizerToastDuration(input), expected, String(input));
    assert.equal(normalizeVisualizerExtras({ visualizerToastDuration: input }).visualizerToastDuration, expected);
  }
  for (const value of VISUALIZER_TOAST_STYLES) assert.equal(normalizeVisualizerToastStyle(value), value);
  for (const value of ['tint', null]) assert.equal(normalizeVisualizerToastStyle(value), 'cover');
  for (const [input, expected] of [[false, false], [true, true], [undefined, true], [null, true], [0, true], ['false', true]]) {
    assert.equal(normalizeVisualizerExtras({ visualizerToastArt: input }).visualizerToastArt, expected, String(input));
  }
  const kept = normalizeSettings({
    visualizerToastMode: 'always', visualizerToastPosition: 'top-right', visualizerToastTiming: 'immediate',
    visualizerToastDuration: '12', visualizerToastStyle: 'glass', visualizerToastArt: false,
  });
  assert.deepEqual(
    [kept.visualizerToastMode, kept.visualizerToastPosition, kept.visualizerToastTiming, kept.visualizerToastDuration, kept.visualizerToastStyle, kept.visualizerToastArt],
    ['always', 'top-right', 'immediate', 12, 'glass', false],
  );
});

/* ---------------- The track bridge (modes/visualizer.js) ---------------- */

test('currentTrackInfo: a Computer track, live radio with and without an announced song, Browser audio, nothing', async () => {
  const { currentTrackInfo, currentArtworkUrl } = await import('../src/modes/visualizer.js');
  const { makeLiveBrowserItem } = await import('../src/lib/browser-client.js');
  const state = (item) => () => ({ currentItem: item });
  const none = () => null;

  const track = { id: 'computer:1', title: 'So What', type: 'audio', thumbnail: '/api/v1/computer/art/1', _extra: { computer: { artist: 'Miles Davis', album: 'Kind of Blue' } } };
  const info = currentTrackInfo(state(track), none);
  assert.deepEqual(info, {
    id: 'computer:1', title: 'So What', subtitle: `Miles Davis${DOT}Kind of Blue`, station: '',
    artworkUrl: currentArtworkUrl(state(track)), isLiveRadio: false, icyTitle: '',
  });
  assert.equal(currentTrackInfo(state({ ...track, _extra: { computer: { episodeTitle: 'Chapter 3', artist: 'Author', album: '' } } }), none).subtitle, 'Chapter 3');

  const station = { id: 'radio-browser:abc', title: 'Jazz FM', type: 'radio', delivery: 'live', source: 'radio-browser', thumbnail: 'https://example.test/logo.png' };
  const song = (title, itemId = station.id) => () => ({ itemId, mediaId: 'm1', title, changedAt: 1 });
  const split = currentTrackInfo(state(station), song('Miles Davis - So What'));
  assert.deepEqual(
    [split.id, split.title, split.subtitle, split.station, split.isLiveRadio, split.icyTitle],
    ['radio-browser:abc', 'So What', `Miles Davis${DOT}Jazz FM`, 'Jazz FM', true, 'Miles Davis - So What'],
  );
  const whole = currentTrackInfo(state(station), song('Station ID jingle'));
  assert.deepEqual([whole.title, whole.subtitle, whole.icyTitle], ['Station ID jingle', 'Jazz FM', 'Station ID jingle']);
  const hyphenated = currentTrackInfo(state(station), song('Jay-Z'));
  assert.equal(hyphenated.title, 'Jay-Z', 'a hyphen without spaces is part of the name');
  const quiet = currentTrackInfo(state(station), none);
  assert.deepEqual([quiet.title, quiet.subtitle, quiet.isLiveRadio, quiet.icyTitle], ['Jazz FM', '', true, '']);
  const otherItem = currentTrackInfo(state(station), song('Old - Song', 'radio-browser:other'));
  assert.equal(otherItem.icyTitle, '', 'a song announced for another item is not this one');
  const broken = currentTrackInfo(state(station), () => { throw new Error('gone'); });
  assert.equal(broken.title, 'Jazz FM');
  // An item a station announces songs for counts as live even when not listed as radio.
  assert.equal(currentTrackInfo(state({ id: 'x:1', title: 'Stream', type: 'audio' }), song('A - B', 'x:1')).isLiveRadio, true);
  assert.equal(currentTrackInfo(state({ id: 'x:2', title: 'Stream', type: 'audio', delivery: 'live' }), none).isLiveRadio, true);

  const page = makeLiveBrowserItem({ url: 'https://www.example.com/watch?v=1', media_title: 'Live Set', artist: 'DJ Someone' });
  const browser = currentTrackInfo(state(page), none);
  assert.deepEqual([browser.title, browser.subtitle, browser.isLiveRadio], ['Live Set', 'DJ Someone', false]);
  assert.ok(browser.id);
  const site = currentTrackInfo(state(makeLiveBrowserItem({ url: 'https://www.example.com/a', media_title: 'Clip' })), none);
  assert.equal(site.subtitle, 'example.com');

  assert.equal(currentTrackInfo(state(null), none), null);
});

test('showVisualizer passes getTrackInfo and subscribeTrackInfo (the current item and the announced song)', async () => {
  const shell = await import('../src/modes/visualizer.js');
  const { NOW_PLAYING_EVENT } = await import('../src/lib/now-playing.js');
  const { doc } = fakeDocWithElements();
  const events = new Map();
  const on = (name, fn) => {
    if (!events.has(name)) events.set(name, new Set());
    events.get(name).add(fn);
    return () => events.get(name).delete(fn);
  };
  let deps = null;
  const item = { id: 'radio-browser:1', title: 'Jazz FM', type: 'radio', delivery: 'live' };
  const release = shell.showVisualizer(new FakeNodeEl('main'), 'tab', {
    doc,
    load: async () => ({ mountVisualizer: (root, given) => { deps = given; return { destroy() {}, setBackground() {} }; } }),
    state: () => ({ currentItem: item, settings: {} }),
    on,
    save: () => {},
    signal: () => null,
    nowPlaying: () => ({ itemId: 'radio-browser:1', title: 'Band - Tune' }),
  });
  await settle(() => Boolean(deps));
  assert.equal(typeof deps.getTrackInfo, 'function');
  assert.equal(deps.getTrackInfo().title, 'Tune');
  let calls = 0;
  const off = deps.subscribeTrackInfo(() => { calls += 1; });
  for (const fn of events.get('current-item')) fn({ id: 'x' });
  for (const fn of events.get(NOW_PLAYING_EVENT)) fn({ title: 'y' });
  assert.equal(calls >= 2, true, 'both the item and the song reach it');
  const before = calls;
  off();
  for (const fn of [...(events.get('current-item') || []), ...(events.get(NOW_PLAYING_EVENT) || [])]) fn();
  assert.equal(calls - before, 0, 'unsubscribed from both');
  release();
});

/* ---------------- The ICY debouncer ---------------- */

function makeDebouncer() {
  const h = createClockHarness();
  const commits = [];
  const debouncer = createIcyDebouncer({
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer,
    onCommit: (track, { quiet }) => commits.push({ title: track?.title ?? null, quiet }),
  });
  return { h, commits, debouncer };
}

test('ICY: a new station or item shows at once; its announced song waits 2.5 s to settle', () => {
  const { h, commits, debouncer } = makeDebouncer();
  assert.equal(TOAST_ICY_DEBOUNCE_MS, 2500);
  debouncer.push(radio('r1'));
  assert.deepEqual(commits.map((c) => c.title), ['Jazz FM'], 'switching to a station: at once');
  debouncer.push(radio('r1', 'Song A'));
  assert.equal(debouncer.pending.title, 'Song A');
  h.run(TOAST_ICY_DEBOUNCE_MS - 1);
  assert.equal(commits.length, 1, 'not before the window');
  h.run(1);
  assert.deepEqual(commits.map((c) => c.title), ['Jazz FM', 'Song A'], 'a settled new song shows');
  assert.equal(h.pending(), 0);
});

test('ICY: station-ID blips and bumpers that bounce back never show; each newer song restarts the wait', () => {
  const { h, commits, debouncer } = makeDebouncer();
  debouncer.push(radio('r1', 'Song A'));
  assert.equal(commits.length, 1);
  debouncer.push(radio('r1', 'Station ID'));
  h.run(1000);
  debouncer.push(radio('r1', 'Ad bumper'));
  h.run(1000);
  debouncer.push(radio('r1', 'Song A'));
  h.run(10000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A'], 'nothing new shown');
  assert.ok(debouncer.stats.suppressed >= 1);
  // Song B, then C 2 s later: only C, 2.5 s after it came.
  debouncer.push(radio('r1', 'Song B'));
  h.run(2000);
  debouncer.push(radio('r1', 'Song C'));
  h.run(2499);
  assert.equal(commits.length, 1);
  h.run(1);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Song C']);
});

test('ICY: an emptied title is a dropout: Song A -> "" -> Song A never shows Song A again', () => {
  const { h, commits, debouncer } = makeDebouncer();
  debouncer.push(radio('r1', 'Song A'));
  assert.equal(debouncer.push(radio('r1', '')), 'ignored');
  h.run(5000);
  assert.equal(debouncer.push(radio('r1', 'Song A')), 'same');
  h.run(5000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A']);
  assert.equal(debouncer.stats.ignoredDrops, 1);
  // A dropout during a pending song leaves the song pending.
  debouncer.push(radio('r1', 'Song B'));
  h.run(1000);
  debouncer.push(radio('r1', ''));
  h.run(1500);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Song B']);
});

test('ICY: switching station drops the pending song and shows the new one at once; other items never wait', () => {
  const { h, commits, debouncer } = makeDebouncer();
  debouncer.push(radio('r1', 'Song A'));
  debouncer.push(radio('r1', 'Song B'));
  h.run(1000);
  debouncer.push(radio('r2', '', 'Rock FM'));
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Rock FM'], 'the new station: at once');
  h.run(5000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Rock FM'], 'Song B of the old station never shows');
  debouncer.push(local('c1', 'Track 1'));
  debouncer.push(local('c2', 'Track 2'));
  assert.deepEqual(commits.map((c) => c.title).slice(-2), ['Track 1', 'Track 2'], 'local tracks: no wait');
  debouncer.push(local('c2', 'Track 2'));
  assert.equal(commits.length, 4, 'the same metadata never shows twice');
  debouncer.push(local('c2', 'Track 2', '', '/api/v1/assets/new'));
  assert.deepEqual(commits.at(-1), { title: 'Track 2', quiet: true }, 'only the cover changed: quietly');
  debouncer.push(null);
  assert.deepEqual(commits.at(-1), { title: null, quiet: false });
  debouncer.push(null);
  assert.equal(commits.at(-1).title, null);
  assert.equal(h.pending(), 0);
  assert.equal(trackSignature(null), '');
});

/* ---------------- Tint ---------------- */

test('tint: every cover accent keeps both text colors at 4.5:1 or better, over white or black behind', () => {
  const samples = [[255, 255, 255], [255, 255, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 255, 255], [255, 0, 255],
    [128, 128, 128], [0, 0, 0], [250, 220, 180], [20, 40, 60], [200, 120, 30], [60, 200, 140], [-5, 400, 'x']];
  for (const [r, g, b] of samples) {
    const tint = tintFromRgb(r, g, b);
    assert.ok(tint.contrast >= TOAST_MIN_CONTRAST, `${[r, g, b]}: ${tint.contrast}`);
    for (const under of [[255, 255, 255], [0, 0, 0], [128, 128, 128]]) {
      const shown = blendOver(tint.rgb, TOAST_BG_ALPHA, under);
      assert.ok(contrastRatio(TOAST_TITLE_RGB, shown) >= TOAST_MIN_CONTRAST);
      assert.ok(contrastRatio(TOAST_SUBTITLE_RGB, shown) >= TOAST_MIN_CONTRAST);
    }
    assert.match(tint.background, /^rgba\(\d+, \d+, \d+, 0\.9\)$/);
    assert.match(tint.border, /^rgba\(\d+, \d+, \d+, 0\.6\)$/);
  }
  const glass = blendOver([...TOAST_GLASS_RGB], TOAST_BG_ALPHA, [255, 255, 255]);
  assert.ok(contrastRatio(TOAST_SUBTITLE_RGB, glass) >= TOAST_MIN_CONTRAST, 'the neutral glass too');
  const css = read('src/visualizer/visualizer.css');
  assert.match(css, /\.viz-track-toast \{[^}]*background: rgba\(12, 14, 18, 0\.9\)/);
  assert.match(css, /\.viz-track-toast-title \{[^}]*color: #f4f6f8/);
  assert.match(css, /\.viz-track-toast-sub \{[^}]*color: #c9d1db/);
  // A strong red stays red-ish.
  const red = tintFromRgb(220, 30, 30).rgb;
  assert.ok(red[0] > red[1] && red[0] > red[2]);
});

test('tint: the accent skips transparent, near-black and near-white pixels; nothing usable gives none', () => {
  const pixels = (...list) => Uint8ClampedArray.from(list.flat());
  assert.equal(pickArtworkRgb(pixels([0, 0, 0, 255], [255, 255, 255, 255], [200, 30, 30, 0])), null);
  assert.deepEqual(pickArtworkRgb(pixels([0, 0, 0, 255], [255, 255, 255, 255], [200, 40, 40, 255])), [200, 40, 40]);
  const mixed = pickArtworkRgb(pixels([200, 40, 40, 255], [120, 120, 120, 255]));
  assert.ok(mixed[0] > 180, 'the colorful pixel outweighs the gray one');
  assert.equal(pickArtworkRgb(null), null);
});

function fakeImages({ pixels = [[30, 90, 200, 255]], fail = false, security = false } = {}) {
  const made = [];
  const createImage = () => {
    const image = { onload: null, onerror: null, crossOrigin: null, src: '' };
    made.push(image);
    return image;
  };
  const createCanvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {},
      getImageData() {
        if (security) throw Object.assign(new Error('tainted'), { name: 'SecurityError' });
        return { data: Uint8ClampedArray.from(pixels.flat()) };
      },
    }),
  });
  const loadAll = () => {
    for (const image of made) {
      if (fail) image.onerror?.();
      else image.onload?.();
    }
  };
  return { made, createImage, createCanvas, loadAll };
}

test('tint: one decode per cover address (cached, failures too); crossOrigin set; no Image or canvas gives none', async () => {
  const images = fakeImages();
  const cache = createLru(TOAST_TINT_CACHE_MAX);
  const first = extractArtworkTint('/api/v1/assets/a', { cache, createImage: images.createImage, createCanvas: images.createCanvas });
  assert.equal(images.made[0].crossOrigin, 'anonymous');
  images.loadAll();
  const tint = await first;
  assert.ok(tint && tint.contrast >= TOAST_MIN_CONTRAST);
  const again = await extractArtworkTint('/api/v1/assets/a', { cache, createImage: images.createImage, createCanvas: images.createCanvas });
  assert.equal(again, tint);
  assert.equal(images.made.length, 1, 'no second decode');
  const tainted = fakeImages({ security: true });
  const guarded = extractArtworkTint('/api/v1/assets/b', { cache, createImage: tainted.createImage, createCanvas: tainted.createCanvas });
  tainted.loadAll();
  assert.equal(await guarded, null, 'a SecurityError gives none');
  assert.equal(await extractArtworkTint('/api/v1/assets/b', { cache, createImage: tainted.createImage, createCanvas: tainted.createCanvas }), null);
  assert.equal(tainted.made.length, 1, 'the failure is cached too');
  const broken = fakeImages({ fail: true });
  const failed = extractArtworkTint('/api/v1/assets/c', { createImage: broken.createImage, createCanvas: broken.createCanvas });
  broken.loadAll();
  assert.equal(await failed, null);
  assert.equal(await extractArtworkTint('/api/v1/assets/d', { createImage: () => null, createCanvas: () => null }), null, 'Node: no Image');
  assert.equal(await extractArtworkTint('', {}), null);
  // The cache forgets the oldest entry past its size.
  const lru = createLru(2);
  lru.set('a', 1); lru.set('b', 2); lru.get('a'); lru.set('c', 3);
  assert.deepEqual([lru.has('a'), lru.has('b'), lru.has('c'), lru.size], [true, false, true, 2]);
});

/* ---------------- The boundary watch ---------------- */

test('boundaries: a downbeat after seeding (never the bar the watch was armed in); a phrase every 4 bars', () => {
  const down = createBoundaryWatch('downbeat');
  down.arm(beatAt(8.2, 1));
  assert.equal(down.step(beatAt(8.6, 1)), false, 'the downbeat it was armed on does not count');
  assert.equal(down.step(beatAt(9.1, 2)), false);
  assert.equal(down.step(beatAt(8.9, 1)), false, 'small backwards jitter ignored');
  assert.equal(down.step(beatAt(10.0, 3)), false);
  assert.equal(down.step(beatAt(11.0, 4)), false);
  assert.equal(down.step(beatAt(12.0, 1)), true);
  const phrase = createBoundaryWatch('phrase');
  phrase.arm(beatAt(20, 1, { barInPhrase: 2 }));
  assert.equal(phrase.step(beatAt(24, 1, { barInPhrase: 3 })), false);
  assert.equal(phrase.step(beatAt(28, 1, { barInPhrase: 4 })), false);
  assert.equal(phrase.step(beatAt(32, 1, { barInPhrase: 5 })), true, 'bar 5: a 4-bar boundary');
  const counted = createBoundaryWatch('phrase');
  counted.arm(beatAt(17, 2));
  assert.equal(counted.step(beatAt(31, 4)), false);
  assert.equal(counted.step(beatAt(32, 1)), true, 'beat 32: the beat count crossed 16');
});

/* ---------------- The card ---------------- */

function makeToast({
  settings = {}, track = null, music = null, live = true, started = true, background = false,
  resolve = null, images = null,
} = {}) {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements();
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const removers = [];
  const listen = (target, name, fn, options) => {
    target.addEventListener(name, fn, options);
    removers.push(() => target.removeEventListener(name, fn, options));
  };
  const selectField = (label, className, choices) => {
    const field = el('label', 'viz-field');
    const select = el('select', `viz-select ${className}`, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    field.append(el('span', 'viz-label', {}, label), select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const field = el('label', 'viz-minor');
    const box = el('input', className, { type: 'checkbox' });
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  const state = {
    track, music, live, started, background, saved: [], wakes: 0, listeners: new Set(), infoCalls: 0, resolves: [],
  };
  const stage = el('div', 'viz-stage');
  const toast = createTrackToast({
    doc, stage, el, selectField, checkField, listen,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => state.saved.push(partial),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer,
    background: () => state.background, started: () => state.started, live: () => state.live, music: () => state.music,
    wake: () => { state.wakes += 1; },
    getTrackInfo: () => { state.infoCalls += 1; return state.track; },
    subscribeTrackInfo: (fn) => { state.listeners.add(fn); return () => state.listeners.delete(fn); },
    resolveArtworkUrl: resolve || (async (url) => { state.resolves.push(url); return url.startsWith('/api/') ? url : ''; }),
    createImage: images ? images.createImage : () => null,
    createCanvas: images ? images.createCanvas : () => null,
  });
  stage.append(toast.card);
  return {
    h, toast, state, stage, card: toast.card,
    play(next) { state.track = next; for (const fn of [...state.listeners]) fn(); },
    tick(music) { state.music = music; toast.tick(); },
    shown: () => toast.card.className.includes('viz-track-toast-in'),
    destroy() { toast.destroy(); for (const remove of removers) remove(); },
  };
}

test('card: role status, quiet for screen readers, labeled; no pointer events; plain text only', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'change', visualizerToastTiming: 'immediate' } });
  const { card } = r;
  assert.equal(card.getAttribute('role'), 'status');
  assert.equal(card.getAttribute('aria-live'), 'off');
  assert.equal(card.getAttribute('aria-label'), 'Now playing');
  r.play(local('c1', '<b>Title</b>', 'Band'));
  assert.equal(r.toast.elements.title.textContent, '<b>Title</b>', 'text, never markup');
  assert.equal(r.toast.elements.subtitle.textContent, 'Band');
  const css = read('src/visualizer/visualizer.css');
  assert.match(css, /\.viz-track-toast \{[^}]*pointer-events: none/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.viz-hud \{ transition: none; \}\s*\.viz-track-toast,[^{]*\{ transform: none; transition: none; \}/);
  r.destroy();
});

test('Off: no track reads, no artwork, no timers, nothing shown', async () => {
  const r = makeToast({ track: local('c1', 'One', '', '/api/v1/assets/a') });
  for (let n = 0; n < 5; n += 1) {
    r.play(local(`c${n}`, `Song ${n}`, '', '/api/v1/assets/a'));
    r.tick(beatAt(n * 4, 1));
  }
  await flush();
  assert.equal(r.state.infoCalls, 0);
  assert.equal(r.state.resolves.length, 0);
  assert.equal(r.toast.stats.artFetches, 0);
  assert.equal(r.h.pending(), 0);
  assert.equal(r.card.hidden, true);
  assert.equal(r.toast.visible, false);
  r.destroy();
});

test('Immediate timing: in at once, out after 4 / 6 / 8 / 12 s', () => {
  for (const seconds of [4, 6, 8, 12]) {
    const r = makeToast({ settings: { visualizerToastMode: 'change', visualizerToastTiming: 'immediate', visualizerToastDuration: seconds }, music: beatAt(9.5, 2) });
    r.play(local('c1', 'One'));
    assert.equal(r.shown(), true, `${seconds} s: in at once`);
    r.h.run(seconds * 1000 - 1);
    assert.equal(r.shown(), true);
    r.h.run(1);
    assert.equal(r.shown(), false, `${seconds} s: out`);
    assert.equal(r.h.pending(), 0);
    r.destroy();
  }
});

test('Musical timing: in on the next downbeat (seeded), at least its duration, out on the next phrase boundary', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'change' }, music: beatAt(8.2, 1, { barInPhrase: 3 }) });
  r.play(local('c1', 'One'));
  assert.equal(r.toast.phase, 'arming');
  assert.equal(r.shown(), false, 'not before the downbeat');
  assert.ok(r.state.wakes > 0, 'frames are asked for');
  r.tick(beatAt(8.7, 1, { barInPhrase: 3 }));
  assert.equal(r.shown(), false, 'the downbeat it was armed in does not count');
  r.tick(beatAt(9.1, 2, { barInPhrase: 3 }));
  r.tick(beatAt(10.1, 3, { barInPhrase: 3 }));
  r.tick(beatAt(11.1, 4, { barInPhrase: 3 }));
  assert.equal(r.shown(), false);
  r.tick(beatAt(12.0, 1, { barInPhrase: 4 }));
  assert.equal(r.shown(), true, 'in on the downbeat');
  // A phrase boundary before the duration is over does not take it out.
  r.tick(beatAt(16.0, 1, { barInPhrase: 5 }));
  r.h.run(5999);
  assert.equal(r.shown(), true, 'stays its duration');
  r.h.run(1);
  assert.equal(r.toast.phase, 'leaving');
  assert.equal(r.shown(), true, 'waits for the phrase');
  r.tick(beatAt(20.0, 1, { barInPhrase: 6 }));
  r.tick(beatAt(24.0, 1, { barInPhrase: 7 }));
  r.tick(beatAt(28.0, 1, { barInPhrase: 8 }));
  assert.equal(r.shown(), true);
  r.tick(beatAt(32.0, 1, { barInPhrase: 9 }));
  assert.equal(r.shown(), false, 'out on the phrase boundary');
  assert.equal(r.h.pending(), 0, 'its timers are gone');
  r.destroy();
});

test('Musical timing: silent, paused, unsure or not live comes in at once; safety timers in and out', () => {
  for (const [music, live] of [[null, true], [beatAt(4, 1, { confidence: 0 }), true], [beatAt(4, 1, { live: false }), true], [beatAt(4, 1), false]]) {
    const r = makeToast({ settings: { visualizerToastMode: 'change' }, music, live });
    r.play(local('c1', 'One'));
    assert.equal(r.shown(), true, 'no beat to wait for: at once');
    r.h.run(6000);
    assert.equal(r.shown(), false, 'and out after its duration, with no phrase to wait for');
    r.destroy();
  }
  // A beat that stops coming: in after TOAST_ENTER_WAIT_MS, out by duration + TOAST_EXIT_GRACE_MS.
  const r = makeToast({ settings: { visualizerToastMode: 'change' }, music: beatAt(8.2, 2) });
  r.play(local('c1', 'One'));
  r.h.run(TOAST_ENTER_WAIT_MS - 1);
  assert.equal(r.shown(), false);
  r.h.run(1);
  assert.equal(r.shown(), true, 'the entry never hangs');
  r.h.run(6000);
  assert.equal(r.toast.phase, 'leaving');
  r.h.run(TOAST_EXIT_GRACE_MS - 1);
  assert.equal(r.shown(), true);
  r.h.run(1);
  assert.equal(r.shown(), false, 'never stuck on screen');
  assert.ok(r.toast.stats.timedOut >= 2);
  assert.equal(r.h.pending(), 0);
  // The music stops while it waits for a phrase: out on the next frame.
  const s = makeToast({ settings: { visualizerToastMode: 'change', visualizerToastTiming: 'immediate' }, music: beatAt(8.2, 2) });
  change(s.toast.controls.timing, 'musical');
  s.play(local('c1', 'One'));
  s.h.run(2800);
  s.h.run(6000);
  assert.equal(s.toast.phase, 'leaving');
  s.tick(null);
  assert.equal(s.shown(), false);
  s.destroy();
});

test('On track change: a new track while one shows swaps on the next downbeat and restarts its time', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'change' }, music: beatAt(8.2, 2) });
  r.play(local('c1', 'One'));
  r.tick(beatAt(12, 1));
  assert.equal(r.toast.elements.title.textContent, 'One');
  r.h.run(3000);
  r.play(local('c2', 'Two'));
  assert.equal(r.shown(), true, 'the old card stays until the downbeat');
  r.tick(beatAt(16, 1));
  assert.equal(r.toast.elements.title.textContent, 'Two');
  r.h.run(5999);
  assert.equal(r.shown(), true, 'a full duration for the new track');
  r.play(null);
  assert.equal(r.shown(), false, 'nothing plays: out at once');
  r.destroy();
});

test('Subtle always: stays while something plays, smaller, updates its content; no duration control', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }, track: local('c1', 'One', 'Band') });
  assert.equal(r.shown(), true);
  assert.match(r.card.className, /viz-track-toast-subtle/);
  assert.equal(r.toast.controls.duration.disabled, true);
  r.h.run(60000);
  assert.equal(r.shown(), true, 'no time limit');
  assert.equal(r.h.pending(), 0, 'no timer while it stays');
  r.play(local('c2', 'Two', 'Other'));
  assert.equal(r.toast.elements.title.textContent, 'Two');
  assert.equal(r.toast.elements.subtitle.textContent, 'Other');
  r.play(null);
  assert.equal(r.shown(), false);
  r.destroy();
  // Before the picture starts (the notice), then started: it shows on the next frame.
  const s = makeToast({ settings: { visualizerToastMode: 'always' }, track: local('c1', 'One'), started: false });
  assert.equal(s.shown(), false);
  s.state.started = true;
  s.toast.tick();
  assert.equal(s.shown(), true);
  s.destroy();
});

test('panel: the subsection, its choices and labels; Off dims the rest; each choice is saved', () => {
  const r = makeToast({ track: local('c1', 'Playing now'), music: beatAt(8.2, 2) });
  const { controls } = r.toast;
  assert.equal(controls.heading.textContent, 'Track toast');
  const options = (select) => select.children.map((option) => [option.value, option.textContent]);
  assert.deepEqual(options(controls.mode), [['off', 'Off'], ['change', 'On track change'], ['always', 'Subtle always']]);
  assert.deepEqual(options(controls.position), [['bottom-left', 'Bottom-left'], ['bottom-right', 'Bottom-right'], ['top-left', 'Top-left'], ['top-right', 'Top-right']]);
  assert.deepEqual(options(controls.timing), [['musical', 'Musical (beat & phrase)'], ['immediate', 'Immediate']]);
  assert.deepEqual(options(controls.duration), [['4', '4 s'], ['6', '6 s'], ['8', '8 s'], ['12', '12 s']]);
  assert.deepEqual(options(controls.style), [['cover', 'Cover art tint'], ['glass', 'Neutral glass']]);
  assert.equal(controls.art.checked, true);
  for (const node of [controls.position, controls.timing, controls.duration, controls.style, controls.art]) assert.equal(node.disabled, true, 'Off: dimmed');
  // Turned on while something plays: it shows at once, without waiting for a downbeat.
  change(controls.mode, 'change');
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastMode: 'change' });
  assert.equal(r.shown(), true, 'turning it on shows what plays');
  for (const node of [controls.position, controls.timing, controls.duration, controls.style, controls.art]) assert.equal(node.disabled, false);
  change(controls.position, 'top-right');
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastPosition: 'top-right' });
  change(controls.timing, 'immediate');
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastTiming: 'immediate' });
  change(controls.duration, '12');
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastDuration: 12 });
  change(controls.style, 'glass');
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastStyle: 'glass' });
  change(controls.art, false);
  assert.deepEqual(r.state.saved.at(-1), { visualizerToastArt: false });
  // From outside (another window, a restored profile).
  r.toast.applySettings(normalizeVisualizerExtras({ visualizerToastMode: 'always', visualizerToastPosition: 'top-left', visualizerToastDuration: 4 }));
  assert.deepEqual(
    [controls.mode.value, controls.position.value, controls.timing.value, controls.duration.value, controls.style.value, controls.art.checked, controls.duration.disabled],
    ['always', 'top-left', 'musical', '4', 'cover', true, true],
  );
  r.toast.applySettings(normalizeVisualizerExtras({}));
  assert.equal(r.toast.mode, 'off');
  assert.equal(r.card.hidden, true);
  assert.equal(r.h.pending(), 0);
  r.destroy();
});

test('corners: one class per corner; a bottom card lifts the short VJ messages; the side panel and the HUD stay clear', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }, track: local('c1', 'One') });
  for (const corner of VISUALIZER_TOAST_POSITIONS) {
    change(r.toast.controls.position, corner);
    assert.match(r.card.className, new RegExp(`(^| )viz-toast-${corner}( |$)`));
    const others = VISUALIZER_TOAST_POSITIONS.filter((other) => other !== corner);
    for (const other of others) assert.doesNotMatch(r.card.className, new RegExp(`viz-toast-${other}( |$)`));
    assert.equal(r.stage.classList.contains('viz-track-toast-low'), corner.startsWith('bottom'));
  }
  r.play(null);
  assert.equal(r.stage.classList.contains('viz-track-toast-low'), false);
  const css = read('src/visualizer/visualizer.css');
  assert.match(css, /\.viz-panel-open \.viz-track-toast\.viz-toast-bottom-right,\s*\.viz-panel-open \.viz-track-toast\.viz-toast-top-right \{ right: calc\(var\(--viz-panel-width\) \+ 12px\); \}/);
  assert.match(css, /\.viz-toast-top-right \{[^}]*top: 52px/);
  assert.match(css, /\.viz-stage\.viz-track-toast-low \.viz-vj-toast \{ bottom: \d+px; \}/);
  r.destroy();
});

test('cover art: thumbnail and tint from the resolved cover; Neutral glass and the art switch; a broken picture hides', async () => {
  const images = fakeImages({ pixels: [[200, 40, 40, 255]] });
  const r = makeToast({ settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }, images });
  r.play(local('c1', 'One', '', '/api/v1/assets/a'));
  await flush();
  images.loadAll();
  await flush();
  const { art } = r.toast.elements;
  assert.equal(art.src, '/api/v1/assets/a');
  assert.equal(art.hidden, false);
  assert.match(r.card.style.backgroundColor, /^rgba\(/, 'tinted');
  assert.match(r.card.style.borderColor, /^rgba\(/);
  assert.match(r.card.className, /viz-track-toast-cover/);
  change(r.toast.controls.style, 'glass');
  await flush();
  assert.equal(r.card.style.backgroundColor, '', 'Neutral glass: the stylesheet backing');
  assert.match(r.card.className, /viz-track-toast-glass/);
  change(r.toast.controls.style, 'cover');
  await flush();
  await flush();
  assert.match(r.card.style.backgroundColor, /^rgba\(/, 'back from the cache, no new decode');
  assert.equal(images.made.length, 1);
  assert.equal(r.toast.tintCacheSize, 1);
  change(r.toast.controls.art, false);
  await flush();
  assert.equal(art.hidden, true);
  change(r.toast.controls.art, true);
  await flush();
  assert.equal(art.hidden, false);
  art.dispatchEvent(new Event('error'));
  assert.equal(art.hidden, true, 'a picture that fails to load hides');
  // No cover: no thumbnail, the glass.
  r.play(local('c2', 'Two'));
  await flush();
  assert.equal(art.hidden, true);
  assert.equal(r.card.style.backgroundColor, '');
  r.destroy();
});

test('cover art: a late answer for an earlier track never lands on the newer card', async () => {
  const waits = new Map();
  const resolve = (url) => new Promise((done) => { waits.set(url, done); });
  const r = makeToast({ settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }, resolve });
  r.play(local('c1', 'One', '', '/api/v1/assets/one'));
  r.play(local('c2', 'Two', '', '/api/v1/assets/two'));
  waits.get('/api/v1/assets/two')('/api/v1/assets/two');
  await flush();
  waits.get('/api/v1/assets/one')('/api/v1/assets/one');
  await flush();
  assert.equal(r.toast.elements.art.src, '/api/v1/assets/two');
  assert.equal(r.toast.elements.title.textContent, 'Two');
  r.destroy();
});

test('background (Tuner, Now Playing), teardown: hidden, timers gone, unsubscribed', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }, track: local('c1', 'One') });
  assert.equal(r.shown(), true);
  r.state.background = true;
  r.toast.setBackground(true);
  assert.equal(r.shown(), false);
  assert.equal(r.card.hidden, true);
  r.play(local('c2', 'Two'));
  r.toast.tick();
  assert.equal(r.shown(), false, 'never shown in the background');
  r.state.background = false;
  r.toast.setBackground(false);
  assert.equal(r.shown(), true, 'back in the tab: Subtle always shows again');
  assert.equal(r.toast.elements.title.textContent, 'Two');
  const s = makeToast({ settings: { visualizerToastMode: 'change' }, music: beatAt(4.2, 2) });
  s.play(radio('r1'));
  s.play(radio('r1', 'Song A'));
  assert.ok(s.h.pending() > 0);
  s.destroy();
  assert.equal(s.h.pending(), 0, 'no timer left');
  assert.equal(s.state.listeners.size, 0, 'unsubscribed');
  r.destroy();
});

test('live radio through the card: a blip never shows, a settled song shows once', () => {
  const r = makeToast({ settings: { visualizerToastMode: 'change', visualizerToastTiming: 'immediate' } });
  r.play(radio('r1', 'Song A'));
  assert.equal(r.toast.stats.shown, 1);
  r.h.run(6000);
  r.play(radio('r1', 'Station ID'));
  r.h.run(1000);
  r.play(radio('r1', ''));
  r.play(radio('r1', 'Song A'));
  r.h.run(10000);
  assert.equal(r.toast.stats.shown, 1, 'nothing shown for the blip');
  r.play(radio('r1', 'Song B'));
  r.h.run(TOAST_ICY_DEBOUNCE_MS);
  assert.equal(r.toast.stats.shown, 2);
  assert.equal(r.toast.elements.title.textContent, 'Song B');
  r.destroy();
});

/* ---------------- In Stage & VJ Controls ---------------- */

function makeVj(track = null) {
  const h = createClockHarness();
  const vis = fakeDocWithElements();
  const { doc } = vis;
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const listen = (target, name, fn, options) => target.addEventListener(name, fn, options);
  const stage = el('div', 'viz-stage');
  const panel = el('div', 'viz-panel');
  const sections = [];
  const section = (label, id) => {
    const made = { node: el('div'), head: el('button'), body: el('div'), label };
    made.node.append(made.head, made.body);
    sections.push(id);
    return made;
  };
  const selectField = (label, className, choices) => {
    const select = el('select', className, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    return { field: el('label'), select };
  };
  const checkField = (label, className) => ({ field: el('label'), box: el('input', className, { type: 'checkbox' }) });
  const hud = createHud({ doc, stage, listen, setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock });
  const canvas = el('canvas', 'viz-canvas');
  const cleanups = [];
  const info = { track };
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el, section, selectField, checkField, listen,
    extras: normalizeVisualizerExtras({ visualizerToastMode: 'always', visualizerToastTiming: 'immediate' }),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock, cleanups, canvas,
    getTrackInfo: () => info.track, subscribeTrackInfo: () => () => {}, resolveArtworkUrl: async () => '',
  });
  return { h, vj, hud, sections, canvas, cleanups };
}

test('Stage & VJ Controls: one section still, the Track toast subsection last in it, the card with the elements over the picture', () => {
  const r = makeVj(local('c1', 'One'));
  const { vj, hud } = r;
  assert.deepEqual(r.sections, ['vj'], 'no new top-level section');
  assert.deepEqual(Object.keys(hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel']);
  assert.equal(vj.section.body.children.at(-1), vj.trackToast.controls.node);
  assert.ok(vj.elements.includes(vj.trackToast.card));
  assert.equal(vj.elements[0], vj.toast, 'the earlier elements first, as before');
  assert.equal(vj.trackToast.visible, true);
  // The snapshot draws canvases only.
  const layers = snapshotLayers({ canvas: r.canvas });
  assert.ok(layers.every((layer) => layer.source.tagName === 'CANVAS'));
  assert.ok(!layers.some((layer) => layer.source === vj.trackToast.card));
  vj.setBackground(true);
  assert.equal(vj.trackToast.visible, false, 'the Tuner hosts the picture: no card');
  vj.setBackground(false);
  assert.equal(vj.trackToast.visible, true);
  vj.applySettings(normalizeVisualizerExtras({}));
  assert.equal(vj.trackToast.mode, 'off', 'settings from outside reach it');
  for (const fn of r.cleanups) fn();
  assert.equal(r.h.pending(), 0);
});

/* ---------------- In the tab ---------------- */

const LAYOUT = { width: 1280, height: 720 };

function playingSource() {
  const node = fakeAnalyser({ level: 60, db: -60 });
  return {
    node,
    playing: false,
    isPlaying() { return this.playing; },
    isAudible: () => true,
    getAnalyser() { return this.playing ? node : null; },
    getVolume: () => 1,
    release() {},
  };
}

async function mount({ settings = {}, track = null, seed = 5 } = {}) {
  const h = createClockHarness();
  const vis = fakeDocWithElements(LAYOUT);
  const win = fakeResizeObserverWin(fakeMotion(false));
  const source = playingSource();
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const gl = new FakeGL();
  const listeners = new Set();
  const trackListeners = new Set();
  const info = { track };
  let current = normalizeSettings(settings);
  const root = new FakeNodeEl('div');
  const session = mountVisualizer(root, {
    signal,
    getSettings: () => current,
    saveSettings: (partial) => { current = normalizeSettings({ ...current, ...partial }); for (const fn of listeners) fn(current); },
    subscribeSettings: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    win,
    doc: vis.doc,
    createContext: () => ({ gl, mode: 'webgl2' }),
    scenes: SCENES,
    loopOptions: h.io,
    flashLedger: createFlashLedger(),
    random: seededRandom(seed),
    getTrackInfo: () => info.track,
    subscribeTrackInfo: (fn) => { trackListeners.add(fn); return () => trackListeners.delete(fn); },
    resolveArtworkUrl: async (url) => url,
  });
  return {
    h, session, root, trackListeners,
    play(next) { info.track = next; for (const fn of [...trackListeners]) fn(); },
    async until(done, label) {
      for (let round = 0; round < 400; round += 1) {
        if (done()) return;
        await settle(done, 20);
        if (done()) return;
        h.run(COMPILE_POLL_MS);
      }
      assert.fail(`never reached: ${label}`);
    },
  };
}

test('in the tab: the card is over the picture, inert while the notice is open, gone with the tab', async () => {
  const m = await mount({ settings: { visualizerToastMode: 'change', visualizerToastTiming: 'immediate' }, track: local('c1', 'One') });
  const { session } = m;
  const card = session.vj.trackToast.card;
  assert.ok(m.root.children[0].children.includes(card), 'on the stage');
  assert.equal(card.inert, true, 'the photosensitivity notice is open: inert');
  assert.equal(session.vj.trackToast.visible, false, 'nothing shows before the picture starts');
  session.destroy();
  assert.equal(m.trackListeners.size, 0, 'unsubscribed on teardown');

  const n = await mount({ settings: { visualizerNoticeSeen: true, visualizerToastMode: 'change', visualizerToastTiming: 'immediate' } });
  await n.until(() => Boolean(n.session.switcher.current), 'first scene');
  n.play(local('c2', 'Two', 'Band'));
  assert.equal(n.session.vj.trackToast.visible, true, 'a track change shows the card');
  assert.equal(n.session.vj.trackToast.elements.title.textContent, 'Two');
  n.session.setBackground(true);
  assert.equal(n.session.vj.trackToast.visible, false, 'never in the Tuner or Now Playing');
  n.session.setBackground(false);
  n.session.destroy();
  assert.equal(n.trackListeners.size, 0);
});

/* ---------------- Review regressions ---------------- */

test('review: artwork boundary never falls back to raw https; stale art hides during resolve; cancel does not poison cache', async () => {
  // 1. Refused/unresolved https URL must never reach art.src directly.
  const denied = makeToast({
    settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' },
    resolve: async () => '',
  });
  denied.play(local('c1', 'Refused Cover', '', 'https://192.168.1.1/private.png'));
  await flush();
  assert.equal(denied.toast.elements.art.hidden, true);
  assert.equal(denied.toast.elements.art.src || '', '');
  denied.destroy();

  // 2. Switching tracks immediately clears the previous track's art and tint while the next resolves.
  const waits = new Map();
  const images = fakeImages({ pixels: [[220, 40, 40, 255]] });
  const r = makeToast({
    settings: { visualizerToastMode: 'always', visualizerToastTiming: 'immediate' },
    resolve: (url) => new Promise((done) => { waits.set(url, done); }),
    images,
  });
  r.play(local('c1', 'Track A', '', '/api/v1/assets/a'));
  waits.get('/api/v1/assets/a')('/api/v1/assets/a');
  await flush();
  images.loadAll();
  await flush();
  assert.equal(r.toast.elements.art.hidden, false);
  assert.match(r.card.style.backgroundColor, /^rgba\(/);

  // Switch to Track B while its artwork is still unresolved: Track A's art and tint must not remain.
  r.play(local('c2', 'Track B', '', '/api/v1/assets/b'));
  assert.equal(r.toast.elements.art.hidden, true, 'old art cleared immediately on track switch');
  assert.equal(r.card.style.backgroundColor, '', 'old tint cleared immediately on track switch');

  // 3. Cancelling an in-flight tint image clears its handlers and does not poison the cache.
  waits.get('/api/v1/assets/b')('/api/v1/assets/b');
  await flush();
  const pendingImage = images.made.at(-1);
  assert.equal(typeof pendingImage.onload, 'function');
  // Turn mode off mid-decode: handlers cleared, cache NOT poisoned with null for /api/v1/assets/b.
  r.toast.setMode('off');
  assert.equal(pendingImage.onload, null, 'onload cleared on cancel');
  assert.equal(pendingImage.onerror, null, 'onerror cleared on cancel');
  assert.equal(r.toast.tintCacheSize, 1, 'cancelled decode was not cached as null');
  // Turn back on with Track B: decodes fresh and applies tint.
  r.toast.setMode('always', { preview: true });
  await flush();
  images.made.at(-1).onload();
  await flush();
  assert.match(r.card.style.backgroundColor, /^rgba\(/, 'returning to Track B still tints cleanly');
  assert.equal(r.toast.tintCacheSize, 2);

  // 4. Show cover art off still extracts and applies cover tint in Cover art tint style.
  change(r.toast.controls.art, false);
  await flush();
  assert.equal(r.toast.elements.art.hidden, true, 'thumbnail hidden');
  assert.match(r.card.style.backgroundColor, /^rgba\(/, 'cover tint still applied when art checkbox is off');
  r.destroy();
});

test('review: currentTrackInfo edge cases (missing id, dashes, unnamed) and Browser audio subscription', async () => {
  const { currentTrackInfo, showVisualizer } = await import('../src/modes/visualizer.js');
  const state = (item) => () => ({ currentItem: item });
  const song = (title, itemId) => () => ({ itemId, mediaId: 'm1', title, changedAt: 1 });

  // Missing item.id must never match a stale nowPlaying whose itemId is also undefined.
  const noId = currentTrackInfo(state({ title: 'Radio X', type: 'radio' }), song('Old - Song', undefined));
  assert.equal(noId.icyTitle, '');
  assert.equal(noId.title, 'Radio X');

  // Multi-dash, hyphenated artist, en-dash, em-dash, and empty-side dash titles.
  const station = { id: 'r1', title: 'Jazz FM', type: 'radio' };
  const multi = currentTrackInfo(state(station), song('Artist - Song - Remix', 'r1'));
  assert.deepEqual([multi.title, multi.subtitle], ['Song - Remix', `Artist${DOT}Jazz FM`]);
  const acdc = currentTrackInfo(state(station), song('AC-DC - Back In Black', 'r1'));
  assert.deepEqual([acdc.title, acdc.subtitle], ['Back In Black', `AC-DC${DOT}Jazz FM`]);
  const enDash = currentTrackInfo(state(station), song(`Artist ${String.fromCharCode(0x2013)} Song`, 'r1'));
  assert.deepEqual([enDash.title, enDash.subtitle], ['Song', `Artist${DOT}Jazz FM`]);
  const emptyLeft = currentTrackInfo(state(station), song(' - Song', 'r1'));
  assert.deepEqual([emptyLeft.title, emptyLeft.subtitle], ['- Song', 'Jazz FM']);
  const emptyRight = currentTrackInfo(state(station), song('Artist - ', 'r1'));
  assert.deepEqual([emptyRight.title, emptyRight.subtitle], ['Artist -', 'Jazz FM']);
  // Unnamed item with no ICY title returns null (never shows a blank card).
  assert.equal(currentTrackInfo(state({ id: 'empty:1', title: '' }), () => null), null);

  // showVisualizer subscribes to Browser audio state changes when player is idle.
  const { doc } = fakeDocWithElements();
  const browserListeners = new Set();
  const stateObj = { currentItem: null, settings: {} };
  let deps = null;
  const release = showVisualizer(new FakeNodeEl('main'), 'tab', {
    doc,
    load: async () => ({ mountVisualizer: (root, given) => { deps = given; return { destroy() {}, setBackground() {} }; } }),
    state: () => stateObj,
    on: () => () => {},
    onBrowser: (fn) => { browserListeners.add(fn); return () => browserListeners.delete(fn); },
    save: () => {},
    signal: () => null,
    nowPlaying: () => null,
  });
  await settle(() => Boolean(deps));
  let calls = 0;
  const off = deps.subscribeTrackInfo(() => { calls += 1; });
  assert.equal(browserListeners.size, 1);
  const fireBrowser = (next, prev) => { for (const fn of [...browserListeners]) fn(next, prev); };
  // Position-only poll update does not spam track info.
  fireBrowser({ playing_audio: true, media_title: 'Set 1', media_position: 10 }, { playing_audio: true, media_title: 'Set 1', media_position: 9 });
  assert.equal(calls, 0);
  // Track title change while player is idle notifies.
  fireBrowser({ playing_audio: true, media_title: 'Set 2' }, { playing_audio: true, media_title: 'Set 1' });
  assert.equal(calls, 1);
  // While player has its own currentItem, Browser updates are ignored.
  stateObj.currentItem = { id: 'c1', title: 'Local' };
  fireBrowser({ playing_audio: true, media_title: 'Set 3' }, { playing_audio: true, media_title: 'Set 2' });
  assert.equal(calls, 1);
  off();
  assert.equal(browserListeners.size, 0, 'browser listener unsubscribed cleanly');
  release();
});

test('review: ICY debouncer avoids timer starvation on duplicate pending events and tracks superseded blips', () => {
  const { h, commits, debouncer } = makeDebouncer();
  debouncer.push(radio('r1', 'Song A'));
  debouncer.push(radio('r1', 'Song B'));
  h.run(1500);
  // Duplicate event for the already-pending song must not restart the 2.5 s wait.
  debouncer.push(radio('r1', 'Song B'));
  h.run(1000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Song B']);
  // Rapid multi-blip chain superseded by another blip then returning to committed song.
  const beforeSuppressed = debouncer.stats.suppressed;
  debouncer.push(radio('r1', 'Blip 1'));
  h.run(500);
  debouncer.push(radio('r1', 'Blip 2'));
  h.run(500);
  debouncer.push(radio('r1', 'Song B'));
  h.run(5000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Song B']);
  assert.ok(debouncer.stats.suppressed >= beforeSuppressed + 2);
  // Pending live radio song cancelled when playback stops (null).
  debouncer.push(radio('r1', 'Song C'));
  h.run(500);
  debouncer.push(null);
  h.run(5000);
  assert.deepEqual(commits.map((c) => c.title), ['Song A', 'Song B', null]);
  assert.equal(h.pending(), 0);
});

test('review: dropped frames across downbeat/phrase, backwards bar jitter, applySettings flush, and notice reopen suspend', async () => {
  // Dropped frame skipping beat 1 (4 -> 2) triggers downbeat.
  const down = createBoundaryWatch('downbeat');
  down.arm(beatAt(11.2, 4));
  assert.equal(down.step(beatAt(13.1, 2)), true, 'dropped frame skipping beat 1 triggers downbeat');

  // Dropped frame skipping bar 5 (4 -> 6) or bar 1 (16 -> 2) triggers phrase boundary; 1-bar backwards jitter does not.
  const phrase = createBoundaryWatch('phrase');
  phrase.arm(beatAt(12, 1, { barInPhrase: 4 }));
  assert.equal(phrase.step(beatAt(20, 1, { barInPhrase: 6 })), true, '4 -> 6 crosses bar 5 boundary');
  phrase.arm(beatAt(60, 1, { barInPhrase: 16 }));
  assert.equal(phrase.step(beatAt(68, 1, { barInPhrase: 2 })), true, '16 -> 2 wraps across bar 1 boundary');
  phrase.arm(beatAt(32, 1, { barInPhrase: 5 }));
  assert.equal(phrase.step(beatAt(33, 2, { barInPhrase: 4 })), false, 'backwards bar jitter 5 -> 4 does not trigger');

  // applySettings switching timing to immediate flushes arming/leaving and does not double-fetch art.
  const r = makeToast({ settings: { visualizerToastMode: 'change' }, music: beatAt(8.2, 2) });
  r.play(local('c1', 'One', '', '/api/v1/assets/x'));
  assert.equal(r.toast.phase, 'arming');
  r.toast.applySettings(normalizeVisualizerExtras({ visualizerToastMode: 'change', visualizerToastTiming: 'immediate' }));
  assert.equal(r.shown(), true, 'applySettings -> immediate flushes arming track');
  // Switching from leaving to immediate via applySettings hides immediately.
  r.toast.applySettings(normalizeVisualizerExtras({ visualizerToastMode: 'change', visualizerToastTiming: 'musical' }));
  r.h.run(6000);
  assert.equal(r.toast.phase, 'leaving');
  r.toast.applySettings(normalizeVisualizerExtras({ visualizerToastMode: 'change', visualizerToastTiming: 'immediate' }));
  assert.equal(r.shown(), false, 'applySettings -> immediate flushes leaving toast');
  assert.equal(r.h.pending(), 0);
  // Turning mode on from off while also changing style only fetches artwork once.
  r.toast.setMode('off');
  const fetchesBefore = r.toast.stats.artFetches;
  r.state.track = local('c2', 'Two', '', '/api/v1/assets/y');
  r.toast.applySettings(normalizeVisualizerExtras({ visualizerToastMode: 'always', visualizerToastTiming: 'immediate', visualizerToastStyle: 'glass' }));
  assert.equal(r.toast.stats.artFetches - fetchesBefore, 1, 'no double artwork fetch');
  r.destroy();

  // Reopening the photosensitivity notice suspends Track Toast immediately and stops its timers; Continue resumes Subtle always.
  const m = await mount({
    settings: { visualizerNoticeSeen: true, visualizerToastMode: 'always', visualizerToastTiming: 'immediate' },
    track: local('c1', 'Live Track'),
  });
  await m.until(() => Boolean(m.session.switcher.current), 'first scene');
  m.session.vj.afterDraw(true);
  assert.equal(m.session.vj.trackToast.visible, true);
  m.session.notice.show();
  // Trigger pauseMotion via the panel's photosensitivity notice link.
  const noticeLink = m.session.panel.children.at(-1);
  noticeLink.dispatchEvent(new Event('click'));
  assert.equal(m.session.started, false);
  assert.equal(m.session.vj.trackToast.visible, false, 'reopened notice hides the toast');
  assert.equal(m.session.vj.trackToast.phase, 'idle');
  assert.equal(m.root.children[0].classList.contains('viz-track-toast-low'), false);
  m.session.destroy();

  // Narrow-viewport CSS clamps with panel open and VJ toast clearance for bottom-right corner.
  const css = read('src/visualizer/visualizer.css');
  assert.match(css, /\.viz-panel-open \.viz-track-toast \{ max-width: min\(360px, calc\(100% - var\(--viz-panel-width\) - 24px\)\); \}/);
  assert.match(css, /\.viz-panel-open \.viz-track-toast\.viz-track-toast-subtle \{ max-width: min\(300px, calc\(100% - var\(--viz-panel-width\) - 24px\)\); \}/);
  const lowMatch = css.match(/\.viz-stage\.viz-track-toast-low \.viz-vj-toast \{ bottom: (\d+)px; \}/);
  assert.ok(lowMatch && Number(lowMatch[1]) >= 100, 'VJ toast clears bottom-right track toast');
});

/* ---------------- Contracts ---------------- */

test('words: American spelling everywhere it shows; the files are ASCII with CRLF line ends; index.js keeps its budget', () => {
  const texts = [
    ...Object.values(TOAST_TEXT),
    ...[TOAST_MODE_CHOICES, TOAST_POSITION_CHOICES, TOAST_TIMING_CHOICES, TOAST_DURATION_CHOICES, TOAST_STYLE_CHOICES].flat(2).map(String),
  ];
  for (const text of texts) assert.doesNotMatch(text, BRITISH_RE, text);
  for (const file of ['src/visualizer/track-toast.js', 'src/visualizer/vj-controls.js', 'src/modes/visualizer.js', 'src/lib/visualizer-settings.js',
    'src/visualizer/visualizer.css', 'tests/visualizer-phase2-toast.test.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /[^\x00-\x7f]/, `${file} is ASCII`);
    assert.equal((source.match(/\r\n/g) || []).length, (source.match(/\n/g) || []).length, `${file} has CRLF line ends`);
  }
  assert.ok(lines('src/visualizer/index.js') <= 3268, `index.js has ${lines('src/visualizer/index.js')} lines`);
  assert.doesNotMatch(read('src/visualizer/track-toast.js'), /preserveDrawingBuffer/);
});
