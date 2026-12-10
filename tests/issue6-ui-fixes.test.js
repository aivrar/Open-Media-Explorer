import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { bindPicturePanel } from '../src/lib/picture-panel.js';
import { eqCurveHasGain, isEqCurveActive, isEqCurveBypassed } from '../src/lib/eq-store.js';
import { isEqCurveActive as captureViewEqActive } from '../src/lib/capture-view.js';
import {
  clearComputerQueue, computerQueueState, isComputerShuffle, playComputerEntries, setComputerQueue, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { isAudiobooksOnly, tunerShuffleActive } from '../src/modes/tuner.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { initState } from '../src/lib/state.js';
import { FakeElement } from './helpers/fake-dom.js';
import { createTunerListHarness } from './helpers/tuner-list-harness.js';

const read = (path) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const rect = (left, top, width, height) => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function pressOn(doc, target) {
  const event = new Event('pointerdown');
  Object.defineProperty(event, 'target', { value: target });
  doc.dispatchEvent(event);
}

// ---- Bug 1a / 1b: Picture options ----

test('Issue 6: Picture opens hidden beside docked video, is placed before paint, and closes on an outside press', async (t) => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  t.after(() => {
    cancelScheduledProfileHandoff();
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });
  await initState();

  const ids = [
    'video-dock', 'player-picture', 'player-picture-slot', 'picture-panel', 'picture-scope', 'picture-scope-channel', 'picture-fit',
    'picture-session-note', 'picture-feedback', 'picture-brightness', 'picture-contrast', 'picture-saturation',
    'picture-hue', 'picture-reset',
  ];
  const nodes = new Map(ids.map((id) => [id, new FakeElement(id)]));
  const panel = nodes.get('picture-panel');
  const pictureButton = nodes.get('player-picture');
  const inside = new FakeElement('inside');
  const outside = new FakeElement('outside');
  panel.contains = (node) => node === panel || node === inside;
  pictureButton.contains = (node) => node === pictureButton;

  const view = new EventTarget();
  view.innerWidth = 1280;
  let reposition;
  let observePicture;
  view.setTimeout = (callback) => { reposition = callback; return 1; };
  view.clearTimeout = () => { reposition = null; };
  view.ResizeObserver = class {
    constructor(callback) { observePicture = callback; }
    observe() {}
    disconnect() { observePicture = null; }
  };
  let frames = [];
  view.requestAnimationFrame = (callback) => frames.push(callback);
  view.cancelAnimationFrame = (id) => { frames[id - 1] = null; };
  view.getComputedStyle = () => ({
    visibility: 'visible', objectFit: 'contain',
    borderLeftWidth: '0px', borderRightWidth: '0px', borderTopWidth: '0px', borderBottomWidth: '0px',
  });
  const doc = new EventTarget();
  doc.defaultView = view;
  panel.ownerDocument = doc;
  let panelReads = 0;
  panel.getBoundingClientRect = () => {
    panelReads++;
    return rect(parseFloat(panel.style.left) || 612, 300, 320, 418);
  };

  const video = new FakeElement('video-el', 'video');
  video.style.removeProperty = (name) => { delete video.style[name]; };
  video.videoWidth = 1920;
  video.videoHeight = 1080;
  video.getBoundingClientRect = () => rect(578, 144, 589, 331);

  const setItem = bindPicturePanel(video, (id) => nodes.get(id), null);
  let closes = 0;
  const fire = (type, newState) => panel.dispatchEvent(Object.assign(new Event(type), { newState }));
  const open = () => { fire('beforetoggle', 'open'); };
  panel.hidePopover = () => {
    closes++;
    fire('beforetoggle', 'closed');
    fire('toggle', 'closed');
  };
  setItem({ id: 'tv:one', type: 'tv', title: 'One' });

  // 1a: hidden until placed; the frame before paint moves it right beside the picture.
  open();
  assert.equal(panel.classList.contains('is-placing'), true);
  assert.equal(panel.style.left, '');
  assert.equal(panelReads, 0, 'a closed popover is not measured');
  assert.equal(frames.length, 1);
  frames[0]();
  assert.equal(panel.style.left, '246px');
  assert.equal(panel.classList.contains('is-placing'), false);
  fire('toggle', 'open');
  assert.equal(panelReads, 1, 'the toggle event does not place it a second time');

  // A rail resnap can resize the dock without a window resize.
  // Clear of the smaller picture but 68 px away from it: it moves up next to it.
  video.getBoundingClientRect = () => rect(1000, 360, 260, 146);
  observePicture();
  reposition();
  assert.equal(panel.style.left, '668px');
  video.getBoundingClientRect = () => rect(578, 144, 589, 331);
  observePicture();
  reposition();
  assert.equal(panel.style.left, '246px');

  // 1b: presses inside the panel or on the Picture button leave it open ...
  pressOn(doc, inside);
  pressOn(doc, pictureButton);
  assert.equal(closes, 0);
  // ... and closing does not re-apply an unchanged picture.
  video.style.filter = 'marker';
  pressOn(doc, outside);
  assert.equal(closes, 1, 'an outside press closes on press');
  assert.equal(video.style.filter, 'marker');
  assert.equal(panel.style.left, '');
  assert.equal(observePicture, null);
  pressOn(doc, outside);
  assert.equal(closes, 1, 'the press listener goes away when closed');

  // Closed before the frame ran: the frame is cancelled and the panel is shown normally next time.
  frames = [];
  open();
  panel.hidePopover();
  assert.equal(frames[0], null);
  assert.equal(panel.classList.contains('is-placing'), false);

  // The fullscreen dock owns the top layer, so an open Picture panel closes.
  open();
  fire('toggle', 'open');
  doc.fullscreenElement = nodes.get('video-dock');
  doc.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(closes, 3);
  assert.equal(observePicture, null);
  doc.fullscreenElement = null;

  // No docked picture: nothing to avoid, so it opens in place at once.
  video.hidden = true;
  frames = [];
  open();
  assert.equal(panel.classList.contains('is-placing'), false);
  assert.equal(frames.length, 0);
  fire('toggle', 'open');
  assert.equal(panel.style.left, '');
  panel.hidePopover();
});

