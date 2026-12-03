// Stained Vortex. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'stained_vortex',
    label: 'Stained Vortex',
    category: 'Patterns',
    description: 'Counter-turning rose tracery encloses beveled shards of cathedral glass.',
    params: fractalParams(['Rose Cathedral', 'Rainbow Shard', 'Ruby Sapphire', 'Opal Spire']),
    shader: fractalMaterial([
      'b2688e e7b36d 647fb6',
      '6abfa0 c97cb4 deae62',
      'b65474 527bb6 9980bb',
      '81bcb0 d5add1 b7bc85',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    float r = length(p);
    float a = safeAtan(p);
    float petal = cos(8.0*a + 1.8*r - 0.09*t);
    float foil = cos(16.0*a - 1.3*r + 0.07*t);
    // Fold each petal into a pane. Two staggered rows of seeds in
    // pane coordinates give a bevel at their Voronoi bisectors.
    vec2 pane = vec2(2.8*r + 0.32*petal, 1.3*petal + 0.32*foil);
    vec2 cell = floor(pane);
    vec2 local = fract(pane);
    float first = 10.0, second = 10.0;
    float tint = 0.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 offset = vec2(float(x), float(y));
            vec2 id = cell + offset;
            vec2 seed = vec2(0.5) + 0.22*sin(vec2(2.9*id.x + id.y, 1.7*id.y - id.x));
            vec2 delta = offset + seed - local;
            float d = dot(delta, delta);
            if (d < first) {
                second = first;
                first = d;
                tint = sin(dot(id, vec2(2.1, 1.7)));
            } else {
                second = min(second, d);
            }
        }
    }
    float glass = smoothstep(0.01, 0.19, second-first);
    float leading = smoothstep(0.018, 0.065, abs(sin(6.9*r - 0.65*petal)));
    float bevel = exp(-16.0*abs(second-first-0.11));
    float relief = 0.32 + 0.34*glass*leading + 0.11*bevel + 0.075*(1.0 + foil);
    float phase = 0.41*r + 0.24*tint + 0.18*petal + 0.10*glass + 0.014*t;
    vec3 col = enamel(phase, relief, vec3(0.08, 0.07*glass, 0.055*leading));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
