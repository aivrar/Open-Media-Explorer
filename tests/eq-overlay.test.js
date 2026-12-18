import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  curveAfterEqInput, cutoffHzFromRatio, cutoffRatioFromHz, eqKnobAngle, eqKnobValue,
  flushEqPersistence, formatCutoffHz, initEqOverlay, openEqOverlay, stepCutoffHz,
} from '../src/lib/eq-overlay.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { loadComputerEqPins, saveComputerEqPins } from '../src/lib/eq-store.js';
import { closeEqQuickMenu, initEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import { initCaptureUi } from '../src/lib/capture-ui.js';
import { loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { AudioEngine } from '../src/lib/audio-engine.js';
import { deEsserHighBand, deEsserSettings, EQ_DEFAULT_Q } from '../src/lib/eq-curve.js';
import {
  BUILT_IN_EQ_PRESETS, createCustomEqPresetKey, customEqPresetId,
  customEqPresetKey, getBuiltInEqPreset, snapshotEqPreset,
} from '../src/lib/eq-presets.js';

import {
  EQ_STORAGE_KEY, freshEqState, getEffectiveEq, loadEqState, saveEqState, setCustomEqPreset,
  setEqBypassed, setHideBuiltInPresets, setScopedEq, setStationEqPreset,
} from '../src/lib/eq-store.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { getAudioFrequencyResponse, getAudioSampleRate } from '../src/lib/player.js';
import { emit, getState, setCurrentItem, setPlaying, subscribe } from '../src/lib/state.js';
import { TUNER_TONES, turnTunerTone } from '../src/lib/tuner-tone.js';
import { FakeElement, createFakeDocument, createPlayerDom } from './helpers/fake-dom.js';

test('built-in EQ presets are immutable, complete, and headroom-safe', () => {
  assert.deepEqual(BUILT_IN_EQ_PRESETS.map((preset) => preset.name), [
    'Flat', 'Bass Boost', 'Treble Boost', 'Vocal', 'Spoken Word',
    'Rock', 'Classical', 'Jazz', 'Electronic', 'Night',
  ]);
  for (const preset of BUILT_IN_EQ_PRESETS) {
    assert.equal(Object.isFrozen(preset), true);
    assert.equal(Object.isFrozen(preset.curve), true);
    assert.equal(Object.isFrozen(preset.curve.bands), true);
    assert.equal(Object.isFrozen(preset.curve.q), true);
    assert.equal(preset.curve.bands.length, 10);
    assert.ok(
      preset.curve.preamp + Math.max(0, ...preset.curve.bands) <= 0,
      `${preset.name} must reserve headroom for its largest boost`,
    );
  }
  const flat = getBuiltInEqPreset('flat');
  flat.bands[0] = 12;
  assert.equal(getBuiltInEqPreset('flat').bands[0], 0, 'callers receive snapshots, not templates');
});

test('preamp and custom edits retain preset identity and band edits detach built-ins', () => {
  const preampEdit = curveAfterEqInput(getBuiltInEqPreset('rock'), {
    kind: 'preamp', gain: -6.5,
  });
  assert.equal(preampEdit.presetId, 'rock', 'preamp must retain the selected frequency preset');
  assert.equal(preampEdit.preamp, -6.5);

  const builtInEdit = curveAfterEqInput(getBuiltInEqPreset('rock'), {
    kind: 'band', index: 3, gain: 7.5,
  });
  assert.equal(builtInEdit.presetId, 'manual');
  assert.equal(builtInEdit.bands[3], 7.5);

  const customId = customEqPresetId('preset-abc');
  const customEdit = curveAfterEqInput({
    preamp: -3, bands: Array(10).fill(0), presetId: customId,
  }, { kind: 'preamp', gain: -5.5 });
  assert.equal(customEdit.presetId, customId);
  assert.equal(customEdit.preamp, -5.5);
  assert.equal(customEqPresetKey(customEdit.presetId), 'preset-abc');

  const bypassed = snapshotEqPreset(customEdit, customId);
  assert.equal(bypassed.presetId, customId);
  assert.equal(createCustomEqPresetKey(() => 'fixed-uuid'), 'preset-fixed-uuid');
});

test('EQ lifecycle owns one page-hide persistence hook and removes the same hook', () => {
  const previousWindow = globalThis.window;
  const added = [];
  const removed = [];
  globalThis.window = {
    addEventListener: (name, handler) => added.push([name, handler]),
    removeEventListener: (name, handler) => removed.push([name, handler]),
  };
  try {
    assert.doesNotThrow(() => flushEqPersistence(), 'no active overlay is a safe no-op');
    const lifecycle = initEqOverlay();
    assert.equal(added.length, 1);
    assert.equal(added[0][0], 'pagehide');
    lifecycle.destroy();
    assert.equal(removed.length, 1);
    assert.equal(removed[0][0], 'pagehide');
    assert.equal(removed[0][1], added[0][1]);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('a Q edit changes only one width and Reset can restore the preset defaults', () => {
  const rock = getBuiltInEqPreset('rock');
  const changed = curveAfterEqInput(rock, { kind: 'q', index: 3, gain: 3.5 });
  assert.equal(changed.presetId, 'manual');
  assert.deepEqual(changed.bands, rock.bands);
  assert.equal(changed.preamp, rock.preamp);
  assert.deepEqual(changed.q, rock.q.map((value, index) => index === 3 ? 3.5 : value));
  const flat = getBuiltInEqPreset('flat');
  assert.equal(flat.preamp, 0);
  assert.deepEqual(flat.q, rock.q);
});

test('station and Q controls use labelled inputs and default to closed', () => {
  const overlay = readFileSync(new URL('../src/lib/eq-overlay.js', import.meta.url), 'utf8');
  assert.match(overlay, /<details class="eq-stations" data-eq-stations>\s*<summary>Stations &amp; Library\.\.\.<\/summary>/);
  assert.match(overlay, /<details class="eq-advanced">\s*<summary>Advanced<\/summary>/);
  assert.match(overlay, /<label for="eq-station-filter">Filter stations and library<\/label>/);
  assert.match(overlay, /<label for="eq-station-preset">Use preset<\/label>/);
  assert.match(overlay, /Stop using for this station/);
});

test('short EQ fits the faders and labels at 640px and the Advanced row at 800px', () => {
  const css = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(css, /\.eq-content \{\s*overflow: auto;\s*overscroll-behavior: contain;/);
  assert.match(css, /\.eq-band \{\s*display: grid;\s*grid-template-rows: 24px 190px 22px;/);
  assert.match(css, /\.eq-band-slider \{[^}]*height: 184px;/);
  const short = css.split('@media (height < 900px) {')[1].split('\n}')[0];
  const padding = selector => 2 * Number(short.match(new RegExp(selector + ' \\{\\s*padding-block: (\\d+)px;'))[1]);
  const header = 15 * 1.45 + 3 + 12 * 1.45 + 1 + padding('.eq-header');
  const toolbar = 13 * 1.45 + 14 + 1 + padding('.eq-preset-row');
  const preset = 34 + 1 + padding('.eq-preset-row');
  const presetName = 14 * 1.45 + 16 + 1 + padding('.eq-preset-row');
  const summary = 14 * 1.45 + 6 + padding('.eq-advanced');
  assert.match(short, /\.eq-toolbar,\s*\.eq-preset-row \{/);
  assert.match(short, /\.eq-stations,\s*\.eq-advanced \{/);
  assert.match(short, /\.eq-response \{ height: clamp\(64px, 10vh, 96px\); margin-top: 8px; \}/);
  assert.match(short, /\.eq-bands \{\s*--eq-fader-height: clamp\(130px, 20vh, 172px\);\s*min-height: 0;\s*padding-block: 6px;/);
  assert.match(short, /grid-template-rows: 20px calc\(var\(--eq-fader-height\) \+ 6px\) 18px;\s*padding-block: 2px;/);
  assert.match(short, /\.eq-band-slider \{ height: var\(--eq-fader-height\); \}/);

  for (const height of [640, 800]) {
    const curve = Math.max(64, Math.min(height * 0.1, 96)) + 8;
    const slider = Math.max(130, Math.min(height * 0.2, 172));
    const bands = 20 + slider + 6 + 18 + 4 + 12;
    const throughBands = 2 + header + toolbar + preset + presetName + summary + 1 + curve + bands;
    // Include the stacked player at 640px, which leaves less room than the 74px player.
    const maxHeight = Math.min(height * 0.88, height - 20 - (height === 640 ? 120 : 74));
    assert.ok(slider - 20 >= 110, 'the fader has room for at least 110px of travel with a 20px thumb');
    assert.ok(throughBands + (height === 800 ? summary : 0) <= maxHeight);
  }
});

function withOverlay(run) {
  class Element extends FakeElement {
    constructor(...args) {
      super(...args);
      this.style = { setProperty(name, value) { this[name] = value; } };
    }
    get childElementCount() { return this.children.length; }
    get childNodes() { return this.children; }
    append(...children) { for (const child of children) this.appendChild(child); }
    contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
    replaceChildren(...children) {
      if (this !== document.activeElement && this.contains(document.activeElement)) document.activeElement = document.body;
      this.children = children.flatMap((child) => child.tagName === '#FRAGMENT' ? child.children : [child]);
    }
    focus() { document.activeElement = this; }
  }

  const previousDocument = globalThis.document;
  const previousStorage = globalThis.localStorage;
  const previousWindow = globalThis.window;
  const { currentItem: previousItem, isPlaying: wasPlaying } = getState();
  const previousFavorites = getState().favorites;
  const elements = new Map();
  const op = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element());
    return elements.get(selector);
  };
  const action = (name) => op(`[data-eq-act="${name}"]`);
  const slider = new Element();
  slider.dataset = { kind: 'band', index: '0' };
  slider.closest = (selector) => selector === 'input[data-kind]' ? slider : op('band-label');
  op('band-label').querySelector = (selector) => selector === 'input[data-kind]' ? slider : op('band-value');
  const root = new Element();
  root.querySelector = op;
  const pills = ['All', 'Favorites', 'TV', 'Radio', 'Audiobooks', 'Videos', 'Music', 'Folders'].map((label) => {
    const pill = op(label);
    pill.dataset.filter = label;
    return pill;
  });
  const strength = op('deEsser');
  strength.dataset.kind = 'deEsser';
  strength.closest = selector => selector === 'input[data-kind]' ? strength
    : ['label', '[data-eq-control]'].includes(selector) ? op('deEsser-label') : null;
  op('deEsser-label').querySelector = selector => selector === 'input[data-kind]' ? strength : op('deEsser-output');
  for (const kind of ['highPass', 'lowPass', 'deEsserFreq']) {
    const cutoff = op(`[data-eq-cutoff="${kind}"]`);
    cutoff.dataset.eqCutoff = kind;
    cutoff.closest = selector => selector === '[data-eq-cutoff]' ? cutoff : null;
  }
  root.querySelectorAll = (selector) => selector === '[data-filter]' ? pills
    : selector === 'input[data-kind]' ? [slider, strength] : [slider];
  const document = createFakeDocument([new Element('app')]);
  document.createElement = (tag) => tag === 'div' ? root : new Element('', tag);
  document.createDocumentFragment = () => new Element('', '#fragment');
  const stored = new Map();
  globalThis.document = document;
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  };
  globalThis.window = { setTimeout, clearTimeout };
  const current = { id: 'radio:one', type: 'radio', title: 'One FM' };
  const change = (value) => {
    slider.value = String(value);
    const input = new Event('input');
    Object.defineProperty(input, 'target', { value: slider });
    root.dispatchEvent(input);
    flushEqPersistence();
  };
  try {
    setCurrentItem(current);
    setPlaying(true);
    run({ action, op, slider, document, current, change });
  } finally {
    root._close?.();
    cancelScheduledProfileHandoff();
    getState().favorites = previousFavorites;
    setCurrentItem(previousItem);
    setPlaying(wasPlaying);
    globalThis.document = previousDocument;
    globalThis.localStorage = previousStorage;
    globalThis.window = previousWindow;
  }
}

test('assigned controls stay locked until Edit preset is selected', () => {
  withOverlay(({ action, op, slider, current, change }) => {
    const other = 'radio:two';
    const id = customEqPresetId('shared');
    const eq = setCustomEqPreset(freshEqState(), 'shared', 'Shared', { bands: [4] });
    saveEqState(setStationEqPreset(eq, [current.id, other], id));
    openEqOverlay();
    assert.equal(op('[data-eq-assigned-name]').textContent, 'Using preset Shared for this station');
    assert.equal(slider.disabled, true);
    change(9);
    assert.equal(getEffectiveEq(loadEqState(), other).bands[0], 4);

    action('edit-preset').dispatchEvent(new Event('click'));
    assert.equal(slider.disabled, false);
    change(7);
    assert.equal(getEffectiveEq(loadEqState(), other).bands[0], 7);
    assert.equal(loadEqState().global.bands[0], 0);

    action('edit-preset').dispatchEvent(new Event('click'));
    assert.equal(slider.disabled, true);
    action('stop-preset').dispatchEvent(new Event('click'));
    assert.equal(slider.disabled, false);
    assert.equal(slider.value, '0');
    assert.deepEqual(loadEqState().assignments, { [other]: id });
  });
});

test('station scope adds once, switches without removing, and remembers curves and assignments', () => {
  withOverlay(({ current, op, change }) => {
    getState().favorites = [];
    openEqOverlay();
    const click = key => op('[data-eq-' + key + ']').dispatchEvent(new Event('click'));
    const select = op('[data-eq-preset]');
    const manual = () => select.children.some(child => child.textContent === 'Manual curve');
    assert.equal(manual(), false);
    change(2);
    assert.equal(manual(), true);
    click('save-station');
    assert.equal(getState().favorites[0].id, current.id);
    assert.equal(op('[data-eq-favorite]').getAttribute('aria-pressed'), 'true');
    change(6);
    click('main');
    assert.equal(getEffectiveEq(loadEqState(), current.id, true).bands[0], 2);
    change(4);
    click('favorite');
    assert.equal(getEffectiveEq(loadEqState(), current.id, true).bands[0], 6);
    saveEqState(setStationEqPreset(loadEqState(), [current.id], 'rock'));
    emit('eq-scope-change');
    assert.equal(manual(), false);
    click('main');
    assert.equal(getEffectiveEq(loadEqState(), current.id, true).bands[0], 4);
    click('favorite');
    assert.equal(loadEqState().assignments[current.id], 'rock');
    assert.equal(getState().favorites[0].id, current.id);
  });
});

test('bar context menu toggles the saved station curve and syncs an open EQ', () => {
  withOverlay(({ current, op, document }) => {
    const button = document.register(new FakeElement('player-eq', 'button'));
    getState().favorites = [current];
    saveEqState(setScopedEq(freshEqState(), current.id, true, { bands: [3] }));
    const controller = initEqOverlay();
    button.getBoundingClientRect = () => ({ left: 100, right: 140, top: 500, bottom: 530 });
    try {
      const overlay = openEqOverlay();
      for (const bypassed of [true, false]) {
        const event = Object.assign(new Event('contextmenu', { cancelable: true }), { clientX: 120, clientY: 515 });
        (bypassed ? button : overlay).dispatchEvent(event);
        assert.equal(event.defaultPrevented, true);
        assert.equal(op('[data-eq-bypass]').checked, bypassed);
        assert.equal(loadEqState().favorites[current.id].bypassed, bypassed);
        assert.equal(loadEqState().global.bypassed, false);
      }
    } finally { controller.destroy(); }
  });
});

test('bar context menu follows Main EQ and the assigned preset bypass', () => {
  withOverlay(({ current, op, document }) => {
    const button = document.register(new FakeElement('player-eq', 'button'));
    getState().favorites = [current];
    saveEqState(setScopedEq(freshEqState(), '', false, { bands: [3] }));
    const controller = initEqOverlay();
    const changes = [];
    const off = subscribe('eq-change', change => { if (change?.immediate) changes.push(change); });
    try {
      openEqOverlay();
      button.dispatchEvent(new Event('contextmenu', { cancelable: true }));
      assert.equal(loadEqState().global.bypassed, true);
      assert.equal(op('[data-eq-bypass]').checked, true);
      saveEqState(setStationEqPreset(loadEqState(), [current.id], 'rock'));
      emit('eq-scope-change');
      button.dispatchEvent(new Event('contextmenu', { cancelable: true }));
      const eq = loadEqState();
      assert.equal(eq.assignments[current.id], 'rock');
      assert.equal(getEffectiveEq(eq, current.id, true).bypassed, false);
      assert.equal(op('[data-eq-bypass]').checked, false);
      assert.equal(changes.length, 2);
    } finally {
      off();
      controller.destroy();
    }
  });
});

test('the EQ panel opens on the favorite curve saved by a tone knob', (t) => {
  const previews = [];
  t.after(subscribe('eq-preview', (preview) => previews.push(preview)));
  withOverlay(({ current, op, slider, change }) => {
    getState().favorites = [current];
    assert.equal(turnTunerTone(TUNER_TONES.bass, 2), true);
    openEqOverlay();
    const scope = op('[data-eq-scope]');
    assert.equal(scope.dataset.scope, 'favorite');
    assert.equal(scope.textContent, 'One FM');
    assert.equal(slider.value, '2');
    change(3);
    assert.equal(previews.at(-1).itemId, current.id);
    assert.equal(previews.at(-1).mainEq, false);
    assert.equal(previews.at(-1).curve.bands[0], 3);
    assert.equal(loadEqState().favorites[current.id].bands[0], 3);
    assert.equal(loadEqState().global.bands[0], 0);
  });
});

test('a tone turn flushes pending slider edits and refreshes the open overlay', () => {
  withOverlay(({ current, op, slider }) => {
    getState().favorites = [current];
    const rock = getBuiltInEqPreset('rock');
    saveEqState(setScopedEq(loadEqState(), current.id, false, { ...rock, bypassed: true }));
    const root = openEqOverlay();
    slider.value = '7';
    const input = new Event('input');
    Object.defineProperty(input, 'target', { value: slider });
    root.dispatchEvent(input);
    assert.equal(loadEqState().global.bands[0], 4, 'the overlay has a pending edit');
    assert.equal(turnTunerTone(TUNER_TONES.bass, 6), true);
    assert.equal(slider.value, '8');
    assert.equal(op('[data-eq-bypass]').checked, false);
    assert.equal(op('[data-eq-preset]').value, 'manual');
    assert.equal(op('[data-eq-scope]').dataset.scope, 'favorite');
    const eq = loadEqState();
    assert.equal(getEffectiveEq(eq, current.id, true).bands[1], 4);
    assert.equal(eq.global.bands[0], 7);
    assert.equal(eq.global.bypassed, true);
  });
});

test('closing the preset editor restores the saved favorite curve even without input', () => {
  withOverlay(({ action, current }) => {
    getState().favorites = [current];
    const presetId = customEqPresetId('shared');
    const eq = setCustomEqPreset(freshEqState(), 'shared', 'Shared', { bands: [8] });
    saveEqState(setScopedEq(eq, current.id, true, { bands: [2], presetId }));
    const response = () => getAudioFrequencyResponse([10])[0];
    openEqOverlay();
    const saved = response();
    action('edit-preset').dispatchEvent(new Event('click'));
    assert.ok(response() > saved + 3);
    action('close').dispatchEvent(new Event('click'));
    assert.equal(response(), saved);
    assert.equal(loadEqState().favorites[current.id].bands[0], 2);
  });
});

test('the station list restores checkbox focus on refresh and falls back to the filter', () => {
  withOverlay(({ op, document, current }) => {
    getState().favorites = [{ ...current, title: 'One FM' }];
    openEqOverlay();
    op('[data-eq-stations]').open = true;
    const list = op('.eq-station-list');
    const checkbox = () => list.children[0].children[0].children[0];
    emit('playlists-change');
    checkbox().focus();
    emit('playlists-change');
    assert.equal(document.activeElement, checkbox());
    getState().favorites = [];
    emit('playlists-change');
    assert.equal(document.activeElement, op('#eq-station-filter'));
  });
});

test('the EQ editor saves and renames with unique names within the input limit', () => {
  withOverlay(({ action, op }) => {
    const longName = 'a'.repeat(80);
    const eq = setCustomEqPreset(freshEqState(), 'long', longName, {});
    saveEqState(eq);
    openEqOverlay();
    const name = op('[data-eq-preset-name]');
    const savePreset = () => action('new-preset').dispatchEvent(new Event('click'));
    const rename = () => action('rename-preset').dispatchEvent(new Event('click'));
    name.value = longName.toUpperCase();
    savePreset();
    assert.equal(name.value, 'A'.repeat(76) + ' (2)');
    name.value = '  rock  ';
    rename();
    assert.equal(name.value, 'rock (2)');
    name.value = '   ';
    rename();
    assert.match(op('[data-eq-announcement]').textContent, /enter a preset name/i);
    assert.ok(Object.values(loadEqState().customPresets).some((preset) => preset.name === 'rock (2)'));
    savePreset();
    assert.equal(name.value, 'Custom preset 3');
    assert.equal(Object.keys(loadEqState().customPresets).length, 3);
  });
});

test('the EQ editor shows why a save would exceed the combined profile limit', () => {
  withOverlay(({ action, op }) => {
    saveEqState(freshEqState());
    const before = localStorage.getItem(EQ_STORAGE_KEY);
    localStorage.setItem('worldmedia.settings.v1', 'x'.repeat(2 * 1024 * 1024 - before.length));
    openEqOverlay();
    op('[data-eq-preset-name]').value = 'A new preset';
    action('new-preset').dispatchEvent(new Event('click'));
    assert.equal(localStorage.getItem(EQ_STORAGE_KEY), before);
    assert.match(op('[data-eq-save-message]').textContent, /profile is full/i);
    assert.equal(op('[data-eq-save-message]').hidden, false);
  });
});

function fire(root, type, target, props = {}) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, 'target', { value: target });
  for (const [name, value] of Object.entries(props)) Object.defineProperty(event, name, { value });
  root.dispatchEvent(event);
  return event;
}

test('opening Advanced or Stations scrolls the panel into view inside the EQ scroller', () => {
  withOverlay(({ op }) => {
    openEqOverlay();
    const content = op('.eq-content');
    content.clientHeight = 400;
    const advanced = op('.eq-advanced');
    const calls = [];
    advanced.scrollIntoView = (options) => calls.push(options);
    advanced.getBoundingClientRect = () => ({ height: 220 });

    advanced.open = false;
    advanced.dispatchEvent(new Event('toggle'));
    assert.deepEqual(calls, [], 'closing does not scroll');

    advanced.open = true;
    advanced.dispatchEvent(new Event('toggle'));
    assert.deepEqual(calls, [{ behavior: 'smooth', block: 'end' }]);

    globalThis.window.matchMedia = (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' });
    advanced.dispatchEvent(new Event('toggle'));
    assert.deepEqual(calls.at(-1), { behavior: 'auto', block: 'end' });

    // Taller than the scroller: show its top (the summary) rather than its end.
    advanced.getBoundingClientRect = () => ({ height: 600 });
    advanced.dispatchEvent(new Event('toggle'));
    assert.deepEqual(calls.at(-1), { behavior: 'auto', block: 'start' });

    delete advanced.scrollIntoView;
    content.scrollHeight = 900;
    advanced.dispatchEvent(new Event('toggle'));
    assert.equal(content.scrollTop, 900, 'falls back to scrolling the content to the end');

    const stations = op('[data-eq-stations]');
    const stationCalls = [];
    stations.scrollIntoView = (options) => stationCalls.push(options);
    stations.getBoundingClientRect = () => ({ height: 200 });
    stations.open = true;
    stations.dispatchEvent(new Event('toggle'));
    assert.deepEqual(stationCalls, [{ behavior: 'auto', block: 'end' }]);
  });
});

test('double-click resets a band to 0 dB, Preamp to 0 dB and Q to its default', () => {
  withOverlay(({ op, slider, change }) => {
    const root = openEqOverlay();
    const host = op('band-label');
    change(6);
    assert.equal(loadEqState().global.bands[0], 6);
    assert.equal(host.style['--eq-fill-top'], '25.00%', 'the fill rises from 0 dB to +6 dB');
    assert.equal(host.style['--eq-fill-height'], '25.00%');
    assert.equal(host.classList.contains('is-changed'), true);

    const reset = fire(root, 'dblclick', slider);
    flushEqPersistence();
    assert.equal(reset.defaultPrevented, true);
    assert.equal(slider.value, '0');
    assert.equal(loadEqState().global.bands[0], 0);
    assert.equal(host.style['--eq-fill-height'], '0.00%');
    assert.equal(host.classList.contains('is-changed'), false);
    assert.equal(op('[data-eq-announcement]').textContent, `${slider.getAttribute('aria-label')} reset.`);

    change(-4.5);
    assert.equal(host.classList.contains('is-cut'), true);
    assert.equal(host.style['--eq-fill-top'], '50.00%', 'a cut hangs below the 0 dB line');
    assert.equal(host.style['--eq-fill-height'], '18.75%');
    op('band-value').closest = (selector) => selector === '[data-eq-control]' ? host : null;
    fire(root, 'dblclick', op('band-value'));
    flushEqPersistence();
    assert.equal(loadEqState().global.bands[0], 0, 'double-clicking the readout resets too');

    slider.dataset = { kind: 'preamp' };
    change(-4);
    assert.equal(loadEqState().global.preamp, -4);
    fire(root, 'dblclick', slider);
    flushEqPersistence();
    assert.equal(loadEqState().global.preamp, 0);

    slider.dataset = { kind: 'q', index: '3' };
    change(3);
    assert.equal(loadEqState().global.q[3], 3);
    fire(root, 'dblclick', slider);
    flushEqPersistence();
    assert.equal(loadEqState().global.q[3], EQ_DEFAULT_Q[3]);
    assert.equal(host.classList.contains('is-changed'), false);

    // A locked (assigned preset) control ignores the gesture.
    slider.dataset = { kind: 'band', index: '0' };
    change(2);
    slider.disabled = true;
    fire(root, 'dblclick', slider);
    flushEqPersistence();
    assert.equal(loadEqState().global.bands[0], 2);
  });
});

test('knob angles: Preamp is 0 dB at the top and Q turns on a log scale', () => {
  assert.equal(eqKnobAngle('preamp', 0), 0);
  assert.equal(eqKnobAngle('preamp', -12), -135);
  assert.equal(eqKnobAngle('preamp', 6), 135);
  assert.equal(eqKnobAngle('q', 0.25), -135);
  assert.equal(eqKnobAngle('q', 8), 135);
  assert.ok(Math.abs(eqKnobAngle('q', Math.SQRT2)) < 1e-9, 'the peaking default points straight up');
  for (const value of [-12, -6.5, 0, 2.5, 6]) assert.equal(eqKnobValue('preamp', eqKnobAngle('preamp', value)), value);
  for (const value of [0.25, 1, 2.5, 8]) assert.equal(eqKnobValue('q', eqKnobAngle('q', value)), value);
  assert.equal(eqKnobValue('preamp', 400), 6, 'turns clamp to the end stops');
});

test('knob drag and wheel turn the real range input and redraw the EQ curve', () => {
  withOverlay(({ op, slider, document, change }) => {
    slider.dataset = { kind: 'preamp' };
    const root = openEqOverlay();
    const host = op('band-label');
    const curvePath = op('[data-eq-response]');
    const fillPath = op('[data-eq-response-fill]');
    const flatCurve = curvePath.getAttribute('d');
    const knob = document.createElement('i');
    let captured = null;
    knob.closest = (selector) => selector === '[data-eq-knob]' ? knob : host;
    knob.setPointerCapture = (id) => { captured = id; };
    knob.hasPointerCapture = (id) => captured === id;
    knob.releasePointerCapture = () => { captured = null; };

    const down = fire(root, 'pointerdown', knob, { button: 0, pointerId: 7, clientX: 100, clientY: 200 });
    assert.equal(down.defaultPrevented, true);
    assert.equal(captured, 7);
    assert.equal(document.activeElement, slider, 'the hidden range input takes focus');
    assert.equal(host.classList.contains('is-dragging'), true);
    fire(root, 'pointermove', knob, { pointerId: 7, clientX: 100, clientY: 194 });
    fire(root, 'pointermove', knob, { pointerId: 7, clientX: 100, clientY: 193 });
    assert.equal(Number(slider.value), 0, 'one pixel past the detent stays within the first half-dB step');
    const firstAngle = parseFloat(host.style['--eq-knob-angle']);
    assert.ok(firstAngle > 0 && firstAngle < 2, 'the visible preamp knob leaves the center continuously');
    // After detent compression and half-dB rounding, 60 px up gives +3 dB.
    fire(root, 'pointermove', knob, { pointerId: 7, clientX: 100, clientY: 140 });
    assert.equal(slider.value, '3');
    assert.equal(host.style['--eq-knob-angle'], '63.8deg');
    assert.equal(host.style['--eq-arc-from'], '135.0px');
    assert.equal(host.style['--eq-arc-len'], '63.8px');
    assert.equal(host.classList.contains('is-changed'), true);
    assert.notEqual(curvePath.getAttribute('d'), flatCurve, 'the response curve follows the knob');
    assert.match(fillPath.getAttribute('d'), /^M0\.0 [\d.]+ .* L640\.0 58 L0 58 Z$/);
    // Dragging right (horizontal) turns clockwise too; dragging left returns back to +3 dB.
    fire(root, 'pointermove', knob, { pointerId: 7, clientX: 130, clientY: 140 });
    assert.equal(slider.value, '4.5', 'horizontal drag right increases cleanly');
    fire(root, 'pointermove', knob, { pointerId: 7, clientX: 100, clientY: 140 });
    assert.equal(slider.value, '3', 'horizontal drag left decreases cleanly');
    fire(root, 'pointermove', knob, { pointerId: 8, clientX: 100, clientY: 0 });
    assert.equal(slider.value, '3', 'another pointer does not turn it');
    fire(root, 'pointerup', knob, { pointerId: 7 });
    assert.equal(captured, null);
    assert.equal(host.classList.contains('is-dragging'), false);
    fire(root, 'pointermove', knob, { pointerId: 7, clientY: 0 });
    assert.equal(slider.value, '3', 'the drag ended');
    flushEqPersistence();
    assert.equal(loadEqState().global.preamp, 3);

    const up = fire(root, 'wheel', knob, { deltaY: 100, deltaX: 0, deltaMode: 0 });
    assert.equal(up.defaultPrevented, true, 'the modal does not scroll under the knob');
    assert.equal(slider.value, '3.5');
    fire(root, 'wheel', knob, { deltaY: -3, deltaX: 0, deltaMode: 1 });
    assert.equal(slider.value, '3', 'three lines up are one notch counter-clockwise');
    fire(root, 'wheel', knob, { deltaY: -40, deltaX: 0, deltaMode: 0 });
    assert.equal(slider.value, '3', 'small touchpad deltas add up first');
    fire(root, 'wheel', knob, { deltaY: -60, deltaX: 0, deltaMode: 0 });
    assert.equal(slider.value, '2.5');
    const zoom = fire(root, 'wheel', knob, { deltaY: -100, deltaX: 0, deltaMode: 0, ctrlKey: true });
    assert.equal(zoom.defaultPrevented, false);
    flushEqPersistence();
    assert.equal(loadEqState().global.preamp, 2.5);

    slider.dataset = { kind: 'q', index: '0' };
    change(1);
    fire(root, 'wheel', knob, { deltaY: 100, deltaX: 0, deltaMode: 0 });
    flushEqPersistence();
    assert.ok(loadEqState().global.q[0] > 1, 'wheel down (clockwise) widens Q');

    slider.dataset = { kind: 'band', index: '0' };
    change(0);
    fire(root, 'wheel', slider, { deltaY: 200, deltaX: 0, deltaMode: 0 });
    flushEqPersistence();
    assert.equal(loadEqState().global.bands[0], 1, 'two notches over a band fader add 1 dB');
  });
});

test('the EQ markup keeps real inputs under its studio knobs and loads eq.css', () => {
  const overlay = readFileSync(new URL('../src/lib/eq-overlay.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/eq.css', import.meta.url), 'utf8');
  assert.match(overlay, /^if \(import\.meta\.env\) import\.meta\.glob\('\.\.\/styles\/eq\.css', \{ eager: true \}\);/m);
  assert.match(overlay, /data-eq-response-fill/);
  assert.match(overlay, /class="eq-width eq-knob-host" data-eq-control>\s*\$\{knobMarkup\(\)\}/);
  assert.match(overlay, /<input type="range" min="\$\{EQ_MIN_Q\}" max="\$\{EQ_MAX_Q\}" step="any"/);
  assert.match(css, /\.eq-modal \.eq-widths \{\s*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
  for (const source of [overlay, css]) assert.ok(/^[\x00-\x7f]*$/.test(source), 'ASCII only');
});

test('station filters intersect playlist, favorite, media type and search, and reset in one click', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const sports = { id: 'playlist:one', type: 'tv', title: 'Sports TV' };
  const radio = { id: 'playlist:two', type: 'radio', title: 'Sports FM' };
  await loadPlaylists(async () => ({ playlists: [
    { id: 'list1', name: 'Sport', items: [sports, radio] },
    { id: 'list2', name: 'Other', items: [{ id: 'playlist:three', type: 'tv', title: 'Sports news' }] },
  ] }));
  withOverlay(({ op, action, document }) => {
    getState().favorites = [sports, radio];
    openEqOverlay();
    op('[data-eq-stations]').open = true;
    emit('playlists-change');
    const count = () => op('.eq-station-list').children.length;
    const press = (label) => op(label).dispatchEvent(new Event('click'));
    assert.equal(count(), 3);
    press('Favorites');
    press('TV');
    assert.equal(op('Favorites').getAttribute('aria-pressed'), 'true');
    assert.equal(op('TV').getAttribute('aria-pressed'), 'true');
    assert.equal(count(), 1);
    press('Radio');
    assert.equal(op('TV').getAttribute('aria-pressed'), 'false');
    const playlist = op('#eq-playlist-filter');
    playlist.value = 'list1';
    playlist.dispatchEvent(new Event('change'));
    const search = op('#eq-station-filter');
    search.value = 'FM';
    search.dispatchEvent(new Event('input'));
    assert.equal(count(), 1);
    playlist.value = 'list2';
    playlist.dispatchEvent(new Event('change'));
    assert.equal(count(), 0);
    assert.match(op('[data-eq-station-message]').textContent, /No stations match/);
    assert.equal(action('clear-filters').hidden, false);
    action('clear-filters').dispatchEvent(new Event('click'));
    assert.equal(document.activeElement, search);
    assert.equal(search.value, '');
    assert.equal(playlist.value, '');
    assert.equal(op('All').getAttribute('aria-pressed'), 'true');
    assert.match(op('[data-eq-station-count]').textContent, /3 matching/);
    assert.equal(count(), 3);
  });
});

test('shelf and peaking knobs snap at their defaults, release past seven degrees and allow fine drag', () => {
  for (const index of [0, 1, 9]) withOverlay(({ op, slider, document }) => {
    slider.dataset = { kind: 'q', index: String(index) };
    const root = openEqOverlay();
    const host = op('band-label');
    const knob = document.createElement('i');
    knob.closest = (selector) => selector === '[data-eq-knob]' ? knob : host;
    knob.setPointerCapture = () => {};
    const move = (x, shiftKey = false) => fire(root, 'pointermove', knob, { pointerId: 1, clientX: x, clientY: 0, shiftKey });
    fire(root, 'pointerdown', knob, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    move(6);
    assert.equal(Number(slider.value), EQ_DEFAULT_Q[index]);
    assert.equal(host.classList.contains('is-centered'), true);
    move(7);
    const offset = () => eqKnobAngle('q', Number(slider.value)) - eqKnobAngle('q', EQ_DEFAULT_Q[index]);
    assert.ok(offset() > 0 && offset() < 2, 'one pixel out of the detent moves less than two degrees');
    assert.equal(host.classList.contains('is-centered'), false);
    move(-7);
    assert.ok(offset() < 0 && offset() > -2, 'release is continuous on the other side');
    move(-6);
    assert.equal(Number(slider.value), EQ_DEFAULT_Q[index]);
    move(-10, true);
    assert.ok(Number(slider.value) < EQ_DEFAULT_Q[index]);
    fire(root, 'pointerup', knob, { pointerId: 1 });
  });
});

test('Issue 6: Bypass is off and disabled while the curve is flat, and works once it has gain', () => {
  withOverlay(({ action, op, change }) => {
    // An old stored Bypass flag on a flat curve does not show as bypassed.
    saveEqState(setScopedEq(loadEqState(), '', false, { bypassed: true }));
    openEqOverlay();
    const bypass = op('[data-eq-bypass]');
    assert.equal(bypass.disabled, true);
    assert.equal(bypass.checked, false);
    bypass.checked = true;
    bypass.dispatchEvent(new Event('change'));
    assert.equal(bypass.checked, false, 'a flat curve ignores the Bypass switch');
    assert.equal(loadEqState().global.bypassed, true, 'the stored flag is left as it was');

    change(4);
    assert.equal(bypass.disabled, false);
    assert.equal(bypass.checked, true, 'with gain the stored flag shows again');
    bypass.checked = false;
    bypass.dispatchEvent(new Event('change'));
    assert.equal(loadEqState().global.bypassed, false);
    bypass.checked = true;
    bypass.dispatchEvent(new Event('change'));
    assert.equal(loadEqState().global.bypassed, true);
    assert.equal(bypass.checked, true);

    action('reset').dispatchEvent(new Event('click'));
    assert.equal(bypass.disabled, true, 'Reset leaves nothing to bypass');
    assert.equal(bypass.checked, false);

    change(-3);
    assert.equal(bypass.disabled, false);
    const select = op('[data-eq-preset]');
    select.value = 'builtin:flat';
    select.dispatchEvent(new Event('change'));
    assert.equal(bypass.disabled, true, 'the Flat preset leaves nothing to bypass');
    assert.equal(bypass.checked, false);
  });
});

test('cutoff handle math formats, maps logarithmically, snaps at edges, and steps cleanly', () => {
  assert.equal(formatCutoffHz(0), 'Off');
  assert.equal(formatCutoffHz(80), '80 Hz');
  assert.equal(formatCutoffHz(1000), '1 kHz');
  assert.equal(formatCutoffHz(8500), '8.5 kHz');
  assert.equal(formatCutoffHz(20000), '20 kHz');

  assert.equal(cutoffRatioFromHz('highPass', 0), 0);
  assert.equal(cutoffRatioFromHz('lowPass', 0), 1);
  assert.ok(Math.abs(cutoffRatioFromHz('highPass', 200) - Math.log(200 / 20) / Math.log(1000)) < 1e-9);
  assert.equal(cutoffHzFromRatio('highPass', 0.002), 0, 'far left snaps HPF Off');
  assert.equal(cutoffHzFromRatio('highPass', 0.9), 600, 'HPF clamps at 600 Hz');
  assert.equal(cutoffHzFromRatio('lowPass', 0.998), 0, 'far right snaps LPF Off');
  assert.equal(cutoffHzFromRatio('lowPass', 0.1), 1000, 'LPF clamps at 1 kHz');

  assert.equal(stepCutoffHz('highPass', 0, 1), 25);
  assert.ok(stepCutoffHz('highPass', 25, 1) > 25);
  assert.equal(stepCutoffHz('highPass', 20, -1), 0);
  const lpStart = stepCutoffHz('lowPass', 0, -1);
  assert.ok(lpStart >= 1000 && lpStart < 20000);
  assert.equal(stepCutoffHz('lowPass', lpStart, 1), 0);
});

test('draggable HPF and LPF handles update audio, curve, readouts, presets, keyboard, and Reset to flat', () => {
  withOverlay(({ action, op, document }) => {
    const root = openEqOverlay();
    const wrap = op('[data-eq-response-wrap]');
    wrap.getBoundingClientRect = () => ({ left: 100, width: 640, right: 740 });
    const hp = op('[data-eq-cutoff="highPass"]');
    const lp = op('[data-eq-cutoff="lowPass"]');
    const hpReadout = op('[data-eq-cutoff-readout="highPass"]');
    const lpReadout = op('[data-eq-cutoff-readout="lowPass"]');
    const hpShade = op('[data-eq-cutoff-shade="highPass"]');
    const lpShade = op('[data-eq-cutoff-shade="lowPass"]');
    const bypass = op('[data-eq-bypass]');
    const curvePath = op('[data-eq-response]');

    let captured = null;
    for (const [el, kind] of [[hp, 'highPass'], [lp, 'lowPass']]) {
      el.dataset.eqCutoff = kind;
      el.closest = (selector) => selector === '[data-eq-cutoff]' ? el : null;
      el.setPointerCapture = (id) => { captured = id; };
      el.hasPointerCapture = (id) => captured === id;
      el.releasePointerCapture = () => { captured = null; };
    }

    const flatPath = curvePath.getAttribute('d');
    assert.equal(hpReadout.textContent, 'Off');
    assert.equal(lpReadout.textContent, 'Off');
    assert.equal(bypass.disabled, true);

    // Drag HPF to ~80 Hz (log(80/20)/log(1000) = 0.2007 -> x = 100 + 640 * 0.2007 = 228.4).
    const downHp = fire(root, 'pointerdown', hp, { button: 0, pointerId: 3, clientX: 100 });
    assert.equal(downHp.defaultPrevented, true);
    assert.equal(captured, 3);
    assert.equal(document.activeElement, hp);
    assert.equal(hp.classList.contains('is-dragging'), true);
    fire(root, 'pointermove', hp, { pointerId: 3, clientX: 100 + 640 * cutoffRatioFromHz('highPass', 80) });
    assert.equal(hpReadout.textContent, 'HP 80 Hz');
    assert.equal(hp.getAttribute('aria-valuetext'), '80 hertz');
    assert.equal(hp.classList.contains('is-active'), true);
    assert.ok(Number(hpShade.getAttribute('width')) > 100);
    assert.equal(bypass.disabled, false, 'active HPF enables Bypass even with flat bands');
    assert.notEqual(curvePath.getAttribute('d'), flatPath, 'response graph redraws with HPF rolloff');
    fire(root, 'pointerup', hp, { pointerId: 3 });
    assert.equal(captured, null);
    assert.equal(hp.classList.contains('is-dragging'), false);
    assert.equal(loadEqState().global.highPassHz, 80, 'pointerup commits HPF immediately');

    // Drag LPF to ~8.5 kHz.
    fire(root, 'pointerdown', lp, { button: 0, pointerId: 4, clientX: 740 });
    fire(root, 'pointermove', lp, { pointerId: 4, clientX: 100 + 640 * cutoffRatioFromHz('lowPass', 8500) });
    assert.equal(lpReadout.textContent, 'LP 8.5 kHz');
    assert.equal(lp.getAttribute('aria-valuetext'), '8.5 kilohertz');
    assert.ok(Number(lpShade.getAttribute('width')) > 50);
    fire(root, 'pointerup', lp, { pointerId: 4 });
    assert.equal(loadEqState().global.lowPassHz, 8500);

    // Save custom preset preserves HPF & LPF, Reset to flat clears them, selecting preset restores them.
    op('[data-eq-preset-name]').value = 'Telephone Cut';
    action('new-preset').dispatchEvent(new Event('click'));
    const presetEntry = Object.entries(loadEqState().customPresets).find(([, p]) => p.name === 'Telephone Cut');
    assert.ok(presetEntry);
    assert.equal(presetEntry[1].highPassHz, 80);
    assert.equal(presetEntry[1].lowPassHz, 8500);

    action('reset').dispatchEvent(new Event('click'));
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 0);
    assert.equal(loadEqState().global.lowPassHz, 0);
    assert.equal(hpReadout.textContent, 'Off');
    assert.equal(lpReadout.textContent, 'Off');
    assert.equal(bypass.disabled, true);

    const select = op('[data-eq-preset]');
    select.value = customEqPresetId(presetEntry[0]);
    select.dispatchEvent(new Event('change'));
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 80);
    assert.equal(loadEqState().global.lowPassHz, 8500);

    // Double-click resets each handle to Off.
    const dbl = fire(root, 'dblclick', hp);
    assert.equal(dbl.defaultPrevented, true);
    assert.equal(loadEqState().global.highPassHz, 0);
    assert.equal(hpReadout.textContent, 'Off');
    assert.match(op('[data-eq-announcement]').textContent, /high-pass filter reset/i);

    fire(root, 'dblclick', lp);
    assert.equal(loadEqState().global.lowPassHz, 0);
    assert.equal(lpReadout.textContent, 'Off');

    // Keyboard Arrow, Home/End, and Wheel adjust cutoffs cleanly.
    const keyRight = fire(root, 'keydown', hp, { key: 'ArrowRight' });
    assert.equal(keyRight.defaultPrevented, true);
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 25);
    fire(root, 'keydown', hp, { key: 'End' });
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 600);
    fire(root, 'keydown', hp, { key: 'Home' });
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 0);

    fire(root, 'keydown', lp, { key: 'ArrowLeft' });
    flushEqPersistence();
    const steppedLp = loadEqState().global.lowPassHz;
    assert.ok(steppedLp >= 1000 && steppedLp < 20000);
    fire(root, 'wheel', lp, { deltaY: -100, deltaX: 0, deltaMode: 0 });
    flushEqPersistence();
    assert.ok(loadEqState().global.lowPassHz < steppedLp, 'wheel adjusts LPF cutoff');
    fire(root, 'keydown', lp, { key: 'End' });
    flushEqPersistence();
    assert.equal(loadEqState().global.lowPassHz, 0);

    // Dragging back to far-left edge snaps HPF Off.
    fire(root, 'pointerdown', hp, { button: 0, pointerId: 5, clientX: 100 });
    fire(root, 'pointermove', hp, { pointerId: 5, clientX: 250 });
    assert.ok(hp.classList.contains('is-active'));
    fire(root, 'pointermove', hp, { pointerId: 5, clientX: 100 });
    fire(root, 'pointerup', hp, { pointerId: 5 });
    assert.equal(loadEqState().global.highPassHz, 0);
    assert.equal(hpReadout.textContent, 'Off');
  });
});

test('filter slope buttons update response curve, persist across presets, and respect lock state', () => {
  withOverlay(({ action, op, current }) => {
    const root = openEqOverlay();
    const slope12 = op('[data-eq-slope="12"]');
    const slope24 = op('[data-eq-slope="24"]');
    const slope48 = op('[data-eq-slope="48"]');
    const hp = op('[data-eq-cutoff="highPass"]');
    const curvePath = op('[data-eq-response]');

    hp.dataset.eqCutoff = 'highPass';
    hp.closest = (selector) => selector === '[data-eq-cutoff]' ? hp : null;

    assert.equal(slope12.getAttribute('aria-pressed'), 'true');
    assert.equal(slope24.getAttribute('aria-pressed'), 'false');
    assert.equal(slope48.getAttribute('aria-pressed'), 'false');

    // Enable HPF at 250 Hz, then switch slope from 12 dB to 48 dB Brickwall.
    fire(root, 'keydown', hp, { key: 'End' }); // 600 Hz
    flushEqPersistence();
    const path12 = curvePath.getAttribute('d');

    slope48.dispatchEvent(new Event('click'));
    assert.equal(loadEqState().global.passSlope, 48);
    assert.equal(slope48.getAttribute('aria-pressed'), 'true');
    assert.equal(slope12.getAttribute('aria-pressed'), 'false');
    assert.notEqual(curvePath.getAttribute('d'), path12, 'Brickwall 48 dB changes the drawn response curve');
    assert.match(op('[data-eq-announcement]').textContent, /brickwall 48 db/i);

    // Custom preset saves and restores passSlope.
    const nameInput = op('[data-eq-preset-name]');
    nameInput.value = 'Brickwall Hiss Cut';
    nameInput.dispatchEvent(new Event('input'));
    action('new-preset').dispatchEvent(new Event('click'));
    const entry = Object.entries(loadEqState().customPresets).find(([, p]) => p.name === 'Brickwall Hiss Cut');
    assert.ok(entry);
    assert.equal(entry[1].passSlope, 48);

    // Assigning a preset locks the slope buttons until Edit preset is active.
    saveEqState(setStationEqPreset(loadEqState(), [current.id], customEqPresetId(entry[0])));
    emit('eq-scope-change');
    assert.equal(slope12.disabled, true);
    assert.equal(slope24.disabled, true);
    assert.equal(slope48.disabled, true);
    slope24.dispatchEvent(new Event('click'));
    assert.equal(loadEqState().customPresets[entry[0]].passSlope, 48);
  });
});

test('Issue 6: filter slope group stays visually inactive until HPF or LPF is engaged', () => {
  const overlay = readFileSync(new URL('../src/lib/eq-overlay.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/eq.css', import.meta.url), 'utf8');
  assert.match(overlay, /data-eq-slope-group data-pass-active="false"/, 'slope group defaults to inactive');
  assert.match(
    css,
    /\.eq-modal \.eq-slope-group\[data-pass-active="true"\] \.eq-slope-btn\[aria-pressed="true"\]\s*\{[^}]*color:\s*var\(--accent-strong\);/,
    'accent highlight is gated on data-pass-active="true"',
  );
  assert.match(
    css,
    /@media \(forced-colors: active\)[\s\S]*\.eq-modal \.eq-slope-group\[data-pass-active="true"\] \.eq-slope-btn\[aria-pressed="true"\]\s*\{[^}]*Highlight/,
    'forced-colors Highlight is gated on data-pass-active="true"',
  );
  assert.doesNotMatch(
    css,
    /\.eq-modal \.eq-slope-btn\[aria-pressed="true"\]/,
    'bare pressed slope selector must not apply active accent highlight without data-pass-active',
  );

  withOverlay(({ action, op }) => {
    const root = openEqOverlay();
    const slopeGroup = op('[data-eq-slope-group]');
    const slope12 = op('[data-eq-slope="12"]');
    const slope48 = op('[data-eq-slope="48"]');
    const hp = op('[data-eq-cutoff="highPass"]');
    const lp = op('[data-eq-cutoff="lowPass"]');

    hp.dataset.eqCutoff = 'highPass';
    hp.closest = (selector) => selector === '[data-eq-cutoff]' ? hp : null;
    lp.dataset.eqCutoff = 'lowPass';
    lp.closest = (selector) => selector === '[data-eq-cutoff]' ? lp : null;

    // Neither HPF nor LPF engaged: group is inactive, even after pre-selecting Brickwall.
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'false');
    assert.equal(slope12.getAttribute('aria-pressed'), 'true');
    assert.equal(slope48.disabled, false);

    slope48.dispatchEvent(new Event('click'));
    assert.equal(loadEqState().global.passSlope, 48);
    assert.equal(slope48.getAttribute('aria-pressed'), 'true');
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'false', 'Brickwall alone does not mark slope active when cutoffs are 0');

    // Engaging HPF flips data-pass-active to true; resetting HPF returns it to false.
    fire(root, 'keydown', hp, { key: 'ArrowRight' });
    flushEqPersistence();
    assert.ok(loadEqState().global.highPassHz > 0);
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'true');

    fire(root, 'dblclick', hp);
    assert.equal(loadEqState().global.highPassHz, 0);
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'false');

    // Engaging LPF flips data-pass-active to true; Reset to flat flips it back to false.
    fire(root, 'keydown', lp, { key: 'ArrowLeft' });
    flushEqPersistence();
    assert.ok(loadEqState().global.lowPassHz > 0);
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'true');

    action('reset').dispatchEvent(new Event('click'));
    flushEqPersistence();
    assert.equal(loadEqState().global.highPassHz, 0);
    assert.equal(loadEqState().global.lowPassHz, 0);
    assert.equal(slopeGroup.getAttribute('data-pass-active'), 'false');
  });
});

