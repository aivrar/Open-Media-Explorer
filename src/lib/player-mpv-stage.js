/** Native video stage geometry, reveal, transport sync and local file routing. */
import { getState, setCurrentItem, setPlaying, setStartingVideo } from './state.js';
import { eqPosition, overlapsDock } from './eq-placement.js';
import { repositionEqQuickMenu } from './eq-quick-menu.js';
import { isComputerItem } from './item-model.js';
import { DEDICATED_TAB_DEFS } from './layout-config.js';
import { normalizeChapters } from '../modes/computer-chapters.js';
import {
  setComputerQueue, computerQueueState, createComputerResume, moveComputerQueue,
} from './computer-play.js';
import { decideEmbeddedMpv, embeddedMpvDecision } from './mpv-client.js';
import {
  beginMpvPlayback, bindMpvPlayback, controlMpvPlayback, getMpvScrubPosition, getMpvSnapshot,
  isMpvPlaybackActive, isMpvScrubbing, releaseMpvPlayback, syncMpvSurface,
} from './mpv-playback.js';
import { currentComputerPin, effectiveItemEq } from './eq-computer-pins.js';
import { isEqCurveActive, loadEqState } from './eq-store.js';
import { cancelScheduledCheck } from './best-stream-auto.js';
import { applyMpvTransport, $, fmtTime, updateDuration } from './player-ui.js';
import { FIRST_FRAME_SAFETY_MS } from './video-veil.js';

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
    || open('.category-menu, .layout-popover, .eq-quick-menu, #np-options, .np-wiki-editor, [role="menu"]:not([popover]), '
      + '.computer-folders[data-floating="true"], .drop-hint, .persistence-notice, .favorite-undo-toast', true)
    || open(':popover-open', true);
}

export function readMpvStageBounds(dock = $('video-dock'), video, mode = getState().mode, mpvOpening = null) {
  const dpr = clampDpr(globalThis.devicePixelRatio);
  const hidden = { left: 0, top: 0, width: 0, height: 0, dpr, visible: false };
  const { innerWidth: viewport_w, innerHeight: viewport_h } = window;
  const full = globalThis.document?.fullscreenElement;
  const fullscreen = Boolean(dock && full === dock);
  const surface = DEDICATED_TAB_DEFS[mode]?.target;
  const narrowDetail = (mode === 'library' || surface === 'library-surface') && viewport_w > 0 && viewport_w <= 980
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
    // A WebView overlay cannot paint over the native HWND. Extend the
    // existing exit-button cutout only while the adjoining HUD is visible.
    const hud = dock.querySelector?.('.video-volume-hud:not([hidden])')?.getBoundingClientRect?.();
    return {
      left: 0, top: 0, width: viewport_w, height: viewport_h, dpr, viewport_w, viewport_h,
      visible: true, corner_radius: 0,
      controls_w: Math.min(viewport_w, (exit?.width || 32) + (hud?.width || 0)),
      controls_h: Math.min(viewport_h / 2, Math.max(exit?.height || 32, hud?.height || 0)),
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
  const rail = (mode === 'computer' || surface === 'computer-surface')
    && (dock.dataset?.dockPosition ?? 'bottom-right') === 'bottom-right';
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
  // Only extend a contiguous row. A narrow dock can keep its normal
  // button cutout with the HUD behind the native picture.
  const hud = dock.querySelector?.('.video-volume-hud:not([hidden])')?.getBoundingClientRect?.();
  if (buttons.length && hud?.width > 0 && hud.height >= 16 && hud.left >= left + 8
      && Math.abs(hud.right - edge) <= epsilon && Math.abs(hud.top - stage.top) <= epsilon
      && Math.abs(hud.height - buttonHeight) <= epsilon) edge = hud.left;
  const corner = buttons.length ? {
    controls_w: left + width - Math.max(left, edge),
    controls_h: Math.min(top + height, stage.top + buttonHeight) - top,
  } : {};
  return { ...bounds, ...corner };
}

export function pictureRatio(metadata) {
  const { display_aspect, width, height, rotation } = metadata || {};
  if (Number.isFinite(display_aspect) && display_aspect > 0) return display_aspect;
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(height) || height <= 0) return null;
  return rotation === 90 || rotation === 270 ? height / width : width / height;
}

