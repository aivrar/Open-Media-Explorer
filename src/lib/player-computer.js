/**
 * Playback of the user's own files (the Computer tab): opening a file and
 * its session, gapless standby of the next track, audio track changes,
 * converted (HLS) seeking, loudness levelling, and the pending start that
 * keeps the current file playing while the next one is prepared. Made once
 * per player.js instance (createPlayerComputer), so no state is shared
 * between instances. It never imports player.js; what it needs comes in
 * through `ctx`, and `ctx.shared` reads and writes the playback state
 * that player.js owns.
 */

import { getState, setCurrentItem, emit, persistFavoriteMetadata } from './state.js';
import { isMpvPlaybackActive } from './mpv-playback.js';
import { isComputerItem, rekeyComputerItem } from './item-model.js';
import {
  computerHlsToken, computerMediaToken, keepComputerMedia, measureComputerLoudness, openComputerMedia,
  releaseComputerHls, releaseComputerMedia,
} from './computer-client.js';
import { isAudiobook } from './computer-catalog.js';
import {
  computerLevelling, createLoudnessRequests, hasTrackGain, isComputerMusic, levellingMode,
  LEVELLING_RAMP_SECONDS, loudnessFields, sameLoudnessFile,
} from './computer-levelling.js';
import { computerLibrary } from './computer-library.js';
import {
  computerTrackFileKey, loadComputerTrackPrefs, preferredComputerAudio, rekeyComputerTrackFile,
  rememberComputerTracks,
} from './computer-track-prefs.js';
import {
  computerOpenMessage, computerQueueState, computerTrackFailed, resetComputerTrackFailures,
  createComputerResume, isComputerFormatError, moveComputerQueue, computerHlsConfig, computerHlsErrorMessage,
  isComputerFolderRefusal, makeComputerItem, moveComputerQueueEntries, playNextComputerQueueEntry,
  reconcileComputerQueueEntries, advanceComputerCueQueue, playbackEntry,
} from './computer-play.js';
import { cueTimingFields } from './cue-sheet.js';
import { hasPicture } from './video-picture.js';
import { playClock } from './play-clock.js';

export const COMPUTER_CONVERTED_CHANGE = 'computer-converted-change';
export const COMPUTER_LEVELLING_CHANGE = 'computer-levelling-change';
export const COMPUTER_PREPARING_MS = 400;

// Only promote a recent buffer, within the server's 120-second standby lease.
const STANDBY_MAX_AGE_MS = 60_000;

function sameComputerDisplay(current, next) {
  if (current.title !== next.title || current.description !== next.description || current.year !== next.year) return false;
  const a = current._extra?.computer || {};
  const b = next._extra?.computer || {};
  for (const field of ['artist', 'album_artist', 'album', 'genre', 'theme', 'duration', 'format', 'formatDetails', 'bitrate', 'hasCover', 'noPicture',
    'folder', 'rel', 'unreadable', 'coverKey', 'artVer', 'episodeTitle', 'showKey', 'bookKey', 'kind', 'size', 'mtime']) {
    if (a[field] !== b[field]) return false;
  }
  return true;
}

function computerBufferedRangeEnd(ranges, position) {
  for (let i = 0; i < (ranges?.length ?? 0); i++) {
    if (position >= ranges.start(i) && position < ranges.end(i)) return ranges.end(i);
  }
}

function computerPlaylistToken(media) {
  return media?.hls === true ? computerHlsToken(media.url) : null;
}

function computerTokens(media) {
  return { hlsToken: computerPlaylistToken(media), mediaToken: computerMediaToken(media?.url), releaseDrop: media?.release };
}

function releaseComputerTokens({ hlsToken, mediaToken, releaseDrop }, keep) {
  if (releaseDrop !== keep?.releaseDrop) releaseDrop?.();
  if (hlsToken && hlsToken !== keep?.hlsToken) releaseComputerHls(hlsToken).catch(() => {});
  if (mediaToken && mediaToken !== keep?.mediaToken) releaseComputerMedia(mediaToken).catch(() => {});
}

