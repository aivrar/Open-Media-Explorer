import test from 'node:test';
import assert from 'node:assert/strict';

import { createPlayerDom } from './helpers/fake-dom.js';
import { FakeContext } from './helpers/audio-engine-context.js';
import { LOOPBACK_FFT_SIZE } from '../src/lib/browser-audio.js';
import { fetchBrowserState } from '../src/lib/browser-client.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { fetchMpvAudioPcm, refreshMpvStatus } from '../src/lib/mpv-client.js';
import { controlMpvPlayback } from '../src/lib/mpv-playback.js';
import * as player from '../src/lib/player.js';
import { createMeterState, meterTargetsFromFrame } from '../src/lib/player-meter.js';
import { getState, setMode } from '../src/lib/state.js';

const ok = data => Response.json({ ok: true, data });
const settle = () => new Promise(setImmediate);
const pcmPath = '/api/v1/mpv/audio-pcm';

function pcm(seq, bin) {
  const buffer = new ArrayBuffer(8 + LOOPBACK_FFT_SIZE * 4);
  const header = new DataView(buffer);
  header.setUint32(0, seq, true);
  header.setUint32(4, 48000, true);
  const samples = new Float32Array(buffer, 8);
  for (let i = 0; i < samples.length; i++) samples[i] = 0.5 * Math.sin(2 * Math.PI * i * bin / samples.length);
  return buffer;
}

test('MPV PCM sends since and session token, retries stale credentials once and accepts 204', async t => {
  t.after(resetControlSession);
  for (const status of [401, 403]) {
    resetControlSession();
    const calls = [];
    let sessions = 0;
    const packet = pcm(7, 32);
    const fetch = async (path, options) => {
      if (path === '/api/v1/session') return ok({ token: 'token' + ++sessions });
      calls.push([path, options.headers['X-WorldMedia-Token'], options.credentials, options.cache]);
      if (calls.length === 1) return new Response(null, { status });
      if (calls.length === 2) return new Response(packet);
      return new Response(null, { status: 204 });
    };
    const result = await fetchMpvAudioPcm(-1, fetch);
    assert.ok(result instanceof ArrayBuffer);
    assert.deepEqual(result, packet);
    assert.equal(await fetchMpvAudioPcm(0, fetch), null);
    assert.deepEqual(calls, [
      [pcmPath, 'token1', 'omit', 'no-store'],
      [pcmPath, 'token2', 'omit', 'no-store'],
      [pcmPath + '?since=0', 'token2', 'omit', 'no-store'],
    ]);
  }
});

