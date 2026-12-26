import { controlRequest } from './capture-client.js';

let cached = null;
let startupCheck = null;
let inflight = null;
let checkSeq = 0;
const listeners = new Set();

export function getCachedUpdateCheck() {
  return cached;
}

export function subscribeUpdateStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function notify() {
  for (const fn of listeners) fn(cached);
}

export function setCachedUpdateCheck(result) {
  if (!result || typeof result !== 'object' || typeof result.latest_version !== 'string'
    || !result.latest_version.trim()) return null;
  cached = { result, checkedAt: Date.now() };
  notify();
  return cached;
}

export function clearCachedUpdateCheck() {
  cached = null;
  startupCheck = null;
  checkSeq++;
  const previous = inflight;
  inflight = null;
  previous?.controller.abort();
  notify();
}

export function hasAvailableUpdate(entry = getCachedUpdateCheck()) {
  return Boolean(entry?.result?.update_available && entry.result.latest_version);
}

const checkRelease = ({ signal }) => controlRequest('/api/v1/updates/check', { method: 'GET', signal });

// Each caller can leave independently. Only the last caller cancels the
// request, and a reset invalidates even transports that ignore abort.
export async function runSharedUpdateCheck({ check = checkRelease, signal } = {}) {
  if (signal?.aborted) return null;
  if (!inflight) {
    const controller = new AbortController();
    const seq = ++checkSeq;
    const previous = cached;
    const request = check({ signal: controller.signal });
    const pending = Promise.resolve(request).then(result => {
      if (seq !== checkSeq || controller.signal.aborted) return null;
      if (cached !== previous) return cached?.result ?? null;
      return setCachedUpdateCheck(result)?.result ?? null;
    }).finally(() => {
      if (inflight?.seq === seq) inflight = null;
    });
    inflight = { controller, seq, pending, callers: 0 };
  }
  const current = inflight;
  current.callers++;
  let leave;
  const cancelled = new Promise(resolve => {
    leave = () => {
      if (--current.callers === 0 && inflight === current) {
        inflight = null;
        current.controller.abort();
      }
      resolve(null);
    };
  });
  signal?.addEventListener('abort', leave, { once: true });
  try {
    return await Promise.race([current.pending, cancelled]);
  } finally {
    signal?.removeEventListener('abort', leave);
    if (current.seq !== checkSeq) throw new DOMException('Check superseded', 'AbortError');
  }
}

export function runStartupUpdateCheck({ isEnabled, check = checkRelease, signal } = {}) {
  try {
    if (!isEnabled?.() || signal?.aborted) return null;
  } catch {
    return null;
  }
  if (cached) return cached.result;
  if (startupCheck && !signal) return startupCheck;
  const pending = runSharedUpdateCheck({ check, signal }).catch(() => null).finally(() => {
    if (startupCheck === pending) startupCheck = null;
  });
  if (!signal) startupCheck = pending;
  return pending;
}
