import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createPlayerDom, FakeElement, FakeMediaElement } from './helpers/fake-dom.js';
import { getState, setMode } from '../src/lib/state.js';
import {
  bindDockFullscreen, COMMERCIAL_DUCK, COMMERCIAL_PERCENT, COMMERCIAL_RAMP_MS, createVideoVeil,
  FIRST_FRAME_FALLBACK_MS, FIRST_FRAME_SAFETY_MS, rampValue, setVideoVeil, VEIL_LOGO_DELAY_MS,
} from '../src/lib/video-veil.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const ELLIPSIS = String.fromCharCode(0x2026);
const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

test.after(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
});

/** A dock with the veil, snapshot canvas, message and restore button. */
function makeDock({ frameCallbacks = true } = {}) {
  const message = new FakeElement('', 'p');
  const caption = new FakeElement('', 'p');
  const restore = new FakeElement('', 'button');
  const canvas = new FakeElement('', 'canvas');
  const drawn = [];
  canvas.offsetWidth = 320;
  canvas.drawError = null;
  canvas.getContext = () => ({
    drawImage: (...args) => {
      if (canvas.drawError) throw canvas.drawError;
      drawn.push(args);
    },
  });
  const veil = new FakeElement('', 'div');
  const parts = {
    '.video-veil-snapshot': canvas, '.video-veil-caption': caption, '.video-veil-message': message,
    '.video-veil-restore': restore,
  };
  veil.querySelector = (selector) => parts[selector] ?? null;
  const dock = new FakeElement('video-dock');
  dock.querySelector = (selector) => (selector === '.video-veil' ? veil : veil.querySelector(selector));
  const video = new FakeMediaElement('video-el', 'video');
  Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 4 });
  const frames = [];
  const cancelled = [];
  if (frameCallbacks) {
    video.requestVideoFrameCallback = (callback) => frames.push(callback);
    video.cancelVideoFrameCallback = (handle) => cancelled.push(handle);
  }
  return { dock, veil, canvas, message, caption, restore, video, drawn, frames, cancelled };
}

const veilState = (veil) => veil.dataset.veil ?? '';

test('a channel switch shows black at once, fades the last frame and shows the mark only after 250 ms', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, canvas, video, drawn } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  assert.equal(veilState(veil), '');

  controller.showSwitching();
  assert.equal(veilState(veil), 'switching');
  assert.equal(veil.getAttribute('aria-hidden'), 'false');
  assert.equal(drawn.length, 1, 'the frame on screen is drawn before the video is cleared');
  assert.deepEqual([canvas.width, canvas.height], [960, 540], 'the snapshot is kept small');
  assert.equal(canvas.classList.contains('is-fading'), true);
  assert.equal(veil.dataset.veilLogo, undefined);
  t.mock.timers.tick(VEIL_LOGO_DELAY_MS - 1);
  assert.equal(veil.dataset.veilLogo, undefined, 'quick surfing never flashes the mark');
  t.mock.timers.tick(1);
  assert.equal(veil.dataset.veilLogo, 'true');
  assert.equal(VEIL_LOGO_DELAY_MS, 250);
});

test('the veil lifts on the first decoded frame, and a passed channel cannot lift it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video, frames, cancelled } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  controller.showSwitching();
  controller.revealOnFirstFrame();
  controller.revealOnFirstFrame();
  assert.equal(frames.length, 1);
  // Surfing on before that frame: a new switch, and the old wait is cancelled.
  controller.showSwitching();
  assert.deepEqual(cancelled, [1]);
  frames[0]();
  assert.equal(veilState(veil), 'switching', 'a stale frame callback leaves the veil up');
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), 'switching', 'and so does its safety timer');

  controller.revealOnFirstFrame();
  frames[1]();
  assert.equal(veilState(veil), '');
  assert.equal(veil.dataset.veilWas, 'switching', 'it fades out looking as it did');
  assert.equal(veil.getAttribute('aria-hidden'), 'true');

  controller.showSwitching();
  controller.revealOnFirstFrame();
  frames[0]();
  controller.showSwitching();
  assert.equal(cancelled.at(-1), 3, 'stale frames leave the current frame handle intact');

  // No frame callback at all: the safety timer lifts it, never stuck.
  controller.showSwitching();
  controller.revealOnFirstFrame();
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), '');
});

test('without requestVideoFrameCallback the veil waits for playing or a short timer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video } = makeDock({ frameCallbacks: false });
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  video.paused = true;
  controller.showSwitching();
  controller.revealOnFirstFrame();
  assert.equal(veilState(veil), 'switching');
  video.emit('playing');
  assert.equal(veilState(veil), '');

  controller.showSwitching();
  controller.revealOnFirstFrame();
  t.mock.timers.tick(FIRST_FRAME_FALLBACK_MS - 1);
  assert.equal(veilState(veil), 'switching');
  t.mock.timers.tick(1);
  assert.equal(veilState(veil), '');

  // Already playing: lifted at once.
  video.paused = false;
  controller.showSwitching();
  controller.revealOnFirstFrame();
  assert.equal(veilState(veil), '');
  // A `playing` from a lifted, older switch changes nothing.
  video.paused = true;
  controller.showSwitching();
  video.emit('playing');
  assert.equal(veilState(veil), 'switching');
});

