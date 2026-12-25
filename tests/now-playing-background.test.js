import test from 'node:test';
import assert from 'node:assert/strict';

import { NOW_PLAYING_BACKGROUND_BLUR_LABELS, normalizeSettings, nowPlayingBlurPercent } from '../src/lib/state.js';
import {
  DEFAULT_NOW_PLAYING_BACKGROUND, DEFAULT_NOW_PLAYING_COVER_LEVEL, DEFAULT_NOW_PLAYING_DETAILS,
  DEFAULT_NOW_PLAYING_VISUALIZER_LEVEL, NOW_PLAYING_BACKGROUND_LABELS, NOW_PLAYING_BACKGROUND_MODES,
  NOW_PLAYING_DISPLAY_DEFAULTS, backgroundHasCover, backgroundHasVisualizer, clampNowPlayingLevel,
  normalizeNowPlayingBackground, normalizeNowPlayingCoverLevel, normalizeNowPlayingVisualizerLevel,
  nowPlayingDisplay, nowPlayingLevelOpacity, nowPlayingVisualizerWanted, prefersReducedMotion,
} from '../src/lib/now-playing-background.js';
import { tunerBackgroundWanted } from '../src/lib/tuner-background.js';
import { holdVisualizerHandoff, visualizerHolder } from '../src/lib/visualizer-slot.js';
import { attachVisualizerBackdrop } from '../src/modes/visualizer-backdrop.js';
import { attachTunerBackground } from '../src/modes/tuner-background.js';
import { renderVisualizer } from '../src/modes/visualizer.js';

test('the defaults: Cover at 60, the Visualizer at 35 when chosen, the details shown', () => {
  assert.equal(DEFAULT_NOW_PLAYING_BACKGROUND, 'cover');
  assert.equal(DEFAULT_NOW_PLAYING_COVER_LEVEL, 60);
  assert.equal(DEFAULT_NOW_PLAYING_VISUALIZER_LEVEL, 35);
  assert.equal(DEFAULT_NOW_PLAYING_DETAILS, true);
  assert.deepEqual(NOW_PLAYING_BACKGROUND_MODES, ['off', 'cover', 'visualizer', 'cover-visualizer']);
  assert.deepEqual(Object.values(NOW_PLAYING_BACKGROUND_LABELS), ['Off', 'Cover', 'Visualizer', 'Cover + Visualizer']);
  assert.deepEqual(NOW_PLAYING_DISPLAY_DEFAULTS, {
    nowPlayingBackground: 'cover', nowPlayingBackgroundLast: 'cover', nowPlayingCoverLevel: 60, nowPlayingVisualizerLevel: 35,
    nowPlayingBackgroundBlur: 'medium', nowPlayingDetails: true, nowPlayingWikipedia: true, nowPlayingSongArt: true,
    nowPlayingSongArtPlacement: 'main',
  });
});

