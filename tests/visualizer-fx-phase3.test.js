import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import { normalizeSettings } from '../src/lib/state.js';
import { VISUALIZER_FX_DENSITIES, normalizeVisualizerExtras } from '../src/lib/visualizer-settings.js';
import {
  FX_ROLES, FX_ROLE_ORDER, FX_TABLE, fxCatalog, fxChainSort, fxOrder, fxRoleRank,
} from '../src/visualizer/fx-catalog.js';
import {
  DEFAULT_FX_DENSITY, FX_DENSITY_LABELS, FX_DENSITY_MODES, FX_DENSITY_PROFILES, FX_ROLE_REPEAT_FACTOR,
  createFxReroll, fxCountFor, normalizeFxDensity,
} from '../src/visualizer/fx-density.js';
import {
  FX_BUDGETS, FX_MAX_ACTIVE, createFxShuffle, fxLinkViolation,
} from '../src/visualizer/fx-shuffle.js';
import { FX_TEXT, buildFxPanel, renderFx, wireFxPanel } from '../src/visualizer/fx-panel.js';
import { createFxFlow } from '../src/visualizer/fx-controller.js';
import { overlayBeatPhase, overlayGridBeat } from '../src/visualizer/overlay-sync.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeNodeEl } from './helpers/visualizer-fakes.js';

/* Effects Phase 3: roles and the chain's order by role, Normal / Wild
   density, role composition, "Same effects, new settings", the setting and
   the panel. No GPU. */

const { PsyPalettes } = loadPalettes({});
const { PostFxLibrary } = loadPostFx({ PsyPalettes });
const CATALOG = fxCatalog(PostFxLibrary, PsyPalettes);
const byId = new Map(CATALOG.map((fx) => [fx.id, fx]));
const click = (node) => node.dispatchEvent(new Event('click'));

const newShuffle = (random = 1, seedRandom = 2, catalog = CATALOG) => createFxShuffle({
  catalog, random: seededRandom(random), seedRandom: seededRandom(seedRandom),
});
const ASK = Object.freeze({ intensity: 'normal', mood: 'steady', costBudget: 6 });
const ranks = (ids) => ids.map((id) => fxRoleRank(id));
const ascending = (list) => list.every((value, at) => !at || list[at - 1] <= value);

/* ---------------- The sync fix ---------------- */

test('overlayGridBeat gives only { beat, off }; overlayBeatPhase adds the beat begun and the phase', () => {
  assert.deepEqual(overlayGridBeat({ beats: 7.9 }), { beat: 8, off: Math.abs(7.9 - 8) });
  const out = overlayBeatPhase({ beats: 7.25 });
  assert.deepEqual(out, { floor: 7, phase: 0.25, beat: 7, off: 0.25 });
  assert.equal(overlayGridBeat({}), null);
  assert.equal(overlayBeatPhase({}), null);
});

/* ---------------- Roles ---------------- */

test('roles: every row of FX_TABLE has one of FX_ROLES, every role is used, the catalog carries it', () => {
  assert.deepEqual(FX_ROLES, ['warp', 'optic', 'echo', 'finish']);
  assert.deepEqual(FX_ROLES.map((role) => FX_ROLE_ORDER[role]), [0, 1, 2, 3]);
  for (const [id, row] of Object.entries(FX_TABLE)) assert.ok(FX_ROLES.includes(row.role), `${id}: ${row.role}`);
  for (const role of FX_ROLES) assert.ok(Object.values(FX_TABLE).some((row) => row.role === role), role);
  for (const fx of CATALOG) assert.equal(fx.role, FX_TABLE[fx.id].role, fx.id);
  // The ones the spec names.
  for (const id of ['kaleido_spin', 'liquid_glass', 'fractal_mirror', 'mirror', 'droste', 'slit_scan', 'relief']) assert.equal(FX_TABLE[id].role, 'warp', id);
  for (const id of ['hue_wave', 'palette_map', 'watercolour', 'glitch', 'rgb_echo']) assert.equal(FX_TABLE[id].role, 'optic', id);
  for (const id of ['spiral_echo', 'trails', 'bloom', 'god_rays', 'sharpen']) assert.equal(FX_TABLE[id].role, 'echo', id);
  for (const id of ['crt', 'vhs', 'grain', 'halftone', 'led_wall', 'ascii', 'dither']) assert.equal(FX_TABLE[id].role, 'finish', id);
});

