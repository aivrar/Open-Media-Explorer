import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  ART_DEFAULTS, ART_EFFECTS, NOW_PLAYING_ART_FX_MOTION, artFxMeta, isAnimatedArtFx, normalizeArtSettings,
} from '../src/lib/now-playing-art.js';
import { getState, normalizeSettings, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { artworkPass, createArtFx } from '../src/modes/now-playing-art-fx.js';
import { fxCatalog, FX_PINNED } from '../src/visualizer/fx-catalog.js';
import { fxFragment, fxVertex } from '../src/visualizer/fx-programs.js';
import makeLibrary from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';

test('every artwork shader has one texture, complete uniforms and only safe catalog parameters', () => {
  const catalog = fxCatalog(makeLibrary({}).PostFxLibrary);
  assert.equal(Object.keys(ART_EFFECTS).length, 23);
  assert.deepEqual(Object.keys(NOW_PLAYING_ART_FX_MOTION), Object.keys(ART_EFFECTS));
  const extremes = ['cyber_glitch', 'signal_tear', 'crt_overdrive'];
  const animated = ['glitch', 'grain', 'vhs', 'liquid_glass', 'wave', 'neon_contour', 'holo_foil', 'velvet_duotone', ...extremes];
  assert.equal(artworkPass('off'), null);
  assert.equal(artworkPass('trails'), null);
  for (const id of Object.keys(ART_EFFECTS).slice(1)) {
    const row = catalog.find(fx => fx.id === id);
    const extreme = extremes.includes(id);
    if (!extreme) assert.ok(row && !row.def.options?.lut && !row.def.options?.trigger, id);
    const motion = animated.includes(id) ? 'animated' : 'static';
    assert.deepEqual(artFxMeta(id), { id, label: ART_EFFECTS[id], motion, extreme });
    assert.equal(isAnimatedArtFx(id), animated.includes(id));
    const pass = artworkPass(id);
    assert.ok(pass, id);
    assert.equal(pass.timed, animated.includes(id), id);
    if (pass.timed) assert.ok(pass.src.match(/\bu_time\b/g).length > 1, id);
    for (const mode of ['webgl', 'webgl2']) {
      const src = fxFragment(pass.src, mode);
      assert.match(fxVertex(mode), /a_position/);
      assert.equal(src.match(/void main\(/g).length, 1, id);
      assert.doesNotMatch(src, /\bu_(prev|lut|age)\b/);
      assert.deepEqual(src.match(/uniform sampler2D \w+/g), ['uniform sampler2D u_tex'], id);
      const bound = new Set(['u_tex', 'u_time', 'u_resolution', 'u_artSize', 'u_artCrop', 'u_artMix', 'u_artPulse', 'u_drive',
        ...Object.keys(pass.values).map(key => 'u_' + key)]);
      for (const [, uniform] of src.matchAll(/uniform \w+ (\w+)/g)) assert.ok(bound.has(uniform), id + ' ' + uniform);
    }
    for (const [key, value] of Object.entries(pass.values)) {
      const range = row.ranges[key];
      assert.ok(Number.isFinite(value), id + ' ' + key);
      if (typeof range === 'number') assert.equal(value, range, FX_PINNED[id]);
      else if (range?.pick) assert.ok(range.pick.includes(value));
      else if (range) {
        const [min, max] = range.strength || range;
        assert.ok(value >= min && value <= max, id + ' ' + key);
      }
    }
  }
  assert.equal(artworkPass('crt').values.flicker, 0);
  assert.equal(artworkPass('glitch').values.color_swap, 0);
  const levels = [0, 10, 60, 100].map(n => artworkPass('glitch', n).values);
  for (const [i, values] of levels.entries()) {
    assert.equal(values.color_swap, 0);
    assert.ok(values.static <= 0.05);
    for (const name of ['intensity', 'speed', 'static', 'blocks', 'rgb_shift']) {
      if (i) assert.ok(values[name] > levels[i - 1][name], name);
    }
  }
  assert.ok(levels[2].intensity > 0.7 && levels[2].rgb_shift > 1 && levels[2].blocks > 0.2);
  assert.ok(artworkPass('crt').values.scan_intensity > 0.3);
  assert.ok(artworkPass('vhs').values.tracking > 0.25);
  assert.notEqual(artworkPass('dither').values.mode, 0);
});

test('artwork settings normalize and round-trip through the saved profile', (t) => {
  assert.deepEqual(normalizeArtSettings(normalizeSettings({})), ART_DEFAULTS);
  assert.deepEqual(normalizeArtSettings(null), ART_DEFAULTS);
  assert.equal(normalizeSettings({}).nowPlayingArtFxBleed, false);
  assert.equal(normalizeSettings({ nowPlayingArtFxBleed: 'true' }).nowPlayingArtFxBleed, false);
  const bad = { nowPlayingArtFx: '__proto__', nowPlayingArtFxStrength: NaN, nowPlayingArtFxReactive: 'false' };
  assert.deepEqual(normalizeArtSettings(normalizeSettings(bad)), ART_DEFAULTS);
  for (const [raw, expected] of [[-5, 0], [0, 0], [103, 100], ['70', 70], [null, 60], [Infinity, 60]]) {
    assert.equal(normalizeSettings({ nowPlayingArtFxStrength: raw }).nowPlayingArtFxStrength, expected);
  }
  class Storage extends Map {
    getItem(key) { return this.get(key) ?? null; }
    setItem(key, value) { this.set(key, String(value)); }
    removeItem(key) { this.delete(key); }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const settings = getState().settings;
  t.after(() => {
    getState().settings = settings;
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const storage = new Storage();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const saved = {
    nowPlayingArtFx: 'cyber_glitch', nowPlayingArtFxStrength: 30, nowPlayingArtFxReactive: false, nowPlayingArtFxBleed: true,
  };
  saveSettings(saved);
  assert.deepEqual(normalizeArtSettings(normalizeSettings(JSON.parse(storage.getItem(STORAGE_KEYS.settings)))), saved);
  const restored = new Storage();
  assert.equal(restoreProfileStorageValues(captureProfileStorage(storage), restored), true);
  assert.deepEqual(normalizeArtSettings(normalizeSettings(JSON.parse(restored.getItem(STORAGE_KEYS.settings)))), saved);
});

function rig() {
  const stats = { canvases: 0, contexts: 0, uploads: 0, draws: 0, deleted: [], uniforms: {}, frames: new Map() };
  const gl = {
    NO_ERROR: 0, getError: () => 0, getShaderParameter: () => !stats.failed, getProgramParameter: () => true,
    getShaderInfoLog: () => 'fixture', getAttribLocation: () => 0, getUniformLocation: (_, name) => name,
    shaderSource() {}, compileShader() {}, attachShader() {}, linkProgram() {}, useProgram() {},
    bindBuffer() {}, bufferData() {}, bindTexture() {}, pixelStorei() {}, texParameteri() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, viewport() {}, uniform1i() {},
    uniform2f(name, a, b) { stats.uniforms[name] = [a, b]; },
    uniform1f(name, value) { stats.uniforms[name] = value; },
    uniform4f(name, ...args) { stats.uniforms[name] = args; },
    bindFramebuffer(_, value) { stats.bound = value; },
    framebufferTexture2D() {},
    FRAMEBUFFER_COMPLETE: 1, checkFramebufferStatus: () => stats.incomplete ? 0 : 1,
    texImage2D(...args) {
      if (args.length === 9) {
        stats.target = args.slice(3, 5);
        return;
      }
      stats.uploads++;
      if (stats.tainted) throw new DOMException('No CORS', 'SecurityError');
    },
    drawArrays() { stats.draws++; if (stats.bound) stats.offscreen = (stats.offscreen || 0) + 1; },
  };
  for (const kind of ['Buffer', 'Program', 'Shader', 'Texture', 'Framebuffer']) {
    gl['create' + kind] = () => ({});
    gl['delete' + kind] = () => stats.deleted.push(kind);
  }
  const doc = new EventTarget();
  doc.createElement = () => {
    stats.canvases++;
    const canvas = Object.assign(new EventTarget(), {
      style: {}, setAttribute(key, value) { this[key] = value; },
      getContext(_, options) { stats.options = options; stats.contexts++; return stats.unavailable ? null : gl; },
      remove() { stats.removed = true; },
    });
    return canvas;
  };
  const art = { appendChild(canvas) { stats.canvas = canvas; stats.parent = this; } };
  const hero = {
    setAttribute(key, value) { this[key] = value; },
    removeAttribute(key) { delete this[key]; },
    appendChild(canvas) { stats.canvas = canvas; stats.parent = this; },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 1000, height: 800 }),
  };
  const image = {
    naturalWidth: 800, naturalHeight: 400, src: 'album', complete: true,
    classList: { add() { stats.replaced = true; }, remove() { stats.replaced = false; } },
    getBoundingClientRect: () => ({ left: 60, top: 120, width: 500, height: 500 }),
  };
  let serial = 0;
  const win = Object.assign(new EventTarget(), {
    devicePixelRatio: 3,
    matchMedia(query) {
      stats.dprQuery = Object.assign(new EventTarget(), { media: query });
      return stats.dprQuery;
    },
    getComputedStyle: () => ({ objectFit: stats.fit || 'cover' }),
    requestAnimationFrame(fn) { stats.frames.set(++serial, fn); return serial; },
    cancelAnimationFrame(id) { stats.frames.delete(id); },
    ResizeObserver: class {
      constructor(fn) { stats.resize = fn; }
      observe() {}
      disconnect() { stats.disconnected = true; }
    },
  });
  const signal = { subscribe(fn) { stats.audio = fn; return () => { stats.audio = null; }; } };
  const fx = createArtFx({ image, art, hero, doc, win, signal, isSilent: () => !!stats.muted, isPlaying: () => !stats.paused,
    reducedMotion: () => Boolean(stats.reduced) });
  const update = (id, strength = 60, reactive = true, bleed = false) => fx.update({
    nowPlayingArtFx: id, nowPlayingArtFxStrength: strength, nowPlayingArtFxReactive: reactive, nowPlayingArtFxBleed: bleed,
  });
  return { doc, image, hero, art, stats, fx, update, win };
}

test('Dynamic uses CSS pixels and rounded corners, and reserves neon color for glitch effects', () => {
  const { update, win, stats, hero, doc, fx } = rig();
  win.getComputedStyle = () => ({ objectFit: 'cover', borderTopLeftRadius: '18px' });
  doc.documentElement = { dataset: { theme: 'light' } };
  update('watercolour', 80, false, true);
  assert.deepEqual(stats.uniforms.u_paneSize, [1000, 800]);
  assert.equal(stats.uniforms.u_radius, 18);
  assert.equal(stats.uniforms.u_glitch, 0);
  assert.equal(stats.uniforms.u_light, 1);
  assert.equal(hero['data-art-fx-glitch'], undefined);
  doc.documentElement.dataset.theme = 'dark';
  update('crt', 80, false, true);
  assert.equal(stats.uniforms.u_glitch, 1);
  assert.equal(stats.uniforms.u_light, 0);
  assert.equal(hero['data-art-fx-glitch'], 'true');
  update('grain', 80, false, true);
  assert.equal(hero['data-art-fx-glitch'], undefined);
  fx.destroy();
});

test('Off and unloaded pictures do no GPU work. Reduced motion redraws only on changes', () => {
  const { stats, update, image, fx } = rig();
  update('off');
  image.complete = false;
  update('grain');
  assert.equal(stats.canvases + stats.contexts + stats.frames.size, 0);
  image.complete = true;
  stats.reduced = true;
  update('grain');
  stats.resize(); // The initial observation must not draw a second static frame.
  assert.equal(stats.draws, 1);
  assert.equal(stats.canvas.className, 'np-art-fx-canvas');
  assert.equal(stats.canvas['aria-hidden'], 'true');
  assert.equal(stats.canvas.hidden, false);
  assert.equal(stats.canvas.width, 1500);
  assert.equal(stats.replaced, true);
  assert.deepEqual(stats.uniforms.u_artCrop, [0.5, 1]);
  assert.equal(stats.frames.size, 0);
  assert.ok(!stats.audio);
  update('grain', 80);
  assert.equal(stats.uniforms.u_artMix, 0.8);
  assert.equal(stats.draws, 2);
  assert.equal(stats.uploads, 1);
  image.src = 'next';
  stats.fit = 'contain';
  update('prism_split', 50);
  assert.equal(stats.uniforms.u_mix, 0.5);
  assert.equal(stats.uploads, 2);
  assert.equal(stats.canvas.height, 750);
  assert.deepEqual(stats.uniforms.u_artCrop, [1, 1]);
  image.getBoundingClientRect = () => ({ width: 100, height: 100 });
  stats.resize();
  assert.equal(stats.canvas.width, 300);
  assert.equal(stats.canvas.height, 150);
  assert.equal(stats.uploads, 2);
  update('off');
  assert.ok(stats.removed && stats.disconnected);
  assert.equal(stats.replaced, false);
  fx.destroy();
});

test('motion, audio response, hidden tabs, context restoration and disposal', () => {
  const { stats, update, doc, fx } = rig();
  update('wave');
  const before = stats.uniforms.u_amplitude;
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.equal(stats.uniforms.u_amplitude, before);
  assert.equal(stats.uniforms.u_artPulse, 0.6);
  assert.equal(stats.frames.size, 1);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stats.frames.size, 0);
  assert.equal(stats.audio, null);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stats.frames.size, 1);
  assert.equal(stats.uniforms.u_artPulse, 0);
  const loss = new Event('webglcontextlost', { cancelable: true });
  stats.canvas.dispatchEvent(loss);
  assert.ok(loss.defaultPrevented && stats.canvas.hidden);
  assert.equal(stats.frames.size, 0);
  stats.canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(stats.uploads, 2);
  assert.equal(stats.canvas.hidden, false);
  update('wave', 60, false);
  assert.equal(stats.audio, null);
  assert.equal(stats.frames.size, 1);
  fx.destroy();
  assert.deepEqual(stats.deleted.sort(), ['Buffer', 'Program', 'Shader', 'Shader', 'Texture']);
  assert.equal(stats.frames.size, 0);
  assert.ok(stats.removed && stats.disconnected);
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stats.frames.size, 0);
});

