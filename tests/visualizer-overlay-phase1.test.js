import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  DEFAULT_VISUALIZER_OVERLAY_TIMING, VISUALIZER_OVERLAY_DENSITIES, VISUALIZER_OVERLAY_TIMINGS,
  normalizeVisualizerExtras, normalizeVisualizerOverlayTiming,
} from '../src/lib/visualizer-settings.js';
import loadOverlays from '../src/visualizer/vendor/psychedelia/engine/overlays.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import {
  OVERLAY_IDS, OVERLAY_ROLES, HELD_OVERLAY_ROWS, OVERLAY_TABLE, isBlendIn, overlayRow,
} from '../src/visualizer/overlay-catalog.js';
import {
  DEFAULT_OVERLAY_DENSITY, OVERLAY_DENSITY_MODES, OVERLAY_DENSITY_PROFILES, normalizeOverlayDensity, overlayCountFor,
} from '../src/visualizer/overlay-density.js';
import {
  OVERLAY_BLEND_CHANCE, OVERLAY_NONE_CHANCE, createOverlayShuffle, overlaySyncParam, shareSync,
} from '../src/visualizer/overlay-shuffle.js';
import {
  OVERLAY_SYNC_MAX_RATE, OVERLAY_SYNC_HYSTERESIS, createOverlaySyncGrid, overlayGridBeat, overlaySyncDivider,
} from '../src/visualizer/overlay-sync.js';
import {
  DRIVE_HUE_MAX, DRIVE_TWIST_RATE, DRIVE_TWIST_STEP, createOverlayDrive,
} from '../src/visualizer/overlay-drive.js';
import { createFlashGate } from '../src/visualizer/overlay-layer.js';
import { createOverlayReroll, overlayRerollBars } from '../src/visualizer/overlay-controller.js';
import { OVERLAY_TEXT, OVERLAY_TIMING_CHOICES } from '../src/visualizer/overlay-panel.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { COMPILE_POLL_MS } from '../src/visualizer/scene-renderer.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle,
} from './helpers/visualizer-fakes.js';

/* ---------------- Density ---------------- */

test('overlay density: two modes, Normal by default, profiles as specified', () => {
  assert.deepEqual(OVERLAY_DENSITY_MODES, ['normal', 'wild']);
  assert.equal(DEFAULT_OVERLAY_DENSITY, 'normal');
  for (const bad of [undefined, null, '', 'WILD', 'dense', 3]) assert.equal(normalizeOverlayDensity(bad), 'normal');
  assert.equal(normalizeOverlayDensity('wild'), 'wild');
  assert.deepEqual(OVERLAY_DENSITY_PROFILES.normal.countWeights, [0.30, 0.45, 0.25]);
  assert.deepEqual(OVERLAY_DENSITY_PROFILES.wild.countWeights, [0, 0.20, 0.80]);
  assert.equal(OVERLAY_DENSITY_PROFILES.wild.reRollBars, 8);
  assert.equal(OVERLAY_DENSITY_PROFILES.normal.reRollBars, 0);
  // The shuffle's exported chances are Normal's.
  assert.equal(OVERLAY_NONE_CHANCE, OVERLAY_DENSITY_PROFILES.normal.noneChance);
  assert.equal(OVERLAY_BLEND_CHANCE, OVERLAY_DENSITY_PROFILES.normal.blendChance);
  assert.equal(overlayCountFor([0, 0.2, 0.8], 0), 2, 'a zero weight is never picked');
  assert.equal(overlayCountFor([0.3, 0.45, 0.25], 0.999), 3);
});

const CONTEXT = Object.freeze({
  maxCount: 3, costBudget: 99, costMax: 'heavy', entry: null, blendIns: true, bend: true,
});

function rollMany(density, seed, rolls = 1500, extra = {}) {
  const shuffle = createOverlayShuffle({ random: seededRandom(seed) });
  const sets = [];
  for (let roll = 0; roll < rolls; roll += 1) {
    const combo = shuffle.next({ ...CONTEXT, ...extra, density });
    shuffle.shown(combo);
    sets.push(combo);
  }
  return { sets, stats: shuffle.stats };
}

