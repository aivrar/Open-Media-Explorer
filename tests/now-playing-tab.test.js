import { readSettingsSource, readNowPlayingSource } from './helpers/read-module-group.js';
import { readCss } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  NOW_PLAYING_METER_SEGMENTS, NOW_PLAYING_MODE, NOW_PLAYING_TEXT, announceable, countryText, detailRows, elapsedText, kindText,
  languageText, mountNowPlaying, msToNextMinute, nowPlayingMounted, nowPlayingView, playingForText,
  renderNowPlaying, songApplies, songView,
} from '../src/modes/now-playing.js';
import { MEDIA_ADVANCING_EVENT, createPlayClock } from '../src/lib/play-clock.js';
import { meterLayout, meterScale, METER_BARS } from '../src/lib/player-meter.js';
import { playedQualityLabel } from '../src/lib/stream-quality.js';
import { clearPlayedStreams, forgetLoadedPlayedStreams, rememberPlayedStream } from '../src/lib/played-streams.js';
import { bindSongStar } from '../src/lib/song-star.js';
import { createPlayerMeter } from '../src/lib/player-meter.js';
import { NOW_PLAYING_EVENT } from '../src/lib/now-playing.js';
import { PLAYER_SILENT_CHANGE } from '../src/lib/player.js';
import { FAVORITE_GROUPS_EVENT } from '../src/lib/favorite-groups.js';
import { SOURCES } from '../src/lib/sources.js';
import { COPIED_SONG_LABEL, COPY_FAILED, COPY_SONG_LABEL } from '../src/lib/copy-labels.js';
import { fakeMotion, fakeResizeObserverWin } from './helpers/visualizer-fakes.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  clearComputerQueue, describeComputerConversion, isComputerShuffle, makeComputerItem,
  setComputerQueue, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { invalidateControlSession } from '../src/lib/capture-client.js';
import { renamePlaylist, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { subscribe } from '../src/lib/state.js';
import { catalogScheduler } from '../src/lib/catalog-scheduler.js';
import { visualizerHolder } from '../src/lib/visualizer-slot.js';
import { NOW_PLAYING_OPTIONS_TEXT } from '../src/modes/now-playing-options.js';
import { ART_EFFECTS, artFxMeta } from '../src/lib/now-playing-art.js';
import { NOW_PLAYING_DISPLAY_DEFAULTS } from '../src/lib/now-playing-background.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const RADIO = Object.freeze({
  id: 'radio-browser:jazz-1',
  title: 'Jazz FM',
  source: 'radio-browser',
  type: 'radio',
  delivery: 'live',
  stream_kind: 'audio',
  country: 'DE',
  language: 'german,english',
  thumbnail: '',
  _extra: { bitrate: 128, codec: 'MP3' },
});

const radio = (extra = {}) => ({ ...RADIO, _extra: { ...RADIO._extra }, ...extra });

/* ---------------- What is shown for each kind of item ---------------- */

test('each kind of item is named plainly', () => {
  assert.equal(kindText(makeComputerItem({ id: 'a', kind: 'audio', ext: 'm4b' })), 'Audiobook');
  assert.equal(kindText(makeComputerItem({ id: 'm', kind: 'audio', ext: 'mp3' })), 'Music');
  assert.equal(kindText(makeComputerItem({ id: 'v', kind: 'video', ext: 'mp4' })), 'Video');
  assert.equal(kindText(radio()), 'Radio station');
  assert.equal(kindText({ type: 'tv', delivery: 'live', source: 'iptv-org' }), 'TV channel');
  assert.equal(kindText({ type: 'audio', delivery: 'on-demand', source: 'gpodder' }), 'Podcast');
  assert.equal(kindText({ type: 'video', delivery: 'on-demand', source: 'gpodder' }), 'Video podcast');
  assert.equal(kindText({ type: 'video', delivery: 'on-demand', source: 'internet-archive' }), 'Video');
  assert.equal(kindText({ type: 'video', delivery: 'live', source: 'peertube' }), 'Live video');
  assert.equal(kindText({ type: 'audio', delivery: 'on-demand', source: 'librivox' }), 'Audio');
  assert.equal(kindText({ type: 'audio', delivery: 'live', source: 'media-ccc' }), 'Live audio');
  assert.equal(kindText({ type: 'radio', source: 'playlist' }), 'Radio station', 'a playlist station');
  assert.equal(kindText(null), '');
});

test('the song part: the announced song of this item, a plain line when a station announces none, nothing for video', () => {
  const item = radio();
  assert.deepEqual(songView(item, { itemId: item.id, title: 'Miles Davis - So What' }),
    { show: true, title: 'Miles Davis - So What', text: 'Miles Davis - So What' });
  // Another station's song is never shown under this one.
  assert.deepEqual(songView(item, { itemId: 'radio-browser:other', title: 'Other song' }),
    { show: true, title: '', text: NOW_PLAYING_TEXT.noSong });
  assert.deepEqual(songView(item, null), { show: true, title: '', text: NOW_PLAYING_TEXT.noSong });
  assert.match(NOW_PLAYING_TEXT.noSong, /not announcing a song title/);
  const tv = { id: 'iptv-org:x', type: 'tv', delivery: 'live' };
  assert.deepEqual(songView(tv, null), { show: false, title: '', text: '' });
  const episode = { id: 'gpodder:e1', type: 'audio', delivery: 'on-demand', source: 'gpodder' };
  assert.equal(songView(episode, null).show, false);
  assert.equal(songApplies({ type: 'audio', delivery: 'live' }), true);
  assert.equal(songApplies({ type: 'video', delivery: 'live' }), false);
  assert.equal(songApplies(null), false);
});

test('playing time, countries and languages read as words', () => {
  assert.equal(elapsedText(0), 'Under a minute');
  assert.equal(elapsedText(59_999), 'Under a minute');
  assert.equal(elapsedText(60_000), '1 min');
  assert.equal(elapsedText(59 * 60_000 + 59_000), '59 min');
  assert.equal(elapsedText(60 * 60_000), '1 h');
  assert.equal(elapsedText(125 * 60_000), '2 h 5 min');
  assert.equal(elapsedText(Number.NaN), '');
  assert.equal(msToNextMinute(0), 60_000);
  assert.equal(msToNextMinute(61_000), 59_000);
  assert.equal(playingForText(null, false), NOW_PLAYING_TEXT.notYet);
  assert.equal(playingForText(null, true), 'Under a minute');
  assert.equal(playingForText(12 * 60_000, true), '12 min');
  assert.equal(playingForText(12 * 60_000, false), '12 min (paused)');
  assert.equal(countryText('DE'), 'Germany');
  assert.equal(countryText('de'), 'Germany');
  assert.equal(countryText('The Netherlands'), 'The Netherlands');
  assert.equal(countryText(''), '');
  assert.equal(languageText('german,english'), 'German, English');
  assert.equal(languageText('fr'), 'French');
  assert.equal(languageText('  '), '');
  assert.equal(languageText('a,b,c,d,e,f'), 'A, B, C, D', 'at most four');
});

test('stream details: only what is known, the format of the stream that plays first', () => {
  const item = radio();
  assert.deepEqual(detailRows(item, { stream: null, playedMs: 5 * 60_000, playing: true }), [
    ['Source', 'Radio Browser'],
    ['Type', 'Radio station'],
    ['Format', 'MP3 \u00B7 128 kbps'],
    ['Country', 'Germany'],
    ['Language', 'German, English'],
    ['Playing for', '5 min'],
  ]);
  // Pick the best stream played another listed stream: its format is shown.
  const rows = detailRows(item, { stream: { url: 'x', bitrate: 320, codec: 'AAC' }, playedMs: null, playing: false });
  assert.deepEqual(rows.find(([label]) => label === 'Format'), ['Format', 'AAC \u00B7 320 kbps']);
  assert.deepEqual(rows.at(-1), ['Playing for', NOW_PLAYING_TEXT.notYet]);
  // Nothing listed: no Format, Country or Language row at all.
  const bare = { id: 'internet-archive:x', source: 'internet-archive', type: 'video', delivery: 'on-demand' };
  assert.deepEqual(detailRows(bare, {}).map(([label]) => label), ['Source', 'Type', 'Playing for']);
  assert.deepEqual(detailRows(null), []);
  // The player bar's hover line uses the same helper.
  assert.equal(playedQualityLabel(item, null), 'MP3 \u00B7 128 kbps');
  assert.equal(playedQualityLabel(item, { bitrate: 64 }), '64 kbps');
  assert.equal(playedQualityLabel({}, null), '');
});

test('the view: nothing loaded is the empty state; a renamed favorite shows its new name and category', () => {
  assert.deepEqual(nowPlayingView({ item: null }), { empty: true });
  const item = radio();
  const names = new Map([[item.id, 'My Jazz']]);
  const groups = { groupOf: (id) => (id === item.id ? 'g1' : ''), nameOf: (id) => (id === 'g1' ? 'Evening' : '') };
  const view = nowPlayingView({ item, favorite: true, names, groups, playing: true, playedMs: 0 });
  assert.equal(view.empty, false);
  assert.equal(view.name, 'My Jazz');
  assert.equal(Object.hasOwn(view, 'originalName'), false);
  assert.equal(view.category, 'Evening');
  assert.equal(view.favorite, true);
  assert.equal(view.initials, 'MJ');
  assert.equal(view.logo, true);
  // Not a favorite (any more): its own name, no category, even if one is stored.
  const plain = nowPlayingView({ item, favorite: false, names, groups });
  assert.equal(plain.name, 'Jazz FM');
  assert.equal(plain.category, '');
  assert.equal(nowPlayingView({ item: { ...item, title: '  ' } }).name, NOW_PLAYING_TEXT.untitled);
  assert.equal(nowPlayingView({ item: { id: 'x', type: 'video', title: 'Clip' } }).logo, false);
});

/* ---------------- The play clock ---------------- */

test('the play clock counts only time with sound, per item, and starts again for another item', () => {
  let now = 1_000;
  const clock = createPlayClock({ now: () => now });
  const a = { id: 'a' };
  assert.equal(clock.played('a'), null);
  clock.itemChanged(a);
  assert.equal(clock.played('a'), null, 'connecting is not playing');
  clock.advancingChanged(true, a);
  now += 90_000;
  assert.equal(clock.played('a'), 90_000);
  clock.advancingChanged(false, a); // a pause, buffering or a reconnect wait
  now += 600_000;
  assert.equal(clock.played('a'), 90_000, 'a pause adds nothing');
  clock.itemChanged(a); // the same item started again (or a reconnect)
  clock.advancingChanged(true, a);
  now += 30_000;
  assert.equal(clock.played('a'), 120_000);
  assert.equal(clock.played('b'), null, 'only the loaded item has a time');
  clock.itemChanged({ id: 'b' });
  assert.equal(clock.played('a'), null);
  assert.equal(clock.played('b'), null);
  clock.advancingChanged(true, { id: 'b' });
  now += 5_000;
  assert.equal(clock.played('b'), 5_000);
  clock.itemChanged(null); // Stop
  assert.equal(clock.played('b'), null);
  assert.equal(clock.running, false);
});

test('the play clock follows the player events and stops following when asked', () => {
  let now = 0;
  const clock = createPlayClock({ now: () => now });
  const listeners = new Map();
  const subscribe = (event, fn) => {
    listeners.set(event, fn);
    return () => listeners.delete(event);
  };
  let item = { id: 'x' };
  const stop = clock.start(subscribe, () => item, () => true);
  assert.deepEqual([...listeners.keys()].sort(), ['current-item', MEDIA_ADVANCING_EVENT].sort());
  assert.equal(MEDIA_ADVANCING_EVENT, 'media-advancing');
  assert.equal(clock.running, true, 'already advancing when started');
  now = 61_000;
  listeners.get(MEDIA_ADVANCING_EVENT)(false);
  assert.equal(clock.played('x'), 61_000);
  item = { id: 'y' };
  listeners.get('current-item')(item);
  assert.equal(clock.played('x'), null);
  stop();
  assert.equal(listeners.size, 0);
});

test('the play clock reads a monotonic clock: setting the computer clock back or forward changes nothing', (t) => {
  // The default clock is performance.now, not the wall clock.
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 20, 12) });
  let mono = 5_000;
  t.mock.method(globalThis.performance, 'now', () => mono);
  const clock = createPlayClock();
  const item = { id: 'a' };
  clock.itemChanged(item);
  clock.advancingChanged(true, item);
  mono += 10 * 60_000;
  t.mock.timers.setTime(Date.UTC(2026, 10, 20, 11, 10)); // set back 1 h meanwhile
  assert.equal(clock.played('a'), 10 * 60_000, 'set back 1 h: still 10 min, not 0');
  clock.advancingChanged(false, item); // the next pause keeps the minutes
  assert.equal(clock.played('a'), 10 * 60_000);
  clock.advancingChanged(true, item);
  mono += 60_000;
  t.mock.timers.setTime(Date.UTC(2026, 10, 20, 14, 11)); // set forward 3 h
  assert.equal(clock.played('a'), 11 * 60_000, 'set forward 3 h: 11 min, not 3 h 1 min');
  assert.equal(elapsedText(clock.played('a')), '11 min');
  clock.advancingChanged(false, item);
  assert.equal(clock.played('a'), 11 * 60_000);
});

/* ---------------- The large meter ---------------- */

test('the large meter has big LED segments; the player bar meter is unchanged', () => {
  for (const dpr of [1, 1.25, 1.5, 2]) {
    assert.equal(meterScale(36 * dpr, dpr), dpr, 'no target: the screen scale');
    assert.equal(meterScale(36 * dpr, dpr, 0), dpr);
    for (const cssHeight of [56, 120, 300]) {
      const height = Math.round(cssHeight * dpr);
      const width = Math.round(cssHeight * 5 * dpr);
      const layout = meterLayout(width, height, meterScale(height, dpr, NOW_PLAYING_METER_SEGMENTS), METER_BARS);
      assert.ok(layout.segments >= NOW_PLAYING_METER_SEGMENTS - 3 && layout.segments <= NOW_PLAYING_METER_SEGMENTS + 1,
        `${cssHeight} px at ${dpr}: ${layout.segments} segments`);
      assert.ok(layout.segHeight >= 2 * dpr - 0.5, 'never thinner than the bar meter');
      assert.ok(layout.top + layout.segments * layout.segHeight + (layout.segments - 1) * layout.segGap <= height);
      assert.ok(layout.left + METER_BARS * layout.barWidth + (METER_BARS - 1) * layout.barGap <= width);
    }
  }
  // A short canvas never asks for segments smaller than the bar meter's.
  assert.equal(meterScale(20, 1, 20), 1);
});

/* ---------------- Mount and clean-up ---------------- */

class FakeEl extends EventTarget {
  constructor(tag = 'div') {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = new Map();
    this.className = '';
    this.textContent = '';
    this.title = '';
    this.hidden = false;
    this.dataset = {};
    this.listeners = 0;
    this.removed = false;
    this.width = 300;
    this.height = 150;
    const props = new Map();
    this.style = { props, setProperty: (name, value) => props.set(name, value) };
    const names = new Set();
    this.classList = {
      add: (...list) => list.forEach((name) => names.add(name)),
      remove: (...list) => list.forEach((name) => names.delete(name)),
      contains: (name) => names.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !names.has(name) : Boolean(force);
        if (on) names.add(name); else names.delete(name);
        return on;
      },
    };
  }
  addEventListener(type, fn, options) { this.listeners += 1; super.addEventListener(type, fn, options); }
  removeEventListener(type, fn, options) { this.listeners -= 1; super.removeEventListener(type, fn, options); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) { this.children.push(child); return child; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  insertBefore(child, ref) {
    const at = this.children.indexOf(ref);
    if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
    return child;
  }
  contains(node) { return node === this || this.all().includes(node); }
  replaceChildren(...children) { this.children = children; }
  remove() { this.removed = true; }
  set innerHTML(html) { this.html = html; }
  get innerHTML() { return this.html || ''; }
  click() { this.dispatchEvent(new Event('click')); }
  getContext(kind) {
    if (this.tagName !== 'CANVAS' || kind !== '2d') return null;
    this.ctx ||= {
      draws: 0, globalAlpha: 1, fillStyle: '', litColor: '',
      clearRect() { this.draws += 1; this.litColor = ''; },
      beginPath() {},
      rect() {},
      fill() { if (this.globalAlpha === 1) this.litColor = this.fillStyle; },
      fillRect() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, stroke() {}, roundRect() {},
      createLinearGradient: () => ({ addColorStop() {} }),
    };
    return this.ctx;
  }
  /** Every element below this one. */
  all() { return this.children.flatMap((child) => (child instanceof FakeEl ? [child, ...child.all()] : [])); }
  listenerTotal() { return this.listeners + this.all().reduce((sum, child) => sum + child.listeners, 0); }
}

function fakeBus() {
  const map = new Map();
  return {
    subscribe(event, fn) {
      if (!map.has(event)) map.set(event, new Set());
      map.get(event).add(fn);
      return () => map.get(event)?.delete(fn);
    },
    emit(event, payload) { for (const fn of [...(map.get(event) || [])]) fn(payload); },
    count() { return [...map.values()].reduce((sum, set) => sum + set.size, 0); },
    events() { return [...map.entries()].filter(([, set]) => set.size).map(([event]) => event).sort(); },
  };
}

