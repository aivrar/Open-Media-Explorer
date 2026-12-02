// Mirror Corridor. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'mirror_corridor',
    label: 'Mirror Corridor',
    category: 'Optical',
    description: 'Bevelled neon hexagons recede into an infinite mirrored arcade',
    params: fractalParams(['Synth Arcade', 'Ultraviolet', 'Emerald Vault', 'Sunset Mirror']),
    shader: fractalMaterial([
      'dd338d 2388e1 56efd1',
      '5834aa b758ff 545bd3',
      '116951 4dc79a c2b55f',
      'e16a64 ffaf52 8457aa',
    ]) + `
void main() {
    float t = u_time+seedPhase();
    vec2 p = plane(v_uv) - 0.12*vec2(sin(0.11*t),cos(0.13*t));
    float a = safeAtan(p);
    float sector = mod(a+0.523599,1.047198)-0.523599;
    float hexRadius = max(0.012,length(p)*cos(sector));
    float depth = -log(hexRadius)*2.9+0.23*t;
    float frame = abs(fract(depth)-0.5);
    float bevel = 1.0-smoothstep(0.025,0.155,frame);
    float inset = 1.0-smoothstep(0.01,0.055,abs(frame-0.205));
    float rail = smoothstep(0.44,0.52,abs(sector));
    float nearWall = smoothstep(0.023,0.085+15.0/max(u_resolution.y,1.0),hexRadius);
    float relief = mix(0.21,0.15+0.53*bevel+0.17*inset+0.14*rail,nearWall);
    float phase = 0.24*depth + 0.18*cos(3.0*a)+0.26*bevel+0.023*t;
    vec3 col = enamel(phase, relief, vec3(0.12,0.06*nearWall,0.045));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
