import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import {
  VISUALIZER_FAVOURITE_OVERLAY_MAX, VISUALIZER_OVERLAY_MAX, normalizeVisualizerOverlaySet, olderReleaseReadsFavourite,
  parseVisualizerFavourite, visualizerOverlaySetToSave, mergedVisualizerOverlaySet,
} from '../src/lib/visualizer-settings.js';
import {
  MOIRE_LENS, SHADER_OVERLAYS, SHADER_OVERLAY_FORBIDDEN, SHADER_OVERLAY_IDS, SHADER_OVERLAY_PRELUDE, shaderOverlayGlsl, shaderOverlayRow,
} from '../src/visualizer/shader-overlays.js';
import {
  GPU_OVERLAY_SPARE_PROGRAMS, createOverlayPasses, gpuOverlayKey, gpuOverlaySource,
} from '../src/visualizer/overlay-passes.js';
import {
  OVERLAY_BLEND_SRC, OVERLAY_MODE_INDEX, OVERLAY_REFRACT_DISPERSION, OVERLAY_REFRACT_MAX, OVERLAY_REFRACT_SCALE, overlayBlendSource,
} from '../src/visualizer/overlay-blend-glsl.js';
import {
  OVERLAY_BLENDS, OVERLAY_COMBINED_MAX, OVERLAY_GPU_MAX, OVERLAY_IDS, OVERLAY_MAX, isBlendIn, isGpuOverlay,
  overlayRow, overlaysDrawnFor,
} from '../src/visualizer/overlay-catalog.js';
import { createFxChain, fxFragment } from '../src/visualizer/fx-chain.js';
import {
  MOIRE_LENS_FRINGE_HZ, MOIRE_LENS_STEP_MAX, MOIRE_LENS_Z_AHEAD_MAX, SHADER_OVERLAY_RATCHET, createShaderOverlayLayer, moireLensFringeStep, wrapTurn,
} from '../src/visualizer/shader-overlay-layer.js';
import { OVERLAY_FADE_IN_S, OVERLAY_FADE_OUT_S } from '../src/visualizer/overlay-layer.js';
import { DRIVE_TWIST_STEP, createOverlayDrive } from '../src/visualizer/overlay-drive.js';
import { createOverlayShuffle } from '../src/visualizer/overlay-shuffle.js';
import {
  blendedOverlays, dropBlendNotAllowed, overlayMaxFor, planOverlays, toggledOverlays, withShaderOverlays,
} from '../src/visualizer/overlay-controller.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL, StrictGL } from './helpers/visualizer-fakes.js';

const GPU = SHADER_OVERLAY_IDS;
const CANVAS = OVERLAY_IDS.filter((id) => !isGpuOverlay(id) && overlayRow(id).shuffle);
const sha = (text) => createHash('sha256').update(text).digest('hex');
const plain = (id, blend = {}) => ({
  id, blend: { mode: 'add', under: false, mask: 'none', tint: false, bend: false, ...blend },
});

/* ---------------- The shaders' text ---------------- */

const REFRACTING = ['prism_veil', 'liquid_ribbons'];
const FIELDS = ['prism_veil', 'liquid_ribbons', 'moire_lens'];

test('GPU overlays: eight, each in the catalog as a steady soft motif or field under the GPU Shaders category', () => {
  assert.deepEqual([...GPU], ['rose_window', 'guilloche', 'neon_wire', 'phyllotaxis', 'poincare_lace', 'prism_veil', 'liquid_ribbons', 'moire_lens']);
  for (const id of GPU) {
    const row = overlayRow(id);
    assert.ok(row && row.gpu === true && isGpuOverlay(id), id);
    assert.equal(row.source, 'gpu');
    assert.equal(row.category, 'GPU Shaders');
    assert.equal(row.flash, 'steady');
    assert.equal(row.role, FIELDS.includes(id) ? 'field' : 'motif', id);
    assert.equal(row.refract === true, REFRACTING.includes(id), `${id}: refract in the catalog`);
    assert.equal(shaderOverlayRow(id).refract === true, REFRACTING.includes(id), `${id}: refract in its shader row`);
    assert.equal(row.under, true);
    assert.equal(row.shuffle, true);
    assert.ok(row.blends.every((mode) => ['add', 'screen', 'soft', 'lighten', 'colour'].includes(mode)), id);
    assert.equal(row.label, shaderOverlayRow(id).label);
    assert.equal(row.cost, shaderOverlayRow(id).cost);
    for (const name of ['detail', 'crisp', 'hue', 'speed']) assert.ok(row.ranges[name], `${id} ${name}`);
  }
  assert.equal(overlayRow('neon_wire').cost, 'medium');
  assert.equal(overlayRow('poincare_lace').cost, 'medium');
  for (const id of ['prism_veil', 'liquid_ribbons', 'moire_lens']) assert.equal(overlayRow(id).cost, 'light', id);
  assert.deepEqual(overlayRow('poincare_lace').ranges.symmetry, { pick: [7, 8] });
  assert.ok(!isGpuOverlay('petals') && !isGpuOverlay('lasers') && !isGpuOverlay('nope'));
  assert.equal(shaderOverlayGlsl('petals'), null);
});

