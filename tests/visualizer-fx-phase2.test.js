import test from 'node:test';
import assert from 'node:assert/strict';

import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import { FX_SYNC, fxCatalog } from '../src/visualizer/fx-catalog.js';
import { FX_LINK_SOURCES, createFxShuffle, fxLinks } from '../src/visualizer/fx-shuffle.js';
import { createFxChain } from '../src/visualizer/fx-chain.js';
import {
  FX_CLOCK_PLATEAU_MAX, FX_CLOCK_TEMPO_MAX, FX_CLOCK_TEMPO_MIN, FX_STEPPED_TIME_IDS, createFxClock, fxPassTime, fxTempoFactor,
} from '../src/visualizer/fx-clock.js';
import { FX_DRIVE_SWAY, createFxDrive, createFxMotion } from '../src/visualizer/fx-drive.js';
import { FX_TRIGGER_DEFER_BEATS, FX_TRIGGER_GAP_S, TRIGGER_IDLE_AGE, createFxTriggers } from '../src/visualizer/fx-triggers.js';
import { createFlashArbiter } from '../src/visualizer/overlay-sync.js';
import { createFlashGate } from '../src/visualizer/overlay-layer.js';
import {
  REACTION_STYLES, ROTATE_SLEW, ROTATE_UNIT, createGlobalReactions,
} from '../src/visualizer/fx-reactions.js';
import { createFlashLimiter } from '../src/visualizer/flash-limiter.js';
import { LINK_SOURCES } from '../src/visualizer/reactor.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

/* Effects Phase 2: the tempo clock (fx-clock.js), the links' drive
   (fx-drive.js), trigger effects on the overlays' downbeat grid with one
   shared flash admission (fx-triggers.js, overlay-sync.js) and Normal's
   rotation kick (fx-reactions.js). No GPU; fake clocks. */

const { PsyPalettes } = loadPalettes({});
const { PostFxLibrary } = loadPostFx({ PsyPalettes });
const CATALOG = fxCatalog(PostFxLibrary, PsyPalettes);
const byId = new Map(CATALOG.map((fx) => [fx.id, fx]));

const THRASH = Object.freeze({
  kick: 0.55, snare: 0.3, hat: 0.4, bass: 0.95, mid: 0.6, high: 0.75, level: 0.95,
});

/* ---------------- The tempo clock ---------------- */

const locked = (bpm) => ({ live: true, bpm, clockState: 'locked' });

/** `seconds` of frames at `fps`; returns the clock's time after each. */
function runClock(clock, { seconds, fps = 60, music, sources = null, active = true }) {
  const times = [];
  for (let frame = 0; frame < seconds * fps; frame += 1) {
    times.push(clock.step(1 / fps, typeof music === 'function' ? music(frame / fps) : music, sources, active).time);
  }
  return times;
}

test('fx clock: the tempo factor is bpm / 120, kept to its range, and 1 with no live tempo', () => {
  assert.equal(fxTempoFactor(locked(90)), 0.75);
  assert.equal(fxTempoFactor(locked(120)), 1);
  assert.ok(Math.abs(fxTempoFactor(locked(160)) - 4 / 3) < 1e-12);
  assert.equal(fxTempoFactor(locked(200)), FX_CLOCK_TEMPO_MAX);
  assert.equal(fxTempoFactor(locked(40)), FX_CLOCK_TEMPO_MIN);
  assert.equal(fxTempoFactor({ live: true, bpm: 140, clockState: 'searching' }), 1);
  assert.equal(fxTempoFactor({ live: false, bpm: 140 }), 1);
  assert.equal(fxTempoFactor(null), 1);
  assert.equal(fxTempoFactor(locked(Number.NaN)), 1);
});

test('fx clock: integrates at the song\'s tempo (90, 120, 160, 200 BPM), faster on a plateau, by at most its boost', () => {
  for (const bpm of [90, 120, 160, 200]) {
    const clock = createFxClock();
    const times = runClock(clock, { seconds: 10, music: locked(bpm) });
    // Over the last 4 s (eased by then): the tempo's rate.
    const rate = (times.at(-1) - times.at(-241)) / 4;
    assert.ok(Math.abs(rate - fxTempoFactor(locked(bpm))) < 0.01, `${bpm} BPM: ${rate}`);
    const loud = createFxClock();
    const boosted = runClock(loud, { seconds: 10, music: locked(bpm), sources: THRASH });
    const fast = (boosted.at(-1) - boosted.at(-241)) / 4;
    assert.ok(fast > rate * 1.3 && fast <= rate * (1 + FX_CLOCK_PLATEAU_MAX) + 1e-6, `${bpm} BPM on a plateau: ${fast}`);
    assert.ok(loud.value.boost <= FX_CLOCK_PLATEAU_MAX);
  }
});

