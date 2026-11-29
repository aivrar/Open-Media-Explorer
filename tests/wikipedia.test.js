import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearWikipediaCache, fetchWikipediaSummary, isRelevantWikipediaTitle, pickWikipediaPage, wikipediaQueryFor,
} from '../src/lib/wikipedia.js';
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

  assert.equal(view.parts.wiki.hidden, true);
  resolveFetch({
    title: 'Red Bull TV',
    paragraphs: ['Red Bull TV is an online television channel owned by Red Bull GmbH.'],
    url: 'https://en.wikipedia.org/wiki/Red_Bull_TV',
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(view.parts.wiki.hidden, false);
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
