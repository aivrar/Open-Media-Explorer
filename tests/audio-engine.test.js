import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_EQ_PASS_SLOPE,
  EQ_FILTER_Q,
  EQ_FILTER_TYPES,
  EQ_FREQUENCIES,
  EQ_PASS_BUTTERWORTH_Q_DB,
  EQ_PASS_FILTER_Q_DB,
  EQ_PASS_STAGE_COUNT,
  AudioEngine,
  computeEqResponseDb,
  dbToGain,
  EQ_SMOOTHING_SECONDS,
} from '../src/lib/audio-engine.js';

import { FakeContext, media } from './helpers/audio-engine-context.js';

test('one context builds the approved EQ topology and one source per media element', async () => {
  const context = new FakeContext();
  const statuses = [];
  const engine = new AudioEngine({ contextFactory: () => context, onStatus: (status) => statuses.push(status) });
  const audio = media('audio');
  const video = media('video');
  const curve = { preamp: -3, bands: [6, 5, 4, 3, 2, 1, 0, -1, -2, -3] };

  const first = await engine.attachElement(audio, { curve });
  const repeated = await engine.attachElement(audio, { curve });
  const second = await engine.attachElement(video, { curve });

  assert.equal(first.sourceCreated, true);
  assert.equal(repeated.sourceCreated, false);
  assert.equal(second.sourceCreated, true);
  assert.equal(context.sources.length, 2);
  assert.equal(engine.getStatus().sourceCount, 2);
  const {
    input, dry, preamp, highPass, lowPass, highPassStages, lowPassStages,
    bands, shelfResonances, deEsser, compressor, wet, analyser,
  } = engine.graph;
  assert.equal(highPassStages.length, EQ_PASS_STAGE_COUNT);
  assert.equal(lowPassStages.length, EQ_PASS_STAGE_COUNT);
  assert.equal(highPass, highPassStages[0]);
  assert.equal(lowPass, lowPassStages[0]);
  assert.deepEqual(context.filters, [...highPassStages, ...lowPassStages, ...bands, ...shelfResonances, ...deEsser.low, ...deEsser.high]);
  for (const stage of [...highPassStages, ...lowPassStages]) {
    assert.equal(stage.type, 'peaking');
    assert.equal(stage.gain.value, 0);
  }
  assert.deepEqual(bands.map((filter) => filter.type), EQ_FILTER_TYPES);
  assert.deepEqual(bands.map((filter) => filter.frequency.value), EQ_FREQUENCIES);
  assert.deepEqual(bands.map((filter) => filter.Q.value), [1, ...Array(8).fill(EQ_FILTER_Q), 1]);
  assert.deepEqual(shelfResonances.map((filter) => filter.gain.value), [0, 0]);
  assert.deepEqual(input.outputs, [dry, preamp]);
  assert.equal(preamp.outputs[0], highPassStages[0]);
  for (let index = 0; index < highPassStages.length - 1; index++) {
    assert.equal(highPassStages[index].outputs[0], highPassStages[index + 1]);
  }
  assert.equal(highPassStages.at(-1).outputs[0], lowPassStages[0]);
  for (let index = 0; index < lowPassStages.length - 1; index++) {
    assert.equal(lowPassStages[index].outputs[0], lowPassStages[index + 1]);
  }
  assert.equal(lowPassStages.at(-1).outputs[0], bands[0]);
  for (let index = 0; index < bands.length - 1; index++) {
    assert.equal(bands[index].outputs[0], bands[index + 1]);
  }
  assert.equal(bands.at(-1).outputs[0], shelfResonances[0]);
  assert.equal(shelfResonances[0].outputs[0], shelfResonances[1]);
  assert.deepEqual(shelfResonances[1].outputs, [deEsser.low[0], deEsser.high[0]]);
  assert.deepEqual(deEsser.dry.outputs, [compressor]);
  assert.deepEqual(deEsser.wet.outputs, [compressor]);
  assert.equal(compressor.outputs[0], wet);
  assert.deepEqual(dry.outputs, [analyser]);
  assert.deepEqual(wet.outputs, [analyser]);
  assert.deepEqual(analyser.outputs, [engine.graph.night.delay, engine.graph.night.compressor]);
  assert.ok(context.sources.every((source) => source.outputs.length === 1 && source.outputs[0] === input));
  assert.equal(compressor.threshold.value, -3);
  assert.equal(compressor.ratio.value, 20);
  assert.equal(analyser.fftSize, 2048);
  assert.equal(statuses.at(-1).state, 'ready');
});