function fakeStarred() {
  const songs = [];
  const listeners = new Set();
  return {
    songs,
    listeners,
    starredFor: (song) => songs.find((entry) => entry.title === song.title && entry.stationId === song.stationId) || null,
    toggle(song) {
      const at = songs.findIndex((entry) => entry.title === song.title && entry.stationId === song.stationId);
      if (at >= 0) songs.splice(at, 1); else songs.push(song);
      for (const fn of [...listeners]) fn();
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

function harness({
  item = null, playing = false, title = '', favorite = false, names = new Map(), groups = null,
  custom = '', customFails = false, resolveTo = '', clipboard = undefined, openMode = () => {},
  bestStream = () => null, settings = {}, makeSignal = null, loadImage = null, random, randomNumber,
  isComputerPlaybackConverted = () => false, extra = {},
} = {}) {
  const bus = fakeBus();
  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    createElement: (tag) => new FakeEl(tag),
    addEventListener: (name, fn) => {
      if (!docListeners.has(name)) docListeners.set(name, new Set());
      docListeners.get(name).add(fn);
    },
    removeEventListener: (name, fn) => docListeners.get(name)?.delete(fn),
  };
  const signalSubs = new Set();
  const signal = makeSignal ? makeSignal(doc) : {
    opts: null,
    subscribe(fn, opts) { signalSubs.add(fn); this.opts = opts; return () => signalSubs.delete(fn); },
  };
  const motion = fakeMotion(false);
  const win = fakeResizeObserverWin(motion);
  const timers = new Set();
  const loads = [];
  const resolves = [];
  const pictureListeners = new Set();
  let now = 0;
  const clock = createPlayClock({ now: () => now });
  const state = {
    mode: NOW_PLAYING_MODE,
    item,
    playing,
    advancing: playing,
    playbackActions: 0,
    silent: false,
    stream: null,
    nowPlaying: title && item ? { itemId: item.id, mediaId: 'm1', title, changedAt: 1 } : null,
    favorites: new Set(favorite && item ? [item.id] : []),
    custom,
    settings,
  };
  if (item) {
    clock.itemChanged(item);
    if (playing) clock.advancingChanged(true, item);
  }
  const starred = fakeStarred();
  const meters = [];
  const deps = {
    doc,
    win,
    subscribe: (event, fn) => bus.subscribe(event, fn),
    getCurrentItem: () => state.item,
    isComputerPlaybackConverted,
    getNowPlaying: () => state.nowPlaying,
    isPlaying: () => state.playing,
    isAdvancing: () => state.advancing,
    isSilent: () => state.silent,
    getSettings: () => state.settings,
    getMode: () => state.mode,
    saveSettings: (partial) => {
      Object.assign(state.settings, partial);
      bus.emit('settings-change', state.settings);
    },
    random,
    randomNumber,
    playbackActionCount: () => state.playbackActions,
    play: async (entry) => {
      state.playbackActions++;
      state.item = entry;
      bus.emit('current-item', entry);
    },
    isFavorite: (id) => state.favorites.has(id),
    addFavorite: (entry) => { state.favorites.add(entry.id); bus.emit('favorites-change'); },
    removeFavorite: (id) => { state.favorites.delete(id); bus.emit('favorites-change'); },
    favoriteNames: () => names,
    favoriteGroups: () => groups || { groupOf: () => '', nameOf: () => '' },
    signal,
    starred,
    bindSongStar,
    createMeter: (options) => {
      const meter = createPlayerMeter(options);
      meters.push(meter);
      return meter;
    },
    playClock: clock,
    clipboard,
    loadImage: loadImage || ((img, source, options) => {
      loads.push({ source, options });
      if (source === custom && customFails) return Promise.reject(new Error('Artwork image could not load.'));
      img.setAttribute('src', source === custom ? 'blob:station-picture' : source);
      return Promise.resolve(img);
    }),
    resolveArtwork: (target, options) => {
      resolves.push(options);
      if (resolveTo) target.thumbnail = resolveTo;
      return Promise.resolve(target);
    },
    customSourceFor: () => state.custom,
    onStationImagesChange: (fn) => { pictureListeners.add(fn); return () => pictureListeners.delete(fn); },
    playedStream: () => state.stream,
    bestStream,
    openMode,
    setTimer: (fn, ms) => { const timer = { fn, ms }; timers.add(timer); return timer; },
    clearTimer: (timer) => { timers.delete(timer); },
    ...extra,
  };
  const host = new FakeEl('main');
  const view = mountNowPlaying(host, deps);
  return {
    view, host, deps, bus, doc, docListeners, signalSubs, signal, motion, win, timers, loads, resolves, pictureListeners,
    clock, state, starred, meters,
    get now() { return now; },
    set now(value) { now = value; },
    setVisible(visible) {
      doc.visibilityState = visible ? 'visible' : 'hidden';
      for (const fn of [...(docListeners.get('visibilitychange') || [])]) fn();
    },
    docListenerCount: () => [...docListeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function byClass(root, name) {
  return root.all().find(node => node.className.split(' ').includes(name));
}

test('Now Playing selects full cover art for local audiobooks and LibriVox', (t) => {
  const h = harness();
  t.after(() => h.view.destroy());
  for (const [item, expected] of [
    [makeComputerItem({ id: 'book', kind: 'audio', ext: 'm4b' }), true],
    [makeComputerItem({ id: 'music', kind: 'audio', ext: 'mp3' }), false],
    [radio({ id: 'librivox:book', type: 'audio', source: 'librivox' }), true],
    [radio(), false],
    [radio({ type: 'tv' }), false],
    [makeComputerItem({ id: 'video', kind: 'video' }), false],
    [radio({ source: 'browser', stream_kind: 'web' }), false],
  ]) {
    assert.equal(nowPlayingView({ item }).bookCover, expected, item.id);
    h.state.item = item;
    h.bus.emit('current-item');
    assert.equal(h.view.parts.art.classList.contains('is-book-cover'), expected, item.id);
  }
});

test('loaded book covers use the whole rectangle on a transparent tile', async () => {
  const css = await read('src/styles/now-playing.css');
  const image = '.np-art.is-book-cover .np-art-img.loaded:not(.is-station-image)';
  const tile = '.np-art.is-book-cover:has(> .np-art-img.loaded:not(.is-station-image))';
  const rules = selector => css.split(selector + ' {')[1].split('}')[0];
  assert.match(rules(image), /object-fit: contain;/);
  assert.match(rules(image), /background: transparent;/);
  assert.match(rules(image), /filter: drop-shadow\(/);
  assert.match(rules(tile), /background: transparent;/);
  assert.match(rules(tile), /border-radius: 0;/);
  assert.match(rules(tile), /box-shadow: none;/);
  assert.match(rules(tile + ' > .np-art-initials'), /visibility: hidden;/);
  assert.ok(css.includes('@media (forced-colors: active) {\r\n  ' + image + ' { filter: none; }'));
});

test('the bookmark section is shown only for local audiobooks with a book key', (t) => {
  const h = harness();
  t.after(() => h.view.destroy());
  const section = byClass(h.host, 'np-bookmarks');
  assert.equal(section.hidden, true);
  for (const item of [radio(), radio({ type: 'tv' }), radio({ type: 'audio', source: 'gpodder' }),
    radio({ source: 'browser', stream_kind: 'web' }), makeComputerItem({ id: 'm', kind: 'audio' }),
    makeComputerItem({ id: 'v', kind: 'video' }),
    radio({ source: 'computer', _extra: { computer: { kind: 'Audiobook' } } })]) {
    h.state.item = item;
    h.bus.emit('current-item');
    assert.equal(section.hidden, true);
  }
  h.state.item = makeComputerItem({ id: 'book', kind: 'audio', ext: 'm4b' });
  h.bus.emit('current-item');
  assert.equal(section.hidden, false);
  assert.equal(h.view.parts.kind.textContent, 'Audiobook');
  h.state.item = null;
  h.bus.emit('current-item');
  assert.equal(section.hidden, true);
});

test('audiobook bookmarks use the live chapter, seek, remove and follow changes on the Book page', (t) => {
  const item = makeComputerItem({ id: 'book', kind: 'audio', ext: 'm4b', chapters: [
    { start: 60, title: 'The crossing' }, { start: 0, title: 'Departure' },
  ] });
  const key = item._extra.computer.bookKey;
  const marks = [{ id: 'other', fileId: 'computer:other-file', position: 12 }];
  const changes = fakeBus();
  let live = { itemId: item.id, position: 0 };
  const add = t.mock.fn((bookKey, mark) => {
    marks.push({ id: 'new', ...mark });
    changes.emit('change', bookKey);
    return marks.at(-1);
  });
  const remove = t.mock.fn((bookKey, id) => {
    marks.splice(marks.findIndex(mark => mark.id === id), 1);
    changes.emit('change', bookKey);
  });
  const seek = t.mock.fn();
  const h = harness({ item, playing: true, extra: {
    getPlaybackPosition: () => live, seekToPosition: seek,
    listBookBookmarks: bookKey => { assert.equal(bookKey, key); return marks; },
    addBookBookmark: add, removeBookBookmark: remove,
    onBookBookmarksChange: fn => changes.subscribe('change', fn), readBookResumeByKey: () => null,
  } });
  t.after(() => h.view.destroy());
  const get = name => byClass(h.host, 'np-bookmark-' + name);
  assert.equal(get('list').children.length, 0);
  live = { itemId: 'computer:other-file', position: 20 };
  get('add').click();
  assert.equal(add.mock.callCount(), 0);
  live = { itemId: item.id, position: 75.25 };
  get('add').click();
  assert.deepEqual(add.mock.calls[0].arguments, [key, { fileId: item.id, position: 75.25, label: 'The crossing' }]);
  assert.equal(get('status').textContent, 'Bookmarked 1:15');
  assert.equal(get('jump').getAttribute('title'), '1:15 - The crossing');
  get('jump').click();
  assert.deepEqual(seek.mock.calls[0].arguments, [75.25]);
  assert.equal(get('remove').getAttribute('aria-label'), 'Remove bookmark at 1:15');
  get('remove').click();
  assert.deepEqual(remove.mock.calls[0].arguments, [key, 'new']);
  assert.equal(get('list').children.length, 0);
  [...h.timers].find(timer => timer.ms === 2500).fn();
  assert.equal(get('status').textContent, '');

  marks.push({ id: 'external', fileId: item.id, position: 3753, label: 'Chapter 4' });
  changes.emit('change', key);
  assert.equal(get('jump').getAttribute('title'), '1:02:33 - Chapter 4');
  marks.pop();
  changes.emit('change', '');
  assert.equal(get('list').children.length, 0);
  get('add').click();
  const pending = [...h.timers].find(timer => timer.ms === 2500);
  assert.ok(pending);
  h.view.destroy();
  assert.equal(changes.count(), 0);
  assert.equal(h.timers.has(pending), false);
});

test('Resume captures one target per item and stays dismissed after approach, autosaves or a click', (t) => {
  const book = id => makeComputerItem({ id, kind: 'audio', ext: 'm4b' });
  const first = book('one');
  let live = { itemId: first.id, position: 0 };
  let saved = { fileId: first.id, position: 40 };
  const read = t.mock.fn(() => saved);
  const seek = t.mock.fn();
  const h = harness({ item: first, playing: true, extra: {
    getPlaybackPosition: () => live, seekToPosition: seek, readBookResumeByKey: read,
  } });
  t.after(() => h.view.destroy());
  const resume = byClass(h.host, 'np-bookmark-resume');
  function advance(position) {
    live.position = position;
    for (const fn of h.docListeners.get('timeupdate')) fn(new Event('timeupdate'));
  }
  function load(id, fileId, position) {
    const item = book(id);
    live = { itemId: item.id, position: 0 };
    saved = position == null ? null : { fileId, position };
    h.state.item = item;
    h.bus.emit('current-item');
  }
  assert.equal(resume.hidden, false);
  assert.equal(resume.textContent, 'Resume 0:40');
  saved.position = 15;
  advance(21);
  assert.equal(resume.textContent, 'Resume 0:40');
  advance(35);
  assert.equal(resume.hidden, true);
  advance(60);
  h.view.refresh();
  assert.equal(resume.hidden, true);
  assert.equal(read.mock.callCount(), 1);

  load('two', 'computer:two', 75);
  assert.equal(resume.textContent, 'Resume 1:15');
  resume.click();
  assert.deepEqual(seek.mock.calls[0].arguments, [75]);
  assert.equal(resume.hidden, true);
  advance(15);
  assert.equal(resume.hidden, true);

  load('three', 'computer:other', 90);
  assert.equal(resume.hidden, true);
  load('four', null, null);
  saved = { fileId: 'computer:four', position: 15 };
  advance(21);
  assert.equal(resume.hidden, true);
  assert.equal(read.mock.callCount(), 4);
});

test('a regrouped playing file immediately displays bookmarks for its current book', (t) => {
  const entry = { id: 'novel', kind: 'audio', ext: 'm4b', title: 'A Novel', album: 'Anthology' };
  const item = makeComputerItem(entry);
  const mark = { fileId: item.id, id: 'mark', position: 15, label: 'Saved passage' };
  const read = t.mock.fn(() => null);
  const h = harness({ item, playing: true, extra: {
    readBookResumeByKey: read,
    listBookBookmarks: key => key === JSON.stringify([entry.id]) ? [mark] : [],
  } });
  t.after(() => h.view.destroy());
  const list = byClass(h.host, 'np-bookmark-list');
  assert.equal(list.children.length, 0);
  h.state.item = makeComputerItem({ ...entry, chapters: [{ start: 0 }] });
  h.bus.emit('current-item');
  assert.equal(list.children.length, 1);
  assert.equal(byClass(h.host, 'np-bookmark-jump').getAttribute('title'), '0:15 - Saved passage');
  assert.equal(read.mock.callCount(), 1);
});

function surpriseControls(surpriseArea) {
  const [typeGroup, filterGroup, timingGroup, status] = surpriseArea.children;
  const [radio, tv, video, audio] = typeGroup.children;
  const [country, tag, source] = filterGroup.children;
  const [, timer, nextBtn, countdown] = timingGroup.children;
  return { radio, tv, video, audio, country, tag, source, timer, nextBtn, countdown, status };
}

test('Now Playing updates its Computer shuffle badge and releases the listener on destroy', (t) => {
  const previous = isComputerShuffle();
  t.after(() => {
    clearComputerQueue();
    setComputerShuffle(previous);
  });
  clearComputerQueue();
  setComputerShuffle(false);
  const item = makeComputerItem({ id: 'local', kind: 'audio', title: 'Track' });
  const { view, state, bus } = harness({ item, playing: true });
  t.after(() => view.destroy());
  const badge = view.parts.shuffleBadge;
  assert.equal(badge.hidden, true);
  setComputerShuffle(true);
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, 'Shuffling');
  assert.equal(badge.title, 'Shuffle on');

  setComputerQueue({ entries: [{ id: 'local' }], index: 0, shuffled: true, scope: { kind: 'all', key: 'all', label: 'All songs' } });
  assert.equal(badge.textContent, 'Shuffling \u00b7 All songs');
  assert.equal(badge.title, 'Shuffle on: All songs');

  setComputerQueue({ entries: [{ id: 'local' }], index: 0, shuffled: true, scope: { kind: 'folder', key: 'folder:pf', label: 'Folder: Pink Floyd' } });
  assert.equal(badge.textContent, 'Shuffling \u00b7 Folder: Pink Floyd');
  assert.equal(badge.title, 'Shuffle on: Folder: Pink Floyd');

  state.item = radio();
  bus.emit('current-item');
  assert.equal(badge.hidden, true);
  state.item = makeComputerItem({ id: 'book', kind: 'audio', ext: 'm4b' });
  bus.emit('current-item');
  assert.equal(badge.hidden, true);
  state.item = item;
  bus.emit('current-item');
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, 'Shuffling \u00b7 Folder: Pink Floyd');
  view.destroy();
  setComputerShuffle(false);
  assert.equal(badge.hidden, false);
});

test('Surprise drops late picks after Next, another play, Pause, or Stop', async (t) => {
  const local = makeComputerItem({ id: 'current', kind: 'audio', title: 'Track' });
  const localNext = makeComputerItem({ id: 'next', kind: 'audio', title: 'Next track' });
  let pending;
  const random = t.mock.fn(() => pending.promise);
  const h = harness({ item: local, playing: true, settings: { nowPlayingShowSurprise: true, nowPlayingSurprise: true }, random });
  t.after(() => h.view.destroy());
  const { source, nextBtn, status } = surpriseControls(h.view.parts.surpriseArea);
  source.value = 'radio-browser';
  source.dispatchEvent(new Event('change'));
  for (const [item, playing] of [[localNext, true], [RADIO, true], [local, false], [null, false], [local, true]]) {
    h.state.item = local;
    h.state.playing = true;
    pending = Promise.withResolvers();
    const before = random.mock.callCount();
    nextBtn.click();
    await settle();
    assert.equal(random.mock.callCount(), before + 1);
    h.state.item = item;
    h.state.playing = playing;
    h.state.playbackActions++;
    pending.resolve([RADIO]);
    await settle();
    assert.equal(h.state.item, item);
    assert.equal(nextBtn.disabled, false);
    assert.equal(status.textContent, '');
  }
  source.value = 'all';
  source.dispatchEvent(new Event('change'));
});

test('Surprise me uses the filters, enabled sources and content rating, and starts from the on/off switch', async (t) => {
  const match = {
    id: 'radio:jazz', source: 'radio-browser', title: 'Jazz station', type: 'radio', country: 'US', tags: ['Smooth Jazz'],
  };
  const calls = [];
  let allowMatch = false;
  const h = harness({
    settings: { nowPlayingShowSurprise: true, nowPlayingSurprise: false },
    random: async (id, opts) => {
      calls.push({ id, ...opts });
      return [
        { ...match, title: 'Wrong type', type: 'video' },
        { ...match, title: 'Wrong country', country: 'CA' },
        { ...match, title: 'Wrong tags', tags: ['news'] },
        { ...match, title: 'Explicit', content_rating: 'explicit' },
        ...(allowMatch ? [match] : []),
      ];
    },
  });
  t.after(() => h.view.destroy());
  const { surpriseArea, surpriseToggle, title, empty } = h.view.parts;
  const { radio, tv, video, audio, country, tag, source, nextBtn, status } = surpriseControls(surpriseArea);

  assert.equal(empty.hidden, false);
  assert.equal(surpriseArea.hidden, true, 'inputs hidden while Surprise me is OFF');
  assert.equal(surpriseToggle.checked, false);
  assert.equal(surpriseToggle.getAttribute('type'), 'checkbox');
  assert.equal(nextBtn.hidden, true);
  assert.deepEqual([radio, tv, video, audio].map((chip) => chip.textContent),
    ['Radio', 'TV', 'Video', 'Audio']);
  assert.equal(status.getAttribute('role'), 'status');
  // All four type chips start selected by default; unselect tv, video and audio to filter to radio only.
  assert.deepEqual([radio, tv, video, audio].map((chip) => chip.getAttribute('aria-pressed')),
    ['true', 'true', 'true', 'true']);
  tv.click();
  video.click();
  audio.click();
  assert.equal(radio.getAttribute('aria-pressed'), 'true');
  assert.equal(tv.getAttribute('aria-pressed'), 'false');
  country.value = 'us';
  country.dispatchEvent(new Event('input'));
  tag.value = 'Jazz';
  tag.dispatchEvent(new Event('input'));
  source.value = 'radio-browser';
  source.dispatchEvent(new Event('change'));

  const toggle = (on) => {
    surpriseToggle.checked = on;
    surpriseToggle.dispatchEvent(new Event('change'));
  };
  toggle(true);
  assert.equal(surpriseArea.hidden, false, 'turning ON shows all controls');
  assert.equal(surpriseToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(radio.getAttribute('aria-pressed'), 'true', 'saved chip state kept');
  assert.equal(country.value, 'us');
  assert.equal(tag.value, 'Jazz');
  assert.equal(source.value, 'radio-browser');
  assert.equal(h.state.settings.nowPlayingSurprise, true);
  assert.equal(nextBtn.hidden, false);
  assert.equal(nextBtn.disabled, true);
  await settle();
  assert.equal(status.textContent, 'No matching item was returned by the selected sources.');
  assert.equal(h.state.item, null);

  allowMatch = true;
  nextBtn.click();
  await settle();
  assert.deepEqual(calls.map(({ id, country, tag, limit }) => [id, country, tag, limit]),
    [['radio-browser', 'US', 'jazz', 20], ['radio-browser', 'US', 'jazz', 20]]);
  assert.equal(nextBtn.disabled, false);
  assert.match(status.textContent, /^Selected from /);
  assert.equal(empty.hidden, true);
  assert.equal(title.textContent, match.title);
  assert.notEqual(h.state.item, match, 'playback owns a distinct instance of the pick');

  h.state.settings.enabledSources = { 'radio-browser': false };
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(source.value, 'all');
  assert.equal(source.children.some((option) => option.value === 'radio-browser'), false);
  assert.equal(status.textContent, '');

  h.state.settings.enabledSources = {};
  h.bus.emit('settings-change', h.state.settings);
  source.value = 'radio-browser';
  source.dispatchEvent(new Event('change'));
  h.bus.emit('player-broken-next');
  await settle();
  assert.equal(calls.length, 2, 'disallowing the pick clears its retry ID');
  toggle(false);
  assert.equal(h.state.settings.nowPlayingSurprise, false);
  assert.equal(surpriseArea.hidden, true, 'turning OFF hides the inputs again');
  assert.equal(surpriseToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(nextBtn.hidden, true);
  h.bus.emit('player-broken-next');
  await settle();
  assert.equal(calls.length, 2);

  // Reset session filters back to all types selected before the next test.
  tv.click();
  video.click();
  audio.click();
  country.value = '';
  country.dispatchEvent(new Event('input'));
  tag.value = '';
  tag.dispatchEvent(new Event('input'));
  source.value = 'all';
  source.dispatchEvent(new Event('change'));
});

test('Surprise area CSS honours the hidden attribute despite display: contents', async () => {
  const css = await read('src/styles/now-playing.css');
  assert.match(css, /\.np-surprise-area\[hidden\] \{ display: none; \}/);
});

test('Surprise me can pick during Computer playback and hides when no catalog is enabled', async (t) => {
  const enabledSources = Object.fromEntries(SOURCES.map(({ id }) => [id, false]));
  const item = makeComputerItem({ id: 'file', kind: 'audio', title: 'Own track' });
  const picked = { source: 'radio-browser', id: 'picked', type: 'radio', title: 'Picked station' };
  const random = t.mock.fn(async () => [picked]);
  const h = harness({ item, playing: true, settings: { enabledSources, nowPlayingShowSurprise: true, nowPlayingSurprise: true }, random });
  t.after(() => h.view.destroy());
  const { surpriseArea } = h.view.parts;
  assert.equal(surpriseArea.hidden, true);
  assert.equal(surpriseArea.children.length, 0);
  h.deps.saveSettings({ enabledSources: { ...enabledSources, 'radio-browser': true } });
  assert.equal(surpriseArea.hidden, false);
  const { audio, nextBtn } = surpriseControls(surpriseArea);
  assert.equal(audio.disabled, true);
  nextBtn.click();
  await settle();
  assert.equal(random.mock.calls[0].arguments[0], 'radio-browser');
  assert.equal(h.state.item.id, picked.id);
});

test('Surprise me retries the last pick by ID in Now Playing and cancels work when turned off', async (t) => {
  const entry = { id: 'radio:same', source: 'radio-browser', title: 'Same station', type: 'radio' };
  let calls = 0;
  let waiting;
  const h = harness({
    settings: { nowPlayingShowSurprise: true, nowPlayingSurprise: true },
    random: async (_source, { signal }) => {
      calls += 1;
      if (calls === 1) return [entry];
      if (calls === 2) return [];
      return new Promise((resolve) => { waiting = { signal, resolve }; });
    },
  });
  t.after(() => h.view.destroy());
  const first = surpriseControls(h.view.parts.surpriseArea);
  first.source.value = 'radio-browser';
  first.source.dispatchEvent(new Event('change'));
  t.after(() => {
    first.source.value = 'all';
    first.source.dispatchEvent(new Event('change'));
  });

  first.nextBtn.click();
  await settle();
  assert.equal(calls, 1);
  assert.notEqual(h.state.item, entry);
  h.state.item = { ...entry, id: 'radio:other' };
  h.bus.emit('player-broken-next');
  // Same-ID reconnects keep the original player object.
  h.state.item = entry;
  h.state.mode = 'computer';
  h.bus.emit('player-broken-next');
  await settle();
  assert.equal(calls, 1);
  h.view.destroy();

  h.state.mode = NOW_PLAYING_MODE;
  const reopened = mountNowPlaying(h.host, h.deps);
  t.after(() => reopened.destroy());
  const { surpriseArea, surpriseToggle } = reopened.parts;
  const { nextBtn, status } = surpriseControls(surpriseArea);
  assert.equal(status.textContent, 'Selected from Radio Browser.');
  h.bus.emit('player-broken-next');
  await settle();
  assert.equal(calls, 2);
  assert.equal(status.textContent, 'No matching item was returned by the selected sources.');

  nextBtn.click();
  await settle();
  assert.equal(calls, 3);
  assert.equal(waiting.signal.aborted, false);
  surpriseToggle.checked = false;
  surpriseToggle.dispatchEvent(new Event('change'));
  assert.equal(waiting.signal.aborted, true);
  waiting.resolve([{ ...entry, title: 'Late pick' }]);
  await settle();
  assert.equal(h.state.item, entry);
  h.bus.emit('player-broken-next');
  await settle();
  assert.equal(calls, 3);
});

test('Surprise discards a canceled search even when the switch is turned back on immediately', async (t) => {
  const enabledSources = Object.fromEntries(SOURCES.map(({ id }) => [id, id === 'radio-browser']));
  const calls = [];
  t.mock.method(catalogScheduler, 'enqueue', ({ signal }) => {
    const pending = Promise.withResolvers();
    calls.push({ signal, ...pending });
    return pending.promise;
  });
  const h = harness({ settings: { enabledSources, nowPlayingShowSurprise: true } });
  t.after(() => h.view.destroy());
  const { surpriseArea, surpriseBar, surpriseToggle } = h.view.parts;
  const { status, nextBtn } = surpriseControls(surpriseArea);
  const toggle = (on) => {
    surpriseToggle.checked = on;
    surpriseToggle.dispatchEvent(new Event('change'));
  };

  toggle(true);
  calls[0].resolve(null);
  await settle();
  assert.match(status.textContent, /No matching item/);
  nextBtn.click();
  assert.match(status.textContent, /Searching/);
  toggle(false);
  assert.equal(surpriseArea.hidden, true);
  assert.equal(status.textContent, '', 'even an in-flight status is cleared');
  assert.equal(calls[1].signal.aborted, true);
  toggle(true);
  assert.equal(calls.length, 3, 'turning back on starts a new search immediately');

  const stale = { id: 'stale', source: 'radio-browser', title: 'Old result', type: 'radio' };
  calls[1].resolve(stale);
  await settle();
  assert.equal(h.state.item, null, 'the canceled result did not play');
  assert.equal(calls[2].signal.aborted, false, 'old cleanup kept the new search alive');
  assert.equal(nextBtn.disabled, true);
  assert.match(status.textContent, /Searching/);

  h.deps.saveSettings({ enabledSources: { ...enabledSources, 'radio-browser': false } });
  assert.equal(surpriseBar.hidden, true);
  assert.equal(surpriseToggle.checked, false);
  assert.equal(surpriseToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(calls[2].signal.aborted, true);
  h.deps.saveSettings({ enabledSources });
  assert.equal(surpriseBar.hidden, false);
  assert.equal(surpriseArea.hidden, false);
  assert.equal(surpriseToggle.checked, true);
  assert.equal(surpriseToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(surpriseToggle.getAttribute('role'), 'switch');
  assert.equal(surpriseToggle.getAttribute('aria-controls'), surpriseArea.getAttribute('id'));

  const reopened = surpriseControls(surpriseArea);
  calls[2].resolve(stale);
  await settle();
  assert.equal(reopened.status.textContent, '');
  assert.equal(h.state.item, null);
});

test('Surprise skips a slow source after four seconds and puts the last pick source last', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const eligible = new Set(['radio-browser', 'media-ccc', 'peertube']);
  const enabledSources = Object.fromEntries(SOURCES.map(({ id }) => [id, eligible.has(id)]));
  let seed = 1000;
  const calls = [];
  let stalled;
  let onlyMatch;
  const h = harness({
    settings: { enabledSources, nowPlayingShowSurprise: true, nowPlayingSurprise: true },
    randomNumber: () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    },
    random: async (source, { signal }) => {
      calls.push(source);
      if (onlyMatch && source !== onlyMatch) return [];
      if (source === 'media-ccc') {
        if (stalled) return [];
        stalled = signal;
        return new Promise((resolve) => signal.addEventListener('abort', () => resolve([]), { once: true }));
      }
      return [{ id: source + ':pick', source, title: 'Pick', type: source === 'radio-browser' ? 'radio' : 'video' }];
    },
  });
  t.after(() => h.view.destroy());
  const { source: sourceSelect, nextBtn } = surpriseControls(h.view.parts.surpriseArea);
  // Set a known previous source before testing the session's rotation.
  sourceSelect.value = 'peertube';
  sourceSelect.dispatchEvent(new Event('change'));
  nextBtn.click();
  await settle();
  sourceSelect.value = 'all';
  sourceSelect.dispatchEvent(new Event('change'));
  seed = 1000;
  calls.length = 0;

  nextBtn.click();
  await settle();
  assert.deepEqual(calls, ['media-ccc']);
  t.mock.timers.tick(3999);
  await settle();
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1);
  await settle();
  assert.equal(stalled.aborted, true);
  assert.deepEqual(calls, ['media-ccc', 'radio-browser']);
  assert.equal(h.state.item.source, 'radio-browser');
  nextBtn.click();
  await settle();
  assert.deepEqual(calls, ['media-ccc', 'radio-browser', 'peertube']);
  assert.equal(h.state.item.source, 'peertube');

  onlyMatch = 'peertube';
  calls.length = 0;
  nextBtn.click();
  await settle();
  assert.equal(calls.at(-1), 'peertube');
  assert.deepEqual(new Set(calls), eligible);
  assert.equal(calls.length, 3, 'each source is tried once');
});

test('Surprise caps the whole search at 20 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const settings = {
    enabledSources: Object.fromEntries(SOURCES.map(({ id }, index) => [id, index < 6])),
    nowPlayingShowSurprise: true,
    nowPlayingSurprise: true,
  };
  const h = harness({
    settings,
    randomNumber: () => 0,
    random: (source, { signal }) => {
      calls.push(source);
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve([]), { once: true }));
    },
  });
  t.after(() => h.view.destroy());
  const { nextBtn } = surpriseControls(h.view.parts.surpriseArea);
  nextBtn.click();
  await settle();
  for (let index = 0; index < 4; index++) {
    t.mock.timers.tick(4_000);
    await settle();
  }
  assert.equal(calls.length, 5);
  assert.equal(nextBtn.disabled, true);
  t.mock.timers.tick(4_000);
  await settle();
  assert.equal(calls.length, 5);
  assert.equal(new Set(calls).size, 5);
  assert.equal(nextBtn.disabled, false);
  assert.equal(h.state.item, null);
});

test('Surprise me replaces the searching status when the search throws', (t) => {
  const h = harness({ settings: { nowPlayingShowSurprise: true, nowPlayingSurprise: true } });
  t.after(() => h.view.destroy());
  const { nextBtn, status } = surpriseControls(h.view.parts.surpriseArea);
  const error = new Error('Search failed');
  t.mock.method(catalogScheduler, 'enqueue', () => {
    assert.match(status.textContent, /^Searching /);
    throw error;
  });
  const warn = t.mock.method(console, 'warn', () => {});

  nextBtn.click();

  assert.deepEqual(warn.mock.calls[0].arguments, ['Surprise me failed:', error]);
  assert.equal(nextBtn.disabled, false);
  assert.equal(status.textContent, 'Something went wrong. Try again.');
});

test('My Playlists stream details update when playback format is remembered or cleared', (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    getItem: () => null,
    setItem() {},
    removeItem() {},
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  forgetLoadedPlayedStreams();
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
    forgetLoadedPlayedStreams();
  });

  const item = { id: 'playlist:jazz', title: 'Jazz FM', source: 'playlist', type: 'radio', delivery: 'live' };
  const { view, state, bus } = harness({ item, playing: true });
  t.after(() => view.destroy());
  const format = () => view.parts.facts.children.find((row) => row.children[0].textContent === 'Format')
    ?.children[1].textContent;

  assert.equal(format(), undefined);
  assert.equal(rememberPlayedStream('playlist:other', { codec: 'MP3', bitrate: 128 }), true);
  assert.equal(format(), undefined);
  state.stream = { codec: 'AAC' };
  bus.emit('media-relay');
  assert.equal(format(), 'AAC');
  assert.equal(rememberPlayedStream(item.id, { codec: 'AAC', bitrate: 64 }), true);
  assert.equal(format(), 'AAC \u00B7 64 kbps');
  const listedFormat = (stream) => detailRows(item, { stream }).find(([label]) => label === 'Format')?.[1];
  assert.equal(listedFormat({ codec: 'MP3', bitrate: 128 }), 'MP3 \u00B7 128 kbps');
  assert.equal(listedFormat({ codec: 'AAC' }), 'AAC \u00B7 64 kbps');
  assert.equal(listedFormat({ codec: 'UNKNOWN', bitrate: 96 }), 'AAC \u00B7 96 kbps');
  assert.equal(listedFormat({ codec: 'N/A' }), 'AAC \u00B7 64 kbps');

  const main = 'https://radio.example/main.m3u8';
  const backup = 'https://radio.example/backup.m3u8';
  state.stream = { kind: 'hls', url: main, codec: 'AAC', bitrate: 192 };
  assert.equal(rememberPlayedStream(item.id, { hls: true, codec: 'AAC+', bitrate: 128 }, main), true);
  assert.equal(format(), 'HLS \u00B7 AAC+ \u00B7 128 kbps');
  state.stream = { ...state.stream, url: backup };
  assert.deepEqual(detailRows(item, { stream: state.stream }).find(([label]) => label === 'Format'), ['Format', 'HLS']);
  assert.equal(rememberPlayedStream(item.id, { hls: true, videoCodec: 'HEVC' }, backup), true);
  assert.equal(format(), 'HLS \u00B7 HEVC');
  assert.equal(listedFormat({ kind: 'audio', codec: 'MP3' }), 'MP3');
  assert.equal(listedFormat({ kind: 'audio' }), undefined);
  clearPlayedStreams();
  assert.equal(format(), 'HLS');
  const tv = { ...item, type: 'tv' };
  assert.deepEqual(detailRows(tv, { stream: state.stream }).find(([label]) => label === 'Format'), ['Format', 'HLS']);
  rememberPlayedStream(tv.id, { hls: true, videoCodec: 'H.264', width: 1920, height: 1080, bitrate: 4200 }, backup);
  assert.equal(format(), ['HLS', '1080p', 'H.264', '4.2 Mbps'].join(' \u00b7 '));
  const videoUrl = 'https://tv.example/clip.mp4';
  rememberPlayedStream(tv.id, { width: 1440, height: 1080 }, videoUrl);
  assert.deepEqual(detailRows(tv, { stream: { kind: 'video', url: videoUrl } }).find(([label]) => label === 'Format'),
    ['Format', '1440x1080']);
  clearPlayedStreams();
  state.stream = null;
  bus.emit('media-relay');
  assert.equal(format(), undefined);
});

