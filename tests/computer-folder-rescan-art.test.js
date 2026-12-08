import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computerArtSource, computerArtToken, computerItemArtKey, getComputerArtEpoch, loadArtworkImage,
  peekComputerArtUrl, purgeComputerArtworkCaches, purgeComputerArtworkFor,
} from '../src/lib/artwork.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { createComputerLibrary } from '../src/lib/computer-library.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { FakeElement } from './helpers/fake-dom.js';

// Issue #6 bug 3: rescanning one folder must not reload the thumbnails of
// every other folder in the main panel.

const session = () => Response.json({ ok: true, data: { token: 'folder-rescan-token' } });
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

function stubArtFetch(t, respond = () => null) {
  const origFetch = globalThis.fetch;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  const fetched = [];
  let created = 0;
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/session') return session();
    fetched.push(url);
    return await respond(url) ?? new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: `"e${fetched.length}"` },
    });
  };
  URL.createObjectURL = () => `blob:rescan-${++created}`;
  URL.revokeObjectURL = () => {};
  t.after(() => {
    purgeComputerArtworkCaches();
    globalThis.fetch = origFetch;
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    resetControlSession();
  });
  return fetched;
}

const track = (id, folder, rel, fields = {}) => ({
  id, folder, rel, kind: 'audio', title: id, album: rel.split('/')[0], has_cover: true, art_ver: 'v1', ...fields,
});
const folderKey = (...path) => JSON.stringify(path);
const folderSource = (id, depth = 1) => computerArtSource(id, { folderDepth: depth });

async function warm(entries, folders) {
  for (const id of entries) await loadArtworkImage(imageTarget(), computerArtSource(id), { requireConnected: false });
  for (const [id, key] of folders) {
    await loadArtworkImage(imageTarget(), folderSource(id), { requireConnected: false, folderArtKey: key });
  }
}

const cachedEntry = (id) => peekComputerArtUrl(computerArtSource(id));
const cachedFolder = (id, key) => peekComputerArtUrl(folderSource(id), { folderArtKey: key });

