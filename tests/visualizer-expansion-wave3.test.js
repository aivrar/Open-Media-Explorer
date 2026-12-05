import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENES, sceneById } from '../src/visualizer/scenes.js';
import { OWN_SCENE_ENTRIES, OWN_SCENES_PROPOSED } from '../src/visualizer/own-scenes.js';
import { sceneLooks } from '../src/visualizer/looks.js';
import { lookDarkness } from '../src/visualizer/look-darkness.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from '../src/visualizer/shader-math.js';
import { sceneDriftPlan } from '../src/visualizer/drift.js';
import { linkRuleViolation } from '../src/visualizer/reactor.js';
import { fxCatalog } from '../src/visualizer/fx-catalog.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import { OVERLAY_IDS } from '../src/visualizer/overlay-catalog.js';
import { darknessOf } from '../scripts/look_darkness.mjs';
import { FakeGL } from './helpers/visualizer-fakes.js';
import { checkAngle, temporalBursts } from './helpers/visualizer-angle.js';

const scenes = [
  ['aurora_vortex', 'Aurora Vortex', 'Cosmic', 'calm', 'organic', 'light',
    ['Polar Prism', 'Emerald Veil', 'Violet Storm', 'Solar Corona']],
  ['sound_caustics', 'Sound Caustics', 'Cosmic', 'lively', 'organic', 'light',
    ['Prism Reef', 'Crystal Cyan', 'Amber Pool', 'Amethyst Tide']],
  ['constellation_loom', 'Constellation Loom', 'Cosmic', 'calm', 'geometric', 'medium',
    ['Celestial Gold', 'Nebula Thread', 'Starlight Ice', 'Neon Weaver']],
  ['chromatic_lava', 'Chromatic Lava', 'Cosmic', 'calm', 'organic', 'medium',
    ['Lava Prism', 'Sunset Wax', 'Electric Berry', 'Emerald Melt']],
  ['cosmic_jellyfish', 'Cosmic Jellyfish', 'Cosmic', 'calm', 'organic', 'medium',
    ['Biolume Sea', 'Astral Rose', 'Electric Blue', 'Golden Drift']],
  ['coral_waves', 'Coral Waves', 'Cosmic', 'calm', 'organic', 'medium',
    ['Neon Coral', 'Abyssal Bloom', 'Tangerine Reef', 'Turquoise Kelp']],
  ['quantum_orbitals', 'Quantum Orbitals', 'Math', 'calm', 'geometric', 'medium',
    ['Quantum Prism', 'Electron Cyan', 'Plasma Gold', 'Violet Spin']],
  ['stained_vortex', 'Stained Vortex', 'Patterns', 'lively', 'geometric', 'medium',
    ['Rose Cathedral', 'Rainbow Shard', 'Ruby Sapphire', 'Opal Spire']],
];

test('the expanded catalog preserves the Wave 3 scene order', () => {
  assert.equal(OWN_SCENE_ENTRIES.length, 41);
  assert.deepEqual(OWN_SCENE_ENTRIES.slice(21, 29).map(entry => entry.id), scenes.map(([id]) => id));
  assert.equal(SCENES.length, 139);
  const { PsyPalettes } = loadPalettes({});
  const { PostFxLibrary } = loadPostFx({ PsyPalettes });
  assert.equal(fxCatalog(PostFxLibrary, PsyPalettes).length, 59, '57 and the two effects of phase 5');
  assert.equal(OVERLAY_IDS.length, 55, '47 and the eight GPU shader overlays');
});

