import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  activeTunerStop, BAND_ORDER, computerSelection, computerStops, favoriteComputerStops, interleaveBandLists, mixedBandsLabel,
  mixedStopsCaption, normalizeSelectedBands, ownStopBand, ownStopTag, playingBand, sameSelectedBands, toggleSelectedBands,
  tunerFollow, visibleBands,
} from '../src/modes/tuner-media.js';
import { isMixedBands, tunerBand, tunerSelectedBands } from '../src/modes/tuner.js';
import { tunerStageLayout } from '../src/modes/tuner-layout.js';
import { PART_RESUME_KEY } from '../src/lib/part-resume.js';
import { createTunerListHarness, tunerFunction, tunerSource } from './helpers/tuner-list-harness.js';

const song = (id, album, track, extra = {}) => ({
  id, album, track, title: id, kind: 'audio', folder: 'music', rel: album + '/' + id + '.mp3', duration: 180, ...extra,
});
const video = (id, extra = {}) => ({ id, kind: 'video', folder: 'videos', rel: id + '.mp4', ...extra });
const items = [
  song('A2', 'The Amber', 2, { has_cover: true }), song('A1', 'The Amber', 1),
  song('short', 'Short', 1, { duration: 1.99 }), song('Z2', 'Zebra', 2), song('Z1', 'Zebra', 1),
  video('Show S02E01', { season: 2, episode: 1 }), video('Film'),
  video('Show S01E03', { season: 1, episode: 3 }),
  song('book2', 'Novel', 2, { ext: 'm4b' }), song('book1', 'Novel', 1, { ext: 'm4b' }),
];

test('band visibility follows the Computer tab, file kinds, and snippet threshold', () => {
  assert.deepEqual(visibleBands(items, {}), ['radio', 'tv', 'music', 'videos', 'audiobooks']);
  assert.deepEqual(visibleBands(items, { tabsShown: { computer: false } }), ['radio', 'tv']);
  assert.deepEqual(visibleBands([items[2]], {}), ['radio', 'tv']);
  assert.deepEqual(visibleBands([{ ...items[2], duration: 2 }], {}), ['radio', 'tv', 'music']);
  assert.deepEqual(visibleBands([items.at(-1)], {}), ['radio', 'tv', 'audiobooks']);
});

test('album stops follow Computer order and track changes retain the album position', () => {
  const view = computerStops(items, 'music');
  assert.deepEqual(view.stations.map(s => s.title), ['The Amber', 'Zebra']);
  const [amber] = view.stations;
  assert.deepEqual(amber.entries.map(s => s.id), ['A1', 'A2']);
  assert.equal(amber._extra.computer.id, 'A2');
  assert.equal(view.positions.get('computer:A2'), view.positions.get('computer:A1'));
  assert.equal(view.positions.has('computer:short'), false);
  const selection = computerSelection(amber, entry => entry.id !== 'A1');
  assert.deepEqual(selection.entries.map(s => s.id), ['A2']);
  assert.equal(selection.index, 0);
  assert.deepEqual(selection.options, { startAt: 0 });
  assert.deepEqual(computerSelection(amber, () => false), { message: 'Unavailable' });
});

test('whole albums and individual songs count once each, even when a snippet is starred', () => {
  const stars = new Set(['computer:A1', 'computer:A2', 'computer:Z2', 'computer:short']);
  const view = favoriteComputerStops(computerStops(items, 'music'), 'music', id => stars.has(id));
  assert.deepEqual(view.stations.map(s => s.title), ['The Amber', 'Z2']);
  assert.equal(view.positions.get('computer:A2'), 0);
  assert.equal(view.positions.get('computer:Z2'), 1);
  assert.equal(view.positions.has('computer:Z1'), false);
});

test('videos put films first then episodes in season order and use the TV picture slot', () => {
  const view = computerStops(items, 'videos');
  assert.deepEqual(view.stations.map(s => s.entries[0].id), ['Film', 'Show S01E03', 'Show S02E01']);
  assert.ok(view.stations.every(s => s.title));
  assert.deepEqual(computerSelection(view.stations[0], () => true).options, {});
  assert.equal(favoriteComputerStops(view, 'videos', id => id === 'computer:Film').stations.length, 1);
  const stage = { width: 1024, height: 400, hasVideo: true };
  const picture = tunerStageLayout({ ...stage, band: 'tv' }).picture;
  assert.ok(picture);
  for (const band of ['videos', 'radio', 'music', 'audiobooks']) {
    assert.deepEqual(tunerStageLayout({ ...stage, band }).picture, picture);
  }
});

test('video stops show an episode title or a show and code, with distinct details', () => {
  const entries = [
    video('named', { rel: 'Show name/Show.name.S01E01.mp4', season: 1, episode: 1, episode_title: 'The Return' }),
    video('untitled', { rel: 'Show name/Season 1/Show.name.S01E02.mp4', season: 1, episode: 2, episode_title: '' }),
    video('legacy', { rel: 'Show name/Show.name.S01E03.mp4', season: 1, episode: 3, title: 'Show name · S01E03', year: 2001, duration: 2700 }),
    video('older', { rel: 'Show name/Show.name.S01E04.mp4', season: 1, episode: 4, title: 'A New Start' }),
    video('film', { year: 2017, duration: 9840 }),
    video('folder', { rel: 'Home movies/folder.mp4' }),
    video('year', { year: 1998 }),
    video('duration', { duration: 80, duration_estimated: true }),
  ];
  const labels = Object.fromEntries(computerStops(entries, 'videos').stations.map(stop =>
    [stop.entries[0].id, [stop.title, stop.detail]]));
  assert.deepEqual(labels, {
    named: ['The Return', 'Show name · S01E01'],
    untitled: ['Show name S01E02', 'Season 1'],
    legacy: ['Show name S01E03', '2001 · 45 min'],
    older: ['A New Start', 'Show name · S01E04'],
    film: ['film.mp4', '2017 · 2 h 44 min'],
    folder: ['folder.mp4', 'Home movies'],
    year: ['year.mp4', '1998'],
    duration: ['duration.mp4', '~1 min'],
  });
});

