// Julia Morph. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'julia_morph',
    label: 'Julia Morph',
    category: 'Fractals',
    description: 'A continuous cardioid and period-two tour woven from Julia orbit ribbons',
    params: fractalParams(['Rainbow Silk', 'Electric Violet', 'Fire Opal', 'Oceanic']),
    shader: fractalMaterial([
      'ff525c 4dd7a1 6355df',
      '741ac9 da54f8 3c70ef',
      'df4825 ffbe55 c64294',
      '164c96 49d8d2 43976a',
    ], { warp: 0 }) + `
void main() {
    float t = u_time + seedPhase();
    // Both boundaries meet at -3/4. Ease the angular velocity to zero
    // at the join, so changing from the cardioid to the bulb is seamless.
    float creep = 0.08 * clamp(u_trip.w, 0.0, 1.0) * sin(0.55 * u_trip.x);
    float tour = mod(t * 0.014 + creep, 2.0);
    float a = 6.2831853 * smoothstep(0.0, 1.0, fract(tour));
    vec2 unit = vec2(cos(a), sin(a));
    vec2 c;
    if (tour < 1.0) {
        c = -0.5*unit - 0.25*vec2(cos(2.0*a), sin(2.0*a));
    } else {
        c = vec2(-1.0, 0.0) + 0.25*vec2(unit.x, -unit.y);
    }
    vec2 z = turn(0.06*sin(t*0.07)) * plane(v_uv) * (1.17 * (1.0 + 0.07 * clamp(u_trip.w, 0.0, 1.0) * sin(0.35 * u_trip.x)));
    float trap = 2.0, braid = 0.0, age = 0.0;
    for (int i = 0; i < 56; i++) {
        z = vec2(z.x*z.x-z.y*z.y, 2.0*z.x*z.y) + c;
        float r2 = dot(z,z);
        if (r2 > 16.0) break;
        float filament = abs(r2 - 0.58) + 0.13*abs(z.x + z.y);
        trap = min(trap, filament);
        braid += 1.0 / ((1.0 + 15.0*filament) * (1.0 + 0.19*float(i)));
        age += 1.0;
    }
    float smoothAge = age + 1.0 - log2(max(1.0, log(max(2.0, length(z)))));
    float thread = exp(-8.0 * trap);
    float phase = 0.065*smoothAge + 0.43*braid + 0.08*sin(4.0*braid) + 0.02*t;
    vec3 col = enamel(phase, 0.24 + 0.34*thread + 0.18*cos(0.87*smoothAge + braid),
                      vec3(0.06, 0.10*thread, 0.08*cos(4.0*braid)));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
