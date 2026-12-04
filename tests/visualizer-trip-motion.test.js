import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRIP_FORBIDDEN, TRIP_KICK_OFF, TRIP_KICK_ON, TRIP_MAX_VELOCITY_FRAC, TRIP_PERIODS, TRIP_PHRASE_BARS, TRIP_ROTATION_LIMIT,
  TRIP_ORBIT_BARS, TRIP_SCENE_PROFILES, createTripLayer, createTripMotion, plateauOf, registerTripProfiles, tripProfileFor,
  tripVisitSeed,
} from '../src/visualizer/trip-motion.js';
import { CREEP_PROFILES } from '../src/visualizer/creep-profiles.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { diveTargetsFor } from '../src/visualizer/dive-targets.js';
import {
  VIEW_KICK_REARM, VIEW_KICK_THRESHOLD, VIEW_RATCHET_RATE, VIEW_ROTATION_MAX, createViewMotion,
} from '../src/visualizer/view-motion.js';
import { FLASH_LIMITS } from '../src/visualizer/flash-limiter.js';
import { applyDrift, sceneDriftPlan } from '../src/visualizer/drift.js';
import { sceneById, sceneCappedParams } from '../src/visualizer/scenes.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

const f = (name, min, max, def = min) => ({ name, min, max, default: def });
const sel = (name, def = 0) => ({ name, type: 'select', options: ['a', 'b', 'c', 'd'], default: def });
const DEFS = {
  mandelbulb_flight: { params: [f('motion_phase', 0, 1, 0), f('roll', -1.5, 1.5, 0.25), f('orbit_radius', 0.2, 5, 1.35),
    f('structure_pulse', 0, 1.5, 0.28), f('polar_anim', 0, 1.5, 0.35), sel('motion_mode'), sel('fold_target', 1), sel('shade_mode')] },
  mandelbulb_slice: { params: [f('slice_z', -1.5, 1.5, 0), f('zoom', 0.5, 5, 1.2), f('power', 2, 12, 8)] },
  kleinian: { params: [f('zoom', 0.3, 5, 1), f('param_a', 1.5, 2.5, 1.96), f('param_b', 0, 2, 0.5), f('color_speed', 0, 8, 0.3), f('animate', 0, 1, 0.1)] },
  tricorn: { params: [f('color_speed', 0, 8, 0.4), f('power', 2, 8, 2)] },
  multibrot: { params: [f('power', 2, 12, 3), f('color_speed', 0, 8, 0.4), f('morph', 0, 1, 0)] },
  mandelbrot_deep: { params: [f('stripe_density', 1, 20, 5), f('color_speed', 0, 8, 0.3)] },
};
const LATTICE = ['menger_citadel', 'recursive_cathedral', 'crystal_geode', 'robot_foundry'];
for (const id of LATTICE) {
  DEFS[id] = { params: [f('spacing', 2, 12, 6), f('bay_length', 4, 14, 8), f('crowd_spacing', 4, 14, 8), f('sway', -1, 1, 0.1),
    f('bank', -0.5, 0.5, 0.05), f('hue_shift', 0, 1, 0), f('color_phase', 0, 1, 0), f('avenue', 1, 4, 2)] };
}

/** Drives a motion for `seconds`; calls `each(out, t)` after every step. */
function run(motion, seconds, {
  fps = 60, bpm = 150, scale = 1, kick = () => 0, phraseBars = 8, reducedMotion = false, each = () => {}, state = { bars: 0, t: 0 },
  audio = null,
} = {}) {
  const dt = 1 / fps;
  const frames = Math.round(seconds * fps);
  for (let index = 0; index < frames; index += 1) {
    const before = state.bars;
    state.bars += dt * bpm / 240;
    state.t += dt;
    const out = motion.step({
      bars: state.bars % 32, dt, driftScale: typeof scale === 'function' ? scale(state.t) : scale, reducedMotion,
      kick: kick(state.t), barCrossed: Math.floor(state.bars) > Math.floor(before),
      phraseCrossed: Math.floor(state.bars / phraseBars) > Math.floor(before / phraseBars),
      ...(audio ? audio(state.t) : {}),
    });
    each(out, state.t);
  }
  return state;
}
const spanOf = (id, name) => { const p = DEFS[id].params.find((x) => x.name === name); return p.max - p.min; };

test('periods are incommensurate: the creep does not repeat after 32 bars', () => {
  assert.deepEqual([...TRIP_PERIODS], [7, 11, 19]);
  for (const period of TRIP_PERIODS) assert.notEqual(32 % period, 0);
  const motion = createTripMotion();
  motion.setScene('kleinian', DEFS.kleinian, { seed: 5 });
  const state = { bars: 0, t: 0 };
  const probe = () => ({ ...motion.step({ bars: state.bars % 32, dt: 0, driftScale: 1 }).offsets });
  run(motion, 80, { state, phraseBars: 1e9 });
  const a = probe();
  run(motion, 32 * 240 / 150, { state, phraseBars: 1e9 });
  const b = probe();
  const gap = Math.max(...Object.keys(a).map((k) => Math.abs(a[k] - b[k]) / spanOf('kleinian', k)));
  assert.ok(gap > 1e-3, `offsets repeated after 32 bars (gap ${gap})`);
});

