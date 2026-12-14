/**
 * Shows & Presets (show upgrade, phase 3): one click sets the whole creative
 * pipeline (scene shuffle, drift, color travel, effects, overlays, Clip
 * Scenes and 3D Overlays with their bar cadences). Five built-in Shows, the
 * user's own saved Shows with short share codes, a Show Shuffle over any
 * checked mix of them, and two opt-in automations: Source Auto-Pick and a
 * pinned Show per track ("Signature Look").
 *
 * vj-controls.js makes it once (createShows) and mounts its settings as a
 * subsection of "Stage & VJ Controls"; it calls tick() after each frame
 * drawn, applySettings(), setBackground(), suspend() and destroy().
 *
 * Applying a Show only saves its keys (VISUALIZER_SHOW_SETTING_KEYS) through
 * saveSettings; the tab applies them as any other settings change. The
 * user's lists (favorites, My Clips, My 3D Models, hidden ids, saved sets),
 * quality, frame rate, brightness, the buttons, the shortcuts, the Track
 * Toast and the beat flash are never touched.
 *
 * Light by design: no timer of its own. The cadence counts bars (or time)
 * on the frames already drawn, and only while Show Shuffle is on with a bar
 * or time cadence. Hold, the Tuner hosting the picture and the
 * photosensitivity notice pause it and zero its count, so releasing Hold
 * never jumps at once.
 */

import {
  VISUALIZER_SHOW_BUILTIN_IDS, VISUALIZER_SHOW_CUSTOM_ID, VISUALIZER_SHOW_CUSTOM_MAX, VISUALIZER_SHOW_NAME_MAX,
  VISUALIZER_SHOW_SETTING_KEYS, VISUALIZER_SHOW_SIGNATURES_MAX, VISUALIZER_SHOW_SIGNATURE_KEY_MAX,
  VISUALIZER_SHOW_SOURCE_KINDS, VISUALIZER_SHOW_SOURCE_NONE, isVisualizerCustomShowId, normalizeVisualizerExtras,
  normalizeVisualizerShowName, normalizeVisualizerShowSettings, normalizeVisualizerShowSignatureKey,
  visualizerOverlaySetToSave,
} from '../lib/visualizer-settings.js';
import {
  TOAST_ICY_DEBOUNCE_MS, createBoundaryWatch, createIcyDebouncer, toastCanWait,
} from './track-toast.js';

/** The settings a Show holds (visualizer-settings.js). */
export const SHOW_SETTING_KEYS = VISUALIZER_SHOW_SETTING_KEYS;
/** Every share code starts with this. */
export const SHOW_CODE_PREFIX = 'OME-SHOW-1:';
/** The longest share code read. */
export const SHOW_CODE_MAX = 4096;
/** Without a confident beat, a bar is counted every this many ms (120 BPM). */
export const SHOW_FALLBACK_BAR_MS = 2000;
/** The longest gap between two frames that counts toward a timed cadence. */
export const SHOW_TICK_GAP_MS = 250;
/** What each Show Shuffle cadence waits for. */
export const SHOW_CADENCES = Object.freeze({
  track: Object.freeze({}),
  bars16: Object.freeze({ bars: 16 }),
  bars32: Object.freeze({ bars: 32 }),
  bars64: Object.freeze({ bars: 64 }),
  min2: Object.freeze({ ms: 120000 }),
  min5: Object.freeze({ ms: 300000 }),
});

export const SHOWS_TEXT = Object.freeze({
  heading: 'Shows & Presets',
  show: 'Show',
  showTitle: 'A ready-made look for the whole picture: scenes, effects, overlays, clips and 3D',
  manual: 'Manual / Custom',
  manualDescription: 'Your own settings, exactly as you set them.',
  builtinGroup: 'Built-in Shows',
  customGroup: 'My Shows',
  changed: 'Changed since it was chosen: save it as a Show to keep it.',
  next: 'Next Show',
  nextTitle: 'Change to another Show from the Show Shuffle pool',
  remove: 'Delete Show',
  removeTitle: 'Delete the selected saved Show',
  copy: 'Copy share code',
  copyTitle: 'Copy a short code that sets up the selected Show on another computer',
  nameLabel: 'Show name',
  namePlaceholder: 'Name this setup',
  save: 'Save as Show',
  saveTitle: 'Save the current scenes, effects, overlays, clips and 3D settings as a Show',
  importLabel: 'Share code to import',
  importPlaceholder: 'Paste a share code',
  import: 'Import',
  codeLabel: 'Share code',
  shuffle: 'Shuffle Shows',
  shuffleTitle: 'Change to another checked Show on its own',
  cadence: 'Change Show every',
  pool: 'Show Shuffle pool',
  poolTitle: 'The Shows that Shuffle Shows and Next Show pick from',
  poolFallback: 'Fewer than two Shows are checked: all built-in Shows are used.',
  autoSource: 'Pick a Show by source',
  autoSourceTitle: 'When a new item starts, change to the Show chosen for where it comes from',
  keep: 'Keep current',
  signatureOn: 'Recall pinned Show per track',
  signatureTitle: 'When a track with a pinned Show plays, change to that Show',
  pin: 'Pin current Show to track',
  unpin: 'Unpin',
  pinNothing: 'Play something to pin a Show to it.',
  pinManual: 'Choose or save a Show first, then pin it.',
  pinned: (name) => `Pinned: ${name}`,
  applied: (name) => `Show: ${name}`,
  saved: (name) => `Saved "${name}"`,
  updated: (name) => `Updated "${name}"`,
  deleted: (name) => `Deleted "${name}"`,
  imported: (name) => `Imported "${name}"`,
  pinnedTo: (name) => `Pinned "${name}" to this track`,
  unpinned: 'Unpinned this track',
  copied: 'Share code copied',
  copyBelow: 'Copy the share code below',
  needName: 'Type a name for the Show first.',
  full: `You have ${VISUALIZER_SHOW_CUSTOM_MAX} saved Shows: delete one first.`,
  savedOnly: 'Only saved Shows can be deleted.',
  codeEmpty: 'Paste a Show share code first.',
  codeLong: 'That share code is too long.',
  codePrefix: `That is not a Show share code (it starts with ${SHOW_CODE_PREFIX}).`,
  codeBroken: 'That share code is damaged or incomplete.',
  codeVersion: 'That share code is from a newer version of the app.',
  codeName: 'That share code has no Show name.',
});