test('Normal and Wild: how many overlays, how often none, how often one is blended in', () => {
  const tally = (density) => {
    const counts = [0, 0, 0, 0];
    let blended = 0;
    for (const seed of [1, 2, 3]) {
      for (const combo of rollMany(density, seed).sets) {
        counts[combo.items.length] += 1;
        if (combo.items.some((item) => isBlendIn(item.blend))) blended += 1;
      }
    }
    const rolls = counts.reduce((a, b) => a + b, 0);
    const sets = rolls - counts[0];
    return {
      empty: counts[0] / rolls, one: counts[1] / sets, two: counts[2] / sets, three: counts[3] / sets, blended: blended / sets,
    };
  };
  const normal = tally('normal');
  assert.ok(normal.empty > 0.02 && normal.empty < 0.08, `Normal empty ${normal.empty.toFixed(3)}`);
  assert.ok(Math.abs(normal.one - 0.30) < 0.05, `Normal one ${normal.one.toFixed(3)}`);
  assert.ok(Math.abs(normal.two - 0.45) < 0.05, `Normal two ${normal.two.toFixed(3)}`);
  assert.ok(Math.abs(normal.three - 0.25) < 0.05, `Normal three ${normal.three.toFixed(3)}`);
  assert.ok(normal.blended > 0.6 && normal.blended < 0.8, `Normal blended ${normal.blended.toFixed(3)}`);
  const wild = tally('wild');
  assert.equal(wild.empty, 0, 'Wild: never an empty set');
  assert.equal(wild.one, 0, 'Wild: never one alone');
  assert.ok(wild.three > 0.72, `Wild three ${wild.three.toFixed(3)}`);
  assert.ok(wild.blended > 0.95, `Wild blended ${wild.blended.toFixed(3)}`);
  // No density given: Normal (the same sets as asking for it).
  assert.deepEqual(rollMany(undefined, 7, 200).sets.map((c) => c.key), rollMany('normal', 7, 200).sets.map((c) => c.key));
});

test('every overlay row has a role; sets of three mix roles', () => {
  assert.deepEqual(OVERLAY_ROLES, ['field', 'motif', 'frame', 'light']);
  for (const id of [...OVERLAY_IDS, ...Object.keys(HELD_OVERLAY_ROWS)]) {
    const row = overlayRow(id) || HELD_OVERLAY_ROWS[id];
    assert.ok(OVERLAY_ROLES.includes(row.role), `${id}: ${row.role}`);
  }
  assert.equal(OVERLAY_TABLE.lasers.role, 'light');
  assert.equal(OVERLAY_TABLE.vignette.role, 'frame');
  assert.equal(OVERLAY_TABLE.petals.role, 'motif');
  assert.equal(OVERLAY_TABLE.hexgrid.role, 'field');
  for (const density of ['normal', 'wild']) {
    let threes = 0;
    let mixed = 0;
    let motifs = 0;
    for (const seed of [4, 5]) {
      for (const combo of rollMany(density, seed).sets) {
        if (combo.items.length !== 3) continue;
        threes += 1;
        const roles = combo.items.map((item) => overlayRow(item.id).role);
        if (new Set(roles).size === 3) mixed += 1;
        if (roles.filter((role) => role === 'motif').length >= 2) motifs += 1;
      }
    }
    assert.ok(mixed / threes > 0.75, `${density}: three roles in ${(mixed / threes).toFixed(3)} of sets of three`);
    assert.ok(motifs / threes < 0.15, `${density}: two motifs or more in ${(motifs / threes).toFixed(3)}`);
  }
});

test('shared set sync: the trigger overlays of a set fire on one sync pick they all allow', () => {
  assert.equal(overlaySyncParam('lasers'), 'laser_sync');
  assert.equal(overlaySyncParam('color_strobe'), 'sync');
  assert.equal(overlaySyncParam('petals'), null, 'steady: none');
  const items = [
    { id: 'lasers', values: { laser_sync: 1 } }, { id: 'rings', values: { ring_sync: 2 } }, { id: 'fireworks', values: { fw_sync: 4 } },
    { id: 'petals', values: { size: 0.5 } },
  ];
  assert.equal(shareSync(items, () => 0.99), true);
  assert.equal(items[0].values.laser_sync, 5, 'Fireworks allow 4 and 5 only: the last of those');
  assert.equal(items[1].values.ring_sync, 5);
  assert.equal(items[2].values.fw_sync, 5);
  assert.deepEqual(items[3].values, { size: 0.5 });
  const cinema = [{ id: 'cinematic', values: { cn_burn_sync: 5 } }, { id: 'lasers', values: { laser_sync: 1 } }];
  shareSync(cinema, () => 0);
  assert.equal(cinema[1].values.laser_sync, 5, 'Cinematic burns on the bar only');
  assert.equal(shareSync([{ id: 'lasers', values: { laser_sync: 2 } }], () => 0), false, 'one alone keeps its own');
  // From the shuffle: every set with two or more shares one.
  for (const density of ['normal', 'wild']) {
    const { sets, stats } = rollMany(density, 9, 600);
    let shared = 0;
    for (const combo of sets) {
      const syncs = combo.items.map((item) => overlaySyncParam(item.id) && item.values[overlaySyncParam(item.id)]).filter((v) => v);
      if (syncs.length < 2) continue;
      shared += 1;
      assert.equal(new Set(syncs).size, 1, `${combo.key}: ${syncs}`);
    }
    assert.ok(shared > 10 && stats.sharedSync === shared, `${density}: ${shared} shared, ${stats.sharedSync} counted`);
  }
});

