import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { computerSortName, sortBy } from '../src/lib/computer-catalog.js';
import { renderComputer } from '../src/modes/computer.js';
import { mountComputerCards } from '../src/modes/computer-albums.js';
import {
  ALPHA_INDEX_WIDTH, ALPHA_LETTERS, ALPHA_MIN_ITEMS, alphaBucket, alphaIndex, mountAlphaScrubber, nearestAlphaLetter,
} from '../src/modes/computer-alpha-scrubber.js';
import { computerRailGeometry, computerRailMinimum, DEFAULT_GUTTER, MUSIC_TILE_STRIDE, TILE_GAP } from '../src/modes/computer-music-panel.js';
import { mountComputerTable, SONG_COLUMNS } from '../src/modes/computer-table.js';
import { FakeElement } from './helpers/fake-dom.js';

const saved = [{ id: 'music', path: 'D:\\Music', available: true }];
const idle = { scanning: false, phase: 'idle', ffprobe: true, revision: 1 };
const chars = (...codes) => String.fromCharCode(...codes);
const E_ACUTE = chars(0xc9);
const e_acute = chars(0xe9);
const O_STROKE = chars(0xd8);
const L_STROKE = chars(0x141);
const N_TILDE = chars(0xd1);
const O_UMLAUT = chars(0xd6);
const AE = chars(0xc6);
const SHARP_S = chars(0xdf);
const FI = chars(0xfb01);
const THORN = chars(0xde);
const CYRILLIC_PE = chars(0x41f);
const letterOf = (name) => ALPHA_LETTERS.indexOf(name);

class Node extends FakeElement {
  style = { setProperty(name, value) { this[name] = value; } };
  dataset = {};
  scrollTop = 0;
  scrollLeft = 0;
  clientWidth = 1024;
  clientHeight = 396;

  get textContent() {
    return this.tagName === 'TD' && this.children.length ? this.children.map((child) => child.textContent).join('') : this.text;
  }
  set textContent(value) { this.text = value; }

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
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) {
    return node === this || this.children.some((child) => child.contains(node));
  }
  focus(options) {
    this.focusOptions = options;
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    this.dispatchEvent(new Event('focus'));
  }
}

function event(node, name = 'click', fields = {}) {
  const evt = new Event(name, { cancelable: true, bubbles: name === 'dblclick' });
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(evt, key, { value, configurable: true });
  node.dispatchEvent(evt);
  return evt;
}
const children = (node) => node.children.flatMap((child) => [child, ...children(child)]);
const text = (node, value) => children(node).find((child) => child.textContent === value);
const klass = (node, name) => children(node).find((child) => child.className?.split(' ').includes(name));
const labelled = (node, label) => children(node).find((child) => child.getAttribute('aria-label') === label);
const regions = (host, label) => children(host).find((node) => node.getAttribute('role') === 'region' && node.getAttribute('aria-label') === label);
const cardsOf = (host) => children(host).filter((node) => node.className?.split(' ').includes('computer-album-card'));
const isVisible = (node) => Boolean(node && !node.hidden && (!node.parentElement || isVisible(node.parentElement)));

function fakeWorld() {
  const doc = new EventTarget();
  doc.createElement = (tagName) => Object.assign(new Node('', tagName), { ownerDocument: doc });
  doc.body = doc.createElement('body');
  const win = new EventTarget();
  const frames = new Map();
  const observers = new Set();
  let frameId = 0;
  win.requestAnimationFrame = (callback) => { frames.set(++frameId, callback); return frameId; };
  win.cancelAnimationFrame = (key) => frames.delete(key);
  win.ResizeObserver = class {
    constructor(callback) { this.resize = callback; this.nodes = []; }
    observe(node) { this.nodes.push(node); observers.add(this); }
    disconnect() { observers.delete(this); }
  };
  const flushFrames = () => {
    const pending = [...frames.values()];
    frames.clear();
    for (const fn of pending) fn();
  };
  return { doc, win, frames, observers, flushFrames };
}

// The rail's parts, found the way a user would see them.
function railParts(nav) {
  const list = klass(nav, 'computer-alpha-letters');
  const buttons = list.children;
  const button = (letter) => buttons[letterOf(letter)];
  const callout = klass(nav, 'computer-alpha-callout');
  return { list, buttons, button, callout };
}

// A press on one letter, as Chromium sends it (no layout box in the fake DOM,
// so the pressed button decides).
function press(nav, letter) {
  const { list, button } = railParts(nav);
  event(list, 'pointerdown', { pointerId: 1, button: 0, clientY: 0, target: button(letter) });
  event(list, 'pointerup', { pointerId: 1, clientY: 0, target: button(letter) });
}

// Letters spread over the list, with Q and X left out and a few numbers.
const LETTER_WORDS = ['#', ...'ABCDEFGHIJKLMNOPRSTUVWYZ'];
function songTitles(count) {
  return Array.from({ length: count }, (_, index) => {
    const group = LETTER_WORDS[index % LETTER_WORDS.length];
    const serial = String(index).padStart(4, '0');
    return group === '#' ? `${index % 10} Song ${serial}` : `${group}${'abc'[index % 3]} Song ${serial}`;
  });
}

