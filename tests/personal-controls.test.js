import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement } from './helpers/fake-dom.js';
import { buildShell } from '../src/modes/library/shell.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { view } from '../src/modes/library/state.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { getState } from '../src/lib/state.js';
import { pressTypeButton } from '../src/modes/library/personal-controls.js';
import { normalizePersonalTypes, togglePersonalType } from '../src/modes/library/personal-types.js';

class Element extends FakeElement {
  set innerHTML(_value) { this.children = []; }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  replaceChildren(...children) { this.children = [...children]; }
}

test('media type toggles add, remove, and clear selections without changing the input', () => {
  const selected = Object.freeze(['radio', 'audio']);
  assert.deepEqual(togglePersonalType([], ''), []);
  assert.deepEqual(togglePersonalType([], 'radio'), ['radio']);
  assert.deepEqual(togglePersonalType(['radio'], 'radio'), []);
  assert.deepEqual(togglePersonalType(selected, 'audio'), ['radio']);
  assert.deepEqual(togglePersonalType(selected, 'tv'), ['radio', 'tv', 'audio']);
  assert.deepEqual(togglePersonalType(selected, ''), []);
  const allTypes = togglePersonalType(['radio', 'tv', 'audio'], 'video');
  assert.deepEqual(allTypes, ['radio', 'tv', 'audio', 'video']);
  assert.deepEqual(togglePersonalType(allTypes, 'tv'), ['radio', 'audio', 'video']);
  assert.deepEqual(togglePersonalType(allTypes, ''), []);
});

test('legacy session type values read as the same selection and can be toggled', () => {
  assert.deepEqual(normalizePersonalTypes(''), []);
  assert.deepEqual(normalizePersonalTypes(undefined), []);
  for (const type of ['radio', 'tv', 'audio', 'video']) {
    assert.deepEqual(normalizePersonalTypes(type), [type]);
    assert.deepEqual(togglePersonalType(type, type), []);
  }
  assert.deepEqual(togglePersonalType('audio', 'radio'), ['radio', 'audio']);
  assert.deepEqual(normalizePersonalTypes(['audio', '', 'radio', 'audio', 'other']), ['radio', 'audio']);
});

test('zero-count chips dim after loading unless selected and keep their button behavior', () => {
  const group = new Element('', 'div');
  const all = new Element('', 'button');
  const radio = new Element('', 'button');
  const tv = new Element('', 'button');
  all.setAttribute('data-type', '');
  radio.setAttribute('data-type', 'radio');
  tv.setAttribute('data-type', 'tv');
  group.append(all, radio, tv);
  pressTypeButton(group, []);
  assert.equal(tv.classList.contains('is-empty'), false);
  assert.equal(tv.hasAttribute('title'), false);
  const counts = new Map([['', 1], ['radio', 1], ['tv', 0]]);
  pressTypeButton(group, [], counts);
  assert.equal(radio.classList.contains('is-empty'), false);
  assert.equal(tv.classList.contains('is-empty'), true);
  assert.equal(tv.getAttribute('title'), 'Nothing here yet');
  assert.equal(tv.disabled, false);
  assert.equal(tv.hasAttribute('tabindex'), false);
  pressTypeButton(group, ['tv'], counts);
  assert.equal(tv.getAttribute('aria-pressed'), 'true');
  assert.equal(tv.classList.contains('is-empty'), false);
  assert.equal(tv.hasAttribute('title'), false);
});

