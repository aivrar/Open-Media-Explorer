/**
 * The GPU shader overlays on the picture now (overhaul phase 4A): what
 * overlay-layer.js is for the canvas overlays, without any canvas. It keeps
 * the active GPU overlays (shader-overlays.js) and, once per drawn frame,
 * their uniforms; fx-chain.js draws them (overlay-passes.js) from
 * `activeLayers`, one array kept for good and changed only on a change of
 * set or the end of a fade.
 *
 *   Fades      a new set fades the old one out (OVERLAY_FADE_OUT_S) and the
 *              new one in (OVERLAY_FADE_IN_S), in real time, by each pass's
 *              gain, as the canvas sheets do.
 *   Motion     every phase moves with the frame's time and is wrapped to
 *              0..1 (turns), so a long run never drifts: x the main turn, y
 *              the counter-turn, z the beat ratchet (the drive's twist,
 *              overlay-drive.js: a quarter-notch of a 16-fold sector per
 *              kick, slewed, never a jump), w the slow morph (0..1, eased).
 *   Music      the drive gives the twist (ratchet), the hue (u_ov_trip.x)
 *              and the punch (smoothed again: u_ov_trip.y and z); the
 *              overlay trip (overlay-trip.js) its hue turn (u_ovhue, as for a
 *              blended Psychedelia overlay) and how much of it shows. Silent
 *              or paused (the drive not active): everything holds where it is.
 *   Quality    u_ov_trip.w is the quality's detail (OVERLAY_DETAIL).
 *   Refraction one marked `refract` (shader-overlays.js) bends the scene by
 *              `refract` (OVERLAY_REFRACT_SCALE; overlay-passes.js times it
 *              by the gain), 0 for an item marked `calm` (overlay-catalog.js
 *              overlaysDrawnFor on an fxCalm scene; setCalm when the scene
 *              changes under it).
 *   Moire Lens its turn and ratchet are capped (MOIRE_LENS_FRINGE_HZ) so
 *              its fringes never move faster than that anywhere.
 *
 * Nothing is made per frame, and nothing at all is done with no overlay on.
 */

import { OVERLAY_DETAIL, OVERLAY_FADE_IN_S, OVERLAY_FADE_OUT_S } from './overlay-layer.js';
import { isGpuOverlay, normalizeBlend, overlayRow } from './overlay-catalog.js';
import { gpuOverlayKey } from './overlay-passes.js';
import { DRIVE_TWIST_STEP } from './overlay-drive.js';
import { OVERLAY_REFRACT_SCALE } from './overlay-blend-glsl.js';
import { MOIRE_LENS, shaderOverlayRow } from './shader-overlays.js';

/** Turns a second at speed 1: the main turn, the counter-turn, the morph
 *  and the hue's own travel; the main turn also gains `turnEnergy` with the
 *  music's energy. */
export const SHADER_OVERLAY_RATES = Object.freeze({
  turn: 0.012, turnEnergy: 0.012, counter: 0.008, morph: 0.008, hue: 0.004,
});
/** The ratchet's turns per radian of the drive's twist: one kick
 *  (DRIVE_TWIST_STEP) moves it a quarter of a 16-fold sector (1/64 turn). */
export const SHADER_OVERLAY_RATCHET = 1 / 64 / DRIVE_TWIST_STEP;
/** How the punch is smoothed again for the shaders (s). */
export const SHADER_OVERLAY_PUNCH_S = 0.25;
/** Longest step taken at once (a stalled frame does not leap). */
const MAX_DT = 0.1;
const TAU = Math.PI * 2;

/* Moire Lens (shader-overlays.js MOIRE_LENS): at any pixel its fringes'
   phase, k (d1 - d2) for rings k <= `rings` a unit about centres +-c, moves
   at most k (|c1'| + |c2'|) <= k (s dTheta + |s'|) cycles, with s <= sepMid +
   sepSwing, dTheta = 2 pi dx and |s'| <= 2 pi sepSwing dz: so at most
   MOIRE_X_CYCLES per turn of x and MOIRE_Z_CYCLES per turn of z (the rings'
   own phases, k d1 and k d2, move less). */
