import test from 'node:test';
import assert from 'node:assert/strict';

import { ControlApiError, resetControlSession } from '../src/lib/capture-client.js';
import {
  MPV_BOUNDS_DELAY_MS,
  MPV_SEEK_DELAY_MS,
  canUseEmbeddedMpv,
  cancelMpvInstall,
  decideEmbeddedMpv,
  embeddedMpvDecision,
  getCachedMpvStatus,
  getMpvPlayerStatus,
  getMpvStatus,
  loadMpvVideo,
  refreshMpvStatus,
  resetMpvClientForTests,
  seekMpv,
  setMpvBounds,
  startMpvInstall,
  stopMpv,
  uninstallMpv,
} from '../src/lib/mpv-client.js';

import { beginMpvPlayback, bindMpvPlayback, getMpvSnapshot, releaseMpvPlayback, resetMpvPlaybackForTests } from '../src/lib/mpv-playback.js';

const HEX = 'a'.repeat(24);

function envelope(status, data, error = null) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => ({ ok: status >= 200 && status < 300 && !error, data, error }),
  };
}

function installFetch(t, handler) {
  resetControlSession();
  resetMpvClientForTests();
  const calls = [];
  const fetchImpl = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path, method: options.method || 'GET', body, token: options.headers?.['X-WorldMedia-Token'] });
    if (path === '/api/v1/session') return envelope(200, { token: 'mpv-session' });
    return handler(path, body, calls);
  };
  t.after(() => {
    resetMpvClientForTests();
    resetControlSession();
  });
  return { calls, fetchImpl };
}

const ready = {
  state: 'ready', source: 'portable', mpv_path: 'C:/tools/mpv.exe', version: '0.38.0',
  progress: 1, error: null, managed: true, actionable_reason: '', embedded_supported: true,
};

let tail = Promise.resolve();
function serial(name, fn) {
  const previous = tail;
  let release;
  tail = new Promise((resolve) => { release = resolve; });
  test(name, async (t) => {
    await previous;
    try { await fn(t); }
    finally { release(); }
  });
}

serial('mpv client reads status and drives install, cancel, and uninstall', async (t) => {
  const { calls, fetchImpl } = installFetch(t, (path, body) => {
    if (path === '/api/v1/mpv/status') return envelope(200, ready);
    if (path === '/api/v1/mpv/install') return envelope(202, { ...ready, state: 'installing', progress: 0 });
    if (path === '/api/v1/mpv/install/cancel') return envelope(200, { ...ready, state: 'missing', managed: false });
    if (path === '/api/v1/mpv/uninstall') return envelope(200, { ...ready, state: 'missing', managed: false, version: '' });
    throw new Error('unexpected ' + path);
  });
  assert.equal((await getMpvStatus({ fetchImpl })).version, '0.38.0');
  await startMpvInstall('user', { fetchImpl });
  await startMpvInstall('nope', { fetchImpl });
  await cancelMpvInstall({ fetchImpl });
  await uninstallMpv('portable', { fetchImpl });
  assert.deepEqual(calls.map((call) => call.path), [
    '/api/v1/session',
    '/api/v1/mpv/status',
    '/api/v1/mpv/install',
    '/api/v1/mpv/install',
    '/api/v1/mpv/install/cancel',
    '/api/v1/mpv/uninstall',
  ]);
  assert.equal(calls[1].token, 'mpv-session');
  assert.deepEqual(calls[2].body, { destination: 'user' });
  assert.deepEqual(calls[3].body, {});
  assert.deepEqual(calls[4].body, {});
  assert.equal(calls[4].method, 'POST');
  assert.deepEqual(calls[5].body, { destination: 'portable' });
});

serial('mpv client reports structured load and status errors', async (t) => {
  const { fetchImpl } = installFetch(t, (path) => {
    if (path === '/api/v1/mpv/player/load') {
      return envelope(409, null, { code: 'MPV_NOT_INSTALLED', message: 'MPV is not installed.' });
    }
    if (path === '/api/v1/mpv/player/status') {
      return envelope(409, null, { code: 'MPV_HOST_UNAVAILABLE', message: 'Embedded mpv is only available in the desktop window.' });
    }
    throw new Error('unexpected ' + path);
  });
  await assert.rejects(
    loadMpvVideo({ item_id: HEX, extra: true }, { fetchImpl }),
    (error) => error instanceof ControlApiError && error.code === 'MPV_NOT_INSTALLED' && error.status === 409,
  );
  await assert.rejects(
    getMpvPlayerStatus({ fetchImpl }),
    (error) => error instanceof ControlApiError && error.code === 'MPV_HOST_UNAVAILABLE',
  );
});

