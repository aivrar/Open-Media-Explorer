/** Floating HTML video, dock clearance, fade and the first decoded picture. */
import { getState, subscribe, saveSettings } from './state.js';
import { isComputerItem } from './item-model.js';
import { mpvLoadIsLive, syncMpvSurface } from './mpv-playback.js';
import { observePictureSize } from './video-quality.js';
import { expectsPicture, hasPicture } from './video-picture.js';
import { streamFactsFromHlsLevel } from './played-streams.js';
import { START_FAILOVER_MS } from './start-failover.js';
import { MEDIA_ADVANCING_EVENT } from './play-clock.js';
import { $ } from './player-ui.js';
import { exitDockFullscreen } from './video-veil.js';
import { steppedVolume, volumeWheelDelta, VOLUME_WHEEL_STEP } from './volume-stepper.js';

export function createVideoDock(ctx) {
  const {
    shared, getActiveEl, startWatch, applyPictureAspect, streamAddressesCurrent, activeStreamKind,
  } = ctx;
  const {
    syncVideoFlipSurface, clearFlippedVideoCaptions, syncHtmlVideoFlip, syncSkipAndFlipControls,
  } = ctx.videoFlip;
  const { setCommercial } = ctx.commercial;

  let stopObservingPictureSize = null;
  let resetVideoWheel = null;

  function bindVideoWheel(dock) {
    if (!dock) return () => {};
    const doc = document;
    const win = globalThis.window;
    let wheelPool = { px: 0 };
    let hud;
    let timer;
    function hideVolume() {
      clearTimeout(timer);
      if (!hud || hud.hidden) return;
      hud.hidden = true;
      if (mpvLoadIsLive()) void syncMpvSurface();
    }
    function resetWheel() {
      wheelPool = { px: 0 };
      hideVolume();
    }
    resetVideoWheel = resetWheel;
    function wheelEnabled() {
      const app = $('app');
      const video = shared.elements?.video;
      if (dock.hidden || doc.hidden || !app?.classList.contains('has-video') || !video || video.hidden) return false;
      if (doc.fullscreenElement === dock) return true;
      if (dock.classList.contains('is-leaving') || dock.getClientRects?.().length === 0) return false;
      if (!app.classList.contains('is-mpv')) return getActiveEl() === video;
      return !dock.hasAttribute?.('data-mpv-blocked') && !dock.hasAttribute?.('data-mpv-clipped');
    }
    function adjustVolume(delta) {
      if (!Number.isSafeInteger(delta) || !delta) return;
      const { vol } = shared.elements;
      ctx.setVolume(steppedVolume(vol.value, delta));
      if (delta > 0 && ctx.isMuted()) ctx.setMuted(false);
      if (!hud) {
        hud = doc.createElement('span');
        hud.className = 'video-volume-hud';
        hud.setAttribute('aria-hidden', 'true');
        dock.appendChild(hud);
      }
      const compact = doc.fullscreenElement !== dock && $('app').classList.contains('is-mpv');
      hud.textContent = ctx.isMuted() || Number(vol.value) === 0 ? 'Muted' : `${compact ? '' : 'Volume '}${vol.value}%`;
      hud.hidden = false;
      if (mpvLoadIsLive()) void syncMpvSurface();
      clearTimeout(timer);
      timer = setTimeout(hideVolume, 1100);
    }
    function onWheel(event) {
      if (event.defaultPrevented || !event.deltaY || event.ctrlKey
          || Math.abs(Number(event.deltaX) || 0) > Math.abs(event.deltaY)
          || event.target?.closest?.('.picture-panel, [role="menu"], [popover], select') || !wheelEnabled()) return;
      event.preventDefault();
      adjustVolume(volumeWheelDelta(wheelPool, event));
    }
    function onNativeWheel(steps) {
      if (Number.isSafeInteger(steps) && $('app')?.classList.contains('is-mpv') && wheelEnabled()) {
        adjustVolume(steps * VOLUME_WHEEL_STEP);
      }
    }
    dock.addEventListener('wheel', onWheel, { passive: false });
    doc.addEventListener?.('fullscreenchange', resetWheel);
    if (win) win.__worldMediaVideoWheel = onNativeWheel;
    return () => {
      dock.removeEventListener('wheel', onWheel);
      doc.removeEventListener?.('fullscreenchange', resetWheel);
      if (win?.__worldMediaVideoWheel === onNativeWheel) delete win.__worldMediaVideoWheel;
      if (resetVideoWheel === resetWheel) resetVideoWheel = null;
      resetWheel();
      hud?.remove();
    };
  }

  // The floating video's position and size live in base.css (.video-dock).
  // Its width follows the window, and the corner button switches between the
  // normal and large size; the choice is a saved setting.
  function syncVideoSize() {
    const large = getState().settings.videoSize === 'large';
    document.getElementById('app')?.classList.toggle('video-large', large);
    shared.videoQuality?.sync();
    const button = document.getElementById('video-size-btn');
    if (!button) return;
    const label = large ? 'Smaller video' : 'Larger video';
    button.setAttribute('aria-pressed', large ? 'true' : 'false');
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function bindVideoSizeButton() {
    document.getElementById('video-size-btn')?.addEventListener('click', () => {
      const large = getState().settings.videoSize === 'large';
      saveSettings({ videoSize: large ? 'normal' : 'large' });
    });
    subscribe('settings-change', syncVideoSize);
    syncVideoSize();
  }

  let videoClearanceTimer = null;

  function setVideoClearance(state) {
    clearTimeout(videoClearanceTimer);
    videoClearanceTimer = null;
    const app = $('app');
    if (!app) return;
    if (state) app.dataset.videoClearance = state;
    else delete app.dataset.videoClearance;
  }

  function releaseVideoClearance() {
    if (videoClearanceTimer !== null) setVideoClearance('released');
  }

  function reserveVideoClearance(keepVideo) {
    if (keepVideo && videoClearanceTimer !== null) return;
    if (!keepVideo) {
      setVideoClearance();
      return;
    }
    setVideoClearance('reserved');
    videoClearanceTimer = setTimeout(releaseVideoClearance, START_FAILOVER_MS);
  }

  /**
   * Lifts the switching veil once the new picture really plays. Data alone
   * (loadeddata) is not enough: public HLS waits paused for its startup buffer,
   * and a start watch can still hand a stream over to a backup, so lifting
   * early would flash a frame and drop back to black. An hls.js recovery in
   * flight holds the veil. Remote video waits for steady frames after a
   * re-attach or an initial start that still needs playback confirmation.
   */
  function maybeRevealVideoVeil() {
    const video = shared.elements?.video;
    if (mpvLoadIsLive() || !video || !shared.videoVeil.isSwitching() || getActiveEl() !== video || !hasPicture(video)
      || !(video.readyState >= 2) || video.seeking || shared.playbackProblem
      || shared.playSession.videoReattaching || shared.playSession.handingOver) return false;
    // A native pause can leave a decoded frame without a frame callback.
    if (shared.playSession.userPaused) return shared.videoVeil.revealOnFirstFrame({ paused: true });
    if (shared.hlsRecoverySession?.isRecovering) return false;
    // A watched stream can fail over until its full confirmation completes.
    if (startWatch.active || !shared.playSession.videoPlaying) return false;
    if (video.ended) return shared.videoVeil.revealOnFirstFrame({ paused: true });
    if (video.paused) return false;
    const steady = !isComputerItem(shared.currentItem) && (shared.playSession.videoReattached || !shared.playSession.played);
    return shared.videoVeil.revealOnFirstFrame({ steady });
  }

  /** The media is re-attached (hls.js media recovery, a DASH retry): the
   *  picture fades into the veil instead of flashing raw black. */
  function veilVideoReattach(item) {
    const video = shared.elements?.video;
    if (!video || video.hidden || getActiveEl() !== video || !expectsPicture(item)) return;
    shared.playSession.videoPlaying = false;
    shared.playSession.videoReattached = true;
    reserveVideoClearance(true);
    $('app')?.classList.add('video-switching');
    shared.videoVeil.showSwitching({ caption: 'Recovering\u2026' });
  }

  function syncVideoClearance(height) {
    const app = $('app');
    const video = shared.elements.video;
    if (mpvLoadIsLive() || !app || getActiveEl() !== video || shared.playSession.videoReattaching || !(video.readyState >= 2)) return;
    if (shared.hlsRecoverySession?.isRecovering && !shared.playSession.videoPlaying && !shared.playSession.userPaused) return;
    const switching = app.classList.contains('video-switching');
    if (switching) app.classList.remove('video-switching');
    // A decoded picture can reveal once playback satisfies the veil's wait.
    maybeRevealVideoVeil();
    if (!hasPicture(video)) {
      if (switching) showVideo(false);
      releaseVideoClearance();
      return;
    }
    if ((!switching && !app.dataset.videoClearance) || video.hidden) return;
    if (!shared.dockFullscreen?.isFullscreen()) {
      // Measure the new picture after releasing the previous box's height.
      const measuredHeight = (!switching && height) || video.getBoundingClientRect?.().height;
      if (!(measuredHeight > 0)) return;
      app.style?.setProperty?.('--video-height', `${measuredHeight}px`);
    }
    setVideoClearance();
  }

  function syncVideoPicture() {
    const { elements } = shared;
    if (mpvLoadIsLive()) return;
    const { videoWidth, videoHeight } = elements.video;
    const pictureStream = getActiveEl() === elements.video;
    if (pictureStream) applyPictureAspect(videoWidth / videoHeight);
    if (pictureStream && hasPicture(elements.video)) showVideo(true);
    syncVideoClearance();
  }

  // A visible box counts once, even if metadata or a fullscreen change
  // reports the picture again. The reservation itself survives the gaps.
  let tunerVideoHandled = false;

  function reserveTunerVideoSpace() {
    if (tunerVideoHandled || shared.elements.video.hidden || getState().mode !== 'tuner') return;
    tunerVideoHandled = true;
    if (expectsPicture(shared.currentItem)) $('app')?.classList.add('tuner-video-reserved');
  }

  function releaseTunerVideoSpace() {
    tunerVideoHandled = Boolean(shared.elements?.video && !shared.elements.video.hidden);
    $('app')?.classList.remove('tuner-video-reserved');
  }

  function bindVideoPicture() {
    subscribe('mode-change', () => {
      resetVideoWheel?.();
      syncVideoFlipSurface();
      shared.lastTunerStatus = '';
      if (getState().mode === 'tuner' && shared.currentItem && !expectsPicture(shared.currentItem)) {
        releaseTunerVideoSpace();
        return;
      }
      reserveTunerVideoSpace();
    });
    subscribe(MEDIA_ADVANCING_EVENT, (advancing) => {
      if (advancing && shared.currentItem && (getActiveEl() === shared.elements.audio || !expectsPicture(shared.currentItem))) {
        releaseTunerVideoSpace();
      }
    });
    shared.elements.video.addEventListener?.('loadedmetadata', syncVideoPicture);
    shared.elements.video.addEventListener?.('loadeddata', () => syncVideoClearance());
    shared.elements.video.addEventListener?.('canplay', () => syncVideoClearance());
    shared.elements.video.addEventListener?.('resize', syncVideoPicture);
    const app = $('app');
    stopObservingPictureSize?.();
    stopObservingPictureSize = observePictureSize(shared.elements.video, shared.videoQuality.sync, {
      onObserved: ([entry]) => {
        // Keep the windowed height so the page keeps its scroll position.
        if ((document.fullscreenElement && document.fullscreenElement !== document.documentElement) || !app) return;
        const height = entry.borderBoxSize[0].blockSize;
        if (mpvLoadIsLive()) {
          // Keep the whole frame and the last height while a menu hides the dock.
          const dockHeight = $('video-dock')?.getBoundingClientRect?.().height;
          if (dockHeight > 0) app.style?.setProperty?.('--video-height', `${dockHeight}px`);
          return;
        }
        // Keep the old height through the provisional video box.
        if (app.dataset.videoClearance) syncVideoClearance(height);
        else app.style?.setProperty?.('--video-height', `${height}px`);
      },
    });
  }

  function noteHlsAudio() {
    if (!streamAddressesCurrent()) return;
    const facts = shared.hlsInstance ? streamFactsFromHlsLevel(shared.playSession.hlsLevel, { audioOnly: true }) : { hls: true };
    if (facts) ctx.playedStreamNote.heard(shared.currentItem?.id, facts, shared.playSession.candidate?.url);
  }

  function syncVideoTrack(video) {
    if (isComputerItem(shared.currentItem)) return;
    const hasVideoTrack = hasPicture(video);
    if (hasVideoTrack || hasVideoTrack !== shared.playSession.hasVideoTrack) {
      ctx.playedStreamNote.renditionChanged();
      shared.playSession.hasVideoTrack = hasVideoTrack;
      if (!hasVideoTrack && activeStreamKind() === 'hls') noteHlsAudio();
    }
  }

  let cancelVideoFade = null;

  function canFadeVideoDock() {
    const app = $('app');
    const video = shared.elements.video;
    const dock = $('video-dock');
    return Boolean(dock && app?.classList.contains('has-video') && !video.hidden
      && !document.fullscreenElement
      && globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === false);
  }

  function showVideo(show, { onHidden, immediate = false } = {}) {
    const app = $('app');
    const video = shared.elements.video;
    if (show) {
      if (shared.playSession.pausedBeforeLoad) return;
      cancelVideoFade?.();
      video.hidden = false;
      syncVideoFlipSurface();
      shared.setPictureItem(shared.currentItem);
      app?.classList.add('has-video');
      reserveTunerVideoSpace();
      shared.videoQuality?.sync();
      return;
    }

    resetVideoWheel?.();
    clearFlippedVideoCaptions({ restore: false });
    syncHtmlVideoFlip(false);
    shared.setPictureItem(null);
    video.classList.remove('is-live-video');
    app?.classList.remove('video-switching');
    // No veil when the video goes: the dock fades out on its own.
    setCommercial(false, { immediate: true });
    shared.videoVeil.clear();
    ctx.commercial.setLiveVideoShown(false);

    tunerVideoHandled = false;
    const dock = $('video-dock');
    const canFade = !immediate && canFadeVideoDock();
    function hide() {
      exitDockFullscreen(dock);
      video.hidden = true;
      syncSkipAndFlipControls();
      app?.classList.remove('has-video', 'is-mpv');
      cancelVideoFade?.();
      onHidden?.();
    }
    if (!canFade) {
      hide();
      return;
    }
    if (cancelVideoFade) return;
    const onEnd = (event) => {
      if (event.target === dock && event.propertyName === 'opacity') hide();
    };
    const timer = setTimeout(hide, 260);
    cancelVideoFade = () => {
      clearTimeout(timer);
      dock.removeEventListener('transitionend', onEnd);
      dock.classList.remove('is-leaving');
      cancelVideoFade = null;
    };
    dock.addEventListener('transitionend', onEnd);
    dock.classList.add('is-leaving');
    syncSkipAndFlipControls();
  }

  return {
    maybeRevealVideoVeil, releaseVideoClearance, showVideo, setVideoClearance, releaseTunerVideoSpace,
    syncVideoClearance, syncVideoTrack, veilVideoReattach, noteHlsAudio, reserveTunerVideoSpace,
    reserveVideoClearance, canFadeVideoDock, bindVideoSizeButton, bindVideoPicture, bindVideoWheel,
    get cancelVideoFade() { return cancelVideoFade; },
    resetTunerVideo() { tunerVideoHandled = false; },
  };
}
