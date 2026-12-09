/* 3D Overlays: the bundled animated models merged into Built-in (no separate
   Starter Pack source; old 'pack' settings and cards still work), the
   section-aware multi-routine rig choreography (humanoid and winged skull),
   the renderer keeping skinned models upright, and the zero-garbage rig. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_VISUALIZER_3D_SOURCES, VISUALIZER_3D_DANCES, VISUALIZER_3D_SOURCES, normalizeVisualizer3dSaved, normalizeVisualizer3dSources,
  normalizeVisualizerExtras,
} from '../src/lib/visualizer-settings.js';
import { parseGlb } from '../src/visualizer/model3d-parser.js';
import {
  MODEL3D_HARDSTYLE_ROUTINES, MODEL3D_RIG_CROSSFADE_BEATS, MODEL3D_RIG_MAX_SHIFT, MODEL3D_RIG_MAX_TURN, MODEL3D_RIG_PHRASE_BEATS, MODEL3D_RIG_ROUTINES, evaluateRig,
  isLiveBone, mat4FromTrs, mat4Multiply, resetRigState, rigBoneKey, rigBonePart, rigRoutineWeights,
} from '../src/visualizer/model3d-rig.js';
import {
  MODEL3D_SKIN_MAX_PITCH, MODEL3D_SKIN_MAX_ROLL, MODEL3D_SKIN_MORPH_SCALE, createModel3dRenderer, danceTransforms, keepUpright, uprightTilt,
} from '../src/visualizer/model3d-renderer.js';
import { BUILTIN_3D_MODELS, buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import {
  MODEL3D_SOURCE_LABELS, isBundledModel3d, loadModel3dMesh, packCards, resetModel3dCaches, searchBuiltin, searchModels3d,
} from '../src/visualizer/model3d-search.js';
import { createModel3dController } from '../src/visualizer/model3d-controller.js';
import { MODEL3D_TEXT, buildModel3dPanel } from '../src/visualizer/model3d-panel.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL, FakeNodeEl } from './helpers/visualizer-fakes.js';

const root = new URL('../', import.meta.url);
const bytesOf = (path) => {
  const data = readFileSync(new URL(path, root));
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
};
const DANCER = bytesOf('public/models3d/cyber_dancer.glb');
const SKULL = bytesOf('public/models3d/synth_skull.glb');
const MANIFEST = JSON.parse(readFileSync(new URL('public/models3d/manifest.json', root), 'utf8'));
const FORM_IDS = BUILTIN_3D_MODELS.map((card) => card.id);
const MUSIC = Object.freeze({
  audio: { bass: 0.6, mid: 0.5, high: 0.4, level: 0.6 }, beat: { kick: 0.5, snare: 0.4, hat: 0.5 }, thump: 0.3,
});
const QUIET = Object.freeze({ audio: {}, beat: {}, thump: 0 });

/* ---------------- Helpers ---------------- */

function panelKit() {
  const el = (tag, className, attributes = {}, text) => {
    const node = new FakeNodeEl(tag);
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

function bundledDeps() {
  const asked = [];
  return {
    asked,
    deps: {
      getLocalJson: async (url) => { asked.push(url); return MANIFEST; },
      getLocalArrayBuffer: async (url) => { asked.push(url); return /synth_skull/.test(url) ? SKULL.slice(0) : DANCER.slice(0); },
    },
  };
}

/** The rest world matrix of every bone (parents first). */
function restWorlds(rig) {
  const worlds = [];
  rig.bones.forEach((bone, index) => {
    const local = mat4FromTrs(new Float64Array(16), bone.t, bone.r, bone.s);
    const placed = bone.pre ? mat4Multiply(new Float64Array(16), bone.pre, local) : local;
    worlds[index] = bone.parent >= 0 ? mat4Multiply(new Float64Array(16), worlds[bone.parent], placed) : placed;
  });
  return worlds;
}
/** Bind-space point `p` moved by joint `joint`'s packed skin matrix. */
const movePoint = (packed, joint, p) => [0, 1, 2].map((row) => packed[joint * 12 + row * 4] * p[0]
  + packed[joint * 12 + row * 4 + 1] * p[1] + packed[joint * 12 + row * 4 + 2] * p[2] + packed[joint * 12 + row * 4 + 3]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
/** The rotation (radians) of joint b relative to joint a (3x3 parts of the packed skin matrices). */
function relativeTurn(packed, a, b) {
  let trace = 0;
  for (let i = 0; i < 3; i += 1) {
    for (let k = 0; k < 3; k += 1) trace += packed[a * 12 + k * 4 + i] * packed[b * 12 + k * 4 + i];
  }
  return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
}
const maxDiff = (a, b) => a.reduce((most, value, index) => Math.max(most, Math.abs(value - b[index])), 0);
function jointDiff(a, b, joint) {
  let most = 0;
  for (let i = joint * 12; i < joint * 12 + 12; i += 1) most = Math.max(most, Math.abs(a[i] - b[i]));
  return most;
}

/** What the Cyber Beat-Bot's pose looks like: arm angles from straight down,
 *  elbows and wrists against the shoulders, hips, head top, neck, knees. */
function dancerProbe(rig) {
  const worlds = restWorlds(rig);
  const index = (name) => rig.bones.findIndex((bone) => bone.name === name);
  const joint = (name) => rig.bones[index(name)].joint;
  const at = (name) => { const w = worlds[index(name)]; return [w[12], w[13], w[14]]; };
  const rest = { hips: at('hips'), top: at('antenna_l'), neck: at('neck'), knee: { l: at('shin_l'), r: at('shin_r') } };
  const probe = (packed) => {
    const arms = {};
    for (const s of ['l', 'r']) {
      const shoulderBind = at(`upper_arm_${s}`);
      const elbowBind = at(`forearm_${s}`);
      const wristBind = [2 * elbowBind[0] - shoulderBind[0], 2 * elbowBind[1] - shoulderBind[1], 2 * elbowBind[2] - shoulderBind[2]];
      const shoulder = movePoint(packed, joint(`upper_arm_${s}`), shoulderBind);
      const elbow = sub(movePoint(packed, joint(`upper_arm_${s}`), elbowBind), shoulder);
      const wrist = sub(movePoint(packed, joint(`forearm_${s}`), wristBind), shoulder);
      arms[s] = { angle: Math.acos(-elbow[1] / len(elbow)), elbow, wrist };
    }
    return {
      arms,
      hips: movePoint(packed, joint('hips'), rest.hips),
      top: movePoint(packed, joint('head'), rest.top),
      neck: movePoint(packed, joint('chest'), rest.neck),
      knee: { l: movePoint(packed, joint('thigh_l'), rest.knee.l), r: movePoint(packed, joint('thigh_r'), rest.knee.r) },
    };
  };
  return { probe, rest, joint };
}

/** The Synth Beat-Skull: each wing's inner and outer part, the jaw against
 *  the head, the head's top, the rings. */
function skullProbe(rig) {
  const worlds = restWorlds(rig);
  const index = (name) => rig.bones.findIndex((bone) => bone.name === name);
  const joint = (name) => rig.bones[index(name)].joint;
  const at = (name) => { const w = worlds[index(name)]; return [w[12], w[13], w[14]]; };
  const inner = at('wing_inner_l');
  const outer = at('wing_outer_l');
  const tipBind = [2 * outer[0] - inner[0], 2 * outer[1] - inner[1], 2 * outer[2] - inner[2]];
  const headTop = [at('head')[0], at('head')[1] + 0.3, at('head')[2]];
  const probe = (packed) => {
    const base = movePoint(packed, joint('wing_inner_l'), inner);
    const elbow = movePoint(packed, joint('wing_inner_l'), outer);
    const tip = movePoint(packed, joint('wing_outer_l'), tipBind);
    const innerV = sub(elbow, base);
    const outerV = sub(tip, elbow);
    return {
      innerLift: Math.atan2(innerV[1], innerV[0]),
      outerLift: Math.atan2(outerV[1], outerV[0]),
      tip,
      jaw: relativeTurn(packed, joint('head'), joint('jaw')),
      top: movePoint(packed, joint('head'), headTop),
    };
  };
  return { probe, joint, rest: { tip: tipBind, top: headTop } };
}

const pose = (rig, beats, extra = {}) => Float32Array.from(evaluateRig(rig, {
  mode: 'live', energy: 'normal', time: 0, beats, ...MUSIC, ...extra,
}));
const span = (from, to, step) => {
  const out = [];
  for (let beat = from; beat <= to + 1e-9; beat += step) out.push(Number(beat.toFixed(6)));
  return out;
};
const range = (values) => Math.max(...values) - Math.min(...values);

/* ---------------- Built-in and the bundled models ---------------- */

test('Built-in merge: five "Search in" pills (Built-in first), no Starter Pack pill or label anywhere', () => {
  assert.deepEqual(VISUALIZER_3D_SOURCES, ['builtin', 'user-pack', 'internet-archive', 'wikimedia', 'polyhaven']);
  assert.deepEqual(DEFAULT_VISUALIZER_3D_SOURCES, ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  const panel = buildModel3dPanel(panelKit());
  assert.deepEqual(panel.sourceButtons.map((node) => node.getAttribute('data-3d-source')), [...VISUALIZER_3D_SOURCES]);
  assert.deepEqual(panel.sourceButtons.map((node) => node.textContent), ['Built-in', 'My 3D Folder', 'Internet Archive', 'Wikimedia', 'Poly Haven']);
  assert.equal('pack' in MODEL3D_SOURCE_LABELS, false);
  assert.equal(MODEL3D_SOURCE_LABELS.builtin, 'Built-in');
  const words = JSON.stringify([MODEL3D_SOURCE_LABELS, Object.values(MODEL3D_TEXT).filter((value) => typeof value === 'string')]);
  assert.doesNotMatch(words, /Starter Pack/);
  assert.match(MODEL3D_TEXT.rigNote, /Built-in/);
  assert.match(MODEL3D_TEXT.rigNote, /My 3D Folder/);
  // A controller with an old saved Starter Pack choice: Built-in pressed, no pack pill.
  const flow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dSources: ['pack', 'user-pack'] }),
    saveSettings: () => {},
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(2),
    clock: () => 0,
    deps: {
      searchModels3d: async () => [],
      loadModel3dMesh: async (card) => buildBuiltinMesh(card.id),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  assert.deepEqual(flow.sources, ['builtin', 'user-pack']);
  const button = (id) => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === id);
  assert.equal(flow.panel.sourceButtons.length, 5);
  assert.equal(button('pack'), undefined);
  assert.equal(button('builtin').getAttribute('aria-pressed'), 'true');
  assert.equal(button('user-pack').getAttribute('aria-pressed'), 'true');
  assert.equal(button('wikimedia').getAttribute('aria-pressed'), 'false');
  flow.destroy();
});

test('Built-in search: the bundled animated models first, then the forms; a query narrows both; hidden ones stay hidden', async () => {
  resetModel3dCaches();
  const { asked, deps } = bundledDeps();
  const all = await searchModels3d({ sources: ['builtin'], deps });
  assert.deepEqual(all.map((card) => card.id), ['pack:cyber_dancer', 'pack:synth_skull', ...FORM_IDS]);
  assert.deepEqual(all.slice(0, 2).map((card) => [card.source, card.bundled, card.file, card.identifier, card.format, card.animated, card.rig]), [
    ['builtin', true, 'cyber_dancer.glb', 'cyber_dancer.glb', 'glb', true, 'humanoid'],
    ['builtin', true, 'synth_skull.glb', 'synth_skull.glb', 'glb', true, 'winged_skull'],
  ]);
  for (const card of all.slice(2)) {
    assert.deepEqual([card.source, card.format, isBundledModel3d(card)], ['builtin', 'builtin', false], card.id);
  }
  assert.deepEqual(asked, ['/models3d/manifest.json']);
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], query: 'robot', deps })).map((card) => card.id), ['pack:cyber_dancer']);
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], query: 'crystal', deps })).map((card) => card.id), ['builtin:crystal_gem']);
  assert.deepEqual(
    (await searchModels3d({ sources: ['builtin'], query: 'skull knot', deps })).map((card) => card.id),
    ['pack:synth_skull', 'builtin:torus_knot'],
  );
  // Built-in alone and nothing matching: all of it; with other sources: none.
  assert.equal((await searchModels3d({ sources: ['builtin'], query: 'zebra', deps })).length, 2 + FORM_IDS.length);
  assert.deepEqual(await searchBuiltin('zebra', 24, undefined, deps, false), []);
  assert.equal(asked.length, 1, 'the bundled manifest is read once');
  const hidden = await searchModels3d({ sources: ['builtin'], hidden: ['pack:cyber_dancer', 'builtin:star_orb'], deps });
  assert.deepEqual(hidden.map((card) => card.id), ['pack:synth_skull', ...FORM_IDS.filter((id) => id !== 'builtin:star_orb')]);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(searchModels3d({ sources: ['builtin'], deps, signal: stop.signal }), { name: 'AbortError' });
});

test('Built-in offline: no bundled manifest (or no way to read it) is the forms alone, never an error', async () => {
  resetModel3dCaches();
  const failing = await searchModels3d({ sources: ['builtin'], deps: { getLocalJson: async () => { throw new Error('offline'); } } });
  assert.deepEqual(failing.map((card) => card.id), FORM_IDS);
  resetModel3dCaches();
  const damaged = await searchModels3d({ sources: ['builtin'], deps: { getLocalJson: async () => ({ version: 1, models: 'x' }) } });
  assert.deepEqual(damaged.map((card) => card.id), FORM_IDS);
  resetModel3dCaches();
  // No deps at all under Node: the app's fetch of /models3d/manifest.json cannot run.
  const bare = await searchModels3d({ sources: ['builtin'] });
  assert.deepEqual(bare.map((card) => card.id), FORM_IDS);
  resetModel3dCaches();
});

test('legacy Starter Pack: saved "pack" sources and cards become Built-in and still load their .glb', async () => {
  assert.deepEqual(normalizeVisualizer3dSources(['pack']), ['builtin']);
  assert.deepEqual(normalizeVisualizer3dSources(['pack', 'builtin', 'pack']), ['builtin']);
  assert.deepEqual(normalizeVisualizer3dSources(['polyhaven', 'pack', 'nope']), ['builtin', 'polyhaven']);
  assert.deepEqual(normalizeVisualizerExtras({ visualizer3dSources: ['pack', 'user-pack'] }).visualizer3dSources, ['builtin', 'user-pack']);
  const saved = normalizeVisualizer3dSaved([
    { id: 'pack:synth_skull', source: 'pack', title: 'Synth Beat-Skull', format: 'glb', identifier: 'synth_skull.glb', animated: true },
    { id: 'pack:cyber_dancer', source: 'pack', identifier: 'cyber_dancer.glb' },
    { id: 'builtin:torus_knot', source: 'builtin', title: 'Torus Knot' },
    { id: 'pack:synth_skull', source: 'builtin', format: 'glb', identifier: 'synth_skull.glb' },
  ]);
  assert.deepEqual(saved.map((card) => [card.id, card.source, card.format]), [
    ['pack:synth_skull', 'builtin', 'glb'], ['pack:cyber_dancer', 'builtin', 'glb'], ['builtin:torus_knot', 'builtin', 'builtin'],
  ], 'kept once, under Built-in');
  assert.equal(saved[0].animated, true);
  assert.deepEqual(saved.map(isBundledModel3d), [true, true, false]);
  assert.equal(isBundledModel3d({ id: 'pack:x', source: 'pack' }), true);
  assert.equal(isBundledModel3d({ id: 'user3d:x.glb', source: 'user-pack' }), false);
  assert.equal(isBundledModel3d({ id: 'builtin:x', source: 'builtin', bundled: true }), true);
  assert.equal(isBundledModel3d(null), false);
  // Loading: an old pack card, a migrated saved card and a card with only `file`.
  resetModel3dCaches();
  const { asked, deps } = bundledDeps();
  const legacy = await loadModel3dMesh({ id: 'pack:synth_skull', source: 'pack', identifier: 'synth_skull.glb' }, { deps });
  assert.ok(legacy.rig);
  assert.deepEqual(asked, ['/models3d/synth_skull.glb']);
  const migrated = await loadModel3dMesh(saved[1], { deps });
  assert.ok(migrated.rig);
  assert.equal(asked.at(-1), '/models3d/cyber_dancer.glb');
  resetModel3dCaches();
  const byFile = await loadModel3dMesh({ id: 'pack:cyber_dancer', source: 'builtin', bundled: true, file: 'cyber_dancer.glb' }, { deps });
  assert.ok(byFile.rig);
  const refuse = { getLocalArrayBuffer: async () => { throw new Error('a form never reads a file'); } };
  const form = await loadModel3dMesh(saved[2], { deps: refuse });
  assert.equal(form.rig ?? null, null);
  await assert.rejects(loadModel3dMesh({ id: 'pack:evil', source: 'builtin', bundled: true, identifier: '../evil.glb' }, { deps }));
  // packCards: bundled cards default to Built-in; My 3D Folder keeps its own ids.
  assert.deepEqual(packCards(MANIFEST).map((card) => [card.id, card.source, card.bundled]), [
    ['pack:cyber_dancer', 'builtin', true], ['pack:synth_skull', 'builtin', true],
  ]);
  assert.deepEqual(packCards(MANIFEST, 'pack').map((card) => card.source), ['builtin', 'builtin']);
  const mine = packCards({ models: [{ file: 'mine.glb', animated: true }] }, 'user-pack');
  assert.deepEqual(mine.map((card) => [card.id, card.source, card.bundled, card.animated]), [['user3d:mine.glb', 'user-pack', undefined, true]]);
  resetModel3dCaches();
});

/* ---------------- The humanoid's routines ---------------- */

test('rig limits: arms may pump overhead (2.6 rad) and hips squat and jump (0.28 radii)', () => {
  assert.equal(MODEL3D_RIG_MAX_TURN, 2.6);
  assert.equal(MODEL3D_RIG_MAX_SHIFT, 0.28);
  assert.deepEqual(MODEL3D_RIG_ROUTINES, [
    'fist_pump', 'robot_pop', 'side_groove', 'party_raise',
    'melbourne_shuffle', 'jumpstyle', 'hakken', 'muzz', 'disco_point', 'floss', 'running_man', 'headbang_thrash',
    'can_can_kick', 'side_kick_flare', 'charleston_twist', 'cossack_kick',
  ]);
  assert.deepEqual(MODEL3D_HARDSTYLE_ROUTINES, [
    'melbourne_shuffle', 'jumpstyle', 'hakken', 'muzz', 'fist_pump', 'headbang_thrash', 'can_can_kick', 'side_kick_flare',
  ]);
  assert.deepEqual([MODEL3D_RIG_PHRASE_BEATS, MODEL3D_RIG_CROSSFADE_BEATS], [16, 1.5]);
});

