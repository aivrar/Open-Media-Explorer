/**
 * 3D Overlays: a small, dependency-free reader for the two model formats the
 * panel offers, binary or ASCII STL and glTF 2.0 (binary .glb, or a .gltf
 * with its buffers fetched separately). Every model comes out the same way
 * (normalizeMesh): plain triangles (no index), centered, scaled to a radius
 * of 1, with normals, texture coordinates and the barycentric corners the
 * Neon Wireframe look draws its edges from.
 *
 * Nothing here touches the network or the GPU. Bad data never reads out of
 * bounds: every view is checked first and a clean Error is thrown.
 */

import { MAX_MODEL3D_BONES, rigBoneKey } from './model3d-rig.js';

/** Most triangles drawn: bigger meshes keep every n-th triangle. */
export const MAX_MODEL3D_TRIANGLES = 80000;
/** Most key frames read per track of a baked clip. */
const MAX_ANIMATION_KEYS = 4096;

const DRACO_MESSAGE = 'Compressed Draco GLB is not supported.';
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPONENTS = Object.freeze({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 });
const COMPONENT_BYTES = Object.freeze({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 });
const MAX_NODE_DEPTH = 64;

function toBuffer(data) {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  throw new Error('The model data is not readable.');
}

const finite = (value) => (Number.isFinite(value) ? value : 0);

/** The spherical texture coordinate of the point (x, y, z) about the
 *  center, into uvs[at], uvs[at + 1]. */
function sphericalUv(uvs, at, x, y, z) {
  const length = Math.hypot(x, y, z) || 1;
  uvs[at] = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
  uvs[at + 1] = 0.5 - Math.asin(Math.max(-1, Math.min(1, y / length))) / Math.PI;
}

/** Spherical texture coordinates for a mesh that has none. */
function sphericalUvs(positions, count) {
  const uvs = new Float32Array(count * 2);
  for (let index = 0; index < count; index += 1) {
    sphericalUv(uvs, index * 2, positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]);
  }
  return uvs;
}

/** A model whose parts differ: the triangles flagged in `missing` (of the
 *  first `triangles`) get spherical coordinates about the model's center,
 *  as a model with none at all would, instead of all sitting at (0, 0). */
function fillMissingUvs(positions, uvs, missing, triangles) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < triangles * 3; index += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const value = finite(positions[index * 3 + axis]);
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  const center = [0, 1, 2].map((axis) => (Number.isFinite(min[axis]) ? (min[axis] + max[axis]) / 2 : 0));
  for (let tri = 0; tri < triangles; tri += 1) {
    if (!missing[tri]) continue;
    for (let corner = 0; corner < 3; corner += 1) {
      const p = (tri * 3 + corner) * 3;
      sphericalUv(uvs, (tri * 3 + corner) * 2, finite(positions[p]) - center[0], finite(positions[p + 1]) - center[1], finite(positions[p + 2]) - center[2]);
    }
  }
}

/**
 * The common shape of every model: `positions` (Float32Array, 3 per vertex,
 * 3 vertices per triangle), optional `normals` (same length), optional `uvs`
 * (2 per vertex), `color` [r, g, b] (0..1) and `textureBlob`. Optional per
 * vertex: `colors` (3 each, 0..1), `joints` and `weights` (4 each, a skin):
 * kept with their triangles, and on the mesh only when given.
 */
export function normalizeMesh(input = {}) {
  return normalizeMeshWithTransform(input).mesh;
}

