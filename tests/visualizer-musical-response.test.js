import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { LOOP_MODES } from '../src/visualizer/loop.js';
import { FLASH_KINDS, createFlashLedger, createFlashLimiter } from '../src/visualizer/flash-limiter.js';
import { CLASSES } from './helpers/measured-mood-classes.js';
import { danceTrack, simulatedAnalyser } from './helpers/audio-sim.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import { FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, settle } from './helpers/visualizer-fakes.js';
import { createMoodTracker, createTempoReader, rhythmCharacter, TEMPO_MAX, TEMPO_MIN } from '../src/visualizer/mood.js';
import { createReactorBridge } from '../src/visualizer/reactor.js';
import { createStructureDetector } from '../src/visualizer/structure.js';
import { createShuffle, seededRandom } from '../src/visualizer/shuffle.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createOverlayShuffle } from '../src/visualizer/overlay-shuffle.js';
import { fxCatalog } from '../src/visualizer/fx-catalog.js';
import { FX_BUDGETS, FX_COST_BUDGET, FX_LINK_AMOUNT, createFxShuffle } from '../src/visualizer/fx-shuffle.js';
import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';

const catalog = fxCatalog(loadPostFx({}).PostFxLibrary);

// Synthetic analyser frames. The slow pair shares a 72 BPM accent. The
// fast pair shares a 144 BPM beat, with sixteenths on the grid or varying
// accents, broadband fills and +/-6% timing variation in the band.
function passage(pattern, bpm, onEvaluation, frames = 600) {
  const tracker = createMoodTracker();
  const db = new Float32Array(1024);
  const sound = { analysis: { active: true, spectrumDb: db, sampleRate: 48000, fftSize: 2048 }, levelDb: -20 };
  const random = seededRandom(123);
  let beatAt = 0;
  let nextBeat = 0;
  let accent = 0;
  const period = 60 / bpm;
  for (let frame = 0; frame < frames; frame += 1) {
    const kind = typeof pattern === 'function' ? pattern(frame) : pattern;
    const now = frame / 30;
    if (now >= nextBeat) {
      beatAt = now;
      accent = kind === 'band' ? 4 + random() * 19 : 27;
      if (kind === 'speech') nextBeat += 0.09 + random() * 0.42;
      else nextBeat += period * (kind === 'band' ? 0.94 + random() * 0.12 : 1);
    }
    const hit = accent * Math.exp(-(now - beatAt) / 0.08);
    const fill = kind === 'band' || kind === 'speech' ? random() * 14 : 0;
    let top = -83;
    if (kind === 'wall') top = -35;
    if (kind === 'grid') top = -68 + 16 * Math.exp(-(now % (period / 4)) / 0.02);
    if (kind === 'band') top = -40 + fill;
    db.fill(top);
    db.fill((kind === 'wall' ? -32 : -51) + (kind === 'pad' ? 0.6 : 1) * hit + fill, 1, 128);
    if (kind === 'speech') {
      // Irregular syllable envelopes in the voice band with noisy consonants.
      const voice = 28 * Math.exp(-(now - beatAt) / 0.09);
      db.fill(-78);
      db.fill(-62 + voice, 4, 125);
      db.fill(-75 + fill, 138, 510);
    } else if (kind === 'silence') {
      db.fill(-Infinity);
      sound.levelDb = -Infinity;
    }
    const previous = tracker.stats.evaluations;
    tracker.step(now, sound);
    if (tracker.stats.evaluations !== previous) onEvaluation?.(tracker);
  }
  return tracker;
}

test('slow backing can be mellow or wild, and two energetic fast beats can have different character', () => {
  assert.equal(passage('pad', 72).mood, 'calm');
  const wall = passage('wall', 72);
  assert.equal(wall.mood, 'energetic');
  assert.ok(wall.tempo.sure && Math.abs(wall.tempo.bpm - 72) < 2);
  const grid = passage('grid', 144);
  const band = passage('band', 144);
  for (const tracker of [grid, band]) {
    assert.ok(tracker.tempo.sure && Math.abs(tracker.tempo.bpm - 144) < 3);
    assert.equal(tracker.mood, 'energetic');
  }
  assert.ok(grid.reading.pulse > band.reading.pulse);
  assert.equal(grid.reading.rhythm, 'locked');
  assert.equal(band.reading.rhythm, 'organic');
  band.reset();
  assert.equal(band.reading.rhythm, 'neutral');
});

