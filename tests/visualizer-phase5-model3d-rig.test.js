/* Show upgrade phase 5: skeletal 3D overlays (glTF skins, baked clips and
   the live music rig), multi-material colors, Scale / Placement / Layer
   blend, and the 3D packs (the bundled animated models, part of Built-in, and
   My 3D Folder). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DEFAULT_VISUALIZER_3D_SOURCES, VISUALIZER_3D_BLENDS, VISUALIZER_3D_BLEND_CHOICES, VISUALIZER_3D_PLACEMENTS,
  VISUALIZER_3D_PLACEMENT_CHOICES, VISUALIZER_3D_RIG_ENERGIES, VISUALIZER_3D_RIG_MODES, VISUALIZER_3D_SCALE_MAX, VISUALIZER_3D_SCALE_MIN,
  VISUALIZER_3D_SOURCES, VISUALIZER_SHOW_SETTING_KEYS, normalizeVisualizer3dSaved, normalizeVisualizer3dScale, normalizeVisualizerExtras,
  normalizeVisualizerShowSettings,
} from '../src/lib/visualizer-settings.js';
import { parseGlb, parseGltfParts } from '../src/visualizer/model3d-parser.js';
import {
  MAX_MODEL3D_BONES, MODEL3D_BONE_FLOATS, MODEL3D_RIG_ENERGIES, MODEL3D_RIG_MODES, effectiveRigMode, evaluateRig, isLiveBone, mat4FromTrs,
  mat4Multiply, resetRigState, rigBoneKey,
} from '../src/visualizer/model3d-rig.js';
import {
  MODEL3D_BASE_SCALE, MODEL3D_CAMERA_Z, MODEL3D_CLOSEUP_CYCLE, MODEL3D_CLOSEUP_REST_GROWTH, MODEL3D_CLOSEUP_SKIN_RADII,
  MODEL3D_CLOSEUP_SOLID_RADII, MODEL3D_CLOSEUP_TZ, MODEL3D_CLOSEUP_TZ_MAX, MODEL3D_CLOSEUP_WINDOW, MODEL3D_PLACEMENT_ORDER,
  MODEL3D_SCALE_RANGE, MODEL3D_TZ_RANGE, closeupAmount, closeupInstance, closeupNearestTz, closeupPass, createModel3dRenderer,
  danceTransforms, frustumHalf, nearestTz, placementOffset, restingScale, scaledNearestTz,
} from '../src/visualizer/model3d-renderer.js';
import { BUILTIN_3D_MODELS, buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import {
  MODEL3D_IA_MAX_ITEM_BYTES, MODEL3D_SOURCE_LABELS, isBundledModel3d, loadLocalModel3dFile, loadModel3dMesh, packCards, resetModel3dCaches,
  searchModels3d,
} from '../src/visualizer/model3d-search.js';
import { MODEL3D_FALLBACK_MAX, createModel3dController, model3dCssBlend } from '../src/visualizer/model3d-controller.js';
import {
  MODEL3D_BLEND_CHOICES, MODEL3D_PLACEMENT_CHOICES, MODEL3D_RIG_ENERGY_CHOICES, MODEL3D_RIG_MODE_CHOICES, MODEL3D_TEXT,
} from '../src/visualizer/model3d-panel.js';
import { VJ_MODEL3D_COMPOSITE, composeSnapshot, snapshotLayers } from '../src/visualizer/vj-controls.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { BUILTIN_SHOWS, decodeShowCode, encodeShowCode } from '../src/visualizer/shows.js';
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
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const drain = async (rounds = 60) => {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
};
const MUSIC = Object.freeze({
  audio: { bass: 0.8, mid: 0.5, high: 0.4, level: 0.6 }, beat: { kick: 1, snare: 0.6, hat: 0.7, clock: 0.3 }, thump: 0.5,
});

/** Bone b's packed skin matrix (rows 0..2) as a column-major 4x4. */
function packedMatrix(packed, joint) {
  const m = new Float64Array(16);
  for (let row = 0; row < 3; row += 1) for (let col = 0; col < 4; col += 1) m[col * 4 + row] = packed[joint * 12 + row * 4 + col];
  m[15] = 1;
  return m;
}
/** Largest difference of a packed bone from the identity. */
function offIdentity(packed, joint) {
  let most = 0;
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 4; col += 1) most = Math.max(most, Math.abs(packed[joint * 12 + row * 4 + col] - (row === col ? 1 : 0)));
  }
  return most;
}
/** The rest world matrix of every bone (parents first, as the rig keeps them). */
function restWorlds(rig) {
  const worlds = [];
  rig.bones.forEach((bone, index) => {
    const local = mat4FromTrs(new Float64Array(16), bone.t, bone.r, bone.s);
    const placed = bone.pre ? mat4Multiply(new Float64Array(16), bone.pre, local) : local;
    worlds[index] = bone.parent >= 0 ? mat4Multiply(new Float64Array(16), worlds[bone.parent], placed) : placed;
  });
  return worlds;
}
const jointIndex = (rig, name) => rig.bones.find((bone) => bone.name === name).joint;

/* ---------------- Settings ---------------- */

test('settings: Scale, Placement, Layer blend, Rig motion and Rig energy, with their defaults; no Size setting', () => {
  const d = normalizeVisualizerExtras({});
  assert.deepEqual(
    [d.visualizer3dScale, d.visualizer3dPlacement, d.visualizer3dBlend, d.visualizer3dRigMode, d.visualizer3dRigEnergy],
    [75, 'stage', 'screen', 'live', 'normal'],
  );
  assert.equal('visualizer3dSize' in d, false);
  assert.equal('visualizer3dSize' in normalizeVisualizerExtras({ visualizer3dSize: 120, visualizer3dScale: 50 }), false);
  assert.deepEqual([VISUALIZER_3D_SCALE_MIN, VISUALIZER_3D_SCALE_MAX], [35, 150]);
  assert.deepEqual(
    [0, 34, 36, 62, 120, 125, 147, 150, 151, 500, '90', '135', 'x', null, undefined].map(normalizeVisualizer3dScale),
    [35, 35, 35, 60, 120, 125, 145, 150, 150, 150, 90, 135, 75, 75, 75],
  );
  for (let pct = 35; pct <= 150; pct += 5) assert.equal(normalizeVisualizer3dScale(pct), pct, 'every step kept');
  assert.deepEqual(VISUALIZER_3D_PLACEMENTS, ['center', 'stage', 'corners', 'perimeter']);
  assert.deepEqual(VISUALIZER_3D_PLACEMENT_CHOICES, ['shuffle', 'center', 'stage', 'corners', 'perimeter']);
  assert.deepEqual(VISUALIZER_3D_BLENDS, ['normal', 'screen', 'lighten']);
  assert.deepEqual(VISUALIZER_3D_BLEND_CHOICES, ['shuffle', 'normal', 'screen', 'lighten']);
  assert.deepEqual(VISUALIZER_3D_RIG_MODES, [
    'live', 'hardstyle',
    'fist_pump', 'robot_pop', 'side_groove', 'party_raise',
    'melbourne_shuffle', 'jumpstyle', 'hakken', 'muzz', 'disco_point', 'floss', 'running_man', 'headbang_thrash',
    'can_can_kick', 'side_kick_flare', 'charleston_twist', 'cossack_kick',
    'clip', 'blend', 'static',
  ]);
  assert.equal(normalizeVisualizerExtras({ visualizer3dRigMode: 'jumpstyle' }).visualizer3dRigMode, 'jumpstyle');
  assert.deepEqual(VISUALIZER_3D_RIG_ENERGIES, ['calm', 'normal', 'wild']);
  for (const [key, list, fallback] of [
    ['visualizer3dPlacement', VISUALIZER_3D_PLACEMENTS, 'stage'], ['visualizer3dBlend', VISUALIZER_3D_BLENDS, 'screen'],
    ['visualizer3dRigMode', VISUALIZER_3D_RIG_MODES, 'live'], ['visualizer3dRigEnergy', VISUALIZER_3D_RIG_ENERGIES, 'normal'],
  ]) {
    for (const id of [...list, 'shuffle']) assert.equal(normalizeVisualizerExtras({ [key]: id })[key], id, key);
    for (const bad of ['', 'Stage', 3, null, {}]) assert.equal(normalizeVisualizerExtras({ [key]: bad })[key], fallback, key);
    assert.ok(VISUALIZER_SHOW_SETTING_KEYS.includes(key), `${key} is part of a Show`);
  }
  assert.ok(VISUALIZER_SHOW_SETTING_KEYS.includes('visualizer3dScale'));
  // Built-in (the bundled animated models and the forms) and My 3D Folder come first and are on by default.
  assert.deepEqual(VISUALIZER_3D_SOURCES, ['builtin', 'user-pack', 'internet-archive', 'wikimedia', 'polyhaven']);
  assert.deepEqual(DEFAULT_VISUALIZER_3D_SOURCES, ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  assert.deepEqual([MODEL3D_SOURCE_LABELS.builtin, MODEL3D_SOURCE_LABELS['user-pack']], ['Built-in', 'My 3D Folder']);
  assert.equal('pack' in MODEL3D_SOURCE_LABELS, false, 'no separate Starter Pack');
  // My 3D Models keeps bundled cards (an old Starter Pack one is Built-in now) and the Animated flag (only when true).
  const saved = normalizeVisualizer3dSaved([
    { id: 'pack:cyber_dancer', source: 'pack', title: 'Cyber Beat-Bot', identifier: 'cyber_dancer.glb', animated: true },
    { id: 'user3d:mine.glb', source: 'user-pack', title: 'Mine', identifier: 'mine.glb', animated: 'yes' },
  ]);
  assert.deepEqual([saved[0].id, saved[0].source, saved[0].format], ['pack:cyber_dancer', 'builtin', 'glb']);
  assert.equal(saved[0].animated, true);
  assert.equal('animated' in saved[1], false);
  assert.equal(saved[1].source, 'user-pack');
});

test('Shows: 3D Showcase and Club / Wild keep the model out of the way; share codes carry the new keys', () => {
  const showcase = BUILTIN_SHOWS.find((show) => show.id === 'showcase_3d').settings;
  assert.deepEqual(
    [showcase.visualizer3dScale, showcase.visualizer3dBlend, showcase.visualizer3dPlacement, showcase.visualizer3dRigMode],
    [70, 'screen', 'stage', 'live'],
  );
  const club = BUILTIN_SHOWS.find((show) => show.id === 'club_wild').settings;
  assert.deepEqual(
    [club.visualizer3dScale, club.visualizer3dBlend, club.visualizer3dPlacement, club.visualizer3dRigMode],
    [70, 'screen', 'shuffle', 'shuffle'],
  );
  for (const show of BUILTIN_SHOWS) assert.deepEqual(normalizeVisualizerShowSettings(show.settings), { ...show.settings }, show.id);
  for (const pct of [35, 100, 105, 120, 145, 150]) {
    const round = decodeShowCode(encodeShowCode({ name: 'Mine', settings: { ...club, visualizer3dScale: pct } }));
    assert.equal(round.ok, true);
    assert.equal(round.settings.visualizer3dScale, pct, `share code keeps ${pct}%`);
  }
  const decoded = decodeShowCode(encodeShowCode({ name: 'Mine', settings: { ...club, visualizer3dRigEnergy: 'wild', visualizer3dScale: 40 } }));
  assert.equal(decoded.ok, true);
  assert.deepEqual(
    [decoded.settings.visualizer3dScale, decoded.settings.visualizer3dRigEnergy, decoded.settings.visualizer3dPlacement],
    [40, 'wild', 'shuffle'],
  );
});

/* ---------------- The real Forma models ---------------- */

test('the Starter Pack models: several part colors per vertex, not one color for all', () => {
  for (const [buffer, least] of [[DANCER, 4], [SKULL, 5]]) {
    const mesh = parseGlb(buffer);
    assert.ok(mesh.colors instanceof Float32Array);
    assert.equal(mesh.colors.length, mesh.vertexCount * 3);
    assert.equal(mesh.hasColor, true);
    const distinct = new Set();
    for (let at = 0; at < mesh.colors.length; at += 3) distinct.add([0, 1, 2].map((k) => mesh.colors[at + k].toFixed(2)).join());
    assert.ok(distinct.size >= least, `${distinct.size} colors`);
    assert.ok(mesh.colors.every((value) => value >= 0 && value <= 1));
  }
});

test('the Starter Pack models: named bones, normalized weights, bind space normalized (rest pose = identity) and the BeatGroove clip', () => {
  const dancer = parseGlb(DANCER);
  const skull = parseGlb(SKULL);
  const names = (mesh) => mesh.rig.bones.map((bone) => bone.name);
  for (const name of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'upper_arm_l', 'forearm_r', 'thigh_l', 'shin_r', 'antenna_l']) {
    assert.ok(names(dancer).includes(name), name);
  }
  for (const name of ['root', 'head', 'jaw', 'wing_inner_l', 'wing_outer_r', 'ring_1', 'ring_2']) assert.ok(names(skull).includes(name), name);
  for (const mesh of [dancer, skull]) {
    const { rig } = mesh;
    assert.ok(rig.bones.length <= MAX_MODEL3D_BONES);
    // Parents come first.
    rig.bones.forEach((bone, index) => assert.ok(bone.parent < index));
    assert.equal(mesh.joints.length, mesh.vertexCount * 4);
    assert.equal(mesh.weights.length, mesh.vertexCount * 4);
    for (let vertex = 0; vertex < mesh.vertexCount; vertex += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        const joint = mesh.joints[vertex * 4 + k];
        assert.ok(Number.isInteger(joint) && joint >= 0 && joint < rig.bones.length);
        sum += mesh.weights[vertex * 4 + k];
      }
      assert.ok(near(sum, 1, 1e-4), `vertex ${vertex}: ${sum}`);
    }
    // restWorld' * ibm' is the identity for every bone.
    const worlds = restWorlds(rig);
    rig.bones.forEach((bone, index) => {
      const product = mat4Multiply(new Float64Array(16), worlds[index], rig.ibm.subarray(bone.joint * 16, bone.joint * 16 + 16));
      product.forEach((value, at) => assert.ok(near(value, at % 5 === 0 ? 1 : 0, 1e-4), `${bone.name}[${at}] = ${value}`));
    });
    assert.equal(rig.animation.name, 'BeatGroove');
    assert.ok(near(rig.animation.duration, 2, 1e-6));
    assert.ok(rig.animation.tracks.length >= 8);
    for (const track of rig.animation.tracks) {
      assert.ok(['translation', 'rotation', 'scale'].includes(track.path));
      assert.equal(track.values.length, track.times.length * (track.path === 'rotation' ? 4 : 3));
    }
  }
});

