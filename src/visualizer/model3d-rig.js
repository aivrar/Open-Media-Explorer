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
  live: Object.freeze({ label: 'Live Mix (all 16)' }),
  hardstyle: Object.freeze({ label: 'Hardstyle Mix (8)' }),
  fist_pump: Object.freeze({ label: 'Club Fist-Pump' }),
  robot_pop: Object.freeze({ label: 'Robot Pop & Lock' }),
  side_groove: Object.freeze({ label: 'Side-to-Side Groove' }),
  party_raise: Object.freeze({ label: 'Hands-Up Party' }),
  melbourne_shuffle: Object.freeze({ label: 'Melbourne Shuffle' }),
  jumpstyle: Object.freeze({ label: 'Jumpstyle' }),
  hakken: Object.freeze({ label: 'Hakken' }),
  muzz: Object.freeze({ label: 'Muzz / Rave' }),
  disco_point: Object.freeze({ label: 'Disco Point' }),
  floss: Object.freeze({ label: 'The Floss' }),
  running_man: Object.freeze({ label: 'Running Man' }),
  headbang_thrash: Object.freeze({ label: 'Headbang Thrash' }),
  can_can_kick: Object.freeze({ label: 'Can-Can High-Kick' }),
  side_kick_flare: Object.freeze({ label: 'Side-Kick Flare' }),
  charleston_twist: Object.freeze({ label: 'Charleston Swivel-Kick' }),
  cossack_kick: Object.freeze({ label: 'Low Squat Kick' }),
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
const FOREARM_MIN_X = -1.9;
const FOREARM_MAX_X = 0.35;
const FOREARM_MAX_Z = 1.75;
const SHIN_MIN_X = -0.15;
const SHIN_MAX_X = 2.35;
const WING_MAX_Y = 1.15;

/* Zero garbage per frame: V8 boxes a fractional number passed to (or
   returned from) a function it does not inline, so the per-frame code hands
   such numbers to its helpers through this one reused array (or works them
   out inline), never as arguments or results. */
const ARG = new Float64Array(18);
const ARG_K = 0; // quatNlerpAt: the blend
const ARG_AMOUNT = 1; // quatScaledFromRest: the scale
const ARG_TIME = 2; // sampleTrack: the clip time
const ARG_BEAT = 3; // routineWeightsInto: the beat
const ARG_W = 4; // lerpOffset: the weight
const ARG_RX = 5; // quatFromArgs: the Euler turns
const ARG_RY = 6;
const ARG_RZ = 7;
const ARG_CLIP = 8; // applyClip: how far the clip turns from the rest
const ARG_LIVE = 9; // applyLive: how much of the live motion
const ARG_STEP = 10; // turnRing: seconds since the last frame (negative: none, the time alone)
const ARG_SURGE = 11; // turnRing: the rings' speed
const ARG_FADE = 12; // routineWeightsInto: the crossfade into the next routine
const ARG_SECTION = 13; // baseMove: how much a section can replace the routine
const ARG_ROUTINE_OFFSET = 14; // baseMove: the copy's routine offset
const ARG_ACCENT = 15; // buildPose / dropPose: how much of the generic section pose (the rest: the routine, accented)
const ARG_TORSO_RY = 16; // torsoTurn: the torso's summed yaw
const ARG_TORSO_RZ = 17; // torsoTurn: the torso's summed roll


/* A performer's prefix on a key ('p1_', 'g2_', 'dancer2_', 'char_2_',
   'person3_'). In a bone name it may also be a namespace of its own, as
   duo and trio models name theirs ('g1:hips', 'dancer2:spine'), or lead a
   namespace ('P4_mixamorig:spine'). */
const PERFORMER_PREFIX = /^(?:p|g|dancer|char_?|person)(\d{1,2})_/;
const PERFORMER_NAMESPACE = /(?:^|:)((?:p|g|dancer|char_?|person)\d{1,2})(?=[_:]|$)/;

/** The semantic key of a bone name: lower case, namespace dropped,
 *  separators as underscores, and any performer prefix retained (as 'g1_'). */
