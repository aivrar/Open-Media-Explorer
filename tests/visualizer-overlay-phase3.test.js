import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  VISUALIZER_OVERLAY_POOLS, normalizeVisualizerExtras, normalizeVisualizerOverlayFavourites,
} from '../src/lib/visualizer-settings.js';
import loadOverlays from '../src/visualizer/vendor/psychedelia/engine/overlays.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { OVERLAY_COST_UNITS, OVERLAY_IDS, overlayRow } from '../src/visualizer/overlay-catalog.js';
import {
  VISUALIZER_OVERLAY_FAVOURITES_MAX, VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX, formatOverlayFavourite, generateOverlaySeed,
  isOverlayFavourite, overlayFavouriteBaseKey, overlayFavouriteLabel, parseOverlayFavourite, pickOverlayFavourite,
  removeOverlayFavourite, seedToNumber, toggleOverlayFavourite,
} from '../src/visualizer/overlay-favourites.js';
import { createOverlayShuffle } from '../src/visualizer/overlay-shuffle.js';
import {
  createOverlayFavouritesState, overlayFavouriteComboFrom, overlayFavouriteOf, overlaySourceFor, overlayStateOf,
} from '../src/visualizer/overlay-controller.js';
import { OVERLAY_TEXT } from '../src/visualizer/overlay-panel.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { COMPILE_POLL_MS } from '../src/visualizer/scene-renderer.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle,
} from './helpers/visualizer-fakes.js';

const SHUFFLED = OVERLAY_IDS.filter((id) => overlayRow(id).shuffle);
const [A, B, C] = SHUFFLED;
const valuesOf = (combo) => combo.items.map((item) => [item.id, item.values]);

/* ---------------- The saved form ---------------- */

test('parse and format: tokens in the table\'s order, one per overlay, an optional @seed', () => {
  const text = formatOverlayFavourite([{ id: B, blend: { mode: 'screen', under: true } }, { id: A }], 'k3f9z1');
  assert.ok(text.endsWith('@k3f9z1'));
  const parsed = parseOverlayFavourite(text);
  assert.deepEqual(parsed.tokens.map((token) => token.split('~')[0]), [A, B], 'the table\'s order');
  assert.equal(parsed.seed, 'k3f9z1');
  assert.deepEqual(parseOverlayFavourite('rings~su+petals'), { tokens: ['rings~su', 'petals'], seed: null });
  assert.equal(formatOverlayFavourite([A], null), A, 'no seed: no "@"');
  assert.equal(formatOverlayFavourite([A], 'BAD!'), A, 'a seed of another shape is left out');
  assert.equal(overlayFavouriteBaseKey('rings~su+petals@k3f9z1'), 'rings~su+petals');
  for (const bad of ['', '@abc', 'Rings', 'rings+rings~s', 'rings@', 'rings@ABC', 'rings@abcdefghi', 'rings++petals', 7, null]) {
    assert.equal(parseOverlayFavourite(bad), null, String(bad));
  }
  assert.equal(formatOverlayFavourite([]), null);
});

test('up to six tokens (ready for canvas and GPU stacks); seven, or one overlay twice, are refused', () => {
  assert.equal(VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX, 6);
  const six = OVERLAY_IDS.slice(0, 6);
  const seven = OVERLAY_IDS.slice(0, 7);
  assert.equal(parseOverlayFavourite(six.join('+')).tokens.length, 6);
  assert.equal(parseOverlayFavourite(`${seven.join('+')}@abc`), null);
  assert.equal(formatOverlayFavourite(seven), null);
  assert.equal(parseOverlayFavourite(`${A}~s+${A}`), null, 'duplicate id');
  assert.equal(formatOverlayFavourite([A, `${A}~s`]), A, 'formatting keeps the first of an overlay');
});

test('seeds: six base-36 characters from their own generator; a seed is a stable 32-bit number', () => {
  const seed = generateOverlaySeed(seededRandom(5));
  assert.match(seed, /^[a-z0-9]{6}$/);
  assert.equal(generateOverlaySeed(seededRandom(5)), seed);
  assert.match(generateOverlaySeed(() => 0.9999999), /^z{6}$/);
  const number = seedToNumber('k3f9z1');
  assert.equal(number, seedToNumber('k3f9z1'));
  assert.ok(Number.isInteger(number) && number > 0 && number <= 0xffffffff);
  assert.notEqual(seedToNumber('k3f9z1'), seedToNumber('k3f9z2'));
});

