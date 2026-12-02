// Nebula Orbit. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'nebula_orbit',
    label: 'Nebula Orbit',
    category: 'Fractals',
    description: 'Prismatic filaments caught in a slow orbit along the Mandelbrot coast',
    params: fractalParams(['Cosmic Prism', 'Ultraviolet', 'Solar Gold', 'Biolume']),
    shader: fractalMaterial([
      '401280 19fed1 ff6168',
      '24075c ae4aff 446dff',
      'a72719 ffcc51 ff7540',
      '034a65 37ffc1 3391dc',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    vec2 coast = vec2(-0.745, 0.148) + 0.028 * vec2(cos(t * 0.038), sin(t * 0.047));
    vec2 c = coast + turn(0.14 * sin(t * 0.026)) * p * (0.118 + 0.045 * cos(t * 0.042));
    vec2 z = vec2(0.0);
    float threads = 0.0, closest = 1.0, age = 0.0;
    float width = 0.021;
    for (int i = 0; i < 56; i++) {
        z = vec2(z.x*z.x - z.y*z.y, 2.0*z.x*z.y) + c;
        float r = length(z);
        if (r > 4.0) break;
        vec2 q = z - vec2(-0.24, 0.19);
        float crossTrap = min(abs(q.x + 0.21*q.y), abs(q.y - 0.21*q.x));
        float ring = abs(r - 0.62);
        // An Archimedean spiral trap, continuous at the angle seam.
        float spiral = abs(fract(r * 2.2 - safeAtan(q) / 6.283185) - 0.5);
        float d = min(ring, min(crossTrap, spiral * 0.45));
        closest = min(closest, d);
        threads += width / (width + d) / (2.0 + 0.25 * float(i));
        age += 1.0;
    }
    float mist = 1.0 - exp(-0.38 * threads);
    float wire = width / (width + 5.0 * closest);
    float phase = 0.27 * threads + 0.009 * age + p.y * 0.12 + t * 0.022;
    vec3 col = enamel(phase, 0.08 + 0.56 * mist + 0.30 * wire, vec3(0.12 * wire, 0.10, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
