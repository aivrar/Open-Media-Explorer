/**
 * The post effects' drive: what their param links read (fx-shuffle.js
 * links, pushed by reactor.js applyLinks in fx-chain.js), made from the
 * limiter's output so a link keeps moving with the music instead of
 * blipping for one frame on a kick or sitting still on a held one.
 *
 *   - Carry: kick and bass rise with the limiter's value (no faster: it is
 *     already limited) and fall gently (FX_DRIVE_CARRY_S), so a kick reads as
 *     a short swell rather than a one frame blip.
 *   - Punch: the overlays' drive (overlay-drive.js: the same kick ratchet,
 *     refractory and plateau as trip-motion.js) is the floor of the carried
 *     kick (FX_DRIVE_PUNCH_SHARE of its punch), so dense music keeps it up.
 *   - Plateau sway: dense loud music (trip-motion.js plateauOf: thrash,
 *     double bass) holds kick and bass high, where the limiter keeps them
 *     flat. They then sway by up to FX_DRIVE_SWAY of their value on a phase
 *     that only moves forward (FX_DRIVE_SWAY_HZ), so a link never freezes.
 *   - Every other source (snare, hat, mid, high, level, swell...) passes
 *     through as the limiter gives it.
 *
 * Links never move a param whose change is a change of light (reactor.js
 * link rule), and nothing here fires a hit: no flash is charged.
 *
 * createFxMotion: this drive and the tempo clock (fx-clock.js), stepped
 * together once per drawn frame while the effects stage is active.
 */

import { createOverlayDrive } from './overlay-drive.js';
import { plateauOf } from './trip-motion.js';
import { createFxClock } from './fx-clock.js';
import { createFxTrip } from './fx-trip.js';

export const FX_DRIVE_CARRY_S = 0.22;
export const FX_DRIVE_PUNCH_SHARE = 0.6;
export const FX_DRIVE_SWAY = 0.35;
/** Sway turns a second: at the plateau's edge, at its full. */
export const FX_DRIVE_SWAY_HZ = Object.freeze([0.45, 0.9]);
/** The sources carried and swayed; bass half a turn after the kick. */
export const FX_DRIVE_CARRIED = Object.freeze(['kick', 'bass']);
export const FX_DRIVE_MAX_DT = 0.1;
const SMOOTH_S = 0.4;
const TAU = Math.PI * 2;

const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0

/** A drive at rest. */
export function createFxDrive() {
  const drive = createOverlayDrive();
  const sources = {}; // what the links read: one object, filled each frame
  const carry = { kick: 0, bass: 0 };
  const state = { plateau: 0, sway: 0, active: false };
  let given = false;

  return {
    /** What the links read now (null: no sources yet). */
    get sources() { return given ? sources : null; },
    get value() { return state; },
    /** The overlays' drive under it (punch, energy...). */
    get drive() { return drive.value; },
    /** One drawn frame: `input` the limiter's output, `dt` seconds since the
     *  last (0: drawn again: nothing moves), `active` the music drives it. */
    step(input, dt, active = true) {
      const step = dt > 0 && Number.isFinite(dt) ? Math.min(dt, FX_DRIVE_MAX_DT) : 0;
      const punch = drive.step(input, step, active).punch;
      if (!input) { given = false; state.active = false; return null; }
      for (const key in sources) if (!(key in input)) delete sources[key]; // (the same keys each frame: none)
      for (const key in input) sources[key] = input[key];
      given = true;
      state.active = Boolean(active) && step > 0;
      if (step > 0) {
        const level = Math.max(unit(Number(input.level)), unit(Number(input.energy)));
        const target = state.active ? plateauOf(level, unit(Number(input.high)), unit(Number(input.bass))) : 0;
        state.plateau += (target - state.plateau) * (1 - Math.exp(-step / SMOOTH_S));
        if (state.plateau < 1e-6) state.plateau = 0;
        if (state.active) {
          const [lo, hi] = FX_DRIVE_SWAY_HZ;
          state.sway = (state.sway + (lo + (hi - lo) * state.plateau) * step) % 1;
        }
        const fall = Math.exp(-step / FX_DRIVE_CARRY_S);
        for (const name of FX_DRIVE_CARRIED) {
          const raw = unit(Number(input[name]));
          carry[name] = raw >= carry[name] ? raw : Math.max(raw, carry[name] * fall);
        }
        carry.kick = Math.max(carry.kick, FX_DRIVE_PUNCH_SHARE * punch);
      }
      for (let index = 0; index < FX_DRIVE_CARRIED.length; index += 1) {
        const name = FX_DRIVE_CARRIED[index];
        const wave = 0.5 - 0.5 * Math.cos(TAU * (state.sway + 0.5 * index));
        sources[name] = carry[name] * (1 - FX_DRIVE_SWAY * state.plateau * wave);
      }
      return sources;
    },
    reset() {
      drive.reset();
      carry.kick = 0; carry.bass = 0;
      state.plateau = 0; state.sway = 0; state.active = false;
      given = false;
    },
  };
}

/**
 * The tempo clock, the drive and the effects' trip (fx-trip.js) together,
 * as the tab steps them: once per drawn frame, only while the effects stage
 * draws (nothing while effects are off). Returns { time, sources, trip }:
 * the tempo's u_time, what links read and the trip (fx-chain.js setDrive).
 * The trip moves only while the music drives it (frozen in silence or on a
 * still picture), on slow drift's clock and depth (state.drift).
 */
export function createFxMotion() {
  const clock = createFxClock();
  const drive = createFxDrive();
  const trip = createFxTrip();
  const out = { time: Number.NaN, sources: null, trip };
  return {
    clock,
    drive,
    trip,
    /** `state` the loop's, `fresh` a new frame (not one drawn again),
     *  `music` the musical clock (reactor.js music(), or null). */
    step(state, fresh, music) {
      const dt = fresh ? Number(state?.dt) || 0 : 0;
      const active = Boolean(state?.live) && !state?.still;
      out.time = clock.step(dt, music, state?.sources, active, Number(state?.time) || 0).time;
      out.sources = drive.step(state?.sources || null, dt, active);
      trip.step(state?.drift?.bars, active ? dt : 0, state?.sources, Number(state?.drift?.scale) || 0);
      return out;
    },
    reset() { clock.reset(); drive.reset(); trip.reset(); out.time = Number.NaN; out.sources = null; },
  };
}
