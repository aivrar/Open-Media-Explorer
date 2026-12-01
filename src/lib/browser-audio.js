/**
 * Virtual Web Audio AnalyserNode backed by Windows WASAPI Process Loopback PCM.
 *
 * Computes a Blackman-windowed 2048-point radix-2 FFT with exponential smoothing
 * matching the Web Audio API AnalyserNode specification so the Visualizer and
 * player-bar LED meter react identically to Browser tab audio.
 */

export const LOOPBACK_FFT_SIZE = 2048;
export const LOOPBACK_BIN_COUNT = LOOPBACK_FFT_SIZE / 2;
export const LOOPBACK_MIN_DB = -100;
export const LOOPBACK_MAX_DB = -30;
export const LOOPBACK_SMOOTHING = 0.8;
// PCM packets are fetched over HTTP and run through a 2048-point FFT on the
// main thread. The player-bar meter samples at 15 FPS, so pacing defaults to
// ~15 polls a second; a faster reader (the Visualizer) pulls it up to ~30.
const POLL_INTERVAL_MS = 66;
const FAST_POLL_INTERVAL_MS = 33;
const READ_IDLE_MS = 500;
const STALE_NULL_LIMIT = 4;

function buildBitReverse(size) {
  const table = new Uint16Array(size);
  const bits = Math.round(Math.log2(size));
  for (let i = 0; i < size; i += 1) {
    let reversed = 0;
    let x = i;
    for (let b = 0; b < bits; b += 1) {
      reversed = (reversed << 1) | (x & 1);
      x >>= 1;
    }
    table[i] = reversed;
  }
  return table;
}

function buildBlackmanWindow(size) {
  const win = new Float32Array(size);
  const a0 = 0.42;
  const a1 = 0.5;
  const a2 = 0.08;
  const denom = size - 1;
  for (let i = 0; i < size; i += 1) {
    const phase = (2 * Math.PI * i) / denom;
    win[i] = a0 - a1 * Math.cos(phase) + a2 * Math.cos(2 * phase);
  }
  return win;
}

function buildTwiddles(size) {
  const half = size >> 1;
  const cos = new Float32Array(half);
  const sin = new Float32Array(half);
  for (let i = 0; i < half; i += 1) {
    const angle = (-2 * Math.PI * i) / size;
    cos[i] = Math.cos(angle);
    sin[i] = Math.sin(angle);
  }
  return { cos, sin };
}

const BIT_REV = buildBitReverse(LOOPBACK_FFT_SIZE);
const BLACKMAN = buildBlackmanWindow(LOOPBACK_FFT_SIZE);
const TWIDDLES = buildTwiddles(LOOPBACK_FFT_SIZE);

/**
 * Pure FFT spectrum calculator matching Web Audio AnalyserNode conventions.
 * Writes float dB values into `spectrumDb` and 0..255 bytes into `spectrumByte`.
 */
export function computeSpectrumFrame(
  samples,
  {
    re,
    im,
    smoothedMag,
    spectrumDb,
    spectrumByte,
    smoothing = LOOPBACK_SMOOTHING,
    minDb = LOOPBACK_MIN_DB,
    maxDb = LOOPBACK_MAX_DB,
  },
) {
  const n = LOOPBACK_FFT_SIZE;
  const bins = LOOPBACK_BIN_COUNT;
  for (let i = 0; i < n; i += 1) {
    const j = BIT_REV[i];
    const sample = samples[j];
    re[i] = (Number.isFinite(sample) ? sample : 0) * BLACKMAN[j];
    im[i] = 0;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let start = 0; start < n; start += len) {
      let tw = 0;
      for (let k = 0; k < half; k += 1) {
        const i1 = start + k;
        const i2 = i1 + half;
        const wr = TWIDDLES.cos[tw];
        const wi = TWIDDLES.sin[tw];
        tw += step;
        const tr = wr * re[i2] - wi * im[i2];
        const ti = wr * im[i2] + wi * re[i2];
        re[i2] = re[i1] - tr;
        im[i2] = im[i1] - ti;
        re[i1] += tr;
        im[i1] += ti;
      }
    }
  }

  const invN = 1 / n;
  const span = maxDb - minDb;
  const keep = Math.max(0, Math.min(0.99, smoothing));
  const take = 1 - keep;

  for (let i = 0; i < bins; i += 1) {
    const mag = Math.hypot(re[i], im[i]) * invN;
    const smooth = keep * smoothedMag[i] + take * mag;
    smoothedMag[i] = smooth;
    if (smooth <= 1e-12) {
      spectrumDb[i] = Number.NEGATIVE_INFINITY;
      spectrumByte[i] = 0;
    } else {
      const db = 20 * Math.log10(smooth);
      spectrumDb[i] = db;
      const norm = (db - minDb) / span;
      spectrumByte[i] = norm <= 0 ? 0 : (norm >= 1 ? 255 : Math.round(norm * 255));
    }
  }
}

