import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPUTER_LOCK_EVENT, createComputerMediaLock, isComputerMediaLocked, lockComputerMediaNow, markComputerMediaUnlocked,
  resetComputerMediaLockSessionForTests, unlockComputerMedia,
} from '../src/lib/computer-lock.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { loadMpvVideo, refreshMpvStatus, resetMpvClientForTests, stopMpv } from '../src/lib/mpv-client.js';
import { beginMpvPlayback, releaseMpvPlayback, resetMpvPlaybackForTests } from '../src/lib/mpv-playback.js';
import { createPlayerDom } from './helpers/fake-dom.js';
import { bindComputerLockControls } from '../src/lib/settings.js';
import { emit, getState, normalizeSettings, subscribe } from '../src/lib/state.js';
import { renderComputer } from '../src/modes/computer.js';
import { updateComputerHits } from '../src/modes/library/computer.js';
import { itemPassesFilters } from '../src/modes/library/filter.js';
import { filteredItemsForCurrentView, updateSidebarCounts } from '../src/modes/library/render.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';
import { FakeNodeEl } from './helpers/visualizer-fakes.js';

const role = (node, name) => node.querySelector('[data-role="lock-' + name + '"]');

function submit(form) {
  const event = new Event('submit', { cancelable: true });
  form.dispatchEvent(event);
  assert.ok(event.defaultPrevented, 'the form must never navigate');
}

function setup(t, lock = null) {
  const state = getState();
  const original = state.settings;
  resetComputerMediaLockSessionForTests();
  state.settings = normalizeSettings({ computerMediaLock: lock });
  t.after(() => {
    state.settings = original;
    resetComputerMediaLockSessionForTests();
  });
}

function mountComputer(t, onState = subscribe) {
  const host = new FakeNodeEl();
  host.ownerDocument = {
    createElement(tag) {
      const node = new FakeNodeEl(tag);
      node.remove = () => {
        const index = host.children.indexOf(node);
        if (index >= 0) host.children.splice(index, 1);
      };
      return node;
    },
  };
  const library = {
    getComputerLibrary: () => ({ loaded: true, items: [], folders: [] }),
    subscribeComputerLibrary: () => () => {},
    openComputerLibrary: t.mock.fn(),
    closeComputerLibrary() {},
  };
  // The original cleanup belongs to the first gate, not the remounted view.
  t.after(() => emit('mode-change', 'library'));
  renderComputer(host, { library, appState: () => getState(), onState });
  return { host, library };
}

// Hold the last async step so cancellation always lands before verification commits.
function holdVerification(t) {
  const pending = Promise.withResolvers();
  const derive = t.mock.method(crypto.subtle, 'deriveBits', () => pending.promise);
  return async () => {
    await t.waitFor(() => assert.equal(derive.mock.callCount(), 1));
    pending.resolve(new Uint8Array(32).buffer);
    await new Promise(setImmediate);
  };
}

const testLock = { v: 1, salt: '11'.repeat(16), hash: '00'.repeat(32) };

test('locking during verification invalidates the pending unlock even for the same lock', async t => {
  setup(t, testLock);
  const finish = holdVerification(t);
  const result = unlockComputerMedia('2468', () => getState().settings);
  lockComputerMediaNow();
  await finish();
  assert.equal(await result, false);
  assert.equal(isComputerMediaLocked(getState().settings), true);
});

for (const action of ['cancel', 'dispose', 'replace']) {
  test('Settings cannot commit an outdated unlock after ' + action, async t => {
    setup(t, testLock);
    const root = new FakeNodeEl();
    const dispose = bindComputerLockControls(root);
    t.after(dispose);
    const form = root.querySelector('[data-computer-lock-form]');
    root.querySelector('[data-act="computer-lock-unlock"]').dispatchEvent(new Event('click'));
    role(form, 'current').value = '2468';
    const finish = holdVerification(t);
    submit(form);
    if (action === 'dispose') dispose();
    if (action === 'cancel') form.querySelector('[data-act="computer-lock-cancel"]').dispatchEvent(new Event('click'));
    if (action === 'replace') getState().settings = normalizeSettings({ computerMediaLock: null });
    await finish();
    assert.equal(isComputerMediaLocked({ computerMediaLock: testLock }), true);
  });
}

