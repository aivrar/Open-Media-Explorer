import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  VISUALIZER_FX_FAVOURITES_MAX, VISUALIZER_FX_FAVOURITE_IDS_MAX, VISUALIZER_FX_POOLS,
  normalizeVisualizerExtras, normalizeVisualizerFxFavourites, parseVisualizerFxFavourite,
} from '../src/lib/visualizer-settings.js';
import {
  FX_SIGNED_DEADZONE, FX_SIGNED_RATES, FX_TABLE, fxCatalog, fxOrder,
} from '../src/visualizer/fx-catalog.js';
import {
  FX_FAVOURITE_RECENT, fxFavouriteBaseKey, fxFavouriteLabel, fxSeedForId, formatFxFavourite, generateFxSeed,
  isFxFavourite, parseFxFavourite, pickFxFavourite, removeFxFavourite, toggleFxFavourite,
} from '../src/visualizer/fx-favourites.js';
import {
  FX_BUDGETS, createFxShuffle, fxSignedValue, fxValues,
} from '../src/visualizer/fx-shuffle.js';
import { FX_TEXT, buildFxPanel, wireFxPanel } from '../src/visualizer/fx-panel.js';
import { createFxFlow } from '../src/visualizer/fx-controller.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeNodeEl } from './helpers/visualizer-fakes.js';

const { PsyPalettes } = loadPalettes({});
const { PostFxLibrary } = loadPostFx({ PsyPalettes });
const CATALOG = fxCatalog(PostFxLibrary, PsyPalettes);
const byId = new Map(CATALOG.map((fx) => [fx.id, fx]));
const SEED = 'k3f9z1';
const STAR_FULL = String.fromCharCode(0x2605);
const STAR_EMPTY = String.fromCharCode(0x2606);
const click = (node) => node.dispatchEvent(new Event('click'));
/** A click on `target` heard by `parent` (the fake elements do not bubble). */
function clickWithin(parent, target) {
  const event = new Event('click');
  Object.defineProperty(event, 'target', { value: target });
  parent.dispatchEvent(event);
}
const sortedKey = (ids) => [...ids].sort().join('+');

/** The same hash fx-favourites.js names (FNV-1a of "seed:id"), written out
 *  here so a change to either side shows. */
function oracleSeed(seed, id) {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${id}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0) || 1;
}

const newShuffle = (random = 1, seedRandom = 2) => createFxShuffle({
  catalog: CATALOG, random: seededRandom(random), seedRandom: seededRandom(seedRandom),
});

/* ---------------- 1. Golden seed ---------------- */

test('golden seed: an effect\'s seed is the 32-bit hash of "seed:id", stable, never 0, one per effect', () => {
  for (const id of ['hue_wave', 'kaleido_spin', 'bloom', 'palette_map']) {
    const number = fxSeedForId(SEED, id);
    assert.equal(number, oracleSeed(SEED, id), id);
    assert.ok(Number.isInteger(number) && number > 0 && number <= 0xffffffff, id);
  }
  assert.notEqual(fxSeedForId(SEED, 'hue_wave'), fxSeedForId(SEED, 'kaleido_spin'));
  assert.notEqual(fxSeedForId(SEED, 'hue_wave'), fxSeedForId('k3f9z2', 'hue_wave'));
  assert.equal(fxSeedForId(SEED, 'hue_wave'), fxSeedForId(SEED, 'hue_wave'));
  assert.ok(fxSeedForId(null, null) > 0, 'a missing seed or id still gives a seed');
});

test('golden seed: every effect draws exactly the values of its own seed, alone or beside any siblings', () => {
  const one = newShuffle(1, 2);
  const two = newShuffle(99, 77); // other generators: the saved seed is all that counts
  const strength = FX_BUDGETS.normal.strength;
  CATALOG.forEach((fx, index) => {
    const expected = fxValues(fx, seededRandom(oracleSeed(SEED, fx.id)), strength);
    const sibling = CATALOG[(index + 1) % CATALOG.length].id;
    const sibling2 = CATALOG[(index + 7) % CATALOG.length].id;
    const alone = one.buildSeeded([fx.id], SEED, { intensity: 'normal' });
    assert.deepEqual(alone.fx[0].values, expected, `${fx.id} alone`);
    const pair = two.buildSeeded([sibling, fx.id], SEED, { intensity: 'normal' });
    assert.deepEqual(pair.fx.find((item) => item.id === fx.id).values, expected, `${fx.id} beside ${sibling}`);
    const trio = one.buildSeeded([sibling2, fx.id, sibling], SEED, { intensity: 'normal' });
    assert.deepEqual(trio.fx.find((item) => item.id === fx.id).values, expected, `${fx.id} in a trio`);
    assert.equal(alone.seed, SEED);
  });
});

test('golden seed: the same ids and seed give the same combination again, whatever else the shuffle has done', () => {
  const one = newShuffle(1, 2);
  const two = newShuffle(5, 6);
  const ids = ['hue_wave', 'kaleido_spin', 'bloom'];
  const first = one.buildSeeded(ids, SEED, { intensity: 'strong' });
  for (let at = 0; at < 6; at += 1) one.shown(one.next({ intensity: 'normal', mood: 'steady' }));
  assert.deepEqual(one.buildSeeded(ids, SEED, { intensity: 'strong' }), first);
  assert.deepEqual(two.buildSeeded(ids.slice().reverse(), SEED, { intensity: 'strong' }), first, 'the order given does not matter');
  assert.deepEqual(first.ids, fxOrder(CATALOG, ids), 'in the chain\'s order');
  assert.deepEqual(first.ids, ['kaleido_spin', 'hue_wave', 'bloom'], 'by role: warp, optic, echo');
  assert.equal(first.ids.length, 3);
  assert.notDeepEqual(two.buildSeeded(ids, 'k3f9z2', { intensity: 'strong' }).fx.map((item) => item.values), first.fx.map((item) => item.values));
  assert.equal(first.key, first.ids.join('+'));
});

