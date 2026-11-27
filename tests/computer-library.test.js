import test from 'node:test';
import assert from 'node:assert/strict';
import { createComputerLibrary } from '../src/lib/computer-library.js';

const idle = (revision = 0) => ({ scanning: false, phase: 'idle', revision });
const scanning = (revision = 0) => ({ scanning: true, phase: 'reading', revision });
const settle = () => new Promise(setImmediate);

function setup(t, overrides = {}) {
  let time = 0;
  let status = idle();
  let id = 0;
  const timers = new Map();
  const calls = [];
  const deps = {
    loadComputerLibrary: t.mock.fn(async (since) => {
      calls.push('library');
      return since === status.revision ? { revision: since, unchanged: true }
        : { revision: status.revision, items: [{ id: 'song' + status.revision }], folders: [] };
    }),
    computerStatus: t.mock.fn(async () => { calls.push('status'); return status; }),
    startComputerScan: t.mock.fn(async () => { calls.push('start'); return status; }),
    cancelComputerScan: t.mock.fn(async () => { calls.push('cancel'); return status; }),
    now: () => time,
    setTimeout: (fn, delay) => {
      timers.set(++id, { fn, at: time + delay, delay });
      return id;
    },
    clearTimeout: (key) => timers.delete(key),
    ...overrides,
  };
  const store = createComputerLibrary(deps);
  t.after(store.closeComputerLibrary);
  return {
    ...store, timers, calls, deps,
    delay: () => [...timers.values()][0]?.delay,
    status(next) { status = next; },
    async tick() {
      assert.equal(timers.size, 1);
      const [[key, { fn, at }]] = timers;
      timers.delete(key);
      time = at;
      fn();
      await settle();
    },
  };
}

test('first open loads and scans once; later opens read status and only changed revisions', async (t) => {
  const app = setup(t);
  const revisions = [];
  const off = app.subscribeComputerLibrary((state) => revisions.push(state.revision));
  await app.openComputerLibrary();
  assert.deepEqual(app.calls, ['library', 'start']);
  assert.deepEqual(revisions, [0, 0]);
  assert.equal(app.getComputerLibrary().loaded, true);
  const items = app.getComputerLibrary().items;
  off();
  app.closeComputerLibrary();
  await app.openComputerLibrary();
  assert.deepEqual(app.calls, ['library', 'start', 'status']);
  assert.equal(app.getComputerLibrary().items, items);
  assert.deepEqual(revisions, [0, 0]);

  app.closeComputerLibrary();
  app.status(idle(2));
  await app.openComputerLibrary();
  assert.deepEqual(app.calls, ['library', 'start', 'status', 'status', 'library']);
  assert.equal(app.deps.loadComputerLibrary.mock.calls[1].arguments[0], 0);
  assert.equal(app.getComputerLibrary().revision, 2);
  assert.equal(app.timers.size, 0);
});

test('polling checks status every 1.5 s, waits at least 5 s between scan downloads, and checks once on completion', async (t) => {
  const app = setup(t);
  app.status(scanning());
  await app.openComputerLibrary();
  for (let n = 0; n < 4; n++) await app.tick();
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 1, 'unchanged revision after 6 seconds');
  app.status(scanning(1));
  await app.tick();
  assert.equal(app.getComputerLibrary().revision, 1);
  app.status(scanning(2));
  for (let n = 0; n < 3; n++) await app.tick();
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 2, '4.5 seconds since last fetch');
  await app.tick();
  assert.equal(app.getComputerLibrary().revision, 2);
  const items = app.getComputerLibrary().items;
  app.status(idle(2));
  await app.tick();
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 4, 'completion refresh even at the same revision');
  assert.equal(app.getComputerLibrary().items, items, 'unchanged keeps the existing array');
  assert.equal(app.timers.size, 0);
  assert.equal(app.deps.computerStatus.mock.callCount(), 10);
});

test('closing clears scheduled polling and aborts an active request; late answers cannot write after reopen', async (t) => {
  const app = setup(t);
  app.status(scanning(1));
  await app.openComputerLibrary();
  app.closeComputerLibrary();
  assert.equal(app.timers.size, 0);
  const late = Promise.withResolvers();
  app.deps.computerStatus.mock.mockImplementationOnce(() => late.promise);
  app.openComputerLibrary();
  await settle();
  const old = app.deps.computerStatus.mock.calls[0].arguments[0].signal;
  app.closeComputerLibrary();
  assert.equal(old.aborted, true);
  app.status(idle(2));
  await app.openComputerLibrary();
  late.resolve(scanning(99));
  await settle();
  assert.equal(app.getComputerLibrary().status.revision, 2);
  assert.equal(app.timers.size, 0);
  assert.equal(app.deps.startComputerScan.mock.callCount(), 1);
});

test('the first scan starts while the initial download is pending and closing aborts both requests', async (t) => {
  const app = setup(t);
  const late = Promise.withResolvers();
  const scan = Promise.withResolvers();
  app.deps.loadComputerLibrary.mock.mockImplementationOnce(() => late.promise);
  app.deps.startComputerScan.mock.mockImplementationOnce(() => scan.promise);
  const opened = app.openComputerLibrary();
  await settle();
  assert.equal(app.deps.startComputerScan.mock.callCount(), 1);
  app.closeComputerLibrary();
  assert.equal(app.deps.loadComputerLibrary.mock.calls[0].arguments[1].signal.aborted, true);
  assert.equal(app.deps.startComputerScan.mock.calls[0].arguments[0].signal.aborted, true);
  late.resolve({ revision: 10, items: [], folders: [] });
  scan.resolve(scanning(10));
  await opened;
  assert.equal(app.getComputerLibrary().loaded, false);
  assert.equal(app.getComputerLibrary().status, null);
});

