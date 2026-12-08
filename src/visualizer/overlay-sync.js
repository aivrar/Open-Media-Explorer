/**
 * Trigger overlays follow the downbeat grid (the backbeat for snares).
 * If a stream keeps missing that grid, its next real hit starts a shifted
 * grid at the same cadence. The flash budget always has the final say.
 */

export const OVERLAY_SYNC_DIVIDERS = Object.freeze([1, 2, 4, 8]);
export const OVERLAY_SYNC_MAX_RATE = 1.0;
export const OVERLAY_SYNC_HYSTERESIS = 0.06;
export const OVERLAY_SYNC_WINDOW = 0.3;
export const OVERLAY_SYNC_GRID_TYPES = Object.freeze(['kick', 'snare', 'hat', 'beat']);
const RECOVERY_S = 1.5;
const MIN_GAP = 1 / OVERLAY_SYNC_MAX_RATE;
const EPSILON = 1e-9;

/** Coarsen as soon as the rate would exceed the cap. Only go finer once
 *  the tempo falls below it by the hysteresis margin. */
export function overlaySyncDivider(bpm, held = 0) {
  const perSecond = Number(bpm) / 60;
  if (!(perSecond > 0) || !Number.isFinite(perSecond)) return 0;
  const last = OVERLAY_SYNC_DIVIDERS[OVERLAY_SYNC_DIVIDERS.length - 1];
  if (!OVERLAY_SYNC_DIVIDERS.includes(held)) {
    return OVERLAY_SYNC_DIVIDERS.find((d) => perSecond / d <= OVERLAY_SYNC_MAX_RATE) || last;
  }
  let d = held;
  while (d < last && perSecond / d > OVERLAY_SYNC_MAX_RATE) d *= 2;
  while (d > 1 && perSecond / (d / 2) <= OVERLAY_SYNC_MAX_RATE * (1 - OVERLAY_SYNC_HYSTERESIS)) d /= 2;
  return d;
}

const mod = (value, n) => ((value % n) + n) % n;

const scratch = {};

/** The nearest grid beat and its distance ({ beat, off } only). */
export function overlayGridBeat(music, out = {}) {
  if (!overlayBeatPhase(music, scratch)) return null;
  out.beat = scratch.beat;
  out.off = scratch.off;
  return out;
}

/** overlayGridBeat plus the beat just begun (`floor`) and how far into it
 *  (`phase`). The local beat phase and bar position come from the same
 *  clock. The spliced beat count can have a different phase during a
 *  handoff, and is used when no meter is known. */
export function overlayBeatPhase(music, out = {}) {
  if (!Number.isFinite(music?.beats)) return null;
  const { beats, beatPhase, bar, beatInBar } = music;
  const metered = music.clockState !== 'searching' && Number.isInteger(bar)
    && Number.isInteger(beatInBar) && beatInBar >= 1 && beatInBar <= 4;
  const phase = metered && Number.isFinite(beatPhase) && beatPhase >= 0 && beatPhase < 1 ? beatPhase : beats - Math.floor(beats);
  const nearest = Math.round(phase);
  // The beat just begun and how far into it (for a clock-driven firing,
  // which must not come early).
  out.floor = metered ? bar * 4 + beatInBar - 1 : Math.floor(beats);
  out.phase = phase;
  out.beat = out.floor + nearest;
  out.off = Math.abs(phase - nearest);
  return out;
}

/**
 * One flash admission for trigger overlays (overlay-layer.js flash gate) and
 * trigger effects (fx-triggers.js): hits at the same moment (`at`, the
 * reactor's clock: one drawn frame) share one charge, instead of the second
 * being refused because the first took the trigger share. `charge` asks the
 * flash budget (null: no budget); `now` the moment when none is given.
 * admit() returns 'admitted', 'shared' or '' (refused).
 */
export function createFlashArbiter({ charge = null, now = null } = {}) {
  let admittedAt = Number.NaN;
  const stats = { admitted: 0, shared: 0, refused: 0 };
  return {
    stats,
    get admittedAt() { return admittedAt; },
    admit(at = now ? now() : Number.NaN) {
      if (Number.isFinite(at) && at === admittedAt) { stats.shared += 1; return 'shared'; }
      if (charge && !charge()) { stats.refused += 1; return ''; }
      admittedAt = at;
      stats.admitted += 1;
      return 'admitted';
    },
  };
}

