import test from 'node:test';
import assert from 'node:assert/strict';

import { FakeElement } from './helpers/fake-dom.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import {
  STATION_IMAGE_MAX_BYTES, applyStationImageList, isStationImageSource, loadStationImages,
  packPictureKeys, playlistCoverSourceFor, playlistCoverSourceForId, playlistCoverStationId,
  prepareStationPictureKey, stationImageProblems, warmPlaylistCoverKeys,
} from '../src/lib/station-images.js';
import {
  PICTURE_TOO_LARGE_TEXT, STATION_IMAGE_REMOVE_ROUTE, STATION_IMAGE_SAVE_ROUTE,
  removePlaylistCover, savePlaylistCover,
} from '../src/lib/station-image-files.js';
import {
  STATION_IMAGE_CLASS, artworkSourceFor, loadArtworkImage, resolveArtworkRelay,
} from '../src/lib/artwork.js';
import { loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { getState } from '../src/lib/state.js';
import { buildShell } from '../src/modes/library/shell.js';
import { selectSource } from '../src/modes/library/sidebar.js';
import { clearPersonalControls, syncPersonalControls } from '../src/modes/library/personal-controls.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { view } from '../src/modes/library/state.js';

const RELAY = '/api/v1/assets/opaque_token_long_enough';
const hexId = (ch) => String(ch).repeat(32).slice(0, 32);
const entry = (key, ch, v = 'abc123', file = `${key}.png`) => ({ key, id: hexId(ch), v, file });
const imgSource = (ch, v = 'abc123') => `station-image:${hexId(ch)}:${v}`;

class Element extends FakeElement {
  set innerHTML(_value) { this.children = []; }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  replaceChildren(...children) { this.children = [...children]; }
  click() { this.clicked = (this.clicked || 0) + 1; this.dispatchEvent(new Event('click')); }
  focus() { this.focused = true; }
}

class ImageDouble extends EventTarget {
  isConnected = true;
  naturalWidth = 0;
  complete = false;
  url = '';
  classList = new FakeElement().classList;
  get src() { return this.url; }
  set src(value) { this.url = value; }
  getAttribute(name) { return name === 'src' ? this.url || null : null; }
  removeAttribute(name) { if (name === 'src') this.url = ''; }
}

function fakeFile(name, bytes = [0x89, 0x50, 0x4e, 0x47], type = 'image/png') {
  const data = new Uint8Array(bytes);
  return {
    name,
    type,
    size: data.byteLength,
    arrayBuffer: async () => data.buffer.slice(0),
  };
}

function samplePlaylists(...lists) {
  return loadPlaylists(async () => ({
    playlists: lists.map((list) => ({
      id: list.id,
      name: list.name,
      items: list.items || [],
    })),
  }), { refresh: true });
}

test.beforeEach(async () => {
  resetControlSession();
  applyStationImageList({ images: [] });
  await resetPlaylistCacheForTests();
});

test('priority order: station image > relay thumbnail > pending tvg-logo > playlist cover > initials', async () => {
  const playlistId = 'pl-pluto-vod';
  const coverScopedId = playlistCoverStationId(playlistId);
  assert.equal(coverScopedId, 'playlist-cover:pl-pluto-vod');
  const coverKey = await prepareStationPictureKey(coverScopedId);
  const itemScopedKey = await prepareStationPictureKey('pl:movie-1');

  applyStationImageList({
    folder: 'D:\\data\\station-images',
    images: [entry(coverKey, 'a'), entry(itemScopedKey, 'b')],
  });

  // 1. Individual custom station picture wins over everything (relay + playlist cover).
  const withOwnPicture = {
    id: 'pl:movie-1',
    source: 'playlist',
    title: 'Movie One',
    thumbnail: RELAY,
    _extra: { playlistId, artworkUrl: 'https://example.com/logo.png' },
  };
  assert.equal(artworkSourceFor(withOwnPicture), imgSource('b'));

  // 2. Item's own relay thumbnail wins over playlist cover.
  const withRelay = {
    id: 'pl:movie-2',
    source: 'playlist',
    title: 'Movie Two',
    thumbnail: RELAY,
    _extra: { playlistId },
  };
  assert.equal(artworkSourceFor(withRelay), RELAY);

  // 3. Unregistered tvg-logo is NOT overridden before resolution, and falls back to playlist cover if refused.
  const withTvgLogo = {
    id: 'pl:movie-3',
    source: 'playlist',
    title: 'Movie Three',
    thumbnail: '',
    _extra: { playlistId, artworkUrl: 'https://example.com/broken-logo.png' },
  };
  assert.equal(artworkSourceFor(withTvgLogo), '');
  await resolveArtworkRelay(withTvgLogo, {
    registerAssetImpl: async () => {
      const error = new Error('Refused');
      error.name = 'ControlApiError';
      error.status = 403;
      error.code = 'CATALOG_TARGET_REJECTED';
      throw error;
    },
    retry: { attempts: 1, baseMs: 0 },
  });
  assert.equal(artworkSourceFor(withTvgLogo), imgSource('a'));

  // 4. Item with no own picture and no tvg-logo immediately uses playlist cover.
  const plainMovie = {
    id: 'pl:movie-4',
    source: 'playlist',
    title: 'Movie Four',
    thumbnail: '',
    _extra: { playlistId },
  };
  assert.equal(artworkSourceFor(plainMovie), imgSource('a'));
  assert.equal(isStationImageSource(artworkSourceFor(plainMovie)), true);

  // 5. Explicit hidden item never leaks playlist cover.
  assert.equal(artworkSourceFor({ ...plainMovie, __contentHidden: true }), '');

  // 6. Item from a playlist without cover falls back to initials ('').
  const otherPlaylistItem = {
    id: 'pl:other-1',
    source: 'playlist',
    title: 'Other Movie',
    thumbnail: '',
    _extra: { playlistId: 'pl-without-cover' },
  };
  assert.equal(artworkSourceFor(otherPlaylistItem), '');
});

test('starred favorite from a playlist inherits playlist cover via item id lookup', async () => {
  const playlistId = 'pl-vod-1';
  await samplePlaylists({
    id: playlistId,
    name: 'Pluto VOD',
    items: [{ id: 'pl:vod-42', source: 'playlist', title: 'Action Movie', type: 'tv', stream_url: 'https://example.com/vod.m3u8' }],
  });
  const coverKey = await prepareStationPictureKey(playlistCoverStationId(playlistId));
  applyStationImageList({
    folder: 'D:\\data\\station-images',
    images: [entry(coverKey, 'c')],
  });

  // Favorite object without _extra.playlistId still resolves through getPlaylistItems().
  const favoriteItem = { id: 'pl:vod-42', source: 'playlist', title: 'Action Movie', type: 'tv', thumbnail: '' };
  assert.equal(playlistCoverSourceFor(favoriteItem), imgSource('c'));
  assert.equal(artworkSourceFor(favoriteItem), imgSource('c'));
});

test('playlist cover loads through station-images route with STATION_IMAGE_CLASS fit', async () => {
  const coverKey = await prepareStationPictureKey(playlistCoverStationId('pl-fit'));
  applyStationImageList({ images: [entry(coverKey, 'd')] });
  const item = { id: 'pl:fit-1', source: 'playlist', title: 'Fit Test', _extra: { playlistId: 'pl-fit' } };
  const source = artworkSourceFor(item);
  assert.equal(source, imgSource('d'));

  const fetchImpl = async (url) => {
    if (url === '/api/v1/session') {
      return new Response(JSON.stringify({ ok: true, data: { token: 'T'.repeat(64) } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/png' } });
  };
  const image = new ImageDouble();
  const loading = loadArtworkImage(image, source, { fetchImpl, attempts: 1, imageTimeoutMs: 500 });
  for (let i = 0; i < 20 && !image.url; i += 1) await new Promise((resolve) => setImmediate(resolve));
  image.naturalWidth = 120;
  image.dispatchEvent(new Event('load'));
  await loading;
  assert.equal(image.classList.contains(STATION_IMAGE_CLASS), true);
});

test('warmScopedStationKeys and warmPlaylistCoverKeys pre-warm covers, and problems/packs ignore scoped keys', async () => {
  const playlistId = 'pl-warm-1';
  await samplePlaylists({
    id: playlistId,
    name: 'Warm Playlist',
    items: [{ id: 'pl:warm-item', source: 'playlist', title: 'Warm Movie', type: 'tv', stream_url: 'https://example.com/a.m3u8' }],
  });
  const coverKey = await prepareStationPictureKey(playlistCoverStationId(playlistId));
  await loadStationImages({
    request: async () => ({
      folder: 'D:\\data\\station-images',
      exists: true,
      version: 'v1',
      images: [entry(coverKey, 'e')],
    }),
  });
  assert.equal(playlistCoverSourceForId(playlistId), imgSource('e'));
  assert.deepEqual(stationImageProblems({ titles: ['Warm Movie'] }), { lines: [], more: 0 });
  assert.deepEqual(packPictureKeys(), {});

  // Late-loaded playlist warms its cover key via warmPlaylistCoverKeys.
  const lateId = 'pl-warm-late';
  const lateKey = await prepareStationPictureKey(playlistCoverStationId(lateId));
  applyStationImageList({ images: [entry(coverKey, 'e'), entry(lateKey, 'f')] });
  await warmPlaylistCoverKeys([{ id: lateId, name: 'Late', items: [] }]);
  assert.equal(playlistCoverSourceForId(lateId), imgSource('f'));
});

test('savePlaylistCover and removePlaylistCover validate inputs and reuse station-images routes', async () => {
  const playlist = { id: 'pl-save', name: 'Pluto VOD' };
  const tooBig = { name: 'huge.png', type: 'image/png', size: STATION_IMAGE_MAX_BYTES + 1, arrayBuffer: async () => new ArrayBuffer(0) };
  assert.deepEqual(await savePlaylistCover(playlist, tooBig), { ok: false, text: PICTURE_TOO_LARGE_TEXT });

  const calls = [];
  const coverKey = await prepareStationPictureKey(playlistCoverStationId(playlist.id));
  const saved = await savePlaylistCover(playlist, fakeFile('pluto.png'), {
    request: async (route, options) => {
      calls.push({ route, body: options.body });
      if (options.body.preview) return { files: [] };
      return { file: `${coverKey}.png`, key: coverKey, id: hexId('1') };
    },
    reload: async () => {
      applyStationImageList({ images: [entry(coverKey, '1')] });
    },
  });
  assert.equal(saved.ok, true);
  assert.match(saved.text, /Default cover saved for Pluto VOD\./);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].route, STATION_IMAGE_SAVE_ROUTE);
  assert.equal(calls[0].body.station_id, 'playlist-cover:pl-save');
  assert.equal(calls[0].body.preview, true);
  assert.equal(calls[1].body.station_id, 'playlist-cover:pl-save');
  assert.equal(playlistCoverSourceForId(playlist.id), imgSource('1'));

  const removeCalls = [];
  const removed = await removePlaylistCover(playlist, {
    request: async (route, options) => {
      removeCalls.push({ route, body: options.body });
      if (options.body.preview) return { files: [`${coverKey}.png`] };
      return { removed: 1 };
    },
    reload: async () => {
      applyStationImageList({ images: [] });
    },
  });
  assert.equal(removed.ok, true);
  assert.match(removed.text, /Default cover cleared for Pluto VOD\./);
  assert.equal(removeCalls.length, 2);
  assert.equal(removeCalls[0].route, STATION_IMAGE_REMOVE_ROUTE);
  assert.equal(removeCalls[0].body.id, hexId('1'));
  assert.deepEqual(removeCalls[1].body.files, [`${coverKey}.png`]);
  assert.equal(playlistCoverSourceForId(playlist.id), '');
});

test('Cover and Clear cover toolbar buttons track playlist selection, cover state, save, drop, clear, and playlist removal', async () => {
  const oldDocument = globalThis.document;
  const oldObserver = globalThis.IntersectionObserver;
  const oldFetch = globalThis.fetch;
  const oldConfirm = globalThis.confirm;
  const oldUi = { ...ui };
  const oldSource = view.activeSource;
  const oldPlaylistId = view.playlistId;
  const oldFavorites = getState().favorites;
  const oldFilters = { ...view.personalFilters };
  const oldObserverRef = view.infiniteObserver;

  try {
    globalThis.document = {
      createElement: (tag) => new Element('', tag),
      createDocumentFragment: () => new Element('', 'fragment'),
    };
    globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
    getState().favorites = [];
    view.activeSource = 'playlists';
    view.playlistId = '';
    view.personalFilters.playlists = { query: '', type: [] };

    const pl1Key = await prepareStationPictureKey(playlistCoverStationId('pl-one'));
    const pl2Key = await prepareStationPictureKey(playlistCoverStationId('pl-two'));
    const serverCovers = new Map();
    const serverRequests = [];
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/api/v1/session') {
        return new Response(JSON.stringify({ ok: true, data: { token: 'T'.repeat(64) } }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      const body = options.body ? JSON.parse(options.body) : null;
      serverRequests.push({ url, body });
      if (url === '/api/v1/station-images') {
        const images = [...serverCovers.values()];
        return new Response(JSON.stringify({ ok: true, data: { folder: 'D:\\covers', exists: true, version: 'v1', images } }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      if (url === STATION_IMAGE_SAVE_ROUTE) {
        const key = body.station_id === 'playlist-cover:pl-one' ? pl1Key : pl2Key;
        const ch = body.station_id === 'playlist-cover:pl-one' ? 'a' : 'b';
        if (body.preview) {
          const files = serverCovers.has(key) ? [`${key}.png`] : [];
          return new Response(JSON.stringify({ ok: true, data: { files } }), {
            status: 200, headers: { 'content-type': 'application/json' },
          });
        }
        serverCovers.set(key, entry(key, ch, 'abc2'));
        return new Response(JSON.stringify({ ok: true, data: { file: `${key}.png`, key, id: hexId(ch) } }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      if (url === STATION_IMAGE_REMOVE_ROUTE) {
        const found = [...serverCovers.entries()].find(([, item]) => item.id === body.id);
        if (body.preview) {
          return new Response(JSON.stringify({ ok: true, data: { files: found ? [`${found[0]}.png`] : [] } }), {
            status: 200, headers: { 'content-type': 'application/json' },
          });
        }
        if (found) serverCovers.delete(found[0]);
        return new Response(JSON.stringify({ ok: true, data: { removed: found ? 1 : 0 } }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/v1/playlists/remove') {
        return new Response(JSON.stringify({ ok: true, data: { removed: true } }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, data: { playlists: [] } }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    };

    buildShell();
    selectSource('playlists');

    // 0 playlists: Cover disabled, Clear cover hidden.
    assert.equal(ui.playlistCover.disabled, true);
    assert.equal(ui.playlistCover.classList.contains('has-cover'), false);
    assert.equal(ui.playlistClearCover.hidden, true);

    // 1 playlist without cover: Cover enabled, Clear cover hidden.
    await samplePlaylists({ id: 'pl-one', name: 'Pluto VOD', items: [] });
    syncPersonalControls();
    assert.equal(ui.playlistCover.disabled, false);
    assert.equal(ui.playlistCover.classList.contains('has-cover'), false);
    assert.equal(ui.playlistCover.getAttribute('title'), 'Set default cover for Pluto VOD (or drop an image)');
    assert.equal(ui.playlistClearCover.hidden, true);

    // Clicking Cover opens the hidden file input; selecting a file saves the cover.
    ui.playlistCover.click();
    assert.equal(ui.playlistCoverInput.clicked, 1);
    ui.playlistCoverInput.files = [fakeFile('pluto.png')];
    ui.playlistCoverInput.dispatchEvent(new Event('change'));
    for (let i = 0; i < 40 && !ui.playlistCover.classList.contains('has-cover'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(ui.playlistCover.classList.contains('has-cover'), true);
    assert.equal(ui.playlistCover.getAttribute('title'), 'Change default cover for Pluto VOD (or drop an image)');
    assert.equal(ui.playlistClearCover.hidden, false);
    assert.equal(ui.playlistClearCover.disabled, false);
    assert.match(ui.playlistMessage.textContent, /Default cover saved for Pluto VOD\./);

    // 2 playlists with All playlists selected: Cover disabled, Clear cover hidden.
    await samplePlaylists(
      { id: 'pl-one', name: 'Pluto VOD', items: [] },
      { id: 'pl-two', name: 'Samsung TV', items: [] },
    );
    view.playlistId = '';
    syncPersonalControls();
    assert.equal(ui.playlistCover.disabled, true);
    assert.equal(ui.playlistClearCover.hidden, true);

    // Select playlist 2 (no cover yet), then drop an image onto Cover.
    view.playlistId = 'pl-two';
    syncPersonalControls();
    assert.equal(ui.playlistCover.disabled, false);
    assert.equal(ui.playlistClearCover.hidden, true);

    const dragOver = new Event('dragover', { cancelable: true });
    dragOver.dataTransfer = { types: ['Files'], items: [{ kind: 'file', type: 'image/png' }], dropEffect: '' };
    ui.playlistCover.dispatchEvent(dragOver);
    assert.equal(dragOver.defaultPrevented, true);
    assert.equal(ui.playlistCover.classList.contains('is-drop-target'), true);

    const drop = new Event('drop', { cancelable: true });
    drop.dataTransfer = { types: ['Files'], files: [fakeFile('samsung.png')] };
    ui.playlistCover.dispatchEvent(drop);
    assert.equal(drop.defaultPrevented, true);
    assert.equal(ui.playlistCover.classList.contains('is-drop-target'), false);
    for (let i = 0; i < 40 && !ui.playlistCover.classList.contains('has-cover'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(ui.playlistCover.classList.contains('has-cover'), true);
    assert.equal(ui.playlistClearCover.hidden, false);
    assert.match(ui.playlistMessage.textContent, /Default cover saved for Samsung TV\./);

    // Clear cover removes playlist 2's cover.
    ui.playlistClearCover.click();
    for (let i = 0; i < 40 && ui.playlistCover.classList.contains('has-cover'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(ui.playlistCover.classList.contains('has-cover'), false);
    assert.equal(ui.playlistClearCover.hidden, true);
    assert.match(ui.playlistMessage.textContent, /Default cover cleared for Samsung TV\./);

    // Removing playlist 1 also best-effort deletes its cover file.
    view.playlistId = 'pl-one';
    syncPersonalControls();
    assert.equal(serverCovers.has(pl1Key), true);
    globalThis.confirm = () => true;
    ui.playlistRemove.click();
    for (let i = 0; i < 40 && serverCovers.has(pl1Key); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(serverCovers.has(pl1Key), false);
    assert.match(ui.playlistMessage.textContent, /Playlist removed\./);

    // Leave Library while the second deletion is in flight. Only its
    // backend cleanup should run after the controls have been torn down.
    view.playlistId = 'pl-two';
    syncPersonalControls();
    ui.playlistCoverInput.files = [fakeFile('samsung.png')];
    ui.playlistCoverInput.dispatchEvent(new Event('change'));
    for (let i = 0; i < 40 && !ui.playlistCover.classList.contains('has-cover'); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(serverCovers.has(pl2Key), true);
    ui.playlistRemove.click();
    clearPersonalControls();
    view.playlistId = 'next';
    for (let i = 0; i < 40 && serverCovers.has(pl2Key); i += 1) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(serverCovers.has(pl2Key), false);
    assert.equal(view.playlistId, 'next');
  } finally {
    clearPersonalControls();
    view.searchDebounced?.cancel?.();
    view.searchDebounced = null;
    view.infiniteObserver = oldObserverRef;
    getState().favorites = oldFavorites;
    view.activeSource = oldSource;
    view.playlistId = oldPlaylistId;
    Object.assign(view.personalFilters, oldFilters);
    Object.assign(ui, oldUi);
    globalThis.document = oldDocument;
    globalThis.IntersectionObserver = oldObserver;
    globalThis.fetch = oldFetch;
    globalThis.confirm = oldConfirm;
  }
});
