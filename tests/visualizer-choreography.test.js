import test from 'node:test';
import assert from 'node:assert/strict';
import { createChoreography, choreoDriftScale, choreoStrength } from '../src/visualizer/choreography.js';
import { createShuffle, createShuffleTimer, seededRandom } from '../src/visualizer/shuffle.js';
import { createFxShuffle } from '../src/visualizer/fx-shuffle.js';
import { createOverlayShuffle } from '../src/visualizer/overlay-shuffle.js';
import { createDriftClock } from '../src/visualizer/drift.js';
import { COLOUR_TRAVEL_SPAN, createColourTravel } from '../src/visualizer/colour-travel.js';
import { WARP_DROP_MS, createTransition } from '../src/visualizer/transition.js';
import { createFxChain } from '../src/visualizer/fx-chain.js';
import { WARP_AMOUNT, WARP_FEATHER, WARP_LAYER_MIX, WARP_SWIRL } from '../src/visualizer/warp-dissolve.js';
import { debugText, mountVisualizer } from '../src/visualizer/index.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import { fakeMusic } from './helpers/fake-music.js';
import { FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, settle } from './helpers/visualizer-fakes.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';

function listening(overrides = {}) {
  return {
    nowSec: 20, music: fakeMusic(), structureEvent: null, shuffleOn: true, reducedMotion: false,
    canSwitch: true, stagedReady: true, hasRoom: true, timerDue: false, dwell: 20, minDwell: 20,
    ...overrides,
  };
}

test('build and breakdown pre-stage on entry, defer while armed and cool down across entries', () => {
  const choreo = createChoreography();
  const input = listening({ music: fakeMusic('build') });
  const plan = choreo.planStep(input);
  assert.equal(plan.prestageIntent, 'drop');
  assert.equal(plan.deferRegular, true);
  assert.equal(plan.action, null);
  assert.equal(choreo.planStep(input), plan);
  assert.equal(plan.prestageIntent, null);
  input.music = fakeMusic('breakdown');
  input.nowSec += 4;
  choreo.planStep(input);
  assert.equal(plan.deferRegular, true);
  assert.equal(plan.breakdownFx, true);
  assert.equal(plan.prestageIntent, null);
  assert.equal(choreo.planStep(input).breakdownFx, false);
  input.nowSec += 4;
  input.music = fakeMusic('build');
  assert.equal(choreo.planStep(input).prestageIntent, 'drop');
  input.music = { beats: 0, confidence: 0 };
  assert.equal(choreo.planStep(input).deferRegular, false);
  choreo.reset();
  input.canSwitch = false;
  input.music = fakeMusic('build');
  assert.equal(choreo.planStep(input).prestageIntent, null);
});

test('a drop waits up to 0.6 seconds for a charge and fires once through the slow path on expiry', () => {
  for (const opens of [true, false]) {
    const choreo = createChoreography();
    const input = listening({ hasRoom: false, structureEvent: 'drop' });
    const plan = choreo.planStep(input);
    assert.equal(plan.waitingDrop, true);
    input.structureEvent = null;
    input.nowSec = 20.59;
    assert.equal(choreo.planStep(input).action, null);
    input.hasRoom = opens;
    input.nowSec = opens ? 20.595 : 20.6;
    choreo.planStep(input);
    assert.equal(plan.action, 'drop');
    assert.equal(plan.style, 'drop');
    assert.equal(plan.charged, opens);
    assert.equal(plan.allowUncharged, !opens);
    assert.ok(plan.rerollFx && plan.rerollOverlay && plan.nudgeColour);
    assert.equal(choreo.planStep(input).action, null);
  }
});

