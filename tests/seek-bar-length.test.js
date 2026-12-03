import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { seekArrowKey } from '../src/lib/player-ui.js';

test('seek arrows commit five seconds, Shift commits one, and native paging is preserved', () => {
  const events = [];
  const range = { min: '0', max: '20', value: '10', dispatchEvent: e => events.push(e.type) };
  function press(key, shiftKey = false) {
    let handled = false;
    seekArrowKey({ currentTarget: range, key, shiftKey, preventDefault() { handled = true; }, stopPropagation() {} });
    return handled;
  }
  for (const [key, fine, value] of [['ArrowRight', false, 15], ['ArrowDown', false, 10],
    ['ArrowLeft', true, 9], ['ArrowUp', true, 10], ['ArrowLeft', false, 5], ['ArrowLeft', false, 0]]) {
    assert.ok(press(key, fine));
    assert.equal(Number(range.value), value);
  }
  assert.deepEqual(events, Array(6).fill(['input', 'change']).flat());
  assert.ok(press('ArrowLeft'));
  assert.equal(events.length, 12);
  range.value = '19';
  press('ArrowRight');
  assert.equal(range.value, '20');
  for (const key of ['Home', 'End', 'PageUp', 'PageDown']) assert.equal(press(key), false);
  range.disabled = true;
  assert.equal(press('ArrowLeft'), false);
});

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('a hidden seek bar keeps its space, so the player bar does not move (live media on a wide bar aside)', async () => {
  const css = await read('src/styles/base.css');
  assert.match(css, /\.player-seek\.is-no-length, \.player-time\.is-no-length \{ visibility: hidden; \}/);
  assert.doesNotMatch(css, /\.is-no-length[^{]*\{[^}]*display: none/);
  const player = await read('src/lib/player.js');
  // Shown with a length, and for an item listed as on demand from the press of Play on.
  assert.match(player, /const showSeek = withLength\s+\|\| \(currentItem\?\.delivery === 'on-demand' && el\.duration !== Infinity\);/);
  assert.match(player, /elements\.seek\.classList\.toggle\('is-no-length', !showSeek\);/);
  assert.match(player, /elements\.dur\.classList\.toggle\('is-no-length', !showSeek\);/);
  // Live media is marked separately: on a wide bar its layout gives the
  // seek bar's room to the name column (player-bar-start.test.js).
  assert.match(player, /elements\.seek\.classList\.toggle\('is-live', timeline\.live\);/);
  assert.doesNotMatch(player, /elements\.time\.classList/, 'the time played stays shown');
});
