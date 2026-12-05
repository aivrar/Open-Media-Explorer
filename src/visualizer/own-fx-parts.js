import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from './shader-math.js';

/* The shared parts of the native passes (own-fx.js, own-fx-extra.js): the
 * pass schema and the GLSL helpers they are built from. */

// Native passes use the same uniforms and parameter schema as the post chain.
export const number = (label, min, max, value, step = 0.01) => ({ label, min, max, default: value, step });
export const mode = (options) => ({ label: 'Mode', type: 'select', options, min: 0, max: options.length - 1, default: 0, step: 1 });
const mixParam = number('Mix', 0, 1, 1);

export function pass(name, label, category, controls, shader, options = {}) {
  const params = { ...controls, mix: mixParam };
  const uniforms = Object.keys(params).map((key) => 'uniform float u_' + key + ';');
  const src = [
    'uniform sampler2D u_tex;', 'uniform vec2 u_resolution;', 'uniform float u_time;',
    ...uniforms, options.history ? 'uniform sampler2D u_prev;\nuniform float u_fstep;' : '', shader,
  ].join('\n');
  return { name, label, category, params, src, options };
}

export const chroma = LINEAR_COLOUR_GLSL + `
vec3 sampleLinear(vec2 uv) { return srgbToLinear(texture2D(u_tex, uv).rgb); }
vec3 atLuminance(vec3 pigment, float y) { return fitChroma(pigment - dot(pigment, w), y); }
`;

// The post chain uses GL_LINEAR on sRGB-encoded RGBA textures. Fetch exact
// texel centres so fractional displacements blend the decoded colours.
export const bilinear = `
vec3 sampleLinearBilinear(vec2 uv) {
    vec2 pixel = uv * u_resolution - 0.5;
    vec2 centre = floor(pixel) + 0.5;
    vec2 weight = fract(pixel);
    vec3 a = sampleLinear(centre / u_resolution);
    vec3 b = sampleLinear((centre + vec2(1.0, 0.0)) / u_resolution);
    vec3 c = sampleLinear((centre + vec2(0.0, 1.0)) / u_resolution);
    vec3 d = sampleLinear((centre + vec2(1.0, 1.0)) / u_resolution);
    return mix(mix(a, b, weight.x), mix(c, d, weight.x), weight.y);
}
`;

export const geometry = SAFE_ATAN_GLSL + `
float aspect() { return u_resolution.x / max(1.0, u_resolution.y); }
vec2 texPoint(vec2 p) {
    vec2 uv = 0.5 + p / vec2(aspect(), 1.0);
    return abs(mod(uv + 1.0, 2.0) - 1.0);
}
vec2 screenPoint() { return (v_uv-0.5) * vec2(aspect(), 1.0); }
mat2 rotateBy(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
`;

// A displaced tap, bevel or diffraction ray contributes pigment at the
// original pixel's Rec. 709 luminance. The mix slider also works in linear light.
export const pigmentPass = chroma + `
vec4 compositePigment(vec3 base, vec3 pigment, float coverage) {
    vec3 fitted = atLuminance(pigment, dot(base,w));
    return vec4(linearToSrgb(mix(base, fitted, u_mix*coverage)), 1.0);
}
`;

// Carry a little of the displaced sample's tonal contrast as chroma, so
// a mirror or refraction can still be seen on a monochrome scene.
export const refraction = geometry + pigmentPass + bilinear + `
vec3 refractedInk(vec3 base, vec3 tap) {
    float contrast = dot(tap-base,w);
    return tap + contrast*vec3(0.21,-0.08,0.34);
}
`;