/* ---------------- The rhythm grid ---------------- */

/** The clock at `beats` (as reactor.js music() gives it). */
const musicAt = (beats, bpm, live = true) => {
  const whole = Math.floor(beats);
  return {
    live, bpm, beats, bar: Math.floor(whole / 4), beatInBar: (((whole % 4) + 4) % 4) + 1,
  };
};

test('the grid divider: the smallest power of two at most one hit a second, with hysteresis', () => {
  assert.equal(OVERLAY_SYNC_MAX_RATE, 1);
  assert.ok(OVERLAY_SYNC_HYSTERESIS > 0 && OVERLAY_SYNC_HYSTERESIS < 0.1);
  assert.equal(overlaySyncDivider(90), 2);
  assert.equal(overlaySyncDivider(120), 2);
  assert.equal(overlaySyncDivider(160), 4);
  assert.equal(overlaySyncDivider(200), 4);
  assert.equal(overlaySyncDivider(50), 1);
  assert.equal(overlaySyncDivider(400), 8);
  assert.equal(overlaySyncDivider(0), 0);
  assert.equal(overlaySyncDivider(Number.NaN), 0);
  // Held near a boundary: tempo jitter does not flip it.
  let d = overlaySyncDivider(120);
  for (const bpm of [119, 118, 120]) {
    d = overlaySyncDivider(bpm, d);
    assert.equal(d, 2, `${bpm}`);
  }
  d = overlaySyncDivider(121, d);
  assert.equal(d, 4, 'coarser as soon as the faster tempo would exceed the limit');
  for (const bpm of [126, 120, 115, 118]) {
    d = overlaySyncDivider(bpm, d);
    assert.equal(d, 4, `${bpm}: held`);
  }
  assert.equal(overlaySyncDivider(110, d), 2, 'clearly slower: finer');
});

/** Hits of `type` on each of `beats` (with `jitter` in beats); returns the
 *  beats let through. */
function gridRun(bpm, type, beats, jitter = 0) {
  const grid = createOverlaySyncGrid();
  const out = [];
  for (const beat of beats) {
    if (grid.admits(type, musicAt(beat + jitter, bpm))) out.push(beat);
  }
  return { out, grid };
}
const range = (n) => Array.from({ length: n }, (_, i) => i);

test('the grid: kicks fire in time from the downbeat at 90, 120, 160 and 200 BPM, early or late', () => {
  const expected = { 90: 2, 120: 2, 160: 4, 200: 4 };
  for (const [bpm, every] of Object.entries(expected)) {
    for (const jitter of [0, -0.12, 0.12]) {
      const { out, grid } = gridRun(Number(bpm), 'kick', range(32), jitter);
      assert.deepEqual(out, range(32).filter((b) => b % every === 0), `${bpm} BPM, jitter ${jitter}`);
      assert.equal(grid.divider, every);
      const rate = (out.length / 32) * (Number(bpm) / 60);
      assert.ok(rate <= OVERLAY_SYNC_MAX_RATE + 1e-9, `${bpm}: ${rate.toFixed(2)} a second`);
    }
  }
});

