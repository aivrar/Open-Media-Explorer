import { readCss } from './helpers/read-css.js';
import { readPlayerSource } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { createPlayerDom, FakeElement, FakeMediaElement } from './helpers/fake-dom.js';
import { loadDashLibrary, resetDashLibraryForTests } from '../src/lib/dash-player.js';
import { PICTURE_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { emit, getState, setMode } from '../src/lib/state.js';
import { START_CONFIRM_MS, START_FAILOVER_MS } from '../src/lib/start-failover.js';
import {
  bindDockFullscreen, COMMERCIAL_DUCK, COMMERCIAL_PERCENT, COMMERCIAL_RAMP_MS, createVideoVeil,
  FIRST_FRAME_SAFETY_MS, rampValue, setVideoVeil, STEADY_FRAME_JUMP_SLACK_S, STEADY_FRAME_MIN_FRAMES,
  STEADY_FRAME_MIN_MEDIA_S, STEADY_FRAME_MIN_WALL_MS, VEIL_LOGO_DELAY_MS,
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
  Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 4, paused: false });
  const frames = [];
  const cancelled = [];
  if (frameCallbacks) {
    video.requestVideoFrameCallback = (callback) => frames.push(callback);
    video.cancelVideoFrameCallback = (handle) => cancelled.push(handle);
  }
  return { dock, veil, canvas, message, caption, restore, video, drawn, frames, cancelled };
}

const veilState = (veil) => veil.dataset.veil ?? '';

/**
 * Plays the pending frame wait like a real stream: frames 150 ms apart with
 * media time moving in step (requestVideoFrameCallback metadata), until the
 * wait stops asking. A steady wait lifts on the third frame, a plain one on
 * the first. The chained callbacks are dropped again so the frame counts
 * the tests assert stay what they were.
 */
function playSteadyFrames(frames, { count = 4, stepMs = 150, startMs = 10_000 } = {}) {
  const start = frames.length;
  let callback = frames.at(-1);
  for (let i = 0; i < count && callback; i++) {
    const before = frames.length;
    callback(startMs + i * stepMs, { mediaTime: (i * stepMs) / 1000 });
    callback = frames.length > before ? frames.at(-1) : null;
  }
  frames.length = start;
}

/** Counts every lift of the veil (aria-hidden going to true). */
function countLifts(veil) {
  const lifts = [];
  const setAttribute = veil.setAttribute.bind(veil);
  veil.setAttribute = (name, value) => {
    if (name === 'aria-hidden' && value === 'true') lifts.push(name);
    setAttribute(name, value);
  };
  return lifts;
}

test('local Computer videos open the dark loading veil like TV and reset the picture shape', async () => {
  const source = await readPlayerSource();
  assert.match(source, /const openVideo = pictureExpected && !keepVideo && !\(local && \(computerRowError \|\| keepComputerTracks\)\);/);
  assert.doesNotMatch(source, /const openVideo = pictureExpected && !local/);
  assert.match(source, /immediate: openVideo/);
  assert.match(source, /removeProperty\?\.\('--picture-ratio'\)/);
});

test('a loading floating dock holds 16:9 instead of a short box', async () => {
  const css = await readCss('src/styles/base.css');
  const head = "#app.video-switching :where(#view-host:not([data-mode='tuner'])) ~ .video-dock:where(:not(:fullscreen)) video {";
  const start = css.indexOf(head);
  assert.ok(start >= 0, 'switching dock rule exists');
  const body = css.slice(start, css.indexOf('}', start));
  assert.match(body, /aspect-ratio: var\(--picture-ratio, 1\.777778\)/);
  assert.match(body, /height: auto/);
  assert.ok(start < css.indexOf('#app.video-switching[data-video-clearance] :where('), 'kept height still wins once reserved');
});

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

  // No frame callback at all: the safety timer lifts a playing picture, never stuck.
  video.paused = false;
  controller.showSwitching();
  controller.revealOnFirstFrame();
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), '');
});

test('without frame callbacks, ready playback or a user pause reveals immediately', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video } = makeDock({ frameCallbacks: false });
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  video.paused = true;
  controller.showSwitching();
  assert.equal(controller.revealOnFirstFrame(), false);
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), 'switching');
  video.paused = false;
  assert.equal(controller.revealOnFirstFrame(), true);
  assert.equal(veilState(veil), '');

  video.paused = true;
  controller.showSwitching();
  assert.equal(controller.revealOnFirstFrame({ paused: true }), true);
  assert.equal(veilState(veil), '');
});

test('the frame wait stops polling when playback loses its picture', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video, frames, cancelled } = makeDock();
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  controller.showSwitching();
  controller.revealOnFirstFrame();
  video.readyState = 1;
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), 'switching');
  assert.deepEqual(cancelled, [1]);

  video.readyState = 2;
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS * 3);
  assert.equal(veilState(veil), 'switching', 'the old timer did not rearm');
  controller.revealOnFirstFrame();
  frames[0]();
  assert.equal(veilState(veil), 'switching', 'the old frame cannot complete the new wait');
  video.paused = true;
  frames[1]();
  assert.equal(veilState(veil), 'switching', 'a late callback cannot reveal an unintentional pause');

  assert.equal(controller.revealOnFirstFrame({ paused: true }), true);
  assert.equal(veilState(veil), '', 'a user pause shows the decoded frame immediately');

  controller.showSwitching();
  video.readyState = 1;
  assert.equal(controller.revealOnFirstFrame({ paused: true }), false);
  video.readyState = 2;
  assert.equal(controller.revealOnFirstFrame({ paused: true }), true, 'loadeddata can reveal while paused');
  assert.equal(veilState(veil), '');
});