test('a seed gives a repeatable visit, other seeds other phases and phrase targets', () => {
  const trace = (seed) => {
    const motion = createTripMotion();
    motion.setScene('mandelbulb_flight', DEFS.mandelbulb_flight, { seed });
    const rows = [];
    run(motion, 40, { each: (out) => rows.push(out.offsets.roll) });
    return rows;
  };
  assert.deepEqual(trace(1), trace(1));
  const one = trace(1);
  const two = trace(2);
  const gap = Math.max(...one.map((x, i) => Math.abs(x - two[i])));
  assert.ok(gap > 0.01, `seeds 1 and 2 matched (gap ${gap})`);
  // Visits with no seed differ from each other.
  const motion = createTripMotion({ seed: 7 });
  const visit = () => { motion.setScene('kleinian', DEFS.kleinian); let last; run(motion, 20, { each: (out) => { last = out.offsets.param_a; } }); return last; };
  assert.notEqual(visit(), visit());
});

test('no param ever moves faster than the velocity budget, however hard it is pushed', () => {
  assert.ok(TRIP_MAX_VELOCITY_FRAC <= 0.045);
  for (const id of Object.keys(DEFS)) {
    const motion = createTripMotion();
    motion.setScene(id, DEFS[id], { seed: 3 });
    const dt = 1 / 60;
    let previous = null;
    let worst = 0;
    run(motion, 120, {
      bpm: 150,
      scale: (t) => (Math.floor(t / 7) % 2 ? 1.4 : 0.2),
      kick: (t) => (Math.floor(t * 4) % 2 ? 1 : 0),
      phraseBars: 2,
      each: (out) => {
        if (previous) {
          for (const key of Object.keys(out.offsets)) {
            const span = DEFS[id].params.find((p) => p.name === key).max - DEFS[id].params.find((p) => p.name === key).min;
            const step = Math.abs(out.offsets[key] - previous[key]);
            worst = Math.max(worst, step / (span * dt));
            assert.ok(step <= TRIP_MAX_VELOCITY_FRAC * span * dt + 1e-9, `${id}.${key} moved ${step}`);
          }
        }
        previous = { ...out.offsets };
      },
    });
    assert.ok(worst <= TRIP_MAX_VELOCITY_FRAC + 1e-9);
  }
});

test('a beat ratchet stays advanced after the kick is gone', () => {
  const make = () => { const m = createTripMotion(); m.setScene('mandelbulb_slice', DEFS.mandelbulb_slice, { seed: 9 }); return m; };
  const hit = make();
  const still = make();
  let hitOut;
  let stillOut;
  const state = { bars: 0, t: 0 };
  const state2 = { bars: 0, t: 0 };
  const phrase = 1e9;
  run(hit, 1, { state, phraseBars: phrase, each: (o) => { hitOut = o; } });
  run(still, 1, { state: state2, phraseBars: phrase, each: (o) => { stillOut = o; } });
  // One frame of a hard kick, then silence.
  hitOut = hit.step({ bars: state.bars % 32, dt: 1 / 60, driftScale: 1, kick: 1 });
  stillOut = still.step({ bars: state2.bars % 32, dt: 1 / 60, driftScale: 1, kick: 0 });
  state.bars += 1 / 60 * 150 / 240; state2.bars += 1 / 60 * 150 / 240;
  const after = (seconds) => {
    run(hit, seconds, { state, phraseBars: phrase, each: (o) => { hitOut = o; } });
    run(still, seconds, { state: state2, phraseBars: phrase, each: (o) => { stillOut = o; } });
    return { slice: hitOut.offsets.slice_z - stillOut.offsets.slice_z, rot: hitOut.rotationNudge - stillOut.rotationNudge };
  };
  const early = after(2);
  const late = after(3);
  assert.ok(Math.abs(early.slice) > 0.005, `ratchet did not move slice_z (${early.slice})`);
  assert.ok(Math.abs(early.rot) > 0.02 && Math.abs(early.rot) <= TRIP_ROTATION_LIMIT, `rotation nudge ${early.rot}`);
  assert.ok(Math.abs(late.slice - early.slice) < 1e-9 && Math.abs(late.rot - early.rot) < 1e-9, 'ratchet drifted back');
});

/* Kicks as the flash limiter hands them on: never above maxPulseDepth (0.6). */
const LIMITED_KICK = 0.45;
/** 150 bpm: a limited kick for 80 ms on every beat, a low floor between. */
const beatKick = (t) => ((t * 2.5) % 1 < 0.2 ? LIMITED_KICK : 0.05);
/** Dense double-bass thrash: the kick envelope sits at the limiter's cap and
 *  never falls far enough to re-arm; loud, bright, bass-heavy levels. */
const THRASH = () => ({ level: 0.85, highs: 0.7, bass: 0.8 });
const QUIET = () => ({ level: 0, highs: 0, bass: 0 });