test('the grid: snare on the backbeat, hits between beats and repeats refused, bar and drop pass', () => {
  const backbeat = range(32).filter((b) => b % 2 === 1);
  assert.deepEqual(gridRun(120, 'snare', backbeat).out, backbeat, '120: every backbeat');
  assert.deepEqual(gridRun(200, 'snare', backbeat).out, backbeat.filter((b) => b % 4 === 1), '200: beat 2 of each bar');
  assert.deepEqual(gridRun(120, 'kick', [0.5, 1.5, 2.5]).out, [], 'isolated early misses do not shift the grid');
  const grid = createOverlaySyncGrid();
  assert.equal(grid.admits('kick', musicAt(4, 120)), true);
  assert.equal(grid.admits('kick', musicAt(4.05, 120)), false, 'the same beat once');
  assert.equal(grid.admits('beat', musicAt(4.05, 120)), true, 'another type has its own');
  for (const beat of [1, 2, 3, 5.5]) {
    assert.equal(grid.admits('bar', musicAt(beat, 200)), true);
    assert.equal(grid.admits('drop', musicAt(beat, 200)), true);
  }
  // No clock: off, everything passes (as before).
  const off = createOverlaySyncGrid();
  for (const music of [null, { live: false, bpm: 120, beats: 1.5 }, { live: true, bpm: 0, beats: 3.5 }, { live: true, bpm: 120 }]) {
    assert.equal(off.admits('kick', music), true);
  }
  assert.equal(off.divider, 0);
  assert.deepEqual(overlayGridBeat({ beats: 7.9 }), { beat: 8, off: Math.abs(7.9 - 8) });
  assert.deepEqual(overlayGridBeat({ ...musicAt(12.5, 120), beatPhase: 0.125, clockState: 'locked' }), { beat: 12, off: 0.125 });
  assert.deepEqual(overlayGridBeat({ ...musicAt(12.5, 120), bar: 0, beatInBar: 1, beatPhase: 0, clockState: 'searching' }), { beat: 13, off: 0.5 });
});

/** A reactor whose triggers count up when told (live unless `silent`). */
function fakeReactor() {
  const counts = {
    kick: 0, snare: 0, hat: 0, beat: 0, bar: 0, drop: 0,
  };
  const r = {
    silent: false,
    clock: 0,
    hit(type) { counts[type] += 1; },
    reactor: {
      getTrigger: (type) => ({ live: !r.silent, count: counts[type] }),
      getClock: () => r.clock,
    },
  };
  return r;
}

test('the flash gate on the grid: in time, one charge per frame, silence as before, none without a clock', () => {
  const r = fakeReactor();
  let clock = musicAt(0, 120);
  let charged = 0;
  const gate = createFlashGate({
    reactor: () => r.reactor, charge: () => { charged += 1; return true; }, sources: () => ({}), music: () => clock,
  });
  assert.ok(gate.grid);
  gate.getTrigger(1);
  const fired = [];
  for (let beat = 0; beat < 16; beat += 1) {
    r.clock = beat / 2;
    clock = musicAt(beat + 0.03, 120);
    r.hit('kick');
    const before = gate.getTrigger(1).count;
    if (before > fired.length) fired.push(beat);
  }
  assert.deepEqual(fired, [0, 2, 4, 6, 8, 10, 12, 14]);
  assert.equal(charged, 8, 'only grid hits are charged');
  assert.equal(gate.stats.offGrid, 8);
  // Silence: a hit heard while not live is never fired, grid or not.
  r.silent = true;
  clock = musicAt(16, 120);
  r.hit('kick');
  assert.equal(gate.getTrigger(1).count, 8);
  r.silent = false;
  assert.equal(gate.getTrigger(1).count, 8, 'not fired later');
  // The gate without a clock: no grid, every hit to the budget (as before).
  const r2 = fakeReactor();
  const plain = createFlashGate({ reactor: () => r2.reactor, charge: () => true, sources: () => ({}) });
  assert.equal(plain.grid, null);
  plain.getTrigger(1);
  for (let n = 0; n < 5; n += 1) { r2.clock = n * 0.1; r2.hit('kick'); plain.getTrigger(1); }
  assert.equal(plain.getTrigger(1).count, 5);
  assert.equal(plain.stats.offGrid, 0);
});

test('the flash gate recovers a persistently syncopated stream without synthesizing hits or bypassing the budget', () => {
  for (const [bpm, expected] of [[120, 1], [200, 1.2]]) {
    const r = fakeReactor();
    let clock = musicAt(0, bpm);
    const charged = [];
    const gate = createFlashGate({
      reactor: () => r.reactor,
      charge: () => { charged.push(r.clock); return charged.length !== 1; },
      sources: () => ({}),
      music: () => clock,
    });
    gate.getTrigger(1);
    for (let i = 0; i < 48; i += 1) {
      const beat = i + 0.45 + 0.05 * Math.sin(i / 5);
      r.clock = beat * 60 / bpm;
      clock = musicAt(beat, bpm);
      r.hit('kick');
      gate.getTrigger(1);
      gate.getTrigger(1);
    }
    assert.ok(charged.length >= 8);
    assert.ok(charged[0] <= 2.25, 'off-grid recovery starts promptly');
    for (let i = 1; i < charged.length; i += 1) {
      assert.ok(charged[i] - charged[i - 1] >= 1 - 1e-9, 'one pulse a second at most');
      assert.ok(charged[i] - charged[i - 1] < expected + 0.55, 'stays rhythmic with small hit jitter');
    }
    assert.equal(gate.getTrigger(1).count, charged.length - 1);
    assert.equal(gate.stats.refused, 1);
    r.clock += 2;
    assert.equal(gate.getTrigger(1).count, charged.length - 1, 'time passing alone produces no pulse');
  }
});

