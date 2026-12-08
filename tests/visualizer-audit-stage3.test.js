import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeVisualizerExtras } from '../src/lib/visualizer-settings.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  CONDUCTOR_STAGGER_S, CONDUCTOR_STATIC_HOLD_S, createCombinedFlashGuard, createConductor, createDropLedger,
} from '../src/visualizer/conductor.js';
import {
  AUTOMATIC_ROLL, BUILD_DEFER_MAX_S, CONDUCTOR_DROP_PLAN, DROP_MIN_DWELL_S, createBuildHold, createChoreography,
} from '../src/visualizer/choreography.js';
import { VJ_TEXT, createVjControls } from '../src/visualizer/vj-controls.js';
import { createHud } from '../src/visualizer/hud.js';
import { createClipDecks } from '../src/visualizer/clip-decks.js';
import { createClipController } from '../src/visualizer/clip-controller.js';
import { MODEL3D_SWAP_WAIT_MS, createModel3dController } from '../src/visualizer/model3d-controller.js';
import { buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import { parseGltfParts } from '../src/visualizer/model3d-parser.js';
import { evaluateRig, mat4FromTrs, mat4Multiply } from '../src/visualizer/model3d-rig.js';
import {
  BOUNDARY_MUSIC_RESET, HARD_MUSIC_RESET, SOFT_MUSIC_RESET, createSoundWatch, trackSongKey,
} from '../src/visualizer/track-boundary.js';
import { createReactorBridge } from '../src/visualizer/reactor.js';
import { debugText, mountVisualizer } from '../src/visualizer/index.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { WARP_DROP_MS } from '../src/visualizer/transition.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { currentTrackInfo } from '../src/modes/visualizer.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import { fakeMusic } from './helpers/fake-music.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, settle,
} from './helpers/visualizer-fakes.js';

/* Beat Reactor & Visualizer audit, Stage 3: one owner per drop (the
   choreography's drop scene or the Conductor's own automatic drop path),
   FX and overlay re-rolls held through a build-up, the Conductor's strict
   flash budget with per-request clip static and presentation-time checks,
   Hold cancelling automatic changes only, clean song boundaries (ICY,
   Browser titles, gapless handoffs), Next clip in Blend, and rigid parts of
   a rigged glTF staying rigid. No GPU, no network; fake clocks. */

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lineCount = (file) => (read(file).match(/\n/g) || []).length;
const drain = async (rounds = 60) => {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
};
/** Music readings as reactor.js music() gives them. */
const music = (extra = {}) => ({
  live: true, bpm: 128, confidence: 0.9, beats: 0, beatInBar: 1, barCrossed: false, sectionState: 'groove', tension: 0,
  buildAmount: 0, armed: false, dropGlow: 0, dropCount: 0, ...extra,
});

/* ---------------- Kits ---------------- */

