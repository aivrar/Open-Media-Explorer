import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeSettings } from '../src/lib/state.js';
import {
  VISUALIZER_CLIP_LOOPS, VISUALIZER_CLIP_LOOP_CHOICES, VISUALIZER_CLIP_MASKS, VISUALIZER_CLIP_MASK_CHOICES,
  VISUALIZER_CLIP_SHUFFLE, VISUALIZER_CLIP_STYLES, VISUALIZER_CLIP_TRANSITIONS, VISUALIZER_CLIP_TRANSITION_CHOICES,
  VISUALIZER_CONDUCTOR_LAYERS, VISUALIZER_CONDUCTOR_MODES, VISUALIZER_SHOW_SETTING_KEYS, normalizeVisualizerClipLoop,
  normalizeVisualizerClipMask, normalizeVisualizerClipTransition, normalizeVisualizerConductorLayers,
  normalizeVisualizerConductorMode, normalizeVisualizerExtras, normalizeVisualizerShowSettings,
} from '../src/lib/visualizer-settings.js';
import {
  COMBINED_FLASH_LIMITS, CONDUCTOR_DEFER_MAX_S, CONDUCTOR_DROP_COOLDOWN_S, CONDUCTOR_LAYER_LABELS, CONDUCTOR_LAYER_WEIGHTS,
  CONDUCTOR_MODE_CHOICES, CONDUCTOR_PULLBACK_MAX, CONDUCTOR_STAGGER_S, CONDUCTOR_TEXT, createCombinedFlashGuard, createConductor,
  createConductorPanel,
} from '../src/visualizer/conductor.js';
import {
  CLIP_BLENDS, CLIP_BLEND_ORDER, CLIP_FRAGMENT, CLIP_MASKS, CLIP_STYLES, CLIP_STYLE_ORDER, STATIC_LUMA_MAX, STATIC_S,
  createClipRenderer,
} from '../src/visualizer/clip-renderer.js';
import { createClipDecks } from '../src/visualizer/clip-decks.js';
import {
  CLIP_LOOP_MIN_CLIP_S, CLIP_LOOP_SEEK_COOLDOWN_MS, FALLBACK_BAR_S, clipLoopBarSeconds, createClipController,
} from '../src/visualizer/clip-controller.js';
import {
  CLIP_LOOP_CHOICES, CLIP_MASK_CHOICES, CLIP_TEXT, CLIP_TRANSITION_CHOICES,
} from '../src/visualizer/clip-panel.js';
import { createModel3dController } from '../src/visualizer/model3d-controller.js';
import { MODEL3D_BASE_SCALE } from '../src/visualizer/model3d-renderer.js';
import { BUILTIN_SHOWS, decodeShowCode, encodeShowCode } from '../src/visualizer/shows.js';
import { createHud } from '../src/visualizer/hud.js';
import { createVjControls } from '../src/visualizer/vj-controls.js';
import { createFlashLedger, createFlashLimiter } from '../src/visualizer/flash-limiter.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL, FakeNodeEl, fakeDocWithElements } from './helpers/visualizer-fakes.js';

/* Phase 4 of the show upgrade (docs/VISUALIZER_SHOW_IDEAS.md 1.2 and
   Phase 4): the Conductor with its combined-frame flash guard, and the
   Clip Scenes upgrades (Frame-Diff Neon, the silhouette mask, Channel Surf
   tuning static, Bar-Locked Loops). No GPU, no network; fake clocks and
   videos; promises drained with microtasks only. */

const BRITISH_RE = /colour|favourite|centre|grey|licence/i;
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const drain = async (rounds = 60) => {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
};
const change = (node, value) => {
  if (typeof value === 'boolean') node.checked = value;
  else node.value = value;
  node.dispatchEvent(new Event('change'));
};

/** Music readings as reactor.js music() gives them. */
const music = (extra = {}) => ({
  live: true, bpm: 128, confidence: 0.9, beats: 0, beatInBar: 1, barCrossed: false, sectionState: 'groove', tension: 0,
  buildAmount: 0, armed: false, dropGlow: 0, dropCount: 0, ...extra,
});

/* ---------------- Settings ---------------- */

test('settings: every new choice defaults to the old behavior; bad values fall back; Shuffle allowed', () => {
  const plain = normalizeVisualizerExtras({});
  assert.deepEqual(
    [plain.visualizerConductorMode, plain.visualizerClipMask, plain.visualizerClipTransition, plain.visualizerClipLoop],
    ['off', 'off', 'smooth', 'off'],
  );
  assert.deepEqual(plain.visualizerConductorLayers, ['scenes', 'clips', 'overlays', 'fx', 'model3d']);
  assert.deepEqual([...VISUALIZER_CONDUCTOR_MODES], ['off', 'subtle', 'full']);
  assert.deepEqual([...VISUALIZER_CONDUCTOR_LAYERS], ['scenes', 'clips', 'overlays', 'fx', 'model3d']);
  assert.deepEqual([...VISUALIZER_CLIP_MASKS], ['off', 'luma', 'motion', 'invert']);
  assert.deepEqual([...VISUALIZER_CLIP_MASK_CHOICES], ['shuffle', 'off', 'luma', 'motion', 'invert']);
  assert.deepEqual([...VISUALIZER_CLIP_TRANSITIONS], ['smooth', 'static', 'cut']);
  assert.deepEqual([...VISUALIZER_CLIP_TRANSITION_CHOICES], ['shuffle', 'smooth', 'static', 'cut']);
  assert.deepEqual([...VISUALIZER_CLIP_LOOPS], ['off', 1, 2, 4]);
  assert.deepEqual([...VISUALIZER_CLIP_LOOP_CHOICES], ['shuffle', 'off', 1, 2, 4]);
  assert.ok(VISUALIZER_CLIP_STYLES.includes('frame_diff'));
  assert.deepEqual(VISUALIZER_CLIP_STYLES.slice(0, 6), ['vivid', 'neon_edge', 'thermal', 'diff_glow', 'poster_crt', 'kaleido'], 'the old looks keep their places');

  for (const mode of ['off', 'subtle', 'full']) assert.equal(normalizeVisualizerConductorMode(mode), mode);
  for (const bad of ['FULL', 'on', '', null, 2, undefined]) assert.equal(normalizeVisualizerConductorMode(bad), 'off');
  assert.deepEqual(normalizeVisualizerConductorLayers(['fx', 'scenes', 'fx', 'nope', 7]), ['scenes', 'fx'], 'known, once, in order');
  assert.deepEqual(normalizeVisualizerConductorLayers([]), [], 'every box unchecked stays so');
  assert.deepEqual(normalizeVisualizerConductorLayers('scenes'), [...VISUALIZER_CONDUCTOR_LAYERS], 'not a list: all');
  for (const id of ['shuffle', 'off', 'luma', 'motion', 'invert']) assert.equal(normalizeVisualizerClipMask(id), id);
  for (const bad of ['alpha', 'silhouette', 1, null]) assert.equal(normalizeVisualizerClipMask(bad), 'off');
  for (const id of ['shuffle', 'smooth', 'static', 'cut']) assert.equal(normalizeVisualizerClipTransition(id), id);
  for (const bad of ['fade', '', 0]) assert.equal(normalizeVisualizerClipTransition(bad), 'smooth');
  for (const [input, expected] of [['off', 'off'], ['shuffle', 'shuffle'], [1, 1], [2, 2], [4, 4], ['1', 1], ['2', 2], [' 4 ', 4],
    [3, 'off'], ['8', 'off'], [0, 'off'], ['', 'off'], [null, 'off'], [undefined, 'off'], [Number.NaN, 'off'], ['two', 'off']]) {
    assert.equal(normalizeVisualizerClipLoop(input), expected, String(input));
  }
  const kept = normalizeVisualizerExtras({
    visualizerConductorMode: 'subtle', visualizerConductorLayers: ['clips', 'model3d'], visualizerClipMask: 'motion',
    visualizerClipTransition: 'static', visualizerClipLoop: '2', visualizerClipStyle: 'frame_diff',
  });
  assert.deepEqual(
    [kept.visualizerConductorMode, kept.visualizerConductorLayers, kept.visualizerClipMask, kept.visualizerClipTransition, kept.visualizerClipLoop,
      kept.visualizerClipStyle],
    ['subtle', ['clips', 'model3d'], 'motion', 'static', 2, 'frame_diff'],
  );
});

test('settings: an older saved profile gets no unsolicited change; normalizeSettings keeps the new choices', () => {
  const older = {
    visualizerClipMode: 'blend', visualizerClipStyle: 'kaleido', visualizerClipBlend: 'silhouette', visualizerClipFit: 'mirror',
    visualizerShuffle: true, visualizerFx: true,
  };
  const extras = normalizeVisualizerExtras(older);
  assert.equal(extras.visualizerClipBlend, 'multiply', 'the legacy blend upgrade is untouched');
  assert.equal(extras.visualizerClipMask, 'off', 'no mask appears by itself');
  assert.equal(extras.visualizerClipTransition, 'smooth');
  assert.equal(extras.visualizerClipLoop, 'off');
  assert.equal(extras.visualizerConductorMode, 'off');
  const stored = normalizeSettings({ visualizerConductorMode: 'full', visualizerConductorLayers: ['scenes'], visualizerClipLoop: 4 });
  const back = normalizeVisualizerExtras(stored);
  assert.deepEqual([back.visualizerConductorMode, back.visualizerConductorLayers, back.visualizerClipLoop], ['full', ['scenes'], 4]);
});

