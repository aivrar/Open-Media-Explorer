import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { initPlaylistDrop } from '../src/lib/playlist-drop.js';
import { mediaFiles } from '../src/lib/computer-dropped-files.js';
import { createFakeDocument } from './helpers/fake-dom.js';

test('window drops prioritize book handlers, picture targets and playlists over local media', async t => {
  const target = new EventTarget();
  const documentImpl = createFakeDocument();
  const actions = [];
  const card = {};
  const dispose = initPlaylistDrop({
    target, documentImpl,
    onMedia: (files, skipped) => actions.push([skipped, ...files.map(file => file.name)]),
    onPlaylist: file => actions.push(file.name),
    onPicture: file => actions.push(file.name),
    getPictureTarget: node => node === card ? card : null,
  });
  t.after(dispose);
  function send(type, names, node, handled = false) {
    const event = new Event(type, { cancelable: true });
    if (node) Object.defineProperty(event, 'target', { value: node });
    if (handled) event.preventDefault();
    event.dataTransfer = {
      types: ['Files'], files: names.map(name => ({ name })),
      items: [{ kind: 'file', type: 'audio/mpeg' }],
    };
    target.dispatchEvent(event);
    assert.ok(event.defaultPrevented);
  }
  const hint = documentImpl.body.children[0];
  send('dragover', []);
  assert.match(hint.textContent, /audio or video/);
  const pill = { closest: () => ({ dataset: { playlistName: 'Road' } }) };
  send('dragover', ['list.m3u8'], pill);
  assert.equal(hint.textContent, 'Drop to add local tracks to "Road"');
  const locked = { closest: () => ({ dataset: { playlistName: 'Road', playlistLocked: 'true' } }) };
  send('dragover', ['list.cue'], locked);
  assert.equal(hint.textContent, 'Unlock "Road" to import a playlist');
  send('dragover', ['list.m3u8']);
  assert.match(hint.textContent, /My Playlists/);
  send('dragover', [], pill);
  assert.equal(hint.textContent, 'Drop to add to "Road"');
  send('drop', ['comic.cbz', 'sound.mp3'], null, true);
  send('drop', ['cover.png', 'sound.mp3'], card);
  for (const ext of ['m3u', 'm3u8', 'xspf', 'cue', 'pls', 'json', 'csv']) {
    send('drop', ['sound.mp3', 'list.' + ext]);
    await Promise.resolve();
  }
  send('drop', ['notes.txt', 'music.FLAC', 'movie.mkv']);
  assert.deepEqual(actions, [
    'cover.png', 'list.m3u', 'list.m3u8', 'list.xspf', 'list.cue', 'list.pls', 'list.json',
    'list.csv', [1, 'music.FLAC', 'movie.mkv'],
  ]);
  assert.ok(hint.hidden);
  assert.match(readFileSync('src/main.js', 'ascii'), /setMode\('computer', \{ droppedPlaylist, skipped \}\)/);
});

test('local drops recognize Computer library media extensions, plus alac', () => {
  const source = readFileSync('worldmedia_computer_library.py', 'ascii');
  const extensions = [...source.matchAll(/(?:AUDIO|VIDEO)_EXTENSIONS = frozenset\("([^"]+)"/g)].flatMap(m => m[1].split(' '));
  assert.ok(extensions.length > 30);
  const files = [...extensions, 'alac'].map(ext => ({ name: 'Track.' + ext.toUpperCase() }));
  assert.deepEqual(mediaFiles([...files, { name: 'foo.mp3.exe' }, { name: 'avi' }]), files);
});