for (const mode of ['set', 'change', 'remove']) {
  test('Settings ' + mode + ' cannot overwrite a lock changed during hashing', async t => {
    setup(t, mode === 'set' ? null : testLock);
    const root = new FakeNodeEl();
    t.after(bindComputerLockControls(root));
    const form = root.querySelector('[data-computer-lock-form]');
    root.querySelector('[data-act="computer-lock-' + mode + '"]').dispatchEvent(new Event('click'));
    role(form, 'current').value = '2468';
    role(form, 'next').value = role(form, 'confirm').value = '1357';
    const finish = holdVerification(t);
    submit(form);
    const replacement = { ...testLock, hash: '22'.repeat(32) };
    getState().settings = normalizeSettings({ computerMediaLock: replacement });
    await finish();
    assert.deepEqual(getState().settings.computerMediaLock, replacement);
    assert.equal(isComputerMediaLocked(getState().settings), true);
  });
}

test('unmounting the Computer gate cancels a pending unlock', async t => {
  setup(t, testLock);
  const { host, library } = mountComputer(t);
  const gate = host.children[0];
  role(gate, 'input').value = '2468';
  const finish = holdVerification(t);
  submit(role(gate, 'form'));
  emit('mode-change', 'library');
  await finish();
  assert.equal(isComputerMediaLocked(getState().settings), true);
  assert.equal(library.openComputerLibrary.mock.callCount(), 0);
});

test('Computer rejects a wrong PIN and replaces each gate with exactly one browser', async (t) => {
  setup(t, await createComputerMediaLock('2468'));
  const { host, library } = mountComputer(t);
  const children = () => host.children.map(node => node.className);
  assert.deepEqual(children(), ['computer-lock-gate']);
  const gate = host.children[0];
  const input = role(gate, 'input');
  const error = role(gate, 'error');
  input.focus = t.mock.fn();
  input.value = '0000';
  submit(role(gate, 'form'));
  await t.waitFor(() => assert.equal(role(gate, 'submit').disabled, false));
  assert.equal(host.children[0], gate);
  assert.equal(error.hidden, false);
  assert.equal(error.textContent, 'Incorrect PIN or password.');
  assert.equal(input.focus.mock.callCount(), 1);
  assert.equal(input.value, '');
  input.dispatchEvent(new Event('input'));
  assert.equal(error.hidden, true);
  assert.equal(error.textContent, '');

  for (let cycle = 0; cycle < 2; cycle++) {
    if (cycle) {
      host.replaceChildren = undefined; // append-only hosts also support locking
      lockComputerMediaNow();
      assert.deepEqual(children(), ['computer-lock-gate']);
      assert.notEqual(host.children[0], gate);
    }
    const current = host.children[0];
    role(current, 'input').value = '2468';
    submit(role(current, 'form'));
    await t.waitFor(() => assert.equal(isComputerMediaLocked(getState().settings), false));
    assert.deepEqual(children(), ['computer-root']);
    assert.equal(library.openComputerLibrary.mock.callCount(), cycle + 1);
    assert.equal(role(current, 'form').listenerCount, 0);
  }
  emit('mode-change', 'library');
  assert.deepEqual(children(), []);
});

test('Computer also opens after verification when the lock event is not delivered', async (t) => {
  setup(t, await createComputerMediaLock('2468'));
  const { host, library } = mountComputer(t, (name, listener) =>
    name === COMPUTER_LOCK_EVENT ? () => {} : subscribe(name, listener));
  const gate = host.children[0];
  role(gate, 'input').value = '2468';
  submit(role(gate, 'form'));
  await t.waitFor(() => assert.equal(library.openComputerLibrary.mock.callCount(), 1));
  assert.deepEqual(host.children.map(node => node.className), ['computer-root']);
});