test('Shows hold the new Clip and Conductor keys; the built-in Shows stay valid and older Shows read as before', () => {
  for (const key of ['visualizerClipMask', 'visualizerClipTransition', 'visualizerClipLoop', 'visualizerConductorMode', 'visualizerConductorLayers']) {
    assert.ok(VISUALIZER_SHOW_SETTING_KEYS.includes(key), key);
  }
  for (const show of BUILTIN_SHOWS) {
    assert.deepEqual(normalizeVisualizerShowSettings(show.settings), { ...show.settings }, show.id);
  }
  const by = Object.fromEntries(BUILTIN_SHOWS.map((show) => [show.id, show.settings]));
  assert.equal(by.chill_ambient.visualizerConductorMode, 'off', 'a calm Show leaves the Conductor off');
  assert.equal(by.club_wild.visualizerConductorMode, 'full');
  assert.equal(by.retro_vj.visualizerClipTransition, 'static');
  const older = normalizeVisualizerShowSettings({ visualizerClipMode: 'clips' });
  assert.deepEqual([older.visualizerClipMask, older.visualizerClipTransition, older.visualizerClipLoop, older.visualizerConductorMode],
    ['off', 'smooth', 'off', 'off'], 'a Show saved before phase 4 plays as it did');
});

/* ---------------- The combined flash guard ---------------- */

test('guard: at most 3 combined changes and 3.0 weight units in any rolling second', () => {
  const guard = createCombinedFlashGuard();
  const first = guard.planCut(10, ['overlays']);
  assert.deepEqual(first.fireNow, ['overlays']);
  assert.deepEqual(guard.planCut(10.2, ['model3d']).fireNow, ['model3d']);
  const near = guard.planCut(10.3, ['fx']);
  assert.deepEqual([near.tight, near.fireNow, near.stagger], [true, [], ['fx']], 'one change left: a secondary layer waits');
  assert.deepEqual(guard.planCut(10.4, ['clips']).fireNow, ['clips'], 'a primary layer still lands');
  const fourth = guard.planCut(10.6, ['overlays']);
  assert.equal(fourth.blocked, true, 'a fourth combined change in the second is refused');
  assert.deepEqual(fourth.fireNow, []);
  assert.equal(guard.count(10.6), 3);
  assert.deepEqual(guard.planCut(11.0, ['scenes']).fireNow, ['scenes'], 'the first left the window exactly 1 s later');
  // Weight: two heavy drops in a second leave no room for a third.
  const heavy = createCombinedFlashGuard();
  heavy.planCut(20, ['scenes', 'clips']);
  assert.ok(Math.abs(heavy.weight(20) - 1.9) < 1e-9);
  const second = heavy.planCut(20.3, ['scenes']);
  assert.deepEqual(second.fireNow, ['scenes'], '2.9 of 3.0');
  const third = heavy.planCut(20.5, ['clips', 'overlays']);
  assert.equal(third.blocked, true, 'too little weight left (0.1) for anything');
  assert.ok(heavy.weight(20.5) <= COMBINED_FLASH_LIMITS.maxWeight + 1e-9);
  assert.ok(heavy.stats.blocked >= 2);
});

test('guard: one frame never passes its cap - primary layers first, secondary layers staggered', () => {
  const guard = createCombinedFlashGuard();
  const plan = guard.planCut(5, ['model3d', 'overlays', 'fx', 'clips', 'scenes'], { mode: 'full' });
  assert.deepEqual(plan.fireNow, ['scenes', 'clips'], 'scenes and clips land on the drop');
  assert.deepEqual(plan.stagger, ['fx', 'overlays', 'model3d']);
  assert.ok(plan.weight <= COMBINED_FLASH_LIMITS.frameWeight.full + 1e-9);
  assert.equal(guard.stats.staggered, 3);
  // Subtle's cap is lower: even the second primary waits.
  const subtle = createCombinedFlashGuard().planCut(5, ['scenes', 'clips', 'fx'], { mode: 'subtle' });
  assert.deepEqual(subtle.fireNow, ['scenes']);
  assert.deepEqual(subtle.stagger, ['clips', 'fx']);
  // Light enough for one frame: everything changes together.
  const light = createCombinedFlashGuard().planCut(5, ['clips', 'overlays', 'model3d'], { mode: 'full' });
  assert.deepEqual(light.fireNow, ['clips', 'overlays', 'model3d']);
  assert.deepEqual(light.stagger, []);
  // A retry never staggers again: what cannot change is dropped.
  const retry = createCombinedFlashGuard().planCut(5, ['scenes', 'clips', 'fx'], { mode: 'subtle', retry: true });
  assert.deepEqual([retry.fireNow, retry.stagger, retry.dropped], [['scenes'], [], ['clips', 'fx']]);
});

test('guard: the page flash budget (room) makes a drop tight; the static burst is damped, never full', () => {
  let room = true;
  const guard = createCombinedFlashGuard({ flashLedger: { room: () => room } });
  const roomy = guard.planCut(1, ['clips'], { staticBurst: true });
  assert.deepEqual([roomy.fireNow, roomy.staticScale, roomy.damped], [['clips'], 1, false], 'room: a full burst');
  room = false;
  const tight = guard.planCut(3, ['clips', 'fx', 'overlays'], { staticBurst: true });
  assert.equal(tight.tight, true);
  // Audit stage 3 (H6): a full page budget admits no layer at all on the drop, primary ones included.
  assert.deepEqual(tight.fireNow, []);
  assert.deepEqual(tight.stagger, ['clips', 'fx', 'overlays'], 'every layer waits while the budget is full');
  assert.ok(tight.staticScale <= COMBINED_FLASH_LIMITS.staticMax && tight.staticScale >= 0, String(tight.staticScale));
  assert.equal(tight.damped, true);
  // Over the frame cap with static: damped too.
  const over = createCombinedFlashGuard().planCut(1, ['scenes', 'clips'], { staticBurst: true, mode: 'full' });
  assert.ok(over.staticScale <= 0.5 && over.damped, 'scenes + clips + static (2.35) is over 2.2');
  assert.ok(over.weight <= 2.2 + 1e-9);
  // A full rolling window: no static at all.
  const full = createCombinedFlashGuard();
  for (const at of [0, 0.1, 0.2]) full.planCut(at, ['clips']);
  assert.equal(full.count(0.3), 3);
  const none = full.planCut(0.3, ['clips'], { staticBurst: true });
  assert.deepEqual([none.blocked, none.staticScale, none.damped], [true, 0, true]);
  // A real flash-limiter.js limiter (room) and a bare ledger both work.
  const ledger = createFlashLedger();
  const limiter = createFlashLimiter({ ledger });
  for (const at of [0, 0.1, 0.2]) limiter.transition(at);
  const viaLimiter = createCombinedFlashGuard({ flashLedger: (now) => limiter.room(now) }).planCut(0.3, ['scenes', 'fx']);
  assert.deepEqual([viaLimiter.tight, viaLimiter.fireNow, viaLimiter.stagger], [true, [], ['scenes', 'fx']]);
  const viaLedger = createCombinedFlashGuard({ flashLedger: ledger }).planCut(0.3, ['clips', 'overlays']);
  assert.deepEqual([viaLedger.tight, viaLedger.fireNow], [true, []]);
  assert.equal(createCombinedFlashGuard({ flashLedger: ledger }).planCut(1.3, ['clips', 'overlays']).tight, false, 'the window moved on');
});

/* ---------------- The Conductor ---------------- */

function makeConductor({ mode = 'full', layers, active = null, ledger = null, staticBurst = false } = {}) {
  const fired = [];
  const on = { scenes: true, clips: true, overlays: true, fx: true, model3d: true, ...(active || {}) };
  const conductor = createConductor({
    mode,
    layers,
    flashLedger: ledger,
    isActive: (id) => on[id],
    staticBurst: () => staticBurst,
    fire: Object.fromEntries(VISUALIZER_CONDUCTOR_LAYERS.map((id) => [id, () => fired.push(id)])),
  });
  let now = 100;
  const tick = (reading, options = {}) => {
    const result = conductor.tick(reading, { nowSec: now, live: true, started: true, ...options });
    return result;
  };
  return {
    conductor, fired, on, tick,
    step(seconds, reading, options) { now += seconds; return tick(reading, options); },
    get now() { return now; },
  };
}

test('Conductor: Off does nothing at all, and nothing is deferred, pulled back or tense', () => {
  const r = makeConductor({ mode: 'off' });
  assert.equal(r.tick(music({ sectionState: 'build', buildAmount: 1, armed: true })), false);
  r.step(0.1, music({ sectionState: 'drop', dropCount: 1, dropGlow: 1 }));
  assert.deepEqual(r.fired, []);
  assert.equal(r.conductor.stats.ticks, 0, 'no work');
  for (const id of VISUALIZER_CONDUCTOR_LAYERS) assert.equal(r.conductor.deferLayer(id), false);
  assert.deepEqual([r.conductor.tension, r.conductor.model3dPullback, r.conductor.clipTension, r.conductor.staticScale], [0, 0, 0, 1]);
});