/** normalizeMesh, and the transform it applied: v' = scale * (v - center). */
function normalizeMeshWithTransform({
  positions, normals = null, uvs = null, color = null, textureBlob = null, colors = null, joints = null, weights = null,
} = {}) {
  if (!positions || typeof positions.length !== 'number') throw new Error('The model has no vertices.');
  const triangles = Math.floor(positions.length / 9);
  if (triangles < 1) throw new Error('The model has no triangles.');
  // Huge meshes: every n-th triangle, spread evenly.
  const keep = Math.min(triangles, MAX_MODEL3D_TRIANGLES);
  const stride = triangles / keep;
  const centered = new Float64Array(keep * 9);
  const hasNormals = Boolean(normals && normals.length >= triangles * 9);
  const hasUvs = Boolean(uvs && uvs.length >= triangles * 6);
  const nrm = new Float32Array(keep * 9);
  const uv = hasUvs ? new Float32Array(keep * 6) : null;
  const rgb3 = colors && colors.length >= triangles * 9 ? new Float32Array(keep * 9) : null;
  const skinned = Boolean(joints && weights && joints.length >= triangles * 12 && weights.length >= triangles * 12);
  const jnt = skinned ? new Float32Array(keep * 12) : null;
  const wgt = skinned ? new Float32Array(keep * 12) : null;
  let kept = 0;
  for (let out = 0; out < keep; out += 1) {
    const from = Math.min(triangles - 1, Math.floor(out * stride));
    for (let corner = 0; corner < 3; corner += 1) {
      const src = from * 3 + corner;
      const dst = kept * 3 + corner;
      for (let axis = 0; axis < 3; axis += 1) {
        centered[dst * 3 + axis] = finite(Number(positions[src * 3 + axis]));
        if (hasNormals) nrm[dst * 3 + axis] = finite(Number(normals[src * 3 + axis]));
      }
      if (uv) {
        uv[dst * 2] = finite(Number(uvs[src * 2]));
        uv[dst * 2 + 1] = finite(Number(uvs[src * 2 + 1]));
      }
      if (rgb3) for (let axis = 0; axis < 3; axis += 1) rgb3[dst * 3 + axis] = Math.max(0, Math.min(1, finite(Number(colors[src * 3 + axis]))));
      if (skinned) {
        for (let k = 0; k < 4; k += 1) {
          jnt[dst * 4 + k] = finite(Number(joints[src * 4 + k]));
          wgt[dst * 4 + k] = finite(Number(weights[src * 4 + k]));
        }
      }
    }
    const at = kept * 9;
    const ux = centered[at + 3] - centered[at]; const uy = centered[at + 4] - centered[at + 1]; const uz = centered[at + 5] - centered[at + 2];
    const vx = centered[at + 6] - centered[at]; const vy = centered[at + 7] - centered[at + 1]; const vz = centered[at + 8] - centered[at + 2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 0) kept += 1;
  }
  if (!kept) throw new Error('The model has no triangles with visible size.');
  const count = kept * 3;
  // Center the bounding box, scale to radius 1.
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (let index = 0; index < count; index += 1) {
    const x = centered[index * 3]; const y = centered[index * 3 + 1]; const z = centered[index * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) / 2; const cy = (minY + maxY) / 2; const cz = (minZ + maxZ) / 2;
  let radius = 0;
  for (let index = 0; index < count; index += 1) {
    centered[index * 3] -= cx; centered[index * 3 + 1] -= cy; centered[index * 3 + 2] -= cz;
    const r = Math.hypot(centered[index * 3], centered[index * 3 + 1], centered[index * 3 + 2]);
    if (r > radius) radius = r;
  }
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('The model has no visible size.');
  const scale = 1 / radius;
  const pos = new Float32Array(count * 3);
  for (let index = 0; index < pos.length; index += 1) pos[index] = centered[index] * scale;
  // Normals: given ones made unit length; missing or zero ones from the face.
  for (let tri = 0; tri < kept; tri += 1) {
    const a = tri * 9;
    const ux = pos[a + 3] - pos[a]; const uy = pos[a + 4] - pos[a + 1]; const uz = pos[a + 5] - pos[a + 2];
    const vx = pos[a + 6] - pos[a]; const vy = pos[a + 7] - pos[a + 1]; const vz = pos[a + 8] - pos[a + 2];
    let fx = uy * vz - uz * vy; let fy = uz * vx - ux * vz; let fz = ux * vy - uy * vx;
    const fl = Math.hypot(fx, fy, fz);
    if (fl > 1e-20) { fx /= fl; fy /= fl; fz /= fl; } else { fx = 0; fy = 0; fz = 1; }
    for (let corner = 0; corner < 3; corner += 1) {
      const n = a + corner * 3;
      const nl = Math.hypot(nrm[n], nrm[n + 1], nrm[n + 2]);
      if (hasNormals && nl > 1e-12 && Number.isFinite(nl)) {
        nrm[n] /= nl; nrm[n + 1] /= nl; nrm[n + 2] /= nl;
      } else {
        nrm[n] = fx; nrm[n + 1] = fy; nrm[n + 2] = fz;
      }
    }
  }
  const barycentric = new Float32Array(count * 3);
  for (let tri = 0; tri < kept; tri += 1) {
    barycentric[tri * 9] = 1;
    barycentric[tri * 9 + 4] = 1;
    barycentric[tri * 9 + 8] = 1;
  }
  const rgb = Array.isArray(color) || ArrayBuffer.isView(color)
    ? [0, 1, 2].map((at) => Math.max(0, Math.min(1, finite(Number(color[at])))))
    : null;
  const mesh = {
    positions: pos,
    normals: nrm.subarray(0, count * 3),
    uvs: uv ? uv.subarray(0, count * 2) : sphericalUvs(pos, count),
    barycentric,
    vertexCount: count,
    color: rgb || [0.86, 0.86, 0.9],
    hasColor: Boolean(rgb),
    textureBlob: textureBlob || null,
  };
  if (rgb3) {
    mesh.colors = rgb3.subarray(0, count * 3);
    mesh.hasColor = true;
  }
  if (skinned) {
    mesh.joints = jnt.subarray(0, count * 4);
    mesh.weights = wgt.subarray(0, count * 4);
  }
  return { mesh, center: [cx, cy, cz], scale };
}

/* ---------------- STL ---------------- */

function decodeText(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  let text = '';
  for (let index = 0; index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
  return text;
}

function parseBinaryStl(view, count) {
  const keep = Math.min(count, MAX_MODEL3D_TRIANGLES);
  const positions = new Float32Array(keep * 9);
  const normals = new Float32Array(keep * 9);
  for (let tri = 0; tri < keep; tri += 1) {
    const at = 84 + Math.floor(tri * (count / keep)) * 50;
    const nx = view.getFloat32(at, true); const ny = view.getFloat32(at + 4, true); const nz = view.getFloat32(at + 8, true);
    for (let corner = 0; corner < 3; corner += 1) {
      const p = at + 12 + corner * 12;
      const o = tri * 9 + corner * 3;
      positions[o] = view.getFloat32(p, true);
      positions[o + 1] = view.getFloat32(p + 4, true);
      positions[o + 2] = view.getFloat32(p + 8, true);
      normals[o] = nx; normals[o + 1] = ny; normals[o + 2] = nz;
    }
  }
  return normalizeMesh({ positions, normals });
}

function parseAsciiStl(text) {
  const body = text.replace(/^[\t ]*(?:end)?solid\b[^\r\n]*/gim, '');
  const ends = /(?:^|\s)endfacet(?=\s|$)/gi;
  const tokens = /(?:^|\s)(facet|endfacet|vertex)(?=\s|$)/gi;
  const coords = /\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)(?=\s|$)/y;
  let count = 0;
  while (ends.test(body)) count += 1;
  if (!count) throw new Error('The STL file holds no triangles.');
  const keep = Math.min(count, MAX_MODEL3D_TRIANGLES);
  const positions = new Float64Array(keep * 9);
  let match;
  let triangle = 0;
  let written = 0;
  let corner = -1;
  let pick = 0;
  const invalid = () => new Error('The STL file has an invalid facet.');
  while ((match = tokens.exec(body)) !== null) {
    const token = match[1].toLowerCase();
    if (token === 'endfacet') {
      if (corner !== 3) throw invalid();
      if (triangle === pick) {
        written += 1;
        pick = Math.floor(written * (count / keep));
      }
      triangle += 1;
      corner = -1;
    } else if (token === 'facet') {
      if (corner !== -1) throw invalid();
      corner = 0;
    } else {
      if (corner < 0 || corner >= 3) throw invalid();
      coords.lastIndex = tokens.lastIndex;
      const vertex = coords.exec(body);
      if (!vertex) throw invalid();
      const values = [Number(vertex[1]), Number(vertex[2]), Number(vertex[3])];
      if (!values.every(Number.isFinite)) throw invalid();
      if (triangle === pick) positions.set(values, written * 9 + corner * 3);
      tokens.lastIndex = coords.lastIndex;
      corner += 1;
    }
  }
  if (corner !== -1) throw invalid();
  return normalizeMesh({ positions });
}

/** The largest ASCII STL read (bytes): parsing text this size already takes
 *  a while on the page's thread. Binary files have their own limits. */
export const MAX_ASCII_STL_BYTES = 16 * 1024 * 1024;

/** A binary or ASCII STL file (ArrayBuffer) as a normalized mesh. */
export function parseStl(arrayBuffer) {
  const buffer = toBuffer(arrayBuffer);
  if (buffer.byteLength < 15) throw new Error('The STL file is empty.');
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const head = decodeText(bytes.subarray(0, Math.min(bytes.length, 512)));
  const textual = /^\s*solid\b/i.test(head);
  if (buffer.byteLength >= 84) {
    const count = view.getUint32(80, true);
    const expected = 84 + count * 50;
    // A binary header can begin with "solid" too: such a file is read as
    // binary only when its size matches its triangle count exactly (an
    // ASCII file's bytes 80-83 can read as a small count).
    if (count > 0 && (textual ? expected === buffer.byteLength : expected <= buffer.byteLength)) return parseBinaryStl(view, count);
  }
  if (textual) {
    if (buffer.byteLength > MAX_ASCII_STL_BYTES) throw new Error('This text STL file is too large (16 MB at most). Save it as binary STL.');
    return parseAsciiStl(decodeText(bytes));
  }
  throw new Error('The STL file is damaged.');
}

/* ---------------- glTF 2.0 ---------------- */

function identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

/** Column-major 4x4 product a * b. */
function multiply(a, b) {
  const out = new Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row] * b[col * 4 + k];
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

function nodeMatrix(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16 && node.matrix.every(Number.isFinite)) return node.matrix.slice();
  const t = Array.isArray(node.translation) ? node.translation.map(Number) : [0, 0, 0];
  const r = Array.isArray(node.rotation) ? node.rotation.map(Number) : [0, 0, 0, 1];
  const s = Array.isArray(node.scale) ? node.scale.map(Number) : [1, 1, 1];
  let [x, y, z, w] = [finite(r[0]), finite(r[1]), finite(r[2]), Number.isFinite(r[3]) ? r[3] : 1];
  const ql = Math.hypot(x, y, z, w) || 1;
  x /= ql; y /= ql; z /= ql; w /= ql;
  const sx = Number.isFinite(s[0]) ? s[0] : 1; const sy = Number.isFinite(s[1]) ? s[1] : 1; const sz = Number.isFinite(s[2]) ? s[2] : 1;
  return [
    (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    finite(t[0]), finite(t[1]), finite(t[2]), 1,
  ];
}

/** The inverse-transpose of the upper 3x3 (for normals), up to scale and
 *  with the determinant's sign taken out. Row-major 3x3. */
function normalMatrix(m) {
  const a = m[0]; const b = m[4]; const c = m[8];
  const d = m[1]; const e = m[5]; const f = m[9];
  const g = m[2]; const h = m[6]; const i = m[10];
  const cof = [
    e * i - f * h, f * g - d * i, d * h - e * g,
    c * h - b * i, a * i - c * g, b * g - a * h,
    b * f - c * e, c * d - a * f, a * e - b * d,
  ];
  const det = a * cof[0] + b * cof[1] + c * cof[2];
  const sign = det < 0 ? -1 : 1;
  return { values: cof.map((value) => value * sign), reflected: sign < 0 };
}

function decodeBase64(text) {
  if (typeof atob === 'function') {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
    return out.buffer;
  }
  if (typeof Buffer === 'function') {
    const bytes = Buffer.from(text, 'base64');
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  throw new Error('The model buffer cannot be decoded.');
}

function isDraco(json) {
  const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  if (required.includes('KHR_draco_mesh_compression')) return true;
  for (const mesh of Array.isArray(json.meshes) ? json.meshes : []) {
    for (const primitive of Array.isArray(mesh?.primitives) ? mesh.primitives : []) {
      if (primitive?.extensions?.KHR_draco_mesh_compression) return true;
    }
  }
  return false;
}

/**
 * A glTF 2.0 document as a normalized mesh: `json` the parsed document,
 * `buffers` ArrayBuffers by buffer index (a data: URI is decoded here),
 * `images` Blobs by image uri (a .gltf's textures, optional).
 */
export function parseGltfParts({ json, buffers = [], images = {} } = {}) {
  if (!json || typeof json !== 'object') throw new Error('The model description is missing.');
  if (isDraco(json)) throw new Error(DRACO_MESSAGE);
  const required = Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [];
  if (required.some((name) => /meshopt|quantization/i.test(String(name)))) throw new Error('Compressed GLB is not supported.');
  const version = String(json.asset?.version || '2.0');
  if (!/^2\.\d+$/.test(version)) throw new Error('Only glTF 2.0 models are supported.');
  const definitions = Array.isArray(json.buffers) ? json.buffers : [];
  const bufferList = definitions.map((entry, index) => {
    if (buffers[index] instanceof ArrayBuffer) return buffers[index];
    const uri = typeof entry?.uri === 'string' ? entry.uri : '';
    const comma = uri.indexOf(',');
    if (uri.startsWith('data:') && comma > 0 && uri.slice(0, comma).includes(';base64')) return decodeBase64(uri.slice(comma + 1));
    return null;
  });
  const views = Array.isArray(json.bufferViews) ? json.bufferViews : [];
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];

  const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;

  function viewBytes(viewIndex) {
    const view = views[viewIndex];
    if (!view) throw new Error('The model refers to missing data.');
    const buffer = bufferList[view.buffer];
    const declared = definitions[view.buffer]?.byteLength;
    if (!buffer) throw new Error('The model data is missing.');
    const { byteOffset: offset = 0, byteLength: length, byteStride: stride = 0 } = view;
    if (![offset, length, stride, declared].every(nonnegative) || declared > buffer.byteLength || offset + length > declared) {
      throw new Error('The model data is out of range.');
    }
    return { buffer, offset, length, stride };
  }

  function accessorReader(viewIndex, relative, count, type, components, normalized, tightlyPacked = false) {
    const { buffer, offset, length, stride } = viewBytes(viewIndex);
    const size = COMPONENT_BYTES[type];
    const element = components * size;
    const step = stride || element;
    if (!nonnegative(relative) || relative % size || (offset + relative) % size || step < element
      || (stride && (tightlyPacked || stride % 4 || stride > 252))
      || relative + (count - 1) * step + element > length) {
      throw new Error('The model accessor is out of range.');
    }
    const start = offset + relative;
    const data = new DataView(buffer);
    return (item, component) => {
      const at = start + item * step + component * size;
      if (type === 5126) return data.getFloat32(at, true);
      if (type === 5125) return data.getUint32(at, true);
      if (type === 5123) return data.getUint16(at, true) / (normalized ? 65535 : 1);
      if (type === 5121) return data.getUint8(at) / (normalized ? 255 : 1);
      const value = type === 5122 ? data.getInt16(at, true) : data.getInt8(at);
      return normalized ? Math.max(-1, value / (type === 5122 ? 32767 : 127)) : value;
    };
  }

  // Read only the vertices needed by the retained triangles. Sparse accessors
  // can describe far more vertices than there are bytes in the file.
  const readers = new Map();
  function readAccessor(index, wantComponents, indices = false) {
    const key = `${index}/${wantComponents}/${indices}`;
    if (readers.has(key)) return readers.get(key);
    const accessor = accessors[index];
    const { count, type, componentType, normalized, bufferView, byteOffset = 0, sparse } = accessor || {};
    if (COMPONENTS[type] !== wantComponents || !Number.isInteger(componentType) || !COMPONENT_BYTES[componentType] || !nonnegative(count)
      || count < 1 || count > 0xffffffff || (indices && (normalized || ![5121, 5123, 5125].includes(componentType)))) {
      throw new Error('The model has an unreadable accessor.');
    }
    const read = bufferView === undefined ? () => 0
      : accessorReader(bufferView, byteOffset, count, componentType, wantComponents, normalized, indices);
    let get = read;
    if (sparse) {
      const { count: overrides, indices: keys, values } = sparse;
      if (!nonnegative(overrides) || overrides < 1 || overrides > count || ![5121, 5123, 5125].includes(keys?.componentType) || !values) {
        throw new Error('The model has an unreadable sparse accessor.');
      }
      const keyAt = accessorReader(keys.bufferView, keys.byteOffset ?? 0, overrides, keys.componentType, 1, false, true);
      const valueAt = accessorReader(values.bufferView, values.byteOffset ?? 0, overrides, componentType, wantComponents, normalized, true);
      let previous = -1;
      for (let at = 0; at < overrides; at += 1) {
        const next = keyAt(at, 0);
        if (next <= previous || next >= count) throw new Error('The sparse accessor index is out of range.');
        previous = next;
      }
      get = (item, component) => {
        let low = 0; let high = overrides - 1;
        while (low <= high) {
          const mid = Math.floor((low + high) / 2);
          const candidate = keyAt(mid, 0);
          if (candidate === item) return valueAt(mid, component);
          if (candidate < item) low = mid + 1;
          else high = mid - 1;
        }
        return read(item, component);
      };
    }
    const reader = { count, get };
    readers.set(key, reader);
    return reader;
  }

  // The scene's nodes, with their world matrices.
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const scenes = Array.isArray(json.scenes) ? json.scenes : [];
  let roots = scenes[Number.isInteger(json.scene) ? json.scene : 0]?.nodes;
  if (!Array.isArray(roots)) {
    const children = new Set(nodes.flatMap((node) => (Array.isArray(node?.children) ? node.children : [])));
    roots = nodes.map((_, index) => index).filter((index) => !children.has(index));
  }
  const drawn = []; // { mesh, matrix }
  const seen = new Set();
  const visit = (index, parent, depth) => {
    const node = nodes[index];
    if (!node || depth > MAX_NODE_DEPTH || seen.has(index)) throw new Error('The model scene tree is damaged.');
    seen.add(index);
    const world = multiply(parent, nodeMatrix(node));
    if (Number.isInteger(node.mesh)) drawn.push({ mesh: node.mesh, matrix: world, skin: node.skin });
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child, world, depth + 1);
  };
  for (const root of roots) visit(root, identity(), 0);
  if (!nodes.length && !scenes.length && Array.isArray(json.meshes)) json.meshes.forEach((_, index) => drawn.push({ mesh: index, matrix: identity() }));

  // The first skin (none when it is missing, damaged or too large: the
  // model then shows unmoving, as before).
  const skin = readSkin(json, nodes, readAccessor);

  // Count triangles without expanding indices or reading unused vertices.
  const parts = [];
  let total = 0;
  for (const { mesh: meshIndex, matrix: nodeWorld, skin: skinIndex } of drawn) {
    // A skinned mesh sits in the skin's space: its node's own place is not used.
    const skinned = Boolean(skin) && skinIndex === 0;
    const matrix = skinned ? identity() : nodeWorld;
    const mesh = json.meshes?.[meshIndex];
    for (const primitive of Array.isArray(mesh?.primitives) ? mesh.primitives : []) {
      const mode = primitive?.mode ?? 4;
      const attrs = primitive?.attributes;
      if (![4, 5, 6].includes(mode) || !Number.isInteger(attrs?.POSITION)) continue;
      if (accessors[attrs.POSITION]?.componentType !== 5126) continue;
      const pos = readAccessor(attrs.POSITION, 3);
      const order = Number.isInteger(primitive.indices) ? readAccessor(primitive.indices, 1, true) : null;
      const corners = order?.count ?? pos.count;
      const count = mode === 4 ? Math.floor(corners / 3) : corners - 2;
      if (count <= 0) continue;
      parts.push({ primitive, mode, pos, order, matrix, count, end: total + count, skinned });
      total += count;
    }
  }
  if (!total) throw new Error('The model has no triangles.');
  const keep = Math.min(total, MAX_MODEL3D_TRIANGLES);
  const stride = total / keep;
  const positions = new Float64Array(keep * 9);
  const normals = new Float32Array(keep * 9);
  const uvs = parts.some(({ primitive }) => Number.isInteger(primitive.attributes.TEXCOORD_0)) ? new Float32Array(keep * 6) : null;
  // Triangles of a part without texture coordinates when another part has them.
  const noUvs = uvs ? new Uint8Array(keep) : null;
  // Each part's own material color (several colors: kept per vertex).
  const colors = new Float32Array(keep * 9);
  const partColors = [];
  const joints = skin ? new Float32Array(keep * 12) : null;
  const weights = skin ? new Float32Array(keep * 12) : null;
  let written = 0;
  let material = null;
  for (const { primitive, mode, pos, order, matrix, count, end, skinned } of parts) {
    if (Math.floor(written * stride) >= end) continue;
    const { NORMAL, TEXCOORD_0 } = primitive.attributes;
    const nrm = Number.isInteger(NORMAL) ? readAccessor(NORMAL, 3) : null;
    const tex = Number.isInteger(TEXCOORD_0) ? readAccessor(TEXCOORD_0, 2) : null;
    if ((nrm && nrm.count !== pos.count) || (tex && tex.count !== pos.count)) throw new Error('The model attribute count does not match its vertices.');
    const { values: nm, reflected } = normalMatrix(matrix);
    if (material === null && Number.isInteger(primitive.material)) material = json.materials?.[primitive.material] ?? null;
    const tint = primitiveColor(json, primitive);
    partColors.push(tint);
    const influence = skin && skinned ? skinReaders(primitive, pos.count, readAccessor) : null;
    for (; written < keep; written += 1) {
      const pick = Math.floor(written * stride);
      if (pick >= end) break;
      const tri = pick - (end - count);
      if (noUvs && !tex) noUvs[written] = 1;
      for (let corner = 0; corner < 3; corner += 1) {
        const c = reflected && corner > 0 ? 3 - corner : corner;
        let at = tri * 3 + c;
        if (mode === 5) at = tri + (tri % 2 && c < 2 ? 1 - c : c);
        if (mode === 6) at = c ? tri + c : 0;
        const vertex = order ? order.get(at, 0) : at;
        if (vertex >= pos.count) throw new Error('The model index is out of range.');
        const x = pos.get(vertex, 0); const y = pos.get(vertex, 1); const z = pos.get(vertex, 2);
        const o = written * 9 + corner * 3;
        positions[o] = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
        positions[o + 1] = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
        positions[o + 2] = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
        if (nrm) {
          const nx = nrm.get(vertex, 0); const ny = nrm.get(vertex, 1); const nz = nrm.get(vertex, 2);
          normals[o] = nm[0] * nx + nm[1] * ny + nm[2] * nz;
          normals[o + 1] = nm[3] * nx + nm[4] * ny + nm[5] * nz;
          normals[o + 2] = nm[6] * nx + nm[7] * ny + nm[8] * nz;
        }
        if (tex) {
          uvs[written * 6 + corner * 2] = tex.get(vertex, 0);
          uvs[written * 6 + corner * 2 + 1] = tex.get(vertex, 1);
        }
        colors[o] = tint.rgb[0]; colors[o + 1] = tint.rgb[1]; colors[o + 2] = tint.rgb[2];
        if (joints) writeInfluence(joints, weights, written * 12 + corner * 4, influence, vertex, skin.joints.length, !skinned);
      }
    }
  }
  if (noUvs?.includes(1)) fillMissingUvs(positions, uvs, noUvs, written);
  // The first material's base color and its embedded texture.
  let color = null;
  let textureBlob = null;
  const pbr = material?.pbrMetallicRoughness;
  if (Array.isArray(pbr?.baseColorFactor) && pbr.baseColorFactor.length >= 3) color = pbr.baseColorFactor.slice(0, 3).map(Number);
  const textureIndex = pbr?.baseColorTexture?.index;
  const image = Number.isInteger(textureIndex) ? json.images?.[json.textures?.[textureIndex]?.source] : null;
  if (image && typeof Blob === 'function') {
    try {
      if (Number.isInteger(image.bufferView)) {
        const { buffer, offset, length } = viewBytes(image.bufferView);
        textureBlob = new Blob([new Uint8Array(buffer, offset, length)], { type: image.mimeType || 'image/png' });
      } else if (typeof image.uri === 'string') {
        const embedded = /^data:(image\/(?:png|jpeg|webp));base64,(.*)$/i.exec(image.uri);
        const given = images && Object.hasOwn(images, image.uri) ? images[image.uri] : null;
        textureBlob = embedded ? new Blob([decodeBase64(embedded[2])], { type: embedded[1] }) : given || null;
      }
    } catch (_) {
      textureBlob = null; // the shape still shows, untextured
    }
  }
  const first = partColors[0];
  const several = partColors.some((tint) => tint.glow || tint.rgb.some((value, at) => Math.abs(value - first.rgb[at]) > 1e-3));
  const { mesh, center, scale } = normalizeMeshWithTransform({
    positions, normals, uvs, color, textureBlob, colors: several ? colors : null, joints, weights,
  });
  if (!textureBlob && typeof image?.uri === 'string' && !image.uri.startsWith('data:')) mesh.textureUri = image.uri;
  if (skin && mesh.joints) {
    try {
      mesh.rig = buildRig(json, nodes, skin, center, scale, readAccessor);
    } catch (_) {
      mesh.rig = null; // the model still shows, unmoving
    }
    if (!mesh.rig) {
      delete mesh.rig;
      delete mesh.joints;
      delete mesh.weights;
    }
  }
  return mesh;
}

