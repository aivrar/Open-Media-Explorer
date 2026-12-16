import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  checkWikipediaTarget, clearWikipediaCache, fetchWikipediaSummary, isRelevantWikipediaTitle, parseWikipediaTarget,
  pickExactWikipediaPage, pickWikipediaPage, WIKIPEDIA_TARGET_ERRORS, wikipediaQueryFor,
} from '../src/lib/wikipedia.js';
import {
  clearWikipediaOverrides, getWikipediaOverride, listWikipediaOverrides, MAX_WIKIPEDIA_OVERRIDES, onWikipediaOverridesChange,
  removeWikipediaOverride, setWikipediaOverride, WIKIPEDIA_OVERRIDES_KEY,
} from '../src/lib/wikipedia-overrides.js';
import { PROFILE_STORAGE_KEYS } from '../src/lib/profile-storage.js';
import { clearCache } from '../src/lib/state.js';
import { mountNowPlaying } from '../src/modes/now-playing.js';
import { FakeElement } from './helpers/fake-dom.js';

test('wikipediaQueryFor picks artist, movie, show, radio song artist, or cleaned station name', () => {
  const song = {
    id: 'computer:1', source: 'computer', type: 'audio', title: 'So What',
    _extra: { computer: { id: '1', artist: 'Miles Davis', album: 'Kind of Blue' } },
  };
  assert.deepEqual(wikipediaQueryFor(song), {
    query: 'Miles Davis', subject: 'Miles Davis', cacheKey: 'music:miles davis',
  });

  const compilation = {
    id: 'computer:2', source: 'computer', type: 'audio', title: 'Track 1',
    _extra: { computer: { id: '2', artist: 'Various Artists', album: 'Jazz Classics' } },
  };
  assert.equal(wikipediaQueryFor(compilation).subject, 'Jazz Classics');

  const movie = {
    id: 'computer:3', source: 'computer', type: 'video', title: 'Blade Runner (1982)',
    _extra: { computer: { id: '3' } },
  };
  assert.deepEqual(wikipediaQueryFor(movie), {
    query: 'Blade Runner film', subject: 'Blade Runner', cacheKey: 'film:blade runner',
  });

  const show = {
    id: 'computer:4', source: 'computer', type: 'video', title: 'Pilot',
    _extra: { computer: { id: '4', show: 'The Wire' } },
  };
  assert.equal(wikipediaQueryFor(show).query, 'The Wire television series');

  const radio = { id: 'rb:1', source: 'radio-browser', type: 'radio', title: 'SomaFM Groove Salad (128k MP3)' };
  assert.equal(wikipediaQueryFor(radio, { itemId: 'rb:1', title: 'Pink Floyd - Time' }).subject, 'Pink Floyd');
  assert.equal(wikipediaQueryFor(radio, null).subject, 'SomaFM Groove Salad');

  const tv = { id: 'iptv-org:RedBullTV.at', source: 'iptv-org', type: 'tv', title: 'Red Bull TV' };
  assert.equal(wikipediaQueryFor(tv).subject, 'Red Bull TV');
});

test('isRelevantWikipediaTitle and pickWikipediaPage skip disambiguations and unrelated matches', () => {
  assert.equal(isRelevantWikipediaTitle('Miles Davis', 'Miles Davis'), true);
  assert.equal(isRelevantWikipediaTitle('SomaFM Groove Salad', 'SomaFM'), true);
  assert.equal(isRelevantWikipediaTitle('The Lanternmen', 'Lantern'), false);
  assert.equal(isRelevantWikipediaTitle('Bram Ostrander', 'Bram Stoker'), false);

  const picked = pickWikipediaPage({
    1: { index: 1, title: 'Soma', pageprops: { disambiguation: '' }, extract: 'Soma may refer to several different things.' },
    2: { index: 2, title: 'Unrelated Page', extract: 'A completely unrelated article with plenty of text to read.' },
    3: {
      index: 3,
      title: 'SomaFM',
      fullurl: 'https://en.wikipedia.org/wiki/SomaFM',
      extract: 'SomaFM is a multi-channel Internet radio station.\n\nIt is listener-supported.',
    },
  }, 'SomaFM Groove Salad');
  assert.equal(picked.title, 'SomaFM');
  assert.deepEqual(picked.paragraphs, [
    'SomaFM is a multi-channel Internet radio station.',
    'It is listener-supported.',
  ]);
  assert.equal(picked.url, 'https://en.wikipedia.org/wiki/SomaFM');
});

test('fetchWikipediaSummary caches results and respects abort signals', async () => {
  clearWikipediaCache();
  let calls = 0;
  const getJsonImpl = async () => {
    calls += 1;
    return {
      query: {
        pages: {
          10: {
            index: 1,
            title: 'Red Bull TV',
            fullurl: 'https://en.wikipedia.org/wiki/Red_Bull_TV',
            extract: 'Red Bull TV is an online television channel owned by Red Bull GmbH.',
          },
        },
      },
    };
  };
  const spec = { query: 'Red Bull TV', subject: 'Red Bull TV', cacheKey: 'channel:red bull tv' };
  const first = await fetchWikipediaSummary(spec, { getJsonImpl });
  const second = await fetchWikipediaSummary(spec, { getJsonImpl });
  assert.equal(calls, 1);
  assert.equal(first.title, 'Red Bull TV');
  assert.deepEqual(second, first);
});

