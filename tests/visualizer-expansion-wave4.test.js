import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { lookDarkness } from '../src/visualizer/look-darkness.js';
import { darknessOf } from '../scripts/look_darkness.mjs';
import { fxCatalog, fxDrawnFor } from '../src/visualizer/fx-catalog.js';
import { fxVertex, fxFragment, OVERLAY_BLEND_SRC, OVERLAY_MODE_INDEX, OVERLAY_MODE_STRENGTH } from '../src/visualizer/fx-chain.js';
import { OVERLAY_IDS, OVERLAY_TABLE } from '../src/visualizer/overlay-catalog.js';
import { OVERLAY_PATTERNS, patternValues } from '../src/visualizer/overlay-patterns.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { sceneLooks } from '../src/visualizer/looks.js';
import { FakeGL, Fake2D } from './helpers/visualizer-fakes.js';
import { checkAngle, temporalBursts } from './helpers/visualizer-angle.js';

const scenes = [
  'filigree_cathedral', 'mercury_canyon', 'spiral_sanctum',
  'obsidian_cloister', 'luminous_aqueduct', 'celestial_vault',
  'inversion_maelstrom', 'filigree_vortex', 'silk_eddies',
  'arabesque_infinity', 'mobius_scrollwork', 'chrono_tapestry',
];
const effects = [
  'filigree_emboss', 'mercury_sheen', 'spiral_current',
  'cathedral_bloom', 'inversion_halo', 'silk_refract',
];
const overlays = [
  'sacred_filigree', 'gothic_rosette', 'infinity_scrolls',
  'temple_coffer', 'mobius_ribbons', 'chrome_caustics',
];

test('Wave 4 appends its passes and ornaments and keeps competing spiral warps apart', () => {
  // Effects phase 5 appends its two passes after Wave 4's six.
  assert.deepEqual(fxCatalog().slice(-8, -2).map(row => row.id), effects);
  assert.deepEqual(fxCatalog().slice(-2).map(row => row.id), ['chroma_ghost', 'tempo_ripple']);
  // The canvas overlays (the GPU shader overlays come after them).
  assert.deepEqual(OVERLAY_IDS.filter((id) => !OVERLAY_TABLE[id].gpu).slice(-6), overlays);
  assert.deepEqual(fxDrawnFor({ fxCalm: true }, ['spiral_current']), []);
  for (const other of ['mirror', 'fractal_mirror', 'inversion_halo', 'swirl', 'droste',
    'kaleido_spin', 'hyperbolic_warp', 'spiral_echo']) {
    for (const pair of [[other, 'spiral_current'], ['spiral_current', other]]) {
      assert.deepEqual(fxDrawnFor({}, pair), pair.slice(0, 1));
    }
  }
});

test('ANGLE D3D11 verifies Wave 4 in WebGL1 and WebGL2', {
  skip: process.platform !== 'win32' && 'requires Windows D3D11',
}, async t => {
  const cases = [];
  for (const mode of ['webgl1', 'webgl2']) {
    const renderer = createSceneRenderer({ canvas: { width: 96, height: 54 }, gl: new FakeGL(), mode });
    try {
      for (const id of scenes) {
        const entry = sceneById(id);
        const def = renderer.register(await entry.load(), id);
        const looks = sceneLooks(def);
        assert.equal(looks.length, 4, id);
        for (const look of looks) {
          const prepared = renderer.prepare(def, look.values);
          cases.push({ mode, id, look: look.number, ...prepared.sources, values: prepared.values,
            bursts: temporalBursts(entry, def, prepared.values) });
        }
      }
      for (const id of effects) {
        const { def } = fxCatalog().find(row => row.id === id);
        const controls = bound => Object.fromEntries(Object.entries(def.params).map(([key, p]) => [key, p[bound]]));
        cases.push({ mode, id, vert: fxVertex(mode), frag: fxFragment(def.src, mode),
          values: controls('default'), minimum: controls('min'), maximum: controls('max') });
      }
    } finally {
      renderer.destroy();
    }
  }
  const report = checkAngle(cases, t, { helper: './visualizer-wave4-angle.py', timeout: 480000 });
  if (!report) return;
  const rows = report.split(/\r?\n/).filter(line => line.startsWith('RESULT ')).map(line => JSON.parse(line.slice(7)));
  const key = row => [row.mode, row.id, row.look].join('/');
  assert.deepEqual(rows.map(key), cases.map(key));
  let peakScene = 0, peakAudio = 0, peakFx = 0, peakReversal = 0;
  for (const row of rows) {
    if (row.look === null) {
      assert.ok(row.metrics.linearDelta < 0.005, key(row) + ' linear delta ' + row.metrics.linearDelta);
      assert.ok(row.metrics.displayStep < 0.045, key(row) + ' displayed step ' + row.metrics.displayStep);
      peakFx = Math.max(peakFx, row.metrics.linearDelta);
      continue;
    }
    assert.deepEqual(row.metrics.map(m => [m.width, m.height]), [[96, 54], [108, 45], [160, 45]]);
    for (const m of row.metrics) {
      assert.ok(m.audioDelta < 0.008, key(row) + ' per-pixel audio delta ' + m.audioDelta);
      assert.ok(m.linearStep < 0.045 && m.displayStep < 0.045, key(row) + ' ' + JSON.stringify(m));
      peakReversal = Math.max(peakReversal, m.reversalFraction);
      peakScene = Math.max(peakScene, m.displayStep);
      peakAudio = Math.max(peakAudio, m.audioDelta);
    }
    assert.ok(Math.abs(darknessOf(row.metrics[0].displayed) - lookDarkness(row.id, row.look)) < 0.011, key(row));
  }
  t.diagnostic(`Peak spatial reversal ${(100*peakReversal).toFixed(3)}%, displayed scene step ${peakScene.toFixed(6)}, linear audio delta ${peakAudio.toFixed(6)}, linear FX delta ${peakFx.toFixed(6)}`);
});

