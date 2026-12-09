/**
 * 3D Overlays: the WebGL renderer, on its own transparent canvas over the
 * picture. A real perspective camera and depth test; the model spins and
 * dances on a clock run by the song's tempo (fx-clock.js fxTempoFactor),
 * its vertices morph with the sound in the vertex shader, and one of eleven
 * looks is drawn in the fragment shader under a key light that orbits the
 * model. The dances turn it on all three axes and fly it toward and away
 * from the camera (never past the near plane: nearestTz). The context is
 * made on the first draw, never before.
 *
 * draw(state, params): state is the tab's frame (time, dt, still, audio
 * { bass, mid, high, level }, beat { kick, snare, hat, clock }, zoom,
 * sources { thump } (the sub-bass thump, 0..1; else read from zoom));
 * params { style, dance, morph, opacity (0..1), bars, music, moving }
 * (size: an optional scale for tests, else MODEL3D_BASE_SCALE), scale (the
 * user's Model Scale, 0.35..1.2, default 1), placement ('center' default,
 * 'stage', 'corners', 'perimeter'), rigMode and rigEnergy (a rigged model,
 * model3d-rig.js). A dance may draw up to five copies of the model in the
 * same pass.
 *
 * Rigged models are skinned on the GPU: 32 bones as three vec4 rows each
 * (u_bones[96], within WebGL1's 128 vertex vectors), position and normal
 * skinned before the morph and the model matrix, so every look and dance
 * works on them. Multi-part models carry a color per vertex (a_color).
 */

import { fxTempoFactor } from './fx-clock.js';
import { MAX_MODEL3D_BONES, MODEL3D_BONE_FLOATS, effectiveRigMode, evaluateRig, resetRigState } from './model3d-rig.js';
import { musicVigor } from './mood.js';

export { MAX_MODEL3D_BONES };

export const MODEL3D_STYLES = Object.freeze({
  chrome: Object.freeze({ index: 0, label: 'Iridescent Chrome' }),
  wireframe: Object.freeze({ index: 1, label: 'Neon Wireframe' }),
  hologram: Object.freeze({ index: 2, label: 'Hologram' }),
  thermal: Object.freeze({ index: 3, label: 'Thermal' }),
  glass: Object.freeze({ index: 4, label: 'Liquid Glass' }),
  synthwave: Object.freeze({ index: 5, label: 'Synthwave Sunset' }),
  gold: Object.freeze({ index: 6, label: 'Molten Gold' }),
  xray: Object.freeze({ index: 7, label: 'Neon X-Ray' }),
  comic: Object.freeze({ index: 8, label: 'Comic Ink' }),
  plasma: Object.freeze({ index: 9, label: 'Cosmic Plasma' }),
  original: Object.freeze({ index: 10, label: 'Original Color' }),
});
export const MODEL3D_STYLE_ORDER = Object.freeze(Object.keys(MODEL3D_STYLES));
export const MODEL3D_DANCES = Object.freeze({
  flyby: Object.freeze({ index: 0, label: 'Zoom Fly-By' }),
  deep_zoom: Object.freeze({ index: 1, label: 'Deep Space Zoom' }),
  stage_sweep: Object.freeze({ index: 2, label: 'Across the Screen' }),
  bounce_stage: Object.freeze({ index: 3, label: 'Stage Bounce' }),
  kaleido_ring: Object.freeze({ index: 4, label: 'Kaleido Ring' }),
  vortex_tunnel: Object.freeze({ index: 5, label: 'Spiral Vortex' }),
  trio_dance: Object.freeze({ index: 6, label: 'Dancing Trio' }),
  swarm_flyby: Object.freeze({ index: 7, label: 'Squadron Fly-By' }),
  meteor_shower: Object.freeze({ index: 8, label: 'Meteor Rain' }),
  mirror_wave: Object.freeze({ index: 9, label: 'Twin Orbit' }),
  swoop: Object.freeze({ index: 10, label: 'Cinematic Swoop' }),
  groove: Object.freeze({ index: 11, label: 'Groove' }),
  orbit: Object.freeze({ index: 12, label: 'Zero-G Tumble' }),
  helix: Object.freeze({ index: 13, label: 'Helix Dive' }),
  pendulum: Object.freeze({ index: 14, label: 'Cinema Pendulum' }),
  twist: Object.freeze({ index: 15, label: 'Twist Dance' }),
  turntable: Object.freeze({ index: 16, label: 'Turntable' }),
});
export const MODEL3D_DANCE_ORDER = Object.freeze(Object.keys(MODEL3D_DANCES));
export const MODEL3D_MORPHS = Object.freeze({
  pulse: Object.freeze({ index: 0, label: 'Bass Pulse' }),
  wave: Object.freeze({ index: 1, label: 'Wave' }),
  twist: Object.freeze({ index: 2, label: 'Twist' }),
  crystal: Object.freeze({ index: 3, label: 'Crystal Spikes' }),
  morph: Object.freeze({ index: 4, label: 'Liquid Morph' }),
  clean: Object.freeze({ index: 5, label: 'Clean' }),
});
export const MODEL3D_MORPH_ORDER = Object.freeze(Object.keys(MODEL3D_MORPHS));

/** Camera: vertical field of view (degrees) and distance. */
export const MODEL3D_FOV_DEG = 42;
export const MODEL3D_CAMERA_Z = 3.4;
/** Most degrees a dance's fovBoost widens the camera by. */
export const MODEL3D_FOV_BOOST_MAX = 14;
/** The nearest the model's center comes to the camera: this many model radii
 *  (displacement included) plus MODEL3D_NEAR_MARGIN, so a close-up never
 *  reaches the near plane. */
export const MODEL3D_NEAR_RADII = 1.35;
export const MODEL3D_NEAR_MARGIN = 0.25;
/** The dances' depth travel (tz) stays inside this range: from a speck in
 *  deep space to a close-up. */
export const MODEL3D_TZ_RANGE = Object.freeze([-22, 1.55]);
/** The model's scale on a landscape window (the motions sweep its size). */
export const MODEL3D_BASE_SCALE = 0.85;
/** The user's Model Scale (fraction of MODEL3D_BASE_SCALE): its range; below
 *  MODEL3D_SCALE_PULLBACK_BELOW the nearest depth is pulled back with it.
 *  Above 1 the model rests only a little bigger (MODEL3D_CLOSEUP_REST_GROWTH
 *  at the top) and the lead copy takes brief close-up passes (closeupPass). */
export const MODEL3D_SCALE_RANGE = Object.freeze([0.35, 1.5]);
export const MODEL3D_SCALE_PULLBACK_BELOW = 0.9;
/** Close-up passes (Model Scale above 100%): one pass every
 *  MODEL3D_CLOSEUP_CYCLE radians of the tempo clock (about 23 s at 120 BPM),
 *  taking the last MODEL3D_CLOSEUP_WINDOW of it (about 4.6 s); the rest of
 *  the time the model dances at its usual depth. */
export const MODEL3D_CLOSEUP_CYCLE = 16;
export const MODEL3D_CLOSEUP_WINDOW = 0.2;
/** How much bigger the model rests at the top of the Scale range. */
export const MODEL3D_CLOSEUP_REST_GROWTH = 0.18;
/** The depth a full close-up glides to, and the hard limit no copy passes:
 *  always this far from the camera (well past the 0.1 near plane), and also
 *  bounded by the model's own scaled front extent (closeupNearestTz). */
export const MODEL3D_CLOSEUP_TZ = MODEL3D_CAMERA_Z - 0.78;
export const MODEL3D_CLOSEUP_TZ_MAX = MODEL3D_CAMERA_Z - 0.68;
/** Front extent kept clear of the near plane during a close-up pass: a solid
 *  model extends a full radius toward the lens, while a rigged humanoid's
 *  bounding radius is mostly vertical height (torso and forward limbs ~0.62). */
export const MODEL3D_CLOSEUP_SOLID_RADII = 1.02;
export const MODEL3D_CLOSEUP_SKIN_RADII = 0.62;
export const MODEL3D_CLOSEUP_NEAR_MARGIN = 0.14;
/** Pass framing, in model sizes the model is lowered (+: the face) or raised
 *  (-: the feet) at the peak, by focus: 0 face, 1 mid-section, 2 feet. */
export const MODEL3D_CLOSEUP_FRAMING = Object.freeze([0.72, 0.08, -0.78]);
/** Half-widths off center the pass sweeps the model out to (off-screen). */
export const MODEL3D_CLOSEUP_SWEEP = 1.5;
/** Most of the alpha a pass gives up when closer than the usual safe depth. */
export const MODEL3D_CLOSEUP_NEAR_FADE = 0.35;
/** Extra model radii kept from the lens for a rigged model (limbs and wings
 *  swing out past its rest radius). */
export const MODEL3D_SKIN_NEAR_EXTRA = 0.25;
/** Where the model dances: the whole picture, the lower stage, the corners
 *  or around the edge (the middle kept clear). */
export const MODEL3D_PLACEMENT_ORDER = Object.freeze(['center', 'stage', 'corners', 'perimeter']);
/** Seconds for the spin rate to follow a new tempo (about 63%). */
const TEMPO_EASE_S = 0.6;
const MAX_DT = 0.1;
/** Radians a second at 120 BPM. */
const SPIN_RATE = 0.7;

const VERTEX = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
attribute vec3 a_pos;
attribute vec3 a_nrm;
attribute vec2 a_uv;
attribute vec3 a_bary;
attribute vec3 a_color;
attribute vec4 a_joints;
attribute vec4 a_weights;
uniform mat4 u_proj;
uniform mat4 u_view;
uniform mat4 u_model;
uniform float u_morph;
uniform float u_morph_scale;
uniform vec4 u_audio;
uniform vec4 u_beat;
uniform float u_thump;
uniform float u_phase;
uniform float u_trip;
uniform float u_time;
uniform float u_skinned;
uniform vec4 u_bones[96];
varying vec3 v_nrm;
varying vec3 v_wpos;
varying vec2 v_uv;
varying vec3 v_bary;
varying vec3 v_opos;
varying vec3 v_color;

// Bone b's skin matrix (three rows) applied to v (w 1: a point, 0: a direction).
vec3 skinVec4(vec4 v, int b) {
  return vec3(dot(u_bones[b * 3], v), dot(u_bones[b * 3 + 1], v), dot(u_bones[b * 3 + 2], v));
}
int boneIndex(float j) {
  return int(clamp(floor(j + 0.5), 0.0, 31.0));
}

