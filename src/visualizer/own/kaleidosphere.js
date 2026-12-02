// Kaleidosphere. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'kaleidosphere',
    label: 'Kaleidosphere',
    category: 'Optical',
    description: 'A rotating crystal globe mirrors a nebula across octahedral facets',
    params: fractalParams(['Crystal Prism', 'Amethyst Orb', 'Amber Facet', 'Glacier Gem']),
    shader: fractalMaterial([
      '328cf6 d94ac8 50dfaa',
      '5a328d cf84e5 8262c4',
      'aa612a f5bf48 ec8652',
      '296e9a 85e0e5 657cc3',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv)/0.87;
    float radius = length(p);
    float z = sqrt(max(0.0,1.0-dot(p,p)));
    vec3 n = vec3(p,z);
    n.yz = turn(0.31+0.11*t)*n.yz;
    n.xz = turn(-0.15*t)*n.xz;
    // Octahedral reflection group: signs and permutations fold all 48
    // spherical triangles onto the chamber x >= y >= z >= 0.
    vec3 f = abs(n);
    if (f.x < f.y) f.xy = f.yx;
    if (f.x < f.z) f.xz = f.zx;
    if (f.y < f.z) f.yz = f.zy;
    float seam = min(f.z, 0.7071*min(f.x-f.y,f.y-f.z));
    float edge = 1.0-smoothstep(0.0,0.028,seam);
    vec2 lens = f.yz + 0.13*sin(5.0*f.zy + 0.12*t);
    float cloud = 0.5+0.5*sin(10.0*lens.x + 2.8*sin(8.0*lens.y-0.16*t));
    float caustic = pow(0.5+0.5*cos(18.0*lens.y + 4.0*cloud),4.0);
    float aa = 3.0/max(1.0,u_resolution.y);
    float globe = 1.0-smoothstep(1.0-aa,1.0+aa,radius);
    float relief = mix(0.09+0.18*exp(-5.0*abs(radius-1.0)),
                       0.17+0.23*z+0.20*cloud+0.22*edge+0.17*caustic,globe);
    float phase = 0.015*t + globe*(0.55*cloud+0.36*f.x+0.12*edge);
    // Keep the beat colour on the facets while the surround cycles with time.
    vec3 col = enamel(phase, relief, globe*vec3(0.040,0.055,0.025));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
