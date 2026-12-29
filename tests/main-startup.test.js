import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMediaDom } from './helpers/fake-dom.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { emit, getState, normalizeSettings, saveSettings, setMode, setShowExplicitContent } from '../src/lib/state.js';
import { applyLayoutPreset, BUILTIN_TAB_IDS } from '../src/lib/layout-config.js';
import { locateLabel } from '../src/lib/player-locate.js';
import { loadPlaylists, playlistImportId, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { bindPlayerActions, playerActions } from '../src/lib/player-actions.js';
import { getPlaybackActionCount, getPlaybackSelectionGeneration, playItem } from '../src/lib/player.js';
import { setOpenBrowserHandler } from '../src/lib/browser-client.js';
import { refreshMpvStatus, resetMpvClientForTests } from '../src/lib/mpv-client.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { createLayoutEditor } from '../src/lib/layout-editor.js';
import { catalogScheduler } from '../src/lib/catalog-scheduler.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { computerSessionPlaylists, resetComputerSessionPlaylistsForTests } from '../src/lib/computer-session-playlists.js';
import { setTunerBandReader } from '../src/lib/tuner-band.js';
import { SOURCE_IDS } from '../src/lib/sources.js';
import { importLocalPlaylist } from '../src/modes/library/personal-controls.js';
import { playLibraryItem } from '../src/modes/library/computer.js';
import { hasPendingCatalogQuery, runSearch } from '../src/modes/library/chain.js';
import { showFavorites, showMyPlaylists } from '../src/modes/library/index.js';
import { renderResults } from '../src/modes/library/render.js';
import { openDetail } from '../src/modes/library/detail.js';
import { buildShell } from '../src/modes/library/shell.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';

async function startup(t, { idle = true, defer = true } = {}) {
  const dom = createMediaDom(t);
  const { doc, win } = dom;
  const globals = {
    window: win, document: doc, IntersectionObserver: class { observe() {} disconnect() {} },
    requestIdleCallback: idle ? t.mock.fn(() => 42) : undefined,
    cancelIdleCallback: t.mock.fn(),
  };
  const before = Object.fromEntries(Object.keys(globals).map(key => [key, globalThis[key]]));
  Object.assign(globalThis, globals);
  t.after(() => {
    if (!defer) setMode('about');
    Object.assign(globalThis, before);
  });
  const main = await import('../src/main.js');
  const ensure = t.mock.method(computerLibrary, 'ensureComputerLibrary', () => {});
  if (defer) main.deferComputerLibrary();
  assert.equal(ensure.mock.callCount(), 0);
  return { ...dom, main, ensure, run: globals.requestIdleCallback?.mock.calls[0]?.arguments[0],
    idle: globals.requestIdleCallback, cancel: globals.cancelIdleCallback };
}

async function app(t, uiLayout = applyLayoutPreset('media-center')) {
  const env = await startup(t, { defer: false });
  const { host, doc, win } = env;
  const state = getState();
  const previous = { ...state };
  const enabledSources = Object.fromEntries(SOURCE_IDS.map(id => [id, false]));
  state.settings = normalizeSettings({ uiLayout, enabledSources });
  state.favorites = [];
  // Match how the real grid clears cards and inserts a fragment's children.
  const create = doc.createElement;
  doc.createElement = tag => {
    const el = create(tag);
    const append = el.appendChild;
    el.appendChild = child => child.tagName === 'FRAGMENT' ? el.append(...child.children) : append.call(el, child);
    if (tag === 'article') {
      el.scrollIntoView = () => {};
      const set = el.setAttribute;
      el.setAttribute = (name, value) => {
        if (name === 'data-id') el.dataset.id = String(value);
        set.call(el, name, value);
      };
    }
    return Object.defineProperty(el, 'innerHTML', {
      get() { return this.html || ''; },
      set(html) { this.replaceChildren(); this.html = html; },
    });
  };
  const nav = doc.createElement('nav');
  for (const mode of BUILTIN_TAB_IDS) {
    const button = doc.createElement('button');
    button.className = 'mode-btn';
    button.dataset.mode = mode;
    nav.append(button);
  }
  doc.body.append(nav);
  doc.getElementById = id => ({ app: doc.body, 'view-host': host, 'modes-nav': nav })[id];
  doc.createTextNode = text => Object.assign(doc.createElement('#text'), { textContent: text });
  doc.createDocumentFragment = () => {
    const fragment = doc.createElement('fragment');
    fragment.childNodes = fragment.children;
    return fragment;
  };
  win.IntersectionObserver = globalThis.IntersectionObserver;
  t.mock.method(computerLibrary, 'openComputerLibrary', () => {});
  t.mock.method(computerLibrary, 'refreshAvailability', () => {});
  await loadPlaylists(async () => ({ playlists: [] }));
  t.after(async () => {
    Object.assign(state, previous);
    await resetPlaylistCacheForTests();
    resetComputerSessionPlaylistsForTests();
  });
  return { ...env, state, nav };
}

test('the first Library mount on Favorites consumes the idle request and waits for the full local queue', async t => {
  const { state, main, ensure, idle, cancel } = await app(t, applyLayoutPreset('default'));
  state.settings.favoritesSort = 'name';
  const entries = ['Zulu', 'Alpha'].map(id => ({ id, title: id, kind: 'audio', duration: 130, ext: 'mp3' }));
  state.favorites = entries.map(makeComputerItem);
  const snapshot = computerLibrary.getComputerLibrary();
  const before = { ...snapshot };
  const actions = playerActions;
  const play = t.mock.fn();
  bindPlayerActions({ playItem: play });
  t.after(() => { Object.assign(snapshot, before); bindPlayerActions(actions); });
  const ready = Promise.withResolvers();
  ensure.mock.mockImplementation(() => ready.promise);
  main.setMode('library');
  assert.equal(view.activeSource, 'favorites');
  assert.equal(ensure.mock.callCount(), 1);
  assert.deepEqual(cancel.mock.calls[0].arguments, [42]);
  idle.mock.calls[0].arguments[0]();
  assert.equal(ensure.mock.callCount(), 1);
  const first = playLibraryItem(state.favorites[0]);
  const playing = playLibraryItem(state.favorites[1]);
  assert.equal(play.mock.callCount(), 0);
  Object.assign(snapshot, { loaded: true, items: entries });
  ready.resolve();
  await Promise.all([first, playing]);
  assert.equal(play.mock.callCount(), 1);
  const { computerQueue } = play.mock.calls[0].arguments[1];
  assert.deepEqual(computerQueue.entries, entries.toReversed());
  assert.equal(computerQueue.index, 0);
});

for (const next of ['Browser bookmark', 'pending MPV video']) {
  test('a cold local favorite yields to a newer ' + next, async t => {
    const { state, main, ensure } = await app(t, applyLayoutPreset('default'));
    const song = { id: 'song', title: 'Song', kind: 'audio', ext: 'mp3' };
    const snapshot = computerLibrary.getComputerLibrary();
    const before = { ...snapshot };
    const actions = playerActions;
    const local = t.mock.fn();
    const open = t.mock.fn();
    bindPlayerActions({ playItem: local });
    setOpenBrowserHandler(open);
    t.after(() => {
      Object.assign(snapshot, before);
      bindPlayerActions(actions);
      setOpenBrowserHandler(null);
    });
    snapshot.loaded = false;
    state.favorites = [makeComputerItem(song)];
    main.setMode('library');
    selectSource('favorites');
    const ready = Promise.withResolvers();
    ensure.mock.mockImplementation(() => ready.promise);
    const waiting = playLibraryItem(state.favorites[0]);
    const count = getPlaybackActionCount();
    const selection = getPlaybackSelectionGeneration();
    const bookmark = { id: 'web', source: 'browser', stream_url: 'https://example.test/' };
    if (next === 'Browser bookmark') {
      const opening = playItem(bookmark);
      assert.ok(getPlaybackSelectionGeneration() > selection);
      await opening;
      assert.equal(open.mock.calls[0].arguments[0], bookmark.stream_url);
    } else {
      state.settings.useMpvForLocalVideo = true;
      const status = Promise.withResolvers();
      const refresh = refreshMpvStatus({ fetchImpl: async path => Response.json({ ok: true,
        data: path === '/api/v1/session' ? { token: 'test' } : await status.promise }) });
      const video = makeComputerItem({ id: 'a'.repeat(24), title: 'Film', kind: 'video', ext: 'mkv' });
      const playing = playItem(video);
      t.after(async () => {
        // Supersede the pending decision before any native playback can start.
        await playItem(bookmark);
        status.resolve({ state: 'ready', embedded_supported: true });
        await Promise.all([refresh, playing]);
        resetMpvClientForTests();
        resetControlSession();
      });
      assert.ok(getPlaybackSelectionGeneration() > selection);
      assert.equal(getState().startingVideoId, video.id);
    }
    assert.equal(getPlaybackActionCount(), count);
    Object.assign(snapshot, { loaded: true, items: [song] });
    ready.resolve();
    await waiting;
    assert.equal(local.mock.callCount(), 0);
  });
}

test('a layout-only change refreshes an open local detail destination', async t => {
  const { main, state } = await app(t, { customized: true, tabs: ['library', 'movies'] });
  const snapshot = computerLibrary.getComputerLibrary();
  const before = { ...snapshot };
  t.after(() => Object.assign(snapshot, before));
  const movie = { id: 'film', title: 'Feature', kind: 'video', ext: 'mp4' };
  Object.assign(snapshot, { loaded: true, items: [movie] });
  state.favorites = [makeComputerItem(movie)];
  main.setMode('library');
  openDetail(state.favorites[0]);
  assert.match(ui.detailPanel.textContent, /Show in Movies tab/);
  state.settings = normalizeSettings({ ...state.settings, uiLayout: { customized: true, tabs: ['library', 'music'] } });
  emit('settings-change', state.settings, ['uiLayout']);
  assert.match(ui.detailPanel.textContent, /Show in Computer tab/);
  assert.doesNotMatch(ui.detailPanel.textContent, /Show in Movies tab/);
});

test('Locate opens the dedicated tab and detail for the saved stream type, even if the live type differs', async t => {
  const { main, state } = await app(t);
  const stream_url = 'https://example.test/stream';
  const station = { id: 'playlist:news', type: 'tv', source: 'playlist', title: 'News', stream_url };
  await loadPlaylists(async () => ({ playlists: [{ id: 'list', name: 'Channels', items: [station] }] }), { refresh: true });
  const playing = { id: 'live', type: 'radio', delivery: 'live', stream_url };
  assert.equal(locateLabel(state.settings, playing), 'Show in TV');
  await main.locatePlaying(playing);
  assert.equal(state.mode, 'tv');
  assert.equal(view.detailItemId, station.id);
  assert.equal(view.locatedStation.type, 'tv');
});

test('Now Playing opens hidden Library and explicit Browser visits preserve locked tabs', async t => {
  const { main, state, host, nav, storage } = await app(t);
  const saved = structuredClone(state.settings.uiLayout);
  await main.setMode('now-playing');
  const open = host.querySelector('.np-empty-btn');
  assert.ok(open, host.innerHTML);
  open.dispatchEvent(new Event('click'));
  assert.equal(state.mode, 'library');
  assert.equal(nav.children.find(el => el.dataset.mode === 'library').hidden, true);
  main.setMode('browser');
  assert.equal(state.mode, 'library');
  // Boot wires the player title through the explicit path, even for an empty URL.
  assert.match(readFileSync('src/main.js', 'utf8'), /setOpenBrowserHandler\(\(url\) => setMode\('browser', \{ url, openBrowser: true \}\)\)/);
  const pending = main.setMode('browser', { url: '', openBrowser: true });
  assert.equal(state.mode, 'browser');
  assert.equal(nav.children.find(el => el.dataset.mode === 'browser').hidden, true);
  // Leave before the Browser chunk mounts its native WebView.
  main.setMode('library');
  await pending;
  assert.deepEqual(state.settings.uiLayout, saved);
  assert.equal(storage.has('worldmedia.settings-extra.v1'), false);
});

test('leaving Library cancels pending imports before they can open a naming dialog', async t => {
  const { main, doc } = await app(t, applyLayoutPreset('default'));
  const make = doc.createElement;
  let dialogs = 0;
  doc.createElement = tag => {
    if (tag === 'dialog') dialogs++;
    return make.call(doc, tag);
  };
  for (let i = 0; i < 2; i++) {
    await main.setMode('library');
    const pending = importLocalPlaylist(new File([], 'saved.m3u'));
    main.setMode('computer');
    assert.equal(await pending, false);
  }
  assert.equal(dialogs, 0);
});

test('a committed import still moves favorites after leaving Library without changing the next selection', async t => {
  const { main, doc, state, storage } = await app(t, applyLayoutPreset('default'));
  const file = new File(['#EXTM3U\nhttps://example.org/live\n'], 'saved.m3u');
  const id = await playlistImportId(file.name);
  const playlist = type => ({ id, name: 'Saved', items: [{
    id: 'playlist:' + type, source: 'playlist', type, title: 'Live', stream_url: 'https://example.org/live',
  }] });
  await loadPlaylists(async () => ({ playlists: [playlist('tv')] }), { refresh: true });
  state.favorites = playlist('tv').items;
  await main.setMode('library');
  const create = doc.createElement;
  doc.createElement = tag => {
    const node = create(tag);
    if (tag === 'input') node.select = () => {};
    if (tag === 'dialog') {
      node.showModal = () => node.querySelector('form').dispatchEvent(new Event('submit'));
      node.close = () => node.dispatchEvent(new Event('close'));
    }
    return node;
  };
  const originalSelection = view.playlistId;
  t.after(() => { view.playlistId = originalSelection; resetControlSession(); });
  t.mock.method(globalThis, 'fetch', async path => {
    if (path === '/api/v1/session') return Response.json({ ok: true, data: { token: 'test' } });
    assert.equal(path, '/api/v1/playlists/import');
    main.setMode('computer');
    view.playlistId = 'next';
    return Response.json({ ok: true, data: { replaced: true, playlist: playlist('radio') } });
  });
  await importLocalPlaylist(file, 'radio');
  assert.equal(state.favorites[0].id, 'playlist:radio');
  assert.equal(JSON.parse(storage.get('worldmedia.favorites.v1'))[0].id, 'playlist:radio');
  assert.equal(view.playlistId, 'next');
});

test('Library slash focuses search and yields to inputs, modifiers and open dialogs', async t => {
  const { main, doc } = await app(t, applyLayoutPreset('default'));
  await main.setMode('library');
  const key = props => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: '/', ...props });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  };
  doc.body.focus();
  const find = doc.querySelector;
  doc.querySelector = selector => selector.includes('dialog[open]') ? {} : find.call(doc, selector);
  assert.equal(key(), false);
  doc.querySelector = find;
  assert.equal(key({ ctrlKey: true }), false);
  assert.equal(key(), true);
  assert.ok(doc.activeElement === ui.searchInput);
  assert.equal(key(), false);
});

