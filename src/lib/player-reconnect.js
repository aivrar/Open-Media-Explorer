/** Failure reporting, live recovery, progress evidence and user pause / retry. */
import { getState, setStartingVideo, emit, subscribe } from './state.js';
import { isComputerItem } from './item-model.js';
import { computerQueueState, resetComputerTrackFailures } from './computer-play.js';
import {
  createLiveResume, createStallWatchdog, isLiveMedia, RECONNECTING_TEXT, RECONNECT_GAVE_UP_TEXT,
  RECONNECT_STOPPED_TEXT,
} from './live-resume.js';
import { pauseBrowserMedia, toggleBrowserPlay } from './browser-client.js';
import {
  controlMpvPlayback, isMpvPlaybackActive, mpvLoadIsLive, releaseMpvPlayback,
} from './mpv-playback.js';
import { isContentAllowed } from './content-rating.js';
import { recordRecentPlay } from './recent-plays.js';
import { expectsPicture, hasPicture } from './video-picture.js';
import { rememberPlayedStationAddress } from './played-streams.js';
import { cancelScheduledCheck } from './best-stream-auto.js';
import { hasPartsSource } from './media-parts.js';
import { $ } from './player-ui.js';
import { trackLengthGrowth } from './player-timeline.js';

export function createReconnectController(ctx) {
  const {
    shared, nowPlaying, playedStreamNote, activeStreamKind, getActiveEl, finishStreamAttempt, setMediaPriority, startWatch,
    startOutcome, applyPictureAspect, streamFailoverStatus, publishStreamStatus, isBrowserLeadingBar,
    startPlayback, stop, clearAudioStarts, cancelPendingResolution, invalidatePlaybackOwnership,
    clearMedia, streamAddressesCurrent, playback, audioEngine, switchToPinnedVideo, playItem,
    duringAudioStart, setPlaybackRelayed,
  } = ctx;
  const {
    releaseVideoClearance, showVideo, setVideoClearance, releaseTunerVideoSpace, syncVideoClearance,
    maybeRevealVideoVeil,
  } = ctx.videoDock;
  const { setTitleLine, shownTitle, setSourceLine, setMetaText } = ctx.ui;
  const { syncPlaybackUi } = ctx.transport;
  const { rememberCurrentPosition, releaseRelay } = ctx.streamResolution;
  const { resetVideoTracks } = ctx.videoFlip;
  const { claimAudioFocusForNative } = ctx.browserSync;

  let playbackActions = 0;

  const brokenNextProviders = new Set();
  let unsubBrokenNext = [];

  // Auto-reconnect for live streams that drop after playing (see live-resume.js).
  let reconnectItem = null;
  let reconnectTried = new Set();
  let reconnectStatus = '';
  let reconnectEpoch = 0; // bumped by every cancel, so queued work can tell
  let queuedFailureToken = 0; // the play session whose failure is being queued
  const liveResume = createLiveResume({
    runAttempt: () => runReconnectAttempt(),
    abortAttempt: () => abandonReconnectAttempt(),
    onWaiting: () => showReconnecting(),
    onGiveUp: () => {
      reconnectItem = null;
      reconnectStatus = '';
      if (shared.currentItem) showBrokenState(RECONNECT_GAVE_UP_TEXT, { showNext: true, retry: true });
    },
    onRecovered: () => {
      reconnectItem = null;
      reconnectStatus = '';
      syncBrokenNextVisibility();
      // The ordinary stall watchdog resumes after reconnect probation.
      watchForStall();
    },
    setTimer: (fn, delay) => setTimeout(fn, delay),
    clearTimer: (timer) => clearTimeout(timer),
    now: () => Date.now(),
  });

  // Watch started chapters and plain live streams for a frozen playhead.
  // HLS has its own progress watchdog in hls-recovery.js.
  let stallWatchToken = 0;
  const stallWatchdog = createStallWatchdog({
    read: () => stallWatchState(),
    onStall: () => {
      if (stallWatchToken !== shared.playToken || !stallWatchState().eligible) return;
      if (shared.partPlayback) failPlayback('This part stopped loading. Press Play to retry.', { showNext: false, retry: true });
      else failPlayback('Playback error');
    },
    setTimer: (fn, delay) => setTimeout(fn, delay),
    clearTimer: (timer) => clearTimeout(timer),
    now: () => Date.now(),
  });

  function plainLiveStream() {
    const kind = activeStreamKind();
    return (kind === 'audio' || kind === 'video') && !shared.hlsInstance && !shared.dashSession
      && shared.playSession.played && isLiveMedia({
        delivery: shared.currentItem.delivery,
        hlsLive: shared.playSession.hlsLive,
        duration: shared.playSession.duration,
      });
  }

  function stallWatchState() {
    const el = getActiveEl();
    const eligible = Boolean(el && shared.currentItem && !isComputerItem(shared.currentItem) && stallWatchToken === shared.playToken
      && shared.playSession.token === shared.playToken && !el.paused && !el.ended
      && !shared.playSession.seeking && !shared.playbackProblem && !liveResume.active
      && (shared.partPlayback ? shared.partPlayback.started : plainLiveStream()));
    return { eligible, position: el ? Number(el.currentTime) : Number.NaN };
  }

  /** Start watching the current session (no-op if already watching or not eligible). */
  function watchForStall() {
    if (stallWatchToken !== shared.playToken) {
      stallWatchdog.stop();
      stallWatchToken = shared.playToken;
    }
    stallWatchdog.start();
  }

  /** Play failed before there was any playable stream. The capture controls
   *  stop showing "Checking..." for it, and offer no recording, until the next
   *  Play of an item starts. */
  function reportUnplayable(item) {
    emit('media-unplayable', { itemId: item?.id || '' });
  }

  function canOfferBrokenNext() {
    if (!shared.currentItem || isComputerItem(shared.currentItem)) return false;
    for (const canHandle of brokenNextProviders) {
      try {
        if (canHandle(shared.currentItem)) return true;
      } catch (_) {}
    }
    return false;
  }

  function syncBrokenNextVisibility() {
    if (!shared.elements?.nextBroken) return;
    const wantsNext = Boolean((shared.playbackProblem && shared.playbackProblem.showNext) || reconnectStatus);
    shared.elements.nextBroken.hidden = !wantsNext || !canOfferBrokenNext();
  }

  function registerBrokenNextProvider(canHandle) {
    if (typeof canHandle !== 'function') return () => {};
    brokenNextProviders.add(canHandle);
    syncBrokenNextVisibility();
    return () => {
      if (brokenNextProviders.delete(canHandle)) syncBrokenNextVisibility();
    };
  }

  function showBrokenState(msg, { showNext = true, retry = false, alert = false } = {}) {
    finishStreamAttempt('failed');
    const app = $('app');
    // Keep the message in the dock even if the relay failed before attachment.
    const video = shared.elements.video;
    if (!video.hidden && (app?.classList.contains('video-switching') || shared.videoVeil.isSwitching()
      || (getActiveEl() === video && (!isComputerItem(shared.currentItem) || !(video.readyState >= 2))))) {
      app?.classList.add('video-switching');
      shared.videoVeil.showError(reconnectStatus || msg || 'This stream could not be played');
    }
    releaseVideoClearance();
    stallWatchdog.stop();
    setTitleLine(shownTitle(shared.currentItem) || 'Stream unavailable');
    // While a reconnect episode runs, a failed attempt keeps saying so.
    setSourceLine(reconnectStatus || msg || 'This stream could not be played', { status: true, alert });
    shared.playbackProblem = { message: msg, showNext, retry: retry === true, alert: alert === true };
    setMediaPriority(false);
    syncBrokenNextVisibility();
    const active = getActiveEl();
    if (active && !active.paused) {
      try { active.pause(); } catch (_) {}
    }
    syncPlaybackUi('error');
    emit('playback-failed', { item: shared.currentItem, message: msg });
  }

  function hideBrokenState() {
    shared.playbackProblem = null;
    // Try next stays offered while a reconnect attempt is still connecting.
    syncBrokenNextVisibility();
  }

  function reconnectingCurrentItem() {
    return Boolean(shared.currentItem && reconnectItem && reconnectItem.id === shared.currentItem.id
      && liveResume.active);
  }

  /** Waiting for, or running, an automatic reconnect attempt for this item. */
  function reconnectPending(item = shared.currentItem) {
    return Boolean(item && shared.currentItem && item.id === shared.currentItem.id && reconnectingCurrentItem()
      && (liveResume.waiting || liveResume.inFlight));
  }

  /** Auto-reconnect only a live stream that really played in this session, or
   *  one that is already inside an episode. A station that never started keeps
   *  today's immediate broken state. */
  function shouldReconnect() {
    if (!shared.currentItem || shared.partPlayback || isComputerItem(shared.currentItem)) return false;
    if (reconnectingCurrentItem()) return true;
    return shared.playSession.token === shared.playToken && shared.playSession.played && isLiveMedia({
      delivery: shared.currentItem.delivery,
      hlsLive: shared.playSession.hlsLive,
      duration: shared.playSession.unbounded ? Number.POSITIVE_INFINITY : shared.playSession.duration,
    });
  }

  function showReconnecting() {
    if (!shared.currentItem) return;
    reconnectStatus = RECONNECTING_TEXT;
    // The dead session must not keep loading, or recover on its own, while the
    // episode waits; the next attempt rebuilds everything.
    shared.hlsRecoverySession?.destroy();
    try { shared.hlsInstance?.stopLoad?.(); } catch (_) {}
    showBrokenState(RECONNECTING_TEXT, { showNext: true, retry: true });
  }

  function cancelReconnect({ keepAttempt = false } = {}) {
    reconnectEpoch++;
    reconnectItem = null;
    reconnectStatus = '';
    liveResume.cancel({ keepAttempt });
    syncBrokenNextVisibility();
  }

  function waitingForVideoFrame() {
    if (shared.playSession.token !== shared.playToken) return false;
    if (mpvLoadIsLive()) return Boolean(ctx.mpvStage.opening);
    const video = shared.elements?.video;
    const attached = Boolean(video && getActiveEl() === video);
    return Boolean(shared.currentItem && video && !video.hidden && !shared.playbackProblem
      && (attached || expectsPicture(shared.currentItem))
      && (shared.videoVeil.isSwitching() || $('app')?.classList.contains('video-switching')
        || (attached && (video.readyState < 2 || !hasPicture(video)))));
  }

  function pauseVideoStartup() {
    // Invalidate the selection, stream token and element generation before
    // tearing down either backend. Keep the item and queue for a fresh Play.
    shared.selectionSequence++;
    setStartingVideo(null);
    shared.playAttemptToken++;
    shared.playSession.userPaused = true;
    shared.playSession.pausedBeforeLoad = true;
    startOutcome.cancel();
    cancelReconnect({ keepAttempt: true });
    cancelScheduledCheck();
    stallWatchdog.stop();
    ctx.computer.clearComputerVideoStart();
    ctx.computer.clearPendingComputerStart();
    nowPlaying.stop();
    shared.verifiedPlaying = null;
    shared.pendingPartResume = null;
    const native = mpvLoadIsLive();
    if (native) releaseMpvPlayback({ beforeFirstFrame: true });
    abandonStreamAttempt();
    ctx.computer.releaseComputerSession();
    shared.computerPlayback = null;
    if (!native) showVideo(false, { immediate: true });
    setVideoClearance();
    applyPictureAspect(null);
    releaseTunerVideoSpace();
    shared.reserveSubtitleSlot?.(false);
    setMediaPriority(false);
    if (streamFailoverStatus()) publishStreamStatus(null);
    hideBrokenState();
    setMetaText(shared.currentItem);
    syncPlaybackUi('pause-before-load');
    return true;
  }

  /** A user pause (the Play/Pause button, Media Session pause). */
  function pauseFromUser() {
    playbackActions++;
    startWatch.end();
    if (!isBrowserLeadingBar() && waitingForVideoFrame()) return pauseVideoStartup();
    if (isMpvPlaybackActive()) {
      shared.playSession.userPaused = true;
      void controlMpvPlayback({ action: 'pause' });
      return true;
    }
    if (isBrowserLeadingBar()) {
      void pauseBrowserMedia();
      return;
    }
    shared.playAttemptToken++;
    // A pause during a start is no result for "Did not play last time".
    startOutcome.cancel();
    const el = getActiveEl();
    if (el === shared.elements?.video || (!el && shared.currentItem && expectsPicture(shared.currentItem))) {
      shared.playSession.userPaused = true;
      shared.hlsStartupBuffer?.abort();
    }
    if (isComputerItem(shared.currentItem)) {
      shared.playSession.userPaused = true;
      ctx.computer.clearComputerVideoStart();
    }
    if (el && !shared.playbackProblem && !el.paused && !el.ended) {
      // Already sounding, even while a reconnect attempt is still settling its
      // play(): end the episode but keep that stream, just paused, so Play
      // resumes it. The play() this pause interrupts is not a failure.
      if (shared.playSession.token === shared.playToken) shared.playSession.userPaused = true;
      cancelReconnect({ keepAttempt: true });
      hideBrokenState();
      // The status may still read "Reconnecting..." if `playing` has not yet
      // rewritten it; show the station's normal line again.
      if (shared.currentItem) setMetaText(shared.currentItem);
      el.pause();
      if (el === shared.elements.video) syncVideoClearance();
      return true;
    }
    if (!stopReconnecting()) el?.pause();
    if (el === shared.elements?.video) syncVideoClearance();
    syncPlaybackUi('pause-requested');
    return true;
  }

  /** True when this rejection is only the user's pause interrupting this
   *  session's first play(); any other start failure is still reported. */
  function pausedDuringStart(error, token) {
    return error?.name === 'AbortError'
      && shared.playSession.token === token && shared.playSession.userPaused === true;
  }

  /** Stop a waiting or running reconnect (sleep timer, user pause). */
  function stopReconnecting() {
    // Also drop a failure queued just before this stop, even with no episode yet.
    reconnectEpoch++;
    if (!liveResume.active) return false;
    const interrupted = liveResume.waiting || liveResume.inFlight;
    cancelReconnect();
    if (interrupted && shared.currentItem) {
      showBrokenState(RECONNECT_STOPPED_TEXT, { showNext: true, retry: true });
    }
    return interrupted;
  }

  /** One attempt: exactly what pressing Play on the broken item does. */
  async function runReconnectAttempt() {
    const item = reconnectItem;
    if (!item || shared.currentItem?.id !== item.id) return 'stop';
    const directStreamUrl = shared.playSession.directStreamUrl;
    try {
      await startPlayback(item, directStreamUrl ? { directStreamUrl } : {});
    } catch (error) {
      if (error?.code === 'CONTENT_RATING_BLOCKED') {
        stop();
        return 'stop';
      }
      return 'retry';
    }
    if (shared.playSession.stopReason) {
      // A full relay or a blocked play() will not clear by retrying.
      reconnectItem = null;
      reconnectStatus = '';
      syncBrokenNextVisibility();
      return 'stop';
    }
    const el = getActiveEl();
    return el && !shared.playbackProblem && !el.paused && !el.ended ? 'ok' : 'retry';
  }

  /** Invalidate an attempt that is still running, so a late finish cannot start
   *  playback after a cancel or a timeout. */
  function abandonStreamAttempt() {
    shared.playToken++;
    clearAudioStarts();
    cancelPendingResolution('Stream attempt abandoned');
    releaseRelay(0);
    invalidatePlaybackOwnership();
    ctx.streamLoader.destroyHls();
    ctx.streamLoader.destroyDash();
    ctx.streamLoader.destroyMp3Mse();
    if (!shared.elements) return;
    resetVideoTracks();
    clearMedia(shared.elements.audio);
    clearMedia(shared.elements.video);
    setPlaybackRelayed(false);
  }

  function abandonReconnectAttempt() {
    abandonStreamAttempt();
    // The retry status still needs a dock after the timed-out attempt is gone.
    if (!shared.elements.video.hidden && expectsPicture(shared.currentItem)) $('app')?.classList.add('video-switching');
    else showVideo(false);
    releaseVideoClearance();
    syncPlaybackUi('reconnect-abandoned');
  }

  // Playback cannot move the playhead faster than real time; this much slack
  // covers timer jitter. A larger advance is a jump (a live-edge correction or a
  // seek that fired no events), not playback.
  const PROGRESS_SLACK_SECONDS = 1;

  function startProgressSample(el) {
    const time = Number(el.currentTime);
    shared.playSession.lastTime = Number.isFinite(time) ? time : 0;
    shared.playSession.lastSampleAt = Date.now();
  }

  /** Credit only forward, unseeked playhead movement after `playing`, judged
   *  against the wall-clock time since the previous sample, so throttled
   *  timeupdate events (a minimised window) still count. */
  function notePlaybackProgress(el) {
    if (shared.playSession.lastTime == null || shared.playSession.seeking || el.paused || el.ended) return;
    const reconnecting = reconnectingCurrentItem();
    const videoFacts = el === shared.elements.video && hasPicture(el);
    if (shared.playSession.played && !reconnecting && !shared.hlsInstance && !videoFacts) return;
    const time = Number(el.currentTime);
    if (!Number.isFinite(time)) return;
    const sampledAt = Date.now();
    const step = time - shared.playSession.lastTime;
    const elapsed = Math.max(0, sampledAt - shared.playSession.lastSampleAt) / 1000;
    shared.playSession.lastTime = time;
    shared.playSession.lastSampleAt = sampledAt;
    if (step <= 0 || step > elapsed + PROGRESS_SLACK_SECONDS) return;
    if (reconnecting) liveResume.noteProgress(step * 1000);
    if (videoFacts && streamAddressesCurrent()) {
      const rendition = shared.dashSession ? shared.dashSession.videoRepresentation() : shared.playSession.hlsLevel;
      playedStreamNote.videoProgress(shared.currentItem?.id, shared.playSession.candidate?.url, el, activeStreamKind(),
        rendition, Math.min(step, elapsed) * 1000);
    } else if (shared.hlsInstance && !videoFacts) playedStreamNote.progress(step * 1000);
    if (shared.playSession.played) return;
    const { playToken } = shared;
    shared.playSession.progressed += step;
    // Listed and Auto: it began; the start watch's confirm window runs.
    startWatch.moved(playToken);
    if (shared.playSession.progressed >= 1) {
      shared.playSession.played = true;
      startWatch.end();
      if (el === shared.elements.video) maybeRevealVideoVeil();
      if (streamAddressesCurrent()) {
        // It plays: forget an earlier failure and remember the stream facts.
        const { currentItem } = shared;
        startOutcome.played(currentItem?.id);
        playedStreamNote.played(currentItem?.id);
        if (shared.playSession.addresses?.ordered && !shared.partPlayback) {
          rememberPlayedStationAddress(shared.currentItem, shared.playSession.candidate?.url);
        }
      }
    }
  }

  function noteSeeking(el, seeking) {
    shared.playSession.seeking = seeking;
    if (seeking) stallWatchdog.stop();
    // A seek's jump is never progress: continue counting from where it landed.
    if (!seeking && shared.playSession.lastTime != null) startProgressSample(el);
    // Watch again from where it landed: a stream frozen there sends no further
    // timeupdate or playing. A no-op unless the usual conditions hold.
    if (!seeking && !shared.computerPlayback) watchForStall();
  }

  function noteDuration(el) {
    const duration = Number(el.duration);
    if (Number.isNaN(duration)) return;
    shared.playSession.duration = duration;
    // A plain live stream has no length while it plays. When its connection
    // closes, the element reports the time played as the length just before
    // `ended`; the start stays known as unbounded so that end is still a drop.
    if (duration === Number.POSITIVE_INFINITY) shared.playSession.unbounded = true;
    shared.playSession.lengthGrowth = trackLengthGrowth(shared.playSession.lengthGrowth, duration, Date.now());
  }

  function noteStartFailure(error, token) {
    if (error?.name !== 'NotAllowedError' || shared.playSession.token !== token) return;
    // Autoplay policy: never loop on play(); end any episode with the normal message.
    shared.playSession.stopReason = 'NotAllowedError';
    reconnectStatus = '';
    syncBrokenNextVisibility();
  }

  function rememberPlayingItem() {
    if (shared.playSession.recentRecorded || !shared.currentItem) return;
    shared.playSession.recentRecorded = true;
    // Store the parent, never the chapter-specific relay/download copy.
    const { addresses } = shared.playSession;
    if (shared.partPlayback || hasPartsSource(shared.currentItem) || !addresses
        || (!addresses.ordered && !shared.currentItem._extra?.backupStreamUrls?.length)) {
      recordRecentPlay(shared.currentItem);
      return;
    }
    // Keep the order used at connection time even if the favorite is removed.
    const { main, backups } = addresses;
    const item = { ...shared.currentItem, _extra: { ...shared.currentItem._extra, backupStreamUrls: backups } };
    if (addresses.ordered) {
      delete item.backup_urls;
      delete item.stream_urls;
      delete item._extra.streamCandidates;
      delete item._extra.streams;
    }
    if (main) {
      // An edited address has no provider headers or format hint of its own.
      item._extra.recentMainStreamUrl = main;
      item.stream_url = main;
      item.stream_kind = '';
      delete item.headers;
      delete item.capture_headers;
      delete item.http_referrer;
      delete item.referrer;
      delete item.user_agent;
    }
    recordRecentPlay(item);
  }

  async function playActive() {
    const el = getActiveEl();
    if (!el) return false;
    const generation = playback.generation;
    // HLS/MSE streams attach via MediaSource so el.src may be empty even when active.
    const hasSource = !!el.src || !!shared.hlsInstance || !!shared.dashSession || !!shared.mp3MseSession;
    if (!hasSource) return false;
    setMediaPriority(true);
    if (shared.activePlaybackRelayed && !audioEngine.isAttached(el)) {
      await ctx.streamLoader.resumeEqualizerFromGesture();
    }
    if (!playback.owns(el, generation)) return false;
    ctx.computer.applyComputerLevelling();
    ctx.computer.watchComputerVideoStart(shared.computerPlayback);
    try {
      if (!await ctx.streamLoader.attemptMediaPlay(el)) return false;
      if (playback.owns(el, generation)) {
        hideBrokenState();
        if (shared.currentItem) setMetaText(shared.currentItem);
        syncPlaybackUi('play-resolved');
        if (audioEngine.isAttached(el)) {
          ctx.streamLoader.verifyEqualizerSignal(el, shared.playToken, playback.generation);
        }
      }
      return true;
    } catch (error) {
      if (playback.owns(el, generation)) {
        if (shared.computerPlayback) {
          if (!pausedDuringStart(error, shared.playToken)) await ctx.computer.handleComputerMediaError(el, error);
          return false;
        }
        console.warn('play() rejected:', error);
        showBrokenState('Playback did not start. Press Play to retry.', { showNext: false });
      }
      return false;
    }
  }

  /** Every user "play" (the Play button, Media Session, media keys) goes here,
   *  so a broken, reconnecting or given-up stream is rebuilt the same way. */
  async function playFromUser() {
    if (isMpvPlaybackActive()) {
      if (ctx.mpvStage.needsPinnedVideoEq(shared.currentItem)) {
        await switchToPinnedVideo();
        return true;
      }
      shared.playSession.sleepExpired = false;
      claimAudioFocusForNative();
      playbackActions++;
      shared.playSession.userPaused = false;
      const token = shared.playToken;
      await controlMpvPlayback({ action: 'play' });
      if (token !== shared.playToken || !isMpvPlaybackActive()) return false;
      ctx.mpvStage.syncMpvPlaybackUi();
      return true;
    }
    if (isBrowserLeadingBar()) {
      await toggleBrowserPlay(true);
      return true;
    }
    claimAudioFocusForNative();
    playbackActions++;
    if (shared.currentItem && shared.playSession.pausedBeforeLoad) {
      const item = shared.currentItem;
      if (!isContentAllowed(item, getState().settings)) {
        stop();
        return false;
      }
      const part = shared.partPlayback;
      await playItem(item, part ? {
        parts: part.parts, index: part.index, position: part.position, epoch: part.epoch,
      } : isComputerItem(item) ? {
        computerQueue: computerQueueState(), startAt: shared.computerStartAt, convertComputer: shared.computerRetryConvert,
      } : { directStreamUrl: shared.playSession.directStreamUrl });
      const active = getActiveEl();
      return shared.currentItem === item && (isMpvPlaybackActive() || Boolean(active && !shared.playbackProblem && !active.paused));
    }
    // A start on its way: let it finish (the first press is being answered).
    if ((shared.startsInFlight > 0 && !ctx.computer.canRestartComputerSession()) || shared.pendingPartResume
        || (isComputerItem(shared.currentItem) && shared.resolutionController && !shared.computerPlayback?.audioChange)) return false;
    if (shared.currentItem && !isContentAllowed(shared.currentItem, getState().settings)) {
      stop();
      return false;
    }
    const local = isComputerItem(shared.currentItem);
    if (shared.currentItem && !local && !streamAddressesCurrent()) {
      await playItem(shared.currentItem);
      const target = getActiveEl();
      return Boolean(target && !shared.playbackProblem && !target.paused);
    }
    // Waiting to reconnect: try now, inside the same episode (one at a time).
    if (reconnectPending()) {
      await liveResume.attemptNow();
      const target = getActiveEl();
      return Boolean(target && !shared.playbackProblem && !target.paused);
    }
    // A media element that has entered an error state cannot reliably recover
    // from another play() call. Re-register the endpoint and rebuild HLS/DASH so
    // the visible Play-to-retry promise is real.
    if (shared.playbackProblem && shared.currentItem) {
      const retryItem = shared.currentItem;
      const part = shared.partPlayback;
      const direct = shared.playSession.directStreamUrl;
      if (local && !shared.computerOpenRetryable) resetComputerTrackFailures();
      await playItem(retryItem, part ? {
        parts: part.parts, index: part.index, position: part.position, epoch: part.epoch,
      } : local ? {
        computerQueue: computerQueueState(), startAt: shared.computerStartAt,
        convertComputer: shared.computerRetryConvert, keepComputerTracks: true,
      } : direct ? { directStreamUrl: direct } : {});
      const retryTarget = getActiveEl();
      return Boolean(retryTarget && !shared.playbackProblem && !retryTarget.paused);
    }
    // Nothing left to resume: the stream ended (a live stream whose connection
    // closed without a reconnect), the element is in an error state, or its
    // media was torn down. play() on that does nothing useful, so the item
    // starts afresh with a new connection, as after Stop.
    const active = getActiveEl();
    if (shared.partPlayback?.finished && shared.partPlayback.parts[shared.partPlayback.index + 1]) {
      const { parts, index, epoch } = shared.partPlayback;
      await playItem(shared.currentItem, { parts, index: index + 1, epoch });
      return Boolean(getActiveEl() && !shared.playbackProblem && !getActiveEl().paused);
    }
    if (shared.currentItem && (!active || active.ended || active.error
        || (shared.computerPlayback?.finished && (shared.computerPlayback.hls || shared.currentItem._extra?.computer?.cueStart != null))
        || (!active.src && !shared.hlsInstance && !shared.dashSession && !shared.mp3MseSession))) {
      const freshItem = shared.currentItem;
      const direct = shared.playSession.directStreamUrl;
      await playItem(freshItem, local ? {
        computerQueue: computerQueueState(), startAt: shared.computerPlayback?.finished ? (shared.currentItem._extra?.computer?.cueStart ?? 0) : shared.computerStartAt,
        convertComputer: shared.computerPlayback?.hls && shared.computerRetryConvert, keepComputerTracks: true,
      } : direct ? { directStreamUrl: direct } : {});
      const freshTarget = getActiveEl();
      return Boolean(freshTarget && !shared.playbackProblem && !freshTarget.paused);
    }
    if (!active) return false;
    shared.playSession.sleepExpired = false;
    if (local || active === shared.elements.video) shared.playSession.userPaused = false;
    if (ctx.computer.finishComputerBufferedEnd(active)) return false;
    if (!local || active !== shared.elements.video) return duringAudioStart(playActive);
    const selection = shared.selectionSequence;
    setStartingVideo(shared.currentItem.id);
    try {
      return await duringAudioStart(playActive);
    } finally {
      if (selection === shared.selectionSequence) ctx.mpvStage.syncStartingVideo();
    }
  }

  function bindBrokenNext() {
    while (unsubBrokenNext.length) {
      try { unsubBrokenNext.pop()(); } catch (_) {}
    }
    unsubBrokenNext.push(
      subscribe('mode-change', syncBrokenNextVisibility),
      subscribe('current-item', syncBrokenNextVisibility),
      subscribe('favorites-change', syncBrokenNextVisibility),
      subscribe('playlists-change', syncBrokenNextVisibility),
      subscribe('settings-change', syncBrokenNextVisibility),
    );
    syncBrokenNextVisibility();
  }

  /** A network-ish end of playback: reconnect a live stream, else show the error. */
  function failPlayback(msg, options = {}) {
    const { playToken } = shared;
    if (!shouldReconnect()) {
      // Listed and Auto: a stream that never played; the next streams get a turn.
      if (startWatch.failed(playToken)) return;
      rememberCurrentPosition();
      showBrokenState(msg, options);
      // A start that never played (a stream that played already ended its
      // start's watch, so this changes nothing for it). Unreachable unless its
      // stream had answered.
      startOutcome.failed(shared.currentItem?.id, 'stream');
      return;
    }
    // Inside a running attempt the failure belongs to that attempt: record it so
    // the attempt settles as failed even if its play() already resolved.
    if (liveResume.inFlight && reconnectingCurrentItem()) {
      if (shared.playSession.token === shared.playToken) liveResume.failed();
      return;
    }
    // This may run inside an hls.js error callback. Tear down and switch to the
    // reconnecting state only after the current dispatch has finished. Further
    // errors from the same failure are coalesced into this one transition.
    if (queuedFailureToken === shared.playToken) return;
    const token = shared.playToken;
    const epoch = reconnectEpoch;
    queuedFailureToken = token;
    queueMicrotask(() => {
      if (queuedFailureToken === token) queuedFailureToken = 0;
      if (token !== shared.playToken || !shared.currentItem) return;
      // Sleep timer or a pause arrived first: no episode, just the plain error.
      if (epoch !== reconnectEpoch) {
        showBrokenState(msg, options);
        return;
      }
      if (!reconnectingCurrentItem()) {
        liveResume.cancel();
        reconnectItem = shared.currentItem;
        reconnectTried = new Set();
      }
      liveResume.failed();
    });
  }

  return {
    reconnectPending, waitingForVideoFrame, showBrokenState, notePlaybackProgress, watchForStall,
    rememberPlayingItem, noteDuration, playFromUser, hideBrokenState, startProgressSample,
    reconnectingCurrentItem, stallWatchdog, shouldReconnect, failPlayback, noteSeeking,
    noteStartFailure, pausedDuringStart, cancelReconnect, liveResume, reportUnplayable, pauseFromUser,
    canOfferBrokenNext, syncBrokenNextVisibility, stopReconnecting, registerBrokenNextProvider,
    bindBrokenNext,
    get status() { return reconnectStatus; },
    clearStatus() { reconnectStatus = ''; },
    get tried() { return reconnectTried; },
    resetTried() { reconnectTried = new Set(); },
    notePlaybackAction() { playbackActions++; },
    getPlaybackActionCount() { return playbackActions; },
  };
}
