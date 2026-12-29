import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { getSourceLabel, loadAdapter } from '../src/lib/sources.js';
import { validateItem } from '../src/lib/item-model.js';
import { libraryExportSelection, syncFavoritesActions } from '../src/modes/library/personal-controls.js';
import { closeEqQuickMenu, openEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import { loadComputerEqPins, loadEqState, removeCustomEqPreset, saveEqState, setCustomEqPreset } from '../src/lib/eq-store.js';
import { FakeElement, closestTagOrClass } from './helpers/fake-dom.js';
import {
  assignFavoriteToGroup, createFavoriteGroup, deleteFavoriteGroup, FAVORITE_GROUPS_EVENT, favoriteGroupOf,
  getFavoriteGroups, UNCATEGORIZED,
} from '../src/lib/favorite-groups.js';
import {
  addFavorite, emit, getState, isFavorite, normalizeFavoriteItem, normalizeSettings, persistFavoriteMetadata,
  removeFavorite, subscribe,
} from '../src/lib/state.js';
import { captureProfileStorage, restoreProfileStorageValues } from '../src/lib/profile-transfer.js';
import { renameFavorite } from '../src/lib/favorite-rename.js';
import { favoriteName } from '../src/lib/favorite-names.js';
import { resolveMediaAction } from '../src/lib/media-capabilities.js';
import { saveStationPicture } from '../src/lib/station-image-files.js';
import { clearPersistenceFailure } from '../src/lib/persistence-notice.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { applyStationImageList, prepareStationPictureKey } from '../src/lib/station-images.js';
import { loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { closeDetail, openDetail } from '../src/modes/library/detail.js';
import { buildShell } from '../src/modes/library/shell.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { view, renderedIds } from '../src/modes/library/state.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { onMoveFavorite, renderResults } from '../src/modes/library/render.js';
import { setCategoryConfirm, syncFavoriteCategories } from '../src/modes/library/favorite-categories.js';
import { closeCategoryMenu, menuPosition, openCategoryMenuElement, toggleCategoryMenu } from '../src/modes/library/card-category.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const KEY = 'worldmedia.favgroups.v1';
// __contentHidden keeps these cards from asking the artwork relay for logos.
const card = (id, title = id, type = 'radio') => ({ id, title, type, source: 'radio-browser', __contentHidden: true });

class Node extends FakeElement {
  closest = closestTagOrClass;
  constructor(id = '', tag = 'div') {
    super(id, tag);
    this.parentNode = null;
    this.html = '';
  }
  get childNodes() { return this.children; }
  get isConnected() {
    let node = this;
    while (node) { if (node.root) return true; node = node.parentNode; }
    return false;
  }
  get innerHTML() { return this.html; }
  set innerHTML(value) {
    this.html = value;
    if (value === '') for (const child of [...this.children]) this.removeChild(child);
  }
  setAttribute(name, value) {
    super.setAttribute(name, value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(value);
  }
  appendChild(child) {
    if (child.tagName === 'FRAGMENT') {
      for (const node of [...child.children]) this.appendChild(node);
      return child;
    }
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.children.splice(this.children.indexOf(ref), 0, child);
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    const active = globalThis.document?.activeElement;
    for (let node = active; node; node = node.parentNode) {
      if (node === child) { globalThis.document.activeElement = null; break; }
    }
    return child;
  }
  remove() { this.parentNode?.removeChild(this); }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  replaceChildren(...children) {
    for (const child of [...this.children]) this.removeChild(child);
    this.append(...children);
  }
  contains(other) {
    for (let node = other; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  focus() { globalThis.document.activeElement = this; }
  showModal() { this.setAttribute('open', ''); }
  close() { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); }
  select() {}
  scrollIntoView() {}
  querySelector(selector) {
    if (selector === 'img') return this.children.find((node) => node.tagName === 'IMG') ?? null;
    return selector === '.empty-state' ? this.children.find((node) => node.className === 'empty-state') ?? null : null;
  }
  querySelectorAll(selector) {
    if (selector === '.card') return this.children.filter((node) => node.className?.startsWith?.('card'));
    return [];
  }
}

const all = (node) => [node, ...(node.children || []).flatMap(all)];
const key = (name) => Object.assign(new Event('keydown', { cancelable: true }), { key: name });
const click = (node) => node.dispatchEvent(new Event('click'));
const chips = () => ui.categoryChips.children;
const chipText = () => chips().map((node) => node.children.map((part) => part.textContent).join(' '));
const pressedChip = () => chips().find((node) => node.getAttribute('aria-pressed') === 'true')?.getAttribute('data-category');
const chipFor = (name) => chips().find((node) => node.children[0].textContent === name);
const shownIds = () => ui.resultsHost.children.filter((node) => node.dataset.id).map((node) => node.dataset.id);
const cardNode = (id) => ui.resultsHost.children.find((node) => node.dataset.id === id);

/** A Library shell on a fake page, showing Favorites, with the same
 *  subscriptions as index.js. */
function withLibrary(favorites, fn, { stored, settings = {} } = {}) {
  const state = getState();
  const previous = {
    favorites: state.favorites, settings: state.settings, storage: globalThis.localStorage,
    document: globalThis.document, observer: globalThis.IntersectionObserver, fetch: globalThis.fetch,
    source: view.activeSource, filters: view.personalFilters.favorites, playlistFilters: view.personalFilters.playlists,
    query: view.query, items: view.items, start: view.renderStart, signature: view.renderSignature,
    observerRef: view.infiniteObserver, ui: { ...ui },
  };
  const values = new Map();
  if (stored !== undefined) values.set(KEY, stored);
  const storage = {
    writes: 0,
    getItem: (name) => values.get(name) ?? null,
    setItem(name, value) { if (name === KEY) storage.writes += 1; values.set(name, String(value)); },
    removeItem(name) { if (name === KEY) storage.writes += 1; values.delete(name); },
  };
  const body = new Node('', 'body');
  body.root = true;
  const page = new EventTarget();
  globalThis.document = Object.assign(page, {
    body,
    getElementById: id => all(body).find(node => node.id === id),
    activeElement: null,
    documentElement: new Node('', 'html'),
    createElement: (tag) => new Node('', tag),
    createDocumentFragment: () => new Node('', 'fragment'),
    createTextNode: (text) => Object.assign(new Node('', '#text'), { textContent: text }),
  });
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  globalThis.fetch = () => { assert.fail('Favorites categories must not fetch'); };
  globalThis.localStorage = storage;
  state.favorites = favorites.map((item) => ({ ...item }));
  state.settings = normalizeSettings(settings);
  view.personalFilters.favorites = { query: '', type: '', category: '' };
  view.personalFilters.playlists = { query: '', type: '' };
  view.activeSource = 'all';
  view.query = '';
  view.items = [card('catalog', 'Catalog item')];
  renderedIds.clear();
  const offs = [
    subscribe('removed-favorites-change', syncFavoritesActions),
    subscribe('favorites-change', () => { syncFavoriteCategories(); if (view.activeSource === 'favorites') renderResults(); }),
    subscribe(FAVORITE_GROUPS_EVENT, () => { syncFavoriteCategories(); if (view.activeSource === 'favorites') renderResults(); }),
  ];
  try {
    buildShell();
    ui.root.root = true;
    selectSource('favorites');
    return fn({ state, storage, values, body, page });
  } finally {
    closeCategoryMenu({ restoreFocus: false });
    setCategoryConfirm(null);
    offs.forEach((off) => off());
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    renderedIds.clear();
    Object.assign(ui, previous.ui);
    state.favorites = previous.favorites;
    state.settings = previous.settings;
    globalThis.localStorage = previous.storage;
    globalThis.document = previous.document;
    globalThis.IntersectionObserver = previous.observer;
    globalThis.fetch = previous.fetch;
    view.activeSource = previous.source;
    view.personalFilters.favorites = previous.filters;
    view.personalFilters.playlists = previous.playlistFilters;
    view.query = previous.query;
    view.items = previous.items;
    view.renderStart = previous.start;
    view.renderSignature = previous.signature;
    view.infiniteObserver = previous.observerRef;
    clearPersistenceFailure('favorite-groups');
    clearPersistenceFailure('favorites');
  }
}

const four = () => [card('a', 'Alpha'), card('b', 'Beta', 'tv'), card('c', 'Charlie'), card('d', 'Delta')];

/** Rock holds a and c, Talk holds b; d is in none. */
function rockAndTalk() {
  const rock = createFavoriteGroup('Rock').group;
  const talk = createFavoriteGroup('Talk').group;
  assignFavoriteToGroup('a', rock.id);
  assignFavoriteToGroup('c', rock.id);
  assignFavoriteToGroup('b', talk.id);
  return { rock, talk };
}

test('Export sends the current Favorites view in M3U8 with one click', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  const favorites = [
    { ...card('news', 'Evening News', 'tv'), __contentHidden: false, stream_url: 'https://tv.example.org/news' },
    { ...card('radio', 'News Radio'), __contentHidden: false, stream_url: 'https://radio.example.org/news' },
  ];
  const requests = [];
  const message = withLibrary(favorites, () => {
    const status = ui.favoritesMessage;
    assert.ok(ui.personalControls.children.includes(status));
    assert.equal(status.getAttribute('role'), 'status');
    const format = all(ui.favoritesActions).find((node) => node.getAttribute('aria-label') === 'Export format');
    assert.equal(ui.favoritesExport.disabled, false);
    assert.equal(format.value, 'm3u8');
    globalThis.fetch = async (path, options) => {
      requests.push([path, options]);
      const data = path === '/api/v1/session' ? { token: 'export-test' } : { name: 'Favorites.m3u8', skipped: 0 };
      return new Response(JSON.stringify({ ok: true, data }), { headers: { 'Content-Type': 'application/json' } });
    };
    click(ui.personalType.children.find((node) => node.getAttribute('data-type') === 'tv'));
    click(ui.favoritesExport);
    ui.searchInput.value = 'no matching result';
    ui.searchInput.dispatchEvent(new Event('input'));
    assert.equal(ui.favoritesExport.disabled, true);
    selectSource('all');
    assert.equal(ui.personalControls.style.display, 'none');
    return status;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(requests.map(([path]) => path), ['/api/v1/session', '/api/v1/playlists/export']);
  const body = JSON.parse(requests[1][1].body);
  assert.deepEqual([body.format, body.type, body.stations.map(({ name }) => name)], ['m3u8', 'TV', ['Evening News']]);
  assert.equal(message.textContent, 'Saved Favorites.m3u8 in Downloads.');
});

test('manual streams use the generic source and scoped artwork paths', async () => {
  assert.equal(getSourceLabel('manual'), 'Custom URL');
  assert.deepEqual(await loadAdapter('manual'), {});
  const item = withLibrary([], ({ body, state }) => {
    const { input, submit } = openStream(body);
    input('https://station.example/Local_Radio.mp3');
    submit();
    return state.favorites[0];
  });
  const requests = [];
  const result = await saveStationPicture(item, new Blob(['test fixture']), {
    request(path, { body }) {
      requests.push([path, body]);
      return { files: [] };
    },
    reload: () => {},
  });
  assert.equal(result.ok, true);
  assert.equal(requests.length, 2);
  for (const [path, body] of requests) {
    assert.equal(path, '/api/v1/station-images/save');
    assert.equal(body.station_id, item.id);
    assert.equal(body.station, 'Local Radio');
  }
});

function openStream(body) {
  const button = ui.favoritesActions.children.find(node => node.textContent === '+ Add URL');
  click(button);
  const dialog = body.children.find(node => node.tagName === 'DIALOG');
  const nodes = all(dialog);
  const [url, name] = nodes.filter(node => node.tagName === 'INPUT');
  const [type, category] = nodes.filter(node => node.tagName === 'SELECT');
  const form = nodes.find(node => node.tagName === 'FORM');
  const input = value => { url.value = value; url.dispatchEvent(new Event('input')); };
  const submit = () => form.dispatchEvent(new Event('submit', { cancelable: true }));
  return { dialog, button, url, name, type, category, input, submit };
}

test('Add URL validates in a modal, follows input until a type is chosen and restores focus', () => {
  withLibrary([], ({ body, page, state }) => {
    assert.equal(ui.favoritesActions.style.display, '');
    const { dialog, button, url, type, category, input, submit } = openStream(body);
    assert.equal(dialog.getAttribute('role'), 'dialog');
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    assert.equal(page.activeElement, url);
    assert.equal(type.value, 'tv');
    assert.equal(category.value, UNCATEGORIZED);
    dialog.dispatchEvent(Object.assign(key('Tab'), { shiftKey: true }));
    assert.equal(page.activeElement.textContent, 'Add to Favorites');
    dialog.dispatchEvent(key('Tab'));
    assert.equal(page.activeElement, url);
    for (const invalid of ['', '   ', 'javascript:alert(1)', 'file:///song', 'data:text/html,hi', 'ftp://host/live',
      'http:bad', 'https:///site', 'https://user:pass@site/', 'https://@site/', 'https://site:0/',
      '\thttps://site/', 'https://si\nte/', 'https://site/a b', 'https://site/%ZZ']) {
      input(invalid);
      submit();
      assert.equal(url.getAttribute('aria-invalid'), 'true');
      assert.match(all(dialog).find(node => node.getAttribute('role') === 'alert').textContent, /https/);
      assert.ok(dialog.hasAttribute('open'));
      assert.equal(state.favorites.length, 0);
    }
    for (const [ext, expected] of [['mp3', 'radio'], ['ts', 'tv'], ['aac', 'radio'], ['m3u8', 'tv'],
      ['mpd', 'tv'], ['webm', 'video'], ['mp4', 'video'], ['flac', 'audio'], ['opus', 'audio']]) {
      input('https://example.org/Live.' + ext + '?q=1');
      assert.equal(type.value, expected);
    }
    type.value = 'audio';
    type.dispatchEvent(new Event('change'));
    input('https://example.org/');
    assert.equal(type.value, 'audio');
    submit();
    assert.equal(page.activeElement, button);
    assert.equal(dialog.isConnected, false);
    const [item] = state.favorites;
    assert.deepEqual([item.title, item.delivery, item.type, item.stream_kind], ['example.org', 'on-demand', 'audio', 'audio']);
    selectSource('playlists');
    assert.equal(ui.favoritesActions.style.display, 'none');
  });
});

test('Add URL saves in the selected group, renders immediately and keeps messages outside the action row', () => {
  withLibrary(four(), ({ body, state }) => {
    const { rock } = rockAndTalk();
    click(chipFor('Rock'));
    click(ui.personalType.children.find(node => node.getAttribute('data-type') === 'radio'));
    const first = openStream(body);
    assert.equal(first.type.value, 'radio');
    assert.equal(first.category.value, rock.id);
    assert.deepEqual(first.category.children.map(node => node.textContent), ['Uncategorized', 'Rock', 'Talk']);
    const address = 'https://station.example/Late%20Night.m3u8?token=123';
    first.input('  ' + address + '  ');
    first.submit();
    const [item] = state.favorites;
    assert.deepEqual(validateItem(item), []);
    assert.match(item.id, /^manual:[a-f0-9]+$/);
    assert.deepEqual([item.source, item.title, item.type, item.stream_url, item.stream_kind, item.delivery],
      ['manual', 'Late Night', 'radio', address, 'hls', 'live']);
    assert.equal(favoriteGroupOf(item.id), rock.id);
    assert.ok(shownIds().includes(item.id));
    assert.equal(libraryExportSelection().stations.find(station => station.url === address).group, 'Rock');
    assert.equal(ui.favoritesMessage.textContent, 'Added to Favorites.');
    assert.equal(ui.favoritesMessage.parentNode, ui.personalControls);
    assert.equal(ui.favoritesActions.contains(ui.favoritesMessage), false);
    const second = openStream(body);
    second.input('HTTPS://STATION.EXAMPLE.:443/Other/../Late%20Night.m3u8?token=123#player');
    second.name.value = 'Different name';
    second.submit();
    assert.equal(state.favorites.length, 5);
    assert.match(ui.favoritesMessage.textContent, /already/);
  });
});

test('Add URL checks other sources too and keeps the TV filter default', () => {
  withLibrary([{ ...card('playlist:1', 'Imported', 'tv'), stream_url: 'https://tv.example/live' }], ({ body, state }) => {
    click(ui.personalType.children.find(node => node.getAttribute('data-type') === 'tv'));
    const duplicate = openStream(body);
    duplicate.input('https://TV.example:443/live#watch');
    duplicate.submit();
    assert.equal(state.favorites.length, 1);
    assert.match(ui.favoritesMessage.textContent, /already/);
    const other = openStream(body);
    other.input('http://tv.example/news');
    other.name.value = '  Evening News  ';
    other.submit();
    const [item] = state.favorites;
    assert.deepEqual([item.title, item.type, item.stream_kind, item.delivery], ['Evening News', 'tv', 'video', 'live']);
  });
});

test('Add URL keeps its canonical media, category and custom name after profile restore', () => {
  withLibrary([], ({ body, state, storage, values }) => {
    const { rock } = rockAndTalk();
    click(chipFor('Rock'));
    const { category, input, submit } = openStream(body);
    assert.equal(category.value, rock.id);
    deleteFavoriteGroup(rock.id);
    assert.equal(category.value, UNCATEGORIZED);
    const ambient = createFavoriteGroup('Ambient').group;
    assert.ok(category.children.some(node => node.textContent === 'Ambient'));
    category.value = ambient.id;
    const url = 'https://media.example:8443/a%2Fb.m3u8?z=%2F&a=one+two&a=other';
    input(url);
    submit();
    const [item] = state.favorites;
    assert.equal(item.stream_url, url);
    assert.equal(resolveMediaAction(item), 'record-video');
    assert.equal(favoriteGroupOf(item.id), ambient.id);
    assert.equal(renameFavorite(item.id, 'Ambient Live').ok, true);
    const backup = captureProfileStorage(storage);
    removeFavorite(item.id);
    assert.equal(isFavorite(item.id), false);
    assert.equal(addFavorite(item), true);
    assert.equal(isFavorite(item.id), true);
    values.clear();
    assert.equal(restoreProfileStorageValues(backup, storage), true);
    const [saved] = JSON.parse(storage.getItem('worldmedia.favorites.v1'));
    assert.deepEqual(normalizeFavoriteItem(saved, { restart: true }), item);
    assert.equal(favoriteName(item.id), 'Ambient Live');
    assert.equal(favoriteGroupOf(item.id), ambient.id);
  });
});

/* ============ The chip row ============ */

test('named categories move by keyboard, button and group drag without moving fixed chips or changing selection', () => {
  withLibrary(four(), () => {
    const [rock, talk] = ['Rock', 'Talk', 'Jazz'].map(name => createFavoriteGroup(name).group.id);
    const labels = () => chips().map(node => node.children[0].textContent);
    assert.equal(chips()[0].hasAttribute('draggable'), false);
    assert.equal(chips().at(-1).hasAttribute('draggable'), false);
    assert.equal(ui.categoryMoveLeft.hidden, true);
    click(chipFor('Rock'));
    assert.equal(ui.categoryMoveLeft.disabled, true);
    click(ui.categoryMoveRight);
    assert.deepEqual(labels(), ['All categories', 'Talk', 'Rock', 'Jazz', 'Uncategorized']);
    assert.equal(document.activeElement, ui.categoryMoveRight);
    click(ui.categoryMoveRight);
    assert.equal(document.activeElement, chipFor('Rock'));
    assert.equal(ui.categoryMoveRight.disabled, true);
    const move = Object.assign(key('ArrowLeft'), { altKey: true });
    chipFor('Rock').dispatchEvent(move);
    assert.ok(move.defaultPrevented);
    assert.equal(document.activeElement, chipFor('Rock'));
    assert.equal(pressedChip(), rock);
    const data = new Map();
    const dataTransfer = {
      get types() { return [...data.keys()]; },
      setData: (type, id) => data.set(type, id), getData: type => data.get(type),
    };
    const drag = (target, type) => {
      const event = Object.assign(new Event(type, { cancelable: true }), { dataTransfer, clientX: 90 });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const target = chipFor('Jazz');
    target.getBoundingClientRect = () => ({ left: 0, width: 100 });
    data.set('text/plain', talk);
    assert.equal(drag(target, 'dragover'), false);
    assert.equal(drag(target, 'drop'), false);
    drag(chipFor('Talk'), 'dragstart');
    assert.equal(data.get('application/x-worldmedia-favorite-group'), talk);
    assert.equal(drag(target, 'dragover'), true);
    assert.ok(target.classList.contains('is-drop-after'));
    assert.equal(drag(target, 'drop'), true);
    assert.deepEqual(labels(), ['All categories', 'Rock', 'Jazz', 'Talk', 'Uncategorized']);
    assert.equal(document.activeElement, chipFor('Talk'));
    assert.equal(pressedChip(), rock);
  });
});

test('reordering filtered category chips leaves the hidden folders in their slots', () => {
  withLibrary(four(), () => {
    rockAndTalk();
    createFavoriteGroup('Jazz', { assign: 'd' });
    click(ui.personalType.children.find(node => node.getAttribute('data-type') === 'radio'));
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Jazz 1']);
    click(chipFor('Rock'));
    click(ui.categoryMoveRight);
    assert.deepEqual(chipText(), ['All categories', 'Jazz 1', 'Rock 2']);
    assert.deepEqual(getFavoriteGroups().map(group => group.name), ['Jazz', 'Talk', 'Rock']);
    assert.equal(document.activeElement, chipFor('Rock'));
    assert.deepEqual(shownIds(), ['a', 'c']);
  });
});

test('the category row shows in Favorites only, under the type and sort buttons', () => {
  withLibrary(four(), () => {
    const controls = ui.personalControls.children;
    assert.ok(controls.indexOf(ui.favoriteCategories) > controls.indexOf(ui.favoritesSort));
    assert.equal(ui.favoriteCategories.style.display, '');
    assert.equal(ui.categoryChips.getAttribute('role'), 'group');
    // No categories yet: only "All categories", pressed, and no Uncategorized.
    assert.deepEqual(chips().map((node) => [node.tagName, node.getAttribute('type'), node.textContent || node.children[0].textContent]),
      [['BUTTON', 'button', 'All categories']]);
    assert.equal(pressedChip(), '');
    assert.equal(ui.categoryNew.textContent, '+ New category');
    assert.equal(ui.categoryRename.hidden, true);
    assert.equal(ui.categoryDelete.hidden, true);
    view.items = [card('x')];
    selectSource('playlists');
    assert.equal(ui.favoriteCategories.style.display, 'none');
    selectSource('favorites');
    assert.equal(ui.favoriteCategories.style.display, '');
  });
});

test('"+ New category" asks for a name inline, with plain messages, Enter to add and Escape to cancel', () => {
  withLibrary(four(), ({ storage }) => {
    click(ui.categoryNew);
    assert.equal(ui.categoryForm.hidden, false);
    assert.equal(ui.categoryNew.getAttribute('aria-expanded'), 'true');
    assert.equal(globalThis.document.activeElement, ui.categoryInput);
    // Enter submits the form.
    ui.categoryInput.value = '   ';
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(ui.categoryFormMessage.textContent, 'Type a name for the category.');
    assert.equal(ui.categoryInput.getAttribute('aria-invalid'), 'true');
    ui.categoryInput.value = ' Rock  ';
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(ui.categoryForm.hidden, true);
    assert.equal(globalThis.document.activeElement, ui.categoryNew);
    assert.match(ui.categoryStatus.textContent, /Category "Rock" added/);
    assert.equal(storage.writes, 1);
    assert.deepEqual(chipText(), ['All categories', 'Rock 0', 'Uncategorized 4']);
    // The new category is not chosen by itself; the view still shows everything.
    assert.equal(pressedChip(), '');
    assert.deepEqual(shownIds(), ['a', 'b', 'c', 'd']);
    // A name in use (any case) is refused with a message; Escape cancels.
    click(ui.categoryNew);
    ui.categoryInput.value = 'ROCK';
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(ui.categoryFormMessage.textContent, 'There is already a category called "Rock".');
    ui.categoryInput.dispatchEvent(key('Escape'));
    assert.equal(ui.categoryForm.hidden, true);
    assert.equal(ui.categoryFormMessage.textContent, '');
    assert.equal(globalThis.document.activeElement, ui.categoryNew);
    assert.equal(storage.writes, 1);
  });
});

test('a chip filters the view and combines with the type buttons, the search box and both sorts', () => {
  withLibrary(four(), ({ state }) => {
    const { rock } = rockAndTalk();
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Talk 1', 'Uncategorized 1']);
    assert.equal(chipFor('Rock').getAttribute('aria-label'), 'Rock, 2 favorites');
    assert.equal(chipFor('Rock').getAttribute('title'), 'Rock (2 favorites)');
    click(chipFor('Rock'));
    assert.equal(view.personalFilters.favorites.category, rock.id);
    assert.equal(pressedChip(), rock.id);
    assert.match(chipFor('Rock').className, /\bis-active\b/);
    assert.doesNotMatch(chipFor('Talk').className, /\bis-active\b/);
    assert.deepEqual(shownIds(), ['a', 'c']);
    const chooseType = (type) => click(ui.personalType.children.find((node) => node.getAttribute('data-type') === type));
    // Switching to TV while a radio-only category (Rock) is selected hides TV-empty
    // categories and falls back to All categories so TV favorites appear.
    chooseType('tv');
    assert.equal(pressedChip(), '');
    assert.deepEqual(chipText(), ['All categories', 'Talk 1']);
    assert.deepEqual(shownIds(), ['b']);
    chooseType('video');
    assert.deepEqual(chipText(), ['All categories', 'Talk 1']);
    assert.deepEqual(shownIds(), ['b']);
    chooseType('tv');
    // Video only: no video favorites, so only All categories shows.
    assert.deepEqual(chipText(), ['All categories']);
    assert.deepEqual(shownIds(), []);
    chooseType('video');
    // Back to All types: every category returns with full counts.
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Talk 1', 'Uncategorized 1']);
    chooseType('radio');
    // Radio only: TV-only Talk is hidden; Rock and Uncategorized remain with radio counts.
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Uncategorized 1']);
    click(chipFor('Rock'));
    assert.deepEqual(shownIds(), ['a', 'c']);
    view.personalFilters.favorites.query = 'char';
    renderResults();
    assert.deepEqual(shownIds(), ['c']);
    view.personalFilters.favorites.query = 'nope';
    renderResults();
    assert.deepEqual(shownIds(), []);
    assert.match(ui.resultsHost.children[0].getAttribute('data-message'), /No radio favorites in this category match/);
    view.personalFilters.favorites.query = '';
    // A-Z keeps the category.
    state.favorites = [state.favorites[2], state.favorites[3], state.favorites[0], state.favorites[1]];
    renderResults();
    assert.deepEqual(shownIds(), ['c', 'a']);
    state.settings = normalizeSettings({ favoritesSort: 'name' });
    renderResults();
    assert.deepEqual(shownIds(), ['a', 'c']);
    chooseType('');
    click(chipFor('Uncategorized'));
    assert.equal(pressedChip(), UNCATEGORIZED);
    assert.deepEqual(shownIds(), ['d']);
    click(chipFor('All categories'));
    assert.deepEqual(shownIds(), ['a', 'b', 'c', 'd']);
  });
});

test('rename stays on the reordered category and closes when selection changes', () => {
  withLibrary(four(), () => {
    rockAndTalk();
    click(chipFor('Rock'));
    click(ui.categoryRename);
    ui.categoryInput.value = 'Draft';
    click(ui.categoryMoveRight);
    assert.equal(ui.categoryForm.hidden, false);
    assert.equal(ui.categoryInput.value, 'Draft');
    click(chipFor('Talk'));
    assert.equal(ui.categoryForm.hidden, true);
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.ok(chipFor('Rock'));
  });
});

test('locking removes local items from counts and filtered category visibility', () => {
  withLibrary([...four(), { ...card('computer:local', 'Local', 'audio'), source: 'computer' }], ({ state }) => {
    const group = createFavoriteGroup('Local').group;
    assignFavoriteToGroup('computer:local', group.id);
    assert.ok(chipText().includes('Local 1'));
    state.settings.computerMediaLock = { v: 1, salt: '1'.repeat(32), hash: '2'.repeat(64) };
    syncFavoriteCategories();
    assert.ok(chipText().includes('Local 0'));
    view.personalFilters.favorites.type = ['audio'];
    syncFavoriteCategories();
    assert.ok(!chipText().some(label => label.startsWith('Local ')));
  });
});

test('category chips show only categories matching the active media type with type-specific counts', () => {
  withLibrary(four(), () => {
    const { rock } = rockAndTalk();
    // Put TV favorite 'b' into Rock too so Rock holds both radio and TV items.
    assignFavoriteToGroup('b', rock.id);
    const chooseType = (type) => click(ui.personalType.children.find((node) => node.getAttribute('data-type') === type));
    assert.deepEqual(chipText(), ['All categories', 'Rock 3', 'Talk 0', 'Uncategorized 1']);
    chooseType('radio');
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Uncategorized 1']);
    chooseType('');
    chooseType('tv');
    assert.deepEqual(chipText(), ['All categories', 'Rock 1']);
    click(chipFor('Rock'));
    assert.deepEqual(shownIds(), ['b']);
    assert.ok(ui.categoryMoveLeft.hidden && ui.categoryMoveRight.hidden);
    chooseType('');
    assert.deepEqual(chipText(), ['All categories', 'Rock 3', 'Talk 0', 'Uncategorized 1']);
    assert.equal(pressedChip(), rock.id);
  });
});

test('in "My order" the move buttons work inside a category, trading places with the nearest shown favorite', () => {
  withLibrary(four(), ({ state }) => {
    rockAndTalk();
    click(chipFor('Rock'));
    const nodes = ui.resultsHost.children.slice();
    assert.equal(onMoveFavorite('c', 'up', cardNode('c').__orderControls.__buttons.up), true);
    assert.deepEqual(state.favorites.map((item) => item.id), ['c', 'b', 'a', 'd']);
    assert.deepEqual(shownIds(), ['c', 'a']);
    // Same card nodes, moved rather than rebuilt.
    assert.deepEqual(new Set(ui.resultsHost.children), new Set(nodes));
    assert.equal(cardNode('c').__orderControls.__buttons.up.getAttribute('aria-disabled'), 'true');
    assert.equal(cardNode('a').__orderControls.__buttons.down.getAttribute('aria-disabled'), 'true');
  });
});

test('the chosen chip offers Rename and Delete; deleting asks first and keeps the favorites', () => {
  withLibrary(four(), ({ state }) => {
    const { rock } = rockAndTalk();
    click(chipFor('Rock'));
    assert.equal(ui.categoryRename.hidden, false);
    assert.equal(ui.categoryRename.getAttribute('aria-label'), 'Rename the category Rock');
    assert.equal(ui.categoryDelete.getAttribute('aria-label'), 'Delete the category Rock');
    click(ui.categoryRename);
    assert.equal(ui.categoryForm.hidden, false);
    assert.equal(ui.categoryInput.value, 'Rock');
    assert.equal(ui.categorySubmit.textContent, 'Save');
    ui.categoryInput.value = 'talk';
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.match(ui.categoryFormMessage.textContent, /already a category called "Talk"/);
    ui.categoryInput.value = 'Classic   rock';
    ui.categoryForm.dispatchEvent(new Event('submit', { cancelable: true }));
    assert.equal(ui.categoryForm.hidden, true);
    assert.equal(globalThis.document.activeElement, ui.categoryRename);
    assert.deepEqual(chipText(), ['All categories', 'Classic rock 2', 'Talk 1', 'Uncategorized 1']);
    assert.equal(pressedChip(), rock.id);
    assert.deepEqual(shownIds(), ['a', 'c']);
    // Delete: a "no" changes nothing.
    const asked = [];
    setCategoryConfirm((text) => { asked.push(text); return false; });
    click(ui.categoryDelete);
    assert.deepEqual(asked, ['Delete the category "Classic rock"? Its 2 favorites stay in Favorites, without a category.']);
    assert.equal(getFavoriteGroups().length, 2);
    setCategoryConfirm(() => true);
    click(ui.categoryDelete);
    assert.deepEqual(getFavoriteGroups().map((group) => group.name), ['Talk']);
    assert.equal(view.personalFilters.favorites.category, '');
    assert.equal(pressedChip(), '');
    assert.equal(globalThis.document.activeElement, chips()[0]);
    assert.match(ui.categoryStatus.textContent, /deleted\. Its favorites were kept/);
    assert.deepEqual(state.favorites.map((item) => item.id), ['a', 'b', 'c', 'd']);
    assert.deepEqual(shownIds(), ['a', 'b', 'c', 'd']);
    assert.deepEqual(chipText(), ['All categories', 'Talk 1', 'Uncategorized 3']);
  });
});

test('the delete question agrees with the number of favorites in the category', () => {
  withLibrary(four(), () => {
    rockAndTalk();
    createFavoriteGroup('Empty');
    const asked = [];
    setCategoryConfirm((text) => { asked.push(text); return false; });
    for (const name of ['Talk', 'Rock', 'Empty']) {
      click(chipFor(name));
      click(ui.categoryDelete);
    }
    assert.deepEqual(asked, [
      'Delete the category "Talk"? Its 1 favorite stays in Favorites, without a category.',
      'Delete the category "Rock"? Its 2 favorites stay in Favorites, without a category.',
      'Delete the category "Empty"? Your favorites are not changed.',
    ]);
    assert.equal(getFavoriteGroups().length, 3);
  });
});

test('a chosen category deleted anywhere falls back to All categories; Uncategorized goes with the last category', () => {
  withLibrary(four(), () => {
    const { rock, talk } = rockAndTalk();
    click(chipFor('Talk'));
    assert.deepEqual(shownIds(), ['b']);
    deleteFavoriteGroup(talk.id);
    assert.equal(pressedChip(), '');
    assert.deepEqual(shownIds(), ['a', 'b', 'c', 'd']);
    click(chipFor('Uncategorized'));
    assert.deepEqual(shownIds(), ['b', 'd']);
    deleteFavoriteGroup(rock.id);
    assert.deepEqual(chipText(), ['All categories']);
    assert.equal(pressedChip(), '');
    assert.deepEqual(shownIds(), ['a', 'b', 'c', 'd']);
  });
});

test('the chosen category is kept for the session, across leaving and coming back to Favorites', () => {
  withLibrary(four(), () => {
    const { rock } = rockAndTalk();
    click(chipFor('Rock'));
    view.items = [card('x')];
    selectSource('playlists');
    selectSource('favorites');
    assert.equal(pressedChip(), rock.id);
    assert.deepEqual(shownIds(), ['a', 'c']);
    // A Library built again (another visit) shows the same choice.
    buildShell();
    ui.root.root = true;
    selectSource('favorites');
    assert.equal(pressedChip(), rock.id);
  });
});

test('counts follow added and removed favorites', () => {
  withLibrary(four(), () => {
    const { rock } = rockAndTalk();
    removeFavorite('a');
    assert.deepEqual(chipText(), ['All categories', 'Rock 1', 'Talk 1', 'Uncategorized 1']);
    assert.equal(favoriteGroupOf('a'), '');
    assert.ok(rock.id);
  });
});

test('50 categories with long names: every chip is there, named in full on hover, and New category is off', () => {
  const groups = Array.from({ length: 50 }, (_, index) => ({ id: `g${index}`, name: `${'Long category name '.repeat(2).slice(0, 36)} ${index}` }));
  withLibrary(four(), () => {
    syncFavoriteCategories();
    assert.equal(chips().length, 52);
    const chip = chips()[50];
    assert.equal(chip.children[0].textContent, groups[49].name);
    assert.equal(chip.getAttribute('title'), `${groups[49].name} (0 favorites)`);
    assert.equal(chip.children[0].className, 'category-chip-name');
    assert.equal(ui.categoryNew.disabled, true);
    assert.match(ui.categoryNew.title, /50 categories/);
  }, { stored: JSON.stringify({ version: 1, groups, assign: {} }) });
});

test('category names are text, never markup', () => {
  withLibrary(four(), () => {
    const result = createFavoriteGroup('<img src=x onerror=alert(1)>');
    assert.equal(result.ok, true);
    const chip = chipFor('<img src=x onerror=alert(1)>');
    assert.equal(chip.children[0].textContent, '<img src=x onerror=alert(1)>');
    assert.ok(all(ui.favoriteCategories).every((node) => !node.html));
  });
});

/* ============ The card button and its menu ============ */

test('each Favorites card gets a category button before its move buttons and star, named after its category', () => {
  withLibrary([card('a', 'Radio Paradise'), card('b', 'Beta')], () => {
    const paradise = cardNode('a');
    const button = paradise.__categoryButton;
    assert.ok(button);
    assert.equal(button.tagName, 'BUTTON');
    assert.equal(button.getAttribute('type'), 'button');
    assert.equal(button.getAttribute('aria-haspopup'), 'menu');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-label'), 'Category for Radio Paradise: none');
    assert.equal(paradise.classList.contains('has-category-control'), true);
    // Not inside the card's own open button; before the move buttons and the star.
    assert.equal(button.parentNode, paradise);
    assert.deepEqual(paradise.children.map((node) => node.className.split(' ')[0]),
      ['card-open', 'card-category', 'card-order', 'card-star']);
    const rock = createFavoriteGroup('Rock').group;
    assignFavoriteToGroup('a', rock.id);
    assert.equal(cardNode('a').__categoryButton, button);
    assert.equal(button.getAttribute('aria-label'), 'Category for Radio Paradise: Rock');
    assert.equal(button.title, 'Category: Rock');
    assert.equal(button.classList.contains('is-set'), true);
    // A rename shows at once.
    assert.equal(cardNode('b').__categoryButton.getAttribute('aria-label'), 'Category for Beta: none');
  });
});

test('the category button is only in Favorites: a reused card loses it elsewhere and gets one back', () => {
  withLibrary([card('a', 'Alpha'), card('b', 'Beta')], ({ state }) => {
    const nodes = ui.resultsHost.children.slice();
    view.activeSource = 'all';
    view.items = [card('a', 'Alpha'), card('b', 'Beta')];
    renderResults();
    assert.deepEqual(ui.resultsHost.children, nodes);
    assert.ok(nodes.every((node) => !node.__categoryButton && !node.classList.contains('has-category-control')));
    assert.ok(nodes.every((node) => !node.children.some((child) => child.className === 'card-category')));
    view.activeSource = 'playlists';
    renderResults();
    assert.ok(ui.resultsHost.children.every((node) => !node.__categoryButton));
    view.activeSource = 'favorites';
    renderResults();
    for (const sort of ['name', 'manual', 'name', 'manual']) {
      state.settings = normalizeSettings({ favoritesSort: sort });
      renderResults();
      assert.ok(ui.resultsHost.children.every((node) => node.__categoryButton), sort);
    }
    // One button per card, not one per visit.
    assert.ok(ui.resultsHost.children.every((node) => node.children.filter((child) => child.className.startsWith('card-category')).length === 1));
    // In A-Z (no move buttons) it sits just before the star.
    state.settings = normalizeSettings({ favoritesSort: 'name' });
    renderResults();
    assert.deepEqual(cardNode('a').children.map((node) => node.className.split(' ')[0]), ['card-open', 'card-category', 'card-star']);
  });
});

test('a redrawn card gets a fresh button with the new name, and focus stays on it', () => {
  withLibrary([card('a', 'Alpha'), card('b', 'Beta')], ({ state }) => {
    const old = cardNode('b').__categoryButton;
    old.focus();
    persistFavoriteMetadata({ ...state.favorites[1], title: 'Bravo' });
    renderResults();
    const fresh = cardNode('b').__categoryButton;
    assert.notEqual(fresh, old);
    assert.equal(fresh.getAttribute('aria-label'), 'Category for Bravo: none');
    assert.equal(globalThis.document.activeElement, fresh);
  });
});

test('the menu lists each category (current one marked), None and New category, and opens on the page, not in the card', () => {
  withLibrary(four(), ({ body }) => {
    const { rock } = rockAndTalk();
    const button = cardNode('a').__categoryButton;
    const event = new Event('click');
    let stopped = false;
    event.stopPropagation = () => { stopped = true; };
    button.dispatchEvent(event);
    assert.equal(stopped, true);
    // The card's own click (open and play) did not happen.
    assert.notEqual(view.currentId, 'a');
    const menu = openCategoryMenuElement();
    assert.equal(menu.parentNode, body);
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.equal(menu.getAttribute('aria-label'), 'Category for Alpha');
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    const entries = menu.children.filter((node) => node.getAttribute('role') !== null);
    assert.deepEqual(entries.map((node) => [node.getAttribute('role'), node.textContent || node.children[0]?.textContent || '', node.getAttribute('aria-checked')]), [
      ['menuitemcheckbox', 'Rock', 'true'], ['menuitemcheckbox', 'Talk', 'false'], ['menuitemradio', 'None', 'false'],
      ['separator', '', null], ['menuitem', 'New category\u2026', null], ['status', '', null],
    ]);
    // Focus starts on the current category.
    assert.equal(globalThis.document.activeElement, entries[0]);
    assert.ok(rock.id);
  });
});

test('the menu works from the keyboard: arrows, Home, End, Escape back to the button', () => {
  withLibrary(four(), () => {
    rockAndTalk();
    const button = cardNode('d').__categoryButton;
    button.dispatchEvent(key('ArrowDown'));
    const menu = openCategoryMenuElement();
    const items = menu.children.filter((node) => ['menuitem', 'menuitemcheckbox', 'menuitemradio'].includes(node.getAttribute('role')));
    const focused = () => items.indexOf(globalThis.document.activeElement);
    assert.equal(focused(), 0);
    menu.dispatchEvent(key('ArrowDown'));
    assert.equal(focused(), 1);
    menu.dispatchEvent(key('ArrowUp'));
    menu.dispatchEvent(key('ArrowUp'));
    assert.equal(focused(), 3); // Wraps to the last entry.
    menu.dispatchEvent(key('Home'));
    assert.equal(focused(), 0);
    menu.dispatchEvent(key('End'));
    assert.equal(focused(), 3);
    menu.dispatchEvent(key('Escape'));
    assert.equal(openCategoryMenuElement(), null);
    assert.equal(menu.parentNode, null);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(globalThis.document.activeElement, button);
    // ArrowUp opens on the last entry; a click on the button again closes it.
    button.dispatchEvent(key('ArrowUp'));
    assert.equal(globalThis.document.activeElement.textContent || globalThis.document.activeElement.children[0].textContent, 'New category\u2026');
    click(button);
    assert.equal(openCategoryMenuElement(), null);
  });
});

test('a click outside closes the menu; a click inside does not', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    click(cardNode('a').__categoryButton);
    const menu = openCategoryMenuElement();
    const inside = new Event('pointerdown');
    Object.defineProperty(inside, 'target', { value: menu.children[1] });
    page.dispatchEvent(inside);
    assert.equal(openCategoryMenuElement(), menu);
    const outside = new Event('pointerdown');
    Object.defineProperty(outside, 'target', { value: ui.resultsHost });
    page.dispatchEvent(outside);
    assert.equal(openCategoryMenuElement(), null);
  });
});

test('choosing a category or None assigns it with one save', () => {
  withLibrary(four(), ({ storage }) => {
    const { talk } = rockAndTalk();
    const writes = storage.writes;
    const button = cardNode('d').__categoryButton;
    click(button);
    const talkItem = openCategoryMenuElement().children[1];
    click(talkItem);
    assert.equal(favoriteGroupOf('d'), talk.id);
    assert.equal(storage.writes, writes + 1);
    assert.equal(openCategoryMenuElement(), null);
    assert.equal(globalThis.document.activeElement, button);
    assert.equal(button.getAttribute('aria-label'), 'Category for Delta: Talk');
    click(button);
    const none = openCategoryMenuElement().children[2];
    assert.equal(none.children[0].textContent, 'None');
    click(none);
    assert.equal(favoriteGroupOf('d'), '');
    assert.equal(storage.writes, writes + 2);
  });
});

test('with a category chosen, a card put elsewhere leaves at once and the other cards are not redrawn', () => {
  withLibrary([...four(), card('e', 'Echo')], () => {
    const { rock, talk } = rockAndTalk();
    assignFavoriteToGroup('e', rock.id);
    click(chipFor('Rock'));
    assert.deepEqual(shownIds(), ['a', 'c', 'e']);
    const kept = { a: cardNode('a'), e: cardNode('e') };
    const thumbs = { a: kept.a.__thumb, e: kept.e.__thumb };
    click(cardNode('c').__categoryButton);
    // Toggling Talk adds c to Talk while keeping it in Rock (multi-list).
    click(openCategoryMenuElement().children[1]);
    assert.deepEqual(shownIds(), ['a', 'c', 'e']);
    // Unchecking Rock removes c from Rock at once without redrawing the other cards.
    click(cardNode('c').__categoryButton);
    click(openCategoryMenuElement().children[0]);
    assert.equal(favoriteGroupOf('c'), talk.id);
    assert.deepEqual(shownIds(), ['a', 'e']);
    // The same card nodes and artwork: nothing reloads.
    assert.equal(cardNode('a'), kept.a);
    assert.equal(cardNode('e'), kept.e);
    assert.equal(cardNode('a').__thumb, thumbs.a);
    assert.equal(cardNode('e').__thumb, thumbs.e);
    // Focus moves to the card now in its place.
    assert.equal(globalThis.document.activeElement, kept.e.__categoryButton);
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Talk 2', 'Uncategorized 1']);
  });
});

test('"New category..." in the menu makes a category and puts the favorite in it in one step', () => {
  withLibrary(four(), ({ storage }) => {
    rockAndTalk();
    const writes = storage.writes;
    const button = cardNode('d').__categoryButton;
    click(button);
    const menu = openCategoryMenuElement();
    const newItem = menu.children.find((node) => node.getAttribute('role') === 'menuitem');
    click(newItem);
    const form = menu.children.find((node) => node.tagName === 'FORM');
    const input = form.children[0];
    assert.equal(globalThis.document.activeElement, input);
    input.value = 'rock';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    const message = menu.children.find((node) => node.className === 'category-menu-message');
    assert.equal(message.textContent, 'There is already a category called "Rock".');
    assert.equal(message.hidden, false);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(storage.writes, writes);
    // Escape in the name box goes back to the list, not out of the menu.
    input.dispatchEvent(key('Escape'));
    assert.equal(openCategoryMenuElement(), menu);
    assert.equal(menu.children.some((node) => node.tagName === 'FORM'), false);
    assert.equal(globalThis.document.activeElement, newItem);
    click(newItem);
    const again = menu.children.find((node) => node.tagName === 'FORM');
    again.children[0].value = ' Jazz ';
    again.dispatchEvent(new Event('submit', { cancelable: true }));
    const jazz = getFavoriteGroups().find((group) => group.name === 'Jazz');
    assert.ok(jazz);
    assert.equal(favoriteGroupOf('d'), jazz.id);
    assert.equal(storage.writes, writes + 1);
    assert.equal(openCategoryMenuElement(), null);
    assert.equal(button.getAttribute('aria-label'), 'Category for Delta: Jazz');
    assert.deepEqual(chipText(), ['All categories', 'Rock 2', 'Talk 1', 'Jazz 1', 'Uncategorized 0']);
  });
});

/** Counts the page and window listeners the menu adds and has not removed. */
function trackListeners(page) {
  const live = new Set();
  const keyOf = (target, type, listener, options) => [target, type, listener, Boolean(options === true || options?.capture)];
  const find = (parts) => [...live].find((entry) => entry.every((part, index) => part === parts[index]));
  const wrap = (target, originalAdd, originalRemove) => {
    target.addEventListener = function add(type, listener, options) {
      if (!find(keyOf(target, type, listener, options))) live.add(keyOf(target, type, listener, options));
      return originalAdd?.call(this, type, listener, options);
    };
    target.removeEventListener = function remove(type, listener, options) {
      const entry = find(keyOf(target, type, listener, options));
      if (entry) live.delete(entry);
      return originalRemove?.call(this, type, listener, options);
    };
  };
  const pageAdd = page.addEventListener;
  const pageRemove = page.removeEventListener;
  wrap(page, pageAdd, pageRemove);
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'addEventListener');
  const windowAdd = globalThis.addEventListener;
  const windowRemove = globalThis.removeEventListener;
  wrap(globalThis, windowAdd, windowRemove);
  return {
    count: () => live.size,
    fire(type, event) {
      [...live].filter((entry) => entry[0] === globalThis && entry[1] === type).forEach((entry) => entry[2](event));
    },
    restore() {
      if (hadWindow) {
        globalThis.addEventListener = windowAdd;
        globalThis.removeEventListener = windowRemove;
      } else {
        delete globalThis.addEventListener;
        delete globalThis.removeEventListener;
      }
    },
  };
}

/** setTimeout and clearTimeout replaced so a test runs the timers itself. */
function manualTimers() {
  const saved = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
  const timers = new Map();
  let next = 1;
  globalThis.setTimeout = (fn) => { const id = next++; timers.set(id, fn); return id; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  return {
    pending: () => timers.size,
    run() { const due = [...timers.values()]; timers.clear(); due.forEach((fn) => fn()); },
    restore() { globalThis.setTimeout = saved.set; globalThis.clearTimeout = saved.clear; },
  };
}

const focusOut = (relatedTarget) => {
  const event = new Event('focusout');
  Object.defineProperty(event, 'relatedTarget', { value: relatedTarget });
  return event;
};

test('Tab and Shift+Tab close the menu and let the browser move focus on from its button', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    const listeners = trackListeners(page);
    try {
      const button = cardNode('d').__categoryButton;
      for (const shift of [false, true]) {
        click(button);
        const menu = openCategoryMenuElement();
        assert.ok(listeners.count() > 0);
        menu.children[1].focus();
        const tab = Object.assign(key('Tab'), { shiftKey: shift });
        menu.dispatchEvent(tab);
        // Not prevented: the browser's own Tab moves on from the button.
        assert.equal(tab.defaultPrevented, false);
        assert.equal(globalThis.document.activeElement, button);
        assert.equal(openCategoryMenuElement(), null);
        assert.equal(menu.parentNode, null);
        assert.equal(button.getAttribute('aria-expanded'), 'false');
        assert.equal(listeners.count(), 0);
      }
    } finally {
      listeners.restore();
    }
  });
});

