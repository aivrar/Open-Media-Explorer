import { readSettingsSourceSync } from './helpers/read-module-group.js';
import { readCssSync } from './helpers/read-css.js';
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
    /Added 1 playlist, 1 image.*Could not refresh station images: The folder could not be read\./);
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
  await assert.rejects(importMediaPack(file, send), /Added 1 playlist, 1 favorite, 1 image.*could not be saved/i);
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
  const ownerDocument = {};
  function element(children = {}) {
    const el = new EventTarget();
    return Object.assign(el, {
      querySelector: key => children[key], click() { this.dispatchEvent(new Event('click')); },
      disabled: false, setAttribute(key, value) { this[key] = value; },
      getAttribute(key) { return this[key] ?? null; }, removeAttribute(key) { delete this[key]; },
      append(...nodes) { this.nodes = nodes; },
      dataset: {}, value: '', textContent: '', ownerDocument,
      focus() { if (!this.disabled && !this.hidden) ownerDocument.activeElement = this; },
      replaceChildren(...rows) { this.rows = rows; },
    });
  }
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => element(), createTextNode: text => ({ textContent: text }) };
  t.after(() => { globalThis.document = originalDocument; });
  const choices = element();
  choices.parentElement = {};
  choices.querySelectorAll = () => (choices.rows || []).map(label => label.nodes[0]);
  const errorLine = element(), submit = element(), firstType = element(), fields = element();
  errorLine.id = 'pack-dialog-error';
  const elapsed = element();
  const progress = element({ '[data-pack-elapsed]': elapsed });
  progress.hidden = true;
  const form = element({ '.pack-dialog-error': errorLine, '[data-pack-progress]': progress,
    '.pack-dialog-fields': fields,
    '[type="submit"]': submit, '[data-pack-playlists]': choices, '[name="type"]': firstType });
  let now = 0;
  const intervals = new Set();
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', (tick, delay) => {
    assert.equal(delay, 1000);
    intervals.add(tick);
    return tick;
  });
  t.mock.method(globalThis, 'clearInterval', tick => intervals.delete(tick));
  function advance(seconds) {
    now += seconds * 1000;
    for (const tick of intervals) tick();
  }
  form.elements = { packName: element(), include_tokens: element() };
  const cancel = element();
  const unavailable = element();
  unavailable.disabled = true;
  const controls = [form.elements.packName, element(), firstType, element(), element(), element(),
    form.elements.include_tokens, cancel, submit];
  form.elements = Object.assign([...controls, unavailable], form.elements);
  function assertLocked(busy) {
    assert.equal(fields['aria-busy'], busy ? 'true' : undefined);
    assert.equal(form['aria-busy'], undefined);
    assert.equal(progress.hidden, !busy);
    if (busy) {
      assert.equal(dialog.open, true);
      assert.equal(status.dataset.state, undefined);
      assert.equal(title.textContent, '');
    }
    assert.equal(intervals.size, busy ? 1 : 0);
    if (!busy) assert.equal(elapsed.textContent, '');
    for (const control of controls) assert.equal(control.disabled, busy);
    assert.equal(unavailable.disabled, true);
  }
  const dialog = element({ form, '[data-pack-cancel]': cancel });
  dialog.isConnected = true;
  dialog.showModal = () => {
    assert.equal(status.dataset.state, undefined);
    assert.equal(title.textContent, '');
    assert.deepEqual(checklist.rows, []);
    dialog.open = true;
  };
  const statesOnClose = [];
  dialog.close = () => {
    if (!dialog.open) return;
    statesOnClose.push(status.dataset.state);
    dialog.open = false;
    ownerDocument.activeElement = undefined;
    setImmediate(() => dialog.dispatchEvent(new Event('close')));
  };
  const title = element(), details = element(), notice = element();
  const checklist = element();
  const lines = tone => checklist.rows.filter(row => row.className === 'is-' + tone).map(row => row.textContent);
  const status = element({ '[data-pack-checklist]': checklist, '[data-pack-title]': title, '[data-pack-details]': details, '[data-pack-notice]': notice });
  status.scrollIntoView = t.mock.fn();
  const folder = element(), upload = element(), exp = element(), imp = element();
  const row = element({ dialog, '[role="status"]': status, '[data-pack-folder]': folder,
    'input[type="file"]': upload, '[data-pack-export]': exp, '[data-pack-import]': imp });
  row.isConnected = true;
  let notifyDetach;
  const originalMutationObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { notifyDetach = this.callback; }
    disconnect() { notifyDetach = undefined; }
  };
  t.after(() => { globalThis.MutationObserver = originalMutationObserver; });
  const calls = [];
  let createError, flushError, finishFlush, finishExport;
  let listError, importError, duplicatesOnly;
  let exportSummary = { playlists: 2, favorites: 1, placeholders: 1, categories: 0, images: 1 };
  let localFavorites = 0;
  let playlists = [];
  const literalName = '<img src=x onerror=alert(1)>';
  let wait = false;
  const dispose = bindPackControls(element({ '[data-media-packs]': row }), {
    list: async () => {
      if (listError) throw listError;
      return playlists;
    }, flush: async () => {
      calls.push('flush');
      if (flushError) throw flushError;
      if (wait) await new Promise(resolve => { finishFlush = resolve; });
      return { saved: true };
    },
    create: async options => {
      calls.push(options);
      if (createError) throw createError;
      if (wait) await new Promise(resolve => { finishExport = resolve; });
      return { filename: 'News-pack.zip', path: 'E:/Portable/downloads/News-pack.zip', skipped_images: 1,
        placeholder_names: ['ONE Championship TV'], token_streams: 1,
        playlist_results: [
          { name: 'News', status: 'added', added: 5, skipped: 0 },
          { name: 'PLEX', status: 'partial', added: 120, skipped: 45 },
          { name: 'Local', status: 'skipped', added: 0, skipped: 3 },
          ...playlists.map(({ name }) => ({ name, status: 'added', added: 1 })),
        ],
        omitted_urls: 2, promoted_backups: 1, local_favorites: localFavorites, summary: exportSummary,
        withheld_reasons: { credential: 1, not_public_address: 1 }, withheld_images: 1, omitted_logos: 2 };
    },
    openFolder: async () => calls.push('Downloads'),
    importFile: async f => {
      assert.equal(f, file);
      if (importError) throw importError;
      if (duplicatesOnly) return { name: 'News', summary: { playlists_skipped: 2, favorites_skipped: 18 } };
      return { name: 'News', omitted_urls: 4, promoted_backups: 1,
      playlist_results: [{ name: 'Mine', status: 'skipped', duplicate: true, added: 0, skipped: 10 }],
      withheld_reasons: { credential: 1, mystery_reason: 1, opaque_token: 1, credential_path: 1 }, skipped_unsupported_favorites: 2, summary: {
      playlists: 2, favorites: 18, placeholders: 2, categories: 3, images: 10, playlists_skipped: 1, favorites_skipped: 0, categories_skipped: 2,
    } }; },
  });
  async function settle() {
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
  }
  exp.click();
  assert.equal(status.dataset.state, 'busy');
  assert.equal(title.textContent, 'Loading playlists...');
  assert.equal(progress.hidden, true);
  await settle();
  assert.equal(status.dataset.state, undefined);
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
  submitForm();
  assert.equal(dialog.open, true);
  assert.match(errorLine.textContent, /pack name/i);
  assert.equal(ownerDocument.activeElement, form.elements.packName);
  assert.equal(form.elements.packName['aria-invalid'], 'true');
  assert.equal(form.elements.packName['aria-describedby'], errorLine.id);
  assert.equal(status.dataset.state, undefined);
  assertLocked(false);
  form.elements.packName.value = ' News ';
  selectedType = '';
  submitForm();
  assert.equal(ownerDocument.activeElement, firstType);
  assert.equal(form.elements.packName['aria-invalid'], undefined);
  assert.equal(firstType['aria-invalid'], 'true');
  assert.match(errorLine.textContent, /media type/i);
  assert.deepEqual(calls, []);
  selectedType = 'radio';
  for (const failure of ['Profile write failed', 'Server refused export', 'Failed to fetch']) {
    flushError = failure.startsWith('Profile') && new Error(failure);
    createError = new Error(failure);
    submitForm();
    assertLocked(true);
    assert.equal(errorLine.textContent, '');
    assert.equal(firstType['aria-invalid'], undefined);
    advance(5);
    assert.equal(elapsed.textContent, '(5s)');
    await settle();
    assert.equal(dialog.open, true);
    assert.equal(errorLine.textContent, failure);
    assert.equal(status.dataset.state, undefined);
    assert.equal(details.textContent, '');
    assert.equal(ownerDocument.activeElement, submit);
    assertLocked(false);
  }
  calls.length = 0;
  createError = null;
  wait = true;
  submitForm();
  assertLocked(true);
  assert.equal(elapsed.textContent, '(0s)');
  assert.equal(ownerDocument.activeElement, progress);
  advance(1);
  assert.equal(elapsed.textContent, '(1s)');
  finishFlush();
  await settle();
  assertLocked(true);
  for (let second = 2; second <= 65; second++) {
    advance(1);
    assert.equal(elapsed.textContent, '(' + second + 's)');
  }
  cancel.click();
  assert.equal(dialog.dispatchEvent(new Event('cancel', { cancelable: true })), false);
  assert.equal(dialog.open, true);
  submitForm();
  finishExport();
  await settle();
  assert.equal(dialog.open, false);
  assert.deepEqual(statesOnClose, [undefined], 'normal close must not flash background progress');
  assertLocked(false);
  assert.equal(status.dataset.state, 'success');
  assert.equal(title.textContent, 'Media Pack exported');
  assert.match(notice.textContent, /Include stream links with access tokens/);
  assert.deepEqual(lines('ok'), ['1 station image included', 'News - 5 channels included']);
  assert.deepEqual(lines('warn'), ['1 favorite needs a stream URL - ONE Championship TV',
    'PLEX - 120 included, 45 skipped (private or unsupported links)']);
  assert.ok(lines('skipped').includes('Local - 3 channels skipped (private or unsupported links)'));
  assert.ok(lines('skipped').includes('2 images skipped'));
  assert.deepEqual(status.scrollIntoView.mock.calls.at(-1).arguments, [{ block: 'nearest' }]);
  assert.deepEqual(calls, ['flush', { name: 'News', description: 'Daily', media_types: ['radio'],
    playlist_ids: [], include_favorites: true, include_images: false, include_tokens: false }]);
  assert.equal(details.textContent, 'Saved News-pack.zip in Downloads. Included 2 playlists, 1 favorite, 1 image.');
  assert.equal(folder.hidden, false);
  assert.equal(ownerDocument.activeElement, folder);
  folder.click();
  assert.equal(calls.at(-1), 'Downloads');
  wait = false;
  playlists = Array.from({ length: 14 }, (_, i) => ({ id: String(i), name: i ? 'Station ' + i : literalName }));
  exp.click();
  await settle();
  const firstPlaylist = choices.querySelectorAll()[0];
  firstPlaylist.checked = false;
  firstPlaylist.disabled = true;
  form.elements.include_tokens.checked = true;
  submitForm();
  await settle();
  assert.equal(calls.at(-1).include_tokens, true);
  assert.match(notice.textContent, /Do not share/);
  assert.ok(lines('ok').includes(literalName + ' - 1 channel included'));
  for (const summary of [undefined, { playlists: 0, favorites: 0, categories: 0, images: 0 }]) {
    exportSummary = summary;
    exp.click();
    await settle();
    assert.equal(form.elements.include_tokens.checked, true);
    assert.equal(choices.querySelectorAll()[0].checked, false);
    assert.equal(choices.querySelectorAll()[0].disabled, true);
    submitForm();
    await settle();
    assert.equal(details.textContent, 'Saved News-pack.zip in Downloads.' + (summary ? ' No items were included.' : ''));
  }
  for (const count of [1, 31]) {
    localFavorites = count;
    exp.click();
    await settle();
    submitForm();
    await settle();
    assert.ok(lines('skipped').includes(count + ' local file favorite' + (count === 1 ? '' : 's')
      + ' skipped (on this computer only)'));
  }
  localFavorites = 0;
  upload.addEventListener('click', () => calls.push('picker'));
  imp.click();
  assert.equal(calls.at(-1), 'picker');
  const beforeImport = status.scrollIntoView.mock.callCount();
  upload.files = [file];
  upload.dispatchEvent(new Event('change'));
  assert.equal(status.dataset.state, 'busy');
  assert.equal(title.textContent, 'Importing media pack...');
  assertLocked(false);
  await settle();
  assert.equal(status.dataset.state, 'success');
  assert.equal(title.textContent, 'Media Pack imported');
  assert.equal(notice.textContent, '');
  assert.equal(status.scrollIntoView.mock.callCount(), beforeImport + 1);
  assert.equal(details.textContent, 'Imported "News". Added 2 playlists, 18 favorites, 3 categories, 10 images.');
  assert.ok(lines('ok').includes('16 favorites ready to play'));
  assert.deepEqual(lines('warn'), ['2 favorites need stream URLs']);
  assert.ok(lines('skipped').includes('Mine - skipped (already saved)'));
  assert.ok(lines('skipped').includes('2 categories skipped (limit reached)'));
  assert.equal(upload.value, '');
  assert.equal(folder.hidden, true);
  duplicatesOnly = true;
  upload.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(details.textContent, 'Imported "News". No new items were added.');
  assert.deepEqual(lines('skipped'), ['18 favorites skipped (already saved)', '2 playlists skipped (already saved)']);
  importError = new Error('Invalid pack ZIP');
  upload.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(status.dataset.state, 'error');
  assert.equal(details.textContent, 'Invalid pack ZIP');
  assert.deepEqual(checklist.rows, []);
  assert.equal(imp.disabled, false);

  listError = new Error('Playlists unavailable');
  exp.click();
  assert.equal(status.dataset.state, 'busy');
  await settle();
  assert.equal(status.dataset.state, 'error');
  assert.equal(details.textContent, listError.message);
  assert.equal(dialog.open, false);
  listError = null;

  exp.click();
  await settle();
  cancel.click();
  await settle();
  assert.equal(ownerDocument.activeElement, exp);

  exp.click();
  await settle();
  wait = true;
  submitForm();
  assertLocked(true);
  dialog.close();
  await settle();
  assert.equal(intervals.size, 0, 'programmatic close ends the timer while export is pending');
  assert.equal(progress.hidden, true);
  assert.equal(elapsed.textContent, '');
  assert.equal(status.dataset.state, 'busy');
  assert.equal(title.textContent, 'Exporting media pack...');
  assert.equal(ownerDocument.activeElement, status);
  finishFlush();
  await settle();
  assert.equal(status.dataset.state, 'busy');
  finishExport();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, 'success');
  assert.equal(title.textContent, 'Media Pack exported');
  assert.equal(ownerDocument.activeElement, folder);

  exp.click();
  await settle();
  createError = new Error('Export failed after close');
  submitForm();
  dialog.close();
  await settle();
  assert.equal(status.dataset.state, 'busy');
  finishFlush();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, 'error');
  assert.equal(details.textContent, createError.message);
  assert.equal(ownerDocument.activeElement, exp);
  createError = null;

  exp.click();
  await settle();
  submitForm();
  dialog.close();
  wait = false;
  finishFlush();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, 'success', 'a queued close must not replace a completed export with busy');
  assert.equal(ownerDocument.activeElement, folder);

  exp.click();
  await settle();
  wait = true;
  submitForm();
  assertLocked(true);
  dialog.isConnected = false;
  notifyDetach();
  assert.equal(intervals.size, 0);
  assert.equal(progress.hidden, true);
  assert.equal(elapsed.textContent, '');
  wait = false;
  finishFlush();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, 'success');

  dialog.isConnected = true;
  exp.click();
  await settle();
  wait = true;
  submitForm();
  dialog.close();
  await settle();
  assert.equal(status.dataset.state, 'busy');
  dialog.isConnected = row.isConnected = false;
  notifyDetach();
  assert.equal(status.dataset.state, undefined);
  assert.equal(title.textContent, '');
  wait = false;
  finishFlush();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, undefined);

  dialog.isConnected = row.isConnected = true;
  exp.click();
  await settle();
  wait = true;
  submitForm();
  assertLocked(true);
  dialog.close();
  await settle();
  assert.equal(status.dataset.state, 'busy');
  dispose();
  assert.equal(intervals.size, 0);
  assert.equal(notifyDetach, undefined);
  assert.equal(dialog.open, false);
  assert.equal(status.dataset.state, undefined);
  assert.equal(title.textContent, '');
  wait = false;
  finishFlush();
  await settle();
  assertLocked(false);
  assert.equal(status.dataset.state, undefined);
  assert.equal(title.textContent, '');
});

