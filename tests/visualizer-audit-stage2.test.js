import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeVisualizerExtras } from '../src/lib/visualizer-settings.js';
import { normalizeSettings } from '../src/lib/state.js';
import { createBarTransport, createReactorBridge } from '../src/visualizer/reactor.js';
import { createVisualizerLoop } from '../src/visualizer/loop.js';
import { createDriftClock } from '../src/visualizer/drift.js';
import { createVjQuantizer } from '../src/visualizer/vj-controls.js';
import { createBoundaryWatch, downbeatCredible } from '../src/visualizer/track-toast.js';
import { createShows } from '../src/visualizer/shows.js';
import { createFlashGate } from '../src/visualizer/overlay-layer.js';
import { createOverlaySyncGrid, overlayTriggerRaw } from '../src/visualizer/overlay-sync.js';
import { createOverlayReroll } from '../src/visualizer/overlay-controller.js';
import { createFxReroll } from '../src/visualizer/fx-density.js';
import { createClipDecks } from '../src/visualizer/clip-decks.js';
import { CLIP_LOOP_END_MARGIN_S, CLIP_LOOP_SEEK_COOLDOWN_MS, createClipController } from '../src/visualizer/clip-controller.js';
import { createModel3dController } from '../src/visualizer/model3d-controller.js';
import { createModel3dRenderer } from '../src/visualizer/model3d-renderer.js';
import { evaluateRig } from '../src/visualizer/model3d-rig.js';
import { buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createChoreography } from '../src/visualizer/choreography.js';
import { createSongStructure } from '../src/visualizer/structure.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { createClockHarness, fakeVisibilityDoc } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion,
} from './helpers/visualizer-fakes.js';
import { fakeMusic } from './helpers/fake-music.js';
import { play, signalFrames, song } from './helpers/song-sim.js';

/* Beat Reactor & Visualizer audit, Stage 2: monotonic crossing counters and
   the 15 frames a second latch (reactor.js, loop.js), credible downbeats
   (vj-controls.js, track-toast.js, shows.js), overlays on the musical clock
   (overlay-layer.js, overlay-sync.js), the musical bar transport for clips,
   3D, re-rolls and the dance (reactor.js createBarTransport,
   clip-controller.js, model3d-renderer.js, model3d-rig.js), the render
   state's phrase and reduced motion (scene-renderer.js), one BPM and the
   searching clock's colour-travel guard (choreography.js, structure.js).
   No GPU; fake clocks. */

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lines = (file) => (read(file).match(/\n/g) || []).length;
const drain = async (rounds = 60) => {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
};
const TICK = 1 / 30;

/** A reading as reactor.js music() gives it, the clock locked and sure of beat 1. */
const locked = (beats, beatInBar, barCount, extra = {}) => ({
  live: true, confidence: 0.9, beats, beatInBar, barCount, barCrossed: false, clockState: 'locked', phaseConfidence: 0.6,
  downbeatLocked: true, ...extra,
});
/** A searching clock's reading: its bars run free (phaseConfidence 0). */
const searching = (beats, extra = {}) => ({
  live: true, confidence: 0.9, beats, beatInBar: 1, barCrossed: true, clockState: 'searching', phaseConfidence: 0, ...extra,
});

/* ---------------- 1. Counters and the draw latch (reactor.js) ---------------- */

/** Runs `seconds` of 30 Hz react() ticks (silence: the clocks run free),
 *  every other tick only heard (state.reactOnly), and records each tick's
 *  own crossings and what each drawn tick saw. */
function latchRun(bridge, seconds, { from = 0, state = { audio: {}, beat: {} } } = {}) {
  const ticks = [];
  const draws = [];
  let pending = { beat: false, bar: false, phrase: false };
  for (let index = 0; index < Math.round(seconds / TICK); index += 1) {
    const now = from + (index + 1) * TICK;
    const reactOnly = index % 2 === 0;
    state.reactOnly = reactOnly;
    bridge.react(state, null, now, TICK);
    state.reactOnly = false;
    const music = bridge.music();
    const tick = {
      reactOnly, beat: music.beatCrossed, bar: music.barCrossed, phrase: music.phraseCrossed,
      beatCount: music.beatCount, barCount: music.barCount, phraseTotal: music.phraseTotal, locked: music.downbeatLocked,
    };
    ticks.push(tick);
    pending = { beat: pending.beat || tick.beat, bar: pending.bar || tick.bar, phrase: pending.phrase || tick.phrase };
    if (!reactOnly) {
      const view = bridge.drawMusic();
      draws.push({
        expected: pending,
        state: { beat: state.beatCrossed, bar: state.barCrossed, phrase: state.phraseCrossed },
        view: { beat: view.beatCrossed, bar: view.barCrossed, phrase: view.phraseCrossed },
        perTick: { bar: tick.bar, phrase: tick.phrase },
      });
      pending = { beat: false, bar: false, phrase: false };
    }
  }
  return { ticks, draws, state };
}

test('1a. counters: beatCount, barCount and phraseTotal count every crossing and never go back, not even through a hard reset', () => {
  const bridge = createReactorBridge();
  const first = latchRun(bridge, 20);
  const music = bridge.music();
  for (const field of ['beatCount', 'barCount', 'phraseTotal', 'beatCrossed', 'downbeatLocked', 'clockLeads']) assert.ok(field in music, field);
  assert.equal(music.barCount, first.ticks.filter((tick) => tick.bar).length, 'one count per bar crossing');
  assert.equal(music.phraseTotal, first.ticks.filter((tick) => tick.phrase).length, 'one count per phrase crossing');
  assert.equal(music.beatCount, first.ticks.filter((tick) => tick.beat).length, 'one count per whole beat of the spliced count');
  // Silence: the clocks run on at 120 BPM (a beat every 0.5 s, a bar every 2 s).
  assert.ok(Math.abs(music.beatCount - 40) <= 1, `${music.beatCount} beats in 20 s`);
  assert.ok(Math.abs(music.barCount - 10) <= 1, `${music.barCount} bars in 20 s`);
  for (let index = 1; index < first.ticks.length; index += 1) {
    for (const key of ['beatCount', 'barCount', 'phraseTotal']) assert.ok(first.ticks[index][key] >= first.ticks[index - 1][key], key);
  }
  // A hard reset (a new item) forgets the tempo, never the counts.
  const before = { beats: music.beatCount, bars: music.barCount, phrases: music.phraseTotal };
  bridge.resetMusic({ hard: true });
  assert.deepEqual([music.beatCount, music.barCount, music.phraseTotal], [before.beats, before.bars, before.phrases]);
  latchRun(bridge, 4, { from: 20 });
  assert.ok(bridge.music().beatCount > before.beats && bridge.music().barCount > before.bars, 'they count on from there');
  bridge.resetMusic({ hard: false });
  assert.ok(bridge.music().barCount >= before.bars);
});

