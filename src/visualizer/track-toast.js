/**
 * In-scene Track Toast (show upgrade, phase 2): a corner card with the title
 * of what plays, tinted from its cover art. vj-controls.js makes it once
 * (createTrackToast) and mounts its settings in the "Stage & VJ Controls"
 * section; index.js only hands over getTrackInfo, subscribeTrackInfo and
 * resolveArtworkUrl (modes/visualizer.js currentTrackInfo).
 *
 * - Display modes: Off (nothing at all: no timers, no artwork), On track
 *   change, Subtle always.
 * - Musical timing: in on the next downbeat, out on the next phrase
 *   boundary once the chosen duration has passed; safety timers so it never
 *   waits for a beat that does not come. Immediate: at once, out after the
 *   duration.
 * - Live radio: a station's announced song (ICY StreamTitle) settles for
 *   TOAST_ICY_DEBOUNCE_MS before it shows, so station-ID blips, ad bumpers
 *   and splices never reach the screen; a new item shows at once.
 * - Cover tint: one 16 x 16 sample of the cover (cached by address), clamped
 *   dark enough that the card's light text keeps at least 4.5:1 contrast
 *   even over a white picture.
 *
 * The card is a plain element over the picture (pointer-events: none): the
 * PNG snapshot draws the canvases only, the Tuner and Now Playing never show
 * it, and it is inert while the photosensitivity notice is open.
 */

import {
  VISUALIZER_TOAST_DURATIONS, normalizeVisualizerToastDuration, normalizeVisualizerToastMode,
  normalizeVisualizerToastPosition, normalizeVisualizerToastStyle, normalizeVisualizerToastTiming,
} from '../lib/visualizer-settings.js';

/** A station's new song waits this long to settle before it shows. */
export const TOAST_ICY_DEBOUNCE_MS = 2500;
/** The card never waits longer than this for a downbeat to come in. */
export const TOAST_ENTER_WAIT_MS = 2800;
/** After its duration the card waits at most this long for a phrase boundary. */
export const TOAST_EXIT_GRACE_MS = 6000;
/** Cover tints (and resolved cover addresses) kept. */
export const TOAST_TINT_CACHE_MAX = 32;
/** The cover is sampled at this size. */
export const TOAST_TINT_SIZE = 16;
/** The card's backing opacity (visualizer.css too). */
export const TOAST_BG_ALPHA = 0.9;
/** The neutral glass backing and the two text colors (visualizer.css). */
export const TOAST_GLASS_RGB = Object.freeze([12, 14, 18]);
export const TOAST_TITLE_RGB = Object.freeze([244, 246, 248]);
export const TOAST_SUBTITLE_RGB = Object.freeze([201, 209, 219]);
/** The least contrast the text keeps on any backing. */
export const TOAST_MIN_CONTRAST = 4.5;

export const TOAST_TEXT = Object.freeze({
  heading: 'Track toast',
  mode: 'Track toast',
  modeTitle: 'Show the title of what plays in a corner of the picture',
  position: 'Corner',
  timing: 'Timing',
  timingTitle: 'Musical: in on the next downbeat, out on a phrase boundary. Immediate: at once.',
  duration: 'Duration',
  durationTitle: 'How long the card stays at least (On track change)',
  style: 'Style',
  art: 'Show cover art',
  cardLabel: 'Now playing',
});

export const TOAST_MODE_CHOICES = Object.freeze([
  ['off', 'Off'], ['change', 'On track change'], ['always', 'Subtle always'],
]);
export const TOAST_POSITION_CHOICES = Object.freeze([
  ['bottom-left', 'Bottom-left'], ['bottom-right', 'Bottom-right'], ['top-left', 'Top-left'], ['top-right', 'Top-right'],
]);
export const TOAST_TIMING_CHOICES = Object.freeze([
  ['musical', 'Musical (beat & phrase)'], ['immediate', 'Immediate'],
]);
export const TOAST_DURATION_CHOICES = Object.freeze(VISUALIZER_TOAST_DURATIONS.map((seconds) => [seconds, `${seconds} s`]));
export const TOAST_STYLE_CHOICES = Object.freeze([
  ['cover', 'Cover art tint'], ['glass', 'Neutral glass'],
]);

/* ---------------- What plays ---------------- */

/** What makes two tracks the same card: id, title and subtitle. */
export function trackSignature(track) {
  if (!track) return '';
  return `${track.id || ''}\n${track.title || ''}\n${track.subtitle || ''}`;
}