test('M3U imports inherit Radio, TV or the live Tuner band and otherwise use Auto', async t => {
  const { main } = await startup(t, { defer: false });
  setTunerBandReader(() => 'tv');
  t.after(() => setTunerBandReader(null));
  for (const [mode, type] of [['radio', 'radio'], ['tv', 'tv'], ['tuner', 'tv'], ['music', ''], ['library', '']]) {
    setMode(mode);
    assert.equal(main.droppedPlaylistType(), type);
  }
});

test('prefetch warms one synchronous Computer renderer for dedicated-only and classic tabs', async t => {
  const { main, host, idle, state, doc } = await app(t, applyLayoutPreset('local-hifi'));
  // A hidden classic Computer button must not exclude the dedicated tabs' chunk.
  const find = doc.querySelector;
  doc.querySelector = selector => selector === '.mode-btn[data-mode="computer"]' ? { hidden: true } : find(selector);
  main.prefetchTabs();
  doc.querySelector = find;
  idle.mock.calls[0].arguments[0]();
  await import('../src/modes/computer.js');
  await new Promise(setImmediate);
  const visit = mode => {
    main.setMode(mode);
    assert.doesNotMatch(host.innerHTML, /Loading/);
    assert.equal(host.querySelector('.computer-root').dataset.surfaceMode, mode);
  };
  visit('movies');
  state.settings = normalizeSettings({ uiLayout: { customized: true, tabs: ['computer', 'movies'] } });
  visit('computer');
  visit('movies');
});