test('Settings set/change never flash the gate, and unlock and remove reject duplicate submits', async (t) => {
  setup(t);
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  const { host } = mountComputer(t);
  const browser = host.children[0];
  const root = new FakeNodeEl();
  t.after(bindComputerLockControls(root));
  const button = name => root.querySelector('[data-act="computer-lock-' + name + '"]');
  const click = name => button(name).dispatchEvent(new Event('click'));
  const form = root.querySelector('[data-computer-lock-form]');
  const status = root.querySelector('[data-computer-lock-status]');
  const current = role(form, 'current');
  const save = role(form, 'save');
  const events = [];
  for (const event of ['settings-change', COMPUTER_LOCK_EVENT]) {
    t.after(subscribe(event, () => {
      const { settings } = getState();
      events.push([event, settings.computerMediaLock?.hash, isComputerMediaLocked(settings)]);
    }));
  }
  async function submitTwice() {
    submit(form);
    assert.equal(save.disabled, true, 'disabled before the first await');
    submit(form);
    await t.waitFor(() => assert.equal(save.disabled, false));
  }
  for (const [mode, next] of [['set', '2468'], ['change', 'new password']]) {
    click(mode);
    if (mode === 'change') current.value = '2468';
    role(form, 'next').value = role(form, 'confirm').value = next;
    await submitTwice();
    const { hash } = getState().settings.computerMediaLock;
    assert.deepEqual(events.splice(0), [['settings-change', hash, false], [COMPUTER_LOCK_EVENT, hash, false]]);
    assert.equal(host.children[0], browser, 'the open Computer view survives the save');
    assert.equal(form.hidden, true);
    assert.equal(button('unlock').hidden, true);
  }

  click('now');
  assert.equal(host.children[0].className, 'computer-lock-gate');
  assert.equal(button('unlock').hidden, false);
  assert.equal(button('now').hidden, true);
  assert.match(status.textContent, /Unlock here/);
  click('unlock');
  assert.equal(save.textContent, 'Unlock');
  assert.equal(current.hidden, false);
  assert.equal(role(form, 'next').hidden, true);
  assert.equal(role(form, 'confirm').hidden, true);
  current.focus = t.mock.fn();
  current.value = '2468';
  await submitTwice();
  assert.equal(role(form, 'feedback').textContent, 'Incorrect PIN or password.');
  assert.equal(current.focus.mock.callCount(), 1);
  assert.equal(form.hidden, false);
  events.length = 0;
  current.value = 'new password';
  await submitTwice();
  assert.equal(events.length, 1);
  assert.equal(form.hidden, true);
  assert.equal(current.value, '');
  assert.match(status.textContent, /Unlocked/);
  assert.equal(button('unlock').hidden, true);
  assert.equal(button('now').hidden, false);
  assert.deepEqual(host.children.map(node => node.className), ['computer-root']);

  click('remove');
  current.value = 'new password';
  events.length = 0;
  await submitTwice();
  assert.equal(getState().settings.computerMediaLock, null);
  assert.deepEqual(events.map(([event]) => event), ['settings-change', COMPUTER_LOCK_EVENT]);
  assert.equal(button('set').hidden, false);
});

test('Library hides local favorites, counts and search hits until unlocked, including cached results', async (t) => {
  setup(t, await createComputerMediaLock('2468'));
  const state = getState();
  const previous = { ...view };
  const { favorites } = state;
  const { sidebar } = ui;
  t.after(() => {
    Object.assign(view, previous);
    state.favorites = favorites;
    ui.sidebar = sidebar;
  });
  const local = { id: 'computer:song', source: 'computer', title: 'Song', type: 'audio' };
  const station = { id: 'station', source: 'radio-browser', title: 'Station', type: 'radio' };
  state.favorites = [local, station];
  const count = {};
  ui.sidebar = { querySelectorAll: () => [{
    dataset: { source: 'favorites' },
    querySelector: selector => selector === '[data-role="count"]' ? count : null,
  }] };
  const snapshot = {
    loaded: true, folders: [{ id: 'drive' }], missingFiles: new Set(),
    items: [{ id: 'song', kind: 'audio', title: 'Song', folder: 'drive' }],
  };
  Object.assign(view, { activeSource: 'favorites', query: 'song', computerHits: [local] });
  for (const locked of [true, false, true]) {
    if (!locked) assert.equal(await unlockComputerMedia('2468', state.settings), true);
    else lockComputerMediaNow();
    assert.equal(itemPassesFilters(local), !locked);
    assert.equal(itemPassesFilters(station), true);
    assert.deepEqual(filteredItemsForCurrentView(state.favorites), locked ? [station] : [local, station]);
    assert.equal(updateComputerHits(snapshot), true);
    assert.equal(updateComputerHits(snapshot), false);
    assert.deepEqual(view.computerHits.map(item => item.id), locked ? [] : [local.id]);
    updateSidebarCounts();
    assert.equal(count.textContent, locked ? '1' : '2');
  }
});

test('MPV load and stop share a page token and reload starts a later epoch at sequence one', async t => {
  t.after(resetMpvClientForTests);
  const commands = [];
  const fetchImpl = async (path, { headers, body }) => {
    if (path.endsWith('/session')) return Response.json({ ok: true, data: { token: 'test' } });
    commands.push([JSON.parse(body).action || 'load', headers['X-WorldMedia-Mpv-Client'], headers['X-WorldMedia-Mpv-Seq']]);
    return Response.json({ ok: true, data: {} });
  };
  for (let page = 0; page < 2; page++) {
    resetMpvClientForTests();
    await loadMpvVideo({ item_id: 'a'.repeat(24) }, { fetchImpl });
    await stopMpv({ fetchImpl });
  }
  const first = commands[0][1];
  const next = commands[2][1];
  for (const id of [first, next]) assert.match(id, /^\d+-[a-f0-9]{16}$/);
  assert.ok(Number(next.split('-')[0]) > Number(first.split('-')[0]));
  assert.deepEqual(commands, [
    ['load', first, '1'], ['stop', first, '2'], ['load', next, '1'], ['stop', next, '2'],
  ]);
});

