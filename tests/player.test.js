import test from 'node:test';
import assert from 'node:assert/strict';

import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';
import { emit, getState, setMode, subscribe } from '../src/lib/state.js';
import {
  clearComputerQueue, computerQueueState, isComputerShuffle, makeComputerItem,
  playComputerEntries, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { START_FAILOVER_MS } from '../src/lib/start-failover.js';
import { bindTunerLayout } from '../src/modes/tuner.js';
import { makeItem } from '../src/lib/item-model.js';
import { startItemRecording } from '../src/lib/recording-client.js';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;
const originalFetch = globalThis.fetch;
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

test('player owns lifecycle state across pause, errors, rejection, stop, and rapid switches', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const shuffle = document.register(new FakeElement('player-shuffle'));
  const mediaActions = new Map();
  const mediaSession = {
    playbackState: 'none',
    setActionHandler(name, handler) { mediaActions.set(name, handler); },
  };
  globalThis.document = document;
  globalThis.window = {};
  let relayUnavailable = false;
  let mediaRegistrations = 0;
  let lastMediaRequest;
  let recordRequest;
  let lazyResolutionSignal = null;
  let announceLazyResolution;
  const mediaPriorities = [];
  const unbindPriority = subscribe('media-priority-change', (active) => mediaPriorities.push(active));
  t.after(unbindPriority);
  const lazyResolutionStarted = new Promise((resolve) => { announceLazyResolution = resolve; });
  globalThis.fetch = async (path, options = {}) => {
    if (String(path) === 'https://api.media.ccc.de/public/events/player-slow') {
      lazyResolutionSignal = options.signal;
      announceLazyResolution();
      return new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => {
          reject(options.signal.reason || new DOMException('Cancelled', 'AbortError'));
        }, { once: true });
      });
    }
    if (path === '/api/v1/session') return apiResponse(200, {
      ok: true, data: { token: 'player-test-session' }, error: null,
    });
    if (path === '/api/v1/media/register' && options.method === 'POST') {
      lastMediaRequest = JSON.parse(options.body);
      if (relayUnavailable) return apiResponse(503, {
        ok: false,
        data: null,
        error: { code: 'RELAY_UNAVAILABLE', message: 'Relay unavailable.', retryable: true },
      });
      mediaRegistrations++;
      return apiResponse(201, {
        ok: true,
        data: {
          media_id: 'player_test_media_1234567890',
          relay_url: '/api/v1/media/player_test_media_1234567890',
        },
        error: null,
      });
    }
    if (path === '/api/v1/jobs/record') {
      recordRequest = JSON.parse(options.body);
      return apiResponse(201, { ok: true, data: { id: 'test-recording' }, error: null });
    }
    if (path === '/api/v1/computer/play') return apiResponse(200, {
      ok: true, data: { url: '/api/v1/computer/media/local', kind: 'audio', duration: 180 },
    });
    if (String(path).endsWith('/expire')) return apiResponse(202, {
      ok: true, data: { state: 'expired' }, error: null,
    });
    throw new Error(`Unexpected player request: ${path}`);
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaSession },
  });

  const player = await import(`../src/lib/player.js?phase1=${Date.now()}`);
  player.initPlayer();
  const assertDrawer = open => {
    assert.equal(elements['player-bar'].inert, !open);
    assert.equal(elements.app.classList.contains('has-player'), open);
  };
  assertDrawer(false);
  const unregisterBrokenNext = player.registerBrokenNextProvider(() => true);
  t.after(unregisterBrokenNext);

  // Only media with a finite length gets a seek bar.
  for (const length of [125, 0.5, 36000]) assert.equal(player.hasSeekableLength(length), true, String(length));
  for (const length of [Infinity, Number.NaN, 0, -1, undefined, null]) {
    assert.equal(player.hasSeekableLength(length), false, String(length));
  }

  await t.test('shuffle follows Computer music and hides for audiobooks and idle', async () => {
    const previous = isComputerShuffle();
    try {
      setComputerShuffle(false);
      assert.equal(shuffle.hidden, true);
      await player.playItem(makeComputerItem({ id: 'song', title: 'Song', kind: 'audio' }));
      assert.equal(shuffle.hidden, false);
      assert.equal(shuffle.getAttribute('aria-pressed'), 'false');
      shuffle.dispatchEvent(new Event('click'));
      assert.equal(isComputerShuffle(), true);
      assert.equal(shuffle.title, 'Shuffle: On (click to turn off)');
      setComputerShuffle(false);
      assert.equal(shuffle.title, 'Shuffle: Off (click to shuffle queue)');
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), '');
      assert.equal(shuffle.hasAttribute('data-shuffle-scope-label'), false);

      // Shuffle scope shows compact pill label and full tooltip for All songs, Folder, and Favorites.
      const entries = [
        { id: 'song-1', title: 'Song 1', kind: 'audio' },
        { id: 'song-2', title: 'Song 2', kind: 'audio' },
      ];
      setComputerShuffle(true);
      await playComputerEntries(entries, 0, {
        shuffle: true,
        scope: { kind: 'all', key: 'all', label: 'All songs' },
        play: player.playItem,
      });
      assert.equal(shuffle.getAttribute('aria-pressed'), 'true');
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), 'all');
      assert.equal(shuffle.getAttribute('data-shuffle-scope-label'), 'All');
      assert.equal(shuffle.title, 'Shuffle: All songs (click to turn off)');
      assert.equal(shuffle.getAttribute('aria-label'), 'Shuffle: All songs (click to turn off)');

      await playComputerEntries(entries, 0, {
        shuffle: true,
        scope: { kind: 'folder', key: 'folder:["music","Pink Floyd"]', label: 'Folder: Pink Floyd' },
        play: player.playItem,
      });
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), 'folder');
      assert.equal(shuffle.getAttribute('data-shuffle-scope-label'), 'Folder');
      assert.equal(shuffle.title, 'Shuffle: Folder: Pink Floyd (click to turn off)');
      assert.equal(shuffle.getAttribute('aria-label'), 'Shuffle: Folder: Pink Floyd (click to turn off)');

      await playComputerEntries(entries, 0, {
        shuffle: true,
        scope: { kind: 'favorites', key: 'favorites', label: 'Favorites' },
        play: player.playItem,
      });
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), 'favorites');
      assert.equal(shuffle.getAttribute('data-shuffle-scope-label'), 'Favs');
      assert.equal(shuffle.title, 'Shuffle: Favorites (click to turn off)');

      const snapshot = { items: [...entries, { id: 'third', kind: 'audio' }], folders: [] };
      const library = t.mock.method(computerLibrary, 'getComputerLibrary', () => snapshot);
      const active = player.getCurrentItem();
      shuffle.dispatchEvent(new Event('click'));
      assert.equal(player.getCurrentItem(), active);
      assert.equal(shuffle.getAttribute('aria-pressed'), 'true');
      assert.equal(shuffle.getAttribute('data-shuffle-scope-label'), 'All');
      assert.equal(shuffle.getAttribute('aria-label'), 'Shuffle: All songs (click to turn off)');
      library.mock.restore();

      // Clicking #player-shuffle off clears the scope pill while preserving queue scope for re-enabling.
      shuffle.dispatchEvent(new Event('click'));
      assert.equal(isComputerShuffle(), false);
      assert.equal(shuffle.getAttribute('aria-pressed'), 'false');
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), '');
      assert.equal(shuffle.hasAttribute('data-shuffle-scope-label'), false);
      assert.equal(shuffle.title, 'Shuffle: Off (click to shuffle Favorites)');
      assert.equal(computerQueueState()?.scope?.kind, 'favorites');

      shuffle.dispatchEvent(new Event('click'));
      assert.equal(isComputerShuffle(), true);
      assert.equal(shuffle.getAttribute('data-shuffle-scope'), 'favorites');
      assert.equal(shuffle.getAttribute('data-shuffle-scope-label'), 'Favs');
      assert.equal(shuffle.title, 'Shuffle: Favorites (click to turn off)');
      setComputerShuffle(false);

      await player.playItem(makeComputerItem({ id: 'book', title: 'Book', kind: 'audio', ext: 'm4b' }));
      assert.equal(shuffle.hidden, true);
      player.stop();
      assert.equal(shuffle.hidden, true);
    } finally {
      clearComputerQueue();
      setComputerShuffle(previous);
    }
  });

  await t.test('a manual radio favorite uses the normal playback and recording relay', async () => {
    const manual = makeItem({
      id: 'manual:1234567890abcdef', source: 'manual', title: 'Local Radio', type: 'radio',
      stream_url: 'https://station.example:8443/live?token=2', stream_kind: 'audio', delivery: 'live',
    });
    await player.playItem(manual);
    assertPlaying(elements, true);
    assert.equal(shuffle.hidden, true);
    assert.equal(lastMediaRequest.url, manual.stream_url);
    const job = await startItemRecording(manual, 'standard');
    assert.equal(job.id, 'test-recording');
    assert.equal(lastMediaRequest.item_id, manual.id);
    assert.equal(lastMediaRequest.source, 'manual');
    assert.equal(recordRequest.delivery, 'live');
    player.stop();
  });

  const audioItem = item('audio-one', 'audio', 'audio');
  await player.playItem(audioItem);
  assertDrawer(true);
  assertPlaying(elements, true);
  assert.equal(mediaPriorities.at(-1), true);

  await t.test('a selection note expires without changing the playing item', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const messages = [];
    t.after(subscribe('computer-track-message', message => messages.push(message)));
    assert.equal(player.showComputerPlayMessage('Unavailable', { transient: true }), true);
    assert.equal(player.getComputerPlayMessage(), 'Unavailable');
    assert.deepEqual(messages, ['Unavailable']);
    assert.equal(player.getCurrentItem().id, audioItem.id);
    assert.equal(player.tunerPlaybackStatus(), 'Playing');
    t.mock.timers.tick(3_999);
    assert.equal(player.getComputerPlayMessage(), 'Unavailable');
    t.mock.timers.tick(1);
    assert.equal(player.getComputerPlayMessage(), '');
    assert.deepEqual(messages, ['Unavailable', '']);
    assert.equal(player.getCurrentItem().id, audioItem.id);
    assert.equal(player.tunerPlaybackStatus(), 'Playing');
  });

  // An element that is not active cannot overwrite the visible state.
  elements['video-el'].emit('pause');
  elements['video-el'].emit('emptied');
  elements['video-el'].emit('error');
  assertPlaying(elements, true);

  const videoItem = item('video-one', 'video', 'video');
  await player.playItem(videoItem);
  assertPlaying(elements, true);

  // Switching removed the old generation's audio listeners.
  elements['audio-el'].emit('pause');
  elements['audio-el'].emit('emptied');
  elements['audio-el'].emit('error');
  assertPlaying(elements, true);

  // No length yet (as for a live stream): no seek bar and no length shown,
  // only hidden (their space stays); the time played stays shown.
  elements['video-el'].currentTime = 3;
  elements['video-el'].emit('timeupdate');
  assert.equal(elements['player-seek'].classList.contains('is-no-length'), true);
  assert.equal(elements['player-dur'].classList.contains('is-no-length'), true);
  assert.equal(elements['player-time'].classList.contains('is-no-length'), false);
  assert.equal(elements['player-time'].textContent, '0:03');
  assert.equal(elements['player-seek'].hidden, false, 'visibility only: the bar does not move');

  elements['video-el'].duration = 125;
  elements['video-el'].currentTime = 5;
  elements['video-el'].emit('durationchange');
  elements['video-el'].emit('timeupdate');
  assert.equal(elements['player-time'].textContent, '0:05');
  assert.equal(elements['player-dur'].textContent, '2:05');
  assert.equal(elements['player-seek'].disabled, false);
  assert.equal(elements['player-seek'].classList.contains('is-no-length'), false);
  assert.equal(elements['player-dur'].classList.contains('is-no-length'), false);

  const durationButton = elements['player-dur'];
  durationButton.dispatchEvent(new Event('click'));
  assert.equal(durationButton.textContent, '-2:00');
  const range = elements['player-seek'];
  range.min = '0';
  for (const [key, shiftKey, target] of [['ArrowRight', false, 10], ['ArrowLeft', true, 9]]) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, shiftKey });
    range.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(elements['video-el'].currentTime, target);
    assert.equal(elements['video-el'].__seeking, false);
  }

  elements['video-el'].duration = 10.6;
  elements['video-el'].currentTime = 9.9;
  elements['video-el'].emit('durationchange');
  elements['video-el'].emit('timeupdate');
  assert.equal(range.step, 'any');
  assert.equal(range.value, '9.9');
  range.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight', shiftKey: true }));
  assert.equal(elements['video-el'].currentTime, 10.6);
  assert.equal(durationButton.textContent, '-0:00');

  // A live stream reports an endless length.
  elements['video-el'].duration = Infinity;
  elements['video-el'].emit('durationchange');
  assert.equal(durationButton.disabled, true);
  assert.equal(durationButton.textContent, '--:--');
  assert.equal(elements['player-seek'].classList.contains('is-no-length'), true);
  elements['video-el'].duration = 125;
  elements['video-el'].emit('durationchange');
  assert.equal(durationButton.textContent, '-1:54');
  durationButton.dispatchEvent(new Event('click'));

  elements['video-el'].pause();
  assertPlaying(elements, false);
  assert.equal(mediaPriorities.at(-1), false);
  await player.togglePlay();
  assertPlaying(elements, true);
  assert.equal(mediaPriorities.at(-1), true);

  // A transient media error during a still-pending play attempt must not pause
  // or poison an attempt that subsequently succeeds.
  const ordinaryVideoPlay = elements['video-el'].play.bind(elements['video-el']);
  elements['video-el'].play = () => new Promise((resolve) => {
    elements['video-el'].emit('error');
    setImmediate(() => {
      elements['video-el'].paused = false;
      elements['video-el'].emit('play');
      elements['video-el'].emit('playing');
      resolve();
    });
  });
  await player.playItem(item('video-negotiated', 'video', 'video'));
  assertPlaying(elements, true);
  assert.equal(elements['player-source'].textContent, 'Internet Archive');
  assert.equal(elements['player-next-broken'].hidden, true);
  elements['video-el'].play = ordinaryVideoPlay;

  elements['video-el'].paused = true;
  elements['video-el'].ended = true;
  elements['video-el'].emit('ended');
  assertPlaying(elements, false);
  elements['video-el'].ended = false;

  // Active errors leave a resumable Play affordance and rebuild the poisoned
  // relay/media element instead of repeating play() against its error state.
  elements['video-el'].paused = true;
  elements['video-el'].emit('error');
  assertPlaying(elements, false);
  assert.equal(elements['player-play'].hidden, false);
  assert.equal(elements['player-next-broken'].hidden, false);
  const registrationsBeforeRetry = mediaRegistrations;
  await player.togglePlay();
  assertPlaying(elements, true);
  assert.equal(elements['player-next-broken'].hidden, true);
  assert.equal(mediaRegistrations, registrationsBeforeRetry + 1);

  // A rejected play promise never leaves a Pause icon behind.
  elements['video-el'].playError = new Error('blocked');
  await player.playItem(item('video-blocked', 'video', 'video'));
  assertPlaying(elements, false);
  assert.equal(elements['player-play'].hidden, false);
  assert.equal(elements['player-next-broken'].hidden, true);
  elements['video-el'].playError = null;
  await player.togglePlay();
  assertPlaying(elements, true);
  assert.equal(elements['player-source'].textContent, 'Internet Archive');

  // Rapid switching invalidates the unresolved first generation.
  let resolveOldPlay;
  const normalAudioPlay = elements['audio-el'].play.bind(elements['audio-el']);
  elements['audio-el'].play = () => new Promise((resolve) => { resolveOldPlay = resolve; });
  const oldPlay = player.playItem(item('audio-slow', 'audio', 'audio'));
  await new Promise((resolve) => setImmediate(resolve));
  const newestPlay = player.playItem(item('video-newest', 'video', 'video'));
  await newestPlay;
  assertPlaying(elements, true);
  resolveOldPlay();
  await oldPlay;
  elements['audio-el'].emit('playing');
  elements['audio-el'].emit('pause');
  assertPlaying(elements, true);
  elements['audio-el'].play = normalAudioPlay;

  // A newer selection aborts an actual lazy adapter request, not merely a
  // pending HTMLMediaElement.play() promise, and the old item cannot publish.
  const lazyItem = {
    ...item('player-slow', 'video', 'video'),
    id: 'media-ccc:player-slow',
    source: 'media-ccc',
    stream_url: '',
    delivery: 'on-demand',
    download_url: '',
    download_name: '',
    capture_headers: {},
    _extra: { guid: 'player-slow', needsResolve: true, downloadResolved: false },
  };
  const lazyPlay = player.playItem(lazyItem);
  await lazyResolutionStarted;
  assert.equal(lazyResolutionSignal?.aborted, false);
  // The control keeps its place during resolution and can cancel the
  // unrevealed video even before the relay has supplied a media source.
  assert.equal(elements['player-play'].hidden, false);
  assert.equal(elements['player-play'].disabled, false);
  assert.equal(elements['player-play'].getAttribute('aria-label'), 'Pause');
  await player.togglePlay();
  await lazyPlay;
  assert.equal(lazyResolutionSignal.aborted, true);
  assert.equal(elements['video-el'].hidden, true);
  assert.equal(player.getCurrentItem().id, lazyItem.id);
  assertPlaying(elements, false);
  const resumedResolution = new Promise(resolve => { announceLazyResolution = resolve; });
  const retry = player.togglePlay();
  await resumedResolution;
  assert.equal(lazyResolutionSignal.aborted, false);
  const afterLazy = item('after-lazy', 'video', 'video');
  await player.playItem(afterLazy);
  assert.equal(lazyResolutionSignal?.aborted, true);
  await retry;
  assert.equal(player.getCurrentItem().id, afterLazy.id);
  assertPlaying(elements, true);

  // Media Session delegates to the same player methods.
  assert.deepEqual([...mediaActions.keys()].sort(), ['pause', 'play', 'stop']);
  mediaActions.get('pause')();
  assertPlaying(elements, false);
  await mediaActions.get('play')();
  await new Promise((resolve) => setImmediate(resolve));
  assertPlaying(elements, true);

  // Relay failure must fail closed; no provider URL may be attached directly.
  relayUnavailable = true;
  await player.playItem(item('relay-unavailable', 'audio', 'audio'));
  assert.equal(elements['audio-el'].src, '');
  assert.equal(elements['video-el'].src, '');
  assert.match(elements['player-source'].textContent, /Secure media relay unavailable/);
  assertPlaying(elements, false);
  relayUnavailable = false;

  // Selecting an unplayable item releases the previous source completely.
  await player.playItem({
    ...item('missing-source', 'audio', 'audio'),
    stream_url: '',
  });
  assertPlaying(elements, false);
  assert.equal(elements['audio-el'].paused, true);
  assert.equal(elements['video-el'].paused, true);
  assert.equal(elements['player-play'].hidden, true);
  assert.equal(elements['player-next-broken'].hidden, false);

  player.stop();
  assertPlaying(elements, false);
  assert.equal(mediaPriorities.at(-1), false);
  assertDrawer(false);
  assert.equal(elements['player-bar'].classList.contains('is-idle'), true);
  assert.equal(elements['player-seek'].disabled, true);
  assert.equal(elements['player-time'].textContent, '--:--');
  assert.equal(player.getCurrentItem(), null);
  assert.equal(player.getCurrentMediaAction(), 'unavailable');
  assert.equal(mediaSession.playbackState, 'none');
  elements['audio-el'].emit('playing');
  elements['video-el'].emit('playing');
  assertPlaying(elements, false);
});

