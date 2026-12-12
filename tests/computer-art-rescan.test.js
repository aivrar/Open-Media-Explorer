import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMissingComputerArt, clearMissingFolderArt, computerArtSource, computerArtToken, computerItemArtKey,
  createComputerArtworkSwap, getComputerArtEpoch, loadArtworkImage, purgeComputerArtworkCaches,
} from '../src/lib/artwork.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { albumsOf, booksOf, genresOf, showsOf } from '../src/lib/computer-catalog.js';
import { createComputerLibrary } from '../src/lib/computer-library.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { computerItemForView } from '../src/modes/library/computer.js';
import { mixedComputerFavoriteStop } from '../src/modes/tuner-media.js';
import { FakeElement } from './helpers/fake-dom.js';

const session = () => Response.json({ ok: true, data: { token: 'rescan-token' } });
const settle = () => new Promise(setImmediate);

function imageTarget() {
  const image = new FakeElement('', 'img');
  Object.defineProperty(image, 'src', {
    set(value) {
      image.setAttribute('src', value);
      image.naturalWidth = 64;
      image.complete = true;
    },
  });
  return image;
}

test('Issue #6: acceptPlayedEntry expires the changed artwork and manual rescan bumps artGeneration even when unchanged', async (t) => {
  purgeComputerArtworkCaches();
  t.after(purgeComputerArtworkCaches);

  let revision = 1;
  let manualCalls = 0;
  const entryA = { id: 'track-1', folder: 'f1', kind: 'audio', rel: 'Song.mp3', title: 'Song', has_cover: true, art_ver: 'verA' };
  const entryB = { ...entryA, art_ver: 'verB' };
  const startComputerScan = t.mock.fn(async (opts = {}) => {
    if (opts.manual) manualCalls += 1;
    return { scanning: false, revision };
  });
  const loadComputerLibrary = t.mock.fn(async (since) => ({
    generation: 'g1',
    revision,
    ...(since != null ? { unchanged: true } : {}),
    items: [entryB],
    folders: [{ id: 'f1', path: 'C:\\Music', available: true }],
  }));
  loadComputerLibrary.mock.mockImplementationOnce(async () => ({
    generation: 'g1',
    revision: 1,
    items: [entryA],
    folders: [{ id: 'f1', path: 'C:\\Music', available: true }],
  }));

  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision }),
    loadComputerLibrary,
    startComputerScan,
  });
  t.after(library.closeComputerLibrary);

  await library.openComputerLibrary();
  const epochBefore = getComputerArtEpoch();
  const genBefore = library.getComputerLibrary().artGeneration;

  // Only this file and its parent folder change on opening an edited song.
  const token = () => computerArtToken(computerArtSource('track-1'));
  const oldToken = token();
  library.acceptPlayedEntry('track-1', entryB);
  assert.equal(getComputerArtEpoch(), epochBefore);
  assert.notEqual(token(), oldToken);
  const freshToken = token();
  library.acceptPlayedEntry('track-1', { ...entryB });
  assert.equal(token(), freshToken);
  assert.equal(library.getComputerLibrary().artGeneration, genBefore + 1);
  library.acceptPlayedEntry('track-1', entryA, entryA);
  await settle();
  assert.equal(library.getComputerLibrary().items[0].art_ver, 'verB', 'late probe cannot roll back fresh artwork');
  assert.equal(token(), freshToken);

  // Step 2: Subsequent manual Rescan returning unchanged still sends manual:true and bumps artGeneration.
  const epochBeforeRescan = getComputerArtEpoch();
  const genBeforeRescan = library.getComputerLibrary().artGeneration;
  await library.rescan();
  assert.equal(manualCalls, 1);
  assert.notEqual(getComputerArtEpoch(), epochBeforeRescan);
  assert.equal(library.getComputerLibrary().artGeneration, genBeforeRescan + 1);

  // Step 3: notifyArtPurged() bumps both epoch and artGeneration.
  const epochBeforePurge = getComputerArtEpoch();
  const genBeforePurge = library.getComputerLibrary().artGeneration;
  library.notifyArtPurged();
  assert.notEqual(getComputerArtEpoch(), epochBeforePurge);
  assert.equal(library.getComputerLibrary().artGeneration, genBeforePurge + 1);
});