test('a seed gives the very same settings again, and never draws from the shuffle\'s own stream', () => {
  const one = createOverlayShuffle({ random: seededRandom(1), seedRandom: seededRandom(10) });
  const two = createOverlayShuffle({ random: seededRandom(99), seedRandom: seededRandom(20) });
  const list = [{ id: A }, { id: B }, { id: C }];
  const first = one.buildSeeded(list, 'k3f9z1');
  assert.equal(first.seed, 'k3f9z1');
  assert.deepEqual(valuesOf(two.buildSeeded(list, 'k3f9z1')), valuesOf(first));
  assert.equal(overlayStateOf(two.buildSeeded(list, 'k3f9z1').items), overlayStateOf(first.items), 'the drawn state key is stable');
  assert.notDeepEqual(valuesOf(one.buildSeeded(list, 'zz0000')), valuesOf(first));
  // The picks: the same with or without seeded builds in between.
  const plain = createOverlayShuffle({ random: seededRandom(7), seedRandom: seededRandom(1) });
  const busy = createOverlayShuffle({ random: seededRandom(7), seedRandom: seededRandom(2) });
  for (let roll = 0; roll < 40; roll += 1) {
    busy.buildSeeded(list, `s${roll}`);
    const a = plain.next({});
    const b = busy.next({});
    assert.equal(a.key, b.key, `roll ${roll}`);
    plain.shown(a);
    busy.shown(b);
    // Each set the shuffle makes carries the seed that gives its settings.
    if (b.items.length) {
      assert.match(b.seed, /^[a-z0-9]{6}$/);
      assert.equal(overlayStateOf(busy.buildSeeded(b.items, b.seed).items), overlayStateOf(b.items));
    }
  }
});

test('toggle, remove and label: matched without the seed, at most 64, the oldest dropped', () => {
  let result = toggleOverlayFavourite([], `${A}+${B}@abc123`);
  assert.deepEqual([result.added, result.removed, result.list], [true, false, [`${A}+${B}@abc123`]]);
  assert.ok(isOverlayFavourite(result.list, [{ id: B }, { id: A }]), 'starred, in any order given');
  result = toggleOverlayFavourite(result.list, `${A}+${B}@zzz999`);
  assert.deepEqual([result.added, result.removed, result.entry, result.list], [false, true, `${A}+${B}@abc123`, []]);
  result = toggleOverlayFavourite([], { items: [{ id: A, blend: { mode: 'screen' } }], seed: 'q1' });
  assert.deepEqual(result.list, [`${A}~s@q1`]);
  assert.deepEqual(toggleOverlayFavourite(['x', 'Bad'], '').list, ['x'], 'nothing to star: the list as it is (normalized)');
  assert.equal(VISUALIZER_OVERLAY_FAVOURITES_MAX, 64);
  const grown = toggleOverlayFavourite(['zz1', 'zz2'], 'zzz_new@abc');
  assert.deepEqual(grown.list, ['zz1', 'zz2', 'zzz_new@abc'], 'added at the end');
  assert.deepEqual(normalizeVisualizerOverlayFavourites(['zz1', 'zz1', 'Bad']), ['zz1']);
  const capped = Array.from({ length: VISUALIZER_OVERLAY_FAVOURITES_MAX }, (_, at) => `zz${at}`);
  const over = toggleOverlayFavourite(capped, 'yy_new');
  assert.equal(over.list.length, VISUALIZER_OVERLAY_FAVOURITES_MAX);
  assert.equal(over.list[0], 'zz1', 'the oldest went');
  assert.deepEqual(removeOverlayFavourite([`${A}@a1`, `${B}@b1`], `${A}@a1`), [`${B}@b1`]);
  assert.equal(overlayFavouriteLabel(`${A}+${B}@abc`), `${overlayRow(A).label} + ${overlayRow(B).label}`);
  assert.equal(overlayFavouriteLabel('zzz_future~q'), 'zzz_future', 'an id this build does not have, as it is');
});

/* ---------------- Settings ---------------- */