function panelKit(doc) {
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const selectField = (label, className, choices) => {
    const field = el('label', 'viz-field');
    const select = el('select', `viz-select ${className}`, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    field.append(el('span', 'viz-label', {}, label), select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const field = el('label', 'viz-minor');
    const box = el('input', className, { type: 'checkbox' });
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  const listen = (target, name, fn) => target.addEventListener(name, fn);
  return {
    el, selectField, checkField, listen, section: { body: el('div', 'viz-section-body') },
  };
}

/** Stage & VJ Controls with the Conductor, every outside part a recorder. */
function makeVj({ settings = {}, state: given = {}, withDropScene = true } = {}) {
  const { doc } = fakeDocWithElements();
  const kit = panelKit(doc);
  let ms = 50000;
  const timers = new Map();
  let next = 0;
  const setTimer = (fn, wait) => { next += 1; timers.set(next, { fn, wait }); return next; };
  const clearTimer = (id) => timers.delete(id);
  const stage = kit.el('div', 'viz-stage');
  const panel = kit.el('div', 'viz-panel');
  const section = (label, id) => {
    const body = kit.el('div', `viz-section-body viz-${id}-body`);
    const made = { node: kit.el('div'), head: kit.el('button'), body, label };
    made.node.append(made.head, body);
    return made;
  };
  const hud = createHud({ doc, stage, listen: kit.listen, setTimer, clearTimer, clock: () => ms });
  const state = {
    music: music(), live: true, started: true, background: false, reduced: false, overlaysOn: true, fxOn: true, shuffleOn: true, room: true,
    fxShuffleOn: true, overlayShuffleOn: true, favouritesOnly: false, dwell: 30, dropSceneResult: true,
    fired: [], steps: [], drops: [], saved: [], holds: [], ...given,
  };
  const clips = {
    mode: 'clips', visible: true, showingClip: false, transitionIsStatic: false, conductor: null, cancelled: 0, asked: [],
    next() { state.fired.push('clips:next'); return this.mode !== 'blend'; },
    nextClip(request) { this.asked.push(request ?? null); state.fired.push('clips'); return state.clipResult ?? true; },
    cancelAutomatic() { this.cancelled += 1; },
    setConductor(c) { this.conductor = c; },
  };
  const model3d = {
    on: false, canvas: null, conductor: null, next() { state.fired.push('model3d'); return Promise.resolve(true); }, setConductor(c) { this.conductor = c; },
  };
  const cleanups = [];
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el: kit.el, section, selectField: kit.selectField, checkField: kit.checkField, listen: kit.listen,
    extras: normalizeVisualizerExtras({ visualizerVjQuantize: 'immediate', ...settings }),
    saveSettings: (partial) => state.saved.push(partial),
    setTimer, clearTimer, clock: () => ms, cleanups,
    canvas: kit.el('canvas'), clips, model3d,
    background: () => state.background,
    started: () => state.started,
    live: () => state.live,
    music: () => state.music,
    step: (by) => { state.steps.push(by); state.fired.push('scenes:step'); },
    ...(withDropScene ? { dropScene: (drop) => { state.drops.push(drop); state.fired.push('scenes'); return state.dropSceneResult; } } : {}),
    overlaysOn: () => state.overlaysOn,
    newOverlays: (drop) => state.fired.push(['overlays', drop?.intent ?? null, drop?.automatic === true]),
    fxOn: () => state.fxOn,
    newFx: (drop) => state.fired.push(['fx', drop?.intent ?? null, drop?.automatic === true]),
    fxShuffleOn: () => state.fxShuffleOn,
    overlayShuffleOn: () => state.overlayShuffleOn,
    favouritesOnly: () => state.favouritesOnly,
    onHoldChange: (on) => state.holds.push(on),
    reducedMotion: () => state.reduced,
    flashRoom: () => state.room,
    scenesOn: () => state.shuffleOn,
    sceneDwell: () => state.dwell,
  });
  return {
    vj, state, clips, model3d, cleanups,
    frame(seconds = 1 / 30) { ms += seconds * 1000; vj.afterDraw(true); },
    /** A drop reaches the Conductor (one quiet frame first). */
    drop(count = 1) {
      state.music = music({ dropCount: count - 1 });
      this.frame();
      state.music = music({ dropCount: count, sectionState: 'drop', dropGlow: 1 });
      this.frame();
    },
    destroy() { for (const fn of cleanups) fn(); hud.destroy(); },
  };
}

/* ---------------- 1. One owner per drop (H1) ---------------- */

test('H1a. the drop ledger: one owner per drop count; the first claim stays; a release only by its owner; noted layers', () => {
  const ledger = createDropLedger();
  assert.equal(ledger.owned(1), false);
  assert.equal(ledger.claim(1, 'choreography'), 'choreography');
  assert.equal(ledger.claim(1, 'conductor'), 'choreography', 'the first claim stays');
  assert.equal(ledger.owned(1), true);
  assert.equal(ledger.owned(2), false, 'another drop is not owned');
  ledger.release(1, 'conductor');
  assert.equal(ledger.owned(1), true, 'only its owner lets it go');
  ledger.release(1, 'choreography');
  assert.equal(ledger.owned(1), false);
  ledger.note(1, 'fx');
  assert.equal(ledger.noted(1, 'fx'), true);
  assert.equal(ledger.noted(1, 'overlays'), false);
  ledger.claim(2, 'conductor');
  assert.equal(ledger.noted(1, 'fx'), false, 'a new count starts afresh');
  assert.equal(ledger.ownerOf(2), 'conductor');
  ledger.claim(Number.NaN);
  assert.equal(ledger.count, 2, 'no count: nothing changes');
  ledger.reset();
  assert.deepEqual([ledger.owned(2), Number.isNaN(ledger.count)], [false, true]);
});

test('H1b. the Conductor\'s scene layer takes the automatic drop path (no HUD step, no clip step), with the drop handed on', () => {
  const r = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes'] } });
  r.drop(1);
  assert.deepEqual(r.state.fired, ['scenes'], 'dropScene, never step(1) (which steps clips and holds)');
  assert.deepEqual(r.state.steps, []);
  assert.equal(r.state.drops[0].dropCount, 1);
  assert.equal(r.state.drops[0].intent, 'drop');
  assert.equal(r.state.drops[0].automatic, true);
  assert.equal(r.vj.drops.ownerOf(1), 'conductor', 'its scene owns the drop');
  r.destroy();
  // An older host without dropScene still gets the HUD's Next (step(1)).
  const legacy = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes'] }, withDropScene: false });
  legacy.drop(1);
  assert.deepEqual(legacy.state.steps, [1]);
  legacy.destroy();
});

test('H1c. the scene layer waits DROP_MIN_DWELL_S (10 s), not 1.5 s; a scene staged for the drop by the choreography keeps it out', () => {
  assert.equal(DROP_MIN_DWELL_S, 10);
  const r = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes'] }, state: { dwell: 4 } });
  r.drop(1);
  assert.deepEqual(r.state.fired, [], '4 s on screen: the scene stays');
  r.state.dwell = DROP_MIN_DWELL_S;
  r.frame(2);
  r.drop(2);
  assert.deepEqual(r.state.fired, ['scenes']);
  // The choreography claimed drop 3 (its drop scene is staged): the Conductor's scene stays out.
  r.frame(2);
  r.vj.drops.claim(3, 'choreography');
  r.drop(3);
  assert.deepEqual(r.state.fired, ['scenes']);
  r.destroy();
});

test('H1d. FX and Overlays: only while their shuffle runs, never with Favourites only, rolled with the drop intent as automatic', () => {
  const layers = { visualizerConductorMode: 'full', visualizerConductorLayers: ['fx', 'overlays'] };
  const on = makeVj({ settings: layers });
  on.drop(1);
  assert.deepEqual(on.state.fired, [['fx', 'drop', true], ['overlays', 'drop', true]], 'the drop\'s energetic picks, automatic');
  assert.equal(on.vj.drops.noted(1, 'fx'), true);
  assert.equal(on.vj.drops.noted(1, 'overlays'), true);
  on.destroy();
  for (const [name, state] of [
    ['FX shuffle off', { fxShuffleOn: false }],
    ['Overlay shuffle off', { overlayShuffleOn: false }],
    ['Favourites only', { favouritesOnly: true }],
  ]) {
    const r = makeVj({ settings: layers, state });
    r.drop(1);
    const fired = r.state.fired.map((entry) => entry[0]);
    if (name === 'FX shuffle off') assert.deepEqual(fired, ['overlays'], name);
    else if (name === 'Overlay shuffle off') assert.deepEqual(fired, ['fx'], name);
    else assert.deepEqual(fired, [], name);
    r.destroy();
  }
  // A drop the choreography owns (its drop scene rolls both): neither fires.
  const owned = makeVj({ settings: layers });
  owned.vj.drops.claim(1, 'choreography');
  owned.drop(1);
  assert.deepEqual(owned.state.fired, [], 'no second roll on one drop');
  assert.equal(owned.vj.conductor.stats.emptyDrops, 1);
  owned.destroy();
});

test('H1e. the Conductor\'s own drop scene rolls FX and Overlays at its install: its fx and overlay layers stand down that drop', () => {
  const r = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes', 'fx', 'overlays'] } });
  r.drop(1);
  assert.deepEqual(r.state.fired, ['scenes'], 'scene shown: FX and Overlays come with it, not twice');
  assert.deepEqual(r.vj.conductor.pending, []);
  // No drop scene ready: FX and Overlays change on the drop themselves.
  r.state.dropSceneResult = false;
  r.frame(2);
  r.drop(2);
  assert.deepEqual(r.state.fired.slice(1), ['scenes', ['fx', 'drop', true], ['overlays', 'drop', true]]);
  assert.equal(r.vj.drops.ownerOf(2), null);
  r.destroy();
});

test('H1f. the choreography claims the drop it stages or installs, lets it go when the latch expires, and skips a layer the Conductor changed', () => {
  const ledger = createDropLedger();
  const choreo = createChoreography({ dropLedger: ledger });
  const input = {
    nowSec: 100, music: music({ dropCount: 1, sectionState: 'drop' }), structureEvent: 'drop', shuffleOn: true, reducedMotion: false,
    canSwitch: true, canPrestage: true, stagedReady: false, hasRoom: true, dwell: 30, dropEligible: true, dropTarget: 'waves',
  };
  let plan = choreo.planStep(input);
  assert.equal(plan.waitingDrop, true);
  assert.equal(ledger.ownerOf(1), 'choreography', 'staging: claimed');
  // The latch expires without a scene: released.
  input.structureEvent = null;
  input.nowSec = 100 + 6;
  plan = choreo.planStep(input);
  assert.equal(plan.waitingDrop, false);
  assert.equal(ledger.owned(1), false, 'released: nothing was rolled');
  // Drop 2: the Conductor already changed the effects; the drop scene leaves them.
  ledger.note(2, 'fx');
  input.music = music({ dropCount: 2, sectionState: 'drop' });
  input.structureEvent = 'drop';
  input.stagedReady = true;
  input.nowSec = 200;
  plan = choreo.planStep(input);
  assert.equal(plan.action, 'drop');
  assert.equal(plan.rerollFx, false, 'the Conductor rolled the effects already');
  assert.equal(plan.rerollOverlay, true);
  assert.equal(ledger.ownerOf(2), 'choreography', 'installed: the claim stays');
  choreo.clearDrop();
  assert.equal(ledger.ownerOf(2), 'choreography', 'clearDrop after the install keeps it');
  // CONDUCTOR_DROP_PLAN: the drop's transition, rolls and no save.
  assert.deepEqual(
    [CONDUCTOR_DROP_PLAN.style, CONDUCTOR_DROP_PLAN.intent, CONDUCTOR_DROP_PLAN.rerollFx, CONDUCTOR_DROP_PLAN.rerollOverlay, CONDUCTOR_DROP_PLAN.noSave, CONDUCTOR_DROP_PLAN.allowUncharged],
    ['drop', 'drop', true, true, true, false],
  );
  assert.ok(Object.isFrozen(CONDUCTOR_DROP_PLAN) && Object.isFrozen(AUTOMATIC_ROLL));
});

/* ---------------- Mounted: the whole tab ---------------- */

async function mountShow(settings = {}, { staged = 'waves' } = {}) {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 320, height: 200 });
  const analyser = fakeAnalyser({ level: 80, db: -55 });
  const signal = createAudioSignal({
    source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io,
  });
  const gl = new FakeGL();
  gl.copyTexImage2D = () => {};
  const saved = [];
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(91),
    getSettings: () => ({
      visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerShuffle: true,
      visualizerFx: true, visualizerFxTiming: 16, visualizerOverlays: true, visualizerFps: 60, visualizerVjQuantize: 'immediate',
      ...settings,
    }),
    saveSettings: (partial) => saved.push(partial),
    createContext: () => ({ gl, mode: 'webgl2' }),
  });
  const reading = fakeMusic();
  session.bridge.music = () => reading;
  session.bridge.drawMusic = () => reading;
  const ready = () => (!staged || session.switcher.staged(staged)) && session.fx.shuffle && !session.transition.busy;
  for (let i = 0; i < 80 && !ready(); i += 1) {
    h.run(100);
    await settle(ready, 15);
  }
  assert.ok(ready(), 'the next scene is staged');
  return {
    h, session, reading, saved,
  };
}
const rolls = (session) => [session.fx.shuffle.stats.rolls, session.overlays.shuffle.stats.rolls];

