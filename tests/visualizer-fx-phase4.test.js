import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import { FX_TABLE, fxCatalog } from '../src/visualizer/fx-catalog.js';
import { createFxShuffle, fxDriftFor } from '../src/visualizer/fx-shuffle.js';
import { createFxChain } from '../src/visualizer/fx-chain.js';
import { createFxMotion } from '../src/visualizer/fx-drive.js';
import {
  JUMP_PARAM, LIGHT_PARAM, RATE_PARAM, clockScaled,
} from '../src/visualizer/reactor.js';
import { CREEP_FORBIDDEN } from '../src/visualizer/creep-profiles.js';
import { TRIP_MAX_VELOCITY_FRAC } from '../src/visualizer/trip-motion.js';
import { FX_TRIP_FORBIDDEN_PARAMS, FX_TRIP_PROFILES } from '../src/visualizer/fx-trip-profiles.js';
import {
  createFxTrip, fxTripDef, fxTripParams, fxTripViolation,
} from '../src/visualizer/fx-trip.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

/* Effects Phase 4: the effects' trip (fx-trip.js, fx-trip-profiles.js):
   curated float params of each effect creep over the bars inside the
   velocity budget, never light, rates, choices or what links and slow drift
   already move. No GPU; fake clocks. */

const { PsyPalettes } = loadPalettes({});
const { PostFxLibrary } = loadPostFx({ PsyPalettes });
const CATALOG = fxCatalog(PostFxLibrary, PsyPalettes);
const byId = new Map(CATALOG.map((fx) => [fx.id, fx]));

const THRASH = Object.freeze({
  kick: 0.55, snare: 0.3, hat: 0.4, bass: 0.95, mid: 0.6, high: 0.75, level: 0.95,
});
const PROFILED = Object.keys(FX_TRIP_PROFILES);
const BARS_PER_S = 150 / 240; // the drift clock at its fastest tempo
const EPS = 1e-9;

/** The user's own names: never light, mixes or strengths; never rates;
 *  never choices or counts. */
const LIGHT_NAMES = /(brightness|bright|exposure|opacity|alpha|gain|intensity|glow|strength|mix|amount|contrast|gamma|threshold|decay)/;
const RATE_NAMES = /(speed|spin|cycle|rate|rotation)/;
const CHOICE_NAMES = /(mode|count|palette|segments|levels|sync|pick|blend|quality|fps)/;

const rangeOf = (id, name) => FX_TABLE[id].ranges[name];

/* ---------------- The audit ---------------- */

test('fx trip audit: every profiled param is a safe, free float of a real effect', () => {
  assert.ok(PROFILED.length >= 20, `${PROFILED.length} effects`);
  for (const id of PROFILED) {
    const names = Object.keys(FX_TRIP_PROFILES[id].params);
    assert.ok(names.length >= 1 && names.length <= 4, `${id}: 1 to 4 params`);
    assert.ok(Object.hasOwn(FX_TABLE, id), `${id} is in FX_TABLE`);
    const fx = byId.get(id);
    assert.ok(fx, `${id} is in the catalog`);
    const drifted = fxDriftFor(fx).map((item) => item.name);
    for (const name of names) {
      const where = `${id}.${name}`;
      const range = rangeOf(id, name);
      // A real float range, the shuffle's own (no int, signed, pick or Strength).
      assert.ok(Array.isArray(range) && range.length === 2, `${where}: a plain [lo, hi] range`);
      assert.ok(Number.isFinite(range[0]) && Number.isFinite(range[1]) && range[1] > range[0], `${where}: lo < hi`);
      const param = fx.def.params[name];
      assert.ok(param, `${where}: the shader's param`);
      assert.ok(!param.type || param.type === 'float', `${where}: a float (${param.type})`);
      assert.ok(!param.options, `${where}: not a choice`);
      assert.ok(new RegExp(`\\bu_${name}\\b`).test(fx.def.src), `${where}: the shader reads it`);
      // Not light.
      assert.ok(!LIGHT_PARAM.test(name) && !LIGHT_NAMES.test(name), `${where}: not light`);
      // Not a rate, and never multiplied by the clock.
      assert.ok(!RATE_PARAM.test(name) && !RATE_NAMES.test(name), `${where}: not a rate`);
      assert.ok(!clockScaled(fx.def.src, name), `${where}: not multiplied by u_time`);
      // Not a step, a choice or a count.
      assert.ok(!JUMP_PARAM.test(name) && !CHOICE_NAMES.test(name), `${where}: not a step or choice`);
      // Not driven twice: no link, no slow drift.
      assert.ok(!Object.hasOwn(fx.links || {}, name), `${where}: not linked`);
      assert.ok(!drifted.includes(name), `${where}: not in fxDriftPlan`);
      // The module's own rules agree, and trip-motion keeps it.
      assert.ok(!FX_TRIP_FORBIDDEN_PARAMS.test(name), `${where}: not forbidden`);
      assert.ok(!CREEP_FORBIDDEN.test(name), `${where}: not creep-forbidden`);
      assert.equal(fxTripViolation(id, name), null, where);
      const depth = FX_TRIP_PROFILES[id].params[name].depth;
      assert.ok(depth > 0 && depth <= 0.2, `${where}: a gentle depth`);
    }
    assert.deepEqual(fxTripParams(id), names, `${id}: none dropped`);
    assert.deepEqual(fxTripDef(id).names, names);
  }
});