test('dragging from inside the EQ modal onto the backdrop does not close it, while direct backdrop click closes it', () => {
  withOverlay(({ op }) => {
    const root = openEqOverlay();
    const inner = op('[data-eq-preset-name]');

    // Press inside modal, drag out, release on backdrop -> stays open!
    fire(root, 'pointerdown', inner);
    fire(root, 'mousedown', inner);
    fire(root, 'click', root);
    assert.notEqual(root.removed, true, 'drag from inside to backdrop must not close the modal');

    // Direct press and click on backdrop -> closes!
    fire(root, 'pointerdown', root);
    fire(root, 'mousedown', root);
    fire(root, 'click', root);
    assert.equal(root.removed, true, 'direct backdrop click closes the modal');
  });
});

test('Reset to flat and Save/Rename preset buttons disable when no-op and update live, and text inputs disable autofill', () => {
  const overlaySource = readFileSync(new URL('../src/lib/eq-overlay.js', import.meta.url), 'utf8');
  const eqCss = readFileSync(new URL('../src/styles/eq.css', import.meta.url), 'utf8');
  const baseCss = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(
    overlaySource,
    /id="eq-preset-name"[^>]*autocomplete="off"[^>]*autocorrect="off"[^>]*autocapitalize="off"[^>]*spellcheck="false"/,
    'preset name input disables browser autofill and spellcheck',
  );
  assert.match(eqCss, /\.eq-modal select option:disabled\s*\{[^}]*background-color:\s*var\(--bg-elev-2\);[^}]*color:\s*var\(--text-mute\);/);
  assert.match(baseCss, /\[data-theme='studio'\][\s\S]*?color-scheme:\s*dark;/);
  assert.match(baseCss, /\.modal select option:disabled[\s\S]*?color:\s*var\(--text-mute\);/);

  withOverlay(({ action, op, change }) => {
    openEqOverlay();
    const resetBtn = action('reset');
    const newPresetBtn = action('new-preset');
    const renameBtn = action('rename-preset');
    const nameInput = op('[data-eq-preset-name]');

    // Fresh flat curve: Reset to flat is disabled; empty name disables Save new preset & Rename.
    assert.equal(resetBtn.disabled, true, 'Reset to flat disabled when curve is flat');
    assert.equal(newPresetBtn.disabled, true, 'Save new preset disabled when name is empty');
    assert.equal(renameBtn.disabled, true, 'Rename preset disabled when no custom preset selected');

    // Non-flat curve enables Reset to flat; Reset disables it again.
    change(3);
    assert.equal(resetBtn.disabled, false, 'Reset to flat enabled when band has gain');
    resetBtn.dispatchEvent(new Event('click'));
    assert.equal(resetBtn.disabled, true, 'Reset to flat disabled again after reset');

    // Typing whitespace keeps Save new preset disabled; typing a name enables it live.
    nameInput.value = '   ';
    nameInput.dispatchEvent(new Event('input'));
    assert.equal(newPresetBtn.disabled, true);
    nameInput.value = 'Warm Radio';
    nameInput.dispatchEvent(new Event('input'));
    assert.equal(newPresetBtn.disabled, false);

    // After saving, both Save new preset and Rename stay disabled until the user changes the name.
    newPresetBtn.dispatchEvent(new Event('click'));
    assert.equal(nameInput.value, 'Warm Radio');
    assert.equal(newPresetBtn.disabled, true, 'Save new preset disabled when custom preset name is unchanged');
    assert.equal(renameBtn.disabled, true, 'Rename disabled when name is unchanged');
    nameInput.value = 'Warm Radio 2';
    nameInput.dispatchEvent(new Event('input'));
    assert.equal(newPresetBtn.disabled, false, 'Save new preset enabled when name is changed');
    assert.equal(renameBtn.disabled, false, 'Rename enabled when name is changed');
    nameInput.value = '';
    nameInput.dispatchEvent(new Event('input'));
    assert.equal(newPresetBtn.disabled, true);
    assert.equal(renameBtn.disabled, true);
  });
});

