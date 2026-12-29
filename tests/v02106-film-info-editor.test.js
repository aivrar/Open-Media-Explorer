import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closestTagOrClass, FakeElement } from './helpers/fake-dom.js';
import { fakeComputerStars } from './helpers/fake-computer-stars.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import {
  clearFilmOverride, clearFilmOverrides, FILM_GENRE_PRESETS, FILM_OVERRIDES_KEY, filmOverrideKey,
  getFilmOverride, listAllFilmOverrideGenres, onFilmOverridesChange, saveFilmOverride,
} from '../src/lib/film-overrides.js';
import {
  clearFilmMetadataCache, fetchFilmByWikipediaTitle, fetchFilmMetadata, localFilmGenres,
  parseImdbInput, resolveFilmDisplayMetadata,
} from '../src/lib/film-metadata.js';
import { MAX_PROFILE_BYTES, PROFILE_STORAGE_KEYS } from '../src/lib/profile-storage.js';
import { cancelScheduledProfileHandoff } from '../src/lib/profile-transfer.js';
import { purgeDisposableCache } from '../src/lib/settings.js';
import { clearCache, initState, loadComputerStars, saveSettings } from '../src/lib/state.js';
import { showcaseMovie } from '../src/modes/computer-film-showcase.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';

const settle = () => new Promise(setImmediate);
function fire(el, type = 'click', fields = {}) {
  assert.ok(el, 'missing target for ' + type);
  const event = new Event(type, { cancelable: true });
  Object.assign(event, fields);
  el.dispatchEvent(event);
  return event;
}

