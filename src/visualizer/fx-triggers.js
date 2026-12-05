/**
 * Trigger firing and frame steps of the post effects stage (moved out of
 * fx-chain.js). Trigger passes (shockwave, datamosh) get u_age, the seconds
 * since they last fired: on the beat or the bar, or every `interval`
 * seconds. Every firing is charged to the flash limiter's one rolling second
 * (`charge`, or the arbiter shared with the trigger overlays: a hit of both
 * on the same frame is one charge); with no room it does not fire. All
 * trigger passes together also fire at most once every FX_TRIGGER_GAP_S. A
 * pass starts spent (TRIGGER_IDLE_AGE) whenever it first draws. Its names are
 * exported by fx-chain.js as before.
 *
 * The beat: with the musical clock live (`music`), the overlays' grid
 * (overlay-sync.js): downbeat-aligned, every `divider` beats, the divider a
 * power of two keeping it to at most one a second (60 BPM and below: every
 * beat; up to 120: every 2nd; up to 240: every 4th; coming down, finer again
 * only below the hysteresis); the bar is never finer than 4. Faster than one
 * a second would not fit the trigger share of the flash budget (1 a second),
 * so 121 BPM is every 4th beat, not every 2nd. Without it (searching,
 * silence, a still picture) the limited beat clock (state.beat.clock).
 * Deferred, not dropped: a firing held by the gap or refused by the budget
 * keeps trying on the next frames while it is still within
 * FX_TRIGGER_DEFER_BEATS of its beat, then waits for the next one.
 */

import { FX_SYNC } from './fx-catalog.js';
import { FLASH_LIMITS } from './flash-limiter.js';
import { OVERLAY_SYNC_WINDOW, overlayBeatPhase, overlaySyncDivider } from './overlay-sync.js';

/** Trigger passes together fire at most once in this many seconds: the
 *  flash limiter's clock reserve (1 of its 3 pulses a second), kept free for
 *  them while one draws (usesClock). What keeps the total is the charge. */
export const FX_TRIGGER_GAP_S = 1 / FLASH_LIMITS.clockReserve;
/** u_age of a trigger pass that has not fired (s): its ring or smear long
 *  gone, nothing shows. */
export const TRIGGER_IDLE_AGE = 30;
/** A held or refused firing keeps trying until this far into its beat (or
 *  its beat clock cycle), in beats. */
export const FX_TRIGGER_DEFER_BEATS = OVERLAY_SYNC_WINDOW;
/** u_fstep for a frame of `dt` seconds: the frame's length in 60 fps frames
 *  (Psychedelia's post-process.js apply(): 1 at 60 fps, 2 at 30, 4 at 15),
 *  kept to 0.25..4; 1 when dt is unknown (the loop's first frame gives 0:
 *  a draw with no time passed at all is a redraw, told apart by finish()
 *  from its time, which moves nothing). Feedback passes scale their per
 *  frame change by it, so trails, echoes, scans and smears run the same at
 *  any frame rate the tab picks. */
export function fxFrameStep(dt) {
  const value = Number(dt);
  if (!(value > 0) || !Number.isFinite(value)) return 1;
  const step = value * 60;
  return step < 0.25 ? 0.25 : (step > 4 ? 4 : step);
}

/** The trigger period in beats for a sync choice (0: free running). */
function syncBeats(sync) {
  const value = Math.round(Number(sync) || 0);
  if (value === FX_SYNC.beat) return 1;
  if (value === FX_SYNC.bar) return 4;
  return 0;
}

/**
 * The chain's frame clock and trigger firing, shared by every trigger pass
 * (wall-clock seconds). `charge`: asks the flash budget for a firing (null:
 * no budget); `arbiter`: overlay-sync.js createFlashArbiter, shared with the
 * trigger overlays (used on live frames instead of `charge`); `music`: the
 * musical clock (reactor.js music(); null: the beat clock only); `stats`:
 * the chain's (redraws, triggers, triggersHeld, triggersRefused,
 * triggersShared).
 */
