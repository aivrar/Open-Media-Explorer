import test from 'node:test';
import assert from 'node:assert/strict';
import { getState, initState, normalizeSettings, saveSettings } from '../src/lib/state.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { isWithinLoudnessSchedule, loudnessStatus, manualLoudness, watchLoudness } from '../src/lib/loudness-schedule.js';

const at = (hour, minute = 0, second = 0) => new Date(2026, 3, 5, hour, minute, second);
const tomorrow = (hour) => new Date(2026, 3, 6, hour);
const automatic = normalizeSettings({ loudnessScheduleEnabled: true });

test('local windows include the start, exclude the end and handle midnight', () => {
  for (const [start, end, hours, expected] of [
    ['22:00', '07:00', [21, 22, 0, 6, 7], [false, true, true, true, false]],
    ['09:00', '17:00', [8, 9, 16, 17], [false, true, true, false]],
    ['12:00', '12:00', [0, 12, 23], [false, false, false]],
  ]) assert.deepEqual(hours.map((hour) => isWithinLoudnessSchedule(at(hour), start, end)), expected);
  assert.deepEqual(loudnessStatus(normalizeSettings({}), at(23)), { enabled: false, scheduled: false });
});

test('manual changes survive reload until the next boundary on either side of midnight', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: at(15) });
  for (const [now, enabled, boundary] of [[at(23), false, tomorrow(7)], [at(15), true, at(22)]]) {
    t.mock.timers.setTime(now.getTime());
    const settings = normalizeSettings({ ...automatic, ...manualLoudness(automatic, enabled, now) });
    assert.equal(settings.loudnessOverrideUntil, boundary.getTime());
    assert.deepEqual(loudnessStatus(settings, now), { enabled, scheduled: false });
    const scheduled = boundary.getHours() === 22;
    assert.deepEqual(loudnessStatus(settings, boundary), { enabled: scheduled, scheduled });
    assert.equal(loudnessStatus(settings, tomorrow(22)).scheduled, true);
  }
});

test('restoring or evaluating a future override rejects dates past the next boundary', (t) => {
  const now = at(23);
  t.mock.timers.enable({ apis: ['Date'], now });
  for (const until of [Number.MAX_SAFE_INTEGER, tomorrow(7).getTime() + 1]) {
    const settings = { ...automatic, loudnessEnabled: false, loudnessOverrideUntil: until };
    assert.equal(normalizeSettings(settings).loudnessOverrideUntil, 0);
    assert.deepEqual(loudnessStatus(settings, now), { enabled: true, scheduled: true });
  }
});

test('persisted pagehide stops the watcher and pageshow checks the restored clock immediately', () => {
  const page = new EventTarget();
  let date = at(21);
  const timers = new Set();
  const listeners = new Set();
  const updates = [];
  const dispose = watchLoudness(() => automatic, (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, ({ enabled }) => updates.push(enabled), {
    page, now: () => date, schedule: (fn) => { timers.add(fn); return fn; }, cancel: (fn) => timers.delete(fn),
  });
  page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
  assert.deepEqual([timers.size, listeners.size], [0, 0]);
  date = at(23);
  page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  page.dispatchEvent(new Event('pageshow'));
  assert.deepEqual([timers.size, listeners.size], [1, 1]);
  assert.deepEqual(updates, [false, true]);
  dispose();
  page.dispatchEvent(new Event('pageshow'));
  assert.deepEqual([timers.size, listeners.size], [0, 0]);
});

test('watcher applies settings on boot and on changes, aligns minutes and disposes its subscriptions', () => {
  let date = at(21, 59, 48);
  let settings = automatic;
  let settingsChanged;
  let task;
  const updates = [];
  const dispose = watchLoudness(() => settings, (fn) => {
    settingsChanged = fn;
    return () => { settingsChanged = null; };
  }, (value) => updates.push(value), {
    now: () => date, schedule: (fn, delay) => (task = { fn, delay }), cancel: () => { task = null; },
  });
  assert.equal(task.delay, 12000);
  date = at(22);
  task.fn();
  assert.equal(task.delay, 60000);
  assert.deepEqual(updates.at(-1), { enabled: true, scheduled: true });
  settings = { ...automatic, ...manualLoudness(automatic, false, date) };
  settingsChanged();
  date = at(22, 1);
  task.fn();
  assert.deepEqual(updates, [{ enabled: false, scheduled: false }, { enabled: true, scheduled: true },
    { enabled: false, scheduled: false }]);
  dispose();
  assert.equal(task, null);
  assert.equal(settingsChanged, null);
});

test('validated night settings persist through the profile settings store', async (t) => {
  const before = getState().settings;
  const storage = new Map();
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  t.after(() => { cancelScheduledProfileHandoff(); globalThis.localStorage = oldStorage; getState().settings = before; });
  assert.equal(normalizeSettings({ loudnessScheduleStart: '24:00' }).loudnessScheduleStart, '22:00');
  assert.equal(normalizeSettings({ loudnessScheduleEnd: '7:60' }).loudnessScheduleEnd, '07:00');
  await initState();
  saveSettings({ loudnessEnabled: true, loudnessScheduleEnabled: true, loudnessScheduleStart: '19:30', loudnessScheduleEnd: '05:15' });
  await initState();
  const settings = getState().settings;
  assert.deepEqual([settings.loudnessEnabled, settings.loudnessScheduleEnabled, settings.loudnessScheduleStart,
    settings.loudnessScheduleEnd], [true, true, '19:30', '05:15']);
});
