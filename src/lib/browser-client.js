/**
 * Authenticated client and live state coordinator for the Browser tab.
 */

import { controlRequest, getControlSession, invalidateControlSession } from './capture-client.js';
import { makeItem, safeExternalUrl } from './item-model.js';

const DEFAULT_STATE = Object.freeze({
  available: false,
  ready: false,
  visible: false,
  fullscreen_mode: 'in-app',
  fullscreen_active: false,
  video_flipped: false,
  url: '',
  title: '',
  media_title: '',
  artist: '',
  artwork: '',
  favicon: '',
  can_go_back: false,
  can_go_forward: false,
  loading: false,
  playing_audio: false,
  muted: false,
  volume: null,
  page_volume_seq: 0,
  media_position: null,
  media_duration: null,
  media_paused: false,
  media_live: false,
  media_seekable: false,
  media_has_video: false,
  media_rate: 1,
  media_sample_seq: 0,
  eq_status: 'idle',
  eq_reason: '',
  adblock: true,
  blocked_count: 0,
  browser_pid: 0,
  loopback_available: false,
  loopback_active: false,
  error: '',
});

// Every poll is a control-API round trip that walks the native WebView2
// state. The tab and its actions refresh at once, so the steady cadence can
// stay calm.
const ACTIVE_POLL_MS = 900;
const BACKGROUND_POLL_MS = 1500;
const IDLE_POLL_MS = 3000;
const EQ_SYNC_DELAY_MS = 30;
const VOL_SYNC_DELAY_MS = 40;
const SEEK_SYNC_DELAY_MS = 80;

let state = { ...DEFAULT_STATE };
let tabOpen = false;
let pollTimer = 0;
let pollPromise = null;
let stateSeq = 0;
let boundsWrite = Promise.resolve();
let flipWrite = null;
let confirmedFlip = false;
let openHandler = null;
let pendingEqCurve = null;
let eqSyncTimer = 0;
let eqSyncInflight = false;
let eqCmdSeq = 0;
let eqRequestImpl = controlRequest;
let pendingVolumePct = null;
let volSyncTimer = 0;
let volSyncInflight = false;
let volSyncDirty = false;
let volCmdSeq = 0;
let volRequestImpl = controlRequest;
let mediaSampleAtMs = 0;
let pendingSeekSeconds = null;
let seekSyncTimer = 0;
let seekSyncInflight = false;
let seekSyncDirty = false;
let seekOptimistic = false;
let deferredSeekState = null;
let seekCmdSeq = 0;
let seekRequestImpl = controlRequest;
let visibilityBound = false;
const listeners = new Set();

function parseWhatwgIpv4(host) {
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!part) return null;
    let val = NaN;
    if (/^0x[0-9a-f]+$/i.test(part)) val = parseInt(part.slice(2), 16);
    else if (/^0[0-7]+$/.test(part)) val = parseInt(part, 8);
    else if (/^\d+$/.test(part)) val = parseInt(part, 10);
    else return null;
    if (!Number.isFinite(val) || val < 0) return null;
    nums.push(val);
  }
  for (let i = 0; i < nums.length - 1; i += 1) {
    if (nums[i] > 255) return null;
  }
  const last = nums[nums.length - 1];
  const shiftBytes = 5 - nums.length;
  if (last >= (256 ** shiftBytes)) return null;
  let addr = 0;
  for (let i = 0; i < nums.length - 1; i += 1) {
    addr = (addr * 256) + nums[i];
  }
  addr = (addr * (256 ** shiftBytes)) + last;
  return [
    (addr >>> 24) & 255,
    (addr >>> 16) & 255,
    (addr >>> 8) & 255,
    addr & 255,
  ];
}

function isPrivateOrLocalHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/\.+$/, '').replace(/^\[|\]$/g, '');
  if (!host || host.includes('\\')) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
      || host.endsWith('.internal') || host.endsWith('.lan')) return true;
  if (host.includes(':')) {
    if (host === '::1' || host === '::' || /^fe[89ab][0-9a-f]:/.test(host)
        || /^f[cd][0-9a-f]{2}:/.test(host) || /^ff[0-9a-f]{2}:/.test(host)
        || host.startsWith('::ffff:')) return true;
    return false;
  }
  const octets = parseWhatwgIpv4(host);
  if (octets) {
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }
  return false;
}