/* ---------------- A small skinned glTF, built here ---------------- */

const qx = (angle) => [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
const qz = (angle) => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
function trs(t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) { return mat4FromTrs(new Float64Array(16), t, r, s); }
/** Inverse of an affine 4x4 with a rotation and uniform scale (column-major). */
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

/** A glTF with one skinned triangle on a two-bone chain under a turned,
 *  moved armature node, and a baked clip turning the second bone. */
function skinnedGltf({ jointCount = 2, armature = trs([0.5, 0, 0.2], qz(0.3), [1, 1, 1]), clipTurn = 0.8, animation = true } = {}) {
  const positions = [0.5, 1.6, 0.1, 0.9, 1.4, 0, 0.4, 1.1, 0.3];
  const joints = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  const weights = [1, 0, 0, 0, 0.5, 0.5, 0, 0, 1, 0, 0, 0];
  const restHips = mat4Multiply(new Float64Array(16), armature, trs([0, 1, 0]));
  const restSpine = mat4Multiply(new Float64Array(16), restHips, trs([0, 0.5, 0], qx(0.2)));
  const ibms = [affineInverse(restHips), affineInverse(restSpine)];
  while (ibms.length < jointCount) ibms.push(trs());
  const turn = qx(clipTurn);
  const chunks = [
    new Float32Array(positions), new Uint8Array(joints), new Float32Array(weights), new Float32Array(ibms.flatMap((m) => [...m])),
    new Float32Array([0, 1]), new Float32Array([...turn, ...turn]),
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
  const extraJoints = [];
  const nodes = [
    { name: 'body', mesh: 0, skin: 0, translation: [9, 9, 9] },
    { name: 'Armature', matrix: [...armature], children: [2] },
    { name: 'hips', translation: [0, 1, 0], children: [3] },
    { name: 'spine', translation: [0, 0.5, 0], rotation: qx(0.2) },
  ];
  for (let extra = 2; extra < jointCount; extra += 1) {
    extraJoints.push(nodes.length);
    nodes.push({ name: `petal_${extra}` });
  }
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1, ...extraJoints] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.2, 0.4, 0.9, 1] } }],
    skins: [{ joints: [2, 3, ...extraJoints], inverseBindMatrices: 3 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: jointCount, type: 'MAT4' },
      { bufferView: 4, componentType: 5126, count: 2, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: 2, type: 'VEC4' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  if (animation) {
    json.animations = [{
      name: 'Wave', samplers: [{ input: 4, output: 5, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 3, path: 'rotation' } }],
    }];
  }
  return {
    json, bin: bin.buffer, positions, joints, weights, armature, ibms, turn,
  };
}

test('bind space: a posed, skinned vertex in normalized space is exactly the raw skinned vertex, normalized', () => {
  const built = skinnedGltf();
  const mesh = parseGltfParts({ json: built.json, buffers: [built.bin] });
  const { rig } = mesh;
  assert.deepEqual(rig.bones.map((bone) => [bone.name, bone.parent]), [['hips', -1], ['spine', 0]]);
  assert.ok(rig.bones[0].pre, 'the armature node above the root is kept');
  // Rest: identity for both bones.
  const worlds = restWorlds(rig);
  rig.bones.forEach((bone, index) => {
    const product = mat4Multiply(new Float64Array(16), worlds[index], rig.ibm.subarray(bone.joint * 16, bone.joint * 16 + 16));
    product.forEach((value, at) => assert.ok(near(value, at % 5 === 0 ? 1 : 0, 1e-6), `${bone.name}[${at}] = ${value}`));
  });
  // Posed by the clip (the spine turned): raw skinning, by hand.
  const posedHips = mat4Multiply(new Float64Array(16), built.armature, trs([0, 1, 0]));
  const posedSpine = mat4Multiply(new Float64Array(16), posedHips, trs([0, 0.5, 0], built.turn));
  const rawSkins = [mat4Multiply(new Float64Array(16), posedHips, built.ibms[0]), mat4Multiply(new Float64Array(16), posedSpine, built.ibms[1])];
  const packed = evaluateRig(rig, { mode: 'clip', energy: 'normal', time: 0, beats: 0.5 });
  assert.equal(packed.length, MODEL3D_BONE_FLOATS);
  assert.equal(packed.length, 96 * 4);
  const { center, scale } = rig;
  for (let vertex = 0; vertex < 3; vertex += 1) {
    const raw = [0, 0, 0];
    const normal = [0, 0, 0];
    for (let k = 0; k < 4; k += 1) {
      const w = built.weights[vertex * 4 + k];
      if (!w) continue;
      const joint = built.joints[vertex * 4 + k];
      apply(rawSkins[joint], built.positions.slice(vertex * 3, vertex * 3 + 3)).forEach((value, axis) => { raw[axis] += w * value; });
      apply(packedMatrix(packed, mesh.joints[vertex * 4 + k]), mesh.positions.subarray(vertex * 3, vertex * 3 + 3))
        .forEach((value, axis) => { normal[axis] += mesh.weights[vertex * 4 + k] * value; });
    }
    raw.forEach((value, axis) => assert.ok(near(normal[axis], scale * (value - center[axis]), 1e-5), `vertex ${vertex} axis ${axis}`));
  }
  // The skinned mesh node's own place is not used (glTF): rest positions are the raw ones.
  assert.ok(near(mesh.positions[0], scale * (0.5 - center[0]), 1e-5));
  // One material color: no per-vertex colors (the old single color path).
  assert.equal('colors' in mesh, false);
  assert.deepEqual(mesh.color.map((v) => Number(v.toFixed(2))), [0.2, 0.4, 0.9]);
});

test('a skin with more than 32 joints, or a damaged one, shows the model unmoving as before', () => {
  for (const json of [
    skinnedGltf({ jointCount: 33 }),
    (() => { const built = skinnedGltf(); built.json.skins[0].joints = [2, 2]; return built; })(),
    (() => { const built = skinnedGltf(); built.json.skins[0].joints = [2, 99]; return built; })(),
    (() => { const built = skinnedGltf(); built.json.accessors[3].count = 1; return built; })(),
  ]) {
    const mesh = parseGltfParts({ json: json.json, buffers: [json.bin] });
    assert.ok(mesh.vertexCount === 3);
    assert.equal('rig' in mesh, false);
    assert.equal('joints' in mesh, false);
  }
  const plain = skinnedGltf();
  delete plain.json.skins;
  const mesh = parseGltfParts({ json: plain.json, buffers: [plain.bin] });
  assert.deepEqual(Object.keys(mesh).sort(), ['barycentric', 'color', 'hasColor', 'normals', 'positions', 'textureBlob', 'uvs', 'vertexCount']);
});

test('parser: duo and trio bone names (g1:hips, g2:hips) keep their performer in the key, so each dances its own routine', () => {
  const named = (second) => {
    const built = skinnedGltf({ jointCount: 4 });
    const { nodes } = built.json;
    const extra = nodes.filter((node) => /^petal_/.test(node.name));
    nodes.find((node) => node.name === 'hips').name = 'g1:hips';
    nodes.find((node) => node.name === 'spine').name = 'g1:spine';
    extra[0].name = second + 'hips';
    extra[1].name = second + 'spine';
    return parseGltfParts({ json: built.json, buffers: [built.bin] }).rig;
  };
  const duo = named('g2:');
  const keyOf = Object.fromEntries(duo.bones.map((bone) => [bone.name, bone.key]));
  assert.deepEqual(keyOf, { 'g1:hips': 'g1_hips', 'g1:spine': 'g1_spine', 'g2:hips': 'g2_hips', 'g2:spine': 'g2_spine' });
  // Were g2 the same performer as g1, its hips would dance g1's routine; as its own, a different one.
  const same = named('g1:');
  const options = { mode: 'live', energy: 'normal', time: 0, beats: 8.25, ...MUSIC };
  const apart = Float32Array.from(evaluateRig(duo, options));
  const together = Float32Array.from(evaluateRig(same, options));
  const hips = duo.bones.find((bone) => bone.name === 'g2:hips').joint;
  const lead = duo.bones.find((bone) => bone.name === 'g1:hips').joint;
  let most = 0;
  for (let at = hips * 12; at < hips * 12 + 12; at += 1) most = Math.max(most, Math.abs(apart[at] - together[at]));
  assert.ok(most > 0.01, `g2 dances its own routine (${most})`);
  assert.deepEqual(apart.subarray(lead * 12, lead * 12 + 12), together.subarray(lead * 12, lead * 12 + 12), 'g1 as before');
});

test('rigBoneKey and resetRigState: performer prefix edge cases and clean envelope reset', () => {
  assert.equal(rigBoneKey('g1:hips'), 'g1_hips');
  assert.equal(rigBoneKey('g2:upper_arm_l'), 'g2_upper_arm_l');
  assert.equal(rigBoneKey('g3:head'), 'g3_head');
  assert.equal(rigBoneKey('mixamorig:g2:hips'), 'g2_hips');
  assert.equal(rigBoneKey('p1_hips'), 'p1_hips');
  assert.equal(rigBoneKey('dancer2_hips'), 'dancer2_hips');
  assert.equal(rigBoneKey('CHAR_2_hips'), 'char_2_hips');
  assert.equal(rigBoneKey('person9_head'), 'person9_head');
  assert.equal(rigBoneKey('g10:hips'), 'g10_hips');
  assert.equal(rigBoneKey('p10_hips'), 'p10_hips');
  assert.equal(rigBoneKey('g0:hips'), 'g0_hips');
  assert.equal(isLiveBone('g10:hips'), true);
  assert.equal(isLiveBone('p10_hips'), true);
  assert.equal(isLiveBone('g0:hips'), true);
  // Non-performer namespaces and near-miss prefixes never falsely match.
  assert.equal(rigBoneKey('mixamorig:LeftArm'), 'leftarm');
  assert.equal(rigBoneKey('mixamorig1:hips'), 'hips');
  assert.equal(rigBoneKey('gl_hips'), 'gl_hips');
  assert.equal(isLiveBone('gl_hips'), false);

  // resetRigState clears smoothed audio envelopes so a switched model snaps to fresh audio.
  const { rig } = parseGlb(DANCER);
  const loud = { mode: 'live', energy: 'normal', time: 1, dt: 1 / 60, beats: 1.25, audio: { bass: 1, mid: 1, high: 1, level: 1 }, beat: { kick: 1, snare: 1, hat: 1 }, thump: 1 };
  const quiet = { mode: 'live', energy: 'normal', time: 1, dt: 1 / 60, beats: 1.25, audio: { bass: 0, mid: 0, high: 0, level: 0 }, beat: { kick: 0, snare: 0, hat: 0 }, thump: 0 };
  evaluateRig(rig, loud);
  const carried = Float32Array.from(evaluateRig(rig, quiet));
  resetRigState(rig);
  const fresh = Float32Array.from(evaluateRig(rig, quiet));
  const rawQuiet = Float32Array.from(evaluateRig(rig, { ...quiet, dt: undefined }));
  assert.deepEqual(fresh, rawQuiet, 'after resetRigState, first quiet frame snaps with no stale loud tail');
  let diff = 0;
  for (let i = 0; i < fresh.length; i += 1) diff = Math.max(diff, Math.abs(carried[i] - fresh[i]));
  assert.ok(diff > 0.005, `without reset, smoothed envelope carries over (${diff})`);
});

