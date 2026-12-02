// Mobius Infinity. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'mobius_infinity',
    label: 'Mobius Infinity',
    category: 'Optical',
    description: 'Two endless, half-twisted ribbons catch bands of thin-film colour',
    params: fractalParams(['Prismatic Ribbon', 'Silver Opal', 'Sunset Twist', 'Cyber Jade']),
    shader: fractalMaterial([
      'ff507e 24c99d 715aff',
      '8fadc4 d3bcd6 6b95a5',
      'e45956 ffad50 8550b5',
      '18b281 77dfc9 215f83',
    ]) + `
float ribbon(vec3 p, float radius, float offset) {
    // A half turn around the ring closes because its cross section is symmetric.
    vec2 section = turn(0.5*safeAtan(p.xy)+offset) * vec2(length(p.xy)-radius, p.z);
    vec2 edge = abs(section) - vec2(0.21, 0.025);
    return length(max(edge,0.0)) + min(max(edge.x,edge.y),0.0) - 0.022;
}
float surface(vec3 p) {
    return min(ribbon(p,1.00,0.20), ribbon(p,0.49,1.36));
}
void main() {
    float t = u_time + seedPhase();
    vec2 uv = plane(v_uv);
    vec3 eye = vec3(0.0, 0.0, 3.15);
    vec3 ray = normalize(vec3(uv, -2.23));
    mat2 tilt = turn(0.78 + 0.20*sin(0.15*t));
    mat2 spin = turn(0.19*t);
    // Rigidly rotate both into object space. The eye remains on a sphere
    // of radius 3.15; both ribbons lie entirely within radius 1.26.
    eye.yz = tilt*eye.yz;
    ray.yz = tilt*ray.yz;
    eye.xy = spin*eye.xy;
    ray.xy = spin*ray.xy;
    float travel = 1.86, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 48; i++) {
        p = eye + travel*ray;
        gap = surface(p);
        if (gap < 0.002 || travel > 4.5) break;
        travel += 0.72*gap;
    }
    float relief = 0.10 + 0.10*exp(-2.0*dot(uv,uv));
    float phase = 0.10*uv.y + 0.016*t;
    if (gap < 0.002) {
        vec2 e = vec2(0.003,0.0);
        vec3 grad = vec3(surface(p+e.xyy)-surface(p-e.xyy), surface(p+e.yxy)-surface(p-e.yxy),
                         surface(p+e.yyx)-surface(p-e.yyx));
        vec3 n = grad*inversesqrt(max(dot(grad,grad),1e-10));
        float grazing = 1.0-clamp(dot(n,-ray),0.0,1.0);
        float film = dot(n,vec3(0.41,-0.53,0.37)) + grazing*0.65;
        float polish = pow(0.5+0.5*cos(14.0*film), 6.0);
        relief = 0.38 + 0.25*dot(n,normalize(vec3(-0.3,0.7,0.6))) + 0.19*polish + 0.15*grazing;
        phase += film + 0.16*sin(3.0*safeAtan(p.xy));
    }
    // The ribbons catch the beat, with a quieter shift behind them.
    float pigmentResponse = gap < 0.002 ? 1.0 : 0.30;
    vec3 col = enamel(phase, relief, pigmentResponse*vec3(0.09,0.065,0.04));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
