/**
 * The overlay trip (overhaul phase 2): the overlays' settings creep and
 * surge with the music, their colours dance, and our ornaments morph from
 * one style to the next on phrases. The scenes' own machinery does the work:
 * trip-motion.js (velocity-budgeted creep, beat ratchets, the view nudge),
 * one per overlay drawn, on the curated profiles of overlay-trip-profiles.js
 * (registered as `overlay:<id>`), and a colour dance of its own
 * (color-dance.js) for the overlays' hue.
 *
 * step(bars, dt, sources, drive, depth) once per drawn frame (index.js,
 * only while overlays are on): `bars` the drift clock, `depth` drift's scale
 * (0: everything eases back to the values as chosen and the hue holds),
 * `drive` the overlays' drive (overlay-drive.js; not active: silence, and
 * everything is frozen where it is).
 *
 * What it gives (nothing made per frame once an overlay has its slot):
 *   hueOffset        turns, 0..1, wrapping, only forward and at most
 *                    COLOR_DANCE_MAX_TURNS_PER_S (0.14) a second; a hue turn
 *                    keeps the light (patterns: env.hue; a blended Psychedelia
 *                    overlay: the blend pass's u_ovhue, luma-preserving)
 *   patternValues    one of our patterns' values with the creep laid on
 *                    (into `out`; the values given are never touched)
 *   patternTrip      { spin, twist, bloom, hue, styleA, styleB, styleMix }
 *                    for one of our patterns (overlay-patterns.js tripFrame
 *                    and ornament): spin the trip's view nudge (radians,
 *                    inside +-0.22), twist a gentle swing on the drive's
 *                    beat twist, bloom a small scale on its punch, hue in
 *                    degrees; styleA/styleB/styleMix the ornament's cross-fade
 *                    (styleMix 0..1 over OVERLAY_TRIP_STYLE_FADE_S)
 *   applyPsyTrip     a sheet's Psychedelia instance gets the creep through
 *                    setParam (the values written are kept in a scratch map
 *                    per overlay): item.values is never changed (a change
 *                    there would set the overlay up again: resetOverlay)
 */

import { TRIP_PHRASE_BARS, createTripMotion, registerTripProfiles, tripVisitSeed } from './trip-motion.js';
import { COLOR_DANCE_MAX_TURNS_PER_S, createColorDance } from './color-dance.js';
import { driftBarDelta } from './drift.js';
import { OVERLAY_QUALITY_LIMITS, overlayRow } from './overlay-catalog.js';
import { OVERLAY_TRIP_FORBIDDEN, OVERLAY_TRIP_PROFILES, UNSAFE_OVERLAY_PARAMS } from './overlay-trip-profiles.js';

/** How long an ornament's style cross-fade takes (s, real time). */
export const OVERLAY_TRIP_STYLE_FADE_S = 1;
/** An ornament morphs on every this many phrases (TRIP_PHRASE_BARS bars each). */
export const OVERLAY_TRIP_STYLE_PHRASES = 2;
/** The beat twist's swing (radians each way) and the punch's bloom (scale). */
export const OVERLAY_TRIP_TWIST = 0.08;
export const OVERLAY_TRIP_BLOOM = 0.03;
/** The hue's fastest turn (turns a second): the colour dance's own cap. */
export const OVERLAY_TRIP_HUE_MAX = COLOR_DANCE_MAX_TURNS_PER_S;
const MAX_DT = 0.25;
const has = (object, name) => Object.prototype.hasOwnProperty.call(object || {}, name);

registerTripProfiles(Object.fromEntries(Object.entries(OVERLAY_TRIP_PROFILES).map(([id, profile]) => [
  `overlay:${id}`,
  {
    creep: Object.fromEntries(Object.entries(profile.params).map(([name, spec]) => [
      name, Object.freeze({ depth: spec.depth, lo: null, hi: null, ratchet: spec.ratchet || null }),
    ])),
  },
])));

/** The params of overlay `id` its trip may creep: its profile's, each
 *  checked again here (a float range in its row, not pinned, not limited, not
 *  unsafe or forbidden). [] for none. */
export function overlayTripParams(id) {
  const row = overlayRow(id);
  const profile = OVERLAY_TRIP_PROFILES[id];
  if (!row || !profile) return [];
  return Object.keys(profile.params).filter((name) => {
    const range = row.ranges?.[name];
    return Array.isArray(range) && range[2] !== 'int' && Number.isFinite(range[0]) && range[1] > range[0]
      && !UNSAFE_OVERLAY_PARAMS.has(name) && !OVERLAY_TRIP_FORBIDDEN.test(name)
      && !has(row.pins, name) && !has(OVERLAY_QUALITY_LIMITS[id], name);
  });
}