test('a drop survives preload and a busy transition, with a bounded slow fallback', () => {
  const { planStep } = createChoreography();
  const input = listening({ stagedReady: false, canSwitch: false, structureEvent: 'drop', dropTarget: 'waves' });
  assert.equal(planStep(input).waitingDrop, true);
  Object.assign(input, { structureEvent: null, stagedReady: true, nowSec: 20.7 });
  assert.equal(planStep(input).waitingDrop, true);
  input.canSwitch = true;
  let plan = planStep(input);
  assert.equal(plan.action, 'drop');
  assert.equal(plan.charged, false);
  assert.equal(plan.allowUncharged, true);
  assert.equal(planStep(input).action, null);

  Object.assign(input, { structureEvent: 'drop', canSwitch: false, nowSec: 30 });
  assert.equal(planStep(input).waitingDrop, true);
  Object.assign(input, { structureEvent: null, canSwitch: true, nowSec: 30.25, dropTarget: 'tunnel' });
  assert.equal(planStep(input).action, null);
  Object.assign(input, { structureEvent: 'drop', canSwitch: false, nowSec: 40 });
  assert.equal(planStep(input).waitingDrop, true);
  Object.assign(input, { structureEvent: null, canSwitch: true, nowSec: 46 });
  plan = planStep(input);
  assert.equal(plan.action, null);
  assert.equal(plan.waitingDrop, false);
});

test('drop and section dwell, motion controls and a simultaneous 16-bar phrase accent', () => {
  const { planStep } = createChoreography();
  const input = listening({ structureEvent: 'drop', dwell: 9.99 });
  assert.equal(planStep(input).action, null);
  input.dwell = 10;
  input.music = fakeMusic('phrase');
  const plan = planStep(input);
  assert.equal(plan.action, 'drop');
  assert.ok(plan.flipColour && plan.charged);
  input.structureEvent = 'section';
  input.dwell = 15.99;
  assert.equal(planStep(input).action, 'fx-overlay');
  assert.equal(plan.flipColour, false);
  input.dwell = 16;
  assert.equal(planStep(input).action, 'scene');
  assert.equal(plan.intent, 'section');
  input.reducedMotion = true;
  assert.equal(planStep(input).action, null);
  input.reducedMotion = false;
  input.shuffleOn = false;
  assert.equal(planStep(input).action, null);
});

test('deferred timers count elapsed sound through the safety ceiling and respect manual holds', () => {
  const timer = createShuffleTimer({ bars: 4, minDwell: 2, maxDwell: 24 });
  timer.defer(true);
  for (let now = 0; now < 24; now += 0.5) assert.equal(timer.step(now, now * 2, 0), false);
  assert.ok(timer.step(24, 48, 0));
  timer.restart({ hold: true });
  timer.defer(false);
  for (let now = 0; now <= 4; now += 0.5) timer.step(now, now * 2, 0);
  assert.equal(timer.bringForward({ minDwell: 1 }), false);
  const legacy = createShuffleTimer({ bars: 32 });
  for (let now = 0; now <= 10; now += 0.5) legacy.step(now, now * 2, 0);
  assert.equal(legacy.bringForward(), false);
  assert.equal(legacy.bringForward({ minDwell: 10 }), true);
});

function firstDue(phaseConfidence, phraseConfidence, leadS = 0) {
  const timer = createShuffleTimer({ bars: 8, minDwell: 0, leadS });
  const music = fakeMusic('groove', { phaseConfidence, phraseConfidence });
  // Listening starts on phrase bar 3. The next 8-bar boundary is 6 bars away.
  for (let t = 0; t <= 25; t += 0.125) {
    const beats = 8 + 2 * t;
    music.bar = Math.floor(beats / 4);
    music.beatInBar = Math.floor(beats) % 4 + 1;
    music.barInPhrase = music.bar % 16 + 1;
    music.nextPhraseIn = (16 - beats % 16) / 2;
    const due = phaseConfidence === undefined
      ? timer.step(t, beats, 1) : timer.step(t, beats, 1, music);
    if (due) return t;
  }
  assert.fail('timer did not fire');
}

