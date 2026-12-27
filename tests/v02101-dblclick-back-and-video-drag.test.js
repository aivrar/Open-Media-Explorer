import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readFileSync } from 'node:fs';
import { computerArtSource, loadArtworkImage, purgeComputerArtworkCaches } from '../src/lib/artwork.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { albumsOf, artistsOf, genresOf } from '../src/lib/computer-catalog.js';
import { clearComputerDragPayload, COMPUTER_DRAG_TYPE } from '../src/lib/computer-selection.js';
import {
  addComputerSessionPlaylistItems, computerSessionPlaylists, createComputerSessionPlaylist, renameComputerSessionPlaylist,
  resetComputerSessionPlaylistsForTests, setComputerSessionPlaylistLocked,
} from '../src/lib/computer-session-playlists.js';
import { initPlaylistDrop } from '../src/lib/playlist-drop.js';
import { getState, initState, loadComputerStars, saveSettings } from '../src/lib/state.js';
import { computerCover, mountAlbumPage } from '../src/modes/computer-albums.js';
import { mountMusicCollection } from '../src/modes/computer-browse.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { closestTagOrClass, FakeElement } from './helpers/fake-dom.js';

const settle = () => new Promise(setImmediate);
const walk = node => node.children.flatMap(child => [child, ...walk(child)]);
const all = (root, selector) => walk(root).filter(node => node.closest(selector) === node);
const find = (root, selector) => all(root, selector)[0];
const label = (root, name) => walk(root).find(node => node.getAttribute('aria-label') === name);
const button = (root, name) => all(root, 'button').find(node => node.textContent.split(' ')[0] === name);
const cards = root => all(root, '.computer-album-card');
const rows = root => all(root, 'tr').filter(row => row.draggable && !row.hasAttribute('aria-hidden'));
function cell(row, column) {
  const td = row.children.find(node => node.dataset.column === column);
  return (find(td, '.computer-cell-wrap') || td).textContent;
}

