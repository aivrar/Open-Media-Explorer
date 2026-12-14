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
  bindToolInstall,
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

class FakeSvgElement extends FakeElement {
  constructor(id = '') {
    super(id, 'svg');
    this._hiddenProp = false;
  }

  // Mirror Chromium/WebView2 SVGElement: .hidden is a plain JS expando and does
  // NOT mutate the HTML `hidden` attribute matched by CSS `[hidden]`.
  get hidden() { return this._hiddenProp; }
  set hidden(value) { this._hiddenProp = Boolean(value); }
}

function makePrecacheDom({ withMeta = false } = {}) {
  const startButton = new FakeElement('precache-start', 'button');
  startButton.textContent = 'Prepare library';
  const cancelButton = new FakeElement('precache-cancel', 'button');
  cancelButton.textContent = 'Cancel';
  cancelButton.hidden = true;
  const progress = new FakeElement('precache-progress', 'progress');
  progress.hidden = true;
  const statusEl = new FakeElement('precache-status', 'span');
  if (!withMeta) {
    return { startButton, cancelButton, progress, statusEl };
  }
  const metaEl = new FakeElement('precache-meta', 'div');
  const ffmpegBadge = new FakeElement('precache-ffmpeg-badge', 'span');
  ffmpegBadge.dataset.state = 'pending';
  const ffmpegCheckEl = new FakeSvgElement('precache-ffmpeg-check');
  ffmpegCheckEl.setAttribute('hidden', '');
  ffmpegCheckEl.hidden = true;
  const ffmpegLabelEl = new FakeElement('precache-ffmpeg-label', 'span');
  ffmpegLabelEl.textContent = 'FFmpeg';
  const doneScanBadge = new FakeElement('precache-done-scan', 'span');
  doneScanBadge.dataset.state = 'pending';
  const scanCheckEl = new FakeSvgElement('precache-scan-check');
  scanCheckEl.setAttribute('hidden', '');
  scanCheckEl.hidden = true;
  const doneArtworkBadge = new FakeElement('precache-done-artwork', 'span');
  doneArtworkBadge.dataset.state = 'pending';
  const artworkCheckEl = new FakeSvgElement('precache-artwork-check');
  artworkCheckEl.setAttribute('hidden', '');
  artworkCheckEl.hidden = true;
  const doneWaveformsBadge = new FakeElement('precache-done-waveforms', 'span');
  doneWaveformsBadge.dataset.state = 'pending';
  const waveformsCheckEl = new FakeSvgElement('precache-waveforms-check');
  waveformsCheckEl.setAttribute('hidden', '');
  waveformsCheckEl.hidden = true;
  const stepEl = new FakeElement('precache-step', 'span');
  stepEl.hidden = true;
  return {
    startButton,
    cancelButton,
    progress,
    statusEl,
    metaEl,
    ffmpegBadge,
    ffmpegCheckEl,
    ffmpegLabelEl,
    doneScanBadge,
    doneArtworkBadge,
    doneWaveformsBadge,
    scanCheckEl,
    artworkCheckEl,
    waveformsCheckEl,
    stepEl,
  };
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

test('Settings modal markup includes Prepare library row, FFmpeg badge, progress bar, Cancel button, and destroy cleanup', async () => {
  const settings = await readFile(new URL('../src/lib/settings.js', import.meta.url), 'utf8');
  assert.match(settings, /Prepare library \(one-touch setup\)/);
  assert.match(settings, /data-act="precache-start"[^>]*>Prepare library<\/button>/);
  assert.match(settings, /data-act="precache-cancel"[^>]*hidden>Cancel<\/button>/);
  assert.match(settings, /<progress data-precache-progress/);
  assert.match(settings, /data-precache-meta/);
  assert.match(settings, /Installs FFmpeg and MPV if needed/);
  assert.match(settings, /data-precache-ffmpeg-badge[\s\S]*data-precache-mpv-badge[\s\S]*data-precache-done-scan/);
  assert.match(settings, /<svg[^>]*data-precache-mpv-check[^>]*aria-hidden="true" hidden>/);
  assert.match(settings, /data-precache-mpv-label>MPV</);
  assert.match(settings, /<svg[^>]*data-precache-ffmpeg-check[^>]*>/);
  assert.match(settings, /data-precache-ffmpeg-label/);
  assert.match(settings, /data-precache-done-scan[^>]*data-state="pending"/);
  assert.match(settings, /data-precache-scan-label>Folders</);
  assert.match(settings, /data-precache-done-artwork[^>]*data-state="pending"/);
  assert.match(settings, /data-precache-artwork-label>Artwork</);
  assert.match(settings, /data-precache-done-waveforms[^>]*data-state="pending"/);
  assert.match(settings, /data-precache-waveforms-label>Waveforms</);
  assert.match(settings, /data-precache-ffmpeg-label>FFmpeg</);
  assert.match(settings, /data-precache-step[^>]*hidden/);
  assert.doesNotMatch(settings, /Step [123]\/3/);
  assert.match(settings, /data-precache-status[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(settings, /precacheControl\.destroy\(\);/);
});

test('formatPrecacheStatus renders clear text for every phase including verbose scanning counts', () => {
  assert.equal(formatPrecacheStatus({ phase: 'scanning' }), 'Scanning local folders...');
  assert.equal(
    formatPrecacheStatus({
      phase: 'scanning',
      scan_folders_done: 1,
      scan_folders_total: 5,
      scan_items_found: 1240,
      scan_current_folder: 'Audiobooks',
    }),
    'Scanning folder 2 of 5 (Audiobooks) - 1,240 items found...',
  );
  assert.equal(
    formatPrecacheStatus({
      phase: 'scanning',
      scan_folders_done: 2,
      scan_folders_total: 5,
      scan_items_found: 1240,
    }),
    'Scanning local folders (2 / 5 folders, 1,240 items)...',
  );
  assert.equal(
    formatPrecacheStatus({
      phase: 'scanning',
      scan_folders_done: 0,
      scan_folders_total: 1,
      scan_items_found: 420,
    }),
    'Scanning local folders (420 items found)...',
  );
  assert.equal(
    formatPrecacheStatus({
      phase: 'scanning',
      scan_phase: 'reading',
      scan_folders_done: 5,
      scan_folders_total: 5,
      scan_files_read: 180,
      scan_files_to_read: 450,
    }),
    'Reading tags (180 / 450 files across 5 folders)...',
  );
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
    formatPrecacheStatus({
      phase: 'cancelled',
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: false,
    }),
    'Library preparation cancelled. Completed steps are saved -- click Resume to continue.',
  );
  assert.equal(
    formatPrecacheStatus({
      phase: 'idle',
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: false,
    }),
    'Completed steps are saved -- click Resume to continue.',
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

test('bindLibraryPrecache renders FFmpeg checkmark badge and verbose live scan folder progress', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const timers = createTimerHarness();
  const precachePolls = [
    {
      running: true,
      phase: 'scanning',
      ffmpeg_ready: true,
      scan_phase: 'walking',
      scan_folders_done: 1,
      scan_folders_total: 5,
      scan_items_found: 1240,
      scan_current_folder: 'Audiobooks',
      done: 1,
      total: 5,
    },
    {
      running: true,
      phase: 'scanning',
      ffmpeg_ready: true,
      scan_phase: 'reading',
      scan_folders_done: 5,
      scan_folders_total: 5,
      scan_items_found: 1500,
      scan_files_read: 120,
      scan_files_to_read: 300,
      done: 120,
      total: 300,
    },
    {
      running: true,
      phase: 'artwork',
      ffmpeg_ready: true,
      done: 40,
      total: 100,
      art_done: 40,
      art_total: 60,
      waveforms_done: 0,
      waveforms_total: 40,
    },
    {
      running: true,
      phase: 'waveforms',
      ffmpeg_ready: true,
      done: 75,
      total: 100,
      art_done: 60,
      art_total: 60,
      waveforms_done: 15,
      waveforms_total: 40,
    },
    {
      running: false,
      phase: 'done',
      ffmpeg_ready: true,
      done: 100,
      total: 100,
      art_done: 60,
      art_total: 60,
      art_cached: 60,
      art_skipped: 0,
      waveforms_done: 40,
      waveforms_total: 40,
      waveforms_cached: 40,
      waveforms_skipped: 0,
    },
  ];

  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => ({ state: 'ready', source: 'portable' }),
    startPrecache: async () => ({
      running: true,
      phase: 'scanning',
      ffmpeg_ready: true,
      scan_phase: 'walking',
      scan_folders_done: 0,
      scan_folders_total: 5,
      scan_items_found: 0,
      scan_current_folder: 'Music',
      done: 0,
      total: 5,
    }),
    getPrecacheStatus: async () => precachePolls.shift(),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  // Initial refresh when idle shows the FFmpeg badge from ffmpeg_ready or setFfmpegStatus.
  ctl.setFfmpegStatus({ state: 'missing' });
  assert.equal(dom.metaEl.hidden, false);
  assert.equal(dom.ffmpegBadge.hidden, false);
  assert.equal(dom.ffmpegBadge.dataset.state, 'pending');
  assert.equal(dom.ffmpegCheckEl.hidden, true);
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), true);
  assert.equal(dom.ffmpegLabelEl.textContent, 'FFmpeg');
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'pending');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.stepEl.hidden, true);

  ctl.setFfmpegStatus({ state: 'installing', progress: 0.45 });
  assert.equal(dom.ffmpegBadge.dataset.state, 'active');
  assert.equal(dom.ffmpegCheckEl.hidden, true);
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), true);
  assert.equal(dom.ffmpegLabelEl.textContent, 'Installing FFmpeg (45%)...');

  // Start precache with FFmpeg ready -> green FFmpeg pill + Folders active.
  await ctl.start();
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegCheckEl.hidden, false);
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), false, 'SVG hidden attribute must be removed for WebView2');
  assert.equal(dom.ffmpegLabelEl.textContent, 'FFmpeg');
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'active');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.statusEl.textContent, 'Scanning folder 1 of 5 (Music)...');
  // While folders_done is 0, progress stays indeterminate so it never looks stuck at 0%.
  assert.equal(dom.progress.hasAttribute('value'), false);

  // Poll 1 -> folder 2 of 5 (Audiobooks) with 1,240 items found -> determinate folder progress.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Scanning folder 2 of 5 (Audiobooks) - 1,240 items found...');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.doneScanBadge.dataset.state, 'active');
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.progress.max, 5);
  assert.equal(dom.progress.value, 1);

  // Poll 2 -> reading tags progress.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Reading tags (120 / 300 files across 5 folders)...');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.doneScanBadge.dataset.state, 'active');
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.progress.max, 300);
  assert.equal(dom.progress.value, 120);

  // Poll 3 -> artwork phase: Folders green, Artwork active.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Caching artwork (40 / 60)...');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'active');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.progress.max, 100);
  assert.equal(dom.progress.value, 40);

  // Poll 4 -> waveforms phase: Folders + Artwork green, Waveforms active.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.statusEl.textContent, 'Building waveforms (15 / 40)...');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'active');
  assert.equal(dom.progress.max, 100);
  assert.equal(dom.progress.value, 75);

  // Poll 5 -> done: all 4 green pills stay visible, Step X/3 stays hidden.
  assert.equal(timers.flushNext(), true);
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegCheckEl.hidden, false);
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), false);
  assert.equal(dom.ffmpegLabelEl.textContent, 'FFmpeg');
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'ready');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.metaEl.hidden, false);
  assert.equal(timers.active.size, 0);
});

