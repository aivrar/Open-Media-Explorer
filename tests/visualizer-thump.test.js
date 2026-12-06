import test from 'node:test';
import assert from 'node:assert/strict';

import { FLASH_LIMITS, createFlashLimiter } from '../src/visualizer/flash-limiter.js';
import {
  LIGHT_PARAM, LINK_SOURCES, RATE_PARAM, SUB_BASS_HZ,
  applyLinks, createReactorBridge, createSubBassTracker, motionOnlyBlocked, usableLinks,
} from '../src/visualizer/reactor.js';
import { SCENES } from '../src/visualizer/scenes.js';
import { THUMP_EASE_S, thumpOf } from '../src/visualizer/overlay-patterns.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import { createVisualizerLoop } from '../src/visualizer/loop.js';
import { bassLineTrack, simulatedAnalyser } from './helpers/audio-sim.js';
import { createClockHarness, fakeVisibilityDoc } from './helpers/signal-harness.js';

/* The deep sub-bass thump: a motion-only channel (flash-limiter.js thump)
   from the raw kick and the narrow 40-118 Hz sub-bass (reactor.js
   createSubBassTracker), outside the 3-a-second flash budget; the zoom punch
   made from it; links and overlays that breathe with it; never light. */

const FPS = 60;
const QUIET = Object.freeze({
  kick: 0, snare: 0, hat: 0, beat: 0, flash: 0, bass: 0, mid: 0, high: 0, level: 0, speed: 1, subBass: 0,
});

/** An envelope that jumps to 1 on each hit frame and decays with `tau` s. */
function envelope(frame, hits, tau) {
  let best = 0;
  for (const hit of hits) {
    const age = (frame - hit) / FPS;
    if (age >= 0 && age < 1) best = Math.max(best, Math.exp(-age / tau));
  }
  return best;
}

test('hats and snares that fill the 3-a-second flash budget never starve the thump or the zoom punch on kicks', () => {
  const limiter = createFlashLimiter();
  const seconds = 5;
  const frames = seconds * FPS;
  const hats = [];
  const snares = [];
  const kicks = [];
  // 8th-note hats at 120 BPM (every 15 frames), a snare and a deep kick
  // (with its sub-bass) each second, the kick after three hats.
  for (let f = 0; f < frames; f += 15) hats.push(f);
  for (let s = 0; s < seconds; s += 1) { snares.push(s * FPS + 36); kicks.push(s * FPS + 48); }
  const trace = [];
  for (let f = 0; f <= frames; f += 1) {
    const out = limiter.step(f / FPS, {
      ...QUIET,
      hat: envelope(f, hats, 0.04),
      snare: envelope(f, snares, 0.06),
      kick: envelope(f, kicks, 0.15),
      subBass: envelope(f, kicks, 0.1),
    });
    assert.ok(limiter.ledger.total <= FLASH_LIMITS.maxPulsesPerSecond, `frame ${f}: the budget holds`);
    assert.ok(out.zoom >= 1 && out.zoom <= FLASH_LIMITS.maxZoom + 1e-9, `frame ${f}: zoom ${out.zoom}`);
    trace.push({ kick: out.kick, thump: out.thump, zoom: out.zoom });
  }
  assert.ok(limiter.stats.held > 0, 'the budget was full: pulses were held');
  let heldKicks = 0;
  for (const at of kicks) {
    const window = trace.slice(at, at + 9);
    const lightKick = Math.max(...window.map((row) => row.kick));
    if (lightKick < FLASH_LIMITS.pulseThreshold) heldKicks += 1;
    const thump = Math.max(...window.map((row) => row.thump));
    const zoom = Math.max(...window.map((row) => row.zoom));
    assert.ok(thump >= 0.75, `kick at frame ${at}: thump ${thump}`);
    assert.ok(zoom >= 1.05, `kick at frame ${at}: zoom ${zoom}`);
  }
  assert.ok(heldKicks >= 3, `${heldKicks} kicks held from the light channels, thump through anyway`);
  // A live quiet passage reaches exact rest within a second.
  for (let f = 1; f <= FPS; f += 1) limiter.step((frames + f) / FPS, QUIET);
  assert.equal(limiter.out.thump, 0);
  assert.equal(limiter.out.zoom, 1);
});

/** A float dB spectrum (48 kHz, 2048-point FFT): everything at `floorDb`,
 *  the sub-bass bins (2..5) at `subDb`. */
