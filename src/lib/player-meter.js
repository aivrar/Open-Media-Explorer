/**
 * The LED-style sound meter: in the player bar and, larger, on the Now Playing
 * tab. Out of the box it is 14 segmented bars (lows on the left) with a slowly
 * falling peak segment each. A plain consumer of the shared audio signal
 * (audio-signal.js); it never touches Web Audio itself.
 *
 * It listens to the signal only while the setting is on, the canvas is
 * actually laid out (not hidden by the setting, the capture-only bar, a
 * narrow window, or a hidden player bar) and the user has not asked for
 * reduced motion. Otherwise it draws its resting state once and costs nothing.
 * When the signal has no real sound (paused, stopped, silent, no data) the
 * bars sit flat: the dim unlit segments stay visible, nothing is faked.
 *
 * The setting is `soundMeter` inside the saved settings value (state.js),
 * default on, like `tunerCardSize`.
 *
 * Looks: ten styles (METER_STYLE_OPTIONS), seven colour palettes
 * (METER_PALETTE_OPTIONS), 14 / 24 / 32 / 48 bands and an optional peak hold,
 * all saved as meterStyle / meterPalette / meterBands / meterPeakHold. Every
 * look reads the same quantised bars (quantizeMeter), so a look that does not
 * move is never redrawn. Gradients and arrays are made when the size, the
 * look or the theme changes, never in a frame. Classic LED with the theme
 * colours, 14 bands and peak hold is the original drawing, unchanged. Muted
 * playback shows the same steady red row in every look.
 */

import { autoGainDbStep, valueToDb } from './audio-signal.js';

export const METER_BARS = 14;
export const METER_MIN_HZ = 40;
export const METER_MAX_HZ = 16000;
export const METER_TILT_DB_PER_OCTAVE = 3;
/** Frames a second the meter asks the shared signal for. Each redraw costs a
 *  main-thread commit and a compositor frame, so this is kept low on purpose;
 *  the timings below are tuned for it. */
export const METER_FPS = 15;
// A shared FFT window can include the outgoing track as the standby starts.
// Keep levels, peak hold and gain history through those boundary samples.
const HANDOFF_SETTLE_SECONDS = 0.12;
const MUTED_COLORS = Object.freeze({ on: '#f04848', hot: '#f04848', offAlpha: 0.16 });
const FRAME_OPTIONS = Object.freeze({
  minHz: METER_MIN_HZ, maxHz: METER_MAX_HZ, tiltDbPerOctave: METER_TILT_DB_PER_OCTAVE,
});

/** Time constants in seconds; peakFall in meter heights per second. At 15
 *  frames a second the attack still lands a hit in one frame, and the
 *  release lets a bar fall about a quarter of the way per frame (three
 *  segments from full, fewer lower down) so the fall reads as motion, not a
 *  jump. */
export const METER_TIMING = Object.freeze({
  attack: 0.03,
  release: 0.22,
  peakHold: 0.45,
  peakFall: 0.7,
});

/** How far (in segments) a bar's level or peak must go past the edge halfway
 *  between two segments before the lit count changes, so a bar hovering on
 *  an edge does not flip (and redraw) every frame. */
export const METER_HYSTERESIS = 0.2;

/** What the segments show: the top segment is METER_TOP_DB (after gain),
 *  the bottom of the meter METER_SPAN_DB below it, about 3.5-4.5 dB a
 *  segment like a hardware LED meter, so a kick drum moves a bar by a few
 *  segments. The analyser floor (-85 dB, VISUAL_ANALYSER_SETTINGS) is the
 *  meter floor less the most gain, so boosted quiet sound still starts at the
 *  analyser's own floor. */
export const METER_TOP_DB = -16;
export const METER_SPAN_DB = 45;

/** Auto-gain for the meter (audio-signal.js autoGainDbStep): boost only, up to
 *  18 dB for the whole meter plus up to 6 dB per band, adapting over seconds. */
export const METER_GAIN = Object.freeze({
  targetDb: -19, maxBoostDb: 18, bandBoostDb: 6, fallDbPerSecond: 3, floorDb: -75,
});

/* ---------------- Looks: styles, palettes, bands ---------------- */

const freezeAll = (list) => Object.freeze(list.map((entry) => Object.freeze(entry)));

/** The ten styles, in the order the player bar's meter cycles through them. */
export const METER_STYLE_OPTIONS = freezeAll([
  { id: 'led', label: 'Classic LED' },
  { id: 'vu', label: 'Hi-Fi VU' },
  { id: 'mirror', label: 'Mirror' },
  { id: 'smooth', label: 'Smooth Bars' },
  { id: 'dots', label: 'Peak Dots' },
  { id: 'blocks', label: 'Retro Blocks' },
  { id: 'wave', label: 'Scope Wave' },
  { id: 'dual', label: 'Dual Rail' },
  { id: 'ember', label: 'Fire Glow' },
  { id: 'horizon', label: 'Spectrum Ribbon' },
]);

export const METER_PALETTE_OPTIONS = freezeAll([
  { id: 'theme', label: 'Theme Accent' },
  { id: 'hifi', label: 'Classic Hi-Fi' },
  { id: 'neon', label: 'Neon' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'rainbow', label: 'Rainbow' },
  { id: 'amber', label: 'Retro Amber' },
]);

/** Band counts the Now Playing meter offers; the player bar always uses 14. */
export const METER_BAND_OPTIONS = Object.freeze([14, 24, 32, 48]);
export const PLAYER_BAR_METER_BANDS = 14;

export const DEFAULT_METER_APPEARANCE = Object.freeze({
  style: 'led', palette: 'theme', bars: 14, peakHold: true,
});

export function meterStyleId(value) {
  return METER_STYLE_OPTIONS.some((option) => option.id === value) ? value : 'led';
}

export function meterPaletteId(value) {
  return METER_PALETTE_OPTIONS.some((option) => option.id === value) ? value : 'theme';
}

export function meterBandCount(value) {
  const count = Number(value);
  return METER_BAND_OPTIONS.includes(count) ? count : 14;
}

export function meterStyleLabel(id) {
  return METER_STYLE_OPTIONS.find((option) => option.id === id)?.label || METER_STYLE_OPTIONS[0].label;
}

/** The style after `current`, wrapping round from the last to the first. An
 *  unknown value counts as Classic LED. */
export function nextMeterStyle(current) {
  const at = Math.max(0, METER_STYLE_OPTIONS.findIndex((option) => option.id === current));
  return METER_STYLE_OPTIONS[(at + 1) % METER_STYLE_OPTIONS.length].id;
}

/** { style, palette, bars, peakHold } from the saved settings, every field
 *  normalised. `bars` overrides meterBands (the player bar keeps 14). */