test('letters come from the exact sort string: case, accents, strokes, The, digits and later scripts', () => {
  assert.equal(ALPHA_LETTERS.length, 27);
  assert.equal(ALPHA_LETTERS[0], '#');
  assert.equal(ALPHA_LETTERS[26], 'Z');
  assert.equal(alphaBucket('apple'), letterOf('A'));
  assert.equal(alphaBucket('Apple'), letterOf('A'));
  assert.equal(alphaBucket('zed'), letterOf('Z'));
  assert.equal(alphaBucket(`${E_ACUTE}milie`), letterOf('E'));
  assert.equal(alphaBucket(`${e_acute}clair`), letterOf('E'));
  assert.equal(alphaBucket(`${O_STROKE}ystein`), letterOf('O'), 'a stroked O sorts with O');
  assert.equal(alphaBucket(`${L_STROKE}od${chars(0x17a)}`), letterOf('L'));
  assert.equal(alphaBucket(`${N_TILDE}and${chars(0xfa)}`), letterOf('N'));
  assert.equal(alphaBucket(`${AE}gir`), letterOf('A'), 'AE sorts with A');
  assert.equal(alphaBucket(`${SHARP_S}eta`), letterOf('S'), 'a sharp s sorts with s');
  assert.equal(alphaBucket(`${FI}le`), letterOf('F'), 'the fi ligature sorts with F');
  assert.equal(alphaBucket('2Pac'), 0);
  assert.equal(alphaBucket('"Weird Al"'), 0);
  assert.equal(alphaBucket('!!!'), 0);
  assert.equal(alphaBucket(`${THORN}or`), letterOf('Z'), 'thorn sorts after Z and stays on Z');
  assert.equal(alphaBucket(`${CYRILLIC_PE}${chars(0x440, 0x438)}`), letterOf('Z'), 'a script that sorts after Z stays on Z');
  assert.equal(alphaBucket(''), 0);
  assert.equal(alphaBucket(undefined), 0);
  // The view's own sort key leaves a leading "The" out.
  assert.equal(alphaBucket(computerSortName('The Beatles')), letterOf('B'));
  assert.equal(alphaBucket(computerSortName('Theatre of Tragedy')), letterOf('T'));

  // Every item lands under a letter that never goes backwards in the view's order.
  const names = ['The Beatles', 'Abba', `Bj${chars(0xf6)}rk`, 'beck', '2Pac', 'Zappa', `${E_ACUTE}milie`,
    `${O_UMLAUT}lafur`, 'ac/dc', '!!!', 'Moby', 'massive attack', `${O_STROKE}ystein`,
    `${AE}gir`, `${SHARP_S}eta`, `${FI}le`, `${THORN}or`, `${CYRILLIC_PE}${chars(0x440, 0x438)}`];
  const sorted = sortBy(names, (name) => name);
  const { buckets, first } = alphaIndex(sorted, computerSortName);
  for (let index = 1; index < buckets.length; index++) {
    assert.ok(buckets[index] >= buckets[index - 1], `${sorted[index - 1]} then ${sorted[index]}`);
  }
  assert.equal(sorted[first[letterOf('B')]], 'The Beatles');
  assert.equal(sorted[first[letterOf('M')]], 'massive attack');
  assert.equal(first[letterOf('Q')], -1);
  assert.equal(sorted[first[0]], '!!!');
});

test('an empty letter snaps to the nearest filled one, the way the pointer travels on a tie', () => {
  const first = new Int32Array(27).fill(-1);
  first[letterOf('A')] = 0;
  first[letterOf('M')] = 10;
  first[letterOf('Z')] = 20;
  assert.equal(nearestAlphaLetter(first, letterOf('M')), letterOf('M'));
  assert.equal(nearestAlphaLetter(first, letterOf('B')), letterOf('A'));
  assert.equal(nearestAlphaLetter(first, letterOf('L')), letterOf('M'));
  // G is six letters from both A and M.
  assert.equal(nearestAlphaLetter(first, letterOf('G'), 1), letterOf('M'));
  assert.equal(nearestAlphaLetter(first, letterOf('G'), -1), letterOf('A'));
  assert.equal(nearestAlphaLetter(first, letterOf('G')), letterOf('M'));
  assert.equal(nearestAlphaLetter(first, 0), letterOf('A'));
  assert.equal(nearestAlphaLetter(new Int32Array(27).fill(-1), 3), -1);
});

function mountSongTable(count = 3000) {
  const world = fakeWorld();
  const { doc, win } = world;
  const host = doc.createElement('div');
  doc.body.append(host);
  const entries = sortBy(songTitles(count).map((title, index) => ({
    id: `s${index}`, kind: 'audio', title, artist: 'Artist', album: 'Album', rel: `A/${index}.flac`, duration: 100,
  })), (entry) => entry.title);
  const table = mountComputerTable(host, {
    columns: SONG_COLUMNS, label: 'Songs', layout: 'songs', onSort() {}, onPlay() {},
    currentId: () => null, technical: () => false, windowOptions: { doc, win },
  });
  table.update(entries, { column: 0, descending: false });
  const label = (entry) => computerSortName(entry.title);
  const scrubber = mountAlphaScrubber({
    container: host, viewport: table.viewport, items: table.listItems(), getLabel: label,
    scrollToIndex: table.scrollToIndex, topIndex: table.topIndex, doc, win,
  });
  const firstOf = (letter) => entries.findIndex((entry) => alphaBucket(label(entry)) === letterOf(letter));
  const rowTitle = (index) => {
    const row = children(table.viewport).find((node) => node.tagName === 'TR' && String(node.dataset.index) === String(index));
    return row && klass(row, 'computer-cell-wrap')?.textContent;
  };
  return { ...world, host, entries, table, scrubber, nav: scrubber.nav, firstOf, rowTitle };
}

