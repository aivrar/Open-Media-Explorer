/**
 * Beat & Music Controls: a subsection of Stage & VJ Controls (vj-controls.js
 * mounts it there, so the panel keeps its eight sections). What the beat
 * reactor (reactor.js) hears, shown plainly, and the hands to correct it:
 *
 *   Readout     tempo (and whether it is detected, tapped or held), bar and
 *               beat, the measured energy, and the song section. Written
 *               at most every MUSIC_TELEMETRY_MS (about 8 a second), and only
 *               while the panel and this section are open: no DOM write at
 *               all while they are closed.
 *   Tempo       Tap (T), /2, x2, Beat 1 (B) and Auto, on the one shared
 *               transport every layer follows (reactor.js tapTempo,
 *               scaleTempo, tapDownbeat, clearTempoOverride).
 *   Reactivity  50 to 150 percent of the hits and levels, before the flash
 *               limiter (its caps hold at any setting).
 *   Energy lock Auto, or hold the reported energy word at Calm, Steady or
 *               Energetic (the picture still reacts to the sound).
 *   Audio tap   where the visuals hear the sound: before the EQ (clean) or
 *               after it (the player applies visualizerAudioTap).
 *   Audio offset  0 to 300 ms: the beat grid later, for Bluetooth or far
 *               speakers (the audio output's own latency is added on its own).
 *
 * The readings are physical ones (tempo, beat position, loudness and
 * spectral energy, build and drop structure); nothing here guesses an emotion.
 * No timer or frame of its own: tick() rides on the frames drawn.
 */

import {
  VISUALIZER_AUDIO_OFFSET_MAX_MS, VISUALIZER_AUDIO_OFFSET_STEP_MS, VISUALIZER_REACTIVITY_MAX, VISUALIZER_REACTIVITY_MIN,
  VISUALIZER_REACTIVITY_STEP, normalizeVisualizerAudioOffsetMs, normalizeVisualizerAudioTap, normalizeVisualizerMoodLock,
  normalizeVisualizerReactivity,
} from '../lib/visualizer-settings.js';
import { MANUAL_MAX_BPM, MANUAL_MIN_BPM } from './musical-clock.js';

/** The readout is written at most this often (ms): about 8 a second. */
export const MUSIC_TELEMETRY_MS = 125;

export const MUSIC_TEXT = Object.freeze({
  heading: 'Beat & Music Controls',
  readoutLabel: 'Beat readout',
  readoutTitle: 'Tempo (how it is set) | bar.beat in the phrase | measured energy | song section',
  tempo: 'Tempo',
  tap: 'Tap',
  tapTitle: 'Tap along with the beat (T): two taps or more set the tempo',
  half: '/2',
  halfLabel: 'Half tempo',
  double: 'x2',
  doubleLabel: 'Double tempo',
  beat1: 'Beat 1',
  beat1Title: 'Mark this beat as the first of the bar (B)',
  auto: 'Auto',
  autoTitle: 'Go back to the detected tempo',
  reactivity: 'Reactivity',
  reactivityTitle: 'How strongly the picture reacts to the sound (the flash limits still apply)',
  moodLock: 'Energy lock',
  moodLockTitle: 'Hold the energy reading at one level (the picture still reacts to the sound)',
  audioTap: 'Audio tap',
  audioTapTitle: 'Read the sound before the EQ (clean) or after it, as you hear it',
  offset: 'Audio offset',
  offsetTitle: 'Show the beat later, for Bluetooth or far speakers',
  tapAgain: 'Tap again to set the tempo',
  tapped: (bpm) => `Tempo: ${bpm} BPM (tap)`,
  beatOne: 'Beat 1 marked',
});

export const MUSIC_MOOD_LOCK_CHOICES = Object.freeze([
  ['auto', 'Auto'], ['calm', 'Calm'], ['steady', 'Steady'], ['energetic', 'Energetic'],
]);
export const MUSIC_AUDIO_TAP_CHOICES = Object.freeze([['pre', 'Pre-EQ (clean)'], ['post', 'Post-EQ']]);

