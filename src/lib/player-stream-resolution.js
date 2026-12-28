/** Resolve remote sources, parts and relay registrations, attach the chosen stream. */
import { getState, setCurrentItem, emit, persistFavoriteMetadata } from './state.js';
import { loadAdapter } from './sources.js';
import { repairFiniteMediaFields } from './media-capabilities.js';
import { expireMedia } from './capture-client.js';
import {
  connectMediaRelay, hostLookupFailureMessage, MediaConnectionError, MEDIA_REGISTRY_FULL,
  MEDIA_REGISTRY_FULL_MESSAGE, playedStream, relayWasProbed,
} from './media-failover.js';
import { createRelayMemory } from './relay-memory.js';
import { resolveFailureMessage } from './resolve-message.js';
import { isContentAllowed } from './content-rating.js';
import { streamSourceNote } from './station-stream-addresses.js';
import { bestStreamOn } from './best-stream.js';
import {
  afterStart as afterBestStreamStart, cancelScheduledCheck, verifiedStreamFor,
} from './best-stream-auto.js';
import { BACKUP_START_FAILOVER_MS, untriedStreams } from './start-failover.js';
import { startFailureKind } from './did-not-play.js';
import { hasPartsSource, itemForPart, loadParts, resumablePart } from './media-parts.js';
import { readPartResume, rememberPartResume } from './part-resume.js';

