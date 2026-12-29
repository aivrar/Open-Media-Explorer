import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createAudioSignal } from '../src/lib/audio-signal.js';
import { normalizeSettings } from '../src/lib/state.js';
import {
  DEFAULT_VISUALIZER_HUD_AUTO_HIDE, DEFAULT_VISUALIZER_VJ_QUANTIZE, VISUALIZER_HUD_AUTO_HIDE_OPTIONS, VISUALIZER_PANEL_SECTIONS,
  VISUALIZER_VJ_QUANTIZE_OPTIONS, VISUALIZER_VJ_SECTION, normalizeVisualizerExtras, normalizeVisualizerFolded,
  normalizeVisualizerHudAutoHide, normalizeVisualizerVjQuantize,
} from '../src/lib/visualizer-settings.js';
import { HUD_FADE_MS, createHud } from '../src/visualizer/hud.js';
import {
  VJ_ACTION_LABELS, VJ_HUD_AUTO_HIDE_CHOICES, VJ_QUANTIZE_CHOICES, VJ_QUANTIZE_WAIT_MS, VJ_SHORTCUTS, VJ_SLOTS, VJ_SNAPSHOT_REVOKE_MS, VJ_SNAPSHOT_WAIT_MS,
  VJ_TEXT, VJ_TOAST_MS, appDialogOpen, composeSnapshot, createVjControls, createVjQuantizer, isEditableTarget, isInteractiveTarget,
  layerAlpha, saveCanvasPng, snapshotFileName, snapshotLayers, vjCanWait, vjKeyAction,
} from '../src/visualizer/vj-controls.js';
import { mountVisualizer } from '../src/visualizer/index.js';
import { createFlashLedger } from '../src/visualizer/flash-limiter.js';
import { LOOP_MODES } from '../src/visualizer/loop.js';
import { COMPILE_POLL_MS } from '../src/visualizer/scene-renderer.js';
import { SCENES } from '../src/visualizer/scenes.js';
import { seededRandom } from '../src/visualizer/shuffle.js';
import { createClockHarness, fakeAnalyser } from './helpers/signal-harness.js';
import {
  FakeGL, FakeNodeEl, fakeDocWithElements, fakeMotion, fakeResizeObserverWin, settle,
} from './helpers/visualizer-fakes.js';

/* Phase 1 of the show upgrade (docs/VISUALIZER_SHOW_IDEAS.md 1.1 and 1.4):
   Stage & VJ Controls (vj-controls.js). Full screen, the VJ keys and their
   beat quantizer, Hold, the PNG snapshot, the shortcut list and the panel
   section; the settings behind them. No GPU; fake clocks. */

const BRITISH_RE = /colour|favourite|centre|grey|licence/i;
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lines = (file) => (read(file).match(/\n/g) || []).length;
const click = (node) => node.dispatchEvent(new Event('click'));
const change = (node, value) => {
  if (typeof value === 'boolean') node.checked = value;
  else node.value = value;
  node.dispatchEvent(new Event('change'));
};
/** An event as if it came from `target` (bubbled up to where it is heard). */
const fromTarget = (name, target) => {
  const event = new Event(name);
  Object.defineProperty(event, 'target', { value: target });
  return event;
};
const beatAt = (beats, beatInBar, extra = {}) => ({
  live: true, confidence: 0.9, beats, beatInBar, ...extra,
});

/* ---------------- Settings ---------------- */

test('settings: defaults keep the earlier behavior (3 s, double click and keys on, next downbeat)', () => {
  const extras = normalizeVisualizerExtras({});
  assert.equal(extras.visualizerHudAutoHide, 3);
  assert.equal(DEFAULT_VISUALIZER_HUD_AUTO_HIDE * 1000, HUD_FADE_MS, 'the same 3 s as before');
  assert.equal(extras.visualizerDblClickFullscreen, true);
  assert.equal(extras.visualizerVjKeys, true);
  assert.equal(extras.visualizerVjQuantize, 'downbeat');
  assert.equal(DEFAULT_VISUALIZER_VJ_QUANTIZE, 'downbeat');
  assert.deepEqual([...VISUALIZER_HUD_AUTO_HIDE_OPTIONS], [0, 2, 3, 5]);
  assert.deepEqual([...VISUALIZER_VJ_QUANTIZE_OPTIONS], ['immediate', 'beat', 'downbeat']);
  // A profile from an earlier release (none of the fields): the defaults.
  const older = normalizeSettings({ visualizerShuffle: true, visualizerFolded: ['picture'] });
  assert.deepEqual(
    [older.visualizerHudAutoHide, older.visualizerDblClickFullscreen, older.visualizerVjKeys, older.visualizerVjQuantize],
    [3, true, true, 'downbeat'],
  );
});

test('settings: checked values; only an explicit false turns the switches off', () => {
  for (const [input, expected] of [[0, 0], ['0', 0], [2, 2], ['2', 2], [3, 3], [5, 5], ['5', 5], [4, 3], [-1, 3], [null, 3],
    [undefined, 3], ['', 3], [true, 3], [false, 3], ['never', 3], [Number.NaN, 3]]) {
    assert.equal(normalizeVisualizerHudAutoHide(input), expected, `${String(input)}`);
    assert.equal(normalizeVisualizerExtras({ visualizerHudAutoHide: input }).visualizerHudAutoHide, expected);
  }
  for (const [input, expected] of [['immediate', 'immediate'], ['beat', 'beat'], ['downbeat', 'downbeat'], ['bar', 'downbeat'], [null, 'downbeat'], [1, 'downbeat']]) {
    assert.equal(normalizeVisualizerVjQuantize(input), expected);
    assert.equal(normalizeVisualizerExtras({ visualizerVjQuantize: input }).visualizerVjQuantize, expected);
  }
  for (const [input, expected] of [[false, false], [true, true], ['false', true], [0, true], [null, true]]) {
    assert.equal(normalizeVisualizerExtras({ visualizerDblClickFullscreen: input }).visualizerDblClickFullscreen, expected);
    assert.equal(normalizeVisualizerExtras({ visualizerVjKeys: input }).visualizerVjKeys, expected);
  }
  const kept = normalizeSettings({
    visualizerHudAutoHide: 0, visualizerDblClickFullscreen: false, visualizerVjKeys: false, visualizerVjQuantize: 'beat',
  });
  assert.deepEqual(
    [kept.visualizerHudAutoHide, kept.visualizerDblClickFullscreen, kept.visualizerVjKeys, kept.visualizerVjQuantize],
    [0, false, false, 'beat'],
  );
});

test('settings: the new section folds (visualizerFolded keeps "vj", last), the panel section list is unchanged', () => {
  assert.equal(VISUALIZER_VJ_SECTION, 'vj');
  assert.deepEqual(normalizeVisualizerFolded(['vj', 'picture', 'nope']), ['picture', 'vj']);
  assert.deepEqual(normalizeVisualizerExtras({ visualizerFolded: ['vj'] }).visualizerFolded, ['vj']);
  assert.equal(VISUALIZER_PANEL_SECTIONS.includes('vj'), false, 'the older list stays as it was');
});

/* ---------------- The quantizer ---------------- */

test('quantizer: Immediate runs at once', () => {
  const quantizer = createVjQuantizer({ mode: 'immediate', clock: () => 0 });
  let runs = 0;
  assert.equal(quantizer.request('scene', () => { runs += 1; }), 'fired');
  assert.equal(runs, 1);
  assert.equal(quantizer.pending, 0);
  assert.equal(createVjQuantizer({ mode: 'odd' }).mode, 'downbeat', 'an unknown mode reads as the default');
});

test('quantizer: Next beat fires when the whole beat count goes up, not before', () => {
  const quantizer = createVjQuantizer({ mode: 'beat', clock: () => 0 });
  let runs = 0;
  assert.equal(quantizer.request('scene', () => { runs += 1; }, { nowMs: 0 }), 'queued');
  assert.equal(quantizer.tick(beatAt(4.2, 1), { nowMs: 10 }), 0, 'the first frame only notes the beat');
  assert.equal(quantizer.tick(beatAt(4.9, 1), { nowMs: 20 }), 0);
  assert.equal(runs, 0);
  assert.equal(quantizer.tick(beatAt(5.01, 2), { nowMs: 30 }), 1);
  assert.equal(runs, 1);
  assert.equal(quantizer.pending, 0);
  assert.equal(quantizer.tick(beatAt(6, 3), { nowMs: 40 }), 0, 'nothing more');
});

