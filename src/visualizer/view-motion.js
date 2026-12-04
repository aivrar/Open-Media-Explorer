/**
 * View motion: a slow steer of the whole picture on top of a scene, locked
 * to the drift clock's bars (drift.js) and scaled by its depth, so it comes
 * and goes with slow drift and never runs on its own.
 *
 *   rotation  a sway of two incommensurate waves (7 and 13 bars), a small
 *             ratchet the kicks wind on (slew-limited, so a kick never
 *             jolts the picture) and a direction that flips at a phrase
 *             (eased through zero over a few seconds). Held inside
 *             VIEW_ROTATION_MAX radians each way, so a wide picture never
 *             shows its corners skewed.
 *   zoomMul   a gentle breath of the view zoom, 1 +- VIEW_BREATH (11 bars).
 *   mouse     a Lissajous wander of u_mouse (9 and 14 bars) inside
 *             VIEW_MOUSE_RANGE, for the scenes that read it.
 *
 * The drift clock wraps every 32 bars; the waves here follow their own
 * unwrapped count of bars, so none of them jumps at the wrap and the whole
 * does not repeat. At a depth of 0 (drift off) or with reduced motion every
 * output is neutral: rotation 0, zoomMul 1, mouse [0.5, 0.5]. Between, the
 * waves scale with the depth (up to 1), so drift fading in or out eases the
 * motion in or out with it.
 *
 * Nothing allocated per frame: step() fills in and returns one object.
 */

import { seededRandom } from './shuffle.js';
import { driftBarDelta } from './drift.js';

export const VIEW_ROTATION_MAX = 0.22;
export const VIEW_SWAY = 0.15;
export const VIEW_RATCHET_MAX = 0.07;
export const VIEW_BREATH = 0.045;
export const VIEW_ZOOM_RANGE = Object.freeze([0.95, 1.06]);
export const VIEW_MOUSE_RANGE = Object.freeze([0.22, 0.78]);
/** Wave periods, in bars. */
export const VIEW_PERIODS = Object.freeze({
  swayA: 7, swayB: 13, breath: 11, mouseX: 9, mouseY: 14,
});
/** Each kick winds the ratchet on by this much (radians at a kick of 1;
 *  the flash limiter's kicks reach 0.6 at most). */
export const VIEW_KICK_STEP = 0.04;
/** The ratchet turns by at most this many radians a second. */
export const VIEW_RATCHET_RATE = 0.11;
/** The ratchet's wind-up lets go with this time constant (s). */
export const VIEW_RATCHET_RELEASE_S = 24;
/** A flip of direction takes this long (s). */
export const VIEW_FLIP_S = 4;
/** A kick counts when its envelope rises through this (the flash limiter
 *  caps kicks at 0.6, so it must sit well under that)... */
export const VIEW_KICK_THRESHOLD = 0.28;
/** ...and counts again only once it has fallen below this. */
export const VIEW_KICK_REARM = 0.14;

const TAU = Math.PI * 2;
const clamp = (value, lo, hi) => (value < lo ? lo : (value > hi ? hi : value));
const MOUSE_SWING = (VIEW_MOUSE_RANGE[1] - VIEW_MOUSE_RANGE[0]) / 2;