test('Issue #6: a single-folder rescan forgets only that folder\'s pictures; Rescan all and a purge forget all', async (t) => {
  purgeComputerArtworkCaches();
  resetControlSession();
  stubArtFetch(t);
  let revision = 1;
  let items = [
    track('a1', 'f1', 'A/1.mp3'),
    track('a2', 'f1', 'C/2.mp3'),
    track('b1', 'f2', 'B/1.mp3'),
  ];
  const scans = [];
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision }),
    loadComputerLibrary: async () => ({
      generation: 'g1', revision, items,
      folders: [{ id: 'f1', path: 'C:\\Music', available: true }, { id: 'f2', path: 'D:\\Music', available: true }],
    }),
    startComputerScan: async (opts = {}) => {
      scans.push({ manual: opts.manual, folderId: opts.folderId, subdir: opts.subdir, folderIds: opts.folderIds });
      return { scanning: false, revision };
    },
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();
  const published = [];
  t.after(library.subscribeComputerLibrary((next) => published.push(next)));

  const keyA = folderKey('f1', 'A');
  const keyC = folderKey('f1', 'C');
  const keyB = folderKey('f2', 'B');
  const warmAll = () => warm(['a1', 'a2', 'b1'], [['a1', keyA], ['a2', keyC], ['b1', keyB]]);
  await warmAll();
  for (const id of ['a1', 'a2', 'b1']) assert.ok(cachedEntry(id), `${id} cached`);
  const epoch = getComputerArtEpoch();
  const untouchedTokens = {
    a2: computerArtToken(computerArtSource('a2')),
    b1: computerArtToken(computerArtSource('b1')),
    keyC: computerArtToken(folderSource('a2'), { folderArtKey: keyC }),
    keyB: computerArtToken(folderSource('b1'), { folderArtKey: keyB }),
  };
  const a1Token = computerArtToken(computerArtSource('a1'));
  const keyAToken = computerArtToken(folderSource('a1'), { folderArtKey: keyA });
  const a1Item = makeComputerItem(library.getComputerLibrary().items[0]);
  const b1Item = makeComputerItem(library.getComputerLibrary().items[2]);
  const a1Key = computerItemArtKey(a1Item, computerArtSource('a1'));
  const b1Key = computerItemArtKey(b1Item, computerArtSource('b1'));
  const before = library.getComputerLibrary();

  // Rescan of folder f1/A with nothing changed on disk.
  await library.rescanFolder('f1', 'A');
  assert.deepEqual(scans.at(-1), { manual: true, folderId: 'f1', subdir: 'A', folderIds: undefined });
  let after = library.getComputerLibrary();
  assert.equal(getComputerArtEpoch(), epoch, 'a folder rescan does not purge every picture');
  assert.equal(after.items, before.items, 'unchanged files keep their entries');
  assert.equal(after.artGeneration, before.artGeneration + 1, 'Now Playing and the player still look again');
  assert.notEqual(after.artChange, before.artChange, 'the change names the pictures it forgot');
  assert.deepEqual([...after.artChange.ids], ['a1']);
  assert.deepEqual(after.artChange.subtrees, [['f1', 'A']]);
  // The rescanned folder's pictures are forgotten and reload.
  assert.equal(cachedEntry('a1'), '');
  assert.equal(cachedFolder('a1', keyA), '');
  assert.notEqual(computerArtToken(computerArtSource('a1')), a1Token);
  assert.notEqual(computerArtToken(folderSource('a1'), { folderArtKey: keyA }), keyAToken);
  assert.notEqual(computerItemArtKey(a1Item, computerArtSource('a1')), a1Key, 'a playing file in the folder reloads');
  // Every other folder keeps its cached picture and its token.
  assert.ok(cachedEntry('a2'), 'a sibling folder in the same saved folder keeps its picture');
  assert.ok(cachedEntry('b1'), 'another saved folder keeps its picture');
  assert.ok(cachedFolder('a2', keyC));
  assert.ok(cachedFolder('b1', keyB));
  assert.deepEqual({
    a2: computerArtToken(computerArtSource('a2')),
    b1: computerArtToken(computerArtSource('b1')),
    keyC: computerArtToken(folderSource('a2'), { folderArtKey: keyC }),
    keyB: computerArtToken(folderSource('b1'), { folderArtKey: keyB }),
  }, untouchedTokens);
  assert.equal(computerItemArtKey(b1Item, computerArtSource('b1')), b1Key, 'a playing file elsewhere keeps its picture');

  // The parent saved-folder card (its picture can come from inside A) refreshes too.
  await warmAll();
  await warm([], [['a1', folderKey('f1')], ['b1', folderKey('f2')]]);
  assert.ok(cachedFolder('a1', folderKey('f1')));
  await library.rescanFolder('f1', 'A');
  assert.equal(cachedFolder('a1', folderKey('f1')), '', 'ancestor folder picture is forgotten');
  assert.ok(cachedFolder('b1', folderKey('f2')), 'another saved folder card keeps its picture');
  assert.ok(cachedFolder('a2', keyC), 'a sibling folder card keeps its picture');

  // A rescan of the whole saved folder f1 forgets both of its folders, not f2.
  await warmAll();
  await library.rescanFolder('f1');
  after = library.getComputerLibrary();
  assert.deepEqual([...after.artChange.ids].sort(), ['a1', 'a2']);
  assert.equal(cachedEntry('a1'), '');
  assert.equal(cachedEntry('a2'), '');
  assert.equal(cachedFolder('a2', keyC), '');
  assert.ok(cachedEntry('b1'));
  assert.ok(cachedFolder('b1', keyB));
  assert.equal(getComputerArtEpoch(), epoch);

  // Several folders at once (rescanFolders) is still scoped.
  await warmAll();
  await library.rescanFolders(['f2', 'f1']);
  assert.deepEqual(scans.at(-1).folderIds, ['f2', 'f1']);
  assert.deepEqual([...library.getComputerLibrary().artChange.ids].sort(), ['a1', 'a2', 'b1']);
  assert.equal(getComputerArtEpoch(), epoch);

  // A live change (not a manual rescan) forgets only the file whose cover changed.
  await warmAll();
  revision += 1;
  items = items.with(2, { ...items[2], art_ver: 'v2' });
  const gen = library.getComputerLibrary().artGeneration;
  await library.retry();
  after = library.getComputerLibrary();
  assert.equal(after.artGeneration, gen + 1);
  assert.deepEqual([...after.artChange.ids], ['b1']);
  assert.equal(cachedEntry('b1'), '');
  assert.equal(cachedFolder('b1', keyB), '');
  assert.ok(cachedEntry('a1'));
  assert.ok(cachedFolder('a1', keyA));
  assert.equal(getComputerArtEpoch(), epoch);

  // A live change with no picture change forgets nothing.
  await warmAll();
  revision += 1;
  items = items.with(0, { ...items[0], duration: 321 });
  const quiet = library.getComputerLibrary();
  await library.retry();
  after = library.getComputerLibrary();
  assert.notEqual(after.items, quiet.items);
  assert.equal(after.artGeneration, quiet.artGeneration);
  assert.equal(after.artChange, quiet.artChange);
  for (const id of ['a1', 'a2', 'b1']) assert.ok(cachedEntry(id), `${id} kept`);

  // Rescan all still forgets every picture and bumps artGeneration without a scoped change.
  published.length = 0;
  const allBefore = library.getComputerLibrary();
  await library.rescan();
  assert.deepEqual(scans.at(-1), { manual: true, folderId: undefined, subdir: undefined, folderIds: undefined });
  after = library.getComputerLibrary();
  assert.notEqual(getComputerArtEpoch(), epoch);
  assert.equal(after.artGeneration, allBefore.artGeneration + 1);
  assert.equal(after.artChange, allBefore.artChange, 'Rescan all is a full refresh, not a scoped one');
  for (const id of ['a1', 'a2', 'b1']) assert.equal(cachedEntry(id), '');

  // A folder rescan queued behind Rescan all is refreshed as Rescan all.
  await warmAll();
  const mixedEpoch = getComputerArtEpoch();
  void library.rescan();
  await library.rescanFolder('f2');
  await settle();
  assert.notEqual(getComputerArtEpoch(), mixedEpoch);

  // notifyArtPurged still forgets everything.
  await warmAll();
  const purgeEpoch = getComputerArtEpoch();
  const purgeBefore = library.getComputerLibrary();
  library.notifyArtPurged();
  assert.notEqual(getComputerArtEpoch(), purgeEpoch);
  assert.equal(library.getComputerLibrary().artGeneration, purgeBefore.artGeneration + 1);
  assert.equal(library.getComputerLibrary().artChange, purgeBefore.artChange);
  assert.equal(cachedEntry('b1'), '');
});