class Node extends FakeElement {
  closest(selector) {
    const attr = selector.match(/^\[([\w-]+)="([^"]*)"\]$/);
    if (!attr) return closestTagOrClass.call(this, selector);
    for (let node = this; node; node = node.parentElement) {
      if (node.getAttribute(attr[1]) === attr[2]) return node;
    }
    return null;
  }
  clientWidth = 1024;
  clientHeight = 560;
  scrollTop = 0;
  scrollLeft = 0;
  style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
  get isConnected() { return this.ownerDocument.body.contains(this); }
  get nextElementSibling() {
    const list = this.parentElement?.children;
    return list?.[list.indexOf(this) + 1] ?? null;
  }
  get textContent() { return this.children?.map(child => child.textContent).join('') || this.text; }
  set textContent(value) { this.text = value; }
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(node, next) {
    node.remove();
    node.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  }
  remove() {
    if (!this.parentElement) return;
    const list = this.parentElement.children;
    list.splice(list.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
  querySelector(selector) { return find(this, selector); }
  querySelectorAll(selector) { return all(this, selector); }
}

function makeDocument() {
  const doc = new EventTarget();
  doc.createElement = tag => Object.assign(new Node('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.getElementById = id => walk(doc.body).find(node => node.id === id);
  doc.querySelector = selector => find(doc.body, selector);
  return doc;
}

function fire(node, type = 'click', fields = {}) {
  assert.ok(node, 'missing target for ' + type);
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, fields);
  Object.defineProperty(event, 'target', { value: node });
  // The document capture listener clears the global drag payload before the target sees it.
  if (type === 'drop') node.ownerDocument.dispatchEvent(event);
  for (let current = node; current && !event.cancelBubble; current = current.parentElement) current.dispatchEvent(event);
  return event;
}

function choose(root, name, value) {
  const select = label(root, name);
  select.value = value;
  fire(select, 'change');
}

const video = (id, more = {}) => ({
  id, folder: 'media', kind: 'video', title: id, rel: 'Films/' + id + '.mp4', ext: 'mp4',
  duration: 3600, acodec: 'aac', has_cover: true, ...more,
});
const book = {
  id: 'book', folder: 'media', kind: 'audio', title: 'Story', album: 'Story', artist: 'Writer',
  rel: 'Books/Story.m4b', ext: 'm4b', duration: 3600, chapters: [{ start: 0, title: 'Opening' }, { start: 240, title: 'Next' }],
};
const episode = video('Pilot', { season: 1, episode: 1, rel: 'Series/Show.S01E01.Pilot.mp4' });

async function setup(t, items) {
  const doc = makeDocument();
  const host = doc.createElement('main');
  doc.body.append(host);
  const win = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const storage = new Map();
  const previous = { document: globalThis.document, localStorage: globalThis.localStorage, fetch: globalThis.fetch };
  globalThis.document = doc;
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key),
  };
  const stars = fakeComputerStars();
  globalThis.fetch = stars.fetch;
  function reset() {
    resetComputerSessionViewForTests();
    resetComputerSessionPlaylistsForTests();
    clearComputerDragPayload();
    resetControlSession();
  }
  reset();
  let destroy;
  t.after(() => {
    destroy?.();
    reset();
    Object.assign(globalThis, previous);
  });
  await initState();
  await loadComputerStars();
  let snapshot = {
    items, loaded: true, revision: 1, folders: [{ id: 'media', path: 'D:\\Media', available: true }],
    status: { scanning: false, phase: 'idle', ffprobe: true, revision: 1 },
  };
  const listeners = new Set();
  const library = {
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const change = patch => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener(snapshot);
  };
  destroy = renderComputer(host, { doc, win, library, play: async () => {}, loadImage: async () => {} });
  const results = find(host, '.computer-results');
  const view = mode => fire(all(host, '.computer-file-view-btn').find(btn => btn.dataset.fileView === mode));
  function videos(kind) {
    fire(button(host, 'Videos'));
    choose(host, 'Video view', kind);
  }
  return { host, doc, win, results, change, stars, videos, view };
}

for (const origin of ['folders', 'books']) {
  test('Audiobooks from ' + origin + ' only goes back on empty space and leaves focus on results', async t => {
    const { host, results, doc } = await setup(t, [book]);
    fire(button(host, 'Audiobooks'));
    choose(host, 'Audiobook view', origin);
    for (const area of ['album-page', 'viewport', 'detail-drop-region', 'album-hero', 'album-details']) {
      fire(cards(results)[0]);
      const page = find(results, '.computer-album-page');
      const header = find(page, '.computer-detail-header');
      const chapters = find(page, '.computer-table-scroll');
      assert.equal(find(page, '.computer-viewport'), chapters);
      for (const target of [
        header, button(header, 'Back'), button(header, 'Media'), button(header, 'Notes'),
        label(header, 'Play from start'), find(page, '.computer-book-add-bookmark'), find(page, '.computer-cover'),
        find(page, '.computer-detail-title'), find(page, '.computer-quiet'), find(chapters, 'thead'), find(chapters, 'th'),
        find(chapters, 'td').parentElement,
      ]) {
        fire(target, 'dblclick');
        assert.ok(results.contains(page), 'stayed on book after ' + (target.className || target.tagName));
      }
      fire(page, 'dblclick', { button: 2 });
      assert.ok(results.contains(page));
      fire(find(results, '.computer-' + area), 'dblclick');
      assert.ok(!results.contains(page), area);
      assert.equal(cards(results).length, 1);
      assert.ok(doc.activeElement === results);
    }
  });
}

test('author and show detail pages return to their cards from blank list and grid space', async t => {
  const { host, results, videos, view, doc } = await setup(t, [book, episode]);
  fire(button(host, 'Audiobooks'));
  choose(host, 'Audiobook view', 'authors');
  fire(cards(results)[0]);
  assert.ok(label(results, 'Author audiobooks'));
  fire(find(results, '.computer-viewport'), 'dblclick');
  assert.ok(doc.activeElement === results);
  videos('shows');
  for (const mode of ['list', 'grid']) {
    fire(cards(results)[0]);
    view(mode);
    assert.ok(label(results, 'Show episodes'));
    fire(find(results, mode === 'list' ? '.computer-table-scroll' : '.computer-file-grid-wrap'), 'dblclick');
    assert.ok(doc.activeElement === results);
    assert.ok(!label(results, 'Show episodes'));
  }
});

test('artist, genre and full album pages handle blank space, embedded albums leave it to the panel', () => {
  const doc = makeDocument();
  const songs = [{ ...book, ext: 'flac', rel: 'Album/Track.flac', genre: 'Jazz', chapters: undefined }];
  const albums = albumsOf(songs);
  const options = { currentId: () => null, technical: () => false, query: '', empty: () => '', loadImage: async () => {} };
  for (const type of ['artist', 'genre', 'album', 'embedded']) {
    const host = doc.createElement('section');
    doc.body.append(host);
    const calls = [];
    const hooks = type === 'embedded' ? options : { ...options, onBack: e => calls.push(e) };
    const screen = type === 'album' || type === 'embedded'
      ? mountAlbumPage(host, albums[0], hooks)
      : mountMusicCollection(host, (type === 'artist' ? artistsOf : genresOf)(songs)[0], albums, { ...hooks, type });
    const page = find(host, '.computer-album-page');
    fire(find(page, '.computer-detail-title'), 'dblclick');
    assert.deepEqual(calls, []);
    const event = fire(find(page, '.computer-viewport'), 'dblclick');
    if (type === 'embedded') assert.equal(getEventListeners(page, 'dblclick').length, 0);
    else assert.deepEqual(calls, [event]);
    screen.destroy();
    host.remove();
  }
});

test('hero labels fit their content, progress keeps its width, the panel stays flex and images cannot drag', () => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  assert.match(css, /\.computer-album-details\s*\{[^}]*justify-items:\s*start;/);
  assert.match(css, /\.computer-album-details > \*\s*\{[^}]*max-width:\s*100%;/);
  assert.match(css, /\.computer-book-progress-row\s*\{[^}]*\swidth:\s*100%;[^}]*max-width:\s*420px;/);
  assert.match(css, /\.computer-music-panel \.computer-album-details\s*\{[^}]*display:\s*flex;/);
  assert.match(css, /\.computer-cover img,\s*\.computer-album-card img,\s*\.computer-rail-card img\s*\{[^}]*-webkit-user-drag:\s*none;[^}]*user-select:\s*none;/);
});