test('fullscreen video measurements leave the windowed clearance unchanged', async (t) => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  t.after(() => {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    if (previousObserver) Object.defineProperty(globalThis, 'ResizeObserver', previousObserver);
    else delete globalThis.ResizeObserver;
  });

  const { elements, document } = createPlayerDom();
  const properties = new Map();
  elements.app.style.setProperty = (name, value) => properties.set(name, value);
  globalThis.document = document;
  globalThis.window = {};
  let reportSize;
  globalThis.ResizeObserver = class {
    constructor(callback) {
      reportSize = (blockSize) => callback([{ borderBoxSize: [{ blockSize }] }]);
    }
    observe(target, options) {
      assert.equal(target, elements['video-el']);
      assert.equal(options.box, 'border-box');
    }
  };

  const player = await import('../src/lib/player.js?fullscreen-clearance');
  player.initPlayer();
  reportSize(180.5);
  assert.equal(properties.get('--video-height'), '180.5px');

  document.fullscreenElement = elements['video-el'];
  reportSize(640);
  assert.equal(properties.get('--video-height'), '180.5px');

  document.fullscreenElement = null;
  reportSize(270);
  assert.equal(properties.get('--video-height'), '270px');
});

test('the Tuner keeps the video band between TV stations and releases it for radio', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const { app } = elements;
  const video = elements['video-el'];
  const audio = elements['audio-el'];
  const sizeButton = document.register(new FakeElement('video-size-btn'));
  const { veil, message } = registerVideoVeil(document);
  video.hidden = true;
  video.getBoundingClientRect = () => ({ height: video.hidden ? 0 : 180 });
  globalThis.document = document;
  globalThis.window = {};
  const { mode, settings } = getState();
  let nextRelay = 0;
  let refusedUrl = '';
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/session') return apiResponse(200, {
      ok: true, data: { token: 'tuner-test' }, error: null,
    });
    if (path === '/api/v1/media/register') {
      if (JSON.parse(options.body).url === refusedUrl) {
        return apiResponse(502, { ok: false, error: { code: 'MEDIA_CONNECT_FAILED' } });
      }
      const id = `tuner_test_media_1234567890_${++nextRelay}`;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: `/api/v1/media/${id}` }, error: null });
    }
    if (options?.headers?.Range) {
      return new Response(null, { status: 206, headers: { 'Content-Type': 'audio/mpeg' } });
    }
    if (path.endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    throw new Error(`Unexpected player request: ${path}`);
  });
  const player = await import('../src/lib/player.js?tuner-video-clearance');
  player.initPlayer();
  t.after(() => {
    player.stop();
    getState().settings = settings;
    setMode(mode);
  });
  const reserved = () => app.classList.contains('tuner-video-reserved');
  const television = (name) => item(name, 'tv', 'video');

  setMode('library');
  await player.playItem(television('first-tv'));
  assert.equal(video.hidden, false);
  assert.equal(reserved(), false);
  assert.equal(document.getElementById('player-art').dataset.stationId, player.getCurrentItem().id);
  const originalSrc = video.src;
  const load = t.mock.method(video, 'load');
  setMode('tuner');
  assert.equal(reserved(), true);
  setMode('library');
  setMode('tuner');
  assert.equal(reserved(), true);
  assert.equal(video.src, originalSrc);
  assert.equal(load.mock.callCount(), 0);

  getState().settings = { ...settings, videoSize: 'large' };
  emit('settings-change', getState().settings);
  assert.equal(sizeButton.getAttribute('aria-pressed'), 'true');
  assert.equal(app.classList.contains('video-large'), true);
  assert.equal(reserved(), true);

  const oldObservers = [globalThis.ResizeObserver, globalThis.MutationObserver];
  class LayoutObserver { observe() {} disconnect() {} }
  globalThis.ResizeObserver = globalThis.MutationObserver = LayoutObserver;
  t.after(() => {
    for (const [index, name] of ['ResizeObserver', 'MutationObserver'].entries()) {
      if (oldObservers[index]) globalThis[name] = oldObservers[index];
      else delete globalThis[name];
    }
  });
  app.style.setProperty = app.style.removeProperty = () => {};
  const stage = { getBoundingClientRect: () => ({ width: 1280, height: 720 }) };
  let tuner;
  let band = 'tv';
  const layout = bindTunerLayout({ parentElement: app }, stage, (result) => { tuner = result; }, () => band);
  t.after(() => layout.destroy());
  Object.assign(video, { readyState: 2, videoWidth: 1920, videoHeight: 1080 });
  video.emit('loadeddata');
  assert.equal(tuner.placeholder, null);

  const changingStation = player.playItem(television('next-tv'));
  assert.equal(video.hidden, false);
  assert.equal(app.classList.contains('video-switching'), true);
  Object.assign(video, { readyState: 0, videoWidth: 0, videoHeight: 0 });
  video.emit('emptied');
  assert.equal(tuner.placeholder, null);
  assert.equal(video.hidden, false);
  assert.equal(reserved(), true);
  await changingStation;
  assert.equal(video.hidden, false);
  assert.equal(reserved(), true);
  const switchingPicture = tuner.picture;
  assert.ok(switchingPicture);
  await player.playItem({ ...television('failed-tv'), stream_url: '' });
  layout.sync();
  assert.equal(video.hidden, false);
  assert.equal(veil.dataset.veilError, 'true');
  assert.match(message.textContent, /No stream URL/);
  assert.deepEqual(tuner.picture, switchingPicture, 'the error veil keeps the TV band in place');
  assert.equal(tuner.placeholder, null);
  assert.equal(reserved(), true);
  getState().settings = { ...settings, videoSize: 'normal' };
  emit('settings-change', getState().settings);
  assert.equal(sizeButton.getAttribute('aria-pressed'), 'false');
  assert.equal(app.classList.contains('video-large'), false);
  assert.equal(reserved(), true);
  player.stop();
  setMode('library');
  setMode('tuner');
  assert.equal(reserved(), true);

  await player.playItem(television('before-radio'));
  const playingUrl = video.src;
  const beforeBandChange = load.mock.callCount();
  Object.assign(video, { readyState: 2, videoWidth: 1920, videoHeight: 1080 });
  video.emit('loadeddata');
  const tvPicture = tuner.picture;
  assert.ok(tvPicture);
  for (band of ['radio', 'videos']) {
    layout.sync();
    assert.equal(reserved(), true);
    assert.equal(video.hidden, false);
    assert.deepEqual(tuner.picture, tvPicture);
    assert.equal(tuner.placeholder, null);
    assert.equal(video.src, playingUrl);
    assert.equal(load.mock.callCount(), beforeBandChange);
  }
  assert.equal(player.tunerPlaybackStatus(), 'Playing');
  video.pause();
  assert.equal(player.tunerPlaybackStatus(), 'Paused');
  video.videoWidth = video.videoHeight = 0;

  await player.playItem(television('before-audio-backup'));
  assert.equal(reserved(), true);
  audio.autoEvents = false;
  const tvWithBackup = television('tv-with-audio-backup');
  refusedUrl = tvWithBackup.stream_url;
  tvWithBackup._extra = { streamCandidates: [{ url: 'https://media.example/tv-backup.mp3', kind: 'audio' }] };
  await player.playItem(tvWithBackup);
  assert.equal(player.getCurrentItem().type, 'tv');
  assert.ok(audio.src, 'the confirmed MP3 backup uses the audio element');
  assert.equal(video.hidden, true);
  assert.equal(reserved(), true, 'the backup has yet to start');
  audio.emit('playing');
  assert.equal(reserved(), false);

  const returningToTv = player.playItem(television('back-to-tv'));
  assert.equal(reserved(), true, 'the incoming TV dock opens before attachment');
  await returningToTv;
  assert.equal(reserved(), true);

  setMode('library');
  audio.autoEvents = false;
  await player.playItem(item('audio-in-library', 'audio', 'audio'));
  assert.equal(reserved(), true, 'a selected audio item has yet to start');
  audio.emit('playing');
  assert.equal(reserved(), false);
  setMode('tuner');
  assert.equal(reserved(), false);
});