test('Conductor: a build-up raises the tension (Subtle scaled to 0.55), defers the chosen layers and pulls the model back', () => {
  const full = makeConductor({ mode: 'full' });
  const subtle = makeConductor({ mode: 'subtle' });
  for (const r of [full, subtle]) {
    r.tick(music());
    for (let n = 0; n < 120; n += 1) r.step(1 / 30, music({ sectionState: 'build', buildAmount: 1, tension: 0.9 }));
  }
  assert.ok(full.conductor.tension > 0.95, String(full.conductor.tension));
  assert.ok(Math.abs(subtle.conductor.tension - 0.55) < 0.03, String(subtle.conductor.tension));
  assert.ok(full.conductor.model3dPullback > 0.3 && full.conductor.model3dPullback <= CONDUCTOR_PULLBACK_MAX + 1e-9);
  assert.ok(subtle.conductor.model3dPullback < full.conductor.model3dPullback);
  assert.ok(full.conductor.clipTension > 0.95);
  for (const id of VISUALIZER_CONDUCTOR_LAYERS) assert.equal(full.conductor.deferLayer(id), true, id);
  assert.equal(subtle.conductor.deferLayer('clips'), true, '0.55 is past the 0.45 threshold');
  // Only checked layers defer, lean in or pull back.
  const some = makeConductor({ mode: 'full', layers: ['scenes'] });
  some.tick(music());
  for (let n = 0; n < 60; n += 1) some.step(1 / 30, music({ sectionState: 'build', buildAmount: 1 }));
  assert.equal(some.conductor.deferLayer('scenes'), true);
  assert.equal(some.conductor.deferLayer('clips'), false);
  assert.equal(some.conductor.clipTension, 0);
  assert.equal(some.conductor.model3dPullback, 0);
  // Armed music defers at once, before the tension has risen.
  const armed = makeConductor();
  armed.tick(music());
  armed.step(1 / 30, music({ sectionState: 'groove', armed: true }));
  assert.equal(armed.conductor.deferLayer('clips'), true);
});

test('Conductor: on the drop the checked and active layers change together; a drop never fires twice', () => {
  const r = makeConductor({ mode: 'full', active: { overlays: false } });
  r.tick(music());
  for (let n = 0; n < 30; n += 1) r.step(1 / 30, music({ sectionState: 'build', buildAmount: 0.9 }));
  assert.ok(r.conductor.model3dPullback > 0.1);
  r.step(1 / 30, music({ sectionState: 'drop', dropCount: 1, dropGlow: 1 }));
  assert.deepEqual(r.fired, ['scenes', 'clips'], 'the primary layers on the drop frame');
  assert.deepEqual(r.conductor.pending, ['fx', 'model3d'], 'overlays are off, so not asked; the rest staggered');
  assert.equal(r.conductor.tension, 0);
  assert.equal(r.conductor.deferLayer('clips'), false, 'the drop releases the wait');
  // The model springs back crisply.
  for (let n = 0; n < 6; n += 1) r.step(1 / 30, music({ sectionState: 'drop', dropCount: 1, dropGlow: 1 }));
  assert.ok(r.conductor.model3dPullback < 0.02, String(r.conductor.model3dPullback));
  // The staggered layers follow CONDUCTOR_STAGGER_S later.
  while (r.now < 100 + 1 + CONDUCTOR_STAGGER_S + 0.1) r.step(1 / 30, music({ sectionState: 'drop', dropCount: 1, dropGlow: 1 }));
  assert.deepEqual(r.fired, ['scenes', 'clips', 'fx', 'model3d']);
  assert.deepEqual(r.conductor.pending, []);
  assert.equal(r.conductor.stats.staggerFired, 2);
  // The same drop seen again (the glow falling and rising, a section re-entry) inside the cooldown: nothing.
  r.step(0.1, music({ sectionState: 'groove', dropCount: 1, dropGlow: 0.2 }));
  r.step(0.1, music({ sectionState: 'drop', dropCount: 1, dropGlow: 0.9 }));
  assert.equal(r.conductor.stats.drops, 1);
  assert.ok(r.conductor.stats.cooldownSkips >= 1);
  // A real second drop after the cooldown.
  r.step(CONDUCTOR_DROP_COOLDOWN_S, music({ sectionState: 'drop', dropCount: 2, dropGlow: 1 }));
  assert.equal(r.conductor.stats.drops, 2);
});

test('Conductor: only checked layers fire; unchecking all leaves a drop doing nothing', () => {
  const r = makeConductor({ layers: ['overlays', 'model3d'] });
  r.tick(music());
  r.step(0.1, music({ dropCount: 1 }));
  assert.deepEqual(r.fired, ['overlays', 'model3d']);
  const none = makeConductor({ layers: [] });
  none.tick(music());
  none.step(0.1, music({ dropCount: 1 }));
  assert.deepEqual(none.fired, []);
  assert.equal(none.conductor.stats.emptyDrops, 1);
  // The first reading never counts as a drop (a drop count already above 0).
  const late = makeConductor();
  late.tick(music({ dropCount: 5, sectionState: 'drop', dropGlow: 1 }));
  assert.deepEqual(late.fired, []);
});

test('Conductor: Hold, the background, Off and destroy() cancel staggered layers; Hold blocks every automatic cut', () => {
  for (const how of ['held', 'background', 'off', 'destroy', 'reduced', 'not live']) {
    const r = makeConductor();
    r.tick(music());
    r.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
    assert.deepEqual(r.conductor.pending, ['fx', 'overlays', 'model3d'], how);
    if (how === 'off') r.conductor.setMode('off');
    if (how === 'destroy') r.conductor.destroy();
    const options = {
      held: { held: true }, background: { background: true }, reduced: { reducedMotion: true }, 'not live': { live: false },
    }[how] || {};
    for (let n = 0; n < 30; n += 1) r.step(0.05, music({ sectionState: 'drop', dropCount: 1 }), options);
    assert.deepEqual(r.fired, ['scenes', 'clips'], `${how}: the staggered layers never fire`);
    assert.deepEqual(r.conductor.pending, [], how);
    assert.ok(r.conductor.stats.staggerCancelled >= 3 || how === 'destroy', how);
  }
  // Held through a build and a drop: nothing at all.
  const r = makeConductor();
  r.tick(music(), { held: true });
  r.step(0.5, music({ sectionState: 'build', buildAmount: 1, armed: true }), { held: true });
  r.step(0.5, music({ sectionState: 'drop', dropCount: 1 }), { held: true });
  assert.deepEqual(r.fired, []);
  assert.equal(r.conductor.deferLayer('clips'), false);
  // Released after the drop was counted: the old count is not a new drop.
  r.step(0.5, music({ sectionState: 'drop', dropCount: 1 }));
  r.step(0.5, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(r.fired, []);
});

test('Conductor: a build-up that never drops holds the changes back no longer than the limit', () => {
  const r = makeConductor();
  r.tick(music());
  r.step(0.1, music({ sectionState: 'build', buildAmount: 1, armed: true }));
  assert.equal(r.conductor.deferLayer('clips'), true);
  r.step(CONDUCTOR_DEFER_MAX_S + 0.1, music({ sectionState: 'build', buildAmount: 1, armed: true }));
  assert.equal(r.conductor.deferLayer('clips'), false);
});

test('Conductor: a drop through a tight page budget staggers the secondary layers and damps the static', () => {
  let room = false;
  const r = makeConductor({ ledger: () => room, staticBurst: true, layers: ['clips', 'fx'] });
  r.tick(music());
  r.step(0.1, music({ dropCount: 1 }));
  // Audit stage 3 (H6): nothing changes while the page budget is full, the clip included.
  assert.deepEqual(r.fired, []);
  assert.deepEqual(r.conductor.pending, ['clips', 'fx']);
  room = true;
  while (r.now < 100.1 + CONDUCTOR_STAGGER_S + 0.05) r.step(1 / 30, music({ dropCount: 1 }));
  assert.deepEqual(r.fired, ['clips', 'fx'], 'both follow once there is room');
  r.step(1.2, music({ dropCount: 1 }));
  assert.equal(r.conductor.staticScale, 1, 'back to full once the drop is past');
});

test('Conductor panel: "The Conductor" with Off, Subtle, Full and five layer boxes, disabled while off; choices saved', () => {
  const kit = panelKit({ createElement: (tag) => new FakeNodeEl(tag) });
  const conductor = createConductor({ mode: 'off' });
  const saved = [];
  const panel = createConductorPanel({ ...kit, conductor, save: (partial) => saved.push(partial) });
  assert.equal(panel.heading.textContent, 'The Conductor');
  assert.equal(panel.node.getAttribute('aria-label'), 'The Conductor');
  assert.deepEqual(panel.mode.children.map((option) => [option.value, option.textContent]), [['off', 'Off'], ['subtle', 'Subtle'], ['full', 'Full']]);
  assert.deepEqual(Object.keys(panel.layers), ['scenes', 'clips', 'overlays', 'fx', 'model3d']);
  for (const box of Object.values(panel.layers)) assert.deepEqual([box.checked, box.disabled], [true, true]);
  change(panel.mode, 'subtle');
  assert.equal(conductor.mode, 'subtle');
  assert.deepEqual(saved.at(-1), { visualizerConductorMode: 'subtle' });
  for (const box of Object.values(panel.layers)) assert.equal(box.disabled, false);
  change(panel.layers.fx, false);
  assert.deepEqual(saved.at(-1), { visualizerConductorLayers: ['scenes', 'clips', 'overlays', 'model3d'] });
  assert.deepEqual(conductor.layers, ['scenes', 'clips', 'overlays', 'model3d']);
  const words = [...Object.values(CONDUCTOR_TEXT), ...CONDUCTOR_MODE_CHOICES.map(([, label]) => label), ...Object.values(CONDUCTOR_LAYER_LABELS)];
  for (const text of words) {
    assert.doesNotMatch(text, BRITISH_RE, text);
    assert.match(text, /^[\x20-\x7e]*$/, `ASCII: ${text}`);
  }
  assert.match(CONDUCTOR_TEXT.note, /Only layers that are turned on respond/);
  assert.match(CONDUCTOR_TEXT.note, /flash limiter/);
});

/* ---------------- The renderer ---------------- */

test('renderer: Frame-Diff Neon is look 6; Kaleido Mirror (5) alone is mirrored; the old indices stay', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(CLIP_STYLES).map(([id, style]) => [id, style.index])), {
    vivid: 0, neon_edge: 1, thermal: 2, diff_glow: 3, poster_crt: 4, kaleido: 5, frame_diff: 6,
  });
  assert.equal(CLIP_STYLES.frame_diff.label, 'Frame-Diff Neon');
  assert.equal(CLIP_STYLE_ORDER.at(-1), 'frame_diff');
  assert.ok(CLIP_FRAGMENT.includes('if (style > 4.5 && style < 5.5) {'), 'the kaleido fold is kaleido only');
  assert.doesNotMatch(CLIP_FRAGMENT, /if \(style > 4\.5\) \{/);
  assert.ok(CLIP_FRAGMENT.includes('} else if (style < 5.5) {'), 'kaleido keeps its look');
  assert.ok(CLIP_FRAGMENT.includes('float gate = smoothstep(0.05, 0.28, diff);'), 'only motion lights up');
  assert.match(CLIP_FRAGMENT, /float diff = frameMotion\(c, cur, clipAlpha\) \* 3\.0;/);
  assert.match(CLIP_FRAGMENT, /return max\(colorMotion, coverage - prev\.a\) \* \(1\.0 - u_cut_suppress\);/);
  // The eight blends are untouched.
  assert.deepEqual([...CLIP_BLEND_ORDER], ['screen', 'add', 'overlay', 'multiply', 'difference', 'lighten', 'darken', 'normal']);
  assert.equal(Object.keys(CLIP_BLENDS).length, 8);
});