test('curve updates are smoothed and true bypass retains the wet curve', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  await engine.attachElement(media('audio'));
  const curve = { preamp: -4, bands: [8, 6, 4, 2, 0, -2, -4, -6, -8, -10] };
  engine.applyCurve(curve);

  assert.equal(engine.graph.preamp.gain.events.at(-1)[0], 'target');
  assert.ok(Math.abs(engine.graph.preamp.gain.value - dbToGain(-4)) < 1e-9);
  assert.deepEqual(engine.graph.bands.map((filter) => filter.gain.value), curve.bands);
  engine.setBypassed(true);
  assert.equal(engine.graph.dry.gain.value, 1);
  assert.equal(engine.graph.wet.gain.value, 0);
  assert.deepEqual(engine.getStatus().curve.bands, curve.bands);
  engine.setBypassed(false);
  assert.equal(engine.graph.dry.gain.value, 0);
  assert.equal(engine.graph.wet.gain.value, 1);
});

test('a full three seconds idle across all routed elements suspends once and silences the analysers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const context = new FakeContext();
  const suspend = t.mock.method(context, 'suspend');
  const engine = new AudioEngine({ contextFactory: () => context });
  const audio = media('audio');
  const video = media('video');
  await engine.attachElement(audio);
  await engine.attachElement(video);
  engine.graph.analyser.sampleValue = 0.5;
  assert.ok(engine.visualTapFor(audio));
  audio.pause();
  video.dispatchEvent(new Event('waiting'));
  t.mock.timers.tick(5_000);
  assert.equal(suspend.mock.callCount(), 0, 'the unpaused video is still playing during a stall');

  video.ended = true;
  video.dispatchEvent(new Event('ended'));
  t.mock.timers.tick(2_999);
  assert.equal(suspend.mock.callCount(), 0);
  video.paused = true;
  video.ended = false;
  video.dispatchEvent(new Event('emptied'));
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.equal(suspend.mock.callCount(), 1, 'another idle event preserves the deadline');
  assert.equal(engine.getStatus().contextState, 'suspended');
  assert.equal(engine.getStatus().state, 'suspended');
  assert.deepEqual(engine.getAnalyserData(new Float32Array([1, 1])), new Float32Array(2));
  assert.equal(engine.visualTapFor(audio), null);
  assert.equal(engine.graph.visual, null);
  t.mock.timers.tick(30_000);
  assert.equal(suspend.mock.callCount(), 1, 'no recurring idle timer');
  await engine.destroy();
});

test('pending starts and a new play interrupt the idle deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const context = new FakeContext();
  let pending = false;
  const engine = new AudioEngine({ contextFactory: () => context, isPlaybackPending: () => pending });
  const audio = media('audio');
  await engine.attachElement(audio);
  audio.pause();
  t.mock.timers.tick(2_999);
  pending = true;
  engine.updateIdle();
  t.mock.timers.tick(10_000);
  assert.equal(context.state, 'running');
  pending = false;
  engine.updateIdle();
  t.mock.timers.tick(2_999);
  audio.paused = false;
  audio.dispatchEvent(new Event('play'));
  t.mock.timers.tick(1);
  audio.pause();
  t.mock.timers.tick(2_999);
  assert.equal(context.state, 'running');
  t.mock.timers.tick(1);
  assert.equal(context.state, 'suspended');
  await engine.destroy();
});