test('late in-flight Computer art blob fetch does not repopulate cache after clearMissingComputerArt (H2)', async (t) => {
  resetControlSession();
  purgeComputerArtworkCaches();
  t.after(() => { purgeComputerArtworkCaches(); resetControlSession(); });

  const oldFetch = Promise.withResolvers();
  let artCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/session') return session();
    artCalls += 1;
    if (artCalls === 1) return oldFetch.promise;
    return new Response(new Uint8Array([255, 216, 255, 217, 2]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: '"cover-b"' },
    });
  };
  t.after(() => { globalThis.fetch = origFetch; });

  const source = computerArtSource('race-cover');
  const first = loadArtworkImage(imageTarget(), source, {
    createUrl: () => 'blob:a', revokeUrl() {}, requireConnected: false,
  });
  await settle();
  assert.equal(artCalls, 1);

  // Clear caches while fetch #1 is still in flight.
  clearMissingComputerArt();
  oldFetch.resolve(new Response(new Uint8Array([255, 216, 255, 217, 1]), {
    headers: { 'Content-Type': 'image/jpeg', ETag: '"cover-a"' },
  }));
  await first;

  // Next load must NOT hit stale blob A from memory cache; it must fetch fresh cover B.
  let seenEtag = '';
  await loadArtworkImage(imageTarget(), source, {
    createUrl: () => 'blob:b',
    revokeUrl() {},
    requireConnected: false,
    keepObjectUrl(_u, tag) { seenEtag = tag; return false; },
  });
  assert.equal(artCalls, 2);
  assert.equal(seenEtag, '"cover-b"');
});

test('folder artwork fetches use cache: no-cache (M1)', async (t) => {
  resetControlSession();
  purgeComputerArtworkCaches();
  t.after(() => { purgeComputerArtworkCaches(); resetControlSession(); });

  let seenCache = '';
  const fetchImpl = async (url, options = {}) => {
    if (url === '/api/v1/session') return session();
    seenCache = options.cache;
    return new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: '"folder-1"' },
    });
  };
  await loadArtworkImage(imageTarget(), computerArtSource('folder-anchor', { folderDepth: 1 }), {
    fetchImpl,
    folderArtKey: '["root","Folder"]',
    createUrl: () => 'blob:folder',
    revokeUrl() {},
    requireConnected: false,
  });
  assert.equal(seenCache, 'no-cache');
  clearMissingFolderArt();
});

test('createComputerArtworkSwap retries after failure and computerItemArtKey busts on artVer and epoch (M3)', async () => {
  purgeComputerArtworkCaches();
  const itemA = makeComputerItem({ id: 't1', kind: 'audio', title: 'T1', has_cover: true, art_ver: 'v1' });
  const itemB = makeComputerItem({ id: 't1', kind: 'audio', title: 'T1', has_cover: true, art_ver: 'v2' });
  const source = computerArtSource('t1');
  const keyA = computerItemArtKey(itemA, source);
  const keyB = computerItemArtKey(itemB, source);
  assert.notEqual(keyA, keyB);
  purgeComputerArtworkCaches();
  assert.notEqual(computerItemArtKey(itemA, source), keyA);

  let attempts = 0;
  const shown = [];
  const doc = { createElement: () => new FakeElement('', 'img') };
  const swap = createComputerArtworkSwap(doc, (url) => shown.push(url), {
    loadImage: async (_img, _src, opts) => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary 503');
      opts.keepObjectUrl('blob:retry-ok', '"ok"');
    },
  });
  swap.show(keyA, source);
  await settle();
  assert.equal(attempts, 1);
  // Retrying the same key after a failure must NOT be suppressed.
  swap.show(keyA, source);
  await settle();
  assert.equal(attempts, 2);
  assert.equal(shown.at(-1), 'blob:retry-ok');
});

test('manual rescan survives closeComputerLibrary({ keepActiveScan: true }) and closes when done (H6)', async (t) => {
  const timers = new Map();
  let nextTimer = 1;
  let scanning = true;
  let revision = 1;
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning, revision }),
    loadComputerLibrary: async () => ({ revision, items: [{ id: 'a', kind: 'audio', art_ver: 'v' + revision }], folders: [] }),
    startComputerScan: async () => ({ scanning, revision }),
    setTimeout: (fn) => { const id = nextTimer++; timers.set(id, fn); return id; },
    clearTimeout: (id) => timers.delete(id),
  });
  t.after(library.closeComputerLibrary);

  scanning = false;
  await library.openComputerLibrary();
  scanning = true;
  await library.rescan();
  assert.equal(timers.size, 1);

  // Switching away from Computer tab during an explicit Rescan keeps polling alive.
  library.closeComputerLibrary({ keepActiveScan: true });
  assert.equal(timers.size, 1);

  // Finish scan -> final refresh runs and detached session closes cleanly with 0 timers.
  scanning = false;
  revision = 2;
  const [id, fn] = [...timers.entries()][0];
  timers.delete(id);
  await fn();
  await settle();
  assert.equal(library.getComputerLibrary().revision, 2);
  assert.equal(timers.size, 0);
});

test('Library Favorites and Tuner mixed stops reflect live re-tagged metadata and artVer (H8, M2)', () => {
  const savedFavorite = makeComputerItem({
    id: 'fav1', folder: 'f1', kind: 'audio', rel: 'Song.mp3',
    title: 'Old Title', artist: 'Old Artist', album: 'Old Album', has_cover: true, art_ver: 'v1',
  });
  const liveEntry = {
    id: 'fav1', folder: 'f1', kind: 'audio', rel: 'Song.mp3',
    title: 'New Title', artist: 'New Artist', album: 'New Album', has_cover: true, art_ver: 'v2',
  };
  const snapshot = {
    items: [liveEntry],
    folders: [{ id: 'f1', path: 'C:\\Music', available: true }],
    missingFiles: new Set(),
    loaded: true,
  };
  const viewItem = computerItemForView(savedFavorite, snapshot);
  assert.equal(viewItem.title, 'New Title');
  assert.equal(viewItem._extra.computer.artVer, 'v2');

  const tunerStop = mixedComputerFavoriteStop(savedFavorite, snapshot.items);
  assert.equal(tunerStop.title, 'New Title');
  assert.equal(tunerStop._extra.computer.artVer, 'v2');
});