test('active stops follow playing, paused, or explicitly starting items', () => {
  const { stations, positions } = computerStops(items, 'music');
  const playing = positions.get('computer:A2');
  assert.equal(activeTunerStop(stations, playing, 'Playing'), 0);
  assert.equal(activeTunerStop(stations, playing, 'Paused'), 0);
  assert.equal(activeTunerStop(stations, playing, 'Loading…'), -1);
  assert.equal(activeTunerStop(stations, playing, 'Unavailable'), -1);
  assert.equal(activeTunerStop(stations, playing, 'Stopped'), -1);
  assert.equal(activeTunerStop(stations, -1, 'Playing'), -1);
  assert.equal(activeTunerStop(stations, -1, 'Paused'), -1);
  assert.equal(activeTunerStop(stations, playing, 'Playing', stations[1].id), 1);
  assert.equal(activeTunerStop(stations, -1, 'Loading…', stations[1].id), 1);
  assert.equal(activeTunerStop(stations, -1, 'Playing', 'earlier-band'), -1);
});

test('a favorite book remains a single resumable stop even with one starred part', t => {
  const memory = new Map();
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => memory.get(k) || null, setItem: (k, v) => memory.set(k, v) };
  t.after(() => { if (previous) globalThis.localStorage = previous; else delete globalThis.localStorage; });
  const view = favoriteComputerStops(computerStops(items, 'audiobooks'), 'audiobooks', id => id === 'computer:book1');
  assert.equal(view.stations.length, 1);
  const [book] = view.stations;
  assert.deepEqual(book.entries.map(s => s.id), ['book1', 'book2']);
  assert.deepEqual(book.starEntries.map(s => s.id), ['book1']);
  memory.set(PART_RESUME_KEY, JSON.stringify([
    { id: 'computer:book:' + book.book.key, partKey: 'computer:book2', position: 100 },
  ]));
  const play = computerSelection(book, () => true);
  assert.equal(play.index, 1);
  assert.equal(play.options.bookKey, book.book.key);
});

const station = { id: 'r', type: 'radio', source: 'directory', country: 'US' };
const initial = { item: station, status: 'Playing', band: 'radio', source: 'all', country: 'US',
  bands: visibleBands(items, {}), sources: ['directory'], index: -1 };
const follow = (overrides) => tunerFollow({ ...initial, ...overrides });

test('follow preserves a matching source and filters, and finds a late arriving station', () => {
  assert.deepEqual(follow({ starred: true }), { band: 'radio', source: 'all', country: 'US', index: -1, status: 'Playing' });
  assert.equal(follow({ index: 7, starred: true }).index, 7);
  assert.equal(follow({ source: 'favgroup:rock', starred: true, group: 'rock' }).source, 'favgroup:rock');
  assert.equal(follow({ source: 'favgroup:talk', starred: true, group: 'rock' }).source, 'favorites');
  assert.equal(follow({ sourceAnswered: true, starred: true }).source, 'favorites');
  assert.equal(follow({ source: 'favorites', index: 2, starred: false }).source, 'directory',
    'a stale row from a prior visit cannot keep an unstarred live station under favorites');
  const book = { type: 'audio', source: 'computer', _extra: { computer: { kind: 'Audiobook' } } };
  const resumed = follow({ item: book, source: 'favorites', index: 1, starred: false });
  assert.equal(resumed.source, 'favorites', 'another part of this book is starred');
  assert.equal(resumed.index, 1);
  assert.deepEqual(follow({ source: 'favorites', country: 'DE', status: 'Paused' }),
    { band: 'radio', source: 'directory', country: '', index: -1, status: 'Paused' });
});

test('manual tuning wins, stop clears playback, unsupported media have no dial position', () => {
  assert.equal(follow({ userChoice: true, index: 3 }), null);
  assert.deepEqual(follow({ item: null, userChoice: true, index: 3 }),
    { band: 'radio', source: 'all', country: 'US', index: -1, status: 'Stopped' });
  assert.deepEqual(follow({ item: { type: 'podcast', title: 'News' }, index: 3 }),
    { band: 'radio', source: 'all', country: 'US', index: -1, status: 'Playing' });
  const local = { type: 'audio', source: 'computer', _extra: { computer: {} } };
  assert.equal(follow({ item: local, band: 'tv', source: 'directory', starred: true }).band, 'music');
  assert.equal(follow({ item: local, band: 'tv', source: 'directory', starred: true }).source, 'favorites');
  assert.equal(follow({ item: local, bands: ['radio', 'tv'] }).index, -1);
  assert.equal(playingBand({ ...local, _extra: { computer: { duration: 1 } } }), '');
  assert.equal(playingBand({ ...local, _extra: { computer: { kind: 'Audiobook' } } }), 'audiobooks');
});

test('large libraries reuse their indexes until the snapshot changes', t => {
  const rows = Array.from({ length: 10000 }, (_, i) => song(String(i), 'Album ' + Math.floor(i / 10), i % 10));
  rows.push(...Array.from({ length: 3000 }, (_, i) => video('Film ' + i)));
  for (const [band, count] of [['music', 1000], ['videos', 3000]]) {
    const start = performance.now();
    const view = computerStops(rows, band);
    const elapsed = performance.now() - start;
    assert.equal(view.stations.length, count);
    assert.equal(computerStops(rows, band), view);
    t.diagnostic(band + ' index ' + Math.round(elapsed) + ' ms');
  }
  assert.notEqual(computerStops(rows.slice(0, 10), 'music'), computerStops(rows, 'music'));
});

/* ---------------- Mixed bands: more than one band on the dial ---------------- */

const ALL_BANDS = ['favorites', ...BAND_ORDER];
const stopOf = (id, extra = {}) => ({ id, title: id, ...extra });

test('the bands keep the order of the bar, with Web last and Favorites apart', () => {
  assert.deepEqual([...BAND_ORDER], ['radio', 'tv', 'music', 'videos', 'audiobooks', 'web']);
});

test('a click on a band from Favorites leaves Favorites for that band alone', () => {
  for (const band of BAND_ORDER) {
    assert.deepEqual(toggleSelectedBands(['favorites'], band, ALL_BANDS), [band], band);
  }
});

