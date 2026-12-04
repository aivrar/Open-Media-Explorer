/** Synthetic songs as the analyser would show them: a float dB spectrum
 *  (2048-point FFT at 48 kHz: 1024 bins of 23.4 Hz) and a level (dBFS) per
 *  frame, drawn straight from the parts playing at that moment (no audio,
 *  no FFT: fast and exactly repeatable).
 *
 *  A song is a tempo, a groove style and a list of sections, each a number
 *  of bars (plus `extraBeats`, so the next section can land on any beat):
 *    groove     kick, backbeat snare, hats, bass, soft pad, a crash on the
 *               first bar of every four
 *    verse      as groove, quieter pad and hats on the beat, no crash
 *    chorus     as groove, louder and brighter (a lead in the mid and air)
 *    build      snare roll speeding up, riser noise sweeping up, the bass
 *               thinned out (high-passed), the level rising (unless `flat`)
 *    breakdown  pad and a soft high bass only: no drums, no sub
 *    drop       the full groove with more sub, a crash on its first beat
 *    speech     a voice (syllables at an uneven pace), no pulse
 *    silence    nothing
 *  Every bar changes the bass note and the chord on Beat 1 (progression
 *  I I IV V), which is what the downbeat is heard from, with the crash on
 *  the first bar of each four-bar phrase.
 *  `flat`: a loudness-flat master (a slow compressor holds the level, so
 *  builds and drops show in the spectrum but hardly in the level).
 *  `latency`: the analyser shows the sound this late (s; the clock
 *  compensates its ANALYSER_LATENCY_S).
 */

export const SAMPLE_RATE = 48000;
export const FFT_SIZE = 2048;
export const BINS = FFT_SIZE / 2;
export const BIN_HZ = SAMPLE_RATE / FFT_SIZE;

export const STYLES = Object.freeze({
  four: { kicks: [0, 1, 2, 3], snares: [1, 3], hats: 2 },
  rock: { kicks: [0, 2, 2.5], snares: [1, 3], hats: 2 },
  dnb: { kicks: [0, 2.5], snares: [1, 3], hats: 2 },
  halftime: { kicks: [0, 1.75, 2.5], snares: [1, 3], hats: 2 },
});
const PROGRESSION = [0, 0, 5, 7];

const pow = (db) => 10 ** (db / 10);

function gaussShape(out, centreHz, widthHz, db) {
  const peak = pow(db);
  for (let bin = 1; bin < BINS; bin += 1) {
    const d = (bin * BIN_HZ - centreHz) / widthHz;
    if (d > -6 && d < 6) out[bin] += peak * Math.exp(-0.5 * d * d);
  }
}
function bandShape(out, lowHz, highHz, db, slopeDbPerOct = 0) {
  const peak = pow(db);
  for (let bin = 1; bin < BINS; bin += 1) {
    const hz = bin * BIN_HZ;
    if (hz >= lowHz && hz <= highHz) out[bin] += peak * pow(slopeDbPerOct * Math.log2(hz / lowHz));
  }
}

const KICK = new Float64Array(BINS);
gaussShape(KICK, 55, 16, -14);
gaussShape(KICK, 140, 40, -30);
bandShape(KICK, 1000, 5000, -52);
const SNARE = new Float64Array(BINS);
gaussShape(SNARE, 200, 40, -30);
bandShape(SNARE, 900, 10000, -42, -2);
const HAT = new Float64Array(BINS);
bandShape(HAT, 6000, 12000, -46);
const CRASH = new Float64Array(BINS);
bandShape(CRASH, 3000, 12000, -50);
const LEAD = new Float64Array(BINS);
gaussShape(LEAD, 1200, 300, -40);
gaussShape(LEAD, 2400, 500, -46);
bandShape(LEAD, 3000, 9000, -56);

/** A tiny repeatable random sequence. */
export function seeded(seed = 1) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * @param {object} options
 * @param {number} options.bpm
 * @param {string} [options.style]  STYLES key
 * @param {Array<{kind: string, bars?: number, extraBeats?: number, seconds?: number}>} options.sections
 * @param {boolean} [options.flat]
 * @param {number} [options.latency]
 * @param {number} [options.seed]
 */