test('measured stream medians distinguish dance beats, rock and metal, and ambient music', () => {
  const measured = new Map(CLASSES.map(([name, , reading]) => [name, reading]));
  // The fixtures contain no tempo history. Use only the measured evidence.
  for (const [name, expected] of [
    ['hard techno', 'locked'], ['trance', 'locked'], ['deep house', 'locked'],
    ['metal', 'organic'], ['eclectic rock', 'organic'], ['ambient drone', 'neutral'],
    ['orchestral classical', 'neutral'],
  ]) assert.equal(rhythmCharacter(measured.get(name)), expected, name);
});

test('pulsing pads, irregular syllables and silence have neutral rhythm', () => {
  const pad = passage('pad', 72);
  assert.ok(pad.reading.pulse > 0.7 && pad.reading.onset >= 0.7);
  const speech = passage('speech', 120);
  assert.ok(speech.reading.onset >= 1.5 && !speech.tempo.sure);
  for (const tracker of [pad, speech, passage('silence', 120)]) {
    assert.equal(tracker.reading.rhythm, 'neutral', JSON.stringify(tracker.reading));
  }
});

test('rhythm changes only after three consecutive evaluations support it', () => {
  let shown = 'neutral';
  let candidate = 'neutral';
  let count = 0;
  const changes = [];
  const pattern = (frame) => Math.floor(frame / 480) % 2 ? 'band' : 'grid';
  passage(pattern, 144, (tracker) => {
    const next = rhythmCharacter(tracker.reading, tracker.tempo.sure);
    count = next === candidate ? count + 1 : 1;
    candidate = next;
    if (count >= 3 && shown !== next) {
      shown = next;
      changes.push(next);
    }
    assert.equal(tracker.reading.rhythm, shown);
  }, 1440);
  assert.deepEqual(changes, ['locked', 'organic', 'locked']);
});

test('scene, FX and overlay rolls all favour the matching rhythm at the same mood', () => {
  const random = seededRandom(81);
  const scenes = createShuffle({ scenes: ['tunnel', 'plasma'].map(sceneById), random });
  const fx = createFxShuffle({ catalog, random });
  const overlays = createOverlayShuffle({ random });
  const effects = new Set(['pixelate', 'wave']);
  const layers = new Set(['lasers', 'spotlights']);
  for (const rhythm of ['locked', 'organic', 'neutral']) {
    // A steady mood gives the two FX equal mood odds. These are independent
    // first picks, so bag history and no-repeat rules cannot mask the odds.
    const context = { rhythm, mood: 'steady', maxCount: 1 };
    const counts = [0, 0, 0];
    for (let n = 0; n < 1000; n += 1) {
      if (scenes.next(context) === 'tunnel') counts[0] += 1;
      if (fx.next({ ...context, allowed: effects }).ids[0] === 'pixelate') counts[1] += 1;
      if (overlays.next({ ...context, allowed: layers }).ids[0] === 'lasers') counts[2] += 1;
    }
    const expected = rhythm === 'neutral' ? 0.5 : (rhythm === 'locked' ? 1.9 / 2.9 : 1 / 2.9);
    for (const count of counts) assert.ok(Math.abs(count / 1000 - expected) < 0.06, rhythm + ' ' + counts);
  }
});

test('mood gives matching overlays 2.5 times the odds while manual and mood gates still apply', () => {
  const overlays = createOverlayShuffle({ random: seededRandom(9) });
  const allowed = new Set(['lasers', 'ripples', 'lightning']);
  for (const mood of ['calm', 'energetic']) {
    let ripples = 0;
    for (let n = 0; n < 1000; n += 1) {
      const id = overlays.next({ mood, allowed, maxCount: 1 }).ids[0];
      assert.ok(id === 'ripples' || id === 'lasers');
      if (id === 'ripples') ripples += 1;
    }
    const expected = mood === 'calm' ? 2.5 / 3.5 : 1 / 3.5;
    assert.ok(Math.abs(ripples / 1000 - expected) < 0.05);
  }
  assert.deepEqual(overlays.next({ mood: 'calm', allowed: new Set(['color_strobe']) }).ids, []);
});

