import test from 'node:test';
import assert from 'node:assert/strict';

import { artworkSourceFor } from '../src/lib/artwork.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { initCaptureUi } from '../src/lib/capture-ui.js';
import { bookResumeIndex, computerQueueState, makeComputerItem, playComputerEntries } from '../src/lib/computer-play.js';
import { didNotPlayAt } from '../src/lib/did-not-play.js';
import { makeItem, validateItem } from '../src/lib/item-model.js';
import { readPartResume } from '../src/lib/part-resume.js';
import { playedStreamOf } from '../src/lib/played-streams.js';
import * as player from '../src/lib/player.js';
import { getSourceLabel, SOURCES } from '../src/lib/sources.js';
import { createSongLog } from '../src/lib/song-log.js';
import { emit, getState, normalizeFavoriteItem, saveSettings, subscribe } from '../src/lib/state.js';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';

const entry = (id, overrides = {}) => ({
  id, kind: 'audio', title: `Track ${id}`, artist: 'An Artist', album: 'An Album',
  year: 2025, ext: 'mp3', acodec: 'mp3', duration: 120, ...overrides,
});
const response = (data, status = 200, error = null) => Response.json({ ok: !error, data, error }, { status });
const media = (id, kind = 'audio', suffix = '') => ({
  url: `/api/v1/computer/media/${id}${suffix}`, kind, duration: 120,
});
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise(setImmediate);
};
const click = (element) => element.dispatchEvent(new Event('click'));

test('Computer items are ordinary favorites with a local address and no web or download address', () => {
  const item = makeComputerItem(entry('music'));
  assert.deepEqual(validateItem(item), []);
  assert.equal(item.id, 'computer:music');
  assert.equal(item.source, 'computer');
  assert.equal(item.type, 'audio');
  assert.equal(item.delivery, 'on-demand');
  assert.equal(item.year, 2025);
  assert.equal(item.title, 'Track music');
  assert.equal(item.description, 'An Artist · An Album');
  assert.deepEqual(item._extra.computer, {
    id: 'music', artist: 'An Artist', album: 'An Album', duration: 120, format: 'MP3', formatDetails: 'MP3',
  });
  assert.equal(item.stream_url, 'computer:music');
  assert.equal(item.download_url, '');
  assert.equal(item.source_url, '');
  assert.deepEqual(normalizeFavoriteItem(JSON.parse(JSON.stringify(item)), { restart: true }), item);
  assert.equal(getSourceLabel(item.source), 'Computer');
  assert.equal(SOURCES.some(({ id }) => id === item.source), false);
  assert.equal(artworkSourceFor(item), '/api/v1/computer/art/music');
  assert.equal(artworkSourceFor(item, { large: true }), '/api/v1/computer/art/music?size=large');
  const video = makeComputerItem(entry('video', { kind: 'video', season: 2, episode: 4 }));
  assert.equal(video.title, 'Track video');
  assert.equal(video.type, 'video');
  assert.equal(video.description, '');
});

