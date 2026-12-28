/** Player controls, Media Session actions and page lifecycle subscriptions. */
import {
  getState, setStartingVideo, emit, subscribe, loadVolume, addFavorite, removeFavorite, isFavorite,
  saveSettings, withComputerStars,
} from './state.js';
import { isComputerItem } from './item-model.js';
import { levellingMode, levellingPreamp } from './computer-levelling.js';
import { chapterSteps } from '../modes/computer-chapters.js';
import {
  cancelComputerAdvance, computerQueueState, cycleComputerShuffle, moveComputerQueue,
} from './computer-play.js';
import { onStationImagesChange } from './station-images.js';
import { expireMedia } from './capture-client.js';
import { loudnessStatus, manualLoudness, watchLoudness } from './loudness-schedule.js';
import { normalizeVisualizerAudioTap } from './visualizer-settings.js';
import { createPlayerWaveform, interactiveSeekLimit } from './player-waveform.js';
import {
  browserAction, getBrowserState, getBrowserTimeline, isBrowserPlayingAudio, openInBrowser,
  seekBrowserMedia, toggleBrowserPlay,
} from './browser-client.js';
import {
  controlMpvPlayback, endMpvScrub, getMpvSnapshot, isMpvPlaybackActive, isMpvScrubbing, mpvLoadIsLive,
  noteMpvScrub, releaseMpvPlayback, seekMpvByKey, seekMpvPlayback,
} from './mpv-playback.js';
import { FAVORITE_GROUPS_EVENT } from './favorite-groups.js';
import { toggleCategoryMenu } from '../modes/library/card-category.js';
import { bindVolumeStepper } from './volume-stepper.js';
import { isContentAllowed } from './content-rating.js';
import { COMPUTER_LOCK_EVENT } from './computer-lock.js';
import { cancelScheduledCheck, followBestStreamSetting } from './best-stream-auto.js';
import { hasPartsSource } from './media-parts.js';
import { bindDurationToggle, fmtTime, seekArrowKey, updateDuration } from './player-ui.js';

