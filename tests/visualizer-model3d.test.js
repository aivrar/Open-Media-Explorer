import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DEFAULT_VISUALIZER_3D_SOURCES, VISUALIZER_3D_BARS, VISUALIZER_3D_DANCES, VISUALIZER_3D_HIDDEN_MAX, VISUALIZER_3D_MORPHS, VISUALIZER_3D_SAVED_MAX,
  VISUALIZER_3D_SOURCES, VISUALIZER_3D_STYLES, VISUALIZER_PANEL_SECTIONS, normalizeVisualizer3dHidden, normalizeVisualizer3dOpacity,
  normalizeVisualizer3dSaved, normalizeVisualizer3dSources, normalizeVisualizerExtras,
} from '../src/lib/visualizer-settings.js';
import { getArrayBuffer, HttpError, HttpResponseTooLargeError } from '../src/lib/http.js';
import {
  MAX_MODEL3D_TRIANGLES, normalizeMesh, parseGlb, parseGltfParts, parseStl,
} from '../src/visualizer/model3d-parser.js';
import { BUILTIN_3D_MODELS, buildBuiltinMesh } from '../src/visualizer/model3d-builtin.js';
import {
  MODEL3D_CACHE_MAX, MODEL3D_PACK_MAX_MODELS, MODEL3D_QUICK_CHIPS, MODEL3D_SOURCE_LABELS, formatModel3dFolder, isSafeUserPackFile, loadLocalModel3dFile,
  loadModel3dMesh, model3dCacheIds, model3dFolderOf, packCards, resetModel3dCaches, searchModels3d,
} from '../src/visualizer/model3d-search.js';
import {
  MODEL3D_CAMERA_Z, MODEL3D_DANCES, MODEL3D_DANCE_ORDER, MODEL3D_FOV_BOOST_MAX, MODEL3D_FOV_DEG, MODEL3D_MORPH_ORDER, MODEL3D_STYLES, MODEL3D_STYLE_ORDER,
  MODEL3D_TZ_RANGE, MODEL3D_BASE_SCALE, createModel3dRenderer, danceTransform, danceTransforms, frustumHalf, nearestTz,
} from '../src/visualizer/model3d-renderer.js';
import { MODEL3D_ROOT_FOLDER, createModel3dController, model3dFolders } from '../src/visualizer/model3d-controller.js';
import { MODEL3D_BAR_CHOICES, MODEL3D_DANCE_CHOICES, MODEL3D_STYLE_CHOICES, MODEL3D_TEXT } from '../src/visualizer/model3d-panel.js';
import {
  VISUALIZER_OVERLAY_MOTIONS, VISUALIZER_OVERLAY_MOTION_SHUFFLE, normalizeVisualizerOverlayMotion,
} from '../src/lib/visualizer-settings.js';
import {
  OVERLAY_CINEMA_DEPTH_MAX, OVERLAY_CINEMA_MODES, OVERLAY_MOTION_MODES, OVERLAY_MOTION_ORDER, motionUv, overlayMotion, sheetPoint,
} from '../src/visualizer/overlay-motion.js';
import { createFlashGate, createOverlayLayer } from '../src/visualizer/overlay-layer.js';
import { createOverlayFavouritesState, createOverlayMotionState, withShaderOverlays } from '../src/visualizer/overlay-controller.js';
import {
  OVERLAY_MOTION_CHOICES, OVERLAY_TEXT as OVERLAY_PANEL_TEXT, buildOverlayPanel, overlayControls, showOverlaySwitches, wireOverlayPanel,
} from '../src/visualizer/overlay-panel.js';
import { PLAIN_BLEND } from '../src/visualizer/overlay-catalog.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL, FakeNodeEl, settle } from './helpers/visualizer-fakes.js';

/* 3D Overlays: the settings, the STL and GLB readers, the built-in forms,
   the search across sources, the WebGL renderer (on a recording context)
   and the panel's controller. No network, no GPU. */

const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;

/* ---------------- Model files made here ---------------- */

/** A binary STL of `triangles` ([[x,y,z] x 3] each). */
function binaryStl(triangles) {
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  const view = new DataView(buffer);
  view.setUint32(80, triangles.length, true);
  triangles.forEach((tri, index) => {
    const at = 84 + index * 50;
    view.setFloat32(at + 8, 1, true); // normal (0, 0, 1)
    tri.forEach((vertex, corner) => vertex.forEach((value, axis) => view.setFloat32(at + 12 + corner * 12 + axis * 4, value, true)));
  });
  return buffer;
}

const TRIANGLE = [[0, 0, 0], [2, 0, 0], [0, 2, 0]];

function asciiStl() {
  const text = [
    'solid sample',
    '  facet normal 0 0 1',
    '    outer loop',
    '      vertex 0 0 0',
    '      vertex 2 0 0',
    '      vertex 0 2 0',
    '    endloop',
    '  endfacet',
    'endsolid sample',
    '',
  ].join('\n');
  return new TextEncoder().encode(text).buffer;
}

const pad4 = (length) => (4 - (length % 4)) % 4;

/** A glTF 2.0 binary from `json` and the BIN chunk `bin` (Uint8Array). */
function glb(json, bin = null) {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = jsonBytes.length + pad4(jsonBytes.length);
  const binLength = bin ? bin.length + pad4(bin.length) : 0;
  const total = 12 + 8 + jsonLength + (bin ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  for (let at = 20 + jsonBytes.length; at < 20 + jsonLength; at += 1) out[at] = 0x20;
  if (bin) {
    const start = 20 + jsonLength;
    view.setUint32(start, binLength, true);
    view.setUint32(start + 4, 0x004e4942, true);
    out.set(bin, start + 8);
  }
  return out.buffer;
}

/** One indexed triangle under a parent node (translation) and a child node
 *  (90 degree turn about Z, scale 2), with a base color and a PNG texture. */
function sampleGlb() {
  const bin = new Uint8Array(36 + 8 + 8);
  const view = new DataView(bin.buffer);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => view.setFloat32(index * 4, value, true));
  [0, 1, 2].forEach((value, index) => view.setUint16(36 + index * 2, value, true));
  bin.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 44);
  const s = Math.SQRT1_2;
  return glb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ translation: [10, 0, 0], children: [1] }, { mesh: 0, rotation: [0, 0, s, s], scale: [2, 2, 2] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0.25, 1], baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 2, mimeType: 'image/png' }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 6 },
      { buffer: 0, byteOffset: 44, byteLength: 8 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  }, bin);
}