test('routine weights: one routine per 16 beats, a smooth cosine crossfade, a clean wrap at 4608 beats', () => {
  const weights = new Float64Array(MODEL3D_RIG_ROUTINES.length);
  let last = null;
  for (const beat of span(0, 512, 0.05)) {
    rigRoutineWeights(beat, weights);
    const sum = weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `sum at ${beat}`);
    assert.ok(weights.every((w) => w >= 0 && w <= 1));
    assert.ok(weights.filter((w) => w > 0).length <= 2, `at most two blend at ${beat}`);
    if (last) assert.ok(maxDiff(weights, last) < 0.06, `no snap at ${beat}`);
    last = Float64Array.from(weights);
  }
  for (let routine = 0; routine < MODEL3D_RIG_ROUTINES.length; routine += 1) {
    assert.deepEqual([...rigRoutineWeights(routine * 16 + 7)], MODEL3D_RIG_ROUTINES.map((_, r) => (r === routine ? 1 : 0)), `phrase ${routine}`);
    assert.deepEqual([...rigRoutineWeights(4608 + routine * 16 + 7)], [...rigRoutineWeights(routine * 16 + 7)]);
  }
  const half = rigRoutineWeights(16 - 0.75);
  assert.ok(Math.abs(half[0] - 0.5) < 1e-9 && Math.abs(half[1] - 0.5) < 1e-9, 'halfway through the crossfade');
  assert.ok(maxDiff(rigRoutineWeights(4607.999), rigRoutineWeights(0.001)) < 1e-3, 'the 4608-beat wrap');
  for (const bad of [Number.NaN, Infinity, -5.5]) assert.ok([...rigRoutineWeights(bad)].every(Number.isFinite));
});

test('humanoid: all 16 routines pose the real dancer differently at the same beat, within joint limits', () => {
  const { rig } = parseGlb(DANCER);
  const routines = MODEL3D_RIG_ROUTINES;
  const mid = routines.map((_, routineOffset) => pose(rig, 8.25, { routineOffset }));
  for (let a = 0; a < routines.length; a += 1) {
    for (let b = a + 1; b < routines.length; b += 1) {
      assert.ok(maxDiff(mid[a], mid[b]) > 0.3, routines[a] + ' vs ' + routines[b]);
    }
  }
  const { joint, rest } = dancerProbe(rig);
  const beats = [...span(8, 12, 0.0625), 175.5];
  for (const mode of ['live', 'blend']) {
    for (const [routineOffset, name] of routines.entries()) {
      for (const beat of beats) {
        const packed = pose(rig, beat, { mode, energy: 'wild', vigor: 1.2, routineOffset });
        assert.ok(packed.every(Number.isFinite), name + ' at ' + beat);
        // The dancer's bind axes are aligned. Remove the parent's turn to recover each local Euler offset.
        for (const bone of rig.bones) {
          if (bone.parent < 0) continue;
          const a = rig.bones[bone.parent].joint * 12;
          const b = bone.joint * 12;
          const relative = (row, col) => packed[a + row] * packed[b + col]
            + packed[a + 4 + row] * packed[b + 4 + col] + packed[a + 8 + row] * packed[b + 8 + col];
          const rx = Math.atan2(-relative(1, 2), relative(2, 2));
          const ry = Math.asin(Math.max(-1, Math.min(1, relative(0, 2))));
          const rz = Math.atan2(-relative(0, 1), relative(0, 0));
          const label = mode + ' ' + name + ' ' + bone.key + ' at ' + beat;
          assert.ok(Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rz)) <= MODEL3D_RIG_MAX_TURN + 1e-6, label);
          if (bone.key.startsWith('forearm')) {
            assert.ok(rx >= -1.900001 && rx <= (mode === 'live' ? 0 : 0.35) + 1e-6 && Math.abs(rz) <= 1.750001, label + ' elbow');
          }
          if (bone.key.startsWith('shin')) assert.ok(rx >= -1e-6 && rx <= 2.350001, label + ' knee');
        }
        const shift = sub(movePoint(packed, joint('hips'), rest.hips), rest.hips);
        assert.ok(Math.abs(shift[0]) <= MODEL3D_RIG_MAX_SHIFT + 1e-6 && Math.abs(shift[2]) <= MODEL3D_RIG_MAX_SHIFT + 1e-6, name);
        assert.ok(shift[1] <= 0.2 && shift[1] >= -0.5, name + ' hips height');
      }
    }
  }
});

function isolatedRig(...keys) {
  const bones = keys.map((key, joint) => ({ key, joint, parent: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }));
  const ibm = new Float64Array(bones.length * 16);
  for (const { joint } of bones) {
    for (let axis = 0; axis < 4; axis += 1) ibm[joint * 16 + axis * 5] = 1;
  }
  return { bones, ibm };
}

test('Blended caps inner and outer wing yaw and shin hyperextension after composing the clip with live motion', () => {
  const rig = isolatedRig('wing_inner_l', 'wing_outer_r');
  rig.animation = { duration: 1, tracks: rig.bones.map(({ joint }) => ({
    bone: joint, path: 'rotation', times: [0], values: [0, (joint === 0 ? -1 : 1) * Math.sin(0.4), 0, Math.cos(0.4)],
  })) };
  const packed = pose(rig, 0, { mode: 'blend', energy: 'wild', vigor: 1.2, buildAmount: 1 });
  assert.ok(Math.abs(Math.asin(packed[2]) + 1.15) < 1e-6, 'left inner wing');
  assert.ok(Math.abs(Math.asin(packed[14]) - 1.15) < 1e-6, 'right outer wing');

  const kneeRig = isolatedRig('shin_l');
  kneeRig.animation = { duration: 1, tracks: [{
    bone: 0, path: 'rotation', times: [0], values: [Math.sin(-0.45), 0, 0, Math.cos(-0.45)],
  }] };
  const knee = pose(kneeRig, 192.5, { mode: 'blend', energy: 'wild', vigor: 1.2 });
  const kneeRx = Math.atan2(-knee[6], knee[10]);
  assert.ok(kneeRx >= -0.150001, `blended shin never hyperextends (${kneeRx})`);
});

test('antenna-only rigs move in every Live phrase without audio or section accents', () => {
  const rig = isolatedRig('antenna_l', 'antenna_r');
  for (const [phrase, name] of MODEL3D_RIG_ROUTINES.entries()) {
    const start = phrase * MODEL3D_RIG_PHRASE_BEATS;
    const onBeat = pose(rig, start + 8, QUIET);
    const offBeat = pose(rig, start + 8.5, QUIET);
    for (const { joint, key } of rig.bones) {
      assert.ok(jointDiff(onBeat, offBeat, joint) > 0.05, name + ' ' + key);
    }
  }
});

test('Hardstyle uses its eight-routine pool, with the same beat phase as Live music', () => {
  const { rig } = parseGlb(DANCER);
  assert.equal(normalizeVisualizerExtras({ visualizer3dRigMode: 'hardstyle' }).visualizer3dRigMode, 'hardstyle');
  const panel = buildModel3dPanel(panelKit());
  assert.equal(panel.rigModeSelect.children.length, 22);
  assert.deepEqual(panel.rigModeSelect.children.slice(0, 4).map((option) => option.textContent), [
    'Live Mix (all 16)', 'Hardstyle Mix (8)', 'Club Fist-Pump', 'Robot Pop & Lock',
  ]);
  assert.deepEqual(panel.rigModeSelect.children.slice(-4).map((option) => option.textContent), ['Baked clip', 'Blended', 'Static', 'Shuffle']);
  assert.match(MODEL3D_TEXT.rigModeTitle, /Hardstyle/);
  assert.match(MODEL3D_TEXT.rigModeTitle, /16/);
  const weights = new Float64Array(MODEL3D_RIG_ROUTINES.length);
  for (const [phrase, name] of MODEL3D_HARDSTYLE_ROUTINES.entries()) {
    const beat = phrase * 16 + 7.25;
    const routine = MODEL3D_RIG_ROUTINES.indexOf(name);
    assert.equal(rigRoutineWeights(beat, weights, 'hardstyle'), weights);
    assert.deepEqual([...weights], MODEL3D_RIG_ROUTINES.map((id) => Number(id === name)));
    assert.deepEqual([...rigRoutineWeights(beat + 128, undefined, 'hardstyle')], [...weights]);
    assert.deepEqual(pose(rig, beat, { mode: 'hardstyle' }), pose(rig, beat, { routineOffset: routine - phrase }), name);
    rigRoutineWeights(phrase * 16 + 15.5, weights, 'hardstyle');
    const next = MODEL3D_HARDSTYLE_ROUTINES[(phrase + 1) % MODEL3D_HARDSTYLE_ROUTINES.length];
    assert.ok(maxDiff(weights, MODEL3D_RIG_ROUTINES.map((id) => (id === name || id === next ? 0.5 : 0))) < 1e-9);
  }
});

test('individual dance modes lock performer 0 across phrases while offsetting companions and copies', () => {
  const { rig } = parseGlb(DANCER);
  const dual = dualRig('p2');
  const weights = new Float64Array(MODEL3D_RIG_ROUTINES.length);
  for (const [chosen, id] of MODEL3D_RIG_ROUTINES.entries()) {
    assert.equal(normalizeVisualizerExtras({ visualizer3dRigMode: id }).visualizer3dRigMode, id, id);
    const reference = pose(rig, chosen * 16 + 4.25, { mode: 'live' });
    // Stays locked to that exact dance across different 16-beat phrases (including the crossfade window at .5).
    for (const phrase of [0, 1, 5, 11, 15]) {
      assert.ok(maxDiff(pose(rig, phrase * 16 + 4.25, { mode: id }), reference) < 1e-5, `${id} locked at phrase ${phrase}`);
      assert.equal(rigRoutineWeights(phrase * 16 + 15.5, weights, id), weights);
      assert.deepEqual([...weights], MODEL3D_RIG_ROUTINES.map((_, idx) => Number(idx === chosen)), `${id} weights at phrase ${phrase}`);
    }
    const atEnd = pose(rig, 15.5, { mode: id });
    const atNext = pose(rig, 31.5, { mode: id });
    assert.ok(maxDiff(atEnd, atNext) < 1e-5, `${id} no phrase rotation at 15.5 vs 31.5`);
    // Live mode crossfades into the next routine at beat 15.5; single-dance mode stays purely on the chosen dance.
    assert.ok(maxDiff(atEnd, pose(rig, 15.5, { mode: 'live', routineOffset: chosen })) > 0.05, `${id} does not crossfade away at 15.5`);
    assert.ok(atEnd.every(Number.isFinite) && atNext.every(Number.isFinite));
  }
  for (const id of ['melbourne_shuffle', 'jumpstyle', 'can_can_kick', 'floss', 'disco_point']) {
    const chosen = MODEL3D_RIG_ROUTINES.indexOf(id);
    const comp = MODEL3D_RIG_ROUTINES[(chosen + 3) % 16];
    // Multi-person .glb: p1 dances the chosen routine, p2 dances (chosen + 3) % 16.
    const duo = pose(dual, 8.25, { mode: id });
    const compDuo = pose(dual, 8.25, { mode: comp });
    assert.ok(maxDiff(duo.subarray(0, 180), duo.subarray(180, 360)) > 0.3, `${id}: p2 dances a distinct routine`);
    assert.deepEqual(duo.subarray(180, 360), compDuo.subarray(0, 180), `${id}: p2 matches (chosen + 3) % 16`);
    // Multi-instance copy (routineOffset: 1): copy 2 dances (chosen + 3) % 16.
    const copy1 = pose(rig, 8.25, { mode: id, routineOffset: 0 });
    const copy2 = pose(rig, 8.25, { mode: id, routineOffset: 1 });
    assert.ok(maxDiff(copy1, copy2) > 0.3, `${id}: copy 2 dances a distinct routine`);
    assert.deepEqual(copy2, pose(rig, 8.25, { mode: comp, routineOffset: 0 }), `${id}: copy 2 matches (chosen + 3) % 16`);
    // Section overrides still blend smoothly on top of single-dance mode.
    const plain = pose(rig, 8.25, { mode: id });
    const dropped = pose(rig, 8.25, { mode: id, section: 'drop', dropGlow: 1 });
    const built = pose(rig, 8.25, { mode: id, buildAmount: 1 });
    const calm = pose(rig, 8.25, { mode: id, section: 'breakdown' });
    assert.ok(maxDiff(plain, dropped) > 0.1, `${id}: drop blends on top`);
    assert.ok(maxDiff(plain, built) > 0.1, `${id}: build blends on top`);
    assert.ok(maxDiff(plain, calm) > 0.1, `${id}: breakdown blends on top`);
  }
});

test('humanoid: every phrase change glides, including the 4608-beat wrap', () => {
  const { rig } = parseGlb(DANCER);
  for (const [mode, cycle] of [['live', 256], ['hardstyle', 128]]) {
    for (let boundary = 16; boundary <= cycle; boundary += 16) {
      let previous = pose(rig, boundary - 3, { mode });
      for (const beat of span(boundary - 2.98, boundary + 3, 0.02)) {
        const next = pose(rig, beat, { mode });
        assert.ok(maxDiff(previous, next) < 0.2, mode + ' glides at beat ' + beat);
        previous = next;
      }
    }
    const step = maxDiff(pose(rig, cycle - 0.001, { mode }), pose(rig, cycle + 0.001, { mode }));
    const wrap = maxDiff(pose(rig, 4607.999, { mode }), pose(rig, 4608.001, { mode }));
    assert.ok(wrap < 0.02 && wrap <= step + 1e-6, mode + ' wrap step ' + wrap + ', ordinary step ' + step);
  }
});

function dualRig(second = 'p2') {
  const parts = [
    ['hips', -1], ['spine', 0], ['chest', 1], ['neck', 2], ['head', 3],
    ['upper_arm_l', 2], ['forearm_l', 5], ['upper_arm_r', 2], ['forearm_r', 7],
    ['thigh_l', 0], ['shin_l', 9], ['foot_l', 10], ['thigh_r', 0], ['shin_r', 12], ['foot_r', 13],
  ];
  const bones = ['p1', second].flatMap((prefix, performer) => parts.map(([part, parent], index) => ({
    key: prefix + '_' + part, joint: performer * parts.length + index, parent: parent < 0 ? parent : performer * parts.length + parent,
    t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1],
  })));
  const ibm = new Float64Array(bones.length * 16);
  for (let i = 0; i < bones.length; i += 1) {
    for (let axis = 0; axis < 4; axis += 1) ibm[i * 16 + axis * 5] = 1;
  }
  return { bones, ibm };
}

test('performer prefixes and instance offsets compose without changing the beat phase', () => {
  for (const name of ['p1_hips', 'p2_upper_arm_l', 'dancer2_hips', 'CHAR_2_hips', 'person9_head', 'mixamorig:p3_head', 'P4_mixamorig:spine']) {
    assert.ok(isLiveBone(name) && isLiveBone(rigBoneKey(name)), name);
  }
  assert.equal(isLiveBone('p2_root'), false);
  assert.equal(rigBoneKey('mixamorig:Upper.Arm.L'), 'upper_arm_l');
  for (const prefix of ['p2', 'dancer2', 'CHAR_2']) {
    const rig = dualRig(prefix);
    assert.equal(rig.bones.length, 30);
    for (const [mode, wrapOffset] of [['live', -13], ['hardstyle', -5]]) {
      const first = pose(rig, 15.6, { mode });
      const shifted = pose(rig, 15.6, { mode, routineOffset: 3 });
      const wrapped = pose(rig, 15.6, { mode, routineOffset: wrapOffset });
      assert.ok(maxDiff(first.subarray(0, 180), first.subarray(180, 360)) > 0.3, mode + ' ' + prefix);
      assert.deepEqual(first.subarray(180, 360), shifted.subarray(0, 180));
      assert.deepEqual(wrapped, shifted, mode + ' negative offset wraps cleanly');
      for (const section of ['drop', 'breakdown']) {
        const accented = pose(rig, 8.25, { mode, section });
        assert.ok(maxDiff(accented.subarray(0, 180), accented.subarray(180, 360)) > 0.1, section + ' keeps the routines distinct');
      }
    }
  }

  // Stride of 3 is coprime to 16 and 8: up to 5 simultaneous dancers never repeat a routine.
  const { rig: realRig } = parseGlb(DANCER);
  for (const mode of ['live', 'hardstyle']) {
    const five = [0, 1, 2, 3, 4].map((slot) => pose(realRig, 8.25, { mode, routineOffset: slot * 3 }));
    for (let a = 0; a < five.length; a += 1) {
      for (let b = a + 1; b < five.length; b += 1) {
        assert.ok(maxDiff(five[a], five[b]) > 0.3, `${mode} slot ${a} vs ${b}`);
      }
    }
  }

  const fivePerformers = isolatedRig(
    'p1_upper_arm_l', 'p1_forearm_r', 'p1_thigh_l',
    'p2_upper_arm_l', 'p2_forearm_r', 'p2_thigh_l',
    'p3_upper_arm_l', 'p3_forearm_r', 'p3_thigh_l',
    'p4_upper_arm_l', 'p4_forearm_r', 'p4_thigh_l',
    'p5_upper_arm_l', 'p5_forearm_r', 'p5_thigh_l',
  );
  for (const mode of ['live', 'hardstyle']) {
    const poses = pose(fivePerformers, 8.25, { mode });
    for (let a = 0; a < 5; a += 1) {
      for (let b = a + 1; b < 5; b += 1) {
        assert.ok(maxDiff(poses.subarray(a * 36, (a + 1) * 36), poses.subarray(b * 36, (b + 1) * 36)) > 0.3, `${mode} p${a + 1} vs p${b + 1}`);
      }
    }
  }

  const mixed = dualRig();
  for (const bone of mixed.bones) {
    if (bone.key.startsWith('p2_') && /arm|thigh|shin/.test(bone.key)) bone.key = 'root';
  }
  const { bones, ibm } = mixed;
  // The second head follows the creature driver, just as it does with no first performer present.
  const second = { bones: bones.slice(15).map((bone) => ({ ...bone, parent: bone.parent < 0 ? -1 : bone.parent - 15 })), ibm };
  const head = bones.find((bone) => bone.key === 'p2_head').joint;
  assert.equal(jointDiff(pose(mixed, 8.25), pose(second, 8.25), head), 0);
  assert.ok(jointDiff(pose(mixed, 8.25), pose(dualRig(), 8.25), head) > 0.05);
});

