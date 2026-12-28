import { readPlayerSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DRIVE_KICK_ON, createOverlayDrive, driveEnergyOf,
} from '../src/visualizer/overlay-drive.js';
import { createFlashLimiter } from '../src/visualizer/flash-limiter.js';
import {
  computeSpectrumFrame, createBrowserAudioBridge, LOOPBACK_BIN_COUNT, LOOPBACK_FFT_SIZE, LOOPBACK_MAX_DB,
  LOOPBACK_MIN_DB, LOOPBACK_SMOOTHING, STALE_MISS_LIMIT, STALE_MS,
} from '../src/lib/browser-audio.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  AudioEngine, DEFAULT_VISUAL_TAP_MODE, VISUAL_ANALYSER_SETTINGS, VISUAL_TAP_MODES, normalizeVisualTapMode,
} from '../src/lib/audio-engine.js';
import {
  DEFAULT_VISUALIZER_AUDIO_TAP, VISUALIZER_AUDIO_TAPS, normalizeVisualizerAudioTap, normalizeVisualizerExtras,
} from '../src/lib/visualizer-settings.js';
import { normalizeSettings } from '../src/lib/state.js';
import { createAudioAdapter, dbToBytes, volumeGainDb } from '../src/visualizer/reactor.js';
import {
  AUDIBLE_FLOOR_DB, AUDIBLE_GRACE_MS, LOOP_MODES, createVisualizerLoop, frameAudible,
} from '../src/visualizer/loop.js';
import { createShows } from '../src/visualizer/shows.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { createClockHarness, fakeVisibilityDoc } from './helpers/signal-harness.js';
import { fakeDocWithElements, fakeMotion } from './helpers/visualizer-fakes.js';

/* Stage 1 of the Beat Reactor and visualizer audit fixes:
     1. overlay-drive.js follows the limiter's `level` (it has no `energy`)
     2. the Browser tab's loopback: unsmoothed float spectrum, the native
        -85..-15 dB span, stale packets dropped, tapEpoch -> tapVersion
     3. the reactor's byte spectrum made up for a low volume too
     4. a pre-EQ visual tap (the default) beside the post-EQ one
     5. `audible` apart from live: digital silence does not advance the
        Show shuffle, a musical rest does not stop it
   No GPU, fake clocks; the few real waits are short and bounded. */

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const flush = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ================= 1. overlay-drive: energy from level ================= */

test('1. driveEnergyOf: a finite energy wins, else the limiter\'s level; junk is 0', () => {
  assert.equal(driveEnergyOf({ energy: 0.3, level: 0.9 }), 0.3, 'an explicit energy is kept (older callers)');
  assert.equal(driveEnergyOf({ energy: 0, level: 0.9 }), 0, 'an explicit 0 is an energy too');
  assert.equal(driveEnergyOf({ level: 0.7 }), 0.7, 'no energy: the level');
  assert.equal(driveEnergyOf({ energy: Number.NaN, level: 0.6 }), 0.6, 'NaN energy: the level');
  assert.equal(driveEnergyOf({ energy: null, level: 0.6 }), 0.6, 'null energy: the level');
  assert.equal(driveEnergyOf({ energy: '0.2', level: 0.6 }), 0.6, 'a string is not a number given');
  assert.equal(driveEnergyOf({ energy: 4 }), 1, 'clamped');
  assert.equal(driveEnergyOf({ level: -1 }), 0);
  assert.equal(driveEnergyOf(null), 0);
  assert.equal(driveEnergyOf({}), 0);
});

test('1. the flash limiter gives `level` and no `energy`, and the drive now follows it (was stuck at 0)', () => {
  const limiter = createFlashLimiter();
  assert.ok('level' in limiter.out, 'the limited sources carry level');
  assert.ok(!('energy' in limiter.out), 'and no energy: the old read was always 0');
  const drive = createOverlayDrive();
  const sources = { kick: 0, bass: 0.2, mid: 0.3, high: 0.2, level: 0.8 };
  for (let n = 0; n < 60; n += 1) drive.step(sources, 1 / 30, true);
  assert.ok(drive.value.energy > 0.7, `energy follows the level: ${drive.value.energy}`);
  // The phase runs faster with the drive than at rest.
  const quiet = createOverlayDrive();
  for (let n = 0; n < 60; n += 1) quiet.step({ ...sources, level: 0 }, 1 / 30, true);
  assert.equal(quiet.value.energy, 0);
  assert.ok(drive.value.phase > quiet.value.phase, 'a loud level moves the phase on faster');
  // An older caller with { energy } is unchanged.
  const old = createOverlayDrive();
  for (let n = 0; n < 60; n += 1) old.step({ kick: 0, bass: 0, high: 0, energy: 0.5, level: 1 }, 1 / 30, true);
  assert.ok(Math.abs(old.value.energy - 0.5) < 0.02, `energy given: ${old.value.energy}`);
  // Silence (not active) fades it.
  for (let n = 0; n < 150; n += 1) drive.step({ kick: DRIVE_KICK_ON, level: 1 }, 1 / 30, false);
  assert.equal(drive.value.energy, 0);
});

/* ================= 2. Browser tab loopback ================= */

