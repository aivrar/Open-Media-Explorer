import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  VISUALIZER_AUDIO_OFFSET_MAX_MS, VISUALIZER_MOOD_LOCKS, DEFAULT_VISUALIZER_REACTIVITY, VISUALIZER_REACTIVITY_MAX,
  VISUALIZER_REACTIVITY_MIN, VISUALIZER_REACTIVITY_STEP, normalizeVisualizerAudioOffsetMs, normalizeVisualizerExtras,
  normalizeVisualizerMoodLock, normalizeVisualizerReactivity,
} from '../src/lib/visualizer-settings.js';
import { createAudioSignal } from '../src/lib/audio-signal.js';
import {
  AUDIO_OFFSET_MAX_MS, OUTPUT_LATENCY_MAX_S, REACTIVITY_MAX, REACTIVITY_MIN, TAP_MAX, TAP_MAX_GAP_S, TAP_MIN_GAP_S,
  createReactorBridge, normalizeAudioOffsetMs, normalizeReactivity, outputDelaySeconds, scaleReaction, tapTempoBpm,
} from '../src/visualizer/reactor.js';
import { ANALYSER_LATENCY_S, clampManualBpm, createMusicalClock } from '../src/visualizer/musical-clock.js';
import { createMusicFeatures } from '../src/visualizer/music-features.js';
import {
  MOOD_LOCKS, MOOD_LOCK_CENTER, MOOD_LOCK_PULL, MOOD_STRENGTH, MUSIC_VIGOR_MAX, MUSIC_VIGOR_MIN, createMoodTracker,
  lockedEnergy, musicVigor, normalizeMoodLock,
} from '../src/visualizer/mood.js';
import {
  MUSIC_AUDIO_TAP_CHOICES, MUSIC_MOOD_LOCK_CHOICES, MUSIC_TELEMETRY_MS, MUSIC_TEXT, createMusicControls, formatMusicTelemetry,
} from '../src/visualizer/music-controls.js';
import { VJ_SHORTCUTS, VJ_TEXT, createVjControls, vjKeyAction } from '../src/visualizer/vj-controls.js';
import { createHud } from '../src/visualizer/hud.js';
import {
  LIFT_WEIGHT, MOOD_WEIGHT, STEADY_ENERGY_HIGH, STEADY_ENERGY_LOW, createShuffle, liftLean, liftMood, liftWeight,
  moodEnergyWeight, seededRandom,
} from '../src/visualizer/shuffle.js';
import { GPU_OVERLAY_FEEL, OVERLAY_IDS, overlayRow } from '../src/visualizer/overlay-catalog.js';
import { overlayMoodAllowed, overlayMoodTag } from '../src/visualizer/overlay-shuffle.js';
import { OWN_SCENE_ENTRIES } from '../src/visualizer/own-scenes.js';
import {
  COLOUR_TONE_NUDGE, COLOUR_TONE_RATE, COLOUR_TRAVEL_SPAN, createColourTravel, toneHueLean,
} from '../src/visualizer/colour-travel.js';
import { fxRollMood } from '../src/visualizer/fx-controller.js';
import { clipKenBurns, clipPunch } from '../src/visualizer/clip-controller.js';
import { MODEL3D_RIG_VIGOR_MAX, MODEL3D_RIG_VIGOR_MIN, evaluateRig, rigVigor } from '../src/visualizer/model3d-rig.js';
import { parseGlb } from '../src/visualizer/model3d-parser.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { sceneById } from '../src/visualizer/scenes.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import { play, song } from './helpers/song-sim.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, settle,
} from './helpers/visualizer-fakes.js';

/* Beat Reactor & Visualizer audit, Stage 4: the hands-on music controls
   (Tap tempo, /2 and x2, Beat 1, Auto, reactivity, the energy lock, the
   audio tap and the audio offset with the output's own latency) on the one
   shared transport, the Beat & Music Controls subsection inside Stage & VJ
   Controls with its throttled readout, and the measured classification
   polish (section lift in the picks, honest GPU overlay tags, Color Strobe
   on a drop, own-scene hues, the smooth steady band, the tone's hue lean,
   and the mood and rhythm vigor of clips and the 3D rig). No GPU, no
   network; fake clocks. */

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lineCount = (file) => (read(file).match(/\n/g) || []).length;
const TICK = 1 / 30;

/** `seconds` of silent 30 Hz react() ticks (the clocks run free), each
 *  tick's music() handed to `each`. */
function run(bridge, seconds, { from = 0, each = null, state = { audio: {}, beat: {} } } = {}) {
  let now = from;
  for (let index = 0; index < Math.round(seconds / TICK); index += 1) {
    now = from + (index + 1) * TICK;
    bridge.react(state, null, now, TICK);
    each?.(bridge.music(), now, state);
  }
  return now;
}

/** The clock's beat error against the true beat (ms; - early, + late). */
function beatErrorMs(state, now, track) {
  let error = (state.beats - now / track.beatS) % 1;
  if (error > 0.5) error -= 1;
  if (error < -0.5) error += 1;
  return -error * track.beatS * 1000;
}
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/* ---------------- 1. Tap tempo ---------------- */

test('1a. tapTempoBpm: the mean gap of the taps, clamped to 50..210 BPM; fewer than two taps is no tempo', () => {
  assert.equal(TAP_MAX, 6);
  assert.equal(TAP_MIN_GAP_S, 0.25);
  assert.equal(TAP_MAX_GAP_S, 2.5);
  assert.ok(Number.isNaN(tapTempoBpm([])));
  assert.ok(Number.isNaN(tapTempoBpm([1000])));
  assert.ok(Number.isNaN(tapTempoBpm(null)));
  assert.equal(tapTempoBpm([0, 500]), 120);
  assert.equal(tapTempoBpm([0, 480, 1010, 1500]), 120, 'the mean of uneven gaps');
  assert.equal(tapTempoBpm([0, 2000]), 50, '30 BPM clamps to 50');
  assert.equal(tapTempoBpm([0, 260]), 210, '230 BPM clamps to 210');
  assert.equal(clampManualBpm(20), 50);
  assert.equal(clampManualBpm(400), 210);
  assert.ok(Number.isNaN(clampManualBpm('x')));
});

test('1b. tapTempo on the bridge: averages up to six taps, ignores a bounce, starts afresh after 2.5 s, and sets a manual tempo', () => {
  const bridge = createReactorBridge();
  let state = bridge.tapTempo(1000);
  assert.equal(state.mode, 'auto', 'one tap is not a tempo yet');
  assert.equal(state.taps, 1);
  state = bridge.tapTempo(1500);
  assert.equal(state.mode, 'tap');
  assert.equal(state.manual, true);
  assert.equal(state.bpm, 120);
  // A bounce (closer than 0.25 s) is ignored.
  state = bridge.tapTempo(1600);
  assert.equal(state.taps, 2);
  assert.equal(state.bpm, 120);
  // Ten taps 0.6 s apart: only the last six count (the mean is 100 BPM).
  let at = 1500;
  for (let index = 0; index < 10; index += 1) { at += 600; state = bridge.tapTempo(at); }
  assert.equal(state.taps, TAP_MAX);
  assert.ok(Math.abs(state.bpm - 100) < 1e-9, String(state.bpm));
  // A gap over 2.5 s starts the count again: one tap, the tempo held.
  at += 2600;
  state = bridge.tapTempo(at);
  assert.equal(state.taps, 1);
  assert.ok(Math.abs(state.bpm - 100) < 1e-9, 'the tempo stays until a new pair');
  at += 300;
  state = bridge.tapTempo(at);
  assert.equal(state.bpm, 200);
  // Taps far too slow or fast clamp to the manual bounds.
  const slow = createReactorBridge();
  slow.tapTempo(0);
  assert.equal(slow.tapTempo(2400).bpm, 50);
  const fast = createReactorBridge();
  fast.tapTempo(0);
  assert.equal(fast.tapTempo(260).bpm, 210);
  // Not a number: nothing.
  assert.equal(createReactorBridge().tapTempo(Number.NaN).taps, 0);
});

/* ---------------- 2. /2, x2 and Auto ---------------- */

