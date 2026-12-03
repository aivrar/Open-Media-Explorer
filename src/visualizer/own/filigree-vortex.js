// Filigree Vortex. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'filigree_vortex',
    label: 'Filigree Vortex',
    category: 'Optical',
    description: 'An unbroken log-polar descent through counter-swirling sacred arabesque scrolls',
    params: fractalParams(['Gilded Lotus', 'Cyan Filigree', 'Amethyst Scroll', 'Jade Sanctuary']),
    shader: fractalMaterial([
      'd9a53a f4e09a 9c3d2e',
      '1fb5c9 9ce8f0 2b4f9e',
      '8a4fc8 d7a6ef 4a2a7a',
      '1e9a6e a7e3b8 c9a646',
    ]) + `
float scroll(vec2 c, float spin, float aa, float t) {
    // Two interleaved arms: atan/pi climbs by 2 per turn, so the seam closes.
    float cr = length(c);
    float s = 6.0*cr - spin*safeAtan(c)/3.141593 - 0.35*t;
    float d = abs(fract(s) - 0.5)/6.0;
    float line = 1.0 - smoothstep(0.014, 0.014 + aa, d);
    return line*smoothstep(0.14, 0.17 + aa, cr)*(1.0 - smoothstep(0.42, 0.42 + aa, cr));
}
void main() {
    const float TAU = 6.283185;
    float t = 0.66*u_time + seedPhase();
    vec2 p = plane(v_uv);
    float r = max(length(p), 1e-4);
    float px = 2.0/(max(u_resolution.y, 1.0)*max(u_scale, 0.1));
    // Subtracting flow from log(r) dives inward forever with no reset.
    float flow = 0.12*t;
    vec2 lp = vec2(log(r) - flow, safeAtan(p)/TAU);
    // Eight sectors with square cells; aa is one pixel measured in cells.
    vec2 q = vec2(lp.x*8.0/TAU, lp.y*8.0);
    float aa = 1.4*px*8.0/(TAU*r);
    float detail = 1.0 - smoothstep(0.05, 0.22, aa);
    // Counter-sheared lattices: one wide, one twice as fine.
    vec2 qa = vec2(q.x, q.y + 0.9*q.x + 0.045*t);
    vec2 qb = 2.0*vec2(q.x + 0.5, q.y - 0.9*q.x - 0.06*t);
    vec2 ca = fract(qa) - 0.5;
    vec2 cb = fract(qb) - 0.5;
    float sa = scroll(ca, 1.0, aa, t);
    float sb = scroll(cb, -1.0, 2.0*aa, t)*(1.0 - smoothstep(0.025, 0.11, aa));
    float cr = length(ca);
    float petals = 0.5 + 0.5*cos(6.0*safeAtan(ca) + 0.5*t);
    float lotus = 1.0 - smoothstep(0.0, aa, cr - 0.075 - 0.045*petals);
    float halo = exp(-26.0*abs(cr - 0.13 - 0.02*petals));
    float edge = 0.5 - max(abs(ca.x), abs(ca.y));
    float channel = smoothstep(0.0, 0.05 + aa, edge);
    float relief = 0.05 + 0.13*sb*(1.0 - sa) + 0.72*sa + 0.35*halo*(1.0 - lotus) + 0.88*lotus;
    relief = mix(0.03, clamp(relief, 0.0, 1.0), channel);
    relief = mix(0.30, relief, detail);
    // 8 cells times 0.125 is a whole palette turn, so the angular seam is hidden.
    float phase = 0.125*floor(qa.y) + 0.05*q.x + 0.22*lotus + 0.10*sb + 0.08*halo + 0.02*t;
    vec3 col = enamel(phase, relief, vec3(0.07, 0.09*petals, 0.05));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
