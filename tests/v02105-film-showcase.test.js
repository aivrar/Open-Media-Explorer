import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resetControlSession } from '../src/lib/capture-client.js';
import { videoTitle } from '../src/lib/computer-catalog.js';
import {
  clearFilmMetadataCache, fetchFilmMetadata, filmMetadataCacheKey, getCachedFilmMetadata,
  listCachedFilmGenres, localFilmGenres,
} from '../src/lib/film-metadata.js';
import { partResumeGeneration, rememberPartResume } from '../src/lib/part-resume.js';
import { purgeDisposableCache } from '../src/lib/settings.js';
import { clearCache, getState, initState, isFavorite, loadComputerStars, removeFavorite, saveSettings, STORAGE_KEYS } from '../src/lib/state.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { mountFilmShowcase } from '../src/modes/computer-film-showcase.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { closestTagOrClass, FakeElement } from './helpers/fake-dom.js';

const storageKey = 'worldmedia.filmmeta.v1';
const settle = () => new Promise(setImmediate);
const film = (title, fields = {}) => ({
  title, key: title, entry: {
    title, id: title, folder: 'films', rel: 'Drama/' + title + '.mkv', kind: 'video', ext: 'mkv',
    year: 1995, duration: 10200, width: 1920, height: 1080, vcodec: 'hevc', size: 2147483648, ...fields,
  },
});
const heat = film('Heat');
const page = (title, fields) => ({
  title: title + ' (1995 film)', extract: title + ' is a 1995 film.', fullurl: 'https://en.wikipedia.org/wiki/' + title, ...fields,
});
const pages = (...list) => ({ query: { pages: list } });
const claim = value => ({ mainsnak: { datavalue: { value } } });
const ids = (...values) => values.map(id => claim({ id }));
const wiki = pages(
  page('Heat', { title: 'Heat (1986 film)', index: 1 }),
  page('Heat', { pageprops: { disambiguation: '' }, index: 2 }),
  page('Heat Wave', { index: 3 }),
  page('Heat', { index: 4, pageprops: { wikibase_item: 'Q1' }, extract: 'Heat is a 1995 crime film. ' + 'x'.repeat(950) }),
);
function entity(imdbId = 'tt0113277') {
  return { entities: { Q1: {
    descriptions: { en: { value: ' 1995 American crime film ' } },
    claims: {
      P57: ids('Q2'), P161: ids('Q3', 'Q4', 'Q2', 'Qx'), P136: ids('Q5', 'Q6', 'Q7', 'Q8'),
      P1657: ids('Q9'), P345: [claim(imdbId)],
    },
  } } };
}
const labels = { entities: Object.fromEntries([
  'Michael Mann', 'Al Pacino', 'Robert De Niro', 'crime film', 'science fiction film', 'thriller movie', 'comedy-drama', 'PG-13',
].map((value, i) => ['Q' + (i + 2), { labels: { en: { value } } }])) };

async function environment(t, respond = () => { throw new Error('Unexpected lookup'); }) {
  const before = { fetch: globalThis.fetch, localStorage: globalThis.localStorage };
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const stars = fakeComputerStars();
  const requests = [];
  globalThis.fetch = async (path, options) => {
    if (path.startsWith('/api/v1/proxy?url=')) {
      const url = new URL(decodeURIComponent(path.split('?url=')[1]));
      requests.push({ url, signal: options.signal });
      return Response.json(await respond(url, requests.length));
    }
    if (path === '/api/v1/session' || path === '/api/v1/computer/stars') return stars.fetch(path, options);
    assert.ok(path.startsWith('/api/'), path);
    return Response.json({ ok: true, data: { removed_files: 1 } });
  };
  resetControlSession();
  clearFilmMetadataCache();
  resetComputerSessionViewForTests();
  await initState();
  await loadComputerStars();
  t.after(async () => {
    await settle();
    clearFilmMetadataCache();
    resetControlSession();
    resetComputerSessionViewForTests();
    Object.assign(globalThis, before);
  });
  return { requests, storage };
}

