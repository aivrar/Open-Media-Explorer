// Magnetic Basins. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'magnetic_basins',
    label: 'Magnetic Basins',
    category: 'Fractals',
    description: 'Four swaying attractors braid fine lace along their basin boundaries',
    params: fractalParams(['Aurora Silk', 'Psychedelic', 'Molten Opal', 'Deep Lagoon']),
    shader: fractalMaterial([
      '18549d 33e4ab c449ed',
      'e915a2 f7e926 3443ff',
      'a63727 ffaf40 8b80ee',
      '07385e 16bfb5 8ad174',
    ]) + `
vec2 reciprocal(vec2 z) {
    return vec2(z.x, -z.y) / max(dot(z,z), 0.0000001);
}
vec2 pole(float a, float t) {
    return (0.78 + 0.14*cos(2.0*a - t*0.061)) * vec2(cos(a), sin(a));
}
void main() {
    float t = u_time + seedPhase();
    vec2 z = plane(v_uv) * 1.45;
    float a = 0.042*t;
    vec2 a0 = pole(a, t);
    vec2 a1 = pole(a + 1.57 + 0.11*sin(t*0.09), t);
    vec2 a2 = pole(a + 3.25, t);
    vec2 a3 = pole(a + 4.65, t);
    float steps = 0.0, trace = 0.0;
    for (int i = 0; i < 30; i++) {
        // The reciprocal logarithmic derivative gives a Newton step for
        // the polynomial with these four roots, without expanding it.
        vec2 slope = reciprocal(z-a0) + reciprocal(z-a1) + reciprocal(z-a2) + reciprocal(z-a3);
        vec2 delta = reciprocal(slope);
        float d = length(delta);
        if (d < 0.0015) break;
        z -= 0.87 * delta / max(1.0, d / 2.5);
        steps += smoothstep(0.0015, 0.12, d);
        trace += min(d, 1.0) / (1.0 + 0.3*float(i));
    }
    vec4 dist = vec4(length(z-a0), length(z-a1), length(z-a2), length(z-a3));
    vec4 w = 1.0 / (dist*dist + 0.0001);
    float basin = dot(w, vec4(0.0, 0.26, 0.53, 0.78)) / dot(w, vec4(1.0));
    float lace = 0.5 + 0.5*cos(4.1*steps - 2.0*trace);
    vec3 col = enamel(basin + 0.10*steps + 0.045*trace + 0.013*t,
                      0.26 + 0.26*lace + 0.21*smoothstep(4.0, 12.0, steps), vec3(0.09*lace, 0.055, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
