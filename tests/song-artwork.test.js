import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSongArtworkCache, fetchRadioSongArtwork, parseRadioSongQuery } from '../src/lib/song-artwork.js';

const query = { artist: 'Miles Davis', song: 'So What' };
const hit = { artistName: query.artist, trackName: query.song, artworkUrl100: 'https://is1-ssl.mzstatic.com/i/100x100bb.jpg' };
test.beforeEach(clearSongArtworkCache);

test('parses radio separators and strips badges, guests and edition tags without splitting hyphenated names', () => {
  for (const dash of ['-', '\u2013', '\u2014']) {
    assert.deepEqual(parseRadioSongQuery('Miles Davis feat. X ' + dash + ' So What (Live) [Remastered] [128 kbps]'), query);
  }
  assert.deepEqual(parseRadioSongQuery('Jay-Z - Run This Town (feat. Rihanna)'), { artist: 'Jay-Z', song: 'Run This Town' });
  assert.deepEqual(parseRadioSongQuery('Queen - Bohemian Rhapsody (Radio Edit)'), { artist: 'Queen', song: 'Bohemian Rhapsody' });
  assert.deepEqual(parseRadioSongQuery('The Cure - Just Like Heaven - 2006 Remaster'), { artist: 'The Cure', song: 'Just Like Heaven' });
  for (const title of [null, '', '---', 'Jazz FM', 'Jazz FM - Listen now', 'Unknown Artist - Test', 'https://radio.invalid/']) {
    assert.equal(parseRadioSongQuery(title, 'Jazz FM'), null);
  }
});

test('lookup uses the versioned proxy, requires both names, upgrades only safe artwork and caches hits', async () => {
  const getJsonImpl = test.mock.fn(async path => {
    const proxy = new URL(path, 'http://localhost');
    assert.equal(proxy.pathname, '/api/v1/proxy');
    const target = new URL(proxy.searchParams.get('url'));
    assert.equal(target.origin + target.pathname, 'https://itunes.apple.com/search');
    assert.deepEqual(Object.fromEntries(target.searchParams), {
      term: 'Miles Davis So What', media: 'music', entity: 'song', limit: '10',
    });
    return { results: [
      { ...hit, artistName: 'Miles Away', artworkUrl100: 'https://a.mzstatic.com/bad/100x100bb.jpg' },
      { ...hit, trackName: 'What Else', artworkUrl100: 'https://a.mzstatic.com/bad/100x100bb.jpg' },
      { ...hit, artworkUrl100: 'https://is1.mzstatic.com.invalid/100x100bb.jpg' },
      { ...hit, artworkUrl100: 'http://a.mzstatic.com/100x100bb.jpg' },
      { ...hit, artistName: 'M\u00edles Davis', trackName: 'So What (Live)' },
    ] };
  });
  for (let i = 0; i < 2; i++) {
    assert.equal(await fetchRadioSongArtwork(query, { getJsonImpl }), 'https://is1-ssl.mzstatic.com/i/600x600bb.jpg');
  }
  assert.equal(getJsonImpl.mock.callCount(), 1);
});

test('matches real-world edition suffixes, leading The, collaborations, and swapped Song - Artist titles', async () => {
  const cases = [
    [
      { artist: 'Queen', song: 'Bohemian Rhapsody' },
      [{ artistName: 'Queen', trackName: 'Bohemian Rhapsody (2011 Remaster)', artworkUrl100: 'https://is1-ssl.mzstatic.com/q/100x100bb.jpg' }],
      'https://is1-ssl.mzstatic.com/q/600x600bb.jpg',
    ],
    [
      { artist: 'Cure', song: "Boys Don't Cry" },
      [{ artistName: 'The Cure', trackName: 'Boys Dont Cry (Single Version)', artworkUrl100: 'https://is1-ssl.mzstatic.com/c/100x100bb.jpg' }],
      'https://is1-ssl.mzstatic.com/c/600x600bb.jpg',
    ],
    [
      { artist: 'David Guetta & Bebe Rexha', song: "I'm Good (Blue)" },
      [{ artistName: 'David Guetta', trackName: "I'm Good (Blue) - Radio Edit", artworkUrl100: 'https://is1-ssl.mzstatic.com/d/100x100bb.jpg' }],
      'https://is1-ssl.mzstatic.com/d/600x600bb.jpg',
    ],
    [
      { artist: 'So What', song: 'Miles Davis' },
      [{ artistName: 'Miles Davis', trackName: 'So What', artworkUrl100: 'https://is1-ssl.mzstatic.com/s/100x100bb.jpg' }],
      'https://is1-ssl.mzstatic.com/s/600x600bb.jpg',
    ],
  ];
  for (const [q, results, expected] of cases) {
    clearSongArtworkCache();
    assert.equal(await fetchRadioSongArtwork(q, { getJsonImpl: async () => ({ results }) }), expected);
  }
});