/* ---------------- The rig engine ---------------- */

test('evaluateRig: static is the bind pose; live moves the dancer with the music; energy scales it; clip without a clip moves live', () => {
  const { rig } = parseGlb(DANCER);
  assert.deepEqual(Object.keys(MODEL3D_RIG_MODES), VISUALIZER_3D_RIG_MODES);
  assert.equal(MODEL3D_RIG_MODES.live.label, 'Live Mix (all 16)');
  assert.equal(MODEL3D_RIG_MODES.hardstyle.label, 'Hardstyle Mix (8)');
  assert.equal(MODEL3D_RIG_MODES.jumpstyle.label, 'Jumpstyle');
  assert.equal(effectiveRigMode({ animation: null }, 'hardstyle'), 'hardstyle');
  assert.equal(effectiveRigMode({ animation: null }, 'jumpstyle'), 'jumpstyle');
  assert.deepEqual(Object.keys(MODEL3D_RIG_ENERGIES).map((id) => MODEL3D_RIG_ENERGIES[id].amplitude), [0.5, 1, 1.45]);
  const still = evaluateRig(rig, { mode: 'static', time: 3, ...MUSIC });
  for (let joint = 0; joint < MAX_MODEL3D_BONES; joint += 1) assert.equal(offIdentity(still, joint), 0);
  const moves = {};
  for (const energy of ['calm', 'normal', 'wild']) {
    const pose = evaluateRig(rig, { mode: 'live', energy, time: 2.3, beats: 4.6, ...MUSIC });
    assert.ok(pose.every(Number.isFinite));
    moves[energy] = offIdentity(pose, jointIndex(rig, 'upper_arm_l'));
    assert.ok(offIdentity(pose, jointIndex(rig, 'hips')) > 0.005, `${energy}: the hips move`);
    assert.ok(offIdentity(pose, jointIndex(rig, 'head')) > 0.005, `${energy}: the head moves`);
  }
  assert.ok(moves.calm < moves.normal && moves.normal < moves.wild, JSON.stringify(moves));
  for (let joint = rig.bones.length; joint < MAX_MODEL3D_BONES; joint += 1) assert.equal(offIdentity(evaluateRig(rig, { mode: 'live', time: 1, ...MUSIC }), joint), 0);
  // The baked clip and the blend differ from live and from each other.
  const clip = Float32Array.from(evaluateRig(rig, { mode: 'clip', time: 1, beats: 1.3, ...MUSIC }));
  const blend = Float32Array.from(evaluateRig(rig, { mode: 'blend', time: 1, beats: 1.3, ...MUSIC }));
  const live = Float32Array.from(evaluateRig(rig, { mode: 'live', time: 1, beats: 1.3, ...MUSIC }));
  assert.notDeepEqual(clip, live);
  assert.notDeepEqual(blend, clip);
  // The clip follows the beat: one loop is four beats (2 s at 120 BPM).
  assert.deepEqual(Float32Array.from(evaluateRig(rig, { mode: 'clip', time: 9, beats: 5.3 })), clip);
  // No clip: Baked clip and Blended move live.
  const noClip = { ...rig, animation: null };
  assert.equal(effectiveRigMode(noClip, 'clip'), 'live');
  assert.equal(effectiveRigMode(noClip, 'blend'), 'live');
  assert.equal(effectiveRigMode(rig, 'clip'), 'clip');
  assert.equal(effectiveRigMode(rig, 'nonsense'), 'live');
  assert.deepEqual(
    Float32Array.from(evaluateRig(noClip, { mode: 'clip', time: 1, beats: 1.3, ...MUSIC })),
    Float32Array.from(evaluateRig(noClip, { mode: 'live', time: 1, beats: 1.3, ...MUSIC })),
  );
  // Nothing at all to read: the identity, never NaN.
  const empty = evaluateRig(null, {});
  assert.equal(empty.length, MODEL3D_BONE_FLOATS);
  assert.equal(offIdentity(empty, 0), 0);
  assert.ok(evaluateRig(rig, { mode: 'live', time: Number.NaN, audio: { bass: Number.NaN }, beat: { kick: Infinity }, tempoFactor: -1 }).every(Number.isFinite));
});

test('evaluateRig: wings flap, the jaw opens on the kick, rings spin, and every shared bone name moves', () => {
  const { rig } = parseGlb(SKULL);
  const quiet = Float32Array.from(evaluateRig(rig, { mode: 'live', time: 0.4, beats: 0.5, audio: {}, beat: {} }));
  const loud = Float32Array.from(evaluateRig(rig, { mode: 'live', time: 0.4, beats: 0.5, ...MUSIC }));
  assert.ok(offIdentity(loud, jointIndex(rig, 'wing_inner_l')) > offIdentity(quiet, jointIndex(rig, 'wing_inner_l')));
  assert.ok(offIdentity(loud, jointIndex(rig, 'jaw')) > 0.05, 'the jaw opens on the kick');
  const ringAt = (time) => Float32Array.from(evaluateRig(rig, { mode: 'live', time, beats: 1, audio: {}, beat: {} }))
    .slice(jointIndex(rig, 'ring_1') * 12, jointIndex(rig, 'ring_1') * 12 + 12);
  assert.notDeepEqual(ringAt(1), ringAt(2), 'the ring keeps turning');
  // A made-up rig with every family of names, each bone on its own.
  const names = [
    'hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'shoulder_l', 'upper_arm_r', 'forearm_l', 'hand_r', 'thigh_l', 'shin_r', 'foot_l',
    'wing_inner_r', 'wing_outer_l', 'tail_2', 'fin_r', 'antenna_l', 'ring_3', 'petal_5', 'tentacle_2_3', 'piston_1', 'mixamorig:Head',
  ];
  const made = {
    bones: names.map((name, index) => ({
      name, key: name.toLowerCase().replace(/^.*:/, ''), joint: index, parent: -1, pre: null, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1],
    })),
    ibm: new Float64Array(names.length * 16).map((_, at) => (at % 16 % 5 === 0 ? 1 : 0)),
    animation: null,
  };
  const pose = evaluateRig(made, { mode: 'live', energy: 'wild', time: 1.7, beats: 3.3, ...MUSIC });
  names.forEach((name, index) => assert.ok(offIdentity(pose, index) > 1e-3, `${name} moves`));
  // Limbs never turn inside out: even wild and loud, a limb's turn stays short of a half turn
  // (an arm may pump overhead, about MODEL3D_RIG_MAX_TURN = 2.6 rad).
  const loudest = evaluateRig(made, {
    mode: 'live', energy: 'wild', time: 5.5, beats: 7.5, audio: { bass: 1, mid: 1, high: 1, level: 1 }, beat: { kick: 1, snare: 1, hat: 1 }, thump: 1,
  });
  names.forEach((name, index) => {
    if (/ring/.test(name)) return;
    const m = packedMatrix(loudest, index);
    const angle = Math.acos(Math.max(-1, Math.min(1, (m[0] + m[5] + m[10] - 1) / 2)));
    assert.ok(angle < Math.PI * 0.9, `${name}: ${angle}`);
    assert.ok(Math.hypot(m[12], m[13], m[14]) < 0.5, `${name} stays in place`);
  });
});

/* ---------------- The renderer ---------------- */

class GL3D extends FakeGL {
  constructor() {
    super();
    Object.assign(this, { DEPTH_TEST: 0x0b71, DEPTH_BUFFER_BIT: 0x100, TRIANGLES: 4, CULL_FACE: 0x0b44, LEQUAL: 0x0203 });
    this.constants = [];
    this.bound = [];
  }
  getUniformLocation(program, name) { return { name }; }
  uniformMatrix4fv(at, transpose, value) { this.uniforms.set(at.name, [...value]); }
  enable() {}
  depthFunc() {}
  depthMask() {}
  vertexAttrib4f(...args) { this.constants.push(args); }
  bindAttribLocation(program, at, name) { this.bound.push([at, name]); }
}
const frame = (time) => ({ time, dt: 1 / 30, still: false, ...MUSIC, zoom: 1 });