test('shared MPV signal feeds both meter sizes and the Visualizer, then releases on handoff', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { document, elements } = createPlayerDom();
  const frames = new Map();
  let frameId = 0;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const mpvReads = [];
  const browserReads = [];
  const status = { active: true, running: true, playing: true, paused: false, muted: false,
    volume: 40, position: 5, duration: 120, loopback_available: true };
  const browser = { available: true, playing_audio: false, muted: false, loopback_available: true, url: 'https://example.com/' };
  const fetch = async (path, options = {}) => {
    if (path === '/api/v1/session') return ok({ token: 'test' });
    if (path === '/api/v1/mpv/status') return ok({ state: 'ready', embedded_supported: true });
    if (path === '/api/v1/mpv/player/load' || path === '/api/v1/mpv/player/status') return ok(status);
    if (path === '/api/v1/mpv/player/control') {
      const { action, value, muted } = JSON.parse(options.body);
      if (action === 'pause' || action === 'play') Object.assign(status, { playing: action === 'play', paused: action === 'pause' });
      if (action === 'mute') status.muted = muted;
      if (action === 'volume') status.volume = value;
      return ok(status);
    }
    if (path.startsWith(pcmPath)) {
      mpvReads.push(path);
      return new Response(pcm(mpvReads.length, 32));
    }
    if (path.startsWith('/api/v1/browser/audio-pcm')) {
      browserReads.push(path);
      return new Response(pcm(browserReads.length, 80));
    }
    if (path === '/api/v1/browser/action' && JSON.parse(options.body).action === 'pause_media') browser.playing_audio = false;
    if (path.startsWith('/api/v1/browser/')) return ok(browser);
    if (path === '/api/v1/computer/play') return ok({ url: '/api/v1/computer/media/test', kind: 'audio', duration: 120 });
    return ok({});
  };
  class HtmlAudioContext extends FakeContext {
    createAnalyser() {
      const node = super.createAnalyser();
      node.sampleValue = 0.125;
      node.getByteFrequencyData = data => data.fill(12);
      return node;
    }
  }
  const globals = {
    document, window: {}, fetch, AudioContext: HtmlAudioContext,
    requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  async function tick(ms = 80) {
    now += ms;
    t.mock.timers.tick(ms);
    await settle();
    for (const [id, fn] of [...frames]) {
      if (frames.delete(id)) fn(now);
    }
    await settle();
  }
  const video = makeComputerItem({ id: 'a'.repeat(24), kind: 'video', title: 'Movie', duration: 120, ext: 'mkv' });
  getState().settings.useMpvForLocalVideo = true;
  player.initPlayer();
  setMode('computer');
  await refreshMpvStatus();
  player.setVolume(40);
  const signal = player.getAudioSignal();
  const unsubscribe = signal.subscribe(() => {}, { floatSpectrum: true });
  const frame = signal.frame;
  async function sounding(bin) {
    await tick();
    await tick();
    assert.ok(signal.hasAnalyser && frame.active);
    assert.equal(frame.sampleRate, 48000);
    assert.ok(frame.rms > 0.3 && frame.waveform.some(x => x !== 128));
    assert.ok(frame.spectrum[bin] > 0);
    assert.equal(frame.spectrumDb.indexOf(Math.max(...frame.spectrumDb)), bin);
    for (const size of [14, 48]) assert.ok(meterTargetsFromFrame(createMeterState(size), frame).some(x => x > 0));
  }
  async function resting() {
    const reads = mpvReads.length;
    assert.equal(signal.running, false);
    assert.equal(signal.hasAnalyser, false);
    assert.equal(frame.rms, 0);
    assert.ok(frame.spectrum.every(x => x === 0));
    await tick(200);
    assert.equal(mpvReads.length, reads);
  }
  try {
    await player.playItem(video);
    await sounding(32);
    assert.equal(frame.volume, 0.4);
    assert.deepEqual(mpvReads.slice(0, 2), [pcmPath, pcmPath + '?since=1']);
    const version = signal.version;
    await controlMpvPlayback({ action: 'pause' });
    await resting();
    await controlMpvPlayback({ action: 'play' });
    await sounding(32);
    assert.equal(mpvReads[2], pcmPath);
    player.setMuted(true);
    await resting();
    player.setMuted(false);
    await sounding(32);
    player.setVolume(0);
    await resting();
    player.setVolume(65);
    await sounding(32);
    assert.equal(frame.volume, 0.65);
    assert.equal(signal.version, version);

    status.volume = 23;
    await tick(300);
    await sounding(32);
    assert.equal(Number(elements['player-volume'].value), 65);
    assert.equal(frame.volume, 0.23);
    status.volume = null;
    await tick(300);
    await sounding(32);
    assert.equal(frame.volume, 0.65);

    status.loopback_available = false;
    await tick(300);
    await tick();
    assert.equal(signal.hasAnalyser, false);
    const before = mpvReads.length;
    await tick(300);
    assert.equal(mpvReads.length, before);
    status.loopback_available = true;
    await tick(300);
    await sounding(32);

    browser.playing_audio = true;
    await fetchBrowserState(async () => browser);
    const lastMpv = mpvReads.length;
    await sounding(80);
    assert.ok(signal.version > version);
    assert.equal(mpvReads.length, lastMpv);
    const browserVersion = signal.version;
    await player.playItem(video);
    const lastBrowser = browserReads.length;
    await sounding(32);
    assert.equal(browserReads.length, lastBrowser);
    assert.ok(signal.version > browserVersion);
    player.stop();
    await resting();

    await player.playItem(video);
    await sounding(32);
    const lastRead = mpvReads.length;
    const mpvVersion = signal.version;
    await player.playItem(makeComputerItem({ id: 'b'.repeat(24), kind: 'audio', title: 'Song', ext: 'mp3', duration: 120 }));
    await tick(300);
    assert.equal(elements['audio-el'].paused, false);
    assert.equal(mpvReads.length, lastRead);
    assert.ok(signal.version > mpvVersion);
    assert.equal(frame.rms, 0.125);
    assert.ok(frame.spectrum.every(x => x === 12));
  } finally {
    unsubscribe();
    player.stop();
    await settle();
    resetControlSession();
  }
});
