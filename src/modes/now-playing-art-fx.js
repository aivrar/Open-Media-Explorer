/**
 * One artwork pass, with an optional transparent composite over the layout.
 * Loaded only for a selected effect and a decoded picture, which remains
 * the fallback if WebGL or the texture upload is unavailable.
 */
import { ART_EFFECTS, artFxMeta, isAnimatedArtFx, normalizeArtSettings } from '../lib/now-playing-art.js';
import { FX_TABLE } from '../visualizer/fx-catalog.js';
import { createFxPrograms } from '../visualizer/fx-programs.js';
import { OWN_FX_DEFS } from '../visualizer/own-fx.js';
import makeLibrary from '../visualizer/vendor/psychedelia/engine/post-fx-library.js';

// Use the table directly: building a second fxCatalog would replace the
// Visualizer's live catalog rows (including its palette lookups).
const definitions = [...makeLibrary({}).PostFxLibrary.list(), ...OWN_FX_DEFS];

// Local artwork shaders use the same cover sampling and dry/wet mix as
// catalog passes. Motion changes sample positions, never global exposure.
const noise = `
float hash(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}`;

const extremeBodies = {
  cyber_glitch: `
  float strip = floor(uv.y * 39.0);
  float beat = floor(u_time * 8.0 + hash(strip));
  float block = hash(strip + beat * 71.0);
  float fine = hash(floor(uv.y * 180.0) + beat * 29.0);
  float tear = smoothstep(0.68, 0.98, block);
  float edge = smoothstep(0.29, 0.5, abs(uv.x - 0.5));
  float streak = step(0.84, fine) * (0.4 + edge * 0.6);
  float slip = (hash(strip + beat * 19.0) - 0.5) * tear;
  uv.x += drive * (slip * 0.31 + streak * (fine - 0.91) * 1.7
    + 0.021 * edge * (fine - 0.5));
  float cell = 0.008 + 0.047 * max(tear, streak);
  uv.x = mix(uv.x, (floor(uv.x / cell) + 0.5) * cell, max(streak, tear));
  vec3 color = splitRGB(uv, drive * (0.013 + 0.044 * tear + 0.058 * streak));
  vec3 ink = mix(vec3(0.0, 0.85, 1.0), vec3(1.0, 0.02, 0.36), step(0.5, block));
  color += ink * (0.29 * streak + 0.11 * tear);
  vec2 grid = fract(gl_FragCoord.xy / vec2(3.0, 4.0)) - 0.5;
  float phosphor = 1.0 - smoothstep(0.22, 0.51, length(grid));
  color *= 0.32 + 1.08 * phosphor;
  `,
  signal_tear: `
  float roll = fract(uv.y + 0.27 * u_time);
  float bar = 1.0 - smoothstep(0.012, 0.117, abs(roll - 0.5));
  float drift = uv.y * 6.0 - u_time * 1.2;
  float shear = pow(fract(drift), 5.0) * (hash(floor(drift)) - 0.5);
  float line = hash(floor(gl_FragCoord.y / 2.0) + floor(u_time * 12.0));
  uv.x += drive * (0.28 * shear + bar * (0.11 + 0.046 * (line - 0.5))
    + 0.007 * sin(uv.y * 44.0 + u_time * 6.0));
  vec3 color = splitRGB(uv, drive * (0.009 + 0.036 * bar));
  vec3 echo = splitRGB(uv - vec2(0.058 * drive, 0.0), -0.027 * drive);
  color = mix(color, echo, vec3(0.29, 0.11, 0.32));
  color += vec3(0.68, 0.92, 1.0) * bar * line * 0.26;
  color *= 0.93 + 0.11 * sin(gl_FragCoord.y * 2.1);
  `,
  crt_overdrive: `
  float band = fract(uv.y * 0.86 - u_time * 0.29 + 0.3) - 0.5;
  float roll = exp(-band * band * 92.0);
  vec2 p = uv - 0.5;
  uv += drive * (p * dot(p, p) * 0.19 + vec2(0.031 * roll * sin(band * 30.0), 0.0));
  vec3 color = splitRGB(uv, drive * (0.008 + 0.03 * abs(p.x) + 0.023 * roll));
  vec2 d = vec2(0.006, 0.0);
  vec3 glow = (tap(uv + d) + tap(uv - d) + tap(uv + d.yx) + tap(uv - d.yx)) * 0.25;
  color += 0.59 * glow * glow + vec3(0.02, 0.14, 0.18) * roll;
  vec3 grille = 0.89 + 0.46 * cos(gl_FragCoord.x * 2.094395 + vec3(0.0, 2.094395, 4.18879));
  color *= grille * (0.88 + 0.31 * sin(gl_FragCoord.y * 1.571));
  `,
};

