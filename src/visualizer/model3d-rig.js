/**
 * 3D Overlays: the skeleton of a rigged model (glTF 2.0 skins, read by
 * model3d-parser.js) posed every frame. Pure and dependency-free.
 *
 * A rig (mesh.rig) lives in the mesh's normalized space (centered, radius 1):
 *   bones      [{ name, key, joint, parent, pre, t, r, s }] parents first;
 *              `key` the semantic name (lower case), `joint` its index in
 *              the skin (JOINTS_0, ibm), `parent` a bones index or -1, `pre` a
 *              fixed column-major 4x4 between the parent (or the scene) and
 *              the bone (null: none), t / r / s the rest translation,
 *              rotation (quaternion x, y, z, w) and scale
 *   ibm        Float64Array(n * 16): the inverse bind matrices
 *   animation  { name, duration, tracks: [{ bone, path, interpolation,
 *              times, values }] } or null (the first baked clip)
 *
 * evaluateRig() poses it (live from the music, the baked clip, both, or the
 * rest pose) and packs each bone's skin matrix as three rows (vec4) into one
 * reusable Float32Array of MAX_MODEL3D_BONES * 12 floats, the renderer's
 * uniform vec4 u_bones[96] (WebGL1 guarantees 128 vertex vectors).
 */

export const MAX_MODEL3D_BONES = 32;
/** Floats in a packed pose: 3 rows of 4 per bone. */
export const MODEL3D_BONE_FLOATS = MAX_MODEL3D_BONES * 12;

export const MODEL3D_RIG_MODES = Object.freeze({
  live: Object.freeze({ label: 'Live music' }),
  clip: Object.freeze({ label: 'Baked clip' }),
  blend: Object.freeze({ label: 'Blended' }),
  static: Object.freeze({ label: 'Static' }),
});
export const MODEL3D_RIG_MODE_ORDER = Object.freeze(Object.keys(MODEL3D_RIG_MODES));
export const MODEL3D_RIG_ENERGIES = Object.freeze({
  calm: Object.freeze({ label: 'Calm', amplitude: 0.5 }),
  normal: Object.freeze({ label: 'Normal', amplitude: 1 }),
  wild: Object.freeze({ label: 'Wild', amplitude: 1.45 }),
});
export const MODEL3D_RIG_ENERGY_ORDER = Object.freeze(Object.keys(MODEL3D_RIG_ENERGIES));
/** The music's vigor (mood.js musicVigor) is held to this range on the rig. */
export const MODEL3D_RIG_VIGOR_MIN = 0.8;
export const MODEL3D_RIG_VIGOR_MAX = 1.2;
export function rigVigor(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(MODEL3D_RIG_VIGOR_MIN, Math.min(MODEL3D_RIG_VIGOR_MAX, number)) : 1;
}
/** Largest live turn of a limb (radians: arms pump overhead, wings sweep wide,
 *  jaws roar) and shift of a bone (model radii: hips squat and jump). */
export const MODEL3D_RIG_MAX_TURN = 2.6;
export const MODEL3D_RIG_MAX_SHIFT = 0.28;
/** How much of the live motion rides on the baked clip in Blended. */
const BLEND_LIVE = 0.6;

/* Zero garbage per frame: V8 boxes a fractional number passed to (or
   returned from) a function it does not inline, so the per-frame code hands
   such numbers to its helpers through this one reused array (or works them
   out inline), never as arguments or results. */
const ARG = new Float64Array(12);
const ARG_K = 0; // quatNlerpAt: the blend
const ARG_AMOUNT = 1; // quatScaledFromRest: the scale
const ARG_TIME = 2; // sampleTrack: the clip time
const ARG_BEAT = 3; // routineWeightsInto: the beat
const ARG_W = 4; // addScaled, lerpOffset: the weight
const ARG_RX = 5; // quatFromArgs: the Euler turns
const ARG_RY = 6;
const ARG_RZ = 7;
const ARG_CLIP = 8; // applyClip: how far the clip turns from the rest
const ARG_LIVE = 9; // applyLive: how much of the live motion
const ARG_STEP = 10; // turnRing: seconds since the last frame (negative: none, the time alone)
const ARG_SURGE = 11; // turnRing: the rings' speed


/** The semantic key of a bone name: lower case, a "rig:" prefix dropped,
 *  spaces and dots as underscores. */
export function rigBoneKey(name) {
  const text = String(name || '').trim().toLowerCase();
  const bare = text.includes(':') ? text.slice(text.lastIndexOf(':') + 1) : text;
  return bare.replace(/[\s.-]+/g, '_');
}

/* ---- Small math (column-major 4x4, quaternions x, y, z, w) ---- */

