/** Accessible, automatically persisted equalizer overlay. */

import {
  canSaveFavoriteEq, cloneEqCurve, eqCurveHasGain, EQ_GAIN_STEP_DB, EQ_MAX_DB, EQ_MAX_Q, EQ_MIN_DB, EQ_MIN_Q,
  EQ_PREAMP_MAX_DB, EQ_PREAMP_MIN_DB, loadComputerEqPins, getEqPreset, hasFavoriteEq, isEqCurveBypassed, isEqCurveFlat,
  loadEqState, normalizeEqCurve, removeCustomEqPreset, saveEqState, setCustomEqPreset,
  MAX_EQ_PRESET_NAME, roundEqDb, setEqBypassed, setHideBuiltInPresets, setScopedEq,
  setFavoriteEqScope, setStationEqPreset, uniqueEqPresetName,
} from './eq-store.js';
import { closeEqQuickMenu, initEqQuickMenu } from './eq-quick-menu.js';
import {
  BUILT_IN_EQ_PRESETS, createCustomEqPresetKey, customEqPresetId,
  customEqPresetKey, getBuiltInEqPreset, isBuiltInEqPreset,
} from './eq-presets.js';
import { computerGroupKey } from './computer-catalog.js';
import { getComputerLibrary, subscribeComputerLibrary } from './computer-library.js';
import { onComputerFolderNamesChange } from './computer-folder-names.js';
import {
  assignComputerPins, computerEqIndex, currentComputerPin, effectiveItemEq, libraryFilters,
} from './eq-computer-pins.js';
import { savedEqStations, trackEqStations } from './eq-stations.js';
import { getPlaylists, loadPlaylists, playlistsLoaded } from './playlists.js';
import { getAudioFrequencyResponse, getAudioSampleRate, getDeEsserReductionDb, previewEqCurve } from './player.js';
import { addFavorite, emit, getState, isFavorite, subscribe } from './state.js';
import { clearPersistenceFailure, reportPersistenceFailure } from './persistence-notice.js';
import { ProfileStorageBudgetError } from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import {
  DE_ESSER_DEFAULT_HZ, DE_ESSER_MIN_HZ, DE_ESSER_MAX_HZ,
  EQ_DEFAULT_Q, EQ_HPF_MAX_HZ, EQ_HPF_MIN_HZ, EQ_LPF_MAX_HZ, EQ_LPF_MIN_HZ,
  deEsserHighBand, deEsserSettings, EQ_PASS_SLOPES, normalizeEqPassSlope,
} from './eq-curve.js';

// The studio styles live in ../styles/eq.css. Vite turns this eager glob into
// a plain side-effect import of the stylesheet; Node (the unit tests) has no
// import.meta.env and cannot load .css, so it skips the line.
if (import.meta.env) import.meta.glob('../styles/eq.css', { eager: true });

