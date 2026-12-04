/**
 * Stylish waveform scrubber for finite / on-demand media in the bottom player bar.
 *
 * Layered directly behind the native <input id="player-seek" type="range"> so
 * clicking, dragging, touch scrubbing, keyboard navigation, and screen-reader
 * semantics remain 100% native while finite files show a crisp waveform.
 *
 * - Live broadcasts never activate the waveform.
 * - Local Computer files fetch real FFmpeg-extracted peaks from
 *   /api/v1/computer/waveform/<id> (aborted immediately on track switch).
 * - Remote on-demand files (and Computer files during the ~50 ms decode) show a
 *   deterministic, musical silhouette seeded by item ID with zero extra bandwidth.
 * - Draws strictly on demand (progress, hover, resize, theme) with zero idle loops.
 */

import { loadComputerWaveform } from './computer-client.js';
import { isComputerItem } from './item-model.js';
import { chapterIndexAt, normalizeChapters } from '../modes/computer-chapters.js';

const DEFAULT_BARS = 120;
const PEAK_CACHE_LIMIT = 64;

function hashString(text) {
  let h = 2166136261 >>> 0;
  const str = String(text || 'world-media');
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/** Deterministic musical silhouette (0.14..0.95) seeded by item identity. */
export function syntheticWaveformPeaks(seed, count = DEFAULT_BARS) {
  let state = hashString(seed);
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const peaks = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    // Gentle intro/outro taper with organic multi-band phrase dynamics.
    const edge = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 0.32;
    const phrase = 0.52
      + 0.22 * Math.sin(t * Math.PI * 5.2 + p1)
      + 0.14 * Math.sin(t * Math.PI * 13.7 + p2)
      + 0.10 * Math.cos(t * Math.PI * 27.3 + p3);
    const texture = 0.72 + 0.44 * rand();
    const value = Math.max(0.14, Math.min(0.96, phrase * texture * (0.45 + 0.55 * edge)));
    peaks[i] = Number(value.toFixed(3));
  }
  return peaks;
}

/** Resample an arbitrary peak array to `barCount` bars via linear interpolation. */
export function resamplePeaks(peaks, barCount) {
  if (!Array.isArray(peaks) || peaks.length === 0 || barCount <= 0) return [];
  if (peaks.length === barCount) return peaks;
  const out = new Array(barCount);
  const scale = (peaks.length - 1) / Math.max(1, barCount - 1);
  for (let i = 0; i < barCount; i += 1) {
    const pos = i * scale;
    const lo = Math.floor(pos);
    const hi = Math.min(peaks.length - 1, lo + 1);
    const frac = pos - lo;
    const v = peaks[lo] * (1 - frac) + peaks[hi] * frac;
    out[i] = Math.max(0.08, Math.min(1, v));
  }
  return out;
}

export function snapChapterRatio(ratio, duration, chapters, widthPx, { snap = true } = {}) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const free = { ratio: clamped, time: clamped * duration, snappedChapter: null };
  if (!snap || !(duration > 0) || !(widthPx > 0)) return free;
  const markers = chapters.filter(ch => ch.start >= 0 && ch.start < duration);
  if (!markers.some(ch => ch.start > 0)) return free;

  const px = clamped * widthPx;
  const positions = markers.map(ch => ch.start / duration * widthPx);
  let bestIndex = 0;
  let dist = Math.abs(px - positions[0]);
  for (let i = 1; i < positions.length; i += 1) {
    const candidate = Math.abs(px - positions[i]);
    if (candidate < dist) {
      dist = candidate;
      bestIndex = i;
    }
  }
  const bestPx = positions[bestIndex];
  const minGap = positions.reduce((gap, pos, i) =>
    i === bestIndex ? gap : Math.min(gap, Math.abs(pos - bestPx)), Infinity);
  const radius = Math.min(8, minGap * 0.4);
  // Pixel coordinates can round in opposite directions at an inclusive boundary.
  if (dist > radius + Number.EPSILON * widthPx) return free;
  const { start, title } = markers[bestIndex];
  return { ratio: start / duration, time: start, snappedChapter: { index: bestIndex, start, title } };
}

function fmtTooltipTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function fillRoundedBar(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
    return;
  }
  ctx.fillRect(x, y, w, h);
}