test('renderer: WebGL1-safe skinning (32 bones as 96 vec4 rows), vertex colors, and static meshes exactly as before', () => {
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(800, 450);
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  assert.equal(renderer.draw(frame(1), { style: 'original', dance: 'turntable' }), true);
  const vertex = gl.sources.find((entry) => entry.type === gl.VERTEX_SHADER).source;
  const fragment = gl.sources.find((entry) => entry.type === gl.FRAGMENT_SHADER).source;
  assert.doesNotMatch(vertex, /#version/, 'GLSL ES 1.00 on WebGL1');
  assert.match(vertex, /uniform vec4 u_bones\[96\];/);
  assert.doesNotMatch(vertex, /mat4 u_bones/);
  assert.match(vertex, /uniform float u_skinned;/);
  for (const line of ['attribute vec4 a_joints;', 'attribute vec4 a_weights;', 'attribute vec3 a_color;', 'varying vec3 v_color;']) assert.ok(vertex.includes(line), line);
  assert.match(vertex, /clamp\(floor\(j \+ 0\.5\), 0\.0, 31\.0\)/, 'bone indices clamped to 0..31');
  assert.match(vertex, /u_bones\[b \* 3\]/);
  assert.match(vertex, /if \(u_skinned > 0\.5\)/);
  assert.match(vertex, /vec3 p = displaced\(rest\);/, 'skinned before the morph');
  assert.match(fragment, /vec3 albedo = u_base_color \* v_color;/);
  assert.doesNotMatch(vertex + fragment, /[^\t\n\r -~]/);
  assert.deepEqual(gl.bound, [[0, 'a_pos']]);
  // Static: four buffers as ever, no skin, white constant colors.
  assert.equal(gl.buffers.size, 4);
  assert.deepEqual(gl.uniforms.get('u_skinned'), [0]);
  assert.equal(gl.uniforms.has('u_bones'), false);
  assert.deepEqual(gl.constants.slice(-3).map((args) => args.slice(1)), [[1, 1, 1, 1], [0, 0, 0, 0], [1, 0, 0, 0]]);
  assert.equal(renderer.last.skinned, false);
  // Rigged and colored: three more buffers, the bones uploaded, white base color.
  const dancer = parseGlb(DANCER);
  renderer.setMesh(dancer);
  renderer.draw(frame(2), { style: 'original', dance: 'turntable', rigMode: 'live', rigEnergy: 'wild' });
  assert.equal(gl.buffers.size, 7);
  assert.deepEqual(gl.uniforms.get('u_skinned'), [1]);
  assert.equal(gl.uniforms.get('u_bones').length, 96 * 4);
  assert.ok(gl.uniforms.get('u_bones').every(Number.isFinite));
  assert.deepEqual(gl.uniforms.get('u_base_color'), [1, 1, 1]);
  assert.deepEqual([renderer.last.skinned, renderer.last.rigMode], [true, 'live']);
  // Back to a plain model: the extra buffers go.
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  renderer.draw(frame(3), {});
  assert.equal(gl.buffers.size, 4);
  renderer.setMesh(dancer);
  renderer.draw(frame(4), {});
  renderer.destroy();
  assert.equal(gl.buffers.size, 0);
  assert.equal(gl.programs.size, 0);
});

test('renderer: Scale shrinks the model and keeps small ones further back; a rigged model keeps extra room from the lens', () => {
  assert.equal(MODEL3D_BASE_SCALE, 0.85);
  assert.ok(nearestTz(1, true) < nearestTz(1), 'swinging limbs: further back');
  assert.ok(near(nearestTz(1, true), nearestTz(1) - 0.25));
  assert.equal(scaledNearestTz(1), MODEL3D_TZ_RANGE[1]);
  assert.equal(scaledNearestTz(0.9), MODEL3D_TZ_RANGE[1]);
  assert.ok(scaledNearestTz(0.75) < MODEL3D_TZ_RANGE[1] && scaledNearestTz(0.35) < scaledNearestTz(0.75));
  const run = (params) => {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(1600, 900);
    renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
    renderer.draw(frame(1), { dance: 'flyby', ...params });
    return renderer.last;
  };
  const plain = run({});
  assert.deepEqual([plain.placement, plain.scale], ['center', 1], 'omitted: center, full size');
  const small = run({ scale: 0.5 });
  assert.ok(near(small.transform.sx / plain.transform.sx, 0.5, 1e-9));
  const smallest = run({ scale: 0.1 });
  assert.equal(smallest.scale, 0.35, 'clamped to 35%');
  for (let time = 0; time < 120; time += 0.37) {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(1600, 900);
    renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
    for (let step = 0; step < 3; step += 1) renderer.draw({ ...frame(time), dt: time / 3 }, { dance: 'deep_zoom', scale: 0.35 });
    for (const inst of renderer.last.transforms) assert.ok(inst.tz <= scaledNearestTz(0.35) + 1e-9);
  }
});

test('renderer: Scale 35..100% never takes a close-up pass and keeps the usual depths', () => {
  assert.deepEqual([...MODEL3D_SCALE_RANGE], [0.35, 1.5]);
  for (const scale of [0.35, 0.5, 0.75, 0.9, 1]) {
    assert.equal(closeupAmount(scale), 0, `${scale}`);
    assert.equal(restingScale(scale), scale, `${scale}: the size as before`);
  }
  for (const dance of ['groove', 'flyby', 'deep_zoom', 'trio_dance']) {
    for (const scale of [0.35, 0.75, 1]) {
      const renderer = createModel3dRenderer({ gl: new GL3D() });
      renderer.resize(1600, 900);
      renderer.setMesh(parseGlb(DANCER));
      for (let n = 0; n < 1200; n += 1) {
        renderer.draw({ ...frame(n / 10), dt: 0.1 }, { dance, scale, placement: 'center' });
        assert.equal(renderer.last.closeupEnvelope, 0, `${dance} ${scale}`);
        for (const t of renderer.last.transforms) {
          const size = Math.max(t.sx, t.sy, t.sz);
          assert.ok(t.tz <= MODEL3D_TZ_RANGE[1] + 1e-9 && t.tz <= scaledNearestTz(scale) + 1e-9, `${dance} ${scale}: ${t.tz}`);
          assert.ok(t.tz <= nearestTz(size, true) + 1e-9, `${dance} ${scale}: clear of the lens`);
        }
      }
      renderer.destroy();
    }
  }
});

test('closeupPass: brief, rare and smooth; only the lead copy; face, mid-section and feet in turn, leaving by alternate sides', () => {
  const out = {};
  assert.equal(closeupPass(5, 1, 0, out), out, 'into the given object');
  for (const closeup of [0, -1, Number.NaN]) {
    for (let spin = 0; spin < 200; spin += 0.37) assert.equal(closeupPass(spin, closeup).envelope, 0);
  }
  for (const badSpin of [-50, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const pass = closeupPass(badSpin, 1);
    assert.deepEqual([pass.envelope, pass.sweep, pass.fade], [0, 0, 1], `bad spin ${badSpin}`);
  }
  for (const slot of [1, 2, 4]) {
    for (let spin = 0; spin < 200; spin += 0.37) {
      const pass = closeupPass(spin, 1, slot);
      assert.deepEqual([pass.envelope, pass.sweep, pass.fade], [0, 0, 1], `slot ${slot}`);
    }
  }
  const steps = 40000;
  const span = MODEL3D_CLOSEUP_CYCLE * 6;
  let rest = 0;
  let prev = closeupPass(0, 1);
  const peaks = new Map();
  for (let n = 1; n <= steps; n += 1) {
    const spin = (n / steps) * span;
    const pass = closeupPass(spin, 1);
    if (pass.envelope === 0) rest += 1;
    for (const key of ['envelope', 'sweep', 'fade']) {
      assert.ok(pass[key] >= 0 && pass[key] <= 1, key);
      // Smooth while seen (it settles back to its depth faded out).
      if (pass.fade > 0 || prev.fade > 0) assert.ok(Math.abs(pass[key] - prev[key]) < 0.02, `${key} smooth at ${spin}`);
    }
    if (pass.envelope > 0.999) peaks.set(pass.index, [pass.focus, pass.dir]);
    prev = { ...pass };
  }
  assert.ok(rest / steps >= 0.75, `at the usual depth most of the time (${rest / steps})`);
  assert.ok(MODEL3D_CLOSEUP_CYCLE / 0.7 > 20 && MODEL3D_CLOSEUP_CYCLE / 0.7 < 26, 'one pass every 20..26 s at 120 BPM');
  assert.deepEqual([...peaks.entries()], [[0, [0, 1]], [1, [1, -1]], [2, [2, 1]], [3, [0, -1]], [4, [1, 1]], [5, [2, -1]]]);
  // Out past the side while fading; settles back unseen; fades back in at its spot.
  const at = (p) => closeupPass(MODEL3D_CLOSEUP_CYCLE * (1 - MODEL3D_CLOSEUP_WINDOW + MODEL3D_CLOSEUP_WINDOW * p), 1);
  assert.deepEqual([at(0.5).envelope, at(0.5).sweep, at(0.5).fade], [1, 0, 1], 'held close, in view');
  assert.ok(at(0.82).sweep > 0.99 && at(0.82).fade === 0, 'out past the edge, faded');
  assert.ok(at(0.885).envelope === 0 && at(0.885).fade < 0.01, 'back at its depth, unseen');
  assert.equal(at(1).fade, 1, 'faded back in at its spot');
});

test('renderer: Scale above 100% rests only a little bigger; the lead copy glides close, framed and out past the side, never at the lens', () => {
  assert.ok(near(closeupAmount(1.05), 0.1, 1e-12));
  assert.ok(near(closeupAmount(1.2), 0.4) && closeupAmount(1.5) === 1 && closeupAmount(3) === 1);
  assert.ok(near(restingScale(1.5), 1 + MODEL3D_CLOSEUP_REST_GROWTH) && restingScale(1.5) <= 1.2);
  assert.ok(near(MODEL3D_CLOSEUP_TZ, MODEL3D_CAMERA_Z - 0.78) && near(MODEL3D_CLOSEUP_TZ_MAX, MODEL3D_CAMERA_Z - 0.68));
  // Size-aware close-up ceiling always stays forward of nearestTz and clear of the 0.1 near plane.
  for (const s of [0.5, 0.85, 1.15, 1.5, 2.2]) {
    assert.ok(closeupNearestTz(s, false) > nearestTz(s, false), `solid ${s}: forward of safeTz`);
    assert.ok(closeupNearestTz(s, true) > nearestTz(s, true), `skinned ${s}: forward of safeTz`);
    assert.ok(closeupNearestTz(s, false) + MODEL3D_CLOSEUP_SOLID_RADII * s < MODEL3D_CAMERA_Z - 0.1, `solid ${s}: clear of near plane`);
    assert.ok(closeupNearestTz(s, true) + MODEL3D_CLOSEUP_SKIN_RADII * s < MODEL3D_CAMERA_Z - 0.1, `skinned ${s}: clear of near plane`);
  }
  const safeInst = closeupInstance({ tx: 0, ty: 0, tz: 0, alpha: 1 }, { envelope: 1, sweep: 0.5, fade: 1, focus: 99, dir: 1 }, 1, 1.5, 1, 16 / 9, true);
  assert.ok(Number.isFinite(safeInst.tx) && Number.isFinite(safeInst.ty) && Number.isFinite(safeInst.tz) && Number.isFinite(safeInst.alpha));
  const run = (scale, dance, placement, seconds = 100) => {
    const renderer = createModel3dRenderer({ gl: new GL3D() });
    renderer.resize(1600, 900);
    renderer.setMesh(parseGlb(DANCER));
    const lead = [];
    let others = -Infinity;
    for (let n = 0; n < seconds * 10; n += 1) {
      renderer.draw({ ...frame(n / 10), dt: 0.1 }, { dance, scale, placement });
      const { transforms, closeupEnvelope } = renderer.last;
      const t = transforms[0];
      const size = Math.max(t.sx, t.sy, t.sz);
      lead.push({ tz: t.tz, ty: t.ty, tx: t.tx, alpha: t.alpha, size, env: closeupEnvelope, spin: renderer.last.spin });
      for (const copy of transforms.slice(1)) others = Math.max(others, copy.tz);
      for (const copy of transforms) {
        const copySize = Math.max(copy.sx, copy.sy, copy.sz);
        assert.ok(copy.tz < MODEL3D_CLOSEUP_TZ_MAX + 1e-9, `${dance} ${scale}: ${copy.tz}`);
        assert.ok(MODEL3D_CAMERA_Z - copy.tz >= 0.68 - 1e-9, 'clear of the 0.1 near plane');
        assert.ok(copy.tz + MODEL3D_CLOSEUP_SKIN_RADII * copySize < MODEL3D_CAMERA_Z - 0.1 + 1e-9, 'limbs stay clear of the near plane');
      }
    }
    renderer.destroy();
    return { lead, others };
  };
  const plain = run(1, 'groove', 'center', 10).lead[0];
  for (const scale of [1.05, 1.2, 1.5]) {
    const { lead } = run(scale, 'groove', 'center');
    assert.ok(lead[0].size / plain.size <= 1.2 + 1e-9, `${scale}: rests at most 120% (${lead[0].size / plain.size})`);
    assert.ok(near(lead[0].size / plain.size, restingScale(scale), 1e-9));
    const resting = lead.filter((f) => f.env === 0);
    assert.ok(resting.length / lead.length >= 0.75, `${scale}: usual depth most of the time`);
    for (const f of resting) assert.ok(f.tz <= MODEL3D_TZ_RANGE[1] + 1e-9, `${scale}: ${f.tz}`);
    const closest = Math.max(...lead.map((f) => f.tz));
    const peak = lead.find((f) => f.tz === closest);
    assert.ok(closest > MODEL3D_TZ_RANGE[1] + 0.05, `${scale}: comes closer than before (${closest})`);
    assert.ok(closest < MODEL3D_CLOSEUP_TZ_MAX, `${scale}: ${closest}`);
    if (scale === 1.5) assert.ok(near(closest, closeupNearestTz(peak.size, true), 0.02), `full close-up at 150% (${closest})`);
    // Close in, the copy softens a little; out past the side, it is gone.
    assert.ok(peak.alpha > 0.5 && (scale < 1.5 || peak.alpha < 1), `${scale}: alpha ${peak.alpha}`);
    const { halfW } = frustumHalf(closest, 16 / 9);
    if (scale === 1.5) assert.ok(lead.some((f) => Math.abs(f.tx) > halfW && f.env > 0.9), 'slides out past the side');
  }
  // Each pass frames a different region: face (lowered), mid-section, feet (raised).
  const { lead } = run(1.5, 'groove', 'center', 80);
  const framing = new Map();
  for (const f of lead) {
    if (f.env < 0.999) continue;
    const pass = closeupPass(f.spin, 1);
    if (pass.sweep > 0) continue;
    framing.set(pass.focus, f.ty / f.size);
  }
  assert.deepEqual([...framing.keys()].sort(), [0, 1, 2]);
  assert.ok(framing.get(0) < -0.5 && framing.get(2) > 0.5 && Math.abs(framing.get(1)) < 0.25, JSON.stringify([...framing]));
  // Lower stage comes forward too; only the lead copy of a multi-copy dance passes.
  const stage = run(1.5, 'groove', 'stage', 30).lead;
  assert.ok(Math.max(...stage.map((f) => f.tz)) > 2.5);
  const trio = run(1.5, 'trio_dance', 'center', 30);
  assert.ok(Math.max(...trio.lead.map((f) => f.tz)) > 2.5 && trio.others <= MODEL3D_TZ_RANGE[1] + 1e-9, `${trio.others}`);
});

test('renderer: every placement keeps its spot (Lower stage low, Corners and Perimeter away from the middle); Center is the dance as before', () => {
  assert.deepEqual(MODEL3D_PLACEMENT_ORDER, ['center', 'stage', 'corners', 'perimeter']);
  assert.deepEqual(placementOffset('center', 3), { x: 0, y: 0, keep: 1 });
  assert.deepEqual(placementOffset('anything', 3), { x: 0, y: 0, keep: 1 });
  for (let spin = 0; spin < 400; spin += 0.7) {
    const stage = placementOffset('stage', spin);
    assert.ok(stage.y < -0.3 && Math.abs(stage.x) <= 0.3);
    const corner = placementOffset('corners', spin);
    assert.ok(Math.max(Math.abs(corner.x) / 0.6, Math.abs(corner.y) / 0.52) > 0.99, 'on the edge of the corner box, never through the middle');
    const ring = placementOffset('perimeter', spin);
    assert.ok(Math.hypot(ring.x / 0.64, ring.y / 0.56) > 0.99);
  }
  const at = (placement) => {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(1600, 900);
    renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
    renderer.draw(frame(1), { dance: 'turntable', ...(placement ? { placement } : {}) });
    return renderer.last;
  };
  const before = at(null);
  const center = at('center');
  assert.deepEqual(center.transforms, before.transforms);
  const expected = danceTransforms('turntable', before.spin, before.beats, MUSIC.audio, MUSIC.beat, 0, 16 / 9)[0];
  assert.ok(near(before.transform.tx, expected.tx) && near(before.transform.ty, expected.ty));
  const stage = at('stage');
  const { halfH } = frustumHalf(stage.transform.tz, 16 / 9);
  assert.equal(stage.placement, 'stage');
  assert.ok(stage.transform.ty < -0.3 * halfH, 'low on the stage');
  for (const placement of ['corners', 'perimeter']) {
    const last = at(placement);
    const half = frustumHalf(last.transform.tz, 16 / 9);
    assert.ok(Math.hypot(last.transform.tx / half.halfW, last.transform.ty / half.halfH) > 0.45, placement);
  }
});

/* ---------------- The packs ---------------- */

function packDeps() {
  const asked = [];
  return {
    asked,
    deps: {
      getLocalJson: async (url) => { asked.push(url); return MANIFEST; },
      getLocalArrayBuffer: async (url) => { asked.push(url); return /synth_skull/.test(url) ? SKULL.slice(0) : DANCER.slice(0); },
      getUserPackJson: async (url) => {
        if (url === '/api/v1/models3d-packs/manifest') return { version: 1, models: [] };
        asked.push(url);
        return {
          version: 1,
          models: [
            { id: 'user3d:my_robot.glb', title: 'My Robot', file: 'my_robot.glb', tags: [], animated: false },
            { id: 'user3d:x', title: 'Escape', file: '../secret.glb' },
            { id: 'user3d:dancer.glb', title: 'Dancer', file: 'dancer.glb', tags: ['dancer'], animated: true },
          ],
        };
      },
      getUserPackArrayBuffer: async (url) => { asked.push(url); return DANCER.slice(0); },
      getJson: async () => { throw new Error('no network in this test'); },
      getArrayBuffer: async () => { throw new Error('no network in this test'); },
    },
  };
}

test('Built-in: the bundled manifest becomes Animated cards ahead of the forms; a search narrows them; loading parses the rigged model', async () => {
  resetModel3dCaches();
  const { asked, deps } = packDeps();
  const all = await searchModels3d({ sources: ['builtin'], deps });
  assert.deepEqual(all.slice(0, 2).map((card) => [card.id, card.source, card.title, card.identifier, card.animated, card.bundled]), [
    ['pack:cyber_dancer', 'builtin', 'Cyber Beat-Bot', 'cyber_dancer.glb', true, true],
    ['pack:synth_skull', 'builtin', 'Synth Beat-Skull', 'synth_skull.glb', true, true],
  ]);
  assert.deepEqual(all.slice(2).map((card) => card.id), BUILTIN_3D_MODELS.map((card) => card.id), 'then the forms');
  assert.deepEqual(asked, ['/models3d/manifest.json']);
  // An old saved 'pack' source searches Built-in.
  assert.deepEqual((await searchModels3d({ sources: ['pack'], deps })).map((card) => card.id), all.map((card) => card.id));
  const skull = await searchModels3d({ sources: ['builtin'], query: 'skull', deps });
  assert.deepEqual(skull.map((card) => card.id), ['pack:synth_skull']);
  assert.equal(asked.length, 1, 'the bundled manifest is read once');
  const mesh = await loadModel3dMesh(skull[0], { deps });
  assert.deepEqual(asked.slice(1), ['/models3d/synth_skull.glb']);
  assert.ok(mesh.rig && mesh.colors);
  assert.equal(await loadModel3dMesh(skull[0], { deps }), mesh, 'cached');
  await assert.rejects(loadModel3dMesh({ id: 'pack:x', source: 'builtin', bundled: true, identifier: '../x.glb' }, { deps }));
  await assert.rejects(loadModel3dMesh({ id: 'pack:x', source: 'pack', identifier: '../x.glb' }, { deps }));
  // Built-in with the network sources: the others failing does not hide it.
  const mixed = await searchModels3d({ sources: ['builtin', 'user-pack', 'internet-archive'], deps });
  assert.ok(mixed.some(isBundledModel3d) && mixed.some((card) => card.source === 'builtin' && !isBundledModel3d(card)));
  assert.ok(mixed.some((card) => card.source === 'user-pack'));
  assert.deepEqual(packCards({ models: [{ file: 'a.glb' }, { file: 'a.glb' }, { file: '.b.glb' }, { file: 'c.stl' }, 'x'] }).map((card) => [card.id, card.source]), [['pack:a', 'builtin']]);
});

test('My 3D Folder: the app server\'s manifest (bad names dropped), loading through its route; nothing there is no models, never an error', async () => {
  resetModel3dCaches();
  const { asked, deps } = packDeps();
  const cards = await searchModels3d({ sources: ['user-pack'], deps });
  assert.deepEqual(cards.map((card) => [card.id, card.source, card.identifier, card.animated === true]), [
    ['user3d:my_robot.glb', 'user-pack', 'my_robot.glb', false],
    ['user3d:dancer.glb', 'user-pack', 'dancer.glb', true],
  ]);
  assert.deepEqual(asked, ['/api/v1/models3d/manifest']);
  const mesh = await loadModel3dMesh(cards[1], { deps });
  assert.equal(asked.at(-1), '/api/v1/models3d/dancer.glb');
  assert.ok(mesh.rig);
  for (const getUserPackJson of [async () => { throw new Error('offline'); }, async () => ({ version: 1, models: [] }), async () => null]) {
    assert.deepEqual(await searchModels3d({ sources: ['user-pack'], deps: { ...deps, getUserPackJson } }), []);
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(searchModels3d({ sources: ['user-pack'], deps, signal: controller.signal }), { name: 'AbortError' });
});

/* ---------------- The controller, panel and snapshot ---------------- */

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
const change = (node, value) => {
  node.value = value;
  node.dispatchEvent(new Event('change'));
};
const PACK_CARD = Object.freeze({
  id: 'pack:cyber_dancer', source: 'builtin', title: 'Cyber Beat-Bot', url: '', format: 'glb', identifier: 'cyber_dancer.glb', animated: true, bundled: true,
});

function makeFlow(settings = {}) {
  const saved = {};
  const draws = [];
  const dancer = parseGlb(DANCER);
  const flow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: true, ...settings }),
    saveSettings: (partial) => Object.assign(saved, partial),
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(11),
    clock: () => 0,
    deps: {
      searchModels3d: async () => [PACK_CARD, { id: 'builtin:torus_knot', source: 'builtin', title: 'Torus Knot', format: 'builtin' }],
      loadModel3dMesh: async (card) => (isBundledModel3d(card) ? dancer : buildBuiltinMesh(card.id)),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw(state, params) { draws.push(params); return true; },
      }),
    },
  });
  return { flow, saved, draws };
}

