// Biomorph Reef. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'biomorph_reef',
    label: 'Biomorph Reef',
    category: 'Fractals',
    description: 'Coral biomorphs with branching skeletons and chromatic cilia',
    params: fractalParams(['Reef Neon', 'Abyssal Glow', 'Coral Flame', 'Jade Mist']),
    shader: fractalMaterial([
      'f14894 48f4c3 6770ee',
      '123982 0889ac 8ac9ff',
      '9d1f44 ff793f f2bc69',
      '166856 9ddb83 54aeb0',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 z = turn(0.14*sin(t*0.043)) * plane(v_uv) * 1.28;
    vec2 c = vec2(-0.34 + 0.09*cos(t*0.061), 0.48 + 0.10*sin(t*0.047));
    float vein = 2.0, age = 0.0;
    for (int i = 0; i < 18; i++) {
        vec2 z2 = vec2(z.x*z.x-z.y*z.y, 2.0*z.x*z.y);
        vec2 cube = vec2(z2.x*z.x-z2.y*z.y, z2.x*z.y+z2.y*z.x);
        // Complex sine, evaluated only while both components are bounded.
        float e = exp(z.y), inv = 1.0/e;
        z = cube + 0.48*vec2(sin(z.x)*(e+inv), cos(z.x)*(e-inv)) + c;
        vein = min(vein, min(abs(z.x), abs(z.y)));
        age += 1.0;
        if (max(abs(z.x), abs(z.y)) > 5.0) break;
    }
    float axis = min(abs(z.x), abs(z.y));
    float tissue = 1.0 - smoothstep(3.4, 5.0, axis);
    float skeleton = exp(-12.0*vein);
    float fiber = cos(6.0*log(1.0+axis) + age*0.76);
    float phase = 0.078*age + 0.23*tissue + 0.23*skeleton + 0.11*fiber + t*0.019;
    vec3 col = enamel(phase, 0.16 + 0.26*tissue + 0.19*skeleton + 0.12*(0.5+0.5*fiber),
                      vec3(0.0, 0.08*tissue, 0.11*fiber));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
