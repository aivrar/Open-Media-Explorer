import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { computerWindow, mountComputerWindow } from '../src/modes/computer-window.js';
import { bindPlayerLocate, PLAYER_LOCATE_LABEL } from '../src/lib/player-locate.js';
import { browserAction, setOpenBrowserHandler } from '../src/lib/browser-client.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { subscribe as subscribeState } from '../src/lib/state.js';
import { createPlayerDom, FakeElement } from './helpers/fake-dom.js';

// Issue #6 (comment 7579369230): coming back from Now Playing moved the
// Folders grid from J to L. The saved spot was restored while the docked grid
// was a pixel narrower (one column fewer); the grid then settled at its real
// width and the window kept the same scrollTop, rows further down the list.

class Node extends FakeElement {
  style = { setProperty(name, value) { this[name] = value; } };
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 0;
  clientHeight = 0;

  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }

  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(node, next) {
    node.remove();
    node.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
}

// Cards as in the Computer grids: 156px wide, 12px apart, rows 242px apart.
const CARD = 156;
const GAP = 12;
const STRIDE = 242;
const widthFor = (columns) => columns * (CARD + GAP) - GAP;

function grid(count = 600, { stride = STRIDE, columnWidth = CARD, gap = GAP } = {}) {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new Node('', tag), { ownerDocument: doc });
  const viewport = doc.createElement('div');
  const list = doc.createElement('div');
  viewport.append(list);
  viewport.clientHeight = 900;
  viewport.clientWidth = widthFor(5);
  let contentHeight = 0;
  let scroll = 0;
  Object.defineProperty(viewport, 'scrollTop', {
    get: () => viewport.clientWidth ? Math.min(scroll, Math.max(0, contentHeight - viewport.clientHeight)) : 0,
    set: (top) => { scroll = Math.min(top, Math.max(0, contentHeight - viewport.clientHeight)); },
  });
  let resize = null;
  const win = new EventTarget();
  win.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() {}
  };
  const keys = Array.from({ length: count }, (_, index) => `tile ${index}`);
  const windowed = mountComputerWindow(viewport, list, {
    stride, columnWidth, columnGap: gap, doc, win,
    makeRow: (index) => ({ node: doc.createElement('div'), key: keys[index] }),
    indexOfKey: (key) => keys.indexOf(key), placeWindow({ total }) { contentHeight = total - gap; },
  });
  const settle = (columns) => {
    viewport.clientWidth = columns ? widthFor(columns) : 0;
    resize();
  };
  const scrollBy = (top) => {
    viewport.scrollTop = top;
    viewport.dispatchEvent(new Event('scroll'));
  };
  return { viewport, windowed, settle, scrollBy, count, measure: () => resize() };
}

test('a spot restored in a grid one column short comes back to the same row when the grid settles', () => {
  const { viewport, windowed, settle } = grid();
  // The pinned tile was 484px below the top edge when the user left.
  const saved = { anchorKey: 'tile 300', anchorOffset: 484, anchorExact: true };
  windowed.update(600, 0, saved);
  assert.equal(viewport.scrollTop, Math.floor(300 / 5) * STRIDE - 484);
  settle(6);
  assert.equal(viewport.scrollTop, Math.floor(300 / 6) * STRIDE - 484, 'the pinned tile is back 484px below the edge');
  settle(7);
  assert.equal(viewport.scrollTop, Math.floor(300 / 7) * STRIDE - 484);
  windowed.destroy();
});

test('a width change keeps the items at the top, not the pixels, once the list was scrolled by hand', () => {
  const { viewport, windowed, settle, scrollBy } = grid();
  windowed.update(600, 0);
  // Item 200 starts the top row (row 40 of 5), 30px of it above the edge.
  scrollBy(40 * STRIDE + 30);
  settle(6);
  assert.equal(viewport.scrollTop, Math.floor(200 / 6) * STRIDE + 30);
  assert.equal(windowed.topIndex(), 198, 'the row holding item 200 is at the top');
  settle(5);
  assert.equal(viewport.scrollTop, 40 * STRIDE + 30, 'and back again, to the same pixel');
  windowed.destroy();
});