test('1b. 15 frames a second: a crossing on a tick that is only heard reaches the next draw (state and drawMusic), once; music() stays per tick', () => {
  const bridge = createReactorBridge();
  const { draws, ticks } = latchRun(bridge, 30);
  assert.ok(draws.length >= 440, `${draws.length} draws`);
  for (const draw of draws) {
    assert.equal(draw.view.bar, draw.expected.bar, 'drawMusic().barCrossed: every bar since the last draw');
    assert.equal(draw.view.beat, draw.expected.beat, 'drawMusic().beatCrossed');
    assert.equal(draw.view.phrase, draw.expected.phrase, 'drawMusic().phraseCrossed');
    assert.equal(draw.state.bar, draw.expected.bar, 'state.barCrossed');
    assert.equal(draw.state.beat, draw.expected.beat, 'state.beatCrossed');
    assert.equal(draw.state.phrase, false, 'a searching clock\'s phrase never reaches the render state');
  }
  const caught = draws.filter((draw) => draw.view.bar && !draw.perTick.bar);
  assert.ok(caught.length >= 3, `bars that crossed on a heard-only tick and were latched: ${caught.length}`);
  const heardOnlyBars = ticks.filter((tick) => tick.reactOnly && tick.bar).length;
  assert.equal(caught.length, heardOnlyBars, 'every one of them');
  assert.equal(draws.filter((draw) => draw.view.bar).length, ticks.filter((tick) => tick.bar).length, 'each bar seen by exactly one draw');
  assert.equal(ticks.some((tick) => tick.locked), false, 'searching: beat 1 is never credible');
});

test('1c. consumeDrawLatches clears at once; a plain react() caller (no reactOnly) keeps per-tick crossings', () => {
  const bridge = createReactorBridge();
  const state = { audio: {}, beat: {} };
  let now = 0;
  let latched = false;
  for (let index = 0; index < 200 && !latched; index += 1) {
    now += TICK;
    state.reactOnly = true;
    bridge.react(state, null, now, TICK);
    latched = bridge.latch.bar;
  }
  assert.ok(latched, 'a bar latched on a heard-only tick');
  assert.equal(bridge.drawMusic().barCrossed, true);
  bridge.consumeDrawLatches();
  assert.equal(bridge.drawMusic().barCrossed, false, 'consumed');
  // Without the loop's flag every tick counts as drawn: the latch lasts one tick.
  const plain = { audio: {}, beat: {} };
  const fresh = createReactorBridge();
  let crossings = 0;
  let shown = 0;
  for (let index = 0; index < 400; index += 1) {
    fresh.react(plain, null, (index + 1) * TICK, TICK);
    if (fresh.music().barCrossed) crossings += 1;
    if (plain.barCrossed) shown += 1;
    assert.equal(plain.barCrossed, fresh.music().barCrossed);
  }
  assert.ok(crossings > 0 && crossings === shown);
});

test('1d. a locked song at 30 ticks a second, every other drawn: downbeatLocked, every musical phrase reaches state.phraseCrossed, one BPM', () => {
  const bridge = createReactorBridge();
  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 40 }] });
  const toSignal = signalFrames();
  const state = { audio: {}, beat: {} };
  let index = 0;
  let pendingLive = false;
  let livePhrases = 0;
  let drawnPhrases = 0;
  let wasLocked = false;
  let downbeat = 0;
  play(track, {
    fps: 30,
    each(now, dt, frame) {
      const reactOnly = index % 2 === 0;
      index += 1;
      state.reactOnly = reactOnly;
      bridge.react(state, toSignal(now, frame), now, dt);
      const c = bridge.musicalClock.state;
      if (c.phraseCrossed && c.clockState !== 'searching') { pendingLive = true; livePhrases += 1; }
      const music = bridge.music();
      if (music.downbeatLocked) downbeat += 1;
      assert.equal(music.downbeatLocked, c.clockState === 'locked' && c.phaseConfidence > 0);
      wasLocked ||= music.clockState === 'locked';
      if (!reactOnly) {
        assert.equal(state.phraseCrossed, pendingLive, 'the drawn frame sees the musical phrase');
        if (state.phraseCrossed) drawnPhrases += 1;
        pendingLive = false;
      }
    },
  });
  assert.ok(wasLocked, 'the clock locked');
  assert.ok(downbeat > 300, `downbeatLocked on ${downbeat} ticks`);
  assert.ok(livePhrases >= 3, `${livePhrases} musical phrases`);
  // (One on the very last tick, a heard-only one, has no draw after it yet.)
  assert.equal(drawnPhrases + (pendingLive ? 1 : 0), livePhrases, 'none lost between drawn frames');
  // One tempo: music().bpm, data-bpm's reportedBpm and the debug strip agree.
  const music = bridge.music();
  assert.equal(bridge.reportedBpm(), music.bpm);
  assert.equal(bridge.snapshot().bpm, bridge.reportedBpm());
  assert.ok(Math.abs(bridge.reportedBpm() - 128) < 1.5, `${bridge.reportedBpm()} BPM`);
  assert.equal(music.clockLeads, true);
});

/* ---------------- 1e. The real loop at 15 frames a second ---------------- */

function makeLoopRig({ reduced = false } = {}) {
  const h = createClockHarness();
  const vis = fakeVisibilityDoc();
  const motion = fakeMotion(reduced);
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
  const bridge = createReactorBridge();
  const ticks = [];
  const draws = [];
  let pending = false;
  const loop = createVisualizerLoop({
    signal,
    fps: 15,
    doc: vis.doc,
    win: motion.win,
    react: (state, frame, nowSec, dt) => {
      bridge.react(state, frame, nowSec, dt);
      const bar = bridge.music().barCrossed;
      ticks.push({ reactOnly: state.reactOnly, bar });
      pending ||= bar;
    },
    draw: (state) => {
      draws.push({
        bar: state.barCrossed, view: bridge.drawMusic().barCrossed, expected: pending, reducedMotion: state.reducedMotion, still: state.still,
      });
      pending = false;
    },
    ...h.io,
  });
  return { h, signal, loop, motion, bridge, ticks, draws };
}

test('1e. the loop at 15 fps marks the heard-only ticks (state.reactOnly) and every bar reaches a draw; state.reducedMotion is live', () => {
  const rig = makeLoopRig();
  rig.loop.start();
  rig.signal.refresh();
  rig.h.run(12000);
  assert.ok(rig.loop.stats.reactOnly > 100, `${rig.loop.stats.reactOnly} heard-only ticks`);
  assert.ok(rig.ticks.some((tick) => tick.reactOnly === true) && rig.ticks.some((tick) => tick.reactOnly === false));
  const live = rig.draws.filter((draw) => !draw.still);
  assert.ok(live.length > 100);
  for (const draw of live) {
    assert.equal(draw.bar, draw.expected, 'state.barCrossed');
    assert.equal(draw.view, draw.expected, 'drawMusic().barCrossed');
    assert.equal(draw.reducedMotion, false);
  }
  const bars = rig.ticks.filter((tick) => tick.bar).length;
  assert.ok(bars >= 4);
  assert.equal(live.filter((draw) => draw.bar).length, bars, 'no bar lost between drawn frames');
  assert.ok(rig.ticks.some((tick) => tick.reactOnly && tick.bar), 'some crossed on a heard-only tick');
  // Reduce Motion turned on mid-session: the still picture says so; off again: moving, and it says so.
  rig.motion.set(true);
  assert.equal(rig.draws.at(-1).still, true);
  assert.equal(rig.draws.at(-1).reducedMotion, true);
  assert.equal(rig.draws.at(-1).bar, false, 'a still picture carries no crossing');
  rig.motion.set(false);
  rig.signal.refresh();
  rig.h.run(1000);
  assert.equal(rig.draws.at(-1).reducedMotion, false);
  assert.equal(rig.draws.at(-1).still, false);
  rig.loop.destroy();
});