test('the normalizers: known modes only, levels a whole 1 to 100, anything else the default', () => {
  for (const mode of NOW_PLAYING_BACKGROUND_MODES) assert.equal(normalizeNowPlayingBackground(mode), mode);
  for (const bad of [undefined, null, '', 'both', 'Cover', 1, {}]) assert.equal(normalizeNowPlayingBackground(bad), 'cover');
  for (const [given, cover, viz] of [
    [undefined, 60, 35], [null, 60, 35], [0, 60, 35], [-4, 60, 35], ['x', 60, 35], [true, 60, 35], [[50], 60, 35],
    [1, 1, 1], [42.4, 42, 42], ['70', 70, 70], [' 70 ', 70, 70], [100, 100, 100], [250, 100, 100], [Number.NaN, 60, 35],
  ]) {
    assert.equal(normalizeNowPlayingCoverLevel(given), cover, `cover ${String(given)}`);
    assert.equal(normalizeNowPlayingVisualizerLevel(given), viz, `viz ${String(given)}`);
  }
  assert.equal(clampNowPlayingLevel(0), 1);
  assert.equal(clampNowPlayingLevel(101), 100);
  assert.equal(clampNowPlayingLevel('x'), 1);
  assert.equal(nowPlayingLevelOpacity(60), 0.6);
  assert.equal(nowPlayingLevelOpacity(100), 1);
  assert.equal(backgroundHasCover('cover'), true);
  assert.equal(backgroundHasCover('cover-visualizer'), true);
  assert.equal(backgroundHasCover('visualizer'), false);
  assert.equal(backgroundHasCover('off'), false);
  assert.equal(backgroundHasVisualizer('visualizer'), true);
  assert.equal(backgroundHasVisualizer('cover-visualizer'), true);
  assert.equal(backgroundHasVisualizer('cover'), false);
  assert.equal(backgroundHasVisualizer(undefined), false, 'the default is the cover');
  assert.deepEqual(nowPlayingDisplay({}), {
    background: 'cover', cover: true, visualizer: false, coverLevel: 60, visualizerLevel: 35, details: true, wikipedia: true, songArt: true, songArtPlacement: 'main', artFxBleed: false,
  });
  assert.equal(nowPlayingDisplay({ nowPlayingSongArtPlacement: 'side' }).songArtPlacement, 'side');
  assert.equal(nowPlayingDisplay({ nowPlayingSongArtPlacement: 'other' }).songArtPlacement, 'main');
  assert.equal(nowPlayingDisplay({ nowPlayingDetails: false }).details, false);
  assert.equal(nowPlayingDisplay({ nowPlayingArtFxBleed: true }).artFxBleed, true);
  assert.equal(nowPlayingDisplay(null).background, 'cover');
});

test('settings: the new fields are normalized, the old blur values kept, its off shown as Sharp', () => {
  const fresh = normalizeSettings({});
  assert.equal(fresh.nowPlayingBackground, 'cover');
  assert.equal(fresh.nowPlayingCoverLevel, 60);
  assert.equal(fresh.nowPlayingVisualizerLevel, 35);
  assert.equal(fresh.nowPlayingDetails, true);
  assert.equal(fresh.nowPlayingBackgroundBlur, 'medium');
  assert.equal(fresh.nowPlayingWikipedia, true);
  assert.equal(fresh.nowPlayingSongArt, true);
  assert.equal(fresh.nowPlayingSongArtPlacement, 'main');
  assert.equal(normalizeSettings({ nowPlayingSongArtPlacement: 'side' }).nowPlayingSongArtPlacement, 'side');
  assert.equal(normalizeSettings({ nowPlayingSongArtPlacement: 'nope' }).nowPlayingSongArtPlacement, 'main');
  assert.equal(nowPlayingDisplay(normalizeSettings({ nowPlayingSongArt: false })).songArt, false);
  assert.equal(normalizeSettings({ nowPlayingSongArt: 'false' }).nowPlayingSongArt, true);
  const saved = normalizeSettings({
    nowPlayingBackground: 'cover-visualizer', nowPlayingCoverLevel: 20, nowPlayingVisualizerLevel: '80',
    nowPlayingDetails: false, nowPlayingBackgroundBlur: 'off',
  });
  assert.equal(saved.nowPlayingBackground, 'cover-visualizer');
  assert.equal(saved.nowPlayingCoverLevel, 20);
  assert.equal(saved.nowPlayingVisualizerLevel, 80);
  assert.equal(saved.nowPlayingDetails, false);
  assert.equal(saved.nowPlayingBackgroundBlur, 'off');
  assert.equal(normalizeSettings({ nowPlayingDetails: 0 }).nowPlayingDetails, true, 'only an explicit false hides it');
  assert.equal(normalizeSettings({ nowPlayingBackground: 'nope' }).nowPlayingBackground, 'cover');
  assert.deepEqual(Object.keys(NOW_PLAYING_BACKGROUND_BLUR_LABELS), ['off', 'light', 'medium', 'strong']);
  assert.deepEqual(Object.values(NOW_PLAYING_BACKGROUND_BLUR_LABELS), ['Sharp', 'Light', 'Medium', 'Strong']);
});

