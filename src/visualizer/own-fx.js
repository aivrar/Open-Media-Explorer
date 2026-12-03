import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from './shader-math.js';

// Native passes use the same uniforms and parameter schema as the post chain.
const number = (label, min, max, value, step = 0.01) => ({ label, min, max, default: value, step });
const mode = (options) => ({ label: 'Mode', type: 'select', options, min: 0, max: options.length - 1, default: 0, step: 1 });
const mixParam = number('Mix', 0, 1, 1);

function pass(name, label, category, controls, shader, options = {}) {
  const params = { ...controls, mix: mixParam };
  const uniforms = Object.keys(params).map((key) => 'uniform float u_' + key + ';');
  const src = [
    'uniform sampler2D u_tex;', 'uniform vec2 u_resolution;', 'uniform float u_time;',
    ...uniforms, options.history ? 'uniform sampler2D u_prev;\nuniform float u_fstep;' : '', shader,
  ].join('\n');
  return { name, label, category, params, src, options };
}

const chroma = LINEAR_COLOUR_GLSL + `
vec3 sampleLinear(vec2 uv) { return srgbToLinear(texture2D(u_tex, uv).rgb); }
vec3 atLuminance(vec3 pigment, float y) { return fitChroma(pigment - dot(pigment, w), y); }
`;

// The post chain uses GL_LINEAR on sRGB-encoded RGBA textures. Fetch exact
// texel centres so fractional displacements blend the decoded colours.
const bilinear = `
vec3 sampleLinearBilinear(vec2 uv) {
    vec2 pixel = uv * u_resolution - 0.5;
    vec2 centre = floor(pixel) + 0.5;
    vec2 weight = fract(pixel);
    vec3 a = sampleLinear(centre / u_resolution);
    vec3 b = sampleLinear((centre + vec2(1.0, 0.0)) / u_resolution);
    vec3 c = sampleLinear((centre + vec2(0.0, 1.0)) / u_resolution);
    vec3 d = sampleLinear((centre + vec2(1.0, 1.0)) / u_resolution);
    return mix(mix(a, b, weight.x), mix(c, d, weight.x), weight.y);
}
`;

const geometry = SAFE_ATAN_GLSL + `
float aspect() { return u_resolution.x / max(1.0, u_resolution.y); }
vec2 texPoint(vec2 p) {
    vec2 uv = 0.5 + p / vec2(aspect(), 1.0);
    return abs(mod(uv + 1.0, 2.0) - 1.0);
}
vec2 screenPoint() { return (v_uv-0.5) * vec2(aspect(), 1.0); }
mat2 rotateBy(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
`;

// A displaced tap, bevel or diffraction ray contributes pigment at the
// original pixel's Rec. 709 luminance. The mix slider also works in linear light.
const pigmentPass = chroma + `
vec4 compositePigment(vec3 base, vec3 pigment, float coverage) {
    vec3 fitted = atLuminance(pigment, dot(base,w));
    return vec4(linearToSrgb(mix(base, fitted, u_mix*coverage)), 1.0);
}
`;

// Carry a little of the displaced sample's tonal contrast as chroma, so
// a mirror or refraction can still be seen on a monochrome scene.
const refraction = geometry + pigmentPass + bilinear + `
vec3 refractedInk(vec3 base, vec3 tap) {
    float contrast = dot(tap-base,w);
    return tap + contrast*vec3(0.21,-0.08,0.34);
}
`;