const MOIRE_X_CYCLES = MOIRE_LENS.rings * (MOIRE_LENS.sepMid + MOIRE_LENS.sepSwing) * TAU;
const MOIRE_Z_CYCLES = MOIRE_LENS.rings * MOIRE_LENS.sepSwing * TAU;
/** Moire Lens's fringes move at most this many cycles a second (well below
 *  1 Hz, and far below the 3 Hz where a swing starts to read as flicker),
 *  whatever the frame rate: */
export const MOIRE_LENS_FRINGE_HZ = 0.6;
/** ... and at most this many cycles in one frame (a frame's step is at most
 *  MAX_DT): 0.06; at 15 fps a frame moves them at most 0.04 (0.6 Hz). */
export const MOIRE_LENS_STEP_MAX = MOIRE_LENS_FRINGE_HZ * MAX_DT;
/** The most of each frame's room the orbit (x) may take; the ratchet (z)
 *  has the rest. */
export const MOIRE_LENS_ORBIT_SHARE = 0.5;
/** The ratchet still to come is carried over to later frames, up to this
 *  (turns of z: four kicks); more is let go. */
export const MOIRE_LENS_Z_AHEAD_MAX = 4 / 64;

/** Moire Lens's steps of x and z for one frame of `step` s, given the
 *  steps asked for (`dx`, `dz`, turns, never below 0) and the ratchet still
 *  to come (`ahead`): writes [dx, dz, ahead] into `out`. Its fringes move
 *  at most MOIRE_LENS_FRINGE_HZ * step cycles. */
export function moireLensStep(dx, dz, ahead, step, out) {
  const room = MOIRE_LENS_FRINGE_HZ * Math.max(0, Math.min(step, MAX_DT));
  const x = Math.max(0, Math.min(dx, (room * MOIRE_LENS_ORBIT_SHARE) / MOIRE_X_CYCLES));
  const want = Math.max(0, ahead + dz);
  const z = Math.min(want, Math.max(0, room - x * MOIRE_X_CYCLES) / MOIRE_Z_CYCLES);
  out[0] = x;
  out[1] = z;
  out[2] = Math.min(MOIRE_LENS_Z_AHEAD_MAX, want - z);
  return out;
}
/** The fringe cycles at most that steps `dx`, `dz` (turns) move Moire
 *  Lens's fringes by (for the tests). */
export const moireLensFringeStep = (dx, dz) => MOIRE_X_CYCLES * Math.abs(dx) + MOIRE_Z_CYCLES * Math.abs(dz);
const moireOut = [0, 0, 0];

/** How much overlay `id` bends the scene (0 for one that does not, or on a
 *  calm scene). */
const refractOf = (id, calm) => (shaderOverlayRow(id)?.refract === true && calm !== true ? OVERLAY_REFRACT_SCALE : 0);

/** `value` wrapped to 0..1 (never 1 itself). */
export function wrapTurn(value) {
  const v = value - Math.floor(value);
  return v >= 1 || !Number.isFinite(v) ? 0 : v;
}
const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0));

/** The pass's seeded settings (u_ov_p0) from an item's values. */
const VARIANT_IDS = new Set(['neon_wire', 'prism_veil', 'liquid_ribbons', 'moire_lens']);
const SYMMETRY_DEFAULT = Object.freeze({ guilloche: 28, phyllotaxis: 21, poincare_lace: 7 });
function seededParams(id, values, out) {
  const v = values || {};
  const variant = VARIANT_IDS.has(id);
  const spec = overlayRow(id).ranges[variant ? 'variant' : 'symmetry'];
  const choices = spec.pick || spec;
  const shape = variant ? num(v.variant, 0) : num(v.symmetry, SYMMETRY_DEFAULT[id] ?? 12);
  out[0] = Math.min(choices[spec.pick ? choices.length - 1 : 1], Math.max(choices[0], shape));
  out[1] = unit(num(v.detail, 0.8));
  out[2] = unit(num(v.crisp, 0.75));
  out[3] = wrapTurn(num(v.hue, 0));
  return out;
}

