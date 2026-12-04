/**
 * Trip motion: organic, velocity-budgeted creep for a scene's curated params,
 * beat ratchets that stay put, and phrase gestures (a view-sway flip, a
 * dissolve into a new fractal power or flight mode). Pure maths: no timers,
 * no DOM, nothing drawn; the renderer feeds it a frame at a time and folds the
 * result into its uniforms. Nothing here moves unless step() is given a
 * driftScale above 0 and reducedMotion is off.
 *
 *   Creep      offset = depth x span x scale x (0.55 wave + 0.9 wander). The
 *              wave is two sines on bar periods TRIP_PERIODS (7, 11, 19: no
 *              common divisor with 32, so the sum does not repeat for 1463
 *              bars), with phases drawn from the visit's seed. The wander is a
 *              value that on each phrase picks a fresh bounded target and eases
 *              to it over 4 to 8 bars (cubic smoothstep), so a scene drifts
 *              off to new places and not round one fixed centre.
 *   Budget     every param's offset, creep and ratchet together, is slewed
 *              toward its desired value by at most TRIP_MAX_VELOCITY_FRAC x
 *              span a second (the flash-tested drift ceiling), whatever the
 *              seed, the phrase jump or the kick. The ratchet's own steps are
 *              small, so the slew takes them in about a quarter of a second.
 *   Ratchet    a kick rising to TRIP_KICK_ON (re-armed below TRIP_KICK_OFF,
 *              with a short refractory; the flash limiter caps kicks at 0.6)
 *              moves a persistent target one step on, folded back
 *              (reflected) at its limit; it stays when the kick is gone.
 *   Plateau    dense, loud music (level, highs, bass: plateauOf) runs the
 *              creep's clock faster and creeps the ratchets and the view's
 *              nudge on by themselves, so a kick held high (fast double bass,
 *              which never re-arms) still drives the picture forward.
 *   Profiles   the built-in ones are the curated profiles of
 *              creep-profiles.js (TRIP_SCENE_PROFILES, converted by
 *              fromCurated); registerTripProfiles lays others over them.
 *   Orbits     a profile's `orbits` circle a pair of params round a closed
 *              ellipse on one phase that only grows (registerTripProfiles).
 *              Params that carry a ratchet are in the profile; the view gets
 *              `rotationNudge` (radians, inside TRIP_ROTATION_LIMIT, slewed at
 *              TRIP_ROTATION_RATE) to add to its global rotation.
 *   Gestures   step() returns, on a phrase, { flipViewSway, dissolve,
 *              discrete, powerChanged }. Every phrase flips the sway; every 1
 *              or 2 phrases tricorn and multibrot step their integer power and
 *              the flight steps one of motion_mode, fold_target, shade_mode
 *              (one at a time), and a 'select' gesture steps its select
 *              param through its cycle (the flame's variation), all with
 *              dissolve true so the renderer
 *              dissolves across the change (with deferDiscrete the change
 *              shows only once commit() is called, under that dissolve).
 *   Layer      createTripLayer puts all this on a scene renderer through its
 *              motion hook (below); params in the scene's slow drift plan
 *              are left to drift, so nothing is driven twice.
 *   Safety     lattice params (spacing, bay_length, crowd_spacing) are never
 *              touched; only plain floats found in the scene's own param list
 *              creep, inside its range. swell, bassSwell and barCrossed are
 *              accepted but unused: driftScale carries the swell already.
 *
 * The result of step() is one reused object (copy what you keep).
 */

import { seededRandom } from './shuffle.js';
import { VIEW_ROTATION_MAX } from './view-motion.js';
import { driftBarDelta, LATTICE_PERIOD_PARAM } from './drift.js';
import { clockScaled } from './reactor.js';
import { CREEP_FORBIDDEN, CREEP_PROFILES } from './creep-profiles.js';

/** Bar periods of the creep waves: incommensurate with each other and with 32. */
export const TRIP_PERIODS = Object.freeze([7, 11, 19]);
/** No param's offset moves faster than this share of its span a second. */
export const TRIP_MAX_VELOCITY_FRAC = 0.045;
/** The view's rotation nudge stays inside this many radians, at most this fast. */
export const TRIP_ROTATION_LIMIT = 0.22;
export const TRIP_ROTATION_RATE = 0.25;
export const TRIP_ROTATION_STEP = 0.06;
export const TRIP_WANDER_BARS = Object.freeze([4, 8]);
export const TRIP_MAX_PARAMS = 5;
/** Params no trip motion may touch: they set the period of a repeating lattice. */
export const TRIP_FORBIDDEN = LATTICE_PERIOD_PARAM;
/** What the generic fallback may creep, when a scene has no profile. */
export const TRIP_SAFE_GENERIC = Object.freeze(['color_phase', 'hue_shift', 'motion_phase', 'sway', 'bank', 'roll']);