test('embedded tags and complete folder names yield unique offline genres, never filenames or drive labels', () => {
  assert.deepEqual(localFilmGenres(film('Heat', {
    rel: 'D:\\Media\\Videos\\Films\\Movies\\4K\\1080p\\Drama & Thrillers\\Sci-Fi\\Action.mkv',
    genre: 'Crime, Drama;Horror / Comedy & Film Noir',
  })), ['Crime', 'Drama', 'Horror', 'Comedy', 'Film Noir', 'Thriller', 'Sci-Fi']);
  assert.deepEqual(localFilmGenres(film('Heat', { rel: 'My Action Picks/Comedy.mkv' })), []);
  assert.equal(filmMetadataCacheKey(film(' Heat (1995).mkv ')), 'heat::1995');
  assert.equal(filmMetadataCacheKey(film('Heat.1995.1080p.BluRay.mkv')), 'heat::1995');
  assert.equal(filmMetadataCacheKey(film('HEAT', { year: 1887 })), 'heat');
});

test('film searches and cache keys use metadata titles independently of file names and retain slashes', async t => {
  const { requests } = await environment(t, (_, n) => n === 1 ? pages(page('Heat'))
    : pages(page('Face/Off', { title: 'Face/Off (1997 film)', extract: 'Face/Off is a 1997 film.' })));
  const movie = film('Heat', { rel: 'Drama/Heat.1995.BRRip.XviD.avi' });
  movie.title = videoTitle(movie.entry, { titleSource: 'filename' });
  assert.equal(movie.title, 'Heat.1995.BRRip.XviD');
  assert.equal(filmMetadataCacheKey(movie), 'heat::1995');
  assert.equal(filmMetadataCacheKey({ entry: { rel: 'D:\\Films\\Heat.1995.BRRip.XviD.avi', year: 1995 } }), 'heat::1995');
  assert.equal((await fetchFilmMetadata(movie)).wikiTitle, 'Heat (1995 film)');
  const faceOff = film('Face/Off', { year: 1997, rel: 'Action/Face Off.mkv' });
  assert.equal(filmMetadataCacheKey(faceOff), 'face off::1997');
  assert.equal(filmMetadataCacheKey({ title: 'Face/Off', year: 1997 }), 'face off::1997');
  assert.equal((await fetchFilmMetadata(faceOff)).wikiTitle, 'Face/Off (1997 film)');
  assert.deepEqual(requests.map(({ url }) => url.searchParams.get('gsrsearch')), ['Heat 1995 film', 'Face/Off 1997 film']);
});

test('Wikipedia queries strip directories from embedded paths but retain two-part film titles', async t => {
  const { requests } = await environment(t, () => pages());
  for (const title of [
    String.raw`C:\Users\Alice\Private\Heat (1995).mkv`, String.raw`\\server\secret\Heat.mkv`,
    '/home/alice/private/Heat.mkv', 'D:/Movies/Secret/Heat.mkv', 'file:///C:/Movies/Heat.mkv',
    'D:/Heat', '/Heat', 'secret/archive/Heat', 'secret/Heat.m2ts', 'private/'.repeat(80) + 'Heat.mkv',
    'C:Private/Heat', 'C:Heat.mkv', 'Private/Heat', './Heat', '../Heat', '~/Heat',
  ]) {
    clearFilmMetadataCache();
    await fetchFilmMetadata(film(title, { rel: 'Private/Heat.mkv' }));
    assert.deepEqual(requests.splice(0).map(({ url }) => url.searchParams.get('gsrsearch')),
      ['Heat 1995 film', 'Heat film'], title);
  }
  assert.equal(filmMetadataCacheKey(film('private /Heat', { rel: 'Movies/Private/Other.mkv' })), 'heat::1995');
  for (const [title, year, rel] of [
    ['Face/Off', 1997, 'Drama/Face Off.mkv'], ['50/50', 2011, 'Drama/50 50.mkv'],
    ['Face/Off', 1997, 'Face/Face Off.mkv'], ['50/50', 2011, '50/50-50.mkv'],
  ]) {
    clearFilmMetadataCache();
    await fetchFilmMetadata(film(title, { year, rel }));
    assert.deepEqual(requests.splice(0).map(({ url }) => url.searchParams.get('gsrsearch')),
      [title + ' ' + year + ' film', title + ' film']);
  }
});

