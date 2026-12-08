/**
 * Stage & VJ Controls (show upgrade, phase 1): full screen, the VJ keyboard
 * shortcuts that land on the next beat or downbeat, Hold, a PNG snapshot
 * without the buttons, the shortcut list, and the panel section with their
 * settings. index.js makes it once (createVjControls) and asks it three
 * things: `held` (Hold is on: the scene, effect, overlay, clip and 3D model
 * changes by the bar wait; motion and the music's reactions go on),
 * afterDraw() after each frame drawn, and applySettings().
 *
 * Light by design: no timer or frame of its own while nothing is asked. A
 * queued shortcut steps on the frames already drawn (and one safety timer);
 * a toast has one timer while shown; the snapshot is drawn once, on demand,
 * from the canvases as they are (the main one keeps its drawing buffer
 * already; the 3D overlay's is read on the frame it was drawn, so it never
 * needs preserveDrawingBuffer).
 */

import {
  VISUALIZER_VJ_SECTION, normalizeVisualizerHudAutoHide, normalizeVisualizerVjQuantize,
} from '../lib/visualizer-settings.js';
import { createTrackToast, downbeatCredible } from './track-toast.js';
import { createShows } from './shows.js';
import { createConductor, createConductorPanel, createDropLedger } from './conductor.js';
import { DROP_MIN_DWELL_S } from './choreography.js';
import { createMusicControls } from './music-controls.js';

/** The layers a shortcut can change, in the order queued ones are fired. */
export const VJ_SLOTS = Object.freeze(['scene', 'clip', 'overlays', 'fx', 'model3d']);
/** A queued shortcut never waits longer than this (the beat may be lost). */
export const VJ_QUANTIZE_WAIT_MS = 2800;
/** How long a short message stays over the picture. */
export const VJ_TOAST_MS = 1800;
/** A snapshot asked for while no frame comes is taken from the canvases as they are. */
export const VJ_SNAPSHOT_WAIT_MS = 1000;
/** Keep the PNG blob URL alive long enough for WebView2's download manager to open it. */
export const VJ_SNAPSHOT_REVOKE_MS = 4000;
export const VJ_SNAPSHOT_PREFIX = 'open-media-explorer-visualizer';

/** The marks on the two buttons over the picture (escapes: the file stays ASCII). */
const MARKS = Object.freeze({
  hold: String.fromCharCode(0x2016),
  fullscreen: String.fromCharCode(0x26f6),
});

export const VJ_TEXT = Object.freeze({
  section: 'Stage & VJ Controls',
  hudAutoHide: 'HUD auto-hide',
  dblClick: 'Double-click for fullscreen',
  vjKeys: 'VJ keyboard shortcuts',
  quantize: 'Shortcut timing',
  hold: 'Hold auto-changes',
  holdTitle: 'Keep the current scene, clip, effects, overlays and 3D model (motion goes on)',
  fullscreen: 'Fullscreen',
  exitFullscreen: 'Exit fullscreen',
  snapshot: 'Snapshot (PNG)',
  snapshotTitle: 'Save the picture as a PNG file, without the buttons',
  shortcuts: 'Shortcuts (?)',
  sheetTitle: 'Keyboard shortcuts',
  sheetLabel: 'Visualizer keyboard shortcuts',
  close: 'Close',
  closeLabel: 'Close keyboard shortcuts',
  holdBadge: 'HOLD',
  holdOn: 'Hold on',
  holdOff: 'Hold off',
  clipsOff: 'Clip Scenes is off',
  overlaysOff: 'Overlays are off',
  fxOff: 'Effects are off',
  model3dOff: '3D Overlays are off',
  noClip: 'No clip to change to right now',
  snapshotSaved: 'Snapshot saved',
  snapshotFailed: 'The snapshot could not be saved',
  queued: (label, mode) => `Queued: ${label} (${mode === 'beat' ? 'beat' : 'downbeat'})`,
  status: (held, quantize, keysOn) => `Hold: ${held ? 'On' : 'Off'}. Shortcut timing: ${quantizeLabel(quantize)}.${keysOn ? '' : ' Shortcuts are off in the panel.'}`,
});

export const VJ_HUD_AUTO_HIDE_CHOICES = Object.freeze([
  [0, 'Never'], [2, '2 s'], [3, '3 s (default)'], [5, '5 s'],
]);
export const VJ_QUANTIZE_CHOICES = Object.freeze([
  ['immediate', 'Immediate'], ['beat', 'Next beat'], ['downbeat', 'Next downbeat'],
]);
const quantizeLabel = (mode) => (VJ_QUANTIZE_CHOICES.find(([value]) => value === mode) || VJ_QUANTIZE_CHOICES[2])[1];

/** What each shortcut does (the toast's words). */
export const VJ_ACTION_LABELS = Object.freeze({
  prev: 'Previous scene',
  next: 'Next scene',
  clip: 'Next clip',
  overlays: 'New overlays',
  fx: 'New effects',
  model3d: 'Next 3D model',
});

/** The shortcut list: [keys, what it does]. */
export const VJ_SHORTCUTS = Object.freeze([
  ['F', 'Fullscreen on or off'],
  ['Left / Right', 'Previous / next scene'],
  ['C', 'Next clip'],
  ['O', 'New overlays'],
  ['X', 'New effects'],
  ['M', 'Next 3D model'],
  ['Space', 'Hold: keep the current look (motion goes on)'],
  ['P', 'Snapshot (PNG, without the buttons)'],
  ['T', 'Tap tempo (tap along with the beat)'],
  ['B', 'Beat 1: mark the first beat of the bar'],
  ['?', 'Show or hide this list'],
  ['Esc', 'Close this list, or leave fullscreen'],
]);

/* ---------------- The quantizer ---------------- */

/** music().barCount (monotonic), NaN for a reading without one. */
function barsOf(music) {
  const value = music?.barCount;
  return value === undefined || value === null ? Number.NaN : Number(value);
}

/** The music can be waited for: playing, a confident beat, a beat count. */
export function vjCanWait(music, live = true) {
  return Boolean(live && music && music.live !== false && music.confidence > 0 && Number.isFinite(music.beats));
}