test('Now Playing shows Wikipedia summary in its own look, hides when disabled, and aborts on destroy', async () => {
  const listeners = new Map();
  const subscribe = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  };
  const emit = (event, value) => { for (const fn of listeners.get(event) || []) fn(value); };

  const doc = {
    visibilityState: 'visible',
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      };
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const host = doc.createElement('div');
  const settings = { nowPlayingWikipedia: true, nowPlayingSurprise: false, enabledSources: {} };
  const item = { id: 'iptv-org:RedBullTV.at', source: 'iptv-org', type: 'tv', delivery: 'live', title: 'Red Bull TV' };
  let aborted = false;
  let resolveFetch;
  const fetchWikipedia = (_spec, { signal }) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { aborted = true; });
    resolveFetch = resolve;
  });

  const view = mountNowPlaying(host, {
    doc,
    win: {},
    subscribe,
    getCurrentItem: () => item,
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => true,
    isAdvancing: () => true,
    isSilent: () => false,
    getSettings: () => settings,
    getMode: () => 'now-playing',
    saveSettings: (patch) => Object.assign(settings, patch),
    isFavorite: () => false,
    addFavorite() {},
    removeFavorite() {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ groupOf: () => '', nameOf: () => '' }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, destroy() {} }),
    playClock: { played: () => 0, running: false, itemId: '' },
    loadImage: async () => {},
    resolveArtwork: async () => {},
    customSourceFor: () => '',
    onStationImagesChange: () => () => {},
    playedStream: () => null,
    bestStream: () => null,
    openMode() {},
    setTimer: () => 1,
    clearTimer() {},
    fetchWikipedia,
  });

  // Issue #6: while the entry loads, the box holds its space unseen, so its
  // arrival does not push the tab around.
  assert.equal(view.parts.wiki.hidden, false);
  assert.equal(view.parts.wiki.classList.contains('is-pending'), true);
  resolveFetch({
    title: 'Red Bull TV',
    paragraphs: ['Red Bull TV is an online television channel owned by Red Bull GmbH.'],
    url: 'https://en.wikipedia.org/wiki/Red_Bull_TV',
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(view.parts.wiki.hidden, false);
  assert.equal(view.parts.wiki.classList.contains('is-pending'), false);
  assert.equal(view.parts.wikiHeading.textContent, 'About Red Bull TV');
  assert.equal(view.parts.wikiBody.children[0].textContent, 'Red Bull TV is an online television channel owned by Red Bull GmbH.');

  settings.nowPlayingWikipedia = false;
  emit('settings-change', settings);
  assert.equal(view.parts.wiki.hidden, true);

  settings.nowPlayingWikipedia = true;
  emit('settings-change', settings);
  view.destroy();
  assert.equal(aborted, true);
});

/* ---------------- Choosing the article (Discussion #8) ---------------- */

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    _map: map,
  };
}

function useStorage(t) {
  const prev = globalThis.localStorage;
  const storage = makeStorage();
  globalThis.localStorage = storage;
  t.after(() => { globalThis.localStorage = prev; });
  return storage;
}

