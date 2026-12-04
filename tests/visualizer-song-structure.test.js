import test from 'node:test';
import assert from 'node:assert/strict';

import { createMusicFeatures } from '../src/visualizer/music-features.js';
import { createMusicalClock } from '../src/visualizer/musical-clock.js';
import {
  SONG_DROP_COOLDOWN_BARS, createSongStructure, createStructureDetector,
} from '../src/visualizer/structure.js';
import { createReactorBridge } from '../src/visualizer/reactor.js';
import { play, signalFrames, song } from './helpers/song-sim.js';

/* Song structure on the musical clock, on synthetic songs (helpers/
   song-sim.js): builds (dynamic and loudness-flat masters), drumless
   breakdowns, drops on any beat, section changes, and nothing on a steady
   groove, speech or silence. */

const RATES = [{ fps: 30 }, { fps: 60 }, { fps: 45, jitter: 0.35 }];
const rateName = ({ fps, jitter }) => (jitter ? `${fps} fps jittered` : `${fps} fps`);

/** Runs a song through features, clock and structure. Returns the events
 *  (time of each step() result but phrases) and what `each` gathered. */
function listen(track, { fps = 60, jitter = 0, seconds = track.duration, each = null, during = null } = {}) {
  const features = createMusicFeatures();
  const clock = createMusicalClock();
  const structure = createSongStructure();
  const events = [];
  play(track, {
    fps,
    jitter,
    seconds,
    each(now, dt, frame) {
      during?.(now, clock, structure);
      const read = features.step(now, frame.analysis, frame.levelDb);
      clock.step(now, dt, read);
      structure.advance(now, clock, read);
      const event = structure.step();
      if (event && event !== 'phrase') events.push({ event, now, lift: structure.state.lift, beatInBar: clock.state.beatInBar });
      each?.(now, clock.state, structure);
    },
  });
  return { events, clock, structure };
}

const drops = (events) => events.filter((entry) => entry.event === 'drop');
const sections = (events) => events.filter((entry) => entry.event === 'section');

/** How late a drop is, in beats, after the analyser shows its landing. */
const lateBeats = (at, track, landing) => (at - (landing + track.latency)) / track.beatS;

test('a 4-bar build then the drop, on a dynamic and on a loudness-flat master', () => {
  for (const flat of [false, true]) {
    for (const rate of RATES) {
      const track = song({ bpm: 128, flat, sections: [{ kind: 'groove', bars: 16 }, { kind: 'build', bars: 4 }, { kind: 'drop', bars: 12 }] });
      const label = `${flat ? 'flat' : 'dynamic'}, ${rateName(rate)}`;
      const buildFrom = track.startOf(1);
      const dropAt = track.startOf(2);
      let building = false;
      let amount = 0;
      let armedAtDrop = false;
      let glowLater = Number.NaN;
      const { events, structure } = listen(track, {
        ...rate,
        each: (now, clock, song) => {
          if (now > buildFrom && now < dropAt) {
            building ||= song.building;
            amount = Math.max(amount, song.buildAmount);
            assert.ok(song.state.tension >= 0 && song.state.tension <= 1);
          }
          if (now < dropAt && now > dropAt - 0.1) armedAtDrop = song.armed;
          if (now > dropAt + 0.5 && now < dropAt + 1) assert.equal(song.state.sectionState, 'drop', label);
          if (Number.isNaN(glowLater) && now > dropAt + 4 * 4 * track.beatS) glowLater = song.state.dropGlow;
        },
      });
      assert.ok(building, `${label}: noticed the build`);
      assert.ok(amount > 0, `${label}: build amount ${amount}`);
      assert.ok(armedAtDrop, `${label}: armed for the drop`);
      const found = drops(events);
      assert.equal(found.length, 1, `${label}: ${found.map((entry) => entry.now.toFixed(2))}`);
      const late = lateBeats(found[0].now, track, dropAt);
      assert.ok(late >= 0 && late <= 0.6, `${label}: ${late.toFixed(2)} beats after it landed`);
      assert.equal(structure.stats.builds, 1);
      assert.equal(structure.state.dropCount, 1);
      assert.ok(glowLater > 0.4 && glowLater < 0.6, `${label}: half the glow left 4 bars on (${glowLater})`);
      assert.equal(structure.state.dropGlow, 0, 'gone after 8 bars');
    }
  }
});

