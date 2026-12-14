import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneRenderer } from '../src/visualizer/scene-renderer.js';
import { createSceneSwitcher } from '../src/visualizer/scene-switcher.js';
import { shaderSources } from '../src/visualizer/shader-pack-runner.js';
import { shaderScenes } from '../src/visualizer/scenes.js';
import { FakeGL, settle } from './helpers/visualizer-fakes.js';

const study = '#version 300 es\nprecision highp float;\nuniform vec2 uResolution;\n'
  + 'uniform float uTime,uOpen;\nuniform int uLightMode,uCamMode,uView,uLight,uDebug;\n'
  + 'out vec4 color;\nvoid main(){color = vec4(gl_FragCoord.xy / uResolution, uOpen, 1.);}';
const toy = '#version 300 es\nprecision highp float;\nuniform vec3 iResolution;\n'
  + 'uniform float iTime,iTimeDelta,iFrameRate;\nuniform int iFrame;\nuniform vec4 iMouse,iDate;\n'
  + 'out vec4 color;\nvoid main(){color = vec4(gl_FragCoord.xy / iResolution.xy, iTime, 1.);}';
const frame = (time, extra = {}) => ({
  time, dt: 0.05, audio: {}, beat: {}, drift: { bars: time, musicBars: time, scale: 1 }, ...extra,
});

function setup(mode = 'webgl2') {
  const gl = new FakeGL();
  const controls = {};
  const canvas = { width: 800, height: 450 };
  const draw = gl.drawArrays.bind(gl);
  gl.TRIANGLES = 4;
  gl.drawArrays = (...args) => { gl.lastDraw = args; draw(...args); };
  const renderer = createSceneRenderer({
    canvas, gl, mode, shaderControls: controls,
    viewMotion: { step: () => ({ mouse: [0.6, 0.4], zoomMul: 1, rotation: 0 }) },
  });
  function use(shaderPack) {
    renderer.useSceneNow(renderer.register({ shaderPack }, 'shader_test'));
  }
  return { renderer, gl, controls, use, value: (name) => gl.uniforms.get(name)?.[0] };
}

test('study uses the FX target, limited audio, bar transport and one integrated surge', () => {
  const { gl, renderer, controls, use, value } = setup();
  use(study);
  assert.match(gl.sources[0].source, /gl_VertexID/);
  assert.match(gl.sources[1].source, /uniform highp vec3 omeView/);
  const target = {};
  renderer.draw(frame(1), target);
  const quiet = value('uOpen');
  assert.equal(gl.boundFramebuffer, target);
  assert.deepEqual(gl.lastDraw, [4, 0, 3]);
  assert.deepEqual(gl.uniforms.get('uResolution'), [800, 450]);
  const hit = frame(1.1, {
    speed: 2, sources: { thump: 1, swell: 1, bassSwell: 1 }, audio: { bass: 1, level: 1 }, beat: { kick: 1 },
  });
  renderer.draw(hit);
  assert.equal(value('uTime'), 1.1, 'loop already advanced 0.05 * 2');
  const pulse = value('uOpen');
  assert.ok(pulse > quiet && pulse <= 1 && quiet >= 0.08);
  renderer.draw(hit);
  assert.equal(value('uOpen'), pulse);
  assert.equal(value('iTime'), undefined);
  renderer.draw(frame(2));
  assert.equal(value('uLightMode'), 1);
  assert.equal(value('uCamMode'), 0);
  controls.charge = () => false;
  renderer.draw(frame(3, { phraseCrossed: true }));
  assert.equal(value('uLight'), 1);
  controls.charge = () => true;
  renderer.draw(frame(4, { phraseCrossed: true }));
  assert.equal(value('uCamMode'), 1);
  assert.equal(value('uView'), 1);
  assert.equal(value('uLightMode'), 2);
  assert.equal(value('uDebug'), 0);
  controls.moodLock = 'calm';
  renderer.draw(frame(4.1));
  assert.equal(value('uLightMode'), 3);
  renderer.destroy();
});

test('swell, level, bass, kick and thump each contribute to smooth aperture motion', () => {
  const { use, renderer, value } = setup();
  function sample(extra) {
    use(study);
    renderer.draw(frame(1, extra));
    return value('uOpen');
  }
  const base = sample({});
  for (const input of [{ sources: { swell: 1 } }, { audio: { bass: 1 } }, { audio: { level: 1 } }, { beat: { kick: 1 } }]) {
    assert.ok(sample(input) > base);
  }
  assert.ok(sample({ beat: { kick: 1 }, sources: { thump: 1 } }) > sample({ beat: { kick: 1 } }));
  renderer.destroy();
});