export function createFxTriggers({
  charge = null, stats, arbiter = null, music = null,
}) {
  let wall = 0;
  let lastTime = Number.NaN;
  let fresh = false;
  let lastStep = 1; // u_fstep of the frame drawn at lastTime
  let frame = 0;
  let firedWall = Number.NEGATIVE_INFINITY;
  let firedFrame = -1;
  let divider = 0; // the grid's (overlay-sync.js overlaySyncDivider), held
  const at = {};

  /** A trigger pass may fire now for its beat `key` (true), sharing one
   *  firing per frame and at most one every FX_TRIGGER_GAP_S whatever its
   *  sync. A beat held or refused is counted once, however often it tries
   *  again (pass.tried). `live`: a live frame (the arbiter decides). */
  function mayFire(pass, key, live) {
    if (firedFrame === frame) return true;
    const again = pass.tried === key;
    pass.tried = key;
    if (wall - firedWall < FX_TRIGGER_GAP_S - 1e-9) { if (!again) stats.triggersHeld += 1; return false; }
    // The flash budget's rolling second, shared with the envelope pulses,
    // the scene's clock wraps and scene changes: no room, no firing. A trigger
    // overlay admitted on this same frame shares its charge.
    const result = arbiter && live ? arbiter.admit() : (!charge || charge() ? 'admitted' : '');
    if (!result) { if (!again) stats.triggersRefused += 1; return false; }
    if (result === 'shared') stats.triggersShared = (stats.triggersShared || 0) + 1;
    pass.tried = null;
    firedWall = wall;
    firedFrame = frame;
    stats.triggers += 1;
    return true;
  }

  /** The grid now (fills `at`; the divider kept), or null: no live tempo. */
  function grid(state) {
    const m = music && state.live !== false ? music() : null;
    const next = m && m.live !== false && m.clockState !== 'searching' ? overlaySyncDivider(m.bpm, divider) : 0;
    if (!next || !overlayBeatPhase(m, at)) { divider = 0; return null; }
    divider = next;
    return at;
  }

  return {
    /** u_fstep of the frame drawn last (fxFrameStep). */
    get step() { return lastStep; },
    /** The wall clock for trigger firing, once per frame (a frame drawn
     *  twice under a cross-fade moves it once). True when the frame is
     *  drawn already at this time: the same frame again, history kept. */
    advance(state) {
      const time = Number.isFinite(state?.time) ? state.time : 0;
      const repeat = time === lastTime;
      fresh = !repeat && !state?.still;
      if (!repeat) {
        lastTime = time;
        frame += 1;
        const dt = Number(state?.dt);
        wall += fresh && Number.isFinite(dt) && dt > 0 ? dt : 0;
        lastStep = fxFrameStep(dt);
      } else stats.redraws += 1;
      return repeat;
    },
    /** u_age of a trigger pass this frame: the seconds since it last fired, on
     *  the grid's (or the limited beat clock's) beat or bar, or every `interval` seconds when
     *  free running; either way only through mayFire(). A pass starts spent
     *  (age TRIGGER_IDLE_AGE: nothing shows) whenever it first draws. */
    age(pass, state) {
      const time = Number.isFinite(state.time) ? state.time : 0;
      if (!fresh) {
        return pass.beat === null ? TRIGGER_IDLE_AGE : Math.max(0, Math.min(TRIGGER_IDLE_AGE, time - pass.firedAt));
      }
      const period = syncBeats(pass.values.sync);
      const clock = Number(state.beat?.clock);
      const live = state.live !== false;
      const on = period ? grid(state) : null;
      const mode = on ? 'grid' : (period ? 'clock' : 'interval');
      const count = on ? on.floor : (mode === 'clock' ? Math.floor(clock / period) : 0);
      if (pass.beat === null || pass.triggerMode !== mode) {
        if (pass.beat === null) pass.firedAt = time - TRIGGER_IDLE_AGE;
        pass.beat = count;
        pass.tried = null;
        pass.triggerMode = mode;
        pass.nextFireAt = time + Math.max(0.05, Number(pass.values.interval) || 1);
      } else if (mode === 'interval') {
        if (time >= pass.nextFireAt && mayFire(pass, pass.nextFireAt, live)) {
          pass.firedAt = time;
          pass.nextFireAt = time + Math.max(0.05, Number(pass.values.interval) || 1);
        }
      } else if (Number.isFinite(count) && count !== pass.beat) {
        const every = on ? Math.max(period, divider) : 1;
        const phase = on ? on.phase : clock - count * period;
        if (!(count > pass.beat) || count % every !== 0 || phase > FX_TRIGGER_DEFER_BEATS) pass.beat = count;
        else if (mayFire(pass, count, live)) {
          pass.firedAt = time;
          pass.beat = count;
        }
      }
      return Math.max(0, Math.min(TRIGGER_IDLE_AGE, time - pass.firedAt));
    },
  };
}
