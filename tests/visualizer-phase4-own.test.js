import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fractalMaterial } from '../src/visualizer/fractal-material.js';
import {
  CREEP_DEPTH_MAX, CREEP_FLIGHT_DEPTH_MAX, CREEP_FORBIDDEN, CREEP_PROFILES, CREEP_WIDE, creepProfileFor,
} from '../src/visualizer/creep-profiles.js';
import { LATTICE_PERIOD_PARAM } from '../src/visualizer/drift.js';
import { OWN_SCENE_ENTRIES } from '../src/visualizer/own-scenes.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { FakeGL } from './helpers/visualizer-fakes.js';

/* Phase 4: the own fractal material takes the u_trip uniform (creep phase,
   hue dance, beat energy, strength: all zero while still) and the curated
   creep profiles name only params that really exist. No GPU. */

const SWATCHES = ['112233 445566 778899', '112233 445566 778899', '112233 445566 778899', '112233 445566 778899'];
const HEROES = ['escher_mirrors', 'filigree_cathedral', 'julia_morph'];
const ASCII = /^[\x00-\x7f]*$/;
const NAMED = [
  'fractal_flame', 'folded_box_variants_flight', 'difs_tunnel_flight', 'julia', 'mandelbrot', 'mandelbrot_deep',
  'burning_ship', 'tricorn', 'multibrot', 'kleinian', 'mandelbulb_flight', 'mandelbulb_slice', 'menger_citadel',
  'recursive_cathedral', 'crystal_geode', 'robot_foundry',
];

async function definition(id) {
  const renderer = createSceneRenderer({ canvas: { width: 8, height: 8 }, gl: new FakeGL(), mode: 'webgl2' });
  return renderer.register(await sceneById(id).load(), id);
}

