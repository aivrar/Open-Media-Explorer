import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaDom } from './helpers/fake-dom.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { setMode } from '../src/lib/state.js';
import { buildShell } from '../src/modes/library/shell.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';

async function startup(t, { idle = true } = {}) {
  const { doc, win } = createMediaDom(t);
  const globals = {
    window: win, document: doc, IntersectionObserver: class { observe() {} disconnect() {} },
    requestIdleCallback: idle ? t.mock.fn(() => 42) : undefined,
    cancelIdleCallback: t.mock.fn(),
  };
  const before = Object.fromEntries(Object.keys(globals).map(key => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  t.after(() => Object.assign(globalThis, before));
  const { deferComputerLibrary } = await import('../src/main.js');
  const ensure = t.mock.method(computerLibrary, 'ensureComputerLibrary', () => {});
  deferComputerLibrary();
  assert.equal(ensure.mock.callCount(), 0);
  return { ensure, run: globals.requestIdleCallback?.mock.calls[0].arguments[0], cancel: globals.cancelIdleCallback };
}

test('the shared snapshot waits for idle and loads only once', async t => {
  const { ensure, run } = await startup(t);
  run();
  run();
  assert.equal(ensure.mock.callCount(), 1);
});

test('switching to a local surface leaves the snapshot to its own session', async t => {
  const { ensure, run, cancel } = await startup(t);
  setMode('movies');
  assert.deepEqual(cancel.mock.calls[0].arguments, [42]);
  run();
  assert.equal(ensure.mock.callCount(), 0);
});

for (const action of ['search', 'favorites']) {
  test(`Library ${action} takes over the idle load immediately`, async t => {
    const { ensure, run, cancel } = await startup(t);
    document.createDocumentFragment = () => document.createElement('fragment');
    view.activeSource = 'all';
    buildShell();
    if (action === 'search') {
      ui.searchInput.value = 'album';
      ui.searchInput.dispatchEvent(new Event('input'));
      view.searchDebounced.cancel();
    } else selectSource('favorites');
    assert.equal(ensure.mock.callCount(), 1);
    assert.deepEqual(cancel.mock.calls[0].arguments, [42]);
    run();
    assert.equal(ensure.mock.callCount(), 1);
  });
}

test('the timer fallback runs after paint and is cancelled on navigation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ensure } = await startup(t, { idle: false });
  t.mock.timers.tick(250);
  assert.equal(ensure.mock.callCount(), 1);
  const { deferComputerLibrary } = await import('../src/main.js');
  deferComputerLibrary();
  setMode('computer');
  t.mock.timers.tick(250);
  assert.equal(ensure.mock.callCount(), 1);
});