test('a drumless 16-bar breakdown is held all through (the clock coasting), then the drop', () => {
  for (const rate of RATES) {
    const track = song({ bpm: 126, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 16 }, { kind: 'drop', bars: 12 }] });
    const label = rateName(rate);
    const breakFrom = track.startOf(1);
    const dropAt = track.startOf(2);
    let held = 0;
    let inside = 0;
    let coasting = 0;
    let unarmed = 0;
    const { events, structure } = listen(track, {
      ...rate,
      each: (now, clock, song) => {
        // (From the end of its first bar: a breakdown is a bar long first.)
        if (now > breakFrom + 4 * track.beatS + 0.2 && now < dropAt) {
          inside += 1;
          if (song.state.sectionState === 'breakdown') held += 1;
          if (clock.clockState === 'coasting') coasting += 1;
          if (!song.armed) unarmed += 1;
        }
      },
    });
    assert.equal(held, inside, `${label}: held ${held} of ${inside} frames`);
    assert.ok(coasting > inside / 2, `${label}: the clock coasted`);
    assert.equal(unarmed, 0, `${label}: armed all through`);
    const found = drops(events);
    assert.equal(found.length, 1, label);
    const late = lateBeats(found[0].now, track, dropAt);
    assert.ok(late >= 0 && late <= 0.6, `${label}: ${late.toFixed(2)} beats late`);
    assert.equal(structure.stats.breaks, 1);
  }
});

test('a drop is heard on any beat of the bar, not only on Beat 1, and moves Beat 1 and the phrase to it', () => {
  for (const extraBeats of [0, 1, 2, 3]) {
    for (const flat of [false, true]) {
      const track = song({ bpm: 124, flat, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 16, extraBeats }, { kind: 'drop', bars: 12 }] });
      const label = `landing on beat ${extraBeats + 1}${flat ? ', flat' : ''}`;
      const dropAt = track.startOf(2);
      let afterDrop = null;
      const { events } = listen(track, {
        fps: 60,
        each: (now, clock) => {
          if (!afterDrop && now > dropAt + 2.5 * track.beatS && now < dropAt + 3 * track.beatS) {
            // The beat the drop landed on is now Beat 1 of bar 1 of a phrase
            // (looked at in the middle of the third beat from it).
            const sinceDrop = Math.floor((now - dropAt) / track.beatS);
            afterDrop = { beatInBar: clock.beatInBar, barInPhrase: clock.barInPhrase, sinceDrop };
          }
        },
      });
      const found = drops(events);
      assert.equal(found.length, 1, `${label}: ${found.map((entry) => entry.now.toFixed(2))}`);
      const late = lateBeats(found[0].now, track, dropAt);
      assert.ok(late >= 0 && late <= 0.6, `${label}: ${late.toFixed(2)} beats late`);
      assert.equal(afterDrop.beatInBar, (afterDrop.sinceDrop % 4) + 1, `${label}: Beat 1 on the drop`);
      assert.equal(afterDrop.barInPhrase, 1, `${label}: bar 1 of the phrase`);
    }
  }
});

test('the old detector judged a drop only near its bar line; this one does not', () => {
  // The return on the third beat of a bar: the old one misses it by design.
  const old = createStructureDetector();
  let oldDrops = 0;
  for (let frame = 0; frame < 64 * 2 * 60; frame += 1) {
    const beats = frame / 30;
    const bar = Math.floor(beats / 4);
    const level = bar < 8 ? -10 : (bar < 12 || (bar === 12 && beats - bar * 4 < 2) ? -26 : -10);
    if (old.step(beats, level) === 'drop') oldDrops += 1;
  }
  assert.equal(oldDrops, 0);
  const track = song({ bpm: 120, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 8, extraBeats: 2 }, { kind: 'drop', bars: 8 }] });
  assert.equal(drops(listen(track, { fps: 60 }).events).length, 1);
});

