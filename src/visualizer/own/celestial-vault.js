// Celestial Vault. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'celestial_vault',
    label: 'Celestial Vault',
    category: 'Cosmic',
    description: 'Octagonal star ribs alternate with openwork rosettes suspended in a violet vault',
    params: fractalParams(['Astral Brass', 'Nebula Cyan', 'Solar Rosette', 'Violet Orrery']),
    shader: fractalMaterial([
      'ba893e 414c99 f4d29a',
      '176a94 53d1c1 b4a3ed',
      'b35342 efb659 7c568c',
      '583d97 cf8bd0 68a9be',
    ]) + `
float octagon(vec2 p) {
    vec2 q = abs(p);
    return max(max(q.x,q.y),0.707107*(q.x+q.y));
}
float orrery(vec3 p) {
    float z = mod(p.z+2.4,4.8)-2.4;
    float a = octagon(p.xy);
    float b = octagon(turn(0.392699)*p.xy);
    float ribs = max(abs(a-2.36)-0.16,abs(z)-0.14);
    float crossing = max(abs(b-2.52)-0.13,abs(abs(z)-1.56)-0.13);
    // Eight tangent circles cut the scallops of the iris, with one circle per sector.
    vec2 q = abs(p.xy);
    if (q.y > q.x) q = q.yx;
    if (q.y > 0.414214*q.x) q = vec2(q.x+q.y,q.x-q.y)*0.707107;
    float petal = length(q-vec2(2.29,0.0));
    float lace = max(abs(petal-0.56)-0.064,abs(z-0.34)-0.075);
    float halo = max(abs(a-1.87)-0.065,abs(z-0.43)-0.07);
    float pins = length(q-vec2(2.37,0.0))-0.105;
    return min(min(ribs,crossing),min(min(lace,halo),min(pins,2.98-b)))-0.018;
}
void main() {
    float t = u_time+seedPhase();
    vec2 uv = plane(v_uv);
    vec3 ray = normalize(vec3(turn(0.20)*uv,1.23));
    vec3 eye = vec3(0.14,-0.11,0.14*t);
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 80; i++) {
        p = eye+d*ray;
        gap = orrery(p);
        if (gap < 0.0028 || d > 36.0) break;
        d += 0.94*gap;
    }
    float mist = exp(-4.4*dot(uv,uv));
    float relief = 0.22+0.76*mist, phase = 0.68+0.11*uv.y;
    vec3 bands = vec3(0.12*mist,0.04,0.02);
    if (gap < 0.0028 && d < 36.0) {
        vec2 e = vec2(0.004,0.0);
        vec3 g = vec3(orrery(p+e.xyy),orrery(p+e.yxy),orrery(p+e.yyx))-gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        float face = clamp(-dot(n,ray),0.0,1.0);
        float angle = safeAtan(p.xy);
        float z = mod(p.z+2.4,4.8)-2.4;
        float hand = abs(z) < 0.85 ? 1.0 : -1.0;
        float radius = length(p.xy);
        // Face rings carry radial scrolls; cylindrical sides carry axial braids.
        vec2 tile = vec2(fract(3.819719*angle)-0.5,
                         fract(1.85*mix(p.z,radius,abs(n.z)))-0.5);
        float curl = cos(2.0*safeAtan(tile)-hand*(15.0*length(tile)+0.19*t));
        float star = cos(8.0*angle);
        float detail = 1.0-smoothstep(0.005,0.043,d/max(u_resolution.y*face,1.0));
        float cut = curl;
        float glint = smoothstep(0.64,0.96,dot(reflect(ray,n),vec3(-0.44,0.58,0.68)));
        float foil = smoothstep(0.15,0.94,cut);
        float seam = smoothstep(-0.13,0.22,cut);
        float light = 0.45+0.23*n.y+0.20*star+0.23*glint;
        float shade = mix(light,mix(mix(light,0.12,seam),0.90,foil),detail);
        if (abs(z-0.36) < 0.18) shade = max(shade,0.70+0.23*star);
        float haze = smoothstep(14.0,36.0,d);
        relief = mix(shade,relief,haze);
        phase = mix(0.14+0.17*hand+0.23*star+0.30*foil,phase,haze);
        bands = vec3(0.13*(0.5+0.5*star),0.12*cut*hand,0.18*glint+0.03*(1.0-face));
    }
    vec3 col = enamel(phase, relief, bands);
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
