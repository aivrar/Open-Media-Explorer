import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearComputerQueue, computerQueueState, computerShuffleTitle, cycleComputerShuffle, describeComputerShuffleScope,
  isComputerShuffle, makeComputerItem, moveComputerQueue, onComputerShuffleChange, playComputerEntries,
  setComputerQueue, setComputerShuffle,
} from '../src/lib/computer-play.js';
import { computerLibrary } from '../src/lib/computer-library.js';
import { createPlayerComputer } from '../src/lib/player-computer.js';

test('COMPUTER_FILE_GONE forwards the saved folder and relative filename to the library', (t) => {
  const mark = t.mock.method(computerLibrary, 'markFileMissing', () => {});
  const { markMissingComputerFile } = createPlayerComputer({});
  const folder = 'a'.repeat(32);
  const item = makeComputerItem({ id: 'song', kind: 'audio', folder, rel: 'Album/Song.flac' });
  markMissingComputerFile(item, { code: 'COMPUTER_FILE_GONE' });
  assert.deepEqual(mark.mock.calls[0].arguments, ['song', { folder, rel: 'Album/Song.flac' }]);
});

const song = id => ({ kind: 'audio', title: id, id });
const cycle = () => cycleComputerShuffle({ random: () => 0 });

async function loadedQueue(t, kind, entries, items, shuffled = false) {
  const library = { items, folders: [{ id: 'offline', available: false }], missingFiles: new Set(['gone']) };
  t.mock.method(computerLibrary, 'getComputerLibrary', () => library);
  t.after(() => { clearComputerQueue(); setComputerShuffle(false); });
  setComputerShuffle(false);
  const played = [];
  await playComputerEntries(entries, 1, {
    scope: { kind, key: kind + ':test' }, shuffle: shuffled, random: () => 0,
    play(item, { computerQueue }) { played.push(item.id); setComputerQueue(computerQueue); },
  });
  return played;
}

for (const kind of ['folder', 'album', 'artist', 'playlist', 'favorites', 'search', 'genre']) {
  test('player shuffle keeps the active ' + kind + ' song through scope, All and Off', async t => {
    const entries = ['a', 'b', 'c'].map(song);
    const items = [...entries, song('more'), { ...song('broken'), error: 'unreadable' },
      { ...song('book'), ext: 'm4b' }, { ...song('clip'), duration: 1 }, { ...song('video'), kind: 'video' },
      { ...song('away'), folder: 'offline' }, song('gone')];
    const played = await loadedQueue(t, kind, entries, items);
    const queue = computerQueueState();
    const changes = [];
    t.after(onComputerShuffleChange(on => changes.push([on, describeComputerShuffleScope().kind])));
    assert.equal(cycle(), true);
    assert.equal(queue.entries[queue.index], entries[1]);
    assert.equal(queue.scope.kind, kind);
    assert.match(computerShuffleTitle(), /click to shuffle all/);
    assert.equal(cycle(), true);
    assert.deepEqual(describeComputerShuffleScope(), { kind: 'all', key: 'all', label: 'All songs', shortLabel: 'All' });
    assert.equal(queue.entries[queue.index], entries[1]);
    assert.deepEqual(queue.entries.map(entry => entry.id).sort(), ['a', 'b', 'c', 'more']);
    assert.equal(cycle(), false);
    assert.deepEqual(changes, [[true, kind], [true, 'all'], [false, kind]]);
    assert.equal(queue.scope.key, kind + ':test');
    assert.deepEqual(queue.entries, entries);
    assert.equal(queue.index, 1);
    assert.deepEqual(played, ['computer:b']);
    assert.equal(cycle(), true);
    assert.equal(queue.scope.kind, kind);
  });
}