function checkMesh(mesh, what) {
  assert.ok(mesh.vertexCount > 0 && mesh.vertexCount % 3 === 0, `${what}: whole triangles`);
  assert.equal(mesh.positions.length, mesh.vertexCount * 3, what);
  assert.equal(mesh.normals.length, mesh.vertexCount * 3, what);
  assert.equal(mesh.uvs.length, mesh.vertexCount * 2, what);
  assert.equal(mesh.barycentric.length, mesh.vertexCount * 3, what);
  let radius = 0;
  for (let index = 0; index < mesh.vertexCount; index += 1) {
    const p = mesh.positions.subarray(index * 3, index * 3 + 3);
    const n = mesh.normals.subarray(index * 3, index * 3 + 3);
    assert.ok([...p, ...n, mesh.uvs[index * 2], mesh.uvs[index * 2 + 1]].every(Number.isFinite), `${what}: finite at ${index}`);
    radius = Math.max(radius, Math.hypot(p[0], p[1], p[2]));
    assert.ok(near(Math.hypot(n[0], n[1], n[2]), 1, 1e-3), `${what}: unit normal at ${index}`);
  }
  assert.ok(near(radius, 1, 1e-4), `${what}: radius 1 (${radius})`);
  for (let tri = 0; tri < mesh.vertexCount / 3; tri += 1) {
    assert.deepEqual([...mesh.barycentric.subarray(tri * 9, tri * 9 + 9)], [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  }
}

/* ---------------- Settings ---------------- */

test('3D Overlays settings: off by default, every value checked, Shuffle allowed, lists capped', () => {
  assert.ok(VISUALIZER_PANEL_SECTIONS.includes('model3d'));
  assert.deepEqual(VISUALIZER_PANEL_SECTIONS, ['scene', 'clips', 'shuffle', 'fx', 'ov', 'model3d', 'picture']);
  const d = normalizeVisualizerExtras({});
  assert.equal(d.visualizer3dOn, false);
  assert.deepEqual(d.visualizer3dSources, ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  assert.deepEqual(DEFAULT_VISUALIZER_3D_SOURCES, d.visualizer3dSources);
  assert.deepEqual([d.visualizer3dStyle, d.visualizer3dDance, d.visualizer3dMorph, d.visualizer3dPool, d.visualizer3dBars], ['chrome', 'shuffle', 'pulse', 'search', 16]);
  assert.deepEqual([d.visualizer3dOpacity, d.visualizer3dQuery, d.visualizer3dSaved, d.visualizer3dHidden], [90, '', [], []]);
  assert.equal('visualizer3dSize' in d, false, 'no Size setting');
  assert.equal('visualizer3dSize' in normalizeVisualizerExtras({ visualizer3dSize: 120 }), false, 'an old saved Size is dropped');
  assert.equal(normalizeVisualizerExtras({ visualizer3dOn: 'true' }).visualizer3dOn, false, 'only true turns it on');
  assert.equal(normalizeVisualizerExtras({ visualizer3dOn: true }).visualizer3dOn, true);
  // Sources: several, known ones, canonical order, never none.
  assert.deepEqual(normalizeVisualizer3dSources(['polyhaven', 'builtin', 'nope', 'builtin']), ['builtin', 'polyhaven']);
  assert.deepEqual(normalizeVisualizer3dSources([]), ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  assert.deepEqual(normalizeVisualizer3dSources('builtin'), ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  // An old saved Starter Pack choice ('pack') is Built-in now, once.
  assert.deepEqual(normalizeVisualizer3dSources(['pack', 'wikimedia']), ['builtin', 'wikimedia']);
  assert.deepEqual(normalizeVisualizer3dSources(['pack', 'builtin']), ['builtin']);
  assert.deepEqual(normalizeVisualizer3dSources([...VISUALIZER_3D_SOURCES]), [...VISUALIZER_3D_SOURCES]);
  // Look, Dance, Morph: each id or Shuffle.
  for (const [key, list, fallback] of [['visualizer3dStyle', VISUALIZER_3D_STYLES, 'chrome'], ['visualizer3dDance', VISUALIZER_3D_DANCES, 'shuffle'], ['visualizer3dMorph', VISUALIZER_3D_MORPHS, 'pulse']]) {
    for (const id of [...list, 'shuffle']) assert.equal(normalizeVisualizerExtras({ [key]: id })[key], id);
    for (const bad of ['', 'Chrome', 7, null]) assert.equal(normalizeVisualizerExtras({ [key]: bad })[key], fallback);
  }
  assert.equal(normalizeVisualizerExtras({ visualizer3dPool: 'saved' }).visualizer3dPool, 'saved');
  assert.equal(normalizeVisualizerExtras({ visualizer3dPool: 'mine' }).visualizer3dPool, 'search');
  assert.deepEqual(VISUALIZER_3D_BARS, [2, 4, 8, 16, 32]);
  assert.deepEqual(MODEL3D_BAR_CHOICES, [[2, '2 bars'], [4, '4 bars'], [8, '8 bars'], [16, '16 bars'], [32, '32 bars']]);
  for (const [input, expected] of [[2, 2], ['2', 2], [4, 4], ['4', 4]]) {
    assert.equal(normalizeVisualizerExtras({ visualizer3dBars: input }).visualizer3dBars, expected);
  }
  assert.equal(normalizeVisualizerExtras({ visualizer3dBars: '32' }).visualizer3dBars, 32);
  assert.equal(normalizeVisualizerExtras({ visualizer3dBars: 12 }).visualizer3dBars, 16);
  // Strength 30..100, steps of 5.
  assert.deepEqual([0, 30, 62, 100, 101, null].map(normalizeVisualizer3dOpacity), [30, 30, 60, 100, 100, 90]);
  assert.equal(normalizeVisualizerExtras({ visualizer3dQuery: `  ${'a'.repeat(200)} ` }).visualizer3dQuery.length, 120);
  // My 3D Models: well-formed, once each, at most 64; local files never kept.
  const saved = normalizeVisualizer3dSaved([
    { id: 'ia:skull', source: 'internet-archive', title: 'Skull', identifier: 'skull' },
    { id: 'ia:skull', source: 'internet-archive', title: 'Again' },
    { id: 'local:x.stl:12', source: 'local', title: 'Mine' },
    { id: 'wm:1', source: 'wikimedia', title: 'Bust', url: 'javascript:alert(1)' },
    { id: 'builtin:torus_knot', source: 'builtin', title: 'Torus Knot' },
    'nope',
  ]);
  assert.deepEqual(saved.map((card) => card.id), ['ia:skull', 'builtin:torus_knot']);
  assert.deepEqual(saved[0], {
    id: 'ia:skull', source: 'internet-archive', title: 'Skull', url: '', format: 'glb', identifier: 'skull',
  });
  assert.equal(saved[1].format, 'builtin');
  const many = Array.from({ length: 100 }, (_, n) => ({ id: `ph:m${n}`, source: 'polyhaven', title: `M${n}` }));
  assert.equal(normalizeVisualizer3dSaved(many).length, VISUALIZER_3D_SAVED_MAX);
  const hidden = normalizeVisualizer3dHidden(Array.from({ length: 300 }, (_, n) => `ph:h${n}`));
  assert.equal(hidden.length, VISUALIZER_3D_HIDDEN_MAX);
  assert.equal(hidden.at(-1), 'ph:h299', 'the newest kept');
  assert.deepEqual(normalizeVisualizer3dHidden(['a', 'a', 7, '']), ['a']);
});

/* ---------------- Binary downloads ---------------- */

test('getArrayBuffer: reads a binary answer, refuses one too large or failed', async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
  const ok = async () => ({
    ok: true, status: 200, headers: { get: (name) => (name === 'content-length' ? '4' : 'model/gltf-binary') }, arrayBuffer: async () => bytes,
  });
  const got = await getArrayBuffer('https://example.test/a.glb', { fetchImpl: ok });
  assert.equal(got.byteLength, 4);
  await assert.rejects(getArrayBuffer('https://example.test/a.glb', { fetchImpl: ok, maxBytes: 2 }), HttpResponseTooLargeError);
  const silent = async () => ({ ok: true, status: 200, headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(10) });
  await assert.rejects(getArrayBuffer('https://example.test/a.glb', { fetchImpl: silent, maxBytes: 5 }), HttpResponseTooLargeError, 'the read size counts too');
  const missing = async () => ({ ok: false, status: 404, statusText: 'Not Found', headers: { get: () => '' } });
  await assert.rejects(getArrayBuffer('https://example.test/a.glb', { fetchImpl: missing }), (error) => error instanceof HttpError && error.status === 404);
});

test('getArrayBuffer rewrites external URLs and cancels chunked overflow before buffering the body', async () => {
  const original = globalThis.window;
  const prefix = '/api/proxy?url=';
  globalThis.window = { WORLDMEDIA_PROXY: prefix, location: { origin: 'http://localhost' } };
  try {
    const url = 'https://archive.org/download/model/sample.glb';
    let cancelled = false;
    const stream = new ReadableStream({
      pull(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(getArrayBuffer(url, {
      maxBytes: 4,
      fetchImpl: async (request) => {
        assert.equal(request, prefix + encodeURIComponent(url));
        return new Response(stream);
      },
    }), HttpResponseTooLargeError);
    assert.equal(cancelled, true);
    const local = 'http://localhost/api/v1/assets/local';
    const controller = new AbortController();
    await assert.rejects(getArrayBuffer(local, {
      signal: controller.signal,
      async fetchImpl(request, { signal }) {
        assert.equal(request, local);
        return new Response(new ReadableStream({
          pull(body) {
            controller.abort();
            assert.equal(signal.aborted, true);
            body.enqueue(Uint8Array.of(1));
          },
        }));
      },
    }), { name: 'AbortError' });
  } finally {
    globalThis.window = original;
  }
});

/* ---------------- STL ---------------- */

test('parseStl: binary and ASCII files, centered at radius 1, normals and wireframe corners; damaged files refused cleanly', () => {
  for (const [what, buffer] of [['binary', binaryStl([TRIANGLE])], ['ASCII', asciiStl()]]) {
    const mesh = parseStl(buffer);
    checkMesh(mesh, what);
    assert.equal(mesh.vertexCount, 3, what);
    const r = Math.SQRT1_2;
    const expected = [-r, -r, 0, r, -r, 0, -r, r, 0];
    [...mesh.positions].forEach((value, index) => assert.ok(near(value, expected[index]), `${what} ${index}: ${value}`));
    assert.ok(near(mesh.normals[2], 1), `${what}: the face's normal`);
    assert.equal(mesh.textureBlob, null);
  }
  // A typed view works as well as its buffer.
  assert.equal(parseStl(new Uint8Array(binaryStl([TRIANGLE, TRIANGLE]))).vertexCount, 6);
  assert.throws(() => parseStl(new ArrayBuffer(0)), /empty/);
  assert.throws(() => parseStl(new Uint8Array(200).fill(7).buffer), /damaged/);
  assert.throws(() => parseStl(new TextEncoder().encode('solid nothing\nendsolid nothing\n').buffer), /no triangles/);
  assert.throws(() => parseStl('not a buffer'), Error);
  // A degenerate mesh (every point the same) is refused, not divided by zero.
  assert.throws(() => parseStl(binaryStl([[[1, 1, 1], [1, 1, 1], [1, 1, 1]]])), /size/);
});

test('normalizeMesh: huge meshes are thinned evenly, odd values made safe', () => {
  const triangles = MAX_MODEL3D_TRIANGLES + 5000;
  const positions = new Float32Array(triangles * 9);
  for (let tri = 0; tri < triangles; tri += 1) positions.set([tri, 0, 0, tri + 1, 0, 0, tri, 1, 0], tri * 9);
  const mesh = normalizeMesh({ positions });
  assert.equal(mesh.vertexCount, MAX_MODEL3D_TRIANGLES * 3);
  const odd = normalizeMesh({ positions: Float32Array.from([Number.NaN, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1]), color: [2, -1, 0.5] });
  assert.equal(odd.vertexCount, 3, 'a stray vertex dropped');
  assert.ok([...odd.positions].every(Number.isFinite));
  assert.deepEqual(odd.color, [1, 0, 0.5]);
});

test('parseStl skips degenerate facets, handles case and rejects corrupted facet boundaries', () => {
  const flat = [[9, 9, 9], [10, 9, 9], [11, 9, 9]];
  const binary = binaryStl([flat, TRIANGLE]);
  new Uint8Array(binary).set(new TextEncoder().encode('solid even with a binary header'));
  assert.equal(parseStl(binary).vertexCount, 3);
  const text = new TextDecoder().decode(asciiStl());
  assert.equal(parseStl(new TextEncoder().encode((text + text).toUpperCase())).vertexCount, 6);
  assert.throws(() => parseStl(new TextEncoder().encode(text.replace('vertex 2 0 0', 'vertex 2e 0 0'))), /invalid facet/);
  new DataView(binary).setUint32(80, 0xffffffff, true);
  assert.throws(() => parseStl(binary), /damaged|no triangles/);
});

/* ---------------- GLB ---------------- */

test('parseGlb: indexed triangles through the node tree (TRS), base color and embedded texture; Draco and damaged files refused', () => {
  const mesh = parseGlb(sampleGlb());
  checkMesh(mesh, 'glb');
  assert.equal(mesh.vertexCount, 3);
  const r = Math.SQRT1_2;
  // (1,0,0) scaled by 2, turned 90 degrees about Z and moved: the second corner ends up top right.
  const expected = [r, -r, 0, r, r, 0, -r, -r, 0];
  [...mesh.positions].forEach((value, index) => assert.ok(near(value, expected[index]), `${index}: ${value}`));
  assert.deepEqual(mesh.color.map((value) => Math.round(value * 100) / 100), [1, 0.5, 0.25]);
  assert.equal(mesh.hasColor, true);
  assert.ok(mesh.textureBlob instanceof Blob, 'the embedded picture');
  assert.equal(mesh.textureBlob.type, 'image/png');
  assert.equal(mesh.textureBlob.size, 8);
  // Draco: refused with a clear message.
  const draco = glb({
    asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'], meshes: [], buffers: [],
  });
  assert.throws(() => parseGlb(draco), /Compressed Draco GLB is not supported\./);
  const dracoPrimitive = glb({
    asset: { version: '2.0' }, meshes: [{ primitives: [{ attributes: { POSITION: 0 }, extensions: { KHR_draco_mesh_compression: {} } }] }],
  });
  assert.throws(() => parseGlb(dracoPrimitive), /Draco/);
  assert.throws(() => parseGlb(new ArrayBuffer(8)), /empty/);
  assert.throws(() => parseGlb(binaryStl([TRIANGLE])), /not a GLB/);
  // An accessor that points past its data: a clean error, never a read out of bounds.
  const bad = glb({
    asset: { version: '2.0' },
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 12 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 12 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
  }, new Uint8Array(12));
  assert.throws(() => parseGlb(bad), /out of range/);
});

test('glTF honors both offsets, stride, sparse positions, normalized UVs and nonuniform TRS', () => {
  const buffer = new ArrayBuffer(80);
  const data = new DataView(buffer);
  [[0, 0, 0], [1, 0, 0], [0, 1, 0]].forEach((p, i) => {
    p.forEach((v, c) => data.setFloat32(8 + i * 16 + c * 4, v, true));
  });
  [0, 0, 65535, 0, 0, 65535].forEach((v, i) => data.setUint16(52 + i * 2, v, true));
  data.setUint8(64, 2);
  data.setFloat32(72, 2, true); // Sparse vertex 2 becomes (0, 2, 0).
  const q = Math.SQRT1_2;
  const json = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: buffer.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 4, byteLength: 48, byteStride: 16 },
      { buffer: 0, byteOffset: 52, byteLength: 12 },
      { buffer: 0, byteOffset: 64, byteLength: 1 },
      { buffer: 0, byteOffset: 68, byteLength: 12 },
    ],
    accessors: [
      {
        bufferView: 0, byteOffset: 4, componentType: 5126, count: 3, type: 'VEC3',
        sparse: { count: 1, indices: { bufferView: 2, componentType: 5121 }, values: { bufferView: 3 } },
      },
      { bufferView: 1, componentType: 5123, count: 3, type: 'VEC2', normalized: true },
    ],
    nodes: [{ mesh: 0, translation: [5, 11, 2], rotation: [0, 0, q, q], scale: [2, 3, 1] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 } }] }],
  };
  const mesh = parseGlb(glb(json, new Uint8Array(buffer)));
  const [x0, y0, , x1, y1, , x2, y2] = mesh.positions;
  assert.ok(near(x0, x1) && near(y0, y2) && y1 > y0 && x2 < x0);
  assert.ok(near((x0 - x2) / (y1 - y0), 3));
  assert.deepEqual([...mesh.uvs], [0, 0, 1, 0, 0, 1]);
  json.accessors[0].byteOffset = -4;
  assert.throws(() => parseGltfParts({ json, buffers: [buffer] }), /out of range/);
  json.accessors[0].byteOffset = 4;
  json.accessors[0].count = 0xffffffff;
  assert.throws(() => parseGltfParts({ json, buffers: [buffer] }), /out of range/);
  const truncated = glb(json, new Uint8Array(buffer));
  new DataView(truncated).setUint32(8, truncated.byteLength + 4, true);
  assert.throws(() => parseGlb(truncated), /damaged/);
});

/* ---------------- Built-in forms ---------------- */

test('the six built-in 3D forms: made at once, normalized, kept; Live Album Art 3D takes the cover', () => {
  assert.equal(BUILTIN_3D_MODELS.length, 6);
  assert.deepEqual(BUILTIN_3D_MODELS.map((model) => model.id), [
    'builtin:morph_sculpture', 'builtin:torus_knot', 'builtin:crystal_gem', 'builtin:gyro_rings', 'builtin:star_orb', 'builtin:album_coin',
  ]);
  for (const model of BUILTIN_3D_MODELS) {
    const mesh = buildBuiltinMesh(model.id);
    checkMesh(mesh, model.title);
    assert.ok(mesh.vertexCount / 3 <= MAX_MODEL3D_TRIANGLES, model.title);
    assert.equal(buildBuiltinMesh(model.id), mesh, `${model.title}: made once`);
    assert.equal(model.source, 'builtin');
  }
  assert.equal(BUILTIN_3D_MODELS.find((model) => model.id === 'builtin:album_coin').usesArtwork, true);
  assert.equal(buildBuiltinMesh('builtin:album_coin').usesArtwork, true);
  assert.equal(buildBuiltinMesh('builtin:torus_knot').usesArtwork, false);
  assert.equal(buildBuiltinMesh('nope'), buildBuiltinMesh('builtin:morph_sculpture'));
  // The coin's front face: planar cover coordinates inside 0..1.
  const coin = buildBuiltinMesh('builtin:album_coin');
  assert.ok([...coin.uvs].every((value) => value >= -1e-6 && value <= 1 + 1e-6));
});

/* ---------------- Search ---------------- */

function fakeNetwork({ failPolyhaven = false } = {}) {
  const calls = [];
  const bin = new Map([['https://upload.wikimedia.org/a/Skull.stl', binaryStl([TRIANGLE])]]);
  return {
    calls,
    deps: {
      async getJson(url) {
        calls.push(url);
        if (url.startsWith('https://archive.org/advancedsearch.php')) {
          return { response: { docs: [{ identifier: 'skull_glb', title: 'Skull' }, { identifier: 'cat3d', title: ['Cat'] }, { identifier: 'bad id!' }] } };
        }
        if (url.startsWith('https://archive.org/metadata/')) {
          return { files: [{ name: 'big.glb', size: '20000000' }, { name: 'small.glb', size: '1000' }, { name: 'x.obj', size: '5' }] };
        }
        if (url.startsWith('https://commons.wikimedia.org/')) {
          return {
            query: {
              pages: {
                3: { pageid: 3, index: 3, title: 'File:Thing.obj', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Thing.obj', size: 100 }] },
                1: { pageid: 1, index: 1, title: 'File:Skull_bust.stl', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Skull.stl', size: 1000 }] },
                2: { pageid: 2, index: 2, title: 'File:Big.stl', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Big.stl', size: 9 * 1024 * 1024 }] },
              },
            },
          };
        }
        if (url === 'https://api.polyhaven.com/assets?type=models') {
          if (failPolyhaven) throw new Error('offline');
          return {
            skull_statue: { name: 'Skull Statue', tags: ['skull'], categories: ['props'], download_count: 5 },
            chair: { name: 'Chair', tags: ['furniture'], categories: [], download_count: 99 },
          };
        }
        if (url.startsWith('https://api.polyhaven.com/files/')) {
          return { gltf: { '1k': { glb: { url: 'https://dl.polyhaven.org/file/skull_statue_1k.glb', size: 900 } } } };
        }
        throw new Error(`unexpected ${url}`);
      },
      async getArrayBuffer(url) {
        calls.push(url);
        if (url.endsWith('.glb')) return sampleGlb();
        if (bin.has(url)) return bin.get(url);
        if (url.startsWith('https://upload.wikimedia.org/')) return binaryStl([TRIANGLE]);
        throw new Error(`unexpected ${url}`);
      },
    },
  };
}

test('searchModels3d: every chosen source in turn, each once, hidden ones left out; Wikimedia only small .stl files', async () => {
  resetModel3dCaches();
  const net = fakeNetwork();
  const all = await searchModels3d({ sources: [...VISUALIZER_3D_SOURCES], query: 'skull', deps: net.deps });
  assert.deepEqual(all.map((card) => card.id), ['ia:skull_glb', 'wm:1', 'ph:skull_statue', 'ia:cat3d'], 'interleaved, no built-in matches "skull"');
  assert.equal(all[1].title, 'Skull bust');
  assert.equal(all[1].format, 'stl');
  assert.equal(all[3].title, 'Cat');
  const ia = new URL(net.calls.find((url) => url.includes('advancedsearch')));
  assert.match(ia.searchParams.get('q'), /^format:"GL Transmission Format Binary" AND \(skull\)$/);
  assert.deepEqual(ia.searchParams.getAll('fl[]'), ['identifier', 'title', 'item_size']);
  assert.equal(ia.searchParams.get('sort[]'), 'downloads desc');
  assert.equal(ia.searchParams.get('output'), 'json');
  const wm = new URL(net.calls.find((url) => url.includes('commons.wikimedia.org')));
  assert.equal(wm.searchParams.get('gsrsearch'), 'filetype:3d skull');
  assert.equal(wm.searchParams.get('gsrnamespace'), '6');
  assert.equal(wm.searchParams.get('iiprop'), 'url|size|mime');
  // Hidden and limit.
  const fewer = await searchModels3d({
    sources: [...VISUALIZER_3D_SOURCES], query: 'skull', hidden: ['wm:1'], limit: 2, deps: net.deps,
  });
  assert.deepEqual(fewer.map((card) => card.id), ['ia:skull_glb', 'ph:skull_statue']);
  // Poly Haven's list is fetched once.
  assert.equal(net.calls.filter((url) => url.includes('assets?type=models')).length, 1);
  // Built-in only: matches, else all six; nothing fetched.
  const builtinOnly = fakeNetwork();
  assert.deepEqual((await searchModels3d({ sources: ['builtin'], query: 'crystal', deps: builtinOnly.deps })).map((card) => card.id), ['builtin:crystal_gem']);
  assert.equal((await searchModels3d({ sources: ['builtin'], query: 'zebra', deps: builtinOnly.deps })).length, 6);
  assert.equal((await searchModels3d({ sources: ['builtin'], deps: builtinOnly.deps })).length, 6);
  assert.equal(builtinOnly.calls.length, 0);
  // A source that fails is skipped.
  resetModel3dCaches();
  const shaky = fakeNetwork({ failPolyhaven: true });
  const rest = await searchModels3d({ sources: ['wikimedia', 'polyhaven'], query: 'skull', deps: shaky.deps });
  assert.deepEqual(rest.map((card) => card.id), ['wm:1']);
});

test('loadModel3dMesh: built-ins at once, downloads parsed (smallest .glb, .stl, Poly Haven .glb) and kept in a small recent cache', async () => {
  resetModel3dCaches();
  const net = fakeNetwork();
  assert.equal(await loadModel3dMesh(BUILTIN_3D_MODELS[1], { deps: net.deps }), buildBuiltinMesh('builtin:torus_knot'));
  const ia = await loadModel3dMesh({ id: 'ia:skull_glb', source: 'internet-archive', identifier: 'skull_glb' }, { deps: net.deps });
  assert.equal(ia.vertexCount, 3);
  assert.ok(net.calls.includes('https://archive.org/download/skull_glb/small.glb'), 'the smallest .glb under 10 MB');
  const ph = await loadModel3dMesh({ id: 'ph:skull_statue', source: 'polyhaven', identifier: 'skull_statue' }, { deps: net.deps });
  assert.equal(ph.vertexCount, 3);
  assert.ok(net.calls.includes('https://dl.polyhaven.org/file/skull_statue_1k.glb'));
  const card = (n) => ({ id: `wm:${n}`, source: 'wikimedia', url: `https://upload.wikimedia.org/a/m${n}.stl` });
  const first = await loadModel3dMesh(card(0), { deps: net.deps });
  const fetches = () => net.calls.filter((url) => url.endsWith('.stl')).length;
  const before = fetches();
  assert.equal(await loadModel3dMesh(card(0), { deps: net.deps }), first, 'kept');
  assert.equal(fetches(), before, 'not fetched again');
  for (let n = 1; n <= MODEL3D_CACHE_MAX; n += 1) await loadModel3dMesh(card(n), { deps: net.deps });
  assert.equal(model3dCacheIds().length, MODEL3D_CACHE_MAX);
  assert.ok(!model3dCacheIds().includes('wm:0'), 'the least recent went');
  await loadModel3dMesh(card(0), { deps: net.deps });
  assert.equal(fetches(), before + MODEL3D_CACHE_MAX + 1, 'fetched again once it had gone');
  await assert.rejects(loadModel3dMesh({ id: 'wm:x', source: 'wikimedia', url: 'https://evil.test/x.stl' }, { deps: net.deps }), /cannot be loaded/);
  await assert.rejects(loadModel3dMesh({ id: 'local:gone', source: 'local' }, { deps: net.deps }), /Open the file again/);
});

test('Poly Haven loads a split glTF and the texture its scene actually uses', async () => {
  resetModel3dCaches();
  const base = 'https://dl.polyhaven.com/file/ph-assets/Models/gltf/1k/ArmChair_01/';
  const bin = new Float32Array(TRIANGLE.flat()).buffer;
  const json = {
    asset: { version: '2.0' },
    buffers: [{ uri: 'ArmChair_01.bin', byteLength: bin.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: bin.byteLength }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 1 }] }],
    materials: [{}, { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ uri: 'textures/ArmChair_01_diff_1k.png' }],
  };
  const definition = new TextEncoder().encode(JSON.stringify(json)).buffer;
  const gltfUrl = base + 'ArmChair_01_1k.gltf';
  const textureUrl = base + json.images[0].uri;
  const bufferUrl = base + json.buffers[0].uri;
  const deps = {
    async getJson(url) {
      assert.equal(url, 'https://api.polyhaven.com/files/ArmChair_01');
      return {
        gltf: { '1k': { gltf: { url: gltfUrl, size: definition.byteLength, include: {
          [json.buffers[0].uri]: { url: bufferUrl, size: bin.byteLength },
          [json.images[0].uri]: { url: textureUrl, size: 1 },
        } } } },
      };
    },
    async getArrayBuffer(url, { maxBytes }) {
      assert.ok(maxBytes > 0);
      if (url === gltfUrl) return definition;
      if (url === bufferUrl) return bin;
      assert.equal(url, textureUrl);
      return Uint8Array.of(42).buffer;
    },
  };
  const mesh = await loadModel3dMesh({ id: 'ph:ArmChair_01', source: 'polyhaven' }, { deps });
  assert.equal(mesh.vertexCount, 3);
  assert.equal(mesh.textureBlob.type, 'image/png');
  assert.deepEqual(new Uint8Array(await mesh.textureBlob.arrayBuffer()), Uint8Array.of(42));
});

test('cancelling a Poly Haven search leaves the replacement search independent', async () => {
  resetModel3dCaches();
  let count = 0;
  const getJson = (_, { signal }) => {
    count += 1;
    if (count > 1) return Promise.resolve({ chair: { name: 'Chair' } });
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  };
  const controller = new AbortController();
  const options = { sources: ['polyhaven'], deps: { getJson, getArrayBuffer() {} } };
  const first = searchModels3d({ ...options, signal: controller.signal });
  await settle(() => count === 1);
  const second = searchModels3d(options);
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.deepEqual((await second).map(({ id }) => id), ['ph:chair']);
});

/* ---------------- Renderer ---------------- */

class GL3D extends FakeGL {
  constructor() {
    super();
    Object.assign(this, {
      DEPTH_TEST: 0x0b71, DEPTH_BUFFER_BIT: 0x100, TRIANGLES: 4, CULL_FACE: 0x0b44, LEQUAL: 0x0203, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303,
    });
    this.enabled = new Set();
    this.depthWrites = [];
    this.lastCount = 0;
  }
  // Every uniform has a location here (the fake reads only fragment sources).
  getUniformLocation(program, name) { return { name }; }
  uniformMatrix4fv(at, transpose, value) { this.uniforms.set(at.name, [...value]); }
  enable(name) { this.enabled.add(name); }
  depthFunc() {}
  depthMask(value) { this.depthWrites.push(value); }
  drawArrays(mode, first, count) { super.drawArrays(); this.lastCount = count; this.lastMode = mode; }
}

const frame = (time, extra = {}) => ({
  time, dt: 1 / 30, still: false, audio: { bass: 0.8, mid: 0.4, high: 0.2, level: 0.5 }, beat: { kick: 1, snare: 0, hat: 0.5, clock: 0.25 }, zoom: 1.1, ...extra,
});

test('createModel3dRenderer: lazy context, shaders, perspective camera, depth, dance, morph and look uniforms', () => {
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  assert.equal(renderer.gl, null, 'nothing made before the first draw');
  renderer.resize(800, 400);
  assert.equal(renderer.draw(frame(1), {}), false, 'no mesh: nothing drawn');
  assert.equal(gl.programs.size, 0);
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  assert.equal(renderer.draw(frame(1), {
    style: 'wireframe', dance: 'groove', morph: 'crystal', size: 1, opacity: 0.9, bars: 2.5,
  }), true);
  assert.equal(gl.programs.size, 1);
  assert.equal(gl.buffers.size, 4, 'positions, normals, uvs and corners');
  const vertex = gl.sources.find((entry) => entry.type === gl.VERTEX_SHADER).source;
  const fragment = gl.sources.find((entry) => entry.type === gl.FRAGMENT_SHADER).source;
  for (const name of ['u_morph', 'u_audio', 'u_beat', 'u_thump', 'u_phase', 'u_trip', 'a_bary']) assert.match(vertex, new RegExp(`\\b${name}\\b`));
  for (const name of ['u_style', 'u_has_tex', 'u_base_color', 'v_bary']) assert.match(fragment, new RegExp(`\\b${name}\\b`));
  assert.ok(gl.enabled.has(gl.DEPTH_TEST));
  assert.equal(gl.lastCount, buildBuiltinMesh('builtin:torus_knot').vertexCount);
  assert.deepEqual(gl.uniforms.get('u_style'), [1]);
  assert.deepEqual(gl.uniforms.get('u_morph'), [3]);
  assert.deepEqual(gl.uniforms.get('u_audio'), [0.8, 0.4, 0.2, 0.5]);
  assert.deepEqual(gl.uniforms.get('u_beat'), [1, 0, 0.5, 0.25]);
  assert.ok(gl.uniforms.get('u_thump')[0] > 0, 'the sub-bass zoom');
  assert.ok(near(gl.uniforms.get('u_alpha')[0], 0.9));
  assert.ok(near(gl.uniforms.get('u_phase')[0], 10), 'beats from the bar clock');
  // Perspective at any window shape: x is scaled by 1 / aspect.
  const proj = gl.uniforms.get('u_proj');
  const f = 1 / Math.tan((MODEL3D_FOV_DEG * Math.PI) / 360);
  assert.ok(near(proj[5], f) && near(proj[0], f / 2) && proj[11] === -1);
  renderer.resize(300, 600);
  renderer.draw(frame(2), { style: 'chrome' });
  assert.ok(near(gl.uniforms.get('u_proj')[0], f * 2));
  assert.equal(gl.depthWrites.at(-1), true, 'chrome writes depth');
  renderer.draw(frame(3), { style: 'hologram' });
  assert.equal(gl.depthWrites.at(-1), true, 'translucent surfaces also write depth');
  // Every look, dance and morph has its index.
  assert.deepEqual(MODEL3D_STYLE_ORDER, [
    'chrome', 'wireframe', 'hologram', 'thermal', 'glass', 'synthwave', 'gold', 'xray', 'comic', 'plasma', 'original',
  ]);
  assert.deepEqual(MODEL3D_STYLE_ORDER, [...VISUALIZER_3D_STYLES]);
  assert.deepEqual(MODEL3D_STYLE_ORDER.map((id) => MODEL3D_STYLES[id].label), [
    'Iridescent Chrome', 'Neon Wireframe', 'Hologram', 'Thermal', 'Liquid Glass', 'Synthwave Sunset', 'Molten Gold', 'Neon X-Ray', 'Comic Ink',
    'Cosmic Plasma', 'Original Color',
  ]);
  assert.deepEqual(MODEL3D_STYLE_ORDER.map((id) => MODEL3D_STYLES[id].index), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(MODEL3D_STYLE_CHOICES.length, 12);
  assert.deepEqual(MODEL3D_STYLE_CHOICES[0], ['shuffle', 'Shuffle']);
  MODEL3D_STYLE_ORDER.forEach((id, index) => {
    renderer.draw(frame(4 + index), { style: id });
    assert.deepEqual(gl.uniforms.get('u_style'), [index], id);
  });
  // One branch per stylized look; the cover blends into all but Original Color.
  for (const cut of ['0.5', '1.5', '2.5', '3.5', '4.5', '5.5', '6.5', '7.5', '8.5', '9.5']) {
    assert.match(fragment, new RegExp(`u_style < ${cut.replace('.', '\\.')}\\)`), `the branch below ${cut}`);
  }
  assert.match(fragment, /u_art > 0\.5 && u_style < 9\.5\)/);
  // Built-ins both WebGL1 and WebGL2 compile.
  assert.doesNotMatch(fragment, /\b(fwidth|round|dFdx|dFdy|trunc|roundEven|isnan|isinf)\s*\(/);
  assert.doesNotMatch(fragment, /[^\t\n\r -~]/, 'ASCII only');
  assert.deepEqual(MODEL3D_DANCE_ORDER, [...VISUALIZER_3D_DANCES]);
  assert.deepEqual(MODEL3D_MORPH_ORDER, ['pulse', 'wave', 'twist', 'crystal', 'morph', 'clean']);
  MODEL3D_MORPH_ORDER.forEach((id, index) => {
    renderer.draw(frame(4 + index), { morph: id });
    assert.deepEqual(gl.uniforms.get('u_morph'), [index]);
  });
  renderer.destroy();
  assert.equal(gl.programs.size, 0);
  assert.equal(gl.buffers.size, 0);
  assert.equal(gl.textures.size, 0);
  assert.equal(renderer.draw(frame(9), {}), false, 'nothing after destroy');
});

test('the dances: groove squashes on the kick, turntable spins plainly, every transform finite', () => {
  const groove = danceTransform('groove', 1, 0.5, { bass: 0 }, { kick: 1 }, 0);
  assert.ok(groove.sy > 1 && groove.sx < 1, 'squash and stretch');
  assert.ok(near(groove.sx * groove.sx * groove.sy, 1, 1e-9), 'volume kept');
  const turn = danceTransform('turntable', 2.5, 0, { bass: 0 }, {}, 0);
  assert.equal(turn.ry, 2.5);
  for (const dance of [...MODEL3D_DANCE_ORDER, 'unknown']) {
    for (const beats of [0, 0.3, 7.9, 1000]) {
      const t = danceTransform(dance, beats * 0.7, beats, { bass: Number.NaN }, { kick: 2 }, -1);
      assert.ok(Object.values(t).every(Number.isFinite), `${dance} at ${beats}`);
      assert.equal(t.slot, 0, `${dance} slot is initialized by the builder`);
    }
  }
});

test('the spin follows the tempo, eased; a still picture does not move it', () => {
  const run = (bpm) => {
    const renderer = createModel3dRenderer({ gl: new GL3D() });
    renderer.resize(100, 100);
    renderer.setMesh(buildBuiltinMesh('builtin:star_orb'));
    for (let n = 0; n < 120; n += 1) renderer.draw(frame(n / 30), { music: { bpm, live: true, clockState: 'locked' } });
    return renderer.last;
  };
  const fast = run(180);
  const slow = run(60);
  assert.ok(fast.spin > slow.spin * 1.8, `${fast.spin} vs ${slow.spin}`);
  assert.ok(fast.tempo > 1.4 && fast.tempo <= 1.55, `eased toward 1.5 (${fast.tempo})`);
  assert.ok(slow.tempo < 0.75 && slow.tempo >= 0.65);
  const renderer = createModel3dRenderer({ gl: new GL3D() });
  renderer.resize(100, 100);
  renderer.setMesh(buildBuiltinMesh('builtin:star_orb'));
  renderer.draw(frame(0, { still: true }), {});
  renderer.draw(frame(1, { still: true }), {});
  assert.equal(renderer.last.spin, 0);
});

test('Live Album Art 3D: the cover is laid on the coin; a cover that will not load or upload falls back cleanly', async () => {
  const gl = new GL3D();
  const asked = [];
  const renderer = createModel3dRenderer({ gl, loadImage: async (url) => { asked.push(url); return { width: 4, height: 4 }; } });
  renderer.resize(200, 200);
  renderer.setMesh(buildBuiltinMesh('builtin:album_coin'));
  renderer.draw(frame(0), { style: 'chrome' });
  renderer.setArtworkUrl('https://example.test/cover.jpg');
  await settle(() => renderer.artReady);
  assert.equal(renderer.artReady, true);
  assert.deepEqual(asked, ['https://example.test/cover.jpg']);
  assert.equal(gl.uploads, 1);
  renderer.draw(frame(1), { style: 'chrome' });
  assert.deepEqual(gl.uniforms.get('u_art'), [1]);
  renderer.setArtworkUrl('https://example.test/cover.jpg');
  assert.equal(asked.length, 1, 'the same cover is not loaded again');
  renderer.setArtworkUrl('');
  renderer.draw(frame(2), { style: 'chrome' });
  assert.deepEqual(gl.uniforms.get('u_art'), [0]);
  // Refused by its server, or a tainted picture: no cover, no error.
  const failing = createModel3dRenderer({ gl: new GL3D(), loadImage: async () => { throw new Error('blocked'); } });
  failing.resize(10, 10);
  failing.setMesh(buildBuiltinMesh('builtin:album_coin'));
  failing.setArtworkUrl('https://example.test/x.jpg');
  await settle(() => false, 5);
  assert.equal(failing.artReady, false);
  assert.equal(failing.draw(frame(0), {}), true);
  const taintedGl = new GL3D();
  taintedGl.texImage2D = () => { throw new Error('SecurityError'); };
  const tainted = createModel3dRenderer({ gl: taintedGl, loadImage: async () => ({}) });
  tainted.resize(10, 10);
  tainted.setMesh(buildBuiltinMesh('builtin:album_coin'));
  tainted.draw(frame(0), {});
  tainted.setArtworkUrl('https://example.test/y.jpg');
  await settle(() => false, 5);
  assert.equal(tainted.artReady, false);
  assert.equal(taintedGl.textures.size, 0, 'the half-made texture went');
  // Other addresses are never asked for.
  renderer.setArtworkUrl('javascript:alert(1)');
  await settle(() => false, 3);
  assert.equal(asked.length, 1);
  renderer.destroy();
});

test('artwork loads every cover by its address (never through the metadata proxy), anonymously, uploaded on the first draw', async () => {
  const OriginalImage = globalThis.Image;
  const requests = [];
  globalThis.Image = class {
    set src(url) {
      requests.push([url, this.crossOrigin]);
      queueMicrotask(() => this.onload?.());
    }
    removeAttribute() {}
  };
  const originalWindow = globalThis.window;
  globalThis.window = { WORLDMEDIA_PROXY: '/api/proxy?url=', location: new URL('http://localhost/index.html') };
  const gl = new GL3D();
  const r = createModel3dRenderer({ gl });
  try {
    const relay = '/api/v1/assets/cover';
    const external = 'https://archive.org/services/img/music';
    r.setArtworkUrl(relay);
    await settle(() => requests.length === 1);
    await settle(() => false, 5);
    assert.equal(r.gl, null, 'a cover never makes the context');
    assert.equal(r.artReady, false, 'held until the first draw');
    r.resize(32, 32);
    r.setMesh(buildBuiltinMesh('builtin:album_coin'));
    assert.equal(r.draw(frame(0), {}), true);
    assert.equal(r.artReady, true, 'uploaded on the first draw');
    assert.deepEqual(gl.uniforms.get('u_art'), [1]);
    r.setArtworkUrl(external);
    await settle(() => r.artReady);
    assert.deepEqual(requests, [[relay, 'anonymous'], [external, 'anonymous']]);
    r.setArtworkUrl('');
    assert.equal(gl.textures.size, 0);
  } finally {
    globalThis.window = originalWindow;
    r.destroy();
    globalThis.Image = OriginalImage;
  }
});

test('Original Color: a model\'s own texture is decoded once and used', async () => {
  const gl = new GL3D();
  let decodes = 0;
  const renderer = createModel3dRenderer({ gl, decodeBlob: async () => { decodes += 1; return {}; } });
  renderer.resize(64, 64);
  renderer.setMesh(parseGlb(sampleGlb()));
  renderer.draw(frame(0), { style: 'original' });
  await settle(() => renderer.hasTexture);
  renderer.draw(frame(1), { style: 'original' });
  assert.equal(decodes, 1);
  assert.deepEqual(gl.uniforms.get('u_has_tex'), [1]);
  assert.deepEqual(gl.uniforms.get('u_style'), [10]);
  assert.deepEqual(gl.uniforms.get('u_base_color').map((v) => Math.round(v * 100) / 100), [1, 0.5, 0.25]);
  // An untextured STL: the pearl fallback.
  renderer.setMesh(parseStl(binaryStl([TRIANGLE])));
  renderer.draw(frame(2), { style: 'original' });
  assert.deepEqual(gl.uniforms.get('u_plain'), [1]);
  assert.deepEqual(gl.uniforms.get('u_has_tex'), [0]);
  renderer.destroy();
  assert.equal(gl.textures.size, 0);
});

/* ---------------- Controller ---------------- */

function panelMakers() {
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
  return { el, selectField, checkField };
}

function fakeRenderer() {
  const made = [];
  const create = ({ canvas }) => {
    const renderer = {
      canvas, meshes: [], draws: [], art: [], destroyed: false, failed: false, size: null,
      setMesh(mesh) { this.meshes.push(mesh); },
      setArtworkUrl(url) { this.art.push(url); },
      resize(w, h) { this.size = [w, h]; },
      draw(state, params) { this.draws.push(params); return true; },
      contextLost() {},
      restore() {},
      destroy() { this.destroyed = true; },
    };
    made.push(renderer);
    return renderer;
  };
  return { made, create };
}

function rig({
  settings = {}, search = null, load = null, seed = 7, size = () => ({ width: 640, height: 360 }), canPlay = () => true,
  getArtworkUrl = () => 'https://example.test/cover.png', resolveArtworkUrl = null, packsDeps = null,
} = {}) {
  const { el, selectField, checkField } = panelMakers();
  const body = new FakeNodeEl('div');
  const stage = new FakeNodeEl('div');
  const saved = {};
  const summaries = [];
  const renderers = fakeRenderer();
  const searches = [];
  let wakes = 0;
  let clockMs = 0;
  const flow = createModel3dController({
    el,
    selectField,
    checkField,
    section: { body },
    stage,
    listen: (target, name, fn) => target.addEventListener(name, fn),
    summarize: (id, text) => summaries.push([id, text]),
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => Object.assign(saved, partial),
    size,
    getArtworkUrl,
    resolveArtworkUrl,
    wake: () => { wakes += 1; },
    canPlay,
    random: seededRandom(seed),
    clock: () => clockMs,
    deps: {
      searchModels3d: async (options) => {
        searches.push(options);
        return search ? search(options) : BUILTIN_3D_MODELS.slice();
      },
      ...(load ? { loadModel3dMesh: load } : {}),
      createModel3dRenderer: renderers.create,
      ...(packsDeps ? { packsDeps } : {}),
    },
  });
  return {
    flow, body, stage, saved, summaries, renderers, searches,
    advance(ms) { clockMs += ms; },
    get clock() { return clockMs; },
    get wakes() { return wakes; },
  };
}

const click = (node) => node.dispatchEvent(new Event('click'));
const change = (node, value) => {
  if (typeof value === 'boolean') node.checked = value;
  else node.value = value;
  node.dispatchEvent(new Event('change'));
};

test('the controller: off by default, nothing made, searched or drawn', async () => {
  const r = rig();
  const { flow } = r;
  assert.equal(flow.on, false);
  assert.equal(flow.canvas, null);
  assert.equal(flow.renderer, null);
  for (let n = 0; n < 5; n += 1) flow.tick(frame(n), { bars: n });
  await settle(() => false, 3);
  assert.equal(flow.canvas, null, 'no canvas');
  assert.equal(r.renderers.made.length, 0, 'no renderer');
  assert.equal(r.searches.length, 0, 'no search');
  assert.equal(r.stage.children.length, 0);
  assert.equal(flow.panel.more.hidden, true, 'only the switch while off');
  assert.deepEqual(flow.panel.barsSelect.children.map((opt) => [opt.value, opt.textContent]), [
    ['2', '2 bars'], ['4', '4 bars'], ['8', '8 bars'], ['16', '16 bars'], ['32', '32 bars'],
  ]);
  change(flow.panel.barsSelect, '2');
  assert.equal(flow.bars, 2);
  assert.equal(r.saved.visualizer3dBars, 2);
  change(flow.panel.barsSelect, '4');
  assert.equal(flow.bars, 4);
  assert.equal(r.saved.visualizer3dBars, 4);
  assert.equal(flow.panel.toggle.checked, false);
  assert.deepEqual(r.summaries.at(-1), ['model3d', 'Off']);
  flow.destroy();
});

test('the controller: switching on shows a built-in form at once, then draws it with the tempo and strength (no Size slider)', async () => {
  const r = rig();
  const { flow } = r;
  change(flow.panel.toggle, true);
  assert.equal(r.saved.visualizer3dOn, true);
  assert.ok(flow.canvas, 'its canvas');
  assert.ok(r.stage.children.includes(flow.canvas));
  assert.equal(flow.canvas.className, 'viz-model3d');
  await settle(() => Boolean(flow.active));
  assert.equal(flow.active.source, 'builtin');
  assert.equal(flow.panel.more.hidden, false);
  assert.equal(flow.panel.nowTitle.textContent, flow.active.title);
  assert.equal(r.searches.length, 1, 'Free-Flow fills in the background');
  assert.deepEqual(r.searches[0].sources, ['builtin', 'user-pack', 'internet-archive', 'wikimedia']);
  flow.tick(frame(1), { bars: 0.1, music: () => ({ bpm: 140 }), brightness: 80 });
  const drawer = r.renderers.made[0];
  assert.ok(drawer, 'the renderer, made on the first frame');
  assert.equal(drawer.meshes[0], flow.mesh);
  assert.deepEqual(drawer.size, [640, 360]);
  const params = drawer.draws[0];
  assert.deepEqual([params.style, params.morph, params.opacity], ['chrome', 'pulse', 0.9]);
  assert.equal(flow.dance, 'shuffle', 'Shuffle dances by default');
  assert.ok(VISUALIZER_3D_DANCES.includes(params.dance), params.dance);
  assert.equal('size' in params, false, 'the motions set the size');
  assert.equal(flow.panel.sizeSlider, undefined, 'no Size slider in 3D Overlays');
  assert.equal(flow.size, undefined);
  assert.deepEqual(params.music, { bpm: 140 });
  assert.equal(flow.canvas.style.opacity, '0.8', 'dimmed with the picture');
  flow.tick(frame(1), { bars: 0.2 });
  assert.equal(drawer.draws.length, 1, 'once per frame');
  // Dragging shows the change live and saves nothing; letting go saves.
  flow.panel.strengthSlider.value = '50';
  flow.panel.strengthSlider.dispatchEvent(new Event('input'));
  flow.tick(frame(2), { bars: 0.3 });
  assert.equal(drawer.draws.at(-1).opacity, 0.5, 'live while dragging');
  assert.equal(r.saved.visualizer3dOpacity, undefined, 'not saved while dragging');
  flow.panel.strengthSlider.dispatchEvent(new Event('change'));
  assert.equal(r.saved.visualizer3dOpacity, 50, 'saved on release');
  assert.equal(r.saved.visualizer3dSize, undefined, 'no Size saved');
  assert.match(r.summaries.at(-1)[1], /^On: /);
  // Every N bars a new model.
  const changes = flow.stats.changes;
  for (let n = 0; n < 40; n += 1) flow.tick(frame(3 + n), { bars: 0.3 + n * 0.5 });
  await settle(() => flow.stats.changes > changes);
  assert.ok(flow.stats.changes > changes, 'changed after 16 bars');
  // Off: the renderer goes, the canvas is emptied and taken out (on again: a fresh one).
  const canvas = flow.canvas;
  change(flow.panel.toggle, false);
  assert.equal(drawer.destroyed, true);
  assert.equal(canvas.hidden, true);
  assert.equal(canvas.width, 0);
  assert.equal(flow.canvas, null, 'let go of');
  assert.equal(r.saved.visualizer3dOn, false);
  change(flow.panel.toggle, true);
  assert.ok(flow.canvas && flow.canvas !== canvas, 'a fresh canvas');
  flow.destroy();
});

test('the controller: Live Album Art 3D asks for the playing cover', async () => {
  const r = rig({ search: () => [] });
  const { flow } = r;
  flow.setOn(true, { start: false });
  await flow.playCard(BUILTIN_3D_MODELS.find((model) => model.usesArtwork));
  flow.tick(frame(1), {});
  assert.deepEqual(r.renderers.made[0].art, ['https://example.test/cover.png']);
  flow.tick(frame(2), {});
  assert.equal(r.renderers.made[0].art.length, 1, 'looked up at most once a second');
  r.advance(1500);
  flow.tick(frame(3), {});
  assert.equal(r.renderers.made[0].art.length, 2);
  flow.destroy();
});

test('the controller: Shuffle on Look, Dance and Morph rolls a fresh value at every model, never the same twice running', async () => {
  const r = rig({ settings: { visualizer3dStyle: 'shuffle', visualizer3dDance: 'shuffle', visualizer3dMorph: 'shuffle' } });
  const { flow } = r;
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  for (let n = 0; n < 12; n += 1) {
    const before = [flow.activeStyle, flow.activeDance, flow.activeMorph];
    await flow.next();
    assert.notEqual(flow.activeStyle, before[0], `look ${n}`);
    assert.notEqual(flow.activeDance, before[1], `dance ${n}`);
    assert.notEqual(flow.activeMorph, before[2], `morph ${n}`);
    assert.ok(VISUALIZER_3D_STYLES.includes(flow.activeStyle));
    assert.ok(VISUALIZER_3D_DANCES.includes(flow.activeDance));
    assert.ok(VISUALIZER_3D_MORPHS.includes(flow.activeMorph));
  }
  // Choosing a fixed look, then Shuffle again: a fresh one at once.
  change(flow.panel.styleSelect, 'thermal');
  assert.equal(flow.activeStyle, 'thermal');
  change(flow.panel.styleSelect, 'shuffle');
  assert.notEqual(flow.activeStyle, 'thermal');
  assert.equal(r.saved.visualizer3dStyle, 'shuffle');
  assert.match(r.summaries.at(-1)[1], /^On: Shuffle \(/);
  change(flow.panel.danceSelect, 'orbit');
  change(flow.panel.morphSelect, 'wave');
  assert.deepEqual([flow.activeDance, flow.activeMorph, r.saved.visualizer3dDance, r.saved.visualizer3dMorph], ['orbit', 'wave', 'orbit', 'wave']);
  flow.destroy();
});

test('the controller: "Search in" is a multi-select that never ends up empty; searches list results to play and add', async () => {
  const net = fakeNetwork();
  const r = rig({ search: (options) => searchModels3d({ ...options, deps: net.deps }) });
  const { flow } = r;
  const button = (id) => flow.panel.sourceButtons.find((node) => node.getAttribute('data-3d-source') === id);
  assert.equal(button('builtin').getAttribute('aria-pressed'), 'true');
  assert.equal(button('polyhaven').getAttribute('aria-pressed'), 'false');
  click(button('polyhaven'));
  assert.deepEqual(flow.sources, ['builtin', 'user-pack', 'internet-archive', 'wikimedia', 'polyhaven']);
  assert.equal(button('pack'), undefined, 'no separate Starter Pack pill');
  for (const id of ['builtin', 'user-pack', 'internet-archive', 'wikimedia', 'polyhaven']) click(button(id));
  assert.deepEqual(flow.sources, ['polyhaven'], 'the last one stays on');
  assert.deepEqual(r.saved.visualizer3dSources, ['polyhaven']);
  click(button('wikimedia'));
  assert.deepEqual(flow.sources, ['wikimedia', 'polyhaven']);
  resetModel3dCaches();
  flow.panel.input.value = 'skull';
  click(flow.panel.searchButton);
  await settle(() => !flow.panel.searchNote.textContent && flow.results.length > 0);
  assert.deepEqual(flow.results.map((card) => card.id), ['wm:1', 'ph:skull_statue']);
  assert.equal(r.saved.visualizer3dQuery, 'skull');
  assert.equal(flow.panel.results.children.length, 2);
  // Quick chips search too.
  click(flow.panel.chipButtons.find((node) => node.getAttribute('data-chip') === 'Cat'));
  assert.equal(flow.panel.input.value, 'Cat');
  await settle(() => r.saved.visualizer3dQuery === 'Cat');
  flow.destroy();
});

test('the controller: Save and Remove keep My 3D Models; Hide never shows a model again', async () => {
  const r = rig();
  const { flow } = r;
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  const first = flow.active;
  click(flow.panel.saveButton);
  assert.deepEqual(flow.saved.map((card) => card.id), [first.id]);
  assert.deepEqual(r.saved.visualizer3dSaved, [{
    id: first.id, source: 'builtin', title: first.title, url: '', format: 'builtin', identifier: first.identifier,
  }]);
  assert.equal(flow.panel.saveButton.getAttribute('aria-pressed'), 'true');
  assert.equal(flow.panel.poolButtons[1].textContent, 'Saved (1)');
  click(flow.panel.saveButton);
  assert.equal(flow.saved.length, 0, 'pressed again: removed');
  flow.save();
  await flow.search('');
  flow.add(1);
  assert.equal(flow.saved.length, 2);
  flow.remove(0);
  assert.deepEqual(flow.saved.map((card) => card.id), [flow.results[1].id]);
  // Hide: gone from My 3D Models too, and the next one follows.
  await flow.playCard(flow.results[1]);
  const hiddenId = flow.active.id;
  await flow.hide();
  await settle(() => flow.active?.id !== hiddenId);
  assert.ok(flow.hidden.includes(hiddenId));
  assert.deepEqual(r.saved.visualizer3dHidden, [hiddenId]);
  assert.ok(!flow.saved.some((card) => card.id === hiddenId));
  assert.notEqual(flow.active.id, hiddenId);
  for (let n = 0; n < 8; n += 1) {
    await flow.next();
    assert.notEqual(flow.active.id, hiddenId, 'never again');
  }
  // My 3D Models only.
  flow.save();
  click(flow.panel.poolButtons[1]);
  assert.equal(r.saved.visualizer3dPool, 'saved');
  const only = flow.saved[0].id;
  await flow.next();
  assert.equal(flow.active.id, only);
  flow.destroy();
});

test('the controller: a local .stl or .glb opens at once (never saved); a download that fails falls back to a built-in form', async () => {
  const r = rig({
    search: () => [],
    load: async (card, options) => {
      if (card.source === 'internet-archive') throw new Error('offline');
      return loadModel3dMesh(card, options);
    },
  });
  const { flow } = r;
  const stl = binaryStl([TRIANGLE]);
  const file = { name: 'part.stl', size: stl.byteLength, arrayBuffer: async () => stl };
  assert.equal(await flow.loadFile(file), true);
  assert.equal(flow.on, true, 'opening a file turns the overlays on');
  assert.equal(flow.active.source, 'local');
  assert.equal(flow.active.title, 'part');
  assert.equal(flow.results[0].id, flow.active.id);
  assert.equal(flow.mesh.vertexCount, 3);
  flow.save();
  assert.equal(flow.saved.length, 0, 'files from this computer are not kept');
  assert.equal(flow.panel.saveButton.disabled, true);
  const glbBytes = sampleGlb();
  assert.equal(await flow.loadFile({ name: 'thing.glb', size: glbBytes.byteLength, arrayBuffer: async () => glbBytes }), true);
  assert.equal(flow.active.title, 'thing');
  assert.equal(flow.mesh.hasColor, true);
  assert.equal(await flow.loadFile({ name: 'junk.stl', size: 3, arrayBuffer: async () => new ArrayBuffer(3) }), false);
  assert.equal(flow.status, 'local');
  assert.equal(flow.panel.status.textContent, MODEL3D_TEXT.status.local);
  // The hidden file input opens through the button.
  let opened = 0;
  flow.panel.fileInput.click = () => { opened += 1; };
  click(flow.panel.openButton);
  assert.equal(opened, 1);
  assert.equal(flow.panel.fileInput.getAttribute('accept'), '.glb,.stl');
  // A failed download: a built-in form instead, and a note.
  assert.equal(await flow.playCard({ id: 'ia:x', source: 'internet-archive', title: 'X', identifier: 'x' }), false);
  assert.equal(flow.active.source, 'builtin');
  assert.equal(flow.status, 'failed');
  flow.destroy();
});

test('a persisted-on overlay draws a built-in on a held frame, resizes on that frame, and can be reenabled', async () => {
  let dims = { width: 640, height: 360 };
  const r = rig({
    settings: { visualizer3dOn: true },
    search: () => new Promise(() => {}),
    size: () => dims,
  });
  const { flow } = r;
  const held = frame(0, { still: true, dt: 0 });
  flow.tick(held);
  await settle(() => Boolean(flow.active));
  flow.tick(held);
  assert.equal(flow.active.source, 'builtin');
  assert.equal(r.renderers.made[0].draws.length, 1);
  dims = { width: 1440, height: 2880 };
  flow.tick(held);
  assert.deepEqual(flow.renderer.size, [960, 1920]);
  const oldCanvas = flow.canvas;
  flow.setOn(false);
  assert.deepEqual([oldCanvas.width, oldCanvas.height, oldCanvas.hidden], [0, 0, true]);
  assert.equal(flow.canvas, null);
  flow.setOn(true);
  flow.tick(held);
  assert.equal(r.renderers.made.length, 2);
  assert.notEqual(flow.canvas, oldCanvas);
  assert.equal(flow.canvas.hidden, false);
  assert.equal(flow.renderer.draws.length, 1);
  flow.destroy();
});

test('a settings change updates the mounted overlay without writing the profile back', async () => {
  const { flow, saved } = rig();
  const old = flow.sources;
  const settings = normalizeVisualizerExtras({
    visualizer3dOn: true, visualizer3dStyle: 'glass', visualizer3dSources: ['polyhaven'],
  });
  flow.applySettings(settings);
  await settle(() => Boolean(flow.active));
  assert.equal(flow.on, true);
  assert.equal(flow.style, 'glass');
  assert.notDeepEqual(flow.sources, old);
  assert.deepEqual(saved, {});
  flow.applySettings(normalizeVisualizerExtras({}));
  assert.equal(flow.on, false);
  assert.equal(flow.canvas, null);
  assert.deepEqual(saved, {});
  flow.destroy();
});

test('a pending local read cannot reopen the overlay after off, and equal-sized files have separate identities', async () => {
  const { flow } = rig();
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  const data = binaryStl([TRIANGLE]);
  let finish;
  const reading = flow.loadFile({
    name: 'same.stl', size: data.byteLength, arrayBuffer: () => new Promise((resolve) => { finish = resolve; }),
  });
  await settle(() => Boolean(finish));
  flow.setOn(false);
  finish(data);
  assert.equal(await reading, false);
  assert.equal(flow.on, false);
  assert.equal(flow.canvas, null);
  const first = await loadLocalModel3dFile({ name: 'same.stl', arrayBuffer: async () => data });
  const different = data.slice(0);
  new DataView(different).setFloat32(84 + 24, 4, true);
  const second = await loadLocalModel3dFile({ name: 'same.stl', arrayBuffer: async () => different });
  assert.notEqual(first.id, second.id);
  flow.destroy();
});

/* ---------------- Cinematic 3D dances ---------------- */

const DANCE_ASPECTS = Object.freeze([16 / 9, 9 / 16, 1]);
/** The dances that widen the lens as a copy comes close. */
const LENS_DANCES = Object.freeze(['flyby', 'deep_zoom', 'vortex_tunnel', 'swarm_flyby']);

/** Every copy of dance `dance` over a long run (spin 0..80, step `step`),
 *  the kick and thump coming and going with the beat: calls `see(t, i,
 *  spin)` for each copy and checks each is finite and well-formed. */
function eachDanceFrame(dance, see, { aspect = 16 / 9, step = 0.05, calm = false } = {}) {
  for (let spin = 0; spin < 80; spin += step) {
    const beats = spin * 1.7;
    const frac = beats - Math.floor(beats);
    const kick = calm ? 0 : Math.max(0, 1 - frac * 4);
    const list = danceTransforms(dance, spin, beats, { bass: calm ? 0 : 0.5 + 0.5 * Math.sin(spin) }, { kick }, kick * 0.8, aspect);
    assert.ok(Array.isArray(list) && list.length >= 1 && list.length <= 5, `${dance}: 1 to 5 copies`);
    list.forEach((t, i) => {
      assert.ok(Object.values(t).every(Number.isFinite), `${dance} copy ${i} at ${spin}`);
      assert.ok(t.alpha >= 0 && t.alpha <= 1, `${dance}: alpha ${t.alpha}`);
      see(t, i, spin);
    });
  }
}

/** Each of transform `key`'s range over a long run, per copy. */
function danceRanges(dance, aspect = 16 / 9) {
  const keys = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'fovBoost'];
  const copies = [];
  eachDanceFrame(dance, (t, i) => {
    copies[i] ||= { lo: Object.fromEntries(keys.map((key) => [key, Infinity])), hi: Object.fromEntries(keys.map((key) => [key, -Infinity])) };
    for (const key of keys) {
      copies[i].lo[key] = Math.min(copies[i].lo[key], t[key]);
      copies[i].hi[key] = Math.max(copies[i].hi[key], t[key]);
    }
  }, { aspect });
  return copies.map(({ lo, hi }) => Object.fromEntries(keys.map((key) => [key, { lo: lo[key], hi: hi[key], span: hi[key] - lo[key] }])));
}

test('the seventeen 3D dances: labeled, Shuffle first in the list and the default', () => {
  assert.deepEqual([...VISUALIZER_3D_DANCES], [
    'flyby', 'deep_zoom', 'stage_sweep', 'bounce_stage', 'kaleido_ring', 'vortex_tunnel', 'trio_dance', 'swarm_flyby', 'meteor_shower', 'mirror_wave',
    'swoop', 'groove', 'orbit', 'helix', 'pendulum', 'twist', 'turntable',
  ]);
  assert.deepEqual(MODEL3D_DANCE_ORDER, [...VISUALIZER_3D_DANCES]);
  assert.deepEqual(MODEL3D_DANCE_ORDER.map((id) => MODEL3D_DANCES[id].label), [
    'Zoom Fly-By', 'Deep Space Zoom', 'Across the Screen', 'Stage Bounce', 'Kaleido Ring', 'Spiral Vortex', 'Dancing Trio', 'Squadron Fly-By',
    'Meteor Rain', 'Twin Orbit', 'Cinematic Swoop', 'Groove', 'Zero-G Tumble', 'Helix Dive', 'Cinema Pendulum', 'Twist Dance', 'Turntable',
  ]);
  assert.deepEqual(MODEL3D_DANCE_ORDER.map((id) => MODEL3D_DANCES[id].index), Array.from({ length: 17 }, (_, n) => n));
  assert.deepEqual(MODEL3D_DANCE_CHOICES[0], ['shuffle', 'Shuffle']);
  assert.equal(MODEL3D_DANCE_CHOICES.length, 18);
  for (const id of ['bounce_stage', 'kaleido_ring', 'vortex_tunnel', 'meteor_shower']) {
    assert.equal(normalizeVisualizerExtras({ visualizer3dDance: id }).visualizer3dDance, id);
  }
  assert.equal(normalizeVisualizerExtras({}).visualizer3dDance, 'shuffle');
  assert.equal(normalizeVisualizerExtras({ visualizer3dDance: 'helix' }).visualizer3dDance, 'helix');
  assert.equal(normalizeVisualizerExtras({ visualizer3dDance: 'trio_dance' }).visualizer3dDance, 'trio_dance');
  assert.equal(normalizeVisualizerExtras({ visualizer3dDance: 'moonwalk' }).visualizer3dDance, 'shuffle');
  assert.equal(MODEL3D_BASE_SCALE, 0.85);
  assert.deepEqual([...MODEL3D_TZ_RANGE], [-22, 1.55]);
});

test('every 3D dance turns every copy on all three axes and travels in depth, inside the safe range, at any window shape', () => {
  const copies = {
    flyby: 1, deep_zoom: 1, stage_sweep: 1, bounce_stage: 1, kaleido_ring: 5, vortex_tunnel: 4, trio_dance: 3, swarm_flyby: 4, meteor_shower: 5, mirror_wave: 2,
  };
  assert.deepEqual(Object.keys(copies).concat(['swoop', 'groove', 'orbit', 'helix', 'pendulum', 'twist', 'turntable']).sort(), [...MODEL3D_DANCE_ORDER].sort());
  for (const aspect of DANCE_ASPECTS) {
    for (const dance of MODEL3D_DANCE_ORDER) {
      const ranges = danceRanges(dance, aspect);
      assert.equal(ranges.length, copies[dance] || 1, `${dance}: copies`);
      ranges.forEach((r, i) => {
        for (const key of ['rx', 'ry', 'rz']) assert.ok(r[key].span > 0.15, `${dance} copy ${i}: ${key} moves (${r[key].span})`);
        assert.ok(r.tz.span > 0.3, `${dance} copy ${i}: zooms in depth (${r.tz.span})`);
        assert.ok(r.tz.lo >= MODEL3D_TZ_RANGE[0] - 1e-12 && r.tz.hi <= MODEL3D_TZ_RANGE[1] + 1e-12, `${dance}: tz ${r.tz.lo}..${r.tz.hi}`);
        assert.ok(r.fovBoost.lo >= 0 && r.fovBoost.hi <= MODEL3D_FOV_BOOST_MAX, dance);
        if (!LENS_DANCES.includes(dance)) assert.equal(r.fovBoost.hi, 0, `${dance}: the lens as it is`);
      });
    }
  }
  // The centered classics keep their travel: a deep zoom and a wide frame.
  for (const dance of ['swoop', 'orbit', 'helix', 'pendulum']) {
    const [r] = danceRanges(dance);
    assert.ok(r.tz.span > 1.2, `${dance}: a deep zoom (${r.tz.span})`);
    assert.ok(r.tx.span > 0.6, `${dance}: a wide frame (${r.tx.span})`);
  }
  for (const dance of LENS_DANCES) assert.ok(Math.max(...danceRanges(dance).map((r) => r.fovBoost.hi)) > 5, `${dance} widens the lens`);
  // The centered classics are one opaque copy in its own colors.
  for (const dance of ['swoop', 'groove', 'orbit', 'helix', 'pendulum', 'twist', 'turntable']) {
    const list = danceTransforms(dance, 3, 2, {}, {}, 0);
    assert.equal(list.length, 1);
    assert.deepEqual([list[0].alpha, list[0].hueShift, list[0].phaseShift], [1, 0, 0], dance);
  }
  // An unknown dance is Cinematic Swoop; danceTransform is the first copy.
  assert.deepEqual(danceTransforms('nope', 3, 2, {}, {}, 0), danceTransforms('swoop', 3, 2, {}, {}, 0));
  assert.deepEqual(danceTransform('trio_dance', 3, 2, {}, {}, 0, 1), danceTransforms('trio_dance', 3, 2, {}, {}, 0, 1)[0]);
  // Groove lunges toward the camera on the kick.
  assert.ok(danceTransform('groove', 0, 0, {}, { kick: 1 }, 1).tz > danceTransform('groove', 0, 0, {}, { kick: 0 }, 0).tz + 0.5);
  // Garbage in: still finite.
  for (const dance of [...MODEL3D_DANCE_ORDER, 'unknown']) {
    for (const t of danceTransforms(dance, Number.NaN, Infinity, { bass: 'x' }, { kick: -3 }, Number.NaN, Number.NaN)) {
      assert.ok(Object.values(t).every(Number.isFinite), dance);
    }
  }
});

test('3D motion never pops: a copy that jumps on screen is faded out at that moment', () => {
  for (const aspect of DANCE_ASPECTS) {
    for (const dance of MODEL3D_DANCE_ORDER) {
      const previous = [];
      eachDanceFrame(dance, (t, i, spin) => {
        const { halfW, halfH } = frustumHalf(t.tz, aspect);
        const now = { x: t.tx / halfW, y: t.ty / halfH, alpha: t.alpha };
        const before = previous[i];
        if (before) {
          const jump = Math.hypot(now.x - before.x, now.y - before.y) * Math.min(now.alpha, before.alpha);
          assert.ok(jump < 0.05, `${dance} copy ${i} at ${spin.toFixed(2)}: jumps ${jump}`);
        }
        previous[i] = now;
      }, { aspect, step: 0.01, calm: true });
    }
  }
});

test('Zoom Fly-By and Squadron Fly-By come out of deep space, rush close and fly off both sides of the screen', () => {
  for (const dance of ['flyby', 'swarm_flyby']) {
    for (const aspect of DANCE_ASPECTS) {
      const seen = {
        far: false, farFaded: false, close: false, offLeft: false, offRight: false,
      };
      eachDanceFrame(dance, (t) => {
        const { halfW } = frustumHalf(t.tz, aspect);
        if (t.tz < -10) seen.far = true;
        if (t.tz < -14 && t.alpha < 0.5) seen.farFaded = true;
        if (t.tz > 0.8) seen.close = true;
        if (t.tx > halfW) seen.offRight = true;
        if (t.tx < -halfW) seen.offLeft = true;
        // Fully faded by the time it is well past the edge.
        if (Math.abs(t.tx) > 1.5 * halfW) assert.ok(t.alpha < 0.2, `${dance}: faded past the edge (${t.alpha})`);
      }, { aspect, step: 0.02 });
      assert.deepEqual(seen, {
        far: true, farFaded: true, close: true, offLeft: true, offRight: true,
      }, `${dance} at ${aspect.toFixed(2)}`);
    }
  }
});

test('Deep Space Zoom grows from a faded speck in the distance to a close-up with a wider lens', () => {
  const seen = { far: false, close: false };
  eachDanceFrame('deep_zoom', (t) => {
    if (t.tz < -14 && t.alpha < 0.5) seen.far = true;
    if (t.tz > 0.8 && t.fovBoost > 5 && t.alpha === 1) seen.close = true;
  }, { step: 0.02 });
  assert.deepEqual(seen, { far: true, close: true });
});

test('Across the Screen travels the full width of the window and back', () => {
  for (const aspect of DANCE_ASPECTS) {
    let left = 0;
    let right = 0;
    eachDanceFrame('stage_sweep', (t) => {
      const { halfW } = frustumHalf(t.tz, aspect);
      left = Math.min(left, t.tx / halfW);
      right = Math.max(right, t.tx / halfW);
    }, { aspect });
    assert.ok(left < -0.7 && right > 0.7, `${aspect.toFixed(2)}: ${left}..${right}`);
  }
});

test('Stage Bounce crosses the full width and bounces from the floor to the top, squashed at each landing', () => {
  for (const aspect of DANCE_ASPECTS) {
    const seen = {
      left: 0, right: 0, low: 0, high: 0, squash: 1,
    };
    eachDanceFrame('bounce_stage', (t) => {
      const { halfW, halfH } = frustumHalf(t.tz, aspect);
      seen.left = Math.min(seen.left, t.tx / halfW);
      seen.right = Math.max(seen.right, t.tx / halfW);
      seen.low = Math.min(seen.low, t.ty / halfH);
      seen.high = Math.max(seen.high, t.ty / halfH);
      seen.squash = Math.min(seen.squash, t.sy);
      assert.ok(t.ty / halfH >= -0.52 - 1e-9 && t.ty / halfH <= 0.48 + 1e-9, `inside the stage (${t.ty / halfH})`);
      assert.ok(t.tz >= -1.2 - 1e-9 && t.tz <= 0.9 + 0.25 + 1e-9, `depth ${t.tz}`);
    }, { aspect, step: 0.01, calm: true });
    assert.ok(seen.left < -0.75 && seen.right > 0.75, `${aspect.toFixed(2)}: across ${seen.left}..${seen.right}`);
    assert.ok(seen.low < -0.5 && seen.high > 0.46, `${aspect.toFixed(2)}: bounce ${seen.low}..${seen.high}`);
    assert.ok(seen.squash < 0.8, `squashed at the floor (${seen.squash})`);
  }
  // Volume kept through the squash; a kick pops it taller.
  const floor = danceTransform('bounce_stage', 0, 0, {}, { kick: 0 }, 0);
  assert.ok(near(floor.sy, 0.78, 1e-9) && floor.sx > 1 && near(floor.sx * floor.sz * floor.sy, 1, 1e-9));
  assert.ok(danceTransform('bounce_stage', 0, 0, {}, { kick: 1 }, 0).sy > floor.sy);
});

test('Kaleido Ring: five copies evenly round a tilted halo about the center, breathing with the bass, swinging forward and back', () => {
  for (const aspect of DANCE_ASPECTS) {
    let front = -Infinity;
    let back = Infinity;
    eachDanceFrame('kaleido_ring', (t) => {
      front = Math.max(front, t.tz);
      back = Math.min(back, t.tz);
      const { halfW, halfH } = frustumHalf(t.tz, aspect);
      assert.ok(Math.abs(t.tx) < halfW && Math.abs(t.ty) < halfH, 'the ring stays on screen');
      assert.equal(t.alpha, 1);
      assert.equal(t.fovBoost, 0);
    }, { aspect });
    assert.ok(front > 0.5 && front <= 0.85 + 1e-9, `forward to ${front}`);
    assert.ok(back < -2 && back >= -2.6 - 1e-9, `back to ${back}`);
  }
  const list = danceTransforms('kaleido_ring', 4, 2, { bass: 0 }, {}, 0);
  assert.equal(list.length, 5);
  assert.deepEqual(list.map((t) => Math.round(t.hueShift * 100) / 100), [0, 0.2, 0.4, 0.6, 0.8]);
  assert.deepEqual(list.map((t) => Math.round(t.phaseShift * 100) / 100), [0, 0.8, 1.6, 2.4, 3.2]);
  // Evenly spaced: at the start the ring is not pitched, so each height is the sine of its place round the ring.
  danceTransforms('kaleido_ring', 0, 0, { bass: 0 }, {}, 0).forEach((t, i) => {
    const { halfW, halfH } = frustumHalf(t.tz, 16 / 9);
    assert.ok(near(t.ty / (0.56 * Math.min(halfW, halfH)), Math.sin((i * 2 * Math.PI) / 5), 1e-9), `copy ${i}`);
  });
  const spread = (bass, thump) => Math.max(...danceTransforms('kaleido_ring', 0, 0, { bass }, {}, thump).map((t) => Math.hypot(t.tx, t.ty)));
  assert.ok(spread(1, 1) > spread(0, 0) * 1.3, 'the ring breathes out on the bass and thump');
});

test('Spiral Vortex: four copies spiral out of a far vanishing point, rush close with a wider lens and fling off the edges unseen', () => {
  for (const aspect of DANCE_ASPECTS) {
    const seen = {
      farCenter: false, close: false, offEdge: false, lens: false,
    };
    eachDanceFrame('vortex_tunnel', (t) => {
      const { halfW, halfH } = frustumHalf(t.tz, aspect);
      const r = Math.hypot(t.tx / halfW, t.ty / halfH);
      if (t.tz < -19 && r < 0.12) seen.farCenter = true;
      if (t.tz < -19.7) assert.ok(t.alpha < 0.3, `faded in the far center (${t.alpha})`);
      if (t.tz > 0.6) seen.close = true;
      if (r > 1.4) {
        seen.offEdge = true;
        assert.ok(t.alpha < 0.2, `faded past the edge (${t.alpha})`);
      }
      if (t.fovBoost > 5) seen.lens = true;
      assert.ok(t.fovBoost <= 9 + 1e-9);
    }, { aspect, step: 0.02 });
    assert.deepEqual(seen, {
      farCenter: true, close: true, offEdge: true, lens: true,
    }, aspect.toFixed(2));
  }
  const list = danceTransforms('vortex_tunnel', 7, 3, {}, {}, 0);
  assert.equal(list.length, 4);
  assert.deepEqual(list.map((t) => Math.round(t.hueShift * 100) / 100), [0, 0.18, 0.36, 0.54]);
});

test('Meteor Rain: five copies streak corner to corner across the whole screen, both ways, from deep space to a close-up', () => {
  for (const aspect of DANCE_ASPECTS) {
    const seen = {
      fromLeft: false, fromRight: false, toLeft: false, toRight: false, deep: false, close: false,
    };
    eachDanceFrame('meteor_shower', (t) => {
      const { halfW, halfH } = frustumHalf(t.tz, aspect);
      const x = t.tx / halfW;
      const y = t.ty / halfH;
      if (t.tz < -10.5) seen.deep = true;
      if (t.tz > 0.9) seen.close = true;
      // Shown fully only once well past the corner: in at the top, out at the bottom.
      if (t.alpha === 1) {
        if (x < -1.1 && y > 1) seen.fromLeft = true;
        if (x > 1.1 && y > 1) seen.fromRight = true;
        if (x < -1.1 && y < -1) seen.toLeft = true;
        if (x > 1.1 && y < -1) seen.toRight = true;
      }
      if (Math.abs(x) > 1.4) assert.ok(t.alpha < 0.2, `faded off screen (${x}, ${t.alpha})`);
      assert.ok(Math.abs(y) <= 1.36, `inside its diagonal (${y})`);
    }, { aspect, step: 0.02 });
    assert.deepEqual(seen, {
      fromLeft: true, fromRight: true, toLeft: true, toRight: true, deep: true, close: true,
    }, aspect.toFixed(2));
  }
  const list = danceTransforms('meteor_shower', 5, 1, {}, {}, 0);
  assert.equal(list.length, 5);
  assert.deepEqual(list.map((t) => Math.round(t.hueShift * 100) / 100), [0, 0.16, 0.32, 0.48, 0.64]);
  assert.deepEqual(list.map((t) => Math.round(t.phaseShift * 100) / 100), [0, 0.7, 1.4, 2.1, 2.8]);
});

test('the multi-dancer dances draw every copy in one pass, the farthest first, each in its own color', () => {
  for (const [dance, count] of [
    ['mirror_wave', 2], ['trio_dance', 3], ['swarm_flyby', 4], ['kaleido_ring', 5], ['vortex_tunnel', 4], ['meteor_shower', 5], ['bounce_stage', 1], ['groove', 1],
  ]) {
    const gl = new GL3D();
    const renderer = createModel3dRenderer({ gl });
    renderer.resize(1280, 720);
    renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
    let full = 0;
    for (let n = 0; n < 200; n += 1) {
      const before = gl.draws;
      const tzs = [];
      const hues = new Set();
      const realModel = gl.uniformMatrix4fv.bind(gl);
      gl.uniformMatrix4fv = (at, transpose, value) => {
        if (at.name === 'u_model') tzs.push(value[14]);
        realModel(at, transpose, value);
      };
      const realF1 = gl.uniform1f.bind(gl);
      gl.uniform1f = (at, value) => {
        if (at.name === 'u_hue') hues.add(value.toFixed(4));
        realF1(at, value);
      };
      assert.equal(renderer.draw(frame(n / 10, { dt: 0.1 }), { dance, opacity: 1 }), true);
      const shown = renderer.last.transforms.filter((t) => t.alpha > 0.004).length;
      assert.equal(renderer.last.transforms.length, count, dance);
      assert.equal(gl.draws - before, shown, `${dance}: one draw per visible copy`);
      assert.deepEqual(tzs, tzs.slice().sort((a, b) => a - b), `${dance}: farthest first`);
      assert.equal(hues.size, shown, `${dance}: each copy in its own color`);
      if (shown === count) full += 1;
      gl.uniformMatrix4fv = realModel;
      gl.uniform1f = realF1;
    }
    assert.ok(full > 100, `${dance}: all ${count} copies drawn together (${full} frames)`);
  }
  // No size given: the base scale, smaller on a tall window.
  for (const [w, h, scale] of [[1280, 720, MODEL3D_BASE_SCALE], [720, 1280, MODEL3D_BASE_SCALE * (720 / 1280)]]) {
    const renderer = createModel3dRenderer({ gl: new GL3D() });
    renderer.resize(w, h);
    renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
    renderer.draw(frame(1), { dance: 'turntable' });
    const t = renderer.last.transform;
    assert.ok(near(t.sx / (1 + 0.04 * 0.8), scale, 1e-9), `${w}x${h}: ${t.sx}`);
  }
});

test('3D close-ups never reach the lens: every copy of every dance, at the largest size and any window shape', () => {
  assert.ok(near(nearestTz(1), MODEL3D_CAMERA_Z - 1.6, 1e-12));
  const f = 1 / Math.tan((MODEL3D_FOV_DEG * Math.PI) / 360);
  const narrowest = 1 / Math.tan(((MODEL3D_FOV_DEG + MODEL3D_FOV_BOOST_MAX) * Math.PI) / 360);
  for (const [w, h] of [[1600, 900], [900, 1600], [1000, 1000]]) {
    for (const dance of MODEL3D_DANCE_ORDER) {
      const gl = new GL3D();
      const renderer = createModel3dRenderer({ gl });
      renderer.resize(w, h);
      renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
      let widest = f;
      for (let n = 0; n < 400; n += 1) {
        for (const size of [undefined, 1.6]) {
          renderer.draw(frame(n / 10, { zoom: 1.3, dt: 0.1 }), { dance, size, music: { bpm: 180, live: true, clockState: 'locked' } });
          for (const t of renderer.last.transforms) {
            const scale = Math.max(t.sx, t.sy, t.sz);
            // The model's radius is 1, displaced by at most 0.3.
            assert.ok(MODEL3D_CAMERA_Z - t.tz >= 1.35 * scale + 0.25 - 1e-9, `${dance} frame ${n}: ${t.tz} at scale ${scale}`);
            assert.ok(MODEL3D_CAMERA_Z - t.tz - 1.3 * scale > 0.1, `${dance} frame ${n}: in front of the near plane`);
          }
          widest = Math.min(widest, gl.uniforms.get('u_proj')[5]);
        }
      }
      assert.ok(widest >= narrowest - 1e-6, dance);
      if (LENS_DANCES.includes(dance)) assert.ok(widest < f - 0.05, `${dance} widens the lens`);
      else assert.ok(near(widest, f), `${dance}: the lens as it is`);
      renderer.destroy();
    }
  }
});

test('3D close-up passes (Scale above 100%) stay clear of the lens: every dance, every window shape; only the lead copy passes', () => {
  for (const [w, h] of [[1600, 900], [900, 1600], [1000, 1000]]) {
    for (const dance of MODEL3D_DANCE_ORDER) {
      const renderer = createModel3dRenderer({ gl: new GL3D() });
      renderer.resize(w, h);
      renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
      let closest = -Infinity;
      for (let n = 0; n < 400; n += 1) {
        renderer.draw(frame(n / 10, { zoom: 1.3, dt: 0.1 }), { dance, scale: 1.5, music: { bpm: 180, live: true, clockState: 'locked' } });
        renderer.last.transforms.forEach((t, slot) => {
          const scale = Math.max(t.sx, t.sy, t.sz);
          assert.ok(MODEL3D_CAMERA_Z - t.tz > 0.68 - 1e-9, `${dance} frame ${n}: ${t.tz}`);
          assert.ok(t.tz + scale < MODEL3D_CAMERA_Z - 0.1 + 1e-9, `${dance} frame ${n}: front surface clear of near plane (${t.tz} + ${scale})`);
          if (slot > 0) assert.ok(MODEL3D_CAMERA_Z - t.tz >= 1.35 * scale + 0.25 - 1e-9, `${dance} copy ${slot}: no pass`);
          if (slot > 0) assert.ok(t.tz <= MODEL3D_TZ_RANGE[1] + 1e-9, `${dance} copy ${slot}: ${t.tz}`);
          if (slot === 0) closest = Math.max(closest, t.tz);
          assert.ok(t.alpha >= 0 && t.alpha <= 1);
        });
      }
      assert.ok(closest > MODEL3D_TZ_RANGE[1] + 0.5, `${dance} ${w}x${h}: a close-up pass (${closest})`);
      renderer.destroy();
    }
  }
});

/* ---------------- Overlay Motion ---------------- */

test('overlay Motion setting: Gentle by default, the cinematic modes and Shuffle kept, anything else Gentle', () => {
  assert.deepEqual([...VISUALIZER_OVERLAY_MOTIONS], ['gentle', 'zoom', 'orbit', 'roll', 'pulse']);
  assert.equal(VISUALIZER_OVERLAY_MOTION_SHUFFLE, 'shuffle');
  assert.equal(normalizeVisualizerExtras({}).visualizerOverlayMotion, 'gentle');
  for (const id of ['gentle', 'zoom', 'orbit', 'roll', 'pulse', 'shuffle']) {
    assert.equal(normalizeVisualizerExtras({ visualizerOverlayMotion: id }).visualizerOverlayMotion, id);
    assert.equal(normalizeVisualizerOverlayMotion(id), id);
  }
  for (const bad of ['', 'Zoom', 'spin', 3, null, undefined, {}]) assert.equal(normalizeVisualizerOverlayMotion(bad), 'gentle', String(bad));
  assert.deepEqual(Object.keys(OVERLAY_MOTION_MODES).sort(), [...VISUALIZER_OVERLAY_MOTIONS].sort());
  assert.deepEqual(OVERLAY_MOTION_ORDER, ['zoom', 'orbit', 'roll', 'pulse', 'gentle']);
  assert.deepEqual(OVERLAY_CINEMA_MODES, ['zoom', 'orbit', 'roll', 'pulse']);
  assert.deepEqual(OVERLAY_MOTION_CHOICES, [
    ['shuffle', 'Shuffle'], ['zoom', 'Cinematic Zoom'], ['orbit', 'Orbit Drift'], ['roll', 'Dutch Roll'], ['pulse', 'Bass Push'], ['gentle', 'Gentle'],
  ]);
});

/** The largest turn, scale and sway of overlay motion `mode` over 48 bars. */
function motionReach(mode, depth, aspect, thump = 0) {
  let angle = 0;
  let scale = 0;
  let sway = 0;
  const out = {};
  for (let bars = 0; bars < 48; bars += 0.05) {
    overlayMotion(bars, depth, aspect, out, mode, thump);
    angle = Math.max(angle, Math.abs(out.angle));
    scale = Math.max(scale, out.scale);
    sway = Math.max(sway, Math.abs(out.dx), Math.abs(out.dy));
  }
  return { angle, scale, sway };
}

test('overlay Motion: Gentle is the motion as it was; the cinematic modes zoom, roll and sway further, Bass Push on the thump', () => {
  const out = {};
  for (const bars of [0, 3.3, 17.9]) {
    const plain = overlayMotion(bars, 1, 16 / 9);
    assert.deepEqual(overlayMotion(bars, 1, 16 / 9, {}, 'gentle', 1), plain, 'Gentle ignores the thump');
    assert.deepEqual(overlayMotion(bars, 1, 16 / 9, {}, 'nope', 1), plain, 'an unknown mode is Gentle');
  }
  const gentle = motionReach('gentle', 1, 16 / 9);
  for (const mode of OVERLAY_CINEMA_MODES) {
    // Still with Slow drift off, as Gentle.
    assert.deepEqual(overlayMotion(5, 0, 16 / 9, out, mode, 1), {
      angle: 0, scale: 1, dx: 0, dy: 0, moving: false,
    }, mode);
    const reach = motionReach(mode, 1, 16 / 9);
    assert.ok(reach.angle > gentle.angle * 3, `${mode}: rolls further (${reach.angle})`);
    assert.ok(reach.scale > gentle.scale + 0.1, `${mode}: zooms further (${reach.scale})`);
    assert.ok(reach.sway > gentle.sway * 3, `${mode}: sways further (${reach.sway})`);
    // Deterministic, and held to OVERLAY_CINEMA_DEPTH_MAX.
    assert.deepEqual(overlayMotion(9.1, 1, 16 / 9, {}, mode, 0.3), overlayMotion(9.1, 1, 16 / 9, {}, mode, 0.3));
    assert.deepEqual(overlayMotion(9.1, 9, 16 / 9, {}, mode, 0.3), overlayMotion(9.1, OVERLAY_CINEMA_DEPTH_MAX, 16 / 9, {}, mode, 0.3));
  }
  assert.ok(motionReach('roll', 1, 16 / 9).angle > 15 * Math.PI / 180 * 0.99, 'Dutch Roll: up to 16 degrees');
  // Bass Push surges with the thump; the others do not follow it.
  assert.ok(overlayMotion(5, 1, 16 / 9, {}, 'pulse', 1).scale > overlayMotion(5, 1, 16 / 9, {}, 'pulse', 0).scale + 0.2);
  assert.equal(overlayMotion(5, 1, 16 / 9, {}, 'pulse', 7).scale, overlayMotion(5, 1, 16 / 9, {}, 'pulse', 1).scale, 'the thump held to 1');
  assert.equal(overlayMotion(5, 1, 16 / 9, {}, 'pulse', Number.NaN).scale, overlayMotion(5, 1, 16 / 9, {}, 'pulse', 0).scale);
  assert.deepEqual(overlayMotion(5, 1, 16 / 9, {}, 'zoom', 1), overlayMotion(5, 1, 16 / 9, {}, 'zoom', 0));
});

test('overlay Motion: every cinematic mode always covers the picture (every corner inside the moved sheet, every shape, the deepest drift)', () => {
  for (const mode of OVERLAY_CINEMA_MODES) {
    for (const aspect of [16 / 9, 9 / 16, 4 / 3, 21 / 9, 1]) {
      for (const depth of [0.4, 1, 2]) {
        for (let bars = 0; bars < 48; bars += 0.1) {
          const motion = overlayMotion(bars, depth, aspect, {}, mode, (bars * 0.37) % 1);
          const uv = motionUv(motion, aspect);
          for (const [qx, qy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
            const [sx, sy] = sheetPoint(uv, qx, qy);
            assert.ok(Math.abs(sx) <= 0.5 + 1e-9 && Math.abs(sy) <= 0.5 + 1e-9, `${mode} ${aspect.toFixed(2)} depth ${depth} bars ${bars.toFixed(1)}: ${sx},${sy}`);
          }
        }
      }
    }
  }
});

function overlayLayerRig() {
  const top = new FakeNodeEl('canvas');
  top.width = 0;
  top.height = 0;
  const gate = createFlashGate({ reactor: () => null, charge: () => true, sources: () => ({}) });
  return createOverlayLayer({
    topCanvas: top, makeCanvas: () => new FakeNodeEl('canvas'), loadModule: async () => { throw new Error('not needed'); }, gate,
  });
}

test('the overlay layer: its Motion mode, and the thump read from render\'s sources (up at once, eased down)', () => {
  const layer = overlayLayerRig();
  assert.equal(layer.motionMode, 'gentle');
  layer.setMotionMode('roll');
  assert.equal(layer.motionMode, 'roll');
  layer.setMotionMode('nope');
  assert.equal(layer.motionMode, 'gentle');
  layer.render(1, 0.03, { thump: 0.8, bass: 0.1 });
  assert.ok(near(layer.motionThump, 0.8, 1e-12), 'up at once');
  layer.render(1.1, 0.1, { thump: 0 });
  assert.ok(layer.motionThump > 0.3 && layer.motionThump < 0.8, `eased down (${layer.motionThump})`);
  for (let n = 0; n < 40; n += 1) layer.render(1.2 + n * 0.1, 0.1, { thump: 0 });
  assert.ok(layer.motionThump < 0.01);
  layer.render(6, 0.03, { bass: 0.5 });
  assert.ok(near(layer.motionThump, 0.5, 1e-12), 'the bass when there is no thump');
  layer.render(6.1, 0.03, null);
  layer.setMotionThump(0.6);
  // The sheet moves by the mode and the thump.
  layer.resize(1000, 500, 'high');
  layer.set([{ id: 'petals', blend: { ...PLAIN_BLEND }, values: {} }], { now: true });
  layer.setMotionMode('pulse');
  assert.equal(layer.move(5, 1), true);
  assert.deepEqual({ ...layer.motion }, overlayMotion(5, 1, 2, {}, 'pulse', 0.6));
  layer.setMotionMode('gentle');
  layer.move(5, 1);
  assert.deepEqual({ ...layer.motion }, overlayMotion(5, 1, 2));
  layer.move(5, 0);
  assert.equal(layer.motion.moving, false, 'Slow drift off: still');
  layer.destroy?.();
});

test('overlay Motion state: saved when chosen, Shuffle rolls a fresh cinematic mode at every new set, never the same twice running', () => {
  const saved = [];
  const state = createOverlayMotionState({ extras: normalizeVisualizerExtras({}), save: (partial) => saved.push(partial), random: seededRandom(11) });
  assert.deepEqual([state.choice, state.active, state.shuffled], ['gentle', 'gentle', false]);
  assert.equal(state.roll(), 'gentle', 'a fixed mode stays');
  assert.equal(state.set('zoom'), true);
  assert.deepEqual([state.choice, state.active], ['zoom', 'zoom']);
  assert.equal(state.set('zoom'), false, 'the same: nothing');
  assert.equal(state.set('bogus'), false, 'unknown: nothing');
  assert.equal(state.set('shuffle'), true);
  assert.ok(OVERLAY_CINEMA_MODES.includes(state.active) && state.active !== 'zoom', 'Shuffle rolls at once');
  assert.deepEqual(saved, [{ visualizerOverlayMotion: 'zoom' }, { visualizerOverlayMotion: 'shuffle' }]);
  const seen = new Set();
  for (let n = 0; n < 40; n += 1) {
    const before = state.active;
    const now = state.roll();
    assert.notEqual(now, before, `roll ${n}`);
    assert.ok(OVERLAY_CINEMA_MODES.includes(now));
    seen.add(now);
  }
  assert.equal(seen.size, OVERLAY_CINEMA_MODES.length, 'every cinematic mode comes up');
  // Started on Shuffle: a cinematic mode at once.
  const started = createOverlayMotionState({ extras: normalizeVisualizerExtras({ visualizerOverlayMotion: 'shuffle' }), random: seededRandom(2) });
  assert.ok(OVERLAY_CINEMA_MODES.includes(started.active));
  // Following settings saved elsewhere: not saved again.
  assert.equal(state.follow({ visualizerOverlayMotion: 'roll' }), true);
  assert.deepEqual([state.choice, state.active, saved.length], ['roll', 'roll', 2]);
  assert.equal(state.follow({ visualizerOverlayMotion: 'roll' }), false);
  // Kept with the overlay favorites state, which follows it too.
  const favs = createOverlayFavouritesState({ extras: normalizeVisualizerExtras({ visualizerOverlayMotion: 'orbit' }), save: () => {} });
  assert.equal(favs.motion.choice, 'orbit');
  favs.follow(normalizeVisualizerExtras({ visualizerOverlayMotion: 'pulse' }));
  assert.equal(favs.motion.active, 'pulse');
  assert.deepEqual(favs.context(), { pool: 'all', favourites: [] }, 'the shuffle\'s context as it was');
});

test('overlay Motion on the tab\'s layer: every new set rolls the Shuffle, each move takes the mode now', () => {
  const modes = [];
  const fakeLayer = {
    drawn: [], on: false, motionMode: 'gentle',
    set() {}, move() { modes.push(this.motionMode); return true; },
    setMotionMode(mode) { this.motionMode = mode; },
  };
  const shaders = {
    activeLayers: null, items: [], on: false, set() {}, step() { return false; },
  };
  const motion = createOverlayMotionState({ extras: normalizeVisualizerExtras({ visualizerOverlayMotion: 'shuffle' }), random: seededRandom(5) });
  const both = withShaderOverlays(fakeLayer, shaders, null, motion);
  both.move(1, 1);
  assert.equal(modes.at(-1), motion.active);
  for (let n = 0; n < 10; n += 1) {
    const before = motion.active;
    both.set([{ id: 'petals', blend: { ...PLAIN_BLEND } }]);
    assert.notEqual(motion.active, before, `set ${n}: a fresh mode`);
    both.move(2 + n, 1);
    assert.equal(modes.at(-1), motion.active);
  }
  const held = motion.active;
  both.set([]);
  assert.equal(motion.active, held, 'no overlays: no roll');
  motion.set('gentle');
  both.move(20, 1);
  assert.equal(modes.at(-1), 'gentle');
  // Without a Motion state the layer is left as it is.
  const plain = withShaderOverlays({ ...fakeLayer, motionMode: 'gentle' }, shaders);
  plain.set([{ id: 'petals', blend: { ...PLAIN_BLEND } }]);
  assert.equal(plain.motionMode, 'gentle');
});

test('the Overlays panel: a Motion list (Shuffle first), shown as chosen, its choice handed on', () => {
  const { el, selectField, checkField } = panelMakers();
  const body = new FakeNodeEl('div');
  const panel = buildOverlayPanel({
    el,
    checkField,
    selectField,
    section: { body, head: new FakeNodeEl('button') },
    master: checkField('Overlays on', 'viz-ov-on'),
    shuffleField: checkField('Shuffle overlays', 'viz-ov-shuffle'),
    glowField: checkField('Extra glow', 'viz-ov-glow'),
    now: el('button', 'viz-btn viz-ov-now', { type: 'button' }, 'New overlays now'),
  });
  assert.ok(panel.more.children.includes(panel.motionField));
  assert.equal(overlayControls(panel).overlaysMotion, panel.motionSelect);
  assert.deepEqual(panel.motionSelect.children.map((option) => [option.value, option.textContent]), OVERLAY_MOTION_CHOICES.map(([id, label]) => [id, label]));
  assert.equal(panel.motionSelect.getAttribute('aria-label'), 'Motion');
  assert.equal(panel.motionField.getAttribute('title'), OVERLAY_PANEL_TEXT.motionTitle);
  assert.equal(panel.motionSelect.value, 'gentle');
  showOverlaySwitches(panel, {
    on: true, shuffle: true, density: 'normal', glow: false, motion: 'shuffle',
  });
  assert.equal(panel.motionSelect.value, 'shuffle');
  assert.equal(panel.motionSelect.disabled, false);
  showOverlaySwitches(panel, { on: false, shuffle: true, glow: false });
  assert.equal(panel.motionSelect.value, 'shuffle', 'none given: as it is');
  assert.equal(panel.motionSelect.disabled, true);
  const picked = [];
  wireOverlayPanel(panel, (target, name, fn) => target.addEventListener(name, fn), { motion: (id) => picked.push(id) });
  change(panel.motionSelect, 'roll');
  assert.deepEqual(picked, ['roll']);
  const british = /colour|favourite|centre|grey|licence/i;
  for (const [, label] of OVERLAY_MOTION_CHOICES) assert.doesNotMatch(label, british);
  assert.doesNotMatch(OVERLAY_PANEL_TEXT.motionTitle, british);
});

/* ---------------- Audit fixes ---------------- */

test('the 3D renderer: the thump read from the frame\'s sources over its full range (the zoom only without one); destroy gives the context back', () => {
  const gl = new GL3D();
  const renderer = createModel3dRenderer({ gl });
  renderer.resize(64, 64);
  renderer.setMesh(buildBuiltinMesh('builtin:torus_knot'));
  for (const thump of [0, 0.25, 0.6, 1]) {
    renderer.draw(frame(1 + thump, { zoom: 1, sources: { thump } }), {});
    assert.ok(near(gl.uniforms.get('u_thump')[0], thump), `thump ${thump}`);
  }
  renderer.draw(frame(3, { zoom: 1.2, sources: { thump: 0 } }), {});
  assert.equal(gl.uniforms.get('u_thump')[0], 0, 'a thump at rest is rest, whatever the zoom');
  renderer.draw(frame(4, { zoom: 1.041, sources: {} }), {});
  assert.ok(near(gl.uniforms.get('u_thump')[0], 0.5, 1e-3), 'no thump: from the zoom (8.2 % is full)');
  renderer.draw(frame(5, { zoom: 1.5 }), {});
  assert.equal(gl.uniforms.get('u_thump')[0], 1);
  renderer.draw(frame(6, { zoom: 1, sources: { thump: 7 } }), {});
  assert.equal(gl.uniforms.get('u_thump')[0], 1, 'held to 1');
  assert.equal(gl.loseCount, 0);
  renderer.destroy();
  assert.equal(gl.loseCount, 1, 'WEBGL_lose_context on destroy');
  assert.equal(gl.lost, true);
  assert.doesNotMatch(readFileSync(new URL('../src/visualizer/model3d-renderer.js', import.meta.url), 'latin1'), /WORLDMEDIA_PROXY/);
});

test('the controller: saved 3D On waits for the notice: no canvas, context or request before Continue', async () => {
  let accepted = false;
  const r = rig({ settings: { visualizer3dOn: true }, canPlay: () => accepted });
  const { flow } = r;
  assert.equal(flow.on, true);
  for (let n = 0; n < 5; n += 1) flow.tick(frame(n), { bars: n });
  flow.applySettings(normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dQuery: 'skull' }));
  flow.setSources(['builtin', 'polyhaven']);
  await settle(() => false, 5);
  assert.equal(flow.canvas, null, 'no canvas');
  assert.equal(r.renderers.made.length, 0, 'no context');
  assert.equal(r.searches.length, 0, 'no request');
  assert.equal(flow.active, null);
  accepted = true;
  flow.tick(frame(6), { bars: 6 });
  assert.ok(flow.canvas, 'made on the first frame after Continue');
  await settle(() => Boolean(flow.active));
  assert.equal(r.searches.length, 1, 'Free-Flow fills in from then on');
  flow.tick(frame(7), { bars: 6.1 });
  assert.equal(r.renderers.made.length, 1);
  flow.destroy();
});

test('the controller: Live Album Art 3D hands the renderer the resolver\'s readable cover, resolved once per cover', async () => {
  const asked = [];
  let cover = 'https://example.test/cover.png';
  const r = rig({
    search: () => [], getArtworkUrl: () => cover, resolveArtworkUrl: async (url) => { asked.push(url); return `/api/v1/assets/relay-${asked.length}`; },
  });
  const { flow } = r;
  flow.setOn(true, { start: false });
  await flow.playCard(BUILTIN_3D_MODELS.find((model) => model.usesArtwork));
  flow.tick(frame(1), {});
  await settle(() => r.renderers.made[0]?.art.length > 0);
  assert.deepEqual(r.renderers.made[0].art, ['/api/v1/assets/relay-1']);
  r.advance(1500);
  flow.tick(frame(2), {});
  await settle(() => false, 3);
  assert.deepEqual(asked, ['https://example.test/cover.png'], 'the same cover is not resolved again');
  cover = '/api/v1/station-images/abc';
  r.advance(1500);
  flow.tick(frame(3), {});
  await settle(() => r.renderers.made[0].art.length > 1);
  assert.deepEqual(r.renderers.made[0].art, ['/api/v1/assets/relay-1', '/api/v1/assets/relay-2']);
  flow.destroy();
});

test('the playing cover for 3D: same-origin pictures pass as they are; nothing readable gives none', async () => {
  const { currentArtworkUrl, resolveCurrentArtworkUrl } = await import('../src/modes/visualizer.js');
  const state = (item) => () => ({ currentItem: item });
  assert.equal(await resolveCurrentArtworkUrl(state(null), '/api/v1/assets/abc'), '/api/v1/assets/abc');
  assert.equal(await resolveCurrentArtworkUrl(state(null), '/api/v1/computer/art/e1?large=1'), '/api/v1/computer/art/e1?large=1');
  assert.equal(await resolveCurrentArtworkUrl(state(null), ''), '');
  assert.equal(await resolveCurrentArtworkUrl(state(null), 'ftp://example.test/a.jpg'), '');
  assert.equal(await resolveCurrentArtworkUrl(state(null), 'https://example.test/a.jpg'), '', 'no item to relay it for');
  assert.equal(currentArtworkUrl(state({ id: 'x', thumbnail: '/api/v1/assets/t1' })), '/api/v1/assets/t1');
  const shell = readFileSync(new URL('../src/modes/visualizer.js', import.meta.url), 'latin1');
  for (const name of ['stationImageUrl', 'resolveArtworkRelay', 'getBrowserState', 'isBrowserPlayingAudio']) assert.match(shell, new RegExp(`\\b${name}\\(`), name);
});

test('the overlays\' Motion says when nothing showing can be moved (GPU shaders, overlays anchored to the screen)', async () => {
  const { OVERLAY_IDS, overlayRow } = await import('../src/visualizer/overlay-catalog.js');
  const { overlaysMotionApplies } = await import('../src/visualizer/overlay-controller.js');
  const gpu = OVERLAY_IDS.find((id) => overlayRow(id).gpu === true);
  const anchored = OVERLAY_IDS.find((id) => overlayRow(id).anchored === true && overlayRow(id).gpu !== true);
  const sheet = OVERLAY_IDS.find((id) => !overlayRow(id).anchored && overlayRow(id).gpu !== true);
  assert.ok(gpu && anchored && sheet);
  assert.equal(overlaysMotionApplies([]), true, 'nothing yet: not grayed');
  assert.equal(overlaysMotionApplies([{ id: gpu }]), false);
  assert.equal(overlaysMotionApplies([{ id: anchored }, { id: gpu }]), false);
  assert.equal(overlaysMotionApplies([{ id: anchored }, { id: sheet }]), true);
  assert.equal(OVERLAY_PANEL_TEXT.motionCanvasOnly, 'Applies to canvas overlays');
});

test('parseStl: an ASCII file whose bytes 80-83 read as a small count stays ASCII; huge ASCII files are refused cleanly', async () => {
  const { MAX_ASCII_STL_BYTES } = await import('../src/visualizer/model3d-parser.js');
  const rest = new TextDecoder().decode(asciiStl()).split('\n').slice(1).join('\n');
  const nul = String.fromCharCode(0);
  const head = `${'solid sample'.padEnd(80, nul)}${String.fromCharCode(1)}${nul}${nul}${nul}`;
  const bytes = new TextEncoder().encode(`${head}\n${rest}`);
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(80, true), 1, 'reads as one triangle');
  assert.ok(84 + 50 < bytes.length, 'and the file is long enough for it');
  const mesh = parseStl(bytes.buffer);
  assert.equal(mesh.vertexCount, 3);
  const r = Math.SQRT1_2;
  [-r, -r, 0, r, -r, 0, -r, r, 0].forEach((value, index) => assert.ok(near(mesh.positions[index], value), `ASCII read: ${index}`));
  assert.equal(MAX_ASCII_STL_BYTES, 16 * 1024 * 1024);
  const big = new Uint8Array(MAX_ASCII_STL_BYTES + 1);
  big.set(new TextEncoder().encode('solid big\n'));
  assert.throws(() => parseStl(big.buffer), /too large/);
});