export function song({ bpm, style = 'four', sections, flat = false, latency = 0.035, seed = 3, root = 33 } = {}) {
  const pattern = STYLES[style] || STYLES.four;
  const beatS = 60 / bpm;
  const parts = [];
  let beats = 0;
  let seconds = 0;
  for (const section of sections) {
    const timed = section.kind === 'speech' || section.kind === 'silence';
    const length = timed && section.seconds ? section.seconds / beatS : (section.bars || 0) * 4 + (section.extraBeats || 0);
    parts.push({ ...section, fromBeat: beats, toBeat: beats + length, from: seconds, to: seconds + length * beatS });
    beats += length;
    seconds += length * beatS;
  }
  const random = seeded(seed);
  const power = new Float64Array(BINS);
  const spectrumDb = new Float32Array(BINS);
  const analysis = {
    active: true, spectrumDb, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE, signalVersion: 1,
  };
  let compressorDb = Number.NaN;
  let lastT = Number.NaN;
  let syllableEnd = 0;
  let syllableOn = false;
  let syllableHz = 140;

  const sectionAt = (t) => {
    for (const part of parts) if (t >= part.from && t < part.to) return part;
    return null;
  };

  /** Strokes at the given beats-in-bar positions: the summed envelope. */
  function strokes(positions, inBar, tau, barBeats = 4) {
    let env = 0;
    for (const at of positions) {
      let age = (inBar - at) * beatS;
      if (age < 0) age += barBeats * beatS;
      if (age >= 0 && age < 8 * tau) env += Math.exp(-age / tau);
    }
    return env;
  }

  function addTone(hz, db, widthHz = 3) {
    if (!(hz > 0)) return;
    const peak = pow(db);
    const centre = hz / BIN_HZ;
    const from = Math.max(1, Math.floor(centre - 3));
    const to = Math.min(BINS - 1, Math.ceil(centre + 3));
    for (let bin = from; bin <= to; bin += 1) {
      const d = (bin * BIN_HZ - hz) / Math.max(widthHz, BIN_HZ * 0.6);
      power[bin] += peak * Math.exp(-0.5 * d * d);
    }
  }

  /** The spectrum and level the analyser shows at `now` (s). */
  function frameAt(now) {
    const t = now - latency;
    const dt = Number.isFinite(lastT) && t > lastT ? t - lastT : 0;
    lastT = t;
    power.fill(pow(-100));
    const part = t >= 0 ? sectionAt(t) : null;
    const kind = part ? part.kind : 'silence';
    if (kind !== 'silence') {
      const beat = t / beatS;
      const inSection = beat - part.fromBeat;
      const sectionBeats = part.toBeat - part.fromBeat;
      const progress = sectionBeats > 0 ? Math.min(1, inSection / sectionBeats) : 0;
      const bar = Math.floor(beat / 4);
      const inBar = beat - bar * 4;
      const note = root + PROGRESSION[((bar % 4) + 4) % 4];
      const bassHz = 440 * 2 ** ((note - 69) / 12);
      const drums = kind === 'groove' || kind === 'verse' || kind === 'chorus' || kind === 'drop' || kind === 'build';
      let gainDb = 0;
      if (kind === 'chorus') gainDb = 2;
      if (kind === 'drop') gainDb = 1;
      if (kind === 'build') gainDb = -3 + 6 * progress;
      if (kind === 'breakdown') gainDb = -4;
      const g = pow(gainDb);
      if (drums) {
        let kick = strokes(pattern.kicks, inBar, 0.09);
        if (kind === 'build') kick *= progress < 0.75 ? 1 : 0.15;
        let snare = strokes(pattern.snares, inBar, 0.07);
        if (kind === 'build') {
          const step = progress < 0.5 ? 1 : (progress < 0.75 ? 0.5 : 0.25);
          const age = ((inBar % step) * beatS);
          snare = Math.exp(-age / 0.05) * (0.5 + 0.5 * progress);
        }
        const hatStep = kind === 'verse' ? 1 : (kind === 'build' && progress > 0.5 ? 0.25 : 1 / pattern.hats);
        const hat = Math.exp(-((inBar % hatStep) * beatS) / 0.025);
        // (A build high-passes the kick with the bass.)
        const subBoost = kind === 'drop' ? pow(3) : (kind === 'build' ? pow(-20 * progress) : 1);
        for (let bin = 1; bin < BINS; bin += 1) {
          power[bin] += g * (kick * KICK[bin] * (bin * BIN_HZ < 130 ? subBoost : 1) + snare * SNARE[bin] + 0.8 * hat * HAT[bin]);
        }
        if ((kind === 'groove' || kind === 'drop' || kind === 'chorus') && bar % 4 === 0) {
          const crashAge = inBar * beatS;
          const crash = Math.exp(-crashAge / 0.8);
          for (let bin = 1; bin < BINS; bin += 1) power[bin] += g * crash * CRASH[bin];
        }
      }
      // Bass: sub fundamental (thinned out in a build, gone in a breakdown).
      if (kind !== 'speech') {
        let subDb = kind === 'drop' ? -24 : -27;
        if (kind === 'build') subDb -= 20 * progress;
        if (kind === 'breakdown') subDb = -60;
        addTone(bassHz, subDb + gainDb);
        addTone(bassHz * 2, -36 + gainDb + (kind === 'breakdown' ? 6 : 0));
        addTone(bassHz * 4, -44 + gainDb);
        // Pad: the chord an octave and two up.
        let padDb = kind === 'breakdown' ? -34 : (kind === 'verse' ? -44 : (kind === 'chorus' ? -36 : -40));
        if (kind === 'build') padDb = -40 + 4 * progress;
        for (const interval of [24, 28, 31, 36]) addTone(440 * 2 ** ((note + interval - 69) / 12), padDb + gainDb, 4);
      }
      if (kind === 'chorus') for (let bin = 1; bin < BINS; bin += 1) power[bin] += g * LEAD[bin];
      if (kind === 'build') {
        const centre = Math.log2(800) + progress * (Math.log2(9000) - Math.log2(800));
        const peak = pow(-50 + 16 * progress);
        for (let bin = 20; bin < BINS; bin += 1) {
          const d = (Math.log2(bin * BIN_HZ) - centre) / 0.6;
          if (d > -4 && d < 4) power[bin] += peak * Math.exp(-0.5 * d * d);
        }
      }
      if (kind === 'speech') {
        if (t >= syllableEnd) {
          syllableOn = !syllableOn;
          syllableEnd = t + (syllableOn ? 0.08 + 0.22 * random() : 0.04 + 0.2 * random());
          syllableHz = 110 + 80 * random();
        }
        if (syllableOn) {
          for (let h = 1; h <= 20; h += 1) {
            const hz = syllableHz * h;
            const formant = Math.exp(-0.5 * ((hz - 600) / 250) ** 2) + 0.6 * Math.exp(-0.5 * ((hz - 1700) / 400) ** 2);
            addTone(hz, -34 + 10 * Math.log10(0.02 + formant), 6);
          }
          bandShape(power, 3000, 7000, -62);
        }
      }
    }
    let total = 0;
    for (let bin = 1; bin < BINS; bin += 1) {
      const jitter = 1 + 0.12 * (random() - 0.5);
      power[bin] *= jitter;
      total += power[bin];
    }
    let levelDb = 10 * Math.log10(total) + 8;
    let shift = 0;
    if (flat && kind !== 'silence') {
      if (!Number.isFinite(compressorDb)) compressorDb = levelDb;
      compressorDb += (levelDb - compressorDb) * (1 - Math.exp(-(dt > 0 ? dt : 0) / 0.4));
      shift = 0.85 * (-12 - compressorDb);
      levelDb += shift;
    }
    for (let bin = 0; bin < BINS; bin += 1) spectrumDb[bin] = 10 * Math.log10(power[bin]) + shift;
    analysis.active = kind !== 'silence';
    return { analysis, levelDb: kind === 'silence' ? Number.NEGATIVE_INFINITY : levelDb, kind };
  }

  return {
    bpm,
    beatS,
    parts,
    duration: seconds,
    latency,
    frameAt,
    /** The section starting at `index` (its start time, s). */
    startOf(index) { return parts[index].from; },
    /** True beats at time t (sound time, s). */
    beatsAt(t) { return t / beatS; },
  };
}