test('named blur presets, aliases and percentages survive normalization', () => {
  for (const [input, stored, percent] of [
    ['off', 'off', 0], ['none', 'off', 0], ['light', 'light', 25], ['low', 'light', 25],
    ['soft', 'light', 25], ['subtle', 'light', 25], ['medium', 'medium', 50], ['strong', 'strong', 100], ['high', 'strong', 100],
    ['deep', 'strong', 100], [0, 0, 0], [37, 37, 37], ['84', 84, 84], [100, 100, 100],
    [101, 100, 100], [-1, 0, 0], ['__proto__', 'medium', 50], [null, 'medium', 50], [true, 'medium', 50],
  ]) {
    const saved = normalizeSettings({ nowPlayingBackgroundBlur: input });
    assert.equal(saved.nowPlayingBackgroundBlur, stored);
    assert.equal(nowPlayingBlurPercent(input), percent);
    assert.equal(normalizeSettings(saved).nowPlayingBackgroundBlur, stored);
  }
  for (const previous of ['off', 'invalid', undefined]) {
    assert.equal(normalizeSettings({ nowPlayingBackground: 'off', nowPlayingBackgroundLast: previous }).nowPlayingBackgroundLast, 'cover');
  }
});

test('wanted behind Now Playing: a Visualizer mode, the notice accepted, sound, not speech, no reduced motion', () => {
  const on = {
    settings: { nowPlayingBackground: 'visualizer', visualizerNoticeSeen: true },
    isPlaying: true, currentItem: { type: 'radio', tags: ['jazz'] },
  };
  assert.equal(nowPlayingVisualizerWanted(on), true);
  assert.equal(nowPlayingVisualizerWanted({ ...on, settings: { ...on.settings, nowPlayingBackground: 'cover-visualizer' } }), true);
  assert.equal(nowPlayingVisualizerWanted({ ...on, settings: { ...on.settings, nowPlayingBackground: 'cover' } }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, settings: { ...on.settings, nowPlayingBackground: undefined } }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, settings: { ...on.settings, visualizerNoticeSeen: false } }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, isPlaying: false }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, isPlaying: false }, { browserPlaying: true }), true);
  assert.equal(nowPlayingVisualizerWanted({ ...on, isPlaying: false, currentItem: null }, { browserPlaying: true }), true);
  assert.equal(nowPlayingVisualizerWanted({ ...on, currentItem: { type: 'radio', tags: ['talk radio'] } }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, currentItem: { type: 'audio', source: 'librivox' } }), false);
  assert.equal(nowPlayingVisualizerWanted({ ...on, currentItem: { type: 'tv', tags: ['speech'] } }), true);
  assert.equal(nowPlayingVisualizerWanted(on, { reducedMotion: true }), false);
  assert.equal(nowPlayingVisualizerWanted(null), false);
  assert.equal(prefersReducedMotion({ matchMedia: () => ({ matches: true }) }), true);
  assert.equal(prefersReducedMotion({ matchMedia: () => { throw new Error('no'); } }), false);
  assert.equal(prefersReducedMotion(undefined), false);
});

/* ---- The general backdrop controller ---- */

class FakeEl {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.parent = null;
    this.attrs = {};
    this.style = {};
    this.className = '';
    const names = new Set();
    this.classList = { add: (n) => names.add(n), remove: (n) => names.delete(n), contains: (n) => names.has(n) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...nodes) { for (const n of nodes) { n.remove(); n.parent = this; this.children.push(n); } }
  insertBefore(node, ref) {
    node.remove();
    node.parent = this;
    const at = this.children.indexOf(ref);
    if (at < 0) this.children.push(node); else this.children.splice(at, 0, node);
  }
  replaceChildren(...nodes) { for (const n of this.children) n.parent = null; this.children = []; this.append(...nodes); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((n) => n !== this); this.parent = null; }
}