test('floating video clearance survives hand-over and ends when no picture arrives', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const { app } = elements;
  const video = elements['video-el'];
  const { mode } = getState();
  const { dock, veil, message } = registerVideoVeil(document);
  const properties = new Map();
  const observer = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  let reportSize;
  let boxHeight = 0;
  let nextRelay = 0;
  app.style.setProperty = (name, value) => properties.set(name, value);
  video.getBoundingClientRect = () => ({ height: video.hidden ? 0 : boxHeight });
  video.hidden = true;
  t.mock.method(video, 'load', function () {
    this.readyState = this.videoWidth = this.videoHeight = 0;
  });
  globalThis.document = document;
  globalThis.window = {};
  globalThis.ResizeObserver = class {
    constructor(callback) {
      reportSize = (height) => {
        boxHeight = height;
        callback([{ borderBoxSize: [{ blockSize: height }] }]);
      };
    }
    observe() {}
  };
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/session') return apiResponse(200, {
      ok: true, data: { token: 'clearance-test' }, error: null,
    });
    if (path === '/api/v1/media/register') {
      const id = `clearance_test_media_1234567890_${++nextRelay}`;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: `/api/v1/media/${id}` }, error: null });
    }
    if (options?.headers?.Range) return new Response(null, { status: 206 });
    if (path.endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    throw new Error(`Unexpected player request: ${path}`);
  });

  const player = await import('../src/lib/player.js?floating-video-clearance');
  player.initPlayer();
  t.after(() => {
    player.stop();
    setMode(mode);
    if (observer) Object.defineProperty(globalThis, 'ResizeObserver', observer);
    else delete globalThis.ResizeObserver;
  });
  setMode('library');

  const television = (name) => item(name, 'tv', 'video');
  const switching = () => app.classList.contains('video-switching');
  const state = () => app.dataset.videoClearance;
  const clearance = () => {
    const visible = app.classList.contains('has-video');
    if (state() === 'released' || (!visible && state() !== 'reserved')) return 0;
    return (parseFloat(properties.get('--video-height')) || 0) + 8;
  };
  const picture = (width, height, measuredHeight) => {
    video.videoWidth = width;
    video.videoHeight = height;
    video.readyState = 1;
    boxHeight = measuredHeight;
    video.emit('loadedmetadata');
    video.readyState = 2;
    video.emit('loadeddata');
  };
  const startPicture = async (name) => {
    await player.playItem(television(name));
    picture(1280, 720, 180);
    reportSize(180);
    assert.equal(state(), undefined);
    assert.equal(clearance(), 188);
  };

  const firstStart = player.playItem(television('first-picture'));
  assert.equal(state(), undefined);
  assert.equal(video.hidden, false);
  reportSize(150);
  assert.equal(clearance(), 158, 'the first loading dock reserves its measured height');
  await firstStart;
  picture(640, 480, 240);
  reportSize(240);
  assert.equal(clearance(), 248);

  const changing = player.playItem(item('smaller-picture', 'video', 'video'));
  assert.equal(video.hidden, false);
  assert.equal(app.classList.contains('has-video'), true);
  assert.equal(switching(), true);
  assert.equal(state(), 'reserved');
  assert.equal(clearance(), 248);
  await changing;
  assert.equal(video.hidden, false);
  assert.equal(switching(), true, 'attaching the new source keeps the loading box');
  assert.equal(state(), 'reserved');
  reportSize(100);
  assert.equal(clearance(), 248, 'the provisional box does not shrink the scroll area');
  picture(1280, 720, 180);
  assert.equal(video.hidden, false);
  assert.equal(switching(), false);
  assert.equal(state(), undefined);
  assert.equal(clearance(), 188, 'only the 60px difference between pictures is lost');
  t.mock.timers.tick(START_FAILOVER_MS);
  assert.equal(clearance(), 188, 'the completed hand-over cancels its timeout');

  const radio = player.playItem(item('radio', 'radio', 'audio'));
  assert.equal(video.hidden, true);
  assert.equal(switching(), false);
  assert.equal(clearance(), 0);
  await radio;
  assert.equal(state(), undefined);
  assert.equal(video.hidden, true);

  await startPicture('before-stop');
  const stopped = player.playItem(television('stopped'));
  assert.equal(state(), 'reserved');
  player.stop();
  assert.equal(state(), undefined);
  assert.equal(clearance(), 0);
  await stopped;

  await startPicture('before-failure');
  video.playError = new Error('blocked');
  const failed = player.playItem(television('failed'));
  assert.equal(clearance(), 188);
  await failed;
  assert.equal(video.hidden, false, 'the failed attached stream still shows its box');
  assert.equal(veil.dataset.veilError, 'true');
  assert.ok(message.textContent);
  assert.equal(state(), 'released');
  assert.equal(clearance(), 0);
  video.playError = null;

  // The next attempt starts from the error dock, with no decoded picture.
  const unavailable = player.playItem({ ...television('unavailable'), stream_url: '' });
  assert.equal(state(), 'reserved');
  await unavailable;
  assert.equal(video.hidden, false, 'the error is also visible before attachment');
  assert.equal(veil.dataset.veilError, 'true');
  assert.match(message.textContent, /No stream URL/);
  assert.equal(state(), 'released');
  assert.equal(clearance(), 0);

  await startPicture('before-audio-only');
  await player.playItem(television('audio-only'));
  assert.equal(state(), 'reserved');
  video.readyState = 2;
  video.emit('loadeddata');
  assert.equal(video.hidden, true, 'audio-only data on the video element hides the box');
  assert.equal(switching(), false);
  assert.equal(state(), 'released');
  assert.equal(clearance(), 0);

  await startPicture('before-timeout');
  await player.playItem(television('slow-picture'));
  reportSize(100);
  t.mock.timers.tick(START_FAILOVER_MS - 1);
  assert.equal(state(), 'reserved');
  assert.equal(clearance(), 188);
  t.mock.timers.tick(1);
  assert.equal(state(), 'released');
  assert.equal(clearance(), 0);
  assert.equal(video.hidden, false);
  picture(1280, 720, 180);
  assert.equal(state(), undefined);
  assert.equal(clearance(), 188);

  await t.test('audio plays during the dock fade and a new video cancels dismissal', async () => {
    window.matchMedia = () => ({ matches: false });
    const leaving = () => dock.classList.contains('is-leaving');
    const endOpacity = () => dock.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'opacity' }));
    const playAudio = () => player.playItem(item('fade-audio', 'radio', 'audio'));

    await playAudio();
    assert.equal(elements['audio-el'].paused, false);
    assert.ok(leaving() && !video.hidden && app.classList.contains('has-video'));
    t.mock.timers.tick(240);
    endOpacity();
    assert.ok(video.hidden && !leaving() && !app.classList.contains('has-video'));

    await startPicture('before-interrupted-fade');
    await playAudio();
    t.mock.timers.tick(120);
    const next = player.playItem(television('interrupt-fade'));
    assert.ok(!leaving() && !video.hidden && app.classList.contains('has-video'));
    endOpacity();
    t.mock.timers.tick(260);
    await next;
    assert.ok(!video.hidden && app.classList.contains('has-video'));

    player.stop();
    t.mock.timers.tick(259);
    assert.ok(leaving() && !video.hidden);
    t.mock.timers.tick(1);
    assert.ok(video.hidden && !leaving() && !app.classList.contains('has-video'));

    await startPicture('before-reduced-motion');
    window.matchMedia = () => ({ matches: true });
    player.stop();
    assert.ok(video.hidden && !leaving() && !app.classList.contains('has-video'));

    await startPicture('before-fullscreen');
    window.matchMedia = () => ({ matches: false });
    document.fullscreenElement = video;
    player.stop();
    assert.ok(video.hidden && !leaving() && !app.classList.contains('has-video'));
  });
});

