// Mobius Scrollwork. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'mobius_scrollwork',
    label: 'Mobius Scrollwork',
    category: 'Math',
    description: 'Bipolar Mobius conveyor sweeping intricate double-spiral filigree endlessly between twin poles',
    params: fractalParams(['Bipolar Gold', 'Electric Teal', 'Crimson Orbit', 'Arctic Filigree']),
    shader: fractalMaterial([
      'd4a032 f6e3a0 8a4a1e',
      '13a8b8 5ff0d8 1f4f9a',
      'c8283e f08a5a 5a1f6e',
      '8fc6e8 e8f4fa 4f7fb8',
    ]) + `
vec2 cdiv(vec2 a, vec2 b) {
    return vec2(a.x*b.x + a.y*b.y, a.y*b.x - a.x*b.y)/max(dot(b, b), 1e-6);
}
void main() {
    const float TAU = 6.283185;
    const float N = 10.0;
    float t = u_time + seedPhase();
    vec2 z = plane(v_uv);
    float px = 2.0/(max(u_resolution.y, 1.0)*max(u_scale, 0.1));
    vec2 pole = turn(0.023*t)*vec2(0.95, 0.0);
    // w = (z - pole)/(z + pole): log|w| runs from one pole to the other along
    // the circular arcs of constant arg(w), so subtracting flow is a conveyor.
    vec2 m = cdiv(z - pole, z + pole);
    float flow = 0.085*t;
    vec2 q = vec2((log(max(length(m), 1e-5)) - flow)*N/TAU, safeAtan(m)*N/TAU);
    // |d log w / dz| = 2|pole| / (|z - pole||z + pole|) sizes one pixel in cells.
    float da = max(length(z - pole), 1e-4), db = max(length(z + pole), 1e-4);
    float aa = px*(N/TAU)*1.9/(da*db);
    float detail = 1.0 - smoothstep(0.05, 0.22, aa);
    // Stagger alternate stream tubes; N is even, so parity survives the arg seam.
    float tube = floor(q.y);
    float sense = mod(tube, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 c = fract(q + vec2(0.25*sense, 0.0)) - 0.5;
    float cr = length(c), ca = safeAtan(c);
    float s = 4.5*cr + sense*ca/3.141593 - 0.17*t;
    float arm = abs(fract(s) - 0.5)/4.5;
    float medal = 1.0 - smoothstep(0.40, 0.40 + aa, cr);
    float spiral = (1.0 - smoothstep(0.012, 0.012 + aa, arm))*medal*smoothstep(0.05, 0.08 + aa, cr);
    float groove = smoothstep(0.012, 0.05 + aa, arm);
    float rim = 1.0 - smoothstep(0.0, 0.018 + aa, abs(cr - 0.44));
    float wall = smoothstep(0.0, 0.06 + aa, 0.5 - abs(c.y));
    float core = 1.0 - smoothstep(0.0, aa, cr - 0.05);
    float relief = 0.04 + 0.12*medal*groove + 0.78*spiral + 0.55*rim + 0.90*core;
    relief = mix(0.03, clamp(relief, 0.0, 1.0), wall);
    relief = mix(0.36, relief, detail);
    // 10 tubes times 0.1 is a whole palette turn, hiding the arg seam.
    float phase = 0.1*tube + 0.04*q.x + 0.20*spiral + 0.12*rim + 0.15*core + 0.015*t;
    vec3 col = enamel(phase, relief, vec3(0.08, 0.07, 0.06*medal));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
