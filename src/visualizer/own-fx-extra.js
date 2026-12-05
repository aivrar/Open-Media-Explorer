import {
  chroma, geometry, number, pass, refraction,
} from './own-fx-parts.js';

/*
 * Native passes of effects phase 5, flash-safe by construction: each one
 * writes every pixel at the live frame's own Rec. 709 luminance (in linear
 * light), so whatever it draws changes colour, never light.
 *
 * chroma_ghost  a feedback trail: the last frame, drifted a little outward
 *               (or inward) with a slight curl and split into three spectral
 *               taps, its hue turned a little each frame, then pinned to the
 *               live frame's luminance before it is mixed in. Its drift, curl,
 *               hue turn and persistence are per 60 fps frame and scaled by
 *               u_fstep, so it looks the same at 15, 30 or 60 fps.
 * tempo_ripple  concentric refraction rings travelling outward on u_time,
 *               which fx-clock.js speeds up with the song's tempo (it is not
 *               a trigger and not a stepped pass), with a small prism split
 *               along each crest. The displacement is bounded (Ripple depth),
 *               fades to nothing at the centre (no pinch, no division by a
 *               zero radius) and toward the corners.
 *
 * GLSL ES 1.00 (fx-programs.js fxFragment rewrites it for WebGL 2): no
 * derivatives, round, trunc, hyperbolic functions, integer operators or
 * reserved names; every division guarded.
 */
export const OWN_FX_EXTRA_DEFS = Object.freeze([
  pass('chroma_ghost', 'Chroma Ghost', 'Feedback', {
    decay: number('Persistence', 0.45, 0.9, 0.78), drift: number('Drift', -0.018, 0.018, 0.008, 0.001),
    shift: number('Hue turn', -0.025, 0.025, 0.012, 0.001),
  }, geometry + chroma + `
vec3 ghostTap(vec2 p, float spread) {
    // 1.0 + drift*spread stays in 0.97..1.03: never zero or negative.
    float grow = pow(1.0 + u_drift*spread, u_fstep);
    vec2 at = rotateBy(0.35*u_drift*u_fstep)*p / grow;
    return srgbToLinear(texture2D(u_prev, texPoint(at)).rgb);
}
void main() {
    vec2 p = screenPoint();
    vec3 rgb = sampleLinear(v_uv);
    float y = dot(rgb, w);
    vec3 ghost = vec3(ghostTap(p, 1.35).r, ghostTap(p, 1.0).g, ghostTap(p, 0.65).b);
    ghost = rotateChroma(ghost, 6.283185*u_shift*u_fstep);
    ghost = atLuminance(ghost, y);
    float k = pow(clamp(u_decay*u_mix, 0.0, 0.94), max(u_fstep, 0.001));
    gl_FragColor = vec4(linearToSrgb(mix(rgb, ghost, k)), 1.0);
}`, { history: true }),
  pass('tempo_ripple', 'Tempo Ripple', 'Distort', {
    rings: number('Rings', 2, 8, 4.5), depth: number('Ripple depth', 0.003, 0.028, 0.014, 0.001),
    spread: number('Prism spread', 0, 0.018, 0.008, 0.001),
  }, refraction + `
void main() {
    vec2 p = screenPoint();
    float r = length(p);
    vec2 outward = p / max(r, 0.0001);
    float phase = 6.283185*r*u_rings - 1.7*u_time;
    float envelope = smoothstep(0.0, 0.14, r)*(1.0 - smoothstep(0.62, 1.05, r));
    vec2 bend = outward*(u_depth*sin(phase)*envelope);
    vec2 side = outward*(u_spread*cos(phase)*envelope);
    vec3 tap = sampleLinearBilinear(texPoint(p + bend));
    vec3 prism = vec3(sampleLinear(texPoint(p + bend + side)).r, tap.g, sampleLinear(texPoint(p + bend - side)).b);
    vec3 base = sampleLinear(v_uv);
    gl_FragColor = compositePigment(base, refractedInk(base, prism), 0.9);
}`),
]);
