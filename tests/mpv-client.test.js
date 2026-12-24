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
  normalizeMpvBounds,
  refreshMpvStatus,
  resetMpvClientForTests,
  seekMpv,
  setMpvBounds,
  startMpvInstall,
  stopMpv,
  uninstallMpv,
} from '../src/lib/mpv-client.js';

import {
  beginMpvPlayback, bindMpvPlayback, getMpvSnapshot, releaseMpvPlayback, resetMpvPlaybackForTests, seekMpvPlayback,
  syncMpvSurface,
} from '../src/lib/mpv-playback.js';

test('MPV bounds keep only valid paired dimensions for visible control cutouts', () => {
  const stage = { width: 640, height: 360, dpr: 1.25, visible: true };
  const plain = normalizeMpvBounds(stage);
  const corner = { controls_w: 64, controls_h: 32 };
  assert.deepEqual(normalizeMpvBounds({ ...stage, ...corner }), { ...plain, ...corner });
  for (const controls of [
    { cutout: { width: 64, height: 32 } }, { controls_w: 64 }, { controls_h: 32 },
    { ...corner, controls_w: '64' }, { ...corner, controls_h: NaN }, { ...corner, controls_w: Infinity },
    { ...corner, controls_w: -3 }, { ...corner, controls_h: 361 }, { controls_w: 640, controls_h: 360 },
  ]) assert.deepEqual(normalizeMpvBounds({ ...stage, ...controls }), plain);
  assert.deepEqual(normalizeMpvBounds({ ...stage, ...corner, visible: false }), { ...plain, visible: false });
});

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
  await new Promise(setImmediate);
  assert.equal(sent.length, 1, 'an in-flight completion cannot bypass the repeat window');
  t.mock.timers.tick(MPV_SEEK_DELAY_MS);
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

serial('held dock arrows accumulate across slow commands and stale polls without replaying toggles', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  resetMpvPlaybackForTests();
  const doc = new EventTarget();
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    resetMpvPlaybackForTests();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const dock = { id: 'video-dock' };
  const key = (key, options = {}, target = dock) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...options });
    Object.defineProperty(event, 'target', { value: target });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const tick = async ms => {
    t.mock.timers.tick(ms);
    await new Promise(setImmediate);
  };
  let position = 30;
  const first = Promise.withResolvers();
  const seeks = [];
  const saved = [];
  let rejectSeek = false;
  const togglePlay = t.mock.fn();
  const { fetchImpl } = installFetch(t, (path, body) => {
    if (body?.action === 'seek') {
      seeks.push(body.seconds);
      if (seeks.length === 1) return first.promise;
      if (rejectSeek) return envelope(409, null, { code: 'MPV_SEEK_FAILED', message: 'Failed' });
    }
    return envelope(200, { running: true, position, duration: 90, paused: false });
  });
  t.mock.method(globalThis, 'fetch', fetchImpl);
  bindMpvPlayback({ togglePlay });
  await beginMpvPlayback({ payload: { item_id: HEX }, resume: { save: media => saved.push(media.currentTime) } });
  assert.ok(key(' '));
  key(' ', { repeat: true });
  assert.equal(togglePlay.mock.callCount(), 1);
  assert.equal(key('ArrowRight', { ctrlKey: true }), false);
  assert.equal(key('ArrowRight', {}, { tagName: 'INPUT' }), false);
  assert.equal(key('ArrowRight', { repeat: true }, { tagName: 'TEXTAREA' }), false);
  assert.equal(key('ArrowRight', {}, { ...dock, isContentEditable: true }), false);
  assert.ok(key('ArrowRight'));
  await tick(0);
  for (let i = 0; i < 4; i++) assert.ok(key('ArrowRight', { repeat: true }));
  await tick(250);
  assert.deepEqual(seeks, [35]);
  assert.equal(getMpvSnapshot().position, 55);
  assert.deepEqual(saved, []);
  key('ArrowLeft', { repeat: true, shiftKey: true });
  first.resolve(envelope(200, { position: 30 }));
  await tick(80);
  assert.deepEqual(seeks, [35, 54]);
  await tick(170);
  assert.equal(getMpvSnapshot().position, 54, 'old native time-pos cannot undo the seek');
  assert.deepEqual(saved, []);
  key('ArrowLeft', { repeat: true });
  key('ArrowLeft', { repeat: true });
  await tick(79);
  assert.deepEqual(seeks, [35, 54]);
  await tick(1);
  assert.deepEqual(seeks, [35, 54, 44]);
  position = 44.125;
  await tick(170);
  assert.equal(getMpvSnapshot().position, 44.125);
  assert.deepEqual(saved, [44.125]);
  position = 48;
  await tick(250);
  assert.equal(getMpvSnapshot().position, 48, 'normal polling resumes after confirmation');
  for (let i = 0; i < 15; i++) key('ArrowLeft', { repeat: true });
  await tick(80);
  assert.deepEqual(seeks, [35, 54, 44, 0]);
  await tick(1600);
  assert.equal(getMpvSnapshot().position, 48, 'failed convergence cannot lock the clock indefinitely');
  rejectSeek = true;
  key('ArrowRight');
  assert.equal(getMpvSnapshot().position, 53);
  await tick(0);
  assert.equal(getMpvSnapshot().position, 48, 'errors restore the last observed position');
  rejectSeek = false;
  key('ArrowRight');
  await tick(0);
  assert.deepEqual(seeks.slice(-2), [53, 53]);
});