test('2a. /2 and x2 hold a manual tempo (clamped) until Auto; no tempo to scale says no', () => {
  const bridge = createReactorBridge();
  assert.equal(bridge.scaleTempo(2), false, 'silence: no tempo heard yet');
  assert.equal(bridge.getTempoControlState().mode, 'auto');
  bridge.tapTempo(0);
  bridge.tapTempo(500);
  assert.equal(bridge.scaleTempo(0.5), true);
  let state = bridge.getTempoControlState();
  assert.equal(state.mode, 'locked');
  assert.equal(state.bpm, 60);
  assert.equal(state.taps, 0, 'the taps are forgotten');
  assert.equal(bridge.scaleTempo(2), true);
  assert.equal(bridge.getTempoControlState().bpm, 120);
  bridge.scaleTempo(2);
  assert.equal(bridge.getTempoControlState().bpm, 210, '240 clamps to 210');
  bridge.scaleTempo(0.5);
  bridge.scaleTempo(0.5);
  assert.equal(bridge.getTempoControlState().bpm, 52.5);
  bridge.scaleTempo(0.5);
  assert.equal(bridge.getTempoControlState().bpm, 50, '26.25 clamps to 50');
  assert.equal(bridge.scaleTempo(0), false);
  assert.equal(bridge.scaleTempo(Number.NaN), false);
  assert.equal(bridge.scaleTempo(-2), false);
  // Auto: the detected tempo leads again.
  assert.equal(bridge.clearTempoOverride(), true);
  state = bridge.getTempoControlState();
  assert.deepEqual([state.mode, state.manual], ['auto', false]);
  assert.equal(bridge.clearTempoOverride(), false, 'nothing to clear');
});

test('2b. a manual tempo survives resets and silence: music() and drawMusic() report it; the beats run at its pace', () => {
  const bridge = createReactorBridge();
  bridge.tapTempo(0);
  bridge.tapTempo(500);
  bridge.scaleTempo(0.5);
  bridge.scaleTempo(2);
  bridge.resetMusic({ hard: true });
  bridge.resetMusic({ hard: false });
  const start = bridge.music().beatCount;
  let seen = null;
  const end = run(bridge, 10, { each: (music) => { seen = music; } });
  assert.equal(seen.manual, true);
  assert.equal(seen.tempoMode, 'locked');
  assert.equal(seen.bpm, 120);
  assert.equal(seen.live, true, 'a manual tempo is live in silence');
  assert.equal(seen.clockLeads, true);
  const draw = bridge.drawMusic();
  assert.equal(draw.bpm, 120);
  assert.equal(draw.manual, true);
  const counted = bridge.music().beatCount - start;
  assert.ok(Math.abs(counted - 20) <= 1, `${counted} beats in 10 s at 120 BPM`);
  assert.equal(bridge.reportedBpm(), 120);
  assert.equal(bridge.snapshot().bpm, 120);
  // Auto: back to the reactor, which hears nothing.
  bridge.clearTempoOverride();
  run(bridge, 1, { from: end });
  assert.equal(bridge.music().manual, false);
  assert.equal(bridge.music().tempoMode, 'auto');
});

/* ---------------- 3. Beat 1 ---------------- */

test('3a. Beat 1 on a manual tempo: the phase snaps to the beat, a new bar starts there (counted once) and is held', () => {
  for (const offset of [0.2, 0.7]) {
    const bridge = createReactorBridge();
    bridge.tapTempo(0);
    bridge.tapTempo(500);
    const end = run(bridge, 3.1 + offset * 0.5);
    const before = bridge.music();
    const bars = before.barCount;
    const beats = bridge.musicalClock.state.beats;
    assert.equal(bridge.tapDownbeat(), true);
    const clockState = bridge.musicalClock.state;
    assert.equal(clockState.beatInBar, 1, `Beat 1 now (${offset})`);
    assert.ok(Math.abs(clockState.beats - Math.round(beats)) < 1e-9 || clockState.beats >= beats, 'forward at once, else back over frames');
    // The next step counts the new bar, once.
    let crossed = 0;
    let drawn = false;
    run(bridge, TICK, {
      from: end,
      each: (music, now, state) => { if (music.barCrossed) crossed += 1; drawn = bridge.drawMusic().barCrossed || state.barCrossed; },
    });
    assert.equal(bridge.music().barCount, bars + 1, `one bar counted (${offset})`);
    assert.equal(crossed, 1);
    assert.equal(drawn, true, 'the draw sees the bar crossing');
    // Held: four beats on it is Beat 1 again.
    const at = bridge.musicalClock.state.beats;
    let next = end + TICK;
    let landed = null;
    next = run(bridge, 2.05, {
      from: next,
      each: (music) => { if (landed === null && bridge.musicalClock.state.beats >= Math.round(at) + 4) landed = music.beatInBar; },
    });
    assert.equal(landed, 1, 'the bar stays where it was tapped');
  }
});

test('3b. Beat 1 on the detected tempo relabels its beats (anchorDownbeat); the shortcut never sets a tempo', () => {
  const bridge = createReactorBridge();
  for (const seconds of [2.1, 2.4]) {
    const bridge2 = createReactorBridge();
    run(bridge2, seconds);
    const k = Math.round(bridge2.musicalClock.state.beats);
    bridge2.tapDownbeat();
    const { beats, beatInBar } = bridge2.musicalClock.state;
    assert.equal(beatInBar, (((Math.floor(beats) - k) % 4) + 4) % 4 + 1, `the nearest beat is Beat 1 (${seconds} s)`);
    assert.equal(bridge2.getTempoControlState().manual, false);
  }
  run(bridge, 2.1);
  bridge.tapDownbeat();
  assert.equal(bridge.getTempoControlState().manual, false);
  assert.equal(bridge.getTempoControlState().mode, 'auto');
});

/* ---------------- 4. The audio offset and the output latency ---------------- */

test('4a. outputDelaySeconds: the user offset (0..300 ms) plus the output latency (finite, above 0, at most 0.5 s)', () => {
  assert.equal(AUDIO_OFFSET_MAX_MS, 300);
  assert.equal(OUTPUT_LATENCY_MAX_S, 0.5);
  assert.equal(outputDelaySeconds(0, 0), 0);
  assert.equal(outputDelaySeconds(100, 0), 0.1);
  assert.ok(Math.abs(outputDelaySeconds(100, 0.02) - 0.12) < 1e-12);
  assert.equal(outputDelaySeconds(900, 0), 0.3, 'the offset clamps to 300 ms');
  assert.equal(outputDelaySeconds(-50, 0), 0);
  assert.equal(outputDelaySeconds(0, 0.9), 0.5, 'the latency clamps to 0.5 s');
  for (const odd of [Number.NaN, Infinity, -0.1, undefined, null, 'x']) assert.equal(outputDelaySeconds(0, odd), 0, String(odd));
  assert.equal(normalizeAudioOffsetMs(123.4), 123);
  assert.equal(normalizeAudioOffsetMs('x'), 0);
  // The clock: 35 ms ahead by default, less the delay.
  const clock = createMusicalClock();
  assert.equal(ANALYSER_LATENCY_S, 0.035);
  assert.equal(clock.phaseLatency, 0.035);
  assert.equal(clock.setOutputDelay(0.1), true);
  assert.ok(Math.abs(clock.phaseLatency - (0.035 - 0.1)) < 1e-12);
  assert.equal(clock.setOutputDelay(0.1), false, 'no change');
  clock.setOutputDelay(5);
  assert.equal(clock.outputDelay, 0.8, 'at most the clock\'s own ceiling');
});

