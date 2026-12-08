/**
 * Psychedelia's Beat Reactor (engine/audio-reactor.js, used unchanged) fed
 * from the app's shared sound signal (lib/audio-signal.js).
 *
 * The reactor asks a global `AudioAnalysis.getAnalysis({ time })` for one
 * reading per frame. createAudioAdapter() answers that from the signal frame
 * the Visualizer loop was handed (subscribed with floatSpectrum: true), so
 * there is no second analyser and no read beyond the signal's one shared
 * read per tick. No frame (paused, stopped, muted, idle, still): an inactive
 * reading, so the reactor gets silence (its bands fade, its beat clock runs
 * on at 120 BPM).
 *
 * Differences between the two analysers, and how they are bridged:
 *   - Psychedelia's analyser spans -100..-30 dB; the app's tap -85..-15 dB.
 *     The reactor's detector thresholds were tuned on its "unclipped" scale,
 *     where 1 = -30 dB absolute, computed from the float dB spectrum. The
 *     adapter always hands it a float dB spectrum (the signal's
 *     getFloatFrequencyData read; if that is ever missing, one converted from
 *     the byte spectrum with the tap's own -85..-15 span), and reports
 *     Psychedelia's -100 / -30, so that path sees exactly the scale it was
 *     tuned on (bins below -100 dB count as nothing, as there).
 *   - FFT size 2048 here, 1024 there: the reactor picks bins by Hz, so its
 *     bands are the same frequencies.
 *   - audio-reactor.js reads AudioSignal.bands while it loads: Psychedelia's
 *     audio-signal.js is loaded first and passed in.
 *   - signalVersion is the signal's `version` (a new item or element), so the
 *     reactor starts its tempo afresh on a new station, not on a pause.
 *
 * Every value that reaches a scene passes the flash limiter (flash-limiter.js)
 * first: u_audio, u_beat (with the beat clock), the parameter links (our
 * own table per scene in scenes.js, moving size, shape or colour; else
 * Psychedelia's conservative suggestions), the time surge and the zoom
 * punch. The thump uses the raw kick and the 40-118 Hz transient measured
 * here. It runs outside the flash budget and may only drive size parameters.
 * The swell links may read (swell.js) is made from the limiter's
 * output, low-passed: slower and smaller than what it lets through.
 *
 * Tempo, beat, bar, phrase and song structure come from our own modules,
 * stepped in react() on every tick (silent ones too): music-features.js,
 * musical-clock.js and structure.js createSongStructure. While the musical
 * clock is locked or coasting and there is sound, its beats and tempo pace
 * the scene's beat clock and fill music(); otherwise the reactor's own clock
 * does, as before. The two are spliced so the count never goes back: a
 * switch carries on from where it was, moved forward to the new clock's
 * phase (less than a beat).
 *
 * The hands-on controls (Beat & Music Controls, music-controls.js) act
 * here, on the one shared transport every layer reads: tapTempo (the mean
 * of up to TAP_MAX taps TAP_MIN_GAP_S..TAP_MAX_GAP_S apart, clamped to the
 * manual bounds), scaleTempo (/2, x2), tapDownbeat (Beat 1), and
 * clearTempoOverride (Auto: back to the detected tempo). A manual tempo
 * leads music(), drawMusic(), the bar transport and the scene's beat clock
 * until Auto, through new items and songs too. setReactivity scales the
 * raw hits, bands and time surge before the flash limiter (so its caps hold
 * at any setting); setMoodLock holds the reported mood (mood.js setLock);
 * setAudioOffsetMs and the audio output's own latency (the signal frame's
 * outputLatency) move the beat grid later (musical-clock.js setOutputDelay).
 */

import loadAudioSignal from './vendor/psychedelia/engine/audio-signal.js';
import loadAudioReactor from './vendor/psychedelia/engine/audio-reactor.js';
import { createFlashLimiter } from './flash-limiter.js';
import { createSwell } from './swell.js';
import { createMusicFeatures } from './music-features.js';
import { clampManualBpm, createMusicalClock } from './musical-clock.js';
import { createSongStructure } from './structure.js';
import { lockedEnergy, normalizeMoodLock } from './mood.js';

/** Tap tempo: the taps kept, and the gaps (s) one may follow the last by
 *  (closer: a bounce, ignored; further: a new count). */
export const TAP_MAX = 6;
export const TAP_MIN_GAP_S = 0.25;
export const TAP_MAX_GAP_S = 2.5;
/** Reactivity (percent): the bounds, the default. */
export const REACTIVITY_MIN = 50;
export const REACTIVITY_MAX = 150;
export const DEFAULT_REACTIVITY = 100;
/** The user's audio offset (ms) and the most output latency (s) counted. */
export const AUDIO_OFFSET_MAX_MS = 300;
export const OUTPUT_LATENCY_MAX_S = 0.5;

/** Reactivity percent: a whole number REACTIVITY_MIN..REACTIVITY_MAX. */
export function normalizeReactivity(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && value.trim() === '')) return DEFAULT_REACTIVITY;
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.max(REACTIVITY_MIN, Math.min(REACTIVITY_MAX, number)) : DEFAULT_REACTIVITY;
}

/** The user's audio offset: whole ms, 0..AUDIO_OFFSET_MAX_MS. */
export function normalizeAudioOffsetMs(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && value.trim() === '')) return 0;
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.max(0, Math.min(AUDIO_OFFSET_MAX_MS, number)) : 0;
}

/** How much later (s) the speakers play what the analyser hears: the
 *  user's offset (ms) and the audio output's latency (s; counted when it is
 *  a finite number above 0, at most OUTPUT_LATENCY_MAX_S). */
export function outputDelaySeconds(offsetMs, outputLatency) {
  const latency = Number(outputLatency);
  const counted = Number.isFinite(latency) && latency > 0 ? Math.min(OUTPUT_LATENCY_MAX_S, latency) : 0;
  return normalizeAudioOffsetMs(offsetMs) / 1000 + counted;
}

/** The tempo of `taps` (ms, oldest first): the mean gap's, clamped to the
 *  manual bounds; NaN with fewer than two. */
export function tapTempoBpm(taps) {
  if (!Array.isArray(taps) || taps.length < 2) return Number.NaN;
  const span = taps[taps.length - 1] - taps[0];
  return span > 0 ? clampManualBpm((60000 * (taps.length - 1)) / span) : Number.NaN;
}

/** Scales one frame's raw readings in place, before the flash limiter:
 *  `hits` (the mood's strength times the reactivity) the hits, the
 *  sub-bass and the time surge; `bands` (the reactivity) the band levels.
 *  Each stays 0..1 (the limiter caps depth and rate whatever comes). */
export function scaleReaction(raw, hits, bands = 1) {
  const h = Number.isFinite(hits) && hits >= 0 ? hits : 1;
  const b = Number.isFinite(bands) && bands >= 0 ? bands : 1;
  if (h !== 1) {
    raw.subBass = Math.min(1, raw.subBass * h);
    raw.kick = Math.min(1, raw.kick * h);
    raw.snare = Math.min(1, raw.snare * h);
    raw.hat = Math.min(1, raw.hat * h);
    raw.beat = Math.min(1, raw.beat * h);
    raw.speed = 1 + (raw.speed - 1) * h;
  }
  if (b !== 1) {
    raw.bass = Math.min(1, raw.bass * b);
    raw.mid = Math.min(1, raw.mid * b);
    raw.high = Math.min(1, raw.high * b);
    raw.level = Math.min(1, raw.level * b);
  }
  return raw;
}