export function bindPlayerControlsAndLifecycle(ctx) {
  const {
    shared, isBrowserLeadingBar, togglePlay, stop, getActiveEl, playItem, setMuted, isMuted,
    setPlayerBarHidden, setVolume, playback, applyCurrentEq, audioEngine, audioSignal,
    adoptElementVolume, syncPlayerSilence, startOutcome, startWatch, syncPlayerStationImage,
    clearAudioStarts, cancelPendingResolution, setMediaPriority, bindPlayerSurfaces,
  } = ctx;
  const { suppressTransportRepeat } = ctx.commercial;
  const { skipPlaybackBy, toggleVideoFlip, syncSkipAndFlipControls } = ctx.videoFlip;
  const {
    stopBrowserFromBar, activeBarFavoriteItem, claimAudioFocusForNative, syncIdleOrBrowserBar,
    bindBrowserState, ownsBrowserBar,
  } = ctx.browserSync;
  const { rememberCurrentPosition, relayMemory } = ctx.streamResolution;
  const {
    syncPartControls, syncPlaybackUi, beginSeekScrub, endSeekScrub, setClockText, bindTransport,
  } = ctx.transport;
  const {
    canOfferBrokenNext, syncBrokenNextVisibility, playFromUser, pauseFromUser, stopReconnecting,
    liveResume, cancelReconnect, bindBrokenNext,
  } = ctx.reconnect;
  const {
    syncFavButton, showsItemLine, setMetaText, setArtInitials, refreshSongMetadata,
    syncComputerMediaSession, setMeta, restoreBarVisibility,
  } = ctx.ui;
  const { resumeEqualizerFromGesture } = ctx.streamLoader;
  const { maybeRevealVideoVeil } = ctx.videoDock;

  function bindControls() {
    for (const button of [elements.play, elements.mute, elements.previousPart, elements.nextPart, elements.flip,
      elements.fullscreenFlip, elements.skipBack, elements.skipForward]) {
      button?.addEventListener('keydown', suppressTransportRepeat);
    }
    elements.skipBack?.addEventListener('click', () => { skipPlaybackBy(-10); });
    elements.skipForward?.addEventListener('click', () => { skipPlaybackBy(10); });
    elements.flip?.addEventListener('click', () => { toggleVideoFlip(); });
    elements.fullscreenFlip?.addEventListener('click', () => { toggleVideoFlip(); });
    shared.unbindShuffleClick?.();
    shared.unbindShuffleClick = null;
    if (elements.shuffle) {
      const shuffleBtn = elements.shuffle;
      const onShuffleClick = () => { if (!shuffleBtn.hidden) cycleComputerShuffle(); };
      shuffleBtn.addEventListener('click', onShuffleClick);
      shared.unbindShuffleClick = () => shuffleBtn.removeEventListener('click', onShuffleClick);
    }
    elements.play.addEventListener('click', () => {
      if (isBrowserLeadingBar()) {
        const bState = getBrowserState();
        const currentlyAudible = bState.playing_audio === true && bState.muted !== true;
        void toggleBrowserPlay(!currentlyAudible);
        return;
      }
      togglePlay();
    });
    elements.stop.addEventListener('click', () => {
      if (isBrowserLeadingBar()) {
        stopBrowserFromBar();
        return;
      }
      stop();
    });
    function movePart(offset) {
      if (isComputerItem(shared.currentItem) && isMpvPlaybackActive()) {
        const button = offset < 0 ? elements.previousPart : elements.nextPart;
        if (button?.disabled) return;
        const position = Number(getMpvSnapshot()?.position) || 0;
        if ((computerQueueState()?.entries.length ?? 0) < 2) {
          const chapters = shared.currentItem._extra?.computer?.chapters;
          if (!chapters?.length) return;
          const steps = chapterSteps(chapters, position);
          const target = offset < 0 ? steps.previous : steps.next;
          if (target != null) {
            void seekMpvPlayback(target, { immediate: true });
          }
          return;
        }
        const start = shared.currentItem._extra?.computer?.cueStart ?? 0;
        if (offset < 0 && position - start > 3) {
          void seekMpvPlayback(start, { immediate: true });
          return;
        }
        moveComputerQueue(offset)?.catch(() => {});
        return;
      }
      if (isComputerItem(shared.currentItem)) {
        const button = offset < 0 ? elements.previousPart : elements.nextPart;
        if (button?.disabled) return;
        const el = getActiveEl();
        if ((computerQueueState()?.entries.length ?? 0) < 2) {
          const chapters = shared.currentItem._extra?.computer?.chapters;
          if (!chapters?.length || !el || el.error) return;
          const steps = chapterSteps(chapters, ctx.computer.computerPosition(el));
          const position = offset < 0 ? steps.previous : steps.next;
          if (position != null) {
            ctx.computer.seekFromControls(el, position);
            rememberCurrentPosition(el);
            syncPartControls();
          }
          return;
        }
        const start = shared.currentItem._extra?.computer?.cueStart ?? 0;
        if (offset < 0 && el && ctx.computer.computerPosition(el) - start > 3 && !el.error) {
          ctx.computer.seekFromControls(el, start);
          rememberCurrentPosition(el);
          syncPartControls();
        } else moveComputerQueue(offset)?.catch(() => {});
        return;
      }
      const part = shared.partPlayback;
      if (part) playItem(shared.currentItem, { parts: part.parts, index: part.index + offset }).catch(() => {});
    }
    function chooseResume(resume) {
      const offer = shared.pendingPartResume;
      if (!offer) return;
      const { parts, index, position } = offer;
      playItem(shared.currentItem, { parts, index: resume ? index : 0, position: resume ? position : 0 }).catch(() => {});
    }
    elements.previousPart?.addEventListener('click', () => movePart(-1));
    elements.nextPart?.addEventListener('click', () => movePart(1));
    elements.resumePart?.addEventListener('click', () => chooseResume(true));
    elements.startOver?.addEventListener('click', () => chooseResume(false));
    elements.loudness?.addEventListener('click', () => {
      const settings = getState().settings;
      saveSettings(manualLoudness(settings, !loudnessStatus(settings).enabled));
    });
    elements.mute.addEventListener('click', () => {
      if (isBrowserLeadingBar()) {
        void browserAction({ action: 'mute', muted: !getBrowserState().muted }).catch(() => {});
        return;
      }
      setMuted(!isMuted());
    });
    elements.barHide?.addEventListener('click', () => setPlayerBarHidden(true));
    elements.barShow?.addEventListener('click', () => setPlayerBarHidden(false));
    elements.title?.addEventListener('click', () => {
      if (isBrowserLeadingBar()) openInBrowser('');
    });
    elements.title?.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && isBrowserLeadingBar()) {
        event.preventDefault();
        openInBrowser('');
      }
    });
    elements.vol.addEventListener('input', (e) => setVolume(+e.target.value));
    // Down, the level and up: a click is one step, a held button repeats, the
    // wheel and the arrow keys work over the whole control.
    if (elements.volControl && elements.volDown && elements.volUp) {
      bindVolumeStepper({
        group: elements.volControl, down: elements.volDown, up: elements.volUp,
        getVolume: () => Number(elements.vol.value), setVolume,
      });
    }
    shared.unbindDurationToggle?.();
    shared.unbindDurationToggle = bindDurationToggle(elements.dur, () => syncPlaybackUi('duration-toggle'));
    shared.cancelBarScrub?.();
    shared.playerWaveform?.destroy();
    shared.playerWaveform = createPlayerWaveform({ canvas: elements.waveform, seek: elements.seek });
    elements.seek.addEventListener('keydown', event => {
      if (isMpvPlaybackActive()) {
        if (!elements.seek.disabled) seekMpvByKey(event);
        return;
      }
      const el = getActiveEl();
      if (!el && isBrowserLeadingBar()) {
        seekArrowKey(event, getBrowserTimeline().position);
        return;
      }
      seekArrowKey(event, el && !shared.computerPlayback?.finished ? ctx.computer.computerPosition(el) : undefined);
    });
    let waveformPointerId = null;
    // HTML playback may seek on press. MPV only commits on release.
    let barScrub = null;
    const startBarScrub = (el, { committed = null, target = null, mpv = false, id } = {}) => {
      // A release outside the bar still ends the drag.
      const doc = elements.seek.ownerDocument || document;
      const win = doc?.defaultView ?? globalThis.window;
      const release = (event) => finishSeek(event);
      const capture = { capture: true };
      doc?.addEventListener?.('pointerup', release, capture);
      doc?.addEventListener?.('pointercancel', release, capture);
      win?.addEventListener?.('blur', release);
      barScrub = {
        el, itemId: shared.currentItem?.id, generation: playback.generation, target, committed, mpv, id,
        unlisten: () => {
          doc?.removeEventListener?.('pointerup', release, capture);
          doc?.removeEventListener?.('pointercancel', release, capture);
          win?.removeEventListener?.('blur', release);
        },
      };
      if (!mpv) beginSeekScrub();
    };
    const finishBarScrub = (commit) => {
      const scrub = barScrub;
      if (!scrub) return;
      barScrub = null;
      scrub.unlisten();
      if (scrub.mpv) {
        endMpvScrub(!commit || elements.seek.disabled, scrub);
        return;
      }
      const el = getActiveEl();
      const canCommit = Boolean(commit && scrub.target != null && el === scrub.el
        && shared.currentItem?.id === scrub.itemId && playback.generation === scrub.generation && !el.error);
      if (canCommit && scrub.target !== scrub.committed) {
        ctx.computer.seekFromControls(el, scrub.target);
      }
      endSeekScrub(canCommit ? { commit: true, target: scrub.target } : { commit: false });
    };
    const seekWaveformPointer = (e, force = false) => {
      const mpv = isMpvPlaybackActive();
      const el = getActiveEl();
      if (!mpv && !el) return false;
      if (!force && (!barScrub || barScrub.mpv !== mpv || barScrub.el !== el)) return false;
      const total = Number(elements.seek.max) || (!mpv && Number.isFinite(el?.duration) ? el.duration : 0);
      let target;
      if (typeof shared.playerWaveform?.pointerTarget === 'function') {
        target = shared.playerWaveform.pointerTarget(e, total, force);
      } else {
        const rect = elements.seek.getBoundingClientRect?.();
        if (!rect || !(rect.width > 0) || !Number.isFinite(rect.left) || !Number.isFinite(e.clientX) || !(total > 0)) return false;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        target = Math.max(0, Math.min(interactiveSeekLimit(total), ratio * total));
      }
      if (target == null) return false;
      if (mpv) {
        if (force) startBarScrub(el, { mpv, id: e.pointerId });
        noteMpvScrub(target, barScrub);
        return true;
      }
      el.__seeking = true;
      elements.seek.value = String(target);
      setClockText(elements.time, fmtTime(target));
      updateDuration(elements.dur, total, target);
      shared.playerWaveform?.setState({ enabled: true, position: target, total });
      if (force) {
        startBarScrub(el, { committed: target, target, id: e.pointerId });
        ctx.computer.seekFromControls(el, target);
        if (!barScrub) return false;
      }
      if (barScrub) barScrub.target = target;
      if (shared.currentItem?._extra?.computer?.chapters?.length) syncPartControls();
      return true;
    };
    elements.seek.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.isPrimary === false || elements.seek.disabled) return;
      if (barScrub || isMpvScrubbing()) {
        e.preventDefault();
        return;
      }
      if (!elements.seek.classList.contains('is-waveform') || !seekWaveformPointer(e, true)) {
        // The plain slider drags natively; its moves arrive as 'input'.
        const el = getActiveEl();
        const mpv = isMpvPlaybackActive();
        if (el || mpv) startBarScrub(el, { mpv, id: e.pointerId });
        return;
      }
      e.preventDefault();
      elements.seek.focus?.({ preventScroll: true });
      if (e.pointerId != null) {
        waveformPointerId = e.pointerId;
        try { elements.seek.setPointerCapture?.(e.pointerId); } catch {}
      }
    });
    elements.seek.addEventListener('pointermove', (e) => {
      if (waveformPointerId === null || e.pointerId !== waveformPointerId) return;
      if (elements.seek.disabled || !elements.seek.classList.contains('is-waveform')) return;
      seekWaveformPointer(e);
    });
    const suppressWaveformTouch = (e) => {
      if (!elements.seek.disabled && elements.seek.classList.contains('is-waveform')) e.preventDefault();
    };
    elements.seek.addEventListener('touchstart', suppressWaveformTouch, { passive: false });
    elements.seek.addEventListener('touchmove', suppressWaveformTouch, { passive: false });
    elements.seek.addEventListener('input', (e) => {
      if (waveformPointerId !== null || elements.seek.disabled) return;
      if (isMpvPlaybackActive()) {
        const target = +e.target.value;
        // Native range input previews. Only the first finish event consumes it.
        if (!barScrub && isMpvScrubbing()) return;
        if (!barScrub) startBarScrub(null, { mpv: true });
        const limit = barScrub.id != null ? interactiveSeekLimit(Number(elements.seek.max)) : Infinity;
        const position = Math.min(target, limit);
        if (position < target) elements.seek.value = String(position);
        noteMpvScrub(position, barScrub);
        return;
      }
      const el = getActiveEl();
      if (!el) {
        if (!isBrowserLeadingBar()) return;
        shared.browserSeeking = true;
        const target = +e.target.value;
        setClockText(elements.time, fmtTime(target));
        updateDuration(elements.dur, Number(elements.seek.max), target);
        seekBrowserMedia(target);
        return;
      }
      el.__seeking = true;
      let target = +e.target.value;
      const total = Number(elements.seek.max) || (Number.isFinite(el.duration) ? el.duration : 0);
      const dragging = barScrub?.el === el;
      if (dragging && total > 0 && target > interactiveSeekLimit(total)) {
        target = interactiveSeekLimit(total);
        elements.seek.value = String(target);
      }
      setClockText(elements.time, fmtTime(target));
      updateDuration(elements.dur, total, target);
      if (elements.seek.classList.contains('is-waveform')) {
        shared.playerWaveform?.setState({ enabled: true, position: target, total });
      }
      if (shared.currentItem?._extra?.computer?.chapters?.length) syncPartControls();
      if (dragging) {
        // A slider drag previews; the release makes the one real seek.
        barScrub.target = target;
        return;
      }
      ctx.computer.seekFromControls(el, target);
    });
    const releaseWaveformPointer = () => {
      const id = waveformPointerId;
      waveformPointerId = null;
      shared.playerWaveform?.endPointer?.();
      try {
        if (id !== null && elements.seek.hasPointerCapture?.(id)) elements.seek.releasePointerCapture?.(id);
      } catch {}
    };
    const finishSeek = (e) => {
      const el = getActiveEl();
      if (!barScrub && waveformPointerId === null && !shared.browserSeeking && !el?.__seeking) return;
      const id = waveformPointerId ?? barScrub?.id;
      if (id != null && e?.pointerId != null && e.pointerId !== id) return;
      if (id != null && e?.type === 'change') return;
      if (waveformPointerId !== null && e?.type === 'pointerup' && Number.isFinite(e.clientX)) seekWaveformPointer(e);
      // A real waveform discards a lost drag, while the canvas-less slider
      // still commits its last input on capture loss.
      const cancelled = e?.type === 'pointercancel' || e?.type === 'blur'
        || (e?.type === 'lostpointercapture' && (barScrub?.mpv || shared.playerWaveform?.pointerTarget));
      finishBarScrub(!cancelled);
      releaseWaveformPointer();
      if (shared.browserSeeking) {
        shared.browserSeeking = false;
        if (!getActiveEl() && isBrowserLeadingBar()) {
          const target = Number(elements.seek.value);
          if (Number.isFinite(target) && target >= 0) {
            seekBrowserMedia(target, { immediate: true });
          }
        }
      }
      if (el) el.__seeking = false;
      if (elements.audio) elements.audio.__seeking = false;
      if (elements.standby) elements.standby.__seeking = false;
      if (elements.video) elements.video.__seeking = false;
      if (el && !isMpvPlaybackActive()) syncPlaybackUi('scrub-end');
    };
    shared.cancelBarScrub = () => {
      finishBarScrub(false);
      releaseWaveformPointer();
      if (elements.audio) elements.audio.__seeking = false;
      if (elements.standby) elements.standby.__seeking = false;
      if (elements.video) elements.video.__seeking = false;
    };
    elements.seek.addEventListener('change', finishSeek);
    elements.seek.addEventListener('pointerup', finishSeek);
    elements.seek.addEventListener('pointercancel', finishSeek);
    elements.seek.addEventListener('lostpointercapture', finishSeek);
    elements.seek.addEventListener('blur', finishSeek);
    elements.nextBroken.addEventListener('click', () => {
      if (!canOfferBrokenNext()) {
        syncBrokenNextVisibility();
        return;
      }
      emit('player-broken-next');
    });
    elements.fav.addEventListener('click', () => {
      const item = activeBarFavoriteItem();
      if (!item) return;
      const toggle = () => {
        if (isFavorite(item.id)) removeFavorite(item.id);
        else addFavorite(item);
        syncFavButton();
      };
      if (isComputerItem(item)) void withComputerStars(toggle);
      else toggle();
    });
    elements.favCat?.addEventListener('click', (event) => {
      event.stopPropagation?.();
      const item = activeBarFavoriteItem();
      if (!item) return;
      const openMenu = () => {
        toggleCategoryMenu(elements.favCat, null, item, {
          ensureFavorite: () => {
            if (!isFavorite(item.id)) addFavorite(item);
          },
        });
      };
      if (isComputerItem(item)) void withComputerStars(openMenu);
      else openMenu();
    });

    subscribe('settings-change', () => {
      shared.playerWaveform?.refreshTheme();
    });
    // Restore persisted volume, or fall back to 80%.
    const persisted = loadVolume();
    const startVol = persisted != null ? persisted : 80;
    elements.audio.volume = startVol / 100;
    if (elements.standby) elements.standby.volume = startVol / 100;
    elements.video.volume = startVol / 100;
    elements.vol.value = String(startVol);
    setMuted(false);
  }

  function bindMediaSession() {
    const mediaSession = globalThis.navigator?.mediaSession;
    if (!mediaSession?.setActionHandler) return;
    try {
      // Same retry logic as the Play button: with no source left (after giving
      // up, or a stopped reconnect) it rebuilds the stream.
      mediaSession.setActionHandler('play', () => { playFromUser().catch(() => {}); });
      mediaSession.setActionHandler('pause', () => { pauseFromUser(); });
      mediaSession.setActionHandler('stop', () => {
        if (isBrowserLeadingBar()) {
          stopBrowserFromBar();
          return;
        }
        stop();
      });
    } catch (error) {
      console.warn('Media Session handlers unavailable:', error);
    }
  }

  /** Reload safety for the playback relay, and network-back retries. */
  function bindPageLifecycle() {
    // A registration the previous page (before a reload) left behind.
    relayMemory.releaseLeftover().catch(() => {});
    const win = globalThis.window;
    if (typeof win?.addEventListener !== 'function') return;
    // Rate-limited in live-resume.js; an explicit Play still tries at once.
    win.addEventListener('online', () => { liveResume.networkBack(); });
    win.addEventListener('pagehide', (event) => {
      if (mpvLoadIsLive()) stop();
      ctx.computer.clearPendingComputerStart();
      ctx.computer.discardComputerStandby();
      rememberCurrentPosition();
      ctx.computer.loudnessRequests.retain();
      if (isComputerItem(shared.currentItem) && !shared.computerPlayback) stop();
      if (isComputerItem(shared.currentItem)) {
        ctx.computer.clearComputerVideoStart();
        shared.playToken++;
        clearAudioStarts();
        cancelPendingResolution('Page hidden');
      }
      const local = shared.computerPlayback;
      if (local && (local.mediaToken || local.hlsToken || local.seekPending)) {
        const el = getActiveEl();
        const position = el ? ctx.computer.computerPosition(el) : local.refreshPosition;
        ctx.computer.completeComputerSeek(local);
        local.hidden = true;
        shared.computerStartAt = position ?? undefined;
        ctx.computer.clearComputerSource(el ?? shared.elements.video, { release: true });
        setMediaPriority(false);
        setMetaText(shared.currentItem);
      }
      // A page kept in the back/forward cache can keep its remote relay.
      if (event?.persisted) return;
      const relayId = shared.activeRelayId;
      cancelReconnect();
      if (!relayId) return;
      // Best effort. The id stays remembered, so the next page start releases
      // it again if this request is lost with the page.
      expireMedia(relayId, 0, { keepalive: true }).catch(() => {});
      relayMemory.remember(relayId);
    });
  }

  const { elements } = shared;
  bindControls();
  bindTransport();
  bindMediaSession();
  bindPlayerSurfaces();
  document.addEventListener('visibilitychange', () => {
    if (shared.computerPlayback?.checkVideo) shared.computerPlayback.videoTime = getActiveEl()?.currentTime;
  });
  restoreBarVisibility();
  syncIdleOrBrowserBar();
  syncPlaybackUi('init');
  bindBrokenNext();
  // Keep the player-bar star in sync if a Library card toggles favorites
  // for the currently-playing item.
  subscribe('favorites-change', () => {
    syncFavButton();
    applyCurrentEq();
    // A favorite renamed (or the name taken back) while it plays.
    const { currentItem } = shared;
    if (currentItem && shared.elements?.title) {
      if (showsItemLine()) setMetaText(currentItem);
      setArtInitials(currentItem);
      refreshSongMetadata();
      if (isComputerItem(currentItem)) syncComputerMediaSession(currentItem);
    }
  });
  subscribe(FAVORITE_GROUPS_EVENT, () => syncFavButton());
  subscribe('eq-change', change => applyCurrentEq({ immediate: change?.immediate === true }));
  subscribe('eq-scope-change', () => applyCurrentEq());
  subscribe('computer-queue-change', () => {
    ctx.computer.discardComputerStandby();
    if (shared.computerPlayback) shared.computerPlayback.standbyAttempted = false;
    syncPartControls();
  });
  subscribe('eq-user-gesture', () => {
    const el = getActiveEl();
    if (el && audioEngine.isAttached(el) && (el.paused || el.ended)) return;
    resumeEqualizerFromGesture().catch(() => {});
  });
  // The visual signal runs only while something plays (and someone listens).
  subscribe('playing-change', (playing) => {
    if (playing === true) {
      claimAudioFocusForNative();
      if (shared.currentItem && shared.bar?.classList.contains('is-browser-playing')) setMeta(shared.currentItem);
    } else if (isBrowserPlayingAudio()) {
      syncIdleOrBrowserBar();
    }
    audioSignal.refresh();
  });
  bindBrowserState();
  // ...and only while it can be heard: muting or volume 0 rests it.
  for (const el of [shared.elements.audio, shared.elements.standby, shared.elements.video].filter(Boolean)) {
    el?.addEventListener?.('volumechange', () => {
      // The video's own controls can update the saved volume and mute.
      adoptElementVolume(el);
      syncPlayerSilence();
      audioSignal.refresh();
    });
  }
  subscribe('content-policy-change', ({ current, currentItem: changedItem } = {}) => {
    if (current !== true && changedItem?.id === shared.currentItem?.id
        && !isContentAllowed(shared.currentItem, false)) stop();
  });
  // The sleep timer pauses the media itself; it must also stop reconnecting.
  subscribe('part-resume-cleared', () => { if (shared.pendingPartResume) stop(); });
  subscribe('mpv-removed', () => { if (mpvLoadIsLive()) stop(); });
  subscribe(COMPUTER_LOCK_EVENT, ({ locked } = {}) => {
    if (!locked) return;
    if (isComputerItem(shared.currentItem)) stop();
    // A pending MPV decision can still belong to a different selection.
    if (getState().startingVideoId?.startsWith?.('computer:')) {
      shared.selectionSequence++;
      setStartingVideo(null);
      if (mpvLoadIsLive()) releaseMpvPlayback();
    }
  });
  subscribe('sleep-fired', () => {
    if (isMpvPlaybackActive()) void controlMpvPlayback({ action: 'pause' });
    ctx.computer.clearPendingComputerStart();
    ctx.computer.discardComputerStandby();
    if (ownsBrowserBar() || isBrowserPlayingAudio()) {
      stopBrowserFromBar();
    }
    if (shared.currentItem) ctx.reconnect.notePlaybackAction();
    if (isComputerItem(shared.currentItem)) {
      cancelComputerAdvance();
      shared.playSession.sleepExpired = true;
      shared.playSession.userPaused = true;
    } else if (shared.partPlayback || hasPartsSource(shared.currentItem)) shared.playSession.sleepExpired = true;
    if (shared.startsInFlight > 0 && shared.playSession.sleepExpired) {
      shared.playSession.userPaused = true;
      startOutcome.cancel(shared.currentItem?.id);
    }
    stopReconnecting();
  });
  subscribe('station-streams-change', (id) => {
    startOutcome.invalidate(id);
    if (shared.currentItem?.id !== id) return;
    ctx.reconnect.resetTried();
    startWatch.end();
    maybeRevealVideoVeil();
    cancelScheduledCheck();
  });
  // "Pick the best stream" changed away from Auto: its check's session ends
  // (timer cleared, check aborted, nothing remembered from a late answer).
  let previousSettings = getState().settings;
  audioEngine.setVisualTapMode(normalizeVisualizerAudioTap(previousSettings?.visualizerAudioTap));
  subscribe('settings-change', (settings) => {
    audioEngine.setVisualTapMode(normalizeVisualizerAudioTap(settings?.visualizerAudioTap));
    if (settings?.showSkipButtons !== previousSettings?.showSkipButtons
        || settings?.showVideoFlipButton !== previousSettings?.showVideoFlipButton) syncSkipAndFlipControls();
    followBestStreamSetting(settings);
    const mpvTurnedOff = settings?.useMpvForLocalVideo === false
      && previousSettings?.useMpvForLocalVideo !== false;
    const levellingChanged = levellingMode(previousSettings) !== levellingMode(settings)
      || levellingPreamp(previousSettings) !== levellingPreamp(settings);
    previousSettings = settings;
    if (mpvTurnedOff && mpvLoadIsLive()) stop();
    if (levellingChanged) {
      ctx.computer.applyComputerLevelling();
      ctx.computer.syncLoudnessRequests();
    }
    if (isComputerItem(shared.currentItem) && showsItemLine()) setMetaText(shared.currentItem);
  });
  // Station pictures listed, refreshed or failed: redraw the bar's picture.
  onStationImagesChange(syncPlayerStationImage);
  watchLoudness(() => getState().settings, (fn) => subscribe('settings-change', fn),
    ({ enabled, scheduled }) => {
      shared.loudnessScheduled = scheduled;
      audioEngine.setLoudnessEnabled(enabled);
      emit('loudness-change', enabled);
    });
  bindPageLifecycle();
}