test('a letter jumps a 3,000-song virtualized table to the exact first match, rows not mounted before included', () => {
  const { table, nav, entries, firstOf, rowTitle, scrubber } = mountSongTable();
  assert.equal(nav.className, 'computer-alpha-index');
  assert.equal(nav.getAttribute('role'), 'navigation');
  assert.equal(nav.getAttribute('aria-label'), 'Alphabetical index');
  assert.equal(nav.hidden, false);
  const { button, buttons } = railParts(nav);
  assert.equal(buttons.length, 27);
  assert.equal(button('Q').getAttribute('aria-disabled'), 'true');
  assert.ok(button('Q').classList.contains('is-empty'));
  assert.equal(button('M').getAttribute('aria-disabled'), null);

  for (const letter of ['M', 'S', 'Z', '#', 'A']) {
    const first = firstOf(letter);
    assert.ok(first >= 0);
    // From the top only about a dozen rows are drawn.
    if (first > 50) assert.equal(rowTitle(first), undefined, `${letter} rows are not drawn yet`);
    press(nav, letter);
    assert.equal(table.viewport.scrollTop, first * 36, `${letter} puts its first song at the top`);
    assert.equal(rowTitle(first), entries[first].title, `${letter}: the first matching song is drawn`);
    assert.equal(alphaBucket(entries[first].title), letterOf(letter));
    if (first > 0) assert.notEqual(alphaBucket(entries[first - 1].title), letterOf(letter), 'nothing earlier has the letter');
    assert.equal(scrubber.activeLetter(), letter);
    assert.equal(button(letter).getAttribute('aria-current'), 'true');
    // Back to the top for the next round, so the next letter starts unmounted.
    table.viewport.scrollTop = 0;
    event(table.viewport, 'scroll');
  }
  // An empty letter snaps to its nearest filled neighbour.
  press(nav, 'Q');
  assert.equal(table.viewport.scrollTop, firstOf('R') * 36);
  assert.equal(scrubber.activeLetter(), 'R');
});

test('a jump stops at the last row that fits, and a shorter list clamps a saved place', () => {
  const { table, entries } = mountSongTable(20);
  // 20 rows of 36px, 360px of room under the sticky header: the end is row 10.
  const end = 20 * 36 - (396 - 36);
  assert.equal(table.scrollToIndex(entries.length - 1), end);
  assert.equal(table.viewport.scrollTop, end);
  assert.equal(table.scrollToIndex(0), 0);
  // A place with no anchored row stops at the new end. Fifteen rows leave 180px.
  table.update(entries.slice(0, 15), { column: 0, descending: false }, 99999);
  assert.equal(table.viewport.scrollTop, 15 * 36 - (396 - 36));
  // Eight rows are shorter than the viewport, so the last row cannot scroll.
  table.update(entries.slice(0, 8), { column: 0, descending: false });
  assert.equal(table.scrollToIndex(7), 0);
  table.update(entries.slice(0, 1), { column: 0, descending: false });
  assert.equal(table.scrollToIndex(0), 0);
  table.update([], { column: 0, descending: false });
  assert.equal(table.scrollToIndex(0), null);

  const world = fakeWorld();
  const host = world.doc.createElement('div');
  world.doc.body.append(host);
  const albums = songTitles(7).map((title, index) => ({ key: `a${index}`, title, artist: 'Artist', tracks: [] }));
  const cards = mountComputerCards(host, {
    label: 'Albums', loadImage: async () => {}, windowOptions: { doc: world.doc, win: world.win },
    describe: () => ({ subtitle: 'Artist', facts: '' }), onOpen() {},
  });
  cards.update(albums, 0);
  // Two rows of 242px minus the trailing 12px gap, in a 396px viewport.
  const cardEnd = 2 * 242 - 12 - 396;
  assert.equal(cards.scrollToIndex(6), cardEnd);
  assert.equal(cards.viewport.scrollTop, cardEnd);
  cards.update(albums.slice(0, 6), 0);
  assert.equal(cards.scrollToIndex(5), 0, 'one row has nothing to scroll');
});

test('a letter jumps a multi-column card grid to the row holding the first match', () => {
  const world = fakeWorld();
  const { doc, win } = world;
  const host = doc.createElement('div');
  doc.body.append(host);
  const albums = sortBy(songTitles(900).map((title, index) => ({
    key: `a${index}`, title: title.replace('Song', 'Album'), artist: 'Artist', tracks: [], artEntryId: '',
  })), (album) => album.title);
  const cards = mountComputerCards(host, {
    label: 'Albums', loadImage: async () => {}, windowOptions: { doc, win },
    describe: () => ({ subtitle: 'Artist', facts: '' }), onOpen() {},
  });
  cards.update(albums, 0);
  const scrubber = mountAlphaScrubber({
    container: host, viewport: cards.viewport, items: cards.listItems(), getLabel: (album) => computerSortName(album.title),
    scrollToIndex: cards.scrollToIndex, topIndex: cards.topIndex, doc, win,
  });
  // 1024px wide: six 156px cards with 12px gaps per row, 242px per row.
  const columns = 6;
  for (const letter of ['M', 'S', 'Z', '#']) {
    const first = albums.findIndex((album) => alphaBucket(album.title) === letterOf(letter));
    press(scrubber.nav, letter);
    assert.equal(cards.viewport.scrollTop, Math.floor(first / columns) * 242, `${letter} row at the top`);
    const card = cardsOf(cards.viewport).find((node) => klass(node, 'computer-card-title')?.textContent === albums[first].title);
    assert.ok(card, `${letter}: the first matching album card is drawn`);
    assert.equal(scrubber.activeLetter(), letter);
  }
});