test('bindLibraryPrecache.refresh populates FFmpeg checkmark badge from idle ffmpeg_ready status', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const ctl = bindLibraryPrecache({
    ...dom,
    getPrecacheStatus: async () => ({ running: false, phase: 'idle', ffmpeg_ready: true }),
  });

  await ctl.refresh();
  assert.equal(dom.metaEl.hidden, false);
  assert.equal(dom.ffmpegBadge.hidden, false);
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegCheckEl.hidden, false);
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), false);
  assert.equal(dom.ffmpegLabelEl.textContent, 'FFmpeg');
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'pending');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.stepEl.hidden, true);
  ctl.destroy();
});

test('bindLibraryPrecache keeps completed step pills on cancel, idle refresh, and empty-folder done', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const timers = createTimerHarness();
  const startResponses = [
    {
      running: false,
      phase: 'done',
      ffmpeg_ready: true,
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: true,
      art_total: 10,
      art_done: 10,
      art_cached: 10,
      waveforms_total: 8,
      waveforms_done: 8,
      waveforms_cached: 8,
    },
    {
      running: true,
      phase: 'waveforms',
      ffmpeg_ready: true,
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: false,
      art_total: 10,
      art_done: 10,
      waveforms_total: 8,
      waveforms_done: 2,
      done: 12,
      total: 18,
    },
    {
      running: false,
      phase: 'done',
      ffmpeg_ready: true,
      scan_completed: false,
      artwork_completed: false,
      waveforms_completed: false,
      art_total: 0,
      waveforms_total: 0,
      message: 'No saved local folders to prepare. Add folders in the Computer tab first.',
    },
  ];

  let releaseFfmpegCheck = null;
  let blockSecondFfmpegCheck = false;
  let ffmpegCheckCount = 0;

  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => {
      ffmpegCheckCount += 1;
      if (blockSecondFfmpegCheck && ffmpegCheckCount === 2) {
        await new Promise((resolve) => { releaseFfmpegCheck = resolve; });
      }
      return { state: 'ready', source: 'portable' };
    },
    startPrecache: async () => startResponses.shift(),
    cancelPrecache: async () => ({
      running: false,
      phase: 'cancelled',
      ffmpeg_ready: true,
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: false,
      message: 'Library preparation cancelled. Completed steps are saved -- click Resume to continue.',
    }),
    getPrecacheStatus: async () => ({
      running: false,
      phase: 'idle',
      ffmpeg_ready: true,
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: true,
      art_total: 10,
      waveforms_total: 8,
    }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  // First run completes cleanly -> all 4 green pills visible.
  await ctl.start();
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'ready');
  assert.equal(dom.stepEl.hidden, true);

  // Starting a fresh run keeps completed pills green while FFmpeg is checked.
  blockSecondFfmpegCheck = true;
  const secondRun = ctl.start();
  await new Promise((r) => setImmediate(r));
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'ready');
  // A repeat check reports progress in the status text without clearing a verified install.
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), false);
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.statusEl.textContent, 'Checking FFmpeg...');

  // Allow second run to enter waveforms -> Folders + Artwork stay green, Waveforms is active.
  releaseFfmpegCheck();
  await secondRun;
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'active');
  assert.equal(dom.stepEl.hidden, true);

  // Cancelling after Artwork finished keeps FFmpeg/Folders/Artwork green and Waveforms pending.
  await ctl.cancel();
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegCheckEl.hasAttribute('hidden'), false);
  assert.equal(dom.startButton.textContent, 'Resume');
  assert.equal(
    dom.statusEl.textContent,
    'Library preparation cancelled. Completed steps are saved -- click Resume to continue.',
  );

  // Done with no saved local folders does not falsely show completed step pills.
  await ctl.start();
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'pending');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.startButton.textContent, 'Prepare library');

  // Reopening Settings (refresh) when backend status is already complete restores green pills.
  await ctl.refresh();
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'ready');
  assert.equal(dom.stepEl.hidden, true);
  ctl.destroy();
});

