/**
 * Embedded MPV playback session.
 * The player owns items, bookmarks, and the transport buttons. This module
 * must not import player.js or computer-play.js.
 */

import { emit, subscribe } from './state.js';
import { isVideoSeekKey, seekKeyTarget } from './seek-keys.js';
import { getState } from './state.js';
import {
  controlMpv, getMpvPlayerStatus, loadMpvVideo, normalizeMpvBounds, seekMpv, setMpvBounds, setMpvPicture, stopMpv,
} from './mpv-client.js';

export const MPV_POLL_MS = 250;
export const MPV_SCRUB_CHANGE = 'mpv-scrub-change';
// A seek reply acknowledges the command, before observed time-pos necessarily changes.
const SEEK_SETTLE_MS = 1500;

let bridge = null;
let generation = 0;
let live = false;
let sessionActive = false;
let snapshot = null;
let nativeSnapshot = null;
let observedPosition = null;
let resume = null;
let pollTimer = 0;
let transportRevision = 0;
let pendingTransport = 0;
let pendingStop;
let pendingSeek = null;
let scrub = null;
let eofSeen = false;
let dblclickSeen = null;
let lastBounds = null;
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
  return scrub !== null;
}

export function getMpvScrubPosition() {
  return scrub?.position ?? null;
}

