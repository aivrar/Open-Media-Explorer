// Mercury Canyon. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'mercury_canyon',
    label: 'Mercury Canyon',
    category: 'Optical',
    description: 'Liquid metal terraces and their rippled reflections frame a narrow furnace of light',
    params: fractalParams(['Liquid Chrome', 'Solar Mercury', 'Aurora Quicksilver', 'Obsidian Opal']),
    shader: fractalMaterial([
      'bc5325 244f9e e4eee7',
      'ec8137 633447 d9c9a5',
      '299780 4657ab e9f0db',
      '292b51 b98ca9 70b8aa',
    ]) + `
float cliffs(vec3 p) {
    float z = mod(p.z+1.55,3.1)-1.55;
    float wave = 0.10*sin(3.7*p.y+0.7*z) + 0.065*sin(5.0*z-1.8*p.y);
    float side = abs(p.x) + wave;
    // Three setbacks leave horizontal shelves between the fluted shafts.
    float foot = max(1.52-side, p.y-0.74);
    float shaft = max(1.94-side, p.y-2.42);
    float crown = max(2.32-side, p.y-3.45-0.20*cos(z*1.8));
    float plinth = max(1.66-side,p.y-1.12);
    float capital = max(2.10-side,p.y-2.78);
    float needle = max(2.58-side,p.y-4.18+0.65*abs(z));
    float tiers = min(min(foot,plinth),min(shaft,min(capital,crown)));
    float pillar = min(max(tiers,abs(z)-1.14),max(needle,abs(z)-0.63));
    return min(pillar, max(3.05-side,p.y-3.90)) * 0.73;
}
void main() {
    float t = u_time + seedPhase();
    vec2 uv = plane(v_uv);
    vec3 eye = vec3(0.12,1.02,0.24*t);
    vec3 ray = normalize(vec3(uv,1.18));
    // Fold the ray at the waterline. Its reflected segment keeps the same travel distance.
    float water = eye.y / max(-ray.y,0.0001);
    vec3 shore = eye + ray*water;
    float ripple = sin(3.0*shore.z+0.48*t + sin(2.0*shore.x));
    float footprint = 2.0*water/(u_resolution.y*u_scale*max(-ray.y,0.01));
    float rippleFade = 1.0-smoothstep(0.08,0.65,footprint);
    ripple += 0.38*sin(7.1*shore.z-3.4*shore.x+0.27*t)*rippleFade;
    vec3 reflected = reflect(ray,normalize(vec3(0.022*ripple*rippleFade,1.0,
                                  0.032*cos(2.4*shore.z+0.32*t)*rippleFade)));
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 72; i++) {
        p = eye + ray*d;
        if (d > water) p = shore + reflected*(d-water);
        gap = cliffs(p);
        if (gap < 0.003 || d > 36.0) break;
        float stride = 0.93*gap;
        if (d < water) stride = min(stride,water-d);
        d += stride;
    }
    bool mirror = ray.y < 0.0 && d >= water;
    float blaze = exp(-4.8*abs(uv.y)-2.3*abs(uv.x));
    float relief = 0.24 + 0.76*blaze;
    float phase = 0.12 + 0.58*smoothstep(0.0,0.62,abs(uv.y));
    vec3 bands = vec3(0.13*blaze,0.035,0.07);
    if (gap < 0.003 && d < 36.0) {
        vec2 e = vec2(0.004,0.0);
        vec3 g = vec3(cliffs(p+e.xyy),cliffs(p+e.yxy),cliffs(p+e.yyx))-gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        vec3 viewRay = mirror ? reflected : ray;
        float face = clamp(-dot(viewRay,n),0.0,1.0);
        vec3 sky = reflect(viewRay,n);
        float fresnel = (1.0-face)*(1.0-face);
        vec2 curl = turn(0.34)*(fract(p.zy*0.81)-0.5);
        float vein = sin(2.0*safeAtan(curl)-19.0*length(curl)+0.14*t);
        float detail = 1.0-smoothstep(0.008,0.065,d/max(u_resolution.y*face,1.0));
        float film = sky.y + 0.21*sky.z + 0.07*vein*detail;
        float glint = 1.0-smoothstep(0.025,0.14,abs(film-0.16));
        float seam = smoothstep(-0.20,0.26,film);
        // Curved metal reflects a family of bright and dark sky strips. The
        // projected footprint merges those strips in the distant spires.
        float strip = 12.0*film+4.6*p.y+1.8*sin(2.0*p.z+1.4*p.y);
        float resolved = 1.0-smoothstep(0.014,0.095,d/max(u_resolution.y*(0.3+face),1.0));
        float silver = 0.5+0.5*cos(strip);
        float lip = smoothstep(0.64,0.99,silver)*resolved;
        float metal = 0.09+0.29*seam+0.16*fresnel+0.27*glint
                    + resolved*(0.23*silver-0.09) + 0.30*lip;
        float haze = smoothstep(14.0,36.0,d);
        relief = mix(metal,relief,haze);
        phase = mix(0.35*film + 0.26*fresnel + 0.20*glint + 0.23*lip,phase,haze);
        bands = vec3(0.08+0.07*fresnel,0.09*vein*detail,0.18*glint);
    }
    if (mirror) {
        relief = mix(relief,0.18,0.19+0.045*ripple*rippleFade);
        phase += 0.09 + 0.035*ripple*rippleFade;
    }
    vec3 col = enamel(phase, relief, bands);
    float furnace = exp(-12.0*length(uv*vec2(0.90,1.65)))*smoothstep(7.0,25.0,d);
    col = linearToSrgb(mix(srgbToLinear(col),srgbToLinear(vec3(0.98,0.86,0.65)),0.83*furnace));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