test('a frame that cannot be drawn leaves a plain black veil', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, canvas, video } = makeDock();
  canvas.drawError = new DOMException('tainted', 'SecurityError');
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  controller.showSwitching();
  assert.equal(veilState(veil), 'switching');
  assert.equal(canvas.classList.contains('is-fading'), false);

  // Nothing on screen yet (no picture data): nothing drawn either.
  const blank = makeDock();
  blank.video.readyState = 1;
  createVideoVeil({ dock: blank.dock, video: blank.video, reducedMotion: () => false }).showSwitching();
  assert.equal(blank.drawn.length, 0);
  assert.equal(veilState(blank.veil), 'switching');
});

test('a failed start shows its message in the veil; a retry brings the mark back', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, message, video } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  controller.showSwitching();
  t.mock.timers.tick(VEIL_LOGO_DELAY_MS);
  controller.showError('This stream could not be played');
  assert.equal(veilState(veil), 'switching');
  assert.equal(message.textContent, 'This stream could not be played');
  assert.equal(veil.dataset.veilError, 'true');
  assert.equal(veil.dataset.veilLogo, undefined, 'the message replaces the mark');

  controller.showSwitching();
  assert.equal(message.textContent, '');
  assert.equal(veil.dataset.veilError, undefined);
  t.mock.timers.tick(VEIL_LOGO_DELAY_MS);
  assert.equal(veil.dataset.veilLogo, 'true');
});

test('the switching veil names what is loading; an error or clear() removes the caption', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, caption, message, video } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  controller.showSwitching({ caption: `Loading News One${ELLIPSIS}` });
  assert.equal(caption.textContent, `Loading News One${ELLIPSIS}`);
  assert.equal(controller.caption(), `Loading News One${ELLIPSIS}`);
  // CSS shows it only with the mark, so it waits for the same 250 ms.
  assert.equal(veil.dataset.veilLogo, undefined);
  t.mock.timers.tick(VEIL_LOGO_DELAY_MS);
  assert.equal(veil.dataset.veilLogo, 'true');
  // The next channel (or a backup stream) replaces it while the veil stays.
  controller.showSwitching({ caption: `Loading News Two${ELLIPSIS}` });
  assert.equal(caption.textContent, `Loading News Two${ELLIPSIS}`);
  controller.showError('This stream could not be played');
  assert.equal(caption.textContent, '', 'the error message says what happened');
  assert.equal(message.textContent, 'This stream could not be played');
  controller.showSwitching({ caption: `Loading News Two${ELLIPSIS}` });
  assert.equal(caption.textContent, `Loading News Two${ELLIPSIS}`, 'a retry names it again');
  controller.clear();
  assert.equal(controller.caption(), '');
  assert.equal(caption.textContent, '');
  assert.equal(veilState(veil), '');
  // Without a caption (older callers) nothing is written.
  controller.showSwitching();
  assert.equal(caption.textContent, '');
  // The commercial veil never shows a caption.
  setVideoVeil(veil, 'commercial', { caption: `Loading X${ELLIPSIS}` });
  assert.equal(caption.textContent, '');
});

test('reduced motion: no snapshot fade and the mark at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, canvas, video, drawn } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => true });
  controller.showSwitching();
  assert.equal(veilState(veil), 'switching');
  assert.equal(drawn.length, 0);
  assert.equal(canvas.classList.contains('is-fading'), false);
  assert.equal(veil.dataset.veilLogo, 'true');
});

test('commercial outranks switching, and clear() always lifts the veil', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video, frames } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  controller.setCommercial(true);
  assert.equal(veilState(veil), 'commercial');
  // The same channel reconnects under the commercial: it stays a commercial.
  controller.showSwitching();
  assert.equal(veilState(veil), 'commercial');
  controller.revealOnFirstFrame();
  frames.at(-1)();
  assert.equal(veilState(veil), 'commercial');
  controller.setCommercial(false);
  assert.equal(veilState(veil), '');
  assert.equal(veil.dataset.veilWas, 'commercial');

  for (const raise of [() => controller.showSwitching(), () => controller.setCommercial(true),
    () => controller.showError('Reconnecting...')]) {
    raise();
    assert.notEqual(veilState(veil), '');
    controller.clear();
    assert.equal(veilState(veil), '');
    assert.equal(controller.state(), '');
  }
  // A logo timer from a cleared switch does nothing later.
  controller.showSwitching();
  controller.clear();
  t.mock.timers.tick(VEIL_LOGO_DELAY_MS);
  assert.equal(veilState(veil), '');
  // Without a dock the controller still keeps its state.
  const bare = createVideoVeil();
  bare.showSwitching();
  assert.equal(bare.state(), 'switching');
  bare.clear();
  setVideoVeil(null, 'switching');
});

