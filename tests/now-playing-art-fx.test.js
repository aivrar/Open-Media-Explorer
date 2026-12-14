import test from 'node:test';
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
      const bound = new Set(['u_tex', 'u_time', 'u_resolution', 'u_artCrop', 'u_artMix', 'u_artPulse', 'u_drive',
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
  const fx = createArtFx({ image, art, hero, doc, win, signal, isSilent: () => false, isPlaying: () => true,
    reducedMotion: () => Boolean(stats.reduced) });
  const update = (id, strength = 60, reactive = true, bleed = false) => fx.update({
    nowPlayingArtFx: id, nowPlayingArtFxStrength: strength, nowPlayingArtFxReactive: reactive, nowPlayingArtFxBleed: bleed,
  });
  return { doc, image, hero, art, stats, fx, update, win };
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
  assert.equal(stats.frames.size, 1);
  stats.audio({ active: true, bass: 1, level: 1 });
  const [[key, frame]] = stats.frames;
  stats.frames.delete(key);
  frame(50);
  assert.ok(stats.uniforms.u_artPulse > 0 && stats.uniforms.u_artPulse < 0.016);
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
  assert.ok(stats.uniforms.u_drive > initial && stats.uniforms.u_time > 0);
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
  for (const mode of ['webgl', 'webgl2']) for (const spill of [false, true]) {
    test(`Chromium renders 22 artwork effects in ${mode} with spill ${spill ? 'on' : 'off'}`, async (t) => {
      await runBrowser(t, `import { ART_EFFECTS, isAnimatedArtFx } from './lib/now-playing-art.js';`,
        `(${checkBrowser.toString()})('${mode}', ${spill}, ART_EFFECTS, isAnimatedArtFx, createArtFx)`);
    });
  }
  test('Chromium keeps Spill aligned and the short options popover usable with reduced motion', async (t) => {
    await runBrowser(t, `import { createNowPlayingOptions } from './modes/now-playing-options.js';`,
      `(${checkBrowserLayout.toString()})(createArtFx, createNowPlayingOptions)`, true);
  });
}

async function runBrowser(t, imports, check, layout = false) {
  const { build } = await import('esbuild');
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { mkdtemp, readFile, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL, fileURLToPath } = await import('node:url');
  const dir = await mkdtemp(join(tmpdir(), 'np-art-fx-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }));
  const html = join(dir, 'index.html');
  const styles = layout ? await Promise.all(['base', 'now-playing', 'now-playing-options'].map(name =>
    readFile(new URL(`../src/styles/${name}.css`, import.meta.url), 'utf8'))) : [];
  const head = styles.length ? `<style>${styles.join('\n')}</style>` : '';
  await writeFile(html, `<!doctype html><head>${head}</head><body><script src="check.js"></script></body>`);
  await build({
    stdin: {
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      contents: `import { createArtFx } from './modes/now-playing-art-fx.js';
        ${imports}
        try {
          console.error = (...args) => { throw Error(args.join(' ')); };
          ${check};
          document.body.textContent = 'All checks passed';
        } catch (error) { document.body.textContent = String(error); }`,
    },
    bundle: true, outfile: join(dir, 'check.js'),
  });
  const { stdout } = await promisify(execFile)(process.env.ART_FX_CHROMIUM, [
    '--headless', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', '--user-data-dir=' + join(dir, 'profile'),
    ...(layout ? ['--force-prefers-reduced-motion', '--window-size=1220,680'] : []),
    '--dump-dom', pathToFileURL(html).href,
  ], { windowsHide: true, timeout: 7200, maxBuffer: 2 ** 20 });
  const body = stdout.match(/<body>([^<]*)<\/body>/)?.[1];
  assert.equal(body, 'All checks passed');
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
  const renderer = create({ art, hero, image, doc, win, reducedMotion: () => false });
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
      if (transparent < 120 * 160 / 2 || !streaks) throw Error(id + ' spill transparency');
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
  let settings = { nowPlayingArtFx: 'cyber_glitch', nowPlayingArtFxBleed: true };
  const popover = createOptions({ doc: document, win: window, reducedMotion, getSettings: () => settings,
    saveSettings(next) { settings = { ...settings, ...next }; fx.update(settings); } });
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
      if (lit === 0 || lit > width * height / 3) {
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
  if (+getComputedStyle(get('.np-heading-row')).zIndex <= +getComputedStyle(canvas).zIndex) {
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
  if (getComputedStyle(motionBadge.querySelector('circle')).animationName !== 'none') throw Error('badge still bounces');
  if (!panel.contains(document.activeElement)) throw Error('popover did not take focus');
  artNext.focus();
  if (!hit(artNext)) throw Error('effect cycler is obscured');
  artNext.click();
  if (settings.nowPlayingArtFx !== 'signal_tear') throw Error('effect cycler did not advance');
  reset.focus();
  if (!hit(reset) || panel.scrollTop === 0 || panel.scrollWidth > panel.clientWidth) throw Error('Reset is clipped');
  reset.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  if (!panel.hidden || document.activeElement !== popover.button) throw Error('Escape did not restore focus');
  popover.button.click();
  reset.click();
  if (settings.nowPlayingArtFxBleed || hero.dataset.artBleed || canvas.isConnected) throw Error('Reset left spill attached');
  fx.destroy();
  popover.destroy();
}
