import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import loadPostFx from '../src/visualizer/vendor/psychedelia/engine/post-fx-library.js';
import loadPalettes from '../src/visualizer/vendor/psychedelia/engine/palettes.js';
import { OWN_FX_DEFS } from '../src/visualizer/own-fx.js';
import { OWN_FX_EXTRA_DEFS } from '../src/visualizer/own-fx-extra.js';
import {
  FX_LIVELY, FX_SIGNED_DEADZONE, FX_SIGNED_RATES, FX_TABLE, fxCatalog, fxClash, fxDrawnFor,
} from '../src/visualizer/fx-catalog.js';
import { FX_STEPPED_TIME_IDS, fxPassTime } from '../src/visualizer/fx-clock.js';
import {
  createFxShuffle, fxLinkViolation, fxRuleDef, fxSignedValue,
} from '../src/visualizer/fx-shuffle.js';
import { createFxChain, fxFragment, fxVertex } from '../src/visualizer/fx-chain.js';
import { linkRuleViolation } from '../src/visualizer/reactor.js';
import { FX_TRIP_PROFILES } from '../src/visualizer/fx-trip-profiles.js';
import { fxTripParams, fxTripViolation } from '../src/visualizer/fx-trip.js';
import { SAFE_ATAN_GLSL } from '../src/visualizer/shader-math.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { FakeGL } from './helpers/visualizer-fakes.js';
import { checkAngle } from './helpers/visualizer-angle.js';

/* Effects Phase 5: two native passes that are flash-safe by construction
   (own-fx-extra.js): Chroma Ghost (a spectral feedback trail) and Tempo
   Ripple (refraction rings on the tempo clock). Both write every pixel at
   the live frame's luminance. Static checks, the fake chain, and (on
   Windows) a real compile and luminance measurement on ANGLE D3D11. */

const { PsyPalettes } = loadPalettes({});
const { PostFxLibrary } = loadPostFx({ PsyPalettes });
const CATALOG = fxCatalog(PostFxLibrary, PsyPalettes);
const byId = new Map(CATALOG.map((fx) => [fx.id, fx]));
const NEW = ['chroma_ghost', 'tempo_ripple'];
const defOf = (id) => OWN_FX_DEFS.find((def) => def.name === id);
/** The pass's own GLSL (its main and helpers), without comments. */
const ownGlsl = (id) => {
  const src = defOf(id).src.replace(/\/\/[^\n]*/g, '');
  return src.slice(src.indexOf(id === 'chroma_ghost' ? 'vec3 ghostTap(' : 'void main()'));
};

/* ---------------- Registration ---------------- */

test('phase 5: both passes are in OWN_FX_EXTRA_DEFS, OWN_FX_DEFS (last), FX_TABLE and the catalog of 59', () => {
  assert.ok(Object.isFrozen(OWN_FX_EXTRA_DEFS));
  assert.deepEqual(OWN_FX_EXTRA_DEFS.map((def) => def.name), NEW);
  assert.deepEqual(OWN_FX_DEFS.slice(-2).map((def) => def.name), NEW);
  assert.equal(OWN_FX_DEFS.length, 20);
  assert.equal(CATALOG.length, 59);
  for (const id of NEW) {
    assert.ok(Object.hasOwn(FX_TABLE, id), id);
    assert.ok(byId.has(id), id);
  }
  assert.deepEqual([byId.get('chroma_ghost').label, byId.get('chroma_ghost').category], ['Chroma Ghost', 'Feedback']);
  assert.deepEqual([byId.get('tempo_ripple').label, byId.get('tempo_ripple').category], ['Tempo Ripple', 'Distort']);
  // American spelling in every label shown.
  for (const def of OWN_FX_EXTRA_DEFS) {
    for (const param of Object.values(def.params)) assert.doesNotMatch(param.label, /colour|centre/i, `${def.name} ${param.label}`);
  }
});