/* ---------------- 2. Credible downbeats: VJ, Track Toast, Shows ---------------- */

test('2a. downbeatCredible: the reactor\'s downbeatLocked first; else phaseConfidence and a clock that is not searching', () => {
  assert.equal(downbeatCredible(null), false);
  assert.equal(downbeatCredible(locked(4, 1, 1)), true);
  assert.equal(downbeatCredible(locked(4, 1, 1, { downbeatLocked: false })), false, 'downbeatLocked wins over the rest');
  assert.equal(downbeatCredible(searching(4)), false);
  assert.equal(downbeatCredible({ beats: 4, beatInBar: 1, clockState: 'searching' }), false);
  assert.equal(downbeatCredible({ beats: 4, beatInBar: 1, phaseConfidence: 0 }), false);
  assert.equal(downbeatCredible({ beats: 4, beatInBar: 1, clockState: 'coasting', phaseConfidence: 0.3 }), true);
  assert.equal(downbeatCredible({ live: true, confidence: 0.9, beats: 4, beatInBar: 1 }), true, 'a bare count with beatInBar (the earlier readings)');
});

test('2b. VJ quantizer: a searching clock\'s free-running bar is no downbeat (the 4-beat count stands in); locked, the bar count fires at 15 fps', () => {
  const fired = [];
  const q = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
  q.request('scene', () => fired.push('a'), { nowMs: 0, music: searching(5.2) });
  assert.equal(q.tick(searching(5.4), { nowMs: 10 }), 0, 'barCrossed on a searching clock: not a downbeat');
  assert.equal(q.tick(searching(6.1), { nowMs: 20 }), 0, 'beatInBar 1 on a searching clock: not a downbeat');
  assert.equal(q.tick(searching(7.9, { barCrossed: false, beatInBar: 4 }), { nowMs: 30 }), 0);
  assert.equal(q.tick(searching(8.05), { nowMs: 40 }), 1, 'the beat count\'s own bar');
  assert.deepEqual(fired, ['a']);
  // Locked and sure: a crossing missed by the drawn frames still lands, by the count.
  q.request('fx', () => fired.push('b'), { nowMs: 50, music: locked(11.2, 4, 10) });
  assert.equal(q.tick(locked(11.6, 4, 10), { nowMs: 60 }), 0);
  assert.equal(q.tick(locked(11.95, 4, 11), { nowMs: 70 }), 1, 'the musical bar crossed between frames: flag gone, count moved on');
  assert.deepEqual(fired, ['a', 'b']);
  // Locked but not sure of beat 1 (downbeatLocked false): its bar crossing waits for the count's own bar.
  q.request('clip', () => fired.push('c'), { nowMs: 80, music: locked(13.2, 2, 12, { downbeatLocked: false }) });
  assert.equal(q.tick(locked(13.5, 2, 13, { downbeatLocked: false, barCrossed: true }), { nowMs: 90 }), 0);
  assert.equal(q.tick(locked(14.1, 1, 13, { downbeatLocked: false }), { nowMs: 100 }), 0);
  assert.equal(q.tick(locked(16.02, 3, 13, { downbeatLocked: false }), { nowMs: 110 }), 1);
  assert.deepEqual(fired, ['a', 'b', 'c']);
});

test('2c. Track Toast\'s boundary watch: searching bars never bring the card in; locked bars and phrases by their counts', () => {
  const down = createBoundaryWatch('downbeat');
  down.arm(searching(4.2));
  assert.equal(down.step(searching(4.6)), false, 'same beat, barCrossed: not credible');
  assert.equal(down.step(searching(5.1)), false, 'beatInBar 1 on a searching clock');
  assert.equal(down.step(searching(6.1, { barCount: 9 })), false, 'a searching bar count moving on');
  assert.equal(down.step(searching(8.0)), true, 'the 4-beat count');
  const sure = createBoundaryWatch('downbeat');
  sure.arm(locked(13.2, 2, 3));
  assert.equal(sure.step(locked(13.5, 2, 3)), false);
  assert.equal(sure.step(locked(13.9, 2, 4)), true, 'the bar count moved on between frames');
  assert.equal(sure.step(locked(14.2, 2, 4)), false, 'once');
  // Phrases: the phrase count while beat 1 is credible; else the 16-beat count.
  const phrase = createBoundaryWatch('phrase');
  phrase.arm(locked(20.5, 1, 5, { barInPhrase: 2, phraseTotal: 1 }));
  assert.equal(phrase.step(locked(21.5, 2, 5, { barInPhrase: 2, phraseTotal: 1 })), false);
  assert.equal(phrase.step(locked(22.5, 3, 5, { barInPhrase: 2, phraseTotal: 2 })), true, 'a phrase crossed between frames');
  const free = createBoundaryWatch('phrase');
  free.arm(searching(17.5, { barInPhrase: 4, phraseTotal: 1 }));
  assert.equal(free.step(searching(18.5, { barInPhrase: 5, phraseTotal: 2 })), false, 'a searching phrase: not credible');
  assert.equal(free.step(searching(32.1, { barInPhrase: 5, phraseTotal: 2 })), true, 'the 16-beat count');
});

/* Shows (shows.js) count bars with the same watch, once a drawn frame. */
function makeShows(settings) {
  const h = createClockHarness();
  const { doc } = fakeDocWithElements();
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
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
  let current = normalizeSettings(settings);
  const env = { music: null };
  let shows = null;
  shows = createShows({
    doc,
    el,
    listen: (target, name, fn, options) => target.addEventListener(name, fn, options),
    selectField,
    checkField,
    extras: normalizeVisualizerExtras(current),
    getSettings: () => current,
    saveSettings: (partial) => { current = normalizeSettings({ ...current, ...partial }); shows?.applySettings(normalizeVisualizerExtras(current)); },
    setTimer: h.io.setTimer,
    clearTimer: h.io.clearTimer,
    clock: h.io.clock,
    background: () => false,
    started: () => true,
    held: () => false,
    live: () => true,
    music: () => env.music,
    announce: () => {},
    random: seededRandom(3),
    getTrackInfo: () => null,
    subscribeTrackInfo: () => () => {},
    win: {},
  });
  /** `ms` at 15 frames a second; `reading(ms)` the music then. */
  async function run(ms, reading) {
    const end = h.now + ms;
    while (h.now < end) {
      h.run(1000 / 15);
      env.music = reading(h.now);
      shows.tick();
      await drain(4);
    }
  }
  return { shows, run, h };
}