test('phrase clocks snap on Beat 1, optionally pre-roll, and legacy clocks keep their exact interval', () => {
  assert.equal(firstDue(undefined), 16);
  assert.equal(firstDue(0.34, 1), 16);
  assert.equal(firstDue(0.35, 0.5), 12);
  assert.equal(firstDue(0.9, 0.49), 12);
  assert.equal(firstDue(0.9, 1, 0.5), 11.5);
  const timer = createShuffleTimer({ bars: 8, minDwell: 0 });
  const midBar = fakeMusic('groove', { barInPhrase: 9, beatInBar: 3 });
  timer.step(0, 0, 1, midBar);
  assert.equal(timer.step(0.5, 32, 1, midBar), false);
  // 2-bar timer snaps on 2-bar phrase boundaries (barInPhrase 1, 3, 5, ...) with 3 s dwell floor.
  const twoBar = createShuffleTimer({ bars: 2 });
  const music2 = fakeMusic('groove', { phaseConfidence: 0.9, phraseConfidence: 0.9, bpm: 120 });
  let due2 = null;
  for (let t = 0; t <= 12; t += 0.125) {
    const beats = 2 * t;
    music2.bar = Math.floor(beats / 4);
    music2.beatInBar = Math.floor(beats) % 4 + 1;
    music2.barInPhrase = music2.bar % 16 + 1;
    music2.nextBarIn = (4 - beats % 4) / 2;
    if (twoBar.step(t, beats, 1, music2)) { due2 = t; break; }
  }
  assert.equal(due2, 4, '2-bar aligned timer fires on the 2-bar boundary at 4 s');
});

test('a deferred phrase boundary stays available, and a due timer keeps counting dwell', () => {
  const timer = createShuffleTimer({ bars: 8, minDwell: 0 });
  const music = fakeMusic('groove', { bar: 0, phraseConfidence: 1, phraseConfidence8: 0.1 });
  assert.equal(timer.step(0, 0, 1, music), false);
  timer.defer(true);
  Object.assign(music, { bar: 8, barInPhrase: 9 });
  assert.equal(timer.step(0.25, 32, 1, music), false);
  timer.defer(false);
  assert.equal(timer.step(0.5, 32.5, 1, music), true);
  timer.defer(true);
  assert.equal(timer.step(0.75, 33, 1, music), false);
  assert.equal(timer.dwell, 0.75);
  timer.defer(false);
  assert.equal(timer.step(1, 33.5, 1, music), true);
  assert.equal(timer.dwell, 1);
});

test('drop scene weighting ignores the old mood and favors both hue and category contrast', () => {
  const scene = (id, category, hue, mood) => ({ id, category, hue, mood, cost: 'light' });
  const scenes = [scene('old', 'a', 'red', 'calm'), scene('same', 'a', 'red', 'calm'),
    scene('new', 'b', 'blue', 'lively')];
  // The category bag has two A entries and one B. Drop weights are 0.5 and 9.
  for (const mood of ['calm', 'energetic']) {
    for (const [roll, expected] of [[0.052, 'same'], [0.053, 'new']]) {
      const shuffle = createShuffle({ scenes, random: () => roll });
      assert.equal(shuffle.next({ current: 'old', mood, intent: 'drop' }), expected);
    }
  }
});

test('drop FX use energetic count, tags and strength even over a calm reading', () => {
  const catalog = ['calm', 'lively', 'lively'].map((tag, i) => ({
    id: String(i), tags: [tag], cost: 'light', weight: 0.2, groups: [], links: {},
    ranges: { size: { strength: [0, 1] } }, def: { params: { size: { default: 0 } } },
  }));
  const roll = (mood, intent) => {
    const shuffle = createFxShuffle({ catalog, random: seededRandom(17) });
    return Array.from({ length: 24 }, () => {
      const combo = shuffle.next({ mood, intent, intensity: 'strong' });
      shuffle.shown(combo);
      return combo;
    });
  };
  const drop = roll('calm', 'drop');
  assert.deepEqual(drop, roll('energetic', null));
  assert.notDeepEqual(drop, roll('calm', null));
});

test('drop overlays prefer lively tags, and a drop admits the energetic Color Strobe over any mood', () => {
  const pick = (allowed, mood, intent) => createOverlayShuffle({ random: () => 0.5 })
    .next({ maxCount: 1, allowed: new Set(allowed), mood, intent }).ids;
  for (const mood of ['calm', 'steady']) assert.deepEqual(pick(['color_strobe'], mood, 'drop'), ['color_strobe']);
  for (const mood of ['calm', 'steady']) assert.deepEqual(pick(['color_strobe'], mood, null), []);
  assert.deepEqual(pick(['color_strobe'], 'energetic', 'drop'), ['color_strobe']);
  const options = ['lasers', 'plexus'];
  assert.deepEqual(pick(options, 'calm', 'drop'), ['lasers']);
  assert.deepEqual(pick(options, 'calm', null), ['plexus']);
});