test('H1 mounted: the Conductor\'s drop scene is automatic - the drop\'s transition, no Hold, no save; FX and Overlays rolled once', async () => {
  const { h, session, reading, saved } = await mountShow({
    visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes', 'fx', 'overlays'],
  });
  try {
    session.structure.step = () => null; // the choreography hears no drop: only the Conductor does
    Object.assign(reading, fakeMusic('build'));
    h.run(11000);
    assert.equal(session.switcher.current, 'living_sun');
    const before = rolls(session);
    const savedBefore = saved.length;
    Object.assign(reading, fakeMusic('drop'));
    h.run(100);
    assert.equal(session.vj.conductor.stats.fired, 1, 'the scene layer only: FX and Overlays come with the scene');
    assert.equal(session.vj.drops.ownerOf(1), 'conductor');
    assert.equal(session.transition.duration, WARP_DROP_MS, 'the drop\'s own transition');
    h.run(2000);
    assert.equal(session.switcher.current, 'waves');
    assert.deepEqual(rolls(session), [before[0] + 1, before[1] + 1], 'one roll each, with the drop scene');
    assert.equal(session.shuffleTimer.held, false, 'no manual hold');
    assert.equal(saved.slice(savedBefore).some((partial) => 'visualizerScene' in partial), false, 'the scene is not saved');
    assert.equal(session.vj.held, false);
  } finally {
    session.destroy();
  }
});

test('H1 mounted: a drop the choreography installs keeps the Conductor\'s scene, FX and Overlays out (one roll each)', async () => {
  const { h, session, reading } = await mountShow({
    visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes', 'fx', 'overlays'],
  });
  try {
    Object.assign(reading, fakeMusic('build'));
    h.run(11000);
    const before = rolls(session);
    Object.assign(reading, fakeMusic('drop'));
    let event = 'drop';
    session.structure.step = () => {
      const emitted = event;
      event = null;
      return emitted;
    };
    h.run(100);
    assert.equal(session.vj.drops.ownerOf(1), 'choreography');
    assert.equal(session.vj.conductor.stats.fired, 0);
    assert.equal(session.vj.conductor.stats.emptyDrops, 1);
    h.run(2000);
    assert.equal(session.switcher.current, 'waves');
    assert.deepEqual(rolls(session), [before[0] + 1, before[1] + 1], 'never a double re-roll on one drop');
  } finally {
    session.destroy();
  }
});

/* ---------------- 2. Build-ups hold the FX and overlay re-rolls (M4) ---------------- */

test('M4a. the build hold: armed (or the Conductor holding) defers, at most BUILD_DEFER_MAX_S per build; released at once after', () => {
  const hold = createBuildHold();
  assert.equal(hold.step(10, false), false);
  assert.equal(hold.step(10, true), true);
  assert.equal(hold.step(10 + BUILD_DEFER_MAX_S - 0.1, true), true);
  assert.equal(hold.step(10 + BUILD_DEFER_MAX_S, true), false, 'a build that never drops: bounded');
  assert.equal(hold.step(30, false), false, 'the drop (or the end of the build) lets go');
  assert.equal(hold.step(31, true), true, 'the next build holds again');
  const choreo = createChoreography({ building: () => conductorHolds });
  let conductorHolds = false;
  const input = {
    nowSec: 5, music: music({ armed: true }), structureEvent: null, shuffleOn: false, reducedMotion: false, canSwitch: false, dwell: 0,
  };
  assert.equal(choreo.planStep(input).deferRolls, true, 'armed: even with the scene shuffle off');
  assert.equal(choreo.deferRolls, true);
  input.music = music();
  input.nowSec = 6;
  assert.equal(choreo.planStep(input).deferRolls, false);
  conductorHolds = true;
  input.nowSec = 7;
  assert.equal(choreo.planStep(input).deferRolls, true, 'the Conductor\'s build tension holds them too');
  choreo.reset();
  assert.equal(choreo.deferRolls, false);
});

test('M4b. mounted: a long build-up holds Wild\'s and the bar timer\'s effect changes and Wild overlays; the drop releases them', async () => {
  const { h, session, reading } = await mountShow({
    visualizerFxDensity: 'wild', visualizerOverlayDensity: 'wild', visualizerFxTiming: 4, visualizerShuffle: false,
  }, { staged: null });
  try {
    session.structure.step = () => null;
    // Free run: Wild re-rolls by the bar.
    let beats = 0;
    const advance = (seconds) => {
      for (let n = 0; n < seconds * 10; n += 1) {
        beats += 0.2;
        reading.beats = beats;
        reading.bar = Math.floor(beats / 4);
        h.run(100);
      }
    };
    advance(20);
    const free = rolls(session);
    assert.ok(free[0] > 0 || free[1] > 0, `Wild rolls while free (${free})`);
    Object.assign(reading, fakeMusic('build'), { beats, bar: Math.floor(beats / 4) });
    const atBuild = rolls(session);
    advance(BUILD_DEFER_MAX_S - 2);
    assert.deepEqual(rolls(session), atBuild, 'nothing re-rolls during the build');
    assert.ok(session.fx.stats.deferredBuild > 0);
    Object.assign(reading, fakeMusic('groove'), { beats, bar: Math.floor(beats / 4) });
    advance(20);
    const after = rolls(session);
    assert.ok(after[0] > atBuild[0] || after[1] > atBuild[1], 'released after the build');
  } finally {
    session.destroy();
  }
});

/* ---------------- 3. The strict flash budget (H6) ---------------- */

test('H6a. room() false: no layer is admitted on the drop, primaries included; a retry with no room drops them; room again: they land', () => {
  let room = false;
  const guard = createCombinedFlashGuard({ flashLedger: () => room });
  const plan = guard.planCut(10, ['scenes', 'clips', 'fx'], { staticBurst: true });
  assert.deepEqual([plan.fireNow, plan.stagger, plan.staticScale, plan.damped], [[], ['scenes', 'clips', 'fx'], 0, true]);
  assert.equal(guard.count(10), 0, 'nothing charged');
  const retry = guard.planCut(10.42, ['scenes', 'clips'], { retry: true });
  assert.deepEqual([retry.fireNow, retry.dropped, retry.blocked], [[], ['scenes', 'clips'], true]);
  room = true;
  const later = guard.planCut(11, ['scenes', 'clips'], { retry: true });
  assert.deepEqual(later.fireNow, ['scenes', 'clips']);
  // Through the Conductor: the primary layers wait for room too.
  const fired = [];
  let ledgerRoom = false;
  const conductor = createConductor({
    mode: 'full', layers: ['scenes', 'clips'], flashLedger: () => ledgerRoom,
    fire: { scenes: () => fired.push('scenes'), clips: (drop) => fired.push(['clips', drop.staticScale]) },
  });
  let now = 100;
  conductor.tick(music(), { nowSec: now });
  now += 0.1;
  conductor.tick(music({ dropCount: 1 }), { nowSec: now });
  assert.deepEqual(fired, []);
  assert.deepEqual(conductor.pending, ['scenes', 'clips']);
  ledgerRoom = true;
  while (now < 100.1 + CONDUCTOR_STAGGER_S + 0.05) { now += 1 / 30; conductor.tick(music({ dropCount: 1 }), { nowSec: now }); }
  assert.deepEqual(fired, ['scenes', ['clips', 1]]);
});

