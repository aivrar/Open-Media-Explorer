import assert from 'node:assert/strict';
import test from 'node:test';
import { albumsOf, booksOf, showsOf } from '../src/lib/computer-catalog.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import {
  assignComputerPins, computerEqIndex, containerTarget, effectiveItemEq, folderTarget, itemTarget,
  normalizeEqFolder, resolveComputerEqPin, sectionTarget,
} from '../src/lib/eq-computer-pins.js';
import { computerEqControl } from '../src/lib/eq-computer-controls.js';
import { closeEqQuickMenu, openEqQuickMenu } from '../src/lib/eq-quick-menu.js';
import {
  COMPUTER_EQ_KEY, freshEqState, loadComputerEqPins, loadEqState, removeCustomEqPreset,
  saveComputerEqPins, saveEqState, setCustomEqPreset,
} from '../src/lib/eq-store.js';
import { captureProfileStorage } from '../src/lib/profile-transfer.js';
import { createFakeDocument, FakeElement } from './helpers/fake-dom.js';

const book = {
  id: 'ch1', kind: 'audio', ext: 'm4b', title: 'Chapter 1', album: 'Blood Meridian',
  artist: 'McCarthy', path: 'C:\\Books\\McCarthy\\Blood Meridian\\1.m4b', rel: 'McCarthy/Blood Meridian/1.m4b',
};
const song = { id: 'track', kind: 'audio', album: 'A Record', rel: 'Jazz/Disc 1/a.mp3' };
const movie = { id: 'movie', kind: 'video', title: 'The Film', rel: 'Movies/film.mp4' };
const episode = { id: 'ep', kind: 'video', episode: 1, rel: 'Show/Season 1/My Show S01E01.mkv' };
const bookTarget = containerTarget('audiobooks', booksOf([book])[0]);

function memory() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
}

test('pins resolve by file, collection, deepest complete folder, section, then Main EQ with shared bypass', () => {
  const eq = freshEqState();
  eq.global.bypassed = true;
  const item = makeComputerItem(book);
  const pins = {};
  const resolve = () => resolveComputerEqPin(item, pins, eq);
  assert.equal(resolve(), null);
  assert.deepEqual(effectiveItemEq(eq, item, false, null), eq.global);
  assert.equal(normalizeEqFolder('C:\\Books\\McCarthy\\'), 'c:/books/mccarthy');
  assert.equal(normalizeEqFolder('\\\\NAS\\Books\\'), '//nas/books');
  for (const [target, id] of [
    [sectionTarget('audiobooks'), 'night'], [folderTarget({ path: 'C:\\BOOKS' }), 'jazz'],
    [folderTarget({ path: 'c:/books/McCarthy/' }), 'rock'], [bookTarget, 'spoken-word'], [itemTarget(book), 'vocal'],
  ]) {
    pins[target.id] = id;
    const pin = resolve();
    assert.equal(pin.preset.id, id);
    assert.equal(pin.source.id, target.id);
    assert.equal(effectiveItemEq(eq, item, false, pin).bypassed, true);
  }
  pins[item.id] = 'custom:gone';
  assert.equal(resolve().label, 'Blood Meridian');
  const sibling = makeComputerItem({ ...song, path: 'C:\\Books2\\track.mp3' });
  assert.equal(resolveComputerEqPin(sibling, pins, eq), null);
});

test('catalog grouping covers every chapter, multi-disc track, and season', () => {
  for (const [section, original, next, group] of [
    ['audiobooks', book, { title: 'Chapter 2', rel: '2.m4b' }, booksOf],
    ['music', song, { rel: 'Jazz/Disc 2/b.mp3' }, albumsOf],
    ['videos', episode, { rel: 'Show/Season 2/My Show S02E01.mkv' }, showsOf],
  ]) {
    const another = { ...original, ...next, id: 'another' };
    const groups = group([original, another]);
    assert.equal(groups.length, 1);
    const target = containerTarget(section, groups[0]);
    const pin = resolveComputerEqPin(makeComputerItem(another), { [target.id]: 'jazz' }, freshEqState());
    assert.equal(pin.source.id, target.id);
  }
});

