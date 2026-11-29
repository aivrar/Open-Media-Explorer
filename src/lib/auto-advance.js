/**
 * Shared shuffle-bag and timed auto-advance helpers for Tuner and Now Playing.
 *
 * Pure and timer-injectable so tests can drive countdowns deterministically
 * and teardown always leaves zero active timers.
 */

export const AUTO_NEXT_OPTIONS = Object.freeze([
  [0, 'Off'],
  [30, '30 sec'],
  [60, '1 min'],
  [120, '2 min'],
  [300, '5 min'],
  [600, '10 min'],
  [900, '15 min'],
  [1800, '30 min'],
]);

export function normalizeAutoNextSeconds(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return AUTO_NEXT_OPTIONS.some(([secs]) => secs === num) ? num : 0;
}

export function formatCountdown(remainingSeconds) {
  const secs = Math.max(0, Math.ceil(Number(remainingSeconds) || 0));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Picks a random index in [0, count - 1] without repeating recently visited
 * keys until the whole list has been cycled, and avoids repeating currentKey
 * whenever count > 1.
 */
export function createShuffleBag({ random = Math.random } = {}) {
  const seen = new Set();

  return {
    reset() {
      seen.clear();
    },
    mark(key) {
      if (key != null && key !== '') seen.add(key);
    },
    pickIndex(items, currentIndex = -1, keyOf = (item, i) => item?.id ?? i) {
      const count = Array.isArray(items) ? items.length : 0;
      if (count === 0) return -1;
      if (count === 1) return 0;
      const currentKey = currentIndex >= 0 && currentIndex < count ? keyOf(items[currentIndex], currentIndex) : null;
      if (currentKey != null) seen.add(currentKey);
      let candidates = [];
      for (let i = 0; i < count; i++) {
        if (i === currentIndex) continue;
        const key = keyOf(items[i], i);
        if (!seen.has(key)) candidates.push(i);
      }
      if (!candidates.length) {
        seen.clear();
        if (currentKey != null) seen.add(currentKey);
        for (let i = 0; i < count; i++) {
          if (i !== currentIndex) candidates.push(i);
        }
      }
      const chosen = candidates[Math.floor(random() * candidates.length)];
      seen.add(keyOf(items[chosen], chosen));
      return chosen;
    },
  };
}

/**
 * Counts down `intervalSeconds` while active (playing). Pauses when playback
 * pauses or stops, resets when the playing item or interval changes, and calls
 * `onTrigger` once the countdown reaches zero.
 */
export function createAutoAdvanceTimer({
  onTrigger,
  onTick = () => {},
  setTimer = (fn, ms) => globalThis.setInterval(fn, ms),
  clearTimer = (id) => globalThis.clearInterval(id),
} = {}) {
  let intervalSeconds = 0;
  let remainingSeconds = 0;
  let running = false;
  let timerId = null;
  let destroyed = false;

  function stopTimer() {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  }

  function emit() {
    onTick(intervalSeconds > 0 && running ? remainingSeconds : 0, intervalSeconds);
  }

  function startTimer() {
    if (destroyed || timerId !== null || intervalSeconds <= 0 || !running) return;
    if (remainingSeconds <= 0) remainingSeconds = intervalSeconds;
    emit();
    timerId = setTimer(() => {
      if (destroyed || !running || intervalSeconds <= 0) {
        stopTimer();
        return;
      }
      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        remainingSeconds = intervalSeconds;
        stopTimer();
        emit();
        onTrigger?.();
        return;
      }
      emit();
    }, 1000);
  }

  return {
    get intervalSeconds() { return intervalSeconds; },
    get remainingSeconds() { return remainingSeconds; },
    get active() { return timerId !== null; },
    setIntervalSeconds(seconds) {
      const next = normalizeAutoNextSeconds(seconds);
      intervalSeconds = next;
      remainingSeconds = next;
      stopTimer();
      if (next > 0 && running) startTimer();
      else emit();
    },
    setRunning(nextRunning) {
      const flag = Boolean(nextRunning);
      if (running === flag) {
        if (flag && intervalSeconds > 0 && timerId === null) startTimer();
        return;
      }
      running = flag;
      if (!running) {
        stopTimer();
        emit();
      } else if (intervalSeconds > 0) {
        if (remainingSeconds <= 0) remainingSeconds = intervalSeconds;
        startTimer();
      }
    },
    reset() {
      remainingSeconds = intervalSeconds;
      stopTimer();
      if (running && intervalSeconds > 0) startTimer();
      else emit();
    },
    destroy() {
      destroyed = true;
      running = false;
      stopTimer();
    },
  };
}