test('Radio retries a search interrupted by Music once, preserving active and completed searches', async t => {
  const { main, state } = await app(t);
  state.settings.enabledSources['radio-browser'] = true;
  const station = { id: 'radio:1', title: 'News', source: 'radio-browser', type: 'radio' };
  const searches = [];
  t.mock.method(catalogScheduler, 'enqueue', async ({ key, signal }) => {
    if (key.startsWith('snapshot:')) return { supported: false };
    if (key.startsWith('browse:')) return { items: [station], exhausted: true };
    const request = Promise.withResolvers();
    searches.push({ key, signal, ...request });
    signal.addEventListener('abort', () => request.reject(signal.reason), { once: true });
    return request.promise;
  });
  main.setMode('radio');
  await new Promise(setImmediate);
  assert.ok(view.items.length > 0);
  view.query = 'sports';
  const first = runSearch();
  await new Promise(setImmediate);
  assert.equal(searches.length, 1);
  await main.setMode('music');
  await first;
  assert.equal(searches[0].signal.aborted, true);
  main.setMode('radio');
  await new Promise(setImmediate);
  assert.equal(ui.searchInput.value, 'sports');
  assert.equal(searches.length, 2);
  assert.match(searches[1].key, /:sports$/);
  showFavorites();
  main.setMode('library');
  assert.equal(view.activeSource, 'favorites');
  main.setMode('radio');
  await new Promise(setImmediate);
  assert.equal(searches[1].signal.aborted, false);
  assert.equal(searches.length, 2);
  searches[1].resolve([]);
  await new Promise(setImmediate);
  await main.setMode('music');
  main.setMode('radio');
  await new Promise(setImmediate);
  assert.equal(searches.length, 2);
});