test('drop warp scales only its motion uniforms and takes 700 ms charged or 2500 ms uncharged', () => {
  const gl = new FakeGL();
  gl.copyTexImage2D = () => {};
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const h = createClockHarness();
  let charged = true;
  const transition = createTransition({
    canvas: { style: {} }, fade: {}, ...h.io, enabled: () => true, brightness: () => 1,
    drawOld: () => true, charge: () => charged, debug: true, frameMs: () => 1000 / 15,
    warp: { capture: (draw, scale) => chain.captureWarp(8, 8, draw, scale), release: () => chain.endWarp() },
  });
  try {
    for (const [style, room, duration, scale] of [
      ['drop', true, WARP_DROP_MS, 1.6], ['drop', false, 2500, 1.6], ['normal', true, 1000, 1],
    ]) {
      charged = room;
      assert.equal(transition.begin({ dissolve: true, style }), 0);
      assert.equal(transition.duration, duration);
      assert.equal(transition.phase, 'warping');
      assert.ok(chain.drawFrozenWarp());
      assert.equal(gl.uniforms.get('u_swirl')[0], WARP_SWIRL * scale);
      assert.equal(gl.uniforms.get('u_amount')[0], WARP_AMOUNT * scale);
      assert.equal(gl.uniforms.get('u_layer_mix')[0], WARP_LAYER_MIX);
      assert.equal(gl.uniforms.get('u_feather')[0], WARP_FEATHER);
      transition.finishNow();
    }
    assert.equal(WARP_DROP_MS, 700);
    charged = true;
    transition.begin({ dissolve: true, style: 'drop' });
    transition.presentWarp(0, h.now);
    for (let frame = 0; frame < 20; frame += 1) {
      h.run(1000 / 15);
      const progress = transition.nextWarpProgress(h.now);
      assert.ok(progress - transition.warpProgress <= 0.05 + 1e-9);
      transition.presentWarp(progress, h.now);
    }
    assert.equal(transition.phase, 'idle');
    assert.ok(Math.abs(transition.dissolveStats.last.expectedMs - 4000 / 3) < 1e-9);
    assert.ok(Math.abs(transition.dissolveStats.last.durationMs - 4000 / 3) < 1e-9);
  } finally {
    transition.finishNow();
    chain.destroy();
  }
});

test('drift sync eases a phase lead away within 10 percent and the measured ceiling', () => {
  const clock = createDriftClock();
  clock.step(1, 120);
  const before = clock.bars;
  const music = fakeMusic();
  clock.sync(music);
  assert.equal(clock.bars, before);
  clock.step(1, 120);
  assert.ok(clock.pace < 0.5 && clock.pace >= 0.45);
  for (let i = 0; i < 200; i++) {
    music.bar = i;
    clock.sync(music);
    clock.step(1, 240);
    assert.ok(clock.pace <= 150 / 240);
  }
  clock.sync(null);
  clock.step(60, 240);
  assert.equal(clock.pace, 150 / 240);
  const behind = createDriftClock();
  behind.step(1, 180);
  behind.sync(fakeMusic('groove', { bpm: 180, beatInBar: 4, beatPhase: 0.12 }));
  behind.step(0.1, 180);
  assert.equal(behind.pace, 150 / 240, 'a small lag in capped bars does not slow drift');
  assert.equal(behind.step(Infinity, 180), behind.bars);
  assert.equal(choreoDriftScale(1.5, fakeMusic('drop'), 1.6), 1.6);
  assert.equal(choreoDriftScale(1, fakeMusic('breakdown'), 1.6), 0.7);
  assert.equal(choreoStrength(1, fakeMusic('breakdown')), 0.85);
  assert.equal(choreoStrength(1.2, fakeMusic('drop')), 1.22);
  assert.equal(choreoStrength(0.5, null), 0.72);
});

