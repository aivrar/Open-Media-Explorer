/**
 * Global player controller. Single player instance for the whole app -
 * survives mode switches. Supports audio, direct video, HLS (via vendored hls.js).
 */

import {
  getState, setCurrentItem, setPlaying, setStartingVideo, emit, subscribe, loadVolume, saveVolume, addFavorite, removeFavorite,
  isFavorite, persistFavoriteMetadata, saveSettings, withComputerStars,
} from './state.js';
import { eqPosition, overlapsDock } from './eq-placement.js';
import { repositionEqQuickMenu } from './eq-quick-menu.js';
import { bindVideoPosition } from './video-position.js';
import { loadAdapter } from './sources.js';
import { postSilent } from './http.js';
import { isComputerItem, safeExternalUrl } from './item-model.js';
import { isComputerMusic, levellingMode, levellingPreamp } from './computer-levelling.js';
import { bindComputerTracks } from './computer-tracks.js';
import { isTabShown } from './top-tabs.js';
import { chapterSteps, normalizeChapters } from '../modes/computer-chapters.js';
import {
  cancelComputerAdvance, clearComputerQueue, setComputerQueue, computerOpenMessage, computerQueueState,
  computerShuffleTitle, createComputerResume, cycleComputerShuffle, describeComputerShuffleScope,
  isComputerFolderRefusal, isComputerFormatError, isComputerShuffle, moveComputerQueue,
  onComputerShuffleChange, playNextComputerQueueEntry, resetComputerTrackFailures,
} from './computer-play.js';
import { onStationImagesChange } from './station-images.js';
import { createPlaybackState } from './player-state.js';
import { repairFiniteMediaFields, resolveMediaAction } from './media-capabilities.js';
import { expireMedia } from './capture-client.js';
import {
  connectMediaRelay, hostLookupFailureMessage, MediaConnectionError, MEDIA_REGISTRY_FULL,
  MEDIA_REGISTRY_FULL_MESSAGE, playedStream, relayWasProbed,
} from './media-failover.js';
import {
  createLiveResume, createStallWatchdog, isLiveMedia, RECONNECTING_TEXT, RECONNECT_GAVE_UP_TEXT,
  RECONNECT_STOPPED_TEXT,
} from './live-resume.js';
import { createRelayMemory } from './relay-memory.js';
import { resolveFailureMessage } from './resolve-message.js';
import { loudnessStatus, manualLoudness, watchLoudness } from './loudness-schedule.js';
import { createAudioEngine } from './audio-engine.js';
import { createAudioSignal } from './audio-signal.js';
import { normalizeVisualizerAudioTap } from './visualizer-settings.js';
import { createPlayerWaveform, interactiveSeekLimit } from './player-waveform.js';
import { listBookBookmarks, onBookBookmarksChange } from './book-bookmarks.js';
import {
  browserAction, getBrowserSourceKey, getBrowserState, getBrowserTimeline, isBrowserAudible,
  isBrowserPlayingAudio, isWebBookmarkItem, openInBrowser, pauseBrowserMedia, seekBrowserMedia,
  setBrowserVideoFlip, syncBrowserEq, syncBrowserVolume, toggleBrowserPlay,
} from './browser-client.js';
import { isVideoSeekKey, seekKeyTarget } from './seek-keys.js';
import { createBrowserAudioBridge } from './browser-audio.js';
import { decideEmbeddedMpv, embeddedMpvDecision, fetchMpvAudioPcm } from './mpv-client.js';
import {
  beginMpvPlayback, bindMpvPlayback, controlMpvPlayback, endMpvScrub, getMpvScrubPosition,
  getMpvSnapshot, isMpvPlaybackActive, isMpvScrubbing, mpvLoadIsLive, noteMpvScrub, releaseMpvPlayback,
  seekMpvByDelta, seekMpvByKey, seekMpvPlayback, setMpvFlipH, syncMpvSurface, updateMpvPicture,
} from './mpv-playback.js';
import { FAVORITE_GROUPS_EVENT } from './favorite-groups.js';
import { toggleCategoryMenu } from '../modes/library/card-category.js';
import { bindVolumeStepper, clampVolume, elementVolumeChange } from './volume-stepper.js';
import { currentComputerPin, effectiveItemEq } from './eq-computer-pins.js';
import { getEffectiveEq, isEqCurveActive, loadEqState } from './eq-store.js';
import { createDashPlayback } from './dash-player.js';
import { createLiveMp3Mse, shouldTryLiveMp3Mse } from './live-mp3-mse.js';
import {
  createHlsVideoQuality, createVideoQuality, observePictureSize, videoQualityLevel,
} from './video-quality.js';
import {
  createHlsRecoveryController, hlsPlaybackConfig, selectHlsPlaybackEngine, waitForHlsStartupBuffer,
} from './hls-recovery.js';
import { isContentAllowed } from './content-rating.js';
import { COMPUTER_LOCK_EVENT, isComputerMediaLocked } from './computer-lock.js';
import { recordRecentPlay } from './recent-plays.js';
import { expectsPicture, hasPicture } from './video-picture.js';
import { bindPicturePanel } from './picture-panel.js';
import { createNowPlayingPoller } from './now-playing.js';
import {
  isPlaceholderFavorite, stationAddressIndex, stationStreamAddresses, stationStreamSource, streamSourceNote,
} from './station-stream-addresses.js';
import {
  createPlayedStreamNote, rememberPlayedStationAddress, streamFactsFromHlsLevel,
} from './played-streams.js';
import { bestStreamOn } from './best-stream.js';
import {
  afterStart as afterBestStreamStart, cancelScheduledCheck, followBestStreamSetting, resumeCheck,
  verifiedDidNotPlay, verifiedStreamFor,
} from './best-stream-auto.js';
import { BACKUP_START_FAILOVER_MS, createStartWatch, START_FAILOVER_MS, untriedStreams } from './start-failover.js';
import { MEDIA_ADVANCING_EVENT, playClock } from './play-clock.js';
import { createStartOutcome, startFailureKind } from './did-not-play.js';
import { hasPartsSource, itemForPart, loadParts, resumablePart } from './media-parts.js';
import { partResumeGeneration, readPartResume, rememberPartResume } from './part-resume.js';
import {
  applyMpvTransport, bindDurationToggle, createPlayerUi, streamSubtitleSlot, $, fmtTime, seekArrowKey, updateDuration,
} from './player-ui.js';
import { createPlayerBrowserSync } from './player-browser-sync.js';
import { createPlayerComputer, COMPUTER_PREPARING_MS } from './player-computer.js';
import {
  bindDockFullscreen, COMMERCIAL_DUCK, COMMERCIAL_PERCENT, COMMERCIAL_RAMP_MS, createVideoVeil,
  exitDockFullscreen, FIRST_FRAME_SAFETY_MS, rampValue,
} from './video-veil.js';
export { BROWSER_BAR_CHANGE, BROWSER_YIELD_HOME } from './player-browser-sync.js';
export { COMPUTER_CONVERTED_CHANGE, COMPUTER_LEVELLING_CHANGE } from './player-computer.js';

export const PLAYER_SILENT_CHANGE = 'player-silent-change';

let Hls = null;
let hlsLoader = loadHlsIfNeeded;
let hlsInstance = null;
let hlsRecoverySession = null;
let hlsVideoQuality = null;
let videoQuality = null;
let stopObservingPictureSize = null;
let dashSession = null;
let mp3MseSession = null;
let currentItem = null;
let localVideoFlipped = false;
let localFlipSeq = 0;
let mpvFlipInflight = 0;
const mirroredCueTracks = new Set();
let mirroredTrackList = null;
let clearingBrowserFlip = false;
let partPlayback = null;
let computerPlayback = null;
let pendingComputerStart = null;
let computerTracks = null;
let dockFullscreen = null;
let selectionSequence = 0;
let routingComputerSelection = 0;
let reserveSubtitleSlot;
let computerOpenRetryable = false;
let computerStartAt;
let computerRetryConvert = false;
let pendingPartResume = null;
let bar = null;
let elements = null;
let browserSeeking = false;
let playerSilent = false;
let playbackProblem = null;
const brokenNextProviders = new Set();
let unsubBrokenNext = [];
let pendingPlay = null;
let mediaPriorityActive = false;
let playAttemptToken = 0;
const playback = createPlaybackState();
const mediaEventBindings = new Map();
let playbackActions = 0;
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
let eqSignalMonitorToken = 0; // cancels stale/duplicate analyser checks
let activeRelayId = '';
let activePlaybackRelayed = false;
const audioStarts = new Set();
let loudnessScheduled = false;
const audioEngine = createAudioEngine({
  getActiveElement: () => activePlaybackRelayed ? playback.activeElement : null,
  isPlaybackPending: () => audioStarts.size > 0 || Boolean(pendingComputerStart)
    || (pendingPlay && playback.owns(pendingPlay.element, pendingPlay.generation)),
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
let mpvLoopbackAvailable = false;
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
      ? !isMpvPlaybackActive() || mpvLoopbackAvailable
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
      if (isMpvPlaybackActive() && getState().isPlaying === true && !playbackProblem && mpvLoopbackAvailable) {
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

// Survives a page reload so the next page can release a leftover registration.
const relayMemory = createRelayMemory({ release: (mediaId) => expireMedia(mediaId, 0) });

function setActiveRelay(mediaId) {
  activeRelayId = mediaId || '';
  if (activeRelayId) relayMemory.remember(activeRelayId);
}

function releaseRelay(graceSeconds = 0) {
  const relayId = activeRelayId;
  activeRelayId = '';
  if (!relayId) return;
  // The remembered id is cleared only once the release succeeded, and only if
  // no newer id was stored meanwhile; otherwise the next page start retries.
  expireMedia(relayId, graceSeconds)
    .then(() => { relayMemory.forgetIf(relayId); })
    .catch(() => {});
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
    if (currentItem) showBrokenState(RECONNECT_GAVE_UP_TEXT, { showNext: true, retry: true });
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
    if (stallWatchToken !== playToken || !stallWatchState().eligible) return;
    if (partPlayback) failPlayback('This part stopped loading. Press Play to retry.', { showNext: false, retry: true });
    else failPlayback('Playback error');
  },
  setTimer: (fn, delay) => setTimeout(fn, delay),
  clearTimer: (timer) => clearTimeout(timer),
  now: () => Date.now(),
});

function plainLiveStream() {
  const kind = activeStreamKind();
  return (kind === 'audio' || kind === 'video') && !hlsInstance && !dashSession
    && playSession.played && isLiveMedia({
      delivery: currentItem.delivery,
      hlsLive: playSession.hlsLive,
      duration: playSession.duration,
    });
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
  return Boolean(elements && currentItem && !isComputerItem(currentItem) && activeRelayId && activePlaybackRelayed
    && el === elements.audio && activeStreamKind() === 'audio'
    && !hlsInstance && !dashSession && !el.paused && !el.ended && !playbackProblem
    && playSession.token === playToken && !reconnectPending()
    && isLiveMedia({
      delivery: currentItem.delivery,
      hlsLive: playSession.hlsLive,
      duration: playSession.duration,
    }));
}

function syncNowPlaying() {
  if (songTitleEligible()) nowPlaying.follow(activeRelayId, { itemId: currentItem.id });
  else nowPlaying.stop();
}

/** The song to show for this item now, or ''. */
function currentSongTitle(item) {
  const state = nowPlaying.state;
  return state?.title && activeRelayId && state.mediaId === activeRelayId && state.itemId === item?.id
    ? state.title : '';
}

function stallWatchState() {
  const el = getActiveEl();
  const eligible = Boolean(el && currentItem && !isComputerItem(currentItem) && stallWatchToken === playToken
    && playSession.token === playToken && !el.paused && !el.ended
    && !playSession.seeking && !playbackProblem && !liveResume.active
    && (partPlayback ? partPlayback.started : plainLiveStream()));
  return { eligible, position: el ? Number(el.currentTime) : Number.NaN };
}

/** Start watching the current session (no-op if already watching or not eligible). */
function watchForStall() {
  if (stallWatchToken !== playToken) {
    stallWatchdog.stop();
    stallWatchToken = playToken;
  }
  stallWatchdog.start();
}

function cancelPendingResolution(reason = 'Playback selection changed') {
  const controller = resolutionController;
  resolutionController = null;
  if (controller && !controller.signal.aborted) {
    controller.abort(new DOMException(reason, 'AbortError'));
  }
}

// A click-drag on a seek bar (bottom bar or Now Playing) is under way. The
// playhead only moves when the button is let go, so a file that reaches its
// own end meanwhile waits for the release instead of jumping to the next one.
let seekScrubs = 0;
let heldScrubEnd = null;
let cancelBarScrub = null;

export function beginSeekScrub() {
  seekScrubs += 1;
}

export function endSeekScrub(options = null) {
  if (seekScrubs > 0) seekScrubs -= 1;
  if (seekScrubs > 0 || !heldScrubEnd) return;
  const { el, finish, generation } = heldScrubEnd;
  heldScrubEnd = null;
  if (playback.generation !== generation || el !== getActiveEl()) return;
  const rawDuration = computerPlayback ? computerDuration(el) : Number(el.duration);
  const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
  const endMargin = Math.min(0.05, duration * 0.05);
  let position = computerPlayback ? computerPosition(el) : Number(el.currentTime);
  const commitTarget = options?.commit === true && Number.isFinite(options.target) ? options.target : null;
  if (commitTarget != null && duration > 0 && commitTarget < duration - endMargin
      && !(position < duration - endMargin) && !el.error) {
    seekFromControls(el, commitTarget);
    position = computerPlayback ? computerPosition(el) : Number(el.currentTime);
  }
  if (duration > 0 && position < duration - endMargin) {
    // The release moved the playhead back from the end: carry on playing.
    if (!playSession.userPaused && !el.error) attemptMediaPlay(el).catch(() => {});
    return;
  }
  finish();
}

function holdEndDuringScrub(el, finish) {
  if (seekScrubs <= 0) return false;
  heldScrubEnd = { el, finish, generation: playback.generation };
  return true;
}

let playerWaveform = null;
let unbindDurationToggle = null;
let displayedChapters = null;
let chapterIndex = -1;
let embeddedChapters = null;
let waveformBookKey = null;
let waveformFileId = null;
let unsubscribeWaveformBookmarks = null;

function syncWaveformBookmarks(item, force = false) {
  if (!playerWaveform) return;
  const bookKey = isComputerItem(item) ? item._extra?.computer?.bookKey || null : null;
  const fileId = bookKey ? item.id : null;
  if (!force && bookKey === waveformBookKey && fileId === waveformFileId) return;
  waveformBookKey = bookKey;
  waveformFileId = fileId;
  playerWaveform.setBookmarks(bookKey ? listBookBookmarks(bookKey).filter(mark => mark.fileId === fileId) : []);
}

function syncBarWaveform(item, position = 0, total = 0) {
  playerWaveform?.setItem(item);
  syncWaveformBookmarks(item);
  playerWaveform?.setState({ enabled: Boolean(item), position, total });
}

async function loadHlsIfNeeded() {
  if (Hls) return Hls;
  try {
    const mod = await import('../vendor/hls.js');
    Hls = mod.default || mod.Hls || window.Hls;
    return Hls;
  } catch (err) {
    console.warn('hls.js could not be loaded:', err);
    return null;
  }
}

// The floating video's position and size live in base.css (.video-dock).
// Its width follows the window, and the corner button switches between the
// normal and large size; the choice is a saved setting.
function syncVideoSize() {
  const large = getState().settings.videoSize === 'large';
  document.getElementById('app')?.classList.toggle('video-large', large);
  videoQuality?.sync();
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

// The dock's veil (lib/video-veil.js): black while one video replaces
// another, see-through dark during a commercial. Every show and lift of it
// goes through this one controller.
let videoVeil = createVideoVeil();

// Commercial (live TV only): the veil, and the volume multiplied by
// COMMERCIAL_DUCK until the user restores it. Transient: the saved volume
// (#player-volume, saveVolume) never holds the lowered level, and nothing of
// it is kept across a restart. Mute is separate and left as it is.
let commercialOn = false;
let commercialDuck = 1;
let cancelDuckRamp = null;
let liveVideoShown = false;
let commercialUiKey = '';
let unbindVideoDock = null;

function mediaElements() {
  return [elements.audio, elements.standby, elements.video].filter(Boolean);
}

function userVolume() {
  return Math.max(0, Math.min(1, Number(elements.vol.value) / 100));
}

/** Gives every element the user's volume times `factor`. During a
 *  sleep-timer fade the fade keeps the live volume; the level it puts back
 *  (data-pre-fade-vol) is updated instead, so the two never fight. */
function applyDuck(factor) {
  commercialDuck = factor;
  const level = userVolume() * factor;
  for (const el of mediaElements()) {
    if (el.dataset?.preFadeVol) el.dataset.preFadeVol = String(level);
    else el.volume = level;
  }
}

function rampDuck(target, immediate) {
  if (commercialDuck === target && !cancelDuckRamp) return;
  cancelDuckRamp?.();
  cancelDuckRamp = null;
  const cancel = rampValue({
    from: commercialDuck,
    to: target,
    durationMs: immediate ? 0 : COMMERCIAL_RAMP_MS,
    onStep: (value, last) => {
      applyDuck(value);
      if (last) cancelDuckRamp = null;
    },
  });
  if (commercialDuck !== target) cancelDuckRamp = cancel;
}

function canUseCommercial() {
  return liveVideoShown && getActiveEl() === elements.video && !elements.video.hidden;
}

function syncCommercialButton() {
  const available = liveVideoShown || commercialOn;
  const fullscreen = Boolean(document.fullscreenElement);
  const key = `${available}:${commercialOn}:${fullscreen}`;
  if (key === commercialUiKey) return;
  commercialUiKey = key;
  $('video-dock')?.classList.toggle('is-live-video', available);
  const button = $('video-commercial-btn');
  if (!button) return;
  button.hidden = !available;
  button.setAttribute('aria-pressed', commercialOn ? 'true' : 'false');
  button.setAttribute('aria-label', commercialOn
    ? 'End commercial break: restore the picture and volume'
    : 'Commercial break: dim the picture and lower the volume');
  button.title = commercialOn
    ? `End commercial break${fullscreen ? '' : ' (Esc)'}`
    : `Commercial break: dim and lower the volume by ${COMMERCIAL_PERCENT}%`;
}

function showCommercialVeil(on) {
  const button = $('video-commercial-btn');
  const restore = $('video-dock')?.querySelector?.('.video-veil-restore');
  if (!on && restore && document.activeElement === restore) button?.focus?.({ preventScroll: true });
  videoVeil.setCommercial(on);
  syncCommercialButton();
  syncVolumeUi();
}

/** Commercial on or off. On only while live video plays; `immediate` skips
 *  the 200 ms volume ramp (Stop, another item, audio only). */
export function setCommercial(on, { immediate = false } = {}) {
  const next = on === true;
  if (next && !commercialOn && !canUseCommercial()) return false;
  if (next !== commercialOn) {
    commercialOn = next;
    showCommercialVeil(next);
  }
  rampDuck(next ? COMMERCIAL_DUCK : 1, immediate);
  return commercialOn;
}

export function toggleCommercial() {
  return setCommercial(!commercialOn);
}

export function isCommercialActive() { return commercialOn; }

/** The user moved the video's own volume during a commercial: it ends, and
 *  the level they chose is theirs (adopted by the caller), not lowered. */
function endCommercialForUserVolume(el) {
  cancelDuckRamp?.();
  cancelDuckRamp = null;
  commercialDuck = 1;
  if (commercialOn) {
    commercialOn = false;
    showCommercialVeil(false);
  }
  for (const other of mediaElements()) {
    if (other !== el) other.volume = el.volume;
  }
}

function higherLayerOpen() {
  try {
    return Boolean(document.querySelector?.('.modal-backdrop, .category-menu, dialog[open], :popover-open'));
  } catch (_) {
    return false;
  }
}

// Escape ends a commercial, unless it belongs to something above the dock
// (a dialog, a popover) or to leaving full screen.
function onCommercialEscape(event) {
  if (event.key !== 'Escape' || !commercialOn || event.defaultPrevented) return;
  if (document.fullscreenElement || higherLayerOpen()) return;
  event.preventDefault?.();
  setCommercial(false);
}

function suppressTransportRepeat(event) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar')) {
    event.preventDefault();
  }
}

