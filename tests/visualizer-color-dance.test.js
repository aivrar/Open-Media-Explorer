import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COLOR_DANCE_KICK_ON, COLOR_DANCE_MAX_STEPS_PER_S, COLOR_DANCE_MAX_TURNS_PER_S, createColorDance,
} from '../src/visualizer/color-dance.js';
import {
  COLOUR_DANCE_COUNTER, COLOUR_TRAVEL_GLSL, LUMA, colourDance, colourTravel,
} from '../src/visualizer/colour-travel.js';
import { FLASH_LIMITS } from '../src/visualizer/flash-limiter.js';
import { createFxChain } from '../src/visualizer/fx-chain.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

/* The colour dance (color-dance.js) and its sinks: the colour-travel pass,
   the DIFS tunnel rings and the u_trip upload. No GPU. */

const DT = 1 / 60;
/** 150 bpm: a limited kick (0.45) for 80 ms on every beat. */
const beatKick = (t) => ((t * 2.5) % 1 < 0.2 ? 0.45 : 0.05);

/** Runs `seconds` of frames; `input(t)` gives each frame's values. Returns
 *  the per-frame hue moves (wrap-adjusted, in turns) and the last uniform. */
function play(dance, seconds, input = () => ({}), base = { driftScale: 1 }) {
  const moves = [];
  let hue = dance.uniform[1]; // as uploaded (float32)
  let last = null;
  for (let frame = 0; frame < Math.round(seconds / DT); frame += 1) {
    const t = frame * DT;
    last = dance.step({ dt: DT, ...base, ...input(t) });
    let move = last[1] - hue;
    if (move < -0.5) move += 1;
    if (move > 0.5) move -= 1;
    moves.push(move);
    hue = last[1];
  }
  return { moves, last, total: moves.reduce((a, b) => a + b, 0) };
}

test('a dense plateau (level, highs, mids, no kick edges) turns the hue on its own', () => {
  const thrash = play(createColorDance(), 10, () => ({ level: 0.8, highs: 0.6, mids: 0.5, kick: 0.6 }));
  const quiet = play(createColorDance(), 10, () => ({ level: 0, highs: 0, mids: 0 }));
  assert.ok(thrash.total > 0.5, `plateau: ${thrash.total} turns in 10 s`);
  assert.ok(thrash.total > 4 * quiet.total, `${thrash.total} vs ${quiet.total}`);
  for (const move of thrash.moves) assert.ok(move >= 0 && move <= COLOR_DANCE_MAX_TURNS_PER_S * DT + 1e-6);
});

test('limiter-realistic kicks (0.45) take one-way beat steps, at most 3 a second', () => {
  assert.ok(COLOR_DANCE_KICK_ON < FLASH_LIMITS.maxPulseDepth / 2);
  const kicked = createColorDance();
  const calm = createColorDance();
  const a = play(kicked, 8, (t) => ({ kick: beatKick(t) }));
  const b = play(calm, 8, () => ({ kick: 0.05 }));
  assert.ok(kicked.steps >= 18 && kicked.steps <= 8 * 2.5 + 1, `${kicked.steps} steps for 20 beats`);
  assert.equal(calm.steps, 0);
  assert.ok(a.total > b.total + 0.3, `beats add ${a.total - b.total} turns`);
  for (const move of a.moves) assert.ok(move >= 0, 'one way only');
  assert.ok(a.last[2] >= 0 && a.last[2] <= 1, 'beat level 0..1');
});