test('mood changes FX density, strength and link amount within every intensity budget', () => {
  for (const [intensity, budget] of Object.entries(FX_BUDGETS)) {
    const totals = [];
    for (const mood of ['calm', 'steady', 'energetic']) {
      const shuffle = createFxShuffle({ catalog, random: seededRandom(360) });
      const allowed = new Set(['wave']);
      const sum = { count: 0, amplitude: 0, amount: 0 };
      for (let n = 0; n < 600; n += 1) {
        const combo = shuffle.next({ intensity, mood, costBudget: FX_COST_BUDGET.medium });
        shuffle.shown(combo);
        sum.count += combo.ids.length;
        assert.ok(combo.ids.length <= budget.count && combo.weight <= budget.weight + 1e-9);
        assert.ok(combo.links.length <= budget.links && combo.cost <= FX_COST_BUDGET.medium);
      }
      const single = createFxShuffle({ catalog, random: seededRandom(72) });
      const [lo, hi] = catalog.find((fx) => fx.id === 'wave').ranges.amplitude.strength;
      for (let n = 0; n < 100; n += 1) {
        const combo = single.next({ intensity, mood, allowed });
        const value = combo.fx[0].values.amplitude;
        const link = combo.links[0].amount;
        assert.ok(value >= lo && value <= lo + (hi - lo) * budget.strength);
        assert.ok(link >= FX_LINK_AMOUNT[0] * budget.amount && link <= FX_LINK_AMOUNT[1] * budget.amount);
        sum.amplitude += value;
        sum.amount += link;
      }
      totals.push(sum);
    }
    for (const key of ['count', 'amplitude', 'amount']) {
      assert.ok(totals[0][key] < totals[1][key] && totals[1][key] < totals[2][key], intensity + ' ' + key);
    }
  }
});

test('tempo pace eases on live, uncertain and idle frames before the speed and slew limits', () => {
  const bridge = createReactorBridge();
  const state = { audio: {}, beat: {} };
  const frame = {
    active: true, spectrum: new Uint8Array(1024), spectrumDb: new Float32Array(1024).fill(-Infinity),
    waveform: new Uint8Array(2048).fill(128), version: 1, fftSize: 2048, sampleRate: 48000,
  };
  let now = 0;
  let speed = 1;
  function run(bpm, seconds, source = frame) {
    for (let i = 0; i < seconds * 60; i += 1) {
      now += 1 / 60;
      bridge.react(state, source, now, 1 / 60, bpm);
      assert.ok(Math.abs(state.speed - speed) <= bridge.limiter.limits.maxSpeedSlew / 60 + 1e-9);
      assert.ok(state.speed <= bridge.limiter.speedCap);
      speed = state.speed;
    }
  }
  run(70, 2);
  assert.ok(speed > 0.78 && speed < 0.80);
  run(118, 4);
  assert.ok(Math.abs(speed - 1) < 0.01);
  run(180, 4);
  assert.ok(Math.abs(speed - 1.25) < 0.01);
  run(0, 2);
  assert.ok(speed > 1 && speed < 1.02);
  run(70, 4);
  run(180, 2, null);
  assert.ok(speed > 0.98 && speed < 1);
  bridge.setSpeedCap(1);
  run(180, 4);
  assert.equal(speed, 1);
  assert.ok(bridge.raw.speed > 1.2, 'the limiter received the combined speed');
});

