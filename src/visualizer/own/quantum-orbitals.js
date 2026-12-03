// Quantum Orbitals. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'quantum_orbitals',
    label: 'Quantum Orbitals',
    category: 'Math',
    description: 'Sliced electron density lobes turn through radial nodes and phase rings.',
    params: fractalParams(['Quantum Prism', 'Electron Cyan', 'Plasma Gold', 'Violet Spin']),
    shader: fractalMaterial([
      'bc73b0 5cbfc5 dcb670',
      '4784b0 86d7ce 6f9ccf',
      'd18e4c ecc77c bd6684',
      '825ba5 ca8dbd 7e8ece',
    ]) + `
void main() {
    vec2 p = plane(v_uv);
    float t = u_time + seedPhase();
    mat2 azimuth = turn(0.13*t);
    mat2 tilt = turn(0.56 + 0.23*sin(0.12*t));
    float state = 0.5 + 0.5*sin(0.11*t);
    float density = 0.0;
    float polarity = 0.0;
    // Project thin slices of a real d-state superposition. The angular
    // factors are proportional to Y20 and the real component of Y22.
    for (int i = 0; i < 11; i++) {
        vec3 q = vec3(p, (float(i) - 5.0)*0.16);
        q.yz = tilt*q.yz;
        q.xz = azimuth*q.xz;
        float r = length(q);
        vec3 n = q/max(r, 0.001);
        float harmonic = mix(0.5*(3.0*n.z*n.z - 1.0), 0.866*(n.x*n.x - n.y*n.y), state);
        float radial = r*r*(1.0 - r/0.69)*exp(-4.2*r);
        float psi = 80.0*radial*harmonic;
        density += psi*psi;
        polarity += psi*abs(psi);
    }
    float volume = 1.0 - exp(-2.4*density);
    float r = length(p);
    float shell = exp(-15.0*abs(r-0.69)) + 0.60*exp(-13.0*abs(r-1.16));
    float contour = volume*(0.5 + 0.5*cos(15.0*volume));
    float relief = 0.56 + 0.35*volume + 0.11*shell + 0.09*contour;
    float phase = 0.12*r + 0.34*polarity/(0.08+density) + 0.16*volume + 0.12*shell + 0.015*t;
    vec3 col = enamel(phase, relief, vec3(0.075, 0.09*volume, 0.06*shell));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
