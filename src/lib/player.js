/**
 * Global player controller. Single player instance for the whole app -
 * survives mode switches. Supports audio, direct video, HLS (via vendored hls.js).
 */

import {
  getState, setCurrentItem, setStartingVideo, emit, saveVolume, isFavorite, persistFavoriteMetadata,
} from './state.js';
import { repositionEqQuickMenu } from './eq-quick-menu.js';
import { bindVideoPosition } from './video-position.js';
import { isComputerItem, safeExternalUrl } from './item-model.js';
import { isComputerMusic, levellingMode } from './computer-levelling.js';
import { bindComputerTracks } from './computer-tracks.js';
import { isTabShown } from './top-tabs.js';
import { normalizeChapters } from '../modes/computer-chapters.js';
import {
  cancelComputerAdvance, clearComputerQueue, setComputerQueue, computerOpenMessage, computerQueueState,
  isComputerFolderRefusal, isComputerFormatError, playNextComputerQueueEntry,
} from './computer-play.js';
import { bindPlayerActions } from './player-actions.js';
import { createPlaybackState } from './player-state.js';
import { repairFiniteMediaFields, resolveMediaAction } from './media-capabilities.js';
import { createAudioEngine } from './audio-engine.js';
import { createAudioSignal } from './audio-signal.js';
import { normalizeVisualizerAudioTap } from './visualizer-settings.js';
import {
  browserAction, getBrowserSourceKey, getBrowserState, getBrowserTimeline, isBrowserAudible,
  isBrowserPlayingAudio, isWebBookmarkItem, openInBrowser, seekBrowserMedia, syncBrowserEq,
  syncBrowserVolume, toggleBrowserPlay,
} from './browser-client.js';
import { isVideoSeekKey, seekKeyTarget } from './seek-keys.js';
import { createBrowserAudioBridge } from './browser-audio.js';
import { fetchMpvAudioPcm } from './mpv-client.js';
import {
  controlMpvPlayback, getMpvSnapshot, isMpvPlaybackActive, mpvLoadIsLive, releaseMpvPlayback,
  seekMpvPlayback, syncMpvSurface, updateMpvPicture,
} from './mpv-playback.js';
import { clampVolume, elementVolumeChange } from './volume-stepper.js';
import { effectiveItemEq } from './eq-computer-pins.js';
import { getEffectiveEq, loadEqState } from './eq-store.js';
import { createVideoQuality } from './video-quality.js';
import { isContentAllowed } from './content-rating.js';
import { isComputerMediaLocked } from './computer-lock.js';
import { expectsPicture, hasPicture } from './video-picture.js';
import { createNowPlayingPoller } from './now-playing.js';
import { createPlayedStreamNote } from './played-streams.js';
import { isLiveMedia } from './live-resume.js';
import { bindPicturePanel } from './picture-panel.js';
import {
  isPlaceholderFavorite, stationStreamAddresses, stationStreamSource,
} from './station-stream-addresses.js';
import { cancelScheduledCheck, resumeCheck, verifiedDidNotPlay } from './best-stream-auto.js';
import { createStartWatch, START_FAILOVER_MS } from './start-failover.js';
import { MEDIA_ADVANCING_EVENT } from './play-clock.js';
import { createStartOutcome } from './did-not-play.js';
import { itemForPart } from './media-parts.js';
import { partResumeGeneration } from './part-resume.js';
import { createPlayerUi, streamSubtitleSlot, $ } from './player-ui.js';
import { createPlayerBrowserSync } from './player-browser-sync.js';
import { createPlayerComputer, COMPUTER_PREPARING_MS } from './player-computer.js';
import { bindDockFullscreen, COMMERCIAL_PERCENT, createVideoVeil } from './video-veil.js';
import { createCommercialController } from './player-commercial.js';
import { createVideoFlipController } from './player-video-flip.js';
import { createVideoDock } from './player-video-dock.js';
import { createPlayerTransport } from './player-transport.js';
import { createStreamResolution } from './player-stream-resolution.js';
import { createReconnectController } from './player-reconnect.js';
import { createStreamLoader } from './player-stream-loader.js';
import {
  createMpvStageController, readMpvStageBounds as measureMpvStage, pictureRatio,
} from './player-mpv-stage.js';
import { bindPlayerControlsAndLifecycle } from './player-controls.js';
import { canPauseVideoBuffer, hasSeekableLength, playingStationAddress as stationAddress } from './player-timeline.js';

export { BROWSER_BAR_CHANGE, BROWSER_YIELD_HOME } from './player-browser-sync.js';
export { COMPUTER_CONVERTED_CHANGE, COMPUTER_LEVELLING_CHANGE } from './player-computer.js';
export { hasSeekableLength, LIVE_GROWTH, trackLengthGrowth, mediaTimeline } from './player-timeline.js';

export const PLAYER_SILENT_CHANGE = 'player-silent-change';

let hlsLoader;
let videoQuality = null;
let currentItem = null;
let partPlayback = null;
let computerPlayback = null;
let pendingComputerStart = null;
let computerTracks = null;
let dockFullscreen = null;
// Invalidate deferred selections even before routing accepts a request.
// selectionSequence owns in-flight media and must survive duplicate clicks.
let playbackSelectionGeneration = 0;
let selectionSequence = 0;
let routingComputerSelection = 0;
let reserveSubtitleSlot;
let computerOpenRetryable = false;
let computerStartAt;
let computerRetryConvert = false;
let pendingPartResume = null;
let bar = null;
let elements = null;
let playerSilent = false;
let playbackProblem = null;
let mediaPriorityActive = false;
const playback = createPlaybackState();
const mediaEventBindings = new Map();
let playToken = 0; // monotonic counter - guards against rapid item switches
// Auto (verified): the verified better stream the current station plays on.
let verifiedPlaying = null;
// Listed and Auto: a stream that connected but did not play releases the
// streams not tried yet (start-failover.js).
const startWatch = createStartWatch({
  onNext: (item, tried, token) => {
    // Not this start's result yet: the next stream has its own time limit.
    playSession.handingOver = true;
    finishStreamAttempt('failed');
    startOutcome.handOver(item.id);
    // Never inside the callback that reported the failure (hls.js, dash.js).
    queueMicrotask(() => {
      if (token !== playToken || currentItem?.id !== item.id) return;
      if (playSession.userPaused || !streamAddressesCurrent()) {
        playSession.handingOver = false;
        maybeRevealVideoVeil();
        return;
      }
      playNextStreams(item, tried);
    });
  },
});

// "Did not play last time" (did-not-play.js): the result of each start the
// user asked for. It only listens: a play is never held up or stopped by it.
// Past the start time limit, a stream that another stream is about to take
// over from (start-failover.js) is not the result yet.
const startOutcome = createStartOutcome({ limitMs: START_FAILOVER_MS, handingOver: () => startWatch.active });

/** The verified better stream the current station plays on, or null. */
export function getVerifiedStream() {
  return verifiedPlaying && currentItem ? { itemId: currentItem.id, ...verifiedPlaying } : null;
}
let resolutionController = null;
let activePlaybackRelayed = false;
const audioStarts = new Set();

// Every import of the facade owns a complete player. Mutable session values
// are read through shared at the point of use, including after awaits.
const shared = {
  hlsInstance: null,
  hlsRecoverySession: null,
  hlsVideoQuality: null,
  dashSession: null,
  mp3MseSession: null,
  hlsStartupBuffer: null,
  pendingPlay: null,
  playAttemptToken: 0,
  playerWaveform: null,
  browserSeeking: false,
  cancelBarScrub: null,
  embeddedChapters: null,
  mpvLoopbackAvailable: false,
  activeRelayId: '',
  loudnessScheduled: false,
  lastTunerStatus: '',
  unbindShuffleClick: null,
  unbindDurationToggle: null,
  get currentItem() { return currentItem; },
  set currentItem(value) { currentItem = value; },
  get playbackProblem() { return playbackProblem; },
  set playbackProblem(value) { playbackProblem = value; },
  get reconnectStatus() { return reconnect.status; },
  get pendingPartResume() { return pendingPartResume; },
  set pendingPartResume(value) { pendingPartResume = value; },
  get pendingComputerStart() { return pendingComputerStart; },
  set pendingComputerStart(value) { pendingComputerStart = value; },
  get playSession() { return playSession; },
  set playSession(value) { playSession = value; },
  get chapterIndex() { return transport.chapterIndex; },
  get computerPlayback() { return computerPlayback; },
  set computerPlayback(value) { computerPlayback = value; },
  get verifiedPlaying() { return verifiedPlaying; },
  set verifiedPlaying(value) { verifiedPlaying = value; },
  get partPlayback() { return partPlayback; },
  set partPlayback(value) { partPlayback = value; },
  get computerTracks() { return computerTracks; },
  get computerRetryConvert() { return computerRetryConvert; },
  set computerRetryConvert(value) { computerRetryConvert = value; },
  get computerStartAt() { return computerStartAt; },
  set computerStartAt(value) { computerStartAt = value; },
  get playToken() { return playToken; },
  set playToken(value) { playToken = value; },
  unattachedComputerStartToken: 0,
  get computerOpenRetryable() { return computerOpenRetryable; },
  set computerOpenRetryable(value) { computerOpenRetryable = value; },
  get resolutionController() { return resolutionController; },
  set resolutionController(value) { resolutionController = value; },
  get gaplessSignalSource() { return gaplessSignalSource; },
  set gaplessSignalSource(value) { gaplessSignalSource = value; },
  get activePlaybackRelayed() { return activePlaybackRelayed; },
  set activePlaybackRelayed(value) { activePlaybackRelayed = value; syncPlayerLoudness(); },
  get hlsLoader() { return hlsLoader; },
  get elements() { return elements; },
  get bar() { return bar; },
  get videoVeil() { return videoVeil; },
  get videoQuality() { return videoQuality; },
  get dockFullscreen() { return dockFullscreen; },
  get reserveSubtitleSlot() { return reserveSubtitleSlot; },
  get setPictureItem() { return setPictureItem; },
  get startsInFlight() { return startsInFlight; },
  get selectionSequence() { return selectionSequence; },
  set selectionSequence(value) { selectionSequence = value; },
  get routingComputerSelection() { return routingComputerSelection; },
  set routingComputerSelection(value) { routingComputerSelection = value; },
};