/** Steps through `seconds` of `track` at `fps` (with `jitter` 0..1: each step
 *  1/fps moved by up to that share either way), calling `each(now, dt,
 *  frame)`. */
export function play(track, { seconds = track.duration, fps = 60, jitter = 0, from = 0, seed = 9, each }) {
  const random = seeded(seed);
  let now = from;
  let last = from - 1 / fps;
  const end = from + seconds;
  while (now < end) {
    const frame = track.frameAt(now);
    each(now, now - last, frame);
    last = now;
    now += jitter ? (1 + jitter * (2 * random() - 1)) / fps : 1 / fps;
  }
  return now;
}

/** A signal frame (lib/audio-signal.js shape) for the reactor bridge from a
 *  sim frame. Reuses one object and its arrays. */
export function signalFrames() {
  const spectrum = new Uint8Array(BINS);
  const waveform = new Uint8Array(FFT_SIZE).fill(128);
  const frame = {
    active: true, spectrum, spectrumDb: null, waveform, sampleRate: SAMPLE_RATE, fftSize: FFT_SIZE,
    minDecibels: -85, maxDecibels: -15, version: 1, volume: 1, rms: 0, time: 0,
  };
  return (now, simFrame, version = 1) => {
    if (!simFrame.analysis.active) return null;
    const db = simFrame.analysis.spectrumDb;
    for (let bin = 0; bin < BINS; bin += 1) {
      const value = Math.round(((db[bin] + 85) / 70) * 255);
      spectrum[bin] = value < 0 ? 0 : (value > 255 ? 255 : value);
    }
    frame.spectrumDb = db;
    frame.rms = 10 ** (simFrame.levelDb / 20);
    frame.version = version;
    frame.time = now;
    return frame;
  };
}