export function meterAppearanceFromSettings(settings, bars) {
  const source = settings || {};
  return {
    style: meterStyleId(source.meterStyle),
    palette: meterPaletteId(source.meterPalette),
    bars: meterBandCount(bars === undefined ? source.meterBands : bars),
    peakHold: source.meterPeakHold !== false,
  };
}

/* Palette colours, low to high: three stops each. The Theme palette takes the
   page's own lit and hot colours instead (--meter-on / --meter-hot, read from
   the canvas's CSS) and Rainbow runs round the spectrum across the bands. */
const PALETTE_COLORS = Object.freeze({
  hifi: Object.freeze(['#22c55e', '#fbbf24', '#ef4444']),
  neon: Object.freeze(['#00e5ff', '#8b5cf6', '#ff2bd6']),
  sunset: Object.freeze(['#ff7a59', '#ffc247', '#a855f7']),
  ocean: Object.freeze(['#1565ff', '#22d3ee', '#eaf9ff']),
  amber: Object.freeze(['#d9a441', '#ffb000', '#ff4d1a']),
});
const RAINBOW_STOPS = 8;
const RAINBOW_LAST_HUE = 290;

function rainbowColor(index) {
  return `hsl(${Math.round((index * RAINBOW_LAST_HUE) / (RAINBOW_STOPS - 1))}, 88%, 58%)`;
}

/** A CSS gradient showing a palette, for the small swatches in the controls. */
export function meterPaletteSwatch(id) {
  if (id === 'rainbow') {
    const stops = [];
    for (let index = 0; index < RAINBOW_STOPS; index += 1) stops.push(rainbowColor(index));
    return `linear-gradient(90deg, ${stops.join(', ')})`;
  }
  const colors = PALETTE_COLORS[id];
  if (!colors) return 'linear-gradient(90deg, var(--accent), var(--warm))';
  return `linear-gradient(90deg, ${colors.join(', ')})`;
}

/* Gradient stops as [offset from the low end, colour index]. Smooth blends the
   three colours; zoned is the classic three-zone bar graph: 60 % / 20 % / 20 %. */
const SMOOTH_STOPS = Object.freeze([[0, 0], [0.55, 1], [1, 2]]);
const ZONED_STOPS = Object.freeze([[0, 0], [0.6, 0], [0.6, 1], [0.8, 1], [0.8, 2], [1, 2]]);

/* ---------------- Pure maths ---------------- */

/** Move `current` toward `target` with an exponential time constant: attack
 *  when rising, release when falling. Same result at any frame rate. */
