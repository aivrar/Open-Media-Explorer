import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';

import { createMusicFeatures, GRID_HZ, RING_CELLS } from '../src/visualizer/music-features.js';
import {
  COAST_BARS, createMusicalClock, relatedTempo, tempoPrior,
} from '../src/visualizer/musical-clock.js';
import { play, song } from './helpers/song-sim.js';

/* The musical clock on synthetic songs (helpers/song-sim.js): spectra as the
   analyser shows them, 35 ms late, at 30, 60 and jittered frame rates. */

const RATES = [{ fps: 30 }, { fps: 60 }, { fps: 45, jitter: 0.35 }];
const rateName = ({ fps, jitter }) => (jitter ? `${fps} fps jittered` : `${fps} fps`);

/** Runs a song through features and clock; `each(now, clock, track)` per frame. */
function listen(track, { fps = 60, jitter = 0, seconds = track.duration, each = null, clock = createMusicalClock(), features = createMusicFeatures() } = {}) {
  play(track, {
    fps,
    jitter,
    seconds,
    each(now, dt, frame) {
      const read = features.step(now, frame.analysis, frame.levelDb);
      clock.step(now, dt, read);
      each?.(now, clock.state, track);
    },
  });
  return { clock, features };
}

/** The clock's beat error against the true beat (ms; - early, + late). */
function beatErrorMs(state, now, track) {
  let error = (state.beats - now / track.beatS) % 1;
  if (error > 0.5) error -= 1;
  if (error < -0.5) error += 1;
  return -error * track.beatS * 1000;
}

const percentile = (values, share) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
};

const GROOVES = [
  { bpm: 70, style: 'halftime' },
  { bpm: 90, style: 'rock' },
  { bpm: 128, style: 'four' },
  { bpm: 174, style: 'dnb' },
];

test('tempo: within 1% and in the right octave at 70, 90, 128 and 174 BPM, at every frame rate', () => {
  for (const groove of GROOVES) {
    for (const rate of RATES) {
      const track = song({ ...groove, sections: [{ kind: 'groove', bars: Math.ceil((30 * groove.bpm) / 240) }] });
      let lockedAt = Number.NaN;
      const { clock } = listen(track, {
        ...rate,
        seconds: 30,
        each: (now, state) => { if (state.clockState === 'locked' && Number.isNaN(lockedAt)) lockedAt = now; },
      });
      const label = `${groove.bpm} ${groove.style}, ${rateName(rate)}`;
      assert.ok(lockedAt < 10, `${label}: locked at ${lockedAt}`);
      assert.equal(clock.state.clockState, 'locked', label);
      assert.ok(Math.abs(clock.state.bpm / groove.bpm - 1) < 0.01, `${label}: ${clock.state.bpm} BPM`);
      assert.ok(clock.state.confidence >= 0.5, `${label}: confidence ${clock.state.confidence}`);
    }
  }
});

test('the tempo prior and related tempos', () => {
  assert.equal(tempoPrior(125), 1);
  assert.ok(tempoPrior(70) < tempoPrior(140));
  assert.ok(relatedTempo(87, 174) && relatedTempo(180, 120) && relatedTempo(80, 120));
  assert.equal(relatedTempo(58, 174), false, 'a third is not an octave choice');
  assert.equal(relatedTempo(100, 128), false);
});

test('beat phase: within 30 ms of the true beat once it has had 8 s, at every frame rate', () => {
  for (const groove of GROOVES) {
    for (const rate of RATES) {
      const track = song({ ...groove, sections: [{ kind: 'groove', bars: Math.ceil((40 * groove.bpm) / 240) }] });
      let lockedAt = Number.NaN;
      const errors = [];
      listen(track, {
        ...rate,
        seconds: 36,
        each: (now, state) => {
          if (state.clockState === 'locked' && Number.isNaN(lockedAt)) lockedAt = now;
          if (now > lockedAt + 8) errors.push(Math.abs(beatErrorMs(state, now, track)));
        },
      });
      const label = `${groove.bpm} ${groove.style}, ${rateName(rate)}`;
      assert.ok(errors.length > 100, label);
      // (The frame times limit it: an onset is seen on the next frame, so at
      // 30 fps with a tempo locked to the frames the error sits near a third
      // of a frame.)
      assert.ok(percentile(errors, 0.95) <= 30, `${label}: 95% within ${percentile(errors, 0.95).toFixed(1)} ms`);
      assert.ok(percentile(errors, 0.5) <= 20, `${label}: median ${percentile(errors, 0.5).toFixed(1)} ms`);
    }
  }
});