test('Library shell exposes local collection controls without triggering provider search', () => {
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  const oldFetch = globalThis.fetch;
  const oldUi = { ...ui };
  const oldSource = view.activeSource;
  const oldFavorites = getState().favorites;
  const oldQuery = view.query;
  const oldFilters = { ...view.personalFilters };
  const oldObserverRef = view.infiniteObserver;
  try {
    globalThis.document = { createElement: (tag) => new Element('', tag), createDocumentFragment: () => new Element('', 'fragment') };
    globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = () => { assert.fail('Local collection filtering must not fetch'); };
    getState().favorites = [];
    view.activeSource = 'all';
    view.query = 'public search';
    view.personalFilters.favorites = { query: '', type: [], category: '' };
    view.personalFilters.playlists = { query: '', type: [] };
    buildShell();
    selectSource('favorites');
    assert.equal(ui.personalControls.style.display, 'flex');
    assert.equal(ui.playlistActions.style.display, 'none');
    assert.equal(ui.personalControls.classList.contains('is-playlists'), false);
    const [addUrl, titles, removed, removeAll, exportGroup] = ui.favoritesActions.children;
    assert.equal(addUrl.textContent, '+ Add URL');
    assert.equal(addUrl.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(titles, ui.favoriteTitles);
    assert.equal(removed.textContent, 'Removed');
    assert.equal(removed.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(removeAll, ui.favoritesRemoveAll);
    assert.equal(exportGroup.children[0].getAttribute('aria-label'), 'Export format');
    assert.equal(exportGroup.children[1], ui.favoritesExport);
    assert.equal(ui.searchInput.value, '');
    ui.searchInput.value = 'saved radio';
    ui.searchInput.dispatchEvent(new Event('input'));
    assert.equal(view.personalFilters.favorites.query, 'saved radio');
    assert.equal(view.query, 'public search');
    // A group of buttons, one per type, with "All" first and pressed by default.
    const typeButtons = ui.personalType.children;
    const assertPressed = (...types) => {
      for (const node of typeButtons) {
        const active = types.includes(node.getAttribute('data-type'));
        assert.equal(node.getAttribute('aria-pressed'), String(active), node.textContent);
        assert.equal(node.classList.contains('is-active'), active, node.textContent);
      }
    };
    assert.equal(ui.personalType.tagName, 'DIV');
    assert.equal(ui.personalType.getAttribute('role'), 'group');
    assert.equal(ui.personalType.getAttribute('aria-label'), 'Filter saved items by media type');
    assert.deepEqual(typeButtons.map((node) => [node.tagName, node.getAttribute('type'), node.getAttribute('data-type'), node.textContent]), [
      ['BUTTON', 'button', '', 'All'], ['BUTTON', 'button', 'radio', 'Radio'], ['BUTTON', 'button', 'tv', 'TV'],
      ['BUTTON', 'button', 'audio', 'Audio'], ['BUTTON', 'button', 'video', 'Video'], ['BUTTON', 'button', 'web', 'Web'],
    ]);
    assertPressed('');
    assert.equal(typeButtons[1].getAttribute('title'), 'Nothing here yet');
    const clickType = (type) => typeButtons.find((node) => node.getAttribute('data-type') === type)
      .dispatchEvent(new Event('click'));
    clickType('radio');
    assertPressed('radio');
    assert.equal(typeButtons[1].classList.contains('is-empty'), false);
    clickType('audio');
    assertPressed('radio', 'audio');
    clickType('tv');
    assertPressed('radio', 'tv', 'audio');
    clickType('video');
    assertPressed('radio', 'tv', 'audio', 'video');
    clickType('tv');
    clickType('video');
    assertPressed('radio', 'audio');
    assert.deepEqual(view.personalFilters.favorites.type, ['radio', 'audio']);
    selectSource('playlists');
    assert.equal(ui.playlistActions.style.display, 'flex');
    assert.equal(ui.playlistRemove.disabled, true);
    assert.equal(ui.personalControls.classList.contains('is-playlists'), true);
    const [picker, imports, end] = ui.playlistActions.children;
    assert.equal(picker.className, 'playlist-action-group playlist-picker');
    assert.equal(picker.children[0], ui.playlistSelect);
    assert.equal(picker.children[1].textContent.trim(), 'Add as');
    assert.equal(picker.children[1].children[0].tagName, 'SELECT');
    assert.equal(imports.className, 'playlist-action-group');
    assert.deepEqual(imports.children.map(node => node.textContent), ['Add link', 'Import playlist']);
    assert.equal(end.className, 'playlist-action-end');
    const [manage, exporting] = end.children;
    assert.equal(manage.className, 'playlist-action-group');
    assert.deepEqual(manage.children, [ui.playlistRename, ui.playlistCover, ui.playlistClearCover, ui.playlistRemove, ui.playlistStarAll]);
    assert.equal(exporting.className, 'playlist-action-group');
    assert.equal(exporting.children.length, 2);
    assert.equal(exporting.children[0].getAttribute('aria-label'), 'Export format');
    assert.deepEqual(exporting.children[0].children.map(node => node.textContent), ['M3U8', 'PLS', 'XSPF', 'JSON', 'CSV']);
    assert.equal(exporting.children[1], ui.playlistExport);
    // My Playlists keeps its own choice.
    assertPressed('');
    clickType('tv');
    clickType('video');
    assertPressed('tv', 'video');
    assert.deepEqual(view.personalFilters.playlists.type, ['tv', 'video']);
    assert.deepEqual(view.personalFilters.favorites.type, ['radio', 'audio']);
    const allNodes = (node) => [node, ...node.children.flatMap(allNodes)];
    const addLink = allNodes(ui.playlistActions).find((node) => node.textContent === 'Add link');
    const cancel = allNodes(ui.playlistActions).find((node) => node.textContent === 'Cancel');
    assert.equal(ui.playlistLinkForm.hidden, true);
    addLink.dispatchEvent(new Event('click'));
    assert.equal(ui.playlistLinkForm.hidden, false);
    assert.equal(addLink.getAttribute('aria-expanded'), 'true');
    const url = allNodes(ui.playlistLinkForm).find((node) => node.getAttribute('type') === 'url');
    assert.ok(url.hasAttribute('required'));
    const kind = allNodes(ui.playlistLinkForm).find((node) => node.getAttribute('aria-label') === 'Link type');
    assert.equal(kind.value, 'stream');
    assert.deepEqual(kind.children.map((node) => node.textContent), ['Single channel', 'Online playlist']);
    cancel.dispatchEvent(new Event('click'));
    assert.equal(ui.playlistLinkForm.hidden, true);
    selectSource('favorites');
    assertPressed('radio', 'audio');
    assert.equal(ui.personalControls.classList.contains('is-playlists'), false);
    assert.equal(ui.searchInput.value, 'saved radio');
    selectSource('playlists');
    assertPressed('tv', 'video');
    clickType('');
    assert.deepEqual(view.personalFilters.playlists.type, []);
    assertPressed('');
    clickType('radio');
    clickType('radio');
    assert.deepEqual(view.personalFilters.playlists.type, []);
    assertPressed('');

    view.personalFilters.favorites.type = 'audio';
    selectSource('favorites');
    assertPressed('audio');
    clickType('radio');
    assert.deepEqual(view.personalFilters.favorites.type, ['radio', 'audio']);
    assertPressed('radio', 'audio');
  } finally {
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    view.infiniteObserver = oldObserverRef;
    getState().favorites = oldFavorites;
    view.activeSource = oldSource; view.query = oldQuery;
    Object.assign(view.personalFilters, oldFilters);
    Object.assign(ui, oldUi);
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
    globalThis.fetch = oldFetch;
  }
});

test('the media type buttons wrap instead of squashing in a narrow Library', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  assert.match(css, /\.chip \{\s*appearance: none;/);
  assert.match(css, /\.personal-controls select \{\s*background-image: linear-gradient/);
  assert.match(css, /\.chip:hover:where\(:not\(:disabled\)\) \{[^}]*border-color: var\(--border-strong\);/);
  assert.match(css, /\.personal-type \{ display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; max-width: 100%; \}/);
  const controls = await readFile(new URL('../src/modes/library/personal-controls.js', import.meta.url), 'utf8');
  assert.doesNotMatch(controls, /'All media'/);
});

test('playlist groups stay together and the trailing actions wrap to the Favorites edge', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8');
  assert.match(css, /\.playlist-action-group \{ flex: none; white-space: nowrap; \}/);
  assert.match(css, /\.playlist-picker > select \{[^}]*max-width: 148px;/);
  assert.match(css, /\.playlist-action-end \{\s*flex-wrap: wrap;\s*justify-content: flex-end;\s*margin-left: auto;/);
  assert.match(css, /\.favorites-actions \{[^}]*flex-wrap: wrap;[^}]*gap: 8px;[^}]*margin-left: auto;/);
});

test('All Sources exposes uniform media-type chips and A-Z sort without Favorites actions', async () => {
  const { filteredItemsForCurrentView } = await import('../src/modes/library/render.js');
  const { renderedIds } = await import('../src/modes/library/state.js');
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  const oldFetch = globalThis.fetch;
  const oldUi = { ...ui };
  const oldSource = view.activeSource;
  const oldItems = view.items;
  const oldFilters = { ...view.filters, types: [...(view.filters.types || [])] };
  const oldObserverRef = view.infiniteObserver;
  const oldLastQuery = view.lastQuery;
  const oldQuery = view.query;
  try {
    const makeNode = (tag) => {
      const node = new Element('', tag);
      Object.defineProperty(node, 'childNodes', { get() { return this.children; } });
      return node;
    };
    globalThis.document = { createElement: makeNode, createDocumentFragment: () => makeNode('fragment') };
    globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = () => { assert.fail('Browse filter clicks must not fetch'); };
    renderedIds.clear();
    view.activeSource = 'all';
    view.query = '';
    view.lastQuery = '';
    view.filters = { type: '', types: [], sort: 'default', country: '', language: '', yearMin: null, yearMax: null };
    view.items = [
      { id: 'r1', source: 'radio-browser', type: 'radio', title: 'Zulu Radio' },
      { id: 't1', source: 'iptv-org', type: 'tv', title: 'Alpha TV' },
      { id: 'a1', source: 'librivox', type: 'audio', title: 'Beta Audio' },
      { id: 'v1', source: 'internet-archive', type: 'video', title: 'Gamma Video' },
    ];
    view.catalogRevision += 1;
    buildShell();

    assert.equal(ui.browseControls.style.display, 'flex');
    assert.equal(ui.personalControls.style.display, 'none');
    assert.deepEqual(ui.browseType.children.map((node) => node.textContent), ['All', 'Radio', 'TV', 'Audio', 'Video']);
    assert.deepEqual(
      ui.browseSort.children.filter((n) => n.tagName === 'BUTTON').map((n) => n.textContent),
      ['Default', 'A\u2013Z'],
    );

    // Multi-select Radio + Video on All Sources
    ui.browseType.children.find((n) => n.getAttribute('data-type') === 'radio').dispatchEvent(new Event('click'));
    ui.browseType.children.find((n) => n.getAttribute('data-type') === 'video').dispatchEvent(new Event('click'));
    assert.deepEqual(view.filters.types, ['radio', 'video']);
    assert.deepEqual(filteredItemsForCurrentView().map((i) => i.id), ['r1', 'v1']);

    // Sort A-Z orders Gamma Video before Zulu Radio
    ui.browseSort.children.find((n) => n.getAttribute('data-sort') === 'name').dispatchEvent(new Event('click'));
    assert.equal(view.filters.sort, 'name');
    assert.deepEqual(filteredItemsForCurrentView().map((i) => i.id), ['v1', 'r1']);

    // Sidebar type:* tab hides redundant type chips while keeping Sort visible
    selectSource('type:radio');
    assert.equal(ui.browseControls.style.display, 'flex');
    assert.equal(ui.browseType.style.display, 'none');

    // Favorites hides browseControls and shows personalControls
    selectSource('favorites');
    assert.equal(ui.browseControls.style.display, 'none');
    assert.equal(ui.personalControls.style.display, 'flex');
    assert.equal(ui.chipsHost.style.display, 'none');
  } finally {
    renderedIds.clear();
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    view.infiniteObserver = oldObserverRef;
    view.activeSource = oldSource;
    view.items = oldItems;
    view.filters = oldFilters;
    view.lastQuery = oldLastQuery;
    view.query = oldQuery;
    view.catalogRevision += 1;
    Object.assign(ui, oldUi);
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
    globalThis.fetch = oldFetch;
  }
});

test('catalog country/language/year filters never hide My Playlists or Favorites, and Clear filters recovers empty views', async () => {
  const { itemPassesFilters } = await import('../src/modes/library/filter.js');
  const { addPlaylistLink } = await import('../src/lib/playlists.js');
  const { renderResults, clearLibraryFilters } = await import('../src/modes/library/render.js');
  const { pauseCatalogWork } = await import('../src/modes/library/chain.js');
  const { renderedIds } = await import('../src/modes/library/state.js');
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  const oldFetch = globalThis.fetch;
  const oldUi = { ...ui };
  const oldSource = view.activeSource;
  const oldItems = view.items;
  const oldPlaylistId = view.playlistId;
  const oldFilters = { ...view.filters };
  const oldPersonal = {
    favorites: { ...view.personalFilters.favorites },
    playlists: { ...view.personalFilters.playlists },
  };
  const oldQuery = view.query;
  const oldLastQuery = view.lastQuery;
  const oldObserverRef = view.infiniteObserver;
  try {
    globalThis.document = {
      createElement: (tag) => new Element('', tag),
      createDocumentFragment: () => new Element('', 'fragment'),
      createTextNode: (text) => new Element('', '#text', text),
    };
    globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, data: { playlists: [] } }) });
    renderedIds.clear();
    view.activeSource = 'all';
    view.items = [{ id: 'seed', source: 'radio-browser', type: 'radio', title: 'Seed' }];
    view.query = '';
    view.lastQuery = '';
    view.playlistId = '';
    view.filters = { type: '', types: [], sort: 'default', country: 'US', language: 'en', yearMin: 2020, yearMax: 2025 };
    view.personalFilters.playlists = { query: '', type: [] };
    view.personalFilters.favorites = { query: '', type: [], category: '' };
    buildShell();

    // Year inputs use text/numeric mode rather than type=number so scroll wheels cannot silently set a year filter.
    assert.equal(ui.yearMinInput.getAttribute('type'), 'text');
    assert.equal(ui.yearMinInput.getAttribute('inputmode'), 'numeric');
    assert.equal(ui.yearMaxInput.getAttribute('type'), 'text');
    assert.equal(ui.yearMaxInput.getAttribute('inputmode'), 'numeric');

    const playlistChannel = { id: 'pl:1', source: 'playlist', type: 'tv', title: 'WatchFree News', country: '', language: '', year: null };
    // Catalog filters still filter All Sources items lacking country/language/year.
    assert.equal(itemPassesFilters({ ...playlistChannel, source: 'iptv-org' }), false);

    // Switching to My Playlists hides catalog filter chips and ignores catalog country/language/year filters.
    selectSource('playlists');
    assert.equal(ui.chipsHost.style.display, 'none');
    assert.equal(itemPassesFilters(playlistChannel), true);

    // Search event clears personal query cleanly.
    ui.searchInput.value = 'no-such-channel';
    ui.searchInput.dispatchEvent(new Event('input'));
    assert.equal(view.personalFilters.playlists.query, 'no-such-channel');
    renderResults();
    const empty = ui.resultsHost.children.find((node) => node.className === 'empty-state');
    assert.ok(empty, 'empty state rendered');
    const clearBtn = empty.children.find((node) => node.tagName === 'BUTTON' && node.textContent === 'Clear filters');
    assert.ok(clearBtn, 'Clear filters button rendered when filters are active');

    // A playlist that exists, so choosing it survives syncPersonalControls().
    await addPlaylistLink({ url: 'https://example.org/list-a.m3u8', name: 'List A' }, async (path) => (
      path === '/api/v1/playlists'
        ? { playlists: [] }
        : { playlist: { id: 'list-a', name: 'List A', items: [], skipped: 0, duplicates: 0 } }
    ));

    // Clear filters on a filtered playlist clears its search and type and stays
    // inside that playlist; only a second click returns to All playlists.
    view.personalFilters.playlists.type = ['tv'];
    view.playlistId = 'list-a';
    clearLibraryFilters();
    assert.equal(view.personalFilters.playlists.query, '');
    assert.deepEqual(view.personalFilters.playlists.type, []);
    assert.equal(view.playlistId, 'list-a');
    assert.equal(ui.searchInput.value, '');
    assert.equal(ui.playlistSelect.value, 'list-a');
    // Search text alone also counts as a filter to clear first.
    view.personalFilters.playlists.query = 'news';
    clearLibraryFilters();
    assert.equal(view.personalFilters.playlists.query, '');
    assert.equal(view.playlistId, 'list-a');
    clearLibraryFilters();
    assert.equal(view.playlistId, '');
    assert.equal(ui.playlistSelect.value, '');

    // Direct search-event clear (native search clear button) also syncs personal query.
    ui.searchInput.value = 'abc';
    ui.searchInput.dispatchEvent(new Event('input'));
    assert.equal(view.personalFilters.playlists.query, 'abc');
    ui.searchInput.value = '';
    ui.searchInput.dispatchEvent(new Event('search'));
    assert.equal(view.personalFilters.playlists.query, '');

    // Switching to Favorites also ignores catalog country/language/year filters.
    selectSource('favorites');
    assert.equal(ui.chipsHost.style.display, 'none');
    assert.equal(itemPassesFilters(playlistChannel), true);

    // Returning to All Sources restores catalog filter chips visibility.
    selectSource('all');
    assert.equal(ui.chipsHost.style.display, '');
  } finally {
    pauseCatalogWork();
    renderedIds.clear();
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    view.infiniteObserver = oldObserverRef;
    view.activeSource = oldSource;
    view.items = oldItems;
    view.playlistId = oldPlaylistId;
    view.filters = oldFilters;
    view.personalFilters.favorites = oldPersonal.favorites;
    view.personalFilters.playlists = oldPersonal.playlists;
    view.query = oldQuery;
    view.lastQuery = oldLastQuery;
    Object.assign(ui, oldUi);
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
    globalThis.fetch = oldFetch;
  }
});