test('nothing playing: a calm empty state that points to the Library and the Tuner, with nothing running', async () => {
  const opened = [];
  const h = harness({ openMode: (mode) => opened.push(mode) });
  const { parts } = h.view;
  assert.equal(h.view.root.dataset.state, 'empty');
  assert.equal(parts.empty.hidden, false);
  assert.equal(parts.layout.hidden, true);
  const texts = parts.empty.all().map((node) => node.textContent);
  assert.ok(texts.includes(NOW_PLAYING_TEXT.emptyTitle));
  assert.equal(parts.empty.children[0].tagName, 'H2', 'a heading');
  parts.libraryBtn.click();
  parts.tunerBtn.click();
  assert.deepEqual(opened, ['library', 'tuner']);
  // Nothing animates: no timer, no picture load, and the meter is not laid out.
  h.win.observers[0].fire(0, 0);
  assert.equal(h.timers.size, 0);
  assert.equal(h.loads.length, 0);
  assert.equal(h.signalSubs.size, 0);
  assert.equal(h.view.timerPending, false);
  await settle();
  h.view.destroy();
});

test('the empty state hides Open in Tuner live and keeps Open Library', () => {
  const opened = [];
  const h = harness({ settings: { tabsShown: { tuner: false } }, openMode: (mode) => opened.push(mode) });
  const { libraryBtn, tunerBtn } = h.view.parts;
  assert.equal(tunerBtn.hidden, true);
  assert.equal(libraryBtn.hidden, false);
  tunerBtn.click();
  libraryBtn.click();
  assert.deepEqual(opened, ['library']);

  h.state.settings = { tabsShown: { tuner: true } };
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(tunerBtn.hidden, false);
  tunerBtn.click();
  assert.deepEqual(opened, ['library', 'tuner']);
  h.view.destroy();
});

