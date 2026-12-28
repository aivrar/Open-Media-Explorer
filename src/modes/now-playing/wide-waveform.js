import {
  endMpvScrub, getMpvScrubPosition, getMpvSnapshot, isMpvPlaybackActive, isMpvScrubbing, noteMpvScrub,
} from '../../lib/mpv-playback.js';
import { chapterIndexAt, chapterSubtitle } from '../computer-chapters.js';
import { isComputerItem } from '../../lib/item-model.js';
import { interactiveSeekLimit } from '../../lib/player-waveform.js';
import { bindDurationToggle, fmtTime, seekArrowKey, updateDuration } from '../../lib/player-ui.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';

export function createWideWaveformController(ctx, { part, currentBookmarks }) {
  const { deps, doc, make, append, listen, setText, stops } = ctx;
  const wideWaveformBar = make('div', 'np-wide-waveform');
  wideWaveformBar.hidden = true;
  const wfCurrent = make('span', 'np-wf-time np-wf-current', null, '--:--');
  const wfWrap = make('div', 'np-wf-wrap');
  const wfCanvas = make('canvas', 'np-wf-canvas', { width: '640', height: '40', 'aria-hidden': 'true' });
  const wfSeek = make('input', 'np-wf-seek', {
    type: 'range', min: '0', max: '100', step: 'any', value: '0', 'aria-label': 'Seek position',
  });
  wfSeek.disabled = true;
  const wfHoverCard = make('div', 'waveform-hover-card', { 'aria-hidden': 'true' });
  wfHoverCard.hidden = true;
  append(wfWrap, wfCanvas, wfSeek, wfHoverCard);
  const wfDuration = make('button', 'np-wf-time np-wf-duration duration-toggle', { type: 'button' }, '--:--');
  stops.push(bindDurationToggle(wfDuration, syncWideWaveform));
  append(wideWaveformBar, wfCurrent, wfWrap, wfDuration);

  let wideVisible = false;
  /* -- Full-width waveform -- */
  let wideWaveform = null;
  let wideMediaWatching = false;
  let wfDurationSec = 0;
  let wfItemKey = '';
  let wfPointerId = null;
  let wfScrubbing = false;
  let partText = '';

  // HTML playback seeks on press and previews moves. MPV previews the whole
  // gesture and sends its only seek on release.
  let wfDrag = null;

  function startWideDrag(target, id) {
    const release = (event) => finishWideSeek(event);
    const win = doc?.defaultView ?? globalThis.window;
    const capture = { capture: true };
    doc?.addEventListener?.('pointerup', release, capture);
    doc?.addEventListener?.('pointercancel', release, capture);
    win?.addEventListener?.('blur', release);
    wfDrag = {
      itemKey: wfItemKey, target, committed: target, mpv: isMpvPlaybackActive(), id,
      unlisten: () => {
        doc?.removeEventListener?.('pointerup', release, capture);
        doc?.removeEventListener?.('pointercancel', release, capture);
        win?.removeEventListener?.('blur', release);
      },
    };
    if (!wfDrag.mpv) deps.beginSeekScrub?.();
  }

  function endWideDrag(commit) {
    const drag = wfDrag;
    if (!drag) return;
    wfDrag = null;
    drag.unlisten();
    const canCommit = Boolean(commit && drag.target != null && drag.itemKey === wfItemKey && wideVisible && !wfSeek.disabled);
    if (drag.mpv) {
      endMpvScrub(!canCommit, drag);
      return;
    }
    if (canCommit && drag.target !== drag.committed) {
      deps.seekToPosition(drag.target);
    }
    deps.endSeekScrub?.(canCommit ? { commit: true, target: drag.target } : { commit: false });
  }

  function resetWideScrub(commit = false) {
    const id = wfPointerId;
    wfPointerId = null;
    wideWaveform?.endPointer?.();
    wfScrubbing = false;
    endWideDrag(commit);
    try {
      if (id !== null && wfSeek.hasPointerCapture?.(id)) wfSeek.releasePointerCapture?.(id);
    } catch (_) {}
  }

  function setAppWideWaveform(visible) {
    const app = doc?.getElementById?.('app');
    if (!app?.dataset) return;
    if (visible) {
      if (app.dataset.wideWaveform !== 'true') app.dataset.wideWaveform = 'true';
    } else if ('wideWaveform' in app.dataset) {
      delete app.dataset.wideWaveform;
    }
  }

  const WIDE_MEDIA_EVENTS = ['timeupdate', 'seeked', 'durationchange', 'loadedmetadata'];
  function onWideMediaEvent() {
    if (!ctx.destroyed) syncWideWaveform();
  }
  function setWideMediaWatch(on) {
    const next = Boolean(on);
    if (next === wideMediaWatching) return;
    wideMediaWatching = next;
    for (const type of WIDE_MEDIA_EVENTS) {
      if (next) doc?.addEventListener?.(type, onWideMediaEvent, { capture: true });
      else doc?.removeEventListener?.(type, onWideMediaEvent, { capture: true });
    }
  }

  function syncWideBookmarks() {
    if (!wideWaveform) return;
    wideWaveform.setBookmarks(currentBookmarks());
  }

  const SEEKABLE_WIDE_TYPES = new Set(['audio', 'video', 'podcast', 'audiobook']);

  function syncChapterPart() {
    const chapters = ctx.current?._extra?.computer?.chapters;
    const live = chapters?.length ? deps.getPlaybackPosition?.() : null;
    let chapter = '';
    if (live?.itemId === ctx.current?.id && chapters?.length) {
      const position = wfScrubbing ? Number(wfSeek.value) : getMpvScrubPosition() ?? live.position;
      chapter = chapterSubtitle(chapters, chapterIndexAt(chapters, position));
    }
    const subtitle = [partText, chapter].filter(Boolean).join(' \u00b7 ');
    setText(part, subtitle);
    part.hidden = !subtitle;
  }

  function readSeekableInfo(item) {
    if (!item || isWebBookmarkItem(item) || item.delivery === 'browser') return null;
    const finiteKnown = isComputerItem(item) || item.delivery === 'on-demand';
    const live = deps.getPlaybackPosition?.();
    const matched = live && live.itemId === item.id ? live : null;
    if (!isComputerItem(item)) {
      if (item.delivery === 'live' || (!finiteKnown && (item.type === 'radio' || item.type === 'tv'))) return null;
      const barSeek = doc?.getElementById?.('player-seek');
      if ((!finiteKnown || matched) && barSeek?.classList?.contains?.('is-live')) return null;
    }
    const part = !isComputerItem(item) ? deps.getCurrentPart?.(item.id) : null;
    const partDur = Number(part?.parts?.[part.index]?.duration);
    const reported = isComputerItem(item)
      ? Number(item._extra?.computer?.duration)
      : (Number.isFinite(partDur) && partDur > 0 ? partDur : Number(item.duration));
    const liveDur = matched ? Number(matched.duration) : 0;
    const mpv = isComputerItem(item) && isMpvPlaybackActive();
    const total = Number.isFinite(liveDur) && liveDur > 0
      ? liveDur
      : (!mpv && Number.isFinite(reported) && reported > 0 ? reported : 0);
    if (!(total > 0) && !finiteKnown && !SEEKABLE_WIDE_TYPES.has(item.type)) return null;
    const position = matched && Number.isFinite(matched.position) && matched.position >= 0
      ? (total > 0 ? Math.min(total, matched.position) : 0)
      : 0;
    const seekable = matched?.seekable !== false && (!mpv || getMpvSnapshot()?.seekable !== false);
    return { position, duration: total, partIndex: part?.index ?? '', mpv, seekable };
  }

  function ensureWideWaveform() {
    if (wideWaveform) return wideWaveform;
    wideWaveform = deps.createWaveform({
      canvas: wfCanvas,
      seek: wfSeek,
      hoverCard: wfHoverCard,
      wide: true,
      doc,
      win: deps.win,
    });
    return wideWaveform;
  }

  function syncWideWaveform() {
    if (ctx.destroyed) return;
    const enabled = deps.getSettings?.()?.nowPlayingWideWaveform === true;
    const item = ctx.current;
    setWideMediaWatch(enabled || Boolean(item?._extra?.computer?.chapters?.length));
    const info = enabled ? readSeekableInfo(item) : null;
    const visible = Boolean(enabled && info);
    wideVisible = visible;
    wideWaveformBar.hidden = !visible;
    setAppWideWaveform(visible);
    if (!visible) {
      wfItemKey = '';
      resetWideScrub();
      wfDurationSec = 0;
      wfSeek.disabled = true;
      wfSeek.value = '0';
      setText(wfCurrent, '--:--');
      updateDuration(wfDuration, 0);
      if (wideWaveform) {
        wideWaveform.setItem(null);
        wideWaveform.setBookmarks([]);
        wideWaveform.setState({ enabled: false });
        if (!enabled) {
          wideWaveform.destroy();
          wideWaveform = null;
        }
      }
      syncChapterPart();
      return;
    }
    const nextItemKey = `${item.id}|${info.partIndex}`;
    if (nextItemKey !== wfItemKey) {
      wfItemKey = nextItemKey;
      resetWideScrub();
      wfSeek.value = '0';
    }
    const wf = ensureWideWaveform();
    const hasDuration = info.duration > 0;
    const canSeek = hasDuration && info.seekable;
    if (!canSeek || (wfDrag?.mpv && !info.mpv)) resetWideScrub();
    wfDurationSec = info.duration;
    wfSeek.disabled = !canSeek;
    wfSeek.min = '0';
    wfSeek.max = hasDuration ? String(info.duration) : '0';
    wfSeek.step = 'any';
    const position = info.mpv ? getMpvScrubPosition() ?? info.position : info.position;
    const pos = hasDuration ? (wfScrubbing ? Number(wfSeek.value) : position) : 0;
    if (!wfScrubbing || !hasDuration) wfSeek.value = String(pos);
    setText(wfCurrent, fmtTime(pos));
    updateDuration(wfDuration, info.duration, pos);
    wf.setItem(item);
    syncWideBookmarks();
    wf.setState({ enabled: canSeek, position: pos, total: info.duration });
    syncChapterPart();
  }

  function seekWidePointer(e, force = false) {
    if (!wideVisible || wfSeek.disabled) return false;
    if (!force && !wfDrag) return false;
    const total = wfDurationSec;
    const target = wideWaveform?.pointerTarget?.(e, total, force);
    if (target == null) return false;
    wfScrubbing = true;
    wfSeek.value = String(target);
    setText(wfCurrent, fmtTime(target));
    updateDuration(wfDuration, total, target);
    wideWaveform?.setState({ enabled: true, position: target, total });
    if (force) startWideDrag(target, e.pointerId);
    wfDrag.target = target;
    if (wfDrag.mpv) noteMpvScrub(target, wfDrag);
    else {
      if (force) deps.seekToPosition(target);
      syncChapterPart();
    }
    return Boolean(wfDrag);
  }

  listen(wfSeek, 'keydown', (event) => {
    if (wfSeek.disabled) return;
    const live = deps.getPlaybackPosition?.();
    const pos = live && live.itemId === ctx.current?.id && Number.isFinite(live.position) ? live.position : undefined;
    seekArrowKey(event, pos);
  });
  listen(wfSeek, 'pointerdown', (e) => {
    if (e.button !== 0 || e.isPrimary === false || wfSeek.disabled) return;
    if (wfDrag || isMpvScrubbing()) {
      e.preventDefault?.();
      return;
    }
    if (!wfSeek.classList.contains('is-waveform') || !seekWidePointer(e, true)) {
      if (isMpvPlaybackActive()) startWideDrag(null, e.pointerId);
      return;
    }
    e.preventDefault?.();
    wfSeek.focus?.({ preventScroll: true });
    if (e.pointerId != null) {
      wfPointerId = e.pointerId;
      try { wfSeek.setPointerCapture?.(e.pointerId); } catch (_) {}
    }
  });
  listen(wfSeek, 'pointermove', (e) => {
    if (wfPointerId === null || e.pointerId !== wfPointerId) return;
    if (wfSeek.disabled || !wfSeek.classList.contains('is-waveform')) return;
    seekWidePointer(e);
  });
  const suppressWideTouch = (e) => {
    if (!wfSeek.disabled && wfSeek.classList.contains('is-waveform')) e.preventDefault?.();
  };
  listen(wfSeek, 'touchstart', suppressWideTouch, { passive: false });
  listen(wfSeek, 'touchmove', suppressWideTouch, { passive: false });
  listen(wfSeek, 'input', (e) => {
    if (wfPointerId !== null || wfSeek.disabled) return;
    const total = wfDurationSec > 0 ? wfDurationSec : Number(wfSeek.max);
    if (!(total > 0)) return;
    if (!wfDrag && isMpvScrubbing()) return;
    wfScrubbing = true;
    const limit = wfDrag?.id != null ? interactiveSeekLimit(total) : total;
    const target = Math.max(0, Math.min(limit, Number(e.target.value) || 0));
    if (Number(wfSeek.value) !== target) wfSeek.value = String(target);
    setText(wfCurrent, fmtTime(target));
    updateDuration(wfDuration, total, target);
    wideWaveform?.setState({ enabled: true, position: target, total });
    if (isMpvPlaybackActive()) {
      if (!wfDrag) startWideDrag(null);
      wfDrag.target = target;
      noteMpvScrub(target, wfDrag);
    } else {
      deps.seekToPosition(target);
      syncChapterPart();
    }
  });
  const finishWideSeek = (e) => {
    const id = wfPointerId ?? wfDrag?.id;
    if (id != null && e?.pointerId != null && e.pointerId !== id) return;
    if (id != null && e?.type === 'change') return;
    if (!wfScrubbing && !wfDrag) return;
    if (wfPointerId !== null && e?.type === 'pointerup' && Number.isFinite(e.clientX)) seekWidePointer(e);
    const cancelled = e?.type === 'pointercancel' || e?.type === 'lostpointercapture' || e?.type === 'blur';
    resetWideScrub(!cancelled);
    syncWideWaveform();
  };
  listen(wfSeek, 'change', finishWideSeek);
  listen(wfSeek, 'pointerup', finishWideSeek);
  listen(wfSeek, 'pointercancel', finishWideSeek);
  listen(wfSeek, 'lostpointercapture', finishWideSeek);
  listen(wfSeek, 'blur', finishWideSeek);
  stops.push(() => {
    resetWideScrub();
    setWideMediaWatch(false);
    setAppWideWaveform(false);
    wideWaveform?.destroy?.();
    wideWaveform = null;
  });

  return {
    parts: { wideWaveformBar, wfCurrent, wfWrap, wfCanvas, wfSeek, wfHoverCard, wfDuration },
    syncWideBookmarks,
    syncWideWaveform,
    setPart(text) { partText = text; },
    refreshTheme() { wideWaveform?.refreshTheme?.(); },
  };
}