function mountPlayingTab(analyser, getSourceKey, extraScenes = [], loopOptions = {}, {
  settings = {}, clock = createClockHarness(), random,
} = {}) {
  const motion = fakeMotion(false);
  let playing = true;
  const { doc, setVisible } = fakeDocWithElements({ width: 320, height: 200 });
  const signal = createAudioSignal({
    source: { isPlaying: () => playing, getAnalyser: () => analyser, getSourceKey }, doc, ...clock.io,
  });
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: motion.win, doc, signal, random, loopOptions: { ...clock.io, ...loopOptions }, flashLedger: createFlashLedger(),
    scenes: [sceneById('plasma'), { ...sceneById('tunnel'), maxSpeed: 1 }, ...extraScenes],
    getSettings: () => ({ visualizerNoticeSeen: true, visualizerScene: 'plasma', visualizerShuffle: false, ...settings }),
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
  });
  // Loading resolves on the event loop; compile polls use the simulated clock.
  async function until(done) {
    for (let n = 0; n < 100 && !done(); n += 1) {
      await settle(done, 5);
      clock.run(16);
    }
    assert.ok(done(), String(done));
  }
  function setPlaying(value) {
    playing = value;
    signal.refresh();
  }
  return { session, clock, setVisible, motion, setPlaying, until };
}

test('a station switch clears the tone during silence and the first audible frame sets the new tone', () => {
  const analyser = fakeAnalyser();
  let bin = 4;
  let rms = 0.05;
  analyser.getFloatFrequencyData = (db) => { db.fill(-Infinity); db[bin] = -30; };
  analyser.getFloatTimeDomainData = (wave) => wave.fill(rms);
  let station = 'bass';
  const { session, clock } = mountPlayingTab(analyser, () => station);
  try {
    clock.run(1000);
    const tone = session.tone.tone;
    assert.ok(tone.ready && tone.weight === 1 && tone.brightness === 0);
    station = 'treble';
    bin = 300;
    rms = 0;
    clock.run(500);
    assert.equal(tone.ready, false);
    const measured = session.tone.stats.measured;
    clock.run(2500);
    assert.equal(session.tone.stats.measured, measured);
    rms = 0.05;
    clock.run(100);
    assert.equal(tone, session.tone.tone);
    assert.ok(tone.ready && tone.weight === 0 && tone.brightness === 1 && tone.swell === 0);
  } finally {
    session.destroy();
  }
});

test('an outgoing scene slews down before the first draw of a slower scene', async () => {
  const { session, clock, until } = mountPlayingTab(fakeAnalyser());
  try {
    // Hold a worst-case kick surge through the change.
    session.bridge.reactor.getSpeed = () => 3;
    await until(() => session.switcher.current === 'plasma');
    clock.run(5000);
    assert.equal(session.switcher.current, 'plasma');
    assert.ok(session.bridge.limiter.out.speed > 2);
    const samples = [];
    const react = session.bridge.react;
    session.bridge.react = (state, frame, now, dt, bpm) => {
      react(state, frame, now, dt, bpm);
      samples.push({ now, speed: state.speed, id: session.switcher.current });
    };
    session.switcher.request('tunnel');
    await until(() => session.switcher.stats.held > 0);
    assert.equal(session.switcher.current, 'plasma');
    clock.run(4000);
    assert.equal(session.switcher.current, 'tunnel');
    assert.ok(samples[0].speed > 2 && samples.at(-1).id === 'tunnel');
    for (let i = 1; i < samples.length; i += 1) {
      const { now, speed, id } = samples[i];
      const previous = samples[i - 1];
      const most = session.bridge.limiter.limits.maxSpeedSlew * (now - previous.now);
      assert.ok(Math.abs(speed - previous.speed) <= most + 1e-8);
      if (id === 'tunnel') assert.equal(speed, 1);
    }
  } finally {
    session.destroy();
  }
});