/** Clip Scenes with fake videos; `gate` holds every load after the first. */
class FakeVideo extends EventTarget {
  constructor() {
    super();
    this.tagName = 'VIDEO';
    this.attributes = new Map();
    this.readyState = 0;
    this.duration = Number.NaN;
    this.time = 0;
    this.paused = true;
    this.src = '';
    this.videoWidth = 640;
    this.videoHeight = 360;
    this.seeks = [];
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this.src = ''; }
  get currentTime() { return this.time; }
  set currentTime(value) { this.time = value; this.seeks.push(value); queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
  load() {
    if (!this.src) { this.readyState = 0; return; }
    queueMicrotask(() => {
      this.duration = 120;
      this.readyState = 4;
      this.dispatchEvent(new Event('loadedmetadata'));
      this.dispatchEvent(new Event('canplay'));
    });
  }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}
const PASS = Object.freeze({ meanLuma: 0.4, contrast: 0.1, motion: 0.05 });
const clipCard = (id) => ({ id, source: 'internet-archive', title: `Clip ${id}`, url: '', identifier: id, thumb: '' });

function makeClips(settings = {}, { room = () => true } = {}) {
  const doc = {
    createElement(tag) { return tag === 'video' ? new FakeVideo() : new FakeNodeEl(tag); },
  };
  let now = 1000;
  let next = 0;
  const pending = new Map();
  const kit = panelKit(doc);
  const gl = new FakeGL();
  gl.blendEquation = () => {};
  gl.blendFuncSeparate = () => {};
  const counts = { smooth: 0, instant: 0 };
  const gate = { open: true, waiting: [] };
  const queued = [];
  const controller = createClipController({
    doc,
    el: kit.el,
    selectField: kit.selectField,
    section: kit.section,
    listen: kit.listen,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: () => {},
    setTimer: (fn, ms) => { next += 1; pending.set(next, { fn, ms }); return next; },
    clearTimer: (id) => pending.delete(id),
    clock: () => now,
    gl: () => gl,
    size: () => ({ width: 64, height: 36 }),
    change: (apply) => { counts.smooth += 1; queued.push(apply); },
    instantChange: (apply) => { counts.instant += 1; apply(); },
    flashRoom: room,
    random: seededRandom(11),
    deps: {
      searchClips: async () => ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'].map((id) => clipCard(`internet-archive:${id}`)),
      resolveClipStream: (clip) => {
        const answer = { url: `/api/v1/media/m-${clip.id}/stream`, mediaId: `m-${clip.id}`, computerToken: null };
        if (gate.open) return Promise.resolve(answer);
        return new Promise((resolve) => gate.waiting.push(() => resolve(answer)));
      },
      createClipDecks: (options) => createClipDecks({ ...options, probeFrame: async () => PASS }),
      expireMedia: async () => {},
      releaseComputerMedia: async () => {},
    },
  });
  let time = 0;
  let bars = 0;
  const frame = async ({ barStep = 0.05, ms = 33, hold = false } = {}) => {
    time += ms / 1000;
    bars += barStep;
    now += ms;
    // The tab's guarded fade: what waits is made on the next frame.
    for (const apply of queued.splice(0)) apply();
    const state = {
      time, dt: ms / 1000, still: false, live: true, zoom: 1, audio: {}, beat: {},
    };
    controller.tick(state, { bars, hold });
    if (controller.shouldDrawClip()) controller.draw(state, null);
    else if (controller.shouldBlendClip() && controller.blendSceneTarget()) controller.drawBlend(state, null);
    await drain();
  };
  const until = async (done, most = 60, options) => {
    for (let n = 0; n < most && !done(); n += 1) await frame(options);
    return done();
  };
  return {
    controller, counts, gate, queued, frame, until, advance(ms) { now += ms; },
  };
}

test('H6b. a drop\'s clip keeps the static allowed when it was asked for, through a load longer than the Conductor\'s 1 s window', async () => {
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipTransition: 'static' });
  const { controller } = r;
  // The Conductor's damping lasts CONDUCTOR_STATIC_HOLD_S; by the time the clip is ready it reads 1 again.
  controller.setConductor({ staticScale: 1, deferLayer: () => false, clipTension: 0 });
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  r.gate.open = false; // every load from now on waits
  await r.until(() => !controller.decks.loading && controller.decks.stagedReady, 30);
  controller.decks.dropStaged();
  const cuts = controller.stats.cuts;
  assert.equal(controller.nextClip({ automatic: true, staticScale: 0.3, intent: 'drop' }), true);
  // Longer than the Conductor's window.
  for (let n = 0; n < 45; n += 1) await r.frame({ barStep: 0 });
  assert.ok(45 * 33 / 1000 > CONDUCTOR_STATIC_HOLD_S);
  assert.equal(controller.stats.cuts, cuts, 'still loading');
  r.gate.open = true;
  for (const release of r.gate.waiting.splice(0)) release();
  assert.ok(await r.until(() => controller.stats.cuts > cuts));
  assert.equal(controller.stats.staticCuts, 1);
  assert.ok(controller.renderer.staticLevel > 0 && controller.renderer.staticLevel <= 0.3 + 1e-9, String(controller.renderer.staticLevel));
  controller.destroy();
});

test('H6c. the page flash budget asked again when a slow clip is ready: none, and it fades in instead of bursting static', async () => {
  let room = true;
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipTransition: 'static' }, { room: () => room });
  const { controller } = r;
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  await r.until(() => controller.decks.stagedReady, 30);
  room = false;
  const { smooth, instant } = r.counts;
  const cuts = controller.stats.cuts;
  controller.nextClip({ automatic: true, staticScale: 1 });
  assert.ok(await r.until(() => controller.stats.cuts > cuts));
  assert.equal(r.counts.instant, instant, 'no instant static burst');
  assert.ok(r.counts.smooth > smooth, 'the guarded fade instead');
  assert.equal(controller.stats.fadedForBudget, 1);
  assert.equal(controller.renderer?.stats.staticBursts ?? 0, 0);
  // Room again: the static comes back.
  room = true;
  await r.until(() => controller.decks.stagedReady, 30);
  const again = controller.stats.cuts;
  controller.nextClip();
  assert.ok(await r.until(() => controller.stats.cuts > again));
  assert.equal(controller.renderer.stats.staticBursts, 1);
  controller.destroy();
});