test('humanoid kicking routines: Can-Can high kick, Side-Kick flare, Charleston swivel-kick, and Cossack squat kick', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, rest, joint } = dancerProbe(rig);
  const localEuler = (packed, key) => {
    const bone = rig.bones.find((entry) => entry.key === key);
    const a = rig.bones[bone.parent].joint * 12;
    const b = bone.joint * 12;
    const relative = (row, col) => packed[a + row] * packed[b + col]
      + packed[a + 4 + row] * packed[b + 4 + col] + packed[a + 8 + row] * packed[b + 8 + col];
    return {
      rx: Math.atan2(-relative(1, 2), relative(2, 2)),
      ry: Math.asin(Math.max(-1, Math.min(1, relative(0, 2)))),
      rz: Math.atan2(-relative(0, 1), relative(0, 0)),
    };
  };

  // 12: Can-Can High Kick: sky-high front kicks in turn (one every two beats), straight kicking shin, wide open arms, leaning-back chest.
  const canCanLeft = pose(rig, 12 * 16 + 5);
  const canCanRight = pose(rig, 12 * 16 + 7);
  assert.ok(localEuler(canCanLeft, 'thigh_l').rx < -1.1, 'can_can_kick: left thigh kicks high forward');
  assert.ok(localEuler(canCanLeft, 'shin_l').rx >= 0 && localEuler(canCanLeft, 'shin_l').rx < 0.12, 'can_can_kick: kicking leg extends straight');
  assert.ok(localEuler(canCanRight, 'thigh_r').rx < -1.1, 'can_can_kick: right thigh alternates high forward');
  const canCanProbe = probe(canCanLeft);
  assert.ok(canCanProbe.arms.l.angle > 1.5 && canCanProbe.arms.r.angle > 1.3, 'can_can_kick: wide open arms');
  assert.ok(canCanProbe.neck[2] < rest.neck[2] - 0.03, 'can_can_kick: proud leaning-back chest');

  // 13: Side-Kick Flare: high outward side-kicks with a poised opposite torso counterbalance.
  const sideLeft = pose(rig, 13 * 16 + 5);
  const sideRight = pose(rig, 13 * 16 + 7);
  assert.ok(localEuler(sideLeft, 'thigh_l').rz > 1.0, 'side_kick_flare: left thigh swings boldly outward');
  assert.ok(localEuler(sideRight, 'thigh_r').rz < -1.0, 'side_kick_flare: right thigh swings boldly outward');
  assert.ok(localEuler(sideLeft, 'shin_l').rx >= 0 && localEuler(sideLeft, 'shin_l').rx < 0.1, 'side_kick_flare: straight kicking shin');
  const chestRoll = (packed) => Math.atan2(packed[joint('chest') * 12 + 4], packed[joint('chest') * 12 + 5]);
  assert.ok(chestRoll(sideLeft) > 0.12 && chestRoll(sideRight) < -0.12, 'side_kick_flare: torso counterbalances opposite');
  assert.ok(Math.abs(chestRoll(sideLeft)) < 0.3, 'side_kick_flare: poised, never falling over');

  // 14: Charleston Swivel-Kick: chambered front kicks in turn on a swiveling standing foot and hips.
  const charlestonFrames = span(14 * 16 + 2, 14 * 16 + 10, 0.125).map((beat) => pose(rig, beat));
  const thighRx = charlestonFrames.map((packed) => localEuler(packed, 'thigh_l').rx);
  const hipsYaw = charlestonFrames.map((packed) => Math.atan2(packed[joint('hips') * 12 + 2], packed[joint('hips') * 12 + 10]));
  assert.ok(Math.min(...thighRx) < -0.75 && Math.max(...thighRx) < 0.2, 'charleston_twist: front kicks in turn');
  assert.ok(range(hipsYaw) > 0.4, 'charleston_twist: rhythmic hip swivel');
  const chambered = localEuler(pose(rig, 14 * 16 + 4.5), 'shin_l').rx;
  assert.ok(chambered > 0.3 && localEuler(pose(rig, 14 * 16 + 5), 'shin_l').rx < chambered - 0.2, 'charleston_twist: chambered on the way up, straight at the top');

  // 15: Cossack Kick: deep low squat drop with straight forward heel-kicks in turn.
  const cossackLeft = pose(rig, 15 * 16 + 5);
  const cossackRight = pose(rig, 15 * 16 + 7);
  assert.ok(probe(cossackLeft).hips[1] < rest.hips[1] - 0.16, 'cossack_kick: deep low squat drop');
  assert.ok(localEuler(cossackLeft, 'thigh_l').rx < -1.15 && localEuler(cossackLeft, 'shin_l').rx < 0.1, 'cossack_kick: left straight low kick');
  assert.ok(localEuler(cossackLeft, 'shin_r').rx > 1.0, 'cossack_kick: right knee folded deep in squat');
  assert.ok(localEuler(cossackRight, 'thigh_r').rx < -1.15 && localEuler(cossackRight, 'shin_r').rx < 0.1, 'cossack_kick: right alternates straight kick');
  assert.ok(localEuler(cossackRight, 'shin_l').rx > 1.0, 'cossack_kick: left knee folds deep in squat');
});

test('humanoid Fist-Pump & Bounce: arms high overhead pumping in turn, a deep hip bounce, knees and head on the beat', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, rest } = dancerProbe(rig);
  const frames = span(0.5, 14, 0.05).map((beat) => probe(pose(rig, beat)));
  for (const s of ['l', 'r']) {
    const angles = frames.map((f) => f.arms[s].angle);
    assert.ok(Math.min(...angles) > 1.2, `${s}: always raised above the shoulder (${Math.min(...angles)})`);
    assert.ok(Math.max(...angles) > 2.2, `${s}: pumps high overhead (${Math.max(...angles)})`);
    assert.ok(range(angles) > 0.3, `${s}: pumping`);
    assert.ok(Math.max(...frames.map((f) => f.arms[s].wrist[1])) > 0.4, `${s}: the fist well above the shoulder`);
  }
  // Left and right pump on alternate beats.
  const odd = probe(pose(rig, 4.5));
  const even = probe(pose(rig, 5.5));
  assert.ok(odd.arms.l.angle - even.arms.l.angle > 0.3 && even.arms.r.angle - odd.arms.r.angle > 0.3);
  // The feet stay on the floor, so the bounce is the knees bending.
  const hipsY = frames.map((f) => f.hips[1]);
  assert.ok(range(hipsY) > 0.04, `a knee bounce (${range(hipsY)})`);
  assert.ok(Math.min(...hipsY) < rest.hips[1] - 0.035, 'squats down on the beat');
  assert.ok(Math.max(...frames.map((f) => f.knee.l[2] - rest.knee.l[2])) > 0.04, 'the knee comes forward');
  assert.ok(range(frames.map((f) => f.top[2])) > 0.12, 'the head nods on the beat');
  const onBeat = probe(pose(rig, 6));
  const between = probe(pose(rig, 6.5));
  assert.ok(onBeat.hips[1] < between.hips[1] - 0.025, 'down on the beat, up between');
  assert.ok(onBeat.top[2] > between.top[2] + 0.05, 'chin down on the beat');
});

test('humanoid Robot Pop & Lock: crisp holds and snaps, a goalpost arm against a forward arm, isolations', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, joint } = dancerProbe(rig);
  const arm = joint('upper_arm_l');
  const hold = jointDiff(pose(rig, 17), pose(rig, 17.5), arm);
  const snap = jointDiff(pose(rig, 17.5), pose(rig, 18.5), arm);
  assert.ok(snap > 0.5 && snap > 4 * hold, `snap ${snap} against hold ${hold}`);
  let goalpost = 0;
  for (const beat of span(16.5, 29.5, 0.25)) {
    const f = probe(pose(rig, beat));
    for (const [up, out] of [['l', 'r'], ['r', 'l']]) {
      const raised = f.arms[up].wrist[1] > 0.2 && Math.abs(f.arms[up].elbow[1]) < 0.12;
      const forward = f.arms[out].elbow[2] > 0.2;
      if (raised && forward) goalpost += 1;
    }
  }
  assert.ok(goalpost >= 10, `goalpost with a forward arm, left and right in turn (${goalpost})`);
  // Head ticks on the snare and hat.
  const ticked = pose(rig, 21.25, { beat: { kick: 0.5, snare: 1, hat: 1 } });
  const plain = pose(rig, 21.25, { beat: { kick: 0.5, snare: 0, hat: 0 } });
  assert.ok(jointDiff(ticked, plain, joint('head')) > 0.05);
});

test('humanoid Side-to-Side Groove: hips sway across, legs step in turn, arms sweep wide', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, rest } = dancerProbe(rig);
  const frames = span(32.5, 46, 0.05).map((beat) => probe(pose(rig, beat)));
  assert.ok(range(frames.map((f) => f.hips[0])) > 0.1, 'hips sway side to side');
  const kneeL = frames.map((f) => f.knee.l[2] - rest.knee.l[2]);
  const kneeR = frames.map((f) => f.knee.r[2] - rest.knee.r[2]);
  assert.ok(Math.max(...kneeL) > 0.1 && Math.max(...kneeR) > 0.1, 'both knees lift');
  const lUp = kneeL.indexOf(Math.max(...kneeL));
  assert.ok(kneeR[lUp] < 0.05, 'one leg at a time');
  for (const s of ['l', 'r']) {
    const angles = frames.map((f) => f.arms[s].angle);
    assert.ok(Math.max(...angles) > 1.3 && range(angles) > 0.5, `${s}: wide sweeps`);
  }
});

test('humanoid Party Raise & Headbang: both arms up together waving, a deep headbang on the kick, bouncing antennae', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, joint } = dancerProbe(rig);
  const frames = span(48.5, 62, 0.05).map((beat) => probe(pose(rig, beat)));
  assert.ok(Math.min(...frames.map((f) => Math.min(f.arms.l.angle, f.arms.r.angle))) > 1.6, 'both arms up all the time');
  assert.ok(range(frames.map((f) => f.arms.l.elbow[0] + f.arms.r.elbow[0])) > 0.1, 'waving side to side together');
  assert.ok(range(frames.map((f) => f.top[2])) > 0.2, 'a deep headbang');
  const kicked = probe(pose(rig, 52, { beat: { kick: 1, snare: 0, hat: 0 } }));
  const unkicked = probe(pose(rig, 52, { beat: { kick: 0, snare: 0, hat: 0 } }));
  assert.ok(kicked.top[2] > unkicked.top[2] + 0.04, 'the kick drives the bang');
  const antenna = joint('antenna_l');
  assert.ok(jointDiff(pose(rig, 52), pose(rig, 52.25), antenna) > 0.1, 'the antennae bounce');
});

test('humanoid build-up: arms climb overhead as it rises, the chest leans back; below 0.15 nothing changes', () => {
  const { rig } = parseGlb(DANCER);
  const { probe } = dancerProbe(rig);
  const beat = 34.25; // the side groove: arms out to the side
  const plain = probe(pose(rig, beat));
  const climb = [0.3, 0.6, 0.9].map((buildAmount) => probe(pose(rig, beat, { buildAmount })));
  assert.ok(Math.min(plain.arms.l.angle, plain.arms.r.angle) < 1.7);
  for (const s of ['l', 'r']) {
    assert.ok(climb[0].arms[s].angle < climb[1].arms[s].angle && climb[1].arms[s].angle < climb[2].arms[s].angle, `${s}: rising`);
    assert.ok(climb[2].arms[s].angle > 2.0, `${s}: overhead at the top of the build`);
  }
  assert.ok(climb[2].neck[2] < plain.neck[2] - 0.02, 'the chest leans back');
  assert.deepEqual(pose(rig, beat, { buildAmount: 0.1 }), pose(rig, beat), 'below 0.15: the routine as it is');
  // The forearms tremble with the tension (fast, on the beat phase).
  const { joint } = dancerProbe(rig);
  const shake = (extra) => jointDiff(pose(rig, 34.0625, extra), pose(rig, 34.1875, extra), joint('forearm_l'));
  assert.ok(shake({ buildAmount: 1 }) > 0.01);
});

test('humanoid drop: a double overhead fist pump, a deep headbang and a jump on every beat; the drop section alone does it too', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, rest } = dancerProbe(rig);
  const drop = { section: 'drop', dropGlow: 1 };
  const hit = probe(pose(rig, 3, drop));
  const air = probe(pose(rig, 3.5, drop));
  for (const s of ['l', 'r']) {
    assert.ok(hit.arms[s].angle > 2.2, `${s}: both fists high on the beat`);
    assert.ok(hit.arms[s].wrist[1] > 0.4);
    assert.ok(hit.arms[s].angle - air.arms[s].angle > 0.15, `${s}: and pumping`);
  }
  assert.ok(hit.top[2] - rest.top[2] > 0.25, 'a deep headbang on the kick');
  assert.ok(hit.top[2] > probe(pose(rig, 3)).top[2] + 0.05, 'deeper than the everyday nod');
  assert.ok(hit.hips[1] < rest.hips[1] - 0.05, 'lands in a squat');
  assert.ok(air.hips[1] > rest.hips[1] + 0.05, 'jumps between the beats');
  assert.deepEqual(pose(rig, 3, { section: 'drop' }), pose(rig, 3, drop), 'the section alone');
  assert.deepEqual(pose(rig, 3, { dropGlow: 1 }), pose(rig, 3, drop), 'the glow alone');
  assert.deepEqual(pose(rig, 3, { dropGlow: 0.1 }), pose(rig, 3), 'a faint glow (below 0.15): no drop');
  const halfGlow = pose(rig, 3, { dropGlow: 0.35 });
  assert.ok(maxDiff(halfGlow, pose(rig, 3)) > 0.05 && maxDiff(halfGlow, pose(rig, 3, drop)) > 0.05, 'a rising glow blends in');
});

test('humanoid breakdown: arms down, a small relaxed groove with slow breathing; never frozen', () => {
  const { rig } = parseGlb(DANCER);
  const { probe } = dancerProbe(rig);
  const calm = span(2, 14, 0.1).map((beat) => probe(pose(rig, beat, { section: 'breakdown' })));
  const busy = span(2, 14, 0.1).map((beat) => probe(pose(rig, beat)));
  for (const s of ['l', 'r']) assert.ok(Math.max(...calm.map((f) => f.arms[s].angle)) < 0.8, `${s}: arms relaxed`);
  const calmHips = range(calm.map((f) => f.hips[1]));
  assert.ok(calmHips < range(busy.map((f) => f.hips[1])) * 0.5 && calmHips > 0.005, `smaller bounce (${calmHips})`);
  assert.ok(range(calm.map((f) => f.top[2])) < range(busy.map((f) => f.top[2])) * 0.5, 'a gentle nod');
  assert.ok(range(calm.map((f) => f.neck[2])) > 0.005, 'breathing');
});

test('sections: callers without them get the routines unchanged; odd values are harmless; with dt a section eases in', () => {
  const { rig } = parseGlb(DANCER);
  const plain = Float32Array.from(evaluateRig(rig, { mode: 'live', time: 1, beats: 9.3, ...MUSIC }));
  for (const extra of [
    { section: '' }, { section: 'verse' }, { section: 'groove' }, { section: 'idle' }, { section: 42 }, { buildAmount: Number.NaN },
    { dropGlow: 'x' }, { buildAmount: -3, dropGlow: -1 }, { section: null, buildAmount: null, dropGlow: null },
  ]) {
    assert.deepEqual(Float32Array.from(evaluateRig(rig, { mode: 'live', time: 1, beats: 9.3, ...MUSIC, ...extra })), plain, JSON.stringify(extra));
  }
  // dt given: the drop eases in over a fraction of a second (state per rig).
  const target = pose(parseGlb(DANCER).rig, 3, { section: 'drop' });
  const before = pose(parseGlb(DANCER).rig, 3);
  const easing = parseGlb(DANCER).rig;
  pose(easing, 3, { dt: 0 });
  const first = pose(easing, 3, { dt: 1 / 60, section: 'drop' });
  assert.ok(maxDiff(first, before) < maxDiff(first, target), 'one frame in: still mostly the routine');
  assert.ok(maxDiff(first, before) > 1e-4, 'but on its way');
  let last = first;
  for (let frame = 0; frame < 180; frame += 1) last = pose(easing, 3, { dt: 1 / 60, section: 'drop' });
  assert.ok(maxDiff(last, target) < 1e-3, 'there after three seconds');
  // Left out again: each call stands alone.
  assert.deepEqual(pose(easing, 3), before);
});

/* ---------------- The winged skull ---------------- */

test('winged skull: wide soaring wing sweeps lifted by bass and kick, the outer wing whipping after the inner', () => {
  const { rig } = parseGlb(SKULL);
  const { probe } = skullProbe(rig);
  const beats = span(0, 2, 0.025);
  const loud = beats.map((beat) => probe(pose(rig, beat, { audio: { bass: 0.8 }, beat: { kick: 0.5 } })));
  const quiet = beats.map((beat) => probe(pose(rig, beat, QUIET)));
  const loudLift = range(loud.map((f) => f.innerLift));
  const quietLift = range(quiet.map((f) => f.innerLift));
  assert.ok(quietLift > 1.0, `a wide sweep even when quiet (${quietLift})`);
  assert.ok(loudLift > quietLift + 0.3, `wider with the bass and kick (${loudLift})`);
  assert.ok(range(loud.map((f) => f.tip[1])) > 0.3, 'the wing tip travels');
  const peak = (list, key) => beats[list.map((f) => f[key]).indexOf(Math.max(...list.map((f) => f[key])))];
  const lag = peak(loud, 'outerLift') - peak(loud, 'innerLift');
  assert.ok(lag > 0.1 && lag < 1, `the outer wing follows (${lag} beats)`);
});

test('winged skull: the jaw chomps wide on kicks, snares and the mids, and closes between', () => {
  const { rig } = parseGlb(SKULL);
  const { probe } = skullProbe(rig);
  const open = probe(pose(rig, 1, { audio: { mid: 0.5 }, beat: { kick: 1, snare: 0.6 } })).jaw;
  const shut = probe(pose(rig, 1.5, QUIET)).jaw;
  assert.ok(open > 0.65 && open < 1.15, `a wide chomp (${open})`);
  assert.ok(shut < 0.1, `closed between (${shut})`);
  const snare = probe(pose(rig, 1.5, { beat: { snare: 1 } })).jaw;
  const mids = probe(pose(rig, 1.5, { audio: { mid: 1 } })).jaw;
  assert.ok(snare > 0.25 && mids > 0.25, 'sings on the snare and the mids');
  const wildest = probe(pose(rig, 1, { energy: 'wild', vigor: 1.2, audio: { mid: 1 }, beat: { kick: 1, snare: 1 } })).jaw;
  assert.ok(wildest <= 1.1 + 1e-6, `wide, never unhinged (${wildest})`);
});

test('winged skull: a build tucks the wings in and forward; the drop blasts them open, tilts the head back and roars', () => {
  const { rig } = parseGlb(SKULL);
  const { probe, rest } = skullProbe(rig);
  const beat = 1.5;
  const plain = probe(pose(rig, beat));
  const tucked = probe(pose(rig, beat, { buildAmount: 1 }));
  const burst = probe(pose(rig, 2, { section: 'drop', dropGlow: 1 }));
  assert.ok(tucked.tip[2] > rest.tip[2] + 0.15, `tips wrap forward (${tucked.tip[2]} vs ${rest.tip[2]})`);
  assert.ok(Math.abs(tucked.tip[0]) < Math.abs(rest.tip[0]) - 0.1, 'drawn in');
  assert.ok(burst.innerLift > 0.8, `wings blast up and open (${burst.innerLift})`);
  assert.ok(burst.tip[1] > rest.tip[1] + 0.25, 'tips high');
  assert.ok(Math.hypot(burst.tip[0], burst.tip[1]) > 0.7, 'spread wide');
  assert.ok(burst.tip[2] < tucked.tip[2] - 0.3, 'open, not wrapped forward');
  assert.ok(burst.top[2] < rest.top[2] - 0.05, 'the head tilts back');
  assert.ok(burst.jaw > 0.7, `the jaw roars (${burst.jaw})`);
  assert.ok(Math.abs(plain.tip[2] - tucked.tip[2]) > 0.1);
});

