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

/**
 * The furthest point a click or drag on a seek bar may land. Dropping the
 * playhead on the very end makes the file finish at once and the queue jump
 * to the next one, so a pointer at the right edge stops a little short: one
 * second on a normal track, a tenth of the length on a very short clip.
 */
export function interactiveSeekLimit(total) {
  const length = Number(total);
  if (!Number.isFinite(length) || !(length > 0)) return 0;
  return Math.max(0, length - Math.min(1, length * 0.1));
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

export function formatChapterLength(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

function isGenericChapterTitle(title, number) {
  const clean = String(title || '').trim();
  if (!clean) return true;
  return clean.toLowerCase() === `chapter ${number}`;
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

function fillDiamond(ctx, cx, topY, radius) {
  if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function') {
    ctx.beginPath();
    ctx.moveTo(cx, topY);
    ctx.lineTo(cx + radius, topY + radius);
    ctx.lineTo(cx, topY + radius * 2);
    ctx.lineTo(cx - radius, topY + radius);
    ctx.closePath?.();
    ctx.fill();
    return;
  }
  ctx.fillRect(cx - radius, topY, radius * 2, radius * 2);
}

export function createPlayerWaveform({
  canvas,
  seek,
  hoverCard,
  wide = false,
  doc: providedDoc,
  win = globalThis.window,
  fetchWaveform = loadComputerWaveform,
} = {}) {
  if (!canvas || !seek) {
    return { setItem() {}, setBookmarks() {}, setState() {}, refreshTheme() {}, destroy() {} };
  }

  const cardDoc = providedDoc || hoverCard?.ownerDocument || seek?.ownerDocument || win?.document || globalThis.document;
  let card = hoverCard || null;
  let ownsCard = false;
  let portaled = false;
  if (!card && hoverCard !== false && seek.parentElement) {
    card = seek.parentElement.querySelector?.('.waveform-hover-card') || null;
    if (!card && typeof cardDoc?.createElement === 'function') {
      card = cardDoc.createElement('div');
      card.className = 'waveform-hover-card';
      card.hidden = true;
      card.setAttribute?.('aria-hidden', 'true');
      if (!cardDoc?.body || typeof cardDoc.body.appendChild !== 'function') {
        seek.parentElement.appendChild?.(card);
      }
      ownsCard = true;
    }
  }
  if (card && cardDoc?.body && typeof cardDoc.body.appendChild === 'function') {
    if (card.parentElement && card.parentElement !== cardDoc.body) {
      card.parentElement.removeChild?.(card);
    }
    if (card.parentElement !== cardDoc.body) {
      cardDoc.body.appendChild(card);
    }
    card.classList?.add?.('is-fixed');
    portaled = true;
  }
  if (card) card.hidden = true;
  let cardParts = null;

  function ensureCardParts() {
    if (!card) return null;
    if (cardParts) return cardParts;
    if (typeof cardDoc?.createElement !== 'function') return null;
    const makeEl = (tag, className) => {
      const el = cardDoc.createElement(tag);
      el.className = className;
      return el;
    };
    const metaEl = makeEl('div', 'waveform-hover-meta');
    const chapterEl = makeEl('span', 'waveform-hover-chapter');
    const timeEl = makeEl('span', 'waveform-hover-time');
    metaEl.appendChild(chapterEl);
    metaEl.appendChild(timeEl);
    const titleEl = makeEl('div', 'waveform-hover-title');
    const rangeEl = makeEl('div', 'waveform-hover-range');
    const bookmarkEl = makeEl('div', 'waveform-hover-bookmark');
    titleEl.hidden = true;
    rangeEl.hidden = true;
    bookmarkEl.hidden = true;
    card.replaceChildren?.();
    if (!card.replaceChildren && Array.isArray(card.children)) card.children.length = 0;
    card.appendChild(metaEl);
    card.appendChild(titleEl);
    card.appendChild(rangeEl);
    card.appendChild(bookmarkEl);
    cardParts = { metaEl, chapterEl, timeEl, titleEl, rangeEl, bookmarkEl };
    return cardParts;
  }

  function hideHoverCard() {
    if (!card) return;
    card.hidden = true;
    card.classList?.remove?.('is-visible');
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
  let drag = null;
  let barInsetRatio = 0;
  let drawnActive = false;
  let drawnProgress = -1;
  let drawnDuration = -1;
  let drawnWidth = 0;
  let observedWidth = 0;
  let cachedPalette = null;
  let paintFrame = null;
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

  function scheduleDraw() {
    if (destroyed || !active) return;
    if (typeof win?.requestAnimationFrame !== 'function') {
      draw();
      return;
    }
    if (paintFrame !== null) return;
    paintFrame = win.requestAnimationFrame(() => {
      paintFrame = null;
      draw();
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
    let barW = 2.5;
    let gap = 1.75;
    let stride = barW + gap;
    const padX = wide ? 4 : 2;
    const usableW = Math.max(wide ? 48 : 24, cssWidth - padX * 2);
    let barCount;
    if (wide) {
      barCount = Math.max(48, Math.min(360, Math.floor(usableW / 4.5)));
      stride = usableW / barCount;
      gap = Math.max(1.5, Math.min(2.6, stride * 0.36));
      barW = Math.max(2, stride - gap);
    } else {
      barCount = Math.max(16, Math.floor((usableW + gap) / stride));
      if (barCount > 180) {
        barCount = 180;
        stride = (usableW + gap) / barCount;
        gap = Math.max(1.5, Math.min(2.5, stride * 0.35));
        barW = Math.max(2, stride - gap);
      }
    }
    const bars = resamplePeaks(peaks, barCount);
    const totalW = barCount * stride - gap;
    const startX = (cssWidth - totalW) / 2;
    const hasWideDiamonds = Boolean(wide && chapters.length > 0 && duration > 0);
    const topPad = hasWideDiamonds ? 9 : 3;
    const maxBarH = Math.max(8, cssHeight - (hasWideDiamonds ? 12 : 6));
    const midY = hasWideDiamonds ? topPad + maxBarH / 2 : cssHeight / 2;
    // Keep playback updates for release/cancel, but paint only the pointer
    // target during a drag, including on a resize or a late peak fetch.
    const clampedProg = Math.max(0, Math.min(1, drag ? hoverRatio : progress));
    const playheadX = startX + clampedProg * totalW;
    // A drag has one cursor. Only a forward hover previews unplayed bars.
    const crossesPlayhead = rawHoverRatio <= clampedProg && hoverRatio > clampedProg;
    const hoverX = !drag && hoverRatio != null && !crossesPlayhead ? startX + hoverRatio * totalW : null;
    const preview = hoverX != null && hoverX > playheadX;
    const hoverIdx = preview && duration > 0 ? (hoverSnapped?.index ?? chapterIndexAt(chapters, hoverRatio * duration)) : -1;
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
      } else if (preview && center <= hoverX) {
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
        const snappedHere = Boolean(hoverX != null && hoverSnapped && hoverSnapped.start === start);
        const w = highlighted ? 1.6 : 1;
        const h = highlighted ? 5 : spacing < 6 ? 2 : 4;
        if (wide) {
          const markerColor = (highlighted || snappedHere) ? accentStrong : (x <= playheadX ? accent : unplayed);
          ctx.fillStyle = markerColor;
          ctx.globalAlpha = (highlighted || snappedHere) ? 0.85 : (spacing < 6 ? 0.22 : 0.42);
          ctx.fillRect(x - w / 2, 7, w, Math.max(4, cssHeight - 10));
          const diamondR = (highlighted || snappedHere) ? 3.5 : (spacing < 6 ? 2 : 2.6);
          ctx.globalAlpha = (highlighted || snappedHere) ? 1 : (spacing < 6 ? 0.55 : 0.9);
          fillDiamond(ctx, x, 1, diamondR);
          ctx.fillRect(x - w / 2, cssHeight - 1 - h, w, h);
        } else {
          ctx.globalAlpha = highlighted ? 1 : spacing < 6 ? 0.5 : 0.9;
          ctx.fillStyle = x <= playheadX ? accent : unplayed;
          ctx.fillRect(x - w / 2, 1, w, h);
          ctx.fillRect(x - w / 2, cssHeight - 1 - h, w, h);
        }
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
    drag = null;
    rawHoverRatio = hoverRatio = hoverSnapped = null;
    seek.removeAttribute?.('title');
    hideHoverCard();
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
    if (isComputerItem(item) && comp?.id && !comp.ephemeral && !comp.unreadable && typeof fetchWaveform === 'function') {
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
      || (!drag && Math.abs(nextProg - drawnProgress) >= 0.0005);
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
      drag = null;
      rawHoverRatio = hoverRatio = hoverSnapped = null;
      if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
      hideHoverCard();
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
    if (drag) {
      hoverRatio = duration > 0 ? Math.min(1, drag.target / duration) : 0;
      if (hoverSnapped) {
        const index = chapters.findIndex(ch => ch.start === drag.target);
        hoverSnapped = index < 0 ? null : { ...chapters[index], index };
      }
      return;
    }
    const snapped = resolveSeekRatio(rawHoverRatio, { shiftKey: hoverShiftKey });
    hoverRatio = snapped.ratio;
    hoverSnapped = snapped.snappedChapter;
  }

  function updateHoverCard(width, { hoverTime, idx, closest }) {
    if (!card) return;
    const parts = ensureCardParts();
    const hasChapter = idx >= 0 && idx < chapters.length;
    if (hasChapter) {
      const ch = chapters[idx];
      const chNum = idx + 1;
      const chStart = ch.start;
      const chEnd = Math.min(duration, chapters[idx + 1]?.start ?? duration);
      const chLen = Math.max(0, chEnd - chStart);
      const chapterLabel = `Chapter ${chNum} of ${chapters.length}`;
      const timeLabel = fmtTooltipTime(hoverTime);
      const showTitle = !isGenericChapterTitle(ch.title, chNum);
      const cleanTitle = showTitle ? ch.title.trim() : '';
      const rangeLabel = `${fmtTooltipTime(chStart)} - ${fmtTooltipTime(chEnd)} (${formatChapterLength(chLen)})`;
      card.classList?.add?.('is-chapter');
      card.classList?.remove?.('is-compact');
      if (card.dataset) {
        card.dataset.mode = 'chapter';
        card.dataset.snapped = hoverSnapped ? 'true' : 'false';
      }
      if (parts) {
        parts.chapterEl.hidden = false;
        parts.chapterEl.textContent = chapterLabel;
        parts.chapterEl.classList?.toggle?.('is-snapped', Boolean(hoverSnapped));
        parts.timeEl.textContent = timeLabel;
        parts.titleEl.hidden = !showTitle;
        parts.titleEl.textContent = cleanTitle;
        parts.rangeEl.hidden = false;
        parts.rangeEl.textContent = rangeLabel;
        parts.bookmarkEl.hidden = !closest;
        parts.bookmarkEl.textContent = closest ? (closest.label ? `Bookmark: ${closest.label}` : 'Bookmark') : '';
      } else {
        card.textContent = [chapterLabel, timeLabel, cleanTitle, rangeLabel].filter(Boolean).join(' - ');
      }
    } else {
      const pillLabel = `${fmtTooltipTime(hoverTime)} / ${fmtTooltipTime(duration)}`;
      card.classList?.add?.('is-compact');
      card.classList?.remove?.('is-chapter');
      if (card.dataset) {
        card.dataset.mode = 'compact';
        card.dataset.snapped = 'false';
      }
      if (parts) {
        parts.chapterEl.hidden = true;
        parts.chapterEl.textContent = '';
        parts.chapterEl.classList?.remove?.('is-snapped');
        parts.timeEl.textContent = pillLabel;
        parts.titleEl.hidden = true;
        parts.titleEl.textContent = '';
        parts.rangeEl.hidden = true;
        parts.rangeEl.textContent = '';
        parts.bookmarkEl.hidden = !closest;
        parts.bookmarkEl.textContent = closest ? (closest.label ? `Bookmark: ${closest.label}` : 'Bookmark') : '';
      } else {
        card.textContent = closest ? `${pillLabel} - ${closest.label ? `Bookmark: ${closest.label}` : 'Bookmark'}` : pillLabel;
      }
    }

    card.hidden = false;
    card.classList?.add?.('is-visible');

    const seekRect = seek.getBoundingClientRect?.();
    const seekLeft = Number.isFinite(seekRect?.left) ? seekRect.left : 0;
    const seekWidth = Number.isFinite(seekRect?.width) && seekRect.width > 0 ? seekRect.width : width;
    const visualRatio = barInsetRatio + hoverRatio * (1 - 2 * barInsetRatio);
    const measuredW = card.offsetWidth || card.getBoundingClientRect?.()?.width || 0;
    const viewportW = Number(win?.innerWidth) || Number(cardDoc?.documentElement?.clientWidth) || 0;
    const viewportH = Number(win?.innerHeight) || Number(cardDoc?.documentElement?.clientHeight) || 0;

    if (portaled && Number.isFinite(seekRect?.top) && viewportH > 0) {
      card.classList?.add?.('is-fixed');
      let absCenterX = seekLeft + visualRatio * seekWidth;
      if (measuredW > 0) {
        const half = measuredW / 2;
        const pad = 8;
        if (viewportW > 0) {
          const minX = Math.min(viewportW / 2, half + pad);
          const maxX = Math.max(viewportW / 2, viewportW - half - pad);
          absCenterX = Math.max(minX, Math.min(maxX, absCenterX));
        }
      } else if (viewportW > 0) {
        absCenterX = Math.max(8, Math.min(viewportW - 8, absCenterX));
      }
      const bottomPx = Math.max(8, viewportH - seekRect.top + 10);
      if (card.style) {
        card.style.position = 'fixed';
        card.style.left = `${Math.round(absCenterX)}px`;
        card.style.bottom = `${Math.round(bottomPx)}px`;
      }
      return;
    }

    const container = card.offsetParent || seek.parentElement;
    const containerRect = container?.getBoundingClientRect?.() || seekRect;
    const contLeft = Number.isFinite(containerRect?.left) ? containerRect.left : seekLeft;
    const contWidth = Number.isFinite(containerRect?.width) && containerRect.width > 0 ? containerRect.width : seekWidth;
    let centerX = (seekLeft - contLeft) + visualRatio * seekWidth;
    if (measuredW > 0 && contWidth > 0) {
      const half = measuredW / 2;
      const pad = 4;
      const minX = Math.min(contWidth / 2, half + pad);
      const maxX = Math.max(contWidth / 2, contWidth - half - pad);
      centerX = Math.max(minX, Math.min(maxX, centerX));
      if (viewportW > 0) {
        const absLeft = contLeft + centerX - half;
        const absRight = contLeft + centerX + half;
        if (absLeft < 8) centerX += 8 - absLeft;
        else if (absRight > viewportW - 8) centerX -= absRight - (viewportW - 8);
      }
    } else if (contWidth > 0) {
      centerX = Math.max(0, Math.min(contWidth, centerX));
    }
    if (card.style) card.style.left = `${Math.round(centerX)}px`;
  }

  function updateTooltip(width) {
    const hoverTime = drag?.target ?? hoverSnapped?.start ?? hoverRatio * duration;
    const idx = hoverSnapped ? hoverSnapped.index : chapterIndexAt(chapters, hoverTime);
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
    if (card) {
      if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
      updateHoverCard(width, { hoverTime, idx, closest });
      return;
    }
    const parts = [`${fmtTooltipTime(hoverTime)} / ${fmtTooltipTime(duration)}`];
    if (idx >= 0) {
      const title = chapters[idx].title;
      const short = title.length > 48 ? title.slice(0, 45).trimEnd() + '...' : title;
      parts.push(short ? `Ch ${idx + 1}: ${short}` : `Chapter ${idx + 1}`);
    }
    if (closest) parts.push(closest.label ? `Bookmark: ${closest.label}` : 'Bookmark');
    const title = parts.join(' - ') + (hoverSnapped ? ' (Shift: free)' : '');
    if (seek.getAttribute?.('title') !== title) seek.setAttribute?.('title', title);
  }

  // Both seekbars use this mapping. Slow horizontal travel as the pointer
  // moves away vertically. Changing speed alone must never move the playhead.
  function pointerTarget(event, total, start) {
    const rect = seek.getBoundingClientRect?.();
    const x = event.clientX;
    if (!(rect?.width > 0) || !Number.isFinite(rect.left) || !Number.isFinite(x)
        || !Number.isFinite(total) || !(total > 0)) return null;
    const y = Number.isFinite(event.clientY) ? event.clientY : null;
    if (start) drag = { x, y, fine: false };
    if (!drag) return null;
    const distance = y != null && drag.y != null ? Math.abs(y - drag.y) : 0;
    const gear = distance >= 120 ? 20 : distance >= 60 ? 5 : 1;
    if (gear > 1) drag.fine = true;
    const ratio = (x - rect.left) / rect.width;
    const fineTarget = drag.fine ? drag.target + (x - drag.x) / (rect.width * gear) * total : null;
    drag.x = x;
    const resolved = drag.fine ? null : snapChapterRatio(ratio, total, chapters, rect.width, { snap: !event.shiftKey });
    const target = Math.max(0, Math.min(interactiveSeekLimit(total), fineTarget ?? resolved.time));
    drag.target = target;
    hoverSnapped = target === resolved?.time ? resolved.snappedChapter : null;
    rawHoverRatio = hoverRatio = target / total;
    if (active && duration > 0) {
      updateTooltip(rect.width);
      if (start || hoverRatio !== drawnProgress) scheduleDraw();
    }
    return target;
  }

  function endPointer() {
    if (!drag) return;
    drag = null;
    onLeave();
  }

  const onMove = (event) => {
    if (drag || !active || seek.disabled || duration <= 0) return;
    const rect = seek.getBoundingClientRect?.();
    if (!rect || !(rect.width > 0)) return;
    rawHoverRatio = (event.clientX - rect.left) / rect.width;
    hoverShiftKey = event.shiftKey;
    const snapped = snapChapterRatio(rawHoverRatio, duration, chapters, rect.width, { snap: !event.shiftKey });
    hoverRatio = snapped.ratio;
    hoverSnapped = snapped.snappedChapter;
    updateTooltip(rect.width);
    scheduleDraw();
  };
  const onLeave = () => {
    if (drag) return;
    if (hoverRatio == null) {
      hideHoverCard();
      return;
    }
    rawHoverRatio = hoverRatio = hoverSnapped = null;
    if (seek.hasAttribute?.('title')) seek.removeAttribute('title');
    hideHoverCard();
    if (active) scheduleDraw();
  };

  seek.addEventListener?.('pointermove', onMove);
  seek.addEventListener?.('pointerleave', onLeave);
  seek.addEventListener?.('mouseleave', onLeave);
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
    pointerTarget,
    endPointer,
    setItem,
    setBookmarks,
    setState,
    refreshTheme() {
      cachedPalette = null;
      if (active) draw();
    },
    destroy() {
      destroyed = true;
      if (paintFrame !== null && typeof win?.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(paintFrame);
      }
      paintFrame = null;
      controller?.abort();
      controller = null;
      observer?.disconnect();
      observer = null;
      seek.removeEventListener?.('pointermove', onMove);
      seek.removeEventListener?.('pointerleave', onLeave);
      seek.removeEventListener?.('mouseleave', onLeave);
      hideHoverCard();
      if (portaled && card) {
        if (card.parentElement && typeof card.parentElement.removeChild === 'function') {
          card.parentElement.removeChild(card);
        } else {
          card.remove?.();
        }
        card.classList?.remove?.('is-fixed');
        if (card.style) {
          card.style.position = '';
          card.style.bottom = '';
        }
      } else if (ownsCard) {
        card?.remove?.();
      }
      cardParts = null;
    },
  };
}