test('parseGlb: a part without texture coordinates beside one with them gets spherical ones, not (0, 0)', () => {
  const bin = new Uint8Array(36 + 24 + 36);
  const view = new DataView(bin.buffer);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) => view.setFloat32(index * 4, value, true));
  [0.25, 0.75, 0.5, 0.75, 0.25, 0.5].forEach((value, index) => view.setFloat32(36 + index * 4, value, true));
  [0, 0, 1, 1, 0, 1, 0, 1, 2].forEach((value, index) => view.setFloat32(60 + index * 4, value, true));
  const mesh = parseGlb(glb({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 } }, { attributes: { POSITION: 2 } }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
      { buffer: 0, byteOffset: 60, byteLength: 36 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC3' },
    ],
  }, bin));
  assert.equal(mesh.vertexCount, 6);
  assert.deepEqual([...mesh.uvs.subarray(0, 6)], [0.25, 0.75, 0.5, 0.75, 0.25, 0.5], 'the textured part keeps its own');
  for (let vertex = 3; vertex < 6; vertex += 1) {
    const [x, y, z] = mesh.positions.subarray(vertex * 3, vertex * 3 + 3);
    const length = Math.hypot(x, y, z) || 1;
    const u = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
    const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, y / length))) / Math.PI;
    assert.ok(near(mesh.uvs[vertex * 2], u) && near(mesh.uvs[vertex * 2 + 1], v), `vertex ${vertex}: spherical`);
  }
  assert.ok([...mesh.uvs.subarray(6)].some((value) => value !== 0), 'not all at (0, 0)');
});