/**
 * The raw trigger the overlays' flash gate counts hits from (overlay-layer.js
 * createFlashGate, one `slot` per type): a beat or a bar from the musical
 * clock (music(): beatCount, the spliced beats, while the clock leads;
 * barCount only while beat 1 is credible, downbeatLocked), else the Beat
 * Reactor's own getTrigger. Kick, snare, hat and drop: always the Beat
 * Reactor's. A change of source starts the slot's count afresh (slot.raw =
 * null), so a switch is never a hit of its own. slot.source says which.
 */
export function overlayTriggerRaw(slot, type, reading, reactor) {
  let count = Number.NaN;
  if (reading && reading.clockLeads === true) {
    const rawCount = type === 'beat' ? reading.beatCount
      : (type === 'bar' && reading.downbeatLocked === true ? reading.barCount : undefined);
    if (rawCount !== null && rawCount !== undefined) count = Number(rawCount);
  }
  const fromClock = Number.isFinite(count);
  const source = fromClock ? 'clock' : 'reactor';
  if (slot.source !== source) {
    slot.source = source;
    slot.raw = null;
  }
  if (!fromClock) return reactor?.getTrigger ? reactor.getTrigger(type) : null;
  slot.clock ??= { live: true, count: 0 };
  slot.clock.live = reading.live !== false;
  slot.clock.count = count;
  return slot.clock;
}

const resetStream = (stream) => {
  stream.hit = -Infinity;
  stream.fired = -Infinity;
  stream.beat = null;
  stream.missed = null;
  stream.next = null;
};

export function createOverlaySyncGrid() {
  let divider = 0;
  const streams = Object.fromEntries(OVERLAY_SYNC_GRID_TYPES.map((type) => {
    const stream = {};
    resetStream(stream);
    return [type, stream];
  }));
  const at = {};
  const stats = { onGrid: 0, offGrid: 0, passed: 0 };
  function reset() {
    divider = 0;
    for (const type of OVERLAY_SYNC_GRID_TYPES) resetStream(streams[type]);
  }
  return {
    stats,
    get divider() { return divider; },
    /** `fromClock`: the hit comes from the musical clock itself (overlay-layer.js
     *  beat / bar), already on its grid. */
    admits(type, music, time, fromClock = false) {
      // A bar from the Beat Reactor's own count while the musical clock is
      // locked or coasting: only when it lands on one of the clock's beats.
      const metered = music && (music.clockState === 'locked' || music.clockState === 'coasting');
      if (type === 'bar' && !fromClock && metered && overlayGridBeat(music, at) && at.off > OVERLAY_SYNC_WINDOW) {
        stats.offGrid += 1;
        return false;
      }
      const stream = Object.hasOwn(streams, type) ? streams[type] : null;
      if (!stream) { stats.passed += 1; return true; } // Bar and drop already follow the music.
      const next = music && music.live !== false ? overlaySyncDivider(music.bpm, divider) : 0;
      if (!next || !overlayGridBeat(music, at)) {
        reset();
        stats.passed += 1;
        return true;
      }
      divider = next;
      const beatSeconds = 60 / music.bpm;
      const period = Math.max(MIN_GAP, divider * beatSeconds);
      const now = Number.isFinite(time) ? time : music.beats * beatSeconds;
      if (now < stream.hit) resetStream(stream);
      if (now - stream.hit > 2 * period + RECOVERY_S) {
        stream.beat = null;
        stream.missed = null;
        stream.next = null;
      }
      stream.hit = now;
      const spaced = now - stream.fired >= MIN_GAP - EPSILON;
      const onGrid = at.off <= OVERLAY_SYNC_WINDOW && at.beat !== stream.beat
        && mod(at.beat - (type === 'snare' ? 1 : 0), divider) === 0;
      if (spaced && onGrid) {
        stream.beat = at.beat;
        stream.fired = now;
        stream.missed = null;
        stream.next = null;
        stats.onGrid += 1;
        return true;
      }
      const window = OVERLAY_SYNC_WINDOW * beatSeconds;
      if (spaced && (stream.next === null
        ? stream.missed !== null && now - stream.missed >= Math.min(2 * period, RECOVERY_S) - EPSILON
        : now + window >= stream.next)) {
        // Keep the shifted grid's phase across jitter or missing hits.
        const due = stream.next ?? now;
        stream.next = due + (Math.floor((now + window - due) / period) + 1) * period;
        stream.fired = now;
        stats.onGrid += 1;
        return true;
      }
      stream.missed ??= Math.max(now, stream.fired + MIN_GAP);
      stats.offGrid += 1;
      return false;
    },
    reset,
  };
}
