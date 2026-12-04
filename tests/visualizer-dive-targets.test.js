import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DIVE_MAX, DIVE_SCENES, diveTable, diveTableKey, diveTargetsFor,
} from '../src/visualizer/dive-targets.js';
import {
  VIEW_MOUSE_RANGE, VIEW_ROTATION_MAX, VIEW_ZOOM_RANGE, createViewMotion,
} from '../src/visualizer/view-motion.js';
import {
  LATTICE_PERIOD_PARAM, sceneDriftPlan, sceneDriftViolation,
} from '../src/visualizer/drift.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import {
  SCENES, SCENE_DRIFT, SPEED_CAPS, sceneById, sceneCappedParams,
} from '../src/visualizer/scenes.js';
import {
  DIVE_GOLDEN_ANGLE, DIVE_START, DIVE_WRAP_SCENES, diveRegistry, diveShaderFor, withDiveShader,
} from '../src/visualizer/dive-wrap.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

/* Dive targets (dive-targets.js), the view steer (view-motion.js), the
   lattice guard on slow drift and the woken defaults. No GPU. */

/* ---------------- Dive tables ---------------- */

/** One step of each dive shader's iteration, as its GLSL does it. */
function stepper(sceneId, { power = 2, mode = 0 } = {}) {
  const square = (x, y) => [x * x - y * y, 2 * x * y];
  if (sceneId === 'burning_ship' || (sceneId === 'orbit_trap' && mode === 2)) {
    return (x, y) => square(Math.abs(x), Math.abs(y));
  }
  if (sceneId === 'tricorn') return (x, y) => square(x, -y);
  if (sceneId === 'multibrot') {
    return (x, y) => {
      const r = Math.pow(Math.hypot(x, y), power);
      const a = Math.atan2(y, x) * power;
      return [r * Math.cos(a), r * Math.sin(a)];
    };
  }
  return square;
}

function escapeCount(step, cx, cy, most) {
  let x = 0;
  let y = 0;
  for (let index = 0; index < most; index += 1) {
    [x, y] = step(x, y);
    x += cx;
    y += cy;
    if (x * x + y * y > 256) return index + 1;
  }
  return most;
}

/** Distinct escape counts and points inside on a grid of half-width `h`. */
function detail(step, cx, cy, h, size = 8, most = 300) {
  const seen = new Set();
  let inside = 0;
  for (let i = 0; i < size; i += 1) {
    for (let j = 0; j < size; j += 1) {
      const n = escapeCount(step, cx + h * ((2 * i) / (size - 1) - 1), cy + h * ((2 * j) / (size - 1) - 1), most);
      if (n >= most) inside += 1;
      else seen.add(n);
    }
  }
  return { distinct: seen.size, inside, total: size * size };
}

const CASES = [
  ['mandelbrot', {}, [0, 0]],
  ['mandelbrot_deep', {}, [0, 0]],
  ['burning_ship', {}, [0, 0]],
  ['tricorn', { power: 2 }, [0, 0]],
  ['multibrot', { power: 2 }, [0, 0]],
  ['multibrot', { power: 3 }, [0, 0]],
  ['multibrot', { power: 4 }, [0, 0]],
  ['multibrot', { power: 5 }, [0, 0]],
  ['orbit_trap', { mode: 0 }, [-0.5, 0]],
  ['orbit_trap', { mode: 2 }, [-1.75, -0.03]],
];

test('every dive fractal has 8 to 12 finite boundary points, packed for u_dive_targets[12]', () => {
  assert.deepEqual([...DIVE_SCENES].sort(), ['burning_ship', 'mandelbrot', 'mandelbrot_deep', 'multibrot', 'orbit_trap', 'tricorn']);
  for (const [id, options] of CASES) {
    const table = diveTargetsFor(id, { seed: 5, ...options });
    assert.ok(table, `${id} ${JSON.stringify(options)}`);
    assert.ok(table.flat instanceof Float32Array);
    assert.equal(table.flat.length, DIVE_MAX * 2);
    assert.ok(table.count >= 8 && table.count <= 12, `${id}: ${table.count}`);
    for (let index = 0; index < DIVE_MAX * 2; index += 1) {
      assert.ok(Number.isFinite(table.flat[index]), `${id}[${index}]`);
      if (index >= table.count * 2) assert.equal(table.flat[index], 0, 'unused slots 0');
    }
    // Distinct points, none at the origin.
    const points = new Set();
    for (let index = 0; index < table.count; index += 1) points.add(`${table.flat[index * 2]},${table.flat[index * 2 + 1]}`);
    assert.equal(points.size, table.count, `${id}: distinct`);
  }
  for (const id of ['starfield', 'kleinian', 'julia', '']) assert.equal(diveTargetsFor(id), null, id);
});