export function smoothToward(current, target, dt, attackSeconds, releaseSeconds) {
  if (!(dt > 0)) return current;
  const tau = target > current ? attackSeconds : releaseSeconds;
  if (!(tau > 0)) return target;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

function advancePeak(peak, holdLeft, level, dt, hold, fall, out) {
  if (level >= peak) {
    out.peak = level;
    out.hold = hold;
    return out;
  }
  let remaining = holdLeft - dt;
  let next = peak;
  if (remaining < 0) {
    next = peak + remaining * fall; // only the part of dt after the hold ended
    remaining = 0;
  }
  out.peak = next < level ? level : next;
  out.hold = remaining;
  return out;
}

/** Peak hold: a new high sets the peak and restarts the hold; once the hold
 *  has run out the peak falls at `fall` per second, never below the level.
 *  Returns [peak, holdLeft]. */
export function stepPeak(peak, holdLeft, level, dt, hold, fall) {
  const result = advancePeak(peak, holdLeft, level, dt, hold, fall, { peak: 0, hold: 0 });
  return [result.peak, result.hold];
}

const peakScratch = { peak: 0, hold: 0 };

export function createMeterState(bars = METER_BARS) {
  return {
    levels: new Float32Array(bars),
    peaks: new Float32Array(bars),
    holds: new Float32Array(bars),
    raw: new Float32Array(bars),
    levelsDb: new Float64Array(bars),
    trackedDb: new Float64Array(bars).fill(METER_GAIN.targetDb),
    gainedDb: new Float64Array(bars),
    targets: new Float32Array(bars),
    tops: new Int16Array(bars), // peak tops last shown, in segments (quantizeMeter)
  };
}

/** dB levels to 0..1 meter heights for a window topDb - spanDb .. topDb.
 *  No energy (-Infinity) is exactly 0. Writes into `out`. */
export function dbToMeter(levelsDb, out, topDb = METER_TOP_DB, spanDb = METER_SPAN_DB) {
  const floor = topDb - spanDb;
  for (let index = 0; index < out.length; index += 1) {
    const value = (levelsDb[index] - floor) / spanDb;
    out[index] = value > 0 ? (value < 1 ? value : 1) : 0;
  }
  return out;
}

/** One frame of the meter's sound path: bars from the shared frame, to dB,
 *  auto-gain, to meter heights in state.targets. */
export function meterTargetsFromFrame(state, frame) {
  frame.bars(state.raw.length, state.raw, FRAME_OPTIONS);
  for (let index = 0; index < state.raw.length; index += 1) {
    state.levelsDb[index] = valueToDb(state.raw[index], frame.minDecibels, frame.maxDecibels);
  }
  autoGainDbStep(state.levelsDb, state.trackedDb, frame.dt, state.gainedDb, METER_GAIN);
  return dbToMeter(state.gainedDb, state.targets);
}

/** Advance levels and peaks toward `targets` (0..1) by dt seconds. */
export function stepMeter(state, targets, dt, timing = METER_TIMING) {
  for (let index = 0; index < state.levels.length; index += 1) {
    const target = targets[index] > 1 ? 1 : (targets[index] > 0 ? targets[index] : 0);
    const level = smoothToward(state.levels[index], target, dt, timing.attack, timing.release);
    state.levels[index] = level;
    advancePeak(state.peaks[index], state.holds[index], level, dt, timing.peakHold, timing.peakFall, peakScratch);
    state.peaks[index] = peakScratch.peak;
    state.holds[index] = peakScratch.hold;
  }
  return state;
}

/** Back to rest: every bar and peak at zero (the auto-gain memory is kept). */
export function resetMeter(state) {
  state.levels.fill(0);
  state.peaks.fill(0);
  state.holds.fill(0);
  state.tops.fill(0);
  return state;
}

/** `value` (in segments, 0..segments) as a whole segment count, keeping
 *  `shown` unless the value has moved more than half a segment plus
 *  `hysteresis` away from it. */
export function segmentCount(value, shown, segments, hysteresis = METER_HYSTERESIS) {
  const scaled = value > 0 ? (value < segments ? value : segments) : 0;
  const count = Math.round(scaled);
  if (count === shown || !(shown >= 0 && shown <= segments)) return count;
  const distance = scaled > shown ? scaled - shown : shown - scaled;
  return distance > 0.5 + hysteresis ? count : shown;
}

/** Lit segment counts and peak segment indexes (-1 = none) into `lit` and
 *  `peak`, with METER_HYSTERESIS on both (state.tops keeps the peak tops
 *  shown). Returns true when anything differs from what they held before, so
 *  an unchanged meter (resting, a steady tone, a bar hovering on an edge) is
 *  not redrawn. With `peakHold` false there are no peak markers at all, and a
 *  falling peak never causes a redraw. */
export function quantizeMeter(state, segments, lit, peak, hysteresis = METER_HYSTERESIS, peakHold = true) {
  let changed = false;
  for (let index = 0; index < state.levels.length; index += 1) {
    const count = segmentCount(state.levels[index] * segments, lit[index], segments, hysteresis);
    let top = count;
    if (peakHold) {
      top = segmentCount(state.peaks[index] * segments, state.tops[index], segments, hysteresis);
      if (top < count) top = count;
    }
    state.tops[index] = top;
    const peakIndex = top > count ? top - 1 : -1;
    if (lit[index] !== count || peak[index] !== peakIndex) changed = true;
    lit[index] = count;
    peak[index] = peakIndex;
  }
  return changed;
}

/* ---------------- Geometry ---------------- */

/** Whole-device-pixel geometry for `bars` bars in a w x h device-pixel
 *  canvas, in units of `dpr` device pixels (bar gap, segment height and
 *  segment gap), so the segments stay crisp at 100/125/150/175 % scaling. */
function buildLayout(width, height, dpr, bars, barGapUnits, segHeightUnits, segGapUnits) {
  const scale = dpr > 0 ? dpr : 1;
  const w = Math.max(0, Math.floor(width));
  const h = Math.max(0, Math.floor(height));
  let barGap = Math.max(1, Math.round(barGapUnits * scale));
  let barWidth = Math.floor((w - barGap * (bars - 1)) / bars);
  if (barWidth < 1) {
    barGap = 1;
    barWidth = Math.max(1, Math.floor((w - (bars - 1)) / bars));
  }
  const segGap = Math.max(1, Math.round(segGapUnits * scale));
  const segHeight = Math.max(1, Math.round(segHeightUnits * scale));
  const segments = Math.max(1, Math.floor((h + segGap) / (segHeight + segGap)));
  const usedW = bars * barWidth + (bars - 1) * barGap;
  const usedH = segments * segHeight + (segments - 1) * segGap;
  return {
    bars,
    barWidth,
    barGap,
    segHeight,
    segGap,
    segments,
    hotFrom: segments - Math.max(1, Math.round(segments * 0.2)),
    left: Math.max(0, Math.floor((w - usedW) / 2)),
    top: Math.max(0, Math.floor((h - usedH) / 2)),
  };
}

/** Whole-device-pixel geometry for `bars` bars in a w x h device-pixel canvas,
 *  so the segments stay crisp at 100/125/150/175 % scaling. */
export function meterLayout(width, height, dpr = 1, bars = METER_BARS) {
  return buildLayout(width, height, dpr, bars, 2, 2, 1);
}

/** The scale meterLayout is given. The player bar's meter (no `segments`)
 *  uses the screen scale, so its segments are 2 px at 100 %. A larger meter
 *  (the Now Playing tab) asks for about `segments` segments over its height,
 *  so its LEDs grow with the canvas instead of turning into thin lines; never
 *  smaller than the screen scale. */
export function meterScale(height, dpr = 1, segments = 0) {
  const scale = dpr > 0 ? dpr : 1;
  const h = Number(height);
  if (!(segments > 0) || !(h > 0)) return scale;
  return Math.max(scale, h / (3 * segments));
}

/** How each style is laid out. `rows`: segmented bars (units of the scale);
 *  `half`: the same, growing out of a centre line in both directions;
 *  `cont`: one segment per device pixel, for the smooth looks; `mirror`: the
 *  colours run out from the centre; `zoned`: green/amber/red style steps. */
const STYLE_DEFS = Object.freeze({
  led: Object.freeze({ geom: 'led' }),
  vu: Object.freeze({ geom: 'rows', barGap: 3, segHeight: 3, segGap: 1, zoned: true }),
  blocks: Object.freeze({ geom: 'rows', barGap: 3, segHeight: 5, segGap: 2 }),
  mirror: Object.freeze({ geom: 'half', barGap: 2, segHeight: 2, segGap: 1, centerGap: 1, mirror: true }),
  dual: Object.freeze({ geom: 'half', barGap: 3, segHeight: 3, segGap: 1, centerGap: 3, mirror: true, zoned: true }),
  smooth: Object.freeze({ geom: 'cont', barGap: 2, pad: 0 }),
  dots: Object.freeze({ geom: 'cont', barGap: 2, pad: 2 }),
  ember: Object.freeze({ geom: 'cont', barGap: 2, pad: 0 }),
  horizon: Object.freeze({ geom: 'cont', barGap: 1, pad: 3, curve: true }),
  wave: Object.freeze({ geom: 'cont', barGap: 1, pad: 4, curve: true, mirror: true, centered: true }),
});

/** Fill in the sizes the drawing needs from a bars layout. */
function withExtent(g, scale) {
  g.pitch = g.segHeight + g.segGap;
  g.usedW = g.bars * g.barWidth + (g.bars - 1) * g.barGap;
  g.usedH = g.segments * g.segHeight + (g.segments - 1) * g.segGap;
  g.baseY = g.top + g.usedH; // the bottom edge of the lowest segment
  g.baseDown = g.baseY; // where a mirrored half starts (half styles move it)
  g.mode = 0; // 0 one rail growing up, 2 a rail up and one down
  g.unit = Math.max(1, Math.round(scale));
  g.line = Math.max(1, Math.round(1.25 * scale));
  g.dot = Math.max(2, Math.round(2 * scale));
  const radius = Math.max(0, Math.min(Math.floor(g.barWidth / 2), Math.round(2.5 * scale)));
  g.radii = [radius, radius, 0, 0]; // top corners; made here so a frame allocates none
  return g;
}

/** The layout a style draws in, for a w x h device-pixel canvas. Segmented
 *  styles quantise to a few segments, the smooth ones to device pixels. */
export function styleLayout(style, width, height, scale, bars = METER_BARS) {
  const def = STYLE_DEFS[style] || STYLE_DEFS.led;
  if (def.geom === 'led') return withExtent(meterLayout(width, height, scale, bars), scale);
  if (def.geom === 'rows') {
    return withExtent(buildLayout(width, height, scale, bars, def.barGap, def.segHeight, def.segGap), scale);
  }
  if (def.geom === 'half') {
    const gap = Math.max(1, Math.round(def.centerGap * scale));
    const half = Math.max(1, Math.floor((Math.floor(height) - gap) / 2));
    const g = withExtent(buildLayout(width, half, scale, bars, def.barGap, def.segHeight, def.segGap), scale);
    g.baseY = half;
    g.baseDown = Math.max(half, Math.floor(height) - half);
    g.mode = 2;
    return g;
  }
  const g = buildLayout(width, height, scale, bars, def.barGap, 1, 1);
  const pad = Math.max(0, Math.round(def.pad * scale));
  const h = Math.max(1, Math.floor(height));
  g.segHeight = 1;
  g.segGap = 0;
  g.segments = Math.max(1, def.centered ? Math.floor(h / 2) - pad : h - 2 * pad);
  g.hotFrom = g.segments;
  g.top = def.centered ? Math.floor(h / 2) - g.segments : pad;
  withExtent(g, scale);
  if (def.centered) {
    g.baseY = Math.floor(h / 2);
    g.baseDown = g.baseY;
    g.mode = 2;
  }
  return g;
}

/* ---------------- Drawing ---------------- */


function fillSegments(ctx, layout, lit, peak, wantLit, hot) {
  const { bars, barWidth, barGap, segHeight, segGap, segments, hotFrom, left, top } = layout;
  const from = hot ? hotFrom : 0;
  const to = hot ? segments : hotFrom;
  let any = false;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) {
    const x = left + bar * (barWidth + barGap);
    for (let segment = from; segment < to; segment += 1) {
      const on = segment < lit[bar] || segment === peak[bar];
      if (on !== wantLit) continue;
      // Segment 0 is the bottom one.
      const y = top + (segments - 1 - segment) * (segHeight + segGap);
      ctx.rect(x, y, barWidth, segHeight);
      any = true;
    }
  }
  if (any) ctx.fill();
}

