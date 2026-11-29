import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_NEXT_OPTIONS, createAutoAdvanceTimer, createShuffleBag, formatCountdown, normalizeAutoNextSeconds,
} from '../src/lib/auto-advance.js';
import {
  clearComputerQueue, computerQueueState, isComputerShuffle, onComputerShuffleChange,
  playComputerEntries, setComputerQueue, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { computerStops } from '../src/modes/tuner-media.js';
import { mountSurprise } from '../src/modes/now-playing-surprise.js';
import { FakeNodeEl } from './helpers/visualizer-fakes.js';

function fakeDocument() {
  return {
    createElement(tag) {
      const node = new FakeNodeEl(tag);
      const classes = new Set();
      node.classList = {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (name, force) => {
          const on = force === undefined ? !classes.has(name) : Boolean(force);
          if (on) classes.add(name); else classes.delete(name);
          return on;
        },
        contains: (name) => classes.has(name),
      };
      node.replaceChildren = (...kids) => {
        node.children = [];
        for (const kid of kids) node.appendChild(kid);
      };
      return node;
    },
  };
}

function makeBus() {
  const listeners = new Map();
  return {
    subscribe(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    emit(event, payload) {
      for (const fn of [...(listeners.get(event) || [])]) fn(payload);
    },
  };
}

test('createShuffleBag cycles through every item without immediate repeats', () => {
  const bag = createShuffleBag({ random: () => 0 });
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const visited = [];
  let current = 0;
  for (let i = 0; i < 3; i++) {
    current = bag.pickIndex(items, current);
    visited.push(items[current].id);
  }
  assert.deepEqual(visited, ['b', 'c', 'd']);
  // Next cycle starts fresh without repeating 'd'.
  const next = bag.pickIndex(items, current);
  assert.notEqual(items[next].id, 'd');
});

test('createAutoAdvanceTimer counts down while running, pauses cleanly, and triggers at zero', () => {
  let intervalCb = null;
  let cleared = 0;
  let triggers = 0;
  const ticks = [];
  const timer = createAutoAdvanceTimer({
    onTrigger: () => { triggers += 1; },
    onTick: (rem) => ticks.push(rem),
    setTimer: (fn) => { intervalCb = fn; return 42; },
    clearTimer: () => { cleared += 1; intervalCb = null; },
  });

  assert.equal(normalizeAutoNextSeconds(120), 120);
  assert.equal(normalizeAutoNextSeconds(999), 0);
  assert.equal(formatCountdown(125), '2:05');
  assert.ok(AUTO_NEXT_OPTIONS.some(([s]) => s === 30));

  timer.setIntervalSeconds(30);
  assert.equal(timer.active, false);
  timer.setRunning(true);
  assert.equal(timer.active, true);
  assert.equal(timer.remainingSeconds, 30);

  intervalCb();
  assert.equal(timer.remainingSeconds, 29);
  timer.setRunning(false);
  assert.equal(timer.active, false);
  assert.equal(cleared, 1);

  timer.setRunning(true);
  assert.equal(timer.remainingSeconds, 29);
  for (let i = 0; i < 29; i++) intervalCb();
  assert.equal(triggers, 1);
  assert.equal(timer.active, false);

  timer.destroy();
  assert.equal(timer.active, false);
});

test('setComputerShuffle reorders an active queue in-place and restores original order when turned off', async (t) => {
  t.after(() => {
    setComputerShuffle(false);
    clearComputerQueue();
  });
  const entries = ['a', 'b', 'c', 'd'].map((id) => ({ id, kind: 'audio', title: id.toUpperCase() }));
  const events = [];
  const off = onComputerShuffleChange((on) => events.push(on));
  t.after(off);

  let lastQueue = null;
  const play = async (_item, opts) => {
    lastQueue = opts.computerQueue;
    setComputerQueue(opts.computerQueue);
  };

  await playComputerEntries(entries, 1, { play });
  assert.equal(isComputerShuffle(), false);
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['a', 'b', 'c', 'd']);
  assert.equal(computerQueueState().index, 1);

  setComputerShuffle(true, { random: () => 0 });
  assert.equal(isComputerShuffle(), true);
  assert.equal(computerQueueState().entries[0].id, 'b');
  assert.equal(computerQueueState().index, 0);
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['b', 'c', 'd', 'a']);

  setComputerShuffle(false);
  assert.equal(isComputerShuffle(), false);
  assert.deepEqual(computerQueueState().entries.map((e) => e.id), ['a', 'b', 'c', 'd']);
  assert.equal(computerQueueState().index, 1);
  assert.deepEqual(events, [true, false]);
  assert.ok(lastQueue);
});