/** What Psychedelia's own analyser reports (audio-analysis.js). */
export const PSYCHEDELIA_DB = Object.freeze({ min: -100, max: -30 });
/** The reactor's clock pace with no tempo (its fallback without Studio Music). */
export const IDLE_BPM = 120;
const CLOCK_HANDOFF_SHARE = 0.035;
const MANUAL_HANDOFF_SHARE = 0.5;
/** Link sources the limiter gives values for, and the swell made from its
 *  output (swell.js: level and bass, low-passed). */
export const LINK_SOURCES = Object.freeze(new Set(['kick', 'snare', 'hat', 'beat', 'bass', 'mid', 'high', 'level', 'swell', 'bassSwell', 'thump']));
/** Thump can move only the size parameters used by the scene tables. */
const THUMP_PARAMS = new Set(['scale', 'size', 'zoom', 'frequency', 'ring_width']);
export function motionOnlyBlocked(param) {
  return !THUMP_PARAMS.has(param) || LIGHT_PARAM.test(param) || RATE_PARAM.test(param);
}

/* ---------------- Narrow sub-bass (40 to 118 Hz) ---------------- */

/** The sub-bass band, Hz (bins ceil(lo / binHz) .. floor(hi / binHz): 2..5
 *  at 44.1 and 48 kHz with the 2048-point FFT). */
export const SUB_BASS_HZ = Object.freeze({ lo: 40, hi: 118 });
/** The sub-bass tracker: below gateDb (dBFS) there is nothing to hear;
 *  the floor follows the band down in floorFallSeconds and up in
 *  floorRiseSeconds, so a kick's rise above it is the transient; a rise of
 *  deadDb or less is nothing, and the auto-gain scales the rest by the
 *  recent largest rise (at least minRangeDb, eased down in rangeSeconds). */
export const SUB_BASS_TRACKER = Object.freeze({
  gateDb: -80,
  gateSpanDb: 12,
  floorFallSeconds: 0.16,
  floorRiseSeconds: 0.5,
  deadDb: 2,
  minRangeDb: 7,
  rangeSeconds: 3,
});

/** The narrow sub-bass transient (0..1) from the reactor's analysis, one
 *  step a frame: 0 with nothing to hear, and back to 0 within a fraction of
 *  a second when the sound stops. No allocation per frame. */
export function createSubBassTracker(options = {}) {
  const limits = { ...SUB_BASS_TRACKER, ...options };
  let floor = Number.NaN;
  let range = limits.minRangeDb;
  let value = 0;
  let levelDb = Number.NEGATIVE_INFINITY;
  function rest() {
    floor = Number.NaN;
    range = limits.minRangeDb;
    value = 0;
    levelDb = Number.NEGATIVE_INFINITY;
    return 0;
  }
  /** The band's level (dBFS): 0.65 x peak + 0.35 x rms of its linear
   *  magnitudes, -Infinity when it cannot be read. */
  function bandDb(analysis) {
    const db = analysis?.spectrumDb;
    const rate = Number(analysis?.sampleRate);
    if (!db?.length || !Number.isFinite(rate) || !(rate > 0)) return Number.NEGATIVE_INFINITY;
    const fftSize = Number(analysis.fftSize);
    const size = Number.isFinite(fftSize) && fftSize > 0 ? fftSize : db.length * 2;
    const binHz = rate / size;
    const loHz = Number.isFinite(limits.lo) ? limits.lo : SUB_BASS_HZ.lo;
    const hiHz = Number.isFinite(limits.hi) ? limits.hi : SUB_BASS_HZ.hi;
    const lo = Math.max(1, Math.ceil(loHz / binHz));
    const hi = Math.min(db.length - 1, Math.floor(hiHz / binHz));
    let peakDb = -200;
    for (let index = lo; index <= hi; index += 1) {
      const level = db[index];
      if (Number.isFinite(level) && level > peakDb) peakDb = level;
    }
    if (peakDb === -200) return Number.NEGATIVE_INFINITY;
    // Relative power keeps the calculation finite for any finite FFT bin.
    let power = 0;
    for (let index = lo; index <= hi; index += 1) {
      const level = db[index];
      if (Number.isFinite(level) && level > -200) power += 10 ** ((level - peakDb) / 10);
    }
    return peakDb + 20 * Math.log10(0.65 + 0.35 * Math.sqrt(power / (hi - lo + 1)));
  }
  return {
    /** One frame: `analysis` (the adapter's, or null for silence), `dt` s. */
    step(analysis, dt) {
      if (analysis?.active !== true) return rest();
      const level = bandDb(analysis);
      if (!Number.isFinite(level)) return rest();
      levelDb = level;
      // Inaudible bins cannot drag the floor down and amplify the next note.
      const sample = Math.max(level, limits.gateDb);
      if (!Number.isFinite(floor)) floor = sample;
      if (!(Number.isFinite(dt) && dt > 0)) { value = 0; return 0; }
      const rise = sample - floor;
      const tau = rise < 0 ? limits.floorFallSeconds : limits.floorRiseSeconds;
      floor += rise * (1 - Math.exp(-dt / tau));
      range = Math.max(rise, limits.minRangeDb + (range - limits.minRangeDb) * Math.exp(-dt / limits.rangeSeconds));
      const span = 0.85 * range - limits.deadDb;
      let transient = span > 0 ? (rise - limits.deadDb) / span : 0;
      transient = transient > 1 ? 1 : (transient > 0 ? transient : 0);
      let gate = (level - limits.gateDb) / limits.gateSpanDb;
      gate = gate > 1 ? 1 : (gate > 0 ? gate : 0);
      value = transient * gate;
      if (!(value > 1e-4)) value = 0;
      return value;
    },
    reset: rest,
    get value() { return value; },
    /** The band's last level (dBFS), for checking. */
    get levelDb() { return levelDb; },
  };
}

const EMPTY_SPECTRUM = new Uint8Array(0);

/** A float dB spectrum from a byte spectrum spanning minDb..maxDb (byte 0:
 *  -Infinity, nothing there). */
export function bytesToDb(bytes, minDb, maxDb, out) {
  const span = maxDb - minDb;
  for (let index = 0; index < bytes.length; index += 1) {
    const value = bytes[index];
    out[index] = value > 0 ? minDb + (value / 255) * span : Number.NEGATIVE_INFINITY;
  }
  return out;
}

/** A byte spectrum from a float dB spectrum over minDb..maxDb, as an
 *  AnalyserNode's getByteFrequencyData makes it: floor(255 x (dB - min) /
 *  (max - min)), clamped to 0..255 (-Infinity and NaN: 0). Into `out`. */