test('Issue 6: the Apply to list no longer takes focus when Picture opens, and placing hides the panel', () => {
  const html = read('index.html');
  assert.match(html, /<select id="picture-scope">/);
  assert.doesNotMatch(html, /id="picture-scope"[^>]*autofocus/);
  assert.match(html, /id="picture-panel"[^>]*tabindex="-1" autofocus/);
  assert.match(html, /id="player-picture"[^>]*popovertarget="picture-panel"/);
  assert.match(read('styles/base.css'), /\.picture-panel\.is-placing \{ visibility: hidden; \}/);
});

test('Issue 6: clickable buttons never scale or shift their hit-box on :active', () => {
  for (const file of ['styles/base.css', 'styles/library.css', 'styles/browser.css']) {
    const css = read(file);
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectors.includes(':active')) continue;
      assert.doesNotMatch(body, /\btransform\s*:/, `${file}: ${selectors.trim()} must not transform on :active`);
    }
  }
  const base = read('styles/base.css');
  assert.match(base, /\.player-picture:active[\s\S]*?filter: brightness\(0\.92\);/);
  assert.doesNotMatch(base, /\.player-picture:active[^{]*\{[^}]*transform:/);
});

// ---- Bug 2: Equalizer Bypass ----

test('Issue 6: EQ gain, active and bypassed states treat a flat curve as flat', () => {
  const flat = { preamp: 0, bands: Array(10).fill(0) };
  const boosted = { preamp: -3, bands: [4, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  assert.equal(eqCurveHasGain(flat), false);
  assert.equal(eqCurveHasGain({ ...flat, preamp: -0.5 }), true);
  assert.equal(eqCurveHasGain(boosted), true);
  assert.equal(eqCurveHasGain(null), false);
  assert.equal(isEqCurveActive(boosted), true);
  assert.equal(isEqCurveActive({ ...boosted, bypassed: true }), false);
  assert.equal(isEqCurveActive({ ...flat, bypassed: false }), false);
  assert.equal(isEqCurveBypassed({ ...flat, bypassed: true }), false, 'a flat curve is Flat, not Bypassed');
  assert.equal(isEqCurveBypassed({ ...boosted, bypassed: true }), true);
  assert.equal(isEqCurveBypassed(boosted), false);
  assert.equal(captureViewEqActive, isEqCurveActive, 'one shared check');
});

// ---- Bug 3: Audiobooks never shuffle ----

const song = (id) => ({ id, kind: 'audio', title: id, ext: 'flac' });
const bookPart = (id) => ({ id, kind: 'audio', title: id, ext: 'm4b', album: 'The Book' });

test('Issue 6: playing an audiobook never shuffles, even when asked to', async (t) => {
  t.after(() => {
    setComputerShuffle(false);
    clearComputerQueue();
  });
  const play = async (_item, opts) => setComputerQueue(opts.computerQueue);
  const parts = ['p1', 'p2', 'p3', 'p4'].map(bookPart);

  await playComputerEntries(parts, 1, { play, shuffle: true, random: () => 0 });
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(computerQueueState().index, 1);
  assert.equal(computerQueueState().shuffled, false);

  // Shuffle turned on (from Music) while a book plays leaves the book in order.
  setComputerShuffle(true, { random: () => 0 });
  assert.equal(isComputerShuffle(), true);
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(computerQueueState().index, 1);

  // With Shuffle on, a book still starts in order ...
  await playComputerEntries(parts, 0, { play });
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['p1', 'p2', 'p3', 'p4']);
  // ... and music still shuffles.
  await playComputerEntries(['a', 'b', 'c'].map(song), 0, { play, random: () => 0 });
  assert.equal(computerQueueState().shuffled, true);
  const mixed = [song('intro'), ...parts, song('outro')];
  await playComputerEntries(mixed, 0, { play, random: () => 0 });
  assert.deepEqual(computerQueueState().entries, mixed);
  setComputerShuffle(false);
  setComputerShuffle(true, { random: () => 0 });
  assert.deepEqual(computerQueueState().entries, mixed);
});

test('Issue 6: Audiobooks folders have no Shuffle and Computer Shuffle all skips books', () => {
  const browse = read('modes/computer-browse.js');
  assert.match(browse, /shuffleFolder\.hidden = isBooks;/);
  const computer = read('modes/computer.js');
  assert.match(computer, /opts\?\.shuffle === true && play === playComputerEntries && !entries\.some\(isAudiobook\)/);
  assert.match(computer, /const shufflable = \(entry\) => playable\(entry\) && !isAudiobook\(entry\);/);
  assert.match(computer, /const entries = shuffleSource\(\)\.filter\(shufflable\);/);
});

test('Issue 6: Tuner Shuffle is off and locked when Audiobooks is the only band', () => {
  assert.equal(isAudiobooksOnly(['audiobooks']), true);
  assert.equal(isAudiobooksOnly(['music', 'audiobooks']), false);
  assert.equal(isAudiobooksOnly(['radio']), false);
  const on = { tunerShuffle: true };
  assert.equal(tunerShuffleActive(on, ['audiobooks']), false);
  assert.equal(tunerShuffleActive(on, ['music']), true);
  assert.equal(tunerShuffleActive(on, ['music', 'audiobooks']), true);
  assert.equal(tunerShuffleActive({ tunerShuffle: false }, ['music']), false);
  const tuner = read('modes/tuner.js');
  assert.match(tuner, /if \(isAudiobooksOnly\(state\.selectedBands\)\) return;\s*const next = getState\(\)\.settings\.tunerShuffle !== true;/);
  assert.match(tuner, /ui\.shuffleToggle\.disabled = locked;/);
  assert.match(tuner, /const shuffled = tunerShuffleActive\(getState\(\)\.settings\);/);
});

// ---- Bug 4: Wikipedia box ----

function wikiHarness() {
  const doc = {
    visibilityState: 'visible',
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      };
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const listeners = new Map();
  const subscribe = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  };
  const emit = (event, value) => { for (const fn of listeners.get(event) || []) fn(value); };
  const settings = { nowPlayingWikipedia: true, nowPlayingSurprise: false, enabledSources: {} };
  const h = {
    item: { id: 'iptv-org:Alpha', source: 'iptv-org', type: 'tv', delivery: 'live', title: 'Alpha Television' },
    reduced: false,
    fetches: [],
    timers: [],
    cleared: [],
  };
  h.view = mountNowPlaying(doc.createElement('div'), {
    doc,
    win: {},
    subscribe,
    getCurrentItem: () => h.item,
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => true,
    isAdvancing: () => true,
    isSilent: () => false,
    getSettings: () => settings,
    getMode: () => 'now-playing',
    saveSettings: (patch) => Object.assign(settings, patch),
    getFavorites: () => [],
    isFavorite: () => false,
    addFavorite() {},
    removeFavorite() {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ groupOf: () => '', nameOf: () => '' }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, destroy() {} }),
    playClock: { played: () => 0, running: false, itemId: '' },
    loadImage: async () => {},
    resolveArtwork: async () => {},
    customSourceFor: () => '',
    onStationImagesChange: () => () => {},
    playedStream: () => null,
    bestStream: () => null,
    openMode() {},
    reducedMotion: () => h.reduced,
    setTimer: (fn, ms) => { h.timers.push({ fn, ms }); return h.timers.length; },
    clearTimer: (id) => { h.cleared.push(id); },
    fetchWikipedia: () => new Promise((resolve) => h.fetches.push(resolve)),
  });
  h.play = (title) => {
    h.item = { id: 'iptv-org:' + title, source: 'iptv-org', type: 'tv', delivery: 'live', title };
    emit('current-item', h.item);
  };
  h.answer = async (summary) => {
    h.fetches.at(-1)(summary);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return h;
}