/**
 * Commits what plays (onCommit(track, { quiet })) with live radio songs
 * debounced. A new item commits at once (a pending song is dropped); the
 * same live item's announced song waits `debounceMs`, restarted by every
 * newer song; an emptied song title is ignored (a dropout, not a change);
 * the same card never commits twice (only `quiet`ly, when just its cover
 * changed). Nothing playing commits null at once.
 */
export function createIcyDebouncer({
  debounceMs = TOAST_ICY_DEBOUNCE_MS, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
  onCommit = () => {},
} = {}) {
  let committed = null;
  let pending = null;
  let timer = 0;
  const stats = { commits: 0, suppressed: 0, ignoredDrops: 0 };

  function cancel() {
    if (timer) clearTimer(timer);
    timer = 0;
    if (pending) stats.suppressed += 1;
    pending = null;
  }
  function commit(track) {
    const quiet = Boolean(track && committed && trackSignature(track) === trackSignature(committed));
    committed = track;
    if (!quiet) stats.commits += 1;
    try { onCommit(track, { quiet }); } catch (_) { /* a listener never stops the debouncer */ }
  }

  function push(track) {
    if (!track) {
      cancel();
      if (committed) commit(null);
      return 'cleared';
    }
    if (!committed || !track.id || track.id !== committed.id || !track.isLiveRadio) {
      cancel();
      if (committed && trackSignature(track) === trackSignature(committed)) {
        if ((track.artworkUrl || '') !== (committed.artworkUrl || '')) commit(track);
        else committed = track;
        return 'same';
      }
      commit(track);
      return 'committed';
    }
    // The same live item: its announced song.
    if (!track.icyTitle && committed.icyTitle) {
      stats.ignoredDrops += 1;
      return 'ignored';
    }
    if (trackSignature(track) === trackSignature(committed)) {
      cancel(); // back to what shows: the blip in between never shows
      if ((track.artworkUrl || '') !== (committed.artworkUrl || '')) commit(track);
      return 'same';
    }
    if (pending && trackSignature(track) === trackSignature(pending)) {
      pending = track; // duplicate event while settling: keep the original window
      return 'pending';
    }
    if (pending) stats.suppressed += 1;
    if (timer) clearTimer(timer);
    pending = track;
    timer = setTimer(() => {
      timer = 0;
      const next = pending;
      pending = null;
      if (next && trackSignature(next) !== trackSignature(committed)) commit(next);
    }, debounceMs);
    return 'pending';
  }

  return {
    push,
    cancel,
    reset() { cancel(); committed = null; },
    get committed() { return committed; },
    get pending() { return pending; },
    stats,
  };
}