const audioEngine = createAudioEngine({
  getActiveElement: () => activePlaybackRelayed ? playback.activeElement : null,
  isPlaybackPending: () => audioStarts.size > 0 || Boolean(pendingComputerStart)
    || (shared.pendingPlay && playback.owns(shared.pendingPlay.element, shared.pendingPlay.generation)),
  onStatus: (status) => {
    syncPlayerLoudness(status);
    emit('eq-engine-change', status);
  },
});

async function duringAudioStart(start) {
  const pending = {};
  audioStarts.add(pending);
  audioEngine.updateIdle();
  try {
    return await start();
  } finally {
    audioStarts.delete(pending);
    audioEngine.updateIdle();
  }
}

function clearAudioStarts() {
  audioStarts.clear();
  audioEngine.updateIdle();
}

// Native playback bypasses the Web Audio graph. Each process has its own
// loopback sequence and shares one virtual analyser across all visuals.
const mpvAudioBridge = createBrowserAudioBridge({ fetchPcm: fetchMpvAudioPcm });
let gaplessSignalSource;
function nativeSignalSourceKey() {
  if (isBrowserPlayingAudio() && !getState().isPlaying) return getBrowserSourceKey();
  return isMpvPlaybackActive() ? `mpv:${playToken}` : null;
}
const signalSourceKey = () => gaplessSignalSource?.generation === playback.generation
  ? gaplessSignalSource.key
  : nativeSignalSourceKey() ?? `${playToken}:${playback.generation}`;

const audioSignal = createAudioSignal({
  source: {
    // Native status changes wake the signal, so unsupported MPV sessions
    // need no repeated probes for a Web Audio tap.
    isPlaying: () => getState().isPlaying === true
      ? !isMpvPlaybackActive() || shared.mpvLoopbackAvailable
      : isBrowserPlayingAudio(),
    // Muted or turned all the way down (by hand or a sleep-timer fade): the
    // meter rests. Both elements are muted and set together (setMuted,
    // setVolume); a volumechange on either calls refresh() (initPlayer).
    isAudible: () => (
      getState().isPlaying === true
        ? !isPlayerSilent()
        : (isBrowserAudible() && clampVolume(elements?.vol?.value ?? 100) > 0)
    ),
    // The volume the tap hears the sound at (it is after the element's
    // volume); read once per frame, so the visualizer can make up for it.
    getVolume: () => {
      const playing = getState().isPlaying === true;
      if (playing ? isMpvPlaybackActive() : isBrowserPlayingAudio()) {
        const observed = playing ? getMpvSnapshot()?.volume : null;
        if (Number.isFinite(observed) && observed >= 0 && observed <= 100) return observed / 100;
        return clampVolume(elements?.vol?.value ?? 100) / 100;
      }
      const el = playback.activeElement || elements?.audio;
      const volume = Number(el?.volume);
      return Number.isFinite(volume) ? volume : 1;
    },
    getAnalyser: () => {
      const el = playback.activeElement;
      if (el && activePlaybackRelayed && !playbackProblem && ((!el.paused && !el.ended) || readyComputerStandby(el))) {
        browserAudioBridge.release();
        mpvAudioBridge.release();
        // Pre-EQ (default) or post-EQ, as the Visualizer setting says; a
        // change lets go of the old tap (a gap: tapVersion).
        audioEngine.setVisualTapMode(normalizeVisualizerAudioTap(getState().settings?.visualizerAudioTap));
        return audioEngine.visualTapFor(el);
      }
      if (isMpvPlaybackActive() && getState().isPlaying === true && !playbackProblem && shared.mpvLoopbackAvailable) {
        audioEngine.releaseVisualTap();
        browserAudioBridge.release();
        return mpvAudioBridge.getAnalyser();
      }
      mpvAudioBridge.release();
      if (getState().isPlaying !== true && isBrowserAudible() && getBrowserState().loopback_available === true) {
        audioEngine.releaseVisualTap();
        return browserAudioBridge.getAnalyser();
      }
      return null;
    },
    release: () => {
      audioEngine.releaseVisualTap();
      browserAudioBridge.release();
      mpvAudioBridge.release();
    },
    // A gapless handoff keeps reading the same visual tap.
    getSourceKey: signalSourceKey,
    getHandoffTime: () => gaplessSignalSource?.generation === playback.generation
      ? gaplessSignalSource.time : undefined,
  },
});

/** The shared sound signal for visuals (audio-signal.js). */
export function getAudioSignal() { return audioSignal; }

function effectiveEqCurve(item = currentItem) {
  if (!item?.id) return getEffectiveEq(loadEqState(), '', false);
  return effectiveItemEq(loadEqState(), item, isFavorite(item.id));
}

// What this play session has shown so far. A new one starts with every
// playItem() call, including each automatic reconnect attempt.
function newPlaySession(token) {
  return {
    token,
    addressSignature: '',
    addresses: null,
    directStreamUrl: '',
    candidate: null,
    played: false, // the playhead really moved forward 1 s after a `playing` event
    recentRecorded: false,
    lastTime: null, // playhead at the last sample; null until `playing`
    lastSampleAt: 0, // wall-clock time of that sample
    progressed: 0,
    seeking: false,
    duration: undefined, // last known duration; NaN (unknown) is never stored
    lengthGrowth: null, // the lengths reported in this start (trackLengthGrowth)
    unbounded: false, // the duration was Infinity at some point of this start
    hlsLevel: null,
    hasVideoTrack: null,
    hlsLive: null, // hls.js playlist type, once known
    stopReason: '', // a failure that must end an auto-reconnect episode
    userPaused: false,
    pausedBeforeLoad: false,
    videoPlayRequested: false,
    videoPlaying: false, // this attachment has reported playing
    videoReattaching: false,
    videoReattached: false,
    handingOver: false,
    sleepExpired: false,
  };
}
let playSession = newPlaySession(0);

export function streamFailoverStatus() { return playSession.failover || null; }

function publishStreamStatus(status) {
  playSession.failover = status;
  emit('stream-failover-status', status);
  if (status && currentItem && elements) setMetaText(currentItem);
}

function finishStreamAttempt(state) {
  const status = streamFailoverStatus();
  if (!status || status.state === state) return;
  const failedUrls = state === 'playing' ? [] : [...new Set([...status.failedUrls, status.url])];
  publishStreamStatus({ ...status, state, failedUrls });
}

function streamAddressesCurrent() {
  return !isComputerItem(currentItem)
    && JSON.stringify(stationStreamAddresses(currentItem)) === playSession.addressSignature;
}

function activeStreamKind() {
  return computerPlayback?.kind || playSession.candidate?.kind || currentItem?.stream_kind;
}

// The song a Shoutcast/Icecast station announces (see now-playing.js). Only
// plain live audio that is sounding through the relay is followed; anything
// else, a pause, an error or a reconnect wait stops it. A reconnect plays a
// new relay token, which is followed from then on.
// The format and bitrate the relay read from the station's reply come with
// the same poll; they are remembered once the start has played
// (played-streams.js).
const playedStreamNote = createPlayedStreamNote();
const nowPlaying = createNowPlayingPoller({
  onChange: (state) => onSongChange(state),
  onStream: ({ itemId, stream }) => {
    if (itemId && itemId === currentItem?.id && streamAddressesCurrent()) playedStreamNote.heard(itemId, stream);
  },
  now: () => Date.now(),
});

function songTitleEligible() {
  const el = playback.activeElement;
  return Boolean(elements && currentItem && !isComputerItem(currentItem) && shared.activeRelayId && activePlaybackRelayed
    && el === elements.audio && activeStreamKind() === 'audio'
    && !shared.hlsInstance && !shared.dashSession && !el.paused && !el.ended && !playbackProblem
    && playSession.token === playToken && !reconnectPending()
    && isLiveMedia({
      delivery: currentItem.delivery,
      hlsLive: playSession.hlsLive,
      duration: playSession.duration,
    }));
}

function syncNowPlaying() {
  if (songTitleEligible()) nowPlaying.follow(shared.activeRelayId, { itemId: currentItem.id });
  else nowPlaying.stop();
}

/** The song to show for this item now, or ''. */
function currentSongTitle(item) {
  const state = nowPlaying.state;
  return state?.title && shared.activeRelayId && state.mediaId === shared.activeRelayId && state.itemId === item?.id
    ? state.title : '';
}

function cancelPendingResolution(reason = 'Playback selection changed') {
  const controller = resolutionController;
  resolutionController = null;
  if (controller && !controller.signal.aborted) {
    controller.abort(new DOMException(reason, 'AbortError'));
  }
}

// The dock's veil (lib/video-veil.js): black while one video replaces
// another, see-through dark during a commercial. Every show and lift of it
// goes through this one controller.
let videoVeil = createVideoVeil();

let unbindVideoDock = null;

function mediaElements() {
  return [elements.audio, elements.standby, elements.video].filter(Boolean);
}

function userVolume() {
  return Math.max(0, Math.min(1, Number(elements.vol.value) / 100));
}