test('local 3D files: a fingerprint without crypto.subtle (an insecure origin) is deterministic and tells files apart', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  if (descriptor && descriptor.configurable === false) {
    t.skip('this runtime will not let the test hide crypto');
    return;
  }
  Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true, writable: true });
  try {
    const data = binaryStl([TRIANGLE]);
    const first = await loadLocalModel3dFile({ name: 'plain.stl', arrayBuffer: async () => data });
    const again = await loadLocalModel3dFile({ name: 'plain.stl', arrayBuffer: async () => data.slice(0) });
    const different = data.slice(0);
    new DataView(different).setFloat32(84 + 24, 4, true);
    const other = await loadLocalModel3dFile({ name: 'plain.stl', arrayBuffer: async () => different });
    assert.match(first.id, /^local:plain\.stl:[0-9a-f]{24}$/);
    assert.equal(again.id, first.id, 'the same file, the same id');
    assert.notEqual(other.id, first.id);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else delete globalThis.crypto;
  }
});

test('Wikimedia 3D search accepts .stl URLs with utm query parameters and loads them', async () => {
  resetModel3dCaches();
  const stlUrl = 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Skull.stl?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original';
  const calls = [];
  const deps = {
    async getJson(url) {
      calls.push(url);
      return {
        query: {
          pages: {
            10: { pageid: 10, index: 1, title: 'File:Skull.stl', imageinfo: [{ url: stlUrl, size: 1024 }] },
            11: { pageid: 11, index: 2, title: 'File:Other.obj', imageinfo: [{ url: 'https://upload.wikimedia.org/a/Other.obj?utm_source=commons', size: 1024 }] },
          },
        },
      };
    },
    async getArrayBuffer(url) {
      calls.push(url);
      assert.equal(url, stlUrl);
      return binaryStl([TRIANGLE]);
    },
  };
  const found = await searchModels3d({ sources: ['wikimedia'], query: 'skull', deps });
  assert.deepEqual(found.map((card) => [card.id, card.url]), [['wm:10', stlUrl]]);
  const mesh = await loadModel3dMesh(found[0], { deps });
  assert.equal(mesh.vertexCount, 3);
  assert.ok(calls.includes(stlUrl));
});