function makeModels({ room = () => true } = {}) {
  const kit = panelKit({ createElement: (tag) => new FakeNodeEl(tag) });
  const meshes = [];
  const builtins = ['builtin:torus_knot', 'builtin:icosphere', 'builtin:torus'].map((id) => ({ id, source: 'builtin', title: id, format: 'builtin' }));
  const gate = { open: true, waiting: [] };
  const flow = createModel3dController({
    ...kit,
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dBars: 64 }),
    saveSettings: () => {},
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(11),
    clock: () => 0,
    flashRoom: room,
    deps: {
      searchModels3d: async () => builtins,
      loadModel3dMesh: (found) => {
        const mesh = buildBuiltinMesh(found.id);
        if (gate.open) return Promise.resolve(mesh);
        return new Promise((resolve) => gate.waiting.push(() => resolve(mesh)));
      },
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh(mesh) { meshes.push(mesh); }, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  let time = 0;
  const tick = async () => {
    time += 1 / 30;
    flow.tick({ time, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: time / 2 });
    await drain();
  };
  return { flow, meshes, gate, tick };
}

test('H6d. a 3D model that loads while the page budget is full waits on screen-side: the one shown stays until a frame with room', async () => {
  let room = true;
  const r = makeModels({ room: () => room });
  await r.tick();
  for (let n = 0; n < 20 && !r.flow.active; n += 1) await r.tick();
  assert.ok(r.flow.active, 'the first model shows');
  const first = r.flow.active.id;
  const changes = r.flow.stats.changes;
  r.gate.open = false;
  let shown = null;
  r.flow.next().then((value) => { shown = value; });
  await drain();
  room = false;
  r.gate.open = true;
  for (const release of r.gate.waiting.splice(0)) release();
  await drain();
  for (let n = 0; n < 5; n += 1) await r.tick();
  assert.equal(r.flow.active.id, first, 'no swap while the budget is full');
  assert.equal(r.flow.stats.changes, changes);
  assert.equal(r.flow.stats.swapsHeld, 1);
  assert.equal(shown, null, 'not shown yet');
  room = true;
  await r.tick();
  await drain();
  assert.notEqual(r.flow.active.id, first, 'swapped on the first frame with room');
  assert.equal(r.flow.stats.changes, changes + 1);
  assert.equal(shown, true);
  r.flow.destroy();
});

/* ---------------- 4. Hold cancels automatic changes only (M6) ---------------- */

test('M6a. Hold: the Conductor\'s staggered layers and an automatic clip cut go; the clip controller keeps Next pressed by hand', async () => {
  const r = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['fx', 'overlays', 'model3d'] }, state: { room: true } });
  r.model3d.on = true;
  r.drop(1);
  r.vj.setHold(true, { announce: false });
  assert.equal(r.clips.cancelled, 1, 'the clip controller is told');
  assert.deepEqual(r.vj.conductor.pending, []);
  assert.deepEqual(r.state.holds, [true]);
  r.destroy();
  // The clip controller itself: an automatic wantCut goes on Hold, a manual one stays.
  const c = makeClips({ visualizerClipMode: 'clips' });
  const { controller } = c;
  assert.ok(await c.until(() => controller.shouldDrawClip()));
  c.gate.open = false;
  await c.until(() => !controller.decks.loading && controller.decks.stagedReady, 30);
  controller.decks.dropStaged();
  controller.nextClip({ automatic: true });
  assert.equal(controller.status, 'loading');
  controller.cancelAutomatic();
  assert.equal(controller.stats.automaticCancelled, 1);
  c.gate.open = true;
  for (const release of c.gate.waiting.splice(0)) release();
  const cuts = controller.stats.cuts;
  for (let n = 0; n < 20; n += 1) await c.frame({ hold: true, barStep: 0 });
  assert.equal(controller.stats.cuts, cuts, 'the automatic cut never comes under Hold');
  // By hand: kept through Hold.
  c.gate.open = false;
  await c.until(() => !controller.decks.loading, 30, { hold: true, barStep: 0 });
  controller.decks.dropStaged();
  controller.nextClip();
  controller.cancelAutomatic();
  c.gate.open = true;
  for (const release of c.gate.waiting.splice(0)) release();
  assert.ok(await c.until(() => controller.stats.cuts > cuts, 40, { hold: true, barStep: 0 }), 'Next by hand still cuts');
  controller.destroy();
});

test('M6b. mounted: Hold drops the automatic overlay change waiting for the fade and keeps the effects asked for by hand', async () => {
  const { h, session, reading } = await mountShow({
    visualizerConductorMode: 'full', visualizerConductorLayers: ['overlays'],
  });
  try {
    session.structure.step = () => null;
    h.run(2000);
    const overlayChanges = session.overlays.stats.changes;
    const fxChanges = session.fx.stats.changes;
    const overlayRolls = session.overlays.shuffle.stats.rolls;
    // A change already in progress: what is asked for now waits for it.
    session.transition.begin();
    assert.ok(session.transition.busy);
    session.vj.perform('fx'); // by hand
    Object.assign(reading, fakeMusic('drop'));
    h.run(20); // the Conductor's drop: an automatic overlay change waits too
    assert.equal(session.vj.conductor.stats.fired, 1);
    assert.equal(session.overlays.shuffle.stats.rolls, overlayRolls + 1, 'rolled, waiting for the fade');
    session.vj.setHold(true, { announce: false });
    h.run(3000);
    assert.equal(session.overlays.stats.changes, overlayChanges, 'the automatic overlays never came');
    assert.equal(session.fx.stats.changes, fxChanges + 1, 'the effects asked for by hand did');
  } finally {
    session.destroy();
  }
});

test('M6c. Hold pauses the automatic trip dissolves too (tripChangeAllowed reads Hold)', () => {
  const source = read('src/visualizer/index.js');
  const body = source.slice(source.indexOf('function tripChangeAllowed()'), source.indexOf('if (renderer?.setMotionHook'));
  assert.match(body, /!vj\.held/);
  assert.match(source, /onHoldChange: \(on\) => \{ if \(!on\) \{ shuffleTimer\.restart\(\); fxTimer\.restart\(\); \} else dropAutomatic\(\); \}/);
});

/* ---------------- 5. Song boundaries (M7) ---------------- */

const frameOf = (version, tap, extra = {}) => ({ version, tapVersion: tap, active: true, ...extra });

test('M7a. the sound watch: another item is hard, a gap soft, a gapless handoff a boundary; one reset a frame, the strongest', () => {
  const watch = createSoundWatch({ gapS: 1.5 });
  assert.equal(watch.note(frameOf(1, 1), 0), null, 'the first frame');
  assert.equal(watch.note(frameOf(1, 1), 0.1), null);
  assert.equal(watch.note(frameOf(1, 2), 0.2), SOFT_MUSIC_RESET, 'a new tap: a gap');
  assert.equal(watch.note(frameOf(1, 2), 2.0), SOFT_MUSIC_RESET, 'more than gapS without a frame');
  assert.equal(watch.note(frameOf(2, 3), 2.1), HARD_MUSIC_RESET, 'another item (its tap new too): hard, once');
  assert.equal(watch.note(frameOf(2, 3), 2.2), null);
  // A gapless handoff: the version stays (the same tap key), the tap and handoffTime move.
  assert.equal(watch.note(frameOf(2, 4, { handoffTime: 2.25 }), 2.3), BOUNDARY_MUSIC_RESET, 'the boundary outranks the soft gap');
  assert.equal(watch.note(frameOf(2, 4, { handoffTime: 2.25 }), 2.4), null, 'the same handoff only once');
  assert.equal(watch.note(frameOf(2, 4), 2.5), null, 'handoffTime gone (no longer the promoted element): nothing');
  assert.deepEqual([watch.stats.hard, watch.stats.boundary, watch.stats.soft], [1, 1, 2]);
  assert.equal(BOUNDARY_MUSIC_RESET.hard, false);
  assert.equal(BOUNDARY_MUSIC_RESET.boundary, true);
});

test('M7b. ICY song titles and same-page Browser titles are boundaries; a station\'s first title and a new item are not; no double reset', () => {
  let info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: '' };
  let notify = null;
  const watch = createSoundWatch({
    gapS: 1.5, getTrackInfo: () => info, subscribeTrackInfo: (fn) => { notify = fn; return () => { notify = null; }; },
  });
  watch.note(frameOf(1, 1), 0);
  info = { ...info, icyTitle: 'Artist - First Song' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.1), null, 'the station\'s first title: not a new song');
  info = { ...info, icyTitle: 'Artist - Second Song' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.2), BOUNDARY_MUSIC_RESET, 'a new ICY song: a soft boundary');
  assert.equal(watch.note(frameOf(1, 1), 0.3), null, 'once');
  // A normal change of item: its title changes with its version - one hard reset only.
  info = { id: 'radio:2', title: 'Other', isLiveRadio: true, icyTitle: 'Someone - Else' };
  notify();
  assert.equal(watch.note(frameOf(2, 2), 0.4), HARD_MUSIC_RESET);
  assert.equal(watch.note(frameOf(2, 2), 0.5), null, 'no second reset for the title');
  // A title noted with a hard reset on the same frame is spent.
  info = { ...info, icyTitle: 'Someone - Next' };
  notify();
  assert.equal(watch.note(frameOf(3, 3), 0.6), HARD_MUSIC_RESET);
  assert.equal(watch.note(frameOf(3, 3), 0.7), null);
  // Paused: the boundary waits for sound.
  info = { ...info, icyTitle: 'Someone - Later' };
  notify();
  assert.equal(watch.note({ version: 3, tapVersion: 3, active: false }, 0.8), null);
  assert.equal(watch.note(frameOf(3, 3), 0.9), BOUNDARY_MUSIC_RESET);
  watch.destroy();
  assert.equal(notify, null, 'unsubscribed');
  // Browser: a new title on the same page (same id, same source key).
  const page = { id: 'browser:x', title: 'Song A', subtitle: 'Band', isLiveRadio: false };
  Object.defineProperty(page, 'sourceKind', { value: 'browser', enumerable: false });
  assert.equal(trackSongKey(page), 'Song A|Band');
  const radioPage = { id: 'browser:r', title: 'On Air: Song', subtitle: 'site', isLiveRadio: true, icyTitle: '' };
  Object.defineProperty(radioPage, 'sourceKind', { value: 'browser', enumerable: false });
  assert.equal(trackSongKey(radioPage), 'On Air: Song|site', 'a Browser radio page goes by its title');
  assert.equal(trackSongKey({ isLiveRadio: true, title: 'Station', icyTitle: '' }), '', 'a station without a song: unknown');
  assert.equal(trackSongKey(null), '');
});