test('the angular speed cap (0.14 turns a second) and the step cap (3 a second) hold however hard it is pushed', () => {
  /** Kick and snare take turns rising, 10 times a second each. */
  const pounding = (t) => {
    const on = Math.floor(t * 20) % 2 === 0;
    return {
      kick: on ? 0.6 : 0, snare: on ? 0 : 0.6, level: 1, highs: 1, mids: 1, bass: 1,
    };
  };
  const { moves } = play(createColorDance(), 20, pounding);
  for (const move of moves) assert.ok(move >= 0 && move <= COLOR_DANCE_MAX_TURNS_PER_S * DT + 1e-6, `${move / DT} turns a second`);
  assert.ok(Math.max(...moves) > 0.9 * COLOR_DANCE_MAX_TURNS_PER_S * DT, 'it runs at the cap');
  // Steps in any rolling second, at a drift depth above 1 too.
  const dance = createColorDance();
  const steps = [];
  let before = 0;
  for (let frame = 0; frame < 20 * 60; frame += 1) {
    const t = frame * DT;
    dance.step({ dt: DT, driftScale: 1.6, ...pounding(t) });
    if (dance.steps > before) steps.push(t);
    before = dance.steps;
  }
  for (const start of steps) {
    const inWindow = steps.filter((s) => s >= start && s < start + 1 - 1e-9).length;
    assert.ok(inWindow <= COLOR_DANCE_MAX_STEPS_PER_S, `${inWindow} steps in the second from ${start}`);
  }
  assert.ok(steps.length >= 50, `it does step (${steps.length})`);
});

test('neutral with drift off or reduced motion: frozen, then exactly (0, 0, 0, 0)', () => {
  const off = createColorDance();
  const still = play(off, 5, (t) => ({ kick: beatKick(t), level: 1 }), { driftScale: 0 });
  assert.deepEqual([...still.last], [0, 0, 0, 0]);
  assert.equal(off.steps, 0);
  const negative = play(createColorDance(), 2, () => ({ level: 1 }), { driftScale: -1 });
  assert.deepEqual([...negative.last], [0, 0, 0, 0]);

  const dance = createColorDance();
  play(dance, 6, (t) => ({ kick: beatKick(t), level: 0.8 }));
  assert.ok(dance.warpAmp > 0.9 && dance.huePhase > 0);
  // Reduced motion: neutral at once.
  const reduced = dance.step({
    dt: DT, driftScale: 1, reducedMotion: true, kick: 0.6, level: 1,
  });
  assert.deepEqual([...reduced], [0, 0, 0, 0]);
  // Drift switched off: the hue holds while the amount eases out, then all 0.
  play(dance, 6, (t) => ({ kick: beatKick(t), level: 0.8 }));
  const held = dance.huePhase;
  const fading = play(dance, 1, (t) => ({ kick: beatKick(t), level: 1 }), { driftScale: 0 });
  for (const move of fading.moves) assert.equal(move, 0, 'frozen');
  assert.equal(dance.huePhase, held);
  assert.ok(dance.warpAmp > 0 && dance.warpAmp < 1, 'eased, not cut');
  const done = play(dance, 3, () => ({ level: 1 }), { driftScale: 0 });
  assert.deepEqual([...done.last], [0, 0, 0, 0]);
  // A redraw (dt 0) moves nothing.
  const again = createColorDance();
  play(again, 2, () => ({ level: 1 }));
  const snapshot = [...again.uniform];
  again.step({
    dt: 0, driftScale: 1, kick: 0.6, level: 1,
  });
  assert.deepEqual([...again.uniform], snapshot);
});

const luminance = (c) => c.reduce((sum, channel, index) => {
  const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return sum + LUMA[index] * linear;
}, 0);

test('the colour pass\'s dance keeps every pixel\'s luminance; at amount 0 it is colour travel exactly', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 20000; i += 1) {
    const c = [random(), random(), random()];
    const angle = (random() - 0.5) * 0.7;
    const dance = [random(), random(), COLOUR_DANCE_COUNTER];
    const out = colourDance(c, angle, dance);
    assert.ok(Math.abs(luminance(out) - luminance(c)) < 1e-6, `${c} ${dance}`);
    for (const v of out) assert.ok(v >= -1e-9 && v <= 1 + 1e-9);
    const plain = colourDance(c, angle, [dance[0], 0, COLOUR_DANCE_COUNTER]);
    colourTravel(c, angle).forEach((v, k) => assert.ok(Math.abs(v - plain[k]) < 1e-12));
  }
  // Bright and dark pixels of one hue turn different ways (the counter-turn).
  const hueOf = ([r, g, b]) => Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b);
  const dark = colourDance([0.3, 0.05, 0.05], 0, [0, 1, COLOUR_DANCE_COUNTER]);
  const bright = colourDance([1, 0.55, 0.55], 0, [0, 1, COLOUR_DANCE_COUNTER]);
  assert.ok(hueOf(dark) * hueOf(bright) < 0, `opposite ways (${hueOf(dark)}, ${hueOf(bright)})`);
  assert.match(COLOUR_TRAVEL_GLSL, /vec3 colourDance\(vec3 c, float angle, vec3 dance\)/);
  assert.match(COLOUR_TRAVEL_GLSL, /mix\(base, rotateChroma\(linear, turn\), amount\)/);
});