test('clicking more bands adds them in bar order: the second, third and fifth', () => {
  let bands = ['radio'];
  bands = toggleSelectedBands(bands, 'music', ALL_BANDS);
  assert.deepEqual(bands, ['radio', 'music'], 'second');
  bands = toggleSelectedBands(bands, 'web', ALL_BANDS);
  assert.deepEqual(bands, ['radio', 'music', 'web'], 'third');
  bands = toggleSelectedBands(bands, 'tv', ALL_BANDS);
  assert.deepEqual(bands, ['radio', 'tv', 'music', 'web'], 'fourth, slotted into bar order');
  bands = toggleSelectedBands(bands, 'videos', ALL_BANDS);
  assert.deepEqual(bands, ['radio', 'tv', 'music', 'videos', 'web'], 'fifth');
  bands = toggleSelectedBands(bands, 'audiobooks', ALL_BANDS);
  assert.deepEqual(bands, ['radio', 'tv', 'music', 'videos', 'audiobooks', 'web'], 'all six');
  assert.deepEqual(toggleSelectedBands(['web'], 'radio', ALL_BANDS), ['radio', 'web'], 'order is the bar, not the clicks');
  assert.deepEqual(toggleSelectedBands(['videos'], 'tv', ALL_BANDS), ['tv', 'videos']);
});

test('a click on a band already in a mix takes it out, and one band left is that band alone', () => {
  const all = ['radio', 'tv', 'music', 'videos', 'audiobooks', 'web'];
  assert.deepEqual(toggleSelectedBands(all, 'tv', ALL_BANDS), ['radio', 'music', 'videos', 'audiobooks', 'web']);
  assert.deepEqual(toggleSelectedBands(['radio', 'music', 'web'], 'radio', ALL_BANDS), ['music', 'web']);
  assert.deepEqual(toggleSelectedBands(['music', 'web'], 'web', ALL_BANDS), ['music']);
  assert.deepEqual(toggleSelectedBands(['radio', 'tv'], 'radio', ALL_BANDS), ['tv']);
  // Taken out and put back: the same mix.
  const mix = ['radio', 'music', 'web'];
  assert.deepEqual(toggleSelectedBands(toggleSelectedBands(mix, 'music', ALL_BANDS), 'music', ALL_BANDS), mix);
});

test('a click can never leave no band: the last band stays and is asked again', () => {
  for (const band of BAND_ORDER) {
    assert.deepEqual(toggleSelectedBands([band], band, ALL_BANDS), [band], band);
  }
  // Taking every band of a mix out one by one stops at the last one.
  let bands = ['radio', 'tv', 'music', 'videos', 'audiobooks', 'web'];
  for (const band of ['web', 'audiobooks', 'videos', 'music', 'tv', 'radio', 'radio']) {
    bands = toggleSelectedBands(bands, band, ALL_BANDS);
    assert.ok(bands.length >= 1, band);
  }
  assert.deepEqual(bands, ['radio']);
  assert.deepEqual(toggleSelectedBands([], 'radio', ALL_BANDS), ['radio'], 'nothing selected is Radio, then toggled');
});

test('Favorites clears a mix and stands alone', () => {
  assert.deepEqual(toggleSelectedBands(['radio', 'music', 'web'], 'favorites', ALL_BANDS), ['favorites']);
  assert.deepEqual(toggleSelectedBands(['favorites'], 'favorites', ALL_BANDS), ['favorites']);
  assert.deepEqual(toggleSelectedBands(['radio'], 'favorites', ALL_BANDS), ['favorites']);
  // With no favorites on the bar there is nothing to switch to.
  const noFavorites = BAND_ORDER;
  assert.deepEqual(toggleSelectedBands(['radio', 'music'], 'favorites', noFavorites), ['radio', 'music']);
});

test('toggling follows the bar: hidden bands are not added, and hidden ones in the mix are dropped', () => {
  const bar = ['radio', 'tv', 'music'];
  assert.deepEqual(toggleSelectedBands(['radio'], 'web', bar), ['radio']);
  assert.deepEqual(toggleSelectedBands(['radio'], 'videos', bar), ['radio']);
  assert.deepEqual(toggleSelectedBands(['radio'], 'nonsense', bar), ['radio']);
  assert.deepEqual(toggleSelectedBands(['radio', 'videos', 'web'], 'music', bar), ['radio', 'music']);
  assert.deepEqual(toggleSelectedBands(['favorites'], 'music', ['radio', 'tv', 'music']), ['music'],
    'Favorites gone from the bar: the new band alone');
});

test('toggling never changes the list it was given', () => {
  const current = Object.freeze(['radio', 'music']);
  const visible = Object.freeze([...ALL_BANDS]);
  assert.deepEqual(toggleSelectedBands(current, 'tv', visible), ['radio', 'tv', 'music']);
  assert.deepEqual(toggleSelectedBands(current, 'radio', visible), ['music']);
  assert.deepEqual([...current], ['radio', 'music']);
  assert.notEqual(toggleSelectedBands(current, 'radio', 'oops'), current);
});

test('the bands kept are those on the bar, once each, in bar order; none left is Radio', () => {
  assert.deepEqual(normalizeSelectedBands(['web', 'radio', 'radio', 'music'], ALL_BANDS), ['radio', 'music', 'web']);
  assert.deepEqual(normalizeSelectedBands(['music', 'videos'], ['radio', 'tv']), ['radio']);
  assert.deepEqual(normalizeSelectedBands([], ALL_BANDS), ['radio']);
  assert.deepEqual(normalizeSelectedBands(undefined, ALL_BANDS), ['radio']);
  assert.deepEqual(normalizeSelectedBands(['favorites', 'radio', 'music'], ALL_BANDS), ['favorites']);
  assert.deepEqual(normalizeSelectedBands(['favorites', 'radio', 'music'], BAND_ORDER), ['radio', 'music'],
    'Favorites not on the bar: dropped');
  assert.deepEqual(normalizeSelectedBands(['tv', 'bogus'], ALL_BANDS), ['tv']);
  assert.equal(sameSelectedBands(['radio', 'tv'], ['radio', 'tv']), true);
  assert.equal(sameSelectedBands(['radio', 'tv'], ['tv', 'radio']), false);
  assert.equal(sameSelectedBands(['radio'], ['radio', 'tv']), false);
  assert.equal(sameSelectedBands(null, []), true);
});

