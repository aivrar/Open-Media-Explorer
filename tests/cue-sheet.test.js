import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cueSheetToM3u, isCueFileName, matchCueTracks, parseCueSheet,
} from '../src/lib/cue-sheet.js';
import { importPlaylistFile, resetPlaylistCacheForTests } from '../src/lib/playlists.js';

test('parseCueSheet reads album fields, quoted and unquoted files, and 75 fps indexes', () => {
  const sheet = parseCueSheet([
    'REM GENRE Jazz',
    'REM DATE 1994',
    'PERFORMER "Album Artist"',
    'TITLE "Night"',
    'FILE "Album/One.flac" WAVE',
    '  TRACK 01 AUDIO',
    '    TITLE "Intro"',
    '    INDEX 01 00:00:00',
    '  TRACK 02 AUDIO',
    '    TITLE "Second"',
    '    INDEX 00 01:00:00',
    '    INDEX 01 01:00:30',
    'FILE song.mp3 MP3',
    '  TRACK 03 AUDIO',
    '    TITLE Bare',
    '    INDEX 01 03:45:15',
  ].join('\n'));

  assert.equal(sheet.title, 'Night');
  assert.equal(sheet.performer, 'Album Artist');
  assert.equal(sheet.date, '1994');
  assert.equal(sheet.genre, 'Jazz');
  assert.deepEqual(sheet.files.map((file) => file.name), ['Album/One.flac', 'song.mp3']);
  assert.equal(sheet.tracks.length, 3);
  assert.equal(sheet.tracks[0].performer, 'Album Artist');
  assert.equal(sheet.tracks[0].startSec, 0);
  assert.equal(sheet.tracks[0].endSec, 60);
  assert.equal(sheet.tracks[1].startSec, 60 + 30 / 75);
  assert.equal(sheet.tracks[1].endSec, undefined);
  assert.equal(sheet.tracks[2].file, 'song.mp3');
  assert.equal(sheet.tracks[2].startSec, 3 * 60 + 45 + 15 / 75);
  assert.equal(sheet.tracks[2].performer, 'Album Artist');
  assert.equal(sheet.tracks[2].title, 'Bare');
});

test('a track performer overrides the album performer and INDEX 00 is only a start when INDEX 01 is missing', () => {
  const sheet = parseCueSheet([
    'PERFORMER Album',
    'FILE "disc.wav" WAVE',
    'TRACK 01 AUDIO',
    'TITLE One',
    'PERFORMER "Guest"',
    'INDEX 00 00:00:00',
    'INDEX 01 00:00:15',
    'TRACK 02 AUDIO',
    'TITLE Two',
    'INDEX 00 00:10:00',
  ].join('\r\n'));
  assert.equal(sheet.tracks[0].performer, 'Guest');
  assert.equal(sheet.tracks[0].startSec, 15 / 75);
  assert.equal(sheet.tracks[0].endSec, 10);
  assert.equal(sheet.tracks[1].performer, 'Album');
  assert.equal(sheet.tracks[1].startSec, 10);
});

test('empty and malformed cue sheets do not throw', () => {
  for (const value of ['', '   ', 'not a cue\nTRACK', null, 4, '\uFEFF']) {
    const sheet = parseCueSheet(value);
    assert.deepEqual(sheet.tracks, []);
    assert.equal(sheet.title, '');
  }
  const partial = parseCueSheet('TITLE "Only"\nFILE "x.flac" WAVE\nTRACK nope\nINDEX 01 bad');
  assert.equal(partial.title, 'Only');
  assert.deepEqual(partial.tracks, []);
});