/** The ratchet's kick trigger: the flash limiter caps every pulse envelope
 *  at 0.6 (flash-limiter.js maxPulseDepth), so the trigger sits well under
 *  it; re-armed below TRIP_KICK_OFF, then a short refractory. */
export const TRIP_KICK_ON = 0.28;
export const TRIP_KICK_OFF = 0.14;
export const TRIP_KICK_REFRACTORY_S = 0.22;
/** The plateau drive: dense loud music (a kick held high never re-arms)
 *  still moves things forward. The creep's clock runs up to 1 + this much
 *  faster, ratchets creep on by up to TRIP_PLATEAU_RATCHET_STEPS of their
 *  steps a second and the view's nudge by TRIP_PLATEAU_ROTATION a second
 *  (all inside the velocity budget and the rotation limit, as ever). */
export const TRIP_PLATEAU_BOOST = 0.75;
export const TRIP_PLATEAU_RATCHET_STEPS = 1.2;
export const TRIP_PLATEAU_ROTATION = 0.05;

const KICK_ON = TRIP_KICK_ON;
const KICK_OFF = TRIP_KICK_OFF;
const KICK_REFRACTORY_S = TRIP_KICK_REFRACTORY_S;
const MAX_DT = 0.25;
const MAX_SCALE = 1.6;
const TAU = Math.PI * 2;

// c(depth, lo, hi): depth is each way as a share of the param's span; lo and hi
// are the range to use when the scene's def does not list the param.
const c = (depth, lo = null, hi = null, ratchet = null) => ({ depth, lo, hi, ratchet });
const FLY_MODES = Object.freeze(['motion_mode', 'fold_target', 'shade_mode']);

/** Bars in which a curated orbit's `rate` counts its turns (creep-profiles.js). */
export const TRIP_ORBIT_BARS = 32;

/** One curated profile (creep-profiles.js) in this module's shape. A param
 *  that circles in an orbit creeps only by what its curated depth leaves
 *  over the orbit's, so the two together never pass the curated depth; its
 *  ratchet rides on its creep; an orbit's rate (turns in 32 bars) becomes
 *  turns a bar. Gestures and their spacing pass through as they are. */
function fromCurated(given) {
  const orbitDepth = new Map();
  for (const [a, b, depthA, depthB] of given.orbits) {
    orbitDepth.set(a, Math.max(orbitDepth.get(a) || 0, depthA));
    orbitDepth.set(b, Math.max(orbitDepth.get(b) || 0, depthB));
  }
  const creep = {};
  for (const [name, spec] of Object.entries(given.creep)) {
    const depth = Math.max(0, spec.depth - (orbitDepth.get(name) || 0));
    creep[name] = Object.freeze(c(depth, spec.lo, spec.hi, given.ratchet[name] || null));
  }
  for (const [name, ratchet] of Object.entries(given.ratchet)) {
    if (!creep[name]) creep[name] = Object.freeze(c(0, null, null, ratchet));
  }
  return Object.freeze({
    creep: Object.freeze(creep),
    orbits: Object.freeze(given.orbits.map(([a, b, depthA, depthB, rate]) => Object.freeze([a, b, depthA, depthB, rate / TRIP_ORBIT_BARS]))),
    gestures: given.gestures,
    gestureEvery: given.gestureEvery,
  });
}

/** The built-in profiles: every curated one (creep-profiles.js), as
 *  { creep: { param: c(...) }, orbits, gestures, gestureEvery }. */
export const TRIP_SCENE_PROFILES = Object.freeze(Object.fromEntries(
  Object.entries(CREEP_PROFILES).map(([id, given]) => [id, fromCurated(given)]),
));

function hashId(id) {
  let hash = 0x811c9dc5;
  const text = String(id);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash || 1;
}

