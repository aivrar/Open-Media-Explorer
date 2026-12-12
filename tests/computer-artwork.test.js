import test from 'node:test';
import assert from 'node:assert/strict';
import {
  artworkSourceFor, clearMissingComputerArt, clearMissingFolderArt, COMPUTER_ART_COUNT_HEADER, computerArtCountOf,
  computerArtSource, createComputerArtworkSwap, loadArtworkImage, peekComputerArtUrl, purgeComputerArtworkCaches,
  purgeComputerArtworkFor,
} from '../src/lib/artwork.js';
import { computerCover } from '../src/modes/computer-albums.js';
import { folderCoverSource } from '../src/modes/computer-browse.js';
import { computerStops } from '../src/modes/tuner-media.js';
import { createComputerLibrary } from '../src/lib/computer-library.js';
import { makeComputerItem } from '../src/lib/computer-play.js';
import { resetControlSession } from '../src/lib/capture-client.js';
import { FakeElement } from './helpers/fake-dom.js';

const session = () => Response.json({ ok: true, data: { token: 'cover-token' } });
const settle = () => new Promise(setImmediate);

function imageTarget() {
  const image = new FakeElement('', 'img');
  Object.defineProperty(image, 'src', { set(value) {
    image.setAttribute('src', value);
    image.naturalWidth = 64;
    image.complete = true;
  } });
  return image;
}

test('a retired in-flight cover is released only after its image clears the URL', async t => {
  purgeComputerArtworkCaches();
  resetControlSession();
  const entered = Promise.withResolvers();
  const response = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/api/v1/session') return session();
    entered.resolve();
    return response.promise;
  });
  t.mock.method(URL, 'createObjectURL', () => 'blob:retired-cover');
  const img = imageTarget();
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {
    assert.equal(img.getAttribute('src'), null);
  });
  t.after(() => { purgeComputerArtworkCaches(); resetControlSession(); });
  const source = computerArtSource('edited');
  const view = new AbortController();
  const loaded = loadArtworkImage(img, source, { signal: view.signal, requireConnected: false });
  await entered.promise;
  purgeComputerArtworkFor({ ids: ['edited'] });
  response.resolve(new Response(new Uint8Array([255, 216, 255, 1]), {
    headers: { 'Content-Type': 'image/jpeg' },
  }));
  await loaded;
  assert.equal(peekComputerArtUrl(source), '');
  assert.equal(img.getAttribute('src'), 'blob:retired-cover');
  assert.equal(revoke.mock.callCount(), 0);
  view.abort();
  assert.equal(revoke.mock.callCount(), 1);
});

test('computer artwork uses an authenticated same-origin request and remembers 404s across image elements', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  const source = computerArtSource('missing-cover');
  assert.equal(source, '/api/v1/computer/art/missing-cover');
  assert.equal(computerArtSource('..'), '');
  assert.equal(computerArtSource('https://example.com'), '');
  const fetchImpl = t.mock.fn(async (url, options) => {
    if (url === '/api/v1/session') return session();
    assert.equal(url, source);
    assert.equal(options.headers['X-WorldMedia-Token'], 'cover-token');
    assert.equal(options.credentials, 'same-origin');
    return new Response(null, { status: 404 });
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    await assert.rejects(loadArtworkImage(new FakeElement('', 'img'), source, { fetchImpl }), { name: 'ArtworkImageError' });
  }
  assert.equal(fetchImpl.mock.callCount(), 2);
});

