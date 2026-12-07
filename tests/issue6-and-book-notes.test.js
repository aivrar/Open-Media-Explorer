import test from 'node:test';
import assert from 'node:assert/strict';

import { BOOK_NOTES_KEY, clearBookNotes, moveComputerBookNotes, onBookNotesChange, readBookNote, saveBookNote } from '../src/lib/book-notes.js';
import { applyComputerMoves } from '../src/lib/part-resume.js';
import { closeBookNotes, openBookNotes } from '../src/modes/book-notes.js';
import { computerStops, mixedComputerFavoriteStop } from '../src/modes/tuner-media.js';
import { nowPlayingView } from '../src/modes/now-playing.js';
import { createNowPlayingOptions } from '../src/modes/now-playing-options.js';
import { FakeElement } from './helpers/fake-dom.js';

function makeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    get length() { return map.size; },
    key: (index) => [...map.keys()][index] ?? null,
    _map: map,
  };
}

test('book notes save, read, clear, notify, and follow moved files', (t) => {
  const prev = globalThis.localStorage;
  const storage = makeStorage();
  globalThis.localStorage = storage;
  t.after(() => { globalThis.localStorage = prev; });

  const key = JSON.stringify(['book-1']);
  const events = [];
  const off = onBookNotesChange((changed) => events.push(changed));
  t.after(off);

  assert.equal(readBookNote(key), '');
  const saved = saveBookNote(key, 'Aslan is not a tame lion.\nChapter 4.');
  assert.equal(saved.ok, true);
  assert.equal(readBookNote(key), 'Aslan is not a tame lion.\nChapter 4.');
  assert.ok(storage.getItem(BOOK_NOTES_KEY));
  assert.deepEqual(events, [key]);

  const moves = [['book-1', 'book-2']];
  moveComputerBookNotes(moves);
  applyComputerMoves(moves, new Map([['book-2', { id: 'book-2' }]]));
  assert.equal(readBookNote(key), '');
  assert.equal(readBookNote(JSON.stringify(['book-2'])), 'Aslan is not a tame lion.\nChapter 4.');

  const cleared = saveBookNote(JSON.stringify(['book-2']), '   \n ');
  assert.equal(cleared.ok, true);
  assert.equal(readBookNote(JSON.stringify(['book-2'])), '');
  assert.equal(storage.getItem(BOOK_NOTES_KEY), null);
  clearBookNotes();
});

test('tuner video stops respect Titles: File name in Videos and Favorites bands', () => {
  const items = [
    {
      id: 'vid-1',
      folder: 'f1',
      rel: 'Movies/Akira (1988).mkv',
      kind: 'video',
      title: 'AKIRA_BD_REMUX_TITLE',
      duration: 7440,
    },
  ];
  const metaStops = computerStops(items, 'videos', { titleSource: 'metadata' });
  const fileStops = computerStops(items, 'videos', { titleSource: 'filename' });
  assert.equal(metaStops.stations[0].title, 'AKIRA_BD_REMUX_TITLE');
  assert.equal(fileStops.stations[0].title, 'Akira (1988)');

  const favItem = { id: 'computer:vid-1', source: 'computer', type: 'video', title: 'AKIRA_BD_REMUX_TITLE' };
  const mixedFile = mixedComputerFavoriteStop(favItem, items, { titleSource: 'filename' });
  assert.equal(mixedFile.title, 'Akira (1988)');
});

test('nowPlayingView flags local computer videos for uncropped poster display', () => {
  const video = {
    id: 'computer:v1',
    source: 'computer',
    type: 'video',
    title: 'Akira (1988)',
    _extra: { computer: { id: 'v1', kind: 'Video' } },
  };
  const view = nowPlayingView({ item: video });
  assert.equal(view.videoPoster, true);
  assert.equal(view.bookCover, false);

  const radio = { id: 'radio:1', source: 'radio-browser', type: 'radio', title: 'Jazz FM' };
  assert.equal(nowPlayingView({ item: radio }).videoPoster, false);
});

test('Open the Visualizer in Now Playing options re-enables a hidden Visualizer tab first', () => {
  const elements = [];
  const makeNode = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const node = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      innerHTML: '',
      hidden: false,
      inert: false,
      checked: false,
      children: [],
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      appendChild: (c) => { node.children.push(c); return c; },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener: () => {},
      dispatch: (type, ev = {}) => { for (const fn of listeners.get(type) || []) fn(ev); },
      classList: {
        toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); },
        contains: (name) => classes.has(name),
      },
      contains: () => false,
      focus: () => {},
    };
    elements.push(node);
    return node;
  };
  let savedPatch = null;
  let opened = '';
  const opts = createNowPlayingOptions({
    doc: { createElement: makeNode, addEventListener: () => {}, removeEventListener: () => {} },
    getSettings: () => ({ visualizerNoticeSeen: false, tabsShown: { visualizer: false, tuner: true } }),
    saveSettings: (patch) => { savedPatch = patch; },
    openMode: (mode) => { opened = mode; },
  });
  opts.parts.openVisualizer.dispatch('click');
  assert.deepEqual(savedPatch, { tabsShown: { visualizer: true, tuner: true } });
  assert.equal(opened, 'visualizer');
  opts.destroy();
});

