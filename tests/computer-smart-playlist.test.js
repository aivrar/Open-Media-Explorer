import test from 'node:test';
import assert from 'node:assert/strict';
import { smartPlaylistPool, smartPlaylistMatches, pickSmartPlaylist } from '../src/lib/computer-smart-playlist.js';

const song = (id, extra) => ({ id, kind: 'audio', duration: 180, artist: 'Alpha', genre: 'Rock', ...extra });
const items = [
  song('a', { genre: 'R\u00f3ck; Indie/Pop, rock' }),
  song('b', { artist: 'Beta', genre: 'Rock, R&B' }),
  song('c', { artist: 'ALPHA', genre: 'Jazz' }),
  song('book', { ext: 'm4b', artist: '', author: 'Author' }),
  song('film', { kind: 'video' }),
];

test('smart facets count distinct genres, normalize accents and combine any artists with any genres', () => {
  const pool = smartPlaylistPool(items);
  assert.deepEqual(pool.artists.map(({ key, count }) => [key, count]), [['alpha', 2], ['beta', 1]]);
  assert.deepEqual(pool.genres.map(({ key }) => key), ['indie', 'jazz', 'pop', 'r&b', 'rock']);
  assert.equal(pool.genres.at(-1).count, 2);
  const stats = smartPlaylistMatches(pool, { artists: ['alpha'], genres: new Set(['POP', 'jazz']) });
  assert.equal(stats.matchCount, 2);
  assert.equal(stats.totalDuration, 360);
  assert.deepEqual(stats.matches.map(row => row.entry.id), ['a', 'c']);
  assert.equal(smartPlaylistMatches(pool, { artists: ['alpha', 'beta'], genres: ['rock'] }).matchCount, 3);
});

test('artists and genres add tracks once within the selected media and favorites pool', () => {
  const records = [
    song('phil', { artist: 'Phil Collins', genre: 'Pop' }),
    song('metallica', { artist: 'Metallica', genre: 'Metal' }),
    song('alt', { artist: 'Muse', genre: 'Alt Rock' }),
    song('nu', { artist: 'Korn', genre: 'Nu-Metal' }),
    song('both', { artist: 'Metallica', genre: 'Alt Rock; Nu-Metal' }),
    song('other', { genre: 'Jazz' }),
    song('film', { kind: 'video', genre: 'Alt Rock' }),
  ];
  const pool = smartPlaylistPool([...records, records[4]]);
  const artists = ['Phil Collins', 'Metallica'];
  const genres = ['Alt Rock', 'Nu-Metal'];
  const ids = stats => stats.matches.map(row => row.entry.id);
  const mix = smartPlaylistMatches(pool, { artists, genres });
  assert.deepEqual(ids(mix), ['phil', 'metallica', 'alt', 'nu', 'both']);
  assert.equal(mix.matchCount, 5);
  assert.equal(mix.totalDuration, 900);
  assert.deepEqual(ids(smartPlaylistMatches(pool, { artists })), ['phil', 'metallica', 'both']);
  assert.deepEqual(ids(smartPlaylistMatches(pool, { genres })), ['alt', 'nu', 'both']);
  assert.deepEqual(ids(smartPlaylistMatches(pool)), ['phil', 'metallica', 'alt', 'nu', 'both', 'other']);
  const favorites = new Set(['phil', 'nu', 'film', 'other']);
  const scoped = smartPlaylistPool(records, favorites, { mediaType: 'music', favoritesOnly: true });
  assert.deepEqual(ids(smartPlaylistMatches(scoped, { artists, genres })), ['phil', 'nu']);
});

test('smart choices use natural alphabetical order regardless of track counts', () => {
  const records = ['Zebra', 'Band 10', 'Zebra', 'band 2', 'alice', 'AC/DC', '', 'Band 10', 'Zebra'];
  const pool = smartPlaylistPool(records.map((artist, i) => song(String(i), {
    artist, genre: artist === 'AC/DC' ? 'Acid' : artist || 'Urban',
  })));
  const choices = options => options.map(({ name, count }) => [name, count]);
  assert.deepEqual(choices(pool.artists), [
    ['AC/DC', 1], ['alice', 1], ['band 2', 1], ['Band 10', 2], ['Unknown', 1], ['Zebra', 3],
  ]);
  assert.deepEqual(choices(pool.genres), [
    ['Acid', 1], ['alice', 1], ['band 2', 1], ['Band 10', 2], ['Urban', 1], ['Zebra', 3],
  ]);
});

