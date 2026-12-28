import { readSettingsSource } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  computeSpectrumFrame,
  createBrowserAudioBridge,
  LOOPBACK_BIN_COUNT,
  LOOPBACK_FFT_SIZE,
} from '../src/lib/browser-audio.js';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {
  browserAction,
  cancelPendingBrowserSeek,
  canonicalWebUrl,
  getBrowserState,
  getBrowserTimeline,
  isWebBookmarkItem,
  makeBrowserFavoriteItem,
  seekBrowserMedia,
  syncBrowserEq,
  syncBrowserVolume,
} from '../src/lib/browser-client.js';
import { FakeElement, createPlayerDom } from './helpers/fake-dom.js';
import { getSourceLabel } from '../src/lib/sources.js';

test('Browser bounds send in tab-switch order even when a previous request is slow', async () => {
  const first = Promise.withResolvers();
  const sent = [];
  const request = async (_path, { body }) => {
    sent.push(body.visible);
    if (sent.length === 1) await first.promise;
    return {};
  };
  const shows = browserAction({ action: 'bounds', visible: true }, request);
  const hides = browserAction({ action: 'bounds', visible: false }, request);
  const returns = browserAction({ action: 'bounds', visible: true }, request);
  await new Promise(setImmediate);
  assert.deepEqual(sent, [true]);
  first.resolve();
  await Promise.all([shows, hides, returns]);
  assert.deepEqual(sent, [true, false, true]);
});

function makePcmPacket(seq, sampleRate, samples) {
  const buf = new ArrayBuffer(8 + LOOPBACK_FFT_SIZE * 4);
  const view = new DataView(buf);
  view.setUint32(0, seq, true);
  view.setUint32(4, sampleRate, true);
  new Float32Array(buf, 8, LOOPBACK_FFT_SIZE).set(samples);
  return buf;
}

test('browser FFT detects a 1 kHz sine wave at the expected frequency bin', () => {
  const sampleRate = 48000;
  const freqHz = 1000;
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.8 * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  const state = {
    re: new Float32Array(LOOPBACK_FFT_SIZE),
    im: new Float32Array(LOOPBACK_FFT_SIZE),
    smoothedMag: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumDb: new Float32Array(LOOPBACK_BIN_COUNT),
    spectrumByte: new Uint8Array(LOOPBACK_BIN_COUNT),
    smoothing: 0,
  };
  computeSpectrumFrame(samples, state);

  let peakBin = 0;
  let peakDb = Number.NEGATIVE_INFINITY;
  for (let i = 1; i < LOOPBACK_BIN_COUNT; i += 1) {
    if (state.spectrumDb[i] > peakDb) {
      peakDb = state.spectrumDb[i];
      peakBin = i;
    }
  }
  const expectedBin = Math.round((freqHz * LOOPBACK_FFT_SIZE) / sampleRate);
  assert.ok(Math.abs(peakBin - expectedBin) <= 1, `peakBin=${peakBin}, expected~${expectedBin}`);
  assert.ok(state.spectrumByte[peakBin] > 200, `expected strong peak byte, got ${state.spectrumByte[peakBin]}`);
});

test('browser audio bridge exposes AnalyserNode interface and resets cleanly on release', () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const bridge = createBrowserAudioBridge({ fetchPcm: async () => null });
  assert.equal(bridge.applyPacket(makePcmPacket(1, 48000, samples)), true);
  const analyser = bridge.getAnalyser();
  assert.ok(analyser);
  assert.equal(analyser.fftSize, LOOPBACK_FFT_SIZE);
  assert.equal(analyser.context.sampleRate, 48000);

  const bytes = new Uint8Array(LOOPBACK_BIN_COUNT);
  const floats = new Float32Array(LOOPBACK_BIN_COUNT);
  const wave = new Float32Array(LOOPBACK_FFT_SIZE);
  analyser.getByteFrequencyData(bytes);
  analyser.getFloatFrequencyData(floats);
  analyser.getFloatTimeDomainData(wave);

  assert.ok(bytes.some((v) => v > 0));
  assert.ok(floats.some((v) => Number.isFinite(v) && v > -80));
  assert.ok(Math.abs(wave[10] - samples[10]) < 1e-6);

  bridge.release();
  assert.equal(bridge.active, false);
  assert.equal(bridge.hasPacket, false);
});