export function safeBrowserArtworkUrl(raw) {
  const safe = safeExternalUrl(String(raw || '').trim());
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    if (isPrivateOrLocalHost(parsed.hostname)) return '';
    if (/\.svg$/i.test(parsed.pathname || '')) return '';
    return parsed.href;
  } catch (_) {
    return '';
  }
}

export function canonicalWebUrl(raw) {
  const safe = safeExternalUrl(String(raw || '').trim());
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    if (isPrivateOrLocalHost(parsed.hostname)) return '';
    return parsed.href;
  } catch (_) {
    return '';
  }
}

/** Case-safe URL comparison key: lowercase scheme+host, preserve path/query/fragment case. */
export function webUrlComparisonKey(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    const scheme = parsed.protocol.toLowerCase();
    const host = parsed.host.toLowerCase();
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${scheme}//${host}${path}${parsed.search}${parsed.hash}`;
  } catch (_) {
    return text.replace(/\/+$/, '');
  }
}

/** Collision-resistant 64-bit hex digest (two independent 32-bit hashes) for bounded IDs. */
export function shortStableHash(text) {
  const str = String(text || '');
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul((h2 + ch) ^ (h2 >>> 13), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function legacyBrowserFavoriteId(cleanUrl) {
  let hash = 0;
  for (let i = 0; i < cleanUrl.length; i += 1) {
    hash = ((hash << 5) - hash + cleanUrl.charCodeAt(i)) | 0;
  }
  return `browser:${Math.abs(hash).toString(36)}:${cleanUrl.length}`;
}

export function browserFavoriteId(cleanUrl) {
  return `browser:${shortStableHash(cleanUrl)}:${cleanUrl.length}`;
}

let lastNativeRev = -1;
let pendingNavUntil = 0;
const PENDING_NAV_POLL_MS = 20_000;

function notify(previous) {
  for (const fn of [...listeners]) {
    try { fn(state, previous); } catch (err) { console.error('browser state listener failed:', err); }
  }
}

function updateState(next) {
  if (!next || typeof next !== 'object') return state;
  if (typeof next.rev === 'number' && Number.isFinite(next.rev)) {
    if (next.rev > 0 && lastNativeRev >= 0 && next.rev < lastNativeRev) {
      return state;
    }
    lastNativeRev = next.rev;
  }
  const previous = state;
  state = { ...DEFAULT_STATE, ...state, ...next };
  // A poll or earlier action can arrive while a newer flip is still queued.
  if (flipWrite) state.video_flipped = previous.video_flipped;
  const cancelUnsentSeek = next.ready === false && pendingSeekSeconds !== null;
  if (state.url !== previous.url) {
    // A deferred position belongs to the previous page.
    clearPendingBrowserSeek();
  } else if (cancelUnsentSeek) {
    const deferred = clearPendingBrowserSeek();
    if (deferred && !Object.hasOwn(next, 'media_position')) {
      state.media_position = deferred.media_position;
    }
  }
  if (seekOptimistic) {
    // A poll may already contain the page's correction to the outstanding seek.
    if (Object.hasOwn(next, 'media_position')) {
      deferredSeekState = {
        rev: Number.isFinite(next.rev) ? next.rev : -1,
        afterSendSeq: seekCmdSeq,
        media_position: next.media_position,
      };
    }
    // Older seek replies and polls must not move the next skip's origin.
    state.media_position = previous.media_position;
  } else if (
    cancelUnsentSeek
    || state.media_sample_seq !== previous.media_sample_seq
    || state.media_position !== previous.media_position
    || state.media_duration !== previous.media_duration
    || state.media_paused !== previous.media_paused
    || state.media_live !== previous.media_live
    || state.media_seekable !== previous.media_seekable
    || state.media_rate !== previous.media_rate
  ) {
    mediaSampleAtMs = state.media_position != null ? Date.now() : 0;
  }
  if (state.ready === true || state.error) pendingNavUntil = 0;
  notify(previous);
  syncPolling();
  return state;
}

function isDocumentHidden() {
  return globalThis.document?.visibilityState === 'hidden';
}

function ensureVisibilityListener() {
  if (visibilityBound || !globalThis.document?.addEventListener) return;
  visibilityBound = true;
  globalThis.document.addEventListener('visibilitychange', () => {
    if (!isDocumentHidden() && wantsPolling()) {
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = 0;
      }
      void fetchBrowserState().catch(() => null);
    } else {
      syncPolling();
    }
  });
}

function wantsPolling() {
  if (state.playing_audio === true) return true;
  if (!state.ready && pendingNavUntil > Date.now()) return true;
  if (isDocumentHidden()) return false;
  // A ready but closed and silent Browser has nothing to report: opening the
  // tab and every action fetch the state right away.
  return tabOpen;
}

function syncPolling() {
  ensureVisibilityListener();
  if (!wantsPolling()) {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = 0;
    }
    return;
  }
  if (pollTimer || pollPromise) return;
  const hidden = isDocumentHidden();
  const delay = hidden
    ? IDLE_POLL_MS
    : (tabOpen ? ACTIVE_POLL_MS : (state.playing_audio ? BACKGROUND_POLL_MS : IDLE_POLL_MS));
  pollTimer = setTimeout(async () => {
    pollTimer = 0;
    await fetchBrowserState().catch(() => null);
    syncPolling();
  }, delay);
}

