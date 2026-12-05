import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Lines in `path` (as `wc -l` counts them: line ends). */
const lineCount = (path) => (readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').match(/\n/g) || []).length;

/** The most lines each big Visualizer file may have. Set after Phase 0 of the
 *  overlay overhaul moved the overlay panel, the overlay helpers and the
 *  blend shader out (index.js 3837 and fx-chain.js 1280 lines before): each
 *  is its size then plus 80 lines of room. New work goes into a module of
 *  its own (overlay-panel.js, overlay-controller.js, overlay-blend-glsl.js
 *  and the like) rather than raising these. */
const BUDGETS = Object.freeze({
  'src/visualizer/index.js': 3674,
  'src/visualizer/fx-chain.js': 1211,
  'src/visualizer/overlay-layer.js': 960,
});

test('the big Visualizer files stay under their line budgets', () => {
  for (const [path, most] of Object.entries(BUDGETS)) {
    const lines = lineCount(path);
    assert.ok(lines <= most, `${path} has ${lines} lines, over its budget of ${most}: move code into a module of its own`);
  }
});

test('the budgets are below the sizes before Phase 0', () => {
  assert.ok(BUDGETS['src/visualizer/index.js'] < 3837);
  assert.ok(BUDGETS['src/visualizer/fx-chain.js'] < 1280);
});

test('the overlay code moved out is still reached through its old modules', async () => {
  const chain = await import('../src/visualizer/fx-chain.js');
  const glsl = await import('../src/visualizer/overlay-blend-glsl.js');
  for (const name of [
    'OVERLAY_BEND_MAX', 'OVERLAY_BLEND_SRC', 'OVERLAY_MASK_EDGES', 'OVERLAY_MODE_INDEX', 'OVERLAY_MODE_STRENGTH',
    'overlayBlendSource', 'overlayColourBlend', 'overlayTint',
  ]) {
    assert.ok(glsl[name] !== undefined, `${name} in overlay-blend-glsl.js`);
    assert.equal(chain[name], glsl[name], `${name} re-exported by fx-chain.js`);
  }
  const tab = await import('../src/visualizer/index.js');
  const panel = await import('../src/visualizer/overlay-panel.js');
  assert.equal(tab.OVERLAY_TEXT, panel.OVERLAY_TEXT, 'OVERLAY_TEXT re-exported by index.js');
});