test('the shared material declares u_trip and creeps the plane only as an opt-out extra', () => {
  const on = fractalMaterial(SWATCHES);
  const off = fractalMaterial(SWATCHES, { warp: 0 });
  for (const text of [on, off]) {
    assert.match(text, /uniform vec4 u_trip;/);
    assert.equal(text.match(/uniform vec4 u_trip;/g).length, 1);
    assert.match(text, ASCII);
    assert.doesNotMatch(text, /\bu_beat\b/);
    // The hue dance rides the palette phase; luminance still comes from relief only.
    assert.match(text, /float shift = dot\(vec3\(bass, mid, high\), bandWeights\);/);
    assert.match(text, /phase \+= tripHue \* clamp\(u_trip\.w, 0\.0, 1\.0\);/);
    assert.match(text, /float y = srgbToLinear\(vec3\(0\.16 \+ 0\.46 \* clamp\(relief, 0\.0, 1\.0\)\)\)\.r/);
  }
  // The warp is scaled by u_trip.w, so a zero u_trip leaves the plane as it was.
  assert.match(on, /float k = 0\.025 \* clamp\(u_trip\.w, 0\.0, 1\.0\);/);
  assert.match(on, /p \+= k \* vec2\(/);
  assert.doesNotMatch(off, /p \+= k/);
  assert.match(off, /vec2 plane\(vec2 uv\) \{/);
  // Balanced braces and parentheses.
  for (const text of [on, off]) {
    for (const [open, close] of [['{', '}'], ['(', ')']]) {
      assert.equal(text.split(open).length, text.split(close).length, open + close);
    }
  }
});

test('every own scene gets u_trip through the material, and the three hero scenes use it themselves', async () => {
  for (const entry of OWN_SCENE_ENTRIES) {
    const def = await definition(entry.id);
    if (!/vec3 enamel\(/.test(def.shader)) continue;
    assert.match(def.shader, /uniform vec4 u_trip;/, entry.id);
    assert.match(def.shader, /FRAG_OUT = vec4\(col, 1\.0\);/, entry.id);
  }
  for (const id of HEROES) {
    const def = await definition(id);
    assert.match(def.shader, /uniform vec4 u_trip;/, id);
    assert.match(def.shader, /u_trip\.x/, id);
    assert.match(def.shader, /u_trip\.w/, id);
    // These bend their own space, so the shared plane warp is opted out.
    assert.match(def.shader, /Creep warp opted out/, id);
    assert.doesNotMatch(def.shader, /p \+= k \* vec2\(/, id);
    const source = readFileSync(join('src', 'visualizer', 'own', id.replace(/_/g, '-') + '.js'), 'utf8');
    assert.match(source, ASCII, id + ' ASCII');
    // Colour moves; light never does.
    assert.doesNotMatch(source, /brightness|exposure/i, id);
  }
  assert.match((await definition('escher_mirrors')).shader, /vec2 mobius\(vec2 z, vec2 a\)/);
  assert.match((await definition('escher_mirrors')).shader, /mod\(folds, 2\.0\)/);
  assert.match((await definition('filigree_cathedral')).shader, /float winding = 22\.0 \+ 4\.0 \* tw \* sin\(0\.4 \* u_trip\.x\);/);
  assert.match((await definition('julia_morph')).shader, /mod\(t \* 0\.014 \+ creep, 2\.0\)/);
  for (const file of ['fractal-material.js', 'creep-profiles.js']) {
    assert.match(readFileSync(join('src', 'visualizer', file), 'utf8'), ASCII, file);
  }
});

test('the curated profiles cover the named scenes and at least 18 more 2D scenes', () => {
  for (const id of NAMED) assert.ok(creepProfileFor(id), id);
  const others = Object.keys(CREEP_PROFILES).filter((id) => !NAMED.includes(id));
  assert.ok(others.length >= 18, 'broad 2D coverage: ' + others.length);
  assert.equal(creepProfileFor('no_such_scene'), null);
  assert.ok(Object.isFrozen(CREEP_PROFILES));
});

test('every profile names only real, safe float params of its real scene', async () => {
  for (const [id, profile] of Object.entries(CREEP_PROFILES)) {
    assert.ok(sceneById(id), id + ' is a scene');
    const def = await definition(id);
    const listed = new Map(def.params.map((param) => [param.name, param]));
    const flat = (name, where) => {
      const param = listed.get(name);
      assert.ok(param, `${id}: ${where} ${name} is a param of the scene`);
      assert.ok(!param.type || param.type === 'float', `${id}: ${name} is a plain float`);
      assert.doesNotMatch(name, CREEP_FORBIDDEN, `${id}: ${name} sets light or a lattice`);
      assert.doesNotMatch(name, LATTICE_PERIOD_PARAM, `${id}: ${name}`);
      return param;
    };
    assert.ok(Object.keys(profile.creep).length <= 5, id + ' stays inside the creep budget');
    const flight = id === 'folded_box_variants_flight' || id === 'difs_tunnel_flight';
    const cap = (name) => (flight ? CREEP_FLIGHT_DEPTH_MAX : (CREEP_WIDE[id]?.includes(name) ? 0.4 : CREEP_DEPTH_MAX));
    for (const [name, spec] of Object.entries(profile.creep)) {
      const param = flat(name, 'creep');
      assert.ok(spec.depth > 0 && spec.depth <= cap(name), `${id}: ${name} depth ${spec.depth}`);
      if (spec.lo !== null || spec.hi !== null) {
        assert.ok(spec.lo >= param.min - 1e-9 && spec.hi <= param.max + 1e-9 && spec.hi > spec.lo, `${id}: ${name} range`);
      }
    }
    for (const [a, b, depthA, depthB, rate] of profile.orbits) {
      flat(a, 'orbit');
      flat(b, 'orbit');
      assert.notEqual(a, b, id);
      assert.ok(depthA > 0 && depthA <= cap(a) && depthB > 0 && depthB <= cap(b), `${id}: ${a}/${b} depth`);
      assert.ok(Number.isFinite(rate) && rate > 0 && rate <= 4, `${id}: ${a}/${b} rate`);
    }
    for (const [name, step] of Object.entries(profile.ratchet)) {
      flat(name, 'ratchet');
      assert.ok(profile.creep[name], `${id}: a ratchet rides a creeping param`);
      assert.ok(step.step > 0 && step.limit >= step.step && step.limit <= 0.5, `${id}: ${name} ratchet`);
    }
    for (const gesture of profile.gestures) {
      if (gesture.type === 'flight') continue;
      if (gesture.type === 'power') {
        flat('power', 'gesture');
        assert.ok(gesture.cycle.length >= 2 && gesture.cycle.every((n) => Number.isInteger(n)), id);
      } else {
        assert.equal(gesture.type, 'select', id);
        const param = listed.get(gesture.param);
        assert.ok(param && param.type === 'select', `${id}: gesture ${gesture.param} is a select`);
        assert.ok(gesture.cycle.every((n) => Number.isInteger(n) && n >= 0 && n < param.options.length), id);
      }
    }
    assert.equal(profile.gestureEvery.length, 2, id);
    assert.ok(profile.gestureEvery[0] >= 1 && profile.gestureEvery[1] >= profile.gestureEvery[0], id);
  }
});
