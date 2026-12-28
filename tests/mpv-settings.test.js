import { readSettingsSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import { assignComputerPins } from '../src/lib/eq-computer-pins.js';
import { assignEqPin } from '../src/lib/eq-station-pins.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';

import { resetControlSession } from '../src/lib/capture-client.js';
import { clearComputerQueue, makeComputerItem } from '../src/lib/computer-play.js';
import { loadEqState, saveEqState, setEqBypassed } from '../src/lib/eq-store.js';
import {
  canUseEmbeddedMpv,
  getCachedMpvStatus,
  refreshMpvStatus,
  resetMpvClientForTests,
} from '../src/lib/mpv-client.js';
import { isMpvPlaybackActive, resetMpvPlaybackForTests } from '../src/lib/mpv-playback.js';
import { applyMpvTransport } from '../src/lib/player-ui.js';
import {
  clearPartResume, partResumeGeneration, readPartResume, rememberPartResume,
} from '../src/lib/part-resume.js';
import { EXTRA_SETTINGS_STORAGE_KEY } from '../src/lib/profile-storage.js';
import {
  MPV_DESKTOP_NOTE, MPV_LOCAL_VIDEO_HINT, SETTINGS_TABS, bindMpvSection, mpvSettingsSectionHtml,
} from '../src/lib/settings.js';
import {
  emit, getState, normalizeSettings, saveSettings, setMode, STORAGE_KEYS,
} from '../src/lib/state.js';
import * as player from '../src/lib/player.js';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';

const settingsSource = readSettingsSourceSync();
const ID_A = 'a'.repeat(24);
const ID_B = 'b'.repeat(24);

function envelope(status, data, error = null) {
  return Response.json({ ok: !error && status < 400, data, error }, { status });
}

class MemoryStorage {
  constructor() { this.data = new Map(); }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
}

function useStorage(t) {
  const storage = new MemoryStorage();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return storage;
}

function node(extra = {}) {
  return {
    hidden: extra.hidden ?? false,
    disabled: false,
    checked: false,
    value: extra.value ?? '',
    textContent: extra.text ?? '',
    style: {},
    dataset: {},
    listeners: {},
    setAttribute(name, value) { this[name] = value; },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
  };
}

function mpvRoot() {
  const nodes = {
    summary: node({ text: 'Checking for MPV...' }),
    state: node({ text: 'Checking' }),
    detail: node(),
    progress: node({ hidden: true }),
    bar: node(),
    destination: node({ value: 'portable' }),
    install: node(),
    cancel: node({ hidden: true }),
    remove: node(),
    note: node({ hidden: true, text: MPV_DESKTOP_NOTE }),
    toggle: node(),
  };
  const root = {
    querySelector(selector) {
      const map = {
        '[data-mpv-summary]': nodes.summary,
        '[data-mpv-state]': nodes.state,
        '[data-mpv-detail]': nodes.detail,
        '[data-mpv-progress]': nodes.progress,
        '[data-mpv-progress-bar]': nodes.bar,
        '[data-mpv-destination]': nodes.destination,
        '[data-act="mpv-install"]': nodes.install,
        '[data-act="mpv-cancel"]': nodes.cancel,
        '[data-act="mpv-remove"]': nodes.remove,
        '[data-mpv-note]': nodes.note,
        'input[data-field="useMpvForLocalVideo"]': nodes.toggle,
      };
      return map[selector] || null;
    },
  };
  return { root, nodes };
}

async function settle(times = 20) {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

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

serial('settings markup places MPV beside FFmpeg', () => {
  const html = mpvSettingsSectionHtml();
  assert.match(html, /MPV video engine \(optional add-on\)/);
  assert.match(html, /Install MPV/);
  assert.match(html, /data-act="mpv-cancel"/);
  assert.match(html, /data-act="mpv-remove"/);
  assert.equal(html.includes(MPV_LOCAL_VIDEO_HINT), true);
  assert.equal(html.includes(MPV_DESKTOP_NOTE), true);
  assert.equal(html.includes('shinchiro/mpv-winbuild-cmake'), true);
  assert.equal((html.match(/id="settings-use-mpv"/g) || []).length, 1);
  const ffmpeg = settingsSource.indexOf('data-ffmpeg-section');
  const call = settingsSource.indexOf('${mpvSettingsSectionHtml()}');
  const sources = settingsSource.indexOf('<h3>Sources</h3>');
  // Sources is in Content. Both tool sections must be inside the Tools template.
  const tools = settingsSource.indexOf('export function renderToolsTabHtml(');
  const endTools = settingsSource.indexOf('export function bindToolsTab(');
  assert.ok(sources !== -1 && tools > sources && ffmpeg > tools);
  assert.ok(ffmpeg !== -1 && call > ffmpeg && call < endTools);
  assert.deepEqual(SETTINGS_TABS.find(tab => tab.id === 'tools').sections, ['mpv', 'ffmpeg', 'capture', 'server']);
});

serial('useMpvForLocalVideo defaults on and stays in the main settings blob', (t) => {
  const storage = useStorage(t);
  assert.equal(normalizeSettings({}).useMpvForLocalVideo, true);
  assert.equal(normalizeSettings({ useMpvForLocalVideo: false }).useMpvForLocalVideo, false);
  assert.equal(normalizeSettings({ useMpvForLocalVideo: 'no' }).useMpvForLocalVideo, true);
  const round = normalizeSettings({ computerFoldersExpandLock: true, useMpvForLocalVideo: false, soundMeter: false });
  assert.equal(round.computerFoldersExpandLock, true);
  assert.equal(round.useMpvForLocalVideo, false);
  assert.equal(normalizeSettings(JSON.parse(JSON.stringify(round))).computerFoldersExpandLock, true);
  const previous = getState().settings;
  t.after(() => { getState().settings = previous; });
  saveSettings({ useMpvForLocalVideo: false, computerFoldersExpandLock: true });
  const saved = JSON.parse(storage.getItem(STORAGE_KEYS.settings));
  assert.equal(saved.useMpvForLocalVideo, false);
  const restored = new MemoryStorage();
  assert.equal(restoreProfileStorageValues(captureProfileStorage(storage), restored), true);
  assert.equal(normalizeSettings(JSON.parse(restored.getItem(STORAGE_KEYS.settings))).useMpvForLocalVideo, false);
  assert.equal(saved.computerFoldersExpandLock, true);
  const extra = storage.getItem(EXTRA_SETTINGS_STORAGE_KEY);
  assert.equal(!extra || !extra.includes('useMpvForLocalVideo'), true);
  assert.equal(getState().settings.useMpvForLocalVideo, false);
});

serial('MPV settings install, cancel, remove, and the local-video switch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = useStorage(t);
  const previous = getState().settings;
  getState().settings = normalizeSettings({ ...previous, useMpvForLocalVideo: true });
  t.after(() => {
    getState().settings = previous;
    resetMpvClientForTests();
    resetControlSession();
  });
  resetControlSession();
  resetMpvClientForTests();
  let status = {
    state: 'missing', source: '', mpv_path: '', version: '', progress: 0, error: null,
    managed: false, actionable_reason: '', embedded_supported: true,
  };
  const calls = [];
  globalThis.fetch = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, body });
    if (path === '/api/v1/session') return envelope(200, { token: 'settings-mpv' });
    if (path === '/api/v1/mpv/install') {
      status = { ...status, state: 'installing', progress: 0.42, managed: false };
      return envelope(202, status);
    }
    if (path === '/api/v1/mpv/install/cancel') {
      status = { ...status, state: 'cancelled', progress: 0 };
      return envelope(200, status);
    }
    if (path === '/api/v1/mpv/uninstall') {
      status = { ...status, state: 'missing', progress: 0, managed: false, version: '', mpv_path: '' };
      return envelope(200, status);
    }
    if (path === '/api/v1/mpv/status') return envelope(200, status);
    throw new Error('unexpected ' + path);
  };
  const { root, nodes } = mpvRoot();
  const section = bindMpvSection(root, { isDisposed: () => false });
  await settle();
  assert.equal(nodes.state.textContent, 'MPV not installed');
  assert.equal(nodes.state.dataset.state, 'missing');
  assert.equal(nodes.remove.disabled, true);
  assert.equal(nodes.note.hidden, true);
  assert.equal(nodes.toggle.checked, true);
  assert.equal(nodes.progress.hidden, true);

  nodes.remove.listeners.click[0]();
  await settle();
  assert.equal(calls.some((call) => call.path === '/api/v1/mpv/uninstall'), false);

  nodes.destination.value = 'user';
  nodes.install.listeners.click[0]();
  await settle();
  assert.deepEqual(calls.find((call) => call.path === '/api/v1/mpv/install').body, { destination: 'user' });
  assert.equal(nodes.state.textContent, 'Installing MPV (42%)...');
  assert.equal(nodes.state.dataset.state, 'installing');
  assert.equal(nodes.bar.style.width, '42%');
  assert.equal(nodes.progress['aria-valuenow'], '42');
  assert.equal(nodes.progress.hidden, false);
  assert.equal(nodes.cancel.hidden, false);
  assert.equal(nodes.install.disabled, true);
  assert.equal(nodes.remove.disabled, true);
  assert.equal(nodes.destination.disabled, true);
  nodes.install.listeners.click[0]();
  await settle();
  assert.equal(calls.filter(call => call.path === '/api/v1/mpv/install').length, 1);
  const afterInstall = calls.filter((call) => call.path === '/api/v1/mpv/status').length;
  t.mock.timers.tick(750);
  await settle();
  assert.ok(calls.filter((call) => call.path === '/api/v1/mpv/status').length > afterInstall);

  status = {
    ...status, state: 'ready', source: 'user', version: '0.38.0', progress: 1, managed: true,
    mpv_path: 'C:/tools/mpv.exe', embedded_supported: true,
  };
  t.mock.timers.tick(750);
  await settle();
  assert.equal(nodes.state.textContent, 'MPV installed (0.38.0)');
  assert.equal(nodes.install.disabled, true);
  assert.equal(nodes.install.textContent, 'MPV installed');
  assert.equal(nodes.destination.disabled, true);
  nodes.install.listeners.click[0]();
  await settle();
  assert.equal(calls.filter(call => call.path === '/api/v1/mpv/install').length, 1);
  assert.equal(nodes.state.dataset.state, 'ready');
  assert.equal(nodes.progress.hidden, true);
  assert.equal(nodes.cancel.hidden, true);
  assert.equal(nodes.remove.disabled, false);
  assert.equal(nodes.detail.textContent, '0.38.0 | C:/tools/mpv.exe');
  assert.equal(getCachedMpvStatus().state, 'ready');
  assert.equal(canUseEmbeddedMpv(getState().settings), true);
  assert.equal(nodes.note.hidden, true);

  nodes.destination.value = 'portable';
  nodes.remove.listeners.click[0]();
  await settle();
  assert.deepEqual(calls.filter((call) => call.path === '/api/v1/mpv/uninstall').at(-1).body, { destination: 'user' });
  assert.equal(nodes.state.textContent, 'MPV not installed');
  assert.equal(nodes.remove.disabled, true);
  assert.equal(canUseEmbeddedMpv(getState().settings), false);

  nodes.toggle.checked = false;
  nodes.toggle.listeners.change[0]();
  assert.equal(getState().settings.useMpvForLocalVideo, false);
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEYS.settings)).useMpvForLocalVideo, false);
  status = {
    state: 'installing', progress: 0.15, managed: false, embedded_supported: true,
    version: '', error: null, mpv_path: '', source: '', actionable_reason: '',
  };
  nodes.install.listeners.click[0]();
  await settle();
  assert.equal(nodes.cancel.hidden, false);
  nodes.cancel.listeners.click[0]();
  await settle();
  assert.equal(nodes.state.dataset.state, 'cancelled');
  assert.equal(nodes.state.textContent, 'MPV installation cancelled');
  assert.equal(nodes.install.disabled, false);
  assert.equal(nodes.install.textContent, 'Install MPV');
  assert.equal(nodes.destination.disabled, false);
  nodes.install.listeners.click[0]();
  await settle();
  section.destroy();
  const polls = calls.filter((call) => call.path === '/api/v1/mpv/status').length;
  t.mock.timers.tick(3000);
  await settle();
  assert.equal(calls.filter((call) => call.path === '/api/v1/mpv/status').length, polls);
});