serial('a poll already in flight cannot settle a newer seek or advance on stale EOF', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  resetMpvPlaybackForTests();
  t.after(resetMpvPlaybackForTests);
  const poll = Promise.withResolvers();
  const onEof = t.mock.fn();
  const { fetchImpl } = installFetch(t, path => path.endsWith('/status') ? poll.promise
    : envelope(200, { running: true, position: 90, duration: 100 }));
  t.mock.method(globalThis, 'fetch', fetchImpl);
  bindMpvPlayback({ onEof });
  await beginMpvPlayback({ payload: { item_id: HEX } });
  t.mock.timers.tick(250);
  await new Promise(setImmediate);
  await seekMpvPlayback(10, { immediate: true });
  poll.resolve(envelope(200, { running: true, position: 100, duration: 100, eof: true }));
  await new Promise(setImmediate);
  assert.equal(onEof.mock.callCount(), 0);
  assert.equal(getMpvSnapshot().position, 10);
  assert.equal(getMpvSnapshot().eof, false);
  await beginMpvPlayback({ payload: { item_id: 'b'.repeat(24) } });
  assert.equal(getMpvSnapshot().position, 90);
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
    action: 'bounds', left: 8, top: 9, width: 640, height: 360, dpr: 2, visible: true, corner_radius: 0,
  });
  await setMpvBounds({ width: 4, height: 5, visible: true, immediate: true }, { fetchImpl, immediate: true });
  assert.equal(calls.at(-1).body.action, 'bounds');
  assert.equal(calls.at(-1).body.visible, true);
  assert.equal(calls.at(-1).body.dpr, 4);
  assert.equal(Object.hasOwn(calls.at(-1).body, 'bounds'), false);
});