export function rigBoneKey(name) {
  const text = String(name || '').trim().toLowerCase().replace(/[\s.-]+/g, '_');
  const colon = text.lastIndexOf(':');
  const bare = text.slice(colon + 1);
  if (colon < 0 || PERFORMER_PREFIX.test(bare)) return bare;
  const prefix = PERFORMER_NAMESPACE.exec(text.slice(0, colon));
  return prefix ? prefix[1] + '_' + bare : bare;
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

/* Bone families (worked out once per rig, so a frame never parses a name).
   Beyond a body: a face (eyes, lids, brows, ears and horns, a tongue),
   spinning machinery (gears and discs about Z, wheels about X, rotors
   about Y), floating charms, speaker cones, flowing strands (hair, capes,
   flames), claws and many-legged crawlers. */
const F_NONE = 0; const F_HIPS = 1; const F_SPINE = 2; const F_CHEST = 3; const F_NECK = 4; const F_HEAD = 5; const F_JAW = 6;
const F_SHOULDER = 7; const F_UPPER_ARM = 8; const F_FOREARM = 9; const F_HAND = 10; const F_THIGH = 11; const F_SHIN = 12;
const F_FOOT = 13; const F_WING_INNER = 14; const F_WING_OUTER = 15; const F_TAIL = 16; const F_FIN = 17; const F_ANTENNA = 18;
const F_RING = 19; const F_PETAL = 20; const F_PISTON = 21; const F_EYE = 22; const F_EYELID = 23; const F_BROW = 24;
const F_EAR = 25; const F_TONGUE = 26; const F_SPINNER = 27; const F_WHEEL = 28; const F_ROTOR = 29; const F_FLOATER = 30;
const F_SPEAKER = 31; const F_FLOW = 32; const F_CLAW = 33; const F_CRAWLER = 34;
const FAMILY_NAMES = Object.freeze([
  '', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'shoulder', 'upper_arm', 'forearm', 'hand', 'thigh', 'shin', 'foot',
  'wing_inner', 'wing_outer', 'tail', 'fin', 'antenna', 'ring', 'petal', 'piston', 'eye', 'eyelid', 'brow', 'ear', 'tongue',
  'spinner', 'wheel', 'rotor', 'floater', 'speaker', 'flow', 'claw', 'crawler',
]);
const FAMILY_COUNT = FAMILY_NAMES.length;
const FAMILIES = [
  [F_HIPS, /^(hips|pelvis)/], [F_SPINE, /^spine/], [F_CHEST, /^(chest|upper_?chest)/], [F_NECK, /^neck/], [F_HEAD, /^head/],
  [F_JAW, /^jaw/], [F_SHOULDER, /^shoulder/], [F_UPPER_ARM, /^(upper_?arm|arm)/], [F_FOREARM, /^(forearm|lower_?arm)/],
  [F_HAND, /^hand/], [F_THIGH, /^(thigh|upper_?leg)/], [F_SHIN, /^(shin|lower_?leg|calf)/], [F_FOOT, /^foot/],
  [F_WING_INNER, /^wing_inner|^wing($|_(l|r|left|right)$)/], [F_WING_OUTER, /^wing_outer/], [F_TAIL, /^(tail|tentacle)/],
  [F_FIN, /^fin/], [F_ANTENNA, /^antenna/], [F_RING, /^ring/], [F_PETAL, /^petal/], [F_PISTON, /^piston/],
  // The lids and brows before the eyes ('eyelid' and 'eyebrow' are never an eyeball);
  // word boundaries keep unrelated words (earring, orbit, lidar, submesh, firearm) still.
  [F_EYELID, /^(?:(?:upper|lower|top|bot|bottom)_?)?(?:eye_?lids?(?=$|_|\d|top|bot|upper|lower)|lids?(?=$|_|\d))/],
  [F_BROW, /^(?:eye_?brows?|brows?)(?=$|_|\d)/],
  [F_EYE, /^(?:eye(?:ball)?s?|pupils?|iris(?:es)?)(?=$|_|\d)(?!_?(?:lid|brow))/],
  [F_EAR, /^(?:ears?|horns?)(?=$|_|\d)/],
  [F_TONGUE, /^tongues?(?=$|_|\d)/],
  [F_SPINNER, /^(?:gears?|cog(?:wheel)?s?|propellers?|blades?|discs?|vinyls?|turntables?|spinners?)(?=$|_|\d)/],
  [F_WHEEL, /^wheels?(?=$|_|\d)/],
  [F_ROTOR, /^rotors?(?=$|_|\d)/],
  [F_FLOATER, /^(?:orbs?|crystals?|gems?|floaters?|runes?|shards?|hover)(?=$|_|\d)/],
  [F_SPEAKER, /^(?:(?:speakers?|woofers?|cones?|sub_?woofers?)(?=$|_|\d)|subs?(?=$|\d|_(?:\d|(?:l|r|left|right|cone|speaker)(?=$|_|\d))))/],
  [F_FLOW, /^(?:flames?|fires?|ribbons?|capes?|hairs?|cloth|strands?|chains?|banners?)(?=$|_|\d)/],
  [F_CLAW, /^(?:claws?|pincers?|mandibles?)(?=$|_|\d)/],
  // Never 'upper_leg' or 'lower_leg' (a body's, matched above): a numbered or named many-legged leg.
  [F_CRAWLER, /^(?:crawlers?|(?:spider|bug|insect|mech)_?legs?|leg_?\d+)(?=$|_|\d)/],
];
/** Strands that may carry two numbers, like 'tentacle_1_2': strand 1, link 2. */
const STRANDS = /^(?:tentacles?|flames?|fires?|ribbons?|capes?|hairs?|cloth|strands?|chains?|banners?)(?=$|_|\d)/;
const LOWER_LID = /(^|_)(bot|bottom|lower|low)(?=$|_|\d|eye|lid)/;

/** The family of a bare key (no performer prefix, no side word in front). */
function familyOf(key) {
  for (const [id, pattern] of FAMILIES) if (pattern.test(key)) return id;
  return F_NONE;
}
const isLiveKey = (key) => familyOf(key) !== F_NONE;

/** Whether a bone name or key is one the live driver moves. */
export function isLiveBone(name) {
  return isLiveKey(partKey(rigBoneKey(name).replace(PERFORMER_PREFIX, '')));
}

/** The key the families read: a side word in front dropped ('left_eye',
 *  'right_upper_arm' as 'eye', 'upper_arm'), and a glued one too before a
 *  part that is not a body's limb ('LeftEye', 'RightWing'; 'LeftArm' stays). */
function partKey(key) {
  const lead = /^(?:left|right)(_?)/.exec(key);
  if (!lead || lead[0].length >= key.length) return key;
  const rest = key.slice(lead[0].length);
  if (lead[1]) return rest;
  const fam = familyOf(rest);
  return fam === F_JAW || fam > F_FOOT ? rest : key;
}
/** The routines a humanoid dances, crossfaded every phrase. */
export const MODEL3D_RIG_ROUTINES = Object.freeze([
  'fist_pump', 'robot_pop', 'side_groove', 'party_raise',
  'melbourne_shuffle', 'jumpstyle', 'hakken', 'muzz', 'disco_point', 'floss', 'running_man', 'headbang_thrash',
  'can_can_kick', 'side_kick_flare', 'charleston_twist', 'cossack_kick',
]);
export const MODEL3D_HARDSTYLE_ROUTINES = Object.freeze([
  'melbourne_shuffle', 'jumpstyle', 'hakken', 'muzz', 'fist_pump', 'headbang_thrash', 'can_can_kick', 'side_kick_flare',
]);
const LIVE_ROUTINES = Object.freeze(MODEL3D_RIG_ROUTINES.map((_, index) => index));
const HARDSTYLE_ROUTINES = Object.freeze(MODEL3D_HARDSTYLE_ROUTINES.map((name) => MODEL3D_RIG_ROUTINES.indexOf(name)));
const ROUTINE_INDEX = Object.create(null);
for (let i = 0; i < MODEL3D_RIG_ROUTINES.length; i += 1) ROUTINE_INDEX[MODEL3D_RIG_ROUTINES[i]] = i;
Object.freeze(ROUTINE_INDEX);
/** Beats per routine (4 bars) and the crossfade into the next one (beats). */
export const MODEL3D_RIG_PHRASE_BEATS = 16;
export const MODEL3D_RIG_CROSSFADE_BEATS = 1.5;
const HARDSTYLE_CROSSFADE_BEATS = 1;
const BEAT_WRAP = 4608; // a whole number of live (256-beat) and Hardstyle (128-beat) cycles
/** Seconds a section's pose takes to ease in or out (a renderer passing dt). */
const SECTION_EASE_S = 0.3;
/** The music's envelopes on the rig (a renderer passing dt): a quick rise,
 *  so a kick still lands on time, and a softer fall, so no joint twitches
 *  with each frame's jitter. Left out (no dt), each call reads them raw. */
const ENV_ATTACK_S = 0.035;
const ENV_RELEASE_S = 0.14;
/** The groove shape: a sine x as x * (A - B * x * x), still +-1 at the ends
 *  but held there a little longer and crossing quicker between, so a limb
 *  drives into each beat, holds the shape and moves on. */
const GROOVE_A = 1.4;
const GROOVE_B = 0.4;
/** The robot's and the disco point's snaps: tanh(SNAP_GAIN * sine), still
 *  +-1 at the ends (SNAP_NORM) and crisp, but never whipping a whole arm
 *  across in a few frames. */
const SNAP_GAIN = 1.5;
const SNAP_NORM = 1 / Math.tanh(SNAP_GAIN);
const TAU = Math.PI * 2;

/** What the live driver knows of a bone: its performer, family, side and numbers. */
function boneDescriptor(name) {
  let key = rigBoneKey(name);
  const prefix = PERFORMER_PREFIX.exec(key);
  const performer = prefix ? Number(prefix[1]) - 1 : 0;
  if (prefix) key = key.slice(prefix[0].length);
  const sideOf = side(key); // before a side word in front is dropped
  key = partKey(key);
  const semantic = isLiveKey(key);
  const fam = familyOf(key);
  const [first = 1, second = first] = numbers(key);
  const strand = STRANDS.test(key);
  const sgn = sideOf || 1;
  // The axis a spinning part turns about (0 x, 1 y, 2 z; -1 none) and how fast (radians a second).
  let spinAxis = -1;
  let rate = 0;
  if (fam === F_RING) { spinAxis = first % 2 ? 0 : 1; rate = 0.7 + 0.35 * first; }
  else if (fam === F_SPINNER) { spinAxis = 2; rate = 2.4; }
  else if (fam === F_WHEEL) { spinAxis = 0; rate = 2.6; }
  else if (fam === F_ROTOR) { spinAxis = 1; rate = 3.2; }
  return {
    fam,
    sgn,
    alt: sideOf < 0 ? Math.PI : 0, // left and right on opposite beats
    n: first,
    link: strand ? second : first,
    linkOffset: strand ? first * 1.3 : 0,
    lower: fam === F_EYELID && LOWER_LID.test(key), // a lower eyelid closes upward
    spinAxis,
    rate,
    // Gears, discs and rotors: odd and even numbers (and left and right) counter-turn; wheels all roll forward.
    dir: fam === F_WHEEL ? 1 : (first % 2 ? 1 : -1) * sgn,
    performer,
    semantic,
    limbs: false,
    neck: false, // the performer has a neck bone (else the head steadies itself alone)
  };
}

/** What the live driver makes of a bone name (for model authors and tests):
 *  its part ('' none, else a family such as 'thigh', 'eye', 'eyelid',
 *  'spinner'), side (1 left or unsided, -1 right), performer (0 first),
 *  and whether an eyelid is a lower one. */
export function rigBonePart(name) {
  const d = boneDescriptor(name);
  return { part: FAMILY_NAMES[d.fam], side: d.sgn, performer: d.performer, lower: d.lower };
}

function zeroOffset(o) {
  o.rx = 0; o.ry = 0; o.rz = 0; o.tx = 0; o.ty = 0; o.tz = 0; o.spin = false;
  return o;
}
function copyScaled(p, o, k) {
  p.rx = o.rx * k; p.ry = o.ry * k; p.rz = o.rz * k; p.tx = o.tx * k; p.ty = o.ty * k; p.tz = o.tz * k;
  return p;
}
/** o moves toward p by ARG[ARG_W]. */
function lerpOffset(o, p) {
  const k = ARG[ARG_W];
  o.rx += (p.rx - o.rx) * k; o.ry += (p.ry - o.ry) * k; o.rz += (p.rz - o.rz) * k;
  o.tx += (p.tx - o.tx) * k; o.ty += (p.ty - o.ty) * k; o.tz += (p.tz - o.tz) * k;
}

/* Axes (glTF, Y up, facing +Z; a left bone sits at +X, sgn +1): an arm
   hanging down turns out and up about Z (sgn * rz > 0, about 2.2 overhead)
   and forward toward the viewer about -X (an arm raised above the shoulder
   comes forward about +X); a forearm bends forward about -X;
   a thigh lifts the knee about -X and a shin bends the knee back about +X;
   a foot points its toes down about +X; the head nods its chin down about
   +X. A wing reaching out along X lifts its tip about Z (sgn * rz > 0) and
   sweeps back about Y (sgn * ry > 0).

   Grace: the strides ride the groove shapes (m.g1, m.c1 over two beats,
   m.gh, m.ch over four: a sine held a little longer at each end and crossing
   quicker between), and the steps and kicks the eased halves of a sine
   (m.lift1, m.drop1, m.liftH, m.dropH: leaving and landing softly), so a
   limb drives into the beat, holds the shape and moves on, rather than
   swinging like a pendulum or slapping through the middle; the hips settle over the standing leg, the
   standing knee softens, the feet point or stay flat on purpose, and the
   shoulders, neck and head follow the arms and the torso (chainAssist). */

/** Routine `r` (MODEL3D_RIG_ROUTINES) of humanoid bone `d` into `p` (zeroed). */
function humanoidRoutine(r, d, m, p) {
  if (r >= 4) danceRoutine(r, d, m, p);
  else classicRoutine(r, d, m, p);
  const fam = d.fam;
  if (fam === F_SHOULDER || fam === F_NECK || fam === F_HEAD) chainAssist(r, d, m, p);
  return p;
}

/** The first four routines: fist pump, robot, side groove, hands up. */
function classicRoutine(r, d, m, p) {
  const { sin, cos, max, tanh } = Math;
  const { phase: ph, kick, snare, hat, bass, bounce, pop, snapA, snapB, sway, g1, gh } = m;
  const s = d.sgn;
  const alt = d.alt;
  const stride = s * g1; // this side's half of the two-beat cycle, held at each end
  const step = max(0, stride);
  const pump = 0.5 + 0.5 * stride; // one arm up on each beat, the other on the next
  const k = 0.5 + 0.5 * snapA * s; // the robot's arm poses, left and right in turn
  const knee = max(0, -s * snapA); // the robot's free knee pops while the other leg locks
  const lift = alt ? m.drop1 : m.lift1; // the party's heel lift, one foot a beat
  switch (d.fam) {
    case F_HIPS: // the weight settles over the standing leg, the lifting side's hip rides up
      if (r === 0) { p.ty = -(0.1 * bounce + 0.06 * kick + 0.03 * m.thump); p.tx = -0.055 * g1; p.ry = 0.25 * gh; p.rz = 0.12 * g1; }
      else if (r === 1) { p.ty = -(0.045 * pop + 0.03 * kick); p.tx = 0.05 * snapA; p.ry = 0.4 * snapB; p.rz = 0.11 * snapA; }
      else if (r === 2) { p.tx = 0.08 * gh; p.ty = -0.05 * bounce; p.rz = 0.14 * gh; p.ry = 0.12 * sin(ph * 0.5 + 0.5) + 0.06 * g1; }
      else { p.ty = -(0.07 * bounce + 0.04 * kick); p.tx = -0.05 * g1 + 0.03 * gh; p.rz = 0.13 * gh; p.ry = 0.18 * g1; }
      break;
    case F_SPINE:
      if (r === 0) { p.rx = 0.1 * bounce + 0.08 * kick; p.ry = 0.18 * sin(ph * 0.5 + 0.4); p.rz = -0.06 * g1; }
      else if (r === 1) { p.rx = 0.06 * pop; p.ry = -0.15 * snapB; p.rz = -0.09 * snapA; } // the chest stays locked over the popping hips
      else if (r === 2) { p.rz = -0.12 * gh; p.ry = 0.1 * sin(ph * 0.5 + 0.4); p.rx = 0.04 * sin(ph); }
      else { p.rx = 0.15 * bounce + 0.1 * kick; p.rz = -0.07 * gh; p.ry = -0.08 * g1; }
      break;
    case F_CHEST:
      if (r === 0) { p.rx = 0.06 * sin(ph + 0.3); p.ry = 0.15 * sin(ph * 0.5 + 0.8); p.rz = -0.08 * sin(ph * 0.5); }
      else if (r === 1) { p.ry = 0.3 * snapA; p.rz = 0.1 * snapB; p.rx = -0.06 * pop; }
      else if (r === 2) { p.rz = -0.1 * gh; p.ry = 0.12 * sin(ph * 0.5 + 1); p.rx = 0.05 * sin(ph); }
      else { p.rx = 0.1 * bounce; p.ry = 0.08 * sin(ph * 0.5); }
      break;
    case F_NECK:
      if (r === 0) p.rx = 0.1 * bounce;
      else if (r === 1) { p.ry = -0.12 * snapA; p.rx = 0.04 * pop; }
      else if (r === 2) { p.rz = 0.06 * gh; p.rx = 0.06 * bounce; }
      else p.rx = 0.2 * bounce;
      break;
    case F_HEAD:
      if (r === 0) { p.rx = 0.22 * bounce + 0.15 * kick - 0.05; p.ry = 0.12 * sin(ph * 0.25); p.rz = 0.06 * cos(ph * 0.5); }
      else if (r === 1) { p.ry = -0.35 * snapA + 0.1 * hat * sin(ph * 2); p.rx = 0.15 * snare + 0.12 * tanh(3 * sin(ph)); p.rz = 0.12 * hat * snapB; }
      else if (r === 2) { p.rx = 0.18 * bounce; p.ry = 0.2 * sin(ph * 0.5 - 0.6); p.rz = 0.08 * gh; }
      else { p.rx = 0.45 * bounce + 0.25 * kick - 0.1; p.ry = 0.06 * sin(ph * 0.5); }
      break;
    case F_SHOULDER: // a touch of the bass; the shrug follows the arm (chainAssist)
      p.rz = s * 0.04 * bass;
      break;
    case F_UPPER_ARM:
      if (r === 0) { p.rz = s * (1.75 + 0.55 * pump + 0.15 * kick); p.rx = 0.22; }
      else if (r === 1) { p.rz = s * (0.15 + 1.42 * k); p.rx = -1.45 * (1 - k) + 0.16 * k; } // the goalpost forearm a touch forward of the shoulders
      else if (r === 2) { const raise = 0.5 + 0.5 * s * gh; p.rz = s * (0.85 + 0.75 * raise + 0.1 * bass); p.rx = -0.4 * (1 - 0.8 * raise) * sin(ph * 0.5 + alt + 0.6) + 0.12 * raise; } // a raised arm sweeps in front
      else { p.rz = s * 2.15 + 0.3 * gh; p.rx = 0.2 + 0.1 * bounce; }
      break;
    case F_FOREARM:
      if (r === 0) { p.rx = -(0.85 * (1 - pump) + 0.15); p.rz = s * 0.35 * (1 - pump); }
      else if (r === 1) { p.rx = -1.4 * (1 - k); p.rz = s * (1.45 * k + 0.1 * pop); }
      else if (r === 2) { p.rz = s * (0.3 + 0.6 * sin(ph * 0.5 + alt - 0.8)); p.rx = -0.3; }
      else { p.rz = 0.35 * gh + s * 0.15; p.rx = -(0.2 + 0.25 * hat); }
      break;
    case F_HAND:
      if (r === 0) { p.rx = -0.3 * (1 - pump); p.rz = s * (0.1 + 0.12 * pump); } // the fist cocks on the way down, straight at the top
      else if (r === 1) { p.rx = 0.45 * (1 - k) - 0.1 * pop * k; p.rz = s * (0.3 * k + 0.15 * pop); } // a flat "stop" hand, ticking on the pop
      else if (r === 2) { p.rx = -0.15; p.rz = s * 0.25 * sin(ph * 0.5 + alt - 1.4); } // the wrist trails the sweep
      else { p.rx = -0.1 - 0.12 * bounce; p.rz = 0.3 * sin(ph * 0.5 - 0.7) + s * 0.1; } // waving hands follow the arms
      break;
    case F_THIGH:
      if (r === 0) { p.rx = -(0.32 * step + 0.38 * bounce + 0.05 * bass); p.rz = s * 0.05 * step; }
      else if (r === 1) { p.rx = -(0.05 + 0.36 * knee + 0.1 * pop); p.ry = -s * 0.1 * knee; p.rz = s * (0.09 - 0.04 * knee); } // a knee pop in, the other leg locked out
      else if (r === 2) { p.rx = -(0.45 * step + 0.04 * bass); p.rz = s * (0.04 + 0.08 * step); }
      else { p.rx = -(0.16 * bounce + 0.36 * lift + 0.05 * bass); p.rz = s * (0.05 + 0.06 * lift); }
      break;
    case F_SHIN:
      if (r === 0) p.rx = 0.55 * step + 0.7 * bounce;
      else if (r === 1) p.rx = 0.06 + 0.62 * knee + 0.2 * pop;
      else if (r === 2) p.rx = 0.7 * step;
      else p.rx = 0.04 + 0.32 * bounce + 0.56 * lift;
      break;
    case F_FOOT: // flat under a bent knee, a small point on the lifted foot
      if (r === 0) p.rx = -(0.14 * step + 0.3 * bounce + 0.03 * bass);
      else if (r === 1) { p.rx = 0.16 * knee - 0.1 * pop; p.ry = s * 0.08 * knee; } // the heel pops up off the floor
      else if (r === 2) { p.rx = -0.12 * step; p.ry = s * 0.08 * step; }
      else p.rx = 0.2 * lift - (0.16 * bounce + 0.03 * bass); // up on the toes of the lifted foot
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
}

/** The newer dances, on the same phrase clock and the same joint axes.
 *  Tempo: a whole limb steps or swings once a beat at most (a two-beat left
 *  and right cycle: g1, c1, lift1, drop1), and the big kicks once every two
 *  beats (a four-beat cycle: gh, ch, liftH, dropH), so the eye sees each
 *  extension, its top and a clean landing. Only small accents (a bounce, a
 *  wrist, a nod) ride the beat itself. */
function danceRoutine(r, d, m, p) {
  const { sin, cos } = Math;
  const { phase: ph, kick, onBeat, bounce, snapA, g1, c1, gh, ch } = m;
  const s = d.sgn;
  const left = s > 0;
  if (d.fam === F_ANTENNA && r < 11) {
    p.rx = 0.18 * bounce;
    p.rz = s * 0.12 * sin(ph * 2 - 0.3);
    return;
  }
  switch (r) {
    case 4: { // Melbourne Shuffle: a running-man piston and a heel-out T-step, one step a beat.
      const stride = s * g1;
      const lift = left ? m.lift1 : m.drop1;
      const back = left ? m.drop1 : m.lift1;
      switch (d.fam) {
        case F_HIPS: p.ty = -0.045 * onBeat; p.ry = 0.1 * g1; p.tx = 0.05 * sin(ph); p.rz = 0.07 * g1; break;
        case F_SPINE: p.rx = 0.14; p.ry = -0.09 * g1; break;
        case F_CHEST: p.rx = 0.12 + 0.05 * bounce; p.ry = -0.12 * g1; break;
        case F_NECK: p.rx = -0.06 + 0.04 * bounce; break; // the eyes up over the lean
        case F_HEAD: p.rx = 0.1 * bounce - 0.12; break;
        case F_UPPER_ARM: p.rx = -0.16 + 0.34 * stride; p.rz = s * 0.19; break;
        case F_FOREARM: p.rx = -(0.9 + 0.14 * stride); break;
        case F_HAND: p.rx = -0.2 - 0.12 * stride; p.rz = s * 0.1; break;
        case F_THIGH: p.rx = -0.5 * lift + 0.22 * back; p.ry = s * 0.18 * back; break;
        case F_SHIN: p.rx = 0.12 + 0.5 * lift + 0.36 * back; break;
        case F_FOOT: p.rx = 0.24 * back - 0.14 * lift; p.ry = s * 0.22 * back; break;
        default: break;
      }
      break;
    }
    case 5: { // Jumpstyle: hop on the off-beat, kicking one leg forward every two beats while the other sweeps back under the body.
      const stride = s * gh;
      const front = left ? m.liftH : m.dropH;
      const back = left ? m.dropH : m.liftH;
      switch (d.fam) {
        case F_HIPS: p.ty = (0.15 + 0.05 * kick) * (1 - onBeat) - 0.075 * bounce; p.tx = -0.03 * gh; p.ry = 0.1 * gh; p.rz = 0.07 * gh; break;
        case F_SPINE: p.rx = 0.08 + 0.12 * bounce; break;
        case F_CHEST: p.rx = -0.08 * (1 - onBeat); p.ry = 0.1 * gh; break;
        case F_NECK: p.rx = 0.05 * bounce - 0.04 * (1 - onBeat); break;
        case F_HEAD: p.rx = 0.16 * bounce - 0.08; break;
        case F_UPPER_ARM: p.rz = s * (0.85 + 0.32 * (1 - onBeat)); p.rx = -0.06 + 0.3 * stride; break;
        case F_FOREARM: p.rx = -(0.24 + 0.22 * bounce); p.rz = s * 0.16; break;
        case F_HAND: p.rx = -0.2 * bounce; p.rz = s * 0.12 * (1 - onBeat); break; // the wrists snap down on landing
        case F_THIGH: p.rx = -0.85 * front + 0.16 * back - 0.22 * bounce; p.rz = s * 0.1; break;
        case F_SHIN: p.rx = 0.1 + 0.22 * back + 0.42 * bounce; break;
        case F_FOOT: p.rx = 0.12 * back - 0.22 * front - 0.2 * bounce; break; // heel-first kick, flat landing
        default: break;
      }
      break;
    }
    case 6: { // Hakken: small heel-toe steps and tight alternating forearm chops, one a beat.
      const heel = s * g1;
      const toe = s * c1;
      switch (d.fam) {
        case F_HIPS: p.tx = -0.05 * g1; p.ty = -0.04 * bounce; p.rz = 0.13 * g1; p.ry = 0.16 * g1; break; // a snap over the standing leg
        case F_SPINE: p.rx = 0.06; p.ry = -0.06 * c1 - 0.08 * g1; p.rz = -0.06 * g1; break;
        case F_CHEST: p.rx = 0.12 + 0.06 * bounce; p.ry = 0.14 * c1; break;
        case F_NECK: p.rx = 0.12 * bounce - 0.05; break;
        case F_HEAD: p.rx = (0.24 + 0.22 * kick) * bounce - 0.08; break;
        case F_UPPER_ARM: p.rx = -(0.38 + 0.16 * toe); p.rz = s * 0.14; break;
        case F_FOREARM: p.rx = -(0.65 + 0.38 * heel + 0.1 * m.hat); p.ry = -s * 0.18; break;
        case F_HAND: p.rx = 0.22 * heel - 0.1; p.rz = s * 0.1; break; // the chop's wrist snap
        case F_THIGH: p.rx = -0.16 - 0.25 * heel - 0.06 * bounce; p.ry = 0.12 * toe; p.rz = s * (0.05 + 0.04 * heel); break;
        case F_SHIN: p.rx = 0.31 + 0.3 * toe + 0.08 * bounce; break; // tucked on the way up, the heel kicked out at the top
        case F_FOOT: p.rx = 0.3 * toe - 0.12 * heel; p.ry = 0.26 * heel; break; // heel down, toes up on the kick
        default: break;
      }
      break;
    }
    case 7: { // Muzz: one arm rows across the chest while the other sweeps out.
      const row = 0.5 + 0.5 * s * g1;
      const sweep = 0.5 + 0.5 * s * c1;
      const drive = left ? m.drop1 : m.lift1;
      switch (d.fam) {
        case F_HIPS: p.ty = -0.05 * bounce; p.tx = 0.06 * g1; p.ry = 0.26 * g1; p.rz = -0.13 * g1; break; // over the standing leg, the driving knee's hip up
        case F_SPINE: p.rx = -0.13; p.ry = 0.16 * g1; p.rz = 0.08 * g1; break;
        case F_CHEST: p.rx = -0.12 + 0.08 * bounce; p.ry = 0.29 * g1; p.rz = 0.14 * c1; break;
        case F_NECK: p.rx = 0.06 + 0.05 * bounce; break; // level eyes over the leaning-back chest
        case F_HEAD: p.ry = -0.22 * g1; p.rx = 0.13 * bounce; break;
        case F_UPPER_ARM: p.rx = -1.23 * row; p.ry = -s * 0.62 * row; p.rz = s * (1.56 - 1.8 * row + 0.24 * sweep); break;
        case F_FOREARM: p.rx = -(0.12 + 0.92 * row * sweep); p.ry = -s * 0.35 * row; p.rz = s * (0.38 * (1 - row) - 0.62 * row * sweep); break;
        case F_HAND: p.rx = 0.1 - 0.35 * row * sweep; p.rz = s * (0.25 * (1 - row) - 0.1); break; // a fist on the row, an open palm on the sweep
        case F_THIGH: p.rx = -(0.1 + 0.46 * drive + 0.1 * bounce); p.rz = s * (0.07 + 0.04 * drive); break; // the knee drives up against the rowing arm
        case F_SHIN: p.rx = 0.18 + 0.62 * drive + 0.2 * bounce; break;
        case F_FOOT: p.rx = 0.16 * drive - (0.08 + 0.1 * bounce); break;
        default: break;
      }
      break;
    }
    case 8: { // Disco Point: switch the high and low diagonals every two beats.
      const point = 0.5 + 0.5 * s * snapA;
      switch (d.fam) {
        case F_HIPS: p.rz = 0.24 * snapA; p.tx = -0.085 * snapA; p.ry = 0.22 * snapA; p.ty = -0.045 * bounce; break; // popped out over the lunging knee
        case F_SPINE: p.rz = -0.16 * snapA; p.ry = -0.12 * snapA; break;
        case F_CHEST: p.ry = 0.17 * snapA; p.rz = -0.1 * snapA; break;
        case F_NECK: p.ry = 0.1 * snapA; p.rx = -0.05; break;
        case F_HEAD: p.ry = 0.38 * snapA; p.rx = -0.18 + 0.1 * bounce; break;
        case F_UPPER_ARM: p.rz = s * (0.2 + 1.95 * point); p.rx = -0.24 * (1 - point) + 0.12 * point; break; // the high arm points up in front
        case F_FOREARM: p.rx = -0.6 * (1 - point); break;
        case F_HAND: p.rx = 0.2 * point - 0.15 * (1 - point); p.rz = s * (0.1 + 0.2 * point); break; // the pointing hand extends
        case F_THIGH: p.rx = -0.47 * (1 - point) - 0.04 * point - 0.06 * bounce; p.rz = s * (0.34 - 0.22 * point); p.ry = s * 0.16 * point; break; // a lunge, the long leg out to the side
        case F_SHIN: p.rx = 0.06 + 0.7 * (1 - point) + 0.1 * bounce; break;
        case F_FOOT: p.rx = 0.28 * point - 0.22 * (1 - point) - 0.04 * bounce; p.ry = s * 0.2 * point; p.rz = -s * 0.12 * point; break; // the long leg's toe pointed, turned out
        default: break;
      }
      break;
    }
    case 9: { // Floss: straight arms swing side to side together, the crossing arm in front and the
      // other behind its own hip, the hips swinging against them; one swing a beat.
      const swing = g1;
      const pass = c1;
      switch (d.fam) {
        case F_HIPS: p.tx = -0.12 * swing; p.ty = -0.045 * bounce; p.rz = -0.24 * swing; p.ry = -0.16 * pass; break;
        case F_SPINE: p.rz = 0.2 * swing; p.ry = 0.14 * pass; break; // the chest swings as before over the bigger hip pump
        case F_CHEST: p.rz = 0.14 * swing; p.ry = 0.12 * pass; break;
        case F_NECK: p.rx = 0.04 * bounce; break;
        case F_HEAD: p.rz = -0.05 * swing; p.rx = 0.08 * bounce; break;
        case F_UPPER_ARM: p.rx = -0.07 + 0.5 * s * swing; p.rz = s * 0.26 + 0.56 * swing; break;
        case F_FOREARM: p.rx = -0.08; break;
        case F_HAND: p.rx = -0.1; p.rz = 0.18 * sin(ph * 2 - 0.6); break; // relaxed hands trail the swing
        case F_THIGH: p.rx = -(0.12 + 0.2 * s * swing + 0.1 * bounce); p.rz = s * 0.14 + 0.17 * swing; break; // the knee away from the hips flexes
        case F_SHIN: p.rx = 0.3 + 0.28 * s * swing + 0.15 * bounce; break;
        case F_FOOT: p.rx = -(0.18 + 0.08 * s * swing + 0.05 * bounce); p.rz = -0.6 * (s * 0.14 + 0.1 * swing); break; // soles stay flat under the tilting legs
        default: break;
      }
      break;
    }
    case 10: { // Running Man: high knee and long rear slide, one a beat, with a runner's arms.
      const stride = s * g1;
      const lift = left ? m.lift1 : m.drop1;
      const slide = left ? m.drop1 : m.lift1;
      switch (d.fam) {
        case F_HIPS: p.ty = -0.075 * bounce; p.tz = 0.07 * (1 - onBeat); p.tx = -0.03 * g1; p.ry = 0.12 * g1; p.rz = 0.07 * g1; break;
        case F_SPINE: p.rx = 0.16 + 0.12 * bounce; p.ry = -0.1 * g1; break;
        case F_CHEST: p.rx = 0.12 + 0.06 * bounce; p.ry = -0.14 * g1; break;
        case F_NECK: p.rx = -0.08; break; // the gaze up over the forward lean
        case F_HEAD: p.rx = 0.12 * bounce - 0.18; break;
        case F_UPPER_ARM: p.rx = -0.21 + 0.55 * stride; p.rz = s * 0.14; break;
        case F_FOREARM: p.rx = -(1.4 + 0.12 * slide); break;
        case F_HAND: p.rx = -0.15 - 0.1 * stride; p.rz = s * 0.08; break;
        case F_THIGH: p.rx = -0.9 * lift + 0.36 * slide - 0.08 * bounce; break;
        case F_SHIN: p.rx = 0.16 + 0.75 * lift + 0.3 * slide; break;
        case F_FOOT: p.rx = 0.26 * slide - 0.22 * lift; break;
        default: break;
      }
      break;
    }
    case 11: { // Headbang Thrash: wide squat, a head whip on the beat and the fists chopping in turn.
      const hit = (0.65 + 0.35 * kick) * bounce;
      const chop = 0.5 + 0.5 * s * c1; // left on one beat, right on the next
      const follow = 0.5 + 0.5 * cos(2 * ph - 0.34);
      const stomp = left ? m.drop1 : m.lift1; // up before the chop, down on it
      switch (d.fam) {
        case F_HIPS: p.ty = -(0.13 + 0.07 * hit); p.rx = -0.15; p.tx = 0.065 * c1; p.ry = 0.18 * c1; p.rz = 0.12 * c1; break; // rocking into each chop
        case F_SPINE: p.rx = 0.12 + 0.14 * hit; p.rz = -0.07 * c1; p.ry = -0.06 * c1; break;
        case F_CHEST: p.rx = 0.14 * hit - 0.04; p.ry = 0.08 * c1; break;
        case F_NECK: p.rx = 0.16 * follow - 0.08; break;
        case F_HEAD: p.rx = (0.32 + 0.16 * kick) * follow * follow - 0.2; break;
        case F_UPPER_ARM: p.rx = -1.25 + 0.95 * chop; p.rz = s * (0.72 - 0.34 * chop); break;
        case F_FOREARM: p.rx = -(1.2 - 0.9 * chop); break;
        case F_HAND: p.rx = 0.28 * chop - 0.15; break; // the fist snaps down with the chop
        case F_THIGH: p.rx = -(0.44 + 0.38 * stomp + 0.1 * hit); p.rz = s * 0.28 - 0.06 * c1; break; // a power stance, each knee driving up to stomp the chop
        case F_SHIN: p.rx = 0.64 + 0.4 * stomp + 0.2 * hit; break;
        case F_FOOT: p.rx = 0.12 * stomp - (0.22 + 0.06 * hit); p.ry = s * 0.17; break;
        case F_ANTENNA: p.rx = 0.3 * follow; break;
        default: break;
      }
      break;
    }
    case 12: { // Can-Can High Kick: one sky-high front kick every two beats, proud chest, high V arms.
      const swing = gh;
      const highKick = left ? m.liftH : m.dropH;
      const stand = left ? m.dropH : m.liftH;
      const air = m.liftH + m.dropH;
      switch (d.fam) {
        case F_HIPS: p.ty = (0.09 + 0.04 * kick) * air - 0.065 * bounce; p.tx = -0.04 * swing; p.rx = -0.12 * air; p.ry = -0.14 * swing; p.rz = -0.07 * swing; break;
        case F_SPINE: p.rx = -0.1 * air + 0.04 * bounce; p.ry = 0.1 * swing; break;
        case F_CHEST: p.rx = -0.12 * air + 0.05 * bounce; p.ry = 0.12 * swing; p.rz = 0.06 * swing; break;
        case F_NECK: p.rx = 0.08 * air + 0.05 * bounce; break;
        case F_HEAD: p.rx = 0.12 * bounce - 0.05 * air; p.ry = -0.12 * swing; p.rz = 0.05 * swing; break;
        case F_UPPER_ARM: p.rz = s * (1.55 + 0.3 * air + 0.15 * highKick); p.rx = 0.22 + 0.22 * air; break; // a jazz V a little forward of the leaning-back body
        case F_FOREARM: p.rx = -(0.22 + 0.26 * (1 - highKick)); p.rz = s * (0.26 + 0.16 * air); break;
        case F_HAND: p.rx = 0.12 * air; p.rz = s * (0.15 + 0.18 * air); break; // a flourish at the top of each kick
        case F_THIGH: p.rx = -1.3 * highKick + 0.1 * stand - 0.1 * bounce; p.rz = s * (0.12 + 0.12 * highKick); break;
        case F_SHIN: p.rx = 0.04 + 0.3 * stand + 0.26 * bounce * (1 - highKick); break;
        case F_FOOT: p.rx = 0.4 * highKick - 0.12 * stand; break;
        case F_ANTENNA: p.rx = 0.24 * bounce - 0.15 * air; p.rz = s * (0.14 + 0.18 * swing); break;
        default: break;
      }
      break;
    }
    case 13: { // Side-Kick Flare: a high outward side-kick every two beats, a poised counterbalance and martial counter-arms.
      const swing = gh;
      const flare = m.liftH + m.dropH;
      const sideKick = left ? m.liftH : m.dropH;
      const stand = left ? m.dropH : m.liftH;
      switch (d.fam) {
        case F_HIPS: p.tx = -0.05 * swing; p.ty = -0.05 * bounce + 0.03 * flare; p.rz = 0.1 * swing; p.ry = -0.2 * swing; break;
        case F_SPINE: p.rz = 0.07 * swing; p.ry = 0.14 * swing; p.rx = 0.05 * bounce; break;
        case F_CHEST: p.rz = 0.05 * swing; p.ry = 0.16 * swing; p.rx = 0.06 * bounce - 0.04 * flare; break;
        case F_NECK: p.rz = -0.06 * swing; break;
        case F_HEAD: p.rz = -0.08 * swing; p.ry = -0.08 * swing; p.rx = 0.1 * bounce; break;
        case F_UPPER_ARM: p.rz = s * (0.45 + 1.25 * stand + 0.3 * sideKick); p.rx = -0.8 * sideKick + 0.1 * stand; p.ry = -s * 0.3 * sideKick; break;
        case F_FOREARM: p.rx = -(0.2 + 0.85 * sideKick); p.rz = s * (0.2 * stand); break;
        case F_HAND: p.rx = -0.2 * sideKick; p.rz = s * (0.26 * flare); break; // a blade hand on the guard arm
        case F_THIGH: p.rz = s * (0.12 + 1.05 * sideKick + 0.06 * stand); p.rx = -0.2 * sideKick - 0.14 * stand - 0.08 * bounce; p.ry = s * 0.2 * sideKick; break;
        case F_SHIN: p.rx = 0.03 + 0.38 * stand + 0.2 * bounce * (1 - sideKick); break;
        case F_FOOT: p.rx = 0.28 * sideKick - 0.1 * stand; p.rz = -s * 0.22 * sideKick; break;
        case F_ANTENNA: p.rx = 0.16 * bounce; p.rz = s * 0.14 + 0.3 * swing; break;
        default: break;
      }
      break;
    }
    case 14: { // Charleston Swivel-Kick: a chambered front kick every two beats on a turned-out
      // standing foot, the hips swiveling once a beat and the arms swinging against the legs.
      const swing = gh;
      const front = left ? m.liftH : m.dropH;
      const stand = left ? m.dropH : m.liftH;
      const swivel = g1;
      const open = c1 * c1;
      switch (d.fam) {
        case F_HIPS: p.ty = -0.06 * bounce; p.ry = 0.3 * swivel; p.rz = 0.08 * swing; p.tx = -0.04 * swing; break;
        case F_SPINE: p.ry = -0.18 * swivel; p.rx = 0.1 + 0.06 * bounce; p.rz = -0.06 * swing; break;
        case F_CHEST: p.ry = -0.22 * swivel; p.rx = 0.06 * bounce; p.rz = -0.06 * swing; break;
        case F_NECK: p.rx = 0.05 * bounce; break;
        case F_HEAD: p.rx = 0.14 * bounce - 0.06; p.rz = 0.05 * swing; break; // the eyes stay on the audience (chainAssist)
        case F_UPPER_ARM: p.rx = -0.4 + 0.45 * s * swing; p.ry = -s * 0.3 * (0.5 + 0.5 * s * swivel); p.rz = s * (0.45 + 0.3 * open); break;
        case F_FOREARM: p.rx = -(0.7 + 0.2 * bounce + 0.2 * stand); p.rz = s * (0.25 * swivel); break;
        case F_HAND: p.rx = 0.18 * open - 0.1; p.rz = s * (0.25 * swivel); break; // jazz hands open on the swing
        case F_THIGH: p.rx = -0.85 * front + 0.08 * stand - 0.12 * bounce; p.ry = -s * 0.2 * swivel * stand; p.rz = s * (0.14 + 0.08 * front); break;
        case F_SHIN: p.rx = 0.08 + 1.4 * front * (1 - front) + 0.3 * stand + 0.3 * bounce * (1 - front); break; // chambered on the way up and down, straight at the top
        case F_FOOT: p.rx = 0.18 * stand - 0.26 * front; p.ry = s * 0.3 * swivel * stand; break;
        case F_ANTENNA: p.rx = 0.24 * bounce; p.rz = s * 0.18 + 0.24 * swivel; break;
        default: break;
      }
      break;
    }
    case 15: { // Cossack Kick: a deep squat, a straight heel-kick every two beats and folded-to-open arms.
      const swing = gh;
      const kickLeg = left ? m.liftH : m.dropH;
      const squat = 1 - kickLeg;
      const punch = 0.5 + 0.5 * ch;
      switch (d.fam) {
        case F_HIPS: p.ty = -(0.19 + 0.045 * bounce); p.tx = -0.03 * swing; p.rx = 0.14; p.ry = 0.18 * swing; p.rz = -0.08 * swing; break;
        case F_SPINE: p.rx = 0.16 + 0.06 * bounce; p.ry = -0.14 * swing; break;
        case F_CHEST: p.rx = -0.14 + 0.08 * bounce; p.ry = -0.16 * swing; p.rz = 0.07 * swing; break;
        case F_NECK: p.rx = -0.06 + 0.06 * bounce; break;
        case F_HEAD: p.rx = 0.12 * bounce - 0.1; p.ry = 0.06 * swing; p.rz = -0.04 * swing; break;
        case F_UPPER_ARM: p.rx = -(0.88 * (1 - punch) + 0.32 * punch); p.ry = -s * 0.55 * (1 - punch); p.rz = s * (0.24 + 1.22 * punch); break;
        case F_FOREARM: p.rx = -(1.25 * (1 - punch) + 0.22 * punch); p.ry = -s * 0.42 * (1 - punch); p.rz = s * (0.18 * punch); break;
        case F_HAND: p.rx = -0.2 * (1 - punch); p.rz = s * (0.25 * punch); break;
        case F_THIGH: p.rx = -(1.05 + 0.3 * kickLeg); p.rz = s * (0.28 * squat + 0.12 * kickLeg); p.ry = s * 0.16 * squat; break;
        case F_SHIN: p.rx = 0.04 + 1.2 * squat; break;
        case F_FOOT: p.rx = -0.36 * kickLeg + 0.24 * squat; break;
        case F_ANTENNA: p.rx = 0.26 * bounce + 0.14 * punch; p.rz = s * (0.15 + 0.2 * swing); break;
        default: break;
      }
      break;
    }
    default: break;
  }
}

/* Scratch for chainAssist (one bone of the same routine, evaluated on the side). */
const PROBE = boneDescriptor('hips');
const PROBE_OUT = { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, spin: false };

/** Routine `r` of family `fam` on side `sgn` (PROBE) into PROBE_OUT. */
function probeRoutine(r, fam, d, m) {
  PROBE.fam = fam;
  PROBE.sgn = d.sgn;
  PROBE.alt = d.alt;
  PROBE.performer = d.performer;
  PROBE.limbs = true;
  zeroOffset(PROBE_OUT);
  if (r >= 4) danceRoutine(r, PROBE, m, PROBE_OUT);
  else classicRoutine(r, PROBE, m, PROBE_OUT);
}

/** The yaw and roll the hips, spine and chest add up to in routine `r`,
 *  into ARG[ARG_TORSO_RY] and ARG[ARG_TORSO_RZ]. */
function torsoTurn(r, d, m) {
  let yaw = 0;
  let roll = 0;
  for (let fam = F_HIPS; fam <= F_CHEST; fam += 1) {
    probeRoutine(r, fam, d, m);
    yaw += PROBE_OUT.ry;
    roll += PROBE_OUT.rz;
  }
  ARG[ARG_TORSO_RY] = yaw;
  ARG[ARG_TORSO_RZ] = roll;
}

/**
 * The joints that follow the others, on top of routine `r`'s own pose `p`:
 * a shoulder lifts (and comes forward) as its arm rises, so the arm never
 * looks detached; the neck and head take back part of the torso's yaw and
 * most of its roll, so the eyes stay level and toward the audience while
 * the body twists (the neck 40 % of it, the head the rest, or all of it
 * on a rig with no neck).
 */
function chainAssist(r, d, m, p) {
  const s = d.sgn;
  if (d.fam === F_SHOULDER) {
    probeRoutine(r, F_UPPER_ARM, d, m);
    const raise = Math.max(0, Math.min(1, (s * PROBE_OUT.rz - 0.3) / 2.1)); // out and up, overhead at about 2.4
    const reach = Math.max(0, Math.min(1, (-PROBE_OUT.rx - 0.3) / 1.3)); // forward
    const lift = Math.max(raise, 0.6 * reach);
    p.rz += s * (0.03 + 0.25 * lift);
    p.ry -= s * 0.12 * reach;
    return;
  }
  torsoTurn(r, d, m);
  const share = d.fam === F_NECK ? 0.4 : (d.neck ? 0.6 : 1);
  p.ry -= share * 0.45 * ARG[ARG_TORSO_RY];
  p.rz -= share * 0.6 * ARG[ARG_TORSO_RZ];
}

/** Families the humanoid routines move (a head only on a rig with limbs). */
const isHumanoid = (d) => (d.fam === F_HEAD ? d.limbs : (d.fam >= F_HIPS && d.fam <= F_FOOT && d.fam !== F_JAW) || d.fam === F_ANTENNA);

/** The everyday motion of bone `d` (no section) into `o`. */
function baseMove(d, m, o, p, sc, index) {
  const { sin, cos, abs, min } = Math;
  const { phase: ph, bass, mid, level, kick, snare, bounce } = m;
  const s = d.sgn;
  if (isHumanoid(d)) {
    const pool = m.pool;
    const length = pool.length;
    // Stride of 3 is coprime to both pool sizes (16 and 8), so up to 8 dancers never collide.
    const spread = ARG[ARG_ROUTINE_OFFSET] + d.performer * 3;
    const active = ((m.routine + spread) % length + length) % length;
    const routine = pool[active];
    const next = pool[(active + 1) % length];
    const fade = ARG[ARG_FADE];
    humanoidRoutine(routine, d, m, o);
    if (fade > 0) {
      humanoidRoutine(next, d, m, zeroOffset(p));
      ARG[ARG_W] = fade;
      lerpOffset(o, p);
    }
    // Keep the newer steps and the offset performers visible under section
    // poses: a breakdown calms them less, and a build or drop mostly
    // accents their own steps rather than trading them for the generic pose.
    const newer = (routine >= 4 ? 1 - fade : 0) + (next >= 4 ? fade : 0);
    const own = active === m.routine ? 1 : 0.7;
    ARG[ARG_SECTION] = Math.min(own, 1 - 0.4 * newer);
    ARG[ARG_ACCENT] = Math.min(own, 1 - 0.6 * newer);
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
    case F_EYE: // both eyes look together: a held glance every two beats, round a slow scan, flicking on the snare and hats
      o.ry = 0.3 * m.snapA + 0.1 * sin(ph * 0.125) + 0.05 * m.hat * m.g1;
      o.rx = 0.12 * m.snapB - 0.06 * snare + 0.03 * m.gh;
      break;
    case F_EYELID: { // open, a quick blink every 8 beats, narrowing on the kick and the bass (a lower lid closes upward)
      const close = 0.8 * m.blink + 0.16 * kick + 0.07 * bass;
      o.rx = (d.lower ? -0.5 : 1) * close;
      o.rz = s * 0.04 * m.gh;
      break;
    }
    case F_BROW: { // raised on the snare, the highs and the backbeat, knitted on the kick
      const raise = 0.45 * snare + 0.25 * m.high + 0.35 * m.drop1 + 0.1 * (0.5 + 0.5 * sin(ph * 0.25));
      const knit = kick * (0.4 + 0.6 * bounce);
      o.ty = 0.03 * raise - 0.02 * knit;
      o.rz = s * (0.22 * raise - 0.28 * knit);
      o.rx = 0.1 * knit - 0.06 * raise;
      break;
    }
    case F_EAR: // a perk on the beat, a flick on the hats, flared by the bass, left and right in turn
      o.rx = 0.16 * bounce + 0.06 * m.hat * sin(ph * 2) - 0.05;
      o.rz = s * (0.08 + 0.16 * bass + 0.08 * kick) * (0.65 + 0.35 * sin(ph + d.alt));
      o.ry = s * 0.06 * m.c1;
      break;
    case F_TONGUE: { // a wave down the tongue, curling and licking further on kicks and the mids
      const wave = ph - d.link * 0.8;
      o.rx = (0.18 + 0.2 * kick + 0.18 * mid) * sin(wave) + 0.12 * kick;
      o.ry = lively * (0.16 + 0.12 * mid) * sin(ph * 0.5 - d.link * 0.9);
      o.rz = lively * 0.1 * sin(ph * 0.5 - d.link * 0.9 + 1);
      if (d.link <= 1) o.tz = 0.02 * kick + 0.01 * mid;
      break;
    }
    case F_SPINNER: // gears, discs, propellers: about Z, counter-turning, lurching on the kick
      o.rz = d.dir * (sc.spin[index] + 0.2 * kick);
      o.spin = true;
      break;
    case F_WHEEL: // rolling forward about X
      o.rx = sc.spin[index] + 0.2 * kick;
      o.spin = true;
      break;
    case F_ROTOR: // blades, halos, carousels: about Y
      o.ry = d.dir * (sc.spin[index] + 0.2 * kick);
      o.spin = true;
      break;
    case F_FLOATER: { // levitating: a bob on the bass, staggered part to part, a slow tilt and a mystic turn
      const at = d.n * 1.1;
      o.ty = lively * (0.03 + 0.03 * bass) * sin(ph * 0.5 + at) + 0.02 * kick;
      o.rx = 0.1 * sin(ph * 0.25 + at);
      o.rz = 0.1 * cos(ph * 0.25 + at * 0.7);
      o.ry = 0.45 * sin(ph * 0.0625 + at);
      break;
    }
    case F_SPEAKER: // the cone pumps out toward the viewer on the bass, the kick and the thump
      o.tz = 0.03 * bass + 0.05 * kick + 0.03 * m.thump + 0.012 * bounce;
      break;
    case F_FLOW: { // a wave rolling out along each strand, fluttering with the highs
      const along = d.linkOffset - d.link * 0.7;
      o.rx = lively * (0.16 + 0.1 * level + 0.08 * kick) * sin(ph * 0.5 + along) + (0.04 + 0.1 * m.high) * sin(ph * 2 + along * 1.6);
      o.rz = lively * (0.12 + 0.08 * mid) * sin(ph * 0.25 + along * 0.85 + 1) + 0.05 * m.high * cos(ph * 2 + along * 1.4);
      break;
    }
    case F_CLAW: { // snapping shut on kicks and snares, opening between
      const pinch = min(1, 0.7 * kick + 0.5 * snare + 0.3 * bounce);
      o.ry = s * (0.3 - 0.55 * pinch);
      o.rz = s * 0.12 * sin(ph * 0.5 + d.alt);
      o.rx = 0.1 * m.g1;
      break;
    }
    case F_CRAWLER: { // alternate legs step together (a tripod gait), each set once every two beats
      const odd = (d.n + (s < 0 ? 1 : 0)) % 2;
      const lift = odd ? m.drop1 : m.lift1;
      const sweep = odd ? m.c1 : -m.c1; // back to front while lifted
      o.rz = s * (0.1 + 0.32 * lift - 0.05 * bounce);
      o.rx = -0.22 * lift;
      o.ry = -s * 0.28 * sweep;
      break;
    }
    default:
      break;
  }
}

/** Build-up: arms climb overhead with rising tension, the chest leans back,
 *  forearms and antennae tremble; wings tuck in. `o` the everyday motion.
 *  Only ARG[ARG_ACCENT] of it is that generic pose: the rest is the routine
 *  itself, tightening, its arms rising and its chest lifting with the build. */
function buildPose(d, m, o, p) {
  const { sin, cos } = Math;
  const { phase: ph, bounce } = m;
  const u = m.buildAmount;
  const s = d.sgn;
  const tremble = sin(ph * 8 + d.alt) * u;
  copyScaled(p, o, 1);
  switch (d.fam) {
    case F_UPPER_ARM: p.rz = s * (1.2 + 1.1 * u); p.rx = 0.15 + 0.06 * tremble; break;
    case F_FOREARM: p.rx = -0.25 + 0.1 * tremble; p.rz = s * 0.1; break;
    case F_SHOULDER: p.rz = s * (0.04 + 0.14 * u); break;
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
    case F_EYE: { // drawn to the center, a held tension trembling in them
      const shiver = sin(ph * 8) * u;
      p.ry = o.ry * (1 - 0.8 * u) + 0.025 * shiver; p.rx = o.rx * (1 - 0.8 * u) - 0.04 * u + 0.015 * shiver;
      break;
    }
    case F_EYELID: p.rx = (d.lower ? -0.5 : 1) * (0.8 * m.blink - 0.22 * u); p.rz = 0; break; // wide open in surprise
    case F_BROW: p.ty = 0.03 + 0.02 * u; p.rz = s * (0.2 + 0.12 * u + 0.03 * tremble); p.rx = -0.08 * u; break; // arched high
    case F_EAR: p.rx = -0.25 * u + 0.04 * tremble; p.rz = s * (0.22 + 0.18 * u); p.ry = 0; break; // pricked up
    case F_TONGUE: p.rx = 0.3 * u + 0.08 * tremble; p.ry = o.ry * 0.5; p.rz = o.rz * 0.5; p.tz = 0; break; // curled back, quivering
    case F_FLOATER: p.ty = 0.06 + 0.08 * u + 0.01 * tremble; p.rx = o.rx * 0.5; p.rz = o.rz * 0.5; break; // rising
    case F_SPEAKER: p.tz = (0.02 + 0.03 * u) * (0.5 + 0.5 * cos(ph * 4)); break; // quicker, tighter pumps
    case F_FLOW: p.rx = o.rx * 0.7 + 0.08 * u * sin(ph * 4 + d.linkOffset - d.link); break; // a rising flutter
    case F_CLAW: p.ry = s * (0.6 + 0.2 * u + 0.04 * tremble); break; // opening wide
    case F_CRAWLER: p.rz = s * (-0.15 * u + 0.04 * tremble); p.rx = 0.1 * u; p.ry = o.ry * 0.5; break; // crouching
    default: break;
  }
  const g = ARG[ARG_ACCENT];
  if (g < 1) {
    const keep = 1 - g;
    const tight = keep * (1 - 0.15 * u);
    p.rx = g * p.rx + tight * o.rx; p.ry = g * p.ry + tight * o.ry; p.rz = g * p.rz + tight * o.rz;
    p.tx = g * p.tx + tight * o.tx; p.ty = g * p.ty + tight * o.ty; p.tz = g * p.tz + tight * o.tz;
    switch (d.fam) {
      case F_CHEST: p.rx -= keep * 0.1 * u; break;
      case F_HEAD: p.rx -= keep * 0.08 * u; break;
      case F_SHOULDER: p.rz += keep * s * 0.08 * u; break;
      case F_UPPER_ARM: p.rz += keep * s * 0.45 * u; break;
      case F_FOREARM: p.rx -= keep * 0.05 * (1 + tremble); break;
      default: break;
    }
  }
  return p;
}

/** Drop: explosive full-body bounce, wide overhead double fist pumps and a
 *  headbang on every kick; wings blast open and the jaw roars. Only
 *  ARG[ARG_ACCENT] of it is that generic pose: the rest is the routine
 *  itself, bigger, punctuated by a sink on the beat, a lift between and a
 *  punch of the chest, head and arms on the kick. */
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
    case F_SHOULDER: p.rz = s * (0.12 + 0.1 * onBeat); p.ry = 0; p.rx = 0; break;
    case F_UPPER_ARM: p.rz = s * (1.95 + 0.5 * onBeat + 0.15 * kick); p.rx = 0.25; p.ry = 0; break;
    case F_FOREARM: p.rx = -(0.8 * (1 - onBeat) + 0.1); p.rz = s * 0.4 * (1 - onBeat); p.ry = 0; break;
    case F_THIGH: p.rx = -(0.45 * bounce + 0.2 * step); break;
    case F_SHIN: p.rx = 0.9 * bounce + 0.3 * step; break;
    case F_FOOT: p.rx = -(0.4 * bounce + 0.1 * step); break; // soles flat under the squat
    case F_ANTENNA: p.rx = 0.5 * bounce + 0.3 * kick; p.rz = s * 0.3 * sin(ph); break;
    case F_JAW: p.rx = 0.8 + 0.15 * kick; break;
    case F_WING_INNER: p.rz = s * (0.55 + 0.25 * onBeat + 0.1 * kick); p.ry = s * 0.3; break; // spread up and wide
    case F_WING_OUTER: p.rz = s * (0.05 + 0.15 * bounce); p.ry = s * 0.15; break;
    case F_RING: case F_SPINNER: case F_WHEEL: case F_ROTOR: copyScaled(p, o, 1); break; // faster (ARG_SURGE), never a jump
    case F_EYE: p.ry = 0.08 * m.snapA; p.rx = 0.06 * kick - 0.04; break; // an intense stare ahead, pulsing on the kick
    case F_EYELID: p.rx = (d.lower ? -0.5 : 1) * (0.8 * m.blink - 0.2 + 0.12 * kick); p.rz = 0; break; // wide open
    case F_BROW: p.ty = -0.015 - 0.01 * kick * bounce; p.rz = -s * (0.18 + 0.14 * kick * bounce); p.rx = 0.1 + 0.08 * bounce; break; // knitted hard, on the beat
    case F_EAR: p.rx = 0.3 * bounce + 0.15 * kick - 0.1; p.rz = s * (0.3 + 0.2 * onBeat); break; // pumping
    case F_TONGUE: p.rx = (0.4 + 0.3 * kick) * sin(ph - d.link * 0.8) + 0.15; if (d.link <= 1) p.tz = 0.04 + 0.03 * kick; break; // licking out
    case F_FLOATER: p.ty = 0.05 * bounce + 0.04 * kick + 0.03; break; // a pulse on every beat
    case F_SPEAKER: p.tz = 0.08 * bounce + 0.08 * kick + 0.04 * m.bass; break; // slamming
    case F_FLOW: { // whipping, fluttering fast
      const along = d.linkOffset - d.link * 0.8;
      p.rx = (0.3 + 0.15 * kick) * sin(ph + along) + 0.12 * m.high * sin(ph * 2 + along * 1.6);
      p.rz = 0.18 * sin(ph * 0.5 + along + 1);
      break;
    }
    case F_CLAW: p.ry = s * (0.4 - 0.9 * bounce - 0.2 * kick); break; // a snap on every beat
    case F_CRAWLER: p.rz = o.rz * 1.4 - s * 0.15 * kick; break; // stomping
    default: break;
  }
  const g = ARG[ARG_ACCENT];
  if (g < 1) {
    const keep = 1 - g;
    const big = keep * 1.2;
    p.rx = g * p.rx + big * o.rx; p.ry = g * p.ry + big * o.ry; p.rz = g * p.rz + big * o.rz;
    p.tx = g * p.tx + big * o.tx; p.ty = g * p.ty + big * o.ty; p.tz = g * p.tz + big * o.tz;
    switch (d.fam) {
      case F_HIPS: p.ty += keep * (0.07 * air - 0.06 * bounce - 0.03 * kick); break;
      case F_SPINE: p.rx += keep * 0.06 * bounce; break;
      case F_CHEST: p.rx += keep * (0.06 * bounce + 0.04 * kick); break;
      case F_NECK: p.rx += keep * 0.05 * bounce; break;
      case F_HEAD: p.rx += keep * (0.14 * bounce + 0.1 * kick); break;
      case F_SHOULDER: p.rz += keep * s * 0.1 * onBeat; break;
      case F_UPPER_ARM: p.rz += keep * s * 0.2 * onBeat; break;
      case F_SHIN: p.rx += keep * 0.12 * bounce; break;
      default: break;
    }
  }
  return p;
}