test('Hide built-in presets removes Built-in optgroup, shows empty custom hint, preserves active curve, and restores cleanly', () => {
  withOverlay(({ action, op }) => {
    const rock = getBuiltInEqPreset('rock');
    saveEqState(setScopedEq(freshEqState(), '', false, rock));
    openEqOverlay();
    const select = op('[data-eq-preset]');
    const hideBox = op('[data-eq-hide-builtins]');
    const groupLabels = () => select.children
      .filter((child) => child.tagName === 'OPTGROUP')
      .map((child) => child.label);

    assert.equal(hideBox.checked, false);
    assert.deepEqual(groupLabels(), ['Built-in presets']);
    assert.equal(select.value, 'builtin:rock');

    // Checking Hide built-in presets hides Built-in optgroup and shows disabled empty notice without altering the curve.
    hideBox.checked = true;
    hideBox.dispatchEvent(new Event('change'));
    assert.equal(loadEqState().hideBuiltInPresets, true);
    assert.deepEqual(groupLabels(), []);
    assert.equal(select.value, 'builtin:rock');
    assert.ok(!select.children.some(child => child.textContent === 'Manual curve'));
    const emptyOption = select.children.find((child) => child.textContent === 'No custom presets yet');
    assert.ok(emptyOption, 'shows "No custom presets yet" when zero custom presets exist');
    assert.equal(emptyOption.disabled, true);
    assert.deepEqual(loadEqState().global.bands, rock.bands, 'active built-in curve stays intact');
    assert.equal(loadEqState().global.presetId, 'rock', 'built-in identity is preserved');

    // Unchecking Hide built-in presets brings Built-in presets and builtin:rock right back.
    hideBox.checked = false;
    hideBox.dispatchEvent(new Event('change'));
    assert.equal(loadEqState().hideBuiltInPresets, false);
    assert.deepEqual(groupLabels(), ['Built-in presets']);
    assert.equal(select.value, 'builtin:rock');

    // Re-checking Hide built-in presets and saving a custom preset replaces the empty hint with Custom presets.
    hideBox.checked = true;
    hideBox.dispatchEvent(new Event('change'));
    const nameInput = op('[data-eq-preset-name]');
    nameInput.value = 'My Studio Curve';
    nameInput.dispatchEvent(new Event('input'));
    action('new-preset').dispatchEvent(new Event('click'));
    assert.deepEqual(groupLabels(), ['Custom presets']);
    assert.equal(select.children.some((child) => child.textContent === 'No custom presets yet'), false);

    // Unchecking again shows both Built-in presets and Custom presets while keeping the selected custom preset.
    hideBox.checked = false;
    hideBox.dispatchEvent(new Event('change'));
    assert.deepEqual(groupLabels(), ['Built-in presets', 'Custom presets']);
    assert.match(select.value, /^custom:/);
  });
});