test('browser audio bridge stays active inside createAudioSignal while async PCM packets arrive', async () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.6 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  let fetches = 0;
  const bridge = createBrowserAudioBridge({
    fetchPcm: async () => {
      fetches += 1;
      await new Promise((r) => setTimeout(r, 5));
      return makePcmPacket(fetches, 48000, samples);
    },
  });

  let now = 0;
  let pendingFrame = null;
  let pendingTimer = null;
  const signal = createAudioSignal({
    source: {
      isPlaying: () => true,
      isAudible: () => true,
      getAnalyser: () => bridge.getAnalyser(),
      release: () => bridge.release(),
      getSourceKey: () => 'browser:https://www.youtube.com/watch?v=test',
    },
    doc: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    requestFrame: (fn) => { pendingFrame = fn; return 1; },
    cancelFrame: () => { pendingFrame = null; },
    setTimer: (fn) => { pendingTimer = fn; return 1; },
    clearTimer: () => { pendingTimer = null; },
    clock: () => now,
  });

  let maxLevel = 0;
  const unsub = signal.subscribe((frame) => {
    if (frame.active && frame.level > maxLevel) maxLevel = frame.level;
  }, { fps: 30, floatSpectrum: true });

  // Frame 1 starts the async PCM fetch without audioSignal releasing the tap.
  now = 16;
  pendingFrame(now);
  assert.equal(bridge.active, true);

  // Wait for async PCM packet to arrive, then tick the next frame.
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(bridge.hasPacket, true);
  now = 50;
  if (pendingTimer) { const t = pendingTimer; pendingTimer = null; t(); }
  if (pendingFrame) { const f = pendingFrame; pendingFrame = null; f(now); }

  assert.ok(maxLevel > 0.2, `expected live audio level from loopback, got ${maxLevel}`);
  unsub();
  assert.equal(bridge.active, false);
});

test('browser favorite items carry browser source metadata and web stream_kind', () => {
  const item = makeBrowserFavoriteItem({
    title: 'SomaFM Groove Salad',
    url: 'https://somafm.com/groovesalad/',
    artwork: 'https://somafm.com/img3/groovesalad-400.jpg',
    category: 'Radio',
  });
  assert.equal(item.source, 'browser');
  assert.equal(item.stream_kind, 'web');
  assert.equal(item.stream_url, 'https://somafm.com/groovesalad/');
  assert.equal(item.type, 'radio');
  assert.equal(isWebBookmarkItem(item), true);
  assert.equal(getSourceLabel('browser'), 'Browser');
});

test('canonicalWebUrl and makeBrowserFavoriteItem block local/obfuscated IPs while allowing fdroid/fc2 domains', () => {
  assert.equal(canonicalWebUrl('https://fdroid.org/en/'), 'https://fdroid.org/en/');
  assert.equal(canonicalWebUrl('https://fc2.com/'), 'https://fc2.com/');

  for (const bad of [
    'http://127.1/',
    'http://0x7f000001/',
    'http://0177.0.0.1/',
    'http://100.64.0.1/',
    'https://[::1]/',
    'https://example.com\\@127.0.0.1/',
    'http://localhost:9124/',
  ]) {
    assert.equal(canonicalWebUrl(bad), '', `expected ${bad} to be rejected`);
    assert.equal(makeBrowserFavoriteItem({ title: 'Bad', url: bad }), null, `expected favorite for ${bad} to be null`);
  }
});

test('browser audio bridge does not stall if released and reacquired while a fetch is in flight', async () => {
  const samples = new Float32Array(LOOPBACK_FFT_SIZE);
  for (let i = 0; i < LOOPBACK_FFT_SIZE; i += 1) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000);
  }
  let calls = 0;
  let releaseFirst;
  const bridge = createBrowserAudioBridge({
    pollIntervalMs: 5,
    fetchPcm: async () => {
      calls += 1;
      if (calls === 1) {
        await new Promise((r) => { releaseFirst = r; });
        return null;
      }
      return makePcmPacket(calls, 48000, samples);
    },
  });

  // Start first fetch, release while it is still in flight, then immediately reacquire.
  bridge.getAnalyser();
  assert.equal(calls, 1);
  bridge.release();
  bridge.getAnalyser();

  // Resolve the stale in-flight fetch; the loop must reschedule for the new active session.
  releaseFirst();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(calls >= 2, `expected bridge to reschedule after stale fetch, calls=${calls}`);
  assert.equal(bridge.hasPacket, true);
  bridge.release();
});

test('syncBrowserVolume coalesces rapid updates and posts trailing volume once Browser is ready', async () => {
  const posted = [];
  const fakeReq = async (path, opts) => {
    posted.push({ path, body: opts?.body });
    if (opts?.body?.action === 'bounds') return { available: true, ready: true, visible: true };
    return { available: true, ready: true, volume: opts?.body?.volume ?? null };
  };

  // Mark Browser ready in client state.
  await browserAction({ action: 'bounds' }, fakeReq);
  posted.length = 0;

  try {
    syncBrowserVolume(72, fakeReq);
    syncBrowserVolume(64, fakeReq);
    syncBrowserVolume(58.4, fakeReq);

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0], {
      path: '/api/v1/browser/action',
      body: { action: 'volume', volume: 58, seq: 1 },
    });
  } finally {
    // Stop background polling timer so Node exits cleanly.
    await browserAction({ action: 'bounds' }, async () => ({ available: false, ready: false, visible: false, playing_audio: false }));
  }
});