test('section changes: verse to chorus lifts, chorus to verse falls, and neither is a build, a breakdown or a drop', () => {
  for (const rate of RATES) {
    const track = song({ bpm: 100, style: 'rock', sections: [{ kind: 'verse', bars: 16 }, { kind: 'chorus', bars: 16 }, { kind: 'verse', bars: 12 }] });
    const label = rateName(rate);
    const chorusAt = track.startOf(1);
    const verseAt = track.startOf(2);
    const bar = 4 * track.beatS;
    const states = new Set();
    const { events, structure } = listen(track, { ...rate, each: (now, clock, song) => { if (now > 20) states.add(song.state.sectionState); } });
    const changes = sections(events);
    const up = changes.find((entry) => entry.now > chorusAt && entry.now < chorusAt + 2 * bar + 0.3);
    const down = changes.find((entry) => entry.now > verseAt && entry.now < verseAt + 2 * bar + 0.3);
    assert.ok(up, `${label}: the chorus (${changes.map((entry) => entry.now.toFixed(1))})`);
    assert.equal(up.lift, 1, `${label}: the chorus lifts`);
    assert.ok(down, `${label}: the verse again`);
    assert.equal(down.lift, -1, `${label}: the verse falls`);
    assert.equal(changes.length, 2, `${label}: only those two`);
    assert.deepEqual(drops(events), [], label);
    assert.deepEqual([...states], ['groove'], `${label}: ${[...states]}`);
    assert.equal(structure.stats.builds, 0);
    assert.equal(structure.state.sectionCount, 2);
  }
});

test('four-bar chorus and verse returns are eligible at the cooldown boundary', () => {
  for (const flat of [false, true]) {
    const parts = [{ kind: 'verse', bars: 16 }];
    for (let i = 0; i < 3; i += 1) parts.push({ kind: 'chorus', bars: 4 }, { kind: 'verse', bars: 4 });
    const track = song({ bpm: 100, style: 'rock', flat, sections: parts });
    const { events } = listen(track, { fps: 30 });
    assert.deepEqual(sections(events).map(({ lift }) => lift), [1, -1, 1, -1, 1, -1]);
    assert.deepEqual(drops(events), []);
  }
});

test('a uniform gain dip and return do not arm a breakdown or trigger a drop', () => {
  const track = song({ bpm: 124, sections: [{ kind: 'groove', bars: 32 }] });
  const frameAt = track.frameAt;
  track.frameAt = (now) => {
    const frame = frameAt(now);
    const bar = now / (4 * track.beatS);
    if (bar >= 16 && bar < 18) {
      frame.levelDb -= 10;
      const db = frame.analysis.spectrumDb;
      for (let i = 0; i < db.length; i += 1) db[i] -= 10;
    }
    return frame;
  };
  const { events, structure } = listen(track, { fps: 60 });
  assert.equal(structure.stats.breaks, 0);
  assert.equal(drops(events).length, 0);
});

test('no false drops, builds or sections on a steady groove; no drops on speech or silence', () => {
  for (const rate of RATES) {
    for (const groove of [{ bpm: 124, style: 'four' }, { bpm: 96, style: 'rock' }, { bpm: 172, style: 'dnb' }]) {
      const track = song({ ...groove, sections: [{ kind: 'groove', bars: 48 }] });
      const { events, structure } = listen(track, rate);
      const label = `${groove.bpm} ${groove.style}, ${rateName(rate)}`;
      assert.deepEqual(events.map((entry) => `${entry.event}@${entry.now.toFixed(1)}`), [], label);
      assert.equal(structure.stats.builds, 0, label);
      assert.equal(structure.stats.breaks, 0, label);
      assert.ok(structure.state.phraseCount >= 6, `${label}: phrases ${structure.state.phraseCount}`);
    }
    for (const seed of [3, 4]) {
      const { events, structure } = listen(song({ bpm: 120, seed, sections: [{ kind: 'speech', seconds: 60 }] }), rate);
      assert.deepEqual(events, [], `speech, ${rateName(rate)}`);
      assert.equal(structure.state.phraseCount, 0, 'no phrases without a clock');
    }
    const { events } = listen(song({ bpm: 120, sections: [{ kind: 'silence', seconds: 30 }] }), rate);
    assert.deepEqual(events, []);
  }
});