/**
 * Shortcuts queued by layer (VJ_SLOTS), fired together on the next beat or
 * downbeat. The same layer asked again replaces its queued action. Without
 * a beat to wait for (paused, silent, no confident tempo), or in
 * 'immediate', they fire at once; none waits more than `maxWaitMs`.
 *
 * @param {object} [options]
 *   mode ('immediate' | 'beat' | 'downbeat'), clock (ms), maxWaitMs,
 *   onFire(slots) after queued ones fired
 */
export function createVjQuantizer({
  mode = 'downbeat', clock = () => Date.now(), maxWaitMs = VJ_QUANTIZE_WAIT_MS, onFire = null,
} = {}) {
  let current = normalizeVisualizerVjQuantize(mode);
  const queue = new Map(); // slot -> { run, label, at }
  let seenBeat = Number.NaN; // the beat (whole) seen on the last tick while queued
  let seenInBar = Number.NaN; // the beat-in-bar seen on the last tick while queued
  let seenBars = Number.NaN; // the monotonic bar count (music().barCount) seen then
  const stats = { queued: 0, fired: 0, replaced: 0, timedOut: 0 };

  function flush() {
    if (!queue.size) return 0;
    const due = VJ_SLOTS.filter((slot) => queue.has(slot)).map((slot) => [slot, queue.get(slot)]);
    for (const [slot] of queue) if (!VJ_SLOTS.includes(slot)) due.push([slot, queue.get(slot)]);
    queue.clear();
    seenBeat = Number.NaN;
    seenInBar = Number.NaN;
    seenBars = Number.NaN;
    for (const [, entry] of due) {
      stats.fired += 1;
      try { entry.run(); } catch (_) { /* one failing layer does not stop the others */ }
    }
    try { onFire?.(due.map(([slot]) => slot)); } catch (_) {}
    return due.length;
  }

  return {
    get mode() { return current; },
    setMode(next) {
      current = normalizeVisualizerVjQuantize(next);
      if (current === 'immediate') flush();
    },
    /** Queue `run` for `slot` ('fired' when it ran at once, else 'queued'). */
    request(slot, run, { label = '', nowMs = clock(), music = null } = {}) {
      if (typeof run !== 'function') return 'none';
      if (current === 'immediate') {
        stats.fired += 1;
        run();
        return 'fired';
      }
      if (!queue.size) {
        seenBeat = Number.isFinite(music?.beats) ? Math.floor(music.beats) : Number.NaN;
        const credible = downbeatCredible(music);
        const inBar = credible ? Number(music?.beatInBar) : Number.NaN;
        seenInBar = Number.isFinite(inBar) && inBar >= 1 ? inBar : Number.NaN;
        seenBars = credible ? barsOf(music) : Number.NaN;
      }
      if (queue.has(slot)) stats.replaced += 1;
      const at = queue.has(slot) ? queue.get(slot).at : nowMs;
      queue.delete(slot);
      queue.set(slot, { run, label, at });
      stats.queued += 1;
      return 'queued';
    },
    /** One frame: fires what is queued when its beat or downbeat comes. */
    tick(music, { live = true, nowMs = clock() } = {}) {
      if (!queue.size) return 0;
      if (current === 'immediate' || !vjCanWait(music, live)) return flush();
      let oldest = Infinity;
      for (const entry of queue.values()) oldest = Math.min(oldest, entry.at);
      if (nowMs - oldest >= maxWaitMs) {
        stats.timedOut += 1;
        return flush();
      }
      const beat = Math.floor(music.beats);
      // Only a credible beat 1 (track-toast.js downbeatCredible): a
      // searching clock's free-running bars fall back to the 4-beat count.
      const credible = downbeatCredible(music);
      const inBar = credible ? Number(music.beatInBar) : Number.NaN;
      const validInBar = Number.isFinite(inBar) && inBar >= 1;
      const bars = credible ? barsOf(music) : Number.NaN;
      const before = seenBeat;
      const prevInBar = seenInBar;
      const prevBars = seenBars;
      if (!Number.isFinite(before)) {
        seenBeat = beat;
        seenInBar = validInBar ? inBar : Number.NaN;
        seenBars = bars;
        return 0;
      }
      if (beat < before) {
        // Ignore small backwards beat jitter; re-seed only after a counter reset.
        if (before - beat > 4) {
          seenBeat = beat;
          seenInBar = validInBar ? inBar : Number.NaN;
          seenBars = bars;
        }
        return 0;
      }
      seenBeat = beat;
      seenInBar = validInBar ? inBar : Number.NaN;
      seenBars = bars;
      // A bar crossed since the last tick: by the monotonic count (never
      // missed between drawn frames), else this frame's flag.
      const barCrossed = credible && (Number.isFinite(bars)
        ? (Number.isFinite(prevBars) && bars > prevBars)
        : music.barCrossed === true);
      if (beat === before) {
        if (current === 'downbeat' && barCrossed && prevInBar !== 1) return flush();
        return 0;
      }
      if (current === 'beat') return flush();
      const downbeat = barCrossed
        || (validInBar
          ? (inBar === 1 || (Number.isFinite(prevInBar) && inBar < prevInBar) || beat - before >= 4)
          : Math.floor(beat / 4) !== Math.floor(before / 4));
      return downbeat ? flush() : 0;
    },
    flush,
    clear() { queue.clear(); seenBeat = Number.NaN; seenInBar = Number.NaN; seenBars = Number.NaN; },
    has: (slot) => queue.has(slot),
    get pending() { return queue.size; },
    get slots() { return [...queue.keys()]; },
    get labels() { return [...queue.values()].map((entry) => entry.label); },
    stats,
  };
}

/* ---------------- Keys ---------------- */

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);
const INTERACTIVE_ROLES = new Set(['button', 'link', 'checkbox', 'switch', 'tab', 'radio', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'combobox']);
const INTERACTIVE_SELECTOR = 'button, a, summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"], [role="radio"], [role="option"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="combobox"]';
/** These move with the arrow keys themselves. */
const ARROW_ROLES = new Set(['tab', 'tablist', 'slider', 'spinbutton', 'listbox', 'option', 'menu', 'menuitem', 'radio', 'radiogroup', 'grid', 'gridcell', 'tree', 'treeitem', 'scrollbar', 'combobox']);
const ARROW_SELECTOR = '[role="tab"], [role="tablist"], [role="slider"], [role="spinbutton"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="radio"], [role="radiogroup"], [role="grid"], [role="gridcell"], [role="tree"], [role="treeitem"], [role="scrollbar"], [role="combobox"]';