test('switching from a local video to Web Radio on Tuner never flashes the video placeholder', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  const { elements, document } = createPlayerDom();
  const { app } = elements;
  const video = elements['video-el'];
  const audio = elements['audio-el'];
  const { dock } = registerVideoVeil(document);
  video.hidden = true;
  video.getBoundingClientRect = () => ({ height: video.hidden ? 0 : 180 });
  globalThis.document = document;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const oldObservers = [globalThis.ResizeObserver, globalThis.MutationObserver];
  let appMutated = () => {};
  class FakeResizeObserver { observe() {} disconnect() {} }
  class FakeMutationObserver {
    constructor(callback) { appMutated = callback; }
    observe() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = FakeResizeObserver;
  globalThis.MutationObserver = FakeMutationObserver;
  t.after(() => {
    for (const [index, name] of ['ResizeObserver', 'MutationObserver'].entries()) {
      if (oldObservers[index]) globalThis[name] = oldObservers[index];
      else delete globalThis[name];
    }
  });
  let nextRelay = 0;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/session') return apiResponse(200, { ok: true, data: { token: 'radio-switch' }, error: null });
    if (path === '/api/v1/media/register') {
      const id = `radio_switch_media_1234567890_${++nextRelay}`;
      return apiResponse(201, { ok: true, data: { media_id: id, relay_url: `/api/v1/media/${id}` }, error: null });
    }
    if (options?.headers?.Range) return new Response(null, { status: 206, headers: { 'Content-Type': 'audio/mpeg' } });
    if (path.endsWith('/expire')) return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    throw new Error(`Unexpected player request: ${path}`);
  });
  const player = await import('../src/lib/player.js?tuner-video-to-radio');
  player.initPlayer();
  const { mode } = getState();
  setMode('tuner');
  t.after(() => {
    player.stop();
    setMode(mode);
  });
  app.style.setProperty = app.style.removeProperty = () => {};
  const stage = { getBoundingClientRect: () => ({ width: 1280, height: 720 }) };
  let tuner;
  const layout = bindTunerLayout({ parentElement: app }, stage, (result) => { tuner = result; }, () => 'radio');
  t.after(() => layout.destroy());

  // 1. Video is playing on Tuner, then user switches to a slow-connecting Web Radio station.
  await player.playItem(item('local-movie', 'video', 'video'));
  Object.assign(video, { readyState: 4, videoWidth: 1920, videoHeight: 1080 });
  video.emit('loadeddata');
  appMutated();
  assert.equal(app.classList.contains('has-video'), true);
  assert.equal(app.classList.contains('tuner-video-reserved'), true);
  assert.equal(tuner.placeholder, null);

  audio.autoEvents = false;
  await player.playItem(item('web-radio', 'radio', 'audio'));
  appMutated();
  assert.equal(app.classList.contains('tuner-video-reserved'), false, 'reservation clears immediately on Tuner');
  assert.equal(dock.classList.contains('is-leaving'), true, 'outgoing video fades cleanly');
  assert.equal(tuner.placeholder, null, 'no radio-art placeholder during dock fade');

  // After the 260ms dock fade completes, while Web Radio is STILL connecting (no playing event yet):
  t.mock.timers.tick(260);
  appMutated();
  assert.equal(video.hidden, true);
  assert.equal(app.classList.contains('has-video'), false);
  assert.equal(tuner.placeholder, null, 'no intermediary video placeholder while radio connects');
  assert.equal(tuner.picture, null, 'Tuner immediately uses standard non-video layout');
  audio.emit('playing');
  appMutated();
  assert.equal(tuner.placeholder, null);
  assert.equal(tuner.picture, null);

  // 2. Switching from a still-loading video (no decoded frame yet) to Web Radio hides immediately with no placeholder.
  video.autoEvents = false;
  await player.playItem(item('loading-movie', 'video', 'video'));
  Object.assign(video, { readyState: 0, videoWidth: 0, videoHeight: 0 });
  appMutated();
  assert.equal(app.classList.contains('has-video'), true);
  await player.playItem(item('web-radio-2', 'radio', 'audio'));
  appMutated();
  assert.equal(video.hidden, true, 'empty loading video hides without fading');
  assert.equal(app.classList.contains('has-video'), false);
  assert.equal(app.classList.contains('tuner-video-reserved'), false);
  assert.equal(tuner.placeholder, null);
  assert.equal(tuner.picture, null);

  // 3. Starting Web Radio in Library after a Tuner video, then entering Tuner before audio plays, never flashes placeholder.
  video.autoEvents = true;
  await player.playItem(item('library-before-radio', 'tv', 'video'));
  Object.assign(video, { readyState: 4, videoWidth: 1280, videoHeight: 720 });
  video.emit('loadeddata');
  assert.equal(app.classList.contains('tuner-video-reserved'), true);
  setMode('library');
  await player.playItem(item('radio-from-library', 'radio', 'audio'));
  t.mock.timers.tick(260);
  setMode('tuner');
  appMutated();
  assert.equal(app.classList.contains('tuner-video-reserved'), false);
  assert.equal(tuner.placeholder, null);
  assert.equal(tuner.picture, null);
});

