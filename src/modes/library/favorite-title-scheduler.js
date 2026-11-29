const CONCURRENCY = 4;
const REFRESH_MS = 3 * 60 * 1000;
const RETRY_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000; // Allows for the server's 8-second peek and the session lookup.
const MAX_FAILURES = 3;

/** A session's title cache and request limits, independent of any mounted view. */
export function createFavoriteTitleScheduler({
  request, isEligible = () => true, onChange = () => {},
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  const records = new Map();
  const pending = new Map();
  let visible = new Map();
  let active = false;
  let timer = null;

  function setAddress(id, url) {
    if (records.get(id)?.url !== url) records.delete(id);
    const peek = pending.get(id);
    if (peek && peek.url !== url) peek.controller.abort();
  }

  function saveTitle(id, url, title, nextAt) {
    records.set(id, { url, title, nextAt, failures: 0 });
    onChange(id);
  }

  async function start(id, url, time) {
    const controller = new AbortController();
    pending.set(id, { url, controller });
    let timeout;
    let timedOut = false;
    const cancelled = new Promise((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(), { once: true });
      timeout = setTimer(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
    });
    let result;
    let cancelledBeforeSend = false;
    try {
      result = await Promise.race([request(id, url, controller.signal), cancelled]);
    } catch (error) {
      cancelledBeforeSend = error?.name === 'AbortError' && !isEligible(id, url);
    } finally {
      clearTimer(timeout);
      pending.delete(id);
    }
    if (timedOut || (!controller.signal.aborted && !cancelledBeforeSend)) {
      if (typeof result?.title === 'string' && result.title.trim()) {
        saveTitle(id, url, result.title, time + REFRESH_MS);
      } else {
        const previous = records.get(id);
        const failures = (previous?.failures || 0) + 1;
        const title = failures < MAX_FAILURES ? previous?.title || '' : '';
        records.set(id, { url, title, failures, nextAt: now() + RETRY_MS });
        onChange(id);
      }
    }
    pump();
  }

  function pump() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!active || pending.size >= CONCURRENCY) return;

    const time = now();
    const due = [];
    let next = Infinity;
    for (const [id, url] of visible) {
      if (pending.has(id) || !isEligible(id, url)) continue;
      const nextAt = records.get(id)?.nextAt ?? 0;
      if (nextAt <= time) due.push({ id, url, nextAt });
      else next = Math.min(next, nextAt);
    }
    // Unread and longest-waiting cards go first, with screen order breaking ties.
    due.sort((a, b) => a.nextAt - b.nextAt);
    for (const { id, url } of due.slice(0, CONCURRENCY - pending.size)) void start(id, url, time);
    if (pending.size < CONCURRENCY && Number.isFinite(next)) {
      timer = setTimer(pump, Math.max(0, next - now()));
    }
  }

  return {
    setActive(value) {
      active = value;
      if (!active) {
        visible = new Map();
        for (const { controller } of pending.values()) controller.abort();
      }
      pump();
    },
    setAddress,
    setVisible(targets) {
      visible = targets;
      for (const [id, url] of visible) setAddress(id, url);
      // Let an issued read finish if its card scrolls away or is replaced.
      // New reads only start for cards in view.
      pump();
    },
    rememberPlayback(id, url, title) {
      setAddress(id, url);
      pending.get(id)?.controller.abort();
      saveTitle(id, url, title, now() + REFRESH_MS);
    },
    titleFor(id, url) {
      const record = records.get(id);
      return record && record.url === url ? record.title : '';
    },
  };
}
