import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FakeElement } from './helpers/fake-dom.js';
import { createVideoQuality, videoQualityLevel } from '../src/lib/video-quality.js';
import { bindPicturePanel, choosePicturePanelLeft } from '../src/lib/picture-panel.js';
import {
  applyVideoPicture, effectivePicture, isPictureActive, loadPictureSettings, normalizePicture,
  pictureFilter, savePictureSettings,
} from '../src/lib/picture-settings.js';
import { MAX_PROFILE_BYTES, PICTURE_STORAGE_KEY, ProfileStorageBudgetError } from '../src/lib/profile-storage.js';
import { cancelScheduledProfileHandoff, captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { loadPlaylists, removePlaylist, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { clearCache, initState, removeFavorite, STORAGE_KEYS } from '../src/lib/state.js';

function memoryStorage(entries = []) {
  const values = new Map(entries);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function videoElement() {
  const video = new FakeElement('video-el', 'video');
  video.style.removeProperty = (name) => { delete video.style[name]; };
  return video;
}

const rect = (left, top, width, height) => ({
  left, top, width, height, right: left + width, bottom: top + height,
});

test('Picture chooses the spot with the smallest overlap with docked video, beside it when clear', () => {
  const panel = rect(612, 300, 320, 418);
  // Clear room to the left of the video: the panel sits right beside it, not at the far edge.
  assert.equal(choosePicturePanelLeft(panel, rect(578, 144, 589, 331), 1280), 246);
  assert.equal(choosePicturePanelLeft(panel, rect(0, 270, 1000, 430), 1280), 948);
});

test('Picture on an ultrawide screen opens right beside the video instead of the far edge', () => {
  const panel = (left) => rect(left, 300, 320, 418);
  // Video centred in the Tuner: left of it, 12 px gap.
  assert.equal(choosePicturePanelLeft(panel(1500), rect(1200, 200, 1040, 585), 3440), 868);
  // Video docked on the right: just left of it.
  assert.equal(choosePicturePanelLeft(panel(2100), rect(2400, 150, 1028, 578), 3440), 2068);
  // No room on the left of the video: just right of it.
  assert.equal(choosePicturePanelLeft(panel(400), rect(12, 150, 1600, 900), 3440), 1624);
  // Clear of the video but far away: moves next to it.
  assert.equal(choosePicturePanelLeft(panel(12), rect(1200, 200, 1040, 585), 3440), 868);
  // Clear of the video and already beside it: stays.
  assert.equal(choosePicturePanelLeft(panel(870), rect(1200, 200, 1040, 585), 3440), 870);
  for (const left of [868, 2068, 1624]) assert.ok(left >= 12 && left <= 3440 - 12 - 320);
});

test('Picture keeps its CSS position on a tie or when there is no picture in its row', () => {
  const panel = rect(612, 300, 320, 418);
  assert.equal(choosePicturePanelLeft(panel, rect(944, 538, 320, 180), 1280), 612);
  assert.equal(choosePicturePanelLeft(panel, rect(0, 270, 1280, 430), 1280), 612);
  assert.equal(choosePicturePanelLeft(panel, rect(612, 0, 320, 300), 1280), 612);
  assert.equal(choosePicturePanelLeft(panel, null, 1280), 612);
});

test('neutral picture uses no filter and only changed settings contribute to the filter', () => {
  assert.equal(pictureFilter(), '');
  assert.equal(pictureFilter({ fit: 'fill' }), '');
  assert.equal(pictureFilter({ brightness: 110, contrast: 80, saturation: 130, hue: -20 }),
    'brightness(110%) contrast(80%) saturate(130%) hue-rotate(-20deg)');
  assert.equal(pictureFilter({ brightness: 500, contrast: NaN, saturation: -2, hue: 180.5 }),
    'brightness(200%) saturate(0%) hue-rotate(180deg)');
});

test('isPictureActive detects any non-neutral slider, fit mode or non-auto quality', () => {
  assert.equal(isPictureActive(null), false);
  assert.equal(isPictureActive(undefined), false);
  assert.equal(isPictureActive({}), false);
  assert.equal(isPictureActive({
    brightness: 100, contrast: 100, saturation: 100, hue: 0, fit: 'whole', quality: 'auto',
  }), false);
  assert.equal(isPictureActive({
    brightness: 100, contrast: 100, saturation: 100, hue: -0, fit: 'whole', quality: null,
  }), false);
  assert.equal(isPictureActive({ fit: 'unknown', quality: { height: 0 } }), false);

  assert.equal(isPictureActive({ brightness: 100.5 }), true);
  assert.equal(isPictureActive({ contrast: 90 }), true);
  assert.equal(isPictureActive({ saturation: 115 }), true);
  assert.equal(isPictureActive({ hue: -12 }), true);
  for (const fit of ['fill', 'zoom-110', 'zoom-125', 'zoom-133']) {
    assert.equal(isPictureActive({ fit }), true, fit);
  }
  assert.equal(isPictureActive({ quality: 'best' }), true);
  assert.equal(isPictureActive({ quality: { height: 720 } }), true);
  assert.equal(isPictureActive({ quality: { height: 1080, frameRate: 60 } }), true);
  assert.equal(isPictureActive({ quality: { bitrate: 600_000 } }), true);
});

test('Picture button mirrors EQ active state across preview, commit, reset, channel switch and cache clear', async (t) => {
  const ch1 = { id: 'tv:alpha', type: 'tv', title: 'Alpha' };
  const ch2 = { id: 'tv:beta', type: 'tv', title: 'Beta' };
  const storage = memoryStorage([[STORAGE_KEYS.favorites, JSON.stringify([ch1, ch2])]]);
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(async () => {
    cancelScheduledProfileHandoff();
    await resetPlaylistCacheForTests();
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });
  await initState();
  await loadPlaylists(async () => ({ playlists: [] }));

  const ids = [
    'player-picture-slot', 'player-picture', 'player-picture-state', 'picture-panel',
    'picture-scope', 'picture-scope-channel', 'picture-fit', 'picture-session-note',
    'picture-feedback', 'picture-brightness', 'picture-contrast', 'picture-saturation',
    'picture-hue', 'picture-reset', 'picture-quality', 'picture-quality-label',
    'picture-quality-row', 'picture-quality-now', 'picture-quality-hint',
  ];
  const nodes = new Map(ids.map((id) => [id, new FakeElement(id)]));
  const video = videoElement();
  const panel = nodes.get('picture-panel');
  const button = nodes.get('player-picture');
  const stateLabel = nodes.get('player-picture-state');
  const select = nodes.get('picture-quality');
  select.ownerDocument = { createElement: (tag) => new FakeElement('', tag) };
  select.replaceChildren = (...children) => { select.children = children; };
  const quality = createVideoQuality(video, () => setItem.renderQuality());
  const setItem = bindPicturePanel(video, (id) => nodes.get(id), quality);
  const toggle = (newState) => {
    panel.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState }));
    panel.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
  };
  panel.hidePopover = () => toggle('closed');
  const expectState = (active) => {
    assert.equal(button.classList.contains('is-active'), active);
    assert.equal(stateLabel.textContent, active ? 'Active' : 'Default');
    const label = active ? 'Picture active' : 'Picture default';
    assert.equal(button.title, label);
    assert.equal(button.getAttribute('aria-label'), label);
  };

  // Idle -> Default.
  expectState(false);

  // Neutral channel -> Default.
  setItem(ch1);
  expectState(false);

  // Live slider drag lights up immediately, and closing without committing reverts to Default.
  toggle('open');
  nodes.get('picture-brightness').value = '130';
  nodes.get('picture-brightness').dispatchEvent(new Event('input'));
  expectState(true);
  toggle('closed');
  expectState(false);

  // Commit slider change -> stays Active after closing.
  toggle('open');
  nodes.get('picture-brightness').value = '130';
  nodes.get('picture-brightness').dispatchEvent(new Event('input'));
  nodes.get('picture-brightness').dispatchEvent(new Event('change'));
  expectState(true);
  toggle('closed');
  expectState(true);

  // Switching to a neutral channel -> Default; switching back -> Active; clearing item -> Default.
  setItem(ch2);
  expectState(false);
  setItem(ch1);
  expectState(true);
  setItem(null);
  expectState(false);

  // Back on ch1 -> Active; Reset returns to Default.
  setItem(ch1);
  expectState(true);
  toggle('open');
  nodes.get('picture-reset').dispatchEvent(new Event('click'));
  expectState(false);

  // Fit mode activates button; picture-settings-cleared (clearCache) returns to Default.
  nodes.get('picture-fit').value = 'fill';
  nodes.get('picture-fit').dispatchEvent(new Event('change'));
  expectState(true);
  toggle('closed');
  expectState(true);
  await clearCache();
  expectState(false);
});