test('Issue #6: a folder rescan picks up a new file and a removed file in that folder only', async (t) => {
  purgeComputerArtworkCaches();
  resetControlSession();
  stubArtFetch(t);
  const revision = 1;
  let items = [track('a1', 'f1', 'A/1.mp3'), track('b1', 'f1', 'B/1.mp3')];
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision }),
    loadComputerLibrary: async () => ({ generation: 'g1', revision, items, folders: [{ id: 'f1', path: 'C:\\M', available: true }] }),
    startComputerScan: async () => ({ scanning: false, revision }),
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();
  await warm(['a1', 'b1'], [['a1', folderKey('f1', 'A')], ['b1', folderKey('f1', 'B')]]);

  items = [...items, track('a3', 'f1', 'A/3.mp3')];
  await library.rescanFolder('f1', 'A');
  let after = library.getComputerLibrary();
  assert.equal(after.items.length, 3);
  assert.deepEqual([...after.artChange.ids].sort(), ['a1', 'a3']);
  assert.equal(cachedFolder('a1', folderKey('f1', 'A')), '');
  assert.ok(cachedFolder('b1', folderKey('f1', 'B')), 'folder B keeps its picture');
  assert.ok(cachedEntry('b1'));

  await warm(['a1'], [['a1', folderKey('f1', 'A')]]);
  items = items.filter(({ id }) => id !== 'a3');
  await library.rescanFolder('f1', 'A');
  after = library.getComputerLibrary();
  assert.deepEqual([...after.artChange.ids].sort(), ['a1', 'a3']);
  assert.ok(cachedEntry('b1'));
  assert.ok(cachedFolder('b1', folderKey('f1', 'B')));
});

