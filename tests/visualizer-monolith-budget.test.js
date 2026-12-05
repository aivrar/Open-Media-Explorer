import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Lines in `path` (as `wc -l` counts them: line ends). */
const lineCount = (path) => (readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').match(/\n/g) || []).length;

/** The most lines each big Visualizer file may have. Set after Phase 0 of the
 *  FX overhaul moved the Effects panel and the effects' state out of index.js
 *  (fx-panel.js, fx-controller.js) and the programs, targets, triggers and
 *  reactions pass out of fx-chain.js (fx-programs.js, fx-targets.js,
 *  fx-triggers.js, fx-reaction-pass.js): index.js 3633 and fx-chain.js 1196
 *  lines before, 3190 and 821 after; each budget is its size then plus 80
 *  lines of room. (The overlay overhaul's Phase 0 before it: index.js 3837
 *  and fx-chain.js 1280.) New work goes into a module of its own rather than
 *  raising these. */
const BUDGETS = Object.freeze({
  'src/visualizer/index.js': 3270,
  'src/visualizer/fx-chain.js': 901,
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

test('the budgets are below the sizes before the FX Phase 0', () => {
  assert.ok(BUDGETS['src/visualizer/index.js'] < 3633);
  assert.ok(BUDGETS['src/visualizer/fx-chain.js'] < 1196);
});

test('the FX code moved out is still reached through its old modules, the same objects', async () => {
  const chain = await import('../src/visualizer/fx-chain.js');
  const moved = {
    '../src/visualizer/fx-programs.js': ['FX_PROGRAM_CACHE', 'fxFragment', 'fxVertex'],
    '../src/visualizer/fx-targets.js': ['FX_LUT_UNIT'],
    '../src/visualizer/fx-triggers.js': ['FX_TRIGGER_GAP_S', 'TRIGGER_IDLE_AGE', 'fxFrameStep'],
    '../src/visualizer/fx-reaction-pass.js': ['REACTION_SRC', 'reactionsIdle'],
  };
  for (const [path, names] of Object.entries(moved)) {
    const module = await import(path);
    for (const name of names) {
      assert.ok(module[name] !== undefined, `${name} in ${path}`);
      assert.equal(chain[name], module[name], `${name} re-exported by fx-chain.js`);
    }
  }
  const tab = await import('../src/visualizer/index.js');
  const panel = await import('../src/visualizer/fx-panel.js');
  const controller = await import('../src/visualizer/fx-controller.js');
  for (const name of ['FX_TEXT', 'FX_INTENSITY_CHOICES', 'FX_TIMING_CHOICES']) {
    assert.ok(panel[name] !== undefined, `${name} in fx-panel.js`);
    assert.equal(tab[name], panel[name], `${name} re-exported by index.js`);
  }
  for (const name of ['FX_MIN_DWELL_S', 'FX_MAX_DWELL_S']) {
    assert.ok(controller[name] !== undefined, `${name} in fx-controller.js`);
    assert.equal(tab[name], controller[name], `${name} re-exported by index.js`);
  }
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