test('fit classes are exclusive and resetting removes the filter property', () => {
  const video = videoElement();
  const modes = ['fill', 'zoom-110', 'zoom-125', 'zoom-133', 'whole'];
  for (const fit of modes) {
    applyVideoPicture(video, { fit, hue: 45 });
    assert.deepEqual([...video.classList.values], fit === 'whole' ? [] : [`video-fit-${fit}`]);
  }
  assert.equal(video.style.filter, 'hue-rotate(45deg)');
  applyVideoPicture(video, normalizePicture(null));
  assert.equal(Object.hasOwn(video.style, 'filter'), false);
  assert.deepEqual([...video.classList.values], []);
});

test('picture settings follow a profile restore and respect the shared size limit', () => {
  const storage = memoryStorage([[STORAGE_KEYS.favorites, '[]']]);
  const picture = {
    main: { brightness: 124, fit: 'fill', quality: 'best' },
    channels: { 'tv:one': { hue: 20, fit: 'zoom-110', quality: { height: 720, frameRate: 60 } } },
  };
  savePictureSettings(picture, storage);
  const restored = memoryStorage();
  assert.equal(restoreProfileStorageValues(captureProfileStorage(storage), restored), true);
  const state = loadPictureSettings(restored);
  assert.deepEqual(effectivePicture(state, 'tv:one'), normalizePicture(picture.channels['tv:one']));
  assert.deepEqual(effectivePicture(state, 'tv:two'), normalizePicture(picture.main));
  assert.deepEqual(effectivePicture(state, 'constructor'), normalizePicture(picture.main));
  assert.deepEqual(effectivePicture(state, ''), normalizePicture(picture.main));

  const full = memoryStorage([[STORAGE_KEYS.favorites, ' '.repeat(MAX_PROFILE_BYTES)]]);
  assert.throws(() => savePictureSettings(picture, full), ProfileStorageBudgetError);
  assert.equal(full.getItem(PICTURE_STORAGE_KEY), null);
});