test('Issue #6: a late cover answer does not refill a picture a folder rescan just forgot', async (t) => {
  purgeComputerArtworkCaches();
  resetControlSession();
  const late = Promise.withResolvers();
  let first = true;
  const fetched = stubArtFetch(t, (url) => {
    if (!first || !url.includes('late-1')) return null;
    first = false;
    return late.promise;
  });
  const pending = loadArtworkImage(imageTarget(), computerArtSource('late-1'), { requireConnected: false });
  await settle();
  assert.equal(fetched.length, 1);
  assert.equal(purgeComputerArtworkFor({ ids: ['late-1'] }), true);
  late.resolve(new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } }));
  await pending;
  assert.equal(cachedEntry('late-1'), '', 'the stale answer is not cached');
  await loadArtworkImage(imageTarget(), computerArtSource('late-1'), { requireConnected: false });
  assert.equal(fetched.length, 2, 'the next load asks again');
  assert.ok(cachedEntry('late-1'));
  // Nothing named forgets nothing.
  assert.equal(purgeComputerArtworkFor({}), false);
  assert.ok(cachedEntry('late-1'));
});

test('Issue #6 hardening: prefix boundaries, backslash/slash normalization, folderId case, empty paths, and non-string tokens', async (t) => {
  purgeComputerArtworkCaches();
  resetControlSession();
  stubArtFetch(t);
  const revision = 1;
  const items = [
    track('a1', 'f1', 'A/1.mp3'),
    track('ab1', 'f1', 'AB/1.mp3'),
    track('sub1', 'f1', 'A/Sub/1.mp3'),
    track('sub2', 'f1', 'A/Sub2/1.mp3'),
    track('otherCase', 'F1', 'A/1.mp3'),
  ];
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision }),
    loadComputerLibrary: async () => ({
      generation: 'g1', revision, items,
      folders: [{ id: 'f1', path: 'C:\\Music', available: true }, { id: 'F1', path: 'D:\\Music', available: true }],
    }),
    startComputerScan: async () => ({ scanning: false, revision }),
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();

  const warmAll = () => warm(
    ['a1', 'ab1', 'sub1', 'sub2', 'otherCase'],
    [
      ['a1', folderKey('f1', 'A')],
      ['ab1', folderKey('f1', 'AB')],
      ['sub1', folderKey('f1', 'A', 'Sub')],
      ['sub2', folderKey('f1', 'A', 'Sub2')],
      ['otherCase', folderKey('F1', 'A')],
    ],
  );
  await warmAll();

  // Rescanning f1/A must NOT match f1/AB or F1/A (case-sensitive folderId).
  await library.rescanFolder('f1', 'A');
  assert.equal(cachedEntry('a1'), '');
  assert.equal(cachedEntry('sub1'), '');
  assert.equal(cachedFolder('a1', folderKey('f1', 'A')), '');
  assert.equal(cachedFolder('sub1', folderKey('f1', 'A', 'Sub')), '');
  assert.ok(cachedEntry('ab1'), 'f1/AB entry must not be purged by f1/A');
  assert.ok(cachedFolder('ab1', folderKey('f1', 'AB')), 'f1/AB folder must not be purged by f1/A');
  assert.ok(cachedEntry('otherCase'), 'distinct folderId F1 must not be purged by f1');
  assert.ok(cachedFolder('otherCase', folderKey('F1', 'A')), 'distinct folderId F1 folder art stays cached');

  // Windows backslash and trailing slash normalization: A\Sub/ matches A/Sub, not A/Sub2.
  await warmAll();
  await library.rescanFolder('f1', 'A\\Sub/');
  assert.equal(cachedEntry('sub1'), '');
  assert.equal(cachedFolder('sub1', folderKey('f1', 'A', 'Sub')), '');
  assert.ok(cachedEntry('sub2'), 'A/Sub2 entry must not be purged by A\\Sub/');
  assert.ok(cachedFolder('sub2', folderKey('f1', 'A', 'Sub2')), 'A/Sub2 folder must not be purged by A\\Sub/');
  assert.ok(cachedEntry('ab1'));

  // Empty path arrays and non-string sources are ignored safely.
  assert.equal(purgeComputerArtworkFor({ subtrees: [[]], dirs: [[]] }), false);
  assert.ok(cachedEntry('ab1'));
  assert.equal(computerArtToken(null), '');
  assert.equal(computerArtToken(123), '');
  assert.equal(computerItemArtKey(null, null), '');
  assert.equal(computerItemArtKey({}, '/api/v1/assets/abcdef0123456789'), `/api/v1/assets/abcdef0123456789||${getComputerArtEpoch()}`);
});