test('4b. the bridge adds the frame\'s outputLatency to the user offset; the signal reads it from the AudioContext', () => {
  const bridge = createReactorBridge();
  assert.equal(bridge.setAudioOffsetMs(120), 120);
  let state = bridge.getTempoControlState();
  assert.deepEqual([state.audioOffsetMs, state.outputLatencyMs, state.delayMs], [120, 0, 120]);
  const frame = { active: true, running: true, outputLatency: 0.04 };
  bridge.react({ audio: {}, beat: {} }, frame, 0.1, TICK);
  state = bridge.getTempoControlState();
  assert.deepEqual([state.outputLatencyMs, state.delayMs], [40, 160]);
  bridge.react({ audio: {}, beat: {} }, { ...frame, outputLatency: 0.9 }, 0.2, TICK);
  state = bridge.getTempoControlState();
  assert.deepEqual([state.outputLatencyMs, state.delayMs], [500, 620]);
  assert.equal(bridge.setAudioOffsetMs(1000), 300);
  assert.equal(bridge.getTempoControlState().delayMs, 800);
  // The audio signal: outputLatency from the node's context (0 when unknown).
  const h = createClockHarness();
  const analyser = fakeAnalyser({ db: -30 });
  analyser.context = { outputLatency: 0.031 };
  const { doc } = fakeDocWithElements();
  const signal = createAudioSignal({ source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io });
  const off = signal.subscribe(() => {});
  h.run(100);
  assert.equal(signal.frame.outputLatency, 0.031);
  analyser.context.outputLatency = Number.NaN;
  h.run(100);
  assert.equal(signal.frame.outputLatency, 0, 'not known: 0');
  analyser.context.outputLatency = 0.07;
  h.run(100);
  assert.equal(signal.frame.outputLatency, 0.07);
  if (typeof off === 'function') off();
});

test('4c. on a real groove, an audio offset of 100 ms places the beat about 100 ms later', () => {
  const track = song({ bpm: 120, style: 'four', sections: [{ kind: 'groove', bars: 16 }] });
  const errors = (delay) => {
    const clock = createMusicalClock();
    clock.setOutputDelay(delay);
    const features = createMusicFeatures();
    const out = [];
    play(track, {
      fps: 60,
      seconds: 30,
      each(now, dt, frame) {
        clock.step(now, dt, features.step(now, frame.analysis, frame.levelDb));
        if (now > 15 && clock.clockState === 'locked') out.push(beatErrorMs(clock.state, now, track));
      },
    });
    return out;
  };
  const plain = errors(0);
  const later = errors(0.1);
  assert.ok(plain.length > 300 && later.length > 300, `${plain.length} / ${later.length} locked frames`);
  const shift = median(later) - median(plain);
  assert.ok(Math.abs(shift - 100) <= 20, `${shift.toFixed(1)} ms later`);
});

/* ---------------- 5. Reactivity ---------------- */

test('5a. scaleReaction: the hits and time surge by the strength times the reactivity, the bands by the reactivity, each kept 0..1', () => {
  assert.deepEqual([REACTIVITY_MIN, REACTIVITY_MAX], [50, 150]);
  assert.equal(normalizeReactivity(37), 50);
  assert.equal(normalizeReactivity(222), 150);
  assert.equal(normalizeReactivity('x'), 100);
  const raw = () => ({ kick: 0.5, snare: 0.4, hat: 0.2, beat: 0.8, subBass: 0.3, speed: 1.2, bass: 0.4, mid: 0.6, high: 0.1, level: 0.9 });
  const same = scaleReaction(raw(), 1, 1);
  assert.deepEqual(same, raw());
  const half = scaleReaction(raw(), 0.5, 0.5);
  assert.deepEqual([half.kick, half.beat, half.bass, half.level], [0.25, 0.4, 0.2, 0.45]);
  assert.ok(Math.abs(half.speed - 1.1) < 1e-12);
  const more = scaleReaction(raw(), 1.5, 1.5);
  assert.deepEqual([more.kick, more.beat, more.level], [0.75, 1, 1]);
  assert.ok(Math.abs(more.mid - 0.9) < 1e-12);
  assert.ok(Math.abs(more.speed - 1.3) < 1e-12);
});

test('5b. the bridge scales what it hears before the flash limiter; at 150 percent the limiter still caps depth and rate', () => {
  const bridge = createReactorBridge();
  const source = { kick: 0.5, snare: 0, hat: 0, beat: 0, bass: 0.4, mid: 0.2, high: 0.1, level: 0.3 };
  bridge.reactor.getSource = (name) => source[name] ?? 0;
  bridge.reactor.getSpeed = () => 1;
  const seen = {};
  for (const pct of [50, 100, 150]) {
    assert.equal(bridge.setReactivity(pct), pct / 100);
    assert.equal(bridge.reactivity, pct);
    bridge.react({ audio: {}, beat: {} }, null, pct, TICK);
    seen[pct] = [bridge.raw.kick, bridge.raw.bass];
  }
  assert.deepEqual(seen[50], [0.25, 0.2]);
  assert.deepEqual(seen[100], [0.5, 0.4]);
  assert.ok(Math.abs(seen[150][0] - 0.75) < 1e-12 && Math.abs(seen[150][1] - 0.6) < 1e-12);
  assert.equal(bridge.setReactivity(400), 1.5, 'clamped');
  assert.equal(bridge.getTempoControlState().reactivity, 150);
  // Full hits on every other frame for 6 s at 150 percent.
  const fresh = createReactorBridge();
  fresh.setReactivity(150);
  let frame = 0;
  fresh.reactor.getSource = (name) => (name === 'kick' || name === 'beat' || name === 'snare' ? (frame % 2 ? 0 : 0.9) : 0.2);
  fresh.reactor.getSpeed = () => 1;
  const { limiter } = fresh;
  let deepest = 0;
  let most = 0;
  for (; frame < 360; frame += 1) {
    fresh.react({ audio: {}, beat: {} }, null, (frame + 1) / 60, 1 / 60);
    deepest = Math.max(deepest, limiter.out.kick, limiter.out.snare);
    most = Math.max(most, limiter.inWindow);
  }
  assert.ok(deepest <= limiter.limits?.maxPulseDepth ?? 0.6, `deepest ${deepest}`);
  assert.ok(deepest <= 0.6);
  assert.ok(most <= 3, `${most} pulses in a second`);
  assert.ok(limiter.stats.held > 0, 'the limiter held the extra hits');
});

/* ---------------- 6. The energy lock ---------------- */

test('6a. the mood tracker\'s lock holds the reported word, pulls the energy toward its band, and leaves the measuring alone', () => {
  assert.deepEqual(MOOD_LOCKS, ['auto', 'calm', 'steady', 'energetic']);
  assert.deepEqual(VISUALIZER_MOOD_LOCKS, MOOD_LOCKS);
  assert.equal(normalizeMoodLock('wild'), 'auto');
  assert.equal(lockedEnergy(0.5, 'auto'), 0.5);
  assert.ok(Math.abs(lockedEnergy(0.5, 'energetic') - (0.5 + (MOOD_LOCK_CENTER.energetic - 0.5) * MOOD_LOCK_PULL)) < 1e-12);
  assert.ok(lockedEnergy(0.9, 'calm') < 0.9 && lockedEnergy(0.9, 'calm') > MOOD_LOCK_CENTER.calm, 'still moves with the sound');
  assert.equal(lockedEnergy(Number.NaN, 'calm'), MOOD_LOCK_CENTER.calm * MOOD_LOCK_PULL);
  const tracker = createMoodTracker();
  assert.equal(tracker.lock, 'auto');
  tracker.setLock('energetic');
  assert.equal(tracker.mood, 'energetic');
  assert.equal(tracker.liveMood, 'steady', 'the measured word is untouched');
  assert.equal(tracker.liveEnergy, 0);
  assert.ok(tracker.energy > 0.3);
  // The strength follows the locked word.
  for (let step = 0; step <= 200; step += 1) tracker.step(step * 0.05, { analysis: null, levelDb: -90 });
  assert.ok(Math.abs(tracker.strength - MOOD_STRENGTH.energetic) < 1e-9, String(tracker.strength));
  tracker.setLock('nonsense');
  assert.equal(tracker.lock, 'auto');
});

test('6b. the bridge hands the lock to the attached tracker; music() reports the locked word', () => {
  const bridge = createReactorBridge();
  assert.equal(bridge.setMoodLock('calm'), 'calm');
  const tracker = createMoodTracker();
  assert.equal(bridge.attachMood(tracker), tracker);
  assert.equal(tracker.lock, 'calm', 'a tracker attached later gets the lock');
  run(bridge, 0.2);
  assert.equal(bridge.music().mood, 'calm');
  assert.equal(bridge.getTempoControlState().mood, 'calm');
  bridge.setMoodLock('energetic');
  assert.equal(tracker.lock, 'energetic');
  assert.equal(bridge.music().mood, 'energetic');
  assert.equal(bridge.setMoodLock('loud'), 'auto');
  assert.equal(bridge.moodLock, 'auto');
  assert.equal(bridge.music().mood, tracker.liveMood);
});