serial('MPV cancellation keeps a working copy available and ignores older status requests', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  resetControlSession();
  resetMpvClientForTests();
  t.after(() => {
    resetControlSession();
    resetMpvClientForTests();
  });
  const ready = { state: 'ready', source: 'PATH', version: '0.38.0', embedded_supported: true };
  let status = { ...ready, installing: true, progress: 0.4 };
  let defer = false;
  let older;
  globalThis.fetch = async (path) => {
    if (path === '/api/v1/session') return envelope(200, { token: 'repair' });
    if (path === '/api/v1/mpv/install/cancel') {
      status = { ...status, cancel_requested: true };
      return envelope(200, status);
    }
    if (path === '/api/v1/mpv/status') {
      if (defer) {
        defer = false;
        return new Promise(resolve => { older = resolve; });
      }
      return envelope(200, status);
    }
    throw new Error('unexpected ' + path);
  };
  const { root, nodes } = mpvRoot();
  const section = bindMpvSection(root);
  t.after(() => section.destroy());
  await settle();
  assert.equal(nodes.cancel.hidden, false);
  assert.equal(nodes.state.dataset.state, 'ready');
  defer = true;
  const stale = section.refresh();
  await settle();
  nodes.cancel.listeners.click[0]();
  await settle();
  older(envelope(200, { state: 'missing' }));
  await stale;
  assert.equal(nodes.state.dataset.state, 'ready');
  assert.equal(nodes.cancel.disabled, true);
  assert.equal(nodes.destination.disabled, true);
  assert.equal(nodes.install.disabled, true);
  assert.equal(nodes.remove.disabled, true);
  status = ready;
  t.mock.timers.tick(750);
  await settle();
  assert.equal(nodes.cancel.hidden, true);
  assert.equal(nodes.state.dataset.state, 'ready');
  assert.equal(nodes.remove.disabled, true);
});

