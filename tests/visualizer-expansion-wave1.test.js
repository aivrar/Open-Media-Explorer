import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneById } from '../src/visualizer/scenes.js';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { sceneLooks } from '../src/visualizer/looks.js';
import { sceneDriftPlan } from '../src/visualizer/drift.js';
import { linkRuleViolation } from '../src/visualizer/reactor.js';
import { fxFragment, fxVertex } from '../src/visualizer/fx-chain.js';
import { colourTravel, LUMA } from '../src/visualizer/colour-travel.js';
import { LINEAR_COLOUR_GLSL, SAFE_ATAN_GLSL } from '../src/visualizer/shader-math.js';
import { fxCatalog, fxDrawnFor } from '../src/visualizer/fx-catalog.js';
import { fxLinkViolation } from '../src/visualizer/fx-shuffle.js';
import { OVERLAY_IDS, OVERLAY_TABLE } from '../src/visualizer/overlay-catalog.js';
import { OVERLAY_PATTERNS, patternValues } from '../src/visualizer/overlay-patterns.js';
import { createFlashGate } from '../src/visualizer/overlay-layer.js';
import { FakeGL, Fake2D } from './helpers/visualizer-fakes.js';

const scenes = [
  ['nebula_orbit', 'calm', 'organic', 'medium', ['Cosmic Prism', 'Ultraviolet', 'Solar Gold', 'Biolume']],
  ['apollonian_glass', 'lively', 'geometric', 'medium', ['Cathedral Jewel', 'Electric Cyan', 'Sunset Ruby', 'Emerald Prism']],
  ['escher_mirrors', 'calm', 'geometric', 'medium', ['Hyperbolic Gold', 'Synth Neon', 'Sapphire Ice', 'Acid Rose']],
  ['magnetic_basins', 'calm', 'organic', 'medium', ['Aurora Silk', 'Psychedelic', 'Molten Opal', 'Deep Lagoon']],
  ['biomorph_reef', 'lively', 'organic', 'medium', ['Reef Neon', 'Abyssal Glow', 'Coral Flame', 'Jade Mist']],
  ['hyper_carpet', 'lively', 'geometric', 'light', ['Techno Prism', 'Laser Amber', 'Cyber Mint', 'Royal Violet']],
  ['julia_morph', 'lively', 'organic', 'medium', ['Rainbow Silk', 'Electric Violet', 'Fire Opal', 'Oceanic']],
  ['prism_temple', 'calm', 'geometric', 'heavy', ['Opal Vault', 'Neon Crystal', 'Gilded Quartz', 'Arctic Prism']],
];
const effects = ['hue_wave', 'prism_split', 'kaleido_spin', 'hyperbolic_warp', 'oil_slick', 'spiral_echo'];
const overlays = ['chroma_mandala', 'flower_of_life', 'hypno_spirals', 'beat_halos', 'dreamcatcher', 'floating_prisms'];