/* ---------------- Colors and skins ---------------- */

const unitValue = (value) => Math.max(0, Math.min(1, finite(Number(value))));

/** A primitive's color: its base color (white under a texture, else a soft
 *  grey when none) lifted by its glow (emissive), and whether it glows. */
function primitiveColor(json, primitive) {
  const material = Number.isInteger(primitive?.material) ? json.materials?.[primitive.material] : null;
  const pbr = material?.pbrMetallicRoughness;
  const textured = Number.isInteger(pbr?.baseColorTexture?.index);
  const factor = Array.isArray(pbr?.baseColorFactor) && pbr.baseColorFactor.length >= 3 ? pbr.baseColorFactor : null;
  const base = factor ? [0, 1, 2].map((at) => unitValue(factor[at])) : (textured ? [1, 1, 1] : [0.86, 0.86, 0.9]);
  const given = Array.isArray(material?.emissiveFactor) ? material.emissiveFactor : null;
  const emissive = given ? [0, 1, 2].map((at) => unitValue(given[at])) : [0, 0, 0];
  return { rgb: base.map((value, at) => Math.min(1, value + emissive[at] * 0.85)), glow: emissive.some((value) => value > 0) };
}

/** skins[0]: { joints (node indices), ibm (Float64Array, 16 per joint) },
 *  or null when it is missing, has more than MAX_MODEL3D_BONES joints or is
 *  damaged. Missing inverse bind matrices are the identity (glTF). */