test('song covers use an isolated relay and restore both station images on changes', async t => {
  const pending = [];
  const logo = '/api/v1/assets/station_logo_000123';
  const cover = '/api/v1/assets/album_cover_000123';
  const item = radio({ thumbnail: logo });
  const h = harness({ item, playing: true, title: 'Miles Davis - So What', extra: {
    fetchSongArtwork(query, { signal }) {
      return new Promise(resolve => pending.push({ query, signal, resolve }));
    },
    async resolveArtwork(target, { signal }) {
      assert.ok(signal);
      assert.notEqual(target, item);
      assert.match(target.thumbnail, /^https:/);
      target.thumbnail = cover;
    },
  } });
  t.after(() => h.view.destroy());
  const announce = title => {
    h.state.nowPlaying = title ? { itemId: item.id, title } : null;
    h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  };
  const pair = url => {
    for (const img of [h.view.parts.artImg, h.view.parts.backdropImg]) assert.equal(img.getAttribute('src'), url);
    assert.equal(item.thumbnail, logo);
  };
  await settle();
  pair(logo);
  announce('Miles Davis - So What');
  assert.equal(pending.length, 1);
  announce('Nina Simone - Sinnerman');
  assert.ok(pending[0].signal.aborted);
  pending[0].resolve('https://a.mzstatic.com/old');
  await settle();
  pair(logo);
  pending[1].resolve('https://a.mzstatic.com/new');
  await settle();
  pair(cover);
  assert.deepEqual(h.loads.map(load => load.source), [logo, cover]);
  announce(null);
  pair(logo);
  announce('Other - Song');
  pending[2].resolve(null);
  await settle();
  pair(logo);
  announce('Other - Next');
  h.state.settings.nowPlayingSongArt = false;
  h.bus.emit('settings-change', h.state.settings);
  assert.ok(pending[3].signal.aborted);
  announce('Other - Disabled');
  assert.equal(pending.length, 4);
  h.state.settings.nowPlayingSongArt = true;
  h.bus.emit('settings-change', h.state.settings);
  h.state.item = radio({ id: 'other', thumbnail: logo });
  h.bus.emit('current-item', h.state.item);
  assert.ok(pending[4].signal.aborted);
  await settle();
  pair(logo);
  h.state.nowPlaying = { itemId: 'other', title: 'Artist - Song' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  h.view.destroy();
  assert.ok(pending[5].signal.aborted);
});

test('switching from a song cover to live TV restores logo sizing without fetching TV song art', async t => {
  const logo = '/api/v1/assets/television_logo_0123';
  const fetchSongArtwork = t.mock.fn(async () => 'https://a.mzstatic.com/song');
  const h = harness({
    item: radio({ thumbnail: logo }), playing: true, title: 'Miles Davis - So What',
    resolveTo: '/api/v1/assets/album_cover_000123', extra: { fetchSongArtwork },
  });
  t.after(() => h.view.destroy());
  await settle();
  assert.ok(!h.view.parts.art.classList.contains('is-logo'));
  h.state.item = radio({ id: 'tv', type: 'tv', thumbnail: logo });
  h.state.nowPlaying = { itemId: 'tv', title: 'News - Headlines' };
  h.bus.emit('current-item', h.state.item);
  await settle();
  assert.ok(h.view.parts.art.classList.contains('is-logo'));
  assert.equal(h.view.parts.artImg.getAttribute('src'), logo);
  assert.equal(h.view.parts.backdropImg.getAttribute('src'), logo);
  assert.equal(fetchSongArtwork.mock.callCount(), 1);
});

test('a pending cover decode cannot overwrite Computer art or start a lookup for podcast audio', async t => {
  const logo = '/api/v1/assets/station_logo_000123';
  const cover = '/api/v1/assets/album_cover_000123';
  const local = makeComputerItem({ id: 'local-track', kind: 'audio', ext: 'flac' });
  const fetchSongArtwork = t.mock.fn(async () => 'https://a.mzstatic.com/song');
  let finishCover;
  let coverSignal;
  const h = harness({
    item: radio({ thumbnail: logo }), playing: true, title: 'Miles Davis - So What',
    resolveTo: cover, extra: { fetchSongArtwork },
    async loadImage(image, source, { signal }) {
      if (source === cover) {
        coverSignal = signal;
        await new Promise(resolve => { finishCover = resolve; });
      }
      image.setAttribute('src', source);
    },
  });
  t.after(() => h.view.destroy());
  await settle();
  assert.ok(finishCover);
  h.state.item = local;
  h.bus.emit('current-item', local);
  assert.ok(coverSignal.aborted);
  finishCover();
  await settle();
  assert.notEqual(h.view.parts.artImg.getAttribute('src'), cover);
  assert.notEqual(h.view.parts.backdropImg.getAttribute('src'), cover);
  for (const item of [
    radio({ source: 'gpodder', type: 'audio', thumbnail: logo }),
    radio({ delivery: 'on-demand', thumbnail: logo }),
  ]) {
    h.state.item = item;
    h.state.nowPlaying = { itemId: item.id, title: 'Artist - Episode' };
    h.bus.emit('current-item', item);
    await settle();
    assert.equal(h.view.parts.artImg.getAttribute('src'), logo);
  }
  assert.equal(fetchSongArtwork.mock.callCount(), 1);
});

test('a late logo waits behind the song cover and a failed replacement leaves it visible', async t => {
  const logo = '/api/v1/assets/late_logo_00012345';
  const cover = '/api/v1/assets/album_cover_000123';
  let finishLogo;
  let fail = false;
  const h = harness({
    item: radio({ thumbnail: logo }), playing: true, title: 'Miles Davis - So What',
    extra: {
      fetchSongArtwork: async () => 'https://a.mzstatic.com/song',
      resolveArtwork: async target => { target.thumbnail = cover; },
    },
    async loadImage(image, source) {
      if (source === logo) await new Promise(resolve => { finishLogo = resolve; });
      if (fail) throw new Error('missing image');
      image.setAttribute('src', source);
    },
  });
  t.after(() => h.view.destroy());
  const { artImg, backdropImg } = h.view.parts;
  await settle();
  assert.equal(artImg.getAttribute('src'), cover);
  finishLogo();
  await settle();
  assert.equal(artImg.getAttribute('src'), cover);
  h.state.settings.nowPlayingSongArt = false;
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(artImg.getAttribute('src'), logo);
  assert.equal(backdropImg.getAttribute('src'), logo);
  fail = true;
  h.state.settings.nowPlayingSongArt = true;
  h.bus.emit('settings-change', h.state.settings);
  await settle();
  assert.equal(artImg.getAttribute('src'), logo);
  assert.equal(backdropImg.getAttribute('src'), logo);
});

test('song art Beside info mode retains station art in the main cover and cross-fades cleanly in Main cover mode', async t => {
  const logo = '/api/v1/assets/station_logo_000123';
  const cover = '/api/v1/assets/album_cover_000123';
  const cover2 = '/api/v1/assets/album_cover_000456';
  let resolvedCover = cover;
  const h = harness({
    item: radio({ thumbnail: logo }),
    playing: true,
    title: 'Miles Davis - So What',
    settings: { nowPlayingSongArt: true, nowPlayingSongArtPlacement: 'side' },
    extra: {
      fetchSongArtwork: async () => 'https://a.mzstatic.com/song',
      resolveArtwork: async target => { target.thumbnail = resolvedCover; },
    },
  });
  t.after(() => h.view.destroy());
  const { infoHead, artImg, artFade, backdropImg, songArtBox, songArtImg, options } = h.view.parts;
  await settle();
  // Main cover and backdrop retain the station image while Song Art anchors in the station header row.
  assert.equal(artImg.getAttribute('src'), logo);
  assert.equal(backdropImg.getAttribute('src'), logo);
  assert.equal(infoHead.children.includes(songArtBox), true);
  assert.equal(infoHead.classList.contains('has-song-art-slot'), true);
  assert.equal(songArtBox.hidden, false);
  assert.equal(songArtImg.getAttribute('src'), cover);
  assert.equal(options.songArtPlacementGroup.hidden, false);

  // Switching to Main cover moves the already-loaded song art to the main hero with a smooth cross-fade.
  const mainChip = options.songArtPlacementChips.find(([id]) => id === 'main')[1];
  mainChip.click();
  assert.equal(h.state.settings.nowPlayingSongArtPlacement, 'main');
  assert.equal(infoHead.classList.contains('has-song-art-slot'), false);
  assert.equal(songArtBox.hidden, true);
  assert.equal(artImg.getAttribute('src'), cover);
  assert.equal(backdropImg.getAttribute('src'), cover);

  // Announcing a second song cross-fades from the previous cover.
  resolvedCover = cover2;
  h.state.nowPlaying = { itemId: h.state.item.id, title: 'Nina Simone - Sinnerman' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  await settle();
  assert.equal(artImg.getAttribute('src'), cover2);
  assert.equal(artFade.hidden, false);
  assert.equal(artFade.classList.contains('is-fading'), true);
  assert.equal(artFade.getAttribute('src'), cover);
  artFade.dispatchEvent(new Event('animationend'));
  assert.equal(artFade.hidden, true);

  // Turning song cover art off hides the placement chips and restores station artwork.
  options.songArtSwitch.checked = false;
  options.songArtSwitch.dispatchEvent(new Event('change'));
  assert.equal(options.songArtPlacementGroup.hidden, true);
  assert.equal(artImg.getAttribute('src'), logo);
  assert.equal(songArtBox.hidden, true);
});

test('a playing station: large picture, name, category, song with star and Copy, details and the large meter', async () => {
  const item = radio();
  const groups = { groupOf: () => 'g1', nameOf: () => 'Evening' };
  const writes = [];
  const h = harness({
    item, playing: true, title: 'Miles Davis - So What', favorite: true, groups,
    custom: 'station-image:abc:1', clipboard: { writeText: async (text) => { writes.push(text); } },
  });
  const { parts } = h.view;
  assert.equal(h.view.root.dataset.state, 'playing');
  assert.equal(parts.empty.hidden, true);
  assert.equal(parts.title.tagName, 'H2');
  assert.equal(parts.title.textContent, 'Jazz FM');
  assert.equal(parts.kind.textContent, 'Radio station');
  assert.equal(parts.listBtn.textContent, 'Categories: Evening');
  assert.equal(parts.category.textContent, '');
  assert.equal(parts.category.hidden, true);
  assert.equal(parts.fav.getAttribute('aria-pressed'), 'true');
  assert.equal(parts.fav.getAttribute('aria-label'), NOW_PLAYING_TEXT.removeFavorite);
  assert.equal(parts.artInitials.textContent, 'JF');
  assert.ok(parts.art.classList.contains('is-logo'));
  // The user's own picture first, at the player bar's priority; the backdrop
  // gets the same picture once it has loaded.
  await settle();
  assert.equal(h.loads[0].source, 'station-image:abc:1');
  assert.equal(h.loads[0].options.priority, 20);
  assert.ok(parts.artImg.classList.contains('loaded'));
  assert.equal(parts.backdropImg.getAttribute('src'), 'blob:station-picture');
  assert.equal(parts.backdrop.hidden, false);
  assert.ok(h.view.root.classList.contains('has-picture'));
  // The song, its star (a real song) and Copy.
  assert.equal(parts.songText.textContent, 'Miles Davis - So What');
  assert.equal(parts.copyBtn.textContent, 'Copy song');
  assert.equal(parts.copyBtn.title, 'Copy playing song title to clipboard');
  assert.equal(parts.songStarBtn.getAttribute('aria-label'), 'Star song');
  assert.equal(parts.songStarBtn.title, 'Save this song to your Song log');
  assert.equal(parts.songStarBtn.hidden, false);
  assert.equal(parts.copyBtn.hidden, false);
  parts.songStarBtn.click();
  assert.equal(h.starred.songs.length, 1);
  assert.equal(h.starred.songs[0].station, 'Jazz FM');
  assert.equal(parts.songStarBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(parts.songStarBtn.getAttribute('aria-label'), 'Song starred');
  assert.equal(parts.songStarBtn.title, 'Remove this song from your Song log');
  assert.equal(parts.fav.getAttribute('aria-pressed'), 'true');
  parts.copyBtn.click();
  await settle();
  assert.deepEqual(writes, ['Miles Davis - So What']);
  assert.equal(parts.copyBtn.textContent, 'Copied song');
  assert.equal(parts.copyStatus.textContent, COPIED_SONG_LABEL);
  const copyTimer = [...h.timers].find((timer) => timer.ms === 1500);
  copyTimer.fn();
  h.timers.delete(copyTimer);
  assert.equal(parts.copyBtn.textContent, COPY_SONG_LABEL);
  assert.equal(parts.copyStatus.textContent, '');
  // The details.
  const facts = parts.facts.children.map((row) => row.children.map((cell) => cell.textContent));
  assert.deepEqual(facts.map(([label]) => label), ['Source', 'Type', 'Format', 'Country', 'Language', 'Playing for']);
  assert.equal(parts.facts.children[0].children[0].tagName, 'DT');
  // The meter: decorative, on the shared signal at the bar meter's rate, once laid out.
  assert.equal(parts.canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(parts.meterBox.hasAttribute('aria-hidden'), false, 'the Muted label is accessible');
  assert.equal(h.signalSubs.size, 0, 'not laid out yet');
  h.win.observers[0].fire(800, 200);
  assert.equal(h.signalSubs.size, 1);
  assert.equal(h.signal.opts.fps, 15);
  assert.equal(parts.canvas.height, 200);
  h.view.destroy();
});

test('Computer covers stay visible across tracks until a different cover is decoded', async (t) => {
  const track = (id, file) => makeComputerItem({ id, kind: 'audio', title: id, folder: 'music', art: { file } });
  const pending = [];
  const h = harness({
    item: track('one', 'Album/cover.jpg'),
    loadImage(_img, source, { signal, keepObjectUrl }) {
      return new Promise((resolve) => {
        pending.push({ source, signal, finish(url) { keepObjectUrl(url); resolve(); } });
      });
    },
  });
  t.after(() => h.view.destroy());
  const { artImg, backdropImg } = h.view.parts;
  const switchTo = (item) => { h.state.item = item; h.bus.emit('current-item', item); };
  const displayed = () => [artImg, backdropImg].map((img) => img.getAttribute('src'));
  pending[0].finish('blob:album');
  await settle();
  switchTo(track('two', 'Album/cover.jpg'));
  assert.equal(pending.length, 1);
  assert.deepEqual(displayed(), ['blob:album', 'blob:album']);
  switchTo(track('three', 'Other/cover.jpg'));
  assert.deepEqual(displayed(), ['blob:album', 'blob:album']);
  switchTo(track('four', 'Last/cover.jpg'));
  assert.equal(pending[1].signal.aborted, true);
  pending[1].finish('blob:stale');
  await settle();
  assert.deepEqual(displayed(), ['blob:album', 'blob:album']);
  pending[2].finish('blob:last');
  await settle();
  assert.deepEqual(displayed(), ['blob:last', 'blob:last']);
});

test('Computer files show file details and share one retained large cover with the backdrop', async (t) => {
  const audio = makeComputerItem({
    id: 'local-audio', kind: 'audio', title: 'Local track', artist: 'Artist', album: 'Album',
    duration: 137, acodec: 'flac', lossless: true, bits: 24, sample_rate: 96000, channels: 2, has_cover: true, bitrate: 800000,
  });
  const video = makeComputerItem({ id: 'local-video', kind: 'video', title: 'Local clip', duration: 62,
    ext: 'mp4', width: 1920, height: 800, vcodec: 'h264', acodec: 'aac', bitrate: 1975000, channels: 6 });
  const loads = [];
  const bestStream = t.mock.fn();
  const converted = new Set([audio.id]);
  const h = harness({
    item: audio, playing: true, title: 'Stale station song', bestStream,
    isComputerPlaybackConverted: (id) => converted.has(id),
    async loadImage(img, source, options) {
      const url = 'blob:' + loads.length;
      img.setAttribute('src', url);
      assert.equal(options.keepObjectUrl(url), true);
      loads.push({ source, url });
      return img;
    },
  });
  t.after(() => h.view.destroy());
  const { parts } = h.view;
  const revoked = [];
  t.mock.method(URL, 'revokeObjectURL', (url) => {
    assert.notEqual(parts.artImg.getAttribute('src'), url);
    assert.notEqual(parts.backdropImg.getAttribute('src'), url);
    revoked.push(url);
  });
  const facts = () => parts.facts.children.map(({ children }) => children.map(({ textContent }) => textContent));
  await settle();
  assert.equal(parts.title.textContent, 'Local track');
  assert.equal(parts.kind.textContent, 'Music');
  assert.equal(parts.part.textContent, 'Artist \u00b7 Album');
  assert.equal(parts.detailsHeading.textContent, 'File details');
  assert.equal(parts.convertedCopy.hidden, true);
  assert.deepEqual(facts(), [['Format', 'FLAC 24/96'], ['Bitrate', '800 kbps'], ['Length', '2:17'], ['Source', 'Computer']]);
  assert.equal(parts.song.hidden, true);
  assert.equal(parts.empty.hidden, true, 'the Library and Tuner buttons are in the hidden empty state');
  assert.equal(parts.bestHost.children.length, 0);
  assert.equal(bestStream.mock.callCount(), 0);
  assert.equal(h.resolves.length, 0);
  assert.equal(h.view.timerPending, false);
  assert.deepEqual(loads, [{ source: '/api/v1/computer/art/local-audio?size=large', url: 'blob:0' }]);
  assert.equal(parts.artImg.getAttribute('src'), 'blob:0');
  assert.equal(parts.backdropImg.getAttribute('src'), 'blob:0');
  assert.deepEqual(revoked, []);

  h.deps.saveSettings({ showTechnicalDetails: true });
  assert.equal(parts.convertedCopy.hidden, false);
  assert.equal(parts.convertedCopy.className, 'np-convert-badge');
  assert.equal(parts.convertedCopy.textContent.includes('Playing a converted copy'), false);
  assert.equal(parts.convertFrom.textContent, 'FLAC');
  assert.equal(parts.convertTo.textContent, 'FLAC');
  assert.equal(parts.convertArrows.getAttribute('aria-hidden'), 'true');
  assert.deepEqual(parts.convertArrows.children.map((span) => span.textContent), ['\u203a', '\u203a', '\u203a']);
  assert.equal(parts.convertedCopy.classList.contains('is-paused'), false);
  assert.equal(parts.convertedCopy.title, 'Live FFmpeg decoding: FLAC to FLAC (original file untouched)');
  assert.equal(parts.convertedCopy.getAttribute('title'), parts.convertedCopy.title);
  assert.equal(parts.convertedCopy.getAttribute('aria-label'), 'Live decoding: FLAC to FLAC (original file untouched)');
  assert.deepEqual(facts()[0], ['Format', 'FLAC \u00b7 24-bit \u00b7 96 kHz \u00b7 Stereo']);

  h.state.playing = false;
  h.bus.emit('playing-change', false);
  assert.equal(parts.convertedCopy.classList.contains('is-paused'), true);
  h.state.playing = true;
  h.bus.emit('playing-change', true);
  assert.equal(parts.convertedCopy.classList.contains('is-paused'), false);

  const dtsVideo = makeComputerItem({
    id: 'local-dts', kind: 'video', title: 'DTS Film', duration: 90,
    ext: 'mkv', width: 1920, height: 1080, vcodec: 'h264', acodec: 'dts', channels: 6, has_cover: false,
  });
  converted.add(dtsVideo.id);
  h.state.item = dtsVideo;
  h.bus.emit('current-item', dtsVideo);
  await settle();
  assert.equal(parts.convertedCopy.hidden, false);
  assert.equal(parts.convertFrom.textContent, 'DTS');
  assert.equal(parts.convertTo.textContent, 'AAC');
  assert.equal(parts.convertedCopy.getAttribute('aria-label'), 'Live decoding: DTS to AAC (original file untouched)');
  converted.delete(dtsVideo.id);

  h.state.item = video;
  h.bus.emit('current-item', video);
  await settle();
  assert.deepEqual(revoked, ['blob:0']);
  assert.equal(parts.kind.textContent, 'Video');
  assert.equal(parts.part.hidden, true);
  assert.equal(parts.convertedCopy.hidden, true);
  converted.add(video.id);
  h.bus.emit('computer-converted-change');
  assert.equal(parts.convertedCopy.hidden, false);
  assert.equal(parts.convertFrom.textContent, 'MP4');
  assert.equal(parts.convertTo.textContent, 'H.264/AAC');
  converted.delete(video.id);
  h.bus.emit('computer-converted-change');
  assert.equal(parts.convertedCopy.hidden, true);
  converted.add(video.id);
  h.bus.emit('computer-converted-change');
  assert.equal(parts.convertedCopy.hidden, false);
  h.deps.saveSettings({ showTechnicalDetails: false });
  assert.equal(parts.convertedCopy.hidden, true);
  assert.deepEqual(facts(), [['Format', '1080p \u00b7 H.264 \u00b7 AAC \u00b7 5.1'], ['Length', '1:02'], ['Source', 'Computer']]);
  assert.equal(loads[1].source, '/api/v1/computer/art/local-video?size=large');
  assert.equal(parts.artImg.getAttribute('src'), 'blob:1');
  assert.equal(parts.backdropImg.getAttribute('src'), 'blob:1');
  const noArt = makeComputerItem({ id: 'no-art', kind: 'audio', title: 'Bare track' });
  h.state.item = noArt;
  h.bus.emit('current-item', noArt);
  await settle();
  assert.equal(parts.title.textContent, 'Bare track');
  assert.equal(parts.artImg.getAttribute('src'), null);
  assert.equal(parts.backdropImg.getAttribute('src'), null);
  assert.equal(loads.length, 2);
  assert.deepEqual(revoked, ['blob:0', 'blob:1']);

  const badEpisode = makeComputerItem({
    id: 'bad-episode', kind: 'video', rel: 'Test.Show.S01E02.Pilot.mkv', title: 'Test Show',
    season: 1, episode: 2, episode_title: 'Pilot', has_cover: true, error: 'This file could not be read.',
  });
  h.state.item = badEpisode;
  h.bus.emit('current-item', badEpisode);
  await settle();
  assert.equal(parts.title.textContent, 'Test Show \u00b7 S01E02');
  assert.equal(parts.part.hidden, false);
  assert.equal(parts.part.textContent, 'Pilot');
  assert.equal(parts.artInitials.hidden, false);
  assert.equal(parts.artImg.getAttribute('src'), null);
  assert.equal(parts.backdropImg.getAttribute('src'), null);
  assert.equal(loads.length, 2);
});

test('a picture of the user\'s that will not load falls back to the item\'s own artwork; none at all leaves the initials tile', async () => {
  const relayUrl = '/api/v1/assets/abcdefghijklmnop1234';
  const h = harness({ item: radio(), playing: true, custom: 'station-image:abc:1', customFails: true, resolveTo: relayUrl });
  await settle();
  await settle();
  assert.deepEqual(h.loads.map((load) => load.source), ['station-image:abc:1', relayUrl]);
  assert.equal(h.resolves.length, 1);
  assert.equal(h.resolves[0].signal, undefined, 'the shared lookup is never cancelled by this tab');
  assert.equal(h.view.parts.backdropImg.getAttribute('src'), relayUrl);
  h.view.destroy();

  const bare = harness({ item: radio(), playing: true });
  await settle();
  assert.equal(bare.loads.length, 0);
  assert.equal(bare.view.parts.artImg.classList.contains('loaded'), false);
  assert.equal(bare.view.parts.backdrop.hidden, true, 'the plain app background');
  assert.equal(bare.view.root.classList.contains('has-picture'), false);
  assert.equal(bare.view.parts.artInitials.hidden, false);
  bare.view.destroy();
});

test('the star follows the player bar rules: what is announced must look like a song', async () => {
  const h = harness({ item: radio(), playing: true, title: 'Jazz FM' });
  assert.equal(h.view.parts.songText.textContent, 'Jazz FM', 'the line is shown as announced');
  assert.equal(h.view.parts.songStarBtn.hidden, true, 'the station\'s own name is not a song');
  h.state.nowPlaying = { itemId: h.state.item.id, title: '- - -' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  assert.equal(h.view.parts.songStarBtn.hidden, true, 'no letters or digits');
  h.state.nowPlaying = { itemId: h.state.item.id, title: 'Nina Simone - Sinnerman' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  assert.equal(h.view.parts.songStarBtn.hidden, false);
  // A renamed favorite: its original station name is not a song either.
  const names = new Map([[RADIO.id, 'My Jazz']]);
  const renamed = harness({ item: radio(), playing: true, title: 'Jazz FM', favorite: true, names });
  assert.equal(renamed.view.parts.title.textContent, 'My Jazz');
  assert.equal(renamed.view.parts.original, undefined);
  assert.equal(renamed.view.parts.songStarBtn.hidden, true);
  h.view.destroy();
  renamed.view.destroy();
});

test('no title announced: said plainly, no star or Copy; a copy that fails says so', async () => {
  const h = harness({ item: radio(), playing: true, clipboard: { writeText: async () => { throw new Error('denied'); } } });
  const { parts } = h.view;
  assert.equal(parts.song.hidden, false);
  assert.equal(parts.songText.textContent, NOW_PLAYING_TEXT.noSong);
  assert.ok(parts.songText.classList.contains('is-none'));
  assert.equal(parts.songStarBtn.hidden, true);
  assert.equal(parts.copyBtn.hidden, true);
  h.state.nowPlaying = { itemId: h.state.item.id, title: 'A - B' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  parts.copyBtn.click();
  await settle();
  assert.equal(parts.copyStatus.textContent, COPY_FAILED);
  h.view.destroy();
  // TV: no song part at all, the details and the tile only.
  const tv = harness({ item: { id: 'iptv-org:x', title: 'News 24', source: 'iptv-org', type: 'tv', delivery: 'live' }, playing: true });
  assert.equal(tv.view.parts.song.hidden, true);
  assert.equal(tv.view.parts.kind.textContent, 'TV channel');
  tv.view.destroy();
});

test('a new song is announced once to screen readers, never on opening the tab', () => {
  const h = harness({ item: radio(), playing: true, title: 'First - Song' });
  const { announcer } = h.view.parts;
  assert.equal(announcer.getAttribute('aria-live'), 'polite');
  assert.equal(announcer.textContent, '', 'the song already playing is not read out on opening');
  h.state.nowPlaying = { itemId: h.state.item.id, title: 'Second - Song' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  assert.equal(announcer.textContent, 'Now playing: Second - Song');
  announcer.textContent = '';
  h.bus.emit('playing-change', true); // other events re-render: no second announcement
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  assert.equal(announcer.textContent, '');
  h.state.nowPlaying = null; // the title goes away and comes back
  h.bus.emit(NOW_PLAYING_EVENT, null);
  h.state.nowPlaying = { itemId: h.state.item.id, title: 'Second - Song' };
  h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  assert.equal(announcer.textContent, '', 'the same title is said once');
  // The visible line is not itself a live region.
  assert.equal(h.view.parts.songText.getAttribute('aria-live'), null);
  h.view.destroy();
});

test('what the star treats as not a song is shown but never announced', () => {
  const names = new Map([[RADIO.id, 'My Jazz']]);
  const h = harness({ item: radio(), playing: true, title: 'First - Song', favorite: true, names });
  const { announcer, songText } = h.view.parts;
  const send = (title) => {
    announcer.textContent = '';
    h.state.nowPlaying = { itemId: RADIO.id, title };
    h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
  };
  for (const title of ['Jazz FM', 'JAZZ-FM!', 'My Jazz', '*** - ***', '...']) {
    send(title);
    assert.equal(songText.textContent, title, `"${title}" is still shown`);
    assert.equal(announcer.textContent, '', `"${title}" is not read out`);
  }
  send('Second - Song');
  assert.equal(announcer.textContent, 'Now playing: Second - Song');
  h.view.destroy();
  // The pure rule, the same as the star's.
  const shown = { id: RADIO.id, title: 'My Jazz', originalTitle: 'Jazz FM', __favoriteName: true };
  assert.equal(announceable('Jazz FM', shown), false, 'the original name of a renamed favorite');
  assert.equal(announceable('my jazz', shown), false, 'the name shown');
  assert.equal(announceable('!!!', shown), false, 'no letter or digit');
  assert.equal(announceable('Miles Davis - So What', shown), true);
  assert.equal(announceable('Jazz FM', { id: 'x', title: 'Other FM' }), true, 'not renamed: only its own name is blocked');
  assert.equal(announceable('', shown), false);
  assert.equal(announceable('A - B', null), false);
});

test('local favorite clicks check membership inside the Computer star queue', () => {
  const item = makeComputerItem({ id: 'queued', kind: 'audio', title: 'Queued' });
  const pending = [];
  const h = harness({ item, extra: { withComputerStars: change => pending.push(change) } });
  const { fav } = h.view.parts;
  fav.click();
  fav.click();
  assert.equal(pending.length, 2);
  assert.equal(h.state.favorites.has(item.id), false);
  pending.shift()();
  assert.equal(h.state.favorites.has(item.id), true);
  pending.shift()();
  assert.equal(h.state.favorites.has(item.id), false);
  h.view.destroy();
});

test('the favorite star and the category follow changes made anywhere', () => {
  let group = '';
  const groups = { groupOf: () => group, nameOf: (id) => (id === 'g2' ? 'Late' : '') };
  const h = harness({ item: radio(), playing: true, groups });
  const { fav, category } = h.view.parts;
  assert.equal(fav.getAttribute('aria-pressed'), 'false');
  assert.equal(fav.title, NOW_PLAYING_TEXT.addFavorite);
  fav.click();
  assert.equal(h.state.favorites.has(RADIO.id), true);
  assert.equal(fav.getAttribute('aria-pressed'), 'true');
  assert.equal(category.hidden, true);
  group = 'g2';
  h.bus.emit(FAVORITE_GROUPS_EVENT, {});
  assert.equal(h.view.parts.listBtn.textContent, 'Categories: Late');
  assert.equal(category.hidden, true);
  h.state.favorites.delete(RADIO.id); // removed in the Library
  h.bus.emit('favorites-change');
  assert.equal(fav.getAttribute('aria-pressed'), 'false');
  assert.equal(category.hidden, true);
  h.view.destroy();
});

test('the playing time moves on once a minute, only while the media advances and the window is shown', () => {
  const h = harness({ item: radio(), playing: true });
  const ticks = () => [...h.timers].filter((timer) => timer.ms > 1500);
  assert.equal(ticks().length, 1);
  assert.equal(ticks()[0].ms, 60_050);
  const playingFor = () => h.view.parts.facts.children.at(-1).children[1].textContent;
  assert.equal(playingFor(), 'Under a minute');
  h.now = 60_100;
  const first = ticks()[0];
  h.timers.delete(first);
  first.fn();
  assert.equal(playingFor(), '1 min');
  assert.equal(ticks().length, 1, 'the next minute is waited for');
  // Hidden window: no timer; shown again: the line is right at once.
  h.setVisible(false);
  assert.equal(ticks().length, 0);
  h.now = 200_000;
  h.setVisible(true);
  assert.equal(playingFor(), '3 min');
  assert.equal(ticks().length, 1);
  // Buffering: still playing for the controls, but the clock and the timer stop.
  h.clock.advancingChanged(false, h.state.item);
  h.bus.emit(MEDIA_ADVANCING_EVENT, false);
  assert.equal(ticks().length, 0, 'no timer while buffering');
  h.now = 500_000;
  h.bus.emit('playing-change', true);
  assert.equal(playingFor(), '3 min', 'buffering adds nothing');
  assert.equal(ticks().length, 0);
  h.clock.advancingChanged(true, h.state.item);
  h.bus.emit(MEDIA_ADVANCING_EVENT, true);
  assert.equal(ticks().length, 1, 'sound again: the timer is back');
  assert.equal(ticks()[0].ms, msToNextMinute(200_000) + 50);
  // Paused: the line says so and nothing waits.
  h.state.playing = false;
  h.clock.advancingChanged(false, h.state.item);
  h.bus.emit(MEDIA_ADVANCING_EVENT, false);
  h.bus.emit('playing-change', false);
  assert.equal(playingFor(), '3 min (paused)');
  assert.equal(ticks().length, 0);
  // Stopped: back to the empty state, nothing running.
  h.state.item = null;
  h.clock.itemChanged(null);
  h.bus.emit('current-item', null);
  assert.equal(h.view.parts.empty.hidden, false);
  assert.equal(h.timers.size, 0);
  h.view.destroy();
});

test('the "Better stream" line is the Library\'s own, made once per item and again only when the setting changes', async () => {
  const made = [];
  const bestStream = (item, options) => {
    const line = { item, options, destroyed: false, node: new FakeEl('div') };
    line.destroy = () => { line.destroyed = true; };
    made.push(line);
    return line;
  };
  const h = harness({ item: radio(), playing: true, bestStream, settings: { bestStreamMode: 'listed' } });
  assert.equal(made.length, 1);
  assert.deepEqual(h.view.parts.bestHost.children, [made[0].node], 'under the stream details');
  // Its "Use the station's own stream" button removes itself: focus goes to the favorite star.
  assert.equal(made[0].options.focusAfterUse(), h.view.parts.fav);
  h.bus.emit('playing-change', true);
  h.bus.emit('media-relay', { available: true });
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(made.length, 1, 'other events keep the same line');
  h.state.settings = { bestStreamMode: 'auto' };
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(made.length, 2, 'Auto turned on: made again');
  assert.equal(made[0].destroyed, true);
  h.state.item = radio({ id: 'radio-browser:other', title: 'Other' });
  h.bus.emit('current-item', h.state.item);
  assert.equal(made.length, 3);
  assert.equal(made[1].destroyed, true);
  assert.equal(made[2].item.id, 'radio-browser:other');
  h.view.destroy();
  assert.equal(made[2].destroyed, true, 'its listeners go with the tab');
  // The real line (modes/library/other-streams.js) is what the tab uses.
  const source = await readNowPlayingSource();
  assert.match(source, /import \{ createBestStreamStatus \} from '\.\/library\/other-streams\.js';/);
  assert.match(source, /bestStream: \(item, options\) => createBestStreamStatus\(item, options\),/);
});

test('station pictures that change reload the picture only when it is a different one', async () => {
  const h = harness({ item: radio(), playing: true, custom: 'station-image:abc:1' });
  await settle();
  assert.equal(h.loads.length, 1);
  for (const fn of [...h.pictureListeners]) fn();
  await settle();
  assert.equal(h.loads.length, 1, 'the same picture: nothing reloads');
  h.state.custom = 'station-image:abc:2';
  for (const fn of [...h.pictureListeners]) fn();
  await settle();
  assert.equal(h.loads.length, 2);
  assert.equal(h.loads[1].source, 'station-image:abc:2');
  // Events that do not change the item never reload it.
  h.bus.emit('playing-change', true);
  h.bus.emit('media-relay', { available: true });
  await settle();
  assert.equal(h.loads.length, 2);
  h.view.destroy();
});

test('artwork that arrives late for the same item replaces the initials, and is loaded once', async () => {
  // The first lookup finds nothing (an audiobook before its stream resolves).
  const item = { id: 'librivox:book-1', title: 'A Book', source: 'librivox', type: 'audio', delivery: 'on-demand', thumbnail: '' };
  const h = harness({ item, playing: true });
  await settle();
  assert.equal(h.resolves.length, 1);
  assert.equal(h.loads.length, 0);
  assert.equal(h.view.root.classList.contains('has-picture'), false, 'the initials tile');
  // The same item gains its artwork; the player sends it again.
  item.thumbnail = '/api/v1/assets/late_artwork_0001';
  h.bus.emit('current-item', item);
  await settle();
  assert.deepEqual(h.loads.map((load) => load.source), ['/api/v1/assets/late_artwork_0001']);
  assert.equal(h.view.parts.artImg.getAttribute('src'), '/api/v1/assets/late_artwork_0001');
  assert.equal(h.view.root.classList.contains('has-picture'), true);
  h.bus.emit('current-item', item);
  h.bus.emit('playing-change', true);
  await settle();
  assert.equal(h.loads.length, 1, 'the same picture is not loaded again');
  h.view.destroy();
  // The lookup itself fills it in during the first load: keyed as loaded, so
  // the player sending the item again does not load it a second time.
  const filled = { ...item, id: 'librivox:book-2', thumbnail: '' };
  const g = harness({ item: filled, playing: true, resolveTo: '/api/v1/assets/late_artwork_0002' });
  await settle();
  assert.deepEqual(g.loads.map((load) => load.source), ['/api/v1/assets/late_artwork_0002']);
  g.bus.emit('current-item', filled);
  await settle();
  assert.equal(g.loads.length, 1);
  assert.equal(g.resolves.length, 1);
  g.view.destroy();
});

test('leaving the tab leaves nothing behind: no listener, timer, picture load or meter subscription', async () => {
  const h = harness({
    item: radio(), playing: true, title: 'A - B', custom: 'station-image:abc:1',
    clipboard: { writeText: async () => {} },
  });
  h.win.observers[0].fire(800, 200);
  h.view.parts.copyBtn.click();
  await settle();
  assert.ok(h.bus.count() > 0);
  assert.ok(h.signalSubs.size === 1);
  assert.ok(h.timers.size >= 1);
  assert.ok(h.docListenerCount() >= 1);
  assert.ok(h.starred.listeners.size >= 1);
  assert.ok(h.view.root.listenerTotal() > 0);
  // A picture load still on its way when the tab closes is stopped.
  let aborted = null;
  const slow = harness({
    item: radio(),
    playing: true,
    custom: 'station-image:slow:1',
    loadImage: (img, source, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => { aborted = source; reject(new DOMException('gone', 'AbortError')); });
    }),
  });
  assert.equal(slow.view.pictureLoading, true);
  slow.view.destroy();
  assert.equal(aborted, 'station-image:slow:1');
  assert.equal(slow.bus.count(), 0);

  h.view.destroy();
  assert.equal(h.view.destroyed, true);
  assert.equal(h.bus.count(), 0, `still subscribed: ${h.bus.events().join(', ')}`);
  assert.equal(h.signalSubs.size, 0, 'the meter is off the shared signal');
  assert.equal(h.timers.size, 0, 'no timer left');
  assert.equal(h.view.timerPending, false);
  assert.equal(h.docListenerCount(), 0);
  assert.equal(h.pictureListeners.size, 0);
  assert.equal(h.starred.listeners.size, 0);
  assert.equal(h.motion.listeners.size, 0, 'no reduced-motion listener');
  assert.ok(h.win.observers.every((observer) => observer.disconnected), 'the resize observer is gone');
  assert.equal(h.view.root.listenerTotal(), 0, 'no element listener');
  assert.equal(h.view.root.removed, true);
  h.view.destroy(); // twice is harmless
});

test('the large meter draws from the shared signal only while the window is shown, and never touches Web Audio', () => {
  const clock = createClockHarness();
  const analyser = fakeAnalyser({ level: 200 });
  let signal = null;
  const h = harness({
    item: radio(),
    playing: true,
    makeSignal: (doc) => {
      signal = createAudioSignal({
        source: {
          isPlaying: () => true,
          isAudible: () => true,
          getVolume: () => 1,
          getAnalyser: () => analyser,
          release() {},
          getSourceKey: () => 'k',
        },
        doc,
        ...clock.io,
      });
      return signal;
    },
  });
  h.win.observers[0].fire(800, 200);
  assert.equal(signal.subscriberCount, 1);
  clock.run(1000);
  const ctx = h.view.parts.canvas.ctx;
  assert.ok(ctx.draws > 1, `drawn while shown (${ctx.draws})`);
  assert.ok(h.view.meter.lit.some((count) => count > 0), 'the bars move with the sound');
  h.setVisible(false);
  clock.run(100);
  const draws = ctx.draws;
  const requests = clock.counts.frameRequests;
  clock.run(5000);
  assert.equal(ctx.draws, draws, 'nothing drawn while hidden');
  assert.equal(clock.counts.frameRequests, requests, 'no frame asked for while hidden');
  assert.equal(clock.pending(), 0, 'nothing scheduled');
  h.setVisible(true);
  clock.run(1000);
  assert.ok(ctx.draws > draws, 'drawn again once shown');
  h.view.destroy();
  assert.equal(signal.subscriberCount, 0);
  clock.run(1000);
  assert.equal(clock.pending(), 0, 'the signal stops with its last listener');
});

test('playing while silent holds one red LED per bar and shows Muted until pause or unmute', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { canvas, mutedLabel } = h.view.parts;
  const { meter } = h.view;
  h.win.observers[0].fire(800, 200);
  assert.equal(mutedLabel.getAttribute('role'), 'status');
  assert.equal(mutedLabel.getAttribute('aria-live'), 'polite');
  assert.equal(mutedLabel.getAttribute('aria-atomic'), 'true');
  assert.equal(mutedLabel.hidden, false, 'the live region is present before its text changes');
  assert.equal(mutedLabel.textContent, '');
  assert.equal(h.signalSubs.size, 1);

  const announcements = [];
  let text = '';
  Object.defineProperty(mutedLabel, 'textContent', {
    get: () => text,
    set(value) { text = value; announcements.push(value); },
  });
  const silent = (value) => {
    h.state.silent = value;
    h.bus.emit(PLAYER_SILENT_CHANGE, value);
  };
  const advancing = (value) => {
    h.state.advancing = value;
    h.bus.emit(MEDIA_ADVANCING_EVENT, value);
  };
  silent(true);
  assert.equal(mutedLabel.textContent, 'Muted');
  assert.equal(canvas.ctx.litColor, '#f04848');
  assert.ok(meter.lit.every((count) => count === 1));
  assert.equal(h.signalSubs.size, 0, 'no audio frames while muted');
  const draws = meter.stats.draws;
  h.bus.emit('playing-change', true);
  assert.equal(meter.stats.draws, draws, 'the mute display is steady');

  h.setVisible(false);
  h.win.observers[0].fire(820, 200);
  silent(false);
  silent(true);
  assert.equal(meter.stats.draws, draws, 'no mute drawing while hidden');
  h.setVisible(true);
  assert.equal(meter.stats.draws, draws + 1, 'draws at the new size on return');
  assert.equal(canvas.ctx.litColor, '#f04848');

  advancing(false);
  assert.equal(mutedLabel.textContent, '');
  assert.equal(canvas.ctx.litColor, '');
  assert.ok(meter.lit.every((count) => count === 0));
  h.state.item = radio({ id: 'radio-browser:replacement' });
  h.bus.emit('current-item', h.state.item);
  assert.equal(h.state.playing, true, 'play controls can still report playing while the new station loads');
  assert.equal(mutedLabel.textContent, '');
  advancing(true);
  assert.equal(mutedLabel.textContent, 'Muted');
  silent(false);
  assert.equal(mutedLabel.textContent, '');
  assert.equal(h.signalSubs.size, 1, 'live meter resumes');
  assert.deepEqual(announcements, ['Muted', '', 'Muted', ''], 'only actual status changes update the live region');
});

test('Now Playing meter shows Loudness indicator when engaged and unmuted, and Mute always overrides it', (t) => {
  const h = harness({ item: radio(), playing: true, settings: { loudnessEnabled: false } });
  t.after(() => h.view.destroy());
  const { meterBox, loudnessTopBar, loudnessBottomBar, mutedLabel, loudnessLabel } = h.view.parts;
  h.win.observers[0].fire(800, 200);

  // Live region attributes match mutedLabel; decorative rails are aria-hidden.
  assert.equal(loudnessLabel.getAttribute('role'), 'status');
  assert.equal(loudnessLabel.getAttribute('aria-live'), 'polite');
  assert.equal(loudnessLabel.getAttribute('aria-atomic'), 'true');
  assert.equal(loudnessLabel.hidden, false, 'the live region is present before its text changes');
  assert.equal(loudnessTopBar.getAttribute('aria-hidden'), 'true');
  assert.equal(loudnessBottomBar.getAttribute('aria-hidden'), 'true');

  // 1. Loudness OFF and unmuted: neither Mute nor Loudness indicator is shown.
  assert.equal(mutedLabel.textContent, '');
  assert.equal(loudnessLabel.textContent, '');
  assert.equal(meterBox.classList.contains('is-loudness'), false);

  // 2. Loudness ON and unmuted (via settings save): Loudness shown, Mute hidden.
  h.deps.saveSettings({ loudnessEnabled: true });
  assert.equal(mutedLabel.textContent, '');
  assert.equal(loudnessLabel.textContent, 'Loudness');
  assert.equal(meterBox.classList.contains('is-loudness'), true);

  // 3. Loudness ON and Mute toggled ON: Mute overrides Loudness (no hybrid state).
  h.state.silent = true;
  h.bus.emit(PLAYER_SILENT_CHANGE, true);
  assert.equal(mutedLabel.textContent, 'Muted');
  assert.equal(loudnessLabel.textContent, '');
  assert.equal(meterBox.classList.contains('is-loudness'), false);

  // 4. Mute toggled OFF while Loudness is still ON: Loudness indicator returns cleanly.
  h.state.silent = false;
  h.bus.emit(PLAYER_SILENT_CHANGE, false);
  assert.equal(mutedLabel.textContent, '');
  assert.equal(loudnessLabel.textContent, 'Loudness');
  assert.equal(meterBox.classList.contains('is-loudness'), true);

  // Scheduled or direct loudness-change events toggle cleanly too.
  h.bus.emit('loudness-change', false);
  assert.equal(loudnessLabel.textContent, '');
  assert.equal(meterBox.classList.contains('is-loudness'), false);
  h.bus.emit('loudness-change', true);
  assert.equal(loudnessLabel.textContent, 'Loudness');
  assert.equal(meterBox.classList.contains('is-loudness'), true);

  // Turning Loudness OFF via settings clears cleanly.
  h.deps.saveSettings({ loudnessEnabled: false });
  assert.equal(loudnessLabel.textContent, '');
  assert.equal(meterBox.classList.contains('is-loudness'), false);

  // Mounting with Loudness already enabled shows the indicator immediately.
  const preEnabled = harness({ item: radio(), playing: true, settings: { loudnessEnabled: true } });
  t.after(() => preEnabled.view.destroy());
  assert.equal(preEnabled.view.parts.mutedLabel.textContent, '');
  assert.equal(preEnabled.view.parts.loudnessLabel.textContent, 'Loudness');
  assert.equal(preEnabled.view.parts.meterBox.classList.contains('is-loudness'), true);
});

test('Now Playing Loudness meter indicator styles reserve rail height and support forced-colors', async () => {
  const npCss = await read('src/styles/now-playing.css');
  const meterCss = await read('src/styles/meter-stylizer.css');
  assert.match(npCss, /\.np-meter-loudness-bar \{[^}]*height: 2px;[^}]*background: transparent;/);
  assert.match(npCss, /\.np-meter\.is-loudness \.np-meter-loudness-bar \{/);
  assert.match(npCss, /\.np-meter-loudness \{[^}]*border: 1px solid color-mix/);
  assert.match(npCss, /\.np-meter-muted:empty,\s*\.np-meter-loudness:empty \{ display: none; \}/);
  assert.match(npCss, /@media \(forced-colors: active\) \{[\s\S]*\.np-meter\.is-loudness \.np-meter-loudness-bar \{/);
  assert.match(meterCss, /\.np-meter-bar \.np-meter-muted,\s*\.np-meter-bar \.np-meter-loudness \{ grid-area: 1 \/ 1; justify-self: start; \}/);
});

test('the background blur changes on the mounted tab without reloading the picture or drawing the meter', async (t) => {
  const h = harness({ item: radio(), custom: 'station-image:abc:1', playing: true });
  t.after(() => h.view.destroy());
  const { root, parts, meter } = h.view;
  await settle();
  h.win.observers[0].fire(800, 200);
  const draws = meter.stats.draws;
  assert.equal(root.dataset.backgroundBlur, 'medium');
  for (const [setting, expected, radius, edge, mid] of [
    ['off', 'off', 0, 72, 34], ['light', 'light', 8, 66, 28], [75, '75', 40, 59, 19],
    ['strong', 'strong', 56, 56, 16], ['invalid', 'medium', 24, 62, 22],
  ]) {
    h.state.settings.nowPlayingBackgroundBlur = setting;
    h.bus.emit('settings-change', h.state.settings);
    assert.equal(root.dataset.backgroundBlur, expected);
    assert.equal(root.style.props.get('--np-background-blur'), radius + 'px');
    assert.equal(root.style.props.get('--np-veil-edge'), edge + '%');
    assert.equal(root.style.props.get('--np-veil-mid'), mid + '%');
  }
  assert.equal(parts.backdropImg.getAttribute('src'), 'blob:station-picture');
  assert.equal(h.loads.length, 1);
  assert.equal(meter.stats.draws, draws);
});

test('the tab\'s code never makes, resumes or reads Web Audio itself', async () => {
  const source = await readNowPlayingSource();
  assert.doesNotMatch(source, /AudioContext|createAnalyser|createMediaElementSource|\.resume\(|requestAnimationFrame|setInterval/);
  assert.match(source, /signal: getAudioSignal\(\),/);
});

test('reduced motion: the large meter rests and never subscribes, like the bar meter', () => {
  const h = harness({ item: radio(), playing: true });
  h.motion.set(true);
  h.win.observers[0].fire(800, 200);
  assert.equal(h.signalSubs.size, 0);
  h.motion.set(false);
  assert.equal(h.signalSubs.size, 1);
  h.view.destroy();
  assert.equal(h.signalSubs.size, 0);
});

test('the tab tears itself down when another tab opens', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const previousDocument = globalThis.document;
  const doc = {
    createElement: (tag) => new FakeEl(tag),
    addEventListener() {}, removeEventListener() {},
    visibilityState: 'visible',
  };
  globalThis.document = doc;
  try {
    const state = await import('../src/lib/state.js');
    state.setMode(NOW_PLAYING_MODE);
    const host = new FakeEl('main');
    renderNowPlaying(host);
    assert.equal(nowPlayingMounted(), true);
    assert.equal(host.children.length, 1);
    assert.equal(host.children[0].dataset.state, 'empty', 'nothing plays in a test');
    state.setMode('tuner');
    assert.equal(nowPlayingMounted(), false);
    assert.equal(host.children[0].removed, true);
    // Opened again while open: the old one goes first.
    state.setMode(NOW_PLAYING_MODE);
    const first = new FakeEl('main');
    renderNowPlaying(first);
    renderNowPlaying(new FakeEl('main'));
    assert.equal(first.children[0].removed, true);
    state.setMode('library');
    assert.equal(nowPlayingMounted(), false);
  } finally {
    globalThis.document = previousDocument;
  }
});

/* ---------------- Registration, layout and readability ---------------- */

test('the tab sits after Computer and before Visualizer, with its own styles, and the play clock starts with the player', async () => {
  const html = await read('src/index.html');
  assert.match(html, /data-mode="computer">Computer<\/button>\s+<button class="mode-btn" data-mode="now-playing">Now Playing<\/button>\s+<button class="mode-btn" data-mode="visualizer">/);
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\/now-playing\.css" \/>/);
  const main = await read('src/main.js');
  assert.match(main, /lazyMode\('now-playing', \(\) => import\('\.\/modes\/now-playing\.js'\), 'renderNowPlaying'\)/);
  assert.doesNotMatch(main, /^import .*modes\/now-playing\.js/m, 'the tab loads on first open, not with the main bundle');
  assert.match(main, /'now-playing': renderNowPlaying,/);
  assert.match(main, /initPlayer\(\);[\s\S]{0,300}playClock\.start\(subscribe, getCurrentItem,/);
  assert.equal(NOW_PLAYING_MODE, 'now-playing');
  // Now Playing is available from the top bar.
  const state = await read('src/lib/state.js');
  assert.match(state, /defaultMode: \['library', 'tuner', 'computer', 'about'\]\.includes/);
});

test('Settings no longer lists the Now Playing-only rows (they live in the tab\'s options); the shared rows stay', async () => {
  const settings = await readSettingsSource();
  const appearance = settings.match(/<h3>Appearance<\/h3>[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(settings, /settings-now-playing-background-blur|Now Playing background blur/);
  assert.doesNotMatch(settings, /settings-now-playing-wikipedia|Wikipedia info on Now Playing/);
  assert.doesNotMatch(settings, /data-field="nowPlayingBackgroundBlur"|data-field="nowPlayingWikipedia"/);
  assert.doesNotMatch(settings, /NOW_PLAYING_BACKGROUND_BLUR_LABELS/);
  assert.match(appearance, /data-field="tunerVisualizerBackground"/);
  assert.match(appearance, /<label for="settings-sound-meter">Sound meter in the player bar<\/label>/);
  assert.match(settings, /Show technical source details/);
});

test('describeComputerConversion maps source codecs and containers to exact FFmpeg output labels', () => {
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'dts' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'dts' } }).to],
    ['DTS', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'dca' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'dca' } }).to],
    ['DTS', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'ac3' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'ac3' } }).to],
    ['AC-3', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'eac3' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'eac3' } }).to],
    ['E-AC-3', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'truehd' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'truehd' } }).to],
    ['TrueHD', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'pcm_s24le' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', acodec: 'pcm_s24le' } }).to],
    ['PCM', 'AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'hevc', acodec: 'aac' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'hevc', acodec: 'aac' } }).to],
    ['HEVC', 'H.264'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'hevc', acodec: 'dts' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'hevc', acodec: 'dts' } }).to],
    ['HEVC/DTS', 'H.264/AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', pix_fmt: 'yuv420p10le', acodec: 'aac' } }).from,
      describeComputerConversion({ type: 'video', _extra: { vcodec: 'h264', pix_fmt: 'yuv420p10le', acodec: 'aac' } }).to],
    ['H.264 10-bit', 'H.264'],
  );
  // Active audio track codec takes precedence over default item codec.
  const overridden = describeComputerConversion(
    { type: 'video', _extra: { vcodec: 'h264', acodec: 'aac' } },
    { activeAudioTrack: { codec: 'dts' } },
  );
  assert.equal(overridden.from, 'DTS');
  assert.equal(overridden.to, 'AAC');
  assert.equal(overridden.label, 'DTS \u203a\u203a\u203a AAC');
  assert.equal(overridden.ariaLabel, 'Live decoding: DTS to AAC (original file untouched)');

  // Container-only video conversions.
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { container: 'matroska,webm' } }).from,
      describeComputerConversion({ type: 'video', _extra: { container: 'matroska,webm' } }).to],
    ['MKV', 'H.264/AAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: { container: 'avi' } }).from,
      describeComputerConversion({ type: 'video', _extra: { container: 'avi' } }).to],
    ['AVI', 'H.264/AAC'],
  );

  // Audio conversions target FLAC (worldmedia_computer_convert.py).
  assert.deepEqual(
    [describeComputerConversion({ type: 'audio', _extra: { acodec: 'wmav2' } }).from,
      describeComputerConversion({ type: 'audio', _extra: { acodec: 'wmav2' } }).to],
    ['WMA', 'FLAC'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'audio', _extra: { acodec: 'alac' } }).from,
      describeComputerConversion({ type: 'audio', _extra: { acodec: 'alac' } }).to],
    ['ALAC', 'FLAC'],
  );
  assert.deepEqual(
    [describeComputerConversion(makeComputerItem({ id: 'a1', kind: 'audio', acodec: 'alac', ext: 'm4a' })).from,
      describeComputerConversion(makeComputerItem({ id: 'a1', kind: 'audio', acodec: 'alac', ext: 'm4a' })).to],
    ['ALAC', 'FLAC'],
  );

  // Clean fallbacks when metadata is missing.
  assert.deepEqual(
    [describeComputerConversion({ type: 'video', _extra: {} }).from,
      describeComputerConversion({ type: 'video', _extra: {} }).to],
    ['SOURCE', 'WEB'],
  );
  assert.deepEqual(
    [describeComputerConversion({ type: 'audio', _extra: {} }).from,
      describeComputerConversion({ type: 'audio', _extra: {} }).to],
    ['SOURCE', 'FLAC'],
  );
  assert.deepEqual(
    [describeComputerConversion(null).from, describeComputerConversion(null).to],
    ['SOURCE', 'WEB'],
  );
});