function analysisOf({ subDb, floorDb = -95, rate = 48000, bins = [2, 3, 4, 5] }) {
  const spectrumDb = new Float32Array(1024).fill(floorDb);
  for (const bin of bins) spectrumDb[bin] = subDb;
  return { active: true, sampleRate: rate, fftSize: 2048, spectrumDb };
}

test('the narrow sub-bass tracker: kicks rise from 0 to 1 on a loud mix, steady bass and its jitter read 0, silence settles to 0', () => {
  for (const [sustainDb, kickDb] of [[-40, -28], [-30, -24]]) { // dynamic, and compressed (6 dB)
    const tracker = createSubBassTracker();
    const values = [];
    for (let f = 0; f < 4 * FPS; f += 1) {
      const kick = f >= 15 && (f - 15) % 30 < 5;
      // +-0.8 dB of jitter on the sustained bass between kicks.
      const jitter = 0.8 * Math.sin(f * 2.3) * Math.cos(f * 0.7);
      values.push(tracker.step(analysisOf({ subDb: kick ? kickDb : sustainDb + jitter }), 1 / FPS));
    }
    for (let k = 15 + 2 * 30; k < 4 * FPS; k += 30) {
      const peak = Math.max(...values.slice(k, k + 5));
      assert.ok(peak >= 0.9, `${sustainDb} dB mix, kick at ${k}: ${peak}`);
      const between = Math.max(...values.slice(k + 8, k + 29));
      assert.equal(between, 0, `${sustainDb} dB mix, between kicks: no jitter`);
    }
    assert.equal(tracker.step(null, 0), 0);
    assert.equal(tracker.value, 0);
  }
});

test('the 40-118 Hz band uses bins 2..5 at 44.1 and 48 kHz', () => {
  assert.deepEqual([SUB_BASS_HZ.lo, SUB_BASS_HZ.hi], [40, 118]);
  for (const rate of [44100, 48000]) {
    for (const [bins, heard] of [[[2], true], [[5], true], [[1], false], [[6], false], [[8, 9], false]]) {
      const tracker = createSubBassTracker();
      let most = 0;
      for (let f = 0; f < FPS; f += 1) {
        const kick = f >= 20 && f < 25;
        most = Math.max(most, tracker.step(analysisOf({ subDb: kick ? -28 : -45, rate, bins }), 1 / FPS));
      }
      assert.equal(most > 0.5, heard, `${rate} Hz, bins ${bins}: ${most}`);
    }
  }
});

test('deep sub-bass alone gives a strong thump and a 6-8 % zoom breathe, charges nothing, and rests at thump 0 and zoom 1', () => {
  const tracker = createSubBassTracker();
  const limiter = createFlashLimiter();
  let thump = 0;
  let zoom = 1;
  let f = 0;
  for (; f < 4 * FPS; f += 1) {
    const kick = f >= 15 && (f - 15) % 30 < 5;
    const subBass = tracker.step(analysisOf({ subDb: kick ? -28 : -40 }), 1 / FPS);
    const out = limiter.step(f / FPS, { ...QUIET, subBass });
    if (f > FPS) { thump = Math.max(thump, out.thump); zoom = Math.max(zoom, out.zoom); }
  }
  assert.ok(thump >= 0.9, `thump ${thump}`);
  assert.ok(zoom >= 1.06 && zoom <= 1.08, `zoom ${zoom}`);
  assert.equal(limiter.inWindow, 0, 'motion only: nothing charged to the flash budget');
  assert.equal(limiter.stats.pulses, 0);
  assert.equal(limiter.drive, 0, 'no light channel moved');
  for (const name of ['kick', 'snare', 'hat', 'beat', 'flash', 'bass']) assert.equal(limiter.out[name], 0, name);
  for (let end = f + FPS; f < end; f += 1) {
    limiter.step(f / FPS, { ...QUIET, subBass: tracker.step(null, 1 / FPS) });
  }
  assert.equal(limiter.out.thump, 0);
  assert.equal(limiter.out.zoom, 1);
  // A reset and a still picture (reduced motion) put it at rest at once.
  limiter.step(f / FPS, { ...QUIET, kick: 1 });
  limiter.step((f + 1) / FPS, { ...QUIET, kick: 1 });
  assert.ok(limiter.out.thump > 0 && limiter.out.zoom > 1);
  limiter.resetMotion();
  assert.deepEqual([limiter.out.thump, limiter.out.zoom], [0, 1]);
  limiter.step((f + 2) / FPS, { ...QUIET, kick: 1 });
  limiter.reset();
  assert.deepEqual([limiter.out.thump, limiter.out.zoom], [0, 1]);
});