test('chain order: warps draw before optics, echoes and finishes, whatever order they were chosen in', () => {
  for (const [warp, finish] of [['kaleido_spin', 'crt'], ['liquid_glass', 'grain'], ['fractal_mirror', 'halftone']]) {
    assert.deepEqual(fxOrder(CATALOG, [finish, warp]), [warp, finish]);
    assert.deepEqual(fxOrder(CATALOG, [warp, finish]), [warp, finish]);
  }
  assert.deepEqual(fxOrder(CATALOG, ['grain', 'bloom', 'hue_wave', 'kaleido_spin']), ['kaleido_spin', 'hue_wave', 'bloom', 'grain']);
  // Ties keep the catalog's order; unknown ids drop, duplicates once.
  const finishes = CATALOG.filter((fx) => fx.role === 'finish').map((fx) => fx.id);
  assert.deepEqual(fxOrder(CATALOG, [...finishes].reverse()), finishes);
  assert.deepEqual(fxOrder(CATALOG, ['crt', 'no_such_fx', 'crt', 'swirl']), ['swirl', 'crt']);
  // Every pair of the catalog.
  for (const a of CATALOG) {
    for (const b of CATALOG) {
      if (a === b) continue;
      assert.ok(ascending(ranks(fxOrder(CATALOG, [a.id, b.id]))), `${a.id}+${b.id}`);
    }
  }
  assert.deepEqual(fxChainSort(CATALOG).map((fx) => fx.role), [...CATALOG].map((fx) => fx.role).sort((x, y) => FX_ROLE_ORDER[x] - FX_ROLE_ORDER[y]));
});

test('chain order: every set the shuffle makes (Normal and Wild, rolled, seeded, re-rolled) comes out by role', () => {
  for (const density of FX_DENSITY_MODES) {
    const shuffle = newShuffle(11, 12);
    for (let roll = 0; roll < 300; roll += 1) {
      const combo = shuffle.next({ ...ASK, density });
      shuffle.shown(combo);
      assert.ok(ascending(ranks(combo.ids)), `${density}: ${combo.key}`);
      assert.deepEqual(combo.ids, fxOrder(CATALOG, combo.ids));
      assert.deepEqual(combo.fx.map((item) => item.id), combo.ids);
    }
  }
  const shuffle = newShuffle();
  const seeded = shuffle.buildSeeded(['grain', 'bloom', 'kaleido_spin'], 'abc123');
  assert.deepEqual(seeded.ids, ['kaleido_spin', 'bloom', 'grain']);
  assert.deepEqual(shuffle.rerollValues(['crt', 'kaleido_spin']).ids, ['kaleido_spin', 'crt']);
});

/* ---------------- Density ---------------- */

test('density: the modes, labels, profiles and their normalizing', () => {
  assert.deepEqual(FX_DENSITY_MODES, ['normal', 'wild']);
  assert.equal(DEFAULT_FX_DENSITY, 'normal');
  assert.deepEqual(FX_DENSITY_LABELS, { normal: 'Normal', wild: 'Wild' });
  assert.equal(normalizeFxDensity('wild'), 'wild');
  for (const odd of [undefined, null, 'WILD', 'dense', 3]) assert.equal(normalizeFxDensity(odd), 'normal');
  const { normal, wild } = FX_DENSITY_PROFILES;
  assert.deepEqual([normal.reRollBars, normal.preferDistinctRoles, normal.weightBudget], [0, true, 1.0]);
  assert.deepEqual([...wild.countWeights], [0, 0, 1.0]);
  assert.deepEqual([wild.minCount, wild.weightBudget, wild.reRollBars, wild.preferDistinctRoles, wild.linkBoost], [3, 3.0, 8, true, 1.0]);
  assert.equal(FX_ROLE_REPEAT_FACTOR, 0.1);
});