function pcmPacket(seq, samples, sampleRate = 48000) {
  const buffer = new ArrayBuffer(8 + LOOPBACK_FFT_SIZE * 4);
  const view = new DataView(buffer);
  view.setUint32(0, seq, true);
  view.setUint32(4, sampleRate, true);
  new Float32Array(buffer, 8, LOOPBACK_FFT_SIZE).set(samples);
  return buffer;
}
/** A sine centered on FFT bin `bin` at 48 kHz. */
function sine(amplitude, bin = 43) {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) samples[i] = amplitude * Math.sin((2 * Math.PI * bin * i) / LOOPBACK_FFT_SIZE);
  return samples;
}
function spectrumState() {
  return {
    re: new Float32Array(LOOPBACK_FFT_SIZE),
    im: new Float32Array(LOOPBACK_FFT_SIZE),
    smoothedMag: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumDb: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumByte: new Uint8Array(LOOPBACK_BIN_COUNT),
  };
}

test('2. the loopback spans the native visual tap\'s -85..-15 dB and normalizes like an AnalyserNode', () => {
  assert.equal(LOOPBACK_MIN_DB, VISUAL_ANALYSER_SETTINGS.minDecibels);
  assert.equal(LOOPBACK_MAX_DB, VISUAL_ANALYSER_SETTINGS.maxDecibels);
  assert.equal(LOOPBACK_SMOOTHING, 0.8, 'the meters keep their smoothing');
  const state = spectrumState();
  computeSpectrumFrame(sine(0.5), { ...state, smoothing: 0 });
  // Blackman coherent gain 0.42: a bin-centered sine of amplitude A reads
  // 20 log10(A / 2 x 0.42) on an AnalyserNode (magnitude / fftSize).
  const expectedDb = 20 * Math.log10((0.5 / 2) * 0.42);
  assert.ok(Math.abs(state.spectrumDb[43] - expectedDb) < 0.05, `${state.spectrumDb[43]} vs ${expectedDb}`);
  const expectedByte = Math.floor((255 * (expectedDb - LOOPBACK_MIN_DB)) / (LOOPBACK_MAX_DB - LOOPBACK_MIN_DB));
  assert.ok(Math.abs(state.spectrumByte[43] - expectedByte) <= 1, `byte ${state.spectrumByte[43]} vs ${expectedByte}`);
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null });
  const node = bridge.getAnalyser();
  assert.deepEqual([node.minDecibels, node.maxDecibels], [-85, -15]);
  bridge.release();
});

test('2. the float spectrum is unsmoothed (no transient smear); the byte spectrum stays smoothed for the meters', () => {
  const state = spectrumState();
  // Silence, then a hit, then silence again: smoothing 0.8 as the bridge uses.
  computeSpectrumFrame(new Float32Array(LOOPBACK_FFT_SIZE), state);
  assert.equal(state.spectrumDb[43], Number.NEGATIVE_INFINITY);
  computeSpectrumFrame(sine(0.5), state);
  const hitDb = 20 * Math.log10((0.5 / 2) * 0.42);
  assert.ok(Math.abs(state.spectrumDb[43] - hitDb) < 0.05, 'the hit at its full level on its first frame');
  const smoothByteOnHit = state.spectrumByte[43];
  const fullByte = Math.floor((255 * (hitDb + 85)) / 70);
  assert.ok(smoothByteOnHit < fullByte - 5, `the meter's byte rises gently: ${smoothByteOnHit} < ${fullByte}`);
  computeSpectrumFrame(new Float32Array(LOOPBACK_FFT_SIZE), state);
  assert.equal(state.spectrumDb[43], Number.NEGATIVE_INFINITY, 'gone on the next frame: no 150 ms tail');
  assert.ok(state.spectrumByte[43] > 0, 'the meter decays instead of dropping');
  // Through the bridge's analyser too.
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null });
  bridge.applyPacket(pcmPacket(1, sine(0.5)));
  bridge.applyPacket(pcmPacket(2, new Float32Array(LOOPBACK_FFT_SIZE)));
  const node = bridge.getAnalyser();
  const floats = new Float32Array(LOOPBACK_BIN_COUNT);
  const bytes = new Uint8Array(LOOPBACK_BIN_COUNT);
  node.getFloatFrequencyData(floats);
  node.getByteFrequencyData(bytes);
  assert.equal(floats[43], Number.NEGATIVE_INFINITY);
  assert.ok(bytes[43] > 0);
  bridge.release();
});

test('2. with no good packet for STALE_MS the waveform goes to 0 and the spectrum to silence; packets back bump tapEpoch', () => {
  let now = 0;
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null, clock: () => now });
  assert.equal(bridge.applyPacket(pcmPacket(1, sine(0.5))), true);
  const node = bridge.getAnalyser();
  const wave = new Float32Array(LOOPBACK_FFT_SIZE);
  const floats = new Float32Array(LOOPBACK_BIN_COUNT);
  const bytes = new Uint8Array(LOOPBACK_BIN_COUNT);
  const epoch = node.tapEpoch;
  now = STALE_MS - 100;
  node.getFloatTimeDomainData(wave);
  assert.ok(wave.some((v) => v !== 0), 'fresh enough: the samples stay');
  now = STALE_MS + 50;
  node.getFloatTimeDomainData(wave);
  node.getFloatFrequencyData(floats);
  node.getByteFrequencyData(bytes);
  assert.ok(wave.every((v) => v === 0), 'stale: the waveform is 0, never frozen');
  assert.ok(floats.every((v) => v === Number.NEGATIVE_INFINITY), 'stale: the float spectrum is silence');
  const first = bytes[43];
  assert.ok(first > 0, 'the meter bytes decay rather than drop');
  for (let n = 0; n < 200; n += 1) { now += 33; node.getByteFrequencyData(bytes); }
  assert.ok(bytes.every((v) => v === 0), 'and reach 0');
  assert.equal(node.tapEpoch, epoch, 'no new epoch while stalled');
  // Packets come back: a gap in the data (audio-signal counts a new tap).
  bridge.applyPacket(pcmPacket(2, sine(0.5)));
  assert.equal(node.tapEpoch, epoch + 1);
  node.getFloatTimeDomainData(wave);
  assert.ok(wave.some((v) => v !== 0));
  // Fresh packets do not move it again.
  now += 40;
  bridge.applyPacket(pcmPacket(3, sine(0.5)));
  assert.equal(node.tapEpoch, epoch + 1);
  bridge.release();
});

