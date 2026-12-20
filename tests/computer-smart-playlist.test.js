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

const seeded = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
const tracks = (artist, count, genre, duration = 180) => Array.from({ length: count },
  (_, i) => song(artist + i, { artist, genre, duration }));

function checkMix(picked, expected) {
  assert.equal(new Set(picked.map(entry => entry.id)).size, picked.length);
  const counts = new Map();
  for (const { artist } of picked) counts.set(artist, (counts.get(artist) || 0) + 1);
  assert.deepEqual([...counts.values()].sort((a, b) => a - b), expected);
  const repeats = picked.filter((entry, i) => entry.artist === picked[i - 1]?.artist);
  assert.equal(repeats.length, Math.max(0, 2 * Math.max(...expected) - picked.length - 1));
}

test('25 songs give two large artists and an 11-song genre equal turns', () => {
  const records = [...tracks('Metallica', 120, 'Metal'), ...tracks('Lacuna Coil', 80, 'Metal'),
    ...tracks('Other', 11, 'Indie')];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), {
    artists: [' Metallica ', 'METALLICA', 'Lacuna Coil'], genres: new Set(['INDIE', 'indie']),
  });
  const first = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const pick = () => pickSmartPlaylist(stats, { targetCount: 25, rng: seeded(seed * 12345) });
    const mix = pick();
    checkMix(mix.picked, [8, 8, 9]);
    first.add(mix.picked[0].artist);
    assert.deepEqual(pick(), mix);
    assert.equal(mix.duration, 4500);
  }
  assert.equal(first.size, 3);
  assert.deepEqual(stats.matches.map(row => row.entry), records);
});

test('a spent artist drops out and empty selections cost no turns', () => {
  const records = [...tracks('A', 100, 'Rock'), ...tracks('B', 3, 'Pop'), ...tracks('C', 100, 'Jazz')];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { artists: ['A', 'B', 'C', 'Missing'] });
  checkMix(pickSmartPlaylist(stats, { rng: seeded(7) }).picked, [3, 11, 11]);
  checkMix(pickSmartPlaylist(stats, { targetCount: 500, rng: seeded(7) }).picked, [3, 100, 100]);
});

test('overlapping artist and genre buckets skip used IDs within the same turn', () => {
  const shared = song('shared', { artist: 'A', genre: 'Jazz; Rock' });
  const records = [...tracks('A', 4, 'Metal'), ...tracks('B', 4, 'Jazz'), ...tracks('C', 4, 'Rock'), shared];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { artists: ['A'], genres: ['Jazz', 'Rock'] });
  // All three buckets draw the shared track first. B and C must still get a turn.
  const pick = targetCount => pickSmartPlaylist(stats, { targetCount, rng: () => 0.999 }).picked;
  assert.deepEqual(pick(3).map(entry => entry.artist), ['A', 'B', 'C']);
  checkMix(pick(12), [4, 4, 4]);
  checkMix(pick(25), [4, 4, 5]);
});

test('genre turns preserve the chosen songs while spacing a repeated artist into earlier gaps', () => {
  const records = [song('a', { artist: 'A', genre: 'One' }), song('b', { artist: 'B', genre: 'Two' }),
    ...tracks('C', 3, 'Three')];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { genres: ['One', 'Two', 'Three'] });
  checkMix(pickSmartPlaylist(stats, { rng: () => 0.999 }).picked, [1, 1, 3]);
});

test('shared tracks can change bucket credit through several overlapping selections', () => {
  const records = [
    song('shared with A', { artist: 'A', genre: 'Jazz' }),
    song('shared by genres', { artist: 'B', genre: 'Jazz; Rock' }),
    song('only Rock', { artist: 'C', genre: 'Rock' }),
    ...tracks('Punk only', 2, 'Punk'),
  ];
  // Punk, Jazz and Rock get the first turns. When A needs its only track,
  // Jazz takes the shared Rock track and Rock draws its exclusive track.
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { artists: ['A'], genres: ['Jazz', 'Rock', 'Punk'] });
  const values = [0, 0.999, 0.999, 0.999, 0, 0];
  const { picked } = pickSmartPlaylist(stats, { targetCount: 4, rng: () => values.shift() ?? 0.999 });
  assert.deepEqual(picked, [records[4], ...records.slice(0, 3)]);
});

test('hours shares turns across long and short songs and stops at the closer boundary', () => {
  const records = [...tracks('A', 40, 'Rock', 540), ...tracks('B', 6, 'Jazz', 180),
    song('unknown', { artist: 'A', duration: 0 }), song('bad', { genre: 'Jazz', duration: -1 })];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { artists: ['A'], genres: ['Jazz'] });
  const pick = seconds => pickSmartPlaylist(stats, { mode: 'hours', targetHours: seconds / 3600, rng: () => 0.999 });
  const mix = pick(3600);
  assert.equal(mix.duration, 3600);
  checkMix(mix.picked, [5, 5]);
  assert.ok(mix.picked.every(entry => entry.duration > 0));
  assert.equal(pick(3800).duration, 3780);
  assert.equal(pick(4000).duration, 4140);
});

test('8-minute and 2-minute selections share a short Hours mix and skip untimed songs', () => {
  const records = [...tracks('Metallica', 80, 'Metal', 480), ...tracks('The Clash', 30, 'Punk', 120),
    song('untimed', { artist: 'Metallica', genre: 'Metal', duration: 0 })];
  const stats = smartPlaylistMatches(smartPlaylistPool(records), { artists: ['Metallica'], genres: ['Punk'] });
  for (const random of [0, 0.999]) {
    const { picked, duration } = pickSmartPlaylist(stats, { mode: 'hours', targetHours: 0.5, rng: () => random });
    checkMix(picked, [3, 3]);
    assert.equal(duration, 1800);
    assert.equal(duration, picked.reduce((sum, entry) => sum + entry.duration, 0));
    assert.ok(picked.every(entry => entry.duration > 0));
  }
});