/** Breakdown: a relaxed, smaller groove, slow breathing and a gentle nod. */
function breakdownPose(d, m, o, p) {
  const { sin, max } = Math;
  const { phase: ph, bounce, mid } = m;
  const s = d.sgn;
  const step = max(0, sin(ph + d.alt));
  // The slow torso sway below, which the neck and head take back (as chainAssist does).
  const yaw = 0.1 * sin(ph * 0.25) + 0.06 * sin(ph * 0.25 + 0.4) + 0.04 * sin(ph * 0.25 + 0.8);
  copyScaled(p, o, 0.4);
  switch (d.fam) {
    case F_HIPS: p.tx = 0; p.ty = -0.02 * bounce; p.ry = 0.1 * sin(ph * 0.25); p.rz = 0.04 * sin(ph * 0.25); p.rx = 0; break;
    case F_SPINE: p.rx = 0.025 * sin(ph * 0.25); p.ry = 0.06 * sin(ph * 0.25 + 0.4); p.rz = 0; break;
    case F_CHEST: p.rx = 0.04 * sin(ph * 0.25); p.ry = 0.04 * sin(ph * 0.25 + 0.8); p.rz = 0; break; // slow breathing
    case F_NECK: p.rx = 0.04 * bounce; p.ry = -0.18 * yaw; p.rz = 0; break;
    case F_HEAD: // a gentle nod
      if (d.limbs) { p.rx = 0.07 * bounce - 0.02 * sin(ph * 0.25); p.ry = 0.08 * sin(ph * 0.125) - (d.neck ? 0.27 : 0.45) * yaw; p.rz = 0; }
      break;
    case F_SHOULDER: p.rz = s * 0.03; p.ry = 0; p.rx = 0; break;
    case F_UPPER_ARM: p.rz = s * (0.25 + 0.08 * sin(ph * 0.25)); p.rx = -0.12 - 0.1 * sin(ph * 0.5 + d.alt); p.ry = 0; break;
    case F_FOREARM: p.rx = -0.35 - 0.1 * sin(ph * 0.5 + d.alt); p.rz = 0; p.ry = 0; break;
    case F_HAND: p.rx = -0.1 - 0.05 * sin(ph * 0.5 + d.alt - 0.6); p.rz = s * 0.06; p.ry = 0; break;
    case F_THIGH: p.rx = -0.06 * step; break;
    case F_SHIN: p.rx = 0.1 * step; break;
    case F_ANTENNA: p.rx = 0.08 * sin(ph * 0.5); p.rz = s * 0.05; break;
    case F_JAW: p.rx = 0.15 * mid + 0.1 * bounce; break;
    case F_WING_INNER: p.rz = s * (0.1 + 0.3 * sin(ph * 0.5)); p.ry = s * 0.1 * sin(ph * 0.5 - 0.4); break;
    case F_WING_OUTER: p.rz = s * 0.2 * sin(ph * 0.5 - 0.9); p.ry = 0; break;
    case F_RING: case F_SPINNER: case F_WHEEL: case F_ROTOR: copyScaled(p, o, 1); break; // slower (ARG_SURGE), never a jump
    case F_EYE: p.ry = 0.3 * sin(ph * 0.125); p.rx = 0.08 * sin(ph * 0.0625 + 1); break; // a slow, dreamy look round
    case F_EYELID: p.rx = (d.lower ? -0.5 : 1) * (0.25 + 0.6 * m.blink); p.rz = 0; break; // heavy-lidded
    case F_BROW: p.ty = 0.008 * sin(ph * 0.25); p.rz = s * 0.05 * sin(ph * 0.25); p.rx = 0; break;
    case F_EAR: p.rx = 0.06 * sin(ph * 0.25); p.rz = s * (0.05 + 0.04 * sin(ph * 0.5)); p.ry = 0; break;
    case F_TONGUE: p.rx = 0.1 * sin(ph * 0.25 - d.link) + 0.05 * mid; p.ry = 0.08 * sin(ph * 0.125 - d.link); p.rz = 0; p.tz = 0; break;
    case F_FLOATER: p.ty = 0.03 * sin(ph * 0.25 + d.n * 1.1); p.rx = o.rx; p.rz = o.rz; p.ry = o.ry; break; // drifting
    case F_SPEAKER: p.tz = 0.025 * m.bass + 0.015 * bounce; break; // a soft pulse
    case F_FLOW: { // drifting softly
      const along = d.linkOffset - d.link * 0.6;
      p.rx = 0.1 * sin(ph * 0.25 + along); p.rz = 0.08 * sin(ph * 0.125 + along);
      break;
    }
    default: break;
  }
  return p;
}