test('the thump envelope attacks in 27 ms, releases in 180 ms, and resets with zero active time', () => {
  assert.equal(FLASH_LIMITS.thumpAttack, 0.027);
  assert.equal(FLASH_LIMITS.thumpRelease, 0.18);
  assert.equal(FLASH_LIMITS.maxZoom, 1.12);
  assert.equal(FLASH_LIMITS.maxZoomSlew, 2.2);
  assert.equal(FLASH_LIMITS.maxZoomReturn, 0.7);
  // The rest of the flash rules are unchanged.
  assert.equal(FLASH_LIMITS.maxPulsesPerSecond, 3);
  assert.equal(FLASH_LIMITS.maxPulseDepth, 0.6);
  assert.equal(FLASH_LIMITS.maxLevelSwing, 0.35);
  assert.equal(FLASH_LIMITS.maxSpeedSlew, 1.5);
  assert.equal(FLASH_LIMITS.maxSpeed, 3);
  const limiter = createFlashLimiter();
  limiter.step(0, QUIET);
  let previous = 0;
  let t = 0;
  for (let i = 0; i < 6; i += 1) {
    t += 1 / FPS;
    const { thump } = limiter.step(t, { ...QUIET, subBass: 1 });
    assert.ok(thump - previous <= FLASH_LIMITS.thumpSlew / FPS + 1e-9, 'slew-limited');
    previous = thump;
  }
  assert.ok(previous > 0.95, `up within 100 ms: ${previous}`);
  limiter.step(t + 0.18, QUIET, 0.18);
  assert.ok(Math.abs(limiter.out.thump - previous * Math.exp(-1)) < 0.02, `down by 1/e in 180 ms: ${limiter.out.thump}`);
  limiter.step(t + 5, { ...QUIET, subBass: 1, kick: 1 }, 0);
  assert.deepEqual([limiter.out.subBass, limiter.out.thump, limiter.out.zoom], [0, 0, 1]);
});

test('a held raw kick releases the motion envelope even while its light channel remains active', () => {
  const limiter = createFlashLimiter();
  limiter.step(0, QUIET);
  let peak = 0;
  for (let f = 1; f <= 2 * FPS; f += 1) {
    const out = limiter.step(f / FPS, { ...QUIET, kick: 1, bass: 1 });
    peak = Math.max(peak, out.thump);
  }
  assert.ok(peak >= 0.75);
  assert.equal(limiter.out.kick, FLASH_LIMITS.maxPulseDepth);
  assert.equal(limiter.out.bass, 1);
  assert.deepEqual([limiter.out.thump, limiter.out.zoom], [0, 1]);
});

test('thump is a link source for size and shape only: never light, never a rate', () => {
  assert.ok(LINK_SOURCES.has('thump'));
  const light = ['glow', 'brightness', 'exposure', 'flash_amount'];
  const rates = ['speed', 'spin', 'rotation'];
  const forbidden = [...light, ...rates, 'twist', 'wobble', 'rotate', 'saturation'];
  const def = {
    params: [...forbidden, 'scale', 'zoom'].map((name) => ({ name, type: 'float', min: 0, max: 2 })),
  };
  const rows = def.params.map((param) => ({ param: param.name, source: 'thump', amount: 0.5 }));
  const links = usableLinks(def, rows);
  assert.deepEqual(links.map((row) => row.param), ['scale', 'zoom']);
  for (const name of light) assert.ok(LIGHT_PARAM.test(name), name);
  for (const name of rates) assert.ok(RATE_PARAM.test(name), name);
  for (const name of forbidden) assert.ok(motionOnlyBlocked(name), name);
  // Exercise the draw-time guard with a table that skipped validation.
  const forced = rows.map((row) => ({ ...row, min: 0, max: 2, span: 2 }));
  const base = Object.fromEntries(def.params.map(({ name }) => [name, 1]));
  assert.deepEqual(applyLinks(base, forced, { thump: 1 }, {}), { ...base, scale: 2, zoom: 2 });
  // Our scene table: thump only on scale, size, zoom, frequency or width.
  let thumped = 0;
  for (const scene of SCENES) {
    for (const row of scene.links || []) {
      if (row.source !== 'thump') continue;
      thumped += 1;
      assert.ok(!LIGHT_PARAM.test(row.param) && !RATE_PARAM.test(row.param), `${scene.id}.${row.param}`);
      assert.ok(/scale|size|zoom|frequency|width/.test(row.param), `${scene.id}.${row.param}`);
      assert.ok(row.amount >= 0.02 && row.amount <= 0.14, `${scene.id}.${row.param} ${row.amount}`);
      assert.ok(!['twist', 'wobble', 'rotate'].includes(row.param));
    }
  }
  assert.ok(thumped >= 10, `${thumped} scenes breathe on the thump`);
  // Voronoi keeps its own recipe.
  const voronoi = SCENES.find((scene) => scene.id === 'voronoi');
  assert.deepEqual(voronoi.links.map((row) => [row.param, row.source, row.amount]), [['border_width', 'kick', 0.25], ['cell_count', 'bass', 0.08]]);
});

