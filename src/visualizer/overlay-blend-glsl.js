/**
 * The blended overlay's graphics pass (moved out of fx-chain.js, which
 * re-exports all of it): the blend modes' numbers and strengths, the shader
 * that lays one overlay's blend sheet on the picture, and the same sums in
 * JavaScript for the tests (overlayColourBlend, overlayTint).
 */

import { OVERLAY_EXTRA_BLENDS_RELEASED } from './overlay-catalog.js';

/** The blend modes' numbers in OVERLAY_BLEND_SRC (overlay-catalog.js OVERLAY_BLENDS). */
export const OVERLAY_MODE_INDEX = Object.freeze({
  add: 0, screen: 1, multiply: 2, soft: 3, difference: 4, lighten: 5, colour: 6,
});
/** How far each blend mode may go (its share of the overlay's own alpha):
 *  Difference and Multiply can turn a bright overlay over a bright scene into
 *  a large step of light, so they are held lower (measured, the overlay
 *  flash check). */
export const OVERLAY_MODE_STRENGTH = Object.freeze({
  add: 1, screen: 1, multiply: 0.8, soft: 1, difference: 0.6, lighten: 1, colour: 1,
});
/** The most the overlay bends the scene: uv offset per unit of the overlay's
 *  luminance slope (a share of the picture). */
export const OVERLAY_BEND_MAX = 0.012;
/** A refracting GPU overlay (shader-overlays.js `refract`): the most its
 *  evalOverlayRefract may shift the scene, each way (uv, a share of the
 *  picture; clamped again in the pass), and the R / B taps' spread along
 *  that shift (its share), so red and blue part a little at the glass's
 *  slopes. The pass scales both by u_refract (overlay-passes.js: the
 *  layer's gain times OVERLAY_REFRACT_SCALE; 0 on a calm scene, one tap). */
export const OVERLAY_REFRACT_MAX = 0.014;
export const OVERLAY_REFRACT_DISPERSION = 0.3;
export const OVERLAY_REFRACT_SCALE = 1;
/** Mask from the scene's luminance: shown where it is between these. */
export const OVERLAY_MASK_EDGES = Object.freeze([0.12, 0.55]);

/** The added blend-ins' lines (overlay-catalog.js OVERLAY_EXTRA_BLENDS), in
 *  the shader while OVERLAY_EXTRA_BLENDS_RELEASED is on; off, it is the
 *  shader as it was before them.
 *  Colour keeps the scene's luma exactly: the overlay's chroma (its colour
 *  less its own luma, which has luma 0) is laid on the scene's luma and,
 *  where that leaves the 0..1 cube, shrunk toward grey just enough to fit
 *  (also luma 0); so mix(s, b, a) has the scene's luma at any a. */
const EXTRA_BLEND_FUNCTIONS = [
  'vec3 colourBlend(vec3 s, vec3 c) {',
  '    float y = luma(s);',
  '    vec3 d = c - vec3(luma(c));',
  '    float k = 1.0;',
  '    if (d.r > 1e-5) k = min(k, (1.0 - y) / d.r); else if (d.r < -1e-5) k = min(k, y / -d.r);',
  '    if (d.g > 1e-5) k = min(k, (1.0 - y) / d.g); else if (d.g < -1e-5) k = min(k, y / -d.g);',
  '    if (d.b > 1e-5) k = min(k, (1.0 - y) / d.b); else if (d.b < -1e-5) k = min(k, y / -d.b);',
  '    return vec3(y) + d * max(k, 0.0);',
  '}',
];
const EXTRA_BLEND_MODES = [
  '    if (u_mode > 5.5) b = colourBlend(s, c);',
  '    else if (u_mode > 4.5) b = max(s, c);',
];

/** The Colour blend-in for one pixel, as its shader computes it (for the
 *  tests): scene `s`, overlay `c` (straight, 0..1). Returns [r, g, b]. */
export function overlayColourBlend(s, c) {
  const luma = (v) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const y = luma(s);
  const yc = luma(c);
  const d = c.map((v) => v - yc);
  let k = 1;
  for (const v of d) {
    if (v > 1e-5) k = Math.min(k, (1 - y) / v);
    else if (v < -1e-5) k = Math.min(k, y / -v);
  }
  return d.map((v) => y + v * Math.max(k, 0));
}

/** One blended overlay (overlay-layer.js blend sheet, uploaded to u_ov,
 *  premultiplied, its top row first) on the picture so far (u_tex).
 *  `extraBlends`: with the held blend-ins (overlayBlendSource).
 *  `gpu`: a GPU overlay's pass instead (overlay-passes.js): { glsl (its
 *  shader-overlays.js text, defining evalShaderOverlay), mode, mask, tint,
 *  refract }. Its colour comes from evalShaderOverlay(v_uv) in place of the
 *  sheet (no texture, no motion uniforms), and the blend mode, mask and tint
 *  are fixed in the text (one program per choice); u_bend stays a uniform
 *  only with `refract`. With `lens` (an overlay that bends the scene behind
 *  it, phase 4B) the scene is read through evalOverlayRefract, three taps
 *  apart for the colours, while u_refract is above 0 (else one tap, as
 *  without). Without `gpu` the text is exactly the sheet's. */