test('the ratchet trigger sits under the flash limiter\'s cap, with hysteresis', () => {
  assert.ok(TRIP_KICK_ON < FLASH_LIMITS.maxPulseDepth / 2, `${TRIP_KICK_ON} must fire on limited kicks`);
  assert.ok(TRIP_KICK_OFF < TRIP_KICK_ON);
  assert.ok(VIEW_KICK_THRESHOLD < FLASH_LIMITS.maxPulseDepth / 2 && VIEW_KICK_REARM < VIEW_KICK_THRESHOLD);
  assert.ok(VIEW_RATCHET_RATE >= 0.1 && VIEW_RATCHET_RATE <= 0.11);
});

test('limiter-realistic kicks (0.45, never above 0.6) step the ratchet and the rotation nudge', () => {
  const make = () => { const m = createTripMotion(); m.setScene('mandelbulb_slice', DEFS.mandelbulb_slice, { seed: 9 }); return m; };
  const hit = make();
  const still = make();
  const a = { bars: 0, t: 0 };
  const b = { bars: 0, t: 0 };
  const hits = [];
  const stills = [];
  run(hit, 8, { state: a, phraseBars: 1e9, kick: beatKick, each: (o) => hits.push({ slice: o.offsets.slice_z, rot: o.rotationNudge }) });
  run(still, 8, { state: b, phraseBars: 1e9, each: (o) => stills.push({ slice: o.offsets.slice_z, rot: o.rotationNudge }) });
  const slice = Math.max(...hits.map((h, i) => Math.abs(h.slice - stills[i].slice)));
  const rot = Math.max(...hits.map((h, i) => Math.abs(h.rot - stills[i].rot)));
  assert.ok(slice > 0.03, `the ratchet moved slice_z by ${slice}`);
  assert.ok(rot > 0.05 && Math.max(...hits.map((h) => Math.abs(h.rot))) <= TRIP_ROTATION_LIMIT + 1e-12, `rotation nudge ${rot}`);
});

test('a kick held at the limiter\'s cap fires once and not again until it falls below the re-arm level', () => {
  const motion = createTripMotion();
  motion.setScene('mandelbulb_slice', DEFS.mandelbulb_slice, { seed: 9 });
  let last;
  run(motion, 5, { phraseBars: 1e9, kick: () => FLASH_LIMITS.maxPulseDepth, audio: QUIET, each: (o) => { last = o.rotationNudge; } });
  assert.ok(Math.abs(Math.abs(last) - 0.06) < 1e-9, `one step only: ${last}`);
});

test('a dense thrash plateau (kick never re-arms) still drives smooth forward creep, inside the budget', () => {
  assert.equal(plateauOf(0, 0, 0), 0);
  assert.equal(plateauOf(0.2, 0.1, 0.1), 0, 'soft music: beats only');
  assert.equal(plateauOf(THRASH().level, THRASH().highs, THRASH().bass), 1);
  const span = spanOf('mandelbulb_slice', 'slice_z');
  const measure = (audio) => {
    const motion = createTripMotion();
    motion.setScene('mandelbulb_slice', DEFS.mandelbulb_slice, { seed: 12 });
    let previous = null;
    let path = 0;
    let turn = 0;
    run(motion, 20, {
      phraseBars: 1e9, kick: () => FLASH_LIMITS.maxPulseDepth, audio,
      each: (out) => {
        if (previous) {
          const step = Math.abs(out.offsets.slice_z - previous.slice);
          assert.ok(step <= TRIP_MAX_VELOCITY_FRAC * span / 60 + 1e-9, `slice_z moved ${step}`);
          path += step;
          turn += Math.abs(out.rotationNudge - previous.rot);
        }
        assert.ok(Math.abs(out.rotationNudge) <= TRIP_ROTATION_LIMIT + 1e-12);
        previous = { slice: out.offsets.slice_z, rot: out.rotationNudge };
      },
    });
    return { path, turn };
  };
  const thrash = measure(THRASH);
  const quiet = measure(QUIET);
  assert.ok(thrash.path > 1.3 * quiet.path, `slice_z path ${thrash.path} vs ${quiet.path}`);
  assert.ok(thrash.turn > 0.5 && quiet.turn < 0.1, `rotation path ${thrash.turn} vs ${quiet.turn}`);
});

