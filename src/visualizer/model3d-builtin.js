/**
 * 3D Overlays: the built-in forms, made from maths in a few milliseconds
 * (nothing downloaded) and kept once made. Each is a normalizeMesh result.
 * Live Album Art 3D is a medallion whose faces carry planar texture
 * coordinates: the renderer lays the playing cover on them (usesArtwork).
 */

import { normalizeMesh } from './model3d-parser.js';

export const BUILTIN_3D_MODELS = Object.freeze([
  Object.freeze({ id: 'builtin:morph_sculpture', title: 'Morph Sculpture', tags: Object.freeze(['sculpture', 'statue', 'abstract', 'blob', 'morph', 'orb']) }),
  Object.freeze({ id: 'builtin:torus_knot', title: 'Torus Knot', tags: Object.freeze(['knot', 'torus', 'loop', 'abstract', 'pretzel']) }),
  Object.freeze({ id: 'builtin:crystal_gem', title: 'Crystal Gem', tags: Object.freeze(['crystal', 'gem', 'diamond', 'jewel', 'stone']) }),
  Object.freeze({ id: 'builtin:gyro_rings', title: 'Gyro Rings', tags: Object.freeze(['rings', 'gyro', 'atom', 'orbit', 'space', 'gyroscope']) }),
  Object.freeze({ id: 'builtin:star_orb', title: 'Star Polyhedron', tags: Object.freeze(['star', 'spiky', 'polyhedron', 'space', 'urchin']) }),
  Object.freeze({
    id: 'builtin:album_coin', title: 'Live Album Art 3D', tags: Object.freeze(['album', 'art', 'cover', 'music', 'coin', 'medallion']), usesArtwork: true,
  }),
].map((model) => Object.freeze({ source: 'builtin', format: 'builtin', identifier: model.id.slice(8), url: '', usesArtwork: false, ...model })));

const cache = new Map();

/** Triangles collected into growing plain arrays. */
function collector() {
  const positions = [];
  const normals = [];
  const uvs = [];
  return {
    positions, normals, uvs,
    vertex(p, n, uv) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n ? n[0] : 0, n ? n[1] : 0, n ? n[2] : 0);
      uvs.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    },
  };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
};

/** A parametric surface f(u, v) (u, v in 0..1) as uSeg x vSeg quads with
 *  smooth normals from finite differences. */
function surface(out, uSeg, vSeg, f, transform = null) {
  const e = 1e-3;
  const point = (u, v) => (transform ? transform(f(u, v)) : f(u, v));
  const normal = (u, v) => unit(cross(sub(point(u + e, v), point(u - e, v)), sub(point(u, v + e), point(u, v - e))));
  // Each grid point once (points, normals), then the quads.
  const grid = [];
  for (let i = 0; i <= uSeg; i += 1) {
    for (let j = 0; j <= vSeg; j += 1) {
      const u = i / uSeg; const v = j / vSeg;
      grid.push({ p: point(u, v), n: normal(u, v), uv: [u, v] });
    }
  }
  const at = (i, j) => grid[i * (vSeg + 1) + j];
  for (let i = 0; i < uSeg; i += 1) {
    for (let j = 0; j < vSeg; j += 1) {
      const corners = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      for (const k of [0, 1, 2, 0, 2, 3]) out.vertex(corners[k].p, corners[k].n, corners[k].uv);
    }
  }
}

function sculpture() {
  const out = collector();
  surface(out, 72, 48, (u, v) => {
    const theta = u * Math.PI * 2;
    const phi = v * Math.PI;
    const r = 0.78 + 0.16 * Math.sin(3 * phi) * Math.cos(2 * theta) + 0.08 * Math.cos(5 * theta) * Math.sin(phi)
      + 0.06 * Math.sin(4 * phi + theta);
    return [r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * 1.05, r * Math.sin(phi) * Math.sin(theta)];
  });
  return normalizeMesh({ positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), uvs: Float32Array.from(out.uvs) });
}