test('colour nudges span exactly two playing bars across wraps and reverse on phrase accents', () => {
  const clock = createColourTravel();
  const angle = (bars) => COLOUR_TRAVEL_SPAN * Math.sin(2 * Math.PI * bars / 64);
  clock.step(31);
  clock.nudge();
  assert.equal(clock.step(0), angle(4));
  assert.equal(clock.step(1, false), angle(4));
  assert.equal(clock.step(2.5), angle(8.5));
  clock.flipDirection();
  assert.equal(clock.step(3.5), angle(7.5));
  clock.nudge();
  clock.resetCues();
  assert.equal(clock.angle, angle(7.5));
  assert.equal(clock.step(4.5), angle(8.5));
  clock.reset();
  clock.step(0);
  assert.equal(clock.step(1), angle(1));
});

test('debug text adds only telemetry present in the bridge snapshot', () => {
  const snap = { active: true, held: 0 };
  const legacy = debugText(snap);
  assert.equal(debugText({ ...snap, beatInBar: 3 }), legacy);
  const music = fakeMusic('build', { beatInBar: 3, barInPhrase: 7, dropCount: 2, sectionCount: 5 });
  assert.match(debugText({ ...snap, ...music }), /3\/4 - bar 7\/16 \(82%\).*build t0\.62.*drops 2 sect 5$/);
});

test('a legacy music reading works with structure disabled, a tap reset and a new item', async () => {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 320, height: 200 });
  let analyser = fakeAnalyser();
  let item = 0;
  const signal = createAudioSignal({
    source: { isPlaying: () => true, getAnalyser: () => analyser, getSourceKey: () => item }, doc, ...h.io,
  });
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: { ...fakeMotion(false).win, localStorage: { getItem: () => 'noStructure' } },
    doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById),
    getSettings: () => ({ visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerShuffle: true }),
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
  });
  try {
    const legacy = { live: true, beats: 0, bpm: 120, confidence: 1 };
    assert.equal(session.structure, null);
    assert.equal(session.bridge.structure, null);
    const attributes = ['data-bar', 'data-section', 'data-tension', 'data-drops'];
    for (const name of attributes) assert.equal(session.controls.moodLine.getAttribute(name), null);
    session.bridge.music = () => legacy;
    for (let i = 0; i < 30 && !session.switcher.staged('waves'); i++) {
      h.run(100);
      await settle(() => session.switcher.staged('waves'), 15);
    }
    assert.ok(session.switcher.staged('waves'));
    for (const name of attributes) assert.equal(session.controls.moodLine.getAttribute(name), null);
    const resets = [];
    session.bridge.resetMusic = ({ hard }) => resets.push(hard);
    analyser = fakeAnalyser();
    h.run(100);
    item += 1;
    h.run(100);
    assert.deepEqual(resets, [false, true]);
  } finally {
    session.destroy();
  }
});

test('a favourites-only drop installs the FX and overlays from the same star', async () => {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 320, height: 200 });
  const analyser = fakeAnalyser({ level: 80, db: -55 });
  const signal = createAudioSignal({
    source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io,
  });
  const gl = new FakeGL();
  gl.copyTexImage2D = () => {};
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(91),
    getSettings: () => ({
      visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerShuffle: true,
      visualizerShufflePool: 'favourites',
      visualizerFavourites: ['living_sun', 'waves|bloom/petals', 'waves|glitch/ribbons'],
      visualizerFx: true, visualizerFxShuffle: true, visualizerFxTiming: 16,
      visualizerOverlays: true, visualizerOverlayShuffle: true,
    }),
    createContext: () => ({ gl, mode: 'webgl2' }),
  });
  try {
    const music = fakeMusic();
    session.bridge.music = () => music;
    const ready = () => session.switcher.staged('waves') && session.fx.shuffle && !session.transition.busy;
    for (let i = 0; i < 80 && !ready(); i += 1) {
      h.run(100);
      await settle(ready, 15);
    }
    assert.ok(ready());
    h.run(11000);
    const counts = [session.fx.shuffle.stats.rolls, session.overlays.shuffle.stats.rolls];
    let event = 'drop';
    session.structure.step = () => {
      const emitted = event;
      event = null;
      return emitted;
    };
    h.run(100);
    assert.equal(session.switcher.current, 'waves');
    const fx = session.fx.combo?.ids.join('+');
    const overlay = session.overlays.combo?.ids.join('+');
    assert.ok(['bloom/petals', 'glitch/ribbons'].includes(`${fx}/${overlay}`), `${fx}/${overlay}`);
    assert.deepEqual([session.fx.shuffle.stats.rolls, session.overlays.shuffle.stats.rolls], counts);
  } finally {
    session.destroy();
  }
});