function readSkin(json, nodes, readAccessor) {
  const skin = Array.isArray(json.skins) ? json.skins[0] : null;
  const joints = Array.isArray(skin?.joints) ? skin.joints : null;
  if (!joints || !joints.length || joints.length > MAX_MODEL3D_BONES) return null;
  if (!joints.every((node) => Number.isInteger(node) && node >= 0 && node < nodes.length) || new Set(joints).size !== joints.length) return null;
  const ibm = new Float64Array(joints.length * 16);
  for (let joint = 0; joint < joints.length; joint += 1) {
    for (const at of [0, 5, 10, 15]) ibm[joint * 16 + at] = 1;
  }
  if (Number.isInteger(skin.inverseBindMatrices)) {
    try {
      const reader = readAccessor(skin.inverseBindMatrices, 16);
      if (reader.count < joints.length) return null;
      for (let joint = 0; joint < joints.length; joint += 1) {
        for (let at = 0; at < 16; at += 1) {
          const value = reader.get(joint, at);
          if (!Number.isFinite(value)) return null;
          ibm[joint * 16 + at] = value;
        }
      }
    } catch (_) {
      return null;
    }
  }
  return { joints: joints.slice(), ibm };
}

/** A skinned primitive's JOINTS_0 / WEIGHTS_0 readers, or null (missing or
 *  not one per vertex: the whole part follows the first joint). */
