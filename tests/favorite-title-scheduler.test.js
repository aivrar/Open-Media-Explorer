import test from 'node:test';
import assert from 'node:assert/strict';
import { createFavoriteTitleScheduler } from '../src/modes/library/favorite-title-scheduler.js';

const MINUTE = 60_000;
const URL = 'https://station.example/live';
const targets = (...ids) => new Map(ids.map((id) => [id, URL]));
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup() {
  let time = 0;
  let handle = 0;
  const timers = new Map();
  const calls = [];
  const scheduler = createFavoriteTitleScheduler({
    now: () => time,
    setTimer: (fn, delay) => {
      timers.set(++handle, { fn, due: time + delay });
      return handle;
    },
    clearTimer: (id) => timers.delete(id),
    request: (id, url, signal) => new Promise((resolve, reject) => {
      calls.push({ id, url, signal, resolve, reject });
    }),
  });
  function advance(ms) {
    time += ms;
    for (const [id, timer] of timers) {
      if (timer.due > time) continue;
      timers.delete(id);
      timer.fn();
    }
  }
  return { scheduler, calls, advance, timers, ids: () => calls.map(({ id }) => id) };
}

test('favorite titles start with visible cards and run at most four at once', async () => {
  const { scheduler, calls, ids } = setup();
  scheduler.setVisible(targets('in-view'));
  assert.deepEqual(ids(), []);
  scheduler.setActive(true);
  scheduler.setVisible(targets('in-view', 'second', 'third', 'fourth', 'fifth'));
  assert.deepEqual(ids(), ['in-view', 'second', 'third', 'fourth']);
  scheduler.setVisible(targets('fourth', 'fifth', 'just-scrolled-in'));
  assert.deepEqual(calls.map(({ signal }) => signal.aborted), [false, false, false, false]);
  calls[1].resolve({ title: 'Second song' });
  await flush();
  assert.deepEqual(ids(), ['in-view', 'second', 'third', 'fourth', 'fifth']);
  assert.equal(scheduler.titleFor('second', URL), 'Second song', 'a read survives its card scrolling away');
  calls[2].resolve({ title: 'Third song' });
  await flush();
  assert.equal(ids().at(-1), 'just-scrolled-in');
  calls[4].resolve({ title: 'Fifth song' });
  calls[5].resolve({ title: 'Scrolled-in song' });
  await flush();
  assert.equal(scheduler.titleFor('fifth', URL), 'Fifth song');
  assert.equal(scheduler.titleFor('just-scrolled-in', URL), 'Scrolled-in song');
  scheduler.setActive(false);
  await flush();
});

test('favorite titles refresh after three minutes and failures and silence wait ten', async () => {
  const { scheduler, calls, ids, advance } = setup();
  scheduler.setActive(true);
  scheduler.setVisible(targets('ok', 'silent', 'failed'));
  calls[0].resolve({ title: 'The song' });
  calls[1].resolve({ title: null });
  calls[2].reject(new Error('Network failure'));
  await flush();
  assert.equal(scheduler.titleFor('ok', URL), 'The song');
  assert.equal(scheduler.titleFor('silent', URL), '');
  assert.equal(scheduler.titleFor('failed', URL), '');
  advance(3 * MINUTE - 1);
  assert.equal(calls.length, 3);
  advance(1);
  assert.deepEqual(ids(), ['ok', 'silent', 'failed', 'ok']);
  assert.equal(scheduler.titleFor('ok', URL), 'The song', 'retained while a refresh is pending');
  calls[3].resolve({ title: 'Different song' });
  await flush();
  assert.equal(scheduler.titleFor('ok', URL), 'Different song');
  scheduler.setVisible(targets('silent', 'failed'));
  advance(7 * MINUTE - 1);
  assert.equal(calls.length, 4);
  advance(1);
  assert.deepEqual(ids(), ['ok', 'silent', 'failed', 'ok', 'silent', 'failed']);
  calls[4].resolve({ title: 'A title after silence' });
  calls[5].resolve({ title: 'A title after failure' });
  await flush();
  assert.equal(scheduler.titleFor('silent', URL), 'A title after silence');
  assert.equal(scheduler.titleFor('failed', URL), 'A title after failure');
  scheduler.setActive(false);
});