// Keep the real scheduler, including cancellation and provider cooldowns.
// Substitute only the work that would otherwise contact a provider.
async function catalogProviders(t, mode, sources, search) {
  const { main, state } = await app(t);
  const enqueue = catalogScheduler.enqueue.bind(catalogScheduler);
  const jobs = [];
  t.mock.method(catalogScheduler, 'enqueue', job => {
    if (job.key.startsWith('snapshot:')) return Promise.resolve({ supported: false });
    if (job.key.startsWith('browse:')) return Promise.resolve({ items: [], exhausted: true });
    jobs.push(job);
    return enqueue({ ...job, task: search });
  });
  const enable = id => {
    state.settings.enabledSources[id] = true;
    emit('settings-change', state.settings, ['enabledSources']);
  };
  main.setMode(mode);
  view.query = '';
  await runSearch();
  for (const id of sources) enable(id);
  await new Promise(setImmediate);
  view.query = 'sports';
  return { main, jobs, enable };
}

test('Radio resumes just the provider enabled after the main search finished', async t => {
  const starts = [];
  const { main, enable } = await catalogProviders(t, 'radio', ['iptv-org'], ({ sourceId, signal }) => {
    starts.push({ sourceId, signal });
    if (sourceId === 'radio-browser' && starts.length === 2) {
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
    return [];
  });
  await runSearch();
  enable('radio-browser');
  await new Promise(setImmediate);
  assert.deepEqual(starts.map(job => job.sourceId), ['iptv-org', 'radio-browser']);
  await main.setMode('music');
  assert.equal(starts[1].signal.aborted, true);
  assert.equal(hasPendingCatalogQuery(), true);
  main.setMode('radio');
  await new Promise(setImmediate);
  assert.equal(ui.searchInput.value, 'sports');
  assert.deepEqual(starts.map(job => job.sourceId), ['iptv-org', 'radio-browser', 'radio-browser']);
  await main.setMode('music');
  assert.equal(hasPendingCatalogQuery(), false);
});

test('TV reuses the content refresh for an IPTV search interrupted by Music', async t => {
  const { main, jobs } = await catalogProviders(t, 'tv', ['iptv-org'], ({ key, signal }) => {
    if (key.startsWith('content-search:')) return [];
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  // Persist the fixture's layout and providers before changing Settings.
  const { uiLayout, enabledSources } = getState().settings;
  saveSettings({ uiLayout, enabledSources });
  const first = runSearch();
  await new Promise(setImmediate);
  assert.equal(jobs.length, 1);
  assert.match(jobs[0].key, /^search:\d+:sports$/);
  await main.setMode('music');
  await first;
  assert.equal(jobs[0].signal.aborted, true);
  assert.equal(hasPendingCatalogQuery(), true);

  setShowExplicitContent(true);
  main.setMode('tv');
  await new Promise(setImmediate);
  assert.equal(getState().mode, 'tv');
  assert.equal(ui.searchInput.value, 'sports');
  const replacements = jobs.slice(1).filter(job => job.sourceId === 'iptv-org');
  assert.deepEqual(replacements.map(job => job.key), [`content-search:${view.searchGen}:sports`]);
  assert.equal(replacements[0].signal.aborted, false);
  assert.equal(hasPendingCatalogQuery(), false);
});

test('Radio requeues an interrupted search behind the remaining provider cooldown', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const id = 'radio-browser';
  t.after(() => catalogScheduler.resetSource(id));
  const starts = [];
  const { main, jobs } = await catalogProviders(t, 'radio', [id], ({ key }) => { starts.push(key); return []; });
  // Ordinary backoff queues the search. A subsequent Retry-After lets
  // the main search finish its wait while the job is still queued.
  catalogScheduler.setCooldown(id, 200);
  const first = runSearch();
  await new Promise(setImmediate);
  assert.equal(jobs.length, 1);
  assert.equal(catalogScheduler.stats().pending, 1);
  catalogScheduler.setCooldown(id, 3000, { declared: true });
  t.mock.timers.tick(500);
  await first;
  assert.equal(starts.length, 0);
  for (let visit = 0; visit < 2; visit++) {
    await main.setMode('music');
    assert.equal(jobs[visit].signal.aborted, true);
    assert.equal(catalogScheduler.stats().pending, 0);
    assert.equal(hasPendingCatalogQuery(), true);
    main.setMode('radio');
    await new Promise(setImmediate);
    assert.equal(catalogScheduler.stats().pending, 1);
    assert.equal(view.sourceStatus.get(id).state, 'rate-limited');
  }
  assert.equal(catalogScheduler.declaredCooldownRemainingMs(id), 2500);
  t.mock.timers.tick(2499);
  await new Promise(setImmediate);
  assert.equal(starts.length, 0);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(starts.length, 1);
  assert.match(starts[0], /:sports$/);
  await main.setMode('music');
  assert.equal(hasPendingCatalogQuery(), false);
});

for (const source of ['favorites', 'playlists']) {
  test('a Radio search leaves the ' + source + ' card window and scroll position intact', async t => {
    const { main, state } = await app(t);
    const items = Array.from({ length: 410 }, (_, i) => ({
      id: 'saved:' + i, source: 'playlist', title: 'Station ' + i, type: 'radio',
    }));
    main.setMode('radio');
    view.query = '';
    await runSearch();
    if (source === 'favorites') {
      state.favorites = items;
      showFavorites();
    } else {
      await loadPlaylists(async () => ({ playlists: [{ id: 'list', name: 'Stations', items }] }), { refresh: true });
      view.playlistId = 'list';
      showMyPlaylists();
    }
    main.setMode('library');
    view.renderStart = 100;
    renderResults();
    ui.resultsHost.parentNode.scrollTop = 375;
    assert.equal(ui.resultsHost.children[0].dataset.id, items[100].id);
    main.setMode('radio');
    view.query = 'sports';
    await runSearch();
    main.setMode('library');
    assert.equal(view.lastQuery, 'sports');
    assert.equal(view.activeSource, source);
    assert.equal(view.renderStart, 100);
    assert.equal(ui.resultsHost.children[0].dataset.id, items[100].id);
    assert.equal(ui.resultsHost.parentNode.scrollTop, 375);
  });
}

test('Escape dismisses a layout menu without clearing the selected Favorites cards', async t => {
  const { main, state, doc, nav } = await app(t, applyLayoutPreset('default'));
  state.settings.favoritesSort = 'manual';
  state.favorites = ['one', 'two'].map(id => ({ id, source: 'radio-browser', title: id, type: 'radio' }));
  main.setMode('library');
  selectSource('favorites');
  const cards = [...ui.resultsHost.children];
  assert.equal(cards.length, 2);
  for (const card of cards) card.__open.dispatchEvent(Object.assign(new Event('click'), { ctrlKey: true }));
  assert.equal(ui.favoriteSelectionCount.textContent, '2 selected');
  assert.ok(cards.every(card => card.getAttribute('aria-selected') === 'true'));
  const editor = createLayoutEditor({ doc, getState, onEditingChange() {} });
  editor.openContextMenu({ target: nav.children[0] });
  const menu = doc.querySelector('.layout-context-menu');
  // The fake DOM dispatches each listener phase separately.
  const escape = target => Object.defineProperty(Object.assign(new Event('keydown', { cancelable: true }),
    { key: 'Escape' }), 'target', { value: target });
  const event = escape(menu.querySelector('button'));
  doc.dispatchEvent(event);
  menu.dispatchEvent(event);
  assert.equal(editor.panelOpen, false);
  assert.equal(event.defaultPrevented, true);
  assert.equal(ui.favoriteSelectionCount.textContent, '2 selected');
  assert.ok(cards.every(card => card.getAttribute('aria-selected') === 'true'));
  doc.dispatchEvent(escape(cards[0].__open));
  assert.equal(ui.favoriteSelection.hidden, true);
});

test('a drop waits for the index before assigning persistent IDs to recognized files', async t => {
  const { main, ensure } = await app(t);
  const ready = Promise.withResolvers();
  ensure.mock.mockImplementation(() => ready.promise);
  const snapshot = { ...computerLibrary.getComputerLibrary() };
  t.mock.method(computerLibrary, 'getComputerLibrary', () => snapshot);
  const pending = main.openDroppedPlaylist([{ name: 'song.mp3', path: 'D:/Media/song.mp3' }], 0);
  assert.equal(ensure.mock.callCount(), 1);
  assert.equal(computerSessionPlaylists().length, 0);
  Object.assign(snapshot, { loaded: true, folders: [{ id: 'root', path: 'D:/Media' }],
    items: [{ id: 'indexed', kind: 'audio', folder: 'root', rel: 'song.mp3', title: 'Song' }] });
  ready.resolve();
  await pending;
  assert.equal(computerSessionPlaylists()[0].items[0].ref, 'indexed');
  ensure.mock.mockImplementation(async () => { throw new Error('offline'); });
  const warn = t.mock.method(console, 'warn', () => {});
  await main.openDroppedPlaylist([{ name: 'new.mp3' }], 0);
  assert.match(computerSessionPlaylists().at(-1).items[0].ref, /^dropped:/);
  assert.equal(warn.mock.callCount(), 1);
});

test('the shared snapshot waits for idle and loads only once', async t => {
  const { ensure, run } = await startup(t);
  run();
  run();
  assert.equal(ensure.mock.callCount(), 1);
});

test('switching to a local surface leaves the snapshot to its own session', async t => {
  const { ensure, run, cancel } = await startup(t);
  setMode('movies');
  assert.deepEqual(cancel.mock.calls[0].arguments, [42]);
  run();
  assert.equal(ensure.mock.callCount(), 0);
});

for (const action of ['search', 'favorites']) {
  test(`Library ${action} takes over the idle load immediately`, async t => {
    const { ensure, run, cancel } = await startup(t);
    document.createDocumentFragment = () => document.createElement('fragment');
    view.activeSource = 'all';
    buildShell();
    if (action === 'search') {
      ui.searchInput.value = 'album';
      ui.searchInput.dispatchEvent(new Event('input'));
      view.searchDebounced.cancel();
    } else selectSource('favorites');
    assert.equal(ensure.mock.callCount(), 1);
    assert.deepEqual(cancel.mock.calls[0].arguments, [42]);
    run();
    assert.equal(ensure.mock.callCount(), 1);
  });
}

test('the timer fallback runs after paint and is cancelled on navigation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ensure } = await startup(t, { idle: false });
  t.mock.timers.tick(250);
  assert.equal(ensure.mock.callCount(), 1);
  const { deferComputerLibrary } = await import('../src/main.js');
  deferComputerLibrary();
  setMode('computer');
  t.mock.timers.tick(250);
  assert.equal(ensure.mock.callCount(), 1);
});