test('parseWikipediaTarget accepts English Wikipedia article links and exact titles only', () => {
  assert.deepEqual(parseWikipediaTarget('https://en.wikipedia.org/wiki/Crumb_(band)'), {
    title: 'Crumb (band)', url: 'https://en.wikipedia.org/wiki/Crumb_(band)',
  });
  assert.equal(parseWikipediaTarget('http://en.wikipedia.org/wiki/Crumb_(band)').title, 'Crumb (band)');
  assert.deepEqual(parseWikipediaTarget('  https://en.m.wikipedia.org/wiki/Crumb_(band)#History  '), {
    title: 'Crumb (band)', url: 'https://en.wikipedia.org/wiki/Crumb_(band)',
  });
  assert.equal(parseWikipediaTarget('en.wikipedia.org/wiki/Crumb_%28band%29').title, 'Crumb (band)');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/w/index.php?title=Crumb_(band)&oldid=1').title, 'Crumb (band)');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/wiki/AC/DC').title, 'AC/DC');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/wiki/C%2B%2B').title, 'C++');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/wiki/Beyonc%C3%A9').title, 'Beyonc\u00e9');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/wiki/Star_Wars:_Episode_IV').title, 'Star Wars: Episode IV');
  assert.equal(parseWikipediaTarget('Star Wars: A New Hope').title, 'Star Wars: A New Hope');
  assert.equal(parseWikipediaTarget('//en.wikipedia.org/wiki/Crumb_(band)').title, 'Crumb (band)');
  assert.equal(parseWikipediaTarget('https://EN.WIKIPEDIA.ORG/wiki/Crumb_(band)').title, 'Crumb (band)');
  assert.equal(parseWikipediaTarget('en.m.wikipedia.org/w/index.php?title=Crumb_(band)').title, 'Crumb (band)');
  assert.equal(parseWikipediaTarget('https://en.wikipedia.org/wiki/AC%2FDC').title, 'AC/DC');
  // Plain titles: trimmed, underscores read as spaces, first letter up like Wikipedia.
  assert.deepEqual(parseWikipediaTarget('  crumb (band) '), {
    title: 'Crumb (band)', url: 'https://en.wikipedia.org/wiki/Crumb_(band)',
  });
  assert.equal(parseWikipediaTarget('Blade_Runner').title, 'Blade Runner');

  for (const bad of [
    '', '   ', null, undefined, 42,
    'https://evil.example/wiki/Foo',
    'https://en.wikipedia.org.evil.example/wiki/Foo',
    'https://fr.wikipedia.org/wiki/Paris',
    'https://user:pw@en.wikipedia.org/wiki/Foo',
    'https://en.wikipedia.org:8443/wiki/Foo',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://en.wikipedia.org/wiki/Foo',
    'https://en.wikipedia.org/',
    'https://en.wikipedia.org/wiki/',
    'https://en.wikipedia.org/w/api.php?action=query',
    'https://en.wikipedia.org/wiki/Special:Random',
    'https://en.wikipedia.org/wiki/Talk:Crumb_(band)',
    'https://en.wikipedia.org/wiki/User:Jimbo_Wales',
    'https://en.wikipedia.org/wiki/File:Crumb.jpg',
    'https://en.wikipedia.org/wiki/Template:Infobox',
    'https://en.wikipedia.org/wiki/Wikipedia:About',
    'https://en.wikipedia.org/wiki/Help:Contents',
    'https://en.wikipedia.org/wiki/Portal:Music',
    'https://en.wikipedia.org/wiki/Draft:Crumb',
    'https://en.wikipedia.org/wiki/Module:Citation',
    'https://en.wikipedia.org/wiki/MediaWiki:Common.css',
    'Category:Rock bands',
    '//evil.example/wiki/Foo',
    'simple.wikipedia.org/wiki/Cat',
    'wikipedia.org/wiki/Cat',
    'https://en.wikipedia.org/wiki/%E0%A4%A',
    'https://en.wikipedia.org/wiki/Foo%ZZ',
    'https://en.wikipedia.org/wiki/Foo%00Bar',
    'https://en.wikipedia.org/wiki/Foo%23Bar',
    'https://en.wikipedia.org/w/index.php?title=Foo%23Bar',
    'https://en.wikipedia.org/w/index.php?title=%E0%A4%A',
    'https://en.wikipedia.org/wiki/%2FFoo',
    'https://en.wikipedia.org/wiki/Foo%2F',
    'https://en.wikipedia.org/wiki/Foo%2F..',
    'https://en.wikipedia.org/wiki//Foo',
    'https://en.wikipedia.org/wiki/Crumb_(band)/',
    '/LeadingSlash',
    'TrailingSlash/',
    'Foo/.',
    'Foo/..',
    'Foo#Bar',
    'Foo~~~Bar',
    'Bad [title]',
    'Tab\there',
    'x'.repeat(256),
    'https://en.wikipedia.org/wiki/' + 'a'.repeat(2040),
  ]) {
    assert.equal(parseWikipediaTarget(bad), null, String(bad));
  }
  assert.equal(checkWikipediaTarget('').error, WIKIPEDIA_TARGET_ERRORS.empty);
  assert.equal(checkWikipediaTarget('https://evil.example/wiki/Foo').error, WIKIPEDIA_TARGET_ERRORS.host);
  assert.equal(checkWikipediaTarget('simple.wikipedia.org/wiki/Cat').error, WIKIPEDIA_TARGET_ERRORS.host);
  assert.equal(checkWikipediaTarget('wikipedia.org/wiki/Cat').error, WIKIPEDIA_TARGET_ERRORS.host);
  assert.equal(checkWikipediaTarget('javascript:alert(1)').error, WIKIPEDIA_TARGET_ERRORS.host);
  assert.equal(checkWikipediaTarget('https://en.wikipedia.org/wiki/Special:Random').error, WIKIPEDIA_TARGET_ERRORS.notArticle);
  assert.equal(checkWikipediaTarget('Crumb (band)').error, '');
});