/** Draw one meter state. Colours: { on, hot, offAlpha }. */
export function drawMeter(ctx, layout, lit, peak, colors, width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = colors.offAlpha;
  ctx.fillStyle = colors.on;
  fillSegments(ctx, layout, lit, peak, false, false);
  ctx.fillStyle = colors.hot;
  fillSegments(ctx, layout, lit, peak, false, true);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colors.on;
  fillSegments(ctx, layout, lit, peak, true, false);
  ctx.fillStyle = colors.hot;
  fillSegments(ctx, layout, lit, peak, true, true);
}

/* The other looks. Each one draws from the same lit counts and peak indexes,
   as one filled path per pass, with the gradient in `view.fill` made when the
   size or the look changed. Nothing is allocated here. */

/** The segments of every bar as one path and one fill: the lit ones (and the
 *  peak one) or the unlit ones. rail 0 is the one growing up, 1 the one
 *  growing down from baseDown, 2 both. */
function rowsPath(ctx, g, lit, peak, wantLit, rail) {
  const { bars, barWidth, barGap, segHeight, pitch, segments, left, baseY, baseDown } = g;
  let any = false;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) {
    const x = left + bar * (barWidth + barGap);
    const count = lit[bar];
    const marked = peak[bar];
    for (let row = 0; row < segments; row += 1) {
      if ((row < count || row === marked) !== wantLit) continue;
      if (rail !== 1) ctx.rect(x, baseY - row * pitch - segHeight, barWidth, segHeight);
      if (rail !== 0) ctx.rect(x, baseDown + row * pitch, barWidth, segHeight);
      any = true;
    }
  }
  if (any) ctx.fill();
}

/** Hi-Fi VU, Retro Blocks and Mirror: segmented bars in a gradient. */
function drawRows(view) {
  const { ctx, g } = view;
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.fill;
  ctx.globalAlpha = view.colors.offAlpha;
  rowsPath(ctx, g, view.lit, view.peak, false, g.mode);
  ctx.globalAlpha = 1;
  rowsPath(ctx, g, view.lit, view.peak, true, g.mode);
}

/** The lower rail is the upper one's dimmer reflection. */
const REFLECTION_ALPHA = 0.5;

/** Dual Rail: two VU rails and a glowing centre line between them. */
function drawDual(view) {
  const { ctx, g, lit, peak } = view;
  const off = view.colors.offAlpha;
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.fill;
  ctx.globalAlpha = off;
  rowsPath(ctx, g, lit, peak, false, 0);
  ctx.globalAlpha = off * REFLECTION_ALPHA * 1.5;
  rowsPath(ctx, g, lit, peak, false, 1);
  ctx.globalAlpha = 1;
  rowsPath(ctx, g, lit, peak, true, 0);
  ctx.globalAlpha = REFLECTION_ALPHA;
  rowsPath(ctx, g, lit, peak, true, 1);
  const gap = g.baseDown - g.baseY;
  ctx.fillStyle = view.crest;
  ctx.globalAlpha = 0.28;
  ctx.fillRect(g.left, g.baseY, g.usedW, gap);
  ctx.globalAlpha = 1;
  ctx.fillRect(g.left, g.baseY + Math.floor((gap - g.unit) / 2), g.usedW, g.unit);
}

function addBar(ctx, x, y, w, h, radii) {
  if (radii[0] > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, radii);
  else ctx.rect(x, y, w, h);
}

function addPill(ctx, x, y, w, h) {
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, h / 2);
  else ctx.rect(x, y, w, h);
}

/** Smooth Bars: sleek rounded gradient bars on faint tracks, with a crisp
 *  peak line. */
function drawSmooth(view) {
  const { ctx, g, lit, peak } = view;
  const { bars, barWidth, barGap, left, baseY, usedH, radii } = g;
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.fill;
  ctx.globalAlpha = view.colors.offAlpha * 0.6;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) addBar(ctx, left + bar * (barWidth + barGap), baseY - usedH, barWidth, usedH, radii);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  let any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    const height = lit[bar];
    if (height > 0) {
      addBar(ctx, left + bar * (barWidth + barGap), baseY - height, barWidth, height, radii);
      any = true;
    }
  }
  if (any) ctx.fill();
  if (view.peakHold) {
    ctx.fillStyle = view.crest;
    ctx.beginPath();
    any = false;
    for (let bar = 0; bar < bars; bar += 1) {
      if (peak[bar] >= 0) {
        ctx.rect(left + bar * (barWidth + barGap), baseY - peak[bar] - 1, barWidth, g.line);
        any = true;
      }
    }
    if (any) ctx.fill();
  }
}

/** Peak Dots: a glowing pill at each bar's level, a faint tail below it and a
 *  small bright dash where the peak is held. */