/** out[outAt..] = a[aAt..] * b[bAt..] (4x4, column-major, zero allocation). */
function mat4MulAt(out, outAt, a, aAt, b, bAt) {
  const a00 = a[aAt]; const a01 = a[aAt + 1]; const a02 = a[aAt + 2]; const a03 = a[aAt + 3];
  const a10 = a[aAt + 4]; const a11 = a[aAt + 5]; const a12 = a[aAt + 6]; const a13 = a[aAt + 7];
  const a20 = a[aAt + 8]; const a21 = a[aAt + 9]; const a22 = a[aAt + 10]; const a23 = a[aAt + 11];
  const a30 = a[aAt + 12]; const a31 = a[aAt + 13]; const a32 = a[aAt + 14]; const a33 = a[aAt + 15];
  for (let col = 0; col < 4; col += 1) {
    const bo = bAt + col * 4;
    const oo = outAt + col * 4;
    const b0 = b[bo]; const b1 = b[bo + 1]; const b2 = b[bo + 2]; const b3 = b[bo + 3];
    out[oo] = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[oo + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[oo + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[oo + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

/** out = a * b (4x4, column-major). */
export function mat4Multiply(out, a, b) {
  return mat4MulAt(out, 0, a, 0, b, 0);
}

/** out = T(t) * R(q) * S(s) (column-major). */
export function mat4FromTrs(out, t, q, s) {
  let x = Number.isFinite(q[0]) ? q[0] : 0; let y = Number.isFinite(q[1]) ? q[1] : 0; let z = Number.isFinite(q[2]) ? q[2] : 0;
  let w = Number.isFinite(q[3]) ? q[3] : 1;
  const length = Math.sqrt(x * x + y * y + z * z + w * w) || 1; // not Math.hypot: it allocates
  x /= length; y /= length; z /= length; w /= length;
  const sx = Number.isFinite(s[0]) ? s[0] : 1; const sy = Number.isFinite(s[1]) ? s[1] : 1; const sz = Number.isFinite(s[2]) ? s[2] : 1;
  out[0] = (1 - 2 * (y * y + z * z)) * sx; out[1] = 2 * (x * y + z * w) * sx; out[2] = 2 * (x * z - y * w) * sx; out[3] = 0;
  out[4] = 2 * (x * y - z * w) * sy; out[5] = (1 - 2 * (x * x + z * z)) * sy; out[6] = 2 * (y * z + x * w) * sy; out[7] = 0;
  out[8] = 2 * (x * z + y * w) * sz; out[9] = 2 * (y * z - x * w) * sz; out[10] = (1 - 2 * (x * x + y * y)) * sz; out[11] = 0;
  out[12] = Number.isFinite(t[0]) ? t[0] : 0; out[13] = Number.isFinite(t[1]) ? t[1] : 0; out[14] = Number.isFinite(t[2]) ? t[2] : 0;
  out[15] = 1;
  return out;
}

/** out = a * b (quaternions). */
export function quatMultiply(out, a, b) {
  const ax = a[0]; const ay = a[1]; const az = a[2]; const aw = a[3];
  const bx = b[0]; const by = b[1]; const bz = b[2]; const bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

/** Euler angles (radians, X then Y then Z) as a quaternion. */
export function quatFromEuler(out, rx, ry, rz) {
  ARG[ARG_RX] = rx; ARG[ARG_RY] = ry; ARG[ARG_RZ] = rz;
  return quatFromArgs(out);
}
/** quatFromEuler of ARG[ARG_RX], ARG[ARG_RY], ARG[ARG_RZ]. */
function quatFromArgs(out) {
  const rx = ARG[ARG_RX]; const ry = ARG[ARG_RY]; const rz = ARG[ARG_RZ];
  const cx = Math.cos(rx * 0.5); const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5); const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5); const sz = Math.sin(rz * 0.5);
  out[0] = sx * cy * cz + cx * sy * sz;
  out[1] = cx * sy * cz - sx * cy * sz;
  out[2] = cx * cy * sz + sx * sy * cz;
  out[3] = cx * cy * cz - sx * sy * sz;
  return out;
}

/** Normalized linear blend of quaternions at aAt -> bAt in `values` by
 *  ARG[ARG_K] (the short way round). */
function quatNlerpAt(out, values, aAt, bAt) {
  const k = ARG[ARG_K];
  const a0 = values[aAt]; const a1 = values[aAt + 1]; const a2 = values[aAt + 2]; const a3 = values[aAt + 3];
  const b0 = values[bAt]; const b1 = values[bAt + 1]; const b2 = values[bAt + 2]; const b3 = values[bAt + 3];
  const sign = a0 * b0 + a1 * b1 + a2 * b2 + a3 * b3 < 0 ? -1 : 1;
  out[0] = a0 + (b0 * sign - a0) * k;
  out[1] = a1 + (b1 * sign - a1) * k;
  out[2] = a2 + (b2 * sign - a2) * k;
  out[3] = a3 + (b3 * sign - a3) * k;
  const length = Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2] + out[3] * out[3]) || 1;
  out[0] /= length; out[1] /= length; out[2] /= length; out[3] /= length;
  return out;
}

/** The turn from `rest` to `pose` scaled by ARG[ARG_AMOUNT] (1: pose itself;
 *  more turns further, at most MODEL3D_RIG_MAX_TURN past the rest). Zero allocations. */
function quatScaledFromRest(out, rest, pose, delta, tmp) {
  const amount = ARG[ARG_AMOUNT];
  // delta = rest^-1 * pose
  tmp[0] = -rest[0]; tmp[1] = -rest[1]; tmp[2] = -rest[2]; tmp[3] = rest[3];
  quatMultiply(delta, tmp, pose);
  if (delta[3] < 0) { delta[0] = -delta[0]; delta[1] = -delta[1]; delta[2] = -delta[2]; delta[3] = -delta[3]; }
  const sinHalf = Math.sqrt(delta[0] * delta[0] + delta[1] * delta[1] + delta[2] * delta[2]);
  if (!(sinHalf >= 1e-9)) { out[0] = rest[0]; out[1] = rest[1]; out[2] = rest[2]; out[3] = rest[3]; return out; }
  const angle = 2 * Math.atan2(sinHalf, delta[3]);
  const scaled = Math.min(angle * amount, Math.max(angle, MODEL3D_RIG_MAX_TURN));
  const half = scaled / 2;
  const k = Math.sin(half) / sinHalf;
  tmp[0] = delta[0] * k; tmp[1] = delta[1] * k; tmp[2] = delta[2] * k; tmp[3] = Math.cos(half);
  return quatMultiply(out, rest, tmp);
}

/* ---- The baked clip ---- */

/** The value of `track` at clip time ARG[ARG_TIME] into out (3 or 4 numbers). */
function sampleTrack(track, out) {
  const time = ARG[ARG_TIME];
  const { times, values } = track;
  const size = track.path === 'rotation' ? 4 : 3;
  const last = (times?.length ?? 0) - 1;
  if (last < 0 || !values || values.length < (last + 1) * size) return false;
  const atTime = Number.isFinite(time) ? time : 0;
  let index = 0;
  if (atTime <= times[0]) index = 0;
  else if (atTime >= times[last]) index = last;
  else {
    let low = 0; let high = last;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (times[mid] <= atTime) low = mid;
      else high = mid;
    }
    index = low;
  }
  const next = Math.min(last, index + 1);
  const span = times[next] - times[index];
  const k = track.interpolation === 'STEP' || !(span > 0) ? 0 : Math.max(0, Math.min(1, (atTime - times[index]) / span));
  if (size === 4) {
    ARG[ARG_K] = k;
    quatNlerpAt(out, values, index * 4, next * 4);
  }
  else for (let i = 0; i < 3; i += 1) out[i] = values[index * 3 + i] + (values[next * 3 + i] - values[index * 3 + i]) * k;
  return true;
}

/* ---- Live choreography (the shared bone names) ---- */

const side = (key) => (/(^|_)(l|left)$/.test(key) || /^left_?/.test(key) ? 1 : (/(^|_)(r|right)$/.test(key) || /^right_?/.test(key) ? -1 : 0));
const numbers = (key) => (key.match(/\d+/g) || []).map(Number);

/** Whether `key` is one of the names the live driver moves. */
export function isLiveBone(key) {
  return /^(hips|pelvis|spine\d*|chest|upper_?chest|neck|head|jaw|shoulder|upper_?arm|arm|forearm|lower_?arm|hand|thigh|upper_?leg|shin|lower_?leg|calf|foot|wing_inner|wing_outer|wing|tail|fin|antenna|ring|petal|tentacle|piston)/.test(key);
}

/* Bone families (worked out once per rig, so a frame never parses a name). */
const F_NONE = 0; const F_HIPS = 1; const F_SPINE = 2; const F_CHEST = 3; const F_NECK = 4; const F_HEAD = 5; const F_JAW = 6;
const F_SHOULDER = 7; const F_UPPER_ARM = 8; const F_FOREARM = 9; const F_HAND = 10; const F_THIGH = 11; const F_SHIN = 12;
const F_FOOT = 13; const F_WING_INNER = 14; const F_WING_OUTER = 15; const F_TAIL = 16; const F_FIN = 17; const F_ANTENNA = 18;
const F_RING = 19; const F_PETAL = 20; const F_PISTON = 21;
const FAMILIES = [
  [F_HIPS, /^(hips|pelvis)/], [F_SPINE, /^spine/], [F_CHEST, /^(chest|upper_?chest)/], [F_NECK, /^neck/], [F_HEAD, /^head/],
  [F_JAW, /^jaw/], [F_SHOULDER, /^shoulder/], [F_UPPER_ARM, /^(upper_?arm|arm)/], [F_FOREARM, /^(forearm|lower_?arm)/],
  [F_HAND, /^hand/], [F_THIGH, /^(thigh|upper_?leg)/], [F_SHIN, /^(shin|lower_?leg|calf)/], [F_FOOT, /^foot/],
  [F_WING_INNER, /^wing_inner|^wing($|_(l|r|left|right)$)/], [F_WING_OUTER, /^wing_outer/], [F_TAIL, /^(tail|tentacle)/],
  [F_FIN, /^fin/], [F_ANTENNA, /^antenna/], [F_RING, /^ring/], [F_PETAL, /^petal/], [F_PISTON, /^piston/],
];
/** The routines a humanoid dances, crossfaded every phrase. */
export const MODEL3D_RIG_ROUTINES = Object.freeze(['fist_pump', 'robot_pop', 'side_groove', 'party_raise']);
/** Beats per routine (4 bars) and the crossfade into the next one (beats). */
export const MODEL3D_RIG_PHRASE_BEATS = 16;
export const MODEL3D_RIG_CROSSFADE_BEATS = 1.5;
const ROUTINE_CYCLE = MODEL3D_RIG_PHRASE_BEATS * MODEL3D_RIG_ROUTINES.length; // 64: 4096 is a whole number of cycles
/** Seconds a section's pose takes to ease in or out (a renderer passing dt). */
const SECTION_EASE_S = 0.3;
const TAU = Math.PI * 2;

/** What the live driver knows of a bone: its family, side and numbers. */
function boneDescriptor(key, limbs) {
  let fam = F_NONE;
  if (isLiveBone(key)) {
    for (const [id, pattern] of FAMILIES) {
      if (pattern.test(key)) {
        fam = id;
        break;
      }
    }
  }
  const sideOf = side(key);
  const [first = 1, second = first] = numbers(key);
  const tentacle = /^tentacle/.test(key);
  return {
    fam,
    sgn: sideOf || 1,
    alt: sideOf < 0 ? Math.PI : 0, // left and right on opposite beats
    n: first,
    link: tentacle ? second : first,
    linkOffset: tentacle ? first * 1.3 : 0,
    limbs,
  };
}

function zeroOffset(o) {
  o.rx = 0; o.ry = 0; o.rz = 0; o.tx = 0; o.ty = 0; o.tz = 0; o.spin = false;
  return o;
}
function copyScaled(p, o, k) {
  p.rx = o.rx * k; p.ry = o.ry * k; p.rz = o.rz * k; p.tx = o.tx * k; p.ty = o.ty * k; p.tz = o.tz * k;
  return p;
}
/** o += p * ARG[ARG_W]. */
function addScaled(o, p) {
  const k = ARG[ARG_W];
  o.rx += p.rx * k; o.ry += p.ry * k; o.rz += p.rz * k; o.tx += p.tx * k; o.ty += p.ty * k; o.tz += p.tz * k;
}
/** o moves toward p by ARG[ARG_W]. */
function lerpOffset(o, p) {
  const k = ARG[ARG_W];
  o.rx += (p.rx - o.rx) * k; o.ry += (p.ry - o.ry) * k; o.rz += (p.rz - o.rz) * k;
  o.tx += (p.tx - o.tx) * k; o.ty += (p.ty - o.ty) * k; o.tz += (p.tz - o.tz) * k;
}

/* Axes (glTF, Y up, facing +Z; a left bone sits at +X, sgn +1): an arm
   hanging down turns out and up about Z (sgn * rz > 0, about 2.2 overhead)
   and forward toward the viewer about -X; a forearm bends forward about -X;
   a thigh lifts the knee about -X and a shin bends the knee back about +X;
   the head nods its chin down about +X. A wing reaching out along X lifts
   its tip about Z (sgn * rz > 0) and sweeps back about Y (sgn * ry > 0). */

/** Routine `r` (MODEL3D_RIG_ROUTINES) of humanoid bone `d` into `p` (zeroed). */
function humanoidRoutine(r, d, m, p) {
  const { sin, cos, max, tanh } = Math;
  const { phase: ph, kick, snare, hat, bass, bounce, pop, snapA, snapB, sway } = m;
  const s = d.sgn;
  const alt = d.alt;
  const step = max(0, sin(ph + alt));
  const pump = 0.5 + 0.5 * sin(ph + alt); // one arm up on each beat, the other on the next
  const k = 0.5 + 0.5 * snapA * s; // the robot's arm poses, left and right in turn
  switch (d.fam) {
    case F_HIPS:
      if (r === 0) { p.ty = -(0.1 * bounce + 0.06 * kick + 0.03 * m.thump); p.ry = 0.25 * sin(ph * 0.5); p.rz = 0.08 * sin(ph * 0.5); }
      else if (r === 1) { p.ty = -(0.04 * pop + 0.03 * kick); p.ry = 0.35 * snapB; }
      else if (r === 2) { p.tx = 0.08 * sway; p.ty = -0.05 * bounce; p.rz = 0.14 * sway; p.ry = 0.12 * sin(ph * 0.5 + 0.5); }
      else { p.ty = -(0.07 * bounce + 0.04 * kick); p.rz = 0.05 * sway; }
      break;
    case F_SPINE:
      if (r === 0) { p.rx = 0.1 * bounce + 0.08 * kick; p.ry = 0.18 * sin(ph * 0.5 + 0.4); }
      else if (r === 1) { p.rx = 0.06 * pop; p.ry = -0.15 * snapB; }
      else if (r === 2) { p.rz = -0.12 * sway; p.ry = 0.1 * sin(ph * 0.5 + 0.4); p.rx = 0.04 * sin(ph); }
      else { p.rx = 0.15 * bounce + 0.1 * kick; }
      break;
    case F_CHEST:
      if (r === 0) { p.rx = 0.06 * sin(ph + 0.3); p.ry = 0.15 * sin(ph * 0.5 + 0.8); p.rz = -0.08 * sin(ph * 0.5); }
      else if (r === 1) { p.ry = 0.3 * snapA; p.rz = 0.1 * snapB; p.rx = -0.06 * pop; }
      else if (r === 2) { p.rz = -0.1 * sway; p.ry = 0.12 * sin(ph * 0.5 + 1); p.rx = 0.05 * sin(ph); }
      else { p.rx = 0.1 * bounce; p.ry = 0.08 * sin(ph * 0.5); }
      break;
    case F_NECK:
      if (r === 0) p.rx = 0.1 * bounce;
      else if (r === 1) p.ry = -0.12 * snapA;
      else if (r === 2) { p.rz = 0.06 * sway; p.rx = 0.06 * bounce; }
      else p.rx = 0.2 * bounce;
      break;
    case F_HEAD:
      if (r === 0) { p.rx = 0.22 * bounce + 0.15 * kick - 0.05; p.ry = 0.12 * sin(ph * 0.25); p.rz = 0.06 * cos(ph * 0.5); }
      else if (r === 1) { p.ry = -0.35 * snapA + 0.1 * hat * sin(ph * 2); p.rx = 0.15 * snare + 0.12 * tanh(3 * sin(ph)); p.rz = 0.12 * hat * snapB; }
      else if (r === 2) { p.rx = 0.18 * bounce; p.ry = 0.2 * sin(ph * 0.5 - 0.6); p.rz = 0.12 * sway; }
      else { p.rx = 0.45 * bounce + 0.25 * kick - 0.1; p.ry = 0.06 * sin(ph * 0.5); }
      break;
    case F_SHOULDER:
      p.rz = s * (0.06 * sin(ph) + 0.05 * bass + (r === 0 ? 0.1 * pump : 0));
      break;
    case F_UPPER_ARM:
      if (r === 0) { p.rz = s * (1.75 + 0.55 * pump + 0.15 * kick); p.rx = 0.22; }
      else if (r === 1) { p.rz = s * (0.15 + 1.42 * k); p.rx = -1.45 * (1 - k); }
      else if (r === 2) { p.rz = s * (0.85 + 0.75 * (0.5 + 0.5 * sin(ph * 0.5 + alt)) + 0.1 * bass); p.rx = -0.4 * sin(ph * 0.5 + alt + 0.6); }
      else { p.rz = s * 2.15 + 0.3 * sway; p.rx = 0.2 + 0.1 * bounce; }
      break;
    case F_FOREARM:
      if (r === 0) { p.rx = -(0.85 * (1 - pump) + 0.15); p.rz = s * 0.35 * (1 - pump); }
      else if (r === 1) { p.rx = -1.4 * (1 - k); p.rz = s * (1.45 * k + 0.1 * pop); }
      else if (r === 2) { p.rz = s * (0.3 + 0.6 * sin(ph * 0.5 + alt - 0.8)); p.rx = -0.3; }
      else { p.rz = 0.35 * sway + s * 0.15; p.rx = -(0.2 + 0.25 * hat); }
      break;
    case F_HAND:
      p.rz = s * ((0.15 + 0.3 * hat) * sin(ph * 0.75 + alt) + (r === 1 ? 0.25 * pop : 0));
      break;
    case F_THIGH:
      if (r === 0) p.rx = -(0.25 * step + 0.15 * bounce + 0.05 * bass);
      else if (r === 1) p.rx = -0.12 * pop;
      else if (r === 2) p.rx = -(0.45 * step + 0.04 * bass);
      else p.rx = -(0.15 * bounce + 0.05 * bass);
      break;
    case F_SHIN:
      if (r === 0) p.rx = 0.45 * step + 0.25 * bounce;
      else if (r === 1) p.rx = 0.22 * pop;
      else if (r === 2) p.rx = 0.7 * step;
      else p.rx = 0.3 * bounce;
      break;
    case F_FOOT:
      p.rx = -(0.1 * step + 0.04 * bass);
      break;
    case F_ANTENNA:
      if (r === 0) { p.rx = 0.3 * bounce + 0.2 * snare; p.rz = s * 0.2 * sin(ph); }
      else if (r === 1) { p.rx = 0.25 * pop + 0.15 * hat; p.rz = s * 0.15 * snapA; }
      else if (r === 2) { p.rx = 0.1 * bounce; p.rz = s * 0.2 + 0.35 * sway; }
      else { p.rx = 0.35 * bounce + 0.25 * sin(ph * 2) + 0.2 * kick; p.rz = s * 0.25 * sin(ph); }
      break;
    default:
      break;
  }
  return p;
}

/** Families the humanoid routines move (a head only on a rig with limbs). */
const isHumanoid = (d) => (d.fam === F_HEAD ? d.limbs : (d.fam >= F_HIPS && d.fam <= F_FOOT && d.fam !== F_JAW) || d.fam === F_ANTENNA);

/** The everyday motion of bone `d` (no section) into `o`. */
function baseMove(d, m, o, p, sc, index) {
  const { sin, cos, abs, min } = Math;
  const { phase: ph, bass, mid, level, kick, snare, bounce } = m;
  const s = d.sgn;
  if (isHumanoid(d)) {
    for (let r = 0; r < 4; r += 1) {
      if (!(m.weights[r] > 0)) continue;
      humanoidRoutine(r, d, m, zeroOffset(p));
      ARG[ARG_W] = m.weights[r];
      addScaled(o, p);
    }
    return;
  }
  const lively = 1 + 0.35 * m.drop + 0.15 * m.build - 0.5 * m.calm;
  switch (d.fam) {
    case F_HEAD: // a creature's head (no limbs): a nod and a look round
      o.rx = 0.12 * bounce + 0.08 * kick - 0.04; o.ry = 0.18 * sin(ph * 0.25); o.rz = 0.1 * sin(ph * 0.5);
      break;
    case F_JAW: // chomps and sings on the kick, the snare and the mids
      o.rx = min(0.95, 0.45 * kick + 0.35 * snare + 0.35 * mid + 0.15 * bounce);
      break;
    case F_WING_INNER: { // wide soaring sweeps, lifted by the bass and the kick
      const flap = 0.55 + 0.35 * bass + 0.25 * kick;
      o.rz = s * (0.15 + flap * sin(ph)); o.ry = s * (0.12 + 0.28 * sin(ph - 0.5));
      break;
    }
    case F_WING_OUTER: { // the tip whips after the inner wing
      const flap = 0.4 + 0.3 * bass + 0.2 * kick;
      o.rz = s * flap * sin(ph - 0.9); o.ry = s * 0.25 * sin(ph - 1.3);
      break;
    }
    case F_TAIL:
      o.rx = lively * (0.18 + 0.12 * level) * sin(ph * 0.75 - d.link * 0.7 + d.linkOffset);
      o.rz = lively * (0.14 + 0.1 * mid) * cos(ph * 0.1875 - d.link * 0.6 + d.linkOffset);
      break;
    case F_FIN:
      o.rz = s * lively * (0.15 + 0.25 * mid) * sin(ph * 0.5 + d.alt);
      break;
    case F_RING: { // a gyroscope: counter-turning, surging on kicks, builds and drops
      const dir = d.n % 2 ? 1 : -1;
      const turn = dir * (sc.spin[index] + 0.6 * kick * (1 + m.drop));
      if (d.n % 2) o.rx = turn; else o.ry = turn;
      o.rz = 0.25 * sin(ph * 0.125 + d.n) + dir * (0.25 * kick + 0.35 * m.drop + 0.2 * m.build) * (1 - m.calm);
      o.spin = true;
      break;
    }
    case F_PETAL:
      o.rx = -lively * (0.12 + 0.45 * bass + 0.3 * level) * (0.85 + 0.15 * sin(ph * 0.25 + d.n));
      break;
    case F_PISTON:
      o.ty = lively * (0.05 * kick + 0.025 * abs(sin(ph + d.n)));
      break;
    default:
      break;
  }
}

/** Build-up: arms climb overhead with rising tension, the chest leans back,
 *  forearms and antennae tremble; wings tuck in. `o` the everyday motion. */
function buildPose(d, m, o, p) {
  const { sin } = Math;
  const { phase: ph, bounce } = m;
  const u = m.buildAmount;
  const s = d.sgn;
  const tremble = sin(ph * 8 + d.alt) * u;
  copyScaled(p, o, 1);
  switch (d.fam) {
    case F_UPPER_ARM: p.rz = s * (1.2 + 1.1 * u); p.rx = 0.15 + 0.06 * tremble; break;
    case F_FOREARM: p.rx = -0.25 + 0.1 * tremble; p.rz = s * 0.1; break;
    case F_CHEST: copyScaled(p, o, 0.5); p.rx -= 0.18 * u; break;
    case F_SPINE: copyScaled(p, o, 0.5); p.rx -= 0.06 * u; break;
    case F_NECK: copyScaled(p, o, 0.5); break;
    case F_HIPS: copyScaled(p, o, 0.7); break;
    case F_HEAD:
      if (d.limbs) { p.rx = -0.15 * u + 0.08 * bounce; p.ry = o.ry * 0.5; p.rz = o.rz * 0.5; }
      else { p.rx = -0.12 * u + 0.04 * tremble; p.ry = o.ry * 0.4; p.rz = o.rz * 0.4; }
      break;
    case F_ANTENNA: p.rx = 0.15 + 0.25 * tremble; p.rz = s * 0.15 * sin(ph * 2); break;
    case F_THIGH: case F_SHIN: copyScaled(p, o, 0.8); break;
    case F_JAW: p.rx = o.rx * 0.6 + 0.1 * u; break;
    case F_WING_INNER: p.ry = -s * (0.5 + 0.5 * u); p.rz = s * (-0.25 + 0.08 * tremble); break;
    case F_WING_OUTER: p.ry = -s * (0.6 + 0.4 * u); p.rz = s * (-0.2 + 0.06 * tremble); break;
    default: break;
  }
  return p;
}

/** Drop: explosive full-body bounce, wide overhead double fist pumps and a
 *  headbang on every kick; wings blast open and the jaw roars. */
function dropPose(d, m, o, p) {
  const { sin, max } = Math;
  const { phase: ph, kick, bounce, onBeat } = m;
  const s = d.sgn;
  const step = max(0, sin(ph + d.alt));
  const air = (1 - onBeat) * (1 - onBeat);
  copyScaled(p, o, 1.3);
  switch (d.fam) {
    case F_HIPS: p.rx = 0; p.ry = 0.15 * sin(ph * 0.5); p.rz = 0; p.tx = 0; p.ty = 0.18 * air - 0.12 * bounce - 0.06 * kick; break;
    case F_SPINE: p.rx = 0.18 * bounce + 0.12 * kick; p.ry = 0; p.rz = 0; break;
    case F_CHEST: p.rx = 0.12 * bounce - 0.05; p.ry = 0.1 * sin(ph * 0.5); p.rz = 0; break;
    case F_NECK: p.rx = 0.2 * bounce; p.ry = 0; p.rz = 0; break;
    case F_HEAD:
      if (d.limbs) { p.rx = 0.55 * bounce + 0.35 * kick - 0.15; p.ry = 0; p.rz = 0; }
      else { p.rx = -0.35 + 0.15 * bounce; p.ry = 0.1 * sin(ph * 0.5); p.rz = 0; }
      break;
    case F_UPPER_ARM: p.rz = s * (1.95 + 0.5 * onBeat + 0.15 * kick); p.rx = 0.25; p.ry = 0; break;
    case F_FOREARM: p.rx = -(0.8 * (1 - onBeat) + 0.1); p.rz = s * 0.4 * (1 - onBeat); p.ry = 0; break;
    case F_THIGH: p.rx = -(0.25 * bounce + 0.2 * step); break;
    case F_SHIN: p.rx = 0.5 * bounce + 0.3 * step; break;
    case F_ANTENNA: p.rx = 0.5 * bounce + 0.3 * kick; p.rz = s * 0.3 * sin(ph); break;
    case F_JAW: p.rx = 0.8 + 0.15 * kick; break;
    case F_WING_INNER: p.rz = s * (0.55 + 0.25 * onBeat + 0.1 * kick); p.ry = s * 0.3; break; // spread up and wide
    case F_WING_OUTER: p.rz = s * (0.05 + 0.15 * bounce); p.ry = s * 0.15; break;
    case F_RING: copyScaled(p, o, 1); break;
    default: break;
  }
  return p;
}

/** Breakdown: a relaxed, smaller groove, slow breathing and a gentle nod. */
function breakdownPose(d, m, o, p) {
  const { sin, max } = Math;
  const { phase: ph, bounce, mid } = m;
  const s = d.sgn;
  const step = max(0, sin(ph + d.alt));
  copyScaled(p, o, 0.4);
  switch (d.fam) {
    case F_HIPS: p.tx = 0; p.ty = -0.02 * bounce; p.ry = 0.1 * sin(ph * 0.25); p.rz = 0.04 * sin(ph * 0.25); p.rx = 0; break;
    case F_SPINE: p.rx = 0.03 * sin(ph * 0.25); p.ry = 0.06 * sin(ph * 0.25 + 0.4); p.rz = 0; break;
    case F_CHEST: p.rx = 0.05 * sin(ph * 0.25); p.ry = 0.04 * sin(ph * 0.25 + 0.8); p.rz = 0; break; // slow breathing
    case F_NECK: p.rx = 0.04 * bounce; p.ry = 0; p.rz = 0; break;
    case F_HEAD:
      if (d.limbs) { p.rx = 0.07 * bounce + 0.03 * sin(ph * 0.25); p.ry = 0.08 * sin(ph * 0.125); p.rz = 0; } // a gentle nod
      break;
    case F_UPPER_ARM: p.rz = s * (0.25 + 0.08 * sin(ph * 0.25)); p.rx = -0.12 - 0.1 * sin(ph * 0.5 + d.alt); p.ry = 0; break;
    case F_FOREARM: p.rx = -0.35 - 0.1 * sin(ph * 0.5 + d.alt); p.rz = 0; p.ry = 0; break;
    case F_THIGH: p.rx = -0.06 * step; break;
    case F_SHIN: p.rx = 0.1 * step; break;
    case F_ANTENNA: p.rx = 0.08 * sin(ph * 0.5); p.rz = s * 0.05; break;
    case F_JAW: p.rx = 0.15 * mid + 0.1 * bounce; break;
    case F_WING_INNER: p.rz = s * (0.1 + 0.3 * sin(ph * 0.5)); p.ry = s * 0.1 * sin(ph * 0.5 - 0.4); break;
    case F_WING_OUTER: p.rz = s * 0.2 * sin(ph * 0.5 - 0.9); p.ry = 0; break;
    case F_RING: copyScaled(p, o, 1); break;
    default: break;
  }
  return p;
}

/**
 * The live offset of bone `d` into `o` ({ rx, ry, rz, tx, ty, tz, spin }):
 * Euler turns (radians, in the bone's own frame) and a shift (model radii,
 * in the parent's frame), `p` a scratch offset. `m` holds the music: bass,
 * mid, high, level, kick, snare, hat, thump, phase (beats * PI), the
 * routines' weights, the sections' weights (build, drop, calm) and amp.
 *
 * Every sway is on the beat phase (sin(k * phase): a period of 2 / k
 * beats, k a multiple of 1/16 so the phase's 4096-beat wrap never jumps),
 * so a 174 BPM track moves at 174 BPM; with no beat count the phase runs
 * on time and the tempo factor (evaluateRig), so idle motion goes on. Only
 * the rings' turn runs on time.
 */
function liveOffset(d, m, o, p, sc, index) {
  zeroOffset(o);
  if (d.fam === F_NONE) return o;
  baseMove(d, m, o, p, sc, index);
  if (m.build > 0) {
    buildPose(d, m, o, p);
    ARG[ARG_W] = m.build;
    lerpOffset(o, p);
  }
  if (m.drop > 0) {
    dropPose(d, m, o, p);
    ARG[ARG_W] = m.drop;
    lerpOffset(o, p);
  }
  if (m.calm > 0) {
    breakdownPose(d, m, o, p);
    ARG[ARG_W] = m.calm;
    lerpOffset(o, p);
  }
  // Scaled by the energy and held within the limits (NaN: 0), inline.
  const a = m.amp;
  let v = o.rz * a;
  o.rz = v === v ? Math.max(-MODEL3D_RIG_MAX_TURN, Math.min(MODEL3D_RIG_MAX_TURN, v)) : 0;
  if (!o.spin) {
    v = o.rx * a;
    o.rx = v === v ? Math.max(-MODEL3D_RIG_MAX_TURN, Math.min(MODEL3D_RIG_MAX_TURN, v)) : 0;
    v = o.ry * a;
    o.ry = v === v ? Math.max(-MODEL3D_RIG_MAX_TURN, Math.min(MODEL3D_RIG_MAX_TURN, v)) : 0;
    if (d.fam === F_JAW && o.rx > 1.1) o.rx = 1.1; // wide, never unhinged
    else if (d.fam === F_FOREARM) {
      // Elbows bend crisply without over-folding backward into the head at Wild.
      if (o.rx < -1.9) o.rx = -1.9;
      else if (o.rx > 0.35) o.rx = 0.35;
      if (o.rz > 1.75) o.rz = 1.75;
      else if (o.rz < -1.75) o.rz = -1.75;
    } else if (d.fam === F_WING_INNER || d.fam === F_WING_OUTER) {
      // Wings tuck forward cleanly without colliding inside the skull at Wild.
      if (o.ry > 1.15) o.ry = 1.15;
      else if (o.ry < -1.15) o.ry = -1.15;
    }
  } else {
    v = o.rx % TAU;
    o.rx = v === v ? v : 0;
    v = o.ry % TAU;
    o.ry = v === v ? v : 0;
  }
  v = o.tx * a;
  o.tx = v === v ? Math.max(-MODEL3D_RIG_MAX_SHIFT, Math.min(MODEL3D_RIG_MAX_SHIFT, v)) : 0;
  v = o.ty * a;
  o.ty = v === v ? Math.max(-MODEL3D_RIG_MAX_SHIFT, Math.min(MODEL3D_RIG_MAX_SHIFT, v)) : 0;
  v = o.tz * a;
  o.tz = v === v ? Math.max(-MODEL3D_RIG_MAX_SHIFT, Math.min(MODEL3D_RIG_MAX_SHIFT, v)) : 0;
  return o;
}

/* ---- Evaluation ---- */

const scratchByRig = new WeakMap();
function scratchFor(rig) {
  let entry = scratchByRig.get(rig);
  if (!entry || entry.count !== rig.bones.length) {
    const count = rig.bones.length;
    const keys = rig.bones.map((bone) => String(bone?.key || ''));
    const limbs = keys.some((key) => /^(upper_?arm|arm|forearm|lower_?arm|thigh|upper_?leg|shin|lower_?leg|calf)/.test(key));
    entry = {
      count,
      out: new Float32Array(MODEL3D_BONE_FLOATS),
      world: new Float64Array(count * 16),
      local: new Float64Array(16),
      temp: new Float64Array(16),
      skin: new Float64Array(16),
      t: new Float64Array(3),
      r: new Float64Array(4),
      s: new Float64Array(3),
      q: new Float64Array(4),
      q2: new Float64Array(4),
      q3: new Float64Array(4),
      sample: new Float64Array(4),
      offset: { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, spin: false },
      part: { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, spin: false },
      music: {
        bass: 0, mid: 0, high: 0, level: 0, kick: 0, snare: 0, hat: 0, thump: 0, time: 0, phase: 0, amp: 1,
        onBeat: 0, bounce: 0, pop: 0, snapA: 0, snapB: 0, sway: 0, weights: new Float64Array(4),
        buildAmount: 0, build: 0, drop: 0, calm: 0,
      },
      descriptors: keys.map((key) => boneDescriptor(key, limbs)),
      spin: new Float64Array(count), // each ring's turn (radians)
      eased: false, // the section weights below have been set once
      buildAmount: 0,
      build: 0,
      drop: 0,
      calm: 0,
      semantic: keys.filter((key) => isLiveBone(key)).length,
      anim: null,
      tracks: null,
    };
    scratchByRig.set(rig, entry);
  }
  return entry;
}

/** Every bone's skin matrix the identity (the bind pose) into `out`. */
function packIdentity(out) {
  out.fill(0);
  for (let bone = 0; bone < MAX_MODEL3D_BONES; bone += 1) {
    out[bone * 12] = 1;
    out[bone * 12 + 5] = 1;
    out[bone * 12 + 10] = 1;
  }
  return out;
}
const NO_RIG_POSE = new Float32Array(MODEL3D_BONE_FLOATS);
const NOTHING = Object.freeze({});

/** The mode actually used for `rig`: Baked clip and Blended need a clip;
 *  without one they move live. */
export function effectiveRigMode(rig, mode) {
  const wanted = MODEL3D_RIG_MODES[mode] ? mode : 'live';
  if ((wanted === 'clip' || wanted === 'blend') && !rig?.animation) return 'live';
  return wanted;
}

/** Resets a rig's eased section state (called when switching models so a
 *  cached rig starts fresh on the current section rather than a stale one). */
export function resetRigState(rig) {
  const sc = rig ? scratchByRig.get(rig) : null;
  if (!sc) return;
  sc.eased = false;
  sc.buildAmount = 0;
  sc.build = 0;
  sc.drop = 0;
  sc.calm = 0;
}

/** The weights (0..1, summing to 1) of the four humanoid routines at beat
 *  `beat` (0..4096) into `out`: each holds a phrase of 16 beats and hands over
 *  to the next with a cosine crossfade over its last 1.5 beats. */
export function rigRoutineWeights(beat, out = new Float64Array(4)) {
  ARG[ARG_BEAT] = Number.isFinite(beat) ? beat : 0;
  return routineWeightsInto(out);
}
/** rigRoutineWeights at beat ARG[ARG_BEAT] (finite). */
function routineWeightsInto(out) {
  const beat = ARG[ARG_BEAT];
  const b = ((beat % ROUTINE_CYCLE) + ROUTINE_CYCLE) % ROUTINE_CYCLE;
  const routine = Math.min(3, Math.floor(b / MODEL3D_RIG_PHRASE_BEATS));
  const within = b - routine * MODEL3D_RIG_PHRASE_BEATS;
  const start = MODEL3D_RIG_PHRASE_BEATS - MODEL3D_RIG_CROSSFADE_BEATS;
  const k = within > start ? 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (within - start) / MODEL3D_RIG_CROSSFADE_BEATS)) : 0;
  out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
  out[routine] = 1 - k;
  out[(routine + 1) % 4] += k;
  return out;
}

