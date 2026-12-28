import { readCssSync } from './helpers/read-css.js';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { computerLibrary } from '../src/lib/computer-library.js';
import { albumsOf, artistsOf, bookAuthorsOf, bookGenresOf, booksOf, genresOf, showsOf } from '../src/lib/computer-catalog.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import {
  assignComputerPins, computerEqIndex, containerTarget, effectiveItemEq, folderTarget, groupTarget, itemTarget,
  normalizeEqFolder, resolveComputerEqPin, resolveTargetPin, sectionTarget,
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

test('catalog group keys, ordered genres and inheritance match Browse for both audio sections', () => {
  const eq = freshEqState();
  for (const [section, entry, containerOf, primaryKind, primary, genres, keys] of [
    ['audiobooks', { ...book, artist: '  Garc\u00eda ', album_artist: 'Other', genre: 'Audiobook; Sci-Fi, Fantasy' },
      booksOf, 'author', bookAuthorsOf, bookGenresOf, ['garcia', 'sci-fi', 'fantasy']],
    ['music', { ...song, path: book.path, artist: 'Guest', album_artist: '  Bj\u00f6rk ', genre: 'Rock; Metal/Rock' },
      albumsOf, 'artist', artistsOf, genresOf, ['bjork', 'rock', 'metal']],
  ]) {
    const containers = containerOf([entry]);
    const subjects = section === 'music' ? [entry] : containers;
    const container = containerTarget(section, containers[0]);
    const main = groupTarget(section, primaryKind, primary(subjects)[0]);
    const [first, second] = keys.slice(1).map(key => groupTarget(section, 'genre', genres(subjects).find(g => g.key === key)));
    const prefix = 'computer:group:' + section + ':';
    assert.equal(main.id, prefix + primaryKind + ':' + keys[0]);
    const rows = computerEqIndex({ items: [entry], folders: [] });
    const pins = {};
    const item = makeComputerItem(entry);
    const sectionPin = sectionTarget(section);
    assert.equal(resolveComputerEqPin(item, pins, eq), null);
    for (const target of [sectionPin, folderTarget({ path: 'C:/Books' }), folderTarget({ path: 'C:/Books/McCarthy' }),
      second, first, main, container, itemTarget(entry)]) {
      pins[target.id] = 'rock';
      assert.equal(resolveComputerEqPin(item, pins, eq).source.id, target.id);
      if (target.kind !== 'item') assert.equal(resolveTargetPin(container, pins, eq).source.id, target.id);
      if (target.kind === 'folder') {
        for (const group of [main, first, second]) {
          assert.equal(resolveTargetPin(group, pins, eq).source.id, sectionPin.id);
          assert.equal(resolveTargetPin(group, { [target.id]: 'rock' }, eq), null);
        }
      }
      if (target.kind === 'group') {
        assert.equal(resolveTargetPin(target, pins, eq).direct, true);
        const row = rows.get(target.id);
        assert.equal(row.detail.toLowerCase(), target.groupKind);
        assert.ok(row.search.includes(target.id.split(':').at(-1)));
        // Simulate restored playback without the WeakMap catalog reference.
        assert.equal(resolveComputerEqPin(structuredClone(item), pins, eq).source.id, target.id);
      }
    }
  }
});

test('unknown group fallbacks match the picker and the same genre stays separate by section', () => {
  const items = [{ ...book, artist: '' }, song];
  const rows = computerEqIndex({ items, folders: [] });
  for (const [section, entry, primary] of [
    ['music', song, 'artist:various artists'], ['audiobooks', items[0], 'author:unknown author'],
  ]) {
    const pins = {};
    for (const suffix of ['genre:unknown', primary]) {
      const id = 'computer:group:' + section + ':' + suffix;
      assert.ok(rows.has(id));
      pins[id] = 'jazz';
      assert.equal(resolveComputerEqPin(makeComputerItem(entry), pins, freshEqState()).source.id, id);
    }
  }
});

