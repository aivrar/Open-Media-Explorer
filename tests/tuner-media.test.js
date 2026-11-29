import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeTunerStop, computerSelection, computerStops, favoriteComputerStops, playingBand, tunerFollow, visibleBands,
} from '../src/modes/tuner-media.js';
import { tunerStageLayout } from '../src/modes/tuner-layout.js';
import { PART_RESUME_KEY } from '../src/lib/part-resume.js';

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