test('syncBrowserEq keeps one POST in flight, coalesces drags, and numbers each send', async () => {
  const posted = [];
  const releases = [];
  const fakeReq = (path, opts) => {
    if (opts?.body?.action === 'bounds') return Promise.resolve({ available: true, ready: true, visible: true });
    posted.push(opts?.body);
    return new Promise((resolve) => { releases.push(() => resolve({ available: true, ready: true })); });
  };
  await browserAction({ action: 'bounds' }, fakeReq);
  const curve = (gain) => ({
    preamp: 0,
    bands: Array(10).fill(gain),
    highPassHz: gain === 3 ? 90 : 0,
    lowPassHz: gain === 3 ? 9000 : 0,
    passSlope: gain === 3 ? 48 : 12,
    bypassed: false,
  });
  try {
    syncBrowserEq(curve(1), fakeReq);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(posted.length, 1);
    assert.equal(posted[0].curve.passSlope, 12);
    syncBrowserEq(curve(2), fakeReq);
    syncBrowserEq(curve(3), fakeReq);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(posted.length, 1, 'no second EQ POST while the first is pending');
    releases[0]();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(posted.length, 2);
    assert.equal(posted[1].curve.bands[0], 3);
    assert.equal(posted[1].curve.highPassHz, 90);
    assert.equal(posted[1].curve.lowPassHz, 9000);
    assert.equal(posted[1].curve.passSlope, 48);
    assert.ok(posted[1].curve.seq > posted[0].curve.seq);
    releases[1]();
    await new Promise((r) => setTimeout(r, 20));
  } finally {
    await browserAction({ action: 'bounds' }, async () => ({ available: false, ready: false, visible: false, playing_audio: false }));
  }
});

test('injected Browser EQ script cascades 4 HPF and 4 LPF Butterworth stages for 12/24/48 dB slopes', async () => {
  const scriptSource = await readFile(
    new URL('../worldmedia_browser_scripts/browser_eq_media.js', import.meta.url),
    'utf8',
  );
  const createdFilters = [];
  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
  });
  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = { connect() {} };
    }
    createGain() { return { gain: makeParam(1), connect() {}, disconnect() {} }; }
    createBiquadFilter() {
      const node = { type: 'peaking', frequency: makeParam(0), Q: makeParam(1), gain: makeParam(0), connect() {} };
      createdFilters.push(node);
      return node;
    }
    createMediaElementSource() { return { connect() {}, disconnect() {} }; }
    resume() { return Promise.resolve(); }
  }
  const fakeVideo = {
    tagName: 'VIDEO',
    currentSrc: 'blob:https://example.org/stream',
    readyState: 4,
    paused: false,
    ended: false,
    duration: 120,
    getAttribute: () => null,
    addEventListener() {},
  };
  const sandbox = {
    window: null,
    document: {
      readyState: 'complete',
      documentElement: null,
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === 'video, audio' ? [fakeVideo] : []),
      addEventListener() {},
    },
    location: { hostname: 'example.org', href: 'https://example.org/' },
    navigator: {},
    HTMLMediaElement: function () {},
    AudioContext: FakeAudioContext,
    Event, WeakRef, WeakMap, WeakSet, Set, Map, Math, Number, Boolean, String, Array, Object, Date, JSON,
    addEventListener() {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(scriptSource, sandbox);

  // 48 dB Brickwall activates all 4 HPF and all 4 LPF stages.
  sandbox.__wmBrowserEq.apply({ preamp: 0, bands: Array(10).fill(0), highPassHz: 150, lowPassHz: 8000, passSlope: 48, bypassed: false });
  assert.equal(createdFilters.length, 18, '4 HPF + 4 LPF + 10 bands = 18 biquads');
  const hp = createdFilters.slice(0, 4);
  const lp = createdFilters.slice(4, 8);
  assert.deepEqual(hp.map((n) => n.type), ['highpass', 'highpass', 'highpass', 'highpass']);
  assert.deepEqual(lp.map((n) => n.type), ['lowpass', 'lowpass', 'lowpass', 'lowpass']);

  // Switching to 24 dB leaves stages 2..3 transparent peaking at 0 dB.
  sandbox.__wmBrowserEq.apply({ preamp: 0, bands: Array(10).fill(0), highPassHz: 150, lowPassHz: 8000, passSlope: 24, bypassed: false });
  assert.deepEqual(hp.map((n) => n.type), ['highpass', 'highpass', 'peaking', 'peaking']);
  assert.deepEqual(lp.map((n) => n.type), ['lowpass', 'lowpass', 'peaking', 'peaking']);

  // Switching to 12 dB leaves stages 1..3 transparent peaking at 0 dB.
  sandbox.__wmBrowserEq.apply({ preamp: 0, bands: Array(10).fill(0), highPassHz: 150, lowPassHz: 0, passSlope: 12, bypassed: false });
  assert.deepEqual(hp.map((n) => n.type), ['highpass', 'peaking', 'peaking', 'peaking']);
  assert.deepEqual(lp.map((n) => n.type), ['peaking', 'peaking', 'peaking', 'peaking']);
});