test('cached and asynchronously loaded cover images disable native image dragging', async t => {
  const doc = makeDocument();
  const item = { title: 'Movie', artEntryId: 'movie-image' };
  const asyncCover = computerCover(doc, item, { loadImage: async img => { img.src = 'blob:movie'; } });
  await settle();
  assert.equal(find(asyncCover.tile, 'img').draggable, false);
  asyncCover.dispose();
  resetControlSession();
  purgeComputerArtworkCaches();
  t.after(() => { purgeComputerArtworkCaches(); resetControlSession(); });
  t.mock.method(globalThis, 'fetch', async url => url === '/api/v1/session'
    ? Response.json({ ok: true, data: { token: 'art' } })
    : new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'image/jpeg' } }));
  const image = doc.createElement('img');
  Object.defineProperty(image, 'src', { set(value) {
    image.setAttribute('src', value);
    image.complete = true;
    image.naturalWidth = 64;
  } });
  await loadArtworkImage(image, computerArtSource(item.artEntryId), { requireConnected: false });
  const cached = computerCover(doc, item);
  const img = find(cached.tile, 'img');
  assert.equal(img.decoding, 'sync');
  assert.equal(img.draggable, false);
  cached.dispose();
});

function drag(source, files = []) {
  assert.ok(source?.draggable, 'the intended Computer source is draggable');
  const data = new Map();
  let reads = 0;
  let writes = 0;
  const dataTransfer = {
    get files() { reads++; return files; },
    get types() { return [...data.keys(), ...(files.length ? ['Files'] : [])]; },
    setData(key, value) { writes++; data.set(key, value); },
    getData(key) { return data.get(key) || ''; },
    clearData() { data.clear(); },
  };
  const start = fire(source, 'dragstart', { dataTransfer });
  assert.ok(start.cancelBubble, 'dragstart stays on the Computer source');
  assert.equal(writes, 1);
  assert.deepEqual([...data.keys()], [COMPUTER_DRAG_TYPE]);
  const payload = JSON.parse(data.get(COMPUTER_DRAG_TYPE));
  assert.equal(payload.kind, 'tracks');
  return {
    dataTransfer, payload,
    drop(target) {
      assert.ok(fire(target, 'drop', { dataTransfer }).defaultPrevented);
      assert.equal(reads, 0, 'internal drops must never inspect native files');
    },
  };
}

const refs = list => list.items.map(item => item.ref);
const favorites = () => getState().favorites.map(item => item.id);
const status = host => find(host, '.computer-playlist-status').textContent;

