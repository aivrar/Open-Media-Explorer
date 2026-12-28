import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindVideoPosition } from '../src/lib/video-position.js';
import { getState } from '../src/lib/state.js';
import { FakeElement } from './helpers/fake-dom.js';

test('only Tuner and fullscreen hide the move button, Now Playing can move, and only the right dock takes rail width', () => {
  const base = readCssSync('src/styles/base.css');
  const computer = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  const npOptions = readFileSync(new URL('../src/styles/now-playing-options.css', import.meta.url), 'utf8');
  assert.match(base, /#view-host\[data-mode="tuner"\] ~ \.video-dock,\s*\.video-dock:fullscreen \{\s*--dock-position-display: none;\s*--dock-position-count: 0;/);
  assert.equal(base.match(/--dock-position-display: none/g).length, 1);
  assert.match(base, /#view-host:not\(\[data-mode="tuner"\]\) ~ \.video-dock:not\(:fullscreen\)\[data-dock-position="bottom-left"\]/);
  assert.match(base, /#view-host:not\(\[data-mode="tuner"\]\) ~ \.video-dock:not\(:fullscreen\)\[data-dock-position="bottom-center"\]/);
  assert.doesNotMatch(base, /\[data-mode="now-playing"\][^{]*--dock-position-display:\s*none/);
  assert.match(npOptions, /#app\.has-video:not\(:has\(#video-dock:is\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\)\)\) \.np-options/);
  assert.match(npOptions, /#app\.has-video:has\(#video-dock:is\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\)\) \.np-options \{[^}]*var\(--wide-waveform-h, 0px\) - var\(--np-surprise-h, 0px\)/);
  assert.match(npOptions, /#app\.has-video\.video-large:has\(#video-dock\[data-dock-position="bottom-center"\]\) \.np-options \{[^}]*width: min\(340px, calc\(\(100% - var\(--video-w, 0px\)\) \/ 2 - 24px\)\);/);
  for (const css of [base, computer]) {
    assert.match(css, /:not\(\[data-dock-position="bottom-left"\], \[data-dock-position="bottom-center"\]\) \{[^}]*width: [^;]*--computer-rail-w/);
  }
  assert.match(computer, /:not\(:has\(#video-dock:is\([^)]*bottom-left[^)]*bottom-center.*\.computer-music-panel \{ margin-bottom: var\(--computer-clearance\)/);
});

test('click cycles positions and dragging snaps from a wide right rail', t => {
  const previous = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  const saved = new Map();
  globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  globalThis.document = new EventTarget();
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1200 });
  const dock = new FakeElement();
  const button = new FakeElement();
  button.setPointerCapture = () => {};
  dock.getBoundingClientRect = () => ({ left: 680, width: 500 });
  getState().settings.videoDockPosition = 'bottom-right';
  const unbind = bindVideoPosition(dock, button, () => {});
  t.after(() => { unbind(); Object.assign(globalThis, previous); });
  for (const position of ['bottom-center', 'bottom-left', 'bottom-right']) {
    button.dispatchEvent(new Event('click'));
    assert.equal(dock.dataset.dockPosition, position);
  }
  function pointer(type, clientX) {
    button.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, clientX }));
  }
  pointer('pointerdown', 1150);
  pointer('pointermove', 820);
  assert.equal(dock.dataset.dockPosition, 'bottom-center');
  pointer('pointerup', 330);
  assert.equal(getState().settings.videoDockPosition, 'bottom-left');
});
