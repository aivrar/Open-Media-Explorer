import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addBookBookmark, BOOK_BOOKMARKS_KEY, clearBookBookmarks, listBookBookmarks, moveComputerBookBookmarks,
  onBookBookmarksChange, reconcileBookBookmarks, removeBookBookmark, restoreBookBookmark,
} from '../src/lib/book-bookmarks.js';
import { applyComputerMoves } from '../src/lib/part-resume.js';

const BOOK = '["a book","the author"]';
const OTHER = '["other book","someone"]';

// A fresh in-memory localStorage for each test, with a clock that moves one
// second per bookmark so createdAt order is predictable.
function useStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: (key) => { values.delete(key); },
  } });
  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => (now += 1_000));
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  return values;
}

const positions = (key) => listBookBookmarks(key).map((mark) => mark.position);

test('addBookBookmark saves whole seconds, a clean label and a new id, and rejects bad input', (t) => {
  const values = useStorage(t);
  const mark = addBookBookmark(BOOK, { fileId: 'computer:a', position: 125.9, label: '  Chapter\n3\t ' });
  assert.equal(mark.fileId, 'computer:a');
  assert.equal(mark.position, 125);
  assert.equal(mark.label, 'Chapter 3');
  assert.match(mark.id, /^bm-/);
  assert.ok(mark.createdAt > 0);
  assert.deepEqual(listBookBookmarks(BOOK), [mark]);
  assert.ok(JSON.parse(values.get(BOOK_BOOKMARKS_KEY))[BOOK]);
  assert.equal(addBookBookmark(BOOK, { fileId: 'computer:a', position: 3_000, label: 'x'.repeat(200) }).label.length, 80);

  assert.equal(addBookBookmark('', { fileId: 'computer:a', position: 1 }), null);
  assert.equal(addBookBookmark(BOOK, { fileId: '', position: 1 }), null);
  assert.equal(addBookBookmark(BOOK, { fileId: 'computer:a', position: -1 }), null);
  assert.equal(addBookBookmark(BOOK, { fileId: 'computer:a', position: Number.NaN }), null);
  assert.equal(addBookBookmark(BOOK), null);
  assert.deepEqual(positions(BOOK), [125, 3_000]);
  assert.deepEqual(listBookBookmarks(OTHER), []);
  assert.deepEqual(listBookBookmarks(null), []);
});

test('a bookmark within 2 s of one in the same file replaces it instead of adding a copy', (t) => {
  useStorage(t);
  const first = addBookBookmark(BOOK, { fileId: 'computer:a', position: 100, label: 'Start' });
  const near = addBookBookmark(BOOK, { fileId: 'computer:a', position: 101.5 });
  assert.equal(near.id, first.id);
  assert.equal(near.position, 101);
  assert.equal(near.label, 'Start', 'an empty label keeps the old one');
  const relabelled = addBookBookmark(BOOK, { fileId: 'computer:a', position: 99, label: 'Opening' });
  assert.equal(relabelled.id, first.id);
  assert.equal(relabelled.label, 'Opening');
  assert.deepEqual(positions(BOOK), [99]);

  const otherFile = addBookBookmark(BOOK, { fileId: 'computer:b', position: 99 });
  assert.notEqual(otherFile.id, first.id, 'the same time in another part is its own bookmark');
  const later = addBookBookmark(BOOK, { fileId: 'computer:a', position: 102 });
  assert.notEqual(later.id, first.id, '3 s apart is a new bookmark');
  assert.equal(listBookBookmarks(BOOK).length, 3);
});

test('bookmarks list in position order, then by creation time', (t) => {
  useStorage(t);
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 300 });
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 50 });
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 1_200 });
  const sameTime = addBookBookmark(BOOK, { fileId: 'computer:b', position: 50 });
  assert.deepEqual(positions(BOOK), [50, 50, 300, 1_200]);
  assert.equal(listBookBookmarks(BOOK)[1].id, sameTime.id, 'the newer of two equal positions comes second');
  const copy = listBookBookmarks(BOOK);
  copy[0].position = 9;
  assert.equal(positions(BOOK)[0], 50, 'the list is a copy');
});

test('removeBookBookmark removes one bookmark and drops an emptied book from storage', (t) => {
  const values = useStorage(t);
  const a = addBookBookmark(BOOK, { fileId: 'computer:a', position: 10 });
  const b = addBookBookmark(BOOK, { fileId: 'computer:a', position: 20 });
  addBookBookmark(OTHER, { fileId: 'computer:z', position: 5 });
  assert.deepEqual(removeBookBookmark(BOOK, a.id), a);
  assert.deepEqual(listBookBookmarks(BOOK), [b]);
  assert.equal(removeBookBookmark(BOOK, a.id), null, 'a second remove finds nothing');
  assert.equal(removeBookBookmark(BOOK, 'missing'), null);
  assert.equal(removeBookBookmark('', b.id), null);
  assert.deepEqual(removeBookBookmark(BOOK, b.id), b);
  assert.equal(BOOK in JSON.parse(values.get(BOOK_BOOKMARKS_KEY)), false);
  assert.deepEqual(positions(OTHER), [5]);
  removeBookBookmark(OTHER, listBookBookmarks(OTHER)[0].id);
  assert.equal(values.has(BOOK_BOOKMARKS_KEY), false, 'the last bookmark removes the stored key');
});