function bindVideoDock() {
  unbindVideoDock?.();
  const dock = $('video-dock');
  setCommercial(false, { immediate: true });
  videoVeil.clear();
  commercial.resetCommercialUi();

  videoVeil = createVideoVeil({ dock, video: elements.video });
  const doc = document;
  dock?.setAttribute?.('tabindex', '-1');
  const fullscreenButton = $('video-fullscreen-btn');
  fullscreenButton?.addEventListener('keydown', suppressTransportRepeat);
  dockFullscreen = bindDockFullscreen({
    dock, doc, button: fullscreenButton, appButton: $('app-fullscreen-btn'), video: elements.video, onChange: () => {
      syncCommercialButton();
      syncVideoFlipSurface();
      if (isMpvPlaybackActive()) void syncMpvSurface({ immediate: true });
    },
  });
  const fullscreen = dockFullscreen;
  const unbindWheel = videoDock.bindVideoWheel(dock);
  const unbindPosition = bindVideoPosition(dock, $('video-dock-pos-btn'), () => {
    if (isMpvPlaybackActive()) void syncMpvSurface({ immediate: true });
    else repositionEqQuickMenu();
  });
  const button = $('video-commercial-btn');
  const restore = dock?.querySelector?.('.video-veil-restore');
  const onRestore = () => setCommercial(false);
  button?.addEventListener('click', toggleCommercial);
  restore?.addEventListener('click', onRestore);
  const onVideoKeydown = (event) => {
    if ((event.target === dock || event.target === elements.video)
        && (event.key === ' ' || event.key === 'Spacebar')
        && !elements.video.controls && videoFlip.flipped && !mpvLoadIsLive()
        && !event.defaultPrevented && !event.isComposing && !event.target.isContentEditable
        && !event.ctrlKey && !event.altKey && !event.metaKey && !higherLayerOpen()) {
      event.preventDefault();
      if (!event.repeat) void togglePlay().catch(() => {});
      return;
    }
    if (computerPlayback?.kind !== 'video' || getActiveEl() !== elements.video) return;
    if (event.target === elements.video && !event.target.isContentEditable) suppressTransportRepeat(event);
    if (!isVideoSeekKey(event) || higherLayerOpen()) return;
    const target = seekKeyTarget(event, computerPosition(elements.video), computerDuration(elements.video));
    if (target != null) seekFromControls(elements.video, target);
  };
  doc.addEventListener?.('keydown', onVideoKeydown);
  doc.addEventListener?.('keydown', onCommercialEscape);
  unbindVideoDock = () => {
    unbindWheel();
    unbindPosition();
    fullscreen.destroy();
    fullscreenButton?.removeEventListener('keydown', suppressTransportRepeat);
    button?.removeEventListener('click', toggleCommercial);
    restore?.removeEventListener('click', onRestore);
    doc.removeEventListener?.('keydown', onVideoKeydown);
    doc.removeEventListener?.('keydown', onCommercialEscape);
  };
  syncCommercialButton();
}

let setPictureItem = () => {};

function applyPictureAspect(ratio) {
  const style = $('app')?.style;
  if (Number.isFinite(ratio) && ratio > 0) {
    if (style?.getPropertyValue?.('--picture-ratio') !== String(ratio)) style?.setProperty?.('--picture-ratio', String(ratio));
  } else if (style?.getPropertyValue?.('--picture-ratio')) {
    style.removeProperty('--picture-ratio');
  }
}

function getActiveEl() {
  return playback.activeElement;
}

function setMediaPriority(active) {
  const next = active === true;
  if (mediaPriorityActive === next) return;
  mediaPriorityActive = next;
  emit('media-priority-change', next);
}

// Whether the media really advances now: true from the element's `playing`
// event until `waiting` (out of data), a pause, the end, an error, a switch
// or Stop. `play` alone (isPlaying) can come long before any sound. Published
// as MEDIA_ADVANCING_EVENT for the play clock (play-clock.js).
let mediaAdvancing = false;

function setMediaAdvancing(next) {
  const value = next === true;
  if (value === mediaAdvancing) return;
  mediaAdvancing = value;
  emit(MEDIA_ADVANCING_EVENT, value);
}

/** Whether the media advances now (see setMediaAdvancing). */
export function isMediaAdvancing() { return mediaAdvancing; }

export function playingStationAddress(item) {
  return stationAddress(item, currentItem, playSession, mediaAdvancing, streamAddressesCurrent);
}

function unbindMediaEvents(el) {
  const bindings = mediaEventBindings.get(el);
  if (!bindings) return;
  for (const [name, handler] of bindings) el.removeEventListener(name, handler);
  mediaEventBindings.delete(el);
}

function sleepAllowsPlayback() {
  const deadline = getState().sleepTimer.until;
  return !playSession.sleepExpired && (deadline == null || Date.now() < deadline);
}

function canAdvanceAfterTrack() {
  return !pendingComputerStart && sleepAllowsPlayback();
}