test('Settings places the accessible pack dialog and file picker beside Backup', () => {
  const read = path => readFileSync(new URL('../src/lib/' + path, import.meta.url), 'utf8');
  const settings = readSettingsSourceSync();
  assert.match(settings, /<h3>Data<\/h3>[\s\S]*?data-media-packs/);
  assert.match(settings, /data-act="backup-open-folder"[\s\S]*?data-media-packs[\s\S]*?data-station-images/);
  assert.match(settings, /<dialog class="pack-dialog" aria-labelledby="pack-dialog-title">/);
  assert.match(settings, /<form novalidate>/);
  assert.match(settings, /name="include_tokens" aria-describedby="pack-token-warning" \/>/);
  assert.match(settings, /Do not share packs exported with this checked/);
  assert.match(settings, /id="pack-settings-status" role="status" aria-live="polite"/);
  const banner = settings.slice(settings.indexOf('id="pack-settings-status"'), settings.indexOf('<dialog class="pack-dialog"'));
  assert.match(banner, /class="pack-spinner" aria-hidden="true"/);
  assert.match(banner, /role="progressbar" aria-labelledby="pack-busy-title"/);
  const progress = settings.slice(settings.indexOf('<div data-pack-progress'), settings.indexOf('data-pack-cancel'));
  assert.match(progress, /class="pack-spinner" aria-hidden="true"/);
  assert.match(progress, /id="pack-progress-title">Exporting media pack/);
  assert.match(progress, /role="timer" data-pack-elapsed/);
  assert.match(progress, /role="progressbar" aria-labelledby="pack-progress-title"/);
  assert.match(settings, /class="pack-dialog-fields"[\s\S]*?pack-token-warning[^>]*>[^<]*<\/span>\s*<\/div>\s*<div class="pack-dialog-footer">/);
  const css = readCssSync('src/styles/base.css');
  assert.match(css, /#pack-settings-status:not\(\[data-state="busy"\]\) :is\(\.pack-spinner, \.pack-progress-track\) \{ display: none/);
  assert.match(css, /prefers-reduced-motion: no-preference\) \{\s*\.pack-spinner \{ animation: pack-spin/);
  assert.match(settings, /<ul data-pack-checklist/);
  assert.match(settings, /id="pack-dialog-error" class="pack-dialog-error" role="alert"><\/p>/);
  assert.match(settings, /type="file" accept="\.zip"/);
  assert.match(settings, /bindPackControls\(root\)/);
  assert.match(settings, /function close\(\) \{[\s\S]*?stopPackControls\(\);/);
  const ui = read('packs.js');
  assert.match(ui, /flush = flushProfileHandoff, create = exportMediaPack/);
  assert.match(ui, /dialog.showModal\(\)/);
});
