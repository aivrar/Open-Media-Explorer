import { readCssSync } from './helpers/read-css.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeElement } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { resetComputerSessionPlaylistsForTests } from '../src/lib/computer-session-playlists.js';
import { addFavorite, initState, loadComputerStars, saveSettings, subscribe } from '../src/lib/state.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { folderTree, showsOf } from '../src/lib/computer-catalog.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { mountComputerFileGrid } from '../src/modes/computer-file-grid.js';
import { mountFolderBrowser, mountMusicCollection, mountShowPage } from '../src/modes/computer-browse.js';
import { mountAlbumPage } from '../src/modes/computer-albums.js';
import { mountComputerFavorites } from '../src/modes/computer-favorites.js';
import { openSettings, resetSettingsTabForTests, SETTINGS_TABS } from '../src/lib/settings.js';
import { clearCachedUpdateCheck, setCachedUpdateCheck } from '../src/lib/update-status.js';

const settle = () => new Promise(setImmediate);
const dataKey = name => name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const css = file => readFileSync(new URL('../src/styles/' + file, import.meta.url), 'utf8');

// Node's EventTarget does not bubble through the fake DOM.
function bubble(target, type, fields = {}) {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
  Object.defineProperty(event, 'target', { value: target });
  for (let node = target; node; node = node.parentElement) {
    node.dispatchEvent(event);
    if (event.cancelBubble) return event;
  }
  target.ownerDocument.dispatchEvent(event);
  return event;
}