test('2d. Shows: at 15 fps a locked bar count is never missed (no flag, no beat 1 seen); a searching clock\'s double-speed bars do not count', async () => {
  // 120 BPM; the drawn frames never see barCrossed or beatInBar 1: only the count says a bar went by.
  const sure = (ms) => {
    const beats = ms / 500;
    return locked(beats, 2, Math.floor(beats / 4));
  };
  const a = makeShows({ visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' });
  await a.run(16 * 2000 - 600, sure);
  assert.equal(a.shows.stats.rotations, 0, 'not before 16 bars');
  await a.run(1200, sure);
  assert.equal(a.shows.stats.rotations, 1, 'on the 16th bar');
  a.shows.destroy();
  // A searching clock whose free-running bars come every 2 beats: not counted; the 4-beat count is.
  const bogus = (ms) => {
    const beats = ms / 500;
    return searching(beats, { beatInBar: 2, barCount: Math.floor(beats / 2), barCrossed: true });
  };
  const b = makeShows({ visualizerShowShuffle: true, visualizerShowShuffleCadence: 'bars16' });
  await b.run(10 * 2000, bogus);
  assert.equal(b.shows.stats.rotations, 0, 'the bogus bars did not count (they would have made 20 by now)');
  await b.run(7 * 2000, bogus);
  assert.equal(b.shows.stats.rotations, 1, 'the beat count\'s bars did');
  b.shows.destroy();
});

/* ---------------- 3. Overlays on the musical clock ---------------- */

function fakeReactor() {
  const counts = {
    kick: 0, snare: 0, hat: 0, beat: 0, bar: 0, drop: 0,
  };
  const r = {
    clock: 0,
    hit(type) { counts[type] += 1; },
    reactor: {
      getTrigger: (type) => ({ live: true, count: counts[type] }),
      getClock: () => r.clock,
      getBeatClock: () => 999,
    },
  };
  return r;
}

/** The musical clock at `beats` (60 BPM: the grid lets every beat through). */
const clockAt = (beats, extra = {}) => {
  const whole = Math.floor(beats);
  return {
    live: true, bpm: 60, beats, beatPhase: beats - whole, bar: Math.floor(whole / 4), beatInBar: (whole % 4) + 1,
    clockState: 'locked', clockLeads: true, downbeatLocked: true, beatCount: whole, barCount: Math.floor(whole / 4), ...extra,
  };
};

test('3a. overlays: beat and bar triggers come from the musical clock while it leads; kick stays the Beat Reactor\'s; getBeatClock is the spliced count', () => {
  const r = fakeReactor();
  let m = clockAt(4.02);
  const gate = createFlashGate({ reactor: () => r.reactor, charge: () => true, sources: () => null, music: () => m });
  assert.equal(gate.getTrigger('beat').count, 0);
  assert.equal(gate.getTrigger('bar').count, 0);
  assert.equal(gate.getBeatClock(), 4.02, 'the spliced beats, not the Beat Reactor\'s 999');
  r.hit('beat'); r.hit('beat');
  r.clock = 0.5;
  assert.equal(gate.getTrigger('beat').count, 0, 'the Beat Reactor\'s own beats do not fire while the clock leads');
  m = clockAt(5.03);
  r.clock = 1.1;
  assert.equal(gate.getTrigger('beat').count, 1, 'the musical beat');
  m = clockAt(8.02);
  r.clock = 4.1;
  assert.equal(gate.getTrigger('beat').count, 2, 'three beats between frames: one hit');
  assert.equal(gate.getTrigger('bar').count, 1, 'the musical bar');
  r.hit('kick');
  assert.equal(gate.getTrigger('kick').count, 0, 'first read seeds');
  r.hit('kick');
  r.clock = 5.2;
  m = clockAt(9.01);
  assert.equal(gate.getTrigger('kick').count, 1, 'kick: the Beat Reactor\'s, on the grid');
  // The clock lets go: beats from the Beat Reactor again, the switch itself no hit.
  m = clockAt(10.01, { clockLeads: false, clockState: 'searching' });
  r.clock = 6.3;
  assert.equal(gate.getTrigger('beat').count, 2, 'a change of source is not a hit');
  r.hit('beat');
  r.clock = 7.4;
  m = clockAt(11.01, { clockLeads: false, clockState: 'searching' });
  assert.equal(gate.getTrigger('beat').count, 3, 'the Beat Reactor\'s beat');
  m = null;
  assert.equal(gate.getBeatClock(), 999, 'no reading: the Beat Reactor\'s count');
});

test('3b. overlays: locked without a sure beat 1, a Beat Reactor bar passes only on one of the clock\'s beats', () => {
  const r = fakeReactor();
  let m = clockAt(12.02, { downbeatLocked: false });
  const gate = createFlashGate({ reactor: () => r.reactor, charge: () => true, sources: () => null, music: () => m });
  assert.equal(gate.getTrigger('bar').count, 0);
  r.hit('bar');
  m = clockAt(13.5, { downbeatLocked: false });
  r.clock = 1.5;
  assert.equal(gate.getTrigger('bar').count, 0, 'half a beat off the clock: refused');
  assert.equal(gate.stats.offGrid, 1);
  r.hit('bar');
  m = clockAt(16.03, { downbeatLocked: false });
  r.clock = 4;
  assert.equal(gate.getTrigger('bar').count, 1, 'on a beat: passes');
  // No meter (searching): as before, a bar passes.
  const grid = createOverlaySyncGrid();
  assert.equal(grid.admits('bar', clockAt(13.5, { clockState: 'searching' }), 1), true);
  assert.equal(grid.admits('bar', clockAt(13.5), 1, true), true, 'from the clock itself: already on its grid');
  // overlayTriggerRaw: the source and its reset.
  const slot = { raw: 5 };
  assert.deepEqual(overlayTriggerRaw(slot, 'bar', clockAt(20.1), null), { live: true, count: 5 });
  assert.equal(slot.source, 'clock');
  assert.equal(slot.raw, null, 'a new source starts afresh');
  assert.equal(overlayTriggerRaw(slot, 'kick', clockAt(20.1), r.reactor).count, 0);
  assert.equal(slot.source, 'reactor');
});

/* ---------------- 4. The musical bar transport ---------------- */

test('4a. the bar transport at 180 BPM: 45 bars a minute, no 150 BPM ceiling and no 32-bar wrap; silence carries on on the drift clock', () => {
  const transport = createBarTransport();
  const drift = createDriftClock();
  let beats = 0;
  let last = -1;
  let driftWraps = 0;
  let driftLast = 0;
  for (let index = 0; index < 80 * 30; index += 1) {
    beats += TICK * 3;
    drift.step(TICK, 180);
    if (drift.bars < driftLast) driftWraps += 1;
    driftLast = drift.bars;
    const bars = transport.step({ live: true, beats }, drift.bars);
    assert.ok(bars >= last, 'never back');
    last = bars;
  }
  assert.ok(Math.abs(transport.bars - (beats - TICK * 3) / 4) < 1e-9, `${transport.bars} bars after 80 s at 180 BPM`);
  assert.ok(transport.bars > 59.9 && transport.bars < 60, 'about 60 bars in 80 s');
  assert.equal(transport.beats, transport.bars * 4);
  assert.ok(driftWraps >= 1, 'the drift clock wrapped meanwhile');
  // Silence: the drift clock's bars, wrap-aware.
  const quiet = createBarTransport();
  quiet.step({ live: false, beats: 10 }, 31.9);
  assert.ok(Math.abs(quiet.step({ live: false, beats: 10 }, 0.1) - 0.2) < 1e-9, 'across the drift clock\'s wrap');
  assert.ok(Math.abs(quiet.step(null, 0.3) - 0.4) < 1e-9);
  // Live again: on from there with the beats, no jump.
  const at = quiet.bars;
  quiet.step({ live: true, beats: 500 }, 0.5);
  assert.equal(quiet.bars, at, 'the first live frame sets its beat mark');
  quiet.step({ live: true, beats: 502 }, 0.6);
  assert.ok(Math.abs(quiet.bars - at - 0.5) < 1e-9);
  quiet.reset();
  assert.equal(quiet.bars, 0);
});

test('4b. FX and overlay re-rolls count real musical bars at 180 BPM: every 8 bars, on time, across the 32-bar mark', () => {
  const transport = createBarTransport();
  const fx = createFxReroll();
  const overlays = createOverlayReroll();
  let beats = 0;
  const fxAt = [];
  const ovAt = [];
  for (let index = 0; index < 90 * 30; index += 1) {
    beats += TICK * 3;
    const bars = transport.step({ live: true, beats }, 0);
    if (fx.step(bars, true, 8)) fxAt.push(index * TICK);
    if (overlays.step(bars, true, 8)) ovAt.push(index * TICK);
  }
  // 8 bars at 180 BPM: 32 beats, 10.67 s.
  assert.ok(fxAt.length >= 7, `${fxAt.length} re-rolls`);
  for (let index = 1; index < fxAt.length; index += 1) assert.ok(Math.abs(fxAt[index] - fxAt[index - 1] - 32 / 3) < 0.05, `${fxAt[index] - fxAt[index - 1]} s`);
  assert.deepEqual(ovAt, fxAt);
});

/* Clip Scenes (clip-controller.js) as the tab drives it. */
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

function nodeKit(make) {
  const el = (tag, className, attributes = {}, text) => {
    const node = make(tag);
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
  return {
    el, selectField, checkField, listen: (target, name, fn) => target.addEventListener(name, fn), section: { body: el('div', 'viz-section-body') },
  };
}

const card = (id) => ({
  id, source: 'internet-archive', title: `Clip ${id}`, url: '', identifier: id, thumb: '',
});

function makeClips(settings, music) {
  const videos = [];
  const doc = {
    createElement(tag) {
      if (tag === 'video') {
        const video = new FakeVideo();
        videos.push(video);
        return video;
      }
      return new FakeNodeEl(tag);
    },
  };
  let now = 1000;
  const gl = new FakeGL();
  gl.blendEquation = () => {};
  gl.blendFuncSeparate = () => {};
  const kit = nodeKit((tag) => doc.createElement(tag));
  const controller = createClipController({
    doc,
    ...kit,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: () => {},
    setTimer: () => 0,
    clearTimer: () => {},
    clock: () => now,
    gl: () => gl,
    size: () => ({ width: 64, height: 36 }),
    change: (apply) => apply(),
    instantChange: (apply) => apply(),
    music: () => music.reading,
    random: seededRandom(11),
    deps: {
      searchClips: async () => ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'].map((id) => card(`internet-archive:${id}`)),
      resolveClipStream: async (clip) => ({ url: `/api/v1/media/m-${clip.id}/stream`, mediaId: `m-${clip.id}`, computerToken: null }),
      createClipDecks: (options) => createClipDecks({ ...options, probeFrame: async () => ({ meanLuma: 0.4, contrast: 0.1, motion: 0.05 }) }),
      expireMedia: async () => {},
      releaseComputerMedia: async () => {},
    },
  });
  let time = 0;
  const frame = async ({ bars, ms = 1000 / 30 }) => {
    time += ms / 1000;
    now += ms;
    const state = {
      time, dt: ms / 1000, still: false, live: true, zoom: 1, audio: {}, beat: {},
    };
    controller.tick(state, { bars });
    if (controller.shouldDrawClip()) controller.draw(state, null);
    await drain(30);
  };
  return { controller, frame, videos };
}

test('4c. Clip Scenes at 180 BPM: a cut every 16 musical bars (not 19.2 as on the 150 BPM drift clock), none lost at the 32-bar mark', async () => {
  const music = { reading: { live: true, confidence: 1, bpm: 180 } };
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipBars: 16 }, music);
  const transport = createBarTransport();
  let beats = 0;
  const cutsAt = [];
  let cuts = r.controller.stats.cuts;
  for (let index = 0; index < 75 * 30; index += 1) {
    beats += TICK * 3;
    const bars = transport.step({ live: true, beats }, 0);
    await r.frame({ bars });
    if (r.controller.stats.cuts !== cuts) {
      cuts = r.controller.stats.cuts;
      cutsAt.push(bars);
    }
  }
  assert.ok(cutsAt.length >= 3, `cuts at bars ${cutsAt.map((b) => b.toFixed(2))}`);
  assert.ok(cutsAt.some((at, index) => index > 0 && cutsAt[index - 1] < 32 && at > 32), 'a pass across the 32-bar mark');
  for (let index = 1; index < cutsAt.length; index += 1) {
    const gap = cutsAt[index] - cutsAt[index - 1];
    assert.ok(Math.abs(gap - 16) < 0.1, `a cut every 16 bars: ${gap.toFixed(3)}`);
  }
  r.controller.destroy();
});

test('4d. Bar-Locked Loops lock to the musical downbeats while beat 1 is sure; the safe end and the tempo time stay as they were', async () => {
  const music = { reading: { live: true, confidence: 1, bpm: 120, downbeatLocked: true, barCount: 40 } };
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipLoop: 2 }, music);
  for (let index = 0; index < 40 && !r.controller.shouldDrawClip(); index += 1) await r.frame({ bars: index * 0.05 });
  assert.ok(r.controller.shouldDrawClip());
  const decks = r.controller.decks;
  const video = decks.activeVideo;
  const anchor = decks.anchorTime;
  await r.frame({ bars: 3 });
  const seeks = () => r.controller.stats.loopSeeks;
  // Past 2 bars' worth of time (4 s at 120 BPM), but only one musical bar: the loop waits for the downbeat.
  video.time = anchor + 4.4;
  music.reading.barCount = 41;
  await r.frame({ bars: 3.1 });
  assert.equal(seeks(), 0, 'not on the time: on the bar');
  music.reading.barCount = 42;
  await r.frame({ bars: 3.2 });
  assert.equal(seeks(), 1, 'the 2nd musical bar boundary since the pass began');
  assert.equal(r.controller.stats.barLockedSeeks, 1);
  assert.equal(video.time, anchor);
  video.time = anchor + 1.9;
  music.reading.barCount = 43;
  await r.frame({ bars: 3.3, ms: CLIP_LOOP_SEEK_COOLDOWN_MS });
  assert.equal(seeks(), 1, 'one bar into the next pass');
  music.reading.barCount = 44;
  await r.frame({ bars: 3.4 });
  assert.equal(seeks(), 2, 'exactly 2 bars later, on the downbeat (before the 4 s of time)');
  // The clip's safe end still wins.
  video.time = video.duration - CLIP_LOOP_END_MARGIN_S + 0.01;
  await r.frame({ bars: 3.5, ms: CLIP_LOOP_SEEK_COOLDOWN_MS });
  assert.equal(seeks(), 3, 'never past the safe end');
  // Beat 1 not sure: the tempo's time again.
  music.reading.downbeatLocked = false;
  video.time = anchor + 3.9;
  await r.frame({ bars: 3.6, ms: CLIP_LOOP_SEEK_COOLDOWN_MS });
  assert.equal(seeks(), 3);
  video.time = anchor + 4.05;
  await r.frame({ bars: 3.7 });
  assert.equal(seeks(), 4, 'after 2 bars of time');
  assert.equal(r.controller.stats.barLockedSeeks, 3, 'the two on the bar and the safe end while locked (it starts the bar count again)');
  r.controller.destroy();
});