test('M7c. the app\'s track info carries what the watch needs: a Browser page\'s sourceKind, the station\'s ICY title', () => {
  const browserState = () => ({ currentItem: { id: 'browser:1', title: 'Clip', source: 'browser', _extra: { browser: { artist: 'Band' } } } });
  const info = currentTrackInfo(browserState, () => null);
  assert.equal(info.sourceKind, 'browser');
  assert.equal(trackSongKey(info), 'Clip|Band');
  const radio = () => ({ currentItem: { id: 'r1', title: 'Station', type: 'radio' } });
  const song = currentTrackInfo(radio, () => ({ itemId: 'r1', title: 'Artist - Track' }));
  assert.equal(trackSongKey(song), 'Artist - Track');
});

test('M7d. reactor: a boundary reset keeps the tempo as a prior but starts the song structure afresh (no stale build or drop)', () => {
  const bridge = createReactorBridge({ structureEnabled: true });
  const structure = bridge.structure;
  assert.ok(structure, 'song structure on');
  const calls = [];
  const original = structure.reset;
  structure.reset = (options) => { calls.push(options?.hard); return original.call(structure, options); };
  bridge.resetMusic({ hard: false });
  bridge.resetMusic({ hard: false, boundary: true });
  bridge.resetMusic({ hard: true });
  assert.deepEqual(calls, [false, true, true], 'soft keeps the structure; a boundary and a new item start it afresh');
});

test('M7e. mounted: another item resets the Conductor (a staggered drop of the song before never lands) and the readings once', async () => {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements({ width: 320, height: 200 });
  const analyser = fakeAnalyser({ level: 80, db: -55 });
  let item = 1;
  let handoff;
  const signal = createAudioSignal({
    source: { isPlaying: () => true, getAnalyser: () => analyser, getSourceKey: () => item, getHandoffTime: () => handoff }, doc, ...h.io,
  });
  let info = { id: 'r1', title: 'Station', isLiveRadio: true, icyTitle: 'A - One' };
  const listeners = new Set();
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(5),
    getSettings: () => ({
      visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerConductorMode: 'full', visualizerConductorLayers: ['overlays'],
      visualizerOverlays: true,
    }),
    getTrackInfo: () => info,
    subscribeTrackInfo: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
  });
  try {
    const reading = fakeMusic();
    session.bridge.music = () => reading;
    session.bridge.drawMusic = () => reading;
    if (session.structure) session.structure.step = () => null;
    h.run(500);
    const resetCalls = [];
    const reset = session.bridge.resetMusic;
    session.bridge.resetMusic = (options) => { resetCalls.push({ ...options }); return reset(options); };
    const sourceChanges = [];
    const onSourceChange = session.vj.onSourceChange;
    session.vj.onSourceChange = () => { sourceChanges.push(resetCalls.length); return onSourceChange(); };
    // A drop at the end of song A, its overlays staggered (the page budget full) ...
    const { conductor } = session.vj;
    const room = session.bridge.limiter.room;
    session.bridge.limiter.room = () => false;
    Object.assign(reading, fakeMusic('drop'));
    h.run(20);
    assert.deepEqual(conductor.pending, ['overlays'], 'staggered');
    // ... and song B starts: the staggered change never lands on it.
    const dropped = conductor.stats.staggerDropped;
    item = 2;
    h.run(100);
    assert.deepEqual(conductor.pending, [], 'the Conductor reset with the source');
    assert.ok(conductor.stats.staggerCancelled >= 1, 'cancelled');
    assert.equal(conductor.stats.staggerDropped, dropped, 'not merely dropped at its retry');
    session.bridge.limiter.room = room;
    assert.deepEqual(resetCalls.map((call) => [call.hard, call.boundary]), [[true, false]], 'one hard reset');
    // An ICY song change on the same station: one soft boundary.
    info = { ...info, icyTitle: 'A - Two' };
    for (const fn of listeners) fn();
    h.run(100);
    assert.deepEqual(resetCalls.slice(1).map((call) => [call.hard, call.boundary]), [[false, true]]);
    // A gapless handoff (same source key, a new handoffTime): one boundary.
    handoff = 12.5;
    h.run(100);
    assert.deepEqual(resetCalls.slice(2).map((call) => [call.hard, call.boundary]), [[false, true]]);
    h.run(500);
    assert.equal(resetCalls.length, 3, 'nothing more: never a double reset');
    assert.deepEqual(sourceChanges, [1, 2, 3], 'the Conductor and its drop ledger reset at each');
  } finally {
    session.destroy();
  }
});

/* ---------------- 6. Next clip in Blend (L1) ---------------- */

test('L1. the VJ "Next clip" shortcut works in Blend (nextClip), and its toast follows nextClip\'s answer', () => {
  const r = makeVj({ state: {} });
  r.clips.mode = 'blend';
  r.vj.perform('clip');
  assert.deepEqual(r.state.fired, ['clips'], 'nextClip, not next() (which says no in Blend)');
  assert.notEqual(r.vj.toast.textContent, VJ_TEXT.noClip);
  r.state.clipResult = false;
  r.vj.perform('clip');
  assert.equal(r.vj.toast.textContent, VJ_TEXT.noClip, 'no clip to change to: said');
  r.clips.mode = 'scenes';
  r.vj.perform('clip');
  assert.equal(r.vj.toast.textContent, VJ_TEXT.clipsOff);
  r.destroy();
});

test('L1. the clip controller: nextClip() answers true or false; in Blend it changes the clip', async () => {
  const r = makeClips({ visualizerClipMode: 'blend' });
  const { controller } = r;
  assert.ok(await r.until(() => controller.shouldBlendClip()));
  assert.equal(controller.next(), false, 'the HUD\'s Next stays the picture\'s (none in Blend)');
  await r.until(() => controller.decks.stagedReady, 30);
  const cuts = controller.stats.cuts;
  assert.equal(controller.nextClip(), true);
  assert.ok(await r.until(() => controller.stats.cuts > cuts));
  controller.setMode('scenes');
  assert.equal(controller.nextClip(), false, 'Scenes: none');
  controller.destroy();
});

/* ---------------- 7. Rigged and rigid parts in one glTF (L2) ---------------- */