test('the FX chain runs the colour pass for the dance alone, with u_dance, and bypasses it when neutral', () => {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  assert.equal(chain.begin(8, 8), null);
  chain.setColourTravel(0, Float32Array.of(3.5, 0, 0, 0.6));
  assert.equal(chain.active, false, 'warp amplitude alone is neutral');
  assert.equal(chain.begin(8, 8), null);
  assert.equal(chain.finish({ time: 0 }), false);
  assert.equal(gl.framebuffersMade, 0);
  assert.equal(gl.screenDraws, 0);
  chain.setColourTravel(0, Float32Array.of(3.5, 0.25, 0.4, 0.5));
  assert.ok(chain.begin(8, 8));
  chain.finish({ time: 1 });
  assert.equal(chain.stats.draws, 1);
  assert.deepEqual(gl.uniforms.get('u_dance'), [0.25, 0.5, COLOUR_DANCE_COUNTER]);
  assert.deepEqual(gl.uniforms.get('u_angle'), [0]);
  chain.setColourTravel(0, Float32Array.of(3.5, 0.25, 0.4, 0));
  chain.release();
  assert.equal(chain.begin(8, 8), null, 'amount 0: bypassed');
  chain.setColourTravel(0.2, null);
  assert.ok(chain.begin(8, 8), 'travel alone as before');
  chain.finish({ time: 2 });
  chain.setColourTravel(0, Float32Array.of(3.5, 0, 0.4, 1));
  const restored = new FakeGL();
  chain.restore(restored);
  assert.ok(chain.begin(8, 8), 'beat alone keeps the dance active after restore');
  chain.finish({ time: 3 });
  assert.deepEqual(restored.uniforms.get('u_dance'), [0, 1, COLOUR_DANCE_COUNTER]);
  chain.destroy();
});

test('the renderer steps the dance once a frame and uploads u_trip to the DIFS rings; neutral with drift off', async () => {
  const entry = sceneById('difs_tunnel_flight');
  const gl = new FakeGL();
  const renderer = createSceneRenderer({
    canvas: { width: 16, height: 9 }, gl, mode: 'webgl2', random: () => 0.25,
  });
  const def = renderer.register(await entry.load(), entry.id);
  assert.match(def.shader, /uniform vec4 u_trip;/);
  assert.match(def.shader, /tint = mix\(tint, ringDance\(tint, turn\), 0\.85 \* dance\)/);
  assert.match(def.shader, /float dance = clamp\(u_trip\.w, 0\.0, 1\.0\) \* ring;/);
  renderer.useSceneNow(def, [], entry.defaults);
  const frame = (time, scale) => ({
    time,
    dt: DT,
    audio: {
      level: 0.8, high: 0.6, mid: 0.5, bass: 0.7,
    },
    beat: { kick: beatKick(time) },
    sources: {},
    zoom: 1,
    drift: { bars: time * 150 / 240, scale },
  });
  for (let index = 0; index < 120; index += 1) renderer.draw(frame(index * DT, 0));
  assert.deepEqual(gl.uniforms.get('u_trip'), [0, 0, 0, 0], 'drift off: neutral');
  for (let index = 120; index < 600; index += 1) renderer.draw(frame(index * DT, 1));
  const [creep, hue, , amount] = gl.uniforms.get('u_trip');
  assert.ok(creep > 0 && hue > 0 && amount > 0.9, `${gl.uniforms.get('u_trip')}`);
  // A redraw of the same frame does not step it.
  const before = [...renderer.trip];
  renderer.draw(frame(599 * DT, 1));
  assert.deepEqual([...renderer.trip], before);
  renderer.destroy();
});