function bindVideoDock() {
  unbindVideoDock?.();
  const dock = $('video-dock');
  setCommercial(false, { immediate: true });
  videoVeil.clear();
  liveVideoShown = false;
  commercialUiKey = '';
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
        && !elements.video.controls && localVideoFlipped && !mpvLoadIsLive()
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
  const video = elements?.video;
  if (mpvLoadIsLive() || !video || !videoVeil.isSwitching() || getActiveEl() !== video || !hasPicture(video)
    || !(video.readyState >= 2) || video.seeking || playbackProblem
    || playSession.videoReattaching || playSession.handingOver) return false;
  // A native pause can leave a decoded frame without a frame callback.
  if (playSession.userPaused) return videoVeil.revealOnFirstFrame({ paused: true });
  if (hlsRecoverySession?.isRecovering) return false;
  // A watched stream can fail over until its full confirmation completes.
  if (startWatch.active || !playSession.videoPlaying) return false;
  if (video.ended) return videoVeil.revealOnFirstFrame({ paused: true });
  if (video.paused) return false;
  const steady = !isComputerItem(currentItem) && (playSession.videoReattached || !playSession.played);
  return videoVeil.revealOnFirstFrame({ steady });
}

/** The media is re-attached (hls.js media recovery, a DASH retry): the
 *  picture fades into the veil instead of flashing raw black. */
function veilVideoReattach(item) {
  const video = elements?.video;
  if (!video || video.hidden || getActiveEl() !== video || !expectsPicture(item)) return;
  playSession.videoPlaying = false;
  playSession.videoReattached = true;
  reserveVideoClearance(true);
  $('app')?.classList.add('video-switching');
  videoVeil.showSwitching({ caption: 'Recovering\u2026' });
}

function syncVideoClearance(height) {
  const app = $('app');
  const video = elements.video;
  if (mpvLoadIsLive() || !app || getActiveEl() !== video || playSession.videoReattaching || !(video.readyState >= 2)) return;
  if (hlsRecoverySession?.isRecovering && !playSession.videoPlaying && !playSession.userPaused) return;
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
  if (!dockFullscreen?.isFullscreen()) {
    // Measure the new picture after releasing the previous box's height.
    const measuredHeight = (!switching && height) || video.getBoundingClientRect?.().height;
    if (!(measuredHeight > 0)) return;
    app.style?.setProperty?.('--video-height', `${measuredHeight}px`);
  }
  setVideoClearance();
}

function applyPictureAspect(ratio) {
  const style = $('app')?.style;
  if (Number.isFinite(ratio) && ratio > 0) {
    if (style?.getPropertyValue?.('--picture-ratio') !== String(ratio)) style?.setProperty?.('--picture-ratio', String(ratio));
  } else if (style?.getPropertyValue?.('--picture-ratio')) {
    style.removeProperty('--picture-ratio');
  }
}

