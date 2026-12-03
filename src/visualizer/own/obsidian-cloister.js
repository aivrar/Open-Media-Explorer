// Obsidian Cloister. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'obsidian_cloister',
    label: 'Obsidian Cloister',
    category: 'Fractals',
    description: 'Polished volcanic columns guard shadowed alcoves with backlit intaglio panels',
    params: fractalParams(['Volcanic Gold', 'Ultraviolet Glass', 'Jade Cloister', 'Amber Ember']),
    shader: fractalMaterial([
      '403c58 f2bb59 994325',
      '442958 8482fa d79adb',
      '254044 35af91 d5b073',
      '502d40 d25932 f9c783',
    ]) + `
float gallery(vec3 p) {
    float x = abs(p.x), z = mod(p.z+1.8,3.6)-1.8;
    vec2 q = abs(vec2(x-1.91,z));
    float shaft = max(max(q.x,q.y),0.707107*(q.x+q.y));
    float height = abs(p.y);
    float column = shaft-0.26-0.05*height;
    float collar = max(shaft-0.48,1.03-height);
    float base = max(max(q.x,q.y)-0.56,1.29-height);
    // Cut a stepped panel into the long wall between each pair of columns.
    float panel = max(abs(abs(z)-1.8)-1.08,height-0.89);
    float wall = max(2.65-x,-panel);
    float reveal = max(2.78-x,-panel-0.13);
    return min(min(column,min(collar,base)),min(min(wall,reveal),min(2.94-x,1.55-height)))-0.024;
}
float intaglio(vec2 uv, float t) {
    vec2 q = fract(uv)-0.5;
    float frame = max(abs(q.x),abs(q.y));
    q.x = abs(q.x)-0.22;
    q = turn(0.38)*q;
    float scroll = cos(2.0*safeAtan(q)-17.0*length(q)+0.18*t);
    float ribbon = smoothstep(-0.14,0.88,scroll)*(1.0-smoothstep(0.36,0.48,frame));
    return max(ribbon,0.8*(1.0-smoothstep(0.012,0.060,abs(frame-0.43))));
}
void main() {
    float t = 0.28*u_time+seedPhase();
    vec2 uv = plane(v_uv);
    vec3 eye = vec3(0.31,-0.18,0.37*t);
    vec3 ray = normalize(vec3(turn(-0.032)*uv,1.22));
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 76; i++) {
        p = eye+ray*d;
        gap = gallery(p);
        if (gap < 0.0026 || d > 30.0) break;
        d += gap*0.91;
    }
    float mist = exp(-5.6*dot(uv,uv));
    float relief = 0.19+0.73*mist, phase = 0.42+0.18*uv.y;
    vec3 bands = vec3(0.12*mist,0.035,0.025);
    if (gap < 0.0026 && d < 30.0) {
        vec2 e = vec2(0.004,0.0);
        vec3 g = vec3(gallery(p+e.xyy),gallery(p+e.yxy),gallery(p+e.yyx))-gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        float face = clamp(-dot(n,ray),0.0,1.0);
        float z = mod(p.z+1.8,3.6)-1.8;
        float panel = smoothstep(2.80,2.90,abs(p.x));
        vec2 shaftUV = vec2(safeAtan(vec2(abs(p.x)-1.91,z))*0.96,p.y*1.45);
        vec2 slabUV = vec2(p.x/1.20,p.z/1.20);
        float cut = intaglio(mix(shaftUV,slabUV,abs(n.y)),t);
        cut = mix(cut,intaglio(vec2(p.z/1.80,p.y/1.52),t),panel);
        cut = mix(cut,0.27,smoothstep(0.007,0.06,d/max(u_resolution.y*face,1.0)));
        vec3 reflection = reflect(ray,n);
        float glint = 1.0-smoothstep(0.025,0.16,abs(reflection.y+0.36*reflection.z-0.14));
        float ao = clamp(gallery(p+0.18*n)/0.18,0.10,1.0);
        float glass = (0.07 + 0.21*(1.0-face) + 0.38*glint)*ao;
        float core = smoothstep(0.20,1.0,cut);
        float haze = smoothstep(12.0,30.0,d);
        relief = mix(mix(glass,0.65+0.18*panel,core),relief,haze);
        phase = mix(0.04 + 0.34*core + 0.26*glint + 0.09*reflection.z,phase,haze);
        bands = vec3(0.058*(0.3+core),0.054*cut,0.072*glint);
    }
    vec3 col = enamel(phase, relief, bands);
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