test('controller: draws with Scale, Placement and the rig settings; the Layer blend is the canvas\'s mix-blend-mode; panel controls save', async () => {
  const { flow, saved, draws } = makeFlow();
  flow.tick({ time: 0, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 0 });
  await drain();
  flow.tick({ time: 1, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 0.1 });
  const params = draws.at(-1);
  assert.deepEqual([params.scale, params.placement, params.rigMode, params.rigEnergy], [0.75, 'stage', 'live', 'normal']);
  assert.equal('size' in params, false, 'the old Size stays away');
  assert.equal(flow.canvas.style.mixBlendMode, 'screen');
  assert.equal(flow.blendMode, 'screen');
  const { panel } = flow;
  assert.equal(panel.scaleSlider.getAttribute('min'), '35');
  assert.equal(panel.scaleSlider.getAttribute('max'), '150');
  assert.equal(panel.scaleValue.textContent, '75%');
  assert.equal(panel.placementSelect.value, 'stage');
  assert.equal(panel.blendSelect.value, 'screen');
  change(panel.blendSelect, 'normal');
  assert.equal(saved.visualizer3dBlend, 'normal');
  assert.equal(flow.canvas.style.mixBlendMode, '');
  assert.equal(flow.blendMode, 'normal');
  change(panel.blendSelect, 'lighten');
  assert.ok(['plus-lighter', 'lighten'].includes(flow.canvas.style.mixBlendMode));
  change(panel.placementSelect, 'corners');
  change(panel.rigModeSelect, 'clip');
  change(panel.rigEnergySelect, 'wild');
  panel.scaleSlider.value = '50';
  panel.scaleSlider.dispatchEvent(new Event('input'));
  assert.equal('visualizer3dScale' in saved, false, 'dragging saves nothing');
  panel.scaleSlider.dispatchEvent(new Event('change'));
  assert.deepEqual(
    [saved.visualizer3dPlacement, saved.visualizer3dRigMode, saved.visualizer3dRigEnergy, saved.visualizer3dScale],
    ['corners', 'clip', 'wild', 50],
  );
  flow.tick({ time: 2, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 0.2 });
  assert.deepEqual([draws.at(-1).scale, draws.at(-1).placement, draws.at(-1).rigMode, draws.at(-1).rigEnergy], [0.5, 'corners', 'clip', 'wild']);
  // A profile change reaches them too, without saving back.
  flow.applySettings(normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dPlacement: 'perimeter', visualizer3dScale: 100 }));
  assert.deepEqual([flow.placement, flow.scale, flow.blend], ['perimeter', 100, 'screen']);
  flow.destroy();
});

test('controller: Shuffle placement, blend and rig roll a new one at each model change, never the same twice in a row', async () => {
  const { flow } = makeFlow({
    visualizer3dPlacement: 'shuffle', visualizer3dBlend: 'shuffle', visualizer3dRigMode: 'shuffle', visualizer3dRigEnergy: 'shuffle',
  });
  flow.tick({ time: 0, dt: 1 / 30, still: false, audio: {}, beat: {} }, { bars: 0 });
  await drain();
  const seen = { placement: [], blend: [], mode: [] };
  for (let change = 0; change < 12; change += 1) {
    await flow.next();
    await drain();
    seen.placement.push(flow.activePlacement);
    seen.blend.push(flow.blendMode);
    seen.mode.push(flow.activeRigMode);
  }
  for (const [kind, list] of Object.entries(seen)) {
    for (let at = 1; at < list.length; at += 1) assert.notEqual(list[at], list[at - 1], `${kind} repeated`);
    assert.ok(new Set(list).size >= 2, kind);
  }
  assert.ok(seen.placement.every((id) => VISUALIZER_3D_PLACEMENTS.includes(id)));
  assert.ok(seen.blend.every((id) => VISUALIZER_3D_BLENDS.includes(id)));
  assert.ok(seen.mode.every((id) => VISUALIZER_3D_RIG_MODES.includes(id) && id !== 'static'));
  flow.destroy();
});

test('panel: the new choices in American English, and an Animated badge on rigged models', async () => {
  assert.deepEqual(MODEL3D_PLACEMENT_CHOICES.map(([, label]) => label), ['Lower stage', 'Center', 'Corners', 'Perimeter', 'Shuffle']);
  assert.deepEqual(MODEL3D_BLEND_CHOICES.map(([, label]) => label), ['Screen (Holographic)', 'Normal (Solid)', 'Additive Glow', 'Shuffle']);
  assert.deepEqual(MODEL3D_BLEND_CHOICES.map(([id]) => id), ['screen', 'normal', 'lighten', 'shuffle']);
  assert.deepEqual(MODEL3D_RIG_MODE_CHOICES.map(([id]) => id), [...VISUALIZER_3D_RIG_MODES, 'shuffle']);
  assert.deepEqual(MODEL3D_RIG_MODE_CHOICES.map(([, label]) => label), [
    'Live Mix (all 16)', 'Hardstyle Mix (8)',
    'Club Fist-Pump', 'Robot Pop & Lock', 'Side-to-Side Groove', 'Hands-Up Party',
    'Melbourne Shuffle', 'Jumpstyle', 'Hakken', 'Muzz / Rave', 'Disco Point', 'The Floss', 'Running Man', 'Headbang Thrash',
    'Can-Can High-Kick', 'Side-Kick Flare', 'Charleston Swivel-Kick', 'Low Squat Kick',
    'Baked clip', 'Blended', 'Static', 'Shuffle',
  ]);
  assert.deepEqual(MODEL3D_RIG_ENERGY_CHOICES.map(([, label]) => label), ['Calm', 'Normal', 'Wild', 'Shuffle']);
  const words = Object.values(MODEL3D_TEXT).filter((value) => typeof value === 'string').join(' ');
  assert.doesNotMatch(words, /colour|centre|behaviour|favourite/i);
  const { flow } = makeFlow();
  await flow.search('dancer');
  const rows = flow.panel.results.children;
  const badges = (node) => node.children.filter((child) => /viz-3d-animated/.test(child.className));
  assert.equal(badges(rows[0]).length, 1, 'the rigged pack model');
  assert.equal(badges(rows[0])[0].textContent, 'Animated');
  assert.equal(badges(rows[1]).length, 0, 'a built-in form');
  await flow.playCard(PACK_CARD);
  assert.equal(flow.panel.nowAnimated.hidden, false);
  flow.add(0);
  assert.equal(flow.saved[0].animated, true);
  assert.equal(badges(flow.panel.savedList.children[0]).length, 1);
  flow.destroy();
});