test('Tab from the new-category form closes the menu too', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    const listeners = trackListeners(page);
    try {
      const button = cardNode('d').__categoryButton;
      click(button);
      const menu = openCategoryMenuElement();
      click(menu.children.find((node) => node.getAttribute('role') === 'menuitem'));
      const input = menu.children.find((node) => node.tagName === 'FORM').children[0];
      assert.equal(globalThis.document.activeElement, input);
      const tab = Object.assign(key('Tab'), { shiftKey: true });
      // The name box leaves Tab alone; it reaches the menu.
      input.dispatchEvent(tab);
      assert.equal(tab.defaultPrevented, false);
      assert.equal(openCategoryMenuElement(), menu);
      menu.dispatchEvent(tab);
      assert.equal(tab.defaultPrevented, false);
      assert.equal(openCategoryMenuElement(), null);
      assert.equal(globalThis.document.activeElement, button);
      assert.equal(listeners.count(), 0);
    } finally {
      listeners.restore();
    }
  });
});

test('focus never stays outside an open menu: leaving it closes it, moving inside it does not', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    const timers = manualTimers();
    const listeners = trackListeners(page);
    try {
      const button = cardNode('d').__categoryButton;
      click(button);
      let menu = openCategoryMenuElement();
      // A menu with tabindex -1: a click on its blank parts keeps focus in it.
      assert.equal(menu.getAttribute('tabindex'), '-1');
      menu.dispatchEvent(focusOut(menu.children[1]));
      menu.dispatchEvent(focusOut(menu));
      assert.equal(openCategoryMenuElement(), menu);
      // To something outside: closed at once, focus left where it went.
      cardNode('a').__categoryButton.focus();
      menu.dispatchEvent(focusOut(cardNode('a').__categoryButton));
      assert.equal(openCategoryMenuElement(), null);
      assert.equal(globalThis.document.activeElement, cardNode('a').__categoryButton);
      assert.equal(listeners.count(), 0);

      // To nowhere: checked once focus settles.
      page.hasFocus = () => true;
      click(button);
      menu = openCategoryMenuElement();
      menu.children[0].focus();
      menu.dispatchEvent(focusOut(null));
      assert.equal(openCategoryMenuElement(), menu);
      timers.run();
      assert.equal(openCategoryMenuElement(), menu); // Focus was still inside.
      globalThis.document.activeElement = null;
      page.hasFocus = () => false;
      menu.dispatchEvent(focusOut(null));
      timers.run();
      assert.equal(openCategoryMenuElement(), menu); // Another app took focus.
      page.hasFocus = () => true;
      menu.dispatchEvent(focusOut(null));
      timers.run();
      assert.equal(openCategoryMenuElement(), null);
      assert.equal(listeners.count(), 0);

      // A pending check is dropped when the menu closes another way.
      click(button);
      menu = openCategoryMenuElement();
      menu.dispatchEvent(focusOut(null));
      assert.equal(timers.pending(), 1);
      menu.dispatchEvent(key('Escape'));
      assert.equal(timers.pending(), 0);
    } finally {
      listeners.restore();
      timers.restore();
      delete globalThis.document.hasFocus;
    }
  });
});