function bindMediaEvents(el, generation, onHlsReady) {
  unbindMediaEvents(el);
  const owned = (handler) => (event) => {
    if (playback.owns(el, generation)) handler(event);
  };
  const onTimeUpdate = owned(() => {
    if (el === elements.video && playSession.videoReattaching) return;
    const wasRecovering = shared.hlsRecoverySession?.isRecovering;
    if (playSession.videoPlaying && !el.paused && !el.seeking) shared.hlsRecoverySession?.noteProgress(el.currentTime);
    if (!computerPlayback) {
      if (el !== elements.video || playSession.videoPlaying) {
        notePlaybackProgress(el);
        watchForStall();
      }
    } else if (updateComputerProgress(computerPlayback, el)) {
      handleComputerMediaError(el, null, { noFrames: true }).catch(() => {});
      return;
    }
    if (!transport.scrubbing && noteComputerCueBoundary(el)) return;
    // A same-file CUE transition can seek without another playing event.
    if (!playSession.recentRecorded && computerPlayback?.started && !computerPlayback.finished
        && currentItem?._extra?.computer?.cueStart != null && !el.paused && !el.seeking && !el.ended && !el.error
        && el.currentTime > computerPlayback.resumeOrigin) rememberPlayingItem();
    if (wasRecovering && !shared.hlsRecoverySession?.isRecovering && el === elements.video) maybeRevealVideoVeil();
    noteComputerHlsFrame(el);
    if (finishComputerBufferedEnd(el)) return;
    rememberCurrentPosition(el, { force: false });
    if (computerPlayback) prepareComputerStandby(el);
    syncPlaybackUi('timeupdate');
  });
  const onDurationChange = owned(() => {
    noteDuration(el);
    seekComputerPosition(el);
    const part = partPlayback;
    if (part?.seekPending && hasSeekableLength(el.duration)) {
      part.seekPending = false;
      if (part.position < el.duration) el.currentTime = part.position;
    }
    if (computerPlayback) prepareComputerStandby(el);
    syncPlaybackUi('durationchange');
  });
  // The stream delivered data: it answered ("Did not play last time").
  const onData = owned((event) => {
    if (event.type === 'progress' && el === getActiveEl()) syncSkipAndFlipControls();
    if (event.type === 'loadeddata' && el === elements.video) clearComputerAudioPoster();
    if (!computerPlayback) startOutcome.answered(currentItem?.id);
  });
  const onComputerFrame = owned(() => {
    noteComputerHlsFrame(el);
    if (computerPlayback?.hls) syncPlaybackUi('computer-frame');
  });
  const onStalled = owned(() => {
    if (!el.paused && !el.ended) shared.hlsRecoverySession?.noteStalled();
    syncPlaybackUi('stalled');
  });
  // `waiting` means playback really stopped for lack of data. `stalled` alone
  // only means fetching paused while buffered media may keep playing, so it
  // does not count as an interruption of a reconnected stream.
  const onWaiting = owned(() => {
    if (finishComputerBufferedEnd(el)) return;
    if (!el.paused && !el.ended) shared.hlsRecoverySession?.noteStalled();
    syncPlaybackUi('waiting');
    // Buffering: still "playing" for the controls, but no time passes in it.
    setMediaAdvancing(false);
  });
  const onPlay = owned(() => {
    if (el === elements.video) {
      if (playSession.videoReattaching || el.paused) return;
      playSession.videoPlayRequested = true;
    }
    if (computerPlayback?.hls && computerPlayback.finished) {
      playFromUser().catch(() => {});
      return;
    }
    if (computerPlayback?.bufferedEnd != null) {
      playSession.userPaused = false;
      if (finishComputerBufferedEnd(el)) return;
    }
    setMediaPriority(true);
    hideBrokenState();
    if (currentItem) setMetaText(currentItem);
    syncPlaybackUi('play');
  });
  const onComputerPlaying = () => {
    if (el.ended || (computerPlayback.hls && computerPlayback.finished)) return;
    setMediaPriority(true);
    noteComputerHlsFrame(el);
    if (!computerPlayback.hls || !computerPlayback.seekPending) clearComputerVideoStart();
    computerPlayback.started = true;
    computerPlayback.finished = false;
    prepareComputerStandby(el);
    syncLoudnessRequests();
    computerPlayback.resumeOrigin = el.currentTime;
    computerPlayback.videoTime = el.currentTime;
    playSession.userPaused = false;
    noteDuration(el);
    hideBrokenState();
    if (el === elements.video) syncVideoClearance();
    if (playSession.navigation?.skipped) {
      playSession.navigation.skipped = false;
      showComputerPlayMessage('Skipped unreadable files.', { transient: true });
    } else if (currentItem) setMetaText(currentItem);
    syncPlaybackUi('playing');
    setMediaAdvancing(getState().isPlaying === true);
  };
  function beginVideoPlaying(el) {
    if (el.paused || playSession.videoReattaching) return false;
    if (!playSession.videoPlaying && !computerPlayback) startProgressSample(el);
    playSession.userPaused = false;
    playSession.videoPlaying = true;
    clearComputerAudioPoster();
    return true;
  }
  const onPlaying = owned(() => {
    if (el === elements.video && !beginVideoPlaying(el)) return;
    if (!el.ended && !el.error && !computerPlayback?.finished) rememberPlayingItem();
    if (computerPlayback) return onComputerPlaying();
    if (partPlayback) partPlayback.started = true;
    setMediaPriority(true);
    // Listed and Auto: the first `playing` of this start (start-failover.js).
    startWatch.playing(playToken);
    finishStreamAttempt('playing');
    startOutcome.answered(currentItem?.id);
    shared.hlsRecoverySession?.notePlaying();
    if (playSession.lastTime == null) startProgressSample(el);
    noteDuration(el);
    if (reconnectingCurrentItem()) reconnect.clearStatus();
    hideBrokenState();
    if (el === elements.video) syncVideoClearance();
    if (currentItem) setMetaText(currentItem);
    watchForStall();
    syncPlaybackUi('playing');
    setMediaAdvancing(getState().isPlaying === true);
    // Auto (verified): the check waits VERIFY_AFTER_MS of play from the first
    // `playing` of a start, and again after a pause; nothing new when one is
    // already planned for this station.
    if (currentItem && !playSession.directStreamUrl && streamAddressesCurrent()) {
      resumeCheck(currentItem, { settings: getState().settings, current: () => currentItem, nowPlaying: getNowPlaying });
    }
  });
  const pausedNow = () => {
    // Auto (verified): a pause ends the background check's session.
    cancelScheduledCheck();
    stallWatchdog.stop();
    setMediaPriority(false);
    shared.hlsRecoverySession?.notePaused();
    syncPlaybackUi('pause');
  };
  const onPaused = owned(() => {
    // Detaching a MediaSource can emit pause during recovery.
    const started = playSession.videoPlayRequested || playSession.videoPlaying;
    if (playSession.videoReattaching
        || (shared.hlsRecoverySession?.isRecovering && !started && !playSession.userPaused)) return;
    if (el === elements.video && !el.ended) {
      playSession.videoPlayRequested = false;
      playSession.videoPlaying = false;
      if (started && el.paused && !el.error && !playbackProblem) {
        playSession.userPaused = true;
        startWatch.end();
        shared.hlsStartupBuffer?.abort();
      }
      maybeRevealVideoVeil();
    } else if (computerPlayback && !el.error && !el.ended) {
      playSession.userPaused = true;
    }
    const status = streamFailoverStatus();
    if (status?.state === 'trying' || status?.state === 'playing') {
      publishStreamStatus(null);
      if (status.state === 'trying') setMetaText(currentItem);
    }
    rememberCurrentPosition(el);
    pausedNow();
  });
  const onEnded = owned(() => {
    if (computerPlayback && currentItem?._extra?.computer?.cueStart != null && !el.ended) return;
    if (holdEndDuringScrub(el, onEnded)) return;
    if (el === elements.video) maybeRevealVideoVeil();
    const prepared = readyComputerStandby(el);
    if (prepared) {
      prepared.unbind();
      forgetComputerStandby();
    } else pausedNow();
    if (computerPlayback) {
      finishComputerTrack(el, prepared);
      return;
    }
    if (pendingComputerStart) showPendingComputerHint(pendingComputerStart);
    if (partPlayback) {
      finishPart(el);
      return;
    }
    // A plain live stream (Icecast/MP3) "ends" when its connection closes.
    const kind = activeStreamKind();
    const progressive = kind === 'audio' || kind === 'video';
    if (progressive && playSession.unbounded && shouldReconnect()) {
      failPlayback('Playback error');
    } else if (!playSession.unbounded && canAdvanceAfterTrack()) {
      emit('media-ended', { item: currentItem });
    }
  });
  const onError = owned(() => {
    discardComputerStandby();
    if (el === elements.video) clearComputerAudioPoster();
    if (computerPlayback) {
      const formatError = isComputerFormatError(el.error);
      if (shared.pendingPlay?.element !== el || formatError) {
        handleComputerMediaError(el).catch(() => {});
      }
      return;
    }
    // The play() promise is the authoritative result while an attempt is
    // pending. Some streams emit an interim error while negotiating a redirect
    // or codec; pausing here aborts an attempt that may otherwise succeed.
    if (shared.hlsRecoverySession?.isRecovering) return;
    if ((el.error || shared.pendingPlay?.element !== el) && el === elements.video) {
      if (shared.dashSession?.recoverFixed()) return;
      if (shared.hlsVideoQuality && !shared.hlsInstance.autoLevelEnabled && !playSession.userPaused) {
        shared.hlsVideoQuality.resumeAuto();
        shared.hlsRecoverySession?.handleFatal({ fatal: true, type: 'mediaError' });
        return;
      }
    }
    if (shared.pendingPlay?.element !== el) failPlayback('Playback error');
  });
  const bindings = [
    ['timeupdate', onTimeUpdate],
    ['resize', owned(() => {
      if (el === elements.video) {
        syncVideoTrack(el);
        syncPlaybackUi('video-resize');
      }
    })],
    ['loadedmetadata', owned(() => {
      if (el === elements.video) {
        syncVideoTrack(el);
        syncVideoFlipSurface();
      }
      onDurationChange();
    })],
    ['durationchange', onDurationChange],
    ...(computerPlayback?.hls ? [['canplay', onComputerFrame], ['loadeddata', onComputerFrame]]
      : computerPlayback ? [['canplay', owned(() => seekComputerPosition(el, true))]] : []),
    ...(onHlsReady ? [['canplay', onHlsReady], ['loadeddata', onHlsReady]] : []),
    ['loadedmetadata', onData],
    ['loadeddata', onData],
    ['progress', onData],
    ['play', onPlay],
    ['playing', onPlaying],
    ['pause', onPaused],
    ['ended', onEnded],
    ['seeking', owned(() => {
      if (computerPlayback?.hls && computerPlayback.finished) {
        seekFromControls(el, el.currentTime);
        return;
      }
      noteSeeking(el, true);
      if (hasComputerStandby()) prepareComputerStandby(el);
      const end = computerPlayback?.bufferedEnd;
      if (end != null && el.currentTime > end) {
        el.currentTime = end;
      } else if (computerPlayback?.hls && noteComputerHlsSeek(el, el.currentTime)) {
        // hls.js cancels a pending forward load on its own. Restart loading
        // here so a backward seek also drops an obsolete segment request.
        shared.hlsInstance?.startLoad(el.currentTime);
      }
    })],
    ['seeked', owned(() => {
      noteSeeking(el, false);
      if (el === elements.video) maybeRevealVideoVeil();
      if (computerPlayback) {
        computerPlayback.resumeOrigin = computerPlayback.videoTime = el.currentTime;
        if (computerPlayback.explicitSeekIssued) {
          if (Math.abs(el.currentTime - computerStartAt) < 0.25) completeComputerSeek(computerPlayback);
          else computerPlayback.explicitSeekIssued = false;
        }
      }
      noteComputerHlsFrame(el);
      if (finishComputerBufferedEnd(el)) return;
      rememberCurrentPosition(el);
      if (computerPlayback) syncPlaybackUi('computer-seeked');
    })],
    ['emptied', owned(() => {
      if (el === elements.video) {
        playSession.videoPlayRequested = false;
        playSession.videoPlaying = false;
      }
      if (!playSession.videoReattaching && !shared.hlsRecoverySession?.isRecovering) pausedNow();
    })],
    ['waiting', onWaiting],
    ['stalled', onStalled],
    ['error', onError],
  ];
  for (const [name, handler] of bindings) el.addEventListener(name, handler);
  mediaEventBindings.set(el, bindings);
}

function invalidatePlaybackOwnership() {
  transport.clearHeldEnd();
  shared.cancelBarScrub?.();
  shared.hlsStartupBuffer?.abort();
  shared.hlsStartupBuffer = null;
  discardComputerStandby();
  streamLoader.cancelSignalMonitor();
  playback.invalidate();
  syncPlayerLoudness();
  // The old element's events no longer count, including its `pause`.
  setMediaAdvancing(false);
  syncPlayerSilence();
  if (!elements) return;
  unbindMediaEvents(elements.audio);
  unbindMediaEvents(elements.video);
}

function clearMedia(el) {
  if (el === elements?.video && videoFlip.hasMirroredTracks) clearFlippedVideoCaptions({ restore: false });
  if (el === elements?.audio) destroyMp3Mse();
  try {
    el.pause();
    audioEngine.setLevellingGain(el, 1);
    el.__seeking = false;
    el.removeAttribute('src');
    if (el.tagName === 'AUDIO' && el.preload === 'auto') el.removeAttribute('preload');
    el.load();
  } catch (_) {}
  audioEngine.updateIdle();
}

function playbackAllowed(item) {
  if (isComputerItem(item) && isComputerMediaLocked(getState().settings)) return false;
  return item.__contentHidden !== true && isContentAllowed(item, getState().settings);
}

export function readMpvStageBounds(dock, video = elements?.video, mode) {
  return measureMpvStage(dock, video, mode, mpvStage.opening);
}

// Open a selected Computer file while the previous item still owns playback.
// When a start commits, playToken guards its media work against later switches.
// Choosing a station that's waiting to reconnect tries it in the same episode.
export async function playItem(item, options = {}) {
  playbackSelectionGeneration++;
  const source = stationStreamSource(item);
  if (source !== item) {
    if (!playbackAllowed(item)) return;
    // Adapters may mutate the playback copy. Keep it out of metadata saves.
    item = structuredClone(source);
    item.__recentPlay = true;
  }
  if (isPlaceholderFavorite(item)) return;
  const video = isComputerItem(item) && item.type === 'video';
  if (video && getState().startingVideoId === item.id && !options.automatic && options.startAt == null
      && !options.convertComputer && !options.skipMpv) return;
  const selection = ++selectionSequence;
  routingComputerSelection = isComputerItem(item) ? selection : 0;
  setStartingVideo(video ? item.id : null);
  try {
    return await playSelection(item, options, selection);
  } finally {
    if (routingComputerSelection === selection) routingComputerSelection = 0;
    if (video && selection === selectionSequence) syncStartingVideo();
  }
}

