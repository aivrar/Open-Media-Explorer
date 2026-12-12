/**
 * Embedded MPV playback session.
 * The player owns items, bookmarks, and the transport buttons. This module
 * must not import player.js or computer-play.js.
 */

import { subscribe } from './state.js';
import {
  controlMpv, getMpvPlayerStatus, loadMpvVideo, normalizeMpvBounds, seekMpv, setMpvBounds, stopMpv,
} from './mpv-client.js';

export const MPV_POLL_MS = 250;

let bridge = null;
let generation = 0;
let live = false;
let sessionActive = false;
let snapshot = null;
let nativeSnapshot = null;
let resume = null;
let pollTimer = 0;
let scrubbing = false;
let scrubPosition = null;
let eofSeen = false;
let dblclickSeen = null;
let boundsKey = '';
let unbindSurface = () => {};
const listeners = new Set();

function notify() {
  for (const listener of listeners) {
    try { listener(snapshot); } catch (_) { /* a view must not break playback */ }
  }
}

function stopPoll() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = 0;
  }
}

function hiddenBounds() {
  return normalizeMpvBounds({ left: 0, top: 0, width: 0, height: 0, visible: false });
}

export function isMpvPlaybackActive() {
  return sessionActive;
}

export function mpvLoadIsLive() {
  return live || sessionActive;
}

export function getMpvSnapshot() {
  return snapshot ? { ...snapshot } : null;
}

export function isMpvScrubbing() {
  return scrubbing;
}

export function getMpvScrubPosition() {
  return scrubPosition;
}

export function subscribeMpvPlayback(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function bindMpvPlayback(next) {
  unbindSurface();
  bridge = next || null;
  if (!bridge) return;
  const stops = [];
  const onImmediate = () => { void syncMpvSurface({ immediate: true }); };
  const onCoalesced = () => { void syncMpvSurface({ immediate: false }); };
  stops.push(subscribe('mode-change', (mode) => {
    if (mode === 'browser' || mode === 'settings') onImmediate();
    else queueMicrotask(onImmediate);
  }));
  const add = (target, type, fn, options) => {
    if (typeof target?.addEventListener !== 'function') return;
    target.addEventListener(type, fn, options);
    stops.push(() => target.removeEventListener(type, fn, options));
  };
  const win = globalThis.window;
  const doc = globalThis.document;
  add(win, 'resize', onImmediate);
  add(win, 'scroll', onImmediate, true);
  add(doc, 'fullscreenchange', onImmediate);
  add(doc, 'toggle', onImmediate, true);
  for (const type of ['pointerdown', 'pointerup', 'focusin', 'focusout', 'change', 'keyup']) {
    add(doc, type, onCoalesced, true);
  }
  add(doc, 'keydown', onMpvKeydown);
  const Observer = globalThis.MutationObserver;
  const host = doc?.body || doc?.getElementById?.('modal-host');
  if (typeof Observer === 'function' && host) {
    try {
      const observer = new Observer(() => onImmediate());
      observer.observe(host, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['hidden', 'open', 'class', 'data-mode', 'data-wide-waveform', 'data-floating'],
      });
      // Position-only rail and Tuner changes update custom properties on #app.
      const app = doc.getElementById?.('app');
      if (app) {
        const layout = new Observer(onImmediate);
        layout.observe(app, { attributes: true, attributeFilter: ['style'] });
        stops.push(() => layout.disconnect());
      }
      stops.push(() => observer.disconnect());
    } catch (_) { /* a fake document can refuse observation */ }
  }
  const ResizeObs = globalThis.ResizeObserver;
  const dock = doc?.getElementById?.('video-dock');
  if (typeof ResizeObs === 'function' && dock) {
    try {
      const observer = new ResizeObs(onImmediate);
      observer.observe(dock);
      const stage = doc.getElementById('video-el');
      if (stage) observer.observe(stage);
      stops.push(() => observer.disconnect());
    } catch (_) { /* measuring is optional when resize observation is missing */ }
  }
  unbindSurface = () => {
    for (const stop of stops.splice(0)) {
      try { stop(); } catch (_) { /* already gone */ }
    }
    unbindSurface = () => {};
  };
}