test.after(() => {
  globalThis.document = originalDocument;
  globalThis.window = originalWindow;
  globalThis.fetch = originalFetch;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete globalThis.navigator;
});

test('Try next button appears only when a registered provider can advance', async (t) => {
  const { elements, document } = createPlayerDom();
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  globalThis.document = document;
  globalThis.window = new EventTarget();
  globalThis.fetch = async (path) => {
    if (path === '/api/v1/session') {
      return apiResponse(200, { ok: true, data: { token: 'broken-next-token' }, error: null });
    }
    if (path === '/api/v1/media/register') {
      return apiResponse(200, {
        ok: true, data: { id: 'media_1', token: 'tok_1', proxy_url: '/api/v1/media/tok_1.mp4' }, error: null,
      });
    }
    if (String(path).endsWith('/expire')) {
      return apiResponse(202, { ok: true, data: { state: 'expired' }, error: null });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaSession: { setActionHandler() {} } },
  });
  let player = null;
  t.after(() => {
    try { player?.stop(); } catch (_) {}
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
  });

  const { subscribe } = await import('../src/lib/state.js');
  player = await import(`../src/lib/player.js?brokenNext=${Date.now()}`);
  player.initPlayer();

  let brokenNextEvents = 0;
  const unsubEvent = subscribe('player-broken-next', () => { brokenNextEvents += 1; });
  t.after(unsubEvent);

  // Without any provider registered, a broken VOD movie keeps Try next hidden.
  await player.playItem({ ...item('vod-only', 'video', 'video'), delivery: 'on-demand', stream_url: '' });
  assert.equal(elements['player-next-broken'].hidden, true);
  elements['player-next-broken'].dispatchEvent(new Event('click'));
  assert.equal(brokenNextEvents, 0);

  // A provider that cannot advance keeps Try next hidden; toggling it on reveals it live.
  let canAdvance = false;
  const unregister = player.registerBrokenNextProvider(() => canAdvance);
  t.after(unregister);
  assert.equal(elements['player-next-broken'].hidden, true);

  canAdvance = true;
  player.syncBrokenNextVisibility();
  assert.equal(elements['player-next-broken'].hidden, false);
  elements['player-next-broken'].dispatchEvent(new Event('click'));
  assert.equal(brokenNextEvents, 1);

  // Switching away or unregistering hides Try next immediately.
  unregister();
  assert.equal(elements['player-next-broken'].hidden, true);
  elements['player-next-broken'].dispatchEvent(new Event('click'));
  assert.equal(brokenNextEvents, 1);
});