test('closing the new-category form moves focus to "New category..." before the form goes', () => {
  withLibrary(four(), () => {
    rockAndTalk();
    click(cardNode('d').__categoryButton);
    const menu = openCategoryMenuElement();
    const newItem = menu.children.find((node) => node.getAttribute('role') === 'menuitem');
    click(newItem);
    const form = menu.children.find((node) => node.tagName === 'FORM');
    let focusAtRemove = null;
    const remove = form.remove.bind(form);
    form.remove = () => { focusAtRemove = globalThis.document.activeElement; remove(); };
    form.children[0].dispatchEvent(key('Escape'));
    assert.equal(focusAtRemove, newItem);
    assert.equal(globalThis.document.activeElement, newItem);
    assert.equal(openCategoryMenuElement(), menu);
  });
});

test('every way the menu closes removes its page and window listeners', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    const listeners = trackListeners(page);
    try {
      const button = cardNode('d').__categoryButton;
      const viewportEvent = (type) => {
        const event = new Event(type);
        Object.defineProperty(event, 'target', { value: ui.resultsHost });
        return event;
      };
      const paths = {
        escape: (menu) => menu.dispatchEvent(key('Escape')),
        tab: (menu) => menu.dispatchEvent(key('Tab')),
        'button again': () => click(button),
        'click outside': () => page.dispatchEvent(viewportEvent('pointerdown')),
        scroll: () => page.dispatchEvent(viewportEvent('scroll')),
        resize: () => listeners.fire('resize', viewportEvent('resize')),
        'focus out': (menu) => menu.dispatchEvent(focusOut(ui.resultsHost)),
        choose: (menu) => click(menu.children[1]),
        'new category': (menu) => {
          click(menu.children.find((node) => node.getAttribute('role') === 'menuitem'));
          const form = menu.children.find((node) => node.tagName === 'FORM');
          form.children[0].value = 'Jazz';
          form.dispatchEvent(new Event('submit', { cancelable: true }));
        },
        'leaving the Library': () => closeCategoryMenu({ restoreFocus: false }),
      };
      for (const [name, close] of Object.entries(paths)) {
        click(button);
        const menu = openCategoryMenuElement();
        assert.ok(menu, name);
        assert.equal(listeners.count(), 3, name);
        close(menu);
        assert.equal(openCategoryMenuElement(), null, name);
        assert.equal(listeners.count(), 0, name);
      }
    } finally {
      listeners.restore();
    }
  });
});

