import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { droppedEntry, droppedPlaylistItems, releaseUnusedDrops } from '../src/lib/computer-dropped-files.js';
import { makeComputerItem, playComputerEntries } from '../src/lib/computer-play.js';
import {
  addComputerSessionPlaylistItems, computerSessionPlaylists, createComputerSessionPlaylist, moveComputerSessionPlaylistItem,
  removeComputerSessionPlaylistItem, resetComputerSessionPlaylistsForTests,
} from '../src/lib/computer-session-playlists.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { AudioEngine } from '../src/lib/audio-engine.js';
import { refreshMpvStatus, resetMpvClientForTests } from '../src/lib/mpv-client.js';
import { isMpvPlaybackActive, mpvLoadIsLive } from '../src/lib/mpv-playback.js';
import { COMPUTER_FAVORITE_GROUPS_KEY, FAVORITE_GROUPS_EVENT } from '../src/lib/favorite-groups.js';
import { emit, STORAGE_KEYS } from '../src/lib/state.js';
import { albumsOf, folderTree } from '../src/lib/computer-catalog.js';
import { mountAlbumPage } from '../src/modes/computer-albums.js';
import { mountFolderBrowser } from '../src/modes/computer-browse.js';
import { partResumeGeneration, rememberPartResume } from '../src/lib/part-resume.js';
import * as player from '../src/lib/player.js';
import { renderComputer, resetComputerSessionViewForTests } from '../src/modes/computer.js';
import { closestTagOrClass, createPlayerDom, FakeElement } from './helpers/fake-dom.js';

const offline = 'That folder is not connected.';
const missing = 'That file is no longer there.';
const unlisted = 'That file is not in the library.';
const song = {
  id: 'song', kind: 'audio', folder: 'drive', title: 'Song', artist: 'Artist', album: 'Record',
  rel: 'Record/Song.flac', ext: 'flac', duration: 240,
};
const movie = {
  id: 'film', kind: 'video', folder: 'drive', title: 'Film', rel: 'Movies/Film.mp4', ext: 'mp4', duration: 5400,
};
const book = {
  ...song, id: 'book', title: 'Story', album: 'Story', rel: 'Books/Story.m4b', ext: 'm4b',
  chapters: [{ start: 0, title: 'Opening' }, { start: 60, title: 'Next' }],
};
const episode = { ...movie, id: 'pilot', rel: 'Series/Show.S01E01.Pilot.mp4', season: 1, episode: 1 };

const walk = root => root.children.flatMap(node => [node, ...walk(node)]);
const find = (root, selector) => walk(root).find(node => node.closest(selector) === node);
const named = (root, name) => walk(root).find(node => node.getAttribute('aria-label') === name);
const button = (root, text) => walk(root).find(node => node.tagName === 'BUTTON' && node.textContent === text);
const flashing = node => node.classList.contains('is-play-rejected');

class Node extends FakeElement {
  closest = closestTagOrClass;
  clientWidth = 1024;
  clientHeight = 560;
  scrollTop = 0;
  scrollLeft = 0;
  style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } };
  get isConnected() { return this.ownerDocument.body.contains(this); }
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
    const siblings = this.parentElement?.children;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentElement = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
  querySelector(selector) { return find(this, selector); }
  querySelectorAll(selector) { return walk(this).filter(node => node.closest(selector) === node); }
}

function fire(node, type = 'click') {
  assert.ok(node, 'missing target for ' + type);
  const event = new Event(type, { cancelable: true });
  if (type === 'keydown') event.key = 'Enter';
  node.dispatchEvent(event);
}

function setup(t, items, {
  available = false, favorites = [], missingFiles = new Set(), currentItem, play = t.mock.fn(async () => {}),
} = {}) {
  resetComputerSessionViewForTests();
  const doc = new EventTarget();
  doc.createElement = tag => Object.assign(new Node('', tag), { ownerDocument: doc });
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.body = doc.createElement('body');
  const host = doc.createElement('main');
  doc.body.append(host);
  const frames = new Map();
  let nextFrame = 0;
  const win = Object.assign(new EventTarget(), {
    innerWidth: 1280, innerHeight: 800,
    requestAnimationFrame(fn) { frames.set(++nextFrame, fn); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  let snapshot = {
    loaded: true, items, missingFiles, folders: [{ id: 'drive', path: 'D:\\Media', available }],
    status: { scanning: false, phase: 'idle', ffprobe: true, revision: 1 },
  };
  if (items.some(item => item.folder === 'connected')) {
    snapshot.folders.push({ id: 'connected', path: 'C:\\Media', available: true });
  }
  let publish;
  const library = {
    getComputerLibrary: () => snapshot,
    subscribeComputerLibrary(fn) { publish = fn; return () => { publish = undefined; }; },
    change(patch) {
      snapshot = { ...snapshot, ...patch };
      publish(snapshot);
    },
    disconnect() { this.change({ folders: snapshot.folders.map(folder => ({ ...folder, available: false })) }); },
    openComputerLibrary() {}, closeComputerLibrary() {}, refreshAvailability: t.mock.fn(),
  };
  const destroy = renderComputer(host, {
    doc, win, library, play, loadImage: async () => {}, onState: () => () => {},
    appState: () => ({ settings: {}, favorites, currentItem: currentItem ?? player.getCurrentItem(), isPlaying: false }),
  });
  t.after(() => {
    destroy();
    resetComputerSessionViewForTests();
  });
  function select(kind, view) {
    fire(walk(host).find(node => node.tagName === 'BUTTON' && node.textContent.startsWith(kind + ' ')));
    if (!view) return;
    const menu = named(host, kind === 'Music' ? 'Music view' : kind === 'Videos' ? 'Video view' : 'Audiobook view');
    menu.value = view;
    fire(menu, 'change');
  }
  const layout = mode => fire(walk(host).find(node => node.dataset.fileView === mode));
  const firstCard = () => find(find(host, '.computer-results'), '.computer-album-card');
  const firstRow = () => walk(host).find(node => node.tagName === 'TD' && node.dataset.column === 'title').closest('tr');
  const banner = find(host, '.computer-play-error');
  const message = find(banner, '.computer-play-error-text');
  const action = find(banner, '.computer-play-error-action');
  const folders = find(host, '.computer-folders-btn');
  const live = walk(host).find(node => node.closest('.sr-only') === node && node.getAttribute('role') === 'status');
  function flushFrame() {
    const pending = [...frames.values()];
    frames.clear();
    for (const fn of pending) fn();
  }
  function playlist(...refs) {
    const list = createComputerSessionPlaylist({ name: 'Session', items: refs.map(ref => ({ ref })) });
    t.after(resetComputerSessionPlaylistsForTests);
    fire(walk(host).find(node => node.dataset.playlistId === list.id));
    return find(host, '.computer-playlist-header');
  }
  function checkAlert(target, expected = offline) {
    if (play.mock) assert.equal(play.mock.callCount(), 0);
    assert.ok(flashing(target), 'expected rejection flash on ' + target.tagName);
    assert.ok(flashing(banner));
    assert.equal(banner.hidden, false);
    assert.equal(banner.dataset.tone, 'danger');
    assert.equal(message.getAttribute('role'), null);
    assert.equal(live.getAttribute('role'), 'status');
    assert.equal(message.textContent, expected);
    assert.equal(action.hidden, expected !== offline && expected !== unlisted);
    if (expected === offline || expected === unlisted) assert.ok(flashing(folders));
  }
  return { doc, host, destroy, select, layout, firstCard, firstRow, banner, message, live, action, folders,
    checkAlert, library, play, playlist, flushFrame };
}

test('retries restart the row, button, Folders and banner flash and reset both timers', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = setup(t, [book]);
  ui.select('Audiobooks', 'books');
  fire(ui.firstCard());
  const row = ui.firstRow();
  const play = find(row, '.computer-row-play');
  assert.ok(named(ui.host, 'Chapters'));
  assert.equal(ui.folders.textContent, 'Folders (1 offline)');
  assert.ok(ui.banner.hidden && ui.action.hidden);
  fire(row, 'dblclick');
  ui.checkAlert(row);
  t.mock.timers.tick(800);
  fire(play);
  ui.checkAlert(row);
  ui.checkAlert(play);
  t.mock.timers.tick(849);
  for (const node of [row, play, ui.folders, ui.banner]) assert.ok(flashing(node));
  t.mock.timers.tick(1);
  for (const node of [row, play, ui.folders, ui.banner]) assert.ok(!flashing(node));
  t.mock.timers.tick(4149);
  assert.equal(ui.message.textContent, offline);
  t.mock.timers.tick(1);
  assert.ok(ui.banner.hidden && ui.action.hidden);
  assert.equal(ui.message.textContent, '');
  fire(row, 'keydown');
  ui.checkAlert(row);
  ui.select('Music', 'songs');
  assert.ok(ui.banner.hidden && !flashing(row) && !flashing(ui.folders));
});

test('Open Folders clears the alert, refreshes availability and focuses Locate', t => {
  const ui = setup(t, [song]);
  ui.select('Music', 'songs');
  fire(ui.firstRow(), 'keydown');
  const panel = find(ui.host, '.computer-folders');
  assert.ok(panel.hidden);
  assert.equal(ui.action.type, 'button');
  assert.equal(ui.action.textContent, 'Open Folders');
  const before = ui.library.refreshAvailability.mock.callCount();
  fire(ui.action);
  assert.equal(panel.hidden, false);
  assert.equal(panel.getAttribute('data-floating'), 'true');
  assert.equal(ui.folders.getAttribute('aria-expanded'), 'true');
  assert.ok(ui.doc.activeElement === find(panel, '.computer-folder-locate'));
  assert.equal(ui.library.refreshAvailability.mock.callCount(), before + 1);
  assert.ok(ui.banner.hidden && ui.action.hidden);
  fire(ui.firstRow(), 'keydown');
  assert.ok(!ui.banner.hidden && ui.action.hidden);
});

test('destroy cancels pending flash and banner timers and clears the detached nodes', t => {
  const ui = setup(t, [song]);
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  const pending = new Map();
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => { pending.set(fn, ms); return fn; });
  t.mock.method(globalThis, 'clearTimeout', fn => pending.delete(fn));
  fire(row, 'dblclick');
  ui.checkAlert(row);
  assert.deepEqual([...pending.values()], [50, 850, 5000]);
  ui.destroy();
  assert.equal(pending.size, 0);
  assert.ok(ui.banner.hidden && ui.action.hidden);
  assert.ok(!flashing(row) && !flashing(ui.folders) && !flashing(ui.banner));
});

test('missing Favorites flash on Enter and thumbnail activation without a folder action', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = setup(t, [song], { available: true, favorites: [makeComputerItem({ ...song, id: 'gone' })] });
  ui.select('Favorites');
  const row = ui.firstRow();
  fire(row, 'keydown');
  ui.checkAlert(row, missing);
  ui.message.textContent = '';
  fire(row, 'dblclick');
  ui.checkAlert(row, missing);
  ui.layout('grid');
  const card = ui.firstCard();
  fire(card);
  ui.checkAlert(card, missing);
  t.mock.timers.tick(5000);
  assert.ok(ui.banner.hidden && ui.action.hidden && !flashing(card));
});