test('Tuner video art skips known misses and shares the Computer cover memory across sizes', async t => {
  resetControlSession();
  clearMissingComputerArt();
  t.after(() => { clearMissingComputerArt(); resetControlSession(); });
  const entries = [
    { id: 'unreadable', error: 'This file cannot be read.', art: { file: 'poster.jpg' } },
    { id: 'no-picture', has_cover: false },
    { id: 'can-have-frame' },
    { id: 'sidecar', has_cover: false, art: { file: 'poster.jpg' } },
  ].map(entry => ({ kind: 'video', folder: 'movies', rel: entry.id + '.mp4', ...entry }));
  const { stations, positions } = computerStops(entries, 'videos');
  const artFor = (id, options) => artworkSourceFor(stations[positions.get('computer:' + id)], options);
  assert.equal(artFor('unreadable'), '');
  assert.equal(artFor('no-picture'), '');
  assert.equal(artworkSourceFor(makeComputerItem(entries[1])), '');
  assert.equal(artFor('sidecar'), computerArtSource('sidecar'));
  assert.equal(artFor('can-have-frame'), computerArtSource('can-have-frame'));

  const computerRequests = [];
  const fetchImpl = async (url) => {
    if (url === '/api/v1/session') return session();
    computerRequests.push(url);
    return new Response(null, { status: 404 });
  };
  const large = computerArtSource('can-have-frame', { large: true });
  await assert.rejects(loadArtworkImage(imageTarget(), large, { fetchImpl }), { name: 'ArtworkImageError' });
  assert.equal(artFor('can-have-frame'), '');
  const small = computerArtSource('can-have-frame');
  await assert.rejects(loadArtworkImage(imageTarget(), small, { fetchImpl }), { name: 'ArtworkImageError' });
  assert.deepEqual(computerRequests, [large]);
});

test('folder cover requests are shared and a missing picture stays cached for the session', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  const source = computerArtSource('bare-folder-anchor', { folderDepth: 1 });
  const replacementSource = computerArtSource('other-folder-anchor', { folderDepth: 1 });
  const folderArtKey = JSON.stringify(['test-root', 'No cover']);
  const reply = Promise.withResolvers();
  const fetchImpl = t.mock.fn(async (url) => {
    if (url === '/api/v1/session') return session();
    assert.equal(url, source);
    return reply.promise;
  });
  const controller = new AbortController();
  const cover = (signal, url = source) => assert.rejects(loadArtworkImage(imageTarget(), url, {
    fetchImpl, signal, folderArtKey,
  }), { name: 'ArtworkImageError' });
  const original = cover(controller.signal);
  await settle();
  controller.abort();
  const replacement = cover(undefined, replacementSource);
  await settle();
  reply.resolve(new Response(null, { status: 404 }));
  await Promise.all([original, replacement]);
  clearMissingComputerArt();
  await cover(undefined, replacementSource);
  assert.equal(fetchImpl.mock.callCount(), 2);
  assert.equal(fetchImpl.mock.calls.filter(({ arguments: [url] }) => url === source).length, 1);
});

test('computer artwork remembers at most 512 missing covers', async (t) => {
  clearMissingComputerArt();
  resetControlSession();
  t.after(() => { clearMissingComputerArt(); resetControlSession(); });
  const fetchImpl = t.mock.fn(async (url) => url === '/api/v1/session'
    ? session() : new Response(null, { status: 404 }));
  const image = imageTarget();
  const miss = (id) => assert.rejects(loadArtworkImage(image, computerArtSource('limit-' + id), { fetchImpl }),
    { name: 'ArtworkImageError' });
  for (let id = 0; id <= 512; id++) await miss(id);
  assert.equal(fetchImpl.mock.callCount(), 514);
  for (let id = 1; id <= 512; id++) await miss(id);
  assert.equal(fetchImpl.mock.callCount(), 514);
  await miss(0);
  assert.equal(fetchImpl.mock.callCount(), 515);
});

test('computer JPEGs decode through an object URL and release it; transient failures can try again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  resetControlSession();
  t.after(resetControlSession);
  let calls = 0;
  const fetchImpl = async (url) => {
    if (url === '/api/v1/session') return session();
    if (++calls === 1) return new Response(null, { status: 503 });
    return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } });
  };
  const image = imageTarget();
  const createUrl = t.mock.fn(() => 'blob:computer-cover');
  const revokeUrl = t.mock.fn();
  const options = { createUrl, revokeUrl, fetchImpl, requireConnected: false };
  const source = computerArtSource('good-cover');
  await assert.rejects(loadArtworkImage(image, source, options), { name: 'ArtworkImageError' });
  assert.equal(await loadArtworkImage(image, source, options), image);
  assert.equal(image.getAttribute('src'), 'blob:computer-cover');
  assert.equal(createUrl.mock.calls[0].arguments[0].type, 'image/jpeg');
  assert.equal(revokeUrl.mock.calls[0].arguments[0], 'blob:computer-cover');
});

