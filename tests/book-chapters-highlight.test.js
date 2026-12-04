import test from 'node:test';
import assert from 'node:assert/strict';
import { createChapterTracker } from '../src/modes/computer-chapters.js';
import { mountComputerTable } from '../src/modes/computer-table.js';
import { FakeElement } from './helpers/fake-dom.js';

const CHAPTERS = [{ start: 0, title: 'One' }, { start: 60, title: 'Two' }, { start: 120, title: 'Three' }];
const BOOK = 'computer:book1';

function fakeDoc() {
  const listeners = new Set();
  return {
    hidden: false,
    listeners,
    addEventListener(name, fn) { if (name === 'visibilitychange') listeners.add(fn); },
    removeEventListener(name, fn) { if (name === 'visibilitychange') listeners.delete(fn); },
    setHidden(value) { this.hidden = value; for (const fn of [...listeners]) fn(); },
  };
}

function tracker(t, options = {}) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const state = { live: null };
  const changes = [];
  const doc = fakeDoc();
  const created = createChapterTracker({
    chapters: CHAPTERS, fileId: BOOK, playbackPosition: () => state.live, doc,
    onChange: (index) => changes.push(index), ...options,
  });
  t.after(() => created.destroy());
  return { tracker: created, state, changes, doc, tick: (ms = 750) => t.mock.timers.tick(ms) };
}

test('pin shows the clicked chapter at once and holds until playback reaches it', (t) => {
  const { tracker: chapters, state, changes, tick } = tracker(t);
  assert.equal(chapters.index, -1);
  state.live = { itemId: 'computer:other', position: 10 };
  chapters.pin(2);
  assert.equal(chapters.index, 2);
  assert.deepEqual(changes, [2]);
  tick();
  assert.equal(chapters.index, 2, 'the file that was playing when clicked does not clear the pin');
  state.live = { itemId: BOOK, position: 5 };
  tick();
  assert.equal(chapters.index, 2, 'old position before the seek lands keeps the pin');
  state.live = { itemId: BOOK, position: 121 };
  tick();
  assert.equal(chapters.index, 2);
  state.live = { itemId: BOOK, position: 30 };
  tick();
  assert.equal(chapters.index, 0, 'after confirmation the live position rules again');
  assert.deepEqual(changes, [2, 0]);
});

test('an unconfirmed pin expires', (t) => {
  const { tracker: chapters, tick } = tracker(t);
  chapters.pin(1);
  tick(4500);
  assert.equal(chapters.index, 1);
  tick(1500);
  assert.equal(chapters.index, -1);
});

test('an unconfirmed pin clears after returning to the previous file or starting another chapter', (t) => {
  const { tracker: chapters, state } = tracker(t);
  const previous = { itemId: 'computer:other', position: 0 };
  state.live = previous;
  chapters.pin(2);
  state.live = { itemId: BOOK, position: 1 };
  chapters.refresh();
  state.live = previous;
  chapters.refresh();
  assert.equal(chapters.index, -1);
  state.live = { itemId: BOOK, position: 60 };
  chapters.pin(2);
  chapters.clearPin();
  assert.equal(chapters.index, 1);
});

test('the highlight advances across chapter boundaries and follows seeks backwards', (t) => {
  const { tracker: chapters, state, changes, tick } = tracker(t);
  state.live = { itemId: BOOK, position: 59 };
  chapters.refresh();
  assert.equal(chapters.index, 0);
  state.live.position = 60;
  tick();
  assert.equal(chapters.index, 1);
  state.live.position = 61;
  tick();
  state.live.position = 200;
  tick();
  assert.equal(chapters.index, 2);
  state.live.position = 3;
  tick();
  assert.equal(chapters.index, 0);
  assert.deepEqual(changes, [0, 1, 2, 0], 'onChange fires only when the index changes');
});

test('the highlight clears when another file plays or playback stops, and the poll stops', (t) => {
  const { tracker: chapters, state, changes, tick } = tracker(t);
  state.live = { itemId: BOOK, position: 70 };
  chapters.refresh();
  state.live = { itemId: 'computer:other', position: 70 };
  tick();
  assert.equal(chapters.index, -1);
  state.live = { itemId: BOOK, position: 130 };
  tick();
  assert.equal(chapters.index, -1, 'no poll runs while another file is current');
  chapters.refresh();
  assert.equal(chapters.index, 2);
  state.live = null;
  tick();
  assert.equal(chapters.index, -1);
  assert.deepEqual(changes, [1, -1, 2, -1]);
});