for (const [kind, view, item] of [['Music', 'songs', song], ['Videos', 'videos', movie]]) {
  test(view + ' – table rows and both grid sizes flash on rejection', t => {
    const ui = setup(t, [item]);
    ui.select(kind, view);
    const row = ui.firstRow();
    fire(row, 'keydown');
    ui.checkAlert(row);
    for (const mode of ['grid', 'large']) {
      ui.layout(mode);
      const card = ui.firstCard();
      fire(card);
      ui.checkAlert(card);
    }
  });
}

for (const [kind, view, item, action] of [
  ['Music', 'albums', song, 'Play'],
  ['Audiobooks', 'books', book, 'Play from start'],
  ['Videos', 'shows', episode, 'Play all'],
  ['Videos', 'folders', movie, 'Play folder'],
  ['Videos', 'movies', movie, 'Play from the beginning'],
]) {
  for (const available of [true, false]) {
    test(view + (available ? ' – connected details omit the badge' : ' – offline details show the badge and flash rejected controls'), t => {
      const ui = setup(t, [item], { available });
      ui.select(kind, view);
      const card = ui.firstCard();
      fire(card);
      const control = button(ui.host, action) || named(ui.host, action);
      assert.ok(control, action);
      const badge = find(ui.host, '.computer-offline-badge');
      if (available) return assert.ok(!badge);
      assert.equal(badge.textContent, 'Not connected');
      assert.equal(badge.title, 'The folder is not connected.');
      fire(control);
      ui.checkAlert(control);
      if (view === 'movies') {
        for (const event of ['dblclick', 'keydown']) {
          fire(card, event);
          ui.checkAlert(card);
        }
      } else if (view !== 'folders') {
        const row = ui.firstRow();
        fire(row, 'dblclick');
        ui.checkAlert(row);
      }
    });
  }
}

test('starting an available song clears feedback from the previous rejection', t => {
  const other = { ...song, id: 'other', folder: 'connected', title: 'Other' };
  const ui = setup(t, [song, other]);
  ui.select('Music', 'songs');
  const rows = walk(ui.host).filter(node => node.tagName === 'TR' && find(node, '.computer-cell-wrap'));
  const offlineRow = rows.find(row => row.title === 'The folder is not connected.');
  fire(offlineRow, 'keydown');
  ui.checkAlert(offlineRow);
  fire(rows.find(row => row !== offlineRow), 'keydown');
  assert.equal(ui.play.mock.callCount(), 1);
  assert.ok(ui.banner.hidden && !flashing(offlineRow));
});

function initPlayer(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { document, elements } = createPlayerDom();
  const previous = { document: globalThis.document, window: globalThis.window };
  globalThis.document = document;
  globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  t.after(() => {
    player.stop();
    releaseUnusedDrops([]);
    Object.assign(globalThis, previous);
  });
  player.initPlayer();
  return elements;
}

async function startDroppedAudio() {
  const [{ ref }] = droppedPlaylistItems([new File(['audio'], 'Playing.mp3')], {});
  await playComputerEntries([droppedEntry(ref)], 0);
}

test('an active player reports the same rejection as Computer and restores its source after five seconds', async t => {
  const elements = initPlayer(t);
  await startDroppedAudio();
  const current = player.getCurrentItem();
  assert.ok(current && !elements['audio-el'].paused);
  const source = elements['player-source'];
  const original = source.textContent;
  const ui = setup(t, [song], { favorites: [makeComputerItem({ ...song, id: 'gone' })] });
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  fire(row, 'dblclick');
  ui.checkAlert(row);
  assert.ok(player.getCurrentItem() === current && !elements['audio-el'].paused);
  assert.equal(source.textContent, offline);
  assert.equal(source.title, offline);
  assert.ok(source.classList.contains('is-alert'));
  t.mock.timers.tick(4999);
  assert.ok(!ui.banner.hidden && source.classList.contains('is-alert'));
  t.mock.timers.tick(1);
  assert.ok(ui.banner.hidden && ui.action.hidden);
  assert.equal(ui.message.textContent, '');
  assert.equal(source.textContent, original);
  assert.ok(!source.classList.contains('is-alert'));
  ui.select('Favorites');
  const favorite = ui.firstRow();
  fire(favorite, 'keydown');
  ui.checkAlert(favorite, missing);
  assert.equal(source.textContent, missing);
  assert.ok(source.classList.contains('is-alert'));
  assert.equal(player.showComputerSelectionMessage(missing), true);
  assert.ok(source.classList.contains('is-alert'));
  player.showComputerPlayMessage('Preparing...');
  assert.equal(source.textContent, 'Preparing...');
  assert.ok(!source.classList.contains('is-alert'));
});

test('playing refreshes preserve the Player Bar rejection styling without extending its five seconds', async t => {
  const elements = initPlayer(t);
  await startDroppedAudio();
  const source = elements['player-source'];
  const original = source.textContent;
  assert.equal(player.showComputerSelectionMessage(offline), true);
  t.mock.timers.tick(2000);
  fire(elements['audio-el'], 'playing');
  assert.equal(source.textContent, offline);
  assert.ok(source.classList.contains('is-alert'));
  t.mock.timers.tick(2999);
  assert.ok(source.classList.contains('is-alert'));
  t.mock.timers.tick(1);
  assert.equal(source.textContent, original);
  assert.ok(!source.classList.contains('is-alert'));
});

