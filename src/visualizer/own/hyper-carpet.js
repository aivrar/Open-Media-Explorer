// Hyper Carpet. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'hyper_carpet',
    label: 'Hyper Carpet',
    category: 'Fractals',
    description: 'An endless zoom through nested, counter-turning lattice chambers',
    params: fractalParams(['Techno Prism', 'Laser Amber', 'Cyber Mint', 'Royal Violet']),
    shader: fractalMaterial([
      '462fb3 22cedc f63e9b',
      '8e351c ffad24 ec4960',
      '14887e 86fac2 4c76f0',
      '532293 d36aed 667bdf',
    ]) + `
void main() {
    float t = u_time + seedPhase();
    float travel = t * 0.069;
    float zoom = fract(travel);
    float pitch = u_scale * u_resolution.y / (1.04 * pow(3.0, zoom));
    vec2 p = turn(0.09*sin(t*0.055)) * plane(v_uv) * 0.52 * pow(3.0, zoom);
    float relief = 0.0, pigment = 0.0, openCell = 1.0;
    for (int i = 0; i < 8; i++) {
        // The first and last octave exchange continuously at a power of 3.
        float octave = float(i) + zoom;
        float weight = smoothstep(0.0, 1.0, octave) * (1.0-smoothstep(5.0, 7.0, octave));
        // Fade subpixel chambers before they can alias into a moving grid.
        if (pitch < 2.0) break;
        weight *= smoothstep(2.0, 8.0, pitch);
        float layer = float(i) - floor(travel);
        vec2 cell = fract(p + 0.5) - 0.5;
        float wall = max(abs(cell.x), abs(cell.y));
        float signTurn = 1.0 - 2.0*mod(layer, 2.0);
        vec2 chamber = turn(signTurn*(0.27*sin(t*0.15))) * cell;
        float inset = max(abs(chamber.x), abs(chamber.y));
        float aa = clamp(1.0 / pitch, 0.012, 0.14);
        float rib = 1.0 - smoothstep(0.0, aa + 0.02, abs(inset - 0.135));
        float center = 1.0 - smoothstep(0.15-aa, 0.17+aa, wall);
        relief += openCell * weight * (0.48*rib + 0.25*center);
        pigment += openCell * weight * (0.18 + 0.12*cos(layer*2.1)) * (rib + center);
        openCell *= 1.0 - weight * center;
        p *= 3.0;
        pitch /= 3.0;
    }
    vec3 col = enamel(0.14 + pigment + 0.095*cos(plane(v_uv).x*2.4) + t*0.024,
                      0.16 + 0.77*min(1.0, relief), vec3(0.09, 0.12*pigment, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