test('renderer: the silhouette mask (u_mask_mode) and the tuning static (u_static) in the shader', () => {
  for (const name of ['u_mask_mode', 'u_static']) assert.match(CLIP_FRAGMENT, new RegExp(`uniform float ${name};`), name);
  assert.deepEqual(Object.fromEntries(Object.entries(CLIP_MASKS).map(([id, mask]) => [id, mask.index])), {
    off: 0, luma: 1, motion: 2, invert: 3,
  });
  assert.ok(CLIP_FRAGMENT.includes('if (u_mask_mode > 0.5) {'));
  assert.ok(CLIP_FRAGMENT.includes('float lumaMask = smoothstep(0.18, 0.72, luma(cur));'));
  assert.ok(CLIP_FRAGMENT.includes('mask = smoothstep(0.05, 0.30, frameMotion(c, cur, clipAlpha) * 4.5);'));
  assert.ok(CLIP_FRAGMENT.includes('mask = 1.0 - lumaMask;'));
  assert.ok(CLIP_FRAGMENT.includes('mask * (1.0 - mask) * 4.0 * palette('), 'a soft glowing rim');
  assert.ok(CLIP_FRAGMENT.includes('gl_FragColor = vec4(clamp(mix(base, blended, a), 0.0, 1.0), 1.0);'), 'mixed by the clip strength');
  // The mask lives in the Blend branch only.
  const blendAt = CLIP_FRAGMENT.indexOf('vec3 base = texture2D(u_scene, suv).rgb;');
  assert.ok(blendAt > 0 && CLIP_FRAGMENT.indexOf('if (u_mask_mode > 0.5) {') > blendAt);
  // The static: capped at 0.52 in the shader itself, whatever the amount.
  assert.equal(STATIC_LUMA_MAX, 0.52);
  assert.ok(CLIP_FRAGMENT.includes('return vec3(min(0.52, snow * band * (0.46 + 0.06 * tear)));'));
  assert.ok(CLIP_FRAGMENT.includes('if (u_static > 0.001) col = mix(col, tuningStatic(gl_FragCoord.xy, u_time), clamp(u_static, 0.0, 1.0));'));
  assert.ok(STATIC_S > 0.15 && STATIC_S < 0.3, 'about 220 ms');
});

function fakeVideoFrame() {
  return {
    readyState: 4, videoWidth: 320, videoHeight: 180, error: null,
  };
}

test('renderer: a static burst decays over STATIC_S of drawn time, scaled; the mask is sent in Blend only', () => {
  const gl = new FakeGL();
  gl.blendEquation = () => {};
  gl.blendFuncSeparate = () => {};
  const renderer = createClipRenderer({ gl });
  const video = fakeVideoFrame();
  assert.equal(renderer.upload(video, 1), true);
  const look = (extra = {}) => ({
    width: 64, height: 36, time: 1, dt: 1 / 60, style: 6, zoom: 1, audio: {}, beat: {}, trip: 0, luma: Number.NaN, ...extra,
  });
  assert.equal(renderer.draw(null, look()), true);
  assert.deepEqual(gl.uniforms.get('u_static'), [0], 'no static unless asked');
  assert.deepEqual(gl.uniforms.get('u_style'), [6]);
  assert.equal(renderer.staticBurst(0), false, 'a burst damped to nothing is no burst');
  assert.equal(renderer.staticBurst(1), true);
  const seen = [];
  for (let n = 0; n < 20; n += 1) {
    renderer.draw(null, look());
    seen.push(gl.uniforms.get('u_static')[0]);
  }
  assert.ok(seen[0] > 0.9 && seen[0] <= 1, String(seen[0]));
  for (let n = 1; n < seen.length; n += 1) assert.ok(seen[n] <= seen[n - 1], 'only fades');
  const framesToZero = seen.findIndex((value) => value === 0);
  assert.ok(framesToZero > 0 && framesToZero / 60 <= STATIC_S + 1 / 60, `gone in about ${STATIC_S} s`);
  renderer.staticBurst(0.4);
  renderer.draw(null, look());
  assert.ok(gl.uniforms.get('u_static')[0] <= 0.4 + 1e-9, 'scaled by the Conductor');
  assert.equal(renderer.stats.staticBursts, 2);
  // Still frames (dt 0) hold it, never strobe it.
  renderer.staticBurst(1);
  renderer.draw(null, look({ dt: 0 }));
  const held = gl.uniforms.get('u_static')[0];
  renderer.draw(null, look({ dt: 0 }));
  assert.equal(gl.uniforms.get('u_static')[0], held);
  // Not in Blend: the mask is not sent (0) whatever is asked.
  renderer.draw(null, look({ mask: 2 }));
  assert.deepEqual(gl.uniforms.get('u_mask_mode'), [0]);
  assert.ok(renderer.beginBlendScene(64, 36));
  renderer.draw(null, look({ mask: 2, blend: { mode: 'screen', amount: 0.7 } }));
  assert.deepEqual(gl.uniforms.get('u_mask_mode'), [2]);
  assert.ok(renderer.beginBlendScene(64, 36));
  renderer.draw(null, look({ mask: 9, blend: { mode: 'screen', amount: 0.7 } }));
  assert.deepEqual(gl.uniforms.get('u_mask_mode'), [3], 'clamped');
  renderer.destroy();
});

/* ---------------- The controller: mask, transitions, loops ---------------- */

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
    this.fakeDuration = 120;
    this.seeks = [];
    this.seeking = false;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'src') this.src = ''; }
  get currentTime() { return this.time; }
  set currentTime(value) {
    this.time = value;
    this.seeks.push(value);
    queueMicrotask(() => this.dispatchEvent(new Event('seeked')));
  }
  load() {
    if (!this.src) { this.readyState = 0; return; }
    queueMicrotask(() => {
      this.duration = this.fakeDuration;
      this.readyState = 4;
      this.dispatchEvent(new Event('loadedmetadata'));
      this.dispatchEvent(new Event('canplay'));
    });
  }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}

function fakeTimers() {
  let next = 0;
  let now = 1000;
  const pending = new Map();
  return {
    setTimeout(fn, ms) { next += 1; pending.set(next, { fn, ms }); return next; },
    clearTimeout(id) { pending.delete(id); },
    now: () => now,
    advance(ms) { now += ms; },
  };
}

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

const PASS = Object.freeze({ meanLuma: 0.4, contrast: 0.1, motion: 0.05 });
const card = (id) => ({
  id, source: 'internet-archive', title: `Clip ${id}`, url: '', identifier: id, thumb: '',
});

