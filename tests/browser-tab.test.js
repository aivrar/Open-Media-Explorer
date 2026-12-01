import test from 'node:test';
import assert from 'node:assert/strict';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  computeSpectrumFrame,
  createBrowserAudioBridge,
  LOOPBACK_BIN_COUNT,
  LOOPBACK_FFT_SIZE,
} from '../src/lib/browser-audio.js';
import {
  canonicalWebUrl,
  isWebBookmarkItem,
  makeBrowserFavoriteItem,
} from '../src/lib/browser-client.js';
import { getSourceLabel } from '../src/lib/sources.js';

function makePcmPacket(seq, sampleRate, samples) {
  const buf = new ArrayBuffer(8 + LOOPBACK_FFT_SIZE * 4);
  const view = new DataView(buf);
  view.setUint32(0, seq, true);
  view.setUint32(4, sampleRate, true);
  new Float32Array(buf, 8, LOOPBACK_FFT_SIZE).set(samples);
  return buf;
}

test('browser FFT detects a 1 kHz sine wave at the expected frequency bin', () => {
  const sampleRate = 48000;
  const freqHz = 1000;
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.8 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  const state = {
    re: new Float32Array(LOOPBACK_FFT_SIZE),
    im: new Float32Array(LOOPBACK_FFT_SIZE),
    smoothedMag: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumDb: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumByte: new Uint8Array(LOOPBACK_BIN_COUNT),
    smoothing: 0,
  };
  computeSpectrumFrame(samples, state);

  let peakBin = 0;
  let peakDb = Number.NEGATIVE_INFINITY;
  for (let i = 1; i < LOOPBACK_BIN_COUNT; i += 1) {
    if (state.spectrumDb[i] > peakDb) {
      peakDb = state.spectrumDb[i];
      peakBin = i;
    }
  }
  const expectedBin = Math.round((freqHz * LOOPBACK_FFT_SIZE) / sampleRate);
  assert.ok(Math.abs(peakBin - expectedBin) <= 1, `peakBin=${peakBin}, expected~${expectedBin}`);
  assert.ok(state.spectrumByte[peakBin] > 200, `expected strong peak byte, got ${state.spectrumByte[peakBin]}`);
});

test('browser audio bridge exposes AnalyserNode interface and resets cleanly on release', () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null });
  assert.equal(bridge.applyPacket(makePcmPacket(1, 48000, samples)), true);
  const analyser = bridge.getAnalyser();
  assert.ok(analyser);
  assert.equal(analyser.fftSize, LOOPBACK_FFT_SIZE);
  assert.equal(analyser.context.sampleRate, 48000);

  const bytes = new Uint8Array(LOOPBACK_BIN_COUNT);
  const floats = new Float32Array(LOOPBACK_BIN_COUNT);
  const wave = new Float32Array(LOOPBACK_FFT_SIZE);
  analyser.getByteFrequencyData(bytes);
  analyser.getFloatFrequencyData(floats);
  analyser.getFloatTimeDomainData(wave);

  assert.ok(bytes.some((v) => v > 0));
  assert.ok(floats.some((v) => Number.isFinite(v) && v > -80));
  assert.ok(Math.abs(wave[10] - samples[10]) < 1e-6);

  bridge.release();
  assert.equal(bridge.active, false);
  assert.equal(bridge.hasPacket, false);
});

test('browser audio bridge stays active inside createAudioSignal while async PCM packets arrive', async () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  let fetches = 0;
  const bridge = createBrowserAudioBridge({
    fetchPcm: async () => {
      fetches += 1;
      await new Promise((r) => setTimeout(r, 5));
      return makePcmPacket(fetches, 48000, samples);
    },
  });

  let now = 0;
  let pendingFrame = null;
  let pendingTimer = null;
  const signal = createAudioSignal({
    source: {
      isPlaying: () => true,
      isAudible: () => true,
      getAnalyser: () => bridge.getAnalyser(),
      release: () => bridge.release(),
      getSourceKey: () => 'browser:https://www.youtube.com/watch?v=test',
    },
    doc: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    requestFrame: (fn) => { pendingFrame = fn; return 1; },
    cancelFrame: () => { pendingFrame = null; },
    setTimer: (fn) => { pendingTimer = fn; return 1; },
    clearTimer: () => { pendingTimer = null; },
    clock: () => now,
  });

  let maxLevel = 0;
  const unsub = signal.subscribe((frame) => {
    if (frame.active && frame.level > maxLevel) maxLevel = frame.level;
  }, { fps: 30, floatSpectrum: true });

  // Frame 1 starts the async PCM fetch without audioSignal releasing the tap.
  now = 16;
  pendingFrame(now);
  assert.equal(bridge.active, true);

  // Wait for async PCM packet to arrive, then tick the next frame.
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(bridge.hasPacket, true);
  now = 50;
  if (pendingTimer) { const t = pendingTimer; pendingTimer = null; t(); }
  if (pendingFrame) { const f = pendingFrame; pendingFrame = null; f(now); }

  assert.ok(maxLevel > 0.2, `expected live audio level from loopback, got ${maxLevel}`);
  unsub();
  assert.equal(bridge.active, false);
});

test('browser favorite items carry browser source metadata and web stream_kind', () => {
  const item = makeBrowserFavoriteItem({
    title: 'SomaFM Groove Salad',
    url: 'https://somafm.com/groovesalad/',
    artwork: 'https://somafm.com/img3/groovesalad-400.jpg',
    category: 'Radio',
  });
  assert.equal(item.source, 'browser');
  assert.equal(item.stream_kind, 'web');
  assert.equal(item.stream_url, 'https://somafm.com/groovesalad/');
  assert.equal(item.type, 'radio');
  assert.equal(isWebBookmarkItem(item), true);
  assert.equal(getSourceLabel('browser'), 'Browser');
});

test('canonicalWebUrl and makeBrowserFavoriteItem block local/obfuscated IPs while allowing fdroid/fc2 domains', () => {
  assert.equal(canonicalWebUrl('https://fdroid.org/en/'), 'https://fdroid.org/en/');
  assert.equal(canonicalWebUrl('https://fc2.com/'), 'https://fc2.com/');

  for (const bad of [
    'http://127.1/',
    'http://0x7f000001/',
    'http://0177.0.0.1/',
    'http://100.64.0.1/',
    'https://[::1]/',
    'https://example.com\\@127.0.0.1/',
    'http://localhost:9124/',
  ]) {
    assert.equal(canonicalWebUrl(bad), '', `expected ${bad} to be rejected`);
    assert.equal(makeBrowserFavoriteItem({ title: 'Bad', url: bad }), null, `expected favorite for ${bad} to be null`);
  }
});

test('browser audio bridge does not stall if released and reacquired while a fetch is in flight', async () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  let calls = 0;
  let releaseFirst;
  const bridge = createBrowserAudioBridge({
    pollIntervalMs: 5,
    fetchPcm: async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => { releaseFirst = r; });
        return null;
      }
      return makePcmPacket(calls, 48000, samples);
    },
  });

  // Start first fetch, release while it is still in flight, then immediately reacquire.
  bridge.getAnalyser();
  assert.equal(calls, 1);
  bridge.release();
  bridge.getAnalyser();

  // Resolve the stale in-flight fetch; the loop must reschedule for the new active session.
  releaseFirst();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(calls >= 2, `expected bridge to reschedule after stale fetch, calls=${calls}`);
  assert.equal(bridge.hasPacket, true);
  bridge.release();
});