test('bindLibraryPrecache.refresh shows persisted green pills and Resume when waveforms remain', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const ctl = bindLibraryPrecache({
    ...dom,
    getPrecacheStatus: async () => ({
      running: false,
      phase: 'idle',
      ffmpeg_ready: true,
      scan_completed: true,
      artwork_completed: true,
      waveforms_completed: false,
    }),
  });

  await ctl.refresh();
  assert.equal(dom.metaEl.hidden, false);
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.ffmpegLabelEl.textContent, 'FFmpeg');
  assert.equal(dom.doneScanBadge.hidden, false);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.scanCheckEl.hidden, false);
  assert.equal(dom.doneArtworkBadge.hidden, false);
  assert.equal(dom.doneArtworkBadge.dataset.state, 'ready');
  assert.equal(dom.artworkCheckEl.hidden, false);
  assert.equal(dom.doneWaveformsBadge.hidden, false);
  assert.equal(dom.doneWaveformsBadge.dataset.state, 'pending');
  assert.equal(dom.waveformsCheckEl.hidden, true);
  assert.equal(dom.stepEl.hidden, true);
  assert.equal(dom.startButton.textContent, 'Resume');
  assert.equal(
    dom.statusEl.textContent,
    'Completed steps are saved -- click Resume to continue.',
  );
  ctl.destroy();
});

