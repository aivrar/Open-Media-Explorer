/**
 * Jump-free phases for our overlay patterns (overlay-patterns.js), so a
 * pattern's `speed` may creep or surge (overlay-trip.js) without the picture
 * jumping. A pattern used to draw at `time * speed`: with a speed that
 * changes, that product leaps (at time 600 s a change of 0.01 moves it by 6).
 *
 * advancePhase keeps the phase as `time * rate + offset`. The first call for
 * a key seeds the offset at 0, so while the rate stays the same the phase is
 * exactly `time * rate` (the same numbers as before, bit for bit: every
 * pattern and flash test that draws at a fixed speed sees no change). When
 * the rate changes, the offset takes up the difference at that moment
 * (offset += time * (old - new)), so the phase goes on from where it was and
 * from then on moves at the new rate: no jump, whatever the time.
 *
 * `dt` is the frame's step (s). The phase follows `time` itself, so a frame
 * that stalls (dt clamped elsewhere to 0.1) or a test that jumps the clock
 * gets the same picture as before; a clock going backwards (a new start)
 * starts the key again at `time * rate`.
 *
 * State lives on the pattern's own state object (`state._ph`, not
 * enumerable), made on the first call; nothing is allocated after a key's
 * first call.
 */

/** Phase for `key` on `state` at `time` (s) moving at `rate` (per second). */
export function advancePhase(state, key, time, dt, rate) {
  const r = Number.isFinite(rate) ? rate : 0;
  const t = Number.isFinite(time) ? time : 0;
  let slots = state._ph;
  if (!slots) {
    // Not enumerable: the pattern's own state reads (and compares) as before.
    slots = {};
    Object.defineProperty(state, '_ph', { value: slots, writable: true, configurable: true, enumerable: false });
  }
  let slot = slots[key];
  if (!slot || t < slot.time) {
    // First call (or the clock started again): exactly time * rate.
    slot = slot || { rate: r, offset: 0, time: t };
    slot.rate = r;
    slot.offset = 0;
    slot.time = t;
    slots[key] = slot;
    return t * r;
  }
  if (r !== slot.rate) {
    // Continuous at this moment: the old rate's phase is kept.
    slot.offset += t * (slot.rate - r);
    slot.rate = r;
  }
  slot.time = t;
  return t * r + slot.offset;
}

/** The phase `state` keeps for `key` (for tests), or NaN when none. */
export function phaseOf(state, key) {
  const slot = state?._ph?.[key];
  return slot ? slot.time * slot.rate + slot.offset : Number.NaN;
}
