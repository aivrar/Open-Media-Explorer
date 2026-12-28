/** Horizontal video mirroring, upright captions and relative seeks. */
import { getState } from './state.js';
import { isComputerItem } from './item-model.js';
import {
  getBrowserState, getBrowserTimeline, seekBrowserMedia, setBrowserVideoFlip,
} from './browser-client.js';
import {
  getMpvSnapshot, isMpvPlaybackActive, mpvLoadIsLive, seekMpvByDelta, setMpvFlipH,
} from './mpv-playback.js';
import { $ } from './player-ui.js';
import { isHtmlMediaSeekable } from './player-timeline.js';

export function createVideoFlipController(ctx) {
  const { shared, isBrowserLeadingBar, getActiveEl } = ctx;

  let localVideoFlipped = false;
  let localFlipSeq = 0;
  let mpvFlipInflight = false;
  let queuedFlip = null;
  const mirroredCueTracks = new Set();
  let mirroredTrackList = null;
  let clearingBrowserFlip = false;

  function hasLocalVideo() {
    // The HTML element also serves as the native stage's layout placeholder.
    // During a fade it may still be visible after an audio item takes over.
    return Boolean(shared.currentItem && (mpvLoadIsLive() || (shared.elements?.video && !shared.elements.video.hidden && !ctx.videoDock.cancelVideoFade)));
  }

  function hasBrowserVideo() {
    return isBrowserLeadingBar() && getBrowserState().media_has_video === true;
  }

  function isVideoFlipActive() {
    return !shared.currentItem && isBrowserLeadingBar()
      ? getBrowserState().video_flipped === true : localVideoFlipped;
  }

  function renderFlippedCues() {
    const overlay = shared.elements.videoFlipCues;
    if (!overlay) return;
    const lines = [];
    for (const track of mirroredCueTracks) {
      for (const cue of Array.from(track.activeCues || [])) {
        const text = cue.getCueAsHTML?.()?.textContent ?? cue.text;
        if (!text) continue;
        const line = document.createElement('div');
        line.className = 'video-flip-cue-line';
        line.textContent = text;
        lines.push(line);
      }
    }
    overlay.replaceChildren(...lines);
    overlay.hidden = !lines.length;
  }

  function syncMirroredTracks() {
    const tracks = new Set(Array.from(mirroredTrackList || []));
    for (const track of mirroredCueTracks) {
      if (tracks.has(track) && track.mode !== 'disabled') continue;
      track.removeEventListener('cuechange', renderFlippedCues);
      mirroredCueTracks.delete(track);
      if (track.mode === 'hidden') track.mode = 'disabled';
    }
    for (const track of tracks) {
      if (track.mode !== 'showing' || !['captions', 'subtitles'].includes(track.kind)) continue;
      mirroredCueTracks.add(track);
      track.addEventListener('cuechange', renderFlippedCues);
      track.mode = 'hidden';
    }
    renderFlippedCues();
  }

  const mirrorEvents = ['change', 'addtrack', 'removetrack'];

  function clearFlippedVideoCaptions({ restore = true } = {}) {
    for (const type of mirrorEvents) mirroredTrackList?.removeEventListener?.(type, syncMirroredTracks);
    mirroredTrackList = null;
    for (const track of mirroredCueTracks) {
      track.removeEventListener('cuechange', renderFlippedCues);
      if (!restore) track.mode = 'disabled';
      else if (track.mode === 'hidden') track.mode = 'showing';
    }
    mirroredCueTracks.clear();
    renderFlippedCues();
  }

  function resetVideoTracks() {
    clearFlippedVideoCaptions({ restore: false });
    shared.computerTracks?.reset();
  }

  function syncHtmlVideoFlip(flipped) {
    const video = shared.elements?.video;
    if (!video) return;
    video.classList.toggle('is-flipped-x', flipped);
    video.controls = !flipped;
    if (flipped) video.setAttribute('tabindex', '0');
    else video.removeAttribute('tabindex');
    if (!flipped) {
      if (mirroredTrackList) clearFlippedVideoCaptions();
      return;
    }
    if (mirroredTrackList !== video.textTracks) {
      clearFlippedVideoCaptions({ restore: false });
      mirroredTrackList = video.textTracks;
      for (const type of mirrorEvents) mirroredTrackList?.addEventListener?.(type, syncMirroredTracks);
    }
    syncMirroredTracks();
  }

  function syncVideoFlipSurface() {
    syncHtmlVideoFlip(localVideoFlipped && hasLocalVideo() && !mpvLoadIsLive());
    syncSkipAndFlipControls();
  }

  function applyLocalVideoFlip(next) {
    const prev = localVideoFlipped;
    const seq = ++localFlipSeq;
    localVideoFlipped = Boolean(next);
    syncVideoFlipSurface();
    if (!isMpvPlaybackActive()) return;
    queuedFlip = { next, prev, seq };
    if (!mpvFlipInflight) void sendQueuedFlips();
  }

  async function sendQueuedFlips() {
    mpvFlipInflight = true;
    try {
      while (queuedFlip && isMpvPlaybackActive()) {
        const { next, prev, seq } = queuedFlip;
        queuedFlip = null;
        try {
          const res = await setMpvFlipH(next);
          if (seq === localFlipSeq && typeof res?.flip_h === 'boolean') localVideoFlipped = res.flip_h;
        } catch {
          if (seq !== localFlipSeq) continue;
          const confirmed = getMpvSnapshot()?.flip_h;
          localVideoFlipped = typeof confirmed === 'boolean' ? confirmed : prev;
        }
      }
    } finally {
      queuedFlip = null;
      mpvFlipInflight = false;
      syncSkipAndFlipControls();
    }
  }

  function setTransportVisible(button, visible) {
    if (!button) return;
    if (button.hidden !== !visible) button.hidden = !visible;
    if (button.disabled !== !visible) button.disabled = !visible;
  }

  function syncSkipAndFlipControls() {
    const { settings } = getState();
    const { seek, skipBack, skipForward, flip, fullscreenFlip } = shared.elements;
    const browser = isBrowserLeadingBar();
    const seekable = !seek.disabled && !seek.classList.contains('is-live')
      && !seek.classList.contains('is-no-length')
      && (browser || isMpvPlaybackActive() || (shared.currentItem && isHtmlMediaSeekable(getActiveEl())));
    const showSkip = settings?.showSkipButtons !== false && seekable;
    setTransportVisible(skipBack, showSkip);
    setTransportVisible(skipForward, showSkip);
    if (browser && !hasBrowserVideo() && getBrowserState().video_flipped && !clearingBrowserFlip) {
      clearingBrowserFlip = true;
      void setBrowserVideoFlip(false).catch(() => {}).finally(() => { clearingBrowserFlip = false; });
    }
    if (!flip && !fullscreenFlip) return;
    const showFlip = settings?.showVideoFlipButton !== false && (browser ? hasBrowserVideo() : hasLocalVideo());
    const active = showFlip && isVideoFlipActive();
    syncFlipButton(flip, showFlip, active);
    syncFlipButton(fullscreenFlip, showFlip && !browser && !mpvLoadIsLive()
      && document.fullscreenElement === $('video-dock'), active);
  }

  function syncFlipButton(button, visible, active) {
    if (!button) return;
    setTransportVisible(button, visible);
    if (button.getAttribute('aria-pressed') === String(active)) return;
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? 'Flip video horizontally: On' : 'Flip video horizontally';
    button.setAttribute('aria-label', button.title);
  }

  function toggleVideoFlip() {
    if (!shared.currentItem && isBrowserLeadingBar()) {
      if (!hasBrowserVideo()) return false;
      const next = !isVideoFlipActive();
      void setBrowserVideoFlip(next).catch(() => {});
      syncSkipAndFlipControls();
      return next;
    }
    if (!hasLocalVideo()) return false;
    applyLocalVideoFlip(!localVideoFlipped);
    return localVideoFlipped;
  }

  function skipPlaybackBy(deltaSeconds) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return false;
    if (isMpvPlaybackActive()) return seekMpvByDelta(deltaSeconds);
    if (!shared.currentItem && isBrowserLeadingBar()) {
      const { seekable, duration, position } = getBrowserTimeline();
      if (!seekable || !(duration > 0)) return false;
      const target = Math.max(0, Math.min(duration, position + deltaSeconds));
      seekBrowserMedia(target, { immediate: true });
      ctx.transport.syncPlaybackUi('browser-seek');
      return true;
    }
    if (!shared.currentItem) return false;
    const el = getActiveEl();
    if (!isHtmlMediaSeekable(el) || el.error || shared.elements.seek.disabled || shared.elements.seek.classList.contains('is-live')) return false;
    const local = isComputerItem(shared.currentItem);
    const position = local ? ctx.computer.computerPosition(el) : Number(el.currentTime);
    const duration = local ? ctx.computer.computerDuration(el) : Number(el.duration);
    if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return false;
    ctx.computer.seekFromControls(el, Math.max(0, Math.min(duration, position + deltaSeconds)));
    if (shared.currentItem._extra?.computer?.chapters?.length) ctx.transport.syncPartControls();
    return true;
  }

  return {
    syncVideoFlipSurface, clearFlippedVideoCaptions, syncHtmlVideoFlip, syncSkipAndFlipControls,
    resetVideoTracks, applyLocalVideoFlip, skipPlaybackBy, toggleVideoFlip,
    get flipped() { return localVideoFlipped; },
    get hasMirroredTracks() { return Boolean(mirroredTrackList); },
    invalidateFlip() { localFlipSeq++; queuedFlip = null; },
    syncMpvFlip(value) {
      if (!mpvFlipInflight && typeof value === 'boolean') localVideoFlipped = value;
    },
    adoptMpvFlip(value) { if (typeof value === 'boolean') localVideoFlipped = value; },
    isMirrored(track) { return mirroredCueTracks.has(track) && track.mode === 'hidden'; },
  };
}