for (const [mode, pending] of [
  [LOOP_MODES.still, false], [LOOP_MODES.still, true], [LOOP_MODES.rest, false], [LOOP_MODES.off, false],
]) {
  test(`Aurora respects its speed cap on every draw after a ${pending ? 'pending ' : ''}switch in ${mode} mode`, async () => {
    const aurora = sceneById('aurora');
    const analyser = fakeAnalyser({ level: 245, db: -18 });
    const { session, clock, until, motion, setPlaying } = mountPlayingTab(analyser, undefined, [aurora], { idleSeconds: 0 });
    const { bridge, switcher, renderer, loop } = session;
    // A loud kick every 375 ms (160 BPM).
    analyser.getFloatFrequencyData = (db) => db.fill(-25).fill(clock.now % 375 < 100 ? -5 : -50, 1, 9);
    analyser.getFloatTimeDomainData = (wave) => wave.fill(clock.now % 375 < 100 ? 0.8 : 0.3);
    try {
      await until(() => switcher.current === 'plasma');
      for (let elapsed = 0; elapsed < 20000 && bridge.limiter.out.speed <= 1.8; elapsed += 50) clock.run(50);
      assert.ok(bridge.limiter.out.speed > 1.8, `Plasma reached ${bridge.limiter.out.speed}x`);
      if (pending) {
        switcher.request('aurora');
        await until(() => switcher.stats.held > 0);
        assert.equal(switcher.current, 'plasma');
      }
      const samples = [];
      const draw = renderer.draw;
      renderer.draw = (state, target) => {
        if (switcher.current === 'aurora') samples.push({ at: clock.now, speed: state.speed, live: state.live });
        return draw(state, target);
      };
      if (mode === LOOP_MODES.still) {
        const flashes = bridge.limiter.inWindow;
        motion.set(true);
        assert.equal(bridge.limiter.out.speed, 1);
        assert.ok(bridge.limiter.inWindow >= flashes);
      }
      if (mode === LOOP_MODES.off) loop.stop();
      if (mode === LOOP_MODES.rest) {
        setPlaying(false);
        await until(() => loop.mode === LOOP_MODES.rest);
      }
      assert.equal(loop.mode, mode);
      if (!pending) switcher.request('aurora');
      await until(() => switcher.current === 'aurora');
      const resumed = clock.now;
      if (mode === LOOP_MODES.still) motion.set(false);
      if (mode === LOOP_MODES.off) loop.start();
      if (mode === LOOP_MODES.rest) setPlaying(true);
      clock.run(750);
      assert.equal(loop.mode, LOOP_MODES.live);
      assert.ok(samples.some(({ at, live }) => live && at > resumed + 500));
      assert.equal(aurora.maxSpeed, 1.5);
      for (const { at, speed } of samples) assert.ok(speed <= aurora.maxSpeed, `Aurora drew at ${speed}x at ${at} ms`);
    } finally {
      session.destroy();
    }
  });
}

test('pausing audio, stopping the visualizer, or reducing motion clears an active punch', async () => {
  const analyser = fakeAnalyser();
  let subDb = -45;
  analyser.getFloatFrequencyData = (db) => { db.fill(-95); db[3] = subDb; };
  const { session, clock, motion, setPlaying, until } = mountPlayingTab(analyser);
  const { loop, bridge } = session;
  const assertRest = () => {
    assert.equal(loop.state.zoom, 1);
    assert.equal(bridge.limiter.out.zoom, 1);
    assert.equal(bridge.limiter.out.thump, 0);
    assert.equal(bridge.subBass.value, 0);
  };
  function punch() {
    subDb = -45;
    clock.run(500);
    subDb = -25;
    clock.run(70);
    assert.ok(loop.state.zoom > 1 && bridge.limiter.out.thump > 0);
  }
  try {
    await until(() => session.switcher.current === 'plasma');
    punch();
    setPlaying(false);
    assertRest();
    setPlaying(true);
    punch();
    loop.stop();
    assertRest();
    loop.start();
    punch();
    const flashes = bridge.limiter.inWindow;
    motion.set(true);
    assertRest();
    assert.equal(bridge.limiter.inWindow, flashes);
  } finally {
    session.destroy();
  }
});