serial('a paused native seek publishes the confirmed bookmark after the optimistic update', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let position = 50;
  const { fetchImpl } = installFetch(t, (path, body) => {
    if (body?.action === 'seek') position = body.seconds;
    return envelope(200, { running: true, paused: true, position, duration: 1200 });
  });
  t.mock.method(globalThis, 'fetch', fetchImpl);
  t.after(resetMpvPlaybackForTests);
  const saved = [];
  await beginMpvPlayback({
    payload: { item_id: HEX },
    resume: { save: (media, force) => saved.push([media.currentTime, force]) },
  });
  await seekMpvPlayback(200, { immediate: true });
  assert.equal(getMpvSnapshot().position, 200);
  t.mock.timers.tick(250);
  await new Promise(setImmediate);
  assert.deepEqual(saved, [[200, true]]);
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

serial('MPV recovers from a collapsed viewport without duplicate writes or retained listeners', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = { document: globalThis.document, window: globalThis.window };
  const doc = globalThis.document = new EventTarget();
  const win = globalThis.window = Object.assign(new EventTarget(), { innerWidth: 900, innerHeight: 600 });
  const hooks = [win, doc].map(target => ({
    add: t.mock.method(target, 'addEventListener'), remove: t.mock.method(target, 'removeEventListener'),
  }));
  t.after(() => {
    resetMpvPlaybackForTests();
    Object.assign(globalThis, previous);
  });
  const { calls, fetchImpl } = installFetch(t, (_path, body) => envelope(200, {
    running: true, active: true, visible: body?.visible === true,
  }));
  t.mock.method(globalThis, 'fetch', fetchImpl);
  const bounds = () => calls.filter(call => call.body?.action === 'bounds').map(call => call.body);
  const stage = { left: 10, top: 20, width: 320, height: 180, visible: true };
  const stageRect = () => (stage.visible && (doc.hidden || win.innerWidth === 0) ? null : stage);
  bindMpvPlayback({ stageRect });
  await beginMpvPlayback({ payload: { item_id: HEX } });
  await new Promise(setImmediate);
  await syncMpvSurface();
  assert.equal(bounds().length, 1, 'ordinary measurements still deduplicate');
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('focus'));
  doc.hidden = false;
  win.innerWidth = 0;
  win.dispatchEvent(new Event('resize'));
  await new Promise(setImmediate);
  assert.equal(bounds().length, 1);
  win.innerWidth = 900;
  await syncMpvSurface();
  assert.equal(bounds().length, 2, 'a poll can recover without a window event');
  const wake = () => {
    doc.dispatchEvent(new Event('visibilitychange'));
    for (const event of ['focus', 'pageshow', 'resize']) win.dispatchEvent(new Event(event));
  };
  wake();
  await new Promise(setImmediate);
  assert.equal(bounds().length, 2, 'focus and resize with unchanged bounds make no requests');
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  doc.hidden = false;
  wake();
  await new Promise(setImmediate);
  assert.equal(bounds().length, 3, 'restoring through several events sends one update');
  assert.deepEqual(bounds().at(-1), bounds()[0]);
  win.dispatchEvent(new Event('pagehide'));
  wake();
  await new Promise(setImmediate);
  assert.equal(bounds().length, 4, 'pageshow can recover a cached page');
  doc.hidden = true;
  stage.visible = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await new Promise(setImmediate);
  assert.equal(bounds().at(-1).visible, false, 'a blocking overlay still wins');
  doc.hidden = false;
  stage.visible = true;
  doc.dispatchEvent(new Event('fullscreenchange'));
  await new Promise(setImmediate);
  assert.equal(bounds().at(-1).visible, true);
  const { emit } = await import('../src/lib/state.js');
  emit('mode-change', 'computer');
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  const rebound = t.mock.fn(stageRect);
  bindMpvPlayback({ stageRect: rebound });
  wake();
  await new Promise(setImmediate);
  assert.equal(rebound.mock.callCount(), 0, 'old listeners and queued callbacks are inert');
  for (const { add, remove } of hooks) {
    assert.deepEqual(remove.mock.calls.map(call => call.arguments), add.mock.calls.map(call => call.arguments));
  }
  const count = bounds().length;
  releaseMpvPlayback();
  globalThis.window.dispatchEvent(new Event('focus'));
  globalThis.document.dispatchEvent(new Event('visibilitychange'));
  await new Promise(setImmediate);
  assert.equal(calls.at(-1).body.action, 'stop');
  assert.equal(bounds().length, count, 'a released session does not resync on restore');
});

