import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  DEFAULT_VISUALIZER_SHOW_SOURCE_MAP, VISUALIZER_SHOW_BUILTIN_IDS, VISUALIZER_SHOW_CUSTOM_MAX, VISUALIZER_SHOW_SETTING_KEYS,
  VISUALIZER_SHOW_SHUFFLE_CADENCES, VISUALIZER_SHOW_SIGNATURES_MAX, VISUALIZER_SHOW_SOURCE_KINDS, normalizeVisualizerExtras,
  normalizeVisualizerShowName, normalizeVisualizerShowSettings, normalizeVisualizerShowsCustom,
} from '../src/lib/visualizer-settings.js';
import {
  BUILTIN_SHOWS, SHOWS_TEXT, SHOW_CADENCE_CHOICES, SHOW_CODE_MAX, SHOW_CODE_PREFIX, SHOW_SETTING_KEYS, SHOW_SOURCE_LABELS,
  captureShowSettings, createShows, customShowId, decodeShowCode, encodeShowCode, pickNextShow, showSettingsPatch,
  trackSignatureKey,
} from '../src/visualizer/shows.js';
import { createHud } from '../src/visualizer/hud.js';
import { createVjControls } from '../src/visualizer/vj-controls.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { COMPILE_POLL_MS } from '../src/visualizer/scene-renderer.js';
import { SCENES } from '../src/visualizer/scenes.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle,
} from './helpers/visualizer-fakes.js';

/* Phase 3 of the show upgrade (docs/VISUALIZER_SHOW_IDEAS.md 1.3): Shows &
   Presets (shows.js), its settings, the source kind in modes/visualizer.js
   and its place in Stage & VJ Controls. No GPU; fake clocks. */

const BRITISH_RE = /colour|favourite|centre|grey|licence/i;
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lines = (file) => (read(file).match(/\n/g) || []).length;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const change = (node, value) => {
  if (typeof value === 'boolean') node.checked = value;
  else node.value = value;
  node.dispatchEvent(new Event('change'));
};
const click = (node) => node.dispatchEvent(new Event('click'));
/** 120 BPM: a beat every 500 ms, four to the bar. */
const musicAt = (ms) => {
  const beats = ms / 500;
  return { live: true, confidence: 0.9, beats, beatInBar: (Math.floor(beats) % 4) + 1 };
};
const local = (id, title) => ({
  id, title, subtitle: '', station: '', artworkUrl: '', isLiveRadio: false, icyTitle: '', sourceKind: 'local',
});
const radio = (id, icy = '', station = 'Jazz FM') => ({
  id, title: icy || station, subtitle: icy ? station : '', station, artworkUrl: '', isLiveRadio: true, icyTitle: icy, sourceKind: 'radio',
});
const browser = (id, title) => ({ ...local(id, title), sourceKind: 'browser' });

/* ---------------- The isolated module ---------------- */