test('media types, author, favorites, exclusions, duplicate ids and unavailable files', () => {
  const records = [...items, items[0], song('bad', { error: 'bad' }), song('tiny', { duration: 1 }),
    song('gone', { missing: true }), song('offline', { offline: true }), song('session', { ephemeral: true }),
    song('drive'), song('removed')];
  const pool = options => smartPlaylistPool(records, new Set(['b', 'computer:film']), {
    offline: entry => entry.id === 'drive', missingFiles: new Set(['removed']), ...options,
  });
  assert.equal(pool().rows.length, 3);
  assert.equal(pool({ mediaType: 'all' }).rows.length, 5);
  assert.equal(pool({ mediaType: 'videos' }).rows[0].entry.id, 'film');
  assert.equal(pool({ mediaType: 'audiobooks' }).artists[0].key, 'author');
  assert.deepEqual(pool({ favoritesOnly: true }).rows.map(row => row.entry.id), ['b']);
  assert.deepEqual(pool({ mediaType: 'all', favoritesOnly: true, excludeIds: new Set(['b']) })
    .rows.map(row => row.entry.id), ['film']);
});

test('seeded count picks are repeatable and shuffle without mutating the pool', () => {
  const records = Array.from({ length: 60 }, (_, i) => song(String(i), { artist: 'Band ' + (i % 4) }));
  const stats = smartPlaylistMatches(smartPlaylistPool(records));
  function pick(seed, targetCount) {
    return pickSmartPlaylist(stats, { targetCount, rng: () => (seed = seed * 16807 % 2147483647) / 2147483647 }).picked;
  }
  assert.deepEqual(pick(42), pick(42));
  assert.notDeepEqual(pick(42), pick(43));
  assert.equal(pick(42).length, 25);
  assert.equal(new Set(pick(12, 500)).size, 60);
  assert.equal(pick(12, 3).length, 3);
  assert.deepEqual(stats.matches.map(row => row.entry), records);
  const runs = smartPlaylistMatches(smartPlaylistPool([song('a'), song('b'), song('c', { artist: 'Beta' })]));
  assert.deepEqual(pickSmartPlaylist(runs, { rng: () => 0.99 }).picked.map(item => item.id), ['a', 'c', 'b']);
});

test('hours chooses the closer boundary, keeps one oversized item and tolerates an empty or short pool', () => {
  function pick(...durations) {
    const pool = smartPlaylistPool(durations.map((duration, i) => song(String(i), { duration })));
    return pickSmartPlaylist(smartPlaylistMatches(pool), { mode: 'hours', targetHours: 1, rng: () => 0.999 });
  }
  assert.equal(pick(2000, 1600, 100).duration, 3600);
  assert.equal(pick(3400, 500).duration, 3400);
  assert.equal(pick(3400, 300).duration, 3700);
  assert.equal(pick(7200).picked.length, 1);
  assert.equal(pick(180, 240).duration, 420);
  assert.deepEqual(pick(), { picked: [], duration: 0 });
});

test('hours leaves unmeasured media out of the duration limit', () => {
  const unknown = { id: 'unknown', kind: 'video' };
  const known = { id: 'known', kind: 'video', duration: 1800 };
  const pool = smartPlaylistPool([unknown, known], undefined, { mediaType: 'videos' });
  const stats = smartPlaylistMatches(pool);
  assert.equal(stats.matchCount, 2);
  assert.equal(stats.timedCount, 1);
  assert.deepEqual(pickSmartPlaylist(stats, { mode: 'hours' }), { picked: [known], duration: 1800 });
  assert.equal(pickSmartPlaylist(stats).picked.length, 2);
});