/* Each bone family's range of live turn (radians, the bone's own frame):
   x least and most, then the most either way about y and about z. Wide
   enough for overhead pumps, high kicks and a headbang at Wild, narrow
   enough that the spine, chest, neck and head never fold like a rag doll. */
const T = MODEL3D_RIG_MAX_TURN;
const JOINT_LIMITS = new Float64Array([
  -T, T, T, T, // none
  -0.45, 0.45, 0.8, 0.45, // hips
  -0.4, 0.45, 0.55, 0.45, // spine
  -0.4, 0.4, 0.6, 0.4, // chest
  -0.4, 0.4, 0.5, 0.35, // neck
  -0.55, 0.65, 0.75, 0.4, // head
  -T, 1.1, T, T, // jaw: wide, never unhinged
  -0.35, 0.35, 0.35, 0.45, // shoulder
  -2.2, 1.1, 1.2, T, // upper arm
  FOREARM_MIN_X, FOREARM_MAX_X, 1, FOREARM_MAX_Z, // forearm: crisp, never folding back into the head
  -0.8, 0.8, 0.5, 0.7, // hand
  -2, 0.9, 0.8, 1.6, // thigh
  SHIN_MIN_X, SHIN_MAX_X, 0.5, 0.5, // shin: straight on a kick, never bent backward
  -0.75, 0.9, 0.55, 0.45, // foot
  -T, T, WING_MAX_Y, T, // inner wing: tucks without reaching into the skull
  -T, T, WING_MAX_Y, T, // outer wing
  -T, T, T, T, // tail
  -T, T, T, T, // fin
  -T, T, T, T, // antenna
  -T, T, T, T, // ring
  -T, T, T, T, // petal
  -T, T, T, T, // piston
  -0.45, 0.45, 0.55, 0.25, // eye: never rolling back into the skull
  -0.65, 0.85, 0.15, 0.25, // eyelid: an upper lid closes at +x, a lower one at -x
  -0.35, 0.35, 0.25, 0.45, // brow
  -0.6, 0.6, 0.5, 0.7, // ear or horn
  -0.9, 0.9, 0.7, 0.5, // tongue
  -0.5, 0.5, 0.5, T, // spinner (about z, in full turns)
  -T, T, 0.3, 0.3, // wheel (about x, in full turns)
  -0.3, 0.3, T, 0.3, // rotor (about y, in full turns)
  -0.6, 0.6, T, 0.6, // floater
  -0.3, 0.3, 0.3, 0.3, // speaker
  -1.2, 1.2, 0.8, 1, // flow: hair, capes, flames
  -0.7, 0.7, 0.9, 0.9, // claw
  -0.8, 0.8, 0.7, 0.9, // crawler leg
]);
if (JOINT_LIMITS.length !== FAMILY_COUNT * 4 || FAMILIES.length !== FAMILY_COUNT - 1 || F_CRAWLER !== FAMILY_COUNT - 1) throw new Error('model3d-rig: a bone family without joint limits');