// Keep real parent links for insertBefore, hidden ancestors and detached controls.
class Element extends FakeElement {
  scrollTop = 0;
  clientWidth = 1440;
  clientHeight = 620;
  style = {
    setProperty(key, value) { this[key] = value; },
    removeProperty(key) { delete this[key]; },
  };
  get parentNode() { return this.parentElement; }
  get isConnected() { return this.ownerDocument.body.contains(this); }
  get nextElementSibling() {
    const siblings = this.parentElement.children;
    return siblings[siblings.indexOf(this) + 1] || null;
  }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  appendChild(node) { return this.insertBefore(node, null); }
  insertBefore(node, ref) {
    node.remove();
    node.parentElement = this;
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, node);
    return node;
  }
  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  get tabIndex() {
    if (this.hasAttribute('tabindex')) return Number(this.getAttribute('tabindex'));
    return this.matches('button, input, select, a[href]') ? 0 : -1;
  }
  set tabIndex(value) { this.setAttribute('tabindex', value); }
  getClientRects() {
    const dialog = this.closest('dialog');
    return this.closest('[hidden]') || (dialog && !dialog.open) ? [] : [{}];
  }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    bubble(this, 'focusin');
  }
  click() { if (!this.disabled) bubble(this, 'click'); }
  matches(selector) {
    return selector.split(',').some(part => {
      const match = /^([\w-]*|[.#][\w-]+)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(part.trim());
      if (!match) return false;
      const [, base, attr, value] = match;
      if (base.startsWith('#') && this.id !== base.slice(1)) return false;
      if (base.startsWith('.') && !this.className?.split(/\s+/).includes(base.slice(1))
        && !this.classList.contains(base.slice(1))) return false;
      if (/^\w/.test(base) && this.tagName !== base.toUpperCase()) return false;
      if (!attr) return true;
      const actual = attr.startsWith('data-') ? this.dataset[dataKey(attr)] : this.getAttribute(attr);
      return value === undefined ? actual != null : actual === value;
    });
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  querySelectorAll(selector) {
    return this.children.flatMap(node => [
      ...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }

  // Read the actual Settings template, including its nested forms and hidden attributes.
  set innerHTML(html) {
    this.replaceChildren();
    let parent = this;
    for (const [, closing, tag, attrs, text] of html.matchAll(/<(\/?)([\w-]+)([^>]*)>|([^<]+)/g)) {
      if (text) { parent.textContent += text.trim().replaceAll('&amp;', '&'); continue; }
      if (closing) { parent = parent.parentNode; continue; }
      const child = this.ownerDocument.createElement(tag);
      for (const [, name, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        child.setAttribute(name, value);
        if (name.startsWith('data-')) child.dataset[dataKey(name)] = value;
        if (name === 'class') child.className = value;
        if (name === 'id' || name === 'value') child[name] = value;
        if (name === 'disabled' || name === 'checked') child[name] = true;
      }
      parent.append(child);
      if (!attrs.endsWith('/') && !['input', 'br', 'hr', 'img'].includes(tag)) parent = child;
    }
  }
}

async function setup(t) {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = id => doc.querySelector('#' + id);
  const win = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1440, innerHeight: 900, setTimeout, clearTimeout,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  doc.defaultView = win;
  const host = doc.createElement('main');
  host.id = 'app';
  doc.body.append(host);
  const storage = new Map();
  const stars = fakeComputerStars();
  const globals = {
    document: doc, window: win,
    fetch: (path, options) => path === '/api/v1/session' || path === '/api/v1/computer/stars'
      ? stars.fetch(path, options) : Response.json({ ok: true, data: {} }),
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
  };
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  resetControlSession();
  resetComputerSessionViewForTests();
  clearCachedUpdateCheck();
  resetSettingsTabForTests();
  t.after(async () => {
    doc.querySelector('[data-act="close"]')?.click();
    await settle();
    resetControlSession();
    resetComputerSessionViewForTests();
    clearCachedUpdateCheck();
    resetSettingsTabForTests();
    Object.assign(globalThis, previous);
  });
  await initState();
  await loadComputerStars();
  return { doc, win, host };
}

const folders = [{ id: 'movies', path: 'D:\\Movies', available: true }];
const videos = ['Drama/Series/Pilot', 'Drama/Thriller', 'Drama/Comedy'].map((title, index) => ({
  id: 'v' + index, kind: 'video', folder: 'movies', rel: title + '.mp4', title, duration: 300, ext: 'mp4',
}));
const song = {
  id: 's1', kind: 'audio', folder: 'movies', rel: 'Song.flac', title: 'Song', duration: 180,
  artist: 'Artist', album: 'Album', ext: 'flac',
};
const snapshot = {
  revision: 1, loaded: true, folders, items: [...videos, song], missingFiles: new Set(),
  status: { scanning: false, phase: 'idle' },
};

function inlineBar(host, parent) {
  const bars = host.querySelectorAll('.computer-file-sort-bar');
  assert.equal(bars.length, 1);
  const [bar] = bars;
  assert.ok(bar.matches('.is-inline'));
  assert.ok(bar.parentNode === host.querySelector(parent));
  assert.equal(bar.hidden, false);
  assert.equal(host.querySelector('.computer-file-grid-wrap').querySelector('.computer-file-sort-bar'), null);
  return bar;
}

async function computer(t, videoView) {
  const { doc, host, win } = await setup(t);
  saveSettings({
    computerFileView: 'grid', computerFolderLayout: 'compact',
    computerVideoView: videoView, computerMusicView: 'songs',
  });
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary: () => () => {},
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const destroy = renderComputer(host, { library, doc, win, onState: subscribe, loadImage: async () => {}, play() {} });
  await settle();
  const kind = name => host.querySelectorAll('.chip').find(btn => btn.textContent.startsWith(name)).click();
  const view = mode => host.querySelectorAll('.computer-file-view-btn').find(btn => btn.dataset.fileView === mode).click();
  return { host, kind, view, destroy };
}

test('Mixed video folders put Sort before layout, hide it on empty search and remove it on every view change', async t => {
  const { host, kind, view, destroy } = await computer(t, 'folders');
  try {
    kind('Videos');
    host.querySelector('.computer-album-card').click();
    const search = host.querySelector('.computer-search').querySelector('input');
    for (const mode of ['grid', 'large', 'grid', 'large']) {
      view(mode);
      const bar = inlineBar(host, '.computer-detail-header');
      assert.ok(bar.nextElementSibling.matches('.computer-folder-layout-switch'));
      assert.equal(bar.nextElementSibling.hidden, false);
      assert.equal(host.querySelector('.computer-folder-strip').hidden, false);
      search.value = 'nothing-matches-this';
      search.dispatchEvent(new Event('input'));
      assert.equal(bar.hidden, true);
      search.value = '';
      search.dispatchEvent(new Event('input'));
      assert.equal(bar.hidden, false);
      view('list');
      assert.equal(bar.parentNode, null);
      assert.equal(host.querySelector('.computer-file-sort-bar'), null);
    }
  } finally {
    destroy();
  }
});

function videoFolder(t, host, win) {
  const files = videos.map(video => ({ ...video, rel: video.rel.split('/').at(-1) }));
  const tree = folderTree(folders, files);
  const onBack = t.mock.fn();
  const screen = mountFolderBrowser(host, tree, tree.roots[0], {
    kind: 'videos', fileView: 'grid', windowOptions: { win }, onBack,
    currentId: () => null, technical: () => false, videoTitleSource: () => 'metadata',
    loadImage: async () => {}, empty: () => '', play() {}, goToFolder() {},
  });
  t.after(() => screen.destroy());
  return { screen, files, onBack };
}

test('Live folder rescans hide and restore the same inline Sort as files disappear and return', async t => {
  const { host, win } = await setup(t);
  const { screen, files } = videoFolder(t, host, win);
  const bar = inlineBar(host, '.computer-detail-header');
  for (const entries of [[], files, [], files.slice(1)]) {
    const tree = folderTree(folders, entries);
    screen.updateData(tree, '', screen.captureAnchor(), { folder: tree.roots[0], reuse: true });
    assert.equal(host.querySelectorAll('.computer-file-sort-bar').length, 1);
    assert.ok(host.querySelector('.computer-file-sort-bar') === bar);
    assert.equal(bar.hidden, entries.length === 0);
  }
});

test('Folder header Sort controls ignore double-clicks while empty space still goes back', async t => {
  const { host, win } = await setup(t);
  const { onBack } = videoFolder(t, host, win);
  const bar = inlineBar(host, '.computer-detail-header');
  for (const target of [bar, bar.querySelector('.computer-file-sort-select'), bar.querySelector('.computer-file-sort-dir')]) {
    bubble(target, 'dblclick', { button: 0 });
    assert.equal(onBack.mock.callCount(), 0);
  }
  bubble(bar.closest('.computer-album-page'), 'dblclick', { button: 0 });
  assert.equal(onBack.mock.callCount(), 1);
});

test('Videos, Audiobooks, Favorites, playlists and returning to a video folder leave no orphan Sort bars', async t => {
  const { host, kind, destroy } = await computer(t, 'videos');
  const noSort = () => assert.equal(host.querySelectorAll('.computer-file-sort-bar').length, 0);
  try {
    addFavorite(makeComputerItem(song));
    await settle();
    kind('Videos');
    const toolbarBar = inlineBar(host, '.computer-toolbar');
    kind('Audiobooks');
    assert.equal(toolbarBar.parentNode, null);
    noSort();
    kind('Favorites');
    const favoritesBar = inlineBar(host, '.computer-album-actions');
    host.querySelector('.computer-playlist-add').click();
    assert.equal(host.querySelector('.computer-playlist-pill').getAttribute('aria-pressed'), 'true');
    assert.equal(favoritesBar.parentNode, null);
    noSort();
    kind('Videos');
    const videosBar = inlineBar(host, '.computer-toolbar');
    const view = host.querySelector('select[aria-label="Video view"]');
    view.value = 'folders';
    view.dispatchEvent(new Event('change'));
    assert.equal(videosBar.parentNode, null);
    // The folder picker owns a standalone row inside its hidden file grid.
    const rows = host.querySelectorAll('.computer-file-sort-bar');
    assert.equal(rows.length, 1);
    assert.ok(rows[0].closest('.computer-file-grid-wrap').hidden);
    host.querySelector('.computer-album-card').click();
    const folderBar = inlineBar(host, '.computer-detail-header');
    host.querySelector('.computer-playlist-pill').click();
    assert.equal(folderBar.parentNode, null);
    noSort();
    kind('Videos');
    inlineBar(host, '.computer-detail-header');
  } finally {
    destroy();
    resetComputerSessionPlaylistsForTests();
  }
  noSort();
});

test('Top bar retains direct toolbar controls and replaces flat Songs and All videos sorts', async t => {
  const { host, kind, view, destroy } = await computer(t, 'videos');
  let bar;
  try {
    const top = host.querySelector('.computer-top-bar');
    const toolbar = host.querySelector('.computer-toolbar');
    assert.ok(top.children[0] === host.querySelector('.computer-kinds'));
    assert.ok(top.children[1] === toolbar);
    const folderButton = toolbar.querySelector('.computer-folders-btn');
    for (const name of ['Music', 'Videos', 'Music']) {
      kind(name);
      if (bar) assert.equal(bar.parentNode, null);
      bar = inlineBar(host, '.computer-toolbar');
      assert.ok(bar.nextElementSibling.matches('.computer-file-view-switch'));
      assert.ok(folderButton.parentNode === toolbar);
    }
    view('list');
    assert.equal(bar.parentNode, null);
    view('large');
    bar = inlineBar(host, '.computer-toolbar');
  } finally {
    destroy();
  }
  assert.equal(bar.parentNode, null);
});

test('Shows, artists, albums and Favorites own exactly one sort in their existing actions', async t => {
  const { host, win, doc } = await setup(t);
  const options = {
    windowOptions: { win }, fileView: 'large', query: '', currentId: () => null, technical: () => false,
    play() {}, onPlay() {}, onBack() {}, loadImage: async () => {}, empty: () => '',
  };
  const [show] = showsOf([{ ...videos[0], rel: 'Show/S01E01 - Pilot.mp4', season: 1, episode: 1 }]);
  const album = { key: 'album', title: 'Album', artist: 'Artist', tracks: [song] };
  const artist = { key: 'artist', title: 'Artist', songs: [song] };
  for (const mount of [
    () => mountShowPage(host, show, options),
    () => mountMusicCollection(host, artist, [album], { ...options, type: 'artist' }),
  ]) {
    const screen = mount();
    const bar = inlineBar(host, '.computer-detail-header');
    assert.equal(bar.nextElementSibling.textContent, 'Play all');
    screen.destroy();
    assert.equal(bar.parentNode, null);
  }
  const tracks = mountAlbumPage(host, album, { ...options, mountFileGrid: mountComputerFileGrid });
  const albumBar = inlineBar(host, '.computer-album-actions');
  assert.equal(albumBar.nextElementSibling.textContent, 'Play');
  tracks.destroy();
  assert.equal(albumBar.parentNode, null);
  const favorites = mountComputerFavorites(host, { ...options, selectionBar: doc.createElement('div') });
  const item = makeComputerItem(song);
  favorites.update([item], snapshot, '', true, null, [item.id]);
  const favoriteBar = inlineBar(host, '.computer-album-actions');
  assert.equal(host.querySelector('.computer-sort').getAttribute('aria-label'), 'Filter favorites by list');
  favorites.destroy();
  assert.equal(favoriteBar.parentNode, null);
});

test('Standalone grids keep their sort row and inline visibility follows both setHidden and file count', async t => {
  const { doc, host, win } = await setup(t);
  const options = {
    label: 'Songs', sortColumns: [{ name: 'Title', key: entry => entry.title }], onSort() {},
    windowOptions: { win }, loadImage: async () => {},
  };
  const standalone = mountComputerFileGrid(host, options);
  const row = standalone.container.querySelector('.computer-file-sort-bar');
  assert.ok(row && !row.matches('.is-inline'));
  standalone.destroy();
  const header = doc.createElement('div');
  host.append(header);
  const grid = mountComputerFileGrid(host, { ...options, sortHost: header, sortBefore: row });
  const bar = header.querySelector('.computer-file-sort-bar');
  assert.equal(bar.hidden, true);
  grid.update([song]);
  assert.equal(bar.hidden, false);
  grid.setHidden(true);
  assert.equal(bar.hidden, true);
  grid.setHidden(false);
  assert.equal(bar.hidden, false);
  grid.update([{ heading: 'Disc 1' }], null, 0, null, [{ key: 'sub', title: 'Subfolder' }]);
  assert.equal(grid.container.hidden, false);
  assert.equal(bar.hidden, true);
  grid.destroy();
  assert.equal(header.children.length, 0);
});

test('Computer chrome wraps as a unit, with compact root spacing and inline sort controls', () => {
  const styles = readCssSync('src/styles/computer.css');
  assert.match(styles, /\.computer-top-bar\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*gap: 6px 10px;/);
  assert.match(styles, /\.computer-top-bar > \.computer-toolbar\s*\{[^}]*flex: 1 1 620px;[^}]*min-width: 0;/);
  assert.match(styles, /@media \(width < 1380px\)\s*\{\s*\.computer-top-bar > \.computer-toolbar\s*\{ flex-basis: 100%;/);
  assert.match(styles, /\.computer-root\s*\{[^}]*gap: 8px;[^}]*padding: 8px 16px 10px;/);
  assert.match(styles, /\.computer-file-sort-bar\.is-inline\s*\{[^}]*gap: 4px;[^}]*padding: 0;/);
});

const groups = {
  Appearance: ['Appearance'],
  Playback: ['Playback', 'Processor use'],
  Content: ['Content', 'Sources'],
  Tools: ['MPV video engine (optional add-on)', 'Recording tools', 'Capture & storage', 'Local server'],
  Storage: ['Data', 'Storage'],
  About: ['About'],
};
const tab = id => document.getElementById('settings-tab-btn-' + id);
const close = () => document.querySelector('[data-act="close"]').click();
function active(id) {
  for (const { id: key } of SETTINGS_TABS) {
    const button = tab(key);
    assert.equal(button.getAttribute('aria-selected'), String(id === key));
    assert.equal(button.getAttribute('tabindex'), id === key ? '0' : '-1');
    assert.equal(document.getElementById('settings-panel-' + key).hidden, id !== key);
  }
}

test('Settings opens on Appearance with six named, linked tab panels covering all twelve cards', async t => {
  const { doc } = await setup(t);
  openSettings();
  const list = doc.querySelector('[role="tablist"]');
  assert.equal(list.getAttribute('aria-label'), 'Settings sections');
  assert.ok(list.nextElementSibling.matches('.modal-body'));
  const buttons = list.querySelectorAll('[role="tab"]');
  assert.deepEqual(buttons.map(btn => btn.textContent), Object.keys(groups));
  assert.deepEqual(SETTINGS_TABS.map(tab => tab.label), Object.keys(groups));
  const body = doc.querySelector('.modal-body');
  assert.equal(body.querySelectorAll('[role="tabpanel"]').length, 6);
  assert.equal(body.querySelectorAll('section').length, 12);
  for (const btn of buttons) {
    const panel = doc.getElementById(btn.getAttribute('aria-controls'));
    assert.equal(panel.getAttribute('aria-labelledby'), btn.id);
    assert.equal(panel.getAttribute('tabindex'), '0');
    assert.equal(panel.dataset.settingsPanel, btn.dataset.settingsTab);
    assert.deepEqual(panel.querySelectorAll('h3').map(h => h.textContent), groups[btn.textContent]);
  }
  active('appearance');
});

test('Clicking and deep-linking preserve the Content form and remember the last regular tab', async t => {
  const { doc } = await setup(t);
  openSettings({ tab: 'content' });
  active('content');
  doc.querySelector('[data-act="computer-lock-set"]').click();
  const input = doc.querySelector('[data-role="lock-next"]');
  input.value = 'draft';
  const body = doc.querySelector('.modal-body');
  body.scrollTop = 240;
  tab('tools').click();
  active('tools');
  assert.equal(body.scrollTop, 0);
  assert.ok(input.closest('[hidden]'));
  openSettings({ tab: 'content' });
  active('content');
  assert.ok(input === doc.querySelector('[data-role="lock-next"]'));
  assert.equal(input.closest('[hidden]'), null);
  assert.equal(input.value, 'draft');
  tab('storage').click();
  assert.equal(doc.querySelector('[data-act="clear-cache"]').closest('[hidden]'), null);
  close();
  openSettings();
  active('storage');
  close();
  openSettings({ tab: 'tools' });
  active('tools');
  openSettings({ tab: 'unknown' });
  active('appearance');
});

test('Processor help closes Playback and reveals Processor use in the main About view', async t => {
  const { doc, host } = await setup(t);
  const about = doc.createElement('button');
  about.className = 'mode-btn';
  about.dataset.mode = 'about';
  const section = doc.createElement('section');
  section.id = 'about-processor-use';
  about.addEventListener('click', () => host.append(section));
  host.append(about);
  openSettings({ tab: 'playback' });
  doc.querySelector('[data-act="processor-about"]').click();
  assert.equal(doc.querySelector('[data-settings-modal]'), null);
  assert.ok(doc.activeElement === section);
});

// Simulate native Tab movement only when the modal did not wrap focus itself.
function pressTab(doc, shiftKey = false) {
  const event = bubble(doc.activeElement, 'keydown', { key: 'Tab', shiftKey });
  if (!event.defaultPrevented) {
    const order = doc.body.querySelectorAll('button, input, select, a[href], [tabindex]')
      .filter(node => node.tabIndex >= 0 && !node.disabled && node.getClientRects().length);
    order[order.indexOf(doc.activeElement) + (shiftKey ? -1 : 1)].focus();
  }
  return doc.activeElement;
}

test('Tab and Shift+Tab traverse the active panel and wrap without visiting hidden panels', async t => {
  const { doc } = await setup(t);
  openSettings({ tab: 'appearance' });
  const panel = doc.getElementById('settings-panel-appearance');
  const closeButton = doc.querySelector('[data-act="close"]');
  assert.ok(pressTab(doc) === panel);
  assert.ok(pressTab(doc) === doc.getElementById('settings-theme'));
  assert.ok(pressTab(doc, true) === panel);
  assert.ok(pressTab(doc, true) === tab('appearance'));
  assert.ok(pressTab(doc, true) === closeButton);
  const last = pressTab(doc, true);
  assert.ok(panel.contains(last) && last !== panel);
  assert.ok(pressTab(doc) === closeButton);

  // With no available form controls the panel itself must be the trap boundary.
  for (const control of panel.querySelectorAll('button, input, select')) control.disabled = true;
  assert.ok(pressTab(doc, true) === panel);
  assert.ok(pressTab(doc) === closeButton);
});

test('Arrow and boundary keys stay with inputs and selects outside the Settings tablist', async t => {
  const { doc } = await setup(t);
  openSettings({ tab: 'appearance' });
  for (const id of ['settings-theme', 'settings-hide-move-buttons']) {
    const control = doc.getElementById(id);
    control.focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      const event = bubble(control, 'keydown', { key });
      assert.equal(event.defaultPrevented, false);
      assert.ok(doc.activeElement === control);
      active('appearance');
    }
  }
});

test('Roving focus wraps on arrows, jumps on Home and End, and Escape returns focus', async t => {
  const { doc, host } = await setup(t);
  const trigger = doc.createElement('button');
  host.append(trigger);
  trigger.focus();
  openSettings();
  assert.equal(host.inert, true);
  tab('appearance').focus();
  for (const [key, id] of [
    ['ArrowLeft', 'about'], ['ArrowRight', 'appearance'], ['ArrowRight', 'playback'],
    ['End', 'about'], ['Home', 'appearance'],
  ]) {
    const event = bubble(doc.activeElement, 'keydown', { key });
    assert.equal(event.defaultPrevented, true);
    active(id);
    assert.ok(doc.activeElement === tab(id));
  }
  doc.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(doc.querySelector('[data-settings-modal]'), null);
  assert.equal(host.inert, false);
  assert.ok(doc.activeElement === trigger);
});

function deferRequest(path) {
  const pending = Promise.withResolvers();
  const original = globalThis.fetch;
  let started = false;
  globalThis.fetch = (url, options) => {
    if (url !== path) return original(url, options);
    started = true;
    return pending.promise;
  };
  return async data => {
    assert.ok(started, path + ' should already be pending');
    pending.resolve(Response.json({ ok: true, data }));
    await settle();
  };
}

test('Export skips a hidden Storage panel after loading playlists and can be retried', async t => {
  const { doc } = await setup(t);
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const finish = deferRequest('/api/v1/playlists');
  openSettings({ tab: 'storage' });
  const dialog = doc.querySelector('.pack-dialog');
  const packName = dialog.querySelector('input[name="packName"]');
  dialog.querySelector('form').elements = { packName };
  dialog.showModal = t.mock.fn(() => { dialog.open = true; });
  dialog.close = () => { dialog.open = false; };
  const button = doc.querySelector('[data-pack-export]');
  const status = doc.getElementById('pack-settings-status');
  button.click();
  await settle();
  assert.equal(button.disabled, true);
  assert.equal(status.dataset.state, 'busy');
  tab('playback').click();
  await finish({ playlists: [] });
  active('playback');
  assert.equal(dialog.showModal.mock.callCount(), 0);
  assert.equal(status.dataset.state, undefined);
  assert.equal(button.disabled, false);
  assert.equal(doc.querySelector('[data-pack-import]').disabled, false);
  tab('storage').click();
  button.click();
  await settle();
  assert.equal(dialog.showModal.mock.callCount(), 1);
  assert.ok(doc.activeElement === packName);
});

const release = { update_available: true, can_self_update: true, current_version: '1.0', latest_version: '1.1' };

test('Update jumps reveal and focus the available action without replacing the preferred tab', async t => {
  const { doc } = await setup(t);
  setCachedUpdateCheck(release);
  openSettings({ tab: 'tools' });
  await settle();
  for (const alreadyOpen of [true, false]) {
    if (!alreadyOpen) close();
    openSettings({ focusUpdates: true, tab: 'storage' });
    active('about');
    assert.equal(doc.querySelector('[data-settings-updates]').closest('[hidden]'), null);
    if (!alreadyOpen) {
      assert.equal(doc.activeElement.dataset.act, 'check-updates');
      await settle();
    }
    assert.equal(doc.activeElement.id, 'setting-update-install');
    assert.equal(doc.activeElement.closest('[hidden]'), null);
    close();
    openSettings();
    active('tools');
  }
});

for (const scenario of [
  'ordinary About', 'badge', 'badge with ready update', 'switch tabs', 'focus away', 'click away',
  'focus View release and return', 'pointerdown on View release', 'pointerdown on Check',
]) {
  test('Deferred update focus follows only an uninterrupted badge jump - ' + scenario, async t => {
    const { doc } = await setup(t);
    const finish = deferRequest('/api/v1/updates/status');
    const ready = scenario === 'badge with ready update';
    setCachedUpdateCheck(release);
    openSettings(scenario === 'ordinary About' ? { tab: 'about' } : { focusUpdates: true });
    await settle();
    const check = doc.querySelector('[data-act="check-updates"]');
    const install = doc.getElementById('setting-update-install');
    if (scenario === 'ordinary About') check.focus();
    assert.ok(doc.activeElement === check);
    assert.equal(install.hidden, true);
    if (scenario === 'switch tabs') {
      openSettings({ tab: 'playback' });
    } else if (scenario === 'focus away') {
      doc.getElementById('setting-check-updates-startup').focus();
      check.focus(); // Returning manually must not re-arm the badge jump.
    } else if (scenario === 'click away') {
      doc.getElementById('settings-panel-about').querySelector('h3').click();
    } else if (scenario === 'focus View release and return') {
      const link = doc.querySelector('[data-update-link]');
      assert.equal(link.hidden, false);
      link.focus();
      assert.ok(doc.activeElement === link);
      check.focus();
      assert.ok(doc.activeElement === check);
    } else if (scenario === 'pointerdown on View release') {
      bubble(doc.querySelector('[data-update-link]'), 'pointerdown');
    } else if (scenario === 'pointerdown on Check') {
      bubble(check, 'pointerdown');
    }
    await finish(ready ? { phase: 'ready', version: '1.1' } : { phase: 'idle' });
    assert.equal(install.hidden, false);
    assert.equal(install.textContent, ready ? 'Restart & install v1.1' : 'Update to v1.1');
    if (scenario === 'switch tabs') {
      active('playback');
      assert.ok(doc.activeElement === tab('playback'));
    } else {
      active('about');
      const follow = scenario === 'badge' || ready || scenario === 'pointerdown on Check';
      assert.ok(doc.activeElement === (follow ? install : check));
    }
  });
}

test('About update dot tracks cache changes only while the modal is mounted', async t => {
  await setup(t);
  openSettings();
  const dot = tab('about').querySelector('[data-settings-update-dot]');
  assert.equal(dot.hidden, true);
  setCachedUpdateCheck(release);
  assert.equal(dot.hidden, false);
  clearCachedUpdateCheck();
  assert.equal(dot.hidden, true);
  close();
  setCachedUpdateCheck(release);
  assert.equal(dot.hidden, true);
  openSettings();
  assert.equal(tab('about').querySelector('[data-settings-update-dot]').hidden, false);
});
