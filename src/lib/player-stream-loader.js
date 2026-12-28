/** Prepare audio processing and attach HTML, HLS, DASH or MP3-MSE media. */
import { loadAdapter } from './sources.js';
import { postSilent } from './http.js';
import { isComputerItem } from './item-model.js';
import { mpvLoadIsLive } from './mpv-playback.js';
import { createDashPlayback } from './dash-player.js';
import { createLiveMp3Mse, shouldTryLiveMp3Mse } from './live-mp3-mse.js';
import { createHlsVideoQuality, videoQualityLevel } from './video-quality.js';
import {
  createHlsRecoveryController, hlsPlaybackConfig, selectHlsPlaybackEngine, waitForHlsStartupBuffer,
} from './hls-recovery.js';
import { expectsPicture, hasPicture } from './video-picture.js';
import { $ } from './player-ui.js';
import { dashLiveNow } from './player-timeline.js';

export function createStreamLoader(ctx) {
  const {
    shared, playback, audioEngine, playedStreamNote, effectiveEqCurve, getActiveEl, duringAudioStart,
    invalidatePlaybackOwnership, clearMedia, bindMediaEvents, syncPlayerSilence, startOutcome,
    streamAddressesCurrent, setMediaPriority, startWatch, setPlaybackRelayed,
  } = ctx;
  const {
    showBrokenState, hideBrokenState, noteStartFailure, failPlayback, pausedDuringStart,
  } = ctx.reconnect;
  const {
    releaseVideoClearance, showVideo, syncVideoClearance, veilVideoReattach, noteHlsAudio,
  } = ctx.videoDock;
  const { setMetaText, setTitleLine, shownTitle, setSourceLine } = ctx.ui;
  const { syncPlaybackUi } = ctx.transport;
  const { clearFlippedVideoCaptions, resetVideoTracks } = ctx.videoFlip;

  let elements = null;
  let videoQuality = null;
  let Hls = null;
  let eqSignalMonitorToken = 0; // cancels stale/duplicate analyser checks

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

  function destroyHls() {
    shared.hlsRecoverySession?.destroy();
    shared.hlsRecoverySession = null;
    if (shared.hlsVideoQuality) videoQuality?.clearSource(shared.hlsVideoQuality);
    shared.hlsVideoQuality = null;
    if (shared.hlsInstance) {
      try { shared.hlsInstance.destroy(); } catch (_) {}
      shared.hlsInstance = null;
    }
  }

  function destroyDash() {
    if (!shared.dashSession) return;
    try { shared.dashSession.destroy(); } catch (_) {}
    shared.dashSession = null;
  }

  function destroyMp3Mse() {
    if (!shared.mp3MseSession) return;
    try { shared.mp3MseSession.destroy(); } catch (_) {}
    shared.mp3MseSession = null;
  }

  async function attemptMediaPlay(el, { allowAutoplayRetry = true } = {}) {
    const attempt = ++shared.playAttemptToken;
    const generation = playback.generation;
    shared.pendingPlay = { element: el, attempt, generation };
    audioEngine.updateIdle();
    try {
      // The running path reaches play() synchronously, including gapless handoffs.
      if (audioEngine.isAttached(el) && !audioEngine.isRunning()) {
        const ready = await audioEngine.resume();
        if (attempt !== shared.playAttemptToken || !playback.owns(el, generation)) return false;
        if (!ready) {
          const message = 'Equalizer audio could not resume. Press Play to retry.';
          if (shared.computerPlayback?.hls) ctx.computer.failComputerPlayback(message, { countFailure: false });
          else showBrokenState(message, { showNext: false });
          return false;
        }
      }
      try {
        await el.play();
      } catch (error) {
        const videoStart = el === elements.video && (!shared.computerPlayback || !shared.computerPlayback.started);
        if (!allowAutoplayRetry || error?.name !== 'NotAllowedError' || !videoStart
            || shared.playSession.videoAutoplayRetried || shared.playSession.userPaused || attempt !== shared.playAttemptToken
            || !playback.owns(el, generation)) throw error;
        shared.playSession.videoAutoplayRetried = true;
        await el.play();
      }
      return true;
    } finally {
      if (shared.pendingPlay?.attempt === attempt) shared.pendingPlay = null;
      audioEngine.updateIdle();
    }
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
    if (isComputerItem(shared.currentItem) || !audioEngine.isAttached(target)) return;
    const monitorToken = ++eqSignalMonitorToken;
    const isCurrent = () => monitorToken === eqSignalMonitorToken
      && token === shared.playToken && playback.owns(target, generation);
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
    if (!target || !shared.currentItem) return audioEngine.resume();
    if (!shared.activePlaybackRelayed) {
      audioEngine.setExternalUnavailable('Equalizer unavailable for direct cross-origin playback.');
      return false;
    }
    const generation = playback.generation;
    const result = await audioEngine.attachElement(target, {
      curve: effectiveEqCurve(shared.currentItem), levelledInput: target === elements.audio,
    });
    if (result.processed && playback.owns(target, generation)) {
      ctx.computer.applyComputerLevelling();
      if (!target.paused) verifyEqualizerSignal(target, shared.playToken, generation);
    }
    return result.processed;
  }

  function attachStream(item, token, options) {
    return duringAudioStart(() => loadStream(item, token, options));
  }

  async function loadStream(item, token, { relayAvailable = false, dashStart } = {}) {
    const stale = () => token != null && token !== shared.playToken;
    if (stale()) return;
    invalidatePlaybackOwnership();
    shared.playSession.videoPlayRequested = false;
    shared.playSession.videoPlaying = false;
    shared.playSession.videoReattaching = false;
    const kind = item.stream_kind;
    const videoKind = kind === 'video' || kind === 'hls' || kind === 'dash';
    if (videoKind || !ctx.videoDock.cancelVideoFade) {
      destroyHls();
      destroyDash();
    }
    destroyMp3Mse();
    hideBrokenState();
    const target = videoKind ? elements.video : elements.audio;
    const inactive = videoKind ? elements.audio : elements.video;
    if (videoKind || !ctx.videoDock.cancelVideoFade) clearMedia(inactive);
    if (!videoKind) {
      shared.reserveSubtitleSlot?.(false);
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
    setPlaybackRelayed(relayAvailable);
    const generation = playback.activate(target);
    const publicHls = kind === 'hls' && !shared.computerPlayback;
    let hlsStartupAttempted = false;
    let hlsAutoResumeCount = 0;
    function resumeBufferedHls() {
      if (!publicHls || !playback.owns(target, generation) || shared.playSession.videoReattaching
          || !(target.readyState >= 2)) return;
      if (shared.playSession.userPaused) {
        syncVideoClearance();
        return;
      }
      if (!hlsStartupAttempted || hlsAutoResumeCount >= 2 || !target.paused || target.ended
          || shared.playbackProblem || shared.pendingPlay || shared.playSession.stopReason === 'NotAllowedError') return;
      hlsAutoResumeCount++;
      attemptMediaPlay(target, { allowAutoplayRetry: false }).catch(error => {
        if (playback.owns(target, generation)) noteStartFailure(error, token);
      });
    }
    bindMediaEvents(target, generation, publicHls ? resumeBufferedHls : null);
    syncPlayerSilence();
    const eqPreparation = await prepareEqualizer(target, shared.currentItem || item, relayAvailable);
    if (stale() || !playback.owns(target, generation)) return;
    if (!eqPreparation.safe) {
      if (shared.computerPlayback) {
        if ($('app')?.classList.contains('video-switching')) showVideo(false);
        ctx.computer.failComputerPlayback(eqPreparation.reason, { countFailure: false });
        return;
      }
      showBrokenState(eqPreparation.reason, { showNext: false });
      // The app's equalizer, not the station: no result.
      startOutcome.cancel(item.id);
      return;
    }
    ctx.computer.applyComputerLevelling(shared.computerPlayback?.loudnessEntry, { immediate: true });
    let playbackStarted = false;
    if (videoKind) {
      ctx.computer.watchComputerVideoStart(shared.computerPlayback);
      if (shared.computerPlayback && shared.playSession.videoStarting) setMetaText(shared.currentItem);
      showVideo(expectsPicture(item) || hasPicture(elements.video));
      syncPlaybackUi('video-start');
      if (shared.computerPlayback?.hls) {
        const owns = () => !stale() && playback.owns(target, generation);
        try {
          if (!await ctx.computer.attachComputerHls(item.stream_url, target, owns) || !owns()) return;
        } catch {
          if (owns()) ctx.computer.failComputerPlayback('Video conversion playback is unavailable.');
          return;
        }
      } else if (kind === 'hls') {
        const HlsLib = await shared.hlsLoader();
        if (stale() || !playback.owns(target, generation)) return;
        const engine = selectHlsPlaybackEngine({
          hlsSupported: Boolean(HlsLib?.isSupported?.()),
          nativeSupport: elements.video.canPlayType('application/vnd.apple.mpegurl'),
        });
        if (engine === 'hlsjs') {
            const instance = new HlsLib(hlsPlaybackConfig());
            const qualitySource = createHlsVideoQuality(instance);
            shared.hlsVideoQuality = qualitySource;
            shared.hlsInstance = instance;
            videoQuality?.setSource(qualitySource);
            let detachedForRecovery = false;
            let recoveredDuringDetach = false;
            const coverMediaReattach = () => {
              if (shared.playSession.videoReattaching) return;
              recoveredDuringDetach = false;
              shared.playSession.videoReattaching = true;
              shared.playSession.videoPlayRequested = false;
              shared.playSession.videoPlaying = false;
              hlsAutoResumeCount = 0;
              clearFlippedVideoCaptions({ restore: false });
              veilVideoReattach(shared.currentItem || item);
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
              shared.playSession.videoReattaching = false;
              if (!recoveredDuringDetach) return;
              // onRecovered ran while detached: resume now that media is back.
              recoveredDuringDetach = false;
              if (shared.playSession.userPaused) {
                syncVideoClearance();
                return;
              }
              hlsStartupAttempted = true;
              resumeBufferedHls();
            });
            shared.hlsRecoverySession = createHlsRecoveryController({
              hls: instance,
              errorTypes: HlsLib.ErrorTypes,
              owns: () => shared.hlsInstance === instance && playback.owns(target, generation),
              getCurrentTime: () => target.currentTime,
              onRecovering: (message, { media = false } = {}) => {
                if (shared.currentItem) setTitleLine(shownTitle(shared.currentItem) || 'Live stream');
                setSourceLine(message, { status: true });
                // recoverMediaError re-attaches the MediaSource; a network
                // recovery keeps the frozen frame, so it needs no veil.
                if (media) coverMediaReattach();
                else if (shared.hlsRecoverySession?.isRecovering) shared.videoVeil.cancelReveal();
              },
              onRecovered: () => {
                if (detachedForRecovery) {
                  // Wait for MEDIA_ATTACHED before resuming.
                  recoveredDuringDetach = true;
                  return;
                }
                // In-place recovery (no detach/attach): lift the veil now.
                shared.playSession.videoReattaching = false;
                if (shared.playSession.userPaused) {
                  shared.hlsRecoverySession?.notePaused();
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
              if (!playback.owns(target, generation) || shared.playSession.token !== token) return;
              if (typeof data?.details?.live === 'boolean') {
                shared.playSession.hlsLive = data.details.live;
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
              const videoTrack = shared.playSession.hasVideoTrack ?? expectsPicture(item);
              if (videoTrack && shared.playSession.hlsLevel !== level) playedStreamNote.renditionChanged();
              shared.playSession.hlsLevel = level;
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
              shared.computerTracks?.syncStream();
            });
            instance.on(HlsLib.Events.LEVELS_UPDATED, refreshLevels);
            if (HlsLib.Events.SUBTITLE_TRACKS_UPDATED) {
              instance.on(HlsLib.Events.SUBTITLE_TRACKS_UPDATED, () => {
                if (playback.owns(target, generation)) shared.computerTracks?.syncStream();
              });
            }
            if (HlsLib.Events.SUBTITLE_TRACK_SWITCH) {
              instance.on(HlsLib.Events.SUBTITLE_TRACK_SWITCH, () => {
                if (playback.owns(target, generation)) shared.computerTracks?.syncStream();
              });
            }
            if (HlsLib.Events.SUBTITLE_TRACK_LOADED) {
              instance.on(HlsLib.Events.SUBTITLE_TRACK_LOADED, () => {
                if (playback.owns(target, generation)) shared.computerTracks?.syncStream();
              });
            }
            instance.loadSource(item.stream_url);
            instance.attachMedia(elements.video);
            instance.on(HlsLib.Events.ERROR, (_evt, data) => {
              if (data?.fatal && !shared.playSession.userPaused && playback.owns(target, generation)) {
                qualitySource.resumeAuto();
                shared.hlsRecoverySession?.handleFatal(data);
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
              const position = dashLiveNow(shared.dashSession) === false && target.currentTime > 0 ? target.currentTime : undefined;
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
          shared.dashSession = session;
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
        ctx.computer.setComputerSourceAttached(true);
      }
      elements.audio.hidden = true;
      if (stale() || !playback.owns(target, generation)) return;
      if (shared.computerPlayback?.kind === 'video') shared.computerTracks?.attach();
      else shared.computerTracks?.attachStream({ hls: shared.hlsInstance, dash: shared.dashSession });
      if (kind === 'hls' && !shared.computerPlayback?.hls && !shared.playSession.userPaused) {
        const bufferWait = new AbortController();
        shared.hlsStartupBuffer = bufferWait;
        syncPlaybackUi('video-buffering');
        await waitForHlsStartupBuffer(target, {
          owns: () => !stale() && playback.owns(target, generation),
          signal: bufferWait.signal,
        });
        if (shared.hlsStartupBuffer === bufferWait) shared.hlsStartupBuffer = null;
        if (stale() || !playback.owns(target, generation)) return;
      }
      if (shared.playSession.userPaused) {
        syncVideoClearance();
        setMediaPriority(false);
        syncPlaybackUi('paused-during-start');
        return;
      }
      // Recovery can already have requested play while the startup cushion filled.
      if (publicHls && hlsStartupAttempted
          && (shared.pendingPlay || !target.paused || shared.playSession.stopReason === 'NotAllowedError')) return;
      hlsStartupAttempted = publicHls;
      try {
        playbackStarted = await attemptMediaPlay(target);
      } catch (e) {
        if (pausedDuringStart(e, token)) {
          syncPlaybackUi('paused-during-start');
        } else if (playback.owns(target, generation)
            && (!shared.hlsRecoverySession?.isRecovering || e?.name === 'NotAllowedError')) {
          if (shared.computerPlayback) return ctx.computer.handleComputerMediaError(target, e);
          console.warn('video play() rejected:', e);
          noteStartFailure(e, token);
          if (e?.name === 'NotAllowedError' || !startWatch.failed(token)) {
            showBrokenState('Playback did not start. Press Play to retry.', { showNext: false, retry: true });
            // Autoplay rules are the browser's, not the station's: no result.
            const { currentItem } = shared;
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
        computerPlayback: shared.computerPlayback,
        partPlayback: shared.partPlayback,
        codec: shared.playSession.candidate?.codec || item._extra?.codec || '',
      });
      if (tryLiveMp3) {
        const mse = createLiveMp3Mse(elements.audio, item.stream_url, {
          onError: () => {
            if (stale() || !playback.owns(target, generation) || shared.mp3MseSession !== mse) return;
            if (!startWatch.failed(token)) failPlayback('Playback error');
          },
        });
        shared.mp3MseSession = mse;
        attachedLiveMp3 = await mse.start();
        if (stale() || !playback.owns(target, generation)) {
          if (shared.mp3MseSession === mse) destroyMp3Mse();
          else mse.destroy();
          return;
        }
        if (!attachedLiveMp3 && shared.mp3MseSession === mse) {
          destroyMp3Mse();
        }
      }
      if (!attachedLiveMp3) {
        elements.audio.src = item.stream_url;
      }
      ctx.computer.setComputerSourceAttached(true);
      if (stale() || !playback.owns(target, generation)) return;
      if ((shared.partPlayback || shared.computerPlayback) && shared.playSession.userPaused) {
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
          if (shared.computerPlayback) return ctx.computer.handleComputerMediaError(target, e);
          console.warn('audio play() rejected:', e);
          noteStartFailure(e, token);
          if (e?.name === 'NotAllowedError' || !startWatch.failed(token)) {
            showBrokenState('Playback did not start. Press Play to retry.', { showNext: false, retry: true });
            const { currentItem } = shared;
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

  return {
    loadHlsIfNeeded, attemptMediaPlay, destroyHls, destroyDash, destroyMp3Mse, attachStream,
    resumeEqualizerFromGesture, verifyEqualizerSignal,
    useElements(dom) { elements = dom.elements; },
    setVideoQuality(quality) { videoQuality = quality; },
    cancelSignalMonitor() { eqSignalMonitorToken++; },
  };
}