/* ---------------- The drive ---------------- */

const TAU = Math.PI * 2;
const forward = (from, to) => ((to - from) % TAU + TAU) % TAU;

test('the drive: a kick ratchets the twist forward once, slewed, and re-arms only after it falls', () => {
  const drive = createOverlayDrive();
  const dt = 1 / 60;
  let twist = 0;
  let moved = 0;
  const run = (sources, seconds, active = true) => {
    for (let t = 0; t < seconds; t += dt) {
      const out = drive.step(sources, dt, active);
      const d = forward(twist, out.twist);
      assert.ok(d <= DRIVE_TWIST_RATE * dt + 1e-9, `slewed (${d})`);
      moved += d;
      twist = out.twist;
    }
  };
  run({ kick: 0.5 }, 1); // held high: one ratchet only
  assert.ok(Math.abs(moved - DRIVE_TWIST_STEP) < 1e-6, `one step (${moved})`);
  run({ kick: 0.5 }, 1);
  assert.ok(Math.abs(moved - DRIVE_TWIST_STEP) < 1e-6, 'still held: no more');
  run({ kick: 0 }, 0.3);
  run({ kick: 0.5 }, 0.5);
  assert.ok(Math.abs(moved - 2 * DRIVE_TWIST_STEP) < 1e-6, 're-armed: a second step');
  assert.ok(drive.value.punch > 0 && drive.value.punch <= 1);
});

test('the drive: thrash (a kick held high, loud and dense) still drives it continuously', () => {
  const drive = createOverlayDrive();
  const dt = 1 / 60;
  const thrash = {
    kick: 0.6, bass: 0.9, mid: 0.7, high: 0.8, energy: 0.9,
  };
  let twist = 0;
  let moved = 0;
  let phase = 0;
  let phaseMoved = 0;
  for (let t = 0; t < 6; t += dt) {
    const out = drive.step(thrash, dt, true);
    moved += forward(twist, out.twist);
    twist = out.twist;
    phaseMoved += ((out.phase - phase) % 1 + 1) % 1;
    phase = out.phase;
    // Every second after the first keeps moving.
    if (t > 1) assert.ok(out.punch > 0.3, 'punch held up');
  }
  assert.ok(moved > 1.2, `twist moved ${moved.toFixed(2)} rad in 6 s with one kick`);
  assert.ok(phaseMoved > 0.5, `phase ${phaseMoved.toFixed(2)} turns`);
  assert.equal(drive.value.active, true);
});

test('the drive: velocity bounds hold for any music; silence and zero time freeze it', () => {
  const drive = createOverlayDrive();
  const random = seededRandom(5);
  const dt = 1 / 30;
  let last = { ...drive.value };
  for (let n = 0; n < 1800; n += 1) {
    const sources = {
      kick: random() < 0.3 ? random() : 0, bass: random(), mid: random(), high: random(), energy: random(),
    };
    const out = drive.step(sources, dt, true);
    assert.ok(forward(last.twist, out.twist) <= DRIVE_TWIST_RATE * dt + 1e-9);
    const hueStep = ((out.hue - last.hue) % 1 + 1) % 1;
    assert.ok(hueStep <= DRIVE_HUE_MAX * dt + 1e-9, `hue ${hueStep / dt} turns a second`);
    assert.ok(out.punch >= 0 && out.punch <= 1 && out.energy >= 0 && out.energy <= 1);
    assert.ok(out.twist >= 0 && out.twist < TAU && out.phase >= 0 && out.phase < 1 && out.hue >= 0 && out.hue < 1);
    last = { ...out };
  }
  assert.ok(DRIVE_HUE_MAX <= 0.14);
  // Silence: nothing turns, punch fades.
  const before = { ...drive.value };
  for (let n = 0; n < 90; n += 1) drive.step({ kick: 0.9, energy: 1 }, dt, false);
  assert.equal(drive.value.twist, before.twist);
  assert.equal(drive.value.phase, before.phase);
  assert.equal(drive.value.hue, before.hue);
  assert.equal(drive.value.active, false);
  assert.ok(drive.value.punch < 0.01, `punch ${drive.value.punch}`);
  // No time: nothing at all.
  const held = { ...drive.value };
  drive.step({ kick: 1, energy: 1 }, 0, true);
  assert.deepEqual({ ...drive.value }, held);
  // Back from silence: no stored ratchet jumps in.
  drive.step({ kick: 0 }, dt, true);
  assert.ok(forward(held.twist, drive.value.twist) <= DRIVE_TWIST_RATE * dt + 1e-9);
});