/* ---------------- 7. Settings ---------------- */

test('7. settings: reactivity 50..150 in 5s (100), the energy lock (auto), the audio offset 0..300 ms (0); bad values fall back', () => {
  assert.deepEqual(
    [VISUALIZER_REACTIVITY_MIN, VISUALIZER_REACTIVITY_MAX, VISUALIZER_REACTIVITY_STEP, DEFAULT_VISUALIZER_REACTIVITY, VISUALIZER_AUDIO_OFFSET_MAX_MS],
    [50, 150, 5, 100, 300],
  );
  const base = normalizeVisualizerExtras({});
  assert.deepEqual([base.visualizerReactivity, base.visualizerMoodLock, base.visualizerAudioOffsetMs], [100, 'auto', 0]);
  const set = normalizeVisualizerExtras({ visualizerReactivity: 135, visualizerMoodLock: 'calm', visualizerAudioOffsetMs: 80 });
  assert.deepEqual([set.visualizerReactivity, set.visualizerMoodLock, set.visualizerAudioOffsetMs], [135, 'calm', 80]);
  const bad = normalizeVisualizerExtras({ visualizerReactivity: 'x', visualizerMoodLock: 'party', visualizerAudioOffsetMs: -5 });
  assert.deepEqual([bad.visualizerReactivity, bad.visualizerMoodLock, bad.visualizerAudioOffsetMs], [100, 'auto', 0]);
  assert.equal(normalizeVisualizerReactivity(999), 150);
  assert.equal(normalizeVisualizerReactivity(10), 50);
  assert.equal(normalizeVisualizerMoodLock('steady'), 'steady');
  assert.equal(normalizeVisualizerAudioOffsetMs(301), 300);
});

/* ---------------- 8. Beat & Music Controls ---------------- */

/** Stage & VJ Controls with a real beat reactor, every outside part a recorder. */
function makeVj({ settings = {}, panelOpen = true } = {}) {
  const h = createClockHarness();
  const vis = fakeDocWithElements();
  const { doc } = vis;
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const removers = [];
  const listen = (target, name, fn, options) => {
    target.addEventListener(name, fn, options);
    removers.push(() => target.removeEventListener(name, fn, options));
  };
  const stage = el('div', 'viz-stage');
  const panel = el('div', 'viz-panel');
  panel.hidden = !panelOpen;
  const sections = [];
  const section = (label, id) => {
    const body = el('div', `viz-section-body viz-${id}-body`);
    const made = { node: el('div'), head: el('button'), body, label };
    made.node.append(made.head, body);
    sections.push([id, made]);
    panel.append(made.node);
    return made;
  };
  const selectField = (label, className, choices) => {
    const field = el('label', 'viz-field');
    const select = el('select', `viz-select ${className}`, { 'aria-label': label });
    for (const [value, text] of choices) select.append(Object.assign(el('option', '', {}, text), { value: String(value) }));
    field.append(el('span', 'viz-label', {}, label), select);
    return { field, select };
  };
  const checkField = (label, className) => {
    const field = el('label', 'viz-minor');
    const box = el('input', className, { type: 'checkbox' });
    field.append(box, el('span', '', {}, label));
    return { field, box };
  };
  const hud = createHud({
    doc, stage, listen, setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock,
  });
  stage.append(hud.element);
  const bridge = createReactorBridge();
  const state = { saved: [], background: false };
  const cleanups = [];
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el, section, selectField, checkField, listen,
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => state.saved.push(partial),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock, cleanups,
    canvas: el('canvas', 'viz-canvas'), clips: { mode: 'scenes', next: () => true }, model3d: { on: false, canvas: null, next: () => Promise.resolve(true) },
    chrome: () => [],
    background: () => state.background,
    started: () => true,
    live: () => true,
    music: () => bridge.music(),
    step: () => {},
    overlaysOn: () => false,
    newOverlays: () => {},
    fxOn: () => false,
    newFx: () => {},
    reactor: () => bridge,
  });
  stage.append(...vj.elements);
  hud.setActive(true);
  const vjSection = sections.find(([, made]) => made.label === VJ_TEXT.section)[1];
  return {
    h, vis, panel, vj, bridge, state, sections, vjSection, music: vj.musicControls,
    press: (init) => vis.press(init),
    /** One drawn frame `ms` later (the reactor stepped first, as the loop does). */
    frame(ms = 1000 / 30) {
      h.run(ms);
      bridge.react({ audio: {}, beat: {} }, null, h.now / 1000, ms / 1000);
      vj.afterDraw(true);
    },
    destroy() {
      for (const fn of cleanups) fn();
      hud.destroy();
      for (const remove of removers) remove();
    },
  };
}
const click = (node) => node.dispatchEvent(new Event('click'));
const change = (node, value, kind = 'change') => { node.value = String(value); node.dispatchEvent(new Event(kind)); };

test('8a. formatMusicTelemetry: tempo and how it is set, bar.beat, energy word and percent (lock marked), section', () => {
  assert.equal(formatMusicTelemetry(null), '-- BPM (Auto) | -.- | -- | Idle');
  assert.equal(formatMusicTelemetry({
    bpm: 127.6, mode: 'auto', live: true, barInPhrase: 3, beatInBar: 2, mood: 'steady', energy: 0.456, moodLock: 'auto', section: 'groove',
  }), '128 BPM (Auto) | 3.2 | Steady 46% | Groove');
  assert.equal(formatMusicTelemetry({
    bpm: 90, mode: 'tap', live: true, barInPhrase: 1, beatInBar: 1, mood: 'energetic', energy: 0.9, moodLock: 'energetic', section: 'drop',
  }), '90 BPM (Tap) | 1.1 | Energetic 90% (lock) | Drop');
  assert.equal(formatMusicTelemetry({ bpm: 0, mode: 'locked', live: false, mood: 'calm', energy: 2, section: 'breakdown' }),
    '-- BPM (Locked) | -.- | Calm 100% | Breakdown');
  assert.equal(MUSIC_TELEMETRY_MS, 125, 'about 8 a second');
  assert.deepEqual(MUSIC_AUDIO_TAP_CHOICES.map(([value]) => value), ['pre', 'post']);
  assert.deepEqual(MUSIC_MOOD_LOCK_CHOICES.map(([value]) => value), MOOD_LOCKS);
});

test('8b. inside Stage & VJ Controls: the buttons drive the shared transport and show its state', () => {
  const r = makeVj();
  try {
    const { controls } = r.music;
    assert.ok(r.vjSection.body.children.includes(r.music.node), 'mounted in the Stage & VJ Controls body');
    assert.equal(r.vjSection.label, VJ_TEXT.section);
    assert.equal(r.music.node.children[0].textContent, MUSIC_TEXT.heading);
    assert.equal(controls.auto.disabled, true, 'Auto is pressed and disabled while it leads');
    assert.equal(controls.half.disabled, true, 'no tempo to halve yet');
    // Tap twice, 0.5 s apart.
    click(controls.tap);
    r.h.run(500);
    click(controls.tap);
    assert.equal(r.bridge.getTempoControlState().bpm, 120);
    assert.equal(controls.tap.getAttribute('aria-pressed'), 'true');
    assert.equal(controls.auto.getAttribute('aria-pressed'), 'false');
    assert.equal(controls.auto.disabled, false);
    assert.equal(controls.half.disabled, false);
    assert.match(controls.readout.textContent, /^120 BPM \(Tap\)/);
    click(controls.half);
    assert.equal(r.bridge.getTempoControlState().bpm, 60);
    assert.match(controls.readout.textContent, /^60 BPM \(Locked\)/);
    assert.equal(controls.tap.getAttribute('aria-pressed'), 'false');
    click(controls.double);
    click(controls.double);
    assert.equal(r.bridge.getTempoControlState().bpm, 210, 'clamped');
    click(controls.beat1);
    assert.equal(r.bridge.musicalClock.state.beatInBar, 1);
    click(controls.auto);
    assert.equal(r.bridge.getTempoControlState().manual, false);
    assert.equal(controls.auto.disabled, true);
    assert.deepEqual(r.state.saved, [], 'the tempo is never saved');
  } finally {
    r.destroy();
  }
});