test('fx trip audit: the forbidden rules catch what they must', () => {
  for (const name of ['brightness', 'gain', 'glow', 'intensity', 'mix', 'amount', 'strength', 'opacity', 'speed', 'spin',
    'cycle', 'rotation', 'mode', 'palette', 'segments', 'levels', 'threshold', 'decay', 'hue', 'offset', 'saturation']) {
    assert.ok(FX_TRIP_FORBIDDEN_PARAMS.test(name), name);
  }
  assert.notEqual(fxTripViolation('swirl', 'speed'), null);
  assert.notEqual(fxTripViolation('swirl', 'strength'), null, 'Strength range and link');
  assert.notEqual(fxTripViolation('kaleido_spin', 'segments'), null);
  assert.notEqual(fxTripViolation('hue_wave', 'shift'), null, 'linked and drifted');
  assert.notEqual(fxTripViolation('palette_map', 'offset'), null);
  assert.notEqual(fxTripViolation('nope', 'zoom'), null);
  assert.equal(fxTripDef('palette_map'), null, 'no profile: no trip');
  assert.deepEqual(fxTripParams('bloom'), []);
});

/* ---------------- The motion ---------------- */

/** Values of every profiled effect at `where` (0: lo, 0.5: middle, 1: hi). */
function givenAt(where) {
  return Object.fromEntries(PROFILED.map((id) => {
    const values = { untouched: 0.5 };
    for (const name of Object.keys(FX_TRIP_PROFILES[id].params)) {
      const [lo, hi] = rangeOf(id, name);
      values[name] = lo + where * (hi - lo);
    }
    return [id, Object.freeze(values)];
  }));
}

/** Runs `trip` for `seconds`, calling `check(id, out, previous, dt)`. */
function run(trip, given, seconds, { depth = 1.4, dts = [1 / 60, 1 / 30, 0.1], sources = THRASH, clock = { bars: 0 }, check = null } = {}) {
  const last = new Map();
  let t = 0;
  let index = 0;
  while (t < seconds) {
    const dt = dts[index % dts.length];
    index += 1;
    t += dt;
    clock.bars = (clock.bars + BARS_PER_S * dt) % 32;
    trip.step(clock.bars, dt, sources, depth);
    for (const id of PROFILED) {
      const out = trip.values(id, given[id]);
      if (check) check(id, out, last.get(id), dt);
      last.set(id, { ...out });
    }
  }
  return last;
}

test('fx trip: every param creeps inside its range, never faster than 0.045 of its span a second', () => {
  for (const where of [0, 0.5, 1]) {
    const trip = createFxTrip({ salt: 3 });
    const given = givenAt(where);
    const seen = new Map();
    run(trip, given, 90, {
      check(id, out, previous, dt) {
        assert.equal(out.untouched, 0.5);
        for (const name of Object.keys(FX_TRIP_PROFILES[id].params)) {
          const [lo, hi] = rangeOf(id, name);
          const span = hi - lo;
          assert.ok(out[name] >= lo - EPS && out[name] <= hi + EPS, `${id}.${name} ${out[name]} in [${lo}, ${hi}]`);
          if (previous) {
            const step = Math.abs(out[name] - previous[name]);
            assert.ok(step <= TRIP_MAX_VELOCITY_FRAC * span * dt + EPS, `${id}.${name} moved ${step} in ${dt} s`);
          }
          const key = `${id}.${name}`;
          const range = seen.get(key) || [Infinity, -Infinity];
          seen.set(key, [Math.min(range[0], out[name]), Math.max(range[1], out[name])]);
        }
      },
    });
    if (where === 0.5) {
      // From the middle, every param really moves (it is not frozen).
      for (const [key, [low, high]] of seen) {
        const [id, name] = key.split('.');
        const [lo, hi] = rangeOf(id, name);
        assert.ok(high - low > 0.02 * (hi - lo), `${key} moved ${high - low}`);
      }
    }
  }
});