test('Computer files use the global player and in-memory queue', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000 });
  const { document, elements } = createPlayerDom();
  const window = new EventTarget();
  window.setTimeout = (...args) => setTimeout(...args);
  window.clearTimeout = (id) => clearTimeout(id);
  const storage = new Map();
  const requests = [];
  const opens = [];
  const unexpected = [];
  const answers = new Map();
  const state = getState();
  const previousState = { settings: state.settings, favorites: state.favorites, sleepTimer: state.sleepTimer };
  state.settings = { ...state.settings, bestStreamMode: 'auto', showTechnicalDetails: true };
  state.favorites = [];
  state.sleepTimer = { until: null };
  const mediaActions = new Map();
  const mediaSession = {
    playbackState: 'none', metadata: 'previous metadata',
    setActionHandler(name, handler) { mediaActions.set(name, handler); },
  };
  const globals = {
    document, window, navigator: { mediaSession },
    MediaMetadata: class { constructor(data) { Object.assign(this, data); } },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    async fetch(path, options = {}) {
      requests.push(path);
      if (path === '/api/v1/session') return response({ token: 'computer-player' });
      if (path === '/api/v1/computer/play') {
        const { id } = JSON.parse(options.body);
        opens.push({ id, signal: options.signal });
        return answers.has(id) ? answers.get(id)(options) : response(media(id));
      }
      if (path === '/api/v1/computer/art/cover') {
        assert.equal(options.headers['X-WorldMedia-Token'], 'computer-player');
        return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } });
      }
      if (String(path).startsWith('/api/v1/computer/art/')) return new Response(null, { status: 404 });
      if (path === '/api/v1/media/register') {
        return response({ media_id: 'remote_test_media_0001', relay_url: '/api/v1/media/remote_test_media_0001' });
      }
      if (String(path).endsWith('/expire')) return response({ expired: true });
      if (options.headers?.Range) return new Response(null, { status: 206 });
      unexpected.push(path);
      throw new Error(`Unexpected request ${path}`);
    },
  };
  const previousGlobals = new Map();
  for (const [name, value] of Object.entries(globals)) {
    previousGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  resetControlSession();
  t.after(() => {
    player.stop();
    resetControlSession();
    Object.assign(state, previousState);
    for (const [name, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  for (const id of ['player-previous-part', 'player-next-part', 'player-previous-part-slot', 'player-next-part-slot']) {
    elements[id] = document.register(new FakeElement(id, 'button'));
  }
  const audio = elements['audio-el'];
  const video = elements['video-el'];
  for (const el of [audio, video]) {
    const load = el.load.bind(el);
    el.load = () => {
      el.error = null;
      el.currentTime = 0;
      el.duration = Number.NaN;
      el.ended = false;
      load();
    };
  }
  const art = elements['player-art'];
  art.isConnected = true;
  Object.defineProperty(art, 'src', { set(value) {
    art.setAttribute('src', value);
    art.naturalWidth = 32;
    art.complete = true;
  } });
  const previous = elements['player-previous-part'];
  const next = elements['player-next-part'];
  const source = elements['player-source'];
  const broken = elements['player-next-broken'];
  const open = (id, overrides) => player.playItem(makeComputerItem(entry(id, overrides)));
  const currentId = () => player.getCurrentItem()?.id;
  const metadata = (el, duration) => { el.duration = duration; el.emit('loadedmetadata'); };
  const ended = (el) => { el.ended = true; el.paused = true; el.emit('ended'); };
  const advanceClock = async (ms) => { t.mock.timers.tick(ms); await settle(); };
  player.initPlayer();

  await t.test('opens progressive media by server kind, keeps metadata and capture controls correct', async (subtest) => {
    const capture = initCaptureUi({
      fetchImpl: (path, options) => path === '/api/v1/jobs' ? response({ jobs: [] }) : globals.fetch(path, options),
    });
    subtest.after(() => capture.destroy());
    const log = createSongLog({ native: false, getItem: player.getCurrentItem });
    log.start((name, fn) => subtest.after(subscribe(name, fn)));
    await open('cover');
    await settle();
    assert.equal(audio.src, media('cover').url);
    assert.equal(audio.crossOrigin, 'anonymous');
    assert.equal(video.src, '');
    assert.equal(source.textContent, 'An Artist · An Album');
    assert.equal(source.title, 'An Artist · An Album\nMP3');
    saveSettings({ showTechnicalDetails: false });
    assert.equal(source.title, '');
    assert.equal(elements['player-title'].textContent, 'Track cover');
    assert.ok(art.getAttribute('src')?.startsWith('blob:'));
    assert.equal(mediaSession.metadata.title, 'Track cover');
    assert.equal(mediaSession.metadata.artist, 'An Artist');
    assert.equal(mediaSession.metadata.album, 'An Album');
    assert.equal(mediaSession.metadata.artwork[0].src, art.getAttribute('src'));
    assert.equal(player.getCurrentMediaAction({ downloadUrl: 'example', streamUrl: 'example' }), 'unavailable');
    assert.equal(elements['player-capture'].hidden, true, 'the shared Record / Download button is hidden');
    assert.equal(elements['player-capture-secondary'].hidden, true);
    click(elements['player-fav']);
    const saved = state.favorites.find(({ id }) => id === currentId());
    assert.deepEqual(normalizeFavoriteItem(JSON.parse(JSON.stringify(saved)), { restart: true }), saved);
    metadata(audio, 120);
    audio.currentTime = 30;
    audio.emit('timeupdate');
    await advanceClock(60_000);
    assert.equal(player.getNowPlaying(), null);
    assert.deepEqual(log.entries(), []);
    assert.equal(didNotPlayAt(currentId()), 0);
    assert.equal(playedStreamOf(currentId()), null);
    assert.equal(elements['player-seek'].classList.contains('is-live'), false);
    assert.equal(elements['player-seek'].disabled, false);
    assert.ok(requests.every((path) => path === '/api/v1/session' || path.startsWith('/api/v1/computer/')));

    const oldArtwork = mediaSession.metadata.artwork[0].src;
    const revoke = URL.revokeObjectURL;
    let revoked = false;
    const spy = subtest.mock.method(URL, 'revokeObjectURL', (url) => {
      if (url === oldArtwork) {
        revoked = true;
        assert.ok(!mediaSession.metadata?.artwork?.some(({ src }) => src === url));
      }
      revoke(url);
    });
    answers.set('detected-video', () => response(media('detected-video', 'video')));
    await open('detected-video');
    assert.equal(revoked, true);
    spy.mock.restore();
    assert.equal(video.src, media('detected-video').url);
    assert.equal(audio.src, '');
    answers.set('named-video', () => response(media('named-video', 'video')));
    await open('named-video', { kind: 'video' });
    assert.equal(source.textContent, 'Video');
    assert.equal(video.classList.contains('is-live-video'), false);
    assert.equal(broken.hidden, true);
  });

  await t.test('new playback cancels a late open and ignores its result', async () => {
    let finish;
    answers.set('late', () => new Promise((resolve) => { finish = resolve; }));
    const pending = open('late');
    await settle();
    assert.equal(opens.at(-1).id, 'late');
    const older = opens.at(-1);
    await open('newer');
    assert.equal(older.signal.aborted, true);
    finish(response(media('late')));
    await pending;
    assert.equal(currentId(), 'computer:newer');
    assert.equal(audio.src, media('newer').url);
  });

  await t.test('shows each open and format failure without Try next', async () => {
    for (const [id, status, code, message] of [
      ['gone', 404, 'COMPUTER_FILE_GONE', 'That file is no longer there.'],
      ['offline', 409, 'COMPUTER_FOLDER_OFFLINE', 'That folder is not connected.'],
      ['other', 500, 'INTERNAL_ERROR', 'This file could not be opened.'],
    ]) {
      answers.set(id, () => response(null, status, { code }));
      await player.playItem(normalizeFavoriteItem(makeComputerItem(entry(id)), { restart: true }));
      assert.equal(source.textContent, message);
      assert.equal(broken.hidden, true);
    }
    for (const code of [3, 4]) {
      const play = audio.play;
      audio.play = async () => {
        audio.error = { code };
        audio.emit('error');
        throw new Error('Media failed');
      };
      try { await open(`format-${code}`); }
      finally { audio.play = play; }
      assert.equal(source.textContent, 'This format cannot be played yet.');
      assert.equal(broken.hidden, true);
    }
  });

  await t.test('refreshes an expired URL once and restores the exact playhead', async () => {
    let count = 0;
    answers.set('refresh', () => response(media('refresh', 'audio', '-' + ++count)));
    await open('refresh');
    metadata(audio, 120);
    audio.currentTime = 42;
    await player.togglePlay();
    const play = audio.play;
    audio.play = async () => {
      if (audio.src.endsWith('-1')) {
        audio.error = { code: 2 };
        throw new DOMException('Expired URL', 'NotSupportedError');
      }
      return play.call(audio);
    };
    try {
      await player.togglePlay();
      await settle();
    } finally {
      audio.play = play;
    }
    assert.equal(audio.src, media('refresh', 'audio', '-2').url);
    metadata(audio, 120);
    assert.equal(audio.currentTime, 42);
    assert.equal(audio.paused, false);
    audio.error = { code: 2 };
    audio.emit('error');
    await settle();
    assert.equal(count, 2);
    assert.equal(source.textContent, 'This file could not be opened.');
    assert.equal(broken.hidden, true);
  });

  await t.test('refreshes an error event during playback before the replacement plays', async () => {
    let count = 0;
    answers.set('late-format', () => response(media('late-format', 'audio', '-' + ++count)));
    await open('late-format');
    metadata(audio, 120);
    audio.currentTime = 45;
    audio.error = { code: 4 };
    const play = audio.play;
    audio.play = async () => {
      metadata(audio, 120);
      assert.equal(audio.currentTime, 45);
      return play.call(audio);
    };
    try {
      audio.emit('error');
      await settle();
    } finally {
      audio.play = play;
    }
    assert.equal(count, 2);
    assert.equal(audio.src, media('late-format', 'audio', '-2').url);
    assert.equal(audio.paused, false);
    audio.error = { code: 4 };
    audio.emit('error');
    assert.equal(source.textContent, 'This file could not be opened.');
    assert.equal(count, 2);
  });

  await t.test('a failed reopen skips after two seconds and three failed tracks stop', async () => {
    const entries = ['late-1', 'late-2', 'late-3', 'late-4'].map((id) => entry(id));
    for (const { id } of entries) {
      let count = 0;
      answers.set(id, () => ++count === 1
        ? response(media(id)) : response(null, 404, { code: 'COMPUTER_FILE_GONE' }));
    }
    await playComputerEntries(entries, 0);
    for (const [index, { id }] of entries.slice(0, 3).entries()) {
      assert.equal(currentId(), 'computer:' + id);
      assert.equal(audio.paused, false);
      audio.error = { code: 2 };
      audio.emit('error');
      await settle();
      assert.equal(source.textContent, 'That file is no longer there.');
      await advanceClock(1_999);
      assert.equal(currentId(), 'computer:' + id);
      await advanceClock(1);
      assert.equal(currentId(), 'computer:' + entries[Math.min(index + 1, 2)].id);
    }
    assert.equal(opens.some(({ id }) => id === 'late-4'), false);
  });

  await t.test('pausing during a pending reopen leaves the replacement paused', async () => {
    const reopen = Promise.withResolvers();
    let count = 0;
    answers.set('pause-reopen', () => ++count === 1 ? response(media('pause-reopen')) : reopen.promise);
    await open('pause-reopen');
    metadata(audio, 120);
    audio.currentTime = 37;
    audio.error = { code: 2 };
    audio.emit('error');
    await settle();
    assert.equal(count, 2);
    mediaActions.get('pause')();
    reopen.resolve(response(media('pause-reopen', 'audio', '-new')));
    await settle();
    metadata(audio, 120);
    assert.equal(audio.src, media('pause-reopen', 'audio', '-new').url);
    assert.equal(audio.currentTime, 37);
    assert.equal(audio.paused, true);
    assert.equal(state.isPlaying, false);
    await player.togglePlay();
    assert.equal(audio.paused, false);
    assert.equal(count, 2);
  });

  await t.test('autoplay refusal leaves a playable file attached and does not count as failure', async () => {
    audio.playError = new DOMException('User gesture required', 'NotAllowedError');
    try {
      await playComputerEntries([entry('autoplay'), entry('one')], 0);
    } finally {
      audio.playError = null;
    }
    assert.equal(source.textContent, 'Press Play to start.');
    assert.equal(computerQueueState().failures, 0);
    assert.equal(audio.src, media('autoplay').url);
    assert.equal(audio.paused, true);
    assert.equal(elements['player-play'].disabled, false);
    await advanceClock(4_000);
    assert.equal(currentId(), 'computer:autoplay');
    const count = opens.length;
    await player.togglePlay();
    assert.equal(audio.paused, false);
    assert.equal(opens.length, count);
    assert.equal(source.textContent, 'An Artist \u00b7 An Album');
  });

  await t.test('next, previous, automatic advance, shuffle and queue ends', async () => {
    const entries = ['one', 'two', 'three'].map((id) => entry(id));
    await playComputerEntries(entries, 0);
    assert.equal(previous.disabled, true);
    assert.equal(next.disabled, false);
    assert.equal(previous.getAttribute('aria-label'), 'Previous');
    assert.equal(next.getAttribute('aria-label'), 'Next');
    metadata(audio, 120);
    let previousDisabled = previous.disabled;
    const previousUpdates = t.mock.fn((disabled) => { previousDisabled = disabled; });
    Object.defineProperty(previous, 'disabled', {
      configurable: true,
      get: () => previousDisabled,
      set: previousUpdates,
    });
    audio.currentTime = 3;
    audio.emit('timeupdate');
    assert.equal(previous.disabled, true);
    assert.equal(previousUpdates.mock.callCount(), 0);
    audio.currentTime = 3.01;
    audio.emit('timeupdate');
    audio.emit('timeupdate');
    assert.equal(previous.disabled, false);
    assert.equal(previousUpdates.mock.callCount(), 1);
    click(previous);
    assert.equal(audio.currentTime, 0);
    assert.equal(currentId(), 'computer:one');
    assert.equal(previous.disabled, true);
    Object.defineProperty(previous, 'disabled', { configurable: true, writable: true, value: previousDisabled });
    click(next);
    await settle();
    assert.equal(currentId(), 'computer:two');
    metadata(audio, 120);
    audio.currentTime = 3.01;
    click(previous);
    assert.equal(audio.currentTime, 0);
    assert.equal(currentId(), 'computer:two');
    audio.currentTime = 3;
    click(previous);
    await settle();
    assert.equal(currentId(), 'computer:one');
    ended(audio);
    await settle();
    assert.equal(currentId(), 'computer:two');
    ended(audio);
    await settle();
    assert.equal(currentId(), 'computer:three');
    assert.equal(next.disabled, true);
    ended(audio);
    await settle();
    assert.equal(currentId(), 'computer:three');
    assert.equal(state.isPlaying, false);
    const start = opens.length;
    await playComputerEntries(entries, 1, { shuffle: true, random: () => 0 });
    ended(audio);
    await settle();
    ended(audio);
    await settle();
    assert.deepEqual(opens.slice(start).map(({ id }) => id), ['two', 'three', 'one']);
    await open('outside-queue');
    assert.equal(next.hidden, true);
    assert.equal(previous.hidden, true);
    assert.equal(previous.getAttribute('aria-label'), 'Previous part', 'updated when leaving local playback');
  });

  await t.test('sleep stops both natural advance and pending failure skips', async () => {
    const entries = ['one', 'two'].map((id) => entry(id));
    await playComputerEntries(entries, 0);
    state.sleepTimer.until = Date.now();
    ended(audio);
    await settle();
    assert.equal(currentId(), 'computer:one');
    state.sleepTimer.until = null;
    await playComputerEntries([entry('gone'), ...entries], 0);
    emit('sleep-fired');
    await advanceClock(2_000);
    assert.equal(currentId(), 'computer:gone');
    assert.equal(source.textContent, 'That file is no longer there.');
  });

  await t.test('waits two seconds between failed starts, stops after three and cancels on Stop', async () => {
    await playComputerEntries(['gone', 'offline', 'other', 'one'].map((id) => entry(id)), 0);
    await advanceClock(1_999);
    assert.equal(currentId(), 'computer:gone');
    await advanceClock(1);
    assert.equal(currentId(), 'computer:offline');
    await advanceClock(2_000);
    assert.equal(currentId(), 'computer:other');
    await advanceClock(5_000);
    assert.equal(currentId(), 'computer:other');
    assert.equal(source.textContent, 'This file could not be opened.');
    await playComputerEntries([entry('gone'), entry('one')], 0);
    player.stop();
    await advanceClock(2_000);
    assert.equal(player.getCurrentItem(), null);
  });

  await t.test('saves long-file progress periodically, on pause, seek, switch, pagehide and Stop', async () => {
    await open('long');
    metadata(audio, 1_400);
    audio.currentTime = 100;
    audio.emit('timeupdate');
    assert.equal(readPartResume(currentId()).position, 100);
    await advanceClock(14_999);
    audio.currentTime = 112;
    audio.emit('timeupdate');
    assert.equal(readPartResume(currentId()).position, 100);
    await advanceClock(1);
    audio.emit('timeupdate');
    assert.equal(readPartResume(currentId()).position, 112);
    audio.currentTime = 130;
    await player.togglePlay();
    assert.equal(readPartResume(currentId()).position, 130);
    audio.currentTime = 140;
    audio.emit('seeked');
    assert.equal(readPartResume(currentId()).position, 140);
    audio.currentTime = 141;
    window.dispatchEvent(new Event('pagehide'));
    assert.equal(readPartResume(currentId()).position, 141);
    audio.currentTime = 142;
    await open('one');
    assert.equal(readPartResume('computer:long').position, 142);
    await open('long');
    metadata(audio, 1_400);
    assert.equal(audio.currentTime, 139);
    audio.currentTime = 260;
    player.stop();
    assert.equal(readPartResume('computer:long').position, 260);
    await open('long');
    metadata(audio, 1_400);
    assert.equal(audio.currentTime, 257);
    ended(audio);
    assert.equal(readPartResume('computer:long'), null);
  });

  await t.test('resumes from server duration before playback and saves with an unknown element length', async () => {
    for (const [event, duration] of [['loadedmetadata', Infinity], ['durationchange', NaN], ['canplay', Infinity]]) {
      const id = 'unknown-' + event;
      answers.set(id, () => response({ ...media(id), duration: 2_000 }));
      await open(id);
      audio.duration = duration;
      audio.currentTime = 75;
      audio.emit('timeupdate');
      assert.equal(readPartResume(currentId()).position, 75);
      player.stop();

      const play = audio.play;
      audio.play = async () => {
        audio.duration = duration;
        if (event === 'canplay') {
          audio.seekable = { length: 0 };
          audio.emit('loadedmetadata');
          assert.equal(audio.currentTime, 0);
        }
        audio.seekable = { length: 1, start: () => 0, end: () => 2_000 };
        audio.emit(event);
        assert.equal(audio.currentTime, 72);
        return play.call(audio);
      };
      try { await open(id); }
      finally {
        audio.play = play;
        delete audio.seekable;
      }
      audio.currentTime = 125;
      player.stop();
      assert.equal(readPartResume('computer:' + id).position, 125);
    }
  });

  await t.test('uses strict duration thresholds and treats near-end bookmarks as finished', async () => {
    for (const [id, kind, el, duration, position, resume] of [
      ['short-audio', 'audio', audio, 1_200, 200, 0],
      ['short-video', 'video', video, 600, 200, 0],
      ['long-video', 'video', video, 601, 300, 297],
      ['last30', 'video', video, 601, 571, 0],
      ['past97', 'audio', audio, 2_000, 1_945, 0],
      ['at97', 'audio', audio, 2_000, 1_940, 1_937],
    ]) {
      answers.set(id, () => response(media(id, kind)));
      await open(id, { kind });
      metadata(el, duration);
      el.currentTime = position;
      player.stop();
      await open(id, { kind });
      metadata(el, duration);
      assert.equal(el.currentTime, resume, id);
      if (!resume) assert.equal(readPartResume(currentId()), null);
    }
  });

  await t.test('explicit starts override bookmarks, including zero, and apply only to the first queue entry', async () => {
    const entries = ['explicit', 'following'].map((id) => entry(id, { duration: 2000 }));
    for (const { id } of entries) {
      answers.set(id, () => response({ ...media(id), duration: 2000 }));
      await open(id);
      metadata(audio, 2000);
      audio.currentTime = 400;
      player.stop();
    }

    await playComputerEntries(entries, 0, { startAt: 124.5 });
    metadata(audio, 2000);
    assert.equal(audio.currentTime, 124.5);
    click(next);
    await settle();
    metadata(audio, 2000);
    assert.equal(audio.currentTime, 397);
    await playComputerEntries([entries[0]], 0, { startAt: 0 });
    metadata(audio, 2000);
    assert.equal(audio.currentTime, 0);
  });

  await t.test('chapter controls step a single file and update labels and metadata across player types', async () => {
    const chaptered = entry('chapters', {
      kind: 'video',
      chapters: [{ start: 20, title: 'Second' }, { start: 0, title: 'First' }, { start: 90, title: 'Last' }],
    });
    answers.set('chapters', () => response(media('chapters', 'video')));
    await playComputerEntries([chaptered], 0, { startAt: 0 });
    metadata(video, 120);
    assert.equal(previous.getAttribute('aria-label'), 'Previous chapter');
    assert.equal(next.getAttribute('aria-label'), 'Next chapter');
    assert.equal(previous.disabled, true);
    assert.equal(source.textContent, 'Video · Chapter 1 of 3 · First');
    assert.equal(source.title, source.textContent);
    click(next);
    assert.equal(video.currentTime, 20);
    assert.equal(source.textContent, 'Video · Chapter 2 of 3 · Second');
    video.currentTime = 23.01;
    video.emit('timeupdate');
    click(previous);
    assert.equal(video.currentTime, 20);
    video.currentTime = 23;
    video.emit('timeupdate');
    click(previous);
    assert.equal(video.currentTime, 0);
    assert.equal(previous.disabled, true);
    video.currentTime = 90;
    video.emit('seeked');
    assert.equal(source.textContent, 'Video · Chapter 3 of 3 · Last');
    assert.equal(next.disabled, true);
    click(next);
    assert.equal(video.currentTime, 90);
    click(previous);
    assert.equal(video.currentTime, 20);
    await playComputerEntries([chaptered, entry('one')], 0);
    assert.equal(previous.getAttribute('aria-label'), 'Previous');
    assert.equal(next.getAttribute('aria-label'), 'Next');
    click(next);
    await settle();
    assert.equal(currentId(), 'computer:one');

    await playComputerEntries([chaptered], 0);
    const parts = ['first', 'second'].map((key) => ({
      key, title: key, streamUrl: 'https://example.org/' + key + '.mp3',
    }));
    const book = makeItem({
      id: 'librivox:controls', source: 'librivox', title: 'A web book', type: 'audio',
      stream_url: 'https://example.org/first.mp3', stream_kind: 'audio', delivery: 'on-demand',
    });
    await player.playItem(book, { parts, index: 0 });
    assert.equal(currentId(), book.id);
    assert.equal(previous.getAttribute('aria-label'), 'Previous part');
    assert.equal(next.getAttribute('aria-label'), 'Next part');
    assert.equal(next.hidden, false);
  });

  await t.test('a multi-file audiobook resumes the active file and position and clears when finished', async () => {
    const book = { key: 'parts', entries: ['chapter-one', 'chapter-two', 'chapter-three'].map((id) => entry(id)) };
    const play = (index = bookResumeIndex(book)) => playComputerEntries(book.entries, index, { bookKey: book.key });
    await play(1);
    metadata(audio, 120);
    audio.currentTime = 25;
    player.stop();
    assert.equal(bookResumeIndex(book), 1);
    await play();
    metadata(audio, 120);
    assert.equal(audio.currentTime, 22);
    ended(audio);
    await settle();
    assert.equal(bookResumeIndex(book), 2);
    assert.equal(currentId(), 'computer:chapter-three');
    ended(audio);
    await settle();
    assert.equal(bookResumeIndex(book), 0);
  });

  await t.test('web items clear the queue and restore the part labels and Media Session metadata', async () => {
    await playComputerEntries([entry('one'), entry('two')], 0);
    const episode = makeItem({
      id: 'test:episode', title: 'Episode', type: 'audio', source: 'test',
      stream_url: 'https://example.org/show.mp3', stream_kind: 'audio', delivery: 'on-demand',
    });
    await player.playItem(episode);
    assert.equal(next.hidden, true);
    assert.equal(previous.getAttribute('aria-label'), 'Previous part');
    assert.equal(mediaSession.metadata, 'previous metadata');
    assert.equal(elements['player-capture'].hidden, false, 'web items restore the Record / Download button');
    assert.equal(currentId(), episode.id);
    assert.ok(requests.includes('/api/v1/media/register'));
    assert.deepEqual(unexpected, []);
  });
});