test('snapshot (P): the 3D layer is mixed the way its Layer blend shows it', () => {
  assert.deepEqual({ ...VJ_MODEL3D_COMPOSITE }, { normal: 'source-over', screen: 'screen', lighten: 'lighter' });
  assert.equal(model3dCssBlend('screen'), 'screen');
  assert.equal(model3dCssBlend('normal'), 'normal');
  assert.ok(['plus-lighter', 'lighten'].includes(model3dCssBlend('lighten')));
  const canvas = (name) => ({ name, width: 640, height: 360, hidden: false, style: { opacity: '' } });
  for (const [blend, expected] of [['screen', 'screen'], ['lighten', 'lighter'], ['normal', 'source-over'], ['', 'source-over']]) {
    const calls = [];
    const ctx = {
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillRect() {},
      drawImage(source) { calls.push([source.name, ctx.globalCompositeOperation]); },
    };
    const layers = snapshotLayers({ canvas: canvas('scene'), model3dCanvas: canvas('model3d'), model3dBlend: blend });
    composeSnapshot(layers, { width: 640, height: 360, createCanvas: () => ({ getContext: () => ctx }) });
    assert.deepEqual(calls, [['scene', 'source-over'], ['model3d', expected]], blend);
    assert.equal(ctx.globalCompositeOperation, 'source-over', 'put back after');
  }
  const source = readFileSync(new URL('src/visualizer/vj-controls.js', root), 'latin1');
  assert.match(source, /model3dBlend: model3d\?\.blendMode/);
  // An error mid-draw still resets globalCompositeOperation to source-over.
  const failingCtx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillRect() {},
    drawImage(source) { if (source.name === 'model3d') throw new Error('tainted'); },
  };
  assert.throws(() => composeSnapshot(
    snapshotLayers({ canvas: canvas('scene'), model3dCanvas: canvas('model3d'), model3dBlend: 'screen' }),
    { width: 640, height: 360, createCanvas: () => ({ getContext: () => failingCtx }) },
  ));
  assert.equal(failingCtx.globalCompositeOperation, 'source-over');
});

test('review regressions: My 3D Folder sends X-WorldMedia-Token via controlRequest and never hits /api/proxy', async () => {
  resetModel3dCaches();
  resetControlSession();
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), headers: options.headers || {}, method: options.method || 'GET' });
    if (url === '/api/v1/session') {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { token: 'tok_test_phase5' } }) };
    }
    if (url === '/api/v1/models3d/manifest') {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: { version: 1, models: [{ id: 'user3d:bot.glb', title: 'Bot', file: 'bot.glb', animated: true }] } }),
      };
    }
    if (url === '/api/v1/models3d/bot.glb') {
      const bytes = new Uint8Array(DANCER.slice(0));
      return { ok: true, status: 200, blob: async () => ({ size: bytes.byteLength, arrayBuffer: async () => bytes.buffer }) };
    }
    if (url === '/models3d/manifest.json') {
      return { ok: true, status: 200, json: async () => MANIFEST };
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  try {
    const userCards = await searchModels3d({ sources: ['user-pack'] });
    assert.equal(userCards.length, 1);
    const mesh = await loadModel3dMesh(userCards[0]);
    assert.ok(mesh.rig && mesh.colors);
    const packList = await searchModels3d({ sources: ['builtin'] });
    assert.deepEqual(packList.filter(isBundledModel3d).map((card) => card.id), ['pack:cyber_dancer', 'pack:synth_skull']);
    assert.ok(isBundledModel3d(packList[0]) && isBundledModel3d(packList[1]), 'the bundled models first');
    assert.equal(calls.some((c) => c.url.includes('/api/proxy')), false, 'packs never route through the remote proxy');
    const manifestCall = calls.find((c) => c.url === '/api/v1/models3d/manifest');
    const glbCall = calls.find((c) => c.url === '/api/v1/models3d/bot.glb');
    assert.equal(manifestCall?.headers?.['X-WorldMedia-Token'], 'tok_test_phase5');
    assert.equal(glbCall?.headers?.['X-WorldMedia-Token'], 'tok_test_phase5');
    assert.deepEqual(packCards({ models: [{ file: 'a..b.glb' }, { file: 'ok.glb' }, { file: 'OK.glb' }] }).map((c) => c.identifier), ['ok.glb']);
  } finally {
    globalThis.fetch = origFetch;
    resetControlSession();
    resetModel3dCaches();
  }
});

test('review regressions: reflected joint matrices, >32 or 0 bones fallback, null audio/beat, antipodal slerp, and WebGL1 attribute cleanup', () => {
  // Reflected joint matrix (det < 0): restWorld * IBM still equals Identity.
  const built = skinnedGltf();
  const reflected = trs([0, 0.5, 0], qx(0.2), [-1, 1, 1]);
  built.json.nodes[3] = { name: 'spine', matrix: [...reflected] };
  const restHips = mat4Multiply(new Float64Array(16), built.armature, trs([0, 1, 0]));
  const restSpine = mat4Multiply(new Float64Array(16), restHips, reflected);
  // Inverse of reflected spine: S(-1,1,1) * R(-0.2) * T(0,-0.5,0) * restHips^-1
  const invLocal = mat4Multiply(new Float64Array(16), trs([0, 0, 0], qx(-0.2), [-1, 1, 1]), trs([0, -0.5, 0]));
  const invSpine = mat4Multiply(new Float64Array(16), invLocal, built.ibms[0]);
  const ibmView = built.json.bufferViews[3];
  new Float32Array(built.bin, ibmView.byteOffset + 16 * 4, 16).set(invSpine);
  const mesh = parseGltfParts({ json: built.json, buffers: [built.bin] });
  const worlds = restWorlds(mesh.rig);
  mesh.rig.bones.forEach((bone, index) => {
    const product = mat4Multiply(new Float64Array(16), worlds[index], mesh.rig.ibm.subarray(bone.joint * 16, bone.joint * 16 + 16));
    product.forEach((value, at) => assert.ok(near(value, at % 5 === 0 ? 1 : 0, 1e-5), `reflected ${bone.name}[${at}] = ${value}`));
  });
  // > 32 bones or 0 bones fall back cleanly to identity without throwing, and null audio/beat is safe.
  const tooMany = {
    bones: Array.from({ length: 33 }, (_, i) => ({
      name: `hips_${i}`, key: 'hips', joint: i, parent: -1, pre: null, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1],
    })),
    ibm: new Float64Array(33 * 16),
    animation: null,
  };
  for (const bad of [{ bones: [], ibm: new Float64Array(0), animation: null }, tooMany]) {
    const pose = evaluateRig(bad, { mode: 'live', time: 1, audio: null, beat: null });
    for (let joint = 0; joint < MAX_MODEL3D_BONES; joint += 1) assert.equal(offIdentity(pose, joint), 0);
  }
  const safePose = evaluateRig(mesh.rig, { mode: 'live', time: 1, audio: null, beat: null, tempoFactor: Number.NaN });
  assert.ok(safePose.every(Number.isFinite));
  // Buffer reuse for the same rig.
  assert.equal(evaluateRig(mesh.rig, { mode: 'live', time: 2, ...MUSIC }), safePose);
  // Antipodal quaternion shortest-path interpolation (q1 = -q0): halfway must stay at identity, never flip 180 deg.
  const antiRig = {
    bones: [{ name: 'only', key: 'only', joint: 0, parent: -1, pre: null, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }],
    ibm: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    animation: {
      name: 'Anti',
      duration: 1,
      tracks: [{ bone: 0, path: 'rotation', interpolation: 'LINEAR', times: new Float32Array([0, 1]), values: new Float32Array([0, 0, 0, 1, 0, 0, 0, -1]) }],
    },
  };
  assert.ok(offIdentity(evaluateRig(antiRig, { mode: 'clip', beats: 1 }), 0) < 1e-6);
  // WebGL1 shader defensive zero-weight fallback & disableVertexAttribArray on skinned -> static switch.
  class AttribGL extends GL3D {
    constructor() {
      super();
      this.disabled = [];
    }
    disableVertexAttribArray(at) { this.disabled.push(at); }
  }
  const gl = new AttribGL();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(640, 360);
  const dancer = parseGlb(DANCER);
  renderer.setMesh(dancer);
  renderer.draw(frame(1), { style: 'original', dance: 'turntable' });
  const vertex = gl.sources.find((entry) => entry.type === gl.VERTEX_SHADER).source;
  assert.match(vertex, /vec4 w = max\(a_weights, vec4\(0\.0\)\);/);
  assert.match(vertex, /if \(total > 0\.0001\)/);
  gl.disabled.length = 0;
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  renderer.draw(frame(2), { style: 'original', dance: 'turntable' });
  assert.ok(gl.disabled.length >= 3, 'optional attributes disabled when switching back to static');
  // A synthetic mesh with >32 bones falls back cleanly to static in the renderer too.
  renderer.setMesh({ ...dancer, rig: tooMany });
  renderer.draw(frame(3), { style: 'original', dance: 'turntable' });
  assert.deepEqual(gl.uniforms.get('u_skinned'), [0]);
  renderer.destroy();
});

/* ---------------- 3D Overlays audit: sources, notes, groups ---------------- */

const FRAME = (time) => ({ time, dt: 1 / 30, still: false, audio: {}, beat: {} });
const settleAll = () => drain(400);
const SKULL_CARD = Object.freeze({
  id: 'pack:synth_skull', source: 'builtin', title: 'Synth Beat-Skull', url: '', format: 'glb', identifier: 'synth_skull.glb', animated: true, bundled: true,
});
const USER_CARD = Object.freeze({
  id: 'user3d:dancer.glb', source: 'user-pack', title: 'Dancer', url: '', format: 'glb', identifier: 'dancer.glb', animated: true,
});
const USER_CARD_2 = Object.freeze({
  id: 'user3d:my_robot.glb', source: 'user-pack', title: 'My Robot', url: '', format: 'glb', identifier: 'my_robot.glb',
});
const IA_CARD = Object.freeze({ id: 'ia:big_dump', source: 'internet-archive', title: 'Big Dump', url: '', format: 'glb', identifier: 'big_dump' });
const sourceButton = (flow, id) => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === id);
const clickNode = (node) => node.dispatchEvent(new Event('click'));
const stlBytes = () => {
  const buffer = new ArrayBuffer(84 + 50);
  const view = new DataView(buffer);
  view.setUint32(80, 1, true);
  [[0, 0, 0], [2, 0, 0], [0, 2, 0]].forEach((vertex, corner) => vertex.forEach((value, axis) => view.setFloat32(84 + 12 + corner * 12 + axis * 4, value, true)));
  return buffer;
};

/** A controller with chosen sources: the real search over `searchDeps`
 *  (or `search`), every load recorded by source. */
