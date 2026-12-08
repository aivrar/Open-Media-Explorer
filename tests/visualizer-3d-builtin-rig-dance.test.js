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
  MODEL3D_RIG_CROSSFADE_BEATS, MODEL3D_RIG_MAX_SHIFT, MODEL3D_RIG_MAX_TURN, MODEL3D_RIG_PHRASE_BEATS, MODEL3D_RIG_ROUTINES, evaluateRig,
  mat4FromTrs, mat4Multiply, rigRoutineWeights,
} from '../src/visualizer/model3d-rig.js';
import {
  MODEL3D_SKIN_MAX_PITCH, MODEL3D_SKIN_MAX_ROLL, createModel3dRenderer, danceTransforms, keepUpright, uprightTilt,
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
  assert.deepEqual(MODEL3D_RIG_ROUTINES, ['fist_pump', 'robot_pop', 'side_groove', 'party_raise']);
  assert.deepEqual([MODEL3D_RIG_PHRASE_BEATS, MODEL3D_RIG_CROSSFADE_BEATS], [16, 1.5]);
});

test('routine weights: one routine per 16 beats, a smooth cosine crossfade, a clean wrap at 4096 beats', () => {
  const weights = new Float64Array(4);
  let last = null;
  for (const beat of span(0, 140, 0.05)) {
    rigRoutineWeights(beat, weights);
    const sum = weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `sum at ${beat}`);
    assert.ok(weights.every((w) => w >= 0 && w <= 1));
    assert.ok(weights.filter((w) => w > 0).length <= 2, `at most two blend at ${beat}`);
    if (last) assert.ok(maxDiff(weights, last) < 0.06, `no snap at ${beat}`);
    last = Float64Array.from(weights);
  }
  for (let routine = 0; routine < 4; routine += 1) {
    assert.deepEqual([...rigRoutineWeights(routine * 16 + 7)], [0, 1, 2, 3].map((r) => (r === routine ? 1 : 0)), `phrase ${routine}`);
    assert.deepEqual([...rigRoutineWeights(4096 + routine * 16 + 7)], [...rigRoutineWeights(routine * 16 + 7)]);
  }
  const half = rigRoutineWeights(16 - 0.75);
  assert.ok(Math.abs(half[0] - 0.5) < 1e-9 && Math.abs(half[1] - 0.5) < 1e-9, 'halfway through the crossfade');
  assert.ok(maxDiff(rigRoutineWeights(4095.999), rigRoutineWeights(0.001)) < 1e-3, 'the 4096-beat wrap');
  for (const bad of [Number.NaN, Infinity, -5.5]) assert.ok([...rigRoutineWeights(bad)].every(Number.isFinite));
});