test('clicking the toggle button while the menu is open closes it even when focusout fires before click', () => {
  withLibrary(four(), ({ page }) => {
    rockAndTalk();
    const item = getState().favorites[0];
    const listsBtn = globalThis.document.createElement('button');
    listsBtn.setAttribute('aria-expanded', 'false');
    globalThis.document.body.appendChild(listsBtn);
    listsBtn.addEventListener('click', (event) => {
      event.stopPropagation?.();
      toggleCategoryMenu(listsBtn, null, item);
    });

    // First click opens the menu.
    click(listsBtn);
    const menu = openCategoryMenuElement();
    assert.ok(menu);
    assert.equal(listsBtn.getAttribute('aria-expanded'), 'true');

    // Second click in a real browser fires pointerdown -> focusout(button) -> pointerup -> click.
    const down = new Event('pointerdown');
    Object.defineProperty(down, 'target', { value: listsBtn });
    page.dispatchEvent(down);
    menu.dispatchEvent(focusOut(listsBtn));
    assert.equal(openCategoryMenuElement(), menu, 'menu waits for the click toggle instead of closing early');
    const up = new Event('pointerup');
    Object.defineProperty(up, 'target', { value: listsBtn });
    page.dispatchEvent(up);
    click(listsBtn);
    assert.equal(openCategoryMenuElement(), null, 'second click closes the menu cleanly');
    assert.equal(listsBtn.getAttribute('aria-expanded'), 'false');

    // Re-open, press pointerdown on the toggle button, then drag off before pointerup: menu still closes.
    click(listsBtn);
    assert.ok(openCategoryMenuElement());
    page.dispatchEvent(down);
    openCategoryMenuElement().dispatchEvent(focusOut(listsBtn));
    const upElsewhere = new Event('pointerup');
    Object.defineProperty(upElsewhere, 'target', { value: ui.resultsHost });
    page.dispatchEvent(upElsewhere);
    assert.equal(openCategoryMenuElement(), null);
  });
});