for (const flag of ['missingFiles', 'missing']) {
  test('Songs refuses a known missing file from ' + flag + ' before starting the player', t => {
    const entry = { ...song, missing: flag === 'missing' };
    const ui = setup(t, [entry], { available: true, missingFiles: new Set(flag === 'missingFiles' ? [entry.id] : []) });
    ui.select('Music', 'songs');
    const row = ui.firstRow();
    fire(row);
    ui.checkAlert(row, missing);
    ui.layout('grid');
    const card = ui.firstCard();
    fire(card);
    ui.checkAlert(card, missing);
  });
}

for (const [code, status, message, playing] of [
  ['COMPUTER_FOLDER_OFFLINE', 409, offline, false],
  ['COMPUTER_ENTRY_NOT_FOUND', 404, unlisted, false],
  ['COMPUTER_FOLDER_OFFLINE', 409, offline, true],
  ['COMPUTER_ENTRY_NOT_FOUND', 404, unlisted, true],
  ['COMPUTER_FILE_GONE', 404, missing, true],
]) {
  test(code + (playing ? ' during playback' : ' from idle') + ' reaches the original selection and player bar', async t => {
    const elements = initPlayer(t);
    resetControlSession();
    t.after(resetControlSession);
    if (playing) await startDroppedAudio();
    const current = player.getCurrentItem();
    const opens = [];
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      if (path === '/api/v1/session') return Response.json({ ok: true, data: { token: 'test' } });
      if (path === '/api/v1/computer/play') {
        opens.push(JSON.parse(options.body).id);
        return Response.json({ ok: false, error: { code, retryable: false } }, { status });
      }
      return Response.json({ ok: true, data: {} });
    });
    const play = playing
      ? (entries, index, opts) => playComputerEntries(entries, index, { ...opts, play: player.playItem })
      : playComputerEntries;
    const ui = setup(t, [song], { available: true, play });
    ui.select('Music', 'songs');
    const row = ui.firstRow();
    fire(row);
    ui.folders.focus();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(opens, [song.id]);
    ui.checkAlert(row, message);
    const source = elements['player-source'];
    assert.equal(source.textContent, message);
    assert.ok(source.classList.contains('is-alert'));
    if (playing) {
      assert.ok(current && player.getCurrentItem() === current);
      assert.equal(elements['audio-el'].paused, false);
    }
  });
}

async function pendingIdleOpen(t, nextRefusal, resume) {
  const source = initPlayer(t)['player-source'];
  const delayed = resume && t.mock.method(AudioEngine.prototype, 'resume', () => resume.promise);
  resetControlSession();
  t.after(resetControlSession);
  const pending = Promise.withResolvers();
  let opened;
  let signal;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/v1/session') return Response.json({ ok: true, data: { token: 'test' } });
    if (path === '/api/v1/computer/play') {
      opened = JSON.parse(options.body).id;
      signal = options.signal;
      return pending.promise;
    }
    return Response.json({ ok: true, data: {} });
  });
  const first = nextRefusal === offline ? { ...song, folder: 'connected' } : song;
  const other = { ...song, id: 'second', title: 'Unavailable', rel: 'Record/Unavailable.flac' };
  const ui = setup(t, nextRefusal ? [first, other] : [first], {
    available: nextRefusal !== offline, play: playComputerEntries,
    missingFiles: new Set(nextRefusal === missing ? [other.id] : []),
  });
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  fire(row, 'dblclick');
  await new Promise(resolve => setImmediate(resolve));
  if (delayed) {
    assert.equal(delayed.mock.callCount(), 1);
    assert.equal(opened, undefined);
  } else assert.equal(opened, song.id);
  async function refuse() {
    resume?.resolve();
    const code = nextRefusal === offline ? 'COMPUTER_FILE_GONE' : 'COMPUTER_FOLDER_OFFLINE';
    pending.resolve(Response.json({ ok: false, error: { code } }, { status: nextRefusal === offline ? 404 : 409 }));
    await new Promise(resolve => setImmediate(resolve));
    if (delayed) assert.equal(opened, undefined, 'superseded start must not open a file');
  }
  const otherRow = walk(ui.host).find(node => node.dataset.rowIdentity === other.id);
  return { ...ui, source, row, otherRow, signal, refuse };
}

test('Songs still reports the pending open refusal after availability rebuilds the table', async t => {
  const ui = await pendingIdleOpen(t);
  const { row } = ui;
  ui.library.disconnect();
  assert.ok(!row.isConnected && ui.banner.hidden);
  const replacement = ui.firstRow();
  replacement.focus();
  await ui.refuse();
  ui.checkAlert(ui.folders);
  assert.equal(ui.action.textContent, 'Open Folders');
  assert.ok(!flashing(replacement));
});

for (const message of [missing, offline]) {
  test('a newer refusal supersedes an idle start during audio resume - ' + message, async t => {
    const ui = await pendingIdleOpen(t, message, Promise.withResolvers());
    fire(ui.otherRow);
    assert.equal(ui.source.textContent, message);
    await ui.refuse();
    ui.checkAlert(ui.otherRow, message);
    assert.equal(ui.source.textContent, message);
    assert.ok(ui.source.classList.contains('is-alert'));
  });

  test('a newer refusal supersedes an idle open in Computer and the Player Bar - ' + message, async t => {
    const ui = await pendingIdleOpen(t, message);
    const { source, otherRow, signal } = ui;
    assert.equal(signal.aborted, false);
    fire(otherRow);
    ui.checkAlert(otherRow, message);
    assert.equal(source.textContent, message);
    assert.ok(source.classList.contains('is-alert'));
    assert.equal(signal.aborted, true);
    await ui.refuse();
    ui.checkAlert(otherRow, message);
    assert.equal(source.textContent, message);
    assert.ok(source.classList.contains('is-alert'));
    t.mock.timers.tick(5000);
    assert.ok(!source.classList.contains('is-alert'));
  });
}

test('a refusal after open but before equalizer setup finishes prevents source attachment', async t => {
  const elements = initPlayer(t);
  const pending = Promise.withResolvers();
  const attach = t.mock.method(AudioEngine.prototype, 'attachElement', () => pending.promise);
  const start = startDroppedAudio();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attach.mock.callCount(), 1);
  assert.ok(player.showComputerSelectionMessage(missing));
  pending.resolve({ processed: false });
  await start;
  assert.ok(elements['audio-el'].paused && !elements['audio-el'].src);
  assert.equal(elements['player-source'].textContent, missing);
});

for (const phase of ['decision', 'load']) {
  test('a refusal supersedes an unfinished MPV ' + phase, async t => {
    const elements = initPlayer(t);
    resetControlSession();
    resetMpvClientForTests();
    t.after(resetControlSession);
    t.after(resetMpvClientForTests);
    const pending = Promise.withResolvers();
    const opens = [];
    t.mock.method(globalThis, 'fetch', async path => {
      const ok = data => Response.json({ ok: true, data });
      if (path === '/api/v1/session') return ok({ token: 'test' });
      if (path === '/api/v1/mpv/status') {
        if (phase === 'decision') await pending.promise;
        return ok({ state: 'ready', embedded_supported: true });
      }
      if (path === '/api/v1/mpv/player/load' || path === '/api/v1/computer/play') {
        opens.push(path);
        await pending.promise;
        return Response.json({ ok: false, error: { code: 'COMPUTER_FOLDER_OFFLINE' } }, { status: 409 });
      }
      return ok({});
    });
    await startDroppedAudio();
    const status = refreshMpvStatus();
    if (phase === 'load') await status;
    const start = playComputerEntries([{ ...movie, id: 'a'.repeat(24) }], 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(mpvLoadIsLive(), phase === 'load');
    assert.ok(player.showComputerSelectionMessage(missing));
    pending.resolve();
    await Promise.all([status, start]);
    assert.deepEqual(opens, phase === 'load' ? ['/api/v1/mpv/player/load'] : []);
    assert.ok(!isMpvPlaybackActive() && !mpvLoadIsLive());
    if (phase === 'decision') assert.equal(elements['audio-el'].paused, false);
    assert.equal(elements['player-source'].textContent, missing);
  });
}

test('a persistent idle open error regains its alert styling after a transient refusal expires', async t => {
  const ui = await pendingIdleOpen(t, missing);
  const { source } = ui;
  await ui.refuse();
  assert.equal(source.textContent, offline);
  assert.ok(source.classList.contains('is-alert'));
  fire(ui.otherRow);
  t.mock.timers.tick(4999);
  assert.equal(source.textContent, missing);
  t.mock.timers.tick(1);
  assert.equal(source.textContent, offline);
  assert.ok(source.classList.contains('is-alert'));
});

test('a drive availability refresh preserves the original five-second alert through the table rebuild', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = setup(t, [song], { available: true, play: (entries, index, opts) => playComputerEntries(entries, index, {
    ...opts, play: (_item, options) => options.onSelectionRefusal({ message: offline, disconnected: true }),
  }) });
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  fire(row);
  ui.checkAlert(row);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(100);
  ui.library.disconnect();
  assert.equal(ui.firstRow().title, 'The folder is not connected.');
  assert.ok(!ui.banner.hidden && !ui.action.hidden);
  assert.equal(ui.live.textContent, offline);
  t.mock.timers.tick(4899);
  assert.equal(ui.message.textContent, offline);
  t.mock.timers.tick(1);
  assert.ok(ui.banner.hidden && !ui.live.textContent);
});