test('entering reduced motion keeps a full flash ledger and stops Shockwave firings', async () => {
  const clock = createClockHarness();
  const analyser = simulatedAnalyser({ track: danceTrack({ bpm: 175, busy: true }), clock: clock.io.clock });
  const stars = sceneById('islamic_stars');
  const { session, motion, until } = mountPlayingTab(analyser, undefined, [stars], {}, {
    settings: {
      visualizerScene: stars.id, visualizerFx: true, visualizerFxShuffle: false,
      visualizerFxSet: ['shockwave'], visualizerFps: 60,
    },
    clock, random: seededRandom(5),
  });
  const { limiter } = session.bridge;
  try {
    await until(() => session.switcher.current === stars.id && limiter.triggersOn);
    // Spend the trigger slot and let the music fill the rest of the window.
    // When it does follows the musical clock (its beats and wraps), so wait
    // for it rather than for a fixed moment. The slot is spent again once
    // the old charge has left the window. With the trigger share kept free,
    // the envelopes and the clock fill at most two, so a full window always
    // holds the trigger charge.
    clock.run(6000 - clock.now);
    for (let step = 0; step < 3000 && limiter.inWindow < 3; step += 1) {
      if (limiter.ledger.count(FLASH_KINDS.trigger) === 0) assert.equal(limiter.charge(), true);
      clock.run(5);
    }
    assert.equal(session.loop.mode, LOOP_MODES.live);
    assert.equal(limiter.inWindow, 3);
    const { triggers, triggersRefused } = session.fx.chain.stats;
    motion.set(true);
    assert.equal(session.loop.mode, LOOP_MODES.still);
    assert.equal(limiter.inWindow, 3);
    assert.equal(limiter.ledger.total, 3);
    assert.equal(session.fx.chain.stats.triggers, triggers, 'the still draw cannot fire Shockwave');
    assert.equal(session.fx.chain.stats.triggersRefused, triggersRefused, 'the still draw skips trigger admission');
    assert.equal(limiter.charge(), false);
    assert.equal(limiter.ledger.total, 3);
  } finally {
    session.destroy();
  }
});

test('zero active time clears the punch, ages the flash ledger, and holds speed', () => {
  const limiter = createFlashLimiter();
  limiter.step(0, {});
  limiter.step(0.1, { kick: 1, speed: 3 }, 0.1);
  const { zoom, speed } = limiter.out;
  assert.ok(zoom > 1 && speed > 1 && limiter.inWindow > 0);
  limiter.step(10, {}, 0);
  assert.equal(limiter.inWindow, 0);
  assert.equal(limiter.out.zoom, 1);
  assert.equal(limiter.out.thump, 0);
  assert.equal(limiter.out.speed, speed);
  limiter.step(10.2, {}, 0.01);
  assert.equal(limiter.out.zoom, 1);
  assert.ok(Math.abs(speed - limiter.out.speed - limiter.limits.maxSpeedSlew * 0.01) < 1e-9);
});

test('a hidden lower-cap request waits for active frames and the first resumed frame spends zero slew', async () => {
  const { session, clock, setVisible, until } = mountPlayingTab(fakeAnalyser());
  try {
    const { bridge, switcher } = session;
    bridge.reactor.getSpeed = () => 3;
    await until(() => switcher.current === 'plasma');
    clock.run(5000);
    const before = bridge.limiter.out.speed;
    assert.ok(before > 2);
    setVisible(false);
    switcher.request('tunnel');
    await until(() => switcher.stats.held > 0);
    clock.run(20000);
    assert.equal(switcher.current, 'plasma');
    assert.equal(bridge.limiter.out.speed, before);
    const samples = [];
    const react = bridge.react;
    bridge.react = (state, frame, now, dt, bpm) => {
      react(state, frame, now, dt, bpm);
      samples.push([dt, state.speed, switcher.current]);
    };
    setVisible(true);
    clock.run(5000);
    assert.deepEqual(samples[0], [0, before, 'plasma']);
    let last = before;
    for (const [dt, speed, id] of samples) {
      assert.ok(Math.abs(speed - last) <= bridge.limiter.limits.maxSpeedSlew * dt + 1e-9);
      if (id === 'tunnel') assert.equal(speed, 1);
      last = speed;
    }
    assert.equal(switcher.current, 'tunnel');
  } finally {
    session.destroy();
  }
});