test('a mix takes its stops in turn from each band, so a long list cannot bury a short one', () => {
  const radio = Array.from({ length: 500 }, (_, i) => stopOf('radio:' + i, { type: 'radio' }));
  const music = ['album:a', 'album:b', 'album:c'].map((id) => stopOf(id, { type: 'audio' }));
  const web = [stopOf('web:1', { type: 'video' })];
  const merged = interleaveBandLists([radio, music, web]);
  assert.deepEqual(merged.slice(0, 8).map((stop) => stop.id), [
    'radio:0', 'album:a', 'web:1', 'radio:1', 'album:b', 'radio:2', 'album:c', 'radio:3',
  ]);
  assert.equal(merged.length, 504);
  assert.equal(merged.filter((stop) => stop.id.startsWith('album:')).length, 3);
  // Within the first 10 stops all three bands are heard.
  const early = new Set(merged.slice(0, 10).map((stop) => stop.id.split(':')[0]));
  assert.deepEqual([...early].sort(), ['album', 'radio', 'web']);
  // Each list keeps its own order.
  assert.deepEqual(merged.filter((stop) => stop.id.startsWith('radio:')).map((stop) => stop.id), radio.map((stop) => stop.id));
});

test('stops are in turn also when the lists are equal, and a one-band mix is that band as it was', () => {
  const a = ['a1', 'a2', 'a3'].map((id) => stopOf(id));
  const b = ['b1', 'b2', 'b3'].map((id) => stopOf(id));
  assert.deepEqual(interleaveBandLists([a, b]).map((stop) => stop.id), ['a1', 'b1', 'a2', 'b2', 'a3', 'b3']);
  assert.deepEqual(interleaveBandLists([a]).map((stop) => stop.id), ['a1', 'a2', 'a3']);
  assert.deepEqual(interleaveBandLists([b, a]).map((stop) => stop.id), ['b1', 'a1', 'b2', 'a2', 'b3', 'a3'],
    'the first list starts');
});

test('a stop on the dial already (same id) is never listed twice, in the same list or another', () => {
  const radio = [stopOf('s1'), stopOf('s2'), stopOf('s1'), stopOf('s3')];
  const tv = [stopOf('s2'), stopOf('t1'), stopOf('s3'), stopOf('t2')];
  const merged = interleaveBandLists([radio, tv]);
  const ids = merged.map((stop) => stop.id);
  // Round one: s1, s2. Round two: radio's s2 and s1 are on the dial, so its s3; then tv's t1.
  assert.deepEqual(ids, ['s1', 's2', 's3', 't1', 't2']);
  assert.equal(new Set(ids).size, ids.length);
  // The first copy is the one kept.
  const first = stopOf('same', { source: 'first' });
  const second = stopOf('same', { source: 'second' });
  assert.equal(interleaveBandLists([[first], [second]])[0], first);
  // A skipped copy does not cost the other bands their turn.
  assert.deepEqual(interleaveBandLists([[stopOf('x'), stopOf('x'), stopOf('y')], [stopOf('p'), stopOf('q')]])
    .map((stop) => stop.id), ['x', 'p', 'y', 'q']);
});

test('empty, missing and odd lists are skipped, and the lists given are left alone', () => {
  assert.deepEqual(interleaveBandLists([]), []);
  assert.deepEqual(interleaveBandLists(undefined), []);
  assert.deepEqual(interleaveBandLists(null), []);
  assert.deepEqual(interleaveBandLists([[], []]), []);
  assert.deepEqual(interleaveBandLists([[], [stopOf('only')], null, undefined, 'text']).map((stop) => stop.id), ['only']);
  assert.deepEqual(interleaveBandLists([[null, stopOf('a'), undefined], [stopOf('b')]]).map((stop) => stop.id), ['a', 'b']);
  // A stop without an id cannot be compared: it stays.
  assert.equal(interleaveBandLists([[{ title: 'one' }, { title: 'two' }]]).length, 2);
  const left = Object.freeze([stopOf('l1'), stopOf('l2')]);
  const right = Object.freeze([stopOf('r1')]);
  assert.deepEqual(interleaveBandLists(Object.freeze([left, right])).map((stop) => stop.id), ['l1', 'r1', 'l2']);
  assert.equal(left.length, 2);
});

test('a big mix is built at once', () => {
  const lists = [20000, 20000, 5000].map((size, list) => Array.from({ length: size }, (_, i) => stopOf(`l${list}:${i}`)));
  const start = performance.now();
  const merged = interleaveBandLists(lists);
  const elapsed = performance.now() - start;
  assert.equal(merged.length, 45000);
  assert.ok(elapsed < 1000, `${Math.round(elapsed)} ms`);
});

test('the line under a mix names its bands, and says when more are coming', () => {
  assert.equal(mixedBandsLabel(['radio', 'music', 'web']), 'Radio + Music + Web');
  assert.equal(mixedBandsLabel(['radio', 'tv', 'music', 'videos', 'audiobooks', 'web']),
    'Radio + TV + Music + Videos + Audiobooks + Web');
  assert.equal(mixedBandsLabel([]), '');
  assert.equal(mixedStopsCaption({ count: 142, bands: ['radio', 'music', 'web'] }), '142 stops across Radio + Music + Web');
  assert.equal(mixedStopsCaption({ count: 1, bands: ['radio', 'tv'] }), '1 stop across Radio + TV');
  assert.equal(mixedStopsCaption({ count: 142, bands: ['radio', 'music'], loadingMore: true }),
    '142 stops across Radio + Music \u00b7 loading more\u2026');
  assert.equal(mixedStopsCaption({ count: 9, bands: ['radio', 'music'], favorites: true }), '9 favorites across Radio + Music');
  assert.equal(mixedStopsCaption({ count: 1, bands: ['radio', 'music'], favorites: true }), '1 favorite across Radio + Music');
  assert.equal(mixedStopsCaption({ count: 4, bands: ['radio', 'music'], favorites: true, groupName: 'Rock' }), '4 favorites in Rock');
  assert.equal(mixedStopsCaption({ count: 0, bands: ['tv', 'web'] }), '0 stops across TV + Web');
  assert.equal(mixedStopsCaption({ count: 'x', bands: ['tv', 'web'] }), '0 stops across TV + Web');
});