export function getBrowserState() {
  return state;
}

export function subscribeBrowserState(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function setBrowserTabOpen(open) {
  tabOpen = open === true;
  if (tabOpen) {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = 0;
    }
    void fetchBrowserState().catch(() => null);
  }
  syncPolling();
}

export function isBrowserPlayingAudio() {
  return state.playing_audio === true;
}

export function isBrowserAudible() {
  return state.playing_audio === true && state.muted !== true;
}

export function getBrowserTimeline(nowMs = Date.now()) {
  const rawDur = Number(state.media_duration);
  const hasFiniteDur = Number.isFinite(rawDur) && rawDur > 0;
  const live = state.media_live === true;
  const seekable = !live && state.media_seekable === true && hasFiniteDur;
  const duration = seekable ? rawDur : 0;
  const rawRate = Number(state.media_rate);
  const rate = Number.isFinite(rawRate) && rawRate > 0 ? Math.max(0.25, Math.min(4, rawRate)) : 1;
  const rawPos = state.media_position == null ? Number.NaN : Number(state.media_position);
  let position = Number.isFinite(rawPos) && rawPos >= 0 ? rawPos : 0;
  const paused = state.media_paused === true || state.playing_audio !== true;
  const advancing = !paused && state.media_position != null && (seekable || live) && mediaSampleAtMs > 0;
  if (advancing && !seekOptimistic) {
    const dtSec = Math.max(0, Math.min(3.0, (nowMs - mediaSampleAtMs) / 1000));
    position += dtSec * rate;
  }
  if (seekable && duration > 0) {
    position = Math.max(0, Math.min(duration, position));
  }
  return { position, duration, paused, live, seekable, rate };
}

export function getBrowserSourceKey() {
  return `browser:${state.url || ''}`;
}

export function setOpenBrowserHandler(fn) {
  openHandler = typeof fn === 'function' ? fn : null;
}

export function openInBrowser(url) {
  const target = String(url || '').trim();
  if (openHandler) openHandler(target);
}

export async function fetchBrowserState(requestImpl = controlRequest) {
  if (pollPromise && requestImpl === controlRequest) return pollPromise;
  const mySeq = stateSeq;
  const task = (async () => {
    try {
      const next = await requestImpl('/api/v1/browser/state');
      if (mySeq !== stateSeq) return state;
      return updateState(next);
    } finally {
      if (pollPromise === task) pollPromise = null;
      syncPolling();
    }
  })();
  if (requestImpl === controlRequest) pollPromise = task;
  return task;
}