test('catalog and book cards share cleaned sibling genres and invalidate on snapshot replacement', t => {
  const first = { ...book, genre: 'Audiobooks' };
  const second = {
    ...book, id: 'ch2', title: 'Chapter 2', artist: ' ', album_artist: ' McCarthy ', theme: 'Fantasy; Sci-Fi',
  };
  const library = computerLibrary.getComputerLibrary();
  const previous = library.items;
  t.after(() => { library.items = previous; });
  const snippet = { ...first, id: 'clip', duration: 1, theme: 'Outtakes' };
  library.items = [snippet, first, second];
  t.mock.method(computerLibrary, 'entryById', id => library.items.find(entry => entry.id === id));
  const item = makeComputerItem({ ...first, artist: 'Stale' });
  const eq = freshEqState();
  const prefix = 'computer:group:audiobooks:genre:';
  const pins = { [prefix + 'audiobook']: 'rock', [prefix + 'sci-fi']: 'jazz', [prefix + 'fantasy']: 'vocal' };
  const rows = computerEqIndex();
  assert.equal(rows.has(prefix + 'audiobook'), false);
  assert.equal(rows.has(prefix + 'outtakes'), false);
  assert.ok(rows.has(prefix + 'fantasy'));
  assert.equal(resolveComputerEqPin(item, pins, eq).preset.id, 'vocal');
  assert.equal(resolveTargetPin(containerTarget('audiobooks', booksOf([first, second])[0]), pins, eq).preset.id, 'vocal');
  library.items = [first, second, { ...first, id: 'ch3', title: 'Chapter 3', theme: 'Sci-Fi' }];
  const third = makeComputerItem(library.items[2]);
  assert.equal(resolveComputerEqPin(third, pins, eq).preset.id, 'vocal');
  assert.equal(resolveComputerEqPin(structuredClone(makeComputerItem(second)), {
    ['computer:group:audiobooks:author:mccarthy']: 'rock', ...pins,
  }, eq).preset.id, 'rock');
  library.items = [first];
  assert.equal(resolveComputerEqPin(item, pins, eq).preset.id, 'rock');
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

test('playback metadata copies retain album and series identity outside the catalog', () => {
  // Renderer handoff and favorite persistence can replace the metadata object.
  const series = { ...episode, season: 1, title: 'The Pilot', rel: 'Series/Pilot.mkv' };
  for (const [section, entry, group] of [['music', song, albumsOf], ['videos', series, showsOf]]) {
    const target = containerTarget(section, group([entry])[0]);
    const item = structuredClone(makeComputerItem(entry, { videoTitleSource: 'filename' }));
    const pin = resolveComputerEqPin(item, { [target.id]: 'night' }, freshEqState());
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
  const author = groupTarget('audiobooks', 'author', bookAuthorsOf(booksOf([book]))[0]);
  saveComputerEqPins([author.id, bookTarget.id, 'computer:folder:c:/private/books'], 'custom:fix', storage);
  saveComputerEqPins(['computer:movie'], 'night', storage);
  assert.match(storage.getItem(COMPUTER_EQ_KEY), /blood meridian/);
  assert.equal(JSON.parse(storage.getItem('worldmedia.eqcomputerpins.v1'))[author.id], 'custom:fix');
  assert.doesNotMatch(JSON.stringify(captureProfileStorage(storage)), /eqcomputerpins|private|blood meridian|computer:/i);
  const renamed = setCustomEqPreset(eq, 'fix', 'Renamed', eq.customPresets.fix);
  saveEqState(renamed, storage);
  assert.equal(resolveTargetPin(author, loadComputerEqPins(storage), loadEqState(storage)).preset.name, 'Renamed');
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
  const old = { document: globalThis.document, localStorage: globalThis.localStorage, window: globalThis.window };
  globalThis.window = new EventTarget();
  const document = createFakeDocument();
  const events = new EventTarget();
  document.events = events;
  document.addEventListener = events.addEventListener.bind(events);
  document.removeEventListener = events.removeEventListener.bind(events);
  document.dispatchEvent = events.dispatchEvent.bind(events);
  const buttons = [];
  document.createElement = tag => {
    const node = new FakeElement('', tag);
    node.ownerDocument = document;
    node.append = child => { child.parentElement = node; node.appendChild(child); };
    node.focus = () => { document.activeElement = node; };
    if (tag === 'button') buttons.push(node);
    return node;
  };
  document.querySelectorAll = selector => selector === 'dialog:modal' ? [] : buttons;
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
  assert.equal(badge.title, 'EQ: Correction (right-click to clear)');
  assert.ok(badge.classList.contains('is-pinned'));
  const eq = loadEqState();
  saveEqState(setCustomEqPreset(eq, 'fix', 'Renamed', eq.customPresets.fix));
  assert.ok(assignComputerPins([bookTarget.id], 'custom:fix'));
  assert.equal(badge.title, 'EQ: Renamed (right-click to clear)');
  badge.dispatchEvent(new Event('click'));
  assert.equal(buttons.findLast(b => b.dataset.eqQuickPreset).getAttribute('aria-checked'), 'true');
  buttons.find(b => b.textContent === 'Clear EQ pin').dispatchEvent(new Event('click'));
  assert.ok(button.classList.contains('is-inherited'));
  assert.equal(document.activeElement, badge);
  const undo = buttons.findLast(b => b.textContent === 'Undo');
  undo.dispatchEvent(new Event('click'));
  assert.equal(loadComputerEqPins()[bookTarget.id], 'custom:fix');
  assert.ok(badge.classList.contains('is-pinned'));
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
    assert.ok(document.documentElement.classList.contains('is-eq-preset-dragging'));
    assert.ok(menu.classList.contains('is-dragging-preset'));
    for (const type of ['dragenter', 'dragover']) {
      const event = dispatch(node, type);
      assert.ok(event.defaultPrevented);
      assert.equal(event.dataTransfer.dropEffect, 'copy');
    }
    assert.ok(node.classList.contains('is-eq-drop-target'));
    dispatch(node, 'drop');
    assert.equal(document.documentElement.classList.contains('is-eq-preset-dragging'), false);
    dispatch(preset, 'dragend');
    assert.equal(loadComputerEqPins()[target.id], 'rock');
    assert.equal(node.classList.contains('is-eq-drop-target'), false);
    assert.equal(loadEqState().global.presetId, 'flat');
  }
});

test('recycled zones and cancelled or missed native dragend events leave no hit-test shield or stale ID', async t => {
  const { host } = setup(t);
  const update = computerEqControl(host, host, bookTarget);
  assert.equal(host.dataset.eqDropZone, 'true');
  update(null);
  assert.equal(host.dataset.eqDropZone, undefined);
  update(bookTarget);
  assert.equal(host.dataset.eqDropZone, 'true');
  const windowEvents = ['resize', 'blur', 'dragend', 'pagehide'];
  const docEvents = ['pointerdown', 'keydown', 'scroll', 'drop', 'pointermove'];
  for (const reason of ['dragend', 'window dragend', 'blur', 'pagehide', 'Escape', 'drop', 'pointermove', 'reuse']) {
    const menu = openEqQuickMenu(document.createElement('button'));
    const preset = menu.children.at(-1).children.find(b => b.dataset.eqQuickPreset === 'rock');
    preset.dispatchEvent(new Event('dragstart'));
    host.dispatchEvent(new Event('dragenter'));
    host.dispatchEvent(Object.assign(new Event('dragleave'), { relatedTarget: host.children[0] }));
    assert.ok(host.classList.contains('is-eq-drop-target'));
    if (reason === 'dragend') preset.dispatchEvent(new Event(reason));
    if (reason === 'window dragend') window.dispatchEvent(new Event('dragend'));
    if (reason === 'blur' || reason === 'pagehide') window.dispatchEvent(new Event(reason));
    if (reason === 'reuse') {
      update(null);
      assert.equal(host.classList.contains('is-eq-drop-target'), false);
      assert.equal(host.dataset.eqDropZone, undefined);
      window.dispatchEvent(new Event('dragend'));
      update(bookTarget);
    }
    if (reason === 'Escape') document.dispatchEvent(Object.assign(new Event('keydown'), { key: reason }));
    if (reason === 'pointermove') document.dispatchEvent(Object.assign(new Event(reason), { buttons: 0 }));
    if (reason === 'drop') {
      document.dispatchEvent(new Event(reason));
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(document.documentElement.classList.contains('is-eq-preset-dragging'), false, reason);
    assert.equal(menu.classList.contains('is-dragging-preset'), false, reason);
    assert.equal(host.classList.contains('is-eq-drop-target'), false, reason);
    for (const type of ['dragenter', 'dragover', 'drop']) {
      // A late Chromium event can still carry the cancelled drag's MIME type.
      const late = Object.assign(new Event(type, { cancelable: true }), {
        dataTransfer: { types: ['application/x-worldmedia-eq-preset'], getData: () => 'rock' },
      });
      assert.ok(host.dispatchEvent(late), reason);
      assert.equal(host.classList.contains('is-eq-drop-target'), false, reason);
    }
    for (const type of windowEvents) assert.equal(getEventListeners(window, type).length, 0, type);
    for (const type of docEvents) assert.equal(getEventListeners(document.events, type).length, 0, type);
  }
  assert.deepEqual(loadComputerEqPins(), {});
});

test('right-click clears direct Computer pins, closes the menu and explains inherited pins', t => {
  const { host, buttons, menu } = setup(t);
  const parent = sectionTarget('audiobooks').id;
  assignComputerPins([parent], 'rock');
  for (const variant of ['', 'row', 'card']) {
    const node = document.createElement('div');
    computerEqControl(node, host, bookTarget, variant);
    const button = buttons.at(-1);
    assignComputerPins([bookTarget.id], 'jazz');
    button.dispatchEvent(new Event('click'));
    const context = () => {
      const e = new Event('contextmenu', { cancelable: true });
      button.dispatchEvent(e);
      assert.ok(e.defaultPrevented);
      return document.body.children.findLast(node => node.id === 'eq-pin-status').textContent;
    };
    assert.equal(context(), 'Cleared EQ pin from "' + bookTarget.name + '"');
    assert.ok(!menu());
    assert.equal(loadComputerEqPins()[bookTarget.id], undefined);
    const toast = document.body.children.findLast(node => node.id === 'eq-pin-status');
    const bodyClick = new Event('click', { bubbles: true });
    toast.dispatchEvent(bodyClick);
    assert.ok(bodyClick.cancelBubble);
    toast.children[0].dispatchEvent(new Event('click'));
    assert.equal(loadComputerEqPins()[bookTarget.id], 'jazz');
    assert.ok(button.classList.contains('is-pinned'));
    context();
    assert.match(context(), /inherited from All Audiobooks \(clear it there\)/);
    assert.equal(loadComputerEqPins()[parent], 'rock');
  }
});

test('EQ drop overlay covers artwork, leaves the category label intact and outlines table rows', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync('src/styles/eq.css', 'ascii'), /\.eq-pin-status\s*\{[^}]*pointer-events: auto/);
  const css = readCssSync('src/styles/base.css');
  const overlay = css.match(/\.is-eq-drop-target > \.eq-drop-border\s*\{([^}]+)\}/)[1];
  for (const rule of ['position: absolute', 'inset: 0', 'z-index: 20', 'pointer-events: none',
    'border-radius: inherit', 'border: 3px solid']) assert.ok(overlay.includes(rule));
  assert.match(readFileSync('src/styles/computer.css', 'ascii'), /tr\.is-eq-drop-target::after\s*\{[^}]+border: 3px solid/);
  assert.match(css, /forced-colors: active[^}]*--eq-drop-color: Highlight/);
  assert.match(readFileSync('src/styles/library.css', 'ascii'), /category-chip\.is-eq-pinned::after/);
});

test('Undo timeout pauses on hover or focus and replacement cancels the previous clear', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const { host, buttons } = setup(t);
  computerEqControl(host, host, bookTarget);
  const button = buttons[0];
  function clear(preset) {
    assignComputerPins([bookTarget.id], preset);
    button.dispatchEvent(new Event('contextmenu'));
    return document.body.children.findLast(node => node.id === 'eq-pin-status');
  }
  const first = clear('jazz');
  t.mock.timers.tick(4100);
  const second = clear('rock');
  assert.ok(first.removed);
  t.mock.timers.tick(1000);
  assert.ok(!second.removed);
  second.dispatchEvent(new Event('pointerenter'));
  t.mock.timers.tick(6000);
  assert.ok(!second.removed);
  second.contains = () => true;
  second.dispatchEvent(new Event('focusin'));
  second.dispatchEvent(new Event('pointerleave'));
  t.mock.timers.tick(5000);
  assert.ok(!second.removed);
  second.contains = () => false;
  second.matches = () => false;
  second.dispatchEvent(new Event('focusout'));
  t.mock.timers.tick(3999);
  assert.ok(!second.removed);
  t.mock.timers.tick(1);
  assert.ok(second.removed);
});