export function subscribeMpvPlayback(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function bindMpvPlayback(next) {
  unbindSurface();
  lastBounds = null;
  bridge = next || null;
  if (!bridge) return;
  let bound = true;
  const stops = [];
  const onImmediate = () => { if (bound) void syncMpvSurface({ immediate: true }); };
  const onCoalesced = () => { if (bound) void syncMpvSurface({ immediate: false }); };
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
  add(win, 'focus', onImmediate);
  add(win, 'pagehide', () => { lastBounds = null; });
  add(win, 'pageshow', onImmediate);
  add(doc, 'visibilitychange', onImmediate);
  add(win, 'scroll', onImmediate, true);
  add(doc, 'fullscreenchange', onImmediate);
  add(doc, 'toggle', onImmediate, true);
  for (const type of ['pointerdown', 'pointerup', 'focusin', 'focusout', 'change', 'keyup']) {
    add(doc, type, onCoalesced, true);
  }
  const onSelectInteraction = (event) => {
    // The select's default action may change :open after event dispatch.
    if (event.target?.closest?.('select')) setTimeout(onImmediate, 0);
  };
  for (const type of ['pointerdown', 'click', 'keydown']) add(doc, type, onSelectInteraction, true);
  add(doc, 'keydown', onMpvKeydown);
  const Observer = globalThis.MutationObserver;
  const host = doc?.body || doc?.getElementById?.('modal-host');
  if (typeof Observer === 'function' && host) {
    try {
      const observer = new Observer(() => onImmediate());
      stops.push(() => observer.disconnect());
      observer.observe(host, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['hidden', 'open', 'class', 'data-mode', 'data-wide-waveform', 'data-floating', 'data-dock-position'],
      });
      // Position-only rail and Tuner changes update custom properties on #app.
      const app = doc.getElementById?.('app');
      if (app) {
        const layout = new Observer(onImmediate);
        stops.push(() => layout.disconnect());
        layout.observe(app, { attributes: true, attributeFilter: ['style'] });
      }
    } catch (_) { /* a fake document can refuse observation */ }
  }
  const ResizeObs = globalThis.ResizeObserver;
  const dock = doc?.getElementById?.('video-dock');
  if (typeof ResizeObs === 'function' && dock) {
    try {
      const observer = new ResizeObs(onImmediate);
      stops.push(() => observer.disconnect());
      observer.observe(dock);
      const stage = doc.getElementById('video-el');
      if (stage) observer.observe(stage);
      // The drawer moves the dock even when its own dimensions stay fixed.
      const view = doc.getElementById('view-host');
      if (view) {
        const clearance = new ResizeObs(onCoalesced);
        clearance.observe(view);
        stops.push(() => clearance.disconnect());
      }
      add(doc.getElementById('app'), 'transitionend', event => {
        if (event.propertyName === '--player-h') onImmediate();
      });
    } catch (_) { /* measuring is optional when resize observation is missing */ }
  }
  unbindSurface = () => {
    bound = false;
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
  if (!sessionActive || event.defaultPrevented || event.isComposing) return;
  const arrow = isVideoSeekKey(event);
  if (event.repeat && !arrow) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (bridge?.overlayOpen?.()) return;
  if (typingTarget(event.target)) return;
  if (event.key === 'Escape' && globalThis.document?.fullscreenElement?.id === 'video-dock') {
    event.preventDefault();
    void bridge?.toggleFullscreen?.();
    return;
  }
  if (event.target?.tagName === 'BUTTON' || event.target?.closest?.('button, a[href], [role="button"]')) return;
  if (arrow) seekMpvByKey(event);
  else if (event.key === ' ' || event.key === 'Spacebar') {
    event.preventDefault?.();
    bridge?.togglePlay?.();
  }
}

export function syncMpvSurface({ immediate = true } = {}) {
  if (!mpvLoadIsLive() || !bridge?.stageRect) return Promise.resolve();
  const stage = bridge.stageRect();
  if (!sessionActive) return Promise.resolve();
  // A minimized viewport says nothing about whether the dock should show.
  // Forget the cache so even a poll can recover after a missed window event.
  if (stage == null) {
    lastBounds = null;
    return Promise.resolve();
  }
  const bounds = normalizeMpvBounds(stage);
  const key = JSON.stringify(bounds);
  if (lastBounds?.key === key) return lastBounds.pending;
  const write = { key };
  lastBounds = write;
  write.pending = setMpvBounds(bounds, { immediate: immediate || !bounds.visible }).then(status => {
    if (lastBounds !== write) return;
    if (bounds.visible ? status?.visible !== true : status?.visible === true) lastBounds = null;
    else if (bounds.visible) bridge?.onSurfaceShown?.();
  }).catch(() => {
    if (lastBounds === write) lastBounds = null;
  });
  return write.pending;
}

function patchSnapshot(partial) {
  snapshot = { ...(snapshot || {}), ...partial };
  notify();
}

function pictureValues({ brightness, contrast, saturation, hue, fit }) {
  return { brightness, contrast, saturation, hue, fit };
}

export function updateMpvPicture(picture) {
  if (live) void setMpvPicture(pictureValues(picture)).catch(() => {});
}

export function controlMpvPlayback(payload) {
  if (!sessionActive) return Promise.resolve();
  // A stale poll must not restart the visual signal after mute or volume zero.
  const changesTransport = ['pause', 'play', 'mute', 'volume'].includes(payload?.action);
  const revision = changesTransport ? ++transportRevision : 0;
  if (revision) pendingTransport = revision;
  if (payload?.action === 'pause') {
    snapshot = { ...snapshot, paused: true, playing: false };
    flushMpvResume();
    notify();
  } else if (payload?.action === 'play') patchSnapshot({ paused: false, playing: true, eof: false, buffering: false });
  else if (payload?.action === 'volume' && payload.value != null) patchSnapshot({ volume: payload.value });
  else if (payload?.action === 'mute') patchSnapshot({ muted: payload.muted === true });
  else if (payload?.action === 'audio_track') patchSnapshot({ current_audio: payload.id });
  else if (payload?.action === 'sub_track') patchSnapshot({ current_subtitle: payload.id === false ? null : payload.id });
  bridge?.syncTransport?.();
  return controlMpv(payload).catch(() => {}).finally(() => {
    if (revision && pendingTransport === revision) pendingTransport = 0;
  });
}

export async function setMpvFlipH(flipped) {
  if (!sessionActive) return;
  const token = generation;
  try {
    const res = await controlMpv({ action: 'flip_h', flipped: Boolean(flipped) });
    if (generation === token && typeof res?.flip_h === 'boolean') {
      // Discard polls begun before this acknowledgement.
      transportRevision++;
      patchSnapshot({ flip_h: res.flip_h });
    }
    return res;
  } catch (error) {
    if (generation === token) notify();
    throw error;
  }
}

function isMpvSeekable() {
  const duration = Number(snapshot?.duration);
  return Boolean(sessionActive && snapshot?.seekable !== false && Number.isFinite(duration) && duration > 0);
}

export function seekMpvByDelta(deltaSeconds) {
  if (!isMpvSeekable() || !Number.isFinite(deltaSeconds) || deltaSeconds === 0) return false;
  const position = pendingSeek?.target ?? snapshot?.position;
  const duration = Number(snapshot?.duration);
  if (!Number.isFinite(position)) return false;
  const target = Math.max(0, Math.min(duration, position + deltaSeconds));
  void seekMpvPlayback(target, { immediate: true });
  return true;
}

export function seekMpvByKey(event) {
  if (!isMpvSeekable()) return;
  const position = pendingSeek?.target ?? snapshot?.position;
  const target = seekKeyTarget(event, position, Number(snapshot?.duration));
  if (target != null) void seekMpvPlayback(target, { immediate: !event.repeat });
}

export function noteMpvScrub(seconds, owner) {
  const value = Number(seconds);
  const duration = Number(snapshot?.duration);
  if (!isMpvSeekable() || !Number.isFinite(value) || value < 0 || (scrub && scrub.owner !== owner)) return;
  const position = Math.min(value, duration);
  if (scrub?.position === position) return;
  scrub = { owner, position };
  bridge?.syncScrub?.(position);
  emit(MPV_SCRUB_CHANGE);
}

export function seekMpvPlayback(seconds, options = {}) {
  const value = Number(seconds);
  if (!isMpvSeekable() || scrub || !Number.isFinite(value) || value < 0) return Promise.resolve();
  const target = Math.min(value, Number(snapshot.duration));
  const seek = { target, acknowledged: null };
  pendingSeek = seek;
  patchSnapshot({ position: target });
  bridge?.syncTransport?.();
  return seekMpv(target, options).then(() => {
    seek.acknowledged = Date.now();
  }, () => {
    if (pendingSeek !== seek) return;
    pendingSeek = null;
    patchSnapshot({ position: observedPosition });
    bridge?.syncTransport?.();
  });
}

export function endMpvScrub(cancel, owner) {
  if (!scrub || scrub.owner !== owner) return;
  const target = scrub.position;
  scrub = null;
  if (cancel || !isMpvSeekable()) {
    bridge?.syncTransport?.();
    emit(MPV_SCRUB_CHANGE);
  } else {
    void seekMpvPlayback(target, { immediate: true });
  }
}

// Only a poll started after the latest command completed can confirm it.
// Allow normal forward playback and frame rounding, with a bounded fallback
// for files whose timestamps cannot land exactly on the requested frame.
function confirmSeek(polledSeek, status) {
  if (!pendingSeek || pendingSeek !== polledSeek) return;
  const elapsed = Date.now() - polledSeek.acknowledged;
  const delta = status.position - polledSeek.target;
  const advance = status.paused ? 0 : elapsed / 1000 * (status.speed || 1);
  if (elapsed >= SEEK_SETTLE_MS || (Number.isFinite(status.position) && delta >= -0.1 && delta <= advance + 0.1)) {
    pendingSeek = null;
  }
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
}

function saveResume(force) {
  if (!resume || snapshot?.position == null || snapshot.video_ready === false) return;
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
  const schedule = () => {
    if (token === generation && sessionActive) pollTimer = setTimeout(tick, MPV_POLL_MS);
  };
  const tick = async () => {
    if (token !== generation || !sessionActive) return;
    // Retry a denied show or remeasure a temporarily clipped opening even
    // if transport is busy or the next status response is delayed.
    if (!lastBounds || bridge?.awaitingSurface?.()) void syncMpvSurface({ immediate: true });
    if (pendingTransport) return schedule();
    try {
      const revision = transportRevision;
      const polledSeek = pendingSeek?.acknowledged != null ? pendingSeek : null;
      const next = await getMpvPlayerStatus();
      if (token !== generation || !sessionActive) return;
      if (revision !== transportRevision) return schedule();
      if (!next) throw new Error('MPV status is unavailable');
      if (next.running === false || (!next.active && next.error) || (next.active === false && next.item_id === null)) {
        bridge?.onDisconnect?.(next);
        return;
      }
      observedPosition = next.position;
      // A native seek or pause should publish the new bookmark immediately,
      // even if a recent pause consumed the normal periodic save interval.
      const jumped = Math.abs(next.position - nativeSnapshot?.position) > 5;
      const pauseChanged = next.paused === true
        && (nativeSnapshot?.paused !== true || nativeSnapshot?.position !== next.position);
      confirmSeek(polledSeek, next);
      const settled = !pendingSeek && !isMpvScrubbing();
      if (settled) nativeSnapshot = next;
      snapshot = pendingSeek ? { ...next, position: pendingSeek.target, eof: false } : next;
      if (settled && next.eof === true && !eofSeen) {
        eofSeen = true;
        const saved = resume;
        resume = null;
        try { saved?.clear?.(true); } catch (_) { /* bookmark cleanup must not block the queue */ }
        notify();
        bridge?.onEof?.();
        return;
      }
      noteDblclick(next.dblclick_seq, next.native_fullscreen_seq);
      if (settled && (pauseChanged || !next.paused)) saveResume(pauseChanged || jumped);
      bridge?.syncTransport?.();
      // Apply newly available picture dimensions before measuring the panel.
      void syncMpvSurface();
      bridge?.syncTracks?.(snapshot);
      notify();
    } catch (_) { /* the next poll retries a dropped status */ }
    schedule();
  };
  schedule();
}

export async function beginMpvPlayback(spec) {
  flushMpvResume();
  const token = ++generation;
  pendingTransport = 0;
  lastBounds = null;
  live = true;
  sessionActive = false;
  snapshot = null;
  nativeSnapshot = null;
  observedPosition = null;
  resume = null;
  stopPoll();
  pendingSeek = null;
  scrub = null;
  eofSeen = false;
  dblclickSeen = null;
  void syncMpvSurface();
  notify();
  try {
    const picture = spec.picture?.();
    const payload = {
      ...spec.payload,
      keep_awake: getState().settings?.keepMonitorAwake !== false,
      ...(picture ? { picture: pictureValues(picture) } : {}),
    };
    const data = await loadMpvVideo(payload);
    if (token !== generation) {
      // A released session can still answer after stop. A replacement owns its own load.
      if (!live && (data?.active === true || data?.playing === true)) void stopMpv().catch(() => {});
      return 'superseded';
    }
    if (data?.cancelled || (spec.still && !spec.still())) {
      sessionActive = false;
      live = false;
      resume = null;
      snapshot = null;
      bridge?.hideStage?.();
      bridge?.clearTracks?.();
      notify();
      if (data?.active === true || data?.playing === true) void stopMpv().catch(() => {});
      else if (!data?.cancelled) await stopMpv().catch(() => {});
      return 'superseded';
    }
    sessionActive = true;
    snapshot = data && typeof data === 'object' ? data : {};
    nativeSnapshot = snapshot;
    observedPosition = snapshot.position;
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
    // HTML playback takes over the same loading dock when this selection
    // still owns it. A superseded load releases the dock outright.
    const fallback = !spec.still || spec.still();
    bridge?.hideStage?.({ keepVideo: fallback });
    bridge?.clearTracks?.();
    notify();
    await stopMpv().catch(() => {});
    return fallback && token === generation ? 'fallback' : 'superseded';
  }
}

export function releaseMpvPlayback({ beforeFirstFrame = false } = {}) {
  if (!live && !sessionActive) return pendingStop;
  // A buffering snapshot can still report zero for a resumed file.
  if (!beforeFirstFrame) flushMpvResume();
  generation += 1;
  lastBounds = null;
  live = false;
  sessionActive = false;
  stopPoll();
  pendingSeek = null;
  scrub = null;
  eofSeen = false;
  dblclickSeen = null;
  snapshot = null;
  nativeSnapshot = null;
  observedPosition = null;
  resume = null;
  bridge?.hideStage?.();
  bridge?.clearTracks?.();
  notify();
  // HTML playback waits here, even if a second selection arrives while MPV stops.
  const stopping = stopMpv().catch(() => {}).finally(() => {
    if (pendingStop === stopping) pendingStop = null;
  });
  pendingStop = stopping;
  return stopping;
}

export function resetMpvPlaybackForTests() {
  generation += 1;
  live = false;
  sessionActive = false;
  stopPoll();
  unbindSurface();
  lastBounds = null;
  bridge = null;
  snapshot = null;
  nativeSnapshot = null;
  observedPosition = null;
  resume = null;
  pendingStop = null;
  pendingSeek = null;
  scrub = null;
  eofSeen = false;
  dblclickSeen = null;
  listeners.clear();
}