/* 3D overlay (model3d-controller.js) as the tab drives it. */
function makeFlow(settings) {
  const draws = [];
  const kit = nodeKit((tag) => new FakeNodeEl(tag));
  const builtins = ['builtin:torus_knot', 'builtin:icosphere', 'builtin:torus'].map((id) => ({ id, source: 'builtin', title: id, format: 'builtin' }));
  const flow = createModel3dController({
    ...kit,
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, ...settings }),
    saveSettings: () => {},
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(11),
    clock: () => 0,
    deps: {
      searchModels3d: async () => builtins,
      loadModel3dMesh: async (found) => buildBuiltinMesh(found.id),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw(state, params) { draws.push(params); return true; },
      }),
    },
  });
  return { flow, draws };
}

test('4e. 3D models at 180 BPM: a change every 16 musical bars across the 32-bar mark; the dance gets the unwrapped bars', async () => {
  const { flow, draws } = makeFlow({ visualizer3dBars: 16 });
  const transport = createBarTransport();
  let beats = 0;
  const changesAt = [];
  flow.tick({ time: 0, dt: TICK, still: false, audio: {}, beat: {} }, { bars: 0 });
  await drain();
  let changes = flow.stats.changes;
  for (let index = 1; index < 75 * 30; index += 1) {
    beats += TICK * 3;
    const bars = transport.step({ live: true, beats }, 0);
    flow.tick({ time: index * TICK, dt: TICK, still: false, audio: {}, beat: {} }, { bars });
    await drain(8);
    if (flow.stats.changes !== changes) {
      changes = flow.stats.changes;
      changesAt.push(bars);
    }
  }
  assert.ok(changesAt.length >= 3, `changes at ${changesAt.map((b) => b.toFixed(2))}`);
  for (let index = 1; index < changesAt.length; index += 1) {
    assert.ok(Math.abs(changesAt[index] - changesAt[index - 1] - 16) < 0.2, `every 16 bars: ${(changesAt[index] - changesAt[index - 1]).toFixed(3)}`);
  }
  assert.ok(draws.at(-1).bars > 32, 'the renderer is handed the bars unwrapped');
  flow.destroy();
});