test('Quick EQ preset menu portals streamlined popover with header Flat reset, respects hideBuiltInPresets, selects presets in 1 click, and handles keyboard/dismissal', () => {
  const quickSource = readFileSync(new URL('../src/lib/eq-quick-menu.js', import.meta.url), 'utf8');
  assert.ok(/^[\x00-\x7f]*$/.test(quickSource), 'eq-quick-menu.js must be ASCII only');

  const previousDocument = globalThis.document;
  const previousStorage = globalThis.localStorage;
  const previousWindow = globalThis.window;
  const { currentItem: previousItem, favorites: previousFavorites } = getState();

  const stored = new Map();
  globalThis.localStorage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: (key) => stored.delete(key),
  };

  class MenuElement extends FakeElement {
    constructor(...args) {
      super(...args);
      this.parentNode = null;
    }
    appendChild(child) {
      child.parentNode = this;
      return super.appendChild(child);
    }
    remove() {
      this.removed = true;
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      }
      this.parentNode = null;
    }
    focus() { document.activeElement = this; }
    getBoundingClientRect() {
      if (this.id === 'player-eq') return { left: 260, right: 328, top: 700, bottom: 736, width: 68, height: 36 };
      if (this.id === 'player-eq-quick') return { left: 332, right: 354, top: 700, bottom: 736, width: 22, height: 36 };
      return { left: 0, right: 248, top: 0, bottom: 320, width: 248, height: 320 };
    }
  }

  const { elements, document } = createPlayerDom();
  const quickBtn = new MenuElement('player-eq-quick', 'button');
  quickBtn.setAttribute('aria-haspopup', 'menu');
  quickBtn.setAttribute('aria-expanded', 'false');
  document.register(quickBtn);
  elements['player-eq'].getBoundingClientRect = () => ({ left: 260, right: 328, top: 700, bottom: 736, width: 68, height: 36 });
  document.body = new MenuElement('body', 'body');
  document.createElement = (tag) => new MenuElement('', tag);
  document.visibilityState = 'visible';

  const docListeners = new EventTarget();
  document.addEventListener = (type, fn, opts) => docListeners.addEventListener(type, fn, opts);
  document.removeEventListener = (type, fn, opts) => docListeners.removeEventListener(type, fn, opts);
  document.dispatchDocEvent = (event) => docListeners.dispatchEvent(event);

  const winListeners = new EventTarget();
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1024,
    innerHeight: 768,
    setTimeout,
    clearTimeout,
    addEventListener: (type, fn, opts) => winListeners.addEventListener(type, fn, opts),
    removeEventListener: (type, fn, opts) => winListeners.removeEventListener(type, fn, opts),
    dispatchEvent: (event) => winListeners.dispatchEvent(event),
  };

  const applyCalls = [];
  const captureUi = initCaptureUi({
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, data: [] }) }),
    confirmImpl: () => false,
  });
  const quickMenu = initEqQuickMenu({
    button: quickBtn,
    applyEq: (opts) => applyCalls.push(opts),
  });

  const walk = (node, acc = []) => {
    if (!node) return acc;
    acc.push(node);
    for (const child of node.children || []) walk(child, acc);
    return acc;
  };
  const activePopover = () => document.body.children.find((n) => n.dataset?.eqQuickMenu === 'true') || null;
  const findAll = (pred) => walk(activePopover()).filter(pred);

  try {
    setCurrentItem(null);
    getState().favorites = [];
    saveEqState(freshEqState());

    // 1. Clicking #player-eq-quick opens the portaled popover on document.body above the button.
    quickBtn.dispatchEvent(new Event('click'));
    const menu = activePopover();
    assert.ok(menu, 'popover is portaled onto document.body');
    assert.equal(quickBtn.getAttribute('aria-expanded'), 'true');
    assert.equal(menu.style.left, '260px');
    assert.equal(menu.style.top, '372px');

    // Streamlined popover: no footer, no open-eq or toggle-bypass controls; header Flat pill is disabled when flat.
    assert.equal(findAll((n) => n.classList.contains('eq-quick-footer')).length, 0, 'bottom footer is removed');
    assert.equal(findAll((n) => n.dataset?.eqQuickAct === 'open-eq').length, 0, 'redundant Open Equalizer button is removed');
    assert.equal(findAll((n) => n.dataset?.eqQuickAct === 'toggle-bypass').length, 0, 'EQ On/Bypass pill is replaced by Flat');
    const flatPill = findAll((n) => n.classList.contains('eq-quick-flat'))[0];
    assert.ok(flatPill, 'header has Flat reset button');
    assert.equal(flatPill.textContent, 'Flat');
    assert.equal(flatPill.getAttribute('role'), 'menuitem');
    assert.equal(flatPill.getAttribute('aria-disabled'), 'true');
    assert.equal(flatPill.getAttribute('draggable'), 'true');
    assert.equal(flatPill.getAttribute('aria-current'), 'true');
    assert.equal(flatPill.classList.contains('is-flat'), true);

    // Built-in presets list omits duplicate 'flat'.
    const builtInBtns = findAll((n) => n.getAttribute('role') === 'menuitemradio');
    assert.equal(builtInBtns.length, BUILT_IN_EQ_PRESETS.length - 1);
    assert.equal(builtInBtns.some((n) => n.dataset.eqQuickPreset === 'flat'), false, 'Flat is not duplicated in Built-in list');

    // 2. Selecting a preset in 1 click updates state, calls applyEq({ immediate: true }), updates #player-eq-state, and closes menu.
    const rockBtn = builtInBtns.find((n) => n.dataset.eqQuickPreset === 'rock');
    rockBtn.dispatchEvent(new Event('click'));
    assert.equal(activePopover(), null, 'selecting a preset closes the quick menu');
    assert.equal(quickBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(loadEqState().global.presetId, 'rock');
    assert.equal(loadEqState().global.bypassed, false);
    assert.deepEqual(applyCalls.at(-1), { immediate: true });
    assert.equal(elements['player-eq-state'].textContent, 'Active');
    assert.equal(quickBtn.classList.contains('is-active'), true);

    // 3. Reopening with active Rock curve enables header Flat pill; clicking a preset while bypassed re-enables EQ.
    quickBtn.dispatchEvent(new Event('click'));
    const activeFlatPill = findAll((n) => n.classList.contains('eq-quick-flat'))[0];
    assert.equal(activeFlatPill.disabled, false);
    assert.equal(activeFlatPill.getAttribute('aria-current'), null);
    assert.equal(activeFlatPill.classList.contains('is-flat'), false);
    const activeRock = findAll((n) => n.dataset?.eqQuickPreset === 'rock')[0];
    assert.equal(activeRock.getAttribute('aria-checked'), 'true');
    assert.equal(activeRock.classList.contains('is-active'), true);
    closeEqQuickMenu({ restoreFocus: false });

    saveEqState(setEqBypassed(loadEqState(), '', false, true));
    quickBtn.dispatchEvent(new Event('click'));
    const bassBtn = findAll((n) => n.dataset?.eqQuickPreset === 'bass-boost')[0];
    bassBtn.dispatchEvent(new Event('click'));
    assert.equal(loadEqState().global.presetId, 'bass-boost');
    assert.equal(loadEqState().global.bypassed, false);
    assert.equal(elements['player-eq-state'].textContent, 'Active');

    // 4. hideBuiltInPresets hides Built-in presets and shows "No custom presets yet", while header Flat stays available.
    saveEqState(setHideBuiltInPresets(loadEqState(), true));
    quickBtn.dispatchEvent(new Event('click'));
    assert.equal(findAll((n) => n.getAttribute('role') === 'menuitemradio').length, 0);
    assert.ok(findAll((n) => n.textContent === 'No custom presets yet').length === 1);
    const customModeFlat = findAll((n) => n.classList.contains('eq-quick-flat'))[0];
    assert.ok(customModeFlat, 'header Flat button remains available in custom-only mode');
    assert.equal(customModeFlat.disabled, false);

    // Escape closes and returns focus to #player-eq-quick.
    const esc = new Event('keydown', { cancelable: true });
    Object.defineProperty(esc, 'key', { value: 'Escape' });
    document.dispatchDocEvent(esc);
    assert.equal(activePopover(), null);
    assert.equal(quickBtn.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, quickBtn, 'Escape returns focus to #player-eq-quick');

    // 5. Custom presets appear first when present and respect hideBuiltInPresets; keyboard Home -> ArrowDown -> Enter selects.
    const withCustom = setCustomEqPreset(loadEqState(), 'late-night', 'Late Night', { preamp: -2, bands: [2, 1] });
    saveEqState(withCustom);
    quickBtn.dispatchEvent(new Event('click'));
    const customItems = findAll((n) => n.getAttribute('role') === 'menuitemradio');
    assert.equal(customItems.length, 1);
    assert.equal(customItems[0].dataset.eqQuickPreset, 'custom:late-night');
    const homeEvt = new Event('keydown', { cancelable: true });
    Object.defineProperty(homeEvt, 'key', { value: 'Home' });
    document.dispatchDocEvent(homeEvt);
    const downEvt = new Event('keydown', { cancelable: true });
    Object.defineProperty(downEvt, 'key', { value: 'ArrowDown' });
    document.dispatchDocEvent(downEvt);
    assert.equal(document.activeElement, customItems[0], 'ArrowDown moves focus to the custom preset');
    const enterEvt = new Event('keydown', { cancelable: true });
    Object.defineProperty(enterEvt, 'key', { value: 'Enter' });
    document.dispatchDocEvent(enterEvt);
    assert.equal(activePopover(), null);
    assert.equal(loadEqState().global.presetId, 'custom:late-night');

    // 6. Clicking header Flat resets active target to flat (clearing bypass too) and closes menu.
    saveEqState(setEqBypassed(loadEqState(), '', false, true));
    quickBtn.dispatchEvent(new Event('click'));
    findAll((n) => n.classList.contains('eq-quick-flat'))[0].dispatchEvent(new Event('click'));
    assert.equal(activePopover(), null);
    assert.equal(loadEqState().global.presetId, 'flat');
    assert.equal(loadEqState().global.bypassed, false);
    assert.equal(elements['player-eq-state'].textContent, 'Flat');

    // 7. Outside pointerdown and window resize close the menu cleanly.
    quickBtn.dispatchEvent(new Event('click'));
    assert.ok(activePopover());
    const outside = new Event('pointerdown', { cancelable: true });
    Object.defineProperty(outside, 'target', { value: document.body });
    document.dispatchDocEvent(outside);
    assert.equal(activePopover(), null, 'outside click closes menu');

    quickBtn.dispatchEvent(new Event('click'));
    assert.ok(activePopover());
    globalThis.window.dispatchEvent(new Event('resize'));
    assert.equal(activePopover(), null, 'window resize closes menu');

    // 8. Per-station favorite override is targeted instead of global when playing a favorite with a saved curve.
    const favStation = { id: 'radio:fav-quick', type: 'radio', title: 'Jazz FM' };
    getState().favorites = [favStation];
    setCurrentItem(favStation);
    let favState = setHideBuiltInPresets(loadEqState(), false);
    favState = setScopedEq(favState, favStation.id, true, getBuiltInEqPreset('flat'));
    saveEqState(favState);
    quickBtn.dispatchEvent(new Event('click'));
    findAll((n) => n.dataset?.eqQuickPreset === 'jazz')[0].dispatchEvent(new Event('click'));
    assert.equal(loadEqState().favorites[favStation.id].presetId, 'jazz');
    assert.equal(loadEqState().global.presetId, 'flat', 'global curve untouched when station override is active');

    // Header Flat resets only the station favorite override back to flat.
    quickBtn.dispatchEvent(new Event('click'));
    findAll((n) => n.classList.contains('eq-quick-flat'))[0].dispatchEvent(new Event('click'));
    assert.equal(loadEqState().favorites[favStation.id].presetId, 'flat');
    assert.equal(loadEqState().global.presetId, 'flat');
  } finally {
    closeEqQuickMenu({ restoreFocus: false });
    quickMenu.destroy();
    captureUi?.destroy?.();
    cancelScheduledProfileHandoff();
    getState().favorites = previousFavorites;
    setCurrentItem(previousItem);
    globalThis.document = previousDocument;
    globalThis.localStorage = previousStorage;
    globalThis.window = previousWindow;
  }
});

