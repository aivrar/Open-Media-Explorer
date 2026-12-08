/**
 * The overlays' drive: a gentle, continuous push from the music between the
 * grid's hits (overlay-sync.js), stepped once per drawn frame from the flash
 * limiter's output (`sources`: kick, bass, mid, high, and energy or, as the
 * limiter gives it, level: driveEnergyOf) and handed to
 * the overlays as env.drive (overlay-layer.js render). Pure maths, one
 * reused result object, nothing made per frame.
 *
 *   twist   an angle (radians, wrapped to 0..2 pi) that only moves forward:
 *           a kick rising to DRIVE_KICK_ON (re-armed below DRIVE_KICK_OFF,
 *           after DRIVE_KICK_REFRACTORY_S) adds DRIVE_TWIST_STEP to where it
 *           is going, and dense loud music (trip-motion.js plateauOf) adds
 *           up to DRIVE_TWIST_FLOW a second, so a kick held high (fast double
 *           bass, which never re-arms) still drives it; it gets there at most
 *           DRIVE_TWIST_RATE a second (slewed: never a jump)
 *   phase   turns (0..1), only forward, DRIVE_PHASE_BASE a second plus up to
 *           DRIVE_PHASE_GAIN with the drive (smoothed)
 *   hue     turns (0..1), only forward, at most DRIVE_HUE_MAX turns a second
 *           (a hue turn keeps the light: luminance-neutral where used); kicks
 *           add DRIVE_HUE_STEP to where it is going
 *   punch   0..1, the kick and bass as a smooth envelope (rising at most
 *           DRIVE_PUNCH_RISE a second, falling with DRIVE_PUNCH_DECAY_S), with
 *           the plateau as a floor: a soft scale or bloom between hits
 *   energy  0..1, the energy smoothed
 *   active  the music drives it now
 *
 * Not active (silence, paused) or no time passing: twist, phase and hue stay
 * where they are (what was still to come is dropped), punch and energy fade.
 * Nothing here fires a hit: no flash is charged.
 */

import { TRIP_KICK_OFF, TRIP_KICK_ON, TRIP_KICK_REFRACTORY_S, plateauOf } from './trip-motion.js';

export const DRIVE_KICK_ON = TRIP_KICK_ON;
export const DRIVE_KICK_OFF = TRIP_KICK_OFF;
export const DRIVE_KICK_REFRACTORY_S = TRIP_KICK_REFRACTORY_S;
export const DRIVE_TWIST_STEP = 0.14;
export const DRIVE_TWIST_FLOW = 0.3;
export const DRIVE_TWIST_RATE = 0.7;
export const DRIVE_PHASE_BASE = 0.02;
export const DRIVE_PHASE_GAIN = 0.1;
export const DRIVE_HUE_BASE = 0.01;
export const DRIVE_HUE_STEP = 0.025;
export const DRIVE_HUE_FLOW = 0.05;
export const DRIVE_HUE_MAX = 0.14;
export const DRIVE_PUNCH_RISE = 4;
export const DRIVE_PUNCH_DECAY_S = 0.35;
export const DRIVE_PLATEAU_PUNCH = 0.45;
/** At most this many kick steps still to come. */
export const DRIVE_AHEAD_MAX = 3;
/** Longest step taken at once (a stalled frame does not leap). */
export const DRIVE_MAX_DT = 0.1;
const TAU = Math.PI * 2;
const SMOOTH_S = 0.4;

const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0
const num = (sources, name) => unit(Number(sources?.[name]));
/** The loudness the drive follows: `energy` when the caller gives one (a
 *  finite number), else `level`, which is what the flash limiter's output
 *  (reactor.js state.sources) carries: it has no `energy` of its own. */
export function driveEnergyOf(sources) {
  const energy = sources?.energy;
  return typeof energy === 'number' && Number.isFinite(energy) ? unit(energy) : num(sources, 'level');
}