test('the 3D controller: Next clears refill backoff to retry immediately, and playCard wakes the loop', async () => {
  let failSearch = true;
  const r = rig({
    settings: { visualizer3dSources: ['wikimedia'] },
    search: async () => {
      if (failSearch) throw new Error('offline');
      return [{ id: 'wm:42', source: 'wikimedia', title: 'Bust', url: 'https://upload.wikimedia.org/a/Bust.stl', format: 'stl', identifier: '42' }];
    },
    load: async (card) => (card.source === 'builtin' ? buildBuiltinMesh(card.id) : parseStl(binaryStl([TRIANGLE]))),
  });
  const { flow } = r;
  flow.setOn(true);
  await settle(() => r.searches.length === 1);
  // First refill failed and set a 30s backoff; clock has NOT advanced.
  failSearch = false;
  click(flow.panel.nextButton);
  await settle(() => r.searches.length === 2);
  assert.equal(r.searches.length, 2, 'Next cleared refillRetryAt and retried immediately');
  // playCard wakes the loop promptly even when already on.
  const wakesBefore = r.wakes;
  assert.equal(await flow.playCard(BUILTIN_3D_MODELS[0]), true);
  assert.ok(r.wakes > wakesBefore, 'playCard woke the visualizer loop');
  flow.destroy();
});