function fakeApp({ settings = {}, isPlaying = true, mode = 'now-playing', currentItem = null } = {}) {
  const listeners = new Map();
  const app = {
    state: {
      settings: { nowPlayingBackground: 'visualizer', visualizerNoticeSeen: true, nowPlayingVisualizerLevel: 35, ...settings },
      isPlaying, mode, currentItem,
    },
    timers: [],
    mounts: [],
    loads: 0,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
    emit(event, payload) { for (const fn of [...(listeners.get(event) || [])]) fn(payload); },
    count() { let n = 0; for (const set of listeners.values()) n += set.size; return n; },
    set(partial) { Object.assign(app.state, partial); },
    settings(partial) { app.state.settings = { ...app.state.settings, ...partial }; app.emit('settings-change', app.state.settings); },
  };
  app.root = new FakeEl('div');
  app.scrim = new FakeEl('div');
  app.scrim.className = 'np-scrim';
  app.root.append(app.scrim);
  app.common = {
    state: () => app.state,
    on: app.on,
    save: app.settings,
    signal: () => 'the signal',
    onBrowser: null,
    browserPlaying: () => false,
    doc: { createElement: (tag) => new FakeEl(tag) },
    load: async () => {
      app.loads += 1;
      return {
        mountVisualizer(host, options) {
          const mount = { host, options, destroyed: 0, destroy() { mount.destroyed += 1; } };
          app.mounts.push(mount);
          return mount;
        },
      };
    },
    setTimer: (fn, ms) => { const timer = { fn, ms, cleared: false }; app.timers.push(timer); return timer; },
    clearTimer: (timer) => { timer.cleared = true; },
  };
  app.nowPlaying = {
    ...app.common,
    owner: 'now-playing',
    mode: 'now-playing',
    layerClass: 'np-viz-bg',
    activeClass: 'has-viz-bg',
    wanted: (appState, context) => nowPlayingVisualizerWanted(appState, context),
    armed: (appState) => backgroundHasVisualizer(appState.settings.nowPlayingBackground),
    level: (appState) => nowPlayingLevelOpacity(appState.settings.nowPlayingVisualizerLevel),
    insert: (parent, layer) => parent.insertBefore(layer, app.scrim),
    // As modes/now-playing.js: hand on to the tab, or to a Tuner showing it too.
    handoff: (appState, context) => appState.mode === 'visualizer'
      || (appState.mode === 'tuner' && tunerBackgroundWanted(appState, context)),
  };
  app.layer = (className = 'np-viz-bg') => app.root.children.find((n) => n.className === className) || null;
  return app;
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('attachVisualizerBackdrop: its own layer class, placed by insert, a background mount under its owner, opacity from level', async () => {
  const app = fakeApp();
  const detach = attachVisualizerBackdrop(app.root, app.nowPlaying);
  const layer = app.layer();
  assert.ok(layer);
  assert.deepEqual(app.root.children.map((n) => n.className), ['np-viz-bg', 'np-scrim'], 'under the scrim');
  assert.equal(layer.attrs['aria-hidden'], 'true');
  assert.equal(layer.inert, true);
  assert.equal(layer.style.opacity, '0.35');
  assert.equal(app.root.classList.contains('has-viz-bg'), true);
  await settle();
  assert.equal(app.mounts.length, 1);
  assert.equal(app.mounts[0].options.background, true, 'every owner but the tab is a background');
  assert.equal(visualizerHolder(), 'now-playing');
  app.settings({ nowPlayingVisualizerLevel: 70 });
  assert.equal(layer.style.opacity, '0.7');
  assert.equal(app.mounts[0].destroyed, 0);
  assert.equal(typeof detach.refresh, 'function');
  detach();
  assert.equal(app.mounts[0].destroyed, 1);
  assert.equal(app.layer(), null);
  assert.equal(app.root.classList.contains('has-viz-bg'), false);
  assert.equal(app.count(), 0);
  assert.equal(visualizerHolder(), null);
});

test('attachVisualizerBackdrop: the grace wait when only the sound stops, at once otherwise, refresh re-checks', async () => {
  const app = fakeApp();
  let reduced = false;
  const detach = attachVisualizerBackdrop(app.root, {
    ...app.nowPlaying,
    wanted: (appState, context) => nowPlayingVisualizerWanted(appState, { ...context, reducedMotion: reduced }),
  });
  await settle();
  app.set({ isPlaying: false });
  app.emit('playing-change', false);
  assert.equal(app.timers.at(-1).ms, 3000);
  assert.equal(app.mounts[0].destroyed, 0);
  app.set({ isPlaying: true });
  app.emit('playing-change', true);
  app.timers.at(-1).fn();
  assert.equal(app.mounts[0].destroyed, 0, 'playing again within the wait');
  // Reduced motion turned on: a refresh takes it away (armed: the wait, then gone).
  reduced = true;
  detach.refresh();
  app.timers.at(-1).fn();
  assert.equal(app.mounts[0].destroyed, 1);
  reduced = false;
  detach.refresh();
  await settle();
  assert.equal(app.mounts.length, 2);
  // A mode without the Visualizer: at once.
  app.settings({ nowPlayingBackground: 'cover' });
  assert.equal(app.mounts[1].destroyed, 1);
  detach();
  assert.equal(app.count(), 0);
});

test('attachVisualizerBackdrop: nothing made or loaded until wanted; another tab detaches it and its listeners', async () => {
  const app = fakeApp({ settings: { nowPlayingBackground: 'cover' } });
  let made = 0;
  const detach = attachVisualizerBackdrop(app.root, {
    ...app.nowPlaying, doc: { createElement: (tag) => { made += 1; return new FakeEl(tag); } },
  });
  await settle();
  assert.equal(made, 0);
  assert.equal(app.loads, 0);
  assert.equal(app.count(), 4, 'settings, playing, item and mode only');
  app.set({ mode: 'library' });
  app.emit('mode-change', 'library');
  assert.equal(app.count(), 0);
  detach();
  // Without a root or a wanted test: a no-op.
  const none = attachVisualizerBackdrop(null, app.nowPlaying);
  none();
  none.refresh();
});

test('the live Visualizer moves from the tab to Now Playing and on to the Tuner without a second load', async () => {
  const app = fakeApp({ mode: 'visualizer', settings: { tunerVisualizerBackground: true } });
  renderVisualizer(new FakeEl('main'), app.common);
  await settle();
  assert.equal(app.loads, 1);
  assert.equal(visualizerHolder(), 'tab');
  const session = app.mounts[0];
  // To Now Playing (it wants the Visualizer): handed over, same mount.
  app.set({ mode: 'now-playing' });
  app.emit('mode-change', 'now-playing');
  const detachNp = attachVisualizerBackdrop(app.root, app.nowPlaying);
  assert.equal(visualizerHolder(), 'now-playing');
  assert.equal(app.layer().children[0], session.host, 'the same root moved into the layer');
  await settle();
  assert.equal(app.loads, 1);
  assert.equal(session.destroyed, 0);
  // On to the Tuner, whose backdrop is on too: handed over again.
  app.set({ mode: 'tuner' });
  app.emit('mode-change', 'tuner');
  assert.equal(app.layer(), null, 'gone from Now Playing');
  const tunerRoot = new FakeEl('div');
  const detachTuner = attachTunerBackground(tunerRoot, { ...app.common, released: true });
  assert.equal(visualizerHolder(), 'tuner');
  await settle();
  assert.equal(session.destroyed, 0);
  assert.equal(app.loads, 1);
  detachTuner();
  detachNp();
  assert.equal(session.destroyed, 1);
  assert.equal(visualizerHolder(), null);
  assert.equal(app.count(), 0);
});

test('leaving Now Playing for a view that does not take it releases the Visualizer at once', async () => {
  const app = fakeApp();
  attachVisualizerBackdrop(app.root, app.nowPlaying);
  await settle();
  app.set({ mode: 'library' });
  app.emit('mode-change', 'library');
  assert.equal(app.mounts[0].destroyed, 1);
  assert.equal(visualizerHolder(), null);
  assert.equal(app.count(), 0);
});

test('holdVisualizerHandoff preserves the live Visualizer across an async cold tab load', async () => {
  const app = fakeApp({ mode: 'visualizer', settings: { tunerVisualizerBackground: true } });
  renderVisualizer(new FakeEl('main'), app.common);
  await settle();
  const session = app.mounts[0];
  const release = holdVisualizerHandoff();
  app.set({ mode: 'now-playing' });
  app.emit('mode-change', 'now-playing');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(session.destroyed, 0, 'handoff stays alive while cold tab module loads');
  const detachNp = attachVisualizerBackdrop(app.root, app.nowPlaying);
  release();
  await settle();
  assert.equal(app.loads, 1);
  assert.equal(session.destroyed, 0);
  assert.equal(visualizerHolder(), 'now-playing');
  detachNp();
  assert.equal(session.destroyed, 1);
});