test('the menu stays inside the window: below the button, above it near the bottom, never past an edge', () => {
  const viewport = { width: 1024, height: 640 };
  const menu = { width: 200, height: 160 };
  assert.deepEqual(menuPosition({ left: 500, right: 522, top: 100, bottom: 122 }, menu, viewport), { left: 322, top: 126 });
  // Near the bottom: above the button.
  assert.deepEqual(menuPosition({ left: 500, right: 522, top: 560, bottom: 582 }, menu, viewport), { left: 322, top: 396 });
  // Near the left edge: kept 8px in.
  assert.deepEqual(menuPosition({ left: 20, right: 42, top: 100, bottom: 122 }, menu, viewport), { left: 8, top: 126 });
  // Wider than the room on the right.
  assert.deepEqual(menuPosition({ left: 1000, right: 1030, top: 100, bottom: 122 }, menu, viewport), { left: 816, top: 126 });
  // No room above or below: as high as fits.
  assert.deepEqual(menuPosition({ left: 500, right: 522, top: 100, bottom: 122 }, { width: 200, height: 600 }, viewport), { left: 322, top: 32 });
});

test('the category styles: a wrapping chip row that scrolls, names cut with ellipsis, the card button and a fixed menu', async () => {
  const css = await read('src/styles/library.css');
  const rule = (selector) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[^}]*\\}`))?.[0] || '';
  assert.match(rule('.category-chips'), /flex-wrap: wrap;/);
  assert.match(rule('.category-chips'), /max-height: 116px; overflow-y: auto;/);
  assert.match(rule('.category-chip'), /max-width: 16em;/);
  assert.match(rule('.category-chip-name'), /text-overflow: ellipsis; white-space: nowrap;/);
  assert.match(rule('.favorite-categories'), /flex-basis: 100%;/);
  assert.match(rule('.card-category'), /right: 40px;/);
  assert.match(css, /\.card\.has-order-controls \.card-category \{ right: 96px; \}/);
  assert.match(css, /\.card\.has-category-control\.has-order-controls \.card-body \{ padding-right: 126px; \}/);
  assert.match(rule('.category-menu'), /position: fixed;/);
  assert.match(rule('.category-menu'), /max-height: min\(360px, calc\(100vh - 16px\)\);/);
  assert.match(css, /\.category-tool\[hidden\], \.category-form\[hidden\] \{ display: none; \}/);
  // Earlier rules the move buttons rely on are unchanged.
  assert.match(css, /\.library-root\.is-personal-view \.card\.has-order-controls \.card-body \{ padding-right: 100px; \}/);
});

test('compact cards with technical details on: the source badge gets the room there is, on one line; facts and a license wrap to the next line, and catalog cards keep their columns', async () => {
  const css = await read('src/styles/library.css');
  const on = ':root[data-tech-details="on"] .library-root.is-personal-view ';
  const rule = (selector) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[^}]*\\}`))?.[0] || '';
  // A row that wraps, not the catalog's columns (kept even when empty).
  assert.match(rule(`${on}.card-meta`), /display: flex;\s+flex-wrap: wrap;/);
  assert.doesNotMatch(rule(`${on}.card-meta`), /grid-template-columns/);
  assert.match(rule(`${on}.source-badge`), /display: block;[\s\S]*max-width: 100%;[\s\S]*white-space: nowrap;\s+text-overflow: ellipsis;/);
  // With the move buttons ("My order") the cards start wider, so the badge
  // still fits whole: 318 px less the picture, the paddings and the buttons
  // leaves 110 px, and "Internet Archive" needs 109.
  assert.match(rule(`${on}.cards-grid:has(.card.has-order-controls)`), /grid-template-columns: repeat\(auto-fill, minmax\(318px, 1fr\)\);/);
  assert.match(rule('.library-root.is-personal-view .cards-grid'), /minmax\(280px, 1fr\)/);
  // Year and country get space together before the license is shortened.
  assert.match(rule('.card-meta'), /grid-template-columns: minmax\(0, 1fr\) max-content minmax\(62px, 0\.78fr\);/);
  assert.match(rule('.card-facts'), /display: flex;[^}]*white-space: nowrap;/);
  assert.doesNotMatch(rule('.card-facts'), /flex-direction: column/);
  assert.match(rule('.card-license'), /white-space: nowrap;\s+overflow: hidden;\s+text-overflow: ellipsis;/);
});