test('de-esser preview uses the compressor transfer and the LR4 crossover', () => {
  const settings = { deEsserFreq: 7200 };
  for (const [deEsser, expected] of [[0, 0], [1, 8], [50, 22.75], [100, 39]]) {
    const { maxReduction } = deEsserSettings({ ...settings, deEsser }, 48000);
    assert.ok(Math.abs(maxReduction - expected) < 1e-9);
  }
  assert.equal(deEsserSettings({ deEsserFreq: 9500, deEsser: 70 }, 16000).frequency, 7200);
  assert.equal(getAudioSampleRate(), 48000);
  assert.equal(deEsserSettings({ ...settings, deEsser: 100 }, 8000).active, false);
  for (const rate of [44100, 48000, getAudioSampleRate()]) {
    assert.equal(deEsserHighBand(7200, 7200, rate), 0.5);
    assert.ok(deEsserHighBand(1000, 7200, rate) < 0.001);
    assert.ok(deEsserHighBand(18000, 7200, rate) > 0.99);
  }
});

test('De-Ess is the last vertical fader, with one status and a full Gain reduction meter below', () => {
  withOverlay(({ op }) => {
    setPlaying(false);
    const root = openEqOverlay();
    const html = root.innerHTML;
    const rack = html.split('<div class="eq-bands"')[1].split('</div>')[0];
    assert.equal((rack.match(/class="eq-band-slider"/g) || []).length, 12);
    assert.match(rack, /<span>16k<\/span>[\s\S]*min="0" max="100" step="1"[^>]*data-kind="deEsser" aria-orientation="vertical" aria-label="De-Esser strength"[\s\S]*<span>De-Ess<\/span>/);
    assert.doesNotMatch(html, /data-kind="deEsserFreq"/);
    const bar = html.split('<div class="eq-deesser"')[1].split('</div>')[0];
    assert.doesNotMatch(bar, /<input|>GR</);
    assert.match(bar, /data-eq-deesser-status[\s\S]*>Gain reduction<\/span>\s*<meter data-eq-gr/);
    assert.match(html, /data-eq-cutoff="deEsserFreq" role="slider" tabindex="0"[^>]*aria-label="De-Esser crossover frequency"[^>]*aria-valuemin="4000" aria-valuemax="10000"/);
    const slider = op('deEsser');
    const host = op('deEsser-label');
    const check = value => {
      const label = value ? value + '%' : 'Off';
      assert.equal(slider.getAttribute('aria-valuetext'), label);
      assert.equal(op('deEsser-output').textContent, label);
      assert.equal(host.classList.contains('is-changed'), value !== 0);
      assert.equal(host.style['--eq-fill-top'], (100 - value) + '%');
      assert.equal(host.style['--eq-fill-height'], value + '%');
      flushEqPersistence();
      assert.equal(loadEqState().global.deEsser, value);
    };
    check(0);
    slider.value = '65';
    fire(root, 'input', slider);
    check(65);
    fire(root, 'wheel', slider, { deltaX: 0, deltaY: 100 });
    check(66);
    fire(root, 'wheel', slider, { deltaX: 0, deltaY: 3500 });
    check(100);
    fire(root, 'dblclick', slider);
    check(0);
  });
});