test('a failed download still starts the first scan, and Retry can recover both requests', async (t) => {
  const app = setup(t);
  app.deps.loadComputerLibrary.mock.mockImplementationOnce(async () => { throw new Error('Library offline'); });
  app.deps.startComputerScan.mock.mockImplementationOnce(async () => { throw new Error('Scan offline'); });
  await app.openComputerLibrary();
  assert.equal(app.getComputerLibrary().error, 'Library offline');
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 1);
  assert.equal(app.deps.startComputerScan.mock.callCount(), 1);
  assert.equal(app.timers.size, 0);

  app.status(scanning(1));
  await app.retry();
  assert.equal(app.deps.startComputerScan.mock.callCount(), 2);
  assert.equal(app.getComputerLibrary().error, '');
  assert.equal(app.getComputerLibrary().loaded, true);
  assert.equal(app.getComputerLibrary().status.scanning, true);
});

test('status failures back off, clear stale progress, and retry through to the final refresh', async (t) => {
  const app = setup(t);
  app.status(scanning());
  await app.openComputerLibrary();
  assert.equal(app.delay(), 1_500);
  for (const [index, delay] of [1_500, 3_000, 6_000, 12_000, 12_000].entries()) {
    app.deps.computerStatus.mock.mockImplementationOnce(async () => { throw new Error('Status offline'); });
    await app.tick();
    assert.equal(app.delay(), delay);
    const { status, error } = app.getComputerLibrary();
    if (index < 2) {
      assert.equal(status.scanning, true);
      assert.equal(error, 'Status offline');
    } else {
      assert.equal(status, null);
      assert.equal(error, 'Scan status is not available.');
    }
  }

  app.status(scanning());
  await app.retry();
  assert.equal(app.getComputerLibrary().error, '');
  assert.equal(app.delay(), 1_500);
  for (let n = 0; n < 3; n++) {
    app.deps.computerStatus.mock.mockImplementationOnce(async () => { throw new Error('Status offline'); });
    await app.tick();
  }
  assert.equal(app.getComputerLibrary().status, null);
  app.status(idle());
  await app.tick();
  assert.equal(app.getComputerLibrary().status.scanning, false);
  assert.equal(app.getComputerLibrary().error, '');
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 2, 'finish refresh even after status was unknown');
  assert.equal(app.timers.size, 0);
});

test('scan and cancel commands coalesce while in flight; a failed final refresh can be retried', async (t) => {
  const app = setup(t);
  await app.openComputerLibrary();
  const start = Promise.withResolvers();
  app.deps.startComputerScan.mock.mockImplementationOnce(() => start.promise);
  const pending = app.rescan();
  assert.equal(app.rescan(), pending);
  app.status(scanning(1));
  start.resolve(scanning(1));
  await pending;
  assert.equal(app.deps.startComputerScan.mock.callCount(), 2);
  app.status(idle(1));
  app.deps.loadComputerLibrary.mock.mockImplementationOnce(async () => { throw new Error('Could not refresh'); });
  await app.cancel();
  assert.equal(app.deps.cancelComputerScan.mock.callCount(), 1);
  assert.equal(app.timers.size, 0);
  assert.equal(app.getComputerLibrary().error, 'Could not refresh');
  await app.retry();
  assert.equal(app.getComputerLibrary().revision, 1);
  assert.equal(app.getComputerLibrary().error, '');
});

test('status and Cancel remain responsive during a slow library download', async (t) => {
  const app = setup(t);
  app.status(scanning());
  await app.openComputerLibrary();
  const late = Promise.withResolvers();
  app.deps.loadComputerLibrary.mock.mockImplementationOnce(() => late.promise);
  app.status(scanning(1));

  for (let n = 0; n < 4; n++) await app.tick();
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 2);
  assert.equal(app.getComputerLibrary().revision, 0);
  await app.tick();
  assert.equal(app.deps.computerStatus.mock.callCount(), 5);
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 2);

  app.status(idle(2));
  const cancelled = app.cancel();
  await settle();
  assert.equal(app.deps.cancelComputerScan.mock.callCount(), 1);
  assert.equal(app.getComputerLibrary().status.scanning, false);
  assert.equal(app.timers.size, 0);
  late.resolve({ revision: 1, items: [], folders: [] });
  await cancelled;
  assert.equal(app.deps.loadComputerLibrary.mock.callCount(), 3, 'a final fetch follows the in-flight download');
  assert.equal(app.getComputerLibrary().revision, 2);
});

test('commands that acknowledge without a status trigger a status read', async (t) => {
  const app = setup(t);
  app.status(scanning());
  app.deps.startComputerScan.mock.mockImplementationOnce(async () => ({ ok: true }));
  await app.openComputerLibrary();
  assert.equal(app.deps.computerStatus.mock.callCount(), 1);
  assert.equal(app.timers.size, 1);
});
