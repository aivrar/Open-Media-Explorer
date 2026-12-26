import { controlRequest } from './capture-client.js';
import { fileToBase64 } from './station-image-files.js';
import { getPlaylistItems, loadPlaylists } from './playlists.js';
import { addFavorites, BULK_FAVORITES_LIMIT, favoritesLoaded, getState, isLocalFileFavorite } from './state.js';
import { favoriteNamesSnapshot } from './favorite-names.js';
import { mergeFavoriteNames } from './favorite-rename.js';
import { mergeFavoriteGroups } from './favorite-groups.js';
import { flushProfileHandoff, scheduleProfileHandoff } from './profile-transfer.js';
import { loadStationImages, packPictureKeys, stationImagesSnapshot } from './station-images.js';
import { openDownloadsFolder } from './download-client.js';
import { detectStreamKind } from './item-model.js';
import { stationStreamAddresses } from './station-stream-addresses.js';

async function pictureKeys(request, { ensurePlaylists = false } = {}) {
  // Export can run before any playlist view loaded the saved lists; their channels need keys too.
  if (ensurePlaylists) await loadPlaylists(request);
  if (!getState().favorites.length && !getPlaylistItems().length) return {};
  if (!stationImagesSnapshot().loaded) await loadStationImages({ request });
  return packPictureKeys();
}

export async function exportMediaPack(options, requestImpl = controlRequest) {
  const keys = options.include_images !== false
    && await pictureKeys(requestImpl, { ensurePlaylists: options.playlist_ids?.length !== 0 });
  const body = keys && Object.keys(keys).length ? { ...options, picture_keys: keys } : options;
  return requestImpl('/api/v1/packs/export', { method: 'POST', body });
}

function savedItem(row) {
  const pending = row.needs_url === true;
  const path = pending ? '' : new URL(row.stream_url).pathname.toLowerCase();
  const audio = ['radio', 'audio'].includes(row.type);
  return {
    id: row.id, title: row.title, source: row.source, type: row.type,
    stream_url: row.stream_url, content_rating: row.content_rating,
    stream_kind: pending ? '' : detectStreamKind(path, audio ? 'audio' : 'video'),
    delivery: row.delivery || (['radio', 'tv'].includes(row.type) ? 'live' : 'on-demand'),
    ...(pending && { needsUrl: true, streamUrl: '' }),
    _extra: { artworkUrl: row.artwork_url, playlistName: row.playlist_name, backupStreamUrls: row.backup_urls },
  };
}

function checked(result) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

function mergeFavorites(data, summary) {
  const ids = new Set(getState().favorites.map(item => item.id));
  const fresh = [];
  const memberships = [];
  const names = [];
  for (const row of data.favorites) {
    const id = row.destination_id;
    if (!id) throw new Error('The pack is missing a destination favorite ID.');
    if (!ids.has(id)) {
      fresh.push(savedItem({ ...row, id }));
      ids.add(id);
    }
    memberships.push([id, row.categories]);
    names.push([id, data.favorite_names?.[row.id] || row.custom_name]);
  }
  const result = addFavorites(fresh, { allOrNothing: true });
  if (result.failed || result.leftOut || result.refused) {
    throw new Error('Could not add the pack favorites. Check available storage and the favorite limit, then retry.');
  }
  summary.favorites = result.added;
  summary.placeholders = fresh.filter(item => item.needsUrl).length;
  summary.favorites_skipped = data.favorites.length - result.added;
  const categories = new Set(data.categories);
  for (const [, list] of memberships) for (const name of list) categories.add(name);
  const groups = checked(mergeFavoriteGroups(categories, memberships));
  summary.categories = groups.added;
  summary.categories_skipped = groups.skipped;
  summary.names_skipped = checked(mergeFavoriteNames(names)).skipped;
}