test('an override is fetched by exact title, skips the relevance check, and keeps its own cache', async () => {
  clearWikipediaCache();
  const urls = [];
  const pages = {
    'Lila Ramani': { pageid: 7, title: 'Lila Ramani', fullurl: 'https://en.wikipedia.org/wiki/Lila_Ramani', extract: 'Lila Ramani sings in Crumb.' },
    'Crumb (band)': { pageid: 8, title: 'Crumb (band)', fullurl: 'https://en.wikipedia.org/wiki/Crumb_(band)', extract: 'Crumb is an American psychedelic rock band from Brooklyn.' },
  };
  const getJsonImpl = async (url) => {
    urls.push(url);
    const params = new URL(url).searchParams;
    if (params.has('titles')) {
      const title = params.get('titles');
      return { query: { pages: pages[title] ? { 1: pages[title] } : { '-1': { ns: 0, title, missing: '' } } } };
    }
    return { query: { pages: { 3: { index: 1, title: 'Robert Crumb', extract: 'Robert Crumb is an American cartoonist known for underground comix.' } } } };
  };
  const auto = { query: 'Crumb', subject: 'Crumb', cacheKey: 'music:crumb' };

  // The automatic search.
  assert.equal((await fetchWikipediaSummary(auto, { getJsonImpl })).title, 'Robert Crumb');
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).searchParams.get('generator'), 'search');

  // The user's choice: titles=, no search, and no relevance check.
  assert.equal(isRelevantWikipediaTitle('Crumb', 'Lila Ramani'), false);
  const chosen = await fetchWikipediaSummary({ ...auto, overrideTitle: 'Lila Ramani' }, { getJsonImpl });
  assert.equal(chosen.title, 'Lila Ramani');
  assert.equal(chosen.url, 'https://en.wikipedia.org/wiki/Lila_Ramani');
  const params = new URL(urls[1]).searchParams;
  assert.equal(params.get('titles'), 'Lila Ramani');
  assert.equal(params.has('generator'), false);
  assert.equal(params.has('gsrsearch'), false);
  assert.equal(params.get('prop'), 'extracts|pageprops|info');
  assert.equal(params.get('redirects'), '1');
  assert.equal(params.get('exchars'), '1600');
  assert.equal(new URL(urls[1]).origin + new URL(urls[1]).pathname, 'https://en.wikipedia.org/w/api.php');

  // A different choice for the same topic is a new request, never the old entry.
  assert.equal((await fetchWikipediaSummary({ ...auto, overrideTitle: 'Crumb (band)' }, { getJsonImpl })).title, 'Crumb (band)');
  assert.equal(urls.length, 3);
  // Back to automatic: the cached search result, no request.
  assert.equal((await fetchWikipediaSummary(auto, { getJsonImpl })).title, 'Robert Crumb');
  assert.equal(urls.length, 3);
  // The chosen one again: cached too.
  assert.equal((await fetchWikipediaSummary({ ...auto, overrideTitle: 'Crumb (band)' }, { getJsonImpl })).title, 'Crumb (band)');
  assert.equal(urls.length, 3);

  // A missing article is null and is asked again next time.
  assert.equal(await fetchWikipediaSummary({ ...auto, overrideTitle: 'No Such Crumb Article' }, { getJsonImpl }), null);
  assert.equal(await fetchWikipediaSummary({ ...auto, overrideTitle: 'No Such Crumb Article' }, { getJsonImpl }), null);
  assert.equal(urls.length, 5);
  // An invalid title never reaches the network.
  assert.equal(await fetchWikipediaSummary({ ...auto, overrideTitle: 'Bad [title]' }, { getJsonImpl }), null);
  assert.equal(urls.length, 5);

  assert.equal(pickExactWikipediaPage({ '-1': { title: 'X', missing: '' } }), null);
  assert.equal(pickExactWikipediaPage({ '-2': { title: 'X<', invalid: '' } }), null);
  assert.equal(pickExactWikipediaPage({ 5: { pageid: 5, title: 'Empty', extract: '' } }), null);
  assert.equal(pickExactWikipediaPage({ 5: { pageid: 5, title: 'Short', extract: 'Short text.', fullurl: 'https://evil.example/' } }).url, '');
  clearWikipediaCache();
});

test('Wikipedia overrides are saved in the profile, bounded, and announced', (t) => {
  const storage = useStorage(t);
  assert.ok(PROFILE_STORAGE_KEYS.includes(WIKIPEDIA_OVERRIDES_KEY));
  const changes = [];
  const off = onWikipediaOverridesChange((key) => changes.push(key));
  t.after(off);

  assert.equal(getWikipediaOverride('music:crumb'), null);
  assert.deepEqual(setWikipediaOverride('music:crumb', { title: 'Crumb (band)' }), {
    ok: true, target: { title: 'Crumb (band)', url: 'https://en.wikipedia.org/wiki/Crumb_(band)' },
  });
  assert.deepEqual(getWikipediaOverride('music:crumb'), { title: 'Crumb (band)', url: 'https://en.wikipedia.org/wiki/Crumb_(band)' });
  assert.equal(setWikipediaOverride('media:computer:1', 'https://en.wikipedia.org/wiki/Blade_Runner').ok, true);
  assert.equal(getWikipediaOverride('media:computer:1').title, 'Blade Runner');
  assert.deepEqual(listWikipediaOverrides().map((entry) => entry.key), ['media:computer:1', 'music:crumb']);
  assert.deepEqual(changes, ['music:crumb', 'media:computer:1']);
  const saved = JSON.parse(storage.getItem(WIKIPEDIA_OVERRIDES_KEY));
  assert.equal(saved.v, 1);
  assert.equal(saved.items['music:crumb'].title, 'Crumb (band)');

  // Bad keys and bad targets are refused and change nothing.
  assert.equal(setWikipediaOverride('', 'Crumb').ok, false);
  assert.equal(setWikipediaOverride('music:crumb', 'https://evil.example/wiki/Foo').ok, false);
  assert.equal(setWikipediaOverride('k'.repeat(400), 'Crumb').ok, false);
  assert.equal(getWikipediaOverride('music:crumb').title, 'Crumb (band)');

  // A stored entry that was tampered with is ignored.
  storage.setItem(WIKIPEDIA_OVERRIDES_KEY, JSON.stringify({ v: 1, items: { 'music:x': { title: 'javascript:alert(1)' }, 'music:y': { title: 'Yes' } } }));
  assert.equal(getWikipediaOverride('music:x'), null);
  assert.equal(getWikipediaOverride('music:y').title, 'Yes');
  storage.setItem(WIKIPEDIA_OVERRIDES_KEY, '{not json');
  assert.deepEqual(listWikipediaOverrides(), []);

  // Remove goes back to automatic; the last one removes the key.
  assert.equal(setWikipediaOverride('music:crumb', 'Crumb (band)').ok, true);
  assert.equal(removeWikipediaOverride('music:crumb'), true);
  assert.equal(removeWikipediaOverride('music:crumb'), false);
  assert.equal(getWikipediaOverride('music:crumb'), null);
  assert.equal(storage.getItem(WIKIPEDIA_OVERRIDES_KEY), null);

  // Bounded: the oldest choices go first.
  for (let i = 0; i < MAX_WIKIPEDIA_OVERRIDES + 5; i++) setWikipediaOverride(`music:band ${i}`, `Band ${i}`);
  const all = listWikipediaOverrides();
  assert.equal(all.length, MAX_WIKIPEDIA_OVERRIDES);
  assert.equal(all[0].key, `music:band ${MAX_WIKIPEDIA_OVERRIDES + 4}`);
  assert.equal(getWikipediaOverride('music:band 0'), null);
  assert.equal(getWikipediaOverride('music:band 5').title, 'Band 5');
  clearWikipediaOverrides();
  assert.deepEqual(listWikipediaOverrides(), []);
});