// An existing pill keeps the source view open. Creating a new playlist navigates away, so do it last.
async function checkDestinations(ui, source, expected) {
  const { host, change } = ui;
  const start = file => {
    const action = drag(source(), [file]);
    assert.deepEqual(refs(action.payload), expected);
    return action;
  };
  const chip = button(host, 'Favorites');
  const favorite = start({ name: 'poster.png', type: 'image/png' });
  fire(chip, 'dragenter', { dataTransfer: favorite.dataTransfer });
  change({ status: { scanning: true, phase: 'scan', revision: 1 } });
  assert.match(chip.className, /\bis-drop-target\b/);
  favorite.drop(chip);
  await settle();
  assert.doesNotMatch(chip.className, /\bis-drop-target\b/);
  assert.match(status(host), /^Added \d+ items? to Favorites\.$/);
  assert.deepEqual(favorites().sort(), expected.map(id => 'computer:' + id).sort());
  assert.equal(computerSessionPlaylists().length, 0);
  const existing = createComputerSessionPlaylist({ name: 'Watch later' });
  start({ name: 'unexpected.m3u' }).drop(find(host, '.computer-playlist-pill'));
  assert.deepEqual(refs(existing), expected);
  start({ name: 'unexpected.cue' }).drop(find(host, '.computer-playlist-add'));
  assert.equal(computerSessionPlaylists().length, 2);
  assert.deepEqual(refs(computerSessionPlaylists().at(-1)), expected);
}

for (const surface of ['card', 'poster', 'heading']) {
  test('Movies ' + surface + ' drags to Favorites, an existing playlist and a new playlist', async t => {
    const ui = await setup(t, [video('Movie')]);
    const { videos, results, change } = ui;
    videos('movies');
    if (surface === 'card') {
      await settle();
      assert.equal(find(cards(results)[0], 'img').draggable, false);
      return checkDestinations(ui, () => cards(results)[0], ['Movie']);
    }
    fire(cards(results)[0]);
    const side = find(results, '.computer-movie-side');
    const poster = find(side, '.computer-poster');
    const heading = find(side, 'h2');
    assert.equal(getEventListeners(poster, 'dragstart').length, 1);
    change({ items: [video('Movie', { duration: 7200 })], revision: 2 });
    assert.ok(heading !== find(side, 'h2'), 'the movie details refreshed');
    assert.ok(poster === find(side, '.computer-poster'), 'same cover reused');
    assert.equal(getEventListeners(poster, 'dragstart').length, 1);
    await checkDestinations(ui, () => surface === 'poster' ? poster : find(side, 'h2'), ['Movie']);
  });
}

test('Movie details adds to a named or latest playlist and announces the result without navigating', async t => {
  const { host, results, videos } = await setup(t, [video('Film', { title: 'Sunday Matinee' })]);
  videos('movies');
  fire(cards(results)[0]);
  const side = find(results, '.computer-movie-side');
  const add = button(side, 'Add');
  assert.equal(add.textContent, 'Add to playlist');
  assert.equal(add.type, 'button');
  assert.equal(add.className, 'btn');
  assert.equal(add.disabled, false);
  const live = find(host, '.computer-playlist-status');
  assert.equal(live.getAttribute('aria-live'), 'polite');
  add.focus();
  fire(add);
  const [created] = computerSessionPlaylists();
  assert.equal(created.name, 'Sunday Matinee');
  assert.deepEqual(refs(created), ['Film']);
  assert.equal(live.textContent, 'Created Sunday Matinee with 1 track.');
  assert.equal(find(host, '.computer-playlist-pill').title, created.name);
  assert.ok(results.contains(add));
  const latest = createComputerSessionPlaylist({ name: 'Watch later' });
  fire(add);
  assert.equal(computerSessionPlaylists().length, 2);
  assert.deepEqual(refs(created), ['Film']);
  assert.deepEqual(refs(latest), ['Film']);
  assert.equal(live.textContent, 'Added 1 track to Watch later.');
  assert.ok(results.contains(add));
});