test('the play event resumes a routed element, including across an in-flight suspension', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const context = new FakeContext();
  const events = [];
  const engine = new AudioEngine({ contextFactory: () => context });
  const audio = media('audio');
  await engine.attachElement(audio);
  const resume = context.resume.bind(context);
  t.mock.method(context, 'resume', () => { events.push('resume'); return resume(); });
  let finishSuspend;
  t.mock.method(context, 'suspend', () => new Promise((resolve) => {
    finishSuspend = () => { context.state = 'suspended'; resolve(); };
  }));

  audio.pause();
  t.mock.timers.tick(3_000);
  audio.paused = false;
  audio.dispatchEvent(new Event('play'));
  audio.dispatchEvent(new Event('playing'));
  assert.deepEqual(events, []);
  finishSuspend();
  assert.equal(await engine.resume(), true);
  assert.deepEqual(events, ['resume'], 'all requests share the resume after suspension');
  assert.equal(context.state, 'running');
  await engine.destroy();
});

test('gain and EQ changes take effect before the first render and new ramps use resumed time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  const audio = media('audio');
  assert.equal(await engine.resume(), true);
  assert.equal(engine.context, null);
  await engine.attachElement(audio, { levelledInput: true });
  const gain = context.sources[0].outputs[0].gain;
  const preamp = engine.graph.preamp.gain;
  audio.pause();
  t.mock.timers.tick(3_000);
  await Promise.resolve();
  engine.setLevellingGain(audio, 0.4, { rampSeconds: 1.5 });
  engine.applyCurve({ preamp: -4 });
  assert.deepEqual(gain.events.at(-1), ['value', 0.4, 1.25]);
  assert.deepEqual(preamp.events.at(-1), ['value', dbToGain(-4), 1.25]);
  const resume = context.resume.bind(context);
  const resumed = t.mock.method(context, 'resume', () => {
    assert.equal(gain.value, 0.4);
    assert.equal(preamp.value, dbToGain(-4));
    context.currentTime = 10;
    return resume();
  });
  audio.paused = false;
  audio.dispatchEvent(new Event('play'));
  assert.equal(await engine.resume(), true);
  assert.equal(await engine.resume(), true);
  assert.equal(resumed.mock.callCount(), 1);
  engine.setLevellingGain(audio, 0.6, { rampSeconds: 1.5 });
  assert.deepEqual(gain.events.slice(-2), [['value', 0.4, 10], ['ramp', 0.6, 11.5]]);
  await engine.destroy();
});

test('local response measurements are flat, frequency-selective, bounded, and bypassable', () => {
  const probes = [31, 62, 125, 1000, 4000, 8000, 16000];
  const flat = [...computeEqResponseDb({ preamp: 0, bands: Array(10).fill(0) }, probes)];
  assert.ok(flat.every((value) => Math.abs(value) < 0.001));

  const bass = [...computeEqResponseDb({ preamp: 0, bands: [12, 8, 4, 0, 0, 0, 0, 0, 0, 0] }, probes)];
  // A shelf is at half its requested dB gain at its corner frequency; the
  // neighboring 62/125 Hz bands add further selective lift here.
  assert.ok(bass[0] > 6, `expected bass boost at 31 Hz, got ${bass[0]}`);
  assert.ok(Math.abs(bass.at(-1)) < 0.5, `expected little 16 kHz change, got ${bass.at(-1)}`);

  const vocal = [...computeEqResponseDb({ preamp: -2, bands: [0, 0, 0, 0, 0, 12, 0, 0, 0, 0] }, probes)];
  assert.ok(vocal[3] > 8, `expected 1 kHz boost, got ${vocal[3]}`);
  const bypassed = [...computeEqResponseDb({ preamp: 6, bands: Array(10).fill(12), bypassed: true }, probes)];
  assert.deepEqual(bypassed, Array(probes.length).fill(0));
});