test('closed orbits circle a param pair round an ellipse, one way only, inside the budget', () => {
  const id = 'test_orbit_scene';
  const orbits = [
    ['orbit_a', 'orbit_b', 0.1, 0.08, 0.05],
    ['orbit_a', 'nope', 0.1, 0.1, 0.05],
    ['orbit_b', 'orbit_c', 0.07, 0.06, 0.13],
  ];
  assert.deepEqual(registerTripProfiles({ [id]: { orbits } }), [id]);
  assert.ok(tripProfileFor(id) && tripProfileFor('mandelbulb_slice') === TRIP_SCENE_PROFILES.mandelbulb_slice);
  const def = { params: [f('orbit_a', 0, 1, 0.5), f('orbit_b', 0, 2, 1), f('orbit_c', 0, 1, 0.5), f('spacing', 1, 9, 4)] };
  for (const audio of [QUIET, THRASH]) {
    const motion = createTripMotion();
    motion.setScene(id, def, { seed: 3 });
    let angle = null;
    let unwrapped = 0;
    let previous = null;
    run(motion, 60, {
      phraseBars: 1e9, audio, kick: beatKick,
      each: (out, t) => {
        assert.deepEqual(Object.keys(out.offsets).sort(), ['orbit_a', 'orbit_b'], 'the pair only (no half pair, no lattice)');
        if (previous) {
          assert.ok(Math.abs(out.offsets.orbit_a - previous.a) <= TRIP_MAX_VELOCITY_FRAC * 1 / 60 + 1e-9);
          assert.ok(Math.abs(out.offsets.orbit_b - previous.b) <= TRIP_MAX_VELOCITY_FRAC * 2 / 60 + 1e-9);
        }
        previous = { a: out.offsets.orbit_a, b: out.offsets.orbit_b };
        if (t < 10) return; // settled onto the ellipse
        const x = out.offsets.orbit_a / (0.1 * 1);
        const y = out.offsets.orbit_b / (0.08 * 2);
        assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-6, `on the ellipse (${Math.hypot(x, y)})`);
        const now = Math.atan2(y, x);
        if (angle !== null) {
          let move = now - angle;
          if (move > Math.PI) move -= 2 * Math.PI;
          if (move < -Math.PI) move += 2 * Math.PI;
          assert.ok(move > 0, `one way only (${move})`);
          unwrapped += move;
        }
        angle = now;
      },
    });
    assert.ok(unwrapped > 2 * Math.PI * 0.9, `it goes round (${unwrapped / (2 * Math.PI)} turns)`);
  }
});

test('the view ratchet winds on limiter-realistic kicks, slewed and inside +-0.22 rad', () => {
  const kicked = createViewMotion({ seed: 5 });
  const calm = createViewMotion({ seed: 5 });
  let most = 0;
  let previous = null;
  let bars = 0;
  for (let frame = 0; frame < 60 * 6; frame += 1) {
    const dt = 1 / 60;
    bars = (bars + dt * 150 / 240) % 32;
    const t = frame * dt;
    const a = kicked.step({ bars, dt, driftScale: 1, kick: beatKick(t), sceneId: 'x' }).rotation;
    const b = calm.step({ bars, dt, driftScale: 1, kick: 0.05, sceneId: 'x' }).rotation;
    assert.ok(Math.abs(a) <= VIEW_ROTATION_MAX + 1e-12);
    if (previous !== null) assert.ok(Math.abs(a - previous) < 0.01, `frame ${frame}`);
    previous = a;
    most = Math.max(most, Math.abs(a - b));
  }
  assert.ok(most > 0.05, `the kicks wound the view on by ${most} rad`);
});

test('tricorn and multibrot step an integer power through a dissolve on phrases', () => {
  for (const [id, expected] of [['tricorn', [3, 4, 5, 2, 3]], ['multibrot', [4, 5, 2, 3, 4]]]) {
    const motion = createTripMotion();
    motion.setScene(id, DEFS[id], { seed: 4, baseValues: { power: DEFS[id].params.find((p) => p.name === 'power').default } });
    const powers = [];
    let phrases = 0;
    let flips = 0;
    const base = { power: expected[0] === 3 ? 2 : 3, color_speed: 0.4, morph: 0 };
    let applied;
    run(motion, 90, {
      phraseBars: 8,
      each: (out) => {
        if (out.flipViewSway) { phrases += 1; flips += 1; }
        if (out.powerChanged !== null) {
          assert.equal(out.dissolve, true);
          assert.ok(Number.isInteger(out.powerChanged));
          assert.deepEqual(out.discrete, { power: out.powerChanged });
          powers.push(out.powerChanged);
          applied = motion.apply(base, {}).power;
          assert.equal(applied, out.powerChanged);
        } else assert.equal(out.dissolve, false);
      },
    });
    assert.ok(phrases >= 4 && flips === phrases);
    assert.deepEqual(powers.slice(0, expected.length), expected.slice(0, powers.length));
    assert.ok(powers.length >= 3, `${id}: ${powers.length} power steps`);
  }
});

test('the flight steps one of motion_mode, fold_target, shade_mode per phrase, never all at once', () => {
  const motion = createTripMotion();
  motion.setScene('mandelbulb_flight', DEFS.mandelbulb_flight, { seed: 11 });
  const gestures = [];
  const base = { motion_mode: 0, fold_target: 1, shade_mode: 0, roll: 0.25 };
  const frozen = JSON.stringify(base);
  run(motion, 120, {
    phraseBars: 8,
    each: (out) => {
      if (!out.dissolve) return;
      assert.equal(out.powerChanged, null);
      assert.equal(Object.keys(out.discrete).length, 1);
      const [key, value] = Object.entries(out.discrete)[0];
      assert.ok(['motion_mode', 'fold_target', 'shade_mode'].includes(key));
      assert.ok(Number.isInteger(value) && value >= 0 && value <= 3);
      gestures.push(key);
      assert.equal(motion.apply(base, {})[key], value);
    },
  });
  assert.equal(JSON.stringify(base), frozen, 'apply mutated its input');
  assert.ok(gestures.length >= 6);
  assert.equal(new Set(gestures.slice(0, 3)).size, 3);
});