serial('load keeps only the player fields', async (t) => {
  const { calls, fetchImpl } = installFetch(t, () => envelope(200, { active: true }));
  await loadMpvVideo({
    item_id: HEX, start: 12, paused: false, volume: 40, muted: true,
    bounds: { left: 1, top: 2, width: 3, height: 4, dpr: 2, visible: true },
    extra: 'no', path: 'secret',
  }, { fetchImpl });
  assert.deepEqual(calls.at(-1).body, {
    item_id: HEX, start: 12, paused: false, volume: 40, muted: true,
    bounds: { left: 1, top: 2, width: 3, height: 4, dpr: 2, visible: true },
  });
});

serial('seek calls collapse to the latest position and stop drops a pending seek', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  let releaseFirst;
  const { calls, fetchImpl } = installFetch(t, (path, body) => {
    if (path !== '/api/v1/mpv/player/control') throw new Error('unexpected ' + path);
    sent.push(body);
    if (body.action === 'seek' && sent.filter((item) => item.action === 'seek').length === 1) {
      return new Promise((resolve) => { releaseFirst = () => resolve(envelope(200, { position: body.seconds })); });
    }
    return envelope(200, { ok: true });
  });
  const first = seekMpv(10, { fetchImpl });
  const second = seekMpv(25, { fetchImpl });
  assert.equal(sent.length, 0);
  t.mock.timers.tick(MPV_SEEK_DELAY_MS);
  for (let i = 0; i < 20 && sent.length < 1; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, [{ action: 'seek', seconds: 25 }]);
  const during = seekMpv(40, { fetchImpl });
  assert.equal(sent.length, 1);
  releaseFirst();
  await first;
  await second;
  await during;
  assert.deepEqual(sent.map((body) => body.seconds), [25, 40]);

  const dropped = seekMpv(90, { fetchImpl });
  const stopped = stopMpv({ fetchImpl });
  t.mock.timers.tick(MPV_SEEK_DELAY_MS);
  await dropped;
  await stopped;
  assert.equal(sent.some((body) => body.seconds === 90), false);
  assert.deepEqual(calls.at(-1).body, { action: 'stop' });
  await seekMpv(-1, { fetchImpl });
  assert.equal(sent.some((body) => body.action === 'seek' && body.seconds < 0), false);
});

serial('stop between an in-flight seek and a replacement load preserves command order', async (t) => {
  let finish;
  const sent = [];
  const { fetchImpl } = installFetch(t, (path, body) => {
    sent.push(body.action || body.item_id);
    if (sent.length === 1) return new Promise((resolve) => { finish = () => resolve(envelope(200, {})); });
    return envelope(200, {});
  });
  const first = seekMpv(10, { fetchImpl, immediate: true });
  while (!finish) await new Promise((resolve) => setImmediate(resolve));
  const stop = stopMpv({ fetchImpl });
  const load = loadMpvVideo({ item_id: HEX }, { fetchImpl });
  const last = seekMpv(20, { fetchImpl, immediate: true });
  finish();
  await Promise.all([first, stop, load, last]);
  assert.deepEqual(sent, ['seek', 'stop', HEX, 'seek']);
});

serial('an older rejected load cannot stop or replace the selected video', async (t) => {
  resetMpvPlaybackForTests();
  t.after(resetMpvPlaybackForTests);
  let failFirst;
  const selected = 'b'.repeat(24);
  const adopted = [];
  const { calls, fetchImpl } = installFetch(t, (path, body) => {
    if (body?.item_id === HEX) return new Promise(resolve => {
      failFirst = () => resolve(envelope(409, null, { code: 'MPV_LOAD_FAILED', message: 'Failed' }));
    });
    return envelope(200, { item_id: selected, running: true });
  });
  t.mock.method(globalThis, 'fetch', fetchImpl);
  const spec = id => ({ payload: { item_id: id }, adopt: status => adopted.push(status.item_id) });
  const first = beginMpvPlayback(spec(HEX));
  while (!failFirst) await new Promise(resolve => setImmediate(resolve));
  const second = beginMpvPlayback(spec(selected));
  failFirst();
  assert.deepEqual(await Promise.all([first, second]), ['superseded', 'started']);
  assert.deepEqual(adopted, [selected]);
  assert.equal(getMpvSnapshot().item_id, selected);
  assert.equal(calls.some(call => call.body?.action === 'stop'), false);
  releaseMpvPlayback();
  await new Promise(resolve => setImmediate(resolve));
});

