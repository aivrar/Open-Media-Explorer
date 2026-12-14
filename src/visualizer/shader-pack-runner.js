/** WebGL2 fragment scenes share the renderer's compiler, lifetime and FX target. */
const VERTEX = '#version 300 es\n' + [
  'void main() {',
  '  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);',
  '  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);',
  '}',
].join('\n');

// Even scenes without uOpen can feel the zoom punch. Leave extension
// directives ahead of all declarations in personal shaders that use them.
export function shaderSources(source) {
  let frag = source;
  const version = /^(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*#[ \t]*version[^\n]*\n/.exec(source);
  const tokens = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\bgl_FragCoord\b/g;
  if (version && !/#\s*extension\b|\bomeView\b|\bvec4\s+gl_FragCoord\b|#\s*define\s+gl_FragCoord\b/.test(source)) {
    const head = version[0];
    const body = source.slice(head.length);
    const adjusted = body.replace(tokens, (token) => token !== 'gl_FragCoord' ? token :
      '(vec4(gl_FragCoord.xy * omeView.z + omeView.xy, gl_FragCoord.zw))');
    if (adjusted !== body) frag = head + 'uniform highp vec3 omeView;\n' + adjusted;
  }
  return { vert: VERTEX, frag };
}

const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const unit = (value) => Math.max(0, Math.min(1, finite(value, 0)));
const follow = (value, target, dt, rate) => value + (target - value) * (1 - Math.exp(-dt * rate));

export function shaderUniforms(gl, program) {
  const uniforms = new Map();
  const samplers = [];
  const unsupported = new Set([gl.SAMPLER_CUBE, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY,
    gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW, gl.INT_SAMPLER_2D, gl.INT_SAMPLER_3D,
    gl.INT_SAMPLER_CUBE, gl.INT_SAMPLER_2D_ARRAY, gl.UNSIGNED_INT_SAMPLER_2D, gl.UNSIGNED_INT_SAMPLER_3D,
    gl.UNSIGNED_INT_SAMPLER_CUBE, gl.UNSIGNED_INT_SAMPLER_2D_ARRAY]);
  unsupported.delete(undefined);
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let index = 0; index < count; index += 1) {
    const info = gl.getActiveUniform(program, index);
    if (!info) continue;
    if (unsupported.has(info.type)) return null;
    if (info.type === gl.SAMPLER_2D) samplers.push(info);
    if (info.size === 1) uniforms.set(info.name, info.type);
  }
  return { uniforms, samplers };
}