/**
 * The live offset of bone `d` into `o` ({ rx, ry, rz, tx, ty, tz, spin }):
 * Euler turns (radians, in the bone's own frame) and a shift (model radii,
 * in the parent's frame), `p` a scratch offset. `m` holds the music: bass,
 * mid, high, level, kick, snare, hat, thump, phase (beats * PI), the
 * routine pool and phrase, the sections' weights (build, drop, calm) and amp.
 *
 * Every sway is on the beat phase (sin(k * phase): a period of 2 / k
 * beats, k a multiple of 1/16 so the phase's 4608-beat wrap never jumps),
 * so a 174 BPM track moves at 174 BPM; with no beat count the phase runs
 * on time and the tempo factor (evaluateRig), so idle motion goes on. Only
 * the spinning parts' turn (rings, gears, wheels, rotors) runs on time.
 */
function liveOffset(d, m, o, p, sc, index) {
  zeroOffset(o);
  if (d.fam === F_NONE) return o;
  ARG[ARG_SECTION] = 1;
  ARG[ARG_ACCENT] = 1;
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
    ARG[ARG_W] = m.calm * ARG[ARG_SECTION];
    lerpOffset(o, p);
  }
  // Scaled by the energy and held within the family's limits (NaN: 0), inline;
  // a spinning part's turn axis wraps instead (a full turn, never scaled).
  const a = m.amp;
  const at = d.fam * 4;
  const axis = o.spin ? d.spinAxis : -1;
  let v = 0;
  if (axis === 2) {
    v = o.rz % TAU;
    o.rz = v === v ? v : 0;
  } else {
    v = o.rz * a;
    o.rz = v === v ? Math.max(-JOINT_LIMITS[at + 3], Math.min(JOINT_LIMITS[at + 3], v)) : 0;
  }
  if (!o.spin) {
    v = o.rx * a;
    o.rx = v === v ? Math.max(JOINT_LIMITS[at], Math.min(JOINT_LIMITS[at + 1], v)) : 0;
    v = o.ry * a;
    o.ry = v === v ? Math.max(-JOINT_LIMITS[at + 2], Math.min(JOINT_LIMITS[at + 2], v)) : 0;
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

/* ---- Standing on the floor ---- */

/** How far the floor pass may move a performer (model radii) and how high a
 *  Jumpstyle hop or a drop's jump leaves the floor. */
const GROUND_MAX_SHIFT = 0.35;
const AIR_MAX = 0.14;
const JUMPSTYLE = 5; // MODEL3D_RIG_ROUTINES index

/**
 * What the floor pass needs of a rig, worked out once: each performer's
 * contact points (its feet, or with no feet the ends of its shins, as a
 * point in that bone's own frame), the rest height of the lowest one, and
 * which performer every bone moves with (-1: none, such as a shared root).
 */
function groundSetup(rig, descriptors) {
  const count = rig.bones.length;
  const rest = new Float64Array(count * 16);
  const local = new Float64Array(16);
  const temp = new Float64Array(16);
  for (let i = 0; i < count; i += 1) {
    const bone = rig.bones[i];
    mat4FromTrs(local, bone.t, bone.r, bone.s);
    if (bone.pre) {
      mat4MulAt(temp, 0, bone.pre, 0, local, 0);
      local.set(temp);
    }
    if (bone.parent >= 0 && bone.parent < i) mat4MulAt(rest, i * 16, rest, bone.parent * 16, local, 0);
    else rest.set(local, i * 16);
  }
  let performers = 0;
  const prefixed = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    const d = descriptors[i];
    if (PERFORMER_PREFIX.test(rigBoneKey(rig.bones[i]?.key || rig.bones[i]?.name))) prefixed[i] = 1;
    if (d.fam !== F_NONE || prefixed[i]) performers = Math.max(performers, d.performer + 1);
  }
  const starts = [0];
  const bones = [];
  const points = [];
  const floors = [];
  for (let p = 0; p < performers; p += 1) {
    let fam = F_FOOT;
    if (!descriptors.some((d) => d.performer === p && d.fam === F_FOOT)) fam = F_SHIN;
    let floor = Infinity;
    descriptors.forEach((d, i) => {
      if (d.performer !== p || d.fam !== fam || !d.limbs) return;
      const w = rest.subarray(i * 16, i * 16 + 16);
      let point = [0, 0, 0];
      if (fam === F_SHIN) {
        // The ankle, a thigh's length on from the knee, in the shin's own frame.
        const parent = rig.bones[i].parent;
        if (!(parent >= 0) || descriptors[parent].fam !== F_THIGH) return;
        const h = rest.subarray(parent * 16, parent * 16 + 16);
        point = solve3(w, [w[12] - h[12], w[13] - h[13], w[14] - h[14]]);
        if (!point) return;
      }
      const y = w[1] * point[0] + w[5] * point[1] + w[9] * point[2] + w[13];
      if (!Number.isFinite(y) || !Number.isFinite(point[0]) || !Number.isFinite(point[1]) || !Number.isFinite(point[2])) return;
      bones.push(i);
      points.push(...point);
      floor = Math.min(floor, y);
    });
    floors.push(Number.isFinite(floor) ? floor : 0);
    starts.push(bones.length);
  }
  const grounded = (p) => p >= 0 && p < performers && starts[p + 1] > starts[p];
  const owner = new Int16Array(count).fill(-1);
  const of = new Int8Array(count).fill(-1);
  const solo = performers <= 1;
  for (let i = 0; i < count; i += 1) {
    const d = descriptors[i];
    const parent = rig.bones[i].parent;
    let p = -1;
    if (solo) p = 0;
    else if (prefixed[i]) p = d.performer;
    else if (parent >= 0 && parent < i && owner[parent] >= 0) p = owner[parent];
    else if (d.fam !== F_NONE) p = d.performer;
    owner[i] = p;
    of[i] = grounded(p) ? p : -1;
  }
  return {
    groundOf: of,
    groundStart: Int16Array.from(starts),
    groundBones: Int16Array.from(bones),
    groundPoint: Float64Array.from(points),
    restFloorY: Float64Array.from(floors),
    performerShift: new Float64Array(performers),
  };
}