class GL3D extends FakeGL {
  constructor() {
    super();
    Object.assign(this, {
      DEPTH_TEST: 0x0b71, DEPTH_BUFFER_BIT: 0x100, TRIANGLES: 4, CULL_FACE: 0x0b44, LEQUAL: 0x0203, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303,
    });
  }
  getUniformLocation(program, name) { return { name }; }
  uniformMatrix4fv(at, transpose, value) { this.uniforms.set(at.name, [...value]); }
  enable() {}
  depthFunc() {}
  depthMask() {}
}

test('4f. the 3D dance on the musical beats: no snap at 32 bars (128 beats) or 4096 beats; u_beat.w is the beat clock\'s phase', () => {
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(800, 400);
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  for (const start of [31.9, 1023.9]) {
    let previous = null;
    for (let bars = start; bars < start + 0.2; bars += 0.0125) {
      // 0.0125 bars a frame: 180 BPM at 30 frames a second... and a little faster.
      assert.ok(renderer.draw({ time: bars, dt: TICK, still: false, audio: {}, beat: { clock: 37.25 } }, { dance: 'twist', bars }));
      const { ry } = renderer.last.transform;
      assert.ok(Math.abs(renderer.last.beats - bars * 4) < 1e-9, 'the beats are the bars x 4, never wrapped');
      if (previous !== null) assert.ok(Math.abs(ry - previous) < 0.2, `twist at ${bars.toFixed(4)} bars: ${Math.abs(ry - previous).toFixed(3)} rad`);
      previous = ry;
    }
  }
  assert.deepEqual(gl.uniforms.get('u_beat').slice(3), [0.25], 'the phase in the beat, not clamped to 1');
  renderer.draw({ time: 99, dt: TICK, still: false, audio: {}, beat: { clock: Number.NaN } }, { dance: 'twist', bars: 2 });
  assert.deepEqual(gl.uniforms.get('u_beat').slice(3), [0]);
  renderer.destroy();
});

test('4g. the rig\'s secondary sways are on the beat phase: the same beats give the same pose at any time; a faster tempo moves them faster', () => {
  const names = ['head', 'hand_r', 'tail_2', 'fin_r', 'antenna_l', 'petal_5'];
  const rig = {
    bones: names.map((name, index) => ({
      name, key: name, joint: index, parent: -1, pre: null, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1],
    })),
    ibm: new Float64Array(names.length * 16).map((_, at) => (at % 16 % 5 === 0 ? 1 : 0)),
    animation: null,
  };
  const music = { audio: { bass: 0.5, mid: 0.5, high: 0.5, level: 0.5 }, beat: { kick: 0.3, snare: 0.3, hat: 0.6 } };
  const pose = (time, beats) => Float32Array.from(evaluateRig(rig, { mode: 'live', energy: 'wild', time, beats, ...music }));
  assert.deepEqual(pose(1, 6.3), pose(17.4, 6.3), 'wall-clock time no longer moves them');
  assert.notDeepEqual(pose(1, 6.3), pose(1, 6.6), 'the beats do');
  // Continuous across the phase's 4096-beat wrap.
  const a = pose(0, 4095.999);
  const b = pose(0, 4096.001);
  for (let index = 0; index < a.length; index += 1) assert.ok(Math.abs(a[index] - b[index]) < 0.01, `${index}`);
  // No beat count (idle): the sways run on time and the tempo factor.
  assert.notDeepEqual(
    Float32Array.from(evaluateRig(rig, { mode: 'live', energy: 'wild', time: 1, ...music })),
    Float32Array.from(evaluateRig(rig, { mode: 'live', energy: 'wild', time: 1.3, ...music })),
  );
  const fast = Float32Array.from(evaluateRig(rig, { mode: 'live', energy: 'wild', time: 1, tempoFactor: 1.5, ...music }));
  assert.deepEqual(fast, pose(1, 3), '1.5x tempo: the phase of 3 beats after 1 s');
});

/* ---------------- 5. The render state's phrase and reduced motion ---------------- */

