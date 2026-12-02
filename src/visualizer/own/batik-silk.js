// Psychedelic Batik. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'batik_silk',
    label: 'Psychedelic Batik',
    category: 'Patterns',
    description: 'Marbled silk currents gather into fine wax-resist veins',
    params: fractalParams(['Indigo Batik', 'Tie-Dye Prism', 'Saffron Silk', 'Peacock Ink']),
    shader: fractalMaterial([
      '233e89 7876c4 e2ac57',
      'ec4398 31c6c2 f5c232',
      'a94824 e99325 fdda83',
      '164c79 20b488 c8a643',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv)*1.65;
    float dye = 0.0, weight = 0.54;
    // Each octave bends the coordinates of the next, like ink dragged
    // through a bath. Rotate the weave to avoid axis-aligned repeats.
    for (int i = 0; i < 4; i++) {
        p += 0.63*sin(p.yx*1.31 + vec2(0.16,-0.11)*t + float(i));
        dye += weight*sin(p.x + 0.72*cos(p.y));
        p = turn(0.88)*p*1.73 + vec2(1.6,-0.9);
        weight *= 0.51;
    }
    float fold = 21.0*dye + 0.16*t;
    float wax = pow(0.5+0.5*cos(fold), 10.0);
    float thread = 0.5+0.5*cos(fold*2.0+0.7);
    float relief = 0.29+0.18*dye+0.35*wax+0.09*thread;
    float phase = 0.69*dye + 0.11*wax + 0.025*t;
    vec3 col = enamel(phase, relief, vec3(0.09,0.075*dye,0.06));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