function typingTarget(target) {
  const tag = String(target?.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true;
}

function onMpvKeydown(event) {
  if (!sessionActive || event.repeat || event.defaultPrevented) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (bridge?.overlayOpen?.()) return;
  if (event.key === 'Escape' && globalThis.document?.fullscreenElement?.id === 'video-dock') {
    event.preventDefault();
    void bridge?.toggleFullscreen?.();
    return;
  }
  if (typingTarget(event.target) || event.target?.closest?.('button, a[href], [role="button"]')) return;
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && event.target?.id === 'video-dock') {
    const step = (event.shiftKey ? 1 : 5) * (event.key === 'ArrowLeft' ? -1 : 1);
    const duration = Number(snapshot?.duration);
    if (!(duration > 0)) return;
    event.preventDefault();
    void seekMpvPlayback(Math.max(0, Math.min(duration, Number(snapshot.position) + step)), { immediate: true });
  } else if (event.key === ' ' || event.key === 'Spacebar') {
    event.preventDefault?.();
    bridge?.togglePlay?.();
  }
}

export function syncMpvSurface({ immediate = true } = {}) {
  if (!sessionActive) return Promise.resolve();
  const bounds = bridge?.stageRect?.() || hiddenBounds();
  const key = JSON.stringify(bounds);
  if (boundsKey === key) return Promise.resolve();
  boundsKey = key;
  return setMpvBounds(bounds, { immediate }).catch(() => {
    if (boundsKey === key) boundsKey = '';
  });
}

function patchSnapshot(partial) {
  snapshot = { ...(snapshot || {}), ...partial };
  notify();
}

export function controlMpvPlayback(payload) {
  if (!sessionActive) return Promise.resolve();
  if (payload?.action === 'pause') {
    patchSnapshot({ paused: true, playing: false });
    flushMpvResume();
  } else if (payload?.action === 'play') patchSnapshot({ paused: false, playing: true, eof: false, buffering: false });
  else if (payload?.action === 'volume' && payload.value != null) patchSnapshot({ volume: payload.value });
  else if (payload?.action === 'mute') patchSnapshot({ muted: payload.muted === true });
  else if (payload?.action === 'audio_track') patchSnapshot({ current_audio: payload.id });
  else if (payload?.action === 'sub_track') patchSnapshot({ current_subtitle: payload.id === false ? null : payload.id });
  bridge?.syncTransport?.();
  return controlMpv(payload).catch(() => {});
}

export function noteMpvScrub(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return;
  scrubbing = true;
  scrubPosition = value;
  if (snapshot) patchSnapshot({ position: value });
}

export function seekMpvPlayback(seconds, options = {}) {
  const value = Number(seconds);
  if (!sessionActive || !Number.isFinite(value) || value < 0) return Promise.resolve();
  if (snapshot) snapshot = { ...snapshot, position: value };
  return seekMpv(value, options).catch(() => {});
}

export function endMpvScrub(seconds) {
  scrubbing = false;
  scrubPosition = null;
  return seekMpvPlayback(seconds, { immediate: true });
}

function noteDblclick(seq, nativeSeq) {
  if (seq == null) return;
  if (dblclickSeen === null) {
    dblclickSeen = seq;
    return;
  }
  if (seq === dblclickSeen) return;
  dblclickSeen = seq;
  if (seq !== nativeSeq) void bridge?.toggleFullscreen?.();
  void syncMpvSurface({ immediate: true });
}

function saveResume(force) {
  if (!resume || snapshot?.position == null) return;
  const position = Number(snapshot.position);
  const duration = Number(snapshot.duration);
  if (!Number.isFinite(position) || position < 0) return;
  resume.save({
    currentTime: position,
    duration: Number.isFinite(duration) ? duration : 0,
    paused: snapshot.paused === true || snapshot.playing !== true,
  }, force === true);
}

export function flushMpvResume() {
  if (!sessionActive) return;
  saveResume(true);
}

