import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { closestTagOrClass, FakeElement } from './helpers/fake-dom.js';

const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
function rule(selector) {
  const start = css.indexOf(selector + ' {');
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start));
}
const all = (root, selector) => root.querySelectorAll(selector);
const find = (root, selector) => {
  const node = root.querySelector(selector);
  assert.ok(node, selector);
  return node;
};
function fire(node, type = 'click', props = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), props);
  node.dispatchEvent(event);
  return event;
}

class Element extends FakeElement {
  closest = closestTagOrClass;
  clientWidth = 1000;
  clientHeight = 480;
  scrollLeft = 0;
  scrollTop = 0;
  scrollWidth = 1000;
  style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
  get childNodes() { return this.children; }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  set textContent(value) { this.text = value; this.children?.splice(0); }
  get className() { return [...this.classList.values].join(' '); }
  set className(value) { this.classList.values = new Set(value.split(/\s+/).filter(Boolean)); }
  get isConnected() { return this.ownerDocument.body.contains(this); }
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
  replaceChildren(...nodes) {
    this.text = '';
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  remove() {
    if (!this.parentElement) return;
    const siblings = this.parentElement.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
  scrollIntoView(options) { this.revealed = options; }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(child.closest(selector) === child ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function folders(online, offline) {
  return Array.from({ length: online + offline }, (_, i) => ({
    id: 'drive' + i, path: 'D:\\Media' + i, available: i >= offline,
  }));
}
function video(rel, folder = 'drive0') {
  return { id: folder + rel, kind: 'video', folder, title: rel, rel, ext: 'mp4', duration: 90 };
}
const mixed = [video('Anime/Film.mp4'), video('Anime/Series/Episode.mp4')];
function mount(t, saved, items = [], layout = 'compact') {
  resetComputerSessionViewForTests();
  const doc = new EventTarget();
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  const observers = new Map();
  const win = doc.defaultView = Object.assign(new EventTarget(), {
    innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    ResizeObserver: class {
      constructor(callback) { this.resize = callback; }
      observe(node) { observers.set(node, this); }
      unobserve(node) { observers.delete(node); }
      disconnect() { for (const [node, observer] of observers) if (observer === this) observers.delete(node); }
    },
  });
  let snapshot = { loaded: true, items, folders: saved, status: { scanning: false, phase: 'idle', ffprobe: true } };
  let publish;
  const library = {
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(fn) { publish = fn; return () => {}; },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const settings = { computerVideoView: 'folders', computerFolderLayout: layout, computerFileView: 'list' };
  const listeners = new Map();
  const destroy = renderComputer(host, {
    doc, win, library, loadImage: async () => {}, play() {},
    onState(name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(callback);
      return () => listeners.get(name).delete(callback);
    },
    appState: () => ({ settings, favorites: [] }),
  });
  t.after(() => { destroy(); resetComputerSessionViewForTests(); });
  const one = selector => find(host, selector);
  const button = name => all(host, 'button').find(btn => btn.textContent === name);
  const update = patch => { snapshot = { ...snapshot, ...patch }; publish(snapshot); };
  const change = folders => update({ folders });
  if (items.length) fire(button('Videos ' + items.length));
  const emit = name => { for (const callback of listeners.get(name)) callback(); };
  return { host, doc, one, button, change, update, observers, destroy, emit };
}

test('play rejection floats between content and Folders without affecting notes or navigation', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { one, doc, button } = mount(t, folders(0, 1), mixed);
  fire(one('.computer-album-card'));
  const root = one('.computer-root');
  const toast = one('.computer-play-error');
  const notes = one('.computer-notes');
  const live = root.children.find(el => el.getAttribute('aria-live') === 'polite');
  assert.ok(toast.parentElement === root && root.children.indexOf(toast) < root.children.indexOf(live));
  const style = rule('.computer-play-error');
  assert.match(style, /position: absolute;/);
  assert.match(style, /top: var\(--computer-toast-top, 46px\);\s*left: 50%;\s*transform: translateX\(-50%\)/);
  const z = style => Number(style.match(/z-index: (\d+)/)[1]);
  assert.ok(z(style) > 0 && z(style) < z(rule('.computer-folders[data-floating="true"]')));
  assert.match(css, /\.computer-notes:not\(:has\(> :not\(\[hidden\]\):not\(:empty\)\)\)[^{]+\{ display: none/);
  const back = button('Back');
  const row = one('.computer-cell-wrap').closest('tr');
  fire(row);
  assert.equal(toast.hidden, false);
  assert.ok(notes.children.every(node => node.hidden || !node.textContent));
  assert.equal(one('.computer-play-error-text').textContent, 'That folder is not connected.');
  const action = find(toast, '.computer-play-error-action');
  assert.equal(action.hidden, false);
  assert.equal(action.textContent, 'Open Folders');
  const close = find(toast, '.computer-play-error-close');
  assert.ok(close === action.nextElementSibling);
  assert.equal(close.type, 'button');
  assert.equal(close.getAttribute('aria-label'), 'Dismiss alert');
  assert.equal(close.title, 'Dismiss');
  assert.equal(close.textContent, '\u00d7');
  close.focus();
  fire(close);
  assert.ok(toast.hidden && doc.activeElement === one('.computer-folders-btn'));
  t.mock.timers.tick(5000);
  assert.equal(live.textContent, '');
  back.focus();
  fire(row);
  t.mock.timers.tick(5000);
  assert.ok(toast.hidden && doc.activeElement === back && button('Back') === back);
});

test('play errors clear the wrapping toolbar and dodge focus using the top position', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { one, doc, button, observers, destroy } = mount(t, folders(0, 1), mixed);
  fire(one('.computer-album-card'));
  const root = one('.computer-root');
  const bar = one('.computer-top-bar');
  const toast = one('.computer-play-error');
  const back = button('Back');
  const row = one('.computer-cell-wrap').closest('tr');
  const atBottom = () => toast.classList.contains('is-bottom');
  assert.match(rule('.computer-play-error.is-bottom'), /top: auto;\s*bottom: 12px;/);
  bar.offsetTop = 10;
  bar.offsetHeight = 70;
  toast.getBoundingClientRect = () => {
    const top = atBottom() ? 440 : parseInt(root.style['--computer-toast-top'], 10);
    return { left: 140, right: 420, top, bottom: top + 28 };
  };
  back.getBoundingClientRect = () => ({ left: 100, right: 150, top: 90, bottom: 120 });
  back.focus();
  fire(row);
  assert.equal(root.style['--computer-toast-top'], '86px');
  assert.ok(atBottom() && doc.activeElement === back);
  bar.offsetHeight = 84;
  observers.get(bar).resize();
  assert.equal(root.style['--computer-toast-top'], '100px');
  assert.ok(atBottom(), 'rechecking the same focus must not flip the toast back');
  row.getBoundingClientRect = () => ({ left: 0, right: 500, top: 128, bottom: 160 });
  row.focus();
  fire(root, 'focusin');
  assert.ok(!atBottom());
  back.focus();
  fire(root, 'focusin');
  assert.ok(atBottom());
  doc.body.focus();
  fire(root, 'focusout');
  assert.ok(!atBottom());
  const search = find(one('.computer-search'), 'input');
  search.getBoundingClientRect = back.getBoundingClientRect;
  search.focus();
  fire(root, 'focusin');
  assert.ok(!atBottom());
  row.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0 });
  row.focus();
  fire(root, 'focusin');
  assert.ok(!atBottom());
  back.focus();
  fire(root, 'focusin');
  assert.ok(atBottom());
  fire(one('.computer-play-error-close'));
  assert.ok(toast.hidden && !atBottom() && !observers.has(bar));
  destroy();
  for (const type of ['focusin', 'focusout']) assert.equal(getEventListeners(root, type).length, 0);
});

test('bottom play error stays in place when Open Folders or Dismiss gains focus', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { one, button, doc } = mount(t, folders(0, 1), mixed);
  fire(one('.computer-album-card'));
  const root = one('.computer-root');
  const toast = one('.computer-play-error');
  const back = button('Back');
  const row = one('.computer-cell-wrap').closest('tr');
  toast.getBoundingClientRect = () => ({ left: 140, right: 420, top: 86, bottom: 114 });
  back.getBoundingClientRect = () => ({ left: 100, right: 150, top: 90, bottom: 120 });
  row.getBoundingClientRect = () => ({ left: 0, right: 500, top: 128, bottom: 160 });

  for (const selector of ['.computer-play-error-action', '.computer-play-error-close']) {
    back.focus();
    fire(row);
    assert.equal(toast.classList.contains('is-bottom'), true);
    const control = find(toast, selector);
    doc.body.focus();
    fire(root, 'focusout', { relatedTarget: control });
    assert.equal(toast.classList.contains('is-bottom'), true, selector);
    control.focus();
    fire(root, 'focusin');
    assert.equal(toast.classList.contains('is-bottom'), true, selector);
    row.focus();
    fire(root, 'focusin');
    assert.equal(toast.classList.contains('is-bottom'), false);
  }
});

test('play errors dodge the focused row after notes disappear and on captured scroll', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const listen = t.mock.method(Element.prototype, 'addEventListener');
  const { one, doc, update, observers, destroy } = mount(t, folders(0, 1), mixed);
  fire(one('.computer-album-card'));
  const root = one('.computer-root');
  const notes = one('.computer-notes');
  const failure = find(notes, '.computer-failure');
  const toast = one('.computer-play-error');
  const bar = one('.computer-top-bar');
  const row = one('.computer-cell-wrap').closest('tr');
  const viewport = row.closest('.computer-table-scroll');
  const atBottom = () => toast.classList.contains('is-bottom');
  bar.offsetHeight = 60;
  toast.getBoundingClientRect = () => {
    const top = atBottom() ? 440 : parseInt(root.style['--computer-toast-top'], 10);
    return { left: 140, right: 420, top, bottom: top + 28 };
  };
  row.getBoundingClientRect = () => {
    const top = (failure.hidden ? 80 : 140) - viewport.scrollTop;
    return { left: 0, right: 500, top, bottom: top + 30 };
  };
  update({ error: 'Scan failed' });
  row.focus();
  fire(row);
  assert.ok(!failure.hidden && !toast.hidden && !atBottom());
  update({ error: null });
  assert.ok(failure.hidden && atBottom(), 'the frame update moves the row under the toast');
  assert.ok(observers.get(notes) === observers.get(toast));
  update({ error: 'Scan failed' });
  assert.ok(!atBottom());

  // The fake DOM has no event propagation. Check capture and deliver the scroll at the root.
  assert.ok(listen.mock.calls.some(call => call.this === root && call.arguments[0] === 'scroll'
    && call.arguments[2]?.capture && call.arguments[2]?.passive));
  viewport.scrollTop = 60;
  const scroll = new Event('scroll');
  Object.defineProperty(scroll, 'target', { value: viewport });
  root.dispatchEvent(scroll);
  assert.ok(atBottom() && doc.activeElement === row);
  viewport.scrollTop = 0;
  observers.get(notes).resize();
  assert.ok(!atBottom());
  bar.offsetHeight = 130;
  fire(doc.defaultView, 'resize');
  assert.equal(root.style['--computer-toast-top'], '136px');
  assert.ok(atBottom());
  fire(one('.computer-play-error-close'));
  assert.ok(!observers.has(notes));
  destroy();
  assert.equal(getEventListeners(root, 'scroll').length, 0);
  assert.equal(getEventListeners(doc.defaultView, 'resize').length, 0);
});

test('compact strip stays one row and scrolls only for overflowing vertical wheel input', t => {
  const style = rule('.computer-folder-strip');
  for (const value of ['flex-wrap: nowrap', 'overflow-x: auto', 'overflow-y: hidden', 'scrollbar-width: thin']) {
    assert.ok(style.includes(value));
  }
  assert.doesNotMatch(style, /max-height/);
  assert.match(rule('.computer-folder-chip-wrap'), /flex: none/);
  const { one, observers, destroy } = mount(t, folders(1, 0), mixed);
  fire(one('.computer-album-card'));
  const strip = one('.computer-folder-strip');
  const prev = one('.is-prev');
  const next = one('.is-next');
  assert.equal(prev.getAttribute('aria-label'), 'Scroll subfolders left');
  assert.equal(next.getAttribute('aria-label'), 'Scroll subfolders right');
  assert.ok(prev.hidden && next.hidden);
  const wheel = props => fire(strip, 'wheel', { deltaX: 0, deltaY: 60, ...props }).defaultPrevented;
  assert.equal(wheel(), false);
  strip.clientWidth = 400;
  observers.get(strip).resize();
  assert.ok(!prev.hidden && prev.disabled && !next.hidden && !next.disabled);
  fire(next);
  assert.equal(strip.scrollLeft, 300);
  assert.ok(!prev.hidden && !next.hidden);
  assert.ok(!wheel({ ctrlKey: true }) && !wheel({ deltaX: 100 }));
  assert.equal(strip.scrollLeft, 300);
  assert.ok(wheel());
  assert.equal(strip.scrollLeft, 360);
  strip.scrollLeft = 599;
  fire(strip, 'scroll');
  assert.ok(!prev.hidden && !prev.disabled && !next.hidden && next.disabled);
  fire(prev);
  assert.equal(strip.scrollLeft, 299);
  strip.scrollBy = t.mock.fn();
  fire(next);
  assert.deepEqual(strip.scrollBy.mock.calls[0].arguments, [{ left: 300, behavior: 'smooth' }]);
  strip.clientWidth = 999;
  observers.get(strip).resize();
  assert.ok(prev.hidden && next.hidden);
  destroy();
  assert.ok(!observers.has(strip));
  for (const [node, type] of [[strip, 'scroll'], [strip, 'wheel'], [prev, 'click'], [next, 'click']]) {
    assert.equal(getEventListeners(node, type).length, 0);
  }
});

test('strip focus transfers at either boundary and to the nearest chip when overflow ends', t => {
  const { one, doc, observers } = mount(t, folders(1, 0), [...mixed, video('Anime/Extras/Bonus.mp4')]);
  fire(one('.computer-album-card'));
  const strip = one('.computer-folder-strip');
  const prev = one('.is-prev');
  const next = one('.is-next');
  const chips = all(strip, '.computer-folder-chip');
  const resize = width => {
    strip.clientWidth = width;
    observers.get(strip).resize();
  };
  assert.match(rule('.computer-folder-strip-shell'), /padding-inline: 28px/);
  assert.match(rule('.computer-folder-strip-nav:disabled'), /color: var\(--text-dim\)/);
  resize(400);
  next.focus();
  fire(next);
  assert.ok(doc.activeElement === next && !next.disabled);
  fire(next);
  assert.equal(strip.scrollLeft, 600);
  assert.ok(next.disabled && doc.activeElement === prev && !prev.hidden && !prev.disabled);
  fire(prev);
  fire(prev);
  assert.equal(strip.scrollLeft, 0);
  assert.ok(prev.disabled && doc.activeElement === next && !next.hidden && !next.disabled);
  resize(1000);
  assert.ok(prev.hidden && next.hidden && doc.activeElement === chips[1]);
  strip.scrollLeft = 300;
  resize(400);
  prev.focus();
  strip.scrollLeft = 0;
  resize(1000);
  assert.ok(prev.hidden && next.hidden && doc.activeElement === chips[0]);
});

test('a rescan removing all subfolders transfers strip arrow and chip focus to Back', t => {
  const { one, doc, button, update, observers } = mount(t, folders(1, 0), mixed);
  fire(one('.computer-album-card'));
  const shell = one('.computer-folder-strip-shell');
  const strip = one('.computer-folder-strip');
  const back = button('Back');
  strip.clientWidth = 400;
  observers.get(strip).resize();
  for (const selector of ['.is-next', '.computer-folder-chip']) {
    const target = find(shell, selector);
    assert.ok(!shell.hidden && !target.hidden && !target.disabled);
    target.focus();
    update({ items: [mixed[0]] });
    assert.ok(shell.hidden && !strip.children.length);
    assert.ok(doc.activeElement === back && back.isConnected && !back.hidden);
    update({ items: mixed });
  }
  const search = find(one('.computer-search'), 'input');
  search.focus();
  update({ items: [mixed[0]] });
  assert.ok(doc.activeElement === search);
});

test('double-clicking compact strip padding goes back while arrows and chips stay in the folder', t => {
  const { one, button, observers } = mount(t, folders(1, 0), mixed);
  fire(one('.computer-album-card'));
  const shell = one('.computer-folder-strip-shell');
  const page = shell.closest('.computer-album-page');
  const strip = one('.computer-folder-strip');
  strip.clientWidth = 400;
  observers.get(strip).resize();
  const doubleClick = target => {
    const event = new Event('dblclick', { bubbles: true });
    Object.defineProperty(event, 'target', { value: target });
    page.dispatchEvent(event);
  };
  for (const selector of ['.is-next', '.computer-folder-chip']) {
    doubleClick(find(shell, selector));
    assert.ok(shell.isConnected && button('Back'));
  }
  doubleClick(shell);
  assert.ok(!shell.isConnected && !button('Back'));
  assert.ok(one('.computer-album-card'));
});

test('chip resize, shuffle and favorite updates refresh overflow and release removed wrappers', t => {
  const { one, observers, emit, destroy } = mount(t, folders(1, 0), [...mixed, video('Anime/Extras/Bonus.mp4')]);
  fire(one('.computer-album-card'));
  const strip = one('.computer-folder-strip');
  const wraps = all(strip, '.computer-folder-chip-wrap');
  const observer = observers.get(strip);
  const prev = one('.is-prev');
  const next = one('.is-next');
  assert.equal(wraps.length, 2);
  assert.ok(wraps.every(wrap => observers.get(wrap) === observer));
  assert.ok(prev.hidden && next.hidden);
  strip.scrollWidth = 1200;
  observers.get(wraps[1]).resize([{ target: wraps[1] }]);
  assert.ok(!prev.hidden && !next.hidden && !next.disabled);
  strip.scrollWidth = 1000;
  emit('favorites-change');
  assert.ok(prev.hidden && next.hidden);
  strip.scrollWidth = 1200;
  emit('current-item');
  assert.ok(!prev.hidden && !next.hidden && !next.disabled);
  const layout = mode => all(one('.computer-folder-layout-switch'), '.computer-folder-layout-btn')
    .find(btn => btn.dataset.folderLayout === mode);
  fire(layout('cards'));
  assert.ok(wraps.every(wrap => !observers.has(wrap)));
  assert.ok(observers.get(strip) === observer && prev.hidden && next.hidden);
  fire(layout('compact'));
  assert.ok(!prev.hidden && !next.hidden);
  const mounted = one('.computer-folder-chip-wrap');
  assert.ok(observers.get(mounted) === observer);
  destroy();
  assert.ok(!observers.has(strip) && !observers.has(mounted));
});

test('strip wheel converts pixels, lines and pages and passes through at both limits', t => {
  const { one } = mount(t, folders(1, 0), mixed);
  fire(one('.computer-album-card'));
  const strip = one('.computer-folder-strip');
  strip.clientWidth = 400;
  const wheel = (deltaY, deltaMode = 0, deltaX = 0) =>
    fire(strip, 'wheel', { deltaX, deltaY, deltaMode }).defaultPrevented;
  assert.ok(!wheel(-1) && !wheel(0) && !wheel(10, 0, -10));
  const handled = Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 25 });
  handled.preventDefault();
  strip.dispatchEvent(handled);
  assert.equal(strip.scrollLeft, 0);
  assert.ok(wheel(10));
  assert.equal(strip.scrollLeft, 10);
  assert.ok(wheel(2, 1));
  assert.equal(strip.scrollLeft, 42);
  assert.ok(wheel(1, 2));
  assert.equal(strip.scrollLeft, 442);
  assert.ok(wheel(1, 2));
  assert.equal(strip.scrollLeft, 600);
  assert.ok(!wheel(1, 1));
  assert.ok(wheel(-2, 2));
  assert.equal(strip.scrollLeft, 0);
  assert.ok(!wheel(-1, 2));
});

