import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FakeElement } from './helpers/fake-dom.js';
import { buildPersonalControls, clearPersonalControls } from '../src/modes/library/personal-controls.js';
import { ui } from '../src/modes/library/shell-refs.js';
import { askPlaylistName } from '../src/modes/library/playlist-name-dialog.js';
import {
  addPlaylistLink, getPlaylistItems, importPlaylistFile, loadPlaylists, playlistBadgeName, playlistImportId,
  playlistName, playlistNameError, renamePlaylist, resetPlaylistCacheForTests, suggestPlaylistName,
} from '../src/lib/playlists.js';
import { savedEqStations } from '../src/lib/eq-stations.js';
import { subscribe } from '../src/lib/state.js';

test('filename and link suggestions remove format suffixes and keep URL credentials out of badges', async () => {
  for (const example of [' plex-tv-234.M3U ', 'https://example.org/plex-tv-234.m3u8?token=secret#live']) {
    assert.equal(suggestPlaylistName(example), 'plex-tv-234');
  }
  assert.equal(suggestPlaylistName('https://radio.example/secret?auth=abc'), 'radio.example');
  assert.equal(suggestPlaylistName('https://radio.example/%zz?key=secret'), 'radio.example');
  assert.equal(suggestPlaylistName('Nice%20FM.pls'), 'Nice%20FM');
  assert.equal(suggestPlaylistName('https://host/Nice%20FM.pls'), 'Nice FM');
  assert.equal(await playlistImportId('File.CSV'), createHash('sha256').update('file.csv').digest('hex'));
  for (const [url, canonical] of [
    ['https://host/live#now', 'https://host/live'],
    ['HTTPS://Mixed.Host:443/live?#now', 'https://Mixed.Host:443/live'],
    ['https://host/live?key=?#now', 'https://host/live?key=?'],
  ]) assert.equal(await playlistImportId(url, true), createHash('sha256').update('link\n' + canonical).digest('hex'));
});

test('link import hashes and submits the same URL with a trailing NEXT LINE', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const url = 'https://example.org/list.m3u?\u0085';
  const id = createHash('sha256').update('link\nhttps://example.org/list.m3u').digest('hex');
  assert.equal(await playlistImportId(url, true), id);
  await addPlaylistLink({ url, kind: 'playlist' }, async (_path, options) => {
    if (!options) return { playlists: [] };
    assert.equal(options.body.url, 'https://example.org/list.m3u?');
    return { playlist: { id, items: [] } };
  });
});

test('playlist labels strip controls, bidi marks and line separators', () => {
  const marks = '\u061c\u200e\u200f\u0085\u009f\u2028\u2029\u202e\u2066';
  assert.equal(playlistName('One' + marks + 'FM'), 'OneFM');
});

test('rename publishes the new badge for playlist cards, saved favorites and EQ after native success', async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const station = { id: 'playlist:station', title: 'Radio One', type: 'radio', source: 'playlist' };
  const first = { id: 'one', name: 'PLEX', items: [station] };
  await loadPlaylists(async () => ({ playlists: [first] }));
  const snapshot = structuredClone(getPlaylistItems()[0]);
  assert.equal(playlistBadgeName(snapshot), 'PLEX');
  assert.equal(playlistBadgeName({ id: 'unknown' }), 'My Playlists');
  assert.ok(playlistNameError(' plex '));
  assert.equal(playlistNameError(' plex ', first.id), '');
  for (const name of ['Radio Browser', ' iptv-org ', 'NASA', 'Computer', 'Web', '', 'a'.repeat(41)]) {
    assert.ok(playlistNameError(name), name);
  }
  let notifications = 0;
  t.after(subscribe('playlists-change', () => notifications++));
  await assert.rejects(renamePlaylist(first.id, 'Other', async () => { throw new Error('Disk full'); }));
  assert.equal(notifications, 0);
  await renamePlaylist(first.id, 'Late FM', async (path, options) => {
    assert.equal(path, '/api/v1/playlists/rename');
    assert.deepEqual(options, { method: 'POST', body: { id: 'one', name: 'Late FM' } });
    return { playlist: { ...first, name: 'Late FM' } };
  });
  assert.equal(notifications, 1);
  assert.equal(playlistBadgeName(snapshot), 'Late FM');
  assert.equal(playlistBadgeName(station), 'Late FM', 'favorite saved before playlist names existed');
  assert.deepEqual([...savedEqStations().get(station.id).lists], ['Late FM']);
  await importPlaylistFile(new File(['test'], 'many.csv'), 'auto', {
    name: 'Fresh',
    requestImpl: async (_path, { body }) => {
      assert.equal(body.name, 'Fresh');
      assert.equal(body.filename, 'many.csv');
      return { playlist: { id: 'two', name: 'Fresh', items: [station] } };
    },
  });
  assert.equal(playlistBadgeName(getPlaylistItems('one')[0]), 'Late FM', 'same station in two playlists');
});