function sourceFlow({
  sources, searchDeps, search = null, load = null, on = true, canPlay = () => true,
} = {}) {
  const loaded = [];
  const searches = [];
  const saved = {};
  const dancer = parseGlb(DANCER);
  const flow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({ visualizer3dOn: on, visualizer3dSources: sources }),
    saveSettings: (partial) => Object.assign(saved, partial),
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(5),
    clock: () => 0,
    canPlay,
    deps: {
      searchModels3d: async (options) => {
        searches.push(options.sources.slice());
        return search ? search(options) : searchModels3d({ ...options, deps: searchDeps });
      },
      loadModel3dMesh: async (card, options) => {
        // A bundled model (Built-in .glb) is told apart from a form.
        loaded.push(isBundledModel3d(card) ? 'bundled' : card.source);
        if (load) return load(card, options);
        if (card.source === 'builtin' && !isBundledModel3d(card)) return buildBuiltinMesh(card.id);
        if (card.source === 'local') return loadModel3dMesh(card, options);
        return dancer;
      },
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  return {
    flow, loaded, searches, saved, dancer,
  };
}

test('Search in without Built-in: starts with and advances through My 3D Folder models, never a built-in form', async () => {
  resetModel3dCaches();
  const { deps } = packDeps();
  const { flow, loaded, searches } = sourceFlow({ sources: ['user-pack'], searchDeps: deps });
  assert.deepEqual(flow.sources, ['user-pack']);
  flow.tick(FRAME(0), { bars: 0 });
  assert.equal(flow.loading, null, 'no built-in form while the chosen sources are searched');
  assert.equal(flow.active, null);
  await settleAll();
  assert.equal(flow.active?.source, 'user-pack', 'the first My 3D Folder model shows by itself');
  const seen = new Set([flow.active.id]);
  for (let step = 0; step < 6; step += 1) {
    await flow.next();
    await settleAll();
    assert.equal(flow.active.source, 'user-pack', `Next ${step}`);
    seen.add(flow.active.id);
  }
  assert.deepEqual([...seen].sort(), ['user3d:dancer.glb', 'user3d:my_robot.glb']);
  assert.equal(loaded.includes('builtin') || loaded.includes('bundled'), false, 'Built-in unchecked: never loaded');
  assert.ok(searches.length >= 2, 'an empty queue asks the chosen sources again');
  assert.ok(searches.every((list) => list.join() === 'user-pack'), 'only the chosen sources are searched');
  // Hiding both leaves the stage empty rather than forcing a built-in form.
  await flow.hide();
  await settleAll();
  assert.equal(flow.active?.source, 'user-pack');
  await flow.hide();
  await settleAll();
  assert.equal(flow.active, null);
  assert.equal(loaded.includes('builtin') || loaded.includes('bundled'), false);
  flow.destroy();
});

test('Search in with Built-in: the fast first paint is a built-in form, as before; Next reaches the bundled animated models', async () => {
  resetModel3dCaches();
  const { deps } = packDeps();
  // An old saved Starter Pack choice is Built-in now (once).
  const { flow, loaded } = sourceFlow({ sources: ['pack', 'builtin'], searchDeps: deps });
  assert.deepEqual(flow.sources, ['builtin']);
  flow.tick(FRAME(0), { bars: 0 });
  assert.equal(flow.loading?.source, 'builtin', 'shown at once while the search runs');
  await settleAll();
  assert.equal(flow.active.source, 'builtin');
  assert.equal(loaded[0], 'builtin');
  const seen = new Set();
  for (let step = 0; step < 10; step += 1) {
    await flow.next();
    await settleAll();
    assert.equal(flow.active.source, 'builtin', `Next ${step}`);
    seen.add(flow.active.id);
  }
  assert.ok(seen.has('pack:cyber_dancer') && seen.has('pack:synth_skull'), [...seen].join());
  assert.ok(loaded.includes('bundled'));
  flow.destroy();
});

test('a failed download without Built-in: the next queued model of the chosen sources, or a clean note; never a built-in form', async () => {
  resetModel3dCaches();
  const { flow, loaded } = sourceFlow({
    sources: ['user-pack', 'internet-archive'],
    search: async () => [IA_CARD, USER_CARD, USER_CARD_2],
    load: async (card) => {
      if (card.source === 'internet-archive' || card.id === 'pack:broken') throw new Error('offline');
      return parseGlb(DANCER);
    },
  });
  flow.tick(FRAME(0), { bars: 0 });
  await settleAll();
  assert.equal(flow.active?.source, 'user-pack', 'a failing first card gives way to the next one found');
  await flow.search('');
  await settleAll();
  const shownBefore = flow.active.id;
  assert.equal(await flow.playCard(IA_CARD), false);
  await settleAll();
  assert.equal(flow.active.source, 'user-pack', 'the next queued model of the chosen sources');
  assert.notEqual(flow.active.id, shownBefore);
  assert.equal(flow.status, 'failed');
  assert.equal(flow.panel.status.textContent, MODEL3D_TEXT.status.failed);
  // Nothing left in the queue: the model shown stays and the note says why.
  while (flow.queue.length) flow.queue.pop();
  const kept = flow.active.id;
  assert.equal(await flow.playCard(IA_CARD), false);
  await settleAll();
  assert.equal(flow.active.id, kept);
  assert.equal(flow.status, 'failed');
  assert.equal(loaded.includes('builtin'), false);
  // With Built-in chosen the built-in fallback is kept.
  flow.setSources(['user-pack', 'builtin', 'internet-archive']);
  await settleAll();
  assert.equal(await flow.playCard(IA_CARD), false);
  await settleAll();
  assert.equal(flow.active.source, 'builtin');
  assert.equal(isBundledModel3d(flow.active), false, 'a form made from maths');
  assert.equal(flow.status, 'failed');
  // A bundled Built-in .glb that fails falls back too (unlike a form, it is a file).
  assert.equal(await flow.playCard({ ...PACK_CARD, id: 'pack:broken', identifier: 'broken.glb' }), false);
  await settleAll();
  assert.equal(flow.active.source, 'builtin');
  assert.equal(isBundledModel3d(flow.active), false);
  assert.equal(flow.status, 'failed');
  flow.destroy();
});

test('clicking a "Search in" pill lists that source\'s models at once; settings and an off overlay do not search', async () => {
  resetModel3dCaches();
  const { deps } = packDeps();
  const { flow, searches, saved } = sourceFlow({ sources: ['user-pack'], searchDeps: deps });
  assert.equal(sourceButton(flow, 'pack'), undefined, 'no separate Starter Pack pill');
  flow.tick(FRAME(0), { bars: 0 });
  await settleAll();
  const before = searches.length;
  clickNode(sourceButton(flow, 'builtin'));
  assert.equal(flow.panel.searchNote.textContent, MODEL3D_TEXT.searching, 'searching straight away');
  await settleAll();
  assert.equal(searches.length, before + 1, 'one search, no extra refill');
  assert.deepEqual(flow.sources, ['builtin', 'user-pack']);
  assert.deepEqual(saved.visualizer3dSources, ['builtin', 'user-pack']);
  assert.ok(flow.results.some((card) => card.source === 'builtin' && !isBundledModel3d(card)), 'the forms');
  assert.ok(flow.results.some(isBundledModel3d), 'the bundled animated models, under Built-in');
  assert.ok(flow.results.some((card) => card.source === 'user-pack'));
  assert.equal(flow.panel.results.hidden, false);
  assert.equal(flow.panel.results.children.length, Math.min(12, flow.results.length));
  clickNode(sourceButton(flow, 'user-pack'));
  await settleAll();
  assert.ok(flow.results.length > 0 && flow.results.every((card) => card.source === 'builtin'), 'only Built-in listed');
  flow.destroy();

  // Nothing showing yet (an empty My 3D Folder): a pill click shows the first model found.
  const empty = { ...deps, getUserPackJson: async () => ({ version: 1, models: [] }) };
  const waiting = sourceFlow({ sources: ['user-pack'], searchDeps: empty });
  waiting.flow.tick(FRAME(0), { bars: 0 });
  await settleAll();
  assert.equal(waiting.flow.active, null);
  clickNode(sourceButton(waiting.flow, 'builtin'));
  await settleAll();
  assert.equal(waiting.flow.active?.source, 'builtin');
  waiting.flow.destroy();

  // Off, or before the notice: pills and profile changes only change the choice.
  for (const options of [{ on: false }, { on: true, canPlay: () => false }]) {
    const quiet = sourceFlow({ sources: ['user-pack'], searchDeps: deps, ...options });
    clickNode(sourceButton(quiet.flow, 'builtin'));
    quiet.flow.applySettings(normalizeVisualizerExtras({ visualizer3dOn: options.on, visualizer3dSources: ['wikimedia'] }));
    await settleAll();
    assert.equal(quiet.searches.length, 0, JSON.stringify(options));
    assert.deepEqual(quiet.flow.results, []);
    assert.deepEqual(quiet.flow.sources, ['wikimedia']);
    quiet.flow.destroy();
  }
});

test('Rig motion / Rig energy: a note under them while a static model shows, gone for an animated one', async () => {
  const { flow } = makeFlow();
  assert.equal(MODEL3D_TEXT.rigNote, 'Applies to Animated models (Built-in, My 3D Folder or any rigged .glb).');
  assert.equal(flow.panel.rigNote.textContent, MODEL3D_TEXT.rigNote);
  assert.match(flow.panel.rigNote.className, /viz-3d-rig-note/);
  assert.equal(flow.panel.rigNote.hidden, true, 'nothing showing yet');
  flow.setOn(true, { start: false });
  await flow.playCard({ id: 'builtin:torus_knot', source: 'builtin', title: 'Torus Knot', format: 'builtin' });
  assert.equal(flow.panel.rigNote.hidden, false, 'a static built-in form');
  await flow.playCard(PACK_CARD);
  assert.equal(flow.panel.rigNote.hidden, true, 'an animated Built-in model');
  await flow.playCard({ id: 'builtin:star_orb', source: 'builtin', title: 'Star Orb', format: 'builtin' });
  assert.equal(flow.panel.rigNote.hidden, false);
  flow.setOn(false);
  assert.equal(flow.panel.rigNote.hidden, true, 'off');
  const css = readFileSync(new URL('src/visualizer/visualizer.css', root), 'latin1');
  assert.match(css, /\.viz-3d-rig-note\[hidden\]/);
  assert.match(css, /\.viz-3d-userpack-note\[hidden\]/);
  flow.destroy();
});

test('My 3D Folder: an inline note says where the files go; searched alone and empty it says the folder has none yet', async () => {
  resetModel3dCaches();
  const { deps } = packDeps();
  const empty = { ...deps, getUserPackJson: async () => ({ version: 1, models: [] }) };
  const { flow } = sourceFlow({ sources: ['user-pack'], searchDeps: empty });
  const note = flow.panel.userPackNote;
  assert.equal(note.textContent, 'My 3D Folder: drop .glb files into WorldMediaWindows-data/models3d');
  assert.match(note.className, /viz-3d-userpack-note/);
  assert.equal(note.hidden, false);
  await flow.search('');
  assert.equal(flow.panel.searchNote.hidden, false);
  assert.equal(flow.panel.searchNote.textContent, 'No .glb files found in WorldMediaWindows-data/models3d yet.');
  assert.equal(MODEL3D_TEXT.userPackEmpty, flow.panel.searchNote.textContent);
  // With another source too, the general message.
  clickNode(sourceButton(flow, 'builtin'));
  await settleAll();
  assert.equal(note.hidden, false);
  await flow.search('zebra');
  assert.equal(flow.panel.searchNote.textContent, MODEL3D_TEXT.noResults);
  // My 3D Folder unchecked: the note goes.
  clickNode(sourceButton(flow, 'user-pack'));
  await settleAll();
  assert.deepEqual(flow.sources, ['builtin']);
  assert.equal(note.hidden, true);
  flow.destroy();
  // The default sources include My 3D Folder: the note shows.
  const { flow: defaults } = makeFlow();
  assert.equal(defaults.panel.userPackNote.hidden, false);
  defaults.destroy();
});

test('Internet Archive: items over 25 MB in all are left out; items without a usable size stay', async () => {
  assert.equal(MODEL3D_IA_MAX_ITEM_BYTES, 25 * 1024 * 1024);
  const docs = [
    { identifier: 'small_robot', title: 'Small Robot', item_size: 1048576 },
    { identifier: 'game_dump', title: 'Game Dump', item_size: 5368709120 },
    { identifier: 'num_big', title: 'Big As Number', item_size: 52428800 },
    { identifier: 'string_big', title: 'Big As Text', item_size: '52428800' },
    { identifier: 'just_fits', title: 'Just Fits', item_size: 25 * 1024 * 1024 },
    { identifier: 'one_over', title: 'One Over', item_size: 25 * 1024 * 1024 + 1 },
    { identifier: 'no_size', title: 'No Size' },
    { identifier: 'undef_size', title: 'Undef', item_size: undefined },
    { identifier: 'null_size', title: 'Null', item_size: null },
    { identifier: 'empty_size', title: 'Empty', item_size: '' },
    { identifier: 'zero_size', title: 'Zero', item_size: 0 },
    { identifier: 'nan_size', title: 'NaN', item_size: Number.NaN },
    { identifier: 'junk_size', title: 'Junk', item_size: 'n/a' },
  ];
  const asked = [];
  const deps = {
    getJson: async (url) => { asked.push(url); return { response: { docs } }; },
    getArrayBuffer: async () => { throw new Error('no download in this test'); },
  };
  const cards = await searchModels3d({ sources: ['internet-archive'], query: 'robot', deps });
  assert.deepEqual(
    cards.map((card) => card.identifier),
    ['small_robot', 'just_fits', 'no_size', 'undef_size', 'null_size', 'empty_size', 'zero_size', 'nan_size', 'junk_size'],
  );
  const url = new URL(asked[0]);
  assert.deepEqual(url.searchParams.getAll('fl[]'), ['identifier', 'title', 'item_size'], 'the query is unchanged');
});

test('Open .glb / .stl: a rigged .glb is Animated in the results row and Now showing; a static .stl is not', async () => {
  resetModel3dCaches();
  const dancerFile = { name: 'cyber_dancer.glb', size: DANCER.byteLength, arrayBuffer: async () => DANCER.slice(0) };
  const card = await loadLocalModel3dFile(dancerFile);
  assert.equal(card.animated, true);
  assert.equal(card.source, 'local');
  const stl = stlBytes();
  const stlFile = { name: 'bracket.stl', size: stl.byteLength, arrayBuffer: async () => stl };
  const flat = await loadLocalModel3dFile(stlFile);
  assert.equal('animated' in flat, false);
  const { flow } = sourceFlow({ sources: ['pack'], search: async () => [], on: false });
  assert.equal(await flow.loadFile(dancerFile), true);
  const badges = (node) => node.children.filter((child) => /viz-3d-animated/.test(child.className));
  assert.equal(flow.results[0].animated, true);
  assert.equal(badges(flow.panel.results.children[0]).length, 1, 'Animated badge in the results row');
  assert.equal(flow.panel.nowAnimated.hidden, false, 'and in Now showing');
  assert.equal(flow.panel.rigNote.hidden, true);
  assert.equal(await flow.loadFile(stlFile), true);
  assert.equal(badges(flow.panel.results.children[0]).length, 0, 'no badge on the .stl');
  assert.equal(badges(flow.panel.results.children[1]).length, 1);
  assert.equal(flow.panel.nowAnimated.hidden, true);
  assert.equal(flow.panel.rigNote.hidden, false);
  flow.destroy();
});

test('panel: four small headings group the settings, in American English', () => {
  const { flow } = makeFlow();
  const { panel } = flow;
  assert.deepEqual(panel.subheads.map((node) => node.textContent), ['Appearance', 'Stage & Blend', 'Rig Animation', 'Rotation & Sources']);
  for (const node of panel.subheads) assert.match(node.className, /viz-subhead viz-3d-subhead/);
  const kids = panel.more.children;
  const at = (node) => kids.findIndex((child) => child === node || child.descendants().includes(node));
  const [look, stage, rigHead, rotation] = panel.subheads.map(at);
  assert.ok(look >= 0 && look < stage && stage < rigHead && rigHead < rotation);
  const between = (low, high, nodes, label) => {
    for (const node of nodes) {
      const index = at(node);
      assert.ok(index > low && (high === undefined || index < high), `${label}: ${index}`);
    }
  };
  between(look, stage, [panel.styleSelect, panel.danceSelect, panel.morphSelect], 'Appearance');
  between(stage, rigHead, [panel.placementSelect, panel.blendSelect, panel.scaleSlider, panel.strengthSlider], 'Stage & Blend');
  between(rigHead, rotation, [panel.rigModeSelect, panel.rigEnergySelect, panel.rigNote], 'Rig Animation');
  between(rotation, undefined, [
    panel.poolButtons[0], panel.barsSelect, panel.sourceButtons[0], panel.userPackNote, panel.openButton, panel.input,
    panel.chipButtons[0], panel.results, panel.savedList,
  ], 'Rotation & Sources');
  assert.ok(at(panel.now) < look && at(panel.status) < look, 'Now showing stays on top');
  // The Folder note sits right under the Search in pills.
  const searchBox = kids[at(panel.userPackNote)];
  const inside = searchBox.children;
  assert.equal(inside.indexOf(panel.userPackNote), inside.findIndex((child) => child.descendants().includes(panel.sourceButtons[0])) + 1);
  const words = Object.values(MODEL3D_TEXT).filter((value) => typeof value === 'string').join(' ');
  assert.doesNotMatch(words, /colour|centre|behaviour|favourite|grey|licence|organis|customis|analys/i);
  assert.doesNotMatch(words, /[^\x00-\x7f]/);
  assert.match(readFileSync(new URL('src/visualizer/visualizer.css', root), 'latin1'), /\.viz-3d-subhead \{/);
  flow.destroy();
});

test('audit regressions: download fallback caps retries without Built-in and preserves active model', async () => {
  resetModel3dCaches();
  const broken = Array.from({ length: 10 }, (_, n) => ({
    id: `ia:broken_${n}`, source: 'internet-archive', title: `Broken ${n}`, url: '', format: 'glb', identifier: `broken_${n}`,
  }));
  const tried = [];
  const { flow } = sourceFlow({
    sources: ['user-pack', 'internet-archive'],
    search: async () => broken,
    load: async (card) => {
      tried.push(card.id);
      if (isBundledModel3d(card)) return parseGlb(DANCER);
      throw new Error('network failed');
    },
  });
  await flow.playCard(PACK_CARD);
  await flow.search('');
  assert.equal(flow.active.id, PACK_CARD.id);
  tried.length = 0;
  assert.equal(await flow.playCard(IA_CARD), false);
  await settleAll();
  assert.equal(tried.length, 1 + MODEL3D_FALLBACK_MAX, 'bounded to initial load plus MODEL3D_FALLBACK_MAX fallbacks');
  assert.equal(flow.active.id, PACK_CARD.id, 'previous active model stays intact');
  assert.equal(flow.loading, null);
  assert.equal(flow.status, 'failed');
  assert.equal(flow.panel.status.textContent, MODEL3D_TEXT.status.failed);
  assert.ok(flow.queue.length > 0, 'did not drain the entire queue');
  assert.equal(tried.some((id) => id.startsWith('builtin:')), false);
  // Multi-hop fallback (2 fail, 3rd succeeds) keeps the failure note alongside the fallback model.
  let hops = 0;
  const multi = sourceFlow({
    sources: ['user-pack', 'internet-archive'],
    search: async () => [broken[0], broken[1], SKULL_CARD],
    load: async (card) => {
      hops += 1;
      if (card.source === 'internet-archive') throw new Error('offline');
      return parseGlb(DANCER);
    },
  });
  await multi.flow.search('');
  multi.flow.queue.length = 0;
  multi.flow.queue.push(broken[0], SKULL_CARD);
  hops = 0;
  assert.equal(await multi.flow.playCard(IA_CARD), false);
  await settleAll();
  assert.equal(hops, 3);
  assert.equal(multi.flow.active?.id, SKULL_CARD.id);
  assert.equal(multi.flow.status, 'failed');
  flow.destroy();
  multi.flow.destroy();
});

test('audit regressions: source pills respect My 3D Models, abort rapid double-clicks, keep active on source off, and never load when off/paused/destroyed', async () => {
  resetModel3dCaches();
  const { deps } = packDeps();
  // 1. pool === 'saved' with saved models and nothing showing yet: pill click updates results without overriding My 3D Models.
  const savedFlow = createModel3dController({
    ...panelKit(),
    stage: new FakeNodeEl('div'),
    extras: normalizeVisualizerExtras({
      visualizer3dOn: false,
      visualizer3dPool: 'saved',
      visualizer3dSources: ['user-pack'],
      visualizer3dSaved: [PACK_CARD],
    }),
    size: () => ({ width: 640, height: 360 }),
    random: seededRandom(3),
    clock: () => 0,
    deps: {
      searchModels3d: async (options) => searchModels3d({ ...options, deps }),
      loadModel3dMesh: async () => parseGlb(DANCER),
      createModel3dRenderer: ({ canvas }) => ({
        canvas, failed: false, setMesh() {}, setArtworkUrl() {}, resize() {}, contextLost() {}, restore() {}, destroy() {}, clear() {},
        draw() { return true; },
      }),
    },
  });
  savedFlow.setOn(true, { start: false });
  assert.equal(savedFlow.active, null);
  clickNode(sourceButton(savedFlow, 'builtin'));
  await settleAll();
  assert.ok(savedFlow.results.some((card) => card.source === 'builtin'), 'search results still refresh');
  assert.equal(savedFlow.active, null, 'does not auto-start or override My 3D Models');
  assert.equal(savedFlow.loading, null);
  savedFlow.destroy();

  // 2. Rapid double pill click: first search is aborted and cannot race with or prematurely trigger playback ahead of the second.
  const pending = [];
  const signals = [];
  const rapid = sourceFlow({
    sources: ['user-pack'],
    search: ({ sources, signal }) => new Promise((resolve, reject) => {
      signals.push(signal);
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
      pending.push({ sources: sources.slice(), resolve });
    }),
  });
  clickNode(sourceButton(rapid.flow, 'builtin'));
  await Promise.resolve();
  assert.equal(signals.length, 1);
  clickNode(sourceButton(rapid.flow, 'wikimedia'));
  await Promise.resolve();
  assert.equal(signals.length, 2);
  assert.equal(signals[0].aborted, true, 'first search aborted cleanly');
  await settleAll();
  assert.equal(rapid.flow.active, null, 'aborted first search did not prematurely start playback while second is in flight');
  assert.equal(rapid.flow.loading, null);
  pending[1].resolve([PACK_CARD]);
  await settleAll();
  assert.equal(rapid.flow.active?.id, PACK_CARD.id, 'second search wins cleanly');
  assert.deepEqual(rapid.flow.results.map((card) => card.id), [PACK_CARD.id]);
  rapid.flow.destroy();

  // 3. Turning OFF the active model's source keeps it on screen gracefully until Next advances into the remaining sources.
  const swap = sourceFlow({ sources: ['user-pack', 'builtin'], searchDeps: deps });
  await swap.flow.playCard(USER_CARD);
  assert.equal(swap.flow.active.id, USER_CARD.id);
  clickNode(sourceButton(swap.flow, 'user-pack'));
  await settleAll();
  assert.equal(swap.flow.active.id, USER_CARD.id, 'currently showing model stays gracefully');
  assert.deepEqual(swap.flow.sources, ['builtin']);
  await swap.flow.next();
  await settleAll();
  assert.equal(swap.flow.active.source, 'builtin', 'Next advances into the newly selected sources');
  swap.flow.destroy();

  // 4. In-flight search finishing after setOn(false), destroy(), or canPlay() -> false never auto-loads a model.
  for (const stop of ['off', 'destroy', 'pause']) {
    let playable = true;
    let finish;
    const guard = sourceFlow({
      sources: ['user-pack'],
      canPlay: () => playable,
      search: () => new Promise((resolve) => { finish = resolve; }),
    });
    clickNode(sourceButton(guard.flow, 'builtin'));
    await Promise.resolve();
    if (stop === 'off') guard.flow.setOn(false);
    else if (stop === 'destroy') guard.flow.destroy();
    else playable = false;
    finish([PACK_CARD]);
    await settleAll();
    assert.equal(guard.loaded.length, 0, `${stop}: no auto-load`);
    assert.equal(guard.flow.active, null, `${stop}: stays empty`);
    guard.flow.destroy();
  }

  // 5. Switching away from user-pack only clears/replaces the empty-folder message cleanly.
  const emptySwitch = sourceFlow({
    sources: ['user-pack'],
    search: async () => [],
  });
  await emptySwitch.flow.search('');
  assert.equal(emptySwitch.flow.panel.searchNote.textContent, MODEL3D_TEXT.userPackEmpty);
  assert.equal(emptySwitch.flow.panel.userPackNote.hidden, false);
  clickNode(sourceButton(emptySwitch.flow, 'builtin'));
  await settleAll();
  assert.equal(emptySwitch.flow.panel.searchNote.textContent, MODEL3D_TEXT.noResults);
  clickNode(sourceButton(emptySwitch.flow, 'user-pack'));
  await settleAll();
  assert.deepEqual(emptySwitch.flow.sources, ['builtin']);
  assert.equal(emptySwitch.flow.panel.userPackNote.hidden, true);
  assert.equal(emptySwitch.flow.panel.searchNote.textContent, MODEL3D_TEXT.noResults);
  emptySwitch.flow.destroy();
});

/* ---------------- Files ---------------- */

test('phase 5 files: ASCII and CRLF; index.js does not grow; 3D packs stay out of packs/', () => {
  const files = [
    'src/visualizer/model3d-rig.js', 'src/visualizer/model3d-parser.js', 'src/visualizer/model3d-renderer.js', 'src/visualizer/model3d-search.js',
    'src/visualizer/model3d-panel.js', 'src/visualizer/model3d-controller.js', 'src/visualizer/vj-controls.js', 'src/visualizer/shows.js',
    'src/lib/visualizer-settings.js', 'src/visualizer/visualizer.css', 'worldmedia_models3d.py', 'worldmedia_server.py',
    'tests/visualizer-phase5-model3d-rig.test.js', 'tests_python/test_models3d.py',
  ];
  for (const file of files) {
    const text = readFileSync(new URL(file, root), 'latin1');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, file);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, `${file}: CRLF`);
  }
  const index = readFileSync(new URL('src/visualizer/index.js', root), 'latin1');
  assert.ok(index.split('\n').length - 1 <= 3268, 'index.js within its budget');
  assert.match(readFileSync(new URL('src/visualizer/model3d-search.js', root), 'latin1'), /MODEL3D_PACK_BASE = '\/models3d\/'/);
});
