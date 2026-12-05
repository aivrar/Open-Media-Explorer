/**
 * The post effects' tempo clock: the time smooth effect passes are given as
 * u_time, so their own motion (waves, swirls, drifting light) runs with the
 * song's tempo and its sustained energy, without touching any vendor shader.
 *
 *   - It is integrated, never computed from the tempo: each frame adds
 *     dt x rate, so a new BPM changes how fast it runs from now on and never
 *     where it is (no phase jump). The rate itself eases to a new tempo over
 *     FX_CLOCK_EASE_S, so it does not jump either.
 *   - rate = tempo x (1 + boost):
 *       tempo  bpm / FX_CLOCK_REFERENCE_BPM, kept to FX_CLOCK_TEMPO_MIN..MAX,
 *              while the tempo is live; 1 while it is searching or silent
 *       boost  0..FX_CLOCK_PLATEAU_MAX from dense loud music (trip-motion.js
 *              plateauOf: thrash, double bass), smoothed
 *   - Silence, a pause or a frame drawn again (dt 0, or not active): it stays
 *     where it is.
 *
 * Flash safety: passes whose time is stepped (noise re-rolled, lines
 * re-drawn, a flicker: floor(u_time x n) in their shaders) are listed in
 * FX_STEPPED_TIME_IDS and keep the loop's unscaled time, so a fast song never
 * raises how often they change (fxPassTime).
 *
 * Pure maths, one result object, nothing made per frame.
 */

import { plateauOf } from './trip-motion.js';

export const FX_CLOCK_REFERENCE_BPM = 120;
export const FX_CLOCK_TEMPO_MIN = 0.65;
export const FX_CLOCK_TEMPO_MAX = 1.55;
export const FX_CLOCK_PLATEAU_MAX = 0.35;
/** The rate reaches about 63% of a new target in this many seconds. */
export const FX_CLOCK_EASE_S = 0.6;
/** Longest step taken at once (a stalled frame does not leap). */
export const FX_CLOCK_MAX_DT = 0.1;
/** Effect passes on the loop's own time: stepped noise or flicker in their
 *  shaders (glitch blocks, grain, vision static, datamosh blocks, the CRT's
 *  flicker). Never sped up by the tempo. */
export const FX_STEPPED_TIME_IDS = Object.freeze(new Set(['glitch', 'grain', 'vision', 'datamosh', 'crt']));

const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0

/** The tempo's share of the rate: `music` the musical clock (reactor.js
 *  music(): bpm, live, clockState); 1 when no tempo is known. */
export function fxTempoFactor(music) {
  const bpm = Number(music?.bpm);
  if (!music || music.live === false || music.clockState === 'searching' || !(bpm > 0) || !Number.isFinite(bpm)) return 1;
  const factor = bpm / FX_CLOCK_REFERENCE_BPM;
  return factor < FX_CLOCK_TEMPO_MIN ? FX_CLOCK_TEMPO_MIN : (factor > FX_CLOCK_TEMPO_MAX ? FX_CLOCK_TEMPO_MAX : factor);
}

/** The plateau's boost target (0..FX_CLOCK_PLATEAU_MAX) from the limiter's
 *  output. */
export function fxPlateauBoost(sources) {
  if (!sources) return 0;
  const level = Math.max(unit(Number(sources.level)), unit(Number(sources.energy)));
  return FX_CLOCK_PLATEAU_MAX * plateauOf(level, unit(Number(sources.high)), unit(Number(sources.bass)));
}

/** u_time for effect pass `id`: the loop's `base` time for a stepped pass
 *  (FX_STEPPED_TIME_IDS) or with no tempo clock (NaN), else the tempo's. */
export function fxPassTime(id, base, tempo) {
  return FX_STEPPED_TIME_IDS.has(id) || !Number.isFinite(tempo) ? base : tempo;
}

/** A tempo clock at rest. */
export function createFxClock() {
  const out = {
    time: Number.NaN, rate: 1, tempo: 1, boost: 0, active: false,
  };
  let boost = 0;
  return {
    get value() { return out; },
    get time() { return out.time; },
    /**
     * One drawn frame: `dt` seconds since the last (0: drawn again),
     * `music` the musical clock, `sources` the limiter's output, `active`
     * the music drives the picture now, `base` the loop's time (where the
     * clock starts on its first frame, so nothing jumps when effects come on).
     */
    step(dt, music, sources, active = true, base = 0) {
      if (!Number.isFinite(out.time)) out.time = Number.isFinite(Number(base)) ? Number(base) : 0;
      const step = dt > 0 && Number.isFinite(dt) ? Math.min(dt, FX_CLOCK_MAX_DT) : 0;
      out.active = Boolean(active) && step > 0;
      if (!out.active) return out;
      const ease = 1 - Math.exp(-step / FX_CLOCK_EASE_S);
      out.tempo += (fxTempoFactor(music) - out.tempo) * ease;
      boost += (fxPlateauBoost(sources) - boost) * ease;
      out.boost = boost;
      out.rate = out.tempo * (1 + boost);
      out.time += out.rate * step;
      return out;
    },
    /** Back to rest; the next step starts from its `base`. */
    reset() {
      out.time = Number.NaN; out.rate = 1; out.tempo = 1; out.boost = 0; out.active = false;
      boost = 0;
    },
  };
}