test('year-specific Wikipedia match, batched claims, bounded plain text and all three cache clear paths', async t => {
  const { requests, storage } = await environment(t, (_, n) => [wiki, entity(), labels][(n - 1) % 3]);
  const data = await fetchFilmMetadata(heat);
  const [search, claims, batch] = requests.map(r => r.url);
  assert.equal(search.origin, 'https://en.wikipedia.org');
  assert.equal(search.searchParams.get('gsrsearch'), 'Heat 1995 film');
  assert.equal(search.searchParams.get('exlimit'), '5');
  assert.equal(search.searchParams.get('ppprop'), 'wikibase_item|disambiguation');
  assert.equal(claims.origin, 'https://www.wikidata.org');
  assert.equal(claims.searchParams.get('ids'), 'Q1');
  assert.equal(batch.searchParams.get('ids'), 'Q2|Q3|Q4|Q5|Q6|Q7|Q8|Q9');
  assert.equal(batch.searchParams.get('props'), 'labels');
  assert.equal(data.wikiTitle, 'Heat (1995 film)');
  assert.equal(data.wikiUrl, 'https://en.wikipedia.org/wiki/Heat');
  assert.equal(data.synopsis.length, 900);
  assert.deepEqual(data.directors, ['Michael Mann']);
  assert.deepEqual(data.cast, ['Al Pacino', 'Robert De Niro', 'Michael Mann']);
  assert.deepEqual(data.genres, ['Crime', 'Sci-Fi', 'Thriller', 'Comedy-Drama']);
  assert.equal(data.rating, 'PG-13');
  assert.equal(data.description, '1995 American crime film');
  assert.equal(data.imdbUrl, 'https://www.imdb.com/title/tt0113277/');
  assert.deepEqual(await fetchFilmMetadata(heat, { enabled: false }), data);
  assert.equal(requests.length, 3);
  for (const clear of [clearFilmMetadataCache, purgeDisposableCache, clearCache]) {
    assert.deepEqual(await fetchFilmMetadata(heat), data);
    assert.ok(listCachedFilmGenres().includes('Sci-Fi'));
    assert.ok(storage.has(storageKey));
    await clear();
    assert.equal(storage.has(storageKey), false);
    assert.equal(getCachedFilmMetadata(heat), null);
  }
});

test('invalid links are discarded, fallback retries without year and misses stay in memory only', async t => {
  const { requests, storage } = await environment(t, (_, n) => [
    pages(page('Heat', { title: 'Heat (1986 film)' })),
    pages(page('Heat', { fullurl: 'http://en.wikipedia.org/wiki/Heat', pageprops: { wikibase_item: 'Q1' } })),
    entity('tt12345/evil'), labels,
  ][n - 1] || pages());
  saveSettings({ nowPlayingWikipedia: false });
  assert.equal(await fetchFilmMetadata(heat), null);
  saveSettings({ nowPlayingWikipedia: true });
  assert.equal(await fetchFilmMetadata(heat, { enabled: false }), null);
  assert.equal(requests.length, 0);
  const result = await fetchFilmMetadata(heat);
  assert.equal(requests[1].url.searchParams.get('gsrsearch'), 'Heat film');
  assert.equal(result.imdbUrl, '');
  assert.equal(result.wikiUrl, '');
  clearFilmMetadataCache();
  assert.equal(await fetchFilmMetadata(heat), null);
  assert.equal(await fetchFilmMetadata(heat), null);
  assert.equal(requests.length, 6);
  assert.ok(!storage.has(storageKey));
});

test('one reader can leave a shared lookup and partial Wikidata failures stay retryable', async t => {
  const { requests, storage } = await environment(t, (_, n) => {
    if (n === 2) throw new Error('temporary outage');
    return n === 4 ? entity() : n === 5 ? labels : wiki;
  });
  const controller = new AbortController();
  const first = fetchFilmMetadata(heat, { signal: controller.signal });
  const second = fetchFilmMetadata(heat);
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal((await second).wikiTitle, 'Heat (1995 film)');
  assert.equal(requests.length, 2);
  assert.equal(storage.has(storageKey), false);
  assert.equal(getCachedFilmMetadata(heat), null);
  assert.deepEqual((await fetchFilmMetadata(heat)).directors, ['Michael Mann']);
  saveSettings({ nowPlayingWikipedia: false });
  assert.equal((await fetchFilmMetadata(heat)).rating, 'PG-13');
  assert.equal(requests.length, 5);
});

