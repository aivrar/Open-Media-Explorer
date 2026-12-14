/**
 * One Visualizer pass over the decoded Now Playing picture. Imported only
 * while a picture and an effect are selected. The image is the fallback.
 */
import { ART_EFFECTS, normalizeArtSettings } from '../lib/now-playing-art.js';
import { FX_TABLE } from '../visualizer/fx-catalog.js';
import { createFxPrograms } from '../visualizer/fx-programs.js';
import { OWN_FX_DEFS } from '../visualizer/own-fx.js';
import makeLibrary from '../visualizer/vendor/psychedelia/engine/post-fx-library.js';

// Use the table directly: building a second fxCatalog would replace the
// Visualizer's live catalog rows (including its palette lookups).
const definitions = [...makeLibrary({}).PostFxLibrary.list(), ...OWN_FX_DEFS];
const timed = new Set(['grain', 'vhs', 'liquid_glass', 'wave', 'neon_contour', 'holo_foil', 'velvet_duotone']);

// FX_PINNED is documented in the catalog and enforced by its fixed numbers,
// allowed choices and ranges. Never use the library's unrestricted react map.
function safeValue(value, range) {
  if (typeof range === 'number') return range;
  if (!range) return value;
  if (range.pick) return range.pick.includes(value) ? value : range.pick[0];
  const [lo, hi, kind] = range.strength || range;
  return Math.max(lo, Math.min(hi, kind === 'int' ? Math.round(value) : value));
}

export function artworkPass(id) {
  if (!Object.hasOwn(ART_EFFECTS, id) || id === 'off') return null;
  const def = definitions.find(entry => entry.name === id);
  const row = FX_TABLE[id];
  if (!row || !def || def.options?.lut || def.options?.trigger || /\bu_(prev|age|lut)\b/.test(def.src)) return null;
  const values = {};
  for (const [name, param] of Object.entries(def.params)) {
    values[name] = safeValue(param.default, row.ranges[name]);
  }
  // Keep the picture legible at the edges and avoid rapidly changing lines.
  if (id === 'crt') values.curvature = row.ranges.curvature[0];
  if (id === 'glitch') {
    values.static = 0;
    values.speed = row.ranges.speed[0];
    values.intensity = row.ranges.intensity.strength[0];
    values.rgb_shift = row.ranges.rgb_shift[0];
    values.blocks = row.ranges.blocks[0];
  }
  if (id === 'grain') values.fps = 24;
  if (id === 'vhs') {
    for (const name of ['jitter', 'tracking', 'noise']) values[name] = row.ranges[name][0];
  }
  const link = Object.keys(row.links || {})[0];
  const range = row.ranges[link];
  const bounds = range?.strength || range;
  const grid = id === 'halftone' || id === 'stained_glass';
  const depth = link ? (bounds[1] - bounds[0]) * (grid ? 0.01 : 0.06) : 0;

  // Remap every sample (including the pass's helper functions) to the
  // centered cover crop. Preserve transparency for logos. Passes without a
  // native mix get an equivalent dry/wet mix in the same fragment shader.
  // For passes without an approved link, bend only the texture coordinates
  // inside the picture. The border, light levels and pass controls stay fixed.
  const nativeMix = Object.hasOwn(values, 'mix');
  const body = def.src.replace(/\btexture2D\b/g, 'artSample')
    .replace(/\bgl_FragColor\b/g, 'artResult').replace('void main()', 'void artPass()');
  const src = `
uniform vec2 u_artCrop;
${link ? '' : 'uniform float u_artPulse;'}
${nativeMix ? '' : 'uniform float u_artMix;'}
vec4 artResult;
vec4 artSample(sampler2D tex, vec2 uv) {
  vec2 p = uv - 0.5;
  ${link ? '' : 'p *= 1.0 - u_artPulse * max(0.0, 1.0 - 4.0 * dot(p, p));'}
  return texture2D(tex, p * u_artCrop + 0.5);
}
${body}
void main() {
  artPass();
  vec4 original = artSample(u_tex, v_uv);
  gl_FragColor = vec4(${nativeMix ? 'artResult.rgb' : 'mix(original.rgb, artResult.rgb, u_artMix)'}, original.a);
}`;
  return {
    id, src, values, nativeMix, link, timed: timed.has(id), fps: row.cost === 'heavy' ? 15 : 24,
    linkedValue: link ? amount => safeValue(values[link] + depth * amount, range) : null,
  };
}