test('2. fetch errors and malformed buffers count as misses: STALE_MISS_LIMIT of them decay the data (clock frozen)', async () => {
  for (const kind of ['error', 'short', 'null']) {
    let calls = 0;
    const bridge = createBrowserAudioBridge({
      pollIntervalMs: 1,
      clock: () => 0, // the time limit never trips: only the misses count
      fetchPcm: async () => {
        calls += 1;
        if (calls === 1) return pcmPacket(1, sine(0.5));
        if (kind === 'error') throw new Error('network down');
        if (kind === 'short') return new ArrayBuffer(16);
        return null;
      },
    });
    const node = bridge.getAnalyser();
    const wave = new Float32Array(LOOPBACK_FFT_SIZE);
    for (let tries = 0; tries < 100 && !bridge.hasPacket; tries += 1) await wait(2);
    assert.equal(bridge.hasPacket, true, kind);
    // Wait (bounded) for enough misses, then read.
    for (let tries = 0; tries < 200 && calls < STALE_MISS_LIMIT + 2; tries += 1) await wait(5);
    assert.ok(calls >= STALE_MISS_LIMIT + 1, `${kind}: ${calls} polls`);
    node.getFloatTimeDomainData(wave);
    assert.ok(wave.every((v) => v === 0), `${kind}: the old samples are gone`);
    const floats = new Float32Array(LOOPBACK_BIN_COUNT);
    node.getFloatFrequencyData(floats);
    assert.ok(floats.every((v) => v === Number.NEGATIVE_INFINITY), `${kind}: the spectrum is silence`);
    bridge.release();
  }
});