test('network errors are not cached, and least recently used records are evicted', async t => {
  const { requests, storage } = await environment(t, (_, n) => {
    if (n === 1) throw new Error('network down');
    return pages(page('Heat'));
  });
  await assert.rejects(fetchFilmMetadata(heat));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].signal.aborted, false);
  assert.equal(getCachedFilmMetadata(heat), null);
  clearFilmMetadataCache();
  storage.set(storageKey, JSON.stringify(Array.from({ length: 200 }, (_, i) => ['item ' + i, {
    synopsis: 'summary', wikiUrl: 'javascript:alert(1)', imdbUrl: 'https://evil.test/',
  }])));
  const firstMovie = film('Item 0', { year: null });
  assert.equal(getCachedFilmMetadata(firstMovie).wikiUrl, '');
  assert.equal(getCachedFilmMetadata(firstMovie).imdbUrl, '');
  assert.equal((await fetchFilmMetadata(heat)).wikiTitle, 'Heat (1995 film)');
  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(storage.get(storageKey)).length, 200);
  assert.equal(getCachedFilmMetadata(film('Item 1', { year: null })), null);
  assert.ok(getCachedFilmMetadata(firstMovie));
});

class Element extends FakeElement {
  closest = closestTagOrClass;
  style = { setProperty(name, value) { this[name] = value; } };
  scrollTop = 0;
  clientWidth = 1024;
  clientHeight = 480;
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(child, next) {
    child.remove();
    child.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
  }
  remove() {
    const siblings = this.parentElement?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus(options) {
    this.focusOptions = options;
    this.ownerDocument.activeElement = this;
  }
}
const walk = root => root.children.flatMap(child => [child, ...walk(child)]);
const byClass = (root, name) => walk(root).filter(el => el.className?.split(' ').includes(name) || el.classList.contains(name));
const labelled = (root, label) => walk(root).find(el => el.getAttribute('aria-label') === label);
const named = (root, label) => walk(root).find(el => el.textContent === label);
function fire(el, type = 'click', fields = {}) {
  assert.ok(el, 'missing target for ' + type);
  el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), fields));
}

function createHost() {
  const doc = new EventTarget();
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  return host;
}

async function mount(t, movies, { respond, available = true } = {}) {
  const env = await environment(t, respond);
  saveSettings({ nowPlayingWikipedia: Boolean(respond), computerVideoView: 'movies' });
  const host = createHost();
  const doc = host.ownerDocument;
  const win = Object.assign(new EventTarget(), {
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
  });
  const snapshot = {
    loaded: true, revision: 1, items: movies.map(m => m.entry), folders: [{ id: 'films', path: 'D:\\Movies', available }],
    status: { scanning: false, ffprobe: true },
  };
  let publish;
  const library = {
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(callback) { publish = callback; return () => {}; },
    openComputerLibrary() {}, closeComputerLibrary() {},
  };
  const play = t.mock.fn();
  const images = [];
  const loadImage = (_img, _source, options) => { images.push(options.signal); return Promise.resolve(); };
  const destroy = renderComputer(host, { doc, win, library, play, loadImage });
  t.after(destroy);
  fire(named(host, 'Videos ' + movies.length));
  function select(label, value) {
    const field = labelled(host, label);
    field.value = value;
    fire(field, 'change');
  }
  select('Video view', 'showcase');
  const part = name => byClass(host, 'computer-showcase-' + name)[0];
  const slots = () => byClass(host, 'computer-showcase-slot');
  const center = () => slots().find(el => el.classList.contains('is-active'));
  const search = value => {
    const field = labelled(host, 'Search videos');
    field.value = value;
    fire(field, 'input');
  };
  return { ...env, host, center, slots, part, search, play, images, select, destroy, snapshot, publish };
}