function makeController({ settings = {}, duration = 120, musicReading = null } = {}) {
  const videos = [];
  const doc = {
    createElement(tag) {
      if (tag === 'video') {
        const video = new FakeVideo();
        video.fakeDuration = duration;
        videos.push(video);
        return video;
      }
      return new FakeNodeEl(tag);
    },
  };
  const timers = fakeTimers();
  const kit = panelKit(doc);
  const gl = new FakeGL();
  gl.blendEquation = () => {};
  gl.blendFuncSeparate = () => {};
  const saved = {};
  const counts = { smooth: 0, instant: 0 };
  const controller = createClipController({
    doc,
    el: kit.el,
    selectField: kit.selectField,
    section: kit.section,
    listen: kit.listen,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => Object.assign(saved, partial),
    setTimer: timers.setTimeout,
    clearTimer: timers.clearTimeout,
    clock: timers.now,
    gl: () => gl,
    size: () => ({ width: 64, height: 36 }),
    change: (apply) => { counts.smooth += 1; apply(); },
    instantChange: (apply) => { counts.instant += 1; apply(); },
    music: () => musicReading,
    random: seededRandom(11),
    deps: {
      searchClips: async () => ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((id) => card(`internet-archive:${id}`)),
      resolveClipStream: async (clip) => ({ url: `/api/v1/media/m-${clip.id}/stream`, mediaId: `m-${clip.id}`, computerToken: null }),
      createClipDecks: (options) => createClipDecks({ ...options, probeFrame: async () => PASS }),
      expireMedia: async () => {},
      releaseComputerMedia: async () => {},
    },
  });
  let time = 0;
  let bars = 0;
  const frame = async ({ barStep = 0.05, reducedMotion = false, ms = 33 } = {}) => {
    time += ms / 1000;
    bars += barStep;
    timers.advance(ms);
    const state = {
      time, dt: ms / 1000, still: false, live: true, zoom: 1, audio: {}, beat: {},
    };
    controller.tick(state, { bars, reducedMotion });
    // Drawn as the tab draws it (the renderer is made on the first draw).
    if (controller.shouldDrawClip()) controller.draw(state, null);
    else if (controller.shouldBlendClip() && controller.blendSceneTarget()) controller.drawBlend(state, null);
    await drain();
  };
  const until = async (done, most = 40, options) => {
    for (let n = 0; n < most && !done(); n += 1) await frame(options);
    return done();
  };
  return {
    controller, timers, gl, saved, counts, videos, frame, until,
  };
}

test('controller panel: Silhouette mask (Blend only), Clip change and Bar loop sit in the clip settings; American spelling', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { panel } = r.controller;
  assert.deepEqual(panel.maskSelect.children.map((option) => option.textContent), ['Off', 'Luma silhouette', 'Motion silhouette', 'Inverted silhouette', 'Shuffle']);
  assert.deepEqual(panel.transitionSelect.children.map((option) => option.value), ['smooth', 'static', 'cut', 'shuffle']);
  assert.deepEqual(panel.loopSelect.children.map((option) => [option.value, option.textContent]),
    [['off', 'Off'], ['1', '1 bar'], ['2', '2 bars'], ['4', '4 bars'], ['shuffle', 'Shuffle']]);
  for (const field of [panel.maskField, panel.transitionField, panel.loopField]) assert.ok(panel.more.children.includes(field));
  assert.equal(panel.maskField.hidden, true, 'the mask is a Blend setting');
  assert.equal(panel.maskSelect.disabled, true);
  r.controller.setMode('blend');
  assert.equal(panel.maskField.hidden, false);
  assert.equal(panel.maskSelect.disabled, false);
  change(panel.maskSelect, 'invert');
  assert.equal(r.saved.visualizerClipMask, 'invert');
  change(panel.transitionSelect, 'static');
  assert.equal(r.saved.visualizerClipTransition, 'static');
  change(panel.loopSelect, '2');
  assert.equal(r.saved.visualizerClipLoop, 2);
  assert.equal(r.controller.loop, 2);
  const words = [CLIP_TEXT.mask, CLIP_TEXT.maskTitle, CLIP_TEXT.transition, CLIP_TEXT.transitionTitle, CLIP_TEXT.loop, CLIP_TEXT.loopTitle,
    ...[...CLIP_MASK_CHOICES, ...CLIP_TRANSITION_CHOICES, ...CLIP_LOOP_CHOICES].map(([, label]) => label)];
  for (const text of words) {
    assert.doesNotMatch(text, BRITISH_RE, text);
    assert.match(text, /^[\x20-\x7e]*$/, `ASCII: ${text}`);
  }
  // A profile's settings reach it without being written back.
  const before = { ...r.saved };
  r.controller.applySettings({ ...normalizeVisualizerExtras({ visualizerClipMode: 'blend', visualizerClipMask: 'luma', visualizerClipLoop: 'shuffle' }) });
  assert.deepEqual([r.controller.mask, r.controller.loop], ['luma', 'shuffle']);
  assert.deepEqual(r.saved, before);
  r.controller.destroy();
});

test('controller: Blend with a mask draws u_mask_mode; Shuffle rolls a real mask on every clip', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'blend', visualizerClipMask: 'shuffle' } });
  const { controller } = r;
  assert.ok(['luma', 'motion', 'invert'].includes(controller.activeMask), 'Shuffle never rolls Off');
  assert.ok(await r.until(() => controller.shouldBlendClip()));
  const state = { time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} };
  assert.ok(controller.blendSceneTarget());
  assert.equal(controller.drawBlend(state, null), true);
  assert.deepEqual(r.gl.uniforms.get('u_mask_mode'), [CLIP_MASKS[controller.activeMask].index]);
  const rolled = new Set([controller.activeMask]);
  for (let n = 0; n < 4; n += 1) {
    const cuts = controller.stats.cuts;
    controller.nextClip();
    await r.until(() => controller.stats.cuts > cuts);
    rolled.add(controller.activeMask);
  }
  assert.ok(rolled.size >= 2, 'a fresh mask per clip');
  controller.setMask('off');
  assert.ok(controller.blendSceneTarget());
  controller.drawBlend(state, null);
  assert.deepEqual(r.gl.uniforms.get('u_mask_mode'), [0]);
  controller.destroy();
});

test('controller: Clip change - Smooth uses the guarded fade, Cut and Static the instant path, Static bursts; reduced motion is always smooth', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips' } });
  const { controller } = r;
  assert.equal(controller.transition, 'smooth');
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  const cutOnce = async (options) => {
    const cuts = controller.stats.cuts;
    controller.nextClip();
    assert.ok(await r.until(() => controller.stats.cuts > cuts, 40, options));
  };
  let { smooth, instant } = r.counts;
  await cutOnce();
  assert.equal(r.counts.instant, instant, 'Smooth: never the instant path');
  assert.ok(r.counts.smooth > smooth);
  controller.setTransition('cut');
  ({ smooth, instant } = r.counts);
  await cutOnce();
  assert.equal(r.counts.instant, instant + 1);
  assert.equal(controller.stats.cleanCuts, 1);
  assert.equal(controller.renderer?.stats.staticBursts ?? 0, 0);
  controller.setTransition('static');
  assert.equal(controller.transitionIsStatic, true);
  await cutOnce();
  assert.equal(controller.stats.staticCuts, 1);
  assert.equal(controller.renderer.stats.staticBursts, 1);
  assert.ok(controller.renderer.staticLevel > 0);
  // Reduced motion: the fade, no static.
  ({ smooth, instant } = r.counts);
  await r.frame({ reducedMotion: true });
  assert.equal(controller.transitionIsStatic, false);
  const cuts = controller.stats.cuts;
  controller.nextClip();
  for (let n = 0; n < 40 && controller.stats.cuts === cuts; n += 1) await drain();
  assert.ok(controller.stats.cuts > cuts);
  assert.equal(r.counts.instant, instant, 'reduced motion: never the instant path');
  assert.equal(controller.stats.staticCuts, 1, 'and no new static');
  // Shuffle rolls among the three.
  await r.frame();
  controller.setTransition('shuffle');
  const seen = new Set();
  for (let n = 0; n < 8; n += 1) {
    seen.add(controller.activeTransition);
    await cutOnce();
  }
  assert.ok(seen.size >= 2, [...seen].join());
  for (const id of seen) assert.ok(['smooth', 'static', 'cut'].includes(id));
  controller.destroy();
});

test('controller: a static burst follows the Conductor\'s damping', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipTransition: 'static' } });
  const { controller } = r;
  controller.setConductor({ staticScale: 0.3, deferLayer: () => false, clipTension: 0 });
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  const cuts = controller.stats.cuts;
  controller.nextClip();
  assert.ok(await r.until(() => controller.stats.cuts > cuts));
  assert.ok(controller.renderer.staticLevel <= 0.3 + 1e-9 && controller.renderer.staticLevel > 0);
  controller.setConductor({ staticScale: 0, deferLayer: () => false });
  const again = controller.stats.cuts;
  const bursts = controller.renderer.stats.staticBursts;
  controller.nextClip();
  assert.ok(await r.until(() => controller.stats.cuts > again));
  assert.equal(controller.renderer.stats.staticBursts, bursts, 'damped to nothing: no static');
  controller.destroy();
});