test('fx clock: a tempo change changes its speed smoothly, never where it is', () => {
  const clock = createFxClock();
  const music = (t) => locked(t < 5 ? 90 : 200);
  const times = runClock(clock, { seconds: 10, music, sources: THRASH });
  const dt = 1 / 60;
  let lastStep = null;
  for (let index = 1; index < times.length; index += 1) {
    const step = times[index] - times[index - 1];
    assert.ok(step > 0, 'only forward');
    assert.ok(step <= FX_CLOCK_TEMPO_MAX * (1 + FX_CLOCK_PLATEAU_MAX) * dt + 1e-12, `a leap at frame ${index}`);
    if (lastStep !== null) assert.ok(Math.abs(step - lastStep) <= 0.05 * dt, `its speed jumped at frame ${index}`);
    lastStep = step;
  }
});

test('fx clock: frozen in silence, paused or drawn again; starts from the loop\'s time', () => {
  const clock = createFxClock();
  assert.equal(clock.step(1 / 60, locked(120), null, true, 42).time, 42 + 1 / 60);
  const at = clock.time;
  assert.equal(clock.step(0, locked(200), THRASH, true).time, at, 'a frame drawn again');
  assert.equal(clock.step(1 / 60, locked(200), THRASH, false).time, at, 'silent or paused');
  assert.equal(clock.value.active, false);
  clock.reset();
  assert.ok(Number.isNaN(clock.time));
});

test('fx clock: stepped passes keep the unscaled clock, so a fast song never speeds their flicker', () => {
  for (const id of ['glitch', 'grain', 'vision', 'datamosh']) assert.ok(FX_STEPPED_TIME_IDS.has(id), id);
  for (const id of FX_STEPPED_TIME_IDS) assert.ok(byId.has(id), `${id} is an effect`);
  assert.equal(fxPassTime('grain', 10, 99), 10);
  assert.equal(fxPassTime('datamosh', 10, 99), 10);
  assert.equal(fxPassTime('color_wash', 10, 99), 99);
  assert.equal(fxPassTime('color_wash', 10, Number.NaN), 10, 'no tempo clock: the loop\'s');
  // Through the chain: a smooth pass gets the tempo clock, Film Grain the loop's time.
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const shuffle = createFxShuffle({ catalog: CATALOG, random: seededRandom(4) });
  chain.setPasses(shuffle.build(['color_wash', 'grain'], 'normal').fx.map((item) => ({ ...item, fx: byId.get(item.id) })));
  const seen = new Map();
  const uniform1f = gl.uniform1f.bind(gl);
  gl.uniform1f = (at, value) => {
    if (at?.name === 'u_time') seen.set(/\bu_fps\b/.test(gl.current.fragment) ? 'grain' : 'other', value);
    uniform1f(at, value);
  };
  chain.setDrive(123.5, null);
  chain.begin(64, 36);
  chain.finish({
    time: 7, dt: 1 / 60, beat: { clock: 0 }, sources: null,
  });
  assert.equal(seen.get('grain'), 7);
  assert.equal(seen.get('other'), 123.5);
  chain.setDrive(Number.NaN, null);
  chain.begin(64, 36);
  chain.finish({
    time: 8, dt: 1 / 60, beat: { clock: 0 }, sources: null,
  });
  assert.equal(seen.get('other'), 8, 'without the clock: as before');
});

/* ---------------- The links' drive ---------------- */

