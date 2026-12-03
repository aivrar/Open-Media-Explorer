// Silk Eddies. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'silk_eddies',
    label: 'Silk Eddies',
    category: 'Patterns',
    description: 'Multi-scale divergence-free curl currents weaving infinite nested liquid-silk swirls',
    params: fractalParams(['Peacock Silk', 'Copper Current', 'Opal Stream', 'Midnight Velvet']),
    shader: fractalMaterial([
      '0f6e8c 2fbf8f c9a23a',
      'b5542a f0a05a 6b2f2a',
      'c7b3e6 8fd6cf f2c6a8',
      '1c2a6b 5a3d9e 2f8fa8',
    ]) + `
vec2 curl(vec2 p, float f, float ph) {
    // Velocity of the stream function sin(f x + ph) sin(f y - ph) / f.
    // It is an exact curl, so the warp neither bunches nor tears the silk.
    vec2 s = sin(f*p + vec2(ph, -ph));
    vec2 c = cos(f*p + vec2(ph, -ph));
    return vec2(s.x*c.y, -c.x*s.y);
}
float silk(vec2 p, float t) {
    // A steady stream carries everything one way.
    p.x -= 0.09*t;
    float f = 1.15;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        mat2 m = turn(0.9*fi + 0.3);
        // Alternate octaves drift in opposite senses: eddies ride eddies.
        float ph = (0.21 + 0.11*fi)*t*(mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);
        for (int j = 0; j < 2; j++) {
            p += (0.40/f)*(curl(m*p, f, ph + 0.9*float(j))*m);
        }
        f *= 2.15;
    }
    return 1.35*p.y + 0.45*sin(1.1*p.x + 0.4*p.y);
}
void main() {
    const float TAU = 6.283185;
    float t = 0.42*u_time + seedPhase();
    float px = 2.0/(max(u_resolution.y, 1.0)*max(u_scale, 0.1));
    vec2 p = plane(v_uv)*1.4;
    float e = 1.4*px;
    float d0 = silk(p, t);
    float dx = silk(p + vec2(e, 0.0), t) - d0;
    float dy = silk(p + vec2(0.0, e), t) - d0;
    // s counts contour bands; gp is how far s moves across one pixel.
    float s = 6.5*d0;
    float gp = 6.5*max(length(vec2(dx, dy)), 1e-5);
    float fs = fract(s);
    float crestPx = min(fs, 1.0 - fs)/gp;
    float crest = 1.0 - smoothstep(0.5, 1.7, crestPx);
    float fine = 1.0 - smoothstep(0.22, 0.55, gp);
    float body = 0.5 + 0.5*cos(TAU*s);
    vec2 n = vec2(dx, dy)/max(length(vec2(dx, dy)), 1e-6);
    float sheen = 0.5 + 0.5*dot(n, vec2(0.6, 0.8));
    float silkRelief = 0.03 + 0.42*pow(body, 3.0)*(0.55 + 0.45*sheen) + 0.50*crest*sheen + 0.12*body;
    float relief = mix(0.32, clamp(silkRelief, 0.02, 1.0), fine);
    float phase = 0.16*d0 + 0.10*body + 0.08*sheen + 0.02*t;
    vec3 col = enamel(phase, relief, vec3(0.08, 0.06, 0.05 + 0.05*crest));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