test('an A-Z jump keeps its letter at the top through a column change', () => {
  const { viewport, windowed, settle } = grid();
  windowed.update(600, 0);
  windowed.scrollToIndex(355);
  assert.equal(viewport.scrollTop, Math.floor(355 / 5) * STRIDE);
  settle(6);
  assert.equal(viewport.scrollTop, Math.floor(355 / 6) * STRIDE);
  windowed.destroy();
});

test('a height change alone never moves the list', () => {
  const { viewport, windowed, measure } = grid();
  windowed.update(600, 0, { anchorKey: 'tile 300', anchorOffset: 100, anchorExact: true });
  const top = viewport.scrollTop;
  viewport.clientHeight = 500;
  measure();
  assert.equal(viewport.scrollTop, top);
  windowed.destroy();
});

test('twenty alternating resizes preserve a fractional bottom anchor, including a hidden interval', () => {
  const stride = 242.375;
  const { viewport, settle, scrollBy, windowed } = grid(600, { stride });
  windowed.update(600);
  const bottom = 120 * stride - GAP - viewport.clientHeight;
  scrollBy(bottom);
  const index = Math.floor(bottom / stride) * 5;
  for (let cycle = 0; cycle < 10; cycle++) {
    settle(3);
    assert.equal(viewport.scrollTop, Math.floor(index / 3) * stride + bottom % stride);
    settle(0);
    assert.equal(viewport.scrollTop, 0);
    settle(5);
    assert.equal(viewport.scrollTop, bottom);
  }
  // A-Z immediately after layout changes, before ResizeObserver delivers.
  viewport.clientWidth = widthFor(2);
  assert.equal(windowed.scrollToIndex(599), 300 * stride - GAP - viewport.clientHeight);
  settle(6);
  assert.equal(viewport.scrollTop, 100 * stride - GAP - viewport.clientHeight);
  windowed.destroy();
});

test('first paint and an update while hidden restore the requested place once visible', () => {
  const { viewport, settle, windowed } = grid();
  settle(0);
  windowed.update(600, 321.5);
  settle(5);
  assert.equal(viewport.scrollTop, 321.5);
  settle(0);
  windowed.update(600, 0, { anchorKey: 'tile 300', anchorOffset: 33.5, anchorExact: true });
  windowed.update(600); // A scan can refresh the list again before the tab is visible.
  settle(6);
  assert.equal(viewport.scrollTop, 50 * STRIDE - 33.5);
  windowed.destroy();
});

test('empty, single-row and top-pinned grids stay at zero and table rows ignore width changes', () => {
  assert.deepEqual(computerWindow(600, STRIDE, 0, 0, 0), { start: 0, end: 0, total: 0 });
  for (const count of [0, 1, 600]) {
    const { viewport, settle, windowed } = grid(count);
    windowed.update(count);
    if (count) windowed.scrollToIndex(Math.min(4, count - 1));
    settle(1);
    assert.equal(viewport.scrollTop, 0);
    assert.equal(windowed.revealIndex(0), count > 0);
    windowed.destroy();
  }
  const { viewport, settle, windowed, scrollBy } = grid(600, { stride: 36, columnWidth: 0, gap: 0 });
  windowed.update(600);
  scrollBy(1555.5);
  settle(1);
  assert.equal(viewport.scrollTop, 1555.5);
  windowed.destroy();
});

test('revealIndex centres a row out of view and leaves a row in full view alone', () => {
  const { viewport, windowed } = grid();
  windowed.update(600, 0);
  assert.equal(windowed.revealIndex(3), true);
  assert.equal(viewport.scrollTop, 0, 'already showing: nothing moves');
  assert.equal(windowed.revealIndex(400), true);
  const rowTop = Math.floor(400 / 5) * STRIDE;
  assert.equal(viewport.scrollTop, Math.round(rowTop - (900 - (STRIDE - GAP)) / 2));
  assert.equal(windowed.revealIndex(599), true);
  assert.ok(viewport.scrollTop <= Math.ceil(600 / 5) * STRIDE - GAP - 900, 'never past the end');
  assert.equal(windowed.revealIndex(600), false);
  assert.equal(windowed.revealIndex(-1), false);
  windowed.destroy();
});