test('golden seed: the shuffle\'s picks carry a seed, and a star\'s seed gives the values shown', () => {
  const shuffle = newShuffle(3, 4);
  const combo = shuffle.next({ intensity: 'normal', mood: 'steady' });
  assert.match(combo.seed, /^[a-z0-9]{6}$/);
  const again = shuffle.buildSeeded(combo.ids, combo.seed, { intensity: 'normal' });
  assert.deepEqual(again.fx.map((item) => item.values), combo.fx.map((item) => item.values));
  assert.deepEqual(again.links, combo.links);
});

/* ---------------- 2. Signed rates never near zero ---------------- */

const SIGNED = [];
for (const [id, row] of Object.entries(FX_TABLE)) {
  for (const [param, spec] of Object.entries(row.ranges)) {
    if (Array.isArray(spec) && spec[2] === 'signed') SIGNED.push({ id, param, lo: spec[0], hi: spec[1] });
  }
}

test('zero crossing: the signed ranges of the table are exactly the listed rates, and cross zero', () => {
  assert.deepEqual(SIGNED.map((row) => `${row.id}.${row.param}`).sort(), [...FX_SIGNED_RATES].sort());
  assert.ok(SIGNED.length >= 8);
  for (const row of SIGNED) {
    assert.ok(row.lo < 0 && row.hi > 0, `${row.id}.${row.param} crosses zero`);
    assert.ok(byId.has(row.id), `${row.id} is in the catalog`);
  }
  assert.equal(FX_SIGNED_DEADZONE, 0.25);
});

test('zero crossing: fxSignedValue keeps off zero and splits at even odds', () => {
  for (const [lo, hi] of [[-1.5, 1.5], [-0.4, 0.4], [-0.03, 0.03], [-1, 0.5]]) {
    let below = 0;
    let above = 0;
    for (let step = 0; step < 200; step += 1) {
      const value = fxSignedValue(lo, hi, step / 200);
      if (value < 0) {
        below += 1;
        assert.ok(value <= lo * FX_SIGNED_DEADZONE + 1e-12 && value >= lo - 1e-12, `${value} in ${lo}`);
      } else {
        above += 1;
        assert.ok(value >= hi * FX_SIGNED_DEADZONE - 1e-12 && value <= hi + 1e-12, `${value} in ${hi}`);
      }
    }
    assert.equal(below, 100);
    assert.equal(above, 100);
  }
  // The ends of the rolls: nearest zero at the start of each side, the range's end at the other.
  assert.ok(Math.abs(fxSignedValue(-1.5, 1.5, 0) + 0.375) < 1e-12);
  assert.ok(Math.abs(fxSignedValue(-1.5, 1.5, 0.4999999) + 1.5) < 1e-6);
  assert.ok(Math.abs(fxSignedValue(-1.5, 1.5, 0.5) - 0.375) < 1e-12);
  assert.ok(Math.abs(fxSignedValue(-1.5, 1.5, 0.9999999) - 1.5) < 1e-6);
});

test('zero crossing: 200 drawn builds of every signed param stay out of the dead zone, both ways', () => {
  const seeds = [];
  const make = seededRandom(11);
  for (let at = 0; at < 200; at += 1) seeds.push(generateFxSeed(make));
  const shuffle = newShuffle(1, 2);
  for (const { id, param, lo, hi } of SIGNED) {
    let negative = 0;
    let positive = 0;
    let nearest = Infinity;
    for (const seed of seeds) {
      const value = shuffle.buildSeeded([id], seed, { intensity: 'normal' }).fx[0].values[param];
      assert.ok(Number.isFinite(value), `${id}.${param}`);
      if (value < 0) {
        negative += 1;
        assert.ok(value >= lo - 1e-12, `${id}.${param} ${value} above its low end`);
        assert.ok(-value >= -lo * FX_SIGNED_DEADZONE - 1e-12, `${id}.${param} ${value} too near zero`);
      } else {
        positive += 1;
        assert.ok(value <= hi + 1e-12, `${id}.${param} ${value} past its high end`);
        assert.ok(value >= hi * FX_SIGNED_DEADZONE - 1e-12, `${id}.${param} ${value} too near zero`);
      }
      nearest = Math.min(nearest, Math.abs(value));
    }
    assert.ok(negative > 0 && positive > 0, `${id}.${param} goes both ways (${negative} / ${positive})`);
    assert.ok(nearest >= Math.min(-lo, hi) * FX_SIGNED_DEADZONE - 1e-12, `${id}.${param} never near zero`);
  }
});

test('zero crossing: the shuffle\'s own values (next) obey it too', () => {
  const shuffle = newShuffle(8, 9);
  let drawn = 0;
  for (let at = 0; at < 200; at += 1) {
    const combo = shuffle.next({ intensity: 'strong', mood: at % 2 ? 'energetic' : 'calm' });
    shuffle.shown(combo);
    for (const item of combo.fx) {
      for (const row of SIGNED.filter((entry) => entry.id === item.id)) {
        drawn += 1;
        const end = item.values[row.param] < 0 ? -row.lo : row.hi;
        assert.ok(Math.abs(item.values[row.param]) >= end * FX_SIGNED_DEADZONE - 1e-12, `${row.id}.${row.param}`);
      }
    }
  }
  assert.ok(drawn > 0, 'signed rates came up in 200 shuffles');
});

