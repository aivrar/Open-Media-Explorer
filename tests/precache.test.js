import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { FakeElement } from './helpers/fake-dom.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import {
  cancelComputerPrecache,
  getComputerPrecacheStatus,
  startComputerPrecache,
} from '../src/lib/computer-client.js';
import {
  PRECACHE_CACHE_DISABLED_NOTE,
  bindLibraryPrecache,
  formatPrecacheStatus,
} from '../src/lib/settings.js';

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

function makePrecacheDom() {
  const startButton = new FakeElement('precache-start', 'button');
  startButton.textContent = 'Prepare library';
  const cancelButton = new FakeElement('precache-cancel', 'button');
  cancelButton.textContent = 'Cancel';
  cancelButton.hidden = true;
  const progress = new FakeElement('precache-progress', 'progress');
  progress.hidden = true;
  const statusEl = new FakeElement('precache-status', 'span');
  return { startButton, cancelButton, progress, statusEl };
}

test('computer-client precache wrappers call authenticated GET/POST routes', async () => {
  resetControlSession();
  const calls = [];
  const responses = [
    { token: 'precache-tok' },
    { running: false, phase: 'idle' },
    { running: true, phase: 'scanning' },
    { running: false, phase: 'cancelled' },
  ];
  const options = {
    fetchImpl: async (path, req) => {
      calls.push([path, req]);
      return Response.json({ ok: true, data: responses.shift() });
    },
  };

  assert.deepEqual(await getComputerPrecacheStatus(options), { running: false, phase: 'idle' });
  assert.deepEqual(await startComputerPrecache(options), { running: true, phase: 'scanning' });
  assert.deepEqual(await cancelComputerPrecache(options), { running: false, phase: 'cancelled' });

  assert.deepEqual(calls.map(([p, r]) => [p, r.method]), [
    ['/api/v1/session', 'GET'],
    ['/api/v1/computer/precache/status', 'GET'],
    ['/api/v1/computer/precache/start', 'POST'],
    ['/api/v1/computer/precache/cancel', 'POST'],
  ]);
  for (const [, req] of calls.slice(1)) {
    assert.equal(req.headers['X-WorldMedia-Token'], 'precache-tok');
  }
  assert.equal(calls[1][1].body, undefined);
  assert.deepEqual(JSON.parse(calls[2][1].body), {});
  assert.deepEqual(JSON.parse(calls[3][1].body), {});
});