const clamp = (value, lo, hi) => (value < lo ? lo : (value > hi ? hi : value));
const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0
/** The plateau drive, 0..1, from the limiter's level channels: it counts
 *  only above a quiet floor, so soft music is driven by its beats alone. */
export function plateauOf(level = 0, highs = 0, bass = 0) {
  const loud = 0.5 * unit(level) + 0.3 * unit(highs) + 0.2 * unit(bass);
  const drive = unit((loud - 0.15) / 0.5);
  // Rounding at the floor (0.5 x 0.2 + 0.3 x 0.1 + 0.2 x 0.1) leaves ~1e-17: none.
  return drive < 1e-9 ? 0 : drive;
}
const smooth = (x) => x * x * (3 - 2 * x);
const moveToward = (now, target, most) => (Math.abs(target - now) <= most ? target : now + Math.sign(target - now) * most);
/** One reflected step: folds back inside +-limit, flipping the direction. */
function reflect(entry, key, dirKey, step, limit) {
  let next = entry[key] + entry[dirKey] * step;
  if (next > limit) { next = 2 * limit - next; entry[dirKey] = -1; }
  else if (next < -limit) { next = -2 * limit - next; entry[dirKey] = 1; }
  entry[key] = clamp(next, -limit, limit);
}

/** Profiles added by other modules (registerTripProfiles), over the built-in ones. */
const addedProfiles = new Map();

/**
 * Add or replace scene profiles: { sceneId: { creep, gesture?, gestures?,
 * gestureEvery?, orbits? } } (`gesture`: one gesture, as `gestures: [it]`).
 * `orbits`: [[paramA, paramB, radiusA, radiusB, speed]], closed ellipses:
 * A goes radiusA x span x cos, B radiusB x span x sin of one phase that
 * only ever grows (speed: turns a bar, faster with the plateau drive), so
 * the pair circles round and never swings back and forth. Both params must
 * be plain floats of the scene; they take part in the velocity budget like
 * any creep. Returns the ids added.
 */
export function registerTripProfiles(profiles) {
  const added = [];
  for (const [id, profile] of Object.entries(profiles || {})) {
    if (!profile || typeof profile !== 'object') continue;
    addedProfiles.set(id, Object.freeze({ creep: {}, ...profile }));
    added.push(id);
  }
  return added;
}

/** A scene's trip profile (added ones first), or null. */
export function tripProfileFor(sceneId) {
  return addedProfiles.get(sceneId) || TRIP_SCENE_PROFILES[sceneId] || null;
}

/** A 'select' gesture ({ type, param, cycle }) made safe for a scene, or
 *  null: its param must be a select (or int) the scene lists and not one
 *  compiled into the shader; its cycle keeps only whole options in range
 *  (all the options in order when none is given) and needs two or more. */
function selectGesture(given, listed, fixed) {
  const name = given.param;
  if (typeof name !== 'string' || fixed.has(name) || TRIP_FORBIDDEN.test(name)) return null;
  const param = listed.get(name);
  if (listed.size && (!param || (param.type !== 'select' && param.type !== 'int'))) return null;
  const count = Array.isArray(param?.options) ? param.options.length : null;
  const lo = count !== null ? 0 : Number(param?.min ?? -Infinity);
  const hi = count !== null ? count - 1 : Number(param?.max ?? Infinity);
  const fit = (value) => Number.isInteger(value) && value >= lo && value <= hi;
  const cycle = Array.isArray(given.cycle) ? given.cycle.filter(fit) : (count ? Array.from({ length: count }, (_, at) => at) : []);
  return new Set(cycle).size >= 2 ? Object.freeze({ type: 'select', param: name, cycle: Object.freeze(cycle) }) : null;
}

/** The creep plan for a scene: [{ name, lo, hi, span, depth, ratchet, ... }].
 *  `skip`: names some other layer drives already (slow drift's plan). */
