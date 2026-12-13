import test from 'node:test';
import assert from 'node:assert/strict';
import { seekArrowKey, streamSubtitleSlot } from '../src/lib/player-ui.js';

test('fine seek preserves fractional seconds and can reach the exact end', () => {
  for (const [duration, expected] of [[20, 10.9], [10.6, 10.6]]) {
    const events = [];
    const range = { min: '0', max: String(duration), value: '9.5', dispatchEvent: e => events.push(e.type) };
    seekArrowKey({ currentTarget: range, key: 'ArrowRight', shiftKey: true, preventDefault() {}, stopPropagation() {} }, 9.9);
    assert.equal(Number(range.value), expected);
    assert.deepEqual(events, ['input', 'change']);
  }
});

test('online video keeps its subtitles button sized through probe, tracks, switch and stop', () => {
  const attributes = new Map();
  const button = { hidden: true, title: 'Subtitles (C)', setAttribute: (k, v) => attributes.set(k, v),
    removeAttribute: k => attributes.delete(k) };
  const menu = { children: [] };
  let update, observing = false;
  const watched = new Map();
  class Observer {
    constructor(fn) { update = fn; }
    observe(target, options) { watched.set(target, options); observing = true; }
    disconnect() { observing = false; }
  }
  const reserve = streamSubtitleSlot(button, menu, Observer);
  reserve(true);
  assert.equal(observing, true);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  assert.equal(attributes.get('aria-disabled'), 'true');
  assert.equal(button.title, 'No subtitles available');
  assert.deepEqual(watched.get(button), { attributes: true, attributeFilter: ['hidden'] });
  assert.deepEqual(watched.get(menu), { childList: true });
  button.hidden = true;
  update();
  assert.equal(button.hidden, false, 'an empty-to-empty probe can still hide the button');
  menu.children.push('Off', 'English');
  update();
  assert.equal(button.disabled, false);
  assert.equal(button.title, 'Subtitles (C)');
  menu.children.length = 0;
  button.hidden = true;
  reserve(true);
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  reserve(false);
  assert.equal(observing, false);
  assert.equal(button.hidden, true);
  assert.equal(button.disabled, false);
  assert.equal(attributes.has('aria-disabled'), false);
});

test('the duration button restores the countdown, clamps the end and tolerates blocked storage', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    getItem: key => key === 'worldmedia.playerbar.remainingTime' ? '1' : null,
    removeItem() { throw new Error('storage blocked'); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const { bindDurationToggle, updateDuration } = await import('../src/lib/player-ui.js?restore-countdown');
  const button = new EventTarget();
  const attrs = new Map();
  button.setAttribute = (name, value) => attrs.set(name, value);
  const refresh = () => updateDuration(button, 6135, 60);
  t.after(bindDurationToggle(button, refresh));
  refresh();
  assert.equal(button.textContent, '-1:41:15');
  assert.equal(attrs.get('aria-pressed'), 'true');
  assert.equal(attrs.get('aria-label'), 'Show remaining time');
  assert.equal(attrs.get('aria-description'), '-1:41:15');
  updateDuration(button, 6135, 6136);
  assert.equal(button.textContent, '-0:00');
  updateDuration(button, Infinity);
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '--:--');
  button.dispatchEvent(new Event('click'));
  updateDuration(button, 272, 207);
  assert.equal(button.textContent, '-1:05');
  button.dispatchEvent(new Event('click'));
  assert.equal(button.textContent, '1:42:15');
  assert.equal(attrs.get('aria-pressed'), 'false');
  assert.equal(button.title, 'Show remaining time');
});