function registerVideoVeil(document) {
  const dock = document.register(new FakeElement('video-dock'));
  const veil = new FakeElement();
  const message = new FakeElement();
  dock.querySelector = (selector) => selector === '.video-veil' ? veil : null;
  veil.querySelector = (selector) => selector === '.video-veil-message' ? message : null;
  return { dock, veil, message };
}

function apiResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function item(id, type, streamKind) {
  return {
    id: `test:${id}`,
    title: id,
    source: 'internet-archive',
    type,
    stream_kind: streamKind,
    stream_url: `https://media.example/${id}.${streamKind === 'video' ? 'mp4' : 'mp3'}`,
    thumbnail: '',
    country: '',
    language: '',
  };
}

function assertPlaying(elements, expected) {
  assert.equal(getState().isPlaying, expected);
  assert.equal(elements['icon-play'].hidden, expected);
  assert.equal(elements['icon-pause'].hidden, !expected);
  assert.equal(elements['icon-play'].hasAttribute('hidden'), expected);
  assert.equal(elements['icon-pause'].hasAttribute('hidden'), !expected);
  assert.equal(elements['player-play'].getAttribute('aria-label'), expected ? 'Pause' : 'Play');
  assert.equal(elements['player-play'].title, expected ? 'Pause' : 'Play');
  assert.equal(elements['player-play'].getAttribute('aria-pressed'), expected ? 'true' : 'false');
}

test('the player and dock share a drawer transition only when motion is allowed', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(css, /#app:not\(\.has-player\):not\(\.player-collapsed\) \{ --player-h: 0px;/);
  assert.match(css, /#app:not\(\.has-player\) #player-bar \{[^}]*translateY\(100%\)[^}]*pointer-events: none/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*#app \{ transition: --player-h 380ms[^}]*\}\s*#player-bar \{[^}]*transform 380ms/);
});