test('density: Normal draws the count exactly as before (1 + floor(roll * most)); Wild always the most', () => {
  for (let most = 1; most <= 3; most += 1) {
    for (let step = 0; step < 1000; step += 1) {
      const roll = step / 1000;
      assert.equal(fxCountFor(FX_DENSITY_PROFILES.normal.countWeights, most, roll), 1 + Math.floor(roll * most), `${most} at ${roll}`);
      assert.equal(fxCountFor(FX_DENSITY_PROFILES.wild.countWeights, most, roll), most);
    }
  }
});

function countsOf(density, ask = {}, rolls = 400) {
  const shuffle = newShuffle(21, 22);
  const counts = [0, 0, 0, 0];
  const weights = [];
  for (let roll = 0; roll < rolls; roll += 1) {
    const combo = shuffle.next({ ...ASK, density, ...ask });
    shuffle.shown(combo);
    counts[combo.ids.length] += 1;
    weights.push(combo.weight);
  }
  return { counts, weights };
}

test('density: Normal keeps 1 or 2 at Normal strength (some plain pictures); Wild always picks 3 and never a plain one', () => {
  const normal = countsOf('normal');
  assert.equal(normal.counts[3], 0, 'Normal strength: at most 2');
  assert.ok(normal.counts[1] > 80 && normal.counts[2] > 80, `Normal mixes 1 and 2: ${normal.counts}`);
  assert.ok(normal.weights.every((weight) => weight <= FX_BUDGETS.normal.weight + 1e-9));
  for (const intensity of ['subtle', 'normal', 'strong']) {
    const wild = countsOf('wild', { intensity });
    assert.equal(wild.counts[3], 400, `Wild at ${intensity}: ${wild.counts}`);
    assert.ok(wild.weights.every((weight) => weight <= FX_BUDGETS[intensity].weight * 3 + 1e-9));
  }
  // Heavier combinations than Normal's budget allows, often.
  const heavy = countsOf('wild').weights.filter((weight) => weight > FX_BUDGETS.normal.weight + 1e-9).length;
  assert.ok(heavy > 200, `heavier than Normal: ${heavy} of 400`);
});

test('density: Wild stays under what may be drawn (the quality, a calm scene, the cost budget)', () => {
  assert.equal(countsOf('wild', { maxCount: 2 }, 100).counts[2], 100);
  assert.equal(countsOf('wild', { maxCount: 1 }, 100).counts[1], 100);
  assert.equal(countsOf('wild', { maxCount: 0 }, 20).counts[0], 20);
  const shuffle = newShuffle(31, 32);
  for (let roll = 0; roll < 200; roll += 1) {
    const combo = shuffle.next({ ...ASK, density: 'wild', costBudget: 3, costMax: 'light' });
    shuffle.shown(combo);
    assert.ok(combo.cost <= 3 && combo.ids.every((id) => byId.get(id).cost === 'light'), combo.key);
  }
  assert.ok(FX_MAX_ACTIVE === 3);
});

test('density: Wild allows Kaleido Spin + Halftone + Bloom; Normal never draws all three, even at Strong', () => {
  const allowed = new Set(['kaleido_spin', 'halftone', 'bloom']);
  for (let seed = 1; seed <= 40; seed += 1) {
    const wild = newShuffle(seed, seed + 100).next({ ...ASK, density: 'wild', allowed });
    assert.deepEqual(wild.ids, ['kaleido_spin', 'bloom', 'halftone']);
    for (const intensity of ['normal', 'strong']) {
      const normal = newShuffle(seed, seed + 100).next({
        ...ASK, intensity, density: 'normal', allowed,
      });
      assert.ok(normal.ids.length < 3, `${intensity}: ${normal.key}`);
    }
  }
});

