import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from './shader-math.js';

// Original material for the eight fractal scenes. Interpolate pigment first,
// then project its chroma into the RGB gamut at the surface's target luminance.
const pigment = (hex) => {
  const channels = hex.match(/../g).map((part) => (parseInt(part, 16) / 255).toFixed(4));
  return 'srgbToLinear(vec3(' + channels.join(', ') + '))';
};

export function fractalMaterial(swatches, { warp = 1 } = {}) {
  const choices = swatches.map((row, i) => {
    const stops = row.split(' ').map(pigment).join(', ');
    return (i < 3 ? 'if (u_palette < ' + (i + 0.5) + ') ' : '') + 'return silkStops(t, ' + stops + ');';
  });
  return `
uniform float u_time;
uniform vec2 u_resolution;
uniform vec4 u_audio;
uniform vec4 u_trip;
uniform float u_palette;
uniform float u_react;
uniform float u_scale;

${LINEAR_COLOUR_GLSL}
${SAFE_ATAN_GLSL}
vec2 plane(vec2 uv) {
    vec2 p = (2.0 * uv - 1.0) * vec2(u_resolution.x / max(1.0, u_resolution.y), 1.0) / u_scale;
    ${warp ? `// Gentle multi-frequency creep: exactly the plain plane while u_trip is zero.
    float k = 0.025 * clamp(u_trip.w, 0.0, 1.0);
    p += k * vec2(sin(1.7 * p.y + 0.9 * u_trip.x) + 0.5 * sin(3.1 * p.y - 0.6 * u_trip.x + 1.3),
                  sin(1.9 * p.x - 0.8 * u_trip.x) + 0.5 * sin(2.9 * p.x + 0.7 * u_trip.x + 2.1));` : '// Creep warp opted out: this scene bends its own space.'}
    return p;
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
    // Luminance-pinned colour dance: the palette turns with u_trip.y (turns) and
    // leans on the beat; relief alone still sets the luminance below.
    float beatDance = clamp(u_trip.z, 0.0, 1.0);
    float tripHue = u_trip.y + 0.05 * beatDance * sin(6.2831853 * (2.0 * phase + 3.0 * u_trip.y));
    phase += tripHue * clamp(u_trip.w, 0.0, 1.0);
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