test('Computer pictures accept JPEG, PNG and WebP, and reject other types', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif']) {
    const image = imageTarget();
    const createUrl = t.mock.fn(() => 'blob:computer-type');
    const result = loadArtworkImage(image, computerArtSource('image-types'), {
      fetchImpl: async (url) => url === '/api/v1/session' ? session() : new Response('image', {
        headers: { 'Content-Type': type },
      }),
      createUrl, revokeUrl() {}, requireConnected: false,
    });
    if (type === 'image/gif') {
      await assert.rejects(result, { name: 'ArtworkImageError' });
      assert.equal(createUrl.mock.callCount(), 0);
    } else {
      assert.equal(await result, image);
      assert.equal(createUrl.mock.calls[0].arguments[0].type, type);
    }
  }
});

test('a new Computer revision forgets missing artwork, including late 404 responses', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  let revision = 1;
  const status = () => ({ scanning: false, revision });
  const library = createComputerLibrary({
    loadComputerLibrary: async () => ({ revision, items: [], folders: [] }),
    startComputerScan: async () => status(),
    computerStatus: async () => status(),
  });
  t.after(library.closeComputerLibrary);
  await library.openComputerLibrary();

  const late = Promise.withResolvers();
  let calls = 0;
  const fetchImpl = async (url) => {
    if (url === '/api/v1/session') return session();
    calls++;
    if (calls === 2) return late.promise;
    return revision === 1 ? new Response(null, { status: 404 }) : new Response('image', {
      headers: { 'Content-Type': 'image/png' },
    });
  };
  const image = imageTarget();
  const opts = { fetchImpl, requireConnected: false, createUrl: () => 'blob:fresh-cover', revokeUrl() {} };
  const cover = (id) => loadArtworkImage(image, computerArtSource(id), opts);
  await assert.rejects(cover('new-cover'), { name: 'ArtworkImageError' });
  await assert.rejects(cover('new-cover'), { name: 'ArtworkImageError' });
  assert.equal(calls, 1);
  const stale = assert.rejects(cover('returning-drive'), { name: 'ArtworkImageError' });
  await settle();
  assert.equal(calls, 2);

  revision++;
  await library.retry();
  late.resolve(new Response(null, { status: 404 }));
  await stale;
  assert.equal(await cover('new-cover'), image);
  assert.equal(await cover('returning-drive'), image);
  assert.equal(calls, 4);
});

test('cancelling a cover load aborts the fetch and never assigns a source to the image', async (t) => {
  resetControlSession();
  t.after(resetControlSession);
  const controller = new AbortController();
  const image = new FakeElement('', 'img');
  const fetchImpl = t.mock.fn((url, { signal }) => {
    if (url === '/api/v1/session') return session();
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const result = loadArtworkImage(image, computerArtSource('abort-cover'), { fetchImpl, signal: controller.signal });
  await settle();
  assert.equal(fetchImpl.mock.callCount(), 2);
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(fetchImpl.mock.calls[1].arguments[1].signal.aborted, true);
  assert.equal(image.getAttribute('src'), null);
});

test('cancelling a memory-cached cover load via globalThis.fetch aborts the shared HTTP fetch immediately', async (t) => {
  resetControlSession();
  clearMissingComputerArt();
  const origFetch = globalThis.fetch;
  let artSignal = null;
  globalThis.fetch = async (url, opts = {}) => {
    if (url === '/api/v1/session') return session();
    artSignal = opts.signal;
    return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason), { once: true }));
  };
  t.after(() => {
    globalThis.fetch = origFetch;
    clearMissingComputerArt();
    resetControlSession();
  });

  const controller = new AbortController();
  const image = new FakeElement('', 'img');
  const pending = loadArtworkImage(image, computerArtSource('scrolled-off-cover'), {
    signal: controller.signal,
    requireConnected: false,
  });
  await settle();
  assert.ok(artSignal, 'expected globalThis.fetch to receive an AbortSignal');
  assert.equal(artSignal.aborted, false);

  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(artSignal.aborted, true, 'aborting the sole scrolled-off cover must abort the shared server fetch');
});