test('controller: the Conductor holds the bar-timed cut during a build-up and lets it go after', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipBars: 2 } });
  const { controller } = r;
  let defer = true;
  controller.setConductor({ deferLayer: (id) => defer && id === 'clips', clipTension: 1, staticScale: 1 });
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  await r.until(() => controller.decks.stagedReady);
  const cuts = controller.stats.cuts;
  for (let n = 0; n < 12; n += 1) await r.frame({ barStep: 0.5 });
  assert.equal(controller.stats.cuts, cuts, 'six bars, no cut while deferred');
  assert.ok(controller.stats.deferredTicks >= 12);
  // A build-up leans the clip in a little.
  controller.draw({ time: 1, dt: 1 / 30, zoom: 1, audio: {}, beat: {} }, null);
  defer = false;
  await r.frame({ barStep: 0.5 });
  assert.ok(await r.until(() => controller.stats.cuts > cuts, 5), 'the bars already counted cut at once');
  controller.destroy();
});

test('Bar-Locked Loops: one bar from a sure tempo, 2 s without one; clamped to 1..4 s', () => {
  assert.equal(clipLoopBarSeconds(music({ bpm: 120 })), 2);
  assert.equal(clipLoopBarSeconds(music({ bpm: 240 })), 1);
  assert.equal(clipLoopBarSeconds(music({ bpm: 30 })), 4, 'never longer than 4 s');
  assert.equal(clipLoopBarSeconds(music({ bpm: 600 })), 1, 'never shorter than 1 s');
  assert.equal(clipLoopBarSeconds(music({ confidence: 0 })), FALLBACK_BAR_S);
  assert.equal(clipLoopBarSeconds(music({ live: false })), FALLBACK_BAR_S);
  assert.equal(clipLoopBarSeconds(null), FALLBACK_BAR_S);
  assert.equal(FALLBACK_BAR_S, 2);
});

test('Bar-Locked Loops: the clip jumps back to its start every N bars, once per pass, never past its safe end', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipLoop: 2 }, musicReading: music({ bpm: 120 }) });
  const { controller } = r;
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  const decks = controller.decks;
  const video = decks.activeVideo;
  const anchor = decks.anchorTime;
  assert.ok(Number.isFinite(anchor), 'the anchor is where the clip began');
  video.time = anchor + 3.9; // 2 bars at 120 BPM = 4 s
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 0, 'not yet');
  video.time = anchor + 4.05;
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 1);
  assert.equal(video.time, anchor, 'back to the anchor');
  // A seek that has not landed yet is not asked again every frame.
  video.time = anchor + 4.2;
  video.seeking = true;
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 1, 'still seeking: no second jump');
  video.seeking = false;
  await r.frame({ ms: 10 });
  assert.equal(controller.stats.loopSeeks, 1, 'and not again inside the cooldown');
  video.time = anchor + 4.3;
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS);
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 2, 'the next pass round');
  assert.equal(video.time, anchor);
  // Off: plays on.
  controller.setLoop('off');
  const seeks = controller.stats.loopSeeks;
  video.time = anchor + 30;
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS);
  await r.frame();
  assert.equal(controller.stats.loopSeeks, seeks);
  // Turned on mid-clip: the loop starts from where the clip is now.
  controller.setLoop(1);
  assert.equal(decks.anchorTime, anchor + 30);
  controller.destroy();
});

test('Bar-Locked Loops: a short clip, a loop past the clip\'s end and reduced motion never seek; Shuffle rolls 1, 2 or 4', async () => {
  const short = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipLoop: 1 }, duration: CLIP_LOOP_MIN_CLIP_S - 0.5 });
  assert.ok(await short.until(() => short.controller.shouldDrawClip()));
  short.controller.decks.activeVideo.time = 2.4;
  await short.frame();
  assert.equal(short.controller.stats.loopSeeks, 0, 'a clip under 3 s plays on');
  short.controller.destroy();

  const nearEnd = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipLoop: 4 }, duration: 10 });
  assert.ok(await nearEnd.until(() => nearEnd.controller.shouldDrawClip()));
  const decks = nearEnd.controller.decks;
  decks.markAnchor();
  decks.activeVideo.time = 9.5;
  decks.markAnchor(); // 9.5 of 10 s: less than 0.75 s left before the safe end
  await nearEnd.frame();
  assert.equal(nearEnd.controller.stats.loopSeeks, 0, 'no loop too short to be one');
  decks.activeVideo.time = 4;
  decks.markAnchor();
  decks.activeVideo.time = 9.8; // the loop would end at 12 s: clamped to 9.75 s
  await nearEnd.frame();
  assert.equal(nearEnd.controller.stats.loopSeeks, 1);
  assert.equal(decks.activeVideo.time, 4);
  // Reduced motion: no jumps.
  decks.activeVideo.time = 9.9;
  nearEnd.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS);
  await nearEnd.frame({ reducedMotion: true });
  assert.equal(nearEnd.controller.stats.loopSeeks, 1);
  nearEnd.controller.destroy();

  const shuffled = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipLoop: 'shuffle' } });
  const rolled = new Set();
  assert.ok(await shuffled.until(() => shuffled.controller.shouldDrawClip()));
  for (let n = 0; n < 6; n += 1) {
    rolled.add(shuffled.controller.activeLoop);
    const cuts = shuffled.controller.stats.cuts;
    shuffled.controller.nextClip();
    await shuffled.until(() => shuffled.controller.stats.cuts > cuts);
  }
  for (const bars of rolled) assert.ok([1, 2, 4].includes(bars), String(bars));
  assert.ok(rolled.size >= 2, 'a fresh length per clip');
  shuffled.controller.destroy();
});

/* ---------------- 3D Overlays ---------------- */

test('3D Overlays: the Conductor holds bar-timed model changes during a build-up and draws the model back', async () => {
  const kit = panelKit({ createElement: (tag) => new FakeNodeEl(tag) });
  const draws = [];
  const flow = createModel3dController({
    ...kit,
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dBars: 2 }),
    saveSettings: () => {},
    size: () => ({ width: 640, height: 360 }),
    getArtworkUrl: () => '',
    random: seededRandom(3),
    clock: () => 0,
    deps: {
      searchModels3d: async () => [],
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {},
        draw(state, params) { draws.push(params); return true; },
      }),
    },
  });
  assert.equal(typeof flow.setConductor, 'function');
  let defer = true;
  flow.setConductor({ deferLayer: (id) => defer && id === 'model3d', model3dPullback: 0.3 });
  flow.tick({ time: 0, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 0 }); // the first frame starts it
  for (let n = 0; n < 40 && !flow.active; n += 1) await drain();
  assert.ok(flow.active);
  const before = flow.stats.changes;
  for (let n = 0; n < 12; n += 1) flow.tick({ time: n, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: n * 0.5 });
  assert.equal(flow.stats.changes, before, 'six bars, no change while deferred');
  assert.ok(Math.abs(draws.at(-1).size - MODEL3D_BASE_SCALE * 0.7) < 1e-9, 'drawn back by the pullback');
  defer = false;
  flow.setConductor({ deferLayer: () => false, model3dPullback: 0 });
  flow.tick({ time: 20, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 6.5 });
  await drain();
  assert.ok(flow.stats.changes > before, 'released: the waiting change comes');
  assert.equal('size' in draws.at(-1), false, 'no pullback: the size is the motions\' own');
  flow.destroy();
});

/* ---------------- Stage & VJ Controls: the Conductor mounted and ticked ---------------- */

function makeVj({ settings = {}, state: given = {} } = {}) {
  const vis = fakeDocWithElements();
  const { doc } = vis;
  const kit = panelKit(doc);
  let ms = 50000;
  const timers = new Map();
  let next = 0;
  const setTimer = (fn, wait) => { next += 1; timers.set(next, { fn, wait }); return next; };
  const clearTimer = (id) => timers.delete(id);
  const stage = kit.el('div', 'viz-stage');
  const panel = kit.el('div', 'viz-panel');
  const sections = [];
  const section = (label, id) => {
    const body = kit.el('div', `viz-section-body viz-${id}-body`);
    const made = { node: kit.el('div'), head: kit.el('button'), body, label };
    made.node.append(made.head, body);
    sections.push(id);
    return made;
  };
  const hud = createHud({ doc, stage, listen: kit.listen, setTimer, clearTimer, clock: () => ms });
  const state = {
    music: music(), live: true, started: true, background: false, reduced: false, overlaysOn: true, fxOn: true, shuffleOn: true, room: true,
    fired: [], saved: [], ...given,
  };
  const clips = {
    mode: 'clips', visible: true, showingClip: true, transitionIsStatic: false, conductor: null,
    next() { state.fired.push('clips'); return true; },
    nextClip() { state.fired.push('clips'); },
    setConductor(c) { this.conductor = c; },
  };
  const model3d = {
    on: true, canvas: null, conductor: null, next() { state.fired.push('model3d'); return Promise.resolve(true); }, setConductor(c) { this.conductor = c; },
  };
  const cleanups = [];
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el: kit.el, section, selectField: kit.selectField, checkField: kit.checkField, listen: kit.listen,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => state.saved.push(partial),
    setTimer, clearTimer, clock: () => ms, cleanups,
    canvas: kit.el('canvas'), clips, model3d,
    background: () => state.background,
    started: () => state.started,
    live: () => state.live,
    music: () => state.music,
    step: () => state.fired.push('scenes'),
    overlaysOn: () => state.overlaysOn,
    newOverlays: () => state.fired.push('overlays'),
    fxOn: () => state.fxOn,
    newFx: () => state.fired.push('fx'),
    reducedMotion: () => state.reduced,
    flashRoom: () => state.room,
    scenesOn: () => state.shuffleOn,
    sceneDwell: () => 30,
  });
  return {
    vj, hud, sections, state, clips, model3d, cleanups,
    frame(seconds = 1 / 30) { ms += seconds * 1000; vj.afterDraw(true); },
    destroy() { for (const fn of cleanups) fn(); hud.destroy(); },
  };
}