/** A (p, q) torus knot tube. */
function torusKnot(p = 3, q = 2) {
  const out = collector();
  const curve = (t) => {
    const a = t * Math.PI * 2;
    const r = 2 + Math.cos(q * a);
    return [r * Math.cos(p * a), -Math.sin(q * a), r * Math.sin(p * a)];
  };
  const tube = 0.42;
  surface(out, 240, 18, (u, v) => {
    const c = curve(u);
    const n = curve(u + 1e-3);
    const tangent = unit(sub(n, c));
    let side = unit(cross(tangent, [c[0], 0, c[2]]));
    if (!Number.isFinite(side[0])) side = [0, 1, 0];
    const up = unit(cross(side, tangent));
    const angle = v * Math.PI * 2;
    const ca = Math.cos(angle) * tube;
    const sa = -Math.sin(angle) * tube;
    return [c[0] + up[0] * ca + side[0] * sa, c[1] + up[1] * ca + side[1] * sa, c[2] + up[2] * ca + side[2] * sa];
  });
  return normalizeMesh({ positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), uvs: Float32Array.from(out.uvs) });
}

/** One faceted gem (flat facets: no normals given) at `center`, `scale`, turned `turn`. */
function gem(out, center, scale, turn, tilt) {
  const sides = 10;
  const place = (p) => {
    const ct = Math.cos(tilt); const st = Math.sin(tilt);
    const y = p[1] * ct - p[2] * st;
    const z = p[1] * st + p[2] * ct;
    return [center[0] + p[0] * scale, center[1] + y * scale, center[2] + z * scale];
  };
  const ring = (radius, y, offset) => Array.from({ length: sides }, (_, k) => {
    const a = (k + offset) / sides * Math.PI * 2 + turn;
    return [Math.cos(a) * radius, y, Math.sin(a) * radius];
  });
  const girdle = ring(1, 0, 0);
  const crown = ring(0.62, 0.42, 0.5);
  const table = [0, 0.46, 0];
  const culet = [0, -1.05, 0];
  const tri = (a, b, c) => { out.vertex(place(a)); out.vertex(place(b)); out.vertex(place(c)); };
  for (let k = 0; k < sides; k += 1) {
    const n = (k + 1) % sides;
    tri(table, crown[n], crown[k]);
    tri(girdle[k], crown[k], girdle[n]);
    tri(girdle[n], crown[k], crown[n]);
    tri(girdle[k], girdle[n], culet);
  }
}

function crystal() {
  const out = collector();
  gem(out, [0, 0.1, 0], 1, 0, 0);
  gem(out, [0.95, -0.35, 0.2], 0.48, 0.4, 0.5);
  gem(out, [-0.85, -0.4, -0.3], 0.42, 1.1, -0.45);
  gem(out, [0.1, -0.55, 0.9], 0.34, 0.7, 0.9);
  // Flat facets: normals are made from the faces, texture coordinates spherical.
  return normalizeMesh({ positions: Float32Array.from(out.positions) });
}

/** A ring with a beveled (rounded-square) cross-section. */
function ringSurface(out, radius, thickness, rotate) {
  surface(out, 120, 16, (u, v) => {
    const a = u * Math.PI * 2;
    const b = -v * Math.PI * 2;
    // Superellipse cross-section: squarish with soft bevels.
    const cb = Math.cos(b); const sb = Math.sin(b);
    const px = Math.sign(cb) * Math.abs(cb) ** 0.55 * thickness;
    const py = Math.sign(sb) * Math.abs(sb) ** 0.55 * thickness * 0.6;
    const r = radius + px;
    return [r * Math.cos(a), py, r * Math.sin(a)];
  }, rotate);
}

function gyroRings() {
  const out = collector();
  ringSurface(out, 1, 0.1, (p) => p);
  ringSurface(out, 0.84, 0.09, (p) => [p[0], -p[2], p[1]]);
  ringSurface(out, 0.68, 0.08, (p) => [-p[1], p[0], p[2]]);
  return normalizeMesh({ positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), uvs: Float32Array.from(out.uvs) });
}

/** An icosphere (one subdivision) with a spike over every face. */
function starOrb() {
  const t = (1 + Math.sqrt(5)) / 2;
  let vertices = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  // One subdivision.
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    if (!mids.has(key)) {
      vertices.push(unit([(vertices[a][0] + vertices[b][0]) / 2, (vertices[a][1] + vertices[b][1]) / 2, (vertices[a][2] + vertices[b][2]) / 2]));
      mids.set(key, vertices.length - 1);
    }
    return mids.get(key);
  };
  faces = faces.flatMap(([a, b, c]) => {
    const ab = mid(a, b); const bc = mid(b, c); const ca = mid(c, a);
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]];
  });
  vertices = vertices.map((v) => v.map((x) => x * 0.62));
  const out = collector();
  for (const [a, b, c] of faces) {
    const pa = vertices[a]; const pb = vertices[b]; const pc = vertices[c];
    const centroid = [(pa[0] + pb[0] + pc[0]) / 3, (pa[1] + pb[1] + pc[1]) / 3, (pa[2] + pb[2] + pc[2]) / 3];
    const apex = unit(centroid).map((x) => x * 1.25);
    for (const [p, q] of [[pa, pb], [pb, pc], [pc, pa]]) {
      out.vertex(p); out.vertex(q); out.vertex(apex);
    }
  }
  return normalizeMesh({ positions: Float32Array.from(out.positions) });
}

