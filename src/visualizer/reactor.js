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
 */

import loadAudioSignal from './vendor/psychedelia/engine/audio-signal.js';
import loadAudioReactor from './vendor/psychedelia/engine/audio-reactor.js';
import { createFlashLimiter } from './flash-limiter.js';
import { createSwell } from './swell.js';
import { createMusicFeatures } from './music-features.js';
import { createMusicalClock } from './musical-clock.js';
import { createSongStructure } from './structure.js';

/** What Psychedelia's own analyser reports (audio-analysis.js). */
export const PSYCHEDELIA_DB = Object.freeze({ min: -100, max: -30 });
/** The reactor's clock pace with no tempo (its fallback without Studio Music). */
export const IDLE_BPM = 120;
const CLOCK_HANDOFF_SHARE = 0.035;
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
 *  resolution is lost). Into the adapter's own arrays: the frame itself is
 *  shared (the player-bar meter reads it) and never changed. */
export function createAudioAdapter() {
  let frame = null;
  let converted = null;
  let boostedDb = null;
  let boostedWave = null;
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
  let resetOnFrame = false;

  /** Our clock leads: locked or coasting, with a tempo, on sound. */
  function oursLead() {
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
      // is finishing a larger phase correction for the meter.
      const limit = nominal * CLOCK_HANDOFF_SHARE;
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
   *  kept, so a drop after the gap is still heard). */
  function resetMusic({ hard = true } = {}) {
    resetThump();
    musicFeatures.reset();
    musicalClock.reset(hard ? hardReset : softReset);
    songStructure?.reset(hard ? hardReset : softReset);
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
    if (strength !== 1) {
      raw.subBass = Math.min(1, raw.subBass * strength);
      raw.kick *= strength;
      raw.snare *= strength;
      raw.hat *= strength;
      raw.beat *= strength;
      raw.speed = 1 + (raw.speed - 1) * strength;
    }
    // 70 / 118 / 160 BPM anchor the base pace, following the locked or coasting
    // musical clock first (with caller BPM as fallback) plus subtle build / drop /
    // breakdown phrasing. Reaches 95% of a new target in two seconds,
    // including the return to 1 on silent frames (no jump when sound stops).
    const activeBpm = oursLead() ? clockState.bpm : (bpm > 0 && Number.isFinite(bpm) ? bpm : 0);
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
    const st = AudioReactor.getState();
    const ours = oursLead();
    const clockBpm = ours ? clockState.bpm : (AudioReactor.isLive() && st.bpm > 0 ? st.bpm : IDLE_BPM);
    const elapsed = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const shown = limiter.beatClock(splice(ours, elapsed, clockBpm), clockBpm, elapsed);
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
    barCrossed: false,
    phraseCrossed: false,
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
  };

  return {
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
      music.barCrossed = clockState.barCrossed;
      music.phraseCrossed = clockState.phraseCrossed;
      music.nextBeatIn = clockState.nextBeatIn;
      music.nextBarIn = clockState.nextBarIn;
      music.nextPhraseIn = clockState.nextPhraseIn;
      music.nextPhraseLevel = clockState.nextPhraseLevel;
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
    /** The song structure (structure.js createSongStructure): step() hands
     *  out 'drop' | 'section' | 'phrase' | null, once each. */
    structure: songStructure,
    /** The musical clock and the music features (for checking). */
    musicalClock,
    musicFeatures,
    /** Starts the music readings afresh: `hard` for a new item, soft for a
     *  pause or a gap (the tempo is kept as a prior). */
    resetMusic,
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
        bpm: heard ? (oursLead() ? clockState.bpm : st.bpm || 0) : 0,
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
}