test('5. scene-renderer: state.phraseCrossed reaches the view steer; state.reducedMotion takes the view and the colour dance back at once', async () => {
  const calls = [];
  const viewMotion = {
    step(args) {
      calls.push(args);
      return { rotation: 0.1, zoomMul: 1, mouse: [0.5, 0.5] };
    },
  };
  const entry = sceneById('difs_tunnel_flight');
  const gl = new FakeGL();
  const renderer = createSceneRenderer({
    canvas: { width: 16, height: 9 }, gl, mode: 'webgl2', random: () => 0.25, viewMotion,
  });
  const def = renderer.register(await entry.load(), entry.id);
  renderer.useSceneNow(def, [], entry.defaults);
  const frame = (index, extra = {}) => ({
    time: index * TICK,
    dt: TICK,
    audio: { level: 0.8, high: 0.6, mid: 0.5, bass: 0.7 },
    beat: { kick: index % 8 === 0 ? 1 : 0 },
    sources: {},
    zoom: 1,
    drift: { bars: index * 0.02, scale: 1 },
    ...extra,
  });
  for (let index = 1; index < 300; index += 1) renderer.draw(frame(index, { phraseCrossed: index === 150 }));
  const phrased = calls.filter((args) => args.phraseCrossed === true);
  assert.equal(phrased.length, 1, 'the one musical phrase');
  assert.equal(calls.filter((args) => args.reducedMotion === false).length, calls.length);
  assert.ok(gl.uniforms.get('u_trip').some((value) => value > 0), 'the colour dance moved');
  // Reduce Motion turned on mid-session (the loop's still picture says so).
  renderer.draw(frame(300, { reducedMotion: true, still: true }));
  assert.equal(calls.at(-1).reducedMotion, true, 'the view steer is taken back');
  assert.deepEqual(gl.uniforms.get('u_trip'), [0, 0, 0, 0], 'the colour dance is neutral');
  // A reduced-motion state that is not still (the flag alone) does the same.
  renderer.draw(frame(301));
  renderer.draw(frame(302, { reducedMotion: true }));
  assert.equal(calls.at(-1).reducedMotion, true);
  assert.deepEqual(gl.uniforms.get('u_trip'), [0, 0, 0, 0]);
  renderer.destroy();
});

/* ---------------- 6. One BPM; the searching clock's colour travel ---------------- */