test('Back restores horizontal offset and reveals the selected chip among 56 subfolders', t => {
  const files = Array.from({ length: 56 }, (_, i) => video('Anime/Series ' + i + '/Episode.mp4'));
  const { one, button, doc } = mount(t, folders(1, 0), [mixed[0], ...files]);
  fire(one('.computer-album-card'));
  const strip = one('.computer-folder-strip');
  strip.scrollLeft = 3720;
  const target = all(strip, '.computer-folder-chip')[34];
  fire(target);
  assert.ok(one('.computer-folder-strip-shell').hidden && one('.computer-folder-strip').hidden);
  fire(button('Back'));
  assert.equal(one('.computer-folder-strip').scrollLeft, 3720);
  assert.equal(one('.computer-folder-strip-shell').hidden, false);
  assert.equal(doc.activeElement.dataset.folderKey, target.dataset.folderKey);
  assert.deepEqual(doc.activeElement.revealed, { block: 'nearest', inline: 'nearest' });
});

test('offline badges use danger surfaces and dots with light and high contrast overrides', () => {
  const badge = rule('.computer-offline-badge');
  assert.match(badge, /background: color-mix\(in srgb, var\(--danger\)/);
  assert.doesNotMatch(badge, /--warm/);
  for (const theme of [":root[data-theme='light']", ':root:not([data-theme])']) {
    assert.match(rule(theme + ' .computer-offline-badge'), /--danger: #ae2424/);
  }
  assert.match(rule('.computer-offline-badge.is-compact::before'), /width: 5px; height: 5px/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.computer-play-error, \.computer-offline-badge \{[^}]*color: CanvasText/);
});

test('compact chips update offline borders, counts and tooltips after reconnection', t => {
  const { one, change } = mount(t, folders(0, 1), mixed);
  fire(one('.computer-album-card'));
  const wrap = () => one('.computer-folder-chip-wrap');
  const count = () => find(wrap(), '.computer-folder-chip-count');
  assert.ok(wrap().classList.contains('is-offline'));
  assert.ok(count().classList.contains('computer-offline-badge') && count().classList.contains('is-compact'));
  assert.equal(count().textContent, 'Not connected');
  assert.equal(count().title, 'The folder is not connected.');
  change(folders(1, 0));
  assert.ok(!wrap().classList.contains('is-offline'));
  assert.ok(!count().classList.contains('computer-offline-badge') && !count().classList.contains('is-compact'));
  assert.equal(count().textContent, '1 video');
  assert.equal(count().title, '');
});

for (const [layout, view] of [['root', 'list'], ['cards', 'list'], ['inline', 'grid'], ['inline', 'large']]) {
  test(layout + ' / ' + view + ' folder cards keep error titles and wrap only offline facts in a pill', t => {
    const { host, one, change } = mount(t, folders(0, 1), mixed, layout);
    if (layout !== 'root') fire(one('.computer-album-card'));
    if (view !== 'list') fire(all(host, '.computer-file-view-btn').find(btn => btn.dataset.fileView === view));
    const card = () => one(layout === 'inline' ? '.is-folder-card' : '.computer-album-card');
    const foot = () => find(card(), '.computer-card-facts');
    assert.equal(foot().textContent, 'Not connected');
    const badge = find(foot(), '.computer-offline-badge');
    assert.ok(badge.classList.contains('is-compact'));
    assert.equal(badge.title, 'The folder is not connected.');
    assert.ok(card().classList.contains('has-error'));
    assert.equal(card().title, layout === 'inline' ? 'Folder not connected'
      : layout === 'root' ? 'D:\\Media0\\Anime' : 'D:\\Media0\\Anime\\Series');
    change(folders(1, 0));
    assert.ok(!card().classList.contains('has-error'));
    assert.equal(foot().querySelector('.computer-offline-badge'), null);
    assert.match(foot().textContent, /videos?/);
  });
}

test('Folders retains exact text and sorts connected LEDs first as saved drives change', t => {
  const { one, change } = mount(t, []);
  const button = one('.computer-folders-btn');
  const count = one('.computer-folders-count');
  const leds = one('.computer-folders-leds');
  assert.equal(one('.computer-folders-label').textContent, 'Folders');
  assert.equal(leds.getAttribute('aria-hidden'), 'true');
  for (const [online, offline, expected] of [
    [0, 0, 'Folders (0)'], [2, 5, 'Folders (7, 5 offline)'], [3, 0, 'Folders (3)'],
    [0, 1, 'Folders (1 offline)'], [1, 0, 'Folders (1)'], [0, 0, 'Folders (0)'],
  ]) {
    change(folders(online, offline));
    const total = online + offline;
    assert.equal(button.textContent, expected);
    assert.equal(count.classList.contains('sr-only'), total > 0);
    assert.equal(button.classList.contains('has-offline'), offline > 0);
    assert.equal(leds.hidden, total === 0);
    assert.deepEqual(leds.dataset, { online: String(online), offline: String(offline), total: String(total) });
    assert.deepEqual(leds.children.map(node => node.className), [
      ...Array(online).fill('computer-folder-led is-online'), ...Array(offline).fill('computer-folder-led is-offline'),
    ]);
  }
});

test('LEDs distinguish connected and offline drives by height and fill in every theme', () => {
  assert.match(rule('.computer-folders-leds'), /align-items: flex-end/);
  assert.match(rule('.computer-folder-led'), /width: 4px/);
  const online = rule('.computer-folder-led.is-online');
  const offline = rule('.computer-folder-led.is-offline');
  assert.match(online, /height: 12px/);
  assert.match(online, /background: #22c55e/);
  assert.match(online, /border: 0;/);
  assert.match(offline, /height: 8px/);
  assert.match(offline, /box-sizing: border-box/);
  assert.match(offline, /background: color-mix\(in srgb, var\(--danger\) 22%, transparent\)/);
  assert.match(offline, /border: 1\.5px solid var\(--danger\)/);
  for (const theme of [":root[data-theme='light']", ':root:not([data-theme])']) {
    assert.match(rule(theme + ' .computer-folders-btn'), /--danger: #ae2424/);
    assert.match(rule(theme + ' .computer-folder-led.is-online'), /background: #15803d/);
  }
  const forced = css.match(/@media \(forced-colors: active\) \{[^]*?\n\}/g).find(block => block.includes('.computer-folders-count'));
  assert.match(forced, /\.computer-folder-led\.is-online \{[^}]*background: ButtonText/);
  assert.match(forced, /\.computer-folder-led\.is-offline \{[^}]*background: transparent; border-color: ButtonText/);
});

test('LEDs cap at 16, preserve minority states, and retain nodes while counts stay constant', t => {
  const { one, change } = mount(t, folders(20, 2));
  const leds = one('.computer-folders-leds');
  for (const [online, offline, green] of [[20, 2, 15], [11, 11, 8], [1, 100, 1], [100, 1, 15], [0, 22, 0], [22, 0, 16]]) {
    change(folders(online, offline));
    assert.equal(leds.children.length, 16);
    assert.equal(all(leds, '.is-online').length, green);
    assert.equal(all(leds, '.is-offline').length, 16 - green);
    assert.equal(leds.dataset.total, String(online + offline));
    const nodes = [...leds.children];
    change(folders(online, offline).reverse());
    assert.ok(nodes.every((node, index) => node === leds.children[index]));
  }
  assert.doesNotMatch(css, /\.computer-folders-btn\.has-offline::before/);
  const forced = css.match(/@media \(forced-colors: active\) \{[^]*?\n\}/g).find(block => block.includes('.computer-folders-count'));
  assert.match(forced, /\.computer-folders-count\.sr-only\s*\{[^}]*position: static !important;[^}]*clip: auto !important;/);
});

test('icon-only file views expose names and pressed state while switching layouts', t => {
  const { host, one } = mount(t, folders(1, 0), mixed);
  fire(one('.computer-album-card'));
  const buttons = all(host, '.computer-file-view-btn');
  assert.equal(buttons.length, 3);
  for (const [mode, title, boxes] of [['grid', 'Grid view', 9], ['large', 'Large grid view', 4], ['list', 'List view', 3]]) {
    const btn = buttons.find(node => node.dataset.fileView === mode);
    assert.equal(btn.getAttribute('data-file-view'), mode);
    assert.equal(btn.title, title);
    assert.equal(btn.getAttribute('aria-label'), title);
    assert.equal(btn.textContent, '');
    assert.deepEqual(btn.children.map(node => node.tagName), ['SVG']);
    assert.equal(btn.children[0].getAttribute('aria-hidden'), 'true');
    assert.equal(all(btn, 'rect').length, boxes);
    fire(btn);
    for (const node of buttons) assert.equal(node.getAttribute('aria-pressed'), String(node === btn));
    assert.equal(one(mode === 'list' ? '.computer-folder-table-scroll' : '.computer-file-grid-wrap').hidden, false);
  }
});