function planFor(sceneId, def, rng, skip = null) {
  const listed = new Map((def?.params || []).map((param) => [param?.name, param]));
  const profile = tripProfileFor(sceneId);
  let entries;
  if (profile) entries = Object.entries(profile.creep || {}).filter(([name]) => !skip?.has(name));
  else {
    const found = TRIP_SAFE_GENERIC.filter((name) => listed.has(name) && !skip?.has(name));
    for (let index = found.length - 1; index > 0; index -= 1) {
      const other = Math.floor(rng() * (index + 1));
      [found[index], found[other]] = [found[other], found[index]];
    }
    entries = found.slice(0, 2).map((name) => [name, c(0.06)]);
  }
  const plan = [];
  /** A plan row for `name` ({ lo, hi } when the def lists none), or null. */
  const rowFor = (name, spec) => {
    if (CREEP_FORBIDDEN.test(name) || clockScaled(def?.shader, name) || plan.length >= TRIP_MAX_PARAMS) return null;
    let { lo, hi } = spec;
    const param = listed.get(name);
    if (listed.size) {
      if (!param || (param.type && param.type !== 'float')) return null;
      lo = Number(param.min);
      hi = Number(param.max);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(hi > lo)) return null;
    return {
      name, lo, hi, span: hi - lo, depth: spec.depth, ratchet: spec.ratchet,
      p1: TRIP_PERIODS[plan.length % 3], p2: TRIP_PERIODS[(plan.length + 1) % 3],
      ph1: rng(), ph2: rng(), from: 0, to: 0, offset: 0, rTarget: 0, rDir: rng() < 0.5 ? -1 : 1, orbit: null,
    };
  };
  for (const [name, spec] of entries) {
    const row = rowFor(name, spec);
    if (row) plan.push(row);
  }
  // Closed orbits: a pair joins the plan only whole (both params usable).
  const orbits = [];
  for (const given of Array.isArray(profile?.orbits) ? profile.orbits : []) {
    const [a, b, radiusA, radiusB, speed] = Array.isArray(given) ? given : [];
    if (typeof a !== 'string' || typeof b !== 'string' || a === b || skip?.has(a) || skip?.has(b)) continue;
    if (![radiusA, radiusB, speed].every(Number.isFinite) || !(speed > 0)) continue;
    const existingA = plan.find((row) => row.name === a);
    const existingB = plan.find((row) => row.name === b);
    if (existingA?.orbit || existingB?.orbit || plan.length + Number(!existingA) + Number(!existingB) > TRIP_MAX_PARAMS) continue;
    const rowA = existingA || rowFor(a, c(0));
    const rowB = existingB || rowFor(b, c(0));
    if (!rowA || !rowB) continue;
    if (!existingA) plan.push(rowA);
    if (!existingB) plan.push(rowB);
    const orbit = { phase: rng(), speed };
    rowA.orbit = { orbit, radius: radiusA, sin: false };
    rowB.orbit = { orbit, radius: radiusB, sin: true };
    orbits.push(orbit);
  }
  plan.orbits = orbits;
  return plan;
}

/**
 * @param {object} [options]
 * @param {number} [options.seed]  the base seed; each setScene visit differs unless it is given its own
 * @param {boolean} [options.deferDiscrete]  a phrase gesture's discrete change
 *   waits for commit() (so it can be made under a dissolve) instead of
 *   showing in apply() at once
 */