test('each point lies on its own fractal\'s boundary (the shader\'s formula and signs): detail at a wide and a deep view, never all inside', () => {
  for (const [id, options, [ox, oy]] of CASES) {
    const step = stepper(id, options);
    const rows = diveTable(id, options);
    for (const [x, y] of rows) {
      // The point as the GPU gets it (float32), in the fractal's own plane.
      const cx = Math.fround(x) + ox;
      const cy = Math.fround(y) + oy;
      for (const h of [1.5e-3, 1.5e-6]) {
        const seen = detail(step, cx, cy, h);
        assert.ok(seen.distinct >= 6, `${id} ${JSON.stringify(options)} (${x}, ${y}) at ${h}: ${seen.distinct} escape counts`);
        assert.ok(seen.inside < seen.total, `${id} (${x}, ${y}) at ${h}: not all inside`);
      }
    }
  }
});

test('Burning Ship\'s points sit on its ship side (negative imaginary, no flip) and would miss with the axis flipped', () => {
  const rows = diveTable('burning_ship');
  assert.ok(rows.every(([, y]) => y < 0), 'all at negative imaginary');
  const step = stepper('burning_ship');
  const flippedMiss = rows.filter(([x, y]) => detail(step, x, -y, 1.5e-6).distinct < 6).length;
  assert.ok(flippedMiss > rows.length / 2, `most mirrored points show no detail (${flippedMiss} of ${rows.length})`);
});

test('a seed gives its own order of the same points: the same seed the same order, other seeds others', () => {
  for (const [id, options] of CASES) {
    const first = diveTargetsFor(id, { seed: 1, ...options });
    assert.deepEqual(diveTargetsFor(id, { seed: 1, ...options }), first, `${id}: deterministic`);
    const orders = new Set();
    for (let seed = 0; seed < 8; seed += 1) {
      const table = diveTargetsFor(id, { seed, ...options });
      orders.add([...table.flat].join(','));
      const pairs = (t) => Array.from({ length: t.count }, (_, k) => `${t.flat[k * 2]},${t.flat[k * 2 + 1]}`).sort().join(';');
      assert.equal(pairs(table), pairs(first), `${id}: the same points`);
    }
    assert.ok(orders.size >= 6, `${id}: orders differ (${orders.size} of 8)`);
  }
});

test('powers and modes: Multibrot by its whole power, none far from one or above 5; Tricorn at 2 only; Orbit Trap none in Julia mode', () => {
  const flat = (options) => [...diveTargetsFor('multibrot', { seed: 3, ...options }).flat].join(',');
  const byPower = new Set([2, 3, 4, 5].map((power) => flat({ power })));
  assert.equal(byPower.size, 4, 'a table per power');
  assert.equal(flat({ power: 3.15 }), flat({ power: 3 }), 'a kick-pushed power keeps its table');
  assert.equal(flat({}), flat({ power: 3 }), 'its default power 3');
  assert.equal(diveTargetsFor('multibrot', { power: 3.5 }), null);
  assert.equal(diveTargetsFor('multibrot', { power: 7 }), null);
  assert.equal(diveTargetsFor('tricorn', { power: 3 }), null);
  assert.ok(diveTargetsFor('tricorn'));
  assert.equal(diveTargetsFor('orbit_trap', { mode: 1 }), null, 'Julia');
  assert.notEqual(diveTableKey('multibrot', { power: 3 }), diveTableKey('multibrot', { power: 4 }));
  assert.equal(diveTableKey('multibrot', { power: 3.1 }), diveTableKey('multibrot', { power: 2.9 }));
  assert.equal(diveTableKey('orbit_trap', { fractal_type: 2 }), 'orbit_trap:2');
  assert.equal(diveTableKey('starfield', {}), null);
});