test('folder matching reaches drive and share roots without crossing sibling paths or UNC shares', () => {
  const eq = freshEqState();
  const pins = Object.fromEntries([
    ['C:\\', 'rock'], ['D:/', 'flat'], ['C:/Books/', 'jazz'],
    ['\\\\NAS\\Books\\', 'night'], ['\\\\NAS', 'vocal'],
  ].map(([path, preset]) => [folderTarget({ path }).id, preset]));
  for (const [path, preset] of [
    ['c:\\01.mp3', 'rock'], ['D:/01.mp3', 'flat'], ['C:\\bOoKs//Sub\\01.mp3', 'jazz'],
    ['C:/Books2/01.mp3', 'rock'], ['C:/Books/../Books2/01.mp3', 'rock'],
    ['//Nas\\Books//Sub/01.mp3', 'night'], ['\\\\nas\\Books2\\01.mp3', undefined],
  ]) {
    assert.equal(resolveComputerEqPin(makeComputerItem({ ...song, path }), pins, eq)?.preset.id, preset, path);
  }
});

test('corrupt device storage falls back safely and recovers on the next write', () => {
  const storage = memory();
  for (const raw of ['null', '[]', '42', '"text"', '{', '{"computer:track":{},"computer:movie":null,"__proto__":"rock"}']) {
    storage.setItem(COMPUTER_EQ_KEY, raw);
    assert.deepEqual(loadComputerEqPins(storage), {}, raw);
  }
  saveComputerEqPins(['computer:track'], 'rock', storage);
  assert.deepEqual(loadComputerEqPins(storage), { 'computer:track': 'rock' });
});

test('pins never enter portable values and preset deletion prunes only its own device assignments', () => {
  const storage = memory();
  const eq = setCustomEqPreset(freshEqState(), 'fix', 'Correction', { preamp: -5 });
  saveEqState(eq, storage);
  saveComputerEqPins([bookTarget.id, 'computer:folder:c:/private/books'], 'custom:fix', storage);
  saveComputerEqPins(['computer:movie'], 'night', storage);
  assert.match(storage.getItem(COMPUTER_EQ_KEY), /blood meridian/);
  assert.doesNotMatch(JSON.stringify(captureProfileStorage(storage)), /eqcomputerpins|private|blood meridian|computer:/i);
  const renamed = setCustomEqPreset(eq, 'fix', 'Renamed', eq.customPresets.fix);
  saveEqState(renamed, storage);
  assert.equal(resolveComputerEqPin(makeComputerItem(book), loadComputerEqPins(storage), loadEqState(storage)).preset.name, 'Renamed');
  saveEqState(removeCustomEqPreset(eq, 'fix'), storage);
  assert.deepEqual(loadComputerEqPins(storage), { 'computer:movie': 'night' });
});

test('25,000 tracks use cached album and folder rows and keep books, series and movies searchable', t => {
  const items = Array.from({ length: 25000 }, (_, i) => ({
    ...song, id: String(i), folder: 'root', rel: 'Album ' + Math.floor(i / 10) + '/' + i + '.mp3',
  }));
  items.push(book, episode, movie);
  const library = { items, folders: [{ id: 'root', path: 'C:\\Audio' }] };
  const start = performance.now();
  const rows = computerEqIndex(library);
  t.diagnostic('Index built in ' + Math.round(performance.now() - start) + ' ms');
  assert.equal(computerEqIndex(library), rows);
  assert.ok(rows.size < 5100);
  for (const query of ['blood meridian', 'my show', 'the film', 'c:/audio/album 2499', 'a record',
    'all music', 'all videos', 'all audiobooks']) {
    assert.ok([...rows.values()].some(row => row.search.includes(query)), query);
  }
  assert.notEqual(computerEqIndex({ ...library, items: [movie] }), rows);
});