test('the 3D controller: setBrightness dims canvas immediately, local hide never blocks reopen, and off/on cleans up canvas listeners', async () => {
  const r = rig();
  const { flow } = r;
  // Brightness set before canvas exists applies as soon as canvas is created, and updates live without tick().
  flow.setBrightness(45);
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  assert.equal(flow.canvas.style.opacity, '0.45', 'stored brightness applied to new canvas');
  flow.setBrightness(60);
  assert.equal(flow.canvas.style.opacity, '0.6', 'live brightness update without tick');
  flow.setBrightness(100);
  assert.equal(flow.canvas.style.opacity, '', 'full brightness clears inline opacity');

  // Hiding a local file does not persist its local: id to hidden, so reopening succeeds.
  const stl = binaryStl([TRIANGLE]);
  const file = { name: 'reopen.stl', size: stl.byteLength, arrayBuffer: async () => stl };
  assert.equal(await flow.loadFile(file), true);
  const localId = flow.active.id;
  assert.ok(localId.startsWith('local:'));
  await flow.hide();
  assert.ok(!flow.hidden.includes(localId), 'local model id is never persisted to hidden');
  assert.equal(await flow.loadFile(file), true, 'reopening hidden local file succeeds');

  // A local id previously persisted in visualizer3dHidden (from an older build) is cleared on explicit open.
  flow.applySettings(normalizeVisualizerExtras({ visualizer3dOn: true, visualizer3dHidden: [localId] }));
  assert.ok(flow.hidden.includes(localId));
  assert.equal(await flow.loadFile(file), true, 'explicit open clears stale hidden local id');
  assert.ok(!flow.hidden.includes(localId));

  // Toggling off -> on removes webglcontextlost/restored listeners on the dropped canvas instead of leaking via listen().
  const firstCanvas = flow.canvas;
  let lostCount = 0;
  flow.tick(frame(1), { bars: 0 });
  const prevRenderer = flow.renderer;
  let rendererLost = 0;
  const origLost = prevRenderer.contextLost.bind(prevRenderer);
  prevRenderer.contextLost = () => { rendererLost += 1; origLost(); };
  firstCanvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(rendererLost, 1);
  flow.setOn(false);
  // Dispatching on the dropped canvas should not invoke any active renderer listener.
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  flow.tick(frame(2), { bars: 0 });
  const secondRenderer = flow.renderer;
  const origSecondLost = secondRenderer.contextLost.bind(secondRenderer);
  secondRenderer.contextLost = () => { lostCount += 1; origSecondLost(); };
  firstCanvas.dispatchEvent(new Event('webglcontextlost'));
  assert.equal(lostCount, 0, 'dropped canvas listeners were removed');
  flow.destroy();
});