test('winged skull: the halo rings counter-turn, surge on kicks, builds and drops, and never jump when the music changes', () => {
  const ringTurn = (extra, t) => {
    const { rig } = parseGlb(SKULL);
    const { joint } = skullProbe(rig);
    const a = pose(rig, 1, { time: t, ...QUIET, ...extra });
    const b = pose(rig, 1, { time: t + 0.05, ...QUIET, ...extra });
    return [jointDiff(a, b, joint('ring_1')), jointDiff(a, b, joint('ring_2'))];
  };
  const calm = ringTurn({}, 1);
  const built = ringTurn({ buildAmount: 1 }, 1);
  const dropped = ringTurn({ section: 'drop' }, 1);
  const kicked = ringTurn({ beat: { kick: 1 } }, 1);
  for (let ring = 0; ring < 2; ring += 1) {
    assert.ok(calm[ring] > 0.005, `ring ${ring + 1} turns`);
    assert.ok(built[ring] > 2 * calm[ring], `ring ${ring + 1}: faster in a build`);
    assert.ok(dropped[ring] > 2 * calm[ring], `ring ${ring + 1}: faster on the drop`);
    assert.ok(kicked[ring] > calm[ring], `ring ${ring + 1}: a surge on the kick`);
  }
  // The two rings turn opposite ways about different axes.
  const { rig } = parseGlb(SKULL);
  const { joint } = skullProbe(rig);
  const ringsAt = pose(rig, 1, { time: 2, ...QUIET });
  assert.ok(relativeTurn(ringsAt, joint('ring_1'), joint('ring_2')) > 0.1);
  // With dt (the renderer): the turn accumulates, so a build speeds it up without a jump.
  const live = parseGlb(SKULL).rig;
  const ringJoint = skullProbe(live).joint('ring_1');
  let previous = pose(live, 1, { dt: 1 / 60, ...QUIET });
  let fastest = 0;
  for (let frame = 0; frame < 240; frame += 1) {
    const next = pose(live, 1, { dt: 1 / 60, ...QUIET, buildAmount: frame < 120 ? 0 : 1 });
    const step = jointDiff(previous, next, ringJoint);
    assert.ok(step < 0.2, `frame ${frame}: no jump (${step})`);
    fastest = Math.max(fastest, step);
    previous = next;
  }
  const paused = pose(live, 1, { dt: 0, ...QUIET, buildAmount: 1 });
  assert.ok(jointDiff(previous, paused, ringJoint) < 1e-6, 'paused (dt 0): the rings hold still');
  assert.ok(fastest > 0.01);
});

/* ---------------- The renderer ---------------- */

class GL3D extends FakeGL {
  constructor({ bonesName = 'u_bones' } = {}) {
    super();
    Object.assign(this, { DEPTH_TEST: 0x0b71, DEPTH_BUFFER_BIT: 0x100, TRIANGLES: 4, CULL_FACE: 0x0b44, LEQUAL: 0x0203 });
    this.bonesName = bonesName;
    this.asked = [];
  }
  getUniformLocation(program, name) {
    this.asked.push(name);
    if (/^u_bones/.test(name) && name !== this.bonesName) return null;
    return { name };
  }
  uniformMatrix4fv(at, transpose, value) { this.uniforms.set(at.name, [...value]); }
  enable() {}
  depthFunc() {}
  depthMask() {}
  vertexAttrib4f() {}
  bindAttribLocation() {}
}
const frame = (time) => ({ time, dt: 1 / 30, still: false, ...MUSIC, zoom: 1 });

test('upright: a dance\'s pitch and roll held within +-0.45 / +-0.35 rad, smoothly; small turns nearly as they were', () => {
  assert.deepEqual([MODEL3D_SKIN_MAX_PITCH, MODEL3D_SKIN_MAX_ROLL], [0.45, 0.35]);
  for (const most of [0.45, 0.35]) {
    let previous = uprightTilt(-20, most);
    for (let angle = -20; angle <= 20; angle += 0.01) {
      const value = uprightTilt(angle, most);
      assert.ok(Math.abs(value) <= most + 1e-12, `${angle}`);
      assert.ok(Math.abs(value - previous) < 0.02, `smooth at ${angle}`);
      previous = value;
    }
    assert.ok(Math.abs(uprightTilt(0.1, most) - 0.1) < 0.005, 'a small turn stays');
    assert.ok(Math.abs(uprightTilt(Math.PI, most)) < 1e-9, 'upside down comes back upright');
    assert.equal(uprightTilt(Number.NaN, most), 0);
  }
  for (const dance of VISUALIZER_3D_DANCES) {
    for (let spin = 0; spin < 240; spin += 0.73) {
      const raw = danceTransforms(dance, spin, spin * 2.1, MUSIC.audio, MUSIC.beat, 0.4, 16 / 9);
      const held = danceTransforms(dance, spin, spin * 2.1, MUSIC.audio, MUSIC.beat, 0.4, 16 / 9).map(keepUpright);
      held.forEach((inst, index) => {
        assert.ok(Math.abs(inst.rx) <= MODEL3D_SKIN_MAX_PITCH + 1e-12 && Math.abs(inst.rz) <= MODEL3D_SKIN_MAX_ROLL + 1e-12, `${dance} ${spin}`);
        for (const key of ['ry', 'tx', 'ty', 'tz', 'sx', 'sy', 'sz', 'alpha', 'fovBoost']) assert.equal(inst[key], raw[index][key], `${dance} ${key}`);
      });
    }
  }
});

test('renderer: a skinned model stays upright through tumbling dances; a static model tumbles exactly as before', () => {
  const run = (mesh, dance) => {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(800, 450);
    renderer.setMesh(mesh);
    let mostPitch = 0;
    let mostRoll = 0;
    let exact = true;
    for (let index = 0; index < 400; index += 1) {
      renderer.draw(frame(index / 30), { dance, rigMode: 'live' });
      const { spin, beats, aspect, transforms } = renderer.last;
      const raw = danceTransforms(dance, spin, beats, MUSIC.audio, MUSIC.beat, 0, aspect);
      transforms.forEach((inst, at) => {
        mostPitch = Math.max(mostPitch, Math.abs(inst.rx));
        mostRoll = Math.max(mostRoll, Math.abs(inst.rz));
        const want = mesh.rig ? keepUpright({ ...raw[at] }) : raw[at];
        if (Math.abs(inst.rx - want.rx) > 1e-12 || Math.abs(inst.rz - want.rz) > 1e-12 || inst.ry !== raw[at].ry) exact = false;
      });
    }
    renderer.destroy();
    return { mostPitch, mostRoll, exact };
  };
  for (const dance of ['flyby', 'deep_zoom', 'vortex_tunnel', 'twist', 'swoop']) {
    const skinned = run(parseGlb(DANCER), dance);
    assert.ok(skinned.mostPitch <= MODEL3D_SKIN_MAX_PITCH + 1e-12 && skinned.mostRoll <= MODEL3D_SKIN_MAX_ROLL + 1e-12, dance);
    assert.ok(skinned.exact, `${dance}: the dance's own turns, held upright`);
    const plain = run(buildBuiltinMesh('builtin:torus_knot'), dance);
    assert.ok(plain.exact, `${dance}: static models unchanged`);
  }
  assert.ok(run(buildBuiltinMesh('builtin:torus_knot'), 'flyby').mostPitch > 1, 'the static model still tumbles');
});

test('renderer: bones reach the GPU under u_bones or u_bones[0]; the song\'s section moves the rig', () => {
  for (const bonesName of ['u_bones', 'u_bones[0]']) {
    const gl = new GL3D({ bonesName });
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(800, 450);
    renderer.setMesh(parseGlb(DANCER));
    assert.ok(renderer.draw(frame(1), { dance: 'turntable', rigMode: 'live' }));
    assert.equal(gl.uniforms.get(bonesName)?.length, 96 * 4, bonesName);
    assert.ok(gl.uniforms.get(bonesName).every(Number.isFinite));
    renderer.destroy();
  }
  const armsWith = (music) => {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(800, 450);
    const mesh = parseGlb(DANCER);
    renderer.setMesh(mesh);
    renderer.draw(frame(1), { dance: 'turntable', rigMode: 'live', bars: 8.5, music });
    const bones = Float32Array.from(gl.uniforms.get('u_bones'));
    renderer.destroy();
    return { bones, arms: dancerProbe(mesh.rig).probe(bones).arms };
  };
  const plain = armsWith(undefined);
  const calm = armsWith({ sectionState: 'breakdown' });
  const built = armsWith({ sectionState: 'build', buildAmount: 1 });
  const dropped = armsWith({ sectionState: 'drop', dropGlow: 1 });
  assert.ok(maxDiff(plain.bones, calm.bones) > 0.1);
  assert.ok(Math.max(calm.arms.l.angle, calm.arms.r.angle) < 0.8, 'breakdown: arms down');
  assert.ok(Math.min(built.arms.l.angle, built.arms.r.angle) > 2, 'build: arms up');
  assert.ok(maxDiff(plain.bones, dropped.bones) > 0.1, 'drop');
});

test('renderer: each visible skinned copy uploads its slot pose and advances section easing once', () => {
  class RecordingGL extends GL3D {
    events = [];
    uniform4fv(at, value) {
      super.uniform4fv(at, value);
      if (at.name === this.bonesName) this.events.push(Float32Array.from(value));
    }
    drawArrays() {
      super.drawArrays();
      this.events.push('draw');
    }
  }

  const cases = ['turntable', 'mirror_wave', 'trio_dance', 'swarm_flyby', 'kaleido_ring', 'meteor_shower'].map((dance) => [dance, 'live']);
  cases.push(['trio_dance', 'hardstyle'], ['kaleido_ring', 'hardstyle']);
  for (const [dance, mode] of cases) {
    const gl = new RecordingGL();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(800, 450);
    renderer.setMesh(parseGlb(DANCER));
    const expectedRig = parseGlb(DANCER).rig;
    const params = { dance, rigMode: mode, bars: 2.0625 };
    // Park the first frame so fly-in slots at zero alpha exercise the lead-pose fallback.
    assert.ok(renderer.draw({ ...frame(0), dt: 0 }, params));
    pose(expectedRig, 0, { mode, dt: 0, thump: 0 });
    for (const still of [true, false]) {
      gl.events.length = 0;
      const state = { ...frame(1), still };
      assert.ok(renderer.draw(state, { ...params, music: { sectionState: 'drop' } }));
      const expected = pose(expectedRig, still ? 0 : params.bars * 4, { mode, dt: still ? 0 : state.dt, section: 'drop', thump: 0 });
      assert.deepEqual(renderer.last.bones, expected, dance + ' lead pose');
      const transforms = renderer.last.transforms;
      assert.deepEqual(transforms.map((inst) => inst.slot), transforms.map((_, slot) => slot));
      const visible = transforms.filter((inst) => inst.alpha > 0.004).sort((a, b) => a.tz - b.tz);
      if (dance === 'mirror_wave' || dance === 'trio_dance' || dance === 'kaleido_ring') {
        assert.equal(visible.length, dance === 'mirror_wave' ? 2 : (dance === 'trio_dance' ? 3 : 5));
        if (dance !== 'kaleido_ring') assert.notEqual(visible[0].slot, 0, dance + ' draws a background copy first');
      }
      assert.equal(gl.events.length, visible.length * 2);
      const uploaded = [];
      for (const [index, inst] of visible.entries()) {
        const bones = gl.events[index * 2];
        assert.equal(gl.events[index * 2 + 1], 'draw');
        assert.deepEqual(bones, pose(expectedRig, still ? 0 : params.bars * 4, {
          mode, dt: 0, section: 'drop', thump: 0, routineOffset: inst.slot * 3,
        }), dance + ' slot ' + inst.slot);
        if (dance === 'mirror_wave' || dance === 'trio_dance' || dance === 'kaleido_ring') {
          for (const previous of uploaded) assert.ok(maxDiff(bones, previous) > 0.3, mode + ' ' + dance + ' distinct uploaded poses');
        }
        uploaded.push(bones);
      }
    }
    renderer.destroy();
  }
});

/* ---------------- Grace: performers, the whole chain, joint limits, smoothing ---------------- */

/** A rig of performers named as duo and trio models name them (prefix includes its separator: 'g1:', 'p2_'),
 *  ten bones each, so three fit the 32-bone limit as skeleton_trio.glb's do. */
function crewRig(prefixes) {
  const parts = [
    ['hips', -1], ['chest', 0], ['head', 1], ['upper_arm_l', 1], ['forearm_l', 3], ['upper_arm_r', 1], ['forearm_r', 5],
    ['thigh_l', 0], ['shin_l', 7], ['thigh_r', 0],
  ];
  const bones = prefixes.flatMap((prefix, performer) => parts.map(([part, parent], index) => ({
    name: prefix + part, key: rigBoneKey(prefix + part), joint: performer * parts.length + index,
    parent: parent < 0 ? parent : performer * parts.length + parent, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1],
  })));
  const ibm = new Float64Array(bones.length * 16);
  for (let i = 0; i < bones.length; i += 1) {
    for (let axis = 0; axis < 4; axis += 1) ibm[i * 16 + axis * 5] = 1;
  }
  return { bones, ibm };
}
const PERFORMER_FLOATS = 10 * 12;
const performerPose = (packed, performer) => packed.subarray(performer * PERFORMER_FLOATS, (performer + 1) * PERFORMER_FLOATS);

test('performers: duo and trio names (g1:, g2:, g3:, and p1:, dancer2:, char_2:, person3:) each dance their own routine', () => {
  const keys = {
    'g1:hips': 'g1_hips', 'g2:Upper_Arm_L': 'g2_upper_arm_l', 'g3:head': 'g3_head', g1_hips: 'g1_hips', 'p1:hips': 'p1_hips',
    'dancer2:spine': 'dancer2_spine', 'char_2:hips': 'char_2_hips', 'person3:head': 'person3_head', 'mixamorig:g2:hips': 'g2_hips',
    'mixamorig:p3_head': 'p3_head', 'P4_mixamorig:spine': 'p4_spine', CHAR_2_hips: 'char_2_hips', 'mixamorig1:Hips': 'hips',
  };
  for (const [name, key] of Object.entries(keys)) {
    assert.equal(rigBoneKey(name), key, name);
    assert.ok(isLiveBone(name), name);
  }
  assert.equal(isLiveBone('g1:root'), false);
  // skeleton_trio.glb and the duo_*.glb models: g1:, g2:, g3: are three dancers, three routines apart.
  const trio = crewRig(['g1:', 'g2:', 'g3:']);
  assert.equal(trio.bones.length, 30);
  assert.deepEqual(trio.bones.slice(0, 2).map((bone) => bone.key), ['g1_hips', 'g1_chest']);
  for (const mode of ['live', 'hardstyle', 'floss']) {
    const together = pose(trio, 8.25, { mode });
    for (let a = 0; a < 3; a += 1) {
      for (let b = a + 1; b < 3; b += 1) {
        assert.ok(maxDiff(performerPose(together, a), performerPose(together, b)) > 0.3, `${mode}: g${a + 1} vs g${b + 1}`);
      }
      // Performer n dances 3n routines on, as a copy offset by that much does (a single dance's copies step by 3 themselves).
      const routineOffset = MODEL3D_RIG_ROUTINES.includes(mode) ? a : a * 3;
      assert.deepEqual(performerPose(together, a), performerPose(pose(trio, 8.25, { mode, routineOffset }), 0), `${mode} g${a + 1}`);
    }
    // Colons and underscores, any of the performer words: the same dancers.
    assert.deepEqual(together, pose(crewRig(['p1_', 'p2_', 'p3_']), 8.25, { mode }), mode);
    assert.deepEqual(pose(crewRig(['p1:', 'dancer2:', 'person3:']), 8.25, { mode }), together, mode);
    assert.deepEqual(pose(crewRig(['char_1:', 'g2_']), 8.25, { mode }), pose(crewRig(['g1:', 'g2:']), 8.25, { mode }), mode);
  }
});

const FULL_BODY = Object.freeze([
  'hips', 'spine', 'chest', 'neck', 'head', 'shoulder_l', 'shoulder_r', 'upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r',
  'hand_l', 'hand_r', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r',
]);
/** A bone's own Euler turns in a rig whose bones all hang from the scene at an identity bind. */
function ownEuler(packed, joint) {
  const at = joint * 12;
  return {
    rx: Math.atan2(-packed[at + 6], packed[at + 10]),
    ry: Math.asin(Math.max(-1, Math.min(1, packed[at + 2]))),
    rz: Math.atan2(-packed[at + 1], packed[at]),
  };
}
const LOUD = Object.freeze({ audio: { bass: 1, mid: 1, high: 1, level: 1 }, beat: { kick: 1, snare: 1, hat: 1 }, thump: 1 });

test('grace: shoulders, neck, hands and feet are posed in every routine, and a shoulder lifts with its arm', () => {
  const rig = isolatedRig(...FULL_BODY);
  const joint = (key) => FULL_BODY.indexOf(key);
  for (const id of MODEL3D_RIG_ROUTINES) {
    const frames = span(8, 10, 0.0625).map((beat) => pose(rig, beat, { mode: id }));
    for (const key of ['shoulder_l', 'shoulder_r', 'neck', 'hand_l', 'hand_r', 'foot_l', 'foot_r']) {
      const most = Math.max(...frames.map((packed) => {
        const turn = ownEuler(packed, joint(key));
        return Math.max(Math.abs(turn.rx), Math.abs(turn.ry), Math.abs(turn.rz));
      }));
      assert.ok(most > 0.04, `${id}: ${key} takes part (${most})`);
    }
    // The shoulder follows its arm: higher when the arm is up than when it is down.
    const arm = frames.map((packed) => ownEuler(packed, joint('upper_arm_l')).rz);
    if (range(arm) > 0.5) {
      const shrug = frames.map((packed) => ownEuler(packed, joint('shoulder_l')).rz);
      assert.ok(shrug[arm.indexOf(Math.max(...arm))] > shrug[arm.indexOf(Math.min(...arm))] + 0.03, `${id}: the shoulder lifts with the arm`);
    }
  }
  // A kick's foot is pointed (Can-Can) or heel first (Jumpstyle), the standing foot flat or turned up.
  const canCan = pose(rig, 12 * 16 + 5, { mode: 'can_can_kick' });
  assert.ok(ownEuler(canCan, joint('foot_l')).rx > 0.3 && ownEuler(canCan, joint('foot_r')).rx < 0, 'can-can: pointed kick, standing foot');
  const jump = pose(rig, 5 * 16 + 5, { mode: 'jumpstyle' });
  assert.ok(ownEuler(jump, joint('foot_l')).rx < -0.15, 'jumpstyle: heel-first kick');
});

test('grace: the head keeps its eyes level and toward the audience while the torso twists and leans', () => {
  const { rig } = parseGlb(DANCER);
  const { joint } = dancerProbe(rig);
  // World yaw and roll of a joint from its packed skin matrix (the dancer's bind axes are aligned).
  const yaw = (packed, at) => Math.atan2(packed[at * 12 + 2], packed[at * 12 + 10]);
  const roll = (packed, at) => Math.atan2(packed[at * 12 + 4], packed[at * 12 + 5]);
  for (const id of ['fist_pump', 'muzz', 'side_kick_flare', 'charleston_twist', 'cossack_kick']) {
    const frames = span(0, 4, 0.0625).map((beat) => pose(rig, beat, { mode: id }));
    const chestYaw = range(frames.map((packed) => yaw(packed, joint('chest'))));
    const headYaw = range(frames.map((packed) => yaw(packed, joint('head'))));
    assert.ok(headYaw < 0.75 * chestYaw, `${id}: the head turns less than the chest (${headYaw} vs ${chestYaw})`);
  }
  const flare = span(0, 4, 0.0625).map((beat) => pose(rig, beat, { mode: 'side_kick_flare' }));
  const chestRoll = range(flare.map((packed) => roll(packed, joint('chest'))));
  const headRoll = range(flare.map((packed) => roll(packed, joint('head'))));
  assert.ok(chestRoll > 0.25 && chestRoll < 0.55 && headRoll < 0.3 * chestRoll, `side-kick: a level horizon over a poised lean (${headRoll} vs ${chestRoll})`);
});