export function createTripMotion({ seed = 1, deferDiscrete = false } = {}) {
  let visits = 0;
  let rng = seededRandom(1);
  let plan = [];
  let gestures = [];
  let gestureAt = 0;
  let every = [1, 2];
  let held = {};
  let pending = null;
  let phrases = 0;
  let nextGesture = 1;
  let cursor = 0;
  let order = FLY_MODES;
  let base = {};
  const v = {
    clock: 0, lastBars: Number.NaN, wanderAt: 0, wanderBars: 6, armed: true, cooldown: 0,
    rot: 0, rotTarget: 0, rotDir: 1,
  };
  const offsets = {};
  const result = { offsets, discrete: null, dissolve: false, flipViewSway: false, rotationNudge: 0, powerChanged: null };

  function setScene(sceneId, def, { seed: visitSeed, baseValues, skip = null } = {}) {
    visits += 1;
    const own = Number.isFinite(visitSeed) ? visitSeed : seed + Math.imul(visits, 0x9e3779b1);
    rng = seededRandom((hashId(sceneId) ^ Math.imul((own >>> 0) || 1, 0x9e3779b1)) >>> 0);
    plan = planFor(sceneId, def, rng, skip ? new Set(skip) : null);
    for (const key in offsets) delete offsets[key];
    for (const item of plan) offsets[item.name] = 0;
    // A mode compiled into the shader (the def's `specialize`, a flight's
    // modeParam) cannot change as a uniform: it is never stepped.
    const fixed = new Set(def?.specialize || []);
    const profile = tripProfileFor(sceneId);
    const listed = new Map((def?.params || []).map((param) => [param?.name, param]));
    gestures = (profile?.gestures || (profile?.gesture ? [profile.gesture] : []))
      .map((given) => (given?.type === 'select' ? selectGesture(given, listed, fixed) : given))
      .filter((given) => given && typeof given.type === 'string');
    gestureAt = 0;
    const [fewest, most] = Array.isArray(profile?.gestureEvery) ? profile.gestureEvery : [1, 2];
    every = Number.isInteger(fewest) && Number.isInteger(most) && fewest >= 1 && most >= fewest ? [fewest, most] : [1, 2];
    phrases = 0;
    nextGesture = gapDraw();
    const defaults = Object.fromEntries((def?.params || []).map((param) => [param.name, param.default]));
    setBaseValues({ ...defaults, ...baseValues });
    cursor = 0;
    // Only modes the scene has (the folded box and DIFS flights have no
    // fold_target): stepping a missing one would dissolve onto nothing.
    order = FLY_MODES.filter((name) => !fixed.has(name) && (!listed.size || listed.has(name)));
    for (let index = order.length - 1; index > 0; index -= 1) {
      const other = Math.floor(rng() * (index + 1));
      [order[index], order[other]] = [order[other], order[index]];
    }
    Object.assign(v, { clock: 0, lastBars: Number.NaN, wanderAt: 0, wanderBars: 6, armed: true, cooldown: 0, rot: 0, rotTarget: 0, rotDir: rng() < 0.5 ? -1 : 1 });
  }

  /** An in-place look replaces the discrete settings while the creep keeps
   *  its phases and offsets. The renderer owns the input values. */
  function setBaseValues(values) {
    base = values;
    held = {};
    cancel();
  }

  function cancel() { pending = null; }

  function discreteAt(key) {
    const given = held[key] ?? base[key];
    return Number.isFinite(given) ? Math.round(given) : 0;
  }

  /** Phrases to the next gesture, drawn inside the profile's gestureEvery. */
  function gapDraw() {
    return every[0] + Math.floor(rng() * (every[1] - every[0] + 1));
  }

  /** A phrase gesture, or null for none this phrase. The profile's
   *  gestures take turns, one a gesture phrase. */
  function planGesture() {
    phrases += 1;
    if (!gestures.length || pending || phrases < nextGesture) return null;
    nextGesture = phrases + gapDraw();
    const gesture = gestures[gestureAt % gestures.length];
    gestureAt += 1;
    let discrete;
    let powerChanged = null;
    if (gesture.type === 'power') {
      const at = gesture.cycle.indexOf(discreteAt('power'));
      powerChanged = gesture.cycle[(at + 1) % gesture.cycle.length];
      discrete = { power: powerChanged };
    } else if (gesture.type === 'select') {
      // The next option in the cycle (from the cycle's start when the
      // option shown now is not in it).
      const at = gesture.cycle.indexOf(discreteAt(gesture.param));
      discrete = { [gesture.param]: gesture.cycle[(at + 1) % gesture.cycle.length] };
    } else {
      if (!order.length) return null;
      const key = order[cursor % order.length];
      cursor += 1;
      discrete = { [key]: (discreteAt(key) + 1) % 4 };
    }
    if (deferDiscrete) pending = discrete;
    else Object.assign(held, discrete);
    return { discrete, powerChanged };
  }

  /** The discrete changes waiting (deferDiscrete) are shown from now on. */
  function commit(change = pending) {
    if (!change || change !== pending) return false;
    Object.assign(held, change);
    cancel();
    return true;
  }

  function step({
    bars, dt, driftScale = 1, reducedMotion = false, kick = 0, phraseCrossed = false, level = 0, highs = 0, bass = 0,
  } = {}) {
    result.discrete = null;
    result.dissolve = false;
    result.flipViewSway = false;
    result.powerChanged = null;
    const frame = Number.isFinite(bars) && dt > 0 && dt <= 1 ? Math.min(dt, MAX_DT) : 0;
    const delta = driftBarDelta(bars, v.lastBars, dt);
    v.lastBars = bars;
    if (reducedMotion) {
      // Frozen: offsets hold, the view's nudge is zero, no gesture.
      cancel();
      v.rot = v.rotTarget = 0;
      result.rotationNudge = 0;
      return result;
    }
    result.rotationNudge = v.rot;
    const active = driftScale > 0;
    if (!active) cancel();
    if (!frame) return result;
    const scale = active ? Math.min(driftScale, MAX_SCALE) : 0;
    // The plateau drive (0..1): loud, bright, bass-heavy music.
    const plateau = active ? plateauOf(level, highs, bass) : 0;
    const travel = delta * (1 + TRIP_PLATEAU_BOOST * plateau);
    if (active) v.clock += travel;
    for (const orbit of plan.orbits || []) if (active) orbit.phase += travel * orbit.speed;
    v.cooldown = Math.max(0, v.cooldown - frame);
    let fired = false;
    if (active) {
      if (kick < KICK_OFF) v.armed = true;
      else if (kick >= KICK_ON && v.armed && v.cooldown === 0) {
        v.armed = false;
        v.cooldown = KICK_REFRACTORY_S;
        fired = true;
      }
      if (phraseCrossed) {
        const now = clamp((v.clock - v.wanderAt) / v.wanderBars, 0, 1);
        for (const item of plan) {
          item.from = item.from + (item.to - item.from) * smooth(now);
          item.to = (rng() * 2 - 1) * 0.8;
        }
        v.wanderAt = v.clock;
        v.wanderBars = TRIP_WANDER_BARS[0] + rng() * (TRIP_WANDER_BARS[1] - TRIP_WANDER_BARS[0]);
        result.flipViewSway = true;
        const made = planGesture();
        if (made) {
          result.discrete = made.discrete;
          result.powerChanged = made.powerChanged;
          result.dissolve = true;
        }
      }
      if (fired) reflect(v, 'rotTarget', 'rotDir', TRIP_ROTATION_STEP * Math.min(1, scale), TRIP_ROTATION_LIMIT);
      if (plateau > 0) reflect(v, 'rotTarget', 'rotDir', TRIP_PLATEAU_ROTATION * plateau * Math.min(1, scale) * frame, TRIP_ROTATION_LIMIT);
    } else {
      v.rotTarget = 0;
    }
    const mix = smooth(clamp((v.clock - v.wanderAt) / v.wanderBars, 0, 1));
    for (const item of plan) {
      let desired = 0;
      if (active) {
        if (item.ratchet) {
          const limit = item.ratchet.limit * item.span;
          if (fired) reflect(item, 'rTarget', 'rDir', item.ratchet.step * item.span, limit);
          // Forward on a plateau too: the kick that never re-arms still drives it.
          if (plateau > 0) reflect(item, 'rTarget', 'rDir', item.ratchet.step * item.span * TRIP_PLATEAU_RATCHET_STEPS * plateau * frame, limit);
        }
        const wave = 0.6 * Math.sin(TAU * (v.clock / item.p1 + item.ph1)) + 0.4 * Math.sin(TAU * (v.clock / item.p2 + item.ph2));
        const wander = item.from + (item.to - item.from) * mix;
        desired = clamp(0.55 * wave + 0.9 * wander, -1, 1) * item.depth * item.span * scale + item.rTarget;
        if (item.orbit) {
          const turn = TAU * item.orbit.orbit.phase;
          desired += item.orbit.radius * item.span * Math.min(1, scale) * (item.orbit.sin ? Math.sin(turn) : Math.cos(turn));
        }
      } else item.rTarget = 0;
      item.offset = moveToward(item.offset, desired, TRIP_MAX_VELOCITY_FRAC * item.span * frame);
      offsets[item.name] = item.offset;
    }
    v.rot = moveToward(v.rot, v.rotTarget, TRIP_ROTATION_RATE * frame);
    result.rotationNudge = v.rot;
    return result;
  }

  /** `values` with the offsets added (each inside its range) and the held
   *  discrete changes laid over, into `out`. `values` is not touched. */
  function apply(values, out = {}) {
    for (const key in values) out[key] = values[key];
    for (const item of plan) {
      const given = values[item.name];
      if (!Number.isFinite(given)) continue;
      out[item.name] = clamp(clamp(given, item.lo, item.hi) + item.offset, item.lo, item.hi);
    }
    for (const key in held) if (typeof values[key] === 'number') out[key] = held[key];
    return out;
  }

  return {
    setScene, setBaseValues, step, apply, commit, cancel,
    /** The discrete changes waiting for commit(), or null. */
    get pending() { return pending; },
  };
}