/* ---------------- Words and files ---------------- */

const BRITISH = /colour|favourite|centre|grey|licence/i;

test('3D Overlays: American spelling in every label, title and placeholder', async () => {
  const r = rig();
  const { flow } = r;
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  await flow.search('');
  flow.save();
  const texts = [];
  const walk = (node) => {
    texts.push(node.textContent || '');
    for (const name of ['title', 'aria-label', 'placeholder']) texts.push(node.getAttribute(name) || '');
    for (const child of node.children) if (child instanceof FakeNodeEl) walk(child);
  };
  walk(r.body);
  for (const text of texts) assert.doesNotMatch(text, BRITISH, text);
  assert.ok(texts.includes('3D Overlays on'));
  assert.ok(texts.includes('Original Color'));
  for (const value of [...Object.values(MODEL3D_SOURCE_LABELS), ...MODEL3D_QUICK_CHIPS]) assert.doesNotMatch(value, BRITISH);
  flow.destroy();
});

test('3D Overlays files: ASCII only; index.js stays under its line budget', () => {
  const files = [
    'src/visualizer/model3d-parser.js', 'src/visualizer/model3d-builtin.js', 'src/visualizer/model3d-search.js',
    'src/visualizer/model3d-renderer.js', 'src/visualizer/model3d-panel.js', 'src/visualizer/model3d-controller.js',
    'src/visualizer/index.js', 'src/visualizer/visualizer.css', 'src/lib/visualizer-settings.js', 'src/lib/http.js',
    'tests/visualizer-model3d.test.js', 'src/modes/visualizer.js', 'worldmedia_server.py',
  ];
  for (const file of files) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'latin1');
    assert.doesNotMatch(text, /[^\x00-\x7f]/, file);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /[\r\n]/, file);
  }
  const index = readFileSync(new URL('../src/visualizer/index.js', import.meta.url), 'latin1');
  assert.ok(index.split('\n').length - 1 < 3270, 'index.js under 3,270 lines');
  const css = readFileSync(new URL('../src/visualizer/visualizer.css', import.meta.url), 'latin1');
  assert.doesNotMatch(css, /filter:/);
  const noTabStops = new RegExp(['tab', 'index'].join(''), 'i');
  for (const file of files.slice(0, 6)) assert.doesNotMatch(readFileSync(new URL(`../${file}`, import.meta.url), 'latin1'), noTabStops, file);
});

test('Hold (vj-controls.js): the model goes on moving and drawn with the music, no change by the bar; Next still changes it; released, the bars count again', async () => {
  const r = rig({ settings: { visualizer3dBars: 2 } });
  const { flow } = r;
  change(flow.panel.toggle, true);
  await settle(() => Boolean(flow.active));
  flow.tick(frame(1), { bars: 0.1 });
  const drawer = r.renderers.made[0];
  assert.ok(drawer, 'drawn');
  const changes = flow.stats.changes;
  // Accumulate 1.5 bars (just shy of 2) before Hold so we verify release does not jump immediately.
  flow.tick(frame(1.5), { bars: 1.6 });
  assert.equal(flow.stats.changes, changes, 'still before 2-bar threshold');
  const draws = drawer.draws.length;
  for (let n = 0; n < 40; n += 1) flow.tick(frame(2 + n), { bars: 1.7 + n * 0.5, hold: true });
  await settle(() => false, 10);
  assert.equal(flow.stats.changes, changes, 'no change by the bar while held');
  assert.equal(drawer.draws.length - draws, 40, 'drawn every frame while held');
  assert.equal(drawer.draws.at(-1).moving, true, 'and moving');
  // Release Hold: 0.6 bars later must NOT jump immediately (units reset cleanly on Hold).
  flow.tick(frame(43), { bars: 22.3 });
  await settle(() => false, 5);
  assert.equal(flow.stats.changes, changes, 'no immediate model jump right after Hold release');
  // redraw() clears tickTime so a still/paused snapshot redraws on the same state.time.
  const beforeRedraw = drawer.draws.length;
  flow.tick(frame(43), { bars: 22.3 });
  assert.equal(drawer.draws.length, beforeRedraw, 'duplicate timestamp skipped normally');
  flow.redraw();
  flow.tick(frame(43), { bars: 22.3 });
  assert.equal(drawer.draws.length, beforeRedraw + 1, 'redraw() forces a fresh 3D draw on same timestamp');
  // By hand: still changes while held.
  flow.tick(frame(44), { bars: 22.5, hold: true });
  await flow.next();
  await settle(() => flow.stats.changes > changes);
  assert.equal(flow.stats.changes, changes + 1, 'Next changes it while held');
  // Released: 2 bars later, a new model.
  const after = flow.stats.changes;
  for (let n = 0; n < 12; n += 1) flow.tick(frame(50 + n), { bars: 30 + n * 0.5 });
  await settle(() => flow.stats.changes > after);
  assert.ok(flow.stats.changes > after, 'changes by the bar again once released');
  flow.destroy();
});

/* ---------------- My 3D Folder subfolders ---------------- */

const FOLDER_MANIFEST = Object.freeze({
  version: 1,
  models: [
    { id: 'user3d:robot.glb', title: 'Robot', file: 'robot.glb', tags: [] },
    { id: 'user3d:aliens/alien_gray.glb', title: 'Alien Gray', file: 'aliens/alien_gray.glb', folder: 'aliens', tags: [], animated: true },
    { id: 'user3d:aliens/alien_blue.glb', file: 'aliens/alien_blue.glb', folder: 'aliens', tags: [] },
    { id: 'user3d:dancers/duos/club.glb', title: 'Club', file: 'dancers/duos/club.glb', folder: 'dancers/duos', tags: [] },
    { id: 'user3d:My Dancers/duo_punk.glb', title: 'Duo Punk', file: 'My Dancers/duo_punk.glb', folder: 'My Dancers', tags: [] },
    { title: 'Escape', file: '../x.glb' },
    { title: 'Escape', file: 'a/../x.glb' },
    { title: 'Escape', file: 'a\\x.glb' },
    { title: 'Escape', file: '%2e%2e/x.glb' },
    { title: 'Again', file: 'ALIENS/alien_gray.glb' },
  ],
});