export function dbToBytes(db, minDb, maxDb, out) {
  const span = maxDb - minDb;
  const scale = Number.isFinite(span) && span > 0 ? 255 / span : 0;
  for (let index = 0; index < out.length; index += 1) {
    const value = Math.floor((db[index] - minDb) * scale);
    out[index] = value > 0 ? (value < 255 ? value : 255) : 0;
  }
  return out;
}

/** The most the adapter makes up for a turned-down volume, in dB: 40 dB is
 *  volume 0.01. Lower volumes get the same 40 dB, so near-silence (mostly
 *  noise and rounding) is not blown up into beats. */
export const MAX_VOLUME_GAIN_DB = 40;

/** dB to add back for the element's volume `volume` (0..1): -20 log10(volume),
 *  capped at MAX_VOLUME_GAIN_DB; 0 at full volume or when unknown. */
export function volumeGainDb(volume) {
  const value = Number(volume);
  if (!(value > 0) || value >= 1) return 0;
  const gain = -20 * Math.log10(value);
  return gain > MAX_VOLUME_GAIN_DB ? MAX_VOLUME_GAIN_DB : gain;
}

/** Psychedelia's AudioAnalysis, answered from the app's signal frames.
 *
 *  The app's analyser tap is after the media element's volume, and
 *  Psychedelia's reactor has fixed floors (its loudness gate and onset
 *  floors work on absolute levels), so at a low volume it hears too little
 *  and misses beats. Each frame is therefore brought back to full volume
 *  here: the float spectrum gets volumeGainDb(frame.volume) added and the
 *  waveform is scaled by the same factor (from the float samples, so no
 *  resolution is lost). The byte spectrum (fft / spectrum: what the Spectrum
 *  overlay and Psychedelia's Cymatics read) is made again from the made-up
 *  float spectrum over the tap's own minDecibels..maxDecibels, so they do
 *  not flatline at a low volume either. Into the adapter's own arrays: the
 *  frame itself is shared (the player-bar meter reads it) and never changed. */
export function createAudioAdapter() {
  let frame = null;
  let converted = null;
  let boostedDb = null;
  let boostedWave = null;
  let boostedBytes = null;
  const analysis = {
    available: true,
    active: false,
    source: 'player',
    fft: EMPTY_SPECTRUM,
    spectrum: EMPTY_SPECTRUM,
    byteData: true,
    waveform: EMPTY_SPECTRUM,
    sampleRate: 0,
    fftSize: 0,
    fftScale: 'normalized-db',
    fftMinDecibels: PSYCHEDELIA_DB.min,
    fftMaxDecibels: PSYCHEDELIA_DB.max,
    spectrumDb: null,
    signalVersion: 0,
    time: 0,
  };
  const stats = { readings: 0, converted: 0, boosted: 0 };

  /** The frame's float spectrum (or its byte spectrum as dB). */
  function spectrumDbOf(source) {
    const db = source.spectrumDb;
    if (db && db.length === source.spectrum.length) return db;
    if (!converted || converted.length !== source.spectrum.length) converted = new Float32Array(source.spectrum.length);
    stats.converted += 1;
    return bytesToDb(source.spectrum, source.minDecibels, source.maxDecibels, converted);
  }

  /** `db` raised by `gainDb`, into the adapter's own array. */
  function boostSpectrum(db, gainDb) {
    if (!boostedDb || boostedDb.length !== db.length) boostedDb = new Float32Array(db.length);
    for (let index = 0; index < db.length; index += 1) boostedDb[index] = db[index] + gainDb;
    return boostedDb;
  }

  /** The made-up dB spectrum as bytes over the frame's own span (the same
   *  scale as the frame's byte spectrum), into the adapter's own array. */
  function boostBytes(db, source) {
    if (!boostedBytes || boostedBytes.length !== db.length) boostedBytes = new Uint8Array(db.length);
    const minDb = Number.isFinite(source.minDecibels) ? source.minDecibels : -85;
    const maxDb = Number.isFinite(source.maxDecibels) && source.maxDecibels > minDb ? source.maxDecibels : minDb + 70;
    return dbToBytes(db, minDb, maxDb, boostedBytes);
  }

  /** The byte waveform scaled by `factor` (as getByteTimeDomainData would
   *  give it at full volume), from the float samples when the frame has them. */
  function boostWaveform(source, factor) {
    const bytes = source.waveform;
    if (!boostedWave || boostedWave.length !== bytes.length) boostedWave = new Uint8Array(bytes.length);
    const samples = source.waveformFloat;
    const fromFloat = samples && samples.length === bytes.length;
    for (let index = 0; index < bytes.length; index += 1) {
      const value = fromFloat
        ? Math.floor(128 * (1 + samples[index] * factor))
        : Math.round(128 + (bytes[index] - 128) * factor);
      boostedWave[index] = value < 0 ? 0 : (value > 255 ? 255 : value);
    }
    return boostedWave;
  }
  return {
    /** The signal frame for this draw, or null (nothing to hear). */
    setFrame(next) { frame = next && next.active === true ? next : null; },
    /** dB being added back for the volume on the current frame. */
    get gainDb() { return frame ? volumeGainDb(frame.volume) : 0; },
    /** The sound's level on the current frame before any auto-gain: dBFS of
     *  the rms the signal already measured, the volume made up; -Infinity
     *  with nothing to hear. Computes nothing new. */
    get levelDb() {
      if (!frame || !(frame.rms > 0)) return Number.NEGATIVE_INFINITY;
      return 20 * Math.log10(frame.rms) + volumeGainDb(frame.volume);
    },
    getAnalysis(options) {
      stats.readings += 1;
      const time = Number(options?.time);
      if (!frame) {
        analysis.active = false;
        analysis.time = Number.isFinite(time) ? time : analysis.time;
        return analysis;
      }
      analysis.active = true;
      analysis.fft = frame.spectrum;
      analysis.spectrum = frame.spectrum;
      analysis.sampleRate = frame.sampleRate;
      analysis.fftSize = frame.fftSize;
      analysis.signalVersion = frame.version;
      analysis.time = Number.isFinite(time) ? time : frame.time;
      const db = spectrumDbOf(frame);
      const gainDb = volumeGainDb(frame.volume);
      if (gainDb > 0) {
        stats.boosted += 1;
        analysis.spectrumDb = boostSpectrum(db, gainDb);
        analysis.fft = analysis.spectrum = boostBytes(analysis.spectrumDb, frame);
        analysis.waveform = boostWaveform(frame, 10 ** (gainDb / 20));
      } else {
        analysis.spectrumDb = db;
        analysis.waveform = frame.waveform;
      }
      return analysis;
    },
    get analysis() { return analysis; },
    /** What the make-up did on the current frame, for checking it in the real
     *  window (nothing is computed for it: the signal already measured the
     *  rms): the element volume, the dB added back, the sound's level as the
     *  tap heard it and after the make-up (dBFS of the rms), and whether the
     *  spectrum came as floats (exact) or from bytes (floored at the
     *  analyser's minDecibels before the make-up). At two volumes, madeUpDb
     *  should match within about 1 dB on the same music; if it does not, the
     *  tap is not hearing the volume the element reports. */
    get makeUp() {
      if (!frame) return null;
      const gainDb = volumeGainDb(frame.volume);
      const heardDb = frame.rms > 0 ? 20 * Math.log10(frame.rms) : Number.NEGATIVE_INFINITY;
      const db = frame.spectrumDb;
      return {
        volume: frame.volume,
        gainDb,
        heardDb,
        madeUpDb: heardDb + gainDb,
        spectrum: db && db.length === frame.spectrum.length ? 'float' : 'byte',
      };
    },
    stats,
  };
}