/** Typing goes there: a text field, a list box, editable text. */
export function isEditableTarget(target) {
  if (!target) return false;
  if (EDITABLE_TAGS.has(String(target.tagName || '').toUpperCase())) return true;
  return target.isContentEditable === true || target.contentEditable === 'true';
}

/** Space presses it: a button, a link, a summary, a switch. */
export function isInteractiveTarget(target) {
  if (!target) return false;
  if (INTERACTIVE_TAGS.has(String(target.tagName || '').toUpperCase())) return true;
  const role = typeof target.getAttribute === 'function' ? target.getAttribute('role') : null;
  if (INTERACTIVE_ROLES.has(String(role || '').toLowerCase())) return true;
  try { return Boolean(typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)); } catch (_) { return false; }
}

/** Left / Right move inside it: a tab bar, a slider, a list, a menu. */
export function ownsArrowKeys(target) {
  if (!target) return false;
  const role = typeof target.getAttribute === 'function' ? target.getAttribute('role') : null;
  if (ARROW_ROLES.has(String(role || '').toLowerCase())) return true;
  try { return Boolean(typeof target.closest === 'function' && target.closest(ARROW_SELECTOR)); } catch (_) { return false; }
}

/** A dialog of the app (outside the Visualizer) is open: the keys are its. */
export const APP_DIALOG_SELECTOR = '[role="dialog"]:not([hidden]):not(.viz-shortcuts), #eq-overlay:not([hidden]), #settings-modal:not([hidden]), #song-log-panel:not([hidden]), #modal-host .modal-backdrop:not([hidden])';
export function appDialogOpen(doc) {
  if (!doc || typeof doc.querySelector !== 'function') return false;
  try { return Boolean(doc.querySelector(APP_DIALOG_SELECTOR)); } catch (_) { return false; }
}

/** The shortcut a key press asks for, or null. */
export function vjKeyAction(event) {
  const key = event?.key;
  if (key === 'Escape' || key === 'Esc') return 'escape';
  if (key === 'ArrowLeft') return 'prev';
  if (key === 'ArrowRight') return 'next';
  if (key === ' ' || key === 'Spacebar' || (!key && event?.code === 'Space')) return 'hold';
  if (key === '?' || (key === '/' && event.shiftKey)) return 'sheet';
  if (typeof key !== 'string' || key.length !== 1) return null;
  return {
    f: 'fullscreen', c: 'clip', o: 'overlays', x: 'fx', m: 'model3d', p: 'snapshot', t: 'tapTempo', b: 'tapBeat',
  }[key.toLowerCase()] || null;
}

/* ---------------- The snapshot ---------------- */

const pad = (value) => String(value).padStart(2, '0');
/** open-media-explorer-visualizer-YYYYMMDD-HHMMSS.png (local time). */
export function snapshotFileName(date = new Date()) {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `${VJ_SNAPSHOT_PREFIX}-${day}-${time}.png`;
}

/** A canvas's opacity as shown (its style; none: 1). */
export function layerAlpha(node) {
  const text = node?.style?.opacity;
  if (text === undefined || text === null || text === '') return 1;
  const value = Number(text);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}
const layerShown = (node) => Boolean(node && !node.hidden && node.width > 0 && node.height > 0);

/** The canvas composite operation of each 3D Layer blend (the same mix as
 *  its CSS mix-blend-mode on the page). */
export const VJ_MODEL3D_COMPOSITE = Object.freeze({ normal: 'source-over', screen: 'screen', lighten: 'lighter' });

/** The canvases drawn in the picture, bottom first: the scene (with its
 *  brightness), the cross-fade's old picture, the overlays, the 3D overlay
 *  (mixed by its Layer blend, `model3dBlend`). Never the buttons, the panel
 *  or anything else over them. */
export function snapshotLayers({
  canvas, fade = null, overlayCanvas = null, model3dCanvas = null, model3dBlend = '',
}) {
  const layers = [];
  if (canvas && canvas.width > 0 && canvas.height > 0) layers.push({ source: canvas, alpha: layerAlpha(canvas), name: 'scene' });
  for (const [name, node] of [['fade', fade], ['overlays', overlayCanvas], ['model3d', model3dCanvas]]) {
    if (!layerShown(node)) continue;
    const layer = { source: node, alpha: layerAlpha(node), name };
    const composite = name === 'model3d' ? VJ_MODEL3D_COMPOSITE[model3dBlend] : '';
    if (composite && composite !== 'source-over') layer.composite = composite;
    layers.push(layer);
  }
  return layers;
}

/** The layers drawn over black on a new canvas of `width` x `height`. */
export function composeSnapshot(layers, { width, height, createCanvas }) {
  if (!(width > 0 && height > 0) || !layers.length || typeof createCanvas !== 'function') return null;
  const out = createCanvas();
  out.width = width;
  out.height = height;
  const ctx = out.getContext?.('2d');
  if (!ctx) return null;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  for (const layer of layers) {
    if (!(layer.alpha > 0)) continue;
    ctx.globalAlpha = layer.alpha;
    if (layer.composite) ctx.globalCompositeOperation = layer.composite;
    try {
      ctx.drawImage(layer.source, 0, 0, width, height);
    } finally {
      if (layer.composite) ctx.globalCompositeOperation = 'source-over';
    }
  }
  ctx.globalAlpha = 1;
  return out;
}

/** Saves `out` as a PNG download named `name`: a Promise of true when started. */
export function saveCanvasPng(out, name, {
  doc = globalThis.document, win = globalThis.window, setTimer = (fn, ms) => setTimeout(fn, ms),
  revokeMs = VJ_SNAPSHOT_REVOKE_MS, onRevokeTimer = null,
} = {}) {
  return new Promise((resolve) => {
    const urls = win?.URL || globalThis.URL;
    const download = (href, revoke) => {
      try {
        const link = doc.createElement('a');
        link.href = href;
        link.download = name;
        link.rel = 'noopener';
        if (link.style) link.style.display = 'none';
        doc.body?.appendChild?.(link);
        if (typeof link.click === 'function') link.click();
        else link.dispatchEvent?.(new Event('click'));
        link.remove?.();
        if (revoke) {
          const finish = () => { try { urls.revokeObjectURL(href); } catch (_) {} };
          const id = setTimer(() => { onRevokeTimer?.(id, null); finish(); }, revokeMs);
          onRevokeTimer?.(id, finish);
        }
        resolve(true);
      } catch (_) {
        if (revoke) { try { urls.revokeObjectURL(href); } catch (_) {} }
        resolve(false);
      }
    };
    try {
      if (typeof out?.toBlob === 'function' && typeof urls?.createObjectURL === 'function') {
        out.toBlob((blob) => {
          if (!blob) { resolve(false); return; }
          try {
            download(urls.createObjectURL(blob), true);
          } catch (_) {
            resolve(false);
          }
        }, 'image/png');
        return;
      }
      if (typeof out?.toDataURL === 'function') {
        download(out.toDataURL('image/png'), false);
        return;
      }
    } catch (_) { /* a canvas that cannot be read: nothing saved */ }
    resolve(false);
  });
}