test('Issue #6: cached local music and folder covers reuse persistent object URLs and paint synchronously', async (t) => {
  resetControlSession();
  purgeComputerArtworkCaches();
  const origFetch = globalThis.fetch;
  const origCreateUrl = URL.createObjectURL;
  const origRevokeUrl = URL.revokeObjectURL;
  let artFetches = 0;
  let created = 0;
  const revoked = [];
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/session') return session();
    artFetches += 1;
    return new Response(new Uint8Array([255, 216, 255, 217]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: `"etag-${artFetches}"` },
    });
  };
  URL.createObjectURL = () => `blob:persistent-${++created}`;
  URL.revokeObjectURL = (url) => { revoked.push(url); };
  t.after(() => {
    purgeComputerArtworkCaches();
    globalThis.fetch = origFetch;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
    resetControlSession();
  });

  const makeDoc = () => ({
    createElement(tagName) {
      const el = new FakeElement('', tagName);
      el.append = (...nodes) => {
        for (const node of nodes) {
          node.parentElement = el;
          el.children.push(node);
        }
      };
      return el;
    },
  });
  const doc = makeDoc();

  // Regular album/artist cover: first load populates cache; second render applies synchronously.
  const artistSource = computerArtSource('artist-art-1');
  assert.equal(peekComputerArtUrl(artistSource), '');
  const firstImg = imageTarget();
  await loadArtworkImage(firstImg, artistSource, { requireConnected: false });
  assert.equal(artFetches, 1);
  assert.equal(created, 1);
  assert.deepEqual(revoked, [], 'cached object URL must stay alive after load');
  const cachedArtistUrl = peekComputerArtUrl(artistSource);
  assert.equal(cachedArtistUrl, 'blob:persistent-1');

  const secondImg = imageTarget();
  await loadArtworkImage(secondImg, artistSource, { requireConnected: false });
  assert.equal(artFetches, 1, 'cached cover must not re-fetch');
  assert.equal(created, 1, 'cached cover must reuse the same object URL');
  assert.equal(secondImg.getAttribute('src'), cachedArtistUrl);

  const artistCover = computerCover(doc, { title: 'Artist One', artEntryId: 'artist-art-1' });
  const artistCoverImg = artistCover.tile.children.find((node) => node.tagName === 'IMG');
  assert.equal(artistCoverImg.src, cachedArtistUrl, 'computerCover applies cached URL synchronously');
  assert.equal(artistCoverImg.decoding, 'sync');
  assert.equal(artistCoverImg.classList.contains('loaded'), true, 'cached cover starts loaded without flicker');
  assert.equal(artFetches, 1);
  assert.equal(created, 1);

  // Folder cover: first load populates folderArtCache; right-side rail applies synchronously.
  const folderItem = { key: JSON.stringify(['music', 'ATB']), title: 'ATB', artEntryId: 'folder-art-1', start: 0, end: 2 };
  const folderSource = folderCoverSource(folderItem);
  assert.equal(peekComputerArtUrl(folderSource, { folderArtKey: folderItem.key }), '');
  const folderImg = imageTarget();
  await loadArtworkImage(folderImg, folderSource, { folderArtKey: folderItem.key, requireConnected: false });
  assert.equal(artFetches, 2);
  assert.equal(created, 2);
  assert.deepEqual(revoked, [], 'cached folder object URL must stay alive after load');
  const cachedFolderUrl = peekComputerArtUrl(folderSource, { folderArtKey: folderItem.key });
  assert.equal(cachedFolderUrl, 'blob:persistent-2');

  const folderCover = computerCover(doc, folderItem, { coverSource: folderCoverSource });
  const folderCoverImg = folderCover.tile.children.find((node) => node.tagName === 'IMG');
  assert.equal(folderCoverImg.src, cachedFolderUrl, 'folder cover applies synchronously from cache');
  assert.equal(folderCoverImg.decoding, 'sync');
  assert.equal(folderCoverImg.classList.contains('loaded'), true);
  assert.equal(artFetches, 2);
  assert.equal(created, 2);

  // Clearing caches revokes persistent object URLs cleanly and resets peek.
  clearMissingComputerArt();
  assert.equal(peekComputerArtUrl(artistSource), '');
  assert.equal(peekComputerArtUrl(folderSource, { folderArtKey: folderItem.key }), cachedFolderUrl);
  assert.deepEqual(revoked, [], 'mounted artist cover retains its URL after invalidation');
  artistCover.dispose();
  assert.deepEqual(revoked, ['blob:persistent-1']);

  clearMissingFolderArt();
  assert.equal(peekComputerArtUrl(folderSource, { folderArtKey: folderItem.key }), '');
  assert.deepEqual(revoked, ['blob:persistent-1'], 'folder tile retains its URL while mounted');
  folderCover.dispose();
  assert.deepEqual(revoked, ['blob:persistent-1', 'blob:persistent-2']);
});

