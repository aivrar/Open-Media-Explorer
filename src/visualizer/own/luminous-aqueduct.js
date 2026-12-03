// Luminous Aqueduct. Original distance field and surface carving.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'luminous_aqueduct',
    label: 'Luminous Aqueduct',
    category: 'Optical',
    description: 'Two tiers of vaulted arcades spill gold and blue caustics into a mirrored canal',
    params: fractalParams(['Gilded Canal', 'Sapphire Tide', 'Prismatic Drift', 'Rose Mirror']),
    shader: fractalMaterial([
      'b78846 23868d f8d293',
      '184e96 53c0b2 b9dafa',
      '77519e 44ada2 f0b66c',
      'a05e7e f0b792 527e94',
    ]) + `
float arcade(vec3 p) {
    float z = abs(mod(p.z+2.4,4.8)-2.4);
    float x = abs(p.x);
    // Extrude a semicircle and its straight jambs through each side wall.
    float lower = length(vec2(z,max(p.y-0.83,0.0)))-1.76;
    float upperZ = abs(mod(p.z+1.2,2.4)-1.2);
    float upper = length(vec2(upperZ,max(p.y-3.29,0.0)))-0.83;
    float lowerWall = max(max(abs(x-2.64)-0.31,p.y-2.91),-lower);
    float upperWall = max(max(abs(x-2.64)-0.24,abs(p.y-3.66)-0.76),-upper);
    float ledge = max(abs(x-2.64)-0.45,abs(p.y-2.90)-0.09);
    float bridge = max(max(abs(z-2.4)-0.18,abs(p.y-3.05)-0.85),
                       2.57-length(vec2(x,max(p.y-1.10,0.0))));
    // A second arcade is visible through the openings in the first.
    float bay = mod(p.z+1.3,3.7)-1.85;
    float opening = length(vec2(bay,max(p.y-1.65,0.0)))-1.40;
    float gallery = max(max(abs(x-5.7)-0.24,p.y-4.3),-opening);
    return min(gallery,min(min(lowerWall,upperWall),min(ledge,max(bridge,x-2.88))))-0.025;
}
void main() {
    float t = u_time+seedPhase();
    vec2 uv = plane(v_uv);
    vec3 ray = normalize(vec3(turn(-0.025)*uv+vec2(0.08,0.13),1.24));
    vec3 eye = vec3(-0.30,1.25,0.23*t);
    float water = eye.y/max(-ray.y,0.0001);
    vec3 bank = eye+ray*water;
    // Water samples grow quadratically towards the horizon. Fade the
    // displacement as well as its highlight before a ripple is subpixel.
    float footprint = 2.0*water/(u_resolution.y*u_scale*max(-ray.y,0.01));
    float fade = 1.0-smoothstep(0.045,0.35,footprint);
    float eddy = sin(bank.z*2.9+1.5*sin(bank.x*2.1)+t*0.28);
    float ripple = sin(bank.x*5.4-bank.z*1.1+1.8*eddy);
    vec3 reflected = reflect(ray,normalize(vec3(0.032*eddy*fade,1.0,0.043*ripple*fade)));
    float d = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 76; i++) {
        p = eye + ray*d;
        if (d > water) p = bank + reflected*(d-water);
        gap = arcade(p);
        if (gap < 0.003 || d > 38.0) break;
        float stride = 0.94*gap;
        if (d < water) stride = min(stride,water-d);
        d += stride;
    }
    float mist = exp(-2.5*abs(ray.x)-2.9*abs(ray.y));
    float skyline = exp(-5.2*abs(ray.y-0.05));
    float relief = 0.30+0.32*skyline+0.37*mist;
    float phase = 0.31+0.35*skyline+0.15*mist;
    vec3 bands = vec3(0.14*mist,0.04,0.05);
    if (gap < 0.003 && d < 38.0) {
        vec2 e = vec2(0.004,0.0);
        vec3 g = vec3(arcade(p+e.xyy),arcade(p+e.yxy),arcade(p+e.yyx))-gap;
        vec3 n = g * inversesqrt(max(dot(g,g),1e-10));
        float period = p.y < 2.90 ? 4.8 : 2.4;
        vec2 arch = vec2(mod(p.z+0.5*period,period)-0.5*period,p.y-(p.y < 2.90 ? 0.83 : 3.29));
        float angle = safeAtan(arch);
        float blocks = cos(22.0*angle);
        float curl = sin(3.0*angle-25.0*length(arch)+1.6*blocks+0.14*t);
        float face = abs(dot(n,d > water ? reflected : ray));
        float detail = 1.0-smoothstep(0.012,0.065,d/max(u_resolution.y*face,1.0));
        float core = smoothstep(0.50,0.95,curl*detail);
        float seam = smoothstep(0.77,0.98,blocks*detail);
        float stone = (0.50+0.34*dot(n,vec3(-0.54,0.65,-0.52)))*(1.0-0.90*seam);
        float recess = smoothstep(3.4,5.2,abs(p.x));
        stone = mix(stone,0.16+0.36*stone,recess);
        float haze = max(0.20*recess,smoothstep(9.0,35.0,d));
        relief = mix(mix(stone,0.96,core),relief,haze);
        phase = mix(0.07+0.25*n.y+0.37*core,phase,haze);
        bands = vec3(0.10+0.06*core,0.11*curl*detail,0.14*(1.0-face));
    }
    if (d >= water && ray.y < 0.0) {
        float lattice = abs(eddy+0.58*ripple);
        float thread = (1.0-smoothstep(0.035,0.20+0.9*footprint,lattice))*fade;
        relief = mix(0.73*relief,0.96,thread);
        phase += 0.14+0.16*thread;
        bands += vec3(0.04*thread,0.09*eddy*fade,0.10*thread);
    }
    vec3 col = enamel(phase, relief, bands);
    float air = smoothstep(4.0,28.0,d)*(0.13+0.52*skyline);
    col = linearToSrgb(mix(srgbToLinear(col),srgbToLinear(vec3(0.80,0.82,0.73)),air));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