test('the rack uses twelve flexible columns and reflows in very narrow containers', () => {
  const base = readFileSync(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  const studio = readFileSync(new URL('../src/styles/eq.css', import.meta.url), 'utf8');
  for (const sheet of [base, studio]) {
    assert.match(sheet, /\.eq-bands \{[^}]*grid-template-columns: repeat\(12, minmax\(0, 1fr\)\)/);
  }
  assert.match(base, /\.eq-band \{[^}]*min-width: 0/);
  assert.match(studio, /@container \(max-width: 454px\) \{\s*\.eq-modal \.eq-bands \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(studio, /\.eq-band\.is-deesser \{[^}]*--accent: var\(--eq-duck\)/);
});

test('crossover stays adjustable while Off, with fine, page, boundary and reset gestures', () => {
  withOverlay(({ op }) => {
    const root = openEqOverlay();
    const handle = op('[data-eq-cutoff="deEsserFreq"]');
    const now = () => Number(handle.getAttribute('aria-valuenow'));
    assert.equal(handle.tabIndex, 0);
    assert.equal(now(), 6000);
    for (const [key, expected, shiftKey = false] of [
      ['Home', 4000], ['ArrowLeft', 4000], ['ArrowUp', 4100], ['ArrowRight', 4110, true],
      ['ArrowDown', 4100, true], ['PageUp', 5100], ['End', 10000], ['ArrowRight', 10000], ['PageDown', 9000],
    ]) {
      assert.ok(fire(root, 'keydown', handle, { key, shiftKey }).defaultPrevented);
      assert.equal(now(), expected);
    }
    fire(root, 'wheel', handle, { deltaX: 0, deltaY: -100, shiftKey: true });
    assert.equal(handle.getAttribute('aria-valuetext'), '8.99 kilohertz');
    assert.equal(op('[data-eq-deesser-pill]').textContent, 'De-Ess 8.99 kHz');
    flushEqPersistence();
    assert.equal(loadEqState().global.deEsserFreq, 8990);
    assert.equal(loadEqState().global.deEsser, 0);
    fire(root, 'dblclick', handle);
    assert.equal(now(), 6000);
    assert.equal(loadEqState().global.deEsserFreq, 6000);
    assert.equal(cutoffHzFromRatio('deEsserFreq', -1), 4000);
    assert.equal(cutoffHzFromRatio('deEsserFreq', 2), 10000);
  });
});

test('LP and De-Ess each drag through the other and away from an identical frequency', () => {
  withOverlay(({ op, document }) => {
    setPlaying(false);
    saveEqState(setScopedEq(freshEqState(), '', false, { deEsser: 65, deEsserFreq: 8000, lowPassHz: 8000 }));
    const root = openEqOverlay();
    op('[data-eq-response-wrap]').getBoundingClientRect = () => ({ left: 25, width: 640 });
    const lp = op('[data-eq-cutoff="lowPass"]');
    const crossover = op('[data-eq-cutoff="deEsserFreq"]');
    for (const [target, other, field] of [[lp, crossover, 'lowPassHz'], [crossover, lp, 'deEsserFreq']]) {
      const pointerId = 12;
      fire(root, 'pointerdown', target, { pointerId, button: 0 });
      assert.equal(document.activeElement, target);
      for (const hz of [7000, 8000, 9000]) {
        const clientX = 25 + 640 * cutoffRatioFromHz(target.dataset.eqCutoff, hz);
        fire(root, 'pointermove', target, { pointerId, clientX });
        assert.equal(target.getAttribute('aria-valuenow'), String(hz));
        assert.equal(other.getAttribute('aria-valuenow'), '8000');
        assert.equal(loadEqState().global[field], 8000, 'preview precedes debounced save');
      }
      fire(root, 'pointerup', target, { pointerId });
      assert.equal(loadEqState().global[field], 9000);
      assert.equal(target.classList.contains('is-dragging'), false);
      fire(root, 'pointerdown', target, { pointerId, button: 0 });
      fire(root, 'pointermove', target, { pointerId, clientX: 25 + 640 * cutoffRatioFromHz(target.dataset.eqCutoff, 8000) });
      fire(root, 'pointerup', target, { pointerId });
      assert.equal(loadEqState().global[field], 8000);
    }
  });
});

test('dragging the edge of an Off crossover preserves its fine setting until horizontal movement', () => {
  withOverlay(({ op }) => {
    saveEqState(setScopedEq(freshEqState(), '', false, { deEsserFreq: 7162, bypassed: true }));
    const root = openEqOverlay();
    const graph = op('[data-eq-response-wrap]');
    const handle = op('[data-eq-cutoff="deEsserFreq"]');
    const xAt = hz => 26 + 300 * cutoffRatioFromHz('deEsserFreq', hz);
    graph.getBoundingClientRect = () => ({ left: 25, width: 302 });
    graph.clientLeft = 1;
    graph.clientWidth = 300;
    handle.getBoundingClientRect = () => ({ left: xAt(7162) - 14, width: 28 });
    let captured;
    handle.setPointerCapture = id => { captured = id; };
    handle.hasPointerCapture = id => captured === id;
    handle.releasePointerCapture = () => { captured = undefined; };
    const clientX = xAt(7162) - 10;
    fire(root, 'pointerdown', handle, { pointerId: 12, button: 0, clientX });
    assert.equal(captured, 12);
    fire(root, 'pointermove', handle, { pointerId: 12, clientX });
    assert.equal(handle.getAttribute('aria-valuenow'), '7162');
    fire(root, 'pointermove', handle, { pointerId: 12, clientX: xAt(8000) - 10 });
    assert.equal(handle.getAttribute('aria-valuenow'), '8000');
    assert.equal(op('[data-eq-deesser-status]').textContent, 'Off');
    assert.equal(op('[data-eq-deesser]').getAttribute('display'), 'none');
    fire(root, 'pointercancel', handle, { pointerId: 12 });
    assert.equal(captured, undefined);
    assert.equal(handle.classList.contains('is-dragging'), false);
    assert.equal(loadEqState().global.deEsserFreq, 8000);
    assert.equal(loadEqState().global.deEsser, 0);

    fire(root, 'pointerdown', handle, { pointerId: 13, button: 0, clientX });
    assert.equal(captured, 13);
    root._close();
    assert.equal(captured, undefined);
  });
});

function assertCrossoverLocked(root, handle) {
  const before = handle.getAttribute('aria-valuenow');
  assert.equal(handle.getAttribute('aria-disabled'), 'true');
  assert.equal(handle.tabIndex, -1);
  fire(root, 'pointerdown', handle, { button: 0, pointerId: 1 });
  assert.equal(handle.classList.contains('is-dragging'), false);
  fire(root, 'keydown', handle, { key: 'End' });
  fire(root, 'wheel', handle, { deltaX: 0, deltaY: 100 });
  fire(root, 'dblclick', handle);
  assert.equal(handle.getAttribute('aria-valuenow'), before);
}

test('assigned preset locks both De-Esser controls until editing the preset', () => {
  withOverlay(({ op, current, action }) => {
    setPlaying(false);
    const eq = setCustomEqPreset(freshEqState(), 'voice', 'Voice', { deEsser: 40, deEsserFreq: 7200 });
    saveEqState(setStationEqPreset(eq, [current.id], customEqPresetId('voice')));
    const root = openEqOverlay();
    const handle = op('[data-eq-cutoff="deEsserFreq"]');
    assertCrossoverLocked(root, handle);
    assert.equal(op('deEsser').disabled, true);
    action('edit-preset').dispatchEvent(new Event('click'));
    assert.equal(op('deEsser').disabled, false);
    assert.equal(handle.tabIndex, 0);
    fire(root, 'keydown', handle, { key: 'ArrowUp' });
    flushEqPersistence();
    assert.equal(loadEqState().customPresets.voice.deEsserFreq, 7300);
  });
});

test('de-esser and LP use separate pill lanes even at identical cutoffs', () => {
  withOverlay(({ op }) => {
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
    saveEqState(setScopedEq(freshEqState(), '', false, { deEsser: 100, deEsserFreq: 7162, lowPassHz: 7162 }));
    openEqOverlay();
    const zone = op('[data-eq-deesser-zone]');
    const handle = op('[data-eq-cutoff="deEsserFreq"]');
    const marker = parseFloat(handle.style['--eq-cutoff-x']) * 6.4;
    assert.equal(handle.style['--eq-cutoff-x'], op('[data-eq-cutoff="lowPass"]').style['--eq-cutoff-x']);
    assert.equal(op('[data-eq-deesser-status]').textContent, '100% \u00b7 7.162 kHz');
    assert.ok(Math.abs(Number(zone.getAttribute('x')) + Number(zone.getAttribute('width')) - marker) < 0.04);
    assert.equal(op('[data-eq-deesser-pill]').textContent, 'De-Ess 7.162 kHz');
    assert.equal(op('[data-eq-cutoff-readout="lowPass"]').textContent, 'LP 7.2 kHz');
    const css = readFileSync(new URL('../src/styles/eq.css', import.meta.url), 'utf8');
    assert.match(css, /\.eq-cutoff-pill \{[^}]*top: 12px/);
    assert.match(css, /\.eq-deesser-pill \{[^}]*top: auto;[^}]*bottom: 4px/);
    assert.match(css, /\.eq-response-main \{[^}]*z-index: 3;[^}]*pointer-events: none/);
    assert.match(css, /\.eq-cutoff \{[^}]*top: 0;[^}]*height: 50%;[^}]*min-height: 28px;[^}]*width: 28px;/);
    assert.match(css, /\.eq-cutoff-deesser \{[^}]*top: auto;[^}]*bottom: 0;/);
    assert.match(css, /\.eq-cutoff-deesser \.eq-cutoff-thumb \{[^}]*bottom: 0;[^}]*polygon\(50% 0, 100% 100%, 0 100%\)/);
    for (const part of ['line', 'thumb', 'pill']) {
      assert.match(css, new RegExp('\\.eq-cutoff-' + part + ' \\{[^}]*pointer-events: none'));
    }
    assert.match(css, /\.eq-deesser-pill \{[^}]*right: calc\(50% \+ 10px\)/);
    assert.match(css, /\[data-eq-deesser-max\] \{[^}]*stroke-dasharray:/);
  });
});