test('submitting a valid prefilled link opens replacement naming and checks collisions as it is edited', { timeout: 3000 }, async (t) => {
  await resetPlaylistCacheForTests();
  t.after(resetPlaylistCacheForTests);
  const url = 'https://example.org/list.m3u';
  const id = createHash('sha256').update('link\n' + url).digest('hex');
  await loadPlaylists(async () => ({ playlists: [
    { id, name: 'Local FM', items: [] }, { id: 'other', name: 'Other FM', items: [] },
  ] }));
  const previousDocument = globalThis.document;
  const previousUi = { ...ui };
  t.after(() => { clearPersonalControls(); Object.assign(ui, previousUi); globalThis.document = previousDocument; });
  const opened = Promise.withResolvers();
  const nodes = [];
  globalThis.document = { body: new FakeElement(), createElement(tag) {
    const node = new FakeElement('', tag);
    node.append = (...children) => children.forEach((child) => node.appendChild(child));
    node.replaceChildren = (...children) => { node.children = children; };
    node.showModal = () => opened.resolve();
    node.select = () => {};
    node.close = () => node.dispatchEvent(new Event('close'));
    nodes.push(node);
    return node;
  } };
  buildPersonalControls();
  nodes.find((n) => n.getAttribute('type') === 'url').value = url + '?\u0085';
  nodes.find((n) => n.getAttribute('aria-label') === 'Channel or playlist name').value = 'Typed FM';
  ui.playlistLinkForm.dispatchEvent(new Event('submit', { cancelable: true }));
  await opened.promise;
  const input = nodes.find((n) => n.getAttribute('id') === 'playlist-display-name');
  const save = nodes.find((n) => n.textContent === 'Save');
  assert.ok(nodes.some((n) => n.textContent === 'Replace playlist'));
  assert.equal(input.value, 'Typed FM');
  assert.equal(save.disabled, false);
  for (const [name, invalid] of [['Other FM', true], ['Local FM', false]]) {
    input.value = name;
    input.dispatchEvent(new Event('input'));
    assert.equal(save.disabled, invalid);
  }
  nodes.findLast((n) => n.textContent === 'Cancel').dispatchEvent(new Event('click'));
  await Promise.resolve();
  assert.equal(ui.playlistMessage.textContent, 'Cancelled.');
});

test('name dialog validates on input and on submit, supports cancellation and keeps the entered name as text', async (t) => {
  const previousDocument = globalThis.document;
  t.after(() => { globalThis.document = previousDocument; });
  let nodes;
  const body = new FakeElement();
  globalThis.document = { body, createElement: (tag) => {
    const node = new FakeElement('', tag);
    nodes.push(node);
    node.showModal = () => { node.open = true; };
    node.close = () => node.dispatchEvent(new Event('close'));
    node.select = () => { node.selected = true; };
    return node;
  } };
  function open() {
    nodes = [];
    const result = askPlaylistName('Radio Browser');
    const input = nodes.find((n) => n.tagName === 'INPUT');
    const save = nodes.find((n) => n.textContent === 'Save');
    assert.ok(nodes.find((n) => n.tagName === 'DIALOG').open);
    assert.equal(input.selected, true);
    assert.equal(save.disabled, true);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    return { result, input, save };
  }
  const { result, input, save } = open();
  const form = nodes.find((n) => n.tagName === 'FORM');
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  input.value = '  <My shows>  ';
  input.dispatchEvent(new Event('input'));
  assert.equal(save.disabled, false);
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  assert.equal(await result, '<My shows>');
  const cancel = open();
  nodes.find((n) => n.textContent === 'Cancel').dispatchEvent(new Event('click'));
  assert.equal(await cancel.result, null);
});

test('playlist name field and other chip-styled text fields keep the text cursor, not the hand', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = (await readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const chipBase = css.search(/^\.chip \{/m);
  assert.match(css.slice(chipBase, css.indexOf('}', chipBase)), /cursor:\s*pointer/);
  const rule = css.match(/\.chip:is\(([^{]*)\):not\(:disabled\)\s*\{([^}]*)\}/);
  assert.ok(rule, 'library.css needs a .chip:is(...):not(:disabled) text-field rule');
  assert.ok(rule.index > chipBase, 'the text-field rule must come after the base .chip rule');
  assert.match(rule[2], /cursor:\s*text/);
  const disabledRule = css.match(/\.chip:disabled\s*\{([^}]*)\}/);
  assert.ok(disabledRule, 'library.css needs a .chip:disabled rule so disabled chip fields do not show pointer');
  assert.ok(disabledRule.index > chipBase);
  assert.match(disabledRule[1], /cursor:\s*(default|not-allowed)/);
  const covered = (type) => rule[1].includes(`input[type="${type}"]`);
  for (const type of ['text', 'url', 'search', 'email', 'tel', 'password', 'number']) {
    assert.ok(covered(type), `type=${type} chip inputs must get cursor: text`);
  }
  for (const type of ['checkbox', 'radio', 'button', 'submit', 'range']) assert.equal(covered(type), false);
  assert.ok(!/(^|[\s,(])(button|select)\b/.test(rule[1]), 'chip buttons and selects keep the hand cursor');

  const nodes = [];
  const body = new FakeElement('', 'body');
  globalThis.document = { body, createElement: (tag) => {
    const node = new FakeElement('', tag);
    nodes.push(node);
    node.showModal = () => { node.open = true; };
    node.close = () => node.dispatchEvent(new Event('close'));
    node.select = () => {};
    return node;
  } };
  const result = askPlaylistName('Old name', 'x', 'Rename playlist');
  const input = nodes.find((n) => n.tagName === 'INPUT');
  assert.ok(input.className.split(/\s+/).includes('chip'));
  assert.ok(covered(input.getAttribute('type')), 'the Rename playlist field type must be covered');
  nodes.find((n) => n.tagName === 'DIALOG').close();
  assert.equal(await result, null);
});