test('already shuffled playlist restores the exact duplicate occurrence and continues after a song outside it', async t => {
  const entries = [{ ...song('a'), playlistKey: 'first' }, { ...song('a'), playlistKey: 'second' }, song('b')];
  const played = await loadedQueue(t, 'playlist', entries, ['a', 'b', 'c'].map(song), true);
  cycle();
  assert.equal(computerQueueState().scope.kind, 'all');
  cycle();
  assert.equal(computerQueueState().index, 1);
  cycle();
  cycle();
  await moveComputerQueue(1);
  assert.deepEqual(played, ['computer:a', 'computer:c']);
  cycle();
  const queue = computerQueueState();
  assert.equal(queue.scope.kind, 'playlist');
  assert.equal(queue.entries[queue.index].id, 'c');
  assert.deepEqual(queue.entries.slice(1), entries);
  assert.equal(played.length, 2);
  await moveComputerQueue(1);
  assert.equal(computerQueueState().index, 0);
  assert.deepEqual(computerQueueState().entries, entries);
});

test('Shuffle all started directly discovers a smaller album for the next cycle', async t => {
  const entries = ['a', 'b', 'c'].map(id => ({ ...song(id), album: id === 'c' ? 'Other' : 'Hits' }));
  await loadedQueue(t, 'all', entries, entries, true);
  assert.equal(cycle(), false);
  assert.match(computerShuffleTitle(), /shuffle Album: Hits/);
  assert.equal(cycle(), true);
  assert.equal(computerQueueState().scope.kind, 'album');
  assert.equal(computerQueueState().entries.length, 2);
  assert.equal(cycle(), true);
  assert.equal(computerQueueState().scope.kind, 'all');
  assert.equal(cycle(), false);
  assert.equal(computerQueueState().scope.kind, 'album');
});

test('a folder-only library supplies a scope after a direct Shuffle all', async t => {
  const entries = ['a', 'b', 'c'].map(id => ({ ...song(id), folder: 'library', rel: (id === 'c' ? 'Pop/' : 'Jazz/') + id }));
  await loadedQueue(t, 'all', entries, entries, true);
  assert.equal(isComputerShuffle(), true);
  assert.equal(cycle(), false);
  assert.equal(cycle(), true);
  assert.equal(computerQueueState().scope.label, 'Folder: Jazz');
  assert.equal(computerQueueState().entries.length, 2);
  assert.equal(cycle(), true);
  assert.equal(computerQueueState().scope.kind, 'all');
});

test('a scoped queue with no loaded library can always turn shuffle back off', async t => {
  const entries = [song('a'), song('b')];
  await loadedQueue(t, 'folder', entries, []);
  assert.equal(cycle(), true);
  assert.equal(cycle(), false);
  assert.deepEqual(computerQueueState().entries, entries);
});

test('an All queue toggles directly when there is no local scope', async t => {
  const entries = ['a', 'b'].map(song);
  await loadedQueue(t, 'all', entries, entries);
  cycle();
  assert.equal(computerQueueState().scope.kind, 'all');
  cycle();
  assert.equal(isComputerShuffle(), false);
  assert.deepEqual(computerQueueState().entries, entries);
});

test('opening a new folder forgets the previous origin even during Shuffle All', async t => {
  const entries = ['a', 'b'].map(song);
  const next = ['c', 'd'].map(song);
  await loadedQueue(t, 'folder', entries, [...entries, ...next], true);
  cycle();
  assert.equal(computerQueueState().scope.kind, 'all');
  await playComputerEntries(next, 1, {
    scope: { kind: 'folder', key: 'folder:new' },
    play(_item, { computerQueue }) { setComputerQueue(computerQueue); },
  });
  assert.equal(computerQueueState().scope.key, 'folder:new');
  assert.equal(computerQueueState().shuffleOrigin, undefined);
  cycle();
  cycle();
  assert.equal(computerQueueState().scope.key, 'folder:new');
  assert.deepEqual(computerQueueState().entries, next);
  assert.equal(computerQueueState().index, 1);
});

test('a pending next track keeps the shuffle transition made during its open', async t => {
  const entries = ['a', 'b', 'c'].map(song);
  await loadedQueue(t, 'folder', entries, entries);
  let pending;
  computerQueueState().play = (_item, { computerQueue }) => { pending = computerQueue; };
  await moveComputerQueue(1);
  cycle();
  cycle();
  setComputerQueue(pending);
  assert.equal(computerQueueState().scope.kind, 'all');
  assert.equal(computerQueueState().entries[computerQueueState().index], entries[2]);
  cycle();
  assert.deepEqual(computerQueueState().entries, entries);
  assert.equal(computerQueueState().index, 2);
});