function skinReaders(primitive, vertices, readAccessor) {
  const { JOINTS_0, WEIGHTS_0 } = primitive.attributes;
  if (!Number.isInteger(JOINTS_0) || !Number.isInteger(WEIGHTS_0)) return null;
  try {
    const jointsAt = readAccessor(JOINTS_0, 4);
    const weightsAt = readAccessor(WEIGHTS_0, 4);
    if (jointsAt.count !== vertices || weightsAt.count !== vertices) return null;
    return { jointsAt, weightsAt };
  } catch (_) {
    return null;
  }
}

/** One vertex's four joints (0..jointCount - 1) and weights (summing to 1)
 *  at `at`; a skinned vertex with none given or no weight: all on joint 0.
 *  `rigid`: a part outside the skin (its node's place is already baked in)
 *  gets no weight at all, so the shader's zero-weight path keeps it still. */
function writeInfluence(joints, weights, at, influence, vertex, jointCount, rigid = false) {
  if (rigid) {
    for (let k = 0; k < 4; k += 1) { joints[at + k] = 0; weights[at + k] = 0; }
    return;
  }
  let sum = 0;
  for (let k = 0; k < 4; k += 1) {
    let joint = 0;
    let weight = 0;
    if (influence) {
      joint = Math.round(Number(influence.jointsAt.get(vertex, k)));
      weight = Number(influence.weightsAt.get(vertex, k));
      if (!Number.isFinite(weight) || weight < 0 || !Number.isFinite(joint)) weight = 0;
      joint = Number.isFinite(joint) ? Math.max(0, Math.min(jointCount - 1, joint)) : 0;
    }
    joints[at + k] = joint;
    weights[at + k] = weight;
    sum += weight;
  }
  if (sum > 1e-6) {
    for (let k = 0; k < 4; k += 1) weights[at + k] /= sum;
  } else {
    for (let k = 0; k < 4; k += 1) { joints[at + k] = 0; weights[at + k] = k === 0 ? 1 : 0; }
  }
}