test('fx drive: a sustained kick and bass (thrash, double bass) keep the links moving, never above the limiter\'s', () => {
  const drive = createFxDrive();
  const kicks = [];
  const basses = [];
  for (let frame = 0; frame < 10 * 30; frame += 1) {
    const out = drive.step(THRASH, 1 / 30, true);
    assert.ok(out.kick >= 0 && out.kick <= 1 && out.bass >= 0 && out.bass <= THRASH.bass + 1e-12);
    kicks.push(out.kick);
    basses.push(out.bass);
  }
  assert.ok(drive.value.plateau > 0.9, 'a plateau');
  // Every 2 s window after the first 2 s: both still move.
  for (let start = 60; start + 60 <= kicks.length; start += 60) {
    for (const [name, list] of [['kick', kicks], ['bass', basses]]) {
      const window = list.slice(start, start + 60);
      const span = Math.max(...window) - Math.min(...window);
      assert.ok(span > 0.1, `${name} froze from frame ${start}: ${span}`);
      assert.ok(Math.min(...window) >= (name === 'bass' ? THRASH.bass : 0.33) * (1 - FX_DRIVE_SWAY) - 1e-9, `${name} sways, it does not drop out`);
    }
  }
});

test('fx drive: a kick is carried for a moment, not a one frame blip; other sources pass through', () => {
  const drive = createFxDrive();
  drive.step({ kick: 0, snare: 0 }, 1 / 30, true);
  const hit = drive.step({ kick: 0.6, snare: 0.2, mid: 0.4 }, 1 / 30, true);
  assert.equal(hit.kick, 0.6);
  assert.equal(hit.snare, 0.2);
  assert.equal(hit.mid, 0.4);
  const after = drive.step({ kick: 0, snare: 0, mid: 0.1 }, 1 / 30, true);
  assert.ok(after.kick > 0.4, `carried: ${after.kick}`);
  assert.equal(after.snare, 0);
  assert.equal(after.mid, 0.1);
  let out = after;
  for (let frame = 0; frame < 30; frame += 1) out = drive.step({ kick: 0 }, 1 / 30, true);
  assert.ok(out.kick < 0.05, `gone after a second: ${out.kick}`);
  // Drawn again (dt 0): nothing moves.
  const before = out.kick;
  assert.equal(drive.step({ kick: 0 }, 0, true).kick, before);
  assert.equal(drive.step(null, 1 / 30, true), null);
});

test('fx drive: Mid is a link source for a size param, valid for the link rule', () => {
  assert.ok(FX_LINK_SOURCES.size.some(([source]) => source === 'mid'));
  assert.ok(LINK_SOURCES.has('mid'));
  for (const [kind, pairs] of Object.entries(FX_LINK_SOURCES)) {
    for (const [source] of pairs) assert.ok(LINK_SOURCES.has(source), `${kind}: ${source}`);
  }
  const sized = CATALOG.filter((fx) => fx.links && Object.values(fx.links).includes('size')).map((fx) => ({ fx }));
  assert.ok(sized.length > 0);
  const sources = new Set();
  for (let seed = 1; seed <= 200; seed += 1) {
    for (const link of fxLinks(sized, seededRandom(seed), { max: 3 })) sources.add(link.source);
  }
  assert.ok(sources.has('mid'), [...sources].join(', '));
  // The same seed, the same links.
  assert.deepEqual(fxLinks(sized, seededRandom(9), { max: 3 }), fxLinks(sized, seededRandom(9), { max: 3 }));
});

test('fx motion: the clock and the drive step together; nothing moves for a frame drawn again', () => {
  const motion = createFxMotion();
  const state = {
    time: 3, dt: 1 / 60, live: true, still: false, sources: THRASH,
  };
  const first = motion.step(state, true, locked(120));
  assert.ok(first.time > 3);
  assert.ok(Math.abs(first.sources.kick - THRASH.kick) < 0.01);
  assert.equal(first.sources.snare, THRASH.snare);
  const at = first.time;
  assert.equal(motion.step(state, false, locked(120)).time, at);
  assert.equal(motion.step({ ...state, live: false }, true, locked(120)).time, at, 'silent: frozen');
});

/* ---------------- The trigger grid ---------------- */

/** The musical clock at frame `frame` of `fps` for a steady `bpm` (bar 0
 *  starts at frame 0; whole beats land exactly on their frames). */
function musicAt(frame, fps, bpm) {
  const beats = (frame * bpm) / (60 * fps);
  const whole = Math.floor(beats);
  return {
    live: true, bpm, beats, clockState: 'locked', beatPhase: beats - whole, bar: Math.floor(whole / 4), beatInBar: (whole % 4) + 1,
  };
}