async function playSelection(item, options, selection) {
  playbackSelectionGeneration++;
  if (isWebBookmarkItem(item)) {
    if (mpvLoadIsLive()) stop();
    const targetUrl = item.stream_url || item.source_url;
    if (targetUrl) {
      if (isTabShown('browser', getState().settings)) {
        openInBrowser(targetUrl);
      } else {
        if (currentItem) stop();
        void browserAction({ action: 'navigate', url: targetUrl }).catch(() => {});
      }
    }
    return;
  }
  if (mpvWouldHandle(item) && playbackAllowed(item) && !options.convertComputer && !options.skipMpv
      && item._extra?.computer?.cueStart == null && !options.computerRowError) {
    const mpvRoute = await routeComputerVideoToMpv(item, options, selection);
    if (mpvRoute === 'handled' || selection !== selectionSequence) return;
  }
  const stoppingMpv = releaseMpvPlayback();
  if (stoppingMpv) await stoppingMpv;
  if (selection !== selectionSequence || !playbackAllowed(item)) return;
  routingComputerSelection = 0;
  claimAudioFocusForNative();
  reconnect.notePlaybackAction();
  if (isComputerItem(item) && item.type === 'video' && !options.automatic && options.startAt == null
      && !options.convertComputer && (pendingComputerStart?.item.id === item.id
        || (currentItem?.id === item.id && playSession.videoStarting && !pendingComputerStart))) return;
  clearPendingComputerStart();
  if (options.parts && !options.parts[options.index]) return;
  const cue = item?._extra?.computer;
  const active = getActiveEl();
  if (cue?.cueStart != null && currentItem?.id === item.id && options.computerQueue
      && computerPlayback?.started && !computerPlayback.hls && !computerPlayback.seekPending
      && !playbackProblem && !startsInFlight && active?.readyState >= 1 && !active.error
      && !options.convertComputer && !options.keepComputerTracks && playbackAllowed(item)) {
    const position = options.startAt ?? cue.cueStart;
    if (position >= 0 && position < active.duration) {
      discardComputerStandby();
      active.currentTime = position;
      computerPlayback.finished = false;
      computerPlayback.standbyAttempted = false;
      computerPlayback.resumeOrigin = position;
      playSession.recentRecorded = false;
      setComputerQueue(options.computerQueue);
      currentItem = item;
      setCurrentItem(item, getState().currentStream);
      setMeta(item);
      syncPartControls();
      emit('computer-queue-change', options.computerQueue);
      if (active.paused) await attemptMediaPlay(active);
      return;
    }
  }
  if (protectComputerStart(item, options)) {
    discardComputerStandby();
    if (computerPlayback) computerPlayback.standbyAttempted = false;
    cancelComputerAdvance();
    const pending = { item, controller: new AbortController(), hint: '' };
    pendingComputerStart = pending;
    audioEngine.updateIdle();
    pending.timer = setTimeout(() => showPendingComputerHint(pending), COMPUTER_PREPARING_MS);
    const computerOpen = await requestPendingComputerStart(pending, item, options.convertComputer);
    if (pendingComputerStart !== pending) {
      releaseComputerAnswer(computerOpen.media);
      return;
    }
    clearPendingComputerStart({ abort: false });
    if ('error' in computerOpen) {
      const { error } = computerOpen;
      markMissingComputerFile(item, error);
      if (options.navigation && error?.retryable !== true && !isComputerFolderRefusal(error)
          && error?.name !== 'AbortError' && canAdvanceAfterTrack()) {
        options.navigation.skipped = true;
        return playNextComputerQueueEntry(options.computerQueue, options.navigation) ?? stopComputerQueueAfterSkip();
      }
      const message = computerOpenMessage(error, shownTitle(item) || 'file');
      showComputerSelectionMessage(message);
      if (!options.navigation) options.onSelectionRefusal?.({ message, error, disconnected: isComputerFolderRefusal(error) });
      return;
    }
    options = { ...options, computerOpen };
  }
  if (!options.parts && !safeExternalUrl(options.directStreamUrl) && reconnectPending(item) && streamAddressesCurrent()) {
    await liveResume.attemptNow();
    return;
  }
  videoQuality?.resetSession();
  cancelReconnect();
  // A start the user asked for: its result is remembered (did-not-play.js).
  if (isComputerItem(item)) startOutcome.cancel();
  else startOutcome.begin(item?.id);
  startsInFlight += 1;
  const startToken = playToken + 1;
  try {
    await startPlayback(item, options);
  } catch (error) {
    if (isComputerItem(item) && playSession.token === startToken) clearComputerVideoStart();
    // Blocked before it began (the explicit-content setting): no result.
    startOutcome.cancel(item?.id);
    throw error;
  } finally {
    startsInFlight -= 1;
  }
}

/** The stream that connected for `item` did not play: start it again on
 *  the streams not tried yet (`tried` are left out), in the usual order. */
async function playNextStreams(item, tried) {
  // Auto: a verified stream that connected but did not play is not offered
  // again for a day.
  if (verifiedPlaying && tried.includes(verifiedPlaying.url)) verifiedDidNotPlay(item);
  startsInFlight += 1;
  try {
    await startPlayback(item, { skipStreams: tried });
  } catch (_) {
    // A blocked item: startPlayback already said so.
  } finally {
    startsInFlight -= 1;
  }
}

// Starts still on their way (setting up audio, registering the relay). Its
// media element is still empty then, which is not an ended stream: Play
// pressed meanwhile does nothing (playFromUser), so a second press never
// opens a second relay connection.
let startsInFlight = 0;

async function startPlayback(item, options = {}) {
  if (!item) {
    showBrokenState('No item');
    return;
  }
  if (!playbackAllowed(item)) {
    releaseComputerAnswer(options.computerOpen?.media ?? options.prepared?.media);
    if (isComputerItem(item) && isComputerMediaLocked(getState().settings)) {
      const error = new Error('Computer media is locked. Unlock it in the Computer tab.');
      error.code = 'COMPUTER_MEDIA_LOCKED';
      throw error;
    }
    const error = new Error('This item is hidden by the explicit-content setting.');
    error.code = 'CONTENT_RATING_BLOCKED';
    throw error;
  }
  rememberCurrentPosition();
  const sourceKey = options.prepared ? signalSourceKey() : undefined;
  const myToken = ++playToken;
  startWatch.end();
  clearAudioStarts();
  try {
    return await duringAudioStart(() => startPlaybackSession(item, myToken, sourceKey, options));
  } finally {
    if (shared.unattachedComputerStartToken === myToken) shared.unattachedComputerStartToken = 0;
  }
}

async function startPlaybackSession(item, myToken, sourceKey, {
  skipStreams = [], parts = null, index = 0, position = 0, epoch = partResumeGeneration(),
  computerQueue = null, startAt, convertComputer = false, computerRowError = null, keepComputerTracks = false,
  prepared, computerOpen, navigation, automatic, onSelectionRefusal, directStreamUrl = '',
}) {
  const local = isComputerItem(item);
  setComputerQueue(local ? computerQueue : null);
  const measureId = isComputerMusic(item) && levellingMode(getState().settings) !== 'off'
    ? item._extra?.computer?.id : null;
  loudnessRequests.retain(measureId);
  const pictureExpected = expectsPicture(item);
  const app = $('app');
  const keepVideo = pictureExpected && !elements.video.hidden && !!app?.classList.contains('has-video');
  // Local Computer videos open the same dark loading dock as TV, unless the
  // row itself already failed (that error shows without a veil).
  const openVideo = pictureExpected && !keepVideo && !(local && (computerRowError || keepComputerTracks));
  // A retry can keep the provisional dock after its old picture is gone.
  reserveVideoClearance(keepVideo);
  if (keepVideo) {
    videoDock.cancelVideoFade?.();
    if (!dockFullscreen?.isFullscreen() && !app?.classList.contains('video-switching')) {
      const height = elements.video.getBoundingClientRect?.().height;
      if (height > 0) app?.style?.setProperty?.('--video-height', height + 'px');
    }
  }
  if (keepVideo || openVideo) {
    app?.classList.add('video-switching');
    // Before clearMedia: a switch can fade the previous picture. A newly
    // opened dock shows its loading message right away.
    videoVeil.showSwitching({
      caption: loadingCaption(item),
      immediate: openVideo,
    });
    videoDock.resetTunerVideo();
  }
  // Hand the veil to the switch before ending Commercial so the advertising
  // frame stays covered. Reconnects and backups for the same channel keep it.
  if (currentItem?.id !== item.id || !pictureExpected) setCommercial(false, { immediate: true });
  cancelScheduledCheck();
  verifiedPlaying = null;
  // Before any await: a poll still on its way for the previous station must
  // not show its song (or put it in Media Session) under the new station.
  nowPlaying.stop();
  clearComputerVideoStart();
  if (streamFailoverStatus()) publishStreamStatus(null);
  playSession = newPlaySession(myToken);
  playSession.videoStarting = local && item.type === 'video' && !computerRowError;
  playSession.navigation = navigation;
  const addresses = local ? null : stationStreamAddresses(item);
  if (addresses) {
    playedStreamNote.begin();
    playSession.addressSignature = JSON.stringify(addresses);
    playSession.addresses = addresses;
  }
  const directUrl = !local && !parts ? safeExternalUrl(directStreamUrl) : '';
  if (directUrl) playSession.directStreamUrl = directUrl;
  stallWatchdog.stop();
  setMediaPriority(true);
  cancelPendingResolution();
  repairFiniteMediaFields(item);
  if (!local) persistFavoriteMetadata(item);
  activePlaybackRelayed = false;
  releaseRelay(5);
  if (computerPlayback?.hls) completeComputerSeek(computerPlayback);
  clearComputerTrackMessage();
  clearComputerAudioPoster();
  if (local && keepComputerTracks && currentItem?.id === item.id) {
    clearFlippedVideoCaptions({ restore: false });
    computerTracks?.detach();
  } else resetVideoTracks();
  if (!pictureExpected && videoFlip.flipped) applyLocalVideoFlip(false);
  reserveSubtitleSlot?.(!local && (item.type === 'tv' || item.type === 'video'));
  invalidatePlaybackOwnership();
  const fadeOutgoingVideo = !keepVideo && canFadeVideoDock();
  if (fadeOutgoingVideo) {
    try { shared.hlsInstance?.stopLoad?.(); } catch (_) {}
  } else {
    destroyHls();
    destroyDash();
  }
  releaseComputerSession();
  clearMedia(elements.audio);
  if (keepVideo || openVideo) {
    clearMedia(elements.video);
  } else {
    try { elements.video.pause(); } catch (_) {}
  }
  // Ordinary starts always use the original radio element and its relay/CORS path.
  if (prepared || elements.audio.id !== 'audio-el') {
    [elements.audio, elements.standby] = [elements.standby, elements.audio];
  }
  applyComputerLevelling(null, { immediate: true });
  if (!keepVideo && !openVideo) {
    const tunerAudioSwitch = getState().mode === 'tuner' && !pictureExpected;
    if (tunerAudioSwitch) releaseTunerVideoSpace();
    showVideo(false, {
      immediate: tunerAudioSwitch && (!hasPicture(elements.video) || elements.video.readyState < 2),
      onHidden: () => {
        if (getActiveEl() !== elements.video) {
          destroyHls();
          destroyDash();
          clearMedia(elements.video);
        }
      },
    });
  }
  currentItem = item;
  if (keepVideo) {
    syncVideoFlipSurface();
    setPictureItem(item);
  }
  if (openVideo) {
    // Use catalog dimensions when available, otherwise start at 16:9.
    const ratio = pictureRatio(item._extra?.computer);
    if (ratio) applyPictureAspect(ratio);
    else app?.style?.removeProperty?.('--picture-ratio');
    showVideo(true);
  }
  computerStartAt = local && Number.isFinite(startAt) && startAt >= 0 ? startAt : undefined;
  computerRetryConvert = convertComputer;
  computerPlayback = null;
  computerOpenRetryable = false;
  partPlayback = null;
  pendingPartResume = null;
  if (!local && parts?.length) selectPart(parts, index, position, epoch);
  syncPartControls();
  if (elements.capture && !elements.capture.dataset?.captureUiMounted) elements.capture.hidden = local;
  if (!prepared) setCurrentItem(item);
  const curve = effectiveEqCurve(item);
  audioEngine.applyCurve(curve);
  // This is intentionally the first awaited operation: AudioContext.resume()
  // must begin inside the Play/card-click user activation, before stream
  // resolution or relay registration yields back to the event loop.
  if (prepared) {
    computerRetryConvert = false;
    return startComputerMedia(item, myToken, prepared.media, { prepared, sourceKey });
  }
  // The first await can precede the open controller. Keep this start cancellable
  // through audio setup and conversion until the source attaches.
  if (local) shared.unattachedComputerStartToken = myToken;
  // An open answer takes ownership before any await. Its source attachment
  // resumes the audio graph and Stop can already release its token.
  if (computerOpen) {
    const { media, requestedAudio, convert } = computerOpen;
    computerRetryConvert = convert;
    hideBrokenState();
    setMeta(item);
    return startComputerMedia(item, myToken, media, {
      requestedAudio, convert, promote: true, onSelectionRefusal: !automatic && !navigation ? onSelectionRefusal : undefined,
    });
  }
  hideBrokenState();
  setMeta(item);
  syncPlaybackUi('source-switch');
  await audioEngine.resume({ create: true });
  // A switch or Stop during that await owns the player bar now.
  if (myToken !== playToken) return;
  if (local) {
    if (computerRowError) {
      showBrokenState(computerRowError, { showNext: false, alert: true });
      return;
    }
    await attachComputerFile(item, myToken, null, convertComputer, !automatic && !navigation ? onSelectionRefusal : undefined);
    return;
  }

  return resolveAndAttach(item, myToken, { addresses, directUrl, parts, index, position, epoch, skipStreams });
}