/* ---------------- 3. The standalone favorites format ---------------- */

test('format: up to three ids sorted, each once, with an optional @seed', () => {
  assert.equal(VISUALIZER_FX_FAVOURITE_IDS_MAX, 3);
  assert.equal(formatFxFavourite(['kaleido_spin', 'hue_wave'], SEED), `hue_wave+kaleido_spin@${SEED}`);
  assert.equal(formatFxFavourite([{ id: 'bloom' }, { id: 'a_fx' }, 'grain']), 'a_fx+bloom+grain');
  assert.equal(formatFxFavourite(['bloom'], null), 'bloom', 'no seed: no "@"');
  assert.equal(formatFxFavourite(['bloom'], 'BAD!'), 'bloom', 'a seed of another shape is left out');
  assert.equal(formatFxFavourite(['bloom', 'bloom']), 'bloom', 'an effect once');
  assert.deepEqual(parseFxFavourite(`bloom+hue_wave@${SEED}`), { ids: ['bloom', 'hue_wave'], seed: SEED });
  assert.deepEqual(parseFxFavourite('bloom'), { ids: ['bloom'], seed: null });
  assert.deepEqual(parseVisualizerFxFavourite('a+b+c'), { ids: ['a', 'b', 'c'], seed: null });
  assert.equal(fxFavouriteBaseKey(`bloom+hue_wave@${SEED}`), 'bloom+hue_wave');
  assert.equal(fxFavouriteBaseKey('nonsense words'), '');
});

test('format: four ids, a repeated id and any other token are refused', () => {
  assert.equal(parseFxFavourite('a+b+c+d'), null);
  assert.equal(parseFxFavourite('a+b+c+d@abc'), null);
  assert.equal(formatFxFavourite(['a', 'b', 'c', 'd']), null);
  assert.equal(formatFxFavourite([]), null);
  assert.equal(formatFxFavourite('bloom'), null, 'not a list');
  assert.equal(parseFxFavourite('bloom+bloom'), null, 'duplicate');
  assert.equal(parseFxFavourite('bloom+hue_wave+bloom'), null, 'duplicate');
  const tooLong = `a${'b'.repeat(24)}`;
  for (const bad of [
    '', '@abc', 'Bloom', '1bloom', 'bloom++hue_wave', '+bloom', 'bloom+', 'bloom@', 'bloom@ABC', 'bloom@abcdefghi',
    'bloom hue_wave', 'bloom,hue_wave', 'bloom@k3f9z1@x', 'bloom@ab-c', tooLong, 7, null, undefined, {}, ['bloom'],
  ]) {
    assert.equal(parseFxFavourite(bad), null, String(bad));
  }
  assert.ok(parseFxFavourite(tooLong.slice(1)), 'an id of 24 characters fits');
});

test('format: the list keeps well-formed, distinct sets, oldest first, at most 64 (the newest kept)', () => {
  assert.equal(VISUALIZER_FX_FAVOURITES_MAX, 64);
  const many = [];
  for (let at = 0; at < 70; at += 1) many.push(`fx_${at}@abc${at}`);
  const kept = normalizeVisualizerFxFavourites([...many, 'Bad Token', 'fx_1@abc1', 'a+b+c+d', 7, null]);
  assert.equal(kept.length, 64);
  assert.deepEqual(kept, many.slice(6), 'the newest 64, in order');
  assert.deepEqual(normalizeVisualizerFxFavourites('bloom'), []);
  assert.deepEqual(normalizeVisualizerFxFavourites(['bloom', 'bloom', 'grain', 'x y']), ['bloom', 'grain']);
  assert.deepEqual(normalizeVisualizerFxFavourites(['bloom+grain@old', 'wave', 'grain+bloom@new']),
    ['wave', 'grain+bloom@new'], 'the latest seed is kept for the same set');
  // A full list drops its oldest when another is starred.
  const full = many.slice(0, 64);
  const next = toggleFxFavourite(full, { ids: ['new_fx'], seed: 'zzz' });
  assert.equal(next.added, true);
  assert.equal(next.list.length, 64);
  assert.equal(next.list[0], full[1]);
  assert.equal(next.list[63], 'new_fx@zzz');
});

test('format: starring adds, starring the same effects again (any seed) removes; the check ignores order and seed', () => {
  const one = toggleFxFavourite([], { ids: ['hue_wave', 'bloom'], seed: SEED });
  assert.deepEqual(one, {
    list: [`bloom+hue_wave@${SEED}`], added: true, removed: false, entry: `bloom+hue_wave@${SEED}`,
  });
  assert.equal(isFxFavourite(one.list, ['hue_wave', 'bloom']), true);
  assert.equal(isFxFavourite(one.list, ['bloom']), false);
  assert.equal(isFxFavourite(one.list, []), false);
  const off = toggleFxFavourite(one.list, { ids: ['bloom', 'hue_wave'], seed: 'other1' });
  assert.deepEqual(off.list, []);
  assert.equal(off.removed, true);
  assert.equal(off.entry, `bloom+hue_wave@${SEED}`);
  assert.equal(toggleFxFavourite(one.list, { ids: [] }).entry, null, 'nothing to star');
  assert.equal(toggleFxFavourite(one.list, 'Bad Token').added, false);
  assert.deepEqual(toggleFxFavourite([], 'bloom@abc').list, ['bloom@abc'], 'a string works too');
  assert.deepEqual(removeFxFavourite(['bloom', 'grain@abc'], 'bloom'), ['grain@abc']);
});