test('quantizer: Next downbeat fires when the beat in the bar comes round to 1 (or every 4 beats without it)', () => {
  const quantizer = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
  let runs = 0;
  quantizer.request('fx', () => { runs += 1; }, { nowMs: 0 });
  quantizer.tick(beatAt(8.5, 1), { nowMs: 1 }); // asked during beat 1: the next bar's 1
  for (const [beats, inBar] of [[9, 2], [10, 3], [11, 4]]) {
    assert.equal(quantizer.tick(beatAt(beats, inBar), { nowMs: 2 }), 0, `beat ${inBar}`);
  }
  assert.equal(runs, 0);
  assert.equal(quantizer.tick(beatAt(12, 1), { nowMs: 3 }), 1);
  assert.equal(runs, 1);
  // Without beatInBar: every 4 beats of the count.
  quantizer.request('fx', () => { runs += 1; }, { nowMs: 10 });
  quantizer.tick(beatAt(13.5, undefined), { nowMs: 11 });
  for (const beats of [14, 15]) assert.equal(quantizer.tick(beatAt(beats, undefined), { nowMs: 12 }), 0);
  assert.equal(quantizer.tick(beatAt(16, undefined), { nowMs: 13 }), 1);
  assert.equal(runs, 2);
});

test('quantizer: one action per layer (the latest wins), different layers fire together on the same beat, in layer order', () => {
  const quantizer = createVjQuantizer({ mode: 'beat', clock: () => 0 });
  const ran = [];
  let fired = null;
  const withFire = createVjQuantizer({ mode: 'beat', clock: () => 0, onFire: (slots) => { fired = slots; } });
  for (const q of [quantizer, withFire]) {
    q.request('fx', () => ran.push('fx'), { label: 'New effects', nowMs: 0 });
    q.request('scene', () => ran.push('scene A'), { nowMs: 0 });
    q.request('model3d', () => ran.push('model3d'), { nowMs: 0 });
    q.request('scene', () => ran.push('scene B'), { nowMs: 0 });
  }
  assert.equal(quantizer.pending, 3);
  assert.equal(quantizer.stats.replaced, 1);
  assert.deepEqual(quantizer.slots.sort(), ['fx', 'model3d', 'scene']);
  quantizer.tick(beatAt(1.5, 2), { nowMs: 1 });
  assert.equal(quantizer.tick(beatAt(2, 3), { nowMs: 2 }), 3, 'all three on the same beat');
  assert.deepEqual(ran, ['scene B', 'fx', 'model3d'], 'the layers in order, the replaced one never');
  assert.deepEqual(VJ_SLOTS, ['scene', 'clip', 'overlays', 'fx', 'model3d']);
  withFire.flush();
  assert.deepEqual(fired, ['scene', 'fx', 'model3d']);
  // One failing action does not stop the others.
  const sturdy = createVjQuantizer({ mode: 'beat', clock: () => 0 });
  let after = 0;
  sturdy.request('scene', () => { throw new Error('boom'); });
  sturdy.request('fx', () => { after += 1; });
  assert.equal(sturdy.flush(), 2);
  assert.equal(after, 1);
});

test('quantizer: never hangs: no music, not live, no confident beat or no beat count fires at once; at most VJ_QUANTIZE_WAIT_MS; clear drops', () => {
  assert.equal(vjCanWait(beatAt(1, 1)), true);
  for (const [music, live] of [[null, true], [beatAt(1, 1), false], [beatAt(1, 1, { confidence: 0 }), true],
    [beatAt(Number.NaN, 1), true], [beatAt(1, 1, { live: false }), true]]) {
    assert.equal(vjCanWait(music, live), false);
    const quantizer = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
    let runs = 0;
    quantizer.request('scene', () => { runs += 1; });
    assert.equal(quantizer.tick(music, { live, nowMs: 1 }), 1);
    assert.equal(runs, 1);
  }
  // The beat lost mid-wait (no new beat counted): flushed after the longest wait.
  const quantizer = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
  let runs = 0;
  quantizer.request('clip', () => { runs += 1; }, { nowMs: 0 });
  quantizer.tick(beatAt(3.1, 2), { nowMs: 100 });
  assert.equal(quantizer.tick(beatAt(3.2, 2), { nowMs: VJ_QUANTIZE_WAIT_MS - 1 }), 0);
  assert.equal(quantizer.tick(beatAt(3.3, 2), { nowMs: VJ_QUANTIZE_WAIT_MS }), 1);
  assert.equal(runs, 1);
  assert.equal(quantizer.stats.timedOut, 1);
  // Cleared: never run.
  quantizer.request('clip', () => { runs += 10; }, { nowMs: 0 });
  quantizer.clear();
  assert.equal(quantizer.pending, 0);
  quantizer.tick(null);
  assert.equal(runs, 1);
  // Switched to Immediate: what waits goes at once.
  quantizer.request('clip', () => { runs += 1; }, { nowMs: 0 });
  quantizer.setMode('immediate');
  assert.equal(runs, 2);
});

/* ---------------- Keys ---------------- */