export const SHOW_CADENCE_CHOICES = Object.freeze([
  ['track', 'Every track'], ['bars16', 'Every 16 bars'], ['bars32', 'Every 32 bars'], ['bars64', 'Every 64 bars'],
  ['min2', 'Every 2 minutes'], ['min5', 'Every 5 minutes'],
]);
export const SHOW_SOURCE_LABELS = Object.freeze({
  radio: 'Radio', browser: 'Browser', local: 'Local files', audiobook: 'Audiobooks', other: 'Other',
});

/* ---------------- The built-in Shows ---------------- */

/** Every Show key at its quiet value (all layers but the scenes off). */
const QUIET = Object.freeze({
  visualizerShuffle: true, visualizerShufflePool: 'all', visualizerShuffleCost: 'medium', visualizerShuffleBars: 16,
  visualizerDrift: true, visualizerColorTravel: true,
  visualizerFx: false, visualizerFxShuffle: true, visualizerFxIntensity: 'normal', visualizerFxTiming: 'scene',
  visualizerFxSet: [], visualizerFxPool: 'all', visualizerFxDensity: 'normal',
  visualizerOverlays: false, visualizerOverlayShuffle: true, visualizerOverlayDensity: 'normal', visualizerOverlayTiming: 'scene',
  visualizerOverlaySetAll: [], visualizerOverlayGlow: false, visualizerOverlayPool: 'all', visualizerOverlayMotion: 'gentle',
  visualizerClipMode: 'scenes', visualizerClipStyle: 'neon_edge', visualizerClipBars: 16, visualizerClipBlend: 'screen',
  visualizerClipBlendAmount: 70, visualizerClipFit: 'fill',
  visualizerClipMask: 'off', visualizerClipTransition: 'smooth', visualizerClipLoop: 'off',
  visualizerConductorMode: 'off', visualizerConductorLayers: ['scenes', 'clips', 'overlays', 'fx', 'model3d'],
  visualizer3dOn: false, visualizer3dStyle: 'chrome', visualizer3dDance: 'shuffle', visualizer3dMorph: 'pulse',
  visualizer3dBars: 16, visualizer3dOpacity: 90,
  visualizer3dScale: 75, visualizer3dPlacement: 'stage', visualizer3dBlend: 'screen', visualizer3dRigMode: 'live', visualizer3dRigEnergy: 'normal',
});

const freezeShow = (settings) => {
  const out = { ...QUIET, ...settings };
  for (const [key, value] of Object.entries(out)) if (Array.isArray(value)) out[key] = Object.freeze(value.slice());
  return Object.freeze(out);
};

/** The five built-in Shows: { id, name, description, settings } (every Show key). */
export const BUILTIN_SHOWS = Object.freeze([
  Object.freeze({
    id: 'chill_ambient',
    name: 'Chill Ambient',
    description: 'Calm light scenes on a slow 32-bar shuffle with subtle effects.',
    settings: freezeShow({
      visualizerShuffleCost: 'light', visualizerShuffleBars: 32, visualizerFx: true, visualizerFxIntensity: 'subtle',
    }),
  }),
  Object.freeze({
    id: 'club_wild',
    name: 'Club / Wild',
    description: 'Fast scene changes, mixed-in clips, wild effects and overlays, and dancing 3D models.',
    settings: freezeShow({
      visualizerShuffleBars: 8,
      visualizerFx: true, visualizerFxIntensity: 'strong', visualizerFxTiming: 4, visualizerFxDensity: 'wild',
      visualizerOverlays: true, visualizerOverlayDensity: 'wild', visualizerOverlayTiming: 8, visualizerOverlayGlow: true,
      visualizerOverlayMotion: 'shuffle',
      visualizerClipMode: 'mix', visualizerClipStyle: 'shuffle', visualizerClipFit: 'shuffle', visualizerClipBars: 8,
      visualizerClipTransition: 'shuffle', visualizerConductorMode: 'full',
      visualizer3dOn: true, visualizer3dStyle: 'shuffle', visualizer3dDance: 'shuffle', visualizer3dMorph: 'shuffle', visualizer3dBars: 8,
      visualizer3dScale: 70, visualizer3dBlend: 'screen', visualizer3dPlacement: 'shuffle', visualizer3dRigMode: 'shuffle',
    }),
  }),
  Object.freeze({
    id: 'retro_vj',
    name: 'Retro VJ',
    description: 'Poster CRT clips blended over the scenes, with effects and overlays.',
    settings: freezeShow({
      visualizerShuffleBars: 16,
      visualizerClipMode: 'blend', visualizerClipStyle: 'poster_crt', visualizerClipBlend: 'screen', visualizerClipBlendAmount: 65,
      visualizerClipBars: 8, visualizerClipTransition: 'static',
      visualizerFx: true, visualizerFxIntensity: 'normal', visualizerFxTiming: 8,
      visualizerOverlays: true, visualizerOverlayTiming: 16,
    }),
  }),
  Object.freeze({
    id: 'showcase_3d',
    name: '3D Showcase',
    description: '3D models in the spotlight over calm light scenes.',
    settings: freezeShow({
      visualizerShuffleCost: 'light', visualizerShuffleBars: 16, visualizerFx: true, visualizerFxIntensity: 'subtle',
      visualizer3dOn: true, visualizer3dStyle: 'shuffle', visualizer3dDance: 'shuffle', visualizer3dMorph: 'shuffle',
      visualizer3dBars: 8, visualizer3dOpacity: 100,
      visualizer3dScale: 70, visualizer3dBlend: 'screen', visualizer3dPlacement: 'stage', visualizer3dRigMode: 'live',
    }),
  }),
  Object.freeze({
    id: 'pure_psychedelic',
    name: 'Pure Psychedelic',
    description: 'Pure shader scenes with wild effects and glowing overlays.',
    settings: freezeShow({
      visualizerFx: true, visualizerFxIntensity: 'strong', visualizerFxTiming: 8, visualizerFxDensity: 'wild',
      visualizerOverlays: true, visualizerOverlayDensity: 'wild', visualizerOverlayTiming: 8, visualizerOverlayGlow: true,
      visualizerOverlayMotion: 'shuffle',
    }),
  }),
]);