test('de-esser updates the saved curve, frequency, reset and open-only reduction meter', t => {
  let db = 0;
  t.mock.method(AudioEngine.prototype, 'getDeEsserReductionDb', () => db);
  const wasPlaying = getState().isPlaying;
  t.after(() => setPlaying(wasPlaying));
  withOverlay(({ op, action }) => {
    setPlaying(false);
    const frames = new Map();
    let id = 0;
    window.requestAnimationFrame = fn => { frames.set(++id, fn); return id; };
    window.cancelAnimationFrame = key => frames.delete(key);
    const root = openEqOverlay();
    const change = (kind, value) => {
      op(kind).value = String(value);
      const event = new Event('input');
      Object.defineProperty(event, 'target', { value: op(kind) });
      root.dispatchEvent(event);
      flushEqPersistence();
    };
    const group = op('[data-eq-deesser]');
    const pill = op('[data-eq-deesser-pill]');
    const handle = op('[data-eq-cutoff="deEsserFreq"]');
    const status = op('[data-eq-deesser-status]');
    const wrap = op('[data-eq-response-wrap]');
    const path = kind => op('[data-eq-deesser-' + kind + ']').getAttribute('d');
    const y = (kind, x) => Number(path(kind).match(new RegExp('[ML]' + x + ' ([0-9.]+)'))[1]);
    assert.equal(group.getAttribute('display'), 'none');
    assert.equal(handle.classList.contains('is-active'), false);
    assert.equal(handle.getAttribute('aria-disabled'), 'false');
    assert.equal(status.textContent, 'Off');
    assert.equal(op('deEsser-output').textContent, 'Off');
    assert.equal(frames.size, 0);
    change('deEsser', 1);
    assert.equal(group.getAttribute('display'), 'inline');
    assert.equal(handle.classList.contains('is-active'), true);
    const initialX = parseFloat(handle.style['--eq-cutoff-x']);
    const shallow = y('max', 620);
    assert.ok(shallow > 80 && shallow < 85);
    assert.ok(Number(path('max').split(' ')[1]) < 58.4);
    change('deEsser', 50);
    assert.ok(y('max', 620) > shallow);
    assert.ok(path('fill').startsWith(path('max')));
    assert.ok(path('fill').endsWith(' Z'));
    assert.equal(op('deEsser').getAttribute('aria-valuetext'), '50%');
    fire(root, 'wheel', handle, { deltaY: -300, deltaX: 0 });
    flushEqPersistence();
    assert.equal(handle.getAttribute('aria-valuetext'), '5.7 kilohertz');
    assert.equal(loadEqState().global.deEsserFreq, 5700);
    const x = parseFloat(handle.style['--eq-cutoff-x']);
    assert.ok(x < initialX);
    assert.ok(Math.abs(x - 100 * Math.log(5700 / 20) / Math.log(1000)) < 0.01);
    assert.equal(pill.textContent, 'De-Ess 5.7 kHz');
    assert.match(wrap.getAttribute('aria-label'), /de-esser 50% above 5.7 kHz/);
    assert.equal(frames.size, 0);
    setPlaying(true);
    assert.equal(frames.size, 1);
    const tick = frames.get(id);
    frames.delete(id);
    tick();
    assert.equal(frames.size, 1);
    assert.equal(op('[data-eq-gr-value]').textContent, '0.0 dB');
    const frame = value => {
      db = value;
      const update = frames.get(id);
      frames.delete(id);
      update();
    };
    frame(4.2);
    assert.equal(op('[data-eq-gr-value]').textContent, '-4.2 dB');
    assert.equal(op('[data-eq-gr]').value, 4.2);
    assert.equal(op('[data-eq-gr]').getAttribute('aria-valuetext'), '-4.2 dB');
    assert.ok(y('live', 620) > 58 && y('live', 620) < y('max', 620));
    assert.ok(path('live-fill').startsWith(path('live')));
    frame(22.75);
    assert.ok(Math.abs(y('live', 500) - y('max', 500)) < 0.02);
    frame(39);
    assert.equal(op('[data-eq-gr]').value, 39);
    assert.match(root.innerHTML, /<meter data-eq-gr min="0" max="40"/);
    frame(50);
    assert.ok(y('live', 500) > y('max', 500));
    assert.equal(op('[data-eq-gr]').value, 50);
    assert.equal(op('[data-eq-gr]').max, 50);
    frame(39);
    assert.equal(op('[data-eq-gr]').value, 39);
    assert.equal(op('[data-eq-gr]').max, 50);
    frame(0.04);
    assert.equal(path('live'), '');
    assert.equal(path('live-fill'), '');
    const liveWrites = t.mock.method(op('[data-eq-deesser-live]'), 'setAttribute');
    frame(0);
    frame(0.01);
    assert.equal(liveWrites.mock.callCount(), 0);
    frame(5);
    setPlaying(false);
    assert.equal(op('[data-eq-gr]').max, 40);
    assert.equal(path('live'), '');
    assert.equal(path('live-fill'), '');
    assert.equal(frames.size, 0);
    assert.equal(group.getAttribute('display'), 'inline');
    db = 5;
    setPlaying(true);
    assert.equal(frames.size, 1);
    for (const checked of [true, false]) {
      const bypass = op('[data-eq-bypass]');
      bypass.checked = checked;
      bypass.dispatchEvent(new Event('change'));
      assert.equal(frames.size, checked ? 0 : 1);
      assert.equal(group.getAttribute('display'), checked ? 'none' : 'inline');
      assert.equal(handle.getAttribute('aria-disabled'), String(checked));
      assert.equal(handle.tabIndex, checked ? -1 : 0);
      assert.equal(op('deEsser').disabled, checked);
      assert.equal(status.textContent, checked ? 'Bypassed' : '50% \u00b7 5.7 kHz');
      if (checked) assertCrossoverLocked(root, handle);
      assert.equal(wrap.getAttribute('aria-label').includes('de-esser'), !checked);
      assert.equal(path('live') === '', checked);
    }
    change('deEsser', 0);
    assert.equal(group.getAttribute('display'), 'none');
    assert.equal(handle.classList.contains('is-active'), false);
    assert.equal(status.textContent, 'Off');
    assert.equal(frames.size, 0);
    assert.equal(path('live'), '');
    action('reset').dispatchEvent(new Event('click'));
    flushEqPersistence();
    assert.equal(loadEqState().global.deEsser, 0);
    assert.equal(loadEqState().global.deEsserFreq, 6000);
    change('deEsser', 75);
    root._close();
    assert.equal(frames.size, 0);
    const overlay = initEqOverlay();
    openEqOverlay();
    assert.equal(frames.size, 1);
    overlay.destroy();
    assert.equal(frames.size, 0);
  });
});