/** x with m's 3x3 part times x equal to v (null: m is singular). */
function solve3(m, v) {
  const a = m[0]; const b = m[4]; const c = m[8];
  const d = m[1]; const e = m[5]; const f = m[9];
  const g = m[2]; const h = m[6]; const k = m[10];
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 1e-12)) return null;
  return [
    (v[0] * (e * k - f * h) - b * (v[1] * k - f * v[2]) + c * (v[1] * h - e * v[2])) / det,
    (a * (v[1] * k - f * v[2]) - v[0] * (d * k - f * g) + c * (d * v[2] - v[1] * g)) / det,
    (a * (e * v[2] - v[1] * h) - b * (d * v[2] - v[1] * g) + v[0] * (d * h - e * g)) / det,
  ];
}

/**
 * The floor pass, after the bones are posed (sc.world) and before skinning:
 * each performer moves up or down as one, every bone by the same amount,
 * so its lowest contact point stands on its rest floor (the limbs keep
 * their lengths; a bent knee lowers the hips, a lifted leg never lifts
 * the body). Only a Jumpstyle hop or a drop's jump leaves the floor, at
 * most AIR_MAX, on the off-beat.
 */
function groundRig(sc) {
  const { world, groundOf, groundStart, groundBones, groundPoint, restFloorY, performerShift, music } = sc;
  const pool = music.pool;
  const length = pool.length;
  const fade = ARG[ARG_FADE];
  const weight = music.amp * ARG[ARG_LIVE];
  const off = 1 - music.onBeat;
  for (let p = 0; p < restFloorY.length; p += 1) {
    const from = groundStart[p];
    const to = groundStart[p + 1];
    performerShift[p] = 0;
    if (!(to > from)) continue;
    let minY = Infinity;
    for (let g = from; g < to; g += 1) {
      const at = groundBones[g] * 16;
      const k = g * 3;
      const y = world[at + 1] * groundPoint[k] + world[at + 5] * groundPoint[k + 1] + world[at + 9] * groundPoint[k + 2] + world[at + 13];
      if (y < minY) minY = y;
    }
    if (!(minY < Infinity)) continue;
    const active = ((music.routine + ARG[ARG_ROUTINE_OFFSET] + p * 3) % length + length) % length;
    let jump = 0;
    if (pool[active] === JUMPSTYLE) jump += 1 - fade;
    if (pool[(active + 1) % length] === JUMPSTYLE) jump += fade;
    let lift = jump * (0.1 + 0.03 * music.kick) * off * (1 - 0.7 * music.calm) * (1 - 0.3 * music.build) * (1 - music.drop);
    lift = (lift + 0.09 * music.drop * off * off) * weight;
    lift = Math.max(0, Math.min(AIR_MAX, lift));
    const shift = Math.max(-GROUND_MAX_SHIFT, Math.min(GROUND_MAX_SHIFT, restFloorY[p] + lift - minY));
    performerShift[p] = shift === shift ? shift : 0;
  }
  for (let i = 0; i < groundOf.length; i += 1) {
    const p = groundOf[i];
    if (p >= 0) world[i * 16 + 13] += performerShift[p];
  }
}