/** One trigger pass on the grid for `seconds`; its firings ({ t, beats }). */
function runGrid({
  bpm, seconds = 12, fps = 60, sync = FX_SYNC.beat, charge = null, arbiter = null, before = null,
}) {
  const stats = {
    triggers: 0, triggersHeld: 0, triggersRefused: 0, triggersShared: 0, redraws: 0,
  };
  let music = null;
  const triggers = createFxTriggers({
    charge, stats, arbiter, music: () => music,
  });
  const pass = { values: { sync }, beat: null, firedAt: 0 };
  const fires = [];
  for (let frame = 0; frame < seconds * fps; frame += 1) {
    const t = frame / fps;
    music = musicAt(frame, fps, bpm);
    before?.(t, frame);
    const state = {
      time: t, dt: 1 / fps, live: true, beat: { clock: 0 },
    };
    triggers.advance(state);
    triggers.age(pass, state);
    if (frame > 0 && pass.firedAt === t) fires.push({ t, beats: music.beats });
  }
  return { fires, stats, pass };
}

const EXPECTED_EVERY = Object.freeze({
  90: 2, 120: 2, 124: 4, 140: 4, 200: 4,
});

test('trigger grid: downbeat-aligned at 90, 120, 124, 140 and 200 BPM, every grid beat, at most one a second', () => {
  for (const [text, every] of Object.entries(EXPECTED_EVERY)) {
    const bpm = Number(text);
    const limiter = createFlashLimiter();
    limiter.setTriggersOn(true);
    const { fires, stats } = runGrid({ bpm, charge: () => limiter.charge(), before: (t) => limiter.step(t, {}) });
    assert.ok(fires.length >= Math.floor((12 * bpm) / 60 / every) - 1, `${bpm} BPM: ${fires.length} firings`);
    for (const { beats } of fires) {
      const whole = Math.floor(beats);
      assert.equal(whole % every, 0, `${bpm} BPM: fired on beat ${beats}`);
      assert.ok(beats - whole <= FX_TRIGGER_DEFER_BEATS, `${bpm} BPM: late on beat ${beats}`);
    }
    for (let index = 1; index < fires.length; index += 1) {
      const step = Math.round((Math.floor(fires[index].beats) - Math.floor(fires[index - 1].beats)) / every);
      assert.equal(step, 1, `${bpm} BPM: a grid beat skipped before ${fires[index].beats}`);
      assert.ok(fires[index].t - fires[index - 1].t >= FX_TRIGGER_GAP_S - 1e-9, `${bpm} BPM: closer than a second`);
    }
    if (bpm === 90 || bpm === 200) assert.equal(stats.triggersRefused, 0, `${bpm} BPM: nothing refused`);
  }
});

test('trigger grid: at the 120-126 BPM boundary Shockwave fires on every 2nd beat at 120 and every 4th above, steadily (no halving by the gap)', () => {
  const at120 = runGrid({ bpm: 120, seconds: 20 });
  assert.equal(at120.stats.triggersHeld, 0, 'the gap never held a grid beat at 120 BPM');
  assert.ok(at120.fires.length >= 19);
  for (let index = 1; index < at120.fires.length; index += 1) {
    assert.ok(Math.abs(at120.fires[index].t - at120.fires[index - 1].t - 1) < 1e-9, 'every 2nd beat, 1 s apart');
  }
  for (const bpm of [121, 122, 124, 126]) {
    const { fires, stats } = runGrid({ bpm, seconds: 20 });
    assert.equal(stats.triggersHeld, 0, `${bpm} BPM: the gap held one`);
    const spacing = (4 * 60) / bpm;
    for (let index = 1; index < fires.length; index += 1) {
      assert.ok(Math.abs(fires[index].t - fires[index - 1].t - spacing) <= 1 / 60 + 1e-9, `${bpm} BPM: steady every 4th beat`);
    }
  }
  // The bar is never finer than 4 beats, downbeats only.
  const bar = runGrid({ bpm: 90, sync: FX_SYNC.bar });
  for (const { beats } of bar.fires) assert.equal(Math.floor(beats) % 4, 0);
});