serial('a missing embedded flag hides the desktop note and a browser build shows it', async (t) => {
  resetControlSession();
  resetMpvClientForTests();
  t.after(() => {
    resetMpvClientForTests();
    resetControlSession();
  });
  const cases = [
    [{ state: 'ready', version: '0.38.0', managed: true, progress: 1 }, true, 'MPV installed (0.38.0)'],
    [{ state: 'ready', version: '0.38.0', managed: true, progress: 1, embedded_supported: false }, false, 'MPV installed (0.38.0)'],
    [{ state: 'error', error: { message: 'Download failed.' }, managed: false, embedded_supported: true }, true, 'Download failed.'],
  ];
  for (const [payload, hidden, label] of cases) {
    resetControlSession();
    globalThis.fetch = async (path) => {
      if (path === '/api/v1/session') return envelope(200, { token: 'note' });
      if (path === '/api/v1/mpv/status') return envelope(200, payload);
      if (path === '/api/v1/mpv/install/cancel') return envelope(200, { state: 'missing', managed: false });
      throw new Error('unexpected ' + path);
    };
    const { root, nodes } = mpvRoot();
    const section = bindMpvSection(root);
    await settle();
    assert.equal(nodes.note.hidden, hidden);
    assert.equal(nodes.state.textContent, label);
    if (payload.state === 'installing' || payload.state === 'ready') {
      nodes.cancel.listeners.click[0]();
      await settle();
    }
    section.destroy();
  }
  resetControlSession();
  let installs = 0;
  let installing = true;
  globalThis.fetch = async (path) => {
    if (path === '/api/v1/session') return envelope(200, { token: 'note' });
    if (path === '/api/v1/mpv/status') {
      return envelope(200, installing
        ? { state: 'installing', progress: 0.4, managed: false, embedded_supported: true }
        : { state: 'missing', managed: false, embedded_supported: true, progress: 0 });
    }
    if (path === '/api/v1/mpv/install/cancel') {
      installs += 1;
      installing = false;
      return envelope(200, { state: 'missing', managed: false, embedded_supported: true });
    }
    throw new Error('unexpected ' + path);
  };
  const { root, nodes } = mpvRoot();
  const section = bindMpvSection(root);
  await settle();
  assert.equal(nodes.cancel.hidden, false);
  assert.equal(nodes.state.textContent, 'Installing MPV (40%)...');
  nodes.cancel.listeners.click[0]();
  await settle();
  assert.equal(installs, 1);
  assert.equal(nodes.state.textContent, 'MPV not installed');
  section.destroy();
});

serial('applyMpvTransport shows the pause icon, buffering, and a scrub preview', () => {
  const elements = {
    iconPlay: new FakeElement('icon-play'),
    iconPause: new FakeElement('icon-pause'),
    play: new FakeElement('player-play', 'button'),
    time: new FakeElement('player-time'),
    dur: new FakeElement('player-dur'),
    seek: new FakeElement('player-seek', 'input'),
  };
  const bar = new FakeElement('player-bar');
  const playing = applyMpvTransport(elements, bar, {
    playing: true, paused: false, buffering: true, eof: false, position: 12, duration: 90,
  });
  assert.equal(playing.playing, true);
  assert.equal(elements.iconPlay.hidden, true);
  assert.equal(elements.iconPause.hidden, false);
  assert.equal(elements.play.getAttribute('aria-busy'), 'true');
  assert.equal(bar.classList.contains('is-connecting'), true);
  assert.equal(elements.time.textContent, '0:12');
  assert.equal(elements.dur.textContent, '1:30');
  assert.equal(elements.seek.disabled, false);
  applyMpvTransport(elements, bar, {
    playing: true, paused: false, position: 12, duration: 90,
  }, { scrubbing: true, scrubPosition: 40 });
  assert.equal(elements.time.textContent, '0:40');
  assert.equal(elements.seek.value, '12');
  applyMpvTransport(elements, bar, { playing: false, paused: true, eof: true, duration: 0 });
  assert.equal(elements.play.getAttribute('aria-label'), 'Play');
  assert.equal(elements.seek.disabled, true);
  assert.equal(elements.dur.textContent, '--:--');
});