/** Bars to a phrase, for the layer's own phrase count (the drift clock's
 *  32-bar wrap holds four). */
export const TRIP_PHRASE_BARS = 8;

/** A visit's seed from the visit count, the scene and a salt: no shared
 *  random stream is read. */
export function tripVisitSeed(visit, sceneId, salt = 0) {
  return (hashId(sceneId) ^ Math.imul((visit >>> 0) + 1, 0x9e3779b1) ^ Math.imul((salt >>> 0) + 1, 0x85ebca6b)) >>> 0;
}

/**
 * Trip motion on a scene renderer (scene-renderer.js), through its motion
 * hook: each install is a new visit (its own seed, which the renderer also
 * gets for its dive order and view phases: setVisitSeed); each drawn frame
 * (once: a redraw does not step) steps the motion on the drift clock's bars
 * and depth, flips the view's sway on a phrase (every TRIP_PHRASE_BARS
 * bars), adds the rotation nudge to the view (inside VIEW_ROTATION_MAX) and
 * lays the creep over the values drawn. Params in the scene's slow drift
 * plan are left to drift alone. A discrete change (a power, a flight mode)
 * goes to onDissolve(commit), which makes it under a fade; none given: at
 * once. A still picture or reduced motion: frozen, no gesture.
 */
export function createTripLayer({ renderer, onDissolve = null, salt = 0, rotationMax = VIEW_ROTATION_MAX } = {}) {
  const motion = createTripMotion({ deferDiscrete: true });
  const out = {};
  const view = { rotation: 0, zoomMul: 1, mouse: null, values: out };
  let visits = 0;
  let base = null;
  let lastTime = Number.NaN;
  let lastBars = Number.NaN;
  let travel = 0;
  let nudge = 0;

  function newVisit(sceneId) {
    visits += 1;
    const seed = tripVisitSeed(visits, sceneId, salt);
    base = renderer.values;
    try { renderer.setVisitSeed?.(seed); } catch (_) {}
    motion.setScene(sceneId, renderer.definition, {
      seed, baseValues: base, skip: renderer.drift.map((item) => item.name),
    });
    lastTime = Number.NaN;
    lastBars = Number.NaN;
    travel = 0;
    nudge = 0;
    for (const key in out) delete out[key];
  }

  function hook({ view: given, state, values }) {
    if (renderer.values !== base) {
      base = renderer.values;
      motion.setBaseValues(base);
    }
    const still = state.reducedMotion === true || state.still === true;
    if (!(state.drift?.scale > 0)) motion.cancel();
    if (still || (Number.isFinite(state.time) && state.time !== lastTime)) {
      lastTime = state.time;
      const drift = state.drift;
      const bars = drift?.bars;
      const dt = state.dt;
      const delta = driftBarDelta(bars, lastBars, dt);
      let phraseCrossed = false;
      if (!still && drift?.scale > 0) {
        phraseCrossed = Math.floor((travel + delta) / TRIP_PHRASE_BARS) > Math.floor(travel / TRIP_PHRASE_BARS);
        travel += delta;
      }
      lastBars = bars;
      const result = motion.step({
        bars, dt,
        driftScale: drift?.scale ?? 0,
        reducedMotion: still,
        kick: state.beat?.kick || 0,
        level: state.audio?.level || 0,
        highs: state.audio?.high || 0,
        bass: state.audio?.bass || 0,
        phraseCrossed,
      });
      nudge = result.rotationNudge;
      if (result.flipViewSway) renderer.viewMotion?.flipDirection?.();
      if (result.dissolve) {
        const change = result.discrete;
        const commit = () => {
          if (renderer.values !== base) return false;
          return motion.commit(change);
        };
        if (onDissolve) { try { onDissolve(commit); } catch (_) { motion.cancel(); } }
        else commit();
      }
    }
    motion.apply(values, out);
    view.zoomMul = given.zoomMul;
    view.mouse = given.mouse;
    view.rotation = clamp(given.rotation + nudge, -rotationMax, rotationMax);
    return view;
  }

  renderer.setMotionHook(hook, newVisit);
  return {
    motion,
    get visits() { return visits; },
    /** Take the hook off the renderer. */
    detach() { motion.cancel(); renderer.setMotionHook(null); },
  };
}