test('overlays breathe on the thump (bass or kick without one), crisply', () => {
  assert.ok(THUMP_EASE_S >= 0.14 && THUMP_EASE_S <= 0.18);
  assert.equal(thumpOf({ thump: 0.7, bass: 0.2 }), 0.7);
  assert.equal(thumpOf({ thump: 0, bass: 0.2 }), 0, 'a thump at rest is rest, not the bass');
  assert.equal(thumpOf({ bass: 0.4 }), 0.4);
  assert.equal(thumpOf({ kick: 0.3 }, 'kick'), 0.3);
  assert.equal(thumpOf({}), 0);
  assert.equal(thumpOf(null), 0);
  assert.equal(thumpOf(), 0);
  assert.equal(thumpOf({ thump: NaN, bass: 0.4 }), 0.4);
  assert.equal(thumpOf({ thump: Infinity, bass: -Infinity }), 0);
  assert.equal(thumpOf({ thump: 3 }), 1);
});

/** A signal frame (lib/audio-signal.js) with the sub-bass bins at `subDb`. */
function signalFrame(time, subDb) {
  const spectrumDb = new Float32Array(1024).fill(-95);
  for (const bin of [2, 3, 4, 5]) spectrumDb[bin] = subDb;
  const spectrum = new Uint8Array(1024);
  for (let i = 0; i < spectrum.length; i += 1) spectrum[i] = Math.max(0, Math.min(255, Math.round(((spectrumDb[i] + 85) / 70) * 255)));
  return {
    active: true, version: 1, tapVersion: 1, time, spectrum, spectrumDb,
    waveform: new Uint8Array(2048).fill(128), waveformFloat: new Float32Array(2048),
    sampleRate: 48000, fftSize: 2048, binHz: 48000 / 2048, minDecibels: -85, maxDecibels: -15,
    rms: 0.05, level: 0.3, bass: 0.5, mid: 0.1, high: 0.05, volume: 1,
  };
}

test('the reactor bridge hears the sub-bass in its own analysis, hands thump to links, and rests at zoom 1 in silence', () => {
  const bridge = createReactorBridge({ structureEnabled: false });
  const state = { audio: {}, beat: {} };
  let subBass = 0;
  let thump = 0;
  let f = 0;
  for (; f < 3 * FPS; f += 1) {
    const kick = f >= 15 && (f - 15) % 30 < 5;
    bridge.react(state, signalFrame(f / FPS, kick ? -28 : -40), f / FPS, 1 / FPS);
    subBass = Math.max(subBass, bridge.raw.subBass);
    thump = Math.max(thump, state.sources.thump);
    assert.ok(state.zoom >= 1 && state.zoom <= FLASH_LIMITS.maxZoom + 1e-9);
  }
  assert.ok(subBass >= 0.9, `sub-bass ${subBass}`);
  assert.ok(thump >= 0.8, `thump ${thump}`);
  assert.equal(bridge.snapshot().thump, bridge.limiter.out.thump);
  bridge.react(state, null, f / FPS, 1 / FPS);
  assert.equal(bridge.raw.subBass, 0);
  assert.equal(state.sources.thump, 0);
  assert.equal(state.zoom, 1);
});

