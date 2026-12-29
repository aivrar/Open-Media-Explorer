import { readCss } from './helpers/read-css.js';
import { bindPlayerBarFit } from '../src/lib/player-bar-fit.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FakeElement } from './helpers/fake-dom.js';

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

// Live with a 160px title area; a song occupies a second line in that track.
function liveWidths(picture) {
  const controls = 38 + 8 + 38;
  const actions = 126 + 8 + 68 + (picture ? 8 + 64 : 0);
  const volume = 38 + 4 + 30;
  const base = 28 + 4 * 8 + 160 + controls + actions + volume;
  return [base + 90 + 8 + 44, base + 44, base - 8, base - 8 - 88, base - 8 - 88 - 30];
}

test('the live footer refits at each boundary and after content changes', t => {
  const bar = new FakeElement('player-bar', 'footer');
  let resize, mutation;
  class Observer {
    observe(target) { assert.equal(target, bar); }
    disconnect() {}
  }
  class Resize extends Observer {
    constructor(fn) { super(); resize = fn; }
  }
  class Mutation extends Observer {
    constructor(fn) { super(); mutation = fn; }
  }
  const states = ['full', 'meter', 'time', 'record', 'eq'];
  let width = 1024, picture = true, extra = 0;
  bar.getBoundingClientRect = () => ({
    width: bar.dataset.measuring === undefined ? width : liveWidths(picture)[states.indexOf(bar.dataset.fit)] + extra,
  });
  t.after(bindPlayerBarFit(bar, { ResizeObserver: Resize, MutationObserver: Mutation }));
  for (picture of [true, false]) {
    mutation([{ type: 'attributes', target: bar }]);
    const steps = liveWidths(picture);
    assert.deepEqual(steps, picture ? [792, 694, 642, 554, 524] : [720, 622, 570, 482, 452]);
    for (const w of [1024, 967, ...steps.flatMap(n => [n + 1, n, n - 1])]) {
      width = w;
      resize();
      assert.equal(bar.dataset.fit, states[steps.findIndex(n => n <= width)] || 'stack');
      assert.equal(bar.dataset.measuring, undefined);
    }
  }
  width = 967;
  resize();
  assert.equal(bar.dataset.fit, 'full');
  extra = 280;
  mutation([{ type: 'childList', target: { closest: () => true } }]);
  assert.equal(bar.dataset.fit, 'meter');
  extra = 0;
  mutation([{ type: 'attributes', target: bar }]);
  assert.equal(bar.dataset.fit, 'full');
});

test('centering measures the core separately from optional buttons and refits on chrome changes', t => {
  const root = new FakeElement('root');
  const bar = new FakeElement('player-bar', 'footer');
  bar.ownerDocument = { documentElement: root };
  let skip = true;
  const boxes = {
    '#player-play': { left: 14 }, '#player-stop': { right: 98 },
    '#player-skip-forward:not([hidden])': { right: 182 },
    '.player-controls': { right: 222 }, '.player-volume': { width: 110 },
  };
  bar.querySelector = selector => {
    if (!boxes[selector] || (!skip && selector.includes('skip'))) return null;
    return { getBoundingClientRect: () => boxes[selector] };
  };
  bar.getBoundingClientRect = () => ({ width: 1440 });
  bar.style.setProperty = (key, value) => { bar.style[key] = value; };
  let onMutation;
  class Resize { observe() {} disconnect() {} }
  class Mutation extends Resize {
    constructor(callback) { super(); onMutation = callback; }
    observe(node, options) {
      if (node === root) assert.ok(options.attributeFilter.includes('data-chrome-center-player-controls'));
    }
  }
  t.after(bindPlayerBarFit(bar, { ResizeObserver: Resize, MutationObserver: Mutation }));
  assert.equal(bar.style['--player-center-tail'], undefined);
  root.dataset.chromeCenterPlayerControls = 'on';
  onMutation([{ type: 'attributes', target: root, attributeName: 'data-chrome-center-player-controls', oldValue: 'off' }]);
  assert.equal(bar.style['--player-center-tail'], '234px');
  skip = false;
  boxes['.player-controls'].right = 138;
  onMutation([{ type: 'attributes', target: bar, attributeName: 'hidden', oldValue: '' }]);
  assert.equal(bar.style['--player-center-tail'], '192px');
});