const defs = new Map();
/** The synthetic scene def trip-motion.js plans overlay `id` from, or null. */
export function overlayTripDef(id) {
  if (defs.has(id)) return defs.get(id);
  const row = overlayRow(id);
  const names = overlayTripParams(id);
  const style = OVERLAY_TRIP_PROFILES[id]?.style === true && (row?.styles?.length || 0) > 1;
  const def = names.length || style ? Object.freeze({
    id: `overlay:${id}`,
    params: Object.freeze(names.map((name) => {
      const [lo, hi] = row.ranges[name];
      return Object.freeze({ name, type: 'float', min: lo, max: hi, default: (lo + hi) / 2 });
    })),
    names: Object.freeze(names),
    style,
    styleCount: style ? row.styles.length : 0,
    spin: OVERLAY_TRIP_PROFILES[id].spin === true && row.role === 'motif' && !row.anchored,
  }) : null;
  defs.set(id, def);
  return def;
}

/** @param {object} [options] @param {number} [options.salt] varies the visits' seeds */
export function createOverlayTrip({ salt = 0 } = {}) {
  const dance = createColorDance();
  const slots = new Map(); // id -> slot (null: nothing to creep)
  const frame = {
    no: 0, dt: 0, bars: Number.NaN, depth: 0, kick: 0, level: 0, highs: 0, bass: 0, phrase: false,
  };
  let visits = 0;
  let lastBars = Number.NaN;
  let travel = 0;
  let phrases = 0;
  let hueOffset = 0;
  let twistAngle = 0;
  let punch = 0;
  const motionIn = {
    bars: 0, dt: 0, driftScale: 0, kick: 0, phraseCrossed: false, level: 0, highs: 0, bass: 0,
  };
  const danceIn = {
    dt: 0, driftScale: 0, level: 0, highs: 0, mids: 0, bass: 0, kick: 0, snare: 0,
  };
  // Overlays not seen on the last frame have gone: their slots go too (a
  // later visit starts afresh).
  const dropStale = (slot, id) => { if (slot && slot.seen < frame.no - 1) slots.delete(id); };

  function makeSlot(id, def) {
    visits += 1;
    const motion = createTripMotion({ seed: tripVisitSeed(visits, id, salt) });
    motion.setScene(def.id, def, { seed: tripVisitSeed(visits, id, salt), baseValues: {} });
    return {
      id, def, motion, offsets: {}, base: {}, out: {}, stepped: -1, seen: -1, dirty: false, spin: 0,
      chosen: -1, styleA: 0, styleB: 0, styleMix: 0, morphing: false,
    };
  }

  function stepSlot(slot) {
    motionIn.bars = frame.bars;
    motionIn.dt = frame.dt;
    motionIn.driftScale = frame.depth;
    motionIn.kick = frame.kick;
    motionIn.phraseCrossed = frame.phrase;
    motionIn.level = frame.level;
    motionIn.highs = frame.highs;
    motionIn.bass = frame.bass;
    const result = slot.motion.step(motionIn);
    slot.offsets = result.offsets;
    slot.spin = slot.def.spin ? result.rotationNudge : 0;
    if (!slot.def.style || slot.chosen < 0) return;
    if (slot.morphing) {
      slot.styleMix = Math.min(1, slot.styleMix + frame.dt / OVERLAY_TRIP_STYLE_FADE_S);
      if (slot.styleMix >= 1) {
        slot.styleA = slot.styleB;
        slot.styleMix = 0;
        slot.morphing = false;
      }
    } else if (frame.phrase && frame.depth > 0 && phrases % OVERLAY_TRIP_STYLE_PHRASES === 0) {
      slot.styleB = (slot.styleA + 1) % slot.def.styleCount;
      slot.morphing = true;
    }
  }

  /** Overlay `id`'s slot, stepped once this frame (made when first seen). */
  function slotFor(id) {
    let slot = slots.get(id);
    if (slot === undefined) {
      const def = overlayTripDef(id);
      slot = def ? makeSlot(id, def) : null;
      slots.set(id, slot);
    }
    if (!slot) return null;
    slot.seen = frame.no;
    if (slot.stepped !== frame.no) {
      slot.stepped = frame.no;
      stepSlot(slot);
    }
    return slot;
  }

  const trip = {
    /** One drawn frame (see the top of the file). */
    step(bars, dt, sources, drive, depth) {
      frame.no += 1;
      slots.forEach(dropStale);
      const live = drive ? drive.active === true : true;
      const d = depth > 0 && Number.isFinite(depth) ? depth : 0;
      frame.dt = live && dt > 0 && Number.isFinite(dt) ? Math.min(dt, MAX_DT) : 0;
      frame.bars = bars;
      frame.depth = d;
      const s = sources || {};
      frame.kick = Number(s.kick) || 0;
      frame.level = Number(s.energy ?? s.level) || 0;
      frame.highs = Number(s.high) || 0;
      frame.bass = Number(s.bass) || 0;
      const delta = frame.dt ? driftBarDelta(bars, lastBars, frame.dt) : 0;
      lastBars = bars;
      frame.phrase = false;
      if (frame.dt && d > 0) {
        frame.phrase = Math.floor((travel + delta) / TRIP_PHRASE_BARS) > Math.floor(travel / TRIP_PHRASE_BARS);
        travel += delta;
        if (frame.phrase) phrases += 1;
      }
      const was = dance.huePhase;
      danceIn.dt = frame.dt;
      danceIn.driftScale = d;
      danceIn.level = frame.level;
      danceIn.highs = frame.highs;
      danceIn.mids = Number(s.mid) || 0;
      danceIn.bass = frame.bass;
      danceIn.kick = frame.kick;
      danceIn.snare = Number(s.snare) || 0;
      dance.step(danceIn);
      // Only forward, by what the dance turned (it holds while drift is off).
      if (d > 0 && frame.dt) hueOffset = (hueOffset + ((dance.huePhase - was + 1) % 1)) % 1;
      if (frame.dt) {
        twistAngle = Number(drive?.twist) || 0;
        punch = Number(drive?.punch) || 0;
      }
      return trip;
    },

    /** One of our pattern's values (`values`, never touched) with its creep,
     *  into `out`; `values` itself when it has no trip. */
    patternValues(id, values, out) {
      const slot = slotFor(id);
      if (!slot || !values) return values;
      if (slot.def.style) {
        const chosen = Math.round(Number(values.style) || 0);
        if (chosen !== slot.chosen) {
          slot.chosen = chosen;
          slot.styleA = chosen;
          slot.styleB = chosen;
          slot.styleMix = 0;
          slot.morphing = false;
        }
      }
      return slot.motion.apply(values, out);
    },

    /** One of our pattern's trip ({ spin, twist, bloom, hue, styleA, styleB,
     *  styleMix }) into `out`, or null when it has none. */
    patternTrip(id, out) {
      const slot = slotFor(id);
      if (!slot) return null;
      const amount = dance.warpAmp;
      out.spin = slot.spin;
      out.twist = slot.def.spin ? OVERLAY_TRIP_TWIST * Math.sin(twistAngle) * amount : 0;
      out.bloom = slot.def.spin ? 1 + OVERLAY_TRIP_BLOOM * Math.max(0, Math.min(1, punch)) * amount : 1;
      out.hue = hueOffset * 360;
      out.styleA = slot.styleA;
      out.styleB = slot.styleB;
      out.styleMix = slot.morphing ? slot.styleMix : 0;
      return out;
    },

    /** The creep on `sheet`'s Psychedelia overlays (overlay-layer.js sheet),
     *  through setParam only; `drifted`: value drift is on (its values are
     *  in sheet.driftOut and the creep goes on top of them). */
    applyPsyTrip(sheet, drifted = false) {
      if (!sheet?.psy || !sheet.psyIds?.length) return;
      for (const item of sheet.items) {
        if (!sheet.psyIds.includes(item.id)) continue;
        const slot = slotFor(item.id);
        if (!slot) continue;
        const from = drifted && sheet.driftOut ? sheet.driftOut[item.id] : null;
        let moved = false;
        for (const name of slot.def.names) {
          const value = from && typeof from[name] === 'number' ? from[name] : Number(item.values?.[name]);
          slot.base[name] = value;
          if (slot.offsets[name]) moved = true;
        }
        // Still at the values as chosen: nothing to write (once more after
        // a creep, to put them back).
        if (!moved && !slot.dirty) continue;
        slot.dirty = moved;
        slot.motion.apply(slot.base, slot.out);
        for (const name of slot.def.names) {
          if (Number.isFinite(slot.out[name])) sheet.psy.setParam(name, slot.out[name]);
        }
      }
    },

    /** The overlays' hue turn now (turns, 0..1). */
    get hueOffset() { return hueOffset; },
    /** How much of the trip shows (0..1: eases with drift's depth). */
    get amount() { return dance.warpAmp; },
    get phrases() { return phrases; },
    /** A slot's state (tests). */
    slot(id) { return slots.get(id) || null; },
    reset() {
      slots.clear();
      dance.reset();
      hueOffset = 0;
      travel = 0;
      phrases = 0;
      lastBars = Number.NaN;
      twistAngle = 0;
      punch = 0;
    },
  };
  return trip;
}