test('phase 5: the rows match their kin (Spiral Echo, Liquid Glass) and every range lies inside its param', () => {
  const ghost = FX_TABLE.chroma_ghost;
  const echo = FX_TABLE.spiral_echo;
  assert.equal(ghost.role, 'echo');
  assert.equal(ghost.cost, echo.cost);
  assert.deepEqual(ghost.groups, echo.groups);
  assert.equal(defOf('chroma_ghost').options.history, true);
  const ripple = FX_TABLE.tempo_ripple;
  assert.equal(ripple.role, 'warp');
  assert.equal(ripple.cost, 'light');
  assert.deepEqual(ripple.groups, ['geometry']);
  assert.ok(!defOf('tempo_ripple').options.history);
  for (const id of NEW) {
    const fx = byId.get(id);
    assert.equal(fx.ranges.mix, 1, `${id}: full mix`);
    for (const [name, spec] of Object.entries(fx.ranges)) {
      const p = fx.def.params[name];
      assert.ok(p, `${id}.${name}`);
      const values = typeof spec === 'number' ? [spec] : (Array.isArray(spec) ? spec.slice(0, 2) : spec.strength);
      for (const value of values) assert.ok(value >= p.min && value <= p.max, `${id}.${name} ${value}`);
      assert.ok(p.default >= p.min && p.default <= p.max, `${id}.${name} default`);
    }
  }
  // Clashes: no second set of rings, no spiral smeared through the ghost;
  // the feedback group keeps it apart from the other trails.
  assert.ok(fxClash('tempo_ripple', 'shockwave'));
  assert.ok(fxClash('chroma_ghost', 'spiral_current'));
  for (const other of ['spiral_echo', 'trails', 'rgb_echo']) {
    assert.ok(FX_TABLE[other].groups.includes('feedback'), other);
  }
  assert.ok(FX_LIVELY.has('tempo_ripple'), 'unmeasured warp: kept off calm scenes');
  assert.deepEqual(fxDrawnFor({ fxCalm: true }, ['tempo_ripple']), []);
  assert.deepEqual(fxDrawnFor({ fxCalm: true }, ['chroma_ghost']), ['chroma_ghost']);
});

test('phase 5: Chroma Ghost drift and hue turn are signed rates, never drawn near zero', () => {
  for (const name of ['drift', 'shift']) {
    const spec = FX_TABLE.chroma_ghost.ranges[name];
    assert.equal(spec[2], 'signed', name);
    assert.ok(spec[0] < 0 && spec[1] > 0, name);
    assert.ok(FX_SIGNED_RATES.includes(`chroma_ghost.${name}`), name);
    for (let step = 0; step < 100; step += 1) {
      const value = fxSignedValue(spec[0], spec[1], step / 100);
      assert.ok(Math.abs(value) >= spec[1] * FX_SIGNED_DEADZONE - 1e-12, `${name} ${value}`);
    }
  }
  assert.ok(!FX_SIGNED_RATES.some((key) => key.startsWith('tempo_ripple.')));
});

/* ---------------- Links, clock and trip ---------------- */

test('phase 5: links pass the link rule; Chroma Ghost has none; Tempo Ripple is no trigger and runs on the tempo clock', () => {
  const ruled = (id, name) => {
    const rule = fxRuleDef(byId.get(id));
    return linkRuleViolation(rule, rule.params.find((p) => p.name === name));
  };
  assert.deepEqual(byId.get('chroma_ghost').links, {});
  assert.equal(ruled('chroma_ghost', 'drift'), 'a rate');
  const ripple = byId.get('tempo_ripple');
  assert.deepEqual(ripple.links, { spread: 'size' });
  assert.equal(fxLinkViolation(ripple, 'spread'), null);
  assert.equal(ruled('tempo_ripple', 'spread'), null);
  assert.equal(ruled('tempo_ripple', 'rings'), null, 'rings is not multiplied by the clock');
  assert.notEqual(ruled('tempo_ripple', 'depth'), null, 'depth is a JUMP_PARAM name');
  // Not a trigger: no sync or interval, never stepped time.
  assert.ok(!('sync' in ripple.def.params) && !('interval' in ripple.def.params));
  assert.ok(!('sync' in byId.get('chroma_ghost').def.params));
  for (const id of NEW) assert.ok(!FX_STEPPED_TIME_IDS.has(id), id);
  assert.equal(fxPassTime('tempo_ripple', 10, 14.5), 14.5, 'the tempo clock, not the loop time');
  assert.match(ripple.def.src, /\bu_time\b/);
});

