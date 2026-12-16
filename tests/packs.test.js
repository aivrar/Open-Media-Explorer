import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindPackControls, exportMediaPack, importMediaPack } from '../src/lib/packs.js';
import { getState, initState } from '../src/lib/state.js';
import { favoriteGroupsSnapshot, createFavoriteGroup } from '../src/lib/favorite-groups.js';
import { applyStationImageList, stationImageSourceFor, stationImagesSnapshot } from '../src/lib/station-images.js';
import { favoriteName, withFavoriteName } from '../src/lib/favorite-names.js';
import { renameFavorite } from '../src/lib/favorite-rename.js';
import { getPlaylists, loadPlaylists, resetPlaylistCacheForTests } from '../src/lib/playlists.js';

const file = { name: 'community.ZIP', size: 3, arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer };
const row = (id, url, extra = {}) => ({
  id, destination_id: id, stream_url: url, title: 'Station ' + id, type: 'radio', source: 'playlist', custom_name: '',
  artwork_url: '', backup_urls: [], playlist_name: 'Community', categories: [], ...extra,
});

test('pack export sends the chosen options through the authenticated control client', async () => {
  const options = { name: 'Radio', media_types: ['radio'], playlist_ids: [], include_images: false };
  const result = { filename: 'Radio-pack.zip' };
  assert.equal(await exportMediaPack(options, async (path, init) => {
    assert.equal(path, '/api/v1/packs/export');
    assert.deepEqual(init, { method: 'POST', body: options });
    return result;
  }), result);
});

test('invalid pack files are refused before reading bytes or contacting the backend', async () => {
  for (const value of [null, { name: 'f.png', size: 4 }]) {
    await assert.rejects(importMediaPack(value, () => assert.fail()), /zip/i);
  }
  await assert.rejects(importMediaPack({ name: 'f.zip', size: 0 }, () => assert.fail()), /empty/);
  await assert.rejects(importMediaPack({ name: 'f.zip', size: 32 * 1024 * 1024 + 1 }, () => assert.fail()), /up to 32 MiB/);
});

test('pack export loads saved playlists once before choosing picture keys', async t => {
  const previous = getState().favorites;
  t.after(async () => {
    getState().favorites = previous;
    applyStationImageList({ images: [] });
    await resetPlaylistCacheForTests();
  });
  getState().favorites = [];
  await resetPlaylistCacheForTests();
  applyStationImageList({ images: [{ key: 'old_picture', id: '3'.repeat(32), v: '1' }] });
  const station = row('retained', 'https://radio.example/one', { title: 'Old/Picture' });
  const calls = [];
  const send = async (path, init) => {
    calls.push(path);
    if (path === '/api/v1/playlists') return { playlists: [{ id: 'old', name: 'Local', items: [station] }] };
    assert.deepEqual(init.body.picture_keys, { retained: 'old_picture' });
    return { filename: 'A-pack.zip' };
  };
  await Promise.all([exportMediaPack({ name: 'A' }, send), exportMediaPack({ name: 'B' }, send)]);
  await exportMediaPack({ name: 'C' }, send);
  assert.deepEqual(calls, ['/api/v1/playlists', '/api/v1/packs/export', '/api/v1/packs/export', '/api/v1/packs/export']);
});