/* ---------------- The dive wrap (dive-wrap.js) ---------------- */

/** A dive scene's definition exactly as its vendored file registers it. */
async function vendoredDef(id) {
  let given = null;
  const module = await sceneById(id).load();
  module.default({ EffectRegistry: { register: (def) => { given = def; } } });
  assert.ok(given, id);
  return given;
}

const count = (text, needle) => text.split(needle).length - 1;

test('the dive wrap matches every replacement in every dive fractal, so a vendor re-import cannot silently drop it', async () => {
  assert.deepEqual(Object.keys(DIVE_WRAP_SCENES).sort(), ['burning_ship', 'mandelbrot', 'mandelbrot_deep', 'multibrot', 'tricorn']);
  assert.ok(DIVE_START >= 2.8 && DIVE_START <= 3.2);
  assert.equal(DIVE_GOLDEN_ANGLE, 2.39996323);
  for (const id of Object.keys(DIVE_WRAP_SCENES)) {
    const def = await vendoredDef(id);
    assert.ok(def.diveTargets, `${id} steers its dives by the table (u_dive_count)`);
    const wrapped = diveShaderFor(id, def.shader);
    assert.deepEqual(wrapped.matched, {
      prelude: true, palette: true, view: true, dive: true, nextDive: true,
    }, id);
    assert.equal(wrapped.ok, true, id);
    const out = wrapped.shader;
    // The pieces are all there, once each where they are used.
    assert.equal(count(out, 'float psyDivePalShift = 0.0;'), 1, id);
    assert.equal(count(out, 't += psyDivePalShift;'), 1, id);
    assert.equal(count(out, 'psyDiveTurn(uv, psyDiveCycle)'), 1, id);
    assert.equal(count(out, ') + psyDiveStart();'), 2, `${id}: the dive and the next dive`);
    // Classic One-Way mode is left as it was.
    assert.ok(out.includes('if (psyDiveStart() <= 0.0) return uv;'), id);
    assert.ok(out.includes('return u_zoom_mode < 0.5 && u_dive_count > 0.5 ? 3.0 : 0.0;'), id);
    // Still a valid shader shape: every brace and bracket closed, the
    // helpers declared after the uniforms they read and before their use.
    for (const [open, close] of [['{', '}'], ['(', ')'], ['[', ']']]) assert.equal(count(out, open), count(out, close), `${id}: ${open}${close}`);
    assert.ok(out.indexOf('uniform float u_zoom_mode;') < out.indexOf('float psyDiveStart()'), id);
    assert.ok(out.indexOf('float psyDivePalShift') < out.indexOf('t += psyDivePalShift;'), id);
    assert.ok(out.indexOf('vec2 psyDiveTurn(') < out.indexOf('psyDiveTurn(uv, psyDiveCycle)'), id);
    // Every line of the vendored shader is still there, bar the three changed
    // (the plane's turn, the dive and the next dive); every added line ASCII.
    const kept = new Set(out.split('\n'));
    const lost = def.shader.split('\n').filter((line) => !kept.has(line));
    assert.equal(lost.length, 3, `${id}: ${lost.join(' | ')}`);
    const before = new Set(def.shader.split('\n'));
    for (const line of out.split('\n').filter((row) => !before.has(row))) assert.match(line, /^[\x20-\x7e]*$/, `${id}: ASCII`);
    // Through the registry wrapper: the same text, the def otherwise the same.
    let registered = null;
    diveRegistry({ register: (given) => { registered = given; } }).register(def);
    assert.equal(registered.shader, out, id);
    assert.equal(registered.name, id);
    assert.equal(registered.diveTargets, def.diveTargets);
    assert.notEqual(def.shader, out, 'the vendored def itself is not changed');
  }
});