test('Issue #6: numbered embedded pictures read the count header, are kept per picture and release their URLs', async (t) => {
  resetControlSession();
  purgeComputerArtworkCaches();
  const origFetch = globalThis.fetch;
  const origCreateUrl = URL.createObjectURL;
  const origRevokeUrl = URL.revokeObjectURL;
  const requests = [];
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/session') return session();
    requests.push(url);
    if (url.endsWith('index=5')) return new Response(null, { status: 404 });
    return new Response(new Uint8Array([255, 216, 255, requests.length]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: `"${url}"`, [COMPUTER_ART_COUNT_HEADER]: '3' },
    });
  };
  let created = 0;
  const revoked = [];
  URL.createObjectURL = () => `blob:picture-${++created}`;
  URL.revokeObjectURL = (url) => { revoked.push(url); };
  t.after(() => {
    purgeComputerArtworkCaches();
    globalThis.fetch = origFetch;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
    resetControlSession();
  });

  assert.equal(computerArtSource('book', { large: true }), '/api/v1/computer/art/book?size=large');
  assert.equal(computerArtSource('book', { large: true, index: 2 }), '/api/v1/computer/art/book?size=large&index=2');
  assert.equal(computerArtSource('book', { index: 1 }), '/api/v1/computer/art/book?index=1');
  assert.equal(computerArtSource('book', { large: true, index: 0 }), '/api/v1/computer/art/book?size=large');
  assert.equal(computerArtSource('book', { large: true, index: 32 }), '/api/v1/computer/art/book?size=large');
  assert.equal(computerArtSource('book', { folderDepth: 1, index: 2 }), '/api/v1/computer/art/book?folder=1');

  const counts = [];
  const onArtCount = (count) => counts.push(count);
  const first = computerArtSource('book', { large: true });
  const second = computerArtSource('book', { large: true, index: 1 });
  await loadArtworkImage(imageTarget(), first, { requireConnected: false, onArtCount });
  await loadArtworkImage(imageTarget(), second, { requireConnected: false, onArtCount });
  assert.deepEqual(requests, [first, second]);
  assert.deepEqual(counts, [3, 3], 'the count comes with the picture, no extra request');
  const firstUrl = peekComputerArtUrl(first);
  const secondUrl = peekComputerArtUrl(second);
  assert.ok(firstUrl && secondUrl && firstUrl !== secondUrl, 'each picture is kept under its own source');
  await loadArtworkImage(imageTarget(), second, { requireConnected: false, onArtCount });
  assert.deepEqual(requests, [first, second], 'a kept picture is not fetched again');
  assert.deepEqual(counts, [3, 3, 3], 'and still reports its count');
  await loadArtworkImage(imageTarget(), first, {
    requireConnected: false,
    onArtCount,
    isCurrentContent: (tag) => tag === `"${first}"`,
  });
  assert.deepEqual(requests, [first, second], 'same-picture check uses the cached count and skips the network');
  assert.deepEqual(counts, [3, 3, 3, 3]);

  // A missing numbered picture never marks the file as having no picture.
  const item = makeComputerItem({ id: 'book', kind: 'audio', has_cover: true });
  await assert.rejects(loadArtworkImage(imageTarget(), computerArtSource('book', { large: true, index: 5 }),
    { requireConnected: false }), { name: 'ArtworkImageError' });
  assert.equal(artworkSourceFor(item, { large: true }), first);
  await loadArtworkImage(imageTarget(), computerArtSource('book'), { requireConnected: false });

  assert.deepEqual(revoked, []);
  clearMissingComputerArt();
  assert.deepEqual(revoked.sort(), [firstUrl, secondUrl, 'blob:picture-3'].sort());
  assert.equal(peekComputerArtUrl(second), '');
});