test('format: seeds are six base-36 characters from their own generator', () => {
  assert.match(generateFxSeed(seededRandom(5)), /^[a-z0-9]{6}$/);
  assert.equal(generateFxSeed(seededRandom(5)), generateFxSeed(seededRandom(5)));
  assert.equal(generateFxSeed(() => 0.9999999), 'zzzzzz');
  assert.equal(generateFxSeed(() => 0), '000000');
  assert.ok(parseFxFavourite(`bloom@${generateFxSeed()}`), 'a made seed is a valid seed');
});

/* ---------------- 4. Settings round trip ---------------- */

test('settings: saved sets with an effect of a later build survive a round trip', () => {
  const saved = ['hue_wave+future_wow_fx@abc12', 'bloom', 'grain+prism_split@k3f9z1'];
  const once = normalizeSettings({ visualizerFxFavourites: saved });
  assert.deepEqual(once.visualizerFxFavourites, saved);
  const text = JSON.parse(JSON.stringify(once));
  const twice = normalizeSettings(text);
  assert.deepEqual(twice.visualizerFxFavourites, saved);
  assert.deepEqual(normalizeVisualizerExtras(twice).visualizerFxFavourites, saved);
  assert.deepEqual(normalizeSettings({}).visualizerFxFavourites, [], 'none by default');
  assert.deepEqual(normalizeSettings({ visualizerFxFavourites: 'bloom' }).visualizerFxFavourites, []);
  // Starring and removing leave the unknown one alone.
  const starred = toggleFxFavourite(saved, { ids: ['crt'], seed: 'q1' }).list;
  assert.equal(starred.includes('hue_wave+future_wow_fx@abc12'), true);
  assert.deepEqual(removeFxFavourite(starred, 'crt@q1'), saved);
  // This build names the effect it has and shows the id of the one it has not.
  assert.equal(fxFavouriteLabel('hue_wave+future_wow_fx@abc12'), `${byId.get('hue_wave').label} + future_wow_fx`);
  assert.equal(fxFavouriteLabel('nonsense words'), '');
});

test('settings: the pool is "all" or "favourites", anything else is "all"', () => {
  assert.deepEqual([...VISUALIZER_FX_POOLS], ['all', 'favourites']);
  assert.equal(normalizeSettings({}).visualizerFxPool, 'all');
  assert.equal(normalizeSettings({ visualizerFxPool: 'favourites' }).visualizerFxPool, 'favourites');
  assert.equal(normalizeSettings({ visualizerFxPool: 'all' }).visualizerFxPool, 'all');
  for (const odd of ['favorites', 'Favourites', 'ALL', '', 'none', 7, null, undefined, true, ['all']]) {
    assert.equal(normalizeSettings({ visualizerFxPool: odd }).visualizerFxPool, 'all', String(odd));
  }
  const round = normalizeSettings(JSON.parse(JSON.stringify(normalizeSettings({ visualizerFxPool: 'favourites' }))));
  assert.equal(round.visualizerFxPool, 'favourites');
});

/* ---------------- 5. Strength-following recall ---------------- */

const STRENGTH_PARAMS = [['bloom', 'intensity', 0.3, 0.8], ['hue_wave', 'amount', 0.25, 0.8]];

function checkScaled(subtle, normal, strong) {
  const k = FX_BUDGETS;
  for (const [id, param, lo] of STRENGTH_PARAMS) {
    const pick = (combo) => combo.fx.find((item) => item.id === id).values[param];
    const [a, b, c] = [pick(subtle), pick(normal), pick(strong)];
    assert.ok(a >= lo - 1e-12 && a <= b + 1e-12 && b <= c + 1e-12, `${id}.${param}: ${a} <= ${b} <= ${c}`);
    if (a - lo > 1e-9) {
      assert.ok(c > a, `${id}.${param} is stronger at Strong`);
      assert.ok(Math.abs((c - lo) / (a - lo) - k.strong.strength / k.subtle.strength) < 1e-9, `${id}.${param} scales with the Strength`);
      assert.ok(Math.abs((b - lo) / (a - lo) - k.normal.strength / k.subtle.strength) < 1e-9, `${id}.${param} normal`);
    }
  }
}

test('recall: the same @seed set at Subtle, Normal and Strong follows the Strength; the rest is unchanged', () => {
  const shuffle = newShuffle(1, 2);
  const ids = ['bloom', 'hue_wave', 'kaleido_spin'];
  const [subtle, normal, strong] = ['subtle', 'normal', 'strong'].map((strength) => shuffle.buildSeeded(ids, SEED, { strength }));
  checkScaled(subtle, normal, strong);
  for (const item of strong.fx) {
    const calm = subtle.fx.find((other) => other.id === item.id).values;
    const fx = byId.get(item.id);
    for (const [param, value] of Object.entries(item.values)) {
      const spec = fx.ranges[param];
      if (spec && !Array.isArray(spec) && Array.isArray(spec.strength)) continue; // these follow the Strength
      assert.equal(value, calm[param], `${item.id}.${param} does not depend on the Strength`);
    }
  }
  assert.equal(subtle.intensity, 'subtle');
  assert.equal(strong.intensity, 'strong');
  assert.equal(subtle.seed, SEED);
  assert.ok(subtle.links.length <= FX_BUDGETS.subtle.links);
  assert.ok(strong.links.length <= FX_BUDGETS.strong.links);
  assert.ok(strong.links.length >= subtle.links.length);
  // context.intensity asks the same as context.strength.
  assert.deepEqual(shuffle.buildSeeded(ids, SEED, { intensity: 'strong' }), strong);
});