test('Computer stops in a mix say what they are: music, video or audiobook', () => {
  const albums = computerStops(items, 'music').stations;
  const films = computerStops(items, 'videos').stations;
  const books = computerStops(items, 'audiobooks').stations;
  assert.ok(albums.length && films.length && books.length);
  for (const [stops, band, tag] of [[albums, 'music', 'Music'], [films, 'videos', 'Video'], [books, 'audiobooks', 'Audiobook']]) {
    for (const stop of stops) {
      assert.equal(ownStopBand(stop), band);
      assert.equal(ownStopTag(stop), tag);
    }
  }
  const songs = computerStops(items, 'music', { musicView: 'songs' }).stations;
  assert.ok(songs.every((stop) => ownStopBand(stop) === 'music'));
});

test('a mix of Computer bands, live stations and web stops is one dial in turn, and each stop maps to its band', () => {
  const radio = ['r1', 'r2', 'r3', 'r4'].map((id) => stopOf(id, { type: 'radio', source: 'radio-browser' }));
  const web = [stopOf('w1', { source: 'browser', type: 'video', stream_kind: 'web' })];
  const albums = computerStops(items, 'music').stations;
  const films = computerStops(items, 'videos').stations;
  const merged = interleaveBandLists([radio, albums, films, web]);
  assert.equal(merged.length, radio.length + albums.length + films.length + web.length);
  assert.deepEqual(merged.slice(0, 4).map((stop) => playingBand(stop) || ownStopBand(stop)), ['radio', 'music', 'videos', 'web']);
  assert.equal(new Set(merged.map((stop) => stop.id)).size, merged.length);
  // Computer stops keep their files, so the dial can find the playing file and tune it.
  const album = merged.find((stop) => stop.id.startsWith('album:'));
  assert.ok(album.entries.length > 0);
  assert.equal(computerSelection(album, () => true).entries.length, album.entries.length);
});

test('a single band leaves the Tuner as it was: not a mix, its own band, live bands report Radio or TV', () => {
  assert.equal(isMixedBands(), false);
  assert.deepEqual(tunerSelectedBands(), ['radio']);
  assert.equal(tunerBand(), 'radio');
  // The list handed out is a copy.
  tunerSelectedBands().push('tv');
  assert.deepEqual(tunerSelectedBands(), ['radio']);
});

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');

test('the band buttons add and remove bands, show every chosen one pressed, and say how they work', async () => {
  const tuner = await read('src/modes/tuner.js');
  assert.match(tuner, /selectedBands: \['radio'\],/);
  assert.match(tuner, /const next = toggleSelectedBands\(state\.selectedBands, b, visibleBandIds\(\)\);/);
  assert.match(tuner, /if \(!reload && sameSelectedBands\(next, state\.selectedBands\)\) return;\s+cardArt\.clear\(\);\s+shuffleBag\.reset\(\);/);
  assert.match(tuner, /settings\.tabsShown\?\.browser === false\) \{ setBand\('radio', \{ reload: true \}\); return; \}/);
  assert.match(tuner, /applySelectedBands\(next\);/);
  const sync = tuner.slice(tuner.indexOf('function syncBandButtons() {'), tuner.indexOf('// Copy decoded pixels only.'));
  assert.match(sync, /const active = state\.selectedBands\.includes\(btn\.dataset\.band\);/);
  assert.match(sync, /btn\.classList\.toggle\('is-active', active\);\n\s+btn\.setAttribute\('aria-pressed', active \? 'true' : 'false'\);/);
  assert.match(tuner, /const BAND_MIX_HINT = 'Click to include or remove from the Tuner mix';/);
  assert.match(sync, /BAND_MIX_HINT/);
  const shell = tuner.slice(tuner.indexOf('function buildShell() {'), tuner.indexOf('function buildVizLevel() {'));
  assert.match(shell, /const on = state\.selectedBands\.includes\(b\.id\);/);
  assert.match(shell, /'aria-pressed': on \? 'true' : 'false'/);
  // The state only ever changes through the two helpers, so band and selection agree.
  assert.deepEqual(tuner.match(/state\.band = /g), ['state.band = ', 'state.band = ']);
});

test('a mix is on when more than one band is chosen, and is not a Radio or TV band', async () => {
  const tuner = await read('src/modes/tuner.js');
  assert.match(tuner, /export function isMixedBands\(\) \{\n\s+return state\.selectedBands\.length > 1;\n\}/);
  assert.match(tuner, /export function tunerBand\(\) \{ return !isMixedBands\(\) && isLiveBand\(state\.band\) \? state\.band : ''; \}/);
  assert.match(tuner, /function applySelectedBands\(next\) \{\n\s+state\.selectedBands = next;\n\s+state\.band = next\[0\];\n\}/);
  assert.match(tuner, /function setSingleBand\(band\) \{\n\s+state\.band = band;\n\s+state\.selectedBands = \[band\];\n\}/);
});

