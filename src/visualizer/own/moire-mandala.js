// Moire Mandala. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'moire_mandala',
    label: 'Moire Mandala',
    category: 'Patterns',
    description: 'Counter-rotating wave sources weave a radial interference window',
    params: fractalParams(['Rose Window', 'Electric Teal', 'Magenta Gold', 'Arctic Moire']),
    shader: fractalMaterial([
      'b7356b 7a65c5 eca451',
      '137477 4de4c8 2567bf',
      'b32d88 e5a139 f06b80',
      '3d6ea7 77d4d9 b5b5ec',
    ]) + `
float lattice(vec2 p, float turnAngle, float frequency) {
    vec2 q = turn(turnAngle)*p;
    // Two opposed pairs of sources. Summing distances as waves makes
    // smooth interference fringes even where a source crosses the origin.
    vec2 source = vec2(0.48,0.0);
    return 0.25*(cos(frequency*length(q-source))+cos(frequency*length(q+source))+
                 cos(frequency*length(q-source.yx))+cos(frequency*length(q+source.yx)));
}
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    float k = 41.0+2.0*sin(0.13*t);
    float a = lattice(p, 0.075*t, k);
    float b = lattice(p,-0.050*t+0.39,k*0.89);
    // The product carries frequencies up to 2*k. Fade that component
    // before the pixel footprint reaches Nyquist, on either GL version.
    float footprint = 2.0/(max(1.0,u_resolution.y)*u_scale);
    float low = 1.0-smoothstep(0.8,3.0,k*footprint);
    float fine = 1.0-smoothstep(0.8,3.0,2.0*k*footprint);
    float fringe = a*b*fine;
    float relief = 0.44+0.21*(a+b)*low+0.29*fringe;
    float phase = 0.13*length(p)+0.36*(a-b)*low+0.20*fringe+0.022*t;
    vec3 col = enamel(phase, relief, vec3(0.040,0.030,0.027*low*a));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