export function createStreamResolution(ctx) {
  const {
    shared, streamAddressesCurrent, activeStreamKind, getActiveEl, canAdvanceAfterTrack,
    playItem, stop, setMediaPriority, startOutcome, publishStreamStatus, startWatch,
  } = ctx;
  const { setTitleLine, shownTitle, setSourceLine, setMeta } = ctx.ui;
  const { showVideo } = ctx.videoDock;
  const { syncPlaybackUi } = ctx.transport;

  // Survives a page reload so the next page can release a leftover registration.
  const relayMemory = createRelayMemory({ release: (mediaId) => expireMedia(mediaId, 0) });

  function setActiveRelay(mediaId) {
    shared.activeRelayId = mediaId || '';
    if (shared.activeRelayId) relayMemory.remember(shared.activeRelayId);
  }

  function releaseRelay(graceSeconds = 0) {
    const relayId = shared.activeRelayId;
    shared.activeRelayId = '';
    if (!relayId) return;
    // The remembered id is cleared only once the release succeeded, and only if
    // no newer id was stored meanwhile; otherwise the next page start retries.
    expireMedia(relayId, graceSeconds)
      .then(() => { relayMemory.forgetIf(relayId); })
      .catch(() => {});
  }

  function selectPart(parts, index, position, epoch) {
    shared.partPlayback = {
      parts, index, position, epoch, seekPending: position > 0,
      started: false, finished: false, savedAt: -Infinity,
    };
  }

  function remembersPart(item, parts) {
    return parts.length > 1 || item.source === 'librivox';
  }

  function rememberCurrentPosition(el = getActiveEl(), { force = true } = {}) {
    const local = shared.computerPlayback;
    if (local) {
      if (local.started && !local.seekPending && !local.finished && !shared.playbackProblem && el && !el.ended
          && (force || !el.paused)) local.resume.save(el, force, ctx.computer.computerAdvanced(local, el));
      return;
    }
    const part = shared.partPlayback;
    if (!part?.started || part.seekPending || part.finished || shared.playbackProblem || !el
        || !remembersPart(shared.currentItem, part.parts)) return;
    const seconds = el.currentTime;
    if (!Number.isFinite(seconds) || seconds < 0) return;
    part.position = seconds;
    const now = Date.now();
    if (!force && now - part.savedAt < 15_000) return;
    part.savedAt = now;
    rememberPartResume(shared.currentItem.id, part.parts[part.index].key, seconds, part.epoch);
  }

  function finishPart(el) {
    const part = shared.partPlayback;
    if (!part || part.finished || !el.ended || !part.started) return;
    part.finished = true;
    const index = part.index + 1;
    const next = part.parts[index];
    if (remembersPart(shared.currentItem, part.parts)) {
      rememberPartResume(shared.currentItem.id, next?.key, 0, part.epoch);
    }
    if (next && canAdvanceAfterTrack()) {
      playItem(shared.currentItem, { parts: part.parts, index, epoch: part.epoch }).catch(() => {});
    } else if (!next && canAdvanceAfterTrack()) {
      emit('media-ended', { item: shared.currentItem });
    }
  }

  async function resolveAndAttach(item, myToken, { addresses, directUrl, parts, index, position, epoch, skipStreams }) {
    const { reconnectingCurrentItem, showBrokenState, reportUnplayable } = ctx.reconnect;
    let resolveMessage = '';
    let resolveError = null;
    const needsStream = !directUrl && !addresses.main && item._extra?.needsResolve && !item.stream_url;
    const needsParts = !parts && hasPartsSource(item);
    if (needsStream || needsParts) {
      setTitleLine(shownTitle(item) || 'Loading\u2026');
      setSourceLine(ctx.reconnect.status || 'Resolving stream\u2026', { status: true });
      const controller = new AbortController();
      shared.resolutionController = controller;
      try {
        const mod = await loadAdapter(item.source);
        if (myToken !== shared.playToken || controller.signal.aborted) return;
        if (needsParts) parts = await loadParts(item);
        if (myToken !== shared.playToken || controller.signal.aborted) return;
        if (needsStream && typeof mod.resolveStream === 'function') {
          await mod.resolveStream(item, {
            signal: controller.signal,
            showExplicitContent: getState().settings.showExplicitContent === true,
          });
        }
      } catch (err) {
        if (err?.name !== 'AbortError' && myToken === shared.playToken) {
          console.warn('Lazy resolve failed:', err);
          resolveMessage = resolveFailureMessage(err);
          resolveError = err;
        }
      } finally {
        if (shared.resolutionController === controller) shared.resolutionController = null;
      }
      if (myToken !== shared.playToken) return;
      repairFiniteMediaFields(item);
      persistFavoriteMetadata(item);
      if (!isContentAllowed(item, getState().settings)) {
        stop();
        return;
      }
      if (parts?.length && !shared.partPlayback) {
        const resume = remembersPart(item, parts) ? resumablePart(item, parts, readPartResume(item.id)) : null;
        if (resume) {
          shared.pendingPartResume = { ...resume, parts };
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

    if (myToken !== shared.playToken || shared.pendingPartResume) return;
    const { partPlayback } = shared;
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
    shared.resolutionController = connectionController;
    try {
      // Current IPTV catalog entries carry alternates. Older saved favorites do
      // not, so let an adapter refresh its bounded candidates before connecting.
      if (!shared.partPlayback && !directUrl && !addresses.ordered && !Array.isArray(item._extra?.streamCandidates)) {
        try {
          const mod = await loadAdapter(item.source);
          if (myToken !== shared.playToken) return;
          if (typeof mod.refreshStreamCandidates === 'function') {
            await mod.refreshStreamCandidates(item, { signal: connectionController.signal });
          }
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          // The saved URL is still worth one bounded attempt.
        }
        // No relay registration for a station the user already left.
        if (myToken !== shared.playToken) return;
      }
      // Auto (verified): a better entry of this station verified before is
      // offered first; nothing is looked up or checked before a start.
      // A part is a specific file. Station failover must not substitute the
      // parent item's first file if the selected chapter needs a retry.
      const { partPlayback } = shared;
      const verified = partPlayback || addresses.ordered ? null : verifiedStreamFor(item, getState().settings);
      const preferBest = !partPlayback && bestStreamOn(getState().settings);
      const extraStreams = verified ? [verified] : [];
      const rotating = !directUrl && addresses.ordered && reconnectingCurrentItem();
      const attempted = rotating ? ctx.reconnect.tried : new Set(skipStreams);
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
            if (myToken === shared.playToken) publishStreamStatus({ ...status, sourceNote: streamSourceNote(item, status.url) });
          },
        });
      } catch (firstErr) {
        if (
          !(firstErr instanceof MediaConnectionError)
          || firstErr?.code === MEDIA_REGISTRY_FULL
          || shared.partPlayback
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
        if (myToken !== shared.playToken) return;
        if (typeof mod?.refreshStreamCandidates !== 'function') throw firstErr;
        await mod.refreshStreamCandidates(item, {
          signal: connectionController.signal,
          showExplicitContent: getState().settings.showExplicitContent === true,
        });
        if (myToken !== shared.playToken) return;
        const refreshedUrls = [
          item.stream_url,
          ...(Array.isArray(item._extra?.streamCandidates) ? item._extra.streamCandidates.map((c) => c?.url) : []),
        ].filter(Boolean);
        if (!refreshedUrls.some((url) => !prevUrls.has(url))) throw firstErr;
        relay = await connectMediaRelay(itemForPart(item, shared.partPlayback), {
          signal: connectionController.signal, preferBest, extraStreams, skipUrls: skipStreams, addresses,
        });
      }
      if (myToken !== shared.playToken) {
        expireMedia(relay.media_id, 0).catch(() => {});
        return;
      }
      setActiveRelay(relay.media_id);
      // The stream is set up: the start time limit runs from here. It answered
      // only if the relay tested it; otherwise its first data says so.
      startOutcome.streamSetUp(item.id);
      if (relayWasProbed(relay)) startOutcome.answered(item.id);
      shared.playSession.candidate = playedStream(relayItem);
      playbackItem = { ...relayItem, stream_url: relay.relay_url, stream_kind: activeStreamKind() };
      relayAvailable = true;
      shared.verifiedPlaying = !directUrl && afterBestStreamStart(item, verified) ? verified : null;
      persistFavoriteMetadata(item);
      setMeta(item);
      setCurrentItem(item, shared.playSession.candidate);
      emit('media-relay', { available: true, mediaId: relay.media_id });
      // Auto (verified): a new playback session. The background check of this
      // station is planned at its first `playing` (onPlaying), so its wait
      // counts time with sound, not time spent connecting.
      cancelScheduledCheck();
      // Listed and Auto: should this stream connect but not play, the streams
      // not tried yet get their turn (start-failover.js). Not inside a
      // reconnect, which has its own rules.
      if (!directUrl) {
        const { partPlayback } = shared;
        if (!partPlayback && (addresses.ordered || preferBest) && !reconnectingCurrentItem() && streamAddressesCurrent()) {
          const tried = addresses.ordered ? attempted : [...skipStreams, shared.playSession.candidate?.url].filter(Boolean);
          if (untriedStreams(item, { addresses, extraStreams, tried }).length) startWatch.arm(myToken, item, tried, addresses.ordered ? BACKUP_START_FAILOVER_MS : undefined);
        }
      }
    } catch (error) {
      // Remote media is never attached directly. Besides enforcing the network
      // boundary, this keeps Web Audio/EQ behavior identical for every source.
      if (myToken !== shared.playToken) return;
      console.warn('Same-origin media relay unavailable; playback was not attached:', error);
      emit('media-relay', { available: false, error });
      if (myToken === shared.playToken) {
        const registryFull = error?.code === MEDIA_REGISTRY_FULL;
        if (registryFull) {
          // Retrying cannot help until the app restarts; end any reconnect episode.
          shared.playSession.stopReason = MEDIA_REGISTRY_FULL;
          ctx.reconnect.clearStatus();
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
      if (shared.resolutionController === connectionController) shared.resolutionController = null;
    }
    await ctx.streamLoader.attachStream(playbackItem, myToken, { relayAvailable });
  }

  return {
    rememberCurrentPosition, releaseRelay, finishPart, selectPart, relayMemory, resolveAndAttach,
  };
}