test('a scanned row error reaches Computer without replacing the playing item', async t => {
  const elements = initPlayer(t);
  await startDroppedAudio();
  const current = player.getCurrentItem();
  const error = 'This file could not be read.';
  const ui = setup(t, [{ ...song, error }], { available: true, play: playComputerEntries });
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  fire(row);
  ui.checkAlert(row, error);
  assert.ok(player.getCurrentItem() === current);
  assert.equal(elements['player-source'].textContent, error);
  assert.ok(elements['player-source'].classList.contains('is-alert'));
});

for (const state of ['offline', 'missing reference', 'missing after scan']) {
  test('Session Playlist ' + state + ' reports double-click, Enter, Play and Shuffle', t => {
    const ui = setup(t, [song], {
      available: state !== 'offline', missingFiles: new Set(state === 'missing after scan' ? [song.id] : []),
    });
    const header = ui.playlist(state === 'missing reference' ? 'gone' : song.id);
    const message = state === 'offline' ? offline : missing;
    const row = ui.firstRow();
    assert.ok(row.classList.contains('has-error'));
    assert.equal(row.title, state === 'offline' ? 'The folder is not connected.' : 'Not found');
    assert.ok(!find(row, '.computer-row-play'));
    for (const event of ['dblclick', 'keydown']) {
      fire(row, event);
      ui.checkAlert(row, message);
      ui.message.textContent = '';
    }
    for (const label of ['Play', 'Shuffle']) {
      const control = button(header, label);
      assert.equal(control.disabled, false);
      fire(control);
      ui.checkAlert(control, message);
      assert.ok(!flashing(row));
    }
  });
}

test('playlist Play starts at the first available row and Shuffle omits offline, missing and unreadable files', t => {
  const other = { ...song, id: 'other', folder: 'connected' };
  const ui = setup(t, [song, other, { ...other, id: 'bad', error: 'Unreadable' }, { ...other, id: 'gone' }],
    { missingFiles: new Set(['gone']) });
  const header = ui.playlist(song.id, 'unknown', 'bad', 'gone', other.id);
  fire(button(header, 'Play'));
  assert.equal(ui.play.mock.calls[0].arguments[1], 4);
  fire(button(header, 'Shuffle'));
  const [entries, index, opts] = ui.play.mock.calls[1].arguments;
  assert.deepEqual(entries.map(entry => entry.id), [other.id]);
  assert.equal(index, 0);
  assert.deepEqual(opts, { shuffle: true });
});

test('playlist backend refusals flash the original row or header control even if focus moves', async t => {
  const requests = [];
  const ui = setup(t, [song], { available: true, play: (entries, index, opts) => playComputerEntries(entries, index, {
    ...opts, play: (_item, options) => {
      const pending = Promise.withResolvers();
      requests.push({ ...pending, options });
      return pending.promise;
    },
  }) });
  const header = ui.playlist(song.id);
  const row = ui.firstRow();
  for (const [control, event] of [[row, 'dblclick'], [row, 'keydown'], [button(header, 'Play')], [button(header, 'Shuffle')]]) {
    fire(control, event);
    const { reject, options } = requests.shift();
    assert.equal(options.computerQueue.scope.kind, 'playlist');
    assert.ok(!('onSelectionRefusal' in options.computerQueue));
    ui.folders.focus();
    options.onSelectionRefusal({ message: offline, disconnected: true });
    reject(new Error('already reported'));
    await new Promise(resolve => setImmediate(resolve));
    ui.checkAlert(control);
  }
});

test('the mounted polite status announces identical retries and expires with the visible text', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = setup(t, [song]);
  ui.select('Music', 'songs');
  const { live, banner, message, host } = ui;
  assert.ok(banner.hidden && live.isConnected && !live.hidden && !banner.contains(live));
  assert.equal(live.getAttribute('aria-live'), 'polite');
  assert.equal(live.getAttribute('aria-atomic'), 'true');
  assert.ok(walk(host).indexOf(message) < walk(host).indexOf(live));
  for (let i = 0; i < 2; i++) {
    fire(ui.firstRow(), 'keydown');
    assert.equal(message.textContent, offline);
    assert.equal(live.textContent, '');
    t.mock.timers.tick(49);
    assert.equal(live.textContent, '');
    t.mock.timers.tick(1);
    assert.equal(live.textContent, offline);
  }
  t.mock.timers.tick(4949);
  assert.equal(live.textContent, offline);
  t.mock.timers.tick(1);
  assert.ok(banner.hidden && live.isConnected && !live.hidden);
  assert.equal(message.textContent, '');
  assert.equal(live.textContent, '');
});

test('closing Folders restores the active action and disabled Locate yields focus to Close', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = setup(t, [song]);
  ui.select('Music', 'songs');
  fire(ui.firstRow());
  assert.equal(ui.action.hidden, false);
  fire(ui.folders);
  assert.ok(ui.action.hidden && !ui.banner.hidden);
  const close = find(ui.host, '.computer-folders-close');
  fire(close);
  t.mock.timers.tick(4999);
  assert.ok(!ui.action.hidden && !ui.banner.hidden);
  find(ui.host, '.computer-folder-locate').disabled = true;
  ui.action.focus();
  fire(ui.action);
  assert.ok(ui.doc.activeElement === close);
  assert.ok(ui.banner.hidden && ui.action.hidden);
});

test('a recycled virtual row and its Play button lose their flash before the timer elapses', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const items = Array.from({ length: 200 }, (_, i) => ({ ...song, id: String(i), title: 'Song ' + i }));
  const ui = setup(t, items, { favorites: items.map(entry => makeComputerItem(entry)) });
  ui.select('Favorites');
  const row = ui.firstRow();
  const index = row.dataset.index;
  fire(row);
  ui.checkAlert(row);
  ui.checkAlert(find(row, '.computer-row-play'));
  const viewport = find(ui.host, '.computer-table-scroll');
  viewport.scrollTop = 3600;
  fire(viewport, 'scroll');
  ui.flushFrame();
  assert.ok(row.isConnected);
  assert.notEqual(row.dataset.index, index);
  assert.ok(flashing(ui.banner) && !flashing(row) && !flashing(find(row, '.computer-row-play')));
});

function pendingOpen(t, items, options = {}) {
  const pending = Promise.withResolvers();
  let requested;
  const ui = setup(t, items, {
    ...options, available: true,
    play: (entries, index, opts) => playComputerEntries(entries, index, {
      ...opts, play: async (item, options) => {
        requested = item.id;
        await pending.promise;
        options.onSelectionRefusal({ message: offline, disconnected: true });
      },
    }),
  });
  async function refuse(entry) {
    assert.equal(requested, 'computer:' + entry.id);
    pending.resolve();
    await new Promise(resolve => setImmediate(resolve));
  }
  return { ...ui, refuse };
}

test('a pending refusal survives an availability rebuild of the same Session Playlist', async t => {
  const ui = pendingOpen(t, [song]);
  const play = button(ui.playlist(song.id), 'Play');
  fire(play);
  ui.library.disconnect();
  assert.ok(!play.isConnected);
  await ui.refuse(song);
  ui.checkAlert(ui.folders);
});

