import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sceneById } from '../src/visualizer/scenes.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { sceneLooks } from '../src/visualizer/looks.js';
import { lookDarkness } from '../src/visualizer/look-darkness.js';
import { applyDrift, DRIFT_BPM_RANGE, DRIFT_MAX_STRENGTH, DRIFT_WRAP_BARS, driftScale, sceneDriftPlan } from '../src/visualizer/drift.js';
import { linkRuleViolation } from '../src/visualizer/reactor.js';
import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from '../src/visualizer/shader-math.js';
import { FX_LIVELY, fxCatalog, fxDrawnFor } from '../src/visualizer/fx-catalog.js';
import { fxLinkViolation } from '../src/visualizer/fx-shuffle.js';
import { fxFragment, fxVertex } from '../src/visualizer/fx-chain.js';
import { LUMA } from '../src/visualizer/colour-travel.js';
import { OVERLAY_BLENDS, OVERLAY_IDS, OVERLAY_TABLE } from '../src/visualizer/overlay-catalog.js';
import { OVERLAY_PATTERNS, patternValues } from '../src/visualizer/overlay-patterns.js';
import { FakeGL, Fake2D } from './helpers/visualizer-fakes.js';

const scenes = [
  ['chromatic_wormhole', 'Chromatic Wormhole', 'Optical', 'lively', 'geometric', 'light', ['Neon Warp', 'Hyper Violet', 'Solar Drift', 'Aqua Flux']],
  ['lotus_portal', 'Sacred Lotus Portal', 'Optical', 'calm', 'organic', 'light', ['Temple Jewel', 'Rose Quartz', 'Twilight Opal', 'Golden Lotus']],
  ['mobius_infinity', 'Mobius Infinity', 'Optical', 'calm', 'geometric', 'medium', ['Prismatic Ribbon', 'Silver Opal', 'Sunset Twist', 'Cyber Jade']],
  ['ferrofluid_bloom', 'Opalescent Ferrofluid', 'Optical', 'lively', 'organic', 'medium', ['Oil Slick', 'Obsidian Prism', 'Copper Sheen', 'Cobalt Pearl']],
  ['batik_silk', 'Psychedelic Batik', 'Patterns', 'calm', 'organic', 'medium', ['Indigo Batik', 'Tie-Dye Prism', 'Saffron Silk', 'Peacock Ink']],
  ['kaleidosphere', 'Kaleidosphere', 'Optical', 'lively', 'geometric', 'medium', ['Crystal Prism', 'Amethyst Orb', 'Amber Facet', 'Glacier Gem']],
  ['mirror_corridor', 'Mirror Corridor', 'Optical', 'lively', 'geometric', 'light', ['Synth Arcade', 'Ultraviolet', 'Emerald Vault', 'Sunset Mirror']],
  ['moire_mandala', 'Moire Mandala', 'Patterns', 'lively', 'geometric', 'light', ['Rose Window', 'Electric Teal', 'Magenta Gold', 'Arctic Moire']],
];