test('cancel waits for an in-flight start and a stale idle refresh cannot repaint it', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const timers = createTimerHarness();
  let launch, idle;
  let stops = 0;
  const ctl = bindLibraryPrecache({
    ...dom, setTimer: timers.setTimer, clearTimer: timers.clearTimer,
    getFfmpegStatus: async () => ({ state: 'ready' }),
    startPrecache: () => new Promise((resolve) => { launch = resolve; }),
    getPrecacheStatus: () => new Promise((resolve) => { idle = resolve; }),
    cancelPrecache: async () => {
      stops++;
      return { phase: 'cancelled', scan_completed: true, artwork_completed: false };
    },
  });
  const refresh = ctl.refresh();
  const start = ctl.start();
  await Promise.resolve();
  const cancel = ctl.cancel();
  assert.equal(stops, 0);
  launch({ running: true, phase: 'scanning' });
  await Promise.all([start, cancel]);
  idle({ phase: 'idle', scan_completed: false });
  await refresh;
  assert.equal(stops, 1);
  assert.equal(dom.doneScanBadge.dataset.state, 'ready');
  assert.equal(dom.doneArtworkBadge.dataset.state, 'pending');
  assert.equal(dom.startButton.textContent, 'Resume');
  assert.equal(timers.active.size, 0);
  ctl.destroy();
});

