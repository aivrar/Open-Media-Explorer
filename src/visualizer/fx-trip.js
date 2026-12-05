/**
 * The effects' trip (effects phase 4): the float params of each post effect
 * that nothing else moves creep slowly over the bars (fx-trip-profiles.js),
 * so a set keeps evolving between shuffles. The scenes' machinery does the
 * work: trip-motion.js, one per effect drawn, on a synthetic def made from
 * the effect's row (fx-catalog.js FX_TABLE: its plain float ranges) and its
 * profile, registered as `fx:<id>`.
 *
 *   Budget   no param moves faster than TRIP_MAX_VELOCITY_FRAC (0.045) of
 *            its span a second, and every value stays inside its row's
 *            range (the range the shuffle draws it from at any Strength).
 *   Drift    `depth` is slow drift's (state.drift.scale): 0 (drift off) and
 *            the creep eases back to the values drawn, inside the same
 *            budget, and nothing new starts; once home the values given
 *            are passed through untouched (the very same object).
 *   Silence  `dt` 0 (a frame drawn again, silence, a held picture): frozen
 *            where it is.
 *   Twice    a param the effect's links push or its slow drift moves
 *            (fx-catalog.js links, drift.js fxDriftPlan) is never crept.
 *
 * step(bars, dt, sources, depth) once per drawn frame (fx-drive.js
 * createFxMotion, only while the effects stage draws); values(id, given)
 * from fx-chain.js's uniform upload: `given` is never touched, the creep
 * goes into a scratch object per effect (nothing made per frame once an
 * effect has its slot).
 */

import {
  TRIP_PHRASE_BARS, createTripMotion, registerTripProfiles, tripVisitSeed,
} from './trip-motion.js';
import { driftBarDelta } from './drift.js';
import { FX_TABLE } from './fx-catalog.js';
import { JUMP_PARAM, LIGHT_PARAM, RATE_PARAM } from './reactor.js';
import { CREEP_FORBIDDEN } from './creep-profiles.js';
import { FX_TRIP_FORBIDDEN_PARAMS, FX_TRIP_PROFILES } from './fx-trip-profiles.js';

const MAX_DT = 0.25;
const own = (object, name) => Boolean(object) && Object.prototype.hasOwnProperty.call(object, name);

registerTripProfiles(Object.fromEntries(Object.entries(FX_TRIP_PROFILES).map(([id, profile]) => [
  `fx:${id}`,
  {
    creep: Object.fromEntries(Object.entries(profile.params).map(([name, spec]) => [
      name, Object.freeze({ depth: spec.depth, lo: null, hi: null, ratchet: null }),
    ])),
  },
])));

/** Why param `name` of effect `id` may not creep (null: it may). */
export function fxTripViolation(id, name) {
  const row = own(FX_TABLE, id) ? FX_TABLE[id] : null;
  if (!row) return 'no such effect';
  const range = row.ranges?.[name];
  if (!Array.isArray(range) || range.length !== 2) return 'not a plain float range';
  if (!Number.isFinite(range[0]) || !Number.isFinite(range[1]) || !(range[1] > range[0])) return 'no range';
  if (own(row.links, name)) return 'linked or drifted';
  if (LIGHT_PARAM.test(name) || FX_TRIP_FORBIDDEN_PARAMS.test(name) || CREEP_FORBIDDEN.test(name)) return 'light, a mix or a choice';
  if (RATE_PARAM.test(name)) return 'a rate';
  if (JUMP_PARAM.test(name)) return 'moves in steps';
  return null;
}

/** The params of effect `id` its trip creeps: its profile's that pass
 *  fxTripViolation. [] for none. */
export function fxTripParams(id) {
  const profile = own(FX_TRIP_PROFILES, id) ? FX_TRIP_PROFILES[id] : null;
  return profile ? Object.keys(profile.params).filter((name) => !fxTripViolation(id, name)) : [];
}

const defs = new Map();
/** The synthetic def trip-motion.js plans effect `id` from, or null. */
export function fxTripDef(id) {
  if (defs.has(id)) return defs.get(id);
  const names = fxTripParams(id);
  const def = names.length ? Object.freeze({
    id: `fx:${id}`,
    params: Object.freeze(names.map((name) => {
      const [lo, hi] = FX_TABLE[id].ranges[name];
      return Object.freeze({ name, type: 'float', min: lo, max: hi, default: (lo + hi) / 2 });
    })),
    names: Object.freeze(names),
  }) : null;
  defs.set(id, def);
  return def;
}