test('grace: joint limits keep the torso, neck, head, shoulders, hands and feet in a dancer\'s range, even Wild on a drop', () => {
  const rig = isolatedRig(...FULL_BODY);
  const limits = {
    hips: [-0.45, 0.45, 0.8, 0.45], spine: [-0.4, 0.45, 0.55, 0.45], chest: [-0.4, 0.4, 0.6, 0.4], neck: [-0.4, 0.4, 0.5, 0.35],
    head: [-0.55, 0.65, 0.75, 0.4], shoulder: [-0.35, 0.35, 0.35, 0.45], upper_arm: [-2.2, 1.1, 1.2, 2.6], forearm: [-1.9, 0.35, 1, 1.75],
    hand: [-0.8, 0.8, 0.5, 0.7], thigh: [-2, 0.9, 0.8, 1.6], shin: [-0.15, 2.35, 0.5, 0.5], foot: [-0.75, 0.9, 0.55, 0.45],
  };
  const near = 1e-6;
  let stackMost = 0;
  for (const id of MODEL3D_RIG_ROUTINES) {
    for (const extra of [{}, { section: 'drop', dropGlow: 1 }, { buildAmount: 1 }]) {
      for (const beat of span(8, 10, 0.125)) {
        const packed = pose(rig, beat, { mode: id, energy: 'wild', vigor: 1.2, ...LOUD, ...extra });
        const turns = FULL_BODY.map((_, at) => ownEuler(packed, at));
        FULL_BODY.forEach((key, at) => {
          const [low, high, yMost, zMost] = limits[key.replace(/_(l|r)$/, '')];
          const { rx, ry, rz } = turns[at];
          const label = `${id} ${JSON.stringify(extra)} ${key} at ${beat}`;
          assert.ok(rx >= low - near && rx <= high + near && Math.abs(ry) <= yMost + near && Math.abs(rz) <= zMost + near, label);
        });
        // The spine, chest, neck and head together never fold past about 110 degrees.
        const stack = turns[1].rx + turns[2].rx + turns[3].rx + turns[4].rx;
        stackMost = Math.max(stackMost, Math.abs(stack));
      }
    }
  }
  assert.ok(stackMost <= 1.9 + near, `the torso and head stack (${stackMost})`);
});

test('grace: with dt the rig smooths jittery kicks and snares, a held hit still lands fast; without dt each call stands alone', () => {
  const beat = 52.0625; // Hands-Up Party: the kick drives the headbang
  const hits = (kick) => ({ beat: { kick, snare: kick, hat: 0.5 } });
  const { rig: fresh } = parseGlb(DANCER);
  const head = dancerProbe(fresh).joint('head');
  const quiet = pose(fresh, beat, hits(0));
  const loud = pose(fresh, beat, hits(1));
  const rawSwing = jointDiff(quiet, loud, head);
  assert.ok(rawSwing > 0.05, `the kick moves the head (${rawSwing})`);
  // 60 fps with the kick and snare flickering 0, 1, 0, 1: the head moves a fraction of that each frame.
  const smooth = parseGlb(DANCER).rig;
  let previous = pose(smooth, beat, { dt: 1 / 60, ...hits(0) });
  let most = 0;
  for (let frame = 1; frame <= 60; frame += 1) {
    const next = pose(smooth, beat, { dt: 1 / 60, ...hits(frame % 2) });
    most = Math.max(most, jointDiff(previous, next, head));
    previous = next;
  }
  assert.ok(most < 0.4 * rawSwing, `smoothed jitter ${most} against ${rawSwing}`);
  // Paused (dt 0, as the renderer's other copies): the smoothed values hold.
  assert.deepEqual(pose(smooth, beat, { dt: 0, ...hits(0) }), pose(smooth, beat, { dt: 0, ...hits(1) }));
  // A real hit lands quickly (attack about 35 ms): most of the way within 0.1 s.
  const hit = parseGlb(DANCER).rig;
  for (let frame = 0; frame < 3; frame += 1) pose(hit, beat, { dt: 1 / 60, ...hits(0) });
  let held = null;
  for (let frame = 0; frame < 6; frame += 1) held = pose(hit, beat, { dt: 1 / 60, ...hits(1) });
  assert.ok(jointDiff(held, loud, head) < 0.12 * rawSwing, 'the hit lands');
  // Without dt, every call is its own inputs alone, whatever came before.
  assert.deepEqual(pose(smooth, beat, hits(1)), loud);
  assert.deepEqual(pose(smooth, beat, hits(0)), quiet);
});

test('grace: a kick holds its top, the hips settle over the standing leg, and a drop punctuates the dance instead of replacing it', () => {
  const { rig } = parseGlb(DANCER);
  const { probe, rest } = dancerProbe(rig);
  const localEuler = (packed, key) => {
    const bone = rig.bones.find((entry) => entry.key === key);
    const a = rig.bones[bone.parent].joint * 12;
    const b = bone.joint * 12;
    const relative = (row, col) => packed[a + row] * packed[b + col] + packed[a + 4 + row] * packed[b + 4 + col] + packed[a + 8 + row] * packed[b + 8 + col];
    return { rx: Math.atan2(-relative(1, 2), relative(2, 2)) };
  };
  const mode = 'can_can_kick';
  const start = 12 * 16;
  // Held near the top longer than a plain sine (above 90 % for 14 % of its cycle).
  const thigh = span(start + 4, start + 6, 1 / 64).map((beat) => localEuler(pose(rig, beat, { mode }), 'thigh_l').rx);
  const top = Math.min(...thigh);
  const held = thigh.filter((value) => value < 0.9 * top).length / thigh.length;
  assert.ok(top < -1.2 && held > 0.18, `the kick holds its top (${held} of the cycle)`);
  // Weight over the standing leg, its knee soft.
  const leftKick = pose(rig, start + 5, { mode });
  const rightKick = pose(rig, start + 7, { mode });
  assert.ok(probe(leftKick).hips[0] < rest.hips[0] - 0.02 && probe(rightKick).hips[0] > rest.hips[0] + 0.02, 'hips over the standing leg');
  assert.ok(localEuler(leftKick, 'shin_r').rx > 0.3 && localEuler(rightKick, 'shin_l').rx > 0.3, 'the standing knee softens');
  // The drop: the high kick is still the dance, with the drop's lift and punch on top.
  const dropped = pose(rig, start + 5, { mode, section: 'drop', dropGlow: 1 });
  assert.ok(localEuler(dropped, 'thigh_l').rx < -0.95, 'the kick survives the drop');
  assert.ok(maxDiff(dropped, leftKick) > 0.1, 'the drop shows');
  const built = pose(rig, start + 5, { mode, buildAmount: 1 });
  assert.ok(localEuler(built, 'thigh_l').rx < -0.8, 'the kick survives the build');
});

test('legs and hips: every routine bends its knees, shifts its weight from leg to leg and moves its hips (no legs glued to the floor)', () => {
  const rig = isolatedRig(...FULL_BODY);
  const joint = (key) => FULL_BODY.indexOf(key);
  // The angle between a bone's turns in two frames (the 3x3 parts of the packed skin matrices).
  const between = (a, b, at) => {
    let trace = 0;
    for (let i = 0; i < 3; i += 1) for (let k = 0; k < 3; k += 1) trace += a[at * 12 + k * 4 + i] * b[at * 12 + k * 4 + i];
    return Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2)));
  };
  const hips = joint('hips');
  for (const id of MODEL3D_RIG_ROUTINES) {
    // Four beats of steady music at Normal.
    const frames = span(8, 12, 1 / 16).map((beat) => pose(rig, beat, { mode: id }));
    for (const s of ['l', 'r']) {
      const thigh = joint(`thigh_${s}`);
      let travel = 0;
      for (let a = 0; a < frames.length; a += 1) {
        for (let b = a + 1; b < frames.length; b += 1) travel = Math.max(travel, between(frames[a], frames[b], thigh));
      }
      const shin = range(frames.map((packed) => ownEuler(packed, joint(`shin_${s}`)).rx));
      const foot = range(frames.map((packed) => ownEuler(packed, joint(`foot_${s}`)).rx));
      assert.ok(travel >= 0.3, `${id}: the ${s} thigh swings (${travel.toFixed(2)} rad)`);
      assert.ok(shin >= 0.35, `${id}: the ${s} knee bends and straightens (${shin.toFixed(2)} rad)`);
      assert.ok(foot >= 0.1, `${id}: the ${s} ankle flexes (${foot.toFixed(2)} rad)`);
    }
    // The legs take turns (or mirror a side-kick), never moving as one stiff pair.
    const turns = Math.max(...frames.map((packed) => {
      const l = ownEuler(packed, joint('thigh_l'));
      const r = ownEuler(packed, joint('thigh_r'));
      return Math.max(Math.abs(l.rx - r.rx), Math.abs(l.rz + r.rz));
    }));
    assert.ok(turns >= 0.25, `${id}: left and right legs take turns (${turns.toFixed(2)} rad)`);
    // The hips shift across and turn or tilt with the weight.
    const lateral = range(frames.map((packed) => packed[hips * 12 + 3]));
    const hipTurns = frames.map((packed) => ownEuler(packed, hips));
    const sway = range(hipTurns.map((turn) => turn.ry)) + range(hipTurns.map((turn) => turn.rz));
    assert.ok(lateral >= 0.05, `${id}: the hips shift side to side (${lateral.toFixed(3)} radii)`);
    assert.ok(sway >= 0.3, `${id}: the hips twist and tilt (${sway.toFixed(2)} rad)`);
  }
});

/* ---------------- On the floor, clean silhouettes, unhurried limbs ---------------- */

/** A stick dancer with real proportions (about 1.9 radii tall, feet at y 0),
 *  one per namespace in `prefixes` ('' alone: no root), all hanging from a
 *  shared root when there are several (then without shoulders, neck and
 *  hands, to fit 32 bones). Rest rotations are the identity, so each
 *  bone's bind world position is the sum of its translations. */
function stickRig(prefixes = ['']) {
  const parts = [
    ['hips', null, [0, 0.95, 0]], ['spine', 'hips', [0, 0.15, 0]], ['chest', 'spine', [0, 0.2, 0]], ['neck', 'chest', [0, 0.22, 0]],
    ['head', 'neck', [0, 0.1, 0]], ['shoulder_l', 'chest', [0.06, 0.18, 0]], ['upper_arm_l', 'shoulder_l', [0.12, 0, 0]],
    ['forearm_l', 'upper_arm_l', [0, -0.3, 0]], ['hand_l', 'forearm_l', [0, -0.26, 0]], ['shoulder_r', 'chest', [-0.06, 0.18, 0]],
    ['upper_arm_r', 'shoulder_r', [-0.12, 0, 0]], ['forearm_r', 'upper_arm_r', [0, -0.3, 0]], ['hand_r', 'forearm_r', [0, -0.26, 0]],
    ['thigh_l', 'hips', [0.1, -0.05, 0]], ['shin_l', 'thigh_l', [0, -0.45, 0]], ['foot_l', 'shin_l', [0, -0.45, 0]],
    ['thigh_r', 'hips', [-0.1, -0.05, 0]], ['shin_r', 'thigh_r', [0, -0.45, 0]], ['foot_r', 'shin_r', [0, -0.45, 0]],
  ];
  const shared = prefixes.length > 1;
  const used = shared
    ? parts.filter(([part]) => !/^(shoulder|hand|neck)/.test(part)).map(([part, parent, t]) => (/^upper_arm/.test(part) ? [part, 'chest', [t[0] * 1.5, 0.18, 0]] : (part === 'head' ? [part, 'chest', [0, 0.32, 0]] : [part, parent, t])))
    : parts;
  const bones = [];
  const at = [];
  if (shared) { bones.push({ name: 'root', key: 'root', joint: 0, parent: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }); at.push([0, 0, 0]); }
  prefixes.forEach((prefix, performer) => {
    const index = {};
    for (const [part, parent, t] of used) {
      const from = parent ? index[parent] : (shared ? 0 : -1);
      const offset = parent ? t : [t[0] + (performer - (prefixes.length - 1) / 2) * 0.7, t[1], t[2]];
      const base = from >= 0 ? at[from] : [0, 0, 0];
      index[part] = bones.length;
      at.push([base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]]);
      bones.push({ name: prefix + part, key: rigBoneKey(prefix + part), joint: bones.length, parent: from, t: offset, r: [0, 0, 0, 1], s: [1, 1, 1] });
    }
  });
  const ibm = new Float64Array(bones.length * 16);
  bones.forEach((_, i) => {
    for (let axis = 0; axis < 4; axis += 1) ibm[i * 16 + axis * 5] = 1;
    ibm[i * 16 + 12] = -at[i][0]; ibm[i * 16 + 13] = -at[i][1]; ibm[i * 16 + 14] = -at[i][2];
  });
  return { bones, ibm, at };
}

/** Where named joints of `rig` are in a packed pose (bind position moved by
 *  the joint's skin matrix). `ends` adds the end of a bone with no child: a
 *  point as far on as the bone is long (the dancer's wrists and ankles). */
function jointsOf(rig) {
  const worlds = restWorlds(rig);
  const named = (name) => rig.bones.findIndex((bone) => bone.name === name);
  const bind = (i) => [worlds[i][12], worlds[i][13], worlds[i][14]];
  const points = {};
  const add = (label, name, endOf) => {
    const i = named(name);
    if (i < 0) return;
    let p = bind(i);
    if (endOf) {
      const from = bind(named(endOf));
      p = [2 * p[0] - from[0], 2 * p[1] - from[1], 2 * p[2] - from[2]];
    }
    points[label] = { joint: rig.bones[i].joint, p };
  };
  return (prefix = '') => {
    for (const s of ['l', 'r']) {
      add(`shoulder_${s}`, `${prefix}upper_arm_${s}`); add(`elbow_${s}`, `${prefix}forearm_${s}`); add(`hip_${s}`, `${prefix}thigh_${s}`); add(`knee_${s}`, `${prefix}shin_${s}`);
      if (named(`${prefix}hand_${s}`) >= 0) add(`wrist_${s}`, `${prefix}hand_${s}`); else add(`wrist_${s}`, `${prefix}forearm_${s}`, `${prefix}upper_arm_${s}`);
      if (named(`${prefix}foot_${s}`) >= 0) add(`ankle_${s}`, `${prefix}foot_${s}`); else add(`ankle_${s}`, `${prefix}shin_${s}`, `${prefix}thigh_${s}`);
    }
    add('hips', `${prefix}hips`); add('head', `${prefix}head`); add('neck', named(`${prefix}neck`) >= 0 ? `${prefix}neck` : `${prefix}chest`);
    const bindOf = Object.fromEntries(Object.entries(points).map(([label, { p }]) => [label, p]));
    const at = (packed) => Object.fromEntries(Object.entries(points).map(([label, { joint, p }]) => [label, movePoint(packed, joint, p)]));
    return { bindOf, at, floor: Math.min(bindOf.ankle_l[1], bindOf.ankle_r[1]) };
  };
}

