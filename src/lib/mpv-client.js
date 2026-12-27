/** Optional embedded MPV control client. */

import { controlRequest, fetchAudioPcm } from './capture-client.js';

export const MPV_SEEK_DELAY_MS = 80;
export const MPV_BOUNDS_DELAY_MS = 40;
const DECIDE_WAIT_MS = 1500;
const RETRY_STATUS_MS = 5000;

let cachedStatus = null;
let lastStatusAt = -Infinity;
let statusPromise = null;
let playerWrites = Promise.resolve();
// A reloaded WebView shares the native host, but starts a new command sequence.
const MPV_CLIENT_HEADER = 'X-WorldMedia-Mpv-Client';
let clientEpoch = Math.floor(globalThis.performance?.timeOrigin || Date.now());
let clientId = createClientId();
let loadGeneration = 0;

function createClientId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return clientEpoch + '-' + Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function sequencedOptions(options, gen) {
  return { ...options, headers: {
    ...options.headers, [MPV_CLIENT_HEADER]: clientId, 'X-WorldMedia-Mpv-Seq': String(gen),
  } };
}

// The HTTP server handles requests concurrently. Keep native mutations in
// selection order, including an old stop followed by a new load.
function playerRequest(path, body, options, cancelled) {
  const result = playerWrites.then(async () => {
    const skipped = { active: false, playing: false, cancelled: true };
    if (cancelled?.()) return skipped;
    try {
      return await controlRequest(path, {
        ownConnection: true, ...options, method: 'POST', body,
        beforeSend() {
          options.beforeSend?.();
          // Fetching the control session can itself have yielded to a stop.
          if (cancelled?.()) throw skipped;
        },
      });
    } catch (error) {
      if (error === skipped) return skipped;
      throw error;
    }
  });
  playerWrites = result.catch(() => {});
  return result;
}

function createLane(delayMs) {
  let pending = null;
  let timer = 0;
  let inflight = false;
  let generation = 0;

  function cancel() {
    generation += 1;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    const dropped = pending;
    pending = null;
    if (dropped) {
      for (const waiter of dropped.waiters) waiter.resolve();
    }
  }

  function flush(gen) {
    if (gen !== generation) return;
    if (inflight) return;
    const next = pending;
    if (!next) return;
    pending = null;
    inflight = true;
    const send = next.send;
    send(next.body, next.request).then(
      (value) => {
        for (const waiter of next.waiters) waiter.resolve(value);
      },
      (error) => {
        for (const waiter of next.waiters) waiter.reject(error);
      },
    ).finally(() => {
      inflight = false;
      if (pending && !timer) flush(generation);
    });
  }

  function push(body, request, { immediate = false } = {}) {
    return new Promise((resolve, reject) => {
      const gen = generation;
      if (!pending) pending = { body, request, waiters: [], send: controlMpv };
      pending.body = body;
      pending.request = request;
      pending.waiters.push({ resolve, reject });
      if (immediate) {
        if (timer) {
          clearTimeout(timer);
          timer = 0;
        }
        flush(gen);
        return;
      }
      // Start the coalescing window even while the previous write is in
      // flight. Its completion must not flush a fresh repeat prematurely.
      if (timer) return;
      timer = setTimeout(() => {
        timer = 0;
        flush(gen);
      }, delayMs);
    });
  }

  return { push, cancel };
}

const seekLane = createLane(MPV_SEEK_DELAY_MS);
const pictureLane = createLane(32);
const boundsLane = createLane(MPV_BOUNDS_DELAY_MS);

function clampDpr(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return Math.max(0.5, Math.min(4, number));
}

export function normalizeMpvBounds(bounds) {
  const number = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const { controls_w, controls_h, viewport_w, viewport_h, corner_radius } = bounds ?? {};
  const width = Math.max(0, number(bounds?.width));
  const height = Math.max(0, number(bounds?.height));
  const visible = bounds?.visible === true;
  const validCorner = visible && Number.isFinite(controls_w) && Number.isFinite(controls_h)
    && controls_w > 0 && controls_h > 0 && controls_w <= width && controls_h <= height
    && (controls_w < width || controls_h < height);
  return {
    left: number(bounds?.left),
    top: number(bounds?.top),
    width,
    height,
    dpr: clampDpr(bounds?.dpr ?? globalThis.devicePixelRatio),
    visible,
    corner_radius: Number.isFinite(corner_radius) ? Math.max(0, Math.min(corner_radius, 500, width / 2, height / 2)) : 0,
    ...(validCorner ? { controls_w, controls_h } : {}),
    ...(Number.isFinite(viewport_w) && Number.isFinite(viewport_h) && viewport_w >= 1 && viewport_h >= 1
      ? { viewport_w, viewport_h } : {}),
  };
}

function destinationBody(destination) {
  if (destination !== 'portable' && destination !== 'user') return {};
  return { destination };
}

export function getMpvStatus(options = {}) {
  return controlRequest('/api/v1/mpv/status', { ownConnection: true, ...options });
}

