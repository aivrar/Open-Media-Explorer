import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PICTURE_SLIDERS, formatPictureSliderValue, pictureSliderBounds, snapPictureSlider,
} from '../src/lib/picture-settings.js';
import { bindPicturePanel } from '../src/lib/picture-panel.js';
import { FakeElement } from './helpers/fake-dom.js';
import {
  initState, getState, saveSettings, clearCache, normalizeLibraryCardSize,
  LIBRARY_CARD_SIZES, STORAGE_KEYS,
} from '../src/lib/state.js';
import { EXTRA_SETTINGS_STORAGE_KEY } from '../src/lib/profile-storage.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';

function memoryStorage(entries = []) {
  const values = new Map(entries);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

test('picture sliders snap to default in full range and do not snap in fine-tune mode', () => {
  assert.equal(snapPictureSlider('brightness', 103, false), 100);
  assert.equal(snapPictureSlider('brightness', 96, false), 100);
  assert.equal(snapPictureSlider('brightness', 105, false), 105);
  assert.equal(snapPictureSlider('hue', 6, false), 0);
  assert.equal(snapPictureSlider('hue', -7, false), 0);
  assert.equal(snapPictureSlider('hue', 8, false), 8);

  // Fine tune: no snap to center, 0.5 steps.
  assert.equal(snapPictureSlider('brightness', 100.5, true), 100.5);
  assert.equal(snapPictureSlider('brightness', 99.5, true), 99.5);
  assert.equal(snapPictureSlider('hue', 1.5, true), 1.5);
  assert.equal(snapPictureSlider('hue', -0.5, true), -0.5);

  // Bounds: 5% each side of center (10% total span) when near default,
  // or centered around an existing coarse offset so switching never clobbers it.
  assert.deepEqual(pictureSliderBounds('brightness', 100, true), { min: 95, max: 105, step: 0.5 });
  assert.deepEqual(pictureSliderBounds('brightness', 102.5, true), { min: 95, max: 105, step: 0.5 });
  assert.deepEqual(pictureSliderBounds('brightness', 130, true), { min: 125, max: 135, step: 0.5 });
  assert.deepEqual(pictureSliderBounds('hue', 0, true), { min: -18, max: 18, step: 0.5 });
  assert.deepEqual(pictureSliderBounds('brightness', 102.5, false), { min: 0, max: 200, step: 1 });

  assert.equal(formatPictureSliderValue('brightness', 100), '100%');
  assert.equal(formatPictureSliderValue('brightness', 102.5), '102.5%');
  assert.equal(formatPictureSliderValue('hue', 0), '0\u00b0');
  assert.equal(formatPictureSliderValue('hue', 3.5), '+3.5\u00b0');
  assert.equal(formatPictureSliderValue('hue', -2), '-2\u00b0');
});

test('picture panel fine-tune toggle reflects truth across modes and double-click resets one slider', async (t) => {
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    cancelScheduledProfileHandoff();
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });
  await initState();

  const ids = [
    'player-picture-slot', 'picture-panel', 'picture-scope', 'picture-scope-channel', 'picture-fit',
    'picture-session-note', 'picture-feedback', 'picture-reset',
    'picture-mode-full', 'picture-mode-fine',
    ...Object.keys(PICTURE_SLIDERS).flatMap((name) => [`picture-${name}`, `picture-${name}-value`]),
  ];
  const nodes = new Map(ids.map((id) => [id, new FakeElement(id)]));
  const video = new FakeElement('video-el', 'video');
  video.style.removeProperty = (name) => { delete video.style[name]; };
  const panel = nodes.get('picture-panel');
  const setItem = bindPicturePanel(video, (id) => nodes.get(id), null);
  setItem({ id: 'video:test', type: 'video', title: 'Test' });
  panel.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState: 'open' }));

  // Switch to fine tune.
  nodes.get('picture-mode-fine').dispatchEvent(new Event('click'));
  const brightness = nodes.get('picture-brightness');
  assert.equal(brightness.min, '95');
  assert.equal(brightness.max, '105');
  assert.equal(brightness.step, '0.5');

  // Set fine value without snapping back to 100.
  brightness.value = '102.5';
  brightness.dispatchEvent(new Event('input'));
  brightness.dispatchEvent(new Event('change'));
  assert.equal(video.style.filter, 'brightness(102.5%)');
  assert.equal(nodes.get('picture-brightness-value').textContent, '102.5%');

  // Switch back to full range: fine value stays preserved and shown.
  nodes.get('picture-mode-full').dispatchEvent(new Event('click'));
  assert.equal(brightness.min, '0');
  assert.equal(brightness.max, '200');
  assert.equal(brightness.value, '102.5');
  assert.equal(video.style.filter, 'brightness(102.5%)');

  // Set contrast too, then double-click brightness to reset ONLY brightness.
  const contrast = nodes.get('picture-contrast');
  contrast.value = '120';
  contrast.dispatchEvent(new Event('change'));
  assert.equal(video.style.filter, 'brightness(102.5%) contrast(120%)');

  brightness.dispatchEvent(new Event('dblclick'));
  assert.equal(brightness.value, '100');
  assert.equal(video.style.filter, 'contrast(120%)');
});

test('libraryCardSize, hideFavoriteMoveButtons, pictureFineTune and nowPlayingWikipedia stay out of legacy settings', async (t) => {
  const storage = memoryStorage();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    cancelScheduledProfileHandoff();
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });
  await initState();

  assert.deepEqual(LIBRARY_CARD_SIZES, ['default', 'large', 'xlarge']);
  assert.equal(normalizeLibraryCardSize('xlarge'), 'xlarge');
  assert.equal(normalizeLibraryCardSize('bogus'), 'default');

  saveSettings({
    libraryCardSize: 'xlarge',
    hideFavoriteMoveButtons: true,
    pictureFineTune: true,
    nowPlayingWikipedia: false,
  });

  const legacy = JSON.parse(storage.getItem(STORAGE_KEYS.settings));
  const extra = JSON.parse(storage.getItem(EXTRA_SETTINGS_STORAGE_KEY));
  for (const key of ['libraryCardSize', 'hideFavoriteMoveButtons', 'pictureFineTune', 'nowPlayingWikipedia']) {
    assert.equal(Object.hasOwn(legacy, key), false, `${key} must not be written to legacy settings`);
    assert.equal(Object.hasOwn(extra, key), true, `${key} must be written to extra settings`);
  }

  // Reload from storage and verify persistence.
  await initState();
  const restored = getState().settings;
  assert.equal(restored.libraryCardSize, 'xlarge');
  assert.equal(restored.hideFavoriteMoveButtons, true);
  assert.equal(restored.pictureFineTune, true);
  assert.equal(restored.nowPlayingWikipedia, false);

  await clearCache();
  assert.equal(getState().settings.libraryCardSize, 'default');
  assert.equal(getState().settings.hideFavoriteMoveButtons, false);
  assert.equal(getState().settings.pictureFineTune, false);
  assert.equal(getState().settings.nowPlayingWikipedia, true);
});