test('the dive wrap leaves other scenes and a shader it does not recognise alone', async () => {
  const plain = { name: 'plasma', shader: 'void main() {}' };
  assert.equal(withDiveShader(plain), plain);
  assert.equal(withDiveShader(null), null);
  const ship = await vendoredDef('burning_ship');
  const noTable = { ...ship, diveTargets: undefined };
  assert.equal(withDiveShader(noTable), noTable, 'no dive table: no wrap');
  const changed = { ...ship, shader: ship.shader.replace('vec2 c = target + uv * zoom * 3.0;', 'vec2 c = target + uv * zoom * 2.5;') };
  const result = diveShaderFor('burning_ship', changed.shader);
  assert.equal(result.ok, false);
  assert.equal(result.matched.view, false);
  assert.equal(result.shader, changed.shader, 'all or nothing: a half-wrapped shader is never made');
  assert.equal(withDiveShader(changed), changed);
});

test('on the renderer: the dive fractals register wrapped, and Burning Ship and Mandelbrot peak 3 + 9 = 12 deep', async () => {
  for (const id of Object.keys(DIVE_WRAP_SCENES)) {
    const { gl, renderer } = await rendererWith(id);
    assert.ok(renderer.definition.shader.includes('psyDiveCycleOf'), id);
    renderer.draw({ time: 1, dt: 1 / 30, audio: {}, beat: {}, sources: {}, zoom: 1 });
    assert.ok(gl.uniforms.get('u_dive_count')[0] > 0, id);
    renderer.destroy();
  }
  for (const id of ['burning_ship', 'mandelbrot']) {
    assert.equal(sceneById(id).defaults.zoom_depth, 9, id);
    assert.equal(DIVE_START + sceneById(id).defaults.zoom_depth, 12, `${id} peaks at float32's sharp limit`);
  }
  const { renderer } = await rendererWith('starfield');
  assert.ok(!renderer.definition.shader.includes('psyDiveCycleOf'));
});

/* ---------------- The lattice guard and the defaults ---------------- */

async function defOf(id) {
  const entry = sceneById(id) || SCENES.find((row) => row.id === id);
  const renderer = createSceneRenderer({ canvas: { width: 8, height: 8 }, gl: new FakeGL(), mode: 'webgl2' });
  return { entry, def: renderer.register(await entry.load(), entry.id) };
}

test('a lattice repeat period never drifts: the endless scenes keep their spacing, bay length and procession spacing', async () => {
  for (const [id, param] of [['menger_citadel', 'spacing'], ['recursive_cathedral', 'bay_length'], ['crystal_geode', 'spacing'], ['robot_foundry', 'crowd_spacing']]) {
    const { entry, def } = await defOf(id);
    assert.ok(def.params.some((row) => row.name === param), `${id} has ${param}`);
    assert.deepEqual(SCENE_DRIFT[id], { exclude: [param] });
    const plan = sceneDriftPlan(def, { override: entry.drift, capped: sceneCappedParams(id) });
    assert.ok(!plan.some((item) => LATTICE_PERIOD_PARAM.test(item.name)), `${id}: ${plan.map((item) => item.name)}`);
    // Without the table's row too (the rule alone).
    assert.ok(!sceneDriftPlan(def).some((item) => item.name === param), `${id}: the rule alone`);
    // Refused (by the lattice rule, or before it by the link rule: Robot
    // Foundry marks its params not linkable).
    assert.ok(sceneDriftViolation(def, def.params.find((row) => row.name === param)), `${id}.${param} refused`);
  }
  const plain = { name: 'w', shader: '', params: [{ name: 'tower_spacing', min: 4, max: 12 }, { name: 'cell_size', min: 1, max: 9 }] };
  for (const row of plain.params) assert.equal(sceneDriftViolation(plain, row), 'a lattice repeat period', row.name);
  assert.deepEqual(sceneDriftPlan(plain), []);
  for (const name of ['spacing', 'bay_length', 'cell_size', 'crowd_spacing', 'grid_size', 'tower_spacing', 'Grid_Size']) assert.ok(LATTICE_PERIOD_PARAM.test(name), name);
  for (const name of ['spacingish', 'pacing', 'size', 'cell']) assert.ok(!LATTICE_PERIOD_PARAM.test(name), name);
  // A curated list cannot name one either.
  const def = { name: 'z', shader: '', params: [{ name: 'spacing', min: 1, max: 9 }, { name: 'twist', min: 0, max: 1 }] };
  assert.deepEqual(sceneDriftPlan(def, { override: { params: { spacing: 0.1, twist: 0.1 } } }).map((item) => item.name), ['twist']);
  assert.equal(SPEED_CAPS.menger_citadel, 2);
  assert.equal(sceneById('menger_citadel').maxSpeed, 2);
});

