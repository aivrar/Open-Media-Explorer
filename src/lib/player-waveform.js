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
 * - Draws strictly on demand (progress, hover, resize, theme) — zero idle loops.
 */

import { loadComputerWaveform } from './computer-client.js';
import { isComputerItem } from './item-model.js';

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
    return { setItem() {}, setState() {}, refreshTheme() {}, destroy() {} };
  }

  const peakCache = new Map();
  let active = false;
  let itemKey = '';
  let peaks = syntheticWaveformPeaks('idle');
  let progress = 0;
  let duration = 0;
  let hoverRatio = null;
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
      fillRoundedBar(ctx, x, y, barW, h, 1.25);
    }

    // Crisp vertical playhead pill at exact playback position.
    if (duration > 0) {
      const headX = Math.max(startX, Math.min(startX + totalW - 2, playheadX - 1));
      ctx.globalAlpha = 1;
      ctx.fillStyle = accentStrong;
      fillRoundedBar(ctx, headX, 2, 2.2, cssHeight - 4, 1.1);
    }

    // Subtle hover cursor needle when scrubbing/hovering.
    if (hoverX != null && duration > 0) {
      const cursorX = Math.max(startX, Math.min(startX + totalW - 1.5, hoverX - 0.75));
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = accentStrong;
      fillRoundedBar(ctx, cursorX, 4, 1.5, cssHeight - 8, 0.75);
    }

    ctx.restore();
    drawnActive = true;
    drawnProgress = clampedProg;
    drawnDuration = duration;
    drawnWidth = rect?.width ? Math.round(rect.width) : cssWidth;
  }

  function setItem(item) {
    if (destroyed) return;
    const id = item?.id || '';
    const comp = item?._extra?.computer;
    const nextKey = id ? `${id}|${comp?.artVer || comp?.size || ''}` : '';
    if (nextKey === itemKey) return;
    controller?.abort();
    controller = null;
    itemKey = nextKey;
    hoverRatio = null;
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
    duration = nextDur;
    progress = nextProg;
    seek.classList?.toggle?.('is-waveform', active);
    canvas.classList?.toggle?.('is-active', active);
    if (!active) {
      hoverRatio = null;
      drawnActive = false;
      drawnProgress = -1;
      drawnDuration = -1;
      drawnWidth = 0;
      if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
      return;
    }
    if (needsDraw) draw();
  }

  const onMove = (event) => {
    if (!active || seek.disabled || duration <= 0) return;
    const rect = seek.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    hoverRatio = ratio;
    const label = fmtTooltipTime(ratio * duration);
    if (label) seek.setAttribute?.('title', `${label} / ${fmtTooltipTime(duration)}`);
    scheduleHoverDraw();
  };
  const onLeave = () => {
    if (hoverRatio == null) return;
    hoverRatio = null;
    if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
    if (active) scheduleHoverDraw();
  };

  seek.addEventListener?.('pointermove', onMove);
  seek.addEventListener?.('pointerleave', onLeave);
  if (typeof win?.ResizeObserver === 'function') {
    observer = new win.ResizeObserver((entries) => {
      const boxWidth = entries?.[0]?.contentRect?.width;
      if (Number.isFinite(boxWidth) && boxWidth > 0) observedWidth = Math.round(boxWidth);
      if (active) draw();
    });
    observer.observe(canvas);
  }

  return {
    setItem,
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