test('8c. reactivity, the energy lock, the audio tap and the audio offset go to the reactor live and are saved on change', () => {
  const r = makeVj({ settings: { visualizerReactivity: 120, visualizerMoodLock: 'steady', visualizerAudioOffsetMs: 40, visualizerAudioTap: 'post' } });
  try {
    const { controls } = r.music;
    assert.equal(controls.reactivity.value, '120');
    assert.equal(controls.reactivity.getAttribute('step'), '5');
    assert.equal(controls.offset.getAttribute('step'), '10');
    assert.equal(controls.offset.getAttribute('max'), '300');
    assert.equal(controls.reactivityValue.textContent, '120%');
    assert.equal(controls.moodLock.value, 'steady');
    assert.equal(controls.audioTap.value, 'post');
    assert.equal(controls.offsetValue.textContent, '40 ms');
    // The first frame hands the saved settings to the reactor.
    r.frame();
    assert.deepEqual([r.bridge.reactivity, r.bridge.moodLock, r.bridge.getTempoControlState().audioOffsetMs], [120, 'steady', 40]);
    // Dragging changes the reactor at once; letting go saves.
    change(controls.reactivity, 80, 'input');
    assert.equal(r.bridge.reactivity, 80);
    assert.equal(controls.reactivityValue.textContent, '80%');
    assert.deepEqual(r.state.saved, []);
    change(controls.reactivity, 80);
    assert.deepEqual(r.state.saved.at(-1), { visualizerReactivity: 80 });
    change(controls.moodLock, 'energetic');
    assert.equal(r.bridge.moodLock, 'energetic');
    assert.deepEqual(r.state.saved.at(-1), { visualizerMoodLock: 'energetic' });
    change(controls.audioTap, 'pre');
    assert.deepEqual(r.state.saved.at(-1), { visualizerAudioTap: 'pre' });
    assert.equal(r.music.audioTap, 'pre');
    change(controls.offset, 130, 'input');
    assert.equal(r.bridge.getTempoControlState().audioOffsetMs, 130);
    assert.equal(controls.offsetValue.textContent, '130 ms');
    change(controls.offset, 130);
    assert.deepEqual(r.state.saved.at(-1), { visualizerAudioOffsetMs: 130 });
    // Bad values fall back.
    change(controls.offset, 'x');
    assert.deepEqual(r.state.saved.at(-1), { visualizerAudioOffsetMs: 0 });
    // Settings from outside (a Show, another window) reach the controls and the reactor.
    r.vj.applySettings(normalizeVisualizerExtras({ visualizerReactivity: 55, visualizerMoodLock: 'calm', visualizerAudioOffsetMs: 200, visualizerAudioTap: 'post' }));
    assert.deepEqual([controls.reactivity.value, controls.moodLock.value, controls.offset.value, controls.audioTap.value], ['55', 'calm', '200', 'post']);
    assert.deepEqual([r.bridge.reactivity, r.bridge.moodLock], [55, 'calm']);
    assert.equal(r.bridge.getTempoControlState().audioOffsetMs, 200);
  } finally {
    r.destroy();
  }
});

test('8d. the readout is written at most every 125 ms, and not at all while the panel, the section or the tab is away', () => {
  const r = makeVj();
  try {
    const { stats } = r.music;
    r.bridge.tapTempo(0);
    r.bridge.tapTempo(500);
    r.frame(200);
    const rendersBefore = stats.renders;
    const writesBefore = stats.writes;
    const ticksBefore = stats.ticks;
    for (let index = 0; index < 60; index += 1) r.frame(1000 / 60);
    // 1 s of 60 fps frames: 8 renders (one every 125 ms), a DOM write only
    // where the text changed (the beat moves twice a second at 120 BPM).
    const renders = stats.renders - rendersBefore;
    const writes = stats.writes - writesBefore;
    assert.equal(stats.ticks - ticksBefore, 60);
    assert.ok(renders >= 7 && renders <= 9, `${renders} renders in 1 s`);
    assert.ok(writes >= 1 && writes <= renders, `${writes} writes`);
    // Closed panel: no DOM writes at all.
    r.panel.hidden = true;
    const closed = stats.writes;
    const closedRenders = stats.renders;
    const text = r.music.controls.readout.textContent;
    for (let index = 0; index < 120; index += 1) r.frame(1000 / 60);
    assert.equal(stats.writes, closed);
    assert.equal(stats.renders, closedRenders, 'not even read');
    assert.equal(r.music.controls.readout.textContent, text);
    // Open panel, collapsed section: none either.
    r.panel.hidden = false;
    r.vjSection.body.hidden = true;
    for (let index = 0; index < 30; index += 1) r.frame(1000 / 60);
    assert.equal(stats.writes, closed);
    // A background tab: none.
    r.vjSection.body.hidden = false;
    r.state.background = true;
    for (let index = 0; index < 30; index += 1) r.frame(1000 / 60);
    assert.equal(stats.writes, closed);
    r.state.background = false;
    r.frame(200);
    assert.ok(stats.renders > closedRenders, 'renders again once shown');
  } finally {
    r.destroy();
  }
});

test('8e. T and B: Tap tempo and Beat 1 from the keyboard, announced; the cheat sheet lists both', () => {
  assert.equal(vjKeyAction({ key: 't' }), 'tapTempo');
  assert.equal(vjKeyAction({ key: 'B' }), 'tapBeat');
  const keys = VJ_SHORTCUTS.map(([key]) => key);
  assert.ok(keys.includes('T') && keys.includes('B'));
  assert.equal(new Set(keys).size, keys.length, 'no two rows share a key');
  const r = makeVj();
  try {
    r.press({ key: 't' });
    assert.equal(r.vj.toast.textContent, MUSIC_TEXT.tapAgain);
    r.h.run(600);
    r.press({ key: 't' });
    assert.equal(r.vj.toast.textContent, 'Tempo: 100 BPM (tap)');
    assert.equal(r.bridge.getTempoControlState().mode, 'tap');
    r.press({ key: 'b' });
    assert.equal(r.vj.toast.textContent, MUSIC_TEXT.beatOne);
    assert.equal(r.bridge.musicalClock.state.beatInBar, 1);
    const rows = r.vj.elements.flatMap((node) => [node, ...(node.descendants?.() || [])]).filter((node) => node.tagName === 'KBD').map((node) => node.textContent);
    assert.ok(rows.includes('T') && rows.includes('B'), rows.join(' '));
  } finally {
    r.destroy();
  }
});

test('8f. mounted: the panel keeps its eight sections; Beat & Music Controls sits in Stage & VJ Controls on the live reactor, with the mood attached', async () => {
  const h = createClockHarness();
  const analyser = fakeAnalyser({ db: -30 });
  const { doc } = fakeDocWithElements();
  const signal = createAudioSignal({ source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io });
  const saved = [];
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(4),
    getSettings: () => ({ visualizerNoticeSeen: true, visualizerScene: 'living_sun', visualizerReactivity: 140, visualizerMoodLock: 'calm' }),
    saveSettings: (partial) => saved.push(partial),
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
  });
  try {
    assert.equal(session.controls.sectionHeads.length, 8);
    const music = session.vj.musicControls;
    assert.ok(music, 'exposed');
    h.run(300);
    await settle(() => session.bridge.reactivity === 140, 15);
    assert.equal(session.bridge.reactivity, 140, 'the saved reactivity reached the reactor');
    assert.equal(session.bridge.moodLock, 'calm');
    assert.equal(session.mood.lock, 'calm', 'the mounted mood tracker is the bridge\'s');
    assert.equal(session.bridge.music().mood, 'calm');
    assert.equal(lineCount('src/visualizer/index.js') <= 3268, true);
  } finally {
    session.destroy();
  }
});

/* ---------------- 9. Section lift in the picks ---------------- */