function playerBar(item, library) {
  const art = new FakeElement('', 'div');
  const title = new FakeElement('player-title', 'div');
  const doc = {
    querySelector: (selector) => (selector === '#player-bar .player-art-box' ? art : null),
    getElementById: (id) => (id === 'player-title' ? title : null),
  };
  const listeners = new Map();
  const subscribe = (name, fn) => {
    listeners.set(name, fn);
    return () => listeners.delete(name);
  };
  const state = { item, canLocate: true };
  const located = [];
  const binding = bindPlayerLocate({
    doc, subscribe, library, getCurrentItem: () => state.item, canLocate: () => state.canLocate,
    onLocate: (current) => located.push(current),
  });
  const key = (node, name, repeat = false) => {
    const event = new Event('keydown', { cancelable: true });
    Object.defineProperty(event, 'key', { value: name });
    Object.defineProperty(event, 'repeat', { value: repeat });
    node.dispatchEvent(event);
    return event;
  };
  return { art, title, state, located, listeners, binding, key };
}

test('the player bar picture and title show a playing local file in the Computer tab', () => {
  const song = { id: 'computer:song', source: 'computer' };
  const { art, title, state, located, listeners, binding, key } = playerBar(song);
  assert.ok(art.classList.contains('is-locatable'));
  assert.ok(title.classList.contains('is-locatable'));
  assert.equal(art.getAttribute('role'), 'button');
  assert.equal(art.getAttribute('tabindex'), '0');
  assert.equal(art.getAttribute('aria-label'), PLAYER_LOCATE_LABEL);
  assert.equal(art.getAttribute('title'), 'Show in Computer');
  assert.equal(title.getAttribute('title'), PLAYER_LOCATE_LABEL);
  art.dispatchEvent(new Event('click'));
  title.dispatchEvent(new Event('click'));
  assert.equal(located.length, 2);
  assert.ok(located[0] === song);
  assert.equal(key(art, 'Enter').defaultPrevented, true);
  key(art, ' ');
  key(art, 'Enter', true);
  key(art, 'a');
  assert.equal(located.length, 4, 'Enter and Space once each; a held key and other keys do nothing');

  // An incomplete reference with no media type or delivery is not a station.
  state.item = { id: 'radio:station', source: 'radio-browser' };
  listeners.get('current-item')();
  assert.equal(art.classList.contains('is-locatable'), false);
  assert.equal(title.classList.contains('is-locatable'), false);
  for (const name of ['role', 'tabindex', 'aria-label', 'title']) assert.equal(art.getAttribute(name), null, name);
  art.dispatchEvent(new Event('click'));
  title.dispatchEvent(new Event('click'));
  key(art, 'Enter');
  assert.equal(located.length, 4);

  // The Computer tab turned off in Tabs shown: nothing to show it in.
  state.item = song;
  state.canLocate = false;
  listeners.get('settings-change')();
  assert.equal(art.classList.contains('is-locatable'), false);
  state.canLocate = true;
  listeners.get('settings-change')();
  assert.ok(art.classList.contains('is-locatable'));
  binding.destroy();
  assert.equal(listeners.size, 0);
  art.dispatchEvent(new Event('click'));
  assert.equal(located.length, 4, 'destroy removes the click');
});