/* ---------------- The coordinator ---------------- */

/** Double clicks here are the controls', not the picture's. */
const CHROME_SELECTOR = '.viz-hud, .viz-panel, .viz-notice, .viz-shortcuts, .viz-start, button, a, input, select, textarea, label, summary, [role="button"], [role="dialog"]';

/**
 * @param {object} deps
 *   doc, win, stage, hud (hud.js), panel, el, section, selectField,
 *   checkField, listen, summarize, extras, saveSettings, setTimer,
 *   clearTimer, clock, cleanups (its destroy is added), canvas, fade,
 *   overlayCanvas, clips (clip-controller.js), model3d
 *   (model3d-controller.js), chrome() (more elements a double click
 *   ignores), background(), started(), live() (the loop is live), audible()
 *   (live with sound above the floor; default live()), music(),
 *   step(by) (the HUD's previous / next), overlaysOn(), newOverlays(),
 *   fxOn(), newFx(), wake() (draw a frame soon), onHoldChange(on),
 *   saveSnapshot(canvas, name) (a Promise of true when saved; default a
 *   PNG download), now() (the snapshot's date, ms); for the Track Toast
 *   (track-toast.js): getTrackInfo(), subscribeTrackInfo(fn),
 *   resolveArtworkUrl(url), createImage, toastIcyDebounceMs; for Shows &
 *   Presets (shows.js): getSettings(), random, showsIcyDebounceMs; for the
 *   Conductor (conductor.js): reducedMotion(), flashRoom(nowSec) (the
 *   page's flash budget has room), scenesOn() (the scene shuffle runs),
 *   sceneDwell() (seconds since the scene last changed), dropScene(drop)
 *   (the shuffle's automatic drop scene: true when one is on its way;
 *   without it the HUD's Next is used), fxShuffleOn() (the FX shuffle runs
 *   and the scene takes effects), overlayShuffleOn(), favouritesOnly(); for
 *   Beat & Music Controls (music-controls.js): reactor() (the beat reactor,
 *   reactor.js, or null)
 */