for (const [id, label, category, mood, character, cost, palettes] of scenes) {
  test(id + ' offers four pigments with one audio-independent relief', async () => {
    const entry = sceneById(id);
    assert.ok(Object.isFrozen(entry));
    assert.deepEqual([entry.name, entry.category, entry.mood, entry.character, entry.cost, entry.hue, entry.maxSpeed],
      [label, category, mood, character, cost, 'rainbow', 1.5]);
    assert.equal(entry.links, null);
    for (const mode of ['webgl1', 'webgl2']) {
      const renderer = createSceneRenderer({ canvas: { width: 161, height: 91 }, gl: new FakeGL(), mode });
      try {
        const def = renderer.register(await entry.load(), id);
        assert.deepEqual([def.name, def.label, def.category], [id, label, category]);
        const { shader } = def;
        assert.ok(shader.includes(LINEAR_COLOUR_GLSL));
        assert.doesNotMatch(shader, /\bu_beat\b/);
        assert.doesNotMatch(shader.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/);
        const material = shader.match(/vec3 enamel\([^}]+\}/)[0];
        const outside = shader.replace(material, '').replace('uniform vec4 u_audio;', '');
        assert.doesNotMatch(outside, /\bu_audio\b/);
        assert.match(outside, /vec3 col = enamel\(.+\);\s+FRAG_OUT = vec4\(col, 1\.0\);/);
        assert.equal(material.match(/\bu_audio\b/g).length, 3);
        for (const band of ['bass', 'mid', 'high']) {
          assert.equal(material.match(new RegExp('\\b'+band+'\\b', 'g')).length, 2);
        }
        assert.match(material, /shift = dot\(vec3\(bass, mid, high\), bandWeights\)/);
        assert.equal(material.match(/\bshift\b/g).length, 2);
        assert.match(material, /ink = pigmentAt\(phase \+ shift\)/);
        assert.match(material, /float y = srgbToLinear\(vec3\(0\.16 \+ 0\.46 \* clamp\(relief, 0\.0, 1\.0\)\)\)\.r;/);
        assert.match(material, /return linearToSrgb\(fitChroma\(1\.25 \* \(ink - dot\(ink, w\)\), y\)\);/);
        const drift = sceneDriftPlan(def, { override: entry.drift });
        assert.ok(drift.length);
        for (const { name } of drift) assert.equal(linkRuleViolation(def, def.params.find(p => p.name === name)), null);
        const looks = sceneLooks(def);
        assert.deepEqual(looks.map(look => look.name), palettes);
        for (const look of looks) {
          const darkness = lookDarkness(id, look.number);
          assert.ok(Number.isFinite(darkness) && darkness >= 0 && darkness <= 1);
          const prepared = renderer.prepare(def, look.values);
          assert.equal(prepared.values.palette, look.number);
          assert.doesNotMatch(prepared.sources.frag, /\bFRAG_OUT\b/);
          assert.match(prepared.sources.frag, mode === 'webgl2' ? /fragColor = vec4\(col/ : /gl_FragColor = vec4\(col/);
          assert.ok(renderer.compileNow(prepared));
        }
      } finally {
        renderer.destroy();
      }
    }
  });
}

const effects = [
  ['crystal_facets', 'Crystal Facets', 'Stylize', 'medium', 0.7, ['calm', 'lively'], 'geometric', ['replace'], 'scale', 'size'],
  ['liquid_glass', 'Liquid Glass', 'Distort', 'light', 0.6, ['calm'], 'organic', ['geometry'], 'strength', 'size'],
  ['neon_contour', 'Neon Contour', 'Stylize', 'light', 0.7, ['lively', 'calm'], 'geometric', [], 'density', 'detail'],
  ['fractal_mirror', 'Fractal Mirror', 'Distort', 'light', 0.8, ['lively'], 'geometric', ['geometry'], 'angle', 'punch'],
  ['starburst_glint', 'Starburst Glint', 'Glow & Blur', 'medium', 0.5, ['calm', 'lively'], 'geometric', ['glow'], 'radius', 'size'],
  ['velvet_duotone', 'Velvet Duotone', 'Colour', 'light', 0.6, ['calm', 'lively'], 'organic', [], 'shift', 'size'],
];

for (const [id, label, category, cost, weight, tags, character, groups, link, kind] of effects) {
  test(id + ' has safe controls and a linear-light pass on both GL paths', () => {
    const fx = fxCatalog().find(row => row.id === id);
    assert.deepEqual([fx.label, fx.def.category, fx.cost, fx.weight, fx.tags, fx.character, fx.groups],
      [label, category, cost, weight, tags, character, groups]);
    assert.ok(fx.label.length <= 20);
    assert.deepEqual(fx.links, { [link]: kind });
    assert.equal(fxLinkViolation(fx, link), null);
    assert.equal(FX_LIVELY.has(id), id !== 'velvet_duotone');
    assert.deepEqual(fxDrawnFor({ fxCalm: true }, [id]), id === 'velvet_duotone' ? [id] : []);
    for (const [name, range] of Object.entries(fx.ranges)) {
      const { min, max, default: value } = fx.def.params[name];
      const bounds = typeof range === 'number' ? [range] : range.pick || range.strength || range;
      for (const n of [value, ...bounds]) assert.ok(n >= min && n <= max, name);
    }
    const { src } = fx.def;
    assert.ok(src.includes(LINEAR_COLOUR_GLSL));
    assert.doesNotMatch(src.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/);
    assert.match(src, /return srgbToLinear\(texture2D\(u_tex, uv\)\.rgb\)/);
    if (['crystal_facets', 'liquid_glass', 'fractal_mirror', 'starburst_glint'].includes(id)) {
      const main = src.slice(src.indexOf('void main()'));
      assert.match(main, /sampleLinearBilinear\(/);
      assert.deepEqual(main.match(/sampleLinear\([^)]*\)/g), ['sampleLinear(v_uv)']);
    }
    assert.match(src, /gl_FragColor = compositePigment\(/);
    for (const mode of ['webgl1', 'webgl2']) {
      const gl = new FakeGL();
      const program = gl.createProgram();
      const fragment = fxFragment(src, mode);
      assert.match(fragment, mode === 'webgl2' ? /fragColor = compositePigment/ : /gl_FragColor = compositePigment/);
      if (mode === 'webgl2') assert.doesNotMatch(fragment, /\b(texture2D|gl_FragColor)\b/);
      for (const [type, code] of [[gl.VERTEX_SHADER, fxVertex(mode)], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, code);
        gl.compileShader(shader);
        assert.ok(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      assert.ok(gl.getProgramParameter(program, gl.LINK_STATUS));
    }
  });
}

// Sample contiguous four-frame bursts across two complete drift cycles. Only
// adjacent frames within each burst count towards the displayed luma step.
function temporalBursts(entry, def, values) {
  const plan = sceneDriftPlan(def, { override: entry.drift });
  const barsPerSecond = DRIFT_BPM_RANGE[1] / 240;
  const scale = driftScale(1, DRIFT_MAX_STRENGTH);
  const framesPerCycle = DRIFT_WRAP_BARS * 30 / barsPerSecond;
  return Array.from({ length: 96 }, (_, burst) => Array.from({ length: 4 }, (_, step) => {
    const seconds = (Math.floor(burst * 2 * framesPerCycle / 96) + step) / 30;
    const drifted = applyDrift(values, plan, seconds * barsPerSecond, scale, {});
    return { time: seconds * entry.maxSpeed, scale: drifted.scale };
  }));
}

test('ANGLE links Wave 2 shaders and checks fractional taps and temporal luma on D3D11', {
  skip: process.platform !== 'win32' && 'requires Windows D3D11',
}, async t => {
  const cases = [];
  for (const mode of ['webgl1', 'webgl2']) {
    const renderer = createSceneRenderer({ canvas: { width: 97, height: 55 }, gl: new FakeGL(), mode });
    try {
      for (const [id] of scenes) {
        const entry = sceneById(id);
        const def = renderer.register(await entry.load(), id);
        for (const look of sceneLooks(def)) {
          const prepared = renderer.prepare(def, look.values);
          cases.push({ id, mode, look: look.number, values: prepared.values, ...prepared.sources,
            bursts: temporalBursts(entry, def, prepared.values) });
        }
      }
    } finally {
      renderer.destroy();
    }
    for (const [id] of effects) {
      const { def } = fxCatalog().find(row => row.id === id);
      const values = Object.fromEntries(Object.entries(def.params).map(([name, p]) => [name, p.default]));
      cases.push({ id, mode, values, vert: fxVertex(mode), frag: fxFragment(def.src, mode) });
      if (id === 'liquid_glass') {
        const probe = def.src.slice(0, def.src.indexOf('void main()')) + `
uniform vec2 u_tapPixel;
void main() { gl_FragColor = vec4(sampleLinearBilinear(u_tapPixel / u_resolution), 1.0); }`;
        cases.push({ id: 'fractional_tap', mode, values: {}, vert: fxVertex(mode), frag: fxFragment(probe, mode) });
      }
    }
  }
  let dir;
  try {
    dir = mkdtempSync(join(tmpdir(), 'visualizer-wave2-'));
    const input = join(dir, 'sources.json'), log = join(dir, 'angle.log');
    writeFileSync(input, JSON.stringify(cases));
    const fd = openSync(log, 'w');
    let run;
    try {
      const helper = fileURLToPath(new URL('./helpers/visualizer-wave2-angle.py', import.meta.url));
      run = spawnSync('python', [helper, input], { stdio: ['ignore', fd, fd], windowsHide: true, timeout: 120000 });
    } finally {
      closeSync(fd);
    }
    const report = readFileSync(log, 'utf8').trim();
    if (run.error?.code === 'ENOENT') return t.skip('Python is unavailable');
    if (run.error) throw run.error;
    if (run.status === 77) return t.skip(report);
    assert.equal(run.status, 0, report);
    t.diagnostic(report);
  } catch (error) {
    if (['EPERM', 'EACCES', 'EROFS'].includes(error.code)) return t.skip(error.message);
    throw error;
  } finally {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

test('Fractal Mirror keeps the first geometry pass for every manual clash', () => {
  for (const other of ['mirror', 'kaleido_spin', 'droste', 'hyperbolic_warp']) {
    assert.deepEqual(fxDrawnFor({}, ['fractal_mirror', other]), ['fractal_mirror']);
    assert.deepEqual(fxDrawnFor({}, [other, 'fractal_mirror']), [other]);
  }
});

test('Velvet Duotone projects pigment into gamut at the input linear luminance before mixing', () => {
  const fx = fxCatalog().find(row => row.id === 'velvet_duotone');
  const src = fx.def.src;
  assert.deepEqual(fx.ranges.amount.strength, [0.3, 0.75]);
  assert.match(src, /vec3 base = sampleLinear\(v_uv\)/);
  assert.match(src, /compositePigment\(base, ink, u_amount\)/);
  assert.match(src, /vec3 fitted = atLuminance\(pigment, dot\(base,w\)\)/);
  assert.match(src, /fitChroma\(pigment - dot\(pigment, w\), y\)/);
  assert.match(src, /linearToSrgb\(mix\(base, fitted, u_mix\*coverage\)\)/);
  const decode = v => v < 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4;
  const luma = rgb => rgb.reduce((sum, c, i) => sum+c*LUMA[i], 0);
  for (const swatch of [[0,0,0], [1,1,1], [1,0,0], [0,1,0], [0,0,1], [0.09,0.09,0.09], [0.36,0.71,0.94]]) {
    const base = swatch.map(decode), y = luma(base);
    for (const pigment of [[0.39,0.08,0.67], [0.98,0.18,0.61], [1,0.78,0.30]]) {
      const ink = pigment.map(decode);
      const chroma = ink.map(c => c-luma(ink));
      const fit = Math.min(1, ...chroma.map(c => c > 0 ? (1-y)/c : y/-c));
      for (const coverage of [0,0.12,0.3,0.75,1]) {
        const result = base.map((c,i) => c*(1-coverage)+(y+chroma[i]*fit)*coverage);
        assert.ok(result.every(c => c >= -1e-12 && c <= 1+1e-12));
        assert.ok(Math.abs(luma(result)-y) < 1e-12);
      }
    }
  }
});

const overlays = [
  ['spiro_lace', 'Spirograph Lace', ['calm', 'lively'], 'geometric', 'light', 'ALL', false],
  ['aurora_curtains', 'Aurora Curtains', ['calm'], 'organic', 'light', 'SOFT', true],
  ['fractal_ferns', 'Fractal Ferns', ['calm'], 'organic', 'medium', 'ALL', true],
  ['lissajous_rings', 'Lissajous Rings', ['lively'], 'geometric', 'light', 'ALL', false],
  ['stardust_trails', 'Stardust Trails', ['calm'], 'organic', 'light', 'SOFT', false],
  ['sonic_frame', 'Sonic Frame', ['lively'], 'geometric', 'light', 'SOFT', true],
];

test('the six optical overlays append in catalog order', () => {
  const start = OVERLAY_IDS.indexOf('floating_prisms') + 1;
  assert.deepEqual(OVERLAY_IDS.slice(start, start + overlays.length), overlays.map(row => row[0]));
});

for (const [id, label, tags, character, cost, blend, anchored] of overlays) {
  test(id + ' draws steady, finite geometry at each detail level', () => {
    const row = OVERLAY_TABLE[id];
    assert.deepEqual([row.label, row.tags, row.character, row.cost, row.source, row.category,
      row.flash, row.under, !!row.anchored], [label, tags, character, cost, 'ours', 'Ours', 'steady', true, anchored]);
    assert.deepEqual(row.blends, blend === 'ALL' ? OVERLAY_BLENDS : ['add','screen','soft','lighten','colour']);
    const pattern = OVERLAY_PATTERNS[id];
    const geometry = [];
    for (const detail of [0.5, 0.75, 1]) {
      const ctx = new Fake2D({});
      const state = pattern.create();
      const record = ctx.record.bind(ctx);
      ctx.record = (name, args) => {
        for (const n of args) if (typeof n === 'number') assert.ok(Number.isFinite(n), name);
        return record(name, args);
      };
      Object.defineProperty(ctx, 'shadowBlur', { set: () => assert.fail('uses shadowBlur') });
      let time = 0;
      for (const dt of [0,1/60,1/30,1/15,0.4]) {
        time += dt;
        pattern.draw(ctx, state, { w: 427, h: 240, detail, dt, time, hue: 210,
          sources: { bass: 1, mid: 0.43, high: 0.86 }, values: patternValues(id),
          trigger: () => assert.fail('steady overlay requested a trigger') });
      }
      assert.ok(ctx.count('stroke') > 0);
      assert.equal(ctx.count('save'), ctx.count('restore'));
      geometry.push(ctx.count('lineTo') + ctx.count('quadraticCurveTo'));
    }
    assert.ok(geometry[2] > geometry[0], 'higher detail draws more geometry');
  });
}