test('portable picture profiles strip legacy device keys during export and restore', () => {
  const value = {
    main: { brightness: 104 },
    channels: {
      'station:public': { fit: 'fill' },
      'computer:movie': { hue: 50 },
      'dropped:movie': { hue: 50 },
      'D:\\private\\movie.mp4': { hue: 50 },
      '/private/movie.mp4': { hue: 50 },
      'file:///private/movie.mp4': { hue: 50 },
    },
  };
  const expected = { main: value.main, channels: { 'station:public': { fit: 'fill' } } };
  // Escaped JSON also reaches the same filter after parsing.
  const raw = JSON.stringify(value).replace('computer:', '\\u0063omputer:');
  const local = memoryStorage([[PICTURE_STORAGE_KEY, raw], ['worldmedia.eqcomputerpins.v1', '{}']]);
  const captured = captureProfileStorage(local);
  const restored = memoryStorage();
  assert.deepEqual(Object.keys(captured), [PICTURE_STORAGE_KEY]);
  assert.deepEqual(JSON.parse(captured[PICTURE_STORAGE_KEY]), expected);
  assert.equal(restoreProfileStorageValues({ [PICTURE_STORAGE_KEY]: raw }, restored), true);
  assert.deepEqual(JSON.parse(restored.getItem(PICTURE_STORAGE_KEY)), expected);
  assert.deepEqual(Object.keys(loadPictureSettings(local).channels), ['station:public']);
});

test('older channel picture settings inherit the saved all-video quality', () => {
  const storage = memoryStorage([[PICTURE_STORAGE_KEY, JSON.stringify({
    main: { quality: { height: 1080 } },
    channels: { legacy: { hue: 20 }, override: { quality: 'auto' } },
  })]]);
  const state = loadPictureSettings(storage);
  assert.deepEqual(effectivePicture(state, 'legacy').quality, { height: 1080 });
  assert.equal(effectivePicture(state, 'legacy').hue, 20);
  assert.equal(effectivePicture(state, 'override').quality, 'auto');
});