/** A scene's linked parameter values: `base` with each link pushing its
 *  param by amount x source x range (clamped to the range), into `out`. */
export function applyLinks(base, links, sources, out) {
  for (const key in base) out[key] = base[key];
  if (!sources) return out;
  for (const link of links) {
    const value = sources[link.source];
    if (!(value > 0)) continue;
    // A motion-only source never moves light or a rate.
    if (link.source === 'thump' && motionOnlyBlocked(link.param)) continue;
    const pushed = base[link.param] + link.amount * value * link.span;
    out[link.param] = pushed < link.min ? link.min : (pushed > link.max ? link.max : pushed);
  }
  return out;
}

/** Links for a scene, kept only where the param is a plain float (or, from
 *  our own scene table, an 'int' the shader uses as a continuous number:
 *  `allowInt`) and the source is one the limiter covers. */
export function usableLinks(def, suggested, { allowInt = false } = {}) {
  const params = new Map((def?.params || []).map((param) => [param.name, param]));
  const links = [];
  for (const row of suggested || []) {
    const param = params.get(row?.param);
    if (!param || (param.type && param.type !== 'float' && !(allowInt && param.type === 'int'))) continue;
    if (!LINK_SOURCES.has(row.source) || !Number.isFinite(row.amount) || !row.amount) continue;
    if (row.source === 'thump' && motionOnlyBlocked(param.name)) continue;
    const min = Number(param.min);
    const max = Number(param.max);
    if (!(max > min)) continue;
    links.push({ param: param.name, source: row.source, amount: row.amount, min, max, span: max - min });
  }
  return links;
}

/* ---------------- The link rule ---------------- */

/** Params whose change is a change of light: never linked (a pulse on them
 *  is a flash). */
export const LIGHT_PARAM = /(glow|bright|exposure|intensity|light|flash|gain|gamma|contrast|core|shine|sparkle|strobe|opacity|alpha|fade|vignette|bloom|haze|fog|caustic|shimmer|luminance|emission|white|black)/;
/** Params that are rates (a speed of something): changing one jumps through
 *  the scene's time instead of changing its pace, also where the shader
 *  multiplies it by the clock in a way the clock rule cannot see. */
export const RATE_PARAM = /(speed|rate|spin|drift|rotation|scroll|time|tempo|phase|evolution|morph|animate)/;
/** Params that move the view far or change the picture in steps: a fractal
 *  dive's loop depth (the dive position is the clock modulo the depth, so a
 *  change jumps along the dive), its target or centre (at depth a tiny move
 *  is a different picture), iteration and detail counts. */
export const JUMP_PARAM = /(^|_)(depth|target|center|centre|iter|iterations|warmup|detail|steps|octaves|seed)(_|$)/;

/** u_time and the shader's own clock variables (Psychedelia's clockNames,
 *  engine/audio-reactor.js). */