function step(stats, now) {
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(now);
}

test('a kick drives geometry across all 22 effects without changing exposure or the dry/wet mix', () => {
  for (const id of Object.keys(ART_EFFECTS).slice(1)) {
    const { stats, update, fx } = rig();
    const pass = artworkPass(id);
    update(id);
    stats.audio({ active: true, bass: 0, level: 0 });
    const silent = { ...stats.uniforms };
    assert.equal(silent.u_artPulse, 0, id);
    stats.audio({ active: true, bass: 0.9, level: 0.6 });
    step(stats, 100);
    const hit = stats.uniforms;
    assert.equal(hit.u_artPulse, 0.6, id);
    assert.ok(Math.abs(hit.u_time - (pass.timed ? 0.55 / pass.fps : 0)) < 1e-8, id);
    for (const [key, value] of Object.entries(silent)) {
      if (['u_artPulse', 'u_time'].includes(key)) continue;
      assert.deepEqual(hit[key], value, id + ' ' + key);
    }
    update(id, 60, false);
    assert.equal(stats.audio, null);
    assert.equal(stats.uniforms.u_artPulse, 0, id);
    if (pass.timed) {
      const before = stats.uniforms.u_time;
      step(stats, 200);
      assert.ok(Math.abs(stats.uniforms.u_time - before - 0.55 / pass.fps) < 1e-8);
    } else assert.equal(stats.frames.size, 0);
    fx.destroy();
  }
});