test('channel values survive removal from one list, are pruned on the last removal, and clear with session edits', async (t) => {
  const favorite = { id: 'tv:one', type: 'tv', title: 'One' };
  const playlistOnly = { id: 'tv:two', type: 'tv', title: 'Two' };
  const unsaved = { id: 'tv:three', type: 'tv', title: 'Three' };
  const storage = memoryStorage([[STORAGE_KEYS.favorites, JSON.stringify([favorite])]]);
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    cancelScheduledProfileHandoff();
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  });
  await initState();
  await loadPlaylists(async () => ({ playlists: [
    { id: 'mine', name: 'Mine', items: [favorite, playlistOnly] },
  ] }));

  const ids = [
    'player-picture-slot', 'picture-panel', 'picture-scope', 'picture-scope-channel', 'picture-fit',
    'picture-session-note', 'picture-feedback', 'picture-brightness', 'picture-contrast', 'picture-saturation',
    'picture-hue', 'picture-reset', 'picture-quality', 'picture-quality-label', 'picture-quality-row',
    'picture-quality-now', 'picture-quality-hint',
  ];
  const nodes = new Map(ids.map((id) => [id, new FakeElement(id)]));
  nodes.get('player-picture-slot').setAttribute('inert', '');
  const video = videoElement();
  const panel = nodes.get('picture-panel');
  const view = new EventTarget();
  view.innerWidth = 1280;
  let afterResize;
  view.setTimeout = (callback) => { afterResize = callback; return 1; };
  view.clearTimeout = () => { afterResize = null; };
  const finishResize = () => {
    const callback = afterResize;
    afterResize = null;
    callback?.();
  };
  view.getComputedStyle = () => ({
    visibility: 'visible', objectFit: 'contain',
    borderLeftWidth: '1px', borderRightWidth: '1px', borderTopWidth: '1px', borderBottomWidth: '1px',
  });
  panel.ownerDocument = { defaultView: view };
  let panelReads = 0;
  panel.getBoundingClientRect = () => {
    panelReads++;
    return rect(parseFloat(panel.style.left) || view.innerWidth - 668, 300, 320, 418);
  };
  let videoBounds = rect(578, 144, 589, 331);
  video.videoWidth = 1920;
  video.videoHeight = 1080;
  video.getBoundingClientRect = () => videoBounds;
  const select = nodes.get('picture-quality');
  select.ownerDocument = { createElement: (tag) => new FakeElement('', tag) };
  select.replaceChildren = (...children) => { select.children = children; };
  const quality = createVideoQuality(video, () => setItem.renderQuality());
  const setItem = bindPicturePanel(video, (id) => nodes.get(id), quality);
  const source = { apply() {} };
  const low = { width: 640, height: 360, bitrate: 600_000 };
  const high = { width: 1280, height: 720, bitrate: 2_800_000 };
  quality.setSource(source);
  const toggle = (newState) => {
    panel.dispatchEvent(Object.assign(new Event('beforetoggle'), { newState }));
    panel.dispatchEvent(Object.assign(new Event('toggle'), { newState }));
  };
  panel.hidePopover = () => toggle('closed');
  const change = (id, value, event = 'change') => {
    const element = nodes.get(`picture-${id}`);
    element.value = value;
    element.dispatchEvent(new Event(event));
  };

  setItem(favorite);
  assert.equal(nodes.get('player-picture-slot').hasAttribute('inert'), false);
  view.dispatchEvent(new Event('resize'));
  assert.equal(afterResize, undefined);
  assert.equal(panelReads, 0);
  toggle('open');
  assert.equal(panel.style.left, '248px');
  assert.equal(panelReads, 1);
  view.innerWidth = 1000;
  view.dispatchEvent(new Event('resize'));
  videoBounds = rect(190, 180, 500, 400);
  finishResize();
  assert.equal(panel.style.left, '668px');
  assert.equal(panelReads, 2);
  // The contained picture ends above the panel, even though the video element overlaps it.
  videoBounds = rect(300, 0, 420, 316);
  view.dispatchEvent(new Event('resize'));
  finishResize();
  assert.equal(panel.style.left, '');
  assert.equal(panelReads, 3);
  videoBounds = rect(190, 180, 500, 400);
  view.dispatchEvent(new Event('resize'));
  finishResize();
  assert.equal(panel.style.left, '668px');
  change('brightness', '125', 'input');
  assert.equal(video.style.filter, 'brightness(125%)');
  assert.equal(storage.getItem(PICTURE_STORAGE_KEY), null);
  change('brightness', '125');
  change('fit', 'zoom-125');
  quality.setLevels(source, [videoQualityLevel(low, 0)]);
  assert.equal(nodes.get('picture-quality-row').hidden, true);
  quality.setLevels(source, [videoQualityLevel(low, 0), videoQualityLevel(high, 1)]);
  assert.equal(nodes.get('picture-quality-row').hidden, false);
  assert.deepEqual(select.children.map((child) => child.textContent), [
    'Auto', 'Best available', '720p \u00b7 2.8 Mbps', '360p \u00b7 600 kbps',
  ]);
  view.dispatchEvent(new Event('resize'));
  toggle('closed');
  assert.equal(panel.style.left, '');
  view.dispatchEvent(new Event('resize'));
  assert.equal(afterResize, null);
  finishResize();
  assert.equal(panelReads, 4);
  const lowUnknown = { bitrate: 600_000 };
  const highUnknown = { bitrate: 5_000_000 };
  quality.setLevels(source, [videoQualityLevel(lowUnknown, 0), videoQualityLevel(highUnknown, 1)]);
  video.videoHeight = 1080;
  quality.rendered(source, { height: 1080 });
  toggle('open');
  assert.equal(nodes.get('picture-quality-row').hidden, false);
  assert.deepEqual(select.children.map((child) => child.textContent), [
    'Auto', 'Best available', '5 Mbps', '600 kbps',
  ]);
  assert.equal(nodes.get('picture-quality-now').textContent, 'Now 1080p');
  video.videoHeight = 720;
  video.dispatchEvent(new Event('resize'));
  assert.equal(nodes.get('picture-quality-now').textContent, 'Now 720p');
  change('quality', '1');
  assert.deepEqual(loadPictureSettings().channels[favorite.id].quality, { bitrate: 600_000 });
  quality.setLevels(source, [videoQualityLevel(low, 0), videoQualityLevel(high, 1)]);
  change('quality', '0');
  assert.deepEqual(loadPictureSettings().channels[favorite.id].quality, { height: 720 });
  video.videoHeight = 0;
  quality.rendered(source, low);
  assert.equal(nodes.get('picture-quality-now').textContent, 'Now 360p');
  assert.equal(quality.fallBack(source), true);
  assert.equal(select.value, 'auto');
  assert.match(nodes.get('picture-feedback').textContent, /Using Auto for this session/);
  assert.deepEqual(loadPictureSettings().channels[favorite.id].quality, { height: 720 });
  change('scope', 'all');
  change('quality', 'best');
  assert.equal(nodes.get('picture-quality-hint').hidden, false);
  assert.equal(loadPictureSettings().main.quality, 'best');
  change('brightness', '110');
  quality.setLevels(source, [videoQualityLevel(low, 0)]);
  assert.equal(nodes.get('picture-quality-row').hidden, true);
  assert.equal(nodes.get('picture-quality-now').textContent, '');
  assert.deepEqual(select.children, []);
  quality.setLevels(source, [videoQualityLevel(low, 0), videoQualityLevel(high, 1)]);
  assert.equal(select.children.length, 4);
  toggle('closed');
  assert.equal(video.style.filter, 'brightness(125%)');
  assert.equal(video.classList.contains('video-fit-zoom-125'), true);
  toggle('open');
  video.videoHeight = 540;
  toggle('closed');
  video.videoHeight = 720;
  toggle('open');
  assert.equal(nodes.get('picture-quality-now').textContent, 'Now 720p');
  setItem(playlistOnly);
  assert.equal(nodes.get('picture-quality-row').hidden, true);
  assert.equal(nodes.get('picture-quality-now').textContent, '');
  assert.deepEqual(select.children, []);
  assert.equal(video.style.filter, 'brightness(110%)');
  toggle('open');
  change('fit', 'fill');
  toggle('closed');
  assert.deepEqual(Object.keys(loadPictureSettings().channels).sort(), [favorite.id, playlistOnly.id]);

  removeFavorite(favorite.id);
  assert.deepEqual(Object.keys(loadPictureSettings().channels).sort(), [favorite.id, playlistOnly.id]);
  await removePlaylist('mine', async () => ({}));
  assert.deepEqual(Object.keys(loadPictureSettings().channels), []);
  assert.equal(video.classList.contains('video-fit-fill'), false);

  setItem(unsaved);
  toggle('open');
  assert.equal(nodes.get('picture-session-note').hidden, false);
  change('hue', '30');
  assert.equal(video.style.filter, 'brightness(110%) hue-rotate(30deg)');
  assert.deepEqual(Object.keys(loadPictureSettings().channels), []);
  setItem(null);
  assert.equal(nodes.get('player-picture-slot').hasAttribute('inert'), true);
  setItem(unsaved);
  assert.equal(video.style.filter, 'brightness(110%) hue-rotate(30deg)');
  await clearCache();
  assert.equal(storage.getItem(PICTURE_STORAGE_KEY), null);
  assert.equal(Object.hasOwn(video.style, 'filter'), false);
  toggle('open');
  assert.equal(select.value, 'auto');
  change('fit', 'zoom-133');
  nodes.get('picture-reset').dispatchEvent(new Event('click'));
  assert.deepEqual([...video.classList.values], []);

  setItem({ id: 'video:film', type: 'video' });
  toggle('open');
  assert.equal(nodes.get('picture-scope-channel').disabled, true);
  assert.equal(nodes.get('picture-scope').value, 'all');
});