test('the profile key is accepted by the backend list too', async () => {
  const runtime = await readFile(new URL('../worldmedia_runtime.py', import.meta.url), 'utf8');
  const block = runtime.match(/PROFILE_TRANSFER_KEYS = frozenset\(\{([\s\S]*?)\}\)/)[1];
  assert.match(block, /"worldmedia\.wikipediaoverrides\.v1"/);
  const legacy = runtime.match(/LEGACY_PROFILE_TRANSFER_KEYS = frozenset\(\{([\s\S]*?)\}\)/)[1];
  assert.doesNotMatch(legacy, /wikipediaoverrides/);
});

function mountWikiView(item, fetchWikipedia) {
  const listeners = new Map();
  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      };
      el.focus = () => { doc.activeElement = el; };
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const settings = { nowPlayingWikipedia: true, nowPlayingSurprise: false, enabledSources: {} };
  const view = mountNowPlaying(doc.createElement('div'), {
    doc,
    win: {},
    subscribe: (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    getCurrentItem: () => item,
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => true,
    isAdvancing: () => true,
    isSilent: () => false,
    getSettings: () => settings,
    getMode: () => 'now-playing',
    saveSettings: (patch) => Object.assign(settings, patch),
    isFavorite: () => false,
    addFavorite() {},
    removeFavorite() {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ groupOf: () => '', nameOf: () => '' }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, destroy() {} }),
    playClock: { played: () => 0, running: false, itemId: '' },
    loadImage: async () => {},
    resolveArtwork: async () => {},
    customSourceFor: () => '',
    onStationImagesChange: () => () => {},
    playedStream: () => null,
    bestStream: () => null,
    openMode() {},
    setTimer: () => 1,
    clearTimer() {},
    reducedMotion: () => true,
    fetchWikipedia,
  });
  return { view, doc, settings, emit: (event, value) => { for (const fn of listeners.get(event) || []) fn(value); } };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));