test('density: Wild uses every link slot it can; Normal the Strength\'s count', () => {
  const ids = ['kaleido_spin', 'hue_wave', 'halftone'];
  const linkable = ids.filter((id) => Object.keys(byId.get(id).links).some((param) => !fxLinkViolation(byId.get(id), param)));
  assert.equal(linkable.length, 3);
  for (let seed = 0; seed < 30; seed += 1) {
    const shuffle = newShuffle(1, 50 + seed);
    assert.equal(shuffle.buildSeeded(ids, null, { intensity: 'normal', density: 'wild' }).links.length, 3);
    assert.ok(shuffle.buildSeeded(ids, null, { intensity: 'normal' }).links.length <= FX_BUDGETS.normal.links);
  }
});

/* ---------------- Role composition ---------------- */

function distinctShare(catalog, rolls = 600) {
  const shuffle = newShuffle(41, 42, catalog);
  let full = 0;
  let distinct = 0;
  let sameAll = 0;
  for (let roll = 0; roll < rolls; roll += 1) {
    const combo = shuffle.next({ ...ASK, density: 'wild' });
    shuffle.shown(combo);
    if (combo.ids.length !== 3) continue;
    full += 1;
    const roles = new Set(combo.ids.map((id) => FX_TABLE[id].role));
    if (roles.size === 3) distinct += 1;
    if (roles.size === 1) sameAll += 1;
  }
  return { share: distinct / full, sameAll, full };
}

test('roles: three-effect sets mix distinct roles strongly (against the same shuffle without roles)', () => {
  const withRoles = distinctShare(CATALOG);
  const without = distinctShare(CATALOG.map((fx) => ({ ...fx, role: undefined })));
  assert.ok(withRoles.full > 500);
  assert.ok(withRoles.share > 0.8, `distinct roles: ${withRoles.share}`);
  assert.ok(withRoles.share > without.share + 0.15, `${withRoles.share} vs ${without.share} without roles`);
  assert.ok(withRoles.sameAll <= 3, `all one role: ${withRoles.sameAll}`);
  // Normal two-effect sets too.
  const shuffle = newShuffle(43, 44);
  let pairs = 0;
  let mixed = 0;
  for (let roll = 0; roll < 600; roll += 1) {
    const combo = shuffle.next({ ...ASK, density: 'normal' });
    shuffle.shown(combo);
    if (combo.ids.length !== 2) continue;
    pairs += 1;
    if (FX_TABLE[combo.ids[0]].role !== FX_TABLE[combo.ids[1]].role) mixed += 1;
  }
  assert.ok(mixed / pairs > 0.85, `Normal pairs of two roles: ${mixed} of ${pairs}`);
});

/* ---------------- Same effects, new settings ---------------- */

test('new settings: rerollValues keeps exactly the ids, with a new seed and fresh values', () => {
  const shuffle = newShuffle(51, 52);
  const shown = shuffle.buildSeeded(['kaleido_spin', 'hue_wave', 'grain'], 'abc123');
  let changed = 0;
  for (let roll = 0; roll < 20; roll += 1) {
    const again = shuffle.rerollValues(shown.ids, { intensity: 'normal', avoidSeed: shown.seed });
    assert.deepEqual(again.ids, shown.ids);
    assert.notEqual(again.seed, shown.seed);
    assert.match(again.seed, /^[a-z0-9]{6}$/);
    if (JSON.stringify(again.fx.map((item) => item.values)) !== JSON.stringify(shown.fx.map((item) => item.values))) changed += 1;
    // Its seed gives it again (a star of it recalls these values).
    assert.deepEqual(shuffle.buildSeeded(again.ids, again.seed, { intensity: 'normal' }).fx.map((item) => item.values), again.fx.map((item) => item.values));
  }
  assert.equal(changed, 20);
  // Even a seed generator that repeats itself (its first two seeds alike)
  // does not give the seed showing.
  const repeating = (() => { const r = seededRandom(9); let n = 0; return () => (n++ < 12 ? 0.5 : r()); })();
  const stuck = createFxShuffle({ catalog: CATALOG, random: seededRandom(1), seedRandom: repeating });
  const first = stuck.buildSeeded(['grain'], null);
  assert.notEqual(stuck.rerollValues(['grain'], { avoidSeed: first.seed }).seed, first.seed);
});

/* ---------------- Settings ---------------- */