export function overlayBlendSource({ extraBlends = OVERLAY_EXTRA_BLENDS_RELEASED, gpu = null } = {}) {
  return OVERLAY_BLEND_LINES
    .flatMap((line) => {
      if (line === EXTRA_FUNCTIONS_AT) return extraBlends ? EXTRA_BLEND_FUNCTIONS : [];
      if (line === EXTRA_MODES_AT) return extraBlends ? EXTRA_BLEND_MODES : [];
      if (line === SHEET_READ_AT) return gpu ? GPU_READ : SHEET_READ;
      if (line === SHEET_SLOPE_AT) return gpu ? GPU_SLOPE : SHEET_SLOPE;
      if (line === GPU_GLSL_AT) return gpu ? [String(gpu.glsl || '')] : [];
      if (gpu?.lens && Object.prototype.hasOwnProperty.call(LENS_LINES, line)) return LENS_LINES[line];
      if (gpu && Object.prototype.hasOwnProperty.call(GPU_UNIFORMS, line)) return GPU_UNIFORMS[line](gpu);
      if (extraBlends && line === DIFFERENCE_LINE) return [line.replace('    if (', '    else if (')];
      return [line];
    })
    .join('\n');
}

/* ---- A GPU overlay's pass (overlay-passes.js) ---- */
const fixed = (name, value) => [`const float ${name} = ${Number(value).toFixed(1)};`];
/** The sheet's uniforms a GPU overlay's pass leaves out or fixes. */
const GPU_UNIFORMS = Object.freeze({
  'uniform sampler2D u_ov;': () => [],
  'uniform vec2 u_ovsize;': () => [],
  'uniform float u_mode;': (gpu) => fixed('u_mode', OVERLAY_MODE_INDEX[gpu.mode] ?? 0),
  'uniform float u_strength;': (gpu) => [`const float u_strength = ${(OVERLAY_MODE_STRENGTH[gpu.mode] ?? 1).toFixed(2)};`],
  'uniform float u_mask;': (gpu) => fixed('u_mask', gpu.mask === 'bright' ? 1 : (gpu.mask === 'dark' ? 2 : 0)),
  'uniform float u_tint;': (gpu) => fixed('u_tint', gpu.tint ? 1 : 0),
  'uniform float u_bend;': (gpu) => (gpu.refract ? ['uniform float u_bend;'] : fixed('u_bend', 0)),
  'uniform float u_ovmove;': () => [],
  'uniform vec4 u_ovm;': () => [],
  'uniform vec2 u_ovoff;': () => [],
});
const GPU_READ = Object.freeze(['    vec4 o = evalShaderOverlay(v_uv);']);
/** A refracting overlay's lines in place of the sheet's: u_refract, and the
 *  scene read through the glass (its shift clamped to OVERLAY_REFRACT_MAX,
 *  then scaled; red and blue OVERLAY_REFRACT_DISPERSION of it either side
 *  of green). u_refract 0: the one tap the others read. */
const REFRACT_MAX_GLSL = OVERLAY_REFRACT_MAX.toFixed(3);
const LENS_LINES = Object.freeze({
  'uniform float u_gain;': Object.freeze(['uniform float u_gain;', 'uniform float u_refract;']),
  '    vec3 s = texture2D(u_tex, uv).rgb;': Object.freeze([
    '    vec3 s;',
    '    if (u_refract > 0.0) {',
    `        vec2 dv = clamp(evalOverlayRefract(v_uv), vec2(-${REFRACT_MAX_GLSL}), vec2(${REFRACT_MAX_GLSL})) * u_refract;`,
    `        vec2 cv = dv * ${OVERLAY_REFRACT_DISPERSION.toFixed(2)};`,
    '        s = vec3(texture2D(u_tex, clamp(uv + dv + cv, 0.0, 1.0)).r, texture2D(u_tex, clamp(uv + dv, 0.0, 1.0)).g,',
    '            texture2D(u_tex, clamp(uv + dv - cv, 0.0, 1.0)).b);',
    '    } else {',
    '        s = texture2D(u_tex, uv).rgb;',
    '    }',
  ]),
});
// Its slope from the overlay itself (four more evaluations, in the
// "Bend the scene" program only); v_uv runs bottom up, the sheet top down.
const GPU_SLOPE = Object.freeze([
  '        vec2 px = 2.0 / max(u_res, vec2(1.0));',
  '        float gx = luma(evalShaderOverlay(v_uv + vec2(px.x, 0.0)).rgb) - luma(evalShaderOverlay(v_uv - vec2(px.x, 0.0)).rgb);',
  '        float gy = luma(evalShaderOverlay(v_uv - vec2(0.0, px.y)).rgb) - luma(evalShaderOverlay(v_uv + vec2(0.0, px.y)).rgb);',
]);
/** The overlay trip's hue turn (u_ovhue, in turns) of the overlay's own
 *  colour, keeping its luma exactly: a Rodrigues rotation about the grey
 *  axis (1, 1, 1) / sqrt(3), its chroma (the result less its own luma, which
 *  has luma 0) laid on the colour's luma and, where that leaves the 0..1
 *  cube, shrunk toward grey just enough to fit (also luma 0). So every blend
 *  mode that is linear in the overlay (Add, Screen, Colour...) gets the same
 *  light as without the turn. overlayHueTurn is the same in JavaScript. */