test('the slow fractals are woken: Kleinian animates at 0.5 or more, Lyapunov, Nova, Phoenix and Orbit Trap move more than their own defaults', async () => {
  const kleinian = await defOf('kleinian');
  assert.ok(kleinian.entry.defaults.animate >= 0.5);
  for (const [id, param, most] of [['kleinian', 'animate', 0.55], ['lyapunov', 'animate', 0.42], ['nova', 'morph', 0.42], ['phoenix', 'morph', 0.48], ['orbit_trap', 'morph', 0.48]]) {
    const { entry, def } = await defOf(id);
    const own = def.params.find((row) => row.name === param);
    assert.ok(own, `${id}.${param} exists`);
    assert.equal(entry.defaults[param], most, id);
    assert.ok(entry.defaults[param] > own.default && entry.defaults[param] <= own.max, `${id}: above its own ${own.default}`);
  }
});

/* ---------------- The view steer ---------------- */

test('the view steer stays inside its bounds through kicks, nudges and phrase flips, and moves smoothly across the drift clock\'s wrap', () => {
  const motion = createViewMotion({ seed: 9 });
  motion.setScene('kleinian', { seed: 4 });
  let bars = 0;
  let last = null;
  const seen = { lo: Infinity, hi: -Infinity };
  for (let frame = 0; frame < 30 * 600; frame += 1) {
    const dt = 1 / 30;
    bars = (bars + (150 / 240) * dt) % 32;
    if (frame % 900 === 0) motion.nudge(0.5); // far more than allowed
    const out = motion.step({
      bars, dt, driftScale: 1.6, kick: frame % 12 === 0 ? 1 : 0, phraseCrossed: frame % 960 === 0, sceneId: 'kleinian',
    });
    assert.ok(Math.abs(out.rotation) <= VIEW_ROTATION_MAX + 1e-12, `rotation ${out.rotation}`);
    assert.ok(out.zoomMul >= VIEW_ZOOM_RANGE[0] && out.zoomMul <= VIEW_ZOOM_RANGE[1], `zoom ${out.zoomMul}`);
    for (const axis of out.mouse) assert.ok(axis >= VIEW_MOUSE_RANGE[0] && axis <= VIEW_MOUSE_RANGE[1], `mouse ${axis}`);
    if (last) {
      // At most a few thousandths of a radian a frame: no jolt, no jump at the wrap.
      assert.ok(Math.abs(out.rotation - last.rotation) < 0.01, `frame ${frame}: ${last.rotation} -> ${out.rotation}`);
      assert.ok(Math.abs(out.mouse[0] - last.mouse[0]) < 0.02 && Math.abs(out.mouse[1] - last.mouse[1]) < 0.02, `frame ${frame} mouse`);
    }
    seen.lo = Math.min(seen.lo, out.rotation);
    seen.hi = Math.max(seen.hi, out.rotation);
    last = { rotation: out.rotation, mouse: [...out.mouse] };
  }
  assert.deepEqual(VIEW_ROTATION_MAX, 0.22);
  assert.ok(seen.hi > 0.08 && seen.lo < -0.08, `it sways both ways (${seen.lo}..${seen.hi})`);
});