/** A song's frames (dt given, as the renderer does): a kick on each beat, a snare on two and four. */
function danceFrames(rig, mode, beats = 16, step = 1 / 32) {
  for (let beat = 0; beat < 4; beat += step) evaluateRig(rig, { mode, beats: beat, dt: step / 2, ...MUSIC }); // settle the envelopes
  const frames = [];
  for (let beat = 0; beat <= beats + 1e-9; beat += step) {
    const kick = Math.exp(-(beat % 1) * 6);
    frames.push({ beat, packed: Float32Array.from(evaluateRig(rig, {
      mode, energy: 'normal', beats: beat, time: beat / 2, dt: step / 2, audio: MUSIC.audio,
      beat: { kick, snare: 0.4 * Math.exp(-((beat + 1) % 2) * 6), hat: 0.4 }, thump: 0.3 * kick,
    })) });
  }
  return frames;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The horizontal side axis (toward the left at +X) and forward axis from two joints. */
function sideAxes(left, right) {
  const x = left[0] - right[0]; const z = left[2] - right[2];
  const n = Math.sqrt(x * x + z * z) || 1;
  return { side: [x / n, 0, z / n], forward: [-z / n, 0, x / n] };
}

test('floor: in every routine the standing foot stays on the floor; only Jumpstyle hops (at most 0.18), and no bone stretches', () => {
  const crew = stickRig(['g1:', 'g2:']);
  const rigs = [['stick', stickRig(), ['']], ['dancer', parseGlb(DANCER).rig, ['']], ['duo', crew, ['g1:', 'g2:']]];
  for (const [label, rig, prefixes] of rigs) {
    const joints = jointsOf(rig);
    for (const mode of MODEL3D_RIG_ROUTINES) {
      const frames = danceFrames(rig, mode, 8, 1 / 16);
      for (const prefix of prefixes) {
        const { bindOf, at, floor } = joints(prefix);
        const thigh = len(sub(bindOf.hip_l, bindOf.knee_l));
        const upper = len(sub(bindOf.shoulder_l, bindOf.elbow_l));
        let low = Infinity; let high = -Infinity; let stretch = 0;
        for (const { packed } of frames) {
          const p = at(packed);
          const y = Math.min(p.ankle_l[1], p.ankle_r[1]) - floor;
          low = Math.min(low, y); high = Math.max(high, y);
          stretch = Math.max(stretch, Math.abs(len(sub(p.hip_l, p.knee_l)) - thigh), Math.abs(len(sub(p.shoulder_l, p.elbow_l)) - upper));
        }
        // A companion dances another routine (the pool offset), which may be Jumpstyle.
        const hops = MODEL3D_RIG_ROUTINES[(MODEL3D_RIG_ROUTINES.indexOf(mode) + (prefix === 'g2:' ? 3 : 0)) % 16] === 'jumpstyle';
        const where = `${label} ${prefix}${mode} [${low.toFixed(3)}..${high.toFixed(3)}]`;
        assert.ok(low >= -0.02 && high <= (hops ? 0.18 : 0.02), where);
        if (hops) assert.ok(high > 0.06, `${where}: a real hop`);
        assert.ok(stretch < 1e-4, `${where}: bones keep their lengths (${stretch})`);
      }
    }
  }
  // The shared root of a duo stays where it is; static and the baked clip are left alone.
  const still = Float32Array.from(evaluateRig(crew, { mode: 'fist_pump', beats: 3, ...MUSIC }));
  assert.ok(Math.abs(still[3]) + Math.abs(still[7]) + Math.abs(still[11]) < 1e-9, 'the root does not move');
  const { rig } = parseGlb(DANCER);
  assert.deepEqual(Float32Array.from(evaluateRig(rig, { mode: 'static', beats: 3 })), Float32Array.from(evaluateRig(null)));
});

test('floor regressions: unprefixed children follow their performer, ungrounded companions and skulls stay put, high performer IDs and transitions are clean', () => {
  const withAttachment = (base, specs) => {
    const bones = base.bones.map((b) => ({ ...b, t: [...b.t], r: [...b.r], s: [...b.s] }));
    const at = base.at.map((p) => [...p]);
    for (const [name, parentName, t] of specs) {
      const parent = bones.findIndex((b) => b.name === parentName);
      const from = parent >= 0 ? at[parent] : [0, 0, 0];
      const pos = [from[0] + t[0], from[1] + t[1], from[2] + t[2]];
      bones.push({ name, key: rigBoneKey(name), joint: bones.length, parent, t, r: [0, 0, 0, 1], s: [1, 1, 1] });
      at.push(pos);
    }
    const ibm = new Float64Array(bones.length * 16);
    bones.forEach((_, i) => {
      for (let axis = 0; axis < 4; axis += 1) ibm[i * 16 + axis * 5] = 1;
      ibm[i * 16 + 12] = -at[i][0]; ibm[i * 16 + 13] = -at[i][1]; ibm[i * 16 + 14] = -at[i][2];
    });
    return { bones, ibm, at };
  };

  // Duo where g2 owns unprefixed semantic children (tail_1 on g2:hips, tentacle_1_1 and antenna_l on g2:head):
  // when g1 hops in Jumpstyle and g2 does not, every child stays rigidly attached to its parent on g2.
  const duoExtra = withAttachment(stickRig(['g1:', 'g2:']), [
    ['tail_1', 'g2:hips', [0, -0.05, -0.15]],
    ['tentacle_1_1', 'g2:head', [0, 0.05, -0.12]],
    ['antenna_l', 'g2:head', [0.06, 0.12, 0]],
  ]);
  for (const beat of [0.5, 1.5, 2.5, 5.5]) {
    const packed = evaluateRig(duoExtra, { mode: 'jumpstyle', energy: 'wild', beats: beat, ...MUSIC });
    for (const childName of ['tail_1', 'tentacle_1_1', 'antenna_l']) {
      const ci = duoExtra.bones.findIndex((b) => b.name === childName);
      const pi = duoExtra.bones[ci].parent;
      const restLen = len(sub(duoExtra.at[ci], duoExtra.at[pi]));
      const posedLen = len(sub(movePoint(packed, ci, duoExtra.at[ci]), movePoint(packed, pi, duoExtra.at[pi])));
      assert.ok(Math.abs(posedLen - restLen) < 1e-4, `${childName} stays attached to ${duoExtra.bones[pi].name} at beat ${beat}`);
    }
  }

  // Mixed duo: g1 is a grounded humanoid, g2 is an ungrounded floating skull with an unprefixed jaw child.
  const g1Only = stickRig(['g1:', 'g2:']);
  const mixedBase = {
    bones: g1Only.bones.filter((b) => b.name === 'root' || b.name.startsWith('g1:')),
    at: g1Only.at.filter((_, i) => g1Only.bones[i].name === 'root' || g1Only.bones[i].name.startsWith('g1:')),
  };
  const mixed = withAttachment(mixedBase, [
    ['g2:head', 'root', [0.7, 1.2, 0]],
    ['g2:wing_inner_l', 'g2:head', [0.15, 0, 0]],
    ['jaw', 'g2:head', [0, -0.1, 0.08]],
  ]);
  for (const beat of [0.5, 1.5, 2.5]) {
    const packed = evaluateRig(mixed, { mode: 'jumpstyle', energy: 'wild', beats: beat, ...MUSIC });
    const headIdx = mixed.bones.findIndex((b) => b.name === 'g2:head');
    const jawIdx = mixed.bones.findIndex((b) => b.name === 'jaw');
    const headY = movePoint(packed, headIdx, mixed.at[headIdx])[1];
    assert.ok(Math.abs(headY - mixed.at[headIdx][1]) < 1e-5, 'ungrounded g2:head is not shifted by floor grounding');
    const jawDist = len(sub(movePoint(packed, jawIdx, mixed.at[jawIdx]), movePoint(packed, headIdx, mixed.at[headIdx])));
    const restJaw = len(sub(mixed.at[jawIdx], mixed.at[headIdx]));
    assert.ok(Math.abs(jawDist - restJaw) < 1e-4, 'unprefixed jaw stays attached to ungrounded g2:head');
  }

  // Winged skull (no limbs) is never shifted vertically by the floor pass.
  const skull = parseGlb(SKULL).rig;
  const skullWorlds = restWorlds(skull);
  const skullHead = skull.bones.findIndex((b) => b.key === 'head');
  const skullBind = [skullWorlds[skullHead][12], skullWorlds[skullHead][13], skullWorlds[skullHead][14]];
  for (const mode of ['live', 'jumpstyle', 'cossack_kick']) {
    const packed = evaluateRig(skull, { mode, energy: 'wild', beats: 2.5, section: 'drop', dropGlow: 1, ...MUSIC });
    assert.ok(packed.every(Number.isFinite), `skull ${mode}: finite`);
    assert.ok(Math.abs(movePoint(packed, skull.bones[skullHead].joint, skullBind)[1] - skullBind[1]) < 1e-5, `skull ${mode}: no floor shift`);
  }

  // High performer prefix (g10:) grounds cleanly under a shared root with zero OOB or NaN.
  const soloTen = stickRig(['g10:', 'g11:']);
  const tenPacked = evaluateRig(soloTen, { mode: 'cossack_kick', energy: 'wild', beats: 1, ...MUSIC });
  assert.ok(tenPacked.every(Number.isFinite), 'g10:/g11: finite');
  assert.ok(Math.abs(tenPacked[3]) + Math.abs(tenPacked[7]) + Math.abs(tenPacked[11]) < 1e-9, 'g10:/g11: shared root fixed');

  // Smooth vertical transitions across Jumpstyle phrase crossfades and drop section toggles (no vertical pop).
  const dancer = parseGlb(DANCER).rig;
  const { at: dancerAt } = jointsOf(dancer)('');
  let prevY = null;
  let maxStep = 0;
  for (let frame = 0; frame <= 60 * 10; frame += 1) {
    const dt = 1 / 60;
    const beat = 77.5 + frame * dt * 2; // crosses into (78.5..80) and out of (94.5..96) Jumpstyle
    const inDrop = frame >= 240 && frame < 360;
    const packed = evaluateRig(dancer, {
      mode: 'live', energy: 'wild', beats: beat, time: beat / 2, dt, ...MUSIC,
      section: inDrop ? 'drop' : '', dropGlow: inDrop ? 1 : 0,
    });
    const y = dancerAt(packed).hips[1];
    if (prevY !== null) maxStep = Math.max(maxStep, Math.abs(y - prevY));
    prevY = y;
  }
  assert.ok(maxStep < 0.04, `smooth Jumpstyle/drop vertical transitions (max step ${maxStep.toFixed(4)})`);
});

test('silhouettes: the floss arms pass in front of or behind the body, the Charleston legs never cross, raised hands stay in front', () => {
  for (const [label, rig] of [['stick', stickRig()], ['dancer', parseGlb(DANCER).rig]]) {
    const { bindOf, at } = jointsOf(rig)('');
    const halfShoulder = len(sub(bindOf.shoulder_l, bindOf.shoulder_r)) / 2;
    const arm = len(sub(bindOf.shoulder_l, bindOf.wrist_l));
    for (const mode of MODEL3D_RIG_ROUTINES) {
      let clips = 0; let crossed = 0; let behind = 0;
      for (const { packed } of danceFrames(rig, mode, 16, 1 / 4)) {
        const p = at(packed);
        const torso = sub(p.neck, p.hips);
        const { side, forward } = sideAxes(p.shoulder_l, p.shoulder_r);
        const mid = [(p.shoulder_l[0] + p.shoulder_r[0]) / 2, (p.shoulder_l[1] + p.shoulder_r[1]) / 2, (p.shoulder_l[2] + p.shoulder_r[2]) / 2];
        for (const s of ['l', 'r']) {
          // The forearm against the torso: an elliptic cylinder about as wide as the shoulders.
          for (const k of [0.5, 0.75, 1]) {
            const q = sub(p[`elbow_${s}`], sub(p[`elbow_${s}`], p[`wrist_${s}`]).map((v) => v * k));
            const rel = sub(q, p.hips);
            const t = dot(rel, torso) / dot(torso, torso);
            if (t < -0.1 || t > 0.95) continue;
            const c = sub(rel, torso.map((v) => v * t));
            const x = dot(c, side) / (0.95 * halfShoulder); const z = dot(c, forward) / (0.8 * halfShoulder);
            if (x * x + z * z < 1) clips += 1;
          }
          const handZ = dot(sub(p[`wrist_${s}`], mid), forward);
          if (p[`wrist_${s}`][1] - mid[1] > -0.5 * arm && handZ < -0.25 * arm) behind += 1;
        }
        const hipSide = sideAxes(p.hip_l, p.hip_r).side;
        if (dot(sub(p.knee_l, p.knee_r), hipSide) < 0 || dot(sub(p.ankle_l, p.ankle_r), hipSide) < 0) crossed += 1;
      }
      assert.deepEqual([clips, crossed, behind], [0, 0, 0], `${label} ${mode}: torso clips, crossed legs, raised hands way back`);
    }
    // The Can-Can's high V and the robot's goalpost: the raised hands a little in front of the shoulders.
    for (const mode of ['can_can_kick', 'robot_pop']) {
      let most = Infinity;
      for (const { packed } of danceFrames(rig, mode, 8, 1 / 8)) {
        const p = at(packed);
        const { forward } = sideAxes(p.shoulder_l, p.shoulder_r);
        for (const s of ['l', 'r']) {
          if (p[`wrist_${s}`][1] > p[`shoulder_${s}`][1]) most = Math.min(most, dot(sub(p[`wrist_${s}`], p[`shoulder_${s}`]), forward) / arm);
        }
      }
      assert.ok(most >= -0.05, `${label} ${mode}: raised hands in front (${most})`);
    }
    // The side-kick leans with poise: the head within about a quarter of a radius of the hips.
    let lean = 0;
    for (const { packed } of danceFrames(rig, 'side_kick_flare', 8, 1 / 8)) {
      const p = at(packed);
      lean = Math.max(lean, Math.abs(dot(sub(p.head, p.hips), sideAxes(p.hip_l, p.hip_r).side)));
    }
    assert.ok(lean <= 0.24, `${label} side-kick: poised (${lean})`);
  }
});

test('tempo: no routine moves a hand, foot, elbow, knee or the head faster than 2.5 radii a beat (the baked clip: about 1.1)', () => {
  for (const [label, rig] of [['stick', stickRig()], ['dancer', parseGlb(DANCER).rig]]) {
    const { at } = jointsOf(rig)('');
    for (const mode of MODEL3D_RIG_ROUTINES) {
      let most = 0;
      let previous = null;
      for (const { packed } of danceFrames(rig, mode, 16, 1 / 32)) {
        const p = at(packed);
        if (previous) for (const key of Object.keys(p)) most = Math.max(most, len(sub(p[key], previous[key])) * 32);
        previous = p;
      }
      assert.ok(most <= 2.5, `${label} ${mode}: ${most.toFixed(2)} radii a beat`);
      if (['can_can_kick', 'charleston_twist', 'side_kick_flare', 'melbourne_shuffle', 'floss', 'headbang_thrash'].includes(mode)) {
        assert.ok(most > 0.6, `${label} ${mode}: still a dance (${most.toFixed(2)})`);
      }
    }
  }
  // The big kicks take four beats for left and right: the left leg kicks once in beats 0 to 2, never in 2 to 4.
  const { rig } = parseGlb(DANCER);
  const thighLeft = (beat) => {
    const packed = pose(rig, beat, { mode: 'can_can_kick' });
    const joint = rig.bones.find((bone) => bone.key === 'thigh_l').joint;
    return Math.atan2(-packed[joint * 12 + 6], packed[joint * 12 + 10]);
  };
  assert.ok(thighLeft(1) < -1 && thighLeft(3) > -0.3 && thighLeft(5) < -1, 'one kick a side every two beats');
});


test('renderer: a dancing skinned model keeps its limbs solid (no morph, no squash); static and unskinned forms morph in full', () => {
  const run = (mesh, rigMode, dance = 'turntable') => {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(800, 450);
    renderer.setMesh(mesh);
    let squash = 0; // the most any copy's sx, sy, sz differ over a second
    for (let i = 0; i < 30; i += 1) {
      renderer.draw(frame(1 + i / 30), { dance, morph: 'twist', rigMode });
      for (const inst of renderer.last.transforms) squash = Math.max(squash, Math.abs(inst.sy - inst.sx), Math.abs(inst.sz - inst.sx));
    }
    const out = { scale: renderer.last.morphScale, uniform: gl.uniforms.get('u_morph_scale'), vertex: gl.sources.find((entry) => entry.type === gl.VERTEX_SHADER).source, squash };
    renderer.destroy();
    return out;
  };
  assert.equal(MODEL3D_SKIN_MORPH_SCALE, 0);
  for (const rigMode of ['live', 'hardstyle', 'floss', 'clip', 'blend']) {
    const dancing = run(parseGlb(DANCER), rigMode);
    assert.equal(dancing.scale, MODEL3D_SKIN_MORPH_SCALE, rigMode);
    assert.deepEqual(dancing.uniform, [MODEL3D_SKIN_MORPH_SCALE], rigMode);
  }
  const still = run(parseGlb(DANCER), 'static');
  assert.deepEqual([still.scale, ...still.uniform], [1, 1], 'a static rig morphs in full');
  // Bounce Stage squashes on the kick: never a dancer, still a static model or a form.
  for (const rigMode of ['live', 'can_can_kick', 'clip']) assert.equal(run(parseGlb(DANCER), rigMode, 'bounce_stage').squash, 0, rigMode + ': uniform scale');
  assert.ok(run(parseGlb(DANCER), 'static', 'bounce_stage').squash > 0.01, 'a static rig still squashes');
  assert.ok(run(buildBuiltinMesh('builtin:torus_knot'), 'live', 'bounce_stage').squash > 0.01, 'a form still squashes');
  const form = run(buildBuiltinMesh('builtin:torus_knot'), 'live');
  assert.deepEqual([form.scale, ...form.uniform], [1, 1], 'an unskinned form morphs in full');
  assert.match(form.vertex, /uniform float u_morph_scale;/);
  assert.match(form.vertex, /vec3 d = \(q - p\) \* u_morph_scale;/);
  assert.match(form.vertex, /vec3 p = displaced\(rest\);/, 'skinned before the morph');
});

/* ---------------- Any model: faces, machines, props and creatures ---------------- */

const SKULL_PARTS = Object.freeze([
  'head', 'jaw', 'eye_l', 'eye_r', 'eyelid_top_l', 'eyelid_bot_l', 'eyelid_top_r', 'eyelid_bot_r',
  'brow_l', 'brow_r', 'tongue_1', 'tongue_2', 'horn_l', 'horn_r',
]);
const MACHINE_PARTS = Object.freeze([
  'gear_1', 'gear_2', 'wheel_l', 'rotor_1', 'speaker_1', 'orb_1', 'piston_1', 'flame_1_1', 'flame_1_2', 'claw_l', 'claw_r', 'leg_1_l', 'leg_2_r',
]);
const T_MAX = MODEL3D_RIG_MAX_TURN;
/** Each part's live range (x least and most, then the most either way about y and about z). */
const PART_LIMITS = Object.freeze({
  head: [-0.55, 0.65, 0.75, 0.4], jaw: [-T_MAX, 1.1, T_MAX, T_MAX], eye: [-0.45, 0.45, 0.55, 0.25], eyelid: [-0.65, 0.85, 0.15, 0.25],
  brow: [-0.35, 0.35, 0.25, 0.45], ear: [-0.6, 0.6, 0.5, 0.7], tongue: [-0.9, 0.9, 0.7, 0.5], floater: [-0.6, 0.6, T_MAX, 0.6],
  speaker: [-0.3, 0.3, 0.3, 0.3], piston: [-T_MAX, T_MAX, T_MAX, T_MAX], flow: [-1.2, 1.2, 0.8, 1], claw: [-0.7, 0.7, 0.9, 0.9],
  crawler: [-0.8, 0.8, 0.7, 0.9],
});
const SECTIONS = Object.freeze([['normal', {}], ['build', { buildAmount: 1 }], ['drop', { section: 'drop' }], ['breakdown', { section: 'breakdown' }]]);
/** A song's music at `beat`: a kick on each beat, a snare on two and four. */
function songAt(beat) {
  const kick = Math.exp(-(beat % 1) * 6);
  return { audio: MUSIC.audio, beat: { kick, snare: 0.4 * Math.exp(-((beat + 1) % 2) * 6), hat: 0.4 }, thump: 0.3 * kick };
}
/** 60 frames a second at 120 BPM with dt (as the renderer calls it), from the rig's first frame. */
function songFrames(rig, extra = {}, seconds = 8) {
  const frames = [];
  for (let frame = 0; frame <= seconds * 60; frame += 1) {
    const beat = frame / 30;
    frames.push(Float32Array.from(evaluateRig(rig, {
      mode: 'live', energy: 'normal', beats: beat, time: frame / 60, dt: 1 / 60, ...songAt(beat), ...extra,
    })));
  }
  return frames;
}
/** Every bone of `keys` held within its part's range in `packed` (a rig of isolated bones). */
function assertPartLimits(packed, keys, label) {
  const near = 1e-5;
  keys.forEach((key, joint) => {
    const limits = PART_LIMITS[rigBonePart(key).part];
    if (!limits) return;
    const [low, high, yMost, zMost] = limits;
    const { rx, ry, rz } = ownEuler(packed, joint);
    const where = `${label} ${key} (${rx.toFixed(3)}, ${ry.toFixed(3)}, ${rz.toFixed(3)})`;
    assert.ok(rx >= low - near && rx <= high + near && Math.abs(ry) <= yMost + near && Math.abs(rz) <= zMost + near, where);
    const shift = Math.max(Math.abs(packed[joint * 12 + 3]), Math.abs(packed[joint * 12 + 7]), Math.abs(packed[joint * 12 + 11]));
    assert.ok(shift <= MODEL3D_RIG_MAX_SHIFT + near, `${where}: shift ${shift}`);
  });
}

test('any model: bone names for faces, machines, props and creatures, with the side in front or behind and performer prefixes', () => {
  const expected = {
    eye_l: ['eye', 1], left_eye: ['eye', 1], 'Right.Eye': ['eye', -1], LeftEye: ['eye', 1], 'mixamorig:RightEye': ['eye', -1],
    eyeball_r: ['eye', -1], pupil_l: ['eye', 1], iris_r: ['eye', -1], 'g1:eye_l': ['eye', 1],
    eyelid: ['eyelid', 1], eyelid_l: ['eyelid', 1], right_eyelid: ['eyelid', -1], 'mixamorig:eyelid_r': ['eyelid', -1],
    eyelid_top_l: ['eyelid', 1], eyelid_bot_r: ['eyelid', -1], eye_lid_l: ['eyelid', 1], lower_lid_r: ['eyelid', -1],
    LeftLowerLid: ['eyelid', 1], brow_l: ['brow', 1], eyebrow_r: ['brow', -1], eye_brow_l: ['brow', 1],
    ear: ['ear', 1], ears: ['ear', 1], ear_l: ['ear', 1], horn_r: ['ear', -1], right_horn: ['ear', -1],
    tongue_1: ['tongue', 1], gear_1: ['spinner', 1], cog_2: ['spinner', 1], disc_1: ['spinner', 1], blade_1: ['spinner', 1],
    spinner_1: ['spinner', 1], vinyl: ['spinner', 1], turntable: ['spinner', 1], propeller_r: ['spinner', -1],
    wheel_l: ['wheel', 1], rotor_1: ['rotor', 1],
    orb: ['floater', 1], orb_1: ['floater', 1], crystal_2: ['floater', 1], gem_1: ['floater', 1], rune_1: ['floater', 1],
    shard_1: ['floater', 1], floater_1: ['floater', 1], hover_1: ['floater', 1],
    speaker_l: ['speaker', 1], woofer: ['speaker', 1], subwoofer: ['speaker', 1], sub_woofer: ['speaker', 1],
    sub: ['speaker', 1], sub_1: ['speaker', 1], sub_l: ['speaker', 1], cone_l: ['speaker', 1],
    flame_1_2: ['flow', 1], fire_1: ['flow', 1], hair_1_2: ['flow', 1], ribbon_2_3: ['flow', 1], cape_1: ['flow', 1],
    cloth_1: ['flow', 1], strand_1: ['flow', 1], chain_1: ['flow', 1], banner_1: ['flow', 1],
    claw_l: ['claw', 1], left_claw: ['claw', 1], pincer_r: ['claw', -1], mandible_l: ['claw', 1],
    spider_leg_1_l: ['crawler', 1], bug_leg_2_r: ['crawler', -1], insect_leg_1_l: ['crawler', 1], crawler_1: ['crawler', 1],
    leg_1_l: ['crawler', 1], leg_2_r: ['crawler', -1], mech_leg_3_r: ['crawler', -1],
    'g2:jaw': ['jaw', 1], 'skull_1:jaw': ['jaw', 1], left_wing: ['wing_inner', 1], RightWing: ['wing_inner', -1], right_jaw: ['jaw', -1],
    left_upper_arm: ['upper_arm', 1], right_forearm: ['forearm', -1], upper_leg_l: ['thigh', 1], lower_leg_r: ['shin', -1],
    tentacle_1_2: ['tail', 1], ring_1: ['ring', 1],
  };
  for (const [name, [part, side]] of Object.entries(expected)) {
    assert.ok(isLiveBone(name), name);
    const found = rigBonePart(name);
    assert.deepEqual([found.part, found.side], [part, side], name);
  }
  assert.equal(rigBonePart('g2:jaw').performer, 1);
  assert.equal(rigBonePart('g1:eye_l').performer, 0);
  for (const name of ['eyelid_bot_r', 'eyelid_bottom_l', 'eyelid_lower_l', 'lower_eyelid_l', 'lower_lid_r', 'LeftLowerLid']) assert.equal(rigBonePart(name).lower, true, name);
  for (const name of ['eyelid_top_l', 'eyelid_l', 'upper_eyelid_r', 'eye_l']) assert.equal(rigBonePart(name).lower, false, name);
  // Real-world false-positive collision guards & Mixamo glued limbs must stay untouched.
  for (const name of [
    'root', 'p2_root', 'left_root', 'leg', 'leg_l', 'legacy',
    'LeftArm', 'RightLeg', 'mixamorig:LeftArm', 'mixamorig:RightLeg', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', 'mixamorig:RightFoot',
    'earring', 'earrings', 'earth', 'left_earring', 'LeftEarring',
    'subroot', 'sub_root', 'submesh', 'sub_mesh', 'subdivision', 'sub_emitter', 'sub_part',
    'orbit', 'orbital', 'orbiter', 'LeftOrbit', 'lidar', 'upper_lidar',
    'firearm', 'fireplace', 'firework', 'flamethrower', 'conehead', 'brown', 'brown_coat',
    'disco', 'disco_ball', 'gearbox', 'wheelbase', 'wheelhouse', 'wheelchair',
    'chainsaw', 'chainmail', 'clothing', 'hairpin', 'eyelash', 'eyepatch', 'eyeglasses', 'LeftEyelash', 'hovercraft', 'gemini',
  ]) {
    assert.equal(isLiveBone(name), false, name);
    assert.equal(rigBonePart(name).part, '', name);
  }
});

test('any model: a talking skull moves its eyes, lids, brows, jaw, tongue and horns in every section, smoothly and within range', () => {
  const at = Object.fromEntries(SKULL_PARTS.map((key, joint) => [key, joint]));
  const existing = new Set(['head', 'jaw']);
  for (const [label, extra] of SECTIONS) {
    const frames = songFrames(isolatedRig(...SKULL_PARTS), extra);
    assert.ok(frames.every((packed) => packed.every(Number.isFinite)), label);
    for (const [joint, key] of SKULL_PARTS.entries()) {
      let most = 0;
      let step = 0;
      for (let f = 1; f < frames.length; f += 1) {
        most = Math.max(most, jointDiff(frames[0], frames[f], joint));
        step = Math.max(step, jointDiff(frames[f - 1], frames[f], joint));
      }
      assert.ok(most > 0.02, `${label} ${key} moves (${most})`);
      if (!existing.has(key)) assert.ok(step < 0.13, `${label} ${key}: smooth from frame to frame (${step})`);
    }
    frames.forEach((packed, f) => {
      if (f % 4) return;
      assertPartLimits(packed, SKULL_PARTS, `${label} frame ${f}`);
      const turns = SKULL_PARTS.map((_, joint) => ownEuler(packed, joint));
      // Both eyes look the same way together.
      assert.ok(Math.abs(turns[at.eye_l].rx - turns[at.eye_r].rx) < 1e-5 && Math.abs(turns[at.eye_l].ry - turns[at.eye_r].ry) < 1e-5);
      // An upper lid closes down (+x) as the lower one closes up (-x), and they open apart.
      for (const s of ['l', 'r']) {
        const upper = turns[at[`eyelid_top_${s}`]].rx;
        const lower = turns[at[`eyelid_bot_${s}`]].rx;
        assert.ok(upper * lower <= 1e-9, `${label} frame ${f}: lids ${s} oppose (${upper}, ${lower})`);
      }
    });
  }
  // Calm, normal and wild on loud music, every section: finite and in range (eyes never roll back into the skull).
  const rig = isolatedRig(...SKULL_PARTS);
  for (const energy of ['calm', 'normal', 'wild']) {
    for (const [label, extra] of SECTIONS) {
      for (const beat of span(0, 16, 0.25)) {
        const packed = pose(rig, beat, { energy, vigor: 1.2, ...LOUD, ...extra });
        assert.ok(packed.every(Number.isFinite), `${energy} ${label} at ${beat}`);
        assertPartLimits(packed, SKULL_PARTS, `${energy} ${label} at ${beat}`);
      }
    }
  }
  // The blink: a quick close on every eighth beat, the lids open about nine frames in ten.
  const frames = songFrames(isolatedRig(...SKULL_PARTS), {}, 16);
  const upper = frames.map((packed) => ownEuler(packed, at.eyelid_top_l).rx);
  const lower = frames.map((packed) => ownEuler(packed, at.eyelid_bot_l).rx);
  const open = Math.min(...upper);
  const shut = upper.filter((rx) => rx > open + 0.4).length / upper.length;
  assert.ok(shut > 0.03 && shut < 0.15, `blinking ${shut}`);
  for (const beat of [8, 16, 24]) {
    assert.ok(upper[beat * 30] > open + 0.6, `a blink on beat ${beat}`);
    assert.ok(lower[beat * 30] < Math.max(...lower) - 0.25, `the lower lid rises on beat ${beat}`);
  }
  for (const beat of [4, 12, 20]) assert.ok(upper[beat * 30] < open + 0.15, `open on beat ${beat}`);
  // The gaze darts left and right on the beat (a held glance every two beats), never jittering.
  const gaze = frames.map((packed) => ownEuler(packed, at.eye_l).ry);
  assert.ok(range(gaze) > 0.5, 'the eyes look round');
  assert.ok(gaze[1 * 30] * gaze[3 * 30] < 0, 'a glance one way, then the other');
  // A build widens the eyes, a drop knits the brows; the breakdown slows the look round.
  const quietAt = (extra) => pose(isolatedRig(...SKULL_PARTS), 4, { ...QUIET, ...extra });
  const calmLids = ownEuler(quietAt({}), at.eyelid_top_l).rx;
  assert.ok(ownEuler(quietAt({ buildAmount: 1 }), at.eyelid_top_l).rx < calmLids - 0.15, 'wide open in a build');
  assert.ok(ownEuler(quietAt({ buildAmount: 1 }), at.brow_l).rz > 0.25, 'brows arched in a build');
  assert.ok(ownEuler(quietAt({ section: 'drop' }), at.brow_l).rz < -0.15, 'brows knitted on the drop');
  assert.ok(ownEuler(quietAt({ section: 'drop' }), at.brow_r).rz > 0.15, 'the right brow mirrors the left');
  const dreamy = songFrames(isolatedRig(...SKULL_PARTS), { section: 'breakdown' }, 4);
  let fastest = 0;
  for (let f = 1; f < dreamy.length; f += 1) fastest = Math.max(fastest, Math.abs(ownEuler(dreamy[f], at.eye_l).ry - ownEuler(dreamy[f - 1], at.eye_l).ry));
  assert.ok(fastest < 0.02, `a slow dreamy look round (${fastest})`);
});

test('any model: gears, wheels and rotors spin on without a jump, a speaker pumps toward the viewer, claws snap, legs scurry, flames flow', () => {
  const at = Object.fromEntries(MACHINE_PARTS.map((key, joint) => [key, joint]));
  const angle = {
    z: (packed, j) => Math.atan2(packed[j * 12 + 4], packed[j * 12]),
    x: (packed, j) => Math.atan2(packed[j * 12 + 9], packed[j * 12 + 10]),
    y: (packed, j) => Math.atan2(packed[j * 12 + 2], packed[j * 12]),
  };
  const fixed = { z: 10, x: 0, y: 5 }; // the axis each turns about stays put
  const spinners = [['gear_1', 'z'], ['gear_2', 'z'], ['wheel_l', 'x'], ['rotor_1', 'y']];
  const turned = (frames, key, axis) => {
    let total = 0;
    let most = 0;
    for (let f = 1; f < frames.length; f += 1) {
      let d = angle[axis](frames[f], at[key]) - angle[axis](frames[f - 1], at[key]);
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      total += d;
      most = Math.max(most, Math.abs(d));
      assert.ok(Math.abs(frames[f][at[key] * 12 + fixed[axis]] - 1) < 1e-5, `${key} turns about ${axis} alone`);
    }
    return { total, most };
  };
  const quiet = songFrames(isolatedRig(...MACHINE_PARTS), QUIET, 6);
  const song = songFrames(isolatedRig(...MACHINE_PARTS), {}, 6);
  const sections = Object.fromEntries(SECTIONS.map(([label, extra]) => [label, songFrames(isolatedRig(...MACHINE_PARTS), { ...QUIET, ...extra }, 6)]));
  for (const [key, axis] of spinners) {
    const calm = turned(quiet, key, axis);
    assert.ok(Math.abs(calm.total) > 4 * Math.PI, `${key} turns on past a full turn (${calm.total})`);
    assert.ok(calm.most < 0.1, `${key}: steady (${calm.most})`);
    const loud = turned(song, key, axis);
    assert.ok(loud.most < 0.3 && Math.abs(loud.total) > Math.abs(calm.total), `${key}: a surge on the kicks, never a jump (${loud.most})`);
    assert.ok(Math.abs(turned(sections.build, key, axis).total) > 2 * Math.abs(calm.total), `${key}: faster in a build`);
    assert.ok(Math.abs(turned(sections.drop, key, axis).total) > 2 * Math.abs(calm.total), `${key}: faster on the drop`);
    assert.ok(Math.abs(turned(sections.breakdown, key, axis).total) < 0.8 * Math.abs(calm.total), `${key}: slower in a breakdown`);
  }
  assert.ok(turned(quiet, 'gear_1', 'z').total > 0 && turned(quiet, 'gear_2', 'z').total < 0, 'meshing gears counter-turn');
  // Paused (dt 0): the spinning parts hold still; with no dt the time alone sets the turn.
  const live = isolatedRig(...MACHINE_PARTS);
  songFrames(live, QUIET, 1);
  const before = pose(live, 2, { ...QUIET, time: 1, dt: 0 });
  const after = pose(live, 2, { ...QUIET, time: 1.5, dt: 0 });
  for (const [key] of spinners) assert.ok(jointDiff(before, after, at[key]) < 1e-6, `${key} paused`);
  // Section transitions (normal -> build -> drop -> breakdown -> normal) never jump any spinner, even mid-turn or across 2*PI wrap.
  const transRig = isolatedRig('ring_1', 'ring_2', 'gear_1', 'gear_2', 'wheel_l', 'rotor_1');
  const transSpinners = [['ring_1', 'x'], ['ring_2', 'y'], ['gear_1', 'z'], ['gear_2', 'z'], ['wheel_l', 'x'], ['rotor_1', 'y']];
  const transFrames = [];
  for (let frame = 0; frame < 480; frame += 1) {
    const phase = frame < 96 ? {} : (frame < 192 ? { buildAmount: 1 } : (frame < 288 ? { section: 'drop' } : (frame < 384 ? { section: 'breakdown' } : {})));
    transFrames.push(Float32Array.from(evaluateRig(transRig, {
      mode: 'live', energy: 'normal', beats: frame / 30, time: frame / 60, dt: 1 / 60, ...QUIET, ...phase,
    })));
  }
  for (const [idx, [key, axis]] of transSpinners.entries()) {
    let maxStep = 0;
    for (let f = 1; f < transFrames.length; f += 1) {
      let d = angle[axis](transFrames[f], idx) - angle[axis](transFrames[f - 1], idx);
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      maxStep = Math.max(maxStep, Math.abs(d));
    }
    assert.ok(maxStep < 0.25, `${key} transitions sections without jumping (${maxStep})`);
  }
  // Instantaneous build/drop/breakdown at full weight (resetRigState + dt === 0) must keep exact angle on every spinner.
  const snapRig = isolatedRig('gear_1', 'wheel_l', 'rotor_1');
  for (let f = 0; f < 80; f += 1) evaluateRig(snapRig, { mode: 'live', energy: 'normal', beats: f / 30, time: f / 60, dt: 1 / 60, ...QUIET });
  resetRigState(snapRig);
  const baseSnap = Float32Array.from(evaluateRig(snapRig, { mode: 'live', energy: 'normal', beats: 3, time: 1.5, dt: 0, ...QUIET }));
  for (const extra of [{ buildAmount: 1 }, { section: 'drop' }, { section: 'breakdown' }]) {
    resetRigState(snapRig);
    const nextSnap = Float32Array.from(evaluateRig(snapRig, { mode: 'live', energy: 'normal', beats: 3, time: 1.5, dt: 0, ...QUIET, ...extra }));
    for (let j = 0; j < 3; j += 1) assert.ok(jointDiff(baseSnap, nextSnap, j) < 1e-6, `spinner ${j} holds angle across instant section switch`);
  }
  // The speaker pumps out along +Z on the bass, the kick and the thump, never back into the box.
  const cone = (music, beat = 0.5) => pose(isolatedRig(...MACHINE_PARTS), beat, { audio: {}, beat: {}, thump: 0, ...music })[at.speaker_1 * 12 + 11];
  assert.ok(cone({}) < 0.01, 'at rest when the music is quiet');
  assert.ok(cone({ audio: { bass: 1 } }) > 0.025 && cone({ beat: { kick: 1 } }) > 0.04 && cone({ thump: 1 }) > 0.025);
  assert.ok(cone({ audio: { bass: 1 }, beat: { kick: 1 }, thump: 1, section: 'drop' }, 0) > 0.15, 'slamming on the drop (on the beat)');
  for (const packed of song) {
    assert.ok(packed[at.speaker_1 * 12 + 11] >= 0, 'never back into the box');
    assert.ok(Math.abs(packed[at.speaker_1 * 12 + 3]) + Math.abs(packed[at.speaker_1 * 12 + 7]) < 1e-9, 'straight out');
  }
  // The claws mirror each other, snap shut on the kick and open wide in a build.
  const claw = (extra) => ownEuler(pose(isolatedRig(...MACHINE_PARTS), 0.5, { ...QUIET, ...extra }), at.claw_l).ry;
  assert.ok(claw({ beat: { kick: 1, snare: 1 } }) < claw({}) - 0.3, 'snapping shut');
  assert.ok(claw({ buildAmount: 1 }) > 0.6, 'wide open in a build');
  for (const packed of song) assert.ok(Math.abs(ownEuler(packed, at.claw_l).ry + ownEuler(packed, at.claw_r).ry) < 1e-5);
  // Many legs: leg 1 left and leg 2 right step together (a tripod), leg 1 left and right in turn.
  for (const packed of song) assert.ok(Math.abs(ownEuler(packed, at.leg_1_l).rz + ownEuler(packed, at.leg_2_r).rz) < 1e-5);
  const pair = isolatedRig('leg_1_l', 'leg_1_r');
  const lifted = (beat) => { const packed = pose(pair, beat, QUIET); return [ownEuler(packed, 0).rz, -ownEuler(packed, 1).rz]; };
  assert.ok(lifted(0.5)[1] > lifted(0.5)[0] + 0.2 && lifted(1.5)[0] > lifted(1.5)[1] + 0.2, 'left and right legs alternate');
  // Two links of one flame wave out of step; every part moves in every section and stays in range.
  const linkGap = (packed) => {
    let most = 0;
    for (let i = 0; i < 12; i += 1) most = Math.max(most, Math.abs(packed[at.flame_1_1 * 12 + i] - packed[at.flame_1_2 * 12 + i]));
    return most;
  };
  assert.ok(song.some((packed) => linkGap(packed) > 0.05), 'two links of a flame wave out of step');
  const withMusic = Object.fromEntries(SECTIONS.map(([label, extra]) => [label, songFrames(isolatedRig(...MACHINE_PARTS), extra, 4)]));
  for (const [label, frames] of Object.entries(withMusic)) {
    for (const key of MACHINE_PARTS) {
      let most = 0;
      for (const packed of frames) most = Math.max(most, jointDiff(frames[0], packed, at[key]));
      assert.ok(most > 0.01, `${label} ${key} moves (${most})`);
    }
  }
  const rig = isolatedRig(...MACHINE_PARTS);
  for (const energy of ['calm', 'normal', 'wild']) {
    for (const [label, extra] of SECTIONS) {
      for (const beat of span(0, 8, 0.25)) {
        const packed = pose(rig, beat, { time: beat / 2, energy, vigor: 1.2, ...LOUD, ...extra });
        assert.ok(packed.every(Number.isFinite));
        assertPartLimits(packed, MACHINE_PARTS, `${energy} ${label} at ${beat}`);
        assert.ok(packed[at.speaker_1 * 12 + 11] >= 0 && packed[at.speaker_1 * 12 + 11] <= MODEL3D_RIG_MAX_SHIFT + 1e-5, `${energy} ${label} speaker bounds`);
      }
    }
  }
});

/** `base` (a stickRig) with parts attached: [name, parent name, offset]. */
function attachParts(base, specs) {
  const bones = base.bones.map((bone) => ({ ...bone, t: [...bone.t], r: [...bone.r], s: [...bone.s] }));
  const at = base.at.map((p) => [...p]);
  for (const [name, parentName, t] of specs) {
    const parent = bones.findIndex((bone) => bone.name === parentName);
    const from = at[parent];
    bones.push({ name, key: rigBoneKey(name), joint: bones.length, parent, t, r: [0, 0, 0, 1], s: [1, 1, 1] });
    at.push([from[0] + t[0], from[1] + t[1], from[2] + t[2]]);
  }
  const ibm = new Float64Array(bones.length * 16);
  bones.forEach((_, i) => {
    for (let axis = 0; axis < 4; axis += 1) ibm[i * 16 + axis * 5] = 1;
    ibm[i * 16 + 12] = -at[i][0]; ibm[i * 16 + 13] = -at[i][1]; ibm[i * 16 + 14] = -at[i][2];
  });
  return { bones, ibm, at };
}

test('any model: a dancer with a jaw, eyes, wings and a cape dances its routines while its face, wings and cape move live, feet on the floor', () => {
  const body = stickRig();
  const parts = [
    ['jaw', 'head'], ['eye_l', 'head'], ['eye_r', 'head'], ['wing_l', 'chest'], ['wing_r', 'chest'], ['cape_1', 'chest'], ['cape_2', 'cape_1'],
  ];
  const offsets = {
    jaw: [0, -0.04, 0.05], eye_l: [0.03, 0.04, 0.08], eye_r: [-0.03, 0.04, 0.08], wing_l: [0.08, 0.1, -0.08], wing_r: [-0.08, 0.1, -0.08],
    cape_1: [0, 0.12, -0.1], cape_2: [0, -0.3, 0],
  };
  const hybrid = attachParts(body, parts.map(([name, parent]) => [name, parent, offsets[name]]));
  const bodyFloats = body.bones.length * 12;
  // The body dances exactly as it does without the parts, in every section.
  for (const mode of ['live', 'fist_pump', 'jumpstyle', 'floss']) {
    for (const [label, extra] of SECTIONS) {
      for (const beat of [0.5, 3.25, 8.75]) {
        const alone = pose(body, beat, { mode, ...extra });
        const mixed = pose(hybrid, beat, { mode, ...extra });
        assert.ok(maxDiff(alone.subarray(0, bodyFloats), mixed.subarray(0, bodyFloats)) < 1e-6, `${mode} ${label} at ${beat}`);
        assert.ok(mixed.every(Number.isFinite));
      }
    }
  }
  // The feet stay on the floor.
  const joints = jointsOf(hybrid);
  for (const mode of ['fist_pump', 'floss']) {
    const { at, floor } = joints('');
    for (const { packed } of danceFrames(hybrid, mode, 8, 1 / 16)) {
      const p = at(packed);
      const y = Math.min(p.ankle_l[1], p.ankle_r[1]) - floor;
      assert.ok(y >= -0.02 && y <= 0.02, `${mode}: a foot on the floor (${y})`);
    }
  }
  // Each part moves against its parent while it stays attached.
  const index = (name) => hybrid.bones.findIndex((bone) => bone.name === name);
  const frames = danceFrames(hybrid, 'live', 8, 1 / 16).map(({ packed }) => packed);
  for (const [name, parent] of parts) {
    const child = index(name);
    const from = index(parent);
    const turns = frames.map((packed) => relativeTurn(packed, from, child));
    assert.ok(range(turns) > 0.05, `${name} moves on its ${parent} (${range(turns)})`);
    const restLength = len(sub(hybrid.at[child], hybrid.at[from]));
    for (const packed of frames) {
      const length = len(sub(movePoint(packed, child, hybrid.at[child]), movePoint(packed, from, hybrid.at[from])));
      assert.ok(Math.abs(length - restLength) < 1e-4, `${name} stays on its ${parent}`);
    }
  }
  for (const packed of frames) {
    assert.ok(Math.abs(relativeTurn(packed, index('head'), index('eye_l')) - relativeTurn(packed, index('head'), index('eye_r'))) < 1e-4, 'the eyes look together');
  }
});

/* ---------------- No garbage per frame ---------------- */

function functionBody(source, name) {
  const start = source.search(new RegExp(`function ${name}\\(`));
  assert.ok(start >= 0, name);
  let at = source.indexOf(') {', start) + 2;
  let depth = 0;
  const from = at;
  for (; at < source.length; at += 1) {
    if (source[at] === '{') depth += 1;
    else if (source[at] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return source.slice(from, at + 1);
}

test('zero garbage: the per-frame rig code makes no objects, arrays, closures or varargs calls, and reuses its output', async () => {
  const source = readFileSync(new URL('src/visualizer/model3d-rig.js', root), 'latin1');
  for (const name of [
    'evaluateRig', 'liveOffset', 'baseMove', 'humanoidRoutine', 'classicRoutine', 'danceRoutine', 'chainAssist', 'probeRoutine', 'torsoTurn',
    'buildPose', 'dropPose', 'breakdownPose', 'routineWeightsInto', 'sampleTrack',
    'quatScaledFromRest', 'quatNlerpAt', 'mat4FromTrs', 'mat4MulAt', 'quatFromEuler', 'quatMultiply', 'zeroOffset', 'copyScaled',
    'lerpOffset', 'packIdentity', 'clampBlendedJoint', 'groundRig', 'applyLive', 'applyClip', 'turnRing',
  ]) {
    // The code only: comments may name what is avoided.
    const body = functionBody(source, name).replace(/\/\/[^\r\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(body, /\bnew\s|\.map\(|\.filter\(|\.match\(|\.slice\(|\.concat\(|\[\s*\.\.\.|\{\s*\.\.\.|=>|`|Math\.hypot|Array\.from|Object\.(assign|keys|entries|values)/, name);
  }
  const { rig } = parseGlb(DANCER);
  const first = evaluateRig(rig, { mode: 'live', beats: 1, ...MUSIC, section: 'drop', dt: 1 / 60 });
  assert.equal(evaluateRig(rig, { mode: 'clip', beats: 2 }), first, 'the same array every call');
  assert.equal(evaluateRig(rig), first);
  assert.equal(evaluateRig(null), evaluateRig({ bones: [] }), 'no rig: one shared identity pose');
  assert.ok(evaluateRig(null).every(Number.isFinite));
});

/* Run in a fresh Node: the renderer calls evaluateRig with one options
   shape every frame, so its optimized code sees only that (this file's
   other tests call it with every odd shape there is). */
const STEADY_RIG_SCRIPT = `
import { readFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
const [parserUrl, rigUrl, dancerPath, skullPath] = process.argv.slice(1);
const { parseGlb } = await import(parserUrl);
const { evaluateRig } = await import(rigUrl);
const load = (path) => { const data = readFileSync(path); return parseGlb(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)).rig; };
const audio = { bass: 0.6, mid: 0.5, high: 0.4, level: 0.6 };
const beat = { kick: 0.5, snare: 0.4, hat: 0.5 };
${dualRig.toString()}
${isolatedRig.toString()}
const runs = [
  [load(dancerPath), 'live', 1], [load(dancerPath), 'hardstyle', 1], [load(dancerPath), 'blend', 1],
  [load(dancerPath), 'jumpstyle', 1], [load(dancerPath), 'can_can_kick', 3], [dualRig('dancer2'), 'floss', 1],
  [load(skullPath), 'live', 1], [load(skullPath), 'blend', 1],
  [load(dancerPath), 'live', 3], [dualRig('dancer2'), 'hardstyle', 3],
  [isolatedRig(${SKULL_PARTS.map((key) => `'${key}'`).join(', ')}, 'ear_l', 'left_eye'), 'live', 1],
  [isolatedRig(${MACHINE_PARTS.map((key) => `'${key}'`).join(', ')}, 'orb_2', 'hair_1_2'), 'hardstyle', 2],
].map(([rig, mode, copies]) => ({ rig, copies, options: {
  mode, energy: 'wild', time: 0, dt: 1 / 60, audio, beat, thump: 0.3, tempoFactor: 1.1, beats: 0, vigor: 1.1,
  section: 'build', buildAmount: 0.6, dropGlow: 0.3, routineOffset: 0,
} }));
const dance = (count) => {
  for (let index = 0; index < count; index += 1) {
    for (const { rig, copies, options } of runs) {
      options.beats = index * 0.037;
      options.time = index / 60;
      options.section = index % 600 < 300 ? 'build' : 'drop';
      options.dt = 1 / 60;
      options.routineOffset = 0;
      evaluateRig(rig, options);
      for (let slot = 1; slot < copies; slot += 1) {
        options.dt = 0;
        options.routineOffset = slot * 3;
        evaluateRig(rig, options);
      }
    }
  }
};
dance(25000);
dance(15000); // Settle optimization with all modes and all skeleton shapes in play.
const session = new Session();
session.connect();
await session.post('HeapProfiler.enable');
await session.post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
dance(22000);
const { profile } = await session.post('HeapProfiler.stopSampling');
let bytes = 0;
const byFn = {};
const walk = (node) => {
  if (node.callFrame.url.endsWith('/model3d-rig.js') && node.selfSize > 0) {
    bytes += node.selfSize;
    const name = node.callFrame.functionName || '(anonymous)';
    byFn[name] = (byFn[name] || 0) + node.selfSize;
  }
  node.children.forEach(walk);
};
walk(profile.head);
session.disconnect();
process.stdout.write(JSON.stringify({ bytes, byFn }));
`;

test('zero garbage at run time: the sampling heap profiler sees no allocation in the rig while it dances', () => {
  const output = execFileSync(process.execPath, [
    '--max-old-space-size=1024', '--input-type=module', '--eval', STEADY_RIG_SCRIPT, '--',
    new URL('src/visualizer/model3d-parser.js', root).href, new URL('src/visualizer/model3d-rig.js', root).href,
    fileURLToPath(new URL('public/models3d/cyber_dancer.glb', root)), fileURLToPath(new URL('public/models3d/synth_skull.glb', root)),
  ], { encoding: 'utf8', timeout: 90000 });
  const { bytes, byFn } = JSON.parse(output);
  // 418,000 poses across all scenarios after warm-up: even 16 bytes each would be 6.68 MB.
  assert.ok(bytes < 65536, `allocated in model3d-rig.js: ${bytes} bytes (${JSON.stringify(byFn)})`);
});

test('review hardening: retryable manifest, legacy pack panel/controller, build-abort easing, wild limits, and cached mesh switch', async () => {
  // 1. Failed, invalid or empty manifest is never cached forever and never double-fetched on unmatched queries.
  resetModel3dCaches();
  let calls = 0;
  let phase = 'throw';
  const retryDeps = {
    getLocalJson: async () => {
      calls += 1;
      if (phase === 'throw') throw new Error('temporary error');
      if (phase === 'bad') return { version: 1, models: 'invalid' };
      if (phase === 'empty') return { version: 1, models: [] };
      return MANIFEST;
    },
  };
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], query: 'zebra', deps: retryDeps })).map((c) => c.id), FORM_IDS);
  assert.equal(calls, 1, 'unmatched query after throw does not double-fetch');
  phase = 'bad';
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], query: 'zebra', deps: retryDeps })).map((c) => c.id), FORM_IDS);
  assert.equal(calls, 2, 'retries after throw, single fetch on invalid manifest');
  phase = 'empty';
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], deps: retryDeps })).map((c) => c.id), FORM_IDS);
  assert.equal(calls, 3, 'retries after invalid manifest');
  phase = 'ok';
  const recovered = await searchModels3d({ sources: ['builtin'], deps: retryDeps });
  assert.deepEqual(recovered.map((c) => c.id), ['pack:cyber_dancer', 'pack:synth_skull', ...FORM_IDS]);
  assert.equal(calls, 4, 'recovers once valid manifest arrives');
  await searchModels3d({ sources: ['builtin'], deps: retryDeps });
  assert.equal(calls, 4, 'cached once valid models are loaded');
  resetModel3dCaches();

  // 2. Legacy 'pack' card played in controller displays as Built-in, saves as builtin, and hides cleanly.
  const savedWrites = [];
  const legacyCard = { id: 'pack:cyber_dancer', source: 'pack', title: 'Cyber Beat-Bot', file: 'cyber_dancer.glb', animated: true };
  const flow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dSources: ['pack', 'builtin'] }),
    saveSettings: (partial) => savedWrites.push(partial),
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(3),
    clock: () => 0,
    deps: {
      searchModels3d: async () => [legacyCard, ...BUILTIN_3D_MODELS],
      loadModel3dMesh: async (card) => (card.id === 'pack:cyber_dancer' ? parseGlb(DANCER) : buildBuiltinMesh(card.id)),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  assert.deepEqual(flow.sources, ['builtin'], 'pack + builtin deduplicates to single builtin');
  await flow.playCard(legacyCard);
  assert.equal(flow.panel.nowSource.textContent, 'Built-in', 'legacy pack card displays Built-in label');
  flow.save();
  assert.equal(flow.saved[0]?.source, 'builtin', 'saving legacy pack card migrates source to builtin');
  assert.equal(flow.saved[0]?.identifier, 'cyber_dancer.glb', 'preserves file as identifier');
  await flow.hide();
  assert.ok(flow.hidden.includes('pack:cyber_dancer'));
  assert.equal(flow.saved.length, 0);
  flow.destroy();

  // 3. Build-abort easing (buildAmount 1 -> 0 with dt) glides without a 1-frame snap; odd dt values stay finite.
  const abortRig = parseGlb(DANCER).rig;
  let prev = pose(abortRig, 34, { dt: 1 / 60, buildAmount: 1 });
  for (let i = 0; i < 60; i += 1) prev = pose(abortRig, 34, { dt: 1 / 60, buildAmount: 1 });
  const next = pose(abortRig, 34, { dt: 1 / 60, buildAmount: 0 });
  const plainAt34 = pose(parseGlb(DANCER).rig, 34, { buildAmount: 0 });
  assert.ok(maxDiff(prev, next) < 0.12 && maxDiff(prev, next) < maxDiff(prev, plainAt34) * 0.2, `build abort eases smoothly without snap (${maxDiff(prev, next)})`);
  for (const badDt of [Number.NaN, -0.5, 1000, Infinity, 0]) {
    const out = evaluateRig(abortRig, { mode: 'live', energy: 'wild', beats: 12, dt: badDt, ...MUSIC, section: 'drop', dropGlow: 1 });
    assert.ok(out.every(Number.isFinite), `finite with dt=${badDt}`);
  }

  // 4. Wild energy + max vigor: forearms stay crisp without over-folding, wings stay separated, static/energy:0 return exact bind pose.
  const dancerRig = parseGlb(DANCER).rig;
  const skullRig = parseGlb(SKULL).rig;
  const dProbe = dancerProbe(dancerRig).probe;
  const sProbe = skullProbe(skullRig).probe;
  const wildRobot = dProbe(evaluateRig(dancerRig, {
    mode: 'live', energy: 'wild', vigor: 1.2, beats: 17, audio: { bass: 1, mid: 1, high: 1, level: 1 }, beat: { kick: 1, snare: 1, hat: 1 }, thump: 1,
  }));
  assert.ok(wildRobot.arms.l.wrist[1] > wildRobot.arms.l.elbow[1], 'wild robot goalpost wrist stays above elbow');
  const wildTuck = sProbe(evaluateRig(skullRig, { mode: 'live', energy: 'wild', vigor: 1.2, beats: 1.5, buildAmount: 1 }));
  assert.ok(wildTuck.tip[0] > 0.15, `wild build wing tip stays clear of skull midline (${wildTuck.tip[0]})`);
  const bindPose = Float32Array.from(evaluateRig(dancerRig, { mode: 'static', energy: 'wild', vigor: 1.2, beats: 10, ...MUSIC }));
  assert.deepEqual(Float32Array.from(evaluateRig(dancerRig, { mode: 'live', energy: 0, vigor: 1.2, beats: 10, ...MUSIC })), bindPose);
  assert.deepEqual(Float32Array.from(evaluateRig(dancerRig, { mode: 'blend', energy: 0, vigor: 1.2, beats: 10, ...MUSIC })), bindPose);
  for (const mode of ['clip', 'blend']) {
    for (const beat of [0.25, 17, 34, 52, 4607.999, 0.001]) {
      const out = evaluateRig(dancerRig, { mode, energy: 'wild', vigor: 1.2, beats: beat, ...MUSIC, section: 'drop', dropGlow: 1 });
      assert.ok(out.every(Number.isFinite), `${mode} at ${beat} finite`);
    }
  }

  // 5. Switching back to a cached rigged mesh resets stale section easing even when paused (dt === 0); uprightTilt handles bad limits.
  assert.equal(uprightTilt(0, 0), 0);
  assert.equal(uprightTilt(1, Number.NaN), 0);
  assert.equal(uprightTilt(1, -0.5), 0);
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(800, 450);
  const dancerMesh = parseGlb(DANCER);
  const skullMesh = parseGlb(SKULL);
  renderer.setMesh(dancerMesh);
  renderer.draw({ time: 1, dt: 1 / 30, still: false, ...MUSIC, zoom: 1 }, { dance: 'turntable', rigMode: 'live', bars: 8.5, music: { sectionState: 'drop', dropGlow: 1 } });
  const dropBones = Float32Array.from(gl.uniforms.get('u_bones'));
  renderer.setMesh(skullMesh);
  renderer.draw({ time: 2, dt: 1 / 30, still: false, ...MUSIC, zoom: 1 }, { dance: 'turntable', rigMode: 'live', bars: 8.5, music: { sectionState: 'breakdown' } });
  renderer.setMesh(dancerMesh);
  renderer.draw({ time: 3, dt: 0, still: true, ...MUSIC, zoom: 1 }, { dance: 'turntable', rigMode: 'live', bars: 8.5, music: { sectionState: 'breakdown' } });
  const calmBones = Float32Array.from(gl.uniforms.get('u_bones'));
  assert.ok(maxDiff(dropBones, calmBones) > 0.2, 'cached rigged mesh reflects current breakdown section even on a paused frame');
  const calmArms = dancerProbe(dancerMesh.rig).probe(calmBones).arms;
  assert.ok(Math.max(calmArms.l.angle, calmArms.r.angle) < 0.8, 'returned dancer arms relaxed in breakdown');
  renderer.destroy();
});

/* ---------------- Files ---------------- */

test('files: ASCII and CRLF, American spelling, line budgets', () => {
  const files = [
    'src/visualizer/model3d-rig.js', 'src/visualizer/model3d-renderer.js', 'src/visualizer/model3d-search.js', 'src/visualizer/model3d-panel.js',
    'src/visualizer/model3d-controller.js', 'src/lib/visualizer-settings.js', 'tests/visualizer-3d-builtin-rig-dance.test.js',
    'tests/visualizer-phase5-model3d-rig.test.js', 'tests/visualizer-model3d.test.js', 'tests/visualizer-slice4.test.js', 'docs/3D_RIG_BONE_NAMES.md',
  ];
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'latin1');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, file);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, `${file}: CRLF`);
  }
  for (const file of ['src/visualizer/model3d-rig.js', 'src/visualizer/model3d-search.js', 'src/visualizer/model3d-panel.js', 'src/visualizer/model3d-renderer.js', 'docs/3D_RIG_BONE_NAMES.md']) {
    assert.doesNotMatch(readFileSync(new URL(file, root), 'latin1'), /colour|favourite|centre|\bgrey/i, file);
  }
  const settings = readFileSync(new URL('src/lib/visualizer-settings.js', root), 'latin1');
  const section = settings.slice(settings.indexOf('VISUALIZER_3D_SHUFFLE ='), settings.indexOf('export function normalizeVisualizer3dSaved'));
  assert.doesNotMatch(section, /colour|favourite|centre|\bgrey/i);
  const lines = (file) => readFileSync(new URL(file, root), 'latin1').split('\n').length - 1;
  assert.ok(lines('src/visualizer/index.js') <= 3268, 'index.js within its budget');
  assert.ok(lines('src/visualizer/overlay-layer.js') <= 960, 'overlay-layer.js within its budget');
});