test('2. audio-signal counts a tapEpoch change as a new tap (tapVersion), not a new item (version)', () => {
  const h = createClockHarness();
  const vis = fakeVisibilityDoc();
  const node = {
    context: { sampleRate: 48000 }, fftSize: 2048, minDecibels: -85, maxDecibels: -15, tapEpoch: 0,
    getFloatTimeDomainData: (data) => data.fill(0.02),
    getByteFrequencyData: (data) => data.fill(150),
    getFloatFrequencyData: (data) => data.fill(-40),
  };
  const source = {
    isPlaying: () => true, isAudible: () => true, getAnalyser: () => node, release() {}, getSourceKey: () => 'browser:x',
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const seen = [];
  const off = signal.subscribe((frame) => { if (frame.active) seen.push([frame.version, frame.tapVersion]); }, { fps: 30 });
  h.run(200);
  assert.deepEqual(seen.at(-1), [1, 1]);
  h.run(200);
  assert.deepEqual(seen.at(-1), [1, 1], 'the same node and epoch: no change');
  node.tapEpoch = 1; // the loopback came back after a stall
  h.run(100);
  assert.deepEqual(seen.at(-1), [1, 2], 'a gap: tapVersion moves, version stays');
  h.run(200);
  assert.deepEqual(seen.at(-1), [1, 2]);
  off();
});

test('2. the real bridge inside audio-signal: a stall and recovery moves tapVersion', async () => {
  let now = 0;
  let serve = true;
  let seq = 0;
  const bridge = createBrowserAudioBridge({
    pollIntervalMs: 1,
    clock: () => now,
    fetchPcm: async () => (serve ? pcmPacket(++seq, sine(0.4)) : null),
  });
  const node = bridge.getAnalyser();
  for (let tries = 0; tries < 100 && !bridge.hasPacket; tries += 1) await wait(2);
  const before = node.tapEpoch;
  serve = false;
  now = STALE_MS + 10; // stalled
  const wave = new Float32Array(LOOPBACK_FFT_SIZE);
  node.getFloatTimeDomainData(wave);
  assert.ok(wave.every((v) => v === 0));
  serve = true;
  for (let tries = 0; tries < 100 && node.tapEpoch === before; tries += 1) await wait(2);
  assert.equal(node.tapEpoch, before + 1, 'recovered: one new epoch');
  bridge.release();
  assert.equal(node.tapEpoch, before + 2, 'a release is a gap too (the same node comes back)');
});

/* ================= 3. Volume-compensated byte spectrum ================= */

/** Psychedelia's Cymatics pitch pick (effects/cymatics.js, read only): the
 *  loudest byte bin over 130..6500 Hz counts at /255 >= 0.35. */
function cymaticsPitch(analysis) {
  const fft = analysis.spectrum || analysis.fft;
  const binHz = analysis.sampleRate / analysis.fftSize;
  let best = 0;
  let bestBin = -1;
  for (let i = Math.max(1, Math.ceil(130 / binHz)); i <= Math.min(fft.length - 1, Math.floor(6500 / binHz)); i += 1) {
    const v = analysis.byteData ? fft[i] / 255 : fft[i];
    if (v > best) { best = v; bestBin = i; }
  }
  return bestBin < 0 || best < 0.35 ? -1 : bestBin;
}

function frameAt(volume, musicDb, { bin = 20, minDb = -85, maxDb = -15 } = {}) {
  // What the tap hears: the music turned down by the volume.
  const heard = musicDb + 20 * Math.log10(volume);
  const spectrumDb = new Float32Array(1024).fill(Number.NEGATIVE_INFINITY);
  spectrumDb[bin] = heard;
  spectrumDb[bin + 1] = heard - 12;
  const spectrum = dbToBytes(spectrumDb, minDb, maxDb, new Uint8Array(1024));
  return {
    active: true, version: 1, time: 1, sampleRate: 48000, fftSize: 2048, minDecibels: minDb, maxDecibels: maxDb,
    spectrum, spectrumDb, waveform: new Uint8Array(2048).fill(128), waveformFloat: new Float32Array(2048), volume,
  };
}

test('3. dbToBytes matches getByteFrequencyData: floor over min..max, clamped, -Infinity and NaN are 0', () => {
  const out = dbToBytes(Float32Array.from([-85, -50, -15, 0, -200, Number.NEGATIVE_INFINITY, Number.NaN]), -85, -15, new Uint8Array(7));
  assert.deepEqual([...out], [0, Math.floor(255 * 35 / 70), 255, 255, 0, 0, 0]);
});

test('3. at 3 % volume the byte spectrum is made up like the float one, so Spectrum and Cymatics do not flatline', () => {
  const adapter = createAudioAdapter();
  const music = -42; // a quiet passage, dBFS in the bin
  const full = frameAt(1, music);
  adapter.setFrame(full);
  const reference = adapter.getAnalysis({ time: 1 });
  assert.equal(reference.spectrum, full.spectrum, 'full volume: the frame\'s own bytes');
  const fullBytes = [...reference.spectrum.slice(18, 24)];
  const fullPitch = cymaticsPitch(reference);
  assert.equal(fullPitch, 20, 'Cymatics finds the note at full volume');

  const low = frameAt(0.03, music);
  const before = [...low.spectrum];
  adapter.setFrame(low);
  const made = adapter.getAnalysis({ time: 2 });
  // Without the fix: the frame's bytes at 3 % (-72.5 dB heard) -> no pitch.
  assert.equal(cymaticsPitch({ ...made, spectrum: low.spectrum, fft: low.spectrum }), -1, 'the raw bytes flatline');
  assert.notEqual(made.spectrum, low.spectrum, 'into the adapter\'s own array');
  assert.equal(made.fft, made.spectrum);
  assert.equal(cymaticsPitch(made), 20, 'made up: Cymatics hears the note at 3 %');
  const madeBytes = [...made.spectrum.slice(18, 24)];
  for (let i = 0; i < madeBytes.length; i += 1) {
    assert.ok(Math.abs(madeBytes[i] - fullBytes[i]) <= 1, `bin ${18 + i}: ${madeBytes[i]} vs ${fullBytes[i]}`);
  }
  // Exactly the made-up float spectrum over the tap's span.
  const expected = dbToBytes(made.spectrumDb, -85, -15, new Uint8Array(1024));
  assert.deepEqual([...made.spectrum], [...expected]);
  assert.deepEqual([...low.spectrum], before, 'the shared frame is left as it is');
  assert.ok(Math.abs(volumeGainDb(0.03) - 30.46) < 0.01);
  // Zero-GC: the same array frame after frame.
  const again = adapter.getAnalysis({ time: 3 });
  assert.equal(again.spectrum, made.spectrum, 'one array, reused');
  // Another span (an older tap) is honored.
  const other = frameAt(0.1, -40, { minDb: -100, maxDb: -30 });
  adapter.setFrame(other);
  const wide = adapter.getAnalysis({ time: 4 });
  assert.equal(wide.spectrum[20], Math.floor((255 * (-40 + 100)) / 70));
});

test('3. the reactor keeps its byte buffer preallocated (no per-frame allocation in getAnalysis)', () => {
  const source = read('src/visualizer/reactor.js');
  const body = source.slice(source.indexOf('function boostBytes'), source.indexOf('/** The byte waveform scaled'));
  assert.match(body, /if \(!boostedBytes \|\| boostedBytes\.length !== db\.length\) boostedBytes = new Uint8Array/);
  assert.equal((body.match(/new Uint8Array/g) || []).length, 1, 'made only when the size changes');
});

/* ================= 4. Pre-EQ visual tap ================= */

class FakeNode {
  constructor(kind) { this.kind = kind; this.outputs = []; }
  connect(target) { this.outputs.push(target); return target; }
  disconnect(target) { this.outputs = target ? this.outputs.filter((node) => node !== target) : []; }
}
class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.destination = new FakeNode('destination');
    this.analysers = [];
  }
  createGain() { const node = new FakeNode('gain'); node.gain = { value: 1 }; return node; }
  createBiquadFilter() {
    const node = new FakeNode('biquad');
    node.frequency = { value: 0 }; node.Q = { value: 0 }; node.gain = { value: 0 };
    return node;
  }
  createDynamicsCompressor() {
    const node = new FakeNode('compressor');
    for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release']) node[name] = { value: 0 };
    return node;
  }
  createAnalyser() {
    const node = new FakeNode('analyser');
    node.context = this;
    node.fftSize = 2048;
    node.minDecibels = -100;
    node.maxDecibels = -30;
    node.smoothingTimeConstant = 0.8;
    node.getFloatTimeDomainData = (data) => data.fill(0.02);
    node.getByteFrequencyData = (data) => data.fill(100);
    this.analysers.push(node);
    return node;
  }
  createMediaElementSource() { return new FakeNode('source'); }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
}

