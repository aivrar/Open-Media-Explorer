/**
 * The global reactions pass of the post effects stage (moved out of
 * fx-chain.js): Psychedelia's audio pass and its draw. The chain draws it
 * after the chosen effects, only when the values (fx-reactions.js) would
 * change something (reactionsIdle). Its names are exported by fx-chain.js
 * as before.
 */

/** Psychedelia's post-process.js audio pass (its AUDIO_PASS_SRC), as there. */
export const REACTION_SRC = [
  'uniform sampler2D u_tex;',
  'uniform vec2 u_resolution;',
  'uniform float u_zoom;',
  'uniform float u_rot;',
  'uniform float u_flash;',
  'uniform float u_hue;',
  'uniform float u_chroma;',
  'uniform float u_pump;',
  'uniform vec2 u_shake;',
  'vec3 hueRot(vec3 c, float a) {',
  '    vec3 k = vec3(0.57735);',
  '    float ca = cos(a);',
  '    return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);',
  '}',
  'vec2 mirrorUV(vec2 uv) { return 1.0 - abs(1.0 - mod(uv, 2.0)); }',
  'void main() {',
  '    float aspect = u_resolution.x / max(u_resolution.y, 1.0);',
  '    vec2 d = v_uv - 0.5;',
  '    d.x *= aspect;',
  '    float c = cos(u_rot), s = sin(u_rot);',
  '    d = mat2(c, -s, s, c) * d / max(u_zoom, 0.2);',
  '    d.x /= aspect;',
  '    vec2 uv = d + 0.5 + u_shake;',
  '    vec2 off = (v_uv - 0.5) * u_chroma * 2.0;',
  '    vec3 col;',
  '    col.r = texture2D(u_tex, mirrorUV(uv + off)).r;',
  '    col.g = texture2D(u_tex, mirrorUV(uv)).g;',
  '    col.b = texture2D(u_tex, mirrorUV(uv - off)).b;',
  '    if (abs(u_hue) > 0.0005) col = max(hueRot(col, u_hue * 6.28318), 0.0);',
  '    float l = dot(col, vec3(0.299, 0.587, 0.114));',
  '    col = max(mix(vec3(l), col, 1.0 + u_pump * 0.7), 0.0);',
  '    col = col * (1.0 + u_pump * 0.15) * (1.0 + u_flash * 0.9) + u_flash * 0.05;',
  '    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
  '}',
].join('\n');

/** Reactions that would change nothing this frame. */
export function reactionsIdle(values) {
  return !values || (Math.abs(values.rot) < 1e-4 && Math.abs(values.hue) < 1e-4 && values.chroma < 1e-5
    && values.pump < 1e-4 && values.flash < 1e-4 && Math.abs(values.shakeX) < 1e-5 && Math.abs(values.shakeY) < 1e-5);
}

/**
 * The reactions pass (`made`: its ready program) from `readTex` into `fb`
 * (null: the screen), at `width` x `height`, with this frame's `values`
 * (fx-reactions.js). `gl`: the context; `use`: the chain's set1i, set1f,
 * location and drawQuad.
 */
export function drawReactionPass(gl, made, {
  readTex, fb, width, height, values,
}, {
  set1i, set1f, location, drawQuad,
}) {
  const g = gl;
  g.bindFramebuffer(g.FRAMEBUFFER, fb);
  g.viewport(0, 0, width, height);
  g.useProgram(made.program);
  g.activeTexture(g.TEXTURE0);
  g.bindTexture(g.TEXTURE_2D, readTex);
  set1i(made, 'u_tex', 0);
  const res = location(made, 'u_resolution');
  if (res !== null && res !== undefined) g.uniform2f(res, width, height);
  set1f(made, 'u_zoom', 1);
  set1f(made, 'u_rot', values.rot);
  set1f(made, 'u_flash', values.flash);
  set1f(made, 'u_hue', values.hue);
  set1f(made, 'u_chroma', values.chroma);
  set1f(made, 'u_pump', values.pump);
  const shake = location(made, 'u_shake');
  if (shake !== null && shake !== undefined) g.uniform2f(shake, values.shakeX, values.shakeY);
  drawQuad(made);
}
