// Sacred Lotus Portal. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'lotus_portal',
    label: 'Sacred Lotus Portal',
    category: 'Optical',
    description: 'Counter-rotating whorls of veined stained glass open into a lotus',
    params: fractalParams(['Temple Jewel', 'Rose Quartz', 'Twilight Opal', 'Golden Lotus']),
    shader: fractalMaterial([
      'a82b95 11b09f f7b744',
      'df6994 f8bcb4 8a587f',
      '595bb8 75cdc3 d98acc',
      'd79c34 fbe392 b04a35',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    vec2 p = plane(v_uv);
    float r = length(p), a = safeAtan(p);
    float rings = 2.1*log(max(r, 0.012)) - 0.15*t;
    float front = 0.5+0.5*cos(8.0*a + 0.21*t);
    float back = 0.5+0.5*cos(12.0*a - 0.14*t);
    float petal = cos(6.283185*(rings-0.42*front));
    float lower = cos(6.283185*(rings+0.46-0.35*back));
    float layer = smoothstep(-0.16,0.14,petal);
    float seam = exp(-9.0*abs(petal)) + (1.0-layer)*exp(-9.0*abs(lower));
    float veins = pow(0.5+0.5*cos(3.0*petal + 6.0*front + 3.1*rings), 7.0);
    float visible = smoothstep(0.02,0.07+22.0/max(u_resolution.y,1.0),r);
    float relief = mix(0.44, 0.22+0.24*layer+0.16*back+0.30*seam+0.10*veins, visible);
    float phase = rings*0.19 + visible*(0.22*front - 0.23*back + 0.27*seam);
    vec3 col = enamel(phase, relief, vec3(0.07, 0.10*front, 0.055));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
