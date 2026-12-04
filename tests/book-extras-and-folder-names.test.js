import test from 'node:test';
import assert from 'node:assert/strict';
import { folderTree } from '../src/lib/computer-catalog.js';
import {
  COMPUTER_FOLDER_NAMES_KEY,
  cleanFolderDisplayName,
  getComputerFolderName,
  onComputerFolderNamesChange,
  removeComputerFolderNamesForRoot,
  resetComputerFolderNamesCache,
  setComputerFolderName,
} from '../src/lib/computer-folder-names.js';
import { PROFILE_STORAGE_KEYS } from '../src/lib/profile-storage.js';
import { closeBookReader, isBookReaderOpen, openBookReader } from '../src/modes/book-reader.js';
import { FakeElement } from './helpers/fake-dom.js';

function withLocalStorage(t) {
  const store = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  resetComputerFolderNamesCache();
  t.after(() => {
    globalThis.localStorage = prev;
    resetComputerFolderNamesCache();
  });
  return store;
}

test('Discussion #8: custom folder display names persist, disambiguate duplicate roots, and clean up', (t) => {
  const store = withLocalStorage(t);
  assert.ok(PROFILE_STORAGE_KEYS.includes(COMPUTER_FOLDER_NAMES_KEY));
  assert.equal(cleanFolderDisplayName('  Anime\t\u200B  Collection  '), 'Anime Collection');

  const events = [];
  const stop = onComputerFolderNamesChange((key) => events.push(key));
  t.after(stop);

  const rootA = JSON.stringify(['r1']);
  const rootB = JSON.stringify(['r2']);
  const sub = JSON.stringify(['r1', 'Shows']);
  setComputerFolderName(rootA, 'Anime Drive');
  setComputerFolderName(sub, 'Classic Shows');
  assert.equal(getComputerFolderName(rootA), 'Anime Drive');
  assert.equal(getComputerFolderName(sub), 'Classic Shows');
  assert.equal(events.length, 2);

  const saved = [
    { id: 'r1', path: 'D:\\Videos', available: true },
    { id: 'r2', path: 'E:\\Videos', available: true },
  ];
  const entries = [
    { id: 'v1', folder: 'r1', kind: 'video', rel: 'Shows/Ep1.mkv', title: 'Ep1' },
    { id: 'v2', folder: 'r2', kind: 'video', rel: 'Film.mkv', title: 'Film' },
  ];
  const tree = folderTree(saved, entries, { folderName: getComputerFolderName });
  assert.equal(tree.nodes.get(rootA).title, 'Anime Drive');
  assert.equal(tree.nodes.get(rootA).defaultTitle, 'Videos');
  assert.equal(tree.nodes.get(rootB).title, 'Videos');
  assert.equal(tree.nodes.get(sub).title, 'Classic Shows');

  removeComputerFolderNamesForRoot('r1');
  assert.equal(getComputerFolderName(rootA), '');
  assert.equal(getComputerFolderName(sub), '');
  assert.equal(store.has(COMPUTER_FOLDER_NAMES_KEY), false);
});

class ReaderNode extends FakeElement {
  style = {};
  scrollTop = 0;
  scrollLeft = 0;
  naturalWidth = 800;
  append(...nodes) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  focus() { this.ownerDocument.activeElement = this; }
}

test('Discussion #8: Companion Maps & Art reader steps through CBZ pages, cycles zoom, and closes cleanly', async (t) => {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new ReaderNode('', tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const prevCreate = URL.createObjectURL;
  const prevRevoke = URL.revokeObjectURL;
  const revoked = [];
  let urlSeq = 0;
  URL.createObjectURL = () => `blob:test-${++urlSeq}`;
  URL.revokeObjectURL = (u) => revoked.push(u);
  t.after(() => {
    closeBookReader();
    URL.createObjectURL = prevCreate;
    URL.revokeObjectURL = prevRevoke;
  });

  const fetched = [];
  let countSeen = -1;
  const reader = openBookReader({
    doc,
    bookKey: 'book:perdido',
    entryId: 'e1',
    bookTitle: 'Perdido Street Station',
    onCountChange: (n) => { countSeen = n; },
    api: {
      list: async () => ({
        items: [
          { token: 'a'.repeat(32), kind: 'archive', name: 'Bas-Lag Art', folder: 'Artwork & Maps', source: 'folder', page_count: 2 },
        ],
      }),
      fetchBlob: async (token, page) => {
        fetched.push([token, page]);
        return { size: 10 };
      },
      add: async () => ({ item: null }),
      remove: async () => ({ removed: true }),
    },
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(isBookReaderOpen(), true);
  assert.equal(countSeen, 1);
  assert.deepEqual(fetched, [['a'.repeat(32), 0]]);

  const findAll = (n) => [n, ...n.children.flatMap(findAll)];
  const nodes = () => findAll(reader.dialog);
  const pageInfo = nodes().find((n) => n.className === 'book-reader-page-info');
  assert.equal(pageInfo.textContent, '1 / 2');

  const nextBtn = nodes().find((n) => n.getAttribute('aria-label') === 'Next page');
  nextBtn.dispatchEvent(new Event('click'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(pageInfo.textContent, '2 / 2');
  assert.deepEqual(fetched, [['a'.repeat(32), 0], ['a'.repeat(32), 1]]);

  const zoomBtn = nodes().find((n) => n.textContent === 'Fit');
  zoomBtn.dispatchEvent(new Event('click'));
  assert.equal(zoomBtn.textContent, '100%');

  closeBookReader();
  assert.equal(isBookReaderOpen(), false);
  assert.equal(revoked.length, 2);
});