export function createVjControls(deps) {
  const {
    doc, win, stage, hud, panel, el, section, selectField, checkField, listen, summarize = () => {},
    extras = {}, saveSettings = () => {}, setTimer, clearTimer, clock = () => Date.now(),
    canvas, fade = null, overlayCanvas = null, clips = null, model3d = null,
    chrome = () => [], background = () => false, started = () => true, live = () => true, music = () => null,
    step = () => {}, overlaysOn = () => false, newOverlays = () => {}, fxOn = () => false, newFx = () => {},
    wake = () => {}, closePanel = null, onHoldChange = null, now = () => Date.now(),
    getTrackInfo = null, subscribeTrackInfo = null, resolveArtworkUrl = null, getSettings = null,
    reducedMotion = () => false, flashRoom = null, scenesOn = () => true, sceneDwell = null, dropScene = null,
    fxShuffleOn = () => true, overlayShuffleOn = () => true, favouritesOnly = () => false,
  } = deps;
  const revokeTimers = new Map(); // timer id -> revoke callback (cleared on destroy)
  const onRevokeTimer = (id, finish) => {
    if (finish) revokeTimers.set(id, finish);
    else revokeTimers.delete(id);
  };
  const saveSnapshot = deps.saveSnapshot || ((out, name) => saveCanvasPng(out, name, {
    doc, win, setTimer, onRevokeTimer,
  }));

  let hudAutoHide = normalizeVisualizerHudAutoHide(extras.visualizerHudAutoHide);
  let dblClick = extras.visualizerDblClickFullscreen !== false;
  let vjKeys = extras.visualizerVjKeys !== false;
  let quantize = normalizeVisualizerVjQuantize(extras.visualizerVjQuantize);
  let held = false;
  let fullscreen = false;
  let nativeActive = false; // the stage is currently doc.fullscreenElement
  let sheetOpen = false;
  let sheetReturn = null;
  let snapshotPending = false;
  let snapshotTimer = 0;
  let toastTimer = 0;
  let toastQueued = false;
  let queueTimer = 0;
  let destroyed = false;
  const stats = { snapshots: 0, snapshotFailures: 0, toasts: 0 };

  /* ---- The buttons over the picture: Hold and Fullscreen, before Settings ---- */
  const hudButton = (name, label, mark) => el('button', `viz-hud-btn viz-hud-${name}`, {
    type: 'button', 'aria-label': label, title: label, 'aria-pressed': 'false',
  }, mark);
  const holdButton = hudButton('hold', VJ_TEXT.hold, MARKS.hold);
  const fullscreenButton = hudButton('fullscreen', VJ_TEXT.fullscreen, MARKS.fullscreen);
  const before = hud?.buttons?.panel;
  for (const node of [holdButton, fullscreenButton]) {
    if (before && typeof hud.element.insertBefore === 'function') hud.element.insertBefore(node, before);
    else hud?.element?.append(node);
  }

  /* ---- Over the picture: a toast, the Hold badge, the shortcut list ---- */
  const toast = el('p', 'viz-vj-toast', { role: 'status', 'aria-live': 'polite' });
  toast.hidden = true;
  const badge = el('span', 'viz-vj-hold-badge', { 'aria-hidden': 'true' }, VJ_TEXT.holdBadge);
  badge.hidden = true;
  const sheet = el('div', 'viz-shortcuts', {
    role: 'dialog', 'aria-modal': 'false', 'aria-label': VJ_TEXT.sheetLabel,
  });
  sheet.hidden = true;
  const card = el('div', 'viz-shortcuts-card');
  const table = el('table', 'viz-shortcuts-table');
  const body = el('tbody');
  for (const [keys, action] of VJ_SHORTCUTS) {
    const row = el('tr');
    const keyCell = el('th', '', { scope: 'row' });
    keys.split(' / ').forEach((key, index) => {
      if (index) keyCell.append(el('span', 'viz-shortcuts-or', {}, ' / '));
      keyCell.append(el('kbd', '', {}, key));
    });
    row.append(keyCell, el('td', '', {}, action));
    body.append(row);
  }
  table.append(body);
  const sheetStatus = el('p', 'viz-shortcuts-status');
  const sheetClose = el('button', 'viz-btn viz-shortcuts-close', { type: 'button', 'aria-label': VJ_TEXT.closeLabel }, VJ_TEXT.close);
  const sheetFoot = el('div', 'viz-shortcuts-foot');
  sheetFoot.append(sheetClose);
  card.append(el('h2', 'viz-shortcuts-title', {}, VJ_TEXT.sheetTitle), table, sheetStatus, sheetFoot);
  sheet.append(card);
  // (index.js places them with the tab's other controls: over the picture in
  // the tab, out of it while the Tuner hosts the picture.)

  /* ---- The panel section ---- */
  const part = section(VJ_TEXT.section, VISUALIZER_VJ_SECTION);
  const hudField = selectField(VJ_TEXT.hudAutoHide, 'viz-vj-hud-hide', VJ_HUD_AUTO_HIDE_CHOICES);
  hudField.select.title = 'Hide the buttons over the picture and the mouse pointer after this long without movement';
  const dblField = checkField(VJ_TEXT.dblClick, 'viz-vj-dblclick');
  const keysField = checkField(VJ_TEXT.vjKeys, 'viz-vj-keys');
  keysField.box.title = 'F, Left / Right, C, O, X, M, Space, P, T, B and ? (press ? for the list)';
  const quantizeField = selectField(VJ_TEXT.quantize, 'viz-vj-quantize', VJ_QUANTIZE_CHOICES);
  quantizeField.select.title = 'When a shortcut lands: at once, on the next beat, or on the next downbeat';
  const holdToggle = el('button', 'viz-btn viz-vj-hold', { type: 'button', 'aria-pressed': 'false', title: VJ_TEXT.holdTitle }, VJ_TEXT.hold);
  const actions = el('div', 'viz-vj-actions', { role: 'group', 'aria-label': 'Stage actions' });
  const fullscreenAction = el('button', 'viz-btn viz-vj-action viz-vj-fullscreen', { type: 'button', 'aria-pressed': 'false' }, VJ_TEXT.fullscreen);
  const snapshotAction = el('button', 'viz-btn viz-vj-action viz-vj-snapshot', { type: 'button', title: VJ_TEXT.snapshotTitle }, VJ_TEXT.snapshot);
  const sheetAction = el('button', 'viz-btn viz-vj-action viz-vj-shortcuts', { type: 'button', 'aria-expanded': 'false' }, VJ_TEXT.shortcuts);
  actions.append(fullscreenAction, snapshotAction, sheetAction);
  part.body.append(hudField.field, dblField.field, keysField.field, quantizeField.field, holdToggle, actions);
  // The Track Toast (show upgrade phase 2): its card over the picture, its settings here.
  const trackToast = createTrackToast({
    doc, stage, el, selectField, checkField, listen, extras, saveSettings, setTimer, clearTimer,
    background, started, live, music, wake, getTrackInfo, subscribeTrackInfo, resolveArtworkUrl,
    ...(deps.createImage ? { createImage: deps.createImage } : {}),
    ...(deps.toastIcyDebounceMs != null ? { icyDebounceMs: deps.toastIcyDebounceMs } : {}),
  });
  // Shows & Presets (show upgrade phase 3): its own subsection, before the Track toast.
  const shows = createShows({
    el, selectField, checkField, listen, extras, getSettings, saveSettings, setTimer, clearTimer, clock,
    background, started, held: () => held, live, audible: deps.audible || live, music, announce: (text) => showToast(text), win,
    getTrackInfo, subscribeTrackInfo, random: deps.random,
    ...(deps.showsIcyDebounceMs != null ? { icyDebounceMs: deps.showsIcyDebounceMs } : {}),
  });
  // The Conductor (show upgrade phase 4): build-ups and drops played by the
  // chosen layers together, through the combined flash guard.
  const clipShown = () => Boolean(clips?.showingClip);
  // One drop, one change per layer: the choreography's drop scene (it rolls
  // Effects and Overlays itself) or the Conductor's, never both.
  const drops = createDropLedger();
  const asked = (fn) => { try { return Boolean(fn()); } catch (_) { return false; } };
  const conductor = createConductor({
    mode: extras.visualizerConductorMode,
    layers: extras.visualizerConductorLayers,
    flashLedger: typeof flashRoom === 'function' ? flashRoom : null,
    staticBurst: () => Boolean(clips?.transitionIsStatic),
    isActive: (id, drop) => {
      // The drop's scene is the choreography's (or already the Conductor's):
      // its install rolls Effects and Overlays, so they stay out too.
      const owned = drops.owned(drop?.dropCount);
      switch (id) {
        case 'scenes': {
          if (owned || !scenesOn() || clipShown()) return false;
          const dwell = typeof sceneDwell === 'function' ? Number(sceneDwell()) : Number.POSITIVE_INFINITY;
          return !(dwell < DROP_MIN_DWELL_S); // a scene that changed lately stays, as the shuffle's own drop
        }
        case 'clips': return Boolean(clips && clips.mode !== 'scenes' && (clips.mode !== 'mix' || clips.visible));
        // Only what the shuffle changes: never a hand set or Favourites only.
        case 'overlays': return !owned && Boolean(overlaysOn()) && asked(overlayShuffleOn) && !asked(favouritesOnly);
        case 'fx': return !owned && Boolean(fxOn()) && asked(fxShuffleOn) && !asked(favouritesOnly);
        case 'model3d': return Boolean(model3d?.on);
        default: return false;
      }
    },
    fire: {
      scenes: (drop) => {
        if (typeof dropScene !== 'function') return step(1);
        const shown = dropScene(drop) === true;
        if (shown) drops.claim(drop?.dropCount, 'conductor');
        return shown;
      },
      clips: (drop) => (typeof clips?.nextClip === 'function' ? clips.nextClip(drop) : clips?.next()),
      overlays: (drop) => { const ok = newOverlays(drop); if (ok !== false) drops.note(drop?.dropCount, 'overlays'); return ok; },
      fx: (drop) => { const ok = newFx(drop); if (ok !== false) drops.note(drop?.dropCount, 'fx'); return ok; },
      model3d: (drop) => model3d?.next(drop),
    },
  });
  clips?.setConductor?.(conductor);
  model3d?.setConductor?.(conductor);
  const conductorPanel = createConductorPanel({
    el, selectField, checkField, listen, conductor, save: (partial) => saveSettings(partial),
  });
  // Beat & Music Controls (music-controls.js): a subsection here, so the panel keeps its sections.
  const musicControls = createMusicControls({
    el, selectField, listen, extras, saveSettings, clock, reactor: deps.reactor || (() => null),
    shown: () => Boolean(panel && !panel.hidden && !part.body.hidden && !background()), announce: (text) => showToast(text),
  });
  part.body.append(musicControls.node, conductorPanel.node, shows.controls.node, trackToast.controls.node);

  const quantizer = createVjQuantizer({
    mode: quantize,
    clock,
    onFire: () => {
      disarmQueue();
      if (toastQueued) hideToast();
    },
  });

  /* ---- Showing the state ---- */
  function showChoices() {
    hudField.select.value = String(hudAutoHide);
    dblField.box.checked = dblClick;
    keysField.box.checked = vjKeys;
    quantizeField.select.value = quantize;
    quantizeField.select.disabled = !vjKeys;
    showSummary();
    showSheetStatus();
  }
  function showSummary() {
    summarize(VISUALIZER_VJ_SECTION, held ? 'Hold on' : (vjKeys ? 'Keys on' : 'Keys off'));
  }
  function showSheetStatus() {
    const text = VJ_TEXT.status(held, quantize, vjKeys);
    if (sheetStatus.textContent !== text) sheetStatus.textContent = text;
  }
  function showHold() {
    const pressed = held ? 'true' : 'false';
    holdButton.setAttribute('aria-pressed', pressed);
    holdToggle.setAttribute('aria-pressed', pressed);
    holdButton.classList?.[held ? 'add' : 'remove']('viz-vj-active');
    badge.hidden = !held || background();
    showSummary();
    showSheetStatus();
  }
  function showFullscreen() {
    const pressed = fullscreen ? 'true' : 'false';
    const label = fullscreen ? VJ_TEXT.exitFullscreen : VJ_TEXT.fullscreen;
    fullscreenButton.setAttribute('aria-pressed', pressed);
    fullscreenButton.setAttribute('aria-label', label);
    fullscreenButton.setAttribute('title', label);
    fullscreenAction.setAttribute('aria-pressed', pressed);
    if (fullscreenAction.textContent !== label) fullscreenAction.textContent = label;
  }

  /* ---- Toast ---- */
  function hideToast() {
    if (toastTimer) clearTimer(toastTimer);
    toastTimer = 0;
    toastQueued = false;
    toast.hidden = true;
  }
  function showToast(text, { sticky = false } = {}) {
    if (destroyed || background()) return;
    if (toastTimer) clearTimer(toastTimer);
    toastTimer = 0;
    stats.toasts += 1;
    toast.textContent = text;
    toast.hidden = false;
    toastQueued = sticky;
    if (!sticky) toastTimer = setTimer(() => { toastTimer = 0; toast.hidden = true; }, VJ_TOAST_MS);
  }

  /* ---- Fullscreen ---- */
  const nativeElement = () => (doc && doc.fullscreenElement) || null;
  function exitNative() {
    if (nativeElement() === stage && typeof doc?.exitFullscreen === 'function') {
      try { doc.exitFullscreen()?.catch?.(() => {}); } catch (_) {}
    }
  }
  function setFullscreen(on) {
    if (destroyed && on) return;
    if (on && background()) return;
    if (on === fullscreen) return;
    fullscreen = on;
    stage.classList?.[on ? 'add' : 'remove']('viz-fullscreen');
    if (on) {
      if (typeof stage.requestFullscreen === 'function' && !nativeElement()) {
        try {
          const asked = stage.requestFullscreen();
          asked?.then?.(() => {
            // Left or destroyed while requestFullscreen was still in flight.
            if (destroyed || !fullscreen) {
              nativeActive = false;
              exitNative();
            }
          }, () => {
            nativeActive = false; // the class alone fills the window
          });
        } catch (_) {
          nativeActive = false;
        }
      }
    } else {
      nativeActive = false;
      exitNative();
    }
    showFullscreen();
    if (!destroyed) hud?.wake?.();
  }
  /** Fullscreen left by the browser (Esc, F11, another window): the class goes too. */
  function onFullscreenChange() {
    if (destroyed) return;
    const element = nativeElement();
    if (element === stage) {
      nativeActive = true;
      if (!fullscreen) {
        fullscreen = true;
        stage.classList?.add('viz-fullscreen');
        showFullscreen();
      }
      return;
    }
    if (nativeActive) {
      nativeActive = false;
      if (fullscreen) {
        fullscreen = false;
        stage.classList?.remove('viz-fullscreen');
        showFullscreen();
      }
    }
  }

  /* ---- Hold ---- */
  function setHold(on, { announce = true } = {}) {
    if (on === held) return;
    held = on;
    if (on) {
      conductor.cancel();
      clips?.cancelAutomatic?.(); // a cut the bar or a drop asked for; Next pressed by hand stays
      model3d?.cancelAutomatic?.();
    }
    shows.setHeld(on);
    showHold();
    try { onHoldChange?.(on); } catch (_) {}
    if (announce) showToast(on ? VJ_TEXT.holdOn : VJ_TEXT.holdOff);
  }

  /* ---- The shortcut list ---- */
  function setSheetOpen(open) {
    if (open && background()) return;
    if (open === sheetOpen) return;
    sheetOpen = open;
    sheet.hidden = !open;
    sheetAction.setAttribute('aria-expanded', open ? 'true' : 'false');
    showSheetStatus();
    if (open) {
      sheetReturn = doc?.activeElement || null;
      try { sheetClose.focus?.(); } catch (_) {}
    } else {
      const back = sheetReturn;
      sheetReturn = null;
      if (back && back !== doc?.body && sheet.contains?.(doc?.activeElement)) {
        try { back.focus?.(); } catch (_) {}
      }
    }
  }

  /* ---- Snapshot ---- */
  function requestSnapshot() {
    if (destroyed || snapshotPending) return;
    snapshotPending = true;
    if (!snapshotTimer) {
      snapshotTimer = setTimer(() => {
        snapshotTimer = 0;
        if (snapshotPending) capture();
      }, VJ_SNAPSHOT_WAIT_MS);
    }
    // Redraw the 3D WebGL canvas on still/paused frames too (no preserveDrawingBuffer).
    if (model3d?.on && typeof model3d.redraw === 'function') {
      try { model3d.redraw(); } catch (_) {}
    }
    if (snapshotPending) try { wake(); } catch (_) {}
  }
  function capture() {
    snapshotPending = false;
    if (snapshotTimer) clearTimer(snapshotTimer);
    snapshotTimer = 0;
    let out = null;
    try {
      out = composeSnapshot(snapshotLayers({
        canvas, fade, overlayCanvas, model3dCanvas: model3d?.canvas || null, model3dBlend: model3d?.blendMode || '',
      }), { width: canvas?.width, height: canvas?.height, createCanvas: () => doc.createElement('canvas') });
    } catch (_) {
      out = null;
    }
    if (!out) {
      stats.snapshotFailures += 1;
      showToast(VJ_TEXT.snapshotFailed);
      return false;
    }
    let name = snapshotFileName();
    try { name = snapshotFileName(new Date(now())); } catch (_) {}
    Promise.resolve()
      .then(() => saveSnapshot(out, name))
      .then((ok) => {
        if (ok === false) throw new Error('not saved');
        stats.snapshots += 1;
        showToast(VJ_TEXT.snapshotSaved);
      })
      .catch(() => {
        stats.snapshotFailures += 1;
        showToast(VJ_TEXT.snapshotFailed);
      });
    return true;
  }

  /* ---- Queued shortcuts ---- */
  function disarmQueue() {
    if (queueTimer) clearTimer(queueTimer);
    queueTimer = 0;
  }
  function readMusic() {
    try { return music(); } catch (_) { return null; }
  }
  /** Run `run` for layer `slot` now or on the next beat / downbeat. */
  function queueAction(slot, label, run) {
    const reading = readMusic();
    if (quantizer.mode === 'immediate' || !vjCanWait(reading, live())) {
      run();
      return 'fired';
    }
    quantizer.request(slot, run, { label, nowMs: clock(), music: reading });
    if (!queueTimer) {
      queueTimer = setTimer(() => {
        queueTimer = 0;
        quantizer.flush();
      }, VJ_QUANTIZE_WAIT_MS + 50);
    }
    showToast(VJ_TEXT.queued(label, quantizer.mode), { sticky: true });
    wake();
    return 'queued';
  }

  /** One shortcut (also the panel's and the HUD's buttons). */
  function perform(action) {
    switch (action) {
      case 'fullscreen': setFullscreen(!fullscreen); return true;
      case 'hold': setHold(!held); return true;
      case 'snapshot': requestSnapshot(); return true;
      case 'sheet': setSheetOpen(!sheetOpen); return true;
      case 'tapTempo': musicControls.tap({ announceIt: true }); return true;
      case 'tapBeat': musicControls.beatOne({ announceIt: true }); return true;
      case 'prev':
      case 'next': {
        const by = action === 'prev' ? -1 : 1;
        queueAction('scene', VJ_ACTION_LABELS[action], () => step(by));
        return true;
      }
      case 'clip':
        if (!clips || clips.mode === 'scenes') { showToast(VJ_TEXT.clipsOff); return true; }
        // A new clip in Clips, Mix and Blend alike (the HUD's Next stays the picture's).
        queueAction('clip', VJ_ACTION_LABELS.clip, () => {
          const changed = typeof clips.nextClip === 'function' ? clips.nextClip() : clips.next();
          if (changed === false) showToast(VJ_TEXT.noClip);
        });
        return true;
      case 'overlays':
        if (!overlaysOn()) { showToast(VJ_TEXT.overlaysOff); return true; }
        queueAction('overlays', VJ_ACTION_LABELS.overlays, () => newOverlays());
        return true;
      case 'fx':
        if (!fxOn()) { showToast(VJ_TEXT.fxOff); return true; }
        queueAction('fx', VJ_ACTION_LABELS.fx, () => newFx());
        return true;
      case 'model3d':
        if (!model3d?.on) { showToast(VJ_TEXT.model3dOff); return true; }
        queueAction('model3d', VJ_ACTION_LABELS.model3d, () => model3d.next());
        return true;
      default:
        return false;
    }
  }

  function onKey(event) {
    if (destroyed || !event || event.defaultPrevented || event.isComposing) return;
    if (background() || !started()) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const action = vjKeyAction(event);
    if (!action) return;
    const target = event.target || null;
    if (isEditableTarget(target) || appDialogOpen(doc)) return;
    if (action === 'escape') {
      if (event.repeat) return;
      // The shortcut list first, then the panel, then fullscreen.
      if (sheetOpen) setSheetOpen(false);
      else if (closePanel?.()) { /* closed by the tab */ }
      else if (fullscreen) setFullscreen(false);
      else return;
      event.preventDefault?.();
      return;
    }
    if (!vjKeys) return;
    if (action === 'hold' && isInteractiveTarget(target)) return;
    // Left / Right in the panel, a tab bar, a slider or a list move there.
    if ((action === 'prev' || action === 'next') && target && (panel?.contains?.(target) || ownsArrowKeys(target))) return;
    event.preventDefault?.();
    if (event.repeat && action !== 'prev' && action !== 'next') return;
    perform(action);
  }

  function chromeTarget(target) {
    if (!target || target === stage) return false;
    try {
      if (typeof target.closest === 'function' && target.closest(CHROME_SELECTOR)) return true;
    } catch (_) {}
    let others = [];
    try { others = chrome() || []; } catch (_) {}
    for (const node of [hud?.element, panel, sheet, toast, ...others]) {
      if (node && (node === target || node.contains?.(target))) return true;
    }
    return isInteractiveTarget(target) || isEditableTarget(target);
  }
  function onDoubleClick(event) {
    if (destroyed || !dblClick || background() || !started()) return;
    if (chromeTarget(event?.target)) return;
    event?.preventDefault?.();
    setFullscreen(!fullscreen);
  }

  /* ---- Settings ---- */
  function applySettings(more = {}) {
    const nextHide = normalizeVisualizerHudAutoHide(more.visualizerHudAutoHide);
    if (nextHide !== hudAutoHide) {
      hudAutoHide = nextHide;
      hud?.setFadeMs?.(hudAutoHide * 1000);
    }
    dblClick = more.visualizerDblClickFullscreen !== false;
    vjKeys = more.visualizerVjKeys !== false;
    if (!vjKeys) quantizer.flush();
    const nextQuantize = normalizeVisualizerVjQuantize(more.visualizerVjQuantize);
    if (nextQuantize !== quantize) {
      quantize = nextQuantize;
      quantizer.setMode(quantize);
    }
    showChoices();
    trackToast.applySettings(more);
    shows.applySettings(more);
    conductor.setMode(more.visualizerConductorMode);
    conductor.setLayers(more.visualizerConductorLayers);
    conductorPanel.render();
    musicControls.applySettings(more);
  }

  /* ---- Wiring ---- */
  listen(holdButton, 'click', () => setHold(!held));
  listen(fullscreenButton, 'click', () => setFullscreen(!fullscreen));
  listen(holdToggle, 'click', () => setHold(!held));
  listen(fullscreenAction, 'click', () => setFullscreen(!fullscreen));
  listen(snapshotAction, 'click', () => requestSnapshot());
  listen(sheetAction, 'click', () => setSheetOpen(!sheetOpen));
  listen(sheetClose, 'click', () => setSheetOpen(false));
  listen(sheet, 'click', (event) => { if (event.target === sheet) setSheetOpen(false); });
  listen(stage, 'dblclick', onDoubleClick);
  listen(hudField.select, 'change', () => {
    hudAutoHide = normalizeVisualizerHudAutoHide(hudField.select.value);
    hud?.setFadeMs?.(hudAutoHide * 1000);
    showChoices();
    saveSettings({ visualizerHudAutoHide: hudAutoHide });
  });
  listen(dblField.box, 'change', () => {
    dblClick = dblField.box.checked === true;
    saveSettings({ visualizerDblClickFullscreen: dblClick });
  });
  listen(keysField.box, 'change', () => {
    vjKeys = keysField.box.checked === true;
    if (!vjKeys) quantizer.flush();
    showChoices();
    saveSettings({ visualizerVjKeys: vjKeys });
  });
  listen(quantizeField.select, 'change', () => {
    quantize = normalizeVisualizerVjQuantize(quantizeField.select.value);
    quantizer.setMode(quantize);
    showChoices();
    saveSettings({ visualizerVjQuantize: quantize });
  });
  if (typeof doc?.addEventListener === 'function') {
    listen(doc, 'keydown', onKey);
    listen(doc, 'fullscreenchange', onFullscreenChange);
  }

  if (hudAutoHide * 1000 !== hud?.fadeMs) hud?.setFadeMs?.(hudAutoHide * 1000);
  showChoices();
  showHold();
  showFullscreen();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (fullscreen) setFullscreen(false); // (the buttons are not woken)
    quantizer.clear();
    disarmQueue();
    hideToast();
    if (snapshotTimer) clearTimer(snapshotTimer);
    snapshotTimer = 0;
    snapshotPending = false;
    for (const [id, finish] of revokeTimers) {
      clearTimer(id);
      finish();
    }
    revokeTimers.clear();
    trackToast.destroy();
    shows.destroy();
    conductor.destroy();
    clips?.setConductor?.(null);
    model3d?.setConductor?.(null);
  }
  deps.cleanups?.push(destroy);

  return {
    section: part,
    buttons: { hold: holdButton, fullscreen: fullscreenButton },
    controls: {
      hudAutoHide: hudField.select,
      dblClick: dblField.box,
      vjKeys: keysField.box,
      quantize: quantizeField.select,
      hold: holdToggle,
      fullscreen: fullscreenAction,
      snapshot: snapshotAction,
      shortcuts: sheetAction,
      sheetClose,
    },
    toast,
    badge,
    sheet,
    elements: [toast, badge, sheet, trackToast.card],
    trackToast,
    shows,
    conductor,
    conductorPanel,
    musicControls,
    drops,
    quantizer,
    stats,
    perform,
    setHold,
    setFullscreen,
    setSheetOpen,
    requestSnapshot,
    applySettings,
    /** After each frame drawn (index.js draw): queued shortcuts step, and an
     *  asked-for snapshot is taken from this very frame. Returns `drawn`. */
    afterDraw(drawn) {
      if (destroyed) return drawn;
      if (drawn && snapshotPending) capture();
      trackToast.tick();
      shows.tick();
      musicControls.tick();
      if (conductor.mode !== 'off') {
        conductor.tick(readMusic(), {
          nowSec: clock() / 1000, live: live(), held, background: background(), started: started(), reducedMotion: reducedMotion(),
        });
      }
      if (quantizer.pending) {
        const reading = readMusic();
        const isLive = live();
        // After the frame's own work (a change is never made mid-draw).
        Promise.resolve().then(() => {
          if (!destroyed && quantizer.pending) quantizer.tick(reading, { live: isLive, nowMs: clock() });
        });
      }
      return drawn;
    },
    /** The Tuner hosts the picture (or gives it back): no fullscreen, list,
     *  badge or toast there, and nothing queued is kept. */
    setBackground(on) {
      if (on) {
        setFullscreen(false);
        setSheetOpen(false);
        hideToast();
        quantizer.clear();
        disarmQueue();
      }
      badge.hidden = !held || on;
      if (on) conductor.cancel();
      trackToast.setBackground(on);
      shows.setBackground(on);
    },
    /** Motion paused (notice reopened): clear queued shortcuts, toast and Track Toast. */
    suspend() {
      hideToast();
      quantizer.clear();
      disarmQueue();
      trackToast.suspend();
      shows.suspend();
      conductor.cancel();
    },
    /** Another item or song (index.js): no drop of the last one carries over. */
    onSourceChange() {
      conductor.reset();
      drops.reset();
    },
    get held() { return held; },
    get fullscreen() { return fullscreen; },
    get sheetOpen() { return sheetOpen; },
    get snapshotPending() { return snapshotPending; },
    get hudAutoHide() { return hudAutoHide; },
    get dblClick() { return dblClick; },
    get vjKeys() { return vjKeys; },
    get quantize() { return quantize; },
    destroy,
  };
}