test('humanoid: four distinct routines, and every change of routine glides (no snapping, also across the 4096 wrap)', () => {
  const { rig } = parseGlb(DANCER);
  const mid = [0, 1, 2, 3].map((routine) => pose(rig, routine * 16 + 8.25));
  for (let a = 0; a < 4; a += 1) {
    for (let b = a + 1; b < 4; b += 1) assert.ok(maxDiff(mid[a], mid[b]) > 0.3, `${MODEL3D_RIG_ROUTINES[a]} vs ${MODEL3D_RIG_ROUTINES[b]}`);
  }
  for (const [from, to] of [[13, 19], [29, 35], [45, 51], [61, 67], [4093, 4099]]) {
    let previous = pose(rig, from);
    for (const beat of span(from + 0.02, to, 0.02)) {
      const next = pose(rig, beat);
      assert.ok(maxDiff(previous, next) < 0.2, `a glide at beat ${beat}`);
      previous = next;
    }
  }
  assert.ok(maxDiff(pose(rig, 4095.999), pose(rig, 4096.001)) < 0.02);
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
  const hipsY = frames.map((f) => f.hips[1]);
  assert.ok(range(hipsY) > 0.08, `a deep bounce (${range(hipsY)})`);
  assert.ok(Math.min(...hipsY) < rest.hips[1] - 0.1, 'squats down on the beat');
  assert.ok(Math.max(...frames.map((f) => f.knee.l[2] - rest.knee.l[2])) > 0.04, 'the knee comes forward');
  assert.ok(range(frames.map((f) => f.top[2])) > 0.12, 'the head nods on the beat');
  const onBeat = probe(pose(rig, 6));
  const between = probe(pose(rig, 6.5));
  assert.ok(onBeat.hips[1] < between.hips[1] - 0.05, 'down on the beat, up between');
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
  assert.ok(hit.hips[1] < rest.hips[1] - 0.1, 'lands in a squat');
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
    'evaluateRig', 'liveOffset', 'baseMove', 'humanoidRoutine', 'buildPose', 'dropPose', 'breakdownPose', 'routineWeightsInto', 'sampleTrack',
    'quatScaledFromRest', 'quatNlerpAt', 'mat4FromTrs', 'mat4MulAt', 'quatFromEuler', 'quatMultiply', 'zeroOffset', 'copyScaled', 'addScaled',
    'lerpOffset', 'packIdentity',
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
const runs = [load(dancerPath), load(skullPath)].flatMap((rig) => ['live', 'blend'].map((mode) => ({ rig, options: {
  mode, energy: 'wild', time: 0, dt: 1 / 60, audio, beat, thump: 0.3, tempoFactor: 1.1, beats: 0, vigor: 1.1,
  section: 'build', buildAmount: 0.6, dropGlow: 0.3,
} })));
const dance = (count) => {
  for (const { rig, options } of runs) {
    for (let index = 0; index < count; index += 1) {
      options.beats = index * 0.037;
      options.time = index / 60;
      options.section = index % 600 < 300 ? 'build' : 'drop';
      evaluateRig(rig, options);
    }
  }
};
dance(40000);
const session = new Session();
session.connect();
await session.post('HeapProfiler.enable');
await session.post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
dance(25000);
const { profile } = await session.post('HeapProfiler.stopSampling');
let bytes = 0;
const walk = (node) => {
  if (/model3d-rig\.js$/.test(node.callFrame.url)) bytes += node.selfSize;
  node.children.forEach(walk);
};
walk(profile.head);
session.disconnect();
process.stdout.write(JSON.stringify({ bytes }));
`;

test('zero garbage at run time: the sampling heap profiler sees no allocation in the rig while it dances', () => {
  const output = execFileSync(process.execPath, [
    '--input-type=module', '--eval', STEADY_RIG_SCRIPT, '--',
    new URL('src/visualizer/model3d-parser.js', root).href, new URL('src/visualizer/model3d-rig.js', root).href,
    fileURLToPath(new URL('public/models3d/cyber_dancer.glb', root)), fileURLToPath(new URL('public/models3d/synth_skull.glb', root)),
  ], { encoding: 'utf8', timeout: 120000 });
  const { bytes } = JSON.parse(output);
  // 100,000 poses (two models, Live and Blended): even 16 bytes each would be 1.6 MB.
  assert.ok(bytes < 65536, `allocated in model3d-rig.js: ${bytes} bytes`);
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
    for (const beat of [0.25, 17, 34, 52, 4095.999, 0.001]) {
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
    'tests/visualizer-phase5-model3d-rig.test.js', 'tests/visualizer-model3d.test.js', 'tests/visualizer-slice4.test.js',
  ];
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'latin1');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, file);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, `${file}: CRLF`);
  }
  for (const file of ['src/visualizer/model3d-rig.js', 'src/visualizer/model3d-search.js', 'src/visualizer/model3d-panel.js', 'src/visualizer/model3d-renderer.js']) {
    assert.doesNotMatch(readFileSync(new URL(file, root), 'latin1'), /colour|favourite|centre|\bgrey/i, file);
  }
  const settings = readFileSync(new URL('src/lib/visualizer-settings.js', root), 'latin1');
  const section = settings.slice(settings.indexOf('VISUALIZER_3D_SHUFFLE ='), settings.indexOf('export function normalizeVisualizer3dSaved'));
  assert.doesNotMatch(section, /colour|favourite|centre|\bgrey/i);
  const lines = (file) => readFileSync(new URL(file, root), 'latin1').split('\n').length - 1;
  assert.ok(lines('src/visualizer/index.js') <= 3268, 'index.js within its budget');
  assert.ok(lines('src/visualizer/overlay-layer.js') <= 960, 'overlay-layer.js within its budget');
});