test('settings: visualizerFxDensity is Normal by default, Wild kept, anything else Normal, and saved', () => {
  assert.deepEqual(VISUALIZER_FX_DENSITIES, ['normal', 'wild']);
  assert.equal(normalizeVisualizerExtras({}).visualizerFxDensity, 'normal');
  assert.equal(normalizeVisualizerExtras({ visualizerFxDensity: 'wild' }).visualizerFxDensity, 'wild');
  for (const odd of ['Wild', 'loud', 1, null]) assert.equal(normalizeVisualizerExtras({ visualizerFxDensity: odd }).visualizerFxDensity, 'normal');
  assert.equal(normalizeSettings({ visualizerFxDensity: 'wild' }).visualizerFxDensity, 'wild');
  assert.equal(normalizeSettings({ visualizerFxDensity: 'x' }).visualizerFxDensity, 'normal');
});

/* ---------------- Panel and tab ---------------- */

function el(tag, className = '', attrs = {}, text = '') {
  const node = new FakeNodeEl(tag);
  node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
}
function checkField(label, className) {
  const field = el('label', className);
  const box = el('input', 'viz-box', { type: 'checkbox' });
  field.append(box);
  return { field, box };
}
function selectField(label, className) {
  const field = el('label', className);
  const select = el('select', 'viz-select');
  field.append(select);
  return { field, select };
}
const bridgeStub = { setClockShown() {}, setTriggersOn() {}, limiter: { room: () => true } };

async function makeFlow({ extras = {}, deps = {} } = {}) {
  const saved = [];
  const panel = buildFxPanel({
    el, checkField, selectField, section: { body: new FakeNodeEl('div') }, now: el('button', 'viz-btn viz-fx-now'),
  });
  const chain = {
    count: 0, drawnIds: [], failedIds: [], usesClock: false, linking: 0, stats: { programs: 0 }, passes: [],
    setPasses(list) { this.passes = list; this.count = list.length; this.drawnIds = list.map((pass) => pass.id); },
  };
  const state = { bars: 0 };
  const options = normalizeVisualizerExtras({ visualizerFx: true, ...extras });
  const flow = createFxFlow(options, panel, {
    chain: () => chain,
    current: () => 'tunnel',
    quality: () => 'high',
    tableQuality: () => 'high',
    stepDownFx: () => 3,
    destroyed: () => false,
    driftOn: () => false,
    started: () => true,
    lost: () => false,
    mood: () => ({ mood: 'steady', reading: { rhythm: 'steady' } }),
    bridge: () => bridgeStub,
    renderer: () => null,
    overlayDrawn: () => [],
    pendingChanges: () => new Map(),
    shownShuffleFavourite: () => null,
    overlaysOn: () => false,
    overlayShuffleOn: () => false,
    changeTimer: () => null,
    structure: () => null,
    transition: () => ({ busy: false }),
    bars: () => state.bars,
    summarize() {},
    entryOf: () => ({}),
    loadFxLibrary: () => import('../src/visualizer/vendor/psychedelia/engine/post-fx-library.js'),
    loadPalettes: () => import('../src/visualizer/vendor/psychedelia/engine/palettes.js'),
    random: seededRandom(3),
    clock: () => 0,
    listen: (node, name, fn) => node.addEventListener(name, fn),
    saveSettings: (partial) => saved.push(partial),
    shuffleCostMax: () => null,
    redrawUnderCaps() {},
    showStar() {},
    redrawIfHeld() {},
    guardedChange: (fn) => fn(),
    favouritesOnly: () => false,
    tryChange() {},
    rollOverlays() {},
    applyOverlays() {},
    ...deps,
  });
  wireFxPanel(panel, (node, name, fn) => node.addEventListener(name, fn), flow.handlers);
  flow.showFxChoice();
  await flow.ensureFx();
  return {
    flow, panel, saved, chain, state, s: flow.state,
  };
}