test('My 3D Folder subfolders: packCards keeps safe folder paths with their folder; traversal and odd paths are refused', () => {
  assert.equal(MODEL3D_PACK_MAX_MODELS, 5000);
  const cards = packCards(FOLDER_MANIFEST, 'user-pack');
  assert.deepEqual(cards.map((card) => [card.id, card.title, card.identifier, card.folder]), [
    ['user3d:robot.glb', 'Robot', 'robot.glb', undefined],
    ['user3d:aliens/alien_gray.glb', 'Alien Gray', 'aliens/alien_gray.glb', 'aliens'],
    ['user3d:aliens/alien_blue.glb', 'alien_blue', 'aliens/alien_blue.glb', 'aliens'],
    ['user3d:dancers/duos/club.glb', 'Club', 'dancers/duos/club.glb', 'dancers/duos'],
    ['user3d:My Dancers/duo_punk.glb', 'Duo Punk', 'My Dancers/duo_punk.glb', 'My Dancers'],
  ]);
  assert.ok(!Object.hasOwn(cards[0], 'folder'), 'a top-folder model has no folder');
  assert.equal(cards[1].animated, true);
  // The bundled models stay plain file names.
  assert.deepEqual(packCards({ models: [{ file: 'sub/x.glb' }, { file: 'x.glb' }] }, 'builtin').map((card) => card.file), ['x.glb']);
  for (const file of ['robot.glb', 'aliens/alien_gray.glb', 'My Dancers/duo_punk.glb', 'a/b/c/d/x.glb', 'x.y/z.glb', `${'f'.repeat(60)}/x.glb`]) {
    assert.equal(isSafeUserPackFile(file), true, file);
  }
  for (const file of [
    '../x.glb', 'a/../x.glb', 'a/..', 'a\\x.glb', '%2e%2e/x.glb', 'a/%2e%2e/x.glb', 'a%2fx.glb', 'My%20Dancers/x.glb', '/x.glb', 'a/',
    'a//x.glb', '.hidden/x.glb', '_a/x.glb', ' a/x.glb', 'a /x.glb', 'a./x.glb', 'CON/x.glb', 'con.d/x.glb', 'a/NUL.glb', 'a/.x.glb',
    'a/x .glb', 'a/b/c/d/e/x.glb', `${'f'.repeat(61)}/x.glb`, 'a\u0000/x.glb', 'a\n/x.glb', 'C:/x.glb', 'a:b/x.glb', 'a/x.glb/',
    `${Array(4).fill('d'.repeat(58)).join('/')}/x.glb`, 'x.GLB', '', null, 7,
  ]) {
    assert.equal(isSafeUserPackFile(file), false, String(file));
  }
  assert.equal(formatModel3dFolder('duos_and_trios'), 'Duos And Trios');
  assert.equal(formatModel3dFolder('dancers/duos'), 'Dancers / Duos');
  assert.equal(formatModel3dFolder('My Dancers'), 'My Dancers');
  assert.equal(formatModel3dFolder('sci-fi.bots/UFOs'), 'Sci Fi Bots / UFOs');
  assert.equal(formatModel3dFolder(''), '');
  // Saved cards keep only the file: the folder comes from it.
  assert.equal(model3dFolderOf({ id: 'user3d:aliens/a.glb', source: 'user-pack', identifier: 'aliens/a.glb' }), 'aliens');
  assert.equal(model3dFolderOf({ id: 'user3d:a.glb', source: 'user-pack', identifier: 'a.glb' }), '');
  assert.equal(model3dFolderOf({ id: 'user3d:x', source: 'user-pack', identifier: '../a/x.glb' }), '');
  assert.equal(model3dFolderOf({ id: 'user3d:x', source: 'user-pack', folder: '../evil', identifier: 'aliens/a.glb' }), 'aliens');
  assert.equal(model3dFolderOf({ id: 'user3d:x', source: 'user-pack', folder: '../evil', identifier: '../a/x.glb' }), '');
  assert.equal(model3dFolderOf({ id: 'ia:x', source: 'internet-archive', identifier: 'a/b.glb' }), '');
  const kept = normalizeVisualizer3dSaved([{ ...cards[3] }]);
  assert.equal(model3dFolderOf(kept[0]), 'dancers/duos');
});

test('My 3D Folder subfolders: a search finds models by their folder name too', async () => {
  resetModel3dCaches();
  const deps = { getUserPackJson: async () => FOLDER_MANIFEST };
  const ids = async (query) => (await searchModels3d({ sources: ['user-pack'], query, limit: 50, deps })).map((card) => card.id);
  assert.deepEqual(await ids('aliens'), ['user3d:aliens/alien_gray.glb', 'user3d:aliens/alien_blue.glb']);
  assert.deepEqual(await ids('duos'), ['user3d:dancers/duos/club.glb']);
  assert.deepEqual(await ids('dancers'), ['user3d:dancers/duos/club.glb', 'user3d:My Dancers/duo_punk.glb']);
  assert.equal((await ids('')).length, 5);
});

test('My 3D Folder subfolders: a model is loaded by its path, each part encoded (a space is %20); unsafe paths are never asked for', async () => {
  resetModel3dCaches();
  const asked = [];
  const deps = {
    getUserPackArrayBuffer: async (path) => {
      asked.push(path);
      return sampleGlb();
    },
  };
  const cards = packCards(FOLDER_MANIFEST, 'user-pack');
  for (const card of cards.slice(1)) checkMesh(await loadModel3dMesh(card, { deps }), card.id);
  assert.deepEqual(asked, [
    '/api/v1/models3d/aliens/alien_gray.glb', '/api/v1/models3d/aliens/alien_blue.glb', '/api/v1/models3d/dancers/duos/club.glb',
    '/api/v1/models3d/My%20Dancers/duo_punk.glb',
  ]);
  for (const identifier of ['../x.glb', 'a/../x.glb', 'a\\x.glb', '%2e%2e/x.glb', '/x.glb', 'a//x.glb', 'a/b/c/d/e/x.glb']) {
    await assert.rejects(loadModel3dMesh({ id: `user3d:${identifier}`, source: 'user-pack', identifier }, { deps }), /cannot be loaded/, identifier);
  }
  assert.equal(asked.length, 4);
});

/** A controller searching `cards` (the rig's), with the Folders pills' helpers. */
function folderRig(cards, settings = {}) {
  const r = rig({
    settings: { visualizer3dSources: ['builtin', 'user-pack'], ...settings },
    search: () => cards(),
    load: async () => buildBuiltinMesh('builtin:torus_knot'),
  });
  const { panel } = r.flow;
  const pills = () => panel.foldersGroup.children;
  const pill = (id) => pills().find((node) => node.getAttribute('data-3d-folder') === id);
  const pick = (id) => {
    const event = new Event('click');
    Object.defineProperty(event, 'target', { value: pill(id) });
    panel.foldersGroup.dispatchEvent(event);
  };
  return {
    ...r, panel, pills, pill, pick, texts: () => pills().map((node) => node.textContent),
  };
}

test('My 3D Folder subfolders: the Folders pills stay hidden for a flat folder and show All, each folder and the top folder', async () => {
  const flat = folderRig(() => packCards({ models: [{ file: 'robot.glb' }, { file: 'zebra.glb' }] }, 'user-pack'));
  await flat.flow.search('');
  assert.equal(flat.flow.results.length, 2);
  assert.deepEqual(flat.flow.userPackFolders, []);
  assert.equal(flat.panel.foldersField.hidden, true, 'no subfolder: no Folders row');
  flat.flow.destroy();

  const r = folderRig(() => [BUILTIN_3D_MODELS[0], ...packCards(FOLDER_MANIFEST, 'user-pack')]);
  assert.equal(r.panel.foldersField.hidden, true, 'hidden until a search');
  await r.flow.search('');
  assert.equal(r.panel.foldersField.hidden, false);
  assert.deepEqual(r.texts(), ['All (5)', 'Aliens (2)', 'Dancers / Duos (1)', 'My Dancers (1)', 'Top folder (1)']);
  assert.deepEqual(r.pills().map((node) => node.getAttribute('data-3d-folder')), ['', 'aliens', 'dancers/duos', 'My Dancers', MODEL3D_ROOT_FOLDER]);
  assert.deepEqual(r.pills().map((node) => node.getAttribute('aria-pressed')), ['true', 'false', 'false', 'false', 'false']);
  // The rows name the subfolder beside the source.
  const rows = r.panel.results.children;
  assert.equal(rows.length, 6);
  const folderTags = rows.map((row) => row.children.find((node) => node.className.includes('viz-3d-folder-tag'))?.textContent || '');
  assert.deepEqual(folderTags, ['', '', 'Aliens', 'Aliens', 'Dancers / Duos', 'My Dancers']);
  assert.ok(rows[2].children.some((node) => node.className === 'viz-clip-tag viz-3d-tag' && node.textContent === 'My 3D Folder'), 'the source tag stays');
  // Only Built-in or only the top folder: no Folders row.
  r.flow.setSources(['builtin']);
  assert.equal(r.panel.foldersField.hidden, true);
  assert.deepEqual(r.flow.userPackFolders, []);
  r.flow.destroy();
});

test('My 3D Folder subfolders: a Folders pill narrows the list and Free-Flow at once (no new search); All brings every model back', async () => {
  const r = folderRig(() => [BUILTIN_3D_MODELS[0], ...packCards(FOLDER_MANIFEST, 'user-pack')]);
  const { flow } = r;
  const { panel } = flow;
  await flow.search('');
  const searches = r.searches.length;
  r.pick('aliens');
  assert.equal(flow.userPackFolder, 'aliens');
  assert.deepEqual(flow.results.map((card) => card.id), [BUILTIN_3D_MODELS[0].id, 'user3d:aliens/alien_gray.glb', 'user3d:aliens/alien_blue.glb'],
    'the other sources stay; My 3D Folder gives only that folder');
  assert.deepEqual(flow.queue.map((card) => card.id).sort(), flow.results.map((card) => card.id).sort(), 'Free-Flow plays the same models');
  assert.equal(panel.results.children.length, 3);
  assert.deepEqual(r.texts(), ['All (5)', 'Aliens (2)', 'Dancers / Duos (1)', 'My Dancers (1)', 'Top folder (1)'], 'every folder stays to choose from');
  assert.equal(r.pill('aliens').getAttribute('aria-pressed'), 'true');
  assert.equal(r.pill('').getAttribute('aria-pressed'), 'false');
  assert.equal(r.searches.length, searches, 'no new search');
  // Play and + Add answer for the rows shown.
  await flow.play(2);
  assert.equal(flow.active.id, 'user3d:aliens/alien_blue.glb');
  r.pick(MODEL3D_ROOT_FOLDER);
  assert.deepEqual(flow.results.map((card) => card.id), [BUILTIN_3D_MODELS[0].id, 'user3d:robot.glb']);
  assert.deepEqual(flow.queue.map((card) => card.id).sort(), flow.results.map((card) => card.id).sort());
  r.pick('dancers/duos');
  assert.deepEqual(flow.results.map((card) => card.id), [BUILTIN_3D_MODELS[0].id, 'user3d:dancers/duos/club.glb']);
  r.pick('');
  assert.equal(flow.userPackFolder, '');
  assert.equal(flow.results.length, 6);
  assert.equal(flow.queue.length, 6);
  assert.equal(panel.results.children.length, 6);
  assert.equal(r.searches.length, searches);
  // An unknown folder is All.
  flow.setUserPackFolder('nope');
  assert.equal(flow.userPackFolder, '');
  flow.destroy();
});

test('My 3D Folder subfolders: Free-Flow shuffles only the chosen folder, refills included', async () => {
  const r = folderRig(() => packCards(FOLDER_MANIFEST, 'user-pack'), { visualizer3dSources: ['user-pack'] });
  const { flow } = r;
  await flow.search('');
  r.pick('aliens');
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  const shown = new Set();
  for (let step = 0; step < 8; step += 1) {
    await flow.next();
    await settle(() => !flow.loading);
    shown.add(flow.active.id);
  }
  assert.deepEqual([...shown].sort(), ['user3d:aliens/alien_blue.glb', 'user3d:aliens/alien_gray.glb']);
  assert.ok(r.searches.length > 1, 'refilled from the search');
  flow.destroy();
});

test('My 3D Folder subfolders: a chosen folder gone from a new search goes back to All', async () => {
  let cards = packCards(FOLDER_MANIFEST, 'user-pack');
  const r = folderRig(() => cards);
  const { flow } = r;
  await flow.search('');
  r.pick('My Dancers');
  assert.equal(flow.results.length, 1);
  cards = cards.filter((card) => card.folder !== 'My Dancers');
  await flow.search('');
  assert.equal(flow.userPackFolder, '');
  assert.equal(flow.results.length, 4);
  assert.deepEqual(r.texts(), ['All (4)', 'Aliens (2)', 'Dancers / Duos (1)', 'Top folder (1)']);
  assert.equal(r.pill('').getAttribute('aria-pressed'), 'true');
  // Every model in subfolders: no Top folder pill.
  cards = cards.filter((card) => card.folder);
  await flow.search('');
  assert.deepEqual(r.texts(), ['All (3)', 'Aliens (2)', 'Dancers / Duos (1)']);
  // Hiding the last model of the chosen folder goes back to All too.
  r.pick('dancers/duos');
  await flow.play(0);
  assert.equal(flow.active.id, 'user3d:dancers/duos/club.glb');
  await flow.hide();
  assert.equal(flow.userPackFolder, '');
  assert.deepEqual(r.texts(), ['All (2)', 'Aliens (2)']);
  assert.deepEqual(model3dFolders(flow.allResults), [{ id: 'aliens', label: 'Aliens', count: 2 }]);
  flow.destroy();
});

test('My 3D Folder subfolders: Saved & Hidden survive deep paths (up to 240 chars) and spaces; search, note count and vanished-folder refills stay accurate', async () => {
  const deepFolder = `${'a'.repeat(55)}/${'b'.repeat(55)}/${'c'.repeat(55)}/${'d'.repeat(55)}`;
  const deepFile = `${deepFolder}/model_deep_1.glb`;
  assert.equal(deepFile.length, 240);
  assert.equal(isSafeUserPackFile(deepFile), true);
  const deepId = `user3d:${deepFile}`;
  assert.equal(deepId.length, 247);

  const cards = packCards({
    version: 1,
    models: [
      { id: 'user3d:aliens/alien_gray.glb', title: 'Alien Gray', file: 'aliens/alien_gray.glb', animated: true },
      { id: 'user3d:My Dancers/duo_punk.glb', title: 'Duo Punk', file: 'My Dancers/duo_punk.glb' },
      { id: deepId, title: 'Deep Model', file: deepFile },
    ],
  }, 'user-pack');
  assert.equal(cards.length, 3);
  assert.equal(cards[1].id, 'user3d:My Dancers/duo_punk.glb');
  assert.equal(cards[2].id, deepId);

  const savedRoundTrip = normalizeVisualizer3dSaved(cards);
  assert.deepEqual(savedRoundTrip.map((card) => [card.id, card.identifier, model3dFolderOf(card)]), [
    ['user3d:aliens/alien_gray.glb', 'aliens/alien_gray.glb', 'aliens'],
    ['user3d:My Dancers/duo_punk.glb', 'My Dancers/duo_punk.glb', 'My Dancers'],
    [deepId, deepFile, deepFolder],
  ]);
  const hiddenRoundTrip = normalizeVisualizer3dHidden(cards.map((card) => card.id));
  assert.deepEqual(hiddenRoundTrip, [
    'user3d:aliens/alien_gray.glb', 'user3d:My Dancers/duo_punk.glb', deepId,
  ]);

  // Controller save/hide round-trip, folder-filtered userPackNote, search reset, and vanished-folder refill.
  let disk = packCards(FOLDER_MANIFEST, 'user-pack');
  const r = rig({
    settings: { visualizer3dSources: ['user-pack'] },
    search: (options) => {
      options.onUserPackTotal?.(disk.length);
      const q = String(options.query || '').toLowerCase();
      return q ? disk.filter((card) => `${card.title} ${card.folder || ''}`.toLowerCase().includes(q)) : disk;
    },
    load: async () => buildBuiltinMesh('builtin:torus_knot'),
  });
  const { flow } = r;
  const { panel } = flow;
  await flow.search('');
  assert.equal(panel.userPackNote.textContent, 'My 3D Folder: 5 models ready to shuffle (WorldMediaWindows-data/models3d)');
  flow.setUserPackFolder('aliens');
  assert.equal(panel.userPackNote.textContent, 'My 3D Folder: 2 of 5 models in this search (WorldMediaWindows-data/models3d)');
  // Saving and hiding a space-named subfolder model persists cleanly through compactModel + normalizers.
  flow.setUserPackFolder('My Dancers');
  assert.equal(flow.results.length, 1);
  flow.add(0);
  assert.deepEqual(r.saved.visualizer3dSaved.map((card) => [card.id, card.identifier]), [
    ['user3d:My Dancers/duo_punk.glb', 'My Dancers/duo_punk.glb'],
  ]);
  assert.equal(normalizeVisualizer3dSaved(r.saved.visualizer3dSaved)[0].identifier, 'My Dancers/duo_punk.glb');
  // Search while folder-filtered: matching query keeps folder; non-matching folder resets to All.
  await flow.search('punk');
  assert.equal(flow.userPackFolder, 'My Dancers');
  assert.equal(flow.results.length, 1);
  await flow.search('gray');
  assert.equal(flow.userPackFolder, '');
  assert.deepEqual(flow.results.map((card) => card.id), ['user3d:aliens/alien_gray.glb']);
  // Refill when the chosen folder vanishes on disk recovers to All instead of stalling Free-Flow.
  await flow.search('');
  flow.setUserPackFolder('My Dancers');
  flow.setOn(true);
  await settle(() => Boolean(flow.active));
  disk = disk.filter((card) => card.folder !== 'My Dancers');
  flow.queue.length = 0;
  await flow.next();
  await settle(() => !flow.loading);
  assert.equal(flow.userPackFolder, '', 'vanished folder resets to All during refill');
  assert.ok(flow.results.length === 4 && flow.active.source === 'user-pack');
  flow.destroy();
});

test('Get 3D Packs: beside Open with its drawer closed under that row; nothing asked until opened, and destroy ends it', async () => {
  const asked = [];
  const timers = [];
  const r = rig({
    settings: { visualizer3dOn: true, visualizer3dSources: ['builtin'] },
    packsDeps: {
      request: async (path, options = {}) => {
        asked.push([options.method || 'GET', path]);
        if (path.endsWith('/install')) return { job: { state: 'running', packId: 'robots', title: 'Robots', phase: 'downloading' } };
        return { packs: [], installed: {}, job: { state: 'idle' }, offline: false, catalogError: '' };
      },
      setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
      clearTimeout: (id) => { timers[id - 1] = null; },
    },
  });
  const { flow } = r;
  const { panel } = flow;
  assert.equal(panel.sourceButtons.length, 5, 'the five Search in pills stay');
  assert.equal(panel.packsButton.textContent, 'Get 3D Packs');
  assert.equal(panel.packsButton.getAttribute('aria-expanded'), 'false');
  assert.equal(panel.openRow.children[panel.openRow.children.indexOf(panel.openButton) + 1], panel.packsButton);
  const inside = panel.searchBox.children;
  assert.equal(inside[inside.indexOf(panel.openRow) + 1], panel.packsDrawer);
  assert.equal(panel.packsDrawer.hidden, true);
  // The Folder note still sits right under the Search in pills.
  assert.equal(inside.indexOf(panel.userPackNote), 1);
  flow.tick({ time: 1 });
  await flow.search('robot');
  assert.deepEqual(asked, [], 'no request at start, while playing or searching');
  click(panel.packsButton);
  await settle(() => asked.length > 0);
  assert.deepEqual(asked, [['GET', '/api/v1/models3d-packs/catalog']]);
  assert.equal(panel.packsDrawer.hidden, false);
  await flow.packsDrawer.install('robots');
  assert.equal(timers.filter(Boolean).length, 1, 'polls while it runs');
  assert.equal(timers[0].ms, 400);
  flow.destroy();
  assert.equal(timers.filter(Boolean).length, 0, 'destroy clears the poll timer');
});