/** A beveled medallion with planar cover-art coordinates front and back,
 *  and a thin halo ring around it. */
function albumCoin() {
  const out = collector();
  const R = 1;
  const half = 0.09;
  const bevel = 0.07;
  const segments = 96;
  const angle = (k) => (k / segments) * Math.PI * 2;
  const faceUv = (x, y, back) => [0.5 + (back ? -x : x) / (2 * R), 0.5 - y / (2 * R)];
  for (let k = 0; k < segments; k += 1) {
    const a0 = angle(k); const a1 = angle(k + 1);
    const inner = R - bevel;
    const p = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
    // Front and back faces (fans).
    for (const [z, back] of [[half, false], [-half, true]]) {
      const n = [0, 0, back ? -1 : 1];
      const c = [0, 0, z];
      const q0 = p(a0, inner, z); const q1 = p(a1, inner, z);
      const order = back ? [c, q1, q0] : [c, q0, q1];
      for (const v of order) out.vertex(v, n, faceUv(v[0], v[1], back));
      // The bevel from the face to the rim.
      const r0 = p(a0, R, z * 0.55); const r1 = p(a1, R, z * 0.55);
      const bn0 = unit([Math.cos(a0), Math.sin(a0), back ? -1.2 : 1.2]);
      const bn1 = unit([Math.cos(a1), Math.sin(a1), back ? -1.2 : 1.2]);
      const quad = [[q0, bn0], [r0, bn0], [r1, bn1], [q0, bn0], [r1, bn1], [q1, bn1]];
      for (const index of back ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5]) {
        const [v, nn] = quad[index];
        out.vertex(v, nn, faceUv(v[0], v[1], back));
      }
    }
    // The rim band.
    const f0 = p(a0, R, half * 0.55); const f1 = p(a1, R, half * 0.55);
    const b0 = p(a0, R, -half * 0.55); const b1 = p(a1, R, -half * 0.55);
    const n0 = [Math.cos(a0), Math.sin(a0), 0]; const n1 = [Math.cos(a1), Math.sin(a1), 0];
    const u0 = k / segments; const u1 = (k + 1) / segments;
    out.vertex(f0, n0, [u0, 0.02]); out.vertex(b0, n0, [u0, 0.04]); out.vertex(b1, n1, [u1, 0.04]);
    out.vertex(f0, n0, [u0, 0.02]); out.vertex(b1, n1, [u1, 0.04]); out.vertex(f1, n1, [u1, 0.02]);
  }
  // The halo: a thin round ring in the coin's plane.
  surface(out, 120, 10, (u, v) => {
    const a = u * Math.PI * 2;
    const b = v * Math.PI * 2;
    const r = 1.24 + Math.cos(b) * 0.035;
    return [r * Math.cos(a), r * Math.sin(a), Math.sin(b) * 0.035];
  });
  const mesh = normalizeMesh({ positions: Float32Array.from(out.positions), normals: Float32Array.from(out.normals), uvs: Float32Array.from(out.uvs) });
  return mesh;
}

const BUILDERS = Object.freeze({
  'builtin:morph_sculpture': sculpture,
  'builtin:torus_knot': () => torusKnot(3, 2),
  'builtin:crystal_gem': crystal,
  'builtin:gyro_rings': gyroRings,
  'builtin:star_orb': starOrb,
  'builtin:album_coin': albumCoin,
});

/** The built-in model `id` as a normalized mesh (made once, then kept);
 *  an unknown id: the Morph Sculpture. */
export function buildBuiltinMesh(id) {
  const key = Object.hasOwn(BUILDERS, id) ? id : BUILTIN_3D_MODELS[0].id;
  if (!cache.has(key)) {
    const mesh = BUILDERS[key]();
    mesh.usesArtwork = Boolean(BUILTIN_3D_MODELS.find((model) => model.id === key)?.usesArtwork);
    mesh.builtinId = key;
    cache.set(key, mesh);
  }
  return cache.get(key);
}