test('stop reaches the server before a dispatched load, with a safety stop for old hosts', async t => {
  for (const legacy of [false, true]) {
    resetMpvClientForTests();
    resetMpvPlaybackForTests();
    const dispatched = Promise.withResolvers();
    const deliver = Promise.withResolvers();
    const received = [];
    let cancelled = 0;
    let loadfiles = 0;
    let playing = false;
    const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
      const ok = data => Response.json({ ok: true, data });
      if (path.endsWith('/session')) return ok({ token: 'test' });
      const seq = Number(options.headers['X-WorldMedia-Mpv-Seq']);
      if (path.endsWith('/load')) {
        dispatched.resolve();
        await deliver.promise;
        received.push(['load', seq]);
        if (!legacy && seq <= cancelled) return ok({ cancelled: true, active: false, playing: false });
        loadfiles++;
        playing = true;
      } else if (JSON.parse(options.body).action === 'stop') {
        received.push(['stop', seq]);
        cancelled = Math.max(cancelled, seq);
        playing = false;
      }
      return ok({ playing });
    });
    const opening = beginMpvPlayback({ payload: { item_id: 'a'.repeat(24) } });
    await dispatched.promise;
    await releaseMpvPlayback();
    deliver.resolve();
    assert.equal(await opening, 'superseded');
    await new Promise(setImmediate);
    assert.deepEqual(received, [['stop', 2], ['load', 1], ...(legacy ? [['stop', 3]] : [])]);
    assert.equal(loadfiles, legacy ? 1 : 0);
    assert.equal(playing, false);
    fetch.mock.restore();
  }
  resetMpvClientForTests();
  resetMpvPlaybackForTests();
});

test('locking immediately interrupts native playback and drops the queued Computer load', async t => {
  setup(t, testLock);
  markComputerMediaUnlocked(testLock);
  const original = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  Object.assign(globalThis, { document: createPlayerDom().document, window: {}, localStorage: {
    getItem: () => null, setItem() {}, removeItem() {},
  } });
  const first = Promise.withResolvers();
  const stopping = Promise.withResolvers();
  let stopCredentials;
  const requests = [];
  const ok = data => Response.json({ ok: true, data });
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path.endsWith('/session')) return ok({ token: 'test' });
    if (path.endsWith('/mpv/status')) return ok({ state: 'ready', embedded_supported: true });
    if (path.endsWith('/player/load') || path.endsWith('/player/control')) {
      const body = JSON.parse(options.body);
      requests.push(body.action || body.item_id);
      if (body.item_id === 'old') await first.promise;
      if (body.action === 'stop') {
        stopCredentials = options.credentials;
        await stopping.promise;
      }
    }
    return ok({});
  });
  const player = await import('../src/lib/player.js');
  player.initPlayer();
  t.after(() => {
    first.resolve();
    stopping.resolve();
    player.stop();
    resetMpvPlaybackForTests();
    resetMpvClientForTests();
    Object.assign(globalThis, original);
  });
  await refreshMpvStatus();
  const inflight = loadMpvVideo({ item_id: 'old' });
  await new Promise(setImmediate);
  const opening = player.playItem(makeComputerItem({ id: 'b'.repeat(24), kind: 'video', ext: 'mkv', title: 'B' }));
  await new Promise(setImmediate);
  assert.equal(getState().currentItem.source, 'computer');
  lockComputerMediaNow();
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['old', 'stop']);
  assert.equal(stopCredentials, 'omit');
  assert.equal(isComputerMediaLocked(getState().settings), true);
  first.resolve();
  await Promise.all([inflight, opening]);
  markComputerMediaUnlocked(testLock);
  const replaced = loadMpvVideo({ item_id: 'replaced' });
  const next = loadMpvVideo({ item_id: 'next' });
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['old', 'stop']);
  stopping.resolve();
  await next;
  assert.deepEqual(await replaced, { active: false, playing: false, cancelled: true });
  assert.deepEqual(requests, ['old', 'stop', 'next']);
  const aborted = new AbortController();
  const skipped = loadMpvVideo({ item_id: 'aborted' }, { signal: aborted.signal });
  aborted.abort();
  assert.deepEqual(await skipped, { active: false, playing: false, cancelled: true });
  assert.equal(requests.length, 3);
});