test('placeholder cards focus URL entry, validate, and become playable by paste or playlist selection', async t => {
  await resetPlaylistCacheForTests();
  const url = 'https://example.org/channel.m3u8?token=localSample';
  await loadPlaylists(async () => ({ playlists: [{ id: 'sport', name: 'My Sports', items: [
    { id: 'one', title: 'ONE Championship', type: 'tv', stream_url: url },
    { id: 'other', title: 'Other Channel', type: 'tv', stream_url: 'http://example.org/other' },
    ...Array.from({ length: 5000 }, (_, i) => ({ id: `filler:${i}`, title: `Station ${i}`, type: 'radio', stream_url: url })),
  ] }] }));
  const picture = { key: await prepareStationPictureKey('pack:one'), id: '2'.repeat(32), v: '2' };
  applyStationImageList({ images: [picture] });
  t.after(async () => {
    applyStationImageList({ images: [] });
    await resetPlaylistCacheForTests();
  });
  const pending = { id: 'pack:one', title: 'ONE Championship TV', source: 'playlist', type: 'tv',
    delivery: 'live', stream_url: '', stream_kind: 'video', needsUrl: true };
  const tasks = [];
  t.mock.method(globalThis, 'queueMicrotask', fn => tasks.push(fn));
  for (const paste of [true, false]) {
    withLibrary([card('a'), pending, card('b')], ({ state }) => {
      const id = pending.id;
      const group = createFavoriteGroup('Sports', { assign: id }).group;
      const original = cardNode(id);
      assert.match(original.className, /\bis-needs-url\b/);
      assert.equal(original.dataset.needsUrl, 'true');
      assert.ok(all(original).some(n => n.textContent === 'Needs URL'));
      assert.equal(original.__titleNode.textContent, pending.title);
      const art = original.__thumb.querySelector('img').dataset.artworkSrc;
      assert.match(art, /^station-image:/);
      assert.equal(original.getAttribute('draggable'), 'true');
      for (const format of ['m3u8', 'pls', 'xspf', 'json', 'csv']) {
        assert.ok(libraryExportSelection(format).stations.every(station => station.name !== pending.title));
      }
      const before = state.currentItem;
      original.__open.focus();
      click(original.__open);
      try {
        assert.equal(view.detailItemId, id);
        assert.equal(state.currentItem, before);
        const label = text => all(ui.detailPanel).find(n => n.getAttribute('aria-label') === text);
        const find = text => all(ui.detailPanel).find(n => n.textContent === text);
        const input = label('Stream URL');
        tasks.pop()();
        assert.equal(document.activeElement, input);
        assert.ok(find('Stream URL needed'));
        assert.ok(!find('Play'));
        const submit = () => input.parentNode.dispatchEvent(new Event('submit', { cancelable: true }));
        for (const bad of ['', 'file:///private', 'javascript:bad', 'https:/example.org/a', 'https:///example.org/a',
          'https://@example.org/a', 'https://user:pass@example.org/a']) {
          input.value = bad;
          submit();
          assert.match(all(ui.detailPanel).find(n => n.getAttribute('role') === 'alert').textContent, /HTTP/);
          assert.equal(input.getAttribute('aria-invalid'), 'true');
          assert.equal(state.favorites[1].needsUrl, true);
        }
        if (paste) {
          input.value = url;
          submit();
        } else {
          const search = label('Find in your playlists');
          assert.equal(search.value, pending.title);
          assert.ok(find('ONE Championship'));
          assert.ok(find('My Sports'));
          const filter = query => { search.value = query; search.dispatchEvent(new Event('input')); };
          filter('not found');
          assert.ok(!find('Use URL'));
          assert.ok(all(ui.detailPanel).some(n => n.textContent.startsWith('No matching')));
          filter('other');
          assert.ok(find('Other Channel'));
          assert.ok(!find('ONE Championship'));
          filter('one championship');
          click(find('Use URL'));
        }
        assert.deepEqual(shownIds(), ['a', id, 'b']);
        const saved = state.favorites[1];
        assert.equal(saved.needsUrl, false);
        assert.equal(saved.streamUrl, url);
        assert.equal(saved.stream_url, url);
        assert.equal(saved.streamKind, 'hls');
        assert.equal(saved.stream_kind, 'hls');
        assert.equal(resolveMediaAction(saved), 'record-video');
        assert.equal(favoriteGroupOf(id), group.id);
        assert.ok(!cardNode(id).hasAttribute('data-needs-url'));
        assert.doesNotMatch(cardNode(id).className, /is-needs-url/);
        assert.equal(cardNode(id).__thumb.querySelector('img').dataset.artworkSrc, art);
        assert.ok(find('Play'));
        tasks.pop()();
        assert.equal(document.activeElement, find('Play'));
        assert.ok(find('Stream address...'));
        assert.ok(find('Stream URL saved.'));
        assert.ok(!label('Stream URL'));
      } finally {
        closeDetail();
      }
      assert.equal(document.activeElement, cardNode(id).__open);
      for (const format of ['m3u8', 'pls', 'xspf', 'json', 'csv']) {
        assert.ok(libraryExportSelection(format).stations.some(station => station.url === url));
      }
    });
  }
});

