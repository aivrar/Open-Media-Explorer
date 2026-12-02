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

const geometry = SAFE_ATAN_GLSL + `
float aspect() { return u_resolution.x / max(1.0, u_resolution.y); }
vec2 texPoint(vec2 p) {
    vec2 uv = 0.5 + p / vec2(aspect(), 1.0);
    return abs(mod(uv + 1.0, 2.0) - 1.0);
}
vec2 screenPoint() { return (v_uv-0.5) * vec2(aspect(), 1.0); }
mat2 rotateBy(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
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
]);