test('a year filter applies only as a whole four-digit year, or when emptied', async () => {
  const { renderedIds } = await import('../src/modes/library/state.js');
  const { pauseCatalogWork } = await import('../src/modes/library/chain.js');
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  const oldFetch = globalThis.fetch;
  const oldUi = { ...ui };
  const oldSource = view.activeSource;
  const oldItems = view.items;
  const oldFilters = { ...view.filters };
  const oldQuery = view.query;
  const oldLastQuery = view.lastQuery;
  const oldObserverRef = view.infiniteObserver;
  try {
    globalThis.document = {
      createElement: (tag) => new Element('', tag),
      createDocumentFragment: () => new Element('', 'fragment'),
      createTextNode: (text) => new Element('', '#text', text),
    };
    globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = () => { assert.fail('Year filters must not fetch'); };
    renderedIds.clear();
    view.activeSource = 'all';
    view.items = [];
    view.query = '';
    view.lastQuery = '';
    view.filters = { type: '', types: [], sort: 'default', country: '', language: '', yearMin: null, yearMax: null };
    buildShell();
    const type = (input, text) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };

    // Typing 1990 passes through 1, 19 and 199, which are not years to filter by.
    for (const partial of ['1', '19', '199']) {
      type(ui.yearMinInput, partial);
      assert.equal(view.filters.yearMin, null, `${partial} is not applied`);
    }
    type(ui.yearMinInput, '1990');
    assert.equal(view.filters.yearMin, 1990);
    // Editing a year leaves the applied one until a whole year or nothing is typed.
    type(ui.yearMinInput, '199');
    assert.equal(view.filters.yearMin, 1990);
    type(ui.yearMinInput, '');
    assert.equal(view.filters.yearMin, null);
    // Non-digits are removed from the box and a short remainder is not applied.
    type(ui.yearMinInput, '19a9');
    assert.equal(ui.yearMinInput.value, '199');
    assert.equal(view.filters.yearMin, null);

    for (const partial of ['2', '20', '202']) {
      type(ui.yearMaxInput, partial);
      assert.equal(view.filters.yearMax, null, `${partial} is not applied`);
    }
    type(ui.yearMaxInput, '2025');
    assert.equal(view.filters.yearMax, 2025);
    type(ui.yearMaxInput, '');
    assert.equal(view.filters.yearMax, null);
  } finally {
    pauseCatalogWork();
    renderedIds.clear();
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    view.infiniteObserver = oldObserverRef;
    view.activeSource = oldSource;
    view.items = oldItems;
    view.filters = oldFilters;
    view.query = oldQuery;
    view.lastQuery = oldLastQuery;
    Object.assign(ui, oldUi);
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
    globalThis.fetch = oldFetch;
  }
});