test('keys: what each key asks for; text fields, buttons and app dialogs are told apart', () => {
  const cases = [
    [{ key: 'f' }, 'fullscreen'], [{ key: 'F' }, 'fullscreen'], [{ key: 'ArrowLeft' }, 'prev'], [{ key: 'ArrowRight' }, 'next'],
    [{ key: 'c' }, 'clip'], [{ key: 'o' }, 'overlays'], [{ key: 'X' }, 'fx'], [{ key: 'm' }, 'model3d'], [{ key: ' ' }, 'hold'],
    [{ key: 'Spacebar' }, 'hold'], [{ key: 'p' }, 'snapshot'], [{ key: '?' }, 'sheet'], [{ key: '/', shiftKey: true }, 'sheet'],
    [{ key: 't' }, 'tapTempo'], [{ key: 'T' }, 'tapTempo'], [{ key: 'b' }, 'tapBeat'], [{ key: 'B' }, 'tapBeat'],
    [{ key: '/' }, null], [{ key: 'Escape' }, 'escape'], [{ key: 'a' }, null], [{ key: 'Enter' }, null], [{}, null],
  ];
  for (const [event, action] of cases) assert.equal(vjKeyAction(event), action, JSON.stringify(event));
  for (const tag of ['input', 'textarea', 'select']) assert.equal(isEditableTarget(new FakeNodeEl(tag)), true, tag);
  const editable = new FakeNodeEl('div');
  editable.isContentEditable = true;
  assert.equal(isEditableTarget(editable), true);
  assert.equal(isEditableTarget(new FakeNodeEl('div')), false);
  assert.equal(isEditableTarget(null), false);
  for (const tag of ['button', 'a', 'summary']) assert.equal(isInteractiveTarget(new FakeNodeEl(tag)), true, tag);
  for (const role of ['button', 'checkbox', 'switch']) {
    const node = new FakeNodeEl('div');
    node.setAttribute('role', role);
    assert.equal(isInteractiveTarget(node), true, role);
  }
  assert.equal(isInteractiveTarget(new FakeNodeEl('canvas')), false);
  assert.equal(appDialogOpen({}), false, 'nothing to ask');
  const asked = [];
  assert.equal(appDialogOpen({ querySelector: (selector) => { asked.push(selector); return {}; } }), true);
  assert.match(asked[0], /\[role="dialog"\]:not\(\[hidden\]\):not\(\.viz-shortcuts\)/);
  assert.ok(asked[0].includes('dialog[open]'));
  assert.ok(asked[0].includes('.layout-popover'));
  assert.match(asked[0], /#eq-overlay:not\(\[hidden\]\)/);
  assert.match(asked[0], /#settings-modal:not\(\[hidden\]\)/);
  assert.match(asked[0], /#song-log-panel:not\(\[hidden\]\)/);
  assert.equal(appDialogOpen({ querySelector: () => null }), false);
});

/* ---------------- The snapshot ---------------- */

/** A canvas whose 2D context records what is drawn, in order. */
function recordingCanvas() {
  const calls = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    fillRect(...args) { calls.push(['fillRect', ctx.fillStyle, ...args]); },
    drawImage(source, ...args) { calls.push(['drawImage', source.name, ctx.globalAlpha, ...args]); },
  };
  return { width: 0, height: 0, calls, getContext: (kind) => (kind === '2d' ? ctx : null) };
}
const layerCanvas = (name, { width = 640, height = 360, hidden = false, opacity = '' } = {}) => ({
  name, width, height, hidden, style: { opacity },
});

test('snapshot: the file name, each layer\'s opacity, and only the canvases shown', () => {
  assert.equal(snapshotFileName(new Date(2026, 11, 7, 9, 5, 3)), 'open-media-explorer-visualizer-20261207-090503.png');
  assert.equal(layerAlpha({ style: { opacity: '' } }), 1);
  assert.equal(layerAlpha({ style: { opacity: '0.8' } }), 0.8);
  assert.equal(layerAlpha({ style: { opacity: '2' } }), 1);
  assert.equal(layerAlpha({ style: {} }), 1);
  assert.equal(layerAlpha({}), 1);
  const canvas = layerCanvas('scene', { opacity: '0.8' });
  const layers = snapshotLayers({
    canvas,
    fade: layerCanvas('fade', { hidden: true }),
    overlayCanvas: layerCanvas('overlays', { width: 0, height: 0 }),
    model3dCanvas: layerCanvas('model3d'),
  });
  assert.deepEqual(layers.map((layer) => [layer.name, layer.alpha]), [['scene', 0.8], ['model3d', 1]], 'hidden and empty ones left out');
  assert.deepEqual(snapshotLayers({ canvas, model3dCanvas: null }).map((layer) => layer.name), ['scene']);
});

test('snapshot: drawn over black in the picture\'s order (scene, cross-fade, overlays, 3D), each at its opacity', () => {
  const made = [];
  const layers = snapshotLayers({
    canvas: layerCanvas('scene', { opacity: '0.8' }),
    fade: layerCanvas('fade', { opacity: '0.5' }),
    overlayCanvas: layerCanvas('overlays'),
    model3dCanvas: layerCanvas('model3d', { opacity: '0.9' }),
  });
  const out = composeSnapshot(layers, { width: 640, height: 360, createCanvas: () => { const c = recordingCanvas(); made.push(c); return c; } });
  assert.equal(made.length, 1);
  assert.equal(out, made[0]);
  assert.deepEqual([out.width, out.height], [640, 360]);
  assert.deepEqual(out.calls, [
    ['fillRect', '#000000', 0, 0, 640, 360],
    ['drawImage', 'scene', 0.8, 0, 0, 640, 360],
    ['drawImage', 'fade', 0.5, 0, 0, 640, 360],
    ['drawImage', 'overlays', 1, 0, 0, 640, 360],
    ['drawImage', 'model3d', 0.9, 0, 0, 640, 360],
  ]);
  assert.equal(composeSnapshot([], { width: 640, height: 360, createCanvas: recordingCanvas }), null, 'nothing drawn: none');
  assert.equal(composeSnapshot(layers, { width: 0, height: 360, createCanvas: recordingCanvas }), null);
});

test('snapshot: saved as a PNG download (toBlob, the object URL given back; toDataURL where there is no toBlob)', async () => {
  const h = createClockHarness();
  const links = [];
  const body = { appendChild: (node) => node };
  const doc = {
    body,
    createElement: (tag) => {
      const link = { tag, clicks: 0, style: {}, click() { this.clicks += 1; }, remove() { this.removed = true; } };
      links.push(link);
      return link;
    },
  };
  const revoked = [];
  const win = { URL: { createObjectURL: () => 'blob:snap', revokeObjectURL: (url) => revoked.push(url) } };
  const blobCanvas = { toBlob: (done, type) => { assert.equal(type, 'image/png'); done({ size: 10 }); } };
  assert.equal(await saveCanvasPng(blobCanvas, 'a.png', { doc, win, setTimer: h.io.setTimer }), true);
  assert.deepEqual([links[0].tag, links[0].href, links[0].download, links[0].clicks, links[0].removed], ['a', 'blob:snap', 'a.png', 1, true]);
  assert.deepEqual(revoked, [], 'kept until the download has it');
  h.run(1000);
  assert.deepEqual(revoked, [], 'still alive at 1 s for WebView2 download manager');
  assert.equal(VJ_SNAPSHOT_REVOKE_MS, 4000);
  h.run(VJ_SNAPSHOT_REVOKE_MS - 1000);
  assert.deepEqual(revoked, ['blob:snap']);
  // createObjectURL throwing inside toBlob callback resolves false cleanly.
  const throwingUrls = { URL: { createObjectURL: () => { throw new Error('oom'); }, revokeObjectURL: () => {} } };
  assert.equal(await saveCanvasPng(blobCanvas, 'e.png', { doc, win: throwingUrls, setTimer: h.io.setTimer }), false);
  // Tainted canvas (SecurityError on toBlob / toDataURL) resolves false cleanly.
  const tainted = { toBlob: () => { throw new DOMException('tainted', 'SecurityError'); } };
  assert.equal(await saveCanvasPng(tainted, 'tainted.png', { doc, win, setTimer: h.io.setTimer }), false);
  // Failed DOM click revokes the created blob URL instead of leaking it.
  const brokenDoc = { createElement: () => { throw new Error('dom fail'); } };
  const leaked = [];
  const leakWin = { URL: { createObjectURL: () => 'blob:fail', revokeObjectURL: (url) => leaked.push(url) } };
  assert.equal(await saveCanvasPng(blobCanvas, 'f.png', { doc: brokenDoc, win: leakWin, setTimer: h.io.setTimer }), false);
  assert.deepEqual(leaked, ['blob:fail']);
  const dataCanvas = { toDataURL: (type) => `data:${type};base64,AA==` };
  assert.equal(await saveCanvasPng(dataCanvas, 'b.png', { doc, win: {}, setTimer: h.io.setTimer }), true);
  assert.equal(links[1].href, 'data:image/png;base64,AA==');
  assert.equal(links[1].download, 'b.png');
  assert.equal(await saveCanvasPng({ toBlob: (done) => done(null) }, 'c.png', { doc, win, setTimer: h.io.setTimer }), false, 'no blob: not saved');
  assert.equal(await saveCanvasPng({}, 'd.png', { doc, win, setTimer: h.io.setTimer }), false, 'nothing to read: not saved');
});

/* ---------------- The HUD's delay ---------------- */

test('HUD: setFadeMs(0) keeps the buttons and pointer shown, another delay fades them then; the buttons stay the five', () => {
  const h = createClockHarness();
  const vis = fakeDocWithElements();
  const stage = new FakeNodeEl('div');
  const listen = (target, name, fn) => target.addEventListener(name, fn);
  const hud = createHud({
    doc: vis.doc, stage, listen, setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock,
  });
  assert.deepEqual(Object.keys(hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel']);
  assert.equal(HUD_FADE_MS, 3000);
  assert.equal(hud.fadeMs, HUD_FADE_MS);
  hud.setActive(true);
  hud.setFadeMs(0);
  assert.equal(hud.pending, false, 'no timer at all');
  h.run(20000);
  assert.equal(hud.faded, false);
  vis.press({ key: 'a' });
  assert.equal(hud.pending, false, 'a key arms nothing');
  hud.setFadeMs(2000);
  assert.equal(hud.pending, true);
  h.run(1950);
  assert.equal(hud.faded, false);
  h.run(100);
  assert.equal(hud.faded, true);
  assert.ok(stage.classList.contains('viz-hud-away'), 'the pointer hides with them');
  hud.setFadeMs(0);
  assert.equal(hud.faded, false, 'Never: shown again at once');
  assert.equal(stage.classList.contains('viz-hud-away'), false);
  for (const odd of ['soon', -5, null, undefined, false, true]) {
    hud.setFadeMs(0);
    hud.setFadeMs(odd);
    assert.equal(hud.fadeMs, HUD_FADE_MS, String(odd));
  }
  hud.destroy();
  assert.equal(hud.pending, false);
});

/* ---------------- The coordinator, on its own ---------------- */

function makeVj({
  settings = {}, music = null, live = true, started = true, background = false, clipMode = 'scenes', model3dOn = false,
  overlaysOn = false, fxOn = false, saveSnapshot = null,
} = {}) {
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
  const canvas = el('canvas', 'viz-canvas');
  canvas.width = 640;
  canvas.height = 360;
  const fade = el('canvas', 'viz-fade');
  fade.hidden = true;
  fade.width = 0;
  fade.height = 0;
  const overlayCanvas = el('canvas', 'viz-overlay');
  overlayCanvas.hidden = true;
  overlayCanvas.width = 0;
  overlayCanvas.height = 0;
  const state = {
    music, live, started, background, overlaysOn, fxOn, steps: [], overlays: 0, fx: 0, clipNexts: 0, models: 0, wakes: 0,
    saved: [], holds: [], summaries: [],
  };
  const clips = { mode: clipMode, next() { state.clipNexts += 1; return true; } };
  const model3d = { on: model3dOn, canvas: null, next() { state.models += 1; return Promise.resolve(true); } };
  const saves = [];
  const cleanups = [];
  const vj = createVjControls({
    doc, win: {}, stage, hud, panel, el, section, selectField, checkField, listen,
    summarize: (id, text) => state.summaries.push([id, text]),
    extras: normalizeVisualizerExtras(settings),
    saveSettings: (partial) => state.saved.push(partial),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock, cleanups,
    canvas, fade, overlayCanvas, clips, model3d,
    chrome: () => [],
    background: () => state.background,
    started: () => state.started,
    live: () => state.live,
    music: () => state.music,
    step: (by) => state.steps.push(by),
    overlaysOn: () => state.overlaysOn,
    newOverlays: () => { state.overlays += 1; },
    fxOn: () => state.fxOn,
    newFx: () => { state.fx += 1; },
    wake: () => { state.wakes += 1; },
    onHoldChange: (on) => state.holds.push(on),
    saveSnapshot: saveSnapshot || ((out, name) => { saves.push({ out, name }); return Promise.resolve(true); }),
    now: () => new Date(2026, 11, 7, 21, 30, 9).getTime(),
  });
  stage.append(...vj.elements);
  hud.setActive(true);
  return {
    h, vis, doc, stage, panel, hud, vj, state, clips, model3d, canvas, fade, overlayCanvas, saves, sections,
    press: (init) => vis.press(init),
    destroy() {
      for (const fn of cleanups) fn();
      hud.destroy();
      for (const remove of removers) remove();
    },
  };
}

test('coordinator: Hold and Fullscreen join the HUD (its five buttons untouched), the panel section holds the four settings and three actions', () => {
  const r = makeVj();
  const { vj, hud } = r;
  assert.deepEqual(Object.keys(hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel'], 'hud.buttons as before');
  assert.deepEqual(Object.keys(vj.buttons), ['hold', 'fullscreen']);
  for (const button of Object.values(vj.buttons)) {
    assert.ok(hud.element.children.includes(button), 'in the HUD');
    assert.match(button.className, /^viz-hud-btn viz-hud-/);
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    assert.ok(button.getAttribute('aria-label'));
    assert.match(button.textContent, /^[^\x00-\x7f]$/, 'a mark (written as an escape in the source)');
  }
  assert.deepEqual(r.sections.map(([id, part]) => [id, part.label]), [['vj', 'Stage & VJ Controls']]);
  const { controls } = vj;
  assert.deepEqual(controls.hudAutoHide.children.map((option) => [option.value, option.textContent]), [['0', 'Never'], ['2', '2 s'], ['3', '3 s (default)'], ['5', '5 s']]);
  assert.deepEqual(controls.quantize.children.map((option) => [option.value, option.textContent]), [['immediate', 'Immediate'], ['beat', 'Next beat'], ['downbeat', 'Next downbeat']]);
  assert.deepEqual([controls.hudAutoHide.value, controls.dblClick.checked, controls.vjKeys.checked, controls.quantize.value, controls.quantize.disabled], ['3', true, true, 'downbeat', false]);
  assert.deepEqual([controls.fullscreen.textContent, controls.snapshot.textContent, controls.shortcuts.textContent], ['Fullscreen', 'Snapshot (PNG)', 'Shortcuts (?)']);
  for (const button of [controls.hold, controls.fullscreen, controls.snapshot, controls.shortcuts]) assert.match(button.className, /^viz-btn /, 'the panel\'s button style');
  assert.deepEqual(r.state.summaries.at(-1), ['vj', 'Keys on']);
  r.destroy();
});

test('coordinator: the panel settings are saved and followed from outside; HUD auto-hide drives the HUD\'s delay; timing is disabled with the keys off', () => {
  const r = makeVj();
  const { vj, hud, state } = r;
  const { controls } = vj;
  change(controls.hudAutoHide, '0');
  assert.deepEqual(state.saved.at(-1), { visualizerHudAutoHide: 0 });
  assert.equal(hud.fadeMs, 0);
  r.h.run(10000);
  assert.equal(hud.faded, false, 'Never: kept shown');
  change(controls.hudAutoHide, '2');
  assert.equal(hud.fadeMs, 2000);
  r.h.run(2100);
  assert.equal(hud.faded, true);
  change(controls.dblClick, false);
  assert.deepEqual(state.saved.at(-1), { visualizerDblClickFullscreen: false });
  change(controls.vjKeys, false);
  assert.deepEqual(state.saved.at(-1), { visualizerVjKeys: false });
  assert.equal(controls.quantize.disabled, true);
  assert.deepEqual(state.summaries.at(-1), ['vj', 'Keys off']);
  change(controls.vjKeys, true);
  change(controls.quantize, 'beat');
  assert.deepEqual(state.saved.at(-1), { visualizerVjQuantize: 'beat' });
  assert.equal(vj.quantizer.mode, 'beat');
  // From outside (another window, a profile switch): followed, nothing saved back.
  const saves = state.saved.length;
  vj.applySettings(normalizeVisualizerExtras({
    visualizerHudAutoHide: 5, visualizerDblClickFullscreen: true, visualizerVjKeys: false, visualizerVjQuantize: 'immediate',
  }));
  assert.equal(state.saved.length, saves);
  assert.deepEqual([controls.hudAutoHide.value, controls.dblClick.checked, controls.vjKeys.checked, controls.quantize.value, controls.quantize.disabled], ['5', true, false, 'immediate', true]);
  assert.equal(hud.fadeMs, 5000);
  assert.deepEqual([vj.hudAutoHide, vj.dblClick, vj.vjKeys, vj.quantize, vj.quantizer.mode], [5, true, false, 'immediate', 'immediate']);
  r.destroy();
});

test('coordinator: fullscreen from F, the HUD button, the panel and a double click on the picture; never from a double click on the controls; Esc leaves it', () => {
  const r = makeVj();
  const { vj, stage } = r;
  const shown = () => [vj.fullscreen, stage.classList.contains('viz-fullscreen'), vj.buttons.fullscreen.getAttribute('aria-pressed')];
  assert.deepEqual(shown(), [false, false, 'false']);
  const pressed = r.press({ key: 'f' });
  assert.equal(pressed.prevented, true);
  assert.deepEqual(shown(), [true, true, 'true'], 'the class alone where requestFullscreen is not there');
  assert.equal(vj.buttons.fullscreen.getAttribute('aria-label'), 'Exit fullscreen');
  assert.equal(r.press({ key: 'Escape' }).prevented, true);
  assert.deepEqual(shown(), [false, false, 'false']);
  click(vj.buttons.fullscreen);
  assert.deepEqual(shown(), [true, true, 'true']);
  click(vj.buttons.fullscreen);
  assert.equal(vj.fullscreen, false);
  click(vj.controls.fullscreen);
  assert.equal(vj.fullscreen, true);
  assert.equal(vj.controls.fullscreen.textContent, 'Exit fullscreen');
  click(vj.controls.fullscreen);
  assert.equal(vj.fullscreen, false);
  // A double click on the picture.
  stage.dispatchEvent(new Event('dblclick'));
  assert.equal(vj.fullscreen, true);
  stage.dispatchEvent(new Event('dblclick'));
  assert.equal(vj.fullscreen, false);
  // On the HUD, the panel, the shortcut list or a control: not the picture's.
  const button = new FakeNodeEl('button');
  for (const target of [r.hud.element, r.hud.buttons.next, r.panel, vj.sheet, button, vj.controls.dblClick]) {
    stage.dispatchEvent(fromTarget('dblclick', target));
    assert.equal(vj.fullscreen, false, target.className || target.tagName);
  }
  const closest = new FakeNodeEl('span');
  closest.closest = (selector) => (selector.includes('.viz-notice') ? {} : null);
  stage.dispatchEvent(fromTarget('dblclick', closest));
  assert.equal(vj.fullscreen, false, 'inside the notice (closest)');
  // Double click switched off in the panel.
  change(vj.controls.dblClick, false);
  stage.dispatchEvent(new Event('dblclick'));
  assert.equal(vj.fullscreen, false);
  r.press({ key: 'f' });
  assert.equal(vj.fullscreen, true, 'F still works');
  r.destroy();
  assert.equal(stage.classList.contains('viz-fullscreen'), false, 'left on destroy');
});

test('coordinator: native fullscreen is asked of the stage, followed when the browser leaves it, and a refusal keeps the window-filling fallback', async () => {
  const r = makeVj();
  const { vj, stage, doc } = r;
  const fire = () => { for (const fn of [...(r.vis.listeners.get('fullscreenchange') || [])]) fn(new Event('fullscreenchange')); };
  let exits = 0;
  stage.requestFullscreen = () => { doc.fullscreenElement = stage; fire(); return Promise.resolve(); };
  doc.exitFullscreen = () => { exits += 1; doc.fullscreenElement = null; fire(); return Promise.resolve(); };
  r.press({ key: 'F' });
  assert.equal(doc.fullscreenElement, stage);
  assert.equal(vj.fullscreen, true);
  // The browser leaves it (its own Esc).
  doc.fullscreenElement = null;
  fire();
  assert.equal(vj.fullscreen, false);
  assert.equal(stage.classList.contains('viz-fullscreen'), false);
  assert.equal(vj.buttons.fullscreen.getAttribute('aria-pressed'), 'false');
  // Left by us: exitFullscreen.
  r.press({ key: 'f' });
  r.press({ key: 'f' });
  assert.equal(exits, 1);
  assert.equal(vj.fullscreen, false);
  // Refused (a test window, no user gesture): the class fills the window instead.
  stage.requestFullscreen = () => Promise.reject(new Error('not allowed'));
  r.press({ key: 'f' });
  await settle(() => false, 3);
  assert.equal(vj.fullscreen, true);
  assert.equal(stage.classList.contains('viz-fullscreen'), true);
  r.press({ key: 'Escape' });
  assert.equal(vj.fullscreen, false);
  // In full screen when the tab closes: left.
  stage.requestFullscreen = () => { doc.fullscreenElement = stage; fire(); return Promise.resolve(); };
  r.press({ key: 'f' });
  r.destroy();
  assert.equal(exits, 2, 'destroy leaves full screen');
  assert.equal(doc.fullscreenElement, null);
});

test('coordinator: the keys are left alone in text fields, with Ctrl / Alt / Meta, with an app dialog open, before the notice, in the background or switched off; Space leaves buttons theirs', () => {
  const r = makeVj({ overlaysOn: true });
  const { vj, state } = r;
  const count = () => state.overlays;
  for (const target of [new FakeNodeEl('input'), new FakeNodeEl('textarea'), new FakeNodeEl('select')]) {
    assert.equal(r.press({ key: 'o', target }).prevented, false);
  }
  for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) r.press({ key: 'o', [modifier]: true });
  r.press({ key: 'o', defaultPrevented: true });
  assert.equal(count(), 0);
  r.doc.querySelector = () => ({ id: 'settings-modal' });
  r.press({ key: 'o' });
  r.press({ key: 'f' });
  assert.equal(count(), 0);
  assert.equal(vj.fullscreen, false);
  r.doc.querySelector = () => null;
  state.started = false;
  r.press({ key: 'o' });
  state.started = true;
  state.background = true;
  r.press({ key: 'o' });
  state.background = false;
  assert.equal(count(), 0);
  r.press({ key: 'o' });
  assert.equal(count(), 1, 'now it is taken');
  // Switched off in the panel: none of them (Esc still leaves full screen).
  click(vj.buttons.fullscreen);
  change(vj.controls.vjKeys, false);
  for (const key of ['o', 'f', ' ', 'ArrowRight', '?', 'p']) assert.equal(r.press({ key }).prevented, false, key);
  assert.equal(count(), 1);
  assert.equal(vj.held, false);
  assert.equal(vj.fullscreen, true);
  r.press({ key: 'Escape' });
  assert.equal(vj.fullscreen, false, 'Esc works with the keys off');
  change(vj.controls.vjKeys, true);
  // Space on a button or switch: the button's.
  for (const target of [new FakeNodeEl('button'), Object.assign(new FakeNodeEl('div'), {}), new FakeNodeEl('a')]) {
    if (target.tagName === 'DIV') target.setAttribute('role', 'switch');
    assert.equal(r.press({ key: ' ', target }).prevented, false);
  }
  assert.equal(vj.held, false);
  assert.equal(r.press({ key: ' ' }).prevented, true);
  assert.equal(vj.held, true);
  // Left / Right inside the panel move through its controls.
  r.press({ key: 'ArrowRight', target: vj.controls.hold });
  assert.deepEqual(state.steps, []);
  for (const role of ['tab', 'slider', 'listbox', 'menuitem']) {
    const target = new FakeNodeEl('div');
    target.setAttribute('role', role);
    assert.equal(r.press({ key: 'ArrowLeft', target }).prevented, false, role);
  }
  assert.deepEqual(state.steps, [], 'the app tab bar keeps its arrows');
  r.press({ key: 'ArrowRight', target: new FakeNodeEl('button') });
  assert.deepEqual(state.steps, [1], 'a plain button does not');
  r.destroy();
});

test('coordinator: Hold from Space, the HUD and the panel button; pressed state, badge and status; manual actions still work while held', () => {
  const r = makeVj({ overlaysOn: true, fxOn: true, model3dOn: true, clipMode: 'clips' });
  const { vj, state } = r;
  const shown = () => [vj.held, vj.buttons.hold.getAttribute('aria-pressed'), vj.controls.hold.getAttribute('aria-pressed'), vj.badge.hidden];
  assert.deepEqual(shown(), [false, 'false', 'false', true]);
  r.press({ key: ' ' });
  assert.deepEqual(shown(), [true, 'true', 'true', false]);
  assert.deepEqual(state.holds, [true]);
  assert.equal(vj.toast.textContent, 'Hold on');
  assert.equal(vj.toast.hidden, false);
  assert.deepEqual(state.summaries.at(-1), ['vj', 'Hold on']);
  assert.equal(vj.badge.textContent, 'HOLD');
  assert.equal(vj.badge.getAttribute('aria-hidden'), 'true');
  r.h.run(VJ_TOAST_MS + 10);
  assert.equal(vj.toast.hidden, true, 'the toast goes by itself');
  // Manual actions while held (no beat to wait for: at once).
  for (const key of ['ArrowLeft', 'ArrowRight', 'c', 'o', 'x', 'm']) r.press({ key });
  assert.deepEqual([state.steps, state.clipNexts, state.overlays, state.fx, state.models], [[-1, 1], 1, 1, 1, 1]);
  click(vj.buttons.hold);
  assert.deepEqual(shown(), [false, 'false', 'false', true]);
  assert.deepEqual(state.holds, [true, false], 'released: the tab restarts its timers');
  click(vj.controls.hold);
  assert.equal(vj.held, true);
  // The Tuner hosts the picture: no badge there.
  state.background = true;
  vj.setBackground(true);
  assert.equal(vj.badge.hidden, true);
  state.background = false;
  vj.setBackground(false);
  assert.equal(vj.badge.hidden, false);
  r.destroy();
});

test('coordinator: a layer that is off says so instead of failing silently', () => {
  const r = makeVj({ settings: { visualizerHudAutoHide: 0 } });
  const { vj, state } = r;
  for (const [key, text] of [['c', 'Clip Scenes is off'], ['o', 'Overlays are off'], ['x', 'Effects are off'], ['m', '3D Overlays are off']]) {
    r.press({ key });
    assert.equal(vj.toast.textContent, text);
    assert.equal(vj.toast.hidden, false);
    assert.equal(vj.toast.getAttribute('role'), 'status');
  }
  assert.deepEqual([state.clipNexts, state.overlays, state.fx, state.models], [0, 0, 0, 0]);
  r.h.run(VJ_TOAST_MS + 10);
  assert.equal(vj.toast.hidden, true);
  assert.equal(r.h.pending(), 0, 'no timer left once it is gone');
  r.destroy();
});

test('coordinator: with a confident beat the shortcuts queue (a toast says so) and fire together on the next downbeat; the toast clears; a lost beat never leaves them stuck', async () => {
  const r = makeVj({ settings: { visualizerHudAutoHide: 0 }, music: beatAt(8.5, 1), overlaysOn: true, fxOn: true });
  const { vj, state } = r;
  r.press({ key: 'ArrowRight' });
  r.press({ key: 'o' });
  r.press({ key: 'x' });
  assert.deepEqual([state.steps, state.overlays, state.fx], [[], 0, 0], 'waiting');
  assert.equal(vj.quantizer.pending, 3);
  assert.equal(vj.toast.textContent, 'Queued: New effects (downbeat)');
  assert.equal(vj.toast.hidden, false);
  assert.ok(state.wakes > 0, 'a frame asked for');
  const frame = async (beats, inBar) => {
    state.music = beatAt(beats, inBar);
    vj.afterDraw(true);
    await settle(() => false, 2);
  };
  await frame(8.6, 1);
  await frame(9, 2);
  await frame(10, 3);
  await frame(11, 4);
  assert.deepEqual([state.steps, state.overlays, state.fx], [[], 0, 0]);
  await frame(12, 1);
  assert.deepEqual([state.steps, state.overlays, state.fx], [[1], 1, 1], 'all on the same downbeat');
  assert.equal(vj.toast.hidden, true, 'the queued toast cleared');
  assert.equal(r.h.pending(), 0, 'the safety timer is gone too');
  // Next beat.
  change(vj.controls.quantize, 'beat');
  r.press({ key: 'ArrowLeft' });
  await frame(12.5, 1);
  await frame(13, 2);
  assert.deepEqual(state.steps, [1, -1]);
  // The beat is lost mid-wait (no frames either): the safety timer fires it.
  r.press({ key: 'ArrowRight' });
  r.h.run(VJ_QUANTIZE_WAIT_MS + 60);
  assert.deepEqual(state.steps, [1, -1, 1]);
  // Silence (no confident beat): at once.
  state.music = beatAt(14, 3, { confidence: 0 });
  r.press({ key: 'ArrowRight' });
  assert.deepEqual(state.steps, [1, -1, 1, 1]);
  // Paused (not live): at once.
  state.music = beatAt(14, 3);
  state.live = false;
  r.press({ key: 'ArrowLeft' });
  assert.deepEqual(state.steps, [1, -1, 1, 1, -1]);
  // Immediate.
  state.live = true;
  change(vj.controls.quantize, 'immediate');
  r.press({ key: 'ArrowLeft' });
  assert.equal(state.steps.length, 6);
  assert.deepEqual(VJ_ACTION_LABELS, {
    prev: 'Previous scene', next: 'Next scene', clip: 'Next clip', overlays: 'New overlays', fx: 'New effects', model3d: 'Next 3D model',
  });
  r.destroy();
});

test('coordinator: P takes a snapshot on the next frame drawn, from the canvases only, named with the date; the button and the fallback timer too', async () => {
  const r = makeVj();
  const { vj, state, canvas } = r;
  canvas.style.opacity = '0.75';
  const model = new FakeNodeEl('canvas');
  model.width = 640;
  model.height = 360;
  r.model3d.canvas = model;
  r.press({ key: 'p' });
  assert.equal(vj.snapshotPending, true);
  assert.ok(state.wakes > 0, 'a frame asked for');
  vj.afterDraw(false);
  assert.equal(vj.snapshotPending, true, 'not from a frame that was not drawn');
  vj.afterDraw(true);
  assert.equal(vj.snapshotPending, false);
  await settle(() => r.saves.length > 0);
  assert.equal(r.saves.length, 1);
  const [{ out, name }] = r.saves;
  assert.equal(name, 'open-media-explorer-visualizer-20261207-213009.png');
  assert.deepEqual([out.width, out.height], [640, 360]);
  const ctx = out.getContext('2d');
  assert.equal(ctx.count('fillRect'), 1, 'black first');
  assert.equal(ctx.count('drawImage'), 2, 'the scene and the 3D overlay; nothing else');
  await settle(() => vj.toast.textContent === 'Snapshot saved');
  assert.equal(vj.toast.textContent, 'Snapshot saved');
  assert.equal(vj.stats.snapshots, 1);
  // The panel's button; no frame comes (a still picture): taken anyway.
  click(vj.controls.snapshot);
  r.h.run(VJ_SNAPSHOT_WAIT_MS + 5);
  await settle(() => r.saves.length > 1);
  assert.equal(r.saves.length, 2);
  r.destroy();
  // A save that fails says so.
  const failing = makeVj({ saveSnapshot: () => Promise.resolve(false) });
  failing.press({ key: 'p' });
  failing.vj.afterDraw(true);
  await settle(() => failing.vj.toast.textContent === VJ_TEXT.snapshotFailed);
  assert.equal(failing.vj.toast.textContent, 'The snapshot could not be saved');
  assert.equal(failing.vj.stats.snapshotFailures, 1);
  failing.destroy();
});

test('coordinator: the shortcut list opens with ? (and its button), lists every key with Hold and timing, closes with ?, Esc, Close or the backdrop; Esc closes it before leaving fullscreen', () => {
  const r = makeVj();
  const { vj } = r;
  const { sheet } = vj;
  assert.equal(sheet.hidden, true);
  assert.deepEqual([sheet.getAttribute('role'), sheet.getAttribute('aria-modal'), sheet.getAttribute('aria-label')], ['dialog', 'false', 'Visualizer keyboard shortcuts']);
  assert.match(sheet.className, /\bviz-shortcuts\b/);
  r.press({ key: '?' });
  assert.equal(vj.sheetOpen, true);
  assert.equal(sheet.hidden, false);
  assert.equal(vj.controls.shortcuts.getAttribute('aria-expanded'), 'true');
  const rows = sheet.descendants().filter((node) => node.tagName === 'TR');
  assert.equal(rows.length, VJ_SHORTCUTS.length);
  const keys = sheet.descendants().filter((node) => node.tagName === 'KBD').map((node) => node.textContent);
  assert.deepEqual(keys, ['F', 'Left', 'Right', 'C', 'O', 'X', 'M', 'Space', 'P', 'T', 'B', '?', 'Esc']);
  const status = sheet.descendants().find((node) => node.className === 'viz-shortcuts-status');
  assert.match(status.textContent, /Hold: Off/);
  assert.match(status.textContent, /Next downbeat/);
  r.press({ key: ' ' });
  assert.match(status.textContent, /Hold: On/, 'kept up to date');
  r.press({ key: '/', shiftKey: true });
  assert.equal(vj.sheetOpen, false, '? again closes it');
  click(vj.controls.shortcuts);
  assert.equal(vj.sheetOpen, true);
  click(vj.controls.sheetClose);
  assert.equal(vj.sheetOpen, false);
  click(vj.controls.shortcuts);
  sheet.dispatchEvent(fromTarget('click', sheet.children[0]));
  assert.equal(vj.sheetOpen, true, 'a click on the card keeps it');
  sheet.dispatchEvent(new Event('click'));
  assert.equal(vj.sheetOpen, false, 'a click on the backdrop closes it');
  // Esc: the list first, then full screen.
  r.press({ key: 'f' });
  r.press({ key: '?' });
  r.press({ key: 'Escape' });
  assert.deepEqual([vj.sheetOpen, vj.fullscreen], [false, true]);
  r.press({ key: 'Escape' });
  assert.equal(vj.fullscreen, false);
  // An Escape the panel took (prevented) is left alone.
  r.press({ key: 'f' });
  r.press({ key: 'Escape', defaultPrevented: true });
  assert.equal(vj.fullscreen, true);
  // The background: no full screen and no list.
  r.state.background = true;
  vj.setBackground(true);
  assert.deepEqual([vj.fullscreen, vj.sheetOpen], [false, false]);
  r.destroy();
});

test('American spelling and plain ASCII in everything Stage & VJ Controls shows', () => {
  const texts = [
    ...Object.values(VJ_TEXT).filter((value) => typeof value === 'string'),
    VJ_TEXT.queued('Next scene', 'downbeat'), VJ_TEXT.status(true, 'beat', false),
    ...VJ_SHORTCUTS.flat(), ...VJ_HUD_AUTO_HIDE_CHOICES.map(([, label]) => label), ...VJ_QUANTIZE_CHOICES.map(([, label]) => label),
    ...Object.values(VJ_ACTION_LABELS),
  ];
  for (const text of texts) assert.doesNotMatch(text, BRITISH_RE, text);
  for (const file of ['src/visualizer/vj-controls.js', 'tests/visualizer-phase1-vj.test.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /[^\x00-\x7f]/, `${file} is ASCII`);
    assert.equal((source.match(/\r\n/g) || []).length, (source.match(/\n/g) || []).length, `${file} has CRLF line ends`);
  }
});

test('the snapshot never turns on preserveDrawingBuffer for the 3D overlay; index.js keeps its budget with room', () => {
  assert.doesNotMatch(read('src/visualizer/model3d-renderer.js'), /preserveDrawingBuffer/);
  assert.doesNotMatch(read('src/visualizer/model3d-controller.js'), /preserveDrawingBuffer/);
  assert.ok(lines('src/visualizer/index.js') <= 3268, `index.js has ${lines('src/visualizer/index.js')} lines`);
});

/* ---------------- In the tab ---------------- */

const LAYOUT = { width: 1280, height: 720 };

function playingSource() {
  const node = fakeAnalyser({ level: 60, db: -60 });
  return {
    node,
    playing: false,
    isPlaying() { return this.playing; },
    isAudible: () => true,
    getAnalyser() { return this.playing ? node : null; },
    getVolume: () => 1,
    release() {},
  };
}

async function mount({ settings = {}, seed = 5 } = {}) {
  const h = createClockHarness();
  const vis = fakeDocWithElements(LAYOUT);
  const win = fakeResizeObserverWin(fakeMotion(false));
  const source = playingSource();
  const signal = createAudioSignal({ source, doc: vis.doc, ...h.io });
  const gl = new FakeGL();
  const saved = [];
  const listeners = new Set();
  const made = [];
  const make = vis.doc.createElement;
  vis.doc.createElement = (tag) => {
    const node = make(tag);
    made.push(node);
    if (tag === 'canvas') node.toDataURL = (type) => `data:${type};base64,AA==`;
    if (tag === 'a') node.click = () => { node.clicked = true; };
    return node;
  };
  let current = normalizeSettings({ visualizerNoticeSeen: true, ...settings });
  const root = new FakeNodeEl('div');
  const session = mountVisualizer(root, {
    signal,
    getSettings: () => current,
    saveSettings: (partial) => { saved.push(partial); current = normalizeSettings({ ...current, ...partial }); for (const fn of listeners) fn(current); },
    subscribeSettings: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    win,
    doc: vis.doc,
    createContext: () => ({ gl, mode: 'webgl2' }),
    scenes: SCENES,
    loopOptions: h.io,
    flashLedger: createFlashLedger(),
    random: seededRandom(seed),
  });
  const m = {
    h, vis, gl, saved, root, session, source, signal, made,
    stage: root.children[0],
    get settings() { return current; },
    apply(partial) { current = normalizeSettings({ ...current, ...partial }); for (const fn of listeners) fn(current); },
    async until(done, label = 'condition') {
      for (let round = 0; round < 400; round += 1) {
        if (done()) return;
        await settle(done, 20);
        if (done()) return;
        h.run(COMPILE_POLL_MS);
      }
      assert.fail(`never reached: ${label}`);
    },
    async play(ms, frameMs = 1000 / 60) {
      for (let left = ms; left > 0; left -= 500) {
        h.run(Math.min(500, left), frameMs);
        await settle(() => false, 3);
      }
    },
    start() { source.playing = true; signal.refresh(); },
  };
  await m.until(() => Boolean(session.switcher.current), 'first scene');
  return m;
}

test('in the tab: the section is last in the panel and folds (saved as "vj"), the HUD has Hold and Fullscreen, the settings reach the HUD', async () => {
  const m = await mount({ settings: { visualizerHudAutoHide: 0 } });
  const { session } = m;
  const { vj, controls } = session;
  assert.deepEqual(Object.keys(session.hud.buttons), ['prev', 'next', 'shuffle', 'star', 'panel']);
  assert.ok(session.hud.element.children.includes(vj.buttons.hold));
  assert.ok(session.hud.element.children.includes(vj.buttons.fullscreen));
  const heads = controls.sectionHeads;
  const head = heads.at(-1);
  assert.equal(head.children[0].textContent, 'Stage & VJ Controls');
  assert.equal(head.getAttribute('aria-controls'), 'viz-vj-body');
  const panelChildren = session.panel.children;
  assert.equal(panelChildren.indexOf(vj.section.node), panelChildren.length - 2, 'last, before the notice line');
  click(head);
  assert.deepEqual(m.settings.visualizerFolded, ['vj']);
  assert.equal(vj.section.body.hidden, true);
  click(head);
  assert.deepEqual(m.settings.visualizerFolded, []);
  // Never auto-hide: the HUD stays.
  assert.equal(session.hud.fadeMs, 0);
  m.h.run(10000);
  assert.equal(session.hud.faded, false);
  // From outside.
  m.apply({ visualizerHudAutoHide: 2, visualizerVjQuantize: 'beat' });
  assert.equal(session.hud.fadeMs, 2000);
  assert.equal(vj.controls.quantize.value, 'beat');
  change(vj.controls.vjKeys, false);
  assert.equal(m.settings.visualizerVjKeys, false);
  session.destroy();
  const folded = await mount({ settings: { visualizerFolded: ['vj'] } });
  assert.equal(folded.session.vj.section.body.hidden, true, 'folded as saved');
  folded.session.destroy();
});

test('in the tab: Hold keeps the shuffle on the scene shown while the picture moves on with the music; arrows still change it; released, the shuffle carries on', async () => {
  const m = await mount({ settings: { visualizerShuffle: true, visualizerShuffleBars: 8 } });
  const { session, gl } = m;
  const { vj } = session;
  m.vis.press({ key: ' ' });
  assert.equal(vj.held, true);
  m.start();
  const draws = gl.draws;
  await m.play(21000);
  assert.equal(session.switcher.current, 'plasma', 'no change by the bar while held');
  assert.equal(session.shuffleStats.changes, 0);
  assert.ok(gl.draws - draws > 300, 'drawn all along');
  assert.equal(session.loop.mode, LOOP_MODES.live, 'and live with the sound');
  // By hand while held.
  m.vis.press({ key: 'ArrowRight' });
  await m.until(() => session.switcher.current !== 'plasma', 'changed by hand');
  const byHand = session.switcher.current;
  await m.play(6000);
  assert.equal(session.switcher.current, byHand, 'held again after');
  // Released: the shuffle's clock starts afresh and carries on.
  m.vis.press({ key: ' ' });
  assert.equal(vj.held, false);
  await m.play(22000);
  assert.notEqual(session.switcher.current, byHand, 'the shuffle carries on');
  session.destroy();
  assert.equal(m.h.pending(), 0, 'nothing left running');
});

test('in the tab: P saves a PNG of the next frame drawn from the canvases (never the HUD or panel); F and the background; destroy leaves nothing behind', async () => {
  const m = await mount();
  const { session } = m;
  const { vj } = session;
  m.start();
  await m.play(500);
  const before = m.made.length;
  m.vis.press({ key: 'p' });
  assert.equal(vj.snapshotPending, true);
  await m.play(100);
  await settle(() => vj.stats.snapshots > 0);
  assert.equal(vj.snapshotPending, false);
  assert.equal(vj.stats.snapshots, 1);
  const madeNow = m.made.slice(before);
  const out = madeNow.find((node) => node.tagName === 'CANVAS');
  const link = madeNow.find((node) => node.tagName === 'A');
  assert.ok(out && link);
  assert.match(link.download, /^open-media-explorer-visualizer-\d{8}-\d{6}\.png$/);
  assert.equal(link.clicked, true);
  assert.equal(link.href, 'data:image/png;base64,AA==');
  const ctx = out.getContext('2d');
  assert.equal(ctx.count('drawImage'), 1, 'the scene\'s canvas alone (no overlay or 3D on)');
  assert.equal(vj.toast.textContent, 'Snapshot saved');
  // F: full screen; the Tuner taking the picture leaves it.
  m.vis.press({ key: 'f' });
  assert.equal(m.stage.classList.contains('viz-fullscreen'), true);
  session.setBackground(true);
  assert.equal(vj.fullscreen, false);
  assert.equal(m.stage.classList.contains('viz-fullscreen'), false);
  m.vis.press({ key: 'f' });
  assert.equal(vj.fullscreen, false, 'no keys in the background');
  session.setBackground(false);
  m.vis.press({ key: 'f' });
  assert.equal(vj.fullscreen, true);
  session.destroy();
  assert.equal(m.stage.classList.contains('viz-fullscreen'), false);
  assert.equal(m.h.pending(), 0);
  assert.equal(m.vis.count(), 0, 'every document listener removed');
});

test('review regressions: quantizer seeds beat on request, catches skipped downbeats, ignores backwards jitter', () => {
  // Queued right before downbeat (11.95 -> 12.02): lands ON beat 12 instead of skipping a full bar.
  const q = createVjQuantizer({ mode: 'downbeat', clock: () => 0 });
  let runs = 0;
  q.request('scene', () => { runs += 1; }, { nowMs: 0, music: beatAt(11.95, 4) });
  assert.equal(q.tick(beatAt(12.02, 1), { nowMs: 16 }), 1, 'fires on the downbeat right after request');
  assert.equal(runs, 1);
  // Queued already on beat 1 (12.02 -> 12.08): does NOT fire on the same beat.
  q.request('scene', () => { runs += 1; }, { nowMs: 20, music: beatAt(12.02, 1) });
  assert.equal(q.tick(beatAt(12.08, 1), { nowMs: 36 }), 0, 'same beat: waits');
  assert.equal(q.tick(beatAt(16.01, 1), { nowMs: 100 }), 1, 'fires on next bar');
  assert.equal(runs, 2);
  // Frame drop skips beatInBar === 1 (4 -> 2): still fires on wrapped downbeat.
  q.request('fx', () => { runs += 1; }, { nowMs: 200, music: beatAt(19.8, 4) });
  assert.equal(q.tick(beatAt(21.1, 2), { nowMs: 250 }), 1, 'wrapped inBar fires');
  assert.equal(runs, 3);
  // Small backwards beat jitter does not fire early in beat mode.
  q.setMode('beat');
  q.request('scene', () => { runs += 1; }, { nowMs: 300, music: beatAt(4.01, 1) });
  assert.equal(q.tick(beatAt(3.99, 4), { nowMs: 316 }), 0, 'backwards jitter ignored');
  assert.equal(q.tick(beatAt(4.05, 1), { nowMs: 332 }), 0, 'returning to same beat still waits');
  assert.equal(q.tick(beatAt(5.01, 2), { nowMs: 348 }), 1, 'next forward beat fires');
  assert.equal(runs, 4);
});

test('review regressions: snapshot scales mismatched layer sizes, forces 3D redraw, and cleans up pending blob revoke timers on destroy', async () => {
  // Different pixel dimensions across layers all draw scaled to canvas width x height.
  const layers = snapshotLayers({
    canvas: layerCanvas('scene', { width: 640, height: 360 }),
    overlayCanvas: layerCanvas('overlays', { width: 320, height: 180, opacity: '0.6' }),
    model3dCanvas: layerCanvas('model3d', { width: 1280, height: 720, opacity: '0.85' }),
  });
  const out = composeSnapshot(layers, { width: 640, height: 360, createCanvas: recordingCanvas });
  assert.deepEqual(out.calls, [
    ['fillRect', '#000000', 0, 0, 640, 360],
    ['drawImage', 'scene', 1, 0, 0, 640, 360],
    ['drawImage', 'overlays', 0.6, 0, 0, 640, 360],
    ['drawImage', 'model3d', 0.85, 0, 0, 640, 360],
  ]);
  // Coordinator: requestSnapshot calls model3d.redraw() when 3D is on, and destroy() clears pending blob revoke timers.
  const h = createClockHarness();
  const vis = fakeDocWithElements();
  const { doc } = vis;
  const revoked = [];
  const win = { URL: { createObjectURL: () => 'blob:live-snap', revokeObjectURL: (url) => revoked.push(url) } };
  const make = doc.createElement;
  doc.createElement = (tag) => {
    const node = make(tag);
    if (tag === 'canvas') node.toBlob = (done) => done({ size: 4 });
    if (tag === 'a') { node.click = () => {}; node.remove = () => {}; }
    return node;
  };
  const el = (tag, className, attributes = {}, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const removers = [];
  const listen = (t, n, fn) => { t.addEventListener(n, fn); removers.push(() => t.removeEventListener(n, fn)); };
  const stage = el('div', 'viz-stage');
  const panel = el('div', 'viz-panel');
  const hud = createHud({ doc, stage, listen, setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock });
  const canvas = el('canvas', 'viz-canvas');
  canvas.width = 640;
  canvas.height = 360;
  let redraws = 0;
  const model3d = { on: true, canvas: null, redraw() { redraws += 1; }, next() { return Promise.resolve(true); } };
  const cleanups = [];
  const vj = createVjControls({
    doc, win, stage, hud, panel, el,
    section: () => ({ node: el('div'), head: el('button'), body: el('div') }),
    selectField: () => ({ field: el('label'), select: el('select') }),
    checkField: () => ({ field: el('label'), box: el('input') }),
    listen, extras: normalizeVisualizerExtras({ visualizerHudAutoHide: 0 }),
    setTimer: h.io.setTimer, clearTimer: h.io.clearTimer, clock: h.io.clock, cleanups,
    canvas, model3d,
  });
  vj.requestSnapshot();
  assert.equal(redraws, 1, '3D canvas asked to redraw before capture');
  vj.afterDraw(true);
  await settle(() => vj.stats.snapshots === 1);
  assert.equal(revoked.length, 0, 'blob URL kept alive while tab is open');
  assert.ok(h.pending() > 0, 'revoke timer is pending');
  for (const fn of cleanups) fn();
  hud.destroy();
  for (const rm of removers) rm();
  assert.deepEqual(revoked, ['blob:live-snap'], 'destroy revokes pending blob URL');
  assert.equal(h.pending(), 0, 'destroy clears pending revoke timer');
});

test('review regressions: Esc closes sheet -> panel -> fullscreen (even with focus outside panel or inside panel); key repeat/IME and fullscreen races handled', async () => {
  const m = await mount();
  const { session, vis } = m;
  const { vj } = session;
  // Open fullscreen, open panel, open shortcut sheet.
  vis.press({ key: 'f' });
  click(session.hud.buttons.panel);
  assert.equal(session.panel.hidden, false);
  vis.press({ key: '?' });
  assert.deepEqual([vj.sheetOpen, session.panel.hidden, vj.fullscreen], [true, false, true]);
  // Esc even if dispatched from inside panel closes sheet FIRST, not panel!
  session.panel.dispatchEvent(fromTarget('keydown', session.panel));
  const escInPanel = new Event('keydown', { cancelable: true });
  Object.defineProperty(escInPanel, 'key', { value: 'Escape' });
  session.panel.dispatchEvent(escInPanel);
  assert.equal(escInPanel.defaultPrevented, false, 'panel yields Escape while shortcut sheet is open');
  assert.equal(session.panel.hidden, false, 'panel still open');
  vis.press({ key: 'Escape' });
  assert.deepEqual([vj.sheetOpen, session.panel.hidden, vj.fullscreen], [false, false, true], '1st Esc closes sheet');
  // 2nd Esc with focus outside panel closes panel BEFORE leaving fullscreen!
  vis.press({ key: 'Escape' });
  assert.deepEqual([vj.sheetOpen, session.panel.hidden, vj.fullscreen], [false, true, true], '2nd Esc closes panel');
  // 3rd Esc leaves fullscreen.
  vis.press({ key: 'Escape' });
  assert.deepEqual([vj.sheetOpen, session.panel.hidden, vj.fullscreen], [false, true, false], '3rd Esc leaves fullscreen');
  // Key repeat on Space/F prevented without toggling; isComposing ignored.
  vis.press({ key: ' ' });
  assert.equal(vj.held, true);
  assert.equal(vis.press({ key: ' ', repeat: true }).prevented, true, 'Space repeat prevented from scrolling');
  assert.equal(vj.held, true, 'Space repeat does not untoggle Hold');
  vis.press({ key: 'f', isComposing: true });
  assert.equal(vj.fullscreen, false, 'IME composition ignored');
  // Unrelated fullscreenchange after refused requestFullscreen does not drop CSS fallback fullscreen.
  const fireFs = () => { for (const fn of [...(vis.listeners.get('fullscreenchange') || [])]) fn(new Event('fullscreenchange')); };
  m.stage.requestFullscreen = () => Promise.reject(new Error('denied'));
  vis.press({ key: 'f' });
  await settle(() => false, 3);
  assert.equal(vj.fullscreen, true);
  vis.doc.fullscreenElement = null;
  fireFs();
  assert.equal(vj.fullscreen, true, 'unrelated fullscreenchange keeps CSS fallback fullscreen');
  // Rapid F -> F while requestFullscreen is still in flight exits native fullscreen once resolved.
  vis.press({ key: 'f' });
  let resolveFs;
  let exits = 0;
  m.stage.requestFullscreen = () => new Promise((res) => { resolveFs = res; });
  vis.doc.exitFullscreen = () => { exits += 1; vis.doc.fullscreenElement = null; return Promise.resolve(); };
  vis.press({ key: 'f' });
  vis.press({ key: 'f' });
  assert.equal(vj.fullscreen, false);
  vis.doc.fullscreenElement = m.stage;
  resolveFs();
  await settle(() => exits > 0);
  assert.equal(exits, 1, 'late-resolving requestFullscreen exits immediately');
  session.destroy();
  assert.equal(m.h.pending(), 0);
});
