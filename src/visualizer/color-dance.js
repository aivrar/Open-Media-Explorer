/**
 * Colour dance: a hue phase that turns with the music, for the shaders that
 * read `uniform vec4 u_trip` = (creepPhase, huePhase, beatLevel, warpAmp).
 * Pure maths: no timers, no DOM; the scene renderer steps it once a drawn
 * frame and uploads `uniform` beside u_audio.
 *
 *   huePhase   turns, [0, 1), wrapping. One way only (never back). Driven
 *              continuously by the level, highs and mids, so a dense plateau
 *              (fast double-bass metal, where the kick envelope sits high and
 *              never re-arms) still turns it; plus a small step on each kick
 *              or snare that rises through COLOR_DANCE_KICK_ON (re-armed below
 *              COLOR_DANCE_KICK_OFF), at most COLOR_DANCE_MAX_STEPS_PER_S a
 *              second. A step is not shown at once: it is paid out at the
 *              speed cap, so the phase never turns faster than
 *              COLOR_DANCE_MAX_TURNS_PER_S.
 *   creepPhase unbounded, monotone, smooth: a slow clock for warps.
 *   beatLevel  0..1, a soft envelope of the steps (rise and fall eased).
 *   warpAmp    0..1, how much of the dance shows: eases in with drift's depth
 *              (at most 1) and out to 0 when drift is off. Sinks scale every
 *              change they make by it, so at 0 they are exactly neutral.
 *
 * driftScale <= 0: frozen (phases hold), the amount eases to 0, then the
 * phases go back to 0 (invisible at amount 0), so the uniform is exactly
 * (0, 0, 0, 0). reducedMotion: neutral at once, phases reset.
 * Nothing allocated per frame.
 */

export const COLOR_DANCE_MAX_TURNS_PER_S = 0.14;
export const COLOR_DANCE_MAX_STEPS_PER_S = 3;
export const COLOR_DANCE_KICK_ON = 0.28;
export const COLOR_DANCE_KICK_OFF = 0.14;
/** One beat step, in turns of hue. */
export const COLOR_DANCE_STEP_TURNS = 0.03;
/** Steps waiting to be paid out are held to this many turns. */
export const COLOR_DANCE_MAX_PENDING = 0.09;
/** warpAmp follows its target by at most this a second. */
export const COLOR_DANCE_AMOUNT_RATE = 0.5;

const MAX_DT = 0.25;
const REFRACTORY_S = 1 / COLOR_DANCE_MAX_STEPS_PER_S;
const BEAT_RISE_PER_S = 6;
const BEAT_FALL_S = 0.35;
const clamp01 = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0

export function createColorDance() {
  const uniform = new Float32Array(4);
  const v = {
    creep: 0, hue: 0, beat: 0, beatTarget: 0, amount: 0, pending: 0, cooldown: 0, kickArmed: true, snareArmed: true, steps: 0,
  };

  function publish() {
    uniform[0] = v.creep;
    uniform[1] = v.hue;
    uniform[2] = v.beat;
    uniform[3] = v.amount;
    return uniform;
  }

  function reset() {
    Object.assign(v, {
      creep: 0, hue: 0, beat: 0, beatTarget: 0, amount: 0, pending: 0, cooldown: 0, kickArmed: true, snareArmed: true,
    });
    return publish();
  }

  /**
   * One drawn frame. dt 0 (a redraw, a still picture): nothing moves.
   * Returns `uniform` (the same Float32Array every time).
   */
  function step({
    dt = 0, driftScale = 0, reducedMotion = false, level = 0, highs = 0, mids = 0, bass = 0, kick = 0, snare = 0,
  } = {}) {
    if (reducedMotion === true) return reset();
    const frame = Number.isFinite(dt) && dt > 0 ? Math.min(dt, MAX_DT) : 0;
    if (!frame) return publish();
    const active = driftScale > 0;
    const depth = active ? Math.min(1, driftScale) : 0;
    v.amount += Math.max(-COLOR_DANCE_AMOUNT_RATE * frame, Math.min(COLOR_DANCE_AMOUNT_RATE * frame, depth - v.amount));
    v.cooldown = Math.max(0, v.cooldown - frame);
    const k = clamp01(Number(kick));
    const s = clamp01(Number(snare));
    if (k < COLOR_DANCE_KICK_OFF) v.kickArmed = true;
    if (s < COLOR_DANCE_KICK_OFF) v.snareArmed = true;
    if (active) {
      const kickEdge = v.kickArmed && k >= COLOR_DANCE_KICK_ON;
      const snareEdge = v.snareArmed && s >= COLOR_DANCE_KICK_ON;
      if (kickEdge) v.kickArmed = false;
      if (snareEdge) v.snareArmed = false;
      if ((kickEdge || snareEdge) && v.cooldown === 0) {
        v.cooldown = REFRACTORY_S;
        v.pending = Math.min(COLOR_DANCE_MAX_PENDING, v.pending + COLOR_DANCE_STEP_TURNS * depth);
        v.beatTarget = 1;
        v.steps += 1;
      }
      // The plateau drive: loud, bright, busy music turns it on its own.
      const drive = depth * (0.012 + 0.05 * clamp01(level) + 0.035 * clamp01(highs) + 0.025 * clamp01(mids));
      const most = COLOR_DANCE_MAX_TURNS_PER_S * frame;
      const flow = Math.min(drive * frame, most);
      const paid = Math.min(v.pending, most - flow);
      v.pending -= paid;
      v.hue = (v.hue + flow + paid) % 1;
      v.creep += frame * depth * (0.05 + 0.2 * clamp01(level) + 0.12 * clamp01(bass) + 0.08 * clamp01(highs)) + paid;
    } else {
      v.pending = 0;
      v.beatTarget = 0;
    }
    // The beat envelope: eased up, then let go.
    if (v.beat < v.beatTarget) v.beat = Math.min(v.beatTarget, v.beat + BEAT_RISE_PER_S * frame);
    if (v.beat >= v.beatTarget) v.beatTarget = 0;
    v.beat *= v.beatTarget > 0 ? 1 : Math.exp(-frame / BEAT_FALL_S);
    if (!(v.amount > 0)) v.beat = 0;
    if (!active && v.amount <= 0) { v.hue = 0; v.creep = 0; v.beat = 0; }
    return publish();
  }

  return {
    step,
    reset,
    uniform,
    get huePhase() { return v.hue; },
    get creepPhase() { return v.creep; },
    get beatLevel() { return v.beat; },
    get warpAmp() { return v.amount; },
    /** Beat steps taken so far (for tests and diagnostics). */
    get steps() { return v.steps; },
  };
}