test('settings: saved overlay sets keep future ids and blend letters; at most 64; the pool all | favourites', () => {
  const defaults = normalizeVisualizerExtras({});
  assert.deepEqual([defaults.visualizerOverlayFavourites, defaults.visualizerOverlayPool], [[], 'all']);
  assert.deepEqual([...VISUALIZER_OVERLAY_POOLS], ['all', 'favourites']);
  const future = ['zzz_future~qx+rings@abc123', 'rings~s', 'petals~xyz12345+rings', 'Bad', 'rings+rings', 'rings@ABC', 'rings~s'];
  const kept = normalizeVisualizerExtras({ visualizerOverlayFavourites: future }).visualizerOverlayFavourites;
  assert.deepEqual(kept, ['zzz_future~qx+rings@abc123', 'rings~s', 'petals~xyz12345+rings']);
  const round = normalizeSettings(JSON.parse(JSON.stringify(normalizeSettings({ visualizerOverlayFavourites: kept, visualizerOverlayPool: 'favourites' }))));
  assert.deepEqual(round.visualizerOverlayFavourites, kept, 'kept as they are through a save');
  assert.equal(round.visualizerOverlayPool, 'favourites');
  for (const odd of ['Favourites', 'favorites', 7, null]) {
    assert.equal(normalizeVisualizerExtras({ visualizerOverlayPool: odd }).visualizerOverlayPool, 'all');
  }
  const many = Array.from({ length: 70 }, (_, at) => `zz${at}`);
  const newest = normalizeVisualizerExtras({ visualizerOverlayFavourites: many }).visualizerOverlayFavourites;
  assert.equal(newest.length, 64);
  assert.equal(newest[0], 'zz6', 'the newest 64');
  assert.equal(normalizeVisualizerExtras({ visualizerOverlayFavourites: 'rings' }).visualizerOverlayFavourites.length, 0);
});

/* ---------------- Shuffling saved sets ---------------- */

test('a saved set is not picked again within min(n - 1, 6) picks', () => {
  for (const size of [1, 2, 3, 5, 8, 12]) {
    const list = Array.from({ length: size }, (_, at) => `zz${at}@s${at}`);
    const random = seededRandom(size);
    const recent = [];
    const keep = Math.min(size - 1, 6);
    for (let pick = 0; pick < 300; pick += 1) {
      const entry = pickOverlayFavourite(list, recent, random);
      assert.ok(list.includes(entry));
      if (keep > 0) assert.ok(!recent.slice(-keep).includes(entry), `${size} saved: ${entry} again too soon`);
      recent.push(entry);
    }
  }
  assert.equal(pickOverlayFavourite([], [], Math.random), null);
});

test('the overlay shuffle from saved sets: whole sets with their seed\'s settings; with none saved, every overlay', () => {
  const favourites = [`${A}+${B}@abc123`, `${C}@q9q9q9`, `${A}+${C}@zz0001`];
  const shuffle = createOverlayShuffle({ random: seededRandom(4), seedRandom: seededRandom(8) });
  const check = createOverlayShuffle({ random: seededRandom(1), seedRandom: seededRandom(1) });
  const seen = new Set();
  let previous = null;
  for (let roll = 0; roll < 30; roll += 1) {
    const combo = shuffle.next({ pool: 'favourites', favourites });
    assert.ok(favourites.includes(combo.favourite));
    assert.notEqual(combo.favourite, previous, 'not the same saved set twice running');
    previous = combo.favourite;
    seen.add(combo.favourite);
    const { tokens, seed } = parseOverlayFavourite(combo.favourite);
    assert.equal(combo.seed, seed);
    assert.equal(combo.key, tokens.join('+'));
    assert.deepEqual(valuesOf(combo), valuesOf(check.buildSeeded(combo.items, seed)), 'the saved settings, exactly');
    shuffle.shown(combo);
  }
  assert.equal(seen.size, favourites.length);
  assert.equal(shuffle.stats.favourites, 30);
  const empty = shuffle.next({ pool: 'favourites', favourites: [] });
  assert.equal(empty.favourite, undefined, 'none saved: every overlay');
  assert.equal(shuffle.stats.favourites, 30);
  // The caps: too many or too heavy, the heaviest go first.
  const heavy = OVERLAY_IDS.filter((id) => OVERLAY_COST_UNITS[overlayRow(id).cost] >= 2);
  const light = OVERLAY_IDS.filter((id) => OVERLAY_COST_UNITS[overlayRow(id).cost] === 1);
  if (heavy.length && light.length) {
    const set = formatOverlayFavourite([heavy[0], light[0]], 'aa1111');
    const trimmed = shuffle.next({ pool: 'favourites', favourites: [set], maxCount: 1 });
    assert.deepEqual(trimmed.ids, [light[0]]);
    assert.deepEqual(trimmed.items[0].values, check.buildSeeded([{ id: heavy[0] }, { id: light[0] }].sort((a, b) => OVERLAY_IDS.indexOf(a.id) - OVERLAY_IDS.indexOf(b.id)), 'aa1111').items.find((item) => item.id === light[0]).values, 'the kept one keeps its saved settings');
  }
  // An unknown overlay in a saved set is left out; the rest is drawn.
  const future = shuffle.next({ pool: 'favourites', favourites: [`${A}+zzz_future~q@abc123`] });
  assert.deepEqual(future.ids, [A]);
});