test('Computer saves the new view, bounds poster count, navigates letters and keys and respects filename search', async t => {
  const movies = [film('Zulu'), ...Array.from({ length: 497 }, (_, n) => film('Beta ' + n)),
    film('Alpha', { rel: 'Drama/Young.mkv' }), film('1917')];
  const { host, slots, center, part, search, storage, requests, select, images, destroy } = await mount(t, movies);
  assert.equal(getState().settings.computerVideoView, 'showcase');
  assert.equal(JSON.parse(storage.get(STORAGE_KEYS.settings)).computerVideoView, 'showcase');
  for (const name of ['Sort movies', 'Sort albums', 'File view']) assert.ok(labelled(host, name).hidden);
  assert.equal(center().title, '1917');
  const stage = part('stage');
  const key = key => fire(stage, 'keydown', { key });
  assert.ok(labelled(host, 'Previous movie').disabled);
  fire(labelled(host, 'Next movie'));
  assert.equal(center().title, 'Alpha');
  fire(slots().find(el => el.dataset.offset === '2'));
  assert.equal(center().title, 'Beta 1');
  assert.equal(slots().length, 5);
  fire(labelled(host, 'Previous movie'));
  assert.equal(center().title, 'Beta 0');
  key('ArrowRight');
  assert.equal(center().title, 'Beta 1');
  key('ArrowLeft');
  assert.equal(center().title, 'Beta 0');
  key('End');
  assert.equal(center().title, 'Zulu');
  assert.ok(labelled(host, 'Next movie').disabled);
  key('Home');
  assert.equal(center().title, '1917');
  fire(stage, 'wheel', { deltaY: 10 });
  fire(stage, 'wheel', { deltaY: 10 });
  assert.equal(center().title, 'Alpha');
  assert.ok(named(part('choices'), 'X').disabled);
  fire(named(part('choices'), 'B'));
  assert.equal(center().title, 'Beta 0');
  fire(named(part('choices'), '#'));
  assert.equal(center().title, '1917');
  select('Video titles', 'filename');
  fire(named(part('choices'), 'Y'));
  assert.equal(center().title, 'Young');
  search('Young');
  assert.equal(slots().length, 1);
  assert.ok(labelled(host, 'Next movie').disabled && labelled(host, 'Previous movie').disabled);
  search('ZZZZZ');
  assert.equal(slots().length, 0);
  assert.ok(named(host, 'No matching movies.'));
  search('');
  assert.ok(slots().length <= 5);
  destroy();
  key('End');
  assert.equal(host.children.length, 0);
  assert.ok(images.length && images.every(s => s.aborted));
  assert.equal(requests.length, 0);
});

test('genre chips and sidebar filters, live Resume, Play, Favorite and external favorite changes', async t => {
  const { host, part, play, center, search } = await mount(t, [heat, film('Alien', { rel: 'Sci-Fi/Alien.mkv' }), film('Zoo')]);
  fire(named(host, 'Genre'));
  assert.ok(named(part('choices'), 'All (3)'));
  fire(named(part('choices'), 'Drama (2)'));
  assert.equal(center().title, 'Heat');
  assert.equal(part('status').textContent, 'Showing Heat · 1 of 2');
  fire(named(part('choices'), 'All (3)'));
  fire(named(host, 'A–Z'));
  fire(named(part('genres'), 'Drama'));
  assert.equal(named(host, 'Genre').getAttribute('aria-pressed'), 'true');
  assert.equal(part('trail').textContent, 'Folders / Movies / Drama');
  const save = seconds => rememberPartResume('computer:Heat', seconds ? 'file' : null, seconds, partResumeGeneration());
  save(862);
  assert.equal(part('overlay').textContent, 'Resume 14:22');
  fire(named(part('actions'), 'Resume 14:22'));
  fire(center());
  fire(named(host, '▶ Play'));
  assert.deepEqual(play.mock.calls.map(c => c.arguments[2].startAt), [859, 859, 0]);
  save(0);
  assert.ok(part('overlay').hidden);
  fire(named(host, '☆ Favorite'));
  assert.ok(isFavorite('computer:Heat'));
  assert.ok(named(host, '★ Favorited'));
  assert.ok(named(host, 'Favorites 1'));
  removeFavorite('computer:Heat');
  assert.ok(named(host, '☆ Favorite'));
  assert.equal(center().draggable, true);
  fire(named(part('actions'), '+ Playlist'));
  assert.ok(labelled(host, 'Heat, 1 track'));
  search('Alien');
  fire(named(part('empty'), 'Clear genre filter'));
  assert.equal(center().title, 'Alien');
  search('');
});