class Element extends FakeElement {
  closest = closestTagOrClass;
  clientWidth = 1024;
  clientHeight = 520;
  scrollTop = 0;
  scrollLeft = 0;
  style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } };
  get className() { return [...this.classList.values].join(' '); }
  set className(value) { this.classList.values = new Set(value.split(/\s+/)); }
  get textContent() { return this.text + this.children.map(el => el.textContent).join(''); }
  set textContent(value) { this.text = value; this.children?.splice(0); }
  get isConnected() { return this.ownerDocument.body?.contains(this); }
  get parentNode() { return this.parentElement; }
  appendChild(child) { return this.insertBefore(child, null); }
  append(...children) { for (const child of children) this.appendChild(child); }
  insertBefore(child, next) {
    child.remove();
    child.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, child);
    return child;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }
  remove() {
    const siblings = this.parentElement?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(el) { return el === this || this.children.some(child => child.contains(el)); }
  focus() { this.ownerDocument.activeElement = this; }
  querySelectorAll(selector) {
    return this.children.flatMap(el => [
      ...(el.closest(selector) === el ? [el] : []), ...el.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function environment(t) {
  const previous = globalThis.localStorage;
  const storage = new Map();
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  clearFilmMetadataCache();
  t.after(() => {
    cancelScheduledProfileHandoff();
    clearFilmMetadataCache();
    globalThis.localStorage = previous;
  });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  doc.createElement = tag => Object.assign(new Element('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  doc.documentElement = doc.createElement('html');
  doc.documentElement.append(doc.body);
  doc.querySelector = selector => doc.body.querySelector(selector);
  doc.getElementById = () => null;
  const win = doc.defaultView = Object.assign(new EventTarget(), {
    document: doc, innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame: fn => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
    matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    getComputedStyle: () => ({}),
  });
  const host = doc.createElement('main');
  doc.body.append(host);
  const one = selector => host.querySelector(selector);
  const all = selector => host.querySelectorAll(selector);
  const button = name => all('button').find(el => el.textContent === name);
  return { doc, win, host, one, all, button, storage };
}


const film = id => showcaseMovie({ id, title: id, folder: 'movies', rel: 'Movies/' + id + '.mkv', kind: 'video', ext: 'mkv' });
const movie = film('Alpha');
const cache = 'worldmedia.filmmeta.v1';
const title = 'Heat (1995 film)';
const link = 'https://en.wikipedia.org/wiki/Heat_(1995_film)';
const imdb = 'https://www.imdb.com/title/tt0113277/reference/?ref_=example';
const control = 'Wikipedia article link or title';

function article(url) {
  if (url.hostname === 'en.wikipedia.org') return { query: { pages: [{
    title, fullurl: link, extract: 'A crime story.', pageprops: { wikibase_item: 'Q1' },
  }] } };
  const claim = value => [{ mainsnak: { datavalue: { value } } }];
  if (url.searchParams.get('ids') === 'Q1') return { entities: { Q1: { claims: {
    P57: claim({ id: 'Q2' }), P161: claim({ id: 'Q3' }), P136: claim({ id: 'Q4' }),
    P1657: claim({ id: 'Q5' }), P345: claim('tt0113277'),
  } } } };
  return { entities: Object.fromEntries(['Michael Mann', 'Al Pacino', 'crime film', 'R']
    .map((value, i) => ['Q' + (i + 2), { labels: { en: { value } } }])) };
}

async function mount(t, { folder = false, respond = article, enabled = false, entry = movie.entry } = {}) {
  const env = environment(t);
  const { host, doc, win, button, all, one } = env;
  const requests = [];
  const before = globalThis.fetch;
  const stars = fakeComputerStars();
  globalThis.fetch = async (path, options) => {
    if (path.startsWith('/api/v1/proxy?url=')) {
      const url = new URL(decodeURIComponent(path.split('?url=')[1]));
      requests.push({ url, signal: options.signal });
      return Response.json(await respond(url));
    }
    if (path === '/api/v1/cache/purge') return Response.json({ ok: true, data: {} });
    return stars.fetch(path, options);
  };
  resetComputerSessionViewForTests();
  resetControlSession();
  await initState();
  await loadComputerStars();
  saveSettings({
    computerFileView: 'showcase', computerVideoView: folder ? 'folders' : 'showcase',
    computerFolderLayout: 'inline', nowPlayingWikipedia: enabled,
  });
  const snapshot = {
    loaded: true, revision: 1, items: [entry, film('Beta').entry],
    folders: [{ id: 'movies', path: 'D:\\Media', available: true }], status: { scanning: false, ffprobe: true },
  };
  let update;
  const library = {
    getComputerLibrary: () => snapshot, subscribeComputerLibrary(fn) { update = fn; return () => {}; },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability() {},
  };
  const play = t.mock.fn();
  const destroy = renderComputer(host, { doc, win, library, play, loadImage: async () => {} });
  t.after(async () => {
    destroy();
    await settle();
    resetComputerSessionViewForTests();
    resetControlSession();
    globalThis.fetch = before;
  });
  fire(button('Videos 2'));
  if (folder) fire(all('.computer-album-card').find(el => el.textContent.includes('Movies')));
  const part = name => one('.computer-showcase-' + name);
  assert.equal(one('.computer-showcase').classList.contains('is-embedded'), folder);
  const input = label => [...all('input'), ...all('textarea')].find(el => el.getAttribute('aria-label') === label);
  const toggle = label => part('edit-genres').children.find(el => el.textContent === label);
  const click = label => fire(one('.computer-showcase').querySelectorAll('button').find(el => el.textContent === label));
  const scan = () => update({ ...snapshot, revision: 2, folders: [...snapshot.folders],
    items: [...snapshot.items.map(item => ({ ...item })), film('Aardvark').entry] });
  return { ...env, destroy, requests, play, part, input, click, toggle, scan };
}

test('film edits use only the current profile allowlists', () => {
  assert.ok(PROFILE_STORAGE_KEYS.includes(FILM_OVERRIDES_KEY));
  const runtime = readFileSync(new URL('../worldmedia_runtime.py', import.meta.url), 'utf8');
  const keys = name => runtime.split(name + ' = frozenset({')[1].split('})')[0];
  assert.ok(keys('PROFILE_TRANSFER_KEYS').includes('"' + FILM_OVERRIDES_KEY + '"'));
  assert.ok(!keys('LEGACY_PROFILE_TRANSFER_KEYS').includes(FILM_OVERRIDES_KEY));
});

test('stable keys, bounded fields, patching, genre normalization and change notifications', t => {
  environment(t);
  const changes = [];
  const stop = onFilmOverridesChange(key => changes.push(key));
  t.after(stop);
  assert.equal(filmOverrideKey(movie), 'computer:Alpha');
  assert.equal(filmOverrideKey({ entry: { id: ' 12\x00\n3 ' } }), 'computer:123');
  assert.equal(filmOverrideKey({ title: 'Heat', year: 1995 }), 'film:heat::1995');
  assert.equal(saveFilmOverride({}, { rating: 'R' }).ok, false);
  const names = Array.from({ length: 20 }, (_, i) => '  ' + i + 'x'.repeat(90));
  const result = saveFilmOverride(movie, {
    wikiTitle: link, imdbId: imdb, synopsis: '  ' + 'a'.repeat(1700), tagline: 'b'.repeat(250),
    directors: names, cast: names, rating: 'c'.repeat(24), genres: ['drama', 'Drama', 'sci fi', 'Neo-Noir'],
  });
  assert.equal(result.ok, true);
  const entry = getFilmOverride({ ...movie, title: 'Renamed' });
  assert.deepEqual(entry, result.override);
  assert.equal(entry.wikiTitle, title);
  assert.equal(entry.imdbId, 'tt0113277');
  assert.equal(entry.synopsis.length, 1600);
  assert.equal(entry.tagline.length, 240);
  assert.equal(entry.rating.length, 16);
  assert.equal(entry.directors.length, 8);
  assert.equal(entry.cast.length, 16);
  assert.ok(entry.updatedAt && entry.cast.every(n => n.length === 80 && !n.startsWith(' ')));
  assert.deepEqual(listAllFilmOverrideGenres(), ['Drama', 'Neo-Noir', 'Sci-Fi']);
  assert.deepEqual(localFilmGenres(movie), ['Drama', 'Sci-Fi', 'Neo-Noir']);
  assert.equal(saveFilmOverride(movie, { rating: ' PG ', genres: names }).ok, true);
  assert.equal(getFilmOverride(movie).rating, 'PG');
  assert.equal(getFilmOverride(movie).genres.length, 12);
  assert.equal(getFilmOverride(movie).genres[0].length, 48);
  assert.equal(getFilmOverride(movie).wikiTitle, title);
  assert.equal(clearFilmOverride(movie), true);
  assert.equal(getFilmOverride(movie), null);
  clearFilmOverrides();
  assert.deepEqual(changes, ['computer:Alpha', 'computer:Alpha', 'computer:Alpha', '']);
});

test('invalid inputs never overwrite an existing edit or become external links', t => {
  const { storage } = environment(t);
  assert.equal(parseImdbInput(''), '');
  for (const value of [imdb, 'tt0113277', 'https://imdb.com/title/tt0113277/']) {
    assert.equal(parseImdbInput(value), 'tt0113277');
  }
  saveFilmOverride(movie, { synopsis: 'Keep' });
  for (const value of ['javascript:alert(1)', 'https://bad.example/wiki/X', 'https://fr.wikipedia.org/wiki/X',
    'bad.example/wiki/X', 'https:/bad.example/wiki/X',
    'https://en.wikipedia.org@bad.example/wiki/X', 'https://en.wikipedia.org/wiki/Category:Films']) {
    assert.equal(saveFilmOverride(movie, { wikiTitle: value }).ok, false);
  }
  for (const value of ['tt1234', 'tt1234567890123', 'tt0113277/evil', 'javascript:foo', link,
    'https://imdb.com.evil.test/title/tt0113277/', 'http://imdb.com/title/tt0113277/', 'https://imdb.com/title/tt0113277x']) {
    assert.equal(parseImdbInput(value), null);
    assert.equal(saveFilmOverride(movie, { imdbId: value }).ok, false);
  }
  assert.equal(getFilmOverride(movie).synopsis, 'Keep');
  storage.set(FILM_OVERRIDES_KEY, JSON.stringify({ items: { 'computer:Alpha': { wikiTitle: 'javascript:bad', imdbId: link } } }));
  assert.equal(getFilmOverride(movie), null);
});

test('oldest edits are evicted by count, UTF-8 bytes and remaining profile budget, latest write is atomic', t => {
  const { storage } = environment(t);
  const key = FILM_OVERRIDES_KEY;
  const items = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['computer:' + i, { rating: 'R' }]));
  storage.set(key, JSON.stringify({ v: 1, items }));
  assert.ok(saveFilmOverride(movie, { synopsis: 'New' }).ok);
  assert.equal(Object.keys(JSON.parse(storage.get(key)).items).length, 500);
  assert.equal(getFilmOverride(film('499')), null);
  for (let i = 0; i < 34; i++) assert.ok(saveFilmOverride(film('large' + i), { synopsis: '語'.repeat(1600) }).ok);
  assert.ok(Buffer.byteLength(storage.get(key)) <= 128 * 1024);
  assert.equal(getFilmOverride(film('large0')), null);
  assert.ok(getFilmOverride(film('large33')));
  storage.set('worldmedia.volume.v1', 'x'.repeat(MAX_PROFILE_BYTES - 180));
  assert.ok(saveFilmOverride(movie, { rating: 'PG' }).ok);
  const before = storage.get(key);
  assert.equal(Object.keys(JSON.parse(before).items).length, 1);
  assert.equal(saveFilmOverride(movie, { synopsis: 'x'.repeat(500) }).ok, false);
  assert.equal(storage.get(key), before);
});

for (const folder of [false, true]) {
  test((folder ? 'folder' : 'standalone') + ' scan keeps the same focused editor and draft by movie key', async t => {
    const { part, click, input, scan, doc } = await mount(t, { folder });
    click('Edit info');
    const draft = input('Synopsis');
    draft.focus();
    draft.value = 'My notes';
    scan();
    assert.ok(input('Synopsis') === draft);
    assert.ok(doc.activeElement === draft);
    assert.match(part('status').textContent, /Alpha/);
    click('Save');
    assert.equal(part('editor'), null);
    assert.equal(part('synopsis').textContent, 'My notes');
  });

  test((folder ? 'folder' : 'standalone') + ' showcase edits offline, keeps keyboard focus and resets a filtered movie', async t => {
    const { part, click, toggle, button, doc, input, requests, play, all } = await mount(t, { folder });
    assert.equal(button('Edit info').dataset.showcaseAction, 'edit');
    click('Genre');
    click('Edit info');
    assert.equal(doc.activeElement, input(control));
    assert.equal(button('Reset to auto'), undefined);
    for (const name of FILM_GENRE_PRESETS) assert.equal(toggle(name).getAttribute('aria-pressed'), 'false');
    for (const name of ['Drama', 'Romance', 'Crime', 'Crime']) fire(toggle(name));
    assert.equal(toggle('Drama').getAttribute('aria-pressed'), 'true');
    assert.equal(toggle('Crime').getAttribute('aria-pressed'), 'false');
    input('Add genre').value = 'cult hit';
    fire(input('Add genre'), 'keydown', { key: 'Enter' });
    assert.equal(toggle('Cult Hit').getAttribute('aria-pressed'), 'true');
    input('Add genre').value = 'drama';
    click('Add');
    const synopsis = '<img src=x onerror=bad()> & text';
    input('Synopsis').value = synopsis;
    input('Directors').value = ' One, Two ';
    input('Cast').value = ' Three ,Four';
    input('Rating').value = 'PG-13';
    input('IMDb link or ID').value = 'javascript:bad';
    click('Save');
    assert.match(part('edit-status').textContent, /IMDb/);
    assert.equal(getFilmOverride(movie), null);
    input('IMDb link or ID').value = imdb;
    for (const key of ['ArrowRight', 'ArrowLeft', ' ']) {
      assert.equal(fire(input('Synopsis'), 'keydown', { key }).defaultPrevented, false);
      assert.equal(fire(part('editor'), 'keydown', { key }).defaultPrevented, false);
    }
    assert.equal(play.mock.callCount(), 0);
    assert.match(part('status').textContent, /Alpha/);
    click('Save');
    assert.equal(part('editor'), null);
    assert.equal(doc.activeElement, button('Edit info'));
    assert.equal(part('synopsis').textContent, synopsis);
    assert.equal(part('synopsis').children.length, 0);
    assert.equal(part('rating').textContent, 'PG-13');
    assert.deepEqual(all('.computer-showcase-people').map(el => el.textContent), ['OneTwo', 'ThreeFour']);
    assert.equal(part('source').href, 'https://www.imdb.com/title/tt0113277/');
    assert.deepEqual(localFilmGenres(movie), ['Drama', 'Romance', 'Cult Hit']);
    for (const name of localFilmGenres(movie)) assert.ok(button(name + ' (1)'));
    click('Cult Hit (1)');
    click('Edit info');
    assert.equal(input('Synopsis').value, synopsis);
    input('Synopsis').value = 'discard';
    assert.ok(fire(part('editor'), 'keydown', { key: 'Escape' }).defaultPrevented);
    assert.equal(doc.activeElement, button('Edit info'));
    assert.equal(part('synopsis').textContent, synopsis);
    click('Edit info');
    click('Reset to auto');
    assert.equal(doc.activeElement, button('Edit info'));
    assert.equal(getFilmOverride(movie), null);
    assert.equal(button('Cult Hit (1)'), undefined);
    assert.equal(button('Drama (1)'), undefined);
    assert.match(part('status').textContent, /Alpha.*1 of 2/);
    assert.equal(requests.length, 0);
  });
}

test('concurrent exact articles keep distinct capitalization in pending and persisted lookups', async t => {
  const { requests, storage } = await mount(t, { respond(url) {
    const title = url.searchParams.get('titles');
    return { query: { pages: [{ title, extract: title + ' synopsis' }] } };
  } });
  const titles = ['Red (film)', 'RED (film)'];
  const articles = await Promise.all(titles.map(name => fetchFilmByWikipediaTitle(name)));
  assert.deepEqual(articles.map(data => data.wikiTitle), titles);
  assert.deepEqual(requests.map(({ url }) => url.searchParams.get('titles')), titles);
  const cached = new Map(JSON.parse(storage.get(cache)));
  for (const name of titles) {
    assert.equal(cached.get('wiki:' + name).synopsis, name + ' synopsis');
    const alias = 'r' + name.slice(1).replace(' ', '_');
    assert.equal((await fetchFilmByWikipediaTitle(alias)).synopsis, name + ' synopsis');
  }
  assert.equal(requests.length, 2);
});

test('exact article preview validates inputs, batches credits and keeps only changes after cache purge', async t => {
  const { part, click, input, button, toggle, requests, storage } = await mount(t);
  click('Edit info');
  const wiki = input(control);
  wiki.value = 'https://example.org/wiki/Heat';
  for (const action of ['Look up', 'Save']) {
    click(action);
    assert.match(part('edit-status').textContent, /Wikipedia/);
    assert.equal(wiki.getAttribute('aria-invalid'), 'true');
  }
  assert.equal(requests.length, 0);
  wiki.value = link;
  click('Look up');
  assert.ok(button('Look up').disabled && button('Save').disabled);
  click('Look up');
  click('Save');
  await settle();
  assert.equal(requests.length, 3);
  const [page, claims, labels] = requests.map(r => r.url);
  assert.equal(page.origin, 'https://en.wikipedia.org');
  assert.deepEqual(Object.fromEntries(page.searchParams), {
    action: 'query', titles: title, prop: 'extracts|info|pageprops', exintro: '1', explaintext: '1',
    exchars: '900', inprop: 'url', ppprop: 'wikibase_item|disambiguation', redirects: '1', formatversion: '2', format: 'json',
  });
  assert.equal(claims.origin, 'https://www.wikidata.org');
  assert.equal(claims.searchParams.get('ids'), 'Q1');
  assert.equal(labels.searchParams.get('ids'), 'Q2|Q3|Q4|Q5');
  assert.equal(input('Synopsis').value, 'A crime story.');
  assert.equal(input('Directors').value, 'Michael Mann');
  assert.equal(input('Cast').value, 'Al Pacino');
  assert.equal(input('Rating').value, 'R');
  assert.equal(input('IMDb link or ID').value, 'tt0113277');
  assert.equal(toggle('Crime').getAttribute('aria-pressed'), 'true');
  assert.equal(getFilmOverride(movie), null);
  input('Synopsis').value = 'My own story';
  click('Save');
  assert.equal(part('synopsis').textContent, 'My own story');
  assert.equal(part('source').href, link);
  assert.equal(getFilmOverride(movie).wikiTitle, title);
  assert.equal(getFilmOverride(movie).directors, undefined);
  assert.equal(JSON.parse(storage.get(cache))[0][0], 'wiki:Heat (1995 film)');
  assert.equal((await fetchFilmByWikipediaTitle(title)).synopsis, 'A crime story.');
  assert.equal((await fetchFilmMetadata(movie)).directors, undefined);
  assert.equal(requests.length, 3);
  await purgeDisposableCache();
  assert.equal(storage.has(cache), false);
  assert.equal(getFilmOverride(movie).synopsis, 'My own story');
  assert.equal((await fetchFilmMetadata(movie)).synopsis, 'My own story');
  assert.equal(requests.length, 3);
  saveSettings({ nowPlayingWikipedia: true });
  await settle();
  assert.equal(requests[3].url.searchParams.get('titles'), title);
  const merged = await fetchFilmMetadata(movie);
  assert.deepEqual(merged.cast, ['Al Pacino']);
  assert.equal(merged.synopsis, 'My own story');
  assert.equal(merged.wikiTitle, title);
  assert.equal(merged.wikiUrl, link);
  assert.equal(merged.rating, 'R');
  assert.equal(resolveFilmDisplayMetadata(movie, merged, { imdbId: 'tt12345' }).imdbUrl, 'https://www.imdb.com/title/tt12345/');
  await clearCache();
  assert.equal(storage.has(FILM_OVERRIDES_KEY), false);
  assert.equal(getFilmOverride(movie), null);
});

function matchedArticle(url) {
  if (url.searchParams.has('generator')) return { query: { pages: [{
    title: 'Alpha (film)', fullurl: 'https://en.wikipedia.org/wiki/Alpha_(film)',
    extract: 'Alpha is a film.', pageprops: { wikibase_item: 'Q1' },
  }] } };
  return article(url);
}

test('clearing all genres suppresses folder, file and Wikidata genres across reload until Reset to auto', async t => {
  const entry = { ...movie.entry, rel: 'Drama/Alpha.mkv', genre: 'Western' };
  const { click, toggle, part, all, storage } = await mount(t, { enabled: true, respond: matchedArticle, entry });
  await settle();
  const names = ['Crime', 'Drama', 'Western'];
  const pills = () => part('genres').children.map(el => el.textContent).sort();
  const counts = () => part('choices').children.map(el => el.textContent);
  click('Genre');
  const automatic = ['All (2)', ...names.map(name => name + ' (1)')];
  assert.deepEqual(counts(), automatic);
  click('Edit info');
  for (const name of names) {
    assert.equal(toggle(name).getAttribute('aria-pressed'), 'true');
    fire(toggle(name));
  }
  click('Save');
  assert.deepEqual(JSON.parse(storage.get(FILM_OVERRIDES_KEY)).items[filmOverrideKey(movie)].genres, []);
  assert.deepEqual(pills(), []);
  assert.deepEqual(counts(), ['All (2)']);

  const view = all('select').find(el => el.getAttribute('aria-label') === 'Video view');
  for (const mode of ['movies', 'showcase']) {
    view.value = mode;
    fire(view, 'change');
  }
  click('Genre');
  assert.deepEqual(getFilmOverride(movie).genres, []);
  assert.deepEqual((await fetchFilmMetadata(movie)).genres, []);
  assert.deepEqual(pills(), []);
  assert.deepEqual(counts(), ['All (2)']);
  click('Edit info');
  for (const name of names) assert.equal(toggle(name).getAttribute('aria-pressed'), 'false');
  click('Reset to auto');
  assert.equal(getFilmOverride(movie), null);
  assert.deepEqual(pills(), names);
  assert.deepEqual(counts(), automatic);
});

test('editing a matched film replaces only selected fields and keeps a same-title file independent', async t => {
  const { click, input, toggle, part, button, requests, storage } = await mount(t, { enabled: true, respond: matchedArticle });
  await settle();
  click('Genre');
  click('Edit info');
  assert.equal(input(control).value, 'Alpha (film)');
  assert.equal(input('Directors').value, 'Michael Mann');
  assert.equal(toggle('Crime').getAttribute('aria-pressed'), 'true');
  fire(toggle('Crime'));
  fire(toggle('Western'));
  input('Rating').value = 'PG';
  click('Save');
  assert.equal(button('Crime (1)'), undefined);
  assert.ok(button('Western (1)'));
  assert.equal(part('rating').textContent, 'PG');
  assert.equal(part('synopsis').textContent, 'Alpha is a film.');
  assert.equal(getFilmOverride(movie).wikiTitle, undefined);
  assert.equal(getFilmOverride(movie).synopsis, undefined);
  const other = await fetchFilmMetadata({ ...movie, entry: { ...movie.entry, id: 'other' } });
  assert.deepEqual(other.genres, ['Crime']);
  assert.equal(other.rating, 'R');
  assert.equal(requests.length, 3);
  await fetchFilmByWikipediaTitle('Alpha (film)');
  assert.deepEqual(JSON.parse(storage.get(cache)).map(([key]) => key), ['alpha', 'wiki:Alpha (film)']);
  click('Edit info');
  click('Reset to auto');
  assert.ok(button('Crime (1)'));
  assert.equal(button('Western (1)'), undefined);
  assert.equal(part('rating').textContent, 'R');
});

test('Save checks an exact title directly, then Reset retries an earlier automatic miss', async t => {
  let found = false;
  const { input, click, part, requests } = await mount(t, { enabled: true, respond(url) {
    if (!url.searchParams.has('generator')) return article(url);
    return { query: { pages: found ? [{ title: 'Alpha (film)', extract: 'Alpha is a film.' }] : [] } };
  } });
  await settle();
  assert.match(part('synopsis').textContent, /Edit info/);
  click('Edit info');
  input(control).value = title;
  input('Cast').value = 'Custom';
  click('Save');
  await settle();
  assert.equal(part('editor'), null);
  assert.equal(part('synopsis').textContent, 'A crime story.');
  assert.deepEqual(getFilmOverride(movie).cast, ['Custom']);
  assert.equal(requests.length, 4);
  click('Genre');
  assert.ok(part('choices').textContent.includes('Crime (1)'));
  found = true;
  click('Edit info');
  click('Reset to auto');
  await settle();
  assert.equal(requests.length, 5);
  assert.equal(requests[4].url.searchParams.get('gsrsearch'), 'Alpha film');
  assert.equal(part('synopsis').textContent, 'Alpha is a film.');
  assert.ok(!part('choices').textContent.includes('Crime'));
});

test('missing and ambiguous articles and storage failure keep the draft open', async t => {
  const { click, input, part, storage } = await mount(t, { respond: url => ({ query: { pages: [
    url.searchParams.get('titles') === 'Missing' ? { missing: true } : { extract: 'Ambiguous', pageprops: { disambiguation: '' } },
  ] } }) });
  click('Edit info');
  for (const value of ['Missing', 'Ambiguous']) {
    input(control).value = value;
    click('Look up');
    await settle();
    assert.match(part('edit-status').textContent, /No article/);
  }
  input(control).value = '';
  input('Synopsis').value = 'Draft';
  storage.set('worldmedia.volume.v1', 'x'.repeat(MAX_PROFILE_BYTES));
  click('Save');
  assert.match(part('edit-status').textContent, /storage/);
  assert.equal(input('Synopsis').value, 'Draft');
  click('Cancel');
  assert.equal(getFilmOverride(movie), null);
});

test('Cancel, movie change and destruction abort pending exact article requests without late writes', async t => {
  const replies = [];
  const { click, input, requests, destroy, part, all, doc, button, storage } = await mount(t, {
    folder: true, respond: () => new Promise(resolve => replies.push(resolve)),
  });
  for (const action of ['cancel', 'switch', 'destroy']) {
    click('Edit info');
    input(control).value = title;
    click(action === 'switch' ? 'Save' : 'Look up');
    await settle();
    if (action === 'cancel') {
      click('Cancel');
      assert.equal(doc.activeElement, button('Edit info'));
    } else if (action === 'switch') fire(all('button').find(el => el.getAttribute('aria-label') === 'Next movie'));
    else destroy();
    assert.equal(part('editor'), null);
    assert.ok(requests.at(-1).signal.aborted);
    replies.shift()(article(requests.at(-1).url));
    await settle();
    assert.equal(storage.has(cache), false);
    assert.equal(getFilmOverride(movie), null);
  }
  assert.equal(requests.length, 3);
});