test('trigger grid: a firing the budget refuses is deferred to the next frames of its beat, not dropped', () => {
  let calls = 0;
  const charge = () => { calls += 1; return calls > 3; };
  const { fires, stats } = runGrid({ bpm: 90, seconds: 4, charge });
  assert.equal(stats.triggersRefused, 1, 'counted once for its beat');
  assert.equal(Math.floor(fires[0].beats), 2, 'the first grid beat still fired');
  assert.ok(fires[0].beats - 2 <= FX_TRIGGER_DEFER_BEATS);
  assert.ok(Math.abs(fires[0].t - (2 * 60) / 90 - 3 / 60) < 1e-9, 'three frames late');
  assert.equal(Math.floor(fires[1].beats), 4, 'and the grid goes on');
  // Refused past its window: that beat is left, the next grid beat fires.
  const refuseUntil = (2 * 60) / 90 + 0.5;
  let now = 0;
  const late = runGrid({
    bpm: 90, seconds: 4, charge: () => now >= refuseUntil, before: (t) => { now = t; },
  });
  assert.equal(Math.floor(late.fires[0].beats), 4);
  assert.equal(late.stats.triggersRefused, 1);
});

test('trigger timing ignores redraws, expired beats, and clock handoffs', () => {
  const stats = { redraws: 0, triggers: 0, triggersHeld: 0, triggersRefused: 0 };
  let music = null;
  let charges = 0;
  const triggers = createFxTriggers({ stats, music: () => music, charge: () => { charges += 1; return true; } });
  const beatPass = { values: { sync: FX_SYNC.beat }, beat: null, firedAt: 0 };
  const state = { time: 0, dt: 1 / 30, beat: { clock: 0 }, live: true };
  function draw(pass = beatPass) {
    triggers.advance(state);
    return triggers.age(pass, state);
  }
  assert.equal(draw(), TRIGGER_IDLE_AGE);
  state.time = 1;
  state.beat.clock = 1.5;
  assert.equal(draw(), TRIGGER_IDLE_AGE, 'the limited clock is outside its beat window');
  state.beat.clock = 2;
  assert.equal(draw(), TRIGGER_IDLE_AGE, 'the same frame cannot fire on a revised beat');
  state.time = 2;
  state.still = true;
  assert.equal(draw(), TRIGGER_IDLE_AGE);
  state.still = false;
  state.time = 3;
  music = { bpm: 120, live: true, beats: 12, clockState: 'locked' };
  assert.equal(draw(), TRIGGER_IDLE_AGE, 'the grid anchors on handoff');
  state.time = 4;
  music.beats = 14;
  assert.equal(draw(), 0);
  assert.equal(charges, 1);

  const free = { values: { sync: FX_SYNC.free, interval: 0.5 }, beat: null, firedAt: 0 };
  state.time = 5;
  state.dt = 1;
  assert.equal(draw(free), TRIGGER_IDLE_AGE);
  state.time = 5.25;
  assert.equal(draw(free), TRIGGER_IDLE_AGE, 'a new interval waits its full length');
  state.time = 5.5;
  assert.equal(draw(free), 0);
  assert.equal(charges, 2);
});

test('trigger grid: overlays and effects share one admission: a hit of both on one frame is one charge', () => {
  let now = 10;
  let charges = 0;
  // The trigger share holds one: a second charge would be refused.
  const charge = () => { charges += 1; return charges === 1; };
  const arbiter = createFlashArbiter({ charge, now: () => now });
  let count = 0;
  const gate = createFlashGate({
    reactor: () => ({ getClock: () => now, getTrigger: () => ({ live: true, count }) }),
    charge: () => assert.fail('the arbiter decides'),
    sources: () => null,
    arbiter,
  });
  gate.getTrigger('kick');
  count = 1;
  assert.equal(gate.getTrigger('kick').count, 1, 'the overlay hit is admitted');
  assert.equal(charges, 1);
  // The effect on the same frame: shared, not refused.
  const stats = {
    triggers: 0, triggersHeld: 0, triggersRefused: 0, triggersShared: 0, redraws: 0,
  };
  const triggers = createFxTriggers({ charge, stats, arbiter });
  const pass = { values: { sync: FX_SYNC.free, interval: 0.5 }, beat: null, firedAt: 0 };
  const state = (t, dt = 1 / 60) => ({ time: t, dt, live: true });
  triggers.advance(state(0));
  triggers.age(pass, state(0));
  triggers.advance(state(1));
  triggers.age(pass, state(1));
  assert.equal(pass.firedAt, 1, 'fired with the overlay');
  assert.equal(stats.triggersShared, 1);
  assert.equal(stats.triggersRefused, 0);
  assert.equal(charges, 1, 'one charge for both');
  assert.deepEqual(arbiter.stats, { admitted: 1, shared: 1, refused: 0 });
  // A later frame, a second on: a charge of its own (refused here: the share
  // is spent), and it stays unfired.
  now = 11.5;
  for (let step = 1; step <= 5; step += 1) {
    triggers.advance(state(1 + step * 0.25, 0.25));
    triggers.age(pass, state(1 + step * 0.25, 0.25));
  }
  assert.equal(arbiter.stats.refused, 2, 'tried again on the next frame of its window');
  assert.equal(charges, 3);
  assert.equal(pass.firedAt, 1);
  // Without the arbiter the same frame fights first-come: refused.
  charges = 1;
  const alone = createFxTriggers({ charge, stats: { ...stats, triggersRefused: 0 } });
  const other = { values: { sync: FX_SYNC.free, interval: 0.5 }, beat: null, firedAt: 0 };
  alone.advance(state(0));
  alone.age(other, state(0));
  alone.advance(state(1));
  alone.age(other, state(1));
  assert.ok(other.firedAt < 0, 'refused without the shared admission');
});