export async function togglePlay() {
  if (isMpvPlaybackActive()) {
    const snap = getMpvSnapshot();
    const playing = snap?.playing === true && snap?.paused !== true && snap?.eof !== true;
    if (mpvStage.opening || playing || snap?.buffering === true) return pauseFromUser();
    return playFromUser();
  }
  // Media keys, Media Session and shortcuts land here too: while the Browser
  // leads the bar they pause it as well as start it, like the Play button.
  if (isBrowserLeadingBar()) {
    const bState = getBrowserState();
    const currentlyAudible = bState.playing_audio === true && bState.muted !== true;
    await toggleBrowserPlay(!currentlyAudible);
    return true;
  }
  const el = getActiveEl();
  const playing = Boolean(el && !playbackProblem && !el.paused && !el.ended);
  if (canPauseVideoBuffer(playSession, getActiveEl, waitingForVideoFrame)) return pauseFromUser();
  // Sounding means Pause, also while a reconnect attempt is still settling.
  if (!playing || (currentItem && !isContentAllowed(currentItem, getState().settings))) {
    return playFromUser();
  }
  // A user pause ends any reconnect episode.
  return pauseFromUser();
}

export function stop() {
  playbackSelectionGeneration++;
  cancelReconnect();
  startWatch.end();
  selectionSequence++;
  setStartingVideo(null);
  releaseMpvPlayback();
  if (streamFailoverStatus()) publishStreamStatus(null);
  clearComputerVideoStart();
  clearPendingComputerStart();
  reconnect.notePlaybackAction();
  rememberCurrentPosition();
  clearComputerQueue();
  loudnessRequests.retain();
  if (computerPlayback?.hls) completeComputerSeek(computerPlayback);
  computerStartAt = undefined;
  clearComputerTrackMessage();
  clearComputerAudioPoster();
  resetVideoTracks();
  applyLocalVideoFlip(false);
  reserveSubtitleSlot?.(false);
  resetComputerArtwork();
  syncComputerMediaSession(null);
  partPlayback = null;
  pendingPartResume = null;
  // Stopped by the user before a result: no result.
  startOutcome.cancel();
  nowPlaying.stop(); // at once: the song and its Media Session entry go with the station
  stallWatchdog.stop();
  // Bump the token so any in-flight playItem aborts.
  playSession = newPlaySession(++playToken);
  setCommercial(false, { immediate: true });
  clearAudioStarts();
  cancelScheduledCheck();
  verifiedPlaying = null;
  setMediaPriority(false);
  cancelPendingResolution('Playback stopped');
  if (isComputerItem(currentItem)) setSourceLine('');
  releaseRelay(0);
  invalidatePlaybackOwnership();
  const fadeOutgoingVideo = canFadeVideoDock();
  if (fadeOutgoingVideo) {
    try { shared.hlsInstance?.stopLoad?.(); } catch (_) {}
  } else {
    destroyHls();
    destroyDash();
  }
  releaseComputerSession();
  computerPlayback = null;
  clearMedia(elements.audio);
  try { elements.video.pause(); } catch (_) {}
  applyComputerLevelling(null, { immediate: true });
  activePlaybackRelayed = false;
  invalidateArtwork();
  hideBrokenState();
  showVideo(false, {
    onHidden: () => {
      if (getActiveEl() !== elements.video) {
        destroyHls();
        destroyDash();
        clearMedia(elements.video);
      }
    },
  });
  setVideoClearance();
  currentItem = null;
  if (elements.capture && !elements.capture.dataset?.captureUiMounted) elements.capture.hidden = false;
  setCurrentItem(null);
  syncBrowserEq(getEffectiveEq(loadEqState(), '', false));
  shared.browserSeeking = false;
  syncIdleOrBrowserBar();
  syncPlaybackUi('stop');
}

function effectiveMpvVolume() {
  return clampVolume(userVolume() * commercial.duck * 100);
}

export function setVolume(pct) {
  const v = Math.max(0, Math.min(1, pct / 100));
  const level = Math.round(v * 100);
  for (const el of [elements.audio, elements.standby, elements.video].filter(Boolean)) {
    // A sleep-timer fade is running (lib/sleep-timer.js): it lowers the
    // element from the level it started at and, when it ends or is
    // cancelled, puts back the level in data-pre-fade-vol. The new level goes
    // there, so that is what comes back; the fade keeps the live volume.
    // A commercial keeps its lower level on top of the new one.
    if (el.dataset?.preFadeVol) { el.dataset.preFadeVol = String(v * commercial.duck); continue; }
    if (commercial.duck !== 1) { el.volume = v * commercial.duck; continue; }
    // An element already at this level (the video whose own control was just
    // moved) is left as it is: no write back, no rounding drift, no loop.
    if (clampVolume(Number(el.volume) * 100) !== level) el.volume = v;
  }
  elements.vol.value = String(level);
  saveVolume(v * 100);
  if (isMpvPlaybackActive()) void controlMpvPlayback({ action: 'volume', value: effectiveMpvVolume() });
  syncVolumeUi();
  syncBrowserVolume(level);
}

/** A media element's volume or mute changed (its volumechange event). Our
 *  own setVolume and setMuted leave it matching the store, so they change
 *  nothing here; the video's native controls do. A sleep-timer fade (the
 *  elements carry data-pre-fade-vol while it runs) is not the user's volume. */
function adoptElementVolume(el) {
  const browserLeading = isBrowserLeadingBar();
  const fading = mediaElements().some((media) => media?.dataset?.preFadeVol);
  // Sleep cancellation and the ramp both restore the current effective level.
  // Only a different level came from the video's native volume control.
  let volume = el.volume;
  if (!fading && (commercial.active || commercial.duck !== 1)) {
    const saved = userVolume();
    if (Math.abs(Number(el.volume) - saved * commercial.duck) < 1e-4) {
      volume = saved;
    } else {
      endCommercialForUserVolume(el);
    }
  }
  const change = elementVolumeChange({
    volume,
    muted: el.muted,
    storedPct: elements.vol.value,
    storedMuted: browserLeading ? el.muted : elements.mute.getAttribute('aria-pressed') === 'true',
    fading,
  });
  if (change) {
    if (change.muted !== null && !browserLeading) setMuted(change.muted);
    if (change.pct !== null) setVolume(change.pct);
  }
  // Native changes can be finer than the bar's whole-percent scale.
  if (el !== elements.video && elements.standby) {
    const other = el === elements.audio ? elements.standby : elements.audio;
    if (other.volume !== el.volume) other.volume = el.volume;
  }
}

// The bar shows mute and the saved volume rounded to a whole percent.
export function isSilent(muted, volumePct) {
  return !!muted || Math.round(volumePct) <= 0;
}

