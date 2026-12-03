/** Local wall-clock windows are start-inclusive and end-exclusive. */
export function validScheduleTime(value) {
  return typeof value === 'string' && /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
}

export function isWithinLoudnessSchedule(now, start, end) {
  if (!validScheduleTime(start) || !validScheduleTime(end)) return false;
  const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  return start > end ? time >= start || time < end : time >= start && time < end;
}

const DAY_MS = 24 * 60 * 60000;

function nextBoundary(settings, now) {
  const { loudnessScheduleStart: start, loudnessScheduleEnd: end } = settings;
  if (!settings.loudnessScheduleEnabled || !validScheduleTime(start) || !validScheduleTime(end) || start === end) return 0;
  // Walk elapsed minutes so a missing or repeated local hour also works.
  const inside = isWithinLoudnessSchedule(now, start, end);
  const limit = now.getTime() + DAY_MS;
  for (let t = Math.floor(now.getTime() / 60000) * 60000 + 60000; t <= limit; t += 60000) {
    if (isWithinLoudnessSchedule(new Date(t), start, end) !== inside) return t;
  }
  return Number.isFinite(limit) ? limit : 0;
}

export function validLoudnessOverride(settings, now = new Date()) {
  const until = settings.loudnessOverrideUntil;
  return Number.isSafeInteger(until) && until > now.getTime() && until <= now.getTime() + DAY_MS
    && until <= nextBoundary(settings, now) ? until : 0;
}

export function loudnessStatus(settings, now = new Date()) {
  const automatic = settings.loudnessScheduleEnabled && settings.loudnessScheduleStart !== settings.loudnessScheduleEnd
    && !validLoudnessOverride(settings, now);
  const enabled = automatic
    ? isWithinLoudnessSchedule(now, settings.loudnessScheduleStart, settings.loudnessScheduleEnd)
    : settings.loudnessEnabled === true;
  return { enabled, scheduled: Boolean(automatic && enabled) };
}

export function manualLoudness(settings, enabled, now = new Date()) {
  return { loudnessEnabled: enabled, loudnessOverrideUntil: nextBoundary(settings, now) };
}

export function watchLoudness(getSettings, subscribeSettings, onChange, {
  now = () => new Date(), schedule = setTimeout, cancel = clearTimeout, page = globalThis.window,
} = {}) {
  let timer;
  let previous;
  function check() {
    cancel(timer);
    const settings = getSettings();
    const date = now();
    const status = loudnessStatus(settings, date);
    if (previous?.enabled !== status.enabled || previous?.scheduled !== status.scheduled) {
      previous = status;
      onChange(status);
    }
    if (settings.loudnessScheduleEnabled) {
      timer = schedule(check, 60000 - date.getTime() % 60000);
    }
  }
  let unsubscribe;
  function start() {
    if (unsubscribe) return;
    unsubscribe = subscribeSettings(check);
    previous = undefined;
    check();
  }
  function stop() {
    cancel(timer);
    unsubscribe?.();
    unsubscribe = null;
  }
  page?.addEventListener?.('pagehide', stop);
  page?.addEventListener?.('pageshow', start);
  start();
  return () => {
    stop();
    page?.removeEventListener?.('pagehide', stop);
    page?.removeEventListener?.('pageshow', start);
  };
}