test('Prepare library reflects detected MPV, resumes an older checkpoint, tracks progress and cancels', async () => {
  const timers = createTimerHarness();
  const dom = makePrecacheDom({ withMeta: true });
  const mpvBadge = new FakeElement('badge', 'span');
  const mpvLabelEl = new FakeElement('label', 'span');
  const mpvCheckEl = new FakeSvgElement('check');
  const complete = {
    scan_completed: true, artwork_completed: true, waveforms_completed: true, ffmpeg_ready: true,
    phase: 'idle', running: false, mpv_ready: false,
  };
  let status = complete;
  let cancelled = 0;
  let refreshes = 0;
  const control = bindLibraryPrecache({
    ...dom, ...timers, mpvBadge, mpvLabelEl, mpvCheckEl,
    getFfmpegStatus: async () => ({ state: 'ready' }),
    getPrecacheStatus: async () => status,
    startPrecache: async () => ({
      ...complete, running: true, phase: 'mpv', mpv_progress: 0.43, message: 'Installing MPV (43%)...',
    }),
    cancelPrecache: async () => { cancelled++; return { ...complete, phase: 'cancelled' }; },
    onMpvChange: () => refreshes++,
  });
  await control.refresh();
  assert.equal(mpvBadge.dataset.state, 'pending');
  assert.equal(dom.startButton.textContent, 'Resume');
  await control.start();
  assert.equal(mpvBadge.dataset.state, 'active');
  assert.equal(mpvLabelEl.textContent, 'Installing MPV (43%)...');
  assert.equal(dom.statusEl.textContent, mpvLabelEl.textContent);
  assert.equal(dom.progress.value, 43);
  await control.cancel();
  assert.equal(cancelled, 1);
  assert.equal(mpvLabelEl.textContent, 'MPV installation cancelled');
  assert.equal(mpvBadge.dataset.state, 'pending');
  assert.equal(mpvCheckEl.hidden, true);
  for (const badge of [dom.doneScanBadge, dom.doneArtworkBadge, dom.doneWaveformsBadge]) {
    assert.equal(badge.dataset.state, 'ready');
  }
  await control.start();
  status = { ...complete, phase: 'error', mpv_error: true, error: 'MPV installation failed. Offline.' };
  timers.flushNext();
  await new Promise(setImmediate);
  assert.equal(mpvBadge.dataset.state, 'error');
  assert.match(dom.statusEl.textContent, /Offline/);
  assert.equal(dom.startButton.disabled, false);
  await control.start();
  status = { ...complete, phase: 'done', mpv_ready: true };
  timers.flushNext();
  await new Promise(setImmediate);
  assert.equal(mpvBadge.dataset.state, 'ready');
  assert.equal(mpvCheckEl.hidden, false);
  assert.equal(dom.startButton.textContent, 'Prepare library');
  assert.ok(refreshes >= 2);
  control.destroy();
  const reopened = bindLibraryPrecache({ ...dom, mpvBadge, mpvCheckEl, getPrecacheStatus: async () => status });
  await reopened.refresh();
  assert.equal(mpvBadge.dataset.state, 'ready');
  assert.equal(mpvCheckEl.hidden, false);
  reopened.destroy();
});