test('downbeat: Beat 1 found within 8 bars of the lock, with a backbeat and the bass moving on Beat 1', () => {
  for (const groove of GROOVES) {
    for (const rate of [RATES[1], RATES[2]]) {
      const track = song({ ...groove, sections: [{ kind: 'groove', bars: 40 }] });
      let lockedAt = Number.NaN;
      let right = 0;
      let counted = 0;
      let lastWrong = Number.NaN;
      listen(track, {
        ...rate,
        each: (now, state) => {
          if (state.clockState === 'locked' && Number.isNaN(lockedAt)) lockedAt = now;
          if (!state.beatCrossed || !(now > lockedAt)) return;
          const trueBeat = Math.round(now / track.beatS);
          const ok = (trueBeat % 4) + 1 === state.beatInBar;
          if (now > lockedAt + 8 * 4 * track.beatS) {
            counted += 1;
            if (ok) right += 1;
          }
          if (!ok) lastWrong = now;
        },
      });
      const label = `${groove.bpm} ${groove.style}, ${rateName(rate)}`;
      assert.ok(counted > 40, label);
      assert.equal(right, counted, `${label}: ${right} of ${counted} beats labelled right after 8 bars (last wrong at ${lastWrong})`);
    }
  }
});

test('a 16-bar drumless breakdown: the clock coasts on, sure, without relabelling or drifting, and locks again on the drop', () => {
  for (const [groove, rate] of [[GROOVES[2], RATES[0]], [GROOVES[2], RATES[2]], [GROOVES[1], RATES[1]], [GROOVES[3], RATES[1]]]) {
    const track = song({ ...groove, sections: [{ kind: 'groove', bars: 24 }, { kind: 'breakdown', bars: 16 }, { kind: 'drop', bars: 16 }] });
    const breakFrom = track.startOf(1);
    const dropAt = track.startOf(2);
    const label = `${groove.bpm} ${groove.style}, ${rateName(rate)}`;
    let switchesAtBreak = Number.NaN;
    let switchesAtDrop = Number.NaN;
    let worstInBreak = 0;
    let coasted = 0;
    let lastBeats = -Infinity;
    const after = [];
    let wrongAfter = 0;
    listen(track, {
      ...rate,
      each: (now, state) => {
        assert.ok(state.beats >= lastBeats, `${label}: beats never go back`);
        lastBeats = state.beats;
        if (now > breakFrom && now < dropAt) {
          if (Number.isNaN(switchesAtBreak)) switchesAtBreak = state.downbeatSwitches;
          assert.notEqual(state.clockState, 'searching', `${label}: still counting at ${now.toFixed(1)}`);
          assert.ok(state.confidence >= 0.5, `${label}: sure at ${now.toFixed(1)}`);
          if (state.clockState === 'coasting') coasted += 1;
          worstInBreak = Math.max(worstInBreak, Math.abs(beatErrorMs(state, now, track)));
        }
        if (now >= dropAt && Number.isNaN(switchesAtDrop)) switchesAtDrop = state.downbeatSwitches;
        if (now > dropAt + 6) {
          after.push(Math.abs(beatErrorMs(state, now, track)));
          if (state.beatCrossed && (Math.round(now / track.beatS) % 4) + 1 !== state.beatInBar) wrongAfter += 1;
        }
      },
    });
    assert.ok(coasted > 0, `${label}: it coasted`);
    assert.equal(switchesAtDrop, switchesAtBreak, `${label}: no relabel in the break`);
    assert.ok(worstInBreak < 60, `${label}: ${worstInBreak.toFixed(1)} ms off at worst through the break`);
    assert.ok(percentile(after, 0.95) <= 30, `${label}: back within ${percentile(after, 0.95).toFixed(1)} ms`);
    assert.equal(wrongAfter, 0, `${label}: Beat 1 kept`);
  }
});