function setup(t) {
  const old = { document: globalThis.document, localStorage: globalThis.localStorage };
  const document = createFakeDocument();
  const buttons = [];
  document.createElement = tag => {
    const node = new FakeElement('', tag);
    node.ownerDocument = document;
    node.append = child => { child.parentElement = node; node.appendChild(child); };
    node.focus = () => { document.activeElement = node; };
    if (tag === 'button') buttons.push(node);
    return node;
  };
  document.querySelectorAll = () => buttons;
  globalThis.document = document;
  globalThis.localStorage = memory();
  t.after(() => { closeEqQuickMenu(); Object.assign(globalThis, old); });
  const host = document.createElement('div');
  return { host, buttons, menu: () => document.body.children.findLast(node => !node.removed && node.dataset.eqQuickMenu) };
}

test('inline and card controls distinguish inheritance, pin, clear, restore focus and hide built-ins', t => {
  const { host, buttons, menu } = setup(t);
  saveEqState({ ...setCustomEqPreset(freshEqState(), 'fix', 'Correction', { preamp: -6 }), hideBuiltInPresets: true });
  assignComputerPins([sectionTarget('audiobooks').id], 'jazz');
  computerEqControl(host, host, bookTarget);
  const card = document.createElement('div');
  computerEqControl(card, card, bookTarget, 'card');
  const [button, badge] = buttons;
  assert.match(button.title, /Jazz .*All Audiobooks/);
  assert.ok(button.classList.contains('is-inherited'));
  button.dispatchEvent(new Event('click'));
  assert.ok(menu());
  assert.deepEqual(buttons.map(b => b.dataset.eqQuickPreset).filter(Boolean), ['custom:fix']);
  buttons.find(b => b.dataset.eqQuickPreset).dispatchEvent(new Event('click'));
  assert.equal(document.activeElement, button);
  assert.equal(badge.title, 'EQ: Correction');
  assert.ok(badge.classList.contains('is-pinned'));
  const eq = loadEqState();
  saveEqState(setCustomEqPreset(eq, 'fix', 'Renamed', eq.customPresets.fix));
  assert.ok(assignComputerPins([bookTarget.id], 'custom:fix'));
  assert.equal(badge.title, 'EQ: Renamed');
  badge.dispatchEvent(new Event('click'));
  assert.equal(buttons.findLast(b => b.dataset.eqQuickPreset).getAttribute('aria-checked'), 'true');
  buttons.find(b => b.textContent === 'Clear EQ pin').dispatchEvent(new Event('click'));
  assert.ok(button.classList.contains('is-inherited'));
  assert.equal(document.activeElement, badge);
});

test('player preset drag uses the in-memory ID when WebView cannot read transfer data', t => {
  setup(t);
  const dispatch = (node, type) => {
    const event = new Event(type, { cancelable: true });
    event.dataTransfer = { setData() {}, getData() { throw new Error('restricted'); } };
    node.dispatchEvent(event);
    return event;
  };
  for (const target of [bookTarget, containerTarget('music', albumsOf([song])[0]), itemTarget(movie),
    containerTarget('videos', showsOf([episode])[0]), folderTarget({ path: 'D:/Music' })]) {
    const node = document.createElement('div');
    computerEqControl(node, node, target, 'card');
    const trigger = document.createElement('button');
    const menu = openEqQuickMenu(trigger);
    const preset = menu.children.at(-1).children.find(b => b.dataset.eqQuickPreset === 'rock');
    assert.equal(preset.getAttribute('draggable'), 'true');
    dispatch(preset, 'dragstart');
    assert.ok(dispatch(node, 'dragover').defaultPrevented);
    assert.ok(node.classList.contains('is-eq-drop-target'));
    dispatch(node, 'drop');
    dispatch(preset, 'dragend');
    assert.equal(loadComputerEqPins()[target.id], 'rock');
    assert.equal(node.classList.contains('is-eq-drop-target'), false);
    assert.equal(loadEqState().global.presetId, 'flat');
  }
});