test('Stage & VJ Controls: "The Conductor" is a subsection before Shows; no new section, HUD buttons unchanged', () => {
  const r = makeVj();
  assert.deepEqual(r.sections, ['vj'], 'still one top-level section');
  assert.deepEqual(Object.keys(r.hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel']);
  const body = r.vj.section.body.children;
  assert.equal(body.at(-1), r.vj.trackToast.controls.node);
  assert.equal(body.at(-2), r.vj.shows.controls.node);
  assert.equal(body.at(-3), r.vj.conductorPanel.node);
  assert.equal(r.vj.conductorPanel.heading.textContent, 'The Conductor');
  assert.equal(r.clips.conductor, r.vj.conductor, 'Clip Scenes follows it');
  assert.equal(r.model3d.conductor, r.vj.conductor, '3D Overlays follows it');
  assert.equal(r.vj.conductor.mode, 'off');
  r.vj.applySettings(normalizeVisualizerExtras({ visualizerConductorMode: 'full', visualizerConductorLayers: ['clips'] }));
  assert.equal(r.vj.conductor.mode, 'full');
  assert.deepEqual(r.vj.conductor.layers, ['clips']);
  assert.equal(r.vj.conductorPanel.mode.value, 'full');
  r.destroy();
  assert.equal(r.clips.conductor, null, 'let go on destroy');
  assert.equal(r.vj.conductor.destroyed, true);
});

test('Stage & VJ Controls: Off ticks nothing; Full fires the active layers on a drop; Hold and the background block it', () => {
  const r = makeVj();
  r.frame();
  r.state.music = music({ dropCount: 1, sectionState: 'drop' });
  r.frame();
  assert.deepEqual(r.state.fired, [], 'Off: nothing');
  assert.equal(r.vj.conductor.stats.ticks, 0);
  r.vj.applySettings(normalizeVisualizerExtras({ visualizerConductorMode: 'full' }));
  r.state.music = music({ dropCount: 1 });
  r.frame();
  r.state.music = music({ dropCount: 2, sectionState: 'drop' });
  r.frame();
  assert.deepEqual(r.state.fired, ['clips'], 'the clip shows (scenes are under it): Clip Scenes on the drop');
  assert.deepEqual(r.vj.conductor.pending, ['fx', 'overlays', 'model3d']);
  // Hold cancels the staggered layers.
  r.vj.setHold(true, { announce: false });
  assert.deepEqual(r.vj.conductor.pending, []);
  for (let n = 0; n < 30; n += 1) r.frame();
  assert.deepEqual(r.state.fired, ['clips']);
  r.state.music = music({ dropCount: 3, sectionState: 'drop' });
  r.frame(2);
  assert.deepEqual(r.state.fired, ['clips'], 'Hold: no automatic Conductor cut');
  r.vj.setHold(false, { announce: false });
  // Scenes only when the scene shows and the shuffle runs.
  r.clips.showingClip = false;
  r.clips.mode = 'scenes';
  r.state.music = music({ dropCount: 3 });
  r.frame();
  r.state.music = music({ dropCount: 4, sectionState: 'drop' });
  r.frame(2);
  assert.deepEqual(r.state.fired.slice(1, 2), ['scenes']);
  // In the background (the Tuner hosts the picture): nothing.
  const fired = r.state.fired.length;
  r.vj.setBackground(true);
  r.state.background = true;
  r.state.music = music({ dropCount: 5, sectionState: 'drop' });
  r.frame(2);
  for (let n = 0; n < 20; n += 1) r.frame();
  assert.equal(r.state.fired.length, fired);
  r.destroy();
});

test('Stage & VJ Controls: a tight page flash budget staggers secondary layers on a drop', () => {
  const r = makeVj({ settings: { visualizerConductorMode: 'full', visualizerConductorLayers: ['clips', 'fx', 'overlays'] } });
  r.state.room = false;
  r.frame();
  r.state.music = music({ dropCount: 1, sectionState: 'drop' });
  r.frame();
  assert.deepEqual(r.state.fired, [], 'audit stage 3 (H6): no layer while the page budget is full');
  r.state.room = true;
  for (let n = 0; n < 20; n += 1) r.frame();
  assert.deepEqual(r.state.fired, ['clips', 'fx', 'overlays']);
  r.destroy();
});

/* ---------------- Phase 4 review regressions ---------------- */

test('guard & Conductor: 5-layer drop lands fitting staggered layers under 3.0 weight and obeys room() at retry time', () => {
  // All 5 layers active in Full mode: scenes + clips (1.9) on drop, then fx + overlays (1.0) on stagger, model3d dropped (total 2.9 <= 3.0).
  const allFive = makeConductor({ mode: 'full' });
  allFive.tick(music());
  allFive.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(allFive.fired, ['scenes', 'clips']);
  assert.deepEqual(allFive.conductor.pending, ['fx', 'overlays', 'model3d']);
  while (allFive.now < 100.1 + CONDUCTOR_STAGGER_S + 0.05) allFive.step(1 / 30, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(allFive.fired, ['scenes', 'clips', 'fx', 'overlays'], 'fx + overlays fit in remaining 1.1 weight; model3d dropped');
  assert.equal(allFive.conductor.stats.staggerFired, 2);
  assert.equal(allFive.conductor.stats.staggerDropped, 1);
  assert.ok(allFive.conductor.guard.weight(allFive.now) <= COMBINED_FLASH_LIMITS.maxWeight + 1e-9);
  assert.ok(allFive.conductor.guard.count(allFive.now) <= COMBINED_FLASH_LIMITS.maxEvents);

  // Staggered retry when flashLedger has NO room at t + 0.42s: every secondary layer is dropped.
  let room = true;
  const blockedAtRetry = makeConductor({ mode: 'full', ledger: () => room });
  blockedAtRetry.tick(music());
  blockedAtRetry.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(blockedAtRetry.fired, ['scenes', 'clips']);
  room = false;
  while (blockedAtRetry.now < 100.1 + CONDUCTOR_STAGGER_S + 0.05) {
    blockedAtRetry.step(1 / 30, music({ sectionState: 'drop', dropCount: 1 }));
  }
  assert.deepEqual(blockedAtRetry.fired, ['scenes', 'clips'], 'no secondary layer fires while page flash budget is full');
  assert.equal(blockedAtRetry.conductor.stats.staggerDropped, 3);

  // Staggered retry when rolling 1s window is already at 3 events: blocked and dropped.
  const fullWindow = createCombinedFlashGuard();
  fullWindow.planCut(10, ['overlays']);
  fullWindow.planCut(10.1, ['model3d']);
  fullWindow.planCut(10.2, ['scenes']);
  assert.equal(fullWindow.count(10.2), 3);
  const retryBlocked = fullWindow.planCut(10.42, ['fx', 'overlays'], { retry: true });
  assert.deepEqual([retryBlocked.blocked, retryBlocked.fireNow, retryBlocked.dropped], [true, [], ['fx', 'overlays']]);
  assert.equal(fullWindow.count(10.42), 3);
});

test('Conductor: non-static drop keeps staticScale at 1; backward clock jumps and stalled drops recover cleanly; !started cancels', () => {
  // Non-static drop firing clips must not zero staticScale.
  const noStatic = makeConductor({ mode: 'full', staticBurst: false, layers: ['clips'] });
  noStatic.tick(music());
  noStatic.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(noStatic.fired, ['clips']);
  assert.equal(noStatic.conductor.staticScale, 1, 'non-static drop leaves staticScale undamped');

  // Backward clock jump (< 1s) in guard clears stale future entries.
  const guard = createCombinedFlashGuard();
  guard.planCut(0.2, ['scenes']);
  guard.planCut(0.3, ['clips']);
  guard.planCut(0.4, ['clips']);
  assert.equal(guard.count(0.4), 3);
  const afterReset = guard.planCut(0.0, ['scenes']);
  assert.deepEqual([afterReset.blocked, afterReset.fireNow], [false, ['scenes']]);
  assert.equal(guard.count(0.0), 1);

  // Backward clock jump in Conductor resets cooldown, pending staggers, and deferral.
  const jumped = makeConductor({ mode: 'full' });
  jumped.tick(music());
  jumped.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(jumped.conductor.pending, ['fx', 'overlays', 'model3d']);
  jumped.conductor.tick(music({ sectionState: 'groove', dropCount: 1 }), { nowSec: 5, live: true, started: true });
  assert.deepEqual(jumped.conductor.pending, [], 'stale staggers cleared on backward clock jump');
  jumped.conductor.tick(music({ sectionState: 'drop', dropCount: 2 }), { nowSec: 5.1, live: true, started: true });
  assert.equal(jumped.conductor.stats.drops, 2, 'cooldown did not stay stuck after backward clock jump');

  // Stalled frame (>= 1.5s) arriving with a new drop cancels stale pending staggers instead of firing both on one frame.
  const stalled = makeConductor({ mode: 'full' });
  stalled.tick(music());
  stalled.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(stalled.fired, ['scenes', 'clips']);
  stalled.step(2.0, music({ sectionState: 'drop', dropCount: 2 }));
  assert.deepEqual(stalled.fired, ['scenes', 'clips', 'scenes', 'clips'], 'old staggers cancelled, not fired alongside new drop');
  assert.ok(stalled.conductor.stats.staggerCancelled >= 3);

  // !started (photosensitivity notice reopened) cancels staggers and zeros tension/pullback/deferral.
  const notice = makeConductor({ mode: 'full' });
  notice.tick(music());
  for (let n = 0; n < 30; n += 1) notice.step(1 / 30, music({ sectionState: 'build', buildAmount: 1, armed: true }));
  assert.ok(notice.conductor.model3dPullback > 0.1);
  assert.equal(notice.conductor.deferLayer('clips'), true);
  notice.step(0.1, music({ sectionState: 'drop', dropCount: 1 }));
  assert.deepEqual(notice.conductor.pending, ['fx', 'overlays', 'model3d']);
  notice.step(0.1, music({ sectionState: 'drop', dropCount: 1 }), { started: false });
  assert.deepEqual([notice.conductor.tension, notice.conductor.model3dPullback, notice.conductor.clipTension, notice.conductor.deferLayer('clips')],
    [0, 0, 0, false]);
  assert.deepEqual(notice.conductor.pending, []);
});

test('Shows: all 5 built-in Shows and empty visualizerConductorLayers round-trip through encodeShowCode/decodeShowCode safely', () => {
  for (const show of BUILTIN_SHOWS) {
    const code = encodeShowCode(show);
    const decoded = decodeShowCode(code);
    assert.equal(decoded.ok, true, show.id);
    assert.deepEqual(decoded.settings, normalizeVisualizerShowSettings(show.settings), show.id);
  }
  const custom = {
    name: 'Silent Conductor',
    settings: normalizeVisualizerShowSettings({
      visualizerClipMode: 'blend',
      visualizerClipMask: 'motion',
      visualizerClipTransition: 'static',
      visualizerClipLoop: 2,
      visualizerConductorMode: 'subtle',
      visualizerConductorLayers: [],
    }),
  };
  const round = decodeShowCode(encodeShowCode(custom));
  assert.equal(round.ok, true);
  assert.deepEqual(round.settings.visualizerConductorLayers, [], 'empty conductor layer list survives share-code round-trip');
  assert.deepEqual([round.settings.visualizerClipMask, round.settings.visualizerClipTransition, round.settings.visualizerClipLoop, round.settings.visualizerConductorMode],
    ['motion', 'static', 2, 'subtle']);
});

test('renderer & controller: GLSL guards u_resolution.x, sanitizes non-finite uniforms, clears static on noteCut/contextLost/reducedMotion', async () => {
  assert.ok(CLIP_FRAGMENT.includes('float screen = max(u_resolution.x, 1.0) / max(u_resolution.y, 1.0);'));
  assert.ok(CLIP_FRAGMENT.includes('float aspect = max(u_resolution.x, 1.0) / max(u_resolution.y, 1.0);'));
  const gl = new FakeGL();
  const renderer = createClipRenderer({ gl });
  renderer.upload(fakeVideoFrame(), 1);
  renderer.staticBurst(1);
  assert.ok(renderer.staticLevel > 0);
  renderer.noteCut();
  assert.equal(renderer.staticLevel, 0, 'noteCut clears leftover static before a non-static cut');
  renderer.staticBurst(1);
  renderer.clearStatic();
  assert.equal(renderer.staticLevel, 0, 'clearStatic drops static immediately');
  renderer.staticBurst(1);
  renderer.draw(null, {
    width: 64, height: 36, time: Number.POSITIVE_INFINITY, dt: Number.NaN, style: Number.NaN, zoom: Number.POSITIVE_INFINITY,
    pan: [Number.NaN, Number.POSITIVE_INFINITY], audio: { bass: Number.NaN }, beat: { kick: Number.POSITIVE_INFINITY }, trip: Number.NaN, luma: Number.NaN,
  });
  assert.deepEqual(gl.uniforms.get('u_time'), [0]);
  assert.deepEqual(gl.uniforms.get('u_zoom'), [1]);
  assert.deepEqual(gl.uniforms.get('u_pan'), [0, 0]);
  renderer.contextLost();
  assert.equal(renderer.staticLevel, 0, 'contextLost clears static');
  renderer.destroy();

  // Controller clears in-flight static burst when reduced motion engages.
  const r = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipTransition: 'static' } });
  assert.ok(await r.until(() => r.controller.shouldDrawClip()));
  const cuts = r.controller.stats.cuts;
  r.controller.nextClip();
  assert.ok(await r.until(() => r.controller.stats.cuts > cuts));
  assert.ok(r.controller.renderer.staticLevel > 0);
  await r.frame({ reducedMotion: true });
  assert.equal(r.controller.renderer.staticLevel, 0, 'reducedMotion clears any static burst in flight');
  r.controller.destroy();
});