test('lattice scenes never touch spacing, bay_length or crowd_spacing', () => {
  assert.ok(TRIP_FORBIDDEN.test('spacing') && TRIP_FORBIDDEN.test('bay_length'));
  const cases = [...LATTICE, 'unknown_vendor_scene'];
  DEFS.unknown_vendor_scene = { params: [f('spacing', 2, 12), f('crowd_spacing', 4, 14), f('color_phase', 0, 1), f('hue_shift', 0, 1), f('sway', -1, 1), f('bank', -1, 1)] };
  for (const id of cases) {
    const motion = createTripMotion();
    motion.setScene(id, DEFS[id], { seed: 2 });
    const base = Object.fromEntries(DEFS[id].params.map((p) => [p.name, p.default]));
    const keys = new Set();
    run(motion, 60, {
      phraseBars: 4, kick: (t) => (Math.floor(t * 3) % 2),
      each: (out) => {
        for (const key of Object.keys(out.offsets)) keys.add(key);
        assert.equal(out.discrete, null);
        const applied = motion.apply(base, {});
        for (const name of ['spacing', 'bay_length', 'crowd_spacing']) if (name in base) assert.equal(applied[name], base[name]);
      },
    });
    for (const key of keys) assert.ok(!TRIP_FORBIDDEN.test(key) && key !== 'crowd_spacing', `${id} creeps ${key}`);
    if (!TRIP_SCENE_PROFILES[id]) assert.ok(keys.size >= 1 && keys.size <= 2);
    else assert.ok(keys.size >= 1);
  }
  for (const profile of Object.values(TRIP_SCENE_PROFILES)) {
    for (const name of Object.keys(profile.creep)) assert.ok(!TRIP_FORBIDDEN.test(name) && name !== 'crowd_spacing');
  }
});

test('driftScale 0 and reducedMotion give neutral and frozen behaviour', () => {
  const motion = createTripMotion();
  motion.setScene('mandelbulb_slice', DEFS.mandelbulb_slice, { seed: 6 });
  const state = { bars: 0, t: 0 };
  run(motion, 20, { state, kick: (t) => (Math.floor(t * 4) % 2) });
  let last = motion.step({ bars: state.bars % 32, dt: 1 / 60, driftScale: 1 });
  assert.ok(Object.values(last.offsets).some((x) => Math.abs(x) > 1e-4));
  // Reduced: held offsets, no nudge, no gesture even on a phrase and a kick.
  const held = { ...last.offsets };
  for (let index = 0; index < 120; index += 1) {
    last = motion.step({ bars: state.bars % 32, dt: 1 / 60, driftScale: 1, reducedMotion: true, kick: 1, phraseCrossed: true });
    assert.deepEqual(last.offsets, held);
    assert.equal(last.rotationNudge, 0);
    assert.equal(last.dissolve, false);
    assert.equal(last.flipViewSway, false);
    assert.equal(last.discrete, null);
    assert.equal(last.powerChanged, null);
  }
  // Scale 0: no gestures, everything eases back to zero inside the budget.
  run(motion, 60, {
    state, scale: 0, phraseBars: 1, kick: () => 1,
    each: (out) => { assert.equal(out.dissolve, false); assert.equal(out.flipViewSway, false); },
  });
  last = motion.step({ bars: state.bars % 32, dt: 1 / 60, driftScale: 0 });
  for (const value of Object.values(last.offsets)) assert.equal(value, 0);
  assert.equal(last.rotationNudge, 0);
  const base = { slice_z: 0.2, zoom: 1.2, power: 8 };
  assert.deepEqual(motion.apply(base, {}), base);
});

/* ---------------- On the renderer (createTripLayer) ---------------- */

const SALT = 77;

/** A real scene on a renderer with the trip layer on it. Dissolves wait:
 *  each one's commit is kept, so a test can check nothing shows before it. */
async function tripScene(id, { driftFor = () => [] } = {}) {
  const entry = sceneById(id);
  const gl = new FakeGL();
  const renderer = createSceneRenderer({
    canvas: { width: 64, height: 36 }, gl, mode: 'webgl2', random: () => 0.25, driftFor,
  });
  const def = renderer.register(await entry.load(), entry.id);
  const waiting = [];
  createTripLayer({ renderer, salt: SALT, onDissolve: (commit) => waiting.push(commit) });
  renderer.useSceneNow(def, [], entry.defaults);
  const uploads = [];
  const send = gl.uniform2fv.bind(gl);
  gl.uniform2fv = (at, value) => { if (at.name === 'u_dive_targets') uploads.push([...value]); send(at, value); };
  const clock = { time: 0, bars: 0 };
  const read = (name) => gl.uniforms.get(`u_${name}`)?.[0];
  /** `seconds` of frames at 150 bpm with a kick on every beat; after each,
   *  each(frame), then any dissolve's commit is made and the frame redrawn. */
  function play(seconds, each = () => {}) {
    const dt = 1 / 60;
    for (let index = 0; index < Math.round(seconds * 60); index += 1) {
      clock.time += dt;
      clock.bars += dt * 150 / 240;
      const kick = (clock.time * 2.5) % 1 < 0.2 ? 0.95 : 0.05;
      const state = {
        time: clock.time, dt, audio: {}, beat: { kick }, sources: {}, zoom: 1, drift: { bars: clock.bars % 32, scale: 1 },
      };
      renderer.draw(state);
      const fading = waiting.length > 0;
      each({ state, fading });
      if (fading) {
        while (waiting.length) waiting.shift()();
        renderer.draw(state); // the same frame: drawn again, not stepped
        each({ state, fading: false, committed: true });
      }
    }
  }
  return { gl, renderer, def, entry, uploads, read, play, clock, waiting };
}