test('a mix offers Country for live bands, Show for Music, no Next, and its own Source list', async () => {
  const tuner = await read('src/modes/tuner.js');
  const rebuild = tuner.match(/function rebuildSourceSelect\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(rebuild, /if \(isMixedBands\(\)\) \{\n\s+rebuildMixedSourceSelect\(\);\n\s+return;\n\s+\}/);
  const mixed = tuner.match(/function rebuildMixedSourceSelect\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(mixed, /ui\.countrySel\.hidden = !bands\.some\(isLiveBand\);/);
  assert.match(mixed, /ui\.musicViewLabel\.hidden = ui\.musicViewSel\.hidden = !bands\.includes\('music'\);/);
  assert.match(mixed, /ui\.nextScopeLabel\.hidden = ui\.nextScopeSel\.hidden = true;/);
  assert.match(mixed, /text: 'All selected sources'/);
  assert.match(mixed, /attrs: \{ value: FAVORITES \}, text: '\\u2605 My favorites'/);
  assert.match(mixed, /for \(const group of groups\)/);
  assert.match(mixed, /if \(!isFavoritesSource\(state\.sourceFilter\)\) state\.sourceFilter = 'all';/);
  assert.match(tuner, /return !isMixedBands\(\) && state\.band === 'music' && state\.musicView === 'albums' && state\.nextScope === 'album';/);
  // The categories offered are those holding a favorite in a chosen band.
  const groups = tuner.match(/function mixedFavoriteGroupsOf\(bands\) \{[\s\S]*?\n\}/)[0];
  assert.match(groups, /ownFavoriteGroups\(band\)/);
  assert.match(groups, /webFavoriteGroups\(\)/);
  assert.match(groups, /favoriteStations\(favorites, \{ band, country: state\.country, settings \}\)/);
});

test('a mix loads local stops at once, then live sources as they answer, without touching a single band', async () => {
  const tuner = await read('src/modes/tuner.js');
  assert.match(tuner, /if \(isMixedBands\(\)\) \{\n\s+if \(mixedIsLocal\(\)\) loadFavoriteStations\(\);\n\s+else await loadMixedStops\(\{ onlySourceIds, preserve, automatic \}\);\n\s+return;\n\s+\}/);
  const collect = tuner.match(/function collectMixedStops\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(collect, /interleaveBandLists\(state\.selectedBands\.map\(/);
  assert.match(collect, /ownStopView\(band, favoritesOnly, groupId\)\.stations/);
  assert.match(collect, /webStopsForFilter\(favoritesOnly \? state\.sourceFilter : 'all'\)/);
  assert.match(collect, /favoriteStations\(favorites, \{ band, country: state\.country, settings, groupId \}\)/);
  assert.match(collect, /liveSources\(band\)\.flatMap\(/);
  const load = tuner.slice(tuner.indexOf('async function loadMixedStops('), tuner.indexOf('function applyContentPreference('));
  assert.match(load, /cachedLiveSourceItems\(cand\.sourceId, \{/);
  assert.match(load, /catalogScheduler\.enqueue\(\{/);
  assert.match(load, /priority: CATALOG_PRIORITY\.USER,/);
  assert.match(load, /await runLiveLoad\(\{\n\s+candidates,\n\s+signal: controller\.signal,/);
  assert.match(load, /isCurrent: \(\) => gen === state\.loadGen,/);
  assert.match(load, /onDone: finishLoad,/);
  assert.match(load, /rebuildMixedList\(selectedId\);/);
  assert.match(load, /scheduleSourceGrowth\(gen, cand\.source\);/);
  assert.match(load, /sourceRetries\.fail\(cand, retrySource,/);
  assert.doesNotMatch(load, /autoRetry\.settle\(|Promise\.allSettled/, 'the one settle stays in finishLoad');
  // Paged growth works for every chosen live band, and single-band growth is as it was.
  assert.match(tuner, /const band = source\.types\.find\(\(type\) => state\.selectedBands\.includes\(type\)\) \|\| state\.band;/);
  assert.match(tuner, /!state\.selectedBands\.includes\(item\.type\) \|\| item\.delivery !== 'live'/);
  // A reload of the favorites or Computer part never cuts a live mix short.
  const favorites = tuner.match(/function loadFavoriteStations\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(favorites, /if \(isMixedBands\(\) && !mixedIsLocal\(\)\) \{\n\s+refreshMixedStops\(\);\n\s+return;\n\s+\}/);
  assert.match(favorites, /if \(isMixedBands\(\)\) \{[\s\S]*?setStations\(collectMixedStops\(\)\);/);
});

test('the single-band load is untouched: still its own sources, key and growth', async () => {
  const tuner = await read('src/modes/tuner.js');
  const single = tuner.slice(tuner.indexOf('async function loadStations('), tuner.indexOf('function finishLoad()'));
  assert.match(single, /const candidates = liveSources\(\)\.filter\(/);
  assert.match(single, /const opts = \{ limit: 240, type: state\.band \};/);
  assert.match(single, /publishStations\(source\.id, items, selectedId\);/);
  assert.doesNotMatch(single.slice(single.indexOf('const gen = ++state.loadGen;')), /isMixedBands|mixedLive/);
  assert.match(tuner, /band: state\.selectedBands\.join\('\+'\), country: state\.country, sourceFilter: state\.sourceFilter,/);
});

test('cards, captions, the dial and playback treat a mix like Favorites', async () => {
  const tuner = await read('src/modes/tuner.js');
  assert.match(tuner, /return state\.selectedBands\.some\(isOwnBand\) \|\| tunerCardsShowPictures\(state\.cardSize\);/);
  const caption = tuner.match(/function renderStationCaption\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(caption, /if \(isMixedBands\(\)\) \{[\s\S]*?mixedStopsCaption\(\{[\s\S]*?loadingMore:[\s\S]*?growthActiveSources\.size > 0/);
  assert.match(tuner, /const tagged = isFavoritesBand\(state\.band\) \|\| isMixedBands\(\);/);
  assert.match(tuner, /text = tagged \? `Web \\u00b7 \$\{webHost\}`/);
  assert.match(tuner, /if \(isMixedBands\(\)\) sourceLine\.textContent = \[ownStopTag\(station\), sourceLine\.textContent\]/);
  assert.match(tuner, /if \(isMixedBands\(\)\) return dialPosition\(state\.stations, item\.id\);/);
  assert.match(tuner, /function mixedHasWeb\(\) \{\n\s+return isMixedBands\(\) && state\.selectedBands\.includes\(WEB_BAND\);\n\}/);
  assert.match(tuner, /const webSelected = \(isWebBand\(state\.band\) \|\| isFavoritesBand\(state\.band\) \|\| mixedHasWeb\(\)\)/);
  assert.match(tuner, /\(\(isFavoritesBand\(state\.band\) \|\| mixedHasWeb\(\)\) && !getState\(\)\.currentItem\)/);
  // A Computer stop is playing when one of its files is, in any band or mix.
  assert.match(tuner, /s\.entries\.some\(\(entry\) => computerItemId\(entry\) === current\?\.id\)/);
  assert.doesNotMatch(tuner, /ownView\?\.positions\.get\(current\?\.id\) === state\.index/);
});

test('following playback keeps a mix when the playing item is in it, and leaves it for another band', async () => {
  const tuner = await read('src/modes/tuner.js');
  const follow = tuner.slice(tuner.indexOf('function followPlayback('), tuner.indexOf('function syncPlaceholder('));
  assert.match(follow, /const staysInMix = isMixedBands\(\) && \(!item\n\s+\|\| \(!userChoice && \(state\.selectedBands\.includes\(target\) \|\| index >= 0\)\)\);/);
  assert.match(follow, /const decision = staysInMix\n\s+\? \{ band: state\.band, source: state\.sourceFilter, country: state\.country, index,/);
  assert.match(follow, /if \(decision\.band !== state\.band\) setSingleBand\(decision\.band\);/);
  assert.match(follow, /if \(!userChoice && !isMixedBands\(\) && bands\.includes\(target\) && isOwnBand\(target\)/);
  assert.match(follow, /if \(mixedHasWeb\(\) && !isFavoritesSource\(state\.sourceFilter\) && !onDial\(\)\) refreshMixedStops\(\);/);
  // A page that is playing but not listed leaves the mix for the Web band alone.
  assert.match(follow, /setSingleBand\(WEB_BAND\);/);
  const position = tuner.match(/function positionInLiveList\(index\) \{[\s\S]*?\n\}/)[0];
  assert.match(position, /!selectedLiveBands\(\)\.includes\(followed\.type\)/);
  assert.match(position, /liveStateKey\(followed\.type, followed\.source\)/);
});

test('locking Music and hiding Favorites rebuild the dial even when the hidden band was alone', () => {
  for (const selected of [['music'], ['favorites'], ['tv', 'music']]) {
    const stale = { id: 'computer:old', source: 'computer', type: 'audio' };
    const { context, state, calls } = createTunerListHarness({ band: selected[0], followed: stale, stations: [stale] });
    state.selectedBands = selected;
    context.visibleBandIds = () => ['radio', 'tv'];
    let cleared = 0, synced = 0;
    context.cardArt.clear = () => cleared++;
    context.ui.layout.sync = () => synced++;
    assert.equal(context.reconcileBands(), true);
    const expected = selected.includes('tv') ? 'tv' : 'radio';
    assert.deepEqual([...state.selectedBands], [expected]);
    assert.equal(context.followed, null);
    assert.equal(state.stations[0].id, expected + ':1');
    assert.deepEqual([calls.loads, calls.tunes, cleared, synced], [1, 0, 1, 1]);
  }
  assert.match(tunerFunction('followPlayback'), /const bands = visibleBandIds/);
  assert.doesNotMatch(tunerSource, /refreshList\(/);
});

test('Computer, Browser, favorites and settings changes reach a mix without cutting a live load short', async () => {
  const tuner = await read('src/modes/tuner.js');
  const refresh = tuner.match(/function refreshMixedStops\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(refresh, /if \(mixedIsLocal\(\)\) \{\n\s+loadFavoriteStations\(\);\n\s+return;\n\s+\}\n\s+rebuildSourceSelect\(\);\n\s+rebuildMixedList\(\);/);
  assert.match(tuner, /if \(isMixedBands\(\)\) refreshMixedStops\(\);\n\s+else loadFavoriteStations\(\);/, 'Show Albums / All songs');
  assert.match(tuner, /if \(reconcileBands\(\)\) return;\s+if \(isMixedBands\(\)\) refreshMixedStops\(\);/, 'favorites change');
  assert.match(tuner, /if \(isMixedBands\(\)\) refreshMixedStops\(\);\n\s+else if \(isFavoritesBand\(state\.band\) \|\| isWebBand\(state\.band\) \|\| isFavoritesSource\(state\.sourceFilter\)\) loadFavoriteStations\(\);/, 'categories change');
  assert.match(tuner, /browserShown = nextBrowserShown;\s+if \(reconcileBands\(\)\) return;/);
  assert.match(tuner, /subscribe\('computer-queue-ended', advanceEndedQueue\)/);
  assert.match(tuner, /\} else if \(isFavoritesBand\(state\.band\) \|\| mixedHasWeb\(\)\) \{\n\s+renderStationList\(\);/);
  // Tuning in a mix leaves the single-band shuffle and Computer shuffle alone.
  assert.match(tuner, /const shuffledOwn = !isMixedBands\(\) && isOwnBand\(state\.band\)/);
  assert.match(tuner, /if \(isOwnBand\(state\.band\) && state\.band !== 'audiobooks' && !isMixedBands\(\)\) setComputerShuffle\(next\);/);
  assert.match(tuner, /if \(!isWebBand\(state\.band\) && !isFavoritesBand\(state\.band\) && !isMixedBands\(\)\) \{/, 'a mix never saves the favorites-only choice');
});

test('the new helper code is plain ASCII', async () => {
  const media = await readFile(new URL('../src/modes/tuner-media.js', import.meta.url), 'utf8');
  const added = media.slice(media.indexOf('export const BAND_ORDER'), media.indexOf('const libraries = new WeakMap()'));
  assert.ok(added.length > 500);
  assert.ok(!/[^\x00-\x7f]/.test(added));
});

test('an empty list followed by a full reload never starts the first station', () => {
  for (const currentItem of [null, { id: 'radio:elsewhere', source: 'other', type: 'radio' }]) {
    const { context, state, calls } = createTunerListHarness({ band: 'radio', currentItem, lists: { radio: [] } });
    context.changeListByHand();
    assert.equal(state.stations.length, 0);
    // An automatic retry (or a later reload) finds stations this time.
    context.lists.radio = [{ id: 'radio:1', source: 'src', type: 'radio' }, { id: 'radio:2', source: 'src', type: 'radio' }];
    context.loadStations();
    assert.equal(state.stations.length, 2);
    // A source that answers after the load ended adds its stations too.
    context.publishStations('late', [{ id: 'radio:3', source: 'late', type: 'radio' }]);
    assert.equal(state.stations.length, 3);
    assert.equal(calls.tunes, 0, currentItem ? 'station playing elsewhere' : 'idle');
  }
});

test('no Tuner list change can start playback: only the dial, the list, keys and Next/Prev tune', () => {
  for (const gone of ['tuneAfterLoad', 'tuneChosenList', 'wasOnDial', 'retuneAfterListChange']) {
    assert.ok(!tunerSource.includes(gone), `${gone} is gone`);
  }
  const listChanges = [
    'chooseManually', 'changeListByHand', 'setBand', 'syncBandButtons', 'loadStations', 'loadFavoriteStations',
    'loadMixedStops', 'refreshMixedStops', 'rebuildMixedList', 'seedCachedLiveStations', 'publishStations',
    'finishLoad', 'applyContentPreference', 'followPlayback', 'showSelection',
  ];
  for (const name of listChanges) {
    assert.doesNotMatch(tunerFunction(name),
      /scheduleTune\(|tuneCurrent\(|playItem\(|playComputerEntries\(|dialSettle\.schedule\(/, name);
  }
  // List clicks and Enter tune immediately. The rotary inputs and transport
  // steps settle before they tune.
  const callers = new Set();
  for (const match of tunerSource.matchAll(/(?<!function )scheduleTune\(/g)) {
    const heads = [...tunerSource.slice(0, match.index).matchAll(/^(?:export )?(?:async )?function (\w+)\(/gm)];
    callers.add(heads.at(-1)[1]);
  }
  assert.deepEqual([...callers].sort(), ['advanceNext', 'bindDialEvents', 'step']);
  assert.match(tunerSource,
    /countrySel\.addEventListener\('change', \(\) => \{ state\.country = ui\.countrySel\.value; changeListByHand\(\); \}\);/);
});

test('an ending Computer queue advances only while Tuner follows a stop still on the dial', () => {
  const song = { id: 'computer:song', source: 'computer', type: 'audio' };
  const other = { id: 'computer:other', source: 'computer', type: 'audio' };
  const { context, calls, state } = createTunerListHarness({ band: 'music', currentItem: song, followed: song, stations: [other, song] });
  const event = { queue: { originalEntries: [song] }, item: song };
  context.advanceEndedQueue(event);
  assert.equal(calls.scheduled.stopId, other.id, 'continues from the followed song');

  context.changeListByHand();
  state.stations = [other, song];
  context.advanceEndedQueue(event);
  assert.equal(calls.scheduled, undefined, 'browsing even a list containing the song breaks dial follow');
});

test('Tuner shell band and filter events stay passive, and transport, station clicks and keys tune', async () => {
  const radio = { id: 'radio:1', source: 'src', type: 'radio' };
  const { context, state, calls, app } = createTunerListHarness({ currentItem: radio, followed: radio });
  const root = context.buildShell();
  const { ui } = context;
  context.loadStations();
  const fire = (target, type, data = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), data);
    target.dispatchEvent(event);
  };
  const clickBand = (id) => fire(ui.bandSwitch.children.find((node) => node.getAttribute('data-band') === id), 'click');
  clickBand('tv');
  clickBand('radio');
  ui.countrySel.value = 'DE';
  fire(ui.countrySel, 'change');
  ui.sourceSel.value = 'favorites';
  fire(ui.sourceSel, 'change');
  assert.equal(state.band, 'tv');
  assert.equal(app.currentItem, radio);
  assert.equal(calls.tunes, 0);
  assert.equal(calls.plays, 0);

  ui.stationList.update(state.stations, state.index, 150, 'small');
  const stationClick = new Event('click');
  Object.defineProperty(stationClick, 'target', { value: ui.listContent.children[1] });
  ui.list.dispatchEvent(stationClick);
  assert.equal(calls.lastPlayed, 'tv:2', 'station click invokes playback before a settle timer');
  assert.equal(calls.tunes, 0);

  fire(ui.prevBtn, 'click');
  assert.equal(calls.scheduled.stopId, 'tv:1');
  await context.tuneCurrent(calls.scheduled);
  fire(ui.nextBtn, 'click');
  assert.equal(calls.scheduled.stopId, 'tv:2');
  await context.tuneCurrent(calls.scheduled);
  fire(root, 'keydown', { key: 'ArrowLeft' });
  assert.equal(calls.scheduled.stopId, 'tv:1');
  fire(root, 'keydown', { key: 'Enter' });
  assert.equal(calls.scheduled, undefined, 'Enter supersedes the pending settle');
  assert.equal(calls.lastPlayed, 'tv:1');
  ui.stationList.destroy();
});

test('clicking or cancelling a dial drag is passive, and a settled turn keeps its stop through a refresh', async () => {
  const { context, state, calls } = createTunerListHarness();
  context.loadStations();
  const dial = new EventTarget();
  dial.classList = { add() {}, remove() {} };
  dial.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  const fire = (target, type, data = {}) => target.dispatchEvent(Object.assign(new Event(type), data));
  context.bindDialEvents(dial);

  fire(dial, 'mousedown', { clientX: 100, clientY: 50 });
  fire(context.window, 'mouseup');
  fire(dial, 'touchstart', { touches: [{ clientX: 100, clientY: 50 }] });
  fire(context.window, 'touchmove', { touches: [{ clientX: 100, clientY: 60 }] });
  fire(context.window, 'touchcancel');
  assert.equal(calls.tunes, 0);
  assert.equal(state.index, 0);

  fire(dial, 'mousedown', { clientX: 100, clientY: 50 });
  fire(context.window, 'mousemove', { clientX: 100, clientY: 60 });
  fire(context.window, 'mouseup');
  assert.equal(calls.scheduled.stopId, 'radio:2');
  assert.equal(calls.plays, 0, 'drag waits for the settle');
  state.stations.reverse();
  // A refresh rebuilt the dial without following the original position.
  await context.tuneCurrent(calls.scheduled);
  assert.equal(calls.lastPlayed, 'radio:2');

  fire(dial, 'wheel', { deltaY: 100 });
  assert.equal(calls.scheduled.stopId, 'radio:1');
  state.stations.pop();
  await context.tuneCurrent(calls.scheduled);
  assert.equal(calls.plays, 1, 'a removed stop cannot tune its replacement');
});