test('a refresh of the same movie preserves the playback attempt until user navigation', async t => {
  await environment(t);
  saveSettings({ nowPlayingWikipedia: false });
  const host = createHost();
  const onNavigate = t.mock.fn();
  const showcase = mountFilmShowcase(host, { onNavigate, loadImage: async () => {}, missing: entry => entry.missing });
  t.after(showcase.destroy);
  showcase.update([heat, film('Zoo')]);
  const detail = byClass(host, 'computer-showcase-detail')[0];
  detail.scrollTop = 96;
  showcase.update([film('Heat', { missing: true }), film('Zoo')]);
  assert.equal(detail.scrollTop, 96);
  assert.ok(named(host, 'File missing'));
  assert.equal(onNavigate.mock.callCount(), 0);
  fire(labelled(host, 'Next movie'));
  assert.equal(detail.scrollTop, 0);
  assert.equal(showcase.location().key, 'Zoo');
  assert.equal(onNavigate.mock.callCount(), 1);
  fire(named(host, 'Drama'));
  assert.equal(showcase.location().filter, 'Drama');
  assert.equal(onNavigate.mock.callCount(), 2);
  showcase.update([heat, film('Zoo')]);
  assert.equal(onNavigate.mock.callCount(), 2);
});

test('passive refresh restores the focused detail control for the same movie', async t => {
  await environment(t, (_, n) => [wiki, entity(), labels][n - 1]);
  const host = createHost();
  const showcase = mountFilmShowcase(host, { loadImage: async () => {}, onAddToPlaylist() {} });
  t.after(showcase.destroy);
  const refresh = () => showcase.update([film('Heat', { genre: 'Action' })]);
  refresh();
  await settle();
  for (const label of ['▶ Play', '☆ Favorite', '+ Playlist', 'Wikipedia', 'IMDb', 'Drama']) {
    const original = named(host, label);
    original.focus();
    refresh();
    const restored = named(host, label);
    assert.notEqual(restored, original);
    assert.equal(host.ownerDocument.activeElement === restored, true, label);
    assert.equal(restored.focusOptions.preventScroll, true);
  }
  rememberPartResume('computer:Heat', 'file', 862, partResumeGeneration());
  const resume = () => named(byClass(host, 'computer-showcase-actions')[0], 'Resume 14:22');
  resume().focus();
  refresh();
  assert.equal(host.ownerDocument.activeElement, resume());
  showcase.update([film('Heat', { id: 'replacement' })]);
  assert.equal(host.ownerDocument.activeElement, named(host, '▶ Play'));
  rememberPartResume('computer:Heat', null, 0, partResumeGeneration());
});

test('folder availability rebuilds the showcase with focus on the new Play button', async t => {
  const { host, part, snapshot, publish } = await mount(t, [heat]);
  const doc = host.ownerDocument;
  const play = () => walk(part('actions')).find(el => el.dataset.showcaseAction === 'play');
  const detail = part('detail');
  const original = play();
  original.focus();
  detail.scrollTop = 48;
  publish({ ...snapshot, folders: [{ ...snapshot.folders[0], available: false }] });
  const rebuilt = play();
  assert.notEqual(part('detail'), detail);
  assert.notEqual(rebuilt, original);
  assert.equal(doc.activeElement === rebuilt, true);
  assert.equal(part('detail').scrollTop, 48);
});

test('folder availability rebuild preserves detail scroll while search has focus', async t => {
  const { host, part, snapshot, publish } = await mount(t, [heat]);
  const search = labelled(host, 'Search videos');
  search.focus();
  const detail = part('detail');
  detail.scrollTop = 96;
  publish({ ...snapshot, folders: [{ ...snapshot.folders[0], available: false }] });
  assert.notEqual(part('detail'), detail);
  assert.equal(host.ownerDocument.activeElement, search);
  assert.equal(part('detail').scrollTop, 96);
});