test('restoreBookBookmark puts a removed bookmark back with its id, and never twice', (t) => {
  useStorage(t);
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 10 });
  const removed = addBookBookmark(BOOK, { fileId: 'computer:a', position: 500, label: 'Twist' });
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 900 });
  removeBookBookmark(BOOK, removed.id);
  assert.deepEqual(positions(BOOK), [10, 900]);
  assert.deepEqual(restoreBookBookmark(BOOK, removed), removed);
  assert.deepEqual(positions(BOOK), [10, 500, 900]);
  assert.equal(listBookBookmarks(BOOK)[1].id, removed.id);
  assert.equal(listBookBookmarks(BOOK)[1].label, 'Twist');
  restoreBookBookmark(BOOK, removed);
  assert.equal(listBookBookmarks(BOOK).length, 3, 'restoring twice keeps one copy');
  assert.equal(restoreBookBookmark(BOOK, { id: 'x', fileId: '', position: 1 }), null);
  assert.equal(restoreBookBookmark(BOOK, null), null);
  assert.equal(restoreBookBookmark('', removed), null);
});

test('a book keeps at most 30 bookmarks and drops the oldest one first', (t) => {
  useStorage(t);
  const first = addBookBookmark(BOOK, { fileId: 'computer:a', position: 3_000 });
  for (let index = 1; index < 30; index++) {
    addBookBookmark(BOOK, { fileId: 'computer:a', position: index * 10 });
  }
  assert.equal(listBookBookmarks(BOOK).length, 30);
  const newest = addBookBookmark(BOOK, { fileId: 'computer:a', position: 5_000 });
  const list = listBookBookmarks(BOOK);
  assert.equal(list.length, 30);
  assert.equal(list.some((mark) => mark.id === first.id), false, 'the oldest bookmark, not the lowest position, goes');
  assert.equal(list.at(-1).id, newest.id);
  assert.equal(list[0].position, 10);
});

test('change listeners hear the book key and stop after unsubscribing', (t) => {
  useStorage(t);
  const heard = [];
  const stop = onBookBookmarksChange((key) => heard.push(key));
  const mark = addBookBookmark(BOOK, { fileId: 'computer:a', position: 10 });
  removeBookBookmark(BOOK, mark.id);
  restoreBookBookmark(BOOK, mark);
  clearBookBookmarks();
  assert.deepEqual(heard, [BOOK, BOOK, BOOK, '']);
  stop();
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 20 });
  assert.equal(heard.length, 4);
  assert.equal(typeof onBookBookmarksChange(null), 'function');
});

test('moved files carry their bookmarks: single-file book keys and file ids follow the move', (t) => {
  useStorage(t);
  const single = JSON.stringify(['old-file']);
  addBookBookmark(single, { fileId: 'computer:old-file', position: 60, label: 'Single' });
  addBookBookmark(BOOK, { fileId: 'computer:part-1', position: 30 });
  addBookBookmark(BOOK, { fileId: 'computer:part-2', position: 90 });
  const moves = [['old-file', 'new-file'], ['part-2', 'part-2-moved']];
  moveComputerBookBookmarks(moves);
  assert.deepEqual(positions(single), [60], 'nothing changes until the move batch is applied');
  applyComputerMoves(moves, new Map([['new-file', { id: 'new-file' }], ['part-2-moved', { id: 'part-2-moved' }]]));

  assert.deepEqual(listBookBookmarks(single), []);
  const moved = listBookBookmarks(JSON.stringify(['new-file']));
  assert.equal(moved.length, 1);
  assert.equal(moved[0].fileId, 'computer:new-file');
  assert.equal(moved[0].label, 'Single');
  assert.deepEqual(listBookBookmarks(BOOK).map((mark) => mark.fileId), ['computer:part-1', 'computer:part-2-moved']);
});

test('converging moves merge bookmarks, retaining distinct positions up to the book limit', (t) => {
  useStorage(t);
  const [a, b, c] = ['a', 'b', 'c'].map(id => JSON.stringify([id]));
  for (let i = 0; i < 29; i++) addBookBookmark(a, { fileId: 'computer:a', position: i * 10 });
  addBookBookmark(b, { fileId: 'computer:b', position: 281, label: 'Near 280' });
  const duplicate = addBookBookmark(b, { fileId: 'computer:b', position: 400 });
  restoreBookBookmark(c, { ...duplicate, fileId: 'computer:c', position: 500 });
  addBookBookmark(c, { fileId: 'computer:c', position: 600 });
  const moves = [['a', 'b'], ['b', 'c']];
  moveComputerBookBookmarks(moves);
  applyComputerMoves(moves, new Map([['c', { id: 'c' }]]));
  const merged = listBookBookmarks(c);
  assert.deepEqual([listBookBookmarks(a), listBookBookmarks(b)], [[], []]);
  assert.equal(merged.length, 30);
  assert.ok(merged.every(mark => mark.fileId === 'computer:c'));
  assert.equal(merged.filter(mark => mark.id === duplicate.id).length, 1);
  assert.deepEqual(merged.filter(mark => mark.position >= 270 && mark.position < 400)
    .map(mark => mark.position), [270, 281]);
  assert.equal(merged.at(-1).position, 600);
  assert.equal(merged[0].position, 10);
});

