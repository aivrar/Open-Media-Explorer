// Aurora Vortex. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'aurora_vortex',
    label: 'Aurora Vortex',
    category: 'Cosmic',
    description: 'Pleated curtains of polar light spiral into a magnetic zenith.',
    params: fractalParams(['Polar Prism', 'Emerald Veil', 'Violet Storm', 'Solar Corona']),
    shader: fractalMaterial([
      '46d1b3 6466c8 e989a3',
      '187663 8ee6a1 469ba8',
      '7851ad d777c0 849cdd',
      'ea824d e9cd73 af577e',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    float r = length(p);
    float a = safeAtan(p);
    float twist = 3.0*a + 5.2*log(1.0 + r) - 0.11*t;
    float pleat = sin(7.0*a + 3.0*r + 0.09*t);
    float front = 0.5 + 0.5*cos(twist + 0.52*pleat);
    float back = 0.5 + 0.5*cos(2.0*twist - 0.7*pleat + sin(r - 0.04*t));
    float rays = 0.5 + 0.5*cos(51.0*a + 3.0*r + 2.6*pleat);
    float curtain = pow(front, 2.5)*(0.65 + 0.35*rays);
    float core = exp(-5.0*r);
    float relief = mix(0.40 + 0.23*back + 0.45*curtain + 0.08*rays*front, 1.0, core);
    float phase = 0.47*r + (1.0-core)*(0.19*front + 0.12*back + 0.09*rays*front) + 0.024*t;
    vec3 col = enamel(phase, relief, vec3(0.09*front, 0.07*back, 0.06*rays));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
