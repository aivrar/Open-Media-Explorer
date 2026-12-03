// Constellation Loom. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'constellation_loom',
    label: 'Constellation Loom',
    category: 'Cosmic',
    description: 'Three drifting star lattices weave luminous warp and weft through space.',
    params: fractalParams(['Celestial Gold', 'Nebula Thread', 'Starlight Ice', 'Neon Weaver']),
    shader: fractalMaterial([
      'd0a34e 6683b2 f1ce8b',
      '905fa6 e697aa 6487c3',
      '76afd8 c5e4da 6479ab',
      '35c9af e074b8 d8ac59',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    vec2 eye = vec2(sin(0.10*t), cos(0.071*t));
    float light = 0.0;
    float silk = 0.0;
    // Project three parallel planes at different depths. Warp and weft
    // follow different axes of the same gently buckled celestial fabric.
    for (int i = 0; i < 3; i++) {
        float z = 1.0 + 0.74*float(i);
        vec2 q = turn(0.48*z)*(p*z + 0.14*eye/z);
        q.x += 0.46*q.y + 0.12*sin(2.0*q.y + z + 0.08*t);
        q.y += 0.14*sin(2.4*q.x - 0.06*t + z);
        vec2 cell = fract(q + 0.5) - 0.5;
        float wire = exp(-38.0*min(abs(cell.x), abs(cell.y)));
        float star = exp(-13.0*length(cell));
        float glint = exp(-68.0*min(abs(cell.x), abs(cell.y)) - 11.0*length(cell));
        float weight = 1.0/z;
        light += weight*(0.19*wire + 0.62*star + 0.22*glint);
        silk += weight*(0.14*cos(6.283185*q.x) + 0.11*sin(6.283185*q.y));
    }
    float sky = 0.5 + 0.5*cos(2.1*p.x - 1.7*p.y + eye.y);
    float relief = 0.48 + 0.14*sky + 0.42*(1.0 - exp(-3.8*light));
    float phase = 0.14*p.x + 0.11*p.y + 0.62*silk + 0.60*light + 0.012*t;
    vec3 col = enamel(phase, relief, vec3(0.07, 0.09*sky, 0.065));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
