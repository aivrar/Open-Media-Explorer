import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FakeElement } from './helpers/fake-dom.js';
import { bindUpdateCheck, UPDATE_CHECK_FAILED } from '../src/lib/settings.js';

function createTimerHarness() {
  let nextId = 1;
  const active = new Map();
  return {
    active,
    setTimer(fn, ms) {
      const id = nextId++;
      active.set(id, { fn, ms });
      return id;
    },
    clearTimer(id) {
      active.delete(id);
    },
    flushNext() {
      const first = active.entries().next();
      if (first.done) return false;
      const [id, entry] = first.value;
      active.delete(id);
      entry.fn();
      return true;
    },
  };
}

function makeUpdateDom() {
  const button = new FakeElement('check', 'button');
  button.textContent = 'Check for updates';
  const status = new FakeElement('status', 'span');
  const link = new FakeElement('link', 'a');
  link.hidden = true;
  const installButton = new FakeElement('setting-update-install', 'button');
  installButton.hidden = true;
  const cancelButton = new FakeElement('setting-update-cancel', 'button');
  cancelButton.textContent = 'Cancel';
  cancelButton.hidden = true;
  const progress = new FakeElement('setting-update-progress', 'progress');
  progress.hidden = true;
  return { button, status, link, installButton, cancelButton, progress };
}

test('bindUpdateCheck shows up-to-date, newer release with safe URL, error, and cancels on close', async () => {
  const button = new FakeElement('check', 'button');
  button.textContent = 'Check for updates';
  const status = new FakeElement('status', 'span');
  const link = new FakeElement('link', 'a');
  link.hidden = true;

  let mode = 'uptodate';
  let aborted = false;
  let pendingResolve;
  const ctl = bindUpdateCheck({
    button,
    status,
    link,
    check: ({ signal }) => {
      if (mode === 'uptodate') {
        return Promise.resolve({ current_version: '0.1.20', latest_version: '0.1.20', update_available: false });
      }
      if (mode === 'newer') {
        return Promise.resolve({
          current_version: '0.1.20',
          latest_version: '0.1.21',
          update_available: true,
          release_url: 'https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.21',
        });
      }
      if (mode === 'error') return Promise.reject(new Error('network'));
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => { aborted = true; });
        pendingResolve = resolve;
      });
    },
  });

  await ctl.run();
  assert.equal(status.textContent, 'You are up to date (v0.1.20).');
  assert.equal(link.hidden, true);
  assert.equal(button.disabled, false);

  mode = 'newer';
  await ctl.run();
  assert.equal(status.textContent, 'Update available: v0.1.21 (you have v0.1.20).');
  assert.equal(link.hidden, false);
  assert.equal(link.href, 'https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.1.21');

  mode = 'error';
  await ctl.run();
  assert.equal(status.textContent, UPDATE_CHECK_FAILED);
  assert.equal(link.hidden, true);

  mode = 'hang';
  const inflight = ctl.run();
  assert.equal(button.disabled, true);
  ctl.cancel();
  assert.equal(aborted, true);
  pendingResolve?.({});
  await inflight;
});