test('Trip ignores redraws and bad clock samples even when they carry a kick and phrase', () => {
  const motion = createTripMotion();
  motion.setScene('multibrot', DEFS.multibrot);
  motion.step({ bars: 31.99, dt: 0.02 });
  const before = motion.step({ bars: 0.01, dt: 0.02 }).rotationNudge;
  for (const [bars, dt] of [[10, 0], [11, -1], [20, 2], [Number.NaN, 0.02]]) {
    const frame = motion.step({ bars, dt, kick: 1, phraseCrossed: true });
    assert.equal(frame.rotationNudge, before);
    assert.equal(frame.flipViewSway, false);
    assert.equal(frame.dissolve, false);
  }
});

test('an in-place look overrides committed power and invalidates an older gesture', async () => {
  const s = await tripScene('multibrot');
  let stale;
  s.play(54, ({ fading }) => {
    if (fading && s.read('power') !== 3 && !stale) stale = s.waiting.shift();
  });
  assert.ok(stale);
  const time = s.clock.time;
  assert.ok(s.renderer.setValues({ power: 5, color_speed: 0.17 }));
  const look = s.renderer.values;
  assert.equal(stale(), false);
  s.renderer.draw({ time, dt: 0, audio: {}, beat: {}, drift: { bars: s.clock.bars % 32, scale: 1 } });
  assert.equal(s.read('power'), 5);
  assert.equal(s.read('color_speed'), 0.17);
  assert.equal(s.renderer.values, look);
  assert.equal(look.power, 5);
  assert.equal(stale(), false);
  const powers = [];
  s.play(50, ({ committed }) => { if (committed) powers.push(s.read('power')); });
  assert.equal(powers[0], 2, 'the cycle continues from the look power');
  assert.equal(look.power, 5);
  s.renderer.destroy();
});

test('on the renderer: Multibrot steps a whole power on phrases under a dissolve, and its dive table follows', async () => {
  const s = await tripScene('multibrot');
  const seed = tripVisitSeed(1, 'multibrot', SALT);
  s.play(1 / 60);
  assert.equal(s.read('power'), 3);
  assert.deepEqual(s.uploads.at(-1), [...diveTargetsFor('multibrot', { seed, power: 3 }).flat], 'the visit\'s own dive order');
  let power = 3;
  const steps = [];
  s.play(110, ({ state, fading, committed }) => {
    const now = s.read('power');
    if (fading) assert.equal(now, power, 'nothing changes before the dissolve commits');
    if (committed) {
      assert.ok(Number.isInteger(now) && now !== power, `a whole power: ${power} -> ${now}`);
      assert.equal((Math.floor(state.drift.bars) % TRIP_PHRASE_BARS), 0, 'on a phrase');
      power = now;
      steps.push(now);
      assert.deepEqual(s.uploads.at(-1), [...diveTargetsFor('multibrot', { seed, power: now }).flat], `table for power ${now}`);
    } else assert.equal(now, power);
    assert.ok(Math.abs(s.renderer.view.rotation) <= VIEW_ROTATION_MAX + 1e-12);
  });
  assert.ok(steps.length >= 3, `power steps: ${steps}`);
  assert.deepEqual(steps.slice(0, 4), [4, 5, 2, 3].slice(0, Math.min(4, steps.length)));
  assert.equal(s.uploads.length, steps.length + 1, 'sent again only when the power changed');
});

