// Opalescent Ferrofluid. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'ferrofluid_bloom',
    label: 'Opalescent Ferrofluid',
    category: 'Optical',
    description: 'Radial crowns of magnetic liquid ripple under an opalescent film',
    params: fractalParams(['Oil Slick', 'Obsidian Prism', 'Copper Sheen', 'Cobalt Pearl']),
    shader: fractalMaterial([
      '255ac3 e84593 76ce61',
      '3a3150 8b63cc 27a9a0',
      'bf6440 dfb36b 488987',
      '2554ad 64bde5 a995d5',
    ]) + `
float liquid(vec2 p, float t) {
    float r = length(p), a = safeAtan(p);
    float radial = 12.0*r - 0.52*sin(0.29*t);
    float crown = 0.5+0.5*cos(radial);
    float spokes = 0.5+0.5*cos(10.0*a + 1.6*sin(radial*0.5));
    float spike = crown*spokes;
    return 0.18*exp(-2.0*r*r) + smoothstep(0.02,0.23,r)*exp(-0.85*r*r)*
           (0.35*spike*spike*spike + 0.12*crown);
}
void main() {
    float t = u_time+seedPhase();
    vec2 p = turn(0.08*t)*plane(v_uv);
    float height = liquid(p,t);
    vec2 e = vec2(max(0.004, 2.0/max(1.0,u_resolution.y)),0.0);
    vec2 grad = vec2(liquid(p+e.xy,t)-liquid(p-e.xy,t), liquid(p+e.yx,t)-liquid(p-e.yx,t));
    vec3 n = normalize(vec3(-grad,2.0*e.x));
    vec3 reflection = reflect(vec3(0.0,0.0,-1.0),n);
    float strip = pow(0.5+0.5*cos(6.5*reflection.y + 2.0*reflection.x), 8.0);
    float relief = 0.19+0.39*height+0.34*strip+0.14*n.z;
    float phase = 0.43*reflection.x+0.29*reflection.y+0.65*height+0.022*t;
    // Concentrate pigment travel on the raised crowns.
    float pigmentResponse = 0.10 + 0.90*smoothstep(0.02,0.20,height);
    vec3 col = enamel(phase, relief, pigmentResponse*vec3(0.11,0.07*n.z,0.045));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