test('dragging scrubs continuously, glides over empty letters, shows the letter beside the rail and hides it on release', () => {
  const { table, nav, firstOf, scrubber, frames, flushFrames } = mountSongTable();
  const { list, callout } = railParts(nav);
  // 27 letters, 20px each, from y = 100.
  list.getBoundingClientRect = () => ({ top: 100, bottom: 640, height: 540, left: 0, right: 21, width: 21 });
  nav.getBoundingClientRect = () => ({ top: 98, bottom: 642, height: 544, left: 0, right: 24, width: 24 });
  const yOf = (letter) => 100 + letterOf(letter) * 20 + 10;
  const captured = [];
  list.setPointerCapture = (id) => captured.push(['set', id]);
  list.releasePointerCapture = (id) => captured.push(['release', id]);

  assert.equal(callout.hidden, true);
  event(list, 'pointerdown', { pointerId: 7, button: 0, clientY: yOf('C') });
  assert.deepEqual(captured, [['set', 7]]);
  assert.ok(nav.classList.contains('is-scrubbing'));
  assert.equal(table.viewport.scrollTop, firstOf('C') * 36);
  assert.equal(callout.hidden, false);
  assert.equal(callout.textContent, 'C');
  assert.equal(callout.style.top, `${2 + letterOf('C') * 20 + 10}px`, 'the letter sits level with its place on the rail');

  // Moves wait for the next frame and only the latest one counts.
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('H') });
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('K') });
  assert.equal(frames.size, 1);
  assert.equal(table.viewport.scrollTop, firstOf('C') * 36);
  flushFrames();
  assert.equal(table.viewport.scrollTop, firstOf('K') * 36);
  assert.equal(callout.textContent, 'K');
  assert.equal(scrubber.activeLetter(), 'K');

  // Q has no songs: moving down glides on to R, moving up from R back to P.
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('Q') });
  flushFrames();
  assert.equal(callout.textContent, 'R');
  assert.equal(table.viewport.scrollTop, firstOf('R') * 36);
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('S') });
  flushFrames();
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('Q') });
  flushFrames();
  assert.equal(callout.textContent, 'P');
  assert.equal(table.viewport.scrollTop, firstOf('P') * 36);
  // Past either end clamps to the first or last letter.
  event(list, 'pointermove', { pointerId: 7, clientY: 2000 });
  flushFrames();
  assert.equal(callout.textContent, 'Z');
  event(list, 'pointermove', { pointerId: 7, clientY: -50 });
  flushFrames();
  assert.equal(callout.textContent, '#');
  // Another pointer is ignored.
  event(list, 'pointermove', { pointerId: 9, clientY: yOf('M') });
  flushFrames();
  assert.equal(callout.textContent, '#');

  // A move still waiting for its frame counts on release.
  event(list, 'pointermove', { pointerId: 7, clientY: yOf('W') });
  event(list, 'pointerup', { pointerId: 7, clientY: yOf('W') });
  assert.equal(table.viewport.scrollTop, firstOf('W') * 36);
  assert.equal(callout.hidden, true, 'the letter hides at once on release');
  assert.equal(nav.classList.contains('is-scrubbing'), false);
  assert.deepEqual(captured.at(-1), ['release', 7]);
  assert.equal(frames.size, 0);
  // The click that follows a pointer press does not jump again.
  table.viewport.scrollTop = 0;
  event(list, 'click', { detail: 1, target: railParts(nav).button('M') });
  assert.equal(table.viewport.scrollTop, 0);

  // A cancelled drag (the window lost the pointer) also hides the letter.
  event(list, 'pointerdown', { pointerId: 8, button: 0, clientY: yOf('D') });
  assert.equal(callout.hidden, false);
  event(list, 'pointercancel', { pointerId: 8 });
  assert.equal(callout.hidden, true);
  // A right-button press does nothing.
  table.viewport.scrollTop = 0;
  event(list, 'pointerdown', { pointerId: 3, button: 2, clientY: yOf('M') });
  assert.equal(table.viewport.scrollTop, 0);
  assert.equal(callout.hidden, true);
});

test('normal scrolling lights the letter of the top row; a jump near the end keeps its own letter', () => {
  const { table, nav, firstOf, scrubber } = mountSongTable();
  const { button } = railParts(nav);
  assert.equal(scrubber.activeLetter(), '#');
  table.viewport.scrollTop = firstOf('K') * 36 + 5;
  event(table.viewport, 'scroll');
  assert.equal(scrubber.activeLetter(), 'K');
  assert.ok(button('K').classList.contains('is-active'));
  assert.equal(button('K').tabIndex, 0, 'the lit letter is the rail tab stop');
  assert.equal(button('#').classList.contains('is-active'), false);
  assert.equal(button('#').tabIndex, -1);
  // A row more than half above the edge no longer counts.
  table.viewport.scrollTop = firstOf('L') * 36 - 10;
  event(table.viewport, 'scroll');
  assert.equal(scrubber.activeLetter(), 'L');

  // The browser stops short of Z's first row near the end; the jump's letter stays lit there.
  press(nav, 'Z');
  const stopped = table.viewport.scrollTop - 200;
  table.viewport.scrollTop = stopped;
  assert.equal(scrubber.activeLetter(), 'Z');
  event(table.viewport, 'scroll');
  assert.notEqual(scrubber.activeLetter(), 'Z', 'scrolling away follows the rows again');
});