test('coasting lasts at most COAST_BARS bars, then it searches again, keeping the tempo as a prior', () => {
  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 16 }, { kind: 'breakdown', bars: COAST_BARS + 8 }] });
  const states = [];
  const { clock } = listen(track, { fps: 30, each: (now, state) => states.push(state.clockState) });
  assert.ok(states.includes('coasting'));
  assert.equal(clock.state.clockState, 'searching');
  assert.ok(clock.state.beats > 0);
});

test('phrase: bar 1 of each 4-bar phrase found from the bars that change, and the crossings report their level', () => {
  for (const rate of RATES) {
    const track = song({ bpm: 124, sections: [{ kind: 'groove', bars: 48 }] });
    let right = 0;
    let counted = 0;
    const levels = new Set();
    let crossings = 0;
    const { clock } = listen(track, {
      ...rate,
      each: (now, state) => {
        if (state.phraseCrossed) { crossings += 1; levels.add(state.crossedPhraseLevel); }
        if (!state.barCrossed || now < 40) return;
        counted += 1;
        if ((state.barInPhrase - 1) % 4 === Math.round(now / track.beatS / 4) % 4) right += 1;
        assert.ok(state.nextPhraseIn > 0 && state.nextPhraseIn <= 16 * track.beatS + 0.05);
        assert.ok([4, 8, 16].includes(state.nextPhraseLevel));
      },
    });
    assert.equal(right, counted, `${rateName(rate)}: ${right} of ${counted} bars in place`);
    assert.ok(clock.state.phraseConfidence > 0.35, `${rateName(rate)}: phrase confidence ${clock.state.phraseConfidence}`);
    assert.ok(crossings >= 8 && [...levels].every((level) => [4, 8, 16].includes(level)));
  }
});

test('anchors relabel Beat 1 and bar 1 of the phrase; the beat count never moves', () => {
  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 24 }] });
  const { clock } = listen(track, { fps: 60 });
  const before = clock.state.beats;
  const inBar = clock.state.beatInBar;
  // The next beat that is not Beat 1 now becomes Beat 1.
  const next = Math.floor(before) + (inBar === 4 ? 2 : 1);
  const moved = clock.anchorDownbeat(next);
  assert.equal(moved, true);
  assert.equal(clock.state.beats, before, 'the clock did not move');
  assert.notEqual(clock.state.beatInBar, inBar);
  clock.anchorPhrase();
  assert.equal(clock.state.barInPhrase, 1);
  assert.equal(clock.anchorDownbeat(Math.floor(clock.state.beats) - (clock.state.beatInBar - 1)), false, 'already Beat 1');
});

test('the timing fields: next beat, bar and phrase, crossings once each', () => {
  const track = song({ bpm: 120, sections: [{ kind: 'groove', bars: 24 }] });
  let beats = 0;
  let bars = 0;
  listen(track, {
    fps: 60,
    each: (now, state) => {
      if (now < 15) return;
      if (state.beatCrossed) beats += 1;
      if (state.barCrossed) { bars += 1; assert.equal(state.beatInBar, 1); }
      assert.ok(state.beatPhase >= 0 && state.beatPhase < 1);
      const spb = 60 / state.bpm;
      assert.ok(state.nextBeatIn > 0 && state.nextBeatIn <= spb + 1e-9);
      assert.ok(state.nextBarIn >= state.nextBeatIn && state.nextBarIn <= 4 * spb + 1e-9);
      assert.ok(state.nextPhraseIn >= state.nextBarIn);
      assert.ok(state.beatInBar >= 1 && state.beatInBar <= 4);
      assert.ok(state.barInPhrase >= 1 && state.barInPhrase <= 16);
    },
  });
  assert.ok(Math.abs(beats - 4 * bars) <= 4, `${beats} beats, ${bars} bars`);
  assert.ok(Math.abs(beats - (track.duration - 15) * 2) <= 2, `${beats} beats in ${track.duration - 15} s at 120`);
});