const BUILTIN_BY_ID = new Map(BUILTIN_SHOWS.map((show) => [show.id, show]));
export const builtinShow = (id) => BUILTIN_BY_ID.get(id) || null;

/* ---------------- Settings in and out ---------------- */

/** The Show keys of `current` (any settings object), normalized. */
export function captureShowSettings(current) {
  const more = normalizeVisualizerExtras(current || {});
  const picked = { visualizerScene: more.visualizerScene };
  for (const key of SHOW_SETTING_KEYS) picked[key] = more[key];
  return normalizeVisualizerShowSettings(picked);
}

/** What saveSettings gets to apply `settings` (the overlay set in both of
 *  its saved fields, as visualizer-settings.js visualizerOverlaySetToSave). */
export function showSettingsPatch(settings) {
  const { visualizerOverlaySetAll, ...rest } = normalizeVisualizerShowSettings(settings);
  return { ...rest, ...visualizerOverlaySetToSave(visualizerOverlaySetAll) };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A key for "the same track" when pinning: its id and its song (a live
 *  station's announced song, else the title), at most 180 characters. */
export function trackSignatureKey(track) {
  if (!track) return '';
  const part = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
  const id = part(track.id);
  const song = part(track.isLiveRadio && track.icyTitle ? track.icyTitle : track.title);
  if (!id && !song) return '';
  let key = '';
  for (const char of `${id}|${song}`) {
    if (key.length + char.length > VISUALIZER_SHOW_SIGNATURE_KEY_MAX) break;
    key += char;
  }
  return normalizeVisualizerShowSignatureKey(key);
}

/** A custom Show id for `name` that none of `taken` (ids) has. */
export function customShowId(name, taken = []) {
  const used = new Set(taken);
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'show';
  let id = `custom_${slug}`;
  for (let n = 2; used.has(id); n += 1) id = `custom_${slug}_${n}`;
  return id;
}

/* ---------------- Share codes ---------------- */

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  return Buffer.from(bytes).toString('base64url');
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) throw new Error('not base64url');
  let bytes;
  if (typeof globalThis.atob === 'function') {
    const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
    const binary = globalThis.atob(padded);
    bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  } else {
    bytes = new Uint8Array(Buffer.from(text, 'base64url'));
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const DEFAULT_SHOW_SETTINGS = Object.freeze(normalizeVisualizerShowSettings({}));

/** A share code for `show` ({ name, settings }): "OME-SHOW-1:" and URL-safe
 *  base64 of { v: 1, n: name, s: the settings that differ from the
 *  defaults } (the defaults fill in the rest when read). */
export function encodeShowCode(show) {
  const name = normalizeVisualizerShowName(show?.name) || 'My Show';
  const settings = normalizeVisualizerShowSettings(show?.settings);
  const s = {};
  for (const key of Object.keys(settings)) if (!same(settings[key], DEFAULT_SHOW_SETTINGS[key])) s[key] = settings[key];
  return `${SHOW_CODE_PREFIX}${toBase64Url(JSON.stringify({ v: 1, n: name, s }))}`;
}

/** A share code read: { ok: true, name, settings, dropped } (dropped: keys
 *  it had that a Show does not hold) or { ok: false, error } (words to show). */
export function decodeShowCode(code) {
  const fail = (error) => ({ ok: false, error });
  if (typeof code !== 'string') return fail(SHOWS_TEXT.codeEmpty);
  if (code.length > SHOW_CODE_MAX * 2) return fail(SHOWS_TEXT.codeLong);
  const text = code.replace(/\s+/g, '');
  if (!text) return fail(SHOWS_TEXT.codeEmpty);
  if (text.length > SHOW_CODE_MAX) return fail(SHOWS_TEXT.codeLong);
  if (!text.startsWith(SHOW_CODE_PREFIX)) return fail(SHOWS_TEXT.codePrefix);
  let payload = null;
  try {
    payload = JSON.parse(fromBase64Url(text.slice(SHOW_CODE_PREFIX.length)));
  } catch (_) {
    return fail(SHOWS_TEXT.codeBroken);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(SHOWS_TEXT.codeBroken);
  const version = Object.hasOwn(payload, 'v') ? payload.v : undefined;
  if (version !== 1) return fail(Number.isInteger(version) && version > 1 ? SHOWS_TEXT.codeVersion : SHOWS_TEXT.codeBroken);
  const name = normalizeVisualizerShowName(Object.hasOwn(payload, 'n') ? payload.n : undefined);
  if (!name) return fail(SHOWS_TEXT.codeName);
  const s = Object.hasOwn(payload, 's') ? payload.s : null;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return fail(SHOWS_TEXT.codeBroken);
  const settings = normalizeVisualizerShowSettings(s);
  const dropped = Object.keys(s).filter((key) => !Object.hasOwn(settings, key));
  return { ok: true, name, settings, dropped };
}

/* ---------------- Choosing the next Show ---------------- */

/** The next Show from `pool` (ids), never `current` while there are two or
 *  more; fewer than two: all built-in Shows. { id, fellBack }. */
export function pickNextShow(pool, current, random = Math.random) {
  const valid = [...new Set(pool || [])];
  const fellBack = valid.length < 2;
  const from = fellBack ? VISUALIZER_SHOW_BUILTIN_IDS.slice() : valid;
  const choices = from.filter((id) => id !== current);
  const list = choices.length ? choices : from;
  const at = Math.min(list.length - 1, Math.max(0, Math.floor(Number(random()) * list.length) || 0));
  return { id: list[at], fellBack };
}

/* ---------------- The panel part and the engine ---------------- */

/**
 * @param {object} deps
 *   el, selectField, checkField, listen, extras, getSettings(), saveSettings,
 *   setTimer, clearTimer, clock, background(), started(), held(), live(),
 *   audible() (live with sound above the floor: loop.js audible; default
 *   live()), music(), announce(text) (a short message over the picture), random,
 *   getTrackInfo(), subscribeTrackInfo(fn), win (its navigator.clipboard),
 *   icyDebounceMs
 */
export function createShows(deps) {
  const {
    el, selectField, checkField, listen, extras = {}, getSettings = null, saveSettings = () => {},
    setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), clock = () => Date.now(),
    background = () => false, started = () => true, held = () => false, live = () => true, music = () => null,
    announce = () => {}, getTrackInfo = null, subscribeTrackInfo = null, win = globalThis.window,
    icyDebounceMs = TOAST_ICY_DEBOUNCE_MS,
  } = deps;
  const random = typeof deps.random === 'function' ? deps.random : Math.random;
  const audible = typeof deps.audible === 'function' ? deps.audible : live;

  let latest = normalizeVisualizerExtras(extras);
  let active = latest.visualizerShow;
  let customs = latest.visualizerShowsCustom;
  let shuffleOn = latest.visualizerShowShuffle;
  let pool = latest.visualizerShowShufflePool;
  let cadence = latest.visualizerShowShuffleCadence;
  let autoSource = latest.visualizerShowAutoSource;
  let sourceMap = latest.visualizerShowSourceMap;
  let signatureOn = latest.visualizerShowSignatureOn;
  let signatures = latest.visualizerShowSignatures;
  let destroyed = false;
  let unsubscribe = null;
  let pending = null; // { track, newItem, first }: a track change not acted on yet
  let lastItemId = null;
  let committedOnce = false;
  let scheduled = false;
  let bars = 0;
  let barMs = 0;
  let elapsedMs = 0;
  let lastMs = Number.NaN;
  const watch = createBoundaryWatch('downbeat');
  const stats = { applied: 0, rotations: 0, byTrack: 0, byPin: 0, bySource: 0 };

  const showById = (id) => builtinShow(id) || customs.find((show) => show.id === id) || null;
  const showName = (id) => (id === VISUALIZER_SHOW_CUSTOM_ID ? SHOWS_TEXT.manual : showById(id)?.name || id);
  const allShows = () => [...BUILTIN_SHOWS, ...customs];
  const validPool = () => pool.filter((id) => showById(id));
  const pinnedFor = (key) => (key && Object.hasOwn(signatures, key) ? signatures[key] : undefined);

  /* ---- The part in the panel ---- */
  const node = el('div', 'viz-shows', { role: 'group', 'aria-label': SHOWS_TEXT.heading });
  const heading = el('h3', 'viz-shows-heading', {}, SHOWS_TEXT.heading);
  const showField = selectField(SHOWS_TEXT.show, 'viz-shows-select', [[VISUALIZER_SHOW_CUSTOM_ID, SHOWS_TEXT.manual]]);
  showField.select.title = SHOWS_TEXT.showTitle;
  const description = el('p', 'viz-shows-desc');
  const button = (className, label, title) => el('button', `viz-btn viz-shows-btn ${className}`, title ? { type: 'button', title } : { type: 'button' }, label);
  const nextButton = button('viz-shows-next', SHOWS_TEXT.next, SHOWS_TEXT.nextTitle);
  const deleteButton = button('viz-shows-delete', SHOWS_TEXT.remove, SHOWS_TEXT.removeTitle);
  const copyButton = button('viz-shows-copy', SHOWS_TEXT.copy, SHOWS_TEXT.copyTitle);
  const actions = el('div', 'viz-shows-row', { role: 'group', 'aria-label': 'Show actions' });
  actions.append(nextButton, deleteButton, copyButton);
  const textInput = (className, label, placeholder, most) => el('input', `viz-shows-input ${className}`, {
    type: 'text', 'aria-label': label, placeholder, maxlength: String(most), spellcheck: 'false', autocomplete: 'off',
  });
  const nameInput = textInput('viz-shows-name', SHOWS_TEXT.nameLabel, SHOWS_TEXT.namePlaceholder, VISUALIZER_SHOW_NAME_MAX);
  const saveButton = button('viz-shows-save', SHOWS_TEXT.save, SHOWS_TEXT.saveTitle);
  const saveRow = el('div', 'viz-shows-row viz-shows-input-row');
  saveRow.append(nameInput, saveButton);
  const importInput = textInput('viz-shows-import-code', SHOWS_TEXT.importLabel, SHOWS_TEXT.importPlaceholder, SHOW_CODE_MAX);
  const importButton = button('viz-shows-import', SHOWS_TEXT.import);
  const importRow = el('div', 'viz-shows-row viz-shows-input-row');
  importRow.append(importInput, importButton);
  const codeField = el('input', 'viz-shows-input viz-shows-code', { type: 'text', readonly: 'readonly', 'aria-label': SHOWS_TEXT.codeLabel });
  codeField.hidden = true;
  const status = el('p', 'viz-shows-status', { role: 'status', 'aria-live': 'polite' });
  status.hidden = true;

  const shuffleField = checkField(SHOWS_TEXT.shuffle, 'viz-shows-shuffle');
  shuffleField.box.title = SHOWS_TEXT.shuffleTitle;
  const cadenceField = selectField(SHOWS_TEXT.cadence, 'viz-shows-cadence', SHOW_CADENCE_CHOICES);
  const poolGroup = el('div', 'viz-shows-pool', { role: 'group', 'aria-label': SHOWS_TEXT.pool, title: SHOWS_TEXT.poolTitle });
  const poolLabel = el('span', 'viz-label viz-shows-pool-label', { 'aria-hidden': 'true' }, SHOWS_TEXT.pool);
  const poolList = el('div', 'viz-shows-pool-list');
  const poolNote = el('p', 'viz-shows-note');
  poolNote.hidden = true;
  poolGroup.append(poolLabel, poolList);
  const poolBoxes = new Map(); // show id -> { field, box }

  const autoField = checkField(SHOWS_TEXT.autoSource, 'viz-shows-auto-source');
  autoField.box.title = SHOWS_TEXT.autoSourceTitle;
  const mapGroup = el('div', 'viz-shows-map', { role: 'group', 'aria-label': SHOWS_TEXT.autoSource });
  const mapFields = {};
  for (const kind of VISUALIZER_SHOW_SOURCE_KINDS) {
    mapFields[kind] = selectField(SHOW_SOURCE_LABELS[kind], `viz-shows-map-${kind}`, [[VISUALIZER_SHOW_SOURCE_NONE, SHOWS_TEXT.keep]]);
    mapGroup.append(mapFields[kind].field);
  }

  const signatureField = checkField(SHOWS_TEXT.signatureOn, 'viz-shows-signature');
  signatureField.box.title = SHOWS_TEXT.signatureTitle;
  const pinButton = button('viz-shows-pin', SHOWS_TEXT.pin);
  const unpinButton = button('viz-shows-unpin', SHOWS_TEXT.unpin);
  const pinRow = el('div', 'viz-shows-row', { role: 'group', 'aria-label': 'Pinned Show' });
  pinRow.append(pinButton, unpinButton);
  const pinNote = el('p', 'viz-shows-note');

  node.append(
    heading, showField.field, description, actions, saveRow, importRow, codeField, status,
    shuffleField.field, cadenceField.field, poolGroup, poolNote,
    autoField.field, mapGroup, signatureField.field, pinRow, pinNote,
  );

  /* ---- Showing the state ---- */
  let listKey = '';
  const option = (value, text) => Object.assign(el('option', '', {}, text), { value });
  function showOptions(select, first) {
    const groups = [];
    const builtin = el('optgroup', '', { label: SHOWS_TEXT.builtinGroup });
    builtin.append(...BUILTIN_SHOWS.map((show) => option(show.id, show.name)));
    groups.push(builtin);
    if (customs.length) {
      const mine = el('optgroup', '', { label: SHOWS_TEXT.customGroup });
      mine.append(...customs.map((show) => option(show.id, show.name)));
      groups.push(mine);
    }
    select.replaceChildren(option(first[0], first[1]), ...groups);
  }
  function showLists() {
    const key = JSON.stringify(customs.map((show) => [show.id, show.name]));
    if (key === listKey) return;
    listKey = key;
    showOptions(showField.select, [VISUALIZER_SHOW_CUSTOM_ID, SHOWS_TEXT.manual]);
    for (const kind of VISUALIZER_SHOW_SOURCE_KINDS) showOptions(mapFields[kind].select, [VISUALIZER_SHOW_SOURCE_NONE, SHOWS_TEXT.keep]);
    const fields = [];
    for (const show of allShows()) {
      let entry = poolBoxes.get(show.id);
      if (!entry) {
        const field = el('label', 'viz-shows-pool-item');
        const box = el('input', 'viz-shows-pool-box', { type: 'checkbox', 'data-show': show.id });
        const label = el('span', '', {}, show.name);
        field.append(box, label);
        entry = { field, box, label };
        poolBoxes.set(show.id, entry);
        listen(box, 'change', () => togglePool(show.id, box.checked === true));
      }
      if (entry.label.textContent !== show.name) entry.label.textContent = show.name;
      fields.push(entry.field);
    }
    for (const id of [...poolBoxes.keys()]) if (!showById(id)) poolBoxes.delete(id);
    poolList.replaceChildren(...fields);
  }
  function showDescription() {
    let text = SHOWS_TEXT.manualDescription;
    const show = showById(active);
    if (show) {
      text = show.description || SHOWS_TEXT.saved(show.name);
      if (!same(captureShowSettings(latest), normalizeVisualizerShowSettings(show.settings))) text = `${text} ${SHOWS_TEXT.changed}`;
    }
    if (description.textContent !== text) description.textContent = text;
  }
  function currentTrack() {
    if (typeof getTrackInfo !== 'function') return null;
    try { return getTrackInfo() || null; } catch (_) { return null; }
  }
  function showPin() {
    const key = trackSignatureKey(currentTrack());
    const pinned = pinnedFor(key);
    pinButton.disabled = !key || active === VISUALIZER_SHOW_CUSTOM_ID || pinned === active;
    unpinButton.disabled = !pinned;
    let note = '';
    if (!key) note = SHOWS_TEXT.pinNothing;
    else if (pinned) note = SHOWS_TEXT.pinned(showName(pinned));
    else if (active === VISUALIZER_SHOW_CUSTOM_ID) note = SHOWS_TEXT.pinManual;
    if (pinNote.textContent !== note) pinNote.textContent = note;
    pinNote.hidden = !note;
  }
  function render() {
    if (destroyed) return;
    showLists();
    showField.select.value = active;
    showDescription();
    deleteButton.disabled = !isVisualizerCustomShowId(active);
    shuffleField.box.checked = shuffleOn;
    cadenceField.select.value = cadence;
    cadenceField.select.disabled = !shuffleOn;
    for (const [id, entry] of poolBoxes) entry.box.checked = pool.includes(id);
    poolNote.textContent = SHOWS_TEXT.poolFallback;
    poolNote.hidden = validPool().length >= 2;
    autoField.box.checked = autoSource;
    for (const kind of VISUALIZER_SHOW_SOURCE_KINDS) {
      mapFields[kind].select.value = sourceMap[kind];
      mapFields[kind].select.disabled = !autoSource;
    }
    signatureField.box.checked = signatureOn;
    showPin();
  }
  function say(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  /* ---- Saving ---- */
  /** Saves `partial` and takes the Show fields from it at once (the tab's
   *  settings come back through applySettings too). */
  function save(partial) {
    take(normalizeVisualizerExtras({ ...latest, ...partial }));
    try { saveSettings(partial); } catch (_) {}
    render();
  }
  function take(more) {
    latest = more;
    active = more.visualizerShow;
    customs = more.visualizerShowsCustom;
    shuffleOn = more.visualizerShowShuffle;
    pool = more.visualizerShowShufflePool;
    cadence = more.visualizerShowShuffleCadence;
    autoSource = more.visualizerShowAutoSource;
    sourceMap = more.visualizerShowSourceMap;
    signatureOn = more.visualizerShowSignatureOn;
    signatures = more.visualizerShowSignatures;
  }
  function currentSettings() {
    try { return (typeof getSettings === 'function' && getSettings()) || latest; } catch (_) { return latest; }
  }

  /* ---- Applying ---- */
  function resetCadence() {
    bars = 0;
    barMs = 0;
    elapsedMs = 0;
    lastMs = Number.NaN;
    watch.arm(null);
  }
  /** Sets Show `id` (its settings and the choice); false when unknown. */
  function applyShow(id, { extra = {} } = {}) {
    const show = showById(id);
    if (!show) return false;
    resetCadence();
    stats.applied += 1;
    save({ ...extra, ...showSettingsPatch(show.settings), visualizerShow: id });
    return true;
  }
  /** Another Show from the pool. */
  function rotate({ manual = false } = {}) {
    const { id, fellBack } = pickNextShow(validPool(), active, random);
    if (!applyShow(id)) return false;
    stats.rotations += 1;
    const text = SHOWS_TEXT.applied(showName(id));
    say(fellBack ? `${text}. ${SHOWS_TEXT.poolFallback}` : text);
    if (manual) { try { announce(text); } catch (_) {} }
    return true;
  }
  function chooseShow(id) {
    if (id === VISUALIZER_SHOW_CUSTOM_ID) {
      resetCadence();
      save({ visualizerShow: VISUALIZER_SHOW_CUSTOM_ID });
      say(SHOWS_TEXT.applied(SHOWS_TEXT.manual));
      return true;
    }
    if (!applyShow(id)) { render(); return false; }
    say(SHOWS_TEXT.applied(showName(id)));
    return true;
  }

  /* ---- Saved Shows and share codes ---- */
  function saveCurrent(rawName = nameInput.value) {
    const name = normalizeVisualizerShowName(rawName);
    if (!name) { say(SHOWS_TEXT.needName); return null; }
    const existing = customs.find((show) => show.name.toLowerCase() === name.toLowerCase());
    if (!existing && customs.length >= VISUALIZER_SHOW_CUSTOM_MAX) { say(SHOWS_TEXT.full); return null; }
    const settings = captureShowSettings(currentSettings());
    const id = existing ? existing.id : customShowId(name, customs.map((show) => show.id));
    const nextCustoms = existing
      ? customs.map((show) => (show.id === id ? { id, name, settings } : show))
      : [...customs, { id, name, settings }];
    const nextPool = pool.includes(id) ? pool : [...pool, id];
    save({ visualizerShowsCustom: nextCustoms, visualizerShowShufflePool: nextPool, visualizerShow: id });
    nameInput.value = '';
    say(existing ? SHOWS_TEXT.updated(name) : SHOWS_TEXT.saved(name));
    return id;
  }
  function deleteShow(id = active) {
    const show = isVisualizerCustomShowId(id) ? customs.find((item) => item.id === id) : null;
    if (!show) { say(SHOWS_TEXT.savedOnly); return false; }
    const nextMap = {};
    for (const kind of VISUALIZER_SHOW_SOURCE_KINDS) nextMap[kind] = sourceMap[kind] === id ? VISUALIZER_SHOW_SOURCE_NONE : sourceMap[kind];
    const nextPins = Object.fromEntries(Object.entries(signatures).filter(([, value]) => value !== id));
    save({
      visualizerShowsCustom: customs.filter((item) => item.id !== id),
      visualizerShowShufflePool: pool.filter((item) => item !== id),
      visualizerShowSourceMap: nextMap,
      visualizerShowSignatures: nextPins,
      ...(active === id ? { visualizerShow: VISUALIZER_SHOW_CUSTOM_ID } : {}),
    });
    say(SHOWS_TEXT.deleted(show.name));
    return true;
  }
  /** The selected Show's share code (Manual: the current setup's). */
  function codeFor(id = active) {
    const show = showById(id);
    if (show) return encodeShowCode(show);
    return encodeShowCode({ name: normalizeVisualizerShowName(nameInput.value) || 'My Show', settings: captureShowSettings(currentSettings()) });
  }
  function copyCode() {
    const code = codeFor();
    codeField.value = code;
    codeField.hidden = false;
    const clipboard = win?.navigator?.clipboard || globalThis.navigator?.clipboard;
    const below = () => {
      say(SHOWS_TEXT.copyBelow);
      try { codeField.focus?.(); codeField.select?.(); } catch (_) {}
    };
    if (typeof clipboard?.writeText !== 'function') { below(); return Promise.resolve(false); }
    let asked;
    try { asked = Promise.resolve(clipboard.writeText(code)); } catch (_) { below(); return Promise.resolve(false); }
    return asked.then(() => { if (!destroyed) say(SHOWS_TEXT.copied); return true; }, () => { if (!destroyed) below(); return false; });
  }
  function importCode(raw = importInput.value) {
    const read = decodeShowCode(raw);
    if (!read.ok) { say(read.error); return null; }
    if (customs.length >= VISUALIZER_SHOW_CUSTOM_MAX) { say(SHOWS_TEXT.full); return null; }
    const id = customShowId(read.name, customs.map((show) => show.id));
    const nextCustoms = [...customs, { id, name: read.name, settings: read.settings }];
    customs = nextCustoms; // so applyShow finds it
    applyShow(id, { extra: { visualizerShowsCustom: nextCustoms, visualizerShowShufflePool: [...pool, id] } });
    importInput.value = '';
    say(SHOWS_TEXT.imported(read.name));
    return id;
  }

  /* ---- Pool, automations, pins ---- */
  function togglePool(id, on) {
    const wanted = new Set(pool);
    if (on) wanted.add(id);
    else wanted.delete(id);
    save({ visualizerShowShufflePool: allShows().map((show) => show.id).filter((item) => wanted.has(item)) });
  }
  function pin() {
    const key = trackSignatureKey(currentTrack());
    if (!key) { say(SHOWS_TEXT.pinNothing); return false; }
    if (!showById(active)) { say(SHOWS_TEXT.pinManual); return false; }
    const entries = Object.entries(signatures).filter(([item]) => item !== key);
    entries.push([key, active]);
    save({ visualizerShowSignatures: Object.fromEntries(entries.slice(-VISUALIZER_SHOW_SIGNATURES_MAX)) });
    say(SHOWS_TEXT.pinnedTo(showName(active)));
    return true;
  }
  function unpin() {
    const key = trackSignatureKey(currentTrack());
    if (!pinnedFor(key)) return false;
    save({ visualizerShowSignatures: Object.fromEntries(Object.entries(signatures).filter(([item]) => item !== key)) });
    say(SHOWS_TEXT.unpinned);
    return true;
  }

  /* ---- Track changes ---- */
  const canAct = () => !destroyed && !background() && !held();
  function onCommit(track, { quiet = false } = {}) {
    if (destroyed || quiet) return;
    if (!track) {
      lastItemId = null;
      pending = null;
      showPin();
      return;
    }
    const newItem = track.id !== lastItemId;
    if (canAct()) pending = { track, newItem, first: !committedOnce };
    committedOnce = true;
    lastItemId = track.id;
    showPin();
  }
  const debouncer = createIcyDebouncer({ debounceMs: icyDebounceMs, setTimer, clearTimer, onCommit });
  /** A committed track change: a pinned Show first, then Show Shuffle (Every
   *  track), then Source Auto-Pick (a new item only). */
  function actOnTrack(change) {
    const { track, newItem, first } = change;
    if (signatureOn) {
      const pinned = pinnedFor(trackSignatureKey(track));
      if (pinned && showById(pinned)) {
        if (pinned !== active) { stats.byPin += 1; applyShow(pinned); say(SHOWS_TEXT.applied(showName(pinned))); }
        return;
      }
    }
    if (shuffleOn && cadence === 'track' && !first) {
      stats.byTrack += 1;
      rotate();
      return;
    }
    if (autoSource && newItem) {
      const kind = VISUALIZER_SHOW_SOURCE_KINDS.includes(track.sourceKind) ? track.sourceKind : 'other';
      const mapped = sourceMap[kind];
      if (mapped && mapped !== VISUALIZER_SHOW_SOURCE_NONE && mapped !== active && showById(mapped)) {
        stats.bySource += 1;
        applyShow(mapped);
        say(SHOWS_TEXT.applied(showName(mapped)));
      }
    }
  }
  /** Changes are made after the frame's own work, never mid-draw. */
  function later(fn) {
    if (scheduled) return;
    scheduled = true;
    Promise.resolve().then(() => {
      scheduled = false;
      if (!destroyed && canAct() && started()) fn();
    });
  }

  /* ---- Each frame drawn ---- */
  function readMusic() {
    try { return music(); } catch (_) { return null; }
  }
  function isLive() {
    try { return live(); } catch (_) { return false; }
  }
  function isAudible() {
    try { return audible() !== false; } catch (_) { return false; }
  }
  function tick() {
    if (destroyed) return;
    if (!canAct()) {
      pending = null; // Hold or the Tuner: a track change passes without a new Show
      resetCadence();
      return;
    }
    if (!started()) { resetCadence(); return; } // the notice is open: a track change waits
    if (pending) {
      const change = pending;
      pending = null;
      later(() => actOnTrack(change));
    }
    const plan = shuffleOn ? SHOW_CADENCES[cadence] : null;
    if (!plan || (!plan.bars && !plan.ms)) { resetCadence(); return; }
    const now = clock();
    const dt = Number.isFinite(now) && Number.isFinite(lastMs)
      ? Math.min(SHOW_TICK_GAP_MS, Math.max(0, now - lastMs)) : 0;
    if (!isLive() || !isAudible()) {
      // Paused, silent or buffering: the count stands still, and resuming
      // starts its step and bar boundary watch afresh without a leap.
      lastMs = Number.NaN;
      watch.arm(null);
      return;
    }
    if (Number.isFinite(now)) lastMs = now;
    if (plan.ms) {
      elapsedMs += dt;
      if (elapsedMs >= plan.ms && !scheduled) { elapsedMs = 0; later(() => rotate()); }
      return;
    }
    const reading = readMusic();
    if (toastCanWait(reading, true)) {
      barMs = 0;
      if (watch.step(reading)) bars += 1;
    } else {
      watch.arm(null);
      barMs += dt;
      while (barMs >= SHOW_FALLBACK_BAR_MS) { barMs -= SHOW_FALLBACK_BAR_MS; bars += 1; }
    }
    if (bars >= plan.bars && !scheduled) {
      bars = 0;
      barMs = 0;
      later(() => rotate());
    }
  }

  /* ---- Wiring ---- */
  listen(showField.select, 'change', () => chooseShow(showField.select.value));
  listen(nextButton, 'click', () => rotate({ manual: true }));
  listen(deleteButton, 'click', () => deleteShow());
  listen(copyButton, 'click', () => { copyCode(); });
  listen(saveButton, 'click', () => saveCurrent());
  listen(importButton, 'click', () => importCode());
  const onEnter = (fn) => (event) => { if (event?.key === 'Enter') { event.preventDefault?.(); fn(); } };
  listen(nameInput, 'keydown', onEnter(() => saveCurrent()));
  listen(importInput, 'keydown', onEnter(() => importCode()));
  listen(shuffleField.box, 'change', () => { resetCadence(); save({ visualizerShowShuffle: shuffleField.box.checked === true }); });
  listen(cadenceField.select, 'change', () => { resetCadence(); save({ visualizerShowShuffleCadence: cadenceField.select.value }); });
  listen(autoField.box, 'change', () => save({ visualizerShowAutoSource: autoField.box.checked === true }));
  for (const kind of VISUALIZER_SHOW_SOURCE_KINDS) {
    listen(mapFields[kind].select, 'change', () => save({ visualizerShowSourceMap: { ...sourceMap, [kind]: mapFields[kind].select.value } }));
  }
  listen(signatureField.box, 'change', () => save({ visualizerShowSignatureOn: signatureField.box.checked === true }));
  listen(pinButton, 'click', () => pin());
  listen(unpinButton, 'click', () => unpin());

  if (typeof subscribeTrackInfo === 'function') {
    try { unsubscribe = subscribeTrackInfo(() => { if (!destroyed) debouncer.push(currentTrack()); }) || null; } catch (_) { unsubscribe = null; }
  }
  render();
  debouncer.push(currentTrack());

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    debouncer.reset();
    pending = null;
    resetCadence();
    try { unsubscribe?.(); } catch (_) {}
    unsubscribe = null;
  }

  return {
    controls: {
      node, heading, show: showField.select, description, next: nextButton, remove: deleteButton, copy: copyButton,
      name: nameInput, save: saveButton, importCode: importInput, import: importButton, code: codeField, status,
      shuffle: shuffleField.box, cadence: cadenceField.select, pool: poolList, poolNote,
      autoSource: autoField.box, sourceMap: Object.fromEntries(VISUALIZER_SHOW_SOURCE_KINDS.map((kind) => [kind, mapFields[kind].select])),
      signature: signatureField.box, pin: pinButton, unpin: unpinButton, pinNote,
    },
    poolBox: (id) => poolBoxes.get(id)?.box || null,
    stats,
    debouncer,
    applySettings(more = {}) {
      if (destroyed) return;
      take(normalizeVisualizerExtras(more));
      render();
    },
    tick,
    applyShow: (id) => { const done = applyShow(id); if (done) say(SHOWS_TEXT.applied(showName(id))); return done; },
    chooseShow,
    next: () => rotate({ manual: true }),
    saveCurrent,
    deleteShow,
    copyCode,
    codeFor,
    importCode,
    togglePool,
    pin,
    unpin,
    /** The Tuner hosts the picture (or gives it back): nothing changes meanwhile. */
    setBackground(on) {
      if (on) { pending = null; resetCadence(); }
    },
    /** Hold turned on or off: clear pending track changes and zero the cadence count. */
    setHeld(on) {
      if (on) pending = null;
      resetCadence();
    },
    /** Motion paused (notice reopened): the count starts again. */
    suspend() { resetCadence(); },
    destroy,
    get active() { return active; },
    get customs() { return customs; },
    get shuffleOn() { return shuffleOn; },
    get pool() { return pool; },
    get cadence() { return cadence; },
    get autoSource() { return autoSource; },
    get sourceMap() { return sourceMap; },
    get signatureOn() { return signatureOn; },
    get signatures() { return signatures; },
    get bars() { return bars; },
    get elapsedMs() { return elapsedMs; },
    get pending() { return pending; },
  };
}
