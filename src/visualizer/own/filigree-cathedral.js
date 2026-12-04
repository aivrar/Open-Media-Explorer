// Filigree Cathedral. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'filigree_cathedral',
    label: 'Filigree Cathedral',
    category: 'Fractals',
    description: 'Pendant ceiling coffers and terraced plinths engraved with paired gilt scrolls',
    params: fractalParams(['Gilded Sanctum', 'Cobalt Shrine', 'Emerald Vault', 'Amethyst Nave']),
    shader: fractalMaterial([
      'c58c36 327682 ffd791',
      '1945a4 c69a59 95e0ff',
      '146f59 e1b875 75c6a0',
      '61388b cb82a9 f3c991',
    ], { warp: 0 }) + `
float block(vec3 p, vec3 size) {
    vec3 d = abs(p) - size;
    return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0) - 0.035;
}
float nave(vec3 p) {
    vec2 bay = mod(p.xz + 1.6, 3.2) - 1.6;
    vec3 slab = vec3(bay.x, p.y, bay.y);
    float floorStep = min(block(slab + vec3(0,2.03,0), vec3(1.46,0.23,1.46)),
                          block(slab + vec3(0,1.78,0), vec3(1.12,0.18,1.12)));
    floorStep = min(floorStep, block(slab + vec3(0,1.55,0), vec3(0.76,0.14,0.76)));
    vec2 rim = abs(bay);
    float frame = max(rim.x, rim.y);
    float ceiling = max(abs(frame - 1.36) - 0.17, 1.62 - p.y);
    ceiling = min(ceiling, max(abs(frame - 1.07) - 0.13, 1.88 - p.y));
    float pier = block(vec3(abs(p.x)-3.0,p.y,bay.y), vec3(0.37,2.5,0.47));
    return min(min(pier, floorStep), min(ceiling - 0.025, min(p.y+2.27,2.19-p.y)));
}
float scroll(vec2 uv, float drift) {
    float tw = clamp(u_trip.w, 0.0, 1.0);
    // Counter-shearing warp: smooth in uv, so the cells still meet.
    uv += 0.03 * tw * vec2(sin(5.0 * uv.y + 0.7 * u_trip.x), -sin(4.3 * uv.x - 0.9 * u_trip.x + 1.1));
    vec2 q = fract(uv * 1.25) - 0.5;
    q = vec2(abs(q.x) - 0.24, q.y);
    float r = length(q);
    float winding = 22.0 + 4.0 * tw * sin(0.4 * u_trip.x);
    float curl = 2.0 * safeAtan(q) - winding*r + drift + 1.2 * tw * sin(0.48 * u_trip.x);
    return (0.5 + 0.5*cos(curl)) * (1.0-smoothstep(0.31,0.49,r));
}
void main() {
    float t = u_time + seedPhase();
    vec2 uv = plane(v_uv);
    vec3 eye = vec3(0.28,0.04,t*0.38);
    vec3 ray = normalize(vec3(turn(0.024 + clamp(u_trip.w, 0.0, 1.0) * (0.07 * sin(0.23 * u_trip.x) + 0.03 * sin(0.37 * u_trip.x + 1.0)))*uv,1.32));
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 72; i++) {
        p = eye + ray*d;
        gap = nave(p);
        if (gap < 0.003 || d > 32.0) break;
        d += 0.92*gap;
    }
    float mist = exp(-3.4*dot(uv,uv));
    float phase = 0.55 + 0.27*uv.y, relief = 0.26 + 0.69*mist;
    vec3 bands = vec3(0.09*mist,0.04,0.02);
    if (gap < 0.003 && d < 32.0) {
        vec2 e = vec2(0.004,0.0);
        vec3 g = vec3(nave(p+e.xyy),nave(p+e.yxy),nave(p+e.yyx)) - gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        vec3 weights = n*n;
        float drift = 0.16*t;
        float carving = dot(weights, vec3(scroll(p.yz,drift),scroll(p.zx,drift),scroll(p.xy,drift)));
        float face = abs(dot(n,ray));
        float footprint = d / max(u_resolution.y*face,1.0);
        carving = mix(carving,0.39,smoothstep(0.006,0.05,footprint));
        float gold = smoothstep(0.67,0.93,carving);
        float ao = clamp(nave(p+0.19*n)/0.19,0.12,1.0);
        float light = 0.53 + 0.38*dot(n,vec3(-0.48,-0.65,-0.58));
        float groove = smoothstep(0.31,0.51,carving);
        float stone = ao*mix(light,0.045,groove);
        float haze = smoothstep(12.0,32.0,d);
        relief = mix(mix(stone,0.97,gold),relief,haze);
        phase = mix(0.12 + 0.46*gold + 0.18*n.y + 0.05*cos(p.z),phase,haze);
        bands = vec3(0.13*gold,0.11*carving,0.15*(1.0-face));
    }
    vec3 col = enamel(phase, relief, bands);
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