for (const [id, mood, character, cost, palettes] of scenes) {
  test(id + ' registers four looks and prepares each on both renderer paths', async () => {
    const entry = sceneById(id);
    assert.ok(Object.isFrozen(entry));
    assert.deepEqual([entry.id, entry.category, entry.mood, entry.hue, entry.character, entry.cost, entry.maxSpeed],
      [id, 'Fractals', mood, 'rainbow', character, cost, 1.5]);
    for (const mode of ['webgl1', 'webgl2']) {
      const renderer = createSceneRenderer({ canvas: { width: 64, height: 36 }, gl: new FakeGL(), mode });
      try {
        const def = renderer.register(await entry.load(), id);
        assert.equal(def.name, id);
        assert.doesNotMatch(def.shader, /\bu_beat\b/);
        assert.match(def.shader, /FRAG_OUT\s*=/);
        // Only enamel reads audio, and its only use of the shift is in pigmentAt.
        const material = def.shader.match(/vec3 enamel\([^}]+\}/)[0];
        const outside = def.shader.replace(material, '').replace('uniform vec4 u_audio;', '');
        assert.doesNotMatch(outside, /\bu_audio\b/);
        for (const name of ['bass', 'mid', 'high']) {
          assert.equal(material.match(new RegExp('\\b' + name + '\\b', 'g')).length, 2);
        }
        assert.equal(material.match(/\bu_audio\b/g).length, 3);
        assert.match(material, /float shift = dot\(vec3\(bass, mid, high\), bandWeights\)/);
        assert.equal(def.shader.match(/\bshift\b/g).length, 2);
        assert.match(def.shader, /vec3 ink = pigmentAt\(phase \+ shift\)/);
        assert.match(def.shader, /float y = srgbToLinear\(vec3\(0\.16 \+ 0\.46 \* clamp\(relief, 0\.0, 1\.0\)\)\)\.r/);
        assert.doesNotMatch(def.shader.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/);
        const plan = sceneDriftPlan(def, { override: entry.drift });
        assert.ok(plan.length, 'drift has an eligible continuous parameter');
        for (const { name } of plan) {
          assert.equal(linkRuleViolation(def, def.params.find((p) => p.name === name)), null);
        }
        assert.equal(entry.links, null, 'scene shader consumes limited bands directly');
        const looks = sceneLooks(def);
        assert.deepEqual(looks.map((look) => look.name), palettes);
        for (const look of looks) {
          const prepared = renderer.prepare(def, look.values);
          const { frag } = prepared.sources;
          assert.doesNotMatch(frag, /\bFRAG_OUT\b/);
          assert.match(frag, mode === 'webgl2' ? /fragColor = vec4\(col/ : /gl_FragColor = vec4\(col/);
          // The renderer injects the transformed UV as a local in main.
          assert.doesNotMatch(frag.slice(0, frag.indexOf('void main()')), /\b_ruv\b/);
          assert.ok(renderer.compileNow(prepared));
        }
      } finally {
        renderer.destroy();
      }
    }
  });
}

for (const id of effects) {
  test(id + ' has bounded ranges, permitted links and both fragment variants', () => {
    const fx = fxCatalog().find((item) => item.id === id);
    assert.ok(fx && fx.label.length <= 20);
    for (const [name, spec] of Object.entries(fx.ranges)) {
      const { min, max } = fx.def.params[name];
      const values = typeof spec === 'number' ? [spec] : Array.isArray(spec) ? spec.slice(0, 2) : spec.strength || spec.pick;
      assert.ok(values.every((n) => n >= min && n <= max), name);
    }
    assert.equal(Object.keys(fx.links).length, 1);
    for (const name of Object.keys(fx.links)) assert.equal(fxLinkViolation(fx, name), null, name);
    for (const mode of ['webgl1', 'webgl2']) {
      const src = fxFragment(fx.def.src, mode);
      assert.match(src, mode === 'webgl2' ? /\bfragColor\s*=/ : /\bgl_FragColor\s*=/);
      if (mode === 'webgl2') assert.doesNotMatch(src, /\b(texture2D|gl_FragColor)\b/);
      const gl = new FakeGL();
      const program = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, fxVertex(mode)], [gl.FRAGMENT_SHADER, src]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        assert.ok(gl.getShaderParameter(shader, gl.COMPILE_STATUS));
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      assert.ok(gl.getProgramParameter(program, gl.LINK_STATUS));
    }
    assert.doesNotMatch(fx.def.src.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/);
    if (id === 'spiral_echo') {
      assert.equal(fx.def.options.history, true);
      assert.match(fx.def.src, /texture2D\(u_prev,/);
    }
  });
}

test('hue_wave rotates pure red and blends at constant linear luminance', () => {
  const src = fxCatalog().find((fx) => fx.id === 'hue_wave').def.src;
  // colourTravel is the CPU reference for this shared GLSL rotation.
  assert.ok(src.includes(LINEAR_COLOUR_GLSL));
  assert.match(src, /return srgbToLinear\(texture2D\(u_tex, uv\)\.rgb\)/);
  assert.match(src, /vec3 rgb = sampleLinear\(v_uv\)/);
  assert.match(src, /vec3 rotated = rotateChroma\(rgb, 2\.9\*u_amount\*sin\(phase\)\)/);
  assert.match(src, /linearToSrgb\(mix\(rgb, rotated, u_mix\)\)/);
  const red = [1, 0, 0];
  const rotated = colourTravel(red, Math.PI / 2);
  assert.ok(rotated[0] < 0.9);
  const decode = (v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  for (const mix of [0.25, 0.5, 1]) {
    const y = rotated.reduce((sum, v, i) => sum + LUMA[i] * ((1 - mix) * red[i] + mix * decode(v)), 0);
    assert.ok(Math.abs(y - 0.2126) < 1e-9);
  }
});

test('spiral_echo retains equal history over four 60 Hz steps at every tested mix', () => {
  const src = fxCatalog().find((fx) => fx.id === 'spiral_echo').def.src;
  assert.match(src, /float k = pow\(clamp\(u_amount \* u_mix, 0\.0, 0\.96\), max\(u_fstep, 0\.001\)\)/);
  assert.match(src, /linearToSrgb\(mix\(rgb, echo, k\)\)/);
  const retention = (amount, mix, step) => Math.min(0.96, Math.max(0, amount * mix)) ** Math.max(step, 0.001);
  for (const mix of [0, 0.1, 0.5, 1]) {
    const one = retention(0.77, mix, 1);
    assert.ok(Math.abs(retention(0.77, mix, 4) - one * one * one * one) < 1e-12);
    assert.ok(Math.abs(retention(0.77, mix, 2) ** 2 - retention(0.77, mix, 4)) < 1e-12);
  }
});

test('calm scenes omit hyperbolic_warp and manual geometry and feedback clashes keep the first pass', () => {
  assert.deepEqual(fxDrawnFor({ fxCalm: true }, ['hyperbolic_warp', 'oil_slick']), ['oil_slick']);
  for (const [a, b] of [
    ['kaleido_spin', 'hyperbolic_warp'], ['kaleido_spin', 'mirror'], ['kaleido_spin', 'droste'],
    ['spiral_echo', 'rgb_echo'], ['spiral_echo', 'trails'],
  ]) {
    assert.deepEqual(fxDrawnFor({}, [a, b]), [a]);
    assert.deepEqual(fxDrawnFor({}, [b, a]), [b]);
  }
});

test('cosmic overlays draw at all detail levels with finite coordinates and zero shadow blur', () => {
  const start = OVERLAY_IDS.indexOf('orbits') + 1;
  assert.deepEqual(OVERLAY_IDS.slice(start, start + overlays.length), overlays);
  for (const id of overlays) {
    assert.equal(OVERLAY_TABLE[id].source, 'ours');
    const pattern = OVERLAY_PATTERNS[id];
    for (const detail of [0.5, 0.75, 1]) {
      const ctx = new Fake2D({});
      const state = pattern.create();
      const record = ctx.record.bind(ctx);
      ctx.record = (name, args) => {
        for (const v of args) if (typeof v === 'number') assert.ok(Number.isFinite(v), id + '.' + name);
        return record(name, args);
      };
      Object.defineProperty(ctx, 'shadowBlur', { set: (value) => assert.equal(value, 0) });
      let time = 0, hits = 0;
      for (const dt of [0, 1/60, 1/30, 1/15, 0.4]) {
        time += dt;
        pattern.draw(ctx, state, {
          w: 427, h: 240, detail, dt, time, hue: 210, values: patternValues(id),
          sources: { bass: 1, mid: 0.4, high: 0.85 },
          trigger: (type) => { assert.equal(id, 'beat_halos'); assert.equal(type, 1); return { count: hits }; },
        });
        hits = 1;
      }
      assert.ok(ctx.count('stroke') > 0, id);
    }
  }
});

test('Beat Halos blooms once per admitted kick, ignores refused hits and expires on real time', () => {
  let time = 0, count = 0, allow = false;
  const gate = createFlashGate({
    reactor: () => ({ getClock: () => time, getTrigger: () => ({ live: true, count }) }),
    charge: () => allow, sources: () => ({}),
  });
  const pattern = OVERLAY_PATTERNS.beat_halos, state = pattern.create(), ctx = new Fake2D({});
  const draw = (dt) => {
    time += dt;
    pattern.draw(ctx, state, {
      w: 320, h: 180, time, dt, hue: 0, detail: 1, values: patternValues('beat_halos'),
      sources: { bass: 1 }, trigger: (sync) => { assert.equal(sync, 1); return gate.getTrigger(sync); },
    });
  };
  draw(0);
  count += 1;
  draw(0.2);
  assert.equal(state.rings.length, 0);
  allow = true;
  count += 1;
  draw(0.3);
  assert.equal(state.rings.length, 1);
  assert.equal(ctx.count('stroke'), 0, 'starts at zero alpha');
  draw(0.3);
  assert.ok(ctx.count('stroke') > 0);
  assert.equal(state.rings.length, 1);
  draw(2);
  assert.equal(state.rings.length, 0);
});