test('switching Session Playlists invalidates a pending refusal on the shared Play button', async t => {
  const other = { ...song, id: 'other', title: 'Other' };
  const ui = pendingOpen(t, [song, other]);
  const play = button(ui.playlist(song.id), 'Play');
  fire(play);
  const next = button(ui.playlist(other.id), 'Play');
  assert.ok(play === next && next.isConnected);
  await ui.refuse(song);
  assert.ok(ui.banner.hidden && !flashing(next));
});

for (const [action, change] of [
  ['Play', 'remove'], ['Shuffle', 'remove'], ['Shuffle', 'reorder'], ['Play', 'sort'],
  ['Play', 'add'], ['Shuffle', 'replace'], ['Play', 'swap duplicates'],
]) {
  test('Session Playlist discards a delayed ' + action + ' refusal after ' + change, async t => {
    const other = { ...song, id: 'other', title: 'Another' };
    // Keep Shuffle deterministic without changing the playlist's rendered order.
    const ui = pendingOpen(t, [song, other], { missingFiles: new Set([other.id]) });
    const header = ui.playlist(song.id, change === 'swap duplicates' ? song.id : other.id);
    const list = computerSessionPlaylists().at(-1);
    const control = button(header, action);
    fire(control);
    if (change === 'remove') removeComputerSessionPlaylistItem(list.id, list.items[0].key);
    else if (change === 'sort') fire(button(ui.host, 'Title'));
    else if (change === 'add') addComputerSessionPlaylistItems(list.id, [{ ref: song.id }]);
    else if (change === 'replace') addComputerSessionPlaylistItems(list.id, list.items, { replace: true });
    else moveComputerSessionPlaylistItem(list.id, 0, 1);
    assert.ok(control.isConnected && control === button(header, action));
    await ui.refuse(song);
    assert.ok(ui.banner.hidden && !flashing(control) && !flashing(ui.folders));
  });
}

test('unchanged Session Playlist order preserves pending Shuffle and its alert across missing status updates', async t => {
  const ui = pendingOpen(t, [song]);
  const shuffle = button(ui.playlist(song.id), 'Shuffle');
  fire(shuffle);
  ui.library.change({ missingFiles: new Set([song.id]) });
  await ui.refuse(song);
  ui.checkAlert(shuffle);
  ui.library.change({ missingFiles: new Set() });
  assert.ok(!ui.banner.hidden && ui.message.textContent === offline);
});

test('a sorted Session Playlist retains its play order and pending refusal across an availability rebuild', async t => {
  const other = { ...song, id: 'other', title: 'Another' };
  const ui = pendingOpen(t, [song, other]);
  const header = ui.playlist(song.id, other.id);
  fire(button(ui.host, 'Title'));
  fire(button(header, 'Play'));
  const first = ui.firstRow().dataset.rowIdentity;
  ui.library.disconnect();
  assert.equal(ui.firstRow().dataset.rowIdentity, first);
  await ui.refuse(other);
  ui.checkAlert(ui.folders);
});

function sortedSessionPlaylist(t) {
  const other = { ...song, id: 'other', title: 'Another' };
  const play = t.mock.fn();
  const ui = setup(t, [song, other], {
    available: true,
    play: (entries, index, opts) => playComputerEntries(entries, index, { ...opts, play }),
  });
  const shuffle = button(ui.playlist(song.id, other.id), 'Shuffle');
  fire(button(ui.host, 'Title'));
  return { ui, shuffle, play, other };
}

test('sorted Session Playlist keeps pending Shuffle feedback on availability changes but discards it on custom reorder', t => {
  const { ui, shuffle, play, other } = sortedSessionPlaylist(t);
  const list = computerSessionPlaylists().at(-1);
  const first = ui.firstRow().dataset.rowIdentity;
  const refusal = { message: offline, disconnected: true };

  fire(shuffle);
  ui.library.change({ missingFiles: new Set([other.id]) });
  assert.equal(ui.firstRow().dataset.rowIdentity, first);
  play.mock.calls[0].arguments[1].onSelectionRefusal(refusal);
  ui.checkAlert(shuffle);

  fire(shuffle);
  moveComputerSessionPlaylistItem(list.id, 0, 1);
  assert.deepEqual(list.items.map(item => item.ref), [other.id, song.id]);
  assert.equal(ui.firstRow().dataset.rowIdentity, first);
  play.mock.calls[1].arguments[1].onSelectionRefusal(refusal);
  assert.ok(ui.banner.hidden && !flashing(shuffle) && !flashing(ui.folders));
});

test('sorted Session Playlist Shuffle saves the displayed order for turning Shuffle off', t => {
  const { shuffle, play, other } = sortedSessionPlaylist(t);
  fire(shuffle);
  const { computerQueue } = play.mock.calls[0].arguments[1];
  assert.equal(computerQueue.shuffled, true);
  assert.deepEqual(computerQueue.originalEntries.map(entry => entry.id), [other.id, song.id]);
});

for (const change of ['switch', 'close', 'refresh']) {
  test('pending docked album refusal after ' + change, async t => {
    const other = { ...song, id: 'other', title: 'Other', album: 'Second', rel: 'Second/Other.flac' };
    const ui = pendingOpen(t, [song, other]);
    const layout = find(ui.host, '.computer-results-layout');
    layout.getBoundingClientRect = () => ({ width: 1200 });
    ui.select('Music', 'songs');
    ui.select('Music', 'albums');
    assert.ok(layout.classList.contains('has-docked-rail'));
    const panel = find(layout, '.computer-music-panel');
    const [first, second] = find(layout, '.computer-results').querySelectorAll('.computer-album-card');
    fire(first);
    assert.equal(panel.getAttribute('aria-label'), 'Songs in Record');
    fire(button(panel, 'Play'));
    if (change === 'switch') {
      fire(second);
      assert.equal(panel.getAttribute('aria-label'), 'Songs in Second');
    } else if (change === 'close') {
      fire(button(panel, 'Close'));
      assert.equal(panel.getAttribute('aria-label'), 'Music overview');
    } else {
      ui.library.disconnect();
    }
    await ui.refuse(song);
    if (change === 'refresh') ui.checkAlert(ui.folders);
    else assert.ok(ui.banner.hidden && !flashing(ui.folders));
  });
}

test('a pending Songs refusal skips the recycled row and the newly focused row', async t => {
  const items = Array.from({ length: 200 }, (_, i) => ({ ...song, id: String(i), title: 'Song ' + i }));
  const ui = pendingOpen(t, items);
  ui.select('Music', 'songs');
  const row = ui.firstRow();
  assert.equal(Number(row.dataset.index), 0);
  assert.equal(row.dataset.rowIdentity, items[0].id);
  fire(row, 'dblclick');
  const viewport = find(ui.host, '.computer-table-scroll');
  viewport.scrollTop = 3600;
  fire(viewport, 'scroll');
  ui.flushFrame();
  assert.ok(row.isConnected && Number(row.dataset.index) > 0);
  assert.notEqual(row.dataset.rowIdentity, items[0].id);
  const focused = walk(viewport).find(node => node.tagName === 'TR' && node !== row && node.dataset.index);
  focused.focus();
  await ui.refuse(items[0]);
  ui.checkAlert(ui.folders);
  assert.ok(!flashing(row) && !flashing(focused));
});

test('a rejected promise from the old screen cannot display a generic error after navigation', async t => {
  const request = Promise.withResolvers();
  const play = t.mock.fn(() => request.promise);
  const ui = setup(t, [song], { available: true, play });
  ui.select('Music', 'songs');
  fire(ui.firstRow());
  assert.deepEqual(play.mock.calls[0].arguments, [[song], 0, undefined]);
  ui.select('Music', 'albums');
  request.reject(new Error('late error'));
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(ui.banner.hidden);
  assert.equal(ui.message.textContent, '');
});