export const OWN_FX_DEFS = Object.freeze([
  pass('hue_wave', 'Beat Hue Wave', 'Colour', {
    mode: mode(['Radial', 'Spiral', 'Diagonal']), amount: number('Amount', 0, 1, 0.55),
    waves: number('Waves', 1, 8, 3), speed: number('Speed', -1.5, 1.5, 0.48), shift: number('Shift', 0, 1, 0.25),
  }, geometry + chroma + `
void main() {
    vec2 p = screenPoint();
    float wave = length(p)*u_waves;
    if (u_mode > 1.5) wave = dot(p,vec2(0.8,0.6))*u_waves;
    else if (u_mode > 0.5) wave += safeAtan(p)/6.283185;
    float phase = 6.283185*(wave+u_shift) - u_time*u_speed;
    vec3 rgb = sampleLinear(v_uv);
    vec3 rotated = rotateChroma(rgb, 2.9*u_amount*sin(phase));
    // A grey source has no hue to rotate. Give its midtones a little of
    // the wave's pigment, at the same luminance (black and white stay exact).
    float span = max(rgb.r,max(rgb.g,rgb.b)) - min(rgb.r,min(rgb.g,rgb.b));
    float neutral = 1.0 - smoothstep(0.0,0.16,span);
    vec3 dye = 0.5 + 0.5*cos(phase + vec3(0.0,2.1,4.2));
    rotated = mix(rotated,atLuminance(dye,dot(rgb,w)),0.55*neutral*u_amount);
    gl_FragColor = vec4(linearToSrgb(mix(rgb, rotated, u_mix)), 1.0);
}`),
  pass('prism_split', 'Prism Split', 'Colour', {
    mode: mode(['Radial', 'Swirl', 'Linear']), amount: number('Spread', 0, 0.06, 0.02, 0.001), angle: number('Angle', 0, 1, 0.12),
  }, geometry + chroma + `
vec3 tap(vec2 p) { return sampleLinear(texPoint(p)); }
void main() {
    vec2 p = screenPoint();
    float a = 6.283185*u_angle;
    vec2 direction = p / (0.35 + length(p));
    if (u_mode > 1.5) direction = vec2(1.0,0.0);
    else if (u_mode > 0.5) a += 1.2 + length(p);
    vec2 delta = rotateBy(a)*direction*u_amount;
    // Six spectral bands, with each channel's weights summing to one.
    vec3 bands = tap(p-delta)*vec3(0.45,0.00,0.00)
               + tap(p-0.6*delta)*vec3(0.32,0.14,0.00)
               + tap(p-0.2*delta)*vec3(0.17,0.29,0.00)
               + tap(p+0.2*delta)*vec3(0.00,0.40,0.07)
               + tap(p+0.6*delta)*vec3(0.00,0.17,0.43)
               + tap(p+delta)*vec3(0.06,0.00,0.50);
    vec3 rgb = sampleLinear(v_uv);
    gl_FragColor = vec4(linearToSrgb(mix(rgb, atLuminance(bands,dot(rgb,w)), u_mix)), 1.0);
}`),
  pass('kaleido_spin', 'Kaleido Spin', 'Distort', {
    segments: { ...number('Segments', 3, 12, 7, 1), type: 'int' }, spin: number('Spin', -0.4, 0.4, 0.12),
    twist: number('Twist', -1.5, 1.5, 0.43), zoom: number('Zoom', 0.7, 1.6, 1.08),
  }, geometry + `
void main() {
    vec2 p = screenPoint();
    float r = length(p);
    float span = 6.283185/u_segments;
    float a = safeAtan(p) + u_time*u_spin + u_twist*r;
    a = abs(mod(a + 0.5*span, span) - 0.5*span);
    r *= (1.0+0.015*sin(u_time*0.47))/u_zoom;
    vec2 sampleAt = texPoint(r*vec2(cos(a), sin(a)));
    gl_FragColor = mix(texture2D(u_tex,v_uv), texture2D(u_tex,sampleAt), u_mix);
}`),
  pass('hyperbolic_warp', 'Hyperbolic Warp', 'Distort', {
    amount: number('Curvature', 0.1, 1.2, 0.56), spin: number('Spin', -0.3, 0.3, 0.045), zoom: number('Zoom', 0.7, 1.5, 1),
  }, geometry + `
void main() {
    vec2 p = screenPoint()*2.0;
    float r = length(p);
    // Invert the outer annulus into the disk. The log quotient measures
    // hyperbolic radial distance, with a finite rim to limit minification.
    float disk = min(r,1.0/max(r,0.00001));
    float k = 0.5 + 0.34*u_amount;
    float kr = k*disk;
    float distanceH = 0.5*log((1.0+kr)/(1.0-kr))/k;
    vec2 curved = rotateBy(u_spin*u_time)*p*(0.5*distanceH/(max(r,0.00001)*u_zoom));
    gl_FragColor = mix(texture2D(u_tex,v_uv),texture2D(u_tex,texPoint(curved)),u_mix);
}`),
  pass('oil_slick', 'Oil Slick', 'Stylize', {
    amount: number('Amount', 0.1, 0.9, 0.55), scale: number('Film scale', 1, 6, 3), speed: number('Flow speed', -1, 1, 0.28),
  }, chroma + `
void main() {
    vec3 rgb = sampleLinear(v_uv);
    float y = dot(rgb,w);
    vec2 px = 2.0/max(u_resolution,vec2(1.0));
    vec2 slope = vec2(dot(sampleLinear(v_uv+vec2(px.x,0.0)),w)-y,
                      dot(sampleLinear(v_uv+vec2(0.0,px.y)),w)-y);
    float phase = u_scale*(1.3*y + dot(v_uv,vec2(0.7,-0.43))) + dot(slope,vec2(2.7,1.4));
    vec3 film = 0.5+0.5*cos(vec3(0.0,2.25,4.37) + 6.283185*phase + u_time*u_speed);
    float contour = 0.28 + 0.72*smoothstep(0.0,0.16,length(slope));
    gl_FragColor = vec4(linearToSrgb(mix(rgb,atLuminance(film,y),u_mix*u_amount*contour)), 1.0);
}`),
  pass('spiral_echo', 'Spiral Echo', 'Feedback', {
    amount: number('Persistence', 0.4, 0.9, 0.77), zoom: number('Zoom', 0.985, 1.02, 1.009, 0.001),
    twist: number('Twist', -0.03, 0.03, 0.013, 0.001), hue: number('Hue turn', -0.02, 0.02, 0.009, 0.001),
  }, geometry + chroma + `
void main() {
    vec2 p = screenPoint();
    float angle = u_twist*u_fstep*(1.0+0.6*length(p));
    vec2 at = texPoint(rotateBy(angle)*p / pow(u_zoom,u_fstep));
    vec3 echo = rotateChroma(srgbToLinear(texture2D(u_prev,at).rgb),6.283185*u_hue*u_fstep);
    vec3 rgb = sampleLinear(v_uv);
    echo = atLuminance(echo, dot(rgb, w));
    float k = pow(clamp(u_amount * u_mix, 0.0, 0.96), max(u_fstep, 0.001));
    gl_FragColor = vec4(linearToSrgb(mix(rgb, echo, k)), 1.0);
}`, { history: true }),
  pass('crystal_facets', 'Crystal Facets', 'Stylize', {
    scale: number('Facet size', 0.04, 0.16, 0.085, 0.001),
  }, refraction + `
vec2 jewelSite(vec2 cell) {
    // Keep each site in its central third for a bounded neighbourhood search.
    vec2 hash = fract(sin(vec2(dot(cell,vec2(17.1,61.7)),dot(cell,vec2(47.3,29.9))))*4375.31);
    return 0.5 + 0.17*sin(6.283185*hash + 0.18*u_time);
}
void main() {
    vec2 p = screenPoint();
    vec2 grid = p/u_scale, local = fract(grid);
    float first = 9.0, second = 9.0;
    vec2 normal = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
            vec2 cell = vec2(float(i),float(j));
            vec2 offset = cell + jewelSite(floor(grid)+cell) - local;
            float d = dot(offset,offset);
            if (d < first) {
                second = first;
                first = d;
                normal = offset;
            } else {
                second = min(second,d);
            }
        }
    }
    float bevel = 1.0-smoothstep(0.0,0.16,second-first);
    vec3 tap = sampleLinearBilinear(texPoint(p + 0.72*u_scale*normal));
    vec3 prism = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+4.0*normal.x+0.27*u_time);
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, mix(refractedInk(base,tap),prism,0.35*bevel), 0.92);
}`),
  pass('liquid_glass', 'Liquid Glass', 'Distort', {
    strength: number('Refraction', 0.002, 0.055, 0.027, 0.001),
  }, refraction + `
void main() {
    vec2 p = screenPoint();
    vec2 ripple = vec2(sin(10.0*p.y+0.31*u_time),cos(8.0*p.x-0.26*u_time));
    vec2 curl = ripple + 0.42*sin(17.0*p.yx+1.6*ripple.yx);
    vec3 glass = sampleLinearBilinear(texPoint(p+u_strength*curl));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,glass), 1.0);
}`),
  pass('neon_contour', 'Neon Contour', 'Stylize', {
    density: number('Band density', 3, 12, 7),
  }, pigmentPass + `
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    float bands = sqrt(y)*u_density;
    float line = 1.0-smoothstep(0.025,0.20,abs(fract(bands)-0.5));
    vec3 dye = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+bands*1.5+0.27*u_time);
    gl_FragColor = compositePigment(base, dye, 0.74*line);
}`),
  pass('fractal_mirror', 'Fractal Mirror', 'Distort', {
    angle: number('Fold angle', -0.78, 0.78, 0.32),
  }, refraction + `
void main() {
    vec2 p = rotateBy(u_angle)*screenPoint();
    for (int i = 0; i < 2; i++) {
        p = abs(p);
        if (p.y > p.x) p = p.yx;
        p = rotateBy(0.785398)*(2.0*p-vec2(0.48,0.18));
    }
    vec3 folded = sampleLinearBilinear(texPoint(p*0.72));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,folded), 1.0);
}`),
  pass('starburst_glint', 'Starburst Glint', 'Glow & Blur', {
    mode: mode(['4 points', '6 points', '8 points']), radius: number('Ray length', 0.008, 0.045, 0.025, 0.001),
  }, geometry + pigmentPass + bilinear + `
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w), peak = 0.0;
    vec3 spectrum = vec3(0.0);
    float axes = u_mode+2.0;
    for (int i = 0; i < 4; i++) {
        if (float(i) >= axes) break;
        float a = 3.141593*float(i)/axes + 0.12*sin(0.20*u_time);
        vec2 ray = u_radius*vec2(cos(a)/aspect(),sin(a));
        float arm = 0.0;
        for (int j = 1; j <= 3; j++) {
            float d = float(j)/3.0;
            float hot = max(dot(sampleLinearBilinear(v_uv+d*ray),w),dot(sampleLinearBilinear(v_uv-d*ray),w));
            arm = max(arm, smoothstep(0.48,0.90,hot)*smoothstep(0.02,0.42,hot-y)*(1.0-0.59*d));
        }
        spectrum += arm*(0.5+0.5*cos(vec3(0.0,2.1,4.2)+2.0*a+0.18*u_time));
        peak = max(peak,arm);
    }
    gl_FragColor = compositePigment(base, spectrum/max(axes*peak,0.001), 0.68*peak);
}`),
  pass('velvet_duotone', 'Velvet Duotone', 'Colour', {
    amount: number('Amount', 0, 1, 0.58), shift: number('Hue shift', 0, 1, 0.22),
  }, pigmentPass + `
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    vec3 violet = srgbToLinear(vec3(0.39,0.08,0.67));
    vec3 orchid = srgbToLinear(vec3(0.98,0.18,0.61));
    vec3 amber = srgbToLinear(vec3(1.0,0.78,0.30));
    vec3 ink = mix(violet,orchid,smoothstep(0.01,0.35,y));
    ink = mix(ink,amber,smoothstep(0.35,0.90,y));
    ink = rotateChroma(ink, 6.283185*u_shift + 0.35*sin(u_time*0.12));
    gl_FragColor = compositePigment(base, ink, u_amount);
}`),
  pass('filigree_emboss', 'Filigree Emboss', 'Stylize', {
    bevel: number('Bevel depth', 0.15, 1, 0.62),
  }, pigmentPass + `
void main() {
    vec3 base = sampleLinear(v_uv);
    vec2 dx = vec2(1.0/u_resolution.x, 0.0), dy = vec2(0.0, 1.0/u_resolution.y);
    vec2 slope = vec2(dot(sampleLinear(v_uv+dx)-sampleLinear(v_uv-dx),w),
                      dot(sampleLinear(v_uv+dy)-sampleLinear(v_uv-dy),w));
    float cut = dot(slope,vec2(0.8,0.6));
    vec3 edge = 0.5+0.5*cos(vec3(0.0,2.1,4.2)+7.0*cut+0.18*u_time);
    gl_FragColor = compositePigment(base, edge, 0.54*u_bevel*smoothstep(0.003,0.16,length(slope)));
}`),
  pass('mercury_sheen', 'Mercury Sheen', 'Colour', {
    polish: number('Polish', 0.15, 1, 0.68),
  }, geometry + pigmentPass + `
void main() {
    vec3 base = sampleLinear(v_uv);
    float y = dot(base,w);
    vec2 slope = vec2(dot(sampleLinear(v_uv+vec2(1.0/u_resolution.x,0.0)),w)-y,
                      dot(sampleLinear(v_uv+vec2(0.0,1.0/u_resolution.y)),w)-y);
    vec3 normal = normalize(vec3(-7.0*slope,1.0));
    float fresnel = pow(1.0-normal.z, 2.0);
    float reflection = dot(normal.xy+screenPoint(),vec2(3.4,-1.8))-0.21*u_time;
    vec3 chrome = mix(vec3(0.28,0.56,0.78),vec3(0.96,0.71,0.45),0.5+0.5*cos(reflection));
    gl_FragColor = compositePigment(base, chrome, u_polish*(0.22+0.64*fresnel)*smoothstep(0.045,0.48,y));
}`),
  pass('spiral_current', 'Spiral Current', 'Distort', {
    pitch: number('Spiral pitch', 0.18, 1.2, 0.64),
  }, refraction + `
void main() {
    vec2 p = screenPoint();
    // Constant angular velocity at every radius. The softened logarithm
    // winds inner streamlines more tightly and stays finite at the centre.
    float angle = 0.105*u_time + u_pitch*log(0.035+length(p));
    vec3 tap = sampleLinearBilinear(texPoint(rotateBy(angle)*p));
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base,tap), 0.78);
}`),
  pass('cathedral_bloom', 'Cathedral Bloom', 'Glow & Blur', {
    radius: number('Glow radius', 0.003, 0.04, 0.017, 0.001),
  }, geometry + pigmentPass + bilinear + `
void main() {
    vec3 base = sampleLinear(v_uv), halo = vec3(0.0);
    float coverage = 0.0;
    for (int i = 0; i < 8; i++) {
        float k = float(i), r = sqrt((k+0.5)/8.0);
        vec2 offset = vec2(cos(2.39996*k)/aspect(),sin(2.39996*k));
        vec3 glass = sampleLinearBilinear(v_uv+u_radius*r*offset);
        float peak = max(glass.r,max(glass.g,glass.b));
        float span = peak-min(glass.r,min(glass.g,glass.b));
        float weight = (1.0-0.52*r)*smoothstep(0.26,0.86,peak)*smoothstep(0.04,0.45,span);
        halo += weight*glass;
        coverage += weight;
    }
    float open = smoothstep(0.015,0.16,dot(base,w));
    gl_FragColor = compositePigment(base, halo/max(coverage,0.0001), open*coverage/8.0);
}`),
  pass('inversion_halo', 'Inversion Halo', 'Distort', {
    rim: number('Rim width', 0.08, 0.38, 0.22),
  }, refraction + `
void main() {
    vec2 p = screenPoint();
    float edge = 2.0*max(abs(v_uv.x-0.5),abs(v_uv.y-0.5));
    // Circle inversion in isotropic coordinates. Only the outer frame is visible.
    vec2 inner = p*(0.19/max(dot(p,p),0.02));
    vec3 base = sampleLinear(v_uv), echo = sampleLinearBilinear(texPoint(inner));
    gl_FragColor = compositePigment(base, refractedInk(base,echo), 0.68*smoothstep(1.0-u_rim,1.0,edge));
}`),
  pass('silk_refract', 'Silk Refract', 'Distort', {
    depth: number('Glass depth', 0.001, 0.015, 0.007, 0.001),
  }, refraction + `
void main() {
    vec2 p = screenPoint() - vec2(0.015,0.010)*u_time;
    vec2 grain = vec2(dot(p,vec2(19.0,8.0)),dot(p,vec2(-11.0,22.0)));
    vec2 slope = sin(grain) + 0.37*sin(2.13*grain.yx+0.72*cos(grain));
    vec3 base = sampleLinear(v_uv);
    vec3 tap = sampleLinearBilinear(texPoint(screenPoint()+u_depth*slope));
    vec3 enamel = refractedInk(base,tap) + 0.035*dot(slope,vec2(0.6,0.4))*vec3(0.6,0.9,1.4);
    gl_FragColor = compositePigment(base, enamel, 0.82);
}`),
]);