export function createPlayerComputer(ctx) {
  const {
    shared, clearMedia, setMetaText, setArtInitials, setPlayerArtwork, syncComputerMediaSession,
    canAdvanceAfterTrack, hasSeekableLength, audioEngine, getActiveEl, setMediaPriority,
    hideBrokenState, syncPlaybackUi, setSourceLine, playItem, showsItemLine, sleepAllowsPlayback,
    clearComputerTrackMessage, rememberCurrentPosition, cancelPendingResolution,
    invalidatePlaybackOwnership, destroyHls, showVideo, showBrokenState, showComputerPlayMessage,
    duringAudioStart, setVideoClearance, setMeta, syncPartControls, playback, bindMediaEvents,
    attemptMediaPlay, pausedDuringStart, attachStream, playbackAllowed, shownTitle,
  } = ctx;
  // The player bar and its elements (player-ui.js bindElements).
  let bar = null;
  let elements = null;

  function useElements(dom) {
    ({ bar, elements } = dom);
  }

  let computerStandby = null;
  let initialComputerOpen = null;
  let standbyOpening = false;
  let restoreComputerAudioPoster = null;
  let levellingDetails = null;

  const loudnessRequests = createLoudnessRequests({
    measure: measureComputerLoudness,
    onResult(file, fields) {
      computerLibrary.acceptLoudness(file, fields);
      const entry = shared.computerPlayback?.loudnessEntry;
      if (!entry || !sameLoudnessFile(entry, file) || hasTrackGain(entry)) return;
      shared.computerPlayback.loudnessEntry = { ...entry, ...fields };
      Object.assign(shared.currentItem._extra.computer, fields);
      applyComputerLevelling();
    },
  });

  function computerAdvanced(local, el) {
    return local.advanced || (local.started && !el.seeking && !shared.playSession.seeking && el.currentTime > local.resumeOrigin);
  }

  function discardComputerStandby() {
    const slot = computerStandby;
    if (!slot) return;
    computerStandby = null;
    slot.controller.abort();
    slot.unbind?.();
    if (slot.src) clearMedia(slot.el);
    releaseComputerAnswer(slot.media);
  }

  let lastSyncedComputerArtGen = 0;

  function syncComputerPlaybackLibrary(entriesById, artGeneration = 0) {
    reconcileComputerQueueEntries(entriesById);
    const slot = computerStandby;
    if (slot) {
      const nextStandby = entriesById?.get(slot.entry?.id);
      const standbyChanged = slot.queue.entries[slot.index + 1] !== slot.entry
        || (nextStandby && (nextStandby.size !== slot.entry.size || nextStandby.mtime !== slot.entry.mtime
          || nextStandby.art_ver !== slot.entry.art_ver || nextStandby.error));
      if (standbyChanged) {
        discardComputerStandby();
        if (shared.computerPlayback) shared.computerPlayback.standbyAttempted = false;
      }
    }
    const artBumped = artGeneration !== lastSyncedComputerArtGen;
    lastSyncedComputerArtGen = artGeneration;
    if (!isComputerItem(shared.currentItem)) return;
    const id = shared.currentItem._extra?.computer?.id;
    const latest = id ? entriesById?.get(id) : null;
    let updated = false;
    if (latest) {
      const cue = cueTimingFields(shared.currentItem);
      const hydrated = makeComputerItem(cue ? playbackEntry({ ...latest, ...cue }) : latest);
      if (!sameComputerDisplay(shared.currentItem, hydrated)) {
        const prevComp = shared.currentItem._extra?.computer || {};
        const nextComp = {
          ...hydrated._extra.computer,
          ...(prevComp.starredAt != null && { starredAt: prevComp.starredAt }),
          ...(prevComp.starSequence != null && { starSequence: prevComp.starSequence }),
          ...(prevComp.pendingStar != null && { pendingStar: prevComp.pendingStar }),
        };
        shared.currentItem = {
          ...shared.currentItem,
          ...hydrated,
          id: shared.currentItem.id,
          _extra: { ...shared.currentItem._extra, computer: nextComp },
        };
        persistFavoriteMetadata(cue ? makeComputerItem(latest) : shared.currentItem);
        if (bar && elements?.title) {
          setMetaText(shared.currentItem);
          setArtInitials(shared.currentItem);
        }
        updated = true;
      }
    }
    if (updated || artBumped) {
      if (bar && elements?.art) {
        setPlayerArtwork(shared.currentItem);
        syncComputerMediaSession(shared.currentItem);
      }
      setCurrentItem(shared.currentItem, getState().currentStream);
    }
  }

  function followComputerPlaybackMoves(moves, entriesById) {
    const destinations = moveComputerQueueEntries(moves, entriesById);
    const slot = computerStandby;
    if (slot && slot.queue.entries[slot.index + 1] !== slot.entry) {
      discardComputerStandby();
      if (shared.computerPlayback) shared.computerPlayback.standbyAttempted = false;
    }
    if (!isComputerItem(shared.currentItem)) return;
    const from = shared.currentItem._extra?.computer?.id;
    const to = destinations.get(from);
    if (!to || to === from) return;
    const oldItemId = shared.currentItem.id;
    rekeyComputerItem(shared.currentItem, to);
    const local = shared.computerPlayback;
    if (local) {
      if (local.loudnessEntry) local.loudnessEntry = { ...local.loudnessEntry, id: to };
      local.trackFile = rekeyComputerTrackFile(local.trackFile, to);
      shared.computerTracks?.rekey(to, local.trackFile);
    }
    playClock.rekey(oldItemId, shared.currentItem.id);
    setCurrentItem(shared.currentItem, getState().currentStream);
  }

  function matchesComputerQueue(slot, active) {
    const queue = computerQueueState();
    return queue === slot.queue && queue.index === slot.index && queue.entries[queue.index + 1] === slot.entry
      && !active.loop && queue.bookKey == null;
  }

  async function prepareComputerStandby(active) {
    const local = shared.computerPlayback;
    if (!local?.started || local.finished || local.kind !== 'audio' || !isComputerMusic(shared.currentItem)) return;
    const eligible = canAdvanceAfterTrack() && !active.loop && hasSeekableLength(active.duration)
      && (active.duration < 40 || active.duration - active.currentTime <= 20);
    if (computerStandby && (!eligible || !matchesComputerQueue(computerStandby, active))) {
      discardComputerStandby();
      local.standbyAttempted = false;
    }
    if (!eligible || standbyOpening || active.paused || active.ended || local.standbyAttempted) return;
    const queue = computerQueueState();
    const entry = queue?.entries[queue.index + 1];
    const el = elements.standby;
    if (!el || !entry || entry.kind !== 'audio' || entry.ephemeral || entry.error || isAudiobook(entry) || queue.bookKey != null
        || (entry.source && entry.source !== 'computer') || queue.entries[queue.index]?.id !== shared.currentItem._extra.computer.id
        || entry.cueStart != null || queue.entries[queue.index]?.cueEnd != null) return;
    local.standbyAttempted = true;
    const slot = { el, queue, index: queue.index, entry, controller: new AbortController(), opened: Date.now() };
    computerStandby = slot;
    standbyOpening = true;
    const discard = () => { if (computerStandby === slot) discardComputerStandby(); };
    let preparing;
    try {
      const media = await openComputerMedia(entry.id, {
        signal: slot.controller.signal, standby: true,
        beforeSend() { preparing = setTimeout(discard, COMPUTER_PREPARING_MS); },
      });
      if (computerStandby !== slot) {
        releaseComputerAnswer(media);
        return;
      }
      slot.media = media;
      if (!matchesComputerQueue(slot, active) || !media?.url || media.hls || media.kind !== 'audio'
          || (media.entry && (media.entry.kind !== 'audio' || isAudiobook(media.entry)))
          || (media.mime && el.canPlayType?.(media.mime) === '')) return discard();
      if (audioEngine.isAttached(active)) {
        if (!audioEngine.connectElement(el, true).processed) return discard();
        audioEngine.setLevellingGain(el, computerLevelling(media.entry, getState().settings).gain);
      }
      const ready = () => { slot.canPlayThrough = true; };
      slot.unbind = () => {
        el.removeEventListener('canplaythrough', ready);
        el.removeEventListener('error', discard);
      };
      el.addEventListener('canplaythrough', ready);
      el.addEventListener('error', discard);
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = media.url;
      slot.src = el.src;
    } catch {
      discard();
    } finally {
      clearTimeout(preparing);
      standbyOpening = false;
      const current = getActiveEl();
      if (current && shared.computerPlayback && !shared.computerPlayback.standbyAttempted) prepareComputerStandby(current);
    }
  }

  function readyComputerStandby(active) {
    const slot = computerStandby;
    if (!slot) return;
    const { el } = slot;
    const ready = el.readyState >= 3 && (slot.canPlayThrough || computerBufferedRangeEnd(el.buffered, 0) != null);
    const graphReady = !audioEngine.isAttached(active) || audioEngine.isAttached(el);
    if (active.ended && canAdvanceAfterTrack() && matchesComputerQueue(slot, active) && slot.media && el.src === slot.src && !el.error && graphReady
        && Date.now() - slot.opened < STANDBY_MAX_AGE_MS && ready) {
      return slot;
    }
  }

  function finishComputerTrack(el, prepared) {
    const local = shared.computerPlayback;
    if (local.finished) return;
    local.finished = true;
    const queue = computerQueueState();
    local.resume.clear(computerAdvanced(local, el));
    if (local.hls) {
      completeComputerSeek(local);
      setMediaPriority(false);
      // Both a natural end and the server's 416 end-of-file reply leave the
      // MediaSource attached so the last frame and timeline stay visible.
      if (local.bufferedEnd == null) stopComputerHlsLoad();
      releaseComputerSession();
      if (!el.ended && !el.paused) {
        try { el.pause(); } catch (_e) {}
      }
      hideBrokenState();
      setMetaText(shared.currentItem);
      syncPlaybackUi('computer-end');
    }
    resetComputerTrackFailures();
    if (!prepared) discardComputerStandby();
    if (canAdvanceAfterTrack() && queue?.entries[queue.index + 1]) {
      moveComputerQueue(1, { automatic: true, prepared })?.catch(() => {});
    } else {
      loudnessRequests.retain();
      if (shared.pendingComputerStart) showPendingComputerHint(shared.pendingComputerStart);
      if (canAdvanceAfterTrack()) emit('computer-queue-ended', { queue, item: shared.currentItem });
    }
  }

  function computerDuration(el) {
    const local = shared.computerPlayback;
    return local?.bufferedEnd ?? (local?.hls && !hasSeekableLength(el.duration) ? local.duration : el.duration);
  }

  function computerPosition(el) {
    const local = shared.computerPlayback;
    return (local?.hls && local.refreshPosition != null) ? local.refreshPosition : el.currentTime;
  }

  function clearComputerVideoStart() {
    clearTimeout(shared.playSession.videoStartTimer);
    shared.playSession.videoStartTimer = null;
    shared.playSession.videoStarting = false;
  }

  function watchComputerVideoStart(local) {
    if (local?.kind !== 'video' || local.started || shared.playSession.userPaused || shared.playSession.videoStartTimer != null) return;
    shared.playSession.videoStarting = true;
    shared.playSession.videoAutoplayBlocked = false;
    // Initial conversion can span a server-side encoder fallback plus another
    // fragment request. Seeking an already playing movie has its own deadline.
    shared.playSession.videoStartTimer = setTimeout(() => {
      failComputerPlayback('This file could not be prepared in time.', { retryStart: true });
    }, local.hls ? 100_000 : 30_000);
  }

  function armComputerHlsSeek(local) {
    if (local.seekTimer != null || shared.playSession.videoStarting) return;
    local.seekTimer = setTimeout(() => {
      if (shared.computerPlayback === local) failComputerPlayback('This file could not be prepared in time.');
    }, 45_000);
  }

  function finishComputerBufferedEnd(el, position = el.currentTime) {
    const local = shared.computerPlayback;
    if (local?.bufferedEnd == null || local.finished || shared.playSession.userPaused) return false;
    const end = computerBufferedRangeEnd(el.buffered, position);
    if (end != null && end - position > 0.3) return false;
    finishComputerTrack(el);
    return true;
  }

  function noteComputerHlsSeek(el, position) {
    const local = shared.computerPlayback;
    if (local.finished || local.bufferedEnd != null) return false;
    const buffered = computerBufferedRangeEnd(el.buffered, position) != null;
    if (position !== local.refreshPosition) {
      clearTimeout(local.seekTimer);
      local.seekTimer = null;
    }
    local.seekPending = true;
    local.refreshPosition = position;
    local.preparing = !buffered;
    armComputerHlsSeek(local);
    if (buffered) setMetaText(shared.currentItem);
    else setSourceLine('Preparing...', { status: true });
    return !buffered;
  }

  function seekFromControls(el, position) {
    const local = shared.computerPlayback;
    const cue = shared.currentItem?._extra?.computer;
    if (local && cue?.cueStart != null) {
      position = Math.max(position, cue.cueStart);
      if (!local.hls && (cue.cueEnd == null || position < cue.cueEnd)) local.finished = false;
    }
    if (local?.hls) {
      if (local.finished) {
        playItem(shared.currentItem, {
          computerQueue: computerQueueState(),
          startAt: computerHlsStart(position, computerDuration(el)),
          convertComputer: shared.computerRetryConvert, keepComputerTracks: true,
        }).catch(() => {});
        return;
      }
      if (local.bufferedEnd != null) {
        el.currentTime = Math.min(position, local.bufferedEnd);
        return;
      }
      position = computerHlsStart(position, computerDuration(el));
      noteComputerHlsSeek(el, position);
      if (el.readyState < 1 || !shared.hlsInstance) {
        // Before metadata, let hls.js pick its first fragment at the new target.
        if (shared.hlsInstance) {
          shared.hlsInstance.config.startPosition = position;
          if (shared.hlsInstance.levels?.length) shared.hlsInstance.startLoad(position);
        }
        syncPlaybackUi('computer-seek');
        return;
      }
    }
    el.currentTime = position;
  }

  function noteComputerHlsFrame(el) {
    const local = shared.computerPlayback;
    if (!local?.hls || !local.seekPending || el.seeking || el.readyState < 2
        || Math.abs(el.currentTime - local.refreshPosition) >= 0.5) return;
    completeComputerSeek(local);
    if (local.started) clearComputerVideoStart();
    setMetaText(shared.currentItem);
  }

  function seekComputerPosition(el, canPlay = false) {
    const local = shared.computerPlayback;
    if (local?.hls || !local?.seekPending || local.explicitSeekIssued) return;
    const finite = hasSeekableLength(el.duration);
    const position = local.refreshPosition ?? local.resume.startPosition(el.duration);
    if (position == null) return;
    if (position > 0) {
      if (!finite) {
        const ranges = el.seekable;
        let seekable = false;
        for (let i = 0; i < (ranges?.length ?? 0); i++) {
          if (position >= ranges.start(i) && position <= ranges.end(i)) {
            seekable = true;
            break;
          }
        }
        if (!seekable && (!canPlay || ranges?.length)) return;
      }
      if (!finite || position < el.duration) {
        try { el.currentTime = position; }
        catch (_) { return; }
      } else if (shared.computerStartAt != null) return;
    } else if (shared.computerStartAt != null) {
      if (!finite && !canPlay && !(el.readyState >= 1)) return;
      if (el.currentTime !== 0) {
        try { el.currentTime = 0; }
        catch (_) { return; }
      }
    }
    local.resumeOrigin = el.currentTime;
    local.videoTime = el.currentTime;
    if (shared.computerStartAt != null) {
      if (el.seeking) {
        local.explicitSeekIssued = true;
        return;
      }
      if (Math.abs(el.currentTime - position) >= 0.25) return;
    }
    completeComputerSeek(local);
  }

  function completeComputerSeek(local) {
    clearTimeout(local.seekTimer);
    local.seekTimer = null;
    shared.computerStartAt = undefined;
    local.seekPending = false;
    local.preparing = false;
    local.explicitSeekIssued = false;
    local.refreshPosition = null;
  }

  function updateComputerProgress(local, el) {
    if (!local.started || el.seeking || shared.playSession.seeking) return false;
    if (!local.hls && shared.computerStartAt == null && el.currentTime > 0) local.seekPending = false;
    local.advanced = computerAdvanced(local, el);
    if (!local.checkVideo || typeof el.getVideoPlaybackQuality !== 'function') return false;
    const elapsed = Math.max(0, el.currentTime - (local.videoTime ?? el.currentTime));
    local.videoTime = el.currentTime;
    if (el.paused || document.visibilityState !== 'visible') return false;
    const frames = el.getVideoPlaybackQuality()?.totalVideoFrames;
    if (frames > 0) local.checkVideo = false;
    if (frames !== 0) return false;
    local.noPictureTime += elapsed;
    return local.noPictureTime >= 3;
  }

  function applyComputerLevelling(entry = shared.computerPlayback?.loudnessEntry, { immediate = false } = {}) {
    const target = getActiveEl();
    const attached = target === elements?.audio && audioEngine.isAttached(target);
    const info = computerLevelling(attached ? entry : null, getState().settings);
    if (immediate || info.gain !== (levellingDetails?.gain ?? 1)) {
      const sounding = !immediate && shared.computerPlayback?.started && target && !target.paused && !target.ended;
      audioEngine.setLevellingGain(target, info.gain, { rampSeconds: sounding ? LEVELLING_RAMP_SECONDS : 0 });
    }
    const next = info.text ? info : null;
    const changed = levellingDetails?.text !== next?.text || levellingDetails?.title !== next?.title;
    levellingDetails = next;
    if (changed) {
      if (shared.currentItem && showsItemLine()) setMetaText(shared.currentItem);
      emit(COMPUTER_LEVELLING_CHANGE);
    }
  }

  function syncLoudnessRequests() {
    const entry = shared.computerPlayback?.loudnessEntry;
    const active = getActiveEl();
    if (levellingMode(getState().settings) === 'off' || !entry || !shared.computerPlayback.started
        || shared.computerPlayback.finished || !active || active.ended || active.paused) return loudnessRequests.retain();
    const queue = computerQueueState();
    const queued = queue?.entries[queue.index + 1];
    const next = queued && (computerLibrary.getComputerLibrary().items.find(({ id }) => id === queued.id) ?? queued);
    loudnessRequests.retain(entry.id, next?.id);
    if (!hasTrackGain(entry)) loudnessRequests.request(entry);
    if (next?.kind === 'audio' && !next.ephemeral && !next.error && !isAudiobook(next) && !hasTrackGain(next)) loudnessRequests.request(next);
  }

  function setComputerSourceAttached(attached) {
    if (attached) shared.unattachedComputerStartToken = 0;
    const local = shared.computerPlayback;
    if (!local?.converted || Boolean(local.convertedAttached) === attached) return;
    local.convertedAttached = attached;
    emit(COMPUTER_CONVERTED_CHANGE);
  }

  function releaseComputerSession() {
    if (!shared.computerPlayback) return;
    releaseComputerTokens(shared.computerPlayback);
    shared.computerPlayback.hlsToken = shared.computerPlayback.mediaToken = null;
  }

  function canRestartComputerSession() {
    return (shared.computerPlayback?.hls || shared.computerPlayback?.hidden) && !getActiveEl() && !shared.computerPlayback.seekPending;
  }

  function stopComputerQueueAfterSkip() {
    shared.playSession.navigation = null;
    failComputerPlayback('No readable files left.', { countFailure: false });
  }

  function failComputerPlayback(message, { countFailure = true, retryStart = false, onSelectionRefusal, error } = {}) {
    const local = shared.computerPlayback;
    const videoStart = shared.playSession.videoStarting && !local?.started && !local?.audioChange
      && !shared.playSession.userPaused && sleepAllowsPlayback();
    clearComputerVideoStart();
    if (retryStart && videoStart && !shared.playSession.videoStartRetried) {
      shared.playSession.videoStartRetried = true;
      shared.playSession.videoStarting = true;
      const position = local?.refreshPosition ?? shared.computerStartAt ?? local?.resumeOrigin;
      if (local) {
        completeComputerSeek(local);
        clearComputerSource(elements.video, { release: true, keepFrame: true });
      }
      shared.computerStartAt = position;
      return attachComputerFile(shared.currentItem, shared.playToken, local ? { session: local, position } : null,
        shared.computerRetryConvert, onSelectionRefusal);
    }
    clearComputerAudioPoster();
    clearComputerTrackMessage();
    shared.computerTracks?.detach();
    shared.computerOpenRetryable = !countFailure;
    rememberCurrentPosition();
    if (local?.hls) {
      const retryPosition = local.seekPending ? local.refreshPosition : shared.computerStartAt;
      cancelPendingResolution('Computer playback failed');
      completeComputerSeek(local);
      shared.computerStartAt = retryPosition ?? undefined;
    }
    invalidatePlaybackOwnership();
    destroyHls();
    releaseComputerSession();
    clearMedia(elements.audio);
    clearMedia(elements.video);
    loudnessRequests.retain();
    if (local) local.loudnessEntry = null;
    applyComputerLevelling(null, { immediate: true });
    setComputerSourceAttached(false);
    showVideo(false);
    const navigation = shared.playSession.navigation;
    if (countFailure && navigation && !shared.playSession.userPaused && canAdvanceAfterTrack()) {
      navigation.skipped = true;
      const next = playNextComputerQueueEntry(computerQueueState(), navigation);
      if (next) return next;
      shared.playSession.navigation = null;
      message = 'No readable files left.';
    }
    showBrokenState(message, { showNext: false, retry: true, alert: Boolean(onSelectionRefusal) });
    onSelectionRefusal?.({ message, error, disconnected: isComputerFolderRefusal(error) });
    if (countFailure && !navigation) computerTrackFailed(() => !shared.playSession.userPaused && canAdvanceAfterTrack());
  }

  function failComputerFormat() {
    failComputerPlayback('This format cannot be played yet.');
  }

  function computerMediaFileKey(item, media) {
    const { id } = item._extra.computer;
    return computerTrackFileKey(id, media.entry) || computerTrackFileKey(id, item._extra.computer);
  }

  function releaseComputerAnswer(media, keep = shared.computerPlayback) {
    if (media) releaseComputerTokens(computerTokens(media), keep);
  }

  async function requestComputerMedia(item, { controller, stale, convert, requestedAudio, preferAudio, standby, showPreparing }) {
    let preparing;
    const clearPreparing = () => clearTimeout(preparing);
    controller.signal.addEventListener('abort', clearPreparing, { once: true });
    const request = async (index) => {
      const id = item._extra?.computer?.id;
      let answer;
      try {
        answer = await openComputerMedia(id, {
          signal: controller.signal, convert, audio: index, standby,
          beforeSend() {
            if (stale()) throw new Error('Computer play request superseded');
            if (!showPreparing) return;
            clearPreparing();
            preparing = setTimeout(() => { if (!stale()) showPreparing(); }, COMPUTER_PREPARING_MS);
          },
        });
      } catch (error) {
        if (!stale() && id !== item._extra?.computer?.id) return request(index);
        throw error;
      }
      if (!answer?.url || (answer.hls !== true && !['audio', 'video'].includes(answer.kind))) {
        releaseComputerAnswer(answer);
        throw new Error('Invalid Computer media');
      }
      return answer;
    };
    try {
      let media = await request(requestedAudio);
      if (!stale() && preferAudio && item.type === 'video' && media.audio_tracks?.length) {
        const preferred = preferredComputerAudio(loadComputerTrackPrefs(), computerMediaFileKey(item, media), media.audio_tracks);
        if (preferred != null) {
          const releaseDefault = () => {
            releaseComputerAnswer(media);
            media = null;
          };
          controller.signal.addEventListener('abort', releaseDefault, { once: true });
          try {
            const alternative = await request(preferred);
            releaseComputerAnswer(media, computerTokens(alternative));
            media = alternative;
            requestedAudio = preferred;
          } catch {
            // The server's default answer is still usable if the preference fails.
          } finally {
            controller.signal.removeEventListener('abort', releaseDefault);
          }
        }
      }
      return { media, requestedAudio };
    } finally {
      clearPreparing();
      controller.signal.removeEventListener('abort', clearPreparing);
    }
  }

  function markMissingComputerFile(item, error) {
    if (error?.code === 'COMPUTER_FILE_GONE') {
      const { id, folder, rel } = item._extra?.computer || {};
      computerLibrary.markFileMissing(id, { folder, rel });
    } else if (error?.code === 'COMPUTER_FOLDER_OFFLINE' || error?.code === 'COMPUTER_FILE_UNREADABLE') {
      void computerLibrary.refreshAvailability();
    }
  }

  function handleComputerOpenError(item, error, recovery, onSelectionRefusal) {
    markMissingComputerFile(item, error);
    const message = computerOpenMessage(error);
    const el = getActiveEl();
    if (recovery?.change && el && !el.error && !recovery.session.audioSourceFailed) {
      showComputerPlayMessage(message, { transient: true });
      return;
    }
    const countFailure = !recovery?.change && error?.retryable !== true && !isComputerFolderRefusal(error);
    if (!countFailure && recovery?.position != null) shared.computerStartAt = recovery.position;
    const transient = error?.retryable === true || (error?.status == null && error?.name !== 'AbortError');
    return failComputerPlayback(message, {
      countFailure, retryStart: !recovery?.change && transient, error,
      onSelectionRefusal: recovery?.change ? undefined : onSelectionRefusal,
    });
  }

  function attachComputerFile(item, token, recovery = null, convert = false, onSelectionRefusal) {
    return duringAudioStart(() => openComputerSource(item, token, recovery, convert, onSelectionRefusal));
  }

  async function openComputerSource(item, token, recovery, convert, onSelectionRefusal) {
    if (isMpvPlaybackActive()) return;
    const controller = new AbortController();
    shared.resolutionController = controller;
    if (!recovery) initialComputerOpen = controller;
    const { session, change } = recovery ?? {};
    const stale = () => token !== shared.playToken || controller.signal.aborted || (change && session.audioChange !== change);
    if (!change) shared.computerRetryConvert = convert;
    if (!change && (item.type === 'audio' || convert || session?.hls)) setSourceLine('Connecting...', { status: true });
    const beforeProbe = computerLibrary.getComputerLibrary().items.find(entry => entry.id === item._extra?.computer?.id);
    let opened;
    try {
      opened = await requestComputerMedia(item, {
        controller, stale, convert, requestedAudio: change?.index ?? session?.requestedAudio, preferAudio: !recovery,
        showPreparing() {
          if (change) session.audioPreparing = true;
          setSourceLine('Preparing...', { status: true });
        },
      });
    } catch (error) {
      if (!stale()) return handleComputerOpenError(item, error, recovery, onSelectionRefusal);
      return;
    } finally {
      if (initialComputerOpen === controller) initialComputerOpen = null;
      if (shared.resolutionController === controller) shared.resolutionController = null;
    }
    const { media, requestedAudio } = opened;
    if (stale()) {
      releaseComputerAnswer(media);
      return;
    }
    if (change) {
      const el = getActiveEl();
      const position = session.refreshPosition ?? el?.currentTime;
      recovery.position = computerHlsStart(position, media.duration);
      if (el) shared.playSession.userPaused ||= el.paused && (session.started || el.ended);
      completeComputerSeek(session);
      clearComputerSource(el ?? elements.video, {
        keepFrame: el === elements.video && (media.hls === true || (media.entry?.kind ?? media.kind) === 'video'),
      });
      Object.assign(session, {
        started: false, finished: false, refreshed: false, bufferedEnd: undefined,
        hlsRefreshedAt: undefined, hlsMediaRecovered: false, audioSourceFailed: false, audioPreparing: false,
      });
      shared.computerStartAt = recovery.position;
      shared.computerRetryConvert = convert;
      const selected = media.audio_tracks?.find((track) => track.selected);
      if (selected) rememberComputerTracks(computerMediaFileKey(item, media), { audio: selected.index }, { audio: selected.language || '' });
    }
    return startComputerMedia(item, token, media, { recovery, requestedAudio, convert, beforeProbe, onSelectionRefusal });
  }

  function needsComputerAudioConversion(media) {
    return media.hls !== true && (media.entry?.kind ?? media.kind) === 'audio'
      && !media.converted && media.mime && elements.audio.canPlayType?.(media.mime) === '';
  }

  async function startComputerMedia(item, token, media, {
    recovery, requestedAudio, convert, promote, prepared, sourceKey, beforeProbe, onSelectionRefusal,
  } = {}) {
    const { change, session } = recovery ?? {};
    const id = item._extra.computer.id;
    const trackFile = computerMediaFileKey(item, media);
    const length = media.duration_estimated == null ? null : {
      ...(media.duration != null && { duration: media.duration }),
      duration_estimated: media.duration_estimated,
    };
    const playedCue = cueTimingFields(item._extra?.computer) || cueTimingFields(item);
    const freshEntry = media.entry && { ...media.entry, ...length, id };
    if (!media.ephemeral && (!media.entry?.id || media.entry.id === id)) {
      computerLibrary.acceptPlayedEntry(id, freshEntry, beforeProbe);
    }
    const loudnessFile = freshEntry ?? { id };
    const measured = !hasTrackGain(loudnessFile) && loudnessRequests.resultFor(loudnessFile);
    const staleLoudness = freshEntry ? [] : Object.keys(loudnessFields(item._extra.computer));
    const replaceLoudness = !freshEntry && (Boolean(measured) || staleLoudness.length > 0);
    if (freshEntry) {
      if (freshEntry.kind === 'audio') setVideoClearance();
      const view = playbackEntry({ ...freshEntry, ...measured, ...(playedCue || {}) });
      const hydrated = makeComputerItem(view);
      shared.currentItem = item = { ...item, ...hydrated, _extra: { ...item._extra, ...hydrated._extra } };
      persistFavoriteMetadata(playedCue ? makeComputerItem({ ...freshEntry, ...measured }) : item);
    } else if (length || replaceLoudness) {
      const computer = { ...item._extra.computer, ...length };
      for (const key of staleLoudness) delete computer[key];
      Object.assign(computer, measured);
      shared.currentItem = item = { ...item, _extra: { ...item._extra, computer } };
    }
    const hls = media.hls === true;
    const kind = hls ? 'video' : freshEntry?.kind ?? media.kind;
    if (kind !== 'video') clearComputerVideoStart();
    shared.computerPlayback = recovery?.session ?? {
      started: false, finished: false, refreshed: false, advanced: false,
      resume: createComputerResume(item, kind, media.duration ?? freshEntry?.duration ?? item._extra.computer.duration),
    };
    if (!hls && shared.computerPlayback.hls && !change) completeComputerSeek(shared.computerPlayback);
    const tokens = computerTokens(media);
    releaseComputerTokens(shared.computerPlayback, tokens);
    if ((prepared || promote) && tokens.mediaToken) keepComputerMedia(tokens.mediaToken).catch(() => {});
    Object.assign(shared.computerPlayback, {
      kind, hls, ...tokens, duration: media.duration, converted: hls || media.converted === true,
      loudnessEntry: !media.ephemeral && kind === 'audio' && isComputerMusic(item) && computerQueueState()?.bookKey == null
        ? { ...loudnessFile, ...measured } : null,
      requestedAudio, selectedAudio: media.audio_tracks?.find((track) => track.selected),
      trackFile,
      seekPending: true, explicitSeekIssued: false, preparing: hls,
      refreshPosition: recovery?.position ?? shared.computerStartAt,
      checkVideo: kind === 'video' && !hls && Boolean(freshEntry?.vcodec ?? media.vcodec),
      noPictureTime: 0,
    });
    if (!shared.computerPlayback.loudnessEntry) loudnessRequests.retain();
    if (hls) {
      shared.computerPlayback.refreshPosition = computerHlsStart(
        shared.computerPlayback.refreshPosition ?? shared.computerPlayback.resume.startPosition(media.duration), media.duration,
      );
      armComputerHlsSeek(shared.computerPlayback);
    }
    if (kind === 'video') shared.computerTracks?.update(id, shared.computerPlayback.trackFile, media);
    else ctx.resetVideoTracks();
    setCurrentItem(item);
    if (prepared || freshEntry || replaceLoudness) setMeta(item);
    else if (item.type === 'audio' || hls || change) setMetaText(item);
    syncPartControls();
    if (needsComputerAudioConversion(media)) {
      if (!convert) {
        releaseComputerSession();
        return attachComputerFile(item, token, recovery, true, onSelectionRefusal);
      }
      failComputerFormat();
      return;
    }
    if (change) {
      session.audioChange = null;
      const attachment = attachComputerSource(media.url, token);
      const generation = playback.generation;
      attachment.catch(() => {
        if (token === shared.playToken && playback.generation === generation) {
          failComputerPlayback('This file could not be opened.', { countFailure: false });
        }
      });
      return;
    }
    if (prepared) {
      shared.computerPlayback.promoted = true;
      const target = prepared.el;
      const generation = playback.activate(target);
      shared.gaplessSignalSource = { key: sourceKey, generation, time: performance.now() / 1000 };
      shared.activePlaybackRelayed = true;
      bindMediaEvents(target, generation);
      applyComputerLevelling(shared.computerPlayback.loudnessEntry, { immediate: true });
      setComputerSourceAttached(true);
      seekComputerPosition(target, true);
      try {
        await attemptMediaPlay(target);
      } catch (error) {
        if (playback.owns(target, generation) && !pausedDuringStart(error, token)) return handleComputerMediaError(target, error);
      }
    } else await attachComputerSource(media.url, token);
  }

  async function chooseComputerAudio(index) {
    const session = shared.computerPlayback;
    if (session?.kind !== 'video') return;
    if (!session.audioChanging && session.selectedAudio?.index === index) {
      rememberComputerTracks(session.trackFile, { audio: index }, { audio: session.selectedAudio.language || '' });
      return;
    }

    const token = shared.playToken;
    session.audioChange = { index };
    if (session.audioChanging) return;
    session.audioChanging = true;
    try {
      // Drain the earlier answer before opening the latest audio choice.
      while (token === shared.playToken && session.audioChange) {
        const change = session.audioChange;
        await attachComputerFile(shared.currentItem, token, { session, change }, shared.computerRetryConvert);
        if (session.audioChange === change) session.audioChange = null;
      }
    } finally {
      session.audioChanging = session.audioPreparing = false;
      if (token === shared.playToken && !shared.playbackProblem && shared.currentItem) setMetaText(shared.currentItem);
    }
  }

  function attachComputerSource(url, token) {
    const { hls, kind } = shared.computerPlayback;
    // Local bytes and the hls.js MediaSource are eligible for the same-origin audio graph.
    return attachStream({ ...shared.currentItem, stream_url: url, stream_kind: hls ? 'hls' : kind }, token, {
      relayAvailable: true,
    });
  }

  function computerHlsStart(position, duration) {
    // The endpoint is exclusive. Starting at it would skip the last fragment.
    return hasSeekableLength(duration)
      ? Math.min(position ?? 0, Math.max(0, duration - 0.001)) : position ?? 0;
  }

  function keepComputerAudioFrame(video) {
    if (!(video.readyState >= 2) || !hasPicture(video)) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth, 1280);
      canvas.height = Math.max(1, Math.round(video.videoHeight * canvas.width / video.videoWidth));
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const poster = canvas.toDataURL('image/jpeg', 0.8);
      if (poster === 'data:,') return;
      const original = video.getAttribute('poster');
      video.setAttribute('poster', poster);
      restoreComputerAudioPoster ??= () => {
        if (original === null) video.removeAttribute('poster');
        else video.setAttribute('poster', original);
      };
    } catch {
      // A frame is optional. The source can still be changed.
    }
  }

  function clearComputerAudioPoster() {
    restoreComputerAudioPoster?.();
    restoreComputerAudioPoster = null;
  }

  function clearComputerSource(el, { release = false, keepFrame = false } = {}) {
    if (keepFrame) keepComputerAudioFrame(el);
    else clearComputerAudioPoster();
    shared.computerTracks?.detach();
    shared.playSession.seeking = false;
    invalidatePlaybackOwnership();
    destroyHls();
    if (release) releaseComputerSession();
    clearMedia(el);
    setComputerSourceAttached(false);
    syncPlaybackUi('computer-refresh');
  }

  function stopComputerHlsLoad() {
    // stopLoad clears the stream controllers' tick and next tick. ABR owns a
    // separate fragment-monitor interval, outside Hls.networkControllers.
    shared.hlsInstance?.stopLoad();
    shared.hlsInstance?.abrController?.clearTimer();
  }

  async function handleComputerHlsError(el, url, data, { mediaError = false } = {}) {
    const session = shared.computerPlayback;
    if (session.finished || session.bufferedEnd != null) return;
    clearComputerAudioPoster();
    const status = data.response?.code;
    if (session.audioChange && status !== 416) {
      session.audioSourceFailed = true;
      return;
    }
    if (status === 416) {
      const position = session.refreshPosition ?? el.currentTime;
      const ranges = el.buffered;
      // Stop fetching and keep the media attached while the buffered ending plays.
      session.bufferedEnd = ranges?.length ? ranges.end(ranges.length - 1) : el.currentTime;
      stopComputerHlsLoad();
      completeComputerSeek(session);
      if (!finishComputerBufferedEnd(el, position)) {
        setMetaText(shared.currentItem);
        syncPlaybackUi('computer-buffered-end');
      }
      return;
    }
    if (status === 500) {
      return failComputerPlayback(computerHlsErrorMessage(data, 'This file could not be converted.'), { retryStart: true });
    }
    const now = Date.now();
    const refresh = status === 410 && !shared.playSession.userPaused && sleepAllowsPlayback()
      && now - (session.hlsRefreshedAt ?? -Infinity) >= 60_000;
    const recover = !status && mediaError && !session.hlsMediaRecovered;
    if (refresh || recover) {
      if (!session.started) shared.playSession.videoStartRetried = true;
      const position = computerHlsStart(computerPosition(el), session.duration);
      rememberCurrentPosition(el);
      session.refreshPosition = position;
      session.seekPending = session.preparing = true;
      armComputerHlsSeek(session);
      clearComputerSource(el, { release: refresh });
      if (refresh) {
        session.hlsRefreshedAt = now;
        return attachComputerFile(shared.currentItem, shared.playToken, { session, position }, shared.computerRetryConvert);
      }
      session.hlsMediaRecovered = true;
      setMetaText(shared.currentItem);
      return attachComputerSource(url, shared.playToken);
    }
    return failComputerPlayback(computerHlsErrorMessage(data), { retryStart: true });
  }

  async function attachComputerHls(url, target, owns) {
    const HlsLib = await shared.hlsLoader();
    if (!owns()) return false;
    if (!HlsLib?.isSupported?.()) {
      failComputerPlayback('Video conversion playback is unavailable.');
      return false;
    }
    const instance = new HlsLib(computerHlsConfig(HlsLib, shared.computerPlayback.refreshPosition));
    shared.hlsInstance = instance;
    instance.on(HlsLib.Events.ERROR, (_event, data) => {
      const status = data?.response?.code;
      if (!data || (!data.fatal && !(status >= 400 && status !== 503))) return;
      // hls.js completes error dispatch before recovery detaches the media.
      queueMicrotask(() => {
        if (owns() && shared.hlsInstance === instance) {
          handleComputerHlsError(target, url, data, {
            mediaError: data.fatal && data.type === HlsLib.ErrorTypes.MEDIA_ERROR,
          }).catch(() => {});
        }
      });
    });
    instance.loadSource(url);
    instance.attachMedia(target);
    setComputerSourceAttached(true);
    return true;
  }

  async function handleComputerMediaError(el, error, { noFrames = false } = {}) {
    if (el === elements.video) clearComputerAudioPoster();
    const session = shared.computerPlayback;
    if (session.hls && (session.finished || session.bufferedEnd != null)) return;
    if (error?.name === 'NotAllowedError') {
      applyComputerLevelling(null, { immediate: true });
      setMediaPriority(false);
      if (session.kind === 'video') {
        clearComputerVideoStart();
        shared.playSession.videoAutoplayBlocked = true;
      }
      setSourceLine('Press Play to start.', { status: true });
      syncPlaybackUi('computer-autoplay-refused');
      return;
    }
    if (session.audioChange) {
      session.audioSourceFailed = true;
      return;
    }
    if (session.promoted && !session.started) {
      // A prefetched range may have become unusable just as play() consumed it.
      clearComputerSource(el, { release: true });
      return attachComputerFile(shared.currentItem, shared.playToken);
    }
    const formatError = noFrames || isComputerFormatError(el.error, error);
    if (session.hls) {
      // A format error from the element may precede the equivalent hls.js event.
      if (formatError) {
        return handleComputerHlsError(el, shared.hlsInstance?.url, {}, { mediaError: true });
      }
      return failComputerPlayback('This file could not be opened.', { retryStart: true });
    }
    const localAudio = session.kind === 'audio' && shared.currentItem?.type === 'audio';
    if (formatError && shared.currentItem?._extra?.computer?.ephemeral) {
      return failComputerPlayback('Unsupported format. Add the folder in Computer to try local conversion.');
    }
    const convert = formatError && (localAudio || session.kind === 'video') && !session.converted
      && !shared.computerRetryConvert && !session.finished && !shared.playSession.sleepExpired;
    if (formatError && !convert && localAudio) {
      failComputerFormat();
      return;
    }
    if (!convert && (formatError || !session.started || session.refreshed || session.finished || shared.playSession.sleepExpired)) {
      return failComputerPlayback('This file could not be opened.', { retryStart: true });
    }
    const position = session.seekPending
      ? session.refreshPosition ?? session.resume.startPosition(el.duration) : el.currentTime;
    if (!convert) session.refreshed = true;
    clearTimeout(shared.playSession.videoStartTimer);
    shared.playSession.videoStartTimer = null;
    rememberCurrentPosition(el);
    clearComputerSource(el, { release: true });
    return attachComputerFile(shared.currentItem, shared.playToken, { session, position }, convert || shared.computerRetryConvert);
  }

  function clearPendingComputerStart({ abort = true } = {}) {
    // Only an unattached start owns this token. Recovery and audio-track
    // changes continue to use the attached stream's play token.
    if (abort && shared.unattachedComputerStartToken && shared.unattachedComputerStartToken === shared.playToken) {
      shared.playToken++;
      shared.unattachedComputerStartToken = 0;
      clearComputerVideoStart();
      if (shared.computerPlayback) {
        completeComputerSeek(shared.computerPlayback);
        releaseComputerSession();
        shared.computerPlayback = null;
        invalidatePlaybackOwnership();
      }
      if (shared.currentItem?.type === 'video') showVideo(false);
      setMediaPriority(false);
    }
    if (abort && initialComputerOpen && initialComputerOpen === shared.resolutionController) {
      initialComputerOpen.abort();
      initialComputerOpen = null;
      clearComputerVideoStart();
    }
    const pending = shared.pendingComputerStart;
    if (!pending) return;
    shared.pendingComputerStart = null;
    audioEngine.updateIdle();
    clearTimeout(pending.timer);
    if (abort) pending.controller.abort();
    if (pending.hint && elements.source.textContent === pending.hint && !shared.playbackProblem) setMetaText(shared.currentItem);
  }

  function protectComputerStart(item, options) {
    const active = getActiveEl();
    return isComputerItem(item) && playbackAllowed(item) && shared.currentItem?.id !== item.id
      && !options.automatic && !options.prepared && !options.computerRowError
      && shared.currentItem && active && !active.error && !active.ended && !shared.playbackProblem && !shared.computerPlayback?.finished
      && (!active.paused || active.currentTime > 0);
  }

  async function requestPendingComputerStart(pending, item, convert = false) {
    const stale = () => shared.pendingComputerStart !== pending;
    const { controller } = pending;
    const request = () => requestComputerMedia(item, { controller, stale, convert, preferAudio: true, standby: true });
    let retried = false;
    async function open() {
      try {
        return await request();
      } catch (error) {
        if (stale() || retried || error?.status !== 503 || !error.retryable) throw error;
        retried = true;
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            controller.signal.removeEventListener('abort', done);
            resolve();
          };
          const timer = setTimeout(done, 1_500);
          controller.signal.addEventListener('abort', done, { once: true });
        });
        controller.signal.throwIfAborted();
        return request();
      }
    }
    try {
      let opened = await open();
      if (!stale() && !convert && needsComputerAudioConversion(opened.media)) {
        releaseComputerAnswer(opened.media);
        convert = true;
        opened = await open();
      }
      return { ...opened, convert };
    } catch (error) {
      return { error, convert };
    }
  }

  function noteComputerCueBoundary(el) {
    const local = shared.computerPlayback;
    const entry = shared.currentItem?._extra?.computer;
    if (!local?.started || local.finished || local.seekPending || el.paused || el.seeking
        || shared.pendingComputerStart || entry?.cueStart == null) return false;
    if (el.currentTime < entry.cueStart - 0.01) {
      seekFromControls(el, entry.cueStart);
      return true;
    }
    const queue = computerQueueState();
    const plan = advanceComputerCueQueue(queue || { entries: [entry], index: 0 }, el.currentTime);
    if (!plan) return false;
    if (el.loop) seekFromControls(el, entry.cueStart);
    else {
      // Use the same single-completion guard, navigation, and end event as EOF.
      if (plan.action !== 'seek' || !canAdvanceAfterTrack()) el.pause();
      finishComputerTrack(el);
    }
    return true;
  }

  function showPendingComputerHint(pending) {
    if (shared.pendingComputerStart !== pending || shared.playbackProblem) return;
    clearComputerTrackMessage();
    pending.hint = 'Preparing ' + (shownTitle(pending.item) || 'file') + '...';
    setSourceLine(pending.hint, { status: true });
  }

  function getComputerLevellingDetails(itemId) {
    return shared.currentItem?.id === itemId ? levellingDetails : null;
  }

  function hasComputerStandby() {
    return Boolean(computerStandby);
  }

  /** The prepared next track took over playback (gapless handoff). */
  function forgetComputerStandby() {
    computerStandby = null;
  }

  return {
    applyComputerLevelling, attachComputerFile, attachComputerHls, canRestartComputerSession,
    chooseComputerAudio, clearComputerAudioPoster, clearComputerSource, clearComputerVideoStart,
    clearPendingComputerStart, completeComputerSeek, computerAdvanced, computerDuration,
    computerPosition, discardComputerStandby, failComputerPlayback, finishComputerBufferedEnd,
    finishComputerTrack, followComputerPlaybackMoves, forgetComputerStandby,
    getComputerLevellingDetails, handleComputerMediaError, hasComputerStandby, loudnessRequests,
    markMissingComputerFile, noteComputerCueBoundary, noteComputerHlsFrame, noteComputerHlsSeek, prepareComputerStandby,
    protectComputerStart, readyComputerStandby, releaseComputerAnswer, releaseComputerSession,
    requestPendingComputerStart, seekComputerPosition, seekFromControls, setComputerSourceAttached,
    showPendingComputerHint, startComputerMedia, stopComputerQueueAfterSkip,
    syncComputerPlaybackLibrary, syncLoudnessRequests, updateComputerProgress, useElements,
    watchComputerVideoStart,
  };
}