test('short kicks survive between draws, release smoothly, and re-trigger over sustained sound', () => {
  const { stats, update, fx } = rig();
  update('dither', 100);
  const sound = (bass, level) => stats.audio({ active: true, bass, level });
  sound(0.9, 0.5);
  sound(0, 0);
  step(stats, 0);
  assert.equal(stats.uniforms.u_artPulse, 1);
  for (const now of [0, NaN]) {
    step(stats, now);
    assert.equal(stats.uniforms.u_artPulse, 1);
  }
  for (let i = 1; i <= 5; i++) {
    const before = stats.uniforms.u_artPulse;
    step(stats, i * 50);
    assert.ok(stats.uniforms.u_artPulse > 0 && stats.uniforms.u_artPulse < before);
  }
  assert.ok(stats.uniforms.u_artPulse < 0.06);
  for (let i = 6; i <= 12 && stats.frames.size; i++) step(stats, i * 50);
  assert.equal(stats.uniforms.u_artPulse, 0);
  assert.equal(stats.frames.size, 0);
  for (let i = 0; i < 6; i++) {
    sound(0.5, 0.5);
    step(stats, 700 + i * 50);
  }
  const sustained = stats.uniforms.u_artPulse;
  sound(0.5, 0.8);
  step(stats, 1000);
  assert.ok(stats.uniforms.u_artPulse > sustained * 2);
  sound(0.9, 0.8);
  step(stats, 1050);
  assert.equal(stats.uniforms.u_artPulse, 1);
  step(stats, 1e8);
  assert.ok(stats.uniforms.u_artPulse > 0 && stats.uniforms.u_artPulse < 1);
  stats.paused = true;
  step(stats, 1e8 + 50);
  assert.equal(stats.uniforms.u_artPulse, 0);
  assert.equal(stats.frames.size, 0);
  stats.paused = false;
  sound(0.9, 0.6);
  step(stats, 1e8 + 100);
  stats.muted = true;
  sound(0.9, 0.6);
  assert.equal(stats.uniforms.u_artPulse, 0);
  assert.equal(stats.frames.size, 0);
  stats.muted = false;
  sound(1, 1);
  stats.audio({ active: false });
  assert.equal(stats.frames.size, 0, 'an inactive tap clears an undrawn beat');
  fx.destroy();
});