test('Issue #6 hardening: overlapping fast rescans do not drop the second scan follow-up, and 64-purge rollover signals full refresh', async (t) => {
  purgeComputerArtworkCaches();
  resetControlSession();
  stubArtFetch(t);
  let revision = 1;
  const items = [track('a1', 'f1', 'A/1.mp3'), track('b1', 'f2', 'B/1.mp3'), track('c1', 'f3', 'C/1.mp3')];
  let holdLibrary = null;
  let libraryFetches = 0;
  const library = createComputerLibrary({
    computerStatus: async () => ({ scanning: false, revision }),
    loadComputerLibrary: async () => {
      libraryFetches += 1;
      if (holdLibrary) {
        const wait = holdLibrary;
        holdLibrary = null;
        await wait.promise;
      }
      return {
        generation: 'g1', revision, items,
        folders: [
          { id: 'f1', path: 'C:\\A', available: true },
          { id: 'f2', path: 'C:\\B', available: true },
          { id: 'f3', path: 'C:\\C', available: true },
        ],
      };
    },
    startComputerScan: async () => ({ scanning: false, revision }),
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();
  await warm(['a1', 'b1', 'c1'], [['a1', folderKey('f1', 'A')], ['b1', folderKey('f2', 'B')], ['c1', folderKey('f3', 'C')]]);

  // Hold the first manual rescan's library fetch while a second fast rescan lands.
  const firstFetch = Promise.withResolvers();
  holdLibrary = firstFetch;
  const first = library.rescanFolder('f1', 'A');
  await settle();
  revision = 2;
  const second = library.rescanFolder('f2', 'B');
  await settle();
  const fetchesBeforeRelease = libraryFetches;
  firstFetch.resolve();
  await Promise.all([first, second]);
  await settle();
  await settle();

  assert.ok(libraryFetches > fetchesBeforeRelease, 'second scan triggers a follow-up library fetch');
  assert.equal(library.getComputerLibrary().revision, 2, 'library catches up to the second scan revision');
  assert.equal(cachedEntry('a1'), '', 'first rescanned folder is purged');
  assert.equal(cachedEntry('b1'), '', 'second rescanned folder is purged');
  assert.ok(cachedEntry('c1'), 'untouched third folder stays cached');

  // 64-purge rollover falls back to full cache purge and leaves artChange unchanged so views do a full refresh.
  purgeComputerArtworkCaches();
  const epochBeforeRollover = getComputerArtEpoch();
  for (let i = 0; i < 64; i++) {
    assert.equal(purgeComputerArtworkFor({ ids: ['a1'], subtrees: [['f1', 'A']] }), true);
  }
  assert.equal(getComputerArtEpoch(), epochBeforeRollover, '64 scoped purges stay scoped');
  const changeBefore = library.getComputerLibrary().artChange;
  const genBefore = library.getComputerLibrary().artGeneration;
  await library.rescanFolder('f1', 'A');
  const after = library.getComputerLibrary();
  assert.notEqual(getComputerArtEpoch(), epochBeforeRollover, '65th scoped purge rolls over to a full cache wipe');
  assert.equal(after.artGeneration, genBefore + 1);
  assert.equal(after.artChange, changeBefore, 'rollover signals a full refresh (artChange unchanged)');
});