for (const change of ['another attempt', 'navigation', 'destroy']) {
  test('a delayed selection callback is ignored after ' + change, async t => {
    const pending = Promise.withResolvers();
    const other = { ...song, id: 'second', title: 'Second', missing: true };
    const ui = setup(t, [song, other], { available: true, play: (entries, index, opts) => playComputerEntries(entries, index, {
      ...opts, play: async (_item, options) => {
        await pending.promise;
        options.onSelectionRefusal({ message: offline, disconnected: true });
      },
    }) });
    ui.select('Music', 'songs');
    const rows = walk(ui.host).filter(node => node.tagName === 'TR' && find(node, '.computer-cell-wrap'));
    const row = rows.find(node => !node.title);
    const second = rows.find(node => node !== row);
    fire(row);
    if (change === 'another attempt') fire(second);
    else if (change === 'destroy') ui.destroy();
    else ui.select('Music', 'albums');
    pending.resolve();
    await new Promise(resolve => setImmediate(resolve));
    if (change === 'another attempt') ui.checkAlert(second, missing);
    else assert.ok(ui.banner.hidden && !ui.message.textContent);
    assert.ok(!flashing(row));
  });
}

function mockStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
}

function savedProgress(t, entry = book) {
  mockStorage(t);
  rememberPartResume('computer:' + entry.id, 'file', 80, partResumeGeneration());
}

test('a duration refresh keeps the pending audiobook Resume refusal on the same book', async t => {
  savedProgress(t);
  const ui = pendingOpen(t, [book], { currentItem: makeComputerItem(book) });
  ui.select('Audiobooks', 'books');
  fire(ui.firstCard());
  const resume = find(ui.host, '.computer-book-play');
  resume.focus();
  fire(resume);
  assert.ok(resume.hidden);
  ui.library.change({ items: [{ ...book, duration: book.duration + 20 }] });
  assert.ok(!resume.isConnected && ui.banner.hidden);
  await ui.refuse(book);
  ui.checkAlert(ui.folders);
  assert.equal(find(ui.host, '.computer-book-play').textContent, 'Resume 1:20');
});

for (const change of ['switch', 'close', 'disappear during an availability and catalog refresh']) {
  test('a pending movie refusal is ignored after details ' + change, async t => {
    const other = { ...movie, id: 'other', title: 'Other', rel: 'Movies/Other.mp4' };
    const ui = pendingOpen(t, [movie, other]);
    ui.select('Videos', 'movies');
    const cards = find(ui.host, '.computer-results').querySelectorAll('.computer-album-card');
    const card = title => cards.find(node => find(node, '.computer-card-title').textContent === title);
    fire(card(movie.title));
    const side = find(ui.host, '.computer-movie-side');
    const play = button(side, 'Play from the beginning');
    fire(play);
    if (change === 'switch') {
      fire(card(other.title));
      assert.equal(find(side, '.computer-detail-title').textContent, other.title);
    } else if (change === 'close') fire(button(side, 'Back'));
    else {
      const [drive] = ui.library.getComputerLibrary().folders;
      ui.library.change({ items: [other], folders: [{ ...drive, available: false }] });
      const overview = find(ui.host, '.computer-movie-side');
      assert.ok(find(overview, '.computer-rail-overview'));
      assert.ok(!button(overview, 'Play from the beginning'));
    }
    assert.ok(!play.isConnected);
    await ui.refuse(movie);
    assert.ok(ui.banner.hidden && !walk(ui.host).some(flashing));
  });
}

test('changing Songs search results invalidates a pending refusal on the reused screen', async t => {
  const other = { ...song, id: 'zebra', title: 'Zebra', rel: 'Record/Zebra.flac' };
  const ui = pendingOpen(t, [song, other]);
  ui.select('Music', 'songs');
  fire(ui.firstRow());
  const search = named(ui.host, 'Search music');
  search.value = other.title;
  fire(search, 'input');
  assert.equal(ui.firstRow().dataset.rowIdentity, other.id);
  await ui.refuse(song);
  assert.ok(ui.banner.hidden && !flashing(ui.firstRow()));
  fire(button(ui.host, 'Clear search'));
});

for (const change of ['query', 'list', 'availability']) {
  test('pending Favorites Play all after a change to ' + change, async t => {
    const other = { ...song, id: 'zebra', title: 'Zebra', rel: 'Record/Zebra.flac' };
    if (change === 'list') {
      mockStorage(t);
      localStorage.setItem(STORAGE_KEYS.favoriteGroups, JSON.stringify({ version: 1, groups: [{ id: 'g', name: 'Group' }] }));
      localStorage.setItem(COMPUTER_FAVORITE_GROUPS_KEY, JSON.stringify({ version: 1, assign: { 'computer:zebra': 'g' } }));
    }
    const ui = pendingOpen(t, [song, other], { favorites: [song, other].map(makeComputerItem) });
    ui.select('Favorites');
    const play = button(ui.host, 'Play all');
    assert.equal(ui.firstRow().dataset.rowIdentity, song.id);
    fire(play);
    if (change === 'availability') ui.library.disconnect();
    else {
      const filter = named(ui.host, change === 'query' ? 'Search favorites' : 'Filter favorites by list');
      filter.value = change === 'query' ? other.title : 'g';
      fire(filter, change === 'query' ? 'input' : 'change');
      assert.equal(ui.firstRow().dataset.rowIdentity, other.id);
    }
    assert.ok(play === button(ui.host, 'Play all'));
    await ui.refuse(song);
    if (change === 'availability') ui.checkAlert(play);
    else assert.ok(ui.banner.hidden && !flashing(play));
    if (change === 'query') fire(button(ui.host, 'Clear search'));
  });
}

for (const change of ['membership', 'availability']) {
  test('pending Favorites Play all in the same list after a change to ' + change, async t => {
    mockStorage(t);
    const other = { ...song, id: 'zebra', title: 'Zebra', rel: 'Record/Zebra.flac' };
    const assign = { 'computer:song': 'g', 'computer:zebra': 'g' };
    localStorage.setItem(STORAGE_KEYS.favoriteGroups, JSON.stringify({ version: 1, groups: [{ id: 'g', name: 'Group' }] }));
    localStorage.setItem(COMPUTER_FAVORITE_GROUPS_KEY, JSON.stringify({ version: 1, assign }));
    const ui = pendingOpen(t, [song, other], { favorites: [song, other].map(makeComputerItem) });
    ui.select('Favorites');
    const filter = named(ui.host, 'Filter favorites by list');
    filter.value = 'g';
    fire(filter, 'change');
    const play = button(ui.host, 'Play all');
    assert.equal(ui.firstRow().dataset.rowIdentity, song.id);
    fire(play);
    if (change === 'membership') {
      delete assign['computer:song'];
      localStorage.setItem(COMPUTER_FAVORITE_GROUPS_KEY, JSON.stringify({ version: 1, assign }));
      emit(FAVORITE_GROUPS_EVENT);
      assert.equal(ui.firstRow().dataset.rowIdentity, other.id);
    } else ui.library.disconnect();
    assert.equal(filter.value, 'g');
    assert.ok(play === button(ui.host, 'Play all'));
    await ui.refuse(song);
    if (change === 'availability') ui.checkAlert(play);
    else assert.ok(ui.banner.hidden && !flashing(play));
  });
}

test('Movie Details restores Add to playlist when another drive disconnects and rebuilds the view', t => {
  const ui = setup(t, [movie], { available: true });
  ui.select('Videos', 'movies');
  fire(ui.firstCard());
  const control = () => button(find(ui.host, '.computer-movie-side'), 'Add to playlist');
  const original = control();
  original.focus();
  const { folders } = ui.library.getComputerLibrary();
  ui.library.change({ folders: [...folders, { id: 'other', path: 'F:\\Other', available: false }] });
  assert.ok(!original.isConnected && control().isConnected && ui.doc.activeElement === control());
});

for (const action of ['Play from the beginning', 'Resume', 'Add to playlist', 'EQ', 'Back']) {
  test('a metadata refresh keeps focus on Movie Details ' + action, t => {
    savedProgress(t, movie);
    const ui = setup(t, [movie], { available: true });
    ui.select('Videos', 'movies');
    fire(ui.firstCard());
    const side = find(ui.host, '.computer-movie-side');
    const control = () => action === 'Resume' ? find(side, '.computer-video-resume') : button(side, action);
    const original = control();
    original.focus();
    ui.library.change({ items: [{ ...movie, duration: movie.duration + 15 }] });
    assert.ok(!original.isConnected && control().isConnected && ui.doc.activeElement === control());
  });
}