/* ---------------- 6. Shuffle from favorites ---------------- */

const LIGHT = ['hue_wave', 'prism_split', 'oil_slick', 'velvet_duotone', 'filigree_emboss', 'mercury_sheen', 'silk_refract', 'neon_contour'];
const lightSets = (count) => LIGHT.slice(0, count).map((id, at) => `${id}@s${at}x`);
const baseOf = (combo) => fxFavouriteBaseKey(combo.favourite);

function drawFavourites(favourites, count, extra = {}) {
  const shuffle = newShuffle(21, 22);
  const out = [];
  for (let at = 0; at < count; at += 1) {
    const combo = shuffle.next({
      intensity: 'normal', mood: 'steady', pool: 'favourites', favourites, ...extra,
    });
    shuffle.shown(combo);
    out.push(combo);
  }
  return { out, shuffle };
}

test('favorites pool: no saved set comes back within min(n - 1, 6) picks', () => {
  assert.equal(FX_FAVOURITE_RECENT, 6);
  for (const count of [2, 3, 5, 8]) {
    const favourites = lightSets(count);
    const keep = Math.min(count - 1, 6);
    const { out, shuffle } = drawFavourites(favourites, 60);
    assert.equal(shuffle.stats.favourites, 60);
    out.forEach((combo, at) => {
      assert.ok(favourites.includes(combo.favourite), `${combo.favourite} is one saved`);
      assert.equal(fxFavouriteBaseKey(combo.favourite), combo.key, 'the whole saved set is shown');
      for (let back = 1; back <= keep && at - back >= 0; back += 1) {
        assert.notEqual(baseOf(combo), baseOf(out[at - back]), `n=${count}: pick ${at} repeats pick ${at - back}`);
      }
    });
    assert.equal(new Set(out.map(baseOf)).size, count, `n=${count}: every saved set comes up`);
  }
  const single = drawFavourites(lightSets(1), 5).out;
  assert.ok(single.every((combo) => combo.favourite === lightSets(1)[0]), 'a lone set is shown again and again');
});

test('favorites pool: pickFxFavourite keeps the last few out, matched without their seeds', () => {
  const list = ['a_fx@one11', 'b_fx@two22', 'c_fx@three'];
  const picks = new Set();
  for (let at = 0; at < 60; at += 1) {
    picks.add(pickFxFavourite(list, ['a_fx@other', 'b_fx'], seededRandom(at + 1)));
  }
  assert.deepEqual([...picks], ['c_fx@three']);
  assert.equal(pickFxFavourite([], []), null);
  assert.equal(pickFxFavourite(['bad token'], []), null);
  assert.equal(pickFxFavourite(['a_fx'], ['a_fx']), 'a_fx', 'a lone set is never kept out');
});

test('favorites pool: the set shown has its seed\'s values, an effect of a later build is dropped', () => {
  const favourites = [`hue_wave+ghost_fx_99@${SEED}`];
  const { out } = drawFavourites(favourites, 3);
  const [combo] = out;
  assert.deepEqual(combo.ids, ['hue_wave']);
  assert.equal(combo.seed, SEED);
  assert.equal(combo.favourite, favourites[0]);
  const alone = newShuffle(5, 6).buildSeeded(['hue_wave'], SEED, { intensity: 'normal' });
  assert.deepEqual(combo.fx[0].values, alone.fx[0].values, 'a missing sibling changes nothing');
  assert.ok(out.every((item) => item.ids.join('+') === 'hue_wave'));
  // A set of ids this build does not have at all is never picked.
  const mixed = drawFavourites([`ghost_only@abc12`, 'grain@zzz99'], 12);
  assert.ok(mixed.out.every((item) => item.favourite === 'grain@zzz99'));
  assert.equal(mixed.shuffle.stats.favourites, 12);
});

test('favorites pool: what the scene and quality allow cuts a saved set, the heaviest first', () => {
  const entry = `bloom+hue_wave@${SEED}`;
  const only = drawFavourites([entry], 1, { allowed: new Set(['hue_wave']) }).out[0];
  assert.deepEqual(only.ids, ['hue_wave']);
  const one = drawFavourites([entry], 1, { maxCount: 1 }).out[0];
  assert.deepEqual(one.ids, ['hue_wave'], 'Bloom (medium) goes before Hue Wave (light)');
  const light = drawFavourites([entry], 1, { costMax: 'light' }).out[0];
  assert.deepEqual(light.ids, ['hue_wave']);
  const none = drawFavourites([entry], 1, { maxCount: 0 }).out[0];
  assert.deepEqual(none.ids, [], 'nothing may be drawn');
  const whole = drawFavourites([entry], 1).out[0];
  // The chain's order (effects phase 3: by role, Hue Wave an optic, Bloom an echo).
  assert.deepEqual(whole.ids, fxOrder(CATALOG, ['bloom', 'hue_wave']));
  assert.deepEqual(whole.ids, ['hue_wave', 'bloom']);
});

