import { readSettingsSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeElement, closestTagOrClass } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { NOW_PLAYING_EVENT } from '../src/lib/now-playing.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { bindUpdateCheck, openSettings, restoreSettingsFocus, UPDATE_CHECK_FAILED } from '../src/lib/settings.js';
import {
  getState, initState, loadComputerStars, normalizeComputerFolderLayout,
  normalizeSettings, saveSettings, STORAGE_KEYS, subscribe,
} from '../src/lib/state.js';
import {
  clearCachedUpdateCheck, getCachedUpdateCheck, hasAvailableUpdate,
  runStartupUpdateCheck, setCachedUpdateCheck, subscribeUpdateStatus,
} from '../src/lib/update-status.js';
import { folderArtAnchors, folderTree } from '../src/lib/computer-catalog.js';
import {
  bindComputerSelection, clearComputerDragPayload, createComputerSelection, peekComputerDragPayload,
} from '../src/lib/computer-selection.js';
import { clearComputerQueue, isComputerShuffle, setComputerQueue, setComputerShuffle } from '../src/lib/computer-play.js';
import { mountComputerFileGrid } from '../src/modes/computer-file-grid.js';
import { mountFolderBrowser } from '../src/modes/computer-browse.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';

const settle = () => new Promise(setImmediate);
const fire = (node, type = 'click', extra = {}) => node.dispatchEvent(Object.assign(new Event(type), extra));
const src = node => node.getAttribute('src');
const layoutButton = (group, mode) => group.children.find(btn => btn.dataset.folderLayout === mode);
const pressedLayout = group => group.children.find(btn => btn.getAttribute('aria-pressed') === 'true').dataset.folderLayout;
const change = (select, value) => {
  select.value = value;
  fire(select, 'change');
};