test('falls back to Deezer when iTunes misses or fails and enforces strict Deezer artwork hosts', async () => {
  const urls = [];
  const getJsonImpl = async (path) => {
    const target = new URL(new URL(path, 'http://localhost').searchParams.get('url'));
    urls.push(target.origin + target.pathname);
    if (target.hostname === 'itunes.apple.com') return { results: [] };
    assert.equal(target.hostname, 'api.deezer.com');
    return {
      data: [
        { artist: { name: 'Miles Davis' }, title: 'So What', album: { cover_big: 'https://evil.dzcdn.net.invalid/cover.jpg' } },
        { artist: { name: 'Miles Davis' }, title: 'So What', album: { cover_big: 'https://e-cdns-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg' } },
      ],
    };
  };
  assert.equal(
    await fetchRadioSongArtwork(query, { getJsonImpl }),
    'https://e-cdns-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg',
  );
  assert.deepEqual(urls, ['https://itunes.apple.com/search', 'https://api.deezer.com/search']);

  clearSongArtworkCache();
  assert.equal(await fetchRadioSongArtwork(query, {
    getJsonImpl: async (path) => {
      const target = new URL(new URL(path, 'http://localhost').searchParams.get('url'));
      if (target.hostname === 'itunes.apple.com') throw new Error('network error');
      return {
        data: [
          { artist: { name: 'Miles Davis' }, title: 'So What', album: { cover_xl: 'https://cdn-images.dzcdn.net/images/cover/xyz/1000x1000.jpg' } },
        ],
      };
    },
  }), 'https://cdn-images.dzcdn.net/images/cover/xyz/1000x1000.jpg');
});

test('the real JSON client never double-proxies an iTunes search or evaluates JavaScript', async t => {
  const prior = globalThis.window;
  t.after(() => { globalThis.window = prior; });
  globalThis.window = { WORLDMEDIA_PROXY: '/api/proxy?url=' };
  const request = t.mock.method(globalThis, 'fetch', async path => {
    assert.match(path, /^\/api\/v1\/proxy\?url=https%3A%2F%2Fitunes\.apple\.com/);
    return new Response(JSON.stringify({ results: [hit] }), {
      headers: { 'content-type': 'text/javascript; charset=utf-8' },
    });
  });
  assert.equal(await fetchRadioSongArtwork(query), 'https://is1-ssl.mzstatic.com/i/600x600bb.jpg');
  assert.equal(request.mock.callCount(), 1);
});

test('a rearranged title and URLs with userinfo, ports or disguised hosts do not supply artwork', async () => {
  const unsafe = [
    '//a.mzstatic.com/100x100bb.jpg',
    'https://@a.mzstatic.com/100x100bb.jpg',
    'https://a.mzstatic.com:443/100x100bb.jpg',
    'https://a.mzstatic.com\\@example.org/100x100bb.jpg',
    'https://a%2emzstatic.com/100x100bb.jpg',
    'https://othermzstatic.com/100x100bb.jpg',
    'https://a.mzstatic.com/100x100bb.jpg?redirect=https://example.org',
  ];
  const song = { ...query, song: 'Night and Day' };
  assert.equal(await fetchRadioSongArtwork(song, {
    getJsonImpl: async () => ({ results: [{ ...hit, trackName: 'Day and Night' }] }),
  }), null);
  for (const artworkUrl100 of unsafe) {
    clearSongArtworkCache();
    assert.equal(await fetchRadioSongArtwork(query, {
      getJsonImpl: async () => ({ results: [{ ...hit, artworkUrl100 }] }),
    }), null, artworkUrl100);
  }
});

test('irrelevant results are cached as misses and the LRU refreshes recent entries', async () => {
  const getJsonImpl = test.mock.fn(async () => ({ results: [{ ...hit, artistName: 'Somebody Else' }], data: [] }));
  const request = i => fetchRadioSongArtwork({ ...query, song: 'Song ' + i }, { getJsonImpl });
  for (let i = 0; i < 64; i++) assert.equal(await request(i), null);
  const perMiss = getJsonImpl.mock.callCount() / 64;
  assert.equal(perMiss, 2);
  await request(0);
  await request(64);
  await request(0);
  assert.equal(getJsonImpl.mock.callCount(), 65 * perMiss);
  await request(1);
  assert.equal(getJsonImpl.mock.callCount(), 66 * perMiss);
  clearSongArtworkCache();
  await request(0);
  assert.equal(getJsonImpl.mock.callCount(), 67 * perMiss);
});

test('cancellation cannot cache a stale result', async () => {
  const controller = new AbortController();
  await assert.rejects(fetchRadioSongArtwork(query, {
    signal: controller.signal,
    getJsonImpl: async () => { controller.abort(); return { results: [hit] }; },
  }), { name: 'AbortError' });
  assert.equal(await fetchRadioSongArtwork(query, { getJsonImpl: async () => ({ results: [] }) }), null);
});