const BROWSER_SCRIPT_FILES = [
  'media_meta.js',
  'collect_links.js',
  'inspect_page.js',
  'pause_media.js',
  'resume_media.js',
  'browser_eq_media.js',
  'volume_poll.js',
];

test('all injected Browser page scripts are ASCII and parse cleanly', async () => {
  for (const name of BROWSER_SCRIPT_FILES) {
    const source = await readFile(new URL(`../worldmedia_browser_scripts/${name}`, import.meta.url), 'utf8');
    assert.ok(source.trim().length > 0, `${name} should not be empty`);
    assert.ok(/^[\x00-\x7f]*$/.test(source), `${name} should be ASCII only`);
    assert.doesNotThrow(() => new vm.Script(source, { filename: name }), `${name} should parse`);
  }
});

test('injected Browser media script syncs HTML5 video and YouTube volume two-way without loops', async () => {
  const scriptSource = await readFile(
    new URL('../worldmedia_browser_scripts/browser_eq_media.js', import.meta.url),
    'utf8',
  );

  function createSandbox({ hostname = 'example.org', ytPlayer = null, videos = [], clock }) {
    const winListeners = new Map();
    const fakeDoc = {
      readyState: 'complete',
      documentElement: null,
      querySelector: (sel) => (ytPlayer && sel === '#movie_player' ? ytPlayer : null),
      querySelectorAll: (sel) => (sel === 'video, audio' ? videos : []),
      addEventListener() {},
    };
    class FakeMedia {
      constructor(tag, src) {
        this.tagName = tag;
        if (tag === 'VIDEO') {
          this.videoWidth = 1280;
          this.videoHeight = 720;
        }
        this.currentSrc = src;
        this.src = src;
        this.volume = 1;
        this.muted = false;
        this.paused = false;
        this.ended = false;
        this.currentTime = 0;
        this.duration = 120;
        this.playbackRate = 1;
        this.readyState = 4;
        this._listeners = new Map();
      }
      addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, new Set());
        this._listeners.get(type).add(fn);
      }
      getAttribute(k) { return k === 'src' ? this.src : null; }
      play() { return Promise.resolve(); }
      pause() { this.paused = true; }
    }
    const FakeDate = class extends Date {
      static now() { return clock(); }
    };
    const sandbox = {
      window: null,
      document: fakeDoc,
      location: { hostname, href: `https://${hostname}/watch?v=abc` },
      navigator: {},
      HTMLMediaElement: FakeMedia,
      Event,
      WeakRef,
      WeakMap,
      WeakSet,
      Set,
      Map,
      Math,
      Number,
      Boolean,
      String,
      Array,
      Object,
      Date: FakeDate,
      JSON,
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      fire(type, evt = {}) {
        const event = { type, ...evt };
        for (const fn of winListeners.get(type) || []) fn(event);
      },
    };
    sandbox.window = sandbox;
    vm.runInNewContext(scriptSource, sandbox);
    return { sandbox, FakeMedia };
  }

  // 1) Standard HTML5 <video>: app -> page, site cookie override blocked, user drag -> page seq bumps.
  const videos = [];
  let fakeNow = Date.now();
  const { sandbox, FakeMedia } = createSandbox({ hostname: 'pluto.tv', videos, clock: () => fakeNow });
  const video = new FakeMedia('VIDEO', 'https://pluto.tv/live.m3u8');
  videos.push(video);

  const media = sandbox.__wmBrowserMedia;
  assert.ok(media && typeof media.setVolume === 'function');

  // App sets 40%: updates <video>.volume to 0.4 and does NOT bump pageVolSeq.
  const s1 = media.setVolume(40);
  assert.equal(video.volume, 0.4);
  assert.equal(s1.seq, 0);

  // Advance past applyingUntil guard and simulate site JS trying to reset volume to 1.0 WITHOUT user input.
  fakeNow += 2000;
  video.volume = 1.0;
  sandbox.fire('volumechange', { target: video });
  assert.equal(media.getVolumeState().seq, 0, 'non-user site reset must not bump page seq');
  assert.equal(video.volume, 0.4, 'non-user site reset must be gently corrected back to app volume');

  // Untrusted synthetic pointerdown or wheel must NOT arm user-gesture volume adoption.
  fakeNow += 1000;
  sandbox.fire('pointerdown', { buttons: 1, isTrusted: false });
  video.volume = 0.9;
  sandbox.fire('volumechange', { target: video });
  assert.equal(media.getVolumeState().seq, 0, 'untrusted pointerdown must not hijack volume');
  assert.equal(video.volume, 0.4, 'untrusted volume change must be corrected back to app volume');

  // Now simulate real trusted user dragging the web player's slider to 62%.
  fakeNow += 1000;
  sandbox.fire('pointerdown', { buttons: 1, isTrusted: true });
  video.volume = 0.62;
  sandbox.fire('volumechange', { target: video });
  const volSnap1 = media.getVolumeState();
  assert.equal(volSnap1.seq, 1);
  assert.equal(volSnap1.volume, 62);
  assert.equal(volSnap1.muted, false);
  assert.deepEqual({ ...volSnap1.playback }, {
    position: 0,
    duration: 120,
    paused: false,
    live: false,
    seekable: true,
    hasVideo: true,
    rate: 1,
  });

  // User clicks mute inside web player -> seq bumps to 2 with muted: true.
  fakeNow += 50;
  sandbox.fire('click', { isTrusted: true });
  video.muted = true;
  sandbox.fire('volumechange', { target: video });
  const volSnap2 = media.getVolumeState();
  assert.equal(volSnap2.seq, 2);
  assert.equal(volSnap2.volume, 62);
  assert.equal(volSnap2.muted, true);

  // HTML5 <video> seekTo clamps to duration and reports updated position; Infinity reports live.
  video.currentTime = 15;
  const sought = JSON.parse(media.seekTo(45));
  assert.equal(video.currentTime, 45);
  assert.equal(sought.position, 45);
  assert.equal(sought.seekable, true);
  media.seekTo(999);
  assert.equal(video.currentTime, 120);
  video.duration = Number.POSITIVE_INFINITY;
  const liveSnap = media.getPlaybackState();
  assert.equal(liveSnap.live, true);
  assert.equal(liveSnap.seekable, false);
  assert.equal(liveSnap.duration, 0);

  // 2) YouTube #movie_player: uses setVolume/getVolume, preserves mute, and supports getPlaybackState/seekTo.
  const ytVideos = [];
  let ytVol = 100;
  let ytMuted = true;
  let ytPos = 30;
  let ytDur = 600;
  let ytState = 1;
  let ytLive = false;
  let ytSeekCalls = [];
  const ytPlayer = {
    getVolume: () => ytVol,
    setVolume: (v) => { ytVol = v; ytMuted = false; }, // YouTube's real setVolume auto-unmutes!
    isMuted: () => ytMuted,
    mute: () => { ytMuted = true; },
    unMute: () => { ytMuted = false; },
    getCurrentTime: () => ytPos,
    getDuration: () => ytDur,
    getPlayerState: () => ytState,
    getVideoData: () => ({ isLive: ytLive }),
    getPlaybackRate: () => 1.25,
    seekTo: (t, allowSeekAhead) => { ytSeekCalls.push([t, allowSeekAhead]); ytPos = t; },
    contains: (el) => ytVideos.includes(el),
  };
  const yt = createSandbox({ hostname: 'www.youtube.com', ytPlayer, videos: ytVideos, clock: () => fakeNow });
  const ytVid = new yt.FakeMedia('VIDEO', 'blob:https://www.youtube.com/123');
  ytVid.volume = 0.9;
  ytVideos.push(ytVid);

  yt.sandbox.__wmBrowserMedia.setVolume(55);
  assert.equal(ytVol, 55, 'YouTube player setVolume should receive 55');
  assert.equal(ytMuted, true, 'YouTube mute state should be preserved when adjusting volume while muted');
  assert.equal(ytVid.volume, 0.9, 'should not overwrite YouTube internal video.volume curve directly');

  yt.sandbox.__wmBrowserMedia.setMuted(false);
  assert.equal(ytMuted, false);

  const ytPlayback = yt.sandbox.__wmBrowserMedia.getPlaybackState();
  assert.deepEqual({ ...ytPlayback }, {
    position: 30,
    duration: 600,
    paused: false,
    live: false,
    seekable: true,
    hasVideo: true,
    rate: 1.25,
  });
  const ytSought = JSON.parse(yt.sandbox.__wmBrowserMedia.seekTo(210));
  assert.deepEqual(ytSeekCalls, [[210, true]]);
  assert.equal(ytSought.position, 210);

  // YouTube live stream reports live=true, seekable=false and ignores seekTo (including inner <video>).
  ytLive = true;
  ytSeekCalls = [];
  ytVid.currentTime = 12;
  const ytLiveSnap = yt.sandbox.__wmBrowserMedia.getPlaybackState();
  assert.equal(ytLiveSnap.live, true);
  assert.equal(ytLiveSnap.seekable, false);
  assert.equal(ytLiveSnap.duration, 0);
  yt.sandbox.__wmBrowserMedia.seekTo(50);
  assert.deepEqual(ytSeekCalls, []);
  assert.equal(ytVid.currentTime, 12);
});