serial('local computer video uses embedded MPV and falls back when it cannot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = useStorage(t);
  clearPartResume();
  resetControlSession();
  resetMpvClientForTests();
  resetMpvPlaybackForTests();
  const { document, elements } = createPlayerDom();
  for (const id of ['player-picture-slot', 'player-picture', 'picture-panel', 'picture-scope', 'picture-fit',
    'picture-scope-channel', 'picture-session-note', 'picture-feedback', 'picture-reset',
    'picture-brightness', 'picture-contrast', 'picture-saturation', 'picture-hue']) {
    document.register(new FakeElement(id));
  }
  const pictureSlot = document.getElementById('player-picture-slot');
  pictureSlot.toggleAttribute('inert', true);
  elements['video-el'].style.removeProperty = function (key) { delete this[key]; };
  storage.setItem('worldmedia.picture.v1', JSON.stringify({ main: { brightness: 125, fit: 'fill' } }));
  const events = new EventTarget();
  document.addEventListener = events.addEventListener.bind(events);
  document.removeEventListener = events.removeEventListener.bind(events);
  document.dispatchEvent = events.dispatchEvent.bind(events);
  document.visibilityState = 'visible';
  document.fullscreenElement = null;
  let overlayOn = false;
  document.querySelector = (selector) => (
    overlayOn && String(selector).includes('modal-backdrop') ? { id: 'open-modal' } : null
  );
  document.querySelectorAll = (selector) => overlayOn && String(selector).includes('modal-backdrop')
    ? [{ getClientRects: () => [{}] }] : [];
  const window = new EventTarget();
  window.setTimeout = (...args) => setTimeout(...args);
  window.clearTimeout = (id) => clearTimeout(id);
  window.devicePixelRatio = 2;
  window.getComputedStyle = () => ({ visibility: 'visible' });
  document.defaultView = window;
  class RecordingObserver {
    static all = [];
    constructor(callback) {
      this.callback = callback;
      RecordingObserver.all.push(this);
    }
    observe() {}
    disconnect() { this.dead = true; }
  }
  const dock = new FakeElement('video-dock');
  const appStyle = document.getElementById('app').style;
  appStyle.setProperty = (key, value) => { appStyle[key] = value; };
  appStyle.getPropertyValue = key => appStyle[key];
  appStyle.removeProperty = key => { delete appStyle[key]; };
  dock.rect = { left: 12, top: 40, width: 640, height: 360 };
  dock.getBoundingClientRect = () => dock.rect;
  window.innerWidth = 1920;
  window.innerHeight = 1080;
  elements['video-el'].getBoundingClientRect = () => dock.rect;
  dock.querySelectorAll = () => Array.from({ length: document.fullscreenElement ? 1 : 2 }, (_, i) => ({
    getBoundingClientRect: () => ({
      left: dock.rect.left + dock.rect.width - 32 * (i + 1),
      right: dock.rect.left + dock.rect.width - 32 * i,
      top: dock.rect.top, bottom: dock.rect.top + 32, width: 32, height: 32,
    }),
  }));
  let fullCount = 0;
  dock.requestFullscreen = async () => {
    fullCount += 1;
    document.fullscreenElement = dock;
    dock.rect = { left: 0, top: 0, width: 1920, height: 1080 };
  };
  document.register(dock);
  document.register(new FakeElement('player-waveform', 'canvas'));
  document.register(new FakeElement('video-fullscreen-btn', 'button'));
  for (const id of ['player-previous-part', 'player-next-part', 'player-previous-part-slot', 'player-next-part-slot']) {
    elements[id] = document.register(new FakeElement(id, 'button'));
  }
  const create = document.createElement.bind(document);
  document.createElement = (tag) => {
    const el = create(tag);
    el.append = (...children) => { el.children.push(...children); return el; };
    el.focus = () => { document.activeElement = el; };
    el.click = () => el.dispatchEvent(new Event('click'));
    el.ownerDocument = document;
    return el;
  };
  for (const name of ['subtitles', 'audio']) {
    const button = document.register(new FakeElement('player-' + name, 'button'));
    const menu = document.register(new FakeElement('player-' + name + '-menu'));
    button.title = name === 'subtitles' ? 'Subtitles (C)' : 'Audio';
    button.ownerDocument = document;
    button.focus = () => { document.activeElement = button; };
    button.getBoundingClientRect = () => ({ left: 8, top: 8, width: 32, height: 32, right: 40, bottom: 40 });
    menu.matches = () => false;
    menu.hidePopover = () => {};
    menu.showPopover = () => {};
    menu.replaceChildren = (...rows) => { menu.children = rows; };
    menu.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 80, right: 160, bottom: 80 });
    for (const el of [button, menu]) elements[el.id] = el;
  }
  elements['video-el'].textTracks = new EventTarget();
  elements['video-el'].hidden = false;
  elements['player-volume'].value = '80';
  elements['audio-el'].muted = false;
  elements['player-seek'].value = '0';
  elements['player-dur'].tagName = 'SPAN';
  elements['player-dur'].replaceWith = button => { elements['player-dur'] = document.register(button); };
  const state = getState();
  const previousState = {
    settings: state.settings, mode: state.mode, favorites: state.favorites, currentItem: state.currentItem,
  };
  state.settings = normalizeSettings({ ...state.settings, useMpvForLocalVideo: true, soundMeter: false });
  state.favorites = [];
  const calls = [];
  let dblclickSeq = 1;
  let stopGate;
  let loadGate;
  let videoReady;
  let playerState = {
    playing: true, paused: false, buffering: false, eof: false, position: 12, duration: 1200,
    chapters: [{ start: 0, title: 'Embedded title' }, { start: 160, title: 'Embedded boundary' }],
  };
  const mediaSession = { setActionHandler() {} };
  const previousGlobals = new Map();
  const globals = {
    document, window, navigator: { mediaSession },
    MediaMetadata: class { constructor(data) { Object.assign(this, data); } },
    devicePixelRatio: 2,
    MutationObserver: RecordingObserver,
    ResizeObserver: undefined,
    fetch: async (path, options = {}) => {
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ path: String(path), body });
      if (path === '/api/v1/session') return envelope(200, { token: 'player-mpv' });
      if (path === '/api/v1/mpv/status') {
        return envelope(200, {
          state: 'ready', version: '0.38.0', managed: true, progress: 1, embedded_supported: true,
          source: 'portable', mpv_path: 'C:/tools/mpv.exe', error: null,
        });
      }
      if (path === '/api/v1/mpv/player/status') {
        return envelope(200, {
          running: true, active: true, volume: 80, muted: false, speed: 1,
          width: 640, height: 360,
          audio_tracks: [{ id: 1, title: 'English', lang: 'en' }, { id: 2, title: 'Commentary', lang: 'en' }],
          subtitle_tracks: [{ id: 3, title: 'English', lang: 'en' }],
          current_audio: 1, current_subtitle: null, path: 'film.mkv', error: null, pid: 44,
          embedded_supported: true, visible: true, item_id: ID_A, dblclick_seq: dblclickSeq, click_seq: 0, ...playerState,
        });
      }
      if (path === '/api/v1/mpv/player/load') {
        if (loadGate) await loadGate;
        return envelope(200, {
          video_ready: videoReady,
          running: true, active: true, playing: true, paused: false, buffering: false, eof: false,
          position: body.start, duration: 1200, volume: body.volume, muted: body.muted, speed: 1,
          width: 640, height: 360,
          audio_tracks: [{ id: 1, title: 'English', lang: 'en' }, { id: 2, title: 'Commentary', lang: 'en' }],
          subtitle_tracks: [{ id: 3, title: 'English', lang: 'en' }],
          current_audio: 1, current_subtitle: null, path: 'film.mkv', error: null, pid: 44,
          embedded_supported: true, visible: body.bounds?.visible === true, item_id: body.item_id,
          dblclick_seq: dblclickSeq, click_seq: 0,
        });
      }
      if (path === '/api/v1/mpv/player/control') {
        if (body.action === 'stop') await stopGate;
        return envelope(200, { active: true, visible: body.visible === true });
      }
      if (path === '/api/v1/computer/play') {
        const kind = body.id === 'song' ? 'audio' : 'video';
        return envelope(200, { url: '/api/v1/computer/media/' + body.id, kind, duration: kind === 'audio' ? 180 : 1200 });
      }
      if (path === '/api/v1/computer/loudness') return envelope(200, {});
      if (String(path).startsWith('/api/v1/computer/waveform/')) return envelope(200, { peaks: [] });
      if (String(path).startsWith('/api/v1/computer/art/')) return new Response(null, { status: 404 });
      if (String(path).includes('/now-playing')) return envelope(200, { title: '' });
      if (String(path).endsWith('/expire')) return envelope(200, { expired: true });
      if (path === '/api/v1/media/register') {
        return envelope(201, { media_id: 'opaque_mpv_test_0001', relay_url: '/api/v1/media/opaque_mpv_test_0001' });
      }
      throw new Error('Unexpected request ' + path);
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    previousGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const warn = console.warn;
  console.warn = () => {};
  t.after(() => {
    try { player.stop(); } catch (_) { /* the player may already be stopped */ }
    t.mock.timers.tick(5000);
    clearComputerQueue();
    clearPartResume();
    resetMpvPlaybackForTests();
    resetMpvClientForTests();
    resetControlSession();
    console.warn = warn;
    Object.assign(state, previousState);
    for (const [name, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });

  player.initPlayer();
  player.stop();
  await settle();
  assert.equal(calls.some((call) => String(call.path).includes('/mpv')), false);

  await refreshMpvStatus();
  assert.equal(canUseEmbeddedMpv(getState().settings), true);
  setMode('now-playing');
  rememberPartResume('computer:' + ID_A, 'file', 100, partResumeGeneration());
  const movie = (id, title) => ({ id, kind: 'video', title, duration: 1200, ext: 'mkv' });
  const entries = [movie(ID_A, 'One'), movie(ID_B, 'Two')];
  entries[0].chapters = [{ start: 0, title: 'Intro' }, { start: 150, title: 'Feature' }];
  const queue = { entries, index: 0, play: player.playItem, failures: 0 };
  await player.playItem(makeComputerItem(entries[0]), { computerQueue: queue });
  const app = document.getElementById('app');
  const loads = () => calls.filter((call) => call.path === '/api/v1/mpv/player/load');
  const controls = () => calls.filter((call) => call.path === '/api/v1/mpv/player/control');
  assert.equal(loads().length, 1);
  assert.equal(loads()[0].body.item_id, ID_A);
  assert.equal(pictureSlot.hasAttribute('inert'), false);
  assert.deepEqual(loads()[0].body.picture, { brightness: 125, contrast: 100, saturation: 100, hue: 0, fit: 'fill' });
  assert.equal(loads()[0].body.start, 97);
  assert.equal(loads()[0].body.paused, false);
  assert.equal(loads()[0].body.volume, 80);
  assert.equal(loads()[0].body.muted, false);
  assert.equal(loads()[0].body.bounds.visible, false);
  await settle();
  const firstBounds = controls().findLast(({ body }) => body.action === 'bounds').body;
  assert.equal(firstBounds.width, 640);
  assert.equal(firstBounds.height, 360);
  assert.equal(firstBounds.top, 40);
  assert.equal(firstBounds.controls_w, 64);
  assert.equal(firstBounds.controls_h, 32);
  assert.equal(appStyle['--picture-ratio'], String(640 / 360));
  assert.equal(firstBounds.dpr, 2);
  assert.equal(calls.some((call) => call.path === '/api/v1/computer/play'), false);
  assert.equal(app.classList.contains('has-video'), true);
  assert.equal(app.classList.contains('is-mpv'), true);
  assert.equal(elements['video-el'].hidden, false);
  assert.equal(elements['video-el'].src, '');
  assert.equal(elements['icon-pause'].hidden, false);
  assert.equal(elements['player-time'].textContent, '1:37');
  assert.equal(isMpvPlaybackActive(), true);
  assert.equal(document.getElementById('player-audio').hidden, false);
  assert.equal(document.getElementById('player-subtitles').hidden, false);

  const seek = elements['player-seek'];
  seek.ownerDocument = document;
  seek.getBoundingClientRect = () => ({ left: 10, width: 600 });
  const captures = new Set();
  seek.setPointerCapture = id => captures.add(id);
  seek.hasPointerCapture = id => captures.has(id);
  seek.releasePointerCapture = id => captures.delete(id);
  const dur = elements['player-dur'];
  assert.equal(dur.tagName, 'BUTTON');
  assert.equal(dur.type, 'button');
  assert.ok(seek.classList.contains('is-waveform'));
  assert.ok(document.getElementById('player-waveform').classList.contains('is-active'));
  assert.match(elements['player-source'].textContent, /Chapter 1 of 2.*Intro/);
  dur.dispatchEvent(new Event('click'));
  assert.equal(storage.getItem('worldmedia.playerbar.remainingTime'), '1');
  assert.equal(dur.textContent, '-18:23');
  assert.equal(dur.getAttribute('aria-pressed'), 'true');
  const seekTargets = () => controls().filter(call => call.body.action === 'seek').map(call => call.body.seconds);
  for (const id of ['player-play', 'player-mute', 'player-previous-part', 'player-next-part', 'video-fullscreen-btn']) {
    const target = document.getElementById(id);
    for (const key of ['Enter', ' ']) {
      const repeat = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat: true });
      assert.equal(target.dispatchEvent(repeat), false, `${id} ignores repeated activation`);
      const initial = Object.assign(new Event('keydown', { cancelable: true }), { key });
      assert.equal(target.dispatchEvent(initial), true, `${id} keeps normal activation`);
    }
  }
  const keydown = (target, key, options = {}) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...options });
    Object.defineProperty(event, 'target', { value: target });
    (target === seek ? seek : document).dispatchEvent(event);
    return event.defaultPrevented;
  };
  for (const key of ['Enter', ' ']) assert.equal(keydown(dur, key), false, 'allow native button activation');
  const pressBar = value => {
    seek.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, isPrimary: true, pointerId: 1 }));
    seek.value = String(value);
    seek.dispatchEvent(new Event('input'));
  };
  const pointer = (type, clientX, clientY = 200) => seek.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
    button: 0, isPrimary: true, pointerId: 4, clientX, clientY,
  }));
  assert.equal(pointer('pointerdown', 88), false);
  assert.equal(Number(seek.value), 150, 'snap to the catalog chapter');
  assert.match(elements['player-source'].textContent, /Chapter 2 of 2.*Feature/);
  pointer('pointermove', 30);
  pointer('pointermove', 80, 80);
  assert.equal(dur.textContent, '-19:15');
  seek.dispatchEvent(new Event('change'));
  assert.equal(elements['player-time'].textContent, '0:45');
  playerState.display_aspect = 2.39;
  t.mock.timers.tick(250);
  await settle();
  assert.equal(appStyle['--picture-ratio'], '2.39');
  assert.equal(elements['player-time'].textContent, '0:45', 'poll retains drag preview');
  assert.equal(Number(seek.value), 45);
  assert.deepEqual(seekTargets(), [], 'drag previews never seek');
  document.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 4 }));
  assert.equal(captures.size, 0);
  for (const type of ['change', 'pointerup', 'lostpointercapture', 'blur']) {
    seek.dispatchEvent(new Event(type));
    await settle();
  }
  assert.deepEqual(seekTargets(), [45]);
  playerState.position = 45;
  t.mock.timers.tick(250);
  await settle();

  elements['player-play'].dispatchEvent(new Event('click'));
  await settle();
  assert.equal(controls().at(-1).body.action, 'pause');
  assert.equal(readPartResume('computer:' + ID_A).position, 45);
  assert.equal(elements['icon-pause'].hidden, true);
  const space = new Event('keydown', { cancelable: true });
  Object.defineProperty(space, 'key', { value: ' ' });
  document.dispatchEvent(space);
  await settle();
  assert.equal(controls().at(-1).body.action, 'play');
  player.setVolume(40);
  await settle();
  assert.deepEqual(controls().at(-1).body, { action: 'volume', value: 40 });
  player.setMuted(true);
  await settle();
  assert.deepEqual(controls().at(-1).body, { action: 'mute', muted: true });
  document.getElementById('player-audio-menu').children[1].dispatchEvent(new Event('click'));
  await settle();
  assert.deepEqual(controls().at(-1).body, { action: 'audio_track', id: 2 });
  document.getElementById('player-subtitles-menu').children[0].dispatchEvent(new Event('click'));
  await settle();
  assert.deepEqual(controls().at(-1).body, { action: 'sub_track', id: false });

  emit('sleep-fired');
  await settle();
  assert.equal(controls().at(-1).body.action, 'pause');
  assert.equal(isMpvPlaybackActive(), true);

  await player.togglePlay();
  await settle();
  dock.rect = { left: 960, top: 660, width: 320, height: 180 };
  setMode('computer');
  await settle();
  assert.equal(controls().at(-1).body.visible, true);
  assert.equal(controls().at(-1).body.top, 660);
  assert.equal(controls().at(-1).body.height, 180);
  assert.ok(seek.classList.contains('is-waveform'), 'the Computer tab keeps the MPV waveform');
  const beforeHide = controls().length;
  setMode('browser');
  await settle();
  assert.equal(controls().at(-1).body.action, 'bounds');
  assert.equal(controls().at(-1).body.visible, false);
  assert.equal(controls().at(-1).body.width, 0);
  assert.equal(controls().filter((call) => call.body.action === 'stop').length, 0);
  assert.equal(controls().length, beforeHide + 1);
  assert.equal(isMpvPlaybackActive(), true);
  dock.rect = { left: 12, top: 40, width: 640, height: 360 };
  setMode('now-playing');
  await settle();
  assert.equal(controls().at(-1).body.visible, true);
  assert.equal(controls().at(-1).body.width, 640);

  overlayOn = true;
  for (const observer of RecordingObserver.all) if (!observer.dead) observer.callback();
  await settle();
  assert.equal(controls().at(-1).body.visible, false);
  assert.equal(isMpvPlaybackActive(), true);
  overlayOn = false;
  for (const observer of RecordingObserver.all) if (!observer.dead) observer.callback();
  await settle();
  assert.equal(controls().at(-1).body.visible, true);

  playerState = { ...playerState, position: 200, playing: true, paused: false };
  t.mock.timers.tick(250);
  await settle();
  const saved = readPartResume('computer:' + ID_A);
  assert.equal(saved.partKey, 'file');
  assert.equal(saved.position, 200);
  assert.match(elements['player-source'].textContent, /Chapter 2 of 2.*Feature/);

  dblclickSeq = 2;
  dock.rect = { left: 12, top: 40, width: 640, height: 360 };
  t.mock.timers.tick(250);
  await settle();
  assert.equal(fullCount, 1);
  assert.equal(document.fullscreenElement, dock);
  assert.equal(controls().at(-1).body.action, 'bounds');
  assert.equal(controls().at(-1).body.width, 1920);
  assert.equal(controls().at(-1).body.top, 0);
  assert.equal(controls().at(-1).body.height, 1080);
  assert.equal(controls().at(-1).body.controls_w, 32);
  assert.equal(controls().at(-1).body.controls_h, 32);
  assert.equal(controls().at(-1).body.corner_radius, 0);
  assert.equal(controls().at(-1).body.visible, true);

  playerState = { ...playerState, eof: true, position: 1190 };
  t.mock.timers.tick(250);
  await settle(40);
  assert.equal(readPartResume('computer:' + ID_A), null);
  assert.deepEqual(loads().map((call) => call.body.item_id), [ID_A, ID_B]);
  assert.equal(loads()[1].body.start, 0);
  assert.equal(calls.filter((call) => call.path === '/api/v1/computer/play').length, 0);
  assert.equal(isMpvPlaybackActive(), true);

  const originalItem = player.getCurrentItem();
  Object.freeze(originalItem._extra.computer);
  Object.freeze(originalItem._extra);
  Object.freeze(originalItem);
  playerState = { ...playerState, eof: false, position: 0, display_aspect: 4 / 3, chapters: [
    { start: 0, title: 'Opening' }, { start: 600, title: 'Finale' },
    { start: 700, title: {} }, { start: -1 }, { start: 1201 }, { start: 1e100 }, { start: '3' },
  ] };
  pressBar(66.5);
  t.mock.timers.tick(500);
  await settle();
  assert.deepEqual(seekTargets(), [45]);
  assert.equal(appStyle['--picture-ratio'], String(4 / 3));
  assert.equal(seek.value, '66.5');
  document.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 2 }));
  await settle();
  assert.deepEqual(seekTargets(), [45], 'a different pointer cannot finish this scrub');
  document.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 1 }));
  await settle();
  playerState.position = 67;
  t.mock.timers.tick(500);
  await settle();
  for (const type of ['change', 'lostpointercapture', 'blur', 'pointerup']) {
    seek.dispatchEvent(new Event(type));
    await settle();
  }
  assert.deepEqual(seekTargets(), [45, 66.5], 'one click, one absolute seek even after a delayed release');
  pressBar(90);
  seek.dispatchEvent(new Event('pointercancel'));
  seek.dispatchEvent(new Event('lostpointercapture'));
  await settle();
  assert.deepEqual(seekTargets(), [45, 66.5]);
  assert.match(elements['player-source'].textContent, /Chapter 1 of 3.*Opening/);
  assert.equal(originalItem._extra.computer.chapters, undefined);
  assert.deepEqual(player.getCurrentItem()._extra.computer.chapters.at(-1), { start: 700, title: '' });
  const beforeCancel = [seek.value, dur.textContent];
  pointer('pointerdown', 311);
  assert.equal(Number(seek.value), 600, 'snap to embedded chapters delivered by a later MPV poll');
  document.dispatchEvent(Object.assign(new Event('pointercancel'), { pointerId: 4 }));
  assert.deepEqual([seek.value, dur.textContent], beforeCancel);
  const countScrubListeners = () => [getEventListeners(events, 'pointerup').length,
    getEventListeners(events, 'pointercancel').length, getEventListeners(window, 'blur').length];
  const listenerCounts = countScrubListeners();
  for (const [target, type] of [[seek, 'lostpointercapture'], [seek, 'blur'], [window, 'blur']]) {
    pointer('pointerdown', 311);
    pointer('pointermove', 221);
    assert.deepEqual(countScrubListeners(), listenerCounts.map(count => count + 1));
    target.dispatchEvent(new Event(type));
    assert.deepEqual([seek.value, dur.textContent], beforeCancel);
    assert.equal(captures.size, 0);
    assert.deepEqual(countScrubListeners(), listenerCounts);
  }
  playerState.display_aspect = 9 / 16;
  t.mock.timers.tick(250);
  await settle();
  assert.equal(appStyle['--picture-ratio'], String(9 / 16));
  const base = Number(seek.value);
  assert.ok(keydown(seek, 'ArrowRight'));
  await settle();
  for (let i = 0; i < 3; i++) assert.ok(keydown(seek, 'ArrowRight', { repeat: true }));
  assert.ok(keydown(seek, 'ArrowLeft', { shiftKey: true, repeat: true }));
  assert.equal(Number(seek.value), base + 19);
  t.mock.timers.tick(80);
  await settle();
  assert.deepEqual(seekTargets(), [45, 66.5, base + 5, base + 19]);

  pointer('pointerdown', 120.25);
  pointer('pointerup', 120.25);
  for (const type of ['change', 'lostpointercapture', 'blur']) seek.dispatchEvent(new Event(type));
  await settle();
  assert.deepEqual(seekTargets(), [45, 66.5, base + 5, base + 19, 220.5], 'one exact seek for a stationary click');
  playerState.position = 220;
  t.mock.timers.tick(250);
  await settle();
  assert.equal(Number(seek.value), 220.5, 'a stale poll cannot move the playhead back half a second');
  playerState.position = 220.5;
  dur.dispatchEvent(new Event('click'));
  assert.equal(storage.getItem('worldmedia.playerbar.remainingTime'), null);
  assert.equal(dur.textContent, '20:00');

  pointer('pointerdown', 310);
  playerState.duration = null;
  t.mock.timers.tick(250);
  await settle();
  pointer('pointerup', 310);
  assert.equal(seek.classList.contains('is-waveform'), false);
  assert.equal(dur.disabled, true);
  assert.equal(dur.textContent, '--:--');
  assert.equal(seekTargets().length, 5);
  assert.equal(captures.size, 0, 'losing the duration releases capture');
  playerState.duration = 1200;
  const stopsBeforeMusic = controls().filter((call) => call.body.action === 'stop').length;
  await player.playItem(makeComputerItem({ id: 'song', kind: 'audio', title: 'Song', duration: 180, ext: 'flac' }));
  await settle(40);
  assert.ok(controls().filter((call) => call.body.action === 'stop').length > stopsBeforeMusic);
  assert.equal(isMpvPlaybackActive(), false);
  assert.equal(app.classList.contains('is-mpv'), false);
  assert.ok(pictureSlot.hasAttribute('inert'));
  assert.equal(appStyle['--picture-ratio'], undefined, 'MPV releases the picture ratio on switch to audio');
  assert.ok(calls.some((call) => call.path === '/api/v1/computer/play' && call.body.id === 'song'));
  player.stop();
  await settle();

  await refreshMpvStatus();
  setMode('now-playing');
  dock.rect = { left: 12, top: 40, width: 640, height: 360 };
  document.fullscreenElement = null;
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(isMpvPlaybackActive(), true);
  playerState.paused = true;
  playerState.playing = false;
  t.mock.timers.tick(250);
  await settle();
  pointer('pointerdown', 310);
  Object.assign(playerState, { active: false, error: 'Playback ended.' });
  t.mock.timers.tick(250);
  await settle();
  assert.equal(isMpvPlaybackActive(), false);
  assert.equal(seek.classList.contains('is-waveform'), false);
  assert.equal(dur.disabled, true);
  assert.equal(captures.size, 0);
  pointer('pointerup', 310);
  assert.equal(seekTargets().length, 5);
  Object.assign(playerState, { active: true, error: null, paused: false, playing: true });
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(isMpvPlaybackActive(), true);
  function assertPausedBeforeLoad() {
    assert.equal(isMpvPlaybackActive(), false);
    for (const name of ['has-video', 'is-mpv', 'video-switching']) assert.equal(app.classList.contains(name), false);
    assert.equal(elements['video-el'].hidden, true);
    assert.equal(elements['player-play'].disabled, false);
    assert.equal(elements['icon-play'].hidden, false);
    assert.equal(getState().currentItem.id, 'computer:' + ID_B);
  }
  let finishLoad;
  loadGate = new Promise(resolve => { finishLoad = resolve; });
  const opening = player.playItem(makeComputerItem(entries[1]), { startAt: 17 });
  await settle();
  assert.equal(app.classList.contains('video-switching'), true);
  await player.togglePlay();
  await settle();
  assertPausedBeforeLoad();
  finishLoad();
  await opening;
  t.mock.timers.tick(3000);
  await settle();
  assertPausedBeforeLoad();
  // Native writes are serialized. Stop follows the late load response.
  assert.equal(controls().at(-1).body.action, 'stop');
  loadGate = null;
  videoReady = false;
  await player.togglePlay();
  assert.equal(isMpvPlaybackActive(), true);
  assert.equal(loads().at(-1).body.start, 17);
  assert.equal(app.classList.contains('video-switching'), true);
  await player.togglePlay();
  await settle();
  assertPausedBeforeLoad();
  assert.equal(controls().at(-1).body.action, 'stop');
  videoReady = true;
  await player.togglePlay();
  await settle();
  assert.equal(app.classList.contains('video-switching'), false);
  await player.togglePlay();
  await settle();
  assert.equal(controls().at(-1).body.action, 'pause');
  assert.equal(app.classList.contains('has-video'), true);
  assert.equal(elements['video-el'].hidden, false);
  videoReady = undefined;
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  const id = 'computer:' + ID_A;
  assert.ok(assignComputerPins([id], 'flat'));
  assert.equal(isMpvPlaybackActive(), true, 'Flat pins leave native playback alone');
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(isMpvPlaybackActive(), true, 'a Flat pin starts in MPV');
  saveEqState(setEqBypassed(loadEqState(), id, false, true));
  assert.ok(assignComputerPins([id], 'night'));
  assert.equal(isMpvPlaybackActive(), true, 'bypassed pins leave native playback alone');
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(isMpvPlaybackActive(), true, 'a bypassed pin starts in MPV');
  playerState.position = 123.5;
  t.mock.timers.tick(250);
  await settle();
  const beforePin = loads().length;
  const htmlOpens = () => calls.filter(call => call.path === '/api/v1/computer/play').length;
  const beforeHandoff = htmlOpens();
  let finishStop;
  stopGate = new Promise(resolve => { finishStop = resolve; });
  saveEqState(setEqBypassed(loadEqState(), id, false, false));
  const favorites = { kind: 'stations', name: 'Videos', ids: ['tv:news', id] };
  assert.ok(assignEqPin(favorites, 'night'));
  assert.equal(loadEqState().assignments['tv:news'], 'night');
  await settle();
  assert.equal(controls().at(-1).body.action, 'stop');
  assert.equal(htmlOpens(), beforeHandoff, 'HTML5 waits for the native stop');
  finishStop();
  await settle(40);
  assert.equal(isMpvPlaybackActive(), false, 'pinning during MPV playback switches to Web Audio');
  assert.equal(pictureSlot.hasAttribute('inert'), false);
  assert.equal(elements['video-el'].style.filter, 'brightness(125%)');
  assert.ok(elements['video-el'].classList.contains('video-fit-fill'));
  assert.equal(htmlOpens(), beforeHandoff + 1);
  assert.equal(player.getCurrentItem()?.id, id);
  assert.match(elements['video-el'].src, new RegExp(ID_A));
  elements['video-el'].duration = 1200;
  elements['video-el'].emit('loadedmetadata');
  assert.equal(elements['video-el'].currentTime, 123.5);
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(loads().length, beforePin, 'a pinned video starts directly in the EQ-capable player');
  assert.ok(assignEqPin(favorites, ''));
  assert.ok(!Object.hasOwn(loadEqState().assignments, 'tv:news'));
  assert.equal(isMpvPlaybackActive(), false, 'clearing the active pin keeps HTML5 playing');
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  assert.equal(isMpvPlaybackActive(), true, 'clearing the pin restores the MPV preference on next play');
  saveSettings({ useMpvForLocalVideo: false });
  await settle();
  assert.equal(isMpvPlaybackActive(), false);
  assert.equal(seek.classList.contains('is-waveform'), false);
  assert.equal(dur.disabled, true);
  assert.equal(controls().at(-1).body.action, 'stop');
  const loadsAtOff = loads().length;
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  await settle(40);
  assert.equal(loads().length, loadsAtOff);
  assert.ok(calls.some((call) => call.path === '/api/v1/computer/play' && call.body.id === ID_A));
  const video = elements['video-el'];
  assert.equal(pictureSlot.hasAttribute('inert'), false);
  assert.equal(video.style.filter, 'brightness(125%)');
  assert.ok(video.classList.contains('video-fit-fill'));
  video.videoWidth = 800;
  video.videoHeight = 600;
  video.emit('loadedmetadata');
  assert.equal(appStyle['--picture-ratio'], String(4 / 3), 'HTML5 uses its own metadata after MPV');
  video.duration = 1200;
  video.emit('durationchange');
  video.currentTime = 10;
  assert.ok(keydown(video, 'ArrowRight'));
  assert.ok(keydown(video, 'ArrowRight', { repeat: true }));
  assert.ok(keydown(dock, 'ArrowRight', { repeat: true }));
  assert.equal(video.currentTime, 25);
  assert.ok(keydown(video, 'ArrowLeft', { repeat: true }));
  assert.ok(keydown(video, 'ArrowLeft', { repeat: true, shiftKey: true }));
  assert.equal(video.currentTime, 19);
  assert.equal(keydown(video, 'ArrowLeft', { ctrlKey: true }), false);
  assert.equal(keydown(elements['player-volume'], 'ArrowLeft', { repeat: true }), false);
  assert.equal(video.currentTime, 19);
  pointer('pointerdown', 100);
  assert.equal(video.currentTime, 180, 'HTML5 video seeks on press');
  pointer('pointermove', 70);
  assert.equal(Number(seek.value), 120, 'HTML5 video previews a backwards drag');
  pointer('pointerup', 70);
  assert.equal(video.currentTime, 120, 'HTML5 video commits on release');
  video.currentTime = 2;
  keydown(video, 'ArrowLeft', { repeat: true });
  assert.equal(video.currentTime, 0);
  video.currentTime = 1199;
  keydown(video, 'ArrowRight', { repeat: true });
  assert.equal(video.currentTime, 1200);
  player.stop();
  await settle();

  saveSettings({ useMpvForLocalVideo: true });
  globalThis.fetch = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: String(path), body });
    if (path === '/api/v1/session') return envelope(200, { token: 'player-mpv' });
    if (path === '/api/v1/mpv/status') {
      return envelope(200, {
        state: 'ready', version: '0.38.0', managed: true, progress: 1, embedded_supported: false,
      });
    }
    if (path === '/api/v1/computer/play') return envelope(200, { url: '/api/v1/computer/media/' + body.id, kind: 'video', duration: 1200 });
    if (path === '/api/v1/computer/loudness') return envelope(200, {});
    if (String(path).startsWith('/api/v1/computer/waveform/')) return envelope(200, { peaks: [] });
    if (String(path).startsWith('/api/v1/computer/art/')) return new Response(null, { status: 404 });
    if (String(path).endsWith('/expire')) return envelope(200, { expired: true });
    throw new Error('Unexpected request ' + path);
  };
  await refreshMpvStatus();
  assert.equal(canUseEmbeddedMpv(getState().settings), false);
  const loadsAtBrowser = loads().length;
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  await settle(40);
  assert.equal(loads().length, loadsAtBrowser);
  player.stop();
  await settle();

  globalThis.fetch = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path: String(path), body });
    if (path === '/api/v1/session') return envelope(200, { token: 'player-mpv' });
    if (path === '/api/v1/mpv/status') {
      return envelope(200, {
        state: 'ready', version: '0.38.0', managed: true, progress: 1, embedded_supported: true,
        source: 'portable', mpv_path: 'C:/tools/mpv.exe', error: null,
      });
    }
    if (path === '/api/v1/mpv/player/load') {
      return envelope(409, null, { code: 'MPV_NOT_INSTALLED', message: 'MPV is not installed.' });
    }
    if (path === '/api/v1/mpv/player/control') return envelope(200, { active: false });
    if (path === '/api/v1/computer/play') {
      return envelope(200, { url: '/api/v1/computer/media/' + body.id, kind: 'video', duration: 1200 });
    }
    if (path === '/api/v1/computer/loudness') return envelope(200, {});
    if (String(path).startsWith('/api/v1/computer/waveform/')) return envelope(200, { peaks: [] });
    if (String(path).startsWith('/api/v1/computer/art/')) return new Response(null, { status: 404 });
    if (String(path).endsWith('/expire')) return envelope(200, { expired: true });
    if (path === '/api/v1/media/register') {
      return envelope(201, { media_id: 'opaque_mpv_test_0001', relay_url: '/api/v1/media/opaque_mpv_test_0001' });
    }
    throw new Error('Unexpected request ' + path);
  };
  await refreshMpvStatus();
  const playsBeforeFallback = calls.filter((call) => call.path === '/api/v1/computer/play' && call.body.id === ID_A).length;
  await player.playItem(makeComputerItem({ id: 'abcd', kind: 'video', title: 'Short', duration: 1200 }), { startAt: 0 });
  await settle(20);
  assert.equal(loads().length, loads().filter((call) => call.body.item_id !== 'abcd').length);
  player.stop();
  await settle();
  await player.playItem(makeComputerItem(entries[0]), { startAt: 0 });
  await settle(40);
  assert.ok(loads().length > loadsAtBrowser);
  assert.ok(calls.filter((call) => call.path === '/api/v1/computer/play' && call.body.id === ID_A).length > playsBeforeFallback);
  assert.equal(isMpvPlaybackActive(), false);
  assert.equal(app.classList.contains('is-mpv'), false);
});