vec3 displaced(vec3 p) {
  // Vertices at the same position move together across hard normal seams.
  vec3 direction = p / max(length(p), 0.0001);
  float bass = clamp(u_audio.x, 0.0, 1.0);
  float mid = clamp(u_audio.y, 0.0, 1.0);
  float high = clamp(u_audio.z, 0.0, 1.0);
  float level = clamp(u_audio.w, 0.0, 1.0);
  float kick = clamp(u_beat.x, 0.0, 1.0);
  float snare = clamp(u_beat.y, 0.0, 1.0);
  float thump = clamp(u_thump, 0.0, 1.0);
  vec3 q = p;
  if (u_morph < 0.5) {
    float ripple = 0.6 + 0.4 * sin(dot(p, vec3(3.1, 2.3, 1.7)) + u_phase * 1.5708);
    q = p + direction * (0.07 * bass + 0.09 * kick + 0.05 * thump) * ripple;
  } else if (u_morph < 1.5) {
    float w = sin(p.y * 6.0 + u_time * 2.2 + u_phase * 0.7) * cos(p.x * 4.0 - u_time * 1.3);
    q = p + direction * w * (0.025 + 0.07 * mid + 0.04 * kick);
  } else if (u_morph < 2.5) {
    float a = p.y * (0.5 * mid + 0.35 * bass + 0.15) * sin(u_phase * 0.7854) * 1.6;
    float c = cos(a);
    float s = sin(a);
    q = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  } else if (u_morph < 3.5) {
    float cell = fract(dot(floor(p * 5.0), vec3(0.137, 0.271, 0.419)) + floor(u_phase) * 0.31);
    q = p + direction * step(0.55, cell) * (0.04 + 0.12 * high + 0.06 * snare);
  } else if (u_morph < 4.5) {
    float len = max(length(p), 0.0001);
    vec3 orb = p / len * (0.82 + 0.06 * sin(u_time * 1.7 + p.y * 5.0));
    float t = (0.2 + 0.35 * level) * (0.5 + 0.5 * sin(u_trip * 6.2832 + u_phase * 0.3927));
    q = mix(p, orb, clamp(t, 0.0, 0.65)) + direction * 0.05 * kick;
  }
  // A dancing skinned model keeps its limbs solid: no morph (u_morph_scale 0).
  vec3 d = (q - p) * u_morph_scale;
  float dl = length(d);
  if (dl > 0.3) d *= 0.3 / dl;
  return p + d;
}

void main() {
  vec3 rest = a_pos;
  vec3 n = a_nrm;
  if (u_skinned > 0.5) {
    // Linear blend skinning, before the morph and the model matrix.
    vec4 w = max(a_weights, vec4(0.0));
    float total = w.x + w.y + w.z + w.w;
    if (total > 0.0001) {
      w /= total;
      vec4 p4 = vec4(a_pos, 1.0);
      vec4 n4 = vec4(a_nrm, 0.0);
      int b0 = boneIndex(a_joints.x);
      int b1 = boneIndex(a_joints.y);
      int b2 = boneIndex(a_joints.z);
      int b3 = boneIndex(a_joints.w);
      rest = w.x * skinVec4(p4, b0) + w.y * skinVec4(p4, b1) + w.z * skinVec4(p4, b2) + w.w * skinVec4(p4, b3);
      n = w.x * skinVec4(n4, b0) + w.y * skinVec4(n4, b1) + w.z * skinVec4(n4, b2) + w.w * skinVec4(n4, b3);
    }
  }
  float nl = length(n);
  n = nl > 0.0001 ? n / nl : vec3(0.0, 0.0, 1.0);
  vec3 p = displaced(rest);
  vec3 nrm = n;
  if (u_morph < 4.5) {
    vec3 helper = abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t1 = normalize(cross(n, helper));
    vec3 t2 = cross(n, t1);
    float e = 0.02;
    vec3 p1 = displaced(rest + t1 * e);
    vec3 p2 = displaced(rest + t2 * e);
    vec3 c = cross(p1 - p, p2 - p);
    float cl = length(c);
    if (cl > 0.0000001) {
      c /= cl;
      nrm = dot(c, n) < 0.0 ? -c : c;
    }
  }
  vec4 world = u_model * vec4(p, 1.0);
  v_wpos = world.xyz;
  vec3 axisX = u_model[0].xyz;
  vec3 axisY = u_model[1].xyz;
  vec3 axisZ = u_model[2].xyz;
  v_nrm = mat3(axisX, axisY, axisZ) * (nrm / vec3(dot(axisX, axisX), dot(axisY, axisY), dot(axisZ, axisZ)));
  v_uv = a_uv;
  v_bary = a_bary;
  v_opos = a_pos;
  v_color = a_color;
  gl_Position = u_proj * u_view * world;
}
`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform float u_style;
uniform float u_time;
uniform vec4 u_audio;
uniform vec4 u_beat;
uniform float u_hue;
uniform float u_alpha;
uniform vec3 u_base_color;
uniform float u_has_tex;
uniform float u_art;
uniform float u_plain;
uniform sampler2D u_tex;
uniform vec3 u_cam;
varying vec3 v_nrm;
varying vec3 v_wpos;
varying vec2 v_uv;
varying vec3 v_bary;
varying vec3 v_opos;
varying vec3 v_color;

vec3 palette(float t) {
  return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}

void main() {
  vec3 n = v_nrm / max(length(v_nrm), 0.0001);
  vec3 viewDir = u_cam - v_wpos;
  vec3 v = viewDir / max(length(viewDir), 0.0001);
  if (dot(n, v) < 0.0) n = -n;
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  // The key light orbits the model (25 s a turn, a whole number of turns in
  // u_time's 1000 s wrap), so highlights sweep across the surface.
  float orbit = fract(u_time / 25.0) * 6.2831853;
  vec3 key = normalize(vec3(0.8 * sin(orbit), 0.7 + 0.25 * sin(orbit * 2.0), 0.45 + 0.4 * cos(orbit)));
  vec3 rimA = normalize(vec3(-0.8, 0.3, -0.4));
  vec3 rimB = normalize(vec3(0.7, -0.4, -0.5));
  float diff = max(dot(n, key), 0.0);
  float spec = pow(max(dot(reflect(-key, n), v), 0.0), 48.0);
  float bass = u_audio.x;
  float high = u_audio.z;
  float level = u_audio.w;
  vec3 col;
  float alpha = 1.0;
  if (u_style < 0.5) {
    float fres = pow(1.0 - ndv, 3.0);
    vec3 r = reflect(-v, n);
    vec3 env = mix(vec3(0.04, 0.05, 0.09), vec3(0.85, 0.9, 1.0), smoothstep(-0.3, 0.8, r.y));
    vec3 irid = palette(fres * 1.4 + u_hue + r.y * 0.3 + v_opos.y * 0.2);
    float rims = pow(max(dot(n, rimA), 0.0), 3.0) + pow(max(dot(n, rimB), 0.0), 3.0);
    col = env * (0.45 + 0.35 * diff) + irid * (0.35 + fres * 1.1) + vec3(1.0, 0.5, 0.95) * rims * 0.35 + vec3(spec * (1.2 + high));
  } else if (u_style < 1.5) {
    float m = min(v_bary.x, min(v_bary.y, v_bary.z));
    float edge = 1.0 - smoothstep(0.0, 0.05, m);
    float fres = pow(1.0 - ndv, 2.0);
    vec3 neon = palette(u_hue + v_opos.y * 0.4 + u_time * 0.05) * (1.4 + high + u_beat.z * 0.5);
    vec3 core = palette(u_hue + 0.5) * (0.08 + 0.25 * fres) * (0.8 + diff);
    col = core + neon * edge;
    alpha = clamp(max(edge, 0.16 + 0.4 * fres), 0.0, 1.0);
  } else if (u_style < 2.5) {
    float fres = pow(1.0 - ndv, 2.0);
    float scan = 0.5 + 0.5 * sin(v_wpos.y * 110.0 - u_time * 6.0);
    float glitch = u_beat.y * step(0.6, fract(v_wpos.y * 9.0 + u_time * 13.0));
    col = mix(vec3(0.0, 0.9, 1.0), vec3(1.0, 0.2, 0.9), fres + glitch * 0.5) * (0.35 + 0.65 * scan) * (0.5 + 1.3 * fres);
    alpha = clamp(0.12 + fres * 0.8 + 0.15 * scan, 0.0, 1.0) * (1.0 - 0.35 * glitch);
  } else if (u_style < 3.5) {
    float t = ndv * 0.65 + v_opos.y * 0.2 + u_hue + level * 0.3 + bass * 0.15;
    vec3 heat = 0.5 + 0.5 * cos(6.28318 * (vec3(1.0) * t + vec3(0.0, 0.1, 0.2)));
    col = heat * (0.55 + 0.6 * diff) + vec3(spec * 0.6);
  } else if (u_style < 4.5) {
    float fres = pow(1.0 - ndv, 2.5);
    vec3 body = palette(u_hue + v_opos.x * 0.3 + v_opos.y * 0.2) * 0.3;
    float glint = pow(max(dot(reflect(-key, n), v), 0.0), 96.0);
    col = body + fres * vec3(0.9, 0.95, 1.0) + vec3(glint * 2.0 + spec * 0.6);
    alpha = clamp(0.3 + 0.6 * fres + glint, 0.0, 1.0);
  } else if (u_style < 5.5) {
    // Synthwave Sunset: an 80s outrun horizon mirrored in chrome.
    vec3 r = reflect(-v, n);
    float fres = pow(1.0 - ndv, 2.5);
    vec3 env;
    if (r.y >= 0.0) {
      float h = clamp(r.y, 0.0, 1.0);
      vec3 sky = mix(vec3(1.0, 0.6, 0.12), vec3(1.0, 0.12, 0.6), smoothstep(0.0, 0.28, h));
      sky = mix(sky, vec3(0.1, 0.03, 0.3), smoothstep(0.28, 0.85, h));
      float stripe = smoothstep(0.55, 0.95, 0.5 + 0.5 * sin(r.y * 28.0 - u_time * 1.5));
      env = sky * (1.0 - 0.5 * stripe * (1.0 - smoothstep(0.05, 0.45, h)));
    } else {
      float depth = max(-r.y, 0.08);
      float gx = abs(fract(r.x / depth * 1.6) - 0.5);
      float gz = abs(fract(0.55 / depth + fract(u_time * 0.4)) - 0.5);
      float lines = max(smoothstep(0.42, 0.5, gx), smoothstep(0.42, 0.5, gz));
      vec3 neonGrid = mix(vec3(1.0, 0.15, 0.85), vec3(0.0, 0.95, 1.0), smoothstep(0.0, 0.6, -r.y));
      env = vec3(0.07, 0.02, 0.13) + neonGrid * lines * (0.45 + 0.55 * smoothstep(0.0, 0.3, -r.y));
    }
    vec3 rimCol = mix(vec3(1.0, 0.2, 0.8), vec3(0.1, 0.9, 1.0), 0.5 + 0.5 * n.y);
    col = env * (0.6 + 0.4 * diff) + rimCol * fres * (1.1 + 0.4 * bass) + vec3(1.0, 0.85, 0.95) * spec * (1.0 + 1.6 * u_beat.x);
  } else if (u_style < 6.5) {
    // Molten Gold: polished gold with lava veins glowing in the crevices.
    vec3 r = reflect(-v, n);
    float fres = pow(1.0 - ndv, 3.0);
    vec3 gold = vec3(1.0, 0.74, 0.3);
    vec3 env = mix(vec3(0.24, 0.1, 0.02), vec3(1.0, 0.88, 0.56), smoothstep(-0.4, 0.8, r.y));
    float glint = pow(max(dot(reflect(-key, n), v), 0.0), 64.0);
    float vein = sin(v_opos.x * 9.0 + u_time * 1.4) * sin(v_opos.y * 11.0 - u_time * 1.1) * cos(v_opos.z * 8.0);
    float crevice = 1.0 - smoothstep(0.0, 0.22, abs(vein));
    float heat = crevice * (0.4 + 0.45 * bass + 0.55 * u_beat.x) * (1.0 - 0.5 * diff);
    vec3 ember = mix(vec3(1.0, 0.3, 0.03), vec3(1.0, 0.78, 0.28), crevice);
    vec3 shadow = vec3(0.3, 0.13, 0.03) * (1.0 - diff) * 0.4;
    col = gold * env * (0.35 + 0.75 * diff) + shadow + gold * fres * 0.6 + vec3(1.0, 0.96, 0.82) * glint * 1.6 + ember * heat;
  } else if (u_style < 7.5) {
    // Neon X-Ray: a dark see-through core, a bright shell and scan rings.
    float fres = pow(1.0 - ndv, 1.8);
    float ring = pow(max(0.5 + 0.5 * sin(v_opos.y * 16.0 - u_time * 3.2), 0.0), 6.0);
    float radial = pow(max(0.5 + 0.5 * sin(length(v_opos.xz) * 14.0 + u_time * 2.1), 0.0), 8.0);
    ring = max(ring, radial * 0.6);
    float pulse = 0.25 * high + 0.35 * u_beat.z;
    vec3 shell = mix(vec3(0.1, 0.95, 1.0), vec3(0.65, 0.25, 1.0), fres);
    col = vec3(0.01, 0.03, 0.06) + shell * (fres * 1.3 + ring * 0.55) * (1.0 + pulse) + vec3(0.7, 0.95, 1.0) * spec * (0.4 + pulse);
    alpha = clamp(0.14 + 0.82 * fres + 0.25 * ring, 0.0, 1.0);
  } else if (u_style < 8.5) {
    // Comic Ink: three flat light bands, a hard highlight, an inked outline.
    float bands = step(0.25, diff) * 0.45 + step(0.65, diff) * 0.45 + 0.15;
    vec3 base = palette(u_hue + v_opos.y * 0.25 + u_beat.x * 0.06);
    float pop = step(0.82, max(dot(reflect(-key, n), v), 0.0));
    float inkLine = smoothstep(0.18, 0.32, ndv);
    col = mix(vec3(0.03, 0.02, 0.06), base * bands + vec3(pop * 0.9), inkLine);
  } else if (u_style < 9.5) {
    // Cosmic Plasma: a swirling 3D energy field with bright ridges.
    vec3 q = v_opos * 3.0;
    float tp = u_time * 0.8;
    float w1 = sin(q.x * 1.7 + tp + sin(q.y * 1.3 - tp * 0.7));
    float w2 = cos(q.y * 2.1 - tp * 1.2 + cos(q.z * 1.6 + tp * 0.5));
    float w3 = sin((q.x + q.y + q.z) * 1.2 + tp * 0.9 + sin(q.z * 2.3 - tp));
    float field = (w1 + w2 + w3) / 3.0;
    float ridge = 1.0 - smoothstep(0.0, 0.22, abs(field));
    float fres = pow(1.0 - ndv, 2.2);
    float energy = 0.7 + 0.5 * level + 0.6 * u_beat.x;
    vec3 plasma = palette(u_hue + field * 0.6 + fract(u_time * 0.03));
    col = plasma * (0.35 + 0.45 * diff) * energy + vec3(0.9, 0.85, 1.0) * ridge * 0.55 * energy + palette(u_hue + 0.35) * fres * 1.1 + vec3(spec * 0.5);
  } else {
    // A multi-part model's own colors per vertex (else white: the base color).
    vec3 albedo = u_base_color * v_color;
    if (u_has_tex > 0.5) albedo *= texture2D(u_tex, v_uv).rgb;
    float rim = pow(1.0 - ndv, 3.0);
    if (u_plain > 0.5 && u_has_tex < 0.5) {
      vec3 r = reflect(-v, n);
      vec3 pearl = mix(vec3(0.35, 0.28, 0.24), vec3(1.0, 0.93, 0.84), smoothstep(-0.4, 0.9, r.y));
      albedo = pearl + palette(u_hue + rim) * rim * 0.4;
    }
    col = albedo * (0.3 + 0.75 * diff) + vec3(0.9, 0.95, 1.0) * rim * 0.35 + vec3(spec * 0.5);
  }
  if (u_art > 0.5 && u_style < 9.5) {
    vec3 art = texture2D(u_tex, v_uv).rgb;
    col = mix(col, art * (0.55 + 0.6 * diff) + col * 0.3, 0.65);
    alpha = max(alpha, 0.85);
  }
  alpha *= u_alpha;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}
`;