function clockNames(shader) {
  const names = ['u_time', 'u_unwrapped_time'];
  const re = /\bfloat\s+([A-Za-z_]\w*)\s*=\s*\(?\s*u_(?:unwrapped_)?time\b/g;
  let match;
  while ((match = re.exec(shader))) if (!names.includes(match[1])) names.push(match[1]);
  return names.join('|');
}

/** Psychedelia's paramLinkable rule: a param the shader multiplies by a clock
 *  is not linkable. */
export function clockScaled(shader, name) {
  const text = typeof shader === 'string' ? shader : '';
  const clocks = clockNames(text);
  const uniform = `u_${name}`;
  return new RegExp(`\\b(?:${clocks})\\s*[*/]\\s*\\(?\\s*${uniform}\\b|\\b${uniform}\\s*\\*\\s*\\(?\\s*(?:${clocks})\\b`).test(text);
}

/** Why `param` may not carry a link in `def` (null: it may). The one rule
 *  every link, ours or automatic, has to pass. */
export function linkRuleViolation(def, param) {
  if (!param?.name) return 'no such param';
  if (param.type && param.type !== 'float' && param.type !== 'int') return 'not a number';
  if (!(Number(param.max) > Number(param.min))) return 'no range';
  if ((def?.specialize || []).includes(param.name)) return 'compiled in';
  if (param.audioLink === false) return 'Psychedelia marks it not linkable';
  if (LIGHT_PARAM.test(param.name)) return 'changes light';
  if (RATE_PARAM.test(param.name)) return 'a rate';
  if (JUMP_PARAM.test(param.name)) return 'moves the view far or in steps';
  if (clockScaled(def?.shader, param.name)) return 'multiplied by the clock';
  return null;
}

/** The links a scene gets: only its own table (scenes.js `links`), and of
 *  that only rows that pass the link rule. Psychedelia's automatic
 *  suggestions are not used: without its post-process pass they mostly
 *  nudge glow or brightness, which the rule forbids. */
export function sceneLinks(def, entry) {
  if (!def || !Array.isArray(entry?.links)) return [];
  const params = new Map((def.params || []).map((param) => [param.name, param]));
  const allowed = entry.links.filter((row) => !linkRuleViolation(def, params.get(row?.param)));
  return usableLinks(def, allowed, { allowInt: true });
}

/* ---------------- Musical bar transport ---------------- */

/** The drift clock's wrap (drift.js DRIFT_WRAP_BARS; not imported: drift.js
 *  imports this module). */
const FALLBACK_WRAP_BARS = 32;
/** A step of the beat count larger than this (beats) is a jump, not play. */
const TRANSPORT_MAX_BEAT_STEP = 16;

/**
 * Bars for what counts musical bars (Clip Scenes' cuts, 3D model changes
 * and dance, the effect and overlay re-rolls): one count that only goes
 * forward, without drift.js's 150 BPM ceiling or its 32-bar wrap. While the
 * music is live it moves by the spliced beat count (music().beats / 4: 180
 * BPM is 45 bars a minute); otherwise (silence, idle) by the drift clock's
 * own bars (`fallbackBars`, wrap-aware), so it carries on smoothly instead
 * of stopping. step(music, fallbackBars) once a drawn frame; reset() starts
 * at 0 again.
 */
export function createBarTransport() {
  const v = { bars: 0, beats: Number.NaN, fallback: Number.NaN, live: false };
  return {
    step(music, fallbackBars = Number.NaN) {
      const beats = music?.beats === null || music?.beats === undefined ? Number.NaN : Number(music.beats);
      const live = Boolean(music && music.live !== false && Number.isFinite(beats));
      const fallback = fallbackBars === null ? Number.NaN : Number(fallbackBars);
      let delta = 0;
      if (live && v.live && Number.isFinite(v.beats)) {
        const moved = beats - v.beats;
        if (moved > 0 && moved <= TRANSPORT_MAX_BEAT_STEP) delta = moved / 4;
      } else if (!live && Number.isFinite(fallback) && Number.isFinite(v.fallback)) {
        let moved = fallback - v.fallback;
        if (moved < -FALLBACK_WRAP_BARS / 2) moved += FALLBACK_WRAP_BARS;
        if (moved > 0 && moved <= TRANSPORT_MAX_BEAT_STEP / 4) delta = moved;
      }
      v.bars += delta;
      v.beats = Number.isFinite(beats) ? beats : Number.NaN;
      v.fallback = Number.isFinite(fallback) ? fallback : Number.NaN;
      v.live = live;
      return v.bars;
    },
    reset() { v.bars = 0; v.beats = Number.NaN; v.fallback = Number.NaN; v.live = false; },
    get bars() { return v.bars; },
    /** The same count in beats (continuous, never wrapped). */
    get beats() { return v.bars * 4; },
  };
}

/**
 * @param {object} options
 * @param {object} [options.EffectRegistry]  the scene engine's registry (for
 *        the reactor's per-scene link suggestions)
 * @param {object} [options.ledger]  the flash budget's window to share
 *        (flash-limiter.js createFlashLedger; none: its own)
 */
export function createReactorBridge({
  EffectRegistry = null, ledger = null, limiter = createFlashLimiter({ ledger }), structureEnabled = true,
} = {}) {
  const adapter = createAudioAdapter();
  const { AudioSignal } = loadAudioSignal({});
  const { AudioReactor } = loadAudioReactor({ AudioSignal, AudioAnalysis: adapter, EffectRegistry });
  const raw = {
    kick: 0, snare: 0, hat: 0, beat: 0, flash: 0, bass: 0, mid: 0, high: 0, level: 0, speed: 1,
    subBass: 0, thumpActive: false,
  };
  // The narrow sub-bass transient, for the limiter's thump.
  const subBass = createSubBassTracker();
  const stats = { steps: 0, silent: 0 };
  // What links read: the limiter's output and the swell made from it (one
  // object, filled in again each step).
  const swell = createSwell();
  const sources = { swell: 0, bassSwell: 0 };
  // How much of the swell links get (slow drift's fade: 0 when it is off,
  // so a link that reads the swell then reads nothing).
  let swellShare = 0;
  // The mood's reaction strength (mood.js): the hits and the time surge are
  // scaled by it before the limiter, which caps them whatever it is.
  let strength = 1;
  // Our musical engine.
  const musicFeatures = createMusicFeatures();
  const musicalClock = createMusicalClock();
  const songStructure = structureEnabled ? createSongStructure() : null;
  const hardReset = { hard: true };
  const softReset = { hard: false };
  const clockState = musicalClock.state;
  let heard = false;
  // The beat count handed on: spliced from whichever clock leads.
  const clock = {
    beats: Number.NaN, oursFrom: Number.NaN, reactorFrom: Number.NaN, shown: Number.NaN,
    rate: 0, ours: false, phaseCorrection: 0, baseSpeed: 1,
  };
  const transport = { version: null, tap: null, at: Number.NaN, interrupted: false };
  const TRANSPORT_GAP_S = 1.5;
  // The hands-on controls: taps (ms), how the tempo is set ('auto' | 'tap'
  // | 'locked': /2 or x2), reactivity (a factor), the mood lock, the user's
  // audio offset (ms) and the output latency last read (s).
  const control = {
    taps: [], mode: 'auto', reactivity: 1, moodLock: 'auto', offsetMs: 0, outputLatency: 0,
  };
  let moodTracker = null;
  /** The output delay handed to the musical clock now (s). */
  function applyOutputDelay() {
    musicalClock.setOutputDelay(outputDelaySeconds(control.offsetMs, control.outputLatency));
  }
  let resetOnFrame = false;
  // Monotonic crossing counters (never reset, not even by a hard reset, so
  // a consumer comparing against a count it saw is never left waiting for
  // an old number): whole beats of the spliced count, musical bars and
  // musical phrase boundaries (4, 8 or 16 bars).
  const counts = { beat: 0, bar: 0, phrase: 0, lastBeat: Number.NaN, beatCrossed: false };
  // Crossings since the last drawn frame: at 15 frames a second the loop
  // runs react() on ticks that are not drawn (state.reactOnly), and a
  // crossing on one of those must still reach the next draw. Cleared on the
  // first tick after a drawn one (or by consumeDrawLatches()).
  const latch = { beat: false, bar: false, phrase: false, livePhrase: false, drawn: false };

  /** Counts this tick's crossings and folds them into the draw latches. */
  function countCrossings(state) {
    if (latch.drawn) clearLatches();
    const floor = Math.floor(clock.beats);
    counts.beatCrossed = false;
    if (Number.isFinite(floor)) {
      if (Number.isFinite(counts.lastBeat) && floor > counts.lastBeat) {
        counts.beat += floor - counts.lastBeat;
        counts.beatCrossed = true;
      }
      counts.lastBeat = floor;
    }
    if (clockState.barCrossed) counts.bar += 1;
    if (clockState.phraseCrossed) counts.phrase += 1;
    latch.beat ||= counts.beatCrossed;
    latch.bar ||= clockState.barCrossed === true;
    latch.phrase ||= clockState.phraseCrossed === true;
    if (clockState.phraseCrossed && clockState.clockState !== 'searching') latch.livePhrase = true;
    state.beatCrossed = latch.beat;
    state.barCrossed = latch.bar;
    // The render state's phrase: only a musical one (not a searching clock's free run).
    state.phraseCrossed = latch.livePhrase;
    if (state.reactOnly !== true) latch.drawn = true;
  }
  function clearLatches() {
    latch.beat = latch.bar = latch.phrase = latch.livePhrase = latch.drawn = false;
  }

  /** The tempo every reading reports (music(), the debug strip, data-bpm and
   *  the pace): the musical clock's while it leads, else the reactor's
   *  while it is live, else 0. */
  function liveBpm(st = AudioReactor.getState()) {
    if (oursLead()) return clockState.bpm;
    return AudioReactor.isLive() && st.bpm > 0 ? st.bpm : 0;
  }

  /** Our clock leads: locked or coasting, with a tempo, on sound; or a
   *  manual tempo holds it (sound or not). */
  function oursLead() {
    if (clockState.manual) return clockState.bpm > 0;
    return heard && clockState.bpm > 0 && clockState.clockState !== 'searching';
  }

  /** The leading clock's beats, as one count that never goes back. */
  function splice(ours, dt, bpm) {
    const reactorBeats = AudioReactor.getBeatClock();
    const source = ours ? clockState.beats : reactorBeats;
    const previous = ours ? clock.oursFrom : clock.reactorFrom;
    clock.oursFrom = clockState.beats;
    clock.reactorFrom = reactorBeats;
    if (!Number.isFinite(source)) return clock.beats;
    if (!Number.isFinite(clock.beats)) clock.beats = source;
    else {
      const nominal = dt * bpm / 60;
      const move = source >= previous ? source - previous : nominal;
      if (ours !== clock.ours || source < previous) {
        const error = (source - clock.beats - move) % 1;
        clock.phaseCorrection = error > 0.5 ? error - 1 : (error < -0.5 ? error + 1 : error);
      }
      // The scene sees a gently paced handoff, even while the musical PLL
      // is finishing a larger phase correction for the meter. A tapped
      // beat is followed faster (the flash limiter's beat clock still caps
      // the pace the scene is given).
      const limit = nominal * (ours && clockState.manual ? MANUAL_HANDOFF_SHARE : CLOCK_HANDOFF_SHARE);
      const correction = Math.max(-limit, Math.min(limit, clock.phaseCorrection));
      const advance = ours ? nominal + Math.max(-limit, Math.min(limit, move + correction - nominal))
        : Math.max(0, move + correction);
      clock.beats += advance;
      clock.phaseCorrection += move - advance;
    }
    clock.ours = ours;
    return clock.beats;
  }

  /** Clear the punch even when the loop stops calling react. */
  function resetThump(state) {
    subBass.reset();
    raw.subBass = sources.subBass = sources.thump = 0;
    raw.thumpActive = false;
    limiter.resetThump();
    sources.zoom = 1;
    if (state) state.zoom = 1;
  }

  /** Starts the music readings afresh. `hard`: a new item (tempo forgotten);
   *  soft: a pause or gap (the tempo kept as a prior; the song structure
   *  kept, so a drop after the gap is still heard). `boundary` (soft): a new
   *  song in the same stream (an ICY title, a gapless handoff): the tempo
   *  kept as a prior, the song structure (its build-ups and drops) afresh. */
  function resetMusic({ hard = true, boundary = false } = {}) {
    resetThump();
    clearLatches();
    musicFeatures.reset();
    musicalClock.reset(hard ? hardReset : softReset);
    songStructure?.reset(hard || boundary ? hardReset : softReset);
    resetOnFrame = true;
  }

  /** Steps the music engine on this tick (frame: the signal frame or null). */
  function stepMusic(frame, nowSec, dt) {
    heard = frame?.active === true;
    if (heard) {
      if (!resetOnFrame && transport.version !== null) {
        if (frame.version !== transport.version) resetMusic(hardReset);
        else if (transport.interrupted || frame.tapVersion !== transport.tap || nowSec - transport.at > TRANSPORT_GAP_S) {
          resetMusic(softReset);
        }
      }
      transport.version = frame.version;
      transport.tap = frame.tapVersion;
      transport.at = nowSec;
      transport.interrupted = false;
      resetOnFrame = false;
    } else if (transport.version !== null) {
      transport.interrupted = true;
    }
    const features = musicFeatures.step(nowSec, heard ? adapter.analysis : null, adapter.levelDb);
    musicalClock.step(nowSec, dt, features);
    if (heard) songStructure?.advance(nowSec, musicalClock, features);
  }

  /** One frame: the loop's `react` hook. Fills state.audio, state.beat,
   *  state.speed (the reactor's time surge, slew-limited) and state.sources
   *  (the limited values links read) and state.zoom (the zoom punch); all of
   *  it through the limiter. `frame` is the signal frame, or null for
   *  silence. */
  function react(state, frame, nowSec, dt, bpm = 0) {
    if (frame?.active !== true || frame.running === false) frame = null;
    // The audio output's latency, as the signal read it (0: not known).
    if (frame && frame.outputLatency !== undefined) {
      const lat = Number(frame.outputLatency);
      const safe = Number.isFinite(lat) && lat > 0 ? Math.min(OUTPUT_LATENCY_MAX_S, lat) : 0;
      if (safe !== control.outputLatency) {
        control.outputLatency = safe;
        applyOutputDelay();
      }
    }
    adapter.setFrame(frame);
    if (!frame) stats.silent += 1;
    stats.steps += 1;
    AudioReactor.update(nowSec, dt);
    stepMusic(frame, nowSec, dt);
    raw.kick = AudioReactor.getSource('kick');
    raw.snare = AudioReactor.getSource('snare');
    raw.hat = AudioReactor.getSource('hat');
    raw.beat = AudioReactor.getSource('beat');
    // Psychedelia's own global flash is not shown: the one global flash there
    // is (fx-reactions.js, off by default) is made from the hits the limiter
    // lets through, so it shares their budget instead of adding to it.
    raw.flash = 0;
    raw.bass = AudioReactor.getSource('bass');
    raw.mid = AudioReactor.getSource('mid');
    raw.high = AudioReactor.getSource('high');
    raw.level = AudioReactor.getSource('level');
    raw.speed = AudioReactor.getSpeed();
    // The adapter already corrects the float FFT for the element's volume.
    raw.subBass = subBass.step(frame ? adapter.analysis : null, dt);
    raw.thumpActive = Number.isFinite(subBass.levelDb);
    // The mood's strength and the user's reactivity, before the limiter.
    scaleReaction(raw, strength * control.reactivity, control.reactivity);
    // 70 / 118 / 160 BPM anchor the base pace, following the one tempo the
    // readings report (liveBpm: the musical clock's, else the live
    // reactor's; caller BPM only when neither has one) plus subtle build /
    // drop / breakdown phrasing. Reaches 95% of a new target in two seconds,
    // including the return to 1 on silent frames (no jump when sound stops).
    const st = AudioReactor.getState();
    const unified = liveBpm(st);
    const activeBpm = unified > 0 ? unified : (bpm > 0 && Number.isFinite(bpm) ? bpm : 0);
    let target = 1;
    if (frame?.active && activeBpm > 0) {
      target += activeBpm < 118 ? 0.22 * Math.max(-1, (activeBpm - 118) / 48) : 0.25 * Math.min(1, (activeBpm - 118) / 42);
      const ss = songStructure?.state;
      if (ss?.sectionState === 'breakdown') target -= 0.08;
      else if (ss) target += 0.06 * ss.buildAmount + 0.08 * ss.dropGlow;
      target = Math.max(0.72, Math.min(1.32, target));
    }
    if (dt > 0) {
      clock.baseSpeed += (target - clock.baseSpeed) * (1 - Math.exp(-1.5 * dt));
      if (target === 1 && Math.abs(clock.baseSpeed - 1) < 1e-4) clock.baseSpeed = 1;
    }
    raw.speed *= clock.baseSpeed;
    const out = limiter.step(nowSec, raw, dt);
    state.audio.bass = out.bass;
    state.audio.mid = out.mid;
    state.audio.high = out.high;
    state.audio.level = out.level;
    state.beat.kick = out.kick;
    state.beat.snare = out.snare;
    state.beat.hat = out.hat;
    const ours = oursLead();
    const clockBpm = unified > 0 ? unified : IDLE_BPM;
    const elapsed = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const shown = limiter.beatClock(splice(ours, elapsed, clockBpm), clockBpm, elapsed);
    countCrossings(state);
    clock.rate = elapsed > 0 && Number.isFinite(clock.shown) ? Math.max(0, shown - clock.shown) / elapsed : 0;
    clock.shown = state.beat.clock = shown;
    state.speed = out.speed;
    state.zoom = out.zoom;
    swell.step(dt, out);
    for (const key in out) sources[key] = out[key];
    sources.swell = swell.level * swellShare;
    sources.bassSwell = swell.bass * swellShare;
    state.sources = sources;
  }

  /** Beat-clock cycles a second the scene gets now. */
  function clockRate() {
    return clock.rate;
  }

  const music = {
    live: false,
    beats: 0,
    bpm: 0,
    confidence: 0,
    clockState: 'searching',
    beatPhase: 0,
    beatInBar: 1,
    bar: 0,
    barInPhrase: 1,
    phaseConfidence: 0,
    phraseConfidence: 0,
    phraseConfidence8: 0,
    phraseConfidence16: 0,
    beatCrossed: false,
    barCrossed: false,
    phraseCrossed: false,
    // Monotonic counters (countCrossings): they never go back, so a
    // consumer drawn at 15 frames a second compares counts and never misses
    // a crossing. (phraseCount below stays the song structure's.)
    beatCount: 0,
    barCount: 0,
    phraseTotal: 0,
    // The musical clock leads the beat count (locked or coasting, on sound).
    clockLeads: false,
    // Beat 1 is credible: the clock is locked and sure of its downbeat.
    downbeatLocked: false,
    nextBeatIn: 0,
    nextBarIn: 0,
    nextPhraseIn: 0,
    nextPhraseLevel: 4,
    sectionState: 'idle',
    tension: 0,
    buildAmount: 0,
    armed: false,
    dropGlow: 0,
    lift: 0,
    dropCount: 0,
    sectionCount: 0,
    phraseCount: 0,
    lastPhraseLevel: 0,
    // A manual tempo leads (Tap, /2, x2) and how it was set.
    manual: false,
    tempoMode: 'auto',
    // The mood (mood.js, with its lock), its energy, and the rhythm's
    // character ('locked' | 'organic' | 'neutral'), once a tracker is attached.
    mood: 'steady',
    energy: 0,
    rhythm: 'neutral',
  };
  const drawView = {};
  const bars = createBarTransport();

  const api = {
    react,
    resetThump,
    adapter,
    limiter,
    reactor: AudioReactor,
    raw,
    /** The narrow sub-bass tracker (createSubBassTracker). */
    subBass,
    stats,
    /** The scene being drawn shows the beat clock as a pulse (its shader
     *  wraps u_beat.w): the limiter reserves part of its budget for it. */
    setClockShown(shown) { limiter.setClockShown(shown); },
    /** A trigger effect is on: the same share is kept free for its firings. */
    setTriggersOn(on) { limiter.setTriggersOn(on); },
    /** A trigger effect fires now: true when the flash budget has room (and
     *  it is charged); false: it must not fire (flash-limiter.js charge). */
    charge() { return limiter.charge(); },
    /** The scene's cap on the time surge (scenes.js maxSpeed; none: the limiter's). */
    setSpeedCap: limiter.setSpeedCap,
    /** The links for a registered scene: the rows of its scenes.js entry
     *  (or of a bare table) that pass the link rule; none without one. */
    linksFor(def, entry = null) {
      if (!def?.name) return [];
      return sceneLinks(def, Array.isArray(entry) ? { links: entry } : entry);
    },
    clockRate,
    /** The swell (swell.js): its level and bass, slow. */
    swell,
    /** The share of the swell links read (0..1; slow drift's fade), from
     *  now on, the values already given too. */
    setSwellShare(share) {
      swellShare = share > 0 ? (share < 1 ? share : 1) : 0;
      sources.swell = swell.level * swellShare;
      sources.bassSwell = swell.bass * swellShare;
    },
    get swellShare() { return swellShare; },
    /** The reaction strength (mood.js MOOD_STRENGTH; 1 = as the reactor gives it). */
    setStrength(value) { strength = Number.isFinite(value) && value > 0 ? value : 1; },
    get strength() { return strength; },
    /** What the shuffle, the mood and the choreography read each frame:
     *  the beat count (counting up, never back), tempo and how sure it is,
     *  from the musical clock while it leads (else the reactor's, as
     *  before), with beat, bar and phrase position and the song structure.
     *  One object, filled in again on each call (nothing allocated). */
    music() {
      const ours = oursLead();
      if (ours) {
        music.live = true;
        music.bpm = clockState.bpm;
        music.confidence = clockState.confidence;
      } else {
        const st = AudioReactor.getState();
        music.live = AudioReactor.isLive();
        music.bpm = st.bpm || 0;
        music.confidence = st.tempoConfidence || 0;
      }
      music.beats = Number.isFinite(clock.beats) ? clock.beats : AudioReactor.getBeatClock();
      music.clockState = clockState.clockState;
      music.beatPhase = clockState.beatPhase;
      music.beatInBar = clockState.beatInBar;
      music.bar = clockState.bar;
      music.barInPhrase = clockState.barInPhrase;
      music.phaseConfidence = clockState.phaseConfidence;
      music.phraseConfidence = clockState.phraseConfidence;
      music.phraseConfidence8 = clockState.phraseConfidence8;
      music.phraseConfidence16 = clockState.phraseConfidence16;
      music.beatCrossed = counts.beatCrossed;
      music.barCrossed = clockState.barCrossed;
      music.phraseCrossed = clockState.phraseCrossed;
      music.beatCount = counts.beat;
      music.barCount = counts.bar;
      music.phraseTotal = counts.phrase;
      music.clockLeads = ours;
      music.downbeatLocked = clockState.clockState === 'locked' && clockState.phaseConfidence > 0;
      music.nextBeatIn = clockState.nextBeatIn;
      music.nextBarIn = clockState.nextBarIn;
      music.nextPhraseIn = clockState.nextPhraseIn;
      music.nextPhraseLevel = clockState.nextPhraseLevel;
      music.manual = clockState.manual === true;
      music.tempoMode = music.manual ? control.mode : 'auto';
      if (moodTracker) {
        music.mood = moodTracker.mood;
        music.energy = Number.isFinite(moodTracker.liveEnergy)
          ? lockedEnergy(moodTracker.liveEnergy, moodTracker.lock)
          : moodTracker.energy;
        music.rhythm = moodTracker.reading?.rhythm || 'neutral';
      }
      if (!songStructure) return music;
      const song = songStructure.state;
      music.sectionState = song.sectionState;
      music.tension = song.tension;
      music.buildAmount = song.buildAmount;
      music.armed = song.armed;
      music.dropGlow = song.dropGlow;
      music.lift = song.lift;
      music.dropCount = song.dropCount;
      music.sectionCount = song.sectionCount;
      music.phraseCount = song.phraseCount;
      music.lastPhraseLevel = song.lastPhraseLevel;
      return music;
    },
    /** music() for what runs once a drawn frame (the VJ quantizer, Track
     *  Toast, Shows, the Conductor): the same readings in an object of its
     *  own, with beatCrossed / barCrossed / phraseCrossed latched since the
     *  last drawn frame, so a crossing on a tick that was only heard (15
     *  frames a second) is not lost. react() callers keep music()'s
     *  per-tick crossings, so nothing fires twice. */
    drawMusic() {
      const now = api.music();
      for (const key in now) drawView[key] = now[key];
      drawView.beatCrossed = latch.beat;
      drawView.barCrossed = latch.bar;
      drawView.phraseCrossed = latch.phrase;
      return drawView;
    },
    /** Clears the draw latches now (they also clear on the first tick after
     *  a drawn one). */
    consumeDrawLatches: clearLatches,
    /** The musical bar transport (createBarTransport) stepped once a drawn
     *  frame with this bridge's music() and the drift clock's bars as the
     *  fallback: what counts musical bars reads it. */
    stepBars(fallbackBars) { return bars.step(api.music(), fallbackBars); },
    get musicBars() { return bars.bars; },
    /** The tempo the telemetry shows (data-bpm and the debug strip alike):
     *  music().bpm while there is sound and the music is live, else 0. */
    reportedBpm() { return heard || clockState.manual ? liveBpm() : 0; },
    /** The latches (for checking). */
    latch,
    /** The song structure (structure.js createSongStructure): step() hands
     *  out 'drop' | 'section' | 'phrase' | null, once each. */
    structure: songStructure,
    /** The musical clock and the music features (for checking). */
    musicalClock,
    musicFeatures,
    /** Starts the music readings afresh: `hard` for a new item, soft for a
     *  pause or a gap (the tempo is kept as a prior). */
    resetMusic,
    /** A tap of Tap tempo at `nowMs`: from the second tap on, the mean of
     *  the last TAP_MAX taps is the manual tempo and the tap a beat. A tap
     *  closer than TAP_MIN_GAP_S is a bounce (ignored); one further than
     *  TAP_MAX_GAP_S starts the count again. Returns getTempoControlState(). */
    tapTempo(nowMs = Date.now()) {
      const at = Number(nowMs);
      if (!Number.isFinite(at)) return api.getTempoControlState();
      const { taps } = control;
      const gap = taps.length ? (at - taps[taps.length - 1]) / 1000 : Number.NaN;
      if (gap >= 0 && gap < TAP_MIN_GAP_S) return api.getTempoControlState();
      if (!(gap >= 0 && gap <= TAP_MAX_GAP_S)) taps.length = 0;
      taps.push(at);
      if (taps.length > TAP_MAX) taps.shift();
      const bpm = tapTempoBpm(taps);
      if (bpm > 0 && musicalClock.setManualTempo(bpm)) {
        musicalClock.alignBeat();
        control.mode = 'tap';
      }
      return api.getTempoControlState();
    },
    /** /2 (0.5) or x2 (2): the tempo now (manual, else the detected one)
     *  times `factor`, held as a manual tempo until Auto. False with no
     *  tempo to scale. */
    scaleTempo(factor) {
      const by = Number(factor);
      const now = clockState.manual ? clockState.bpm : api.reportedBpm();
      if (!(by > 0) || !Number.isFinite(by) || !(now > 0)) return false;
      if (!musicalClock.setManualTempo(now * by)) return false;
      control.mode = 'locked';
      control.taps.length = 0;
      return true;
    },
    /** Auto: the detected tempo leads again. */
    clearTempoOverride() {
      control.taps.length = 0;
      control.mode = 'auto';
      return musicalClock.clearManualTempo();
    },
    /** Beat 1 is now: on a manual tempo the phase snaps to the beat and a
     *  new bar starts there (held); else the detected clock's beats are
     *  relabeled (musical-clock.js anchorDownbeat). */
    tapDownbeat() {
      return musicalClock.snapDownbeat();
    },
    /** Reactivity, percent (REACTIVITY_MIN..REACTIVITY_MAX; 100: as heard). */
    setReactivity(pct) {
      control.reactivity = normalizeReactivity(pct) / 100;
      return control.reactivity;
    },
    get reactivity() { return Math.round(control.reactivity * 100); },
    /** The mood lock ('auto' | 'calm' | 'steady' | 'energetic'). */
    setMoodLock(lock) {
      control.moodLock = normalizeMoodLock(lock);
      moodTracker?.setLock?.(control.moodLock);
      return control.moodLock;
    },
    get moodLock() { return control.moodLock; },
    /** The user's audio offset (ms, 0..AUDIO_OFFSET_MAX_MS). */
    setAudioOffsetMs(ms) {
      control.offsetMs = normalizeAudioOffsetMs(ms);
      applyOutputDelay();
      return control.offsetMs;
    },
    /** The mood tracker music() reads its mood from (and the lock goes to). */
    attachMood(tracker) {
      moodTracker = tracker || null;
      moodTracker?.setLock?.(control.moodLock);
      return tracker;
    },
    /** What Beat & Music Controls shows (one new object a call). */
    getTempoControlState() {
      const manual = clockState.manual === true;
      const structure = songStructure?.state;
      return {
        mode: manual ? control.mode : 'auto',
        manual,
        bpm: manual ? clockState.bpm : api.reportedBpm(),
        taps: control.taps.length,
        clockState: clockState.clockState,
        live: manual || oursLead() || AudioReactor.isLive(),
        bar: clockState.bar,
        beatInBar: clockState.beatInBar,
        barInPhrase: clockState.barInPhrase,
        reactivity: Math.round(control.reactivity * 100),
        moodLock: control.moodLock,
        mood: moodTracker ? moodTracker.mood : 'steady',
        energy: moodTracker ? moodTracker.energy : 0,
        section: structure ? structure.sectionState : 'idle',
        lift: structure ? structure.lift : 0,
        audioOffsetMs: control.offsetMs,
        outputLatencyMs: Math.round(Math.min(OUTPUT_LATENCY_MAX_S, Math.max(0, Number(control.outputLatency) || 0)) * 1000),
        delayMs: Math.round(musicalClock.outputDelay * 1000),
      };
    },
    /** What the developer strip shows. */
    snapshot() {
      const st = AudioReactor.getState();
      return {
        active: st.active === true,
        bass: limiter.out.bass,
        mid: limiter.out.mid,
        treble: limiter.out.high,
        kick: limiter.out.kick,
        snare: limiter.out.snare,
        hat: limiter.out.hat,
        bpm: heard || clockState.manual ? liveBpm(st) : 0, // as reportedBpm()
        confidence: oursLead() ? clockState.confidence : st.tempoConfidence || 0,
        // the beat clock the scene gets (after the limiter), cycles a second.
        clock: clockRate(),
        zoom: limiter.out.zoom,
        // motion only: the thump and the narrow sub-bass it hears.
        thump: limiter.out.thump,
        subBass: limiter.out.subBass,
        held: limiter.stats.held,
        // The musical clock and the song structure.
        beatInBar: structureEnabled ? clockState.beatInBar : undefined,
        barInPhrase: structureEnabled ? clockState.barInPhrase : undefined,
        phaseConfidence: structureEnabled ? clockState.phaseConfidence : undefined,
        clockState: clockState.clockState,
        sectionState: songStructure?.state.sectionState,
        tension: songStructure?.state.tension,
        dropCount: songStructure?.state.dropCount,
        sectionCount: songStructure?.state.sectionCount,
      };
    },
  };
  return api;
}