/* ---------------- Settings ---------------- */

test('visualizerOverlayDensity: Normal by default, only the two values, kept through normalizeSettings', () => {
  assert.deepEqual(VISUALIZER_OVERLAY_DENSITIES, OVERLAY_DENSITY_MODES);
  assert.equal(normalizeVisualizerExtras({}).visualizerOverlayDensity, 'normal');
  assert.equal(normalizeVisualizerExtras({ visualizerOverlayDensity: 'wild' }).visualizerOverlayDensity, 'wild');
  for (const bad of ['Wild', 'loud', 1, null]) assert.equal(normalizeVisualizerExtras({ visualizerOverlayDensity: bad }).visualizerOverlayDensity, 'normal');
  const saved = normalizeSettings({ visualizerOverlayDensity: 'wild' });
  assert.equal(saved.visualizerOverlayDensity, 'wild');
  assert.equal(normalizeSettings(JSON.parse(JSON.stringify(saved))).visualizerOverlayDensity, 'wild', 'round trip');
});

/* ---------------- Wild re-roll ---------------- */

test('the Wild re-roll: a new set as the bar clock crosses each 8 bars; off or Normal never', () => {
  const reroll = createOverlayReroll();
  const crossed = [];
  for (let bars = 0.5; bars < 30; bars += 0.25) if (reroll.step(bars, true, 8)) crossed.push(bars);
  assert.deepEqual(crossed, [8, 16, 24]);
  const normal = createOverlayReroll();
  for (let bars = 0; bars < 30; bars += 0.25) assert.equal(normal.step(bars, true, OVERLAY_DENSITY_PROFILES.normal.reRollBars), false);
  const paused = createOverlayReroll();
  assert.equal(paused.step(7.5, true, 8), false);
  assert.equal(paused.step(8.5, false, 8), false, 'off');
  assert.equal(paused.step(9, true, 8), false, 'the count starts again when it comes back');
  assert.equal(paused.step(16, true, 8), true);
  assert.equal(paused.step(Number.NaN, true, 8), false);
  // The tab steps it every live frame with the bar clock and the resolved reroll bars.
  const tab = readFileSync(new URL('../src/visualizer/index.js', import.meta.url), 'utf8');
  assert.match(tab, /overlayReroll\.step\(driftState\.musicBars, rerollOn, overlayRerollBars\(overlayTiming, overlayDensity\)\)/);
  assert.match(tab, /density: overlayDensity,/);
  assert.match(tab, /overlayLayer\.render\(now, dt, state\.sources, overlayDrive\.step\(state\.sources, dt, state\.live\)\)/);
});

/* ---------------- Change overlays timing ---------------- */

test('visualizerOverlayTiming: scene or 2/4/8/16/32 (numbers or strings), invalid falls back to scene', () => {
  assert.deepEqual([...VISUALIZER_OVERLAY_TIMINGS], ['scene', 2, 4, 8, 16, 32]);
  assert.equal(DEFAULT_VISUALIZER_OVERLAY_TIMING, 'scene');
  assert.equal(normalizeVisualizerOverlayTiming('scene'), 'scene');
  for (const bars of [2, 4, 8, 16, 32]) {
    assert.equal(normalizeVisualizerOverlayTiming(bars), bars);
    assert.equal(normalizeVisualizerOverlayTiming(String(bars)), bars);
  }
  for (const bad of [undefined, null, '', '   ', 'Scene', 'wild', 0, 1, 3, 6, 64, -4, true, false, Number.NaN, {}]) {
    assert.equal(normalizeVisualizerOverlayTiming(bad), 'scene', `reject ${String(bad)}`);
  }
  assert.equal(normalizeVisualizerExtras({}).visualizerOverlayTiming, 'scene');
  assert.equal(normalizeVisualizerExtras({ visualizerOverlayTiming: '4' }).visualizerOverlayTiming, 4);
  const saved = normalizeSettings({ visualizerOverlayTiming: 2 });
  assert.equal(saved.visualizerOverlayTiming, 2);
  assert.equal(normalizeSettings(JSON.parse(JSON.stringify(saved))).visualizerOverlayTiming, 2, 'round trip');
});