test('precedence: a scene favorite\'s own overlays win; otherwise the overlay shuffle\'s pool decides', () => {
  const favourites = [`${A}@abc123`];
  const star = { scene: 'plasma', overlays: [{ id: B }] };
  assert.equal(overlaySourceFor({ scenePool: 'favourites', sceneFavourite: star, pool: 'favourites', favourites }), 'scene');
  assert.equal(overlaySourceFor({ scenePool: 'favourites', sceneFavourite: { ...star, overlays: [] }, pool: 'favourites', favourites }), 'favourites');
  assert.equal(overlaySourceFor({ scenePool: 'favourites', sceneFavourite: null, pool: 'favourites', favourites: [] }), 'all', 'none saved: all');
  assert.equal(overlaySourceFor({ scenePool: 'all', sceneFavourite: star, pool: 'favourites', favourites }), 'favourites');
  assert.equal(overlaySourceFor({ scenePool: 'all', sceneFavourite: star, pool: 'all', favourites }), 'all');
  const index = readFileSync(new URL('../src/visualizer/index.js', import.meta.url), 'utf8');
  assert.match(index, /overlaySourceFor\(\{ scenePool: shufflePool, sceneFavourite: star, \.\.\.overlayFavs\.context\(\) \}\) === 'favourites'/);
  assert.match(index, /overlayShuffle\.next\(\{[\s\S]+?\.\.\.overlayFavs\.context\(\),\r?\n\s+\}\)/, 'the overlay shuffle is given the pool and the saved sets');
});

test('the controller: a starred set keeps its seed only when the seed gives its settings', () => {
  const shuffle = createOverlayShuffle({ random: seededRandom(2), seedRandom: seededRandom(3) });
  const combo = shuffle.buildSeeded([{ id: A }, { id: B }], 'abc123');
  assert.equal(overlayFavouriteOf(shuffle, combo), `${A}+${B}@abc123`);
  const cut = { ...combo, items: combo.items.slice(0, 1) };
  assert.equal(overlayFavouriteOf(shuffle, cut), A, 'cut since: no seed');
  const byHand = shuffle.build([{ id: A }]);
  assert.equal(overlayFavouriteOf(shuffle, byHand), A);
  assert.equal(overlayFavouriteOf(shuffle, null), null);
  const made = overlayFavouriteComboFrom(shuffle, `${A}+${B}@abc123`);
  assert.deepEqual(valuesOf(made), valuesOf(combo));
  assert.equal(made.seed, 'abc123');
  assert.match(overlayFavouriteComboFrom(shuffle, A).seed, /^[a-z0-9]{6}$/, 'no seed saved: a fresh one');
  assert.equal(overlayFavouriteComboFrom(shuffle, 'zzz_future'), null);
  const saved = [];
  const state = createOverlayFavouritesState({ extras: normalizeVisualizerExtras({}), save: (partial) => saved.push(partial) });
  state.toggle(shuffle, combo);
  assert.deepEqual(saved.at(-1), { visualizerOverlayFavourites: [`${A}+${B}@abc123`] });
  assert.equal(state.setPool('favourites'), true);
  assert.equal(state.setPool('favourites'), false);
  assert.deepEqual(state.context(), { pool: 'favourites', favourites: [`${A}+${B}@abc123`] });
  assert.equal(state.remove(`${A}+${B}@abc123`), true);
  assert.deepEqual(saved.at(-1), { visualizerOverlayFavourites: [] });
});

/* ---------------- In the tab ---------------- */