test('analyser verification distinguishes signal, cancellation, and sustained silence', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  const element = media('audio');
  await engine.attachElement(element);
  context.analyser.sampleValue = 0.02;
  assert.equal(await engine.verifySignal(element, { attempts: 1 }), true);
  context.state = 'suspended';
  assert.equal(await engine.verifySignal(element, { attempts: 1 }), true);
  assert.equal(context.state, 'running');
  assert.equal(await engine.verifySignal(element, { attempts: 1, isCurrent: () => false }), null);
  element.muted = true;
  context.analyser.sampleValue = 0;
  assert.equal(await engine.verifySignal(element, { attempts: 1 }), null);
  element.muted = false;
  context.analyser.sampleValue = 0;
  assert.equal(await engine.verifySignal(element, { attempts: 2, intervalMs: 0, sleepImpl: async () => {} }), false);
  assert.equal(engine.getStatus().state, 'ready');
  assert.equal(engine.getStatus().reason, '');
});

test('unavailable Web Audio leaves an unattached media element safe for direct playback', async () => {
  const error = new Error('unsupported');
  error.code = 'AUDIO_CONTEXT_UNAVAILABLE';
  const engine = new AudioEngine({ contextFactory: () => { throw error; } });
  const element = media('audio');
  const result = await engine.attachElement(element);
  assert.equal(result.processed, false);
  assert.equal(result.attached, false);
  assert.equal(engine.isAttached(element), false);
  assert.equal(engine.getStatus().state, 'unavailable');
});

test('context creation stays lazy and rapid curve/source churn remains bounded and duplicate-free', async () => {
  const context = new FakeContext();
  let factoryCalls = 0;
  const engine = new AudioEngine({ contextFactory: () => { factoryCalls++; return context; } });
  for (let index = 0; index < 100; index++) {
    engine.applyCurve({ preamp: -index, bands: Array(10).fill(index) });
  }
  assert.equal(factoryCalls, 0, 'curve persistence alone must not start Web Audio');

  const audio = media('audio');
  const video = media('video');
  await Promise.all([
    engine.attachElement(audio), engine.attachElement(audio), engine.attachElement(video),
  ]);
  const started = performance.now();
  for (let index = 0; index < 5000; index++) {
    engine.applyCurve({
      preamp: (index % 19) - 12,
      bands: Array.from({ length: 10 }, (_, band) => ((index + band) % 25) - 12),
    });
  }
  const elapsed = performance.now() - started;
  assert.equal(factoryCalls, 1);
  assert.equal(context.sources.length, 2);
  assert.equal(engine.getStatus().sourceCount, 2);
  assert.ok(elapsed < 1000, `5000 smoothed curve updates took ${elapsed.toFixed(1)} ms`);
});

test('Q changes a band width and shelf resonance using the same ramp as gain', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  await engine.attachElement(media('audio'));
  const bands = [10, 0, 0, 0, 0, 10, 0, 0, 0, 0];
  const q = [3, EQ_FILTER_Q, EQ_FILTER_Q, EQ_FILTER_Q, EQ_FILTER_Q, 5];
  engine.applyCurve({ bands, q });

  const { bands: filters, shelfResonances } = engine.graph;
  const ramp = (value) => ['target', value, context.currentTime, EQ_SMOOTHING_SECONDS];
  assert.deepEqual(filters[5].Q.events.at(-1), ramp(5));
  assert.deepEqual(shelfResonances[0].Q.events.at(-1), ramp(3));
  assert.deepEqual(shelfResonances[0].gain.events.at(-1), ramp(5));

  const probes = [31, 750, 1000];
  const original = computeEqResponseDb({ bands }, probes);
  const adjusted = engine.getFrequencyResponse(probes);
  assert.ok(adjusted[0] - original[0] > 4.9);
  assert.ok(original[1] - adjusted[1] > 2);
  assert.ok(Math.abs(adjusted[2] - original[2]) < 0.01);
  engine.applyCurve({ bands });
  assert.deepEqual(filters[5].Q.events.at(-1), ramp(EQ_FILTER_Q));
  assert.deepEqual(shelfResonances[0].gain.events.at(-1), ramp(0));
});

