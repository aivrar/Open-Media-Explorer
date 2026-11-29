import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { wheelSteps } from '../src/modes/tuner.js';
import { createDialSettle, DIAL_SETTLE_MS } from '../src/modes/tuner-dial.js';

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('the wheel scrolls the list and turns the dial only over its rim', async () => {
  const tuner = await read('src/modes/tuner.js');
  const list = await read('src/modes/tuner-station-list.js');
  assert.match(tuner, /wrap\.addEventListener\('wheel', onWheel, \{ passive: false \}\);/);
  assert.match(list, /list\.addEventListener\('scroll'/);
  assert.doesNotMatch(list, /addEventListener\('wheel'/);
  const onWheel = tuner.match(/function onWheel\(e\) \{[\s\S]*?\n {2}\}/)[0];
  assert.match(onWheel, /if \(e\.ctrlKey\) return;\s+e\.preventDefault\(\);/);
  assert.match(onWheel, /settleDial\(\);\s+scheduleTune\(\{ scroll: false \}\);/);
  assert.match(tuner, /const dialSettle = createDialSettle\(tuneCurrent, \{ onSchedule: markTuningStop \}\);/);
  assert.match(tuner, /function scheduleTune\(options\) \{[^}]*dialSettle\.schedule\(options\);/);
  assert.match(tuner, /else ui\.stationList\?\.select\(activeStationIndex\(\)\);/);
  assert.match(tuner, /tune\(index, \{ pointer = false \} = \{\}\) \{[\s\S]*?applyRotation\(\{ pointer \}\);\s+scheduleTune\(\{ pointer \}\);/);
});

test('a burst requests only its last stop after 250 ms of rest', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requested = [];
  const tune = createDialSettle(stop => requested.push(stop));
  assert.equal(DIAL_SETTLE_MS, 250);
  for (const spacing of [30, 60]) {
    for (let stop = 0; stop < 20; stop++) {
      tune.schedule(stop);
      if (stop < 19) t.mock.timers.tick(spacing);
    }
    t.mock.timers.tick(DIAL_SETTLE_MS - 1);
    assert.deepEqual(requested, []);
    t.mock.timers.tick(1);
    assert.deepEqual(requested.splice(0), [19]);
  }
  tune.schedule(20);
  t.mock.timers.tick(DIAL_SETTLE_MS);
  assert.deepEqual(requested, [20]);
  tune.schedule(21);
  tune.cancel();
  t.mock.timers.tick(DIAL_SETTLE_MS);
  assert.deepEqual(requested, [20]);
});

test('a sideways wheel or touchpad swipe moves through the stations too', () => {
  const pool = { px: 0 };
  // Right is the next station, left the one before, as down and up are.
  assert.equal(wheelSteps(pool, { deltaX: 100, deltaY: 0, deltaMode: 0 }), 1);
  assert.equal(wheelSteps(pool, { deltaX: -100, deltaY: 0, deltaMode: 0 }), -1);
  assert.equal(wheelSteps(pool, { deltaX: -200 }), -2);
  // A swipe that is mostly sideways counts only its sideways part.
  assert.equal(wheelSteps(pool, { deltaX: 100, deltaY: 30, deltaMode: 0 }), 1);
  assert.equal(pool.px, 0);
  // A mostly vertical wheel ignores a little sideways drift.
  assert.equal(wheelSteps(pool, { deltaX: -20, deltaY: 100, deltaMode: 0 }), 1);
  // Small swipes add up like small touchpad scrolls.
  const steps = [40, 40, 40].map((deltaX) => wheelSteps(pool, { deltaX, deltaY: 5, deltaMode: 0 }));
  assert.deepEqual(steps, [0, 0, 1]);
  assert.equal(pool.px, 20);
  // Line-based tilt wheels.
  assert.equal(wheelSteps({ px: 0 }, { deltaX: 3, deltaY: 0, deltaMode: 1 }), 0);
  assert.equal(wheelSteps({ px: 0 }, { deltaX: 4, deltaY: 0, deltaMode: 1 }), 1);
});

test('five single detents in each direction visit every station, including 19 at the wrap', () => {
  for (const delta of [100, 120]) {
    const pool = { px: 0 };
    let index = 18;
    const seen = [-1, -1, -1, -1, -1, 1, 1, 1, 1, 1, 1].map(direction => {
      const steps = wheelSteps(pool, { deltaY: direction * delta });
      index = (19 + index + steps) % 19;
      return index + 1;
    });
    assert.deepEqual(seen, [18, 17, 16, 15, 14, 15, 16, 17, 18, 19, 1]);
  }
});