test('speech and silence: no tempo locked', () => {
  for (const seed of [3, 4, 5]) {
    const states = new Set();
    listen(song({ bpm: 120, seed, sections: [{ kind: 'speech', seconds: 60 }] }), { fps: 30, each: (now, state) => states.add(state.clockState) });
    assert.deepEqual([...states], ['searching'], `speech ${seed}`);
  }
  const states = new Set();
  listen(song({ bpm: 120, sections: [{ kind: 'silence', seconds: 20 }] }), { fps: 60, each: (now, state) => states.add(state.clockState) });
  assert.deepEqual([...states], ['searching']);
});

test('a new tempo without a reset is taken after a few agreeing readings; resets: soft keeps the tempo as a prior, hard forgets it; the count never goes back', () => {
  const clock = createMusicalClock();
  const features = createMusicFeatures();
  let lastBeats = -Infinity;
  const check = (now, state) => { assert.ok(state.beats >= lastBeats); lastBeats = state.beats; };
  const first = song({ bpm: 128, sections: [{ kind: 'groove', bars: 20 }] });
  listen(first, { fps: 60, clock, features, each: check });
  assert.ok(Math.abs(clock.state.bpm - 128) < 1.3);
  // Another song straight after (same clock, no reset).
  const second = song({ bpm: 90, style: 'rock', sections: [{ kind: 'groove', bars: 16 }] });
  let takenAt = Number.NaN;
  play(second, {
    fps: 60,
    from: 0,
    each(now, dt, frame) {
      const at = first.duration + now;
      clock.step(at, dt, features.step(at, frame.analysis, frame.levelDb));
      check(at, clock.state);
      if (Number.isNaN(takenAt) && Math.abs(clock.state.bpm - 90) < 1) takenAt = now;
    },
  });
  assert.ok(takenAt < 14, `the new tempo taken after ${takenAt} s`);
  // Soft reset: found again at once (one reading) once there is enough to read.
  const beatsBefore = clock.state.beats;
  clock.reset({ hard: false });
  features.reset();
  assert.equal(clock.state.clockState, 'searching');
  assert.ok(clock.state.beats >= beatsBefore, 'a reset does not move the count back');
  let soft = Number.NaN;
  const base = first.duration + second.duration + 1;
  play(second, {
    fps: 60,
    seconds: 15,
    each(now, dt, frame) {
      clock.step(base + now, dt, features.step(base + now, frame.analysis, frame.levelDb));
      if (Number.isNaN(soft) && clock.state.clockState === 'locked') soft = now;
    },
  });
  clock.reset({ hard: true });
  features.reset();
  let hard = Number.NaN;
  play(second, {
    fps: 60,
    seconds: 15,
    each(now, dt, frame) {
      clock.step(base + 20 + now, dt, features.step(base + 20 + now, frame.analysis, frame.levelDb));
      if (Number.isNaN(hard) && clock.state.clockState === 'locked') hard = now;
    },
  });
  assert.ok(soft < hard, `soft ${soft} s, hard ${hard} s`);
  assert.ok(Math.abs(clock.state.bpm - 90) < 1);
});

test('kick occupancy keeps the fast octave with no snare or one snare per bar', () => {
  for (const [bpm, halfTime] of [[180, false], [174, true], [120, true]]) {
    const features = createMusicFeatures();
    const clock = createMusicalClock();
    const db = new Float32Array(1024);
    const analysis = { active: true, spectrumDb: db, sampleRate: 48000, fftSize: 2048 };
    for (let frame = 0; frame < 30 * 60; frame += 1) {
      const now = frame / 60;
      const beats = now * bpm / 60;
      const kickDb = -18 - 48 * (beats % 1);
      db.fill(-100);
      db.fill(kickDb, 2, 5);
      if (halfTime) {
        const snareDb = -23 - 50 * ((beats + 2) % 4);
        db.fill(snareDb, 6, 13);
        db.fill(snareDb - 15, 38, 176);
      }
      clock.step(now, 1 / 60, features.step(now, analysis, kickDb));
    }
    assert.equal(clock.state.clockState, 'locked', String(bpm));
    assert.ok(Math.abs(clock.state.bpm - bpm) < bpm / 100, `${bpm}: ${clock.state.bpm}`);
  }
});