test('4. the visual tap listens before the EQ by default; the EQ analyser stays post-EQ', async () => {
  assert.deepEqual([...VISUAL_TAP_MODES], ['pre', 'post']);
  assert.equal(DEFAULT_VISUAL_TAP_MODE, 'pre');
  assert.equal(normalizeVisualTapMode('post'), 'post');
  assert.equal(normalizeVisualTapMode('sideways'), 'pre');
  assert.equal(normalizeVisualTapMode(undefined), 'pre');
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  assert.equal(engine.getVisualTapMode(), 'pre');
  const element = { paused: false, ended: false };
  await engine.attachElement(element);
  context.state = 'running';
  const { input, dry, wet, preamp, analyser } = engine.graph;
  const tap = engine.visualTapFor(element);
  assert.ok(tap && tap !== analyser);
  assert.ok(input.outputs.includes(tap), 'pre-EQ: fed from the input');
  assert.ok(input.outputs.includes(preamp), 'which also feeds the preamp and EQ chain');
  assert.ok(!dry.outputs.includes(tap) && !wet.outputs.includes(tap), 'not from the EQ\'s output');
  assert.deepEqual(tap.outputs, [], 'connected to nothing');
  // The EQ analyser (EQ checks, signal verification) is untouched.
  assert.deepEqual(dry.outputs, [analyser]);
  assert.deepEqual(wet.outputs, [analyser]);
  assert.equal(engine.getAnalyserData().length, 2048);
  assert.equal(engine.visualTapFor(element), tap, 'one tap, reused');

  // Post-EQ: the old tap goes, the next one listens to dry + wet.
  assert.equal(engine.setVisualTapMode('post'), 'post');
  assert.equal(engine.graph.visual, null, 'the old tap is let go');
  assert.ok(!input.outputs.includes(tap), 'and disconnected from the input');
  const post = engine.visualTapFor(element);
  assert.ok(post && post !== tap, 'a new node (audio-signal counts a gap)');
  assert.deepEqual(dry.outputs, [analyser, post]);
  assert.deepEqual(wet.outputs, [analyser, post]);
  assert.ok(!input.outputs.includes(post));
  // The same mode again changes nothing.
  engine.setVisualTapMode('post');
  assert.equal(engine.visualTapFor(element), post);
  // Back to pre; releasing disconnects from wherever it listened.
  engine.setVisualTapMode('pre');
  assert.deepEqual(dry.outputs, [analyser]);
  assert.deepEqual(wet.outputs, [analyser]);
  const pre = engine.visualTapFor(element);
  assert.ok(input.outputs.includes(pre));
  engine.releaseVisualTap();
  assert.ok(!input.outputs.includes(pre));
  assert.equal(engine.graph.visual, null);
  // Junk falls back to pre.
  engine.setVisualTapMode('post');
  assert.equal(engine.setVisualTapMode('nonsense'), 'pre');
});

test('4. the visualizerAudioTap setting: pre by default, post kept, junk back to pre; the player applies it', () => {
  assert.deepEqual([...VISUALIZER_AUDIO_TAPS], ['pre', 'post']);
  assert.equal(DEFAULT_VISUALIZER_AUDIO_TAP, 'pre');
  assert.equal(normalizeVisualizerAudioTap('post'), 'post');
  assert.equal(normalizeVisualizerAudioTap('loud'), 'pre');
  assert.equal(normalizeVisualizerExtras({}).visualizerAudioTap, 'pre');
  assert.equal(normalizeVisualizerExtras({ visualizerAudioTap: 'post' }).visualizerAudioTap, 'post');
  assert.equal(normalizeVisualizerExtras({ visualizerAudioTap: 7 }).visualizerAudioTap, 'pre');
  assert.equal(normalizeSettings({ visualizerAudioTap: 'post' }).visualizerAudioTap, 'post', 'kept in the saved settings');
  assert.equal(normalizeSettings({}).visualizerAudioTap, 'pre');
  // The player sets the engine's mode from the setting right before it asks for the tap.
  const player = readPlayerSourceSync();
  assert.match(player, /audioEngine\.setVisualTapMode\(normalizeVisualizerAudioTap\(getState\(\)\.settings\?\.visualizerAudioTap\)\);\r?\n\s*return audioEngine\.visualTapFor\(el\);/);
});

/* ================= 5. audible vs live ================= */

test('5. frameAudible: RMS above the floor after the volume make-up; no rms (older callers) is audible', () => {
  assert.equal(AUDIBLE_FLOOR_DB, -72);
  assert.equal(frameAudible({}), true, 'no rms: as before');
  assert.equal(frameAudible(null), true);
  assert.equal(frameAudible({ rms: 0 }), false, 'digital silence');
  assert.equal(frameAudible({ rms: 1e-5 }), false, '-100 dBFS: silence');
  assert.equal(frameAudible({ rms: 0.001 }), true, '-60 dBFS: quiet music');
  assert.equal(frameAudible({ rms: 1e-4, volume: 1 }), false, '-80 dBFS at full volume');
  assert.equal(frameAudible({ rms: 1e-4, volume: 0.03 }), true, '-80 heard at 3 % is -49.5 made up');
  assert.equal(frameAudible({ rms: 1e-7, volume: 0.0001 }), false, 'the make-up is capped (noise stays silence)');
});