export function volumeText(volumePct) {
  return `${Math.round(Math.max(0, Math.min(100, volumePct)))}%`;
}

export function isPlayerSilent() {
  if (isMpvPlaybackActive()) {
    const snap = getMpvSnapshot();
    return Boolean(snap?.muted || (snap?.volume ?? elements?.vol?.value ?? 100) <= 0);
  }
  const el = getActiveEl();
  return Boolean(el && (el.muted || el.volume === 0));
}

function syncPlayerSilence() {
  const silent = isPlayerSilent();
  if (silent === playerSilent) return;
  playerSilent = silent;
  emit(PLAYER_SILENT_CHANGE, silent);
}

function syncVolumeUi() {
  // The slider holds the user's volume; a sleep-timer fade only changes the media elements.
  // (It is hidden: the stepper's buttons, wheel and keys set it through setVolume.)
  const pct = Number(elements.vol.value);
  const text = volumeText(pct);
  // A commercial lowers what plays, never the saved level: the readout says so.
  const ducked = commercial.active ? ` (commercial -${COMMERCIAL_PERCENT}%)` : '';
  elements.vol.title = `Volume ${text}${ducked}`;
  elements.vol.setAttribute('aria-valuetext', text + ducked);
  if (isBrowserLeadingBar()) {
    syncMuteButtonForBrowser(getBrowserState().muted, pct);
  } else {
    elements.mute.dataset.silent = String(isSilent(elements.audio.muted, pct));
  }
  if (elements.volReadout) {
    const level = String(clampVolume(pct));
    elements.volReadout.textContent = level;
    elements.volReadout.setAttribute('aria-label', `Volume ${level}${ducked}`);
    elements.volReadout.classList?.toggle('is-commercial-ducked', commercial.active);
  }
  if (elements.volControl) elements.volControl.title = `Volume ${text}${ducked}`;
  syncPlayerSilence();
}

export function getPlaybackActionCount() { return reconnect.getPlaybackActionCount(); }
export function getPlaybackSelectionGeneration() { return playbackSelectionGeneration; }

export function getCurrentItem() { return currentItem; }

export function getCurrentPlaybackPosition() {
  if (!currentItem) return null;
  if (isMpvPlaybackActive()) {
    const snap = getMpvSnapshot();
    const position = Number(snap?.position);
    if (!Number.isFinite(position) || position < 0) return null;
    const duration = Number(snap?.duration);
    const bookKey = computerQueueState()?.bookKey ?? currentItem._extra?.computer?.bookKey ?? null;
    return {
      itemId: currentItem.id,
      position,
      seekable: snap?.seekable !== false,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      bookKey,
    };
  }
  const el = getActiveEl();
  if (!el) return null;
  const position = isComputerItem(currentItem) ? computerPosition(el) : Number(el.currentTime);
  if (!Number.isFinite(position) || position < 0) return null;
  const reported = Number(currentItem._extra?.computer?.duration);
  const duration = Number.isFinite(el.duration) && el.duration > 0
    ? el.duration
    : (Number.isFinite(reported) && reported > 0 ? reported : 0);
  const bookKey = computerQueueState()?.bookKey ?? currentItem._extra?.computer?.bookKey ?? null;
  return { itemId: currentItem.id, position, duration, bookKey };
}

export function seekToPosition(seconds) {
  const target = Number(seconds);
  if (!Number.isFinite(target) || target < 0) return false;
  if (isMpvPlaybackActive()) {
    if (getMpvSnapshot()?.seekable === false) return false;
    void seekMpvPlayback(target, { immediate: true });
    return true;
  }
  if (!currentItem && isBrowserLeadingBar()) {
    const bt = getBrowserTimeline();
    if (!bt.seekable || !(bt.duration > 0)) return false;
    const clamped = Math.max(0, Math.min(bt.duration, target));
    seekBrowserMedia(clamped, { immediate: true });
    syncPlaybackUi('browser-seek');
    return true;
  }
  if (!currentItem) return false;
  const el = getActiveEl();
  if (!el || el.error) return false;
  seekFromControls(el, target);
  return true;
}

export function tunerPlaybackStatus() {
  if (!currentItem) return 'Stopped';
  if (playbackProblem) return playbackProblem.message || 'Unavailable';
  if (getState().isPlaying) return 'Playing';
  if (playSession.userPaused || (getActiveEl()?.paused && (computerPlayback?.started || partPlayback?.started || playSession.lastTime != null))) return 'Paused';
  return 'Loading\u2026';
}
export function isComputerPlaybackConverted(itemId) {
  return currentItem?.id === itemId && computerPlayback?.convertedAttached === true;
}
export function getCurrentPart(itemId) {
  return partPlayback && currentItem?.id === itemId ? partPlayback : null;
}
export function getItemForDownload(item) {
  return itemForPart(item, getCurrentPart(item?.id));
}
/** The song the current station announces: { itemId, mediaId, title,
 *  changedAt } or null. Changes are emitted as NOW_PLAYING_EVENT. */
export function getNowPlaying() {
  const state = nowPlaying.state;
  return state?.title ? {
    itemId: state.itemId, mediaId: state.mediaId, title: state.title, changedAt: state.changedAt,
  } : null;
}
function syncPlayerLoudness(status = audioEngine.getStatus()) {
  const state = getState();
  state.loudnessAvailable = status.loudnessAvailable;
  state.loudnessEffective = status.loudnessEffective;
  const button = elements?.loudness;
  if (!button) return;
  const label = !status.loudnessEnabled ? 'Off'
    : !currentItem ? 'On (no active playback)'
    : !state.loudnessAvailable ? 'On (unavailable for current playback)'
    : !state.loudnessEffective ? 'On (waiting for playback)'
    : shared.loudnessScheduled ? 'On (Night schedule)' : 'On';
  button.setAttribute('aria-pressed', String(status.loudnessEnabled));
  button.setAttribute('data-effective', String(state.loudnessEffective));
  button.setAttribute('title', 'Loudness leveling: ' + label);
  button.setAttribute('aria-label', 'Loudness leveling: ' + label);
}

export function getAudioEngineStatus() { return audioEngine.getStatus(); }
export function getDeEsserReductionDb() {
  return audioEngine.getDeEsserReductionDb();
}

export function getAudioSampleRate() {
  return audioEngine.context?.sampleRate || 48000;
}

export function getAudioFrequencyResponse(frequencies) {
  return audioEngine.getFrequencyResponse(frequencies);
}
function switchToPinnedVideo() {
  return playItem(currentItem, {
    computerQueue: computerQueueState(), startAt: getMpvSnapshot()?.position, skipMpv: true,
  });
}

export function applyCurrentEq({ immediate = false } = {}) {
  const eq = loadEqState();
  if (isMpvPlaybackActive() && !getMpvSnapshot()?.paused && needsPinnedVideoEq(currentItem, eq)) {
    void switchToPinnedVideo().catch(() => {});
  }
  const mainCurve = getEffectiveEq(eq, '', false);
  syncBrowserEq(mainCurve);
  if (!currentItem) return audioEngine.getStatus();
  const curve = effectiveItemEq(eq, currentItem, isFavorite(currentItem.id));
  return audioEngine.applyCurve(curve, { immediate });
}
export function previewEqCurve(curve, { immediate = false, mainEq = false } = {}) {
  if (mainEq || !currentItem) syncBrowserEq(curve);
  return audioEngine.applyCurve(curve, { immediate });
}
export function getCurrentMediaAction(evidence = {}) {
  return resolveMediaAction(getItemForDownload(currentItem), evidence);
}

export function isMuted() { return elements.audio.muted; }
export function setMuted(m) {
  const muted = !!m;
  elements.audio.muted = muted;
  if (elements.standby) elements.standby.muted = muted;
  elements.video.muted = muted;
  elements.mute.title = muted ? 'Unmute' : 'Mute';
  elements.mute.setAttribute('aria-label', elements.mute.title);
  if (isMpvPlaybackActive()) void controlMpvPlayback({ action: 'mute', muted });
  elements.mute.setAttribute('aria-pressed', muted ? 'true' : 'false');
  syncVolumeUi();
}

export function initPlayer({ loadHls = loadHlsIfNeeded } = {}) {
  bindPlayerActions({
    playItem, getCurrentItem, showComputerSelectionMessage, stopComputerQueueAfterSkip,
    followComputerPlaybackMoves, syncComputerPlaybackLibrary, applyCurrentEq,
  });
  hlsLoader = loadHls;
  bindElements();
  reserveSubtitleSlot?.(false);
  reserveSubtitleSlot = streamSubtitleSlot($('player-subtitles'), $('player-subtitles-menu'));
  computerTracks = bindComputerTracks(elements.video, $, {
    isMirrored: videoFlip.isMirrored,
    chooseAudio: (index) => chooseComputerAudio(index).catch(() => {}),
    showMessage: (message) => showComputerPlayMessage(message, { transient: true }),
  });
  bindPlayerControlsAndLifecycle(context);
}

function bindPlayerSurfaces() {
  bindVideoSizeButton();
  bindVideoDock();
  mpvStage.bindStage();
  videoQuality = createVideoQuality(elements.video, () => setPictureItem.renderQuality?.());
  streamLoader.setVideoQuality(videoQuality);
  setPictureItem = bindPicturePanel(elements.video, $, videoQuality, updateMpvPicture, syncMpvSurface);
  bindVideoPicture();
}

const ui = createPlayerUi({
  shared,
  clearPendingComputerStart: (...args) => computer.clearPendingComputerStart(...args),
  getComputerLevellingDetails: (...args) => computer.getComputerLevellingDetails(...args),
  currentSongTitle,
  releaseBrowserBar: (...args) => browserSync.releaseBrowserBar(...args),
  setMuted,
  isBrowserLeadingBar: (...args) => browserSync.isBrowserLeadingBar(...args),
  activeBarFavoriteItem: (...args) => browserSync.activeBarFavoriteItem(...args),
  syncIdleOrBrowserBar: (...args) => browserSync.syncIdleOrBrowserBar(...args),
});
const {
  applyBarVisibility, clearComputerTrackMessage, invalidateArtwork, onSongChange, resetComputerArtwork,
  setMeta, setMetaText, setSourceLine, shownTitle, syncComputerMediaSession,
} = ui;