test('phase 5: trip profiles keep the Phase 4 rules', () => {
  assert.ok(!Object.hasOwn(FX_TRIP_PROFILES, 'chroma_ghost'), 'nothing eligible');
  for (const name of ['decay', 'drift', 'shift', 'mix']) assert.notEqual(fxTripViolation('chroma_ghost', name), null, name);
  assert.deepEqual(fxTripParams('tempo_ripple'), ['rings']);
  assert.equal(fxTripViolation('tempo_ripple', 'rings'), null);
  assert.notEqual(fxTripViolation('tempo_ripple', 'spread'), null, 'linked');
  assert.notEqual(fxTripViolation('tempo_ripple', 'depth'), null, 'Strength range, JUMP_PARAM');
  assert.notEqual(fxTripViolation('tempo_ripple', 'mix'), null);
});

/* ---------------- The shaders ---------------- */

test('phase 5: GLSL ES 1.00 for WebGL 1 and 2: no forbidden functions, operators or names', () => {
  const moduleText = readFileSync(new URL('../src/visualizer/own-fx-extra.js', import.meta.url), 'latin1');
  const glsl = [...moduleText.matchAll(/`([^`]*)`/g)].map((match) => match[1]).join('\n').replace(/\/\/[^\n]*/g, '');
  assert.ok(glsl.includes('void main()'));
  for (const def of OWN_FX_EXTRA_DEFS) {
    const src = def.src.replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(src, /\b(fwidth|dFdx|dFdy|round|roundEven|trunc|tanh|sinh|cosh|asinh|acosh|atanh|inverse|transpose|texelFetch|textureSize|determinant)\s*\(/, def.name);
    assert.doesNotMatch(src.replace(SAFE_ATAN_GLSL, ''), /\batan\s*\(/, `${def.name}: atan only through safeAtan`);
    assert.doesNotMatch(src, /\b(texture|fragColor|sample|smooth|flat|in|out)\b(?!\s*\()/, `${def.name}: reserved names`);
    assert.doesNotMatch(src, /\b(uint|uvec\d|switch|case)\b/, def.name);
    assert.doesNotMatch(src, /\bfloat\s*\[|\bvec\d\s*\[|\[\s*\]/, `${def.name}: no arrays`);
    for (const loop of src.matchAll(/\bfor\s*\(([^)]*)\)/g)) assert.match(loop[1], /^int (\w+) = -?\d+; \1 <=? \d+; \1\+\+$/, def.name);
  }
  assert.doesNotMatch(glsl, /%|&|\||\^|<<|>>|~/, 'no integer operators');
  assert.doesNotMatch(glsl, /\bfor\s*\(|\bwhile\b/, 'no loops at all');
  // Every division is guarded: by a max(), or by grow (pow of 0.97..1.03).
  for (const division of glsl.matchAll(/\/\s*([^\s;,)]+)/g)) {
    assert.match(division[1], /^(max\(|grow\b)/, `guarded: /${division[1]}`);
  }
});

test('phase 5: Chroma Ghost samples drifted history scaled by u_fstep and pins it to the live luminance', () => {
  const src = ownGlsl('chroma_ghost');
  assert.match(src, /texture2D\(u_prev, texPoint\(at\)\)/);
  assert.match(src, /pow\(1\.0 \+ u_drift\*spread, u_fstep\)/, 'drift per frame, framerate independent');
  assert.match(src, /rotateBy\(0\.35\*u_drift\*u_fstep\)/, 'curl per frame');
  assert.match(src, /rotateChroma\(ghost, 6\.283185\*u_shift\*u_fstep\)/);
  assert.match(src, /float y = dot\(rgb, w\);/);
  assert.match(src, /vec3 rgb = sampleLinear\(v_uv\);/, 'luminance from the live frame');
  assert.match(src, /ghost = atLuminance\(ghost, y\);\s+float k = pow\(clamp\(u_decay\*u_mix, 0\.0, 0\.94\), max\(u_fstep, 0\.001\)\);/);
  assert.match(src, /gl_FragColor = vec4\(linearToSrgb\(mix\(rgb, ghost, k\)\), 1\.0\);/);
  // The drift base stays positive at every value of the control.
  const { min, max } = defOf('chroma_ghost').params.drift;
  for (const value of [min, max]) for (const spread of [0.65, 1, 1.35]) assert.ok(1 + value * spread > 0.95, `${value} x ${spread}`);
  assert.ok(defOf('chroma_ghost').params.decay.max * 1 <= 0.94, 'persistence under the clamp');
});

test('phase 5: Tempo Ripple guards its centre and pins its pigment to the live luminance', () => {
  const src = ownGlsl('tempo_ripple');
  assert.match(src, /vec2 outward = p \/ max\(r, 0\.0001\);/);
  assert.match(src, /smoothstep\(0\.0, 0\.14, r\)/, 'no displacement at the centre');
  assert.match(src, /float phase = 6\.283185\*r\*u_rings - 1\.7\*u_time;/, 'smooth travel on u_time');
  assert.match(src, /bend = outward\*\(u_depth\*sin\(phase\)\*envelope\)/, 'bounded by Ripple depth');
  assert.match(src, /gl_FragColor = compositePigment\(base, refractedInk\(base, prism\), 0\.9\);/);
  assert.equal(src.match(/sampleLinear(?:Bilinear)?\(/g).length, 4, '1 bilinear tap (4 reads) + 3: light');
});

function chainOf(mode) {
  const gl = new FakeGL();
  const chain = createFxChain({ gl, mode });
  const shuffle = createFxShuffle({ catalog: CATALOG, random: seededRandom(5) });
  const built = shuffle.build(NEW, 'normal').fx;
  assert.deepEqual(built.map((item) => item.id).sort(), [...NEW].sort());
  chain.setPasses(built.map((item) => ({ ...item, fx: byId.get(item.id) })));
  return { gl, chain };
}

for (const mode of ['webgl1', 'webgl2']) {
  test(`phase 5: both passes build, link and draw in the fake chain on ${mode}`, () => {
    const { gl, chain } = chainOf(mode);
    let t = 0;
    for (let frame = 0; frame < 6; frame += 1) {
      t += 1 / 30;
      chain.begin(64, 36);
      chain.finish({ time: t, dt: 1 / 30, live: true, still: false, sources: {}, beat: { clock: 0 } });
    }
    for (const id of NEW) {
      const frag = fxFragment(defOf(id).src, mode);
      assert.ok(gl.sources.some((row) => row.source === frag), `${id} compiled on ${mode}`);
      if (mode === 'webgl2') {
        assert.ok(frag.startsWith('#version 300 es'));
        assert.doesNotMatch(frag, /\btexture2D\b|\bgl_FragColor\b/);
      }
    }
    assert.ok(gl.sources.some((row) => row.source === fxVertex(mode)));
    assert.ok(gl.uniforms.has('u_fstep'), 'the history pass gets its frame step');
    assert.ok(gl.uniforms.has('u_rings') && gl.uniforms.has('u_decay'));
    assert.equal(chain.passes.find((pass) => pass.id === 'chroma_ghost').hist.targets.length, 2);
  });
}

test('Chroma Ghost samples distinct targets across fresh frames, redraws, and resets', () => {
  const { gl, chain } = chainOf('webgl2');
  const draws = [];
  const attachments = new Map();
  gl.framebufferTexture2D = (_target, _attachment, _type, texture) => attachments.set(gl.boundFramebuffer, texture);
  gl.drawArrays = () => {
    const input = gl.boundTextures.get(gl.TEXTURE0);
    const previous = gl.boundTextures.get(gl.TEXTURE1);
    const output = attachments.get(gl.boundFramebuffer);
    if (output) {
      assert.notEqual(output, input);
      assert.notEqual(output, previous);
    }
    draws.push({ input, previous, output });
  };
  function frame(time, w = 64, still = false) {
    draws.length = 0;
    assert.ok(chain.begin(w, 36));
    assert.equal(chain.finish({ time, dt: 1 / 30, still }), true);
    const [warp, ghost, blit] = draws;
    assert.equal(warp.output, ghost.input);
    if (ghost.output) {
      assert.equal(blit.output, undefined);
      assert.equal(blit.input, ghost.output);
    } else assert.equal(blit, undefined);
    return ghost;
  }
  const preview = frame(0, 64, true);
  assert.equal(preview.previous, preview.input);
  assert.equal(chain.stats.historySteps, 0);
  assert.equal(chain.passes.find((pass) => pass.id === 'chroma_ghost').hist, null);
  const first = frame(1);
  assert.equal(first.previous, first.input);
  const second = frame(2);
  assert.equal(second.previous, first.output);
  assert.notEqual(second.output, first.output);
  const repeat = frame(2);
  assert.equal(repeat.previous, second.previous);
  assert.equal(repeat.output, undefined, 'a redraw writes to the screen, leaving history intact');
  assert.equal(chain.stats.historySteps, 2);
  chain.resetHistory();
  const reset = frame(3);
  assert.equal(reset.previous, reset.input);
  const resized = frame(4, 72);
  assert.equal(resized.previous, resized.input);
});

test('a ready smooth pass draws while the Chroma Ghost blit is linking', () => {
  const gl = new FakeGL({ parallel: true });
  const chain = createFxChain({ gl, mode: 'webgl2' });
  const shuffle = createFxShuffle({ catalog: CATALOG, random: seededRandom(5) });
  const built = shuffle.build(NEW, 'normal').fx;
  chain.setPasses(built.map((item) => ({ ...item, fx: byId.get(item.id) })));
  for (const program of gl.programs) program.done = program.fragment !== fxFragment(
    'uniform sampler2D u_tex;\nvoid main() { gl_FragColor = texture2D(u_tex, v_uv); }', 'webgl2');
  assert.ok(chain.begin(64, 36));
  assert.deepEqual(chain.drawnIds, ['tempo_ripple']);
  assert.equal(chain.finish({ time: 1, dt: 1 / 30 }), true);
  gl.finishCompiles();
  chain.poll();
  assert.deepEqual(chain.drawnIds, ['tempo_ripple', 'chroma_ghost']);
});

/* ---------------- On the graphics card ---------------- */

test('ANGLE D3D11 compiles both passes on WebGL1 and WebGL2 and they never change luminance', {
  skip: process.platform !== 'win32' && 'requires Windows D3D11',
}, async (t) => {
  const cases = [];
  for (const mode of ['webgl1', 'webgl2']) {
    for (const id of NEW) {
      const def = defOf(id);
      // u_fstep 1 (a 60 fps frame); u_prev reads the same texture here.
      const controls = (bound) => ({ ...Object.fromEntries(Object.entries(def.params).map(([key, p]) => [key, p[bound]])), fstep: 1 });
      cases.push({ mode, id, vert: fxVertex(mode), frag: fxFragment(def.src, mode),
        values: controls('default'), minimum: controls('min'), maximum: controls('max') });
    }
  }
  const report = checkAngle(cases, t, { helper: './visualizer-wave4-angle.py', timeout: 240000 });
  if (!report) return;
  const rows = report.split(/\r?\n/).filter((line) => line.startsWith('RESULT ')).map((line) => JSON.parse(line.slice(7)));
  assert.deepEqual(rows.map((row) => `${row.mode}/${row.id}`), cases.map((row) => `${row.mode}/${row.id}`));
  for (const row of rows) {
    assert.ok(row.metrics.linearDelta < 0.005, `${row.mode}/${row.id} linear luminance delta ${row.metrics.linearDelta}`);
    assert.ok(row.metrics.displayStep < 0.045, `${row.mode}/${row.id} displayed step ${row.metrics.displayStep}`);
  }
  t.diagnostic(rows.map((row) => `${row.mode}/${row.id} ${row.metrics.linearDelta.toFixed(6)}`).join(', '));
});

/* ---------------- Hygiene ---------------- */

test('phase 5: the new and touched files are ASCII with CRLF line ends', () => {
  for (const name of [
    'src/visualizer/own-fx-extra.js', 'src/visualizer/own-fx-parts.js', 'src/visualizer/own-fx.js',
    'src/visualizer/fx-catalog.js', 'src/visualizer/fx-trip-profiles.js', 'tests/visualizer-fx-phase5.test.js',
    'tests/helpers/visualizer-compile-check.py', 'tests/helpers/visualizer-compile-check-page.js',
  ]) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'latin1');
    assert.ok(!/[^\x00-\x7f]/.test(text), `${name}: ASCII only`);
    assert.ok(!/[^\r]\n/.test(text), `${name}: CRLF`);
  }
});

test('phase 5: the big files stay under their ceilings', () => {
  const lines = (name) => (readFileSync(new URL(`../${name}`, import.meta.url), 'latin1').match(/\n/g) || []).length;
  assert.ok(lines('src/visualizer/index.js') < 3270);
  assert.ok(lines('src/visualizer/fx-chain.js') < 901);
  assert.ok(lines('src/visualizer/overlay-layer.js') < 960);
});