function makeLoop() {
  const h = createClockHarness();
  const vis = fakeVisibilityDoc();
  const motion = fakeMotion(false);
  const node = {
    context: { sampleRate: 48000 }, fftSize: 2048, minDecibels: -85, maxDecibels: -15, amp: 0.05,
    getFloatTimeDomainData: (data) => data.fill(node.amp),
    getByteFrequencyData: (data) => data.fill(node.amp > 0 ? 150 : 0),
    getFloatFrequencyData: (data) => data.fill(node.amp > 0 ? -40 : Number.NEGATIVE_INFINITY),
  };
  const source = {
    playing: true,
    isPlaying: () => source.playing, isAudible: () => true, getAnalyser: () => node, release() {}, getSourceKey: () => 'item',
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const loop = createVisualizerLoop({ signal, fps: 30, draw: () => {}, doc: vis.doc, win: motion.win, ...h.io });
  return { h, node, source, signal, loop };
}

test('5. loop.audible: a rest inside a song stays audible for AUDIBLE_GRACE_MS; sustained digital silence does not', () => {
  const { h, node, source, signal, loop } = makeLoop();
  assert.equal(loop.audible, false, 'not started');
  loop.start();
  signal.refresh();
  h.run(500);
  assert.equal(loop.mode, LOOP_MODES.live);
  assert.equal(loop.audible, true);
  // Digital silence while "playing" (buffering, a silent gap).
  node.amp = 0;
  h.run(AUDIBLE_GRACE_MS - 600);
  assert.equal(loop.mode, LOOP_MODES.live, 'still live: the signal has frames');
  assert.equal(loop.audible, true, 'a musical rest: still audible');
  h.run(1200);
  assert.equal(loop.audible, false, 'sustained silence: not audible');
  // The music comes back: audible at once.
  node.amp = 0.05;
  h.run(100);
  assert.equal(loop.audible, true);
  // Paused: neither live nor audible.
  source.playing = false;
  signal.refresh();
  h.run(300);
  assert.notEqual(loop.mode, LOOP_MODES.live);
  assert.equal(loop.audible, false);
  // Starting live on silence gets a fresh grace, then goes quiet.
  node.amp = 0;
  source.playing = true;
  signal.refresh();
  h.run(300);
  assert.equal(loop.mode, LOOP_MODES.live);
  assert.equal(loop.audible, true, 'a fresh grace as the sound starts');
  h.run(AUDIBLE_GRACE_MS + 200);
  assert.equal(loop.audible, false);
  loop.destroy();
});

/* The Shows panel needs a few DOM helpers (as visualizer-phase3-shows.test.js). */
function fakePanel() {
  const { doc } = fakeDocWithElements();
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const listen = (target, name, fn, options) => target.addEventListener(name, fn, options);
  const selectField = (label, className, choices) => {
    const select = el('select', className, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    const field = el('label');
    field.append(select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const box = el('input', className, { type: 'checkbox' });
    const field = el('label');
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  return { el, listen, selectField, checkField };
}

function makeShows(cadence, { withAudible = true } = {}) {
  const h = createClockHarness();
  let current = normalizeSettings({ visualizerShowShuffle: true, visualizerShowShuffleCadence: cadence });
  const env = { live: true, audible: true };
  let shows = null;
  shows = createShows({
    ...fakePanel(),
    extras: normalizeVisualizerExtras(current),
    getSettings: () => current,
    saveSettings: (partial) => {
      current = normalizeSettings({ ...current, ...partial });
      shows?.applySettings(normalizeVisualizerExtras(current));
    },
    setTimer: h.io.setTimer,
    clearTimer: h.io.clearTimer,
    clock: h.io.clock,
    live: () => env.live,
    ...(withAudible ? { audible: () => env.audible } : {}),
    music: () => null, // no beat: the fallback bar (2 s) for bar cadences
    random: seededRandom(5),
    getTrackInfo: () => null,
    subscribeTrackInfo: () => () => {},
    win: {},
  });
  return {
    h, env, shows,
    async run(ms, frameMs = 200) {
      const end = h.now + ms;
      while (h.now < end) { h.run(frameMs); shows.tick(); await flush(); }
    },
  };
}

test('5. the time cadence waits through digital silence and carries on with the music', async () => {
  const r = makeShows('min2');
  await r.run(60000);
  const counted = r.shows.elapsedMs;
  assert.ok(counted >= 59000, `a minute counted: ${counted}`);
  r.env.audible = false; // buffering / digital silence on a "playing" item
  await r.run(5 * 60000);
  assert.equal(r.shows.stats.rotations, 0, 'no Show change in silence');
  assert.equal(r.shows.elapsedMs, counted, 'the count stands still');
  r.env.audible = true;
  await r.run(50000);
  assert.equal(r.shows.stats.rotations, 0, 'not before two minutes of sound');
  await r.run(12000);
  assert.equal(r.shows.stats.rotations, 1, 'two minutes of sound in all');
  r.shows.destroy();
});

test('5. the fallback-bar cadence waits through digital silence too', async () => {
  const r = makeShows('bars16');
  await r.run(20000);
  const bars = r.shows.bars;
  assert.ok(bars >= 9, `bars counted: ${bars}`);
  r.env.audible = false;
  await r.run(120000);
  assert.equal(r.shows.stats.rotations, 0);
  assert.equal(r.shows.bars, bars, 'no fallback bars in silence');
  r.env.audible = true;
  await r.run(32000 - bars * 2000 + 1000);
  assert.equal(r.shows.stats.rotations, 1, '16 bars of sound in all');
  r.shows.destroy();
});

test('5. without an audible() (older callers) the Shows follow live() as before', async () => {
  const r = makeShows('min2', { withAudible: false });
  r.env.audible = false; // ignored: no audible dep
  await r.run(121000);
  assert.equal(r.shows.stats.rotations, 1, 'counts while live');
  r.env.live = false;
  await r.run(3 * 60000);
  assert.equal(r.shows.stats.rotations, 1, 'not live: stands still');
  r.shows.destroy();
});

test('5. the Visualizer hands loop.audible through Stage & VJ Controls to the Shows', () => {
  const index = read('src/visualizer/index.js');
  assert.match(index, /audible: \(\) => loop\?\.audible !== false/);
  const vj = read('src/visualizer/vj-controls.js');
  assert.match(vj, /live, audible: deps\.audible \|\| live, music, announce/);
  const lines = (index.match(/\n/g) || []).length;
  assert.ok(lines <= 3270, `index.js stays within its budget: ${lines} lines`);
});

/* ================= Hardening edge-case regressions ================= */

test('hardening: browser-audio handles backwards clock jumps, hung fetches without reads, invalid smoothing/span, and released reads', () => {
  // Invalid smoothing (NaN) and inverted/zero dB span never poison output.
  const state = spectrumState();
  computeSpectrumFrame(sine(0.5), { ...state, smoothing: Number.NaN, minDb: -15, maxDb: -15 });
  assert.ok(state.smoothedMag.every((v) => Number.isFinite(v)), 'NaN smoothing falls back safely');
  assert.ok(state.spectrumByte.every((v) => v === 0), 'zero dB span outputs 0 bytes');

  // Backwards clock jump during stale decay must not freeze byte decay.
  let now = 10000;
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null, clock: () => now });
  bridge.applyPacket(pcmPacket(1, sine(0.5)));
  const node = bridge.getAnalyser();
  const bytes = new Uint8Array(LOOPBACK_BIN_COUNT);
  const floats = new Float32Array(LOOPBACK_BIN_COUNT);
  const wave = new Float32Array(LOOPBACK_FFT_SIZE);
  now = 10000 + STALE_MS + 10;
  node.getByteFrequencyData(bytes);
  const first = bytes[43];
  assert.ok(first > 0);
  // Clock jumps backwards by 5 seconds: decay still progresses on next reads.
  now = 5000;
  node.getByteFrequencyData(bytes);
  assert.ok(bytes[43] < first, `backwards clock jump still decays bytes: ${bytes[43]} < ${first}`);

  // Hung fetch > STALE_MS with NO reads in between still bumps tapEpoch on recovery.
  now = 6000;
  bridge.applyPacket(pcmPacket(2, sine(0.5)));
  const epochBeforeHang = node.tapEpoch;
  now = 6000 + STALE_MS + 500;
  bridge.applyPacket(pcmPacket(3, sine(0.5)));
  assert.equal(node.tapEpoch, epochBeforeHang + 1, 'recovery after silent hung fetch bumps tapEpoch');

  // Reads on a released node stay silent and never throw.
  bridge.release();
  node.getByteFrequencyData(bytes);
  node.getFloatFrequencyData(floats);
  node.getFloatTimeDomainData(wave);
  assert.ok(bytes.every((v) => v === 0));
  assert.ok(floats.every((v) => v === Number.NEGATIVE_INFINITY));
  assert.ok(wave.every((v) => v === 0));
});

test('hardening: audio-signal switches Browser -> Native -> Browser cleanly and handles NaN tapEpoch', () => {
  const h = createClockHarness();
  const vis = fakeVisibilityDoc();
  const browserNode = {
    context: { sampleRate: 48000 }, fftSize: 2048, minDecibels: -85, maxDecibels: -15, tapEpoch: 0,
    getFloatTimeDomainData: (data) => data.fill(0.05),
    getByteFrequencyData: (data) => data.fill(120),
    getFloatFrequencyData: (data) => data.fill(-40),
  };
  const nativeNode = {
    context: { sampleRate: 48000 }, fftSize: 2048, minDecibels: -85, maxDecibels: -15,
    getFloatTimeDomainData: (data) => data.fill(0.05),
    getByteFrequencyData: (data) => data.fill(120),
    getFloatFrequencyData: (data) => data.fill(-40),
  };
  let active = browserNode;
  const source = {
    isPlaying: () => true, isAudible: () => true, getAnalyser: () => active, release() {}, getSourceKey: () => 'src',
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const taps = [];
  const off = signal.subscribe((frame) => { if (frame.active) taps.push(frame.tapVersion); }, { fps: 30 });
  h.run(120);
  assert.equal(taps.at(-1), 1);
  // Switch to Native: bumps once and stays steady.
  active = nativeNode;
  h.run(120);
  assert.equal(taps.at(-1), 2);
  h.run(120);
  assert.equal(taps.at(-1), 2);
  // Switch back to Browser: bumps once and stays steady.
  active = browserNode;
  h.run(120);
  assert.equal(taps.at(-1), 3);
  h.run(120);
  assert.equal(taps.at(-1), 3);
  // NaN tapEpoch bumps once on change, then does NOT bump every frame.
  browserNode.tapEpoch = Number.NaN;
  h.run(120);
  const afterNan = taps.at(-1);
  assert.equal(afterNan, 4);
  h.run(200);
  assert.equal(taps.at(-1), 4, 'NaN tapEpoch is stable with Object.is');
  off();
});

test('hardening: dbToBytes handles +Infinity and invalid bounds; AudioEngine cleans up partial post-EQ connect failure', async () => {
  const out = dbToBytes(Float32Array.from([Number.POSITIVE_INFINITY, -40]), -85, -15, new Uint8Array(2));
  assert.deepEqual([...out], [255, Math.floor(255 * 45 / 70)]);
  assert.deepEqual([...dbToBytes(Float32Array.from([-40, -10]), -15, -15, new Uint8Array(2))], [0, 0]);
  assert.deepEqual([...dbToBytes(Float32Array.from([-40, -10]), Number.NEGATIVE_INFINITY, -15, new Uint8Array(2))], [0, 0]);

  // setVisualTapMode before graph init persists cleanly and cleans up on partial connect failure.
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  assert.equal(engine.setVisualTapMode('post'), 'post');
  const element = { paused: false, ended: false };
  await engine.attachElement(element);
  context.state = 'running';
  const origConnect = engine.graph.wet.connect.bind(engine.graph.wet);
  engine.graph.wet.connect = () => { throw new Error('connect failed'); };
  assert.equal(engine.visualTapFor(element), null);
  assert.deepEqual(engine.graph.dry.outputs, [engine.graph.analyser], 'dry connection rolled back on wet connect failure');
  engine.graph.wet.connect = origConnect;
  const tap = engine.visualTapFor(element);
  assert.ok(tap);
  await engine.destroy();
  assert.ok(!engine.graph, 'graph cleared on destroy');
});

test('hardening: frameAudible rejects NaN/Infinity rms; loop and shows handle clock jumps, dt === 0, and pause/resume cleanly', async () => {
  assert.equal(frameAudible({ rms: Number.NaN }), false);
  assert.equal(frameAudible({ rms: Number.POSITIVE_INFINITY }), false);
  assert.equal(driveEnergyOf({ energy: -0.5, level: 0.9 }), 0);
  assert.equal(driveEnergyOf({ energy: Number.POSITIVE_INFINITY, level: 0.4 }), 0.4);

  // loop.js: backwards clock jump during silence re-anchors and still expires in AUDIBLE_GRACE_MS.
  let loopNow = 10000;
  let signalListener = null;
  const fakeSignal = {
    subscribe(fn) { signalListener = fn; return () => { signalListener = null; }; },
  };
  const vis = fakeVisibilityDoc();
  const motion = fakeMotion(false);
  const backLoop = createVisualizerLoop({
    signal: fakeSignal, fps: 30, draw: () => {}, doc: vis.doc, win: motion.win,
    requestFrame: () => 1, cancelFrame: () => {}, setTimer: () => 1, clearTimer: () => {},
    clock: () => loopNow,
  });
  backLoop.start();
  signalListener({ active: true, running: true, rms: 0.05, volume: 1, bass: 0, mid: 0, high: 0, level: 0 });
  assert.equal(backLoop.audible, true);
  // Clock jumps backwards by 8 seconds on a silent frame: re-anchors to 2000.
  loopNow = 2000;
  signalListener({ active: true, running: true, rms: 0, volume: 1, bass: 0, mid: 0, high: 0, level: 0 });
  assert.equal(backLoop.audible, true);
  loopNow = 2000 + AUDIBLE_GRACE_MS + 10;
  assert.equal(backLoop.audible, false, 'silence expires in AUDIBLE_GRACE_MS even after a backwards clock jump');
  backLoop.destroy();

  // shows.js: NaN clock never poisons elapsedMs; pause -> resume does not add a 250 ms leap.
  let clockNow = 1000;
  let current = normalizeSettings({ visualizerShowShuffle: true, visualizerShowShuffleCadence: 'min2' });
  const env = { live: true, audible: true };
  let shows = null;
  shows = createShows({
    ...fakePanel(),
    extras: normalizeVisualizerExtras(current),
    getSettings: () => current,
    saveSettings: (partial) => {
      current = normalizeSettings({ ...current, ...partial });
      shows?.applySettings(normalizeVisualizerExtras(current));
    },
    clock: () => clockNow,
    live: () => env.live,
    audible: () => env.audible,
    music: () => null,
    random: seededRandom(3),
    getTrackInfo: () => null,
    subscribeTrackInfo: () => () => {},
    win: {},
  });
  shows.tick(); // seeds lastMs = 1000
  clockNow = 1200;
  shows.tick(); // +200 ms
  assert.equal(shows.elapsedMs, 200);
  // dt === 0 adds nothing.
  shows.tick();
  assert.equal(shows.elapsedMs, 200);
  // NaN clock does not poison elapsedMs.
  clockNow = Number.NaN;
  shows.tick();
  assert.equal(shows.elapsedMs, 200);
  // Pause -> long wait -> resume: first resumed tick re-seeds with 0 leap.
  clockNow = 2000;
  env.live = false;
  shows.tick();
  clockNow = 60000;
  env.live = true;
  shows.tick();
  assert.equal(shows.elapsedMs, 200, 'no spurious 250 ms leap on first resumed frame');
  clockNow = 60200;
  shows.tick();
  assert.equal(shows.elapsedMs, 400, 'counting resumes cleanly on the next frame');
  shows.destroy();

  // player.js wires visualizerAudioTap live on settings-change as well as in getAnalyser.
  const player = readPlayerSourceSync();
  assert.match(player, /subscribe\('settings-change', \(settings\) => \{\r?\n\s*audioEngine\.setVisualTapMode\(normalizeVisualizerAudioTap\(settings\?\.visualizerAudioTap\)\);/);
});