test('on the renderer: the Mandelbulb flight creeps motion_phase inside the budget and steps one mode at a time on phrases', async () => {
  const s = await tripScene('mandelbulb_flight');
  assert.ok(s.def.specialize.includes('fold_target'), 'its flight target is compiled in');
  s.play(1 / 60);
  const modes = () => ({ motion_mode: s.read('motion_mode'), fold_target: s.read('fold_target'), shade_mode: s.read('shade_mode') });
  let last = modes();
  let phase = s.read('motion_phase');
  const phases = [phase];
  const stepped = [];
  s.play(160, ({ state, fading, committed }) => {
    const now = modes();
    if (!committed) {
      assert.deepEqual(now, last, fading ? 'nothing changes before the dissolve commits' : 'modes hold between phrases');
      const next = s.read('motion_phase');
      assert.ok(Math.abs(next - phase) <= TRIP_MAX_VELOCITY_FRAC * 1 * state.dt + 1e-6, `motion_phase moved ${next - phase}`);
      phase = next;
      phases.push(next);
      return;
    }
    const changed = Object.keys(now).filter((key) => now[key] !== last[key]);
    assert.equal(changed.length, 1, `one mode at a time: ${changed}`);
    assert.notEqual(changed[0], 'fold_target', 'a compiled-in mode is never stepped');
    assert.equal(now[changed[0]], (last[changed[0]] + 1) % 4);
    stepped.push(changed[0]);
    last = now;
  });
  assert.ok(stepped.length >= 4, `mode steps: ${stepped}`);
  assert.deepEqual(new Set(stepped), new Set(['motion_mode', 'shade_mode']));
  assert.ok(Math.max(...phases) - Math.min(...phases) > 0.02, 'motion_phase creeps');
});

test('on the renderer: Menger Citadel never touches u_spacing, and its drifted params are left to slow drift alone', async () => {
  const s = await tripScene('menger_citadel', { driftFor: (def) => sceneDriftPlan(def, { capped: sceneCappedParams(def.name) }) });
  const plan = s.renderer.drift;
  const base = s.renderer.values;
  const spacing = base.spacing;
  assert.ok(Number.isFinite(spacing));
  const creeping = Object.keys(TRIP_SCENE_PROFILES.menger_citadel.creep).filter((name) => !plan.some((item) => item.name === name));
  const seen = new Map(creeping.map((name) => [name, new Set()]));
  s.play(90, ({ state }) => {
    assert.equal(s.read('spacing'), spacing, 'spacing as it is');
    const drifted = applyDrift(base, plan, state.drift.bars, state.drift.scale, {});
    for (const item of plan) assert.ok(Math.abs(s.read(item.name) - drifted[item.name]) < 1e-5, `${item.name}: slow drift's own value`);
    for (const name of creeping) seen.get(name).add(s.read(name));
  });
  assert.ok(creeping.length >= 1 && creeping.some((name) => seen.get(name).size > 10), `trip motion creeps ${creeping}`);
});

/* ---------------- The curated profiles (creep-profiles.js) ---------------- */

/** Runs `motion` on the scene's real def and checks every frame: each
 *  offset inside the velocity budget and inside its curated depth (creep and
 *  orbit together). Returns { ranges, discretes }. */
function runCurated(id, def, motion, seconds, base) {
  const curated = CREEP_PROFILES[id];
  const params = new Map(def.params.map((p) => [p.name, p]));
  const ranges = new Map();
  const discretes = [];
  let previous = null;
  run(motion, seconds, {
    phraseBars: 8, kick: beatKick, audio: QUIET,
    each: (out) => {
      for (const [key, value] of Object.entries(out.offsets)) {
        assert.ok(Object.hasOwn(curated.creep, key), `${id}: ${key} is a curated creep`);
        const span = params.get(key).max - params.get(key).min;
        assert.ok(Math.abs(value) <= curated.creep[key].depth * span + 1e-9, `${id}.${key} offset ${value} past its curated depth`);
        if (previous) assert.ok(Math.abs(value - previous[key]) <= TRIP_MAX_VELOCITY_FRAC * span / 60 + 1e-9, `${id}.${key} too fast`);
        const range = ranges.get(key) || [Infinity, -Infinity];
        ranges.set(key, [Math.min(range[0], value / span), Math.max(range[1], value / span)]);
      }
      previous = { ...out.offsets };
      if (out.dissolve) {
        discretes.push(out.discrete);
        assert.equal(motion.pending, out.discrete, 'deferred: waits for the dissolve');
        const [key] = Object.keys(out.discrete);
        assert.notEqual(motion.apply(base, {})[key], out.discrete[key], 'nothing shows before the commit');
        assert.ok(motion.commit(out.discrete));
        assert.equal(motion.apply(base, {})[key], out.discrete[key], 'shown once committed');
      }
    },
  });
  return { ranges, discretes };
}

test('curated: the built-in profiles are creep-profiles.js, each orbit and creep inside its curated depth', () => {
  assert.deepEqual(Object.keys(TRIP_SCENE_PROFILES).sort(), Object.keys(CREEP_PROFILES).sort());
  for (const [id, curated] of Object.entries(CREEP_PROFILES)) {
    const profile = tripProfileFor(id);
    assert.equal(profile, TRIP_SCENE_PROFILES[id], id);
    assert.deepEqual(profile.gestures, curated.gestures, id);
    assert.deepEqual(profile.gestureEvery, curated.gestureEvery, id);
    for (const [index, [a, b, depthA, depthB, rate]] of curated.orbits.entries()) {
      assert.deepEqual(profile.orbits[index], [a, b, depthA, depthB, rate / TRIP_ORBIT_BARS], id);
      assert.ok(profile.creep[a].depth + depthA <= curated.creep[a].depth + 1e-12, `${id}.${a}`);
      assert.ok(profile.creep[b].depth + depthB <= curated.creep[b].depth + 1e-12, `${id}.${b}`);
    }
    for (const [name, ratchet] of Object.entries(curated.ratchet)) assert.equal(profile.creep[name].ratchet, ratchet, `${id}.${name}`);
  }
  assert.equal(plateauOf(0.2, 0.1, 0.1), 0, 'the plateau floor is exactly zero');
});