function checkDetailFocus(ui, entry, control, { persistent = false } = {}) {
  const original = control();
  assert.ok(original && original.isConnected && !original.hidden && !original.disabled, 'expected an enabled control');
  original.focus();
  const refreshes = [
    ['availability', () => ui.library.disconnect()],
    ['metadata', () => ui.library.change({ items: [{ ...entry, duration: entry.duration + 15 }] })],
  ];
  for (const [reason, refresh] of refreshes) {
    const previous = ui.doc.activeElement;
    refresh();
    const current = control();
    // Folder metadata can update the file list in place while retaining its header.
    if (!persistent && reason === 'availability') assert.ok(!previous.isConnected, 'availability should rebuild the control');
    assert.ok(current?.isConnected && !current.hidden && !current.disabled && ui.doc.activeElement === current,
      reason + ' should restore the focused control');
    assert.equal(current.dataset.bookmarkId, original.dataset.bookmarkId);
  }
}

for (const [kind, view, entry, actions] of [
  ['Videos', 'shows', episode, ['Back', 'Play all', 'Shuffle', 'Star', 'EQ']],
  ['Audiobooks', 'books', book, ['Back', 'Resume', 'Play from start', 'Add bookmark', 'Media', 'Notes', 'Star', 'EQ', 'Bookmark', 'Remove bookmark']],
  ['Music', 'albums', song, ['Back', 'Play', 'Shuffle', 'Star', 'EQ']],
  ['Music', 'artists', song, ['Back', 'Play all', 'Shuffle', 'Star', 'EQ']],
  ['Videos', 'folders', movie, ['Back', 'Play folder', 'Shuffle', 'Star', 'EQ', 'Rename']],
]) {
  for (const action of actions) {
    test('the ' + view + ' detail page keeps ' + action + ' focus across availability and metadata refreshes', t => {
      if (entry === book) savedProgress(t);
      const ui = setup(t, [entry], { available: true });
      ui.select(kind, view);
      if (kind === 'Music') {
        // A search in the narrow layout opens a full page instead of the rail.
        const search = named(ui.host, 'Search music');
        search.value = entry.artist;
        fire(search, 'input');
      }
      fire(ui.firstCard());
      const page = () => find(find(ui.host, '.computer-results'), '.computer-album-page');
      if (action === 'Bookmark' || action === 'Remove bookmark') fire(find(page(), '.computer-book-add-bookmark'));
      const selector = {
        Star: '.computer-star', Resume: '.computer-book-play', 'Play from start': '.computer-book-from-start',
        'Add bookmark': '.computer-book-add-bookmark', Bookmark: '.computer-book-bookmark',
        'Remove bookmark': '.computer-book-bookmark-remove',
      }[action];
      checkDetailFocus(ui, entry, () => selector ? find(page(), selector) : button(page(), action));
    });
  }
}

for (const action of ['sort-select', 'sort-dir']) {
  test('Show thumbnail ' + action + ' keeps focus across availability and metadata refreshes', t => {
    const ui = setup(t, [episode], { available: true });
    ui.select('Videos', 'shows');
    fire(ui.firstCard());
    ui.layout('grid');
    const select = find(ui.host, '.computer-file-sort-select');
    select.value = '1';
    fire(select, 'change');
    checkDetailFocus(ui, episode, () => find(ui.host, '.computer-file-' + action));
  });
}

test('refreshing a Show leaves focus in search after the user leaves the header', t => {
  const ui = setup(t, [episode], { available: true });
  ui.select('Videos', 'shows');
  fire(ui.firstCard());
  button(ui.host, 'Play all').focus();
  const search = named(ui.host, 'Search videos');
  search.focus();
  ui.library.disconnect();
  assert.ok(ui.doc.activeElement === search);
  ui.library.change({ items: [{ ...episode, duration: 120 }] });
  assert.ok(ui.doc.activeElement === search);
});

for (const action of ['Play folder', 'Shuffle', 'Star', 'EQ', 'A\u2013Z', 'Year', 'Custom', 'Expand', 'Rescan', 'Close']) {
  test('docked Folder Songs keeps ' + action + ' focus across availability and metadata refreshes', t => {
    const entry = { ...song, rel: 'Record/Disc/Song.flac' };
    const ui = setup(t, [entry], { available: true });
    const layout = find(ui.host, '.computer-results-layout');
    layout.getBoundingClientRect = () => ({ width: 1200 });
    ui.select('Music', 'songs');
    ui.select('Music', 'folders');
    fire(ui.firstCard());
    const panel = find(layout, '.computer-music-panel');
    const selector = { Star: '.computer-star', Expand: '.computer-tree-expand' }[action];
    checkDetailFocus(ui, entry, () => selector ? find(panel, selector) : button(panel, action),
      { persistent: ['Expand', 'Rescan', 'Close'].includes(action) });
  });
}

function dockAlbum(ui) {
  const layout = find(ui.host, '.computer-results-layout');
  layout.getBoundingClientRect = () => ({ width: 1200 });
  ui.select('Music', 'songs');
  ui.select('Music', 'albums');
  assert.ok(layout.classList.contains('has-docked-rail'));
  fire(ui.firstCard());
  return find(layout, '.computer-music-panel');
}

for (const action of ['Play', 'Shuffle', 'Favorites star', 'EQ']) {
  test('an availability refresh keeps focus on docked Album ' + action, t => {
    const ui = setup(t, [song], { available: true });
    const panel = dockAlbum(ui);
    const hero = () => find(panel, '.computer-album-hero');
    const control = () => action === 'Favorites star' ? find(hero(), '.computer-star') : button(hero(), action);
    const original = control();
    original.focus();
    ui.library.disconnect();
    const rebuilt = control();
    assert.ok(!original.isConnected && rebuilt.isConnected && ui.doc.activeElement === rebuilt);
  });
}

for (const [kind, view, item, grid] of [
  ['Music', 'songs', song, false], ['Music', 'songs', song, true],
  ['Videos', 'videos', movie, false], ['Videos', 'videos', movie, true],
  ['Music', 'albums', song, false], ['Videos', 'movies', movie, true],
  ['Audiobooks', 'books', book, false], ['Videos', 'shows', episode, false],
  ['Videos', 'folders', movie, false],
]) {
  test(view + (grid ? ' grid' : ' table') + ' updates missing status without restarting the refusal timer', t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let attempts = 0;
    const ui = setup(t, [item], { available: true, play: (entries, index, opts) => playComputerEntries(entries, index, {
      ...opts, play: (_item, options) => {
        attempts++;
        options.onSelectionRefusal({ message: missing });
      },
    }) });
    if (view === 'albums') dockAlbum(ui);
    else {
      ui.select(kind, view);
      if (grid && view !== 'movies') ui.layout('grid');
      if (['books', 'shows', 'folders'].includes(view)) fire(ui.firstCard());
    }
    const target = grid ? ui.firstCard : ui.firstRow;
    const activate = () => fire(target(), view === 'movies' ? 'dblclick' : 'click');
    assert.ok(!target().classList.contains('has-error'));
    activate();
    assert.equal(ui.message.textContent, missing);
    t.mock.timers.tick(600);
    ui.library.change({ missingFiles: new Set([item.id]) });
    assert.ok(target().classList.contains('has-error'));
    assert.equal(target().title, 'The file is no longer there.');
    t.mock.timers.tick(4399);
    assert.ok(!ui.banner.hidden && ui.message.textContent === missing);
    t.mock.timers.tick(1);
    assert.ok(ui.banner.hidden);
    activate();
    ui.checkAlert(target(), missing);
    assert.equal(attempts, 1);
    ui.library.change({ missingFiles: new Set() });
    assert.ok(!target().classList.contains('has-error'));
  });
}