test('Glitch responds through geometry alone and stops when reduced motion is enabled', () => {
  const { stats, update, fx } = rig();
  update('glitch');
  assert.equal(stats.frames.size, 1);
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.equal(stats.uniforms.u_artPulse, 0.6);
  assert.ok(stats.uniforms.u_time > 0);
  assert.ok(stats.uniforms.u_static > 0 && stats.uniforms.u_static < 0.05);
  assert.equal(stats.uniforms.u_color_swap, 0);
  assert.equal(stats.uniforms.u_artMix, 0.6);
  stats.reduced = true;
  update('glitch');
  assert.equal(stats.frames.size, 0);
  assert.equal(stats.audio, null);
  assert.equal(stats.uniforms.u_artPulse, 0);
  update('glitch', 0);
  assert.equal(stats.removed, true);
  fx.destroy();
});

test('failed upload, compilation or context leaves the image visible with no active loop', (t) => {
  t.mock.method(console, 'error', () => {});
  for (const failure of ['tainted', 'failed', 'unavailable']) {
    const { image, stats, update, fx } = rig();
    stats[failure] = true;
    update('grain');
    assert.ok(!stats.canvas || stats.canvas.hidden);
    assert.ok(!image.hidden && image.src === 'album');
    assert.equal(stats.frames.size, 0);
    assert.ok(!stats.audio);
    if (failure === 'tainted') {
      update('crt');
      assert.equal(stats.uploads, 1, 'same cross-origin image is not uploaded again');
      assert.equal(stats.replaced, false);
      image.src = 'local';
      stats.tainted = false;
      update('grain');
      assert.equal(stats.canvas.hidden, false);
    }
    fx.destroy();
  }
});

test('spill uses an artwork-sized FBO, follows the layout and releases resources on switches', () => {
  const { hero, art, stats, update, fx } = rig();
  stats.reduced = true;
  update('off', 60, true, true);
  assert.equal(stats.canvases, 0);
  update('cyber_glitch', 60, true, true);
  assert.equal(stats.parent, hero);
  assert.ok(stats.options.alpha && !stats.options.premultipliedAlpha);
  assert.equal(hero['data-art-bleed'], 'on');
  assert.deepEqual([stats.canvas.width, stats.canvas.height], [3000, 2400]);
  assert.deepEqual(stats.target, [1500, 1500]);
  assert.deepEqual(stats.uniforms.u_artRect, [0.05, 0.25, 0.55, 0.875]);
  stats.resize();
  assert.equal(stats.draws, 2);
  assert.equal(stats.offscreen, 1);
  assert.equal(stats.frames.size, 0);
  assert.ok(!stats.audio);
  hero.getBoundingClientRect = () => ({ left: 10, top: 20, width: 800, height: 800 });
  stats.resize();
  assert.equal(stats.uniforms.u_artRect[0], 0.0625);
  assert.equal(stats.draws, 4);
  update('signal_tear', 60, true, true);
  const released = kind => stats.deleted.filter(entry => entry === kind).length;
  assert.equal(released('Framebuffer'), 0);
  assert.equal(released('Program'), 1);
  update('signal_tear');
  assert.equal(released('Framebuffer'), 1);
  assert.equal(released('Texture'), 1);
  assert.equal(hero['data-art-bleed'], undefined);
  assert.equal(stats.parent, art);
  stats.reduced = false;
  update('crt_overdrive', 60, true, true);
  assert.equal(stats.parent, hero);
  assert.equal(stats.contexts, 1, 'toggling Spill reuses the context');
  const initial = stats.uniforms.u_drive;
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.equal(stats.uniforms.u_drive, initial);
  assert.equal(stats.uniforms.u_spillPulse, Math.sqrt(0.6));
  assert.ok(stats.uniforms.u_time > 0);
  stats.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  assert.equal(stats.frames.size, 0);
  assert.equal(hero['data-art-bleed'], undefined);
  stats.canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(hero['data-art-bleed'], 'on');
  update('off');
  assert.equal(released('Framebuffer'), 2);
  assert.equal(stats.frames.size, 0);
  assert.equal(hero['data-art-bleed'], undefined);
  assert.ok(stats.removed);
  fx.destroy();
});

test('a static spill tracks fractional geometry and DPR, and stays hidden until valid art returns', () => {
  const { doc, hero, image, stats, update, fx, win } = rig();
  stats.reduced = true;
  update('cyber_glitch', 60, true, true);
  const dprQuery = stats.dprQuery;
  win.devicePixelRatio = 1.25;
  dprQuery.dispatchEvent(new Event('change'));
  assert.equal(stats.dprQuery.media, '(resolution: 1.25dppx)');
  assert.deepEqual(stats.target, [625, 625]);
  assert.deepEqual([stats.canvas.width, stats.canvas.height], [1250, 1000]);
  assert.deepEqual(stats.uniforms.u_artRect, [0.05, 0.25, 0.55, 0.875]);
  hero.getBoundingClientRect = () => ({ left: 10.5, top: -235.5, width: 410, height: 800 });
  image.getBoundingClientRect = () => ({ left: 65.5, top: -195.5, width: 300, height: 300 });
  stats.resize();
  assert.deepEqual(stats.uniforms.u_artRect, [55 / 410, 0.575, 55 / 410 + 300 / 410, 0.95]);
  assert.equal(stats.frames.size, 0);
  const draws = stats.draws;
  hero.getBoundingClientRect = () => ({ left: 10.5, top: -315.5, width: 410, height: 800 });
  image.getBoundingClientRect = () => ({ left: 65.5, top: -275.5, width: 300, height: 300 });
  stats.resize();
  update('cyber_glitch', 60, true, true);
  assert.equal(stats.draws, draws, 'shared scrolling and unrelated settings keep the same frame');
  fx.hide();
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.ok(stats.canvas.hidden && !stats.replaced);
  assert.equal(hero['data-art-bleed'], undefined);
  image.hidden = true;
  update('cyber_glitch', 60, true, true);
  assert.equal(stats.draws, draws);
  image.hidden = false;
  update('cyber_glitch', 60, true, true);
  assert.equal(hero['data-art-bleed'], 'on');
  assert.equal(stats.frames.size, 0);
  fx.destroy();
  dprQuery.dispatchEvent(new Event('change'));
  assert.equal(stats.draws, draws + 2);
});