test('the poll pauses while the page is hidden and resumes when shown', (t) => {
  const { tracker: chapters, state, doc, tick } = tracker(t);
  state.live = { itemId: BOOK, position: 0 };
  chapters.refresh();
  doc.setHidden(true);
  state.live.position = 90;
  tick(3000);
  assert.equal(chapters.index, 0);
  doc.setHidden(false);
  assert.equal(chapters.index, 1);
  state.live.position = 150;
  tick();
  assert.equal(chapters.index, 2);
});

test('destroy clears the timer and the visibility listener', (t) => {
  const { tracker: chapters, state, doc, changes, tick } = tracker(t);
  state.live = { itemId: BOOK, position: 0 };
  chapters.refresh();
  assert.equal(doc.listeners.size, 1);
  chapters.destroy();
  assert.equal(doc.listeners.size, 0);
  state.live.position = 90;
  chapters.refresh();
  chapters.pin(2);
  tick(3000);
  assert.deepEqual(changes, [0]);
});

class Node extends FakeElement {
  style = {};
  clientWidth = 800;
  clientHeight = 400;
  scrollTop = 0;

  get nextElementSibling() {
    const siblings = this.parentElement?.children;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }

  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  insertBefore(node, next) {
    node.remove();
    node.parentElement = this;
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
}

test('table rows with isCurrent highlight only the active chapter and update on markPlaying', () => {
  const doc = { activeElement: null, createElement: (tag) => Object.assign(new Node('', tag), { ownerDocument: doc }) };
  const host = doc.createElement('main');
  let active = 1;
  const file = { id: 'book1', title: 'Book', kind: 'audio' };
  const rows = CHAPTERS.map(({ title, start }, index) => ({
    entry: { ...file, title, number: index + 1, start }, key: start, isCurrent: () => active === index, action() {},
  }));
  const table = mountComputerTable(host, {
    columns: [{ name: 'Title', key: (entry) => entry.title, wrap: true }],
    label: 'Chapters', layout: 'chapters', structured: true,
    currentId: () => 'computer:book1', technical: () => false,
  });
  table.update(rows);
  const body = table.viewport.children[0].children.find((node) => node.tagName === 'TBODY');
  const chapterRows = () => body.children.filter((row) => row.getAttribute('aria-hidden') !== 'true');
  const marked = () => chapterRows().map((row) => row.getAttribute('aria-current') === 'true'
    && row.classList.contains('is-playing'));
  assert.equal(chapterRows().length, 3);
  assert.deepEqual(marked(), [false, true, false], 'currentId of the whole file does not mark every chapter');
  active = 2;
  table.markPlaying();
  assert.deepEqual(marked(), [false, false, true]);
  active = -1;
  table.markPlaying();
  assert.deepEqual(marked(), [false, false, false]);
  table.destroy();
});

test('scrolling rebinds recycled chapter rows to the latest highlight', () => {
  const doc = { activeElement: null, createElement: (tag) => Object.assign(new Node('', tag), { ownerDocument: doc }) };
  const host = doc.createElement('main');
  let active = 0;
  const rows = Array.from({ length: 100 }, (_, index) => ({
    entry: { id: 'book1', title: `Chapter ${index + 1}`, kind: 'audio' },
    key: index, isCurrent: () => active === index, action() {},
  }));
  const table = mountComputerTable(host, {
    columns: [{ name: 'Title', key: (entry) => entry.title }], label: 'Chapters', layout: 'chapters',
    currentId: () => BOOK, technical: () => false, structured: true,
  });
  table.update(rows);
  const body = table.viewport.children[0].children.find((node) => node.tagName === 'TBODY');
  const mounted = () => body.children.filter((row) => row.getAttribute('aria-hidden') !== 'true');
  const marked = () => mounted().filter((row) => row.getAttribute('aria-current') === 'true')
    .map((row) => Number(row.dataset.index));
  assert.deepEqual(marked(), [0]);
  const oldNodes = mounted();
  table.viewport.scrollTop = 1800;
  table.viewport.dispatchEvent(new Event('scroll'));
  assert.ok(mounted().some((row) => oldNodes.includes(row)), 'the window recycled file rows');
  assert.deepEqual(marked(), []);
  active = 53;
  table.markPlaying();
  assert.deepEqual(marked(), [53]);
  table.viewport.scrollTop = 0;
  table.viewport.dispatchEvent(new Event('scroll'));
  assert.deepEqual(marked(), []);
  table.destroy();
});
