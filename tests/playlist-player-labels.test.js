import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerUi } from '../src/lib/player-ui.js';
import { getState, subscribe } from '../src/lib/state.js';
import { invalidateControlSession } from '../src/lib/capture-client.js';
import { renamePlaylist, resetPlaylistCacheForTests } from '../src/lib/playlists.js';
import { bindTunerPlaylistNames, makeStationOption } from '../src/modes/tuner.js';
import { createPlayerDom } from './helpers/fake-dom.js';

test('mounted Tuner card, tooltip and player bar follow the playlist name', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const dom = createPlayerDom();
  const previous = globalThis.document;
  globalThis.document = dom.document;
  t.after(() => { globalThis.document = previous; });
  const item = { id: 'playlist:one', source: 'playlist', type: 'tv', title: 'One', country: 'US',
    _extra: { playlistId: 'saved', playlistName: 'Previous name' } };
  const shared = { currentItem: item, playSession: {} };
  let song = '';
  const bar = createPlayerUi({ shared, isBrowserLeadingBar: () => false, currentSongTitle: () => song });
  const { elements } = bar.bindElements();
  t.after(() => bar.destroy());
  bar.setMetaText(item);
  const pill = makeStationOption(item, false);
  const state = getState();
  const favorites = state.favorites;
  state.favorites = [item];
  t.after(() => { state.favorites = favorites; });
  const playlist = { id: 'saved', name: 'PLEX', items: [item] };
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async path => {
    const session = path === '/api/v1/session';
    if (!session) {
      assert.equal(path, '/api/v1/playlists');
      requests++;
    }
    return { ok: true, json: async () => ({ ok: true, data: session ? { token: 'test' } : { playlists: [playlist] } }) };
  });
  t.after(() => invalidateControlSession('test'));
  const changed = new Promise(resolve => t.after(subscribe('playlists-change', resolve)));
  t.after(bindTunerPlaylistNames({ children: [pill] }));
  function check(name) {
    assert.equal(pill.__sourceLine.textContent, name + ' \u00b7 US');
    assert.equal(pill.getAttribute('title'), 'One \u00b7 ' + name);
    assert.equal(elements.source.textContent, name + ' \u00b7 US');
  }
  check('Previous name');
  await changed;
  assert.equal(requests, 1);
  check('PLEX');
  const rename = name => renamePlaylist(playlist.id, name, async () => ({ playlist: { ...playlist, name } }));
  await rename('Cinema');
  check('Cinema');
  song = 'Current song';
  bar.setMetaText(item);
  await rename('Live');
  assert.match(elements.source.textContent, /Current song/);
  assert.match(elements.source.title, /Live \u00b7 US/);
  bar.setSourceLine('Reconnecting', { status: true });
  await rename('Jazz');
  assert.equal(elements.source.textContent, 'Reconnecting');
  song = '';
  bar.setMetaText(item);
  bar.destroy();
  await rename('Documentary');
  assert.equal(elements.source.textContent, 'Jazz \u00b7 US');
});