test('albums, shows, books, and genres pick readable cover representatives (L2, M9)', () => {
  const albumTracks = [
    { id: 'bad', folder: 'f', kind: 'audio', rel: 'A/01.mp3', album: 'Alb', artist: 'Art', error: 'bad', has_cover: true },
    { id: 'good', folder: 'f', kind: 'audio', rel: 'A/02.mp3', album: 'Alb', artist: 'Art', has_cover: true },
  ];
  const [album] = albumsOf(albumTracks);
  assert.equal(album.artEntryId, 'good');
  assert.equal(album.artError, '');

  const [genre] = genresOf([{ ...albumTracks[0], genre: 'Rock' }, { ...albumTracks[1], genre: 'Rock' }]);
  assert.equal(genre.artEntryId, 'good');
  assert.equal(genre.artError, '');

  const [show] = showsOf([
    { id: 'ep1', folder: 'f', kind: 'video', rel: 'Show/Show S01E01.mp4', season: 1, episode: 1, error: 'bad' },
    { id: 'ep2', folder: 'f', kind: 'video', rel: 'Show/Show S01E02.mp4', season: 1, episode: 2, has_cover: true },
  ]);
  assert.equal(show.artEntryId, 'ep2');
  assert.equal(show.artError, '');

  const [book] = booksOf([
    { id: 'b1', folder: 'f', kind: 'audio', rel: 'Book/01.m4b', album: 'Novel', artist: 'Auth', error: 'bad', has_cover: true },
    { id: 'b2', folder: 'f', kind: 'audio', rel: 'Book/02.m4b', album: 'Novel', artist: 'Auth', has_cover: true },
  ]);
  assert.equal(book.artEntryId, 'b2');
  assert.equal(book.artError, '');
});

test('Issue #6: acceptPlayedEntry keeps artwork caches when only the length or probe result changes', async (t) => {
  purgeComputerArtworkCaches();
  t.after(purgeComputerArtworkCaches);
  const entry = {
    id: 'clip-1', folder: 'f1', kind: 'video', rel: 'Clip.mkv', title: 'Clip', has_cover: true, art_ver: 'verA',
    duration: 100, probed: false,
  };
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision: 1 }),
    loadComputerLibrary: async () => ({
      generation: 'g1', revision: 1, items: [entry], folders: [{ id: 'f1', path: 'C:\\Videos', available: true }],
    }),
    startComputerScan: async () => ({ scanning: false, revision: 1 }),
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();
  const published = [];
  const unsubscribe = library.subscribeComputerLibrary((next) => published.push(next));
  t.after(unsubscribe);
  published.length = 0;

  const epochBefore = getComputerArtEpoch();
  const genBefore = library.getComputerLibrary().artGeneration;
  const probedEntry = {
    ...entry, duration: 5400.5, duration_validated: true, probed: true, width: 1920, height: 1080,
    audio_tracks: [{ codec: 'aac' }], subtitle_tracks: [{ language: 'eng' }],
  };
  library.acceptPlayedEntry('clip-1', probedEntry);
  const after = library.getComputerLibrary();
  assert.equal(getComputerArtEpoch(), epochBefore, 'artwork caches are kept');
  assert.equal(after.artGeneration, genBefore, 'artGeneration is not bumped');
  assert.equal(after.items[0].duration, 5400.5, 'the new length still reaches the library');
  assert.equal(after.items[0].probed, true);
  assert.equal(published.length, 1);

  // The same entry again publishes nothing.
  library.acceptPlayedEntry('clip-1', { ...probedEntry });
  assert.equal(published.length, 1);

  // New cover data advances this clip's token without flushing other covers.
  const oldToken = computerArtToken(computerArtSource('clip-1'));
  library.acceptPlayedEntry('clip-1', { ...probedEntry, art_ver: 'verB' });
  assert.equal(getComputerArtEpoch(), epochBefore);
  assert.notEqual(computerArtToken(computerArtSource('clip-1')), oldToken);
  assert.equal(library.getComputerLibrary().artGeneration, genBefore + 1);
  for (const [field, value] of [['has_cover', false], ['error', 'bad'], ['folder_art', 'cover.jpg'], ['cover_stream', 1], ['art', { file: 'x.jpg' }]]) {
    const gen = library.getComputerLibrary().artGeneration;
    library.acceptPlayedEntry('clip-1', { ...library.getComputerLibrary().items[0], [field]: value });
    assert.equal(library.getComputerLibrary().artGeneration, gen + 1, field);
  }
});