test('getBrowserTimeline interpolates while playing, freezes when paused, and seekBrowserMedia coalesces drags', async () => {
  const posted = [];
  const fakeReq = async (path, opts) => {
    posted.push({ path, body: opts?.body });
    const body = opts?.body || {};
    if (body.action === 'seek') {
      return {
        available: true,
        ready: true,
        visible: true,
        playing_audio: true,
        media_position: body.position,
        media_duration: 1000,
        media_paused: false,
        media_live: false,
        media_seekable: true,
        media_rate: 1,
        media_sample_seq: 10 + (body.seq || 0),
      };
    }
    return {
      available: true,
      ready: true,
      visible: true,
      playing_audio: true,
      media_position: 100,
      media_duration: 1000,
      media_paused: false,
      media_live: false,
      media_seekable: true,
      media_rate: 2,
      media_sample_seq: 1,
    };
  };

  try {
    const t0 = Date.now();
    await browserAction({ action: 'bounds' }, fakeReq);
    posted.length = 0;

    // Interpolates smoothly by dt * rate while playing, clamped to max 3s step and duration.
    const tl = getBrowserTimeline(t0 + 1500);
    assert.equal(tl.seekable, true);
    assert.equal(tl.live, false);
    assert.equal(tl.paused, false);
    assert.equal(tl.duration, 1000);
    assert.ok(tl.position >= 102.5 && tl.position <= 103.5, `expected ~103s, got ${tl.position}`);

    // Paused state freezes position.
    await browserAction({ action: 'bounds' }, async () => ({
      available: true,
      ready: true,
      visible: true,
      playing_audio: true,
      media_position: 998,
      media_duration: 1000,
      media_paused: true,
      media_live: false,
      media_seekable: true,
      media_rate: 1,
      media_sample_seq: 2,
    }));
    const pausedTl = getBrowserTimeline(Date.now() + 2000);
    assert.equal(pausedTl.paused, true);
    assert.equal(pausedTl.position, 998);

    // Clamp to duration when playing near end.
    await browserAction({ action: 'bounds' }, async () => ({
      available: true,
      ready: true,
      visible: true,
      playing_audio: true,
      media_position: 999,
      media_duration: 1000,
      media_paused: false,
      media_live: false,
      media_seekable: true,
      media_rate: 1,
      media_sample_seq: 3,
    }));
    assert.equal(getBrowserTimeline(Date.now() + 2000).position, 1000);

    // Coalesced drags send 1 trailing POST after delay; immediate flushes right away.
    seekBrowserMedia(250, {}, fakeReq);
    assert.equal(getBrowserState().media_position, 250, 'optimistic media_position updates immediately');
    seekBrowserMedia(320, {}, fakeReq);
    seekBrowserMedia(410, {}, fakeReq);
    assert.equal(posted.length, 0);
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(posted.length, 1);
    assert.equal(posted[0].body.action, 'seek');
    assert.equal(posted[0].body.position, 410);
    const seq1 = posted[0].body.seq;

    seekBrowserMedia(600, { immediate: true }, fakeReq);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(posted.length, 2);
    assert.equal(posted[1].body.position, 600);
    assert.ok(posted[1].body.seq > seq1);

    // Live stream reports live=true, seekable=false.
    await browserAction({ action: 'bounds' }, async () => ({
      available: true,
      ready: true,
      visible: true,
      playing_audio: true,
      media_position: 75,
      media_duration: 0,
      media_paused: false,
      media_live: true,
      media_seekable: false,
      media_rate: 1,
      media_sample_seq: 4,
    }));
    const liveTl = getBrowserTimeline(Date.now());
    assert.equal(liveTl.live, true);
    assert.equal(liveTl.seekable, false);
    assert.equal(liveTl.duration, 0);
  } finally {
    cancelPendingBrowserSeek();
    await browserAction({ action: 'bounds' }, async () => ({
      available: false,
      ready: false,
      visible: false,
      playing_audio: false,
      media_position: null,
      media_duration: null,
      media_paused: false,
      media_live: false,
      media_seekable: false,
      media_rate: 1,
      media_sample_seq: 0,
    }));
  }
});

