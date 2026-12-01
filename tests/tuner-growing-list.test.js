import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cachedLiveSourceItems,
  formatDialChannel,
  formatDialChannelCount,
} from '../src/modes/tuner.js';
import { mountTunerStationList } from '../src/modes/tuner-station-list.js';

function fakeDomList() {
  const listeners = new Map();
  const content = {
    children: [],
    style: {},
    replaceChildren(...nodes) { this.children = nodes; },
    contains(node) { return this.children.includes(node); },
  };
  const list = {
    scrollTop: 0,
    tabIndex: 0,
    attrs: {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    matches() { return false; },
    focus() {},
  };
  const makeOption = (item) => {
    const classes = new Set();
    return {
      id: '',
      item,
      dataset: {},
      style: {},
      attrs: {},
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
    };
  };
  return { list, content, makeOption };
}

test('Tuner dial readout shows current channel and growing channel count without "of xx"', () => {
  assert.equal(formatDialChannel(0), 'CH 1');
  assert.equal(formatDialChannel(11), 'CH 12');
  assert.equal(formatDialChannel(-1), '\u2014');

  assert.equal(formatDialChannelCount(0), '');
  assert.equal(formatDialChannelCount(1), '1 channel');
  assert.equal(formatDialChannelCount(80), '80 channels');
  assert.equal(formatDialChannelCount(1240), '1,240 channels');
  assert.doesNotMatch(formatDialChannelCount(1240), /\bof\b/i);
});

test('cachedLiveSourceItems seeds matching live stations by band, source, and country', () => {
  const pool = [
    { id: 'rb:1', source: 'radio-browser', type: 'radio', delivery: 'live', country: 'US', title: 'US Radio' },
    { id: 'rb:2', source: 'radio-browser', type: 'radio', delivery: 'live', country: 'MX', title: 'MX Radio' },
    { id: 'rb:1', source: 'radio-browser', type: 'radio', delivery: 'live', country: 'US', title: 'Dup' },
    { id: 'iptv:1', source: 'iptv-org', type: 'tv', delivery: 'live', country: 'US', title: 'US TV' },
    { id: 'ia:1', source: 'internet-archive', type: 'radio', delivery: 'on-demand', country: 'US', title: 'VOD' },
  ];
  const allRadio = cachedLiveSourceItems('radio-browser', { band: 'radio', country: '', settings: {} }, pool);
  assert.deepEqual(allRadio.map((i) => i.id), ['rb:1', 'rb:2']);

  const mxRadio = cachedLiveSourceItems('radio-browser', { band: 'radio', country: 'MX', settings: {} }, pool);
  assert.deepEqual(mxRadio.map((i) => i.id), ['rb:2']);

  const usTv = cachedLiveSourceItems('iptv-org', { band: 'tv', country: 'US', settings: {} }, pool);
  assert.deepEqual(usTv.map((i) => i.id), ['iptv:1']);
});

test('mountTunerStationList.append grows total list height without resetting scrollTop', () => {
  const { list, content, makeOption } = fakeDomList();
  const ctrl = mountTunerStationList(list, content, {
    makeOption,
    tune() {},
    onRender() {},
    onScroll() {},
  });
  const initial = Array.from({ length: 100 }, (_, i) => ({ id: `s:${i}`, title: `Station ${i}` }));
  ctrl.update(initial, 0, 320, 'small', true, 1, 0);
  list.scrollTop = 960;
  const beforeHeight = parseInt(content.style.height, 10);

  const grown = [...initial, ...Array.from({ length: 200 }, (_, i) => ({ id: `s:${100 + i}`, title: `Station ${100 + i}` }))];
  ctrl.append(grown);

  const afterHeight = parseInt(content.style.height, 10);
  assert.equal(list.scrollTop, 960, 'scrollTop stays put when new stations append');
  assert.ok(afterHeight > beforeHeight, 'list content height expands to fit newly appended stations');
  for (const child of content.children) {
    assert.equal(child.attrs['aria-setsize'], '300');
  }
  ctrl.destroy();
});
