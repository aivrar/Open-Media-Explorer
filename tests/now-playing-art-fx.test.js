import test from 'node:test';
import assert from 'node:assert/strict';
import { ART_DEFAULTS, ART_EFFECTS, normalizeArtSettings } from '../src/lib/now-playing-art.js';
import { getState, normalizeSettings, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { artworkPass, createArtFx } from '../src/modes/now-playing-art-fx.js';
import { fxCatalog, FX_PINNED } from '../src/visualizer/fx-catalog.js';
import { fxFragment, fxVertex } from '../src/visualizer/fx-programs.js';
import makeLibrary from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';

test('every artwork shader has one texture, complete uniforms and only safe catalog parameters', () => {
  const catalog = fxCatalog(makeLibrary({}).PostFxLibrary);
  assert.equal(Object.keys(ART_EFFECTS).length, 20);
  assert.equal(artworkPass('off'), null);
  assert.equal(artworkPass('trails'), null);
  for (const id of Object.keys(ART_EFFECTS).slice(1)) {
    const row = catalog.find(fx => fx.id === id);
    assert.ok(row && !row.def.options?.lut && !row.def.options?.trigger, id);
    const pass = artworkPass(id);
    assert.ok(pass, id);
    for (const mode of ['webgl', 'webgl2']) {
      const src = fxFragment(pass.src, mode);
      assert.match(fxVertex(mode), /a_position/);
      assert.equal(src.match(/void main\(/g).length, 1, id);
      assert.doesNotMatch(src, /\bu_(prev|lut|age)\b/);
      assert.deepEqual(src.match(/uniform sampler2D \w+/g), ['uniform sampler2D u_tex'], id);
      const bound = new Set(['u_tex', 'u_time', 'u_resolution', 'u_artCrop', 'u_artMix', 'u_artPulse',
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
        if (pass.link === key) {
          assert.ok(row.links[key]);
          assert.doesNotMatch(key, /mix|flicker|brightness|invert|static|color_swap/);
          for (const n of [0, 0.5, 1]) assert.ok(pass.linkedValue(n) >= min && pass.linkedValue(n) <= max);
        }
      }
    }
  }
  assert.equal(artworkPass('crt').values.flicker, 0);
  assert.equal(artworkPass('glitch').values.color_swap, 0);
  assert.equal(artworkPass('glitch').values.static, 0);
  assert.equal(artworkPass('glitch').timed, false);
  assert.notEqual(artworkPass('dither').values.mode, 0);
});

test('artwork settings normalize and round-trip through the saved profile', (t) => {
  assert.deepEqual(normalizeArtSettings(normalizeSettings({})), ART_DEFAULTS);
  assert.deepEqual(normalizeArtSettings(null), ART_DEFAULTS);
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
  const saved = { nowPlayingArtFx: 'watercolour', nowPlayingArtFxStrength: 30, nowPlayingArtFxReactive: false };
  saveSettings(saved);
  const restored = new Storage();
  assert.equal(restoreProfileStorageValues(captureProfileStorage(storage), restored), true);
  assert.deepEqual(normalizeArtSettings(JSON.parse(restored.getItem(STORAGE_KEYS.settings))), saved);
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
    texImage2D() {
      stats.uploads++;
      if (stats.tainted) throw new DOMException('No CORS', 'SecurityError');
    },
    drawArrays() { stats.draws++; },
  };
  for (const kind of ['Buffer', 'Program', 'Shader', 'Texture']) {
    gl['create' + kind] = () => ({});
    gl['delete' + kind] = () => stats.deleted.push(kind);
  }
  const doc = new EventTarget();
  doc.createElement = () => {
    stats.canvases++;
    const canvas = Object.assign(new EventTarget(), {
      style: {}, setAttribute(key, value) { this[key] = value; },
      getContext() { stats.contexts++; return stats.unavailable ? null : gl; },
      remove() { stats.removed = true; },
    });
    return canvas;
  };
  const art = { appendChild(canvas) { stats.canvas = canvas; } };
  const image = {
    naturalWidth: 800, naturalHeight: 400, src: 'album', complete: true,
    classList: { add() { stats.replaced = true; }, remove() { stats.replaced = false; } },
    getBoundingClientRect: () => ({ width: 500, height: 500 }),
  };
  let serial = 0;
  const win = Object.assign(new EventTarget(), {
    devicePixelRatio: 3,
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
  const fx = createArtFx({ image, art, doc, win, signal, isSilent: () => false, isPlaying: () => true,
    reducedMotion: () => Boolean(stats.reduced) });
  const update = (id, strength = 60, reactive = true) => fx.update({
    nowPlayingArtFx: id, nowPlayingArtFxStrength: strength, nowPlayingArtFxReactive: reactive,
  });
  return { doc, image, stats, fx, update };
}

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

test('motion, audio links, hidden tabs, context restoration and disposal', () => {
  const { stats, update, doc, fx } = rig();
  update('wave');
  const before = stats.uniforms.u_amplitude;
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.ok(stats.uniforms.u_amplitude > before);
  assert.equal(stats.frames.size, 1);
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stats.frames.size, 0);
  assert.equal(stats.audio, null);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stats.frames.size, 1);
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

test('Glitch responds through geometry alone and stops when reduced motion is enabled', () => {
  const { stats, update, fx } = rig();
  update('glitch');
  assert.equal(stats.frames.size, 0);
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.ok(stats.uniforms.u_artPulse > 0 && stats.uniforms.u_artPulse < 0.016);
  assert.equal(stats.uniforms.u_static, 0);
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
