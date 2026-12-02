// Apollonian Glass. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'apollonian_glass',
    label: 'Apollonian Glass',
    category: 'Fractals',
    description: 'Nested stained glass with beveled jewel rims and lead seams',
    params: fractalParams(['Cathedral Jewel', 'Electric Cyan', 'Sunset Ruby', 'Emerald Prism']),
    shader: fractalMaterial([
      '8f0e58 ffd557 0cbead',
      '124198 38f6ff 7d6de8',
      '8c134c ff7654 d99f29',
      '095645 91f564 3686da',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = turn(t * 0.027) * plane(v_uv) * 0.83;
    float radius = length(p);
    // Reflect the annulus outside the gasket into its unit disk.
    p /= max(1.0, dot(p,p));
    float edge = 0.0, depth = 0.0;
    const float dual = 0.26794919;
    for (int i = 0; i < 19; i++) {
        float r = length(p);
        if (r >= 1.0) { edge = 1.0 - 1.0 / r; break; }
        float a = abs(mod(safeAtan(p) + 1.04719755, 2.09439510) - 1.04719755);
        p = r * vec2(cos(a), sin(a));
        // Three tangent equal circles inside the bounding circle. Each gap
        // reflects into a larger gap in one of the four orthogonal mirrors.
        float tile = length(p - vec2(dual, 0.46410162)) / 0.46410162;
        if (tile <= 1.0) { edge = 1.0 - tile; break; }
        if (r < dual) {
            p *= dual * dual / max(dot(p,p), 0.00000001);
        } else {
            vec2 q = p - vec2(2.0, 0.0);
            p = vec2(2.0, 0.0) + 3.0 * q / dot(q,q);
        }
        depth += 1.0;
    }
    float glass = smoothstep(0.012, 0.10, edge);
    float rim = exp(-22.0 * abs(edge - 0.16));
    float wave = radius * 0.82 - t * 0.028;
    float phase = depth * 0.213 + 0.43 * edge + wave;
    vec3 col = enamel(phase, glass * (0.34 + 0.34 * edge + 0.29 * rim), vec3(0.06, 0.07 * radius, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