async function mount(settings = {}) {
  const h = createClockHarness();
  const vis = fakeDocWithElements({ width: 1280, height: 720 });
  const make = vis.doc.createElement;
  vis.doc.createElement = (tag) => Object.assign(make(tag), {
    ownerDocument: vis.doc,
    focus() { vis.doc.activeElement = this; },
  });
  const node = fakeAnalyser({ level: 60, db: -60 });
  const source = {
    playing: false,
    isPlaying() { return this.playing; },
    isAudible: () => true,
    getAnalyser() { return this.playing ? node : null; },
    getVolume: () => 1,
    release() {},
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const saved = [];
  let receiveSettings;
  let current = normalizeSettings({ visualizerNoticeSeen: true, ...settings });
  const session = mountVisualizer(new FakeNodeEl('div'), {
    signal,
    getSettings: () => current,
    saveSettings: (partial) => { saved.push(partial); current = normalizeSettings({ ...current, ...partial }); },
    subscribeSettings: (listener) => { receiveSettings = listener; return () => { receiveSettings = null; }; },
    win: fakeResizeObserverWin(fakeMotion(false)),
    doc: vis.doc,
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
    loopOptions: h.io,
    flashLedger: createFlashLedger(),
    random: seededRandom(3),
    loadFxLibrary: async () => import('../src/visualizer/vendor/psychedelia/engine/post-fx-library.js'),
    loadOverlays: async () => ({ default: loadOverlays }),
  });
  for (let round = 0; round < 400 && !session.switcher.current; round += 1) {
    await settle(() => Boolean(session.switcher.current), 20);
    h.run(COMPILE_POLL_MS);
  }
  assert.ok(session.switcher.current, 'first scene');
  const until = async (done, label) => {
    for (let round = 0; round < 300 && !done(); round += 1) { await settle(done, 20); h.run(30); }
    assert.ok(done(), label);
  };
  return {
    session, saved, controls: session.controls, until, settings: () => current,
    loadSettings(patch) {
      current = normalizeSettings({ ...current, ...patch });
      receiveSettings?.(current);
    },
  };
}

const click = (node, parent = node) => {
  const event = new Event('click');
  if (parent !== node) Object.defineProperty(event, 'target', { value: node });
  parent.dispatchEvent(event);
};
const chipsOf = (controls) => controls.overlaysFavourites.children;

test('an unavailable saved set cannot displace a playable favorite', () => {
  const shuffle = createOverlayShuffle({ random: () => 0 });
  const entry = `${A}@abc123`;
  const context = { pool: 'favourites', favourites: ['zzz_future~q@def456', entry] };
  assert.equal(shuffle.next(context).favourite, entry);
  assert.equal(shuffle.next(context).favourite, entry);
  const duplicates = toggleOverlayFavourite([`${B}+${A}@abc123`, `${A}+${B}@def456`], `${A}+${B}`);
  assert.deepEqual(duplicates.list, [], 'one press removes equivalent copies in either order');
});

test('manual panel edits preserve future IDs and blends until their known blend is edited', async () => {
  const unknown = 'future_shader~qv';
  const futureBlend = `${A}~qv`;
  const { session, settings, until } = await mount({
    visualizerOverlays: true,
    visualizerOverlayShuffle: false,
    visualizerOverlaySetAll: [futureBlend, unknown],
  });
  await until(() => session.overlays.chosen.some((item) => item.id === A), 'known overlay is drawn');
  const box = session.overlays.boxes.get(B);
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  assert.deepEqual(settings().visualizerOverlaySetAll, [futureBlend, B, unknown]);
  const row = session.overlays.rows.find((item) => item.id === A);
  row.tint.checked = true;
  row.tint.dispatchEvent(new Event('change'));
  assert.deepEqual(settings().visualizerOverlaySetAll, [`${A}~at`, B, unknown]);
  session.destroy();
});

test('start draws from saved overlay sets when the scene favorite has no overlays', async () => {
  const entry = `${A}@abc123`;
  const { session, until } = await mount({
    visualizerShuffle: true,
    visualizerShufflePool: 'favourites',
    visualizerFavourites: ['tunnel'],
    visualizerOverlays: true,
    visualizerOverlayPool: 'favourites',
    visualizerOverlayFavourites: [entry],
  });
  await until(() => session.overlays.combo?.favourite === entry, 'overlay favorite used on start');
  session.destroy();
});

test('removing a saved set restores focus to the next remove button, then the star', async () => {
  const { session, controls, until } = await mount({
    visualizerOverlays: true, visualizerOverlayShuffle: false, visualizerOverlaySetAll: [A],
    visualizerOverlayFavourites: [`${A}@abc123`, `${B}@def456`],
  });
  await until(() => session.overlays.chosen.length > 0, 'an overlay is selected');
  const list = controls.overlaysFavourites;
  const firstRemove = list.children[0].children[1];
  firstRemove.focus();
  click(firstRemove, list);
  const nextRemove = list.children[0].children[1];
  assert.equal(list.ownerDocument.activeElement, nextRemove);
  click(nextRemove, list);
  assert.equal(list.ownerDocument.activeElement, controls.overlaysStar);
  session.destroy();
});

test('settings loaded while the panel is mounted survive the next save', async () => {
  const loaded = 'future_shader~qv@abc123';
  const { session, controls, until, loadSettings, settings } = await mount({
    visualizerOverlays: true, visualizerOverlayShuffle: false, visualizerOverlaySetAll: [A],
  });
  await until(() => session.overlays.combo?.ids.includes(A), 'the current set is ready to star');
  loadSettings({ visualizerOverlayFavourites: [loaded], visualizerOverlayPool: 'favourites' });
  assert.equal(controls.overlaysPoolButtons[1].textContent, 'Favorites (1)');
  assert.equal(controls.overlaysPoolButtons[1].getAttribute('aria-pressed'), 'true');
  click(controls.overlaysStar);
  assert.deepEqual(settings().visualizerOverlayFavourites, [loaded, A]);
  session.destroy();
});

test('the panel: the star saves the overlay set showing, a chip shows it again, its cross removes it', async () => {
  const {
    session, saved, controls, until, settings,
  } = await mount({ visualizerOverlays: true, visualizerOverlayShuffle: false, visualizerOverlaySetAll: [A, B], visualizerOverlaySet: [A, B] });
  await until(() => session.overlays.combo?.items?.length === 2, 'the hand set made');
  const { star } = { star: controls.overlaysStar };
  assert.ok(controls.overlaysMore.contains(star), 'beside New overlays now');
  assert.equal(star.disabled, false);
  assert.equal(star.getAttribute('aria-pressed'), 'false');
  assert.equal(star.getAttribute('aria-label'), 'Save this overlay set');
  assert.equal(controls.overlaysFavourites.hidden, true, 'no chips with none saved');
  click(star);
  const entry = settings().visualizerOverlayFavourites[0];
  assert.equal(overlayFavouriteBaseKey(entry), `${A}+${B}`);
  assert.equal(star.getAttribute('aria-pressed'), 'true', 'starred');
  assert.equal(controls.overlaysFavourites.hidden, false);
  assert.equal(chipsOf(controls).length, 1);
  const [apply, remove] = chipsOf(controls)[0].children;
  assert.equal(apply.textContent, `${overlayRow(A).label} + ${overlayRow(B).label}`);
  assert.equal(remove.getAttribute('aria-label'), `Remove ${overlayRow(A).label} + ${overlayRow(B).label}`);
  assert.equal(controls.overlaysPoolButtons[1].textContent, 'Favorites (1)');
  click(star);
  assert.deepEqual(settings().visualizerOverlayFavourites, [], 'the star again: taken off');
  assert.equal(controls.overlaysFavourites.hidden, true);
  // A saved set with a seed: its chip shows it with that seed's settings.
  const savedSet = `${A}+${C}@abc123`;
  click(star);
  const removeAt = saved.length;
  click(chipsOf(controls)[0].children[1], controls.overlaysFavourites);
  assert.deepEqual(saved.at(-1), { visualizerOverlayFavourites: [] }, 'the cross removes it');
  assert.ok(saved.length > removeAt);
  session.destroy();
  assert.equal(controls.overlaysFavourites.listenerCount, 0, 'the delegated listener was removed');
  const again = await mount({ visualizerOverlays: true, visualizerOverlayShuffle: false, visualizerOverlayFavourites: [savedSet] });
  assert.equal(chipsOf(again.controls).length, 1);
  click(chipsOf(again.controls)[0].children[0], again.controls.overlaysFavourites);
  await again.until(() => again.session.overlays.combo?.seed === 'abc123', 'the saved set made');
  const check = createOverlayShuffle({ random: seededRandom(1), seedRandom: seededRandom(1) });
  assert.deepEqual(valuesOf(again.session.overlays.combo), valuesOf(check.buildSeeded([{ id: A }, { id: C }], 'abc123')), 'its exact settings');
  assert.equal(again.controls.overlaysStar.getAttribute('aria-pressed'), 'true', 'the set showing is the saved one');
  assert.deepEqual(again.settings().visualizerOverlaySetAll, [], 'not made the set chosen by hand');
  again.session.destroy();
});

test('the panel: Shuffle from All / Favorites, saved, with a note while none is saved; American spelling', async () => {
  const { session, saved, controls } = await mount({ visualizerOverlays: true });
  const buttons = controls.overlaysPoolButtons;
  assert.deepEqual(buttons.map((b) => b.textContent), ['All', 'Favorites (0)']);
  assert.deepEqual(buttons.map((b) => b.getAttribute('aria-pressed')), ['true', 'false']);
  assert.equal(controls.overlaysPool.getAttribute('aria-label'), 'Shuffle from');
  assert.equal(controls.overlaysPoolNote.hidden, true);
  const rolls = session.overlays.shuffle.stats.rolls;
  click(buttons[1]);
  assert.deepEqual(saved.at(-1), { visualizerOverlayPool: 'favourites' }, 'the stored value keeps its spelling');
  assert.deepEqual(buttons.map((b) => b.getAttribute('aria-pressed')), ['false', 'true']);
  assert.equal(controls.overlaysPoolNote.hidden, false, 'none saved: the shuffle uses All');
  assert.equal(session.overlays.shuffle.stats.rolls, rolls + 1, 'a fresh set at once');
  assert.equal(session.overlays.shuffle.stats.favourites, 0, 'from all overlays');
  const count = saved.length;
  click(buttons[1]);
  assert.equal(saved.length, count, 'the same choice again: nothing saved');
  const texts = [
    ...Object.values(OVERLAY_TEXT).map((value) => (typeof value === 'function' ? value('X') : value)),
    ...buttons.map((b) => b.textContent), controls.overlaysPoolNote.textContent, controls.overlaysStar.title,
  ];
  for (const text of texts) assert.doesNotMatch(String(text), /favourite|colour|centre|grey|licence/i, text);
  session.destroy();
  const again = await mount({ visualizerOverlays: true, visualizerOverlayPool: 'favourites', visualizerOverlayFavourites: [`${A}@abc123`, `${B}@def456`] });
  assert.deepEqual(again.controls.overlaysPoolButtons.map((b) => b.getAttribute('aria-pressed')), ['false', 'true'], 'the saved choice shown');
  assert.equal(again.controls.overlaysPoolButtons[1].textContent, 'Favorites (2)');
  assert.equal(again.controls.overlaysPoolNote.hidden, true);
  click(again.controls.overlaysNow);
  await again.until(() => Boolean(again.session.overlays.combo?.favourite), 'a saved set shuffled to');
  assert.ok(again.session.overlays.shuffle.stats.favourites > 0);
  again.session.destroy();
});

test('unknown saved overlay favourite chip is disabled and cannot clear active overlays; turning overlays off rescues focus', async () => {
  const m = await mount({
    visualizerOverlays: true,
    visualizerOverlayShuffle: false,
    visualizerOverlaySetAll: [A],
    visualizerOverlayFavourites: ['future_unknown_overlay@abc123', `${B}@def456`],
  });
  const { session, controls, vis } = m;
  await m.until(() => session.overlays.chosen.some((item) => item.id === A), 'initial overlay active');
  const chips = chipsOf(controls);
  assert.equal(chips.length, 2);
  const unknownApply = chips[0].children[0];
  const knownApply = chips[1].children[0];
  assert.equal(unknownApply.disabled, true, 'unknown-only overlay favourite chip is disabled');
  assert.equal(knownApply.disabled, false, 'known overlay favourite chip stays enabled');

  // Even if clicked, an unknown-only chip never wipes active overlays.
  click(unknownApply, controls.overlaysFavourites);
  await settle(() => false, 10);
  assert.deepEqual(session.overlays.chosen.map((item) => item.id), [A], 'active overlays remain intact');

  // Turning Overlays off while focus is inside overlaysMore moves focus to overlaysToggle.
  const doc = controls.overlaysMore.ownerDocument;
  controls.overlaysToggle.focus = () => { doc.activeElement = controls.overlaysToggle; };
  doc.activeElement = controls.overlaysNow;
  controls.overlaysToggle.checked = false;
  controls.overlaysToggle.dispatchEvent(new Event('change'));
  assert.equal(doc.activeElement, controls.overlaysToggle, 'focus rescued to Overlays master checkbox');
  session.destroy();
});