test('6a. one tempo: data-bpm and the pace read the bridge (music().bpm), never the mood\'s own; silent, it is 0', () => {
  const bridge = createReactorBridge();
  latchRun(bridge, 2);
  assert.equal(bridge.reportedBpm(), 0, 'silence');
  assert.equal(bridge.snapshot().bpm, 0);
  const index = read('src/visualizer/index.js');
  assert.match(index, /setMoodData\('data-bpm', String\(bridge \? Math\.round\(bridge\.reportedBpm\(\)\) : 0\)\)/);
  assert.doesNotMatch(index, /data-bpm', String\(mood\.tempo/);
  assert.match(index, /bridge\.react\(state, source, nowSec, dt\);/, 'no second tempo handed to the pace');
  assert.match(index, /music: \(\) => \(bridge\?\.drawMusic \? bridge\.drawMusic\(\) : null\)/, 'the VJ controls read the latched view');
  assert.match(index, /driftState\.musicBars = bridge\.stepBars\(driftClock\.bars\);/);
  assert.match(index, /bars: \(\) => driftState\.musicBars/, 'the FX re-roll counts musical bars');
});

test('6b. colour travel: a searching clock\'s 4-bar crossing never flips it, nor does a phrase count kept through a soft reset; a locked phrase does', () => {
  const choreo = createChoreography();
  const input = {
    nowSec: 1, music: null, structureEvent: null, shuffleOn: false, reducedMotion: false, canSwitch: false, stagedReady: false, hasRoom: false, dwell: 0,
  };
  input.music = fakeMusic('phrase', { clockState: 'searching', phraseCrossed: true });
  assert.equal(choreo.planStep(input).flipColour, false, 'searching: no flip');
  input.music = fakeMusic('groove', { clockState: 'locked', phraseCrossed: true, lastPhraseLevel: 16, phraseCount: 1 });
  assert.equal(choreo.planStep(input).flipColour, true, 'a 16-bar phrase while locked');
  // A soft reset: the song structure keeps its phrase count; that is no new phrase.
  choreo.reset();
  input.music = fakeMusic('groove', { clockState: 'coasting', phraseCount: 5, lastPhraseLevel: 16 });
  assert.equal(choreo.planStep(input).flipColour, false, 'a count kept through the reset');
  input.music = fakeMusic('groove', { clockState: 'coasting', phraseCount: 6, lastPhraseLevel: 16 });
  assert.equal(choreo.planStep(input).flipColour, true, 'the next real phrase');
  // The song structure forgets the level on a soft reset (the count stays).
  const structure = createSongStructure();
  structure.state.lastPhraseLevel = 16;
  structure.state.phraseCount = 4;
  structure.reset({ hard: false });
  assert.equal(structure.state.lastPhraseLevel, 0);
  assert.equal(structure.state.phraseCount, 4);
});

/* ---------------- 6c. Hardening regressions ---------------- */

test('6c. hardening: resetMusic clears stale reactOnly latches, loop.redraw clears crossings, and bar transport rejects null', () => {
  const bridge = createReactorBridge();
  const state = { audio: {}, beat: {} };
  let now = 0;
  for (let index = 0; index < 200 && !bridge.latch.bar; index += 1) {
    now += TICK;
    state.reactOnly = true;
    bridge.react(state, null, now, TICK);
  }
  assert.equal(bridge.latch.bar, true, 'latched on a heard-only tick');
  const barsBefore = bridge.music().barCount;
  bridge.resetMusic({ hard: true });
  assert.equal(bridge.latch.bar, false, 'reset clears stale latch');
  assert.equal(bridge.drawMusic().barCrossed, false);
  assert.equal(bridge.music().barCount, barsBefore, 'monotonic barCount preserved');
  // loop.redraw clears crossing flags from the previous animated frame.
  const rig = makeLoopRig();
  rig.loop.start();
  rig.signal.refresh();
  rig.h.run(2500);
  rig.loop.state.beatCrossed = rig.loop.state.barCrossed = rig.loop.state.phraseCrossed = true;
  rig.loop.redraw();
  assert.equal(rig.draws.at(-1).bar, false, 'redraw carries no stale bar crossing');
  assert.equal(rig.loop.state.beatCrossed, false);
  assert.equal(rig.loop.state.phraseCrossed, false);
  rig.loop.destroy();
  // createBarTransport treats null beats/fallback as non-finite, never 0.
  const t = createBarTransport();
  t.step({ live: true, beats: 8 }, 2);
  t.step({ live: true, beats: 12 }, 3);
  assert.equal(t.bars, 1);
  assert.equal(t.step({ live: true, beats: null }, 3.25), 1.25, 'null beats falls back to drift bars');
  assert.equal(t.step({ live: false, beats: null }, null), 1.25, 'null fallback stays put');
});

test('6d. hardening: downbeatLocked false -> true mid-wait never fires prematurely on searching counts; overlayTriggerRaw guards null/live', () => {
  // VJ quantizer: armed while searching (barCount 5), searching bumps barCount to 6, then locks mid-bar on beat 3.
  const fired = [];
  const q = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
  q.request('scene', () => fired.push('q'), { nowMs: 0, music: searching(10.2, { barCount: 5 }) });
  assert.equal(q.tick(locked(10.8, 3, 6, { barCrossed: true }), { nowMs: 20 }), 0, 'mid-bar lock does not fire on stale searching barCount/flag');
  assert.equal(q.tick(locked(11.2, 4, 6), { nowMs: 40 }), 0, 'still waiting on beat 4');
  assert.equal(q.tick(locked(12.1, 1, 7), { nowMs: 60 }), 1, 'fires cleanly on next real bar');
  assert.deepEqual(fired, ['q']);
  // Boundary watches (downbeat & phrase): same false -> true transition mid-bar / mid-phrase.
  const down = createBoundaryWatch('downbeat');
  down.arm(searching(10.2, { barCount: 5 }));
  assert.equal(down.step(locked(10.8, 3, 6, { barCrossed: true })), false, 'downbeat watch ignores searching bump');
  assert.equal(down.step(locked(12.1, 1, 7)), true, 'downbeat watch fires on next real downbeat');
  const phrase = createBoundaryWatch('phrase');
  phrase.arm(searching(17.5, { barInPhrase: 4, phraseTotal: 1 }));
  assert.equal(phrase.step(locked(18.5, 2, 6, { barInPhrase: 5, phraseTotal: 2 })), false, 'phrase watch ignores searching phrase bump');
  assert.equal(phrase.step(locked(20.5, 2, 7, { barInPhrase: 6, phraseTotal: 3 })), true, 'phrase watch fires on next real phrase');
  // overlayTriggerRaw: null counts fall back to reactor; live: false propagates.
  const r = fakeReactor();
  const slot = { raw: null };
  const fromNull = overlayTriggerRaw(slot, 'beat', { clockLeads: true, beatCount: null }, r.reactor);
  assert.equal(slot.source, 'reactor');
  assert.equal(fromNull.count, 0);
  const notLive = overlayTriggerRaw(slot, 'beat', { clockLeads: true, live: false, beatCount: 10 }, r.reactor);
  assert.equal(slot.source, 'clock');
  assert.equal(notLive.live, false);
});

test('6e. hardening: bar-locked clips clear mark across still/reducedMotion; 3D u_phase wraps for long runs; choreography null music after reset', async () => {
  // Bar-Locked Loops: resuming from reducedMotion does not immediately seek from a stale loopBarMark.
  const music = { reading: { live: true, confidence: 1, bpm: 120, downbeatLocked: true, barCount: 10 } };
  const r = makeClips({ visualizerClipMode: 'clips', visualizerClipLoop: 2 }, music);
  for (let index = 0; index < 40 && !r.controller.shouldDrawClip(); index += 1) await r.frame({ bars: index * 0.05 });
  await r.frame({ bars: 3 });
  const video = r.controller.decks.activeVideo;
  const anchor = r.controller.decks.anchorTime;
  video.time = anchor + 1.0;
  // Enter reducedMotion while barCount advances by 5 bars.
  r.controller.tick({ time: 99, dt: TICK, still: false, live: true, zoom: 1, audio: {}, beat: {} }, { bars: 3.1, reducedMotion: true });
  music.reading.barCount = 15;
  r.controller.tick({ time: 100, dt: TICK, still: false, live: true, zoom: 1, audio: {}, beat: {} }, { bars: 3.2, reducedMotion: false });
  assert.equal(r.controller.stats.loopSeeks, 0, 'no immediate seek on resume from reducedMotion');
  // Non-live reading falls back to tempo time instead of freezing.
  music.reading.live = false;
  video.time = anchor + 4.1;
  r.controller.tick({ time: 101, dt: TICK, still: false, live: true, zoom: 1, audio: {}, beat: {} }, { bars: 3.3, reducedMotion: false });
  assert.equal(r.controller.stats.loopSeeks, 1, 'non-live reading falls back to tempo time');
  r.controller.destroy();
  // 3D renderer: u_phase wraps modulo 4096 after hours of playback while last.beats stays unwrapped; bars: null falls back to spin.
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(800, 400);
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  assert.ok(renderer.draw({ time: 1, dt: TICK, still: false, audio: {}, beat: { clock: 100000.25 } }, { dance: 'twist', bars: 25000.5 }));
  assert.equal(renderer.last.beats, 100002);
  const uPhase = gl.uniforms.get('u_phase')[0];
  assert.ok(uPhase >= 0 && uPhase < 4096, `u_phase wrapped for GPU precision: ${uPhase}`);
  assert.ok(renderer.draw({ time: 2, dt: TICK, still: false, audio: {}, beat: {} }, { dance: 'twist', bars: null }));
  assert.ok(renderer.last.beats > 0, 'bars: null falls back to spin');
  renderer.destroy();
  // Rig: negative, NaN and huge beats stay finite.
  const rig = {
    bones: [{ name: 'head', key: 'head', joint: 0, parent: -1, pre: null, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }],
    ibm: new Float64Array(16).map((_, at) => (at % 5 === 0 ? 1 : 0)),
    animation: { name: 'a', duration: 2, tracks: [{ bone: 0, path: 'translation', interpolation: 'LINEAR', times: [0, 2], values: [0, 0, 0, 0, 0.1, 0] }] },
  };
  for (const beats of [-5.25, Number.NaN, 1e7]) {
    const out = evaluateRig(rig, { mode: 'blend', energy: 'normal', time: 1, beats });
    for (let i = 0; i < out.length; i += 1) assert.ok(Number.isFinite(out[i]), `finite for beats=${beats}`);
  }
  // Choreography: null music after reset does not clobber phraseCount to 0.
  const choreo = createChoreography();
  const input = {
    nowSec: 1, music: null, structureEvent: null, shuffleOn: false, reducedMotion: false, canSwitch: false, stagedReady: false, hasRoom: false, dwell: 0,
  };
  choreo.reset();
  assert.equal(choreo.planStep(input).flipColour, false);
  input.music = fakeMusic('groove', { clockState: 'coasting', phraseCount: 5, lastPhraseLevel: 16 });
  assert.equal(choreo.planStep(input).flipColour, false, 'kept phraseCount after null step is not a new phrase');
  input.music = fakeMusic('groove', { clockState: 'coasting', phraseCount: 6, lastPhraseLevel: 16 });
  assert.equal(choreo.planStep(input).flipColour, true, 'next real phrase flips');
});

/* ---------------- 7. Sources ---------------- */

test('7. sources: ASCII with CRLF line ends; index.js and overlay-layer.js keep their budgets; vendor untouched', () => {
  const files = [
    'src/visualizer/reactor.js', 'src/visualizer/loop.js', 'src/visualizer/vj-controls.js', 'src/visualizer/track-toast.js',
    'src/visualizer/overlay-layer.js', 'src/visualizer/overlay-sync.js', 'src/visualizer/clip-controller.js',
    'src/visualizer/model3d-renderer.js', 'src/visualizer/model3d-rig.js', 'src/visualizer/choreography.js',
    'src/visualizer/structure.js', 'src/visualizer/index.js', 'tests/visualizer-audit-stage2.test.js',
  ];
  for (const file of files) {
    const text = read(file);
    assert.doesNotMatch(text, /[^\x00-\x7f]/, `${file}: ASCII`);
    assert.equal((text.match(/\r\n/g) || []).length, (text.match(/\n/g) || []).length, `${file}: CRLF`);
  }
  assert.ok(lines('src/visualizer/index.js') <= 3266, `index.js: ${lines('src/visualizer/index.js')} lines`);
  assert.ok(lines('src/visualizer/overlay-layer.js') <= 960);
  assert.doesNotMatch(read('src/visualizer/reactor.js'), /import .*vendor\/psychedelia\/engine\/(?!audio-signal|audio-reactor)/);
});
