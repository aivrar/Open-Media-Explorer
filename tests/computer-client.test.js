import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addComputerFolder,
  cancelComputerScan,
  computerStatus,
  listComputerFolders,
  loadComputerLibrary,
  openComputerMedia,
  pickComputerFolder,
  removeComputerFolder,
  startComputerScan,
} from '../src/lib/computer-client.js';
import { resetControlSession } from '../src/lib/capture-client.js';

test('Computer folder requests send the session token and put paths only in JSON bodies', async () => {
  resetControlSession();
  const folder = { id: 'folder-id', path: 'D:\\Music & more', available: true, added: '2026-11-26T00:00:00+00:00' };
  const responses = [
    { token: 'computer-token' }, { folders: [] }, { folder, folders: [folder] }, { folders: [] },
  ];
  const calls = [];
  const options = {
    fetchImpl: async (path, request) => {
      calls.push([path, request]);
      const data = responses.shift();
      return { ok: true, status: 200, json: async () => ({ ok: true, data }) };
    },
  };
  assert.deepEqual(await listComputerFolders(options), { folders: [] });
  assert.deepEqual(await addComputerFolder(folder.path, options), { folder, folders: [folder] });
  assert.deepEqual(await removeComputerFolder(folder.id, options), { folders: [] });
  assert.deepEqual(calls.map(([path, request]) => [path, request.method]), [
    ['/api/v1/session', 'GET'],
    ['/api/v1/computer/folders', 'GET'],
    ['/api/v1/computer/folders/add', 'POST'],
    ['/api/v1/computer/folders/remove', 'POST'],
  ]);
  for (const [, request] of calls.slice(1)) {
    assert.equal(request.headers['X-WorldMedia-Token'], 'computer-token');
  }
  assert.equal(calls[1][1].body, undefined);
  for (const [, request] of calls.slice(2)) {
    assert.equal(request.headers['Content-Type'], 'application/json');
  }
  assert.deepEqual(JSON.parse(calls[2][1].body), { path: folder.path });
  assert.deepEqual(JSON.parse(calls[3][1].body), { id: folder.id });
});

test('Computer library requests use authenticated routes and preserve revision zero', async () => {
  resetControlSession();
  const calls = [];
  const status = { phase: 'walking', scanning: true, revision: 0 };
  const full = { revision: 0, items: [], folders: [] };
  const unchanged = { revision: 0, unchanged: true };
  const responses = [{ token: 'computer-token' }, status, status, status, full, unchanged];
  const options = {
    fetchImpl: async (path, request) => {
      calls.push([path, request]);
      return { ok: true, status: 200, json: async () => ({ ok: true, data: responses.shift() }) };
    },
  };

  assert.deepEqual(await computerStatus(options), status);
  assert.deepEqual(await startComputerScan(options), status);
  assert.deepEqual(await cancelComputerScan(options), status);
  assert.deepEqual(await loadComputerLibrary(undefined, options), full);
  assert.deepEqual(await loadComputerLibrary(0, options), unchanged);
  assert.deepEqual(calls.map(([path, request]) => [path, request.method]), [
    ['/api/v1/session', 'GET'],
    ['/api/v1/computer/status', 'GET'],
    ['/api/v1/computer/scan', 'POST'],
    ['/api/v1/computer/scan', 'POST'],
    ['/api/v1/computer/library', 'GET'],
    ['/api/v1/computer/library?since=0', 'GET'],
  ]);
  for (const [, request] of calls.slice(1)) {
    assert.equal(request.headers['X-WorldMedia-Token'], 'computer-token');
  }
  assert.deepEqual(JSON.parse(calls[2][1].body), { action: 'start' });
  assert.deepEqual(JSON.parse(calls[3][1].body), { action: 'cancel' });
});

test('Computer playback posts the entry ID and returns the media details', async () => {
  resetControlSession();
  const id = 'a'.repeat(24);
  const media = {
    url: '/api/v1/computer/media/' + 'b'.repeat(64),
    mime: 'audio/wav', size: 100, kind: 'audio', container: 'wav',
    vcodec: null, acodec: 'pcm_s16le', duration: 1,
  };
  const responses = [{ token: 'computer-token' }, media];
  const calls = [];
  const options = {
    fetchImpl: async (path, request) => {
      calls.push([path, request]);
      return { ok: true, status: 200, json: async () => ({ ok: true, data: responses.shift() }) };
    },
  };
  assert.deepEqual(await openComputerMedia(id, options), media);
  assert.equal(calls[1][0], '/api/v1/computer/play');
  const request = calls[1][1];
  assert.equal(request.method, 'POST');
  assert.equal(request.headers['X-WorldMedia-Token'], 'computer-token');
  assert.deepEqual(JSON.parse(request.body), { id });
});

test('Computer folder picker uses the native API when available', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('The picker never uses HTTP.'));
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete globalThis.window;
  });
  assert.deepEqual(await pickComputerFolder(), { path: '', available: false });

  const chosen = 'D:\\Music';
  const api = {
    pick_media_folder: t.mock.fn(function (...args) {
      assert.equal(this, api);
      assert.deepEqual(args, []);
      return Promise.resolve({ path: chosen });
    }),
  };
  globalThis.window = { pywebview: { api } };
  assert.deepEqual(await pickComputerFolder(), { path: chosen, available: true });
  assert.equal(api.pick_media_folder.mock.callCount(), 1);
  api.pick_media_folder = async () => ({ path: '' });
  assert.deepEqual(await pickComputerFolder(), { path: '', available: true });
  api.pick_media_folder = async () => { throw new Error('WebView closed'); };
  assert.deepEqual(await pickComputerFolder(), { path: '', available: true, failed: true });
  api.pick_media_folder = async () => ({ path: '', error: 'The folder picker could not be opened.' });
  assert.deepEqual(await pickComputerFolder(), { path: '', available: true, failed: true });
  delete api.pick_media_folder;
  assert.deepEqual(await pickComputerFolder(), { path: '', available: false });
});