test('Shadertoy drift, beat accents, frame clock and date freeze on hold and stillness', () => {
  const { gl, renderer, controls, use, value } = setup();
  use(toy);
  renderer.draw(frame(2));
  assert.deepEqual(gl.uniforms.get('iResolution'), [800, 450, 1]);
  assert.deepEqual(gl.uniforms.get('iMouse'), [480, 180, 0, 0]);
  assert.equal(value('iFrame'), 0);
  assert.equal(value('uOpen'), undefined);
  renderer.draw(frame(2.125, { beat: { kick: 1, snare: 1 } }));
  assert.equal(value('iFrameRate'), 8);
  assert.equal(value('iTimeDelta'), 0.125);
  assert.equal(value('iFrame'), 1);
  assert.ok(value('iMouse') > 480);
  assert.ok(value('iDate') >= 2025);
  controls.held = true;
  renderer.draw(frame(3));
  controls.held = false;
  renderer.draw(frame(4, { still: true }));
  renderer.draw(frame(5, { reducedMotion: true }));
  assert.equal(value('iTime'), 2.125);
  assert.equal(value('iTimeDelta'), 0);
  assert.equal(value('iFrame'), 1);
  renderer.draw(frame(6));
  renderer.draw(frame(6.125));
  assert.equal(value('iTime'), 2.25);
  renderer.destroy();
});

test('WebGL1 refuses before allocation, bad programs leave the current picture intact', (t) => {
  const old = setup('webgl');
  assert.throws(() => old.use(toy), /WebGL 2/);
  assert.equal(old.gl.programs.size, 0);
  old.renderer.destroy();
  t.mock.method(console, 'error', () => {});
  const { gl, renderer, use } = setup();
  use(study);
  const previous = renderer.program;
  gl.failCompile = true;
  assert.throws(() => use(toy), /compiled/);
  assert.equal(renderer.program, previous);
  assert.equal(gl.shaders.size, 0);
  assert.equal(gl.programs.size, 1);
  gl.failCompile = false;
  use(toy);
  assert.ok(!gl.programs.has(previous));
  renderer.destroy();
  assert.equal(gl.programs.size, 0);
  assert.equal(gl.buffers.size, 0);
});

test('coordinate injection respects comments, extension shaders and explicit coordinate declarations', () => {
  const comments = '/*\n#version 100\n*/\n#version 300 es\n';
  const useCoords = 'void main(){ vec2 p = gl_FragCoord.xy; }';
  assert.match(shaderSources(comments + useCoords).frag, /\*\/\n#version 300 es\nuniform highp vec3 omeView;/);
  for (const header of ['#extension GL_EXT_clip_cull_distance : enable\n', 'in vec4 gl_FragCoord;\n']) {
    const source = '#version 300 es\n' + header + useCoords;
    assert.equal(shaderSources(source).frag, source);
  }
});

test('uniform reflection avoids invalid writes and supplies a shared neutral sampler for FX draws', () => {
  const { gl, renderer, use, value } = setup();
  const custom = study.replace('vec2 uResolution', 'vec3 uResolution').replace('float uTime,uOpen', 'float uTime;\nuniform int uOpen')
    .replace('out vec4 color;', 'uniform sampler2D channel;\nuniform vec4 uDebugMode;\nout vec4 color;');
  use(custom);
  renderer.draw(frame(1), {});
  assert.deepEqual(gl.uniforms.get('uResolution'), [800, 450, 1]);
  assert.equal(value('uOpen'), 0);
  assert.equal(value('channel'), 0);
  assert.equal(gl.textures.size, 1);
  assert.equal(gl.boundTextures.get(gl.TEXTURE0), null);
  assert.throws(() => use(custom.replace('sampler2D', 'samplerCube')), /compiled/);
  assert.equal(gl.programs.size, 1);
  use(custom);
  renderer.draw(frame(2), {});
  assert.equal(gl.textures.size, 1);
  renderer.destroy();
  assert.equal(gl.textures.size, 0);
});

test('rapid scene requests, abandoned preloads and teardown abort source fetches', async () => {
  const { renderer, gl } = setup();
  const calls = [];
  const scenes = shaderScenes(['a', 'b'].map((key) => ({
    id: 'shader_' + key, title: key, packTitle: 'My Shaders', url: '/api/v1/shaders/files/' + key + '.glsl',
  })), (url, opts) => new Promise((resolve) => calls.push({ url, opts, resolve })));
  const switcher = createSceneSwitcher({ renderer, scenes });
  switcher.request('shader_a');
  switcher.request('shader_b');
  assert.equal(calls[0].opts.signal.aborted, true);
  assert.equal(calls[1].opts.responseType, 'text');
  calls[0].resolve(study);
  switcher.preload('shader_a');
  switcher.dropStage();
  assert.equal(calls[2].opts.signal.aborted, true);
  switcher.destroy();
  assert.equal(calls[1].opts.signal.aborted, true);
  calls[1].resolve(toy);
  await settle(() => switcher.stats.abandoned === 2);
  assert.equal(gl.programs.size, 0);
  renderer.destroy();
});