test('spill falls back to the original picture on CORS and incomplete framebuffers', () => {
  for (const failure of ['tainted', 'incomplete']) {
    const { stats, hero, update, fx } = rig();
    stats[failure] = true;
    update('glitch', 60, true, true);
    assert.ok(stats.canvas.hidden && !stats.replaced);
    assert.equal(hero['data-art-bleed'], undefined);
    assert.equal(stats.frames.size, 0);
    assert.equal(stats.draws, 0);
    fx.destroy();
  }
});

// Set ART_FX_CHROMIUM to a Chromium executable for the real GPU API test.
// Run each mode and spill setting in its own test under the suite timeout.
if (process.env.ART_FX_CHROMIUM) {
  let browser;
  before(async () => { browser = await launchBrowser(); });
  // Windows can take longer to reap Chrome and unlock its profile. The
  // shutdown hook has its own budget; every rendering test uses the CLI cap.
  after(() => browser?.close(), { timeout: 20000 });
  for (const mode of ['webgl', 'webgl2']) for (const spill of [false, true]) {
    test(`Chromium renders 22 artwork effects in ${mode} with Dynamic ${spill ? 'on' : 'off'}`, async () => {
      await runBrowser(browser, `import { ART_EFFECTS, isAnimatedArtFx } from './lib/now-playing-art.js';`,
        `(${checkBrowser.toString()})('${mode}', ${spill}, ART_EFFECTS, isAnimatedArtFx, createArtFx)`);
    });
  }
  test('Chromium keeps Dynamic aligned and the options usable by keyboard and pointer with reduced motion', async () => {
    await runBrowser(browser, `import { createNowPlayingOptions } from './modes/now-playing-options.js';`,
      `(${checkBrowserLayout.toString()})(createArtFx, createNowPlayingOptions)`, true);
  });
}

async function connectDevTools(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const reply = JSON.parse(data);
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.error) request.reject(Error(reply.error.message));
    else request.resolve(reply.result);
  });
  socket.addEventListener('close', () => {
    for (const { reject } of pending.values()) reject(Error('Chrome DevTools connection closed'));
    pending.clear();
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(Error('Chrome DevTools connection failed')), { once: true });
  });
  return {
    send(method, params) {
      return new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); },
  };
}

async function launchBrowser() {
  const { spawn } = await import('node:child_process');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'np-art-fx-'));
  const chrome = spawn(process.env.ART_FX_CHROMIUM, [
    '--headless', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-breakpad', '--disable-crash-reporter',
    '--disable-sync', '--disable-default-apps', '--disable-features=OptimizationHints,MediaRouter',
    '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank',
  ], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise(resolve => {
    chrome.once('exit', resolve);
    chrome.once('error', resolve);
  });
  let control;
  async function close() {
    const quit = setTimeout(() => chrome.kill(), 1000);
    try {
      if (control) void control.send('Browser.close').catch(() => {});
      else chrome.kill();
      await exited;
    } finally {
      clearTimeout(quit);
      control?.close();
      chrome.stderr.destroy();
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }
  try {
    const url = await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(Error('Chrome DevTools startup timed out')), 6500);
      chrome.once('error', reject);
      chrome.once('exit', () => reject(Error('Chrome exited before DevTools was ready')));
      let output = '';
      chrome.stderr.on('data', (chunk) => {
        output = (output + chunk).slice(-4096);
        const endpoint = output.match(/DevTools listening on (ws:\/\/\S+)/)?.[1];
        if (endpoint) { clearTimeout(deadline); resolve(endpoint); }
      });
      exited.then(() => clearTimeout(deadline));
    });
    control = await connectDevTools(url);
    return { origin: 'http://' + new URL(url).host, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function runBrowser(browser, imports, check, layout = false) {
  const { build } = await import('esbuild');
  const { readCss } = await import('./helpers/read-css.js');
  const { fileURLToPath } = await import('node:url');
  const styles = layout ? await Promise.all(['base', 'now-playing', 'now-playing-options'].map(name =>
    readCss(`src/styles/${name}.css`))) : [];
  const { outputFiles: [script] } = await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      contents: `import { createArtFx } from './modes/now-playing-art-fx.js';
        ${imports}
        console.error = (...args) => { throw Error(args.join(' ')); };
        ${check};`,
    },
    bundle: true, write: false,
  });
  const response = await fetch(browser.origin + '/json/new?about:blank', { method: 'PUT' });
  assert.ok(response.ok, 'Chrome opened a test page');
  const target = await response.json();
  const page = await connectDevTools(target.webSocketDebuggerUrl);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page.send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  try {
    if (layout) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1220, height: 680, deviceScaleFactor: 1, mobile: false });
      await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      await evaluate(`document.head.innerHTML = ${JSON.stringify('<style>' + styles.join('\n') + '</style>')}`);
    }
    await evaluate(script.text);
    if (layout) await checkBrowserInput(page, evaluate);
  } finally {
    page.close();
    await fetch(browser.origin + '/json/close/' + target.id);
  }
}

