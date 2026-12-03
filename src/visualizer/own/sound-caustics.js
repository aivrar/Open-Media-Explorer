// Sound Caustics. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'sound_caustics',
    label: 'Sound Caustics',
    category: 'Cosmic',
    description: 'Interfering swells refract a web of prismatic light across the pool.',
    params: fractalParams(['Prism Reef', 'Crystal Cyan', 'Amber Pool', 'Amethyst Tide']),
    shader: fractalMaterial([
      '30b9a7 ce78b4 eeb069',
      '3e74b5 71dbdc a6c7eb',
      'c2724c f0ce80 8c925f',
      '7051aa c688c8 6796c2',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    // Two crossing wavefront families focus where their slopes cancel.
    vec2 swell = vec2(sin(3.6*p.y + 0.17*t), cos(2.8*p.x - 0.13*t));
    vec2 q = 4.8*p + 1.25*swell;
    float slopeA = sin(q.x + 0.38*q.y) + 0.64*cos(1.2*q.y - 0.12*t);
    float slopeB = sin(q.y - 0.42*q.x) + 0.70*cos(q.x + 0.15*t);
    float web = exp(-3.8*min(abs(slopeA), abs(slopeB)));
    float rim = exp(-6.0*min(abs(slopeA - 0.21), abs(slopeB + 0.18)));
    float pool = 0.5 + 0.5*cos(1.2*p.y + swell.y);
    float relief = 0.45 + 0.14*pool + 0.39*web + 0.11*rim;
    float phase = 0.18*slopeA - 0.14*slopeB + 0.27*rim + 0.11*web + 0.02*t;
    vec3 col = enamel(phase, relief, vec3(0.08, 0.09*web, 0.065*rim));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
