import test from 'node:test';
import assert from 'node:assert/strict';
import { seekArrowKey } from '../src/lib/player-ui.js';

test('fine seek preserves fractional seconds and can reach the exact end', () => {
  for (const [duration, expected] of [[20, 10.9], [10.6, 10.6]]) {
    const events = [];
    const range = { min: '0', max: String(duration), value: '9.5', dispatchEvent: e => events.push(e.type) };
    seekArrowKey({ currentTarget: range, key: 'ArrowRight', shiftKey: true, preventDefault() {}, stopPropagation() {} }, 9.9);
    assert.equal(Number(range.value), expected);
    assert.deepEqual(events, ['input', 'change']);
  }
});