test('Movie details disables adding and dragging on errors and offline folders, including reused posters', async t => {
  const { results, videos, change } = await setup(t, [video('Movie')]);
  videos('movies');
  fire(cards(results)[0]);
  const side = () => find(results, '.computer-movie-side');
  const poster = find(side(), '.computer-poster');
  function checkUnavailable() {
    assert.equal(button(side(), 'Add').disabled, true);
    for (const node of [find(side(), '.computer-poster'), find(side(), 'h2')]) {
      assert.notEqual(node.draggable, true);
      assert.equal(getEventListeners(node, 'dragstart').length, 0);
    }
  }
  assert.equal(poster.draggable, true);
  change({ items: [video('Movie', { error: 'Unreadable file' })], revision: 2 });
  assert.ok(poster === find(side(), '.computer-poster'));
  checkUnavailable();
  change({ items: [video('Movie')], revision: 3 });
  assert.equal(poster.draggable, true);
  assert.equal(button(side(), 'Add').disabled, false);
  change({ folders: [{ id: 'media', path: 'D:\\Media', available: false }] });
  checkUnavailable();
});

test('playlist pill keeps its drop highlight through count, name and lock changes', async t => {
  const { host, results, videos } = await setup(t, [video('Alpha'), video('Beta')]);
  videos('videos');
  const list = createComputerSessionPlaylist({ name: 'Watch later' });
  const pill = find(host, '.computer-playlist-pill');
  const action = drag(rows(results)[0]);
  fire(pill, 'dragenter', { dataTransfer: action.dataTransfer });
  function checkHighlight() {
    assert.ok(find(host, '.computer-playlist-pill') === pill);
    assert.match(pill.className, /\bis-drop-target\b/);
  }
  addComputerSessionPlaylistItems(list.id, [{ ref: 'Beta' }]);
  assert.equal(find(pill, '.computer-playlist-count').textContent, '1');
  checkHighlight();
  renameComputerSessionPlaylist(list.id, 'Queue');
  assert.equal(pill.title, 'Queue');
  checkHighlight();
  setComputerSessionPlaylistLocked(list.id, true);
  assert.match(pill.className, /\bis-locked\b/);
  checkHighlight();
  setComputerSessionPlaylistLocked(list.id, false);
  assert.doesNotMatch(pill.className, /\bis-locked\b/);
  checkHighlight();
  action.drop(pill);
  assert.doesNotMatch(pill.className, /\bis-drop-target\b/);
  assert.deepEqual(refs(list), ['Beta', 'Alpha']);
});