export async function browserAction(payload, requestImpl = controlRequest, { skipUpdate = false } = {}) {
  stateSeq += 1;
  const send = () => requestImpl('/api/v1/browser/action', { method: 'POST', body: payload });
  let request;
  if (payload?.action === 'bounds' || payload?.action === 'fullscreen-mode') {
    // Keep visibility and fullscreen changes in order across mounts and settings changes.
    request = boundsWrite.then(send);
    boundsWrite = request.catch(() => {});
  } else {
    request = send();
  }
  const data = await request;
  stateSeq += 1;
  if (payload?.action === 'navigate') {
    pendingNavUntil = Date.now() + PENDING_NAV_POLL_MS;
  }
  if (!skipUpdate && data && typeof data === 'object') {
    if (data.state && typeof data.state === 'object') updateState(data.state);
    else if (Object.hasOwn(data, 'available')) updateState(data);
  }
  if (payload?.action === 'navigate') syncPolling();
  return data;
}

export function setBrowserVideoFlip(flipped, requestImpl = controlRequest) {
  const previous = state;
  const value = Boolean(flipped);
  if (!flipWrite) confirmedFlip = previous.video_flipped;
  stateSeq += 1;
  state = { ...state, video_flipped: value };
  const send = async () => {
    const data = await browserAction({ action: 'video_flip', flipped: value }, requestImpl);
    const reported = (data?.state ?? data)?.video_flipped;
    confirmedFlip = typeof reported === 'boolean' ? reported : value;
    return data;
  };
  const write = flipWrite ? flipWrite.then(send, send) : send();
  flipWrite = write;
  notify(previous);
  return write.finally(() => {
    if (flipWrite !== write) return;
    flipWrite = null;
    if (state.video_flipped !== confirmedFlip) {
      const beforeRollback = state;
      stateSeq += 1;
      state = { ...state, video_flipped: confirmedFlip };
      notify(beforeRollback);
    }
  });
}

export function syncBrowserFullscreenMode(mode) {
  const normalized = mode === 'whole-screen' ? 'whole-screen' : 'in-app';
  return browserAction({ action: 'fullscreen-mode', mode: normalized }).catch(error => {
    console.warn('Could not apply Browser video full screen mode.', error);
  });
}

export async function pauseBrowserMedia(requestImpl = controlRequest) {
  if (!state.ready && !state.playing_audio) return state;
  return browserAction({ action: 'pause_media', auto_mute_fallback: true }, requestImpl).catch(() => state);
}

export async function toggleBrowserPlay(play = null, requestImpl = controlRequest) {
  if (!state.ready && !state.playing_audio) return state;
  const payload = play == null ? { action: 'toggle_play' } : { action: 'toggle_play', play: Boolean(play) };
  return browserAction(payload, requestImpl).catch(() => state);
}

export function syncBrowserEq(curve, requestImpl = controlRequest) {
  if (!curve || typeof curve !== 'object') return;
  const rawSlope = typeof curve.passSlope === 'boolean' ? 12 : Number(curve.passSlope);
  const passSlope = (rawSlope === 12 || rawSlope === 24 || rawSlope === 48) ? rawSlope : 12;
  pendingEqCurve = {
    preamp: Number(curve.preamp) || 0,
    bands: Array.from({ length: 10 }, (_, idx) => Number(curve.bands?.[idx]) || 0),
    q: Array.from({ length: 10 }, (_, idx) => Number(curve.q?.[idx]) || (idx === 0 || idx === 9 ? 1 : Math.SQRT2)),
    highPassHz: Number(curve.highPassHz) || 0,
    lowPassHz: Number(curve.lowPassHz) || 0,
    passSlope,
    bypassed: curve.bypassed === true,
  };
  eqRequestImpl = requestImpl;
  if (!state.ready) return;
  if (eqSyncTimer) return;
  eqSyncTimer = setTimeout(() => {
    eqSyncTimer = 0;
    flushBrowserEq();
  }, EQ_SYNC_DELAY_MS);
}

// One EQ POST in flight at a time; drags that arrive meanwhile coalesce so
// the latest curve is sent after the current one completes. The sequence
// number lets the host drop any request that still arrives out of order.
function flushBrowserEq() {
  if (eqSyncInflight) return;
  const nextCurve = pendingEqCurve;
  if (!nextCurve || !state.ready) return;
  pendingEqCurve = null;
  eqSyncInflight = true;
  eqCmdSeq += 1;
  void browserAction({ action: 'eq', curve: { ...nextCurve, seq: eqCmdSeq } }, eqRequestImpl)
    .catch(() => {})
    .finally(() => {
      eqSyncInflight = false;
      if (pendingEqCurve && !eqSyncTimer && state.ready) flushBrowserEq();
    });
}