export function createPlayerWaveform({
  canvas,
  seek,
  win = globalThis.window,
  fetchWaveform = loadComputerWaveform,
} = {}) {
  if (!canvas || !seek) {
    return { setItem() {}, setBookmarks() {}, setState() {}, refreshTheme() {}, destroy() {} };
  }

  const peakCache = new Map();
  let active = false;
  let itemKey = '';
  let peaks = syntheticWaveformPeaks('idle');
  let allChapters = [];
  let chapters = [];
  let bookmarks = [];
  let progress = 0;
  let duration = 0;
  let hoverRatio = null;
  let hoverSnapped = null;
  let rawHoverRatio = null;
  let hoverShiftKey = false;
  let barInsetRatio = 0;
  let drawnActive = false;
  let drawnProgress = -1;
  let drawnDuration = -1;
  let drawnWidth = 0;
  let observedWidth = 0;
  let cachedPalette = null;
  let hoverFrame = 0;
  let controller = null;
  let observer = null;
  let destroyed = false;

  function cachePeaks(key, list) {
    if (peakCache.has(key)) peakCache.delete(key);
    peakCache.set(key, list);
    while (peakCache.size > PEAK_CACHE_LIMIT) {
      peakCache.delete(peakCache.keys().next().value);
    }
  }

  function themePalette() {
    if (cachedPalette) return cachedPalette;
    const style = win?.getComputedStyle?.(canvas);
    const read = (name, fallback) => style?.getPropertyValue?.(name)?.trim() || fallback;
    const accent = read('--accent', '#0d9488');
    const accentStrong = read('--accent-strong', accent);
    const unplayed = read('--slider-track', '') || read('--border-strong', 'rgba(148,163,184,0.38)');
    cachedPalette = { accent, accentStrong, unplayed };
    return cachedPalette;
  }

  function scheduleHoverDraw() {
    if (destroyed || !active) return;
    if (typeof win?.requestAnimationFrame !== 'function') {
      draw();
      return;
    }
    if (hoverFrame) return;
    hoverFrame = win.requestAnimationFrame(() => {
      hoverFrame = 0;
      if (!destroyed && active) draw();
    });
  }

  function draw() {
    if (destroyed || !active) return;
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect?.();
    const cssWidth = Math.max(96, Math.round(rect?.width || canvas.clientWidth || 240));
    const cssHeight = Math.max(24, Math.round(rect?.height || canvas.clientHeight || 32));
    const dpr = Math.min(2, Math.max(1, Number(win?.devicePixelRatio) || 1));
    const pixelW = Math.round(cssWidth * dpr);
    const pixelH = Math.round(cssHeight * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const { accent, accentStrong, unplayed } = themePalette();
    const barW = 2.5;
    const gap = 1.75;
    const stride = barW + gap;
    const padX = 2;
    const usableW = Math.max(24, cssWidth - padX * 2);
    const barCount = Math.max(16, Math.floor((usableW + gap) / stride));
    const bars = resamplePeaks(peaks, barCount);
    const totalW = barCount * stride - gap;
    const startX = (cssWidth - totalW) / 2;
    const midY = cssHeight / 2;
    const maxBarH = cssHeight - 6;
    const clampedProg = Math.max(0, Math.min(1, progress));
    const playheadX = startX + clampedProg * totalW;
    const hoverX = hoverRatio != null ? startX + Math.max(0, Math.min(1, hoverRatio)) * totalW : null;
    const hoverIdx = hoverX != null && duration > 0 ? (hoverSnapped?.index ?? chapterIndexAt(chapters, hoverRatio * duration)) : -1;
    const timeX = seconds => startX + seconds / duration * totalW;
    const hoverStartX = hoverIdx >= 0 ? timeX(chapters[hoverIdx].start) : Infinity;
    const hoverEndX = hoverIdx >= 0 ? timeX(Math.min(duration, chapters[hoverIdx + 1]?.start ?? duration)) : -Infinity;

    for (let i = 0; i < barCount; i += 1) {
      const x = startX + i * stride;
      const center = x + barW / 2;
      const h = Math.max(3, bars[i] * maxBarH);
      const y = midY - h / 2;
      if (center <= playheadX) {
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = accent;
      } else if (hoverX != null && ((hoverX > playheadX && center <= hoverX) || (hoverX < playheadX && center >= hoverX))) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = accentStrong;
      } else {
        ctx.globalAlpha = 0.52;
        ctx.fillStyle = unplayed;
      }
      if (center > playheadX && center >= hoverStartX && center <= hoverEndX) {
        ctx.globalAlpha = Math.min(0.85, ctx.globalAlpha + 0.15);
      }
      fillRoundedBar(ctx, x, y, barW, h, 1.25);
    }

    if (duration > 0) {
      let lastTickX = -Infinity;
      for (const { start } of chapters) {
        const x = timeX(start);
        const spacing = x - lastTickX;
        if (spacing < 3) continue;
        lastTickX = x;
        const highlighted = x === hoverStartX || x === hoverEndX;
        const w = highlighted ? 1.6 : 1;
        const h = highlighted ? 5 : spacing < 6 ? 2 : 4;
        ctx.globalAlpha = highlighted ? 1 : spacing < 6 ? 0.5 : 0.9;
        ctx.fillStyle = x <= playheadX ? accent : unplayed;
        ctx.fillRect(x - w / 2, 1, w, h);
        ctx.fillRect(x - w / 2, cssHeight - 1 - h, w, h);
      }

      ctx.fillStyle = accentStrong;
      ctx.globalAlpha = 0.95;
      for (const mark of bookmarks) {
        if (mark.position > duration) break;
        ctx.beginPath();
        ctx.arc(timeX(mark.position), 3.2, 2.2, 0, 2 * Math.PI);
        ctx.fill();
      }

      // Draw the playhead last over the chapter and bookmark markers.
      const headX = Math.max(startX, Math.min(startX + totalW - 2, playheadX - 1));
      ctx.globalAlpha = 1;
      ctx.fillStyle = accentStrong;
      fillRoundedBar(ctx, headX, 2, 2.2, cssHeight - 4, 1.1);
    }

    // Subtle hover cursor needle when scrubbing/hovering.
    if (hoverX != null && duration > 0) {
      const w = hoverSnapped ? 2 : 1.5;
      const cursorX = hoverSnapped ? hoverX - w / 2 : Math.max(startX, Math.min(startX + totalW - 1.5, hoverX - 0.75));
      ctx.globalAlpha = hoverSnapped ? 1 : 0.7;
      ctx.fillStyle = accentStrong;
      fillRoundedBar(ctx, cursorX, 4, w, cssHeight - 8, 0.75);
    }

    ctx.restore();
    drawnActive = true;
    drawnProgress = clampedProg;
    drawnDuration = duration;
    drawnWidth = rect?.width ? Math.round(rect.width) : cssWidth;
    barInsetRatio = startX / cssWidth;
    if (hoverRatio != null && duration > 0) updateTooltip(drawnWidth);
  }

  function setItem(item) {
    if (destroyed) return;
    const id = item?.id || '';
    const comp = item?._extra?.computer;
    const nextKey = id ? `${id}|${comp?.artVer || comp?.size || ''}` : '';
    if (nextKey === itemKey && !comp?.chapters?.length && !allChapters.length) return;
    const nextChapters = normalizeChapters(comp?.chapters || []);
    if (nextKey === itemKey && nextChapters.length === allChapters.length && nextChapters.every((ch, i) =>
      ch.start === allChapters[i].start && ch.title === allChapters[i].title)) return;
    allChapters = nextChapters;
    chapters = allChapters.filter(ch => ch.start < duration);
    if (nextKey === itemKey) {
      refreshHover();
      if (active) draw();
      return;
    }
    controller?.abort();
    controller = null;
    itemKey = nextKey;
    rawHoverRatio = hoverRatio = hoverSnapped = null;
    seek.removeAttribute?.('title');
    drawnProgress = -1;
    drawnDuration = -1;
    if (!id) {
      peaks = syntheticWaveformPeaks('idle');
      if (active) draw();
      return;
    }
    if (peakCache.has(nextKey)) {
      peaks = peakCache.get(nextKey);
      if (active) draw();
      return;
    }
    peaks = syntheticWaveformPeaks(id);
    if (active) draw();
    if (isComputerItem(item) && comp?.id && !comp.unreadable && typeof fetchWaveform === 'function') {
      const req = new AbortController();
      controller = req;
      const requestedKey = nextKey;
      Promise.resolve(fetchWaveform(comp.id, { signal: req.signal })).then((data) => {
        if (destroyed || req.signal.aborted || itemKey !== requestedKey) return;
        const list = Array.isArray(data?.peaks) ? data.peaks : null;
        if (!list || list.length < 8) return;
        const clean = list.map((v) => Math.max(0.08, Math.min(1, Number(v) || 0.08)));
        cachePeaks(requestedKey, clean);
        peaks = clean;
        if (active) draw();
      }).catch(() => {});
    }
  }

  function setBookmarks(list) {
    if (destroyed) return;
    const next = (Array.isArray(list) ? list : [])
      .filter(mark => mark?.position != null && mark.position !== '')
      .map(mark => ({ position: Number(mark.position), label: String(mark.label ?? '').trim() }))
      .filter(mark => Number.isFinite(mark.position) && mark.position >= 0)
      .sort((a, b) => a.position - b.position);
    if (next.length === bookmarks.length && next.every((mark, i) =>
      mark.position === bookmarks[i].position && mark.label === bookmarks[i].label)) return;
    bookmarks = next;
    if (active) draw();
  }

  function setState({ enabled, position = 0, total = 0 }) {
    if (destroyed) return;
    const nextActive = Boolean(enabled);
    const nextDur = Number.isFinite(total) && total > 0 ? total : 0;
    const nextProg = nextDur > 0 ? Math.max(0, Math.min(1, (Number(position) || 0) / nextDur)) : 0;
    const rectWidth = observedWidth > 0 ? observedWidth : Math.round(canvas.getBoundingClientRect?.()?.width || 0);
    // Compare against the last *drawn* frame (never the last received progress),
    // otherwise long tracks whose per-tick delta is smaller than the threshold
    // silently advance `progress` without ever triggering a repaint.
    const needsDraw = !drawnActive
      || nextActive !== active
      || nextDur !== drawnDuration
      || (rectWidth > 0 && rectWidth !== drawnWidth)
      || Math.abs(nextProg - drawnProgress) >= 0.0005;
    active = nextActive;
    if (duration !== nextDur) {
      duration = nextDur;
      chapters = allChapters.filter(ch => ch.start < duration);
      refreshHover();
    }
    progress = nextProg;
    seek.classList?.toggle?.('is-waveform', active);
    canvas.classList?.toggle?.('is-active', active);
    if (!active || nextDur <= 0) {
      rawHoverRatio = hoverRatio = hoverSnapped = null;
      if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
    }
    if (!active) {
      drawnActive = false;
      drawnProgress = -1;
      drawnDuration = -1;
      drawnWidth = 0;
      return;
    }
    if (needsDraw) draw();
  }

  function resolveSeekRatio(ratio, { shiftKey = false } = {}) {
    const width = seek.getBoundingClientRect?.()?.width || observedWidth || canvas.clientWidth || 0;
    return snapChapterRatio(ratio, duration, chapters, width, { snap: !shiftKey });
  }

  function refreshHover() {
    if (rawHoverRatio == null) return;
    const snapped = resolveSeekRatio(rawHoverRatio, { shiftKey: hoverShiftKey });
    hoverRatio = snapped.ratio;
    hoverSnapped = snapped.snappedChapter;
  }

  function updateTooltip(width) {
    const hoverTime = hoverSnapped?.start ?? hoverRatio * duration;
    const parts = [`${fmtTooltipTime(hoverTime)} / ${fmtTooltipTime(duration)}`];
    const idx = chapterIndexAt(chapters, hoverTime);
    if (idx >= 0) {
      const title = chapters[idx].title;
      const short = title.length > 48 ? title.slice(0, 45).trimEnd() + '...' : title;
      parts.push(short ? `Ch ${idx + 1}: ${short}` : `Chapter ${idx + 1}`);
    }
    let closest = null;
    let distance = Infinity;
    for (const mark of bookmarks) {
      if (mark.position > duration) break;
      const dotRatio = barInsetRatio + mark.position / duration * (1 - 2 * barInsetRatio);
      const pixels = Math.abs(dotRatio - hoverRatio) * width;
      if (pixels <= 6 && pixels < distance) {
        closest = mark;
        distance = pixels;
      }
    }
    if (closest) parts.push(closest.label ? `Bookmark: ${closest.label}` : 'Bookmark');
    const title = parts.join(' - ') + (hoverSnapped ? ' (Shift: free)' : '');
    if (seek.getAttribute?.('title') !== title) seek.setAttribute?.('title', title);
  }

  const onMove = (event) => {
    if (!active || seek.disabled || duration <= 0) return;
    const rect = seek.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0)) return;
    rawHoverRatio = (event.clientX - rect.left) / rect.width;
    hoverShiftKey = event.shiftKey;
    const snapped = snapChapterRatio(rawHoverRatio, duration, chapters, rect.width, { snap: !event.shiftKey });
    hoverRatio = snapped.ratio;
    hoverSnapped = snapped.snappedChapter;
    updateTooltip(rect.width);
    scheduleHoverDraw();
  };
  const onLeave = () => {
    if (hoverRatio == null) return;
    rawHoverRatio = hoverRatio = hoverSnapped = null;
    if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
    if (active) scheduleHoverDraw();
  };

  seek.addEventListener?.('pointermove', onMove);
  seek.addEventListener?.('pointerleave', onLeave);
  if (typeof win?.ResizeObserver === 'function') {
    observer = new win.ResizeObserver((entries) => {
      const boxWidth = entries?.[0]?.contentRect?.width;
      if (Number.isFinite(boxWidth) && boxWidth > 0) observedWidth = Math.round(boxWidth);
      refreshHover();
      if (active) draw();
    });
    observer.observe(canvas);
  }

  return {
    resolveSeekRatio,
    setItem,
    setBookmarks,
    setState,
    refreshTheme() {
      cachedPalette = null;
      if (active) draw();
    },
    destroy() {
      destroyed = true;
      if (hoverFrame && typeof win?.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(hoverFrame);
      }
      hoverFrame = 0;
      controller?.abort();
      controller = null;
      observer?.disconnect();
      observer = null;
      seek.removeEventListener?.('pointermove', onMove);
      seek.removeEventListener?.('pointerleave', onLeave);
    },
  };
}