/**
 * Create a lazy, allocation-free virtual AnalyserNode fed by binary PCM packets
 * (`<II` header `[seq, sampleRate]` + 2048 float32 samples).
 */
export function createBrowserAudioBridge({ fetchPcm, pollIntervalMs = POLL_INTERVAL_MS, clock } = {}) {
  const slowInterval = Number.isFinite(pollIntervalMs) && pollIntervalMs > 0 ? pollIntervalMs : POLL_INTERVAL_MS;
  const fastInterval = Math.min(FAST_POLL_INTERVAL_MS, slowInterval);
  const now = typeof clock === 'function'
    ? clock
    : () => (globalThis.performance?.now?.() ?? Date.now());
  const re = new Float32Array(LOOPBACK_FFT_SIZE);
  const im = new Float32Array(LOOPBACK_FFT_SIZE);
  const smoothedMag = new Float32Array(LOOPBACK_BIN_COUNT);
  const waveform = new Float32Array(LOOPBACK_FFT_SIZE);
  const spectrumDb = new Float32Array(LOOPBACK_BIN_COUNT).fill(Number.NEGATIVE_INFINITY);
  const spectrumByte = new Uint8Array(LOOPBACK_BIN_COUNT);
  const context = { sampleRate: 48000 };

  let active = false;
  let inFlight = false;
  let generation = 0;
  let activeAbort = null;
  let timer = 0;
  let lastSeq = -1;
  let hasPacket = false;
  let decayedSilent = true;
  let consecutiveNulls = 0;
  let consecutiveErrors = 0;
  let lastReadAt = 0;
  let readInterval = 0;

  // Follow the fastest reader: poll about as often as frames are read, never
  // faster than fastInterval nor slower than slowInterval while active.
  function noteRead() {
    const at = now();
    const gap = at - lastReadAt;
    // Several getters in one frame count as one read.
    if (lastReadAt && gap < 4) return;
    if (lastReadAt && gap < READ_IDLE_MS) {
      readInterval = readInterval ? readInterval * 0.75 + gap * 0.25 : gap;
    } else {
      readInterval = 0;
    }
    lastReadAt = at;
  }

  function pacedInterval() {
    if (!readInterval || now() - lastReadAt > READ_IDLE_MS) return slowInterval;
    return Math.max(fastInterval, Math.min(slowInterval, readInterval));
  }

  const analyserNode = {
    fftSize: LOOPBACK_FFT_SIZE,
    frequencyBinCount: LOOPBACK_BIN_COUNT,
    minDecibels: LOOPBACK_MIN_DB,
    maxDecibels: LOOPBACK_MAX_DB,
    smoothingTimeConstant: LOOPBACK_SMOOTHING,
    context,
    getByteFrequencyData(target) {
      if (!target) return;
      noteRead();
      const count = Math.min(target.length, spectrumByte.length);
      for (let i = 0; i < count; i += 1) target[i] = spectrumByte[i];
    },
    getFloatFrequencyData(target) {
      if (!target) return;
      noteRead();
      const count = Math.min(target.length, spectrumDb.length);
      for (let i = 0; i < count; i += 1) target[i] = spectrumDb[i];
    },
    getFloatTimeDomainData(target) {
      if (!target) return;
      noteRead();
      const count = Math.min(target.length, waveform.length);
      for (let i = 0; i < count; i += 1) target[i] = waveform[i];
    },
  };

  function applyPacket(buffer) {
    if (!buffer || buffer.byteLength < 8 + LOOPBACK_FFT_SIZE * 4) return false;
    const view = new DataView(buffer);
    const seq = view.getUint32(0, true);
    const rate = view.getUint32(4, true);
    if (rate >= 8000 && rate <= 192000) context.sampleRate = rate;
    lastSeq = seq;
    const incoming = new Float32Array(buffer, 8, LOOPBACK_FFT_SIZE);
    for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
      const sample = incoming[i];
      waveform[i] = Number.isFinite(sample) ? Math.max(-4, Math.min(4, sample)) : 0;
    }
    computeSpectrumFrame(waveform, {
      re,
      im,
      smoothedMag,
      spectrumDb,
      spectrumByte,
    });
    hasPacket = true;
    decayedSilent = false;
    return true;
  }

  function nextPollDelay() {
    if (consecutiveErrors > 0) {
      return Math.min(1000, slowInterval * (2 ** Math.min(consecutiveErrors + 1, 6)));
    }
    if (consecutiveNulls >= STALE_NULL_LIMIT) {
      const steps = Math.min(4, Math.floor((consecutiveNulls - STALE_NULL_LIMIT) / 4));
      return Math.max(slowInterval, [50, 100, 200, 350, 500][steps]);
    }
    return pacedInterval();
  }

  function scheduleNext() {
    if (!active || timer) return;
    timer = setTimeout(pollOnce, nextPollDelay());
  }

  async function pollOnce() {
    timer = 0;
    if (!active || inFlight) return;
    const myGen = generation;
    inFlight = true;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    activeAbort = controller;
    try {
      const buffer = await fetchPcm(lastSeq, undefined, controller ? { signal: controller.signal } : undefined);
      if (!active || myGen !== generation) return;
      consecutiveErrors = 0;
      if (buffer) {
        consecutiveNulls = 0;
        applyPacket(buffer);
      } else {
        consecutiveNulls += 1;
        if (consecutiveNulls >= STALE_NULL_LIMIT && hasPacket && !decayedSilent) {
          waveform.fill(0);
          computeSpectrumFrame(waveform, {
            re,
            im,
            smoothedMag,
            spectrumDb,
            spectrumByte,
          });
          let peak = 0;
          for (let i = 0; i < smoothedMag.length; i += 1) {
            if (smoothedMag[i] > peak) peak = smoothedMag[i];
          }
          if (peak <= 1e-11) {
            decayedSilent = true;
            smoothedMag.fill(0);
            spectrumDb.fill(Number.NEGATIVE_INFINITY);
            spectrumByte.fill(0);
          }
        }
      }
    } catch (_) {
      if (active && myGen === generation) consecutiveErrors += 1;
    } finally {
      if (activeAbort === controller) activeAbort = null;
      inFlight = false;
      if (active && !timer) scheduleNext();
    }
  }

  function getAnalyser() {
    if (!active) {
      active = true;
      generation += 1;
      consecutiveNulls = 0;
      consecutiveErrors = 0;
      if (inFlight) scheduleNext();
      else pollOnce();
    }
    // Always return the virtual analyser immediately so audioSignal keeps the
    // tap alive while the first async PCM packet arrives (~5 ms).
    return analyserNode;
  }

  function release() {
    active = false;
    generation += 1;
    hasPacket = false;
    decayedSilent = true;
    lastSeq = -1;
    consecutiveNulls = 0;
    consecutiveErrors = 0;
    lastReadAt = 0;
    readInterval = 0;
    activeAbort?.abort();
    activeAbort = null;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    waveform.fill(0);
    smoothedMag.fill(0);
    spectrumDb.fill(Number.NEGATIVE_INFINITY);
    spectrumByte.fill(0);
  }

  return {
    getAnalyser,
    release,
    applyPacket,
    get active() { return active; },
    get hasPacket() { return hasPacket; },
  };
}