test('cueSheetToM3u keeps http files and isCueFileName accepts the extension', () => {
  assert.equal(isCueFileName('Album.CUE'), true);
  assert.equal(isCueFileName('notes.txt'), false);
  const sheet = parseCueSheet([
    'FILE "https://example.org/live.mp3" MP3',
    'TRACK 01 AUDIO',
    'PERFORMER DJ',
    'TITLE Show',
    'INDEX 01 00:00:00',
  ].join('\n'));
  assert.match(cueSheetToM3u(sheet), /^#EXTM3U\n#EXTINF:-1,DJ - Show\nhttps:\/\/example\.org\/live\.mp3\n$/);
});

test('matchCueTracks resolves local files by path, suffix, and basename', () => {
  const library = [
    { id: 'full', rel: 'Music/Album/disc.flac', kind: 'audio' },
    { id: 'short', rel: 'Album/disc.flac', kind: 'audio' },
    { id: 'other', rel: 'Singles/other.mp3', kind: 'audio' },
  ];
  const sheet = parseCueSheet([
    'TITLE "Album"',
    'FILE "Album/disc.flac" WAVE',
    'TRACK 01 AUDIO',
    'TITLE A',
    'INDEX 01 00:00:00',
    'TRACK 02 AUDIO',
    'TITLE B',
    'INDEX 01 01:00:00',
    'FILE "D:\\\\Music\\\\missing.flac" WAVE',
    'TRACK 03 AUDIO',
    'TITLE C',
    'INDEX 01 00:00:00',
    'FILE other.mp3 MP3',
    'TRACK 01 AUDIO',
    'TITLE D',
    'INDEX 01 00:00:00',
  ].join('\n'));
  const matched = matchCueTracks(sheet, library);
  assert.equal(matched.items[0].ref, 'short');
  assert.equal(matched.items[0].cueTitle, 'A');
  assert.equal(matched.items[0].cueStart, 0);
  assert.equal(matched.items[0].cueEnd, 60);
  assert.equal(matched.items[1].cueTitle, 'B');
  assert.equal(matched.items[2].ref, 'other');
  assert.deepEqual(matched.missing, ['missing.flac']);
});

test('cue files resolve saved Windows roots and leave ambiguous filenames unmatched', () => {
  const tracks = [
    { file: 'disc.flac' },
    { file: 'Album/disc.flac' },
    { file: 'E:\\Other\\Album\\DISC.flac' },
  ];
  const library = [
    { id: 'first', folder: 'one', rel: 'Album/disc.flac', kind: 'audio' },
    { id: 'second', folder: 'two', rel: 'Album/disc.flac', kind: 'audio' },
  ];
  const folders = [{ id: 'one', path: 'D:\\Music' }, { id: 'two', path: 'E:\\Other' }];
  assert.deepEqual(matchCueTracks({ tracks }, library, folders), {
    items: [{ ref: 'second' }],
    missing: ['disc.flac', 'disc.flac'],
  });
});

test('library import accepts an http cue sheet as M3U and refuses a local cue sheet', async () => {
  const calls = [];
  const request = async (path, options) => {
    calls.push({ path, body: options?.body });
    if (!options) return { playlists: [] };
    return { playlist: { id: 'cue', name: options.body.name, items: [] } };
  };
  const local = 'FILE "album.flac" WAVE\nTRACK 01 AUDIO\nTITLE One\nINDEX 01 00:00:00\n';
  await assert.rejects(
    importPlaylistFile(new File([local], 'album.cue'), 'tv', request),
    /Drop it on a Computer playlist/,
  );
  assert.equal(calls.some((call) => call.body), false);

  const remote = 'FILE "https://example.org/a.mp3" MP3\nTRACK 01 AUDIO\nTITLE Live\nINDEX 01 00:00:00\n';
  await importPlaylistFile(new File([remote], 'show.cue'), 'radio', request);
  const posted = calls.find((call) => call.path === '/api/v1/playlists/import');
  assert.equal(posted.body.name, 'show.cue');
  assert.match(posted.body.text, /^#EXTM3U/);
  assert.match(posted.body.text, /https:\/\/example\.org\/a\.mp3/);
  await assert.rejects(
    importPlaylistFile(new File(['TITLE "Empty"\n'], 'empty.cue'), 'tv', request),
    /no audio tracks/,
  );
  await resetPlaylistCacheForTests();
});

test('BOM, Windows paths, long indexes and single quotes survive a mixed-mode sheet', () => {
  const sheet = parseCueSheet([
    "\uFEFFTITLE 'Concert'", "PERFORMER 'Guest'", "FILE 'Sub\\Long Mix.flac' WAVE",
    'TRACK 01 AUDIO', 'INDEX 01 101:02:97',
    'TRACK 02 MODE1/2352', 'INDEX 01 102:00:00',
  ].join('\r\n'));
  assert.equal(sheet.tracks.length, 1);
  const matched = matchCueTracks(sheet, [{ id: 'hit', rel: 'sub/long mix.FLAC', kind: 'audio' }]);
  assert.deepEqual(matched.items, [{ ref: 'hit', cueTitle: 'Concert', cuePerformer: 'Guest',
    cueTrack: 1, cueStart: 101 * 60 + 2 + 74 / 75, cueEnd: 102 * 60 }]);
});