test('Bar-Locked Loops: waits for currentTime to settle (no seek-spam), keeps looping under Hold, and manual Play refreshes anchor', async () => {
  const r = makeController({ settings: { visualizerClipMode: 'clips', visualizerClipLoop: 2, visualizerClipBars: 2 }, musicReading: music({ bpm: 120 }) });
  const { controller } = r;
  assert.ok(await r.until(() => controller.shouldDrawClip()));
  const video = controller.decks.activeVideo;
  const anchor = controller.decks.anchorTime;

  // Simulate an async or non-seekable stream where currentTime does NOT drop below loopEnd immediately.
  const originalSetter = Object.getOwnPropertyDescriptor(FakeVideo.prototype, 'currentTime').set;
  let ignoreSeek = true;
  Object.defineProperty(video, 'currentTime', {
    configurable: true,
    get() { return this.time; },
    set(value) {
      this.seeks.push(value);
      if (!ignoreSeek) originalSetter.call(this, value);
    },
  });
  video.time = anchor + 4.1;
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 1, 'initial seek attempted');
  // Even past the 300ms cooldown, do not spam seeks while currentTime has not settled below loopEnd.
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS * 3);
  await r.frame();
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS * 3);
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 1, 'no seek-spam before currentTime settles back near anchor');
  // Once currentTime actually settles back near anchor and plays forward again, looping resumes.
  ignoreSeek = false;
  video.time = anchor + 0.2;
  await r.frame();
  video.time = anchor + 4.2;
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS);
  await r.frame();
  assert.equal(controller.stats.loopSeeks, 2);
  assert.equal(video.time, anchor);

  // Hold keeps Bar-Locked Loops running on beat without auto-advancing to the next clip.
  const activeBeforeHold = controller.decks.activeClip.id;
  const cutsBeforeHold = controller.stats.cuts;
  for (let n = 0; n < 8; n += 1) {
    r.timers.advance(33);
    controller.tick({ time: 50 + n, dt: 1 / 30, still: false, live: true, zoom: 1, audio: {}, beat: {} }, { bars: 20 + n, hold: true });
    await drain();
  }
  assert.equal(controller.decks.activeClip.id, activeBeforeHold, 'Hold prevents clip auto-advance');
  assert.equal(controller.stats.cuts, cutsBeforeHold);
  video.time = anchor + 4.1;
  r.timers.advance(CLIP_LOOP_SEEK_COOLDOWN_MS);
  controller.tick({ time: 99, dt: 1 / 30, still: false, live: true, zoom: 1, audio: {}, beat: {} }, { bars: 40, hold: true });
  await drain();
  assert.equal(controller.stats.loopSeeks, 3, 'Hold still loops the active clip on beat');
  assert.equal(video.time, anchor);

  // Manual playClip on the active clip updates anchorTime to its current position.
  video.time = anchor + 15;
  await controller.playClip(controller.decks.activeClip);
  assert.equal(controller.decks.anchorTime, anchor + 15, 'manual Play refreshes loop anchor');
  controller.destroy();
});

/* ---------------- Sources: guardrails ---------------- */

test('sources: ASCII only in the new module and the edited lines; index.js under its budget; vendor untouched', () => {
  for (const file of ['src/visualizer/conductor.js', 'src/visualizer/clip-renderer.js', 'src/visualizer/clip-controller.js',
    'src/visualizer/clip-decks.js', 'src/visualizer/clip-panel.js', 'src/visualizer/vj-controls.js']) {
    const text = read(file);
    assert.match(text, /^[\x09\x0a\x0d\x20-\x7e]*$/, `${file} is ASCII`);
    assert.doesNotMatch(text.replace(/\r\n/g, ''), /[\r\n]/, `${file}: CRLF line ends`);
  }
  const lines = (read('src/visualizer/index.js').match(/\n/g) || []).length;
  assert.ok(lines <= 3268, `index.js has ${lines} lines`);
  assert.doesNotMatch(read('src/visualizer/conductor.js'), /from '\.\/vendor\//);
});