test('fx trip: a long frame is still inside the budget', () => {
  const trip = createFxTrip();
  const given = givenAt(0.5);
  run(trip, given, 20);
  const before = Object.fromEntries(PROFILED.map((id) => [id, { ...trip.values(id, given[id]) }]));
  trip.step(5, 0.9, THRASH, 1.4); // a hitch: clamped
  for (const id of PROFILED) {
    const out = trip.values(id, given[id]);
    for (const name of Object.keys(FX_TRIP_PROFILES[id].params)) {
      const [lo, hi] = rangeOf(id, name);
      assert.ok(Math.abs(out[name] - before[id][name]) <= TRIP_MAX_VELOCITY_FRAC * (hi - lo) * 0.25 + EPS, `${id}.${name}`);
    }
  }
});

test('fx trip: silence (dt 0) freezes it exactly where it is', () => {
  const trip = createFxTrip();
  const given = givenAt(0.5);
  const clock = { bars: 0 };
  const held = run(trip, given, 30, { clock });
  for (let frame = 0; frame < 200; frame += 1) {
    clock.bars = (clock.bars + 0.01) % 32;
    trip.step(clock.bars, 0, THRASH, 1.4);
    for (const id of PROFILED) assert.deepEqual({ ...trip.values(id, given[id]) }, held.get(id), id);
  }
});

test('fx trip: with slow drift off from the start the values pass through untouched (the same object)', () => {
  const trip = createFxTrip();
  const given = givenAt(0.3);
  run(trip, given, 30, {
    depth: 0,
    check(id, out) { assert.equal(out, given[id], id); },
  });
});

test('fx trip: drift switched off eases the creep home inside the budget, then is the identity', () => {
  const trip = createFxTrip();
  const given = givenAt(0.5);
  const clock = { bars: 0 };
  const last = run(trip, given, 40, { clock });
  let previous = last;
  let t = 0;
  while (t < 12) {
    const dt = 1 / 30;
    t += dt;
    clock.bars = (clock.bars + BARS_PER_S * dt) % 32;
    trip.step(clock.bars, dt, THRASH, 0);
    const next = new Map();
    for (const id of PROFILED) {
      const out = trip.values(id, given[id]);
      for (const name of Object.keys(FX_TRIP_PROFILES[id].params)) {
        const [lo, hi] = rangeOf(id, name);
        assert.ok(Math.abs(out[name] - previous.get(id)[name]) <= TRIP_MAX_VELOCITY_FRAC * (hi - lo) * dt + EPS, `${id}.${name}`);
      }
      next.set(id, { ...out });
    }
    previous = next;
  }
  for (const id of PROFILED) assert.equal(trip.values(id, given[id]), given[id], `${id} home`);
});

test('fx trip: the values given are never touched, and the scratch is reused (no garbage per frame)', () => {
  const trip = createFxTrip();
  const given = givenAt(0.5);
  const copies = Object.fromEntries(PROFILED.map((id) => [id, JSON.stringify(given[id])]));
  run(trip, given, 20);
  const scratch = new Map(PROFILED.map((id) => [id, trip.values(id, given[id])]));
  for (const id of PROFILED) assert.notEqual(scratch.get(id), given[id], `${id} creeps`);
  run(trip, given, 5, { check(id, out) { assert.equal(out, scratch.get(id), id); } });
  for (const id of PROFILED) assert.equal(JSON.stringify(given[id]), copies[id], id);
  // An effect with no profile: its values as given.
  const plain = { intensity: 0.5 };
  assert.equal(trip.values('bloom', plain), plain);
  // An effect no longer drawn is let go; reset clears all.
  trip.step(1, 1 / 30, THRASH, 1);
  trip.step(1.1, 1 / 30, THRASH, 1);
  trip.values('swirl', given.swirl);
  trip.step(1.2, 1 / 30, THRASH, 1);
  assert.equal(trip.size, 1, 'only the effect still drawn');
  trip.reset();
  assert.equal(trip.size, 0);
});

/* ---------------- Through the chain ---------------- */

function swirlChain() {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const shuffle = createFxShuffle({ catalog: CATALOG, random: seededRandom(4) });
  chain.setPasses(shuffle.build(['swirl'], 'normal').fx.map((item) => ({ ...item, fx: byId.get(item.id) })));
  return { gl, chain };
}