test('the volume ramp ends exactly on its target and can be cancelled', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const steps = [];
  rampValue({ from: 1, to: COMMERCIAL_DUCK, onStep: (value, last) => steps.push([value, last]) });
  assert.equal(steps.length, 0);
  for (let elapsed = 0; elapsed < COMMERCIAL_RAMP_MS; elapsed += 20) t.mock.timers.tick(20);
  assert.deepEqual(steps.at(-1), [COMMERCIAL_DUCK, true]);
  assert.ok(steps.length >= 5, 'several small steps, not one jump');
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i][0] <= steps[i - 1][0]);

  const immediate = [];
  rampValue({ from: 0.4, to: 1, durationMs: 0, onStep: (value, last) => immediate.push([value, last]) });
  assert.deepEqual(immediate, [[1, true]]);

  const cancelledSteps = [];
  const cancel = rampValue({ from: 1, to: 0.4, onStep: (value) => cancelledSteps.push(value) });
  t.mock.timers.tick(40);
  cancel();
  const seen = cancelledSteps.length;
  t.mock.timers.tick(COMMERCIAL_RAMP_MS);
  assert.equal(cancelledSteps.length, seen);
  assert.equal(COMMERCIAL_PERCENT, 60);
});

function fullscreenDocument(dock) {
  const events = new EventTarget();
  const doc = {
    fullscreenElement: null,
    addEventListener: (type, fn, options) => events.addEventListener(type, fn, options),
    removeEventListener: (type, fn) => events.removeEventListener(type, fn),
    dispatchEvent: (event) => events.dispatchEvent(event),
    async exitFullscreen() {
      doc.fullscreenElement = null;
      events.dispatchEvent(new Event('fullscreenchange'));
    },
  };
  dock.requests = 0;
  dock.requestFullscreen = async () => {
    dock.requests++;
    doc.fullscreenElement = dock;
    events.dispatchEvent(new Event('fullscreenchange'));
  };
  return doc;
}