export function createShaderOverlayLayer() {
  let drawn = []; // the items drawn now ([{ id, values, blend }])
  let pending = null;
  let fade = { phase: 'none', from: 0, start: 1 };
  let gain = 1;
  let lastTime = Number.NaN;
  let lastTwist = Number.NaN;
  let punch = 0;
  let tripper = null;
  let freed = false;
  // One state per overlay drawn: its pass (the layer fx-chain.js reads) and
  // its own clocks. An overlay that stays on keeps its phases.
  let states = new Map();
  const activeLayers = [];
  const stats = { steps: 0, changes: 0, drops: 0 };

  function stateFor(item, old) {
    const blend = normalizeBlend(item.blend);
    const kept = old.get(item.id);
    const layer = kept ? kept.layer : {
      id: item.id, key: '', made: null, under: false, blend, gain: 1, ovHue: 0, refract: 0,
      phase: [0, 0, 0, 0], trip: [0, 0, 0, 0.75], p0: [0, 0, 0, 0],
    };
    layer.blend = blend;
    layer.under = blend.under === true;
    layer.key = gpuOverlayKey(item.id, blend);
    layer.made = null;
    layer.refract = refractOf(item.id, item.calm);
    seededParams(item.id, item.values, layer.p0);
    return {
      layer,
      speed: Math.min(overlayRow(item.id).ranges.speed[1], Math.max(0.1, num(item.values?.speed, 1))),
      morph: kept ? kept.morph : 0,
      hue: kept ? kept.hue : 0,
      moire: item.id === 'moire_lens',
      zAhead: kept ? kept.zAhead : 0,
    };
  }

  /** Make `list` what is drawn now. */
  function install(list) {
    drawn = list;
    const old = states;
    states = new Map();
    for (const pass of activeLayers) pass.made = null;
    activeLayers.length = 0;
    for (const item of list) {
      const state = stateFor(item, old);
      states.set(item.id, state);
      activeLayers.push(state.layer);
    }
    if (!activeLayers.length) lastTwist = Number.NaN;
    showGain();
  }
  function showGain() {
    for (let i = 0; i < activeLayers.length; i += 1) activeLayers[i].gain = gain;
  }

  const layer = {
    stats,
    /** The passes for fx-chain.js (setGpuOverlays): the same array always. */
    activeLayers,
    /** The items drawn now ([{ id, values, blend }]). */
    get items() { return drawn; },
    get pending() { return pending; },
    /** Something is drawn or about to be. */
    get on() { return drawn.length > 0 || pending !== null; },
    get gain() { return gain; },
    get fadePhase() { return fade.phase; },

    /** GPU overlays `list` ([{ id, values, blend }], as the scene draws them:
     *  overlay-catalog.js overlaysDrawnFor; any other id is left out).
     *  `now`: at once, else faded as the canvas sheets are. */
    set(list, { now = false } = {}) {
      if (freed) return;
      stats.changes += 1;
      const next = (Array.isArray(list) ? list : []).filter((item) => isGpuOverlay(item?.id));
      if (now || !drawn.length || !Number.isFinite(lastTime)) {
        pending = null;
        fade = next.length && !now && Number.isFinite(lastTime) ? { phase: 'in', from: lastTime, start: 0 } : { phase: 'none', from: 0, start: 1 };
        gain = fade.phase === 'in' ? 0 : 1;
        install(next);
        return;
      }
      pending = next;
      if (fade.phase !== 'out') fade = { phase: 'out', from: lastTime, start: gain };
    },

    /** Remove the outgoing versions the scene cannot draw. The pending
     *  versions still follow the controller's current scene plan. */
    drop(ids) {
      const gone = new Set(Array.isArray(ids) ? ids : []);
      if (!drawn.some((item) => gone.has(item.id))) return false;
      install(drawn.filter((item) => !gone.has(item.id)));
      stats.drops += 1;
      return true;
    },

    /** Overlay `id` drawn on a calm scene (`calm` true: no refraction) or
     *  not, at once and without a fade (overlay-controller.js
     *  dropBlendNotAllowed, when the scene changes under the same set).
     *  True: it was drawn and changed. */
    setCalm(id, calm) {
      const on = calm === true;
      const mark = (item) => (item.id === id ? { ...item, calm: on } : item);
      const changed = drawn.some((item) => item.id === id && (item.calm === true) !== on);
      if (changed) drawn = drawn.map(mark);
      if (pending?.some((item) => item.id === id && (item.calm === true) !== on)) pending = pending.map(mark);
      const state = states.get(id);
      if (state) state.layer.refract = refractOf(id, on);
      return changed;
    },

    /** The overlay trip (overlay-trip.js; null: none), read on the next step. */
    setTrip(next) { tripper = next || null; },

    /** One drawn frame at `time` (s, real time), `dt` (s): the fade, then
     *  every phase. `drive` the overlays' drive (overlay-drive.js; not
     *  active: frozen), `depth` drift's depth (how much of the scale shows
     *  without a trip), `quality` the quality drawn. True: something is on. */
    step(time, dt, sources, drive = null, depth = 0, quality = 'medium') {
      if (freed || (!drawn.length && pending === null)) return false;
      lastTime = time;
      if (fade.phase === 'out') {
        const k = (time - fade.from) / OVERLAY_FADE_OUT_S;
        gain = Math.max(0, fade.start * (1 - k));
        if (k >= 1 || time < fade.from) {
          const next = pending || [];
          pending = null;
          fade = next.length ? { phase: 'in', from: time, start: 0 } : { phase: 'none', from: 0, start: 1 };
          gain = next.length ? 0 : 1;
          install(next);
        }
      } else if (fade.phase === 'in') {
        const k = (time - fade.from) / OVERLAY_FADE_IN_S;
        gain = Math.min(1, Math.max(0, k));
        if (k >= 1 || time < fade.from) { fade = { phase: 'none', from: 0, start: 1 }; gain = 1; }
      }
      showGain();
      if (!activeLayers.length) return pending !== null;
      stats.steps += 1;
      const live = drive?.active === true;
      const step = live && dt > 0 && Number.isFinite(dt) ? Math.min(dt, MAX_DT) : 0;
      // The drive's twist moved on this frame (only forward; it wraps at 2 pi).
      const twist = num(drive?.twist, 0);
      let turned = Number.isFinite(lastTwist) ? (twist - lastTwist + TAU) % TAU : 0;
      lastTwist = twist;
      if (!step || turned > 1) turned = 0;
      if (step) {
        const target = unit(num(drive?.punch, 0));
        punch += (target - punch) * (1 - Math.exp(-step / SHADER_OVERLAY_PUNCH_S));
      }
      const energy = unit(num(drive?.energy, 0));
      const amount = tripper ? unit(num(tripper.amount, 0)) : unit(num(depth, 0));
      const detail = OVERLAY_DETAIL[quality] ?? OVERLAY_DETAIL.medium;
      const driveHue = wrapTurn(num(drive?.hue, 0));
      const tripHue = tripper ? wrapTurn(num(tripper.hueOffset, 0)) : 0;
      for (let i = 0; i < activeLayers.length; i += 1) {
        const pass = activeLayers[i];
        const state = states.get(pass.id);
        const ph = pass.phase;
        if (step && state) {
          const sp = state.speed;
          let dx = step * sp * (SHADER_OVERLAY_RATES.turn + SHADER_OVERLAY_RATES.turnEnergy * energy);
          let dz = turned * SHADER_OVERLAY_RATCHET;
          if (state.moire) {
            moireLensStep(dx, dz, state.zAhead, step, moireOut);
            dx = moireOut[0];
            dz = moireOut[1];
            state.zAhead = moireOut[2];
          }
          ph[0] = wrapTurn(ph[0] + dx);
          ph[1] = wrapTurn(ph[1] + step * sp * SHADER_OVERLAY_RATES.counter * (1 + energy));
          ph[2] = wrapTurn(ph[2] + dz);
          state.morph = wrapTurn(state.morph + step * sp * SHADER_OVERLAY_RATES.morph);
          ph[3] = Math.min(0.9999999, 0.5 - 0.5 * Math.cos(TAU * state.morph));
          state.hue = wrapTurn(state.hue + step * SHADER_OVERLAY_RATES.hue);
        }
        const tr = pass.trip;
        tr[0] = wrapTurn((state ? state.hue : 0) + driveHue);
        tr[1] = unit(punch * (0.4 + 0.6 * amount));
        tr[2] = punch;
        tr[3] = detail;
        pass.ovHue = tripHue;
      }
      return true;
    },

    /** Everything let go (the passes go with it). */
    free() {
      pending = null;
      fade = { phase: 'none', from: 0, start: 1 };
      gain = 1;
      install([]);
      lastTime = Number.NaN;
      lastTwist = Number.NaN;
      punch = 0;
    },
    destroy() {
      layer.free();
      tripper = null;
      freed = true;
    },
  };
  return layer;
}