test('superseding a held lower-cap request restores the installed cap while the replacement loads', async () => {
  const scene = sceneById('aurora');
  let finishLoad;
  const loading = new Promise((resolve) => { finishLoad = resolve; });
  const { session, clock, until } = mountPlayingTab(fakeAnalyser(), undefined, [{ ...scene, load: () => loading }]);
  try {
    const { switcher, bridge } = session;
    const limiter = bridge.limiter;
    bridge.reactor.getSpeed = () => 3;
    await until(() => switcher.current === 'plasma');
    clock.run(5000);
    const originalCap = limiter.speedCap;
    switcher.request('tunnel');
    await until(() => limiter.speedCap === 1);
    clock.run(500);
    const slowed = limiter.out.speed;
    switcher.request('aurora');
    assert.equal(limiter.speedCap, originalCap);
    clock.run(3000);
    assert.equal(switcher.current, 'plasma');
    assert.ok(limiter.out.speed > slowed);
    finishLoad(await scene.load());
    await until(() => limiter.speedCap === scene.maxSpeed);
    clock.run(5000);
    assert.equal(switcher.current, 'aurora');
  } finally {
    session.destroy();
  }
});

test('weak harmonics never move trusted tempo, and strong harmonics stay in range', () => {
  for (const [start, harmonic, shift] of [[180, 0.5, 1.059], [70, 2, 0.941]]) {
    const tempo = createTempoReader();
    const feed = (bpm, pulse) => tempo.update({ bpm, pulse }, 2);
    for (let i = 0; i < 8; i += 1) feed(start, 0.8);
    for (let i = 0; i < 150; i += 1) {
      feed(tempo.bpm * harmonic * shift, 0.13);
      assert.equal(tempo.bpm, start);
      assert.equal(tempo.sure, i < 2, 'only two weak windows bridge a fill');
    }
    for (let i = 0; i < 150; i += 1) {
      feed(tempo.bpm * harmonic * shift, 0.8);
      assert.ok(tempo.bpm >= TEMPO_MIN && tempo.bpm <= TEMPO_MAX);
    }
    assert.ok(Math.abs(tempo.bpm - (shift > 1 ? TEMPO_MAX : TEMPO_MIN)) < 0.01);
  }
});

test('one frame or a quarter-beat fill after a build cannot confirm a drop', () => {
  for (const spike of [(beat) => beat === 0, (beat) => beat === 0.3, (beat) => beat <= 0.25]) {
    const detector = createStructureDetector();
    for (let frame = 0; frame < 5 * 120; frame += 1) {
      const bar = Math.floor(frame / 120);
      const inBar = (frame % 120) / 30;
      const db = bar < 4 ? -30 + 2 * bar : (spike(inBar) ? 0 : -24);
      assert.equal(detector.step(frame / 30, db), null);
    }
    assert.equal(detector.stats.builds, 1);
  }
});

test('a build and drop keep their bar clock through a live tempo shift and weaker drum fills', () => {
  for (const ratio of [0.94, 1.06]) {
    const tempo = createTempoReader();
    for (let i = 0; i < 8; i += 1) tempo.update({ bpm: 150, pulse: 0.8 }, 2);
    const detector = createStructureDetector();
    const levels = [-18, -18, -16, -14, -12, -10, -8, -6, -2, -2];
    let beats = 0;
    let drops = 0;
    for (let frame = 0; beats < 4 * levels.length; frame += 1) {
      if (frame % 15 === 0) {
        const before = tempo.bpm;
        const shifted = beats >= 12;
        const fill = shifted && frame % 60 === 0;
        tempo.update({ bpm: shifted ? 150 * ratio : 150, pulse: fill ? 0.13 : 0.8 }, 2);
        assert.ok(tempo.sure);
        if (fill) assert.equal(tempo.bpm, before);
        else if (shifted && before === 150) assert.notEqual(tempo.bpm, before);
      }
      if (detector.step(tempo.sure ? beats : NaN, levels[Math.floor(beats / 4)]) === 'drop') drops += 1;
      beats += tempo.bpm / (60 * 30);
    }
    assert.equal(detector.stats.builds, 1);
    assert.equal(drops, 1);
    tempo.update({ bpm: 150, pulse: 0.08 }, 2);
    assert.equal(tempo.sure, false);
  }
});