function scaling(value) {
  return [value, 0, 0, 0, 0, value, 0, 0, 0, 0, value, 0, 0, 0, 0, 1];
}
function translating(x, y, z) {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}
function isIdentity(m) {
  const id = identity();
  return m.every((value, at) => Math.abs(value - id[at]) < 1e-9);
}

/** A node's rest translation, rotation (unit quaternion) and scale; a
 *  matrix is taken apart (no shear). */
function restTrs(node) {
  if (Array.isArray(node?.matrix) && node.matrix.length === 16 && node.matrix.every(Number.isFinite)) {
    const m = node.matrix;
    let sx = Math.hypot(m[0], m[1], m[2]) || 1;
    const sy = Math.hypot(m[4], m[5], m[6]) || 1;
    const sz = Math.hypot(m[8], m[9], m[10]) || 1;
    let r00 = m[0] / sx; let r10 = m[1] / sx; let r20 = m[2] / sx;
    const r01 = m[4] / sy; const r11 = m[5] / sy; const r21 = m[6] / sy;
    const r02 = m[8] / sz; const r12 = m[9] / sz; const r22 = m[10] / sz;
    // A reflected joint matrix (det < 0): put the sign into sx so R stays a proper rotation.
    const det = r00 * (r11 * r22 - r12 * r21) - r01 * (r10 * r22 - r12 * r20) + r02 * (r10 * r21 - r11 * r20);
    if (det < 0) { sx = -sx; r00 = -r00; r10 = -r10; r20 = -r20; }
    const trace = r00 + r11 + r22;
    let q;
    if (trace > 0) {
      const k = 0.5 / Math.sqrt(Math.max(1e-12, trace + 1));
      q = [(r21 - r12) * k, (r02 - r20) * k, (r10 - r01) * k, 0.25 / k];
    } else if (r00 > r11 && r00 > r22) {
      const k = 2 * Math.sqrt(Math.max(1e-12, 1 + r00 - r11 - r22));
      q = [0.25 * k, (r01 + r10) / k, (r02 + r20) / k, (r21 - r12) / k];
    } else if (r11 > r22) {
      const k = 2 * Math.sqrt(Math.max(1e-12, 1 + r11 - r00 - r22));
      q = [(r01 + r10) / k, 0.25 * k, (r12 + r21) / k, (r02 - r20) / k];
    } else {
      const k = 2 * Math.sqrt(Math.max(1e-12, 1 + r22 - r00 - r11));
      q = [(r02 + r20) / k, (r12 + r21) / k, 0.25 * k, (r10 - r01) / k];
    }
    const length = Math.hypot(...q) || 1;
    return { t: [m[12], m[13], m[14]], r: q.map((value) => value / length), s: [sx, sy, sz] };
  }
  const t = Array.isArray(node?.translation) ? node.translation.map(Number) : [0, 0, 0];
  const r = Array.isArray(node?.rotation) ? node.rotation.map(Number) : [0, 0, 0, 1];
  const s = Array.isArray(node?.scale) ? node.scale.map(Number) : [1, 1, 1];
  const q = [finite(r[0]), finite(r[1]), finite(r[2]), Number.isFinite(r[3]) ? r[3] : 1];
  const length = Math.hypot(...q) || 1;
  return {
    t: [finite(t[0]), finite(t[1]), finite(t[2])],
    r: q.map((value) => value / length),
    s: [0, 1, 2].map((at) => (Number.isFinite(s[at]) ? s[at] : 1)),
  };
}