serial('MPV uses the whole picture, fits fixed slots and rejects hidden or clipped boxes', async t => {
  const { readMpvStageBounds } = await import('../src/lib/player.js');
  const previous = { document: globalThis.document, window: globalThis.window };
  t.after(() => Object.assign(globalThis, previous));
  let overlay = false;
  const style = { display: 'grid', visibility: 'visible' };
  globalThis.window = { innerWidth: 900, innerHeight: 600, getComputedStyle: () => style };
  globalThis.document = {
    querySelector: selector => selector === 'dialog.guided-tour-modal[open]' ? null : overlay,
  };
  const outer = { left: 300, top: 160, width: 320, height: 180 };
  const inner = { ...outer };
  const flags = new Map();
  const dock = { getBoundingClientRect: () => outer, toggleAttribute: (key, value) => flags.set(key, value) };
  const video = { getBoundingClientRect: () => inner };
  const measure = (mode = 'computer') => readMpvStageBounds(dock, video, mode);
  for (const [target, key, value] of [
    [document, 'hidden', true], [window, 'innerWidth', 0], [window, 'innerHeight', 0],
  ]) {
    const original = target[key];
    outer.left = -10;
    assert.equal(measure().visible, false);
    assert.equal(flags.get('data-mpv-clipped'), true);
    outer.left = inner.left;
    target[key] = value;
    assert.equal(measure(), null);
    assert.equal(flags.get('data-mpv-clipped'), false);
    assert.equal(measure('settings').visible, false);
    assert.equal(flags.get('data-mpv-blocked'), true);
    target[key] = original;
    assert.equal(measure().visible, true);
  }
  for (const mode of ['computer', 'library', 'tuner', 'archive', 'books', 'tv', 'podcasts', 'now-playing']) {
    assert.deepEqual(measure(mode), { ...inner, visible: true, dpr: 1, viewport_w: 900, viewport_h: 600, corner_radius: 0 });
  }
  for (const mode of ['settings', 'browser']) assert.equal(measure(mode).visible, false);
  for (const [target, key, value] of [
    [style, 'display', 'none'], [style, 'visibility', 'hidden'], [outer, 'left', -1], [outer, 'width', 1],
    [inner, 'height', 1], [inner, 'top', 202], [inner, 'left', 301], [outer, 'height', 441],
  ]) {
    const original = target[key];
    target[key] = value;
    assert.equal(measure().visible, false, key);
    target[key] = original;
  }
  Object.assign(inner, { top: 202, height: 138 });
  assert.equal(measure().visible, false, 'a stale control strip is not a valid stage');
  Object.assign(inner, { ...outer, left: 380, width: 240 });
  assert.equal(measure().visible, true, 'height-limited rail aligns right');
  inner.left = 340;
  assert.equal(measure('tuner').visible, true, 'Tuner centers the picture');
  assert.equal(measure().visible, false);
  document.fullscreenElement = dock;
  Object.assign(outer, { left: 0, top: 0, width: 900, height: 600 });
  Object.assign(inner, outer);
  const full = { ...outer, visible: true, dpr: 1, viewport_w: 900, viewport_h: 600,
    corner_radius: 0, controls_w: 32, controls_h: 32 };
  assert.deepEqual(measure('tuner'), full);
  overlay = true;
  inner.width -= 0.75;
  assert.deepEqual(measure(), full, 'an underlying overlay and stale picture cannot blank fullscreen');
  assert.equal(flags.get('data-mpv-blocked'), false);
  assert.equal(flags.get('data-mpv-clipped'), false);
  document.fullscreenElement = document.documentElement = {};
  Object.assign(outer, { left: 16, top: 340, width: 320, height: 180 });
  Object.assign(inner, outer);
  assert.equal(measure().visible, false, 'a modal inside app fullscreen still covers the dock');
  overlay = false;
  assert.equal(measure().visible, true);
});

serial('MPV direct audio suppresses WebAudio errors and updates EQ immediately on release', async t => {
  const { initCaptureUi } = await import('../src/lib/capture-ui.js');
  const { createPlayerDom } = await import('./helpers/fake-dom.js');
  const { setCurrentItem, setPlaying, emit } = await import('../src/lib/state.js');
  const previous = { document: globalThis.document, window: globalThis.window };
  const { elements, document } = createPlayerDom();
  globalThis.document = document;
  globalThis.window = { setTimeout, clearTimeout };
  const { fetchImpl } = installFetch(t, path => envelope(200, path.endsWith('/jobs') ? { jobs: [] } : { running: true }));
  t.mock.method(globalThis, 'fetch', fetchImpl);
  const id = 'computer:' + HEX;
  setCurrentItem({ id, type: 'video', source: 'computer', title: 'Movie' });
  setPlaying(true);
  const ui = initCaptureUi({ fetchImpl, suspendedDelayMs: 0 });
  t.after(() => {
    ui.destroy();
    resetMpvPlaybackForTests();
    setPlaying(false);
    setCurrentItem(null);
    Object.assign(globalThis, previous);
  });
  const badge = elements['player-eq-state'];
  const button = elements['player-eq'];
  const preview = (preamp, bypassed = false) => emit('eq-preview', {
    itemId: id, curve: { preamp, bands: Array(10).fill(0), bypassed },
  });
  preview(-3);
  emit('eq-engine-change', { state: 'suspended' });
  assert.equal(badge.textContent, 'Suspended');
  assert.equal(await beginMpvPlayback({ payload: { item_id: HEX } }), 'started');
  assert.equal(badge.textContent, 'Direct');
  assert.match(button.title, /MPV.*native engine/);
  for (const state of ['error', 'unavailable', 'suspended']) {
    emit('eq-engine-change', { state });
    assert.equal(badge.textContent, 'Direct');
    assert.equal(button.classList.contains('is-unavailable'), false);
    assert.equal(button.classList.contains('is-active'), false);
  }
  preview(0);
  assert.equal(badge.textContent, 'Flat');
  preview(-3, true);
  assert.equal(badge.textContent, 'Bypassed');
  preview(-3);
  emit('eq-engine-change', { state: 'ready' });
  releaseMpvPlayback();
  assert.equal(badge.textContent, 'Active');
  await new Promise(setImmediate);
});