test('overlayRerollBars: explicit bars override both Normal and Wild; scene falls back to density profile', () => {
  for (const bars of [2, 4, 8, 16, 32]) {
    assert.equal(overlayRerollBars(bars, 'normal'), bars);
    assert.equal(overlayRerollBars(bars, 'wild'), bars);
  }
  assert.equal(overlayRerollBars('scene', 'normal'), 0);
  assert.equal(overlayRerollBars('scene', 'wild'), 8);
  // Explicit 2 and 4 bars reroll in Normal mode too.
  for (const every of [2, 4]) {
    const reroll = createOverlayReroll();
    const crossed = [];
    for (let bars = 0.25; bars <= 10; bars += 0.25) {
      if (reroll.step(bars, true, overlayRerollBars(every, 'normal'))) crossed.push(bars);
    }
    assert.deepEqual(crossed, every === 2 ? [2, 4, 6, 8, 10] : [4, 8]);
  }
  // Switching bars mid-stream re-anchors cleanly without an immediate spurious reroll.
  const mid = createOverlayReroll();
  assert.equal(mid.step(9.5, true, 8), false);
  assert.equal(mid.step(9.75, true, 2), false, 're-anchored on new cadence');
  assert.equal(mid.step(10, true, 2), true, 'fires on the next 2-bar boundary');
});

/* ---------------- In the tab ---------------- */

async function mount(settings = {}) {
  const h = createClockHarness();
  const vis = fakeDocWithElements({ width: 1280, height: 720 });
  const win = fakeResizeObserverWin(fakeMotion(false));
  const node = fakeAnalyser({ level: 60, db: -60 });
  const source = {
    playing: false,
    isPlaying() { return this.playing; },
    isAudible: () => true,
    getAnalyser() { return this.playing ? node : null; },
    getVolume: () => 1,
    release() {},
  };
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const saved = [];
  const listeners = new Set();
  let current = normalizeSettings({ visualizerNoticeSeen: true, ...settings });
  const session = mountVisualizer(new FakeNodeEl('div'), {
    signal,
    getSettings: () => current,
    saveSettings: (partial) => { saved.push(partial); current = normalizeSettings({ ...current, ...partial }); },
    subscribeSettings: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    win,
    doc: vis.doc,
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
    loopOptions: h.io,
    flashLedger: createFlashLedger(),
    random: seededRandom(3),
    loadFxLibrary: async () => import('../src/visualizer/vendor/psychedelia/engine/post-fx-library.js'),
    loadOverlays: async () => ({ default: loadOverlays }),
  });
  for (let round = 0; round < 400 && !session.switcher.current; round += 1) {
    await settle(() => Boolean(session.switcher.current), 20);
    h.run(COMPILE_POLL_MS);
  }
  assert.ok(session.switcher.current, 'first scene');
  const pushSettings = (partial) => {
    current = normalizeSettings({ ...current, ...partial });
    for (const fn of listeners) fn(current);
  };
  return {
    session, saved, controls: session.controls, h, source, node, signal, pushSettings,
  };
}

const pressed = (buttons) => buttons.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.getAttribute('data-density'));
const change = (node, value) => { node.checked = value; node.dispatchEvent(new Event('change')); };
const click = (node) => node.dispatchEvent(new Event('click'));

test('the panel: an Overlay shuffle Normal / Wild choice, saved, rolling a fresh set, greyed without the shuffle', async () => {
  const { session, saved, controls } = await mount();
  const buttons = controls.overlaysDensityButtons;
  assert.deepEqual(buttons.map((b) => b.textContent), ['Normal', 'Wild']);
  assert.ok(controls.overlaysMore.contains(controls.overlaysDensity));
  assert.deepEqual(pressed(buttons), ['normal']);
  assert.ok(buttons.every((b) => b.disabled), 'overlays off: greyed');
  change(controls.overlaysToggle, true);
  assert.ok(buttons.every((b) => !b.disabled));
  const rolls = session.overlays.shuffle.stats.rolls;
  click(buttons[1]);
  assert.deepEqual(pressed(buttons), ['wild']);
  assert.deepEqual(saved.at(-1), { visualizerOverlayDensity: 'wild' });
  assert.equal(session.overlays.shuffle.stats.rolls, rolls + 1, 'a fresh set at once');
  const count = saved.length;
  click(buttons[1]);
  assert.equal(saved.length, count, 'the same choice again: nothing');
  change(controls.overlaysShuffle, false);
  assert.ok(buttons.every((b) => b.disabled), 'shuffle off: greyed');
  session.destroy();
  const again = await mount({ visualizerOverlayDensity: 'wild', visualizerOverlays: true });
  assert.deepEqual(pressed(again.controls.overlaysDensityButtons), ['wild'], 'the saved choice shown');
  again.session.destroy();
});

