import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { createMediaDom } from './helpers/fake-dom.js';
import { readCss, readCssSync } from './helpers/read-css.js';
import { readComputerSource, readComputerSourceSync } from './helpers/read-module-group.js';
import { emit, getState } from '../src/lib/state.js';
import { resetComputerSessionPlaylistsForTests } from '../src/lib/computer-session-playlists.js';
import { renderComputer, renderComputerSurface, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { renderLibrary, showFavorites, showMyPlaylists } from '../src/modes/library/index.js';
import { view } from '../src/modes/library/state.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { filteredItemsForCurrentView } from '../src/modes/library/render.js';
import { ui } from '../src/modes/library/shell-refs.js';

test('Showcase keeps the stage centered and long genre labels in one horizontal row', async () => {
  const css = await readCss('src/styles/computer.css');
  assert.equal(css, readCssSync('src/styles/computer.css'));
  assert.match(css, /\.computer-showcase-main\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  for (const name of ['bar', 'header']) {
    assert.match(css, new RegExp('\\.computer-showcase-' + name + '\\s*\\{[^}]*min-width: 0;'));
  }
  assert.match(css, /\.computer-showcase-strip\s*\{[^}]*max-width: 100%;/);
  const genres = css.match(/\.computer-showcase-choices\.is-genres\s*\{([^}]+)\}/)[1];
  for (const rule of ['justify-content: flex-start;', 'width: 100%;', 'box-sizing: border-box;', 'flex-wrap: nowrap;', 'gap: 6px;']) {
    assert.ok(genres.includes(rule), rule);
  }
  assert.match(css, /\.computer-showcase-choices\.is-genres button\s*\{[^}]*white-space: nowrap;/);
});

test('Computer source readers cover the facade, barrel and their extracted implementations', async () => {
  const source = await readComputerSource();
  assert.equal(source, readComputerSourceSync());
  for (const name of ['renderComputer', 'renderComputerSurface', 'mountComputerLockGate', 'createComputerDropController',
    'createPlayFeedbackController', 'createCatalogViewCache', 'openFolderRenamePopover', 'mountGroupCards',
    'mountFolderBrowser', 'mountBookPage', 'mountMovies']) assert.ok(source.includes('export function ' + name + '('), name);
});

function fire(el, type = 'click', fields = {}) {
  assert.ok(el, 'Missing target for ' + type);
  const event = Object.assign(new Event(type, { cancelable: true }), fields);
  el.dispatchEvent(event);
  return event;
}

const movies = { surfaceMode: 'movies', lockedKind: 'videos', defaultView: 'showcase' };
const music = { surfaceMode: 'music', lockedKind: 'music' };

function computer(t) {
  resetComputerSessionViewForTests();
  resetComputerSessionPlaylistsForTests();
  const dom = createMediaDom(t);
  const { host, doc, all, one } = dom;
  const items = [
    { kind: 'video', id: 'film', title: 'Feature', folder: 'files', rel: 'Drama/Feature.mkv', genre: 'Mystery; Comedy' },
    { kind: 'audio', id: 'book', title: 'Novel', folder: 'files', rel: 'Novel.m4b', ext: 'm4b' },
    ...Array.from({ length: 48 }, (_, i) => ({
      kind: 'audio', id: 'song' + i, title: 'Track ' + i, artist: 'Ensemble', album: 'Suite',
      folder: 'files', rel: 'Suite/Track ' + i + '.flac', ext: 'flac', duration: 180,
    })),
    ...Array.from({ length: 48 }, (_, i) => ({
      kind: 'video', id: 'episode' + i, title: 'Episode ' + i, folder: 'files',
      rel: 'Series/Serial.S01E' + String(i + 1).padStart(2, '0') + '.mkv', season: 1, episode: i + 1,
    })),
  ];
  const snapshot = { loaded: true, revision: 1, items, folders: [{ id: 'files', path: 'D:\\Media', available: true }] };
  const subscriptions = new Set();
  const state = { settings: { nowPlayingWikipedia: false, computerVideoView: 'movies' }, favorites: [] };
  const library = {
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(fn) { subscriptions.add(fn); return () => subscriptions.delete(fn); },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const deps = { library, appState: () => state, loadImage: async () => {} };
  const labelled = label => all('select, input, div').find(el => el.getAttribute('aria-label') === label);
  function change(label, value) {
    const field = labelled(label);
    assert.ok(field, label);
    field.value = value;
    fire(field, field.tagName === 'SELECT' ? 'change' : 'input');
  }
  function leave(next) {
    emit('mode-change', next);
    assert.equal(one('.computer-root'), null);
    assert.equal(subscriptions.size, 0);
    for (const event of ['keydown', 'drop', 'pointerdown']) assert.equal(getEventListeners(doc, event).length, 0);
  }
  function mount(options) {
    if (options) renderComputerSurface(host, { ...deps, ...options });
    else renderComputer(host, deps);
    const mode = options?.surfaceMode || 'computer';
    emit('mode-change', mode);
    assert.equal(one('.computer-root').getAttribute('data-surface-mode'), mode);
    assert.equal(subscriptions.size, 1);
    assert.equal(Boolean(one('.computer-media-types')), !options?.lockedKind);
  }
  t.after(() => {
    emit('mode-change', 'library');
    resetComputerSessionViewForTests();
    resetComputerSessionPlaylistsForTests();
  });
  return { ...dom, mount, leave, change, labelled, state };
}

test('genre chips and sidebar selections reveal horizontally without scrolling the page', t => {
  const { mount, button, one, host } = computer(t);
  mount(movies);
  const choices = one('.computer-showcase-choices');
  choices.scrollLeft = 320;
  fire(button('Genre'));
  assert.equal(choices.scrollLeft, 0);
  assert.equal(choices.children[0].textContent, 'All (1)');
  host.scrollTop = 275;
  choices.getBoundingClientRect = () => ({ left: 100, right: 300 });
  const doc = choices.ownerDocument;
  const create = doc.createElement;
  doc.createElement = tag => {
    const element = create(tag);
    element.scrollIntoView = () => { host.scrollTop = 0; };
    element.getBoundingClientRect = () => {
      const left = 100 + ({ Drama: 260, Comedy: 80 }[element.dataset.genre] || 0) - choices.scrollLeft;
      return { left, right: left + 90 };
    };
    return element;
  };
  const check = (name, scrollLeft) => {
    const active = choices.children.find(el => el.getAttribute('aria-pressed') === 'true');
    assert.equal(active.dataset.genre, name);
    assert.equal(choices.scrollLeft, scrollLeft);
    assert.equal(host.scrollTop, 275);
  };
  fire(choices.children.find(el => el.dataset.genre === 'Drama'));
  check('Drama', 150);
  fire(one('.computer-showcase-genres').children.find(el => el.dataset.genre === 'Comedy'));
  check('Comedy', 80);
  fire(choices.children[0]);
  check('', 0);
  choices.scrollLeft = 220;
  fire(button('A\u2013Z'));
  assert.equal(choices.scrollLeft, 0);
});

test('removing the active genre in Edit info returns the strip to All at the start', t => {
  const { mount, button, one } = computer(t);
  mount(movies);
  fire(button('Genre'));
  const choices = one('.computer-showcase-choices');
  fire(choices.children.find(el => el.dataset.genre === 'Drama'));
  choices.scrollLeft = 190;
  fire(button('Edit info'));
  fire(one('.computer-showcase-edit-genres').children.find(el => el.textContent === 'Drama'));
  fire(button('Save'));
  assert.equal(choices.children[0].getAttribute('aria-pressed'), 'true');
  assert.equal(choices.scrollLeft, 0);
});

test('overflowing genres consume vertical wheel motion only while they can still scroll', t => {
  const { mount, button, one, leave } = computer(t);
  mount(movies);
  const choices = one('.computer-showcase-choices');
  const wheel = (deltaY, fields) => fire(choices, 'wheel', { deltaY, deltaX: 0, ...fields }).defaultPrevented;
  choices.clientWidth = 200;
  choices.scrollWidth = 840;
  assert.equal(wheel(20), false);
  fire(button('Genre'));
  assert.equal(wheel(-20), false);
  assert.equal(wheel(10, { deltaX: 15 }), false);
  assert.equal(wheel(20, { ctrlKey: true }), false);
  assert.equal(wheel(48), true);
  assert.equal(choices.scrollLeft, 48);
  assert.equal(wheel(2, { deltaMode: 1 }), true);
  assert.equal(choices.scrollLeft, 80);
  assert.equal(wheel(1, { deltaMode: 2 }), true);
  assert.equal(choices.scrollLeft, 280);
  assert.equal(wheel(800), true);
  assert.equal(choices.scrollLeft, 640);
  assert.equal(wheel(50), false);
  assert.equal(wheel(-800), true);
  assert.equal(choices.scrollLeft, 0);
  choices.scrollWidth = choices.clientWidth;
  assert.equal(wheel(50), false);
  leave('music');
  assert.equal(getEventListeners(choices, 'wheel').length, 0);
});

test('the dedicated Music picker returns to Albums after an Also in jump to Artists', t => {
  const { mount, change, labelled, all } = computer(t);
  mount(music);
  assert.equal(labelled('Music view').value, 'albums');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  change('Search music', 'Ensemble');
  t.mock.timers.tick(1000);
  fire(all('.computer-search-jump').find(pill => pill.dataset.view === 'artists'));
  assert.equal(labelled('Music view').value, 'artists');
  change('Music view', 'albums');
  assert.equal(labelled('Music view').value, 'albums');
  assert.equal(labelled('Search music').value, 'Ensemble');
});

test('Movies and Music restore distinct search trails, views and list scroll on the same host', t => {
  const { mount, leave, change, labelled, one, button } = computer(t);
  mount(movies);
  assert.equal(labelled('Video view').value, 'showcase');
  change('Video view', 'shows');
  change('Search videos', 'Serial');
  fire(one('.computer-album-card'));
  change('Search videos', 'Episode');
  labelled('Show episodes').scrollTop = 360;
  leave('music');

  mount(music);
  assert.equal(labelled('Search music').value, '');
  change('Music view', 'artists');
  change('Search music', 'Ensemble');
  fire(one('.computer-album-card'));
  change('Search music', 'Track');
  labelled('Artist songs').scrollTop = 240;
  leave('movies');

  mount(movies);
  assert.equal(labelled('Video view').value, 'shows');
  assert.equal(labelled('Search videos').value, 'Episode');
  assert.equal(labelled('Show episodes').scrollTop, 360);
  fire(button('Back'));
  assert.equal(labelled('Search videos').value, 'Serial');
  leave('computer');

  mount();
  assert.equal(labelled('Video view').value, 'movies');
  assert.equal(labelled('Search music').value, '');
  change('Search music', 'Suite');
  leave('music');

  mount(music);
  assert.equal(labelled('Music view').value, 'artists');
  assert.equal(labelled('Search music').value, 'Track');
  assert.equal(labelled('Artist songs').scrollTop, 240);
  fire(button('Back'));
  assert.equal(labelled('Search music').value, 'Ensemble');
  leave('computer');
  mount();
  assert.equal(labelled('Search music').value, 'Suite');
  leave('movies');

  resetComputerSessionViewForTests();
  mount(movies);
  assert.equal(labelled('Video view').value, 'showcase');
  assert.equal(labelled('Search videos').value, '');
  leave('music');
  mount(music);
  assert.equal(labelled('Music view').value, 'albums');
  assert.equal(labelled('Search music').value, '');
});

test('personal collections return to the locked view and can be omitted on dedicated tabs', t => {
  const { mount, leave, change, labelled, one, button, state } = computer(t);
  mount(movies);
  assert.ok(button('+ Playlist'));
  assert.equal(one('.computer-selection-add-playlist').hidden, false);
  assert.equal(one('.computer-personal-strip').contains(one('.computer-playlist-status')), false);
  change('Search videos', 'Feature');
  fire(button('Favorites 0'));
  change('Search favorites', 'Personal');
  fire(one('.computer-playlist-add'));
  assert.ok(one('.computer-playlist-header'));
  fire(button('Back to Movies'));
  assert.equal(labelled('Search videos').value, 'Feature');
  assert.ok(one('.computer-showcase'));
  state.currentItem = { id: 'computer:song0' };
  emit('computer-locate-playing');
  assert.equal(labelled('Search videos').value, 'Feature');
  fire(button('Favorites 0'));
  leave('music');
  mount({ ...movies, showPersonalStrip: false });
  assert.equal(one('.computer-personal-strip'), null);
  assert.ok(one('.computer-showcase'));
  assert.equal(button('+ Playlist'), undefined);
  assert.equal(one('.computer-selection-add-playlist').hidden, true);
  assert.equal(one('.computer-playlist-status').isConnected, true);
  change('Video view', 'movies');
  fire(one('.computer-album-card'));
  assert.equal(one('.computer-album-actions').textContent.includes('Add to playlist'), false);
  leave('audiobooks');
  mount({ surfaceMode: 'audiobooks', lockedKind: 'audiobooks', showPersonalStrip: false });
  assert.equal(one('.computer-personal-strip'), null);
  assert.equal(labelled('Audiobook view').hidden, false);
  assert.equal(labelled('Search audiobooks').value, '');
});

test('the dedicated Music rail keeps its own pin across a visit to Computer', t => {
  const { mount, one, leave } = computer(t);
  mount(music);
  fire(one('.computer-album-card'));
  assert.ok(one('.computer-music-panel').textContent.includes('Suite'));
  leave('computer');
  mount();
  assert.ok(!one('.computer-music-panel')?.textContent.includes('Suite'));
  leave('music');
  mount(music);
  assert.ok(one('.computer-music-panel').textContent.includes('Suite'));
});

test('the lock gate keeps the dedicated mode on unlock and releases its listeners on departure', t => {
  const { host, doc, one, state, leave } = computer(t);
  // The lightweight DOM does not parse the gate's inline form HTML.
  const create = doc.createElement;
  doc.createElement = tag => {
    const el = create(tag);
    if (tag === 'section') {
      const find = el.querySelector.bind(el);
      const controls = new Map();
      el.querySelector = selector => {
        if (!selector.startsWith('[data-role="lock-')) return find(selector);
        if (!controls.has(selector)) controls.set(selector, create('input'));
        return controls.get(selector);
      };
    }
    return el;
  };
  const lock = { v: 1, salt: '11'.repeat(16), hash: '00'.repeat(32) };
  const library = {
    getComputerLibrary: () => ({ loaded: true, items: [], folders: [] }),
    subscribeComputerLibrary: () => () => {},
    openComputerLibrary: t.mock.fn(), closeComputerLibrary() {},
  };
  const show = () => renderComputerSurface(host, { ...movies, library, appState: () => state });
  state.settings.computerMediaLock = lock;
  show();
  emit('mode-change', 'movies');
  assert.ok(one('.computer-lock-gate'));
  leave('music');
  assert.equal(one('.computer-lock-gate'), null);
  state.settings.computerMediaLock = null;
  emit('settings-change', state.settings);
  assert.equal(library.openComputerLibrary.mock.callCount(), 0);

  state.settings.computerMediaLock = lock;
  show();
  state.settings.computerMediaLock = null;
  emit('settings-change', state.settings);
  assert.equal(library.openComputerLibrary.mock.callCount(), 1);
  assert.equal(one('.computer-root').getAttribute('data-surface-mode'), 'movies');
  assert.equal(one('.computer-media-types'), null);
});

test('Radio and TV lock the Library filter while sharing the pool, favorites and pending work', async t => {
  const { host, doc, win } = createMediaDom(t);
  const previous = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch,
    IntersectionObserver: globalThis.IntersectionObserver };
  const state = getState();
  const mode = state.mode;
  const fetch = t.mock.fn(async () => { throw new Error('Unexpected request on a catalog handoff'); });
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() { this.disconnected = true; }
  }
  doc.createTextNode = text => Object.assign(doc.createElement('#text'), { textContent: text });
  doc.createDocumentFragment = () => {
    const fragment = doc.createElement('fragment');
    fragment.childNodes = fragment.children;
    return fragment;
  };
  win.IntersectionObserver = Observer;
  Object.assign(globalThis, { document: doc, window: win, IntersectionObserver: Observer, fetch });
  const { pauseCatalogWork, fetchSourcesAllEnabled } = await import('../src/modes/library/chain.js');
  const { catalogScheduler } = await import('../src/lib/catalog-scheduler.js');
  const { SOURCE_IDS } = await import('../src/lib/sources.js');
  const enabled = state.settings.enabledSources;
  const pending = new Map(['radio-browser', 'iptv-org'].map(id => [id, Promise.withResolvers()]));
  state.settings.enabledSources = Object.fromEntries(SOURCE_IDS.map(id => [id, pending.has(id)]));
  view.enabledSourcesSnapshot = new Set(fetchSourcesAllEnabled());
  const enqueue = t.mock.method(catalogScheduler, 'enqueue', async ({ sourceId, key }) =>
    key.startsWith('snapshot:') ? { supported: false } : pending.get(sourceId).promise);
  const promote = t.mock.method(catalogScheduler, 'promote', () => 0);
  const requests = kind => enqueue.mock.calls.map(call => call.arguments[0])
    .filter(job => job.key.startsWith(kind + ':')).map(job => job.sourceId).sort();
  t.after(() => {
    emit('mode-change', 'computer');
    pauseCatalogWork();
    state.mode = mode;
    state.settings.enabledSources = enabled;
    Object.assign(globalThis, previous);
  });
  const { loadPlaylists } = await import('../src/lib/playlists.js');
  await loadPlaylists(async () => ({ playlists: [] }));
  const station = { id: 'radio:1', type: 'radio', title: 'Station', source: 'radio-browser' };
  const channel = { id: 'tv:1', type: 'tv', title: 'Channel', source: 'iptv-org' };
  assert.equal(view.items.length, 0);
  const { items, itemIndex, sourceProgress } = view;
  const favorites = state.favorites;
  view.activeSource = 'type:video';
  view.filters.type = 'video';
  function visit(surfaceMode, lockedSource) {
    state.mode = surfaceMode;
    emit('mode-change', surfaceMode);
    host.replaceChildren();
    renderLibrary(host, { surfaceMode, lockedSource });
    assert.equal(view.surfaceMode, surfaceMode);
    assert.equal(view.items, items);
    assert.equal(view.itemIndex, itemIndex);
    assert.equal(view.sourceProgress, sourceProgress);
    assert.equal(state.favorites, favorites);
    assert.equal(view.catalogActive, true);
  }
  visit('library');
  const { loadAbort, searchGen } = view;
  Object.assign(view.filters, { country: 'MX', language: 'es', yearMin: 1980, yearMax: 2000, sort: 'name', types: ['video'] });
  view.renderLimit = 25;
  ui.resultsHost.parentNode.scrollTop = 74;
  assert.deepEqual(requests('browse'), ['iptv-org', 'radio-browser']);
  visit('radio', 'type:radio');
  assert.equal(ui.searchInput.placeholder, 'Search radio stations...');
  assert.equal(ui.countryInput.value, '');
  assert.equal(view.filters.sort, 'default');
  assert.deepEqual(view.filters.types, []);
  assert.equal(promote.mock.calls.at(-1).arguments[0], 'radio-browser');
  assert.equal(view.loadAbort, loadAbort);
  assert.deepEqual(requests('browse'), ['iptv-org', 'radio-browser']);
  pending.get(station.source).resolve({ items: [station], exhausted: true });
  pending.get(channel.source).resolve({ items: [channel], exhausted: true });
  await new Promise(setImmediate);
  const { infiniteObserver } = view;
  assert.ok(loadAbort);
  emit('mode-change', 'radio');
  selectSource('all');
  assert.equal(view.activeSource, 'type:radio');
  assert.equal(view.filters.type, 'radio');
  assert.deepEqual(filteredItemsForCurrentView().map(item => item.id), [station.id]);
  assert.equal(ui.sidebar.children.length, 0);
  assert.ok(!infiniteObserver.disconnected);
  view.detailItemId = station.id;
  view.locatedStation = station;
  ui.resultsHost.parentNode.scrollTop = 95;
  visit('tv', 'type:tv');
  assert.equal(promote.mock.calls.at(-1).arguments[0], 'iptv-org');
  assert.equal(ui.searchInput.placeholder, 'Search TV channels...');
  assert.equal(view.detailItemId, null);
  assert.equal(view.locatedStation, null);
  assert.equal(ui.resultsHost.parentNode.scrollTop, 0);
  assert.ok(infiniteObserver.disconnected);
  assert.equal(view.activeSource, 'type:tv');
  assert.equal(view.filters.type, 'tv');
  assert.deepEqual(filteredItemsForCurrentView().map(item => item.id), [channel.id]);
  ui.countryInput.value = 'GB';
  fire(ui.countryInput, 'input');
  assert.match(ui.resultsHost.textContent, /TV channels/);
  assert.doesNotMatch(ui.resultsHost.textContent, /on the left/);
  ui.resultsHost.parentNode.scrollTop = 46;
  visit('library');
  assert.equal(view.activeSource, 'type:video');
  assert.equal(view.filters.type, 'video');
  assert.deepEqual(view.filters, {
    type: 'video', types: ['video'], country: 'MX', language: 'es', yearMin: 1980, yearMax: 2000, sort: 'name',
  });
  assert.equal(view.renderLimit, 25);
  assert.equal(ui.resultsHost.parentNode.scrollTop, 74);
  assert.equal(ui.searchInput.placeholder, 'Search radio, TV, archives...');
  visit('radio', 'type:radio');
  assert.equal(view.detailItemId, station.id);
  assert.equal(view.locatedStation, station);
  assert.equal(ui.resultsHost.parentNode.scrollTop, 95);
  assert.ok(ui.detailPanel);
  ui.languageInput.value = 'en';
  fire(ui.languageInput, 'input');
  assert.match(ui.resultsHost.textContent, /radio stations/);
  assert.doesNotMatch(ui.resultsHost.textContent, /on the left/);
  visit('tv', 'type:tv');
  assert.equal(ui.countryInput.value, 'GB');
  assert.equal(ui.resultsHost.parentNode.scrollTop, 46);
  assert.equal(view.loadAbort, loadAbort);
  assert.equal(view.searchGen, searchGen);
  assert.equal(loadAbort.signal.aborted, false);
  assert.deepEqual(requests('browse'), ['iptv-org', 'radio-browser']);
  assert.deepEqual(requests('snapshot'), ['iptv-org', 'radio-browser']);
  assert.equal(fetch.mock.callCount(), 0);
  // Leave TV during debounce. Restoring TV should submit its query once,
  // and switching between equal queries should preserve the generation.
  ui.searchInput.value = 'sports';
  fire(ui.searchInput, 'input');
  visit('radio', 'type:radio');
  assert.equal(ui.searchInput.value, '');
  assert.deepEqual(requests('search'), []);
  visit('tv', 'type:tv');
  assert.equal(ui.searchInput.value, 'sports');
  assert.equal(view.lastQuery, 'sports');
  await new Promise(setImmediate);
  assert.deepEqual(requests('search'), ['iptv-org', 'radio-browser']);
  const sports = view.loadAbort;
  showMyPlaylists();
  assert.equal(view.activeSource, 'type:tv');
  visit('library');
  assert.equal(view.activeSource, 'playlists');
  visit('tv', 'type:tv');
  assert.equal(view.loadAbort, sports);
  visit('radio', 'type:radio');
  assert.equal(view.lastQuery, '');
  assert.equal(sports.signal.aborted, true);
  assert.equal(ui.languageInput.value, 'en');
  showFavorites();
  visit('library');
  assert.equal(view.activeSource, 'favorites');
  const last = view.loadAbort;
  emit('mode-change', 'computer');
  assert.equal(last.signal.aborted, true);
  assert.equal(loadAbort.signal.aborted, true);
  assert.equal(view.catalogActive, false);
});