test('Browser Options and Playback settings share the backed-up video full screen mode', async t => {
  const { bindFullscreenButtons } = await import('../src/modes/browser.js');
  const { syncBrowserFullscreenMode } = await import('../src/lib/browser-client.js');
  const { normalizeSettings, getState, initState, saveSettings, subscribe } = await import('../src/lib/state.js');
  const { captureProfileStorage, restoreProfileStorageValues, cancelScheduledProfileHandoff } =
    await import('../src/lib/profile-transfer.js');
  const browser = await readFile(new URL('../src/modes/browser.js', import.meta.url), 'utf8');
  const settings = await readSettingsSource();
  const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(browser, /Video full screen[\s\S]*data-fullscreen-mode="in-app">In app[\s\S]*data-fullscreen-mode="whole-screen">Whole screen[\s\S]*Press Esc to exit[\s\S]*data-more-act="add-custom"/);
  assert.match(settings, /<h3>Playback<\/h3>[\s\S]*data-field="browserVideoFullscreen"[\s\S]*value="whole-screen">Whole screen/);
  assert.match(main, /await initState\(\);\s+void syncBrowserFullscreenMode\(getState\(\).settings.browserVideoFullscreen\)/);
  for (const bad of [undefined, 'screen', 'WHOLE-SCREEN', true, null]) {
    assert.equal(normalizeSettings({ browserVideoFullscreen: bad }).browserVideoFullscreen, 'in-app');
  }
  const previous = getState().settings;
  const original = globalThis.localStorage;
  const values = new Map();
  const actions = [];
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  t.after(() => {
    cancelScheduledProfileHandoff();
    globalThis.localStorage = original;
    getState().settings = previous;
  });
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/browser/action') actions.push(JSON.parse(options.body));
    return Response.json({ ok: true, data: { token: 'mode-test' } });
  });
  await initState();
  await syncBrowserFullscreenMode(getState().settings.browserVideoFullscreen);
  t.after(subscribe('settings-change', (settings, changed) => {
    if (!changed || changed.includes('browserVideoFullscreen')) {
      void syncBrowserFullscreenMode(settings.browserVideoFullscreen);
    }
  }));
  const panel = new FakeElement();
  const buttons = ['in-app', 'whole-screen'].map(mode => {
    const button = new FakeElement('', 'button');
    button.dataset.fullscreenMode = mode;
    return button;
  });
  panel.querySelectorAll = selector => selector === '[data-fullscreen-mode]' ? buttons : [];
  const click = target => panel.dispatchEvent(Object.defineProperty(new Event('click'), 'target', { value: target }));
  const unsubscribe = bindFullscreenButtons(panel);
  t.after(unsubscribe);
  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), ['true', 'false']);
  click(buttons[1]);
  assert.deepEqual(buttons.map(button => button.getAttribute('aria-pressed')), ['false', 'true']);
  const profile = captureProfileStorage(localStorage);
  values.clear();
  assert.ok(restoreProfileStorageValues(profile, localStorage));
  await initState();
  assert.equal(getState().settings.browserVideoFullscreen, 'whole-screen');
  click(buttons[0]);
  assert.equal(getState().settings.browserVideoFullscreen, 'in-app');
  saveSettings({ browserVideoFullscreen: 'whole-screen' });
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
  saveSettings({ theme: 'dark' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, ['in-app', 'in-app', 'whole-screen', 'in-app', 'whole-screen'].map(mode => ({
    action: 'fullscreen-mode', mode,
  })));
});