test('the dock, not the bare video, goes full screen: button, double click and F', async () => {
  const { dock, video } = makeDock();
  const button = new FakeElement('video-fullscreen-btn', 'button');
  const doc = fullscreenDocument(dock);
  const fullscreen = bindDockFullscreen({ dock, button, video, doc });
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(button.getAttribute('aria-label'), 'Full screen');

  button.dispatchEvent(new Event('click'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(doc.fullscreenElement, dock);
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(button.getAttribute('aria-label'), 'Exit full screen');
  assert.equal(dock.classList.contains('is-fullscreen'), true);

  const dblclick = new Event('dblclick', { cancelable: true });
  video.dispatchEvent(dblclick);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dblclick.defaultPrevented, true);
  assert.equal(doc.fullscreenElement, null);
  assert.equal(button.getAttribute('aria-pressed'), 'false');

  const key = (init) => Object.assign(new Event('keydown', { cancelable: true }), init);
  const typing = key({ key: 'f' });
  Object.defineProperty(typing, 'target', { value: { tagName: 'INPUT' } });
  dock.dispatchEvent(typing);
  dock.dispatchEvent(key({ key: 'f', ctrlKey: true }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dock.requests, 1, 'typing and shortcuts with modifiers are left alone');
  const press = key({ key: 'F' });
  dock.dispatchEvent(press);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(press.defaultPrevented, true);
  assert.equal(fullscreen.isFullscreen(), true);

  // Refused (no user gesture): nothing breaks and the button stays honest.
  doc.fullscreenElement = null;
  dock.requestFullscreen = async () => { throw new TypeError('not allowed'); };
  await fullscreen.toggle();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
});

test('markup and CSS: native full screen off, dock full screen, veil states and reduced motion', async () => {
  const [html, css] = await Promise.all([read('src/index.html'), read('src/styles/base.css')]);
  assert.match(html, /<video id="video-el"[^>]*controlslist="nodownload nofullscreen"/);
  const dock = html.match(/<div id="video-dock" class="video-dock">([\s\S]*?)\n {6}<\/div>/)[1];
  assert.match(dock, /<button id="video-size-btn"[\s\S]*<button id="video-fullscreen-btn" class="video-fullscreen-btn" type="button" aria-pressed="false"/);
  assert.match(dock, /<button id="video-commercial-btn" class="video-commercial-btn" type="button" hidden aria-pressed="false"/);
  assert.match(dock, /<div class="video-veil" aria-hidden="true">\s*<canvas class="video-veil-snapshot"/);
  assert.match(dock, /<svg class="video-veil-logo"[^>]*>[\s\S]*?<\/svg>\n\s*<p class="video-veil-caption" aria-hidden="true"><\/p>\n\s*<p class="video-veil-message"/);
  assert.ok(!html.includes('\r\n'), 'index.html keeps LF line ends');
  assert.match(dock, /<button type="button" class="video-veil-restore"[^>]*>\s*<span class="video-veil-pill">Commercial break &mdash; click to restore<\/span>/);
  assert.doesNotMatch(html, /video-loading/);

  assert.doesNotMatch(css, /video-loading|video:fullscreen|#video-el:fullscreen/);
  assert.match(css, /#video-dock:fullscreen video \{[^}]*width: 100%;\s*height: 100%;[^}]*background: #000;/);
  assert.match(css, /#video-dock:fullscreen video:where\(:not\(\.video-fit-fill\)\) \{ object-fit: contain; \}/);
  assert.match(css, /\.video-veil\[data-veil\] \{\s*opacity: 1;/);
  assert.match(css, /\.video-veil \{[^}]*transition: opacity 220ms ease/);
  assert.match(css, /\.video-veil\[data-veil="commercial"\] \{\s*pointer-events: auto;\s*transition: opacity 200ms ease;/);
  assert.match(css, /\[data-veil="commercial"\][^{]*\{\s*background: rgba\(0, 0, 0, 0\.78\);/);
  assert.match(css, /\.video-veil-snapshot\.is-fading \{ animation: video-veil-snapshot-out 200ms ease forwards; \}/);
  assert.match(css, /\[data-veil-logo\] \.video-veil-logo \{\s*opacity: \.25;/);
  const veilRules = [...css.matchAll(/[^{}]*video-veil[^{}]*\{[^}]*\}/g)].map(([rule]) => rule);
  assert.ok(veilRules.length > 5);
  // The only endless animation is the mark's breathing, and only while a
  // switching veil shows the mark: 0% CPU at rest.
  const endless = veilRules.filter((rule) => /infinite/.test(rule));
  assert.equal(endless.length, 1);
  assert.match(endless[0], /\n\.video-veil\[data-veil="switching"\]\[data-veil-logo\] \.video-veil-logo \{\s*animation: video-veil-breathe 2400ms ease-in-out 200ms infinite;/);
  assert.match(css, /@keyframes video-veil-breathe \{\s*0%, 100% \{ opacity: \.25; \}\s*50% \{ opacity: \.5; \}/);
  // The caption: hidden unless the mark shows (its delay; never over an error).
  assert.match(css, /\.video-veil-caption \{[^}]*max-width: 85%;[^}]*font-size: 12px;[^}]*white-space: nowrap;\s*text-overflow: ellipsis;\s*color: rgba\(255, 255, 255, 0\.72\);\s*opacity: 0;/);
  assert.match(css, /\.video-veil\[data-veil="switching"\]\[data-veil-logo\] \.video-veil-caption \{ opacity: 1; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.video-veil,\s*\.video-veil\[data-veil="commercial"\],\s*\.video-veil-logo,\s*\.video-veil-caption \{ transition: none; \}\s*\.video-veil\[data-veil="switching"\]\[data-veil-logo\] \.video-veil-logo \{ animation: none; \}\s*\.video-veil-snapshot\.is-fading \{ animation: none; opacity: 0; \}/);
  // The player bar while a stream connects: a ring on Play and "Loading..."
  // before the item's own line, both after 250 ms; a static ring for reduced motion.
  assert.match(css, /#player-play::after \{[^}]*opacity: 0;/);
  assert.match(css, /#player-bar\.is-connecting #player-play::after \{[^}]*transition: opacity 150ms ease 250ms;\s*animation: player-connecting-spin 900ms linear 250ms infinite;/);
  assert.match(css, /#player-bar\.is-connecting #player-source\.is-item-line::before \{\s*content: "Loading\\2026  \\00b7  ";\s*animation: player-connecting-wait 250ms step-end;/);
  assert.match(css, /@keyframes player-connecting-wait \{\s*from \{ font-size: 0; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*#player-bar\.is-connecting #player-play::after \{[^}]*animation: none;/);
  assert.doesNotMatch(css, /[^\x00-\x7f]/, 'base.css stays ASCII');
  // The buttons sit over the veil and show on hover or focus, also in full screen.
  assert.match(css, /\.video-dock:hover :is\(\.video-fullscreen-btn, \.video-commercial-btn\),\s*:is\(\.video-fullscreen-btn, \.video-commercial-btn\):focus-visible/);
  assert.match(css, /\.video-commercial-btn\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.is-commercial-ducked \{ opacity: \.6; \}/);
  // The windowed switching height never applies to the full-screen dock.
  assert.match(css, /#app\.video-switching\[data-video-clearance\] [^{]*\.video-dock:where\(:not\(:fullscreen\)\) video \{/);
});

test('ASCII only in the new veil module and test', async () => {
  for (const path of ['src/lib/video-veil.js', 'tests/iptv-transitions-and-commercial.test.js']) {
    assert.doesNotMatch(await read(path), /[^\x00-\x7f]/, path);
  }
});

function apiResponse(status, payload) {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

function item(id, type, { delivery } = {}) {
  return {
    id: `test:${id}`,
    title: id,
    source: 'internet-archive',
    type,
    ...(delivery ? { delivery } : {}),
    stream_kind: type === 'radio' ? 'audio' : 'video',
    stream_url: `https://media.example/${id}.${type === 'radio' ? 'mp3' : 'mp4'}`,
    thumbnail: '',
    country: '',
    language: '',
  };
}

test('player: switching veil, Commercial duck and its auto-restore on live TV', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const { app } = elements;
  const video = elements['video-el'];
  const volume = elements['player-volume'];
  const readout = elements['player-volume-readout'];
  const parts = makeDock();
  const { dock, veil, message, caption, restore, drawn } = parts;
  const bar = elements['player-bar'];
  const playButton = elements['player-play'];
  document.register(dock);
  const commercialButton = document.register(new FakeElement('video-commercial-btn', 'button'));
  commercialButton.hidden = true;
  const fullscreenButton = document.register(new FakeElement('video-fullscreen-btn', 'button'));
  const docEvents = fullscreenDocument(dock);
  Object.assign(document, {
    addEventListener: docEvents.addEventListener,
    removeEventListener: docEvents.removeEventListener,
    dispatchEvent: docEvents.dispatchEvent,
    exitFullscreen: docEvents.exitFullscreen,
    fullscreenElement: null,
  });
  Object.defineProperty(docEvents, 'fullscreenElement', {
    get: () => document.fullscreenElement,
    set: (value) => { document.fullscreenElement = value; },
  });
  video.hidden = true;
  video.getBoundingClientRect = () => ({ height: video.hidden ? 0 : 180 });
  let frames = [];
  video.requestVideoFrameCallback = (callback) => frames.push(callback);
  video.cancelVideoFrameCallback = () => {};
  t.mock.method(video, 'load', function () {
    this.readyState = this.videoWidth = this.videoHeight = 0;
  });
  globalThis.document = document;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  let refusedUrl = '';
  let nextRelay = 0;
  let gateRelay;
  let gateResolution;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === 'https://media.example/manifest.json') {
      await gateResolution();
      return apiResponse(200, ['https://media.example/resolved.mp4']);
    }
    if (path === '/api/v1/session') return apiResponse(200, { ok: true, data: { token: 'commercial-test' }, error: null });
    if (path === '/api/v1/media/register') {
      const { url } = JSON.parse(options.body);
      if (gateRelay) await gateRelay(url);
      if (url === refusedUrl) {
        return apiResponse(502, { ok: false, error: { code: 'MEDIA_CONNECT_FAILED' } });
      }
      const id = `commercial_test_media_1234567890_${++nextRelay}`;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: `/api/v1/media/${id}` }, error: null });
    }
    if (options?.headers?.Range) return new Response(null, { status: 206 });
    if (String(path).endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    throw new Error(`Unexpected player request: ${path}`);
  });
  const player = await import('../src/lib/player.js?iptv-commercial');
  player.initPlayer();
  const { mode } = getState();
  setMode('library');
  t.after(() => {
    player.stop();
    setMode(mode);
  });

  const picture = () => {
    Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 1 });
    video.emit('loadedmetadata');
    video.readyState = 2;
    video.emit('loadeddata');
  };
  const settle = () => t.mock.timers.tick(COMMERCIAL_RAMP_MS + 20);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ~ ${expected}`);
  const escape = () => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
    document.dispatchEvent(event);
    return event;
  };

  assert.equal(volume.value, '80');
  near(video.volume, 0.8);

  setMode('tuner');
  for (const from of ['idle', 'radio']) {
    if (from === 'radio') await player.playItem(item('outgoing-radio', 'radio'));
    assert.equal(video.hidden, true);
    let relayReady;
    const holdRelay = new Promise((resolve) => { relayReady = resolve; });
    const relayStarted = new Promise((resolve) => {
      gateRelay = () => { resolve(); return holdRelay; };
    });
    video.autoEvents = false;
    frames = [];
    const opening = player.playItem(item(`first-from-${from}`, 'tv'));
    assert.equal(video.hidden, false, `dock opens from ${from} before relay setup`);
    assert.equal(app.classList.contains('has-video'), true);
    assert.equal(app.classList.contains('video-switching'), true, 'Tuner shows the dock instead of its placeholder');
    assert.equal(veilState(veil), 'switching');
    assert.equal(veil.dataset.veilLogo, 'true');
    assert.equal(caption.textContent, `Loading first-from-${from}${ELLIPSIS}`);
    assert.equal(bar.classList.contains('is-connecting'), true);
    assert.equal(playButton.getAttribute('aria-busy'), 'true');
    assert.equal(elements['player-source'].classList.contains('is-item-line'), true);
    await relayStarted;
    t.mock.timers.tick(3_000);
    assert.equal(veilState(veil), 'switching');
    assert.equal(bar.classList.contains('is-connecting'), true);
    gateRelay = null;
    relayReady();
    await opening;
    assert.equal(drawn.length, 0, 'a new dock never snapshots another item');
    video.emit('play');
    video.emit('waiting');
    assert.equal(bar.classList.contains('is-connecting'), true, 'play can precede usable media');
    picture();
    video.emit('playing');
    assert.equal(bar.classList.contains('is-connecting'), false);
    assert.equal(playButton.getAttribute('aria-busy'), null);
    assert.equal(veilState(veil), 'switching');
    frames.at(-1)();
    assert.equal(veilState(veil), '');
    assert.equal(caption.textContent, '');
    elements['player-stop'].dispatchEvent(new Event('click'));
    t.mock.timers.tick(260);
    video.autoEvents = true;
  }

  let resolveManifest;
  const holdManifest = new Promise((resolve) => { resolveManifest = resolve; });
  const resolutionStarted = new Promise((resolve) => {
    gateResolution = () => { resolve(); return holdManifest; };
  });
  const resolving = player.playItem({
    ...item('resolving-tv', 'tv'), source: 'nasa', stream_url: '',
    _extra: { needsResolve: true, manifestUrl: 'https://media.example/manifest.json' },
  });
  await resolutionStarted;
  const sourceLine = elements['player-source'];
  assert.equal(sourceLine.textContent, `Resolving stream${ELLIPSIS}`);
  assert.equal(sourceLine.classList.contains('is-item-line'), false);
  assert.equal(bar.classList.contains('is-connecting'), true);
  elements['player-stop'].dispatchEvent(new Event('click'));
  resolveManifest();
  await resolving;
  t.mock.timers.tick(260);
  assert.equal(video.hidden, true);
  assert.equal(veilState(veil), '');
  assert.equal(bar.classList.contains('is-connecting'), false);
  setMode('library');

  // A film (on demand): no Commercial button, and Commercial cannot start.
  await player.playItem(item('film', 'video', { delivery: 'on-demand' }));
  picture();
  frames.at(-1)();
  assert.equal(video.hidden, false);
  assert.equal(commercialButton.hidden, true);
  assert.equal(dock.classList.contains('is-live-video'), false);
  assert.equal(player.setCommercial(true), false);
  assert.equal(player.isCommercialActive(), false);

  // Film to live TV is a video-to-video switch: the veil, with the old frame.
  const firstTv = item('first-tv', 'tv');
  const changing = player.playItem(firstTv);
  assert.equal(veilState(veil), 'switching');
  assert.equal(app.classList.contains('video-switching'), true);
  assert.equal(drawn.length, 1, 'the last frame was drawn before the video was cleared');
  assert.equal(caption.textContent, `Loading first-tv${ELLIPSIS}`, 'the veil names the channel coming');
  await changing;
  assert.equal(veilState(veil), 'switching', 'attached but no picture yet');
  // Playing: the bar's connecting cue is gone.
  assert.equal(bar.classList.contains('is-connecting'), false);
  assert.equal(playButton.getAttribute('aria-busy'), null);
  // Live TV shows the Commercial button.
  assert.equal(commercialButton.hidden, false);
  assert.equal(dock.classList.contains('is-live-video'), true);
  frames = [];
  picture();
  assert.equal(app.classList.contains('video-switching'), false);
  assert.equal(veilState(veil), 'switching', 'held until the first decoded frame');
  assert.equal(frames.length, 1);
  video.emit('playing');
  assert.equal(frames.length, 1, 'playing does not replace the pending frame callback');
  frames[0]();
  assert.equal(veilState(veil), '');

  // Buffering mid-stream never raises the veil.
  video.emit('waiting');
  assert.equal(veilState(veil), '');

  // Commercial: the dark veil and -60% volume, ramped; the saved level stays.
  commercialButton.dispatchEvent(new Event('click'));
  assert.equal(player.isCommercialActive(), true);
  assert.equal(veilState(veil), 'commercial');
  assert.equal(commercialButton.getAttribute('aria-pressed'), 'true');
  assert.ok(video.volume > 0.32 && video.volume <= 0.8, 'ramping, not a jump');
  settle();
  near(video.volume, 0.8 * COMMERCIAL_DUCK);
  near(elements['audio-el'].volume, 0.8 * COMMERCIAL_DUCK);
  assert.equal(volume.value, '80', 'the saved level is not the lowered one');
  assert.equal(volume.title, 'Volume 80% (commercial -60%)');
  assert.equal(readout.getAttribute('aria-label'), 'Volume 80 (commercial -60%)');
  assert.equal(readout.classList.contains('is-commercial-ducked'), true);
  // Our own lowered level coming back as volumechange is not the user's.
  video.emit('volumechange');
  assert.equal(volume.value, '80');
  assert.equal(player.isCommercialActive(), true);

  // The bar's stepper sets the saved level; the duck stays on top of it.
  player.setVolume(50);
  assert.equal(volume.value, '50');
  near(video.volume, 0.5 * COMMERCIAL_DUCK);
  video.emit('volumechange');
  assert.equal(volume.value, '50');
  assert.equal(player.isCommercialActive(), true);

  // Mute is separate: ending Commercial never unmutes.
  player.setMuted(true);
  escape();
  assert.equal(player.isCommercialActive(), false, 'Escape restores');
  settle();
  near(video.volume, 0.5);
  assert.equal(video.muted, true);
  assert.equal(readout.classList.contains('is-commercial-ducked'), false);
  assert.equal(volume.title, 'Volume 50%');
  player.setMuted(false);

  // Clicking anywhere on the veil restores at once.
  player.toggleCommercial();
  settle();
  restore.dispatchEvent(new Event('click'));
  assert.equal(player.isCommercialActive(), false);
  assert.equal(veilState(veil), '');
  settle();
  near(video.volume, 0.5);

  // Moving the video's own volume during a commercial ends it; that level is adopted.
  player.toggleCommercial();
  settle();
  video.volume = 0.7;
  video.emit('volumechange');
  assert.equal(player.isCommercialActive(), false);
  assert.equal(volume.value, '70');
  near(elements['audio-el'].volume, 0.7);
  settle();
  near(video.volume, 0.7);

  // During a sleep-timer fade the fade keeps the live volume; the level it
  // restores follows the duck.
  player.toggleCommercial();
  video.dataset.preFadeVol = '0.7';
  video.volume = 0.3;
  settle();
  near(Number(video.dataset.preFadeVol), 0.7 * COMMERCIAL_DUCK);
  assert.equal(video.volume, 0.3);
  video.volume = Number(video.dataset.preFadeVol);
  delete video.dataset.preFadeVol;
  video.emit('volumechange');
  assert.equal(player.isCommercialActive(), true, 'sleep cancellation keeps the duck');
  assert.equal(volume.value, '70');
  video.dataset.preFadeVol = String(video.volume);
  player.toggleCommercial();
  settle();
  near(Number(video.dataset.preFadeVol), 0.7);
  delete video.dataset.preFadeVol;
  video.volume = 0.7;

  // Escape belongs to full screen first.
  player.toggleCommercial();
  assert.match(commercialButton.title, /\(Esc\)/);
  document.fullscreenElement = dock;
  document.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(commercialButton.title, 'End commercial break');
  escape();
  assert.equal(player.isCommercialActive(), true);
  document.fullscreenElement = null;
  document.dispatchEvent(new Event('fullscreenchange'));
  assert.match(commercialButton.title, /\(Esc\)/);

  // The same channel again (a reconnect) keeps the commercial.
  frames = [];
  await player.playItem(firstTv);
  assert.equal(player.isCommercialActive(), true);
  assert.equal(veilState(veil), 'commercial');
  picture();
  frames.at(-1)?.();
  assert.equal(veilState(veil), 'commercial');
  settle();
  near(video.volume, 0.7 * COMMERCIAL_DUCK);

  // Another channel ends it at once and hands the veil to the switch.
  frames = [];
  const beforeSwitch = drawn.length;
  const nextChannel = player.playItem(item('second-tv', 'tv'));
  assert.equal(player.isCommercialActive(), false);
  assert.equal(veilState(veil), 'switching');
  assert.equal(caption.textContent, `Loading second-tv${ELLIPSIS}`, 'the caption follows the channel');
  assert.equal(drawn.length, beforeSwitch, 'the outgoing advertising frame stays covered');
  near(video.volume, 0.7);
  await nextChannel;
  picture();
  frames.at(-1)();
  assert.equal(veilState(veil), '');

  // Rapid surfing: a channel passed before its frame cannot lift the veil.
  frames = [];
  await player.playItem(item('surf-a', 'tv'));
  picture();
  const staleFrame = frames.at(-1);
  await player.playItem(item('surf-b', 'tv'));
  staleFrame();
  assert.equal(veilState(veil), 'switching');
  picture();
  frames.at(-1)();
  assert.equal(veilState(veil), '');

  // A backup stream after a refused one: the veil stays up, no error flashes.
  const withBackup = item('tv-with-backup', 'tv');
  refusedUrl = withBackup.stream_url;
  withBackup._extra = { backupStreamUrls: ['https://media.example/tv-backup.mp4'] };
  let releaseFirstAttempt;
  let releaseBackup;
  let sawFirstAttempt;
  let sawBackup;
  const firstAttempt = new Promise((resolve) => { sawFirstAttempt = resolve; });
  const backupAttempt = new Promise((resolve) => { sawBackup = resolve; });
  gateRelay = (url) => new Promise((resolve) => {
    if (url === refusedUrl) {
      releaseFirstAttempt = resolve;
      sawFirstAttempt();
    } else {
      releaseBackup = resolve;
      sawBackup();
    }
  });
  frames = [];
  const failingOver = player.playItem(withBackup);
  await firstAttempt;
  assert.match(sourceLine.textContent, /^Trying stream 1 of 2/);
  assert.equal(sourceLine.classList.contains('is-item-line'), false);
  releaseFirstAttempt();
  await backupAttempt;
  assert.match(sourceLine.textContent, /^Stream 1 failed - trying backup 2 of 2/);
  assert.equal(sourceLine.classList.contains('is-item-line'), false);
  assert.equal(bar.classList.contains('is-connecting'), true);
  assert.equal(caption.textContent, `Loading tv-with-backup${ELLIPSIS}`);
  gateRelay = null;
  releaseBackup();
  await failingOver;
  assert.equal(veilState(veil), 'switching');
  assert.equal(veil.dataset.veilError, undefined);
  picture();
  frames.at(-1)();
  assert.equal(veilState(veil), '');
  refusedUrl = '';

  // A failed start says so in the veil instead of a dead black box.
  video.playError = new Error('blocked');
  await player.playItem(item('failed-tv', 'tv'));
  assert.equal(veilState(veil), 'switching');
  assert.equal(veil.dataset.veilError, 'true');
  assert.notEqual(message.textContent, '');
  assert.equal(caption.textContent, '', 'the error message replaces the caption');
  assert.equal(bar.classList.contains('is-connecting'), false, 'a failed start is not still connecting');
  video.playError = null;
  // Playing again under it (Play pressed) lifts it on the first frame.
  frames = [];
  await player.playItem(item('recovered-tv', 'tv'));
  assert.equal(veil.dataset.veilError, undefined);
  picture();
  frames.at(-1)();
  assert.equal(veilState(veil), '');

  // A relay failure before attachment keeps the dock and its error visible.
  refusedUrl = 'https://media.example/unreachable-tv.mp4';
  await player.playItem(item('unreachable-tv', 'tv'));
  assert.equal(video.hidden, false);
  assert.equal(veil.dataset.veilError, 'true');
  assert.notEqual(message.textContent, '');
  refusedUrl = '';
  await player.playItem(item('reachable-tv', 'tv'));
  picture();
  frames.at(-1)();
  assert.equal(veilState(veil), '');

  // Audio only ends the commercial and the video leaves without a veil.
  player.toggleCommercial();
  settle();
  video.readyState = 0;
  video.emit('error');
  assert.equal(veil.dataset.veilError, 'true', 'a TV error is visible even during Commercial');
  assert.equal(app.classList.contains('video-switching'), true, 'the Tuner keeps the dock visible without a frame');
  assert.equal(caption.textContent, '');
  assert.equal(bar.classList.contains('is-connecting'), false);
  await player.playItem(item('radio', 'radio'));
  assert.equal(player.isCommercialActive(), false);
  assert.equal(veilState(veil), '');
  near(video.volume, 0.7);

  // Stop restores the full volume at once.
  await player.playItem(item('before-stop', 'tv'));
  picture();
  frames.at(-1)?.();
  player.toggleCommercial();
  settle();
  near(video.volume, 0.7 * COMMERCIAL_DUCK);
  player.stop();
  assert.equal(player.isCommercialActive(), false);
  near(video.volume, 0.7);
  assert.equal(bar.classList.contains('is-connecting'), false, 'Stop ends the connecting cue');
  assert.equal(playButton.getAttribute('aria-busy'), null);
  assert.equal(caption.textContent, '');
  assert.equal(veilState(veil), '');
  assert.equal(volume.value, '70');

  // A channel change during the upward ramp restores the saved volume immediately.
  await player.playItem(item('before-ramp-switch', 'tv'));
  picture();
  player.toggleCommercial();
  settle();
  player.toggleCommercial();
  assert.equal(player.isCommercialActive(), false);
  near(video.volume, 0.7 * COMMERCIAL_DUCK);
  await player.playItem(item('after-ramp-switch', 'tv'));
  near(video.volume, 0.7);
  picture();
  frames.at(-1)();

  // The full-screen button asks for the dock.
  await player.playItem(item('fullscreen-tv', 'tv'));
  fullscreenButton.dispatchEvent(new Event('click'));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(dock.requests, 1);
  assert.equal(document.fullscreenElement, dock);
  assert.equal(fullscreenButton.getAttribute('aria-pressed'), 'true');
  // The video going away leaves full screen.
  player.stop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(document.fullscreenElement, null);
});