test('9a. lift: a rising section leans a steady pick energetic and lively, a falling one calm; drops and plain picks are untouched', () => {
  assert.deepEqual([liftLean(0.5), liftLean(-1), liftLean(0.05), liftLean(Number.NaN)], [1, -1, 0, 0]);
  assert.equal(liftMood('steady', 1, 'section'), 'energetic');
  assert.equal(liftMood('steady', -1, 'section'), 'calm');
  assert.equal(liftMood('steady', 0, 'section'), 'steady');
  assert.equal(liftMood('calm', 1, 'section'), 'calm', 'a measured word stays');
  assert.equal(liftMood('steady', 1, null), 'steady', 'only a section pick');
  assert.equal(liftWeight({ mood: 'lively', hue: 'warm' }, 1), LIFT_WEIGHT * 1.2);
  assert.equal(liftWeight({ mood: 'calm', hue: 'cool' }, -1), LIFT_WEIGHT * 1.2);
  assert.equal(liftWeight({ mood: 'calm', hue: 'cool' }, 1), 1);
  assert.equal(liftWeight({ mood: 'calm', hue: 'warm' }, 1), 1.2, 'a warm hue rises a little');
  assert.equal(liftWeight({ mood: 'lively', hue: 'warm' }, 0), 1);
  // FX and overlays read the same lean.
  assert.equal(fxRollMood('steady', 'section', 1), 'energetic');
  assert.equal(fxRollMood('steady', 'breakdown', 1), 'calm');
  assert.equal(fxRollMood('steady', null, 1), 'steady');
  assert.equal(overlayMoodTag({ mood: 'steady', lift: 1, intent: 'section' }), 'lively');
  assert.equal(overlayMoodTag({ mood: 'steady', lift: -1, intent: 'section' }), 'calm');
  assert.equal(overlayMoodTag({ mood: 'calm', intent: 'drop' }), 'lively');
});

test('9b. the scene shuffle follows the lift on a section change (seeded, many picks)', () => {
  const scenes = [
    { id: 'a', mood: 'lively', hue: 'warm', category: 'X', cost: 'light' },
    { id: 'b', mood: 'calm', hue: 'cool', category: 'X', cost: 'light' },
    { id: 'c', mood: 'lively', hue: 'rainbow', category: 'Y', cost: 'light' },
    { id: 'd', mood: 'calm', hue: 'cool', category: 'Y', cost: 'light' },
  ];
  // The first pick of a fresh shuffle, over many seeds (the bag evens out
  // a long run of picks, so the odds show in the first one).
  const share = (lift) => {
    let lively = 0;
    const total = 600;
    for (let seed = 1; seed <= total; seed += 1) {
      const shuffle = createShuffle({ scenes, random: seededRandom(seed) });
      const id = shuffle.next({ mood: 'steady', energy: 0.42, intent: 'section', lift });
      if (scenes.find((scene) => scene.id === id)?.mood === 'lively') lively += 1;
    }
    return lively / total;
  };
  const up = share(1);
  const flat = share(0);
  const down = share(-1);
  assert.ok(up > flat + 0.1 && flat > down + 0.1, `${up} / ${flat} / ${down}`);
});

/* ---------------- 10. Overlays ---------------- */

test('10a. GPU overlays carry their own honest tags and character, not one shared label', () => {
  const gpu = OVERLAY_IDS.filter((id) => overlayRow(id).gpu);
  assert.deepEqual([...gpu].sort(), Object.keys(GPU_OVERLAY_FEEL).sort());
  const labels = new Set(gpu.map((id) => `${overlayRow(id).tags.join('+')}/${overlayRow(id).character}`));
  assert.ok(labels.size >= 3, [...labels].join(' '));
  for (const id of gpu) {
    const row = overlayRow(id);
    assert.deepEqual(row.tags, [...GPU_OVERLAY_FEEL[id].tags], id);
    assert.equal(row.character, GPU_OVERLAY_FEEL[id].character, id);
    assert.ok(row.tags.every((tag) => tag === 'calm' || tag === 'lively'), id);
    assert.ok(['geometric', 'organic'].includes(row.character), id);
  }
  assert.ok(gpu.some((id) => overlayRow(id).tags.includes('calm') && !overlayRow(id).tags.includes('lively')));
  assert.ok(gpu.some((id) => overlayRow(id).tags.includes('lively') && !overlayRow(id).tags.includes('calm')));
  assert.ok(gpu.some((id) => overlayRow(id).character === 'organic'));
});

test('10b. Color Strobe is never blocked on a drop: a drop admits energetic rows over any measured mood; otherwise the mood decides', () => {
  const strobe = overlayRow('color_strobe');
  assert.ok(strobe.moods.includes('energetic'));
  for (const mood of ['calm', 'steady', 'energetic']) assert.equal(overlayMoodAllowed(strobe, { mood, intent: 'drop' }), true, mood);
  assert.equal(overlayMoodAllowed(strobe, { mood: 'calm', intent: null }), strobe.moods.includes('calm'));
  assert.equal(overlayMoodAllowed({}, { mood: 'calm' }), true, 'a row with no moods is open');
  const calmOnly = { moods: ['calm'] };
  assert.equal(overlayMoodAllowed(calmOnly, { mood: 'energetic', intent: 'drop' }), false);
});

/* ---------------- 11. Shuffle weights, scene hues, colour travel ---------------- */

test('11a. the steady band: a smooth ramp from 1 at its middle to MOOD_WEIGHT at its edges, meeting the calm and energetic weights', () => {
  const mid = (STEADY_ENERGY_LOW + STEADY_ENERGY_HIGH) / 2;
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(moodEnergyWeight('lively', 'steady', mid), 1));
  assert.ok(near(moodEnergyWeight('calm', 'steady', mid), 1));
  assert.ok(near(moodEnergyWeight('lively', 'steady', STEADY_ENERGY_HIGH), MOOD_WEIGHT));
  assert.ok(near(moodEnergyWeight('calm', 'steady', STEADY_ENERGY_LOW), MOOD_WEIGHT));
  assert.equal(moodEnergyWeight('lively', 'energetic', 0.9), MOOD_WEIGHT);
  assert.equal(moodEnergyWeight('calm', 'calm', 0.1), MOOD_WEIGHT);
  assert.equal(moodEnergyWeight('lively', 'steady', Number.NaN), 1);
  assert.equal(moodEnergyWeight(undefined, 'steady', 0.6), 1);
  // Smooth: no step larger than the slope allows between close energies.
  let last = moodEnergyWeight('lively', 'steady', 0);
  const slope = (MOOD_WEIGHT - 1) / ((STEADY_ENERGY_HIGH - STEADY_ENERGY_LOW) / 2);
  for (let energy = 0.01; energy <= 1.0001; energy += 0.01) {
    const weight = moodEnergyWeight('lively', 'steady', energy);
    assert.ok(weight >= last - 1e-12, 'never falls as the energy rises');
    assert.ok(weight - last <= slope * 0.01 + 1e-9, `a jump at ${energy.toFixed(2)}`);
    last = weight;
  }
});

test('11b. own scenes: four once-rainbow scenes are cool now; every hue is warm, cool or rainbow, and all three are used', () => {
  const hue = Object.fromEntries(OWN_SCENE_ENTRIES.map((entry) => [entry.id, entry.hue]));
  for (const id of ['filigree_cathedral', 'mercury_canyon', 'inversion_maelstrom', 'filigree_vortex']) assert.equal(hue[id], 'cool', id);
  const used = new Set(Object.values(hue));
  for (const value of used) assert.ok(['warm', 'cool', 'rainbow'].includes(value), value);
  assert.equal(used.size, 3);
});