export function startMpvInstall(destination, options = {}) {
  return controlRequest('/api/v1/mpv/install', {
    ...options, method: 'POST', body: destinationBody(destination),
  });
}

export function cancelMpvInstall(options = {}) {
  return controlRequest('/api/v1/mpv/install/cancel', { ...options, method: 'POST', body: {} });
}

export function uninstallMpv(destination, options = {}) {
  return controlRequest('/api/v1/mpv/uninstall', {
    ...options, method: 'POST', body: destinationBody(destination),
  });
}

export function getMpvPlayerStatus(options = {}) {
  return controlRequest('/api/v1/mpv/player/status', options);
}

export function fetchMpvAudioPcm(sinceSeq, fetchImpl, options) {
  return fetchAudioPcm('mpv', sinceSeq, fetchImpl, options);
}

const LOAD_FIELDS = ['item_id', 'start', 'paused', 'volume', 'muted', 'bounds', 'picture', 'flip_h'];

export function loadMpvVideo(payload, options = {}) {
  loadGeneration += 1;
  const gen = loadGeneration;
  const body = {};
  for (const key of LOAD_FIELDS) {
    if (payload && payload[key] !== undefined) body[key] = payload[key];
  }
  seekLane.cancel();
  boundsLane.cancel();
  pictureLane.cancel();
  return playerRequest('/api/v1/mpv/player/load', body, sequencedOptions(options, gen),
    () => gen !== loadGeneration || options.signal?.aborted);
}

export function controlMpv(payload, options = {}) {
  return playerRequest('/api/v1/mpv/player/control', payload, options);
}

export function seekMpv(seconds, options = {}) {
  const immediate = options.immediate === true;
  const request = { ...options };
  delete request.immediate;
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return Promise.resolve();
  return seekLane.push({ action: 'seek', seconds: value }, request, { immediate });
}

export function setMpvPicture(picture) {
  return pictureLane.push({ action: 'picture', picture }, {});
}

export function setMpvBounds(bounds, options = {}) {
  const immediate = options.immediate === true;
  const request = { ...options };
  delete request.immediate;
  return boundsLane.push({ action: 'bounds', ...normalizeMpvBounds(bounds) }, request, { immediate });
}

export function stopMpv(options = {}) {
  loadGeneration += 1;
  seekLane.cancel();
  boundsLane.cancel();
  pictureLane.cancel();
  // Interrupt the current load now. Future writes must wait for both requests.
  const stop = controlRequest('/api/v1/mpv/player/control', {
    ...sequencedOptions(options, loadGeneration), ownConnection: true, method: 'POST', body: { action: 'stop' },
  });
  playerWrites = Promise.allSettled([playerWrites, stop]);
  return stop;
}

export function getCachedMpvStatus() {
  return cachedStatus ? { ...cachedStatus } : null;
}

export function refreshMpvStatus(options = {}) {
  let pending;
  pending = (async () => {
    try {
      const status = await getMpvStatus(options);
      if (pending === statusPromise) {
        cachedStatus = status && typeof status === 'object' ? status : null;
        lastStatusAt = Date.now();
      }
      return status;
    } finally {
      if (statusPromise === pending) statusPromise = null;
    }
  })();
  statusPromise = pending;
  return pending;
}

export function canUseEmbeddedMpv(settings) {
  if (!settings || settings.useMpvForLocalVideo === false) return false;
  return cachedStatus?.state === 'ready' && cachedStatus?.embedded_supported === true;
}

/** 'yes' when the cache can play, 'pending' when a refresh is already running, otherwise 'no'. */
export function embeddedMpvDecision(settings) {
  if (!settings || settings.useMpvForLocalVideo === false) return 'no';
  if (cachedStatus?.state === 'installing') return 'pending';
  if (cachedStatus && !canUseEmbeddedMpv(settings) && cachedStatus.embedded_supported !== false
      && Date.now() - lastStatusAt >= RETRY_STATUS_MS) return 'pending';
  if (cachedStatus) return canUseEmbeddedMpv(settings) ? 'yes' : 'no';
  return statusPromise ? 'pending' : 'no';
}

export async function decideEmbeddedMpv(settings) {
  if (!settings || settings.useMpvForLocalVideo === false) return false;
  const decision = embeddedMpvDecision(settings);
  if (decision !== 'pending') return decision === 'yes';
  if (!statusPromise) void refreshMpvStatus().catch(() => {});
  if (!statusPromise) return false;
  let timer;
  try {
    await Promise.race([
      statusPromise.catch(() => {}),
      new Promise(resolve => { timer = setTimeout(resolve, DECIDE_WAIT_MS); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  return canUseEmbeddedMpv(settings);
}

export function resetMpvClientForTests() {
  clientEpoch += 1;
  clientId = createClientId();
  loadGeneration = 0;
  playerWrites = Promise.resolve();
  cachedStatus = null;
  lastStatusAt = -Infinity;
  statusPromise = null;
  seekLane.cancel();
  boundsLane.cancel();
  pictureLane.cancel();
}