test('arrow keys, Home and End move between filled letters, jump, and focus without scrolling the page', () => {
  const { table, nav, firstOf, doc } = mountSongTable();
  const { list, button } = railParts(nav);
  const key = (target, name) => event(list, 'keydown', { key: name, target });
  button('M').focus({ preventScroll: true });
  let evt = key(button('M'), 'ArrowDown');
  assert.equal(evt.defaultPrevented, true);
  assert.ok(doc.activeElement === button('N'));
  assert.deepEqual(doc.activeElement.focusOptions, { preventScroll: true });
  assert.equal(table.viewport.scrollTop, firstOf('N') * 36);
  assert.equal(button('N').tabIndex, 0);
  assert.equal(button('M').tabIndex, -1);
  // Down from P skips the empty Q.
  key(button('P'), 'ArrowDown');
  assert.ok(doc.activeElement === button('R'));
  key(button('R'), 'ArrowUp');
  assert.ok(doc.activeElement === button('P'));
  assert.equal(table.viewport.scrollTop, firstOf('P') * 36);
  key(button('P'), 'End');
  assert.ok(doc.activeElement === button('Z'));
  assert.equal(table.viewport.scrollTop, firstOf('Z') * 36);
  key(button('Z'), 'ArrowDown');
  assert.ok(doc.activeElement === button('Z'), 'the last letter stays put');
  key(button('Z'), 'Home');
  assert.ok(doc.activeElement === button('#'));
  assert.equal(table.viewport.scrollTop, 0);
  assert.deepEqual(doc.activeElement.focusOptions, { preventScroll: true });
  // Enter or Space on a letter is a click with no pointer detail.
  event(list, 'click', { detail: 0, target: button('S') });
  assert.equal(table.viewport.scrollTop, firstOf('S') * 36);
  // Other keys and modified arrows are left alone.
  evt = key(button('S'), 'a');
  assert.equal(evt.defaultPrevented, false);
  evt = event(list, 'keydown', { key: 'ArrowDown', target: button('S'), shiftKey: true });
  assert.equal(evt.defaultPrevented, false);
});

test('the rail stays hidden for short lists, a single letter, or a list out of alphabetical order', () => {
  const { doc, win } = fakeWorld();
  const host = doc.createElement('div');
  const viewport = doc.createElement('div');
  host.append(viewport);
  const make = (items, extra = {}) => mountAlphaScrubber({
    container: host, viewport, items, getLabel: (name) => name, scrollToIndex: () => 0, topIndex: () => 0, doc, win, ...extra,
  });
  const names = (count, prefix = '') => Array.from({ length: count }, (_, index) => `${prefix || 'ABCDEFGH'[index % 8]}${index}`);
  assert.equal(ALPHA_MIN_ITEMS, 24);
  const short = make(names(ALPHA_MIN_ITEMS - 1));
  assert.equal(short.nav.hidden, true);
  assert.equal(short.isShown(), false);
  short.update({ items: names(ALPHA_MIN_ITEMS) });
  assert.equal(short.nav.hidden, false, '24 items are enough');
  short.update({ enabled: false });
  assert.equal(short.nav.hidden, true, 'a search order that is not alphabetical hides it');
  short.update({ enabled: true });
  viewport.hidden = true;
  short.update({});
  assert.equal(short.nav.hidden, true, 'an empty list area hides it');
  viewport.hidden = false;
  short.destroy();
  const oneLetter = make(names(40, 'M'));
  assert.equal(oneLetter.nav.hidden, true, 'one letter has nothing to jump between');
  oneLetter.destroy();
  const empty = make([]);
  assert.equal(empty.nav.hidden, true);
  empty.destroy();
});

test('the rail sits beside the list, clear of the docked-video band, and turns compact or steps aside when short', () => {
  const { doc, win, observers } = fakeWorld();
  const host = doc.createElement('div');
  const viewport = doc.createElement('div');
  host.append(viewport);
  Object.assign(viewport, { offsetTop: 40, offsetLeft: 0, offsetWidth: 1000, offsetHeight: 600 });
  win.getComputedStyle = (node) => ({ paddingBottom: node === viewport ? '96px' : '0px' });
  const items = songTitles(100);
  const scrubber = mountAlphaScrubber({
    container: host, viewport, items, getLabel: (name) => name, scrollToIndex: () => 0, topIndex: () => 0, doc, win,
  });
  const { nav } = scrubber;
  assert.ok(nav.parentElement === host);
  assert.equal(nav.style.top, '40px');
  assert.equal(nav.style.left, '1000px', 'just right of the list and its scrollbar');
  assert.equal(nav.style.height, '504px');
  assert.equal(nav.classList.contains('is-compact'), false);
  // The window shrinks: every other letter becomes a dot, then the rail steps aside.
  viewport.offsetHeight = 300;
  win.getComputedStyle = () => ({ paddingBottom: '0px' });
  for (const observer of observers) observer.resize();
  assert.equal(nav.style.height, '300px');
  assert.ok(nav.classList.contains('is-compact'));
  assert.equal(nav.classList.contains('is-too-short'), false);
  viewport.offsetHeight = 100;
  for (const observer of observers) observer.resize();
  assert.ok(nav.classList.contains('is-too-short'));
  assert.deepEqual([...observers][0].nodes, [viewport, host]);
  scrubber.destroy();
});

test('a resize follows the row at the top when the scroll position did not change', () => {
  const { doc, win, observers } = fakeWorld();
  const host = doc.createElement('div');
  const viewport = doc.createElement('div');
  host.append(viewport);
  Object.assign(viewport, { offsetTop: 0, offsetLeft: 0, offsetWidth: 800, offsetHeight: 400, scrollTop: 120 });
  const items = songTitles(80);
  const at = (letter) => items.findIndex((name) => alphaBucket(name) === letterOf(letter));
  let top = at('A');
  const scrubber = mountAlphaScrubber({
    container: host, viewport, items, getLabel: (name) => name,
    scrollToIndex: () => viewport.scrollTop, topIndex: () => top, doc, win,
  });
  assert.equal(scrubber.activeLetter(), 'A');
  top = at('M');
  for (const observer of observers) observer.resize();
  assert.equal(scrubber.activeLetter(), 'M');
  // A jump stays put across a resize until the list actually moves.
  viewport.scrollTop = 10;
  scrubber.jump(letterOf('Z'));
  assert.equal(scrubber.activeLetter(), 'Z');
  top = at('A');
  for (const observer of observers) observer.resize();
  assert.equal(scrubber.activeLetter(), 'Z');
  scrubber.destroy();
});