/* ---- Evaluation ---- */

const scratchByRig = new WeakMap();
function scratchFor(rig) {
  let entry = scratchByRig.get(rig);
  if (!entry || entry.count !== rig.bones.length) {
    const count = rig.bones.length;
    const descriptors = rig.bones.map((bone) => boneDescriptor(bone?.key || bone?.name));
    const limbs = new Set();
    const necks = new Set();
    for (const d of descriptors) {
      if (d.fam === F_UPPER_ARM || d.fam === F_FOREARM || d.fam === F_THIGH || d.fam === F_SHIN) limbs.add(d.performer);
      if (d.fam === F_NECK) necks.add(d.performer);
    }
    for (const d of descriptors) {
      d.limbs = limbs.has(d.performer);
      d.neck = necks.has(d.performer);
    }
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
        onBeat: 0, bounce: 0, pop: 0, snapA: 0, snapB: 0, sway: 0, g1: 0, c1: 0, gh: 0, ch: 0,
        liftH: 0, dropH: 0, lift1: 0, drop1: 0, blink: 0,
        pool: LIVE_ROUTINES, routine: 0, buildAmount: 0, build: 0, drop: 0, calm: 0,
      },
      raw: new Float64Array(8), // this frame's bass, mid, high, level, kick, snare, hat, thump
      env: new Float64Array(8), // and the same, smoothed (a renderer passing dt)
      envPrimed: false,
      descriptors,
      spin: new Float64Array(count), // each ring's turn (radians)
      eased: false, // the section weights below have been set once
      buildAmount: 0,
      build: 0,
      drop: 0,
      calm: 0,
      semantic: descriptors.some((d) => d.semantic),
      ...groundSetup(rig, descriptors),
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
  const wanted = typeof mode === 'string' && Object.hasOwn(MODEL3D_RIG_MODES, mode) ? mode : 'live';
  if ((wanted === 'clip' || wanted === 'blend') && !rig?.animation) return 'live';
  return wanted;
}

/** Resets a rig's eased section state (called when switching models so a
 *  cached rig starts fresh on the current section rather than a stale one). */
export function resetRigState(rig) {
  const sc = rig ? scratchByRig.get(rig) : null;
  if (!sc) return;
  sc.eased = false;
  sc.envPrimed = false;
  sc.env.fill(0);
  sc.raw.fill(0);
  sc.buildAmount = 0;
  sc.build = 0;
  sc.drop = 0;
  sc.calm = 0;
}

/** The weights of all 16 routines in table order (0..1, summing to 1).
 *  Each holds a phrase of 16 beats with a cosine crossfade at its end. */