export function cancelPendingBrowserVolumeSync() {
  if (volSyncTimer) {
    clearTimeout(volSyncTimer);
    volSyncTimer = 0;
  }
  pendingVolumePct = null;
  volSyncDirty = false;
}

function flushBrowserVolume() {
  if (volSyncInflight) {
    volSyncDirty = true;
    return;
  }
  const nextVol = pendingVolumePct;
  if (nextVol === null || !state.ready) return;
  pendingVolumePct = null;
  volSyncDirty = false;
  volSyncInflight = true;
  volCmdSeq += 1;
  const seq = volCmdSeq;
  const req = volRequestImpl;
  void browserAction({ action: 'volume', volume: nextVol, seq }, req)
    .catch(() => {})
    .finally(() => {
      volSyncInflight = false;
      if ((volSyncDirty || pendingVolumePct !== null) && !volSyncTimer && state.ready) {
        flushBrowserVolume();
      }
    });
}

export function syncBrowserVolume(pct, requestImpl = controlRequest) {
  const num = Number(pct);
  if (!Number.isFinite(num)) return;
  pendingVolumePct = Math.max(0, Math.min(100, Math.round(num)));
  volRequestImpl = requestImpl;
  if (!state.ready) return;
  if (volSyncInflight) {
    volSyncDirty = true;
    return;
  }
  if (volSyncTimer) return;
  volSyncTimer = setTimeout(() => {
    volSyncTimer = 0;
    flushBrowserVolume();
  }, VOL_SYNC_DELAY_MS);
}

function clearPendingBrowserSeek() {
  const alreadySent = seekSyncInflight && pendingSeekSeconds === null;
  const deferred = seekOptimistic && !alreadySent ? deferredSeekState : null;
  if (seekSyncInflight) seekCmdSeq += 1;
  if (seekSyncTimer) {
    clearTimeout(seekSyncTimer);
    seekSyncTimer = 0;
  }
  pendingSeekSeconds = null;
  seekSyncDirty = false;
  seekOptimistic = false;
  deferredSeekState = null;
  return deferred;
}

function applySeekPosition(position) {
  const previous = state;
  state = { ...state, media_position: position };
  mediaSampleAtMs = position != null ? Date.now() : 0;
  notify(previous);
}

export function cancelPendingBrowserSeek() {
  const deferred = clearPendingBrowserSeek();
  if (deferred) applySeekPosition(deferred.media_position);
}

function finishBrowserSeek(response, seq) {
  seekOptimistic = false;
  const deferred = deferredSeekState;
  deferredSeekState = null;
  const responseRev = Number.isFinite(response?.rev) ? response.rev : -1;
  const newerPosition = deferred && (responseRev >= 0
    ? deferred.rev > responseRev
    : deferred.afterSendSeq >= seq);
  const staleResponse = responseRev >= 0 && responseRev < lastNativeRev;
  if (newerPosition || (staleResponse && Object.hasOwn(response, 'media_position'))) {
    // A newer partial poll can advance the revision without superseding the seek position.
    applySeekPosition(newerPosition ? deferred.media_position : response.media_position);
  } else {
    mediaSampleAtMs = state.media_position != null ? Date.now() : 0;
    if (response && !staleResponse) updateState(response);
  }
}

function flushBrowserSeek() {
  if (seekSyncInflight) {
    seekSyncDirty = true;
    return;
  }
  const nextPos = pendingSeekSeconds;
  if (nextPos === null || !state.ready) {
    cancelPendingBrowserSeek();
    return;
  }
  pendingSeekSeconds = null;
  seekSyncDirty = false;
  seekSyncInflight = true;
  seekCmdSeq += 1;
  const seq = seekCmdSeq;
  const req = seekRequestImpl;
  const isLatest = () => seq === seekCmdSeq && !seekSyncDirty && pendingSeekSeconds === null && !seekSyncTimer;
  void browserAction({ action: 'seek', position: nextPos, seq }, req, { skipUpdate: true })
    .then(data => {
      // An earlier seek reply belongs to the previous target, even on hosts
      // that do not report revisions. Only polls can correct the queued one.
      if (!isLatest()) return;
      const response = data?.state && typeof data.state === 'object'
        ? data.state : (data && Object.hasOwn(data, 'available') ? data : null);
      finishBrowserSeek(response, seq);
    })
    .catch(() => {
      if (isLatest()) finishBrowserSeek(null, seq);
    })
    .finally(() => {
      seekSyncInflight = false;
      if ((seekSyncDirty || pendingSeekSeconds !== null) && !seekSyncTimer) {
        flushBrowserSeek();
      }
    });
}

