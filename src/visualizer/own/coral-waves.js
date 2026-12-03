// Coral Waves. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'coral_waves',
    label: 'Coral Waves',
    category: 'Cosmic',
    description: 'Fans of branching coral bend in the current as color travels up each tip.',
    params: fractalParams(['Neon Coral', 'Abyssal Bloom', 'Tangerine Reef', 'Turquoise Kelp']),
    shader: fractalMaterial([
      '4ec5bf d974ab e1bd71',
      '635a9a b68ec9 4fabb5',
      'df874e e6bc73 c27483',
      '388d84 7cd5bc a5b574',
    ]) + `
float branch(vec2 p, vec2 root, vec2 tip) {
    vec2 stem = tip - root;
    float h = clamp(dot(p-root, stem)/dot(stem, stem), 0.0, 1.0);
    return length(p-root-h*stem);
}
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    float fronds = 0.0;
    float tips = 0.0;
    for (int i = 0; i < 2; i++) {
        float layer = float(i);
        vec2 q = p*(1.0 + 0.62*layer);
        q.y += 0.88 + 0.34*layer;
        q.x += layer*0.68 - 0.13*q.y*sin(0.23*t + 1.7*q.y + layer);
        float colony = floor(q.x/1.6 + 0.5);
        q.x -= 1.6*colony;
        q.y /= 0.97 + 0.20*sin(3.2*colony + layer);
        q.x -= 0.08*q.y*q.y*sin(2.6*colony + layer + 0.14*t);
        float stem = branch(q, vec2(0.0), vec2(0.0, 1.30));
        float bud = length(q - vec2(0.0, 1.30));
        // Fold symmetric limbs around the trunk and each secondary fork.
        vec2 arm = vec2(abs(q.x), q.y);
        for (int j = 0; j < 5; j++) {
            float n = float(j);
            vec2 base = vec2(0.0, 0.12 + 0.22*n);
            vec2 limb = vec2(0.53 - 0.08*n, 0.35);
            stem = min(stem, branch(arm, base, base+limb));
            for (int k = 1; k < 4; k++) {
                float h = float(k)*0.24;
                vec2 fork = base + h*limb;
                vec2 end = fork + vec2(0.035, 0.21 - 0.09*h);
                stem = min(stem, branch(arm, fork, end));
                vec2 tuft = vec2(0.055, 0.072);
                vec2 twig = vec2(abs(arm.x-end.x), arm.y-end.y);
                stem = min(stem, branch(twig, vec2(0.0), tuft));
                bud = min(bud, length(twig-tuft));
            }
        }
        fronds += exp(-44.0*stem)/(1.0 + layer);
        tips += exp(-32.0*bud)/(1.0 + layer);
    }
    float tide = 0.5 + 0.5*sin(2.5*p.y + 1.6*p.x - 0.13*t);
    float relief = 0.48 + 0.16*tide + 0.31*fronds + 0.21*tips;
    float phase = 0.19*p.y - 0.13*p.x + 0.27*tips + 0.18*tide + 0.18*fronds;
    vec3 col = enamel(phase, relief, vec3(0.08*tide, 0.07, 0.06*min(tips, 1.0)));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