function drawDots(view) {
  const { ctx, g, lit, peak } = view;
  const { bars, barWidth, barGap, left, baseY, dot, unit } = g;
  const tail = Math.max(1, Math.floor(barWidth / 3));
  const inset = Math.floor((barWidth - tail) / 2);
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.fill;
  ctx.globalAlpha = view.colors.offAlpha;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) addPill(ctx, left + bar * (barWidth + barGap), baseY - dot, barWidth, dot);
  ctx.fill();
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  let any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    if (lit[bar] > dot) {
      ctx.rect(left + bar * (barWidth + barGap) + inset, baseY - lit[bar] + dot, tail, lit[bar] - dot);
      any = true;
    }
  }
  if (any) ctx.fill();
  ctx.globalAlpha = 0.2;
  ctx.beginPath();
  any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    if (lit[bar] > 0) {
      const y = baseY - (lit[bar] > dot ? lit[bar] : dot);
      addPill(ctx, left + bar * (barWidth + barGap) - unit, y - unit, barWidth + 2 * unit, dot + 2 * unit);
      any = true;
    }
  }
  if (any) ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    if (lit[bar] > 0) {
      addPill(ctx, left + bar * (barWidth + barGap), baseY - (lit[bar] > dot ? lit[bar] : dot), barWidth, dot);
      any = true;
    }
  }
  if (any) ctx.fill();
  if (view.peakHold) {
    ctx.fillStyle = view.crest;
    ctx.beginPath();
    any = false;
    for (let bar = 0; bar < bars; bar += 1) {
      if (peak[bar] >= 0) {
        ctx.rect(left + bar * (barWidth + barGap), baseY - peak[bar] - 1, barWidth, g.line);
        any = true;
      }
    }
    if (any) ctx.fill();
  }
}

/** Fire Glow: a flame tongue for each bar, fading toward its tip, with a
 *  spark at the held peak. */
function drawEmber(view) {
  const { ctx, g, lit, peak } = view;
  const { bars, barWidth, barGap, left, baseY, unit, dot } = g;
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.fill;
  ctx.globalAlpha = 1;
  ctx.beginPath();
  let any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    const height = lit[bar];
    if (height <= 0) continue;
    const x = left + bar * (barWidth + barGap);
    ctx.moveTo(x, baseY);
    ctx.quadraticCurveTo(x, baseY - height * 0.62, x + barWidth / 2, baseY - height);
    ctx.quadraticCurveTo(x + barWidth, baseY - height * 0.62, x + barWidth, baseY);
    ctx.closePath();
    any = true;
  }
  if (any) {
    ctx.fill();
    if (view.fade) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = view.fade;
      ctx.fillRect(0, 0, view.width, view.height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = view.fill;
    }
  }
  ctx.globalAlpha = view.colors.offAlpha;
  ctx.beginPath();
  for (let bar = 0; bar < bars; bar += 1) ctx.rect(left + bar * (barWidth + barGap), baseY - unit, barWidth, unit);
  ctx.fill();
  ctx.globalAlpha = 1;
  if (view.peakHold) {
    const spark = Math.max(1, Math.floor(barWidth / 2));
    ctx.fillStyle = view.crest;
    ctx.beginPath();
    any = false;
    for (let bar = 0; bar < bars; bar += 1) {
      if (peak[bar] >= 0) {
        addPill(ctx, left + bar * (barWidth + barGap) + Math.floor((barWidth - spark) / 2), baseY - peak[bar] - 1, spark, dot);
        any = true;
      }
    }
    if (any) ctx.fill();
  }
}

/** A smooth path through the points (the curve passes through the midpoints
 *  between them, so it never overshoots). `connect` carries on from the
 *  current point instead of starting a new one. */
function curveThrough(ctx, xs, ys, count, connect) {
  if (connect) ctx.lineTo(xs[0], ys[0]);
  else ctx.moveTo(xs[0], ys[0]);
  for (let index = 1; index < count - 1; index += 1) {
    ctx.quadraticCurveTo(xs[index], ys[index], (xs[index] + xs[index + 1]) / 2, (ys[index] + ys[index + 1]) / 2);
  }
  ctx.lineTo(xs[count - 1], ys[count - 1]);
}

/** The current path, stroked twice: a wide faint glow, then a crisp line. */
function strokeGlow(ctx, view, width, alpha) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = view.fill;
  ctx.globalAlpha = alpha * 0.28;
  ctx.lineWidth = width * 3;
  ctx.stroke();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Spectrum Ribbon: a filled silhouette of the spectrum with a bright crest. */