const qx = (angle) => [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
function trs(t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) { return mat4FromTrs(new Float64Array(16), t, r, s); }
function affineInverse(m) {
  const sx = Math.hypot(m[0], m[1], m[2]);
  const k = 1 / (sx * sx);
  const out = new Float64Array(16);
  for (let row = 0; row < 3; row += 1) for (let col = 0; col < 3; col += 1) out[col * 4 + row] = m[row * 4 + col] * k;
  for (let row = 0; row < 3; row += 1) out[12 + row] = -(out[row] * m[12] + out[4 + row] * m[13] + out[8 + row] * m[14]);
  out[15] = 1;
  return out;
}
const apply = (m, [x, y, z]) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
function packedMatrix(packed, joint) {
  const m = new Float64Array(16);
  for (let row = 0; row < 3; row += 1) for (let col = 0; col < 4; col += 1) m[col * 4 + row] = packed[joint * 12 + row * 4 + col];
  m[15] = 1;
  return m;
}

/** A glTF with a skinned triangle (two bones) and a rigid prop triangle on a
 *  node of its own, moved and outside the skin. */
function mixedGltf() {
  const skinPositions = [0.5, 1.6, 0.1, 0.9, 1.4, 0, 0.4, 1.1, 0.3];
  const propPositions = [0, 0, 0, 0.2, 0, 0, 0, 0.2, 0];
  const joints = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  const weights = [1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0];
  const restHips = trs([0, 1, 0]);
  const restSpine = mat4Multiply(new Float64Array(16), restHips, trs([0, 0.5, 0], qx(0.2)));
  const ibms = [affineInverse(restHips), affineInverse(restSpine)];
  const turn = qx(0.9);
  const chunks = [
    new Float32Array(skinPositions), new Uint8Array(joints), new Float32Array(weights), new Float32Array(ibms.flatMap((m) => [...m])),
    new Float32Array([0, 1]), new Float32Array([...turn, ...turn]), new Float32Array(propPositions),
  ];
  const views = [];
  const parts = [];
  let offset = 0;
  for (const chunk of chunks) {
    const bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length });
    parts.push(bytes);
    offset += bytes.length;
    while (offset % 4) { parts.push(new Uint8Array(1)); offset += 1; }
  }
  const bin = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) { bin.set(part, at); at += part.length; }
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1, 4] }],
    nodes: [
      { name: 'body', mesh: 0, skin: 0 },
      { name: 'Armature', children: [2] },
      { name: 'hips', translation: [0, 1, 0], children: [3] },
      { name: 'spine', translation: [0, 0.5, 0], rotation: qx(0.2) },
      { name: 'prop', mesh: 1, translation: [1.5, 0.2, 0] },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 }, material: 0 }] },
      { primitives: [{ attributes: { POSITION: 6 }, material: 0 }] },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2, 0.4, 0.9, 1] } }],
    skins: [{ joints: [2, 3], inverseBindMatrices: 3 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 2, type: 'MAT4' },
      { bufferView: 4, componentType: 5126, count: 2, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: 2, type: 'VEC4' },
      { bufferView: 6, componentType: 5126, count: 3, type: 'VEC3' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
    animations: [{ name: 'Wave', samplers: [{ input: 4, output: 5, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 3, path: 'rotation' } }] }],
  };
  return { json, bin: bin.buffer };
}

/** The vertex shader's skinning, in JS: no weight at all keeps the vertex as it is. */
function skinVertex(mesh, packed, vertex) {
  const p = [...mesh.positions.subarray(vertex * 3, vertex * 3 + 3)];
  const w = [0, 1, 2, 3].map((k) => Math.max(0, mesh.weights[vertex * 4 + k]));
  const total = w.reduce((sum, value) => sum + value, 0);
  if (!(total > 0.0001)) return p;
  const out = [0, 0, 0];
  for (let k = 0; k < 4; k += 1) {
    if (!w[k]) continue;
    apply(packedMatrix(packed, mesh.joints[vertex * 4 + k]), p).forEach((value, axis) => { out[axis] += (w[k] / total) * value; });
  }
  return out;
}

test('L2. a rigged glTF with a rigid prop: the prop gets no weight (it stays still), the skinned part still binds and moves', () => {
  const built = mixedGltf();
  const mesh = parseGltfParts({ json: built.json, buffers: [built.bin] });
  assert.ok(mesh.rig, 'rigged');
  assert.equal(mesh.vertexCount, 6);
  // Skinned triangle first (vertices 0..2): weights sum to 1.
  for (let vertex = 0; vertex < 3; vertex += 1) {
    let sum = 0;
    for (let k = 0; k < 4; k += 1) sum += mesh.weights[vertex * 4 + k];
    assert.ok(Math.abs(sum - 1) < 1e-6, `skinned vertex ${vertex}: ${sum}`);
  }
  // The prop (vertices 3..5): all zero - not bone 0 at weight 1.
  for (let vertex = 3; vertex < 6; vertex += 1) {
    assert.deepEqual([...mesh.weights.subarray(vertex * 4, vertex * 4 + 4)], [0, 0, 0, 0], `prop vertex ${vertex}`);
  }
  // Posed by the clip: the skinned part moves, the prop stays exactly where its node put it.
  const packed = evaluateRig(mesh.rig, { mode: 'clip', energy: 'normal', time: 0, beats: 0.5 });
  let moved = 0;
  for (let vertex = 0; vertex < 3; vertex += 1) {
    const posed = skinVertex(mesh, packed, vertex);
    moved = Math.max(moved, ...posed.map((value, axis) => Math.abs(value - mesh.positions[vertex * 3 + axis])));
  }
  assert.ok(moved > 1e-3, `the skinned part moves (${moved})`);
  for (let vertex = 3; vertex < 6; vertex += 1) {
    const posed = skinVertex(mesh, packed, vertex);
    posed.forEach((value, axis) => assert.equal(value, mesh.positions[vertex * 3 + axis], `prop vertex ${vertex} axis ${axis}`));
  }
  // The prop's node place is baked in: it sits right of the body.
  assert.ok(mesh.positions[3 * 3] > mesh.positions[0], 'the prop keeps its own node translation');
  // The shader has the zero-weight path the prop relies on.
  const renderer = read('src/visualizer/model3d-renderer.js');
  assert.match(renderer, /if \(total > 0\.0001\) \{/);
});

test('L2. a skinned primitive with damaged weights still binds to joint 0 (normalized), never to nothing', () => {
  const built = mixedGltf();
  // Zero the skinned triangle's weights in the buffer: the fallback is joint 0, weight 1.
  const view = built.json.bufferViews[2];
  new Float32Array(built.bin, view.byteOffset, 12).fill(0);
  const mesh = parseGltfParts({ json: built.json, buffers: [built.bin] });
  for (let vertex = 0; vertex < 3; vertex += 1) {
    assert.deepEqual([...mesh.weights.subarray(vertex * 4, vertex * 4 + 4)], [1, 0, 0, 0]);
    assert.equal(mesh.joints[vertex * 4], 0);
  }
  for (let vertex = 3; vertex < 6; vertex += 1) assert.deepEqual([...mesh.weights.subarray(vertex * 4, vertex * 4 + 4)], [0, 0, 0, 0]);
});

/* ---------------- 8. Stage 3 hardening regressions ---------------- */

test('hardening: drop ledger rejects null/empty/NaN counts and never leaks stale owners across drops', () => {
  const ledger = createDropLedger();
  assert.equal(ledger.claim(null, 'choreography'), null);
  assert.equal(ledger.claim('', 'choreography'), null);
  assert.equal(ledger.claim(undefined, 'choreography'), null);
  assert.equal(ledger.owned(0), false, 'null/empty must never coerce to drop 0');
  assert.equal(ledger.claim(1, 'choreography'), 'choreography');
  assert.equal(ledger.claim(Number.NaN, 'conductor'), null, 'non-finite count never returns stale owner');
  assert.equal(ledger.claim(null, 'conductor'), null);
  assert.equal(ledger.ownerOf(1), 'choreography');
  ledger.note(null, 'fx');
  assert.equal(ledger.noted(0, 'fx'), false);
  ledger.reset();
  assert.equal(ledger.owned(1), false);
});

test('hardening: build hold handles backwards clock jumps and NaN/non-finite timestamps cleanly', () => {
  const hold = createBuildHold(12);
  assert.equal(hold.step(Number.NaN, true), false);
  assert.equal(hold.step(Number.POSITIVE_INFINITY, true), false);
  assert.equal(hold.step(null, true), false);
  assert.equal(hold.step(100, true), true);
  assert.equal(hold.step(108, true), true);
  // Clock jumps backwards: re-anchors instead of getting stuck.
  assert.equal(hold.step(50, true), true);
  assert.equal(hold.step(61.9, true), true);
  assert.equal(hold.step(62, true), false, 'releases cleanly at 12 s after re-anchor');
  hold.reset();
  assert.equal(hold.step(70, true), true);
  assert.equal(hold.step(71, false), false);
});

test('hardening: 3D heldSwap times out if budget stays full, resolves on destroy/hide/Next, and Hold cancels only automatic swaps', async () => {
  let room = true;
  let now = 1000;
  const kit = panelKit({ createElement: (tag) => new FakeNodeEl(tag) });
  const builtins = ['builtin:torus_knot', 'builtin:icosphere', 'builtin:torus'].map((id) => ({ id, source: 'builtin', title: id, format: 'builtin' }));
  const gate = { open: true, waiting: [] };
  const flow = createModel3dController({
    ...kit,
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dBars: 64 }),
    saveSettings: () => {},
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(11),
    clock: () => now,
    flashRoom: () => room,
    deps: {
      searchModels3d: async () => builtins,
      loadModel3dMesh: (found) => {
        const mesh = buildBuiltinMesh(found.id);
        if (gate.open) return Promise.resolve(mesh);
        return new Promise((resolve) => gate.waiting.push(() => resolve(mesh)));
      },
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  let time = 0;
  const step = async ({ ms = 33, hold = false } = {}) => {
    now += ms;
    time += ms / 1000;
    flow.tick({ time, dt: ms / 1000, still: false, audio: {}, beat: {} }, { bars: time / 2, hold });
    await drain();
  };
  for (let n = 0; n < 20 && !flow.active; n += 1) await step();
  assert.ok(flow.active);
  const first = flow.active.id;

  // 1) Stuck budget: times out after MODEL3D_SWAP_WAIT_MS and clears loading.
  room = false;
  let timedOutResult = null;
  flow.next({ automatic: true }).then((v) => { timedOutResult = v; });
  await drain();
  assert.equal(flow.stats.swapsHeld, 1);
  assert.ok(flow.loading);
  await step({ ms: MODEL3D_SWAP_WAIT_MS + 10 });
  assert.equal(timedOutResult, false, 'timed out instead of hanging forever');
  assert.equal(flow.loading, null, 'loading cleared so future changes are unblocked');
  assert.equal(flow.stats.swapsTimedOut, 1);
  assert.equal(flow.active.id, first);

  // 2) Hold cancels automatic held swap, preserves manual held swap.
  let autoResult = null;
  flow.next({ automatic: true }).then((v) => { autoResult = v; });
  await drain();
  flow.cancelAutomatic();
  await drain();
  assert.equal(autoResult, false, 'Hold cancelled automatic held swap');
  assert.equal(flow.loading, null);

  let manualResult = null;
  flow.next().then((v) => { manualResult = v; });
  await drain();
  flow.cancelAutomatic();
  await step({ ms: 33, hold: true });
  assert.equal(manualResult, null, 'manual swap survives Hold');
  room = true;
  await step({ ms: 33, hold: true });
  assert.equal(manualResult, true, 'manual swap lands when room opens');
  assert.notEqual(flow.active.id, first);

  // 3) destroy() resolves a pending heldSwap instead of hanging forever.
  room = false;
  let destroyedResult = null;
  flow.next().then((v) => { destroyedResult = v; });
  await drain();
  flow.destroy();
  await drain();
  assert.equal(destroyedResult, false, 'destroy settles heldSwap');
});

test('hardening: track-boundary ignores radio ICY null/empty hiccups and null handoffTime', () => {
  let info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: 'Artist - Song A' };
  let notify = null;
  const watch = createSoundWatch({
    gapS: 1.5, getTrackInfo: () => info, subscribeTrackInfo: (fn) => { notify = fn; return () => { notify = null; }; },
  });
  watch.note(frameOf(1, 1, { handoffTime: null }), 0);
  assert.equal(watch.note(frameOf(1, 1, { handoffTime: null }), 0.1), null, 'null handoffTime is not 0');
  assert.equal(watch.note(frameOf(1, 1, { handoffTime: '' }), 0.2), null, 'empty handoffTime is not 0');
  // Empty ICY title hiccup -> same title returns: no reset.
  info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: '' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.3), null);
  info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: 'Artist - Song A' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.4), null, 'same song after empty ICY hiccup: no reset');
  // Momentary null trackInfo -> same title returns: no reset.
  info = null;
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.5), null);
  info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: 'Artist - Song A' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.6), null, 'same song after null trackInfo hiccup: no reset');
  // Momentary null trackInfo -> new song on same station: one boundary reset.
  info = null;
  notify();
  info = { id: 'radio:1', title: 'Station', isLiveRadio: true, icyTitle: 'Artist - Song B' };
  notify();
  assert.equal(watch.note(frameOf(1, 1), 0.7), BOUNDARY_MUSIC_RESET, 'new song after hiccup: one boundary');
  assert.equal(watch.note(frameOf(1, 1), 0.8), null);
  watch.destroy();
});