test('replacing the list during a drag ends it, and an unchanged update does not', () => {
  const { doc, win, frames, flushFrames } = fakeWorld();
  const host = doc.createElement('div');
  const viewport = doc.createElement('div');
  host.append(viewport);
  const items = songTitles(40);
  let jumps = 0;
  const scrubber = mountAlphaScrubber({
    container: host, viewport, items, getLabel: (name) => name,
    scrollToIndex: () => { jumps += 1; return 0; }, topIndex: () => 0, doc, win,
  });
  const { list, callout } = railParts(scrubber.nav);
  list.getBoundingClientRect = () => ({ top: 0, height: 540 });
  scrubber.nav.getBoundingClientRect = () => ({ top: 0, height: 540 });
  event(list, 'pointerdown', { pointerId: 3, button: 0, clientY: 10 });
  event(list, 'pointermove', { pointerId: 3, clientY: 200 });
  assert.equal(frames.size, 1);
  const jumpsAtMove = jumps;
  scrubber.update({});
  assert.equal(frames.size, 1, 'the same list keeps the drag');
  assert.ok(scrubber.nav.classList.contains('is-scrubbing'));
  scrubber.update({ items: items.slice().reverse() });
  assert.equal(frames.size, 0, 'a new list cancels the pending move');
  assert.equal(callout.hidden, true);
  assert.equal(scrubber.nav.classList.contains('is-scrubbing'), false);
  flushFrames();
  assert.equal(jumps, jumpsAtMove, 'the cancelled move does not jump the new list');
  scrubber.destroy();
});

test('destroy removes the rail, every listener, pointer capture and observer', () => {
  const { table, nav, scrubber, observers, frames, firstOf } = mountSongTable();
  const { list, callout } = railParts(nav);
  const scrollListeners = getEventListeners(table.viewport, 'scroll').length;
  assert.equal(scrollListeners, 2, 'the window and the rail');
  assert.equal(getEventListeners(list, 'pointerdown').length, 1);
  list.getBoundingClientRect = () => ({ top: 0, height: 540 });
  let released = 0;
  list.releasePointerCapture = () => { released++; };
  event(list, 'pointerdown', { pointerId: 4, button: 0, clientY: 300 });
  event(list, 'pointermove', { pointerId: 4, clientY: 400 });
  assert.equal(frames.size, 1);
  const observersBefore = observers.size;
  scrubber.destroy();
  assert.ok(nav.parentElement === null);
  assert.equal(callout.hidden, true);
  assert.equal(released, 1, 'a drag in progress lets go of the pointer');
  assert.equal(frames.size, 0, 'a pending move frame is cancelled');
  assert.equal(observers.size, observersBefore - 1);
  assert.equal(getEventListeners(table.viewport, 'scroll').length, 1, 'only the window still listens');
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'click', 'keydown']) {
    assert.equal(getEventListeners(list, name).length, 0, `${name} listener removed`);
  }
  const lit = scrubber.activeLetter();
  table.viewport.scrollTop = firstOf(lit === 'K' ? 'B' : 'K') * 36;
  event(table.viewport, 'scroll');
  assert.equal(scrubber.activeLetter(), lit, 'a removed rail no longer follows the list');
});

test('the docked grid keeps a fixed A-Z slot and the rail minimum is 40px to 60px slimmer', () => {
  assert.equal(ALPHA_INDEX_WIDTH, 24);
  assert.equal(computerRailMinimum(1280), 320);
  assert.equal(computerRailMinimum(1920), 1920 * 0.24 - 48);
  assert.equal(computerRailMinimum(3840), 580);
  const previousMinimum = (width) => Math.min(640, Math.max(360, width * 0.24));
  for (const width of [1024, 1280, 1440, 1920, 2560, 3840]) {
    const cut = previousMinimum(width) - computerRailMinimum(width);
    assert.ok(cut >= 40 && cut <= 60, `minimum ${cut}px lower at ${width}`);
  }
  // Same card columns as before the index at every common width; the rail
  // gives the index its slot.
  const expected = {
    1024: { columns: 3, grid: 526, rail: 486 },
    1280: { columns: 5, grid: 862, rail: 406 },
    1440: { columns: 6, grid: 1030, rail: 398 },
    1920: { columns: 8, grid: 1366, rail: 542 },
    2560: { columns: 11, grid: 1870, rail: 678 },
    3840: { columns: 19, grid: 3214, rail: 614 },
  };
  for (const [key, want] of Object.entries(expected)) {
    const width = Number(key);
    const geometry = computerRailGeometry(width, { index: ALPHA_INDEX_WIDTH });
    assert.deepEqual({ columns: geometry.columns, grid: geometry.grid, rail: geometry.rail }, want, `width ${width}`);
    const content = geometry.grid - DEFAULT_GUTTER - ALPHA_INDEX_WIDTH;
    assert.equal(content, geometry.columns * 156 + (geometry.columns - 1) * TILE_GAP, `whole cards at ${width}`);
    assert.equal(Math.floor((content + TILE_GAP) / MUSIC_TILE_STRIDE), geometry.columns);
    assert.ok(geometry.rail >= geometry.railMin && geometry.rail < geometry.railMin + MUSIC_TILE_STRIDE);
  }
  // With the earlier minimum a 1400px area would have lost a card column to the index.
  assert.equal(computerRailGeometry(1400, { index: ALPHA_INDEX_WIDTH }).columns, 6);
  assert.equal(Math.floor((1400 - 12 - previousMinimum(1400) - DEFAULT_GUTTER - ALPHA_INDEX_WIDTH + TILE_GAP) / MUSIC_TILE_STRIDE), 5);
});