function startPoll(token) {
  stopPoll();
  const tick = async () => {
    if (token !== generation || !sessionActive) return;
    try {
      const next = await getMpvPlayerStatus();
      if (token !== generation || !sessionActive) return;
      if (!next) throw new Error('MPV status is unavailable');
      if (next.running === false || next.error && !next.active) {
        bridge?.onDisconnect?.(next);
        return;
      }
      // A native seek or pause should publish the new bookmark immediately,
      // even if a recent pause consumed the normal periodic save interval.
      const jumped = Math.abs(next.position - nativeSnapshot?.position) > 5;
      const pauseChanged = next.paused === true
        && (nativeSnapshot?.paused !== true || nativeSnapshot?.position !== next.position);
      if (!scrubbing) nativeSnapshot = next;
      const scrubbed = scrubbing ? scrubPosition : null;
      snapshot = scrubbed == null ? next : { ...next, position: scrubbed };
      if (next.eof === true && !eofSeen) {
        eofSeen = true;
        const saved = resume;
        resume = null;
        try { saved?.clear?.(true); } catch (_) { /* bookmark cleanup must not block the queue */ }
        notify();
        bridge?.onEof?.();
        return;
      }
      noteDblclick(next.dblclick_seq, next.native_fullscreen_seq);
      void syncMpvSurface();
      if (!scrubbing && (pauseChanged || !next.paused)) saveResume(pauseChanged || jumped);
      bridge?.syncTransport?.();
      bridge?.syncTracks?.(snapshot);
      notify();
    } catch (_) { /* the next poll retries a dropped status */ }
    if (token === generation && sessionActive) pollTimer = setTimeout(tick, MPV_POLL_MS);
  };
  pollTimer = setTimeout(tick, MPV_POLL_MS);
}

export async function beginMpvPlayback(spec) {
  flushMpvResume();
  const token = ++generation;
  boundsKey = '';
  live = true;
  sessionActive = false;
  snapshot = null;
  nativeSnapshot = null;
  resume = null;
  stopPoll();
  scrubbing = false;
  scrubPosition = null;
  eofSeen = false;
  dblclickSeen = null;
  notify();
  try {
    const data = await loadMpvVideo(spec.payload);
    if (token !== generation) return 'superseded';
    if (spec.still && !spec.still()) {
      sessionActive = false;
      live = false;
      resume = null;
      snapshot = null;
      notify();
      await stopMpv().catch(() => {});
      return 'superseded';
    }
    sessionActive = true;
    snapshot = data && typeof data === 'object' ? data : {};
    nativeSnapshot = snapshot;
    resume = spec.resume || null;
    dblclickSeen = snapshot.dblclick_seq == null ? null : snapshot.dblclick_seq;
    spec.adopt?.(snapshot);
    startPoll(token);
    void syncMpvSurface({ immediate: true });
    notify();
    return 'started';
  } catch (_) {
    if (token !== generation) return 'superseded';
    sessionActive = false;
    live = false;
    resume = null;
    snapshot = null;
    nativeSnapshot = null;
    eofSeen = false;
    await stopMpv().catch(() => {});
    if (token !== generation) return 'superseded';
    bridge?.hideStage?.();
    bridge?.clearTracks?.();
    notify();
    return 'fallback';
  }
}

export function releaseMpvPlayback() {
  if (!live && !sessionActive) return;
  flushMpvResume();
  generation += 1;
  boundsKey = '';
  live = false;
  sessionActive = false;
  stopPoll();
  scrubbing = false;
  scrubPosition = null;
  eofSeen = false;
  dblclickSeen = null;
  snapshot = null;
  nativeSnapshot = null;
  resume = null;
  bridge?.hideStage?.();
  bridge?.clearTracks?.();
  notify();
  void stopMpv().catch(() => {});
}

export function resetMpvPlaybackForTests() {
  generation += 1;
  live = false;
  sessionActive = false;
  stopPoll();
  unbindSurface();
  bridge = null;
  snapshot = null;
  nativeSnapshot = null;
  resume = null;
  scrubbing = false;
  scrubPosition = null;
  eofSeen = false;
  dblclickSeen = null;
  listeners.clear();
}