test('Settings modal markup includes Prepare library row, progress bar, Cancel button, and destroy cleanup', async () => {
  const settings = await readFile(new URL('../src/lib/settings.js', import.meta.url), 'utf8');
  assert.match(settings, /Prepare library \(one-touch setup\)/);
  assert.match(settings, /data-act="precache-start"[^>]*>Prepare library<\/button>/);
  assert.match(settings, /data-act="precache-cancel"[^>]*hidden>Cancel<\/button>/);
  assert.match(settings, /<progress data-precache-progress/);
  assert.match(settings, /data-precache-status[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(settings, /precacheControl\.destroy\(\);/);
});

test('formatPrecacheStatus renders clear text for every phase', () => {
  assert.equal(formatPrecacheStatus({ phase: 'scanning' }), 'Scanning local folders...');
  assert.equal(
    formatPrecacheStatus({ phase: 'artwork', art_done: 142, art_total: 1200 }),
    'Caching artwork (142 / 1,200)...',
  );
  assert.equal(
    formatPrecacheStatus({ phase: 'waveforms', waveforms_done: 310, waveforms_total: 4500 }),
    'Building waveforms (310 / 4,500)...',
  );
  assert.equal(
    formatPrecacheStatus({
      phase: 'done',
      art_total: 1200,
      waveforms_total: 4500,
      art_cached: 142,
      waveforms_cached: 310,
      art_skipped: 500,
      waveforms_skipped: 558,
    }),
    'Ready -- cached 142 thumbnails and 310 waveforms (1,058 already cached).',
  );
  assert.equal(
    formatPrecacheStatus({ phase: 'done', art_total: 0, waveforms_total: 0, message: 'No saved local folders to prepare.' }),
    'No saved local folders to prepare.',
  );
  assert.equal(
    formatPrecacheStatus({ phase: 'cancelled' }),
    'Library preparation cancelled.',
  );
  assert.equal(
    formatPrecacheStatus({ phase: 'error', error: 'Disk full' }),
    'Disk full',
  );
});

test('bindLibraryPrecache installs missing FFmpeg, runs precache, polls live progress, and stops timers on done', async () => {
  const dom = makePrecacheDom();
  const timers = createTimerHarness();
  const ffmpegStates = [
    { state: 'missing' },
    { state: 'installing', progress: 0.45 },
    { state: 'ready', source: 'portable' },
  ];
  const precachePolls = [
    { running: true, phase: 'artwork', done: 10, total: 20, art_done: 10, art_total: 12, waveforms_done: 0, waveforms_total: 8 },
    { running: true, phase: 'waveforms', done: 16, total: 20, art_done: 12, art_total: 12, waveforms_done: 4, waveforms_total: 8 },
    {
      running: false,
      phase: 'done',
      done: 20,
      total: 20,
      art_done: 12,
      art_total: 12,
      art_cached: 8,
      art_skipped: 4,
      waveforms_done: 8,
      waveforms_total: 8,
      waveforms_cached: 6,
      waveforms_skipped: 2,
    },
  ];
  let installDest = null;
  let precacheStarted = 0;
  let finishedPayload = null;
  const syncedToolStates = [];

  const ctl = bindLibraryPrecache({
    ...dom,
    getDestination: () => 'LocalAppData',
    getFfmpegStatus: async () => ffmpegStates.shift(),
    startFfmpegInstall: async (dest) => {
      installDest = dest;
      return { state: 'installing', progress: 0.2 };
    },
    startPrecache: async () => {
      precacheStarted += 1;
      return { running: true, phase: 'scanning', done: 0, total: 0 };
    },
    getPrecacheStatus: async () => precachePolls.shift(),
    onFfmpegStatus: (st) => syncedToolStates.push(st.state),
    onFinished: (st) => { finishedPayload = st; },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  const runPromise = ctl.start();
  // First delay is waiting during FFmpeg install (20%).
  await new Promise((r) => setImmediate(r));
  assert.equal(installDest, 'LocalAppData');
  assert.equal(dom.startButton.disabled, true);
  assert.equal(dom.cancelButton.hidden, false);
  assert.equal(dom.progress.hidden, false);
  assert.equal(dom.statusEl.textContent, 'Installing FFmpeg (20%)...');

  // Advance FFmpeg poll -> 45%.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Installing FFmpeg (45%)...');

  // Advance FFmpeg poll -> ready -> starts precache!
  assert.equal(timers.flushNext(), true);
  await runPromise;
  assert.equal(precacheStarted, 1);
  assert.equal(dom.statusEl.textContent, 'Scanning local folders...');
  assert.equal(timers.active.size, 1);

  // Poll 1 -> artwork.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Caching artwork (10 / 12)...');
  assert.equal(dom.progress.max, 20);
  assert.equal(dom.progress.value, 10);

  // Poll 2 -> waveforms.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Building waveforms (4 / 8)...');
  assert.equal(dom.progress.value, 16);

  // Poll 3 -> done.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Ready -- cached 8 thumbnails and 6 waveforms (6 already cached).');
  assert.equal(dom.startButton.disabled, false);
  assert.equal(dom.cancelButton.hidden, true);
  assert.equal(dom.progress.hidden, true);
  assert.equal(timers.active.size, 0, 'all polling timers cleared on completion');
  assert.equal(finishedPayload?.phase, 'done');
  assert.deepEqual(syncedToolStates, ['missing', 'installing', 'installing', 'ready']);
});

test('bindLibraryPrecache surfaces FFmpeg install failure without starting precache', async () => {
  const dom = makePrecacheDom();
  const timers = createTimerHarness();
  let precacheCalls = 0;

  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => ({ state: 'missing' }),
    startFfmpegInstall: async () => ({ state: 'error', error: { message: 'Network unreachable.' } }),
    startPrecache: async () => { precacheCalls += 1; return { running: true }; },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  await ctl.start();
  assert.equal(precacheCalls, 0);
  assert.equal(dom.statusEl.textContent, 'Network unreachable.');
  assert.equal(dom.statusEl.dataset.state, 'error');
  assert.equal(dom.startButton.disabled, false);
  assert.equal(dom.cancelButton.hidden, true);
  assert.equal(dom.progress.hidden, true);
  assert.equal(timers.active.size, 0);
});

test('bindLibraryPrecache respects save_caches=false guard and re-enables when toggled on', async () => {
  const dom = makePrecacheDom();
  let saveCaches = false;
  let ffmpegCalls = 0;
  let precacheCalls = 0;

  const ctl = bindLibraryPrecache({
    ...dom,
    isSaveCachesEnabled: () => saveCaches,
    getFfmpegStatus: async () => { ffmpegCalls += 1; return { state: 'ready' }; },
    startPrecache: async () => { precacheCalls += 1; return { running: false, phase: 'done' }; },
    getPrecacheStatus: async () => ({ running: false, phase: 'idle' }),
  });

  await ctl.refresh();
  assert.equal(dom.startButton.disabled, true);
  assert.equal(dom.statusEl.textContent, PRECACHE_CACHE_DISABLED_NOTE);

  // Programmatic start while saveCaches is false refuses without network calls.
  await ctl.start();
  assert.equal(ffmpegCalls, 0);
  assert.equal(precacheCalls, 0);
  assert.equal(dom.statusEl.dataset.state, 'error');

  // Re-enabling saveCaches re-enables the button and clears the note.
  saveCaches = true;
  ctl.syncSaveCachesState();
  assert.equal(dom.startButton.disabled, false);
  assert.equal(dom.statusEl.textContent, '');
});

test('bindLibraryPrecache cancels active run and destroy() clears all timers cleanly', async () => {
  const dom = makePrecacheDom();
  const timers = createTimerHarness();
  let cancelCalls = 0;

  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => ({ state: 'ready' }),
    startPrecache: async () => ({ running: true, phase: 'artwork', done: 1, total: 10, art_done: 1, art_total: 10 }),
    cancelPrecache: async () => {
      cancelCalls += 1;
      return { running: false, phase: 'cancelled', message: 'Library preparation cancelled.' };
    },
    getPrecacheStatus: async () => ({ running: true, phase: 'artwork', done: 2, total: 10, art_done: 2, art_total: 10 }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  await ctl.start();
  assert.equal(timers.active.size, 1);
  assert.equal(dom.cancelButton.hidden, false);

  await ctl.cancel();
  assert.equal(cancelCalls, 1);
  assert.equal(dom.statusEl.textContent, 'Library preparation cancelled.');
  assert.equal(dom.cancelButton.hidden, true);
  assert.equal(dom.startButton.disabled, false);
  assert.equal(timers.active.size, 0);

  // Start again and close Settings mid-poll -> destroy() clears timers immediately.
  await ctl.start();
  assert.equal(timers.active.size, 1);
  ctl.destroy();
  assert.equal(timers.active.size, 0, 'destroy must leave zero active timers');
});

test('bindLibraryPrecache.refresh attaches to an already-running precache job', async () => {
  const dom = makePrecacheDom();
  const timers = createTimerHarness();
  const ctl = bindLibraryPrecache({
    ...dom,
    getPrecacheStatus: async () => ({
      running: true,
      phase: 'waveforms',
      done: 50,
      total: 100,
      waveforms_done: 50,
      waveforms_total: 100,
    }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  await ctl.refresh();
  assert.equal(dom.startButton.disabled, true);
  assert.equal(dom.cancelButton.hidden, false);
  assert.equal(dom.progress.hidden, false);
  assert.equal(dom.progress.value, 50);
  assert.equal(dom.progress.max, 100);
  assert.equal(dom.statusEl.textContent, 'Building waveforms (50 / 100)...');
  assert.equal(timers.active.size, 1);
  ctl.destroy();
  assert.equal(timers.active.size, 0);
});