class NotesModalNode extends FakeElement {
  constructor(tag) {
    super('', tag);
    this.parentElement = null;
    this.focusCalls = 0;
    this.closeCalls = 0;
    this.open = false;
  }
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
  focus() { this.focusCalls += 1; }
  showModal() { this.open = true; }
  close() { this.open = false; this.closeCalls += 1; }
  getBoundingClientRect() { return { left: 10, top: 10, right: 200, bottom: 200 }; }
}

function makeNotesDoc() {
  const doc = new EventTarget();
  doc.createElement = (tag) => Object.assign(new NotesModalNode(tag), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  return doc;
}

test('Audiobook Notes Clear empties text, persists, stays open, focuses textarea, and Save still closes', (t) => {
  const prev = globalThis.localStorage;
  const storage = makeStorage();
  globalThis.localStorage = storage;
  t.after(() => { closeBookNotes(); globalThis.localStorage = prev; });

  const bookKey = JSON.stringify(['book-clear-test']);
  saveBookNote(bookKey, 'Remember chapter 7 quote');

  const doc = makeNotesDoc();
  const opener = doc.createElement('button');
  const savedCallbacks = [];
  const modal = openBookNotes({
    doc,
    bookKey,
    bookTitle: 'Test Book',
    opener,
    onSaved: (text) => savedCallbacks.push(text),
  });

  const { dialog } = modal;
  const form = dialog.children[1];
  const textarea = form.children[0];
  const footer = form.children[1];
  const status = footer.children[0];
  const actions = footer.children[1];
  const clearBtn = actions.children[0];

  assert.equal(dialog.parentElement, doc.body);
  assert.equal(dialog.open, true);
  assert.equal(textarea.value, 'Remember chapter 7 quote');
  assert.equal(clearBtn.hidden, false);
  assert.equal(textarea.focusCalls, 1);

  clearBtn.dispatchEvent(new Event('click'));

  assert.equal(textarea.value, '');
  assert.equal(readBookNote(bookKey), '');
  assert.deepEqual(savedCallbacks, ['']);
  assert.equal(status.textContent, 'Cleared.');
  assert.equal(clearBtn.hidden, true);
  assert.equal(dialog.parentElement, doc.body, 'Clear must keep modal attached');
  assert.equal(dialog.open, true, 'Clear must keep modal open');
  assert.equal(dialog.closeCalls, 0, 'Clear must not close dialog');
  assert.equal(opener.focusCalls, 0, 'Clear must not return focus to opener');
  assert.equal(textarea.focusCalls, 2, 'Clear must refocus textarea');

  textarea.value = 'Fresh note after clear';
  textarea.dispatchEvent(new Event('input'));
  assert.equal(clearBtn.hidden, false);
  assert.equal(status.textContent, '22 / 8000');

  const submitEvent = new Event('submit', { cancelable: true });
  form.dispatchEvent(submitEvent);
  assert.equal(submitEvent.defaultPrevented, true);
  assert.equal(readBookNote(bookKey), 'Fresh note after clear');
  assert.deepEqual(savedCallbacks, ['', 'Fresh note after clear']);
  assert.equal(dialog.parentElement, null, 'Save must close and detach modal');
  assert.equal(dialog.closeCalls, 1);
  assert.equal(opener.focusCalls, 1);
});

test('Audiobook Notes Clear shows error and stays open when storage fails', (t) => {
  const prev = globalThis.localStorage;
  const storage = makeStorage();
  globalThis.localStorage = storage;
  t.after(() => { closeBookNotes(); globalThis.localStorage = prev; });

  const bookKey = JSON.stringify(['book-clear-fail']);
  saveBookNote(bookKey, 'Existing note');
  storage.removeItem = () => { throw new Error('disk locked'); };

  const doc = makeNotesDoc();
  const savedCallbacks = [];
  const modal = openBookNotes({
    doc,
    bookKey,
    bookTitle: 'Test Book',
    onSaved: (text) => savedCallbacks.push(text),
  });

  const { dialog } = modal;
  const form = dialog.children[1];
  const textarea = form.children[0];
  const footer = form.children[1];
  const status = footer.children[0];
  const clearBtn = footer.children[1].children[0];

  clearBtn.dispatchEvent(new Event('click'));

  assert.equal(status.textContent, 'Could not clear notes.');
  assert.equal(textarea.value, 'Existing note');
  assert.deepEqual(savedCallbacks, []);
  assert.equal(dialog.parentElement, doc.body);
  assert.equal(dialog.closeCalls, 0);
});
