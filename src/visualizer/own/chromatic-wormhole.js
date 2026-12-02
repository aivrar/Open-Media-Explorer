// Chromatic Wormhole. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'chromatic_wormhole',
    label: 'Chromatic Wormhole',
    category: 'Optical',
    description: 'Prismatic ribs and helical threads spiral down a luminous throat',
    params: fractalParams(['Neon Warp', 'Hyper Violet', 'Solar Drift', 'Aqua Flux']),
    shader: fractalMaterial([
      'ff287c 14cfe9 ae4dff',
      '762bd1 f575fa 274dbe',
      'ffb135 d34660 6e3aaf',
      '13a79e 79ebff 16527e',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv) - 0.13*vec2(sin(0.17*t), cos(0.12*t));
    float r = length(p);
    float depth = -log(max(r, 0.014));
    float a = safeAtan(p) + 0.74*depth + 0.14*t;
    float warp = sin(3.0*a + 0.7*depth);
    float ring = 0.5 + 0.5*cos(21.0*depth + 1.5*t + 1.8*warp);
    float helix = 0.5 + 0.5*cos(9.0*a + 1.3*sin(depth*3.0-t*0.25));
    float ribs = pow(ring, 5.0), threads = pow(helix, 9.0);
    float wall = 0.18 + 0.39*ribs + 0.28*threads + 0.15*ring*helix;
    // Resolve the dense far ribs into the glow of the throat.
    float nearWall = smoothstep(0.025, 0.07+24.0/max(u_resolution.y,1.0), r);
    float relief = mix(0.30+0.62*exp(-38.0*r), wall, nearWall);
    float phase = 0.19*depth + nearWall*(0.21*warp + 0.18*helix) + 0.032*t;
    vec3 col = enamel(phase, relief, vec3(0.13, 0.08*nearWall*warp, 0.046));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