test('the Picture controls are labelled, and live CSS hides only the three timeline controls', async () => {
  const html = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(html, /id="player-picture-slot" class="player-picture-slot" inert>\s*<button[^>]* popovertarget="picture-panel">\s*<span class="player-picture-label">Picture<\/span>\s*<span id="player-picture-state" class="player-picture-state">Default<\/span>\s*<\/button>/);
  assert.match(css, /\.player-picture-slot \{ display: flex; flex: none; \}/);
  assert.match(css, /\.player-picture \{\s*width: 68px;/);
  assert.match(css, /\.player-picture\.is-active \{\s*color: var\(--accent-strong\);/);
  assert.match(html, /<video id="video-el"[^>]*\bcontrols controlslist="nodownload nofullscreen"/);
  assert.match(css, /\.video-size-btn \{\s*position: absolute;\s*top: 8px;\s*right: 8px;/);
  const hiddenSlot = [...css.matchAll(/\.player-picture-slot\[inert\] \{([^}]*)\}/g)];
  assert.deepEqual(hiddenSlot.map((rule) => rule[1].trim()), ['display: none;']);
  assert.match(html, /id="picture-panel"[^>]* popover="auto" role="dialog" aria-labelledby="picture-heading"/);
  for (const name of ['scope', 'fit', 'brightness', 'contrast', 'saturation', 'hue']) {
    assert.match(html, new RegExp(`<label for="picture-${name}">[^<]+</label>`));
  }
  assert.match(html, /<label for="picture-quality"[^>]*>Quality<\/label>/);
  assert.match(html, /<select id="picture-quality" aria-describedby="picture-quality-now picture-quality-hint"/);
  assert.match(css, /\.picture-panel select \{[^}]*appearance: none;[^}]*border: 1px solid var\(--border\);[^}]*background-image:/);
  assert.match(css, /\.picture-panel select:enabled:hover,[^{]*\{\s*background-color: var\(--bg-elev-3\);\s*border-color: var\(--border-strong\);\s*\}/);
  assert.match(css, /video\.video-fit-fill \{ object-fit: cover; \}/);
  for (const zoom of [110, 125, 133]) {
    assert.match(css, new RegExp(`video\\.video-fit-zoom-${zoom} \\{ object-view-box: inset\\(`));
  }
  assert.deepEqual([...css.matchAll(/\.is-live-video::-webkit-media-controls-([\w-]+)/g)].map((match) => match[1]),
    ['timeline', 'current-time-display', 'time-remaining-display']);
});

test('native controls use a short scrim and keep the play and fullscreen buttons shadow-free', async () => {
  const html = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/styles/base.css', import.meta.url), 'utf8');
  assert.match(html, /<video id="video-el"[^>]*\scontrols\b/);
  assert.match(css, /#video-el::-webkit-media-controls-panel \{[^}]*rgb\(0 0 0 \/ 55%\), transparent 48px/);
  // Full screen is the dock's (#video-dock), so the video's scrim follows it there.
  assert.match(css, /#video-dock:fullscreen #video-el::-webkit-media-controls-panel \{[^}]*transparent 64px/);
  assert.match(css, /#video-el::-webkit-media-controls-timeline \{[^}]*filter: drop-shadow/);
  const shadowRules = [...css.matchAll(/([^{}]+)\{[^{}]*filter:\s*drop-shadow[^{}]*\}/g)];
  for (const [, selectors] of shadowRules) {
    assert.doesNotMatch(selectors, /::-webkit-media-controls-(?:play|fullscreen|overlay-play)-button/);
  }
  assert.match(css, /\.is-live-video::-webkit-media-controls-timeline,[^}]*display: none !important/);
});