export async function importMediaPack(file, requestImpl = controlRequest) {
  if (!file || !/\.zip$/i.test(file.name)) throw new Error('Choose a media pack .zip file.');
  if (!file.size) throw new Error('The chosen ZIP file is empty.');
  if (file.size > 32 * 1024 * 1024) throw new Error('Choose a ZIP up to 32 MiB.');
  if (!favoritesLoaded()) throw new Error('Your saved favorites must finish loading before importing a pack.');
  const [encoded, keys] = await Promise.all([fileToBase64(file), pictureKeys(requestImpl)]);
  const { names } = favoriteNamesSnapshot();
  const local = getState().favorites.filter(item => !isLocalFileFavorite(item)).map(item => ({
    id: item.id, title: item.title, stream_url: item.stream_url || item.streamUrl,
    effective_main: stationStreamAddresses(item).main,
    custom_name: names.get(item.id) || item.custom_name || '',
  }));
  let data, summary;
  const errors = [];
  try {
    data = await requestImpl('/api/v1/packs/import', {
      method: 'POST', body: { data: encoded, local_favorites: local, picture_keys: keys,
        favorite_room: Math.max(0, BULK_FAVORITES_LIMIT - local.length) },
    });
    summary = { ...data.summary, favorites: 0, placeholders: 0, categories: 0 };
    mergeFavorites(data, summary);
  } catch (error) {
    errors.push(error?.message || 'Media pack import failed.');
  } finally {
    // A lost response can follow a native write. Rescan both stores on retry
    // and on failure, including when the response reported zero new images.
    const [playlists, images] = await Promise.allSettled([
      loadPlaylists(requestImpl, { refresh: true }),
      loadStationImages({ request: requestImpl, afterCurrent: true }),
    ]);
    if (playlists.status === 'rejected') errors.push('Could not refresh playlists.');
    if (images.status === 'rejected') errors.push('Could not refresh station images.');
    else if (images.value?.problem) errors.push('Could not refresh station images: ' + images.value.problem);
    if (summary) scheduleProfileHandoff();
  }
  if (errors.length) {
    const saved = summary ? importMessage({ ...data, summary }).replace(/\.?$/, '. ') : '';
    throw new Error(saved + errors.join(' '));
  }
  return { ...data, placeholders: summary.placeholders, summary };
}

const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

function countsMessage(summary, importing = false) {
  if (!summary) return '';
  const counts = [[summary.playlists, 'playlist'], [summary.favorites, 'favorite'],
    [summary.categories, 'category', 'categories'], [summary.images, 'image']]
    .filter(([n]) => n > 0).map(args => plural(...args));
  if (!counts.length) return importing ? ' No new items were added.' : ' No items were included.';
  return (importing ? ' Added ' : ' Included ') + counts.join(', ') + '.';
}

function importMessage({ name, summary }) {
  return 'Imported "' + name + '".' + countsMessage(summary, true);
}

function exportNotice(result, privateTransfer) {
  if (privateTransfer) return 'Private transfer only. Do not share this pack.';
  return result.token_streams
    ? 'For a backup on your own devices, select "Include stream links with access tokens".' : '';
}

function renderChecklist(list, result, importing) {
  const { summary: s = {}, playlist_results: playlists = [] } = result;
  const rows = [];
  function add(tone, text) {
    const li = document.createElement('li');
    li.className = 'is-' + tone;
    li.textContent = text;
    rows.push(li);
  }
  const pending = s.placeholders ?? result.placeholders ?? 0;
  const ready = s.favorites - pending;
  if (ready > 0) add('ok', plural(ready, 'favorite') + ' ready to play');
  if (pending) {
    const labels = (result.placeholder_names || []).slice(0, 3);
    const more = pending - labels.length;
    const examples = labels.length ? ' - ' + labels.join(', ') + (more > 0 ? ' and ' + more + ' more' : '') : '';
    add('warn', plural(pending, 'favorite needs a stream URL', 'favorites need stream URLs') + examples);
  }
  const verb = importing ? ' added' : ' included';
  if (s.categories) add('ok', plural(s.categories, 'category', 'categories') + verb);
  if (s.images) add('ok', plural(s.images, 'station image') + verb);
  if (result.local_favorites) add('skipped', plural(result.local_favorites, 'local file favorite') + ' skipped (on this computer only)');
  if (result.skipped_unsupported_favorites) {
    add('skipped', plural(result.skipped_unsupported_favorites, 'favorite') + ' skipped (unsupported links)');
  }
  const pictures = (result.skipped_images || 0) + (result.withheld_images || 0);
  if (pictures) add('skipped', plural(pictures, 'image') + ' skipped');
  if (result.omitted_logos) add('skipped', plural(result.omitted_logos, 'station logo') + ' skipped');
  if (s.categories_skipped) add('skipped', plural(s.categories_skipped, 'category', 'categories') + ' skipped (limit reached)');
  if (s.names_skipped) add('skipped', plural(s.names_skipped, 'favorite name') + ' skipped (limit reached)');
  if (s.favorites_skipped) add('skipped', plural(s.favorites_skipped, 'favorite') + ' skipped (already saved)');
  if (!playlists.length) {
    if (s.playlists) add('ok', plural(s.playlists, 'playlist') + verb);
    if (s.playlists_skipped) add('skipped', plural(s.playlists_skipped, 'playlist') + ' skipped (already saved)');
  }
  for (const { name, status, added, skipped, duplicate } of playlists) {
    const label = name + ' - ';
    if (status === 'added') add('ok', label + plural(added, 'channel') + verb);
    else if (status === 'partial') add('warn', label + added + verb + ', ' + skipped + ' skipped (private or unsupported links)');
    else if (duplicate) add('skipped', label + 'skipped (already saved)');
    else add('skipped', label + (skipped ? plural(skipped, 'channel') + ' skipped (private or unsupported links)'
      : 'skipped (no matching channels)'));
  }
  list.replaceChildren(...rows);
  list.scrollTop = 0;
}