export function seekBrowserMedia(seconds, { immediate = false } = {}, requestImpl = controlRequest) {
  const raw = Number(seconds);
  if (!state.ready || !Number.isFinite(raw) || raw < 0) return;
  const dur = Number(state.media_duration);
  const target = Number.isFinite(dur) && dur > 0 ? Math.max(0, Math.min(dur, raw)) : Math.max(0, raw);
  seekOptimistic = true;
  pendingSeekSeconds = target;
  seekRequestImpl = requestImpl;
  stateSeq += 1;
  const previous = state;
  state = { ...state, media_position: target };
  mediaSampleAtMs = Date.now();
  notify(previous);
  if (immediate) {
    if (seekSyncTimer) {
      clearTimeout(seekSyncTimer);
      seekSyncTimer = 0;
    }
    flushBrowserSeek();
    return;
  }
  if (seekSyncInflight) {
    seekSyncDirty = true;
    return;
  }
  if (seekSyncTimer) return;
  seekSyncTimer = setTimeout(() => {
    seekSyncTimer = 0;
    flushBrowserSeek();
  }, SEEK_SYNC_DELAY_MS);
}

export async function fetchBrowserBookmarks(requestImpl = controlRequest) {
  const data = await requestImpl('/api/v1/browser/bookmarks');
  return Array.isArray(data?.bookmarks) ? data.bookmarks : [];
}

export async function saveBrowserBookmark(entry, requestImpl = controlRequest) {
  return requestImpl('/api/v1/browser/bookmarks/save', { method: 'POST', body: entry });
}

export async function removeBrowserBookmark(id, requestImpl = controlRequest) {
  const data = await requestImpl('/api/v1/browser/bookmarks/remove', { method: 'POST', body: { id } });
  return Array.isArray(data?.bookmarks) ? data.bookmarks : [];
}

export async function reorderBrowserBookmarks(ids, requestImpl = controlRequest) {
  const data = await requestImpl('/api/v1/browser/bookmarks/reorder', { method: 'POST', body: { ids } });
  return Array.isArray(data?.bookmarks) ? data.bookmarks : [];
}

/** Return a reordered copy of `list` moving `fromId` before/after `targetId`, or null if unchanged. */
export function reorderBookmarkList(list, fromId, targetId, { after = false } = {}) {
  if (!Array.isArray(list) || !fromId || !targetId || fromId === targetId) return null;
  const fromIdx = list.findIndex((item) => item?.id === fromId);
  const targetIdx = list.findIndex((item) => item?.id === targetId);
  if (fromIdx < 0 || targetIdx < 0) return null;
  const next = list.slice();
  const [moved] = next.splice(fromIdx, 1);
  let insertAt = next.findIndex((item) => item?.id === targetId);
  if (insertAt < 0) return null;
  if (after) insertAt += 1;
  if (insertAt === fromIdx) return null;
  next.splice(insertAt, 0, moved);
  return next;
}

/** Move bookmark `id` by `delta` (-1 left / +1 right), or null if at boundary. */
export function moveBookmarkByStep(list, id, delta) {
  if (!Array.isArray(list) || !id || !delta) return null;
  const fromIdx = list.findIndex((item) => item?.id === id);
  if (fromIdx < 0) return null;
  const toIdx = fromIdx + (delta > 0 ? 1 : -1);
  if (toIdx < 0 || toIdx >= list.length) return null;
  const next = list.slice();
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return { list: next, index: toIdx };
}

export async function restoreDefaultBrowserBookmarks(requestImpl = controlRequest) {
  const data = await requestImpl('/api/v1/browser/bookmarks/restore-defaults', { method: 'POST', body: {} });
  return Array.isArray(data?.bookmarks) ? data.bookmarks : [];
}