async function checkBrowserInput(page, evaluate) {
  async function press(key, windowsVirtualKeyCode) {
    const params = { key, code: key, windowsVirtualKeyCode };
    await page.send('Input.dispatchKeyEvent', { ...params, type: 'rawKeyDown' });
    await page.send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
  }
  const { nodes } = await page.send('Accessibility.getFullAXTree');
  const switches = nodes.filter(node => node.role?.value === 'switch');
  for (const name of ['Background', 'React to audio', 'Dynamic', 'Details', 'Wiki', 'Surprise me', 'Wide waveform']) {
    assert.ok(switches.some(node => node.name?.value.toLowerCase() === name.toLowerCase()
      && node.properties?.some(property => property.name === 'checked')),
      name + ' in ' + JSON.stringify(switches.map(node => [node.name?.value, node.properties?.map(property => property.name)])));
  }
  async function tabTo(id) {
    for (let i = 0; i < 30; i++) {
      if (await evaluate(`document.activeElement.id === ${JSON.stringify(id)}`)) return;
      await press('Tab', 9);
    }
    assert.fail('Tab did not reach ' + id);
  }
  for (const [name, label, key, min] of [
    ['cover', 'Cover strength', 'nowPlayingCoverLevel', 1], ['blur', 'Cover blur', 'nowPlayingBackgroundBlur', 0],
    ['viz', 'Visualizer strength', 'nowPlayingVisualizerLevel', 1],
    ['strength', 'Strength', 'nowPlayingArtFxStrength', 0],
  ]) {
    assert.ok(nodes.some(node => node.role?.value === 'slider' && node.name?.value === label), label);
    await tabTo('np-opt-' + name);
    assert.equal(await evaluate(`getComputedStyle(document.activeElement).outlineStyle`), 'solid');
    for (const [direction, code, value] of [['End', 35, 100], ['ArrowLeft', 37, 99], ['Home', 36, min], ['ArrowRight', 39, min + 1]]) {
      await press(direction, code);
      assert.deepEqual(await evaluate(`[
        Number(document.activeElement.value), keyTest.getSettings().${key}, document.activeElement.getAttribute('aria-valuetext')
      ]`), [value, value, value + '%'], label + ' ' + direction);
    }
  }
  const [x, y, width, before] = await evaluate(`(() => {
    const slider = document.querySelector('#np-opt-cover');
    slider.scrollIntoView({ block: 'center' });
    const rect = slider.getBoundingClientRect();
    return [rect.left + 8, rect.top + rect.height / 2, rect.width - 16, keyTest.saves.length];
  })()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  for (const position of [0.3, 0.55, 0.8]) {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + width * position, y, button: 'left', buttons: 1 });
    assert.equal(await evaluate('keyTest.saves.length'), before);
    assert.ok(Math.abs(await evaluate(`keyTest.preview('nowPlayingCoverLevel')`) - position * 100) <= 3);
  }
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + width * 0.8, y, button: 'left', clickCount: 1 });
  assert.equal(await evaluate('keyTest.saves.length'), before + 1);
  assert.equal(await evaluate(`keyTest.getSettings().nowPlayingCoverLevel === Number(document.querySelector('#np-opt-cover').value)`), true);
  await press('Escape', 27);
  assert.equal(await evaluate('keyTest.panel.hidden && document.activeElement === keyTest.button'), true);
}

// Runs inside Chromium. Step the renderer synchronously so readPixels
// samples the drawing buffer before the browser presents and clears it.
function checkBrowser(mode, spill, effects, animated, create) {
  const hero = document.createElement('div');
  const art = document.createElement('div');
  const image = document.createElement('canvas');
  image.width = image.height = 96;
  Object.assign(image, { naturalWidth: 96, naturalHeight: 96, complete: true, src: 'fixture' });
  const ctx = image.getContext('2d');
  for (let x = 0; x < 96; x++) {
    ctx.fillStyle = 'hsl(' + x * 17 + ' 80% 55%)';
    ctx.fillRect(x, 0, 1, 96);
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(15, 17, 44, 29);
  hero.style.cssText = 'width:240px;height:160px;position:relative';
  art.style.cssText = 'position:absolute;left:24px;top:32px';
  document.body.append(hero);
  hero.append(art);
  art.append(image);
  let frame, gl;
  let forcedTime = null;
  const win = {
    devicePixelRatio: 1, getComputedStyle: el => getComputedStyle(el),
    requestAnimationFrame(fn) { frame = fn; return 1; },
    cancelAnimationFrame() { frame = null; },
  };
  const doc = new EventTarget();
  doc.createElement = tag => {
    const canvas = document.createElement(tag);
    const get = canvas.getContext.bind(canvas);
    canvas.getContext = (kind, opts) => {
      if (kind !== mode) return null;
      gl = get(kind, opts);
      if (!gl) return gl;
      const timeLocations = new WeakSet();
      const uniform1f = gl.uniform1f.bind(gl);
      const getLocation = gl.getUniformLocation.bind(gl);
      gl.getUniformLocation = (program, name) => {
        const location = getLocation(program, name);
        if (location && name === 'u_time') timeLocations.add(location);
        return location;
      };
      gl.uniform1f = (location, value) => uniform1f(location, timeLocations.has(location) ? (forcedTime ?? value) : value);
      return gl;
    };
    return canvas;
  };
  let audio;
  const signal = { subscribe(fn) { audio = fn; return () => { audio = null; }; } };
  const renderer = create({ art, hero, image, doc, win, signal, isPlaying: () => true, reducedMotion: () => false });
  function read(x, y, width, height) {
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError()) throw Error(mode + ' readPixels');
    return pixels;
  }
  for (const id of Object.keys(effects).slice(1)) {
    const config = { nowPlayingArtFx: id, nowPlayingArtFxBleed: spill, nowPlayingArtFxReactive: false };
    renderer.update(config);
    if (!gl || gl.canvas.hidden || Boolean(frame) !== (animated(id) || spill)) throw Error(id + ' setup');
    const core = () => read(spill ? 32 : 8, spill ? 40 : 8, 80, 80);
    const first = core();
    if (!first.some((n, i) => i % 4 !== 3 && n)) throw Error(id + ' empty');
    if (spill) {
      const outside = read(120, 0, 120, 160);
      let transparent = 0;
      let streaks = 0;
      for (let i = 0; i < outside.length; i += 4) {
        if (outside[i + 3] > 0) streaks++;
        else if (outside[i] === 0 && outside[i + 1] === 0 && outside[i + 2] === 0) transparent++;
      }
      if (transparent < 109 * 160 || !streaks) throw Error(id + ' spill transparency');
    }
    for (let i = 0; i < 6 && frame; i++) frame(i * 100);
    const threshold = id === 'glitch' ? 8 : 0;
    const changed = core().reduce((total, n, i) => total + Number(i % 4 !== 3 && Math.abs(n - first[i]) > threshold), 0);
    if (Boolean(changed) !== animated(id)) throw Error(id + ' motion');
    if (id === 'glitch' && changed < 80 * 80 * 0.08) throw Error(id + ' sub-pixel motion');
    if (!animated(id)) {
      // Exercise declared shader time even though the renderer freezes it for
      // a static preset. This catches mislabeled time-dependent shaders.
      forcedTime = 1.37;
      doc.dispatchEvent(new Event('visibilitychange'));
      forcedTime = null;
      if (core().some((n, i) => n !== first[i])) throw Error(id + ' mislabeled as static');
    }

    // Freeze both clocks to isolate the reaction from ordinary animation.
    forcedTime = 0;
    renderer.update({ ...config, nowPlayingArtFxReactive: true });
    audio({ active: true, bass: 0, level: 0 });
    const cover = () => read(spill ? 24 : 0, spill ? 32 : 0, 96, 96);
    const full = () => read(0, 0, gl.canvas.width, gl.canvas.height);
    const silent = cover();
    const quietSpill = spill && full();
    if (core().some((n, i) => n !== first[i])) throw Error(id + ' reactive silence differs from Off');
    audio({ active: true, bass: 0.9, level: 0.6 });
    frame(100);
    const hit = cover();
    let changedPixels = 0;
    for (let i = 0; i < hit.length; i += 4) {
      if (Math.abs(hit[i] - silent[i]) >= 6 || Math.abs(hit[i + 1] - silent[i + 1]) >= 6
          || Math.abs(hit[i + 2] - silent[i + 2]) >= 6) changedPixels++;
    }
    if (changedPixels < 96 * 96 * 0.08) throw Error(id + ' weak beat: ' + changedPixels);
    const linear = Array.from({ length: 256 }, (_, n) => n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4);
    function compareLuminance(before, after, background) {
      function channel(pixels, offset, alpha) {
        return linear[Math.round(background + (pixels[offset] - background) * alpha)];
      }
      function luma(pixels, i) {
        const alpha = pixels[i + 3] / 255;
        return 0.2126 * channel(pixels, i, alpha) + 0.7152 * channel(pixels, i + 1, alpha)
          + 0.0722 * channel(pixels, i + 2, alpha);
      }
      let delta = 0;
      for (let i = 0; i < before.length; i += 4) delta += luma(after, i) - luma(before, i);
      return Math.abs(delta) / (before.length / 4);
    }
    if (compareLuminance(silent, hit, 0) > 0.02) throw Error(id + ' cover mean luminance shifted');
    if (spill) {
      const peakSpill = full();
      let moved = 0;
      for (let y = 0; y < 160; y++) for (let x = 120; x < 240; x++) {
        const i = 4 * (240 * y + x);
        if (peakSpill[i + 3] !== quietSpill[i + 3]) throw Error(id + ' Dynamic peak changed the streak mask');
        const delta = Math.max(Math.abs(peakSpill[i] - quietSpill[i]), Math.abs(peakSpill[i + 1] - quietSpill[i + 1]),
          Math.abs(peakSpill[i + 2] - quietSpill[i + 2]));
        if (delta * peakSpill[i + 3] / 255 >= 4) moved++;
      }
      if (moved < 96) throw Error(id + ' weak Dynamic beat: ' + moved);
      for (const background of [24, 235]) {
        if (compareLuminance(quietSpill, peakSpill, background) > 0.012) throw Error(id + ' Dynamic mean luminance shifted');
      }
    }
    forcedTime = null;

    if (['glitch', 'cyber_glitch', 'signal_tear', 'crt_overdrive'].includes(id)) {
      renderer.update({ ...config, nowPlayingArtFxStrength: 100 });
      let previousLevel = null;
      for (let i = 0; i < 12; i++) {
        frame(i * 100);
        const pixels = core();
        const level = pixels.reduce((sum, n, j) => sum + (j % 4 === 3 ? 0 : n), 0) / (80 * 80 * 3);
        if (level < 15 || level > 240 || (previousLevel !== null && Math.abs(level - previousLevel) > 25)) {
          throw Error(id + ' full-frame exposure change');
        }
        previousLevel = level;
      }
      renderer.update({ ...config, nowPlayingArtFxStrength: 1 });
      const x = spill ? 54 : 30;
      const y = spill ? 32 : 0;
      const top = read(x, y + 64, 1, 1);
      const bottom = read(x, y + 24, 1, 1);
      if (Math.min(...top) < 225 || Math.min(...bottom) >= 225) throw Error(id + ' orientation');
    }
  }
  renderer.destroy();
  hero.remove();
}

function checkBrowserLayout(create, createOptions) {
  const root = document.createElement('div');
  root.className = 'np-root has-backdrop';
  root.style.cssText = 'width:1100px;height:480px';
  root.innerHTML = `<div class="np-scroll"><div class="np-layout">
    <div class="np-art"><canvas class="np-art-img loaded" width="96" height="96"></canvas>
      <button class="np-art-nav np-art-prev">Previous</button><button class="np-art-nav np-art-next">Next</button>
      <span class="np-art-counter">1 / 2</span></div>
    <div class="np-info"><div class="np-heading-row"><h2 class="np-title">Station title</h2>
      <button class="np-fav">Star</button></div><div class="np-song-row"><button class="np-copy">Copy</button></div>
      <div class="np-meter" style="min-height:70px">Meter</div><div class="np-facts" style="min-height:155px">Details</div></div>
    </div></div>`;
  document.body.append(root);
  const get = selector => root.querySelector(selector);
  const scroller = get('.np-scroll');
  const hero = get('.np-layout');
  const art = get('.np-art');
  const image = get('.np-art-img');
  Object.assign(image, { naturalWidth: 96, naturalHeight: 96, complete: true, src: 'fixture' });
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#cc4808';
  ctx.fillRect(0, 0, 96, 96);
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion()) throw Error('Chromium reduced motion unavailable');
  const win = {
    devicePixelRatio, matchMedia: matchMedia.bind(window), getComputedStyle: getComputedStyle.bind(window),
    addEventListener: addEventListener.bind(window), removeEventListener: removeEventListener.bind(window),
    requestAnimationFrame() { throw Error('unexpected animation frame'); },
  };
  const fx = create({ art, hero, image, doc: document, win, reducedMotion });
  const active = { nowPlayingArtFx: 'cyber_glitch', nowPlayingArtFxBleed: true, nowPlayingBackground: 'cover-visualizer' };
  let settings = { ...active };
  const saves = [];
  const popover = createOptions({ doc: document, reducedMotion, getSettings: () => settings,
    saveSettings(next) { saves.push(next); settings = { ...settings, ...next }; fx.update(settings); } });
  root.append(popover.button, popover.panel);
  fx.update(settings);
  const canvas = get('.np-layout > .np-art-fx-canvas');
  if (!canvas || canvas.hidden || hero.dataset.artBleed !== 'on') throw Error('static spill missing');
  const gl = canvas.getContext('webgl2');
  function assertAligned() {
    const bounds = hero.getBoundingClientRect();
    const actual = canvas.getBoundingClientRect();
    if (['left', 'top', 'width', 'height'].some(key => Math.abs(actual[key] - bounds[key]) > 0.02)) {
      throw Error('canvas misaligned with hero');
    }
    const cover = art.getBoundingClientRect();
    const pixel = new Uint8Array(4);
    gl.readPixels(Math.floor((cover.left + cover.width / 2 - bounds.left) / bounds.width * canvas.width),
      Math.floor((bounds.bottom - cover.top - cover.height / 2) / bounds.height * canvas.height),
      1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (pixel[3] !== 255 || pixel[0] < 30) throw Error('artwork core misaligned');
  }
  function assertStreaks() {
    const bounds = canvas.getBoundingClientRect();
    const scaleX = canvas.width / bounds.width;
    const scaleY = canvas.height / bounds.height;
    for (const selector of ['.np-heading-row', '.np-meter', '.np-facts']) {
      const zone = get(selector).getBoundingClientRect();
      const top = Math.max(zone.top, bounds.top);
      const bottom = Math.min(zone.bottom, bounds.bottom);
      const width = Math.floor(zone.width * scaleX);
      const height = Math.floor((bottom - top) * scaleY);
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(Math.floor((zone.left - bounds.left) * scaleX), Math.floor((bounds.bottom - bottom) * scaleY),
        width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const lit = pixels.reduce((sum, n, i) => sum + Number(i % 4 === 3 && n > 12), 0);
      if (lit > 0) {
        throw Error(`spill over ${selector} at ${bounds.width}px: ${lit} of ${width * height} pixels`);
      }
    }
  }
  function hit(node) {
    const { left, top, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  }
  assertAligned();
  assertStreaks();
  for (const selector of ['.np-art-prev', '.np-art-next', '.np-fav', '.np-copy']) {
    const control = get(selector);
    control.focus();
    if (!hit(control)) throw Error('Spill covers ' + selector);
  }
  if (+getComputedStyle(get('.np-info')).zIndex <= +getComputedStyle(canvas).zIndex) {
    throw Error('title is behind streaks');
  }
  root.style.cssText = 'width:320px;height:176px';
  dispatchEvent(new Event('resize'));
  if (art.getBoundingClientRect().bottom >= get('.np-info').getBoundingClientRect().top) throw Error('artwork did not stack');
  assertAligned();
  assertStreaks();
  scroller.scrollTop = 40;
  if (scroller.scrollTop !== 40) throw Error('narrow hero does not scroll');
  assertAligned();

  popover.button.click();
  const { artNext, motionBadge, reset } = popover.parts;
  const panel = popover.panel;
  if (motionBadge.textContent !== 'Static' || getComputedStyle(motionBadge.querySelector('svg')).animationName !== 'none') {
    throw Error('reduced-motion badge is not static');
  }
  if (panel.querySelectorAll('.np-opt-motion').length !== 1) throw Error('duplicate badge');
  const { artSelect, artPrev, bleed, backgroundSwitch, modeGroup } = popover.parts;
  if (Array.from(artSelect.querySelectorAll('option,optgroup')).some(el => /Animated|Static/.test(el.label))) {
    throw Error('duplicate motion text');
  }
  if (bleed.labels[0].textContent !== 'Dynamic' || !bleed.title.includes('Extend artwork distortion')) {
    throw Error('Dynamic toggle');
  }
  if (artSelect.options.length !== 23 || artSelect.options[0].value !== 'off') throw Error('effect count');
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
    if (panel.scrollWidth > panel.clientWidth) throw Error(theme + ' popover overflow');
    if (new Set(Array.from(modeGroup.children, button => button.offsetTop)).size !== 1) throw Error('chips wrapped');
    for (const slider of panel.querySelectorAll('input[type="range"]')) {
      if (slider.closest('[hidden]')) continue;
      if (slider.offsetWidth < 70 || !slider.labels.length) throw Error('slider alignment');
    }
  }
  if (getComputedStyle(backgroundSwitch, '::after').transitionProperty !== 'none') throw Error('switch still moves');
  if (!panel.contains(document.activeElement)) throw Error('popover did not take focus');
  artNext.focus();
  if (!hit(artNext)) throw Error('effect cycler is obscured');
  artNext.click();
  if (settings.nowPlayingArtFx !== 'signal_tear') throw Error('effect cycler did not advance');
  artNext.click();
  artNext.click();
  if (artSelect.value !== 'off' || !motionBadge.hidden) throw Error('forward wrap');
  artPrev.click();
  if (artSelect.value !== 'crt_overdrive' || motionBadge.hidden) throw Error('reverse wrap');
  reset.focus();
  if (!hit(reset) || panel.scrollTop === 0 || panel.scrollWidth > panel.clientWidth) throw Error('Reset is clipped');
  reset.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  if (!panel.hidden || document.activeElement !== popover.button) throw Error('Escape did not restore focus');
  popover.button.click();
  reset.click();
  if (settings.nowPlayingArtFxBleed || hero.dataset.artBleed || canvas.isConnected) throw Error('Reset left spill attached');
  fx.destroy();
  popover.close();
  settings = { ...settings, ...active };
  root.style.cssText = 'width:1100px;height:640px';
  popover.open();
  if (panel.scrollHeight > panel.clientHeight) throw Error(`standard popover needs scrolling: ${panel.scrollHeight}/${panel.clientHeight}`);
  popover.close();
  root.style.height = '320px';
  popover.open();
  window.keyTest = { saves, preview: popover.sliderValue, getSettings: () => settings, button: popover.button, panel };
}