const MODE_LABELS = Object.freeze({ auto: 'Auto', tap: 'Tap', locked: 'Locked' });
const MOOD_LABELS = Object.freeze({ calm: 'Calm', steady: 'Steady', energetic: 'Energetic' });
const SECTION_LABELS = Object.freeze({
  idle: 'Idle', groove: 'Groove', build: 'Build', drop: 'Drop', breakdown: 'Breakdown',
});

/** The readout's line for reactor.getTempoControlState() `state`:
 *  "128 BPM (Auto) | 3.2 | Steady 46% | Groove". */
export function formatMusicTelemetry(state) {
  if (!state) return '-- BPM (Auto) | -.- | -- | Idle';
  const bpm = state.bpm > 0 ? String(Math.round(state.bpm)) : '--';
  const mode = MODE_LABELS[state.mode] || MODE_LABELS.auto;
  const position = state.live && Number.isFinite(state.barInPhrase) && Number.isFinite(state.beatInBar)
    ? `${state.barInPhrase}.${state.beatInBar}` : '-.-';
  const word = MOOD_LABELS[state.mood] || MOOD_LABELS.steady;
  const percent = Math.round(Math.max(0, Math.min(1, Number(state.energy) || 0)) * 100);
  const energy = `${word} ${percent}%${state.moodLock && state.moodLock !== 'auto' ? ' (lock)' : ''}`;
  const section = SECTION_LABELS[state.section] || SECTION_LABELS.idle;
  return `${bpm} BPM (${mode}) | ${position} | ${energy} | ${section}`;
}

function slider(el, label, className, min, max, step) {
  const field = el('label', `viz-field viz-bright-field viz-music-slider ${className}-field`);
  const input = el('input', `viz-brightness ${className}`, {
    type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label,
  });
  const value = el('span', 'viz-bright-value', { 'aria-hidden': 'true' });
  field.append(el('span', 'viz-label', {}, label), input, value);
  return { field, input, value };
}

/**
 * @param {object} deps
 *   el, selectField, listen (the panel's makers), extras (the settings),
 *   saveSettings(partial), reactor() (the beat reactor, or null), clock()
 *   (ms), shown() (the panel and this section are open), announce(text)
 *   (a short message over the picture, for the keys)
 */