const summary = (title) => ({ title, paragraphs: [title + ' is a television channel.'], url: 'https://en.wikipedia.org/' });

test('Issue 6: the Wikipedia box stays while the next entry loads and fades out when there is none', async (t) => {
  const h = wikiHarness();
  t.after(() => h.view.destroy());
  const { wiki, wikiHeading } = h.view.parts;
  await h.answer(summary('Alpha Television'));
  assert.equal(wiki.hidden, false);
  assert.equal(h.fetches.length, 1);

  // A new track: no jump, the last entry stays until the next one is known.
  h.play('Beta Television');
  assert.equal(h.fetches.length, 2);
  assert.equal(wiki.hidden, false);
  assert.equal(wikiHeading.textContent, 'About Alpha Television');
  await h.answer(summary('Beta Television'));
  assert.equal(wiki.hidden, false);
  assert.equal(wikiHeading.textContent, 'About Beta Television');

  // No entry: it fades (is-leaving) and hides when the fade ends.
  h.play('Gamma Television');
  await h.answer(null);
  assert.equal(wiki.hidden, false);
  assert.equal(wiki.classList.contains('is-leaving'), true);
  assert.equal(h.timers.at(-1).ms, 260);
  wiki.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'opacity' }));
  assert.equal(wiki.hidden, true);
  assert.equal(wiki.classList.contains('is-leaving'), false);
  assert.equal(h.cleared.at(-1), h.timers.length, 'the fallback timer is cleared');

  // An entry arriving during a fade shows at once; the fallback timer also ends a fade.
  h.play('Delta Television');
  await h.answer(summary('Delta Television'));
  h.play('Epsilon Television');
  await h.answer(null);
  assert.equal(wiki.classList.contains('is-leaving'), true);
  const staleFade = h.timers.at(-1);
  h.play('Zeta Television');
  assert.equal(wiki.classList.contains('is-leaving'), false);
  await h.answer(summary('Zeta Television'));
  staleFade.fn();
  assert.equal(wiki.classList.contains('is-leaving'), false);
  assert.equal(wiki.hidden, false);
  assert.equal(wikiHeading.textContent, 'About Zeta Television');
  h.play('Eta Television');
  await h.answer(null);
  staleFade.fn();
  assert.equal(wiki.classList.contains('is-leaving'), true);
  h.timers.at(-1).fn();
  assert.equal(wiki.hidden, true);
  assert.equal(wikiHeading.textContent, '');

  // Reduced motion: no fade, it hides at once.
  h.reduced = true;
  h.play('Theta Television');
  await h.answer(summary('Theta Television'));
  const timers = h.timers.length;
  h.play('Iota Television');
  await h.answer(null);
  assert.equal(wiki.hidden, true);
  assert.equal(wiki.classList.contains('is-leaving'), false);
  assert.equal(h.timers.length, timers);
});