test('Tuner Music band supports both Albums and All songs views and shares album artwork IDs', () => {
  const items = [
    { id: '1', kind: 'audio', title: 'Alpha', artist: 'Band A', album: 'Record 1', has_cover: true },
    { id: '2', kind: 'audio', title: 'Beta', artist: 'Band A', album: 'Record 1', has_cover: true },
    { id: '3', kind: 'audio', title: 'Gamma', artist: 'Band B', album: 'Record 2', has_cover: true },
  ];
  const albums = computerStops(items, 'music', { musicView: 'albums' });
  assert.equal(albums.stations.length, 2);
  const songs = computerStops(items, 'music', { musicView: 'songs' });
  assert.equal(songs.stations.length, 3);
  assert.deepEqual(songs.stations.map((s) => s.title), ['Alpha', 'Beta', 'Gamma']);
  // Alpha and Beta share Record 1's cached artEntryId ('1').
  assert.equal(songs.stations[0]._extra.computer.id, songs.stations[1]._extra.computer.id);
});

test('Now Playing discovery auto-skips failed or stalled stations and keeps Play-for timer running', async (t) => {
  const doc = fakeDocument();
  const host = doc.createElement('div');
  const bus = makeBus();
  let intervalCb = null;
  const timeouts = new Map();
  let nextTimeoutId = 1;
  const played = [];
  let current = null;
  let playing = false;
  const dead = { id: 'radio:dead', source: 'radio-browser', type: 'radio', title: 'Dead Station' };
  const slow = { id: 'radio:slow', source: 'radio-browser', type: 'radio', title: 'Slow Station' };
  const good = { id: 'radio:good', source: 'radio-browser', type: 'radio', title: 'Good Station' };

  const view = mountSurprise(host, {
    doc,
    subscribe: bus.subscribe,
    getMode: () => 'now-playing',
    getSettings: () => ({ enabledSources: { 'radio-browser': true }, nowPlayingSurprise: true }),
    getCurrentItem: () => current,
    isPlaying: () => playing,
    getFavorites: () => [],
    random: async () => [dead, slow, good],
    play: async (item) => {
      played.push(item);
      current = item;
      playing = false;
      bus.emit('current-item', item);
    },
    playbackActionCount: () => 0,
    randomNumber: () => 0,
    setIntervalTimer: (fn) => { intervalCb = fn; return 7; },
    clearIntervalTimer: () => { intervalCb = null; },
    setTimeoutTimer: (fn, ms) => {
      const id = nextTimeoutId++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeoutTimer: (id) => { timeouts.delete(id); },
    connectTimeoutMs: 6_000,
  });
  t.after(() => view.destroy());

  const [typeGroup, , timingGroup] = host.children;
  // All four type buttons start active by default.
  assert.equal(typeGroup.children[0].getAttribute('aria-pressed'), 'true');
  const [, timerSelect, nextBtn, countdown] = timingGroup.children;

  // Enable 30 sec Play-for timer and start discovery -> picks dead first.
  timerSelect.value = '30';
  timerSelect.dispatchEvent(new Event('change'));
  nextBtn.dispatchEvent(new Event('click'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(played.at(-1).id, 'radio:dead');

  // Dead station fails immediately -> schedules fast auto-skip to slow (skipping dead!).
  bus.emit('playback-failed', { item: dead, message: 'Stream unavailable' });
  const skipEntry = [...timeouts.values()].find((entry) => entry.ms < 1000);
  assert.ok(skipEntry, 'fast skip timer scheduled on playback failure');
  skipEntry.fn();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(played.at(-1).id, 'radio:slow');

  // Slow station hangs -> 6s connect watchdog triggers auto-skip to good (skipping dead and slow!).
  const connectEntry = [...timeouts.values()].find((entry) => entry.ms === 6_000);
  assert.ok(connectEntry, '6s connect watchdog armed');
  connectEntry.fn();
  const skipEntry2 = [...timeouts.values()].find((entry) => entry.ms < 1000);
  assert.ok(skipEntry2);
  skipEntry2.fn();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(played.at(-1).id, 'radio:good');

  // Good station starts playing -> watchdog clears and Play-for countdown runs cleanly!
  playing = true;
  bus.emit('playing-change', true);
  assert.equal(countdown.hidden, false);
  assert.equal(countdown.textContent, 'Next in 0:30');
  assert.equal(typeof intervalCb, 'function');
});

test('Now Playing discovery counts down with Play for timer, triggers next pick, and supports favorites', async (t) => {
  const doc = fakeDocument();
  const host = doc.createElement('div');
  const bus = makeBus();
  let intervalCb = null;
  const played = [];
  let current = { id: 'radio:1', source: 'radio-browser', type: 'radio', title: 'Station 1' };
  let playing = true;
  const favorites = [
    current,
    { id: 'radio:2', source: 'radio-browser', type: 'radio', title: 'Station 2' },
    { id: 'radio:3', source: 'radio-browser', type: 'radio', title: 'Station 3' },
  ];

  const view = mountSurprise(host, {
    doc,
    subscribe: bus.subscribe,
    getMode: () => 'now-playing',
    getSettings: () => ({ enabledSources: { 'radio-browser': true }, nowPlayingSurprise: true }),
    getCurrentItem: () => current,
    isPlaying: () => playing,
    getFavorites: () => favorites,
    random: async () => [current, favorites[1]],
    play: async (item) => {
      played.push(item);
      current = item;
      bus.emit('current-item', item);
    },
    playbackActionCount: () => 0,
    randomNumber: () => 0,
    setIntervalTimer: (fn) => { intervalCb = fn; return 7; },
    clearIntervalTimer: () => { intervalCb = null; },
  });
  t.after(() => view.destroy());

  const [, filterGroup, timingGroup] = host.children;
  const [, , sourceSelect] = filterGroup.children;
  const [, timerSelect, nextBtn, countdown] = timingGroup.children;

  assert.ok(sourceSelect.children.some((opt) => opt.value === 'favorites'));
  assert.equal(nextBtn.hidden, false);

  // Selecting 30 sec starts countdown while playing.
  timerSelect.value = '30';
  timerSelect.dispatchEvent(new Event('change'));
  assert.equal(countdown.hidden, false);
  assert.equal(countdown.textContent, 'Next in 0:30');
  assert.equal(typeof intervalCb, 'function');

  // Tick down to zero -> discovers next station (skipping current radio:1 -> picks radio:2).
  for (let i = 0; i < 30; i++) intervalCb();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(played.length, 1);
  assert.equal(played[0].id, 'radio:2');

  // Switching to My favorites picks from favorites without network.
  sourceSelect.value = 'favorites';
  sourceSelect.dispatchEvent(new Event('change'));
  nextBtn.dispatchEvent(new Event('click'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(played.length, 2);
  assert.notEqual(played[1].id, 'radio:2');

  // Pausing stops the countdown.
  playing = false;
  bus.emit('playing-change', false);
  assert.equal(intervalCb, null);
  assert.equal(countdown.hidden, true);
});