test('high-pass and low-pass filters attenuate cleanly, ramp smoothly, and stay transparent when Off or bypassed', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  await engine.attachElement(media('audio'));
  const { highPass, lowPass } = engine.graph;

  // Off by default: bit-transparent peaking at 0 dB gain.
  assert.equal(highPass.type, 'peaking');
  assert.equal(highPass.gain.value, 0);
  assert.equal(lowPass.type, 'peaking');
  assert.equal(lowPass.gain.value, 0);

  // Activating HPF/LPF snaps initial frequency/Q immediately before switching filter type.
  engine.applyCurve({ highPassHz: 120, lowPassHz: 6000 });
  assert.equal(highPass.type, 'highpass');
  assert.equal(highPass.frequency.value, 120);
  assert.equal(highPass.frequency.events.at(-1)[0], 'value');
  assert.ok(Math.abs(highPass.Q.value - EQ_PASS_FILTER_Q_DB) < 1e-9);
  assert.equal(lowPass.type, 'lowpass');
  assert.equal(lowPass.frequency.value, 6000);
  assert.equal(lowPass.frequency.events.at(-1)[0], 'value');
  assert.ok(Math.abs(lowPass.Q.value - EQ_PASS_FILTER_Q_DB) < 1e-9);

  // Dragging while already active ramps frequency smoothly.
  engine.applyCurve({ highPassHz: 250, lowPassHz: 4000 });
  assert.deepEqual(highPass.frequency.events.at(-1), ['target', 250, context.currentTime, EQ_SMOOTHING_SECONDS]);
  assert.deepEqual(lowPass.frequency.events.at(-1), ['target', 4000, context.currentTime, EQ_SMOOTHING_SECONDS]);

  // Analytic response: -3 dB at cutoff, ~12 dB/oct rolloff beyond, ~0 dB in passband.
  const probes = [20, 60, 125, 250, 1000, 4000, 8000, 16000];
  const resp = [...engine.getFrequencyResponse(probes)];
  assert.ok(resp[0] < -20, `expected steep sub-bass cut at 20 Hz, got ${resp[0]}`);
  assert.ok(resp[2] < -11 && resp[2] > -14, `expected ~-12 dB an octave below 250 Hz, got ${resp[2]}`);
  assert.ok(Math.abs(resp[3] - (-3.01)) < 0.25, `expected -3 dB at 250 Hz cutoff, got ${resp[3]}`);
  assert.ok(Math.abs(resp[4]) < 0.2, `expected flat passband at 1 kHz, got ${resp[4]}`);
  assert.ok(Math.abs(resp[5] - (-3.01)) < 0.25, `expected -3 dB at 4 kHz cutoff, got ${resp[5]}`);
  assert.ok(resp[6] < -11 && resp[6] > -14, `expected ~-12 dB an octave above 4 kHz, got ${resp[6]}`);
  assert.ok(resp[7] < -20, `expected strong high cut at 16 kHz, got ${resp[7]}`);

  // Bypass returns exact 0 dB across all frequencies while retaining wet filter params.
  engine.setBypassed(true);
  assert.deepEqual([...engine.getFrequencyResponse(probes)], Array(probes.length).fill(0));
  assert.equal(highPass.type, 'highpass');
  assert.equal(lowPass.type, 'lowpass');

  // Turning both back Off restores transparent peaking at 0 dB and exact 0 dB response.
  engine.applyCurve({ highPassHz: 0, lowPassHz: 0, bypassed: false });
  assert.equal(highPass.type, 'peaking');
  assert.equal(highPass.gain.value, 0);
  assert.equal(lowPass.type, 'peaking');
  assert.equal(lowPass.gain.value, 0);
  const flat = [...computeEqResponseDb({ highPassHz: 0, lowPassHz: 0 }, probes)];
  assert.ok(flat.every((db) => Math.abs(db) < 1e-6));
});