test('Show in Computer is wired from the player bar to the Computer tab', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /bindPlayerLocate\(\{/);
  assert.match(main, /emit\('computer-locate-playing'\)/);
  assert.match(main, /setMode\('computer', \{ locate: item.id \}\)/);
  const css = readCssSync('src/styles/base.css');
  assert.match(css, /:is\(\.player-art-box, \.player-title\)\.is-locatable \{ cursor: pointer; \}/);
  assert.match(css, /\.player-bar\.is-browser-playing \.player-title \{\s+cursor: pointer;/);
});

test('both locate controls respect keyboard focus, drag gestures, stream changes and teardown', () => {
  const song = { id: 'computer:local', source: 'computer' };
  const { art, title, state, located, binding, key } = playerBar(song);
  assert.equal(title.getAttribute('tabindex'), '0');
  assert.equal(title.getAttribute('role'), 'button');
  assert.equal(title.getAttribute('aria-description'), PLAYER_LOCATE_LABEL);
  key(title, 'Enter');
  key(title, ' ');
  key(title, ' ', true);
  const pointer = (type, x) => Object.assign(new Event(type), { detail: 1, clientX: x, clientY: 10 });
  art.dispatchEvent(pointer('pointerdown', 20));
  art.dispatchEvent(pointer('click', 40));
  assert.equal(located.length, 2);
  for (const source of ['radio-browser', 'iptv', 'podcast', 'internet-archive', 'browser', 'web']) {
    state.item = { source, id: source + ':example' };
    for (const node of [art, title]) {
      node.dispatchEvent(new Event('click')); // Recheck even before current-item notification.
      assert.equal(node.classList.contains('is-locatable'), false);
      assert.equal(node.getAttribute('role'), null);
      assert.equal(node.getAttribute('tabindex'), null);
      assert.equal(key(node, 'Enter').defaultPrevented, false);
      assert.equal(key(node, ' ').defaultPrevented, false);
      assert.ok(node.dispatchEvent(new Event('drop', { cancelable: true })));
    }
  }
  state.item = song;
  binding.sync();
  state.canLocate = false;
  key(art, ' ');
  assert.equal(located.length, 2);
  state.canLocate = true;
  binding.sync();
  binding.destroy();
  for (const node of [art, title]) {
    assert.equal(node.classList.contains('is-locatable'), false);
    assert.equal(node.getAttribute('tabindex'), null);
    assert.equal(key(node, ' ').defaultPrevented, false);
  }
});

test('removing the playing file disables both targets until its index entry returns', () => {
  let publish;
  const library = {
    getComputerLibrary: () => ({ loaded: false, items: [] }),
    subscribeComputerLibrary(fn) { publish = fn; return () => { publish = null; }; },
  };
  const { art, title, binding, located } = playerBar({ source: 'computer', id: 'computer:song' }, library);
  assert.ok(art.classList.contains('is-locatable'));
  publish({ loaded: true, items: [] });
  assert.equal(art.classList.contains('is-locatable'), false);
  title.dispatchEvent(new Event('click'));
  assert.deepEqual(located, []);
  publish({ loaded: true, items: [{ id: 'song' }] });
  assert.ok(title.classList.contains('is-locatable'));
  binding.destroy();
  assert.equal(publish, null);
});

test('letting go of the title leaves the button the Browser put there', () => {
  const { art, title, state, listeners, binding } = playerBar({ id: 'computer:song', source: 'computer' });
  const bar = new FakeElement('player-bar');
  title.closest = (selector) => (selector === '#player-bar' ? bar : null);
  bar.classList.add('is-browser-playing');
  state.item = null;
  listeners.get('current-item')();
  assert.equal(title.classList.contains('is-locatable'), false);
  assert.equal(title.getAttribute('aria-description'), null);
  assert.equal(title.getAttribute('role'), 'button');
  assert.equal(title.getAttribute('tabindex'), '0');
  for (const name of ['role', 'tabindex', 'aria-label', 'title']) assert.equal(art.getAttribute(name), null, name);
  binding.destroy();
});

test('while the Browser leads the bar its title opens the Browser tab, not Show in Computer', async (t) => {
  const { elements, document } = createPlayerDom();
  const bar = elements['player-bar'];
  const title = elements['player-title'];
  title.closest = (selector) => (selector === '#player-bar' ? bar : null);
  const art = new FakeElement('', 'div');
  const reply = (data) => Response.json({ ok: true, data, error: null });
  const globals = {
    document,
    window: {},
    async fetch(path) {
      if (path === '/api/v1/session') return reply({ token: 'browser-title' });
      if (path === '/api/v1/computer/play') {
        return reply({ url: '/api/v1/computer/media/song', kind: 'audio', duration: 120 });
      }
      if (path === '/api/v1/media/register') {
        return reply({ media_id: 'remote_title_0001', relay_url: '/api/v1/media/remote_title_0001' });
      }
      return reply({});
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, globalThis[name]]));
  Object.assign(globalThis, globals);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const page = {
    available: true, ready: true, visible: true, url: 'https://example.com/clip',
    title: 'A clip', media_title: 'A clip', muted: false,
  };
  const browser = (playing, patch) => browserAction({ action: 'bounds' },
    async () => ({ ...page, playing_audio: playing, ...patch }));
  const opened = [];
  const located = [];
  let player;
  let binding;
  try {
    player = await import(`../src/lib/player.js?browser-title=${now}`);
    player.initPlayer();
    setOpenBrowserHandler((url) => opened.push(url));
    binding = bindPlayerLocate({
      doc: { querySelector: () => art, getElementById: () => title },
      getCurrentItem: player.getCurrentItem, subscribe: subscribeState,
      onLocate: (item) => located.push(item.id),
    });
    const press = (name) => {
      const event = new Event('keydown', { cancelable: true });
      Object.defineProperty(event, 'key', { value: name });
      title.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const activate = () => {
      title.dispatchEvent(new Event('click'));
      return [press('Enter'), press(' ')];
    };
    // A new audible edge, past the grace period after a native item.
    const browserTakesOver = async () => {
      await browser(false);
      now += 60_000;
      await browser(true);
      assert.equal(player.isBrowserLeadingBar(), true);
      assert.equal(title.getAttribute('role'), 'button');
      assert.equal(title.getAttribute('tabindex'), '0');
      assert.equal(title.classList.contains('is-locatable'), false);
      assert.equal(title.getAttribute('aria-description'), null);
      assert.equal(title.title, 'A clip (click to open Browser)');
    };

    await browserTakesOver();
    assert.deepEqual(activate(), [true, true]);
    assert.equal(opened.length, 3, 'click, Enter and Space open the Browser tab');
    assert.deepEqual(located, []);

    // Browser to a local file: the title is Show in Computer.
    await player.playItem(makeComputerItem({ id: 'song', kind: 'audio', title: 'Song', ext: 'mp3', duration: 120 }));
    assert.equal(player.isBrowserLeadingBar(), false);
    assert.ok(title.classList.contains('is-locatable'));
    assert.equal(title.getAttribute('role'), 'button');
    assert.equal(title.getAttribute('tabindex'), '0');
    assert.equal(title.getAttribute('aria-description'), PLAYER_LOCATE_LABEL);
    activate();
    assert.deepEqual(located, ['computer:song', 'computer:song', 'computer:song']);
    assert.equal(opened.length, 3);

    // Browser to a radio station: ownership passes to Library.
    player.stop();
    await browserTakesOver();
    await player.playItem({
      id: 'radio-browser:station', source: 'radio-browser', type: 'audio', delivery: 'live',
      title: 'Station', stream_url: 'https://radio.example/live.mp3',
    });
    assert.equal(player.getCurrentItem()?.id, 'radio-browser:station');
    assert.equal(player.isBrowserLeadingBar(), false);
    assert.equal(title.classList.contains('is-locatable'), true);
    assert.equal(title.getAttribute('aria-description'), 'Show in Library');
    assert.deepEqual(activate(), [true, true]);
    assert.equal(opened.length, 3);
    assert.deepEqual(located.slice(3), Array(3).fill('radio-browser:station'));
  } finally {
    binding?.destroy();
    player?.stop();
    await browser(false, { available: false, ready: false, visible: false });
    setOpenBrowserHandler(null);
    for (const [name, value] of previous) globalThis[name] = value;
  }
});

test('both bar controls follow the favorite, saved playlist and catalog destinations', async t => {
  const { getState } = await import('../src/lib/state.js');
  const { resetPlaylistCacheForTests, loadPlaylists } = await import('../src/lib/playlists.js');
  const item = { source: 'iptv-org', type: 'tv', id: 'iptv-org:news', stream_url: 'https://news.example/live' };
  const favorites = getState().favorites;
  const { title, art, located, listeners, binding } = playerBar(item);
  t.after(() => { binding.destroy(); getState().favorites = favorites; return resetPlaylistCacheForTests(); });
  const check = label => {
    for (const node of [art, title]) {
      assert.equal(node.getAttribute('title'), label);
      assert.equal(node.getAttribute(node === title ? 'aria-description' : 'aria-label'), label);
      node.dispatchEvent(new Event('click'));
      assert.equal(located.at(-1), item);
    }
  };
  check('Show in Library');
  await loadPlaylists(async () => ({ playlists: [{ id: 'news', name: 'News', items: [{ ...item, id: 'playlist:n' }] }] }));
  listeners.get('playlists-change')();
  check('Show in My Playlists');
  getState().favorites = [item];
  listeners.get('favorites-change')();
  check('Show in Favorites');
  assert.equal(located.length, 6);
});