test('a multi-beat tick counts every intervening boundary and reset clears crossings', () => {
  const clock = createMusicalClock();
  clock.step(0, 0, null);
  const state = clock.step(8.4, 8.4, null);
  assert.equal(state.bar, 4);
  assert.equal(state.beatInBar, 1);
  assert.ok(state.barCrossed && state.beatCrossed && state.phraseCrossed);
  const bar = state.bar;
  assert.equal(clock.anchorDownbeat(Math.floor(state.beats) + 1), true);
  assert.equal(state.bar, bar, 'a future anchor relabels the grid');
  clock.reset({ hard: false });
  assert.ok(!state.beatCrossed && !state.barCrossed && !state.phraseCrossed);
});

test('features fill a transport gap with zeros and retain their reading for invalid time', () => {
  const features = createMusicFeatures();
  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 20 }] });
  play(track, { seconds: 1, each: (now, dt, frame) => features.step(now, frame.analysis, frame.levelDb) });
  const frame = track.frameAt(21);
  const reading = features.step(21, frame.analysis, frame.levelDb);
  assert.ok(features.ring.onset.every((cell) => cell === 0));
  assert.equal(features.step(Infinity, frame.analysis, frame.levelDb), reading);
  assert.equal(reading.time, 21);
});

test('features: the onset grid is 60 a second whatever the frame rate', () => {
  for (const rate of RATES) {
    const features = createMusicFeatures();
    const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 8 }] });
    play(track, { ...rate, seconds: 10, each: (now, dt, frame) => features.step(now, frame.analysis, frame.levelDb) });
    assert.ok(Math.abs(features.ring.count - 10 * GRID_HZ) <= 2, `${rateName(rate)}: ${features.ring.count} cells`);
    assert.ok(features.ring.head >= 0 && features.ring.head < RING_CELLS);
  }
});

test('nothing allocated per frame: the same objects every frame, and the heap does not grow', () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const track = song({ bpm: 128, sections: [{ kind: 'groove', bars: 8 }, { kind: 'breakdown', bars: 4 }, { kind: 'drop', bars: 8 }] });
  // Frames made up front, so only the clock's work is measured.
  const frames = 600;
  const bank = new Float32Array(frames * 1024);
  const levels = new Float64Array(frames);
  for (let index = 0; index < frames; index += 1) {
    const frame = track.frameAt(index / 60);
    bank.set(frame.analysis.spectrumDb, index * 1024);
    levels[index] = frame.levelDb;
  }
  const db = new Float32Array(1024);
  const analysis = { active: true, spectrumDb: db, sampleRate: 48000, fftSize: 2048 };
  const features = createMusicFeatures();
  const clock = createMusicalClock();
  const time = { now: 0 };
  const firstRead = features.step(0, analysis, -10);
  const firstState = clock.step(0, 0, firstRead);
  const run = (count) => {
    for (let step = 0; step < count; step += 1) {
      const index = step % frames;
      for (let bin = 0; bin < 1024; bin += 1) db[bin] = bank[index * 1024 + bin];
      time.now += 1 / 60;
      const read = features.step(time.now, analysis, levels[index]);
      assert.equal(read, firstRead);
      assert.equal(clock.step(time.now, 1 / 60, read), firstState);
    }
  };
  run(20000);
  gc();
  const before = process.memoryUsage().heapUsed;
  run(20000);
  gc();
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 256 * 1024, `the heap grew by ${grown} bytes over 20000 frames`);
});