/**
 * The skeleton in the mesh's normalized space. normalizeMesh moved every
 * vertex by S = Scale(scale) * Translate(-center); the bones follow:
 *   world'(bone) = S * world(bone) * Scale(1 / scale)
 * so a local rest translation is scale * t (rotations and scales stay), a
 * root's fixed parent transform A becomes S * A * Scale(1 / scale), and
 *   ibm' = Scale(scale) * ibm * S^-1
 * so world' * ibm' = S * (world * ibm) * S^-1: the same skinned vertex,
 * normalized, and the identity in the rest pose.
 */
function buildRig(json, nodes, skin, center, scale, readAccessor) {
  const { joints, ibm } = skin;
  if (!(scale > 0) || !Number.isFinite(scale)) return null;
  const parentOf = new Array(nodes.length).fill(-1);
  nodes.forEach((node, index) => {
    for (const child of Array.isArray(node?.children) ? node.children : []) {
      if (Number.isInteger(child) && child >= 0 && child < nodes.length && parentOf[child] === -1) parentOf[child] = index;
    }
  });
  const jointOfNode = new Map(joints.map((node, joint) => [node, joint]));
  const grow = scaling(scale);
  const shrink = scaling(1 / scale);
  const toNormal = multiply(grow, translating(-center[0], -center[1], -center[2]));
  const fromNormal = multiply(translating(center[0], center[1], center[2]), shrink);
  const raw = joints.map((nodeIndex, joint) => {
    // Up to the nearest joint above (or the scene): the fixed nodes between.
    let fixed = identity();
    let parent = -1;
    let above = parentOf[nodeIndex];
    for (let depth = 0; above >= 0; depth += 1) {
      if (depth > MAX_NODE_DEPTH) throw new Error('The model skeleton is damaged.');
      if (jointOfNode.has(above)) {
        parent = jointOfNode.get(above);
        break;
      }
      fixed = multiply(nodeMatrix(nodes[above]), fixed);
      above = parentOf[above];
    }
    const pre = multiply(multiply(parent < 0 ? toNormal : grow, fixed), shrink);
    const rest = restTrs(nodes[nodeIndex]);
    const name = typeof nodes[nodeIndex]?.name === 'string' ? nodes[nodeIndex].name.slice(0, 64) : `joint_${joint}`;
    return {
      name, key: rigBoneKey(name), joint, parentJoint: parent, pre: isIdentity(pre) ? null : Float64Array.from(pre),
      t: rest.t.map((value) => value * scale), r: rest.r, s: rest.s,
    };
  });
  // Parents first.
  const depthOf = new Array(raw.length).fill(-1);
  const depth = (joint) => {
    let steps = 0;
    for (let at = joint; at >= 0; at = raw[at].parentJoint) {
      steps += 1;
      if (steps > raw.length) throw new Error('The model skeleton is damaged.');
    }
    return steps;
  };
  raw.forEach((_, joint) => { depthOf[joint] = depth(joint); });
  const order = raw.map((_, joint) => joint).sort((a, b) => depthOf[a] - depthOf[b] || a - b);
  const boneOfJoint = new Map(order.map((joint, at) => [joint, at]));
  const bones = order.map((joint) => {
    const { parentJoint, ...bone } = raw[joint];
    return { ...bone, parent: parentJoint < 0 ? -1 : boneOfJoint.get(parentJoint) };
  });
  const inverse = new Float64Array(joints.length * 16);
  for (let joint = 0; joint < joints.length; joint += 1) {
    const given = Array.from(ibm.subarray(joint * 16, joint * 16 + 16));
    inverse.set(multiply(multiply(grow, given), fromNormal), joint * 16);
  }
  const boneOfNode = new Map(joints.map((node, joint) => [node, boneOfJoint.get(joint)]));
  return {
    bones, ibm: inverse, animation: readAnimation(json, boneOfNode, scale, readAccessor), center: center.slice(), scale,
  };
}