/**
 * The pose of `rig` now, packed for the shader: a Float32Array of
 * MAX_MODEL3D_BONES * 12 (bone b's skin matrix rows 0, 1, 2 at b * 12),
 * reused between calls for the same rig. Unused bones are the identity.
 * Allocates nothing per call.
 *
 * options: mode ('live' | 'clip' | 'blend' | 'static'), energy ('calm' |
 * 'normal' | 'wild'), time (s), dt (s, optional: given, the sections ease in
 * and out and the rings turn by it; left out, every call is the pose of its
 * own inputs alone), audio { bass, mid, high, level }, beat { kick, snare,
 * hat, clock }, thump (0..1), tempoFactor (1 at 120 BPM), beats (the beat
 * count, optional: else from time and tempo), vigor (the music's mood and
 * rhythm, mood.js musicVigor: scales the energy's amplitude within
 * MODEL3D_RIG_VIGOR_MIN..MAX; 1 by default; Static stays still whatever it
 * is), section ('build' | 'drop' | 'breakdown' | anything else: none),
 * buildAmount (0..1: past 0.15 the arms climb, wings tuck), dropGlow (0..1:
 * past 0.15 the drop's burst).
 */
export function evaluateRig(rig, {
  mode = 'live', energy = 'normal', time = 0, dt, audio = NOTHING, beat = NOTHING, thump = 0, tempoFactor = 1, beats, vigor = 1,
  section = '', buildAmount = 0, dropGlow = 0,
} = NOTHING) {
  if (!rig || !Array.isArray(rig.bones) || !rig.bones.length || rig.bones.length > MAX_MODEL3D_BONES) {
    return packIdentity(NO_RIG_POSE);
  }
  const sc = scratchFor(rig);
  const { out } = sc;
  let used = effectiveRigMode(rig, mode);
  // A rig with none of the shared names still dances: its own clip.
  if (used === 'live' && !sc.semantic && rig.animation) used = 'clip';
  if (used === 'static') return packIdentity(out);
  const baseAmp = typeof energy === 'number' && Number.isFinite(energy)
    ? Math.max(0, energy)
    : (MODEL3D_RIG_ENERGIES[energy] || MODEL3D_RIG_ENERGIES.normal).amplitude;
  const vigorIn = Number(vigor); // rigVigor, inline
  const amp = baseAmp * (Number.isFinite(vigorIn) ? Math.max(MODEL3D_RIG_VIGOR_MIN, Math.min(MODEL3D_RIG_VIGOR_MAX, vigorIn)) : 1);
  if (!(amp > 0)) return packIdentity(out);
  const tempo = Number.isFinite(tempoFactor) && tempoFactor > 0 ? Math.min(4, tempoFactor) : 1;
  const timeIn = Number(time);
  const seconds = Number.isFinite(timeIn) ? timeIn : 0;
  const beatCount = Number.isFinite(beats) ? beats : seconds * 2 * tempo;
  const beatNow = ((beatCount % 4096) + 4096) % 4096;
  const aIn = audio || NOTHING;
  const bIn = beat || NOTHING;
  const { music } = sc;
  // Each 0..1 (NaN: 0), inline.
  let x = Number(aIn.bass); music.bass = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(aIn.mid); music.mid = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(aIn.high); music.high = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(aIn.level); music.level = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(bIn.kick); music.kick = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(bIn.snare); music.snare = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(bIn.hat); music.hat = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(thump); music.thump = x === x ? Math.max(0, Math.min(1, x)) : 0;
  music.time = seconds % 3600;
  music.phase = beatNow * Math.PI;
  music.amp = amp;
  // Beat shapes: a hit on every beat, a sharper pop, robotic snaps and a sway.
  music.onBeat = 0.5 + 0.5 * Math.cos(music.phase * 2);
  music.bounce = music.onBeat * music.onBeat;
  music.pop = music.bounce * music.bounce;
  music.snapA = Math.tanh(3 * Math.sin(music.phase * 0.5));
  music.snapB = Math.tanh(3 * Math.cos(music.phase * 0.5));
  music.sway = Math.sin(music.phase * 0.5);
  ARG[ARG_BEAT] = beatNow;
  routineWeightsInto(music.weights);
  // The song's sections: the drop outranks the build and the breakdown.
  const stepS = typeof dt === 'number' && Number.isFinite(dt) && dt >= 0 ? Math.min(dt, 1) : -1;
  const kind = typeof section === 'string' ? section : '';
  x = Number(buildAmount);
  const rawBuild = x === x ? Math.max(0, Math.min(1, x)) : 0;
  x = Number(dropGlow);
  x = ((x === x ? Math.max(0, Math.min(1, x)) : 0) - 0.15) / 0.45; // past 0.15, full at 0.6
  x = x === x ? Math.max(0, Math.min(1, x)) : 0;
  const drop = Math.max(x * x * (3 - 2 * x), kind === 'drop' ? 1 : 0);
  x = (rawBuild - 0.15) / 0.85; // past 0.15
  x = x === x ? Math.max(0, Math.min(1, x)) : 0;
  const build = x * x * (3 - 2 * x) * (1 - drop);
  const calm = (kind === 'breakdown' ? 1 : 0) * (1 - drop);
  if (stepS >= 0 && sc.eased) {
    const ease = 1 - Math.exp(-stepS / SECTION_EASE_S);
    sc.build += (build - sc.build) * ease;
    sc.buildAmount += (rawBuild - sc.buildAmount) * ease;
    sc.drop += (drop - sc.drop) * ease;
    sc.calm += (calm - sc.calm) * ease;
  } else {
    sc.build = build; sc.buildAmount = rawBuild; sc.drop = drop; sc.calm = calm;
  }
  sc.eased = stepS >= 0;
  music.build = sc.build; music.buildAmount = sc.buildAmount; music.drop = sc.drop; music.calm = sc.calm;
  const anim = used === 'clip' || used === 'blend' ? rig.animation : null;
  const clipTime = anim && Number.isFinite(anim.duration) && anim.duration > 0 ? ((beatCount * 0.5) % anim.duration + anim.duration) % anim.duration : 0;
  const liveWeight = Math.max(0, used === 'live' ? 1 : (used === 'blend' ? BLEND_LIVE : 0)); // a float, never boxed
  const clipAmount = used === 'blend' ? 1 : amp;
  const { world, local, temp, skin, t, r, s, descriptors } = sc;
  if (anim !== sc.anim) {
    sc.anim = anim;
    sc.tracks = anim ? groupTracks(rig) : null;
  }
  const tracksByBone = anim ? sc.tracks : null;
  // The per-bone steps read their numbers from ARG (see there).
  ARG[ARG_TIME] = clipTime;
  ARG[ARG_CLIP] = clipAmount;
  ARG[ARG_LIVE] = liveWeight;
  ARG[ARG_STEP] = stepS;
  // The rings' gyroscope speed: faster on kicks, builds and drops.
  ARG[ARG_SURGE] = (0.5 + 0.5 * amp) * (1 + 2.2 * music.build + 1.8 * music.drop + 0.8 * music.kick - 0.4 * music.calm);
  const live = liveWeight > 0;
  packIdentity(out);
  for (let index = 0; index < rig.bones.length; index += 1) {
    const bone = rig.bones[index];
    const d = descriptors[index];
    if (d.fam === F_RING) turnRing(d, sc, index);
    t[0] = bone.t[0]; t[1] = bone.t[1]; t[2] = bone.t[2];
    r[0] = bone.r[0]; r[1] = bone.r[1]; r[2] = bone.r[2]; r[3] = bone.r[3];
    s[0] = bone.s[0]; s[1] = bone.s[1]; s[2] = bone.s[2];
    // The baked clip, scaled from the rest pose by the energy, then the live motion on top.
    const boneTracks = tracksByBone ? tracksByBone[index] : null;
    if (boneTracks) applyClip(bone, boneTracks, sc);
    if (live) applyLive(d, sc, index);
    mat4FromTrs(local, t, r, s);
    if (bone.pre) {
      mat4MulAt(temp, 0, bone.pre, 0, local, 0);
      local.set(temp);
    }
    const worldAt = index * 16;
    if (bone.parent >= 0 && bone.parent < index) mat4MulAt(world, worldAt, world, bone.parent * 16, local, 0);
    else world.set(local, worldAt);
  }
  const ibm = rig.ibm;
  for (let index = 0; index < rig.bones.length; index += 1) {
    const joint = Number.isInteger(rig.bones[index].joint) ? rig.bones[index].joint : index;
    if (!(joint >= 0 && joint < MAX_MODEL3D_BONES) || !ibm || ibm.length < (joint + 1) * 16) continue;
    mat4MulAt(skin, 0, world, index * 16, ibm, joint * 16);
    const at = joint * 12;
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 4; col += 1) {
        const value = skin[col * 4 + row];
        out[at + row * 4 + col] = Number.isFinite(value) ? value : (row === col ? 1 : 0);
      }
    }
  }
  return out;
}