test('the picture count header is read strictly; the swap reports counts only for its current picture', async () => {
  const answer = (value) => ({ headers: new Headers(value == null ? {} : { [COMPUTER_ART_COUNT_HEADER]: value }) });
  for (const [value, expected] of [[null, 0], ['1', 1], ['3', 3], ['32', 32], ['0', 0], ['33', 0], ['-1', 0],
    ['2.5', 0], ['abc', 0], ['', 0]]) {
    assert.equal(computerArtCountOf(answer(value)), expected, String(value));
  }
  assert.equal(computerArtCountOf(null), 0);

  const loads = [];
  const reported = [];
  const swap = createComputerArtworkSwap({ createElement: () => new FakeElement('', 'img') }, () => {}, {
    loadImage: (_image, source, options) => new Promise((resolve) => loads.push({ source, options, resolve })),
    onArtCount: (key, count) => reported.push([key, count]),
  });
  swap.show('one', '/api/v1/computer/art/one?size=large');
  swap.show('two', '/api/v1/computer/art/two?size=large');
  assert.equal(loads[0].options.signal.aborted, true, 'a newer picture aborts the older request');
  loads[0].options.onArtCount(3);
  loads[1].options.onArtCount(2);
  assert.deepEqual(reported, [['two', 2]]);
});

test('cycling pictures does not revoke a URL another card is showing, and a rescan forgets every index', async (t) => {
  resetControlSession();
  purgeComputerArtworkCaches();
  const origFetch = globalThis.fetch;
  const origCreateUrl = URL.createObjectURL;
  const origRevokeUrl = URL.revokeObjectURL;
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/session') return session();
    return new Response(new Uint8Array([255, 216, 255, 1]), {
      headers: { 'Content-Type': 'image/jpeg', ETag: `"${url}"`, [COMPUTER_ART_COUNT_HEADER]: '3' },
    });
  };
  let created = 0;
  const revoked = [];
  URL.createObjectURL = () => `blob:cycle-${++created}`;
  URL.revokeObjectURL = (url) => { revoked.push(url); };
  t.after(() => {
    purgeComputerArtworkCaches();
    globalThis.fetch = origFetch;
    URL.createObjectURL = origCreateUrl;
    URL.revokeObjectURL = origRevokeUrl;
    resetControlSession();
  });

  const sources = [0, 1, 2].map((index) => computerArtSource('book', { large: true, index }));
  for (const source of sources) {
    await loadArtworkImage(imageTarget(), source, { requireConnected: false });
  }
  const urls = sources.map((source) => peekComputerArtUrl(source));
  assert.equal(new Set(urls).size, 3);
  const shown = [];
  const swap = createComputerArtworkSwap({ createElement: () => imageTarget() }, (url) => { shown.push(url); });
  swap.show('picture-0', sources[0]);
  swap.show('picture-1', sources[1]);
  swap.show('picture-2', sources[2]);
  swap.show('picture-0', sources[0]);
  for (let step = 0; step < 50 && shown.length < 1; step += 1) await settle();
  assert.equal(shown.length, 1);
  assert.equal(urls.includes(shown[0]), false, 'the player keeps its own object URL');
  assert.deepEqual(revoked.filter((url) => urls.includes(url)), [], 'a card still showing that picture keeps its URL');

  purgeComputerArtworkFor({ ids: ['book'] });
  for (const source of sources) assert.equal(peekComputerArtUrl(source), '');
  for (const url of urls) assert.equal(revoked.includes(url), true);
});