function drawOrnament(ctx, id, state, style, detail, energy, time, dt = 1/30, size = 1) {
  const { width: w, height: h } = ctx.canvas;
  OVERLAY_PATTERNS[id].draw(ctx, state, { w, h, ph: h, time, dt, detail, hue: 205,
    values: patternValues(id, { size, speed: 1.4, style }),
    sources: { bass: energy, mid: 0.83*energy, high: energy },
    trigger: () => assert.fail(id + ' requested a flash') });
}

for (const id of overlays) {
  test(id + ' draws finite, capped strokes across every style and energy level', () => {
    const row = OVERLAY_TABLE[id];
    assert.equal(row.styles.length, 3);
    assert.deepEqual(row.ranges.style.pick, [0, 1, 2]);
    assert.equal(row.flash, 'steady');
    for (const style of row.ranges.style.pick) {
      for (const detail of [0.5, 0.75, 1]) {
        const ctx = new Fake2D({ width: 512, height: 144 });
        const record = ctx.record.bind(ctx);
        ctx.record = (name, args) => {
          assert.ok(args.flat().every(n => typeof n !== 'number' || Number.isFinite(n)), id + ' ' + name);
          if (name === 'stroke') {
            assert.ok(ctx.lineWidth > 0 && ctx.lineWidth <= 1);
            assert.equal(ctx.shadowBlur, 0);
            const alpha = ctx.strokeStyle.match(/,([\d.]+)\)$/);
            assert.ok(alpha && +alpha[1] <= 0.36);
          }
          return record(name, args);
        };
        const state = OVERLAY_PATTERNS[id].create();
        for (const energy of [0, 0.5, 1, 0]) drawOrnament(ctx, id, state, style, detail, energy, 10+energy, 4);
        assert.ok(ctx.count('stroke') > 0);
        assert.equal(ctx.count('restore'), ctx.count('save'));
      }
    }
  });
}

test('chrome caustics keeps three distinct stroke geometries at small and full sizes', () => {
  const id = 'chrome_caustics';
  for (const width of [432, 640]) {
    for (const size of [0.5, 1, 1.5]) {
      const shapes = OVERLAY_TABLE[id].ranges.style.pick.map(style => {
        const geometry = createHash('sha256');
        const ctx = new Fake2D({ width, height: 180 });
        ctx.moveTo = ctx.lineTo = (x, y) => geometry.update(`${x},${y}|`);
        drawOrnament(ctx, id, OVERLAY_PATTERNS[id].create(), style, 1, 0, 0, 1/30, size);
        return geometry.digest('hex');
      });
      assert.equal(new Set(shapes).size, 3, `${width}x180 at size ${size}`);
    }
  }
});

// A real Skia Canvas2D readback complements the geometry recorder. The
// optional native package can be supplied on NODE_PATH for workstation QA.
test('Skia rasterizes all 18 Wave 4 overlay styles at three energy levels', async t => {
  const require = createRequire(import.meta.url);
  let modulePath;
  try {
    modulePath = require.resolve('@napi-rs/canvas');
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return t.skip('requires @napi-rs/canvas');
    throw error;
  }
  const { createCanvas } = require(modulePath);
  const cases = [];
  for (const id of overlays) {
    const variants = new Set(), sheets = [];
    for (const style of OVERLAY_TABLE[id].ranges.style.pick) {
      const ctx = createCanvas(320, 180).getContext('2d');
      const state = OVERLAY_PATTERNS[id].create();
      let previous;
      for (const [i, energy] of [0, 0.5, 1, 0].entries()) {
        ctx.clearRect(0, 0, 320, 180);
        drawOrnament(ctx, id, state, style, 1, energy, 2+i/30, 4);
        const pixels = ctx.getImageData(0, 0, 320, 180).data;
        if (i < 3) sheets.push(deflateSync(pixels).toString('base64'));
        let alpha = 0;
        for (let j = 3; j < pixels.length; j += 4) alpha += pixels[j];
        const coverage = alpha/(255*320*180);
        assert.ok(coverage > 0.0001 && coverage < 0.15, id + ' alpha coverage ' + coverage);
        if (i) assert.ok(Math.abs(coverage-previous) < 0.01, id);
        else variants.add(createHash('sha256').update(pixels).digest('hex'));
        previous = coverage;
      }
    }
    assert.equal(variants.size, 3, id + ' has three visually distinct styles');
    for (const mode of ['webgl1', 'webgl2']) {
      cases.push({ id, mode, sheets, viewport: [320, 180], vert: fxVertex(mode), frag: fxFragment(OVERLAY_BLEND_SRC, mode),
        values: { gain: 1, strength: OVERLAY_MODE_STRENGTH.add, mode: OVERLAY_MODE_INDEX.add } });
    }
  }
  await t.test('ANGLE composites the rasterized sheets in both WebGL modes', {
    skip: process.platform !== 'win32' && 'requires Windows D3D11',
  }, t => {
    const report = checkAngle(cases, t, { helper: './visualizer-wave4-angle.py' });
    if (!report) return;
    const results = report.split(/\r?\n/).filter(line => line.startsWith('RESULT ')).map(line => JSON.parse(line.slice(7)));
    assert.equal(results.length, 2*overlays.length);
    for (const row of results) assert.equal(row.metrics, 9, row.id + '/' + row.mode);
  });
});