test('late playlist loads leave replaced and closed URL prompts untouched', async t => {
  t.after(resetPlaylistCacheForTests);
  for (const success of [true, false]) {
    await resetPlaylistCacheForTests();
    let finish;
    const request = loadPlaylists(() => new Promise((resolve, reject) => {
      finish = success ? () => resolve({ playlists: [{ id: 'one', name: 'Sports', items: [
        { ...card('one', 'ONE Championship'), stream_url: 'https://example.org/one' },
      ] }] }) : () => reject(new Error('Test playlist request failed'));
    }));
    const pending = id => ({ ...card(id, 'ONE Championship TV'), stream_url: '', needsUrl: true });
    const statuses = withLibrary([pending('p1'), pending('p2')], () => {
      const open = id => {
        click(cardNode(id).__open);
        const status = all(ui.detailPanel).find(n => n.getAttribute('role') === 'status'
          && n.textContent === 'Loading playlists...');
        assert.ok(status);
        return status;
      };
      const first = open('p1');
      const second = open('p2');
      closeDetail();
      return [first, second];
    });
    finish();
    if (success) await request;
    else await assert.rejects(request, /Test playlist request failed/);
    for (const status of statuses) assert.equal(status.textContent, 'Loading playlists...');
  }
});

test('Removed Favorites dismisses only clicks beyond the dialog bounds', () => {
  withLibrary(four(), ({ body }) => {
    removeFavorite('a');
    click(ui.favoritesRemoved);
    const dialog = body.children.find(node => node.tagName === 'DIALOG');
    dialog.getBoundingClientRect = () => ({ left: 20, right: 90, top: 20, bottom: 90 });
    const press = clientX => dialog.dispatchEvent(Object.assign(new Event('click'), { clientX, clientY: 40 }));
    press(45);
    assert.ok(dialog.isConnected);
    press(10);
    assert.ok(!dialog.isConnected);
  });
});

test('Removed filters snapshots, restores a row or all matches and confirms clearing history', async t => {
  const picture = { key: await prepareStationPictureKey('a'), id: '2'.repeat(32), v: '2' };
  applyStationImageList({ images: [picture] });
  t.after(() => applyStationImageList({ images: [] }));
  t.mock.method(globalThis, 'queueMicrotask', () => {});
  const original = globalThis.confirm;
  t.after(() => { globalThis.confirm = original; });
  const movie = { ...card('a', 'Cinemax', 'tv'), __contentHidden: false, _extra: { playlistName: 'Evening channels' } };
  withLibrary([movie, card('b', 'Other'), card('c', 'Music')], ({ body }) => {
    const news = createFavoriteGroup('News').group;
    assignFavoriteToGroup('a', news.id);
    renameFavorite('a', '<My movies>');
    for (const id of ['a', 'b', 'c']) removeFavorite(id);
    const trigger = ui.favoritesRemoved;
    assert.equal(trigger.textContent, 'Removed (3)');
    click(trigger);
    const dialog = body.children.find(node => node.tagName === 'DIALOG');
    const find = text => all(dialog).find(node => node.textContent === text);
    const input = all(dialog).find(node => node.tagName === 'INPUT');
    assert.equal(document.activeElement, input);
    const filter = text => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      return all(dialog).filter(node => node.tagName === 'LI' && !node.hidden);
    };
    for (const text of ['CinemaX', 'my movies', 'news', 'TV', 'Evening channels']) {
      const rows = filter(text);
      assert.equal(rows.length, 1);
      assert.ok(rows[0].contains(find('<My movies>')));
      assert.match(all(rows[0]).find(node => node.tagName === 'IMG').dataset.artworkSrc, /^station-image:/);
      assert.equal(find('<My movies>').innerHTML, '');
    }
    click(all(filter('news')[0]).find(node => node.textContent === 'Restore'));
    assert.deepEqual(shownIds(), ['a']);
    assert.equal(favoriteName('a'), '<My movies>');
    assert.equal(favoriteGroupOf('a'), news.id);
    assert.equal(trigger.textContent, 'Removed (2)');
    filter('Music');
    click(find('Restore all matches'));
    assert.equal(isFavorite('c'), true);
    assert.equal(isFavorite('b'), false);
    globalThis.confirm = () => false;
    click(find('Clear log'));
    assert.equal(trigger.textContent, 'Removed (1)');
    globalThis.confirm = () => true;
    click(find('Clear log'));
    assert.equal(trigger.textContent, 'Removed');
    assert.equal(find('No recently removed favorites.').hidden, false);
    click(find('Close'));
    assert.equal(document.activeElement, trigger);
    assert.equal(body.contains(dialog), false);
  });
});

test('Library card and detail stars add to and prune the same Removed history', () => {
  const station = { ...card('star'), __contentHidden: false, stream_url: 'https://example.test/radio' };
  withLibrary([station], () => {
    const star = all(ui.resultsHost).find(node => node.className.startsWith('card-star'));
    click(star);
    assert.equal(ui.favoritesRemoved.textContent, 'Removed (1)');
    openDetail(station);
    const detailStar = all(ui.detailPanel).find(node => node.textContent === '\u2606 Favorite');
    click(detailStar);
    assert.equal(ui.favoritesRemoved.textContent, 'Removed');
    click(detailStar);
    assert.equal(ui.favoritesRemoved.textContent, 'Removed (1)');
    assert.equal(isFavorite(station.id), false);
  });
});

const playable = (id, type = 'tv') => ({
  id, type, title: id, source: type === 'tv' ? 'iptv-org' : 'radio-browser',
  stream_url: 'https://example.test/' + id,
});
const dragEvent = (node, type, types = []) => {
  const event = new Event(type, { cancelable: true });
  event.dataTransfer = { types, setData() {} };
  node.dispatchEvent(event);
  return event;
};
const presetButton = (menu, id) => all(menu).find(node => node.dataset.eqQuickPreset === id);
const eqMenu = () => document.body.children.find(node => node.dataset.eqQuickMenu);
const typeChip = type => ui.personalType.children.find(button => button.getAttribute('data-type') === type);

function dropEq(node, id, accepted = true) {
  const menu = openEqQuickMenu(document.createElement('button'));
  const preset = presetButton(menu, id);
  dragEvent(preset, 'dragstart');
  try {
    for (const type of ['dragenter', 'dragover', 'dragover']) {
      const event = dragEvent(node, type);
      assert.equal(event.defaultPrevented, accepted);
      if (accepted) assert.equal(event.dataTransfer.dropEffect, 'copy');
      assert.equal(node.classList.contains('is-eq-drop-target'), accepted);
    }
    assert.equal(dragEvent(node, 'drop').defaultPrevented, accepted);
  } finally {
    dragEvent(preset, 'dragend');
    closeEqQuickMenu();
  }
  assert.ok(!document.documentElement.classList.contains('is-eq-preset-dragging'));
  assert.ok(!node.classList.contains('is-eq-drop-target'));
  return document.getElementById('eq-pin-status')?.textContent;
}