// The whole Computer tab, as in the browser tests.
function fakeLibrary(t, initial) {
  let state = { revision: 1, loaded: true, folders: saved, items: [], error: '', status: idle, ...initial };
  const listeners = new Set();
  return {
    getComputerLibrary: () => state,
    subscribeComputerLibrary(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    change(next) { state = { ...state, ...next }; for (const fn of listeners) fn(state); },
    openComputerLibrary() {},
    closeComputerLibrary() {},
    foldersChanged() {},
    rescan() {},
    rescanFolder() {},
    rescanFolders() {},
    cancel() {},
    retry() {},
    refreshAvailability() {},
  };
}

function setup(t, items) {
  const world = fakeWorld();
  const { doc, win } = world;
  const host = doc.createElement('main');
  doc.body.append(host);
  doc.body.focus();
  const listeners = new Map();
  function onState(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  }
  const emit = (name, value) => { for (const fn of listeners.get(name) || []) fn(value); };
  const app = { currentItem: null, settings: {} };
  const library = fakeLibrary(t, { items });
  const mount = () => renderComputer(host, {
    doc, win, library, appState: () => app, onState, play: async () => {}, loadImage: async () => {},
  });
  mount();
  t.after(() => {
    // Shared view choices go back to their defaults for the next test.
    const reset = [['Sort albums', '0'], ['Sort movies', '0'], ['Sort audiobooks', '0']];
    for (const [label, value] of reset) {
      const field = labelled(host, label);
      if (field && field.value !== value) {
        field.value = value;
        event(field, 'change');
      }
    }
    emit('mode-change', 'library');
  });
  const nav = () => klass(host, 'computer-alpha-index');
  return { ...world, host, emit, mount, library, nav };
}

function choose(host, label, value) {
  const field = labelled(host, label);
  field.value = value;
  event(field, 'change');
}

function searchFor(host, value) {
  const field = labelled(host, 'Search music') || children(host).find((node) => node.type === 'search');
  field.value = value;
  event(field, 'input');
}

const audio = (id, fields = {}) => ({
  id, kind: 'audio', folder: 'music', title: id, album: 'Record', artist: 'Artist',
  rel: `Record/${id}.flac`, duration: 180, ext: 'flac', probed: true, ...fields,
});
const video = (id, fields = {}) => ({
  id, kind: 'video', title: id, folder: 'music', rel: `Films/${id}.mkv`, duration: 2520, ...fields,
});

test('the Computer tab shows the index on big alphabetical Songs, Albums, Artists, Genres and Folders only', (t) => {
  const titles = songTitles(3000);
  const items = titles.map((title, index) => audio(`id${index}`, {
    title, album: `${title.slice(0, 2)} Album ${Math.floor(index / 10)}`, artist: `${title.slice(0, 1)} Band ${index % 60}`,
    genre: `${'ABCDEFGHIJKLMNOPRSTUVWYZ'[index % 24]} Genre`,
    rel: `${title.slice(0, 1)} Folder ${index % 30}/${index}.flac`, year: 1960 + (index % 60),
  }));
  const ui = setup(t, items);
  const { host } = ui;
  event(text(host, `Music ${(3000).toLocaleString()}`));
  searchFor(host, '');

  // Songs: a jump lands on the first title with the letter in the 3,000-row table.
  choose(host, 'Music view', 'songs');
  const songs = regions(host, 'Songs');
  assert.ok(isVisible(ui.nav()), 'Songs (Title A-Z)');
  assert.ok(ui.nav().parentElement === klass(host, 'computer-results'));
  const sortedSongs = sortBy(items, (entry) => entry.title);
  for (const letter of ['M', 'S', 'Z', '#']) {
    press(ui.nav(), letter);
    const first = sortedSongs.findIndex((entry) => alphaBucket(entry.title) === letterOf(letter));
    assert.equal(songs.scrollTop, first * 36, `Songs ${letter}`);
  }
  // Year is a number column; Title Z-A runs backwards: no index for either.
  event(text(songs, 'Year'));
  assert.ok(ui.nav() == null, 'Year order');
  event(text(regions(host, 'Songs'), 'Title'));
  assert.ok(isVisible(ui.nav()), 'Title A-Z again');
  event(text(regions(host, 'Songs'), 'Title'));
  assert.ok(ui.nav() == null, 'Title Z-A is not offered');
  event(text(regions(host, 'Songs'), 'Title'));
  assert.ok(isVisible(ui.nav()), 'Title A-Z');
  // Artist A-Z works too, from the artist names.
  event(text(regions(host, 'Songs'), 'Artist'));
  assert.ok(isVisible(ui.nav()), 'Artist A-Z');
  press(ui.nav(), 'K');
  const byArtist = sortBy(items, (entry) => entry.artist);
  assert.equal(regions(host, 'Songs').scrollTop, byArtist.findIndex((entry) => entry.artist.startsWith('K')) * 36);
  event(text(regions(host, 'Songs'), 'Title'));

  // Albums: the grid row with the first album of the letter.
  choose(host, 'Music view', 'albums');
  assert.ok(isVisible(ui.nav()), 'Albums (Album A-Z)');
  const albums = regions(host, 'Albums');
  press(ui.nav(), 'S');
  const firstS = Number(Math.min(...cardsOf(albums).filter((card) => klass(card, 'computer-card-title').textContent.startsWith('S'))
    .map((card) => Number(card.parentElement?.dataset?.index ?? card.dataset.index))));
  assert.equal(albums.scrollTop, Math.floor(firstS / 6) * 242);
  const drawnS = cardsOf(albums).map((card) => klass(card, 'computer-card-title').textContent).filter((title) => title.startsWith('S'));
  assert.ok(drawnS.length > 0);
  choose(host, 'Sort albums', '2');
  assert.ok(ui.nav() == null, 'Newest year');
  choose(host, 'Sort albums', '3');
  assert.ok(ui.nav() == null, 'Recently added');
  choose(host, 'Sort albums', '1');
  assert.ok(isVisible(ui.nav()), 'Artist A-Z');
  choose(host, 'Sort albums', '0');

  // Artists and Genres: alphabetical until a search lists name matches first.
  choose(host, 'Music view', 'artists');
  assert.ok(isVisible(ui.nav()), 'Artists');
  searchFor(host, 'band 1');
  assert.ok(isVisible(ui.nav()) === false, 'a search order is not alphabetical');
  searchFor(host, '');
  assert.ok(isVisible(ui.nav()), 'Artists again after the search');
  choose(host, 'Music view', 'genres');
  assert.ok(isVisible(ui.nav()), 'Genres');

  // Folders: the folder cards sort by their names on disk.
  choose(host, 'Music view', 'folders');
  assert.ok(isVisible(ui.nav()), 'Folders');
  press(ui.nav(), 'M');
  const folders = regions(host, 'Folders');
  assert.ok(cardsOf(folders).some((card) => klass(card, 'computer-card-title').textContent.startsWith('M')));
  assert.ok(folders.scrollTop > 0);
});

test('the Computer tab shows the index on big Movies, All videos, Shows, Books, Authors and their Folders', (t) => {
  const films = songTitles(60).map((title, index) => video(`v${index}`, {
    title: title.replace('Song', 'Film'), rel: `Films/${title.slice(0, 1)} Films/${index}.mkv`, year: 1980 + index, mtime: index,
  }));
  const episodes = songTitles(48).map((title, index) => video(`e${index}`, {
    title: `Episode ${index}`, show: title.replace('Song', 'Show'), season: 1, episode: 1,
    rel: `Shows/${title.replace('Song', 'Show')}/S01E01.mkv`,
  }));
  const books = songTitles(40).map((title, index) => audio(`b${index}`, {
    title: title.replace('Song', 'Book'), album: title.replace('Song', 'Book'), artist: `${title.slice(0, 1)} Writer ${index}`,
    ext: 'm4b', rel: `Books/${title.slice(0, 1)} Shelf ${index}/book.m4b`, genre: 'Audiobook',
  }));
  const ui = setup(t, [...films, ...episodes, ...books]);
  const { host } = ui;
  event(text(host, `Videos ${films.length + episodes.length}`));
  choose(host, 'Video view', 'movies');
  assert.ok(isVisible(ui.nav()), 'Movies (Title A-Z)');
  choose(host, 'Sort movies', '1');
  assert.ok(ui.nav() == null, 'Movies by year');
  choose(host, 'Sort movies', '0');
  choose(host, 'Video view', 'videos');
  assert.ok(isVisible(ui.nav()), 'All videos');
  choose(host, 'Video view', 'shows');
  assert.ok(isVisible(ui.nav()), 'Shows');
  choose(host, 'Video view', 'folders');
  assert.ok(ui.nav() == null, 'two video folders are too few');

  event(text(host, `Audiobooks ${books.length}`));
  choose(host, 'Audiobook view', 'books');
  assert.ok(isVisible(ui.nav()), 'Books (Title A-Z)');
  choose(host, 'Sort audiobooks', '1');
  assert.ok(isVisible(ui.nav()), 'Books (Author A-Z)');
  choose(host, 'Sort audiobooks', '2');
  assert.ok(ui.nav() == null, 'Recently added');
  choose(host, 'Sort audiobooks', '0');
  choose(host, 'Audiobook view', 'authors');
  assert.ok(isVisible(ui.nav()), 'Authors');
});

test('small libraries get no index and no slot', (t) => {
  const items = Array.from({ length: 12 }, (_, index) => audio(`Song ${index}`, {
    album: `${'ABCDEFGHIJKL'[index]} Album`, rel: `Album ${index}/01.flac`,
  }));
  const ui = setup(t, items);
  event(text(ui.host, 'Music 12'));
  searchFor(ui.host, '');
  for (const view of ['albums', 'songs', 'artists', 'folders']) {
    choose(ui.host, 'Music view', view);
    assert.ok(ui.nav() == null, view);
    assert.equal(klass(ui.host, 'computer-results').classList.contains('has-alpha-index'), false);
  }
});

test('a jump is an ordinary scroll: tab switches bring Songs and Albums back to the jumped spot', (t) => {
  const titles = songTitles(3000);
  const items = titles.map((title, index) => audio(`id${index}`, {
    title, album: `${title.slice(0, 2)} Album ${Math.floor(index / 10)}`, rel: `Albums/${Math.floor(index / 10)}/${index}.flac`,
  }));
  const ui = setup(t, items);
  const { host, emit, mount } = ui;
  event(text(host, `Music ${(3000).toLocaleString()}`));
  searchFor(host, '');
  choose(host, 'Music view', 'songs');
  press(ui.nav(), 'M');
  const songsTop = regions(host, 'Songs').scrollTop;
  assert.ok(songsTop > 0);
  for (const tab of ['now-playing', 'library', 'tuner']) {
    emit('mode-change', tab);
    assert.equal(host.children.length, 0);
    mount();
    assert.equal(regions(host, 'Songs').scrollTop, songsTop, `Songs after a visit to ${tab}`);
    assert.ok(isVisible(ui.nav()));
    assert.ok(klass(host, 'computer-alpha-index').parentElement === klass(host, 'computer-results'));
  }
  choose(host, 'Music view', 'albums');
  press(ui.nav(), 'T');
  const albumsTop = regions(host, 'Albums').scrollTop;
  assert.ok(albumsTop > 0);
  for (const tab of ['now-playing', 'about']) {
    emit('mode-change', tab);
    mount();
    assert.equal(regions(host, 'Albums').scrollTop, albumsTop, `Albums after a visit to ${tab}`);
  }
  // Only one rail at a time, even after several remounts.
  assert.equal(children(host).filter((node) => node.className === 'computer-alpha-index').length, 1);
});