// Issue #6 (after v0.2.43): "moving from the primary tabs like Computer to Now
// Playing still bumps you around". In Chromium the Wikipedia box of a track
// played while the tab was closed arrived 300-450 ms after the tab opened and
// pushed the whole centred column up by 124 px. A fresh view now holds the
// box's space (unseen) while that entry loads.
test('Issue #6: a fresh Now Playing view holds the Wikipedia space while the entry loads, so nothing moves', async () => {
  const first = wikiHarness();
  await first.answer(summary('Alpha Television'));
  first.view.destroy();

  // The next visit: the track changed while the tab was closed.
  const h = wikiHarness();
  const { wiki, wikiHeading, wikiBody, wikiCredit, wikiMenuBtn } = h.view.parts;
  assert.equal(h.fetches.length, 1);
  assert.equal(wiki.hidden, false, 'the space is there before the entry arrives');
  assert.equal(wiki.classList.contains('is-pending'), true, 'and unseen');
  assert.equal(wikiBody.hidden, false);
  assert.equal(wikiCredit.hidden, false);
  assert.equal(wikiMenuBtn.hidden, false, 'the header keeps the menu button room');
  await h.answer(summary('Alpha Television'));
  assert.equal(wiki.hidden, false);
  assert.equal(wiki.classList.contains('is-pending'), false, 'the entry fills the held space');
  assert.equal(wikiHeading.textContent, 'About Alpha Television');
  h.view.destroy();

  // No entry for the held track: the space stays until the track changes.
  const none = wikiHarness();
  assert.equal(none.view.parts.wiki.classList.contains('is-pending'), true);
  await none.answer(null);
  assert.equal(none.view.parts.wiki.hidden, false, 'opening the tab never shrinks it either');
  assert.equal(none.view.parts.wiki.classList.contains('is-pending'), true);
  assert.equal(none.view.parts.wiki.classList.contains('is-leaving'), false);
  none.play('Beta Television');
  await none.answer(null);
  assert.equal(none.view.parts.wiki.hidden, true, 'a new track without an entry lets it go');
  assert.equal(none.view.parts.wiki.classList.contains('is-pending'), false);
  none.view.destroy();

  // The last track had no entry, so the next fresh view does not hold space.
  const after = wikiHarness();
  assert.equal(after.view.parts.wiki.hidden, true);
  await after.answer(summary('Alpha Television'));
  assert.equal(after.view.parts.wiki.hidden, false);
  assert.equal(after.view.parts.wiki.classList.contains('is-pending'), false);
  after.view.destroy();
});