test('the playing mark moves by touching only the cards that change', async () => {
  const { markPlayingCard } = await import('../src/modes/library/render.js');
  const oldHost = ui.resultsHost;
  try {
    const cards = ['a', 'b', 'c', 'd'].map((id) => {
      const node = new Element('', 'article');
      node.dataset.id = id;
      return node;
    });
    let touched = 0;
    for (const card of cards) {
      const { add, remove, toggle } = card.classList;
      card.classList.add = (...names) => { touched += 1; add.apply(card.classList, names); };
      card.classList.remove = (...names) => { touched += 1; remove.apply(card.classList, names); };
      card.classList.toggle = (...args) => { touched += 1; return toggle.apply(card.classList, args); };
    }
    const host = new Element('', 'div');
    host.children = cards;
    // A browser answers this selector from its own index of the marked cards.
    host.querySelectorAll = (selector) => {
      assert.equal(selector, '.card.is-playing');
      return cards.filter((card) => card.classList.contains('is-playing'));
    };
    ui.resultsHost = host;
    const playing = () => cards.filter((card) => card.classList.contains('is-playing')).map((card) => card.dataset.id);

    markPlayingCard('b');
    assert.deepEqual(playing(), ['b']);
    // The same card again changes nothing on the others.
    touched = 0;
    markPlayingCard('b');
    assert.deepEqual(playing(), ['b']);
    assert.ok(touched <= 1, `only the marked card is looked at, saw ${touched} class changes`);
    touched = 0;
    markPlayingCard('d');
    assert.deepEqual(playing(), ['d']);
    assert.ok(touched <= 2, `the old and the new card change, saw ${touched} class changes`);
    markPlayingCard('missing');
    assert.deepEqual(playing(), []);
    markPlayingCard('c');
    markPlayingCard(null);
    assert.deepEqual(playing(), []);
  } finally {
    ui.resultsHost = oldHost;
  }
});