test('FFmpeg install and destination remain locked while active or ready, including synthetic clicks', () => {
  const button = new FakeElement('install', 'button');
  const destination = new FakeElement('destination', 'select');
  let calls = 0;
  const status = { state: 'missing' };
  const sync = bindToolInstall('FFmpeg', button, destination, () => status, () => calls++);
  for (const state of ['installing', 'ready']) {
    status.state = state;
    sync(true);
    sync();
    assert.equal(button.disabled, true);
    assert.equal(destination.disabled, true);
    if (state === 'ready') assert.equal(button.textContent, 'FFmpeg installed');
    button.disabled = false;
    button.dispatchEvent(new Event('click'));
    assert.equal(calls, 0);
  }
  status.state = 'cancelled';
  sync();
  assert.equal(button.textContent, 'Install FFmpeg');
  assert.equal(destination.disabled, false);
  button.dispatchEvent(new Event('click'));
  assert.equal(calls, 1);
});

test('cancel refreshes both tools and stale job snapshots cannot clear installed checkmarks', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  const mpvBadge = new FakeElement('mpv', 'span');
  const mpvCheckEl = new FakeSvgElement('check');
  let reads = 0;
  let mpvReads = 0;
  const stale = { mpv_ready: false, ffmpeg_ready: false };
  const ctl = bindLibraryPrecache({
    ...dom, ...createTimerHarness(), mpvBadge, mpvCheckEl,
    getFfmpegStatus: async () => { reads++; return { state: 'ready' }; },
    onMpvChange: () => { mpvReads++; ctl.setMpvStatus({ state: 'ready' }); },
    startPrecache: async () => ({ ...stale, running: true, phase: 'scanning' }),
    cancelPrecache: async () => ({ ...stale, phase: 'cancelled', mpv_error: true }),
    getPrecacheStatus: async () => ({ ...stale, phase: 'idle' }),
  });
  ctl.setMpvStatus({ state: 'ready' });
  await ctl.start();
  await ctl.cancel();
  assert.equal(reads, 2);
  assert.equal(mpvReads, 1);
  await ctl.refresh();
  for (const badge of [dom.ffmpegBadge, mpvBadge]) assert.equal(badge.dataset.state, 'ready');
  for (const check of [dom.ffmpegCheckEl, mpvCheckEl]) assert.equal(check.hidden, false);
  ctl.setMpvStatus({ state: 'missing' });
  assert.equal(mpvBadge.dataset.state, 'pending', 'Remove still clears a ready badge');
  ctl.destroy();
});