test('the view steer is neutral with drift off or reduced motion, and eases in with the depth', () => {
  const motion = createViewMotion({ seed: 2 });
  for (const frame of [{ driftScale: 0 }, { driftScale: -1 }, { driftScale: Number.NaN }, { driftScale: 1, reducedMotion: true }, {}]) {
    for (let index = 0; index < 40; index += 1) {
      const out = motion.step({
        bars: index * 0.37, dt: 1 / 30, kick: 1, phraseCrossed: true, ...frame,
      });
      assert.equal(out.rotation, 0);
      assert.equal(out.zoomMul, 1);
      assert.deepEqual(out.mouse, [0.5, 0.5]);
    }
  }
  // Half the depth, half the swing.
  const a = createViewMotion({ seed: 3 });
  const b = createViewMotion({ seed: 3 });
  for (let index = 0; index < 200; index += 1) {
    const frame = { bars: index * 0.05, dt: 1 / 30, sceneId: 'x' };
    const full = a.step({ ...frame, driftScale: 1 });
    const half = b.step({ ...frame, driftScale: 0.5 });
    assert.ok(Math.abs(half.rotation - full.rotation / 2) < 1e-9);
    assert.ok(Math.abs((half.zoomMul - 1) - (full.zoomMul - 1) / 2) < 1e-9);
  }
});

test('a new scene or seed gives new phases; the same gives the same', () => {
  const run = (sceneId, seed) => {
    const motion = createViewMotion();
    motion.setScene(sceneId, { seed });
    let out = null;
    for (let index = 0; index < 90; index += 1) out = motion.step({ bars: index * 0.02, dt: 1 / 30, driftScale: 1, sceneId });
    return [out.rotation, out.zoomMul, ...out.mouse];
  };
  assert.deepEqual(run('mandelbrot', 1), run('mandelbrot', 1));
  assert.notDeepEqual(run('mandelbrot', 1), run('mandelbrot', 2));
  assert.notDeepEqual(run('mandelbrot', 1), run('tricorn', 1));
});

test('the view reanchors the bar clock after redraws, invalid bars and long gaps', () => {
  const motion = createViewMotion({ seed: 4 });
  const sample = (bars, dt, kick = 0) => {
    const { rotation, zoomMul, mouse } = motion.step({ bars, dt, kick, driftScale: 1 });
    return [rotation, zoomMul, ...mouse];
  };
  const before = sample(31.99, 1 / 30);
  assert.notDeepEqual(sample(0.01, 1 / 30), before);
  const wrapped = sample(0.02, 1 / 30);
  assert.deepEqual(sample(10, 0, 1), wrapped);
  assert.deepEqual(sample(11, -1, 1), wrapped);
  assert.deepEqual(sample(20, 2, 1), wrapped);
  assert.deepEqual(sample(Number.NaN, 1 / 30, 1), wrapped);
  assert.deepEqual(sample(28, 1 / 30), wrapped);
  assert.notDeepEqual(sample(28.01, 1 / 30), wrapped);
});

/* ---------------- The renderer ---------------- */

async function rendererWith(id, options = {}) {
  const entry = sceneById(id);
  const gl = new FakeGL();
  const renderer = createSceneRenderer({
    canvas: { width: 64, height: 36 }, gl, mode: 'webgl2', random: () => 0.25, ...options,
  });
  const def = renderer.register(await entry.load(), entry.id);
  renderer.useSceneNow(def, [], entry.defaults);
  return { gl, renderer, entry };
}

const frame = (time, extra = {}) => ({
  time, dt: 1 / 30, audio: {}, beat: {}, sources: {}, zoom: 1, ...extra,
});

test('the renderer sends a dive fractal its table once, and again when its power changes the table', async () => {
  const { gl, renderer } = await rendererWith('multibrot');
  let sent = 0;
  const send = gl.uniform2fv.bind(gl);
  gl.uniform2fv = (at, value) => { if (at.name === 'u_dive_targets') sent += 1; send(at, value); };
  renderer.draw(frame(1));
  renderer.draw(frame(2));
  assert.equal(sent, 1, 'once');
  const expected = diveTargetsFor('multibrot', { seed: Math.floor(250 * 1000), power: 3 });
  assert.deepEqual(gl.uniforms.get('u_dive_targets'), [...expected.flat]);
  assert.deepEqual(gl.uniforms.get('u_dive_count'), [expected.count]);
  assert.ok(renderer.setValues({ power: 4 }));
  renderer.draw(frame(3));
  assert.equal(sent, 2, 'power 4: its own table');
  assert.equal(gl.uniforms.get('u_dive_count')[0], diveTargetsFor('multibrot', { power: 4 }).count);
  assert.ok(renderer.setValues({ power: 7 }));
  renderer.draw(frame(4));
  assert.equal(gl.uniforms.get('u_dive_count')[0], 0, 'no table: the shader\'s own wander');
});

