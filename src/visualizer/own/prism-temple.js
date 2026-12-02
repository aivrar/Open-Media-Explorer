// Prism Temple. No borrowed code.
import { fractalMaterial, fractalParams } from '../fractal-material.js';

export default function load(G) {
  G.EffectRegistry.register({
    name: 'prism_temple',
    label: 'Prism Temple',
    category: 'Fractals',
    description: 'A vaulted passage of folded octahedral crystals with thin-film reflections',
    params: fractalParams(['Opal Vault', 'Neon Crystal', 'Gilded Quartz', 'Arctic Prism']),
    shader: fractalMaterial([
      '247d95 c991f0 f4b360',
      'b323b8 4765ff 27e4bc',
      'ad712a f7cc6f 8e5874',
      '2e5ca0 8edcea 7987e1',
    ]) + `
float vault(vec3 p) {
    // Fold the nave onto eight repeated buttresses. All crystal cells
    // fit within radius 1.28 of a column at radius 2.22.
    vec2 q = abs(p.xy);
    if (q.y > q.x) q = q.yx;
    p = vec3(q - vec2(2.05, 0.85), mod(p.z+1.36, 2.72)-1.36);
    const float extent = 1.28;
    float hull = (dot(abs(p), vec3(1.0)) - extent) * 0.57735;
    if (hull > 0.09) return hull;
    // Six octahedral children per fold. Truncate their tips slightly to
    // leave polished facets around the branching axial ribs.
    float scale = 1.0;
    for (int i = 0; i < 4; i++) {
        p = abs(p);
        if (p.y > p.x) p.xy = p.yx;
        if (p.z > p.x) p.xz = p.zx;
        p = 1.91*p - vec3(extent*0.91, 0.0, 0.0);
        scale *= 1.91;
    }
    return max((dot(abs(p),vec3(1.0))-extent)*0.57735, max(abs(p.x),max(abs(p.y),abs(p.z)))-1.05)/scale;
}
void main() {
    float t = u_time + seedPhase();
    vec2 uv = plane(v_uv);
    vec3 eye = vec3(0.13*sin(t*0.11), 0.12*cos(t*0.09), t*0.21);
    vec3 ray = normalize(vec3(turn(0.10*sin(t*0.045))*uv, 1.18));
    float travel = 0.0, gap = 1.0;
    vec3 p = eye;
    for (int i = 0; i < 56; i++) {
        p = eye + travel*ray;
        gap = vault(p);
        if (gap < 0.0025 || travel > 15.0) break;
        travel += gap * 0.94;
    }
    float arch = safeAtan(uv);
    float phase = 0.14*cos(8.0*arch) + 0.012*t;
    float shade = 0.10 + 0.12*exp(-4.0*dot(uv,uv));
    if (gap < 0.0025 && travel <= 15.0) {
        vec2 e = vec2(0.003, 0.0);
        vec3 grad = vec3(vault(p+e.xyy)-vault(p-e.xyy), vault(p+e.yxy)-vault(p-e.yxy),
                         vault(p+e.yyx)-vault(p-e.yyx));
        vec3 n = grad * inversesqrt(max(dot(grad,grad), 0.00000001));
        float ao = clamp(vault(p+0.11*n)/0.11, 0.18, 1.0);
        float grazing = 1.0 - clamp(dot(n, -ray), 0.0, 1.0);
        float fresnel = grazing*grazing;
        float lambert = 0.5 + 0.5*dot(n, vec3(-0.42,0.68,-0.60));
        float film = p.z*0.32 + dot(n, vec3(0.39,0.18,0.27)) + 0.46*fresnel;
        phase += film + 0.09*sin(8.0*film + t*0.10);
        shade += ao*(0.10 + 0.51*lambert) + 0.18*fresnel;
    }
    vec3 col = enamel(phase, shade, vec3(0.08*cos(8.0*arch), 0.075, 0.0));
    FRAG_OUT = vec4(col, 1.0);
}
`,
  });
  return {};
}