const click = (node) => node.dispatchEvent(new Event('click'));
const key = (node, name) => node.dispatchEvent(Object.assign(new Event('keydown'), { key: name }));
const submit = (form) => form.dispatchEvent(new Event('submit', { cancelable: true }));
const summaryOf = (title, text) => ({ title, paragraphs: [text], url: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}` });

test('Now Playing three-dot menu: change the article, reject bad links, pin it, and reset to automatic', async (t) => {
  useStorage(t);
  const song = {
    id: 'computer:7', source: 'computer', type: 'audio', title: 'Locket',
    _extra: { computer: { id: '7', artist: 'Crumb', album: 'Jinx' } },
  };
  const specs = [];
  const fetchWikipedia = async (spec) => {
    specs.push(spec);
    if (spec.overrideTitle === 'Crumb (band)') return summaryOf('Crumb (band)', 'Crumb is an American psychedelic rock band.');
    if (spec.overrideTitle) return null;
    return summaryOf('Robert Crumb', 'Robert Crumb is an American cartoonist.');
  };
  const { view, doc } = mountWikiView(song, fetchWikipedia);
  t.after(() => view.destroy());
  const p = view.parts;
  await tick();
  assert.equal(p.wikiHeading.textContent, 'About Robert Crumb');
  assert.equal(specs.length, 1);
  assert.equal(specs[0].overrideTitle, undefined);
  assert.equal(p.wikiCredit.textContent, 'From Wikipedia (CC BY-SA)');

  // The quiet button beside the heading.
  assert.equal(p.wikiMenuBtn.hidden, false);
  assert.equal(p.wikiMenuBtn.getAttribute('aria-label'), 'Wikipedia article options');
  assert.equal(p.wikiMenuBtn.getAttribute('aria-haspopup'), 'menu');
  assert.equal(p.wikiMenuBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(p.wikiMenu.hidden, true);
  assert.equal(p.wikiEditor.hidden, true);

  // Open: the first item takes focus; no Reset without a choice; Escape closes.
  click(p.wikiMenuBtn);
  assert.equal(p.wikiMenu.hidden, false);
  assert.equal(p.wikiMenuBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(p.wikiResetItem.hidden, true);
  assert.equal(doc.activeElement, p.wikiChangeItem);
  key(p.wikiMenu, 'Escape');
  assert.equal(p.wikiMenu.hidden, true);
  assert.equal(p.wikiMenuBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, p.wikiMenuBtn);

  // Change...: the editor opens with the input focused.
  click(p.wikiMenuBtn);
  click(p.wikiChangeItem);
  assert.equal(p.wikiMenu.hidden, true);
  assert.equal(p.wikiEditor.hidden, false);
  assert.equal(p.wikiMenuBtn.hidden, true);
  assert.equal(doc.activeElement, p.wikiInput);
  assert.equal(p.wikiEditorLabel.textContent, 'Wikipedia article for Crumb');
  assert.equal(p.wikiBody.hidden, false, 'the current entry stays visible under the editor');

  // A link to another site is refused at once, without a request.
  p.wikiInput.value = 'https://evil.example/wiki/Crumb';
  submit(p.wikiEditor);
  await tick();
  assert.equal(p.wikiEditorStatus.textContent, WIKIPEDIA_TARGET_ERRORS.host);
  assert.equal(p.wikiInput.getAttribute('aria-invalid'), 'true');
  assert.equal(specs.length, 1);
  assert.equal(getWikipediaOverride('music:crumb'), null);

  // A valid link to a missing article: told so, nothing saved.
  p.wikiInput.value = 'https://en.wikipedia.org/wiki/Crumb_(comic_band)';
  submit(p.wikiEditor);
  await tick();
  assert.equal(specs.at(-1).overrideTitle, 'Crumb (comic band)');
  assert.match(p.wikiEditorStatus.textContent, /no article named .Crumb \(comic band\)./);
  assert.equal(p.wikiEditor.hidden, false);
  assert.equal(getWikipediaOverride('music:crumb'), null);

  // The right one (mobile link with a section): checked, saved, shown at once.
  p.wikiInput.value = 'https://en.m.wikipedia.org/wiki/Crumb_(band)#History';
  submit(p.wikiEditor);
  await tick();
  const requests = specs.length;
  assert.equal(specs.at(-1).overrideTitle, 'Crumb (band)');
  assert.equal(p.wikiEditor.hidden, true);
  assert.equal(p.wikiHeading.textContent, 'About Crumb (band)');
  assert.equal(p.wikiCredit.textContent, 'From Wikipedia (CC BY-SA), article chosen by you');
  assert.equal(getWikipediaOverride('music:crumb').title, 'Crumb (band)');
  assert.equal(doc.activeElement, p.wikiMenuBtn);
  await tick();
  assert.equal(specs.length, requests, 'the checked entry is not fetched a second time');

  // Every track by Crumb now uses it.
  const other = mountWikiView({ ...song, id: 'computer:8', title: 'Bones', _extra: { computer: { id: '8', artist: 'Crumb' } } }, fetchWikipedia);
  t.after(() => other.view.destroy());
  await tick();
  assert.equal(specs.at(-1).overrideTitle, 'Crumb (band)');
  assert.equal(specs.at(-1).cacheKey, 'music:crumb');
  assert.equal(other.view.parts.wikiHeading.textContent, 'About Crumb (band)');

  // Editing again starts from the saved link; Cancel puts focus back.
  click(p.wikiMenuBtn);
  click(p.wikiChangeItem);
  assert.equal(p.wikiInput.value, 'https://en.wikipedia.org/wiki/Crumb_(band)');
  click(p.wikiCancel);
  assert.equal(p.wikiEditor.hidden, true);
  assert.equal(doc.activeElement, p.wikiMenuBtn);

  // Reset to automatic: shown only now, and goes back to the search.
  click(p.wikiMenuBtn);
  assert.equal(p.wikiResetItem.hidden, false);
  click(p.wikiResetItem);
  assert.equal(p.wikiMenu.hidden, true);
  assert.equal(getWikipediaOverride('music:crumb'), null);
  await tick();
  assert.equal(specs.at(-1).overrideTitle, undefined);
  assert.equal(p.wikiHeading.textContent, 'About Robert Crumb');
  assert.equal(p.wikiCredit.textContent, 'From Wikipedia (CC BY-SA)');
  click(p.wikiMenuBtn);
  assert.equal(p.wikiResetItem.hidden, true);
  key(p.wikiMenuBtn, 'Escape');
  assert.equal(p.wikiMenu.hidden, true);
});

test('Now Playing options can pin an article when none was found, and Escape or destroy leaves nothing behind', async (t) => {
  useStorage(t);
  const video = { id: 'computer:9', source: 'computer', type: 'video', title: 'Untitled', _extra: { computer: { id: '9' } } };
  const specs = [];
  let pending = null;
  const fetchWikipedia = (spec, { signal }) => {
    specs.push(spec);
    if (spec.overrideTitle === 'Hold') {
      return new Promise((resolve) => { pending = { resolve, signal }; });
    }
    return Promise.resolve(spec.overrideTitle === 'Blade Runner'
      ? summaryOf('Blade Runner', 'Blade Runner is a 1982 science fiction film.') : null);
  };
  const { view, doc, settings, emit } = mountWikiView(video, fetchWikipedia);
  const p = view.parts;
  await tick();
  assert.equal(specs.length, 0, 'no automatic topic for this file');
  assert.equal(p.wiki.hidden, true);

  // The panel offers it while the summary is on and something plays.
  view.optionsPopover.open({ focus: false });
  assert.equal(p.options.wikiChange.hidden, false);
  assert.equal(p.options.wikiChange.textContent, 'Change article...');
  click(p.options.wikiChange);
  assert.equal(view.optionsPopover.isOpen, false);
  assert.equal(p.wiki.hidden, false);
  assert.equal(p.wikiEditor.hidden, false);
  assert.equal(p.wikiHeading.textContent, 'Choose a Wikipedia article');
  assert.equal(p.wikiBody.hidden, true);
  assert.equal(p.wikiCredit.hidden, true);
  assert.equal(doc.activeElement, p.wikiInput);

  // Escape closes the editor, hides the empty card and returns to the options button.
  key(p.wikiEditor, 'Escape');
  assert.equal(p.wikiEditor.hidden, true);
  assert.equal(p.wiki.hidden, true);
  assert.equal(doc.activeElement, p.optionsBtn);

  // Pin a title for this one file.
  view.optionsPopover.open({ focus: false });
  click(p.options.wikiChange);
  p.wikiInput.value = 'Blade_Runner';
  submit(p.wikiEditor);
  await tick();
  assert.equal(getWikipediaOverride('media:computer:9').title, 'Blade Runner');
  assert.equal(p.wikiHeading.textContent, 'About Blade Runner');
  assert.equal(p.wikiBody.hidden, false);
  assert.equal(p.wikiMenuBtn.hidden, false);

  // Summary off: the panel no longer offers it and the card goes.
  settings.nowPlayingWikipedia = false;
  emit('settings-change', settings);
  assert.equal(p.wiki.hidden, true);
  view.optionsPopover.open({ focus: false });
  assert.equal(p.options.wikiChange.hidden, true);
  view.optionsPopover.close();
  settings.nowPlayingWikipedia = true;
  emit('settings-change', settings);
  await tick();
  assert.equal(p.wikiHeading.textContent, 'About Blade Runner');

  // A check still running when the tab closes is aborted; nothing is saved.
  click(p.wikiMenuBtn);
  click(p.wikiChangeItem);
  p.wikiInput.value = 'Hold';
  submit(p.wikiEditor);
  assert.equal(p.wikiSave.disabled, true);
  assert.equal(p.wikiEditorStatus.textContent, 'Checking Wikipedia\u2026');
  view.destroy();
  assert.equal(pending.signal.aborted, true);
  pending.resolve(summaryOf('Hold', 'Hold on.'));
  await tick();
  assert.equal(getWikipediaOverride('media:computer:9').title, 'Blade Runner');
});

test('Now Playing Wikipedia editor: track changes abort stale checks, double-submit is ignored, clearCache and destroy clean up', async (t) => {
  useStorage(t);
  const trackA = {
    id: 'computer:10', source: 'computer', type: 'audio', title: 'Locket',
    _extra: { computer: { id: '10', artist: 'Crumb' } },
  };
  const trackB = {
    id: 'computer:11', source: 'computer', type: 'audio', title: 'So What',
    _extra: { computer: { id: '11', artist: 'Miles Davis' } },
  };
  let active = trackA;
  const listeners = new Map();
  const docListeners = new Map();
  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    createElement: (tag) => {
      const el = new FakeElement('', tag);
      el.replaceChildren = (...nodes) => {
        el.children = [];
        for (const n of nodes) el.appendChild(n);
      };
      el.focus = () => { doc.activeElement = el; };
      return el;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
  };
  const settings = { nowPlayingWikipedia: true, nowPlayingSurprise: false, enabledSources: {} };
  const calls = [];
  let holdCheck = null;
  const fetchWikipedia = (spec, { signal }) => {
    calls.push(spec);
    if (spec.overrideTitle === 'Crumb (band)') {
      return new Promise((resolve) => { holdCheck = { resolve, signal }; });
    }
    if (spec.subject === 'Miles Davis') return Promise.resolve(summaryOf('Miles Davis', 'Miles Davis was an American jazz trumpeter.'));
    return Promise.resolve(summaryOf('Robert Crumb', 'Robert Crumb is an American cartoonist.'));
  };
  const emit = (event, value) => { for (const fn of listeners.get(event) || []) fn(value); };
  const view = mountNowPlaying(doc.createElement('div'), {
    doc,
    win: {},
    subscribe: (event, fn) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    getCurrentItem: () => active,
    getCurrentPart: () => null,
    getComputerLevellingDetails: () => null,
    isComputerPlaybackConverted: () => false,
    getNowPlaying: () => null,
    isPlaying: () => Boolean(active),
    isAdvancing: () => Boolean(active),
    isSilent: () => false,
    getSettings: () => settings,
    getMode: () => 'now-playing',
    saveSettings: (patch) => Object.assign(settings, patch),
    isFavorite: () => false,
    addFavorite() {},
    removeFavorite() {},
    favoriteNames: () => new Map(),
    favoriteGroups: () => ({ groupOf: () => '', nameOf: () => '' }),
    signal: { subscribe: () => () => {} },
    starred: { has: () => false, subscribe: () => () => {} },
    bindSongStar: () => ({ sync() {}, destroy() {} }),
    createMeter: () => ({ setMuted() {}, destroy() {} }),
    playClock: { played: () => 0, running: false, itemId: '' },
    loadImage: async () => {},
    resolveArtwork: async () => {},
    customSourceFor: () => '',
    onStationImagesChange: () => () => {},
    playedStream: () => null,
    bestStream: () => null,
    openMode() {},
    setTimer: () => 1,
    clearTimer() {},
    reducedMotion: () => true,
    fetchWikipedia,
  });
  t.after(() => view.destroy());
  const p = view.parts;
  await tick();
  assert.equal(p.wikiHeading.textContent, 'About Robert Crumb');

  // Double-submit while a lookup check is in flight sends only one request.
  click(p.wikiMenuBtn);
  click(p.wikiChangeItem);
  p.wikiInput.value = 'Crumb (band)';
  const beforeSubmit = calls.length;
  submit(p.wikiEditor);
  submit(p.wikiEditor);
  assert.equal(calls.length - beforeSubmit, 1, 'double-submit sends one request');
  assert.equal(p.wikiSave.disabled, true);

  // Track changes while the lookup check is in flight: aborted, editor closes, nothing saved for Track A or Track B.
  const staleCheck = holdCheck;
  active = trackB;
  emit('current-item', trackB);
  assert.equal(staleCheck.signal.aborted, true, 'in-flight check aborted on track change');
  assert.equal(p.wikiEditor.hidden, true, 'editor closes on track change');
  staleCheck.resolve(summaryOf('Crumb (band)', 'Crumb is a band.'));
  await tick();
  assert.equal(getWikipediaOverride('music:crumb'), null);
  assert.equal(getWikipediaOverride('music:miles davis'), null);
  assert.equal(p.wikiHeading.textContent, 'About Miles Davis');

  // Track changes while the editor is open (idle): editor closes instead of pinning to the wrong track.
  click(p.wikiMenuBtn);
  click(p.wikiChangeItem);
  assert.equal(p.wikiEditor.hidden, false);
  active = trackA;
  emit('current-item', trackA);
  await tick();
  assert.equal(p.wikiEditor.hidden, true);
  assert.equal(p.wikiHeading.textContent, 'About Robert Crumb');

  // clearCache removes Wikipedia overrides and re-syncs Now Playing back to automatic.
  setWikipediaOverride('music:crumb', 'Lila Ramani');
  assert.equal(getWikipediaOverride('music:crumb').title, 'Lila Ramani');
  await clearCache().catch(() => {});
  assert.equal(getWikipediaOverride('music:crumb'), null);

  // Options popover hides "Change article..." live when playback stops while open.
  view.optionsPopover.open({ focus: false });
  assert.equal(p.options.wikiChange.hidden, false);
  active = null;
  emit('current-item', null);
  assert.equal(p.options.wikiChange.hidden, true);
  view.optionsPopover.close();

  // Leaving the three-dot menu open and destroying removes document pointerdown listeners cleanly.
  active = trackB;
  emit('current-item', trackB);
  await tick();
  click(p.wikiMenuBtn);
  assert.equal(p.wikiMenu.hidden, false);
  assert.ok((docListeners.get('pointerdown')?.size || 0) > 0);
  view.destroy();
  assert.equal(docListeners.get('pointerdown')?.size || 0, 0, 'pointerdown listener cleaned up on destroy');
  assert.equal(docListeners.get('visibilitychange')?.size || 0, 0, 'visibilitychange listener cleaned up on destroy');
});

test('blank intros never produce an automatic or chosen card, even with a description', async () => {
  for (const extract of ['', '  \n\t '.repeat(20), null]) {
    const pages = [{ pageid: 9, title: 'Example', extract, description: '   ' }];
    assert.equal(pickWikipediaPage(pages, 'Example'), null);
    assert.equal(pickExactWikipediaPage(pages), null);
  }
  const spec = { subject: 'Example', query: 'Example' };
  const controller = new AbortController();
  const getJsonImpl = async (_, { timeoutMs }) => {
    assert.equal(timeoutMs, 8000);
    controller.abort();
    return { query: { pages: [{ title: 'Example', extract: 'Intro '.repeat(10) }] } };
  };
  assert.equal(await fetchWikipediaSummary(spec, { signal: controller.signal, getJsonImpl }), null);
});

test('a fresh view reserves space after an article only until the next lookup settles', async (t) => {
  useStorage(t);
  const item = { id: 'radio:example', type: 'radio', title: 'Example Station' };
  for (const miss of [() => null, () => ({ paragraphs: [' '] }), () => { throw new Error('Offline'); }]) {
    const previous = mountWikiView(item, async () => summaryOf('Example', 'An intro.'));
    await tick();
    previous.view.destroy();
    const next = mountWikiView(item, async () => miss());
    const { wiki } = next.view.parts;
    assert.equal(wiki.classList.contains('is-pending'), true);
    await tick();
    assert.equal(wiki.hidden, true);
    assert.equal(wiki.classList.contains('is-pending'), false);
    next.view.destroy();
  }
});