test('12, 24, and 48 dB Brickwall Butterworth slopes cascade stages cleanly with flat passband', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  await engine.attachElement(media('audio'));
  const { highPassStages, lowPassStages } = engine.graph;
  const probes = [125, 250, 1000, 4000, 8000];

  // 12 dB/oct (1 active stage, 3 transparent).
  engine.applyCurve({ highPassHz: 250, lowPassHz: 4000, passSlope: 12 });
  assert.equal(highPassStages[0].type, 'highpass');
  assert.ok(Math.abs(highPassStages[0].Q.value - EQ_PASS_BUTTERWORTH_Q_DB[12][0]) < 1e-9);
  for (let i = 1; i < 4; i++) assert.equal(highPassStages[i].type, 'peaking');
  const r12 = [...engine.getFrequencyResponse(probes)];

  // 24 dB/oct (2 active stages, 2 transparent).
  engine.applyCurve({ highPassHz: 250, lowPassHz: 4000, passSlope: 24 });
  for (let i = 0; i < 2; i++) {
    assert.equal(highPassStages[i].type, 'highpass');
    assert.ok(Math.abs(highPassStages[i].Q.value - EQ_PASS_BUTTERWORTH_Q_DB[24][i]) < 1e-9);
    assert.equal(lowPassStages[i].type, 'lowpass');
    assert.ok(Math.abs(lowPassStages[i].Q.value - EQ_PASS_BUTTERWORTH_Q_DB[24][i]) < 1e-9);
  }
  for (let i = 2; i < 4; i++) {
    assert.equal(highPassStages[i].type, 'peaking');
    assert.equal(lowPassStages[i].type, 'peaking');
  }
  const r24 = [...engine.getFrequencyResponse(probes)];

  // 48 dB/oct Brickwall (all 4 stages active).
  engine.applyCurve({ highPassHz: 250, lowPassHz: 4000, passSlope: 48 });
  for (let i = 0; i < 4; i++) {
    assert.equal(highPassStages[i].type, 'highpass');
    assert.ok(Math.abs(highPassStages[i].Q.value - EQ_PASS_BUTTERWORTH_Q_DB[48][i]) < 1e-9);
    assert.equal(lowPassStages[i].type, 'lowpass');
    assert.ok(Math.abs(lowPassStages[i].Q.value - EQ_PASS_BUTTERWORTH_Q_DB[48][i]) < 1e-9);
  }
  const r48 = [...engine.getFrequencyResponse(probes)];

  // Passband at 1 kHz stays maximally flat (~0 dB) with zero ringing across all slopes.
  assert.ok(Math.abs(r12[2]) < 0.2, `12 dB passband=${r12[2]}`);
  assert.ok(Math.abs(r24[2]) < 0.05, `24 dB passband=${r24[2]}`);
  assert.ok(Math.abs(r48[2]) < 0.02, `48 dB passband=${r48[2]}`);

  // Cutoff frequencies stay at -3.01 dB for every Butterworth order.
  for (const [label, r] of [['12', r12], ['24', r24], ['48', r48]]) {
    assert.ok(Math.abs(r[1] - (-3.01)) < 0.25, `${label} dB HP cutoff=${r[1]}`);
    assert.ok(Math.abs(r[3] - (-3.01)) < 0.25, `${label} dB LP cutoff=${r[3]}`);
  }

  // Stopband steepness: 48 dB Brickwall is dramatically steeper than 24 dB and 12 dB!
  assert.ok(r24[0] < r12[0] - 10, `24 dB HP (${r24[0]}) should be steeper than 12 dB (${r12[0]})`);
  assert.ok(r48[0] < r24[0] - 20, `48 dB HP (${r48[0]}) should be dramatically steeper than 24 dB (${r24[0]})`);
  assert.ok(r48[0] < -45, `48 dB HP one octave below cutoff should be < -45 dB, got ${r48[0]}`);
  assert.ok(r24[4] < r12[4] - 10, `24 dB LP (${r24[4]}) should be steeper than 12 dB (${r12[4]})`);
  assert.ok(r48[4] < r24[4] - 20, `48 dB LP (${r48[4]}) should be dramatically steeper than 24 dB (${r24[4]})`);
  assert.ok(r48[4] < -45, `48 dB LP one octave above cutoff should be < -45 dB, got ${r48[4]}`);

  // Returning to default slope disables unused stages cleanly.
  assert.equal(DEFAULT_EQ_PASS_SLOPE, 12);
  engine.applyCurve({ highPassHz: 0, lowPassHz: 0 });
  for (const stage of [...highPassStages, ...lowPassStages]) {
    assert.equal(stage.type, 'peaking');
    assert.equal(stage.gain.value, 0);
  }
});