test('a second drop inside the cool-down is not one', () => {
  const track = song({
    bpm: 126,
    sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 4 }, { kind: 'drop', bars: 2 }, { kind: 'breakdown', bars: 2 }, { kind: 'drop', bars: 12 }],
  });
  const found = drops(listen(track, { fps: 60 }).events);
  assert.equal(found.length, 1, found.map((entry) => entry.now.toFixed(2)).join(' '));
  assert.ok(SONG_DROP_COOLDOWN_BARS >= 4);
});

test('with the clock searching again (a pause in the breakdown), the drop is heard on its sub onset', () => {
  const track = song({ bpm: 126, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 12 }, { kind: 'drop', bars: 8 }] });
  const pauseAt = track.startOf(1) + 8 * 4 * track.beatS;
  const dropAt = track.startOf(2);
  let paused = false;
  let searchingAtDrop = false;
  const { events } = listen(track, {
    fps: 60,
    during: (now, clock) => {
      if (!paused && now >= pauseAt) { paused = true; clock.reset({ hard: false }); }
    },
    each: (now, clock) => { if (Math.abs(now - dropAt) < 0.02) searchingAtDrop = clock.clockState === 'searching'; },
  });
  assert.ok(searchingAtDrop, 'the clock had not found the beat again');
  const found = drops(events);
  assert.equal(found.length, 1);
  const late = lateBeats(found[0].now, track, dropAt);
  assert.ok(late >= 0 && late <= 0.6, `${late.toFixed(2)} beats late`);
});

test('step(): the most important event, once; cleared when read', () => {
  const track = song({ bpm: 126, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 8 }, { kind: 'drop', bars: 8 }] });
  const features = createMusicFeatures();
  const clock = createMusicalClock();
  const structure = createSongStructure();
  const seen = [];
  play(track, {
    fps: 60,
    each(now, dt, frame) {
      const read = features.step(now, frame.analysis, frame.levelDb);
      clock.step(now, dt, read);
      const dropsBefore = structure.state.dropCount;
      structure.advance(now, clock, read);
      if (structure.state.dropCount > dropsBefore) {
        assert.equal(structure.step(), 'drop', 'a drop outranks a phrase on the same frame');
        assert.equal(structure.step(), null, 'cleared');
      }
      const event = structure.step();
      if (event) seen.push(event);
    },
  });
  assert.ok(seen.includes('phrase'));
  assert.ok(!seen.includes('drop'), 'the drop was handed out once, above');
  assert.equal(structure.state.dropCount, 1);
  assert.deepEqual(Object.keys(structure.stats).sort(), ['bars', 'breaks', 'builds', 'drops', 'phrases', 'sections']);
  structure.reset();
  assert.equal(structure.state.dropCount, 0);
  assert.equal(structure.state.sectionState, 'idle');
  assert.equal(structure.step(), null);
});

/* ---------------- The bridge ---------------- */

const MUSIC_FIELDS = [
  'live', 'beats', 'bpm', 'confidence', 'clockState', 'beatPhase', 'beatInBar', 'bar', 'barInPhrase',
  'phaseConfidence', 'phraseConfidence', 'nextBeatIn', 'nextBarIn', 'nextPhraseIn', 'nextPhraseLevel',
  'sectionState', 'tension', 'buildAmount', 'armed', 'dropGlow', 'lift', 'dropCount', 'sectionCount',
  'phraseCount', 'lastPhraseLevel',
];

function bridgeRun(bridge, track, { fps = 60, seconds = track.duration, from = 0, version = 1, each = null } = {}) {
  const state = { audio: {}, beat: {} };
  const toSignal = signalFrames();
  play(track, {
    fps,
    seconds,
    each(now, dt, frame) {
      bridge.react(state, toSignal(from + now, frame, version), from + now, dt);
      each?.(from + now, state);
    },
  });
  return state;
}