test('panel: "Effect shuffle: Normal / Wild" segments, pressed as set, greyed without effects or their shuffle', async () => {
  const m = await makeFlow();
  assert.equal(m.panel.densityField.getAttribute('aria-label'), 'Effect shuffle');
  assert.equal(m.panel.densityField.getAttribute('role'), 'group');
  assert.deepEqual(m.panel.densityButtons.map((button) => button.textContent), ['Normal', 'Wild']);
  assert.deepEqual(m.panel.densityButtons.map((button) => button.getAttribute('data-density')), ['normal', 'wild']);
  assert.deepEqual(m.panel.densityButtons.map((button) => button.className), ['viz-seg', 'viz-seg']);
  assert.deepEqual(m.panel.densityButtons.map((button) => button.getAttribute('aria-pressed')), ['true', 'false']);
  assert.deepEqual(m.panel.densityButtons.map((button) => button.disabled), [false, false]);
  assert.ok(m.panel.more.children.includes(m.panel.densityField));
  m.panel.shuffleField.box.checked = false;
  m.panel.shuffleField.box.dispatchEvent(new Event('change'));
  assert.deepEqual(m.panel.densityButtons.map((button) => button.disabled), [true, true], 'the density is the shuffle\'s');
  m.flow.showFxChoice();
  assert.deepEqual(m.panel.densityButtons.map((button) => button.disabled), [true, true]);
  const off = await makeFlow({ extras: { visualizerFx: false } });
  assert.deepEqual(off.panel.densityButtons.map((button) => button.disabled), [true, true]);
  const wild = await makeFlow({ extras: { visualizerFxDensity: 'wild' } });
  assert.deepEqual(wild.panel.densityButtons.map((button) => button.getAttribute('aria-pressed')), ['false', 'true']);
});

test('tab: switching to Wild saves it and rolls a fresh set of three at once; back to Normal rolls again', async () => {
  const m = await makeFlow();
  const before = m.s.combo;
  const changes = m.flow.stats.changes;
  click(m.panel.densityButtons[1]);
  assert.equal(m.s.density, 'wild');
  assert.deepEqual(m.saved.at(-1), { visualizerFxDensity: 'wild' });
  assert.equal(m.flow.stats.changes, changes + 1, 'a fresh roll');
  assert.notEqual(m.s.combo, before);
  assert.equal(m.s.combo.ids.length, 3);
  assert.deepEqual(m.chain.passes.map((pass) => pass.id), m.s.combo.ids);
  assert.deepEqual(m.panel.densityButtons.map((button) => button.getAttribute('aria-pressed')), ['false', 'true']);
  click(m.panel.densityButtons[1]);
  assert.equal(m.flow.stats.changes, changes + 1, 'the same choice again changes nothing');
  click(m.panel.densityButtons[0]);
  assert.equal(m.s.density, 'normal');
  assert.deepEqual(m.saved.at(-1), { visualizerFxDensity: 'normal' });
  assert.equal(m.flow.stats.changes, changes + 2);
  assert.ok(m.s.combo.ids.length <= 2);
  // With the shuffle off it is only saved.
  const hand = await makeFlow({ extras: { visualizerFxShuffle: false, visualizerFxSet: ['grain'] } });
  const handChanges = hand.flow.stats.changes;
  hand.flow.handlers.density('wild');
  assert.equal(hand.s.density, 'wild');
  assert.equal(hand.flow.stats.changes, handChanges);
  assert.deepEqual(hand.s.combo.ids, ['grain']);
});

test('tab: Wild re-rolls every 8 bars, whatever the timing; Normal never does', async () => {
  const m = await makeFlow({ extras: { visualizerFxDensity: 'wild', visualizerFxTiming: 'scene' } });
  const sets = [m.s.combo.key];
  for (let bar = 0; bar <= 40; bar += 0.25) {
    m.state.bars = bar;
    m.flow.fxStep(bar * 2, { beats: bar * 4, confidence: 1 });
    if (m.s.combo.key !== sets.at(-1)) sets.push(m.s.combo.key);
  }
  assert.equal(m.flow.stats.rerolls, 5, 'at bars 8, 16, 24, 32 and 40');
  assert.equal(sets.length, 6);
  assert.ok(m.s.combo.ids.length === 3);
  const normal = await makeFlow({ extras: { visualizerFxTiming: 'scene' } });
  for (let bar = 0; bar <= 40; bar += 0.25) {
    normal.state.bars = bar;
    normal.flow.fxStep(bar * 2, { beats: bar * 4, confidence: 1 });
  }
  assert.equal(normal.flow.stats.rerolls, 0);
  // The shuffle off: no re-roll.
  const hand = await makeFlow({ extras: { visualizerFxDensity: 'wild', visualizerFxShuffle: false, visualizerFxSet: ['grain'] } });
  for (let bar = 0; bar <= 20; bar += 1) { hand.state.bars = bar; hand.flow.fxStep(bar, { beats: bar * 4 }); }
  assert.equal(hand.flow.stats.rerolls, 0);
  assert.deepEqual(hand.s.combo.ids, ['grain']);
});