export async function fetchBrowserAudioPcm(sinceSeq = -1, fetchImpl = fetch, { signal } = {}) {
  const query = sinceSeq >= 0 ? `?since=${sinceSeq}` : '';
  const runOnce = async (invalidatedToken = '') => {
    if (invalidatedToken) invalidateControlSession(invalidatedToken);
    const controller = new AbortController();
    const onCallerAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        controller.abort();
      } else {
        signal.addEventListener('abort', onCallerAbort, { once: true });
      }
    }
    const timeoutId = setTimeout(() => controller.abort(), 1500);
    try {
      const session = await getControlSession({ fetchImpl, signal: controller.signal });
      const response = await fetchImpl(`/api/v1/browser/audio-pcm${query}`, {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'X-WorldMedia-Token': session.token },
      });
      if (response.status === 403 || response.status === 204 || !response.ok) {
        return { status: response.status, ok: response.ok, buffer: null, token: session.token };
      }
      const buffer = await response.arrayBuffer();
      return { status: response.status, ok: true, buffer, token: session.token };
    } finally {
      clearTimeout(timeoutId);
      if (signal) signal.removeEventListener('abort', onCallerAbort);
    }
  };
  let attempt = await runOnce('');
  if (attempt.status === 403) {
    attempt = await runOnce(attempt.token);
  }
  if (attempt.status === 204) return null;
  if (!attempt.ok) {
    throw new Error(`PCM fetch failed (${attempt.status})`);
  }
  return attempt.buffer;
}

const previewArtCache = new Map(); // cleanUrl -> { relayUrl, artworkUrl, expiresAt }
const previewArtInflight = new Map();
const PREVIEW_ART_CACHE_MAX = 400;
const PREVIEW_ART_MISS_TTL_MS = 5 * 60_000;

function racePreviewAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    const err = typeof DOMException === 'function'
      ? new DOMException('Preview lookup aborted', 'AbortError')
      : Object.assign(new Error('Preview lookup aborted'), { name: 'AbortError' });
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const err = typeof DOMException === 'function'
        ? new DOMException('Preview lookup aborted', 'AbortError')
        : Object.assign(new Error('Preview lookup aborted'), { name: 'AbortError' });
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((val) => {
      signal.removeEventListener('abort', onAbort);
      resolve(val);
    }, (err) => {
      signal.removeEventListener('abort', onAbort);
      reject(err);
    });
  });
}

export function inferredWebArtworkUrl(raw) {
  const cleanUrl = canonicalWebUrl(raw);
  if (!cleanUrl) return '';
  try {
    const parsed = new URL(cleanUrl);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|m\.)/, '');
    let videoId = '';
    if (host === 'youtu.be') {
      const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) videoId = seg;
    } else if (host === 'youtube.com' || host === 'music.youtube.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parsed.pathname.startsWith('/watch')) {
        const cand = parsed.searchParams.get('v') || '';
        if (/^[A-Za-z0-9_-]{11}$/.test(cand)) videoId = cand;
      } else if (parts.length >= 2 && ['shorts', 'embed', 'live'].includes(parts[0]) && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) {
        videoId = parts[1];
      }
    }
    return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
  } catch (_) {
    return '';
  }
}