for (const [id, label, category, mood, character, cost, palettes] of scenes) {
  test(id + ' registers four measured palettes with audio confined to pigment phase', async () => {
    const entry = sceneById(id);
    assert.ok(Object.isFrozen(entry));
    assert.equal(entry.file, 'own/' + id.replaceAll('_', '-') + '.js');
    assert.deepEqual([entry.name, entry.category, entry.mood, entry.character, entry.cost, entry.hue,
      entry.maxSpeed, entry.audio, entry.links], [label, category, mood, character, cost, 'rainbow', 1.5, 'shader', null]);
    assert.equal(OWN_SCENES_PROPOSED[id].drift, true);
    for (const mode of ['webgl1', 'webgl2']) {
      const renderer = createSceneRenderer({ canvas: { width: 97, height: 55 }, gl: new FakeGL(), mode });
      try {
        const def = renderer.register(await entry.load(), id);
        assert.deepEqual([def.name, def.label, def.category], [id, label, category]);
        const shader = def.shader.replace(/\/\/[^\n]*/g, '');
        assert.ok(def.shader.includes(LINEAR_COLOUR_GLSL));
        assert.ok(shader.includes(SAFE_ATAN_GLSL));
        assert.doesNotMatch(shader.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/);
        assert.doesNotMatch(shader, /\bu_beat\b/);
        for (const loop of shader.matchAll(/\bfor\s*\(([^)]*)\)/g)) {
          assert.match(loop[1], /^int (\w+) = -?\d+; \1 <(?:=)? \d+; \1\+\+$/);
        }
        const material = shader.match(/vec3 enamel\([^}]+\}/)[0];
        const outside = shader.replace(material, '').replace('uniform vec4 u_audio;', '');
        assert.doesNotMatch(outside, /\bu_audio\b/);
        assert.match(outside, /vec3 col = enamel\(phase, relief, vec3\(.+\)\);\s+FRAG_OUT = vec4\(col, 1\.0\);/);
        assert.equal(material.match(/\bu_audio\b/g).length, 3);
        for (const band of ['bass', 'mid', 'high']) {
          assert.equal(material.match(new RegExp('\\b' + band + '\\b', 'g')).length, 2);
        }
        assert.match(material, /shift = dot\(vec3\(bass, mid, high\), bandWeights\)/);
        assert.equal(material.match(/\bshift\b/g).length, 2);
        assert.match(material, /ink = pigmentAt\(phase \+ shift\)/);
        assert.match(material, /phase \+= tripHue \* clamp\(u_trip\.w, 0\.0, 1\.0\);/);
        assert.match(material, /float y = srgbToLinear\(vec3\(0\.16 \+ 0\.46 \* clamp\(relief, 0\.0, 1\.0\)\)\)\.r;/);
        assert.match(material, /return linearToSrgb\(fitChroma\(1\.25 \* \(ink - dot\(ink, w\)\), y\)\);/);

        const plan = sceneDriftPlan(def, { override: entry.drift });
        assert.deepEqual(plan.map(p => p.name), ['scale']);
        assert.equal(linkRuleViolation(def, def.params.find(p => p.name === 'scale')), null);
        const looks = sceneLooks(def);
        assert.deepEqual(looks.map(look => look.name), palettes);
        for (const look of looks) {
          const darkness = lookDarkness(id, look.number);
          assert.ok(Number.isFinite(darkness) && darkness >= 0 && darkness <= 1);
          const prepared = renderer.prepare(def, look.values);
          assert.equal(prepared.values.palette, look.number);
          assert.match(prepared.sources.frag, mode === 'webgl2' ? /fragColor = vec4\(col/ : /gl_FragColor = vec4\(col/);
          assert.ok(renderer.compileNow(prepared));
        }
      } finally {
        renderer.destroy();
      }
    }
  });
}

async function verifyBrightness(t, entries, [width, height], fixedScale) {
  const cases = [];
  for (const mode of ['webgl1', 'webgl2']) {
    const renderer = createSceneRenderer({ canvas: { width, height }, gl: new FakeGL(), mode });
    try {
      for (const [id] of entries) {
        const entry = sceneById(id);
        const def = renderer.register(await entry.load(), id);
        const driftEntry = fixedScale === undefined ? entry : { ...entry, drift: false };
        for (const look of sceneLooks(def)) {
          const values = fixedScale === undefined ? look.values : { ...look.values, scale: fixedScale };
          const prepared = renderer.prepare(def, values);
          const bursts = temporalBursts(driftEntry, def, prepared.values);
          cases.push({ id, mode, look: look.number, values: prepared.values, ...prepared.sources,
            viewport: [width, height], measureBrightness: true, bursts });
        }
      }
    } finally {
      renderer.destroy();
    }
  }
  const report = checkAngle(cases, t);
  if (!report) return; // The helper marked this test skipped.
  const measured = report.split(/\r?\n/).filter(line => line.startsWith('LOOK ')).map(line => JSON.parse(line.slice(5)));
  const key = row => [row.mode, row.id, row.look].join('/');
  assert.deepEqual(measured.map(key), cases.map(key));
  for (const row of measured) {
    const orbitals = row.id === 'quantum_orbitals';
    assert.ok(row.minLinearMean >= (orbitals ? 0.16 : 0.15), key(row) + ' minimum mean luminance ' + row.minLinearMean);
    assert.ok(row.maxStep < (orbitals ? 0.04 : 0.045), key(row) + ' maximum displayed luma step ' + row.maxStep);
    // The shuffle table uses the standard viewport and drift sweep.
    if (fixedScale === undefined) {
      assert.ok(Math.abs(darknessOf(row.meanDisplayed) - lookDarkness(row.id, row.look)) < 0.011, key(row));
    }
  }
}

const angleOptions = { skip: process.platform !== 'win32' && 'requires Windows D3D11' };
test('ANGLE verifies Wave 3 brightness and temporal displayed luma on D3D11', angleOptions,
  t => verifyBrightness(t, scenes, [97, 55]));

for (const [width, height, scale] of [[160, 45, 1], [160, 45, 0.8], [108, 45, 0.8]]) {
  test(`ANGLE verifies Quantum Orbitals at ${width}x${height}, ${scale}x magnification with drift off`, angleOptions,
    t => verifyBrightness(t, scenes.filter(([id]) => id === 'quantum_orbitals'), [width, height], scale));
}
