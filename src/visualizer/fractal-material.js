import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from './shader-math.js';

// Original material for the eight fractal scenes. Interpolate pigment first,
// then project its chroma into the RGB gamut at the surface's target luminance.
const pigment = (hex) => {
  const channels = hex.match(/../g).map((part) => (parseInt(part, 16) / 255).toFixed(4));
  return 'srgbToLinear(vec3(' + channels.join(', ') + '))';
};

export function fractalMaterial(swatches) {
  const choices = swatches.map((row, i) => {
    const stops = row.split(' ').map(pigment).join(', ');
    return (i < 3 ? 'if (u_palette < ' + (i + 0.5) + ') ' : '') + 'return silkStops(t, ' + stops + ');';
  });
  return `
uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_audio;
uniform float u_palette;
uniform float u_react;
uniform float u_scale;

${LINEAR_COLOUR_GLSL}
${SAFE_ATAN_GLSL}
vec2 plane(vec2 uv) {
    return (2.0 * uv - 1.0) * vec2(u_resolution.x / max(1.0, u_resolution.y), 1.0) / u_scale;
}
mat2 turn(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, s, -s, c);
}
vec3 silkStops(float t, vec3 a, vec3 b, vec3 c) {
    float x = fract(t) * 3.0;
    float f = 0.5 - 0.5 * cos(3.141593 * fract(x));
    if (x < 1.0) return mix(a, b, f);
    if (x < 2.0) return mix(b, c, f);
    return mix(c, a, f);
}
vec3 pigmentAt(float t) {
    ${choices.join('\n    ')}
}
vec3 enamel(float phase, float relief, vec3 bandWeights) {
    float react = clamp(u_react, 0.0, 1.0);
    float bass = clamp(u_audio.x, 0.0, 1.0) * react;
    float mid = clamp(u_audio.y, 0.0, 1.0) * react;
    float high = clamp(u_audio.z, 0.0, 1.0) * react;
    float shift = dot(vec3(bass, mid, high), bandWeights);
    vec3 ink = pigmentAt(phase + shift);
    // Keep the original neutral relief ramp when converting it to linear light.
    float y = srgbToLinear(vec3(0.16 + 0.46 * clamp(relief, 0.0, 1.0))).r;
    return linearToSrgb(fitChroma(1.25 * (ink - dot(ink, w)), y));
}
`;
}

export function fractalParams(options) {
  return [
    { name: 'scale', label: 'Magnification', min: 0.8, max: 1.3, default: 1, step: 0.01 },
    { name: 'react', label: 'Sound Response', min: 0, max: 1, default: 0.65, step: 0.05 },
    { name: 'palette', label: 'Palette', type: 'select', options, default: 0 },
  ];
}
