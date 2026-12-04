import test from 'node:test';
import assert from 'node:assert/strict';

import { BOOK_NOTES_KEY, clearBookNotes, moveComputerBookNotes, onBookNotesChange, readBookNote, saveBookNote } from '../src/lib/book-notes.js';
import { applyComputerMoves } from '../src/lib/part-resume.js';
import { computerStops, mixedComputerFavoriteStop } from '../src/modes/tuner-media.js';
import { nowPlayingView } from '../src/modes/now-playing.js';
import { createNowPlayingOptions } from '../src/modes/now-playing-options.js';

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