test('global drop hint identifies Favorites targets while preserving playlist import precedence', async t => {
  const { host, results, videos, doc, win } = await setup(t, [video('Movie')]);
  t.after(initPlaylistDrop({ target: win, documentImpl: doc, onMedia() {} }));
  const hint = find(doc.body, '.drop-hint');
  function hover(target, type, name) {
    const event = new Event('dragover', { cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    event.dataTransfer = { types: ['Files'], files: name ? [{ name }] : [], items: [{ kind: 'file', type }] };
    win.dispatchEvent(event);
    assert.ok(event.defaultPrevented);
    assert.equal(hint.hidden, false);
    return hint.textContent;
  }
  const chip = button(host, 'Favorites');
  assert.equal(chip.getAttribute('data-favorites-drop'), 'true');
  assert.equal(results.hasAttribute('data-favorites-drop'), false);
  assert.match(hover(chip, 'audio/mpeg'), /add to Favorites/);
  fire(chip);
  assert.equal(results.getAttribute('data-favorites-drop'), 'true');
  for (const target of [chip, results, find(results, '.computer-viewport')]) {
    for (const type of ['audio/mpeg', 'video/mp4', '', 'application/octet-stream']) {
      assert.match(hover(target, type), /add to Favorites/);
    }
    for (const ext of ['m3u', 'm3u8', 'pls', 'xspf', 'json', 'csv', 'cue']) {
      assert.match(hover(target, 'audio/mpeg', 'list.' + ext), /My Playlists/);
    }
    assert.match(hover(target, 'audio/x-mpegurl'), /My Playlists/);
  }
  videos('videos');
  assert.equal(results.hasAttribute('data-favorites-drop'), false);
  assert.match(hover(results, 'video/mp4'), /Computer playlist/);
  assert.match(hover(chip, 'video/mp4'), /add to Favorites/);
});

test('Favorites ignores missing transfers, defers playlist imports and opens uncatalogued video in a session playlist', async t => {
  const { host, results, doc, win } = await setup(t, [video('Movie')]);
  const favoritesChip = button(host, 'Favorites');
  const imported = [];
  t.after(initPlaylistDrop({
    target: win, documentImpl: doc, onPlaylist: file => imported.push(file), onMedia: () => assert.fail('unexpected media import'),
  }));
  const movie = { name: 'Movie.mp4', path: 'D:\\Media\\Films\\Movie.mp4' };
  for (const target of [favoritesChip, results]) {
    if (target === results) fire(favoritesChip);
    assert.equal(target.getAttribute('data-favorites-drop'), 'true');
    for (const type of ['dragover', 'drop']) {
      assert.equal(fire(target, type).defaultPrevented, false);
    }
    for (const ext of ['m3u', 'cue', 'pls', 'xspf', 'json', 'csv']) {
      const playlist = { name: 'list.' + ext };
      const dataTransfer = { types: ['Files'], files: [movie, playlist] };
      const event = fire(target, 'drop', { dataTransfer });
      assert.equal(event.defaultPrevented, false, playlist.name);
      assert.equal(event.cancelBubble, false, playlist.name);
      // The fake DOM stops at the body. Continue bubbling to the window importer.
      win.dispatchEvent(event);
      await settle();
      assert.deepEqual(imported.splice(0), [playlist]);
    }
  }
  assert.deepEqual(favorites(), []);
  assert.equal(computerSessionPlaylists().length, 0);

  const dataTransfer = { types: ['Files'], files: [{ name: 'Clip.mp4', path: 'D:\\Downloads\\Clip.mp4' }] };
  assert.equal(fire(results, 'drop', { dataTransfer }).defaultPrevented, true);
  await settle();
  const lists = computerSessionPlaylists();
  assert.equal(lists.length, 1);
  assert.equal(lists[0].items.length, 1);
  assert.match(lists[0].items[0].ref, /^dropped:/);
  assert.deepEqual(favorites(), []);
  assert.equal(results.hasAttribute('data-favorites-drop'), false);
});

test('a Shows poster drags every episode to Favorites and playlists', async t => {
  const ui = await setup(t, [episode, video('Finale', { season: 1, episode: 2, rel: 'Series/Show.S01E02.Finale.mp4' })]);
  ui.videos('shows');
  assert.equal(cards(ui.results).length, 1);
  await checkDestinations(ui, () => cards(ui.results)[0], ['Pilot', 'Finale']);
});

for (const mode of ['list', 'grid', 'large']) {
  for (const surface of ['All videos', 'All videos selection', 'Show episodes', 'Folder files']) {
    test(surface + ' in ' + mode + ' drag to Favorites and playlists', async t => {
      const show = surface === 'Show episodes';
      const folders = surface === 'Folder files';
      const multi = surface === 'All videos selection';
      const ui = await setup(t, show ? [episode] : [video('Alpha'), video('Beta')]);
      ui.videos(show ? 'shows' : folders ? 'folders' : 'videos');
      if (show || folders) fire(cards(ui.results)[0]);
      ui.view(mode);
      const sources = () => (mode === 'list' ? rows : cards)(ui.results);
      assert.equal(sources().length, show ? 1 : 2);
      const source = () => {
        const nodes = sources();
        if (multi && !nodes[0].hasAttribute('aria-selected')) {
          for (const node of nodes) fire(node, 'click', { ctrlKey: true });
        }
        return nodes[0];
      };
      await checkDestinations(ui, source, show ? ['Pilot'] : multi ? ['Alpha', 'Beta'] : ['Alpha']);
    });
  }

  test('video subfolder ' + (mode === 'list' ? 'chip' : mode + ' card') + ' drags only its contents', async t => {
    const ui = await setup(t, [video('Film'), video('Extra', { rel: 'Films/Extras/Clip.mp4' })]);
    ui.videos('folders');
    fire(cards(ui.results)[0]);
    ui.view(mode);
    await checkDestinations(ui, () => mode === 'list'
      ? find(ui.results, '.computer-folder-chip') : cards(find(ui.results, '.computer-folder-card'))[0], ['Extra']);
  });

  test('open Favorites in ' + mode + ' accepts Explorer files once and still reorders internally', async t => {
    const ui = await setup(t, [video('Alpha'), video('Beta')]);
    const { host, results, stars } = ui;
    fire(button(host, 'Favorites'));
    ui.view(mode);
    const viewport = () => find(results, '.computer-viewport');
    const visibleItems = () => (mode === 'list' ? rows : cards)(results);
    assert.equal(visibleItems().length, 0);
    async function dropFile(id, target) {
      const dataTransfer = { types: ['Files'], files: [] };
      assert.ok(fire(target, 'dragover', { dataTransfer }).defaultPrevented);
      assert.equal(dataTransfer.dropEffect, 'copy');
      dataTransfer.files.push({ name: id + '.mp4', pywebviewFullPath: 'D:\\Media\\Films\\' + id + '.mp4' });
      assert.ok(fire(target, 'drop', { dataTransfer }).defaultPrevented);
      await settle();
      assert.equal(status(host), 'Added 1 item to Favorites.');
    }
    await dropFile('Alpha', results);
    assert.equal(visibleItems().length, 1);
    await dropFile('Beta', visibleItems()[0]);
    assert.deepEqual(favorites().sort(), ['computer:Alpha', 'computer:Beta']);
    const sources = visibleItems();
    const move = drag(sources[0], [{ name: 'Alpha.mp4', path: 'D:\\Media\\Films\\Alpha.mp4' }]);
    assert.equal(move.payload.source.list, 'favorites');
    assert.ok(fire(sources[1], 'dragover', { dataTransfer: move.dataTransfer }).defaultPrevented);
    assert.equal(move.dataTransfer.dropEffect, 'move');
    const first = refs(move.payload)[0];
    move.drop(viewport());
    await settle();
    const order = getState().settings.computerFavoritesOrder;
    assert.deepEqual(order, ['computer:' + (first === 'Alpha' ? 'Beta' : 'Alpha'), 'computer:' + first]);
    assert.equal(stars.requests.filter(r => r.method === 'POST').length, 2);
    assert.equal(status(host), 'Added 1 item to Favorites.');
    ui.videos('videos');
    assert.equal(getEventListeners(results, 'drop').length, 0);
  });
}

test('session playlists show file titles and video formats and respond to title preference changes', async t => {
  const ui = await setup(t, [
    video('Bare', { title: '' }), video('Clip', { title: '', ext: 'mkv', rel: 'Films/Clip.mkv' }),
    video('Tagged', { title: 'Movie title' }),
  ]);
  ui.videos('videos');
  const source = rows(ui.results);
  for (const row of source) fire(row, 'click', { ctrlKey: true });
  const add = find(ui.host, '.computer-playlist-add');
  assert.equal(add.textContent, '+ New playlist');
  drag(source[0]).drop(add);
  const displayed = () => rows(ui.results).map(row => [cell(row, 'title'), cell(row, 'format')]);
  assert.deepEqual(displayed(), [['Bare.mp4', 'MP4'], ['Clip.mkv', 'MKV'], ['Movie title', 'MP4']]);
  saveSettings({ computerVideoTitles: 'filename' });
  assert.deepEqual(displayed(), [['Bare', 'MP4'], ['Clip', 'MKV'], ['Tagged', 'MP4']]);
});

test('video cue titles take precedence over episode and filename titles in session playlists', async t => {
  const { host, results } = await setup(t, [video('Film'), episode]);
  createComputerSessionPlaylist({ items: [
    { ref: 'Film', cueTitle: 'Opening scene', cueStart: 0, cueEnd: 60 },
    { ref: episode.id, cueTitle: 'Closing scene', cueStart: 120, cueEnd: 180 },
  ] });
  fire(find(host, '.computer-playlist-pill'));
  const titles = () => rows(results).map(row => cell(row, 'title'));
  assert.deepEqual(titles(), ['Opening scene', 'Closing scene']);
  saveSettings({ computerVideoTitles: 'filename' });
  assert.deepEqual(titles(), ['Opening scene', 'Closing scene']);
});

test('external audio can be starred and playlist rows retain filenames, cue titles and missing labels', async t => {
  const song = { id: 'audio', folder: 'media', kind: 'audio', rel: 'Disc.flac', ext: 'flac', duration: 180 };
  const { host, results } = await setup(t, [song]);
  fire(button(host, 'Favorites'));
  const dataTransfer = { types: ['Files'], files: [{ name: 'Disc.flac', path: 'D:\\Media\\Disc.flac' }] };
  assert.ok(fire(find(results, '.computer-viewport'), 'drop', { dataTransfer }).defaultPrevented);
  await settle();
  assert.deepEqual(favorites(), ['computer:audio']);
  createComputerSessionPlaylist({ items: [
    { ref: song.id }, { ref: song.id, cueTitle: 'Intro', cueStart: 0, cueEnd: 30 }, { ref: 'gone' },
  ] });
  fire(find(host, '.computer-playlist-pill'));
  assert.deepEqual(rows(results).map(row => cell(row, 'title')), ['Disc.flac', 'Intro', 'Missing file']);
});