test('re-roll clock: fires on crossing into the next stretch, restarts when off', () => {
  const reroll = createFxReroll();
  assert.equal(reroll.step(3, true, 8), false);
  assert.equal(reroll.step(7.9, true, 8), false);
  assert.equal(reroll.step(8.1, true, 8), true);
  assert.equal(reroll.step(9, true, 8), false);
  assert.equal(reroll.step(17, false, 8), false);
  assert.equal(reroll.step(17, true, 8), false, 'counts again from when it came on');
  assert.equal(reroll.step(24, true, 8), true);
  assert.equal(reroll.step(30, true, 0), false);
  assert.equal(reroll.step(Number.NaN, true, 8), false);
});

test('panel: "New settings" beside "New effects now" keeps the effects and draws new settings; greyed with none', async () => {
  const m = await makeFlow({ extras: { visualizerFxShuffle: false, visualizerFxSet: ['grain', 'kaleido_spin', 'hue_wave'] } });
  const row = m.panel.more.children.find((node) => node.children?.includes(m.panel.now));
  assert.deepEqual(row.children.slice(0, 2), [m.panel.now, m.panel.reroll], 'right after "New effects now"');
  assert.equal(m.panel.reroll.textContent, 'New settings');
  assert.equal(FX_TEXT.rerollTitle, 'Keep these effects, roll new settings');
  assert.equal(m.panel.reroll.title, FX_TEXT.rerollTitle);
  assert.equal(m.panel.reroll.getAttribute('aria-label'), null, 'the visible label is its accessible name');
  assert.equal(m.panel.reroll.disabled, false);
  const before = m.s.combo;
  assert.deepEqual(before.ids, ['kaleido_spin', 'hue_wave', 'grain']);
  for (let press = 0; press < 3; press += 1) {
    const shown = m.s.combo;
    click(m.panel.reroll);
    assert.deepEqual(m.s.combo.ids, shown.ids, 'the exact same effects');
    assert.deepEqual(m.s.chosen, shown.ids);
    assert.notEqual(m.s.combo.seed, shown.seed, 'a new seed');
    assert.notDeepEqual(m.s.combo.fx.map((item) => item.values), shown.fx.map((item) => item.values), 'fresh values');
    assert.deepEqual(m.chain.passes.map((pass) => pass.id), shown.ids);
  }
  assert.equal(m.flow.stats.newSettings, 3);
  assert.deepEqual(m.s.set, ['grain', 'kaleido_spin', 'hue_wave'], 'the hand set is unchanged');
  // A shuffled set stays the shuffle's.
  const shuffled = await makeFlow();
  click(shuffled.panel.reroll);
  assert.equal(shuffled.s.combo.shuffled, true);
  // None showing, or effects off: greyed, and a press does nothing.
  const none = await makeFlow({ extras: { visualizerFxShuffle: false, visualizerFxSet: [] } });
  assert.equal(none.panel.reroll.disabled, true);
  assert.equal(none.panel.reroll.title, FX_TEXT.rerollNone);
  const changes = none.flow.stats.changes;
  click(none.panel.reroll);
  assert.equal(none.flow.stats.changes, changes);
  const off = await makeFlow({ extras: { visualizerFx: false } });
  assert.equal(off.panel.reroll.disabled, true);
});