/** The first baked clip (animations[0]) on the skeleton's bones: tracks of
 *  LINEAR or STEP key frames (CUBICSPLINE read at its key values),
 *  translations normalized. Anything unreadable is left out; null when
 *  nothing is left. */
function readAnimation(json, boneOfNode, scale, readAccessor) {
  const clip = Array.isArray(json.animations) ? json.animations[0] : null;
  if (!clip || !Array.isArray(clip.channels) || !Array.isArray(clip.samplers)) return null;
  const tracks = [];
  let duration = 0;
  const maxTracks = MAX_MODEL3D_BONES * 3;
  for (const channel of clip.channels.slice(0, 512)) {
    if (tracks.length >= maxTracks) break;
    const bone = boneOfNode.get(channel?.target?.node);
    const path = channel?.target?.path;
    if (bone === undefined || !['translation', 'rotation', 'scale'].includes(path)) continue;
    const sampler = Number.isInteger(channel.sampler) ? clip.samplers[channel.sampler] : null;
    if (!sampler || !Number.isInteger(sampler.input) || !Number.isInteger(sampler.output)) continue;
    const interpolation = ['LINEAR', 'STEP', 'CUBICSPLINE'].includes(sampler.interpolation) ? sampler.interpolation : 'LINEAR';
    const size = path === 'rotation' ? 4 : 3;
    const cubic = interpolation === 'CUBICSPLINE';
    try {
      const input = readAccessor(sampler.input, 1);
      const output = readAccessor(sampler.output, size);
      const keys = input.count;
      if (keys < 1 || keys > MAX_ANIMATION_KEYS || output.count !== keys * (cubic ? 3 : 1)) continue;
      const times = new Float32Array(keys);
      const values = new Float32Array(keys * size);
      let good = true;
      for (let key = 0; key < keys && good; key += 1) {
        const time = input.get(key, 0);
        if (!Number.isFinite(time) || time < 0 || (key && time < times[key - 1])) good = false;
        times[key] = time;
        for (let c = 0; c < size && good; c += 1) {
          const value = output.get(cubic ? key * 3 + 1 : key, c);
          if (!Number.isFinite(value)) good = false;
          values[key * size + c] = path === 'translation' ? value * scale : value;
        }
        if (good && path === 'rotation') {
          const base = key * 4;
          const ql = Math.hypot(values[base], values[base + 1], values[base + 2], values[base + 3]);
          if (ql > 1e-9) {
            values[base] /= ql; values[base + 1] /= ql; values[base + 2] /= ql; values[base + 3] /= ql;
          } else {
            values[base] = 0; values[base + 1] = 0; values[base + 2] = 0; values[base + 3] = 1;
          }
        }
      }
      if (!good) continue;
      tracks.push({
        bone, path, interpolation: interpolation === 'STEP' ? 'STEP' : 'LINEAR', times, values,
      });
      duration = Math.max(duration, times[keys - 1]);
    } catch (_) {
      // an unreadable track is left out
    }
  }
  if (!tracks.length || !(duration > 0)) return null;
  const name = typeof clip.name === 'string' ? clip.name.slice(0, 64) : 'Clip';
  return { name, duration, tracks };
}

/** A glTF 2.0 binary (.glb, ArrayBuffer) as a normalized mesh. */
export function parseGlb(arrayBuffer) {
  const buffer = toBuffer(arrayBuffer);
  if (buffer.byteLength < 20) throw new Error('The GLB file is empty.');
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('This is not a GLB file.');
  if (view.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 models are supported.');
  const total = view.getUint32(8, true);
  if (total !== buffer.byteLength || view.getUint32(16, true) !== CHUNK_JSON) throw new Error('The GLB file is damaged.');
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (length % 4 || start + length > total) throw new Error('The GLB file is damaged.');
    if (type === CHUNK_JSON && json === null) {
      try {
        json = JSON.parse(decodeText(new Uint8Array(buffer, start, length)).replace(/\x00+$/, '').trim());
      } catch (_) {
        throw new Error('The GLB description is damaged.');
      }
    } else if (type === CHUNK_BIN && bin === null) {
      bin = buffer.slice(start, start + length);
    }
    offset = start + length;
  }
  if (!json || offset !== total) throw new Error('The GLB file is damaged.');
  return parseGltfParts({ json, buffers: bin ? [bin] : [] });
}
