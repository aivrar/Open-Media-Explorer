// Inversion Maelstrom. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'inversion_maelstrom',
    label: 'Inversion Maelstrom',
    category: 'Fractals',
    description: 'Iterated circle-inversion currents folding into infinite razor-fine fractal eddies',
    params: fractalParams(['Prismatic Abyss', 'Molten Cobalt', 'Emerald Vortex', 'Solar Enamel']),
    shader: fractalMaterial([
      'e0357f 2bb7d6 8a4dff',
      '1d3fb8 ff7a2e 5fc1ff',
      '0f8f6a 7be3a0 1d5e8c',
      'f5b82e e8562a 7a2fa0',
    ]) + `
// Twist a current around each inversion centre. A finite core bounds its
// inverse-square angular velocity, including at the centre of the eddy.
vec2 eddy(vec2 q, vec2 centre, float twist) {
    vec2 d = q-centre;
    return centre + turn(twist/(1.0+dot(d,d)))*d;
}
float current(vec2 p, float t) {
    vec2 q = turn(0.018*t)*p;
    q = eddy(q,vec2(-1.44,0.18),5.2);
    q = eddy(q,vec2(1.22,-0.36),-4.7);
    q = eddy(q,vec2(0.1,0.24),3.4);
    // A softened circle inversion bends the smaller filaments around
    // their own pole without introducing a singular sample at its centre.
    vec2 pole = q-vec2(-0.4,0.3);
    vec2 inv = pole/(0.26+dot(pole,pole));
    q.y += 0.23*inv.x + 0.12*sin(3.6*inv.y);
    q.y += 0.38*sin(1.9*q.x-0.11*t)+0.17*sin(2.7*q.y+q.x);
    return 12.0*q.y+2.1*q.x-0.48*t;
}
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    float px = 2.0/(u_resolution.y*u_scale);
    float v = current(p,t);
    // Filter each harmonic at its own screen footprint before combining
    // broad velvet folds, enamel ridges and the thin iridescent lip.
    vec2 dv = vec2(current(p+vec2(px,0.0),t),current(p+vec2(0.0,px),t))-v;
    float width = length(dv);
    float bank = cos(v)*(1.0-smoothstep(0.7,2.8,width));
    float curl = cos(2.0*v-0.8)*(1.0-smoothstep(0.7,2.8,2.0*width));
    float thread = cos(4.0*v-1.7)*(1.0-smoothstep(0.7,2.8,4.0*width));
    float relief = clamp(0.40+0.34*bank+0.18*curl+0.10*thread,0.015,1.0);
    float phase = 0.041*v + 0.21*bank + 0.11*curl + 0.012*t;
    vec3 col = enamel(phase,relief,vec3(0.043,0.028,0.017));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