test('panel: what the new controls say is in American spelling', async () => {
  const m = await makeFlow();
  const texts = [
    m.panel.densityField.getAttribute('aria-label'), m.panel.densityField.getAttribute('title'), ...m.panel.densityButtons.map((button) => button.textContent),
    m.panel.reroll.textContent, m.panel.reroll.title, FX_TEXT.density, FX_TEXT.densityTitle, FX_TEXT.reroll, FX_TEXT.rerollTitle, FX_TEXT.rerollNone,
  ];
  for (const text of texts) assert.doesNotMatch(text, /favourite|colour|behaviour|centre|grey/i, text);
  assert.equal(m.panel.densityField.getAttribute('title'), FX_TEXT.densityTitle);
});

test('panel: timing dropdown disables when Shuffle effects is off, and Loading text only shows while loading is true', async () => {
  const m = await makeFlow();
  assert.equal(m.panel.timingField.select.disabled, false, 'enabled while effects and shuffle are on');
  m.panel.shuffleField.box.checked = false;
  m.panel.shuffleField.box.dispatchEvent(new Event('change'));
  assert.equal(m.panel.timingField.select.disabled, true, 'disabled when Shuffle effects is off');
  m.panel.shuffleField.box.checked = true;
  m.panel.shuffleField.box.dispatchEvent(new Event('change'));
  assert.equal(m.panel.timingField.select.disabled, false, 're-enabled when Shuffle effects is back on');

  // Stopped with items === null and loading === false must not show Loading effects...
  renderFx(m.panel, {
    on: true, chosen: [], drawn: [], failed: [], items: null, byId, loadFailed: false, loading: false, entry: null, most: 3, capped: [],
  });
  assert.equal(m.panel.line.textContent, '');
  assert.equal(m.panel.line.hidden, true);
  renderFx(m.panel, {
    on: true, chosen: [], drawn: [], failed: [], items: null, byId, loadFailed: false, loading: true, entry: null, most: 3, capped: [],
  });
  assert.equal(m.panel.line.textContent, FX_TEXT.loading);
  assert.equal(m.panel.line.hidden, false);

  // External applySettings updates active FX parameters (set, intensity, density) without writing back.
  const beforeSaves = m.saved.length;
  m.flow.applySettings(normalizeVisualizerExtras({
    visualizerFx: true, visualizerFxShuffle: false, visualizerFxSet: ['grain', 'hue_wave'], visualizerFxIntensity: 'strong', visualizerFxDensity: 'normal',
  }));
  assert.deepEqual(m.s.chosen, ['hue_wave', 'grain'], 'external visualizerFxSet applied');
  assert.equal(m.s.intensity, 'strong', 'external visualizerFxIntensity applied');
  assert.equal(m.saved.length, beforeSaves, 'applySettings did not write back');
});

/* ---------------- Files ---------------- */

const lines = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'latin1').split('\n').length - 1;

test('monoliths stay under their ceilings', () => {
  assert.ok(lines('src/visualizer/index.js') <= 3270, `index.js: ${lines('src/visualizer/index.js')}`);
  assert.ok(lines('src/visualizer/fx-chain.js') <= 901, `fx-chain.js: ${lines('src/visualizer/fx-chain.js')}`);
  assert.ok(lines('src/visualizer/overlay-layer.js') <= 960, `overlay-layer.js: ${lines('src/visualizer/overlay-layer.js')}`);
});

test('files: ASCII only, Windows line endings', () => {
  for (const name of [
    'src/visualizer/fx-density.js', 'src/visualizer/fx-catalog.js', 'src/visualizer/fx-shuffle.js', 'src/visualizer/fx-panel.js',
    'src/visualizer/fx-controller.js', 'src/visualizer/overlay-sync.js', 'src/visualizer/fx-triggers.js', 'src/lib/visualizer-settings.js',
    'src/visualizer/index.js', 'src/visualizer/visualizer.css', 'tests/visualizer-fx-phase3.test.js',
  ]) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.equal(/[^\x00-\x7f]/.test(text), false, `${name} is ASCII`);
    assert.equal(/(^|[^\r])\n/.test(text), false, `${name} has Windows line endings only`);
  }
});