test('Stations & Library finds and bulk pins book, author, genre and section, then clears in priority order', t => {
  const book = {
    id: 'chapter', title: 'Chapter 2', kind: 'audio', album: 'Blood Meridian', ext: 'm4b', rel: 'Books/2.m4b',
    artist: 'McC\u00e1rthy', genre: 'Western',
  };
  const song = { id: 'song', kind: 'audio', artist: 'Quartet', genre: 'Jazz', rel: 'song.mp3' };
  const items = [book, song, ...Array.from({ length: 500 }, (_, i) => ({
    kind: 'video', title: 'Movie ' + i, rel: 'Movies/' + i + '.mp4', id: String(i),
  }))];
  const library = computerLibrary.getComputerLibrary();
  const previous = { ...library };
  Object.assign(library, { items, folders: [] });
  t.after(() => Object.assign(library, previous));
  withOverlay(({ action, op }) => {
    setCurrentItem(makeComputerItem(book));
    openEqOverlay();
    op('[data-eq-stations]').open = true;
    const list = op('.eq-station-list');
    const search = op('#eq-station-filter');
    const select = op('#eq-station-preset');
    const click = node => node.dispatchEvent(new Event('click'));
    click(op('All'));
    assert.match(list.children[0].children[0].children[1].textContent, /All Audiobooks/);
    for (const label of ['McC\u00e1rthy (Audiobooks, Author)', 'Western (Audiobooks, Genre)',
      'Quartet (Music, Artist)', 'Jazz (Music, Genre)']) {
      search.value = label.startsWith('McC') ? 'mccarthy' : label.split(' ')[0];
      search.dispatchEvent(new Event('input'));
      assert.ok(list.children.some(row => row.children[0].children[1].textContent === label), label);
    }
    search.value = 'blood meridian';
    search.dispatchEvent(new Event('input'));
    assert.equal(list.children.length, 1);
    assert.match(list.children[0].children[0].children[1].textContent, /Blood Meridian/);
    search.value = '';
    click(op('Videos'));
    assert.equal(list.children.length, 100);
    click(op('Audiobooks'));
    assert.equal(list.children.length, 4);
    function checkVisibleRows() {
      for (const row of list.children) {
        const check = row.children[0].children[0];
        check.checked = true;
        const event = new Event('change');
        Object.defineProperty(event, 'target', { value: check });
        list.dispatchEvent(event);
      }
    }
    checkVisibleRows();
    select.value = 'spoken-word';
    click(action('apply-stations'));
    assert.equal(Object.keys(loadComputerEqPins()).length, 4);
    assert.deepEqual(loadEqState().assignments, {});
    assert.match(op('[data-eq-assigned-name]').textContent, /Spoken Word.*Blood Meridian/);
    click(action('stop-preset'));
    assert.match(op('[data-eq-assigned-name]').textContent, /McC\u00e1rthy/);
    click(action('stop-preset'));
    assert.match(op('[data-eq-assigned-name]').textContent, /Western/);
    click(action('stop-preset'));
    assert.match(op('[data-eq-assigned-name]').textContent, /All Audiobooks/);
    click(action('stop-preset'));
    assert.deepEqual(loadComputerEqPins(), {});

    click(op('Music'));
    assert.equal(list.children.length, 4);
    checkVisibleRows();
    select.value = 'jazz';
    click(action('apply-stations'));
    const pins = loadComputerEqPins();
    assert.equal(pins['computer:group:music:artist:quartet'], 'jazz');
    assert.equal(pins['computer:group:music:genre:jazz'], 'jazz');
    checkVisibleRows();
    select.value = 'none';
    click(action('apply-stations'));
    assert.deepEqual(loadComputerEqPins(), {});
  });
});

test('renaming and deleting the active Computer preset refreshes the open Equalizer', () => {
  const book = { id: 'book-file', title: 'Blood Meridian', kind: 'audio', ext: 'm4b', rel: 'Blood Meridian.m4b' };
  withOverlay(({ action, op }) => {
    saveEqState(setCustomEqPreset(loadEqState(), 'book', 'Book curve', { preamp: -5 }));
    saveComputerEqPins(['computer:book-file'], 'custom:book');
    setCurrentItem(makeComputerItem(book));
    openEqOverlay();
    const banner = op('[data-eq-assigned-name]');
    assert.match(banner.textContent, /Book curve.*Blood Meridian/);
    op('[data-eq-preset-name]').value = 'Renamed book curve';
    action('rename-preset').dispatchEvent(new Event('click'));
    assert.match(banner.textContent, /Renamed book curve/);
    assert.equal(loadComputerEqPins()['computer:book-file'], 'custom:book');
    action('delete-preset').dispatchEvent(new Event('click'));
    assert.equal(banner.textContent, '');
    assert.deepEqual(loadComputerEqPins(), {});
  });
});