test('the bridge: music() carries the whole contract in one object, the beat clock follows the musical clock, structure and resetMusic', () => {
  const bridge = createReactorBridge();
  const music = bridge.music();
  assert.equal(bridge.music(), music, 'the same object');
  for (const field of MUSIC_FIELDS) assert.ok(field in music, field);
  assert.equal(music.clockState, 'searching');
  assert.equal(music.sectionState, 'idle');
  for (const name of ['step', 'advance', 'reset']) assert.equal(typeof bridge.structure[name], 'function', name);
  for (const name of ['building', 'buildAmount', 'armed', 'stats', 'state']) assert.ok(name in bridge.structure, name);
  assert.equal(typeof bridge.resetMusic, 'function');

  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: 8 }, { kind: 'drop', bars: 12 }] });
  const dropAt = track.startOf(2);
  let lastClock = -Infinity;
  let lastBeats = -Infinity;
  const clockAt = [];
  let dropSeen = 0;
  let glow = 0;
  bridgeRun(bridge, track, {
    each: (now, state) => {
      assert.ok(state.beat.clock >= lastClock, 'the scene clock never goes back');
      lastClock = state.beat.clock;
      const read = bridge.music();
      assert.ok(read.beats >= lastBeats, 'the music beats never go back');
      lastBeats = read.beats;
      if (now > 20 && now < 25) clockAt.push([now, read.beats]);
      if (bridge.structure.step() === 'drop') dropSeen += 1;
      glow = Math.max(glow, read.dropGlow);
    },
  });
  const read = bridge.music();
  assert.equal(read, music);
  assert.equal(read.clockState, 'locked');
  assert.equal(read.live, true);
  assert.ok(Math.abs(read.bpm - 128) < 1.3, `${read.bpm} BPM`);
  assert.ok(read.confidence >= 0.5);
  const [t0, b0] = clockAt[0];
  const [t1, b1] = clockAt.at(-1);
  assert.ok(Math.abs((b1 - b0) / (t1 - t0) - 128 / 60) < 0.05, 'the beats run at the tempo');
  assert.equal(dropSeen, 1, 'the drop through bridge.structure');
  assert.equal(read.dropCount, 1);
  assert.equal(glow, 1, 'the drop lit the glow');
  assert.ok(read.phraseCount > 0);
  // The scene's beat clock is the musical clock's while it leads, on its phase.
  const phase = (value) => value - Math.floor(value);
  assert.ok(Math.abs(phase(read.beats) - phase(bridge.musicalClock.state.beats)) < 1e-6);

  const snap = bridge.snapshot();
  for (const field of ['beatInBar', 'barInPhrase', 'phaseConfidence', 'clockState', 'sectionState', 'tension', 'dropCount', 'sectionCount']) {
    assert.ok(field in snap, field);
  }
  assert.equal(snap.clockState, 'locked');
  assert.equal(snap.dropCount, 1);
  for (const field of ['bpm', 'confidence', 'clock', 'held', 'kick']) assert.ok(field in snap, `still ${field}`);

  // Soft: the tempo kept as a prior, the structure kept. Hard: all afresh.
  bridge.resetMusic({ hard: false });
  assert.equal(bridge.music().clockState, 'searching');
  assert.equal(bridge.music().dropCount, 1);
  bridge.resetMusic();
  assert.equal(bridge.music().dropCount, 0);
  assert.equal(bridge.music().sectionState, 'idle');
  assert.ok(bridge.music().beats >= lastBeats, 'a reset does not move the count back');
});

test('the bridge: a new item (signal version) starts the music readings afresh; silence hands the beat clock back to the reactor', () => {
  const bridge = createReactorBridge();
  const first = song({ bpm: 128, sections: [{ kind: 'groove', bars: 12 }] });
  bridgeRun(bridge, first, { version: 1 });
  assert.equal(bridge.music().clockState, 'locked');
  const second = song({ bpm: 96, style: 'rock', sections: [{ kind: 'groove', bars: 2 }] });
  bridgeRun(bridge, second, { version: 2, from: first.duration, seconds: 1 });
  assert.equal(bridge.music().clockState, 'searching', 'a new item: searching');
  // Silence: the reactor's clock paces the scene again (120 BPM idle).
  const state = { audio: {}, beat: {} };
  let now = first.duration + 2;
  const start = { now, clock: Number.NaN };
  for (let frame = 0; frame < 300; frame += 1) {
    now += 1 / 60;
    bridge.react(state, null, now, 1 / 60);
    if (frame === 100) { start.now = now; start.clock = state.beat.clock; }
  }
  const rate = (state.beat.clock - start.clock) / (now - start.now);
  assert.ok(Math.abs(rate - 2) < 0.1, `the idle clock at ${rate} a second`);
  assert.equal(bridge.music().live, false);
});