export async function fetchBrowserPreviewArtwork(url, itemId = 'browser-preview', { signal, requestImpl = controlRequest } = {}) {
  const cleanUrl = canonicalWebUrl(url);
  if (!cleanUrl) return { relayUrl: '', artworkUrl: '' };
  const cached = previewArtCache.get(cleanUrl);
  if (cached) {
    if (!cached.expiresAt || cached.expiresAt > Date.now()) {
      return { relayUrl: cached.relayUrl, artworkUrl: cached.artworkUrl };
    }
    previewArtCache.delete(cleanUrl);
  }
  if (!previewArtInflight.has(cleanUrl)) {
    const safeItemId = String(itemId || 'browser-preview').slice(0, 512);
    // Shared lookup runs without a single caller's signal so unmounting one
    // tab or redrawing a panel never aborts the preview for another view.
    const promise = requestImpl('/api/v1/browser/preview-artwork', {
      method: 'POST',
      body: { url: cleanUrl, item_id: safeItemId },
    }).then((data) => {
      const result = {
        relayUrl: typeof data?.relay_url === 'string' ? data.relay_url.trim() : '',
        artworkUrl: typeof data?.artwork_url === 'string' ? data.artwork_url.trim() : '',
      };
      if (previewArtCache.size >= PREVIEW_ART_CACHE_MAX) {
        previewArtCache.delete(previewArtCache.keys().next().value);
      }
      previewArtCache.set(cleanUrl, {
        ...result,
        expiresAt: result.relayUrl ? 0 : Date.now() + PREVIEW_ART_MISS_TTL_MS,
      });
      return result;
    }).catch(() => ({ relayUrl: '', artworkUrl: '' })).finally(() => {
      previewArtInflight.delete(cleanUrl);
    });
    previewArtInflight.set(cleanUrl, promise);
  }
  return racePreviewAbort(previewArtInflight.get(cleanUrl), signal);
}

export async function resolveBrowserItemArtwork(item, { signal } = {}) {
  if (!item || typeof item !== 'object') return item;
  const url = webItemUrl(item);
  if (!url) return item;
  const ytArt = inferredWebArtworkUrl(url);
  if (ytArt) {
    item.thumbnail = ytArt;
    return item;
  }
  const preview = await fetchBrowserPreviewArtwork(url, item.id || 'browser-preview', { signal });
  if (preview.relayUrl) {
    item.thumbnail = preview.relayUrl;
    if (preview.artworkUrl) {
      item._extra = { ...(item._extra || {}), artworkUrl: preview.artworkUrl };
    }
  }
  return item;
}

export function isWebBookmarkItem(item) {
  return Boolean(item && (item.source === 'browser' || item.stream_kind === 'web'));
}

export function webItemUrl(item) {
  return String(item?.stream_url || item?.source_url || item?.url || '').trim();
}

export function makeLiveBrowserItem(bState) {
  if (!bState || !bState.url) return null;
  let site = '';
  try { site = new URL(bState.url).hostname.replace(/^www\./i, ''); } catch (_) { site = ''; }
  const rawTitle = String(bState.media_title || bState.title || '').replace(/^\(\d+\)\s+/, '').trim();
  const title = rawTitle || site || 'Browser audio';
  const rawArt = safeBrowserArtworkUrl(bState.artwork || bState.favicon) || inferredWebArtworkUrl(bState.url);
  const base = makeBrowserFavoriteItem({ title, url: bState.url, artwork: rawArt, category: 'Web' });
  if (!base) return null;
  return {
    ...base,
    _extra: {
      ...(base._extra || {}),
      rawArtwork: rawArt,
      browser: {
        site,
        artist: String(bState.artist || '').trim(),
        eqStatus: String(bState.eq_status || 'idle'),
        eqReason: String(bState.eq_reason || ''),
      },
    },
  };
}

export function makeBrowserFavoriteItem({ title, url, artwork = '', category = '' }) {
  const raw = String(url || '').trim();
  const cleanUrl = canonicalWebUrl(raw);
  if (!cleanUrl) return null;
  let host = '';
  try { host = cleanUrl ? new URL(cleanUrl).hostname.replace(/^www\./, '') : 'Web'; } catch (_) { host = 'Web'; }
  const cleanTitle = String(title || '').trim() || host;
  const id = browserFavoriteId(cleanUrl);
  const lowerCat = String(category || '').toLowerCase();
  const type = lowerCat === 'music' ? 'audio' : (lowerCat === 'radio' ? 'radio' : (lowerCat === 'tv' ? 'tv' : 'video'));
  const safeArt = safeBrowserArtworkUrl(artwork) || inferredWebArtworkUrl(cleanUrl);
  return makeItem({
    id,
    title: cleanTitle,
    description: `Opens in the built-in Browser tab (${host}).`,
    source: 'browser',
    type,
    stream_url: cleanUrl,
    stream_kind: 'web',
    thumbnail: safeArt,
    source_url: cleanUrl,
    delivery: 'browser',
    tags: category ? [category.toLowerCase(), 'browser'] : ['browser'],
  });
}