function drawHorizon(view) {
  const { ctx, g, lit, peak } = view;
  const { bars, baseY, line } = g;
  const xs = view.envX;
  const ys = view.envY;
  const count = bars + 2;
  let any = false;
  for (let bar = 0; bar < bars; bar += 1) {
    ys[bar + 1] = baseY - lit[bar];
    if (lit[bar] > 0) any = true;
  }
  ys[0] = ys[1];
  ys[count - 1] = ys[bars];
  ctx.clearRect(0, 0, view.width, view.height);
  if (any) {
    ctx.fillStyle = view.fill;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(xs[0], baseY);
    curveThrough(ctx, xs, ys, count, true);
    ctx.lineTo(xs[count - 1], baseY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.beginPath();
  curveThrough(ctx, xs, ys, count, false);
  strokeGlow(ctx, view, line, any ? 1 : Math.min(1, view.colors.offAlpha * 2.5));
  if (any && view.peakHold) {
    const tops = view.envY2;
    for (let bar = 0; bar < bars; bar += 1) tops[bar + 1] = baseY - (peak[bar] >= 0 ? peak[bar] + 1 : lit[bar]);
    tops[0] = tops[1];
    tops[count - 1] = tops[bars];
    ctx.strokeStyle = view.crest;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1, g.unit);
    ctx.beginPath();
    curveThrough(ctx, xs, tops, count, false);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** How many points the live scope has, and the most it brightens a quiet
 *  waveform (it takes seconds to climb, a moment to come back down). */
export const WAVE_POINTS = 72;
const WAVE_MAX_GAIN = 8;
const WAVE_TARGET = 0.85;

function createWave() {
  return {
    points: new Float32Array(WAVE_POINTS),
    px: new Int16Array(WAVE_POINTS),
    drawn: new Int16Array(WAVE_POINTS),
    gain: 1,
    live: false, // the points come from a real waveform, not the bar envelope
    dirty: false, // the points differ from the last drawing
  };
}

/** Fold the frame's byte waveform (128 = silence) into WAVE_POINTS averages,
 *  starting at a rising zero crossing so a steady tone holds still, scaled to
 *  `halfPx` device pixels each way. Writes into `wave`; allocates nothing. */
function captureWave(wave, samples, dt, halfPx) {
  const length = samples ? samples.length : 0;
  if (!(length >= WAVE_POINTS * 4) || !(halfPx > 0)) {
    if (wave.live) wave.dirty = true;
    wave.live = false;
    return;
  }
  let start = 0;
  const limit = length >> 2;
  for (let index = 1; index < limit; index += 1) {
    if (samples[index - 1] < 128 && samples[index] >= 128) { start = index; break; }
  }
  const bucket = Math.floor((length - start) / WAVE_POINTS);
  let loudest = 0;
  for (let point = 0; point < WAVE_POINTS; point += 1) {
    let sum = 0;
    const from = start + point * bucket;
    for (let index = 0; index < bucket; index += 1) sum += samples[from + index];
    const value = (sum / bucket - 128) / 128;
    wave.points[point] = value;
    const size = value < 0 ? -value : value;
    if (size > loudest) loudest = size;
  }
  const target = loudest > 0.004 ? Math.min(WAVE_MAX_GAIN, Math.max(1, WAVE_TARGET / loudest)) : 1;
  wave.gain = smoothToward(wave.gain, target, dt, 1.5, 0.15);
  if (!wave.live) wave.dirty = true;
  wave.live = true;
  for (let point = 0; point < WAVE_POINTS; point += 1) {
    let scaled = wave.points[point] * wave.gain;
    scaled = scaled > 1 ? 1 : (scaled < -1 ? -1 : scaled);
    const px = Math.round(scaled * halfPx);
    wave.px[point] = px;
    if (px !== wave.drawn[point]) wave.dirty = true;
  }
}

function resetWave(wave) {
  let moved = wave.live;
  for (let point = 0; point < WAVE_POINTS && !moved; point += 1) moved = wave.px[point] !== 0;
  if (moved) wave.dirty = true;
  wave.live = false;
  wave.px.fill(0);
  wave.points.fill(0);
}

/** One side of the envelope ribbon: its curve, stroked, then filled down to
 *  the centre line. */
function ribbonSide(ctx, view, ys, count, alpha) {
  const { g } = view;
  const xs = view.envX;
  ctx.beginPath();
  curveThrough(ctx, xs, ys, count, false);
  strokeGlow(ctx, view, g.line, alpha);
  ctx.lineTo(xs[count - 1], g.baseY);
  ctx.lineTo(xs[0], g.baseY);
  ctx.closePath();
  ctx.globalAlpha = alpha * 0.18;
  ctx.fillStyle = view.fill;
  ctx.fill();
}

/** Scope Wave: the live waveform as a glowing line through the centre. Without
 *  a waveform it is the bar envelope, smoothed and mirrored. */
function drawWave(view) {
  const { ctx, g, lit } = view;
  const { bars, baseY, line } = g;
  const wave = view.wave;
  ctx.clearRect(0, 0, view.width, view.height);
  ctx.fillStyle = view.crest;
  ctx.globalAlpha = view.colors.offAlpha;
  ctx.fillRect(g.left, baseY - Math.floor(g.unit / 2), g.usedW, g.unit);
  let any = false;
  if (wave.live) {
    const ys = view.waveY;
    for (let point = 0; point < WAVE_POINTS; point += 1) {
      ys[point] = baseY - wave.px[point];
      if (wave.px[point] !== 0) any = true;
    }
    ctx.beginPath();
    curveThrough(ctx, view.waveX, ys, WAVE_POINTS, false);
    strokeGlow(ctx, view, line, any ? 1 : Math.min(1, view.colors.offAlpha * 2.5));
    wave.drawn.set(wave.px);
  } else {
    const upper = view.envY;
    const lower = view.envY2;
    const count = bars + 2;
    for (let bar = 0; bar < bars; bar += 1) {
      upper[bar + 1] = baseY - lit[bar];
      lower[bar + 1] = baseY + lit[bar];
      if (lit[bar] > 0) any = true;
    }
    upper[0] = upper[1];
    upper[count - 1] = upper[bars];
    lower[0] = lower[1];
    lower[count - 1] = lower[bars];
    const alpha = any ? 1 : Math.min(1, view.colors.offAlpha * 2.5);
    ribbonSide(ctx, view, upper, count, alpha);
    ribbonSide(ctx, view, lower, count, alpha);
  }
  ctx.globalAlpha = 1;
}

const STYLE_DRAWERS = Object.freeze({
  vu: drawRows,
  blocks: drawRows,
  mirror: drawRows,
  dual: drawDual,
  smooth: drawSmooth,
  dots: drawDots,
  ember: drawEmber,
  horizon: drawHorizon,
  wave: drawWave,
});

/** The three colours (low, middle, high) of a palette, or null for Rainbow. */
function paletteColors(palette, colors) {
  if (palette === 'rainbow') return null;
  if (palette === 'theme') return [colors.on, colors.on, colors.hot];
  return PALETTE_COLORS[palette] || [colors.on, colors.on, colors.hot];
}

/** The gradient a look fills with: bottom to top (centre out for the mirrored
 *  looks), or across the bands for Rainbow. */
function makeGradient(ctx, def, g, colors, rainbow) {
  if (typeof ctx.createLinearGradient !== 'function') return colors ? colors[1] : '#5eead4';
  if (rainbow) {
    const gradient = ctx.createLinearGradient(g.left, 0, g.left + Math.max(1, g.usedW), 0);
    for (let index = 0; index < RAINBOW_STOPS; index += 1) gradient.addColorStop(index / (RAINBOW_STOPS - 1), rainbowColor(index));
    return gradient;
  }
  const stops = def.zoned ? ZONED_STOPS : SMOOTH_STOPS;
  const yTop = g.baseY - g.usedH;
  if (def.mirror) {
    const gradient = ctx.createLinearGradient(0, yTop, 0, g.baseDown + g.usedH);
    for (let index = stops.length - 1; index >= 0; index -= 1) gradient.addColorStop(0.5 - stops[index][0] / 2, colors[stops[index][1]]);
    for (let index = 0; index < stops.length; index += 1) gradient.addColorStop(0.5 + stops[index][0] / 2, colors[stops[index][1]]);
    return gradient;
  }
  const gradient = ctx.createLinearGradient(0, g.baseY, 0, yTop);
  for (let index = 0; index < stops.length; index += 1) gradient.addColorStop(stops[index][0], colors[stops[index][1]]);
  return gradient;
}

/* ---------------- The meter ---------------- */

/**
 * @param {object} options
 * @param {HTMLElement} options.root   the block that is shown/hidden by the setting
 * @param {HTMLCanvasElement} options.canvas
 * @param {{ subscribe(fn, opts): () => void }} options.signal
 * @param {number} [options.segments] about this many segments over the
 *   height (meterScale); left out, the player bar's 2 px segments
 * @param {string} [options.style] one of METER_STYLE_OPTIONS (Classic LED)
 * @param {string} [options.palette] one of METER_PALETTE_OPTIONS (Theme Accent)
 * @param {number} [options.bars] 14, 24, 32 or 48 bands (14)
 * @param {boolean} [options.peakHold] show the falling peak markers (true)
 */
export function createPlayerMeter({
  root,
  canvas,
  signal,
  win = globalThis.window,
  doc = globalThis.document,
  enabled = true,
  segments: targetSegments = 0,
  style: initialStyle = DEFAULT_METER_APPEARANCE.style,
  palette: initialPalette = DEFAULT_METER_APPEARANCE.palette,
  bars: initialBars = DEFAULT_METER_APPEARANCE.bars,
  peakHold: initialPeakHold = DEFAULT_METER_APPEARANCE.peakHold,
} = {}) {
  let style = meterStyleId(initialStyle);
  let palette = meterPaletteId(initialPalette);
  let bars = meterBandCount(initialBars);
  let peakHold = initialPeakHold !== false;
  let state = createMeterState(bars);
  let lit = new Int16Array(bars);
  let peak = new Int16Array(bars).fill(-1);
  const colors = { on: '#5eead4', hot: '#f6b44b', offAlpha: 0.16 };
  // What a non-theme Classic LED hands to drawMeter: the palette gradient for
  // both its lit and its hot segments.
  const paintColors = { on: null, hot: null, offAlpha: 0.16 };
  const wave = createWave();
  const view = {
    ctx: null, g: null, lit, peak, colors, wave,
    fill: null, crest: '#ffffff', fade: null,
    width: 0, height: 0, peakHold,
    envX: new Float32Array(bars + 2),
    envY: new Float32Array(bars + 2),
    envY2: new Float32Array(bars + 2),
    waveX: new Float32Array(WAVE_POINTS),
    waveY: new Float32Array(WAVE_POINTS),
  };
  let ctx = null;
  let layout = null;
  let ledLayout = null;
  let layoutScale = 1;
  let deviceWidth = 0;
  let deviceHeight = 0;
  let shown = false;
  let isEnabled = enabled !== false;
  let reducedMotion = false;
  let muted = false;
  let mutedDrawPending = false;
  let unsubscribe = null;
  let destroyed = false;
  const cleanups = [];
  const stats = { draws: 0, frames: 0 };

  function readColors() {
    if (!canvas || typeof win?.getComputedStyle !== 'function') return;
    try {
      // The canvas carries its colours as CSS (base.css .player-meter-canvas):
      // `color` is the lit colour, the (zero-width) top border colour the hot
      // one. Computed colours come back resolved, whatever the theme wrote.
      const computed = win.getComputedStyle(canvas);
      if (computed.color) colors.on = computed.color;
      if (computed.borderTopColor) colors.hot = computed.borderTopColor;
      const alpha = Number.parseFloat(computed.getPropertyValue('--meter-off-alpha'));
      if (Number.isFinite(alpha) && alpha >= 0 && alpha <= 1) colors.offAlpha = alpha;
    } catch (_) {}
  }

  /** The sizes of this look in this canvas, and where the curves' points sit. */
  function rebuildGeometry() {
    layout = styleLayout(style, deviceWidth, deviceHeight, layoutScale, bars);
    ledLayout = style === 'led' ? layout : meterLayout(deviceWidth, deviceHeight, layoutScale, bars);
    view.g = layout;
    view.width = deviceWidth;
    view.height = deviceHeight;
    const { left, barWidth, barGap, usedW } = layout;
    view.envX[0] = left;
    for (let bar = 0; bar < bars; bar += 1) view.envX[bar + 1] = left + bar * (barWidth + barGap) + barWidth / 2;
    view.envX[bars + 1] = left + usedW;
    for (let point = 0; point < WAVE_POINTS; point += 1) view.waveX[point] = left + (point * usedW) / (WAVE_POINTS - 1);
  }

  /** The gradient (and the crest and fade colours) of this look. */
  function rebuildPaint() {
    view.fill = null;
    view.fade = null;
    if (!ctx || !layout || (style === 'led' && palette === 'theme')) return;
    const def = STYLE_DEFS[style];
    const palColors = paletteColors(palette, colors);
    view.crest = palColors ? palColors[2] : '#ffffff';
    view.fill = makeGradient(ctx, def, layout, palColors, palette === 'rainbow');
    if (style === 'ember' && typeof ctx.createLinearGradient === 'function') {
      const fade = ctx.createLinearGradient(0, layout.baseY, 0, layout.baseY - layout.usedH);
      fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
      fade.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
      view.fade = fade;
    }
  }

  function render() {
    if (style === 'led') {
      if (palette === 'theme') {
        drawMeter(ctx, layout, lit, peak, colors, deviceWidth, deviceHeight);
        return;
      }
      paintColors.on = view.fill;
      paintColors.hot = view.fill;
      paintColors.offAlpha = colors.offAlpha;
      drawMeter(ctx, layout, lit, peak, paintColors, deviceWidth, deviceHeight);
      return;
    }
    view.ctx = ctx;
    view.peakHold = peakHold;
    STYLE_DRAWERS[style](view);
  }

  function draw(force = false) {
    if (!shown || !ctx || !layout) return false;
    if (muted) {
      if (!force) return false;
      mutedDrawPending = doc?.visibilityState === 'hidden';
      if (mutedDrawPending) return false;
      lit.fill(1);
      peak.fill(-1);
      // The same steady red row in every look.
      drawMeter(ctx, ledLayout, lit, peak, MUTED_COLORS, deviceWidth, deviceHeight);
    } else {
      if (!quantizeMeter(state, layout.segments, lit, peak, METER_HYSTERESIS, peakHold) && !wave.dirty && !force) return false;
      wave.dirty = false;
      render();
    }
    stats.draws += 1;
    return true;
  }

  function onFrame(frame) {
    stats.frames += 1;
    if (!frame.active) {
      resetMeter(state);
      resetWave(wave);
      draw();
      return;
    }
    if (frame.time < frame.handoffTime + HANDOFF_SETTLE_SECONDS) return;
    if (frame.dt > 0) {
      meterTargetsFromFrame(state, frame);
      stepMeter(state, state.targets, frame.dt);
      if (style === 'wave' && layout) captureWave(wave, frame.waveform, frame.dt, layout.segments);
    }
    draw();
  }

  function sync() {
    const listen = !destroyed && isEnabled && shown && !reducedMotion && !muted && Boolean(signal);
    if (listen && !unsubscribe) {
      unsubscribe = signal.subscribe(onFrame, { fps: METER_FPS });
    } else if (!listen && unsubscribe) {
      const stop = unsubscribe;
      unsubscribe = null;
      stop();
      resetMeter(state);
      resetWave(wave);
      draw();
    } else if (!listen) {
      resetMeter(state);
      resetWave(wave);
    }
  }

  function resize(width, height) {
    const w = Math.max(0, Math.round(width));
    const h = Math.max(0, Math.round(height));
    shown = w > 0 && h > 0;
    if (shown) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      deviceWidth = w;
      deviceHeight = h;
      const dpr = Number(win?.devicePixelRatio) || 1;
      layoutScale = meterScale(h, dpr, targetSegments);
      ctx = ctx || canvas.getContext?.('2d') || null;
      readColors();
      rebuildGeometry();
      rebuildPaint();
      draw(true);
    }
    sync();
  }

  function onResize(entries) {
    const entry = entries[entries.length - 1];
    if (!entry) return;
    const device = entry.devicePixelContentBoxSize?.[0];
    if (device) {
      resize(device.inlineSize, device.blockSize);
      return;
    }
    const dpr = Number(win?.devicePixelRatio) || 1;
    const box = entry.contentBoxSize?.[0];
    const width = box ? box.inlineSize : entry.contentRect?.width || 0;
    const height = box ? box.blockSize : entry.contentRect?.height || 0;
    resize(width * dpr, height * dpr);
  }

  function themeChanged() {
    readColors();
    rebuildPaint();
    draw(true);
  }

  /** Change the look at once. Only what is given changes; arrays are made
   *  again only when the number of bands does. Returns whether anything did. */
  function setAppearance(next = {}) {
    const nextStyle = next.style === undefined ? style : meterStyleId(next.style);
    const nextPalette = next.palette === undefined ? palette : meterPaletteId(next.palette);
    const nextBars = next.bars === undefined ? bars : meterBandCount(next.bars);
    const nextHold = next.peakHold === undefined ? peakHold : next.peakHold !== false;
    const barsChanged = nextBars !== bars;
    const shapeChanged = barsChanged || nextStyle !== style;
    if (!shapeChanged && nextPalette === palette && nextHold === peakHold) return false;
    style = nextStyle;
    palette = nextPalette;
    peakHold = nextHold;
    if (barsChanged) {
      bars = nextBars;
      state = createMeterState(bars);
      lit = new Int16Array(bars);
      peak = new Int16Array(bars).fill(-1);
      view.lit = lit;
      view.peak = peak;
      view.envX = new Float32Array(bars + 2);
      view.envY = new Float32Array(bars + 2);
      view.envY2 = new Float32Array(bars + 2);
    }
    if (shapeChanged) {
      // The segments mean something else now: quantise again from the levels.
      lit.fill(0);
      peak.fill(-1);
      state.tops.fill(0);
      resetWave(wave);
      if (shown) rebuildGeometry();
    }
    if (shown) {
      rebuildPaint();
      draw(true);
    }
    return true;
  }

  if (canvas && typeof win?.ResizeObserver === 'function') {
    const observer = new win.ResizeObserver(onResize);
    try {
      observer.observe(canvas, { box: 'device-pixel-content-box' });
    } catch (_) {
      observer.observe(canvas);
    }
    cleanups.push(() => observer.disconnect());
  }
  if (doc?.documentElement && typeof win?.MutationObserver === 'function') {
    const observer = new win.MutationObserver(themeChanged);
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    cleanups.push(() => observer.disconnect());
  }
  if (typeof win?.matchMedia === 'function') {
    const scheme = win.matchMedia('(prefers-color-scheme: dark)');
    scheme?.addEventListener?.('change', themeChanged);
    cleanups.push(() => scheme?.removeEventListener?.('change', themeChanged));
    const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = motion?.matches === true;
    const onMotion = () => { reducedMotion = motion.matches === true; sync(); };
    motion?.addEventListener?.('change', onMotion);
    cleanups.push(() => motion?.removeEventListener?.('change', onMotion));
  }
  if (root) root.hidden = !isEnabled;

  return {
    /** Turn the meter on or off at once (the Settings switch). */
    setEnabled(next) {
      isEnabled = next !== false;
      if (root) root.hidden = !isEnabled;
      sync();
    },
    /** Show the Now Playing mute indicator without listening to the signal. */
    setMuted(next) {
      if (muted === next) {
        if (mutedDrawPending) draw(true);
        return;
      }
      muted = next;
      mutedDrawPending = false;
      sync();
      draw(true);
    },
    /** { style, palette, bars, peakHold }, any of them: the look, at once. */
    setAppearance,
    destroy() {
      destroyed = true;
      sync();
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
    get listening() { return Boolean(unsubscribe); },
    get enabled() { return isEnabled; },
    get shown() { return shown; },
    get appearance() { return { style, palette, bars, peakHold }; },
    // For tests: feed a size directly when there is no ResizeObserver.
    resize,
    onFrame,
    get state() { return state; },
    get lit() { return lit; },
    get peak() { return peak; },
    get layout() { return layout; },
    wave,
    colors,
    stats,
  };
}

/* ---------------- The player bar's meter ---------------- */

const SEPARATOR = ` ${String.fromCharCode(0xb7)} `;

/** What the player bar's meter says about itself, for its tooltip and name. */
export function playerMeterLabel(style) {
  return `Sound meter: ${meterStyleLabel(style)}${SEPARATOR}Click to switch style`;
}

/** Make the meter's block a button that goes to the next style: Enter or Space
 *  from the keyboard, a click from the mouse. The markup stays decorative
 *  (aria-hidden, no role) until this runs. Returns the label updater. */
function bindStyleButton(root, getSettings, saveSettings) {
  if (typeof root.addEventListener !== 'function') return () => {};
  root.setAttribute('role', 'button');
  root.setAttribute('tabindex', '0');
  root.removeAttribute('aria-hidden');
  if (root.style) root.style.cursor = 'pointer';
  const cycle = () => saveSettings({ meterStyle: nextMeterStyle(meterStyleId(getSettings()?.meterStyle)) });
  root.addEventListener('click', cycle);
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    event.preventDefault();
    cycle();
  });
  return (settings) => {
    const label = playerMeterLabel(meterStyleId(settings?.meterStyle));
    root.setAttribute('aria-label', label);
    root.setAttribute('title', label);
  };
}

/** Bind the player bar's meter to the audio signal and the meter settings:
 *  on or off, style, palette and peak hold (always the compact 14 bands).
 *  With `saveSettings`, a click on the meter goes to the next style. */
export function initPlayerMeter({
  signal, getSettings, subscribeSettings, saveSettings, doc = globalThis.document,
}) {
  const meters = [];
  const labels = [];
  for (const root of doc?.querySelectorAll?.('[data-player-meter]') || []) {
    const canvas = root.querySelector('canvas');
    if (!canvas) continue;
    const settings = getSettings();
    meters.push(createPlayerMeter({
      root, canvas, signal, doc, enabled: settings?.soundMeter !== false,
      ...meterAppearanceFromSettings(settings, PLAYER_BAR_METER_BANDS),
    }));
    if (typeof saveSettings === 'function') {
      const label = bindStyleButton(root, getSettings, saveSettings);
      label(settings);
      labels.push(label);
    }
  }
  if (meters.length) {
    subscribeSettings((settings) => {
      const appearance = meterAppearanceFromSettings(settings, PLAYER_BAR_METER_BANDS);
      for (const meter of meters) {
        meter.setEnabled(settings?.soundMeter !== false);
        meter.setAppearance(appearance);
      }
      for (const label of labels) label(settings);
    });
  }
  return meters;
}