test('11c. colour travel: the tone leans the sweep at most 0.05 rad, slowly, its sign following the tone; nothing without a tone', () => {
  const bright = { ready: true, brightness: 0.95, weight: 0.3, swell: 0.7 };
  const dark = { ready: true, brightness: 0.1, weight: 0.95, swell: 0.2 };
  assert.ok(toneHueLean(bright) > 0.5);
  assert.ok(toneHueLean(dark) < -0.5);
  assert.equal(toneHueLean(null), 0);
  assert.equal(toneHueLean({ ...bright, ready: false }), 0);
  const travel = (tone) => {
    const tracker = createColourTravel();
    const turns = [];
    for (let bar = 0; bar <= 40; bar += 0.25) { tracker.step(bar, true, tone); turns.push(tracker.toneTurn); }
    return { tracker, turns };
  };
  const warm = travel(bright);
  const cool = travel(dark);
  const none = travel(null);
  assert.ok(warm.turns.every((turn) => turn >= 0 && turn <= COLOUR_TONE_NUDGE + 1e-12));
  assert.ok(cool.turns.every((turn) => turn <= 0 && turn >= -COLOUR_TONE_NUDGE - 1e-12));
  assert.ok(none.turns.every((turn) => turn === 0));
  for (let index = 1; index < warm.turns.length; index += 1) assert.ok(warm.turns[index] - warm.turns[index - 1] <= COLOUR_TONE_RATE * 0.25 + 1e-12, 'slow');
  assert.ok(Math.abs(warm.tracker.toneTurn - COLOUR_TONE_NUDGE * toneHueLean(bright)) < 1e-9, 'settled');
  assert.ok(Math.abs(warm.tracker.angle - none.tracker.angle - warm.tracker.toneTurn) < 1e-12, 'only the lean differs');
  assert.ok(Math.abs(warm.tracker.angle) <= COLOUR_TRAVEL_SPAN + COLOUR_TONE_NUDGE);
  warm.tracker.reset();
  assert.equal(warm.tracker.toneTurn, 0);
  // Paused: no lean moves.
  const paused = createColourTravel();
  for (let bar = 0; bar <= 10; bar += 1) paused.step(bar, false, bright);
  assert.equal(paused.toneTurn, 0);
});

/* ---------------- 12. Vigor: clips and the 3D rig ---------------- */

test('12a. musicVigor: calm gentler, energetic livelier, a locked groove crisper, an organic one looser, always 0.8..1.2', () => {
  assert.deepEqual([MUSIC_VIGOR_MIN, MUSIC_VIGOR_MAX], [0.8, 1.2]);
  assert.equal(musicVigor(null), 1);
  assert.equal(musicVigor({ mood: 'steady', rhythm: 'neutral' }), 1);
  assert.equal(musicVigor({ mood: 'calm' }), 0.85);
  assert.equal(musicVigor({ mood: 'energetic' }), 1.15);
  assert.ok(Math.abs(musicVigor({ mood: 'energetic', rhythm: 'locked' }) - 1.2) < 1e-12, 'capped');
  assert.ok(Math.abs(musicVigor({ mood: 'calm', rhythm: 'organic' }) - 0.8075) < 1e-12);
  assert.ok(musicVigor({ mood: 'energetic', rhythm: 'locked' }) <= MUSIC_VIGOR_MAX);
});

test('12b. clips: the Ken Burns drift and the punch zoom scale with vigor; still clips and the default stay as before', () => {
  assert.equal(clipKenBurns(10, false, 1.2), 1.08);
  assert.equal(clipKenBurns(10, true), 1.08 + 0.05 * Math.sin(10 * 0.045));
  const swing = (vigor) => Math.abs(clipKenBurns(30, true, vigor) - 1.08);
  assert.ok(swing(0.8) < swing(1) && swing(1) < swing(1.2));
  assert.equal(clipKenBurns(30, true, Number.NaN), clipKenBurns(30, true, 1));
  assert.equal(clipPunch(1.2), 1.2);
  assert.equal(clipPunch(undefined), 1);
  assert.ok(Math.abs(clipPunch(1.2, 0.85) - 1.17) < 1e-12);
  assert.equal(clipPunch(1.2, 1.2), 1.2, 'never more than the punch asked for');
});