test('hardening: clip controller nextClip() returns false with 1 saved clip in Blend/Clips/Mix and superseding request updates staticScale', async () => {
  const only = clipCard('internet-archive:solo');
  for (const mode of ['blend', 'clips', 'mix']) {
    const r = makeClips({ visualizerClipMode: mode, visualizerClipPool: 'saved', visualizerClipSaved: [only] });
    const { controller } = r;
    if (mode === 'mix') {
      await r.until(() => controller.decks?.activeReady, 30);
    } else {
      assert.ok(await r.until(() => controller.visible, 40), mode);
    }
    assert.equal(controller.nextClip(), false, `${mode}: 1 saved clip already active cannot advance`);
    controller.destroy();
  }
  // Superseding a damped automatic request with a manual nextClip() drops the old staticScale and automatic flag.
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipTransition: 'static' });
  const { controller } = r;
  controller.setConductor({ staticScale: 1, deferLayer: () => false, clipTension: 0 });
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  r.gate.open = false;
  await r.until(() => !controller.decks.loading && controller.decks.stagedReady, 30);
  controller.decks.dropStaged();
  controller.nextClip({ automatic: true, staticScale: 0.2 });
  // Manual Next supersedes the automatic request.
  controller.nextClip();
  // Hold must NOT cancel the superseding manual request.
  controller.cancelAutomatic();
  const cuts = controller.stats.cuts;
  r.gate.open = true;
  for (const release of r.gate.waiting.splice(0)) release();
  assert.ok(await r.until(() => controller.stats.cuts > cuts, 40, { hold: true, barStep: 0 }));
  assert.ok(controller.renderer.staticLevel > 0.5, `manual request restored full static (${controller.renderer.staticLevel})`);
  controller.destroy();
});

/* ---------------- Sources ---------------- */

test('sources: ASCII with CRLF on the touched files; index.js and overlay-layer.js keep their budgets; American spelling on new text; debugText still exported', () => {
  const files = [
    'src/visualizer/conductor.js', 'src/visualizer/choreography.js', 'src/visualizer/vj-controls.js', 'src/visualizer/fx-controller.js',
    'src/visualizer/clip-controller.js', 'src/visualizer/model3d-controller.js', 'src/visualizer/model3d-parser.js', 'src/visualizer/reactor.js',
    'src/visualizer/index.js', 'src/visualizer/track-boundary.js', 'src/visualizer/debug-text.js',
  ];
  for (const file of files) {
    const text = read(file);
    assert.match(text, /^[\x00-\x7f]*$/, `${file} is ASCII`);
    assert.equal(text.split('\n').length - 1, text.split('\r\n').length - 1, `${file} has CRLF line ends only`);
  }
  assert.ok(lineCount('src/visualizer/index.js') <= 3268, `index.js has ${lineCount('src/visualizer/index.js')} lines`);
  assert.ok(lineCount('src/visualizer/overlay-layer.js') <= 960);
  assert.equal(typeof debugText, 'function');
  assert.match(debugText({ bpm: 0, held: 0, active: true }), /no tempo/);
  for (const text of Object.values(VJ_TEXT)) {
    if (typeof text === 'string') assert.doesNotMatch(text, /colour|favourite|centre|grey/i, text);
  }
});