/** @param {object} [options] @param {number} [options.salt] varies the visits' seeds */
export function createFxTrip({ salt = 0 } = {}) {
  const slots = new Map(); // id -> slot
  const plain = new Set(); // ids with nothing to creep
  const frame = {
    no: 0, dt: 0, bars: Number.NaN, depth: 0, level: 0, highs: 0, bass: 0, phrase: false,
  };
  const motionIn = {
    bars: 0, dt: 0, driftScale: 0, kick: 0, phraseCrossed: false, level: 0, highs: 0, bass: 0,
  };
  let visits = 0;
  let lastBars = Number.NaN;
  let travel = 0;
  // Effects not drawn on the last frame have gone: a later visit starts afresh.
  const dropStale = (slot, id) => { if (slot.seen < frame.no - 1) slots.delete(id); };

  function makeSlot(id, def) {
    visits += 1;
    const seed = tripVisitSeed(visits, def.id, salt);
    const motion = createTripMotion({ seed });
    motion.setScene(def.id, def, { seed, baseValues: {} });
    return {
      id, def, motion, offsets: null, out: {}, stepped: -1, seen: -1,
    };
  }

  /** Effect `id`'s slot, stepped once this frame (made when first drawn). */
  function slotFor(id) {
    let slot = slots.get(id);
    if (slot === undefined) {
      if (plain.has(id)) return null;
      const def = fxTripDef(id);
      if (!def) { plain.add(id); return null; }
      slot = makeSlot(id, def);
      slots.set(id, slot);
    }
    slot.seen = frame.no;
    if (slot.stepped !== frame.no) {
      slot.stepped = frame.no;
      motionIn.bars = frame.bars;
      motionIn.dt = frame.dt;
      motionIn.driftScale = frame.depth;
      motionIn.phraseCrossed = frame.phrase;
      motionIn.level = frame.level;
      motionIn.highs = frame.highs;
      motionIn.bass = frame.bass;
      slot.offsets = slot.motion.step(motionIn).offsets;
    }
    return slot;
  }

  const trip = {
    /** One drawn frame: `bars` the drift clock, `dt` seconds (0: frozen),
     *  `sources` the limiter's output, `depth` slow drift's scale. */
    step(bars, dt, sources, depth) {
      frame.no += 1;
      slots.forEach(dropStale);
      const d = depth > 0 && Number.isFinite(depth) ? depth : 0;
      frame.dt = dt > 0 && Number.isFinite(dt) ? Math.min(dt, MAX_DT) : 0;
      frame.bars = bars;
      frame.depth = d;
      const s = sources || {};
      frame.level = Number(s.energy ?? s.level) || 0;
      frame.highs = Number(s.high) || 0;
      frame.bass = Number(s.bass) || 0;
      const delta = frame.dt ? driftBarDelta(bars, lastBars, frame.dt) : 0;
      lastBars = bars;
      frame.phrase = false;
      if (frame.dt && d > 0) {
        frame.phrase = Math.floor((travel + delta) / TRIP_PHRASE_BARS) > Math.floor(travel / TRIP_PHRASE_BARS);
        travel += delta;
      }
      return trip;
    },

    /** Effect `id`'s values to draw: `given` itself (untouched) while
     *  nothing is crept, else a copy with the creep (the slot's scratch). */
    values(id, given) {
      const slot = given ? slotFor(id) : null;
      if (!slot) return given;
      const { names } = slot.def;
      let moved = false;
      for (let index = 0; index < names.length; index += 1) if (slot.offsets[names[index]]) moved = true;
      if (!moved) return given;
      for (const name in slot.out) if (!own(given, name)) delete slot.out[name];
      return slot.motion.apply(given, slot.out);
    },

    /** A slot's state (tests). */
    slot(id) { return slots.get(id) || null; },
    get size() { return slots.size; },
    reset() {
      slots.clear();
      lastBars = Number.NaN;
      travel = 0;
    },
  };
  return trip;
}