const browserSync = createPlayerBrowserSync({
  shared,
  applyBarVisibility,
  setStationImageShown: ui.setStationImageShown,
  isSilent,
  setMeta: ui.setMeta,
  syncFavButton: ui.syncFavButton,
  setTitleLine: ui.setTitleLine,
  syncVolumeUi,
  syncBrowserTimeline: (reason) => syncPlaybackUi(reason),
  audioSignal,
  stop,
});
const {
  browserAudioBridge, claimAudioFocusForNative, syncIdleOrBrowserBar, syncMuteButtonForBrowser,
} = browserSync;

// Factories only capture stable dependencies. Getters defer calls across
// controllers until construction is complete.
const context = {
  userVolume, effectiveMpvVolume, mediaElements, getActiveEl, syncVolumeUi, isBrowserLeadingBar, startWatch,
  applyPictureAspect, streamAddressesCurrent, activeStreamKind, playback, tunerPlaybackStatus,
  setMediaAdvancing, canAdvanceAfterTrack, playItem, stop, setMediaPriority, startOutcome,
  publishStreamStatus, finishStreamAttempt, streamFailoverStatus, startPlayback, clearAudioStarts,
  cancelPendingResolution, invalidatePlaybackOwnership, clearMedia, audioEngine, switchToPinnedVideo,
  duringAudioStart, effectiveEqCurve, bindMediaEvents, syncPlayerSilence, mpvAudioBridge, audioSignal,
  updateComputerChapters, playbackAllowed, newPlaySession, togglePlay, setMuted, isMuted,
  setPlayerBarHidden, setVolume, applyCurrentEq, adoptElementVolume, syncPlayerStationImage,
  bindPlayerSurfaces, readMpvStageBounds, shared, ui, browserSync, playedStreamNote, nowPlaying,
  syncNowPlaying,
  setPlaybackRelayed(value) { activePlaybackRelayed = value; },
  get commercial() { return commercial; },
  get videoFlip() { return videoFlip; },
  get videoDock() { return videoDock; },
  get transport() { return transport; },
  get streamResolution() { return streamResolution; },
  get reconnect() { return reconnect; },
  get streamLoader() { return streamLoader; },
  get mpvStage() { return mpvStage; },
  get computer() { return computer; },
};

const commercial = createCommercialController(context);
const {
  suppressTransportRepeat, syncCommercialButton, higherLayerOpen, onCommercialEscape,
  endCommercialForUserVolume,
} = commercial;
export const { setCommercial, toggleCommercial, isCommercialActive } = commercial;

const videoFlip = createVideoFlipController(context);
const {
  syncVideoFlipSurface, clearFlippedVideoCaptions, syncSkipAndFlipControls, resetVideoTracks,
  applyLocalVideoFlip,
} = videoFlip;
export const { skipPlaybackBy, toggleVideoFlip } = videoFlip;

const videoDock = createVideoDock(context);
const {
  maybeRevealVideoVeil, showVideo, setVideoClearance, syncVideoClearance, syncVideoTrack,
  reserveVideoClearance, canFadeVideoDock, bindVideoSizeButton, bindVideoPicture,
} = videoDock;
export const { releaseTunerVideoSpace } = videoDock;

const transport = createPlayerTransport(context);
const { syncPlaybackUi, syncPartControls, holdEndDuringScrub } = transport;
export const { beginSeekScrub, endSeekScrub } = transport;

const streamResolution = createStreamResolution(context);
const {
  rememberCurrentPosition, releaseRelay, finishPart, selectPart, resolveAndAttach,
} = streamResolution;

const reconnect = createReconnectController(context);
const {
  reconnectPending, waitingForVideoFrame, showBrokenState, notePlaybackProgress, watchForStall,
  rememberPlayingItem, noteDuration, playFromUser, hideBrokenState, startProgressSample,
  reconnectingCurrentItem, stallWatchdog, shouldReconnect, failPlayback, noteSeeking, pausedDuringStart,
  cancelReconnect, liveResume, pauseFromUser,
} = reconnect;
export const { syncBrokenNextVisibility, registerBrokenNextProvider } = reconnect;

const streamLoader = createStreamLoader(context);
const {
  loadHlsIfNeeded, attemptMediaPlay, destroyHls, destroyDash, destroyMp3Mse, attachStream,
} = streamLoader;

const mpvStage = createMpvStageController(context);
const {
  syncStartingVideo, mpvWouldHandle, routeComputerVideoToMpv, loadingCaption, needsPinnedVideoEq,
} = mpvStage;

const computer = createPlayerComputer({
  shared,
  resetVideoTracks,
  clearMedia,
  setMetaText: ui.setMetaText,
  setArtInitials: ui.setArtInitials,
  setPlayerArtwork: ui.setPlayerArtwork,
  syncComputerMediaSession: ui.syncComputerMediaSession,
  canAdvanceAfterTrack,
  hasSeekableLength,
  audioEngine,
  getActiveEl,
  setMediaPriority,
  hideBrokenState,
  syncPlaybackUi,
  setSourceLine: ui.setSourceLine,
  playItem,
  showsItemLine: ui.showsItemLine,
  sleepAllowsPlayback,
  clearComputerTrackMessage: ui.clearComputerTrackMessage,
  rememberCurrentPosition,
  cancelPendingResolution,
  invalidatePlaybackOwnership,
  destroyHls,
  showVideo,
  showBrokenState,
  showComputerPlayMessage: ui.showComputerPlayMessage,
  duringAudioStart,
  setVideoClearance,
  setMeta: ui.setMeta,
  syncPartControls,
  playback,
  bindMediaEvents,
  attemptMediaPlay,
  pausedDuringStart,
  attachStream,
  playbackAllowed,
  shownTitle: ui.shownTitle,
});
const {
  applyComputerLevelling, attachComputerFile,
  chooseComputerAudio, clearComputerAudioPoster, clearComputerVideoStart,
  clearPendingComputerStart, completeComputerSeek, computerDuration,
  computerPosition, discardComputerStandby, finishComputerBufferedEnd,
  finishComputerTrack, forgetComputerStandby, handleComputerMediaError, hasComputerStandby,
  loudnessRequests, markMissingComputerFile, noteComputerCueBoundary, noteComputerHlsFrame, noteComputerHlsSeek,
  prepareComputerStandby, protectComputerStart, readyComputerStandby, releaseComputerAnswer,
  releaseComputerSession, requestPendingComputerStart, seekComputerPosition, seekFromControls,
  showPendingComputerHint, startComputerMedia, syncLoudnessRequests,
  updateComputerProgress,
} = computer;

function bindElements() {
  const dom = ui.bindElements();
  ({ bar, elements } = dom);
  streamLoader.useElements(dom);
  browserSync.useElements(dom);
  computer.useElements(dom);
}

export function setPlayerBarHidden(...args) { return ui.setPlayerBarHidden(...args); }
export function getComputerPlayMessage(...args) { return ui.getComputerPlayMessage(...args); }
export function showComputerPlayMessage(...args) { return ui.showComputerPlayMessage(...args); }
export function showComputerSelectionMessage(...args) {
  // Before HTML playback commits, a selection may still be deciding, loading
  // or stopping MPV. Supersede that route without invalidating attached media.
  const routing = routingComputerSelection && routingComputerSelection === selectionSequence;
  const startingVideo = shared.unattachedComputerStartToken && playSession.videoStarting;
  if (routing) {
    selectionSequence++;
    routingComputerSelection = 0;
    if (mpvLoadIsLive() && !isMpvPlaybackActive()) releaseMpvPlayback();
  }
  const shown = ui.showComputerSelectionMessage(...args);
  if (routing || startingVideo) syncStartingVideo();
  return shown;
}
export function syncPlayerStationImage(...args) { return ui.syncPlayerStationImage(...args); }
export function isBrowserLeadingBar(...args) { return browserSync.isBrowserLeadingBar(...args); }
export function syncComputerPlaybackLibrary(entriesById, artGeneration) {
  const previous = currentItem?._extra?.computer;
  computer.syncComputerPlaybackLibrary(entriesById, artGeneration);
  const metadata = currentItem?._extra?.computer;
  const latest = metadata && entriesById?.get(metadata.id);
  if (!latest) return;
  const catalogChapters = normalizeChapters(latest.chapters);
  if (catalogChapters.length || !isMpvPlaybackActive()) {
    shared.embeddedChapters = null;
    updateComputerChapters(catalogChapters);
  } else {
    const snap = getMpvSnapshot();
    const duration = snap?.duration > 0 ? snap.duration : Infinity;
    shared.embeddedChapters = updateComputerChapters(normalizeChapters(snap?.chapters, duration));
  }
  if (previous?.bookKey !== metadata.bookKey || previous?.chapters !== currentItem._extra.computer.chapters) {
    syncPlaybackUi('chapters');
  }
}

function updateComputerChapters(chapters) {
  const metadata = currentItem._extra.computer;
  const existing = Array.isArray(metadata.chapters) ? metadata.chapters : [];
  if (chapters.length !== existing.length || chapters.some((ch, i) =>
    ch.start !== existing[i]?.start || ch.title !== existing[i]?.title)) {
    const nextComputer = { ...metadata };
    if (chapters.length) nextComputer.chapters = chapters;
    else delete nextComputer.chapters;
    currentItem = { ...currentItem, _extra: { ...currentItem._extra, computer: nextComputer } };
    setCurrentItem(currentItem, getState().currentStream);
  }
  return currentItem._extra.computer.chapters ?? null;
}
export function followComputerPlaybackMoves(...args) { return computer.followComputerPlaybackMoves(...args); }
export function stopComputerQueueAfterSkip(...args) { return computer.stopComputerQueueAfterSkip(...args); }
export function getComputerLevellingDetails(...args) { return computer.getComputerLevellingDetails(...args); }