for (const state of ['offline', 'missing', 'backend refusal']) {
  test('paused audiobook Resume keeps focus and progress after ' + state, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    savedProgress(t);
    const pending = Promise.withResolvers();
    const ui = setup(t, [book], {
      available: state !== 'offline', currentItem: makeComputerItem(book),
      missingFiles: new Set(state === 'missing' ? [book.id] : []),
      play: state === 'backend refusal' ? (entries, index, opts) => playComputerEntries(entries, index, {
        ...opts, play: async (_item, options) => {
          await pending.promise;
          options.onSelectionRefusal({ message: offline, disconnected: true });
        },
      }) : undefined,
    });
    ui.select('Audiobooks', 'books');
    fire(ui.firstCard());
    const resume = find(ui.host, '.computer-book-play');
    assert.equal(resume.textContent, 'Resume 1:20');
    assert.equal(resume.hidden, false);
    resume.focus();
    const add = find(ui.host, '.computer-book-add-bookmark');
    const start = find(ui.host, '.computer-book-from-start');
    const focusAdd = t.mock.method(add, 'focus');
    const focusStart = t.mock.method(start, 'focus');
    fire(resume);
    if (state === 'backend refusal') {
      assert.equal(resume.hidden, true);
      pending.resolve();
      await new Promise(resolve => setImmediate(resolve));
    } else {
      assert.equal(focusAdd.mock.callCount() + focusStart.mock.callCount(), 0);
    }
    assert.equal(resume.hidden, false);
    assert.ok(ui.doc.activeElement === resume);
    ui.checkAlert(resume, state === 'missing' ? missing : offline);
    if (state !== 'backend refusal') {
      fire(add);
      const go = find(ui.host, '.computer-book-bookmark');
      fire(go);
      ui.checkAlert(go, state === 'missing' ? missing : offline);
      fire(start);
      ui.checkAlert(start, state === 'missing' ? missing : offline);
    }
  });
}

for (const timing of ['before', 'after']) {
  test('paused audiobook restores Resume when availability changes ' + timing + ' the refusal', async t => {
    savedProgress(t);
    const ui = pendingOpen(t, [book], { currentItem: makeComputerItem(book) });
    ui.select('Audiobooks', 'books');
    fire(ui.firstCard());
    const resume = find(ui.host, '.computer-book-play');
    resume.focus();
    fire(resume);
    assert.ok(resume.hidden);
    if (timing === 'before') ui.library.disconnect();
    await ui.refuse(book);
    if (timing === 'after') ui.library.disconnect();
    const rebuilt = find(ui.host, '.computer-book-play');
    assert.ok(!resume.isConnected && rebuilt.isConnected && !rebuilt.hidden);
    assert.equal(rebuilt.textContent, 'Resume 1:20');
    assert.ok(ui.doc.activeElement === rebuilt);
    ui.checkAlert(ui.folders);
  });
}

for (const action of ['Play from start', 'bookmark', 'Play from the beginning']) {
  test('availability rebuild restores focus to ' + action, t => {
    const isMovie = action === 'Play from the beginning';
    const entry = isMovie ? movie : book;
    savedProgress(t, entry);
    const ui = setup(t, [entry], { available: true });
    if (isMovie) ui.select('Videos', 'movies');
    else ui.select('Audiobooks', 'books');
    fire(ui.firstCard());
    if (action === 'bookmark') fire(find(ui.host, '.computer-book-add-bookmark'));
    const control = () => action === 'bookmark' ? find(ui.host, '.computer-book-bookmark')
      : isMovie ? button(ui.host, action) : named(ui.host, action);
    const original = control();
    original.focus();
    ui.library.disconnect();
    const rebuilt = control();
    assert.ok(!original.isConnected && rebuilt.isConnected && ui.doc.activeElement === rebuilt);
    if (action === 'bookmark') assert.equal(rebuilt.dataset.bookmarkId, original.dataset.bookmarkId);
  });
}

for (const view of ['details', 'poster', 'table', 'grid']) {
  test('video Resume flashes the activated button in ' + view, async t => {
    savedProgress(t, movie);
    const ui = pendingOpen(t, [movie]);
    ui.select('Videos', ['details', 'poster'].includes(view) ? 'movies' : 'videos');
    if (view === 'grid') ui.layout('grid');
    if (view === 'details') fire(ui.firstCard());
    const parent = view === 'details' ? find(ui.host, '.computer-movie-side')
      : view === 'table' ? ui.firstRow() : ui.firstCard().parentElement;
    const resume = find(parent, '.computer-video-resume');
    const other = view === 'details' ? button(parent, 'Play from the beginning')
      : view === 'table' ? parent : ui.firstCard();
    resume.focus();
    fire(resume);
    await ui.refuse(movie);
    ui.checkAlert(resume);
    assert.ok(!flashing(other));
    if (view === 'details') {
      ui.library.disconnect();
      const rebuilt = find(find(ui.host, '.computer-movie-side'), '.computer-video-resume');
      assert.ok(!resume.isConnected && rebuilt?.isConnected && ui.doc.activeElement === rebuilt);
    }
  });
}

test('a mixed-drive audiobook omits the badge but its offline file still flashes', t => {
  const first = { ...book, title: 'Part 1', track: 1, chapters: [] };
  const second = { ...first, title: 'Part 2', track: 2, folder: 'connected', id: 'second' };
  const ui = setup(t, [first, second]);
  ui.select('Audiobooks', 'books');
  fire(ui.firstCard());
  const rows = walk(ui.host).filter(node => node.tagName === 'TR' && find(node, '.computer-cell-wrap'));
  assert.equal(rows.length, 2);
  assert.ok(!find(ui.host, '.computer-offline-badge'));
  const row = rows.find(node => node.title === 'The folder is not connected.');
  fire(row);
  ui.checkAlert(row);
});

// The catalog normally groups albums and directories by drive. Exercise a
// mixed availability predicate directly on the detail views as well.
for (const type of ['album', 'folder']) {
  test(type + ' distinguishes one offline track from an entirely disconnected collection', t => {
    const ui = setup(t, [song]);
    const songs = [{ ...song, rel: 'First.flac' }, { ...song, id: 'second', rel: 'Second.flac' }];
    for (const all of [false, true]) {
      const host = ui.doc.createElement('div');
      ui.doc.body.append(host);
      const options = {
        kind: 'music', currentId: () => null, technical: () => false, onBack() {}, empty: () => '',
        offline: entry => all || entry?.id === song.id, onOffline: t.mock.fn(), loadImage: async () => {},
      };
      const tree = folderTree([{ id: 'drive', path: 'Media', available: !all }], songs);
      const view = type === 'album' ? mountAlbumPage(host, albumsOf(songs)[0], options)
        : mountFolderBrowser(host, tree, tree.roots[0], options);
      assert.equal(Boolean(find(host, '.computer-offline-badge')), all);
      const row = walk(host).find(node => node.tagName === 'TR' && node.title === 'The folder is not connected.');
      fire(row);
      assert.ok(options.onOffline.mock.calls[0].arguments[0] === row);
      view.destroy();
      host.remove();
    }
  });
}

test('feedback styles cover reduced motion, forced colors and light themes', () => {
  const css = file => readFileSync(new URL('../src/styles/' + file + '.css', import.meta.url), 'utf8');
  const computer = css('computer');
  const base = css('base');
  assert.match(computer, /\.computer-play-error\[hidden\]\s*\{\s*display: none/);
  assert.match(computer, /\.computer-play-error\s*\{[^}]*border-inline-start: 3px solid var\(--danger\)/);
  assert.match(computer, /\.computer-offline-badge\s*\{[^}]*border-radius: 999px/);
  for (const target of ['tr', '.computer-album-card', '.btn', '.computer-video-resume', '.computer-play-error', '.computer-folders-btn.has-offline']) {
    assert.ok(computer.includes(target + '.is-play-rejected'));
  }
  assert.match(computer, /@keyframes computer-reject-flash/);
  assert.match(computer, /prefers-reduced-motion: reduce\)\s*\{[^}]*\.is-play-rejected[^}]*animation: none/);
  const forced = computer.match(/@media \(forced-colors: active\) \{[^]*?\n\}/g)
    .find(rule => rule.includes('.is-play-rejected'));
  assert.match(forced, /\.is-play-rejected,\s*\.computer-root tr\.is-play-rejected td\s*\{[^}]*background-color: Mark\b[^}]*color: MarkText\b[^}]*border-color: Highlight/);
  assert.doesNotMatch(forced, /outline(?:-offset)?:/);
  assert.match(base, /\.player-source\.is-alert\s*\{[^}]*color: #ff7878;[^}]*font-weight: 600/);
  assert.match(base, /data-theme='light'\] \.player-source\.is-alert\s*\{ color: #ae2424;/);
  assert.match(base, /\.sr-only\s*\{[^}]*position: absolute/);
  assert.match(base, /forced-colors: active\)\s*\{\s*\.player-source\.is-alert/);
  for (const file of [base, computer]) assert.match(file, /data-theme='light'\] \.(computer-play-error|player-source\.is-alert)/);
});
