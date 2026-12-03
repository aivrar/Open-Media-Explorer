// Chrono Tapestry. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'chrono_tapestry',
    label: 'Chrono Tapestry',
    category: 'Optical',
    description: 'Concentric parallax layers of counter-flowing iridescent filigree ribbons gliding forward forever',
    params: fractalParams(['Loom of Gold', 'Sapphire Weave', 'Prism Tapestry', 'Ember Silk']),
    shader: fractalMaterial([
      'c8952e f1d58a 6e3b22',
      '1f3f9e 5f9fe8 c8d8f0',
      'e04a8a 3fc0c8 f0c040',
      'b83a1e f08a3a 5a1e3a',
    ]) + `
void main() {
    const float TAU = 6.283185;
    const float LOBES = 24.0;
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    float r = max(length(p), 1e-4);
    float ang = safeAtan(p);
    float px = 2.0/(max(u_resolution.y, 1.0)*max(u_scale, 0.1));
    // Distance mist: a faint current streaming out of the vanishing point.
    float mist = (0.5 + 0.5*sin(4.0*log(r) - 0.9*t + 3.0*ang))*smoothstep(0.02, 0.25, r);
    float relief = 0.03 + 0.07*mist + 0.08*exp(-9.0*r);
    float phase = 0.45 + 0.06*log(r);
    // The outer loom uses continuous radius so the scrolls reach either
    // edge even at the widest aspect. Each repeat carries two braided wires.
    float loom = 2.0*r - 0.048*t;
    float petals = 20.0*ang + 0.07*t;
    float braid = 0.21*cos(petals) + 0.05*cos(2.0*petals);
    vec2 wires = abs(fract(vec2(loom-braid,loom+braid)+0.5)-0.5);
    float wireAA = px*(2.0+6.2/r);
    float wiresLit = 1.0-smoothstep(0.012,0.048+wireAA,min(wires.x,wires.y));
    float selvedge = 1.0-smoothstep(0.01,0.037+2.0*px,abs(fract(loom)-0.5));
    float outer = smoothstep(0.55,1.45,r);
    relief += outer*(0.04+0.30*wiresLit+0.19*selvedge);
    phase += outer*(0.08*sin(petals)+0.19*wiresLit);
    // Six rings sorted far to near. As F passes a whole number every ring
    // steps up one slot and keeps its identity, so the glide never resets.
    float F = 0.065*t;
    float base = fract(F), lead = floor(F);
    for (int k = 0; k < 6; k++) {
        float d = (float(k) + base)/6.0;
        float id = float(k) - lead;
        float depth = 1.0 - 0.88*d;
        float wide = 0.16/depth;
        float b = (r - 0.30/depth)/wide;
        float sense = mod(id, 2.0) < 0.5 ? 1.0 : -1.0;
        float u = (ang + sense*0.032*t + 0.7*id)*LOBES/TAU;
        float aaU = px*LOBES/(TAU*r), aaV = px/wide;
        vec2 c = vec2(fract(u) - 0.5, b);
        float wave = 0.28*sin(3.141593*u + sense*0.8*t);
        float rib = min(abs(b - wave), abs(b + wave));
        float crest = 1.0 - smoothstep(0.025, 0.025 + 2.0*aaV, rib);
        float groove = smoothstep(0.025, 0.10 + 2.0*aaV, rib);
        float edge = 0.47 - 0.05*(0.5 + 0.5*cos(TAU*u));
        float rim = 1.0 - smoothstep(0.0, 0.03 + 2.0*aaV, abs(abs(b) - edge + 0.04));
        float eye = length(c*vec2(1.0, 2.0)) - 0.2;
        float eyeRing = 1.0 - smoothstep(0.0, 0.04 + 2.0*max(aaU, aaV), abs(eye));
        float lace = 0.03 + 0.24*groove + 0.66*crest + 0.40*rim + 0.36*eyeRing*groove;
        // Fine lace fades to its average before the cells drop under a pixel.
        lace = mix(0.30, clamp(lace, 0.0, 1.0), 1.0 - smoothstep(0.08, 0.25, max(aaU, aaV)));
        lace = mix(0.06, lace, smoothstep(0.0, 0.55, d));
        float alpha = 1.0 - smoothstep(edge - aaV, edge + aaV, abs(b));
        alpha *= smoothstep(-aaU, aaU, eye);
        alpha *= smoothstep(0.0, 0.14, d)*(1.0 - smoothstep(0.84, 1.0, d));
        relief = mix(relief, lace, alpha);
        phase = mix(phase, 0.13*id + 0.30*crest + 0.12*b + 0.10*rim, alpha);
    }
    phase += 0.015*t;
    vec3 col = enamel(phase, relief, vec3(0.019, 0.022, 0.016));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