test('GPU overlays: the GLSL keeps the WebGL 1 / WebGL 2 rules (lint)', () => {
  for (const id of GPU) {
    const text = shaderOverlayGlsl(id);
    assert.ok(text.startsWith(SHADER_OVERLAY_PRELUDE), id);
    assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text), `${id}: ASCII only`);
    for (const word of SHADER_OVERLAY_FORBIDDEN) assert.ok(!text.includes(word), `${id}: no "${word}" anywhere`);
    assert.ok(!/u_time/.test(text), `${id}: no u_time`);
    for (const fn of ['fwidth', 'dFdx', 'dFdy', 'round', 'tanh', 'asinh', 'acosh', 'atanh', 'gl_FragColor', 'discard']) {
      assert.ok(!new RegExp(`\\b${fn}\\s*[(=;]`).test(text), `${id}: no ${fn}`);
    }
    assert.ok(!/\w\s*\[\s*\d*\s*\]\s*\(/.test(text), `${id}: no array constructors`);
    assert.ok(!/\[/.test(text), `${id}: no arrays at all`);
    assert.ok(!text.includes('%'), `${id}: no integer modulo`);
    const logical = text.replace(/&&|\|\|/g, '');
    assert.ok(!/[&|^~]|<<|>>/.test(logical), `${id}: no bit operations`);
    assert.equal((text.match(/\{/g) || []).length, (text.match(/\}/g) || []).length, `${id}: braces`);
    assert.equal((text.match(/\(/g) || []).length, (text.match(/\)/g) || []).length, `${id}: parentheses`);
    assert.equal((text.match(/vec4 evalShaderOverlay\(vec2 uv\)/g) || []).length, 1, `${id}: evalShaderOverlay once`);
    assert.equal((text.match(/vec2 evalOverlayRefract\(vec2 uv\)/g) || []).length, REFRACTING.includes(id) ? 1 : 0, `${id}: evalOverlayRefract only where it refracts`);
    assert.ok(text.includes('float px = 1.0 / max(1.0, u_res.y);'), `${id}: its pixel from u_res`);
    const loops = text.match(/for\s*\([^)]*\)/g) || [];
    for (const loop of loops) {
      assert.match(loop, /^for \(int (\w+) = -?\d+; \1 <=? \d+; \1\+\+\)$/, `${id}: constant loop bounds: ${loop}`);
    }
    // Only the four uniforms of the prelude.
    const uniforms = (text.match(/uniform \w+ \w+;/g) || []).sort();
    assert.deepEqual(uniforms, ['uniform vec2 u_res;', 'uniform vec4 u_ov_p0;', 'uniform vec4 u_ov_phase;', 'uniform vec4 u_ov_trip;']);
  }
  // A light one keeps its loops short, the medium one within 64 segments.
  assert.ok(!/for \(int \w+ = \d+; \w+ <=? (\d{3,}|[5-9]\d)/.test(SHADER_OVERLAYS.guilloche.glsl));
  assert.ok(!/for \(int \w+ = \d+; \w+ <=? (\d{3,}|6[6-9]|[7-9]\d)/.test(SHADER_OVERLAYS.neon_wire.glsl));
  // The new light ones keep short loops; the lace folds 12 to 16 times.
  for (const id of ['prism_veil', 'liquid_ribbons', 'moire_lens']) assert.ok(!/for \(int \w+ = \d+; \w+ <=? (\d{2,})/.test(SHADER_OVERLAYS[id].glsl), id);
  const folds = SHADER_OVERLAYS.poincare_lace.glsl.match(/for \(int \w+ = 0; \w+ < (\d+); \w+\+\+\)/);
  assert.ok(folds && Number(folds[1]) >= 12 && Number(folds[1]) <= 16, 'the lace\'s fold loop');
  // The lace keeps the fold's scale and fades its lines by it.
  for (const part of ['jac *= k;', 'tilePx', 'so_ease(2.5, 9.0, tilePx)', 'aa * (1.0 + 1.5 * (1.0 - lod))']) {
    assert.ok(SHADER_OVERLAYS.poincare_lace.glsl.includes(part), `lace: ${part}`);
  }
  // No overlay has a clock of its own: every motion is from the phases.
  for (const id of GPU) assert.ok(!/u_time|iTime|u_clock/.test(SHADER_OVERLAYS[id].glsl), id);
  assert.match(SHADER_OVERLAY_PRELUDE, /if \(p\.x == 0\.0\) return sign\(p\.y\)/, 'atan has an explicit vertical axis and origin');
  assert.match(SHADER_OVERLAYS.liquid_ribbons.glsl, /clamp\(dot\(g\.xy, .*\), 0\.0, 1\.0\)/, 'overlapping ribbons cannot exceed full specular strength');
});

test('refraction: its bounds in the overlays\' text and in the pass', () => {
  assert.equal(OVERLAY_REFRACT_MAX, 0.014);
  assert.ok(OVERLAY_REFRACT_DISPERSION > 0 && OVERLAY_REFRACT_DISPERSION <= 0.35);
  assert.ok(OVERLAY_REFRACT_SCALE > 0 && OVERLAY_REFRACT_SCALE <= 1);
  // Each one's own clamp, at or under the pass's.
  assert.ok(SHADER_OVERLAYS.prism_veil.glsl.includes('clamp(f.zw * 0.014 * so_ease(0.0, 0.018, f.x), vec2(-0.014), vec2(0.014))'));
  assert.ok(SHADER_OVERLAYS.liquid_ribbons.glsl.includes('clamp(g.xy * 0.012, vec2(-0.012), vec2(0.012))'));
  for (const id of REFRACTING) {
    const body = SHADER_OVERLAYS[id].glsl.split('vec2 evalOverlayRefract(vec2 uv) {')[1].split('\n}')[0];
    const returns = body.match(/return [^;]+;/g);
    assert.equal(returns.length, 1, id);
    assert.match(returns[0], /^return clamp\(.*, vec2\(-0\.01[24]\), vec2\(0\.01[24]\)\);$/, `${id}: its shift clamped`);
  }
  // The pass clamps again, then scales by u_refract (gain x scale, <= 1);
  // the red and blue taps add at most the dispersion's share.
  for (const id of REFRACTING) {
    const src = gpuOverlaySource(id, { mode: 'screen' });
    assert.ok(src.includes('uniform float u_refract;'), id);
    assert.ok(src.includes('vec2 dv = clamp(evalOverlayRefract(v_uv), vec2(-0.014), vec2(0.014)) * u_refract;'), id);
    assert.ok(src.includes(`vec2 cv = dv * ${OVERLAY_REFRACT_DISPERSION.toFixed(2)};`), id);
    assert.ok(src.includes('texture2D(u_tex, clamp(uv + dv + cv, 0.0, 1.0)).r') && src.includes('texture2D(u_tex, clamp(uv + dv - cv, 0.0, 1.0)).b'), id);
    // u_refract 0 (calm, or faded out): the one tap the others read.
    assert.ok(src.includes('    if (u_refract > 0.0) {') && src.includes('        s = texture2D(u_tex, uv).rgb;'), id);
    assert.equal((src.match(/evalOverlayRefract\(v_uv\)/g) || []).length, 1);
    const two = fxFragment(src, 'webgl2');
    assert.ok(two.includes('texture(u_tex, clamp(uv + dv, 0.0, 1.0)).g'));
  }
  const most = OVERLAY_REFRACT_MAX * (1 + OVERLAY_REFRACT_DISPERSION);
  assert.ok(most <= 0.0185, `the farthest tap ${most}`);
  // The others: no refraction at all, their pass as before.
  for (const id of GPU.filter((one) => !REFRACTING.includes(one))) {
    for (const blend of [{ mode: 'screen' }, { mode: 'soft', bend: true }]) {
      const src = gpuOverlaySource(id, blend);
      assert.ok(!src.includes('u_refract') && !src.includes('evalOverlayRefract'), id);
      assert.ok(src.includes('    vec3 s = texture2D(u_tex, uv).rgb;'), id);
      assert.equal(src, overlayBlendSource({
        gpu: {
          glsl: shaderOverlayGlsl(id), mode: blend.mode, mask: 'none', tint: false, refract: blend.bend === true,
        },
      }));
    }
  }
});

/* ---------------- Splicing into the blend pass ---------------- */

test('splice: the canvas blend source is byte-identical to before phase 4A', () => {
  assert.equal(sha(OVERLAY_BLEND_SRC), '837dd4bfc56212006b99f87b63a43997b2699590aab49473f43732e3cfa86fed');
  assert.equal(overlayBlendSource(), OVERLAY_BLEND_SRC);
  assert.equal(sha(overlayBlendSource({ extraBlends: false })), '2ade4be0c912b1fa55306bd02d56588c1771b0ff143c6e2944e938bdd78e93e8');
  assert.ok(OVERLAY_BLEND_SRC.includes('    vec4 o = texture2D(u_ov, ouv);'));
  assert.ok(!OVERLAY_BLEND_SRC.includes('evalShaderOverlay'));
});

test('splice: every blend mode, both masks, the tint, the bend and u_ovhue for every GPU overlay', () => {
  for (const id of GPU) {
    for (const mode of OVERLAY_BLENDS) {
      const src = gpuOverlaySource(id, { mode });
      assert.ok(src.includes(`const float u_mode = ${OVERLAY_MODE_INDEX[mode].toFixed(1)};`), `${id} ${mode}`);
      assert.ok(src.includes('const float u_mask = 0.0;') && src.includes('const float u_tint = 0.0;') && src.includes('const float u_bend = 0.0;'));
      assert.ok(src.includes('    vec4 o = evalShaderOverlay(v_uv);'));
      assert.ok(src.includes(shaderOverlayGlsl(id)));
      assert.ok(src.indexOf(shaderOverlayGlsl(id)) < src.indexOf('void main() {'));
      // No sheet: no texture of it, no motion, no size.
      for (const gone of ['u_ov;', 'u_ovsize', 'u_ovmove', 'u_ovm;', 'u_ovoff', 'texture2D(u_ov,', 'ouv']) assert.ok(!src.includes(gone), `${id} ${mode}: ${gone}`);
      // The scene, the gain, the trip's hue turn and the tint floor are still there.
      for (const kept of ['texture2D(u_tex, uv)', 'uniform float u_gain;', 'uniform float u_ovhue;', 'hueTurn(c, u_ovhue)', 'uniform float u_tintsat;', 'a *= u_gain * u_strength;']) {
        assert.ok(src.includes(kept), `${id} ${mode}: ${kept}`);
      }
      const two = fxFragment(src, 'webgl2');
      assert.ok(!two.includes('texture2D') && two.includes('texture(u_tex, uv)') && two.includes('fragColor = vec4(mix(s, b, a), 1.0);'));
      assert.ok(two.includes(shaderOverlayGlsl(id)), 'the overlay text is not rewritten');
    }
    assert.ok(gpuOverlaySource(id, { mode: 'screen', mask: 'bright' }).includes('const float u_mask = 1.0;'));
    assert.ok(gpuOverlaySource(id, { mode: 'screen', mask: 'dark' }).includes('const float u_mask = 2.0;'));
    assert.ok(gpuOverlaySource(id, { mode: 'screen', tint: true }).includes('const float u_tint = 1.0;'));
    const bent = gpuOverlaySource(id, { mode: 'screen', bend: true });
    assert.ok(bent.includes('uniform float u_bend;') && bent.includes('luma(evalShaderOverlay(v_uv + vec2(px.x, 0.0)).rgb)'));
    assert.ok(bent.includes('2.0 / max(u_res, vec2(1.0))'));
  }
  assert.equal(gpuOverlaySource('petals', { mode: 'add' }), null);
  // One program per choice.
  const keys = new Set([
    gpuOverlayKey('rose_window', { mode: 'screen' }), gpuOverlayKey('rose_window', { mode: 'soft' }), gpuOverlayKey('rose_window', { mode: 'screen', mask: 'dark' }),
    gpuOverlayKey('rose_window', { mode: 'screen', tint: true }), gpuOverlayKey('rose_window', { mode: 'screen', bend: true }), gpuOverlayKey('guilloche', { mode: 'screen' }),
  ]);
  assert.equal(keys.size, 6);
  assert.ok([...keys].every((key) => key.startsWith('gpu:')));
});

/* ---------------- The passes in the FX chain ---------------- */

function gpuLayerItem(id, blend = {}, values = {}) {
  return { ...plain(id, blend), values: { symmetry: 12, detail: 0.8, crisp: 0.8, hue: 0.3, speed: 1, ...values } };
}
const gpuPrograms = (gl) => [...gl.programs].filter((program) => program.fragment.includes('evalShaderOverlay'));

test('fx chain: nothing on is bypassed (active false); no GPU overlay compiles nothing', () => {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  assert.equal(chain.active, false);
  chain.setPasses([]);
  chain.setOverlay(null);
  chain.setColourTravel(0);
  chain.setGpuOverlays([]);
  assert.equal(chain.active, false);
  assert.equal(chain.begin(320, 180), null);
  chain.setGpuOverlays(null);
  assert.equal(chain.active, false);
  assert.equal(gl.sources.length, 0, 'not one shader compiled');
  // A layer with no items: nothing either.
  const layer = createShaderOverlayLayer();
  chain.setGpuOverlays(layer.activeLayers);
  assert.equal(chain.active, false);
  assert.equal(chain.begin(320, 180), null);
  assert.equal(layer.step(1, 0.016, {}, { active: true }), false);
  assert.equal(gl.sources.length, 0);
  assert.deepEqual(chain.gpuPasses.keys, []);
});

test('fx chain: GPU overlays draw under and over, compiled once per choice; free() deletes every program', () => {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl' });
  const layer = createShaderOverlayLayer();
  chain.setGpuOverlays(layer.activeLayers);
  layer.set([gpuLayerItem('rose_window', { mode: 'screen', under: true }), gpuLayerItem('phyllotaxis', { mode: 'soft' }, { symmetry: 21 })], { now: true });
  assert.equal(chain.active, true);
  layer.step(1, 0.016, {}, { active: true, twist: 0, punch: 0.5, energy: 0.5 });
  const fb = chain.begin(320, 180);
  assert.ok(fb, 'the scene draws into the chain');
  const draws = gl.draws;
  const screen = gl.screenDraws;
  assert.equal(chain.finish({ time: 1, dt: 0.016 }), true);
  assert.equal(gl.draws - draws, 2, 'one pass each');
  assert.equal(gl.screenDraws - screen, 1, 'the last one to the screen');
  assert.equal(gpuPrograms(gl).length, 2);
  assert.equal(chain.gpuPasses.stats.draws, 2);
  assert.ok(gl.uniforms.has('u_ov_phase') && gl.uniforms.has('u_ov_trip') && gl.uniforms.has('u_ov_p0'));
  assert.deepEqual(gl.uniforms.get('u_ov_p0').slice(0, 1), [21]);
  // Effect programs are counted apart from the GPU overlays'.
  assert.equal(chain.stats.programs, 0);
  // Again: no new compile.
  const compiles = chain.stats.compiles;
  chain.begin(320, 180);
  chain.finish({ time: 2, dt: 0.016 });
  assert.equal(chain.stats.compiles, compiles);
  // Another blend: a program of its own.
  layer.set([gpuLayerItem('rose_window', { mode: 'lighten', mask: 'dark', tint: true })], { now: true });
  chain.begin(320, 180);
  chain.finish({ time: 3, dt: 0.016 });
  assert.equal(chain.stats.compiles, compiles + 1);
  assert.equal(chain.gpuPasses.keys.length, 3);
  chain.free();
  assert.equal(gpuPrograms(gl).length, 0, 'every GPU overlay program deleted');
  assert.deepEqual(chain.gpuPasses.keys, []);
  // All off: bypassed again.
  layer.free();
  assert.equal(chain.active, false);
  chain.destroy();
});

test('fx chain: mixed passes read the immediately previous texture and draw only the final pass to screen', () => {
  class TraceGL extends FakeGL {
    trace = [];

    framebufferTexture2D(_target, _attachment, _kind, texture) {
      this.boundFramebuffer.texture = texture;
    }

    drawArrays() {
      this.trace.push({
        read: this.boundTextures.get(this.TEXTURE0),
        write: this.boundFramebuffer,
        viewport: this.viewportSize,
        source: this.current.fragment,
      });
      super.drawArrays();
    }
  }
  const cases = [
    [false, [], [['rose_window', true]], ['rose_window']],
    [false, [], [['rose_window', false]], ['rose_window']],
    [false, [], [['rose_window', true], ['guilloche', false]], ['rose_window', 'canvas', 'guilloche']],
    [false, ['effect_a', 'effect_b'], [['guilloche', false], ['rose_window', true], ['moire_lens', false]], ['rose_window', 'effect_a', 'effect_b', 'canvas', 'guilloche', 'moire_lens']],
    [true, ['effect_a', 'effect_b'], [['guilloche', false], ['rose_window', true], ['moire_lens', false]], ['canvas', 'rose_window', 'effect_a', 'effect_b', 'guilloche', 'moire_lens']],
  ];
  for (const [canvasUnder, effects, gpu, order] of cases) {
    const gl = new TraceGL();
    const chain = createFxChain({ gl, mode: 'webgl2' });
    const layer = createShaderOverlayLayer();
    chain.setGpuOverlays(layer.activeLayers);
    layer.set(gpu.map(([id, under]) => gpuLayerItem(id, { under })), { now: true });
    chain.setPasses(effects.map((id) => ({
      id, fx: { def: { src: `// ${id}\nuniform sampler2D u_tex; void main() { gl_FragColor = texture2D(u_tex, v_uv); }`, params: [] } },
    })));
    if (order.includes('canvas')) {
      chain.setOverlay(() => ({ canvas: { width: 45, height: 30 }, version: 0, blend: { under: canvasUnder }, gain: 1 }));
    }
    for (const [time, width, height] of [[1, 320, 180], [2, 280, 200]]) {
      gl.trace.length = 0;
      const capture = chain.begin(width, height);
      assert.ok(capture);
      assert.equal(chain.finish({ time, dt: 1 / 60 }), true);
      assert.equal(gl.trace.length, order.length, order.join(', '));
      let read = capture.texture;
      gl.trace.forEach(({ read: input, write, viewport, source }, i) => {
        const id = order[i];
        const signature = id === 'canvas' ? 'uniform sampler2D u_ov;' : SHADER_OVERLAYS[id]?.glsl;
        assert.ok(signature ? source.includes(signature.replace(/\btexture2D\b/g, 'texture')) : source.includes(`// ${id}`), id);
        assert.deepEqual(viewport, [width, height], id);
        assert.equal(input, read, `${id}: reads previous result`);
        assert.notEqual(input, write?.texture, `${id}: no feedback into its input`);
        assert.equal(write === null, i === order.length - 1, id);
        read = write?.texture;
      });
      assert.equal(chain.targets, Math.min(3, order.length), 'capture plus up to two ping-pong targets');
    }
    chain.destroy();
  }
});

test('fx chain: free and destroy release GPU links, and restore drops old locations and compiles lazily', () => {
  class BlockingLinkGL extends StrictGL {
    getProgramParameter(program, name) {
      if (name === this.LINK_STATUS) program.done = true;
      return super.getProgramParameter(program, name);
    }
  }
  const gl = new BlockingLinkGL({ parallel: true });
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const layer = createShaderOverlayLayer();
  chain.setGpuOverlays(layer.activeLayers);
  layer.set([gpuLayerItem('rose_window')], { now: true });
  assert.equal(chain.begin(320, 180), null, 'first link pending');
  chain.free();
  assert.equal(gl.programs.size, 0);
  assert.equal(gl.shaders.size, 0);
  assert.equal(chain.begin(320, 180), null, 'the previous link was removed from the queue');
  gl.finishCompiles();
  assert.ok(chain.begin(320, 180));
  assert.equal(chain.finish({ time: 1, dt: 1 / 60 }), true);
  const [pass] = layer.activeLayers;
  const made = pass.made;
  const locations = made.locations;
  assert.ok(locations.size > 0);
  gl.lost = true;
  chain.contextLost();
  assert.equal(pass.made, null);
  assert.equal(made.program, null);
  assert.equal(locations.size, 0);
  assert.deepEqual(chain.gpuPasses.keys, []);
  const restored = new BlockingLinkGL({ parallel: true });
  chain.restore(restored);
  assert.equal(restored.sources.length, 0);
  assert.equal(chain.begin(320, 180), null, 'new link starts on the next frame');
  chain.destroy();
  assert.equal(restored.programs.size, 0);
  assert.equal(restored.shaders.size, 0);
  assert.deepEqual([...gl.misuse, ...restored.misuse], []);
});

test('shader layer: the next calm overlay survives dropping the outgoing blend', () => {
  const layer = createShaderOverlayLayer();
  layer.set([gpuLayerItem('prism_veil', { bend: true })], { now: true });
  layer.step(1, 1 / 60, {}, { active: true });
  layer.set([gpuLayerItem('prism_veil')]);
  layer.drop(['prism_veil']);
  layer.setCalm('prism_veil', true);
  layer.step(1 + OVERLAY_FADE_OUT_S + 0.01, 1 / 60, {}, { active: true });
  assert.equal(layer.activeLayers.length, 1);
  assert.equal(layer.activeLayers[0].refract, 0, 'the incoming pass inherits current calm');
});

test('fx chain: spare GPU overlay programs are capped', () => {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const layer = createShaderOverlayLayer();
  chain.setGpuOverlays(layer.activeLayers);
  let time = 0;
  for (const mode of ['add', 'screen', 'soft', 'lighten', 'colour']) {
    for (const mask of ['none', 'dark']) {
      layer.set([gpuLayerItem('guilloche', { mode, mask }, { symmetry: 24 })], { now: true });
      time += 1;
      chain.begin(64, 36);
      chain.finish({ time, dt: 0.016 });
    }
  }
  assert.ok(chain.gpuPasses.keys.length <= 1 + GPU_OVERLAY_SPARE_PROGRAMS);
  assert.equal(gpuPrograms(gl).length, chain.gpuPasses.keys.length);
  chain.destroy();
  assert.equal(gpuPrograms(gl).length, 0);
});

/* ---------------- The GPU overlay layer ---------------- */

const loud = (kick = 0) => ({ kick, bass: 0.6, mid: 0.5, high: 0.4, energy: 0.8 });

test('shader layer: every phase stays in 0..1 over a long run (no drift)', () => {
  const layer = createShaderOverlayLayer();
  const drive = createOverlayDrive();
  layer.set([gpuLayerItem('neon_wire', {}, { variant: 2, speed: 1.3 })], { now: true });
  let time = 0;
  for (let frame = 0; frame < 200000; frame += 1) {
    const dt = frame % 97 === 0 ? 0.25 : 1 / 30;
    time += dt;
    layer.step(time, dt, null, drive.step(loud(frame % 8 === 0 ? 1 : 0), dt, true), 1, 'high');
  }
  const [pass] = layer.activeLayers;
  for (const value of [...pass.phase.slice(0, 3), pass.trip[0]]) assert.ok(value >= 0 && value < 1, `phase ${value}`);
  assert.ok(pass.phase[3] >= 0 && pass.phase[3] < 1);
  assert.ok(pass.trip[1] >= 0 && pass.trip[1] <= 1 && pass.trip[2] >= 0 && pass.trip[2] <= 1);
  assert.equal(pass.trip[3], 1);
  assert.equal(wrapTurn(-1e-18), 0);
  assert.equal(wrapTurn(2.25), 0.25);
});

test('shader layer: silence or a pause freezes every phase', () => {
  const layer = createShaderOverlayLayer();
  layer.set([gpuLayerItem('rose_window')], { now: true });
  const drive = createOverlayDrive();
  let time = 0;
  for (let i = 0; i < 60; i += 1) { time += 0.05; layer.step(time, 0.05, null, drive.step(loud(i % 6 === 0 ? 1 : 0), 0.05, true)); }
  const before = [...layer.activeLayers[0].phase];
  for (let i = 0; i < 200; i += 1) { time += 0.05; layer.step(time, 0.05, null, drive.step(loud(1), 0.05, false)); }
  assert.deepEqual([...layer.activeLayers[0].phase], before);
  // No drive at all: frozen too.
  layer.step(time + 1, 0.05, null, null);
  assert.deepEqual([...layer.activeLayers[0].phase], before);
});

test('shader layer: the beat ratchet moves z (a quarter-notch per kick), music without kicks does not', () => {
  const run = (kicks) => {
    const layer = createShaderOverlayLayer();
    layer.set([gpuLayerItem('rose_window')], { now: true });
    const drive = createOverlayDrive();
    let time = 0;
    for (let i = 0; i < 120; i += 1) {
      time += 0.05;
      const kick = kicks && i % 10 === 0 ? 1 : 0;
      layer.step(time, 0.05, null, drive.step({ kick, bass: 0, mid: 0, high: 0, energy: 0 }, 0.05, true));
    }
    return layer.activeLayers[0].phase[2];
  };
  assert.equal(run(false), 0);
  const z = run(true);
  assert.ok(z > 0, 'moved on the kicks');
  // About a quarter of a 16-fold sector (1/64 turn) per kick, 12 kicks.
  assert.ok(Math.abs(z - 12 / 64) < 1 / 64, `z ${z}`);
  assert.ok(Math.abs(SHADER_OVERLAY_RATCHET * DRIVE_TWIST_STEP - 1 / 64) < 1e-12);
});

test('Moire Lens: flash-safe by its make (one luma, alpha capped, gentle envelope, edges faded)', () => {
  const text = SHADER_OVERLAYS.moire_lens.glsl;
  assert.equal(MOIRE_LENS.alpha, 0.38);
  assert.ok(text.includes('float alpha = min(0.38, 0.38 * mix(0.6, 1.0, env) * edge);'));
  assert.equal((text.match(/return vec4\(/g) || []).length, 1, 'one way out, through the cap');
  assert.ok(text.includes('return vec4(col * alpha, alpha);'));
  assert.ok(text.includes('float edge = so_ease(0.0, 0.14, min(e.x, e.y));'));
  // Every colour it mixes has the same luma: the fringes swing hue, not light.
  assert.ok(text.includes('mix(ml_tone(hue0), ml_tone(hue0 + 0.33 + 0.11 * u_ov_p0.x), t)'));
  const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const hue = (h) => [0, 4, 2].map((o) => Math.min(1, Math.max(0, Math.abs((((h * 6 + o) % 6) + 6) % 6 - 3) - 1)));
  const tone = (h) => {
    const c = hue(h);
    const y = luma(c);
    return y > MOIRE_LENS.luma ? c.map((v) => v * (MOIRE_LENS.luma / y)) : c.map((v) => v + (1 - v) * ((MOIRE_LENS.luma - y) / (1 - y)));
  };
  for (let h = 0; h < 1; h += 0.01) assert.ok(Math.abs(luma(tone(h)) - MOIRE_LENS.luma) < 1e-9, `hue ${h}`);
  // Nothing else moves its rings: no scale with the punch, no counter-turn
  // or morph in the geometry.
  for (const gone of ['u_ov_trip.y', 'u_ov_trip.z', 'u_ov_phase.y', 'u_ov_phase.w']) assert.ok(!text.includes(gone), gone);
});

test('Moire Lens: its fringes step at most MOIRE_LENS_STEP_MAX a frame (under 1 Hz at 15 fps), the ratchet carried over', () => {
  assert.ok(Math.abs(MOIRE_LENS_STEP_MAX - MOIRE_LENS_FRINGE_HZ * 0.1) < 1e-12);
  assert.ok(MOIRE_LENS_FRINGE_HZ * 15 * (1 / 15) < 1, 'under 1 Hz at 15 fps');
  assert.ok(MOIRE_LENS_FRINGE_HZ < 1);
  const layer = createShaderOverlayLayer();
  layer.set([gpuLayerItem('moire_lens', {}, { variant: 1, speed: 1 }), gpuLayerItem('rose_window', {}, { speed: 1 })], { now: true });
  const [moire, rose] = layer.activeLayers;
  assert.equal(moire.id, 'moire_lens');
  const turned = (a, b) => wrapTurn(b - a);
  let time = 0;
  let twist = 0;
  let worst = 0;
  let worstHz = 0;
  let roseMoved = 0;
  // Stalled frames, 15 fps and 60 fps; the twist leaping by almost a radian
  // a frame (far more than any drive gives) and the energy at its most.
  const frames = [];
  for (let i = 0; i < 120; i += 1) frames.push(0.5);
  for (let i = 0; i < 300; i += 1) frames.push(1 / 15);
  for (let i = 0; i < 300; i += 1) frames.push(1 / 60);
  for (const dt of frames) {
    time += dt;
    twist = (twist + 0.95) % (Math.PI * 2);
    const before = [moire.phase[0], moire.phase[2], rose.phase[2]];
    layer.step(time, dt, null, { active: true, twist, energy: 1, punch: 1 });
    const fringe = moireLensFringeStep(turned(before[0], moire.phase[0]), turned(before[1], moire.phase[2]));
    worst = Math.max(worst, fringe);
    worstHz = Math.max(worstHz, fringe / Math.min(dt, 0.1));
    roseMoved = Math.max(roseMoved, turned(before[2], rose.phase[2]));
  }
  assert.ok(worst <= MOIRE_LENS_STEP_MAX + 1e-9, `fringe step ${worst}`);
  assert.ok(worstHz <= MOIRE_LENS_FRINGE_HZ + 1e-9, `fringe rate ${worstHz} Hz`);
  assert.ok(worst > MOIRE_LENS_STEP_MAX * 0.5, 'it does move');
  assert.ok(roseMoved > 0.05, 'the other overlays keep their own ratchet');
  // The ratchet asked for and not yet taken is carried over (up to four
  // kicks), and taken once the kicks stop.
  const layer2 = createShaderOverlayLayer();
  layer2.set([gpuLayerItem('moire_lens', {}, { speed: 1 })], { now: true });
  const [pass] = layer2.activeLayers;
  let t2 = 0;
  layer2.step(t2, 1 / 30, null, { active: true, twist: 0, energy: 0 });
  // One kick in a single frame: 1/64 turn of z asked for.
  t2 += 1 / 30;
  layer2.step(t2, 1 / 30, null, { active: true, twist: DRIVE_TWIST_STEP, energy: 0 });
  const first = pass.phase[2];
  assert.ok(first > 0 && first < 1 / 64, `slewed: ${first}`);
  for (let i = 0; i < 120; i += 1) { t2 += 1 / 30; layer2.step(t2, 1 / 30, null, { active: true, twist: DRIVE_TWIST_STEP, energy: 0 }); }
  assert.ok(Math.abs(pass.phase[2] - 1 / 64) < 1e-9, `all of the kick taken in the end: ${pass.phase[2]}`);
  assert.ok(MOIRE_LENS_Z_AHEAD_MAX >= 1 / 64);
});

test('refraction: on for a refracting overlay (faded with it), off on a calm scene and for the others', () => {
  // overlaysDrawnFor marks a refracting one on a calm scene.
  const asked = [plain('prism_veil'), plain('liquid_ribbons', { mode: 'soft' }), plain('moire_lens')];
  const calm = overlaysDrawnFor({ fxCalm: true }, asked);
  assert.deepEqual(calm.map((item) => item.calm === true), [true, true, false]);
  assert.ok(overlaysDrawnFor(null, asked).every((item) => item.calm === undefined));
  assert.ok(overlaysDrawnFor({ fxCalm: true }, [plain('rose_window')]).every((item) => item.calm === undefined));
  // The layer: refract from the row, 0 for a calm item.
  const layer = createShaderOverlayLayer();
  layer.set([{ ...gpuLayerItem('prism_veil'), calm: false }, gpuLayerItem('rose_window')], { now: true });
  assert.deepEqual(layer.activeLayers.map((pass) => pass.refract), [OVERLAY_REFRACT_SCALE, 0]);
  layer.set([{ ...gpuLayerItem('prism_veil'), calm: true }, { ...gpuLayerItem('liquid_ribbons'), calm: true }], { now: true });
  assert.deepEqual(layer.activeLayers.map((pass) => pass.refract), [0, 0]);
  // The pass: u_refract = gain x refract.
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const shaders = createShaderOverlayLayer();
  chain.setGpuOverlays(shaders.activeLayers);
  shaders.set([gpuLayerItem('prism_veil', { mode: 'screen' }, { variant: 1 })], { now: true });
  shaders.step(1, 0.016, null, { active: true });
  chain.begin(320, 180);
  chain.finish({ time: 1, dt: 0.016 });
  assert.deepEqual(gl.uniforms.get('u_refract'), [OVERLAY_REFRACT_SCALE]);
  shaders.activeLayers[0].gain = 0.5;
  chain.begin(320, 180);
  chain.finish({ time: 2, dt: 0.016 });
  assert.deepEqual(gl.uniforms.get('u_refract'), [0.5 * OVERLAY_REFRACT_SCALE]);
  // The scene turns calm under the same set: off at once, through the
  // controller's check (no new set, no fade).
  const canvas = {
    drawn: [], on: false, set() {}, render() { return false; }, move() { return false; }, trip() {}, resize() {}, setQuality() {}, free() {}, destroy() {},
    get blendSheet() { return null; },
  };
  const both = withShaderOverlays(canvas, shaders, null);
  const keys = gl.sources.length;
  dropBlendNotAllowed(both, { fxCalm: true });
  assert.equal(shaders.items.length, 1, 'still drawn');
  assert.equal(shaders.items[0].calm, true);
  assert.equal(shaders.activeLayers[0].refract, 0);
  chain.begin(320, 180);
  chain.finish({ time: 3, dt: 0.016 });
  assert.deepEqual(gl.uniforms.get('u_refract'), [0]);
  assert.equal(gl.sources.length, keys, 'the same program: only the uniform changes');
  // And on again off the calm scene.
  dropBlendNotAllowed(both, null);
  assert.equal(shaders.items[0].calm, false);
  assert.equal(shaders.activeLayers[0].refract, OVERLAY_REFRACT_SCALE);
  // A non-refracting overlay never sets it.
  const gl2 = new FakeGL();
  const chain2 = createFxChain({ gl: gl2, mode: 'webgl' });
  const plainLayer = createShaderOverlayLayer();
  chain2.setGpuOverlays(plainLayer.activeLayers);
  plainLayer.set([gpuLayerItem('moire_lens', { mode: 'screen' })], { now: true });
  plainLayer.step(1, 0.016, null, { active: true });
  chain2.begin(320, 180);
  chain2.finish({ time: 1, dt: 0.016 });
  assert.equal(gl2.uniforms.has('u_refract'), false);
  chain.destroy();
  chain2.destroy();
});

test('shader layer: seeded settings of the new overlays', () => {
  const layer = createShaderOverlayLayer();
  layer.set([
    { id: 'poincare_lace', blend: plain('x').blend, values: {} },
    { id: 'prism_veil', blend: plain('x').blend, values: { variant: 2 } },
    { id: 'liquid_ribbons', blend: plain('x').blend, values: { variant: 1, symmetry: 9 } },
  ], { now: true });
  assert.deepEqual(layer.activeLayers.map((pass) => pass.p0[0]), [7, 2, 1]);
});

test('shader layer: fades in and out over the canvas sheets\' times, and free() lets everything go', () => {
  const layer = createShaderOverlayLayer();
  layer.set([gpuLayerItem('rose_window')]);
  assert.equal(layer.gain, 1, 'the first set, before any frame: at once');
  const on = { active: true };
  layer.step(10, 0.016, null, on);
  layer.set([gpuLayerItem('guilloche', {}, { symmetry: 30 })]);
  assert.equal(layer.fadePhase, 'out');
  layer.step(10 + OVERLAY_FADE_OUT_S / 2, 0.016, null, on);
  assert.ok(Math.abs(layer.activeLayers[0].gain - 0.5) < 1e-9);
  assert.equal(layer.activeLayers[0].id, 'rose_window');
  const t1 = 10 + OVERLAY_FADE_OUT_S;
  layer.step(t1, 0.016, null, on);
  assert.equal(layer.activeLayers[0].id, 'guilloche');
  assert.equal(layer.activeLayers[0].gain, 0);
  layer.step(t1 + OVERLAY_FADE_IN_S / 2, 0.016, null, on);
  assert.ok(Math.abs(layer.activeLayers[0].gain - 0.5) < 1e-9);
  layer.step(t1 + OVERLAY_FADE_IN_S, 0.016, null, on);
  assert.equal(layer.activeLayers[0].gain, 1);
  assert.equal(layer.fadePhase, 'none');
  // Out to nothing: the passes go at the end of the fade.
  const passes = layer.activeLayers;
  layer.set([]);
  layer.step(t1 + 5, 0.016, null, on);
  layer.step(t1 + 5 + OVERLAY_FADE_OUT_S, 0.016, null, on);
  assert.equal(passes.length, 0);
  assert.equal(layer.on, false);
  // Canvas ids are never taken.
  layer.set([plain('petals'), gpuLayerItem('phyllotaxis')], { now: true });
  assert.deepEqual(layer.items.map((item) => item.id), ['phyllotaxis']);
  assert.equal(layer.activeLayers, passes, 'the same array for good');
  layer.free();
  assert.equal(passes.length, 0);
  assert.equal(layer.on, false);
  const steps = layer.stats.steps;
  assert.equal(layer.step(99, 0.016, null, on), false);
  assert.equal(layer.stats.steps, steps, 'no work with no items');
  layer.destroy();
  layer.set([gpuLayerItem('rose_window')], { now: true });
  assert.equal(layer.step(100, 0.016, null, on), false);
});

test('held still or at rest: switching overlays swaps at once instead of sticking in a fade nobody runs', () => {
  // The tab: the loop held still or at rest counts as no motion, like a pause.
  const index = readFileSync('src/visualizer/index.js', 'utf8');
  const sync = index.slice(index.indexOf('function syncOverlays('), index.indexOf('function syncOverlays(') + 3000);
  assert.ok(sync.includes('const immediate = now || !started || isHidden() || loop?.mode === LOOP_MODES.still || loop?.mode === LOOP_MODES.rest;'));
  assert.ok(sync.includes('overlayLayer.set(drawn, { now: immediate });'));
  assert.ok(sync.includes('if (!drawn.length && immediate) overlayLayer.free();'));
  assert.ok(!/overlayLayer\.set\(drawn, \{ now: now \|\|/.test(sync), 'no set left without the held modes');
  // The layer: with now, the next overlay is drawn on the one redraw at full gain.
  const layer = createShaderOverlayLayer();
  layer.set([gpuLayerItem('rose_window')], { now: true });
  layer.step(10, 0.016, null, { active: true });
  layer.set([gpuLayerItem('guilloche')], { now: true });
  assert.equal(layer.fadePhase, 'none');
  assert.deepEqual(layer.activeLayers.map((pass) => [pass.id, pass.gain]), [['guilloche', 1]]);
  // Without it the old one stays on that redraw, waiting for frames that never come.
  layer.set([gpuLayerItem('rose_window')]);
  assert.equal(layer.fadePhase, 'out');
  assert.equal(layer.activeLayers[0].id, 'guilloche');
});

/* ---------------- What is drawn ---------------- */

test('overlaysDrawnFor: canvas and GPU overlays together, fxNone drops the GPU ones, fxCalm keeps them soft', () => {
  assert.deepEqual(OVERLAY_GPU_MAX, { low: 1, medium: 2, high: 3 });
  assert.equal(OVERLAY_COMBINED_MAX, 6);
  const list = [
    plain('petals', { mode: 'screen' }), plain('ribbons', { mode: 'multiply' }), plain('rings'), plain('plexus'),
    plain('rose_window', { mode: 'soft', under: true, mask: 'dark', bend: true }), plain('guilloche', { mode: 'multiply' }),
    plain('neon_wire', { mode: 'lighten', tint: true }), plain('phyllotaxis'),
  ];
  const drawn = overlaysDrawnFor(null, list);
  assert.equal(drawn.length, 6);
  assert.equal(drawn.filter((item) => isGpuOverlay(item.id)).length, 3);
  assert.equal(drawn.filter((item) => !isGpuOverlay(item.id)).length, OVERLAY_MAX);
  // One canvas blend-in, as before; the GPU ones keep their own blends.
  assert.equal(drawn.filter((item) => !isGpuOverlay(item.id) && isBlendIn(item.blend)).length, 1);
  const rose = drawn.find((item) => item.id === 'rose_window');
  assert.deepEqual(rose.blend, { mode: 'soft', under: true, mask: 'dark', tint: false, bend: true });
  assert.equal(drawn.find((item) => item.id === 'guilloche').blend.mode, 'add', 'a blend it does not allow');
  // Canvas only: unchanged.
  assert.deepEqual(overlaysDrawnFor(null, list.slice(0, 4)).map((item) => item.id), ['rings', 'plexus', 'petals']);
  // fxNone: plain canvas overlays only.
  const none = overlaysDrawnFor({ fxNone: true }, list);
  assert.ok(none.every((item) => !isGpuOverlay(item.id) && !isBlendIn(item.blend)));
  // fxCalm: soft blends only, no mask, no bending.
  const calm = overlaysDrawnFor({ fxCalm: true }, list).filter((item) => isGpuOverlay(item.id));
  assert.equal(calm.length, 3);
  for (const item of calm) {
    assert.ok(['add', 'screen', 'soft', 'lighten', 'colour'].includes(item.blend.mode));
    assert.equal(item.blend.mask, 'none');
    assert.equal(item.blend.bend, false);
  }
  assert.equal(calm.find((item) => item.id === 'rose_window').blend.under, true);
});

test('caps: the choice and what is drawn hold each kind to its own cap', () => {
  assert.equal(overlayMaxFor('high'), 6);
  assert.equal(overlayMaxFor('medium'), 5);
  assert.equal(overlayMaxFor('low'), 3);
  const chosen = [plain('petals'), plain('ribbons')];
  assert.equal(toggledOverlays(chosen, 'rose_window', true, { failed: [], most: 3, quality: 'low' }).length, 3);
  assert.equal(toggledOverlays([...chosen, plain('rose_window')], 'guilloche', true, { failed: [], most: 3, quality: 'low' }), null);
  assert.equal(toggledOverlays([plain('rose_window')], 'guilloche', true, { failed: [], most: 3, quality: 'low' }), null, 'one GPU overlay on Low');
  assert.equal(toggledOverlays([plain('petals'), plain('ribbons')], 'rings', true, { failed: [], most: 3, quality: 'low' }), null, 'two canvas ones on Low');
  assert.equal(toggledOverlays([plain('rose_window'), plain('guilloche')], 'neon_wire', true, { failed: [], most: 6, quality: 'high' }).length, 3);
  const combo = {
    items: ['petals', 'ribbons', 'rose_window', 'guilloche'].map((id) => ({ ...plain(id), values: {} })),
  };
  const plan = planOverlays({
    entry: null, on: true, combo, failed: [], most: overlayMaxFor('low'), quality: 'low',
  });
  assert.equal(plan.allowed.length, 4);
  assert.equal(plan.drawn.length, 3);
  assert.equal(plan.drawn.filter((item) => isGpuOverlay(item.id)).length, 1);
  assert.equal(plan.drawn.filter((item) => !isGpuOverlay(item.id)).length, 2);
  const high = planOverlays({
    entry: null, on: true, combo, failed: [], most: overlayMaxFor('high'), quality: 'high',
  });
  assert.equal(high.drawn.length, 4);
  // A GPU overlay's blend takes nothing from the canvas one blended in.
  const blended = [plain('petals', { mode: 'screen' }), plain('rose_window')];
  const result = blendedOverlays(blended, 'rose_window', { ...plain('x').blend, mode: 'soft' });
  assert.equal(result.taken, false);
  assert.equal(result.list.find((item) => item.id === 'petals').blend.mode, 'screen');
  const canvasTaken = blendedOverlays([plain('petals', { mode: 'screen' }), plain('rose_window', { mode: 'soft' })], 'ribbons', { ...plain('x').blend, mode: 'screen' });
  assert.equal(canvasTaken.taken, true);
  assert.equal(canvasTaken.list.find((item) => item.id === 'rose_window').blend.mode, 'soft');
});

test('routing: the canvas layer never gets a GPU id; the chain gets the active layers', () => {
  const calls = [];
  const canvas = {
    drawn: [],
    on: false,
    set(list) { calls.push(list.map((item) => item.id)); this.drawn = list; this.on = list.length > 0; },
    render() { return this.on; },
    move() { return false; },
    trip() {},
    resize() {},
    setQuality() {},
    free() { this.drawn = []; this.on = false; },
    destroy() {},
    get blendSheet() { return null; },
  };
  let given = null;
  const chain = { setGpuOverlays(layers) { given = layers; } };
  const shaders = createShaderOverlayLayer();
  const both = withShaderOverlays(canvas, shaders, chain);
  assert.equal(given, shaders.activeLayers);
  both.set([plain('petals'), gpuLayerItem('rose_window'), gpuLayerItem('neon_wire', {}, { variant: 1 })], { now: true });
  assert.deepEqual(calls, [['petals']]);
  assert.deepEqual(shaders.items.map((item) => item.id), ['rose_window', 'neon_wire']);
  assert.equal(both.on, true);
  assert.deepEqual(both.drawn.map((item) => item.id), ['petals', 'rose_window', 'neon_wire']);
  both.set([gpuLayerItem('phyllotaxis')], { now: true });
  assert.deepEqual(calls[1], []);
  assert.equal(both.on, true, 'a GPU overlay alone keeps the layer on');
  // Stepped with the frame (only while it has items), at the quality and depth given.
  both.resize(100, 50, 'low');
  both.move(3, 0.5);
  const steps = shaders.stats.steps;
  both.render(1, 0.016, {}, { active: true });
  assert.equal(shaders.stats.steps, steps + 1);
  assert.equal(shaders.activeLayers[0].trip[3], 0.5);
  // A calm scene drops a GPU overlay it does not allow as it is.
  both.set([gpuLayerItem('rose_window', { mode: 'soft', mask: 'dark' })], { now: true });
  dropBlendNotAllowed(both, { fxCalm: true });
  assert.equal(shaders.items.length, 0);
  both.set([gpuLayerItem('rose_window', { mode: 'soft' })], { now: true });
  dropBlendNotAllowed(both, { fxCalm: true });
  assert.equal(shaders.items.length, 1);
  dropBlendNotAllowed(both, { fxNone: true });
  assert.equal(shaders.items.length, 0);
  both.set([gpuLayerItem('rose_window')], { now: true });
  both.free();
  assert.equal(both.on, false);
  assert.equal(shaders.activeLayers.length, 0);
});

/* ---------------- The shuffle ---------------- */

function rolls(context, count = 200, seed = 7) {
  const shuffle = createOverlayShuffle({ random: seededRandom(seed), seedRandom: seededRandom(seed + 1) });
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const combo = shuffle.next(context);
    shuffle.shown(combo);
    out.push(combo);
  }
  return out;
}
const kinds = (combo) => ({
  gpu: combo.items.filter((item) => isGpuOverlay(item.id)).length,
  canvas: combo.items.filter((item) => !isGpuOverlay(item.id)).length,
});

test('shuffle: Wild composes two or three canvas overlays and one or two GPU ones, within the quality cap', () => {
  for (const quality of ['high', 'medium', 'low']) {
    const sets = rolls({
      density: 'wild', gpu: true, quality, maxCount: overlayMaxFor(quality), costBudget: { high: 6, medium: 5, low: 3 }[quality], blendIns: true,
    });
    let withGpu = 0;
    let twoGpu = 0;
    for (const combo of sets) {
      const { gpu, canvas } = kinds(combo);
      assert.ok(gpu >= 1 && gpu <= Math.min(2, OVERLAY_GPU_MAX[quality]), `${quality}: ${gpu} GPU`);
      assert.ok(canvas <= (quality === 'low' ? 2 : 3), `${quality}: ${canvas} canvas`);
      assert.ok(combo.items.length <= overlayMaxFor(quality));
      if (gpu) withGpu += 1;
      if (gpu === 2) twoGpu += 1;
      for (const item of combo.items.filter((it) => isGpuOverlay(it.id))) assert.ok(overlayRow(item.id).blends.includes(item.blend.mode));
    }
    assert.equal(withGpu, sets.length);
    if (quality === 'low') assert.equal(twoGpu, 0); else assert.ok(twoGpu > 0);
  }
  const high = rolls({ density: 'wild', gpu: true, quality: 'high', maxCount: 6, costBudget: 6, blendIns: true });
  assert.ok(high.filter((combo) => kinds(combo).canvas >= 2).length > high.length * 0.8, 'mostly two or three canvas ones');
});

test('shuffle: Normal keeps one to three in all with at most one GPU overlay; none without the chain', () => {
  const sets = rolls({ density: 'normal', gpu: true, quality: 'high', maxCount: 6, costBudget: 6, blendIns: true });
  let gpuSets = 0;
  for (const combo of sets) {
    const { gpu } = kinds(combo);
    assert.ok(combo.items.length <= 3);
    assert.ok(gpu <= 1);
    if (gpu) gpuSets += 1;
  }
  assert.ok(gpuSets > 20 && gpuSets < 150, `GPU in ${gpuSets} of 200`);
  for (const combo of rolls({ density: 'wild', quality: 'high', maxCount: 6, costBudget: 6, blendIns: true })) assert.equal(kinds(combo).gpu, 0);
  for (const combo of rolls({ density: 'wild', gpu: true, maxCount: 3, entry: { fxNone: true } }, 50)) assert.equal(kinds(combo).gpu, 0);
  // Seeded: the same sets again.
  const again = (seed) => rolls({ density: 'wild', gpu: true, quality: 'medium', maxCount: 5, costBudget: 5, blendIns: true }, 40, seed).map((combo) => combo.key);
  assert.deepEqual(again(11), again(11));
});

/* ---------------- Saved sets ---------------- */

test('settings: a favourite holds six overlays, seven are refused, 0.1.12 still reads at most three', () => {
  assert.equal(VISUALIZER_FAVOURITE_OVERLAY_MAX, 6);
  assert.equal(VISUALIZER_OVERLAY_MAX, 3);
  const six = 'tunnel/petals+ribbons~s+rings+rose_window~ou+guilloche+phyllotaxis';
  const parsed = parseVisualizerFavourite(six);
  assert.equal(parsed.overlays.length, 6);
  assert.deepEqual(parsed.overlays, ['petals', 'ribbons~s', 'rings', 'rose_window~ou', 'guilloche', 'phyllotaxis']);
  assert.equal(parseVisualizerFavourite(`${six}+neon_wire`), null);
  assert.equal(olderReleaseReadsFavourite(six), false);
  assert.equal(olderReleaseReadsFavourite('tunnel/petals+ribbons+rings+lasers'), false, '0.1.12 reads three at most');
  assert.equal(olderReleaseReadsFavourite('tunnel/petals+ribbons+rings'), true);
  // The hand set holds six; 0.1.12's own field only what it reads (three at most).
  const set = ['petals', 'ribbons~s', 'rings', 'rose_window~ou', 'guilloche', 'phyllotaxis', 'neon_wire'];
  assert.deepEqual(normalizeVisualizerOverlaySet(set), set.slice(0, 6));
  const saved = visualizerOverlaySetToSave(set);
  assert.deepEqual(saved.visualizerOverlaySet, ['petals', 'ribbons~s', 'rings']);
  assert.equal(saved.visualizerOverlaySetAll.length, 6);
  assert.deepEqual(mergedVisualizerOverlaySet(saved.visualizerOverlaySet, saved.visualizerOverlaySetAll), saved.visualizerOverlaySetAll);
  const old = visualizerOverlaySetToSave(['petals', 'ribbons', 'rings', 'lasers', 'plexus']);
  assert.equal(old.visualizerOverlaySet.length, 3);
});

/* ---------------- The passes alone ---------------- */

test('overlay passes: nothing prepared or drawn for no layers; a failed program is skipped', () => {
  const made = new Map();
  const passes = createOverlayPasses({
    program: (key, src) => { made.set(key, src); return key.includes(':soft:') ? null : { program: {}, locations: new Map() }; },
    drop: () => true,
    location: () => null,
    set1f() {},
    set1i() {},
    drawQuad() {},
    gl: () => ({}),
    width: () => 1,
    height: () => 1,
  });
  assert.equal(passes.prepare([]), 0);
  assert.equal(passes.prepare(null), 0);
  assert.equal(made.size, 0);
  const layers = [
    { id: 'rose_window', blend: { mode: 'screen', under: true }, under: true },
    { id: 'guilloche', blend: { mode: 'soft' }, under: false },
  ];
  assert.equal(passes.prepare(layers), 1);
  assert.equal(passes.under, 1);
  assert.equal(passes.over, 0);
  assert.equal(made.size, 2);
  assert.ok([...made.values()].every((src) => src.includes('evalShaderOverlay(v_uv)')));
  passes.free();
  assert.deepEqual(passes.keys, []);
});
