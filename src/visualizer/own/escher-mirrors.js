// Escher Mirrors. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'escher_mirrors',
    label: 'Escher Mirrors',
    category: 'Fractals',
    description: 'Hyperbolic arches and enamel medallions tessellate a mirrored disk',
    params: fractalParams(['Hyperbolic Gold', 'Synth Neon', 'Sapphire Ice', 'Acid Rose']),
    shader: fractalMaterial([
      '464188 ffbd47 bf611b',
      'fb3598 4945ff 35f5dc',
      '143484 49cfff b9d7ff',
      'ec306c acff49 822f9f',
    ], { warp: 0 }) + `
vec2 cmul(vec2 a, vec2 b) {
    return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}
vec2 cdiv(vec2 a, vec2 b) {
    return cmul(a, vec2(b.x, -b.y)) / max(dot(b, b), 1e-6);
}
// A hyperbolic isometry of the Poincare disk: the tiling stays razor sharp.
vec2 mobius(vec2 z, vec2 a) {
    vec2 num = z - a;
    vec2 den = vec2(1.0, 0.0) - cmul(vec2(a.x, -a.y), z);
    return cdiv(num, den);
}
void main() {
    float t = u_time + seedPhase();
    vec2 p = turn(0.045*t) * plane(v_uv) * 0.91;
    float r2 = dot(p,p);
    p /= max(1.0, r2);
    float glide = 0.28 * clamp(u_trip.w, 0.0, 1.0);
    p = mobius(p, glide * vec2(cos(0.5 * u_trip.x), sin(0.5 * u_trip.x)));
    const float wedge = 0.44879895; // pi/7
    const float center = 2.01219217; // circle orthogonal to the unit disk
    const float mirror2 = center * center - 1.0;
    float folds = 0.0;
    for (int i = 0; i < 20; i++) {
        float a = abs(mod(safeAtan(p) + wedge, 2.0*wedge) - wedge);
        p = length(p) * vec2(cos(a), sin(a));
        vec2 q = p - vec2(center, 0.0);
        float d2 = dot(q,q);
        if (d2 >= mirror2 - 0.000001) break;
        p = vec2(center, 0.0) + q * (mirror2 / d2);
        folds += 1.0;
    }
    float rib = min(p.y, abs(dot(p, vec2(sin(wedge), -cos(wedge)))));
    rib = min(rib, abs(length(p - vec2(center, 0.0)) - sqrt(mirror2)));
    float medallion = length((p - vec2(0.17, 0.038)) * vec2(0.8, 1.0));
    float arch = abs(length(p - vec2(0.16, -0.075)) - 0.144);
    float lines = exp(-170.0 * min(rib, min(arch, abs(medallion - 0.027))));
    float parity = mod(folds, 2.0) * 2.0 - 1.0;
    float counter = parity * clamp(u_trip.w, 0.0, 1.0) * (0.12 * sin(6.2831853 * u_trip.y) + 0.07 * clamp(u_trip.z, 0.0, 1.0));
    float phase = 0.09*folds + length(p)*2.9 + 0.12*lines + 0.017*t + counter;
    vec3 col = enamel(phase, 0.22 + 0.49*lines + 0.16*cos(medallion*54.0), vec3(0.12*lines, 0.07, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