const selectVal = (node, value) => { node.value = String(value); node.dispatchEvent(new Event('change')); };

test('the panel: Change overlays timing dropdown renders, disables without Overlays/Shuffle, persists, and rerolls in Normal mode', async () => {
  assert.deepEqual(OVERLAY_TIMING_CHOICES, [
    ['scene', 'With the scene'],
    [2, 'Every 2 bars'],
    [4, 'Every 4 bars'],
    [8, 'Every 8 bars'],
    [16, 'Every 16 bars'],
    [32, 'Every 32 bars'],
  ]);
  const {
    session, saved, controls, h, source, node, signal, pushSettings,
  } = await mount();
  const timing = controls.overlaysTiming;
  assert.ok(timing, 'overlaysTiming control exposed');
  assert.equal(timing.getAttribute('aria-label'), OVERLAY_TEXT.timing);
  assert.ok(timing.className.split(/\s+/).includes('viz-ov-timing'));
  assert.deepEqual(
    timing.children.map((opt) => [opt.value, opt.textContent]),
    OVERLAY_TIMING_CHOICES.map(([v, label]) => [String(v), label]),
  );
  // Placed right after densityField and before poolField inside overlaysMore.
  const kids = controls.overlaysMore.children;
  const densityIdx = kids.indexOf(controls.overlaysDensity);
  const poolIdx = kids.indexOf(controls.overlaysPool);
  const timingFieldIdx = kids.findIndex((child) => child.contains(timing));
  assert.ok(densityIdx >= 0 && timingFieldIdx === densityIdx + 1 && poolIdx === timingFieldIdx + 1, 'after densityField, before poolField');
  assert.equal(kids[timingFieldIdx].getAttribute('title'), OVERLAY_TEXT.timingTitle);
  assert.equal(timing.value, 'scene');
  assert.equal(timing.disabled, true, 'overlays off: disabled');

  change(controls.overlaysToggle, true);
  assert.equal(timing.disabled, false, 'overlays and shuffle on: enabled');

  selectVal(timing, '2');
  assert.equal(timing.value, '2');
  assert.deepEqual(saved.at(-1), { visualizerOverlayTiming: 2 });
  const savedBefore = saved.length;
  selectVal(timing, '2');
  assert.equal(saved.length, savedBefore, 'same choice again: no extra save');

  change(controls.overlaysShuffle, false);
  assert.equal(timing.disabled, true, 'shuffle off: disabled');
  change(controls.overlaysShuffle, true);
  assert.equal(timing.disabled, false, 'shuffle back on: enabled');

  // External settings sync updates the dropdown.
  pushSettings({ visualizerOverlayTiming: 4 });
  assert.equal(timing.value, '4');

  // Live audio in Normal mode rerolls overlays on the 4-bar cadence (and 2-bar cadence).
  source.playing = true;
  node.level = 200;
  node.db = -25;
  signal.refresh();
  h.run(200);
  const rollsBefore4 = session.overlays.shuffle.stats.rolls;
  for (let step = 0; step < 30; step += 1) h.run(500); // 15s (~7.5 bars at 120 BPM)
  assert.ok(session.overlays.shuffle.stats.rolls > rollsBefore4, 'Normal mode with Every 4 bars rerolls overlays');

  selectVal(timing, '2');
  const rollsBefore2 = session.overlays.shuffle.stats.rolls;
  for (let step = 0; step < 20; step += 1) h.run(500); // 10s (~5 bars at 120 BPM)
  assert.ok(session.overlays.shuffle.stats.rolls >= rollsBefore2 + 2, 'Normal mode with Every 2 bars rerolls multiple times');

  session.destroy();

  // Saved value restored on mount.
  const restored = await mount({ visualizerOverlays: true, visualizerOverlayTiming: 4 });
  assert.equal(restored.controls.overlaysTiming.value, '4');
  assert.equal(restored.controls.overlaysTiming.disabled, false);
  restored.session.destroy();
});