/** A number from a string (FNV-1a). */
function textSeed(text) {
  let hash = 0x811c9dc5;
  const value = String(text);
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * @param {object} [options]
 * @param {number} [options.seed]  phases of the waves (with the scene's id)
 */
export function createViewMotion({ seed = 0 } = {}) {
  const phase = {
    swayA: 0, swayB: 0, breath: 0, mouseX: 0, mouseY: 0,
  };
  const v = {
    travel: 0, // unwrapped bars
    lastBars: Number.NaN,
    dir: 1,
    dirTarget: 1,
    ratchet: 0,
    ratchetTarget: 0,
    kickHigh: false,
    sceneId: '',
  };
  const mouse = [0.5, 0.5];
  const out = { rotation: 0, zoomMul: 1, mouse };

  function seedPhases(sceneId, given) {
    const random = seededRandom((textSeed(sceneId) ^ (Number(given) >>> 0)) >>> 0 || 1);
    for (const key of Object.keys(phase)) phase[key] = random();
    // Half the visits start turning the other way.
    v.dirTarget = random() < 0.5 ? -1 : 1;
    v.dir = v.dirTarget;
  }
  seedPhases('', seed);

  function neutral() {
    out.rotation = 0;
    out.zoomMul = 1;
    mouse[0] = 0.5;
    mouse[1] = 0.5;
    return out;
  }

  const motion = {
    /** A new scene: fresh phases and direction, the ratchet let go. The
     *  bar count goes on (the waves stay continuous in time). */
    setScene(sceneId, { seed: given = seed } = {}) {
      v.sceneId = String(sceneId || '');
      v.ratchet = 0;
      v.ratchetTarget = 0;
      v.kickHigh = false;
      seedPhases(v.sceneId, given);
    },
    /** Turn the other way from now (eased over VIEW_FLIP_S). */
    flipDirection() { v.dirTarget = -v.dirTarget; },
    /** Wind the ratchet on by `amount` radians (slew-limited as a kick). */
    nudge(amount) {
      if (!Number.isFinite(amount)) return;
      v.ratchetTarget = clamp(v.ratchetTarget + amount, -VIEW_RATCHET_MAX, VIEW_RATCHET_MAX);
    },
    /**
     * One frame. Returns { rotation, zoomMul, mouse: [x, y] } (the same
     * object every time).
     * @param {object} frame
     *   bars          the drift clock (wraps at 32)
     *   dt            seconds since the last frame (0: a redraw, nothing moves)
     *   driftScale    drift's depth (0: neutral)
     *   reducedMotion true: neutral
     *   kick          the kick envelope 0..1
     *   phraseCrossed true on the frame a phrase begins: the direction flips
     *   sceneId       a different id than last time re-seeds (setScene)
     */
    step({
      bars = 0, dt = 0, driftScale = 0, reducedMotion = false, kick = 0, phraseCrossed = false, sceneId = '',
    } = {}) {
      if (sceneId && sceneId !== v.sceneId) motion.setScene(sceneId);
      const delta = driftBarDelta(bars, v.lastBars, dt);
      v.lastBars = bars;
      if (!(driftScale > 0) || reducedMotion === true) return neutral();
      v.travel += delta;
      if (Number.isFinite(bars) && dt > 0 && dt <= 1) {
        if (phraseCrossed) motion.flipDirection();
        const flip = (2 * dt) / VIEW_FLIP_S;
        v.dir += clamp(v.dirTarget - v.dir, -flip, flip);
        if (kick < VIEW_KICK_REARM) v.kickHigh = false;
        else if (kick >= VIEW_KICK_THRESHOLD && !v.kickHigh) {
          v.kickHigh = true;
          motion.nudge(VIEW_KICK_STEP * clamp(kick, 0, 1) * v.dirTarget);
        }
        v.ratchetTarget *= Math.exp(-dt / VIEW_RATCHET_RELEASE_S);
        const most = VIEW_RATCHET_RATE * dt;
        v.ratchet += clamp(v.ratchetTarget - v.ratchet, -most, most);
      }
      const depth = driftScale < 1 ? driftScale : 1;
      const t = v.travel;
      const sway = 0.62 * Math.sin(TAU * (t / VIEW_PERIODS.swayA + phase.swayA))
        + 0.38 * Math.sin(TAU * (t / VIEW_PERIODS.swayB + phase.swayB));
      out.rotation = clamp(depth * (VIEW_SWAY * sway * v.dir + v.ratchet), -VIEW_ROTATION_MAX, VIEW_ROTATION_MAX);
      out.zoomMul = clamp(1 + depth * VIEW_BREATH * Math.sin(TAU * (t / VIEW_PERIODS.breath + phase.breath)), VIEW_ZOOM_RANGE[0], VIEW_ZOOM_RANGE[1]);
      mouse[0] = clamp(0.5 + depth * MOUSE_SWING * Math.sin(TAU * (t / VIEW_PERIODS.mouseX + phase.mouseX)), VIEW_MOUSE_RANGE[0], VIEW_MOUSE_RANGE[1]);
      mouse[1] = clamp(0.5 + depth * MOUSE_SWING * Math.sin(TAU * (t / VIEW_PERIODS.mouseY + phase.mouseY)), VIEW_MOUSE_RANGE[0], VIEW_MOUSE_RANGE[1]);
      return out;
    },
    /** The last output (neutral before the first step). */
    get current() { return out; },
  };
  return motion;
}