test('LR4 de-esser aligns both bands, compresses only highs and crossfades to unity', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  await engine.attachElement(media('audio'), { curve: {} });
  const { low, high, lowDelay, highDelay, dry, wet, compressor, compensation } = engine.graph.deEsser;
  for (const [branch, type, outputs] of [[low, 'lowpass', [lowDelay]], [high, 'highpass', [highDelay, compressor]]]) {
    assert.equal(branch.length, 2);
    for (const stage of branch) {
      assert.equal(stage.type, type);
      assert.equal(stage.Q.value, 20 * Math.log10(Math.SQRT1_2));
      assert.equal(stage.frequency.value, 6000);
    }
    assert.equal(branch[0].outputs[0], branch[1]);
    assert.deepEqual(branch[1].outputs, outputs);
  }
  assert.equal(lowDelay.delayTime.value, 0.006);
  assert.equal(highDelay.delayTime.value, lowDelay.delayTime.value);
  assert.equal(lowDelay.outputs[0], engine.graph.compressor);
  assert.equal(highDelay.outputs[0], dry);
  assert.equal(compressor.outputs[0], compensation);
  assert.equal(compensation.outputs[0], wet);
  assert.deepEqual([compressor.attack.value, compressor.release.value, compressor.knee.value], [0.002, 0.05, 0]);
  compressor.reduction = -4.25;
  assert.equal(engine.getDeEsserReductionDb(), 0);
  assert.deepEqual([dry.gain.value, wet.gain.value], [1, 0]);
  for (const [deEsser, threshold, ratio] of [[1, -12, 3], [50, -26, 8], [100, -42, 14]]) {
    engine.applyCurve({ deEsser, deEsserFreq: 7200 });
    assert.ok([...low, ...high].every(filter => filter.frequency.value === 7200));
    assert.deepEqual([compressor.threshold.value, compressor.ratio.value], [threshold, ratio]);
    assert.ok(compensation.gain.value > 0 && compensation.gain.value < 1);
    assert.deepEqual([dry.gain.value, wet.gain.value], [0, 1]);
    assert.equal(wet.gain.events.at(-1)[0], 'target');
    assert.equal(engine.getDeEsserReductionDb(), 4.25);
  }
  engine.setBypassed(true);
  assert.equal(engine.getDeEsserReductionDb(), 0);
  assert.deepEqual([dry.gain.value, wet.gain.value], [1, 0]);
  engine.setBypassed(false);
  engine.applyCurve({ deEsser: 0 });
  assert.deepEqual([dry.gain.value, wet.gain.value], [1, 0]);
  assert.equal(engine.getDeEsserReductionDb(), 0);
});

test('de-esser caps crossover at the running sample rate without changing the saved frequency', async () => {
  const context = new FakeContext();
  context.sampleRate = 16000;
  const engine = new AudioEngine({ contextFactory: () => context });
  assert.equal(engine.getDeEsserReductionDb(), 0);
  await engine.attachElement(media('audio'), { curve: { deEsser: 50, deEsserFreq: 9500 } });
  const { low, high, compressor } = engine.graph.deEsser;
  assert.ok([...low, ...high].every(filter => filter.frequency.value === 7200));
  assert.equal(engine.curve.deEsserFreq, 9500);
  compressor.reduction = -Infinity;
  assert.equal(engine.getDeEsserReductionDb(), 0);
});