function extremeSource(id) {
  return `
uniform sampler2D u_tex;
uniform float u_time;
uniform float u_drive;
${noise}
vec3 tap(vec2 uv) { return texture2D(u_tex, uv).rgb; }
vec3 splitRGB(vec2 uv, float shift) {
  vec2 dx = vec2(shift, 0.0);
  return vec3(tap(uv + dx).r, tap(uv).g, tap(uv - dx).b);
}
void main() {
  vec2 uv = v_uv;
  float drive = u_drive;
  ${extremeBodies[id]}
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;
}

// FX_PINNED is documented in the catalog and enforced by its fixed numbers,
// allowed choices and ranges. Never use the library's unrestricted react map.
function safeValue(value, range) {
  if (typeof range === 'number') return range;
  if (!range) return value;
  if (range.pick) return range.pick.includes(value) ? value : range.pick[0];
  const [lo, hi, kind] = range.strength || range;
  return Math.max(lo, Math.min(hi, kind === 'int' ? Math.round(value) : value));
}

export function artworkPass(id, strength = 60) {
  if (!Object.hasOwn(ART_EFFECTS, id) || id === 'off') return null;
  const { extreme } = artFxMeta(id);
  const level = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength / 100)) : 0.6;
  const def = extreme ? { src: extremeSource(id), params: {} } : definitions.find(entry => entry.name === id);
  const row = extreme ? { ranges: {} } : FX_TABLE[id];
  if (!row || !def || def.options?.lut || def.options?.trigger || /\bu_(prev|age|lut)\b/.test(def.src)) return null;
  const values = {};
  for (const [name, param] of Object.entries(def.params)) {
    values[name] = safeValue(param.default, row.ranges[name]);
  }
  function tune(name, amount) {
    const range = row.ranges[name];
    const [lo, hi] = range.strength || range;
    values[name] = safeValue(lo + (hi - lo) * amount, range);
  }
  if (id === 'crt') {
    tune('curvature', 0);
    tune('scan_intensity', 0.65 + 0.35 * level);
    tune('mask', 0.65 + 0.35 * level);
  }
  if (id === 'glitch') {
    tune('intensity', 0.4 + 0.6 * level);
    tune('speed', 0.25 + 0.75 * level);
    tune('static', 0.4 * level);
    tune('rgb_shift', 0.45 + 0.55 * level);
    tune('blocks', 0.3 + 0.7 * level);
  }
  if (id === 'grain') values.fps = 24;
  if (id === 'vhs') {
    for (const name of ['jitter', 'tracking', 'bleed']) tune(name, 0.35 + 0.65 * level);
    tune('noise', 0.45 * level);
  }
  // Remap every sample (including the pass's helper functions) to the
  // centered cover crop. Preserve transparency for logos. Passes without a
  // native mix get an equivalent dry/wet mix in the same fragment shader.
  const nativeMix = Object.hasOwn(values, 'mix');
  // Move narrow strips several percent of the width between catalog tears.
  // Brightness and color-swap controls remain pinned to their safe values.
  const split = id === 'glitch' ? `
vec4 glitchSample(sampler2D tex, vec2 uv) {
  float strip = floor(uv.y * 27.0);
  float phase = sin(strip * 8.43 + u_time * 9.0);
  uv.x += u_artMix * 0.061 * smoothstep(0.61, 1.0, abs(phase)) * phase;
  vec2 dx = vec2((0.011 + 0.012 * abs(phase)) * u_artMix, 0.0);
  vec4 c = artSample(tex, uv);
  c.r = artSample(tex, uv + dx).r;
  c.b = artSample(tex, uv - dx).b;
  return c;
}` : '';
  const body = def.src.replace(/\btexture2D\b/g, split ? 'glitchSample' : 'artSample')
    .replace(/\bv_uv\b/g, 'artUv').replace(/\bgl_FragCoord\b/g, 'artCoord')
    .replace(/\bgl_FragColor\b/g, 'artResult').replace('void main()', 'void artPass()');
  const src = `
uniform vec2 u_artCrop;
uniform float u_artPulse;
uniform vec2 u_artSize;
${nativeMix ? '' : 'uniform float u_artMix;'}
vec2 artUv;
vec4 artCoord;
vec4 artResult;
vec4 artSample(sampler2D tex, vec2 uv) {
  return texture2D(tex, (uv - 0.5) * u_artCrop + 0.5);
}
${split ? 'vec4 glitchSample(sampler2D tex, vec2 uv);' : ''}
${body}
${split}
void main() {
  artUv = v_uv;
  artCoord = gl_FragCoord;
  if (u_artPulse > 0.0) {
    // A radial twist preserves area. Warp the finished effect's coordinates,
    // including screen-space patterns, without pulsing its color or exposure.
    vec2 p = v_uv - 0.5;
    float falloff = max(0.0, 1.0 - 4.0 * dot(p, p));
    float angle = u_artPulse * falloff * falloff;
    float c = cos(angle);
    float s = sin(angle);
    artUv = vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5;
    artCoord.xy += (artUv - v_uv) * u_artSize;
  }
  artPass();
  vec4 original = artSample(u_tex, artUv);
  gl_FragColor = vec4(${nativeMix ? 'artResult.rgb' : 'mix(original.rgb, artResult.rgb, u_artMix)'}, original.a);
}`;
  return { id, src, values, nativeMix, extreme, timed: isAnimatedArtFx(id), fps: row.cost === 'heavy' ? 15 : 24 };
}

// The artwork texture and canvas use straight alpha and bottom-up UVs.
const glitchEffects = new Set(['glitch', 'vhs', 'crt', 'cyber_glitch', 'signal_tear', 'crt_overdrive']);
const bleedSource = `
uniform sampler2D u_tex;
uniform vec4 u_artRect;
uniform float u_time;
uniform float u_drive;
uniform float u_spillPulse;
uniform vec2 u_paneSize;
uniform float u_radius;
uniform float u_glitch;
uniform float u_light;
${noise}
void main() {
  vec2 size = (u_artRect.zw - u_artRect.xy) * u_paneSize;
  vec2 pos = (v_uv - u_artRect.xy) * u_paneSize;
  vec2 uv = pos / size;
  // Signed distance in CSS pixels, independent of canvas resolution.
  float shortSide = min(size.x, size.y);
  float radius = min(u_radius, shortSide * 0.5);
  vec2 q = abs(pos - size * 0.5) - size * 0.5 + radius;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
  float coverMask = 1.0 - smoothstep(-0.65, 0.65, sd);
  vec4 cover = texture2D(u_tex, clamp(uv, 0.0, 1.0));
  if (sd < -0.65) {
    gl_FragColor = cover;
    return;
  }
  float limit = min(32.0, shortSide * 0.11);
  if (sd >= limit) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float d = max(sd, 0.0);
  float beat = floor(u_time * 6.0);
  float row = floor(pos.y);
  float fine = hash(row + beat * 107.0);
  float coarse = hash(floor(row * 0.23) + beat * 47.0);
  float rip = max(fine - 0.56, 0.0) * (0.32 + 0.58 * coarse);
  float reach = limit * min(1.0, (0.56 + rip * u_glitch) * (0.65 + 0.45 * u_drive));
  float feather = exp(-2.8 * d / limit) * (1.0 - smoothstep(0.0, limit, d));
  float hair = (1.0 - smoothstep(0.02, 0.12, abs(fract((pos.y + u_time * 17.0) / 11.0) - 0.5))) * feather;
  float trail = (1.0 - smoothstep(0.0, reach, d)) * feather;
  float alpha = (0.62 * trail + u_glitch * 0.24 * hair) * min(1.0, u_drive);
  alpha *= (1.0 - coverMask) * mix(1.0, 0.48, u_light);

  // Reflect nearby edge pixels. Only analog and glitch modes split channels.
  vec2 p = 1.0 - abs(mod(uv, 2.0) - 1.0);
  p = mix(p, vec2(0.5), 0.035 + 0.12 * u_spillPulse + 0.08 * d / limit);
  vec4 sampleColor = texture2D(u_tex, p);
  vec3 rgb = sampleColor.rgb;
  if (u_glitch > 0.5) {
    vec2 dx = vec2(0.012 + rip * 0.05, 0.0);
    rgb = vec3(texture2D(u_tex, p + dx).r, rgb.g, texture2D(u_tex, p - dx).b);
    vec3 tint = mix(vec3(0.0, 0.92, 1.0), vec3(1.0, 0.04, 0.47), step(0.51, fine));
    rgb = mix(rgb, tint, (0.14 + 0.25 * coarse) * (1.0 - 0.5 * u_light));
  }
  float artAlpha = coverMask * cover.a;
  alpha *= sampleColor.a;
  float total = artAlpha + alpha;
  gl_FragColor = vec4((cover.rgb * artAlpha + rgb * alpha) / max(0.0001, total), total);
}`;

export function createArtFx({ art, hero, image, doc, win, signal, reducedMotion, isPlaying, isSilent }) {
  let canvas, gl, programs, buffer, texture, observer, dprQuery, made, pass;
  let composite, targetTexture, framebuffer;
  let bleed = false;
  let theme = 'system';
  let lightQuery;
  const lightTheme = () => theme === 'light' || (theme === 'system' && lightQuery?.matches);
  let uploaded = null;
  let layout = null;
  let blockedSource = null;
  let watching = false;
  let suspended = false;
  let staticFrame = false;
  let lost = false;
  let destroyed = false;
  let frame = null;
  let unsubscribe;
  let config;
  let time = 0;
  let lastDraw = null;
  let punch = 0;
  let peak = 0;
  let envelope = 0;
  let sustain = 0;
  let lastBass = 0;
  let lastLevel = 0;
  const hidden = () => doc.hidden || doc.visibilityState === 'hidden';
  const playbackAudible = () => isPlaying?.() && !isSilent?.();

  function clearReaction() {
    peak = punch = envelope = sustain = lastBass = lastLevel = 0;
  }

  function pause() {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    lastDraw = null;
    unsubscribe?.();
    unsubscribe = null;
    clearReaction();
  }

  function hide() {
    pause();
    if (canvas) canvas.hidden = true;
    if (bleed) {
      hero.removeAttribute('data-art-bleed');
      hero.removeAttribute('data-art-fx-glitch');
    }
    image.classList?.remove('has-art-fx');
  }

  function dropBleed() {
    if (!composite) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(null);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    if (targetTexture) gl.deleteTexture(targetTexture);
    if (composite) programs.drop(composite.key);
    framebuffer = targetTexture = composite = null;
  }

  function release() {
    hide();
    observer?.disconnect();
    dprQuery?.removeEventListener?.('change', onDprChange);
    dprQuery = null;
    lightQuery?.removeEventListener?.('change', resize);
    lightQuery = null;
    win.removeEventListener?.('resize', resize);
    doc.removeEventListener('visibilitychange', refresh);
    watching = false;
    if (canvas) {
      canvas.removeEventListener('webglcontextlost', onLoss);
      canvas.removeEventListener('webglcontextrestored', onRestore);
      canvas.remove();
    }
    if (gl && !lost && !gl.isContextLost?.()) {
      gl.useProgram(null);
      dropBleed();
      programs?.destroy();
      if (texture) gl.deleteTexture(texture);
      if (buffer) gl.deleteBuffer(buffer);
      gl.getExtension?.('WEBGL_lose_context')?.loseContext();
    }
    framebuffer = targetTexture = composite = null;
    layout = uploaded = canvas = observer = gl = programs = made = texture = buffer = null;
    lost = false;
    time = 0;
  }

  function onLoss(event) {
    event.preventDefault();
    hide();
    lost = true;
    programs?.lost();
    framebuffer = targetTexture = composite = null;
    uploaded = made = texture = buffer = null;
  }

  function onRestore() {
    lost = false;
    refresh();
  }

  function onDprChange() {
    dprQuery?.removeEventListener?.('change', onDprChange);
    dprQuery = win.matchMedia?.(`(resolution: ${win.devicePixelRatio || 1}dppx)`);
    dprQuery?.addEventListener?.('change', onDprChange);
    resize();
  }

  function placeCanvas() {
    canvas.style.width = canvas.style.height = canvas.style.borderRadius = '';
    canvas.style.background = canvas.style.filter = '';
    (bleed ? hero : art).appendChild(canvas);
  }

  function mount() {
    canvas = doc.createElement('canvas');
    canvas.className = 'np-art-fx-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.hidden = true;
    const options = { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false };
    gl = canvas.getContext('webgl2', options);
    const mode = gl ? 'webgl2' : 'webgl';
    gl ||= canvas.getContext('webgl', options);
    if (!gl) return;
    programs = createFxPrograms({
      gl: () => gl, mode, alive: () => !lost, internal: () => false, changed() {},
      stats: { compiles: 0, failed: 0, programsDeleted: 0 },
    });
    canvas.addEventListener('webglcontextlost', onLoss);
    canvas.addEventListener('webglcontextrestored', onRestore);
    lightQuery = win.matchMedia?.('(prefers-color-scheme: light)');
    lightQuery?.addEventListener?.('change', resize);
    win.addEventListener?.('resize', resize);
    placeCanvas();
    if (win.ResizeObserver) {
      observer = new win.ResizeObserver(resize);
      observer.observe(image);
      if (hero) {
        observer.observe(hero);
        observer.observe(art);
        const info = hero.querySelector?.('.np-info');
        if (info) observer.observe(info);
      }
    }
    onDprChange();
  }

  function initialize() {
    buffer = gl.createBuffer();
    texture = gl.createTexture();
    if (!buffer || !texture) throw new Error('Artwork texture unavailable');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    bindNewTexture(texture);
  }

  function bindNewTexture(tex) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  }

  function prepareBleed(width, height, x, y, w, h) {
    if (!composite) {
      composite = programs.start('art_bleed', bleedSource, true);
      if (composite.state !== 'ready') throw new Error('Artwork composite unavailable');
      framebuffer = gl.createFramebuffer();
      targetTexture = gl.createTexture();
      if (!framebuffer || !targetTexture) throw new Error('Artwork framebuffer unavailable');
      bindNewTexture(targetTexture);
    }
    if (composite.width !== width || composite.height !== height) {
      gl.bindTexture(gl.TEXTURE_2D, targetTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, targetTexture, 0);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete artwork framebuffer');
      composite.width = width;
      composite.height = height;
    }
    gl.useProgram(composite.program);
    programs.set1i(composite, 'u_tex', 0);
    const style = win.getComputedStyle(image);
    const radius = parseFloat(style.borderTopLeftRadius) || parseFloat(win.getComputedStyle(art).borderTopLeftRadius) || 0;
    gl.uniform2f(programs.location(composite, 'u_paneSize'), layout.outerWidth, layout.outerHeight);
    programs.set1f(composite, 'u_radius', radius);
    programs.set1f(composite, 'u_glitch', glitchEffects.has(pass.id) ? 1 : 0);
    programs.set1f(composite, 'u_light', layout.light ? 1 : 0);
    // Match the backing to the actual contained image, including wide logos.
    if (hero.style?.setProperty) {
      hero.style.setProperty('--np-fx-inset', [y, 1 - x - w, 1 - y - h, x].map(n => n * 100 + '%').join(' '));
      hero.style.setProperty('--np-fx-radius', radius + 'px');
      hero.style.setProperty('--np-fx-background', style.background);
    }
    gl.uniform4f(programs.location(composite, 'u_artRect'), x, 1 - y - h, x + w, 1 - y);
  }

  function use(program, tex, width, height) {
    gl.useProgram(program.program);
    gl.viewport(0, 0, width, height);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.enableVertexAttribArray(program.position);
    gl.vertexAttribPointer(program.position, 2, gl.FLOAT, false, 0, 0);
  }

  function applyStrength() {
    gl.useProgram(made.program);
    for (const [name, value] of Object.entries(pass.values)) programs.set1f(made, 'u_' + name, value);
    const level = config.nowPlayingArtFxStrength / 100;
    programs.set1f(made, pass.nativeMix ? 'u_mix' : 'u_artMix', pass.extreme ? 1 - (1 - level) ** 2 : level);
  }

  function draw(redrawArt = true) {
    const level = config.nowPlayingArtFxStrength / 100;
    const clock = staticFrame ? 0 : time;
    if (redrawArt) {
      if (bleed) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        use(made, texture, composite.width, composite.height);
      }
      programs.set1f(made, 'u_time', pass.timed ? clock : 0);
      programs.set1f(made, 'u_artPulse', punch * level);
      if (pass.extreme) programs.set1f(made, 'u_drive', 0.46 + 0.84 * level);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (bleed) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      use(composite, targetTexture, canvas.width, canvas.height);
      programs.set1f(composite, 'u_time', clock);
      programs.set1f(composite, 'u_drive', Math.sqrt(level) * (pass.extreme ? 1.45 : 1.0));
      programs.set1f(composite, 'u_spillPulse', punch * Math.sqrt(level));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  function schedule() {
    if (frame === null) frame = win.requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = null;
    if (destroyed || lost || !canvas || canvas.hidden || staticFrame) return;
    if (!drawable() || gl.isContextLost?.()) return hide();
    if (!Number.isFinite(now)) return schedule();
    const interval = 1000 / pass.fps;
    const elapsed = lastDraw === null || now < lastDraw ? interval : now - lastDraw;
    if (elapsed < interval) return schedule();
    lastDraw = now;
    const dt = Math.min(0.1, elapsed / 1000);
    const previous = punch;
    if (!playbackAudible()) clearReaction();
    else {
      // Keep the strongest onset since the last draw. The slower envelope
      // follows sustained sound, while a kick releases in about 230 ms.
      envelope = follow(envelope, sustain, dt, 8);
      punch = Math.max(peak, envelope, follow(punch, envelope, dt, 13));
      peak = 0;
    }
    if (pass.timed || bleed) time += dt * 0.55;
    // A still filter can reuse its FBO while just the spill moves.
    draw(pass.timed || previous !== punch);
    if (pass.timed || bleed || punch !== envelope || envelope !== sustain) schedule();
    else lastDraw = null;
  }

  function follow(value, target, dt, rate) {
    const delta = (value - target) * Math.exp(-dt * rate);
    return Math.abs(delta) < 0.003 ? target : target + delta;
  }

  function resetAudio() {
    const redraw = punch > 0;
    clearReaction();
    if (redraw && !canvas?.hidden && drawable() && !gl?.isContextLost?.()) draw();
    if (!pass?.timed && !bleed && frame !== null) {
      win.cancelAnimationFrame(frame);
      frame = lastDraw = null;
    }
  }

  function audio(frameData) {
    if (staticFrame || !config.nowPlayingArtFxReactive) return;
    if (!frameData.active || !playbackAudible()) return resetAudio();
    const bass = Number.isFinite(frameData.bass) ? Math.max(0, Math.min(1, frameData.bass)) : 0;
    const level = Number.isFinite(frameData.level) ? Math.max(0, Math.min(1, frameData.level)) : 0;
    const onset = 2.4 * Math.max(0, bass - lastBass) + 1.2 * Math.max(0, level - lastLevel);
    lastBass = bass;
    lastLevel = level;
    sustain = 0.32 * bass + 0.12 * level;
    if (onset >= 0.045) peak = Math.max(peak, Math.min(1, sustain + onset));
    if (peak > punch || sustain !== envelope) schedule();
  }

  function measure() {
    const rect = image.getBoundingClientRect();
    const area = bleed ? hero.getBoundingClientRect() : rect;
    return {
      width: rect.width, height: rect.height, dpr: win.devicePixelRatio,
      outerWidth: area.width, outerHeight: area.height, light: bleed && Boolean(lightTheme()),
      left: bleed ? rect.left - area.left : 0, top: bleed ? rect.top - area.top : 0,
    };
  }

  function resize() {
    if (!layout || destroyed || lost || suspended || hidden()) return;
    const next = measure();
    if (Object.keys(next).some(key => next[key] !== layout[key])) refresh();
  }

  function drawable() {
    return !suspended && !hidden() && !hero?.hidden && !art.hidden && !image.hidden
      && image.complete && image.naturalWidth > 0 && image.naturalHeight > 0 && (image.currentSrc || image.src);
  }

  function refresh() {
    if (destroyed || !pass || lost) return;
    hide();
    if (!drawable()) return;
    const source = image.currentSrc || image.src;
    if (source === blockedSource) return;
    try {
      if (!canvas) mount();
      if (!gl) return;
      layout = measure();
      const rect = layout;
      const { outerWidth, outerHeight, left, top } = rect;
      if (!rect.width || !rect.height || !outerWidth || !outerHeight) return;
      const style = win.getComputedStyle(image);
      const ratio = image.naturalWidth / image.naturalHeight;
      const contain = style.objectFit === 'contain';
      const w = contain ? Math.min(rect.width, rect.height * ratio) : rect.width;
      const h = contain ? Math.min(rect.height, rect.width / ratio) : rect.height;
      const scale = Math.min(win.devicePixelRatio || 1, 2048 / Math.max(w, h));
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      const outerScale = Math.min(scale, 3072 / Math.max(outerWidth, outerHeight));
      const cw = bleed ? Math.max(1, Math.round(outerWidth * outerScale)) : width;
      const ch = bleed ? Math.max(1, Math.round(outerHeight * outerScale)) : height;
      if (!bleed) {
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        canvas.style.borderRadius = style.borderRadius;
        canvas.style.background = style.background;
        canvas.style.filter = style.filter;
      }
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      if (!texture) initialize();
      if (made?.key !== pass.id) {
        if (made) {
          gl.useProgram(null);
          programs.drop(made.key);
        }
        made = programs.start(pass.id, pass.src, true);
      }
      if (made.state !== 'ready') return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (uploaded !== source) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (gl.getError() !== gl.NO_ERROR) return;
        uploaded = source;
      }
      if (bleed) {
        prepareBleed(width, height, (left + (rect.width - w) / 2) / outerWidth,
          (top + (rect.height - h) / 2) / outerHeight, w / outerWidth, h / outerHeight);
      }
      use(made, texture, width, height);
      programs.set1i(made, 'u_tex', 0);
      gl.uniform2f(programs.location(made, 'u_resolution'), width, height);
      gl.uniform2f(programs.location(made, 'u_artSize'), width, height);
      const crop = w / h / ratio;
      gl.uniform2f(programs.location(made, 'u_artCrop'), Math.min(1, crop), Math.min(1, 1 / crop));
      applyStrength();
      staticFrame = reducedMotion();
      draw();
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost?.()) return;
      canvas.hidden = false;
      if (bleed) {
        hero.setAttribute('data-art-bleed', 'on');
        if (glitchEffects.has(pass.id)) hero.setAttribute('data-art-fx-glitch', 'true');
      }
      image.classList?.add('has-art-fx');
      if (staticFrame) return;
      if (config.nowPlayingArtFxReactive) unsubscribe = signal?.subscribe(audio, { fps: 30 });
      if (pass.timed || bleed) schedule();
    } catch (error) {
      // A cross-origin image can display normally but refuse texture upload.
      if (error?.name === 'SecurityError') blockedSource = source;
      hide();
      if (gl && !lost) dropBleed();
    }
  }

  function update(settings) {
    if (destroyed) return;
    suspended = false;
    const previous = config;
    theme = settings.theme || doc.documentElement?.dataset?.theme || 'system';
    config = normalizeArtSettings(settings);
    if (!config.nowPlayingArtFxStrength || config.nowPlayingArtFx === 'off') {
      pass = null;
      blockedSource = null;
      if (watching) release();
      return;
    }
    const spill = Boolean(hero && config.nowPlayingArtFxBleed);
    const placementChanged = bleed !== spill;
    if (placementChanged) {
      hide();
      if (gl && !lost) dropBleed();
      bleed = spill;
      if (gl) placeCanvas();
    }
    const changed = pass?.id !== config.nowPlayingArtFx;
    const strengthChanged = previous?.nowPlayingArtFxStrength !== config.nowPlayingArtFxStrength;
    if (changed) time = 0;
    if (changed || strengthChanged) {
      pass = artworkPass(config.nowPlayingArtFx, config.nowPlayingArtFxStrength);
    }
    if (!watching) {
      doc.addEventListener('visibilitychange', refresh);
      watching = true;
    }
    if (!changed && !placementChanged && canvas && !canvas.hidden && drawable() && uploaded === (image.currentSrc || image.src)
        && staticFrame === reducedMotion() && previous.nowPlayingArtFxReactive === config.nowPlayingArtFxReactive) {
      if (strengthChanged) {
        applyStrength();
        draw();
      }
      resize();
      return;
    }
    refresh();
  }

  function destroy() {
    destroyed = true;
    release();
  }
  return { update, resetAudio, hide() { suspended = true; hide(); }, destroy };
}