test('Shuffle keeps its compact width and the bar refits when the scope label changes', async t => {
  const css = await readCss('src/styles/base.css');
  assert.match(css, /\.player-shuffle \{\s*width: 32px;/);
  assert.match(css, /content: attr\(data-shuffle-scope-label\)/);
  const bar = new FakeElement('player-bar', 'footer');
  const button = new FakeElement('player-shuffle', 'button');
  let mutate;
  class Resize { observe() {} disconnect() {} }
  class Mutation {
    constructor(fn) { mutate = fn; }
    observe(node, options) { assert.ok(options.attributeFilter.includes('data-shuffle-scope-label')); }
    disconnect() {}
  }
  bar.getBoundingClientRect = () => ({
    width: bar.dataset.measuring !== undefined && bar.dataset.fit === 'full'
      && button.hasAttribute('data-shuffle-scope-label') ? 1060 : 1024,
  });
  t.after(bindPlayerBarFit(bar, { ResizeObserver: Resize, MutationObserver: Mutation }));
  assert.equal(bar.dataset.fit, 'full');
  const attributeName = 'data-shuffle-scope-label';
  button.setAttribute(attributeName, 'Album');
  mutate([{ type: 'attributes', target: button, attributeName, oldValue: null }]);
  assert.equal(bar.dataset.fit, 'meter');
  button.removeAttribute(attributeName);
  mutate([{ type: 'attributes', target: button, attributeName, oldValue: 'Album' }]);
  assert.equal(bar.dataset.fit, 'full');
});

test('Wide waveform refits the same-width bar on both entry and exit', t => {
  const bar = new FakeElement('player-bar', 'footer');
  const app = bar.parentElement = new FakeElement('app', 'div');
  const attributeName = 'data-wide-waveform';
  let mutate;
  class Resize { observe() {} disconnect() {} }
  class Mutation {
    constructor(fn) { this.notify = fn; }
    observe(node, options) {
      if (node === app && options.attributeFilter.includes(attributeName)) mutate = this.notify;
    }
    disconnect() {}
  }
  bar.getBoundingClientRect = () => ({
    width: bar.dataset.measuring !== undefined && app.hasAttribute(attributeName) ? 1180 : 1024,
  });
  t.after(bindPlayerBarFit(bar, { ResizeObserver: Resize, MutationObserver: Mutation }));
  assert.equal(bar.dataset.fit, 'full');
  app.setAttribute(attributeName, 'true');
  mutate([{ type: 'attributes', target: app, attributeName, oldValue: null }]);
  assert.equal(bar.dataset.fit, 'stack');
  app.removeAttribute(attributeName);
  mutate([{ type: 'attributes', target: app, attributeName, oldValue: 'true' }]);
  assert.equal(bar.dataset.fit, 'full');
});

test('Computer track buttons compact before other footer controls', async (t) => {
  const bar = new FakeElement('player-bar', 'footer');
  let resize;
  let width = 1120;
  class Resize {
    constructor(fn) { resize = fn; }
    observe() {}
    disconnect() {}
  }
  class Mutation {
    observe() {}
    disconnect() {}
  }
  const videoWidths = { full: 1060, tracks: 991, meter: 893 };
  bar.querySelector = (selector) => selector === '.player-track-button:not([hidden])' ? {} : null;
  bar.getBoundingClientRect = () => ({
    width: bar.dataset.measuring === undefined ? width : videoWidths[bar.dataset.fit],
  });
  t.after(bindPlayerBarFit(bar, { ResizeObserver: Resize, MutationObserver: Mutation }));
  assert.equal(bar.dataset.fit, 'full');
  width = 1024;
  resize();
  assert.equal(bar.dataset.fit, 'tracks');
  width = 990;
  resize();
  assert.equal(bar.dataset.fit, 'meter');

  const html = await read('src/index.html');
  const css = await readCss('src/styles/base.css');
  assert.match(html, /id="player-picture"[^>]*>[\s\S]*?id="player-subtitles"[^>]*title="Subtitles \(C\)"[\s\S]*?id="player-audio"[^>]*title="Audio"/);
  assert.match(css, /@media \(max-width: 1024px\) \{\s*\.player-bar \.player-track-button \{ width: 36px; padding: 0; \}\s*\.player-bar \.player-track-button span \{ display: none; \}/);
});

test('one-row measurement uses the visible buttons, gaps and title floor', async () => {
  const css = await readCss('src/styles/base.css');
  assert.match(css, /#player-bar\[data-measuring\] \{\s*width: max-content;\s*grid-template-columns: max-content var\(--player-meta-min\) repeat\(3, max-content\)/);
  assert.match(css, /grid-template-columns: auto minmax\(var\(--player-meta-min\), 1\.4fr\) auto minmax\(max-content, 1fr\) auto/);
  assert.match(css, /\.player-bar \{\s*--player-meta-min: 160px;/);
  assert.match(css, /\.player-bar:has\(\.player-fav-cat:not\(\[hidden\]\)\):not\(:has\(\.player-resume-actions:not\(\[hidden\]\)\)\) \{\s*--player-meta-min: 200px;/);
  assert.match(css, /grid-template-columns: auto minmax\(var\(--player-meta-min\), 1fr\) auto auto;/);
  assert.match(css, /grid-template-columns: max-content var\(--player-meta-min\) repeat\(2, max-content\);/);
  assert.match(css, /\.player-picture \{\s*width: 68px;/);
  assert.match(css, /\.player-volume > \.volume-stepper \{ width: 30px;/);
  assert.match(css, /\.player-picture-slot\[inert\] \{ display: none;/);
  assert.match(css, /\.player-action \{ flex: none; width: 126px;/);
  assert.match(css, /\.player-eq \{\s*width: 68px;/);
  for (const [selector, states] of [['player-meter', ['meter', 'time', 'record', 'eq', 'stack']],
    ['player-time', ['time', 'record', 'eq', 'stack']], ['player-action-label', ['record', 'eq', 'stack']],
    ['player-eq-state', ['eq', 'stack']], ['player-picture-state', ['eq', 'stack']]]) {
    const rule = css.split('\n').find(line => line.startsWith('.player-bar:is(') && line.includes(' .' + selector));
    assert.deepEqual([...rule.matchAll(/data-fit="(\w+)"/g)].map(m => m[1]), states);
  }
  assert.match(css, /#player-bar\[data-fit="stack"\] \{[^}]*grid-template-areas: "primary primary primary" "actions progress volume"/);
  assert.match(css, /\.player-bar\.is-capture-only \{[^}]*grid-template-areas: "actions"/);
  assert.match(css, /#player-capture-status-text \{\s*overflow: hidden;\s*text-overflow: ellipsis;\s*white-space: nowrap;/);
});

test('resume choices occupy the title slot in either player grid', async () => {
  const html = await read('src/index.html');
  const css = await readCss('src/styles/base.css');
  assert.match(html, /class="player-text">\s*<div id="player-title"[^>]*><\/div>\s*<div id="player-resume-actions"[^>]*hidden>[\s\S]*?id="player-resume-part"[\s\S]*?id="player-start-over"[\s\S]*?class="player-source-row"/);
  assert.match(css, /\.player-text:has\([^{}]*\[hidden\][^{}]*\) > \.player-title \{ display: none; \}/);
  assert.doesNotMatch(css, /\.player-resume-actions\s*\{[^}]*grid-column:/);
});

test('the same footer groups fill the one-row and stacked layouts', async () => {
  const html = await read('src/index.html');
  assert.equal((html.match(/class="player-part-slot" hidden>/g) || []).length, 2);
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  const bar = new FakeElement('player-bar');
  const stack = [bar];
  for (const [tag] of footer.matchAll(/<\/?div\b[^>]*>/g)) {
    if (tag.startsWith('</')) stack.pop();
    else {
      const node = new FakeElement();
      node.className = tag.match(/class="([^"]+)"/)?.[1];
      stack.at(-1).appendChild(node);
      stack.push(node);
    }
  }
  assert.deepEqual(stack, [bar]);
  assert.deepEqual(bar.children.map(n => n.className), ['player-primary', 'player-actions', 'player-progress', 'player-volume']);
  assert.deepEqual(bar.children[0].children.map(n => n.className), ['player-controls', 'player-meta']);
});

test('Clear cache keeps its full label in Settings', async () => {
  const base = await readCss('src/styles/base.css');
  assert.match(base, /\.modal\[aria-labelledby="settings-title"\] \.btn \{[^}]*white-space: nowrap;/);
  assert.match(base, /\.modal\[aria-labelledby="settings-title"\] \[data-act="clear-cache"\] \{ min-inline-size: max-content; \}/);
});
