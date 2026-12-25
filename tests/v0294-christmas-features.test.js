import test from 'node:test';
import assert from 'node:assert/strict';

import { moveBookmarkByStep, reorderBookmarkList, reorderBrowserBookmarks } from '../src/lib/browser-client.js';
import {
  createComputerMediaLock, hasComputerMediaLock, isComputerMediaLocked, lockComputerMediaNow,
  markComputerMediaUnlocked, normalizeComputerMediaLock, resetComputerMediaLockSessionForTests,
  unlockComputerMedia, validateComputerLockSecret, verifyComputerMediaLock,
} from '../src/lib/computer-lock.js';
import { resetPowerClientForTests, syncKeepMonitorAwake, turnOffMonitorNow } from '../src/lib/power-client.js';
import { normalizeSettings } from '../src/lib/state.js';

test('browser pin reorder helpers move items before/after targets and step left/right cleanly', async () => {
  const list = [
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
    { id: 'c', title: 'C' },
  ];
  assert.deepEqual(reorderBookmarkList(list, 'c', 'a', { after: false }).map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(reorderBookmarkList(list, 'a', 'c', { after: true }).map((x) => x.id), ['b', 'c', 'a']);
  assert.equal(reorderBookmarkList(list, 'a', 'b', { after: false }), null, 'no-op move returns null');
  assert.equal(reorderBookmarkList(list, 'a', 'a'), null);

  assert.equal(moveBookmarkByStep(list, 'a', -1), null);
  assert.equal(moveBookmarkByStep(list, 'c', 1), null);
  const movedRight = moveBookmarkByStep(list, 'a', 1);
  assert.equal(movedRight.index, 1);
  assert.deepEqual(movedRight.list.map((x) => x.id), ['b', 'a', 'c']);
  const movedLeft = moveBookmarkByStep(list, 'c', -1);
  assert.equal(movedLeft.index, 1);
  assert.deepEqual(movedLeft.list.map((x) => x.id), ['a', 'c', 'b']);

  const calls = [];
  const res = await reorderBrowserBookmarks(['c', 'a', 'b'], async (path, opts) => {
    calls.push([path, opts]);
    return { bookmarks: [{ id: 'c' }, { id: 'a' }, { id: 'b' }] };
  });
  assert.deepEqual(calls, [['/api/v1/browser/bookmarks/reorder', { method: 'POST', body: { ids: ['c', 'a', 'b'] } }]]);
  assert.deepEqual(res.map((x) => x.id), ['c', 'a', 'b']);
});

test('computer media lock hashes secrets with PBKDF2-SHA256, never stores plaintext, and gates session state', async () => {
  resetComputerMediaLockSessionForTests();
  assert.notEqual(validateComputerLockSecret('123'), '');
  assert.equal(validateComputerLockSecret('1234'), '');
  assert.notEqual(validateComputerLockSecret('a'.repeat(65)), '');

  const lock = await createComputerMediaLock('2468');
  assert.equal(lock.v, 1);
  assert.match(lock.salt, /^[0-9a-f]{32}$/);
  assert.match(lock.hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(lock).includes('2468'), 'plaintext PIN is never stored');

  assert.equal(await verifyComputerMediaLock('2468', lock), true);
  assert.equal(await verifyComputerMediaLock('0000', lock), false);

  const settings = normalizeSettings({ computerMediaLock: lock });
  assert.equal(hasComputerMediaLock(settings), true);
  assert.equal(isComputerMediaLocked(settings), true);

  assert.equal(await unlockComputerMedia('wrong', settings), false);
  assert.equal(isComputerMediaLocked(settings), true);

  assert.equal(await unlockComputerMedia('2468', settings), true);
  assert.equal(isComputerMediaLocked(settings), false);

  lockComputerMediaNow();
  assert.equal(isComputerMediaLocked(settings), true);

  markComputerMediaUnlocked(lock);
  assert.equal(isComputerMediaLocked(settings), false);

  // Malformed values are rejected cleanly by normalizeComputerMediaLock.
  for (const bad of [null, {}, { v: 2, salt: lock.salt, hash: lock.hash }, { v: 1, salt: 'short', hash: lock.hash }]) {
    assert.equal(normalizeComputerMediaLock(bad), null);
  }
  resetComputerMediaLockSessionForTests();
});

test('power client deduplicates keep_awake calls and sends monitor_off, and settings normalize defaults', async () => {
  resetPowerClientForTests();
  const calls = [];
  const req = async (path, opts) => {
    calls.push([path, opts.body]);
    return { ok: true };
  };
  await syncKeepMonitorAwake(true, req);
  await syncKeepMonitorAwake(true, req);
  await syncKeepMonitorAwake(false, req);
  await turnOffMonitorNow(req);
  assert.deepEqual(calls, [
    ['/api/v1/system/power', { action: 'keep_awake', active: true }],
    ['/api/v1/system/power', { action: 'keep_awake', active: false }],
    ['/api/v1/system/power', { action: 'monitor_off' }],
  ]);

  const defaults = normalizeSettings({});
  assert.equal(defaults.keepMonitorAwake, true);
  assert.equal(defaults.sleepTimerTurnOffMonitor, false);
  assert.equal(defaults.computerMediaLock, null);

  const custom = normalizeSettings({ keepMonitorAwake: false, sleepTimerTurnOffMonitor: true });
  assert.equal(custom.keepMonitorAwake, false);
  assert.equal(custom.sleepTimerTurnOffMonitor, true);
});