test('async Wikidata genres keep focus on the matching detail button while the filter bar updates', async t => {
  let finish;
  const pendingLabels = new Promise(resolve => { finish = resolve; });
  const { host, part } = await mount(t, [heat], { respond: (_, n) => [wiki, entity(), pendingLabels][n - 1] });
  fire(named(host, 'Genre'));
  const original = named(part('genres'), 'Drama');
  original.focus();
  finish(labels);
  await settle();
  assert.ok(named(part('genres'), 'Crime'));
  assert.ok(named(part('choices'), 'Crime (1)'));
  const restored = named(part('genres'), 'Drama');
  assert.notEqual(restored, original);
  assert.equal(host.ownerDocument.activeElement, restored);
});

test('showcase scrollers keep focused controls above docked video in wide and stacked layouts', () => {
  const css = readFileSync(new URL('../src/styles/computer.css', import.meta.url), 'utf8');
  const clearance = 'scroll-padding-bottom: var(--computer-clearance, 0px);';
  for (const selector of ['.computer-showcase', '.computer-showcase-detail', '.computer-showcase-main']) {
    const rules = css.split(selector + ' {').slice(1).map(block => block.split('}')[0]);
    const scroller = rules.find(rule => rule.includes('overflow: auto;'));
    assert.ok(scroller?.includes(clearance), selector);
    for (const rule of rules) {
      if (rule.includes('scroll-padding')) assert.ok(rule.includes(clearance), selector);
    }
  }
});

test('an empty movie collection has an explicit fallback and no posters', async t => {
  const empty = await mount(t, []);
  assert.ok(named(empty.host, 'No movies found.'));
  assert.equal(empty.slots().length, 0);
});

test('a missing file rejects playback', async t => {
  const { host, center, play } = await mount(t, [film('Lost', { missing: true })]);
  assert.ok(named(host, 'File missing'));
  fire(center());
  assert.ok(center().classList.contains('is-play-rejected'));
  assert.equal(play.mock.callCount(), 0);
});

test('disconnected movie rejects playback on the poster and disables adding to a playlist', async t => {
  const { host, center, play, part } = await mount(t, [heat], { available: false });
  assert.ok(named(host, 'Not connected'));
  assert.ok(named(part('actions'), '+ Playlist').disabled);
  fire(center());
  assert.ok(center().classList.contains('is-play-rejected'));
  assert.equal(play.mock.callCount(), 0);
});

test('delayed lookup cannot replace the next film, and settings changes and destroy abort pending work', async t => {
  const replies = [];
  const { host, requests, part, destroy } = await mount(t, [film('Alien'), heat, film('Zoo')], {
    respond: () => new Promise(resolve => replies.push(resolve)),
  });
  await settle();
  fire(labelled(host, 'Next movie'));
  await settle();
  assert.ok(requests[0].signal.aborted);
  replies[1](wiki);
  await settle();
  replies[2](entity());
  await settle();
  replies[3](labels);
  await settle();
  replies[0](pages(page('Alien')));
  await settle();
  assert.match(part('synopsis').textContent, /^Heat/);
  assert.ok(named(host, 'Michael Mann'));
  assert.equal(named(host, 'IMDb').rel, 'noopener noreferrer');
  assert.equal(getCachedFilmMetadata(film('Alien')), null);
  fire(named(host, 'Genre'));
  assert.ok(named(host, 'Crime (1)'));
  fire(labelled(host, 'Next movie'));
  await settle();
  saveSettings({ nowPlayingWikipedia: false });
  assert.ok(requests[4].signal.aborted);
  assert.match(part('synopsis').textContent, /off/);
  saveSettings({ nowPlayingWikipedia: true });
  await settle();
  destroy();
  assert.ok(requests[5].signal.aborted);
  replies[4](pages(page('Zoo')));
  replies[5](pages(page('Zoo')));
  await settle();
  assert.equal(getCachedFilmMetadata(film('Zoo')), null);
});