// Both views need real node moves and focus events when virtual rows are reused.
class Element extends FakeElement {
  closest = closestTagOrClass;
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 1024;
  clientHeight = 520;
  style = {
    setProperty(key, value) { this[key] = value; },
    removeProperty(key) { delete this[key]; },
  };
  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }
  get isConnected() { return this.ownerDocument.body?.contains(this); }
  appendChild(child) { return this.insertBefore(child, null); }
  append(...children) { for (const child of children) this.appendChild(child); }
  insertBefore(child, ref) {
    child.remove();
    child.parentElement = this;
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  remove() {
    if (!this.parentElement) return;
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    fire(this, 'focus');
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.closest(selector) === child ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function environment() {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = () => null;
  const win = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  doc.defaultView = win;
  const host = doc.createElement('main');
  doc.body.append(host);
  return { doc, win, host };
}

const logo = '/api/v1/assets/station_logo_000123';
const coverA = '/api/v1/assets/album_cover_000123';
const coverB = '/api/v1/assets/album_cover_000456';
const coverC = '/api/v1/assets/album_cover_000789';

async function radioView(t, placement = 'main', { resolveLogo, decode } = {}) {
  const { doc, win, host } = environment();
  const listeners = new Map();
  const emit = (event, value) => listeners.get(event)?.forEach(fn => fn(value));
  const requests = [];
  const state = {
    playing: true,
    item: { type: 'radio', source: 'radio-browser', id: 'radio-browser:one', title: 'Jazz FM',
      delivery: 'live', stream_kind: 'audio', thumbnail: resolveLogo ? '' : logo },
    settings: {
      nowPlayingSongArt: true, nowPlayingSongArtPlacement: placement,
      nowPlayingBackground: 'cover', nowPlayingCoverLevel: 100, nowPlayingBackgroundBlur: 'sharp',
    },
  };
  const announce = title => {
    state.song = { itemId: state.item.id, title };
    emit(NOW_PLAYING_EVENT, state.song);
    return requests.at(-1);
  };
  const view = mountNowPlaying(host, {
    doc, win, getCurrentItem: () => state.item, getNowPlaying: () => state.song,
    getSettings: () => state.settings, isPlaying: () => state.playing, isAdvancing: () => state.playing,
    getMode: () => 'now-playing', bestStream: () => null, attachBackdrop: null,
    createMeter: () => null, bindSongStar: () => null, customSourceFor: () => '',
    subscribe(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
    fetchSongArtwork(query, { signal }) {
      const pending = Promise.withResolvers();
      requests.push({ ...pending, signal, query });
      return pending.promise;
    },
    async resolveArtwork(song) {
      if (song === state.item && resolveLogo) song.thumbnail = await resolveLogo;
      if (song.thumbnail === 'relay-error') throw new Error('relay');
    },
    async loadImage(img, url) {
      if (url.endsWith('bad_image_000123')) throw new Error('decode');
      if (decode) await decode(url);
      img.setAttribute('src', url);
    },
  });
  t.after(() => view.destroy());
  await settle();
  announce('Miles Davis - So What').resolve(coverA);
  await settle();
  fire(view.parts.artFade, 'animationend');
  return { ...view.parts, announce, emit, state };
}

function assertMain(h, url) {
  assert.equal(src(h.artImg), url);
  assert.equal(src(h.backdropImg), url);
}

test('Song Art holds both cover layers until the next song is ready', async t => {
  const h = await radioView(t);
  const pending = h.announce('Nina Simone - Sinnerman');
  await settle();
  assertMain(h, coverA);
  pending.resolve(coverB);
  await settle();
  assertMain(h, coverB);
  assert.equal(src(h.artFade), coverA);
  assert.equal(h.artFade.hidden, false);
});

for (const failure of [null, 'fetch-error', 'relay-error', 'invalid-url', '/api/v1/assets/bad_image_000123']) {
  test('Song Art returns to the station only after a failed lookup - ' + failure, async t => {
    const h = await radioView(t);
    const request = h.announce('Nina Simone - Sinnerman');
    assertMain(h, coverA);
    if (failure === 'fetch-error') request.reject(new Error('offline'));
    else request.resolve(failure);
    await settle();
    assertMain(h, logo);
    assert.equal(src(h.artFade), coverA);
  });
}

test('A late station logo decodes behind Song A and Song B without clearing either layer', async t => {
  const relay = Promise.withResolvers();
  const station = Promise.withResolvers();
  const song = Promise.withResolvers();
  const loads = [];
  const h = await radioView(t, 'main', {
    resolveLogo: relay.promise,
    decode(url) {
      loads.push(url);
      if (url === logo) return station.promise;
      if (url === coverB) return song.promise;
    },
  });
  assertMain(h, coverA);
  const writes = [];
  for (const node of [h.artImg, h.backdropImg]) {
    for (const method of ['setAttribute', 'removeAttribute']) {
      const original = node[method].bind(node);
      node[method] = (name, value) => {
        if (name === 'src') writes.push(value);
        return original(name, value);
      };
    }
  }
  relay.resolve(logo);
  await settle();
  assert.equal(loads.at(-1), logo);
  h.announce('Nina Simone - Sinnerman').resolve(coverB);
  await settle();
  assert.equal(loads.at(-1), coverB);
  assertMain(h, coverA);
  station.resolve();
  await settle();
  assertMain(h, coverA);
  song.resolve();
  await settle();
  assertMain(h, coverB);
  assert.equal(src(h.artFade), coverA);
  assert.ok(writes.every(url => url === coverA || url === coverB));
  h.announce('Ella Fitzgerald - Blue Skies').resolve(null);
  await settle();
  assertMain(h, logo);
});

test('An aborted lookup cannot interrupt the fade from Song A to Song C', async t => {
  const h = await radioView(t);
  const second = h.announce('Nina Simone - Sinnerman');
  const third = h.announce('Ella Fitzgerald - Blue Skies');
  assert.equal(second.signal.aborted, true);
  assertMain(h, coverA);
  second.reject(new Error('late failure'));
  await settle();
  assertMain(h, coverA);
  third.resolve(coverC);
  await settle();
  assertMain(h, coverC);
  assert.equal(src(h.artFade), coverA);
});

test('Beside info keeps the song box visible through replacement and hides for a miss', async t => {
  const h = await radioView(t, 'side');
  assert.ok(h.songArtBox.classList.contains('is-entering'));
  const request = h.announce('Nina Simone - Sinnerman');
  assert.equal(h.songArtBox.hidden, false);
  assert.equal(src(h.songArtImg), coverA);
  request.resolve(coverB);
  await settle();
  assert.equal(src(h.songArtImg), coverB);
  assert.equal(h.songArtBox.hidden, false);
  assert.equal(h.songArtBox.classList.contains('is-entering'), false);
  assert.equal(src(h.songArtFade), coverA);
  assert.equal(h.songArtFade.hidden, false);
  assert.ok(h.songArtFade.classList.contains('is-fading'));
  fire(h.songArtFade, 'animationend');
  assert.equal(h.songArtFade.hidden, true);
  assert.equal(src(h.songArtFade), null);
  assertMain(h, logo);
  const missing = h.announce('Ella Fitzgerald - Blue Skies');
  assert.equal(h.songArtBox.hidden, false);
  missing.resolve(null);
  await settle();
  assert.equal(h.songArtBox.hidden, true);
});

for (const action of ['station', 'pause', 'disable', 'clear']) {
  test('A pending cover is discarded immediately on ' + action, async t => {
    const h = await radioView(t);
    const pending = h.announce('Nina Simone - Sinnerman');
    assertMain(h, coverA);
    if (action === 'station') {
      h.state.item = { ...h.state.item, id: 'radio-browser:two', thumbnail: '/api/v1/assets/station_logo_000456' };
      h.emit('current-item', h.state.item);
      assertMain(h, null);
    } else {
      if (action === 'pause') {
        h.state.playing = false;
        h.emit('playing-change', false);
      } else if (action === 'disable') {
        h.state.settings.nowPlayingSongArt = false;
        h.emit('settings-change', h.state.settings);
      } else h.announce('');
      assertMain(h, logo);
    }
    assert.equal(pending.signal.aborted, true);
    pending.resolve(coverB);
    await settle();
    assertMain(h, h.state.item.thumbnail);
  });
}

const release = {
  current_version: '1.0', latest_version: '1.1', update_available: true, can_self_update: true,
};
const upToDate = { ...release, latest_version: '1.0', update_available: false };

test('Startup checks require an explicit opt-in and cache one result per session', async t => {
  assert.equal(normalizeSettings().checkUpdatesOnStartup, false);
  for (const value of [true, false, 'true', 1]) {
    assert.equal(normalizeSettings({ checkUpdatesOnStartup: value }).checkUpdatesOnStartup, value === true);
  }
  clearCachedUpdateCheck();
  const updates = [];
  const unsubscribe = subscribeUpdateStatus(entry => updates.push(entry));
  t.after(() => { unsubscribe(); clearCachedUpdateCheck(); });
  const pending = Promise.withResolvers();
  const check = t.mock.fn(() => pending.promise);
  assert.equal(await runStartupUpdateCheck({ check }), null);
  assert.equal(await runStartupUpdateCheck({ check, isEnabled: () => false }), null);
  assert.equal(check.mock.callCount(), 0);
  const options = { isEnabled: () => true, check };
  const first = runStartupUpdateCheck(options);
  assert.equal(runStartupUpdateCheck(options), first);
  pending.resolve(release);
  assert.equal(await first, release);
  assert.equal(await runStartupUpdateCheck(options), release);
  assert.equal(check.mock.callCount(), 1);
  assert.equal(getCachedUpdateCheck().result, release);
  assert.ok(Number.isFinite(getCachedUpdateCheck().checkedAt));
  assert.equal(hasAvailableUpdate(), true);
  assert.deepEqual(updates, [getCachedUpdateCheck()]);
  assert.equal(setCachedUpdateCheck({ latest_version: '  ' }), null);
  assert.equal(hasAvailableUpdate(), true);
  setCachedUpdateCheck(upToDate);
  assert.equal(hasAvailableUpdate(), false);
  clearCachedUpdateCheck();
  assert.equal(updates.at(-1), null);
  unsubscribe();
  setCachedUpdateCheck(release);
  assert.equal(updates.length, 3);
});

test('Startup errors, invalid responses, aborts and resets leave no stale result', async () => {
  clearCachedUpdateCheck();
  const isEnabled = () => true;
  for (const check of [() => { throw new Error('offline'); }, async () => ({}), async () => null]) {
    assert.equal(await runStartupUpdateCheck({ isEnabled, check }), null);
    assert.equal(getCachedUpdateCheck(), null);
  }
  for (const reset of [false, true]) {
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    const result = runStartupUpdateCheck({ isEnabled, signal: controller.signal, check: () => pending.promise });
    await settle();
    if (reset) clearCachedUpdateCheck();
    else controller.abort();
    pending.resolve(release);
    assert.equal(await result, null);
    assert.equal(getCachedUpdateCheck(), null);
  }
});

test('Startup publishes into idle Settings and shares a manual check, then a failure clears both surfaces', async t => {
  clearCachedUpdateCheck();
  const badges = [];
  const unsubscribe = subscribeUpdateStatus(entry => badges.push(hasAvailableUpdate(entry)));
  const button = new FakeElement();
  const installButton = new FakeElement();
  const status = new FakeElement();
  const link = new FakeElement();
  const manual = t.mock.fn(async () => { throw new Error('offline'); });
  const pending = Promise.withResolvers();
  const startup = runStartupUpdateCheck({ isEnabled: () => true, check: () => pending.promise });
  const ctl = bindUpdateCheck({
    button, status, link, installButton, check: manual, subscribeCheck: subscribeUpdateStatus,
    onCheckError: clearCachedUpdateCheck,
  });
  t.after(() => { ctl.destroy(); unsubscribe(); clearCachedUpdateCheck(); });
  pending.resolve(release);
  await startup;
  assert.equal(installButton.textContent, 'Update to v1.1');
  assert.equal(installButton.hidden, false);
  assert.deepEqual(badges, [true]);
  clearCachedUpdateCheck();
  const shared = Promise.withResolvers();
  const request = runStartupUpdateCheck({ isEnabled: () => true, check: () => shared.promise });
  const joined = ctl.run();
  assert.equal(manual.mock.callCount(), 0);
  shared.resolve({ ...release, latest_version: '1.2' });
  await Promise.all([joined, request]);
  assert.equal(installButton.textContent, 'Update to v1.2');
  assert.deepEqual(badges, [true, false, true]);
  await ctl.run();
  assert.equal(manual.mock.callCount(), 1);
  assert.equal(status.textContent, UPDATE_CHECK_FAILED);
  assert.equal(installButton.hidden, true);
  assert.equal(link.hidden, true);
  assert.equal(badges.at(-1), false);
  assert.equal(getCachedUpdateCheck(), null);
  ctl.destroy();
  setCachedUpdateCheck(release);
  assert.equal(status.textContent, UPDATE_CHECK_FAILED);
});

test('Closing Settings leaves the startup caller attached and superseded checks cannot clear a newer result', async t => {
  clearCachedUpdateCheck();
  t.after(clearCachedUpdateCheck);
  const pending = Promise.withResolvers();
  let transport;
  const first = runStartupUpdateCheck({ isEnabled: () => true, check: ({ signal }) => {
    transport = signal;
    return pending.promise;
  } });
  const bind = check => bindUpdateCheck({
    button: new FakeElement(), status: new FakeElement(), check, onCheckError: clearCachedUpdateCheck,
  });
  const ctl = bind();
  const joined = ctl.run();
  ctl.destroy();
  await joined;
  assert.equal(transport.aborted, false);
  pending.resolve(release);
  assert.equal(await first, release);
  const late = Promise.withResolvers();
  const old = bind(() => late.promise);
  const stale = old.run();
  clearCachedUpdateCheck();
  await runStartupUpdateCheck({ isEnabled: () => true, check: async () => upToDate });
  late.reject(new Error('too late'));
  await stale;
  assert.equal(getCachedUpdateCheck().result, upToDate);
  old.destroy();
});

for (const [phase, expected] of [
  ['downloading', /Downloading/], ['verifying', /Verifying/], ['ready', /verified and ready/],
  ['applying', /Restarting/], ['error', /Automatic update failed/], ['cancelled', /cancelled/],
  ['idle', /Update available/], ['unavailable', /Update available/],
]) {
  test('Cached install action waits for initial status - ' + phase, async t => {
    const pending = Promise.withResolvers();
    const installButton = new FakeElement();
    const status = new FakeElement();
    const startDownload = t.mock.fn();
    const ctl = bindUpdateCheck({
      button: new FakeElement(), status, installButton, initialCheck: release,
      getStatus: () => pending.promise, startDownload, setTimer: () => 1, clearTimer() {},
    });
    t.after(() => ctl.destroy());
    assert.equal(installButton.disabled, true);
    const refreshing = ctl.refresh();
    assert.equal(installButton.hidden, true);
    await ctl.download();
    assert.equal(startDownload.mock.callCount(), 0);
    if (phase === 'unavailable') pending.reject(new Error('offline'));
    else pending.resolve({ phase, version: '1.1', ready: phase === 'applying' });
    await refreshing;
    assert.match(status.textContent, expected);
    if (['downloading', 'verifying', 'applying'].includes(phase)) assert.equal(installButton.hidden, true);
    else {
      assert.equal(installButton.hidden, false);
      assert.equal(installButton.disabled, false);
      assert.equal(installButton.textContent, phase === 'ready' ? 'Restart & install v1.1' : 'Update to v1.1');
    }
  });
}

for (const phase of ['error', 'cancelled']) {
  test('Retry uses the cached release after a stale download status of ' + phase, async t => {
    const installButton = new FakeElement();
    const status = new FakeElement();
    const startDownload = t.mock.fn(async () => ({ phase: 'downloading', running: true }));
    const ctl = bindUpdateCheck({
      button: new FakeElement(), status, installButton, initialCheck: { ...release, latest_version: '2.0' },
      getStatus: async () => ({ phase, version: '1.1' }), startDownload, setTimer: () => 1, clearTimer() {},
    });
    t.after(() => ctl.destroy());
    await ctl.refresh();
    assert.equal(installButton.hidden, false);
    assert.equal(installButton.textContent, 'Update to v2.0');
    fire(installButton);
    assert.equal(status.textContent, 'Starting download for v2.0...');
    await settle();
    assert.deepEqual(startDownload.mock.calls[0].arguments, ['2.0']);
    assert.match(status.textContent, /^Downloading v2\.0/);
  });
}

test('Verification and restart use the staged version even when the cached release differs', async t => {
  const status = new FakeElement();
  const installButton = new FakeElement();
  let phase = 'verifying';
  const applyUpdate = t.mock.fn(async () => ({ phase: 'applying' }));
  const ctl = bindUpdateCheck({
    button: new FakeElement(), status, installButton, initialCheck: { ...release, latest_version: '2.1' },
    getStatus: async () => ({ phase, version: '2.0' }), check: async () => null, applyUpdate,
    setTimer: () => 1, clearTimer() {},
  });
  t.after(() => { ctl.destroy(); clearCachedUpdateCheck(); });
  await ctl.refresh();
  assert.match(status.textContent, /Verifying.*v2\.0/);
  phase = 'ready';
  await ctl.refresh();
  await ctl.run();
  fire(installButton);
  await settle();
  assert.equal(applyUpdate.mock.callCount(), 1);
  assert.match(status.textContent, /Restarting to install v2\.0/);
});

test('Manual checks keep a verified update until a newer release can be downloaded', async t => {
  const button = new FakeElement();
  const installButton = new FakeElement();
  const status = new FakeElement();
  let pending;
  const ctl = bindUpdateCheck({
    button, installButton, status, check: () => pending.promise,
    getStatus: async () => ({ phase: 'ready', version: '2.0' }),
  });
  t.after(() => { ctl.destroy(); clearCachedUpdateCheck(); });
  await ctl.refresh();
  for (const result of [
    { ...release, latest_version: '2.0' },
    { ...upToDate, latest_version: '2.0' },
    null,
    { ...release, latest_version: '2.1', can_self_update: false },
    { ...release, latest_version: '2.1' },
  ]) {
    pending = Promise.withResolvers();
    fire(button);
    assert.equal(installButton.hidden, false);
    assert.equal(installButton.textContent, 'Restart & install v2.0');
    if (result) pending.resolve(result);
    else pending.reject(new Error('offline'));
    await settle();
    assert.equal(installButton.hidden, false);
    assert.equal(installButton.disabled, false);
    if (result?.latest_version === '2.1' && result.can_self_update) {
      assert.equal(installButton.textContent, 'Update to v2.1');
    } else {
      assert.equal(installButton.textContent, 'Restart & install v2.0');
      assert.match(status.textContent, /v2\.0.*verified and ready/);
    }
  }
});

test('Manual checks supersede a verified update only with a numerically newer release', async t => {
  t.after(clearCachedUpdateCheck);
  for (const [version, olderOrEqual, newer] of [
    ['2.1', ['2.0', 'V2.1.0.0+build', 'v2.1-rc', '2.2.invalid'], '2.2'],
    ['0.2.99', ['0.2.98'], '0.2.100'],
  ]) {
    const installButton = new FakeElement();
    let latest;
    const ctl = bindUpdateCheck({
      button: new FakeElement(), status: new FakeElement(), installButton,
      getStatus: async () => ({ phase: 'ready', version }),
      check: async () => ({ ...release, latest_version: latest }),
    });
    t.after(() => ctl.destroy());
    await ctl.refresh();
    for (const candidate of olderOrEqual) {
      latest = candidate;
      await ctl.run();
      assert.equal(installButton.textContent, 'Restart & install v' + version, latest);
      assert.equal(installButton.hidden, false);
      assert.equal(installButton.disabled, false);
    }
    latest = newer;
    await ctl.run();
    assert.equal(installButton.textContent, 'Update to v' + newer);
  }
});

test('Cached release hydrates Settings, manual results update the badge, active installs take priority', async t => {
  const button = new FakeElement();
  const installButton = new FakeElement();
  const status = new FakeElement();
  const progress = new FakeElement();
  let phase = 'idle';
  const onCheckResult = t.mock.fn(setCachedUpdateCheck);
  const binding = bindUpdateCheck({
    button, status, installButton, progress, initialCheck: release, onCheckResult,
    check: async () => upToDate, getStatus: async () => ({ phase, version: '1.2', running: phase === 'downloading' }),
    setTimer: () => 1, clearTimer() {},
  });
  t.after(() => { binding.destroy(); clearCachedUpdateCheck(); });
  assert.match(status.textContent, /^Update available: v1\.1/);
  assert.equal(installButton.textContent, 'Update to v1.1');
  assert.equal(installButton.hidden, false);
  assert.equal(onCheckResult.mock.callCount(), 0);
  await binding.run();
  assert.equal(onCheckResult.mock.callCount(), 1);
  assert.equal(getCachedUpdateCheck().result, upToDate);
  assert.equal(hasAvailableUpdate(), false);
  assert.equal(installButton.hidden, true);
  binding.hydrate(release);
  phase = 'downloading';
  await binding.refresh();
  binding.hydrate(release);
  assert.match(status.textContent, /Downloading v1\.2/);
  assert.equal(progress.hidden, false);
  phase = 'ready';
  await binding.refresh();
  assert.equal(installButton.textContent, 'Restart & install v1.2');
  phase = 'applying';
  await binding.refresh();
  assert.match(status.textContent, /Restarting to install/);
});

test('Update button preserves four topbar icons and focuses the available Settings action', t => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const settings = readSettingsSourceSync();
  assert.match(settings, /data-field="checkUpdatesOnStartup"/);
  assert.match(settings, /data-settings-updates/);
  const tools = read('../src/index.html').split('<div class="topbar-tools">')[1].split('</header>')[0];
  assert.match(tools, /id="update-available-btn"[^>]*hidden>[\s\S]*?<\/button>\s*<button id="settings-btn"/);
  assert.equal([...tools.matchAll(/<svg[^>]*width="20" height="20"/g)].length, 4);
  const previous = globalThis.document;
  t.after(() => { globalThis.document = previous; });
  const install = { focus: t.mock.fn() };
  const check = { focus: t.mock.fn() };
  const row = { scrollIntoView: t.mock.fn() };
  const modal = { querySelector: selector => ({
    '[data-settings-updates]': row, '#setting-update-install': install, '[data-act="check-updates"]': check,
  })[selector] };
  globalThis.document = { getElementById: () => ({ querySelector: () => modal }) };
  openSettings({ focusUpdates: true });
  assert.equal(install.focus.mock.callCount(), 1);
  install.disabled = true;
  openSettings({ focusUpdates: true });
  assert.equal(check.focus.mock.callCount(), 1);
  assert.equal(row.scrollIntoView.mock.callCount(), 2);
});

test('Update focus skips disabled actions and returns to Settings when the badge disappears', t => {
  const previous = globalThis.document;
  t.after(() => { globalThis.document = previous; });
  const { doc, host } = environment();
  globalThis.document = doc;
  const nodes = {};
  for (const selector of ['settings-btn', 'update-available-btn', '[data-act="check-updates"]',
    '#setting-update-cancel', '#setting-check-updates-startup']) {
    nodes[selector] = doc.createElement('button');
    host.append(nodes[selector]);
  }
  const modal = { querySelector: selector => nodes[selector] };
  doc.getElementById = id => id === 'modal-host' ? { querySelector: () => modal } : nodes[id];
  nodes['[data-act="check-updates"]'].disabled = true;
  openSettings({ focusUpdates: true });
  assert.equal(doc.activeElement, nodes['#setting-update-cancel']);
  nodes['#setting-update-cancel'].hidden = true;
  openSettings({ focusUpdates: true });
  assert.equal(doc.activeElement, nodes['#setting-check-updates-startup']);
  const opener = nodes['update-available-btn'];
  restoreSettingsFocus(opener);
  assert.equal(doc.activeElement, opener);
  opener.hidden = true;
  restoreSettingsFocus(opener);
  assert.equal(doc.activeElement, nodes['settings-btn']);
});

test('Settings restores focus to the settings button when CSS hides the update badge', t => {
  const previous = globalThis.document;
  t.after(() => { globalThis.document = previous; });
  const { doc, win, host } = environment();
  globalThis.document = doc;
  const settings = doc.createElement('button');
  const badge = doc.createElement('button');
  const wrap = doc.createElement('div');
  host.append(settings, wrap);
  wrap.append(badge);
  doc.getElementById = id => id === 'settings-btn' ? settings : null;
  win.getComputedStyle = node => node === badge && win.innerWidth <= 360 ? { display: 'none' } : node.style;
  restoreSettingsFocus(badge);
  assert.equal(doc.activeElement, badge);
  win.innerWidth = 360;
  restoreSettingsFocus(badge);
  assert.ok(doc.activeElement === settings);
  win.innerWidth = 800;
  wrap.style.visibility = 'hidden';
  restoreSettingsFocus(badge);
  assert.ok(doc.activeElement === settings);
});

const folders = [{ id: 'movies', path: 'D:\\Movies', available: true }];
const videos = [
  ['one', 'Drama/Box Set/Part One'], ['two', 'Drama/Box Set/Part Two'], ['three', 'Drama/Series/Pilot'],
  ['a', 'Drama/Zebra'], ['b', 'Drama/Alpha'], ['c', 'Drama/Midnight'],
].map(([id, path], index) => ({
  id, kind: 'video', folder: 'movies', rel: path + '.mp4', title: path.split('/').at(-1),
  ext: 'mp4', year: 2020 - index, duration: 300, size: 40000, height: 720, has_cover: true,
}));

function browser(t, fileView, folderLayout, { saved, files = videos } = {}) {
  const { host, doc, win } = environment();
  const tree = folderTree(folders, files);
  const anchors = folderArtAnchors(files);
  for (const [key, directory] of tree.nodes) directory.artEntryId = anchors.get(key);
  const folder = [...tree.roots[0].children.values()][0];
  const open = t.mock.fn();
  const play = t.mock.fn();
  const loadImage = t.mock.fn(async () => {});
  const screen = mountFolderBrowser(host, tree, folder, {
    kind: 'videos', fileView, folderLayout, saved, open, play, loadImage, onRenameFolder() {},
    onBack() {}, currentId: () => 'computer:b', technical: () => false, windowOptions: { win }, empty: () => '',
  });
  t.after(() => screen.destroy());
  const all = cls => host.querySelectorAll('.' + cls);
  const first = cls => all(cls)[0];
  return { host, doc, open, play, loadImage, screen, all, first, folder,
    cards: () => all('computer-album-card'), titles: () => all('computer-card-title').map(n => n.textContent),
    grid: first('computer-album-scroll'), strip: first('computer-folder-strip'),
    layout: first('computer-folder-layout-switch') };
}

test('Folder layouts default to inline and persist only supported values', () => {
  for (const value of [undefined, null, 'bogus', 'inline', 'compact', 'cards']) {
    const expected = ['compact', 'cards'].includes(value) ? value : 'inline';
    assert.equal(normalizeComputerFolderLayout(value), expected);
    assert.equal(normalizeSettings({ computerFolderLayout: value }).computerFolderLayout, expected);
  }
});

for (const mode of ['grid', 'large']) {
  test(mode + ' keeps folders first and playback, sorting, selection and drag file-safe', async t => {
    const selection = createComputerSelection();
    t.after(bindComputerSelection(selection));
    t.after(clearComputerDragPayload);
    const b = browser(t, mode);
    assert.equal(b.grid.hidden, true);
    assert.equal(b.strip.hidden, true);
    assert.equal(pressedLayout(b.layout), 'inline');
    assert.equal(b.layout.hidden, false);
    assert.deepEqual(b.titles().slice(0, 2), ['Box Set', 'Series']);
    assert.equal(b.all('is-folder-card').length, 2);
    assert.equal(b.all('computer-folder-emblem').length, 2);
    assert.equal(b.all('is-playing').length, 1);
    await settle();
    const loads = b.loadImage.mock.calls.map(call => call.arguments);
    assert.equal(loads.filter(([, , opts]) => opts.folderArtKey).length, 2);
    assert.equal(loads.filter(([, , opts]) => !opts.folderArtKey).length, 3);
    const sort = b.first('computer-file-sort-select');
    change(sort, sort.children.find(opt => opt.textContent === 'Title').value);
    assert.deepEqual(b.titles(), ['Box Set', 'Series', 'Alpha', 'Midnight', 'Zebra']);
    fire(b.first('computer-file-sort-dir'));
    assert.deepEqual(b.titles(), ['Box Set', 'Series', 'Zebra', 'Midnight', 'Alpha']);
    fire(b.first('computer-file-sort-dir'));
    fire(b.cards()[2]);
    assert.equal(b.play.mock.calls[0].arguments[1], 0);
    assert.deepEqual(b.play.mock.calls[0].arguments[0].map(e => e.id), ['b', 'c', 'a']);
    fire(b.cards()[3]);
    assert.equal(b.play.mock.calls[1].arguments[1], 1);
    fire(b.cards()[2], 'click', { ctrlKey: true });
    fire(b.cards()[4], 'click', { shiftKey: true });
    assert.deepEqual(selection.keys(), ['b', 'c', 'a']);
    assert.equal(b.all('is-multi-selected').length, 3);
    fire(b.cards()[0], 'dragstart');
    assert.deepEqual(peekComputerDragPayload().items.map(item => item.ref), ['one', 'two']);
    assert.equal(selection.size(), 3);
    b.cards()[0].focus();
    const key = [...b.folder.children.values()][0].key;
    assert.equal(b.screen.location().part, 'folders');
    assert.equal(b.screen.location().key, key);
    fire(b.cards()[0], 'click', { ctrlKey: true });
    assert.equal(selection.size(), 0);
    assert.equal(b.play.mock.callCount(), 2);
    const [type, opened, saved] = b.open.mock.calls[0].arguments;
    assert.equal(type, 'folder');
    assert.equal(opened, key);
    const back = browser(t, mode, 'inline', { saved });
    assert.equal(back.doc.activeElement, back.cards()[0]);
    assert.deepEqual(back.titles(), b.titles());
    b.screen.updateQuery('Midnight');
    assert.deepEqual(b.titles(), ['Midnight']);
    assert.equal(b.layout.hidden, true);
    assert.equal(b.strip.hidden, true);
  });
}

for (const [mode, layout] of [['list', 'inline'], ['list', 'compact'], ['grid', 'compact'], ['large', 'compact']]) {
  test(mode + ' / ' + layout + ' opens and restores chips and switches back to classic cards', t => {
    const b = browser(t, mode, layout);
    assert.equal(b.grid.hidden, true);
    assert.equal(b.strip.hidden, false);
    const chip = b.first('computer-folder-chip');
    assert.equal(b.all('computer-folder-chip').length, 2);
    assert.ok(chip.querySelector('svg'));
    assert.equal(b.first('computer-folder-chip-title').textContent, 'Box Set');
    assert.equal(b.first('computer-folder-chip-count').textContent, '2 videos');
    assert.ok(chip.parentElement.querySelector('.computer-star'));
    assert.ok(chip.parentElement.querySelector('.computer-folder-rename'));
    fire(chip);
    const saved = b.open.mock.calls[0].arguments[2];
    assert.equal(saved.part, 'folders');
    assert.equal(saved.key, chip.dataset.folderKey);
    const back = browser(t, mode, layout, { saved });
    assert.equal(back.doc.activeElement, back.first('computer-folder-chip'));
    fire(layoutButton(b.layout, 'cards'));
    assert.equal(b.strip.hidden, true);
    assert.equal(b.grid.hidden, false);
    assert.equal(b.grid.querySelectorAll('.computer-album-card').length, 2);
    fire(b.cards()[1]);
    const classic = browser(t, mode, 'cards', { saved: b.open.mock.calls[1].arguments[2] });
    assert.equal(classic.doc.activeElement, classic.cards()[1]);
    assert.equal(b.play.mock.callCount(), 0);
  });
}

test('Folders without direct files always use full cards and hide layout controls', t => {
  for (const layout of ['inline', 'compact', 'cards']) {
    const b = browser(t, 'grid', layout, { files: videos.slice(0, 3) });
    assert.equal(b.layout.hidden, true);
    assert.equal(b.grid.hidden, false);
    assert.equal(b.strip.hidden, true);
    assert.equal(b.first('computer-file-grid-wrap').hidden, true);
    assert.deepEqual(b.titles(), ['Box Set', 'Series']);
  }
});

function rescan(b, files) {
  const tree = folderTree(folders, files);
  const folder = tree.nodes.get(b.folder.key);
  b.screen.updateData(tree, '', b.screen.captureAnchor(), { reuse: true, folder });
}

test('A rescan keeps compact chip focus, actions and rename anchor until removal or hide', t => {
  const b = browser(t, 'grid', 'compact');
  const chip = b.first('computer-folder-chip');
  const key = chip.dataset.folderKey;
  const rename = chip.parentElement.querySelector('.computer-folder-rename');
  const star = chip.parentElement.querySelector('.computer-star');
  const eq = chip.parentElement.querySelector('.computer-eq');
  assert.equal(eq.title, 'Pin EQ to Box Set');
  chip.focus();
  const more = [...videos, { ...videos[0], id: 'zero', rel: 'Drama/Action/Film.mp4' },
    { ...videos[1], id: 'extra', rel: 'Drama/Box Set/Bonus.mp4' }];
  rescan(b, more);
  assert.equal(b.doc.activeElement, chip);
  assert.equal(b.all('computer-folder-chip')[1], chip);
  assert.equal(b.screen.location().key, key);
  assert.equal(b.screen.captureAnchor().part, 'folders');
  assert.equal(chip.querySelector('.computer-folder-chip-count').textContent, '3 videos');
  assert.equal(chip.parentElement.querySelector('.computer-eq'), eq);
  assert.equal(chip.parentElement.querySelector('.computer-star'), star);
  fire(chip);
  assert.equal(b.open.mock.calls[0].arguments[2].index, 1);
  fire(rename);
  const popover = () => b.doc.querySelector('.computer-rename-popover');
  const original = popover();
  assert.ok(original);
  rescan(b, videos);
  assert.equal(popover(), original);
  assert.ok(rename.isConnected);
  rescan(b, videos.slice(2));
  assert.equal(popover(), null);
  assert.equal(chip.isConnected, false);
  fire(b.strip.querySelector('.computer-folder-rename'));
  assert.ok(popover());
  fire(layoutButton(b.layout, 'inline'));
  assert.equal(popover(), null);
});

for (const layout of ['inline', 'cards']) {
  test('Folder rename closes on rescan removal or a layout switch in ' + layout, t => {
    const b = browser(t, 'grid', layout);
    const popover = () => b.doc.querySelector('.computer-rename-popover');
    fire(b.first('computer-folder-rename'));
    assert.ok(popover());
    rescan(b, videos.slice(2));
    assert.ok(!popover());
    fire(b.first('computer-folder-rename'));
    assert.ok(popover());
    b.screen.setFolderLayout('compact');
    assert.ok(!popover());
    fire(b.all('btn').find(node => node.textContent === 'Rename'));
    const headerPopover = popover();
    assert.ok(headerPopover);
    b.screen.setFolderLayout(layout);
    assert.ok(popover() === headerPopover);
  });
}

test('Virtual scrolling closes folder rename when its card leaves the inline or top grid', async t => {
  const files = Array.from({ length: 90 }, (_, i) => ({
    ...videos[0], id: 'sub-' + i, rel: 'Drama/Folder ' + (i + 1) + '/Film.mp4',
  }));
  files.push(videos[3]);
  for (const layout of ['inline', 'cards']) {
    const b = browser(t, 'grid', layout, { files });
    const viewport = b.screen.alphaList.viewport;
    const rename = b.first('computer-folder-rename');
    assert.ok(viewport.contains(rename), layout);
    fire(rename);
    assert.ok(b.doc.querySelector('.computer-rename-popover'), layout);
    async function scrollTo(top) {
      viewport.scrollTop = top;
      fire(viewport, 'scroll');
      await new Promise(resolve => b.doc.defaultView.requestAnimationFrame(resolve));
    }
    await scrollTo(1);
    assert.ok(b.doc.querySelector('.computer-rename-popover'), layout);
    await scrollTo(parseFloat(viewport.querySelector('.computer-grid-space').style.height) * 0.75);
    assert.equal(rename.isConnected, false, layout);
    assert.ok(!b.doc.querySelector('.computer-rename-popover'), layout);
  }
});

test('Only matching compact and inline folders show shuffle, and removed chips unsubscribe', t => {
  const previous = isComputerShuffle();
  t.after(() => { clearComputerQueue(); setComputerShuffle(previous); });
  const b = browser(t, 'grid', 'compact');
  const chip = b.first('computer-folder-chip');
  const scope = { kind: 'folder', key: 'folder:' + chip.dataset.folderKey };
  const shuffle = () => setComputerQueue({ entries: videos, index: 0, scope, shuffled: true });
  shuffle();
  b.screen.syncShuffle();
  assert.equal(chip.getAttribute('aria-description'), 'Shuffling Box Set');
  assert.equal(b.all('computer-shuffle-indicator').length, 1);
  fire(layoutButton(b.layout, 'inline'));
  assert.equal(chip.getAttribute('aria-description'), null);
  assert.equal(b.first('is-folder-card').getAttribute('aria-description'), 'Shuffling Box Set');
  assert.equal(b.all('computer-shuffle-indicator').length, 1);
  clearComputerQueue();
  assert.equal(b.all('computer-shuffle-indicator').length, 0);
  shuffle();
  b.screen.syncShuffle();
  assert.equal(b.all('computer-shuffle-indicator').length, 1);
  assert.equal(chip.querySelector('.computer-shuffle-indicator'), null);
});

test('Inline rescans retain a file scroll anchor as leading folders change', t => {
  const files = Array.from({ length: 100 }, (_, i) => ({
    ...videos[3], id: 'movie-' + i, rel: 'Drama/Film ' + i + '.mp4',
  }));
  const b = browser(t, 'grid', 'inline', { files: [...videos, ...files] });
  b.screen.alphaList.scrollToIndex(50);
  const { anchorKey, anchorOffset } = b.screen.captureAnchor();
  const extra = Array.from({ length: 10 }, (_, i) => ({
    ...videos[0], id: 'new-' + i, rel: 'Drama/Extra ' + i + '/Bonus.mp4',
  }));
  rescan(b, [...videos, ...files, ...extra]);
  assert.equal(b.screen.captureAnchor().anchorKey, anchorKey);
  assert.equal(b.screen.captureAnchor().anchorOffset, anchorOffset);
});

test('Reorder skips folder targets and returns file-relative indices on either half of a card', t => {
  const { host, win } = environment();
  const dropped = [];
  const grid = mountComputerFileGrid(host, {
    label: 'Reorder', isVideo: true, windowOptions: { win }, loadImage: async () => {},
    reorderDrop: { read: () => ({}), accepts: () => true, onDrop: (_, index) => dropped.push(index) },
  });
  t.after(() => grid.destroy());
  const leading = [{ key: 'a', title: 'First' }, { key: 'b', title: 'Second' }];
  const files = Array.from({ length: 60 }, (_, i) => ({ ...videos[3], id: 'video-' + i }));
  grid.update(files, null, 0, null, leading);
  function drag(target, type, clientX = 10) {
    const event = new Event(type, { cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    Object.assign(event, { clientX, dataTransfer: {} });
    grid.viewport.dispatchEvent(event);
    return event.defaultPrevented;
  }
  const folder = host.querySelector('.computer-folder-emblem');
  assert.equal(drag(folder, 'dragover'), false);
  assert.equal(drag(folder, 'drop'), false);
  assert.deepEqual(dropped, []);
  function dropOn(index) {
    const card = host.querySelectorAll('.computer-album-card').find(node => node.dataset.key === 'video-' + index);
    const wrapper = card.parentElement;
    wrapper.getBoundingClientRect = () => ({ left: 0, width: 100 });
    assert.equal(drag(card, 'dragover'), true);
    assert.equal(drag(card, 'drop'), true);
    delete card.dataset.key;
    assert.equal(drag(wrapper, 'drop', 90), true);
  }
  dropOn(0);
  dropOn(2);
  grid.scrollToIndex(42);
  dropOn(40);
  grid.scrollToIndex(61);
  dropOn(59);
  assert.deepEqual(dropped, [0, 1, 2, 3, 40, 41, 59, 60]);
});

async function openVideoFolder(t, items = videos) {
  const { doc, host, win } = environment();
  const storage = new Map();
  const previous = {
    document: globalThis.document, window: globalThis.window,
    localStorage: globalThis.localStorage, fetch: globalThis.fetch,
  };
  Object.assign(globalThis, {
    document: doc, window: win, fetch: fakeComputerStars().fetch,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
  });
  resetControlSession();
  resetComputerSessionViewForTests();
  t.after(() => {
    resetComputerSessionViewForTests();
    resetControlSession();
    Object.assign(globalThis, previous);
  });
  await initState();
  await loadComputerStars();
  saveSettings({ computerFileView: 'grid', computerVideoView: 'folders', checkUpdatesOnStartup: true });
  const snapshot = { revision: 1, loaded: true, folders, items, status: { scanning: false, phase: 'idle' } };
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary: () => () => {},
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const destroy = renderComputer(host, {
    library, doc, win, onState: subscribe, loadImage: async () => {}, play() {},
  });
  try {
    await settle();
    fire(host.querySelectorAll('button').find(btn => btn.textContent?.startsWith('Videos')));
    await settle();
    fire(host.querySelector('.computer-album-card'));
    await settle();
    return { doc, host, storage, destroy };
  } catch (error) {
    destroy();
    throw error;
  }
}

test('Computer saves the chosen layout and follows external settings changes in place', async t => {
  const { host, storage, destroy } = await openVideoFolder(t);
  try {
    const layout = host.querySelector('.computer-folder-layout-switch');
    assert.equal(pressedLayout(layout), 'inline');
    fire(layoutButton(layout, 'compact'));
    assert.equal(getState().settings.computerFolderLayout, 'compact');
    const saved = JSON.parse(storage.get(STORAGE_KEYS.settings));
    assert.equal(saved.computerFolderLayout, 'compact');
    assert.equal(saved.checkUpdatesOnStartup, true);
    assert.equal(host.querySelector('.computer-folder-strip').hidden, false);
    saveSettings({ computerFolderLayout: 'cards', checkUpdatesOnStartup: false });
    assert.equal(pressedLayout(layout), 'cards');
    assert.equal(host.querySelector('.computer-folder-strip').hidden, true);
    assert.equal(host.querySelector('.computer-album-scroll').hidden, false);
    assert.equal(JSON.parse(storage.get(STORAGE_KEYS.settings)).checkUpdatesOnStartup, false);
  } finally {
    destroy();
  }
});

test('Grid to List and back preserves the focused folder ahead of the file anchor', async t => {
  const { doc, host, destroy } = await openVideoFolder(t);
  try {
    const view = mode => host.querySelectorAll('.computer-file-view-btn').find(btn => btn.dataset.fileView === mode);
    const folder = host.querySelectorAll('.is-folder-card')[1];
    folder.focus();
    const key = folder.dataset.key.slice('folder:'.length);
    fire(view('list'), 'pointerdown');
    view('list').focus();
    fire(view('list'));
    assert.equal(doc.activeElement.dataset.folderKey, key);
    fire(view('grid'));
    assert.equal(doc.activeElement.dataset.key, 'folder:' + key);
    view('list').focus();
    fire(view('list'));
    assert.equal(doc.activeElement, host.querySelector('.computer-folder-chip'));
  } finally {
    destroy();
  }
});

test('Top cards keep folder focus and the exact scrolled file offset from Grid to List', async t => {
  const files = Array.from({ length: 120 }, (_, i) => ({
    ...videos[3], id: 'movie-' + i, rel: 'Drama/Film ' + i + '.mp4',
  }));
  const { doc, host, destroy } = await openVideoFolder(t, [...videos.slice(0, 3), ...files]);
  try {
    fire(layoutButton(host.querySelector('.computer-folder-layout-switch'), 'cards'));
    const grid = host.querySelector('.computer-file-grid');
    // Five video cards per row, scrolled seven pixels into the row starting at file 50.
    grid.scrollTop = 10 * (214 + 12) + 7;
    fire(grid, 'scroll');
    await new Promise(resolve => doc.defaultView.requestAnimationFrame(resolve));
    const folder = host.querySelector('.computer-album-scroll').querySelectorAll('.computer-album-card')[1];
    folder.focus();
    const list = host.querySelectorAll('.computer-file-view-btn').find(btn => btn.dataset.fileView === 'list');
    fire(list, 'pointerdown');
    list.focus();
    fire(list);
    assert.equal(doc.activeElement.dataset.key, folder.dataset.key);
    // List rows include one leading header.
    assert.equal(host.querySelector('.computer-folder-table-scroll').scrollTop, (50 + 1) * 36 + 7);
  } finally {
    destroy();
  }
});

test('Folder 72 of 90 stays visible and focused across layouts and Back from a changed layout', async t => {
  const files = Array.from({ length: 90 }, (_, i) => ({
    ...videos[0], id: 'sub-' + i, rel: 'Drama/Folder ' + (i + 1) + '/Film.mp4',
  }));
  files.push(videos[3], { ...videos[1], id: 'child', rel: 'Drama/Folder 72/Child/Film.mp4' });
  const { doc, host, destroy } = await openVideoFolder(t, files);
  try {
    const layout = () => host.querySelector('.computer-folder-layout-switch');
    const title = () => doc.activeElement?.querySelector('.computer-card-title')?.textContent;
    const visible = () => doc.activeElement?.closest('.computer-album-scroll')?.scrollTop > 0;
    fire(layoutButton(layout(), 'cards'));
    const grid = host.querySelector('.computer-album-scroll');
    grid.scrollTop = parseFloat(grid.querySelector('.computer-grid-space').style.height) * 0.75;
    fire(grid, 'scroll');
    await new Promise(resolve => doc.defaultView.requestAnimationFrame(resolve));
    const card = host.querySelectorAll('.computer-card-title').find(node => node.textContent === 'Folder 72');
    card.closest('.computer-album-card').focus();
    fire(layoutButton(layout(), 'inline'), 'pointerdown');
    layoutButton(layout(), 'inline').focus();
    fire(layoutButton(layout(), 'inline'));
    assert.equal(title(), 'Folder 72');
    assert.ok(visible());
    fire(layoutButton(layout(), 'compact'));
    assert.equal(doc.activeElement.querySelector('.computer-folder-chip-title').textContent, 'Folder 72');
    fire(layoutButton(layout(), 'cards'));
    assert.equal(title(), 'Folder 72');
    assert.ok(visible());
    fire(doc.activeElement);
    await settle();
    assert.equal(host.querySelector('.computer-detail-title').textContent, 'Folder 72');
    fire(layoutButton(layout(), 'inline'));
    fire(host.querySelectorAll('button').find(btn => btn.textContent === 'Back'));
    await settle();
    assert.equal(pressedLayout(layout()), 'inline');
    assert.equal(title(), 'Folder 72');
    assert.ok(visible());
  } finally {
    destroy();
  }
});