test('import preserves existing items, names and chips, refreshes playlists, and is repeatable', async t => {
  const previous = getState().favorites;
  const settings = getState().settings;
  const storage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, v) => values.set(key, v),
    removeItem: key => values.delete(key) };
  t.after(async () => {
    globalThis.localStorage = storage;
    getState().favorites = previous;
    getState().settings = settings;
    await resetPlaylistCacheForTests();
  });
  await initState();
  await resetPlaylistCacheForTests();
  await loadPlaylists(async () => ({ playlists: [] }));
  const picture = { key: 'my_own name', id: '1'.repeat(32), v: '1' };
  applyStationImageList({ images: [picture] });
  t.after(() => applyStationImageList({ images: [] }));
  const owned = row('mine', 'https://RADIO.example:443/one', { title: 'Own title' });
  getState().favorites = [owned];
  assert.ok(renameFavorite('mine', 'My/own name').ok);
  assert.ok(createFavoriteGroup('News', { assign: 'mine' }).ok);
  const saved = row('new', 'https://radio.example/two.m3u8', { categories: ['NEWS', 'Music'],
    backup_urls: ['https://radio.example/backup'], artwork_url: 'https://radio.example/logo.png' });
  const payload = {
    name: 'Community', playlists: [{ id: 'p', name: 'Community', items: [] }],
    categories: ['news', 'Music'], favorite_names: { new: 'My FM' },
    favorites: [row('mine', 'https://radio.example/other', { custom_name: 'Replacement' }),
      row('duplicate-url', 'https://radio.example/one', { destination_id: 'mine', categories: ['Music'] }),
      saved, { ...saved, id: 'also-new', destination_id: 'new' }],
    summary: { playlists: 1, playlists_skipped: 0, images: 0 },
  };
  const calls = [];
  const send = async (path, init) => {
    calls.push(path);
    if (path === '/api/v1/playlists') return { playlists: payload.playlists };
    if (path === '/api/v1/station-images') return { images: [picture] };
    assert.equal(path, '/api/v1/packs/import');
    assert.equal(init.method, 'POST');
    assert.equal(init.body.data, 'AQID');
    assert.equal(init.body.favorite_room, 1000 - getState().favorites.length);
    assert.equal(init.body.local_favorites.find(f => f.id === 'mine').custom_name, 'My/own name');
    assert.deepEqual(init.body.picture_keys, { mine: 'my_own name' });
    return payload;
  };
  const displayed = stationImageSourceFor(withFavoriteName(owned));
  assert.ok(displayed);
  const result = await importMediaPack(file, send);
  assert.equal(stationImageSourceFor(withFavoriteName(owned)), displayed);
  assert.deepEqual(result.summary, { playlists: 1, playlists_skipped: 0, images: 0, favorites: 1, placeholders: 0,
    favorites_skipped: 3, categories: 1, categories_skipped: 0, names_skipped: 0 });
  assert.deepEqual(calls, ['/api/v1/packs/import', '/api/v1/playlists', '/api/v1/station-images']);
  assert.equal(getPlaylists()[0].name, 'Community');
  assert.deepEqual(getState().favorites.map(f => f.id), ['new', 'mine']);
  assert.equal(getState().favorites[1], owned);
  assert.equal(favoriteName('mine'), 'My/own name');
  assert.equal(favoriteName('new'), 'My FM');
  assert.deepEqual(favoriteGroupsSnapshot().namesOf('new'), ['News', 'Music']);
  assert.deepEqual(favoriteGroupsSnapshot().namesOf('mine'), ['News', 'Music']);
  assert.equal(getState().favorites[0].stream_kind, 'hls');
  assert.deepEqual(getState().favorites[0]._extra.backupStreamUrls, saved.backup_urls);
  const again = await importMediaPack(file, send);
  assert.equal(again.summary.favorites, 0);
  assert.equal(again.summary.categories, 0);
  assert.deepEqual(JSON.parse(values.get('worldmedia.favorites.v1')).map(f => f.id), ['new', 'mine']);
});

test('an unreadable station-images folder is reported alongside committed pack counts', async t => {
  const old = { favorites: getState().favorites, settings: getState().settings };
  const storage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  t.after(async () => {
    globalThis.localStorage = storage;
    Object.assign(getState(), old);
    applyStationImageList({ images: [] });
    await resetPlaylistCacheForTests();
  });
  await initState();
  const station = row('retained', 'https://radio.example/one', { title: 'Old/Picture' });
  await loadPlaylists(async () => ({ playlists: [{ id: 'old', name: 'Local', items: [station] }] }), { refresh: true });
  applyStationImageList({ images: [{ key: 'old_picture', id: '3'.repeat(32), v: '1' }] });
  const send = async (path, init) => {
    if (path === '/api/v1/station-images') return { images: [], problem: 'The folder could not be read.' };
    if (path === '/api/v1/playlists') return { playlists: [{ id: 'saved', name: 'Saved', items: [] }] };
    assert.equal(path, '/api/v1/packs/import');
    assert.deepEqual(init.body.picture_keys, { retained: 'old_picture' });
    return { name: 'Community', favorites: [], categories: [], summary: { playlists: 1, images: 1 } };
  };
  await assert.rejects(importMediaPack(file, send),
    /\+1 playlist, \+0 favorites, \+0 categories, \+1 station image.*Could not refresh station images: The folder could not be read\./);
  assert.equal(getPlaylists()[0].id, 'saved');
  assert.ok(stationImageSourceFor(station));
});