const UNIFORMS = Object.freeze([
  'u_proj', 'u_view', 'u_model', 'u_morph', 'u_morph_scale', 'u_audio', 'u_beat', 'u_thump', 'u_phase', 'u_trip', 'u_time',
  'u_style', 'u_hue', 'u_alpha', 'u_base_color', 'u_has_tex', 'u_art', 'u_plain', 'u_tex', 'u_cam', 'u_skinned', 'u_bones',
]);
const ATTRIBUTES = Object.freeze([['a_pos', 3, 'positions'], ['a_nrm', 3, 'normals'], ['a_uv', 2, 'uvs'], ['a_bary', 3, 'barycentric']]);
/** Attributes only some meshes have (a buffer made when one does), else this
 *  constant value: [name, size, mesh field, constant]. */
const OPTIONAL_ATTRIBUTES = Object.freeze([
  ['a_color', 3, 'colors', Object.freeze([1, 1, 1, 1])],
  ['a_joints', 4, 'joints', Object.freeze([0, 0, 0, 0])],
  ['a_weights', 4, 'weights', Object.freeze([1, 0, 0, 0])],
]);

/* ---- Small column-major matrix helpers (one scratch array each) ---- */
export function perspective(out, fovDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  out.fill(0);
  out[0] = f / a;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

/** out = T(tx, ty, tz) * Ry(ry) * Rx(rx) * Rz(rz) * S(sx, sy, sz). */
export function modelMatrix(out, {
  tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1,
}) {
  const cx = Math.cos(rx); const sxr = Math.sin(rx);
  const cy = Math.cos(ry); const syr = Math.sin(ry);
  const cz = Math.cos(rz); const szr = Math.sin(rz);
  // R = Ry * Rx * Rz (row-major entries rRC).
  const r00 = cy * cz + syr * sxr * szr; const r01 = -cy * szr + syr * sxr * cz; const r02 = syr * cx;
  const r10 = cx * szr; const r11 = cx * cz; const r12 = -sxr;
  const r20 = -syr * cz + cy * sxr * szr; const r21 = syr * szr + cy * sxr * cz; const r22 = cy * cx;
  out[0] = r00 * sx; out[1] = r10 * sx; out[2] = r20 * sx; out[3] = 0;
  out[4] = r01 * sy; out[5] = r11 * sy; out[6] = r21 * sy; out[7] = 0;
  out[8] = r02 * sz; out[9] = r12 * sz; out[10] = r22 * sz; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

const finite = (value) => (Number.isFinite(value) ? value : 0);
const unit = (value) => (value > 1 ? 1 : (value > 0 ? value : 0)); // NaN -> 0

const uniform = (t, value) => { t.sx = value; t.sy = value; t.sz = value; };
/** Taller by `stretch`, thinner to keep the volume, at scale `scale`. */
const squash = (t, scale, stretch) => {
  t.sy = scale * stretch;
  t.sx = scale / Math.sqrt(stretch);
  t.sz = t.sx;
};
const smoothstep = (edge0, edge1, x) => {
  const k = unit((x - edge0) / (edge1 - edge0));
  return k * k * (3 - 2 * k);
};
const goodAspect = (aspect) => (Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9);

/** Half the visible width and height at depth `tz` through the plain lens. */
export function frustumHalf(tz, aspect, fovDeg = MODEL3D_FOV_DEG) {
  const dist = Math.max(0.5, MODEL3D_CAMERA_Z - finite(tz));
  const halfH = dist * Math.tan((fovDeg * Math.PI) / 360);
  return { halfW: halfH * Math.max(0.4, goodAspect(aspect)), halfH };
}

const instance = () => ({
  tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, fovBoost: 0, alpha: 1, hueShift: 0, phaseShift: 0, slot: 0,
});

/**
 * One fly-by pass, `p` 0..1: out of deep space (`far`), rushing up to
 * `peak` at `peakAt`, then curving off the side `side` (+1 right, -1 left),
 * across from `start` to past `end` half-widths. Fades in far away and out
 * past the edge, so passes loop without a pop. Returns the half-height there.
 */
function flyPass(t, p, {
  far, peak, peakAt, side, start, end, aspect, boost,
}) {
  const approach = p < peakAt ? smoothstep(0, 1, p / peakAt) : 1;
  const away = p < peakAt ? 0 : (p - peakAt) / (1 - peakAt);
  t.tz = far + (peak - far) * approach - 2.6 * away * away;
  const { halfW, halfH } = frustumHalf(t.tz, aspect);
  t.tx = side * halfW * (start + (end - start) * p ** 2.4);
  t.alpha = smoothstep(0, 0.1, p) * (1 - smoothstep(0.92, 1, p));
  t.fovBoost = boost * Math.exp(-(((p - peakAt) / 0.14) ** 2)) * (1 - smoothstep(0.9, 1, p));
  return { approach, halfH };
}

/**
 * The dance's copies of the model for this frame (one to four): `dance` an
 * id, `spin` the tempo clock (radians), `beats` the beat phase (beats,
 * fractional), the sound, `aspect` the window's width / height. Each copy
 * turns on all three axes (rx pitch, ry yaw, rz roll), travels in depth
 * (tz, toward the camera when positive, inside MODEL3D_TZ_RANGE) and has
 * fovBoost (degrees the camera widens), alpha (0..1, fading in and out),
 * hueShift and phaseShift (its own color and beat). An unknown dance is
 * Cinematic Swoop.
 */
export function danceTransforms(dance, spin, beats, audio = {}, beat = {}, thump = 0, aspect = 16 / 9) {
  const kick = unit(Number(beat.kick));
  const bass = unit(Number(audio.bass));
  const th = unit(thump);
  const s = finite(Number(spin));
  const b = finite(Number(beats));
  const shape = goodAspect(Number(aspect));
  const pi = Math.PI;
  const { sin, cos } = Math;
  const list = [];
  if (dance === 'flyby') {
    // Zoom Fly-By: a speck in deep space rushes at the lens, banks hard and
    // rockets off the side; each pass from the other side in its own lane.
    const t = instance();
    const cycle = s * 0.085;
    const pass = Math.floor(cycle);
    const p = cycle - pass;
    const dir = pass % 2 === 0 ? 1 : -1;
    const lane = sin(pass * 1.9) * 0.45;
    const { approach, halfH } = flyPass(t, p, {
      far: -16, peak: 1.35 + 0.2 * th, peakAt: 0.72, side: dir, start: -0.35, end: 1.55, aspect: shape, boost: 11 + th,
    });
    t.ty = halfH * lane * (1 - 0.55 * approach) + 0.06 * sin(b * pi * 0.5);
    t.rx = s * 0.55 + 0.6 * approach;
    t.ry = s * 0.9 - dir * 1.2 * smoothstep(0.5, 1, p);
    t.rz = s * 0.35 - dir * 0.95 * smoothstep(0.45, 0.9, p);
    uniform(t, 1 + 0.08 * kick + 0.05 * th);
    list.push(t);
  } else if (dance === 'deep_zoom') {
    // Deep Space Zoom: a far speck grows into a heroic close-up that dances
    // and rolls, then blasts back into the distance; each pass in its own corridor.
    const t = instance();
    const cycle = s * 0.07;
    const pass = Math.floor(cycle);
    const p = cycle - pass;
    const side = pass % 2 === 0 ? 1 : -1;
    const approach = Math.max(0, sin(p * pi)) ** 0.82;
    t.tz = -21 + (22.35 + 0.2 * th) * approach;
    const { halfW, halfH } = frustumHalf(t.tz, shape);
    t.tx = halfW * (0.38 * side * cos(p * pi) + 0.12 * sin(pass * 2.3) * (1 - approach));
    t.ty = halfH * 0.26 * sin(p * 2 * pi + pass * 1.7) * (1 - 0.6 * approach) + 0.08 * Math.abs(sin(b * pi)) * approach;
    t.rx = s * 0.45 + 0.5 * approach * sin(b * pi * 0.5);
    t.ry = s * 0.8 + side * 0.6 * (1 - approach);
    t.rz = s * 0.3 + 0.45 * approach * sin(s * 0.5);
    t.alpha = smoothstep(0, 0.12, approach);
    t.fovBoost = (10 + 1.5 * th) * smoothstep(0.55, 1, approach);
    squash(t, 1, 1 + (0.12 * kick + 0.08 * bass + 0.05 * th) * approach);
    list.push(t);
  } else if (dance === 'stage_sweep') {
    // Across the Screen: from one edge to the other and back, banked into
    // the sweep, hopping on the beat, nearer in the middle.
    const t = instance();
    const sweep = sin(s * 0.24);
    t.tz = -0.35 + 0.75 * cos(s * 0.48) + 0.22 * th;
    const { halfW, halfH } = frustumHalf(t.tz, shape);
    t.tx = 0.82 * halfW * sweep;
    t.ty = 0.34 * halfH * sin(s * 0.48) + 0.12 * Math.abs(sin(b * pi)) + 0.06 * kick;
    t.rz = -0.58 * cos(s * 0.24) + 0.25 * sin(b * pi * 0.5);
    t.ry = s * 0.75 + 0.6 * sweep;
    t.rx = 0.45 * sin(s * 0.37) + 0.2 * sin(b * pi * 0.5);
    squash(t, 1, 1 + 0.1 * kick + 0.05 * th - 0.04 * Math.abs(sin(b * pi)));
    list.push(t);
  } else if (dance === 'bounce_stage') {
    // Stage Bounce: bounds across the full width and back, hanging at the
    // top of each hop and snapping down to a squash at the floor.
    const t = instance();
    const across = sin(s * 0.26);
    const bounce = Math.abs(sin(s * 0.95));
    const arc = 1 - (1 - bounce) * (1 - bounce);
    const impact = (1 - bounce) ** 5;
    t.tz = -0.15 + 1.05 * sin(s * 0.37) + 0.25 * th;
    const { halfW, halfH } = frustumHalf(t.tz, shape);
    t.tx = 0.78 * halfW * across;
    t.ty = halfH * (-0.52 + arc);
    t.rz = -0.55 * cos(s * 0.26) + 0.3 * sin(s * 0.95);
    t.ry = s * 0.85 + 0.5 * across;
    t.rx = s * 0.62 + 0.3 * sin(b * pi * 0.5);
    squash(t, 1, 1 - 0.22 * impact + 0.08 * kick);
    list.push(t);
  } else if (dance === 'kaleido_ring') {
    // Kaleido Ring: five copies on a tilted, turning halo around the
    // center, swinging forward and back as the ring pitches and rolls.
    const tiltX = 0.58 * sin(s * 0.23);
    const tiltY = 0.45 * cos(s * 0.19);
    for (let i = 0; i < 5; i += 1) {
      const t = instance();
      const theta = s * 0.42 + i * ((2 * pi) / 5);
      // The ring point (cos, sin, 0) turned about X, then about Y.
      const y1 = sin(theta) * cos(tiltX);
      const z1 = sin(theta) * sin(tiltX);
      const x2 = cos(theta) * cos(tiltY) + z1 * sin(tiltY);
      const z2 = -cos(theta) * sin(tiltY) + z1 * cos(tiltY);
      const depth = Math.max(-1, Math.min(1, z2 * 1.6));
      t.tz = -0.875 + 1.725 * depth;
      const { halfW, halfH } = frustumHalf(t.tz, shape);
      const radius = (0.56 + 0.16 * bass + 0.14 * th) * Math.min(halfW, halfH);
      t.tx = radius * x2;
      t.ty = radius * y1;
      t.rx = s * 0.55 + i * 0.8;
      t.ry = s * 0.8 + theta * 0.5;
      t.rz = s * 0.4 + 0.3 * sin((b + i * 0.8) * pi * 0.5);
      uniform(t, 0.46 * (1 + 0.1 * kick));
      t.hueShift = i * 0.2;
      t.phaseShift = i * 0.8;
      list.push(t);
    }
  } else if (dance === 'vortex_tunnel') {
    // Spiral Vortex: four copies, a quarter turn apart, spiral out of a
    // far vanishing point along a widening corkscrew and fling off the edges.
    const nearDist = MODEL3D_CAMERA_Z - (1.25 + 0.18 * th);
    const farDist = MODEL3D_CAMERA_Z + 20;
    for (let i = 0; i < 4; i += 1) {
      const t = instance();
      const cycle = s * 0.085 + i * 0.25;
      const pass = Math.floor(cycle);
      const p = cycle - pass;
      // Apparent size grows with p squared: the depth rushes in at the end.
      const grow = p * p;
      t.tz = MODEL3D_CAMERA_Z - 1 / (1 / farDist + (1 / nearDist - 1 / farDist) * grow);
      const { halfW, halfH } = frustumHalf(t.tz, shape);
      const ang = p * 7.2 + i * 1.5708 + pass * 0.9;
      const spread = 0.06 + 1.39 * grow;
      t.tx = spread * halfW * cos(ang);
      t.ty = spread * halfH * sin(ang);
      const out = 1 - smoothstep(0.88, 1, p);
      t.alpha = smoothstep(0, 0.1, p) * out;
      t.fovBoost = 9 * smoothstep(-1.5, 1.25, t.tz) * out;
      t.rx = s * 0.9 + i;
      t.ry = s * 0.6 + i * 0.7;
      t.rz = ang + s * 0.3;
      uniform(t, 0.54 * (1 + 0.08 * kick));
      t.hueShift = i * 0.18;
      t.phaseShift = i * 0.5;
      list.push(t);
    }
  } else if (dance === 'meteor_shower') {
    // Meteor Rain: five copies tumble corner to corner across the screen,
    // each pass in its own depth lane, from deep space to a close-up.
    const lanes = [-11, -6.5, -3.2, -1, 0.95];
    for (let i = 0; i < 5; i += 1) {
      const t = instance();
      const cycle = s * 0.095 + i * 0.2;
      const pass = Math.floor(cycle);
      const p = cycle - pass;
      const dir = (pass + i) % 2 === 0 ? 1 : -1;
      const lane = lanes[(((i * 2 + pass * 3) % 5) + 5) % 5];
      t.tz = lane - 0.6 * (1 - sin(p * pi));
      const { halfW, halfH } = frustumHalf(t.tz, shape);
      const sway = 0.22 * sin(pass * 2.1 + i * 1.3) * sin(p * pi);
      t.tx = dir * halfW * (-1.45 + 2.9 * p);
      t.ty = halfH * (1.35 - 2.7 * p + sway);
      t.alpha = smoothstep(0, 0.08, p) * (1 - smoothstep(0.92, 1, p));
      t.rx = s * 1.3 + i * 1.1;
      t.ry = dir * s * 0.9 + i * 0.7;
      t.rz = dir * s * 1.6 + i;
      uniform(t, 0.52 * (1 + 0.08 * kick));
      t.hueShift = i * 0.16;
      t.phaseShift = i * 0.7;
      list.push(t);
    }
  } else if (dance === 'trio_dance') {
    // Dancing Trio: a lead and two wingmen weave a carousel across the
    // screen, trading the front and back lanes, each on its own beat.
    for (let i = 0; i < 3; i += 1) {
      const t = instance();
      const angle = s * 0.34 + i * ((2 * pi) / 3);
      const phase = b + i * 1.33;
      const mirror = i === 2 ? -1 : 1;
      t.tz = -0.775 + 1.625 * cos(angle);
      const { halfW, halfH } = frustumHalf(t.tz, shape);
      t.tx = 0.72 * halfW * sin(angle);
      t.ty = 0.12 * halfH * sin(angle * 2) + 0.1 * Math.abs(sin(phase * pi)) + 0.05 * kick;
      t.ry = s * 0.8 + 0.5 * sin(angle);
      t.rx = 0.4 * sin(phase * pi * 0.5) + 0.25 * sin(s * 0.3 + i);
      t.rz = mirror * 0.35 * cos(angle) + 0.2 * sin(phase * pi * 0.5);
      squash(t, i === 0 ? 0.68 : 0.56, 1 + 0.1 * kick + 0.05 * th - 0.04 * Math.abs(sin(phase * pi)));
      t.hueShift = [0, 0.15, -0.15][i];
      t.phaseShift = i * 1.33;
      list.push(t);
    }
  } else if (dance === 'swarm_flyby') {
    // Squadron Fly-By: four copies, a quarter pass apart, race out of deep
    // space past the lens and off both sides, barrel-rolling.
    for (let i = 0; i < 4; i += 1) {
      const t = instance();
      const cycle = s * 0.08 + i * 0.25;
      const pass = Math.floor(cycle);
      const p = cycle - pass;
      const side = (i % 2 === 0 ? 1 : -1) * (pass % 2 === 0 ? 1 : -1);
      const height = i < 2 ? 1 : -1;
      const { approach, halfH } = flyPass(t, p, {
        far: -18, peak: 1.15 + 0.18 * th, peakAt: 0.74, side, start: 0.12, end: 1.55, aspect: shape, boost: 7,
      });
      t.ty = height * halfH * (0.42 - 0.6 * approach) + 0.05 * sin((b + i * 0.5) * pi * 0.5);
      t.rx = s * 0.8 + i * 1.1;
      t.ry = side * s * 0.55 + i * 0.7;
      t.rz = side * s * 1.25 + i;
      uniform(t, 0.58 * (1 + 0.08 * kick));
      t.hueShift = i * 0.12;
      t.phaseShift = i * 0.5;
      list.push(t);
    }
  } else if (dance === 'mirror_wave') {
    // Twin Orbit: two heroes sweep in from opposite edges and spiral past
    // each other, one gliding in front while the other arcs behind.
    for (let i = 0; i < 2; i += 1) {
      const t = instance();
      const sign = i === 0 ? 1 : -1;
      const phase = b + i * 2;
      t.tz = -0.45 + sign * 1.15 * cos(s * 0.28) + 0.22 * th;
      const { halfW, halfH } = frustumHalf(t.tz, shape);
      t.tx = sign * 0.78 * halfW * sin(s * 0.28);
      t.ty = 0.18 * halfH * sin(s * 0.56 + i * pi) + 0.08 * Math.abs(sin(phase * pi));
      t.rz = -sign * 0.5 * cos(s * 0.28) + 0.15 * sin(phase * pi * 0.5);
      t.rx = sign * 0.45 * sin(s * 0.41) + 0.15 * sin(phase * pi);
      t.ry = sign * s * 0.7;
      squash(t, 0.7, 1 + 0.1 * kick + 0.05 * th - 0.04 * Math.abs(sin(phase * pi)));
      t.hueShift = i * 0.32;
      t.phaseShift = i * 2;
      list.push(t);
    }
  } else {
    list.push(centeredDance(dance, s, b, kick, bass, th));
  }
  for (const t of list) {
    t.tz = Math.min(MODEL3D_TZ_RANGE[1], Math.max(MODEL3D_TZ_RANGE[0], finite(t.tz)));
    t.fovBoost = Math.min(MODEL3D_FOV_BOOST_MAX, Math.max(0, finite(t.fovBoost)));
    t.alpha = unit(t.alpha);
  }
  return list;
}

/** The first (or only) copy of danceTransforms. */
export function danceTransform(dance, spin, beats, audio = {}, beat = {}, thump = 0, aspect = 16 / 9) {
  return danceTransforms(dance, spin, beats, audio, beat, thump, aspect)[0];
}

/** The centered dances: one model, near the middle of the picture. */
function centeredDance(dance, s, b, kick, bass, th) {
  const pi = Math.PI;
  const { sin, cos } = Math;
  const t = instance();
  if (dance === 'orbit') {
    // Zero-G Tumble: every axis at once, a wide 3D Lissajous drift.
    t.rx = s * 0.53 + 0.4 * sin(s * 0.19);
    t.ry = s * 0.79;
    t.rz = s * 0.41 + 0.35 * cos(s * 0.23);
    t.tx = 0.42 * sin(s * 0.31); t.ty = 0.28 * sin(s * 0.49);
    t.tz = 0.72 * cos(s * 0.22) + 0.18 * th;
    uniform(t, 1 + 0.1 * bass);
  } else if (dance === 'helix') {
    // Helix Dive: a corkscrew toward and away from the camera.
    t.tz = 0.92 * sin(s * 0.26) + 0.2 * th;
    t.tx = 0.38 * cos(s * 0.62); t.ty = 0.28 * sin(s * 0.62);
    t.rz = s * 0.95;
    t.rx = 0.65 * cos(s * 0.26);
    t.ry = s * 0.55 + 0.35 * kick;
    uniform(t, 1 + 0.06 * kick + 0.05 * th);
  } else if (dance === 'pendulum') {
    // Cinema Pendulum: a jib-crane arc, banked into the swing.
    const swing = sin(s * 0.34);
    t.tx = 0.55 * swing;
    t.ty = -0.22 * (1 - cos(swing * 1.3)) + 0.14 * sin(b * pi * 0.5);
    t.tz = 0.78 * cos(s * 0.34) + 0.22 * th;
    t.ry = s * 0.45 + 0.85 * swing;
    t.rx = 0.62 * sin(s * 0.51);
    t.rz = -0.48 * swing;
    uniform(t, 1 + 0.06 * kick);
  } else if (dance === 'groove') {
    // Groove: spin, a hop on the beat, squash on the kick, head-bob, shoulder
    // roll, hip sway and a lunge toward the camera on the kick.
    t.ry = s * 0.9;
    t.rx = 0.42 * sin(b * pi) + 0.28 * sin(s * 0.33);
    t.rz = 0.38 * sin(b * pi * 0.5);
    t.tx = 0.22 * sin(b * pi * 0.5);
    t.ty = 0.12 * Math.abs(sin(b * pi)) + 0.06 * kick;
    t.tz = 0.45 * sin(s * 0.25) + 0.38 * kick + 0.28 * th;
    const stretch = 1 + 0.1 * kick + 0.06 * th - 0.04 * Math.abs(sin(b * pi));
    t.sy = stretch;
    t.sx = t.sz = 1 / Math.sqrt(stretch);
  } else if (dance === 'twist') {
    // Twist Dance: snaps of yaw, pitch and roll on the beat, a hop and a lunge.
    const frac = b - Math.floor(b);
    const ease = frac < 0.25 ? (frac / 0.25) * (frac / 0.25) * (3 - 2 * (frac / 0.25)) : 1;
    t.ty = 0.2 * sin(frac * pi) ** 2;
    t.ry = s * 0.6 + (Math.floor(b) + ease) * 0.5;
    t.rx = 0.45 * sin(b * pi * 0.5 + 0.6);
    t.rz = 0.35 * cos(b * pi * 0.5);
    t.tz = 0.42 * kick + 0.32 * th;
    uniform(t, 1 + 0.05 * kick);
  } else if (dance === 'turntable') {
    // Turntable: a plain 360 showcase, a gentle pitch and depth breath.
    t.ry = s;
    t.rx = 0.34 * sin(s * 0.35);
    t.rz = 0.1 * sin(s * 0.29);
    t.tz = 0.28 * sin(s * 0.22) + 0.12 * bass;
    uniform(t, 1 + 0.04 * bass);
  } else {
    // Cinematic Swoop: a wide figure eight, a deep zoom in and out, banked.
    t.tx = 0.45 * sin(s * 0.27); t.ty = 0.26 * sin(s * 0.54);
    t.tz = 0.85 * sin(s * 0.19) + 0.22 * th;
    t.ry = s * 0.72 + 0.45 * sin(s * 0.27);
    t.rx = 0.55 * sin(s * 0.41) + 0.22 * sin(b * pi * 0.5);
    t.rz = -0.42 * cos(s * 0.27);
    uniform(t, 1 + 0.09 * kick + 0.07 * th);
  }
  return t;
}

/** The furthest toward the camera (tz) a model of scale `scale` (its largest
 *  axis) may come: its displaced radius times MODEL3D_NEAR_RADII (plus
 *  MODEL3D_SKIN_NEAR_EXTRA when `skinned`) plus MODEL3D_NEAR_MARGIN. */
export function nearestTz(scale, skinned = false) {
  const radii = MODEL3D_NEAR_RADII + (skinned ? MODEL3D_SKIN_NEAR_EXTRA : 0);
  return MODEL3D_CAMERA_Z - (radii * Math.max(0, finite(scale)) + MODEL3D_NEAR_MARGIN);
}

/** Largest pitch (rx) and roll (rz) of a skinned model: a dancing character
 *  stays right side up and readable while it orbits, zooms and sweeps. */
export const MODEL3D_SKIN_MAX_PITCH = 0.45;
export const MODEL3D_SKIN_MAX_ROLL = 0.35;
/** How much of the vertex morph a dancing skinned model keeps (1: a static form):
 *  none, so Twist, Wave, Shatter or Liquid Morph never bends a dancer's limbs. */
export const MODEL3D_SKIN_MORPH_SCALE = 0;
/** A dance's turn `angle` held within +-`most`: smooth and periodic (a full
 *  tumble rocks gently, upside down comes back upright), near `angle` itself
 *  for small turns. */
export function uprightTilt(angle, most) {
  const cap = finite(most);
  return cap > 0 ? cap * Math.tanh(Math.sin(finite(angle)) / cap) : 0;
}
/** Instance `inst` (danceTransforms) kept upright for a skinned model, in place. */
export function keepUpright(inst) {
  inst.rx = uprightTilt(inst.rx, MODEL3D_SKIN_MAX_PITCH);
  inst.rz = uprightTilt(inst.rz, MODEL3D_SKIN_MAX_ROLL);
  return inst;
}

/** The nearest depth a model at Model Scale `scale` (fraction) may come:
 *  MODEL3D_TZ_RANGE's, pulled back in proportion below
 *  MODEL3D_SCALE_PULLBACK_BELOW so a small model never fills the lens. */
export function scaledNearestTz(scale) {
  const k = Number.isFinite(scale) ? scale : 1;
  const near = MODEL3D_TZ_RANGE[1];
  return k < MODEL3D_SCALE_PULLBACK_BELOW ? near * Math.max(0, k) / MODEL3D_SCALE_PULLBACK_BELOW : near;
}

/** How far into the close-up range Model Scale `scale` (fraction) is:
 *  0 at 100% and below, 1 at the top of MODEL3D_SCALE_RANGE. */
export function closeupAmount(scale) {
  const k = finite(scale);
  return k > 1 ? Math.min(1, (k - 1) / (MODEL3D_SCALE_RANGE[1] - 1)) : 0;
}

/** The model's resting size factor at Model Scale `scale`: the scale itself
 *  up to 100%, then only a little more (the close-up passes do the rest). */
export function restingScale(scale) {
  const k = finite(scale);
  return k <= 1 ? k : 1 + MODEL3D_CLOSEUP_REST_GROWTH * closeupAmount(k);
}

/** The nearest depth a close-up pass may reach for a model of scaled radius
 *  `size`: capped at MODEL3D_CLOSEUP_TZ and kept clear of the 0.1 near plane
 *  so neither solid models nor forward-reaching limbs slice open. */
export function closeupNearestTz(size, skinned = false) {
  const radii = skinned ? MODEL3D_CLOSEUP_SKIN_RADII : MODEL3D_CLOSEUP_SOLID_RADII;
  return Math.min(MODEL3D_CLOSEUP_TZ, MODEL3D_CAMERA_Z - (radii * Math.max(0, finite(size)) + MODEL3D_CLOSEUP_NEAR_MARGIN));
}

/**
 * The close-up pass now, into `out` (reused, no garbage): `spin` the tempo
 * clock, `closeup` closeupAmount (0..1), `slot` the copy (only the lead copy,
 * 0, takes passes). Returns out: { envelope, sweep, fade, focus, dir, index }.
 * envelope (0..1): how far the model has glided in (0 the rest of the time),
 * smooth in and out. sweep (0..1): how far it has slid out past the side `dir`
 * (+1 right, -1 left). fade (0..1): its alpha (out past the edge, then back
 * in at its usual spot). focus: 0 the face, 1 the mid-section, 2 the feet.
 * Each pass (`index`) frames the next region and leaves by the other side.
 */
export function closeupPass(spin, closeup, slot = 0, out = {}) {
  out.envelope = 0; out.sweep = 0; out.fade = 1; out.focus = 0; out.dir = 1; out.index = 0;
  const amount = finite(closeup);
  if (slot !== 0 || !(amount > 0)) return out;
  const cycles = Math.max(0, finite(spin)) / MODEL3D_CLOSEUP_CYCLE;
  const index = Math.floor(cycles);
  const p = (cycles - index - (1 - MODEL3D_CLOSEUP_WINDOW)) / MODEL3D_CLOSEUP_WINDOW;
  out.index = index;
  out.focus = index % 3;
  out.dir = index % 2 === 0 ? 1 : -1;
  if (!(p > 0)) return out;
  // Glide in (0..0.42), hold close, slide out past the side (0.5..0.82)
  // fading as it leaves, settle back unseen (0.82..0.88), fade back in.
  const settle = 1 - smoothstep(0.82, 0.88, p);
  out.envelope = smoothstep(0, 0.42, p) * settle;
  out.sweep = smoothstep(0.5, 0.82, p) * settle;
  out.fade = unit(1 - smoothstep(0.66, 0.82, p) + smoothstep(0.88, 1, p));
  return out;
}

/**
 * Where `placement` puts the dance now (`spin` the tempo clock): { x, y } the
 * spot as fractions of the half width and height of the view (at the model's
 * depth), and `keep` how much of the dance's own travel stays. Center: the
 * dance as it is. Stage: the lower third, a gentle sway. Corners: a glide
 * from corner to corner along the edges. Perimeter: around the edge.
 */
export function placementOffset(placement, spin = 0) {
  const s = finite(Number(spin));
  if (placement === 'stage') return { x: 0.28 * Math.sin(s * 0.21), y: -0.4, keep: 0.45 };
  if (placement === 'corners') {
    const corners = [[-0.6, 0.52], [0.6, 0.52], [0.6, -0.52], [-0.6, -0.52]];
    const cycle = s * 0.045;
    const at = Math.floor(cycle);
    const glide = smoothstep(0.7, 1, cycle - at);
    const from = corners[((at % 4) + 4) % 4];
    const to = corners[(((at + 1) % 4) + 4) % 4];
    return { x: from[0] + (to[0] - from[0]) * glide, y: from[1] + (to[1] - from[1]) * glide, keep: 0.3 };
  }
  if (placement === 'perimeter') {
    const angle = s * 0.12;
    return { x: 0.64 * Math.cos(angle), y: 0.56 * Math.sin(angle), keep: 0.3 };
  }
  return { x: 0, y: 0, keep: 1 };
}

/**
 * Lead copy `inst` (in place) during close-up pass `pass` (closeupPass) at
 * closeupAmount `closeup`: it glides from its depth toward closeupNearestTz
 * (never past MODEL3D_CLOSEUP_TZ_MAX or the 0.1 near plane), keeping its spot
 * on screen while drifting toward the middle (so Lower stage or Corners comes
 * forward too), framed on the face, mid-section or feet, then slides out past
 * the side and fades. `safeTz` is its usual nearest depth, `size` its scale.
 * Closer than `safeTz` it softens a little, so the close-up blends smoothly.
 */
export function closeupInstance(inst, pass, closeup, safeTz, size, aspect = 16 / 9, skinned = true) {
  inst.alpha = unit(inst.alpha * unit(pass.fade));
  const env = unit(pass.envelope);
  if (!(env > 0)) return inst;
  const amount = unit(closeup);
  const safeNear = finite(safeTz);
  const safeSize = Math.max(0, finite(size));
  const peak = Math.min(MODEL3D_CLOSEUP_TZ_MAX, closeupNearestTz(safeSize, skinned));
  const goal = Math.min(MODEL3D_CLOSEUP_TZ_MAX, Math.max(safeNear, safeNear + (peak - safeNear) * amount));
  const tz0 = finite(inst.tz);
  const fromDist = Math.max(0.5, MODEL3D_CAMERA_Z - tz0);
  inst.tz = Math.min(MODEL3D_CLOSEUP_TZ_MAX, tz0 + (goal - tz0) * env);
  const toDist = Math.max(0.5, MODEL3D_CAMERA_Z - inst.tz);
  // The same spot on screen at the new depth, drawn in toward the middle.
  const keep = (1 - 0.75 * env) * (toDist / fromDist);
  const fov = MODEL3D_FOV_DEG + Math.min(MODEL3D_FOV_BOOST_MAX, Math.max(0, finite(inst.fovBoost)));
  const halfW = toDist * Math.tan((fov * Math.PI) / 360) * Math.max(0.4, goodAspect(aspect));
  const sweepDist = Math.max(MODEL3D_CLOSEUP_SWEEP * halfW, halfW + safeSize * 0.65);
  const dir = pass.dir < 0 ? -1 : 1;
  const framing = MODEL3D_CLOSEUP_FRAMING[pass.focus] || 0;
  inst.tx = finite(inst.tx) * keep + dir * sweepDist * unit(pass.sweep);
  inst.ty = finite(inst.ty) * keep - framing * safeSize * env * (0.5 + 0.5 * amount);
  inst.alpha *= 1 - MODEL3D_CLOSEUP_NEAR_FADE * smoothstep(safeNear, Math.max(safeNear + 0.1, peak), inst.tz);
  return inst;
}

/** A picture by its address as given: covers arrive already readable (a
 *  same-origin relay or blob address, modes/visualizer.js), never through
 *  the metadata proxy. */
function defaultLoadImage(url, { signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (typeof Image !== 'function') {
      reject(new Error('Images cannot be loaded here.'));
      return;
    }
    const source = String(url || '');
    const image = new Image();
    const finish = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      finish();
      image.removeAttribute('src');
      reject(signal.reason);
    };
    image.crossOrigin = 'anonymous';
    image.onload = () => { finish(); resolve(image); };
    image.onerror = () => { finish(); reject(new Error('The picture would not load.')); };
    signal?.addEventListener('abort', abort, { once: true });
    image.src = source;
  });
}