export function rigRoutineWeights(beat, out = new Float64Array(MODEL3D_RIG_ROUTINES.length), mode = 'live') {
  ARG[ARG_BEAT] = Number.isFinite(beat) ? beat : 0;
  const chosen = ROUTINE_INDEX[mode];
  if (chosen >= 0) {
    for (let i = 0; i < MODEL3D_RIG_ROUTINES.length; i += 1) out[i] = i === chosen ? 1 : 0;
    return out;
  }
  const pool = mode === 'hardstyle' ? HARDSTYLE_ROUTINES : LIVE_ROUTINES;
  const routine = routineWeightsInto(pool);
  const fade = ARG[ARG_FADE];
  for (let i = 0; i < MODEL3D_RIG_ROUTINES.length; i += 1) out[i] = 0;
  out[pool[routine]] = 1 - fade;
  out[pool[(routine + 1) % pool.length]] = fade;
  return out;
}

/** The pool index at ARG[ARG_BEAT] (finite) and its crossfade in ARG[ARG_FADE]. */
function routineWeightsInto(pool) {
  const cycle = pool.length * MODEL3D_RIG_PHRASE_BEATS;
  const b = ((ARG[ARG_BEAT] % cycle) + cycle) % cycle;
  const routine = Math.floor(b / MODEL3D_RIG_PHRASE_BEATS) | 0;
  const within = b - routine * MODEL3D_RIG_PHRASE_BEATS;
  const fadeBeats = Math.max(0, pool === HARDSTYLE_ROUTINES ? HARDSTYLE_CROSSFADE_BEATS : MODEL3D_RIG_CROSSFADE_BEATS);
  const start = MODEL3D_RIG_PHRASE_BEATS - fadeBeats;
  ARG[ARG_FADE] = within > start ? 0.5 - 0.5 * Math.cos(Math.PI * (within - start) / fadeBeats) : 0;
  return routine;
}

/**
 * The pose of `rig` now, packed for the shader: a Float32Array of
 * MAX_MODEL3D_BONES * 12 (bone b's skin matrix rows 0, 1, 2 at b * 12),
 * reused between calls for the same rig. Unused bones are the identity.
 * Allocates nothing per call.
 *
 * options: mode ('live' | 'hardstyle' | any MODEL3D_RIG_ROUTINES id | 'clip' |
 * 'blend' | 'static'), energy ('calm' |
 * 'normal' | 'wild'), time (s), dt (s, optional: given, the sections ease in
 * and out and the rings turn by it; left out, every call is the pose of its
 * own inputs alone), audio { bass, mid, high, level }, beat { kick, snare,
 * hat, clock }, thump (0..1), tempoFactor (1 at 120 BPM), beats (the beat
 * count, optional: else from time and tempo), vigor (the music's mood and
 * rhythm, mood.js musicVigor: scales the energy's amplitude within
 * MODEL3D_RIG_VIGOR_MIN..MAX; 1 by default; Static stays still whatever it
 * is), section ('build' | 'drop' | 'breakdown' | anything else: none),
 * buildAmount (0..1: past 0.15 the arms climb, wings tuck), dropGlow (0..1:
 * past 0.15 the drop's burst), routineOffset (integer: shifts the routine
 * choice within the mode's pool, on the same phrase clock).
 */
export function evaluateRig(rig, {
  mode = 'live', energy = 'normal', time = 0, dt, audio = NOTHING, beat = NOTHING, thump = 0, tempoFactor = 1, beats, vigor = 1,
  section = '', buildAmount = 0, dropGlow = 0, routineOffset = 0,
} = NOTHING) {
  if (!rig || !Array.isArray(rig.bones) || !rig.bones.length || rig.bones.length > MAX_MODEL3D_BONES) {
    return packIdentity(NO_RIG_POSE);
  }
  const sc = scratchFor(rig);
  const { out } = sc;
  let used = effectiveRigMode(rig, mode);
  const chosen = ROUTINE_INDEX[used];
  let single = chosen >= 0;
  // A rig with none of the shared names still dances: its own clip.
  if ((used === 'live' || used === 'hardstyle' || single) && !sc.semantic && rig.animation) {
    used = 'clip';
    single = false;
  }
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
  const beatNow = ((beatCount % BEAT_WRAP) + BEAT_WRAP) % BEAT_WRAP;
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
  music.snapA = SNAP_NORM * Math.tanh(SNAP_GAIN * Math.sin(music.phase * 0.5));
  music.snapB = SNAP_NORM * Math.tanh(SNAP_GAIN * Math.cos(music.phase * 0.5));
  music.sway = Math.sin(music.phase * 0.5);
  const cosH = Math.cos(music.phase * 0.5);
  const sin1 = Math.sin(music.phase);
  const cos1 = Math.cos(music.phase);
  music.g1 = sin1 * (GROOVE_A - GROOVE_B * sin1 * sin1);
  music.c1 = cos1 * (GROOVE_A - GROOVE_B * cos1 * cos1);
  music.gh = music.sway * (GROOVE_A - GROOVE_B * music.sway * music.sway);
  music.ch = cosH * (GROOVE_A - GROOVE_B * cosH * cosH);
  // The steps and kicks: u * u * (1.5 - 0.5 * u * u) of each half of a sine,
  // leaving and landing softly (no speed at zero) and easing into the top.
  x = Math.max(0, music.sway); music.liftH = x * x * (1.5 - 0.5 * x * x);
  x = Math.max(0, -music.sway); music.dropH = x * x * (1.5 - 0.5 * x * x);
  x = Math.max(0, sin1); music.lift1 = x * x * (1.5 - 0.5 * x * x);
  x = Math.max(0, -sin1); music.drop1 = x * x * (1.5 - 0.5 * x * x);
  // The eyelids' blink: the 32nd power of the top of an 8-beat cosine, a
  // quick smooth close and open on every eighth beat, open the rest.
  x = Math.max(0, Math.cos(music.phase * 0.25)); x *= x; x *= x; x *= x; x *= x; music.blink = x * x;
  ARG[ARG_BEAT] = beatNow;
  const pool = used === 'hardstyle' ? HARDSTYLE_ROUTINES : LIVE_ROUTINES;
  music.pool = pool;
  if (single) {
    music.routine = chosen;
    ARG[ARG_FADE] = 0;
  } else {
    music.routine = routineWeightsInto(pool);
  }
  const offsetIn = Number.isInteger(routineOffset) ? routineOffset : 0;
  ARG[ARG_ROUTINE_OFFSET] = single ? offsetIn * 3 : offsetIn;
  // The song's sections: the drop outranks the build and the breakdown.
  const stepS = typeof dt === 'number' && Number.isFinite(dt) && dt >= 0 ? Math.min(dt, 1) : -1;
  // The envelopes, smoothed from frame to frame (see ENV_ATTACK_S), inline.
  const { raw, env } = sc;
  raw[0] = music.bass; raw[1] = music.mid; raw[2] = music.high; raw[3] = music.level;
  raw[4] = music.kick; raw[5] = music.snare; raw[6] = music.hat; raw[7] = music.thump;
  const primed = stepS >= 0 && sc.envPrimed;
  const rise = primed ? 1 - Math.exp(-stepS / ENV_ATTACK_S) : 1;
  const fall = primed ? 1 - Math.exp(-stepS / ENV_RELEASE_S) : 1;
  for (let i = 0; i < 8; i += 1) {
    const now = env[i];
    const target = raw[i];
    env[i] = primed ? now + (target - now) * (target > now ? rise : fall) : target;
  }
  sc.envPrimed = stepS >= 0;
  music.bass = env[0]; music.mid = env[1]; music.high = env[2]; music.level = env[3];
  music.kick = env[4]; music.snare = env[5]; music.hat = env[6]; music.thump = env[7];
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
  const liveWeight = Math.max(0, used === 'live' || used === 'hardstyle' || single ? 1 : (used === 'blend' ? BLEND_LIVE : 0)); // a float, never boxed
  const clipAmount = used === 'blend' ? 1 : amp;
  const { world, local, temp, skin, t, r, s, descriptors } = sc;
  if (anim && anim !== sc.anim) {
    sc.anim = anim;
    sc.tracks = groupTracks(rig);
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
    if (d.spinAxis >= 0) turnRing(d, sc, index);
    t[0] = bone.t[0]; t[1] = bone.t[1]; t[2] = bone.t[2];
    r[0] = bone.r[0]; r[1] = bone.r[1]; r[2] = bone.r[2]; r[3] = bone.r[3];
    s[0] = bone.s[0]; s[1] = bone.s[1]; s[2] = bone.s[2];
    // The baked clip, scaled from the rest pose by the energy, then the live motion on top.
    const boneTracks = tracksByBone ? tracksByBone[index] : null;
    if (boneTracks) applyClip(bone, boneTracks, sc);
    if (live) applyLive(d, sc, index);
    if (live && boneTracks?.length && (d.fam === F_FOREARM || d.fam === F_SHIN || d.fam === F_WING_INNER || d.fam === F_WING_OUTER)) {
      clampBlendedJoint(d.fam, bone.r, sc);
    }
    mat4FromTrs(local, t, r, s);
    if (bone.pre) {
      mat4MulAt(temp, 0, bone.pre, 0, local, 0);
      local.set(temp);
    }
    const worldAt = index * 16;
    if (bone.parent >= 0 && bone.parent < index) mat4MulAt(world, worldAt, world, bone.parent * 16, local, 0);
    else world.set(local, worldAt);
  }
  if (live) groundRig(sc);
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

/** Spinning bone `index` (a ring, gear, disc, wheel or rotor) turned on by
 *  ARG[ARG_STEP] seconds at its rate times ARG[ARG_SURGE] (no step,
 *  negative: the time alone sets the turn). */
function turnRing(d, sc, index) {
  const speed = d.rate * ARG[ARG_SURGE];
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
    ARG[ARG_RZ] = offset.spin && d.spinAxis === 2 ? offset.rz : offset.rz * weight;
    quatFromArgs(q);
    quatMultiply(q2, r, q);
    r[0] = q2[0]; r[1] = q2[1]; r[2] = q2[2]; r[3] = q2[3];
  }
  t[0] += offset.tx * weight; t[1] += offset.ty * weight; t[2] += offset.tz * weight;
}

/** Cap the composed turn relative to the joint's bind rotation. */
function clampBlendedJoint(fam, rest, sc) {
  const { r, q, q2 } = sc;
  q[0] = -rest[0]; q[1] = -rest[1]; q[2] = -rest[2]; q[3] = rest[3];
  quatMultiply(q2, q, r);
  const x = q2[0]; const y = q2[1]; const z = q2[2]; const w = q2[3];
  const sinY = 2 * (x * z + y * w);
  const ry = Math.asin(Math.max(-1, Math.min(1, sinY)));
  if ((fam === F_WING_INNER || fam === F_WING_OUTER) && Math.abs(ry) <= WING_MAX_Y) return;

  // Recover the same XYZ angles used by quatFromArgs. At gimbal lock fold Z into X.
  const locked = Math.abs(sinY) >= 1 - 1e-12;
  const rx = locked ? Math.atan2(2 * (x * w + y * z), 1 - 2 * (x * x + z * z))
    : Math.atan2(2 * (x * w - y * z), 1 - 2 * (x * x + y * y));
  const rz = locked ? 0 : Math.atan2(2 * (z * w - x * y), 1 - 2 * (y * y + z * z));
  if (fam === F_FOREARM) {
    const bend = Math.max(FOREARM_MIN_X, Math.min(FOREARM_MAX_X, rx));
    const roll = Math.max(-FOREARM_MAX_Z, Math.min(FOREARM_MAX_Z, rz));
    if (bend === rx && roll === rz) return;
    ARG[ARG_RX] = bend;
    ARG[ARG_RY] = ry;
    ARG[ARG_RZ] = roll;
  } else if (fam === F_SHIN) {
    const bend = Math.max(SHIN_MIN_X, Math.min(SHIN_MAX_X, rx));
    if (bend === rx) return;
    ARG[ARG_RX] = bend;
    ARG[ARG_RY] = ry;
    ARG[ARG_RZ] = rz;
  } else {
    ARG[ARG_RX] = rx;
    ARG[ARG_RY] = Math.max(-WING_MAX_Y, Math.min(WING_MAX_Y, ry));
    ARG[ARG_RZ] = rz;
  }
  quatFromArgs(q);
  quatMultiply(r, rest, q);
}

function groupTracks(rig) {
  const lists = rig.bones.map(() => []);
  for (const track of rig.animation?.tracks || []) if (lists[track.bone]) lists[track.bone].push(track);
  return lists;
}