/* ---------------- Cover tint ---------------- */

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** WCAG relative luminance of an sRGB color (0..255 channels). */
export function relativeLuminance([r, g, b]) {
  const channel = (value) => {
    const c = clamp(value, 0, 255) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two colors. */
export function contrastRatio(a, b) {
  const one = relativeLuminance(a);
  const two = relativeLuminance(b);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** `rgb` at `alpha` over `under`. */
export function blendOver(rgb, alpha, under) {
  return rgb.map((value, index) => Math.round(alpha * value + (1 - alpha) * under[index]));
}

function rgbToHsl([r, g, b]) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;
  if (max === min) return [0, 0, light];
  const delta = max - min;
  const sat = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue;
  if (max === red) hue = (green - blue) / delta + (green < blue ? 6 : 0);
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  return [hue / 6, sat, light];
}

function hslToRgb([hue, sat, light]) {
  if (sat === 0) {
    const gray = Math.round(light * 255);
    return [gray, gray, gray];
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const part = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [part(hue + 1 / 3), part(hue), part(hue - 1 / 3)].map((value) => Math.round(value * 255));
}

/** The worst case behind the card: a white picture. */
const WHITE = Object.freeze([255, 255, 255]);

/**
 * The card's colors from a cover's accent: a dark, gently saturated backing
 * (lowered until both text colors keep TOAST_MIN_CONTRAST over a white
 * picture behind) and a lighter accent border.
 * Returns { rgb, background, border, contrast } (contrast: the subtitle's,
 * the lower of the two).
 */
export function tintFromRgb(r, g, b) {
  const source = [r, g, b].map((value) => clamp(Number(value) || 0, 0, 255));
  const [hue, sat, sourceLight] = rgbToHsl(source);
  const tintSat = clamp(sat, 0.25, 0.6);
  let light = clamp(sourceLight, 0.12, 0.26);
  let rgb = hslToRgb([hue, tintSat, light]);
  const worst = () => {
    const shown = blendOver(rgb, TOAST_BG_ALPHA, WHITE);
    return Math.min(contrastRatio(TOAST_TITLE_RGB, shown), contrastRatio(TOAST_SUBTITLE_RGB, shown));
  };
  let contrast = worst();
  while (contrast < TOAST_MIN_CONTRAST + 0.1 && light > 0.02) {
    light = Math.max(0.02, light - 0.02);
    rgb = hslToRgb([hue, tintSat, light]);
    contrast = worst();
  }
  const accent = hslToRgb([hue, clamp(sat, 0.35, 0.75), 0.62]);
  return {
    rgb,
    background: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${TOAST_BG_ALPHA})`,
    border: `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, 0.6)`,
    contrast,
  };
}

/**
 * A pleasant accent from RGBA pixel data: transparent, near-black and
 * near-white pixels skipped, colorful pixels weighted up. [r, g, b] or null
 * (nothing usable: the neutral glass).
 */
export function pickArtworkRgb(data) {
  if (!data || typeof data.length !== 'number') return null;
  let red = 0;
  let green = 0;
  let blue = 0;
  let total = 0;
  for (let index = 0; index + 3 < data.length; index += 4) {
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    if (data[index + 3] < 128) continue;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max < 28 || min > 228) continue;
    const weight = 0.05 + (max - min) / max;
    red += r * weight;
    green += g * weight;
    blue += b * weight;
    total += weight;
  }
  if (!(total > 0)) return null;
  return [Math.round(red / total), Math.round(green / total), Math.round(blue / total)];
}

/** A small map that forgets its oldest entry past `max`. */
export function createLru(max = TOAST_TINT_CACHE_MAX) {
  const map = new Map();
  return {
    has: (key) => map.has(key),
    get(key) {
      if (!map.has(key)) return undefined;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value);
      return value;
    },
    set(key, value) {
      map.delete(key);
      map.set(key, value);
      while (map.size > max) map.delete(map.keys().next().value);
    },
    get size() { return map.size; },
  };
}

/**
 * The tint of the cover at `url` (a same-origin address): a Promise of
 * tintFromRgb's answer or null (no Image or canvas, a load error, a cover
 * the page may not read, nothing colorful). Cached by address, failures too.
 */
export function extractArtworkTint(url, {
  cache = null, createImage = defaultImage, createCanvas = null, onCancel = null,
} = {}) {
  const key = String(url || '').trim();
  if (!key) return Promise.resolve(null);
  if (cache?.has(key)) return Promise.resolve(cache.get(key));
  const remember = (value) => { cache?.set(key, value); return value; };
  let image = null;
  try { image = createImage(); } catch (_) { image = null; }
  if (!image || typeof createCanvas !== 'function') return Promise.resolve(remember(null));
  return new Promise((resolve) => {
    let done = false;
    const finish = (value, { cacheResult = true } = {}) => {
      if (done) return;
      done = true;
      image.onload = null;
      image.onerror = null;
      resolve(cacheResult ? remember(value) : value);
    };
    onCancel?.(() => {
      if (done) return;
      finish(null, { cacheResult: false });
      try { image.removeAttribute?.('src'); } catch (_) {}
    });
    image.onload = () => {
      try {
        const canvas = createCanvas();
        if (!canvas) { finish(null); return; }
        canvas.width = TOAST_TINT_SIZE;
        canvas.height = TOAST_TINT_SIZE;
        const ctx = canvas.getContext?.('2d', { willReadFrequently: true });
        if (!ctx || typeof ctx.getImageData !== 'function') { finish(null); return; }
        ctx.drawImage(image, 0, 0, TOAST_TINT_SIZE, TOAST_TINT_SIZE);
        const picked = pickArtworkRgb(ctx.getImageData(0, 0, TOAST_TINT_SIZE, TOAST_TINT_SIZE).data);
        finish(picked ? tintFromRgb(...picked) : null);
      } catch (_) {
        finish(null); // SecurityError: a cover the page may not read
      }
    };
    image.onerror = () => finish(null);
    try {
      image.crossOrigin = 'anonymous';
      image.decoding = 'async';
      image.src = key;
    } catch (_) {
      finish(null);
    }
  });
}

function defaultImage() {
  return typeof globalThis.Image === 'function' ? new globalThis.Image() : null;
}

/* ---------------- Beat and phrase boundaries ---------------- */

/** The music can be waited for: playing, a confident beat, a beat count. */
export function toastCanWait(music, live = true) {
  return Boolean(live && music && music.live !== false && music.confidence > 0 && Number.isFinite(music.beats));
}

/**
 * Beat 1 of a reading is credible: the reactor's `downbeatLocked` when it
 * gives one; else (a reading without it) a positive phaseConfidence when
 * one is given, and a clock that is not searching when its state is given;
 * a bare count with beatInBar counts as credible. A searching clock's
 * free-running bars (phaseConfidence 0) are never downbeats.
 */
export function downbeatCredible(music) {
  if (!music) return false;
  if (typeof music.downbeatLocked === 'boolean') return music.downbeatLocked;
  if (music.phaseConfidence !== undefined && music.phaseConfidence !== null && !(Number(music.phaseConfidence) > 0)) return false;
  return !(typeof music.clockState === 'string' && music.clockState === 'searching');
}

/** A monotonic counter of a reading (music().barCount / phraseTotal), NaN without one. */
const countOf = (value) => (value === undefined || value === null ? Number.NaN : Number(value));

/**
 * Watches for the next downbeat ('downbeat') or phrase boundary ('phrase':
 * every 4 bars, from barInPhrase or the beat count). arm(music) seeds the
 * current beat and bar; step(music) is true on the frame the boundary comes.
 * Small backwards jitter is ignored; a counter reset re-seeds.
 *
 * Only a credible downbeat (downbeatCredible) counts as beat 1 or a bar
 * crossing; otherwise the beat count's own 4- and 16-beat grid is used.
 * With the reactor's monotonic barCount / phraseTotal a crossing between
 * two steps (a tick that was not drawn) is never missed.
 */
export function createBoundaryWatch(kind = 'downbeat') {
  let seenBeat = Number.NaN;
  let seenInBar = Number.NaN;
  let seenBar = Number.NaN;
  let seenBars = Number.NaN;
  let seenPhrases = Number.NaN;
  const read = (music) => {
    const credible = downbeatCredible(music);
    const inBar = Number(music?.beatInBar);
    const bar = Number(music?.barInPhrase);
    return {
      beat: Math.floor(music.beats),
      credible,
      inBar: credible && Number.isFinite(inBar) && inBar >= 1 ? inBar : Number.NaN,
      bar: credible && Number.isFinite(bar) && bar >= 1 ? bar : Number.NaN,
      bars: credible ? countOf(music?.barCount) : Number.NaN,
      phrases: credible ? countOf(music?.phraseTotal) : Number.NaN,
    };
  };
  const seed = (now) => {
    seenBeat = now.beat; seenInBar = now.inBar; seenBar = now.bar; seenBars = now.bars; seenPhrases = now.phrases;
  };
  return {
    arm(music) {
      if (music && Number.isFinite(music.beats)) seed(read(music));
      else { seenBeat = Number.NaN; seenInBar = Number.NaN; seenBar = Number.NaN; seenBars = Number.NaN; seenPhrases = Number.NaN; }
    },
    step(music) {
      if (!music || !Number.isFinite(music.beats)) return false;
      const now = read(music);
      if (!Number.isFinite(seenBeat)) { seed(now); return false; }
      const before = {
        beat: seenBeat, inBar: seenInBar, bar: seenBar, bars: seenBars, phrases: seenPhrases,
      };
      if (now.beat < before.beat) {
        if (before.beat - now.beat > 4) seed(now);
        return false;
      }
      seed(now);
      // A credible bar crossing since the last step: by the count when the
      // reading has one, else by this frame's flag.
      const barCrossed = now.credible && (Number.isFinite(now.bars)
        ? (Number.isFinite(before.bars) && now.bars > before.bars)
        : music.barCrossed === true);
      if (kind === 'phrase') {
        if (now.beat - before.beat >= 16) return true;
        if (now.credible && Number.isFinite(now.phrases) && Number.isFinite(before.phrases) && now.phrases > before.phrases) return true;
        if (Number.isFinite(now.bar) && Number.isFinite(before.bar)) {
          if (now.beat === before.beat && !barCrossed) return false;
          if (now.bar > before.bar) {
            return Math.floor((now.bar - 1) / 4) !== Math.floor((before.bar - 1) / 4);
          }
          if (now.bar < before.bar) {
            return (before.bar >= 13 && now.bar <= 4) || (barCrossed && (now.bar - 1) % 4 === 0);
          }
          return false;
        }
        return Math.floor(now.beat / 16) !== Math.floor(before.beat / 16);
      }
      if (now.beat === before.beat) return barCrossed && before.inBar !== 1;
      return barCrossed
        || (Number.isFinite(now.inBar)
          ? (now.inBar === 1 || (Number.isFinite(before.inBar) && now.inBar < before.inBar) || now.beat - before.beat >= 4)
          : Math.floor(now.beat / 4) !== Math.floor(before.beat / 4));
    },
  };
}

/* ---------------- The card and its settings ---------------- */

/**
 * @param {object} deps
 *   doc, stage, el, selectField, checkField, listen, extras, saveSettings,
 *   setTimer, clearTimer, background(), started(), live(), music(), wake(),
 *   getTrackInfo(), subscribeTrackInfo(fn) (returns an unsubscribe),
 *   resolveArtworkUrl(url) (a Promise of a same-origin address), createImage,
 *   createCanvas, icyDebounceMs, enterWaitMs, exitGraceMs
 */
export function createTrackToast(deps) {
  const {
    doc, stage = null, el, selectField, checkField, listen, extras = {}, saveSettings = () => {},
    setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
    background = () => false, started = () => true, live = () => true, music = () => null, wake = () => {},
    getTrackInfo = null, subscribeTrackInfo = null, resolveArtworkUrl = null,
    createImage = defaultImage, createCanvas = () => doc?.createElement?.('canvas') || null,
    icyDebounceMs = TOAST_ICY_DEBOUNCE_MS, enterWaitMs = TOAST_ENTER_WAIT_MS, exitGraceMs = TOAST_EXIT_GRACE_MS,
  } = deps;

  let mode = normalizeVisualizerToastMode(extras.visualizerToastMode);
  let position = normalizeVisualizerToastPosition(extras.visualizerToastPosition);
  let timing = normalizeVisualizerToastTiming(extras.visualizerToastTiming);
  let duration = normalizeVisualizerToastDuration(extras.visualizerToastDuration);
  let style = normalizeVisualizerToastStyle(extras.visualizerToastStyle);
  let showArt = extras.visualizerToastArt !== false;

  // idle: nothing shown; arming: waiting for a downbeat to come in;
  // shown: in (its duration running); leaving: waiting for a phrase boundary.
  let phase = 'idle';
  let visible = false;
  let current = null; // the committed track
  let showing = null; // the track on the card
  let waiting = null; // the track waiting for its downbeat
  let enterTimer = 0;
  let dwellTimer = 0;
  let capTimer = 0;
  let artToken = 0;
  let cancelTint = null;
  let shownArtRaw = '';
  let shownTintRaw = '';
  let destroyed = false;
  let unsubscribe = null;
  const watch = { downbeat: createBoundaryWatch('downbeat'), phrase: createBoundaryWatch('phrase') };
  const tints = createLru(TOAST_TINT_CACHE_MAX);
  const resolved = createLru(TOAST_TINT_CACHE_MAX);
  const stats = { shown: 0, hidden: 0, artFetches: 0, tintsApplied: 0, timedOut: 0 };

  /* ---- The card ---- */
  const card = el('div', 'viz-track-toast', { role: 'status', 'aria-live': 'off', 'aria-label': TOAST_TEXT.cardLabel });
  const art = el('img', 'viz-track-toast-art', { alt: '', 'aria-hidden': 'true', decoding: 'async' });
  art.hidden = true;
  const words = el('div', 'viz-track-toast-text');
  const titleLine = el('p', 'viz-track-toast-title');
  const subLine = el('p', 'viz-track-toast-sub');
  subLine.hidden = true;
  words.append(titleLine, subLine);
  card.append(art, words);

  /* ---- The settings (in the Stage & VJ Controls section) ---- */
  const node = el('div', 'viz-track-toast-settings', { role: 'group', 'aria-label': TOAST_TEXT.heading });
  const heading = el('h3', 'viz-track-toast-heading', {}, TOAST_TEXT.heading);
  const modeField = selectField(TOAST_TEXT.mode, 'viz-toast-mode', TOAST_MODE_CHOICES);
  modeField.select.title = TOAST_TEXT.modeTitle;
  const positionField = selectField(TOAST_TEXT.position, 'viz-toast-position', TOAST_POSITION_CHOICES);
  const timingField = selectField(TOAST_TEXT.timing, 'viz-toast-timing', TOAST_TIMING_CHOICES);
  timingField.select.title = TOAST_TEXT.timingTitle;
  const durationField = selectField(TOAST_TEXT.duration, 'viz-toast-duration', TOAST_DURATION_CHOICES);
  durationField.select.title = TOAST_TEXT.durationTitle;
  const styleField = selectField(TOAST_TEXT.style, 'viz-toast-style', TOAST_STYLE_CHOICES);
  const artField = checkField(TOAST_TEXT.art, 'viz-toast-art');
  node.append(heading, modeField.field, positionField.field, timingField.field, durationField.field, styleField.field, artField.field);

  function showChoices() {
    modeField.select.value = mode;
    positionField.select.value = position;
    timingField.select.value = timing;
    durationField.select.value = String(duration);
    styleField.select.value = style;
    artField.box.checked = showArt;
    const off = mode === 'off';
    for (const select of [positionField.select, timingField.select, styleField.select]) select.disabled = off;
    artField.box.disabled = off;
    durationField.select.disabled = off || mode === 'always';
  }

  /* ---- Showing ---- */
  const canShow = () => !destroyed && mode !== 'off' && !background() && started();
  function paint() {
    const classes = ['viz-track-toast', `viz-toast-${position}`, `viz-track-toast-${style}`];
    if (mode === 'always') classes.push('viz-track-toast-subtle');
    if (visible) classes.push('viz-track-toast-in');
    const name = classes.join(' ');
    if (card.className !== name) card.className = name;
    card.hidden = mode === 'off' || background();
    const low = visible && position.startsWith('bottom');
    stage?.classList?.[low ? 'add' : 'remove']?.('viz-track-toast-low');
  }
  function clearTint() {
    shownTintRaw = '';
    if (card.style) {
      card.style.backgroundColor = '';
      card.style.borderColor = '';
    }
  }
  function applyTint(tint, raw = '') {
    if (!tint || style !== 'cover' || !card.style) { clearTint(); return; }
    shownTintRaw = raw;
    card.style.backgroundColor = tint.background;
    card.style.borderColor = tint.border;
    stats.tintsApplied += 1;
  }
  function cancelArtwork() {
    artToken += 1;
    if (cancelTint) {
      const stop = cancelTint;
      cancelTint = null;
      try { stop(); } catch (_) {}
    }
  }
  function hideArt() {
    art.hidden = true;
    shownArtRaw = '';
    try { art.removeAttribute?.('src'); } catch (_) {}
    if (art.src && art.getAttribute?.('src') === null) art.src = '';
  }
  async function resolveCover(raw) {
    if (!raw) return '';
    if (resolved.has(raw)) return resolved.get(raw);
    let address = '';
    if (typeof resolveArtworkUrl === 'function') {
      try { address = String((await resolveArtworkUrl(raw)) || '').trim(); } catch (_) { address = ''; }
    } else if (/^\/api\//.test(raw)) {
      address = raw; // same origin already
    }
    resolved.set(raw, address);
    return address;
  }
  /** The cover and tint of `track`, unless a newer track came first. */
  function loadArtwork(track) {
    cancelArtwork();
    const token = artToken;
    const raw = String(track?.artworkUrl || '').trim();
    const wantTint = style === 'cover';
    if (!raw || (!showArt && !wantTint)) {
      hideArt();
      clearTint();
      return Promise.resolve(false);
    }
    if (!showArt || raw !== shownArtRaw) hideArt();
    if (!wantTint || raw !== shownTintRaw) clearTint();
    stats.artFetches += 1;
    return resolveCover(raw).then(async (address) => {
      if (token !== artToken || destroyed) return false;
      if (showArt && address) {
        art.src = address;
        art.hidden = false;
        shownArtRaw = raw;
      } else {
        hideArt();
      }
      if (!wantTint || !address) { clearTint(); return true; }
      const tint = await extractArtworkTint(address, {
        cache: tints,
        createImage,
        createCanvas,
        onCancel: (fn) => {
          if (token === artToken && !destroyed) cancelTint = fn;
          else fn();
        },
      });
      if (token === artToken) cancelTint = null;
      if (token !== artToken || destroyed) return false;
      applyTint(tint, raw);
      return true;
    }).catch(() => false);
  }
  function fill(track) {
    showing = track;
    const title = track?.title || '';
    const sub = track?.subtitle || '';
    if (titleLine.textContent !== title) titleLine.textContent = title;
    if (subLine.textContent !== sub) subLine.textContent = sub;
    subLine.hidden = !sub;
    card.setAttribute('title', [title, sub].filter(Boolean).join('\n'));
    if (style !== 'cover') clearTint();
    return loadArtwork(track);
  }

  function readMusic() {
    try { return music(); } catch (_) { return null; }
  }
  function isLive() {
    try { return live(); } catch (_) { return false; }
  }
  function clearTimers() {
    for (const id of [enterTimer, dwellTimer, capTimer]) if (id) clearTimer(id);
    enterTimer = 0;
    dwellTimer = 0;
    capTimer = 0;
  }
  function hide() {
    cancelArtwork();
    clearTimers();
    waiting = null;
    if (visible) stats.hidden += 1;
    visible = false;
    phase = 'idle';
    paint();
  }

  /** In now with `track` on the card. */
  function enter(track) {
    clearTimers();
    waiting = null;
    if (!track || !canShow()) { hide(); return; }
    fill(track);
    visible = true;
    stats.shown += 1;
    paint();
    if (mode === 'always') { phase = 'shown'; return; }
    phase = 'shown';
    dwellTimer = setTimer(() => { dwellTimer = 0; dwellDone(); }, duration * 1000);
    capTimer = setTimer(() => { capTimer = 0; stats.timedOut += 1; hide(); }, duration * 1000 + exitGraceMs);
  }
  /** Its duration is over: out now, or on the next phrase boundary. */
  function dwellDone() {
    if (phase !== 'shown' || mode !== 'change') return;
    const reading = readMusic();
    if (timing === 'immediate' || !toastCanWait(reading, isLive())) { hide(); return; }
    phase = 'leaving';
    watch.phrase.arm(reading);
    try { wake(); } catch (_) {}
  }
  /** `track` comes in now or on the next downbeat. */
  function arm(track, { now = false } = {}) {
    if (!track) { hide(); return; }
    if (!canShow()) { hide(); return; }
    const reading = readMusic();
    if (now || timing === 'immediate' || !toastCanWait(reading, isLive())) { enter(track); return; }
    if (mode === 'change' && visible) {
      // A new track while one shows: its timers restart with the new card on the downbeat.
      clearTimers();
    }
    waiting = track;
    phase = 'arming';
    watch.downbeat.arm(reading);
    if (enterTimer) clearTimer(enterTimer);
    enterTimer = setTimer(() => {
      enterTimer = 0;
      if (waiting) { stats.timedOut += 1; enter(waiting); }
    }, enterWaitMs);
    try { wake(); } catch (_) {}
  }

  let previewNext = false; // the next commit comes in at once (Track toast just turned on)
  function onCommit(track, { quiet = false } = {}) {
    current = track;
    if (destroyed || mode === 'off') return;
    if (!track) { hide(); return; }
    if (quiet) {
      if (visible && showing && trackSignature(showing) === trackSignature(track)) fill(track);
      return;
    }
    arm(track, { now: previewNext });
    previewNext = false;
  }
  const debouncer = createIcyDebouncer({ debounceMs: icyDebounceMs, setTimer, clearTimer, onCommit });

  function readTrack() {
    if (typeof getTrackInfo !== 'function') return null;
    try { return getTrackInfo() || null; } catch (_) { return null; }
  }
  function onTrackInfo() {
    if (destroyed || mode === 'off') return;
    debouncer.push(readTrack());
  }

  /** Mode changes: Off stops everything; turned on, what plays shows at once. */
  function setMode(next, { preview = false } = {}) {
    const before = mode;
    mode = normalizeVisualizerToastMode(next);
    if (mode === before) { showChoices(); paint(); return; }
    if (mode === 'off') {
      debouncer.reset();
      current = null;
      showing = null;
      hide();
      hideArt();
      clearTint();
      showChoices();
      return;
    }
    showChoices();
    hide();
    if (before === 'off') {
      debouncer.reset();
      previewNext = preview;
      debouncer.push(readTrack());
      previewNext = false;
    } else if (current) {
      // Between On track change and Subtle always: the current card at once.
      enter(current);
    }
    paint();
  }

  /* ---- Settings ---- */
  function applySettings(more = {}) {
    const modeBefore = mode;
    position = normalizeVisualizerToastPosition(more.visualizerToastPosition);
    timing = normalizeVisualizerToastTiming(more.visualizerToastTiming);
    duration = normalizeVisualizerToastDuration(more.visualizerToastDuration);
    const nextStyle = normalizeVisualizerToastStyle(more.visualizerToastStyle);
    const nextArt = more.visualizerToastArt !== false;
    const restyle = nextStyle !== style || nextArt !== showArt;
    style = nextStyle;
    showArt = nextArt;
    setMode(more.visualizerToastMode);
    if (timing === 'immediate' && phase === 'arming' && waiting) enter(waiting);
    else if (timing === 'immediate' && phase === 'leaving') hide();
    if (restyle && mode === modeBefore) {
      if (visible && showing) fill(showing);
      else {
        if (!showArt) hideArt();
        if (style !== 'cover') clearTint();
      }
    }
    showChoices();
    paint();
  }
  listen(modeField.select, 'change', () => {
    setMode(modeField.select.value, { preview: true });
    saveSettings({ visualizerToastMode: mode });
  });
  listen(positionField.select, 'change', () => {
    position = normalizeVisualizerToastPosition(positionField.select.value);
    paint();
    saveSettings({ visualizerToastPosition: position });
  });
  listen(timingField.select, 'change', () => {
    timing = normalizeVisualizerToastTiming(timingField.select.value);
    if (timing === 'immediate' && phase === 'arming' && waiting) enter(waiting);
    else if (timing === 'immediate' && phase === 'leaving') hide();
    saveSettings({ visualizerToastTiming: timing });
  });
  listen(durationField.select, 'change', () => {
    duration = normalizeVisualizerToastDuration(durationField.select.value);
    saveSettings({ visualizerToastDuration: duration });
  });
  listen(styleField.select, 'change', () => {
    style = normalizeVisualizerToastStyle(styleField.select.value);
    if (visible && showing) fill(showing);
    else if (style !== 'cover') clearTint();
    paint();
    saveSettings({ visualizerToastStyle: style });
  });
  listen(artField.box, 'change', () => {
    showArt = artField.box.checked === true;
    if (visible && showing) fill(showing);
    else if (!showArt) hideArt();
    saveSettings({ visualizerToastArt: showArt });
  });
  listen(art, 'error', () => hideArt());

  if (typeof subscribeTrackInfo === 'function') {
    try { unsubscribe = subscribeTrackInfo(onTrackInfo) || null; } catch (_) { unsubscribe = null; }
  }
  showChoices();
  paint();
  if (mode !== 'off') debouncer.push(readTrack());

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelArtwork();
    debouncer.reset();
    clearTimers();
    current = null;
    showing = null;
    waiting = null;
    visible = false;
    phase = 'idle';
    stage?.classList?.remove?.('viz-track-toast-low');
    try { unsubscribe?.(); } catch (_) {}
    unsubscribe = null;
  }

  return {
    card,
    controls: {
      node,
      heading,
      mode: modeField.select,
      position: positionField.select,
      timing: timingField.select,
      duration: durationField.select,
      style: styleField.select,
      art: artField.box,
    },
    elements: { art, title: titleLine, subtitle: subLine },
    debouncer,
    stats,
    applySettings,
    setMode,
    /** Show what plays now (as when Track toast is turned on). */
    preview() {
      if (mode === 'off') return false;
      const track = current || readTrack();
      if (!track) return false;
      enter(track);
      return visible;
    },
    /** Each frame drawn (vj-controls.js afterDraw): the downbeat in, the phrase out. */
    tick(reading = undefined, { live: liveNow = undefined } = {}) {
      if (destroyed || mode === 'off') return;
      if (!canShow()) {
        if (visible || phase !== 'idle') hide();
        return;
      }
      if (phase === 'idle' && mode === 'always') {
        if (current) enter(current);
        return;
      }
      if (phase !== 'arming' && phase !== 'leaving') return;
      const now = reading === undefined ? readMusic() : reading;
      const isOn = liveNow === undefined ? isLive() : liveNow;
      if (phase === 'arming') {
        if (!waiting) { phase = visible ? 'shown' : 'idle'; return; }
        if (!toastCanWait(now, isOn) || watch.downbeat.step(now)) enter(waiting);
        return;
      }
      if (!toastCanWait(now, isOn) || watch.phrase.step(now)) hide();
    },
    /** Motion paused (photosensitivity notice reopened): hide and stop timers. */
    suspend() { hide(); },
    /** The Tuner or Now Playing hosts the picture (or gives it back). */
    setBackground(on) {
      if (on) {
        hide();
        return;
      }
      paint();
      if (mode === 'always' && current && canShow()) enter(current);
    },
    destroy,
    get mode() { return mode; },
    get position() { return position; },
    get timing() { return timing; },
    get duration() { return duration; },
    get style() { return style; },
    get showArt() { return showArt; },
    get phase() { return phase; },
    get visible() { return visible; },
    get current() { return current; },
    get showing() { return showing; },
    get waiting() { return waiting; },
    get tintCacheSize() { return tints.size; },
  };
}