test('fx trip in the chain: the uniforms creep, pass.values never changes', () => {
  const { gl, chain } = swirlChain();
  const pass = chain.passes[0];
  const frozen = JSON.stringify(pass.values);
  const motion = createFxMotion();
  const drift = { bars: 0, scale: 1.2 };
  const [lo, hi] = rangeOf('swirl', 'radius');
  let previous = null;
  let most = 0;
  let t = 0;
  for (let frame = 0; frame < 30 * 40; frame += 1) {
    const dt = 1 / 30;
    t += dt;
    drift.bars = (drift.bars + BARS_PER_S * dt) % 32;
    const state = {
      time: t, dt, live: true, still: false, sources: THRASH, beat: { clock: 0 }, drift,
    };
    const m = motion.step(state, true, null);
    chain.setDrive(m.time, m.sources, m.trip);
    chain.begin(64, 36);
    chain.finish(state);
    const radius = gl.uniforms.get('u_radius')[0];
    assert.ok(radius >= lo - EPS && radius <= hi + EPS);
    if (previous !== null) assert.ok(Math.abs(radius - previous) <= TRIP_MAX_VELOCITY_FRAC * (hi - lo) * dt + EPS);
    previous = radius;
    most = Math.max(most, Math.abs(radius - pass.values.radius));
  }
  assert.ok(most > 0.02 * (hi - lo), `the radius crept: ${most}`);
  assert.equal(JSON.stringify(pass.values), frozen, 'pass.values untouched');
});

test('fx trip in the chain: drift depth 0 is bit-identical to no trip at all', () => {
  const a = swirlChain();
  const b = swirlChain();
  const motion = createFxMotion();
  const drift = { bars: 0, scale: 0 };
  let t = 0;
  for (let frame = 0; frame < 300; frame += 1) {
    const dt = 1 / 30;
    t += dt;
    drift.bars = (drift.bars + BARS_PER_S * dt) % 32;
    const state = {
      time: t, dt, live: true, still: false, sources: THRASH, beat: { clock: 0 }, drift,
    };
    const m = motion.step(state, true, null);
    a.chain.setDrive(m.time, m.sources, m.trip);
    b.chain.setDrive(m.time, m.sources);
    for (const { chain } of [a, b]) {
      chain.begin(64, 36);
      chain.finish(state);
    }
    assert.deepEqual([...a.gl.uniforms.entries()], [...b.gl.uniforms.entries()], `frame ${frame}`);
  }
});

test('fx motion: the trip steps with the clock and the drive, frozen while silent', () => {
  const motion = createFxMotion();
  const drift = { bars: 0, scale: 1.2 };
  const given = givenAt(0.5).swirl;
  let t = 0;
  const state = () => ({
    time: t, dt: 1 / 30, live: true, still: false, sources: THRASH, drift,
  });
  for (let frame = 0; frame < 30 * 30; frame += 1) {
    t += 1 / 30;
    drift.bars = (drift.bars + BARS_PER_S / 30) % 32;
    motion.step(state(), true, null).trip.values('swirl', given);
  }
  const held = { ...motion.trip.values('swirl', given) };
  assert.notDeepEqual(held, given, 'it crept');
  for (let frame = 0; frame < 60; frame += 1) {
    t += 1 / 30;
    drift.bars = (drift.bars + BARS_PER_S / 30) % 32;
    const silent = { ...state(), live: false };
    assert.deepEqual({ ...motion.step(silent, true, null).trip.values('swirl', given) }, held, 'silent');
    assert.deepEqual({ ...motion.step(state(), false, null).trip.values('swirl', given) }, held, 'drawn again');
  }
  motion.reset();
  assert.equal(motion.trip.size, 0);
});

/* ---------------- Hygiene ---------------- */

test('fx trip: the new files are ASCII with CRLF line ends', () => {
  for (const name of ['src/visualizer/fx-trip.js', 'src/visualizer/fx-trip-profiles.js', 'tests/visualizer-fx-phase4.test.js']) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.ok(!/[^\x00-\x7f]/.test(text), `${name}: ASCII only`);
    assert.ok(!/[^\r]\n/.test(text), `${name}: CRLF`);
  }
});

test('fx trip: the big files stay under their ceilings', () => {
  const lines = (name) => (readFileSync(new URL(`../${name}`, import.meta.url), 'latin1').match(/\n/g) || []).length;
  assert.ok(lines('src/visualizer/index.js') <= 3270);
  assert.ok(lines('src/visualizer/fx-chain.js') <= 901);
  assert.ok(lines('src/visualizer/overlay-layer.js') <= 960);
});
