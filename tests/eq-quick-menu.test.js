import test from 'node:test';
import assert from 'node:assert/strict';
import { eqPosition } from '../src/lib/eq-placement.js';
import { readMpvStageBounds } from '../src/lib/player.js';

test('EQ menus move to a free side or above or below the dock, within the viewport', () => {
  const menu = { left: 200, top: 300, width: 248, height: 320 };
  const dock = { left: 400, top: 350, width: 320, height: 180 };
  assert.deepEqual(eqPosition(menu, dock, 760, 800), { left: 144, top: 300 });
  assert.deepEqual(eqPosition(menu, { ...dock, left: 16 }, 760, 800), { left: 344, top: 300 });
  assert.deepEqual(eqPosition(menu, { ...dock, top: 50 }, 760, 800), { left: 200, top: 300 });
  assert.deepEqual(eqPosition(menu, { ...dock, left: 200 }, 540, 800), { left: 200, top: 22 });
  assert.deepEqual(eqPosition(menu, { ...dock, left: 200 }, 540, 1000), { left: 200, top: 538 });
  assert.deepEqual(eqPosition(menu, { ...dock, left: 200, top: 300 }, 540, 800), { left: 200, top: 300 });
  assert.deepEqual(eqPosition({ ...menu, left: -40, top: 700 }, null, 540, 800), { left: 8, top: 472 });
});

test('EQ backdrop leaves room for the dock, recenters on resize and yields on real overlap', t => {
  const previous = { window: globalThis.window, document: globalThis.document };
  t.after(() => Object.assign(globalThis, previous));
  globalThis.window = { innerWidth: 1500, innerHeight: 900 };
  const backdrop = { matches: selector => selector === '.eq-backdrop' };
  let popover;
  let subdialog;
  let select;
  const dialog = {
    matches: selector => selector === '.eq-modal', style: {},
    getBoundingClientRect: () => ({
      left: (window.innerWidth - 1040) / 2 + (parseFloat(dialog.style.translate) || 0),
      top: 50, width: 1040, height: 700,
    }),
  };
  globalThis.document = { querySelectorAll: q => {
    if (q.includes('.modal-backdrop')) return [backdrop, dialog, subdialog].filter(Boolean);
    if (q.includes('select:open')) return select ? [{}] : [];
    if (q === ':is(:popover-open):not([hidden], [hidden] *)') return popover ? [popover] : [];
    return [];
  } };
  const dock = { getBoundingClientRect: () => ({ left: window.innerWidth - 336, top: 500, width: 320, height: 180 }) };
  const visible = () => readMpvStageBounds(dock, dock, 'computer').visible;
  assert.ok(visible());
  assert.equal(dialog.style.translate, '-114px');
  const overDock = { getBoundingClientRect: dock.getBoundingClientRect };
  popover = overDock;
  assert.equal(visible(), false);
  popover = null;
  subdialog = { ...overDock, closest: () => dialog, matches: () => false };
  assert.equal(visible(), false);
  subdialog.getBoundingClientRect = dialog.getBoundingClientRect;
  assert.ok(visible());
  subdialog = null;
  select = true;
  assert.equal(visible(), false);
  select = false;
  assert.ok(visible());
  assert.equal(dialog.style.translate, '-114px');
  window.innerWidth = 1800;
  assert.ok(visible());
  assert.equal(dialog.style.translate, '');
  window.innerWidth = 1200;
  assert.equal(visible(), false);
});