export function createArtFx({ art, image, doc, win, signal, reducedMotion, isPlaying, isSilent }) {
  let canvas, gl, programs, buffer, texture, observer, made, pass;
  let uploaded = null;
  let layout = null;
  let blockedSource = null;
  let watching = false;
  let staticFrame = false;
  let lost = false;
  let destroyed = false;
  let frame = null;
  let unsubscribe;
  let config;
  let time = 0;
  let lastDraw = null;
  let energy = 0;
  let target = 0;
  const hidden = () => doc.hidden || doc.visibilityState === 'hidden';

  function pause() {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    lastDraw = null;
    unsubscribe?.();
    unsubscribe = null;
    target = energy = 0;
  }

  function hide() {
    pause();
    if (canvas) canvas.hidden = true;
    image.classList?.remove('has-art-fx');
  }

  function release() {
    hide();
    observer?.disconnect();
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
      programs?.destroy();
      if (texture) gl.deleteTexture(texture);
      if (buffer) gl.deleteBuffer(buffer);
      gl.getExtension?.('WEBGL_lose_context')?.loseContext();
    }
    layout = uploaded = canvas = observer = gl = programs = made = texture = buffer = null;
    lost = false;
    time = 0;
  }

  function onLoss(event) {
    event.preventDefault();
    hide();
    lost = true;
    programs?.lost();
    uploaded = made = texture = buffer = null;
  }

  function onRestore() {
    lost = false;
    refresh();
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
    win.addEventListener?.('resize', resize);
    art.appendChild(canvas);
    if (win.ResizeObserver) {
      observer = new win.ResizeObserver(resize);
      observer.observe(image);
    }
  }

  function initialize() {
    buffer = gl.createBuffer();
    texture = gl.createTexture();
    if (!buffer || !texture) throw new Error('Artwork texture unavailable');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  }

  function draw() {
    programs.set1f(made, 'u_time', staticFrame ? 0 : time);
    if (pass.link) programs.set1f(made, 'u_' + pass.link, pass.linkedValue(energy));
    else programs.set1f(made, 'u_artPulse', energy * 0.016 * config.nowPlayingArtFxStrength / 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function schedule() {
    if (frame === null) frame = win.requestAnimationFrame(tick);
  }

  function tick(now) {
    frame = null;
    if (destroyed || lost || hidden() || canvas.hidden || staticFrame) return;
    const interval = 1000 / pass.fps;
    const elapsed = lastDraw === null ? interval : now - lastDraw;
    if (elapsed < interval) return schedule();
    lastDraw = now;
    const dt = Math.min(0.1, elapsed / 1000);
    if (pass.timed) time += dt * 0.55;
    energy += (target - energy) * (1 - Math.exp(-dt * 6));
    if (Math.abs(target - energy) < 0.003) energy = target;
    draw();
    if (pass.timed || energy !== target) schedule();
    else lastDraw = null;
  }

  function audio(frameData) {
    const active = frameData.active && isPlaying() && !isSilent();
    const next = active ? Math.min(1, Math.max(0, 0.7 * (frameData.bass || 0) + 0.3 * (frameData.level || 0))) : 0;
    if (Math.abs(target - next) >= 0.003 || (target !== 0 && next === 0)) {
      target = next;
      schedule();
    }
  }

  function resize() {
    if (!layout || destroyed || lost || hidden()) return;
    const { width, height } = image.getBoundingClientRect();
    if (layout.width !== width || layout.height !== height || layout.dpr !== win.devicePixelRatio) refresh();
  }

  function refresh() {
    if (destroyed || !pass || lost) return;
    hide();
    if (hidden() || !image.complete || !image.naturalWidth || !image.naturalHeight) return;
    const source = image.currentSrc || image.src;
    if (source === blockedSource) return;
    try {
      if (!canvas) mount();
      if (!gl) return;
      const rect = image.getBoundingClientRect();
      layout = { width: rect.width, height: rect.height, dpr: win.devicePixelRatio };
      if (!rect.width || !rect.height) return;
      const style = win.getComputedStyle(image);
      const ratio = image.naturalWidth / image.naturalHeight;
      const contain = style.objectFit === 'contain';
      const w = contain ? Math.min(rect.width, rect.height * ratio) : rect.width;
      const h = contain ? Math.min(rect.height, rect.width / ratio) : rect.height;
      const scale = Math.min(win.devicePixelRatio || 1, 2048 / Math.max(w, h));
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      canvas.style.borderRadius = style.borderRadius;
      canvas.style.background = style.background;
      canvas.style.filter = style.filter;
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (!texture) initialize();
      if (made?.key !== pass.id) {
        if (made) {
          gl.useProgram(null);
          programs.drop(made.key);
        }
        made = programs.start(pass.id, pass.src, true);
      }
      if (made.state !== 'ready') return;
      if (uploaded !== source) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (gl.getError() !== gl.NO_ERROR) return;
        uploaded = source;
      }
      gl.viewport(0, 0, width, height);
      gl.useProgram(made.program);
      gl.enableVertexAttribArray(made.position);
      gl.vertexAttribPointer(made.position, 2, gl.FLOAT, false, 0, 0);
      programs.set1i(made, 'u_tex', 0);
      gl.uniform2f(programs.location(made, 'u_resolution'), width, height);
      const crop = w / h / ratio;
      gl.uniform2f(programs.location(made, 'u_artCrop'), Math.min(1, crop), Math.min(1, 1 / crop));
      for (const [name, value] of Object.entries(pass.values)) programs.set1f(made, 'u_' + name, value);
      programs.set1f(made, pass.nativeMix ? 'u_mix' : 'u_artMix', config.nowPlayingArtFxStrength / 100);
      staticFrame = reducedMotion();
      draw();
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost?.()) return;
      canvas.hidden = false;
      image.classList?.add('has-art-fx');
      if (staticFrame) return;
      if (config.nowPlayingArtFxReactive) unsubscribe = signal?.subscribe(audio, { fps: pass.fps });
      if (pass.timed) schedule();
    } catch (error) {
      // A cross-origin image can display normally but refuse texture upload.
      if (error?.name === 'SecurityError') blockedSource = source;
      hide();
    }
  }

  function update(settings) {
    if (destroyed) return;
    config = normalizeArtSettings(settings);
    if (!config.nowPlayingArtFxStrength || config.nowPlayingArtFx === 'off') {
      pass = null;
      blockedSource = null;
      if (watching) release();
      return;
    }
    if (pass?.id !== config.nowPlayingArtFx) {
      pass = artworkPass(config.nowPlayingArtFx);
      time = 0;
    }
    if (!watching) {
      doc.addEventListener('visibilitychange', refresh);
      watching = true;
    }
    refresh();
  }

  function destroy() {
    destroyed = true;
    release();
  }
  return { update, hide, destroy };
}