test('a timed-out refresh frees the slot, and the title clears after three consecutive misses', async () => {
  const { scheduler, calls, advance, ids } = setup();
  scheduler.setActive(true);
  scheduler.setVisible(targets('first'));
  calls[0].resolve({ title: 'Remembered song' });
  await flush();
  advance(3 * MINUTE);
  scheduler.setVisible(targets('first', 'second', 'third', 'fourth', 'fifth'));
  assert.deepEqual(ids(), ['first', 'first', 'second', 'third', 'fourth']);
  assert.equal(scheduler.titleFor('first', URL), 'Remembered song');
  advance(15_000);
  await flush();
  assert.equal(calls[1].signal.aborted, true);
  assert.equal(ids().at(-1), 'fifth', 'a hung request cannot block the round');
  calls[1].resolve({ title: 'Late reply' });
  await flush();
  assert.equal(scheduler.titleFor('first', URL), 'Remembered song');

  calls.at(-1).resolve({ title: 'Fifth song' });
  await flush();
  scheduler.setVisible(targets('first'));
  advance(10 * MINUTE);
  calls.at(-1).reject(new Error('Network failure'));
  await flush();
  assert.equal(scheduler.titleFor('first', URL), 'Remembered song');
  advance(10 * MINUTE);
  calls.at(-1).resolve({ title: 'Remembered song' });
  await flush();

  advance(3 * MINUTE);
  for (let miss = 1; miss <= 3; miss++) {
    calls.at(-1).resolve({ title: null });
    await flush();
    assert.equal(scheduler.titleFor('first', URL), miss < 3 ? 'Remembered song' : '');
    advance(10 * MINUTE);
  }
  calls.at(-1).resolve({ title: 'Recovered song' });
  await flush();
  assert.equal(scheduler.titleFor('first', URL), 'Recovered song');
  scheduler.setActive(false);
});

test('stopping favorite titles aborts requests, clears timers, and ignores late results', async () => {
  const { scheduler, calls, ids, advance, timers } = setup();
  scheduler.setActive(true);
  scheduler.setVisible(targets('active', 'cached'));
  calls[1].resolve({ title: 'Cached song' });
  await flush();
  assert.equal(timers.size, 2);
  scheduler.setActive(false);
  assert.equal(calls[0].signal.aborted, true);
  await flush();
  assert.equal(timers.size, 0);
  assert.equal(scheduler.titleFor('cached', URL), 'Cached song');
  calls[0].resolve({ title: 'Late result' });
  await flush();
  assert.equal(scheduler.titleFor('active', URL), '');
  scheduler.setVisible(targets('active', 'cached', 'new'));
  advance(20 * MINUTE);
  assert.deepEqual(ids(), ['active', 'cached']);
  scheduler.setActive(true);
  assert.deepEqual(ids(), ['active', 'cached', 'active', 'new', 'cached']);
  assert.equal(scheduler.titleFor('cached', URL), 'Cached song');
  scheduler.setActive(false);
  await flush();
});

test('a station leaving playback keeps its song and resumes normal peeks', async () => {
  const { scheduler, calls, advance, ids } = setup();
  scheduler.setActive(true);
  scheduler.rememberPlayback('station', URL, 'From playback');
  scheduler.setVisible(targets('station'));
  advance(3 * MINUTE - 1);
  assert.deepEqual(ids(), []);
  assert.equal(scheduler.titleFor('station', URL), 'From playback');
  advance(1);
  assert.deepEqual(ids(), ['station']);
  assert.equal(scheduler.titleFor('station', URL), 'From playback');
  calls[0].resolve({ title: 'From the next peek' });
  await flush();
  assert.equal(scheduler.titleFor('station', URL), 'From the next peek');
  scheduler.setActive(false);
});

test('an address edit drops the cached title and aborts a peek for the previous address', async () => {
  const { scheduler, calls } = setup();
  scheduler.setActive(true);
  scheduler.setVisible(targets('station'));
  calls[0].resolve({ title: 'First song' });
  await flush();
  assert.equal(scheduler.titleFor('station', URL), 'First song');

  const second = 'https://station.example/second';
  scheduler.setVisible(new Map([['station', second]]));
  assert.equal(scheduler.titleFor('station', URL), '');
  assert.equal(calls[1].url, second);

  scheduler.setVisible(targets('station'));
  assert.equal(calls[1].signal.aborted, true);
  calls[1].resolve({ title: 'Wrong song' });
  await flush();
  assert.equal(calls[2].url, URL);
  assert.equal(scheduler.titleFor('station', URL), '');
  calls[2].resolve({ title: 'New song' });
  await flush();
  assert.equal(scheduler.titleFor('station', URL), 'New song');
  scheduler.setActive(false);
});