test('curated: Flame Variation Field orbits blend and zoom inside the budget and steps its variation on phrases', async () => {
  const s = await tripScene('fractal_flame');
  const variation = s.def.params.find((p) => p.name === 'variation');
  assert.equal(variation.type, 'select');
  assert.ok(!(s.def.specialize || []).includes('variation'), 'variation is a uniform, so it can step');
  const base = Object.fromEntries(s.def.params.map((p) => [p.name, p.default]));
  const motion = createTripMotion({ deferDiscrete: true });
  motion.setScene('fractal_flame', s.def, { seed: 21, baseValues: base });
  const { ranges, discretes } = runCurated('fractal_flame', s.def, motion, 150, base);
  assert.deepEqual([...ranges.keys()].sort(), ['blend', 'zoom'], 'the orbit pair only');
  const [blendLo, blendHi] = ranges.get('blend');
  const [zoomLo, zoomHi] = ranges.get('zoom');
  assert.ok(blendHi - blendLo > 0.3, `blend swings round its orbit (${blendLo}..${blendHi})`);
  assert.ok(zoomHi - zoomLo > 0.03, `zoom swings round its orbit (${zoomLo}..${zoomHi})`);
  const cycle = CREEP_PROFILES.fractal_flame.gestures[0].cycle;
  assert.ok(discretes.length >= 4, `variation steps: ${discretes.length}`);
  let shown = base.variation;
  for (const discrete of discretes) {
    assert.deepEqual(Object.keys(discrete), ['variation']);
    assert.equal(discrete.variation, cycle[(cycle.indexOf(shown) + 1) % cycle.length], `the cycle after ${shown}`);
    shown = discrete.variation;
  }
  // On the renderer: the uniform changes only when the dissolve commits.
  s.play(1 / 60);
  let now = s.read('variation');
  assert.equal(now, base.variation);
  const steps = [];
  s.play(110, ({ fading, committed }) => {
    const read = s.read('variation');
    if (committed) {
      assert.equal(read, cycle[(cycle.indexOf(now) + 1) % cycle.length], `${now} -> ${read}`);
      now = read;
      steps.push(read);
    } else assert.equal(read, now, fading ? 'nothing changes before the dissolve commits' : 'holds between phrases');
  });
  assert.ok(steps.length >= 3, `renderer variation steps: ${steps}`);
  s.renderer.destroy();
});

test('Flame Variation Field discards a pending select on a look, still frame or new visit', async () => {
  for (const change of ['look', 'still', 'visit']) {
    const s = await tripScene('fractal_flame');
    let checked = false;
    s.play(28, ({ state, fading }) => {
      if (!fading || checked) return;
      const [commit] = s.waiting;
      const before = s.read('variation');
      if (change === 'look') s.renderer.setValues({ variation: 7 });
      if (change === 'still') s.renderer.draw({ ...state, still: true });
      if (change === 'visit') s.renderer.useSceneNow(s.def, [], s.entry.defaults);
      assert.equal(commit(), false, change);
      s.renderer.draw(state);
      assert.equal(s.read('variation'), change === 'look' ? 7 : before, change);
      checked = true;
    });
    assert.ok(checked, change);
    s.renderer.destroy();
  }
});

test('curated: Folded Box Variants and DIFS Tunnel load their flight profiles cleanly', async () => {
  for (const id of ['folded_box_variants_flight', 'difs_tunnel_flight']) {
    const s = await tripScene(id);
    const curated = CREEP_PROFILES[id];
    assert.deepEqual(tripProfileFor(id).gestures, [{ type: 'flight' }], id);
    const base = Object.fromEntries(s.def.params.map((p) => [p.name, p.default]));
    const motion = createTripMotion({ deferDiscrete: true });
    motion.setScene(id, s.def, { seed: 8, baseValues: base });
    const { ranges, discretes } = runCurated(id, s.def, motion, 90, base);
    assert.deepEqual([...ranges.keys()].sort(), Object.keys(curated.creep).sort(), `${id}: every curated creep is live`);
    for (const [name, [lo, hi]] of ranges) assert.ok(hi - lo > 0.005, `${id}.${name} moves (${lo}..${hi})`);
    const fixed = new Set(s.def.specialize || []);
    for (const discrete of discretes) {
      assert.equal(Object.keys(discrete).length, 1, `${id}: one mode at a time`);
      const [key] = Object.keys(discrete);
      assert.ok(['motion_mode', 'fold_target', 'shade_mode'].includes(key) && !fixed.has(key), `${id}: ${key}`);
    }
    // On the renderer, a minute of frames with the layer on draws cleanly.
    s.play(60, () => {
      for (const name of Object.keys(curated.creep)) assert.ok(Number.isFinite(s.read(name)), `${id}: u_${name}`);
    });
    s.renderer.destroy();
  }
});