test('only intentional Now Playing transitions and conversion chevrons animate, and the backdrop is a still CSS blur', async () => {
  const css = await read('src/styles/now-playing.css');
  assert.doesNotMatch(css, /cursor:\s*help/);
  assert.doesNotMatch(css, /\.np-converted-copy/);
  assert.match(css, /@keyframes np-convert-flow/);
  assert.match(css, /@keyframes np-art-crossfade/);
  assert.match(css, /@keyframes np-song-art-in/);
  const motion = cssRules(css).flatMap(({ media, selectors, decls }) =>
    [...decls].filter(([name]) => /^(animation|transition)(-|$)/.test(name))
      .map(([name, value]) => ({ media, selectors, name, value })));
  assert.deepEqual(motion, [
    { media: '', selectors: ['.np-art-fade.is-fading'], name: 'animation', value: 'np-art-crossfade 320ms ease forwards' },
    { media: '@media (prefers-reduced-motion: reduce)', selectors: ['.np-art-fade.is-fading'], name: 'animation', value: 'none' },
    { media: '', selectors: ['.np-song-art.is-entering'], name: 'animation', value: 'np-song-art-in 280ms ease-out' },
    { media: '@media (prefers-reduced-motion: reduce)', selectors: ['.np-song-art.is-entering'], name: 'animation', value: 'none' },
    { media: '', selectors: ['.np-convert-arrows span'], name: 'animation', value: 'np-convert-flow 1.35s ease-in-out infinite' },
    { media: '', selectors: ['.np-convert-arrows span:nth-child(1)'], name: 'animation-delay', value: '0s' },
    { media: '', selectors: ['.np-convert-arrows span:nth-child(2)'], name: 'animation-delay', value: '0.22s' },
    { media: '', selectors: ['.np-convert-arrows span:nth-child(3)'], name: 'animation-delay', value: '0.44s' },
    { media: '', selectors: ['.np-convert-badge.is-paused .np-convert-arrows span'], name: 'animation-play-state', value: 'paused' },
    { media: '@media (prefers-reduced-motion: reduce)', selectors: ['.np-convert-arrows span'], name: 'animation', value: 'none' },
    { media: '@media (forced-colors: active)', selectors: ['.np-convert-arrows span'], name: 'animation', value: 'none' },
    { media: '', selectors: ['.np-wiki.is-leaving'], name: 'transition', value: 'opacity 240ms ease' },
    { media: '@media (prefers-reduced-motion: reduce)', selectors: ['.np-wiki.is-leaving'], name: 'transition', value: 'none' },
  ]);
  assert.match(css, /\.np-backdrop-img \{[^}]*filter: blur\(var\(--np-background-blur, 24px\)\) saturate\(1.25\);/);
  // The picture and the text scale with the room, within limits.
  assert.match(css, /\.np-root \{[^}]*container: np \/ size;/);
  assert.match(css, /\.np-art \{[^}]*width: clamp\(150px, min\(42cqw, 68cqh\), 1280px\);/);
  assert.match(css, /\.np-title \{[^}]*font-size: clamp\(22px, [\d.]+cqmin, 88px\);/);
  assert.match(css, /@container np \(max-width: 760px\) \{[^{}]*\.np-scroll::after \{\s*content: "";\s*flex: 0 0 var\(--video-clearance\);/);
});

test('Surprise bar groups controls cleanly and places optional status on its own line', async () => {
  const css = await read('src/styles/now-playing.css');
  assert.doesNotMatch(css, /\.np-surprise-button/);
  assert.match(css, /\.np-surprise-field \{ width: 96px; \}/);
  assert.match(css, /\.np-surprise-source \{ width: 145px; \}/);
  assert.match(css, /\.np-surprise-status \{[^}]*flex-basis: 100%;/);
  assert.match(css, /\.np-surprise-status:empty \{ display: none; \}/);
});

/** The rules of a style sheet as { media, selectors, decls } (one level of @media). */
function cssRules(text) {
  const rules = [];
  const source = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (body, media) => {
    let at = 0;
    while (at < body.length) {
      const open = body.indexOf('{', at);
      if (open < 0) break;
      const head = body.slice(at, open).trim();
      if (head.startsWith('@')) {
        let depth = 1;
        let end = open + 1;
        while (depth && end < body.length) {
          if (body[end] === '{') depth += 1;
          else if (body[end] === '}') depth -= 1;
          end += 1;
        }
        walk(body.slice(open + 1, end - 1), head);
        at = end;
        continue;
      }
      const close = body.indexOf('}', open);
      const decls = new Map();
      for (const part of body.slice(open + 1, close).split(';')) {
        const colon = part.indexOf(':');
        if (colon > 0) decls.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
      }
      rules.push({ media, selectors: head.split(',').map((s) => s.trim()), decls });
      at = close + 1;
    }
  };
  walk(source, '');
  return rules;
}

test('the top bar: a tab name never wraps, and from 967 px the seven tabs fit or scroll, with the sleep timer counting down', async () => {
  const sheets = await Promise.all(['base', 'now-playing', 'library', 'tuner', 'computer', 'browser', 'about']
    .map((name) => readCss(`src/styles/${name}.css`)));
  const rules = sheets.flatMap(cssRules);
  const targetsTab = (selector) => /\.mode-btn(?![\w-])[^\s>+~]*$/.test(selector);
  const tabRules = rules.filter((rule) => rule.selectors.some(targetsTab));
  assert.ok(tabRules.length >= 3);
  // No rule anywhere lets a tab's name wrap.
  for (const rule of tabRules) {
    const value = rule.decls.get('white-space');
    if (value !== undefined) assert.ok(['nowrap', 'pre'].includes(value), `${rule.selectors} ${rule.media}: white-space ${value}`);
    assert.equal(rule.decls.has('word-break') || rule.decls.has('overflow-wrap'), false);
  }
  const plain = tabRules.find((rule) => !rule.media && rule.selectors.includes('.mode-btn'));
  assert.equal(plain.decls.get('white-space'), 'nowrap', 'at every width');

  // 1081 to 1240 px: one row. The tabs are held to their column (max-width)
  // and scroll there, so they never run under the tools.
  const ONE_ROW = '@media (min-width: 1081px) and (max-width: 1240px)';
  const inOneRow = (selector) => rules.find((rule) => rule.media === ONE_ROW && rule.selectors.includes(selector));
  const modes = rules.find((rule) => !rule.media && rule.selectors.includes('.modes'));
  assert.equal(modes.decls.get('min-width'), '0');
  assert.equal(modes.decls.get('max-width'), '100%');
  assert.equal(modes.decls.get('overflow-x'), 'auto');
  // Every tab stays a plain button in the row: the keyboard reaches each one
  // (Tab), and the browser scrolls a focused one into view.
  const html = await read('src/index.html');
  const nav = html.slice(html.indexOf('<nav class="modes"'), html.indexOf('</nav>'));
  const buttons = [...nav.matchAll(/<button class="mode-btn(?: is-active)?" data-mode="([\w-]+)"(?: aria-current="page")?>([^<]+)<\/button>/g)];
  assert.equal(buttons.length, 7);
  assert.doesNotMatch(nav, /tabindex="-1"|disabled|hidden/);

  // The arithmetic at 1081 px with "Sleep 720:00" showing (the longest the
  // countdown gets). Text widths are Segoe UI at the bar's sizes, rounded up.
  const px = (value) => value.split(/\s+/).map((part) => Number.parseFloat(part));
  const LABEL = { Library: 39, Tuner: 33, Computer: 58, 'Now Playing': 72, Visualizer: 54.5, Browser: 46.5, About: 35.5 };
  const plainBar = rules.find((rule) => !rule.media && rule.selectors.includes('.topbar'));
  const gap = px(plainBar.decls.get('--topbar-gap'))[0];
  const iconButton = px(plainBar.decls.get('--topbar-control-height'))[0];
  // Sleep (reserved label and fixed select), the two icon buttons, and Shutdown.
  const basePixels = (selector, property) => px(rules.find((rule) => !rule.media && rule.selectors.includes(selector)).decls.get(property));
  const sleepLabel = basePixels('.sleep-timer label', 'min-width')[0];
  assert.ok(sleepLabel >= 20 + gap + 76, 'the moon and full countdown fit in the label reserve');
  const sleep = sleepLabel + basePixels('.sleep-timer select', 'width')[0] + gap;
  const shutdown = 20 + gap + 60 + 2 * basePixels('.shutdown-btn', 'padding')[1] + 2;
  const TOOLS = sleep + 2 * iconButton + shutdown + 3 * gap;
  const barPad = px(inOneRow('.topbar').decls.get('padding'))[1];
  const tabPad = px(inOneRow('.mode-btn').decls.get('padding'))[1] + 1;
  const modesPad = px(modes.decls.get('padding'))[0];
  const labels = buttons.map(([, , name]) => {
    assert.ok(LABEL[name], `a width for "${name}"`);
    return LABEL[name];
  });
  const tabsWidth = labels.reduce((sum, w) => sum + w + 2 * tabPad, 0) + gap * (labels.length - 1) + 2 * modesPad + 2;
  const need = 2 * barPad + gap + tabsWidth + TOOLS;
  assert.ok(need <= 1081 - 8, `one row needs ${need} px at 1081 px`);
  assert.doesNotMatch(html, /class="brand"/, 'native window titlebar already shows the World Media icon and title');
  // Up to 1080 px the tabs have their own row, including at the minimum width.
  const twoRow = rules.filter((rule) => rule.media === '@media (max-width: 1080px)');
  const twoRowTab = twoRow.find((rule) => rule.selectors.includes('.mode-btn'));
  const minWidth = Number.parseFloat(twoRowTab.decls.get('min-width'));
  const twoPad = px(twoRowTab.decls.get('padding'))[1] + 1;
  const rowWidth = labels.reduce((sum, w) => sum + Math.max(minWidth, w + 2 * twoPad), 0) + gap * (labels.length - 1) + 2 * modesPad + 2;
  const sidePad = px(twoRow.find((rule) => rule.selectors.includes('.topbar')).decls.get('padding'))[1];
  assert.ok(rowWidth <= 967 - 2 * sidePad, `the tab row needs ${rowWidth} px at 967 px`);
  assert.equal(twoRow.find((rule) => rule.selectors.includes('.modes')).decls.get('grid-area'), 'modes');
});

/* Contrast as WCAG works it out; layers are blended in sRGB, as browsers do. */
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hexColor = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const over = (top, alpha, under) => under.map((c, index) => top[index] * alpha + c * (1 - alpha));

function themeBlock(css, selector) {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return '';
  return css.slice(at, css.indexOf('}', at));
}
function themeVar(css, theme, name) {
  const own = themeBlock(css, theme === 'dark' ? ':root' : `:root[data-theme='${theme}']`);
  const match = own.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
    || themeBlock(css, ':root').match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  return hexColor(match[1]);
}

test('text over the blurred picture reads at 4.5:1 or better in every theme, 7:1 for dark text on a light theme, over any picture', async () => {
  const base = await readCss('src/styles/base.css');
  const css = await read('src/styles/now-playing.css');
  // The text sits on a plate of the theme's background whenever anything
  // (cover, tint, Visualizer) is drawn behind the tab; the veil only helps.
  const plate = css.match(/\.np-root\.has-backdrop \.np-info,\s*\.np-root\.has-viz-bg \.np-info \{[^}]*background: color-mix\(in srgb, var\(--bg\) (\d+)%, transparent\);/);
  assert.ok(plate, 'the plate is the theme background over the picture');
  assert.doesNotMatch(css, /backdrop-filter/);
  const alpha = Number(plate[1]) / 100;
  assert.ok(alpha >= 0.8);
  // The text uses only the theme's main text colour and the tab's dim one.
  const textColors = new Set(css.match(/color: var\(--[a-z-]+\)/g).map((rule) => rule.slice(11, -1)));
  for (const name of textColors) assert.ok(['--text', '--np-dim', '--np-accent'].includes(name), name);
  assert.match(css, /\.np-root \{[^}]*--np-dim: var\(--text-dim\);/);
  // Light themes: a deeper grey for the small texts, set for the chosen and
  // for the system's light theme alike.
  const lightDim = [...css.matchAll(/\.np-root \{ --np-accent: var\(--accent-strong\); --np-dim: (#[0-9a-f]{6}); \}/g)]
    .map((match) => match[1]);
  assert.equal(lightDim.length, 2);
  assert.equal(lightDim[0], lightDim[1]);
  const themes = ['dark', 'light', 'midnight', 'forest', 'ember', 'amethyst'];
  for (const theme of themes) {
    const bg = themeVar(base, theme, '--bg');
    const text = themeVar(base, theme, '--text');
    const dim = theme === 'light' ? hexColor(lightDim[0]) : themeVar(base, theme, '--text-dim');
    // Thin dark letters on a light ground are drawn lighter than their colour
    // (the small grey texts measured 3.3 to 3.9:1 in the app window at a
    // computed 4.9 to 5.3:1), so dark text on a light theme keeps 7:1.
    const darkOnLight = luminance(text) < luminance(bg);
    const needed = darkOnLight ? 7 : 4.5;
    for (const picture of [[1, 1, 1], [0, 0, 0], [0.5, 0.5, 0.5], [0, 0, 1], [1, 0, 0], [0, 0.5, 0]]) {
      const back = over(bg, alpha, picture);
      for (const [name, color] of [['--text', text], ['dim', dim]]) {
        const ratio = contrast(color, back);
        assert.ok(ratio >= needed, `${theme} ${name} over ${picture}: ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

/* ---------------- Customize meter: a closed panel of style, colors, bands and peak hold ---------------- */

function keydown(name) {
  return Object.assign(new Event('keydown', { cancelable: true }), { key: name });
}

function pressed(chips) {
  return chips.filter(([, chip]) => chip.getAttribute('aria-pressed') === 'true').map(([value]) => value);
}

const STYLE_IDS = [
  'led', 'vu', 'mirror', 'wave', 'radial', 'matrix', 'smooth', 'ribbons',
  'dots', 'pulse', 'ember', 'dual', 'waterfall', 'horizon', 'blocks', 'spark',
];
const PALETTE_IDS = ['theme', 'hifi', 'neon', 'sunset', 'ocean', 'rainbow', 'amber'];

test('Customize meter is one button under the meter and the panel is closed until it is asked', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { meterToggle, meterPanel, meterBox, canvas, mutedLabel } = h.view.parts;
  assert.equal(meterToggle.tagName, 'BUTTON');
  assert.equal(meterToggle.getAttribute('type'), 'button');
  assert.equal(meterToggle.getAttribute('aria-label'), 'Customize sound visualizer');
  assert.ok(meterToggle.getAttribute('title'));
  assert.equal(meterToggle.innerHTML.match(/<circle /g).length, 3);
  assert.equal(meterToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(meterToggle.getAttribute('aria-controls'), 'np-meter-stylizer');
  assert.equal(meterPanel.getAttribute('id'), 'np-meter-stylizer');
  assert.equal(meterPanel.getAttribute('role'), 'group');
  assert.equal(meterPanel.getAttribute('aria-label'), 'Customize meter');
  assert.equal(meterPanel.hidden, true, 'closed by default, for neatness');
  // The meter, its Muted line and the button are in the meter's block; nothing else changed there.
  assert.ok(meterBox.children.includes(canvas));
  assert.ok(meterBox.all().includes(mutedLabel) && meterBox.all().includes(meterToggle) && meterBox.all().includes(meterPanel));
  assert.equal(canvas.getAttribute('aria-hidden'), 'true', 'the picture of the meter stays decorative');
  assert.equal(meterBox.hasAttribute('aria-hidden'), false);
  // Opening and closing with the button.
  meterToggle.click();
  assert.equal(meterPanel.hidden, false);
  assert.equal(meterToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(meterToggle.classList.contains('is-open'), true);
  meterToggle.click();
  assert.equal(meterPanel.hidden, true);
  assert.equal(meterToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(meterToggle.classList.contains('is-open'), false);
});

test('Escape closes the panel and puts focus back on its button; other keys and a closed panel do nothing', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { meterToggle, meterPanel, meterBox } = h.view.parts;
  let focused = 0;
  meterToggle.focus = () => { focused += 1; };
  const closedEscape = keydown('Escape');
  meterBox.dispatchEvent(closedEscape);
  assert.equal(closedEscape.defaultPrevented, false, 'a closed panel leaves Escape to the rest of the app');
  assert.equal(focused, 0);
  meterToggle.click();
  meterBox.dispatchEvent(keydown('Enter'));
  meterBox.dispatchEvent(keydown('a'));
  assert.equal(meterPanel.hidden, false, 'other keys leave it open');
  const escape = keydown('Escape');
  meterBox.dispatchEvent(escape);
  assert.equal(meterPanel.hidden, true);
  assert.equal(meterToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(focused, 1, 'focus is back on the button');
  assert.equal(escape.defaultPrevented, true);
  meterBox.dispatchEvent(keydown('Escape'));
  assert.equal(focused, 1);
});

test('the panel offers all sixteen styles, seven colors with swatches, four band counts, peak hold On and Off, and Reset', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { meterPanel, meterStyleSelect, meterPaletteChips, meterBandChips, meterPeakChips, meterReset } = h.view.parts;
  const labels = (node) => node.children.map((child) => child.textContent);
  assert.deepEqual(meterStyleSelect.children.map((option) => option.getAttribute('value')), STYLE_IDS);
  assert.deepEqual(labels(meterStyleSelect), [
    'Classic LED', 'Analog VU', 'Mirror', 'Scope Wave', 'Arc Gauge', 'Dot Matrix',
    'Smooth Bars', 'Harmonic Ribbons', 'Peak Dots', 'Pulse Rings', 'Fire Glow',
    'Stereo Rails', 'Waterfall', 'Spectrum Ribbon', 'Retro Blocks', 'Starburst',
  ]);
  assert.equal(meterStyleSelect.tagName, 'SELECT');
  const rows = meterPanel.children.slice(0, 4);
  assert.deepEqual(rows.map((row) => row.children[0].textContent), ['Style', 'Colors', 'Bands', 'Peak hold']);
  assert.equal(rows[0].children[0].tagName, 'LABEL');
  assert.equal(rows[0].children[0].getAttribute('for'), meterStyleSelect.getAttribute('id'), 'the select has its label');
  for (const [at, group] of [[1, 'np-ms-colors-label'], [2, 'np-ms-bands-label'], [3, 'np-ms-peak-label']]) {
    assert.equal(rows[at].children[0].getAttribute('id'), group);
    assert.equal(rows[at].children[1].getAttribute('role'), 'group');
    assert.equal(rows[at].children[1].getAttribute('aria-labelledby'), group, 'each group is named by its label');
  }
  assert.deepEqual(meterPaletteChips.map(([id]) => id), PALETTE_IDS);
  assert.deepEqual(meterPaletteChips.map(([, chip]) => chip.children[1].textContent), [
    'Theme Accent', 'Classic Hi-Fi', 'Neon', 'Sunset', 'Ocean', 'Rainbow', 'Retro Amber',
  ]);
  for (const [id, chip] of meterPaletteChips) {
    assert.equal(chip.children[0].getAttribute('aria-hidden'), 'true', `${id}: the swatch is decoration`);
    assert.match(chip.children[0].style.props.get('--np-ms-swatch'), /^linear-gradient\(90deg, /, `${id}: a swatch`);
  }
  assert.deepEqual(meterBandChips.map(([count]) => count), [14, 24, 32, 48]);
  assert.deepEqual(meterBandChips.map(([, chip]) => chip.children[0].textContent), ['14', '24', '32', '48']);
  assert.deepEqual(meterPeakChips.map(([value]) => value), [true, false]);
  assert.deepEqual(meterPeakChips.map(([, chip]) => chip.children[0].textContent), ['On', 'Off']);
  for (const [, chip] of [...meterPaletteChips, ...meterBandChips, ...meterPeakChips]) {
    assert.equal(chip.tagName, 'BUTTON');
    assert.equal(chip.getAttribute('type'), 'button');
  }
  assert.equal(meterReset.textContent, 'Reset');
  assert.equal(meterReset.getAttribute('type'), 'button');
  // Nothing to save: every control acts at once.
  const buttons = meterPanel.all().filter((node) => node.tagName === 'BUTTON').map((node) => node.textContent);
  assert.ok(buttons.every((text) => !/save|apply|ok/i.test(text)), buttons.join(', '));
  // The defaults.
  assert.equal(meterStyleSelect.value, 'led');
  assert.deepEqual(pressed(meterPaletteChips), ['theme']);
  assert.deepEqual(pressed(meterBandChips), [14]);
  assert.deepEqual(pressed(meterPeakChips), [true]);
  assert.deepEqual(h.view.meter.appearance, { style: 'led', palette: 'theme', bars: 14, peakHold: true });
});

test('every control saves at once and changes the large meter live; Reset goes back to the classic look in one save', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { meterStyleSelect, meterPaletteChips, meterBandChips, meterPeakChips, meterReset } = h.view.parts;
  const meter = h.view.meter;
  h.win.observers[0].fire(800, 200);
  const emitted = [];
  h.bus.subscribe('settings-change', () => emitted.push({ ...h.state.settings }));
  const chip = (chips, value) => chips.find(([id]) => id === value)[1];

  meterStyleSelect.value = 'mirror';
  meterStyleSelect.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.meterStyle, 'mirror', 'saved');
  assert.equal(meter.appearance.style, 'mirror', 'live');
  assert.equal(emitted.length, 1);
  chip(meterPaletteChips, 'neon').click();
  assert.equal(h.state.settings.meterPalette, 'neon');
  assert.equal(meter.appearance.palette, 'neon');
  assert.deepEqual(pressed(meterPaletteChips), ['neon']);
  assert.equal(chip(meterPaletteChips, 'neon').classList.contains('is-active'), true);
  assert.equal(chip(meterPaletteChips, 'theme').classList.contains('is-active'), false);
  chip(meterBandChips, 32).click();
  assert.equal(h.state.settings.meterBands, 32);
  assert.equal(meter.appearance.bars, 32);
  assert.equal(meter.lit.length, 32, 'the meter now has 32 bands');
  assert.deepEqual(pressed(meterBandChips), [32]);
  chip(meterPeakChips, false).click();
  assert.equal(h.state.settings.meterPeakHold, false);
  assert.equal(meter.appearance.peakHold, false);
  assert.deepEqual(pressed(meterPeakChips), [false]);
  assert.equal(emitted.length, 4, 'one save for each change');
  assert.deepEqual(meter.appearance, { style: 'mirror', palette: 'neon', bars: 32, peakHold: false });
  // The large meter keeps moving through all of it.
  assert.equal(h.signalSubs.size, 1);
  for (const fn of h.signalSubs) fn({ active: true, dt: 1 / 15, minDecibels: -85, maxDecibels: -15, bars: (_c, out) => out.fill(0.8) });
  assert.ok(meter.lit.some((count) => count > 0));

  meterReset.click();
  assert.equal(emitted.length, 5, 'Reset is one save');
  assert.deepEqual(
    { style: h.state.settings.meterStyle, palette: h.state.settings.meterPalette, bands: h.state.settings.meterBands, hold: h.state.settings.meterPeakHold },
    { style: 'led', palette: 'theme', bands: 14, hold: true },
  );
  assert.deepEqual(meter.appearance, { style: 'led', palette: 'theme', bars: 14, peakHold: true });
  assert.equal(meterStyleSelect.value, 'led');
  assert.deepEqual(pressed(meterPaletteChips), ['theme']);
  assert.deepEqual(pressed(meterBandChips), [14]);
  assert.deepEqual(pressed(meterPeakChips), [true]);
  assert.equal(meter.lit.length, 14);
});

test('a look saved elsewhere (the player bar meter, a restored profile) reaches the large meter and the controls', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { meterStyleSelect, meterPaletteChips, meterBandChips, meterPeakChips } = h.view.parts;
  Object.assign(h.state.settings, { meterStyle: 'ember', meterPalette: 'sunset', meterBands: 24, meterPeakHold: false });
  h.bus.emit('settings-change', h.state.settings);
  assert.deepEqual(h.view.meter.appearance, { style: 'ember', palette: 'sunset', bars: 24, peakHold: false });
  assert.equal(meterStyleSelect.value, 'ember');
  assert.deepEqual(pressed(meterPaletteChips), ['sunset']);
  assert.deepEqual(pressed(meterBandChips), [24]);
  assert.deepEqual(pressed(meterPeakChips), [false]);
  // Unusable saved values fall back to the classic look.
  Object.assign(h.state.settings, { meterStyle: 'sparkle', meterPalette: 7, meterBands: 99, meterPeakHold: undefined });
  h.bus.emit('settings-change', h.state.settings);
  assert.deepEqual(h.view.meter.appearance, { style: 'led', palette: 'theme', bars: 14, peakHold: true });
  assert.equal(meterStyleSelect.value, 'led');
});

test('the large meter opens in the saved look, with the bar count and colors from the settings', (t) => {
  const h = harness({
    item: radio(), playing: true,
    settings: { meterStyle: 'wave', meterPalette: 'ocean', meterBands: 24, meterPeakHold: false },
  });
  t.after(() => h.view.destroy());
  const { meterStyleSelect, meterPaletteChips, meterBandChips, meterPeakChips } = h.view.parts;
  assert.deepEqual(h.view.meter.appearance, { style: 'wave', palette: 'ocean', bars: 24, peakHold: false });
  assert.equal(h.view.meter.lit.length, 24);
  assert.equal(meterStyleSelect.value, 'wave');
  assert.deepEqual(pressed(meterPaletteChips), ['ocean']);
  assert.deepEqual(pressed(meterBandChips), [24]);
  assert.deepEqual(pressed(meterPeakChips), [false]);
  h.win.observers[0].fire(800, 200);
  assert.equal(h.signalSubs.size, 1, 'it listens like the classic meter');
  assert.equal(h.view.parts.canvas.ctx.draws > 0, true);
});

test('muted playback shows the same steady red row in every style, and leaves it when unmuted', (t) => {
  for (const style of STYLE_IDS) {
    const h = harness({ item: radio(), playing: true, settings: { meterStyle: style, meterPalette: 'rainbow', meterBands: 24 } });
    t.after(() => h.view.destroy());
    const { canvas, mutedLabel } = h.view.parts;
    h.win.observers[0].fire(800, 200);
    assert.equal(h.signalSubs.size, 1, `${style}: live`);
    h.state.silent = true;
    h.bus.emit(PLAYER_SILENT_CHANGE, true);
    assert.equal(mutedLabel.textContent, 'Muted');
    assert.equal(canvas.ctx.litColor, '#f04848', `${style}: red`);
    assert.ok(h.view.meter.lit.every((count) => count === 1), `${style}: one lit segment per bar`);
    assert.equal(h.view.meter.lit.length, 24);
    assert.equal(h.signalSubs.size, 0, `${style}: no audio frames while muted`);
    // Changing the look while muted keeps the red row.
    h.state.settings.meterStyle = 'dots';
    h.bus.emit('settings-change', h.state.settings);
    assert.equal(canvas.ctx.litColor, '#f04848');
    assert.ok(h.view.meter.lit.every((count) => count === 1));
    h.state.silent = false;
    h.bus.emit(PLAYER_SILENT_CHANGE, false);
    assert.equal(mutedLabel.textContent, '');
    assert.equal(h.signalSubs.size, 1, `${style}: live again`);
    h.view.destroy();
  }
});

test('reduced motion: any look rests and never subscribes on the large meter', () => {
  const h = harness({ item: radio(), playing: true, settings: { meterStyle: 'horizon', meterPalette: 'neon', meterBands: 48 } });
  h.motion.set(true);
  h.win.observers[0].fire(800, 200);
  assert.equal(h.signalSubs.size, 0);
  h.state.settings.meterStyle = 'wave';
  h.bus.emit('settings-change', h.state.settings);
  assert.equal(h.signalSubs.size, 0);
  h.motion.set(false);
  assert.equal(h.signalSubs.size, 1);
  h.view.destroy();
  assert.equal(h.signalSubs.size, 0);
});

test('leaving the tab with the panel open leaves no listener behind, and the controls do nothing afterwards', () => {
  const h = harness({ item: radio(), playing: true });
  const { meterToggle, meterStyleSelect, meterPaletteChips, meterBandChips, meterPeakChips, meterReset, meterBox } = h.view.parts;
  meterToggle.click();
  meterPaletteChips[2][1].click();
  h.win.observers[0].fire(800, 200);
  assert.ok(h.view.root.listenerTotal() > 0);
  h.view.destroy();
  assert.equal(h.view.root.listenerTotal(), 0, 'no element listener');
  assert.equal(h.bus.count(), 0, `still subscribed: ${h.bus.events().join(', ')}`);
  assert.equal(h.signalSubs.size, 0);
  const before = { ...h.state.settings };
  meterToggle.click();
  meterBandChips[1][1].click();
  meterPeakChips[1][1].click();
  meterReset.click();
  meterStyleSelect.value = 'dual';
  meterStyleSelect.dispatchEvent(new Event('change'));
  meterBox.dispatchEvent(keydown('Escape'));
  assert.deepEqual(h.state.settings, before, 'nothing saved after the tab is gone');
});

test('the meter styles load with the tab, as their own file, and stay out of the shared style sheets', async () => {
  const source = await readNowPlayingSource();
  assert.match(source, /^import\('\.\.\/styles\/meter-stylizer\.css'\)\.catch\(\(\) => \{\}\);$/m, 'loaded with the tab, ignored where a .css cannot load');
  assert.doesNotMatch(source, /^import '\.\.\/styles\/meter-stylizer\.css';/m, 'a plain Node test could not import the tab then');
  const css = await read('src/styles/meter-stylizer.css');
  for (const selector of ['.np-meter-bar', '.np-meter-toggle', '.np-meter-stylizer', '.np-meter-stylizer[hidden]', '.np-ms-row', '.np-ms-chip', '.np-ms-swatch', '.np-ms-reset']) {
    assert.ok(css.includes(selector), `${selector} is styled`);
  }
  assert.match(css, /\.np-meter-stylizer\[hidden\] \{ display: none; \}/, 'closed means gone, whatever else sets display');
  assert.match(css, /prefers-reduced-motion: no-preference/, 'the arrow only turns when motion is welcome');
  assert.match(css, /forced-colors: active/);
  assert.doesNotMatch(css, /!important/);
  for (const shared of ['src/styles/now-playing.css', 'src/styles/base.css']) {
    assert.doesNotMatch(await readCss(shared), /np-meter-stylizer|np-ms-/, `${shared} is not where these live`);
  }
});

test('new files are ASCII with Windows line ends', async () => {
  for (const path of ['src/modes/now-playing.js', 'src/lib/play-clock.js', 'src/styles/now-playing.css', 'src/styles/meter-stylizer.css', 'src/lib/player-meter.js', 'tests/now-playing-tab.test.js']) {
    const text = await read(path);
    assert.ok(/^[\x00-\x7f]*$/.test(text), `${path} is ASCII`);
    assert.ok(!/[^\r]\n/.test(text), `${path} has CRLF line ends`);
  }
});

test('Now Playing source and Surprise selection follow playlist loading and renames', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const item = { ...RADIO, id: 'playlist:shared', source: 'playlist', _extra: { playlistId: 'short' } };
  const playlist = { id: 'short', name: 'PLEX', items: [item] };
  let respond;
  const pending = new Promise(resolve => { respond = resolve; });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async path => {
    if (path === '/api/v1/session') {
      return { ok: true, json: async () => ({ ok: true, data: { token: 'np-test' } }) };
    }
    assert.equal(path, '/api/v1/playlists');
    requests++;
    return pending;
  });
  t.after(() => invalidateControlSession('np-test'));
  const h = harness({ item, settings: { nowPlayingShowSurprise: true, nowPlayingSurprise: true }, random: async () => [item] });
  t.after(() => h.view.destroy());
  t.after(subscribe('playlists-change', () => h.bus.emit('playlists-change')));
  const source = () => h.view.parts.facts.children.find(row => row.children[0].textContent === 'Source').children[1].textContent;
  const { nextBtn, status } = surpriseControls(h.view.parts.surpriseArea);
  nextBtn.click();
  await settle();
  assert.equal(source(), 'My Playlists');
  assert.equal(status.textContent, 'Selected from My Playlists.');
  assert.equal(requests, 1);
  const published = new Promise(resolve => t.after(subscribe('playlists-change', resolve)));
  respond({ ok: true, json: async () => ({ ok: true, data: { playlists: [playlist] } }) });
  await published;
  assert.equal(source(), 'PLEX');
  assert.equal(status.textContent, 'Selected from PLEX.');
  await renamePlaylist(playlist.id, 'Jazz', async () => ({ playlist: { ...playlist, name: 'Jazz' } }));
  assert.equal(source(), 'Jazz');
  assert.equal(status.textContent, 'Selected from Jazz.');
  assert.equal(h.state.playbackActions, 1);
});

/* ---------------- Now Playing options, background and sections ---------------- */

const chipOf = (chips, value) => chips.find(([id]) => id === value)[1];
const pressedOf = (chips) => chips.filter(([, chip]) => chip.getAttribute('aria-pressed') === 'true').map(([id]) => id);

test('the layers sit in order, the Surprise bar is docked at the bottom, and the options button is labelled at the top right', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { root, parts } = h.view;
  assert.deepEqual(root.children.map((node) => node.className), [
    'np-tint', 'np-backdrop', 'np-scrim', 'np-scroll', 'np-wide-waveform', 'np-surprise', 'np-options-btn', 'np-options',
  ]);
  assert.equal(parts.scroller.children.includes(parts.surpriseBar), false, 'not in the scrolling part');
  const button = parts.optionsBtn;
  assert.equal(button.tagName, 'BUTTON');
  assert.equal(button.getAttribute('type'), 'button');
  assert.equal(button.getAttribute('aria-label'), NOW_PLAYING_OPTIONS_TEXT.button);
  assert.equal(button.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(button.getAttribute('aria-controls'), 'np-options');
  const panel = parts.optionsPanel;
  assert.equal(panel.getAttribute('id'), 'np-options');
  assert.equal(panel.getAttribute('role'), 'dialog');
  assert.equal(panel.getAttribute('aria-label'), 'Now Playing options');
  assert.equal(panel.hidden, true);
  assert.equal(panel.inert, true);
  button.click();
  assert.equal(panel.hidden, false);
  assert.equal(panel.inert, false);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  button.click();
  assert.equal(panel.hidden, true);
  assert.equal(panel.inert, true);
});

test('the popover: Escape puts focus back on the button, a press or focus outside closes it, and its page listener lives only while open', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { optionsBtn: button, optionsPanel: panel, options } = h.view.parts;
  let focused = 0;
  button.focus = () => { focused += 1; };
  const before = h.docListenerCount();
  button.click();
  assert.equal(h.docListenerCount(), before + 1, 'the outside listener while open');
  const outside = (target) => { for (const fn of [...(h.docListeners.get('pointerdown') || [])]) fn({ target }); };
  outside(options.backgroundSwitch);
  assert.equal(panel.hidden, false, 'a press inside leaves it open');
  outside(button);
  assert.equal(panel.hidden, false, 'its own button toggles it instead');
  outside(new FakeEl('div'));
  assert.equal(panel.hidden, true, 'a press outside closes it');
  assert.equal(h.docListenerCount(), before, 'and its listener goes');
  assert.equal(focused, 0, 'a press elsewhere keeps focus where it went');
  // Escape.
  button.click();
  const escape = keydown('Escape');
  panel.dispatchEvent(escape);
  assert.equal(panel.hidden, true);
  assert.equal(escape.defaultPrevented, true);
  assert.equal(focused, 1, 'focus is back on the button');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  const closedEscape = keydown('Escape');
  panel.dispatchEvent(closedEscape);
  assert.equal(closedEscape.defaultPrevented, false, 'closed: Escape is left to the app');
  // Focus moving out of it.
  button.click();
  panel.dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget: options.reset }));
  assert.equal(panel.hidden, false, 'focus inside stays open');
  panel.dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget: h.view.parts.fav }));
  assert.equal(panel.hidden, true, 'focus outside closes it');
  button.click();
  h.view.destroy();
  assert.equal(h.docListenerCount(), 0, 'nothing left after leaving the tab');
});

function slide(input, value) {
  input.value = String(value);
  input.dispatchEvent(new Event('input'));
  assert.equal(input.getAttribute('aria-valuetext'), value + '%');
  input.dispatchEvent(new Event('change'));
}

test('Artwork cycler, full picker, audio response and strength stay in sync and reset together', (t) => {
  const h = harness({ item: radio() });
  t.after(() => h.view.destroy());
  const { options, optionsBtn, art } = h.view.parts;
  const { artPrev, artSelect, artNext, motionBadge, motionText, strength, strengthRow, reactive, reactiveRow, bleed, bleedRow } = options;
  optionsBtn.click();
  const ids = Object.keys(ART_EFFECTS);
  const choices = artSelect.all().filter(el => el.tagName === 'OPTION');
  assert.deepEqual(choices.map(el => el.getAttribute('value')), ids);
  assert.equal(ids.length, 23);
  assert.deepEqual(choices.map(el => el.textContent), Object.values(ART_EFFECTS));
  assert.deepEqual(artSelect.all().filter(el => el.tagName === 'OPTGROUP').map(el => el.getAttribute('label')), ['Effects', 'Extreme']);
  assert.equal(bleedRow.children[0].textContent, 'Dynamic');
  assert.match(bleed.getAttribute('title'), /Extend artwork distortion and scanlines/);
  assert.match(reactive.getAttribute('title'), /distortion.*beat/);
  assert.equal(artSelect.value, 'off');
  assert.ok(strengthRow.hidden && reactiveRow.hidden && bleedRow.hidden && motionBadge.hidden);
  for (const [arrow, label, step] of [[artPrev, 'Previous', -1], [artNext, 'Next', 1]]) {
    assert.equal(arrow.getAttribute('aria-label'), label + ' artwork effect');
    assert.equal(arrow.getAttribute('title'), arrow.getAttribute('aria-label'));
    for (let i = 1; i <= ids.length; i++) {
      arrow.click();
      const index = (ids.length + step * i) % ids.length;
      const id = ids[index];
      assert.equal(artSelect.value, id);
      assert.equal(h.state.settings.nowPlayingArtFx, id);
      assert.equal(motionBadge.hidden, id === 'off');
      assert.equal(bleedRow.hidden, id === 'off');
      if (id === 'off') continue;
      const meta = artFxMeta(id);
      assert.equal(motionText.textContent.toLowerCase(), meta.motion);
      assert.equal(motionBadge.getAttribute('data-motion'), meta.motion);
      assert.equal(artSelect.title, meta.label);
      assert.equal(motionBadge.title, meta.motion === 'animated'
        ? 'Animates continuously' : 'Static visual filter (can pulse with audio when React to audio is on)');
    }
  }
  artNext.click();
  assert.equal(bleed.checked, false);
  bleed.checked = true;
  bleed.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingArtFxBleed, true);
  assert.equal(artSelect.value, 'crt');
  assert.equal(strengthRow.hidden, false);
  assert.equal(reactiveRow.hidden, false);
  assert.equal(reactive.checked, true);
  assert.equal(strength.readout.textContent, '60%');
  assert.equal(strength.input.getAttribute('type'), 'range');
  assert.equal(strength.input.getAttribute('min'), '0');
  for (const value of [70, 100, 0, 73]) {
    slide(strength.input, value);
    assert.equal(h.state.settings.nowPlayingArtFxStrength, value);
    assert.equal(strength.readout.textContent, value + '%');
  }
  reactive.checked = false;
  reactive.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingArtFxReactive, false);
  for (const id of ['glitch', 'oil_paint', 'vhs']) {
    artSelect.value = id;
    artSelect.dispatchEvent(new Event('change'));
    assert.equal(h.state.settings.nowPlayingArtFx, id);
    assert.equal(motionBadge.getAttribute('data-motion'), artFxMeta(id).motion);
  }
  h.deps.saveSettings({ nowPlayingArtFx: 'grain', nowPlayingArtFxStrength: 20 });
  assert.equal(motionText.textContent, 'Animated');
  assert.equal(artSelect.value, 'grain');
  assert.equal(strength.readout.textContent, '20%');
  assert.equal(art.children.some(node => node.tagName === 'CANVAS'), false, 'initials stay plain');
  options.reset.click();
  assert.equal(h.state.settings.nowPlayingArtFx, 'off');
  assert.equal(h.state.settings.nowPlayingArtFxStrength, 60);
  assert.equal(strength.input.value, '60');
  assert.equal(h.state.settings.nowPlayingArtFxReactive, true);
  assert.ok(strengthRow.hidden && reactiveRow.hidden);
  assert.equal(artSelect.value, 'off');
  assert.equal(h.state.settings.nowPlayingArtFxBleed, false);
  assert.ok(bleedRow.hidden && motionBadge.hidden && !bleed.checked);
});

test('Artwork overlay passes input through and motion decoration respects system preferences', async () => {
  const css = await read('src/styles/now-playing.css');
  const options = await read('src/styles/now-playing-options.css');
  assert.match(css, /\.np-art-fx-canvas \{[^}]*pointer-events: none;/);
  assert.match(css, /prefers-reduced-motion: no-preference[^{}]*\{\s*\.np-layout\[data-art-fx-glitch='true'\] \.np-title/);
  assert.doesNotMatch(options, /animation: np-art-bounce/);
  assert.match(options, /\.np-options :focus-visible/);
});

test('Background switch restores each mode and sliders preview live, commit once, then reset together', (t) => {
  const h = harness({ item: radio(), playing: true, settings: { nowPlayingBackground: 'off' } });
  t.after(() => h.view.destroy());
  const { root, parts } = h.view;
  const { options } = parts;
  const { backgroundSwitch, modeGroup, modeChips, coverSlider, blurSlider, vizSlider } = options;
  assert.deepEqual(modeChips.map(([, chip]) => chip.textContent), ['Cover', 'Visualizer', 'Cover + Viz']);
  assert.equal(backgroundSwitch.getAttribute('type'), 'checkbox');
  assert.equal(backgroundSwitch.getAttribute('role'), 'switch');
  assert.equal(backgroundSwitch.checked, false);
  backgroundSwitch.checked = true;
  backgroundSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingBackground, 'cover');
  assert.deepEqual(pressedOf(modeChips), ['cover']);
  assert.equal(root.style.props.get('--np-cover-opacity'), '0.6');
  const rows = () => [options.coverRow.hidden, options.blurRow.hidden, options.vizRow.hidden, options.vizNote.hidden];
  for (const [id, hidden] of [
    ['cover', [false, false, true, true]], ['visualizer', [true, true, false, false]],
    ['cover-visualizer', [false, false, false, false]],
  ]) {
    chipOf(modeChips, id).click();
    assert.deepEqual(rows(), hidden);
    backgroundSwitch.checked = false;
    backgroundSwitch.dispatchEvent(new Event('change'));
    assert.equal(h.state.settings.nowPlayingBackground, 'off');
    assert.equal(h.state.settings.nowPlayingBackgroundLast, id);
    assert.ok(modeGroup.hidden && !root.classList.contains('has-backdrop'));
    assert.deepEqual(rows(), [true, true, true, true]);
    backgroundSwitch.checked = true;
    backgroundSwitch.dispatchEvent(new Event('change'));
    assert.equal(h.state.settings.nowPlayingBackground, id);
    assert.equal(root.dataset.background, id);
    assert.equal(modeGroup.hidden, false);
    assert.deepEqual(pressedOf(modeChips), [id]);
    assert.deepEqual(rows(), hidden);
  }
  for (const [input, min] of [[coverSlider, 1], [blurSlider, 0], [vizSlider, 1]]) {
    assert.equal(input.getAttribute('type'), 'range');
    assert.equal(input.getAttribute('min'), String(min));
    assert.equal(input.getAttribute('max'), '100');
  }
  const saves = [];
  const stop = h.deps.subscribe('settings-change', () => saves.push(h.state.settings.nowPlayingBackgroundBlur));
  t.after(stop);
  for (const [value, radius] of [[25, '8px'], [50, '24px'], [75, '40px']]) {
    blurSlider.value = String(value);
    blurSlider.dispatchEvent(new Event('input'));
    assert.equal(root.style.props.get('--np-background-blur'), radius);
  }
  assert.deepEqual(saves, []);
  blurSlider.dispatchEvent(new Event('change'));
  blurSlider.dispatchEvent(new Event('blur'));
  assert.deepEqual(saves, [75]);
  slide(blurSlider, 0);
  assert.equal(root.style.props.get('--np-background-blur'), '0px');
  slide(blurSlider, 75);
  assert.equal(h.state.settings.nowPlayingBackgroundBlur, 75);
  assert.equal(root.style.props.get('--np-background-blur'), '40px');
  assert.equal(options.blurReadout.textContent, '75%');
  for (const value of [1, 100, 61]) {
    slide(coverSlider, value);
    assert.equal(h.state.settings.nowPlayingCoverLevel, value);
    assert.equal(root.style.props.get('--np-cover-opacity'), String(value / 100));
    assert.equal(options.coverReadout.textContent, value + '%');
  }
  slide(vizSlider, 82);
  assert.equal(h.state.settings.nowPlayingVisualizerLevel, 82);
  assert.equal(options.vizReadout.textContent, '82%');
  options.reset.click();
  for (const [key, value] of Object.entries(NOW_PLAYING_DISPLAY_DEFAULTS)) assert.equal(h.state.settings[key], value, key);
  assert.deepEqual(pressedOf(modeChips), ['cover']);
  assert.deepEqual([coverSlider.value, blurSlider.value, vizSlider.value], ['60', '50', '35']);
  assert.equal(root.style.props.get('--np-background-blur'), '24px');
  blurSlider.value = '76';
  blurSlider.dispatchEvent(new Event('input'));
  assert.equal(root.style.props.get('--np-background-blur'), '40.64px');
  options.reset.click();
  blurSlider.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingBackgroundBlur, 'medium');
  assert.equal(root.style.props.get('--np-background-blur'), '24px');
});

test('the cover: the picture at the cover strength, the ambient tint without one, the plate behind the text either way', async (t) => {
  const bare = harness({ item: radio(), playing: true });
  t.after(() => bare.view.destroy());
  await settle();
  const { root, parts } = bare.view;
  assert.equal(root.classList.contains('has-picture'), false);
  assert.equal(parts.tint.hidden, false, 'no picture: the tint in its place');
  assert.equal(root.classList.contains('has-tint'), true);
  assert.equal(root.classList.contains('has-backdrop'), true);
  assert.ok(root.style.props.has('--np-tint-hue'));
  bare.deps.saveSettings({ nowPlayingBackground: 'visualizer' });
  assert.equal(parts.tint.hidden, true, 'no cover mode: no tint');
  assert.equal(root.classList.contains('has-backdrop'), false);

  const pictured = harness({ item: radio(), custom: 'station-image:abc:1', playing: true });
  t.after(() => pictured.view.destroy());
  await settle();
  assert.equal(pictured.view.root.classList.contains('has-picture'), true);
  assert.equal(pictured.view.parts.backdrop.hidden, false);
  assert.equal(pictured.view.parts.tint.hidden, true);
  assert.equal(pictured.view.root.classList.contains('has-backdrop'), true);
  pictured.deps.saveSettings({ nowPlayingBackground: 'off' });
  assert.equal(pictured.view.parts.backdrop.hidden, true, 'Off: no cover');
  assert.equal(pictured.view.parts.backdropImg.getAttribute('src'), 'blob:station-picture', 'kept, not loaded again');
  assert.equal(pictured.loads.length, 1);
  pictured.deps.saveSettings({ nowPlayingBackground: 'cover-visualizer' });
  assert.equal(pictured.view.parts.backdrop.hidden, false);

  // Nothing playing: nothing behind.
  const none = harness();
  t.after(() => none.view.destroy());
  assert.equal(none.view.parts.tint.hidden, true);
  assert.equal(none.view.root.classList.contains('has-backdrop'), false);
});

test('Display uses concise labels and switches Details and Wiki at once', (t) => {
  const h = harness({ item: radio(), playing: true });
  t.after(() => h.view.destroy());
  const { details, options, optionsPanel } = h.view.parts;
  const children = optionsPanel.all();
  assert.deepEqual(children.filter(el => el.tagName === 'H3').map(el => el.children[0]?.textContent || el.textContent),
    ['Background', 'Artwork', 'Display']);
  assert.deepEqual(children.filter(el => el.tagName === 'LABEL').slice(-5).map(el => el.textContent),
    ['Details', 'Song cover art', 'Wiki', 'Surprise me', 'Wide waveform']);
  assert.ok(!children.some(el => el.textContent === 'Show' || el.className === 'np-opt-desc'));
  assert.equal(options.detailsSwitch.checked, true);
  assert.equal(options.wikiSwitch.checked, true);
  assert.equal(options.songArtSwitch.checked, true);
  options.songArtSwitch.checked = false;
  options.songArtSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingSongArt, false);
  assert.equal(details.hidden, false);
  options.detailsSwitch.checked = false;
  options.detailsSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingDetails, false);
  assert.equal(details.hidden, true);
  options.wikiSwitch.checked = false;
  options.wikiSwitch.dispatchEvent(new Event('change'));
  assert.equal(h.state.settings.nowPlayingWikipedia, false);
  assert.equal(h.view.parts.wiki.hidden, true);
  assert.equal(options.wikiChange.hidden, true);
  // Changed elsewhere (a restored profile): the switches follow.
  h.deps.saveSettings({ nowPlayingDetails: true });
  assert.equal(options.detailsSwitch.checked, true);
  assert.equal(details.hidden, false);
  h.deps.saveSettings({ nowPlayingDetails: false, nowPlayingShowSurprise: true, nowPlayingWideWaveform: true });
  options.reset.click();
  assert.ok(options.detailsSwitch.checked && options.wikiSwitch.checked && options.songArtSwitch.checked);
  assert.ok(!options.showSurpriseSwitch.checked && !options.wideWaveformSwitch.checked);
});

function vizRig(t, { settings = {}, playing = true, item = radio(), reducedMotion = false } = {}) {
  const mounts = [];
  let loads = 0;
  const opened = [];
  const h = harness({
    item, playing, openMode: (mode) => opened.push(mode),
    settings: { nowPlayingBackground: 'visualizer', visualizerNoticeSeen: true, ...settings },
    extra: {
      reducedMotion: () => reducedMotion,
      visualizerLoad: async () => {
        loads += 1;
        return {
          mountVisualizer(host, options) {
            const mount = { host, options, destroyed: 0, destroy() { mount.destroyed += 1; } };
            mounts.push(mount);
            return mount;
          },
        };
      },
    },
  });
  t.after(() => h.view.destroy());
  const layer = () => h.view.root.children.find((node) => node.className === 'np-viz-bg' && !node.removed) || null;
  return { h, mounts, layer, opened, get loads() { return loads; } };
}

test('the Visualizer behind Now Playing: a layer under the scrim, a background mount on the shared slot, strength through opacity only', async (t) => {
  const r = vizRig(t, { settings: { nowPlayingVisualizerLevel: 40 } });
  const { root, parts } = r.h.view;
  const layer = r.layer();
  assert.ok(layer);
  assert.equal(layer.getAttribute('aria-hidden'), 'true');
  assert.equal(layer.inert, true);
  assert.equal(layer.style.opacity, '0.4');
  assert.equal(root.classList.contains('has-viz-bg'), true);
  assert.deepEqual(root.children.map((node) => node.className).slice(0, 4), ['np-tint', 'np-backdrop', 'np-viz-bg', 'np-scrim']);
  await settle();
  assert.equal(r.mounts.length, 1);
  assert.equal(r.mounts[0].options.background, true, 'drawn as a background');
  assert.equal(r.mounts[0].options.signal, r.h.signal, 'the tab\'s shared signal');
  assert.equal(visualizerHolder(), 'now-playing');
  parts.options.vizSlider.value = '41';
  parts.options.vizSlider.dispatchEvent(new Event('input'));
  assert.equal(r.h.state.settings.nowPlayingVisualizerLevel, 40);
  assert.equal(layer.style.opacity, '0.41');
  parts.options.vizSlider.dispatchEvent(new Event('change'));
  assert.equal(r.h.state.settings.nowPlayingVisualizerLevel, 41);
  assert.equal(layer.style.opacity, '0.41');
  assert.equal(parts.options.vizReadout.textContent, '41%');
  await settle();
  assert.equal(r.mounts.length, 1, 'not started again');
  assert.equal(r.loads, 1);
  // Cover + Visualizer keeps it; Cover alone takes it away at once.
  r.h.deps.saveSettings({ nowPlayingBackground: 'cover-visualizer' });
  assert.equal(r.layer(), layer);
  r.h.deps.saveSettings({ nowPlayingBackground: 'cover' });
  assert.equal(r.mounts[0].destroyed, 1);
  assert.equal(layer.removed, true);
  assert.equal(root.classList.contains('has-viz-bg'), false);
  assert.equal(visualizerHolder(), null);
});

test('the Visualizer behind Now Playing waits for the notice, rests for reduced motion and speech, and leaves with the tab', async (t) => {
  // The flashing-lights notice not yet accepted: nothing loads; the popover says why and opens the Visualizer.
  const gate = vizRig(t, { settings: { visualizerNoticeSeen: false } });
  await settle();
  assert.equal(gate.layer(), null);
  assert.equal(gate.loads, 0);
  const { options } = gate.h.view.parts;
  assert.equal(options.vizNoteText.textContent, NOW_PLAYING_OPTIONS_TEXT.noticeNote);
  assert.equal(options.openVisualizer.hidden, false);
  gate.h.view.parts.optionsBtn.click();
  options.openVisualizer.click();
  assert.deepEqual(gate.opened, ['visualizer']);
  assert.equal(gate.h.view.parts.optionsPanel.hidden, true);

  const reduced = vizRig(t, { reducedMotion: true });
  await settle();
  assert.equal(reduced.layer(), null);
  assert.equal(reduced.loads, 0);
  assert.equal(reduced.h.view.parts.options.vizNoteText.textContent, NOW_PLAYING_OPTIONS_TEXT.reducedMotionNote);
  assert.equal(reduced.h.view.parts.options.openVisualizer.hidden, true);

  const speech = vizRig(t, { item: radio({ tags: ['talk radio'] }) });
  await settle();
  assert.equal(speech.layer(), null);

  const quiet = vizRig(t, { playing: false });
  await settle();
  assert.equal(quiet.layer(), null);

  // Playing: shown; the tab left for the Library: everything goes at once.
  const r = vizRig(t);
  await settle();
  assert.equal(r.h.view.parts.options.vizNote.hidden, true);
  assert.equal(quiet.h.view.parts.options.vizNote.hidden, false);
  assert.equal(speech.h.view.parts.options.vizNoteText.textContent, NOW_PLAYING_OPTIONS_TEXT.playbackNote);
  assert.equal(r.mounts.length, 1);
  const subscribed = r.h.bus.count();
  r.h.state.mode = 'library';
  r.h.bus.emit('mode-change', 'library');
  assert.equal(r.mounts[0].destroyed, 1);
  assert.equal(r.layer(), null);
  assert.ok(r.h.bus.count() < subscribed, 'the backdrop\'s own listeners are gone');
  assert.equal(visualizerHolder(), null);
});

test('the sound stops behind Now Playing: the layer waits out the grace on the tab\'s timer, and destroy clears it', async (t) => {
  const r = vizRig(t);
  await settle();
  r.h.state.playing = false;
  r.h.bus.emit('playing-change', false);
  assert.equal(r.mounts[0].destroyed, 0, 'not at once');
  const grace = [...r.h.timers].find((timer) => timer.ms === 3000);
  assert.ok(grace, 'the grace wait on the tab\'s timer');
  r.h.view.destroy();
  assert.equal(r.mounts[0].destroyed, 1);
  assert.equal(r.h.timers.size, 0, 'no timer left');
  assert.equal(r.h.bus.count(), 0);
});

test('the styles: the bottom Surprise bar, the options button, the plate, and the options sheet loaded apart', async () => {
  const css = await read('src/styles/now-playing.css');
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.match(css, /\.np-root \{[^}]*display: flex;\s*flex-direction: column;/);
  assert.match(css, /\.np-scroll \{[^}]*flex: 1 1 auto;\s*min-height: 0;/);
  assert.match(css, /\.np-surprise \{[^}]*border-top: 1px solid var\(--border\);[^}]*border-bottom: 0;/);
  assert.match(css, /\.np-surprise \{[^}]*height: var\(--np-surprise-h\);/);
  assert.match(css, /\.np-surprise-area \{[^}]*flex-wrap: wrap;[^}]*min-width: 0;[^}]*max-height: 100%;[^}]*overflow-y: auto;/);
  assert.match(css, /#view-host\[data-mode="now-playing"\] ~ #video-dock:not\(:fullscreen\) \{[^}]*--np-dock-offset: calc\(var\(--wide-waveform-h, 0px\) \+ var\(--np-surprise-h, 0px\)\);[^}]*bottom: calc\(var\(--np-dock-bottom\) \+ var\(--video-gap\)\);/);
  assert.match(css, /\.np-options-btn \{[^}]*position: absolute;\s*top: 10px;\s*right: 12px;\s*z-index: 3;[^}]*width: 32px;\s*height: 32px;/);
  assert.match(css, /\.np-backdrop \{[^}]*opacity: var\(--np-cover-opacity, 0\.6\);/);
  assert.match(css, /\.np-info \{[^}]*padding: [^;]+;\s*border-radius: [^;]+;/, 'the plate never moves the layout');
  const source = await readNowPlayingSource();
  assert.match(source, /import\('\.\.\/styles\/now-playing-options\.css'\)\.catch\(\(\) => \{\}\);/);
  const sheet = await read('src/styles/now-playing-options.css');
  assert.match(sheet, /\.np-options \{[^}]*position: absolute;/);
  assert.doesNotMatch(sheet, /backdrop-filter/);
});

test('Issue 10: floating video and drawer travel cannot resize the wide Now Playing grid or force scrolling', async () => {
  const css = await read('src/styles/now-playing.css');
  const rules = cssRules(css);
  const stacked = '@container np (max-width: 760px)';
  for (const { media, selectors, decls } of rules) {
    if (media === stacked) continue;
    for (const selector of selectors) {
      if (!/\.np-(?:root|scroll|layout|art|info|meter|wiki)\b/.test(selector)) continue;
      assert.doesNotMatch(selector, /has-video|video-large|is-mpv|video-switching|data-video-clearance/);
      for (const value of decls.values()) assert.doesNotMatch(value, /var\(--video-/, selector);
      for (const axis of ['overflow', 'overflow-x', 'overflow-y']) {
        assert.notEqual(decls.get(axis), 'scroll', selector);
      }
    }
  }
  // The grid loses the interpolated drawer height. Cancel it for the loaded
  // wide tab, including the two-row footer, without changing the drawer.
  assert.match(css, /@media \(width > 760px\) \{\s*#app\.has-player:not\(\.player-collapsed\) \.np-root\[data-state="playing"\] \{\s*height: calc\(100% \+ var\(--player-h\) - var\(--np-drawer-h, 74px\)\);\s*max-height: 100%;/);
  assert.match(css, /#app\.player-stacked \{ --np-drawer-h: 120px; \}/);
  assert.match(css, /#app\.has-capture-only \{ --np-drawer-h: 72px; \}/);
  assert.doesNotMatch(css, /#app\.has-video[^{}]*\.np-surprise/);
  assert.match(css, /@container np-details \(width >= 30em\) \{[^{}]*\.np-facts \{\s*grid-template-columns: repeat\(2, max-content minmax\(0, 1fr\)\);/);
});

test('Now Playing shrinks the Wiki body first and contains short-window overflow inside the rounded card', async () => {
  const css = await read('src/styles/now-playing.css');
  const wide = css.match(/@container np \(width > 760px\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(wide, 'wide container block exists');
  const infoRule = wide.match(/\.np-info \{([^}]*)\}/)?.[1];
  assert.ok(infoRule, '.np-info rule in wide container exists');
  assert.match(infoRule, /max-height: 100%;/);
  assert.match(infoRule, /min-height: 0;/);
  assert.match(infoRule, /overflow-y: auto;/);
  assert.match(infoRule, /overscroll-behavior: contain;/);
  assert.match(wide, /\.np-art \{[^}]*max-width: max\(0px, calc\(100cqh - var\(--np-surprise-h, 0px\) - var\(--wide-waveform-h, 0px\)/);
  assert.match(wide, /\.np-wiki > \.np-wiki-body \{\s*flex: 0 1 auto;\s*min-height: 4\.5em;/);
  assert.match(css, /\.np-meter\[hidden\] \{ display: none; \}/);
});

/* ---------------- Embedded pictures (issue #6) ---------------- */

test('Now Playing pages through a file\'s embedded pictures with quiet arrows and a counter', async (t) => {
  const book = (id) => makeComputerItem({ id, kind: 'audio', ext: 'm4b', title: id, has_cover: true });
  const counts = new Map([['book-one', 3], ['book-two', 1]]);
  const pending = [];
  const h = harness({
    item: book('book-one'),
    loadImage(_img, source, { signal, keepObjectUrl, onArtCount }) {
      return new Promise((resolve) => {
        pending.push({
          source,
          signal,
          finish(url) {
            onArtCount?.(counts.get(source.split('/').pop().split('?')[0]) || 0);
            keepObjectUrl(url);
            resolve();
          },
        });
      });
    },
  });
  t.after(() => h.view.destroy());
  t.mock.method(URL, 'revokeObjectURL', () => {});
  const { art, artImg, artPrev, artNext, artCounter } = h.view.parts;
  const shown = () => !artPrev.hidden && !artNext.hidden && !artCounter.hidden;
  const base = '/api/v1/computer/art/book-one?size=large';

  // The buttons are real, named buttons; the picture box is no longer hidden from assistive tech.
  assert.equal(art.getAttribute('aria-hidden'), null);
  assert.equal(h.view.parts.artInitials.getAttribute('aria-hidden'), 'true');
  assert.deepEqual([artPrev.tagName, artPrev.getAttribute('type'), artPrev.getAttribute('aria-label')],
    ['BUTTON', 'button', 'Previous embedded image']);
  assert.deepEqual([artNext.tagName, artNext.getAttribute('type'), artNext.getAttribute('aria-label')],
    ['BUTTON', 'button', 'Next embedded image']);
  assert.equal(art.children.includes(artPrev) && art.children.includes(artNext) && art.children.includes(artCounter), true);
  assert.equal(shown(), false, 'nothing shows before the count is known');

  assert.equal(pending[0].source, base);
  pending[0].finish('blob:one-0');
  await settle();
  assert.equal(shown(), true);
  assert.equal(art.classList.contains('has-art-nav'), true);
  assert.equal(artCounter.textContent, '1 / 3');
  assert.equal(artImg.getAttribute('src'), 'blob:one-0');

  artNext.click();
  assert.equal(artCounter.textContent, '2 / 3');
  assert.equal(pending[1].source, `${base}&index=1`);
  pending[1].finish('blob:one-1');
  await settle();
  assert.equal(artImg.getAttribute('src'), 'blob:one-1');
  assert.equal(h.view.parts.backdropImg.getAttribute('src'), 'blob:one-1', 'the backdrop follows the picture');

  // Quick clicks: the request still on its way is aborted and never shown.
  artNext.click();
  artNext.click();
  assert.equal(artCounter.textContent, '1 / 3', 'wraps from the last picture to the first');
  assert.equal(pending[2].source, `${base}&index=2`);
  assert.equal(pending[2].signal.aborted, true);
  assert.equal(pending[3].source, base);
  pending[2].finish('blob:stale');
  pending[3].finish('blob:one-0b');
  await settle();
  assert.equal(artImg.getAttribute('src'), 'blob:one-0b');

  artPrev.click();
  assert.equal(artCounter.textContent, '3 / 3', 'wraps backwards to the last picture');
  assert.equal(pending[4].source, `${base}&index=2`);

  // Another track: back to its first picture at once, the old request aborted, no arrows for one picture.
  h.state.item = book('book-two');
  h.bus.emit('current-item', h.state.item);
  assert.equal(pending[4].signal.aborted, true);
  assert.equal(shown(), false);
  assert.equal(pending[5].source, '/api/v1/computer/art/book-two?size=large');
  pending[5].finish('blob:two');
  await settle();
  assert.equal(shown(), false);
  assert.equal(art.classList.contains('has-art-nav'), false);
  artNext.click();
  assert.equal(pending.length, 6, 'the hidden arrows do nothing');

  // Coming back starts again at the first picture.
  h.state.item = book('book-one');
  h.bus.emit('current-item', h.state.item);
  assert.equal(pending[6].source, base);
  pending[6].finish('blob:one-again');
  await settle();
  assert.equal(artCounter.textContent, '1 / 3');

  // Radio has no embedded pictures: no arrows.
  h.state.item = radio();
  h.bus.emit('current-item', h.state.item);
  await settle();
  assert.equal(shown(), false);
  assert.equal(artCounter.textContent, '');
});

test('the embedded picture arrows are quiet until hover or focus and hidden buttons take no room', async () => {
  const css = await read('src/styles/now-playing.css');
  const block = (selector) => {
    const found = cssRules(css).find(({ media, selectors }) => !media && selectors.includes(selector));
    assert.ok(found, selector);
    return Object.fromEntries(found.decls);
  };
  assert.equal(block('.np-art-nav').opacity, '0');
  assert.equal(block('.np-art-nav').position, 'absolute');
  assert.equal(block('.np-art-counter').opacity, '0');
  assert.equal(block('.np-art-counter')['pointer-events'], 'none');
  assert.equal(block('.np-art-nav[hidden]').display, 'none');
  assert.equal(block('.np-art-counter[hidden]').display, 'none');
  for (const selector of ['.np-art:hover > .np-art-nav', '.np-art:focus-within > .np-art-nav',
    '.np-art:hover > .np-art-counter', '.np-art:focus-within > .np-art-counter']) {
    assert.equal(block(selector).opacity, '1', selector);
  }
  assert.match(block('.np-art-nav:focus-visible').outline, /2px solid/);
});

test('Wikipedia releases reserved space on missing, interrupted, failed and stalled lookups', async (t) => {
  const calls = [];
  const h = harness({ item: RADIO, extra: {
    fetchWikipedia(_, { signal }) {
      const call = { signal, ...Promise.withResolvers() };
      calls.push(call);
      return call.promise;
    },
  } });
  t.after(() => h.view.destroy());
  const { wiki, wikiBody, options, wikiEditor, wikiInput, wikiSave } = h.view.parts;
  const change = title => {
    h.state.item = { ...RADIO, id: title, title };
    h.bus.emit('current-item');
  };
  const collapsed = () => {
    assert.equal(wiki.hidden, true);
    assert.equal(wiki.classList.contains('is-pending'), false);
    assert.equal(wiki.classList.contains('is-leaving'), false);
    assert.equal(wikiBody.children.length, 0);
  };
  const article = { title: 'Artist', paragraphs: ['An introduction.'] };
  calls.at(-1).resolve(article);
  await settle();
  assert.equal(wiki.hidden, false);
  change('Second');
  assert.equal(wikiBody.children[0].textContent, article.paragraphs[0]);
  const old = calls.at(-1);
  change('Third');
  assert.ok(old.signal.aborted);
  const sameTopic = calls.at(-1);
  const sameTopicTimer = [...h.timers].find(timer => timer.ms === 8000);
  h.state.item = { ...h.state.item, id: 'another-station-with-the-same-name' };
  h.bus.emit('current-item');
  assert.ok(sameTopic.signal.aborted);
  assert.equal(h.timers.has(sameTopicTimer), false);
  calls.at(-1).resolve(null);
  await settle();
  [...h.timers].find(timer => timer.ms === 260).fn();
  old.resolve(article);
  await settle();
  collapsed();
  change('Fourth');
  collapsed();
  calls.at(-1).resolve({ title: 'Blank', paragraphs: [' ', '\n', null] });
  await settle();
  collapsed();
  for (const name of ['AbortError', 'TimeoutError', 'Error']) {
    change(name);
    calls.at(-1).reject(Object.assign(new Error(), { name }));
    await settle();
    collapsed();
  }
  change('Returns');
  calls.at(-1).resolve(article);
  await settle();
  change('Stalls');
  [...h.timers].find(timer => timer.ms === 8000).fn();
  assert.ok(calls.at(-1).signal.aborted);
  calls.at(-1).resolve(article);
  await settle();
  collapsed();
  change('Last');
  calls.at(-1).resolve(article);
  await settle();
  const count = calls.length;
  change('Unknown');
  assert.equal(calls.length, count);
  collapsed();

  change('Editor Station');
  const automaticRequest = calls.at(-1);
  const automaticTimeout = [...h.timers].find(timer => timer.ms === 8000);
  h.view.optionsPopover.open({ focus: false });
  options.wikiChange.click();
  assert.equal(wikiEditor.hidden, false);
  wikiInput.value = 'Example Station';
  wikiEditor.dispatchEvent(new Event('submit', { cancelable: true }));
  const editorTimeout = [...h.timers].filter(timer => timer.ms === 8000).at(-1);
  assert.equal(wikiSave.disabled, true);
  editorTimeout.fn();
  assert.ok(calls.at(-1).signal.aborted);
  assert.equal(wikiSave.disabled, false);
  assert.equal(wikiEditor.hidden, false);
  wikiEditor.dispatchEvent(new Event('submit', { cancelable: true }));
  const editorRequest = calls.at(-1);
  const pendingTimeout = [...h.timers].filter(timer => timer.ms === 8000).at(-1);
  h.view.destroy();
  assert.ok(automaticRequest.signal.aborted);
  assert.ok(editorRequest.signal.aborted);
  assert.equal(h.timers.has(automaticTimeout), false);
  assert.equal(h.timers.has(pendingTimeout), false);
  automaticTimeout.fn();
  pendingTimeout.fn();
  automaticRequest.resolve(article);
  editorRequest.resolve(article);
  await settle();
  collapsed();
});

test('artwork follows the station favorite across entry points and ignores station announcements', () => {
  for (const source of ['radio-browser', 'playlist', 'iptv-org']) {
    const item = radio({ source, subtitle: 'Evening Jazz' });
    const located = [];
    const h = harness({ item, playing: true, favorite: true, names: new Map([[item.id, 'My Jazz']]),
      extra: { locatePlaying: entry => located.push(entry) } });
    const { artLocate, fav, songStarBtn } = h.view.parts;
    for (const title of ['My Jazz - Live', 'Jazz FM Radio', 'Evening Jazz', 'https://jazz.example/live', 'jazz.example']) {
      h.state.nowPlaying = { itemId: item.id, title };
      h.bus.emit(NOW_PLAYING_EVENT, h.state.nowPlaying);
      assert.equal(songStarBtn.hidden, true, title);
    }
    assert.equal(artLocate.title, 'Show in Favorites');
    artLocate.click();
    fav.click();
    assert.equal(h.state.favorites.size, 0);
    assert.equal(fav.getAttribute('aria-pressed'), 'false');
    assert.equal(artLocate.title, 'Show in Library');
    artLocate.click();
    assert.deepEqual(located, [item, item]);
    h.state.favorites.add(item.id);
    h.bus.emit('favorites-change');
    assert.equal(fav.getAttribute('aria-pressed'), 'true');
    h.view.destroy();
  }
});

test('Now Playing artwork locates a saved playlist and leaves the picture arrows independent', async t => {
  const { resetPlaylistCacheForTests, loadPlaylists } = await import('../src/lib/playlists.js');
  await resetPlaylistCacheForTests();
  const item = radio({ source: 'playlist', id: 'playlist:1' });
  await loadPlaylists(async () => ({ playlists: [{ id: 'list', name: 'News', items: [item] }] }));
  const located = [];
  const h = harness({ item, playing: true, extra: { locatePlaying: entry => located.push(entry) } });
  t.after(() => { h.view.destroy(); return resetPlaylistCacheForTests(); });
  const { artLocate, artPrev, artNext } = h.view.parts;
  assert.equal(artLocate.getAttribute('aria-label'), 'Show in My Playlists');
  artLocate.click();
  artPrev.click();
  artNext.click();
  h.state.item = makeComputerItem({ id: 'drop', kind: 'audio', ephemeral: true });
  h.bus.emit('current-item', h.state.item);
  assert.equal(artLocate.hidden, true);
  assert.deepEqual(located, [item]);
});

test('an old clipboard completion cannot mark a newly announced song as copied', async t => {
  const write = Promise.withResolvers();
  const h = harness({ item: radio(), title: 'First song', clipboard: { writeText: () => write.promise } });
  t.after(() => h.view.destroy());
  const { copyBtn, copyStatus } = h.view.parts;
  copyBtn.click();
  h.state.nowPlaying = { ...h.state.nowPlaying, title: 'Second song' };
  h.bus.emit(NOW_PLAYING_EVENT);
  write.resolve();
  await settle();
  assert.equal(copyBtn.textContent, COPY_SONG_LABEL);
  assert.equal(copyStatus.textContent, '');
});
