import { readCssSync } from './helpers/read-css.js';
import { readPlayerSourceSync } from './helpers/read-module-group.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('floating frame and overlays share one height-limited intrinsic width at either video size', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const css = readCssSync('src/styles/base.css');
  const dock = css.match(/\.video-dock \{([^}]*)\}/)[1];
  const video = css.match(/\.video-dock video \{([^}]*)\}/)[1];
  assert.match(dock, /width: var\(--video-w\)/);
  assert.match(dock, /max-width: calc\(\(var\(--dock-height-limit\) - 2px\) \* var\(--picture-ratio,/);
  assert.match(video, /width: 100%;\s*height: auto;\s*max-height: var\(--dock-height-limit\)/);
  assert.match(dock, /border-radius: 10px;\s*overflow: clip/);
  assert.doesNotMatch(dock + video, /box-shadow:/);
  const player = readPlayerSourceSync();
  assert.match(player, /applyPictureAspect\(videoWidth \/ videoHeight\)/);
  assert.match(player, /setProperty\?\.\('--picture-ratio', String\(ratio\)\)/);
  const nativeDock = css.match(/\.is-mpv \.video-dock:not\(:fullscreen\) \{([^}]*)\}/)[1];
  assert.match(nativeDock, /box-sizing: content-box/);
  assert.match(nativeDock, /aspect-ratio: var\(--mpv-aspect\)/);
  assert.match(nativeDock, /border-radius: var\(--radius-lg\)/);
  assert.doesNotMatch(css, /--mpv-controls/);
  assert.match(read('src/styles/tuner.css'),
    /#view-host\[data-mode='tuner'\] ~ \.video-dock:not\(:fullscreen\) \{[^}]*max-width: none;[^}]*width: var\(--tuner-picture-width\)/);
});

test('position button cycles, previews, cancels and commits drag without a second click', async t => {
  const { bindVideoPosition } = await import('../src/lib/video-position.js');
  const { getState, normalizeSettings } = await import('../src/lib/state.js');
  const { EXTRA_SETTINGS_STORAGE_KEY } = await import('../src/lib/profile-storage.js');
  const { FakeElement } = await import('./helpers/fake-dom.js');
  const { cancelScheduledProfileHandoff } = await import('../src/lib/profile-transfer.js');
  const previous = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
  const settings = getState().settings;
  t.after(() => {
    cancelScheduledProfileHandoff();
    Object.assign(globalThis, previous);
    getState().settings = settings;
  });
  const data = new Map();
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, v) => data.set(key, v) };
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1200 });
  globalThis.document = new EventTarget();
  const dock = new FakeElement('video-dock');
  const handle = new FakeElement('video-dock-pos-btn', 'button');
  let capture = null;
  handle.setPointerCapture = id => { capture = id; };
  handle.hasPointerCapture = id => capture === id;
  handle.releasePointerCapture = () => { capture = null; };
  dock.getBoundingClientRect = () => ({ left: 864, width: 320 });
  const positions = [];
  const unbind = bindVideoPosition(dock, handle, () => positions.push(dock.dataset.dockPosition));
  const saved = () => JSON.parse(data.get(EXTRA_SETTINGS_STORAGE_KEY)).videoDockPosition;
  const send = (type, x) => handle.dispatchEvent(Object.assign(new Event(type),
    { button: 0, pointerId: 1, clientX: x, detail: 1 }));
  for (const target of ['bottom-center', 'bottom-left', 'bottom-right']) {
    send('click');
    assert.equal(saved(), target);
    assert.equal(positions.at(-1), target);
  }
  send('pointerdown', 1100);
  send('pointermove', 680);
  assert.equal(positions.at(-1), 'bottom-center');
  assert.equal(saved(), 'bottom-right');
  for (const [target, type] of [[window, 'blur'], [handle, 'blur'], [document, 'fullscreenchange']]) {
    target.dispatchEvent(new Event(type));
    assert.equal(capture, null);
    assert.equal(dock.classList.contains('is-snapping'), false);
    assert.equal(positions.at(-1), 'bottom-right');
    send('pointerdown', 1100);
    send('pointermove', 680);
  }
  send('pointercancel');
  assert.equal(capture, null);
  send('pointerdown', 1100);
  send('pointerup', 220);
  send('click');
  assert.equal(saved(), 'bottom-left');
  assert.equal(normalizeSettings({ videoDockPosition: 'bad' }).videoDockPosition, 'bottom-right');
  unbind();
});

test('all floating positions share sizing and leave the panes full height', () => {
  const css = readCssSync('src/styles/base.css');
  const library = readFileSync(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  assert.equal(css.match(/--video-w: min\(calc\(100vw - 32px\), clamp/g).length, 2);
  for (const [, selector, body] of (css + library).matchAll(/([^{}]+)\{([^}]+)\}/g)) {
    if (!/\[data-dock-position=/.test(selector) || /:not\([^)]*\[data-dock-position=/.test(selector)) continue;
    assert.doesNotMatch(body, /(?:width|height|--video-w|aspect-ratio|margin-bottom):/);
  }
  assert.doesNotMatch(library, /--library-sidebar-width:|--video-w:|--library-center-width/);
  assert.match(library, /bottom-left".*\.source-list \{[^}]*padding-bottom: calc\(14px \+ var\(--video-clearance\)/);
  assert.match(library, /bottom-left".*bottom-center".*\.detail-panel \{\s*--detail-clearance: 0px/);
  assert.doesNotMatch(library, /\.(?:detail-panel|library-sidebar) \{[^}]*margin-bottom: (?!0;)/);
  assert.match(css, /\.video-dock video \{[^}]*background: transparent;/);
  assert.doesNotMatch(css, /\.is-mpv \.video-dock:not\(:fullscreen\) \{[^}]*box-shadow:/);
  assert.match(css, /\.video-veil \{[^}]*opacity: 0;\s*visibility: hidden;/);
});