export function createMpvStageController(ctx) {
  const {
    shared, nowPlaying, applyPictureAspect, mpvAudioBridge, audioSignal, updateComputerChapters, syncPlayerSilence,
    setMediaAdvancing, cancelPendingResolution, startOutcome, startWatch, clearAudioStarts,
    invalidatePlaybackOwnership, clearMedia, playbackAllowed, newPlaySession, stop, switchToPinnedVideo,
    togglePlay, playItem, canAdvanceAfterTrack,
  } = ctx;
  const { shownTitle, setMeta, clearComputerTrackMessage } = ctx.ui;
  const { setVideoClearance, showVideo, reserveTunerVideoSpace } = ctx.videoDock;
  const { syncBarWaveform, syncPartControls, syncPlaybackUi, setClockText } = ctx.transport;
  const {
    syncSkipAndFlipControls, resetVideoTracks, syncHtmlVideoFlip, applyLocalVideoFlip,
  } = ctx.videoFlip;
  const { rememberPlayingItem, stallWatchdog, cancelReconnect } = ctx.reconnect;
  const { browserAudioBridge, claimAudioFocusForNative } = ctx.browserSync;
  const { rememberCurrentPosition, releaseRelay } = ctx.streamResolution;
  const { setCommercial } = ctx.commercial;
  const { destroyHls, destroyDash } = ctx.streamLoader;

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
    ctx.videoDock.cancelVideoFade?.();
    // A switch without catalog dimensions can keep the previous shape under
    // the veil. A fresh dock falls back to the normal 16:9 slot.
    const ratio = pictureRatio(item._extra?.computer);
    mpvOpening = { ready: false, catalogRatio: ratio };
    if (ratio || !app?.classList.contains('has-video')) applyPictureAspect(ratio);
    setVideoClearance();
    app?.classList.add('has-video', 'is-mpv', 'video-switching');
    shared.elements.video.hidden = false;
    shared.videoVeil.showSwitching({ caption: loadingCaption(item), immediate: true });
  }

  function revealMpvStage() {
    if (!mpvOpening?.ready || !isMpvPlaybackActive()) return;
    cancelMpvOpening();
    $('app')?.classList.remove('video-switching');
    shared.videoVeil.clear();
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
    shared.mpvLoopbackAvailable = false;
    mpvAudioBridge.release();
    audioSignal.refresh();
    ctx.videoFlip.invalidateFlip();
    cancelMpvOpening();
    const app = $('app');
    app?.classList.remove('is-mpv');
    $('video-dock')?.toggleAttribute?.('data-mpv-clipped', false);
    $('video-dock')?.toggleAttribute?.('data-mpv-blocked', false);
    if (!shared.elements?.video) return;
    shared.cancelBarScrub?.();
    syncBarWaveform(null);
    shared.elements.seek.disabled = true;
    shared.elements.seek.value = '0';
    updateDuration(shared.elements.dur, 0);
    syncSkipAndFlipControls();
    if (!keepVideo) {
      applyPictureAspect(null);
      showVideo(false, { immediate: true });
    }
  }

  function syncMpvPlaybackUi() {
    const snap = getMpvSnapshot() || {};
    syncMpvPicture(snap);
    const { playing, hasDuration, shown, duration } = applyMpvTransport(shared.elements, shared.bar, snap, {
      opening: Boolean(mpvOpening) && snap.eof !== true,
      scrubbing: isMpvScrubbing(),
      scrubPosition: getMpvScrubPosition(),
    });
    // Adoption can still be buffering. Wait for native transport confirmation.
    if (playing && !snap.error && !snap.buffering) rememberPlayingItem();
    ctx.videoFlip.syncMpvFlip(snap.flip_h);

    syncSkipAndFlipControls();
    const metadata = shared.currentItem?._extra?.computer;
    // The catalog probe may finish after playback starts.
    if (metadata && (!metadata.chapters?.length || metadata.chapters === shared.embeddedChapters)) {
      shared.embeddedChapters = updateComputerChapters(normalizeChapters(snap.chapters, hasDuration ? duration : Infinity));
    }
    // Buffering can drop the playing flag before the next native frame.
    // An outgoing poll must not overwrite a newer selection's opening state.
    const starting = getState().startingVideoId;
    if (!starting || starting === shared.currentItem?.id) syncStartingVideo(snap);
    shared.mpvLoopbackAvailable = snap.loopback_available === true;
    if (playing) browserAudioBridge.release();
    else mpvAudioBridge.release();
    if (getState().isPlaying !== playing) setPlaying(playing);
    syncPlayerSilence();
    audioSignal.refresh();
    setMediaAdvancing(playing);
    syncPartControls();
    syncBarWaveform(hasDuration ? shared.currentItem : null, shown, duration);
    if (!hasDuration) shared.cancelBarScrub?.();
  }

  function selectMpvItem(item, start) {
    shared.embeddedChapters = null;
    shared.currentItem = item;
    shared.computerPlayback = null;
    shared.computerStartAt = start;
    shared.computerRetryConvert = false;
    shared.playbackProblem = null;
    shared.playSession.userPaused = false;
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
    shared.computerTracks?.setMpvTracks(snapshot, {
      onAudio: (id) => { void controlMpvPlayback({ action: 'audio_track', id }); },
      onSubtitle: (id) => { void controlMpvPlayback({ action: 'sub_track', id }); },
    });
    syncMpvPlaybackUi();
  }

  function silenceHtmlForMpv() {
    ctx.videoFlip.invalidateFlip();
    resetVideoTracks();
    syncHtmlVideoFlip(false);
    claimAudioFocusForNative();
    rememberCurrentPosition();
    setCommercial(false, { immediate: true });
    ctx.commercial.setLiveVideoShown(false);

    ctx.reconnect.notePlaybackAction();
    ctx.computer.clearPendingComputerStart();
    ctx.computer.discardComputerStandby();
    cancelPendingResolution();
    cancelScheduledCheck();
    nowPlaying.stop();
    stallWatchdog.stop();
    cancelReconnect();
    ctx.computer.clearComputerVideoStart();
    clearComputerTrackMessage();
    releaseRelay(0);
    ctx.computer.releaseComputerSession();
    shared.partPlayback = null;
    shared.pendingPartResume = null;
    shared.computerPlayback = null;
    startOutcome.cancel();
    startWatch.end();
    clearAudioStarts();
    invalidatePlaybackOwnership();
    destroyHls();
    destroyDash();
    if (shared.elements?.audio) clearMedia(shared.elements.audio);
    if (shared.elements?.standby) clearMedia(shared.elements.standby);
    if (shared.elements?.video) clearMedia(shared.elements.video);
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
    if (selection !== shared.selectionSequence || !playbackAllowed(item)) return 'handled';
    if (needsPinnedVideoEq(item)) return 'skip';
    const itemId = ready && getState().settings.useMpvForLocalVideo !== false ? computerMpvId(item) : '';
    if (!itemId || !shared.elements) {
      releaseMpvPlayback();
      return 'skip';
    }
    silenceHtmlForMpv();
    const myToken = ++shared.playToken;
    shared.playSession = newPlaySession(myToken);
    setComputerQueue(options.computerQueue || null);
    const reported = Number(item._extra?.computer?.duration);
    const knownDuration = Number.isFinite(reported) && reported > 0 ? reported : undefined;
    const mpvResume = createComputerResume(item, 'video', knownDuration);
    let start = Number(options.startAt);
    if (!Number.isFinite(start) || start < 0) start = mpvResume.startPosition(knownDuration);
    if (!Number.isFinite(start) || start < 0) start = 0;
    const volume = ctx.effectiveMpvVolume();
    const muted = ctx.isMuted();
    selectMpvItem(item, start);
    showMpvStage(item);
    shared.setPictureItem(item);
    if (selection !== shared.selectionSequence || !playbackAllowed(item)) {
      if (selection === shared.selectionSequence) stop();
      return 'handled';
    }
    const flipAtLoad = ctx.videoFlip.flipped;
    const loading = beginMpvPlayback({
      picture: shared.setPictureItem.picture,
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
      still: () => shared.playToken === myToken && selection === shared.selectionSequence && playbackAllowed(item),
      adopt(snapshot) {
        shared.routingComputerSelection = 0;
        // Preserve a toggle made during load before the first transport sync.
        if (flipAtLoad !== ctx.videoFlip.flipped) applyLocalVideoFlip(ctx.videoFlip.flipped);
        else ctx.videoFlip.adoptMpvFlip(snapshot?.flip_h);
        // User adjustments made while load was pending only reached the
        // local controls. This session can now receive their latest values.
        const latestVolume = ctx.effectiveMpvVolume();
        const latestMuted = ctx.isMuted();
        if (latestVolume !== volume) void controlMpvPlayback({ action: 'volume', value: latestVolume });
        if (latestMuted !== muted) void controlMpvPlayback({ action: 'mute', muted: latestMuted });
        adoptMpvItem(snapshot);
      },
    });
    syncPlaybackUi('mpv-opening');
    const result = await loading;
    if (result === 'started' && selection === shared.selectionSequence && !getMpvSnapshot()?.paused && needsPinnedVideoEq(item)) {
      await switchToPinnedVideo();
    }
    return result === 'fallback' ? 'fallback' : 'handled';
  }

  function syncStartingVideo(snap = isMpvPlaybackActive() && getMpvSnapshot()) {
    const video = isComputerItem(shared.currentItem) && shared.currentItem.type === 'video';
    const waiting = snap ? (mpvOpening || snap.buffering) && !snap.paused && !snap.eof : shared.playSession.videoStarting;
    setStartingVideo(video && waiting && !shared.playSession.userPaused && !shared.playbackProblem ? shared.currentItem.id : null);
  }

  function bindStage() {
    bindMpvPlayback({
      stageRect: ctx.readMpvStageBounds,
      onSurfaceShown: revealMpvStage,
      awaitingSurface: () => mpvOpening?.ready,
      overlayOpen: mpvOverlayOpen,
      toggleFullscreen: () => shared.dockFullscreen?.toggle?.(),
      togglePlay: () => { togglePlay().catch(() => {}); },
      hideStage: hideMpvStage,
      clearTracks: () => shared.computerTracks?.clearMpvTracks?.(),
      syncTransport: () => { if (shared.elements) syncMpvPlaybackUi(); },
      syncScrub: (target) => {
        const total = Number(shared.elements.seek.max);
        shared.elements.seek.value = String(target);
        setClockText(shared.elements.time, fmtTime(target));
        updateDuration(shared.elements.dur, total, target);
        shared.playerWaveform?.setState({ enabled: true, position: target, total });
        if (shared.currentItem?._extra?.computer?.chapters?.length) syncPartControls();
      },
      syncTracks: (status) => shared.computerTracks?.setMpvTracks?.(status, {
        onAudio: (id) => { void controlMpvPlayback({ action: 'audio_track', id }); },
        onSubtitle: (id) => { void controlMpvPlayback({ action: 'sub_track', id }); },
      }),
      onDisconnect: (status) => {
        const item = shared.currentItem;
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
        const selection = shared.selectionSequence;
        void advanced.catch(() => { if (selection === shared.selectionSequence) stop(); });
      },
    });
  }

  return {
    syncMpvPlaybackUi, syncStartingVideo, mpvWouldHandle, routeComputerVideoToMpv, loadingCaption,
    needsPinnedVideoEq, bindStage,
    get opening() { return mpvOpening; },
  };
}