test('right-click opens the current card details in Favorites, All Sources and My Playlists', async t => {
  const radio = playable('FM', 'radio');
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  await loadPlaylists(async () => ({ playlists: [{ id: 'town', name: 'Town', items: [radio] }] }));
  withLibrary([radio], ({ state }) => {
    const tile = cardNode(radio.id);
    const before = state.currentItem;
    const previousList = view.playlistId;
    const context = (card, target, handled = false) => {
      const event = new Event('contextmenu', { cancelable: true });
      Object.defineProperty(event, 'target', { value: target });
      if (handled) event.preventDefault();
      card.dispatchEvent(event);
      return event.defaultPrevented;
    };
    for (const target of [tile.__star, tile.__categoryButton, tile.children.find(n => n.className === 'card-eq')]) {
      assert.equal(context(tile, target), false);
      assert.ok(!ui.detailPanel);
    }
    for (const tag of ['input', 'textarea', 'a', 'select', 'button', 'span']) {
      const control = document.createElement(tag);
      if (tag === 'span') control.className = 'computer-eq';
      tile.append(control);
      assert.equal(context(tile, control), false);
      control.remove();
    }
    try {
      assert.equal(context(tile, tile, true), true);
      assert.ok(!ui.detailPanel);
      assert.equal(context(tile, tile.__open), true);
      assert.equal(view.detailItemId, radio.id);
      closeDetail();
      const refreshed = { ...radio, stream_url: 'https://recycled.example.org/radio' };
      view.activeSource = 'all';
      view.items = [refreshed];
      renderResults();
      const currentCard = cardNode(radio.id);
      assert.equal(currentCard, tile);
      assert.equal(currentCard.__item, refreshed);
      assert.equal(context(currentCard, currentCard.__open), true);
      assert.equal(view.detailItemId, refreshed.id);
      closeDetail();
      selectSource('playlists');
      const playlistCard = ui.resultsHost.children.find(node => node.__item?.title === radio.title);
      assert.ok(playlistCard);
      assert.equal(context(playlistCard, playlistCard.__open), true);
      assert.equal(view.detailItemId, playlistCard.__item.id);
      assert.equal(state.currentItem, before);
    } finally {
      closeDetail();
      view.playlistId = previousList;
    }
  });
});

test('Library station EQ drops, card menu and reused detail follow preset edits without playback', () => {
  const tv = playable('News');
  const radio = playable('FM', 'radio');
  const web = { ...playable('Web'), source: 'browser', stream_kind: 'web' };
  withLibrary([tv, radio, web], () => {
    const tile = cardNode(tv.id);
    const badge = tile.children.find(node => node.className === 'card-eq');
    assert.ok(badge.hidden);
    for (const types of [['Files'], ['text/plain'], ['application/x-worldmedia-eq-preset']]) {
      for (const event of ['dragenter', 'dragover', 'drop']) assert.ok(!dragEvent(tile, event, types).defaultPrevented);
    }
    dropEq(cardNode(web.id), 'rock', false);
    assert.equal(dropEq(tile, 'rock'), 'Pinned "Rock" to "News"');
    assert.equal(badge.title, 'EQ: Rock (right-click to clear)');
    assert.ok(!badge.hidden);
    click(badge);
    click(presetButton(eqMenu(), 'jazz'));
    assert.equal(badge.title, 'EQ: Jazz (right-click to clear)');
    assert.ok(!ui.detailPanel);
    click(badge);
    const clear = new Event('contextmenu', { cancelable: true });
    badge.dispatchEvent(clear);
    assert.ok(clear.defaultPrevented);
    assert.ok(!ui.detailPanel);
    assert.equal(document.getElementById('eq-pin-status').textContent, 'Cleared EQ pin from "News"');
    assert.ok(badge.hidden);
    assert.deepEqual(loadEqState().assignments, {});
    dropEq(cardNode(radio.id), 'rock');
    openDetail(radio);
    try {
      const detail = () => all(ui.detailPanel).find(node => node.className === 'btn detail-eq');
      assert.equal(detail().title, 'EQ: Rock (right-click to clear)');
      openDetail(tv);
      saveEqState(setCustomEqPreset(loadEqState(), 'one', 'First', { preamp: -3 }));
      dropEq(ui.detailPanel, 'custom:one', false);
      dropEq(ui.detailEqHeader, 'custom:one');
      assert.equal(detail().title, 'EQ: First (right-click to clear)');
      assert.equal(badge.title, 'EQ: First (right-click to clear)');
      assert.equal(loadEqState().assignments.FM, 'rock');
      saveEqState(setCustomEqPreset(loadEqState(), 'one', 'Second', { preamp: -3 }));
      emit('eq-change');
      assert.equal(badge.title, 'EQ: Second (right-click to clear)');
      assert.equal(detail().title, badge.title);
      saveEqState(removeCustomEqPreset(loadEqState(), 'one'));
      emit('eq-change');
      assert.ok(badge.hidden && !detail().hidden);
      click(detail());
      click(presetButton(eqMenu(), 'rock'));
      assert.equal(badge.title, 'EQ: Rock (right-click to clear)');
      click(detail());
      const clear = new Event('contextmenu', { cancelable: true });
      detail().dispatchEvent(clear);
      assert.ok(clear.defaultPrevented);
      assert.equal(document.getElementById('eq-pin-status').textContent, 'Cleared EQ pin from "News"');
      assert.ok(badge.hidden);
    } finally { closeDetail(); }
  });
});

test('category and type EQ drops intersect Favorites filters and keep mixed pins local', () => {
  const local = { ...playable('computer:track', 'audio'), source: 'computer' };
  const web = { ...playable('Web'), source: 'browser', stream_kind: 'web' };
  withLibrary([playable('TV'), playable('FM', 'radio'), playable('Other'), local, web], () => {
    const news = createFavoriteGroup('News').group;
    createFavoriteGroup('Empty');
    for (const id of ['TV', 'FM', local.id, web.id]) assert.ok(assignFavoriteToGroup(id, news.id).ok);
    dropEq(chipFor('Empty'), 'rock', false);
    dropEq(typeChip('web'), 'rock', false);
    assert.equal(dropEq(chipFor('News'), 'rock'), 'Pinned "Rock" to 3 stations in "News"');
    assert.deepEqual(loadEqState().assignments, { TV: 'rock', FM: 'rock' });
    assert.equal(loadComputerEqPins()[local.id], 'rock');
    assert.ok(chipFor('News').classList.contains('is-eq-pinned'));
    assert.match(chipFor('News').getAttribute('title'), /EQ: Rock/);
    assert.equal(dropEq(chipFor('Uncategorized'), 'jazz'), 'Pinned "Jazz" to 1 station in "Uncategorized"');
    click(chipFor('News'));
    assert.equal(dropEq(typeChip('tv'), 'night'), 'Pinned "Night" to 1 TV channel in Favorites');
    assert.ok(!chipFor('News').classList.contains('is-eq-pinned'));
    dropEq(typeChip('radio'), 'jazz');
    assert.deepEqual(loadEqState().assignments, { TV: 'night', FM: 'jazz', Other: 'jazz' });
    dropEq(typeChip(''), 'night');
    assert.equal(loadComputerEqPins()[local.id], 'night');
    assert.equal(loadEqState().assignments.Other, 'jazz');
    click(typeChip('radio'));
    dropEq(chipFor('All categories'), 'rock');
    assert.deepEqual(loadEqState().assignments, { TV: 'night', FM: 'rock', Other: 'jazz' });
    assert.equal(loadComputerEqPins()[local.id], 'night');
    openEqQuickMenu(typeChip(''), {
      target: { kind: 'stations', name: 'News', ids: ['TV', 'FM', local.id] },
    });
    click(all(eqMenu()).find(node => node.textContent === 'Clear EQ pin'));
    assert.deepEqual(loadEqState().assignments, { Other: 'jazz' });
    assert.deepEqual(loadComputerEqPins(), {});
  });
});

test('playlist EQ type drops use the selected playlist or all loaded playlists', async t => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  await loadPlaylists(async () => ({ playlists: [
    { id: 'a', name: 'City', items: [playable('TV'), playable('FM', 'radio')] },
    { id: 'b', name: 'Regional', items: [playable('Other')] },
  ] }));
  withLibrary([], () => {
    const previous = view.playlistId;
    try {
      selectSource('playlists');
      view.playlistId = 'a';
      assert.equal(dropEq(typeChip('tv'), 'rock'), 'Pinned "Rock" to 1 TV channel in "City"');
      dropEq(typeChip('radio'), 'jazz');
      assert.deepEqual(loadEqState().assignments, { TV: 'rock', FM: 'jazz' });
      view.playlistId = '';
      dropEq(typeChip(''), 'rock');
      assert.deepEqual(loadEqState().assignments, { TV: 'rock', FM: 'rock', Other: 'rock' });
    } finally { view.playlistId = previous; }
  });
});

test('Browse type and iptv-org drops use loaded items, excluding bookmarks and hidden content', () => {
  withLibrary([], () => {
    view.items = [playable('TV'), playable('FM', 'radio'), playable('Clip', 'video'),
      { ...playable('Hidden'), content_rating: 'explicit' }, { ...playable('Web'), stream_kind: 'web' }];
    view.activeSource = 'all';
    const rows = ['type:radio', 'iptv-org'].map(id => {
      const row = document.createElement('li');
      row.dataset.source = id;
      row.querySelector = () => ({ textContent: id });
      return row;
    });
    ui.sidebar.querySelectorAll = () => rows;
    dropEq(rows[0], 'night');
    dropEq(rows[1], 'rock');
    dropEq(ui.browseType.children.find(button => button.getAttribute('data-type') === 'video'), 'jazz');
    assert.deepEqual(loadEqState().assignments, { FM: 'night', TV: 'rock', Clip: 'jazz' });
  });
});

test('right-click clears a uniform category or type pin and confirms the target', async () => {
  const { bindCollectionEqMenus } = await import('../src/modes/library/eq-pins.js');
  withLibrary([playable('FM', 'radio')], () => {
    const root = new EventTarget();
    root.contains = () => true;
    const off = bindCollectionEqMenus(root);
    try {
      for (const chip of [chipFor('All categories'), typeChip('radio')]) {
        // FakeElement keeps className and classList separate.
        chip.classList.add(...chip.className.split(' '));
        dropEq(chip, 'rock');
        const event = new Event('contextmenu', { cancelable: true });
        Object.defineProperty(event, 'target', { value: { closest: () => chip } });
        root.dispatchEvent(event);
        assert.ok(event.defaultPrevented);
        assert.deepEqual(loadEqState().assignments, {});
        assert.match(document.getElementById('eq-pin-status').textContent, /^Cleared EQ pin from "/);
      }
    } finally { off(); }
  });
});