/**
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas  its own canvas (the context is made on the first draw)
 * @param {WebGLRenderingContext} [options.gl]  an injected context (tests)
 * @param {(url) => Promise<image>} [options.loadImage]  cover pictures (tests)
 * @param {(blob) => Promise<image>} [options.decodeBlob]  model textures (tests)
 */
export function createModel3dRenderer({
  canvas = null, gl: injectedGl = null, loadImage = null, decodeBlob = null, onTextureReady = () => {},
} = {}) {
  let gl = null;
  let program = null;
  let locations = null;
  let attribs = null;
  let optional = null; // OPTIONAL_ATTRIBUTES: { name, size, field, constant, at, buffer, active }
  let failed = false;
  let lost = false;
  let destroyed = false;
  let mesh = null;
  let meshUploaded = false;
  let vertexCount = 0;
  let meshTexture = null;
  let meshTextureFor = null;
  let artTexture = null;
  let artUrl = '';
  let artAbort = null;
  let artReady = false;
  let artImage = null; // a cover loaded before the context: uploaded on the next draw
  let meshTextureVersion = 0;
  let width = 0;
  let height = 0;
  // The clocks: spin (radians, tempo-scaled) and the eased tempo.
  let spin = 0;
  let tempo = 1;
  let hue = 0;
  let frames = 0;
  // A rigged model's own clock: it stands still while the picture does.
  let rigTime = 0;
  let rigBeats = 0;
  let rigFallbackBeats = 0; // the rig still needs an unwrapped clock without bars
  const leadBones = new Float32Array(MODEL3D_BONE_FLOATS);
  const pass = { envelope: 0, sweep: 0, fade: 1, focus: 0, dir: 1, index: 0 }; // closeupPass, reused
  const rigOptions = {
    mode: 'live', energy: 'normal', time: 0, dt: 0, audio: null, beat: null, thump: 0, tempoFactor: 1, beats: 0,
    vigor: 1, section: '', buildAmount: 0, dropGlow: 0, routineOffset: 0,
  };
  const proj = new Float32Array(16);
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -MODEL3D_CAMERA_Z, 1]);
  const model = new Float32Array(16);
  const last = {
    style: 0, dance: 'swoop', morph: 0, spin: 0, beats: 0, tempo: 1, transform: null, transforms: [], aspect: 1,
    placement: 'center', scale: 1, skinned: false, rigMode: '', bones: null, morphScale: 1, closeup: 0, closeupEnvelope: 0,
  };

  const loadPicture = loadImage || ((url, { signal }) => defaultLoadImage(url, { signal }));
  const decode = decodeBlob || (async (blob) => {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob, { premultiplyAlpha: 'none' });
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') throw new Error('Textures cannot be decoded here.');
    const url = URL.createObjectURL(blob);
    try {
      return await defaultLoadImage(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  function context() {
    if (gl || failed || destroyed) return gl;
    try {
      gl = injectedGl || canvas?.getContext?.('webgl2', {
        alpha: true, depth: true, antialias: true, premultipliedAlpha: true,
      }) || canvas?.getContext?.('webgl', {
        alpha: true, depth: true, antialias: true, premultipliedAlpha: true,
      }) || null;
      if (!gl) {
        failed = true;
        return null;
      }
      build();
    } catch (error) {
      console.error('3D overlay could not be drawn:', error);
      failed = true;
      release();
      gl = null;
    }
    return gl;
  }

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`3D shader did not compile: ${log}`);
    }
    return shader;
  }

  function build() {
    const modern = typeof gl.texStorage2D === 'function';
    const vertex = modern ? '#version 300 es\n' + VERTEX.replaceAll('attribute ', 'in ').replaceAll('varying ', 'out ') : VERTEX;
    const fragment = modern ? '#version 300 es\nout mediump vec4 fragColor;\n'
      + FRAGMENT.replaceAll('varying ', 'in ').replaceAll('texture2D(', 'texture(').replace('gl_FragColor', 'fragColor') : FRAGMENT;
    const vs = compile(gl.VERTEX_SHADER, vertex);
    let fs;
    try {
      fs = compile(gl.FRAGMENT_SHADER, fragment);
    } catch (error) {
      gl.deleteShader(vs);
      throw error;
    }
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    // The position on attribute 0, always an array.
    gl.bindAttribLocation?.(program, 0, 'a_pos');
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`3D program did not link: ${gl.getProgramInfoLog(program)}`);
    locations = {};
    for (const name of UNIFORMS) locations[name] = gl.getUniformLocation(program, name);
    // Some drivers name a uniform array by its first element only.
    locations.u_bones = locations.u_bones || gl.getUniformLocation(program, 'u_bones[0]');
    attribs = ATTRIBUTES.map(([name, size, field]) => ({
      name, size, field, at: gl.getAttribLocation(program, name), buffer: gl.createBuffer(),
    }));
    optional = OPTIONAL_ATTRIBUTES.map(([name, size, field, constant]) => ({
      name, size, field, constant, at: gl.getAttribLocation(program, name), buffer: null, active: false,
    }));
    meshUploaded = false;
  }

  function release() {
    if (!gl) return;
    try {
      for (const entry of attribs || []) {
        if (entry.at >= 0) gl.disableVertexAttribArray?.(entry.at);
        gl.deleteBuffer(entry.buffer);
      }
      for (const entry of optional || []) {
        if (entry.at >= 0) gl.disableVertexAttribArray?.(entry.at);
        if (entry.buffer) gl.deleteBuffer(entry.buffer);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      if (program) {
        gl.useProgram(null);
        gl.deleteProgram(program);
      }
      if (meshTexture) gl.deleteTexture(meshTexture);
      if (artTexture) gl.deleteTexture(artTexture);
    } catch (_) { /* a lost context */ }
    attribs = null;
    optional = null;
    program = null;
    locations = null;
    meshTexture = null;
    meshTextureFor = null;
    artTexture = null;
    artReady = false;
    meshUploaded = false;
  }

  const isSkinnedMesh = (m) => Boolean(
    m && Array.isArray(m.rig?.bones) && m.rig.bones.length > 0 && m.rig.bones.length <= MAX_MODEL3D_BONES
    && m.joints && m.weights && m.joints.length >= m.vertexCount * 4 && m.weights.length >= m.vertexCount * 4,
  );

  function upload() {
    if (!mesh || !attribs) return false;
    for (const entry of attribs) {
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, mesh[entry.field], gl.STATIC_DRAW);
    }
    // Colors and a skin: a buffer only for a mesh that has them.
    const skin = isSkinnedMesh(mesh);
    for (const entry of optional || []) {
      const data = mesh[entry.field];
      const wanted = Boolean(data && data.length >= mesh.vertexCount * entry.size) && (entry.field === 'colors' || skin);
      if (!wanted) {
        if (entry.buffer) gl.deleteBuffer(entry.buffer);
        entry.buffer = null;
        entry.active = false;
        continue;
      }
      entry.buffer = entry.buffer || gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      entry.active = true;
    }
    vertexCount = mesh.vertexCount;
    meshUploaded = true;
    return true;
  }

  function makeTexture(image) {
    const maxSize = gl.getParameter?.(gl.MAX_TEXTURE_SIZE) ?? Infinity;
    if ((image.naturalWidth || image.width) > maxSize || (image.naturalHeight || image.height) > maxSize) {
      throw new Error('The picture is too large for this graphics device.');
    }
    const texture = gl.createTexture();
    if (!texture) throw new Error('The picture texture could not be created.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL ?? 0x9241, 0);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    } catch (error) {
      gl.deleteTexture(texture); // a picture the page may not read
      throw error;
    }
    return texture;
  }

  /** The model's own texture (a .glb's base color), decoded once per mesh. */
  function requestMeshTexture() {
    if (!mesh?.textureBlob || meshTextureFor === mesh || !gl) return;
    meshTextureFor = mesh;
    const version = ++meshTextureVersion;
    const wanted = mesh;
    Promise.resolve()
      .then(() => decode(wanted.textureBlob))
      .then((image) => {
        try {
          if (destroyed || version !== meshTextureVersion || mesh !== wanted || !gl || lost) return;
          meshTexture = makeTexture(image);
          onTextureReady();
        } finally {
          image.close?.();
        }
      })
      .catch(() => {});
  }

  /** The playing cover, for the Live Album Art model. '' clears it. */
  function setArtworkUrl(url) {
    const next = typeof url === 'string' ? url.trim() : '';
    if (next === artUrl || destroyed) return;
    artUrl = next;
    artAbort?.abort();
    artAbort = null;
    artReady = false;
    artImage = null;
    if (artTexture && gl) gl.deleteTexture(artTexture);
    artTexture = null;
    if (!next || !/^(https?:\/\/|\/|data:image\/|blob:)/i.test(next)) return;
    const controller = new AbortController();
    artAbort = controller;
    Promise.resolve()
      .then(() => loadPicture(next, { signal: controller.signal }))
      .then((image) => {
        if (destroyed || controller.signal.aborted || lost) return;
        // Never makes the context here: without one, the first draw uploads it.
        artImage = image;
        if (gl) uploadArt();
        onTextureReady();
      })
      .catch(() => {})
      .finally(() => { if (artAbort === controller) artAbort = null; });
  }
  /** The loaded cover (artImage) made a texture on the live context. */
  function uploadArt() {
    const image = artImage;
    artImage = null;
    if (!image || !gl) return;
    try {
      if (artTexture) gl.deleteTexture(artTexture);
      artTexture = null;
      artTexture = makeTexture(image);
      artReady = true;
    } catch (error) {
      // A picture from a server that does not allow it: no cover, no harm.
      artReady = false;
      if (artTexture) {
        try { gl.deleteTexture(artTexture); } catch (_) {}
      }
      artTexture = null;
    }
  }

  function setMesh(next) {
    if (destroyed) return;
    const chosen = next && next.positions && next.vertexCount > 0 ? next : null;
    if (chosen && chosen !== mesh && chosen.rig) resetRigState(chosen.rig);
    mesh = chosen;
    if (!mesh?.usesArtwork) setArtworkUrl('');
    meshUploaded = false;
    if (meshTexture && gl) {
      try { gl.deleteTexture(meshTexture); } catch (_) {}
    }
    meshTexture = null;
    meshTextureFor = null;
    meshTextureVersion += 1;
  }

  function resize(w, h) {
    width = Math.max(0, Math.floor(Number(w) || 0));
    height = Math.max(0, Math.floor(Number(h) || 0));
    if (canvas && (canvas.width !== width || canvas.height !== height)) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function clear() {
    if (!gl || lost) return;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | (gl.DEPTH_BUFFER_BIT ?? 0x100));
  }

  /** One frame. False when nothing could be drawn. */
  function draw(state = {}, params = {}) {
    if (destroyed || lost || !mesh || !(width > 0) || !(height > 0)) return false;
    if (!context() || !program) return false;
    if (gl.isContextLost?.()) return false;
    if (!meshUploaded && !upload()) return false;
    if (artImage) uploadArt();
    requestMeshTexture();
    const moving = params.moving !== false && !state.still;
    const dt = moving ? Math.min(MAX_DT, Math.max(0, Number(state.dt) || 0)) : 0;
    if (dt > 0) {
      const ease = 1 - Math.exp(-dt / TEMPO_EASE_S);
      tempo += (fxTempoFactor(params.music) - tempo) * ease;
      spin = (spin + dt * SPIN_RATE * tempo) % (Math.PI * 4096);
      rigFallbackBeats += dt * tempo * 2;
      hue = (hue + dt * 0.02 * tempo) % 1;
    }
    // The musical bar transport (index.js: monotonic, never wrapped), as
    // beats: no modulo, so a twist or bob never snaps when a count wraps.
    const bars = params.bars === null || params.bars === undefined ? Number.NaN : Number(params.bars);
    const beats = Number.isFinite(bars) ? bars * 4 : (spin / SPIN_RATE) * 2;
    const audio = state.audio || {};
    const beat = state.beat || {};
    const thump = Number.isFinite(state.sources?.thump) ? unit(state.sources.thump) : (state.zoom > 1 ? Math.min(1, (state.zoom - 1) / 0.082) : 0);
    const aspect = width / height;
    const scaleParam = Number(params.size);
    const userScale = Number(params.scale);
    const fit = Number.isFinite(userScale) && userScale > 0 ? Math.max(MODEL3D_SCALE_RANGE[0], Math.min(MODEL3D_SCALE_RANGE[1], userScale)) : 1;
    // Above 100% the model rests only a little bigger; the lead copy's brief
    // close-up passes bring it near the viewer and out past the side.
    const closeup = closeupAmount(fit);
    const base = Math.min(1, aspect) * (scaleParam > 0 && Number.isFinite(scaleParam) ? Math.max(0.2, Math.min(1.6, scaleParam)) : MODEL3D_BASE_SCALE) * restingScale(fit);
    const skinned = isSkinnedMesh(mesh);
    const placement = MODEL3D_PLACEMENT_ORDER.includes(params.placement) ? params.placement : 'center';
    const spot = placementOffset(placement, spin);
    const nearCap = scaledNearestTz(fit);
    const instances = danceTransforms(params.dance, spin, beats, audio, beat, thump, aspect);
    const passNow = closeup > 0 ? closeupPass(spin, closeup, 0, pass) : null;
    // A dancing skinned model keeps its proportions: the dances' squash and
    // stretch (made for bouncing forms) becomes one uniform scale.
    const rigMoving = skinned && effectiveRigMode(mesh.rig, params.rigMode) !== 'static';
    for (let slot = 0; slot < instances.length; slot += 1) {
      const inst = instances[slot];
      inst.slot = slot;
      if (skinned) keepUpright(inst);
      if (rigMoving) {
        const even = (inst.sx + inst.sy + inst.sz) / 3;
        inst.sx = even; inst.sy = even; inst.sz = even;
      }
      inst.sx *= base; inst.sy *= base; inst.sz *= base;
      // A close-up never reaches the lens, for any copy (a small model stays further back).
      const size = Math.max(inst.sx, inst.sy, inst.sz);
      const safeTz = Math.min(nearCap, nearestTz(size, skinned));
      inst.tz = Math.min(inst.tz, safeTz);
      if (placement !== 'center') {
        const { halfW, halfH } = frustumHalf(inst.tz, aspect);
        inst.tx = spot.x * halfW + inst.tx * spot.keep;
        inst.ty = spot.y * halfH + inst.ty * spot.keep;
      }
      if (passNow && slot === 0) closeupInstance(inst, passNow, closeup, safeTz, size, aspect, skinned);
    }
    const fovBoost = Math.min(MODEL3D_FOV_BOOST_MAX, Math.max(0, ...instances.map((inst) => inst.fovBoost || 0)));
    perspective(proj, MODEL3D_FOV_DEG + fovBoost, aspect, 0.1, 60);
    const styleIndex = MODEL3D_STYLES[params.style]?.index ?? 0;
    const morphIndex = MODEL3D_MORPHS[params.morph]?.index ?? 0;
    const multiSkin = skinned && instances.length > 1;
    let bones = null;
    if (skinned) {
      rigTime = (rigTime + dt) % 3600;
      if (dt > 0) rigBeats = Number.isFinite(bars) ? beats : rigFallbackBeats;
      rigOptions.mode = params.rigMode;
      rigOptions.energy = params.rigEnergy;
      rigOptions.time = rigTime;
      rigOptions.dt = dt;
      rigOptions.audio = audio;
      rigOptions.beat = beat;
      rigOptions.thump = thump;
      rigOptions.tempoFactor = tempo;
      rigOptions.beats = rigBeats;
      rigOptions.vigor = musicVigor(params.music);
      rigOptions.section = params.music?.sectionState;
      rigOptions.buildAmount = params.music?.buildAmount;
      rigOptions.dropGlow = params.music?.dropGlow;
      rigOptions.routineOffset = 0;
      bones = multiSkin ? leadBones : evaluateRig(mesh.rig, rigOptions);
    }
    // Rigged and moving (live, a dance, the clip): no morph, so the limbs stay
    // solid; a static or unskinned form morphs in full.
    const morphScale = bones && rigMoving ? MODEL3D_SKIN_MORPH_SCALE : 1;
    Object.assign(last, {
      style: styleIndex, dance: params.dance, morph: morphIndex, spin, beats, tempo, transform: instances[0], transforms: instances, aspect,
      placement, scale: fit, closeup, closeupEnvelope: passNow ? passNow.envelope : 0, skinned, rigMode: skinned ? String(params.rigMode || 'live') : '', bones, morphScale,
    });
    frames += 1;

    gl.bindFramebuffer?.(gl.FRAMEBUFFER, null);
    gl.depthMask?.(true);
    clear();
    gl.enable(gl.DEPTH_TEST ?? 0x0b71);
    gl.depthFunc?.(gl.LEQUAL ?? 0x0203);
    gl.disable(gl.CULL_FACE ?? 0x0b44);
    // Keep the nearest surface, then let the page composite its premultiplied color.
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    for (const entry of attribs) {
      if (entry.at < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
      gl.enableVertexAttribArray(entry.at);
      gl.vertexAttribPointer(entry.at, entry.size, gl.FLOAT, false, 0, 0);
    }
    for (const entry of optional || []) {
      if (entry.at < 0) continue;
      if (entry.active && entry.buffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
        gl.enableVertexAttribArray(entry.at);
        gl.vertexAttribPointer(entry.at, entry.size, gl.FLOAT, false, 0, 0);
      } else {
        // No data: one constant value for every vertex (white, joint 0).
        gl.disableVertexAttribArray?.(entry.at);
        gl.vertexAttrib4f?.(entry.at, entry.constant[0], entry.constant[1], entry.constant[2], entry.constant[3]);
      }
    }
    const u = locations;
    const m4 = (name, value) => { if (u[name]) gl.uniformMatrix4fv(u[name], false, value); };
    const f1 = (name, value) => { if (u[name]) gl.uniform1f(u[name], value); };
    const f3 = (name, a, b, c) => { if (u[name]) gl.uniform3f(u[name], a, b, c); };
    const f4 = (name, a, b, c, d) => { if (u[name]) gl.uniform4f(u[name], a, b, c, d); };
    m4('u_proj', proj);
    m4('u_view', view);
    f1('u_morph', morphIndex);
    f1('u_morph_scale', morphScale);
    f1('u_style', styleIndex);
    f4('u_audio', unit(audio.bass), unit(audio.mid), unit(audio.high), unit(audio.level));
    // w: the beat clock's phase in the beat (the clock itself counts up
    // without end; clamping it read as 1 after the first beat).
    const beatClock = Number(beat.clock);
    f4('u_beat', unit(beat.kick), unit(beat.snare), unit(beat.hat), Number.isFinite(beatClock) ? beatClock - Math.floor(beatClock) : 0);
    f1('u_thump', thump);
    f1('u_trip', (finite(Number(params.trip)) + hue) % 1);
    f1('u_time', finite(Number(state.time)) % 1000);
    const opacity = unit(Number(params.opacity ?? 1));
    const color = mesh.colors ? [1, 1, 1] : (Array.isArray(mesh.color) ? mesh.color : [0.86, 0.86, 0.9]);
    f3('u_base_color', color[0], color[1], color[2]);
    f1('u_skinned', bones ? 1 : 0);
    if (bones && !multiSkin && u.u_bones) gl.uniform4fv(u.u_bones, bones);
    f3('u_cam', 0, 0, MODEL3D_CAMERA_Z);
    // The texture: the playing cover on the Live Album Art model, else the model's own.
    const art = Boolean(mesh.usesArtwork && artReady && artTexture);
    const texture = art ? artTexture : (meshTexture || null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (u.u_tex) gl.uniform1i(u.u_tex, 0);
    f1('u_has_tex', texture ? 1 : 0);
    f1('u_art', art ? 1 : 0);
    f1('u_plain', !texture && !mesh.hasColor && !mesh.usesArtwork ? 1 : 0);
    // Every copy in the same pass, the farthest first.
    const order = instances.length > 1 ? instances.slice().sort((a, b) => a.tz - b.tz) : instances;
    let leadDrawn = false;
    for (const inst of order) {
      if (!(inst.alpha > 0.004)) continue;
      modelMatrix(model, inst);
      m4('u_model', model);
      f1('u_alpha', opacity * inst.alpha);
      f1('u_hue', (hue + (inst.hueShift || 0) + 1) % 1);
      const phase = beats + (inst.phaseShift || 0);
      f1('u_phase', ((phase % 4096) + 4096) % 4096);
      if (multiSkin) {
        rigOptions.routineOffset = inst.slot * 3;
        const pose = evaluateRig(mesh.rig, rigOptions);
        rigOptions.dt = 0; // The section easing and ring spin advance once per frame.
        if (inst.slot === 0) {
          leadBones.set(pose);
          leadDrawn = true;
        }
        if (u.u_bones) gl.uniform4fv(u.u_bones, pose);
      }
      gl.drawArrays(gl.TRIANGLES ?? 4, 0, vertexCount);
    }
    if (multiSkin && !leadDrawn) {
      // Keep the lead pose available even while its copy is faded out.
      rigOptions.routineOffset = 0;
      leadBones.set(evaluateRig(mesh.rig, rigOptions));
    }
    return true;
  }

  return {
    setMesh,
    setArtworkUrl,
    resize,
    draw,
    clear,
    /** The context went: everything made on it is forgotten (made again on the next draw once it is back). */
    contextLost() {
      lost = true;
      attribs = null;
      optional = null;
      program = null;
      locations = null;
      meshTexture = null;
      meshTextureFor = null;
      artTexture = null;
      artReady = false;
      artImage = null;
      meshUploaded = false;
      gl = null;
      failed = false;
      meshTextureVersion += 1;
      artAbort?.abort();
      artAbort = null;
      // The cover loads again on the next setArtworkUrl.
      artUrl = '';
    },
    /** The context is back: the next draw builds everything again. */
    restore() {
      lost = false;
      failed = false;
    },
    destroy() {
      if (destroyed) return;
      release();
      // The context slot is given back at once (3D Off, the tab closed).
      try { gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.(); } catch (_) {}
      artAbort?.abort();
      artAbort = null;
      artImage = null;
      destroyed = true;
      gl = null;
      mesh = null;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    },
    get gl() { return gl; },
    get failed() { return failed; },
    get mesh() { return mesh; },
    get frames() { return frames; },
    get last() { return last; },
    get artReady() { return artReady; },
    get artUrl() { return artUrl; },
    get hasTexture() { return Boolean(meshTexture); },
    get size() { return { width, height }; },
  };
}