test('player bar seekbar and timestamps follow Browser VOD playback, live streams, and stop reset', async () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;
  const { elements, document } = createPlayerDom();
  elements['player-seek'].min = '0';
  globalThis.document = document;
  globalThis.window = {};

  const postedActions = [];
  const apiOk = (data) => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ ok: true, data, error: null }),
  });
  let currentBrowserState = {
    available: true,
    ready: true,
    visible: true,
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Feature Film - YouTube',
    media_title: 'Feature Film',
    artist: 'Studio Channel',
    artwork: '',
    favicon: '',
    playing_audio: true,
    muted: false,
    volume: 80,
    page_volume_seq: 0,
    media_position: 1234,
    media_duration: 7200,
    media_paused: false,
    media_live: false,
    media_seekable: true,
    media_rate: 1,
    media_sample_seq: 1,
    eq_status: 'idle',
    eq_reason: '',
    loopback_available: false,
  };
  globalThis.fetch = async (path, options = {}) => {
    if (path === '/api/v1/session') return apiOk({ token: 'browser-seek-test-token' });
    if (path === '/api/v1/browser/state') return apiOk(currentBrowserState);
    if (path === '/api/v1/browser/action') {
      const body = JSON.parse(options.body || '{}');
      postedActions.push(body);
      if (body.action === 'seek') {
        currentBrowserState = {
          ...currentBrowserState,
          media_position: body.position,
          media_sample_seq: currentBrowserState.media_sample_seq + 1,
        };
      } else if (body.action === 'pause_media') {
        currentBrowserState = { ...currentBrowserState, playing_audio: false, media_paused: true };
      }
      return apiOk(currentBrowserState);
    }
    return apiOk({});
  };

  try {
    const player = await import(`../src/lib/player.js?browser-seek=${Date.now()}`);
    player.initPlayer();

    // Push Browser VOD playback state into browser-client.
    await browserAction({ action: 'bounds' }, async () => currentBrowserState);
    assert.equal(player.isBrowserLeadingBar(), true);
    assert.equal(elements['player-seek'].disabled, false);
    assert.equal(elements['player-seek'].max, '7200');
    const initialVal = Number(elements['player-seek'].value);
    assert.ok(initialVal >= 1234 && initialVal < 1235, `expected ~1234, got ${initialVal}`);
    assert.equal(elements['player-seek'].classList.contains('is-live'), false);
    assert.equal(elements['player-seek'].classList.contains('is-no-length'), false);
    assert.equal(elements['player-time'].textContent, '20:34');
    assert.equal(elements['player-dur'].textContent, '2:00:00');

    // Drag seekbar input + change release updates clock immediately and sends seek action.
    postedActions.length = 0;
    elements['player-seek'].value = '1500';
    elements['player-seek'].dispatchEvent(new Event('input', { bubbles: true }));
    assert.equal(elements['player-time'].textContent, '25:00');
    elements['player-seek'].dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(postedActions.some((a) => a.action === 'seek' && a.position === 1500));

    // Keyboard ArrowRight on seekbar steps forward 5 seconds.
    postedActions.length = 0;
    const keyEvt = new Event('keydown', { bubbles: true, cancelable: true });
    keyEvt.key = 'ArrowRight';
    elements['player-seek'].dispatchEvent(keyEvt);
    await new Promise((r) => setTimeout(r, 30));
    const arrowSeek = postedActions.find((a) => a.action === 'seek');
    assert.ok(arrowSeek && arrowSeek.position >= 1505 && arrowSeek.position <= 1506, `expected ~1505, got ${arrowSeek?.position}`);

    // Programmatic seekToPosition works for Browser VOD playback.
    postedActions.length = 0;
    assert.equal(player.seekToPosition(3600), true);
    assert.equal(elements['player-time'].textContent, '1:00:00');
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(postedActions.some((a) => a.action === 'seek' && a.position === 3600));

    // Live stream hides seekbar with .is-live + .is-no-length and rejects seekToPosition.
    currentBrowserState = {
      ...currentBrowserState,
      media_position: 95,
      media_duration: 0,
      media_live: true,
      media_seekable: false,
      media_sample_seq: currentBrowserState.media_sample_seq + 1,
    };
    await browserAction({ action: 'bounds' }, async () => currentBrowserState);
    assert.equal(elements['player-seek'].classList.contains('is-live'), true);
    assert.equal(elements['player-seek'].classList.contains('is-no-length'), true);
    assert.equal(elements['player-dur'].classList.contains('is-no-length'), true);
    assert.equal(elements['player-seek'].disabled, true);
    assert.equal(elements['player-time'].textContent, '1:35');
    assert.equal(elements['player-dur'].textContent, '--:--');
    assert.equal(player.seekToPosition(20), false);

    // Clicking Stop clears Browser bar leadership and resets seekbar to idle.
    elements['player-stop'].dispatchEvent(new Event('click', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(player.isBrowserLeadingBar(), false);
    assert.equal(elements['player-seek'].disabled, true);
    assert.equal(elements['player-seek'].value, '0');
    assert.equal(elements['player-seek'].classList.contains('is-live'), false);
    assert.equal(elements['player-seek'].classList.contains('is-no-length'), false);
    assert.equal(elements['player-time'].textContent, '--:--');
    assert.equal(elements['player-dur'].textContent, '--:--');
  } finally {
    cancelPendingBrowserSeek();
    await browserAction({ action: 'bounds' }, async () => ({
      available: false,
      ready: false,
      visible: false,
      playing_audio: false,
      media_position: null,
      media_duration: null,
      media_paused: false,
      media_live: false,
      media_seekable: false,
      media_rate: 1,
      media_sample_seq: 0,
    }));
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});