export function createShaderRunner(gl, at, { uniforms, samplers }, emptyTexture) {
  const typed = (name, type) => uniforms.get(name) === type ? at(name) : null;
  const mouse = typed('iMouse', gl.FLOAT_VEC4);
  const date = typed('iDate', gl.FLOAT_VEC4);
  const view = typed('omeView', gl.FLOAT_VEC3);
  const float = (name, value) => { const loc = typed(name, gl.FLOAT); if (loc != null) gl.uniform1f(loc, value); };
  const int = (name, value) => { const loc = typed(name, gl.INT); if (loc != null) gl.uniform1i(loc, value); };
  const resolution = ['uResolution', 'iResolution'].flatMap((name) => {
    const type = uniforms.get(name);
    if (type === gl.FLOAT_VEC2) return [(w, h) => gl.uniform2f(at(name), w, h)];
    if (type === gl.FLOAT_VEC3) return [(w, h) => gl.uniform3f(at(name), w, h, 1)];
    return [];
  });
  const openAt = at('uOpen');
  const openType = uniforms.get('uOpen');
  const hasLight = uniforms.get('uLightMode') === gl.INT || uniforms.get('uLight') === gl.INT;
  const hasCamera = uniforms.get('uView') === gl.INT || uniforms.get('uCamMode') === gl.INT;
  const samplerUnits = samplers.map(({ name, size }) => [at(name), new Int32Array(size)]);
  let last = null;
  let frozen = false;
  let time = 0;
  let step = 0;
  let frame = 0;
  let open = 0.32;
  let light = 0;
  let camera = 0;
  let angle = 0;
  let bar = null;
  let mood = 'auto';
  let x = 0.5;
  let y = 0.5;
  let zoom = 1;
  const today = date != null ? new Date() : null;

  return function draw(state, steer, w, h, controls = {}) {
    const still = state.still || state.reducedMotion || controls.held;
    const first = last === null;
    const now = finite(state.time, last ?? 0);
    const fresh = !still && (first || now > last);
    // loop.js integrates rate * limiter.speed, including tempo and surge.
    // Subtract held intervals without advancing twice on a redraw.
    const delta = first || !fresh || frozen ? 0 : now - last;
    if (first) time = Math.max(0, now);
    else if (fresh) { time += delta; frame += 1; }
    last = Math.max(now, last ?? now);
    frozen = Boolean(still);
    if (fresh) {
      const { audio = {}, beat = {}, drift } = state;
      const src = state.sources || {};
      const kick = unit(beat.kick);
      const swell = unit(controls.swell?.level ?? src.swell) * 0.65 + unit(controls.swell?.bass ?? src.bassSwell) * 0.35;
      // Keep the aperture accent inside the flash-limited kick envelope.
      const accent = kick * (0.65 + 0.35 * unit(src.thump));
      const nextMood = controls.moodLock || 'auto';
      const moodGain = nextMood === 'calm' ? 0.65 : nextMood === 'energetic' ? 1.1 : 1;
      const target = unit(0.22 + moodGain * (0.28 * swell + 0.2 * unit(audio.level)
        + 0.22 * unit(audio.bass) + 0.26 * accent));
      const dt = Math.min(0.1, Math.max(0, finite(state.dt, delta)));
      open = unit(follow(open, target, dt, target > open ? 12 : 4));
      const nextBar = Number.isFinite(drift?.musicBars) ? Math.floor(drift.musicBars) : null;
      const crossed = state.live !== false && nextBar != null && bar != null && nextBar > bar;
      const phrase = state.live !== false && (state.phraseCrossed || (crossed && Math.floor(nextBar / 4) > Math.floor(bar / 4)));
      const relight = mood !== nextMood || phrase || (crossed && Math.floor(nextBar / 2) > Math.floor(bar / 2));
      if (((hasLight && relight) || (hasCamera && phrase)) && controls.charge?.() !== false) {
        if (relight) light = (light + 1) % 4;
        if (phrase) { camera = 1 - camera; angle = (angle + 1) % 3; }
      }
      mood = nextMood;
      bar = nextBar;
      const nextX = unit(finite(steer.mouse?.[0], 0.5) + 0.035 * accent);
      const nextY = unit(finite(steer.mouse?.[1], 0.5) + 0.022 * unit(beat.snare) + 0.025 * swell);
      x = first ? nextX : follow(x, nextX, dt, 10);
      y = first ? nextY : follow(y, nextY, dt, 10);
      zoom = Math.min(1.25, Math.max(1, finite(steer.zoomMul, 1) * finite(state.zoom, 1) + 0.05 * (open - 0.22)));
    }
    if (still || fresh) step = delta;
    if (view != null) gl.uniform3f(view, w * 0.5 * (1 - 1 / zoom), h * 0.5 * (1 - 1 / zoom), 1 / zoom);
    for (const set of resolution) set(w, h);
    float('uTime', time);
    float('iTime', time);
    float('iTimeDelta', step);
    float('iFrameRate', step > 0 ? 1 / step : 0);
    int('iFrame', frame);
    if (openAt != null) {
      if (openType === gl.INT || openType === gl.BOOL) gl.uniform1i(openAt, Math.round(open));
      else if (openType === gl.FLOAT) gl.uniform1f(openAt, open);
    }
    int('uLightMode', light);
    int('uLight', light);
    int('uCamMode', camera);
    int('uView', angle);
    int('uDebug', 0);
    if (mouse != null) gl.uniform4f(mouse, w * x, h * y, 0, 0);
    if (date != null) {
      if (first || fresh) today.setTime(Date.now());
      gl.uniform4f(date, today.getFullYear(), today.getMonth() + 1, today.getDate(),
        today.getHours() * 3600 + today.getMinutes() * 60 + today.getSeconds() + today.getMilliseconds() / 1000);
    }
    if (samplerUnits.length) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, emptyTexture());
      for (const [location, units] of samplerUnits) gl.uniform1iv(location, units);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (samplerUnits.length) gl.bindTexture(gl.TEXTURE_2D, null);
  };
}