test('the renderer: no dive table for other scenes, and a context without uniform2fv is not asked', async () => {
  const { gl, renderer } = await rendererWith('starfield');
  renderer.draw(frame(1));
  assert.equal(gl.uniforms.has('u_dive_targets'), false);
  assert.equal(gl.uniforms.has('u_dive_count'), false);
  const bare = await rendererWith('mandelbrot');
  bare.gl.uniform2fv = undefined;
  assert.doesNotThrow(() => bare.renderer.draw(frame(1)));
  assert.equal(bare.gl.uniforms.get('u_dive_count')[0], 0);
});

test('the dive table follows Tricorn power, Orbit Trap mode and Multibrot morph on in-place updates', async () => {
  for (const [id, field, unsupported, supported, options] of [
    ['tricorn', 'power', 3, 2, { power: 2 }],
    ['orbit_trap', 'fractal_type', 1, 2, { mode: 2 }],
    ['multibrot', 'morph', 0.2, 0, { power: 3 }],
  ]) {
    const { gl, renderer } = await rendererWith(id);
    renderer.draw(frame(1));
    assert.ok(gl.uniforms.get('u_dive_count')[0] > 0, id);
    assert.ok(renderer.setValues({ [field]: unsupported }));
    renderer.draw(frame(1, { dt: 0 }));
    assert.deepEqual(gl.uniforms.get('u_dive_count'), [0], id);
    assert.ok(renderer.setValues({ [field]: supported }));
    renderer.draw(frame(1, { dt: 0 }));
    const table = diveTargetsFor(id, { seed: 250000, ...options });
    assert.deepEqual(gl.uniforms.get('u_dive_count'), [table.count], id);
    assert.deepEqual(gl.uniforms.get('u_dive_targets'), [...table.flat], id);
    renderer.destroy();
  }
});

test('the renderer steers the view only while drift is on and the picture moves; else centred, level and the punch alone', async () => {
  const { gl, renderer } = await rendererWith('starfield');
  renderer.draw(frame(1, { zoom: 1.04 }));
  assert.deepEqual(gl.uniforms.get('u_mouse'), [0.5, 0.5]);
  renderer.draw(frame(2, { drift: { bars: 3, scale: 0 }, zoom: 1.04 }));
  assert.deepEqual(gl.uniforms.get('u_mouse'), [0.5, 0.5]);
  assert.equal(renderer.view.rotation, 0);
  let moved = false;
  for (let index = 0; index < 120; index += 1) {
    renderer.draw(frame(3 + index / 30, { drift: { bars: 1 + index * 0.05, scale: 1 } }));
    const [x, y] = gl.uniforms.get('u_mouse');
    assert.ok(x >= 0.22 && x <= 0.78 && y >= 0.22 && y <= 0.78);
    if (x !== 0.5 || y !== 0.5) moved = true;
    assert.ok(Math.abs(renderer.view.rotation) <= 0.22);
  }
  assert.ok(moved, 'it wanders');
  renderer.draw(frame(20, { drift: { bars: 9, scale: 1 }, still: true }));
  assert.deepEqual(gl.uniforms.get('u_mouse'), [0.5, 0.5], 'a still picture is centred');
  // A motion hook (trip motion) may steer it instead.
  renderer.setMotionHook(({ view }) => ({ ...view, mouse: [0.3, 0.6], rotation: 0.1 }));
  renderer.draw(frame(21, { drift: { bars: 9.1, scale: 1 } }));
  assert.deepEqual(gl.uniforms.get('u_mouse'), [0.3, 0.6]);
  renderer.setMotionHook(null);
  // None at all when asked.
  const off = await rendererWith('starfield', { viewMotion: null });
  off.renderer.draw(frame(1, { drift: { bars: 3, scale: 1 } }));
  assert.deepEqual(off.gl.uniforms.get('u_mouse'), [0.5, 0.5]);
});