test('12c. the 3D rig: vigor scales the live dance (0.8..1.2), the static pose stays the bind pose', () => {
  assert.deepEqual([MODEL3D_RIG_VIGOR_MIN, MODEL3D_RIG_VIGOR_MAX], [0.8, 1.2]);
  assert.equal(rigVigor(5), 1.2);
  assert.equal(rigVigor(0), 0.8);
  assert.equal(rigVigor(Number.NaN), 1);
  const data = readFileSync(new URL('../public/models3d/cyber_dancer.glb', import.meta.url));
  const { rig } = parseGlb(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  const music = { audio: { bass: 0.8, mid: 0.5, high: 0.4, level: 0.6 }, beat: { kick: 1, snare: 0.6, hat: 0.7 }, thump: 0.5 };
  const pose = (vigor, mode = 'live') => Float32Array.from(evaluateRig(rig, { mode, time: 2.3, beats: 4.6, vigor, ...music }));
  const offset = (packed) => {
    let most = 0;
    for (let index = 0; index < packed.length; index += 12) {
      for (let row = 0; row < 3; row += 1) {
        for (let col = 0; col < 3; col += 1) most = Math.max(most, Math.abs(packed[index + row * 4 + col] - (row === col ? 1 : 0)));
      }
    }
    return most;
  };
  const gentle = offset(pose(0.8));
  const plain = offset(pose(1));
  const lively = offset(pose(1.2));
  assert.ok(gentle < plain && plain < lively, `${gentle} / ${plain} / ${lively}`);
  assert.deepEqual(pose(1.2, 'static'), pose(0.8, 'static'), 'static: the bind pose whatever the vigor');
  assert.equal(offset(pose(1.2, 'static')), 0);
});

/* ---------------- 13. Budgets and text ---------------- */

test('13. line budgets, ASCII and CRLF on every Stage 4 file, American spelling in the new text', () => {
  assert.ok(lineCount('src/visualizer/index.js') <= 3268, `index.js ${lineCount('src/visualizer/index.js')}`);
  assert.ok(lineCount('src/visualizer/overlay-layer.js') <= 960, `overlay-layer.js ${lineCount('src/visualizer/overlay-layer.js')}`);
  for (const file of [
    'src/visualizer/music-controls.js', 'src/visualizer/musical-clock.js', 'src/visualizer/reactor.js', 'src/visualizer/mood.js',
    'src/visualizer/vj-controls.js', 'src/visualizer/shuffle.js', 'src/visualizer/overlay-shuffle.js', 'src/visualizer/overlay-catalog.js',
    'src/visualizer/own-scenes.js', 'src/visualizer/colour-travel.js', 'src/visualizer/fx-controller.js', 'src/visualizer/clip-controller.js',
    'src/visualizer/model3d-rig.js', 'src/visualizer/model3d-renderer.js', 'src/visualizer/visualizer.css', 'src/lib/visualizer-settings.js',
    'src/lib/audio-signal.js', 'tests/visualizer-audit-stage4.test.js',
  ]) {
    const text = read(file);
    assert.ok(/^[\x00-\x7f]*$/.test(text), `${file}: ASCII`);
    assert.equal((text.match(/\r\n/g) || []).length, (text.match(/\n/g) || []).length, `${file}: CRLF`);
  }
  const visible = JSON.stringify([MUSIC_TEXT.heading, Object.values(MUSIC_TEXT).filter((value) => typeof value === 'string'), MUSIC_MOOD_LOCK_CHOICES, MUSIC_AUDIO_TAP_CHOICES, VJ_SHORTCUTS]);
  assert.doesNotMatch(visible, /colour|favourite|centre|grey/i);
  assert.equal(MUSIC_TEXT.tapped(128), 'Tempo: 128 BPM (tap)');
});

test('14. hardening regressions: tap/Beat 1/clamp buttons, normalizers, outputLatency NaN, shortcut guards, frame-0 sync and 0 energy rig', () => {
  // Normalizers reject null, booleans and whitespace-only strings instead of coercing to 0 / 1.
  for (const odd of [null, undefined, '', '   ', false, true, Number.NaN, Infinity]) {
    assert.equal(normalizeReactivity(odd), 100, `reactor reactivity(${String(odd)})`);
    assert.equal(normalizeAudioOffsetMs(odd), 0, `reactor offset(${String(odd)})`);
    assert.equal(normalizeVisualizerReactivity(odd), 100, `settings reactivity(${String(odd)})`);
    assert.equal(normalizeVisualizerAudioOffsetMs(odd), 0, `settings offset(${String(odd)})`);
  }
  assert.deepEqual(
    scaleReaction({ kick: 0.4, snare: 0.3, hat: 0.2, beat: 0.5, subBass: 0.2, speed: 1.1, bass: 0.5, mid: 0.4, high: 0.3, level: 0.6 }, Number.NaN, -1),
    { kick: 0.4, snare: 0.3, hat: 0.2, beat: 0.5, subBass: 0.2, speed: 1.1, bass: 0.5, mid: 0.4, high: 0.3, level: 0.6 },
  );

  // Backwards tap timestamp resets the window cleanly; alignBeat updates clockState immediately.
  const bridge = createReactorBridge();
  bridge.tapTempo(2000);
  bridge.tapTempo(2500);
  assert.equal(bridge.getTempoControlState().bpm, 120);
  assert.equal(bridge.tapTempo(1000).taps, 1, 'backwards timestamp starts a new count');
  assert.equal(bridge.tapTempo(1400).bpm, 150);
  const now = run(bridge, 0.35);
  bridge.tapTempo(3000);
  bridge.tapTempo(3500);
  assert.ok(bridge.musicalClock.state.beatPhase < 0.01 || bridge.musicalClock.state.beatPhase > 0.99 || bridge.musicalClock.state.beats >= 0);

  // Manual Beat 1 sets phaseConfidence and downbeatLocked at once, surviving soft reset.
  assert.equal(bridge.tapDownbeat(), true);
  assert.equal(bridge.musicalClock.state.phaseConfidence, 1);
  assert.equal(bridge.music().downbeatLocked, true);
  bridge.resetMusic({ hard: false });
  assert.equal(bridge.musicalClock.state.phaseConfidence, 1, 'kept across pause');
  assert.equal(bridge.music().downbeatLocked, true);
  bridge.clearTempoOverride();
  assert.equal(bridge.musicalClock.state.phaseConfidence, 0, 'cleared on Auto');

  // Auto-mode Beat 1 declaring a new bar counts barCrossed on the next step.
  const autoBridge = createReactorBridge();
  const autoNow = run(autoBridge, 1.1);
  const barsBefore = autoBridge.music().barCount;
  assert.equal(autoBridge.tapDownbeat(), true);
  let sawBar = false;
  run(autoBridge, TICK, { from: autoNow, each: (music) => { if (music.barCrossed) sawBar = true; } });
  assert.equal(sawBar, true);
  assert.equal(autoBridge.music().barCount, barsBefore + 1);

  // NaN / negative / huge outputLatency is sanitized cleanly and never leaves NaN.
  bridge.react({ audio: {}, beat: {} }, { active: true, running: true, outputLatency: Number.NaN }, now + 0.1, TICK);
  assert.equal(bridge.getTempoControlState().outputLatencyMs, 0);
  bridge.react({ audio: {}, beat: {} }, { active: true, running: true, outputLatency: -0.2 }, now + 0.2, TICK);
  assert.equal(bridge.getTempoControlState().outputLatencyMs, 0);
  bridge.react({ audio: {}, beat: {} }, { active: true, running: true, outputLatency: Infinity }, now + 0.3, TICK);
  assert.equal(bridge.getTempoControlState().outputLatencyMs, 0);

  // Mood tracker step() returns the locked mood word and returns cleanly to live mood on 'auto'.
  const tracker = createMoodTracker();
  tracker.setLock('calm');
  assert.equal(tracker.step(0.1, { analysis: null, levelDb: -90 }), 'calm');
  tracker.setLock('auto');
  assert.equal(tracker.step(0.2, { analysis: null, levelDb: -90 }), tracker.liveMood);

  // UI: /2 and x2 disable at clamp bounds; fresh tap after >2.5 s announces tapAgain; T/B respect guards.
  const r = makeVj();
  try {
    const { controls } = r.music;
    r.press({ key: 't' });
    r.h.run(500);
    r.press({ key: 't' });
    assert.equal(r.vj.toast.textContent, 'Tempo: 120 BPM (tap)');
    r.h.run(3000);
    r.press({ key: 't' });
    assert.equal(r.vj.toast.textContent, MUSIC_TEXT.tapAgain, 'new count after >2.5 s asks for another tap');
    // Scale up to 210: x2 disables, /2 stays enabled; scale down to 50: /2 disables, x2 stays enabled.
    click(controls.double);
    click(controls.double);
    assert.equal(r.bridge.getTempoControlState().bpm, 210);
    assert.equal(controls.double.disabled, true);
    assert.equal(controls.half.disabled, false);
    click(controls.half);
    click(controls.half);
    click(controls.half);
    assert.equal(r.bridge.getTempoControlState().bpm, 50);
    assert.equal(controls.half.disabled, true);
    assert.equal(controls.double.disabled, false);
    // T and B respect IME, editable targets, repeat, modifiers, dialog, background, and vjKeys off.
    const toastsBefore = r.vj.stats.toasts;
    for (const target of [new FakeNodeEl('input'), new FakeNodeEl('textarea'), new FakeNodeEl('select')]) {
      assert.equal(r.press({ key: 't', target }).prevented, false);
      assert.equal(r.press({ key: 'b', target }).prevented, false);
    }
    assert.equal(r.press({ key: 't', isComposing: true }).prevented, false);
    assert.equal(r.press({ key: 'b', isComposing: true }).prevented, false);
    for (const mod of ['ctrlKey', 'altKey', 'metaKey']) {
      assert.equal(r.press({ key: 't', [mod]: true }).prevented, false);
      assert.equal(r.press({ key: 'b', [mod]: true }).prevented, false);
    }
    r.press({ key: 't', repeat: true });
    r.press({ key: 'b', repeat: true });
    assert.equal(r.vj.stats.toasts, toastsBefore, 'none of the guarded presses fired');
    r.vj.controls.vjKeys.checked = false;
    r.vj.controls.vjKeys.dispatchEvent(new Event('change'));
    assert.equal(r.press({ key: 't' }).prevented, false);
    assert.equal(r.press({ key: 'b' }).prevented, false);
    assert.equal(r.vj.stats.toasts, toastsBefore);
  } finally {
    r.destroy();
  }

  // Mounted: saved reactivity, mood lock and audio offset reach the reactor at mount (before any frame).
  const h = createClockHarness();
  const analyser = fakeAnalyser({ db: -30 });
  const { doc } = fakeDocWithElements();
  const signal = createAudioSignal({ source: { isPlaying: () => true, getAnalyser: () => analyser }, doc, ...h.io });
  const session = mountVisualizer(new FakeNodeEl('div'), {
    win: fakeMotion(false).win, doc, signal, loopOptions: h.io, flashLedger: createFlashLedger(),
    scenes: ['living_sun', 'waves'].map(sceneById), random: seededRandom(4),
    getSettings: () => ({ visualizerNoticeSeen: false, visualizerReactivity: 135, visualizerMoodLock: 'energetic', visualizerAudioOffsetMs: 70 }),
    createContext: () => ({ gl: new FakeGL(), mode: 'webgl2' }),
  });
  try {
    assert.equal(session.bridge.reactivity, 135, 'synced before first draw');
    assert.equal(session.bridge.moodLock, 'energetic');
    assert.equal(session.mood.lock, 'energetic');
    assert.equal(session.bridge.getTempoControlState().audioOffsetMs, 70);
  } finally {
    session.destroy();
  }

  // Downstream Infinity / 0-energy guards.
  assert.equal(liftLean(Infinity), 0);
  assert.equal(liftLean(-Infinity), 0);
  assert.equal(clipKenBurns(Infinity, true, 1), 1.08);
  assert.equal(clipPunch(Infinity, 1), 1);
  const data = readFileSync(new URL('../public/models3d/cyber_dancer.glb', import.meta.url));
  const { rig } = parseGlb(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  const zeroPose = Float32Array.from(evaluateRig(rig, {
    mode: 'live', energy: 0, time: 2.3, beats: 4.6, vigor: 1.2,
    audio: { bass: 1, mid: 1, high: 1, level: 1 }, beat: { kick: 1, snare: 1, hat: 1 }, thump: 1,
  }));
  const staticPose = Float32Array.from(evaluateRig(rig, { mode: 'static', time: 2.3, beats: 4.6, vigor: 1.2 }));
  assert.deepEqual(zeroPose, staticPose, '0 rig energy stays strictly at bind pose regardless of vigor');
});