test('replayed round trips preserve the live file and recover marks left under the missing file', (t) => {
  useStorage(t);
  const [a, b] = ['a', 'b'].map(id => JSON.stringify([id]));
  addBookBookmark(a, { fileId: 'computer:a', position: 10 });
  addBookBookmark(b, { fileId: 'computer:b', position: 20 });
  const moves = [['a', 'b'], ['b', 'a']];
  for (let i = 0; i < 2; i++) {
    moveComputerBookBookmarks(moves);
    applyComputerMoves(moves, new Map([['a', { id: 'a' }]]));
    assert.deepEqual(positions(a), [10, 20]);
    assert.ok(listBookBookmarks(a).every(mark => mark.fileId === 'computer:a'));
    assert.deepEqual(listBookBookmarks(b), []);
  }
});

test('catalog regrouping migrates individual marks and merges duplicates across keys', (t) => {
  useStorage(t);
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 10 });
  addBookBookmark(BOOK, { fileId: 'computer:b', position: 30 });
  addBookBookmark(BOOK, { fileId: 'computer:offline', position: 50 });
  addBookBookmark(OTHER, { fileId: 'computer:a', position: 11 });
  const books = [{ key: OTHER, entries: [{ id: 'a' }, { id: 'b' }] }];
  reconcileBookBookmarks(books);
  assert.deepEqual(positions(BOOK), [50]);
  assert.deepEqual(positions(OTHER), [11, 30]);
  reconcileBookBookmarks([{ key: BOOK, entries: [{ id: 'a' }] }]);
  assert.deepEqual(positions(BOOK), [11, 50]);
  assert.deepEqual(positions(OTHER), [30]);
});

test('restoring a full book preserves the restored mark and drops the oldest other mark', (t) => {
  useStorage(t);
  const mark = addBookBookmark(BOOK, { fileId: 'computer:a', position: 5000 });
  removeBookBookmark(BOOK, mark.id);
  const oldest = addBookBookmark(BOOK, { fileId: 'computer:a', position: 900 });
  for (let i = 0; i < 29; i++) addBookBookmark(BOOK, { fileId: 'computer:a', position: i * 10 });
  assert.deepEqual(restoreBookBookmark(BOOK, mark), mark);
  const list = listBookBookmarks(BOOK);
  assert.deepEqual(list.at(-1), mark);
  assert.equal(list.length, 30);
  assert.ok(list.every(other => other.id !== oldest.id));
  removeBookBookmark(BOOK, mark.id);
  t.mock.method(globalThis.localStorage, 'setItem', () => {});
  assert.equal(restoreBookBookmark(BOOK, mark), null);
});

test('moving files with no saved bookmarks writes nothing', (t) => {
  const values = useStorage(t);
  const moves = [['a', 'b']];
  moveComputerBookBookmarks(moves);
  applyComputerMoves(moves, new Map([['b', { id: 'b' }]]));
  assert.equal(values.has(BOOK_BOOKMARKS_KEY), false);
});

test('clearBookBookmarks forgets every book, and damaged storage reads as empty', (t) => {
  const values = useStorage(t);
  addBookBookmark(BOOK, { fileId: 'computer:a', position: 10 });
  addBookBookmark(OTHER, { fileId: 'computer:b', position: 20 });
  clearBookBookmarks();
  assert.equal(values.has(BOOK_BOOKMARKS_KEY), false);
  assert.deepEqual(listBookBookmarks(BOOK), []);
  assert.deepEqual(listBookBookmarks(OTHER), []);

  values.set(BOOK_BOOKMARKS_KEY, '{not json');
  assert.deepEqual(listBookBookmarks(BOOK), []);
  values.set(BOOK_BOOKMARKS_KEY, JSON.stringify({ [BOOK]: [
    { id: 'ok', fileId: 'computer:a', position: 12.7, label: 'Kept', createdAt: 1 },
    { id: 'ok', fileId: 'computer:a', position: 40 },
    { id: 'bad', fileId: 'computer:a', position: -4 },
    { fileId: 'computer:a', position: 3 },
  ] }));
  assert.deepEqual(listBookBookmarks(BOOK), [{ id: 'ok', fileId: 'computer:a', position: 12, label: 'Kept', createdAt: 1 }]);
});