test('steady: frames 0 and 1 never lift, a backwards step or live-edge leap restarts, steady playback lifts', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(STEADY_FRAME_MIN_FRAMES, 3);
  assert.equal(STEADY_FRAME_MIN_MEDIA_S, 0.25);
  assert.equal(STEADY_FRAME_MIN_WALL_MS, 300);
  assert.equal(STEADY_FRAME_JUMP_SLACK_S, 0.5);
  const { dock, veil, video, frames } = makeDock();
  const lifts = countLifts(veil);
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });
  const frame = (now, mediaTime) => frames.at(-1)(now, { mediaTime });

  controller.showSwitching();
  assert.equal(controller.revealOnFirstFrame({ steady: true }), true);
  assert.equal(controller.revealOnFirstFrame({ steady: true }), true, 'a second ask keeps the one wait');
  assert.equal(frames.length, 1);
  frame(1000, 10);
  assert.equal(veilState(veil), 'switching', 'frame 0 never lifts');
  assert.equal(frames.length, 2, 'frame 0 asks for the next frame');
  frame(1040, 10.04);
  assert.equal(veilState(veil), 'switching', 'frame 1 never lifts');

  // Backwards: the window starts again at this frame.
  frame(1080, 9);
  frame(1400, 9.32);
  assert.equal(veilState(veil), 'switching', 'two frames since the restart are not enough');
  // A live-edge leap: far more media time than wall time.
  frame(1440, 30);
  frame(1540, 30.1);
  frame(1640, 30.2);
  assert.equal(veilState(veil), 'switching', 'three frames, but only 0.2 s of media');
  frame(1700, 30.26);
  assert.equal(veilState(veil), 'switching', 'enough media, but only 260 ms of wall time');
  frame(1740, 30.3);
  assert.equal(veilState(veil), '', 'steady: frames, media time and wall time all met');
  assert.equal(lifts.length, 1);
  assert.equal(frames.length, 9, 'no frame is asked for after the lift');

  // Paused or lost data mid-window restarts it instead of lifting.
  controller.showSwitching();
  controller.revealOnFirstFrame({ steady: true });
  frame(2000, 40);
  frame(2150, 40.15);
  video.paused = true;
  frame(2300, 40.3);
  assert.equal(veilState(veil), 'switching', 'a paused frame cannot complete the window');
  video.paused = false;
  frame(2450, 40.45);
  frame(2600, 40.6);
  assert.equal(veilState(veil), 'switching', 'the window started again after the pause');
  frame(2750, 40.75);
  assert.equal(veilState(veil), '');

  // Without frame metadata (minimal mocks): frames and wall time only.
  controller.showSwitching();
  controller.revealOnFirstFrame({ steady: true });
  frames.at(-1)(3000);
  frames.at(-1)(3150);
  assert.equal(veilState(veil), 'switching');
  frames.at(-1)(3300);
  assert.equal(veilState(veil), '', 'three frames over 300 ms lift without mediaTime');

  // A 1 fps stream: the safety ceiling still lifts a playing picture.
  controller.showSwitching();
  controller.revealOnFirstFrame({ steady: true });
  frame(5000, 50);
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS - 1);
  assert.equal(veilState(veil), 'switching');
  t.mock.timers.tick(1);
  assert.equal(veilState(veil), '', 'never stuck behind the veil');

  // steady: false (the default) keeps the instant first-frame lift.
  controller.showSwitching();
  controller.revealOnFirstFrame();
  frames[frames.length - 1]();
  assert.equal(veilState(veil), '', 'frame 0 lifts a plain wait');
});

test('steady: a re-veil (media detaching) after frame 1 keeps the veil closed with no lift in between', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video, frames, cancelled } = makeDock();
  const lifts = countLifts(veil);
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  controller.showSwitching({ caption: 'Loading' });
  controller.revealOnFirstFrame({ steady: true });
  frames.at(-1)(1000, { mediaTime: 0 });
  frames.at(-1)(1040, { mediaTime: 0.04 });
  const pending = frames.at(-1);
  // hls.js recovery detaches the media: the player re-veils.
  controller.showSwitching({ caption: 'Recovering' });
  assert.equal(cancelled.at(-1), frames.length, 'the pending frame callback is cancelled');
  pending(1400, { mediaTime: 0.4 });
  assert.equal(veilState(veil), 'switching', 'the old wait cannot lift the new veil');
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS * 2);
  assert.equal(veilState(veil), 'switching', 'nor can its safety timer');
  assert.equal(lifts.length, 0, 'zero flash');

  // The re-attached media plays steadily: one lift.
  controller.revealOnFirstFrame({ steady: true });
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(lifts.length, 1);
});

test('steady without frame callbacks waits the steady wall time, and not on a lost picture', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { dock, veil, video } = makeDock({ frameCallbacks: false });
  const controller = createVideoVeil({ dock, video, reducedMotion: () => false });

  controller.showSwitching();
  assert.equal(controller.revealOnFirstFrame({ steady: true }), true);
  assert.equal(veilState(veil), 'switching', 'not on tick 0');
  t.mock.timers.tick(STEADY_FRAME_MIN_WALL_MS - 1);
  assert.equal(veilState(veil), 'switching');
  t.mock.timers.tick(1);
  assert.equal(veilState(veil), '');

  controller.showSwitching();
  controller.revealOnFirstFrame({ steady: true });
  video.readyState = 1;
  t.mock.timers.tick(STEADY_FRAME_MIN_WALL_MS);
  assert.equal(veilState(veil), 'switching', 'a picture lost in the wait keeps the veil');
  video.readyState = 4;
  assert.equal(controller.revealOnFirstFrame({ steady: true }), true, 'the next media event asks again');
  t.mock.timers.tick(STEADY_FRAME_MIN_WALL_MS);
  assert.equal(veilState(veil), '');

  // A user pause stays instant.
  controller.showSwitching();
  video.paused = true;
  assert.equal(controller.revealOnFirstFrame({ paused: true, steady: true }), true);
  assert.equal(veilState(veil), '');
});