test('full categories and a later name-write failure both refresh committed playlists and pictures', async t => {
  const old = { favorites: getState().favorites, settings: getState().settings, storage: globalThis.localStorage };
  const values = new Map();
  const groups = Array.from({ length: 50 }, (_, i) => ({ id: 'g' + i, name: 'Group ' + i }));
  values.set('worldmedia.favgroups.v1', JSON.stringify({ version: 1, groups, assign: {} }));
  let failNames = false;
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem(key, value) {
    if (failNames && key === 'worldmedia.favnames.v1') throw new Error('disk full');
    values.set(key, value);
  }, removeItem: key => values.delete(key) };
  t.after(async () => {
    globalThis.localStorage = old.storage;
    Object.assign(getState(), { favorites: old.favorites, settings: old.settings });
    applyStationImageList({ images: [] });
    await resetPlaylistCacheForTests();
  });
  await initState();
  const calls = [];
  const send = async path => {
    calls.push(path);
    if (path === '/api/v1/playlists') return { playlists: [{ id: 'saved', name: 'Saved list', items: [] }] };
    if (path === '/api/v1/station-images') return { images: [{ key: 'fresh', id: '2'.repeat(32), v: '2' }] };
    assert.equal(path, '/api/v1/packs/import');
    const id = failNames ? 'later' : 'fresh';
    return { name: 'Full', favorites: [row(id, 'https://radio.example/' + id,
      { categories: ['Group 0', 'Overflow'], custom_name: 'New ' + id })], categories: ['Overflow', 'overflow'],
      summary: { playlists: 1, images: 1, playlists_skipped: 0 } };
  };
  const result = await importMediaPack(file, send);
  assert.equal(result.summary.categories_skipped, 1);
  assert.equal(result.summary.categories, 0);
  assert.deepEqual(favoriteGroupsSnapshot().namesOf('fresh'), ['Group 0']);
  assert.equal(favoriteName('fresh'), 'New fresh');
  assert.equal(getPlaylists()[0].name, 'Saved list');
  assert.equal(stationImagesSnapshot().count, 1);
  assert.deepEqual(calls.splice(0), ['/api/v1/packs/import', '/api/v1/playlists', '/api/v1/station-images']);
  failNames = true;
  await assert.rejects(importMediaPack(file, send), /\+1 playlist, \+1 favorite, \+0 categories, \+1 station image.*could not be saved/i);
  assert.deepEqual(calls, ['/api/v1/packs/import', '/api/v1/playlists', '/api/v1/station-images']);
  assert.deepEqual(favoriteGroupsSnapshot().namesOf('later'), ['Group 0']);
  assert.equal(favoriteName('later'), '');
  calls.length = 0;
  await assert.rejects(importMediaPack(file, path => {
    if (path === '/api/v1/packs/import') throw new Error('Connection lost');
    return send(path);
  }), /Connection lost/);
  assert.deepEqual(calls, ['/api/v1/playlists', '/api/v1/station-images']);
});