/* ---------------- Normal's rotation kick ---------------- */

test('reactions: Normal turns a little on the kick (non-zero, about 0.45 degrees at most), Subtle not at all, all slew-limited', () => {
  assert.equal(REACTION_STYLES.subtle.rotate, 0);
  assert.ok(REACTION_STYLES.normal.rotate > 0 && REACTION_STYLES.normal.rotate < REACTION_STYLES.strong.rotate);
  const most = REACTION_STYLES.normal.rotate * ROTATE_UNIT;
  assert.ok(Math.abs((most * 180) / Math.PI - 0.45) < 0.01, `${(most * 180) / Math.PI} degrees`);
  for (const intensity of ['subtle', 'normal', 'strong']) {
    const reactions = createGlobalReactions();
    let peak = 0;
    let last = 0;
    let side = 0; // the last way it turned
    let turns = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      const kick = frame % 15 < 4 ? 0.6 : 0;
      const { rot } = reactions.step({ kick, bass: 0.2 }, intensity, false, 1 / 30);
      assert.ok(Math.abs(rot - last) <= ROTATE_SLEW / 30 + 1e-12, `${intensity}: a jump of ${rot - last}`);
      if (Math.sign(rot) && Math.sign(rot) !== side) {
        if (side) turns += 1;
        side = Math.sign(rot);
      }
      last = rot;
      peak = Math.max(peak, Math.abs(rot));
    }
    const cap = REACTION_STYLES[intensity].rotate * ROTATE_UNIT;
    assert.ok(peak <= cap + 1e-12, `${intensity}: ${peak}`);
    if (intensity === 'subtle') assert.equal(peak, 0, 'Subtle stays still');
    else {
      assert.ok(peak > 0.5 * cap, `${intensity} turns: ${peak}`);
      assert.ok(turns >= 3, `${intensity}: each kick the other way (${turns})`);
    }
  }
});

test('reactions: on a plateau Normal sways both ways instead of freezing tilted', () => {
  const reactions = createGlobalReactions();
  const rots = [];
  for (let frame = 0; frame < 12 * 30; frame += 1) rots.push(reactions.step(THRASH, 'normal', false, 1 / 30).rot);
  const late = rots.slice(4 * 30);
  const cap = REACTION_STYLES.normal.rotate * ROTATE_UNIT;
  assert.ok(Math.max(...late) > 0.3 * cap, `turns one way: ${Math.max(...late)}`);
  assert.ok(Math.min(...late) < -0.3 * cap, `and the other: ${Math.min(...late)}`);
  for (let start = 0; start + 60 <= late.length; start += 60) {
    const window = late.slice(start, start + 60);
    assert.ok(Math.max(...window) - Math.min(...window) > 0.1 * cap, `still for 2 s from ${start}`);
  }
  for (const rot of rots) assert.ok(Math.abs(rot) <= cap + 1e-12);
  // Drawn again: nothing moves.
  const before = reactions.values.rot;
  reactions.step(THRASH, 'normal', false, 0);
  assert.equal(reactions.values.rot, before);
});