/** A fresh drive at rest. */
export function createOverlayDrive() {
  const out = {
    twist: 0, phase: 0, hue: 0, punch: 0, energy: 0, active: false,
  };
  let twistAhead = 0; // radians still to come
  let hueAhead = 0; // turns still to come
  let armed = true;
  let sinceKick = Number.POSITIVE_INFINITY;
  let drive = 0; // plateau or energy, smoothed (0..1)

  function fade(dt) {
    const k = Math.exp(-dt / DRIVE_PUNCH_DECAY_S);
    out.punch *= k;
    out.energy *= k;
    drive *= k;
    if (out.punch < 1e-4) out.punch = 0;
    if (out.energy < 1e-4) out.energy = 0;
    if (drive < 1e-4) drive = 0;
  }

  return {
    get value() { return out; },
    /** One drawn frame: `sources` the limiter's output, `dt` seconds since
     *  the last, `active` the music drives it (default: true). */
    step(sources, dt, active = true) {
      const step = dt > 0 && Number.isFinite(dt) ? Math.min(dt, DRIVE_MAX_DT) : 0;
      out.active = Boolean(active) && step > 0;
      if (!step) return out;
      if (!out.active) {
        twistAhead = 0;
        hueAhead = 0;
        armed = true;
        fade(step);
        return out;
      }
      const kick = num(sources, 'kick');
      const bass = num(sources, 'bass');
      const energy = driveEnergyOf(sources);
      const plateau = plateauOf(energy, num(sources, 'high'), bass);
      const ease = 1 - Math.exp(-step / SMOOTH_S);
      out.energy += (energy - out.energy) * ease;
      drive += (Math.max(plateau, out.energy) - drive) * ease;
      // The kick's ratchet.
      sinceKick += step;
      if (armed && kick >= DRIVE_KICK_ON && sinceKick >= DRIVE_KICK_REFRACTORY_S) {
        armed = false;
        sinceKick = 0;
        twistAhead += DRIVE_TWIST_STEP;
        hueAhead += DRIVE_HUE_STEP;
      } else if (!armed && kick < DRIVE_KICK_OFF) armed = true;
      // The plateau's flow.
      // (What is still to come is capped: no backlog builds up in a long,
      // dense song, so the next kick still shows.)
      twistAhead = Math.min(DRIVE_AHEAD_MAX * DRIVE_TWIST_STEP, twistAhead + plateau * DRIVE_TWIST_FLOW * step);
      hueAhead = Math.min(DRIVE_AHEAD_MAX * DRIVE_HUE_STEP, hueAhead + (DRIVE_HUE_BASE + DRIVE_HUE_FLOW * drive) * step);
      // Slewed, one way.
      const turn = Math.min(twistAhead, DRIVE_TWIST_RATE * step);
      twistAhead -= turn;
      out.twist = (out.twist + turn) % TAU;
      const hue = Math.min(hueAhead, DRIVE_HUE_MAX * step);
      hueAhead -= hue;
      out.hue = (out.hue + hue) % 1;
      out.phase = (out.phase + (DRIVE_PHASE_BASE + DRIVE_PHASE_GAIN * drive) * step) % 1;
      // The punch: up at most DRIVE_PUNCH_RISE a second, down smoothly.
      const want = Math.max(kick, 0.8 * bass, DRIVE_PLATEAU_PUNCH * plateau);
      if (want > out.punch) out.punch = Math.min(want, out.punch + DRIVE_PUNCH_RISE * step);
      else out.punch = Math.max(want, out.punch * Math.exp(-step / DRIVE_PUNCH_DECAY_S));
      out.punch = unit(out.punch);
      return out;
    },
    reset() {
      out.twist = 0; out.phase = 0; out.hue = 0; out.punch = 0; out.energy = 0; out.active = false;
      twistAhead = 0; hueAhead = 0; armed = true; sinceKick = Number.POSITIVE_INFINITY; drive = 0;
    },
  };
}