test('live choreography shares charges across layers and delivers a latched drop with a full ledger', async () => {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 320, height: 200 });
  const analyser = fakeAnalyser({ level: 80, db: -55 });
  const signal = createAudioSignal({
    source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io,
  });
  const gl = new FakeGL();
  gl.copyTexImage2D = () => {};
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(91),
    getSettings: () => ({
      visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerShuffle: true,
      visualizerFx: true, visualizerFxTiming: 16, visualizerOverlays: true, visualizerFps: 60,
    }),
    createContext: () => ({ gl, mode: 'webgl2' }),
  });
  try {
    const music = fakeMusic();
    session.bridge.music = () => music;
    const ready = () => session.switcher.staged('waves') && session.fx.shuffle && !session.transition.busy;
    for (let i = 0; i < 80 && !ready(); i++) {
      h.run(100);
      await settle(ready, 15);
    }
    assert.ok(ready());
    Object.assign(music, fakeMusic('build'));
    const picks = session.shuffle.stats.picks;
    h.run(11000);
    assert.equal(session.shuffle.stats.picks, picks + 1);
    assert.equal(session.shuffleTimer.due, false);
    assert.equal(session.switcher.current, 'living_sun');
    assert.equal(session.controls.moodLine.getAttribute('data-section'), 'build');
    const charges = session.bridge.limiter.stats.transitions;
    const fxRolls = session.fx.shuffle.stats.rolls;
    const overlayRolls = session.overlays.shuffle.stats.rolls;
    Object.assign(music, fakeMusic('drop'));
    let event = 'drop';
    session.structure.step = () => {
      const emitted = event;
      event = null;
      return emitted;
    };
    h.run(100);
    assert.equal(session.switcher.current, 'waves');
    assert.equal(session.transition.duration, 700);
    assert.equal(session.fx.shuffle.stats.rolls, fxRolls + 1);
    assert.equal(session.overlays.shuffle.stats.rolls, overlayRolls + 1);
    assert.equal(session.bridge.limiter.stats.transitions, charges + 1);
    assert.ok(session.fx.timer.dwell < 0.1);
    assert.equal(gl.uniforms.get('u_swirl')[0], WARP_SWIRL * 1.6);

    h.run(2000);
    const afterDrop = session.bridge.limiter.stats.transitions;
    Object.assign(music, fakeMusic('section'));
    event = 'section';
    h.run(2000);
    assert.equal(session.switcher.current, 'waves');
    assert.equal(session.fx.shuffle.stats.rolls, fxRolls + 2);
    assert.equal(session.overlays.shuffle.stats.rolls, overlayRolls + 2);
    assert.equal(session.bridge.limiter.stats.transitions, afterDrop + 1);

    Object.assign(music, fakeMusic('breakdown'));
    h.run(7000);
    assert.equal(session.switcher.current, 'waves');
    assert.equal(session.fx.shuffle.stats.rolls, fxRolls + 3);
    assert.equal(session.overlays.shuffle.stats.rolls, overlayRolls + 2);
    for (let i = 0; i < 20 && !session.switcher.staged('living_sun'); i++) {
      await settle(() => session.switcher.staged('living_sun'), 15);
      h.run(50);
    }
    assert.ok(session.switcher.staged('living_sun'), `prepared ${session.nextPick}, cap ${session.shuffleCostMax}`);
    const limiter = session.bridge.limiter;
    while (limiter.room(h.now / 1000)) limiter.transition(h.now / 1000);
    const fullBudget = limiter.stats.transitions;
    Object.assign(music, fakeMusic('drop'));
    event = 'drop';
    h.run(550);
    assert.equal(session.switcher.current, 'waves');
    h.run(150);
    assert.equal(session.switcher.current, 'living_sun');
    assert.equal(session.transition.duration, 2500);
    assert.equal(limiter.stats.transitions, fullBudget);
  } finally {
    session.destroy();
  }
});
