import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine, dbToGain } from '../src/lib/audio-engine.js';
import { FakeContext, media } from './helpers/audio-engine-context.js';

test('night mode shares a smoothed output across audio, video and bypassed EQ', async () => {
  const context = new FakeContext();
  const engine = new AudioEngine({ contextFactory: () => context });
  engine.setLoudnessEnabled(true);
  await engine.attachElement(media('audio'), { levelledInput: true });
  await engine.attachElement(media('video'));
  const { dry, wet, compressor, delay } = engine.graph.night;
  assert.deepEqual([compressor.threshold.value, compressor.knee.value, compressor.ratio.value,
    compressor.attack.value, compressor.release.value], [-24, 18, 4, 0.008, 0.22]);
  assert.equal(dry.gain.value, 0);
  assert.equal(wet.gain.value, dbToGain(3));
  assert.deepEqual(engine.graph.analyser.outputs, [delay, compressor]);
  assert.equal(delay.delayTime.value, 0.006, 'dry delay matches the compressor look-ahead throughout the fade');
  assert.deepEqual(delay.outputs, [dry]);
  assert.deepEqual(dry.outputs, [context.destination]);
  assert.deepEqual(compressor.outputs, [wet]);
  assert.deepEqual(wet.outputs, [context.destination]);
  engine.setBypassed(true);
  assert.equal(wet.gain.value, dbToGain(3));
  engine.setLoudnessEnabled(false);
  assert.equal(dry.gain.value, 1);
  assert.equal(wet.gain.value, 0);
  assert.equal(wet.gain.events.at(-1)[0], 'target');
  engine.setLoudnessEnabled(true, { immediate: true });
  assert.equal(wet.gain.events.at(-1)[0], 'value');
  await engine.destroy();
});

test('direct fallback suspends loudness processing and routed playback restores the preference', async () => {
  const engine = new AudioEngine({ contextFactory: () => new FakeContext() });
  engine.setLoudnessEnabled(true);
  await engine.attachElement(media('relayed'));
  assert.equal(engine.getStatus().loudnessEffective, true);
  engine.setExternalUnavailable('Direct stream');
  assert.equal(engine.getStatus().loudnessEffective, false);
  assert.equal(engine.getStatus().loudnessAvailable, false);
  assert.equal(engine.loudnessEnabled, true);
  await engine.attachElement(media('next relayed'));
  assert.equal(engine.getStatus().loudnessEffective, true);
  await engine.destroy();
});

test('a context without compressor support still plays through the EQ', async () => {
  const context = new FakeContext();
  context.createDynamicsCompressor = undefined;
  const engine = new AudioEngine({ contextFactory: () => context });
  engine.setLoudnessEnabled(true);
  assert.equal((await engine.attachElement(media('radio'))).processed, true);
  assert.equal(engine.graph.night, undefined);
  assert.equal(engine.loudnessEnabled, true);
  assert.equal(engine.loudnessAvailable, false);
  assert.equal(engine.getStatus().loudnessEffective, false);
  assert.deepEqual(engine.graph.analyser.outputs, [context.destination]);
  assert.deepEqual(engine.graph.shelfResonances.at(-1).outputs, [engine.graph.wet]);
  await engine.destroy();
});