export function bindPackControls(root, {
  list = loadPlaylists, flush = flushProfileHandoff, create = exportMediaPack,
  importFile = importMediaPack, openFolder = openDownloadsFolder,
} = {}) {
  const row = root.querySelector('[data-media-packs]');
  const dialog = row.querySelector('dialog');
  const form = dialog.querySelector('form');
  const status = row.querySelector('[role="status"]');
  const title = status.querySelector('[data-pack-title]');
  const details = status.querySelector('[data-pack-details]');
  const checklist = status.querySelector('[data-pack-checklist]');
  const notice = status.querySelector('[data-pack-notice]');
  const open = row.querySelector('[data-pack-folder]');
  const file = row.querySelector('input[type="file"]');
  const exportButton = row.querySelector('[data-pack-export]');
  const importButton = row.querySelector('[data-pack-import]');
  const errorLine = form.querySelector('.pack-dialog-error');
  const fields = form.querySelector('.pack-dialog-fields');
  const progress = form.querySelector('[data-pack-progress]');
  const elapsed = progress.querySelector('[data-pack-elapsed]');
  const submit = form.querySelector('[type="submit"]');
  const cancel = dialog.querySelector('[data-pack-cancel]');
  let busy = false;
  let disposed = false;
  let exportPending = false;
  let exportTimer = null;
  let disconnectObserver;
  let invalidField;

  function canOpenExport() {
    if (disposed) return false;
    for (const node of [root, row, dialog]) {
      if (node.isConnected === false || node.closest?.('[hidden]')) return false;
      for (let current = node; current; current = current.parentElement) {
        if (current.hidden) return false;
      }
    }
    return true;
  }

  function stopExportProgress() {
    if (exportTimer !== null) clearInterval(exportTimer);
    exportTimer = null;
    progress.hidden = true;
    elapsed.textContent = '';
  }

  function clearStatus() {
    delete status.dataset.state;
    title.textContent = details.textContent = notice.textContent = '';
    checklist.replaceChildren();
  }

  function clearBusyStatus() {
    if (status.dataset.state === 'busy') clearStatus();
  }

  function handleExportDetach() {
    if (dialog.isConnected && row.isConnected) return;
    stopExportProgress();
    clearBusyStatus();
    if (dialog.open) dialog.close();
  }

  function startExportProgress() {
    const started = performance.now();
    progress.hidden = false;
    elapsed.textContent = '(0s)';
    exportTimer = setInterval(() => {
      if (!dialog.isConnected || !row.isConnected) return handleExportDetach();
      if (!dialog.open) return stopExportProgress();
      elapsed.textContent = '(' + Math.floor((performance.now() - started) / 1000) + 's)';
    }, 1000);
    if (typeof MutationObserver === 'function' && dialog.ownerDocument) {
      disconnectObserver = new MutationObserver(handleExportDetach);
      disconnectObserver.observe(dialog.ownerDocument, { childList: true, subtree: true });
    }
    progress.focus({ preventScroll: true });
  }

  function finishExportProgress() {
    exportPending = false;
    stopExportProgress();
    disconnectObserver?.disconnect();
    disconnectObserver = undefined;
  }

  function report(state, heading, message = '', note = '', result, importing = false) {
    if (disposed || !row.isConnected) return;
    status.dataset.state = state;
    title.textContent = heading;
    details.textContent = message;
    notice.textContent = note;
    if (result) renderChecklist(checklist, result, importing);
    else checklist.replaceChildren();
    if (!dialog.open && (state === 'success' || state === 'error')) status.scrollIntoView?.({ block: 'nearest' });
  }

  function clearDialogError() {
    invalidField?.removeAttribute('aria-invalid');
    invalidField?.removeAttribute('aria-describedby');
    invalidField = undefined;
    errorLine.textContent = '';
  }

  function showError(message, field) {
    if (disposed) return;
    if (!dialog.open || !dialog.isConnected) return report('error', 'Media Pack error', message);
    clearDialogError();
    errorLine.textContent = message;
    if (field) {
      invalidField = field;
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', errorLine.id);
      field.focus();
    } else errorLine.scrollIntoView?.({ block: 'nearest' });
  }
  async function run(action) {
    if (busy || disposed) return;
    busy = true;
    const exportDisabled = exportButton.disabled;
    const importDisabled = importButton.disabled;
    exportButton.disabled = importButton.disabled = true;
    open.hidden = true;
    clearStatus();
    clearDialogError();
    try { await action(); }
    catch (error) { showError(error?.message || 'Media pack operation failed.'); }
    finally {
      exportButton.disabled = exportDisabled;
      importButton.disabled = importDisabled;
      busy = false;
      clearBusyStatus();
      if (!disposed && row.isConnected && row.ownerDocument?.activeElement === status) {
        (open.hidden ? exportButton : open).focus({ preventScroll: true });
      }
    }
  }
  exportButton.addEventListener('click', () => !dialog.open && run(async () => {
    report('busy', 'Loading playlists...');
    const playlists = await list();
    if (!canOpenExport()) return;
    const choices = form.querySelector('[data-pack-playlists]');
    const previous = new Map([...choices.querySelectorAll('input')].map(input => [input.value, input]));
    const labels = [];
    choices.parentElement.hidden = !playlists.length;
    for (const entry of playlists) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'playlist';
      input.value = entry.id;
      const saved = previous.get(entry.id);
      input.checked = saved?.checked ?? true;
      input.disabled = saved?.disabled ?? false;
      label.append(input, document.createTextNode(entry.name));
      labels.push(label);
    }
    choices.replaceChildren(...labels);
    if (!form.elements.packName.value.trim()) {
      form.elements.packName.value = (playlists.length === 1 && playlists[0].name?.trim()) || 'My Media Pack';
    }
    clearBusyStatus();
    if (!canOpenExport()) return;
    dialog.showModal();
    form.elements.packName.focus();
  }));
  dialog.addEventListener('close', () => {
    if (dialog.open || disposed || !row.isConnected || !dialog.isConnected) return;
    stopExportProgress();
    clearDialogError();
    if (exportPending) {
      report('busy', 'Exporting media pack...');
      status.focus({ preventScroll: true });
    } else if (!busy) (open.hidden ? exportButton : open).focus({ preventScroll: true });
  });
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  cancel.addEventListener('click', () => { if (!cancel.disabled) dialog.close(); });
  form.addEventListener('input', ({ target }) => {
    if (invalidField && target.name === invalidField.name) clearDialogError();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy || disposed || submit.disabled || !dialog.open) return;
    const data = new FormData(form);
    const name = String(data.get('packName') || '').trim();
    if (!name) return showError('Enter a pack name.', form.elements.packName);
    const types = data.getAll('type');
    if (!types.length) return showError('Choose at least one media type.', form.querySelector('[name="type"]'));
    void run(async () => {
      const enabled = Array.from(form.elements).filter(control => !control.disabled);
      const includeTokens = data.has('include_tokens');
      try {
        fields.setAttribute('aria-busy', 'true');
        for (const control of enabled) control.disabled = true;
        exportPending = true;
        startExportProgress();
        const flushed = await flush();
        if (!flushed?.saved) throw new Error(flushed?.error?.message || 'Could not save your latest profile before exporting.');
        const result = await create({
          name, description: data.get('description'), media_types: types,
          include_tokens: includeTokens,
          playlist_ids: data.getAll('playlist'), include_favorites: data.has('favorites'), include_images: data.has('images'),
        });
        if (!result?.filename || !result.path) throw new Error('The app did not confirm where the pack was saved.');
        if (disposed || !row.isConnected) return;
        exportPending = false;
        if (dialog.open && dialog.isConnected) dialog.close();
        open.hidden = false;
        report('success', 'Media Pack exported',
          'Saved ' + result.filename + ' in Downloads.' + countsMessage(result.summary),
          exportNotice(result, includeTokens), result);
      } finally {
        finishExportProgress();
        for (const control of enabled) control.disabled = false;
        fields.removeAttribute('aria-busy');
        if (!disposed && dialog.open && dialog.isConnected) submit.focus({ preventScroll: true });
      }
    });
  });
  importButton.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const selected = file.files[0];
    file.value = '';
    if (selected && !dialog.open) void run(async () => {
      report('busy', 'Importing media pack...');
      const result = await importFile(selected);
      report('success', 'Media Pack imported', importMessage(result), '', result, true);
    });
  });
  open.addEventListener('click', async () => {
    try { await openFolder(); }
    catch (error) {
      if (!busy && !dialog.open && !open.hidden) showError(error?.message || 'Could not open the downloads folder.');
    }
  });
  return () => {
    disposed = true;
    finishExportProgress();
    clearBusyStatus();
    clearDialogError();
    if (dialog.open) dialog.close();
  };
}
