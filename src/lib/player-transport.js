/** Playback state, clocks, seeking, waveform, chapters and part controls. */
import { getState, setPlaying, setStartingVideo, emit } from './state.js';
import { isComputerItem } from './item-model.js';
import { chapterSteps } from '../modes/computer-chapters.js';
import {
  computerQueueState, computerShuffleTitle, describeComputerShuffleScope, isComputerShuffle,
  onComputerShuffleChange,
} from './computer-play.js';
import { listBookBookmarks, onBookBookmarksChange } from './book-bookmarks.js';
import { getBrowserTimeline } from './browser-client.js';
import { getMpvScrubPosition, getMpvSnapshot, isMpvPlaybackActive } from './mpv-playback.js';
import { fmtTime, updateDuration } from './player-ui.js';
import {
  canPauseVideoBuffer, hasSeekableLength, dashLiveNow, mediaTimeline, playedSeconds, listedLive,
} from './player-timeline.js';

export function createPlayerTransport(ctx) {
  const {
    shared, playback, getActiveEl, tunerPlaybackStatus, setMediaAdvancing, isBrowserLeadingBar,
    activeStreamKind,
  } = ctx;
  const { syncSkipAndFlipControls } = ctx.videoFlip;
  const { setCommercial } = ctx.commercial;
  const { showsItemLine, setMetaText } = ctx.ui;

  // A click-drag on a seek bar (bottom bar or Now Playing) is under way. The
  // playhead only moves when the button is let go, so a file that reaches its
  // own end meanwhile waits for the release instead of jumping to the next one.
  let seekScrubs = 0;
  let heldScrubEnd = null;

  function beginSeekScrub() {
    seekScrubs += 1;
  }

  function endSeekScrub(options = null) {
    if (seekScrubs > 0) seekScrubs -= 1;
    if (seekScrubs > 0 || !heldScrubEnd) return;
    const { el, finish, generation } = heldScrubEnd;
    heldScrubEnd = null;
    if (playback.generation !== generation || el !== getActiveEl()) return;
    const rawDuration = shared.computerPlayback ? ctx.computer.computerDuration(el) : Number(el.duration);
    const duration = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    const endMargin = Math.min(0.05, duration * 0.05);
    let position = shared.computerPlayback ? ctx.computer.computerPosition(el) : Number(el.currentTime);
    const commitTarget = options?.commit === true && Number.isFinite(options.target) ? options.target : null;
    if (commitTarget != null && duration > 0 && commitTarget < duration - endMargin
        && !(position < duration - endMargin) && !el.error) {
      ctx.computer.seekFromControls(el, commitTarget);
      position = shared.computerPlayback ? ctx.computer.computerPosition(el) : Number(el.currentTime);
    }
    if (duration > 0 && position < duration - endMargin) {
      // The release moved the playhead back from the end: carry on playing.
      if (!shared.playSession.userPaused && !el.error) ctx.streamLoader.attemptMediaPlay(el).catch(() => {});
      return;
    }
    finish();
  }

  function holdEndDuringScrub(el, finish) {
    if (seekScrubs <= 0) return false;
    heldScrubEnd = { el, finish, generation: playback.generation };
    return true;
  }

  let displayedChapters = null;
  let chapterIndex = -1;

  let waveformBookKey = null;
  let waveformFileId = null;
  let unsubscribeWaveformBookmarks = null;

  function syncWaveformBookmarks(item, force = false) {
    if (!shared.playerWaveform) return;
    const bookKey = isComputerItem(item) ? item._extra?.computer?.bookKey || null : null;
    const fileId = bookKey ? item.id : null;
    if (!force && bookKey === waveformBookKey && fileId === waveformFileId) return;
    waveformBookKey = bookKey;
    waveformFileId = fileId;
    shared.playerWaveform.setBookmarks(bookKey ? listBookBookmarks(bookKey).filter(mark => mark.fileId === fileId) : []);
  }

  function syncBarWaveform(item, position = 0, total = 0) {
    shared.playerWaveform?.setItem(item);
    syncWaveformBookmarks(item);
    shared.playerWaveform?.setState({ enabled: Boolean(item), position, total });
  }

  // Only observed evidence changes delivery. In particular, an unknown
  // duration can look live in the controls while capture is still checking.
  let timelineNote = null;

  function noteTimeline(delivery = 'unknown') {
    if (isComputerItem(shared.currentItem)) return;
    const itemId = shared.currentItem?.id || '';
    const session = shared.playToken;
    const stream = shared.playSession.candidate;
    if (timelineNote?.session === session && timelineNote.stream === stream
        && timelineNote.delivery === delivery) return;
    timelineNote = { session, stream, delivery };
    emit('media-timeline', { itemId, delivery });
  }

  // timeupdate fires several times a second; the shown second changes once.
  // Writing the same text still replaces the text node, so skip that.
  function setClockText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  /** The only writer of global playback state, play/pause affordances, and seek UI. */
  function syncPlaybackUi(reason = 'sync') {
    if (!shared.elements) return;
    if (isMpvPlaybackActive()) {
      ctx.mpvStage.syncMpvPlaybackUi();
      return;
    }
    const el = playback.activeElement;
    if (el?.ended && getState().isPlaying && ctx.computer.readyComputerStandby(el)) return;
    const hasSource = Boolean(el && (el.src || el.currentSrc || shared.hlsInstance || shared.dashSession));
    const isPlaying = Boolean(
      el && hasSource && !shared.playbackProblem && !el.paused && !el.ended
    );

    if (getState().isPlaying !== isPlaying) setPlaying(isPlaying);
    if (shared.currentItem?.id === getState().startingVideoId
        && (isPlaying || shared.playbackProblem || shared.playSession.userPaused || shared.playSession.videoAutoplayBlocked)) {
      setStartingVideo(null);
    }
    if (getState().mode === 'tuner') {
      const status = tunerPlaybackStatus();
      if (status !== shared.lastTunerStatus) {
        shared.lastTunerStatus = status;
        emit('tuner-playback-status', status);
      }
    }
    // Not playing is never advancing; only `playing` sets it (bindMediaEvents).
    if (!isPlaying) setMediaAdvancing(false);
    if (!isBrowserLeadingBar()) {
      const canPause = isPlaying || canPauseVideoBuffer(shared.playSession, getActiveEl, ctx.reconnect.waitingForVideoFrame);
      shared.elements.iconPlay.toggleAttribute('hidden', canPause);
      shared.elements.iconPause.toggleAttribute('hidden', !canPause);
      const action = canPause ? 'Pause' : 'Play';
      shared.elements.play.title = action;
      shared.elements.play.setAttribute('aria-label', action);
      shared.elements.play.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
      // A reconnecting or given-up live stream keeps Play available even after its
      // media was torn down: pressing it runs the full rebuild.
      const canRetry = Boolean(shared.currentItem && (shared.playSession.pausedBeforeLoad || shared.playbackProblem?.retry || ctx.computer.canRestartComputerSession()));
      // Keep the control in place while connecting. A loading video can
      // already be paused. Hiding the control narrowed the controls
      // column, so the whole bar (title, sound meter, times) jumped sideways and
      // back on every station change, for example each step of the Tuner dial.
      const switching = Boolean(shared.currentItem && !hasSource && !shared.playbackProblem);
      shared.elements.play.hidden = !shared.currentItem || (!hasSource && !canRetry && !switching);
      shared.elements.play.disabled = Boolean(shared.pendingPartResume || (!canPause && !hasSource && !canRetry));
    }
    // `play` can fire before a stream has buffered its first data. The first
    // `playing` event initializes lastTime and ends the startup cue.
    const connecting = Boolean(shared.currentItem && !isComputerItem(shared.currentItem) && !shared.pendingPartResume
      && !isBrowserLeadingBar() && !shared.playbackProblem && !shared.playSession.userPaused && shared.playSession.lastTime == null);
    shared.bar?.classList.toggle('is-connecting', connecting);
    if (connecting) shared.elements.play.setAttribute('aria-busy', 'true');
    else shared.elements.play.removeAttribute?.('aria-busy');
    syncPartControls();

    let liveVideo = false;
    if (el) {
      shared.browserSeeking = false;
      const duration = ctx.computer.computerDuration(el);
      const position = shared.computerPlayback?.finished && hasSeekableLength(duration)
        ? duration : ctx.computer.computerPosition(el);
      const dashLive = dashLiveNow(shared.dashSession);
      const nativeHls = !shared.hlsInstance && activeStreamKind() === 'hls';
      const hlsLive = nativeHls && hasSeekableLength(el.duration)
        ? !el.seekable?.length : shared.playSession.hlsLive;
      const timeline = mediaTimeline({
        duration,
        delivery: shared.currentItem?.delivery,
        type: shared.currentItem?.type,
        hlsLive,
        dashLive,
        durationGrowing: shared.playSession.lengthGrowth?.growing === true,
        // Played by the element itself: no hls.js or dash.js to say live or not.
        direct: !shared.hlsInstance && !shared.dashSession,
      });
      liveVideo = el === shared.elements.video && !el.hidden && timeline.live;
      const manifestLive = hlsLive ?? dashLive;
      if (manifestLive != null) noteTimeline(manifestLive ? 'live' : 'on-demand');
      else if (el.duration === Infinity || shared.playSession.lengthGrowth?.growing) noteTimeline('live');
      else if (!shared.hlsInstance && !shared.dashSession && (hasSeekableLength(el.duration) || hasSeekableLength(shared.playSession.duration))) {
        noteTimeline('on-demand');
      } else noteTimeline();
      // Live: the time played, never the stream's own position.
      // While the seek bar is dragged the clock follows the pointer.
      const shownPosition = el.__seeking && Number.isFinite(Number(shared.elements.seek.value))
        ? Number(shared.elements.seek.value) : position;
      setClockText(shared.elements.time, fmtTime(timeline.live ? playedSeconds(shared.currentItem) : shownPosition));
      const withLength = timeline.seekable;
      // A live stream (internet radio, live TV) cannot be moved along: its
      // seek bar and the empty length beside it are not shown. They keep their
      // space (visibility only), so nothing in the bar moves. An item listed as
      // on demand keeps its seek bar from the press of Play on, disabled until
      // its length is known, so the bar does not show, go and come back. Not
      // when its length turns out to be endless: that bar could never be used.
      const { currentItem } = shared;
      const showSeek = withLength
        || (currentItem?.delivery === 'on-demand' && el.duration !== Infinity);
      shared.elements.seek.classList.toggle('is-no-length', !showSeek);
      shared.elements.dur.classList.toggle('is-no-length', !showSeek);
      // Live: on a wide bar the name column takes the seek bar's room (base.css).
      shared.elements.seek.classList.toggle('is-live', timeline.live);
      if (withLength) {
        shared.elements.seek.disabled = false;
        updateDuration(shared.elements.dur, duration, shownPosition);
        shared.elements.seek.step = 'any';
        shared.elements.seek.max = String(duration);
        if (!el.__seeking) shared.elements.seek.value = String(position);
      } else {
        if (el.__seeking) shared.cancelBarScrub?.();
        shared.elements.seek.disabled = true;
        updateDuration(shared.elements.dur, 0);
        shared.elements.seek.value = '0';
      }
      const useWaveform = Boolean(shared.currentItem && showSeek && !timeline.live);
      syncBarWaveform(useWaveform ? shared.currentItem : null, shownPosition, withLength ? duration : 0);
    } else if (isBrowserLeadingBar()) {
      const bt = getBrowserTimeline();
      if (bt.seekable && bt.duration > 0) {
        shared.elements.seek.classList.remove('is-no-length', 'is-live');
        shared.elements.dur.classList.remove('is-no-length');
        shared.elements.seek.disabled = false;
        shared.elements.seek.step = 'any';
        shared.elements.seek.max = String(bt.duration);
        const shownPos = shared.browserSeeking ? Number(shared.elements.seek.value) : bt.position;
        if (!shared.browserSeeking) shared.elements.seek.value = String(bt.position);
        setClockText(shared.elements.time, fmtTime(shownPos));
        updateDuration(shared.elements.dur, bt.duration, shownPos);
      } else if (bt.live) {
        shared.browserSeeking = false;
        shared.elements.seek.classList.add('is-no-length', 'is-live');
        shared.elements.dur.classList.add('is-no-length');
        shared.elements.seek.disabled = true;
        shared.elements.seek.value = '0';
        setClockText(shared.elements.time, bt.position > 0 ? fmtTime(bt.position) : '--:--');
        updateDuration(shared.elements.dur, 0);
      } else {
        shared.browserSeeking = false;
        shared.elements.seek.classList.remove('is-no-length', 'is-live');
        shared.elements.dur.classList.remove('is-no-length');
        setClockText(shared.elements.time, '--:--');
        updateDuration(shared.elements.dur, 0);
        shared.elements.seek.disabled = true;
        shared.elements.seek.value = '0';
      }
      syncBarWaveform(null);
    } else if (shared.currentItem && listedLive(shared.currentItem.delivery, shared.currentItem.type)) {
      shared.browserSeeking = false;
      // No media yet (connecting, switching, reconnecting, or a start that
      // failed) for an item listed as live: the bar looks as it will once the
      // stream plays, so no seek bar shows and then goes.
      shared.elements.seek.classList.add('is-no-length');
      shared.elements.dur.classList.add('is-no-length');
      shared.elements.seek.classList.add('is-live');
      setClockText(shared.elements.time, fmtTime(playedSeconds(shared.currentItem)));
      updateDuration(shared.elements.dur, 0);
      shared.elements.seek.disabled = true;
      shared.elements.seek.value = '0';
      syncBarWaveform(null);
    } else {
      shared.browserSeeking = false;
      shared.elements.seek.classList.remove('is-no-length');
      shared.elements.dur.classList.remove('is-no-length');
      shared.elements.seek.classList.remove('is-live');
      setClockText(shared.elements.time, '--:--');
      updateDuration(shared.elements.dur, 0);
      shared.elements.seek.disabled = true;
      shared.elements.seek.value = '0';
      syncBarWaveform(null);
    }
    syncSkipAndFlipControls();
    if (!el) noteTimeline();
    shared.elements.video.classList.toggle('is-live-video', liveVideo);
    const liveTv = liveVideo && shared.currentItem?.type === 'tv';
    if (liveTv !== ctx.commercial.liveVideoShown) ctx.commercial.setLiveVideoShown(liveTv);
    if (ctx.commercial.active && el && !liveTv) setCommercial(false, { immediate: true });

    const mediaSession = globalThis.navigator?.mediaSession;
    if (mediaSession && 'playbackState' in mediaSession) {
      try {
        mediaSession.playbackState = !el && !(shared.currentItem && shared.playSession.pausedBeforeLoad) ? 'none' : (isPlaying ? 'playing' : 'paused');
      } catch (_) {}
    }
    ctx.syncNowPlaying();
    return reason;
  }

  function syncShuffleControl() {
    const button = shared.elements?.shuffle;
    if (!button) return;
    button.hidden = !isComputerItem(shared.currentItem) || Boolean(shared.partPlayback)
      || shared.currentItem._extra?.computer?.kind === 'Audiobook' || computerQueueState()?.bookKey != null;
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
    const local = isComputerItem(shared.currentItem);
    const selection = local ? computerQueueState() : shared.partPlayback;
    const count = selection?.parts?.length ?? selection?.entries?.length ?? 0;
    const multi = count > 1;
    const localQueue = local && multi;
    const chapters = local ? shared.currentItem._extra?.computer?.chapters : null;
    const active = local ? getActiveEl() : null;
    const mpvOn = local && isMpvPlaybackActive();
    const mpvPosition = mpvOn ? getMpvScrubPosition() ?? getMpvSnapshot()?.position : null;
    const position = mpvOn ? mpvPosition : active?.__seeking ? Number(shared.elements.seek.value)
      : active && !active.error ? ctx.computer.computerPosition(active) : null;
    const steps = chapters?.length && Number.isFinite(position) && chapterSteps(chapters, position);
    const chapterControls = Boolean(steps && !multi);
    const show = multi || chapterControls;
    if (displayedChapters !== chapters || chapterIndex !== (steps?.index ?? -1)) {
      displayedChapters = chapters;
      chapterIndex = steps?.index ?? -1;
      if (local && showsItemLine()) setMetaText(shared.currentItem);
    }
    if (shared.elements.previousPartSlot) shared.elements.previousPartSlot.hidden = !show;
    if (shared.elements.nextPartSlot) shared.elements.nextPartSlot.hidden = !show;
    if (shared.elements.previousPart) {
      shared.elements.previousPart.hidden = !show;
      const cueRestart = mpvOn
        ? Number.isFinite(mpvPosition) && mpvPosition - (shared.currentItem?._extra?.computer?.cueStart ?? 0) > 3
        : (active && ctx.computer.computerPosition(active) - (shared.currentItem?._extra?.computer?.cueStart ?? 0) > 3 && !active.error);
      const previousDisabled = chapterControls
        ? (mpvOn ? steps.previous == null : active?.error || steps.previous == null)
        : !multi || (selection.index === 0 && !cueRestart);
      if (shared.elements.previousPart.disabled !== Boolean(previousDisabled)) shared.elements.previousPart.disabled = Boolean(previousDisabled);
      shared.elements.nextPart.hidden = !show;
      shared.elements.nextPart.disabled = chapterControls
        ? Boolean((!mpvOn && active?.error) || steps.next == null)
        : !multi || selection.index === count - 1;
      const suffix = chapterControls ? ' chapter' : localQueue ? '' : ' part';
      if (shared.elements.previousPart.title !== `Previous${suffix}`) {
        for (const [button, label] of [[shared.elements.previousPart, 'Previous'], [shared.elements.nextPart, 'Next']]) {
          button.title = label + suffix;
          button.setAttribute('aria-label', button.title);
        }
      }
    }
    if (shared.elements.resumeActions) {
      const wasHidden = shared.elements.resumeActions.hidden;
      shared.elements.resumeActions.hidden = !shared.pendingPartResume;
      if (shared.pendingPartResume) {
        shared.elements.resumePart.textContent = shared.pendingPartResume.label;
        if (wasHidden) shared.elements.resumePart.focus?.();
      }
    }
  }

  let unsubscribeShuffle = null;
  function bindTransport() {
    waveformBookKey = waveformFileId = null;
    unsubscribeWaveformBookmarks?.();
    unsubscribeWaveformBookmarks = onBookBookmarksChange(bookKey => {
      if (waveformBookKey && (!bookKey || bookKey === waveformBookKey)) syncWaveformBookmarks(shared.currentItem, true);
    });
    unsubscribeShuffle?.();
    unsubscribeShuffle = onComputerShuffleChange(syncShuffleControl);
  }

  return {
    syncPlaybackUi, syncPartControls, holdEndDuringScrub, syncBarWaveform, beginSeekScrub, endSeekScrub,
    setClockText, bindTransport,
    get scrubbing() { return seekScrubs > 0; },
    clearHeldEnd() { heldScrubEnd = null; },
    get chapterIndex() {
      return displayedChapters === shared.currentItem?._extra?.computer?.chapters ? chapterIndex : -1;
    },
  };
}