test('bindUpdateCheck shows Update button only when can_self_update is true and completes download -> verify -> apply', async () => {
  const dom = makeUpdateDom();
  const timers = createTimerHarness();
  let canSelfUpdate = false;
  let applyCalls = 0;
  const statusQueue = [
    {
      running: true,
      phase: 'downloading',
      version: '0.2.23',
      downloaded_bytes: Math.round(4.2 * 1024 * 1024),
      total_bytes: Math.round(16.0 * 1024 * 1024),
    },
    {
      running: true,
      phase: 'verifying',
      version: '0.2.23',
      downloaded_bytes: Math.round(16.0 * 1024 * 1024),
      total_bytes: Math.round(16.0 * 1024 * 1024),
    },
    {
      running: false,
      phase: 'ready',
      ready: true,
      version: '0.2.23',
    },
  ];

  const ctl = bindUpdateCheck({
    ...dom,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    check: async () => ({
      current_version: '0.2.22',
      latest_version: '0.2.23',
      update_available: true,
      can_self_update: canSelfUpdate,
      update_disabled_reason: canSelfUpdate ? null : 'The application folder is read-only.',
      release_url: 'https://github.com/aivrar/Open-Media-Explorer/releases/tag/v0.2.23',
    }),
    startDownload: async () => statusQueue.shift(),
    getStatus: async () => statusQueue.shift(),
    applyUpdate: async () => {
      applyCalls += 1;
      return { running: false, phase: 'applying', version: '0.2.23' };
    },
  });

  // When can_self_update is false, install button stays hidden.
  await ctl.run();
  assert.equal(dom.installButton.hidden, true);
  assert.equal(dom.link.hidden, false);
  assert.match(dom.status.textContent, /read-only/);

  // When can_self_update is true, primary button offers 1-click update.
  canSelfUpdate = true;
  await ctl.run();
  assert.equal(dom.installButton.hidden, false);
  assert.equal(dom.installButton.textContent, 'Update to v0.2.23');

  // Start download -> downloading progress -> verifying -> ready.
  await ctl.download();
  assert.equal(dom.progress.hidden, false);
  assert.equal(dom.cancelButton.hidden, false);
  assert.equal(dom.status.textContent, 'Downloading v0.2.23 (4.2 / 16.0 MB)...');
  assert.equal(timers.active.size, 1);

  timers.flushNext();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(dom.status.textContent, 'Verifying SHA-256 checksum...');
  assert.equal(timers.active.size, 1);

  timers.flushNext();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(timers.active.size, 0);
  assert.equal(dom.cancelButton.hidden, true);
  assert.equal(dom.progress.hidden, true);
  assert.equal(
    dom.status.textContent,
    'v0.2.23 is verified and ready. Your favorites and data folder stay untouched.',
  );
  assert.equal(dom.installButton.hidden, false);
  assert.equal(dom.installButton.textContent, 'Restart & install v0.2.23');

  // Clicking Restart & install calls /api/v1/updates/apply and disables controls.
  dom.installButton.dispatchEvent(new Event('click'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(applyCalls, 1);
  assert.equal(dom.button.disabled, true);
  assert.equal(dom.installButton.disabled, true);
  assert.equal(dom.status.textContent, 'Restarting to install v0.2.23...');
});

test('bindUpdateCheck supports cancel flow, refresh on reopen, and destroy with zero leaked timers', async () => {
  const dom = makeUpdateDom();
  const timers = createTimerHarness();
  let cancelCalls = 0;

  const ctl = bindUpdateCheck({
    ...dom,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    check: async () => ({
      current_version: '0.2.22',
      latest_version: '0.2.23',
      update_available: true,
      can_self_update: true,
    }),
    startDownload: async () => ({
      running: true,
      phase: 'downloading',
      version: '0.2.23',
      downloaded_bytes: 1024 * 1024,
      total_bytes: 10 * 1024 * 1024,
    }),
    getStatus: async () => ({
      running: true,
      phase: 'downloading',
      version: '0.2.23',
      downloaded_bytes: 2 * 1024 * 1024,
      total_bytes: 10 * 1024 * 1024,
    }),
    cancelDownload: async () => {
      cancelCalls += 1;
      return { running: false, phase: 'cancelled', message: 'Update download cancelled.' };
    },
  });

  await ctl.run();
  await ctl.download();
  assert.equal(timers.active.size, 1);

  await ctl.cancelDownload();
  assert.equal(cancelCalls, 1);
  assert.equal(timers.active.size, 0);
  assert.equal(dom.cancelButton.hidden, true);
  assert.equal(dom.progress.hidden, true);
  assert.equal(dom.status.textContent, 'Update download cancelled.');
  assert.equal(dom.installButton.hidden, false);
  assert.equal(dom.installButton.textContent, 'Update to v0.2.23');

  // Reopen Settings while an update is already downloading -> refresh attaches progress and destroy clears timer.
  await ctl.refresh();
  assert.equal(dom.status.textContent, 'Downloading v0.2.23 (2.0 / 10.0 MB)...');
  assert.equal(timers.active.size, 1);

  ctl.destroy();
  assert.equal(timers.active.size, 0);
});

test('bindUpdateCheck.apply awaits flushProfile before applyUpdate and continues if flushProfile fails', async () => {
  const dom = makeUpdateDom();
  const order = [];
  let releaseFlush;
  const flushDone = new Promise((resolve) => {
    releaseFlush = resolve;
  });

  const ctl = bindUpdateCheck({
    ...dom,
    check: async () => ({
      current_version: '0.2.25',
      latest_version: '0.2.26',
      update_available: true,
      can_self_update: true,
    }),
    flushProfile: () => {
      order.push('flush-start');
      return flushDone.then(() => {
        order.push('flush-end');
      });
    },
    applyUpdate: async () => {
      order.push('apply');
      return { running: false, phase: 'applying', version: '0.2.26' };
    },
  });

  const applyPromise = ctl.apply();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, ['flush-start'], 'applyUpdate must wait until flushProfile settles');

  releaseFlush();
  await applyPromise;
  assert.deepEqual(order, ['flush-start', 'flush-end', 'apply']);

  // Non-fatal: a rejected flushProfile must never block applying the update.
  const domReject = makeUpdateDom();
  const rejectOrder = [];
  const ctlReject = bindUpdateCheck({
    ...domReject,
    flushProfile: async () => {
      rejectOrder.push('flush-reject');
      throw new Error('offline');
    },
    applyUpdate: async () => {
      rejectOrder.push('apply-after-reject');
      return { running: false, phase: 'applying', version: '0.2.26' };
    },
  });

  await ctlReject.apply();
  assert.deepEqual(rejectOrder, ['flush-reject', 'apply-after-reject']);
});

test('Settings modal markup includes self-update controls and destroy cleanup', async () => {
  const settings = await readFile(new URL('../src/lib/settings.js', import.meta.url), 'utf8');
  assert.match(settings, /id="setting-update-install"[^>]*hidden/);
  assert.match(settings, /id="setting-update-cancel"[^>]*hidden>Cancel<\/button>/);
  assert.match(settings, /<progress id="setting-update-progress"[^>]*hidden><\/progress>/);
  assert.match(settings, /flushProfile:\s*flushProfileHandoff/);
  assert.match(settings, /updateCheck\.refresh\(\)/);
  assert.match(settings, /updateCheck\.destroy\(\)/);
});
