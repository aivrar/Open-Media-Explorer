// Cosmic Jellyfish. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'cosmic_jellyfish',
    label: 'Cosmic Jellyfish',
    category: 'Cosmic',
    description: 'Fluted bells and streaming tentacles glide through a luminous current.',
    params: fractalParams(['Biolume Sea', 'Astral Rose', 'Electric Blue', 'Golden Drift']),
    shader: fractalMaterial([
      '4c79b5 70dfce 9c88cb',
      'af618d f0acaf 8f80b7',
      '5867bc 55b5df 9dcbf1',
      'c08e54 eed18b 8a85a0',
    ]) + `
// A local bell coordinates the flutes, scalloped lip and seven tentacles.
vec2 medusa(vec2 q, float t) {
    float pulse = sin(0.45*t);
    q.x /= 1.0 + 0.07*pulse;
    vec2 dome = q / vec2(0.47, 0.36 - 0.03*pulse);
    float shell = length(dome);
    float a = safeAtan(dome);
    float flute = 0.5 + 0.5*cos(20.0*a + 1.6*shell);
    float lip = -0.032*(1.0 + cos(30.0*q.x));
    float canopy = (1.0 - smoothstep(0.93, 1.04, shell))*smoothstep(lip-0.025, lip, q.y);
    float edge = exp(-14.0*abs(shell-0.96));
    float ribs = pow(flute, 4.0);
    float membrane = 0.5 + 0.5*cos(10.0*shell - 0.9*flute);
    float bell = canopy*(0.30 + 0.22*ribs + 0.22*membrane + 0.42*edge + 0.28*exp(-22.0*abs(q.y-lip)));
    float arms = 0.0;
    for (int i = 0; i < 7; i++) {
        float n = float(i) - 3.0;
        float reach = 0.72 + 0.26*cos(1.7*n);
        float tail = clamp(-q.y/reach, 0.0, 1.0);
        float axis = 0.11*n*(1.0 - 0.44*tail)
                   + tail*(0.12*sin(7.0*q.y + 0.36*t + 0.48*n) + 0.09*tail);
        float strand = exp(-abs(q.x-axis)*(62.0 + 45.0*tail));
        arms += strand*(1.0-smoothstep(0.69, 1.0, tail))*smoothstep(-0.02, 0.06, -q.y);
    }
    return vec2(bell + 0.59*arms, canopy*(0.33*ribs + 0.27*shell + 0.26*membrane) + 0.45*arms);
}
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    vec2 current = vec2(0.16*sin(0.13*t), 0.12*cos(0.16*t));
    vec2 front = medusa((p - vec2(-0.42, 0.34) - current)*0.88, t);
    vec2 far = medusa((p - vec2(0.84, 0.03) + 0.65*current)*1.55, t + 4.0);
    float sea = 0.5 + 0.5*cos(2.4*p.x - 1.6*p.y + 0.7*sin(2.0*p.y + 0.10*t));
    vec2 siltCell = fract(12.0*p + vec2(0.04*t, 0.08*t)) - 0.5;
    float dust = exp(-15.0*length(siltCell))*(0.5 + 0.5*sin(17.0*p.x + 29.0*p.y));
    float currentLines = 0.5 + 0.5*cos(13.0*p.y + 1.6*sin(3.0*p.x - 0.09*t));
    float relief = 0.49 + 0.14*sea + 0.06*currentLines + 0.21*dust + 0.43*front.x + 0.33*far.x;
    float phase = 0.08*p.x + 0.10*p.y + 0.06*sea + 0.54*front.y - 0.47*far.y + 0.016*t;
    vec3 col = enamel(phase, relief, vec3(0.08, 0.075*sea, 0.07*front.x));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