serial('Escape exits native dock fullscreen and EOF clears the bookmark and advances once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const doc = new EventTarget();
  doc.fullscreenElement = { id: 'video-dock' };
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    resetMpvPlaybackForTests();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const events = [];
  const { fetchImpl } = installFetch(t, path => envelope(200, {
    running: true, eof: path.endsWith('/status'), position: 12, duration: 12,
  }));
  t.mock.method(globalThis, 'fetch', fetchImpl);
  bindMpvPlayback({
    toggleFullscreen: () => events.push('exit'),
    onEof: () => events.push('advance'),
  });
  await beginMpvPlayback({ payload: { item_id: HEX }, resume: { clear: () => events.push('clear') } });
  const esc = new Event('keydown', { cancelable: true });
  Object.assign(esc, { key: 'Escape' });
  doc.dispatchEvent(esc);
  assert.ok(esc.defaultPrevented);
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(250);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(events, ['exit', 'clear', 'advance']);
});

serial('bounds calls collapse to one flat control body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = globalThis.devicePixelRatio;
  globalThis.devicePixelRatio = 9;
  const { calls, fetchImpl } = installFetch(t, () => envelope(200, { visible: true }));
  t.after(() => {
    if (previous === undefined) delete globalThis.devicePixelRatio;
    else globalThis.devicePixelRatio = previous;
  });
  const slow = setMpvBounds({ left: 1, top: 2, width: 10, height: 10, visible: true }, { fetchImpl });
  const latest = setMpvBounds({ left: 8, top: 9, width: 640, height: 360, dpr: 2, visible: true }, { fetchImpl });
  assert.equal(calls.length, 0);
  t.mock.timers.tick(MPV_BOUNDS_DELAY_MS - 1);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(1);
  await slow;
  await latest;
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body, {
    action: 'bounds', left: 8, top: 9, width: 640, height: 360, dpr: 2, visible: true,
  });
  await setMpvBounds({ width: 4, height: 5, visible: true, immediate: true }, { fetchImpl, immediate: true });
  assert.equal(calls.at(-1).body.action, 'bounds');
  assert.equal(calls.at(-1).body.visible, true);
  assert.equal(calls.at(-1).body.dpr, 4);
  assert.equal(Object.hasOwn(calls.at(-1).body, 'bounds'), false);
});

serial('capability cache stays empty until a refresh and survives a failed refresh', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { calls, fetchImpl } = installFetch(t, (path) => {
    if (path === '/api/v1/mpv/status') return envelope(200, ready);
    throw new Error('unexpected ' + path);
  });
  assert.equal(getCachedMpvStatus(), null);
  assert.equal(canUseEmbeddedMpv({ useMpvForLocalVideo: true }), false);
  assert.equal(embeddedMpvDecision({ useMpvForLocalVideo: true }), 'no');
  assert.equal(await decideEmbeddedMpv({ useMpvForLocalVideo: true }), false);
  assert.equal(calls.length, 0);

  let release;
  const pendingFetch = async (path, options = {}) => {
    if (path === '/api/v1/session') return envelope(200, { token: 'mpv-session' });
    return new Promise((resolve) => { release = () => resolve(envelope(200, ready)); });
  };
  const refreshing = refreshMpvStatus({ fetchImpl: pendingFetch });
  assert.equal(embeddedMpvDecision({ useMpvForLocalVideo: true }), 'pending');
  for (let i = 0; i < 20 && !release; i += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(typeof release, 'function');
  const decision = decideEmbeddedMpv({ useMpvForLocalVideo: true });
  t.mock.timers.tick(350);
  await new Promise(resolve => setImmediate(resolve));
  release();
  assert.equal(await decision, true);
  assert.deepEqual(await refreshing, ready);
  const copy = getCachedMpvStatus();
  copy.state = 'missing';
  assert.equal(getCachedMpvStatus().state, 'ready');
  assert.equal(canUseEmbeddedMpv({ useMpvForLocalVideo: true }), true);
  assert.equal(canUseEmbeddedMpv({ useMpvForLocalVideo: false }), false);
  assert.equal(embeddedMpvDecision({ useMpvForLocalVideo: false }), 'no');

  await assert.rejects(
    refreshMpvStatus({
      fetchImpl: async (path) => (path === '/api/v1/session'
        ? envelope(200, { token: 'mpv-session' })
        : envelope(500, null, { code: 'MPV_STATUS', message: 'down' })),
    }),
    (error) => error instanceof ControlApiError,
  );
  assert.equal(getCachedMpvStatus().state, 'ready', 'a failed refresh keeps the last good status');
  const unsupported = { ...ready, embedded_supported: false };
  assert.equal((await refreshMpvStatus({
    fetchImpl: async (path) => (path === '/api/v1/session'
      ? envelope(200, { token: 'mpv-session' })
      : envelope(200, unsupported)),
  })).embedded_supported, false);
  assert.equal(canUseEmbeddedMpv({}), false);
  assert.equal(embeddedMpvDecision({}), 'no');
});