export function createMusicControls({
  el, selectField, listen, extras = {}, saveSettings = () => {}, reactor = () => null, clock = () => Date.now(),
  shown = () => true, announce = () => {},
} = {}) {
  let reactivity = normalizeVisualizerReactivity(extras.visualizerReactivity);
  let moodLock = normalizeVisualizerMoodLock(extras.visualizerMoodLock);
  let offsetMs = normalizeVisualizerAudioOffsetMs(extras.visualizerAudioOffsetMs);
  let audioTap = normalizeVisualizerAudioTap(extras.visualizerAudioTap);
  let applied = null; // the reactor the settings were last handed to
  let shownAt = Number.NEGATIVE_INFINITY;
  const stats = { writes: 0, renders: 0, ticks: 0 };

  const node = el('div', 'viz-music', { role: 'group', 'aria-label': MUSIC_TEXT.heading });
  const heading = el('h3', 'viz-music-heading', {}, MUSIC_TEXT.heading);
  const readout = el('p', 'viz-music-readout', { 'aria-label': MUSIC_TEXT.readoutLabel, title: MUSIC_TEXT.readoutTitle }, formatMusicTelemetry(null));
  const tempoRow = el('div', 'viz-music-tempo', { role: 'group', 'aria-label': MUSIC_TEXT.tempo });
  const button = (className, text, attributes) => el('button', `viz-btn viz-music-btn ${className}`, { type: 'button', ...attributes }, text);
  const tapButton = button('viz-music-tap', MUSIC_TEXT.tap, { title: MUSIC_TEXT.tapTitle, 'aria-pressed': 'false' });
  const halfButton = button('viz-music-half', MUSIC_TEXT.half, { title: MUSIC_TEXT.halfLabel, 'aria-label': MUSIC_TEXT.halfLabel });
  const doubleButton = button('viz-music-double', MUSIC_TEXT.double, { title: MUSIC_TEXT.doubleLabel, 'aria-label': MUSIC_TEXT.doubleLabel });
  const beatButton = button('viz-music-beat1', MUSIC_TEXT.beat1, { title: MUSIC_TEXT.beat1Title });
  const autoButton = button('viz-music-auto', MUSIC_TEXT.auto, { title: MUSIC_TEXT.autoTitle, 'aria-pressed': 'true' });
  tempoRow.append(tapButton, halfButton, doubleButton, beatButton, autoButton);
  const reactivityField = slider(el, MUSIC_TEXT.reactivity, 'viz-music-reactivity',
    VISUALIZER_REACTIVITY_MIN, VISUALIZER_REACTIVITY_MAX, VISUALIZER_REACTIVITY_STEP);
  reactivityField.input.title = MUSIC_TEXT.reactivityTitle;
  const moodField = selectField(MUSIC_TEXT.moodLock, 'viz-music-mood-lock', MUSIC_MOOD_LOCK_CHOICES);
  moodField.select.title = MUSIC_TEXT.moodLockTitle;
  const tapField = selectField(MUSIC_TEXT.audioTap, 'viz-music-audio-tap', MUSIC_AUDIO_TAP_CHOICES);
  tapField.select.title = MUSIC_TEXT.audioTapTitle;
  const offsetField = slider(el, MUSIC_TEXT.offset, 'viz-music-offset', 0, VISUALIZER_AUDIO_OFFSET_MAX_MS, VISUALIZER_AUDIO_OFFSET_STEP_MS);
  offsetField.input.title = MUSIC_TEXT.offsetTitle;
  node.append(heading, readout, tempoRow, reactivityField.field, moodField.field, tapField.field, offsetField.field);

  const bridge = () => { try { return reactor() || null; } catch (_) { return null; } };
  const stateOf = (r) => { try { return r?.getTempoControlState?.() || null; } catch (_) { return null; } };

  /** The settings handed to the reactor (once per reactor, and on change). */
  function push(r = bridge()) {
    applied = r;
    if (!r) return;
    r.setReactivity?.(reactivity);
    r.setMoodLock?.(moodLock);
    r.setAudioOffsetMs?.(offsetMs);
  }

  function showChoices() {
    reactivityField.input.value = String(reactivity);
    reactivityField.value.textContent = `${reactivity}%`;
    moodField.select.value = moodLock;
    tapField.select.value = audioTap;
    offsetField.input.value = String(offsetMs);
    offsetField.value.textContent = `${offsetMs} ms`;
  }

  /** The tempo buttons for `state`: Tap pressed while tapped, Auto pressed
   *  (and disabled) while the detected tempo leads, /2 and x2 only with a
   *  tempo to scale and room to scale it. Writes only what changed. */
  function showButtons(state) {
    const mode = state?.mode || 'auto';
    const tempo = state?.bpm > 0;
    const atMin = Boolean(state?.manual && state.bpm <= MANUAL_MIN_BPM);
    const atMax = Boolean(state?.manual && state.bpm >= MANUAL_MAX_BPM);
    const set = (node2, name, value) => { if (node2.getAttribute(name) !== value) node2.setAttribute(name, value); };
    set(tapButton, 'aria-pressed', mode === 'tap' ? 'true' : 'false');
    set(autoButton, 'aria-pressed', mode === 'auto' ? 'true' : 'false');
    if (autoButton.disabled !== (mode === 'auto')) autoButton.disabled = mode === 'auto';
    if (halfButton.disabled !== (!tempo || atMin)) halfButton.disabled = !tempo || atMin;
    if (doubleButton.disabled !== (!tempo || atMax)) doubleButton.disabled = !tempo || atMax;
  }

  /** The readout and the buttons now (a DOM write only where text changed). */
  function render(state = stateOf(bridge())) {
    const text = formatMusicTelemetry(state);
    if (readout.textContent !== text) {
      readout.textContent = text;
      stats.writes += 1;
    }
    showButtons(state);
  }

  /* ---- Actions (buttons and keys) ---- */
  function tap({ announceIt = false } = {}) {
    const r = bridge();
    if (!r?.tapTempo) return null;
    const state = r.tapTempo(clock());
    if (announceIt) announce(state?.mode === 'tap' && state.bpm > 0 && state.taps >= 2 ? MUSIC_TEXT.tapped(Math.round(state.bpm)) : MUSIC_TEXT.tapAgain);
    if (shown()) render(state);
    return state;
  }
  function scale(factor) {
    const r = bridge();
    const done = Boolean(r?.scaleTempo?.(factor));
    if (shown()) render();
    return done;
  }
  function beatOne({ announceIt = false } = {}) {
    const r = bridge();
    const done = Boolean(r?.tapDownbeat?.());
    if (announceIt && r) announce(MUSIC_TEXT.beatOne);
    if (shown()) render();
    return done;
  }
  function auto() {
    const r = bridge();
    const done = Boolean(r?.clearTempoOverride?.());
    if (shown()) render();
    return done;
  }

  listen(tapButton, 'click', () => tap());
  listen(halfButton, 'click', () => scale(0.5));
  listen(doubleButton, 'click', () => scale(2));
  listen(beatButton, 'click', () => beatOne());
  listen(autoButton, 'click', () => auto());
  listen(reactivityField.input, 'input', () => {
    reactivity = normalizeVisualizerReactivity(reactivityField.input.value);
    reactivityField.value.textContent = `${reactivity}%`;
    bridge()?.setReactivity?.(reactivity);
  });
  listen(reactivityField.input, 'change', () => {
    reactivity = normalizeVisualizerReactivity(reactivityField.input.value);
    showChoices();
    bridge()?.setReactivity?.(reactivity);
    saveSettings({ visualizerReactivity: reactivity });
  });
  listen(moodField.select, 'change', () => {
    moodLock = normalizeVisualizerMoodLock(moodField.select.value);
    showChoices();
    bridge()?.setMoodLock?.(moodLock);
    saveSettings({ visualizerMoodLock: moodLock });
    if (shown()) render();
  });
  listen(tapField.select, 'change', () => {
    audioTap = normalizeVisualizerAudioTap(tapField.select.value);
    showChoices();
    saveSettings({ visualizerAudioTap: audioTap });
  });
  listen(offsetField.input, 'input', () => {
    offsetMs = normalizeVisualizerAudioOffsetMs(offsetField.input.value);
    offsetField.value.textContent = `${offsetMs} ms`;
    bridge()?.setAudioOffsetMs?.(offsetMs);
  });
  listen(offsetField.input, 'change', () => {
    offsetMs = normalizeVisualizerAudioOffsetMs(offsetField.input.value);
    showChoices();
    bridge()?.setAudioOffsetMs?.(offsetMs);
    saveSettings({ visualizerAudioOffsetMs: offsetMs });
  });

  showChoices();
  showButtons(null);

  function sync() {
    const r = bridge();
    if (r !== applied) push(r);
    return r;
  }

  return {
    node,
    controls: {
      readout, tap: tapButton, half: halfButton, double: doubleButton, beat1: beatButton, auto: autoButton,
      reactivity: reactivityField.input, reactivityValue: reactivityField.value, moodLock: moodField.select,
      audioTap: tapField.select, offset: offsetField.input, offsetValue: offsetField.value,
    },
    stats,
    tap,
    scale,
    beatOne,
    auto,
    render,
    sync,
    /** Settings from outside (Shows, another window). */
    applySettings(more = {}) {
      reactivity = normalizeVisualizerReactivity(more.visualizerReactivity);
      moodLock = normalizeVisualizerMoodLock(more.visualizerMoodLock);
      offsetMs = normalizeVisualizerAudioOffsetMs(more.visualizerAudioOffsetMs);
      audioTap = normalizeVisualizerAudioTap(more.visualizerAudioTap);
      showChoices();
      push();
      if (shown()) render();
    },
    /** Once a drawn frame (vj-controls.js afterDraw): a new reactor gets the
     *  settings; the readout is written at most every MUSIC_TELEMETRY_MS,
     *  and only while shown() (nothing at all while closed). */
    tick() {
      stats.ticks += 1;
      const r = sync();
      if (!shown()) return false;
      const now = clock();
      if (!Number.isFinite(now)) return false;
      if (now - shownAt < MUSIC_TELEMETRY_MS && now >= shownAt) return false;
      shownAt = now;
      stats.renders += 1;
      render(stateOf(r));
      return true;
    },
    get reactivity() { return reactivity; },
    get moodLock() { return moodLock; },
    get audioOffsetMs() { return offsetMs; },
    get audioTap() { return audioTap; },
  };
}