test('the same 90 BPM bassline, deep kicks and eighth-note hats give the same thump at 100%, 10% and 5% volume', () => {
  function trace(volume) {
    const h = createClockHarness();
    const { doc } = fakeVisibilityDoc();
    const track = bassLineTrack({ bpm: 90 });
    const analyser = simulatedAnalyser({ track, clock: h.io.clock, gain: volume });
    const source = { isPlaying: () => true, getAnalyser: () => analyser, getVolume: () => volume };
    const signal = createAudioSignal({ source, doc, ...h.io });
    const bridge = createReactorBridge({ structureEnabled: false });
    const rows = [];
    const loop = createVisualizerLoop({
      signal, fps: FPS, doc, win: {}, ...h.io, react: bridge.react,
      draw(state) {
        if (!state.live) return;
        rows.push([h.now / 1000, state.sources.subBass, state.sources.thump, state.zoom]);
      },
    });
    loop.start();
    h.run(8750, 1000 / FPS);
    loop.destroy();
    assert.ok(analyser.floatCalls > 0);
    return rows;
  }

  const full = trace(1);
  for (let beat = 1; beat <= 12; beat += 1) {
    const at = beat * 60 / 90;
    const hit = full.filter(([t]) => t >= at && t < at + 0.23);
    const peak = Math.max(...hit.map((row) => row[1]));
    assert.ok(peak >= 0.7 && peak <= 1, `beat ${beat} sub-bass peak: ${peak}`);
    assert.ok(Math.max(...hit.map((row) => row[2])) >= 0.7, `beat ${beat} thump`);
    const between = full.filter(([t]) => t >= at + 0.55 && t < at + 60 / 90);
    assert.ok(Math.max(...between.map((row) => row[1])) < 0.2, `beat ${beat} sub-bass release`);
    assert.ok(Math.min(...between.map((row) => row[2])) < 0.2, `beat ${beat} thump release`);
  }
  for (const volume of [0.1, 0.05]) {
    const quiet = trace(volume);
    assert.equal(quiet.length, full.length);
    for (const [i, row] of quiet.entries()) {
      assert.ok(row.every((value, column) => Math.abs(value - full[i][column]) < 1e-5), `${volume} at frame ${i}`);
    }
  }
});

test('sustained 808 and metal plateaus settle to neutral; quiet ambient variations stay still', () => {
  const dt = 1 / FPS;
  for (const [plateau, spread, ambient] of [[-24, 0.2, false], [-33, 1.4, false], [-88, 4, true]]) {
    const bridge = createReactorBridge({ structureEnabled: false });
    const state = { audio: {}, beat: {} };
    let peak = 0;
    for (let f = 0; f < 4 * FPS; f += 1) {
      const db = f < 30 ? (ambient ? -95 : -60) : plateau + spread * Math.sin(f * 1.5);
      const frame = signalFrame(f * dt, db);
      if (ambient) frame.rms = 0.00004;
      if (spread > 1 && !ambient) frame.spectrumDb.fill(-39, 6, 200);
      bridge.react(state, frame, f * dt, dt);
      peak = Math.max(peak, state.sources.thump);
      if (ambient || f >= 2.5 * FPS) {
        assert.ok(state.sources.subBass < 0.01);
        assert.deepEqual([state.sources.thump, state.zoom], [0, 1], `${plateau} dB at frame ${f}`);
      }
    }
    assert.equal(state.sources.subBass, 0);
    if (!ambient) assert.ok(peak > 0.7, `${plateau} dB onset: ${peak}`);
  }
});

test('corrupt sub-bass bins and zero-time frames clear stale motion without poisoning the next hit', () => {
  const dt = 1 / FPS;
  const bridge = createReactorBridge({ structureEnabled: false });
  const state = { audio: {}, beat: {} };
  const assertRest = () => assert.deepEqual([bridge.raw.subBass, state.sources.thump, state.zoom], [0, 0, 1]);
  bridge.react(state, signalFrame(0, -45), 0, dt);
  bridge.react(state, signalFrame(dt, -25), dt, dt);
  assert.ok(state.sources.thump > 0 && state.zoom > 1);
  bridge.react(state, signalFrame(dt, -25), dt, 0);
  assertRest();

  const mixed = signalFrame(2 * dt, -25);
  mixed.spectrumDb.set([NaN, -Infinity, Infinity], 2);
  bridge.react(state, mixed, 2 * dt, dt);
  assert.ok(state.sources.thump > 0 && Number.isFinite(state.zoom));
  const broken = signalFrame(3 * dt, -25);
  broken.spectrumDb.set([NaN, -Infinity, Infinity, NaN], 2);
  bridge.react(state, broken, 3 * dt, dt);
  assertRest();

  bridge.react(state, signalFrame(4 * dt, -45), 4 * dt, dt);
  bridge.react(state, signalFrame(5 * dt, -25), 5 * dt, dt);
  assert.ok(state.sources.thump > 0 && state.zoom > 1);
  bridge.react(state, { ...signalFrame(6 * dt, -25), running: false }, 6 * dt, dt);
  assertRest();
});