test('hls.js media recovery (a re-attach) asks for the veil; a network recovery keeps the frozen frame', async () => {
  const { createHlsRecoveryController } = await import('../src/lib/hls-recovery.js');
  const recovering = [];
  const controller = () => createHlsRecoveryController({
    hls: { stopLoad() {}, startLoad() {}, recoverMediaError() {} },
    errorTypes: { NETWORK_ERROR: 'network', MEDIA_ERROR: 'media' },
    onRecovering: (message, options) => recovering.push(options?.media === true),
    setTimer: () => ({}),
    clearTimer() {},
  });
  assert.equal(controller().handleFatal({ fatal: true, type: 'media' }), true);
  assert.equal(controller().handleFatal({ fatal: true, type: 'network' }), true);
  assert.deepEqual(recovering, [true, false]);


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
  playSteadyFrames(frames);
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

test('app fullscreen and dock fullscreen each expose an exit and handle Escape', async () => {
  const { dock, video } = makeDock();
  const doc = fullscreenDocument(dock);
  const appButton = new FakeElement('app-fullscreen-btn', 'button');
  const button = new FakeElement('video-fullscreen-btn', 'button');
  doc.documentElement = {
    async requestFullscreen() {
      doc.fullscreenElement = doc.documentElement;
      doc.dispatchEvent(new Event('fullscreenchange'));
    },
  };
  const binding = bindDockFullscreen({ dock, doc, button, appButton, video });
  const key = key => doc.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
  const settle = () => new Promise(resolve => setImmediate(resolve));
  for (const control of [appButton, button]) {
    control.dispatchEvent(new Event('click'));
    await settle();
    assert.equal(doc.fullscreenElement, control === button ? dock : doc.documentElement);
    assert.match(control.getAttribute('aria-label'), /^Exit/);
    key('Escape');
    await settle();
    assert.equal(doc.fullscreenElement, null);
    assert.equal(control.getAttribute('aria-pressed'), 'false');
    assert.ok(!video.hidden);
  }
  key('F11');
  await settle();
  assert.equal(doc.fullscreenElement, doc.documentElement);
  appButton.dispatchEvent(new Event('click'));
  await settle();
  assert.equal(doc.fullscreenElement, null);
  binding.destroy();
});

test('markup and CSS: native full screen off, dock full screen, veil states and reduced motion', async () => {
  const [html, css] = await Promise.all([read('src/index.html'), readCss('src/styles/base.css')]);
  assert.match(html, /<video id="video-el"[^>]*controlslist="nodownload nofullscreen"/);
  const dock = html.match(/<div id="video-dock" class="video-dock">([\s\S]*?)\n {6}<\/div>/)[1];
  assert.match(dock, /<button id="video-size-btn"[\s\S]*<button id="video-fullscreen-btn" class="video-fullscreen-btn" type="button" aria-pressed="false"/);
  assert.match(dock, /<button id="video-commercial-btn" class="video-commercial-btn" type="button" hidden aria-pressed="false"/);
  assert.match(dock, /<div class="video-veil" aria-hidden="true">\s*<canvas class="video-veil-snapshot"/);
  assert.match(dock, /<svg class="video-veil-logo"[^>]*>[\s\S]*?<\/svg>\r?\n\s*<p class="video-veil-caption" aria-hidden="true"><\/p>\r?\n\s*<p class="video-veil-message"/);
  assert.ok(html.includes('\r\n'), 'index.html uses CRLF line ends');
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

test('the Commercial button: a retro TV with a zigzag, hidden until hover, a filled badge when on', async () => {
  const [html, css] = await Promise.all([read('src/index.html'), readCss('src/styles/base.css')]);
  const button = html.match(/<button id="video-commercial-btn" class="video-commercial-btn" type="button" hidden aria-pressed="false"[^>]*>([\s\S]*?)<\/button>/)?.[1];
  assert.ok(button, 'the button keeps its opening tag');
  assert.doesNotMatch(button, /M3 9v6h4l5 5V4L7 9H3z/, 'no longer the speaker (volume) icon');
  const svg = button.match(/<svg class="icon-commercial-tv"[^>]*>[\s\S]*?<\/svg>/)?.[0];
  assert.ok(svg, 'the retro TV icon');
  assert.match(svg, /^<svg class="icon-commercial-tv" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1\.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">/);
  assert.match(svg, /<path d="M8\.5 2\.5L12 6l3\.5-3\.5"\/>/, 'rabbit-ear antennas');
  assert.match(svg, /<rect x="2\.5" y="6" width="19" height="13" rx="2\.5"\/>/, 'the rounded set');
  assert.match(svg, /<path d="M12 19v2\.5M8 21\.5h8"\/>/, 'the stand');
  const wave = svg.match(/<path d="(M5\.5 16[^"]*)" stroke-width="1\.6"\/>/)?.[1];
  assert.ok(wave, 'the zigzag inside the screen');
  // Three peaks, every point inside the screen with room to spare.
  const points = [[5.5, 16]];
  assert.match(wave, /^M5\.5 16l[-\d. ]+$/, 'one relative polyline');
  const steps = wave.slice('M5.5 16l'.length).match(/-?\d*\.?\d+/g).map(Number);
  assert.equal(steps.length, 12);
  for (let i = 0; i < steps.length; i += 2) {
    const [x, y] = points.at(-1);
    points.push([x + steps[i], y + steps[i + 1]]);
  }
  assert.equal(points.filter(([, y]) => Math.abs(y - 9.5) < 1e-9).length, 3, 'three peaks');
  assert.ok(Math.abs(points.at(-1)[0] - 18.5) < 1e-9, 'symmetric about the middle');
  for (const [x, y] of points) assert.ok(x >= 5 && x <= 19 && y >= 9 && y <= 16.5, `${x},${y} inside the screen`);
  assert.doesNotMatch(button, /[^\x00-\x7f]/, 'ASCII markup');
  assert.ok(html.includes('\r\n'), 'index.html uses CRLF line ends');

  // Idle: stays hidden (opacity: 0) even on live TV until hover, focus, touch,
  // or while Commercial dim is actively on.
  assert.doesNotMatch(css, /:where\(\.video-dock\.is-live-video\) > \.video-commercial-btn/);
  assert.doesNotMatch(css, /\.video-dock\.is-live-video[^{]*\.video-commercial-btn[^{]*\{[^}]*opacity:\s*(?!0(?:\D|$))/);
  assert.match(css, /\.video-fullscreen-btn,\s*\.video-commercial-btn \{[^}]*opacity: 0;/, 'hidden at rest');
  assert.match(css, /\.video-dock:hover :is\(\.video-fullscreen-btn, \.video-commercial-btn\),\s*:is\(\.video-fullscreen-btn, \.video-commercial-btn\):focus-visible,\s*\.video-commercial-btn\[aria-pressed="true"\] \{ opacity: 1; \}/);
  assert.match(css, /@media \(hover: none\) \{\s*\.video-size-btn,\s*\.video-fullscreen-btn,\s*\.video-commercial-btn \{ opacity: 1; \}/);
  // Hide the greyed-out native fullscreen button so only our top-right button shows.
  assert.match(css, /#video-el::-webkit-media-controls-fullscreen-button \{\s*display: none !important;\s*\}/);
  // On: a filled accent badge with the theme's own contrast colour.
  assert.match(css, /\.video-commercial-btn\[aria-pressed="true"\] \{\s*color: var\(--accent-contrast\);\s*background: var\(--accent\);/);
  assert.match(css, /\.video-commercial-btn\[aria-pressed="true"\]:hover \{ background: color-mix\(in srgb, var\(--accent\) 84%, #000\); \}/);
  assert.doesNotMatch(css, /\.video-commercial-btn\[aria-pressed="true"\] \{ color: var\(--accent\); \}/);
  const themes = (css.match(/^ {2}--accent: /gm) || []).length;
  assert.ok(themes > 1 && (css.match(/^ {2}--accent-contrast: /gm) || []).length >= themes, 'every theme has its accent contrast');
  const rgb = (hex) => hex.match(/[\da-f]{2}/gi).map((pair) => Number.parseInt(pair, 16) / 255);
  const luminance = (channels) => channels.reduce((sum, v, i) =>
    sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
  for (const theme of [':root {', ":root[data-theme='light'] {"]) {
    const tokens = css.slice(css.indexOf(theme)).split('}')[0];
    const accent = rgb(tokens.match(/--accent: #([\da-f]{6});/i)[1]);
    const icon = luminance(rgb(tokens.match(/--accent-contrast: #([\da-f]{6});/i)[1]));
    for (const mix of [1, 0.84]) {
      const badge = luminance(accent.map((v) => mix * v));
      const ratio = (Math.max(icon, badge) + 0.05) / (Math.min(icon, badge) + 0.05);
      assert.ok(ratio >= 3, 'pressed icon contrast in ' + theme);
    }
  }
  const forced = css.match(/@media \(forced-colors: active\) \{\s*\.video-commercial-btn \{[\s\S]*?\n\}/)?.[0];
  assert.match(forced, /forced-color-adjust: none;\s*color: ButtonText;\s*background: ButtonFace;/);
  assert.match(forced, /\.video-commercial-btn\[aria-pressed="true"\]:hover \{\s*color: HighlightText;\s*background: Highlight;/);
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
    playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);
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
  playSteadyFrames(frames);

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

test('player: early pause cancels the video stage, backup hand-over holds the veil and playback reveals it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const { app } = elements;
  const video = elements['video-el'];
  const { dock, veil, caption } = makeDock();
  document.register(dock);
  for (const id of ['player-picture-slot', 'picture-panel', 'picture-scope', 'picture-fit', 'picture-reset',
    'picture-brightness', 'picture-saturation', 'picture-contrast', 'picture-hue', 'picture-feedback']) {
    document.register(new FakeElement(id));
  }
  video.hidden = true;
  video.getBoundingClientRect = () => ({ height: video.hidden ? 0 : 180 });
  let frames = [];
  const cancelledFrames = [];
  video.requestVideoFrameCallback = (callback) => frames.push(callback);
  video.cancelVideoFrameCallback = (handle) => cancelledFrames.push(handle);
  t.mock.method(video, 'load', function () {
    this.readyState = this.videoWidth = this.videoHeight = 0;
  });
  // Every lift of the veil, to prove none happens in between.
  const lifts = [];
  const setAttribute = veil.setAttribute.bind(veil);
  veil.setAttribute = (name, value) => {
    if (name === 'aria-hidden' && value === 'true') lifts.push(caption.textContent);
    setAttribute(name, value);
  };
  // play() resolves only when the test says so, like a stream that waits
  // paused for its startup buffer (waitForHlsStartupBuffer).
  let startPlaying = null;
  video.play = function () {
    return new Promise((resolve) => {
      startPlaying = () => {
        startPlaying = null;
        this.paused = false;
        this.ended = false;
        this.emit('play');
        this.emit('playing');
        resolve();
      };
    });
  };
  globalThis.document = document;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const registered = [];
  const hlsRelays = new Set();
  let nextRelay = 0;
  let backupGate;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/session') return apiResponse(200, { ok: true, data: { token: 'veil-hold-test' }, error: null });
    if (path === '/api/v1/media/register') {
      const { url } = JSON.parse(options.body);
      registered.push(url);
      const id = `veil_hold_test_media_1234567890_${++nextRelay}`;
      const relayUrl = `/api/v1/media/${id}`;
      if (url.endsWith('.m3u8')) hlsRelays.add(relayUrl);
      if (url.endsWith('/held-backup.mp4')) await backupGate;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: relayUrl }, error: null });
    }
    if (hlsRelays.has(path)) {
      return new Response('#EXTM3U\n#EXTINF:3,\n/api/v1/media/example_fragment.ts\n');
    }
    if (options?.headers?.Range) return new Response(null, { status: 206 });
    if (String(path).endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    throw new Error(`Unexpected player request: ${path}`);
  });
  let hls;
  let hasHlsJs = true;
  class RecoveryHls extends EventTarget {
    static isSupported() { return hasHlsJs; }

    static Events = {
      MEDIA_ATTACHED: 'attached', MEDIA_DETACHING: 'detaching', LEVEL_LOADED: 'level-loaded',
      FRAG_BUFFERED: 'frag-buffered', LEVEL_SWITCHED: 'level-switched',
      MANIFEST_PARSED: 'manifest-parsed', LEVELS_UPDATED: 'levels-updated', ERROR: 'error',
    };

    autoLevelEnabled = true;
    recoveries = 0;
    constructor() { super(); hls = this; }
    on(name, handler) {
      this.addEventListener(name, (event) => handler(name, event.detail));
    }
    send(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { detail }));
    }
    loadSource() {}
    startLoad() {}
    stopLoad() {}
    destroy() {}
    attachMedia(target) {
      target.src = 'blob:fake-hls';
      target.buffered = { length: 0 };
    }
    recoverMediaError() {
      this.recoveries++;
      this.send('detaching');
      video.pause();
      video.load();
      video.emit('emptied');
    }
  }
  video.canPlayType = () => 'probably';
  const player = await import('../src/lib/player.js?iptv-veil-hold');
  player.initPlayer({ loadHls: async () => RecoveryHls });
  const { mode } = getState();
  setMode('tuner');
  t.after(() => {
    player.stop();
    setMode(mode);
  });
  const flush = async () => {
    for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const picture = () => {
    Object.assign(video, { videoWidth: 1280, videoHeight: 720, readyState: 1 });
    video.emit('loadedmetadata');
    video.readyState = 2;
    video.emit('loadeddata');
  };
  // Playback moves the playhead in real time.
  const advance = (ms) => {
    t.mock.timers.tick(ms);
    video.currentTime += ms / 1000;
    video.emit('timeupdate');
  };

  // 1. A single stream (no backup, no start watch): paused data never lifts
  //    the veil; its first real `playing` does.
  const single = item('single-tv', 'tv');
  void player.playItem(single);
  await flush();
  assert.equal(typeof startPlaying, 'function', 'play() is pending');
  picture();
  assert.equal(video.paused, true);
  assert.equal(app.classList.contains('video-switching'), false, 'the dock still sizes to the picture');
  assert.equal(veilState(veil), 'switching', 'paused loadeddata keeps the veil');
  assert.equal(frames.length, 0, 'no frame wait while paused');
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS * 2);
  assert.equal(veilState(veil), 'switching');
  video.paused = false;
  video.emit('play');
  video.emit('loadeddata');
  assert.equal(frames.length, 0, 'play requested with data still waits for playing');
  startPlaying();
  await flush();
  assert.equal(frames.length, 1, 'playing asks for the first frame');
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(lifts.length, 1);

  // 2. Listed streams with a backup (start watch armed): paused data and
  //    even a decoded frame followed by a stall keep the veil up until
  //    the backup takes over.
  lifts.length = 0;
  frames = [];
  registered.length = 0;
  video.currentTime = 0;
  const watched = item('watched-tv', 'tv');
  watched._extra = { backupStreamUrls: ['https://media.example/watched-backup.mp4'] };
  void player.playItem(watched);
  await flush();
  assert.deepEqual(registered, [watched.stream_url]);
  assert.equal(veilState(veil), 'switching');
  picture();
  assert.equal(veilState(veil), 'switching', 'paused data under an armed start watch');
  startPlaying();
  await flush();
  assert.equal(video.paused, false);
  assert.equal(veilState(veil), 'switching', 'playing without movement: the watch can still hand over');
  assert.equal(frames.length, 0);
  advance(250);
  assert.equal(frames.length, 0, 'one frame can still fail the confirmation window');
  video.emit('waiting');
  t.mock.timers.tick(START_CONFIRM_MS - 250);
  await flush();
  assert.deepEqual(registered, [watched.stream_url, 'https://media.example/watched-backup.mp4']);
  assert.equal(veilState(veil), 'switching', 'the hand-over stays under the veil');
  assert.equal(veil.dataset.veilError, undefined);
  assert.equal(lifts.length, 0, 'the veil never lifted in between');
  picture();
  assert.equal(veilState(veil), 'switching');
  assert.equal(typeof startPlaying, 'function');
  startPlaying();
  await flush();
  // The backup is the last stream: no watch, so its `playing` lifts it.
  assert.equal(frames.length, 1);
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(lifts.length, 1);

  // 3. A successful watched stream lifts after a full second of playback.
  lifts.length = 0;
  frames = [];
  video.currentTime = 0;
  const moving = item('moving-tv', 'tv');
  moving._extra = { backupStreamUrls: ['https://media.example/moving-backup.mp4'] };
  void player.playItem(moving);
  await flush();
  picture();
  startPlaying();
  await flush();
  assert.equal(veilState(veil), 'switching');
  assert.equal(frames.length, 0);
  advance(250);
  assert.equal(frames.length, 0, 'the first movement is still provisional');
  advance(750);
  assert.equal(frames.length, 1, 'confirmation asks for the first frame');
  frames.at(-1)(1000, { mediaTime: 1 });
  assert.equal(frames.length, 1, 'the confirmed start skips the extra steady wait');
  assert.equal(veilState(veil), '');
  t.mock.timers.tick(START_FAILOVER_MS);
  await flush();
  assert.equal(veilState(veil), '', 'a confirmed stream is not handed over');
  assert.equal(lifts.length, 1);

  // 4. The user pauses during the start (watch still armed, no movement):
  //    the unrevealed dock closes and the watch cannot hand over.
  frames = [];
  video.currentTime = 0;
  const pausedStart = item('paused-start-tv', 'tv');
  pausedStart._extra = { backupStreamUrls: ['https://media.example/paused-backup.mp4'] };
  void player.playItem(pausedStart);
  await flush();
  picture();
  startPlaying();
  await flush();
  assert.equal(veilState(veil), 'switching');
  await player.togglePlay();
  assert.equal(video.paused, true);
  assert.equal(veilState(veil), '');
  assert.equal(video.hidden, true);
  assert.equal(app.classList.contains('has-video'), false);
  t.mock.timers.tick(START_FAILOVER_MS * 2);
  await flush();
  assert.equal(veilState(veil), '', 'a pause ends the start watch: no hand-over');

  // Editing the station ends the watch before it has credited the first second.
  frames = [];
  video.currentTime = 0;
  const edited = item('backup-edited-tv', 'tv');
  edited._extra = { backupStreamUrls: ['https://media.example/edited-backup.mp4'] };
  const editing = player.playItem(edited);
  await flush();
  picture();
  startPlaying();
  await editing;
  advance(40);
  assert.equal(frames.length, 0);
  emit('station-streams-change', edited.id);
  frames.at(-1)(1000, { mediaTime: 0.04 });
  frames.at(-1)(1040, { mediaTime: 0.08 });
  assert.equal(veilState(veil), 'switching', 'the early watch exit still waits for steady frames');

  const beforePause = frames.at(-1);
  elements['player-play'].dispatchEvent(new Event('click'));
  assert.equal(video.paused, true);
  assert.equal(veilState(veil), '', 'Pause lifts before the 300 ms window is up');
  assert.equal(cancelledFrames.at(-1), frames.length);
  beforePause(1400, { mediaTime: 0.44 });
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(frames.length, 3, 'the cancelled frame never rearms the wait');

  const hlsItem = (name) => ({
    ...item(name, 'tv', { delivery: 'live' }),
    stream_url: 'https://media.example/' + name + '.m3u8',
    stream_kind: 'hls',
  });

  // A backup takes over while HLS is still paused in its real buffer wait.
  frames = [];
  lifts.length = 0;
  const hlsWithBackup = {
    ...hlsItem('buffer-timeout'),
    _extra: { backupStreamUrls: ['https://media.example/buffer-backup.mp4'] },
  };
  const buffering = player.playItem(hlsWithBackup);
  await flush();
  hls.send('attached');
  picture();
  assert.equal(startPlaying, null);
  assert.equal(veilState(veil), 'switching');
  t.mock.timers.tick(START_FAILOVER_MS);
  await flush();
  await buffering;
  assert.equal(registered.at(-1), hlsWithBackup._extra.backupStreamUrls[0]);
  assert.equal(lifts.length, 0, 'paused HLS data never flashes before its backup');
  picture();
  startPlaying();
  await flush();
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');

  // A media error after 30 seconds of confirmed live playback.
  frames = [];
  video.currentTime = 0;
  const recovering = player.playItem(hlsItem('recovery'));
  await flush();
  hls.send('attached');
  picture();
  assert.equal(startPlaying, null, 'loadeddata is still paused in the HLS buffer wait');
  assert.equal(frames.length, 0);
  video.buffered = { length: 1, start: () => 0, end: () => 10 };
  video.emit('progress');
  await flush();
  startPlaying();
  await recovering;
  playSteadyFrames(frames);
  for (let second = 0; second < 30; second++) advance(1_000);
  assert.equal(veilState(veil), '');

  hls.send('error', { fatal: true, type: 'mediaError' });
  assert.equal(app.classList.contains('video-switching'), true);
  assert.equal(veilState(veil), 'switching');
  picture();
  video.emit('playing');
  assert.equal(frames.length, 1, 'old data and playing cannot arm a reveal');
  assert.equal(app.classList.contains('video-switching'), true);
  advance(0);
  assert.equal(hls.recoveries, 1);
  assert.equal(video.paused, true);

  picture();
  assert.equal(startPlaying, null, 'no play request before the new attachment');
  assert.equal(frames.length, 1);
  hls.send('attached');
  picture();
  assert.equal(typeof startPlaying, 'function', 'the internal pause did not block recovery');
  assert.equal(frames.length, 1, 'new loadeddata still waits for playing');
  assert.equal(app.classList.contains('video-switching'), true, 'the dock is still recovering');
  startPlaying();
  assert.equal(frames.length, 2, 'recovery does not require another timeupdate');
  frames.at(-1)(10_000, { mediaTime: 30 });
  assert.equal(veilState(veil), 'switching', 'old playback cannot credit the recovered attachment');
  frames.at(-1)(10_150, { mediaTime: 30.15 });
  assert.equal(veilState(veil), 'switching');
  frames.at(-1)(10_300, { mediaTime: 30.3 });
  const requestsAfterRecovery = frames.length;
  assert.equal(veilState(veil), '');
  assert.equal(app.classList.contains('video-switching'), false);
  await flush();

  // hls.js also performs its own re-attach without sending a fatal error.
  hls.recoverMediaError();
  assert.equal(veilState(veil), 'switching');
  hls.send('attached');
  picture();
  assert.equal(frames.length, requestsAfterRecovery);
  startPlaying();
  frames.at(-1)(11_000, { mediaTime: 30 });
  assert.equal(veilState(veil), 'switching', 'a self-reattach needs new steady frames too');
  frames.at(-1)(11_150, { mediaTime: 30.15 });
  frames.at(-1)(11_300, { mediaTime: 30.3 });
  assert.equal(veilState(veil), '');
  await flush();

  // A new single stream re-attached (MEDIA_DETACHING) just after its first
  // two frames: frame 0 and 1 never lift the veil, so there is no flash.
  frames = [];
  lifts.length = 0;
  video.currentTime = 0;
  const detachEarly = player.playItem(hlsItem('detach-early'));
  await flush();
  hls.send('attached');
  picture();
  video.buffered = { length: 1, start: () => 0, end: () => 10 };
  video.emit('progress');
  await flush();
  startPlaying();
  await detachEarly;
  assert.equal(frames.length, 1, 'playing asks for steady frames');
  frames.at(-1)(20_000, { mediaTime: 0 });
  frames.at(-1)(20_040, { mediaTime: 0.04 });
  assert.equal(veilState(veil), 'switching', 'frames 0 and 1 of a new stream are not steady yet');
  const pendingFrame = frames.at(-1);
  hls.recoverMediaError();
  assert.equal(veilState(veil), 'switching');
  pendingFrame(20_400, { mediaTime: 0.4 });
  assert.equal(veilState(veil), 'switching', 'the cancelled wait cannot lift the re-veil');
  assert.equal(lifts.length, 0, 'zero lifts in between: no flash');
  hls.send('attached');
  picture();
  startPlaying();
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(lifts.length, 1, 'one lift, on steady playback after the re-attach');
  await flush();

  // An hls.js recovery in flight (here a network one, which keeps the media
  // attached) never lifts the veil, whatever media event asks.
  frames = [];
  lifts.length = 0;
  video.currentTime = 0;
  const networkStart = player.playItem(hlsItem('network-start'));
  await flush();
  hls.send('attached');
  picture();
  video.buffered = { length: 1, start: () => 0, end: () => 10 };
  video.emit('progress');
  await flush();
  startPlaying();
  await networkStart;
  assert.equal(frames.length, 1);
  frames.at(-1)(10_000, { mediaTime: 0 });
  frames.at(-1)(10_150, { mediaTime: 0.15 });
  const beforeNetworkRetry = frames.at(-1);
  hls.send('error', { fatal: true, type: 'networkError' });
  assert.equal(cancelledFrames.at(-1), frames.length, 'network recovery cancels the pending reveal');
  beforeNetworkRetry(10_300, { mediaTime: 0.3 });
  picture();
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(frames.length, 3, 'no old frame, timer or media event can arm or lift it');
  assert.equal(veilState(veil), 'switching');
  assert.equal(lifts.length, 0);
  advance(40);
  assert.equal(frames.length, 4, 'progress re-arms the reveal without another loadeddata or playing');
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(lifts.length, 1);
  await flush();

  frames = [];
  const pausedHls = player.playItem(hlsItem('pause-buffer'));
  await flush();
  assert.equal(elements['player-play'].getAttribute('aria-label'), 'Pause');
  await player.togglePlay();
  await pausedHls;
  assert.equal(elements['player-play'].getAttribute('aria-label'), 'Play');
  function assertClosed() {
    assert.equal(video.hidden, true);
    assert.equal(app.classList.contains('has-video'), false);
    assert.equal(app.classList.contains('video-switching'), false);
    assert.equal(app.dataset.videoClearance, undefined);
    assert.equal(veilState(veil), '');
    assert.equal(elements['player-play'].disabled, false);
    assert.equal(elements['player-play'].getAttribute('aria-label'), 'Play');
  }
  assertClosed();
  const oldHls = hls;
  oldHls.send('detaching');
  oldHls.send('attached');
  oldHls.send('manifest-parsed');
  oldHls.send('error', { fatal: true, type: 'mediaError' });
  picture();
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  await flush();
  assertClosed();
  assert.equal(frames.length, 0);
  const unpausing = player.togglePlay();
  await flush();
  assert.notEqual(hls, oldHls);
  assert.equal(video.hidden, false);
  hls.send('attached');
  picture();
  video.buffered = { length: 1, start: () => 0, end: () => 10 };
  video.emit('progress');
  await flush();
  startPlaying();
  assert.equal(await unpausing, true);
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  await player.togglePlay();
  assert.equal(video.paused, true);
  assert.equal(video.hidden, false, 'a revealed picture stays in place');
  assert.equal(app.classList.contains('has-video'), true);
  assert.equal(elements['player-play'].getAttribute('aria-label'), 'Play');

  // A direct media play promise may resolve long after the user paused.
  const pending = player.playItem(item('cancel-direct', 'tv'));
  await flush();
  await player.togglePlay();
  assertClosed();
  picture();
  startPlaying();
  await pending;
  assertClosed();

  const { didNotPlayAt } = await import('../src/lib/did-not-play.js');
  const failoverPaused = item('pause-on-backup', 'tv');
  const backup = 'https://media.example/held-backup.mp4';
  failoverPaused._extra = { backupStreamUrls: [backup] };
  const gate = Promise.withResolvers();
  backupGate = gate.promise;
  void player.playItem(failoverPaused);
  await flush();
  startPlaying();
  await flush();
  t.mock.timers.tick(START_FAILOVER_MS * 2);
  await flush();
  assert.equal(registered.at(-1), backup);
  assert.equal(veilState(veil), 'switching');
  await player.togglePlay();
  assertClosed();
  const radio = item('radio-after-cancel', 'radio');
  await player.playItem(radio);
  gate.resolve();
  t.mock.timers.tick(START_FAILOVER_MS * 2);
  await flush();
  assert.equal(didNotPlayAt(failoverPaused.id), 0);
  assert.equal(player.getCurrentItem().id, radio.id);
  assert.equal(video.hidden, true);
  assert.equal(app.classList.contains('has-video'), false);

  const beforeStopStart = player.playItem(item('cancel-before-stop', 'tv'));
  await flush();
  await player.togglePlay();
  assertClosed();
  player.stop();
  startPlaying();
  await beforeStopStart;
  assert.equal(player.getCurrentItem(), null);
  assert.equal(video.hidden, true);

  // Three single-URL channels each reach their first decoded frame.
  frames = [];
  const channelA = player.playItem(item('surf-a', 'tv'));
  await flush();
  picture();
  startPlaying();
  await channelA;
  frames.at(-1)(1000, { mediaTime: 0 });
  const staleA = frames.at(-1);
  const channelB = player.playItem(item('surf-b', 'tv'));
  await flush();
  assert.equal(cancelledFrames.at(-1), 2);
  picture();
  startPlaying();
  await channelB;
  frames.at(-1)(2000, { mediaTime: 0 });
  const staleB = frames.at(-1);
  const channelC = player.playItem(item('surf-c', 'tv'));
  await flush();
  assert.equal(cancelledFrames.at(-1), 4);
  staleA(1300, { mediaTime: 0.3 });
  staleB(2300, { mediaTime: 0.3 });
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(frames.length, 4, 'both stale callbacks are inert');
  assert.equal(veilState(veil), 'switching', 'neither old safety timer can lift the veil for C');
  picture();
  startPlaying();
  await channelC;
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  await player.playItem(item('surf-radio', 'radio'));
  assert.equal(veilState(veil), '');
  const fromRadio = player.playItem(item('surf-after-radio', 'tv'));
  await flush();
  picture();
  startPlaying();
  await fromRadio;
  const beforeStop = frames.at(-1);
  player.stop();
  const afterStop = player.playItem(item('surf-after-stop', 'tv'));
  await flush();
  beforeStop();
  assert.equal(veilState(veil), 'switching');
  picture();
  startPlaying();
  await afterStop;
  playSteadyFrames(frames);
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assert.equal(veilState(veil), '');

  // Native HLS can report playing before its playhead moves.
  hasHlsJs = false;
  video.currentTime = 0;
  const native = player.playItem(hlsItem('native'));
  await flush();
  picture();
  video.buffered = { length: 1, start: () => 0, end: () => 10 };
  video.emit('progress');
  await flush();
  assert.equal(typeof startPlaying, 'function');
  startPlaying();
  await native;
  playSteadyFrames(frames);
  assert.equal(veilState(veil), '');
  assert.equal(video.currentTime, 0);

  const seeking = player.playItem(item('seeking', 'video', { delivery: 'on-demand' }));
  await flush();
  video.seeking = true;
  picture();
  startPlaying();
  await seeking;
  await player.togglePlay();
  t.mock.timers.tick(FIRST_FRAME_SAFETY_MS);
  assertClosed();
  video.seeking = false;
  video.emit('seeked');
  assertClosed();
  assert.equal(video.paused, true);

  // A short clip can finish before its frame callback and still reveal.
  const short = player.playItem(item('short', 'video', { delivery: 'on-demand' }));
  await flush();
  video.duration = 0.15;
  picture();
  startPlaying();
  await short;
  const shortFrame = frames.at(-1);
  Object.assign(video, { ended: true, paused: true });
  video.emit('ended');
  assert.equal(veilState(veil), '');
  shortFrame();
  assert.equal(veilState(veil), '');

  // A fixed-quality DASH error retries in Auto once, on a new attachment.
  const dashPlayers = [];
  const level = { id: 'hd', width: 1280, height: 720, bandwidth: 2_800_000 };
  const lower = { id: 'sd', width: 640, height: 360, bandwidth: 600_000 };
  const dash = {
    MediaPlayer: Object.assign(() => ({
      create() {
        const events = new Map();
        const instance = {
          events,
          on: (name, handler) => events.set(name, handler),
          off: (name) => events.delete(name),
          initialize(target) {
            target.src = 'blob:fake-dash';
            target.load();
            events.get('ready')();
          },
          destroy() { video.pause(); },
          getRepresentationsByTypeUnfiltered: () => [lower, level],
          updateSettings() {},
          setRepresentationForTypeById() {},
        };
        dashPlayers.push(instance);
        return instance;
      },
    }), { events: { STREAM_INITIALIZED: 'ready', ERROR: 'error' } }),
  };
  resetDashLibraryForTests();
  await loadDashLibrary({ importer: async () => dash });
  t.after(resetDashLibraryForTests);
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(key) {
      return key === PICTURE_STORAGE_KEY ? JSON.stringify({ main: { quality: { height: 720 } } }) : null;
    },
  } });
  t.after(() => {
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage);
    else delete globalThis.localStorage;
  });
  emit('picture-settings-cleared');

  for (const confirmed of [false, true]) {
    frames = [];
    lifts.length = 0;
    video.currentTime = 0;
    const startingDash = player.playItem({
      ...item('dash-' + confirmed, 'tv', { delivery: 'live' }),
      stream_kind: 'dash', stream_url: 'https://media.example/fixed.mpd',
    });
    await flush();
    picture();
    startPlaying();
    await startingDash;
    if (confirmed) {
      playSteadyFrames(frames);
      advance(1250);
      assert.equal(lifts.length, 1);
    } else {
      frames.at(-1)(10_000, { mediaTime: 0 });
      frames.at(-1)(10_040, { mediaTime: 0.04 });
      assert.equal(lifts.length, 0);
    }
    const beforeRetry = frames.at(-1);
    const beforeCount = dashPlayers.length;
    const previousLifts = lifts.length;
    dashPlayers.at(-1).events.get('error')({ error: { code: 27 } });
    await flush();
    assert.equal(dashPlayers.length, beforeCount + 1);
    beforeRetry(10_400, { mediaTime: 0.4 });
    assert.equal(veilState(veil), 'switching');
    assert.equal(lifts.length, previousLifts);

    picture();
    startPlaying();
    await flush();
    frames.at(-1)(11_000, { mediaTime: 1.25 });
    assert.equal(veilState(veil), 'switching', 'the DASH retry needs new steady frames');
    frames.at(-1)(11_150, { mediaTime: 1.4 });
    frames.at(-1)(11_300, { mediaTime: 1.55 });
    assert.equal(veilState(veil), '');
    assert.equal(lifts.length, previousLifts + 1);
  }
});