function fakePanel() {
  const { doc } = fakeDocWithElements();
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const listen = (target, name, fn, options) => target.addEventListener(name, fn, options);
  const selectField = (label, className, choices) => {
    const select = el('select', className, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    const field = el('label');
    field.append(select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const box = el('input', className, { type: 'checkbox' });
    const field = el('label');
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  return { doc, el, listen, selectField, checkField };
}

function makeShows({ settings = {}, track = null, seed = 3, clipboard = undefined, debounce = 100 } = {}) {
  const h = createClockHarness();
  const panel = fakePanel();
  let current = normalizeSettings(settings);
  const saves = [];
  const announced = [];
  const env = { held: false, background: false, started: true, live: true, music: null, track };
  const trackListeners = new Set();
  let shows = null;
  const saveSettings = (partial) => {
    saves.push(partial);
    current = normalizeSettings({ ...current, ...partial });
    shows?.applySettings(normalizeVisualizerExtras(current));
  };
  shows = createShows({
    ...panel,
    extras: normalizeVisualizerExtras(current),
    getSettings: () => current,
    saveSettings,
    setTimer: h.io.setTimer,
    clearTimer: h.io.clearTimer,
    clock: h.io.clock,
    background: () => env.background,
    started: () => env.started,
    held: () => env.held,
    live: () => env.live,
    music: () => env.music,
    announce: (text) => announced.push(text),
    random: seededRandom(seed),
    getTrackInfo: () => env.track,
    subscribeTrackInfo: (fn) => { trackListeners.add(fn); return () => trackListeners.delete(fn); },
    win: clipboard === undefined ? {} : { navigator: { clipboard } },
    icyDebounceMs: debounce,
  });
  const r = {
    h, shows, env, saves, announced, trackListeners,
    get current() { return current; },
    play(next) { env.track = next; for (const fn of [...trackListeners]) fn(); },
    /** One drawn frame, its queued change made. */
    async frame() { shows.tick(); await flush(); },
    /** `ms` of frames every `frameMs`, the music at 120 BPM unless `beats` is false. */
    async run(ms, { frameMs = 50, beats = true } = {}) {
      const end = h.now + ms;
      while (h.now < end) {
        h.run(frameMs);
        env.music = beats ? musicAt(h.now) : null;
        shows.tick();
        await flush();
      }
    },
  };
  return r;
}

/* ---------------- Settings ---------------- */

test('settings: Shows default to Manual / Custom with every automation off; an earlier profile sees no change', () => {
  const extras = normalizeVisualizerExtras({});
  assert.equal(extras.visualizerShow, 'custom');
  assert.deepEqual(extras.visualizerShowsCustom, []);
  assert.equal(extras.visualizerShowShuffle, false);
  assert.deepEqual(extras.visualizerShowShufflePool, [...VISUALIZER_SHOW_BUILTIN_IDS], 'all five built-in Shows until chosen');
  assert.equal(extras.visualizerShowShuffleCadence, 'track');
  assert.equal(extras.visualizerShowAutoSource, false);
  assert.deepEqual(extras.visualizerShowSourceMap, {
    radio: 'chill_ambient', browser: 'club_wild', local: 'pure_psychedelic', audiobook: 'chill_ambient', other: 'none',
  });
  assert.equal(extras.visualizerShowSignatureOn, false);
  assert.deepEqual(extras.visualizerShowSignatures, {});
  assert.deepEqual([...VISUALIZER_SHOW_BUILTIN_IDS], ['chill_ambient', 'club_wild', 'retro_vj', 'showcase_3d', 'pure_psychedelic']);
  assert.deepEqual([...VISUALIZER_SHOW_SHUFFLE_CADENCES], ['track', 'bars16', 'bars32', 'bars64', 'min2', 'min5']);
  assert.deepEqual([...VISUALIZER_SHOW_SOURCE_KINDS], ['radio', 'browser', 'local', 'audiobook', 'other']);
  assert.equal(VISUALIZER_SHOW_CUSTOM_MAX, 24);
  assert.equal(VISUALIZER_SHOW_SIGNATURES_MAX, 128);
  for (const list of [VISUALIZER_SHOW_BUILTIN_IDS, VISUALIZER_SHOW_SHUFFLE_CADENCES, VISUALIZER_SHOW_SOURCE_KINDS, DEFAULT_VISUALIZER_SHOW_SOURCE_MAP]) {
    assert.ok(Object.isFrozen(list));
  }
  // An earlier profile: its settings come through as they were.
  const older = { visualizerShuffle: true, visualizerShuffleBars: 8, visualizerFx: true, visualizerClipMode: 'blend', visualizer3dOn: true };
  const kept = normalizeSettings(older);
  for (const [key, value] of Object.entries(older)) assert.equal(kept[key], value, key);
  assert.equal(kept.visualizerShow, 'custom');
  assert.equal(kept.visualizerShowShuffle, false);
});

test('settings: every Show field is checked; unknown ids, unsafe keys and oversize lists are dropped', () => {
  const settings = { ...BUILTIN_SHOWS[1].settings, visualizerQuality: 'high', visualizerFavourites: ['plasma'], visualizerFxFlash: true, __proto__x: 1 };
  const customs = normalizeVisualizerShowsCustom([
    { id: 'custom_mine', name: '  My   Show  ', settings },
    { id: 'custom_mine', name: 'Twice', settings: {} },
    { id: 'club_wild', name: 'Not custom', settings: {} },
    { id: 'custom_x', name: '', settings: {} },
    { id: 'custom:two', name: 'Second', settings: 'oops' },
    null, 'text', [],
  ]);
  assert.deepEqual(customs.map((show) => [show.id, show.name]), [['custom_mine', 'My Show'], ['custom:two', 'Second']]);
  assert.deepEqual(Object.keys(customs[0].settings), [...VISUALIZER_SHOW_SETTING_KEYS], 'only the Show keys, nothing else');
  assert.deepEqual(customs[1].settings, normalizeVisualizerShowSettings({}), 'not an object: the defaults');
  assert.equal(normalizeVisualizerShowsCustom(Array.from({ length: 40 }, (_, n) => ({ id: `custom_s${n}`, name: `S${n}`, settings: {} }))).length, 24);
  assert.equal(normalizeVisualizerShowName('x'.repeat(80)).length, 48);
  assert.equal(normalizeVisualizerShowName(`A${String.fromCharCode(0)}B${String.fromCharCode(10)}C`), 'A B C');
  assert.equal(normalizeVisualizerShowName(7), '');

  const base = { visualizerShowsCustom: [{ id: 'custom_mine', name: 'Mine', settings: {} }] };
  const pick = (more) => normalizeVisualizerExtras({ ...base, ...more });
  assert.equal(pick({ visualizerShow: 'custom_mine' }).visualizerShow, 'custom_mine');
  assert.equal(pick({ visualizerShow: 'club_wild' }).visualizerShow, 'club_wild');
  for (const bad of ['custom_gone', 'Club', '', null, 3, 'none']) assert.equal(pick({ visualizerShow: bad }).visualizerShow, 'custom', String(bad));
  assert.deepEqual(pick({ visualizerShowShufflePool: ['retro_vj', 'retro_vj', 'custom_mine', 'custom_gone', 7] }).visualizerShowShufflePool, ['retro_vj', 'custom_mine']);
  assert.deepEqual(pick({ visualizerShowShufflePool: [] }).visualizerShowShufflePool, [], 'every Show unchecked stays so');
  assert.deepEqual(pick({ visualizerShowShufflePool: 'all' }).visualizerShowShufflePool, [...VISUALIZER_SHOW_BUILTIN_IDS]);
  for (const cadence of VISUALIZER_SHOW_SHUFFLE_CADENCES) assert.equal(pick({ visualizerShowShuffleCadence: cadence }).visualizerShowShuffleCadence, cadence);
  for (const bad of ['bars8', 16, null]) assert.equal(pick({ visualizerShowShuffleCadence: bad }).visualizerShowShuffleCadence, 'track');
  for (const [input, expected] of [[true, true], ['true', false], [1, false], [undefined, false]]) {
    assert.equal(pick({ visualizerShowShuffle: input }).visualizerShowShuffle, expected);
    assert.equal(pick({ visualizerShowAutoSource: input }).visualizerShowAutoSource, expected);
    assert.equal(pick({ visualizerShowSignatureOn: input }).visualizerShowSignatureOn, expected);
  }
  assert.deepEqual(pick({ visualizerShowSourceMap: { radio: 'custom_mine', browser: 'none', local: 'custom_gone', audiobook: 7, junk: 'club_wild' } }).visualizerShowSourceMap, {
    radio: 'custom_mine', browser: 'none', local: 'pure_psychedelic', audiobook: 'chill_ambient', other: 'none',
  });
  const pins = Object.fromEntries(Array.from({ length: 140 }, (_, n) => [`t${n}|Song ${n}`, 'club_wild']));
  pins['x'.repeat(181)] = 'club_wild';
  pins['bad|show'] = 'custom_gone';
  const kept = pick({ visualizerShowSignatures: pins }).visualizerShowSignatures;
  assert.equal(Object.keys(kept).length, 128, 'at most 128 pins');
  assert.equal(kept['t0|Song 0'], undefined, 'the oldest went');
  assert.equal(kept['t139|Song 139'], 'club_wild');
  assert.deepEqual(pick({ visualizerShowSignatures: ['x'] }).visualizerShowSignatures, {});
  // Kept by the saved settings and back.
  const back = normalizeSettings({ ...base, visualizerShow: 'custom_mine', visualizerShowShuffle: true, visualizerShowShuffleCadence: 'min5' });
  assert.deepEqual([back.visualizerShow, back.visualizerShowShuffle, back.visualizerShowShuffleCadence], ['custom_mine', true, 'min5']);
});

/* ---------------- Source kind ---------------- */

test('currentTrackInfo: sourceKind for radio, Browser, audiobooks, local files and the rest (not enumerable)', async () => {
  const { currentTrackInfo, trackSourceKind } = await import('../src/modes/visualizer.js');
  const { makeLiveBrowserItem } = await import('../src/lib/browser-client.js');
  const state = (item) => () => ({ currentItem: item });
  const none = () => null;
  const kind = (item, song = none) => currentTrackInfo(state(item), song).sourceKind;
  assert.equal(kind({ id: 'radio-browser:1', title: 'Jazz FM', type: 'radio', delivery: 'live' }), 'radio');
  assert.equal(kind({ id: 'x:1', title: 'Stream', type: 'audio' }, () => ({ itemId: 'x:1', title: 'A - B' })), 'radio', 'a station announcing songs');
  assert.equal(kind(makeLiveBrowserItem({ url: 'https://www.example.com/watch?v=1', media_title: 'Set' })), 'browser');
  assert.equal(kind({ id: 'b:1', title: 'Page', source: 'browser' }), 'browser');
  assert.equal(kind({ id: 'lv:1', title: 'Book', source: 'librivox' }), 'audiobook');
  assert.equal(kind({ id: 'a:1', title: 'Book', type: 'audiobook' }), 'audiobook');
  assert.equal(kind({ id: 'a:2', title: 'Book', kind: 'audiobook' }), 'audiobook');
  assert.equal(kind({ id: 'c:1', title: 'Ch 1', _extra: { computer: { kind: 'audiobook' } } }), 'audiobook');
  assert.equal(kind({ id: 'c:2', title: 'Ch 2', _extra: { computer: { mediaType: 'audiobook' } } }), 'audiobook');
  assert.equal(kind({ id: 'c:3', title: 'So What', _extra: { computer: { artist: 'Miles' } } }), 'local');
  assert.equal(kind({ id: 'c:4', title: 'Song', source: 'computer' }), 'local');
  assert.equal(kind({ id: 'ia:1', title: 'Concert', source: 'internet-archive' }), 'other');
  assert.equal(kind({ id: 'pod:1', title: 'Episode', type: 'podcast' }), 'other');
  const info = currentTrackInfo(state({ id: 'c:3', title: 'So What', _extra: { computer: {} } }), none);
  assert.equal(Object.keys(info).includes('sourceKind'), false, 'the Track Toast\'s shape is unchanged');
  assert.deepEqual(Object.keys(info), ['id', 'title', 'subtitle', 'station', 'artworkUrl', 'isLiveRadio', 'icyTitle']);
  assert.equal(trackSourceKind(null), 'other');
  assert.equal(currentTrackInfo(state(null), none), null);
});

/* ---------------- The built-in Shows ---------------- */

test('built-in Shows: five, every Show key valid, round-tripping through normalizeVisualizerExtras with no fallback', () => {
  assert.deepEqual(BUILTIN_SHOWS.map((show) => show.id), [...VISUALIZER_SHOW_BUILTIN_IDS]);
  assert.deepEqual(BUILTIN_SHOWS.map((show) => show.name), ['Chill Ambient', 'Club / Wild', 'Retro VJ', '3D Showcase', 'Pure Psychedelic']);
  assert.equal(SHOW_SETTING_KEYS, VISUALIZER_SHOW_SETTING_KEYS);
  for (const forbidden of ['visualizerFxFlash', 'visualizerFavourites', 'visualizerClipSaved', 'visualizer3dSaved', 'visualizerClipHidden',
    'visualizer3dHidden', 'visualizerQuality', 'visualizerFps', 'visualizerBrightness', 'visualizerHudAutoHide', 'visualizerToastMode',
    'visualizerClipQuery', 'visualizer3dQuery', 'visualizerClipSources', 'visualizer3dSources', 'visualizerFxFavourites', 'visualizerOverlayFavourites']) {
    assert.equal(SHOW_SETTING_KEYS.includes(forbidden), false, forbidden);
  }
  const looks = new Set();
  for (const show of BUILTIN_SHOWS) {
    assert.ok(Object.isFrozen(show) && Object.isFrozen(show.settings));
    assert.deepEqual(Object.keys(show.settings).sort(), [...SHOW_SETTING_KEYS].sort(), show.id);
    assert.deepEqual(normalizeVisualizerShowSettings(show.settings), { ...show.settings }, `${show.id}: the Show normalizer keeps every value`);
    const extras = normalizeVisualizerExtras(showSettingsPatch(show.settings));
    for (const key of SHOW_SETTING_KEYS) assert.deepEqual(extras[key], show.settings[key], `${show.id}.${key}`);
    assert.ok(show.description && !BRITISH_RE.test(show.description));
    looks.add(JSON.stringify(show.settings));
  }
  assert.equal(looks.size, 5, 'five different Shows');
  const by = Object.fromEntries(BUILTIN_SHOWS.map((show) => [show.id, show.settings]));
  assert.deepEqual([by.chill_ambient.visualizerShuffleCost, by.chill_ambient.visualizerShuffleBars, by.chill_ambient.visualizerFxIntensity,
    by.chill_ambient.visualizerClipMode, by.chill_ambient.visualizerOverlays, by.chill_ambient.visualizer3dOn, by.chill_ambient.visualizerDrift,
    by.chill_ambient.visualizerColorTravel], ['light', 32, 'subtle', 'scenes', false, false, true, true]);
  assert.deepEqual([by.club_wild.visualizerShuffleBars, by.club_wild.visualizerClipMode, by.club_wild.visualizerClipStyle, by.club_wild.visualizerClipFit,
    by.club_wild.visualizerClipBars, by.club_wild.visualizerFxIntensity, by.club_wild.visualizerFxTiming, by.club_wild.visualizerOverlayDensity,
    by.club_wild.visualizerOverlayMotion, by.club_wild.visualizerOverlayTiming, by.club_wild.visualizer3dOn, by.club_wild.visualizer3dStyle,
    by.club_wild.visualizer3dDance, by.club_wild.visualizer3dMorph, by.club_wild.visualizer3dBars],
  [8, 'mix', 'shuffle', 'shuffle', 8, 'strong', 4, 'wild', 'shuffle', 8, true, 'shuffle', 'shuffle', 'shuffle', 8]);
  assert.deepEqual([by.retro_vj.visualizerShuffleBars, by.retro_vj.visualizerClipMode, by.retro_vj.visualizerClipStyle, by.retro_vj.visualizerClipBlend,
    by.retro_vj.visualizerClipBlendAmount, by.retro_vj.visualizerClipBars, by.retro_vj.visualizerFxTiming, by.retro_vj.visualizerOverlayTiming,
    by.retro_vj.visualizer3dOn], [16, 'blend', 'poster_crt', 'screen', 65, 8, 8, 16, false]);
  assert.deepEqual([by.showcase_3d.visualizerShuffleCost, by.showcase_3d.visualizerClipMode, by.showcase_3d.visualizerFxIntensity,
    by.showcase_3d.visualizerOverlays, by.showcase_3d.visualizer3dOn, by.showcase_3d.visualizer3dBars, by.showcase_3d.visualizer3dOpacity],
  ['light', 'scenes', 'subtle', false, true, 8, 100]);
  assert.deepEqual([by.pure_psychedelic.visualizerFxDensity, by.pure_psychedelic.visualizerFxTiming, by.pure_psychedelic.visualizerOverlayDensity,
    by.pure_psychedelic.visualizerOverlayGlow, by.pure_psychedelic.visualizerOverlayMotion, by.pure_psychedelic.visualizerClipMode,
    by.pure_psychedelic.visualizer3dOn], ['wild', 8, 'wild', true, 'shuffle', 'scenes', false]);
});

test('applying a Show saves only its keys: favorites, My Clips, 3D models, quality, buttons and Track Toast stay', async () => {
  const user = {
    visualizerQuality: 'high', visualizerFps: 60, visualizerBrightness: 70, visualizerFavourites: ['plasma:1'],
    visualizerClipSaved: [{ id: 'c1', source: 'nasa', title: 'Moon', url: 'https://example.test/m.mp4' }], visualizerClipHidden: ['h1'],
    visualizer3dSaved: [{ id: 'm1', source: 'builtin', title: 'Cube', format: 'builtin' }], visualizer3dHidden: ['m2'],
    visualizerHudAutoHide: 5, visualizerVjKeys: false, visualizerToastMode: 'always', visualizerToastPosition: 'top-right',
    visualizerFxFlash: true, visualizerOverlayStyles: { rings: 2 }, visualizerClipQuery: 'ocean', visualizerOverlaySet: ['rings'],
  };
  const r = makeShows({ settings: user });
  const before = normalizeSettings(user);
  const allowed = new Set([...SHOW_SETTING_KEYS, 'visualizerOverlaySet', 'visualizerShow']);
  for (const show of BUILTIN_SHOWS) {
    assert.equal(r.shows.chooseShow(show.id), true);
    const saved = r.saves.at(-1);
    for (const key of Object.keys(saved)) assert.ok(allowed.has(key), `${show.id}: ${key} is not a Show key`);
    assert.equal(r.current.visualizerShow, show.id);
    assert.equal(r.shows.active, show.id);
    assert.equal(r.shows.controls.show.value, show.id);
    for (const key of Object.keys(user)) {
      if (key === 'visualizerOverlaySet') continue;
      assert.deepEqual(r.current[key], before[key], `${show.id} kept ${key}`);
    }
    assert.deepEqual(captureShowSettings(r.current), normalizeVisualizerShowSettings(show.settings));
    assert.equal(r.shows.controls.description.textContent, show.description, 'not changed since chosen');
  }
  // Manual / Custom changes nothing but the choice.
  const count = r.saves.length;
  change(r.shows.controls.show, 'custom');
  assert.deepEqual(r.saves.slice(count), [{ visualizerShow: 'custom' }]);
  assert.equal(r.current.visualizer3dOn, BUILTIN_SHOWS.at(-1).settings.visualizer3dOn, 'the last Show\'s settings stay');
  // A setting changed by hand: the description says so.
  r.shows.chooseShow('club_wild');
  r.shows.applySettings(normalizeVisualizerExtras({ ...r.current, visualizerFxIntensity: 'subtle' }));
  assert.match(r.shows.controls.description.textContent, /Changed since/);
  r.shows.destroy();
});

/* ---------------- Saved Shows ---------------- */

test('saved Shows: save the current setup, update by name, select it, delete it (pool, source map and pins cleaned up)', () => {
  const r = makeShows({ settings: { visualizerShuffle: true, visualizerShuffleBars: 4, visualizerFx: true, visualizerOverlaySet: ['rings'] }, track: local('c1', 'One') });
  const { shows } = r;
  assert.equal(shows.controls.remove.disabled, true, 'nothing to delete on Manual');
  click(shows.controls.save);
  assert.equal(shows.controls.status.textContent, SHOWS_TEXT.needName);
  shows.controls.name.value = '  Late Night  ';
  click(shows.controls.save);
  assert.equal(shows.active, 'custom_late_night');
  assert.equal(shows.controls.name.value, '', 'the name field is emptied');
  assert.equal(shows.controls.status.textContent, 'Saved "Late Night"');
  assert.deepEqual(shows.customs.map((show) => [show.id, show.name]), [['custom_late_night', 'Late Night']]);
  assert.equal(shows.customs[0].settings.visualizerShuffleBars, 4);
  assert.deepEqual(shows.customs[0].settings.visualizerOverlaySetAll, ['rings']);
  assert.ok(r.current.visualizerShowShufflePool.includes('custom_late_night'), 'checked in the Show Shuffle pool');
  assert.ok(shows.poolBox('custom_late_night'), 'a box in the pool list');
  assert.equal(shows.poolBox('custom_late_night').checked, true);
  assert.equal(shows.controls.remove.disabled, false);
  // In every Show list.
  const optionValues = (select) => select.children.flatMap((child) => (child.tagName === 'OPTGROUP' ? child.children : [child])).map((o) => o.value);
  assert.ok(optionValues(shows.controls.show).includes('custom_late_night'));
  assert.ok(optionValues(shows.controls.sourceMap.radio).includes('custom_late_night'));
  // The same name again updates it.
  r.current.visualizerShuffleBars = 32;
  assert.equal(shows.saveCurrent('late night'), 'custom_late_night');
  assert.equal(shows.customs.length, 1);
  assert.equal(shows.customs[0].settings.visualizerShuffleBars, 32);
  assert.equal(shows.controls.status.textContent, 'Updated "late night"');
  // Another one of the same slug gets its own id.
  assert.equal(customShowId('Late Night!', ['custom_late_night']), 'custom_late_night_2');
  assert.equal(customShowId('', []), 'custom_show');
  // Pinned, mapped, in the pool: deleting cleans every place.
  shows.chooseShow('custom_late_night');
  shows.pin();
  change(shows.controls.sourceMap.radio, 'custom_late_night');
  assert.equal(r.current.visualizerShowSourceMap.radio, 'custom_late_night');
  assert.equal(Object.values(r.current.visualizerShowSignatures).includes('custom_late_night'), true);
  click(shows.controls.remove);
  assert.equal(shows.active, 'custom');
  assert.deepEqual(r.current.visualizerShowsCustom, []);
  assert.equal(r.current.visualizerShowShufflePool.includes('custom_late_night'), false);
  assert.equal(r.current.visualizerShowSourceMap.radio, 'none');
  assert.deepEqual(r.current.visualizerShowSignatures, {});
  assert.equal(shows.poolBox('custom_late_night'), null);
  assert.equal(shows.controls.status.textContent, 'Deleted "late night"', 'the name typed last');
  assert.equal(shows.deleteShow('club_wild'), false, 'a built-in Show cannot be deleted');
  // At most 24.
  for (let n = 0; n < VISUALIZER_SHOW_CUSTOM_MAX; n += 1) shows.saveCurrent(`Show ${n}`);
  assert.equal(shows.customs.length, 24);
  assert.equal(shows.saveCurrent('One more'), null);
  assert.equal(shows.controls.status.textContent, SHOWS_TEXT.full);
  shows.destroy();
});

/* ---------------- Share codes ---------------- */

test('share codes: round trip, short, ASCII; damaged, foreign, oversized and tampered codes refused or cleaned', () => {
  for (const show of BUILTIN_SHOWS) {
    const code = encodeShowCode(show);
    assert.ok(code.startsWith(SHOW_CODE_PREFIX));
    assert.match(code, /^OME-SHOW-1:[A-Za-z0-9_-]+$/, 'URL-safe and ASCII');
    assert.ok(code.length < 1000, `${show.id}: ${code.length} characters`);
    const back = decodeShowCode(code);
    assert.equal(back.ok, true);
    assert.equal(back.name, show.name);
    assert.deepEqual(back.settings, { ...show.settings });
    assert.deepEqual(back.dropped, []);
  }
  const unicode = decodeShowCode(encodeShowCode({ name: 'Nuit d\u00e9t\u00e9 \u2728', settings: { visualizerOverlaySetAll: ['rings~s', 'petals'] } }));
  assert.equal(unicode.name, 'Nuit d\u00e9t\u00e9 \u2728');
  assert.deepEqual(unicode.settings.visualizerOverlaySetAll, ['rings~s', 'petals']);
  assert.equal(decodeShowCode(`  ${encodeShowCode(BUILTIN_SHOWS[0])}\n`).ok, true, 'spaces and line breaks around it are fine');
  // Refused, with words to show.
  const wrap = (payload) => `${SHOW_CODE_PREFIX}${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  const cases = [
    [undefined, SHOWS_TEXT.codeEmpty], ['', SHOWS_TEXT.codeEmpty], ['   ', SHOWS_TEXT.codeEmpty],
    ['HELLO:abc', SHOWS_TEXT.codePrefix], [`${SHOW_CODE_PREFIX}`, SHOWS_TEXT.codeBroken], [`${SHOW_CODE_PREFIX}!!!`, SHOWS_TEXT.codeBroken],
    [`${SHOW_CODE_PREFIX}${Buffer.from('not json').toString('base64url')}`, SHOWS_TEXT.codeBroken],
    [`${SHOW_CODE_PREFIX}${Buffer.from([0xff, 0xfe, 0x7b]).toString('base64url')}`, SHOWS_TEXT.codeBroken],
    [wrap([1, 2]), SHOWS_TEXT.codeBroken], [wrap({ v: 2, n: 'X', s: {} }), SHOWS_TEXT.codeVersion], [wrap({ v: '1', n: 'X', s: {} }), SHOWS_TEXT.codeBroken],
    [wrap({ v: 1, n: '   ', s: {} }), SHOWS_TEXT.codeName], [wrap({ v: 1, n: 'X', s: [] }), SHOWS_TEXT.codeBroken],
    [wrap({ v: 1, n: 'X' }), SHOWS_TEXT.codeBroken], [`${SHOW_CODE_PREFIX}${'A'.repeat(SHOW_CODE_MAX)}`, SHOWS_TEXT.codeLong],
  ];
  for (const [code, error] of cases) {
    const result = decodeShowCode(code);
    assert.equal(result.ok, false, String(code).slice(0, 40));
    assert.equal(result.error, error, String(code).slice(0, 40));
    assert.doesNotMatch(result.error, BRITISH_RE);
  }
  // Tampered: unknown keys dropped, bad values back to their defaults.
  const tampered = decodeShowCode(wrap({
    v: 1, n: 'Hack', s: { visualizerFxFlash: true, visualizerQuality: 'very_high', visualizerFavourites: ['x'], visualizerShuffleBars: 999, visualizer3dStyle: '<script>', visualizerClipMode: 'blend' },
  }));
  assert.equal(tampered.ok, true);
  assert.deepEqual(tampered.dropped.sort(), ['visualizerFavourites', 'visualizerFxFlash', 'visualizerQuality']);
  assert.deepEqual(Object.keys(tampered.settings), [...SHOW_SETTING_KEYS]);
  assert.equal(tampered.settings.visualizerShuffleBars, 16);
  assert.equal(tampered.settings.visualizer3dStyle, 'chrome');
  assert.equal(tampered.settings.visualizerClipMode, 'blend');
});

test('share codes in the panel: copy (clipboard or the code shown), import selects and applies it, errors said', async () => {
  const written = [];
  const r = makeShows({ clipboard: { writeText: async (text) => { written.push(text); } } });
  r.shows.chooseShow('retro_vj');
  click(r.shows.controls.copy);
  await flush();
  assert.deepEqual(written, [encodeShowCode(BUILTIN_SHOWS[2])]);
  assert.equal(r.shows.controls.status.textContent, SHOWS_TEXT.copied);
  assert.equal(r.shows.controls.code.hidden, false);
  assert.equal(r.shows.controls.code.value, written[0]);
  r.shows.destroy();

  const denied = makeShows({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  await denied.shows.copyCode();
  assert.equal(denied.shows.controls.status.textContent, SHOWS_TEXT.copyBelow, 'refused: the code is shown to copy by hand');
  assert.ok(decodeShowCode(denied.shows.controls.code.value).ok, 'Manual: the current setup\'s code');
  denied.shows.destroy();

  const none = makeShows();
  assert.equal(await none.shows.copyCode(), false);
  assert.equal(none.shows.controls.status.textContent, SHOWS_TEXT.copyBelow);
  // Import.
  none.shows.controls.importCode.value = 'garbage';
  click(none.shows.controls.import);
  assert.equal(none.shows.controls.status.textContent, SHOWS_TEXT.codePrefix);
  assert.equal(none.shows.customs.length, 0);
  const code = encodeShowCode({ name: 'Friend\'s Show', settings: BUILTIN_SHOWS[1].settings });
  none.shows.controls.importCode.value = code;
  none.shows.controls.importCode.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  assert.equal(none.shows.active, 'custom_friend_s_show');
  assert.equal(none.shows.controls.status.textContent, 'Imported "Friend\'s Show"');
  assert.equal(none.shows.controls.importCode.value, '');
  assert.equal(none.current.visualizerClipMode, 'mix', 'applied at once');
  assert.equal(none.current.visualizer3dOn, true);
  assert.ok(none.current.visualizerShowShufflePool.includes('custom_friend_s_show'));
  assert.equal(none.shows.importCode(code), 'custom_friend_s_show_2', 'the same code twice: its own id');
  none.shows.destroy();
});

/* ---------------- Show Shuffle ---------------- */

test('Show Shuffle pool: checked in and out, never the same Show twice in a row, fewer than two: all built-in Shows', async () => {
  const random = seededRandom(9);
  let current = 'club_wild';
  for (let n = 0; n < 300; n += 1) {
    const { id, fellBack } = pickNextShow(['club_wild', 'retro_vj', 'chill_ambient'], current, random);
    assert.notEqual(id, current);
    assert.equal(fellBack, false);
    current = id;
  }
  const two = new Set();
  for (let n = 0; n < 20; n += 1) two.add(pickNextShow(['club_wild', 'retro_vj'], 'club_wild', random).id);
  assert.deepEqual([...two], ['retro_vj']);
  for (const pool of [[], ['retro_vj']]) {
    const { id, fellBack } = pickNextShow(pool, 'retro_vj', random);
    assert.equal(fellBack, true);
    assert.ok(VISUALIZER_SHOW_BUILTIN_IDS.includes(id) && id !== 'retro_vj');
  }
  assert.ok(VISUALIZER_SHOW_BUILTIN_IDS.includes(pickNextShow([], 'custom', () => 0.9999999).id));

  const r = makeShows();
  const { shows } = r;
  assert.equal([...VISUALIZER_SHOW_BUILTIN_IDS].every((id) => shows.poolBox(id).checked), true, 'all five checked by default');
  change(shows.poolBox('club_wild'), false);
  change(shows.poolBox('showcase_3d'), false);
  change(shows.poolBox('pure_psychedelic'), false);
  assert.deepEqual(r.current.visualizerShowShufflePool, ['chill_ambient', 'retro_vj']);
  assert.equal(shows.controls.poolNote.hidden, true);
  let last = shows.active;
  for (let n = 0; n < 8; n += 1) {
    click(shows.controls.next);
    assert.ok(['chill_ambient', 'retro_vj'].includes(shows.active));
    assert.notEqual(shows.active, last);
    last = shows.active;
  }
  assert.equal(r.announced.at(-1), SHOWS_TEXT.applied(BUILTIN_SHOWS.find((show) => show.id === last).name), 'a short message over the picture');
  change(shows.poolBox('retro_vj'), false);
  assert.equal(shows.controls.poolNote.hidden, false, 'one checked: the note says what happens');
  click(shows.controls.next);
  assert.match(shows.controls.status.textContent, /all built-in Shows are used/);
  change(shows.poolBox('club_wild'), true);
  assert.deepEqual(r.current.visualizerShowShufflePool, ['chill_ambient', 'club_wild'], 'kept in the list\'s order');
  // Cadence choices and labels.
  assert.deepEqual(SHOW_CADENCE_CHOICES.map(([value]) => value), [...VISUALIZER_SHOW_SHUFFLE_CADENCES]);
  assert.deepEqual(SHOW_CADENCE_CHOICES.map(([, label]) => label), ['Every track', 'Every 16 bars', 'Every 32 bars', 'Every 64 bars', 'Every 2 minutes', 'Every 5 minutes']);
  assert.equal(shows.controls.cadence.disabled, true, 'Show Shuffle off: its cadence waits');
  change(shows.controls.shuffle, true);
  assert.equal(shows.controls.cadence.disabled, false);
  assert.equal(r.current.visualizerShowShuffle, true);
  shows.destroy();
});

test('Show Shuffle by bars: 16, 32 and 64 bars on the beat; a bar every 2 s without one; nothing while paused', async () => {
  for (const [cadence, count] of [['bars16', 16], ['bars32', 32], ['bars64', 64]]) {
    const r = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: cadence } });
    const barMs = 2000;
    await r.run(count * barMs - 1000);
    assert.equal(r.shows.stats.rotations, 0, `${cadence}: not before ${count} bars`);
    await r.run(2000);
    assert.equal(r.shows.stats.rotations, 1, `${cadence}: after ${count} bars`);
    assert.notEqual(r.shows.active, 'custom');
    await r.run(count * barMs);
    assert.equal(r.shows.stats.rotations, 2, `${cadence}: again ${count} bars later`);
    r.shows.destroy();
  }
  const beatless = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' } });
  await beatless.run(31000, { beats: false });
  assert.equal(beatless.shows.stats.rotations, 0);
  await beatless.run(1500, { beats: false });
  assert.equal(beatless.shows.stats.rotations, 1, 'no beat: a bar every 2 s');
  beatless.env.live = false;
  await beatless.run(60000);
  assert.equal(beatless.shows.stats.rotations, 1, 'paused or silent: the count stands still');
  beatless.shows.destroy();
  // Off, or Every track: the frames count nothing.
  const off = makeShows({ settings: { visualizerShowShuffleCadence: 'bars16' } });
  await off.run(40000);
  assert.equal(off.shows.stats.rotations, 0);
  off.shows.destroy();
});

test('Show Shuffle by time: every 2 and 5 minutes of playing', async () => {
  for (const [cadence, minutes] of [['min2', 2], ['min5', 5]]) {
    const r = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: cadence } });
    await r.run(minutes * 60000 - 2000, { frameMs: 200 });
    assert.equal(r.shows.stats.rotations, 0, cadence);
    await r.run(3000, { frameMs: 200 });
    assert.equal(r.shows.stats.rotations, 1, cadence);
    r.shows.destroy();
  }
  const gaps = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'min2' } });
  await gaps.run(10 * 60000, { frameMs: 5000 });
  assert.ok(gaps.shows.stats.rotations <= 1, 'gaps between frames (held still) count only a little');
  gaps.shows.destroy();
});

test('Hold pauses the Show Shuffle and zeroes its count (no jump on release); Next Show still works while held', async () => {
  const r = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' } });
  await r.run(28000);
  assert.ok(r.shows.bars >= 13);
  r.env.held = true;
  await r.run(60000);
  assert.equal(r.shows.stats.rotations, 0, 'held: no change by the bar');
  assert.equal(r.shows.bars, 0, 'the count zeroed');
  click(r.shows.controls.next);
  assert.equal(r.shows.stats.rotations, 1, 'Next Show by hand while held');
  r.env.held = false;
  await r.run(8000);
  assert.equal(r.shows.stats.rotations, 1, 'releasing Hold never jumps at once');
  await r.run(26000);
  assert.equal(r.shows.stats.rotations, 2, '16 bars after the release');
  // Time cadence too.
  const t = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'min2' } });
  await t.run(110000, { frameMs: 250 });
  t.env.held = true;
  await t.run(30000, { frameMs: 250 });
  assert.equal(t.shows.elapsedMs, 0);
  t.env.held = false;
  await t.run(20000, { frameMs: 250 });
  assert.equal(t.shows.stats.rotations, 0);
  r.shows.destroy();
  t.shows.destroy();
});

test('Show Shuffle every track: a new track or song changes the Show; the first track and radio blips do not', async () => {
  const r = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'track' }, track: local('c1', 'One') });
  await r.frame();
  assert.equal(r.shows.stats.rotations, 0, 'the track playing when it opens keeps the Show');
  r.play(local('c2', 'Two'));
  await r.frame();
  assert.equal(r.shows.stats.rotations, 1);
  r.play(local('c2', 'Two'));
  await r.frame();
  assert.equal(r.shows.stats.rotations, 1, 'the same track again: nothing');
  r.play(radio('r1', 'Band - Song A'));
  await r.frame();
  assert.equal(r.shows.stats.rotations, 2, 'a new item');
  r.play(radio('r1', 'Station ID'));
  r.h.run(50);
  r.play(radio('r1', 'Band - Song A'));
  r.h.run(200);
  await r.frame();
  assert.equal(r.shows.stats.rotations, 2, 'a station-ID blip never reaches the Show');
  r.play(radio('r1', 'Band - Song B'));
  r.h.run(200);
  await r.frame();
  assert.equal(r.shows.stats.rotations, 3, 'the station\'s next song, once settled');
  await r.run(60000);
  assert.equal(r.shows.stats.rotations, 3, 'Every track: the bars count nothing');
  r.env.held = true;
  r.play(local('c3', 'Three'));
  await r.frame();
  r.env.held = false;
  await r.frame();
  assert.equal(r.shows.stats.rotations, 3, 'a track change while held passes without a new Show');
  r.shows.destroy();
});

/* ---------------- Automations ---------------- */

test('Source Auto-Pick: a Show per source on a new item, not on a station\'s songs, not when off or Keep current', async () => {
  const r = makeShows({ track: local('c1', 'One') });
  await r.frame();
  r.play(radio('r1', 'Band - Song'));
  await r.frame();
  assert.equal(r.shows.active, 'custom', 'off by default: nothing changes');
  change(r.shows.controls.autoSource, true);
  assert.equal(r.current.visualizerShowAutoSource, true);
  assert.equal(r.shows.controls.sourceMap.radio.disabled, false);
  r.play(local('c2', 'Two'));
  await r.frame();
  assert.equal(r.shows.active, 'pure_psychedelic', 'Local files');
  r.play(radio('r2'));
  await r.frame();
  assert.equal(r.shows.active, 'chill_ambient', 'Radio');
  r.shows.chooseShow('custom');
  r.play(radio('r2', 'Band - Next Song'));
  r.h.run(200);
  await r.frame();
  assert.equal(r.shows.active, 'custom', 'a new song on the same station keeps the Show');
  r.play(browser('b1', 'Video'));
  await r.frame();
  assert.equal(r.shows.active, 'club_wild', 'Browser');
  r.play({ ...local('a1', 'Chapter 1'), sourceKind: 'audiobook' });
  await r.frame();
  assert.equal(r.shows.active, 'chill_ambient', 'Audiobooks');
  r.shows.chooseShow('retro_vj');
  r.play({ ...local('p1', 'Episode'), sourceKind: 'other' });
  await r.frame();
  assert.equal(r.shows.active, 'retro_vj', 'Other: Keep current');
  change(r.shows.controls.sourceMap.other, 'showcase_3d');
  r.play({ ...local('p2', 'Episode 2'), sourceKind: 'other' });
  await r.frame();
  assert.equal(r.shows.active, 'showcase_3d');
  change(r.shows.controls.autoSource, false);
  r.play(radio('r3'));
  await r.frame();
  assert.equal(r.shows.active, 'showcase_3d', 'turned off: nothing changes');
  assert.deepEqual(Object.values(SHOW_SOURCE_LABELS), ['Radio', 'Browser', 'Local files', 'Audiobooks', 'Other']);
  r.shows.destroy();
});

test('Signature Look: pin and unpin per track, recalled before Show Shuffle and Source Auto-Pick; at most 128 pins', async () => {
  const r = makeShows({ settings: { visualizerShowAutoSource: true }, track: local('c1', 'One') });
  const { shows } = r;
  assert.equal(shows.controls.pin.disabled, true, 'Manual: nothing to pin');
  assert.equal(shows.controls.pinNote.textContent, SHOWS_TEXT.pinManual);
  assert.equal(shows.pin(), false);
  shows.chooseShow('club_wild');
  assert.equal(shows.controls.pin.disabled, false);
  click(shows.controls.pin);
  const keyOne = trackSignatureKey(local('c1', 'One'));
  assert.equal(r.current.visualizerShowSignatures[keyOne], 'club_wild');
  assert.equal(shows.controls.unpin.disabled, false);
  assert.equal(shows.controls.pinNote.textContent, SHOWS_TEXT.pinned('Club / Wild'));
  // Off: a pin is not recalled.
  r.play(local('c2', 'Two'));
  await r.frame();
  assert.equal(shows.active, 'pure_psychedelic', 'Source Auto-Pick');
  r.play(local('c1', 'One'));
  await r.frame();
  assert.equal(shows.active, 'pure_psychedelic', 'Recall is off: the pin waits');
  change(shows.controls.signature, true);
  change(shows.controls.shuffle, true);
  r.play(local('c2', 'Two'));
  await r.frame();
  const afterShuffle = shows.stats.rotations;
  assert.equal(afterShuffle, 1, 'Show Shuffle (Every track) before Source Auto-Pick');
  r.play(local('c1', 'One'));
  await r.frame();
  assert.equal(shows.active, 'club_wild', 'the pin first');
  assert.equal(shows.stats.rotations, afterShuffle, 'not shuffled');
  assert.equal(shows.stats.byPin, 1);
  click(shows.controls.unpin);
  assert.equal(r.current.visualizerShowSignatures[keyOne], undefined);
  assert.equal(shows.controls.unpin.disabled, true);
  // Live radio: the song is the key.
  assert.notEqual(trackSignatureKey(radio('r1', 'A - B')), trackSignatureKey(radio('r1', 'C - D')));
  assert.equal(trackSignatureKey(radio('r1')), 'r1|Jazz FM');
  assert.equal(trackSignatureKey(null), '');
  assert.ok(trackSignatureKey(local('x'.repeat(300), 'y'.repeat(300))).length <= 180);
  r.env.track = null;
  r.shows.applySettings(normalizeVisualizerExtras(r.current));
  assert.equal(shows.controls.pin.disabled, true, 'nothing playing: nothing to pin');
  assert.equal(shows.pin(), false);
  // At most 128: the oldest go; pinning again moves a track to the newest.
  for (let n = 0; n < 130; n += 1) {
    r.env.track = local(`t${n}`, `Song ${n}`);
    shows.pin();
  }
  r.env.track = local('t5', 'Song 5');
  shows.chooseShow('retro_vj');
  shows.pin();
  const pins = r.current.visualizerShowSignatures;
  assert.equal(Object.keys(pins).length, VISUALIZER_SHOW_SIGNATURES_MAX);
  assert.equal(pins[trackSignatureKey(local('t0', 'Song 0'))], undefined);
  assert.equal(Object.keys(pins).at(-1), trackSignatureKey(local('t5', 'Song 5')));
  assert.equal(pins[trackSignatureKey(local('t5', 'Song 5'))], 'retro_vj');
  shows.destroy();
});

test('automations wait for the notice, pass while in the Tuner, and stop with teardown', async () => {
  const r = makeShows({ settings: { visualizerShowAutoSource: true }, track: local('c1', 'One') });
  r.env.started = false;
  await r.frame();
  assert.equal(r.shows.active, 'custom', 'the photosensitivity notice is open: nothing yet');
  r.env.started = true;
  await r.frame();
  assert.equal(r.shows.active, 'pure_psychedelic', 'then the track that plays');
  r.env.background = true;
  r.play(radio('r1'));
  await r.frame();
  r.env.background = false;
  await r.frame();
  assert.equal(r.shows.active, 'pure_psychedelic', 'a change while the Tuner hosts the picture passes');
  // setBackground and suspend zero the count.
  const s = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' } });
  await s.run(20000);
  assert.ok(s.shows.bars > 0);
  s.shows.setBackground(true);
  assert.equal(s.shows.bars, 0);
  s.shows.setBackground(false);
  await s.run(20000);
  s.shows.suspend();
  assert.equal(s.shows.bars, 0);
  s.env.started = false;
  await s.run(60000);
  assert.equal(s.shows.stats.rotations, 0, 'the notice open: no change');
  s.shows.destroy();
  // Teardown: unsubscribed, no timers, ticks and track events do nothing.
  r.play(radio('r1', 'A - B'));
  r.play(radio('r1', 'C - D'));
  r.shows.destroy();
  assert.equal(r.trackListeners.size, 0);
  assert.equal(r.h.pending(), 0, 'no timer left');
  const saves = r.saves.length;
  await r.run(5000);
  assert.equal(r.saves.length, saves);
  r.shows.destroy();
});

/* ---------------- In Stage & VJ Controls and in the tab ---------------- */

function makeVj() {
  const h = createClockHarness();
  const panelParts = fakePanel();
  const { doc, el, listen } = panelParts;
  const stage = el('div', 'viz-stage');
  const panel = el('div', 'viz-panel');
  const sections = [];
  const section = (label, id) => {
    const made = { node: el('div'), head: el('button'), body: el('div'), label };
    made.node.append(made.head, made.body);
    sections.push(id);
    return made;
  };
  const hud = createHud({ doc, stage, listen, setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock });
  const cleanups = [];
  const saved = [];
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el, section, selectField: panelParts.selectField, checkField: panelParts.checkField, listen,
    extras: normalizeVisualizerExtras({}), saveSettings: (partial) => saved.push(partial), getSettings: () => ({}),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock, cleanups, canvas: el('canvas'),
    getTrackInfo: () => null, subscribeTrackInfo: () => () => {}, resolveArtworkUrl: async () => '', random: seededRandom(1),
  });
  return { vj, hud, sections, cleanups, saved };
}

test('Stage & VJ Controls: Shows & Presets is a subsection before the Track toast; no new section or HUD button', () => {
  const { vj, hud, sections, cleanups, saved } = makeVj();
  assert.deepEqual(sections, ['vj'], 'no new top-level section');
  assert.deepEqual(Object.keys(hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel']);
  const body = vj.section.body.children;
  assert.equal(body.at(-1), vj.trackToast.controls.node, 'the Track toast stays last');
  assert.equal(body.at(-2), vj.shows.controls.node);
  assert.equal(vj.shows.controls.heading.textContent, 'Shows & Presets');
  assert.equal(vj.shows.controls.node.getAttribute('aria-label'), 'Shows & Presets');
  vj.applySettings(normalizeVisualizerExtras({ visualizerShow: 'retro_vj' }));
  assert.equal(vj.shows.active, 'retro_vj', 'settings from outside reach it');
  vj.shows.next();
  assert.equal(vj.toast.hidden, false, 'Next Show says the new Show over the picture');
  assert.ok(saved.some((partial) => partial.visualizerShow));
  vj.setBackground(true);
  vj.suspend();
  for (const fn of cleanups) fn();
});

const LAYOUT = { width: 1280, height: 720 };

async function mountTab(settings) {
  const h = createClockHarness();
  const vis = fakeDocWithElements(LAYOUT);
  const win = fakeResizeObserverWin(fakeMotion(false));
  const node = fakeAnalyser({ level: 60, db: -60 });
  const source = {
    playing: false, isPlaying() { return this.playing; }, isAudible: () => true, getAnalyser() { return this.playing ? node : null; }, getVolume: () => 1, release() {},
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const listeners = new Set();
  const state = { current: normalizeSettings(settings) };
  const session = mountVisualizer(new FakeNodeEl('div'), {
    signal,
    getSettings: () => state.current,
    saveSettings: (partial) => { state.current = normalizeSettings({ ...state.current, ...partial }); for (const fn of listeners) fn(state.current); },
    subscribeSettings: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    win, doc: vis.doc, createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }), scenes: SCENES, loopOptions: h.io,
    flashLedger: createFlashLedger(), random: seededRandom(4),
    getTrackInfo: () => null, subscribeTrackInfo: () => () => {}, resolveArtworkUrl: async (url) => url,
  });
  return { h, session, state };
}

test('in the tab: a Show reaches the scenes, clips and 3D; the user\'s own settings stay; index.js keeps its budget', async () => {
  const m = await mountTab({ visualizerNoticeSeen: true, visualizerQuality: 'high', visualizerBrightness: 60, visualizerFavourites: ['plasma'] });
  for (let round = 0; round < 50 && !m.session.switcher.current; round += 1) {
    await settle(() => Boolean(m.session.switcher.current), 20);
    m.h.run(COMPILE_POLL_MS);
  }
  const shows = m.session.vj.shows;
  assert.equal(shows.active, 'custom');
  shows.chooseShow('club_wild');
  assert.equal(m.state.current.visualizerShow, 'club_wild');
  assert.equal(m.state.current.visualizerClipMode, 'mix');
  assert.equal(m.state.current.visualizer3dOn, true);
  assert.equal(m.state.current.visualizerShuffle, true);
  assert.equal(m.session.vj.shows.controls.show.value, 'club_wild');
  assert.deepEqual([m.state.current.visualizerQuality, m.state.current.visualizerBrightness, m.state.current.visualizerFavourites],
    ['high', 60, ['plasma']]);
  shows.chooseShow('chill_ambient');
  assert.equal(m.state.current.visualizer3dOn, false);
  assert.equal(m.state.current.visualizerClipMode, 'scenes');
  m.session.destroy();
  assert.ok(lines('src/visualizer/index.js') <= 3268, `index.js: ${lines('src/visualizer/index.js')} lines`);
});

/* ---------------- Words, styles, files ---------------- */

test('American spelling, ASCII and CRLF line ends; the panel styles of the subsection', () => {
  const words = [];
  const walk = (value) => {
    if (typeof value === 'string') words.push(value);
    else if (typeof value === 'function') walk(value('X'));
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(SHOWS_TEXT);
  walk(SHOW_CADENCE_CHOICES);
  walk(SHOW_SOURCE_LABELS);
  walk(BUILTIN_SHOWS.map((show) => [show.name, show.description]));
  for (const text of words) assert.doesNotMatch(text, BRITISH_RE, text);
  for (const file of ['src/visualizer/shows.js', 'tests/visualizer-phase3-shows.test.js']) {
    const raw = readFileSync(new URL(`../${file}`, import.meta.url));
    assert.ok(raw.every((byte) => byte < 128), `${file} is ASCII`);
    const text = raw.toString('latin1');
    assert.equal(text.split('\r\n').length, text.split('\n').length, `${file} has CRLF line ends`);
  }
  const css = read('src/visualizer/visualizer.css').replace(/\r\n/g, '\n');
  for (const selector of ['.viz-shows', '.viz-shows-heading', '.viz-shows-btn', '.viz-shows-input', '.viz-shows-pool-list', '.viz-shows-status']) {
    assert.ok(css.includes(`${selector} {`) || css.includes(`${selector},`), selector);
  }
  assert.match(css, /\.viz-shows-btn \{[^}]*font-size: inherit;/);
});

test('regression: prototype-pollution keys, non-integer share versions, partial applySettings, Buffer base64url fallback', () => {
  const pollutedPins = JSON.parse('{"__proto__":"club_wild","constructor":"club_wild","prototype":"club_wild","ok|Song":"retro_vj"}');
  const extras = normalizeVisualizerExtras({
    visualizerShowSignatures: pollutedPins,
    visualizerShowSourceMap: Object.assign(Object.create({ radio: 'club_wild' }), { local: 'retro_vj' }),
  });
  assert.deepEqual(Object.keys(extras.visualizerShowSignatures), ['ok|Song']);
  assert.equal(Object.hasOwn(extras.visualizerShowSignatures, '__proto__'), false);
  assert.equal(Object.hasOwn(extras.visualizerShowSignatures, 'constructor'), false);
  assert.equal(Object.hasOwn(extras.visualizerShowSignatures, 'prototype'), false);
  assert.equal(extras.visualizerShowSourceMap.radio, 'chill_ambient', 'inherited sourceMap keys are ignored');
  assert.equal(extras.visualizerShowSourceMap.local, 'retro_vj');

  const inheritedSettings = Object.create({ visualizerFx: true, visualizer3dOn: true });
  const cleaned = normalizeVisualizerShowSettings(inheritedSettings);
  assert.equal(cleaned.visualizerFx, false);
  assert.equal(cleaned.visualizer3dOn, false);

  const tamperedCode = `${SHOW_CODE_PREFIX}${Buffer.from('{"v":1,"n":"Safe","s":{"__proto__":{"visualizerFx":true},"constructor":{},"visualizerClipMode":"blend"}}').toString('base64url')}`;
  const decoded = decodeShowCode(tamperedCode);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.settings.visualizerFx, false);
  assert.equal(decoded.settings.visualizerClipMode, 'blend');
  assert.equal(Object.hasOwn(decoded.settings, '__proto__'), false);
  assert.equal(decodeShowCode(`${SHOW_CODE_PREFIX}${Buffer.from('{"v":1.5,"n":"Bad","s":{}}').toString('base64url')}`).error, SHOWS_TEXT.codeBroken);

  // Partial applySettings that includes customs + sourceMap still normalizes safely.
  const r = makeShows();
  r.shows.applySettings({ visualizerShowsCustom: [], visualizerShowSourceMap: {} });
  assert.equal(r.shows.active, 'custom');
  assert.deepEqual(r.shows.pool, [...VISUALIZER_SHOW_BUILTIN_IDS]);
  r.shows.destroy();

  // Buffer fallback when btoa/atob are absent.
  const origBtoa = globalThis.btoa;
  const origAtob = globalThis.atob;
  try {
    globalThis.btoa = undefined;
    globalThis.atob = undefined;
    const code = encodeShowCode({ name: 'Caf\u00e9 \u2728', settings: BUILTIN_SHOWS[2].settings });
    const back = decodeShowCode(code);
    assert.equal(back.ok, true);
    assert.equal(back.name, 'Caf\u00e9 \u2728');
    assert.deepEqual(back.settings, { ...BUILTIN_SHOWS[2].settings });
  } finally {
    globalThis.btoa = origBtoa;
    globalThis.atob = origAtob;
  }
});

test('regression: Hold/background track changes without frames, setHold between frames, manual Show while held, simultaneous pending + cadence', async () => {
  // Track change while in background with NO tick() during background never fires on return.
  const bg = makeShows({ settings: { visualizerShowAutoSource: true }, track: local('c1', 'One') });
  await bg.frame();
  assert.equal(bg.shows.active, 'pure_psychedelic');
  bg.env.background = true;
  bg.play(radio('r1', 'Band - Song'));
  // No frame while backgrounded.
  bg.env.background = false;
  await bg.frame();
  assert.equal(bg.shows.active, 'pure_psychedelic', 'track change while backgrounded without ticks does not fire later');
  bg.shows.destroy();

  // Hold toggled on/off between frames zeroes cadence and drops track changes; manual Show selection works while held.
  const heldCase = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16', visualizerShowAutoSource: true }, track: local('c1', 'One') });
  await heldCase.frame();
  await heldCase.run(28000);
  assert.ok(heldCase.shows.bars >= 13);
  heldCase.env.held = true;
  heldCase.shows.setHeld(true);
  assert.equal(heldCase.shows.bars, 0);
  heldCase.play(radio('r2', 'Station - Song'));
  assert.equal(heldCase.shows.chooseShow('retro_vj'), true, 'manual Show choice works while held');
  assert.equal(heldCase.shows.active, 'retro_vj');
  heldCase.env.held = false;
  heldCase.shows.setHeld(false);
  await heldCase.frame();
  assert.equal(heldCase.shows.active, 'retro_vj', 'track change while held without ticks does not override on release');
  heldCase.shows.destroy();

  // Simultaneous non-acting pending track change + bar threshold does not drop the bar rotation.
  const sim = makeShows({ settings: { visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' }, track: local('c1', 'One') });
  await sim.frame();
  await sim.run(31000);
  assert.equal(sim.shows.stats.rotations, 0);
  sim.play(local('c2', 'Two')); // pending track change, but cadence is bars16 and autoSource/signatureOn are off
  await sim.run(2000);
  assert.equal(sim.shows.stats.rotations, 1, 'bar rotation still fires even when a non-acting track change landed on the same frame');
  sim.shows.destroy();
});