test('favorites pool: with none saved or none usable it falls back to every effect, cleanly', () => {
  for (const favourites of [[], undefined, null, 'bloom', ['ghost_one@abc'], ['bad token'], ['ghost_a+ghost_b']]) {
    const shuffle = newShuffle(31, 32);
    const combo = shuffle.next({
      intensity: 'normal', mood: 'steady', pool: 'favourites', favourites,
    });
    assert.ok(Array.isArray(combo.ids) && combo.ids.length > 0, `${String(favourites)}: a combination from all effects`);
    assert.equal(combo.favourite, undefined);
    assert.equal(shuffle.stats.favourites, 0);
    assert.match(combo.seed, /^[a-z0-9]{6}$/);
    for (const id of combo.ids) assert.ok(byId.has(id));
  }
  // The same shuffle as before when the pool is All, whatever is saved.
  const plain = newShuffle(31, 32).next({ intensity: 'normal', mood: 'steady' });
  const pooled = newShuffle(31, 32).next({
    intensity: 'normal', mood: 'steady', pool: 'all', favourites: lightSets(3),
  });
  assert.deepEqual(pooled, plain);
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

const flowStub = {
  setClockShown() {}, setTriggersOn() {}, limiter: { room: () => true },
};

async function makeFlow({ extras = {}, deps = {} } = {}) {
  const saved = [];
  const panel = buildFxPanel({
    el, checkField, selectField, section: { body: new FakeNodeEl('div') }, now: el('button', 'viz-btn viz-fx-now'),
  });
  const chain = {
    count: 0, drawnIds: [], failedIds: [], usesClock: false, linking: 0, stats: { programs: 0 }, passes: [],
    setPasses(list) { this.passes = list; this.count = list.length; this.drawnIds = list.map((pass) => pass.id); },
  };
  const state = { favouritesOnly: false, shown: null };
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
    bridge: () => flowStub,
    renderer: () => null,
    overlayDrawn: () => [],
    pendingChanges: () => new Map(),
    shownShuffleFavourite: () => state.shown,
    overlaysOn: () => false,
    overlayShuffleOn: () => false,
    changeTimer: () => null,
    structure: () => null,
    transition: () => ({ busy: false }),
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
    favouritesOnly: () => state.favouritesOnly,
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
const chipsOf = (panel) => panel.favsEl.children;
const visibleTexts = (panel) => [panel.star, ...panel.poolButtons, panel.poolNote, panel.poolField, ...panel.favsEl.descendants()]
  .flatMap((node) => [node.textContent, node.title, node.getAttribute('aria-label')]).filter(Boolean);

test('scene precedence: a scene\'s saved look comes before the pool, and the pool only counts without one', async () => {
  const favourites = [`hue_wave@${SEED}`, 'grain@abc123', 'crt@xyz789'];
  const m = await makeFlow({ extras: { visualizerFxFavourites: favourites, visualizerFxPool: 'favourites', visualizerFxShuffle: true } });
  // Scene shuffle not on its saved looks: the pool decides.
  const rolled = m.flow.rollFx();
  assert.ok(favourites.includes(rolled.favourite), 'from the saved sets');
  assert.equal(rolled.shuffled, true);
  // On a scene's saved look the pool is left alone.
  m.state.favouritesOnly = true;
  assert.equal(m.flow.rollFx().favourite, undefined, 'a scene saved look is showing: no pool');
  // And the look's own effects are what start.
  m.state.shown = { scene: 'tunnel', fx: ['prism_split'] };
  m.flow.startFx();
  assert.deepEqual(m.s.combo.ids, ['prism_split']);
  assert.equal(m.s.combo.favourite, undefined);
  m.state.shown = null;
  m.state.favouritesOnly = false;
  m.flow.newFx();
  assert.ok(favourites.includes(m.s.combo.favourite), 'back to the pool');
});

test('pool in the tab: choosing Favorites shuffles whole saved sets and saves the choice', async () => {
  const favourites = [`bloom+hue_wave@${SEED}`, 'grain+prism_split@abc123', 'crt+oil_slick@xyz789'];
  const m = await makeFlow({ extras: { visualizerFxFavourites: favourites } });
  assert.deepEqual(m.panel.poolButtons.map((button) => button.textContent), ['All', 'Favorites (3)']);
  assert.deepEqual(m.panel.poolButtons.map((button) => button.getAttribute('aria-pressed')), ['true', 'false']);
  assert.equal(m.panel.poolNote.hidden, true);
  assert.equal(m.s.combo.favourite, undefined, 'All: not from the saved sets');
  click(m.panel.poolButtons[1]);
  assert.equal(m.s.pool, 'favourites');
  assert.deepEqual(m.saved.at(-1), { visualizerFxPool: 'favourites' });
  assert.deepEqual(m.panel.poolButtons.map((button) => button.getAttribute('aria-pressed')), ['false', 'true']);
  const seen = [];
  for (let at = 0; at < 24; at += 1) {
    assert.ok(favourites.includes(m.s.combo.favourite), 'a whole saved set');
    assert.equal(fxFavouriteBaseKey(m.s.combo.favourite), sortedKey(m.s.combo.ids));
    seen.push(fxFavouriteBaseKey(m.s.combo.favourite));
    m.flow.newFx();
  }
  seen.forEach((key, at) => {
    for (let back = 1; back <= 2 && at - back >= 0; back += 1) assert.notEqual(key, seen[at - back]);
  });
  click(m.panel.poolButtons[0]);
  assert.deepEqual(m.saved.at(-1), { visualizerFxPool: 'all' });
  assert.equal(m.s.pool, 'all');
  click(m.panel.poolButtons[0]); // already All: nothing more saved
  assert.equal(m.saved.filter((item) => 'visualizerFxPool' in item).length, 2);
});

test('pool in the tab: Favorites with none saved says so and uses All', async () => {
  const m = await makeFlow({ extras: { visualizerFxPool: 'favourites' } });
  assert.equal(m.panel.poolNote.hidden, false);
  assert.equal(m.panel.poolNote.textContent, FX_TEXT.poolEmpty);
  assert.match(m.panel.poolNote.textContent, /uses All/);
  assert.ok(m.s.combo.ids.length > 0, 'effects still come from all');
  assert.equal(m.s.combo.favourite, undefined);
  assert.equal(m.panel.favsEl.hidden, true);
  assert.equal(m.panel.poolButtons[1].textContent, 'Favorites (0)');
});

test('panel: the star saves the effect set shown with its seed, and takes it off again', async () => {
  const m = await makeFlow();
  assert.equal(m.panel.star.getAttribute('aria-pressed'), 'false');
  assert.equal(m.panel.star.textContent, STAR_EMPTY);
  assert.equal(m.panel.star.title, FX_TEXT.save);
  assert.equal(FX_TEXT.save, 'Save this effect set');
  assert.equal(m.panel.star.disabled, false);
  const shown = m.s.combo;
  assert.match(shown.seed, /^[a-z0-9]{6}$/);
  const entry = formatFxFavourite(shown.ids, shown.seed);
  click(m.panel.star);
  assert.deepEqual(m.s.favourites, [entry]);
  assert.deepEqual(m.saved.at(-1), { visualizerFxFavourites: [entry] });
  assert.equal(m.panel.star.getAttribute('aria-pressed'), 'true');
  assert.equal(m.panel.star.textContent, STAR_FULL);
  assert.equal(m.panel.star.title, FX_TEXT.saved);
  assert.equal(m.panel.star.classList.contains('viz-fx-starred'), true);
  assert.equal(chipsOf(m.panel).length, 1);
  assert.equal(m.panel.favsEl.hidden, false);
  assert.equal(m.panel.poolButtons[1].textContent, 'Favorites (1)');
  click(m.panel.star);
  assert.deepEqual(m.s.favourites, []);
  assert.deepEqual(m.saved.at(-1), { visualizerFxFavourites: [] });
  assert.equal(m.panel.star.getAttribute('aria-pressed'), 'false');
  assert.equal(m.panel.favsEl.hidden, true);
});

test('a queued shuffle leaves the star on the visible set and can be canceled', async () => {
  const pending = new Map();
  let delay = false;
  const m = await makeFlow({
    deps: {
      pendingChanges: () => pending,
      guardedChange: (fn, kind) => { if (delay) pending.set(kind, fn); else fn(); },
    },
  });
  const current = m.s.combo;
  click(m.panel.star);
  delay = true;
  m.flow.newFx(true);
  assert.ok(pending.has('fx'));
  assert.notDeepEqual(m.s.chosen, current.ids);
  assert.equal(m.panel.star.getAttribute('aria-pressed'), 'true');
  click(m.panel.star);
  assert.deepEqual(m.s.favourites, []);
  m.flow.handlers.shuffle(false);
  assert.equal(pending.has('fx'), false);
  assert.deepEqual(m.s.chosen, current.ids);
  assert.equal(m.s.combo, current);
});

test('hand-picked and mood-shuffled effect sets recall their saved base values', async () => {
  const m = await makeFlow({
    extras: { visualizerFxShuffle: false, visualizerFxSet: ['grain'] },
  });
  const grain = m.s.combo.fx[0].values;
  const wave = m.panel.boxes.get('wave');
  wave.checked = true;
  wave.dispatchEvent(new Event('change'));
  const before = m.s.combo;
  assert.deepEqual(before.fx.find((item) => item.id === 'grain').values, grain);
  assert.match(before.seed, /^[a-z0-9]{6}$/);
  click(m.panel.star);
  m.flow.rerollFxSettings();
  m.flow.handlers.applyFavourite(m.s.favourites[0]);
  assert.deepEqual(m.s.combo.fx.map((item) => item.values), before.fx.map((item) => item.values));

  for (const mood of ['calm', 'energetic']) {
    const shuffle = newShuffle(3, 4);
    const combo = shuffle.next({ intensity: 'normal', mood, density: 'wild' });
    const [saved] = toggleFxFavourite([], combo).list;
    const parsed = parseFxFavourite(saved);
    assert.equal(parsed.seed, combo.seed);
    const recalled = shuffle.buildSeeded(parsed.ids, parsed.seed, { intensity: 'normal', density: 'wild' });
    assert.deepEqual(recalled.fx, combo.fx);
  }
});

test('panel: the star waits for effects, and with effects off', async () => {
  const off = await makeFlow({ extras: { visualizerFx: false } });
  assert.equal(off.panel.star.disabled, true);
  assert.equal(off.panel.more.hidden, true);
  click(off.panel.star);
  assert.deepEqual(off.saved, []);
  const none = await makeFlow({ extras: { visualizerFxShuffle: false, visualizerFxSet: [] } });
  assert.equal(none.s.chosen.length, 0);
  assert.equal(none.panel.star.disabled, true);
  assert.equal(none.panel.star.title, FX_TEXT.saveNone);
  click(none.panel.star);
  assert.deepEqual(none.s.favourites, []);
  assert.deepEqual(none.saved, []);
});

test('panel: saved sets show as chips, a click applies one with its @seed, the cross removes it', async () => {
  const favourites = [`bloom+hue_wave@${SEED}`, 'grain@abc123', 'future_wow_fx+crt@xyz789'];
  const m = await makeFlow({ extras: { visualizerFxFavourites: favourites, visualizerFxShuffle: false, visualizerFxSet: ['grain'] } });
  const chips = chipsOf(m.panel);
  assert.equal(chips.length, 3);
  assert.equal(m.panel.favsEl.hidden, false);
  assert.equal(m.panel.favsEl.getAttribute('aria-label'), FX_TEXT.favourites);
  favourites.forEach((entry, at) => {
    const [apply, remove] = chips[at].children;
    assert.equal(apply.getAttribute('data-favourite'), entry);
    assert.equal(apply.textContent, fxFavouriteLabel(entry));
    assert.equal(apply.title, FX_TEXT.apply(fxFavouriteLabel(entry)));
    assert.equal(remove.getAttribute('data-action'), 'remove');
    assert.equal(remove.getAttribute('aria-label'), FX_TEXT.remove(fxFavouriteLabel(entry)));
  });
  assert.equal(chips[2].children[0].textContent.includes('future_wow_fx'), true, 'an unknown effect shows as its id');
  // Apply: this build's effects, drawn from the entry's seed; the hand set follows.
  clickWithin(m.panel.favsEl, chips[0].children[0]);
  const expected = newShuffle(1, 2).buildSeeded(['bloom', 'hue_wave'], SEED, { strength: m.s.intensity });
  assert.deepEqual(m.s.combo.ids, expected.ids);
  assert.equal(m.s.combo.seed, SEED);
  assert.deepEqual(m.s.combo.fx.map((item) => item.values), expected.fx.map((item) => item.values));
  assert.deepEqual(m.s.set, expected.ids);
  assert.deepEqual(m.saved.at(-1), { visualizerFxSet: expected.ids });
  assert.deepEqual(m.chain.passes.map((pass) => pass.id), expected.ids);
  assert.deepEqual(m.s.favourites, favourites, 'recalling changes nothing saved');
  // A set with an effect of a later build shows what is here.
  clickWithin(m.panel.favsEl, chips[2].children[0]);
  assert.deepEqual(m.s.combo.ids, ['crt']);
  assert.equal(m.s.combo.seed, 'xyz789');
  // Remove.
  clickWithin(m.panel.favsEl, chips[1].children[1]);
  assert.deepEqual(m.s.favourites, [favourites[0], favourites[2]]);
  assert.deepEqual(m.saved.at(-1), { visualizerFxFavourites: [favourites[0], favourites[2]] });
  assert.equal(chipsOf(m.panel).length, 2);
  clickWithin(m.panel.favsEl, chipsOf(m.panel)[0].children[1]);
  clickWithin(m.panel.favsEl, chipsOf(m.panel)[0].children[1]);
  assert.deepEqual(m.s.favourites, []);
  assert.equal(m.panel.favsEl.hidden, true);
});

test('recall in the tab: the same chip draws the values of the Strength set now', async () => {
  const entry = `bloom+hue_wave@${SEED}`;
  const m = await makeFlow({ extras: { visualizerFxFavourites: [entry], visualizerFxShuffle: false, visualizerFxSet: ['grain'] } });
  const combos = {};
  for (const strength of ['subtle', 'strong', 'normal', 'subtle']) {
    m.panel.intensityField.select.value = strength;
    m.panel.intensityField.select.dispatchEvent(new Event('change'));
    assert.equal(m.s.intensity, strength);
    clickWithin(m.panel.favsEl, chipsOf(m.panel)[0].children[0]);
    assert.equal(m.s.combo.intensity, strength);
    const values = Object.fromEntries(m.s.combo.fx.map((item) => [item.id, item.values]));
    if (combos[strength]) assert.deepEqual(values, combos[strength].values, 'the same Strength gives the same values');
    combos[strength] = { ...m.s.combo, values };
  }
  checkScaled(combos.subtle, combos.normal, combos.strong);
  assert.deepEqual(m.s.favourites, [entry], 'the saved entry never changes with the Strength');
});

test('panel: Shuffle from reads All / Favorites (n), greyed without the shuffle, in American spelling', async () => {
  const favourites = [`bloom+hue_wave@${SEED}`, 'grain@abc123'];
  const m = await makeFlow({ extras: { visualizerFxFavourites: favourites } });
  assert.equal(m.panel.poolField.getAttribute('aria-label'), 'Shuffle from');
  assert.deepEqual(m.panel.poolButtons.map((button) => button.textContent), ['All', 'Favorites (2)']);
  assert.deepEqual(m.panel.poolButtons.map((button) => button.getAttribute('data-pool')), ['all', 'favourites']);
  assert.deepEqual(m.panel.poolButtons.map((button) => button.disabled), [false, false]);
  m.panel.shuffleField.box.checked = false;
  m.panel.shuffleField.box.dispatchEvent(new Event('change'));
  assert.deepEqual(m.panel.poolButtons.map((button) => button.disabled), [true, true], 'the pool is the shuffle\'s');
  // American spelling in everything the section says.
  assert.equal(FX_TEXT.poolFavourites(3), 'Favorites (3)');
  for (const text of [...visibleTexts(m.panel), ...Object.values(FX_TEXT).filter((value) => typeof value === 'string'), FX_TEXT.poolFavourites(1)]) {
    assert.doesNotMatch(text, /favourite|colour|watercolour/i, text);
  }
  assert.match(visibleTexts(m.panel).join(' '), /Favorites/);
  assert.match(FX_TEXT.poolEmpty, /effect sets/);
});

test('files: ASCII only, Windows line endings', () => {
  for (const name of [
    'src/visualizer/fx-favourites.js', 'src/visualizer/fx-catalog.js', 'src/visualizer/fx-shuffle.js', 'src/visualizer/fx-panel.js',
    'src/visualizer/fx-controller.js', 'src/lib/visualizer-settings.js', 'tests/visualizer-fx-phase1.test.js',
  ]) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.equal(/[^\x00-\x7f]/.test(text), false, `${name} is ASCII`);
    assert.equal(/(^|[^\r])\n/.test(text), false, `${name} has Windows line endings only`);
  }
});