const HUE_TURN_FUNCTION = [
  'vec3 hueTurn(vec3 c, float turns) {',
  '    float y = luma(c);',
  '    float an = 6.28318530718 * turns;',
  '    float cs = cos(an);',
  '    float sn = sin(an);',
  '    vec3 k = vec3(0.5773502692);',
  '    vec3 r = c * cs + cross(k, c) * sn + k * dot(k, c) * (1.0 - cs);',
  '    vec3 d = r - vec3(luma(r));',
  '    float m = 1.0;',
  '    if (d.r > 1e-5) m = min(m, (1.0 - y) / d.r); else if (d.r < -1e-5) m = min(m, y / -d.r);',
  '    if (d.g > 1e-5) m = min(m, (1.0 - y) / d.g); else if (d.g < -1e-5) m = min(m, y / -d.g);',
  '    if (d.b > 1e-5) m = min(m, (1.0 - y) / d.b); else if (d.b < -1e-5) m = min(m, y / -d.b);',
  '    return vec3(y) + d * max(m, 0.0);',
  '}',
];

/** The hue turn for one colour `c` ([r, g, b], 0..1) by `turns`, as the
 *  blend shader computes it (for the tests). 0 turns: `c` as it is. */
export function overlayHueTurn(c, turns) {
  if (!turns) return c.slice(0, 3);
  const luma = (v) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const y = luma(c);
  const an = 2 * Math.PI * turns;
  const cs = Math.cos(an);
  const sn = Math.sin(an);
  const k = 1 / Math.sqrt(3);
  const along = k * (c[0] + c[1] + c[2]) * (1 - cs);
  const r = [
    c[0] * cs + k * (c[2] - c[1]) * sn + k * along,
    c[1] * cs + k * (c[0] - c[2]) * sn + k * along,
    c[2] * cs + k * (c[1] - c[0]) * sn + k * along,
  ];
  const yr = luma(r);
  const d = r.map((v) => v - yr);
  let m = 1;
  for (const v of d) {
    if (v > 1e-5) m = Math.min(m, (1 - y) / v);
    else if (v < -1e-5) m = Math.min(m, y / -v);
  }
  return d.map((v) => y + v * Math.max(m, 0));
}
const EXTRA_FUNCTIONS_AT = '<extra blend functions>';
const EXTRA_MODES_AT = '<extra blend modes>';
const SHEET_READ_AT = '<sheet read>';
const SHEET_SLOPE_AT = '<sheet slope>';
const GPU_GLSL_AT = '<gpu overlay glsl>';
const DIFFERENCE_LINE = '    if (u_mode > 3.5) b = abs(s - c);';
// The sheet's colour here (its motion: overlay-motion.js motionUv) ...
const SHEET_READ = Object.freeze([
  '    vec2 ouv = vec2(v_uv.x, 1.0 - v_uv.y);',
  '    if (u_ovmove > 0.5) {',
  '        vec2 q = vec2(v_uv.x - 0.5, 0.5 - v_uv.y) - u_ovoff;',
  '        ouv = vec2(dot(u_ovm.xy, q), dot(u_ovm.zw, q)) + 0.5;',
  '    }',
  '    vec4 o = texture2D(u_ov, ouv);',
]);
// ... and its luminance slope (Bend the scene).
const SHEET_SLOPE = Object.freeze([
  '        vec2 px = 2.0 / max(u_ovsize, vec2(1.0));',
  '        float gx = luma(texture2D(u_ov, ouv + vec2(px.x, 0.0)).rgb) - luma(texture2D(u_ov, ouv - vec2(px.x, 0.0)).rgb);',
  '        float gy = luma(texture2D(u_ov, ouv + vec2(0.0, px.y)).rgb) - luma(texture2D(u_ov, ouv - vec2(0.0, px.y)).rgb);',
]);
const OVERLAY_BLEND_LINES = [
  'uniform sampler2D u_tex;',
  'uniform sampler2D u_ov;',
  'uniform vec2 u_ovsize;',
  'uniform float u_mode;',
  'uniform float u_strength;',
  'uniform float u_mask;',
  'uniform float u_tint;',
  // The least saturation the tint may leave (overlay-catalog.js tintFloor).
  'uniform float u_tintsat;',
  'uniform float u_bend;',
  'uniform float u_gain;',
  // Its motion (overlay-motion.js motionUv): moving 1, the mapping, the shift.
  'uniform float u_ovmove;',
  'uniform vec4 u_ovm;',
  'uniform vec2 u_ovoff;',
  // The overlay trip's hue turn (turns; overlay-trip.js hueOffset): 0 is
  // exactly as before (the turn is skipped).
  'uniform float u_ovhue;',
  'float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
  'float sat(vec3 c) { float hi = max(c.r, max(c.g, c.b)); return hi > 0.0001 ? (hi - min(c.r, min(c.g, c.b))) / hi : 0.0; }',
  'vec3 softLight(vec3 b, vec3 s) {',
  '    vec3 d = mix(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25)));',
  '    return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (d - b), step(vec3(0.5), s));',
  '}',
  ...HUE_TURN_FUNCTION,
  EXTRA_FUNCTIONS_AT,
  GPU_GLSL_AT,
  'void main() {',
  SHEET_READ_AT,
  '    vec2 uv = v_uv;',
  '    if (u_bend > 0.0) {',
  SHEET_SLOPE_AT,
  '        uv = clamp(uv + vec2(gx, -gy) * u_bend, 0.0, 1.0);',
  '    }',
  '    vec3 s = texture2D(u_tex, uv).rgb;',
  '    float a = o.a;',
  '    vec3 c = a > 0.0001 ? clamp(o.rgb / a, 0.0, 1.0) : vec3(0.0);',
  '    if (u_ovhue != 0.0) c = hueTurn(c, u_ovhue);',
  '    if (u_tint > 0.0) {',
  '        vec3 c0 = c;',
  '        vec3 sc = clamp(s / max(max(s.r, max(s.g, s.b)), 0.08), 0.0, 1.0);',
  '        c = mix(c, sc * max(c.r, max(c.g, c.b)), u_tint);',
  // Back towards its own colour until saturated enough (twice: the second
  // step corrects the first where the two colours peak in other channels).
  '        float so = sat(c0);',
  '        for (int i = 0; i < 2; i++) {',
  '            float st = sat(c);',
  '            if (st < u_tintsat && so > st) c = mix(c, c0, clamp((u_tintsat - st) / (so - st), 0.0, 1.0));',
  '        }',
  '    }',
  '    if (u_mask > 0.5) {',
  `        float m = smoothstep(${OVERLAY_MASK_EDGES[0].toFixed(2)}, ${OVERLAY_MASK_EDGES[1].toFixed(2)}, luma(s));`,
  '        a *= u_mask > 1.5 ? 1.0 - m : m;',
  '    }',
  '    a *= u_gain * u_strength;',
  '    vec3 b = c;',
  EXTRA_MODES_AT,
  DIFFERENCE_LINE,
  '    else if (u_mode > 2.5) b = softLight(s, c);',
  '    else if (u_mode > 1.5) b = s * c;',
  '    else if (u_mode > 0.5) b = 1.0 - (1.0 - s) * (1.0 - c);',
  '    gl_FragColor = vec4(mix(s, b, a), 1.0);',
  '}',
];
export const OVERLAY_BLEND_SRC = overlayBlendSource();

/** The blend pass's "Scene colours" for one pixel, as its shader computes it
 *  (for the tests): overlay colour `c` (straight, 0..1) tinted by scene
 *  colour `s` at `tint` (0 or 1), its saturation kept at `floor` or more
 *  where the overlay's own colour had that much. Returns [r, g, b]. */
export function overlayTint(c, s, tint, floor = 0) {
  if (!(tint > 0)) return c.slice(0, 3);
  const satOf = (v) => { const hi = Math.max(v[0], v[1], v[2]); return hi > 0.0001 ? (hi - Math.min(v[0], v[1], v[2])) / hi : 0; };
  const top = Math.max(s[0], s[1], s[2], 0.08);
  const hi = Math.max(c[0], c[1], c[2]);
  const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
  let out = mix(c, s.map((x) => Math.max(0, Math.min(1, x / top)) * hi), tint);
  const so = satOf(c);
  for (let i = 0; i < 2; i += 1) {
    const st = satOf(out);
    if (st < floor && so > st) out = mix(out, c, Math.max(0, Math.min(1, (floor - st) / (so - st))));
  }
  return out.slice(0, 3);
}
