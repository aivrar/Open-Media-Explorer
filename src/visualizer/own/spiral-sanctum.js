// Spiral Sanctum. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'spiral_sanctum',
    label: 'Spiral Sanctum',
    category: 'Fractals',
    description: 'An octagonal reliquary of inset medallions and paired logarithmic curls',
    params: fractalParams(['Saffron Temple', 'Turquoise Reliquary', 'Crimson Lotus', 'Moonstone Arch']),
    shader: fractalMaterial([
      'ce8335 81384c f4d789',
      '16827e d8b873 6bd4c7',
      '9d294b df9664 68366c',
      '55849d d2cacf 8e769c',
    ]) + `
vec2 facet(vec2 p) {
    vec2 q = abs(p);
    if (q.y > q.x) q = q.yx;
    // Radial depth and unsigned distance along the nearest octagon face.
    vec2 diagonal = vec2(q.x+q.y,q.x-q.y)*0.707107;
    return q.x > diagonal.x ? q : diagonal;
}
float sanctum(vec3 p) {
    vec2 q = facet(p.xy);
    float z = abs(mod(p.z+1.85,3.7)-1.85);
    float molding = max(1.93-q.x, z-0.13);
    float arch = max(2.07-q.x, z-0.32);
    float spine = max(2.12-q.x, 0.76-q.y);
    float boss = length(vec2(q.y,z-1.35))-0.54;
    float bezel = max(2.14-q.x,abs(boss)-0.075);
    float inset = max(2.28-q.x,boss);
    return min(min(molding,arch),min(spine,min(bezel,min(inset,2.41-q.x))))-0.018;
}
float spiral(vec2 q, float hand, float t) {
    float radius = max(length(q),0.045);
    float angle = safeAtan(q);
    return cos(2.0*angle + hand*(4.8*log(radius)+0.22*t));
}
void main() {
    float t = 0.24*u_time + seedPhase();
    vec2 uv = plane(v_uv);
    vec3 ray = normalize(vec3(turn(0.085)*uv,1.17));
    vec3 eye = vec3(-0.16,0.09,t*0.42);
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 72; i++) {
        p = eye + d*ray;
        gap = sanctum(p);
        if (gap < 0.0028 || d > 34.0) break;
        d += gap*0.94;
    }
    float mist = exp(-5.0*dot(uv,uv));
    float relief = 0.35+0.61*mist, phase = 0.58+0.18*uv.y;
    vec3 bands = vec3(0.11*mist,0.05,0.04);
    if (gap < 0.0028 && d < 34.0) {
        vec2 q = facet(p.xy);
        float z = mod(p.z+1.85,3.7)-1.85;
        vec2 medal = vec2(q.y,abs(z)-1.35);
        float radius = length(medal);
        float hand = z < 0.0 ? -1.0 : 1.0;
        vec2 braid = vec2(mod(q.y+0.19,0.38)-0.19,mod(z+0.24,0.48)-0.24);
        float curl = mix(spiral(medal,hand,t),spiral(braid,-hand,t),smoothstep(0.45,0.56,radius));
        vec2 e = vec2(0.0035,0.0);
        vec3 g = vec3(sanctum(p+e.xyy),sanctum(p+e.yxy),sanctum(p+e.yyx))-gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        float face = clamp(-dot(ray,n),0.0,1.0);
        float pixel = d / max(u_resolution.y*face,1.0);
        curl *= 1.0-smoothstep(0.025,0.17,pixel/max(0.09,min(radius,length(braid))+0.08));
        float lip = smoothstep(0.16,0.98,curl);
        float rim = 1.0-smoothstep(0.012,0.055,abs(radius-0.54));
        float light = 0.51+0.36*dot(n,vec3(0.54,-0.50,-0.67));
        float stone = mix(light,0.12,smoothstep(-0.39,0.39,curl));
        float haze = smoothstep(13.0,34.0,d);
        relief = mix(mix(stone,0.96,max(rim,lip)),relief,haze);
        phase = mix(0.17*q.x+0.25*hand+0.34*lip+0.09*cos(2.0*z),phase,haze);
        bands = vec3(0.12*(0.4+lip),0.13*hand*curl,0.18*max(rim,1.0-face));
    }
    vec3 col = enamel(phase, relief, bands);
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