/** Ring bone `index` turned on by ARG[ARG_STEP] seconds at ARG[ARG_SURGE]
 *  (no step, negative: the time alone sets the turn). */
function turnRing(d, sc, index) {
  const speed = (0.7 + 0.35 * d.n) * ARG[ARG_SURGE];
  const step = ARG[ARG_STEP];
  sc.spin[index] = step >= 0 ? (sc.spin[index] + step * speed) % TAU : (sc.music.time * speed) % TAU;
}

/** The baked clip's tracks of `bone` into sc.t / sc.r / sc.s, scaled from
 *  the rest pose by ARG[ARG_CLIP], at the clip time ARG[ARG_TIME]. */
function applyClip(bone, boneTracks, sc) {
  const amount = ARG[ARG_CLIP];
  const { t, r, s, sample, q2, q3 } = sc;
  for (let ti = 0; ti < boneTracks.length; ti += 1) {
    const track = boneTracks[ti];
    if (!sampleTrack(track, sample)) continue;
    if (track.path === 'rotation') {
      ARG[ARG_AMOUNT] = amount;
      quatScaledFromRest(r, bone.r, sample, q2, q3);
    } else if (track.path === 'translation') {
      for (let i = 0; i < 3; i += 1) {
        const shift = (sample[i] - bone.t[i]) * amount; // held to MODEL3D_RIG_MAX_SHIFT
        t[i] = bone.t[i] + (shift === shift ? Math.max(-MODEL3D_RIG_MAX_SHIFT, Math.min(MODEL3D_RIG_MAX_SHIFT, shift)) : 0);
      }
    } else {
      for (let i = 0; i < 3; i += 1) s[i] = bone.s[i] + (sample[i] - bone.s[i]) * Math.min(1, amount);
    }
  }
}

/** The live motion of bone `index` on top of sc.r / sc.t, ARG[ARG_LIVE] of it
 *  (a ring's spin in full). */
function applyLive(d, sc, index) {
  const weight = ARG[ARG_LIVE];
  const { music, offset, part, t, r, q, q2 } = sc;
  liveOffset(d, music, offset, part, sc, index);
  if (offset.rx || offset.ry || offset.rz) {
    ARG[ARG_RX] = offset.spin ? offset.rx : offset.rx * weight;
    ARG[ARG_RY] = offset.spin ? offset.ry : offset.ry * weight;
    ARG[ARG_RZ] = offset.rz * weight;
    quatFromArgs(q);
    quatMultiply(q2, r, q);
    r[0] = q2[0]; r[1] = q2[1]; r[2] = q2[2]; r[3] = q2[3];
  }
  t[0] += offset.tx * weight; t[1] += offset.ty * weight; t[2] += offset.tz * weight;
}

function groupTracks(rig) {
  const lists = rig.bones.map(() => []);
  for (const track of rig.animation?.tracks || []) if (lists[track.bone]) lists[track.bone].push(track);
  return lists;
}