const PERSIST_DEBOUNCE_MS = 150;
const BAND_LABELS = Object.freeze(['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']);
const BAND_HZ = Object.freeze([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
const RESPONSE_FREQUENCIES = Object.freeze(Array.from({ length: 65 }, (_, index) => (
  20 * ((20000 / 20) ** (index / 64))
)));
// Graph geometry: 640 x 116 view box, 0 dB at y 58, +/-18 dB at the edges.
const GRAPH_MID = 58;
const GRAPH_DB = 18;
const GRAPH_MIN_HZ = 20;
const GRAPH_MAX_HZ = 20000;
const GRAPH_LOG_SPAN = Math.log(GRAPH_MAX_HZ / GRAPH_MIN_HZ);
const CUTOFF_EDGE_SNAP = 0.006;
const GRAPH_GRID_DB = Object.freeze([12, 6, -6, -12]);
// Rotary knobs turn through 270 degrees, 0 at the top.
const KNOB_HALF = 135;
const DETENT_DEG = 7;
const KNOB_DRAG_PX = 240;
const KNOB_Q_WHEEL_DEG = 270 / 40;
const WHEEL_NOTCH_PX = 100;
// Full-scale input can produce 39 dB of reduction at maximum strength.
const GR_METER_MAX_DB = 40;
const KNOB_HINT = 'Drag up/right or down/left to turn (Shift for fine), scroll, or double-click to reset';

let activeOverlay = null;

const graphY = (db) => GRAPH_MID - Math.max(-GRAPH_DB, Math.min(GRAPH_DB, db)) * (GRAPH_MID / GRAPH_DB);
const graphX = (hz) => 640 * Math.log(hz / GRAPH_MIN_HZ) / GRAPH_LOG_SPAN;

export function formatCutoffHz(hz) {
  const value = Math.round(Number(hz) || 0);
  if (value <= 0) return 'Off';
  if (value >= 1000) {
    const khz = (value / 1000).toFixed(1).replace(/\.0$/, '');
    return `${khz} kHz`;
  }
  return `${value} Hz`;
}

// Keep 10 Hz fine steps and previously saved integer-Hz settings visible.
const crossoverKhz = hz => Number.isInteger(hz / 1000) ? (hz / 1000).toFixed(1) : String(hz / 1000);
const formatCrossover = hz => `${crossoverKhz(hz)} kHz`;
const crossoverSpeech = hz => `${crossoverKhz(hz)} kilohertz`;

function formatCutoffSpeech(hz) {
  const value = Math.round(Number(hz) || 0);
  if (value <= 0) return 'Off';
  if (value >= 1000) {
    const khz = (value / 1000).toFixed(1).replace(/\.0$/, '');
    return `${khz} kilohertz`;
  }
  return `${value} hertz`;
}

export function cutoffRatioFromHz(kind, hz) {
  const value = Number(hz) || 0;
  if (value <= 0) return kind === 'lowPass' ? 1 : 0;
  const clamped = Math.max(GRAPH_MIN_HZ, Math.min(GRAPH_MAX_HZ, value));
  return Math.log(clamped / GRAPH_MIN_HZ) / GRAPH_LOG_SPAN;
}

export function cutoffHzFromRatio(kind, ratio) {
  const t = Math.max(0, Math.min(1, Number(ratio) || 0));
  const hz = GRAPH_MIN_HZ * ((GRAPH_MAX_HZ / GRAPH_MIN_HZ) ** t);
  if (kind === 'deEsserFreq') {
    return Math.max(DE_ESSER_MIN_HZ, Math.min(DE_ESSER_MAX_HZ, Math.round(hz / 100) * 100));
  }
  if (kind === 'highPass') {
    if (t <= CUTOFF_EDGE_SNAP) return 0;
    return Math.round(Math.max(EQ_HPF_MIN_HZ, Math.min(EQ_HPF_MAX_HZ, hz)));
  }
  if (1 - t <= CUTOFF_EDGE_SNAP) return 0;
  const rounded = Math.round(hz / 50) * 50;
  return Math.max(EQ_LPF_MIN_HZ, Math.min(EQ_LPF_MAX_HZ, rounded));
}

export function stepCutoffHz(kind, currentHz, direction, { fine = false, large = false } = {}) {
  const dir = Math.sign(direction);
  if (!dir) return Math.round(Number(currentHz) || 0);
  const hz = Math.round(Number(currentHz) || 0);
  if (kind === 'deEsserFreq') {
    const step = large ? 1000 : fine ? 10 : 100;
    return Math.max(DE_ESSER_MIN_HZ, Math.min(DE_ESSER_MAX_HZ, hz + dir * step));
  }
  const factor = 2 ** (large ? 0.5 : (fine ? 1 / 24 : 1 / 6));
  if (kind === 'highPass') {
    if (dir > 0) {
      if (hz <= 0) return fine ? EQ_HPF_MIN_HZ : 25;
      return Math.min(EQ_HPF_MAX_HZ, Math.max(hz + 1, Math.round(hz * factor)));
    }
    if (hz <= 0) return 0;
    const next = Math.min(hz - 1, Math.round(hz / factor));
    return hz <= EQ_HPF_MIN_HZ || next < EQ_HPF_MIN_HZ ? 0 : next;
  }
  if (dir < 0) {
    if (hz <= 0) {
      const start = Math.round((EQ_LPF_MAX_HZ / factor) / 50) * 50;
      return Math.max(EQ_LPF_MIN_HZ, Math.min(EQ_LPF_MAX_HZ, start));
    }
    const raw = Math.round((hz / factor) / 50) * 50;
    const next = raw >= hz ? hz - 50 : raw;
    return Math.max(EQ_LPF_MIN_HZ, next);
  }
  if (hz <= 0) return 0;
  const raw = Math.round((hz * factor) / 50) * 50;
  const next = raw <= hz ? hz + 50 : raw;
  return next >= EQ_LPF_MAX_HZ ? 0 : next;
}

function controlRange(kind) {
  if (kind === 'deEsser') return { min: 0, max: 100 };
  if (kind === 'preamp') return { min: EQ_PREAMP_MIN_DB, max: EQ_PREAMP_MAX_DB };
  if (kind === 'q') return { min: EQ_MIN_Q, max: EQ_MAX_Q };
  return { min: EQ_MIN_DB, max: EQ_MAX_DB };
}

function controlDefault(kind, index) {
  return kind === 'q' ? EQ_DEFAULT_Q[index] ?? 1 : 0;
}

/** Knob angle in degrees: preamp is bipolar (0 dB at the top), Q is logarithmic. */
export function eqKnobAngle(kind, value) {
  const { min, max } = controlRange(kind);
  if (kind === 'q') {
    const q = Math.max(min, Math.min(max, value));
    return -KNOB_HALF + 2 * KNOB_HALF * Math.log(q / min) / Math.log(max / min);
  }
  return value < 0 ? KNOB_HALF * value / -min : KNOB_HALF * value / max;
}

/** The control value a knob angle stands for, rounded to the control's step. */
export function eqKnobValue(kind, angle) {
  const { min, max } = controlRange(kind);
  const turn = Math.max(-KNOB_HALF, Math.min(KNOB_HALF, angle));
  if (kind === 'q') {
    const q = min * (max / min) ** ((turn + KNOB_HALF) / (2 * KNOB_HALF));
    return Math.round(q * 100) / 100;
  }
  return roundEqDb(turn < 0 ? turn / KNOB_HALF * -min : turn / KNOB_HALF * max);
}

// Drag coordinates reserve seven degrees on either side of the default.
function detentAngle(angle, center, inverse = false) {
  const delta = angle - center;
  const span = KNOB_HALF - Math.sign(delta) * center;
  const distance = Math.abs(delta);
  const travel = inverse ? DETENT_DEG + distance * (span - DETENT_DEG) / span
    : Math.max(0, distance - DETENT_DEG) * span / (span - DETENT_DEG);
  return center + Math.sign(delta) * travel;
}

function knobMarkup() {
  const ticks = Array.from({ length: 11 }, (_, step) => {
    const radians = (-KNOB_HALF + step * 27 - 90) * Math.PI / 180;
    const point = (radius) => `${(32 + radius * Math.cos(radians)).toFixed(2)} ${(32 + radius * Math.sin(radians)).toFixed(2)}`;
    return `M${point(29)} L${point(31.5)}`;
  }).join(' ');
  // One 270-degree arc; pathLength makes dash lengths read as degrees.
  const arc = 'M13.62 50.38 A26 26 0 1 1 50.38 50.38';
  return `<i class="eq-knob" data-eq-knob title="${KNOB_HINT}" aria-hidden="true">
      <svg viewBox="0 0 64 64" focusable="false">
        <path class="eq-knob-ticks" d="${ticks}" />
        <path class="eq-knob-track" d="${arc}" pathLength="270" />
        <path class="eq-knob-value" d="${arc}" pathLength="270" />
        <circle class="eq-knob-bezel" cx="32" cy="32" r="21" />
        <circle class="eq-knob-cap" cx="32" cy="32" r="17.5" />
        <ellipse class="eq-knob-shine" cx="28.5" cy="26" rx="10" ry="6.5" />
        <g class="eq-knob-rotor"><line x1="32" y1="17" x2="32" y2="25" /><circle cx="32" cy="14.5" r="1.6" /></g>
      </svg>
    </i>`;
}

function sliderMarkup(kind, index, label, minimum, maximum) {
  const dataIndex = index == null ? '' : ` data-index="${index}"`;
  const name = kind === 'preamp' ? 'Preamp' : `${label}Hz band`;
  const visual = kind === 'preamp' ? knobMarkup()
    : '<i class="eq-fader-well" aria-hidden="true"><i class="eq-fader-zero"></i><i class="eq-fader-fill"></i></i>';
  return `<label class="eq-band${kind === 'preamp' ? ' is-preamp eq-knob-host' : ''}" data-eq-control>
    <output data-eq-value="${kind}${index ?? ''}">0 dB</output>
    ${visual}
    <input class="eq-band-slider" type="range" min="${minimum}" max="${maximum}" step="${EQ_GAIN_STEP_DB}" value="0"
      data-kind="${kind}"${dataIndex} aria-orientation="vertical" aria-label="${name} gain" aria-valuetext="0 decibels" />
    <span>${label}</span>
  </label>`;
}

function graphGridMarkup() {
  const rows = GRAPH_GRID_DB.map((db) => (
    `<line class="eq-grid-db" x1="0" y1="${graphY(db).toFixed(2)}" x2="640" y2="${graphY(db).toFixed(2)}" />`
  )).join('');
  const columns = BAND_HZ.map((hz) => (
    `<line class="eq-grid-hz" x1="${graphX(hz).toFixed(2)}" y1="0" x2="${graphX(hz).toFixed(2)}" y2="116" />`
  )).join('');
  return `<g class="eq-grid">${columns}${rows}</g>`;
}

// <b>, not <span>: base.css places the -18 / 0 dB / +18 spans by nth-of-type.
function graphLabelMarkup() {
  return GRAPH_GRID_DB.map((value) => (
    `<b class="eq-grid-label${Math.abs(value) < 12 ? ' is-minor' : ''}" style="top: ${(graphY(value) / 116 * 100).toFixed(2)}%">${value > 0 ? '+' : ''}${value}</b>`
  )).join('');
}

function displayDb(value) {
  const rounded = roundEqDb(value);
  return `${rounded > 0 ? '+' : ''}${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} dB`;
}

function curveSelection(curve, eqState) {
  if (isBuiltInEqPreset(curve.presetId)) return `builtin:${curve.presetId}`;
  const key = customEqPresetKey(curve.presetId);
  if (key && Object.hasOwn(eqState.customPresets, key)) return `custom:${key}`;
  return 'manual';
}

export function curveAfterEqInput(value, { kind, index = -1, gain }) {
  const curve = normalizeEqCurve(value);
  // Preamp is a master headroom/level control, not a frequency-shape edit.
  // Keep the chosen built-in/custom identity when only preamp changes.
  if (kind === 'preamp') {
    return normalizeEqCurve({ ...curve, preamp: gain, presetId: curve.presetId });
  }
  const key = customEqPresetKey(curve.presetId);
  const presetId = key ? curve.presetId : 'manual';
  if (kind === 'highPass' || kind === 'lowPass') {
    return normalizeEqCurve({ ...curve, [`${kind}Hz`]: gain, presetId });
  }
  if (kind === 'deEsser' || kind === 'deEsserFreq') {
    return normalizeEqCurve({ ...curve, [kind]: gain, presetId });
  }
  if (kind === 'passSlope') {
    return normalizeEqCurve({ ...curve, passSlope: normalizeEqPassSlope(gain), presetId });
  }
  const values = kind === 'q' ? curve.q : curve.bands;
  if (Number.isInteger(index) && index >= 0 && index < values.length) values[index] = gain;
  return normalizeEqCurve({ ...curve, presetId });
}

function buildOverlay() {
  const previousFocus = document.activeElement;
  const root = document.createElement('div');
  root.className = 'modal-backdrop eq-backdrop';
  root.dataset.eqModal = 'true';
  const bands = [
    sliderMarkup('preamp', null, 'Preamp', EQ_PREAMP_MIN_DB, EQ_PREAMP_MAX_DB),
    ...BAND_LABELS.map((label, index) => sliderMarkup('band', index, label, EQ_MIN_DB, EQ_MAX_DB)),
    `<label class="eq-band is-deesser" data-eq-control title="Reduce harsh S and SH sounds when they get loud">
      <output data-eq-value="deEsser">Off</output>
      <i class="eq-fader-well" aria-hidden="true"><i class="eq-fader-fill"></i></i>
      <input class="eq-band-slider" type="range" min="0" max="100" step="1" value="0"
        data-kind="deEsser" aria-orientation="vertical" aria-label="De-Esser strength" aria-valuetext="Off" />
      <span>De-Ess</span>
    </label>`,
  ].join('');
  const widths = BAND_LABELS.map((label, index) => `<label class="eq-width eq-knob-host" data-eq-control>
    ${knobMarkup()}
    <span>${label} Hz Q</span>
    <input type="range" min="${EQ_MIN_Q}" max="${EQ_MAX_Q}" step="any" value="1"
      data-kind="q" data-index="${index}" aria-label="${label} Hz Q">
    <output></output>
  </label>`).join('');
  root.innerHTML = `
    <div class="modal eq-modal" role="dialog" aria-modal="true" aria-labelledby="eq-title" aria-describedby="eq-description">
      <div class="modal-header eq-header">
        <div>
          <h2 id="eq-title">Equalizer</h2>
          <p id="eq-description">Changes apply immediately and save automatically.</p>
        </div>
        <button class="icon-btn" type="button" data-eq-act="close" aria-label="Close Equalizer">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="eq-content">
      <p class="eq-station-message" data-eq-save-message role="status" hidden></p>
      <div class="eq-assigned" data-eq-assigned hidden>
        <span data-eq-assigned-name></span>
        <button class="btn" type="button" data-eq-act="stop-preset">Stop using for this station</button>
      </div>
      <div class="eq-deck">
      <div class="eq-toolbar">
        <div class="eq-scope-wrap">
          <span data-eq-scope-label>Saving to</span><strong data-eq-scope>Main EQ</strong>
          <div class="eq-scope-switch" role="group" aria-label="Save equalizer changes to" data-eq-switch hidden>
            <button class="btn" type="button" data-eq-main aria-pressed="true">Main EQ</button>
            <button class="btn" type="button" data-eq-favorite aria-pressed="false">This station</button>
          </div>
          <button class="btn" type="button" data-eq-save-station hidden>Save EQ for this station</button>
        </div>
        <label class="eq-bypass"><input type="checkbox" class="switch" data-eq-bypass /> Bypass</label>
      </div>
      <div class="eq-preset-row">
        <label for="eq-preset-select">Preset</label>
        <select id="eq-preset-select" data-eq-preset aria-label="Equalizer preset"></select>
        <button class="btn" type="button" data-eq-act="edit-preset" aria-pressed="false" hidden>Edit preset</button>
        <button class="btn" type="button" data-eq-act="reset" disabled>Reset to flat</button>
        <div class="eq-slope-group" role="group" aria-label="High-pass and low-pass filter slope" data-eq-slope-group data-pass-active="false">
          <span class="eq-slope-label">Filter slope</span>
          <button class="btn eq-slope-btn" type="button" data-eq-slope="12" aria-pressed="true"
            title="12 dB/oct gentle rolloff (2nd-order Butterworth)">12 dB</button>
          <button class="btn eq-slope-btn" type="button" data-eq-slope="24" aria-pressed="false"
            title="24 dB/oct steep rolloff (4th-order Butterworth)">24 dB</button>
          <button class="btn eq-slope-btn" type="button" data-eq-slope="48" aria-pressed="false"
            title="48 dB/oct Brickwall (8th-order Butterworth) - harsh cut for hiss and rumble">Brickwall</button>
        </div>
      </div>
      <div class="eq-preset-row">
        <label for="eq-preset-name">Preset name</label>
        <input id="eq-preset-name" type="text" data-eq-preset-name maxlength="${MAX_EQ_PRESET_NAME}"
          autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />
        <button class="btn" type="button" data-eq-act="new-preset" disabled>Save new</button>
        <button class="btn" type="button" data-eq-act="rename-preset" disabled>Rename</button>
        <button class="btn btn-danger-subtle" type="button" data-eq-act="delete-preset" disabled>Delete</button>
        <label class="eq-hide-builtins" title="Show only your custom presets in the Preset list and Quick EQ menu">
          <input type="checkbox" data-eq-hide-builtins />
          <span>Hide built-in presets</span>
        </label>
      </div>
      </div>
      <details class="eq-stations" data-eq-stations>
        <summary>Stations &amp; Library...</summary>
        <div class="eq-station-filters">
          <div class="eq-station-filter-pills" role="group" aria-label="Station and library filters">
            ${['All', 'Favorites', 'TV', 'Radio', ...libraryFilters].map((label) => `<button type="button" class="btn"
            data-filter="${label}" aria-pressed="${label === 'All'}">${label}</button>`).join('')}
          </div>
          <div class="eq-station-playlist-filter">
            <label for="eq-playlist-filter">Playlist</label>
            <select id="eq-playlist-filter"></select>
          </div>
        </div>
        <div class="eq-station-controls">
          <label for="eq-station-filter">Filter stations and library</label>
          <input id="eq-station-filter" type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />
          <label for="eq-station-preset">Use preset</label>
          <select id="eq-station-preset"></select>
          <button type="button" class="btn" data-eq-act="apply-stations" disabled>Apply to selected</button>
          <span class="eq-station-count" role="status" data-eq-station-count></span>
        </div>
        <p class="eq-station-message" data-eq-station-message role="status" hidden></p>
        <button type="button" class="btn" data-eq-act="clear-filters" hidden>Reset filters</button>
        <ul class="eq-station-list" aria-label="Stations and library"></ul>
        <button type="button" class="btn" data-eq-act="more-targets" hidden>Show more</button>
      </details>
      <div class="eq-response" role="group" aria-label="Equalizer frequency response" data-eq-response-wrap>
        <svg viewBox="0 0 640 116" preserveAspectRatio="none" aria-hidden="true">
          ${graphGridMarkup()}
          <rect class="eq-cutoff-shade" data-eq-cutoff-shade="highPass" x="0" y="0" width="0" height="116" />
          <rect class="eq-cutoff-shade" data-eq-cutoff-shade="lowPass" x="640" y="0" width="0" height="116" />
          <path class="eq-response-fill" data-eq-response-fill d="M0 58 L640 58 Z" />
          <line class="eq-zero-line" x1="0" y1="58" x2="640" y2="58" />
          <g data-eq-deesser display="none">
            <rect data-eq-deesser-zone y="0" height="116" />
            <path data-eq-deesser-fill />
            <path data-eq-deesser-live-fill />
            <path data-eq-deesser-max />
            <path data-eq-deesser-live />
          </g>
        </svg>
        <svg class="eq-response-main" viewBox="0 0 640 116" preserveAspectRatio="none" aria-hidden="true">
          <path class="eq-response-curve" data-eq-response d="M0 58 L640 58" />
        </svg>
        <div class="eq-cutoff eq-cutoff-hp" data-eq-cutoff="highPass" role="slider" tabindex="0"
          aria-orientation="horizontal" aria-label="High-pass filter"
          aria-valuemin="0" aria-valuemax="${EQ_HPF_MAX_HZ}" aria-valuenow="0" aria-valuetext="Off"
          title="High-pass (low-cut) filter: drag, use arrow keys, scroll, or double-click to turn off">
          <i class="eq-cutoff-line" aria-hidden="true"></i>
          <i class="eq-cutoff-thumb" aria-hidden="true"></i>
          <output class="eq-cutoff-pill" data-eq-cutoff-readout="highPass">Off</output>
        </div>
        <div class="eq-cutoff eq-cutoff-lp" data-eq-cutoff="lowPass" role="slider" tabindex="0"
          aria-orientation="horizontal" aria-label="Low-pass filter"
          aria-valuemin="${EQ_LPF_MIN_HZ}" aria-valuemax="${EQ_LPF_MAX_HZ}" aria-valuenow="${EQ_LPF_MAX_HZ}" aria-valuetext="Off"
          title="Low-pass (high-cut) filter: drag, use arrow keys, scroll, or double-click to turn off">
          <i class="eq-cutoff-line" aria-hidden="true"></i>
          <i class="eq-cutoff-thumb" aria-hidden="true"></i>
          <output class="eq-cutoff-pill" data-eq-cutoff-readout="lowPass">Off</output>
        </div>
        <div class="eq-cutoff eq-cutoff-deesser" data-eq-cutoff="deEsserFreq" role="slider" tabindex="0"
          aria-orientation="horizontal" aria-label="De-Esser crossover frequency"
          aria-valuemin="${DE_ESSER_MIN_HZ}" aria-valuemax="${DE_ESSER_MAX_HZ}" aria-valuenow="${DE_ESSER_DEFAULT_HZ}"
          title="De-Esser crossover: drag, use arrow keys or scroll (Shift for fine), double-click to reset to 6 kHz">
          <i class="eq-cutoff-line" aria-hidden="true"></i>
          <i class="eq-cutoff-thumb" aria-hidden="true"></i>
          <output class="eq-cutoff-pill eq-deesser-pill" data-eq-deesser-pill aria-hidden="true"></output>
        </div>
        <span>-18</span><span>0 dB</span><span>+18</span>
        ${graphLabelMarkup()}
      </div>
      <div class="eq-bands" aria-label="Equalizer gain controls">${bands}</div>
      <div class="eq-deesser" role="group" aria-label="De-Esser">
        <strong>De-Esser</strong>
        <span data-eq-deesser-status>Off</span>
        <span>Gain reduction</span>
        <meter data-eq-gr min="0" max="${GR_METER_MAX_DB}" value="0" aria-label="Gain reduction in decibels"
          aria-valuetext="0.0 dB"></meter>
        <span data-eq-gr-value aria-hidden="true">0.0 dB</span>
      </div>
      <details class="eq-advanced">
        <summary>Advanced</summary>
        <p>Q controls band width. For the 31 Hz and 16 kHz shelves, it adjusts resonance.</p>
        <div class="eq-widths" aria-label="Equalizer Q controls">${widths}</div>
      </details>
      </div>
      <span class="sr-only" role="status" aria-live="polite" aria-atomic="true" data-eq-announcement></span>
    </div>`;

  const app = document.getElementById('app');
  const previousInert = Boolean(app?.inert);
  let disposed = false;
  let timer = 0;
  let curve = normalizeEqCurve(null);
  let pending = null;
  let editKey = '';
  let activeId = '';
  let stationLoadFailed = false;
  const checked = new Set();
  const unsubscribers = [];
  const action = (name) => root.querySelector(`[data-eq-act="${name}"]`);
  const select = root.querySelector('[data-eq-preset]');
  const hideBuiltIns = root.querySelector('[data-eq-hide-builtins]');
  const nameInput = root.querySelector('[data-eq-preset-name]');
  const newPresetButton = action('new-preset');
  const resetButton = action('reset');
  const deleteButton = action('delete-preset');
  const renameButton = action('rename-preset');
  const editButton = action('edit-preset');
  const slopeGroup = root.querySelector('[data-eq-slope-group]');
  const slopeButtons = EQ_PASS_SLOPES.map((slope) => ({
    slope,
    el: root.querySelector(`[data-eq-slope="${slope}"]`),
  })).filter((entry) => entry.el);
  const assignedRow = root.querySelector('[data-eq-assigned]');
  const assignedName = root.querySelector('[data-eq-assigned-name]');
  const bypass = root.querySelector('[data-eq-bypass]');
  const scope = root.querySelector('[data-eq-scope]');
  const scopeSwitch = root.querySelector('[data-eq-switch]');
  const mainButton = root.querySelector('[data-eq-main]');
  const saveStation = root.querySelector('[data-eq-save-station]');
  const favoriteButton = root.querySelector('[data-eq-favorite]');
  const responsePath = root.querySelector('[data-eq-response]');
  const responseFill = root.querySelector('[data-eq-response-fill]');
  const duck = {
    group: root.querySelector('[data-eq-deesser]'),
    zone: root.querySelector('[data-eq-deesser-zone]'),
    status: root.querySelector('[data-eq-deesser-status]'),
    max: root.querySelector('[data-eq-deesser-max]'),
    fill: root.querySelector('[data-eq-deesser-fill]'),
    live: root.querySelector('[data-eq-deesser-live]'),
    liveFill: root.querySelector('[data-eq-deesser-live-fill]'),
  };
  let envelope = null;
  let responseRate;
  const cutoffControls = {
    highPass: {
      key: 'highPassHz', label: 'High-pass filter', prefix: 'HP', home: 0, end: EQ_HPF_MAX_HZ, reset: 0,
      el: root.querySelector('[data-eq-cutoff="highPass"]'),
      readout: root.querySelector('[data-eq-cutoff-readout="highPass"]'),
      shade: root.querySelector('[data-eq-cutoff-shade="highPass"]'),
    },
    lowPass: {
      key: 'lowPassHz', label: 'Low-pass filter', prefix: 'LP', home: EQ_LPF_MIN_HZ, end: 0, reset: 0,
      el: root.querySelector('[data-eq-cutoff="lowPass"]'),
      readout: root.querySelector('[data-eq-cutoff-readout="lowPass"]'),
      shade: root.querySelector('[data-eq-cutoff-shade="lowPass"]'),
    },
    deEsserFreq: {
      key: 'deEsserFreq', label: 'De-Esser crossover frequency', prefix: 'De-Ess',
      home: DE_ESSER_MIN_HZ, end: DE_ESSER_MAX_HZ, reset: DE_ESSER_DEFAULT_HZ,
      el: root.querySelector('[data-eq-cutoff="deEsserFreq"]'),
      readout: root.querySelector('[data-eq-deesser-pill]'),
    },
  };
  const content = root.querySelector('.eq-content');
  const advanced = root.querySelector('.eq-advanced');
  const responseWrap = root.querySelector('[data-eq-response-wrap]');
  const announcement = root.querySelector('[data-eq-announcement]');
  const saveMessage = root.querySelector('[data-eq-save-message]');
  const stations = root.querySelector('[data-eq-stations]');
  const stationFilter = root.querySelector('#eq-station-filter');
  const playlistFilter = root.querySelector('#eq-playlist-filter');
  const filterButtons = root.querySelectorAll('[data-filter]');
  const clearFilters = action('clear-filters');
  let favoritesOnly = false;
  let mediaType = '';
  let matchCount = 0;
  const pageSize = 100;
  let limit = pageSize;
  let lastQuery = '';
  const moreTargets = action('more-targets');
  const stationPreset = root.querySelector('#eq-station-preset');
  const stationList = root.querySelector('.eq-station-list');
  const stationCount = root.querySelector('[data-eq-station-count]');
  const stationMessage = root.querySelector('[data-eq-station-message]');
  const applyStations = action('apply-stations');

  function item() { return getState().currentItem; }

  function announce(message) { announcement.textContent = message; }

  function assignedPreset(eq) {
    return currentComputerPin(item(), eq)?.preset || getEqPreset(eq, eq.assignments[item()?.id]);
  }

  function save(eq) {
    let message = '';
    saveEqState(eq, undefined, (error) => {
      message = error instanceof ProfileStorageBudgetError ? error.message : 'Equalizer settings could not be saved.';
    });
    saveMessage.textContent = message;
    saveMessage.hidden = !message;
    if (message) return false;
    scheduleProfileHandoff();
    emit('eq-change');
    return true;
  }

  function persistNow() {
    window.clearTimeout(timer);
    timer = 0;
    if (!pending) return true;
    const change = pending;
    pending = null;
    let eq = loadEqState();
    if (change.key) {
      const preset = eq.customPresets[change.key];
      if (!preset) return true;
      eq = setCustomEqPreset(eq, change.key, preset.name, { ...change.curve, bypassed: false });
    }
    if (change.scoped) eq = setScopedEq(eq, change.itemId, change.favorited, change.curve);
    const saved = save(eq);
    if (!saved && (item()?.id || '') === change.itemId) refreshFromStorage();
    return saved;
  }

  function queuePersistence(nextCurve, eq) {
    const current = item();
    const itemId = current?.id || '';
    pending = {
      itemId,
      favorited: itemId ? hasFavoriteEq(eq, itemId, isFavorite(itemId)) : false,
      scoped: !assignedPreset(eq),
      curve: cloneEqCurve(nextCurve),
      key: editKey,
    };
    window.clearTimeout(timer);
    timer = window.setTimeout(persistNow, PERSIST_DEBOUNCE_MS);
  }

  function drawReduction(db, line, fill) {
    // The LR4 branches are in phase. Sum their amplitudes before taking dB.
    const removed = 1 - 10 ** (-db / 20);
    const path = envelope.samples.map(({ x, gain, high }, i) => {
      const y = graphY(gain + 20 * Math.log10(1 - high * removed));
      return (i ? 'L' : 'M') + x + ' ' + y.toFixed(2);
    }).join(' ');
    line.setAttribute('d', path);
    fill.setAttribute('d', path + envelope.returnPath);
  }

  function drawLiveReduction(db) {
    if (!envelope) return;
    // Boosted EQ can drive the crossover above full scale. Draw the
    // measured reduction even when it exceeds the full-scale preview.
    const reduction = Math.round(db * 10) / 10;
    if (reduction === envelope.last) return;
    envelope.last = reduction;
    if (reduction) drawReduction(reduction, duck.live, duck.liveFill);
    else {
      duck.live.setAttribute('d', '');
      duck.liveFill.setAttribute('d', '');
    }
  }

  function renderDeEsser(response) {
    const rate = responseRate;
    const { active, frequency, maxReduction } = deEsserSettings(curve, rate);
    duck.group.setAttribute('display', active ? 'inline' : 'none');
    const label = formatCrossover(Math.round(frequency));
    duck.status.textContent = !curve.deEsser ? 'Off' : curve.bypassed ? 'Bypassed'
      : active ? `${curve.deEsser}% \u00b7 ${formatCrossover(curve.deEsserFreq)}` : 'Unavailable';
    if (!active) {
      drawLiveReduction(0);
      envelope = null;
      return '';
    }
    // Start near 1% high-band amplitude and stop the tint at the LP handle.
    const start = graphX(frequency / 3);
    const end = curve.lowPassHz ? graphX(curve.lowPassHz) : 640;
    duck.zone.setAttribute('x', start.toFixed(2));
    duck.zone.setAttribute('width', Math.max(0, end - start).toFixed(2));
    const samples = RESPONSE_FREQUENCIES.map((hz, i) => ({
      x: i * 10, gain: response[i] || 0, high: deEsserHighBand(hz, frequency, rate),
    })).slice(Math.floor(start / 10));
    const returnPath = [...samples].reverse().map(({ x, gain }) => ' L' + x + ' ' + graphY(gain).toFixed(2)).join('') + ' Z';
    envelope = { samples, returnPath, last: undefined };
    drawReduction(maxReduction, duck.max, duck.fill);
    drawLiveReduction(getState().isPlaying ? getDeEsserReductionDb() : 0);
    return ', de-esser ' + curve.deEsser + '% above ' + label
      + ', ' + Number(maxReduction.toFixed(1)) + ' dB high-band reduction at full scale';
  }

  function updateResponse() {
    responseRate = getAudioSampleRate();
    const response = getAudioFrequencyResponse(RESPONSE_FREQUENCIES);
    const points = [...response].map((gain, index) => {
      const x = index * 10;
      const y = graphY(Number(gain) || 0);
      return `${index ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(' ');
    responsePath.setAttribute('d', points);
    // The shaded area runs between the curve and the 0 dB line.
    const lastX = Math.max(0, response.length - 1) * 10;
    responseFill.setAttribute('d', `${points} L${lastX.toFixed(1)} ${GRAPH_MID} L0 ${GRAPH_MID} Z`);
    const low = Number(response[1] || 0).toFixed(1);
    const mid = Number(response[36] || 0).toFixed(1);
    const high = Number(response[63] || 0).toFixed(1);
    const filters = [
      curve.highPassHz > 0 ? `high-pass ${formatCutoffHz(curve.highPassHz)}` : '',
      curve.lowPassHz > 0 ? `low-pass ${formatCutoffHz(curve.lowPassHz)}` : '',
    ].filter(Boolean);
    const deEsser = renderDeEsser(response);
    const suffix = filters.length ? `, ${filters.join(', ')} at ${curve.passSlope} dB/oct` : '';
    responseWrap.setAttribute('aria-label', `Equalizer response: low ${low} dB, mid ${mid} dB, high ${high} dB${suffix}${deEsser}`);
  }

  function renderCutoffs(locked) {
    for (const [kind, control] of Object.entries(cutoffControls)) {
      const crossover = kind === 'deEsserFreq';
      const disabled = locked || (crossover && isEqCurveBypassed(curve));
      const hz = curve[control.key];
      const active = crossover ? curve.deEsser > 0 && !curve.bypassed : hz > 0;
      const ratio = cutoffRatioFromHz(kind, hz);
      control.el.style.setProperty('--eq-cutoff-x', `${(ratio * 100).toFixed(2)}%`);
      control.el.classList.toggle('is-active', active);
      control.el.classList.toggle('is-locked', disabled);
      control.el.classList.toggle('is-pill-outer', kind === 'highPass' ? hz > 200
        : kind === 'lowPass' && active && hz < 3000);
      control.el.setAttribute('aria-valuenow', String(hz || (kind === 'lowPass' ? EQ_LPF_MAX_HZ : 0)));
      const text = crossover ? formatCrossover(hz) : formatCutoffHz(hz);
      control.el.setAttribute('aria-valuetext', crossover ? crossoverSpeech(hz) : formatCutoffSpeech(hz));
      control.el.setAttribute('aria-disabled', String(disabled));
      control.el.setAttribute('tabindex', disabled ? '-1' : '0');
      control.el.tabIndex = disabled ? -1 : 0;
      control.readout.textContent = hz ? `${control.prefix} ${text}` : 'Off';
      if (control.shade) {
        if (kind === 'highPass') {
          control.shade.setAttribute('x', '0');
          control.shade.setAttribute('width', active ? graphX(hz).toFixed(2) : '0');
        } else {
          const lx = active ? graphX(hz) : 640;
          control.shade.setAttribute('x', lx.toFixed(2));
          control.shade.setAttribute('width', active ? Math.max(0, 640 - lx).toFixed(2) : '0');
        }
      }
    }
  }

  function presetGroups(eq, forStations = false) {
    const builtIns = document.createElement('optgroup');
    builtIns.label = 'Built-in presets';
    const custom = document.createElement('optgroup');
    custom.label = 'Custom presets';
    const option = (value, label) => {
      const node = document.createElement('option');
      node.value = value;
      node.textContent = label;
      return node;
    };
    if (!eq.hideBuiltInPresets) {
      for (const entry of BUILT_IN_EQ_PRESETS) {
        builtIns.appendChild(option(forStations ? entry.id : `builtin:${entry.id}`, entry.name));
      }
    }
    for (const [key, preset] of Object.entries(eq.customPresets)) {
      custom.appendChild(option(customEqPresetId(key), preset.name));
    }
    const options = [];
    if (forStations || curveSelection(curve, eq) === 'manual') {
      const first = option(forStations ? '' : 'manual', forStations ? 'Choose a preset' : 'Manual curve');
      first.disabled = true;
      options.push(first);
    } else if (eq.hideBuiltInPresets && isBuiltInEqPreset(curve.presetId)) {
      // Keep the current value legible without offering hidden presets.
      const current = option(curveSelection(curve, eq), getEqPreset(eq, curve.presetId).name);
      current.hidden = true;
      options.push(current);
    }
    if (forStations) options.push(option('none', 'Clear preset assignment'));
    if (!eq.hideBuiltInPresets) options.push(builtIns);
    if (custom.childElementCount) {
      options.push(custom);
    } else if (eq.hideBuiltInPresets) {
      const empty = option('__empty__', 'No custom presets yet');
      empty.disabled = true;
      options.push(empty);
    }
    return options;
  }

  function syncPresetNameButtons(eq = loadEqState()) {
    const key = customEqPresetKey(curve.presetId);
    const custom = key && eq.customPresets[key];
    const trimmed = nameInput.value.trim();
    newPresetButton.disabled = !trimmed || Boolean(custom && trimmed === custom.name);
    renameButton.disabled = !custom || !trimmed || trimmed === custom.name;
    deleteButton.disabled = !custom;
  }

  function renderPresetControls(eq) {
    select.replaceChildren(...presetGroups(eq));
    select.value = curveSelection(curve, eq);
    if (hideBuiltIns) hideBuiltIns.checked = Boolean(eq.hideBuiltInPresets);
    const key = customEqPresetKey(curve.presetId);
    const custom = key && eq.customPresets[key];
    const assigned = assignedPreset(eq);
    select.disabled = Boolean(assigned || editKey);
    editButton.hidden = !custom;
    editButton.textContent = editKey ? 'Done editing' : 'Edit preset';
    editButton.setAttribute('aria-pressed', String(Boolean(editKey)));
    nameInput.value = custom?.name || '';
    syncPresetNameButtons(eq);
    assignedRow.hidden = !assigned;
    const pin = currentComputerPin(item(), eq);
    action('stop-preset').textContent = pin ? 'Clear EQ pin' : 'Stop using for this station';
    assignedName.textContent = pin ? 'Using preset "' + pin.preset.name + '" for ' + pin.label
      : assigned ? `Using preset ${assigned.name} for this station` : '';
  }

  const meter = root.querySelector('[data-eq-gr]');
  const reductionText = root.querySelector('[data-eq-gr-value]');
  let meterFrame = null;
  let meterMax = GR_METER_MAX_DB;

  function paintReduction(db) {
    drawLiveReduction(db);
    if (db > meterMax) {
      // Hold the expanded range until the meter stops so the bar stays comparable.
      meterMax = Math.ceil(db / 10) * 10;
      meter.max = meterMax;
    }
    if (meter.value !== db) meter.value = db;
    const text = (db >= 0.05 ? '-' : '') + db.toFixed(1) + ' dB';
    if (text === reductionText.textContent) return;
    meter.setAttribute('aria-valuetext', text);
    reductionText.textContent = text;
  }

  function updateMeter() {
    meterFrame = null;
    if (disposed || !curve.deEsser || curve.bypassed || !getState().isPlaying) return;
    if (responseRate !== getAudioSampleRate()) updateResponse();
    paintReduction(getDeEsserReductionDb());
    meterFrame = window.requestAnimationFrame(updateMeter);
  }

  function syncMeter() {
    if (curve.deEsser && !curve.bypassed && getState().isPlaying) {
      if (meterFrame === null) updateMeter();
    } else {
      if (meterFrame !== null) window.cancelAnimationFrame(meterFrame);
      meterFrame = null;
      paintReduction(0);
      if (meterMax !== GR_METER_MAX_DB) meter.max = meterMax = GR_METER_MAX_DB;
    }
  }

  function renderCurve(eq) {
    const current = item();
    const favorited = isFavorite(current?.id);
    const stationCurve = hasFavoriteEq(eq, current?.id, favorited);
    const locked = Boolean(assignedPreset(eq) && !editKey);
    const local = stationCurve || locked;
    const eligible = canSaveFavoriteEq(current?.id, true) && !editKey;
    const noun = ['radio', 'tv'].includes(current?.type) ? 'station' : 'item';
    scopeSwitch.hidden = !eligible || !favorited;
    scope.hidden = !scopeSwitch.hidden;
    scope.textContent = editKey ? eq.customPresets[editKey]?.name || 'Custom preset'
      : (local ? current.title || 'This ' + noun : 'Main EQ');
    scope.dataset.scope = local ? 'favorite' : 'global';
    scope.title = scope.textContent;
    mainButton.setAttribute('aria-pressed', String(!local));
    mainButton.title = 'Use Main EQ and keep your saved ' + noun + ' settings';
    favoriteButton.textContent = 'This ' + noun;
    favoriteButton.title = current?.title || favoriteButton.textContent;
    favoriteButton.setAttribute('aria-pressed', String(local));
    saveStation.hidden = !eligible || favorited;
    saveStation.textContent = 'Save EQ for this ' + noun;
    saveStation.title = 'Add this ' + noun + ' to Favorites so it can keep its own EQ';
    // Bypass has nothing to bypass on a flat curve (reset, Flat preset, all 0 dB).
    const hasGain = eqCurveHasGain(curve);
    bypass.disabled = !hasGain;
    bypass.checked = hasGain && Boolean(curve.bypassed);
    resetButton.disabled = locked || isEqCurveFlat(curve);
    const passEngaged = curve.highPassHz > 0 || curve.lowPassHz > 0;
    slopeGroup?.setAttribute('data-pass-active', String(passEngaged));
    for (const { slope, el } of slopeButtons) {
      el.disabled = locked;
      el.setAttribute('aria-pressed', String(curve.passSlope === slope));
    }
    for (const slider of root.querySelectorAll('input[data-kind]')) {
      const { kind, index } = slider.dataset;
      const value = controlValue(slider);
      slider.value = String(value);
      slider.disabled = locked || (kind === 'deEsser' && isEqCurveBypassed(curve));
      const text = kind === 'deEsser' ? (value ? value + '%' : 'Off')
        : kind === 'q' ? Number(value.toFixed(2)).toString() : displayDb(value);
      slider.setAttribute('aria-valuetext', text.replace('dB', 'decibels'));
      const host = slider.closest('label');
      host.querySelector('output').textContent = text;
      paintControl(host, kind, Number(index), value);
    }
    renderCutoffs(locked);
    updateResponse();
    syncMeter();
  }

  /** Sync a fader's fill bar or a knob's angle and arc to its value. */
  function paintControl(host, kind, index, value, dragAngle) {
    const set = (name, next) => host.style.setProperty(name, next);
    const origin = controlDefault(kind, index);
    if (kind === 'deEsser') {
      set('--eq-fill-top', `${100 - value}%`);
      set('--eq-fill-height', `${value}%`);
    } else if (kind === 'band') {
      const span = EQ_MAX_DB - EQ_MIN_DB;
      set('--eq-fill-top', `${((EQ_MAX_DB - Math.max(value, 0)) / span * 100).toFixed(2)}%`);
      set('--eq-fill-height', `${(Math.abs(value) / span * 100).toFixed(2)}%`);
      host.classList.toggle('is-cut', value < 0);
    } else {
      const angle = dragAngle ?? eqKnobAngle(kind, value);
      const start = eqKnobAngle(kind, origin);
      host.classList.toggle('is-centered', angle === start);
      set('--eq-knob-angle', `${angle.toFixed(1)}deg`);
      set('--eq-arc-from', `${(Math.min(angle, start) + KNOB_HALF).toFixed(1)}px`);
      set('--eq-arc-len', `${Math.abs(angle - start).toFixed(1)}px`);
    }
    host.classList.toggle('is-changed', Math.abs(value - origin) > 0.004);
  }

  function updateSelection() {
    applyStations.disabled = !checked.size || !stationPreset.value;
    stationCount.textContent = `${matchCount} matching, ${checked.size} selected`;
  }

  function renderStations(eq = loadEqState()) {
    if (!stations.open) return;
    const libraryOnly = libraryFilters.includes(mediaType);
    const saved = libraryOnly ? new Map() : savedEqStations();
    const filter = stationFilter.value.trim().toLocaleLowerCase();
    const libraryQuery = computerGroupKey(stationFilter.value.trim());
    const catalog = getComputerLibrary();
    const includeLibrary = libraryOnly || (!mediaType && !favoritesOnly && !playlistFilter.value
      && (catalog.items.length || catalog.folders.length));
    const library = includeLibrary ? computerEqIndex(catalog) : null;
    const pins = library && loadComputerEqPins();
    const query = JSON.stringify([mediaType, filter, favoritesOnly, playlistFilter.value]);
    if (query !== lastQuery) limit = pageSize;
    lastQuery = query;
    for (const id of checked) {
      if (id.startsWith('computer:') ? library && !library.has(id) : !libraryOnly && !saved.has(id)) checked.delete(id);
    }
    const selectedPreset = stationPreset.value;
    stationPreset.replaceChildren(...presetGroups(eq, true));
    stationPreset.value = selectedPreset === 'none' || getEqPreset(eq, selectedPreset) ? selectedPreset : '';
    const focused = document.activeElement;
    const focusedId = focused?.type === 'checkbox' && stationList.contains(focused) ? focused.value : '';
    let replacementFocus;
    const lists = getPlaylists();
    const playlistId = lists.some((entry) => entry.id === playlistFilter.value) ? playlistFilter.value : '';
    playlistFilter.replaceChildren(...[{ id: '', name: 'All lists' }, ...lists].map((entry) => {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.name;
      return option;
    }));
    playlistFilter.value = playlistId;
    playlistFilter.disabled = libraryOnly || !lists.length;
    for (const button of filterButtons) {
      const label = button.dataset.filter;
      button.setAttribute('aria-pressed', String(label === 'All' ? !favoritesOnly && !mediaType
        : label === 'Favorites' ? favoritesOnly : mediaType === label));
    }
    const fragment = document.createDocumentFragment();
    function appendRow(station, description, presetName) {
      const row = document.createElement('li');
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = station.id;
      checkbox.checked = checked.has(station.id);
      if (station.id === focusedId) replacementFocus = checkbox;
      const name = document.createElement('span');
      name.textContent = description;
      const assignment = document.createElement('span');
      assignment.textContent = presetName || 'No preset';
      assignment.className = 'eq-station-assignment';
      label.append(checkbox, name, assignment);
      row.appendChild(label);
      fragment.appendChild(row);
    }
    for (const station of saved.values()) {
      if ((favoritesOnly && !station.favorite) || (mediaType && station.type !== mediaType)
          || (playlistId && !station.playlistIds.has(playlistId))) continue;
      const lists = [...station.lists].join(', ');
      if (filter && !`${station.name} ${station.original} ${station.type} ${lists}`.toLocaleLowerCase().includes(filter)) continue;
      appendRow(station, `${station.name} (${station.type}, ${lists})`, getEqPreset(eq, eq.assignments[station.id])?.name
        || (hasFavoriteEq(eq, station.id, station.favorite) ? 'Saved station curve' : ''));
    }
    matchCount = fragment.childNodes.length;
    let matches = 0;
    if (library) for (const target of library.values()) {
      if ((mediaType && target.type !== mediaType) || (filter && !target.search.includes(libraryQuery))) continue;
      if (++matches > limit) continue;
      const detail = [target.type, target.detail].filter(Boolean).join(', ');
      appendRow(target, target.name + ' (' + detail + ')', getEqPreset(eq, pins[target.id])?.name);
    }
    moreTargets.hidden = matches <= limit;
    matchCount += matches;
    clearFilters.hidden = matchCount > 0 || !(filter || mediaType || favoritesOnly || playlistId);
    const noMatches = library ? 'No stations or library items match these filters.' : 'No stations match these filters.';
    stationMessage.textContent = libraryOnly ? (matches ? '' : 'No library items match these filters.')
      : stationLoadFailed ? 'My Playlists could not be loaded.'
      : (!playlistsLoaded() ? 'Loading My Playlists...' : (!matchCount ? noMatches : ''));
    stationMessage.hidden = !stationMessage.textContent;
    stationList.replaceChildren(fragment);
    if (focusedId) (replacementFocus || stationFilter).focus();
    updateSelection();
  }

  function savedCurve(eq, current = item()) {
    return effectiveItemEq(eq, current, isFavorite(current?.id));
  }

  function applyPreview(value, eq) {
    const itemId = item()?.id || '';
    const mainEq = !assignedPreset(eq) && !hasFavoriteEq(eq, itemId, isFavorite(itemId));
    previewEqCurve(value, { mainEq });
    emit('eq-preview', { itemId, curve: cloneEqCurve(value), mainEq });
  }

  function refreshFromStorage() {
    endDrag(null, false);
    const eq = loadEqState();
    curve = savedCurve(eq);
    if (editKey) {
      const preset = curve.presetId === customEqPresetId(editKey) && getEqPreset(eq, curve.presetId);
      if (preset) curve = { ...preset.curve, bypassed: curve.bypassed };
      else editKey = '';
    }
    applyPreview(curve, eq);
    renderPresetControls(eq);
    renderCurve(eq);
    renderStations(eq);
  }

  function loadCurrent() {
    persistNow();
    const nextId = item()?.id || '';
    if (nextId !== activeId) {
      editKey = '';
      activeId = nextId;
    }
    refreshFromStorage();
  }

  function preview(nextCurve, eq = loadEqState()) {
    curve = normalizeEqCurve(nextCurve);
    applyPreview(curve, eq);
    renderCurve(eq);
    if (select.value !== curveSelection(curve, eq)) renderPresetControls(eq);
    queuePersistence(curve, eq);
  }

  function applySlider(slider) {
    const next = curveAfterEqInput(curve, {
      kind: slider.dataset.kind,
      index: Number(slider.dataset.index),
      gain: Number(slider.value),
    });
    if (!editKey && customEqPresetKey(next.presetId)) next.presetId = 'manual';
    preview(next);
  }

  root.addEventListener('input', (event) => {
    const slider = event.target.closest('input[data-kind]');
    if (!slider || slider.disabled) return;
    applySlider(slider);
  });

  // ---- Studio gestures: double-click reset, wheel fine-tune, knob drag ----
  // Every gesture writes the real range input and runs the same path as a
  // keyboard or pointer edit on it, so the input stays the source of truth.

  function controlInput(target) {
    const host = target?.closest?.('[data-eq-control]');
    const slider = host?.querySelector('input[data-kind]');
    return slider && !slider.disabled ? slider : null;
  }

  function controlValue(slider) {
    const { kind, index } = slider.dataset;
    if (kind === 'preamp' || kind === 'deEsser') return curve[kind];
    return (kind === 'q' ? curve.q : curve.bands)[Number(index)];
  }

  function setControl(slider, value) {
    const { kind } = slider.dataset;
    const { min, max } = controlRange(kind);
    const clamped = Math.max(min, Math.min(max, value));
    // Knob turns arrive pre-rounded; a Q reset keeps its exact default.
    const next = kind === 'q' || kind === 'deEsser' ? clamped : roundEqDb(clamped);
    if (Math.abs(next - controlValue(slider)) < 1e-9) return false;
    slider.value = String(next);
    applySlider(slider);
    return true;
  }

  function isLocked(eq = loadEqState()) {
    return Boolean(assignedPreset(eq) && !editKey);
  }

  function cutoffKind(element) {
    if (!element) return '';
    const kind = element.dataset?.eqCutoff;
    return Object.hasOwn(cutoffControls, kind) ? kind : '';
  }

  function cutoffLocked(kind) {
    return (kind === 'deEsserFreq' && isEqCurveBypassed(curve)) || isLocked();
  }

  function applyCutoff(kind, hz) {
    if (cutoffLocked(kind)) return false;
    const { key } = cutoffControls[kind];
    const next = curveAfterEqInput(curve, { kind, gain: hz });
    if (!editKey && customEqPresetKey(next.presetId)) next.presetId = 'manual';
    if (next[key] === curve[key]) return false;
    preview(next);
    return true;
  }

  function applySlope(nextSlope) {
    if (isLocked()) return false;
    const normalized = normalizeEqPassSlope(nextSlope);
    if (normalized === curve.passSlope) return false;
    const next = curveAfterEqInput(curve, { kind: 'passSlope', gain: normalized });
    if (!editKey && customEqPresetKey(next.presetId)) next.presetId = 'manual';
    preview(next);
    persistNow();
    const label = normalized === 48 ? 'Brickwall 48 dB per octave' : `${normalized} dB per octave`;
    announce(`Filter slope ${label}.`);
    return true;
  }

  for (const { slope, el } of slopeButtons) {
    el.addEventListener('click', () => applySlope(slope));
  }
  nameInput.addEventListener('input', () => syncPresetNameButtons());

  root.addEventListener('dblclick', (event) => {
    const cutoffEl = event.target?.closest?.('[data-eq-cutoff]');
    const cutoff = cutoffKind(cutoffEl);
    if (cutoff) {
      if (cutoffLocked(cutoff)) return;
      event.preventDefault();
      const { label, reset } = cutoffControls[cutoff];
      if (applyCutoff(cutoff, reset)) {
        persistNow();
        announce(`${label} reset.`);
      }
      return;
    }
    const slider = controlInput(event.target);
    if (!slider) return;
    event.preventDefault();
    const { kind, index } = slider.dataset;
    if (setControl(slider, controlDefault(kind, Number(index)))) {
      announce(`${slider.getAttribute('aria-label')} reset.`);
    }
  });

  const wheel = { slider: null, px: 0 };
  root.addEventListener('wheel', (event) => {
    if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const cutoffEl = event.target?.closest?.('[data-eq-cutoff]');
    const cutoff = cutoffKind(cutoffEl);
    if (cutoff) {
      if (cutoffLocked(cutoff)) return;
      event.preventDefault();
      if (wheel.slider !== cutoffEl) Object.assign(wheel, { slider: cutoffEl, px: 0 });
      const unit = event.deltaMode === 1 ? WHEEL_NOTCH_PX / 3 : (event.deltaMode === 2 ? WHEEL_NOTCH_PX * 3 : 1);
      wheel.px += event.deltaY * unit;
      const notches = Math.trunc(wheel.px / WHEEL_NOTCH_PX);
      if (!notches) return;
      wheel.px -= notches * WHEEL_NOTCH_PX;
      const dir = Math.sign(notches);
      let nextHz = curve[cutoffControls[cutoff].key];
      const fine = cutoff !== 'deEsserFreq' || event.shiftKey;
      for (let step = 0; step < Math.abs(notches); step++) {
        nextHz = stepCutoffHz(cutoff, nextHz, dir, { fine });
      }
      applyCutoff(cutoff, nextHz);
      return;
    }
    if (event.shiftKey) return;
    const slider = controlInput(event.target);
    if (!slider) return;
    event.preventDefault();
    if (wheel.slider !== slider) Object.assign(wheel, { slider, px: 0 });
    const unit = event.deltaMode === 1 ? WHEEL_NOTCH_PX / 3 : (event.deltaMode === 2 ? WHEEL_NOTCH_PX * 3 : 1);
    wheel.px += event.deltaY * unit;
    const notches = Math.trunc(wheel.px / WHEEL_NOTCH_PX);
    if (!notches) return;
    wheel.px -= notches * WHEEL_NOTCH_PX;
    const { kind } = slider.dataset;
    const value = controlValue(slider);
    // Follow the big Tuner dial: positive delta (wheel down) turns clockwise / up.
    setControl(slider, kind === 'q'
      ? eqKnobValue('q', eqKnobAngle('q', value) + notches * KNOB_Q_WHEEL_DEG)
      : value + notches * (kind === 'deEsser' ? 1 : EQ_GAIN_STEP_DB));
  }, { passive: false });

  root.addEventListener('keydown', (event) => {
    const cutoffEl = event.target?.closest?.('[data-eq-cutoff]');
    if (!cutoffEl) return;
    const kind = cutoffKind(cutoffEl);
    if (!kind || cutoffLocked(kind)) return;
    const { key, label, home, end, reset } = cutoffControls[kind];
    const currentHz = curve[key];
    let nextHz = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      nextHz = stepCutoffHz(kind, currentHz, 1, { fine: event.shiftKey });
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      nextHz = stepCutoffHz(kind, currentHz, -1, { fine: event.shiftKey });
    } else if (event.key === 'PageUp') {
      nextHz = stepCutoffHz(kind, currentHz, 1, { large: true });
    } else if (event.key === 'PageDown') {
      nextHz = stepCutoffHz(kind, currentHz, -1, { large: true });
    } else if (event.key === 'Home') {
      nextHz = home;
    } else if (event.key === 'End') {
      nextHz = end;
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      nextHz = reset;
    }
    if (nextHz === null) return;
    event.preventDefault();
    if (applyCutoff(kind, nextHz)) {
      const value = kind === 'deEsserFreq' ? crossoverSpeech(nextHz) : formatCutoffSpeech(nextHz);
      announce(`${label} ${value}.`);
    }
  });

  let drag = null;
  let cutoffDrag = null;
  root.addEventListener('pointerdown', (event) => {
    const cutoffEl = event.target?.closest?.('[data-eq-cutoff]');
    const cutoff = cutoffKind(cutoffEl);
    if (cutoff) {
      if (event.button !== 0 || drag || cutoffDrag || cutoffLocked(cutoff)) return;
      event.preventDefault();
      cutoffEl.setPointerCapture?.(event.pointerId);
      cutoffEl.focus?.({ preventScroll: true });
      cutoffEl.classList.add('is-dragging');
      const bounds = cutoffEl.getBoundingClientRect?.();
      const anchor = cutoff === 'deEsserFreq' && bounds?.width && Number.isFinite(event.clientX)
        ? { x: event.clientX, center: bounds.left + bounds.width / 2, hz: curve.deEsserFreq } : null;
      cutoffDrag = { kind: cutoff, id: event.pointerId, el: cutoffEl, anchor };
      return;
    }
    const knob = event.target?.closest?.('[data-eq-knob]');
    const slider = knob && controlInput(knob);
    if (!slider || event.button !== 0 || drag || cutoffDrag) return;
    event.preventDefault();
    knob.setPointerCapture(event.pointerId);
    slider.focus({ preventScroll: true });
    const host = knob.closest('[data-eq-control]');
    host.classList.add('is-dragging');
    const { kind, index } = slider.dataset;
    const center = controlDefault(kind, index);
    const centerAngle = eqKnobAngle(kind, center);
    const angle = eqKnobAngle(kind, controlValue(slider));
    drag = {
      center, centerAngle, fine: Boolean(event.shiftKey),
      id: event.pointerId, knob, slider, host,
      x: Number.isFinite(event.clientX) ? event.clientX : 0,
      y: Number.isFinite(event.clientY) ? event.clientY : 0,
      angle: event.shiftKey ? angle : detentAngle(angle, centerAngle, true),
    };
  });
  root.addEventListener('pointermove', (event) => {
    if (cutoffDrag?.id === event.pointerId) {
      const rect = responseWrap.getBoundingClientRect?.();
      if (!rect || !(rect.width > 0) || !Number.isFinite(event.clientX)) return;
      const { kind, anchor } = cutoffDrag;
      const x = anchor ? anchor.center + event.clientX - anchor.x : event.clientX;
      const width = responseWrap.clientWidth || rect.width;
      const ratio = (x - rect.left - (responseWrap.clientLeft || 0)) / width;
      const hz = anchor && event.clientX === anchor.x ? anchor.hz : cutoffHzFromRatio(kind, ratio);
      applyCutoff(kind, hz);
      return;
    }
    if (drag?.id !== event.pointerId || drag.slider.disabled) return;
    // Drag up or right to turn clockwise, down or left to turn counter-clockwise.
    // Blend the secondary axis at half weight so curving naturally around the
    // knob never reverses direction and diagonals stay smooth; Shift is 4x finer.
    const nextX = Number.isFinite(event.clientX) ? event.clientX : drag.x;
    const nextY = Number.isFinite(event.clientY) ? event.clientY : drag.y;
    const dx = nextX - drag.x;
    const dy = drag.y - nextY;
    const delta = Math.abs(dx) >= Math.abs(dy) ? dx + dy * 0.5 : dy + dx * 0.5;
    const scale = (2 * KNOB_HALF / KNOB_DRAG_PX) * (event.shiftKey ? 0.25 : 1);
    if (drag.fine !== Boolean(event.shiftKey)) {
      drag.fine = Boolean(event.shiftKey);
      drag.angle = detentAngle(drag.angle, drag.centerAngle, !drag.fine);
    }
    const angle = Math.max(-KNOB_HALF, Math.min(KNOB_HALF, drag.angle + delta * scale));
    drag.x = nextX;
    drag.y = nextY;
    drag.angle = angle;
    const turn = drag.fine ? angle : detentAngle(angle, drag.centerAngle);
    const { kind, index } = drag.slider.dataset;
    setControl(drag.slider, turn === drag.centerAngle ? drag.center : eqKnobValue(kind, turn));
    // The preamp stores half-dB steps. Draw the continuous turn during a drag.
    paintControl(drag.host, kind, index, controlValue(drag.slider), turn);
  });
  function endDrag(event, saveCutoff = true) {
    if (cutoffDrag && (!event || cutoffDrag.id === event.pointerId)) {
      const { el, id } = cutoffDrag;
      cutoffDrag = null;
      el.classList.remove('is-dragging');
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id);
      if (saveCutoff) persistNow();
    }
    if (!drag || (event && drag.id !== event.pointerId)) return;
    const { knob, host, slider, id } = drag;
    drag = null;
    paintControl(host, slider.dataset.kind, slider.dataset.index, controlValue(slider));
    host.classList.remove('is-dragging');
    if (knob.hasPointerCapture?.(id)) knob.releasePointerCapture(id);
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(type, endDrag);

  /** Bring an opened Advanced or Stations panel into view inside the scroller. */
  function revealDetails(details) {
    if (!details.open) return;
    const reduce = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    if (typeof details.scrollIntoView === 'function') {
      const fits = !content?.clientHeight || details.getBoundingClientRect().height <= content.clientHeight;
      details.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: fits ? 'end' : 'start' });
    } else if (content) {
      content.scrollTop = content.scrollHeight;
    }
  }
  advanced.addEventListener('toggle', () => revealDetails(advanced));

  bypass.addEventListener('change', () => {
    if (!eqCurveHasGain(curve)) {
      bypass.checked = false;
      return;
    }
    const bypassed = bypass.checked;
    persistNow();
    const id = item()?.id;
    save(setEqBypassed(loadEqState(), id, isFavorite(id), bypassed));
    refreshFromStorage();
  });

  function chooseScope(station, add = false) {
    const current = item();
    if (!canSaveFavoriteEq(current?.id, true) || editKey || !persistNow()) return;
    const id = current.id;
    if (!isFavorite(id)) {
      if (!add || !addFavorite(current)) return;
    }
    if (save(setFavoriteEqScope(loadEqState(), id, station))) {
      refreshFromStorage();
      (station ? favoriteButton : mainButton).focus();
      announce(station ? 'Using settings for ' + current.title : 'Using Main EQ');
    }
  }
  mainButton.addEventListener('click', () => chooseScope(false));
  favoriteButton.addEventListener('click', () => chooseScope(true));
  saveStation.addEventListener('click', () => chooseScope(true, true));

  select.addEventListener('change', () => {
    const value = select.value.replace(/^builtin:/, '');
    persistNow();
    const eq = loadEqState();
    const preset = getEqPreset(eq, value);
    if (!preset || assignedPreset(eq) || editKey) return;
    preview({ ...preset.curve, bypassed: curve.bypassed }, eq);
    renderPresetControls(eq);
    announce(`${preset.name} selected.`);
  });

  hideBuiltIns?.addEventListener('change', () => {
    persistNow();
    const hidden = Boolean(hideBuiltIns.checked);
    const next = setHideBuiltInPresets(loadEqState(), hidden);
    if (!save(next)) {
      hideBuiltIns.checked = Boolean(loadEqState().hideBuiltInPresets);
      return;
    }
    renderPresetControls(next);
    renderStations(next);
    announce(hidden ? 'Built-in presets hidden.' : 'Built-in presets shown.');
  });

  editButton.addEventListener('click', () => {
    persistNow();
    editKey = editKey ? '' : customEqPresetKey(curve.presetId);
    refreshFromStorage();
    announce(editKey ? 'Changes update this preset for every station and Computer pin using it.' : 'Finished editing preset.');
  });

  action('new-preset').addEventListener('click', () => {
    const enteredName = nameInput.value.trim();
    persistNow();
    let eq = loadEqState();
    let key = createCustomEqPresetKey();
    while (Object.hasOwn(eq.customPresets, key)) key = createCustomEqPresetKey();
    const existing = Object.values(eq.customPresets).map((p) => p.name);
    const name = uniqueEqPresetName(enteredName || `Custom preset ${existing.length + 1}`, existing);
    const next = { ...curve, presetId: customEqPresetId(key) };
    eq = setCustomEqPreset(eq, key, name, { ...next, bypassed: false });
    const id = item()?.id;
    if (!assignedPreset(eq)) {
      eq = setScopedEq(eq, id, hasFavoriteEq(eq, id, isFavorite(id)), next);
    }
    if (!save(eq)) return;
    editKey = '';
    refreshFromStorage();
    announce(`${name} saved.`);
  });

  renameButton.addEventListener('click', () => {
    const name = nameInput.value.trim();
    const key = customEqPresetKey(curve.presetId);
    persistNow();
    const eq = loadEqState();
    const preset = key && eq.customPresets[key];
    if (!preset) return;
    if (!name) {
      announce('Enter a preset name.');
      nameInput.focus();
      return;
    }
    const others = Object.entries(eq.customPresets).filter(([k]) => k !== key).map(([, p]) => p.name);
    if (!save(setCustomEqPreset(eq, key, uniqueEqPresetName(name, others), preset))) return;
    refreshFromStorage();
    announce('Preset renamed.');
  });

  deleteButton.addEventListener('click', () => {
    persistNow();
    const key = customEqPresetKey(curve.presetId);
    if (!key) return;
    let eq = loadEqState();
    const assigned = assignedPreset(eq);
    eq = removeCustomEqPreset(eq, key);
    if (!assigned) {
      const id = item()?.id;
      const favorited = hasFavoriteEq(eq, id, isFavorite(id));
      eq = setScopedEq(eq, id, favorited, { ...savedCurve(eq), presetId: 'manual' });
    }
    if (!save(eq)) return;
    editKey = '';
    refreshFromStorage();
    (newPresetButton.disabled ? nameInput : newPresetButton).focus();
    announce('Custom preset deleted.');
  });

  action('reset').addEventListener('click', () => {
    persistNow();
    const eq = loadEqState();
    const flat = getBuiltInEqPreset('flat');
    preview({ ...flat, bypassed: curve.bypassed, presetId: editKey ? customEqPresetId(editKey) : 'flat' }, eq);
    announce('Equalizer reset to flat.');
  });

  action('stop-preset').addEventListener('click', () => {
    persistNow();
    const eq = loadEqState();
    const pin = currentComputerPin(item(), eq);
    if (pin) {
      if (!assignComputerPins([pin.source.id], '')) return announce('EQ pin could not be cleared.');
    } else if (!save(setStationEqPreset(eq, [item()?.id]))) return;
    editKey = '';
    refreshFromStorage();
    (select.disabled && !assignedRow.hidden ? action('stop-preset') : select).focus();
    announce('Preset assignment cleared.');
  });

  stations.addEventListener('toggle', () => {
    if (!stations.open) return;
    stationLoadFailed = false;
    renderStations();
    revealDetails(stations);
    if (!playlistsLoaded()) {
      loadPlaylists().catch(() => {
        if (disposed) return;
        stationLoadFailed = true;
        renderStations();
      });
    }
  });
  function resetFilters() {
    mediaType = '';
    favoritesOnly = false;
    playlistFilter.value = '';
    stationFilter.value = '';
    renderStations();
  }
  for (const button of filterButtons) button.addEventListener('click', () => {
    const label = button.dataset.filter;
    if (label === 'All') { favoritesOnly = false; mediaType = ''; }
    else if (label === 'Favorites') {
      if (libraryFilters.includes(mediaType)) mediaType = '';
      favoritesOnly = !favoritesOnly;
    } else {
      if (libraryFilters.includes(label)) {
        favoritesOnly = false;
        playlistFilter.value = '';
      }
      mediaType = mediaType === label ? '' : label;
    }
    renderStations();
  });
  clearFilters.addEventListener('click', () => { resetFilters(); stationFilter.focus(); });
  playlistFilter.addEventListener('change', () => renderStations());
  stationFilter.addEventListener('input', () => renderStations());
  stationPreset.addEventListener('change', updateSelection);
  moreTargets.addEventListener('click', () => {
    const next = stationList.children.length;
    limit += pageSize;
    renderStations();
    stationList.children[next]?.querySelector('input')?.focus();
  });
  stationList.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.type === 'checkbox') {
      event.preventDefault();
      event.target.click();
    }
  });
  stationList.addEventListener('change', (event) => {
    const checkbox = event.target;
    if (checkbox.checked) checked.add(checkbox.value);
    else checked.delete(checkbox.value);
    updateSelection();
  });
  applyStations.addEventListener('click', () => {
    persistNow();
    const saved = savedEqStations();
    const local = [...checked].filter(id => id.startsWith('computer:') && computerEqIndex().has(id));
    const ids = [...checked].filter(id => !id.startsWith('computer:') && saved.has(id));
    const count = ids.length + local.length;
    if (!count || !stationPreset.value) return;
    const preset = stationPreset.value === 'none' ? '' : stationPreset.value;
    if (ids.length && !save(setStationEqPreset(loadEqState(), ids, preset))) return;
    if (local.length && !assignComputerPins(local, preset)) {
      for (const id of ids) checked.delete(id);
      renderStations();
      return announce('Computer pins could not be saved.');
    }
    if (local.length || ids.includes(item()?.id)) editKey = '';
    stationPreset.value = '';
    checked.clear();
    refreshFromStorage();
    stationFilter.focus();
    announce(`Updated ${count} ${count === 1 ? 'assignment' : 'assignments'}.`);
  });

  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      // Let the native select consume Escape while its popup is open.
      try {
        if (root.querySelector('select:open')) return;
      } catch { /* Older WebViews do not implement :open. */ }
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll(
      'button:not([disabled]), select:not([disabled]), input:not([disabled]), summary, [role="slider"][tabindex="0"]',
    )].filter((element) => element.getClientRects().length > 0
      && (element.tagName === 'SUMMARY' || !element.closest('details:not([open])')));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  };

  function close(force = false) {
    if (disposed) return;
    if (!persistNow() && !force) return;
    endDrag(null, false);
    if (item()) {
      const eq = loadEqState();
      applyPreview(savedCurve(eq), eq);
    }
    disposed = true;
    if (meterFrame !== null) window.cancelAnimationFrame(meterFrame);
    meterFrame = null;
    for (const unsubscribe of unsubscribers) unsubscribe();
    document.removeEventListener('keydown', onKeyDown);
    if (app) app.inert = previousInert;
    root.remove();
    activeOverlay = null;
    previousFocus?.focus?.();
  }

  root.querySelector('[data-eq-act="close"]').addEventListener('click', () => close());
  // The backdrop covers the still-visible bar while #app is inert. Allow
  // just this shortcut over the EQ button, leaving all other input modal.
  root.addEventListener('contextmenu', event => {
    if (event.target !== root) return;
    const rect = document.getElementById('player-eq')?.getBoundingClientRect?.();
    if (rect && event.clientX >= rect.left && event.clientX < rect.right
        && event.clientY >= rect.top && event.clientY < rect.bottom) toggleEqBypass(event);
  });
  let pressedInside = false;
  root.addEventListener('pointerdown', (event) => { pressedInside = event.target !== root; });
  root.addEventListener('mousedown', (event) => { pressedInside = event.target !== root; });
  root.addEventListener('click', (event) => {
    const fromInside = pressedInside;
    pressedInside = false;
    if (event.target === root && !fromInside) close();
  });
  document.addEventListener('keydown', onKeyDown);
  unsubscribers.push(subscribe('playing-change', syncMeter));
  unsubscribers.push(subscribe('current-item', loadCurrent));
  unsubscribers.push(subscribe('favorites-change', loadCurrent));
  unsubscribers.push(subscribe('playlists-change', () => {
    stationLoadFailed = false;
    const eq = loadEqState();
    if (!assignedRow.hidden && !assignedPreset(eq)) loadCurrent();
    else renderStations(eq);
  }));
  let { items: catalogItems, folders: catalogFolders } = getComputerLibrary();
  unsubscribers.push(subscribeComputerLibrary(({ items, folders }) => {
    if (items === catalogItems && folders === catalogFolders) return;
    catalogItems = items;
    catalogFolders = folders;
    if (item()?.id?.startsWith('computer:')) refreshFromStorage();
    else renderStations();
  }));
  unsubscribers.push(onComputerFolderNamesChange(() => renderStations()));
  unsubscribers.push(subscribe('eq-scope-change', loadCurrent));
  unsubscribers.push(subscribe('eq-change', (change) => {
    if (change?.source === 'eq-bypass' || change?.source === 'computer-pins') {
      if (change.source === 'computer-pins') persistNow();
      refreshFromStorage();
      return;
    }
    if (change?.source !== 'tuner-tone' && change?.source !== 'eq-quick-menu') return;
    editKey = '';
    loadCurrent();
  }));
  unsubscribers.push(subscribe('eq-before-scope-change', ({ itemId } = {}) => {
    if (pending && (!pending.favorited || pending.itemId === itemId)) persistNow();
  }));

  root._activate = () => {
    if (app) app.inert = true;
    loadCurrent();
    root.querySelector('[data-eq-act="close"]')?.focus();
  };
  root._flush = persistNow;
  root._close = () => close(true);
  return root;
}

/** Persist an in-flight slider/name edit synchronously without closing the UI. */
export function flushEqPersistence() {
  activeOverlay?._flush?.();
}

export function openEqOverlay() {
  closeEqQuickMenu({ restoreFocus: false });
  if (activeOverlay) {
    activeOverlay.querySelector('[data-eq-act="close"]')?.focus();
    return activeOverlay;
  }
  const host = document.getElementById('modal-host') || document.body;
  activeOverlay = buildOverlay();
  host.appendChild(activeOverlay);
  activeOverlay._activate?.();
  return activeOverlay;
}

function toggleEqBypass(event) {
  event.preventDefault();
  if (activeOverlay?._flush?.() === false) return;
  const item = getState().currentItem;
  const itemId = item?.id || '';
  const favorite = isFavorite(itemId);
  const eq = loadEqState();
  const curve = effectiveItemEq(eq, item, favorite);
  if (!eqCurveHasGain(curve)) return;
  const next = setEqBypassed(eq, itemId, favorite, !curve.bypassed);
  let failed = false;
  saveEqState(next, undefined, (error) => {
    failed = true;
    reportPersistenceFailure('eq-bypass', error instanceof ProfileStorageBudgetError
      ? error.message : 'Equalizer settings could not be saved.');
  });
  if (failed) return;
  clearPersistenceFailure('eq-bypass');
  scheduleProfileHandoff();
  emit('eq-change', { source: 'eq-bypass', itemId, immediate: true });
  emit('eq-user-gesture', { item });
}

export function initEqOverlay() {
  const eqButton = globalThis.document?.getElementById?.('player-eq');
  eqButton?.addEventListener('contextmenu', toggleEqBypass);
  const unsubscribe = subscribe('eq-open', openEqOverlay);
  const untrackStations = trackEqStations();
  const quickMenu = initEqQuickMenu();
  const onPageHide = () => flushEqPersistence();
  globalThis.window?.addEventListener?.('pagehide', onPageHide);
  return {
    destroy() {
      unsubscribe();
      untrackStations();
      eqButton?.removeEventListener('contextmenu', toggleEqBypass);
      quickMenu?.destroy?.();
      globalThis.window?.removeEventListener?.('pagehide', onPageHide);
      activeOverlay?._close?.();
    },
  };
}
