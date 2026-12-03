// Chromatic Lava. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'chromatic_lava',
    label: 'Chromatic Lava',
    category: 'Cosmic',
    description: 'Rising bodies of translucent wax fuse around pools of refracted color.',
    params: fractalParams(['Lava Prism', 'Sunset Wax', 'Electric Berry', 'Emerald Melt']),
    shader: fractalMaterial([
      'db796c 8b76cb 5ec5ad',
      'd76b60 f2bd78 b67395',
      'ab538f 8570d6 e18bac',
      '429c7b a5d587 538f9d',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    float density = 0.0;
    vec2 slope = vec2(0.0);
    for (int i = 0; i < 8; i++) {
        float n = float(i);
        vec2 center = vec2(1.62*sin(2.4*n + 0.39*sin(0.10*t + n)),
                           mod(0.095*t + 1.39*n, 3.6) - 1.8);
        vec2 d = p - center;
        d.y *= 0.83;
        float width = 12.5 + 4.0*cos(n);
        float fade = 1.0-smoothstep(1.42, 1.80, abs(center.y));
        float drop = fade*exp(-width*dot(d, d));
        density += drop;
        slope -= 2.0*width*drop*d*vec2(1.0, 0.83);
    }
    float wax = smoothstep(0.32, 0.54, density);
    vec3 normal = normalize(vec3(-0.44*slope, 1.0));
    float lamp = dot(normal, vec3(-0.48, 0.64, 0.60));
    float rim = exp(-12.0*abs(density - 0.43));
    float chamber = 0.5 + 0.5*cos(2.0*p.x - 0.7*p.y);
    float wall = 0.5 + 0.5*cos(10.5*p.x + 1.2*sin(2.3*p.y - 0.07*t));
    float lens = 0.5 + 0.5*cos(10.0*density - 2.8*normal.x + p.y);
    float relief = mix(0.47 + 0.13*chamber + 0.07*wall, 0.63 + 0.25*lamp + 0.12*lens, wax) + 0.19*rim;
    float phase = 0.09*p.y + 0.12*p.x + 0.31*density + 0.29*normal.x + wax*0.15*lens + 0.017*t;
    vec3 col = enamel(phase, relief, vec3(0.08*wax, 0.075, 0.06*rim));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