test('Issue 6: the Wikipedia text box keeps a steady height and its fade respects reduced motion', () => {
  const css = read('styles/now-playing.css');
  assert.match(css, /\.np-wiki-body \{[^}]*\bheight: clamp\(120px, 24cqh, 280px\);/);
  assert.doesNotMatch(css, /\.np-wiki-body \{[^}]*max-height/);
  // Side by side the layout is bounded to the tab and only the Wikipedia box
  // gives way, so a two-line title never adds a page scrollbar (Issue 6 #3).
  const wide = css.match(/@container np \(width > 760px\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(wide, 'the bounded rules apply only to the wide layout');
  assert.match(wide, /\.np-layout \{\s*flex: 1 1 auto;\s*height: 100%;\s*min-height: 0;\s*grid-template-rows: minmax\(0, 1fr\);\s*align-items: safe center;\s*padding-block: clamp\(14px, 2\.8cqh, 64px\);\s*\}/);
  // .np-info stays vertically centered with 1, 2 or 3 sections, falls back to
  // start on overflow, shrinks .np-wiki-body first, and scrolls inside its own
  // card so Stream Details never spills past the rounded border when height is
  // capped (e.g. above a Large video dock).
  assert.doesNotMatch(wide, /\.np-info \{[^}]*align-self: start;/);
  assert.match(wide, /\.np-info \{\s*align-self: safe center;\s*max-height: 100%;\s*min-height: 0;\s*overflow-y: auto;\s*overscroll-behavior: contain;\s*\}/);
  assert.match(wide, /\.np-info > \* \{ flex: 0 0 auto; \}/);
  assert.match(wide, /\.np-info > \.np-wiki \{\s*flex: 0 1 auto;\s*min-height: 0;\s*display: flex;\s*flex-direction: column;\s*\}/);
  // display:flex would otherwise beat .np-wiki[hidden] and leave a blank line
  // when summaries are off or the track has no article.
  assert.match(wide, /\.np-info > \.np-wiki\[hidden\] \{\s*display: none;\s*\}/);
  assert.match(wide, /\.np-wiki > \* \{ flex: 0 0 auto; \}/);
  assert.match(wide, /\.np-wiki > \.np-wiki-body \{\s*flex: 0 1 auto;\s*min-height: 4\.5em;\s*\}/);
  assert.match(css, /#app\.has-video\.video-large \.np-info \{\s*gap: clamp\(8px, 1\.4cqmin, 24px\);\s*\}/);
  assert.match(css, /#app\.has-video\.video-large \.np-meter \.np-meter-canvas \{\s*height: clamp\(56px, 8cqmin, 160px\);\s*\}/);
  // The scroller reserves the dock's room with padding, never a margin that
  // would cut the bottom off the stage (Issue 6 visual QA).
  assert.match(css, /\.np-scroll \{[^}]*padding-bottom: var\(--video-clearance\);/);
  assert.match(css, /\.np-root:has\(> \.np-surprise:not\(\[hidden\]\)\) > \.np-scroll \{ padding-bottom: 0; \}/);
  assert.doesNotMatch(css, /\.np-scroll \{[^}]*margin-bottom/);
  assert.match(css, /#app\.has-video:not\(\.video-large\) \.np-wiki \{\s*max-width: max\(240px, calc\(100% - var\(--video-w, 0px\) - 24px\)\);/);
  assert.match(css, /\.np-wiki-body \{[^}]*overscroll-behavior: contain;/);
  assert.doesNotMatch(wide, /height: clamp/, 'the steady height itself stays on .np-wiki-body');
  // The stacked layout keeps growing with its content and scrolls the page.
  const narrow = css.match(/@container np \(max-width: 760px\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(narrow);
  assert.doesNotMatch(narrow, /max-height|overflow/);
  assert.match(css, /\.np-layout \{\s*flex: 1 0 auto;/);
  assert.match(css, /\.np-wiki\.is-leaving \{\s*opacity: 0;\s*transition: opacity 240ms ease;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.np-wiki\.is-leaving \{ transition: none; \}/);
});

// ---- Bug 5: Show what's playing ----

test('Issue 6: Show what\'s playing says it shows songs on radio favorite cards in Library', () => {
  const source = read('modes/library/favorite-titles.js');
  assert.match(source,
    /title: 'Show the current song on radio favorite cards in Library \(checked every few minutes\)',/);
  assert.doesNotMatch(source, /Peek live song titles/);
});

// ---- Bug 6: Tuner band changes never steal playback ----

test('Issue 6: a local song marked on the dial keeps playing when Radio is swapped for TV', () => {
  const song = { id: 'computer:song', source: 'computer', type: 'audio', band: 'music' };
  // followPlayback has put the playing song on the dial.
  const { context, state, calls, app } = createTunerListHarness({
    band: 'radio', currentItem: song, followed: song, stations: [song],
  });
  context.setBand('tv'); // Radio + TV
  context.setBand('radio'); // TV alone
  assert.deepEqual([...state.selectedBands], ['tv']);
  assert.equal(calls.loads, 2);
  assert.equal(state.stations[0].id, 'tv:1', 'the TV list is shown');
  assert.equal(calls.tunes, 0, 'TV CH 1 is never started');
  assert.equal(calls.plays, 0);
  assert.equal(app.currentItem, song);
});

test('Issue 6: a Tuner station keeps playing through band, country and source changes', () => {
  const playing = { id: 'radio:1', source: 'src', type: 'radio' };
  const { context, state, calls, app } = createTunerListHarness({
    band: 'radio', currentItem: playing, stations: [playing],
  });
  context.setBand('tv');
  context.setBand('radio');
  assert.deepEqual([...state.selectedBands], ['tv']);
  // The Country and Media source selects both end in changeListByHand().
  state.country = 'DE';
  context.changeListByHand();
  state.sourceFilter = 'iptv-org';
  context.changeListByHand();
  assert.equal(calls.loads, 4);
  assert.equal(calls.tunes, 0, 'CH 1 of the new list is never started');
  assert.equal(app.currentItem, playing);
});

test('Issue 6: Browser audio and an idle player stay as they are on a list change', () => {
  for (const browserLeading of [true, false]) {
    const { context, state, calls } = createTunerListHarness({ band: 'radio', browserLeading });
    context.setBand('tv');
    state.country = 'FR';
    context.changeListByHand();
    state.sourceFilter = 'iptv-org';
    context.changeListByHand();
    assert.equal(calls.tunes, 0, browserLeading ? 'browser audio' : 'idle');
  }
});

test('Issue 6: the dial itself still tunes, so the harness can see a tune', () => {
  const { context, calls } = createTunerListHarness({ band: 'radio' });
  context.changeListByHand();
  assert.equal(calls.tunes, 0);
  context.step(1);
  assert.equal(calls.tunes, 1);
});

// ---- Player bar popovers & capture error scrolling ----

test('Issue 6: track menus use generous sizing, row dividers, and numbered audio columns', () => {
  const css = read('styles/base.css');
  assert.match(css, /\.player-track-menu \{[^}]*max-height: min\(68vh, calc\(100vh - var\(--player-h\) - 20px\)\);/);
  assert.match(css, /#player-audio-menu \{[^}]*min-width: 220px;[^}]*max-width: min\(440px, calc\(100vw - 24px\)\);/);
  assert.match(css, /\.player-track-menu button \+ button \{[^}]*border-top: 1px solid /);
  assert.match(css, /\.player-track-menu\.is-numbered button \{[^}]*grid-template-columns: 2em minmax\(0, 1fr\) 2\.5em;/);
  assert.match(css, /\.player-track-menu\.is-numbered button > \.player-track-num \{[^}]*font-variant-numeric: tabular-nums;/);
});

test('Issue 6: overflowing capture error text scrolls smoothly, pauses on hover, and respects reduced motion', () => {
  const css = read('styles/base.css');
  assert.match(css, /\.player-capture-status\.is-overflowing #player-capture-status-text \{[^}]*animation: capture-status-scroll var\(--overflow-duration, 8s\) linear infinite;/);
  assert.match(css, /\.player-capture-status\.is-overflowing:is\(:hover, :focus-within\) #player-capture-status-text \{[^}]*animation-play-state: paused;/);
  assert.match(css, /@keyframes capture-status-scroll \{[\s\S]*?var\(--overflow-px, 0px\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.player-capture-status\.is-overflowing #player-capture-status-text \{[^}]*animation: none;/);
});

// ---- Consistent rounded corners on artwork ----

test('Issue 6: Now Playing book covers, video posters, station logos and station images hug their aspect ratio with rounded corners', () => {
  const css = read('styles/now-playing.css');
  for (const kind of ['is-book-cover', 'is-video-poster', 'is-logo']) {
    const imgRule = css.split(`.np-art.${kind} .np-art-img.loaded:not(.is-station-image) {`)[1]?.split('}')[0];
    const boxRule = css.split(`.np-art.${kind}:has(> .np-art-img.loaded:not(.is-station-image)) {`)[1]?.split('}')[0];
    assert.ok(imgRule, kind + ' image rule');
    assert.ok(boxRule, kind + ' container rule');
    assert.match(boxRule, /display: flex;/);
    assert.match(boxRule, /align-items: center;/);
    assert.match(boxRule, /justify-content: center;/);
    assert.match(boxRule, /overflow: visible;/);
    assert.match(imgRule, /position: static;/);
    assert.match(imgRule, /width: auto;/);
    assert.match(imgRule, /height: auto;/);
    assert.match(imgRule, /max-width: 100%;/);
    assert.match(imgRule, /max-height: 100%;/);
    assert.match(imgRule, /object-fit: contain;/);
    assert.match(imgRule, /border-radius: clamp\(10px, 1\.6cqmin, 22px\);/);
  }
  const logoImg = css.split('.np-art.is-logo .np-art-img.loaded:not(.is-station-image) {')[1]?.split('}')[0];
  assert.match(logoImg, /padding: 0;/);
  assert.match(css, /\.np-art\.is-logo \.np-art-img\.loaded:not\(\.is-station-image\)\[data-aspect='wide'\] \{[^}]*width: 100%;[^}]*height: auto;/);
  assert.match(css, /\.np-art\.is-logo \.np-art-img\.loaded:not\(\.is-station-image\)\[data-aspect='tall'\] \{[^}]*width: auto;[^}]*height: 100%;/);

  const customImg = css.split('\n.np-art-img.is-station-image {')[1]?.split('}')[0];
  const customLoaded = css.split('\n.np-art-img.is-station-image.loaded {')[1]?.split('}')[0];
  const customBox = css.split('\n.np-art:has(> .np-art-img.is-station-image.loaded) {')[1]?.split('}')[0];
  assert.ok(customImg && customLoaded && customBox);
  assert.match(customBox, /display: flex;/);
  assert.match(customBox, /align-items: center;/);
  assert.match(customBox, /justify-content: center;/);
  assert.match(customBox, /overflow: visible;/);
  assert.match(customBox, /width: clamp\(180px, min\(48cqw, 82cqh\), 1400px\);/);
  assert.match(customBox, /border-radius: 0;/);
  assert.match(customBox, /background: transparent;/);
  assert.match(customBox, /box-shadow: none;/);
  assert.match(customImg, /position: static;/);
  assert.match(customImg, /width: auto;/);
  assert.match(customImg, /height: auto;/);
  assert.match(customImg, /max-width: 100%;/);
  assert.match(customImg, /max-height: 100%;/);
  assert.match(customImg, /object-fit: contain;/);
  assert.match(customImg, /border-radius: clamp\(10px, 1\.6cqmin, 22px\);/);
  assert.match(customImg, /background: transparent;/);
  assert.match(customLoaded, /filter: drop-shadow\(/);
  assert.match(css, /\.np-art-img\.is-station-image\.loaded\[data-aspect='wide'\] \{[^}]*width: 100%;[^}]*height: auto;/);
  assert.match(css, /\.np-art-img\.is-station-image\.loaded\[data-aspect='tall'\] \{[^}]*width: auto;[^}]*height: 100%;/);
  assert.match(css, /@media \(forced-colors: active\) \{[\s\S]*?\.np-art\.is-logo \.np-art-img\.loaded:not\(\.is-station-image\) \{ filter: none; \}/);
  assert.match(css, /@media \(forced-colors: active\) \{[\s\S]*?\.np-art-img\.is-station-image\.loaded \{ filter: none; \}/);
});

test('Issue 6: Now Playing tags loaded artwork aspect ratio for wide, square, and tall images and clears it on reset', async (t) => {
  const doc = {
    visibilityState: 'visible',
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      };
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const listeners = new Map();
  const subscribe = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  };
  const emit = (event) => { for (const fn of listeners.get(event) || []) fn(); };
  let dims = { w: 1600, h: 900 };
  let item = { id: 'radio:wide', source: 'radio-browser', type: 'radio', delivery: 'live', title: 'Wide FM' };
  const view = mountNowPlaying(doc.createElement('div'), {
    doc,
    win: {},
    subscribe,
    getCurrentItem: () => item,
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => true,
    isAdvancing: () => true,
    isSilent: () => false,
    getSettings: () => ({ nowPlayingWikipedia: false, nowPlayingSurprise: false, enabledSources: {} }),
    getMode: () => 'now-playing',
    saveSettings() {},
    getFavorites: () => [],
    isFavorite: () => false,
    addFavorite() {},
    removeFavorite() {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ groupOf: () => '', nameOf: () => '' }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, destroy() {} }),
    playClock: { played: () => 0, running: false, itemId: '' },
    customSourceFor: (shown) => (shown ? `station-image:${shown.id}` : ''),
    resolveArtwork: async () => {},
    loadImage: async (img, source) => {
      img.setAttribute('src', source);
      img.naturalWidth = dims.w;
      img.naturalHeight = dims.h;
      img.classList.add('is-station-image');
    },
    fetchWiki: async () => ({ status: 'none' }),
    now: () => 1000,
    setTimer: () => 1,
    clearTimer() {},
    bestStreamOf: () => null,
    playedStream: () => null,
    openMode() {},
    showBest() {},
  });
  t.after(() => view.destroy());

  const settle = () => new Promise((resolve) => setImmediate(resolve));
  await settle();
  assert.equal(view.parts.artImg.getAttribute('data-aspect'), 'wide', 'landscape station image gets wide');

  dims = { w: 200, h: 200 };
  item = { id: 'radio:square', source: 'radio-browser', type: 'radio', delivery: 'live', title: 'Square FM' };
  emit('current-item');
  await settle();
  assert.equal(view.parts.artImg.getAttribute('data-aspect'), 'wide', 'small square station image gets wide');

  dims = { w: 400, h: 600 };
  item = { id: 'radio:tall', source: 'radio-browser', type: 'radio', delivery: 'live', title: 'Tall FM' };
  emit('current-item');
  await settle();
  assert.equal(view.parts.artImg.getAttribute('data-aspect'), 'tall', 'portrait station image gets tall');

  item = null;
  emit('current-item');
  assert.equal(view.parts.artImg.getAttribute('data-aspect'), null, 'clearing artwork resets data-aspect');
});

test('Issue 6: Tuner, Player bar, Library and Computer artwork thumbnails round corners consistently without inset gaps', () => {
  const tuner = read('styles/tuner.css');
  const pillArt = tuner.split('\n.pill-art {')[1]?.split('}')[0];
  const pillImg = tuner.split('\n.pill-art-img {')[1]?.split('}')[0];
  const pillWeb = tuner.split('\n.pill-art-img.is-web-art {')[1]?.split('}')[0];
  const pillCustom = tuner.split('\n.pill-art-img.is-station-image {')[1]?.split('}')[0];
  assert.ok(pillArt && pillImg && pillWeb && pillCustom);
  assert.match(pillArt, /display: flex;/);
  assert.match(pillArt, /align-items: center;/);
  assert.match(pillArt, /justify-content: center;/);
  assert.match(pillArt, /border-radius: var\(--radius-sm\);/);
  assert.match(pillImg, /width: auto;/);
  assert.match(pillImg, /height: auto;/);
  assert.match(pillImg, /max-width: 100%;/);
  assert.match(pillImg, /max-height: 100%;/);
  assert.match(pillImg, /padding: 0;/);
  assert.match(pillImg, /object-fit: contain;/);
  assert.match(pillImg, /border-radius: var\(--radius-sm\);/);
  assert.match(pillImg, /background: var\(--bg-elev-3\);/);
  assert.match(tuner, /\.pill-art:has\(> \.pill-art-img\.loaded\) \{ background: transparent; \}/);
  assert.match(tuner, /\.pill-art:has\(> \.pill-art-img\.loaded\) > \.pill-initials \{ visibility: hidden; \}/);
  assert.match(pillWeb, /width: 100%;/);
  assert.match(pillWeb, /height: 100%;/);
  assert.match(pillWeb, /object-fit: cover;/);
  assert.match(pillCustom, /width: auto;/);
  assert.match(pillCustom, /height: auto;/);
  assert.match(pillCustom, /object-fit: contain;/);
  assert.match(pillCustom, /background: transparent;/);

  const base = read('styles/base.css');
  const playerBox = base.split('\n.player-art-box {')[1]?.split('}')[0];
  const playerArt = base.split('\n#player-art {')[1]?.split('}')[0];
  const playerCustom = base.split('\n#player-art.is-station-image {')[1]?.split('}')[0];
  assert.ok(playerBox && playerArt && playerCustom);
  assert.match(playerBox, /display: flex;/);
  assert.match(playerArt, /border-radius: inherit;/);
  assert.match(playerCustom, /width: auto;/);
  assert.match(playerCustom, /height: auto;/);
  assert.match(playerCustom, /max-width: 100%;/);
  assert.match(playerCustom, /max-height: 100%;/);
  assert.match(playerCustom, /border-radius: var\(--radius-sm\);/);

  const library = read('styles/library.css');
  const personalThumb = library.split('\n.library-root.is-personal-view .card-thumb {')[1]?.split('}')[0];
  const personalCustom = library.split('\n.library-root.is-personal-view .card-thumb img.is-station-image {')[1]?.split('}')[0];
  assert.ok(personalThumb && personalCustom);
  assert.match(personalThumb, /display: flex;/);
  assert.match(personalThumb, /align-items: center;/);
  assert.match(personalThumb, /justify-content: center;/);
  assert.match(personalThumb, /border-radius: var\(--radius-sm\);/);
  assert.match(library, /\.library-root\.is-personal-view \.card-thumb:has\(> img\.is-station-image\.loaded\) \{ background: transparent; \}/);
  assert.doesNotMatch(library, /\.library-root\.is-personal-view \.card-thumb:has\(> img\.is-station-image\.loaded\)\s*\{[^}]*border-radius:\s*0/);
  assert.match(personalCustom, /position: static;/);
  assert.match(personalCustom, /width: auto;/);
  assert.match(personalCustom, /height: auto;/);
  assert.match(personalCustom, /max-width: 100%;/);
  assert.match(personalCustom, /max-height: 100%;/);
  assert.match(personalCustom, /border-radius: var\(--radius-sm\);/);
  assert.match(personalCustom, /background: transparent;/);
  const detailDropCustom = library.split('\n.detail-picture-drop:has(> .is-station-image) {')[1]?.split('}')[0];
  const detailCustom = library.split('\n.detail-thumb.is-station-image {')[1]?.split('}')[0];
  assert.ok(detailDropCustom && detailCustom);
  assert.match(detailDropCustom, /aspect-ratio: auto;/);
  assert.match(detailDropCustom, /background: transparent;/);
  assert.match(detailCustom, /display: block;/);
  assert.match(detailCustom, /width: auto;/);
  assert.match(detailCustom, /max-width: 100%;/);
  assert.match(detailCustom, /height: auto;/);
  assert.match(detailCustom, /max-height: 220px;/);
  assert.match(detailCustom, /aspect-ratio: auto;/);
  assert.match(detailCustom, /margin: 0 auto;/);
  assert.match(detailCustom, /border-radius: var\(--radius\);/);

  const computer = read('styles/computer.css');
  assert.match(computer, /\.computer-artist-albums \.computer-cover \{\s*border-radius: var\(--radius-sm\);\s*\}/);
  assert.match(computer, /:is\(\.computer-album-hero, \.computer-movie-side, \.computer-rail-card\) \.computer-poster:has\(> img\.loaded\) \{[^}]*display: flex;/);
  assert.match(computer, /:is\(\.computer-album-hero, \.computer-movie-side, \.computer-rail-card\) \.computer-poster > img\.loaded \{[^}]*width: auto;[^}]*height: auto;[^}]*border-radius: var\(--radius-sm\);/);
  assert.match(computer, /\.computer-album-hero \.computer-poster > img\.loaded \{\s*border-radius: var\(--radius\);\s*\}/);
});

test('Issue 6: Computer Folders popup paths inherit the UI sans-serif font instead of monospace', () => {
  const computer = read('styles/computer.css');
  const folderPath = computer.split('\n.computer-folder-path {')[1]?.split('}')[0];
  assert.ok(folderPath);
  assert.match(folderPath, /font-family: inherit;/);
  assert.doesNotMatch(folderPath, /var\(--font-mono\)/);
  assert.match(folderPath, /font-size: 13px;/);
  assert.match(folderPath, /line-height: 1\.4;/);
  assert.match(folderPath, /color: var\(--text\);/);
  assert.match(folderPath, /overflow-wrap: anywhere;/);
  assert.match(folderPath, /user-select: text;/);
});

test('Issue 6: Videos split-folder single-files panel height stays independent of docked video size', () => {
  const computer = read('styles/computer.css');
  assert.match(
    computer,
    /\.computer-album-page > \.computer-album-scroll:has\(~ \.computer-folder-table-scroll:not\(\[hidden\]\)\)\s*\{\s*padding-bottom: 0;\s*scroll-padding-bottom: 0;\s*\}/,
  );
  assert.match(
    computer,
    /\.computer-album-page > \.computer-folder-table-scroll,\s*\.computer-artist-page > \.computer-table-scroll\s*\{\s*padding-bottom: 0;\s*\}/,
  );
  assert.match(
    computer,
    /\.computer-album-page > \.computer-folder-table-scroll::after,\s*\.computer-artist-page > \.computer-table-scroll::after\s*\{\s*content: '';\s*display: block;\s*height: var\(--computer-clearance\);\s*\}/,
  );
});