function syncVideoPicture() {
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
let lastTunerStatus = '';

function reserveTunerVideoSpace() {
  if (tunerVideoHandled || elements.video.hidden || getState().mode !== 'tuner') return;
  tunerVideoHandled = true;
  if (expectsPicture(currentItem)) $('app')?.classList.add('tuner-video-reserved');
}

export function releaseTunerVideoSpace() {
  tunerVideoHandled = Boolean(elements?.video && !elements.video.hidden);
  $('app')?.classList.remove('tuner-video-reserved');
}

function bindVideoPicture() {
  subscribe('mode-change', () => {
    syncVideoFlipSurface();
    lastTunerStatus = '';
    if (getState().mode === 'tuner' && currentItem && !expectsPicture(currentItem)) {
      releaseTunerVideoSpace();
      return;
    }
    reserveTunerVideoSpace();
  });
  subscribe(MEDIA_ADVANCING_EVENT, (advancing) => {
    if (advancing && currentItem && (getActiveEl() === elements.audio || !expectsPicture(currentItem))) {
      releaseTunerVideoSpace();
    }
  });
  elements.video.addEventListener?.('loadedmetadata', syncVideoPicture);
  elements.video.addEventListener?.('loadeddata', () => syncVideoClearance());
  elements.video.addEventListener?.('canplay', () => syncVideoClearance());
  elements.video.addEventListener?.('resize', syncVideoPicture);
  const app = $('app');
  stopObservingPictureSize?.();
  stopObservingPictureSize = observePictureSize(elements.video, videoQuality.sync, {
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
  const facts = hlsInstance ? streamFactsFromHlsLevel(playSession.hlsLevel, { audioOnly: true }) : { hls: true };
  if (facts) playedStreamNote.heard(currentItem?.id, facts, playSession.candidate?.url);
}

function syncVideoTrack(video) {
  if (isComputerItem(currentItem)) return;
  const hasVideoTrack = hasPicture(video);
  if (hasVideoTrack || hasVideoTrack !== playSession.hasVideoTrack) {
    playedStreamNote.renditionChanged();
    playSession.hasVideoTrack = hasVideoTrack;
    if (!hasVideoTrack && activeStreamKind() === 'hls') noteHlsAudio();
  }
}

let cancelVideoFade = null;

function canFadeVideoDock() {
  const app = $('app');
  const video = elements.video;
  const dock = $('video-dock');
  return Boolean(dock && app?.classList.contains('has-video') && !video.hidden
    && !document.fullscreenElement
    && globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === false);
}

function showVideo(show, { onHidden, immediate = false } = {}) {
  const app = $('app');
  const video = elements.video;
  if (show) {
    if (playSession.pausedBeforeLoad) return;
    cancelVideoFade?.();
    video.hidden = false;
    syncVideoFlipSurface();
    setPictureItem(currentItem);
    app?.classList.add('has-video');
    reserveTunerVideoSpace();
    videoQuality?.sync();
    return;
  }

  clearFlippedVideoCaptions({ restore: false });
  syncHtmlVideoFlip(false);
  setPictureItem(null);
  video.classList.remove('is-live-video');
  app?.classList.remove('video-switching');
  // No veil when the video goes: the dock fades out on its own.
  setCommercial(false, { immediate: true });
  videoVeil.clear();
  liveVideoShown = false;
  syncCommercialButton();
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

function getActiveEl() {
  return playback.activeElement;
}

function setMediaPriority(active) {
  const next = active === true;
  if (mediaPriorityActive === next) return;
  mediaPriorityActive = next;
  emit('media-priority-change', next);
}

function destroyHls() {
  hlsRecoverySession?.destroy();
  hlsRecoverySession = null;
  if (hlsVideoQuality) videoQuality?.clearSource(hlsVideoQuality);
  hlsVideoQuality = null;
  if (hlsInstance) {
    try { hlsInstance.destroy(); } catch (_) {}
    hlsInstance = null;
  }
}

function destroyDash() {
  if (!dashSession) return;
  try { dashSession.destroy(); } catch (_) {}
  dashSession = null;
}

function destroyMp3Mse() {
  if (!mp3MseSession) return;
  try { mp3MseSession.destroy(); } catch (_) {}
  mp3MseSession = null;
}

/** True for media with a finite length (a file, a podcast episode), which the
 *  seek bar can move along; false for a live stream. */
export function hasSeekableLength(duration) {
  return Number.isFinite(duration) && duration > 0;
}

/**
 * When a reported length counts as growing like a live stream's (for items
 * listed neither as live nor as on demand): it grew on at least `steps`
 * separate updates (each by `minStepSeconds` or more), the first of the
 * lengths and the latest growth are `spanMs` or more apart, and it grew by
 * about the time that passed (between `minPace` and `maxPace` times it). A
 * file whose length is corrected once or twice while it downloads is not
 * growing; a live HLS list whose end moves on with each segment is.
 */
export const LIVE_GROWTH = Object.freeze({ steps: 3, spanMs: 10_000, minStepSeconds: 0.5, minPace: 0.5, maxPace: 2 });

function lengthTrack(length, at) {
  return { firstLength: length, firstAt: at, lastLength: length, steps: 0, growing: false };
}

/**
 * Follows the lengths one start of an item reports (`at`: a clock in ms);
 * returns the next track. Once growing, it stays so for that start. A length
 * that gets shorter starts the watch again from there.
 */
export function trackLengthGrowth(track, duration, at) {
  if (!(Number.isFinite(duration) && duration > 0) || !Number.isFinite(at)) return track || null;
  if (!track) return lengthTrack(duration, at);
  if (track.growing) return track;
  if (duration <= track.lastLength - LIVE_GROWTH.minStepSeconds) return lengthTrack(duration, at);
  if (duration < track.lastLength + LIVE_GROWTH.minStepSeconds) return track;
  const steps = track.steps + 1;
  const span = (at - track.firstAt) / 1000;
  const grown = duration - track.firstLength;
  const growing = steps >= LIVE_GROWTH.steps && span * 1000 >= LIVE_GROWTH.spanMs
    && grown >= span * LIVE_GROWTH.minPace && grown <= span * LIVE_GROWTH.maxPace;
  return { ...track, lastLength: duration, steps, growing };
}

/** An item listed as live media: a radio or TV station, or a live delivery. */
function listedLive(delivery, type) {
  return delivery === 'live' || (delivery !== 'on-demand' && (type === 'radio' || type === 'tv'));
}

/**
 * What the player bar shows for the media playing now. `live`: no seek bar
 * and no length, and the time label shows the time played (play-clock.js),
 * because a live stream's own position means nothing to the listener (a
 * sliding live window, or a broadcast clock: "498673:51:06"). `seekable`:
 * a seek bar and the length.
 *
 * In this order:
 * 1. An item listed as on demand (a film, a podcast episode) is never live,
 *    whatever hls.js or dash.js report.
 * 2. An item listed as live (a radio or TV station, a live delivery) is live
 *    from the start, while the player is still finding out, so its seek bar
 *    never shows and then goes. The player's word that the stream is a
 *    complete recording gives it a seek bar: hls.js (`details.live` false: a
 *    VOD or ended list) or dash.js (static). Played directly (`direct`: no
 *    hls.js, no dash.js; a playlist entry listed as a station may point at a
 *    plain MP3), it is a recording once the element reports a finite length
 *    that is not growing. Native HLS can report a complete recording once
 *    it offers a seekable range with a finite duration.
 * 3. Any other item: what the HLS or DASH player reports, else an endless
 *    length or a length that keeps growing with the clock (LIVE_GROWTH).
 * A length not known yet gives no seek bar in any case.
 */
export function mediaTimeline({
  duration, delivery = '', type = '', hlsLive = null, dashLive = null, durationGrowing = false,
  direct = false,
} = {}) {
  let live;
  if (delivery === 'on-demand') live = false;
  else if (typeof hlsLive === 'boolean') live = hlsLive;
  else if (typeof dashLive === 'boolean') live = dashLive;
  else if (listedLive(delivery, type)) live = !direct || !hasSeekableLength(duration) || durationGrowing;
  else live = duration === Number.POSITIVE_INFINITY || durationGrowing;
  return { live, seekable: !live && hasSeekableLength(duration) };
}

/** Whether dash.js says the stream is live; null while it cannot tell. */
function dashLiveNow() {
  try {
    const value = dashSession?.isLive?.();
    return typeof value === 'boolean' ? value : null;
  } catch (_) {
    return null;
  }
}

/** Seconds the current item has played (play-clock.js); 0 before it has. */
function playedSeconds() {
  const played = playClock.played(currentItem?.id);
  return played == null ? 0 : played / 1000;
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
  if (!mediaAdvancing || !item?.id || currentItem?.id !== item.id
      || !streamAddressesCurrent()) return null;
  return stationAddressIndex(item, playSession.candidate?.url);
}

// Only observed evidence changes delivery. In particular, an unknown
// duration can look live in the controls while capture is still checking.
let timelineNote = null;

function noteTimeline(delivery = 'unknown') {
  if (isComputerItem(currentItem)) return;
  const itemId = currentItem?.id || '';
  const session = playToken;
  const stream = playSession.candidate;
  if (timelineNote?.session === session && timelineNote.stream === stream
      && timelineNote.delivery === delivery) return;
  timelineNote = { session, stream, delivery };
  emit('media-timeline', { itemId, delivery });
}

/** The only writer of global playback state, play/pause affordances, and seek UI. */
// timeupdate fires several times a second; the shown second changes once.
// Writing the same text still replaces the text node, so skip that.
function setClockText(node, text) {
  if (node && node.textContent !== text) node.textContent = text;
}

function canPauseVideoBuffer() {
  return !playSession.userPaused && !getActiveEl()?.ended && waitingForVideoFrame();
}

function hasLocalVideo() {
  // The HTML element also serves as the native stage's layout placeholder.
  // During a fade it may still be visible after an audio item takes over.
  return Boolean(currentItem && (mpvLoadIsLive() || (elements?.video && !elements.video.hidden && !cancelVideoFade)));
}

function hasBrowserVideo() {
  return isBrowserLeadingBar() && getBrowserState().media_has_video === true;
}

function isHtmlMediaSeekable(el) {
  if (!el) return false;
  const ranges = el.seekable;
  if (ranges == null) return true;
  if (!(ranges.length > 0) || typeof ranges.end !== 'function' || typeof ranges.start !== 'function') return false;
  const end = ranges.end(ranges.length - 1);
  return Number.isFinite(end) && end > ranges.start(0);
}

function isVideoFlipActive() {
  return !currentItem && isBrowserLeadingBar()
    ? getBrowserState().video_flipped === true : localVideoFlipped;
}

function renderFlippedCues() {
  const overlay = elements.videoFlipCues;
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
  computerTracks?.reset();
}

function syncHtmlVideoFlip(flipped) {
  const video = elements?.video;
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
  mpvFlipInflight++;
  void setMpvFlipH(next).then(res => {
    if (seq === localFlipSeq && typeof res?.flip_h === 'boolean') localVideoFlipped = res.flip_h;
  }, () => {
    if (seq !== localFlipSeq) return;
    const confirmed = getMpvSnapshot()?.flip_h;
    localVideoFlipped = typeof confirmed === 'boolean' ? confirmed : prev;
  }).finally(() => {
    mpvFlipInflight = Math.max(0, mpvFlipInflight - 1);
    syncSkipAndFlipControls();
  });
}

function setTransportVisible(button, visible) {
  if (!button) return;
  if (button.hidden !== !visible) button.hidden = !visible;
  if (button.disabled !== !visible) button.disabled = !visible;
}

function syncSkipAndFlipControls() {
  const { settings } = getState();
  const { seek, skipBack, skipForward, flip, fullscreenFlip } = elements;
  const browser = isBrowserLeadingBar();
  const seekable = !seek.disabled && !seek.classList.contains('is-live')
    && !seek.classList.contains('is-no-length')
    && (browser || isMpvPlaybackActive() || (currentItem && isHtmlMediaSeekable(getActiveEl())));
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

export function toggleVideoFlip() {
  if (!currentItem && isBrowserLeadingBar()) {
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

export function skipPlaybackBy(deltaSeconds) {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return false;
  if (isMpvPlaybackActive()) return seekMpvByDelta(deltaSeconds);
  if (!currentItem && isBrowserLeadingBar()) {
    const { seekable, duration, position } = getBrowserTimeline();
    if (!seekable || !(duration > 0)) return false;
    const target = Math.max(0, Math.min(duration, position + deltaSeconds));
    seekBrowserMedia(target, { immediate: true });
    syncPlaybackUi('browser-seek');
    return true;
  }
  if (!currentItem) return false;
  const el = getActiveEl();
  if (!isHtmlMediaSeekable(el) || el.error || elements.seek.disabled || elements.seek.classList.contains('is-live')) return false;
  const local = isComputerItem(currentItem);
  const position = local ? computerPosition(el) : Number(el.currentTime);
  const duration = local ? computerDuration(el) : Number(el.duration);
  if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return false;
  seekFromControls(el, Math.max(0, Math.min(duration, position + deltaSeconds)));
  if (currentItem._extra?.computer?.chapters?.length) syncPartControls();
  return true;
}

function syncPlaybackUi(reason = 'sync') {
  if (!elements) return;
  if (isMpvPlaybackActive()) {
    syncMpvPlaybackUi();
    return;
  }
  const el = playback.activeElement;
  if (el?.ended && getState().isPlaying && readyComputerStandby(el)) return;
  const hasSource = Boolean(el && (el.src || el.currentSrc || hlsInstance || dashSession));
  const isPlaying = Boolean(
    el && hasSource && !playbackProblem && !el.paused && !el.ended
  );

  if (getState().isPlaying !== isPlaying) setPlaying(isPlaying);
  if (currentItem?.id === getState().startingVideoId
      && (isPlaying || playbackProblem || playSession.userPaused || playSession.videoAutoplayBlocked)) {
    setStartingVideo(null);
  }
  if (getState().mode === 'tuner') {
    const status = tunerPlaybackStatus();
    if (status !== lastTunerStatus) {
      lastTunerStatus = status;
      emit('tuner-playback-status', status);
    }
  }
  // Not playing is never advancing; only `playing` sets it (bindMediaEvents).
  if (!isPlaying) setMediaAdvancing(false);
  if (!isBrowserLeadingBar()) {
    const canPause = isPlaying || canPauseVideoBuffer();
    elements.iconPlay.toggleAttribute('hidden', canPause);
    elements.iconPause.toggleAttribute('hidden', !canPause);
    const action = canPause ? 'Pause' : 'Play';
    elements.play.title = action;
    elements.play.setAttribute('aria-label', action);
    elements.play.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
    // A reconnecting or given-up live stream keeps Play available even after its
    // media was torn down: pressing it runs the full rebuild.
    const canRetry = Boolean(currentItem && (playSession.pausedBeforeLoad || playbackProblem?.retry || canRestartComputerSession()));
    // Keep the control in place while connecting. A loading video can
    // already be paused. Hiding the control narrowed the controls
    // column, so the whole bar (title, sound meter, times) jumped sideways and
    // back on every station change, for example each step of the Tuner dial.
    const switching = Boolean(currentItem && !hasSource && !playbackProblem);
    elements.play.hidden = !currentItem || (!hasSource && !canRetry && !switching);
    elements.play.disabled = Boolean(pendingPartResume || (!canPause && !hasSource && !canRetry));
  }
  // `play` can fire before a stream has buffered its first data. The first
  // `playing` event initializes lastTime and ends the startup cue.
  const connecting = Boolean(currentItem && !isComputerItem(currentItem) && !pendingPartResume
    && !isBrowserLeadingBar() && !playbackProblem && !playSession.userPaused && playSession.lastTime == null);
  bar?.classList.toggle('is-connecting', connecting);
  if (connecting) elements.play.setAttribute('aria-busy', 'true');
  else elements.play.removeAttribute?.('aria-busy');
  syncPartControls();

  let liveVideo = false;
  if (el) {
    browserSeeking = false;
    const duration = computerDuration(el);
    const position = computerPlayback?.finished && hasSeekableLength(duration)
      ? duration : computerPosition(el);
    const dashLive = dashLiveNow();
    const nativeHls = !hlsInstance && activeStreamKind() === 'hls';
    const hlsLive = nativeHls && hasSeekableLength(el.duration)
      ? !el.seekable?.length : playSession.hlsLive;
    const timeline = mediaTimeline({
      duration,
      delivery: currentItem?.delivery,
      type: currentItem?.type,
      hlsLive,
      dashLive,
      durationGrowing: playSession.lengthGrowth?.growing === true,
      // Played by the element itself: no hls.js or dash.js to say live or not.
      direct: !hlsInstance && !dashSession,
    });
    liveVideo = el === elements.video && !el.hidden && timeline.live;
    const manifestLive = hlsLive ?? dashLive;
    if (manifestLive != null) noteTimeline(manifestLive ? 'live' : 'on-demand');
    else if (el.duration === Infinity || playSession.lengthGrowth?.growing) noteTimeline('live');
    else if (!hlsInstance && !dashSession && (hasSeekableLength(el.duration) || hasSeekableLength(playSession.duration))) {
      noteTimeline('on-demand');
    } else noteTimeline();
    // Live: the time played, never the stream's own position.
    // While the seek bar is dragged the clock follows the pointer.
    const shownPosition = el.__seeking && Number.isFinite(Number(elements.seek.value))
      ? Number(elements.seek.value) : position;
    setClockText(elements.time, fmtTime(timeline.live ? playedSeconds() : shownPosition));
    const withLength = timeline.seekable;
    // A live stream (internet radio, live TV) cannot be moved along: its
    // seek bar and the empty length beside it are not shown. They keep their
    // space (visibility only), so nothing in the bar moves. An item listed as
    // on demand keeps its seek bar from the press of Play on, disabled until
    // its length is known, so the bar does not show, go and come back. Not
    // when its length turns out to be endless: that bar could never be used.
    const showSeek = withLength
      || (currentItem?.delivery === 'on-demand' && el.duration !== Infinity);
    elements.seek.classList.toggle('is-no-length', !showSeek);
    elements.dur.classList.toggle('is-no-length', !showSeek);
    // Live: on a wide bar the name column takes the seek bar's room (base.css).
    elements.seek.classList.toggle('is-live', timeline.live);
    if (withLength) {
      elements.seek.disabled = false;
      updateDuration(elements.dur, duration, shownPosition);
      elements.seek.step = 'any';
      elements.seek.max = String(duration);
      if (!el.__seeking) elements.seek.value = String(position);
    } else {
      if (el.__seeking) cancelBarScrub?.();
      elements.seek.disabled = true;
      updateDuration(elements.dur, 0);
      elements.seek.value = '0';
    }
    const useWaveform = Boolean(currentItem && showSeek && !timeline.live);
    syncBarWaveform(useWaveform ? currentItem : null, shownPosition, withLength ? duration : 0);
  } else if (isBrowserLeadingBar()) {
    const bt = getBrowserTimeline();
    if (bt.seekable && bt.duration > 0) {
      elements.seek.classList.remove('is-no-length', 'is-live');
      elements.dur.classList.remove('is-no-length');
      elements.seek.disabled = false;
      elements.seek.step = 'any';
      elements.seek.max = String(bt.duration);
      const shownPos = browserSeeking ? Number(elements.seek.value) : bt.position;
      if (!browserSeeking) elements.seek.value = String(bt.position);
      setClockText(elements.time, fmtTime(shownPos));
      updateDuration(elements.dur, bt.duration, shownPos);
    } else if (bt.live) {
      browserSeeking = false;
      elements.seek.classList.add('is-no-length', 'is-live');
      elements.dur.classList.add('is-no-length');
      elements.seek.disabled = true;
      elements.seek.value = '0';
      setClockText(elements.time, bt.position > 0 ? fmtTime(bt.position) : '--:--');
      updateDuration(elements.dur, 0);
    } else {
      browserSeeking = false;
      elements.seek.classList.remove('is-no-length', 'is-live');
      elements.dur.classList.remove('is-no-length');
      setClockText(elements.time, '--:--');
      updateDuration(elements.dur, 0);
      elements.seek.disabled = true;
      elements.seek.value = '0';
    }
    syncBarWaveform(null);
  } else if (currentItem && listedLive(currentItem.delivery, currentItem.type)) {
    browserSeeking = false;
    // No media yet (connecting, switching, reconnecting, or a start that
    // failed) for an item listed as live: the bar looks as it will once the
    // stream plays, so no seek bar shows and then goes.
    elements.seek.classList.add('is-no-length');
    elements.dur.classList.add('is-no-length');
    elements.seek.classList.add('is-live');
    setClockText(elements.time, fmtTime(playedSeconds()));
    updateDuration(elements.dur, 0);
    elements.seek.disabled = true;
    elements.seek.value = '0';
    syncBarWaveform(null);
  } else {
    browserSeeking = false;
    elements.seek.classList.remove('is-no-length');
    elements.dur.classList.remove('is-no-length');
    elements.seek.classList.remove('is-live');
    setClockText(elements.time, '--:--');
    updateDuration(elements.dur, 0);
    elements.seek.disabled = true;
    elements.seek.value = '0';
    syncBarWaveform(null);
  }
  syncSkipAndFlipControls();
  if (!el) noteTimeline();
  elements.video.classList.toggle('is-live-video', liveVideo);
  const liveTv = liveVideo && currentItem?.type === 'tv';
  if (liveTv !== liveVideoShown) {
    liveVideoShown = liveTv;
    syncCommercialButton();
  }
  if (commercialOn && el && !liveTv) setCommercial(false, { immediate: true });

  const mediaSession = globalThis.navigator?.mediaSession;
  if (mediaSession && 'playbackState' in mediaSession) {
    try {
      mediaSession.playbackState = !el && !(currentItem && playSession.pausedBeforeLoad) ? 'none' : (isPlaying ? 'playing' : 'paused');
    } catch (_) {}
  }
  syncNowPlaying();
  return reason;
}

/** Play failed before there was any playable stream. The capture controls
 *  stop showing "Checking..." for it, and offer no recording, until the next
 *  Play of an item starts. */
function reportUnplayable(item) {
  emit('media-unplayable', { itemId: item?.id || '' });
}

function canOfferBrokenNext() {
  if (!currentItem || isComputerItem(currentItem)) return false;
  for (const canHandle of brokenNextProviders) {
    try {
      if (canHandle(currentItem)) return true;
    } catch (_) {}
  }
  return false;
}

export function syncBrokenNextVisibility() {
  if (!elements?.nextBroken) return;
  const wantsNext = Boolean((playbackProblem && playbackProblem.showNext) || reconnectStatus);
  elements.nextBroken.hidden = !wantsNext || !canOfferBrokenNext();
}

export function registerBrokenNextProvider(canHandle) {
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
  const video = elements.video;
  if (!video.hidden && (app?.classList.contains('video-switching') || videoVeil.isSwitching()
    || (getActiveEl() === video && (!isComputerItem(currentItem) || !(video.readyState >= 2))))) {
    app?.classList.add('video-switching');
    videoVeil.showError(reconnectStatus || msg || 'This stream could not be played');
  }
  releaseVideoClearance();
  stallWatchdog.stop();
  setTitleLine(shownTitle(currentItem) || 'Stream unavailable');
  // While a reconnect episode runs, a failed attempt keeps saying so.
  setSourceLine(reconnectStatus || msg || 'This stream could not be played', { status: true, alert });
  playbackProblem = { message: msg, showNext, retry: retry === true, alert: alert === true };
  setMediaPriority(false);
  syncBrokenNextVisibility();
  const active = getActiveEl();
  if (active && !active.paused) {
    try { active.pause(); } catch (_) {}
  }
  syncPlaybackUi('error');
  emit('playback-failed', { item: currentItem, message: msg });
}

function hideBrokenState() {
  playbackProblem = null;
  // Try next stays offered while a reconnect attempt is still connecting.
  syncBrokenNextVisibility();
}

function reconnectingCurrentItem() {
  return Boolean(currentItem && reconnectItem && reconnectItem.id === currentItem.id
    && liveResume.active);
}

/** Waiting for, or running, an automatic reconnect attempt for this item. */
function reconnectPending(item = currentItem) {
  return Boolean(item && currentItem && item.id === currentItem.id && reconnectingCurrentItem()
    && (liveResume.waiting || liveResume.inFlight));
}

/** Auto-reconnect only a live stream that really played in this session, or
 *  one that is already inside an episode. A station that never started keeps
 *  today's immediate broken state. */
function shouldReconnect() {
  if (!currentItem || partPlayback || isComputerItem(currentItem)) return false;
  if (reconnectingCurrentItem()) return true;
  return playSession.token === playToken && playSession.played && isLiveMedia({
    delivery: currentItem.delivery,
    hlsLive: playSession.hlsLive,
    duration: playSession.unbounded ? Number.POSITIVE_INFINITY : playSession.duration,
  });
}

/** A network-ish end of playback: reconnect a live stream, else show the error. */
function failPlayback(msg, options = {}) {
  if (!shouldReconnect()) {
    // Listed and Auto: a stream that never played; the next streams get a turn.
    if (startWatch.failed(playToken)) return;
    rememberCurrentPosition();
    showBrokenState(msg, options);
    // A start that never played (a stream that played already ended its
    // start's watch, so this changes nothing for it). Unreachable unless its
    // stream had answered.
    startOutcome.failed(currentItem?.id, 'stream');
    return;
  }
  // Inside a running attempt the failure belongs to that attempt: record it so
  // the attempt settles as failed even if its play() already resolved.
  if (liveResume.inFlight && reconnectingCurrentItem()) {
    if (playSession.token === playToken) liveResume.failed();
    return;
  }
  // This may run inside an hls.js error callback. Tear down and switch to the
  // reconnecting state only after the current dispatch has finished. Further
  // errors from the same failure are coalesced into this one transition.
  if (queuedFailureToken === playToken) return;
  const token = playToken;
  const epoch = reconnectEpoch;
  queuedFailureToken = token;
  queueMicrotask(() => {
    if (queuedFailureToken === token) queuedFailureToken = 0;
    if (token !== playToken || !currentItem) return;
    // Sleep timer or a pause arrived first: no episode, just the plain error.
    if (epoch !== reconnectEpoch) {
      showBrokenState(msg, options);
      return;
    }
    if (!reconnectingCurrentItem()) {
      liveResume.cancel();
      reconnectItem = currentItem;
      reconnectTried = new Set();
    }
    liveResume.failed();
  });
}

function showReconnecting() {
  if (!currentItem) return;
  reconnectStatus = RECONNECTING_TEXT;
  // The dead session must not keep loading, or recover on its own, while the
  // episode waits; the next attempt rebuilds everything.
  hlsRecoverySession?.destroy();
  try { hlsInstance?.stopLoad?.(); } catch (_) {}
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
  if (playSession.token !== playToken) return false;
  if (mpvLoadIsLive()) return Boolean(mpvOpening);
  const video = elements?.video;
  const attached = Boolean(video && getActiveEl() === video);
  return Boolean(currentItem && video && !video.hidden && !playbackProblem
    && (attached || expectsPicture(currentItem))
    && (videoVeil.isSwitching() || $('app')?.classList.contains('video-switching')
      || (attached && (video.readyState < 2 || !hasPicture(video)))));
}

function pauseVideoStartup() {
  // Invalidate the selection, stream token and element generation before
  // tearing down either backend. Keep the item and queue for a fresh Play.
  selectionSequence++;
  setStartingVideo(null);
  playAttemptToken++;
  playSession.userPaused = true;
  playSession.pausedBeforeLoad = true;
  startOutcome.cancel();
  cancelReconnect({ keepAttempt: true });
  cancelScheduledCheck();
  stallWatchdog.stop();
  clearComputerVideoStart();
  clearPendingComputerStart();
  nowPlaying.stop();
  verifiedPlaying = null;
  pendingPartResume = null;
  const native = mpvLoadIsLive();
  if (native) releaseMpvPlayback({ beforeFirstFrame: true });
  abandonStreamAttempt();
  releaseComputerSession();
  computerPlayback = null;
  if (!native) showVideo(false, { immediate: true });
  setVideoClearance();
  applyPictureAspect(null);
  releaseTunerVideoSpace();
  reserveSubtitleSlot?.(false);
  setMediaPriority(false);
  if (streamFailoverStatus()) publishStreamStatus(null);
  hideBrokenState();
  setMetaText(currentItem);
  syncPlaybackUi('pause-before-load');
  return true;
}

/** A user pause (the Play/Pause button, Media Session pause). */
function pauseFromUser() {
  playbackActions++;
  startWatch.end();
  if (!isBrowserLeadingBar() && waitingForVideoFrame()) return pauseVideoStartup();
  if (isMpvPlaybackActive()) {
    playSession.userPaused = true;
    void controlMpvPlayback({ action: 'pause' });
    return true;
  }
  if (isBrowserLeadingBar()) {
    void pauseBrowserMedia();
    return;
  }
  playAttemptToken++;
  // A pause during a start is no result for "Did not play last time".
  startOutcome.cancel();
  const el = getActiveEl();
  if (el === elements?.video || (!el && currentItem && expectsPicture(currentItem))) {
    playSession.userPaused = true;
    hlsStartupBuffer?.abort();
  }
  if (isComputerItem(currentItem)) {
    playSession.userPaused = true;
    clearComputerVideoStart();
  }
  if (el && !playbackProblem && !el.paused && !el.ended) {
    // Already sounding, even while a reconnect attempt is still settling its
    // play(): end the episode but keep that stream, just paused, so Play
    // resumes it. The play() this pause interrupts is not a failure.
    if (playSession.token === playToken) playSession.userPaused = true;
    cancelReconnect({ keepAttempt: true });
    hideBrokenState();
    // The status may still read "Reconnecting..." if `playing` has not yet
    // rewritten it; show the station's normal line again.
    if (currentItem) setMetaText(currentItem);
    el.pause();
    if (el === elements.video) syncVideoClearance();
    return true;
  }
  if (!stopReconnecting()) el?.pause();
  if (el === elements?.video) syncVideoClearance();
  syncPlaybackUi('pause-requested');
  return true;
}

/** True when this rejection is only the user's pause interrupting this
 *  session's first play(); any other start failure is still reported. */
function pausedDuringStart(error, token) {
  return error?.name === 'AbortError'
    && playSession.token === token && playSession.userPaused === true;
}

/** Stop a waiting or running reconnect (sleep timer, user pause). */
function stopReconnecting() {
  // Also drop a failure queued just before this stop, even with no episode yet.
  reconnectEpoch++;
  if (!liveResume.active) return false;
  const interrupted = liveResume.waiting || liveResume.inFlight;
  cancelReconnect();
  if (interrupted && currentItem) {
    showBrokenState(RECONNECT_STOPPED_TEXT, { showNext: true, retry: true });
  }
  return interrupted;
}

/** One attempt: exactly what pressing Play on the broken item does. */
async function runReconnectAttempt() {
  const item = reconnectItem;
  if (!item || currentItem?.id !== item.id) return 'stop';
  const directStreamUrl = playSession.directStreamUrl;
  try {
    await startPlayback(item, directStreamUrl ? { directStreamUrl } : {});
  } catch (error) {
    if (error?.code === 'CONTENT_RATING_BLOCKED') {
      stop();
      return 'stop';
    }
    return 'retry';
  }
  if (playSession.stopReason) {
    // A full relay or a blocked play() will not clear by retrying.
    reconnectItem = null;
    reconnectStatus = '';
    syncBrokenNextVisibility();
    return 'stop';
  }
  const el = getActiveEl();
  return el && !playbackProblem && !el.paused && !el.ended ? 'ok' : 'retry';
}

/** Invalidate an attempt that is still running, so a late finish cannot start
 *  playback after a cancel or a timeout. */
function abandonStreamAttempt() {
  playToken++;
  clearAudioStarts();
  cancelPendingResolution('Stream attempt abandoned');
  releaseRelay(0);
  invalidatePlaybackOwnership();
  destroyHls();
  destroyDash();
  destroyMp3Mse();
  if (!elements) return;
  resetVideoTracks();
  clearMedia(elements.audio);
  clearMedia(elements.video);
  activePlaybackRelayed = false;
}

function abandonReconnectAttempt() {
  abandonStreamAttempt();
  // The retry status still needs a dock after the timed-out attempt is gone.
  if (!elements.video.hidden && expectsPicture(currentItem)) $('app')?.classList.add('video-switching');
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
  playSession.lastTime = Number.isFinite(time) ? time : 0;
  playSession.lastSampleAt = Date.now();
}

/** Credit only forward, unseeked playhead movement after `playing`, judged
 *  against the wall-clock time since the previous sample, so throttled
 *  timeupdate events (a minimised window) still count. */
function notePlaybackProgress(el) {
  if (playSession.lastTime == null || playSession.seeking || el.paused || el.ended) return;
  const reconnecting = reconnectingCurrentItem();
  const videoFacts = el === elements.video && hasPicture(el);
  if (playSession.played && !reconnecting && !hlsInstance && !videoFacts) return;
  const time = Number(el.currentTime);
  if (!Number.isFinite(time)) return;
  const sampledAt = Date.now();
  const step = time - playSession.lastTime;
  const elapsed = Math.max(0, sampledAt - playSession.lastSampleAt) / 1000;
  playSession.lastTime = time;
  playSession.lastSampleAt = sampledAt;
  if (step <= 0 || step > elapsed + PROGRESS_SLACK_SECONDS) return;
  if (reconnecting) liveResume.noteProgress(step * 1000);
  if (videoFacts && streamAddressesCurrent()) {
    const rendition = dashSession ? dashSession.videoRepresentation() : playSession.hlsLevel;
    playedStreamNote.videoProgress(currentItem?.id, playSession.candidate?.url, el, activeStreamKind(),
      rendition, Math.min(step, elapsed) * 1000);
  } else if (hlsInstance && !videoFacts) playedStreamNote.progress(step * 1000);
  if (playSession.played) return;
  playSession.progressed += step;
  // Listed and Auto: it began; the start watch's confirm window runs.
  startWatch.moved(playToken);
  if (playSession.progressed >= 1) {
    playSession.played = true;
    startWatch.end();
    if (el === elements.video) maybeRevealVideoVeil();
    if (streamAddressesCurrent()) {
      // It plays: forget an earlier failure and remember the stream facts.
      startOutcome.played(currentItem?.id);
      playedStreamNote.played(currentItem?.id);
      if (playSession.addresses?.ordered && !partPlayback) {
        rememberPlayedStationAddress(currentItem, playSession.candidate?.url);
      }
    }
  }
}

function noteSeeking(el, seeking) {
  playSession.seeking = seeking;
  if (seeking) stallWatchdog.stop();
  // A seek's jump is never progress: continue counting from where it landed.
  if (!seeking && playSession.lastTime != null) startProgressSample(el);
  // Watch again from where it landed: a stream frozen there sends no further
  // timeupdate or playing. A no-op unless the usual conditions hold.
  if (!seeking && !computerPlayback) watchForStall();
}

function noteDuration(el) {
  const duration = Number(el.duration);
  if (Number.isNaN(duration)) return;
  playSession.duration = duration;
  // A plain live stream has no length while it plays. When its connection
  // closes, the element reports the time played as the length just before
  // `ended`; the start stays known as unbounded so that end is still a drop.
  if (duration === Number.POSITIVE_INFINITY) playSession.unbounded = true;
  playSession.lengthGrowth = trackLengthGrowth(playSession.lengthGrowth, duration, Date.now());
}

function noteStartFailure(error, token) {
  if (error?.name !== 'NotAllowedError' || playSession.token !== token) return;
  // Autoplay policy: never loop on play(); end any episode with the normal message.
  playSession.stopReason = 'NotAllowedError';
  reconnectStatus = '';
  syncBrokenNextVisibility();
}

async function attemptMediaPlay(el, { allowAutoplayRetry = true } = {}) {
  const attempt = ++playAttemptToken;
  const generation = playback.generation;
  pendingPlay = { element: el, attempt, generation };
  audioEngine.updateIdle();
  try {
    // The running path reaches play() synchronously, including gapless handoffs.
    if (audioEngine.isAttached(el) && !audioEngine.isRunning()) {
      const ready = await audioEngine.resume();
      if (attempt !== playAttemptToken || !playback.owns(el, generation)) return false;
      if (!ready) {
        const message = 'Equalizer audio could not resume. Press Play to retry.';
        if (computerPlayback?.hls) failComputerPlayback(message, { countFailure: false });
        else showBrokenState(message, { showNext: false });
        return false;
      }
    }
    try {
      await el.play();
    } catch (error) {
      const videoStart = el === elements.video && (!computerPlayback || !computerPlayback.started);
      if (!allowAutoplayRetry || error?.name !== 'NotAllowedError' || !videoStart
          || playSession.videoAutoplayRetried || playSession.userPaused || attempt !== playAttemptToken
          || !playback.owns(el, generation)) throw error;
      playSession.videoAutoplayRetried = true;
      await el.play();
    }
    return true;
  } finally {
    if (pendingPlay?.attempt === attempt) pendingPlay = null;
    audioEngine.updateIdle();
  }
}

function unbindMediaEvents(el) {
  const bindings = mediaEventBindings.get(el);
  if (!bindings) return;
  for (const [name, handler] of bindings) el.removeEventListener(name, handler);
  mediaEventBindings.delete(el);
}

function selectPart(parts, index, position, epoch) {
  partPlayback = {
    parts, index, position, epoch, seekPending: position > 0,
    started: false, finished: false, savedAt: -Infinity,
  };
}

function remembersPart(item, parts) {
  return parts.length > 1 || item.source === 'librivox';
}

function rememberCurrentPosition(el = getActiveEl(), { force = true } = {}) {
  const local = computerPlayback;
  if (local) {
    if (local.started && !local.seekPending && !local.finished && !playbackProblem && el && !el.ended
        && (force || !el.paused)) local.resume.save(el, force, computerAdvanced(local, el));
    return;
  }
  const part = partPlayback;
  if (!part?.started || part.seekPending || part.finished || playbackProblem || !el
      || !remembersPart(currentItem, part.parts)) return;
  const seconds = el.currentTime;
  if (!Number.isFinite(seconds) || seconds < 0) return;
  part.position = seconds;
  const now = Date.now();
  if (!force && now - part.savedAt < 15_000) return;
  part.savedAt = now;
  rememberPartResume(currentItem.id, part.parts[part.index].key, seconds, part.epoch);
}

function sleepAllowsPlayback() {
  const deadline = getState().sleepTimer.until;
  return !playSession.sleepExpired && (deadline == null || Date.now() < deadline);
}

function canAdvanceAfterTrack() {
  return !pendingComputerStart && sleepAllowsPlayback();
}

function finishPart(el) {
  const part = partPlayback;
  if (!part || part.finished || !el.ended || !part.started) return;
  part.finished = true;
  const index = part.index + 1;
  const next = part.parts[index];
  if (remembersPart(currentItem, part.parts)) {
    rememberPartResume(currentItem.id, next?.key, 0, part.epoch);
  }
  if (next && canAdvanceAfterTrack()) {
    playItem(currentItem, { parts: part.parts, index, epoch: part.epoch }).catch(() => {});
  } else if (!next && canAdvanceAfterTrack()) {
    emit('media-ended', { item: currentItem });
  }
}

function syncShuffleControl() {
  const button = elements?.shuffle;
  if (!button) return;
  button.hidden = !isComputerItem(currentItem) || Boolean(partPlayback)
    || currentItem._extra?.computer?.kind === 'Audiobook' || computerQueueState()?.bookKey != null;
  const on = !button.hidden && isComputerShuffle();
  const scope = on ? describeComputerShuffleScope() : { kind: '', label: '', shortLabel: '' };
  const scopeKind = scope.kind || '';
  const pillLabel = on
    ? (scope.kind === 'favorites' ? 'Favs' : scope.shortLabel)
    : '';
  const title = button.hidden ? 'Shuffle' : computerShuffleTitle();
  if (button.getAttribute('aria-pressed') !== String(on)) {
    button.setAttribute('aria-pressed', String(on));
  }
  if (button.getAttribute('data-shuffle-scope') !== scopeKind) {
    button.setAttribute('data-shuffle-scope', scopeKind);
  }
  if (pillLabel) {
    if (button.getAttribute('data-shuffle-scope-label') !== pillLabel) {
      button.setAttribute('data-shuffle-scope-label', pillLabel);
    }
  } else if (button.hasAttribute('data-shuffle-scope-label')) {
    button.removeAttribute('data-shuffle-scope-label');
  }
  if (button.title !== title) button.title = title;
  if (button.getAttribute('aria-label') !== title) button.setAttribute('aria-label', title);
}

function syncPartControls() {
  syncShuffleControl();
  const local = isComputerItem(currentItem);
  const selection = local ? computerQueueState() : partPlayback;
  const count = selection?.parts?.length ?? selection?.entries?.length ?? 0;
  const multi = count > 1;
  const localQueue = local && multi;
  const chapters = local ? currentItem._extra?.computer?.chapters : null;
  const active = local ? getActiveEl() : null;
  const mpvOn = local && isMpvPlaybackActive();
  const mpvPosition = mpvOn ? getMpvScrubPosition() ?? getMpvSnapshot()?.position : null;
  const position = mpvOn ? mpvPosition : active?.__seeking ? Number(elements.seek.value)
    : active && !active.error ? computerPosition(active) : null;
  const steps = chapters?.length && Number.isFinite(position) && chapterSteps(chapters, position);
  const chapterControls = Boolean(steps && !multi);
  const show = multi || chapterControls;
  if (displayedChapters !== chapters || chapterIndex !== (steps?.index ?? -1)) {
    displayedChapters = chapters;
    chapterIndex = steps?.index ?? -1;
    if (local && showsItemLine()) setMetaText(currentItem);
  }
  if (elements.previousPartSlot) elements.previousPartSlot.hidden = !show;
  if (elements.nextPartSlot) elements.nextPartSlot.hidden = !show;
  if (elements.previousPart) {
    elements.previousPart.hidden = !show;
    const cueRestart = mpvOn
      ? Number.isFinite(mpvPosition) && mpvPosition - (currentItem?._extra?.computer?.cueStart ?? 0) > 3
      : (active && computerPosition(active) - (currentItem?._extra?.computer?.cueStart ?? 0) > 3 && !active.error);
    const previousDisabled = chapterControls
      ? (mpvOn ? steps.previous == null : active?.error || steps.previous == null)
      : !multi || (selection.index === 0 && !cueRestart);
    if (elements.previousPart.disabled !== Boolean(previousDisabled)) elements.previousPart.disabled = Boolean(previousDisabled);
    elements.nextPart.hidden = !show;
    elements.nextPart.disabled = chapterControls
      ? Boolean((!mpvOn && active?.error) || steps.next == null)
      : !multi || selection.index === count - 1;
    const suffix = chapterControls ? ' chapter' : localQueue ? '' : ' part';
    if (elements.previousPart.title !== `Previous${suffix}`) {
      for (const [button, label] of [[elements.previousPart, 'Previous'], [elements.nextPart, 'Next']]) {
        button.title = label + suffix;
        button.setAttribute('aria-label', button.title);
      }
    }
  }
  if (elements.resumeActions) {
    const wasHidden = elements.resumeActions.hidden;
    elements.resumeActions.hidden = !pendingPartResume;
    if (pendingPartResume) {
      elements.resumePart.textContent = pendingPartResume.label;
      if (wasHidden) elements.resumePart.focus?.();
    }
  }
}

function rememberPlayingItem() {
  if (playSession.recentRecorded || !currentItem) return;
  playSession.recentRecorded = true;
  // Store the parent, never the chapter-specific relay/download copy.
  const { addresses } = playSession;
  if (partPlayback || hasPartsSource(currentItem) || !addresses
      || (!addresses.ordered && !currentItem._extra?.backupStreamUrls?.length)) {
    recordRecentPlay(currentItem);
    return;
  }
  // Keep the order used at connection time even if the favorite is removed.
  const { main, backups } = addresses;
  const item = { ...currentItem, _extra: { ...currentItem._extra, backupStreamUrls: backups } };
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

function bindMediaEvents(el, generation, onHlsReady) {
  unbindMediaEvents(el);
  const owned = (handler) => (event) => {
    if (playback.owns(el, generation)) handler(event);
  };
  const onTimeUpdate = owned(() => {
    if (el === elements.video && playSession.videoReattaching) return;
    const wasRecovering = hlsRecoverySession?.isRecovering;
    if (playSession.videoPlaying && !el.paused && !el.seeking) hlsRecoverySession?.noteProgress(el.currentTime);
    if (!computerPlayback) {
      if (el !== elements.video || playSession.videoPlaying) {
        notePlaybackProgress(el);
        watchForStall();
      }
    } else if (updateComputerProgress(computerPlayback, el)) {
      handleComputerMediaError(el, null, { noFrames: true }).catch(() => {});
      return;
    }
    if (!seekScrubs && noteComputerCueBoundary(el)) return;
    // A same-file CUE transition can seek without another playing event.
    if (!playSession.recentRecorded && computerPlayback?.started && !computerPlayback.finished
        && currentItem?._extra?.computer?.cueStart != null && !el.paused && !el.seeking && !el.ended && !el.error
        && el.currentTime > computerPlayback.resumeOrigin) rememberPlayingItem();
    if (wasRecovering && !hlsRecoverySession?.isRecovering && el === elements.video) maybeRevealVideoVeil();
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
    if (!el.paused && !el.ended) hlsRecoverySession?.noteStalled();
    syncPlaybackUi('stalled');
  });
  // `waiting` means playback really stopped for lack of data. `stalled` alone
  // only means fetching paused while buffered media may keep playing, so it
  // does not count as an interruption of a reconnected stream.
  const onWaiting = owned(() => {
    if (finishComputerBufferedEnd(el)) return;
    if (!el.paused && !el.ended) hlsRecoverySession?.noteStalled();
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
    hlsRecoverySession?.notePlaying();
    if (playSession.lastTime == null) startProgressSample(el);
    noteDuration(el);
    if (reconnectingCurrentItem()) reconnectStatus = '';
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
    hlsRecoverySession?.notePaused();
    syncPlaybackUi('pause');
  };
  const onPaused = owned(() => {
    // Detaching a MediaSource can emit pause during recovery.
    const started = playSession.videoPlayRequested || playSession.videoPlaying;
    if (playSession.videoReattaching
        || (hlsRecoverySession?.isRecovering && !started && !playSession.userPaused)) return;
    if (el === elements.video && !el.ended) {
      playSession.videoPlayRequested = false;
      playSession.videoPlaying = false;
      if (started && el.paused && !el.error && !playbackProblem) {
        playSession.userPaused = true;
        startWatch.end();
        hlsStartupBuffer?.abort();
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
      if (pendingPlay?.element !== el || formatError) {
        handleComputerMediaError(el).catch(() => {});
      }
      return;
    }
    // The play() promise is the authoritative result while an attempt is
    // pending. Some streams emit an interim error while negotiating a redirect
    // or codec; pausing here aborts an attempt that may otherwise succeed.
    if (hlsRecoverySession?.isRecovering) return;
    if ((el.error || pendingPlay?.element !== el) && el === elements.video) {
      if (dashSession?.recoverFixed()) return;
      if (hlsVideoQuality && !hlsInstance.autoLevelEnabled && !playSession.userPaused) {
        hlsVideoQuality.resumeAuto();
        hlsRecoverySession?.handleFatal({ fatal: true, type: 'mediaError' });
        return;
      }
    }
    if (pendingPlay?.element !== el) failPlayback('Playback error');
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
        hlsInstance?.startLoad(el.currentTime);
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
      if (!playSession.videoReattaching && !hlsRecoverySession?.isRecovering) pausedNow();
    })],
    ['waiting', onWaiting],
    ['stalled', onStalled],
    ['error', onError],
  ];
  for (const [name, handler] of bindings) el.addEventListener(name, handler);
  mediaEventBindings.set(el, bindings);
}

let hlsStartupBuffer = null;

function invalidatePlaybackOwnership() {
  heldScrubEnd = null;
  cancelBarScrub?.();
  hlsStartupBuffer?.abort();
  hlsStartupBuffer = null;
  discardComputerStandby();
  eqSignalMonitorToken++;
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
  if (el === elements?.video && mirroredTrackList) clearFlippedVideoCaptions({ restore: false });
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

async function prepareEqualizer(target, item, relayAvailable) {
  const curve = effectiveEqCurve(item);
  audioEngine.applyCurve(curve);
  if (!relayAvailable) {
    const reason = 'Equalizer unavailable because same-origin media relay failed.';
    audioEngine.setExternalUnavailable(reason);
    if (audioEngine.isAttached(target)) {
      return {
        safe: false,
        reason: 'Playback stopped because direct cross-origin media would be silent through the equalizer.',
      };
    }
    return { safe: true, processed: false };
  }
  audioEngine.clearExternalUnavailable();
  const result = await audioEngine.attachElement(target, { curve, levelledInput: target === elements.audio });
  return { safe: true, ...result };
}

function verifyEqualizerSignal(target, token, generation) {
  if (isComputerItem(currentItem) || !audioEngine.isAttached(target)) return;
  const monitorToken = ++eqSignalMonitorToken;
  const isCurrent = () => monitorToken === eqSignalMonitorToken
    && token === playToken && playback.owns(target, generation);
  audioEngine.verifySignal(target, {
    isCurrent,
  }).then((audible) => {
    if (audible !== false || !isCurrent()) return;
    // A video may legitimately have no audio track; keep its picture playing
    // while exposing the EQ error. Audio/radio silence is a playback failure.
    if (target === elements.audio) {
      showBrokenState('Equalizer received silent audio. Playback stopped to avoid a muted stream.', {
        showNext: false,
      });
    }
  }).catch(() => {});
}

async function resumeEqualizerFromGesture() {
  if (mpvLoadIsLive()) return false;
  const target = getActiveEl();
  if (!target || !currentItem) return audioEngine.resume();
  if (!activePlaybackRelayed) {
    audioEngine.setExternalUnavailable('Equalizer unavailable for direct cross-origin playback.');
    return false;
  }
  const generation = playback.generation;
  const result = await audioEngine.attachElement(target, {
    curve: effectiveEqCurve(currentItem), levelledInput: target === elements.audio,
  });
  if (result.processed && playback.owns(target, generation)) {
    applyComputerLevelling();
    if (!target.paused) verifyEqualizerSignal(target, playToken, generation);
  }
  return result.processed;
}

function attachStream(item, token, options) {
  return duringAudioStart(() => loadStream(item, token, options));
}

async function loadStream(item, token, { relayAvailable = false, dashStart } = {}) {
  const stale = () => token != null && token !== playToken;
  if (stale()) return;
  invalidatePlaybackOwnership();
  playSession.videoPlayRequested = false;
  playSession.videoPlaying = false;
  playSession.videoReattaching = false;
  const kind = item.stream_kind;
  const videoKind = kind === 'video' || kind === 'hls' || kind === 'dash';
  if (videoKind || !cancelVideoFade) {
    destroyHls();
    destroyDash();
  }
  destroyMp3Mse();
  hideBrokenState();
  const target = videoKind ? elements.video : elements.audio;
  const inactive = videoKind ? elements.audio : elements.video;
  if (videoKind || !cancelVideoFade) clearMedia(inactive);
  if (!videoKind) {
    reserveSubtitleSlot?.(false);
    releaseVideoClearance();
    showVideo(false, {
      onHidden: () => {
        if (getActiveEl() !== elements.video) {
          destroyHls();
          destroyDash();
          clearMedia(elements.video);
        }
      },
    });
  }
  // Explicit anonymous mode keeps MediaElementAudioSourceNode origin-clean for
  // HLS/MSE and redirected media served by our same-origin relay. Remove it for
  // the direct-playback fallback, whose upstream may not publish CORS headers.
  if (relayAvailable) {
    target.crossOrigin = 'anonymous';
    target.setAttribute('crossorigin', 'anonymous');
  } else {
    target.removeAttribute('crossorigin');
    target.crossOrigin = null;
  }
  activePlaybackRelayed = relayAvailable;
  const generation = playback.activate(target);
  const publicHls = kind === 'hls' && !computerPlayback;
  let hlsStartupAttempted = false;
  let hlsAutoResumeCount = 0;
  function resumeBufferedHls() {
    if (!publicHls || !playback.owns(target, generation) || playSession.videoReattaching
        || !(target.readyState >= 2)) return;
    if (playSession.userPaused) {
      syncVideoClearance();
      return;
    }
    if (!hlsStartupAttempted || hlsAutoResumeCount >= 2 || !target.paused || target.ended
        || playbackProblem || pendingPlay || playSession.stopReason === 'NotAllowedError') return;
    hlsAutoResumeCount++;
    attemptMediaPlay(target, { allowAutoplayRetry: false }).catch(error => {
      if (playback.owns(target, generation)) noteStartFailure(error, token);
    });
  }
  bindMediaEvents(target, generation, publicHls ? resumeBufferedHls : null);
  syncPlayerSilence();
  const eqPreparation = await prepareEqualizer(target, currentItem || item, relayAvailable);
  if (stale() || !playback.owns(target, generation)) return;
  if (!eqPreparation.safe) {
    if (computerPlayback) {
      if ($('app')?.classList.contains('video-switching')) showVideo(false);
      failComputerPlayback(eqPreparation.reason, { countFailure: false });
      return;
    }
    showBrokenState(eqPreparation.reason, { showNext: false });
    // The app's equalizer, not the station: no result.
    startOutcome.cancel(item.id);
    return;
  }
  applyComputerLevelling(computerPlayback?.loudnessEntry, { immediate: true });
  let playbackStarted = false;
  if (videoKind) {
    watchComputerVideoStart(computerPlayback);
    if (computerPlayback && playSession.videoStarting) setMetaText(currentItem);
    showVideo(expectsPicture(item) || hasPicture(elements.video));
    syncPlaybackUi('video-start');
    if (computerPlayback?.hls) {
      const owns = () => !stale() && playback.owns(target, generation);
      try {
        if (!await attachComputerHls(item.stream_url, target, owns) || !owns()) return;
      } catch {
        if (owns()) failComputerPlayback('Video conversion playback is unavailable.');
        return;
      }
    } else if (kind === 'hls') {
      const HlsLib = await hlsLoader();
      if (stale() || !playback.owns(target, generation)) return;
      const engine = selectHlsPlaybackEngine({
        hlsSupported: Boolean(HlsLib?.isSupported?.()),
        nativeSupport: elements.video.canPlayType('application/vnd.apple.mpegurl'),
      });
      if (engine === 'hlsjs') {
          const instance = new HlsLib(hlsPlaybackConfig());
          const qualitySource = createHlsVideoQuality(instance);
          hlsVideoQuality = qualitySource;
          hlsInstance = instance;
          videoQuality?.setSource(qualitySource);
          let detachedForRecovery = false;
          let recoveredDuringDetach = false;
          const coverMediaReattach = () => {
            if (playSession.videoReattaching) return;
            recoveredDuringDetach = false;
            playSession.videoReattaching = true;
            playSession.videoPlayRequested = false;
            playSession.videoPlaying = false;
            hlsAutoResumeCount = 0;
            clearFlippedVideoCaptions({ restore: false });
            veilVideoReattach(currentItem || item);
          };
          instance.on(HlsLib.Events.MEDIA_DETACHING, () => {
            if (!playback.owns(target, generation)) return;
            // hls.js can re-attach on its own after a SourceBuffer error.
            coverMediaReattach();
            detachedForRecovery = true;
          });
          instance.on(HlsLib.Events.MEDIA_ATTACHED, () => {
            if (!playback.owns(target, generation) || !detachedForRecovery) return;
            detachedForRecovery = false;
            playSession.videoReattaching = false;
            if (!recoveredDuringDetach) return;
            // onRecovered ran while detached: resume now that media is back.
            recoveredDuringDetach = false;
            if (playSession.userPaused) {
              syncVideoClearance();
              return;
            }
            hlsStartupAttempted = true;
            resumeBufferedHls();
          });
          hlsRecoverySession = createHlsRecoveryController({
            hls: instance,
            errorTypes: HlsLib.ErrorTypes,
            owns: () => hlsInstance === instance && playback.owns(target, generation),
            getCurrentTime: () => target.currentTime,
            onRecovering: (message, { media = false } = {}) => {
              if (currentItem) setTitleLine(shownTitle(currentItem) || 'Live stream');
              setSourceLine(message, { status: true });
              // recoverMediaError re-attaches the MediaSource; a network
              // recovery keeps the frozen frame, so it needs no veil.
              if (media) coverMediaReattach();
              else if (hlsRecoverySession?.isRecovering) videoVeil.cancelReveal();
            },
            onRecovered: () => {
              if (detachedForRecovery) {
                // Wait for MEDIA_ATTACHED before resuming.
                recoveredDuringDetach = true;
                return;
              }
              // In-place recovery (no detach/attach): lift the veil now.
              playSession.videoReattaching = false;
              if (playSession.userPaused) {
                hlsRecoverySession?.notePaused();
                syncVideoClearance();
                return;
              }
              hlsStartupAttempted = true;
              resumeBufferedHls();
            },
            selectLowerRendition: qualitySource.lower,
            fallBackToAuto: () => videoQuality?.fallBack(qualitySource),
            onTerminal: (message) => failPlayback(message, { showNext: true }),
          });
          instance.on(HlsLib.Events.LEVEL_LOADED, (_evt, data) => {
            if (!playback.owns(target, generation) || playSession.token !== token) return;
            if (typeof data?.details?.live === 'boolean') {
              playSession.hlsLive = data.details.live;
              syncPlaybackUi('hls-delivery');
            }
          });
          instance.on(HlsLib.Events.FRAG_BUFFERED, (_evt, { frag }) => {
            if (frag.type === 'main' && playback.owns(target, generation)) {
              qualitySource.fragmentReady(frag.level);
            }
            resumeBufferedHls();
          });
          instance.on(HlsLib.Events.LEVEL_SWITCHED, (_evt, data) => {
            if (stale() || !playback.owns(target, generation) || !streamAddressesCurrent()) return;
            qualitySource.fragmentReady(data.level);
            const level = instance.levels[data.level];
            const videoTrack = playSession.hasVideoTrack ?? expectsPicture(item);
            if (videoTrack && playSession.hlsLevel !== level) playedStreamNote.renditionChanged();
            playSession.hlsLevel = level;
            videoQuality?.rendered(qualitySource, level);
            if (!videoTrack) noteHlsAudio();
          });
          const refreshLevels = () => {
            if (!playback.owns(target, generation)) return;
            videoQuality?.setLevels(qualitySource, instance.levels
              .map((level, index) => videoQualityLevel(level, index)));
          };
          instance.on(HlsLib.Events.MANIFEST_PARSED, () => {
            if (!playback.owns(target, generation)) return;
            refreshLevels();
            instance.startLoad(-1);
            computerTracks?.syncStream();
          });
          instance.on(HlsLib.Events.LEVELS_UPDATED, refreshLevels);
          if (HlsLib.Events.SUBTITLE_TRACKS_UPDATED) {
            instance.on(HlsLib.Events.SUBTITLE_TRACKS_UPDATED, () => {
              if (playback.owns(target, generation)) computerTracks?.syncStream();
            });
          }
          if (HlsLib.Events.SUBTITLE_TRACK_SWITCH) {
            instance.on(HlsLib.Events.SUBTITLE_TRACK_SWITCH, () => {
              if (playback.owns(target, generation)) computerTracks?.syncStream();
            });
          }
          if (HlsLib.Events.SUBTITLE_TRACK_LOADED) {
            instance.on(HlsLib.Events.SUBTITLE_TRACK_LOADED, () => {
              if (playback.owns(target, generation)) computerTracks?.syncStream();
            });
          }
          instance.loadSource(item.stream_url);
          instance.attachMedia(elements.video);
          instance.on(HlsLib.Events.ERROR, (_evt, data) => {
            if (data?.fatal && !playSession.userPaused && playback.owns(target, generation)) {
              qualitySource.resumeAuto();
              hlsRecoverySession?.handleFatal(data);
            }
          });
      } else if (engine === 'native') {
        if (!expectsPicture(item)) noteHlsAudio();
        elements.video.src = item.stream_url;
      } else {
        showBrokenState('HLS playback is unavailable in this browser.', { showNext: false });
        startOutcome.cancel(item.id);
        return;
      }
    } else if (kind === 'dash') {
      try {
        const session = await createDashPlayback(elements.video, item.stream_url, {
          autoplay: false,
          startTime: dashStart,
          quality: videoQuality,
          owns: () => !stale() && playback.owns(target, generation),
          onError: (_error, { retryInAuto = false } = {}) => {
            if (stale() || !playback.owns(target, generation)) return;
            if (!retryInAuto) {
              failPlayback('DASH playback failed.', { showNext: true });
              return;
            }
            const position = dashLiveNow() === false && target.currentTime > 0 ? target.currentTime : undefined;
            queueMicrotask(() => {
              if (stale() || !playback.owns(target, generation)) return;
              playedStreamNote.renditionChanged();
              resetVideoTracks();
              veilVideoReattach(item);
              attachStream(item, token, { relayAvailable, dashStart: position }).catch(() => {
                if (!stale()) failPlayback('DASH playback failed.', { showNext: true });
              });
            });
          },
        });
        if (stale() || !playback.owns(target, generation)) {
          session.destroy();
          return;
        }
        dashSession = session;
        syncPlaybackUi('dash-delivery');
      } catch (error) {
        if (playback.owns(target, generation)) {
          console.warn('dash.js could not start:', error);
          showBrokenState(
            error?.message === 'DASH_MSE_UNAVAILABLE'
              ? 'DASH playback requires Media Source Extensions.'
              : 'DASH playback could not be initialized.',
            { showNext: false },
          );
          // This browser's playback, not the station: no result.
          startOutcome.cancel(item.id);
        }
        return;
      }
    } else {
      elements.video.src = item.stream_url;
      setComputerSourceAttached(true);
    }
    elements.audio.hidden = true;
    if (stale() || !playback.owns(target, generation)) return;
    if (computerPlayback?.kind === 'video') computerTracks?.attach();
    else computerTracks?.attachStream({ hls: hlsInstance, dash: dashSession });
    if (kind === 'hls' && !computerPlayback?.hls && !playSession.userPaused) {
      const bufferWait = new AbortController();
      hlsStartupBuffer = bufferWait;
      syncPlaybackUi('video-buffering');
      await waitForHlsStartupBuffer(target, {
        owns: () => !stale() && playback.owns(target, generation),
        signal: bufferWait.signal,
      });
      if (hlsStartupBuffer === bufferWait) hlsStartupBuffer = null;
      if (stale() || !playback.owns(target, generation)) return;
    }
    if (playSession.userPaused) {
      syncVideoClearance();
      setMediaPriority(false);
      syncPlaybackUi('paused-during-start');
      return;
    }
    // Recovery can already have requested play while the startup cushion filled.
    if (publicHls && hlsStartupAttempted
        && (pendingPlay || !target.paused || playSession.stopReason === 'NotAllowedError')) return;
    hlsStartupAttempted = publicHls;
    try {
      playbackStarted = await attemptMediaPlay(target);
    } catch (e) {
      if (pausedDuringStart(e, token)) {
        syncPlaybackUi('paused-during-start');
      } else if (playback.owns(target, generation)
          && (!hlsRecoverySession?.isRecovering || e?.name === 'NotAllowedError')) {
        if (computerPlayback) return handleComputerMediaError(target, e);
        console.warn('video play() rejected:', e);
        noteStartFailure(e, token);
        if (e?.name === 'NotAllowedError' || !startWatch.failed(token)) {
          showBrokenState('Playback did not start. Press Play to retry.', { showNext: false, retry: true });
          // Autoplay rules are the browser's, not the station's: no result.
          if (e?.name === 'NotAllowedError') startOutcome.cancel(item.id);
          else startOutcome.failed(currentItem?.id, 'stream');
        }
      }
    }
  } else {
    let attachedLiveMp3 = false;
    const tryLiveMp3 = shouldTryLiveMp3Mse({
      url: item.stream_url,
      kind,
      delivery: item.delivery,
      relayAvailable,
      computerPlayback,
      partPlayback,
      codec: playSession.candidate?.codec || item._extra?.codec || '',
    });
    if (tryLiveMp3) {
      const mse = createLiveMp3Mse(elements.audio, item.stream_url, {
        onError: () => {
          if (stale() || !playback.owns(target, generation) || mp3MseSession !== mse) return;
          if (!startWatch.failed(token)) failPlayback('Playback error');
        },
      });
      mp3MseSession = mse;
      attachedLiveMp3 = await mse.start();
      if (stale() || !playback.owns(target, generation)) {
        if (mp3MseSession === mse) destroyMp3Mse();
        else mse.destroy();
        return;
      }
      if (!attachedLiveMp3 && mp3MseSession === mse) {
        destroyMp3Mse();
      }
    }
    if (!attachedLiveMp3) {
      elements.audio.src = item.stream_url;
    }
    setComputerSourceAttached(true);
    if (stale() || !playback.owns(target, generation)) return;
    if ((partPlayback || computerPlayback) && playSession.userPaused) {
      setMediaPriority(false);
      syncPlaybackUi('sleep');
      return;
    }
    try {
      playbackStarted = await attemptMediaPlay(target);
    } catch (e) {
      if (pausedDuringStart(e, token)) {
        syncPlaybackUi('paused-during-start');
      } else if (playback.owns(target, generation)) {
        if (computerPlayback) return handleComputerMediaError(target, e);
        console.warn('audio play() rejected:', e);
        noteStartFailure(e, token);
        if (e?.name === 'NotAllowedError' || !startWatch.failed(token)) {
          showBrokenState('Playback did not start. Press Play to retry.', { showNext: false, retry: true });
          if (e?.name === 'NotAllowedError') startOutcome.cancel(item.id);
          else startOutcome.failed(currentItem?.id, 'stream');
        }
      }
    }
  }

  if (!playbackStarted || stale() || !playback.owns(target, generation)) return;
  verifyEqualizerSignal(target, token, generation);

  // Radio Browser click-tracking: fire-and-forget against the resolved mirror.
  if (item.source === 'radio-browser' && item._extra?.stationuuid) {
    try {
      const mod = await loadAdapter('radio-browser');
      if (typeof mod.clickCountUrl === 'function') {
        const url = await mod.clickCountUrl(item._extra.stationuuid);
        postSilent(url);
      }
    } catch (_e) { /* swallow */ }
  }
}

function playbackAllowed(item) {
  if (isComputerItem(item) && isComputerMediaLocked(getState().settings)) return false;
  return item.__contentHidden !== true && isContentAllowed(item, getState().settings);
}

function computerMpvId(item) {
  const raw = item?._extra?.computer?.id || String(item?.id || '').replace(/^computer:/i, '');
  return /^[0-9a-fA-F]{24}$/.test(raw) ? raw : '';
}

function clampDpr(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 1;
  return Math.max(0.5, Math.min(4, number));
}

// Keyboard shortcuts yield to every open menu. Only a menu over the dock
// needs the native window to yield as well.
function mpvOverlayOpen(stage = null) {
  const doc = globalThis.document;
  let outer;
  function open(selector, floating = false) {
    try {
      const visible = `:is(${selector}):not([hidden], [hidden] *)`;
      const nodes = doc?.querySelectorAll?.(visible) ?? [doc?.querySelector?.(visible)];
      for (const node of nodes) {
        if (!node || node.hidden || node.getClientRects?.().length === 0) continue;
        const style = window.getComputedStyle?.(node);
        if (style?.display === 'none' || style?.visibility === 'collapse'
            || (style?.visibility === 'hidden' && !(stage && node.matches?.('.picture-panel.is-placing')))) continue;
        if (!stage) return true;
        // The EQ backdrop covers the viewport. Its dialog also matches
        // [role=dialog], so measure that box once, from the centered layout.
        if (node.matches?.('.eq-backdrop')) continue;
        if (node.matches?.('.eq-modal')) {
          outer ??= stage.getBoundingClientRect?.();
          const rect = node.getBoundingClientRect();
          const [x, y] = (node.style.translate || '').split(' ').map(parseFloat);
          const centered = { left: rect.left - (x || 0), top: rect.top - (y || 0),
            width: rect.width, height: rect.height };
          const placed = eqPosition(centered, outer, window.innerWidth, window.innerHeight);
          const dx = placed.left - centered.left;
          const dy = placed.top - centered.top;
          const shift = dy ? dx + 'px ' + dy + 'px' : dx ? dx + 'px' : '';
          if (node.style.translate !== shift) node.style.translate = shift;
          if (overlapsDock(node.getBoundingClientRect(), outer)) return true;
          continue;
        }
        if (!floating && (!node.closest?.('.eq-modal') || node.matches?.(':modal, [aria-modal="true"]'))) return true;
        outer ??= stage.getBoundingClientRect?.();
        if (overlapsDock(node.getBoundingClientRect?.(), outer)) return true;
      }
    } catch (_) { /* a selector the document cannot parse is treated as closed */ }
    return false;
  }
  // A native select exposes the control's rect, while its popup can extend
  // across a different part of the screen.
  return open('.eq-backdrop, .eq-modal, .modal-backdrop, dialog[open], [role="dialog"]:not(dialog, [popover], #np-options)')
    || open(':popover-open[aria-modal="true"]') || open('select:open')
    || open('.category-menu, .eq-quick-menu, #np-options, .np-wiki-editor, [role="menu"]:not([popover]), '
      + '.computer-folders[data-floating="true"], .drop-hint, .persistence-notice, .favorite-undo-toast', true)
    || open(':popover-open', true);
}

export function readMpvStageBounds(dock = $('video-dock'), video = elements?.video, mode = getState().mode) {
  const dpr = clampDpr(globalThis.devicePixelRatio);
  const hidden = { left: 0, top: 0, width: 0, height: 0, dpr, visible: false };
  const { innerWidth: viewport_w, innerHeight: viewport_h } = window;
  const full = globalThis.document?.fullscreenElement;
  const fullscreen = Boolean(dock && full === dock);
  const narrowDetail = mode === 'library' && viewport_w > 0 && viewport_w <= 980
    && globalThis.document?.querySelector?.('.library-root.has-detail .detail-panel:not([hidden])');
  repositionEqQuickMenu();
  // A toast, menu or detail pane behind the fullscreen top layer cannot
  // obscure it. Conversely an unrelated fullscreen stage owns the screen.
  const blocked = fullscreen
    ? Boolean(document.querySelector?.('dialog.guided-tour-modal[open]'))
    : mode === 'browser' || mode === 'settings' || Boolean(narrowDetail)
      || Boolean(full && full !== document.documentElement && !full.contains?.(dock))
      || Boolean(dock && mpvOverlayOpen(dock));
  dock?.toggleAttribute?.('data-mpv-blocked', blocked);
  if (blocked || !dock || !video || dock.hidden || video.hidden || (mpvOpening && !mpvOpening.ready)) {
    dock?.toggleAttribute?.('data-mpv-clipped', false);
    return hidden;
  }
  // Skip measurement while the WebView has no viewport. Mode and overlay
  // changes above can still explicitly hide the native panel while minimized.
  if (globalThis.document?.hidden || viewport_w === 0 || viewport_h === 0) {
    dock.toggleAttribute?.('data-mpv-clipped', false);
    return null;
  }
  if (fullscreen) {
    // The HWND fills the client. Layout may still report the previous
    // frame during WebView2 resize, especially at fractional display scales.
    dock.toggleAttribute?.('data-mpv-clipped', false);
    const exit = dock.querySelector?.('.video-fullscreen-btn')?.getBoundingClientRect?.();
    return {
      left: 0, top: 0, width: viewport_w, height: viewport_h, dpr, viewport_w, viewport_h,
      visible: true, corner_radius: 0,
      controls_w: Math.min(viewport_w, exit?.width || 32),
      controls_h: Math.min(viewport_h / 2, exit?.height || 32),
    };
  }
  const style = window.getComputedStyle?.(dock);
  const videoStyle = window.getComputedStyle?.(video);
  if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse'
      || videoStyle?.display === 'none') return hidden;
  // The hidden video tracks the actual picture inside the layout slot.
  const outer = dock.getBoundingClientRect?.();
  const picture = video.getBoundingClientRect?.();
  function clipped() {
    dock.toggleAttribute?.('data-mpv-clipped', true);
    return hidden;
  }
  // CSS layout rounds to fractions of a pixel. Keep native bounds inside
  // both the dock and the visible viewport when their edges differ by rounding.
  const epsilon = 1 / 32;
  const fits = (rect, left, top, right, bottom) => rect.left >= left - epsilon
    && rect.top >= top - epsilon && rect.left + rect.width <= right + epsilon
    && rect.top + rect.height <= bottom + epsilon;
  if (!(outer?.width >= 2 && outer.height >= 2 && picture?.width >= 2 && picture.height >= 2)
      || !fits(outer, 0, 0, viewport_w, viewport_h)) return clipped();
  for (let parent = dock.parentElement; parent; parent = parent.parentElement) {
    const css = window.getComputedStyle?.(parent);
    const clipsX = /^(hidden|clip|auto|scroll)$/.test(css?.overflowX);
    const clipsY = /^(hidden|clip|auto|scroll)$/.test(css?.overflowY);
    if (!clipsX && !clipsY) continue;
    const rect = parent.getBoundingClientRect();
    const x = rect.left + parent.clientLeft;
    const y = rect.top + parent.clientTop;
    if (!fits(outer, clipsX ? x : -Infinity, clipsY ? y : -Infinity,
      clipsX ? x + parent.clientWidth : Infinity, clipsY ? y + parent.clientHeight : Infinity)) return clipped();
  }
  // Keep fractional CSS borders until native edge snapping. The absolutely
  // positioned video normally already fills this box, so never inset it twice.
  const border = side => {
    const fallback = side === 'Top' || side === 'Bottom' ? dock.clientTop : dock.clientLeft;
    return parseFloat(style?.['border' + side + 'Width'] ?? style?.borderWidth ?? fallback) || 0;
  };
  const inset = border('Left');
  const inner = {
    left: outer.left + inset, top: outer.top + border('Top'),
    width: outer.width - inset - border('Right'), height: outer.height - border('Top') - border('Bottom'),
  };
  const stage = picture.width === outer.width && picture.height === outer.height
    && picture.left === outer.left && picture.top === outer.top ? inner : picture;
  const tuner = mode === 'tuner';
  const rail = mode === 'computer' && (dock.dataset?.dockPosition ?? 'bottom-right') === 'bottom-right';
  const dx = inner.width - stage.width;
  const dy = inner.height - stage.height;
  if (!fits(stage, inner.left, inner.top, inner.left + inner.width, inner.top + inner.height)
      || (!tuner && Math.abs(dy) > epsilon) || (!tuner && !rail && Math.abs(dx) > epsilon)
      || Math.abs(stage.left - inner.left - (tuner ? dx / 2 : dx)) > epsilon
      || Math.abs(stage.top - inner.top - dy / 2) > epsilon) return clipped();
  const left = Math.max(0, inner.left, stage.left);
  const top = Math.max(0, inner.top, stage.top);
  const width = Math.min(viewport_w, inner.left + inner.width, stage.left + stage.width) - left;
  const height = Math.min(viewport_h, inner.top + inner.height, stage.top + stage.height) - top;
  if (!(width >= 2 && height >= 2)) return clipped();
  const outerRadius = Math.min(outer.width / 2, outer.height / 2,
    parseFloat(style?.borderTopLeftRadius || style?.borderRadius) || 0);
  const corner_radius = Math.max(0, outerRadius - inset);
  dock.toggleAttribute?.('data-mpv-clipped', false);
  const bounds = { left, top, width, height, dpr, viewport_w, viewport_h, corner_radius, visible: true };
  // The buttons tile one opaque corner, with no dock visible between them.
  const buttons = Array.from(dock.querySelectorAll?.('.video-size-btn, .video-fullscreen-btn, .video-commercial-btn, .video-dock-pos-btn') || [])
    .filter(button => window.getComputedStyle?.(button)?.visibility !== 'hidden')
    .map(button => button.getBoundingClientRect())
    .filter(rect => rect.width > 0 && rect.height > 0)
    .sort((a, b) => b.right - a.right);
  let edge = stage.left + stage.width;
  const buttonHeight = buttons[0]?.height ?? 0;
  for (const rect of buttons) {
    if (Math.abs(rect.right - edge) > epsilon || Math.abs(rect.top - stage.top) > epsilon
        || Math.abs(rect.height - buttonHeight) > epsilon
        || !fits(rect, stage.left, stage.top, stage.left + stage.width, stage.top + stage.height)) return clipped();
    edge = rect.left;
  }
  const corner = buttons.length ? {
    controls_w: left + width - Math.max(left, edge),
    controls_h: Math.min(top + height, stage.top + buttonHeight) - top,
  } : {};
  return { ...bounds, ...corner };
}

function pictureRatio(metadata) {
  const { display_aspect, width, height, rotation } = metadata || {};
  if (Number.isFinite(display_aspect) && display_aspect > 0) return display_aspect;
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0) return null;
  return rotation === 90 || rotation === 270 ? height / width : width / height;
}

function loadingCaption(item) {
  const title = shownTitle(item);
  return title ? `Loading ${title}\u2026` : 'Loading\u2026';
}

let mpvOpening = null;

function cancelMpvOpeningFrame(opening) {
  if (opening.frame != null) window.cancelAnimationFrame?.(opening.frame);
  opening.frame = null;
  opening.present = null;
}

function cancelMpvOpeningWait(opening) {
  clearTimeout(opening.timer);
  cancelMpvOpeningFrame(opening);
}

function cancelMpvOpening() {
  if (mpvOpening) cancelMpvOpeningWait(mpvOpening);
  mpvOpening = null;
}

function showMpvStage(item) {
  const app = $('app');
  cancelMpvOpening();
  cancelVideoFade?.();
  // A switch without catalog dimensions can keep the previous shape under
  // the veil. A fresh dock falls back to the normal 16:9 slot.
  const ratio = pictureRatio(item._extra?.computer);
  mpvOpening = { ready: false, catalogRatio: ratio };
  if (ratio || !app?.classList.contains('has-video')) applyPictureAspect(ratio);
  setVideoClearance();
  app?.classList.add('has-video', 'is-mpv', 'video-switching');
  elements.video.hidden = false;
  videoVeil.showSwitching({ caption: loadingCaption(item), immediate: true });
}

function revealMpvStage() {
  if (!mpvOpening?.ready || !isMpvPlaybackActive()) return;
  cancelMpvOpening();
  $('app')?.classList.remove('video-switching');
  videoVeil.clear();
  syncMpvPlaybackUi();
}

function prepareMpvReveal(opening, ratio) {
  cancelMpvOpeningFrame(opening);
  if (ratio) applyPictureAspect(ratio);
  opening.ratio = ratio;
  const present = () => {
    if (opening !== mpvOpening || opening.present !== present) return;
    opening.ready = true;
    void syncMpvSurface();
  };
  opening.present = present;
  // Let the Computer rail, Tuner slot and player bar observers run before
  // the first visible bounds. The native acknowledgement lifts the veil.
  if (!window.requestAnimationFrame) present();
  else opening.frame = window.requestAnimationFrame(() => {
    if (opening.present === present) opening.frame = window.requestAnimationFrame(present);
  });
}

function syncMpvPicture(snap) {
  const ratio = pictureRatio(snap);
  const opening = mpvOpening;
  if (!opening) {
    if (ratio && snap.video_ready !== false && !snap.eof) applyPictureAspect(ratio);
    return;
  }
  // A hidden HWND can delay output geometry until its first visible
  // bounds. A running clock can break that cycle early.
  const advancing = snap.active && snap.playing && !snap.buffering && snap.position > 0;
  const shape = ratio ?? opening.catalogRatio;
  const legacy = snap.video_ready == null && !snap.buffering && (snap.playing || snap.paused);
  if (snap.eof || !(opening.safety || advancing || (ratio && (snap.video_ready || legacy)))) {
    opening.ready = false;
    cancelMpvOpeningFrame(opening);
    return;
  }
  if (!opening.present || opening.ratio !== shape) {
    opening.ready = false;
    prepareMpvReveal(opening, shape);
  }
}

function hideMpvStage({ keepVideo = false } = {}) {
  mpvLoopbackAvailable = false;
  mpvAudioBridge.release();
  audioSignal.refresh();
  localFlipSeq++;
  cancelMpvOpening();
  const app = $('app');
  app?.classList.remove('is-mpv');
  $('video-dock')?.toggleAttribute?.('data-mpv-clipped', false);
  $('video-dock')?.toggleAttribute?.('data-mpv-blocked', false);
  if (!elements?.video) return;
  cancelBarScrub?.();
  syncBarWaveform(null);
  elements.seek.disabled = true;
  elements.seek.value = '0';
  updateDuration(elements.dur, 0);
  syncSkipAndFlipControls();
  if (!keepVideo) {
    applyPictureAspect(null);
    showVideo(false, { immediate: true });
  }
}

function syncMpvPlaybackUi() {
  const snap = getMpvSnapshot() || {};
  syncMpvPicture(snap);
  const { playing, hasDuration, shown, duration } = applyMpvTransport(elements, bar, snap, {
    opening: Boolean(mpvOpening) && snap.eof !== true,
    scrubbing: isMpvScrubbing(),
    scrubPosition: getMpvScrubPosition(),
  });
  // Adoption can still be buffering. Wait for native transport confirmation.
  if (playing && !snap.error && !snap.buffering) rememberPlayingItem();
  if (!mpvFlipInflight && typeof snap.flip_h === 'boolean' && localVideoFlipped !== snap.flip_h) {
    localVideoFlipped = snap.flip_h;
  }
  syncSkipAndFlipControls();
  const metadata = currentItem?._extra?.computer;
  // The catalog probe may finish after playback starts.
  if (metadata && (!metadata.chapters?.length || metadata.chapters === embeddedChapters)) {
    embeddedChapters = updateComputerChapters(normalizeChapters(snap.chapters, hasDuration ? duration : Infinity));
  }
  // Buffering can drop the playing flag before the next native frame.
  // An outgoing poll must not overwrite a newer selection's opening state.
  const starting = getState().startingVideoId;
  if (!starting || starting === currentItem?.id) syncStartingVideo(snap);
  mpvLoopbackAvailable = snap.loopback_available === true;
  if (playing) browserAudioBridge.release();
  else mpvAudioBridge.release();
  if (getState().isPlaying !== playing) setPlaying(playing);
  syncPlayerSilence();
  audioSignal.refresh();
  setMediaAdvancing(playing);
  syncPartControls();
  syncBarWaveform(hasDuration ? currentItem : null, shown, duration);
  if (!hasDuration) cancelBarScrub?.();
}

function selectMpvItem(item, start) {
  embeddedChapters = null;
  currentItem = item;
  computerPlayback = null;
  computerStartAt = start;
  computerRetryConvert = false;
  playbackProblem = null;
  playSession.userPaused = false;
  setCurrentItem(item);
  setMeta(item);
  reserveTunerVideoSpace();
}

function adoptMpvItem(snapshot) {
  // Allow a bounds write even when MPV has no video output properties. The
  // veil still waits for the host to show the panel, including on restore.
  const opening = mpvOpening;
  opening.timer = setTimeout(() => {
    if (mpvOpening !== opening) return;
    opening.safety = true;
    syncMpvPicture(getMpvSnapshot() || {});
  }, FIRST_FRAME_SAFETY_MS);
  computerTracks?.setMpvTracks(snapshot, {
    onAudio: (id) => { void controlMpvPlayback({ action: 'audio_track', id }); },
    onSubtitle: (id) => { void controlMpvPlayback({ action: 'sub_track', id }); },
  });
  syncMpvPlaybackUi();
}

function silenceHtmlForMpv() {
  localFlipSeq++;
  resetVideoTracks();
  syncHtmlVideoFlip(false);
  claimAudioFocusForNative();
  rememberCurrentPosition();
  setCommercial(false, { immediate: true });
  liveVideoShown = false;
  syncCommercialButton();
  playbackActions++;
  clearPendingComputerStart();
  discardComputerStandby();
  cancelPendingResolution();
  cancelScheduledCheck();
  nowPlaying.stop();
  stallWatchdog.stop();
  cancelReconnect();
  clearComputerVideoStart();
  clearComputerTrackMessage();
  releaseRelay(0);
  releaseComputerSession();
  partPlayback = null;
  pendingPartResume = null;
  computerPlayback = null;
  startOutcome.cancel();
  startWatch.end();
  clearAudioStarts();
  invalidatePlaybackOwnership();
  destroyHls();
  destroyDash();
  if (elements?.audio) clearMedia(elements.audio);
  if (elements?.standby) clearMedia(elements.standby);
  if (elements?.video) clearMedia(elements.video);
}

function needsPinnedVideoEq(item, eq = loadEqState()) {
  const pin = currentComputerPin(item, eq);
  return Boolean(pin && isEqCurveActive(effectiveItemEq(eq, item, false, pin)));
}

function mpvWouldHandle(item) {
  if (!isComputerItem(item) || item?.type !== 'video' || !computerMpvId(item)) return false;
  return embeddedMpvDecision(getState().settings) !== 'no' && !needsPinnedVideoEq(item);
}

async function routeComputerVideoToMpv(item, options, selection) {
  const ready = await decideEmbeddedMpv(getState().settings);
  if (selection !== selectionSequence || !playbackAllowed(item)) return 'handled';
  if (needsPinnedVideoEq(item)) return 'skip';
  const itemId = ready && getState().settings.useMpvForLocalVideo !== false ? computerMpvId(item) : '';
  if (!itemId || !elements) {
    releaseMpvPlayback();
    return 'skip';
  }
  silenceHtmlForMpv();
  const myToken = ++playToken;
  playSession = newPlaySession(myToken);
  setComputerQueue(options.computerQueue || null);
  const reported = Number(item._extra?.computer?.duration);
  const knownDuration = Number.isFinite(reported) && reported > 0 ? reported : undefined;
  const mpvResume = createComputerResume(item, 'video', knownDuration);
  let start = Number(options.startAt);
  if (!Number.isFinite(start) || start < 0) start = mpvResume.startPosition(knownDuration);
  if (!Number.isFinite(start) || start < 0) start = 0;
  const volume = Math.max(0, Math.min(100, Math.round(Number(elements.vol?.value) || 0)));
  const muted = elements.audio?.muted === true;
  selectMpvItem(item, start);
  showMpvStage(item);
  setPictureItem(item);
  if (selection !== selectionSequence || !playbackAllowed(item)) {
    if (selection === selectionSequence) stop();
    return 'handled';
  }
  const flipAtLoad = localVideoFlipped;
  const loading = beginMpvPlayback({
    picture: setPictureItem.picture,
    payload: {
      item_id: itemId,
      ...(flipAtLoad ? { flip_h: true } : {}),
      start,
      paused: false,
      volume,
      muted,
      bounds: { left: 0, top: 0, width: 0, height: 0, visible: false },
    },
    resume: mpvResume,
    still: () => playToken === myToken && selection === selectionSequence && playbackAllowed(item),
    adopt(snapshot) {
      routingComputerSelection = 0;
      // Preserve a toggle made during load before the first transport sync.
      if (flipAtLoad !== localVideoFlipped) applyLocalVideoFlip(localVideoFlipped);
      else if (typeof snapshot?.flip_h === 'boolean') localVideoFlipped = snapshot.flip_h;
      adoptMpvItem(snapshot);
    },
  });
  syncPlaybackUi('mpv-opening');
  const result = await loading;
  if (result === 'started' && selection === selectionSequence && !getMpvSnapshot()?.paused && needsPinnedVideoEq(item)) {
    await switchToPinnedVideo();
  }
  return result === 'fallback' ? 'fallback' : 'handled';
}

// Open a selected Computer file while the previous item still owns playback.
// When a start commits, playToken guards its media work against later switches.
// Choosing a station that's waiting to reconnect tries it in the same episode.
export async function playItem(item, options = {}) {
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

function syncStartingVideo(snap = isMpvPlaybackActive() && getMpvSnapshot()) {
  const video = isComputerItem(currentItem) && currentItem.type === 'video';
  const waiting = snap ? (mpvOpening || snap.buffering) && !snap.paused && !snap.eof : playSession.videoStarting;
  setStartingVideo(video && waiting && !playSession.userPaused && !playbackProblem ? currentItem.id : null);
}

async function playSelection(item, options, selection) {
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
  playbackActions++;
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
    cancelVideoFade?.();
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
    tunerVideoHandled = false;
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
  if (!pictureExpected && localVideoFlipped) applyLocalVideoFlip(false);
  reserveSubtitleSlot?.(!local && (item.type === 'tv' || item.type === 'video'));
  invalidatePlaybackOwnership();
  const fadeOutgoingVideo = !keepVideo && canFadeVideoDock();
  if (fadeOutgoingVideo) {
    try { hlsInstance?.stopLoad?.(); } catch (_) {}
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

  let resolveMessage = '';
  let resolveError = null;
  const needsStream = !directUrl && !addresses.main && item._extra?.needsResolve && !item.stream_url;
  const needsParts = !parts && hasPartsSource(item);
  if (needsStream || needsParts) {
    setTitleLine(shownTitle(item) || 'Loading\u2026');
    setSourceLine(reconnectStatus || 'Resolving stream\u2026', { status: true });
    const controller = new AbortController();
    resolutionController = controller;
    try {
      const mod = await loadAdapter(item.source);
      if (myToken !== playToken || controller.signal.aborted) return;
      if (needsParts) parts = await loadParts(item);
      if (myToken !== playToken || controller.signal.aborted) return;
      if (needsStream && typeof mod.resolveStream === 'function') {
        await mod.resolveStream(item, {
          signal: controller.signal,
          showExplicitContent: getState().settings.showExplicitContent === true,
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && myToken === playToken) {
        console.warn('Lazy resolve failed:', err);
        resolveMessage = resolveFailureMessage(err);
        resolveError = err;
      }
    } finally {
      if (resolutionController === controller) resolutionController = null;
    }
    if (myToken !== playToken) return;
    repairFiniteMediaFields(item);
    persistFavoriteMetadata(item);
    if (!isContentAllowed(item, getState().settings)) {
      stop();
      return;
    }
    if (parts?.length && !partPlayback) {
      const resume = remembersPart(item, parts) ? resumablePart(item, parts, readPartResume(item.id)) : null;
      if (resume) {
        pendingPartResume = { ...resume, parts };
        showVideo(false);
        setMediaPriority(false);
        startOutcome.cancel(item.id);
      } else {
        selectPart(parts, index, position, epoch);
      }
    }
    setMeta(item);
    setCurrentItem(item);
    syncPlaybackUi('resolved');
  }

  if (myToken !== playToken || pendingPartResume) return;
  const relayItem = itemForPart(item, partPlayback);
  if (!relayItem.stream_url && !addresses.ordered && !directUrl) {
    showBrokenState(resolveMessage || 'No stream URL');
    reportUnplayable(item);
    startOutcome.failed(item.id, startFailureKind(resolveError));
    return;
  }
  let playbackItem = item;
  let relayAvailable = false;
  const connectionController = new AbortController();
  resolutionController = connectionController;
  try {
    // Current IPTV catalog entries carry alternates. Older saved favorites do
    // not, so let an adapter refresh its bounded candidates before connecting.
    if (!partPlayback && !directUrl && !addresses.ordered && !Array.isArray(item._extra?.streamCandidates)) {
      try {
        const mod = await loadAdapter(item.source);
        if (myToken !== playToken) return;
        if (typeof mod.refreshStreamCandidates === 'function') {
          await mod.refreshStreamCandidates(item, { signal: connectionController.signal });
        }
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        // The saved URL is still worth one bounded attempt.
      }
      // No relay registration for a station the user already left.
      if (myToken !== playToken) return;
    }
    // Auto (verified): a better entry of this station verified before is
    // offered first; nothing is looked up or checked before a start.
    // A part is a specific file. Station failover must not substitute the
    // parent item's first file if the selected chapter needs a retry.
    const verified = partPlayback || addresses.ordered ? null : verifiedStreamFor(item, getState().settings);
    const preferBest = !partPlayback && bestStreamOn(getState().settings);
    const extraStreams = verified ? [verified] : [];
    const rotating = !directUrl && addresses.ordered && reconnectingCurrentItem();
    const attempted = rotating ? reconnectTried : new Set(skipStreams);
    if (rotating) {
      // After a full pass, the reconnect backoff still governs the next try.
      if (!untriedStreams(item, { addresses, tried: attempted }).length) attempted.clear();
      skipStreams = [...attempted];
    }
    let relay;
    try {
      relay = await connectMediaRelay(relayItem, {
        signal: connectionController.signal, preferBest, extraStreams, skipUrls: skipStreams, addresses,
        onAttempt: addresses.ordered ? (url) => attempted.add(url) : undefined,
        directStreamUrl: directUrl,
        onStatus: directUrl ? undefined : status => {
          if (myToken === playToken) publishStreamStatus({ ...status, sourceNote: streamSourceNote(item, status.url) });
        },
      });
    } catch (firstErr) {
      if (
        !(firstErr instanceof MediaConnectionError)
        || firstErr?.code === MEDIA_REGISTRY_FULL
        || partPlayback
        || addresses.ordered
        || directUrl
        || item._extra?.streamCandidatesRefreshed
      ) {
        throw firstErr;
      }
      const prevUrls = new Set([
        item.stream_url,
        ...(Array.isArray(item._extra?.streamCandidates) ? item._extra.streamCandidates.map((c) => c?.url) : []),
      ].filter(Boolean));
      const mod = await loadAdapter(item.source).catch(() => null);
      if (myToken !== playToken) return;
      if (typeof mod?.refreshStreamCandidates !== 'function') throw firstErr;
      await mod.refreshStreamCandidates(item, {
        signal: connectionController.signal,
        showExplicitContent: getState().settings.showExplicitContent === true,
      });
      if (myToken !== playToken) return;
      const refreshedUrls = [
        item.stream_url,
        ...(Array.isArray(item._extra?.streamCandidates) ? item._extra.streamCandidates.map((c) => c?.url) : []),
      ].filter(Boolean);
      if (!refreshedUrls.some((url) => !prevUrls.has(url))) throw firstErr;
      relay = await connectMediaRelay(itemForPart(item, partPlayback), {
        signal: connectionController.signal, preferBest, extraStreams, skipUrls: skipStreams, addresses,
      });
    }
    if (myToken !== playToken) {
      expireMedia(relay.media_id, 0).catch(() => {});
      return;
    }
    setActiveRelay(relay.media_id);
    // The stream is set up: the start time limit runs from here. It answered
    // only if the relay tested it; otherwise its first data says so.
    startOutcome.streamSetUp(item.id);
    if (relayWasProbed(relay)) startOutcome.answered(item.id);
    playSession.candidate = playedStream(relayItem);
    playbackItem = { ...relayItem, stream_url: relay.relay_url, stream_kind: activeStreamKind() };
    relayAvailable = true;
    verifiedPlaying = !directUrl && afterBestStreamStart(item, verified) ? verified : null;
    persistFavoriteMetadata(item);
    setMeta(item);
    setCurrentItem(item, playSession.candidate);
    emit('media-relay', { available: true, mediaId: relay.media_id });
    // Auto (verified): a new playback session. The background check of this
    // station is planned at its first `playing` (onPlaying), so its wait
    // counts time with sound, not time spent connecting.
    cancelScheduledCheck();
    // Listed and Auto: should this stream connect but not play, the streams
    // not tried yet get their turn (start-failover.js). Not inside a
    // reconnect, which has its own rules.
    if (!directUrl) {
      if (!partPlayback && (addresses.ordered || preferBest) && !reconnectingCurrentItem() && streamAddressesCurrent()) {
        const tried = addresses.ordered ? attempted : [...skipStreams, playSession.candidate?.url].filter(Boolean);
        if (untriedStreams(item, { addresses, extraStreams, tried }).length) startWatch.arm(myToken, item, tried, addresses.ordered ? BACKUP_START_FAILOVER_MS : undefined);
      }
    }
  } catch (error) {
    // Remote media is never attached directly. Besides enforcing the network
    // boundary, this keeps Web Audio/EQ behavior identical for every source.
    if (myToken !== playToken) return;
    console.warn('Same-origin media relay unavailable; playback was not attached:', error);
    emit('media-relay', { available: false, error });
    if (myToken === playToken) {
      const registryFull = error?.code === MEDIA_REGISTRY_FULL;
      if (registryFull) {
        // Retrying cannot help until the app restarts; end any reconnect episode.
        playSession.stopReason = MEDIA_REGISTRY_FULL;
        reconnectStatus = '';
      }
      const message = registryFull
        ? MEDIA_REGISTRY_FULL_MESSAGE
        // Only when no stream of this start failed for another reason first.
        : (skipStreams.length ? '' : hostLookupFailureMessage(error, item)) || (error instanceof MediaConnectionError
          ? 'No working stream endpoint answered for this channel. Press Play to retry.'
          : 'Secure media relay unavailable. Press Play on the item to retry.');
      showBrokenState(message, {
        showNext: false,
        // Media was already torn down; Play stays in the bar and starts the
        // item again, as the message says (playFromUser).
        retry: true,
      });
      reportUnplayable(item);
      // Every stream failed (a full relay is the app's limit, not the station's).
      startOutcome.failed(item.id, registryFull ? 'app' : startFailureKind(error));
    }
    return;
  } finally {
    if (resolutionController === connectionController) resolutionController = null;
  }
  await attachStream(playbackItem, myToken, { relayAvailable });
}

async function playActive() {
  const el = getActiveEl();
  if (!el) return false;
  const generation = playback.generation;
  // HLS/MSE streams attach via MediaSource so el.src may be empty even when active.
  const hasSource = !!el.src || !!hlsInstance || !!dashSession || !!mp3MseSession;
  if (!hasSource) return false;
  setMediaPriority(true);
  if (activePlaybackRelayed && !audioEngine.isAttached(el)) {
    await resumeEqualizerFromGesture();
  }
  if (!playback.owns(el, generation)) return false;
  applyComputerLevelling();
  watchComputerVideoStart(computerPlayback);
  try {
    if (!await attemptMediaPlay(el)) return false;
    if (playback.owns(el, generation)) {
      hideBrokenState();
      if (currentItem) setMetaText(currentItem);
      syncPlaybackUi('play-resolved');
      if (audioEngine.isAttached(el)) {
        verifyEqualizerSignal(el, playToken, playback.generation);
      }
    }
    return true;
  } catch (error) {
    if (playback.owns(el, generation)) {
      if (computerPlayback) {
        if (!pausedDuringStart(error, playToken)) await handleComputerMediaError(el, error);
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
    if (needsPinnedVideoEq(currentItem)) {
      await switchToPinnedVideo();
      return true;
    }
    playSession.sleepExpired = false;
    claimAudioFocusForNative();
    playbackActions++;
    playSession.userPaused = false;
    const token = playToken;
    await controlMpvPlayback({ action: 'play' });
    if (token !== playToken || !isMpvPlaybackActive()) return false;
    syncMpvPlaybackUi();
    return true;
  }
  if (isBrowserLeadingBar()) {
    await toggleBrowserPlay(true);
    return true;
  }
  claimAudioFocusForNative();
  playbackActions++;
  if (currentItem && playSession.pausedBeforeLoad) {
    const item = currentItem;
    if (!isContentAllowed(item, getState().settings)) {
      stop();
      return false;
    }
    const part = partPlayback;
    await playItem(item, part ? {
      parts: part.parts, index: part.index, position: part.position, epoch: part.epoch,
    } : isComputerItem(item) ? {
      computerQueue: computerQueueState(), startAt: computerStartAt, convertComputer: computerRetryConvert,
    } : { directStreamUrl: playSession.directStreamUrl });
    const active = getActiveEl();
    return currentItem === item && (isMpvPlaybackActive() || Boolean(active && !playbackProblem && !active.paused));
  }
  // A start on its way: let it finish (the first press is being answered).
  if ((startsInFlight > 0 && !canRestartComputerSession()) || pendingPartResume
      || (isComputerItem(currentItem) && resolutionController && !computerPlayback?.audioChange)) return false;
  if (currentItem && !isContentAllowed(currentItem, getState().settings)) {
    stop();
    return false;
  }
  const local = isComputerItem(currentItem);
  if (currentItem && !local && !streamAddressesCurrent()) {
    await playItem(currentItem);
    const target = getActiveEl();
    return Boolean(target && !playbackProblem && !target.paused);
  }
  // Waiting to reconnect: try now, inside the same episode (one at a time).
  if (reconnectPending()) {
    await liveResume.attemptNow();
    const target = getActiveEl();
    return Boolean(target && !playbackProblem && !target.paused);
  }
  // A media element that has entered an error state cannot reliably recover
  // from another play() call. Re-register the endpoint and rebuild HLS/DASH so
  // the visible Play-to-retry promise is real.
  if (playbackProblem && currentItem) {
    const retryItem = currentItem;
    const part = partPlayback;
    const direct = playSession.directStreamUrl;
    if (local && !computerOpenRetryable) resetComputerTrackFailures();
    await playItem(retryItem, part ? {
      parts: part.parts, index: part.index, position: part.position, epoch: part.epoch,
    } : local ? {
      computerQueue: computerQueueState(), startAt: computerStartAt,
      convertComputer: computerRetryConvert, keepComputerTracks: true,
    } : direct ? { directStreamUrl: direct } : {});
    const retryTarget = getActiveEl();
    return Boolean(retryTarget && !playbackProblem && !retryTarget.paused);
  }
  // Nothing left to resume: the stream ended (a live stream whose connection
  // closed without a reconnect), the element is in an error state, or its
  // media was torn down. play() on that does nothing useful, so the item
  // starts afresh with a new connection, as after Stop.
  const active = getActiveEl();
  if (partPlayback?.finished && partPlayback.parts[partPlayback.index + 1]) {
    const { parts, index, epoch } = partPlayback;
    await playItem(currentItem, { parts, index: index + 1, epoch });
    return Boolean(getActiveEl() && !playbackProblem && !getActiveEl().paused);
  }
  if (currentItem && (!active || active.ended || active.error
      || (computerPlayback?.finished && (computerPlayback.hls || currentItem._extra?.computer?.cueStart != null))
      || (!active.src && !hlsInstance && !dashSession && !mp3MseSession))) {
    const freshItem = currentItem;
    const direct = playSession.directStreamUrl;
    await playItem(freshItem, local ? {
      computerQueue: computerQueueState(), startAt: computerPlayback?.finished ? (currentItem._extra?.computer?.cueStart ?? 0) : computerStartAt,
      convertComputer: computerPlayback?.hls && computerRetryConvert, keepComputerTracks: true,
    } : direct ? { directStreamUrl: direct } : {});
    const freshTarget = getActiveEl();
    return Boolean(freshTarget && !playbackProblem && !freshTarget.paused);
  }
  if (!active) return false;
  playSession.sleepExpired = false;
  if (local || active === elements.video) playSession.userPaused = false;
  if (finishComputerBufferedEnd(active)) return false;
  if (!local || active !== elements.video) return duringAudioStart(playActive);
  const selection = selectionSequence;
  setStartingVideo(currentItem.id);
  try {
    return await duringAudioStart(playActive);
  } finally {
    if (selection === selectionSequence) syncStartingVideo();
  }
}

export async function togglePlay() {
  if (isMpvPlaybackActive()) {
    const snap = getMpvSnapshot();
    const playing = snap?.playing === true && snap?.paused !== true && snap?.eof !== true;
    if (mpvOpening || playing || snap?.buffering === true) return pauseFromUser();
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
  if (canPauseVideoBuffer()) return pauseFromUser();
  // Sounding means Pause, also while a reconnect attempt is still settling.
  if (!playing || (currentItem && !isContentAllowed(currentItem, getState().settings))) {
    return playFromUser();
  }
  // A user pause ends any reconnect episode.
  return pauseFromUser();
}

export function stop() {
  cancelReconnect();
  startWatch.end();
  selectionSequence++;
  setStartingVideo(null);
  releaseMpvPlayback();
  if (streamFailoverStatus()) publishStreamStatus(null);
  clearComputerVideoStart();
  clearPendingComputerStart();
  playbackActions++;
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
    try { hlsInstance?.stopLoad?.(); } catch (_) {}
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
  browserSeeking = false;
  syncIdleOrBrowserBar();
  syncPlaybackUi('stop');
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
    if (el.dataset?.preFadeVol) { el.dataset.preFadeVol = String(v * commercialDuck); continue; }
    if (commercialDuck !== 1) { el.volume = v * commercialDuck; continue; }
    // An element already at this level (the video whose own control was just
    // moved) is left as it is: no write back, no rounding drift, no loop.
    if (clampVolume(Number(el.volume) * 100) !== level) el.volume = v;
  }
  elements.vol.value = String(level);
  saveVolume(v * 100);
  if (isMpvPlaybackActive()) void controlMpvPlayback({ action: 'volume', value: level });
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
  if (!fading && (commercialOn || commercialDuck !== 1)) {
    const saved = userVolume();
    if (Math.abs(Number(el.volume) - saved * commercialDuck) < 1e-4) {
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
  const ducked = commercialOn ? ` (commercial -${COMMERCIAL_PERCENT}%)` : '';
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
    elements.volReadout.classList?.toggle('is-commercial-ducked', commercialOn);
  }
  if (elements.volControl) elements.volControl.title = `Volume ${text}${ducked}`;
  syncPlayerSilence();
}

export function getPlaybackActionCount() { return playbackActions; }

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
    : loudnessScheduled ? 'On (Night schedule)' : 'On';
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

let unbindShuffleClick = null;
let unsubscribeShuffle = null;

function bindControls() {
  for (const button of [elements.play, elements.mute, elements.previousPart, elements.nextPart, elements.flip,
    elements.fullscreenFlip, elements.skipBack, elements.skipForward]) {
    button?.addEventListener('keydown', suppressTransportRepeat);
  }
  elements.skipBack?.addEventListener('click', () => { skipPlaybackBy(-10); });
  elements.skipForward?.addEventListener('click', () => { skipPlaybackBy(10); });
  elements.flip?.addEventListener('click', () => { toggleVideoFlip(); });
  elements.fullscreenFlip?.addEventListener('click', () => { toggleVideoFlip(); });
  unbindShuffleClick?.();
  unbindShuffleClick = null;
  if (elements.shuffle) {
    const shuffleBtn = elements.shuffle;
    const onShuffleClick = () => { if (!shuffleBtn.hidden) cycleComputerShuffle(); };
    shuffleBtn.addEventListener('click', onShuffleClick);
    unbindShuffleClick = () => shuffleBtn.removeEventListener('click', onShuffleClick);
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
    if (isComputerItem(currentItem) && isMpvPlaybackActive()) {
      const button = offset < 0 ? elements.previousPart : elements.nextPart;
      if (button?.disabled) return;
      const position = Number(getMpvSnapshot()?.position) || 0;
      if ((computerQueueState()?.entries.length ?? 0) < 2) {
        const chapters = currentItem._extra?.computer?.chapters;
        if (!chapters?.length) return;
        const steps = chapterSteps(chapters, position);
        const target = offset < 0 ? steps.previous : steps.next;
        if (target != null) {
          void seekMpvPlayback(target, { immediate: true });
        }
        return;
      }
      const start = currentItem._extra?.computer?.cueStart ?? 0;
      if (offset < 0 && position - start > 3) {
        void seekMpvPlayback(start, { immediate: true });
        return;
      }
      moveComputerQueue(offset)?.catch(() => {});
      return;
    }
    if (isComputerItem(currentItem)) {
      const button = offset < 0 ? elements.previousPart : elements.nextPart;
      if (button?.disabled) return;
      const el = getActiveEl();
      if ((computerQueueState()?.entries.length ?? 0) < 2) {
        const chapters = currentItem._extra?.computer?.chapters;
        if (!chapters?.length || !el || el.error) return;
        const steps = chapterSteps(chapters, computerPosition(el));
        const position = offset < 0 ? steps.previous : steps.next;
        if (position != null) {
          seekFromControls(el, position);
          rememberCurrentPosition(el);
          syncPartControls();
        }
        return;
      }
      const start = currentItem._extra?.computer?.cueStart ?? 0;
      if (offset < 0 && el && computerPosition(el) - start > 3 && !el.error) {
        seekFromControls(el, start);
        rememberCurrentPosition(el);
        syncPartControls();
      } else moveComputerQueue(offset)?.catch(() => {});
      return;
    }
    const part = partPlayback;
    if (part) playItem(currentItem, { parts: part.parts, index: part.index + offset }).catch(() => {});
  }
  function chooseResume(resume) {
    const offer = pendingPartResume;
    if (!offer) return;
    const { parts, index, position } = offer;
    playItem(currentItem, { parts, index: resume ? index : 0, position: resume ? position : 0 }).catch(() => {});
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
  unbindDurationToggle?.();
  unbindDurationToggle = bindDurationToggle(elements.dur, () => syncPlaybackUi('duration-toggle'));
  cancelBarScrub?.();
  playerWaveform?.destroy();
  playerWaveform = createPlayerWaveform({ canvas: elements.waveform, seek: elements.seek });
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
    seekArrowKey(event, el && !computerPlayback?.finished ? computerPosition(el) : undefined);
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
      el, itemId: currentItem?.id, generation: playback.generation, target, committed, mpv, id,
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
      && currentItem?.id === scrub.itemId && playback.generation === scrub.generation && !el.error);
    if (canCommit && scrub.target !== scrub.committed) {
      seekFromControls(el, scrub.target);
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
    if (typeof playerWaveform?.pointerTarget === 'function') {
      target = playerWaveform.pointerTarget(e, total, force);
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
    playerWaveform?.setState({ enabled: true, position: target, total });
    if (force) {
      startBarScrub(el, { committed: target, target, id: e.pointerId });
      seekFromControls(el, target);
      if (!barScrub) return false;
    }
    if (barScrub) barScrub.target = target;
    if (currentItem?._extra?.computer?.chapters?.length) syncPartControls();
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
      browserSeeking = true;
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
      playerWaveform?.setState({ enabled: true, position: target, total });
    }
    if (currentItem?._extra?.computer?.chapters?.length) syncPartControls();
    if (dragging) {
      // A slider drag previews; the release makes the one real seek.
      barScrub.target = target;
      return;
    }
    seekFromControls(el, target);
  });
  const releaseWaveformPointer = () => {
    const id = waveformPointerId;
    waveformPointerId = null;
    playerWaveform?.endPointer?.();
    try {
      if (id !== null && elements.seek.hasPointerCapture?.(id)) elements.seek.releasePointerCapture?.(id);
    } catch {}
  };
  const finishSeek = (e) => {
    const el = getActiveEl();
    if (!barScrub && waveformPointerId === null && !browserSeeking && !el?.__seeking) return;
    const id = waveformPointerId ?? barScrub?.id;
    if (id != null && e?.pointerId != null && e.pointerId !== id) return;
    if (id != null && e?.type === 'change') return;
    if (waveformPointerId !== null && e?.type === 'pointerup' && Number.isFinite(e.clientX)) seekWaveformPointer(e);
    // A real waveform discards a lost drag, while the canvas-less slider
    // still commits its last input on capture loss.
    const cancelled = e?.type === 'pointercancel' || e?.type === 'blur'
      || (e?.type === 'lostpointercapture' && (barScrub?.mpv || playerWaveform?.pointerTarget));
    finishBarScrub(!cancelled);
    releaseWaveformPointer();
    if (browserSeeking) {
      browserSeeking = false;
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
  cancelBarScrub = () => {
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
    playerWaveform?.refreshTheme();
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

export function initPlayer({ loadHls = loadHlsIfNeeded } = {}) {
  hlsLoader = loadHls;
  bindElements();
  reserveSubtitleSlot?.(false);
  reserveSubtitleSlot = streamSubtitleSlot($('player-subtitles'), $('player-subtitles-menu'));
  computerTracks = bindComputerTracks(elements.video, $, {
    isMirrored: track => mirroredCueTracks.has(track) && track.mode === 'hidden',
    chooseAudio: (index) => chooseComputerAudio(index).catch(() => {}),
    showMessage: (message) => showComputerPlayMessage(message, { transient: true }),
  });
  bindControls();
  waveformBookKey = waveformFileId = null;
  unsubscribeWaveformBookmarks?.();
  unsubscribeWaveformBookmarks = onBookBookmarksChange(bookKey => {
    if (waveformBookKey && (!bookKey || bookKey === waveformBookKey)) syncWaveformBookmarks(currentItem, true);
  });
  unsubscribeShuffle?.();
  unsubscribeShuffle = onComputerShuffleChange(syncShuffleControl);
  bindMediaSession();
  bindVideoSizeButton();
  bindVideoDock();
  bindMpvPlayback({
    stageRect: () => readMpvStageBounds(),
    onSurfaceShown: revealMpvStage,
    awaitingSurface: () => mpvOpening?.ready,
    overlayOpen: mpvOverlayOpen,
    toggleFullscreen: () => dockFullscreen?.toggle?.(),
    togglePlay: () => { togglePlay().catch(() => {}); },
    hideStage: hideMpvStage,
    clearTracks: () => computerTracks?.clearMpvTracks?.(),
    syncTransport: () => { if (elements) syncMpvPlaybackUi(); },
    syncScrub: (target) => {
      const total = Number(elements.seek.max);
      elements.seek.value = String(target);
      setClockText(elements.time, fmtTime(target));
      updateDuration(elements.dur, total, target);
      playerWaveform?.setState({ enabled: true, position: target, total });
      if (currentItem?._extra?.computer?.chapters?.length) syncPartControls();
    },
    syncTracks: (status) => computerTracks?.setMpvTracks?.(status, {
      onAudio: (id) => { void controlMpvPlayback({ action: 'audio_track', id }); },
      onSubtitle: (id) => { void controlMpvPlayback({ action: 'sub_track', id }); },
    }),
    onDisconnect: (status) => {
      const item = currentItem;
      const options = { computerQueue: computerQueueState(), startAt: getMpvSnapshot()?.position, skipMpv: true };
      const paused = getMpvSnapshot()?.paused === true;
      stop();
      if (item && !paused && status.item_id) void playItem(item, options).catch(() => {});
    },
    onEof: () => {
      if (mpvOpening) {
        cancelMpvOpeningWait(mpvOpening);
        mpvOpening.ready = false;
        void syncMpvSurface();
      }
      if (!canAdvanceAfterTrack()) { stop(); return; }
      const advanced = moveComputerQueue(1, { automatic: true });
      if (advanced == null) { stop(); return; }
      const selection = selectionSequence;
      void advanced.catch(() => { if (selection === selectionSequence) stop(); });
    },
  });
  videoQuality = createVideoQuality(elements.video, () => setPictureItem.renderQuality?.());
  setPictureItem = bindPicturePanel(elements.video, $, videoQuality, updateMpvPicture, syncMpvSurface);
  bindVideoPicture();
  document.addEventListener('visibilitychange', () => {
    if (computerPlayback?.checkVideo) computerPlayback.videoTime = getActiveEl()?.currentTime;
  });
  restoreBarVisibility();
  syncIdleOrBrowserBar();
  syncPlaybackUi('init');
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
  // Keep the player-bar star in sync if a Library card toggles favorites
  // for the currently-playing item.
  subscribe('favorites-change', () => {
    syncFavButton();
    applyCurrentEq();
    // A favorite renamed (or the name taken back) while it plays.
    if (currentItem && elements?.title) {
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
    discardComputerStandby();
    if (computerPlayback) computerPlayback.standbyAttempted = false;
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
      if (currentItem && bar?.classList.contains('is-browser-playing')) setMeta(currentItem);
    } else if (isBrowserPlayingAudio()) {
      syncIdleOrBrowserBar();
    }
    audioSignal.refresh();
  });
  bindBrowserState();
  // ...and only while it can be heard: muting or volume 0 rests it.
  for (const el of [elements.audio, elements.standby, elements.video].filter(Boolean)) {
    el?.addEventListener?.('volumechange', () => {
      // The video's own controls can update the saved volume and mute.
      adoptElementVolume(el);
      syncPlayerSilence();
      audioSignal.refresh();
    });
  }
  subscribe('content-policy-change', ({ current, currentItem: changedItem } = {}) => {
    if (current !== true && changedItem?.id === currentItem?.id
        && !isContentAllowed(currentItem, false)) stop();
  });
  // The sleep timer pauses the media itself; it must also stop reconnecting.
  subscribe('part-resume-cleared', () => { if (pendingPartResume) stop(); });
  subscribe('mpv-removed', () => { if (mpvLoadIsLive()) stop(); });
  subscribe(COMPUTER_LOCK_EVENT, ({ locked } = {}) => {
    if (!locked) return;
    if (isComputerItem(currentItem)) stop();
    // A pending MPV decision can still belong to a different selection.
    if (getState().startingVideoId?.startsWith?.('computer:')) {
      selectionSequence++;
      setStartingVideo(null);
      if (mpvLoadIsLive()) releaseMpvPlayback();
    }
  });
  subscribe('sleep-fired', () => {
    if (isMpvPlaybackActive()) void controlMpvPlayback({ action: 'pause' });
    clearPendingComputerStart();
    discardComputerStandby();
    if (ownsBrowserBar() || isBrowserPlayingAudio()) {
      stopBrowserFromBar();
    }
    if (currentItem) playbackActions++;
    if (isComputerItem(currentItem)) {
      cancelComputerAdvance();
      playSession.sleepExpired = true;
      playSession.userPaused = true;
    } else if (partPlayback || hasPartsSource(currentItem)) playSession.sleepExpired = true;
    if (startsInFlight > 0 && playSession.sleepExpired) {
      playSession.userPaused = true;
      startOutcome.cancel(currentItem?.id);
    }
    stopReconnecting();
  });
  subscribe('station-streams-change', (id) => {
    startOutcome.invalidate(id);
    if (currentItem?.id !== id) return;
    reconnectTried = new Set();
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
      applyComputerLevelling();
      syncLoudnessRequests();
    }
    if (isComputerItem(currentItem) && showsItemLine()) setMetaText(currentItem);
  });
  // Station pictures listed, refreshed or failed: redraw the bar's picture.
  onStationImagesChange(syncPlayerStationImage);
  watchLoudness(() => getState().settings, (fn) => subscribe('settings-change', fn),
    ({ enabled, scheduled }) => {
      loudnessScheduled = scheduled;
      audioEngine.setLoudnessEnabled(enabled);
      emit('loudness-change', enabled);
    });
  bindPageLifecycle();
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
    clearPendingComputerStart();
    discardComputerStandby();
    rememberCurrentPosition();
    loudnessRequests.retain();
    if (isComputerItem(currentItem) && !computerPlayback) stop();
    if (isComputerItem(currentItem)) {
      clearComputerVideoStart();
      playToken++;
      clearAudioStarts();
      cancelPendingResolution('Page hidden');
    }
    const local = computerPlayback;
    if (local && (local.mediaToken || local.hlsToken || local.seekPending)) {
      const el = getActiveEl();
      const position = el ? computerPosition(el) : local.refreshPosition;
      completeComputerSeek(local);
      local.hidden = true;
      computerStartAt = position ?? undefined;
      clearComputerSource(el ?? elements.video, { release: true });
      setMediaPriority(false);
      setMetaText(currentItem);
    }
    // A page kept in the back/forward cache can keep its remote relay.
    if (event?.persisted) return;
    const relayId = activeRelayId;
    cancelReconnect();
    if (!relayId) return;
    // Best effort. The id stays remembered, so the next page start releases
    // it again if this request is lost with the page.
    expireMedia(relayId, 0, { keepalive: true }).catch(() => {});
    relayMemory.remember(relayId);
  });
}

// ---- The split player modules -------------------------------------------
// player-ui.js, player-browser-sync.js and player-computer.js. Each is a
// factory made here, once per instance of this module, so a fresh import of
// player.js (the tests do that) gets fresh state. They never import this
// file: what they need from it comes in below, and `shared` gives them the
// playback state this file owns. A module made before another one reaches
// it through a small arrow, called only once everything is made.
const shared = {
  get currentItem() { return currentItem; },
  set currentItem(value) { currentItem = value; },
  get playbackProblem() { return playbackProblem; },
  get reconnectStatus() { return reconnectStatus; },
  get pendingPartResume() { return pendingPartResume; },
  get pendingComputerStart() { return pendingComputerStart; },
  set pendingComputerStart(value) { pendingComputerStart = value; },
  get playSession() { return playSession; },
  get chapterIndex() { return displayedChapters === currentItem?._extra?.computer?.chapters ? chapterIndex : -1; },
  get computerPlayback() { return computerPlayback; },
  set computerPlayback(value) { computerPlayback = value; },
  get verifiedPlaying() { return verifiedPlaying; },
  get partPlayback() { return partPlayback; },
  get computerTracks() { return computerTracks; },
  get computerRetryConvert() { return computerRetryConvert; },
  set computerRetryConvert(value) { computerRetryConvert = value; },
  get hlsInstance() { return hlsInstance; },
  set hlsInstance(value) { hlsInstance = value; },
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
};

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
  applyBarVisibility, clearComputerTrackMessage, invalidateArtwork, onSongChange,
  refreshSongMetadata, resetComputerArtwork, restoreBarVisibility, setArtInitials, setMeta,
  setMetaText, setSourceLine, setTitleLine, shownTitle, showsItemLine, syncComputerMediaSession,
  syncFavButton,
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
  activeBarFavoriteItem, bindBrowserState, browserAudioBridge, claimAudioFocusForNative,
  ownsBrowserBar, stopBrowserFromBar, syncIdleOrBrowserBar, syncMuteButtonForBrowser,
} = browserSync;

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
  applyComputerLevelling, attachComputerFile, attachComputerHls, canRestartComputerSession,
  chooseComputerAudio, clearComputerAudioPoster, clearComputerSource, clearComputerVideoStart,
  clearPendingComputerStart, completeComputerSeek, computerAdvanced, computerDuration,
  computerPosition, discardComputerStandby, failComputerPlayback, finishComputerBufferedEnd,
  finishComputerTrack, forgetComputerStandby, handleComputerMediaError, hasComputerStandby,
  loudnessRequests, markMissingComputerFile, noteComputerCueBoundary, noteComputerHlsFrame, noteComputerHlsSeek,
  prepareComputerStandby, protectComputerStart, readyComputerStandby, releaseComputerAnswer,
  releaseComputerSession, requestPendingComputerStart, seekComputerPosition, seekFromControls,
  setComputerSourceAttached, showPendingComputerHint, startComputerMedia, syncLoudnessRequests,
  updateComputerProgress, watchComputerVideoStart,
} = computer;

function bindElements() {
  const dom = ui.bindElements();
  ({ bar, elements } = dom);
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
    embeddedChapters = null;
    updateComputerChapters(catalogChapters);
  } else {
    const snap = getMpvSnapshot();
    const duration = snap?.duration > 0 ? snap.duration : Infinity;
    embeddedChapters = updateComputerChapters(normalizeChapters(snap?.chapters, duration));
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
