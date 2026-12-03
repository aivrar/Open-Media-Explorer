// Arabesque Infinity. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'arabesque_infinity',
    label: 'Arabesque Infinity',
    category: 'Patterns',
    description: 'Continuous self-similar zoom through interlocking sacred scrollwork and spiral rosettes',
    params: fractalParams(['Byzantine Gold', 'Indigo Tile', 'Saffron Rose', 'Teal Mosaic']),
    shader: fractalMaterial([
      'c9962b f2d98a 7a2a3a',
      '23308a 4f7fd6 d8c27a',
      'f0a020 e0566e 7a2f6b',
      '15807a 6fd0c0 c78a3a',
    ]) + `
vec2 rosette(vec2 q, float aa, float t) {
    vec2 id = floor(q);
    vec2 c = fract(q) - 0.5;
    // Neighbouring tiles swirl in opposite senses, like meshing gears.
    float sense = mod(id.x + id.y, 2.0) < 0.5 ? 1.0 : -1.0;
    float cr = max(length(c), 1e-4);
    float ca = safeAtan(c);
    float arm = 0.5 + 0.5*cos(6.0*ca + sense*(7.0*log(cr) - 0.48*t));
    // Log spirals pack tighter towards the hub; flatten them before they alias.
    arm = mix(0.45, arm, smoothstep(2.5*aa, 6.0*aa, cr));
    float rim = abs(cr - 0.33 - 0.04*cos(6.0*ca));
    float corner = abs(length(abs(c) - 0.5) - 0.17);
    float lines = min(rim, corner);
    float crest = 1.0 - smoothstep(0.012, 0.012 + 1.5*aa, lines);
    float groove = smoothstep(0.012, 0.07 + aa, lines);
    float inside = 1.0 - smoothstep(0.33, 0.33 + aa, cr);
    float relief = 0.03 + groove*(0.10 + 0.50*arm*arm*inside) + 0.82*crest;
    return vec2(clamp(relief, 0.0, 1.0), 0.18*arm*inside + 0.25*crest + 0.08*sense);
}
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    float px = 2.0/(max(u_resolution.y, 1.0)*max(u_scale, 0.1));
    // Three octaves a third of a cycle apart. sin^2 windows at those offsets
    // always sum to 1.5, so the blend stays even as each layer is retired.
    float zoom = 0.016*t;
    float relief = 0.0, phase = 0.0;
    for (int k = 0; k < 3; k++) {
        float fk = float(k);
        float s = fract(zoom + fk/3.0);
        float wgt = sin(3.141593*s);
        wgt *= wgt;
        float mul = 1.35*exp2(2.6*(1.0 - s));
        vec2 q = turn(0.9*s + 2.1*fk)*p*mul + vec2(0.5);
        vec2 layer = rosette(q, px*mul, t);
        // Average unresolved tile engraving instead of widening every ridge
        // until its bright crest fills the tile.
        layer = mix(layer,vec2(0.38,0.15),smoothstep(0.035,0.16,px*mul));
        relief += wgt*layer.x;
        phase += wgt*(layer.y + 0.33*fk);
    }
    relief /= 1.5;
    phase /= 1.5;
    // Restore figure-ground drama lost in the blend.
    relief = 0.02 + 0.98*smoothstep(0.06, 0.78, relief);
    phase += 0.12*length(p) + 0.018*t;
    vec3 col = enamel(phase, relief, vec3(0.010, 0.012, 0.008));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