test('cancelling an FFmpeg download rechecks the worker after cancellation', async () => {
  for (const state of ['ready', 'cancelled']) {
    const dom = makePrecacheDom({ withMeta: true });
    const timers = createTimerHarness();
    let stopped = false;
    let cleaned = false;
    const ctl = bindLibraryPrecache({
      ...dom, ...timers,
      getFfmpegStatus: async () => ({ state: cleaned ? state : 'installing', cancel_requested: stopped }),
      cancelFfmpegInstall: async () => { stopped = true; return { state: 'installing', cancel_requested: true }; },
      startPrecache: async () => assert.fail('cancel must stop before scanning'),
    });
    const running = ctl.start();
    await new Promise(setImmediate);
    const cancellation = ctl.cancel();
    await new Promise(setImmediate);
    assert.equal(dom.startButton.disabled, true, 'retry stays disabled during worker cleanup');
    cleaned = true;
    assert.ok(timers.flushNext());
    await cancellation;
    await running;
    assert.equal(dom.ffmpegBadge.dataset.state, state === 'ready' ? 'ready' : 'pending');
    if (state === 'cancelled') assert.match(dom.ffmpegLabelEl.textContent, /cancelled/);
    assert.equal(timers.active.size, 0);
    ctl.destroy();
  }
});

test('a ready result while Cancel waits for FFmpeg launch never sends a spurious stop', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  let finish;
  let stops = 0;
  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => ({ state: 'missing' }),
    startFfmpegInstall: () => new Promise(resolve => { finish = resolve; }),
    cancelFfmpegInstall: async () => { stops++; },
  });
  const running = ctl.start();
  await Promise.resolve();
  const cancelling = ctl.cancel();
  finish({ state: 'ready' });
  await Promise.all([running, cancelling]);
  assert.equal(stops, 0);
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.statusEl.textContent, 'Library preparation cancelled.');
  ctl.destroy();
});

test('a requested cancellation reaches FFmpeg even if Settings closes during launch', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  let finish;
  let stops = 0;
  const ctl = bindLibraryPrecache({
    ...dom,
    getFfmpegStatus: async () => ({ state: 'missing' }),
    startFfmpegInstall: () => new Promise(resolve => { finish = resolve; }),
    cancelFfmpegInstall: async () => { stops++; return { state: 'cancelled' }; },
  });
  const running = ctl.start();
  await Promise.resolve();
  const cancelling = ctl.cancel();
  ctl.destroy();
  finish({ state: 'installing' });
  await Promise.all([running, cancelling]);
  assert.equal(stops, 1);
});

test('an FFmpeg activation just before the stop request is a successful library cancellation', async () => {
  const dom = makePrecacheDom({ withMeta: true });
  let installed = false;
  const ctl = bindLibraryPrecache({
    ...dom, ...createTimerHarness(),
    getFfmpegStatus: async () => ({ state: installed ? 'ready' : 'installing' }),
    cancelFfmpegInstall: async () => {
      installed = true;
      throw Object.assign(new Error('Already finished'), { code: 'NO_ACTIVE_INSTALL' });
    },
  });
  const running = ctl.start();
  await new Promise(setImmediate);
  await ctl.cancel();
  await running;
  assert.equal(dom.ffmpegBadge.dataset.state, 'ready');
  assert.equal(dom.statusEl.textContent, 'Library preparation cancelled.');
  assert.notEqual(dom.statusEl.dataset.state, 'error');
  ctl.destroy();
});