test('Settings export waits for the handoff, opens Downloads, and reports additive import counts', async t => {
  function element(children = {}) {
    const el = new EventTarget();
    return Object.assign(el, {
      querySelector: key => children[key], click() { this.dispatchEvent(new Event('click')); },
      dataset: {}, value: '', focus() { this.focused = true; }, replaceChildren() {},
    });
  }
  const choices = element();
  choices.parentElement = {};
  const errorLine = element(), submit = element(), firstType = element();
  const form = element({ '.pack-dialog-error': errorLine, '[type="submit"]': submit, '[data-pack-playlists]': choices, '[name="type"]': firstType });
  form.elements = { packName: element(), include_tokens: element() };
  const cancel = element();
  const dialog = element({ form, '[data-pack-cancel]': cancel });
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; dialog.dispatchEvent(new Event('close')); };
  const title = element(), details = element(), notice = element();
  const status = element({ '[data-pack-title]': title, '[data-pack-details]': details, '[data-pack-notice]': notice });
  status.scrollIntoView = t.mock.fn();
  const folder = element(), upload = element(), exp = element(), imp = element();
  const row = element({ dialog, '[role="status"]': status, '[data-pack-folder]': folder,
    'input[type="file"]': upload, '[data-pack-export]': exp, '[data-pack-import]': imp });
  row.isConnected = true;
  const calls = [];
  let createError, flushError, finishFlush;
  let importError, duplicatesOnly;
  let exportSummary = { playlists: 2, favorites: 1, placeholders: 1, categories: 0, images: 1 };
  let localFavorites = 0;
  let wait = false;
  bindPackControls(element({ '[data-media-packs]': row }), {
    list: async () => [], flush: async () => {
      calls.push('flush');
      if (flushError) throw flushError;
      if (wait) await new Promise(resolve => { finishFlush = resolve; });
      return { saved: true };
    },
    create: async options => {
      calls.push(options);
      if (createError) throw createError;
      return { filename: 'News-pack.zip', path: 'E:/Portable/downloads/News-pack.zip', skipped_images: 1,
        withheld_names: ['ONE Championship TV'], token_streams: 1,
        omitted_urls: 2, promoted_backups: 1, local_favorites: localFavorites, summary: exportSummary,
        withheld_reasons: { credential: 1, not_public_address: 1 }, withheld_images: 1, omitted_logos: 2 };
    },
    openFolder: async () => calls.push('Downloads'),
    importFile: async f => {
      assert.equal(f, file);
      if (importError) throw importError;
      if (duplicatesOnly) return { name: 'News', summary: { playlists_skipped: 2, favorites_skipped: 18 } };
      return { name: 'News', omitted_urls: 4, promoted_backups: 1,
      withheld_reasons: { credential: 1, mystery_reason: 1, opaque_token: 1, credential_path: 1 }, skipped_unsupported_favorites: 2, summary: {
      playlists: 2, favorites: 18, placeholders: 2, categories: 3, images: 10, playlists_skipped: 1, favorites_skipped: 0, categories_skipped: 2,
    } }; },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  exp.click();
  await settle();
  assert.ok(dialog.open);
  assert.equal(choices.parentElement.hidden, true);
  assert.equal(form.elements.packName.value, 'My Media Pack');
  let selectedType = 'radio';
  const NativeFormData = globalThis.FormData;
  t.after(() => { globalThis.FormData = NativeFormData; });
  globalThis.FormData = class extends NativeFormData {
    constructor(submitted) {
      super();
      assert.equal(submitted, form);
      if (form.elements.include_tokens.checked) this.append('include_tokens', 'on');
      for (const [key, value] of [['packName', form.elements.packName.value], ['description', 'Daily'], ['type', selectedType], ['favorites', 'on']]) {
        if (value) this.append(key, value);
      }
    }
  };
  const submitForm = () => form.dispatchEvent(new Event('submit', { cancelable: true }));
  form.elements.packName.value = '   ';
  form.elements.packName.focused = false;
  submitForm();
  assert.equal(dialog.open, true);
  assert.equal(errorLine.hidden, false);
  assert.match(errorLine.textContent, /pack name/i);
  assert.equal(form.elements.packName.focused, true);
  form.elements.packName.value = ' News ';
  selectedType = '';
  submitForm();
  assert.equal(firstType.focused, true);
  assert.match(errorLine.textContent, /media type/i);
  assert.deepEqual(calls, []);
  selectedType = 'radio';
  for (const failure of ['Profile write failed', 'Server refused export', 'Failed to fetch']) {
    flushError = failure.startsWith('Profile') && new Error(failure);
    createError = new Error(failure);
    submitForm();
    await settle();
    assert.equal(dialog.open, true);
    assert.equal(errorLine.hidden, false);
    assert.equal(errorLine.textContent, failure);
    assert.equal(status.dataset.state, 'error');
    assert.equal(details.textContent, failure);
    assert.equal(submit.disabled, false);
    assert.equal(cancel.disabled, false);
  }
  calls.length = 0;
  createError = null;
  wait = true;
  submitForm();
  assert.equal(submit.disabled, true);
  assert.equal(cancel.disabled, true);
  cancel.click();
  assert.equal(dialog.dispatchEvent(new Event('cancel', { cancelable: true })), false);
  assert.equal(dialog.open, true);
  assert.equal(submit.textContent, 'Exporting media pack...');
  submitForm();
  finishFlush();
  await settle();
  assert.equal(dialog.open, false);
  assert.equal(status.dataset.state, 'success');
  assert.equal(title.textContent, 'Media Pack exported');
  assert.match(notice.textContent, /1 placeholder needs a stream URL.*ONE Championship TV.*1 entry needs an access token.*Include stream links/s);
  assert.deepEqual(status.scrollIntoView.mock.calls.at(-1).arguments, [{ block: 'nearest' }]);
  assert.deepEqual(calls, ['flush', { name: 'News', description: 'Daily', media_types: ['radio'],
    playlist_ids: [], include_favorites: true, include_images: false, include_tokens: false }]);
  assert.equal(details.textContent, 'Saved News-pack.zip in app downloads (E:/Portable/downloads/News-pack.zip). Included 2 playlists, 1 favorite, 1 station image. 1 skipped image, 1 withheld image, 2 omitted logos, 2 withheld addresses (1 private credential, 1 local address), 1 promoted backup.');
  assert.equal(folder.hidden, false);
  folder.click();
  assert.equal(calls.at(-1), 'Downloads');
  wait = false;
  exp.click();
  await settle();
  form.elements.include_tokens.checked = true;
  submitForm();
  await settle();
  assert.equal(calls.at(-1).include_tokens, true);
  assert.match(notice.textContent, /Do not share/);
  for (const summary of [undefined, { playlists: 0, favorites: 0, categories: 0, images: 0 }]) {
    exportSummary = summary;
    exp.click();
    await settle();
    assert.equal(form.elements.include_tokens.checked, false);
    submitForm();
    await settle();
    assert.equal(details.textContent, 'Saved News-pack.zip in app downloads (E:/Portable/downloads/News-pack.zip). '
      + (summary ? 'No items were included. ' : '') + '1 skipped image, 1 withheld image, 2 omitted logos, 2 withheld addresses (1 private credential, 1 local address), 1 promoted backup.');
  }
  // Favorites of files on this computer are counted so every missing favorite is explained.
  for (const [count, text] of [[1, '1 local-file favorite left out'], [31, '31 local-file favorites left out']]) {
    localFavorites = count;
    exp.click();
    await settle();
    submitForm();
    await settle();
    assert.equal(details.textContent, 'Saved News-pack.zip in app downloads (E:/Portable/downloads/News-pack.zip). '
      + 'No items were included. ' + text + ', 1 skipped image, 1 withheld image, 2 omitted logos, 2 withheld addresses (1 private credential, 1 local address), 1 promoted backup.');
  }
  localFavorites = 0;
  upload.addEventListener('click', () => calls.push('picker'));
  imp.click();
  assert.equal(calls.at(-1), 'picker');
  const beforeImport = status.scrollIntoView.mock.callCount();
  upload.files = [file];
  upload.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(status.dataset.state, 'success');
  assert.equal(title.textContent, 'Media Pack imported');
  assert.equal(notice.textContent, '');
  assert.equal(status.scrollIntoView.mock.callCount(), beforeImport + 1);
  assert.equal(details.textContent, 'Imported "News": +2 playlists, +18 favorites (2 need stream URLs), +3 categories, +10 station images (1 duplicate skipped) (2 categories skipped at the limit). 2 unsupported favorites left out, 4 withheld addresses (2 private credentials, 1 access token, 1 other reason), 1 promoted backup.');
  assert.equal(upload.value, '');
  assert.equal(folder.hidden, true);
  duplicatesOnly = true;
  upload.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(details.textContent, 'Imported "News": No new items were added (20 duplicates skipped).');
  importError = new Error('Invalid pack ZIP');
  upload.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(status.dataset.state, 'error');
  assert.equal(details.textContent, 'Invalid pack ZIP');
  assert.equal(imp.disabled, false);
});

test('Settings places the accessible pack dialog and file picker beside Backup', () => {
  const read = path => readFileSync(new URL('../src/lib/' + path, import.meta.url), 'utf8');
  const settings = read('settings.js');
  assert.match(settings, /<h3>Data<\/h3>[\s\S]*?data-media-packs/);
  assert.match(settings, /data-act="backup-open-folder"[\s\S]*?data-media-packs[\s\S]*?data-station-images/);
  assert.match(settings, /<dialog class="pack-dialog" aria-labelledby="pack-dialog-title">/);
  assert.match(settings, /<form novalidate>/);
  assert.match(settings, /name="include_tokens" aria-describedby="pack-token-warning" \/>/);
  assert.match(settings, /Do not share packs exported with this checked/);
  assert.match(settings, /id="pack-settings-status" role="status" aria-live="polite"/);
  assert.match(settings, /class="pack-dialog-error" role="alert" hidden/);
  assert.match(settings, /type="file" accept="\.zip"/);
  assert.match(settings, /bindPackControls\(root\)/);
  const ui = read('packs.js');
  assert.match(ui, /flush = flushProfileHandoff, create = exportMediaPack/);
  assert.match(ui, /dialog.showModal\(\)/);
});
