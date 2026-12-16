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

// Group reason codes that share a display label before ranking the counts.
const OTHER_REASON = ['other reason', 'other reasons'];
const WITHHELD_REASONS = [
  [['credential', 'credential_path'], ['private credential', 'private credentials']],
  [['opaque_token'], ['access token', 'access tokens']],
  [['not_public_address'], ['local address', 'local addresses']],
  [['nested_address'], ['address inside an address', 'addresses inside addresses']],
  [['unsafe_value', 'unsafe_path'], ['unsafe address', 'unsafe addresses']],
];
const reasonLabels = new Map(WITHHELD_REASONS.flatMap(([keys, label]) => keys.map((key) => [key, label])));
const plural = (n, [one, many]) => n + ' ' + (n === 1 ? one : many);

// "(3 private credentials, 1 local address)": the two most common reasons, the rest as "other".
function reasonsMessage(reasons) {
  if (!reasons || typeof reasons !== 'object' || Array.isArray(reasons)) return '';
  const totals = new Map();
  for (const [key, value] of Object.entries(reasons)) {
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) continue;
    const label = reasonLabels.get(key) ?? OTHER_REASON;
    totals.set(label, (totals.get(label) || 0) + n);
  }
  const ranked = [...totals].sort((a, b) => (a[0] === OTHER_REASON) - (b[0] === OTHER_REASON) || b[1] - a[1]);
  const shown = ranked.slice(0, 2).filter(([label]) => label !== OTHER_REASON);
  const rest = ranked.reduce((sum, [, n]) => sum + n, 0) - shown.reduce((sum, [, n]) => sum + n, 0);
  const parts = shown.map(([label, n]) => plural(n, label));
  if (rest) parts.push(plural(rest, OTHER_REASON));
  return parts.length ? ' (' + parts.join(', ') + ')' : '';
}

function filterMessage({
  omitted_urls, omitted_streams, promoted_backups, skipped_images, local_favorites,
  withheld_reasons, skipped_unsupported_favorites, withheld_images, omitted_logos,
}) {
  const counts = [];
  // Favorites of files on this computer cannot be shared, so say why they are not in the pack.
  if (local_favorites) counts.push(local_favorites + ' local-file ' + (local_favorites === 1 ? 'favorite' : 'favorites') + ' left out');
  if (skipped_unsupported_favorites > 0) {
    counts.push(plural(skipped_unsupported_favorites, ['unsupported favorite', 'unsupported favorites']) + ' left out');
  }
  if (skipped_images) counts.push(skipped_images + ' skipped ' + (skipped_images === 1 ? 'image' : 'images'));
  if (withheld_images > 0) counts.push(plural(withheld_images, ['withheld image', 'withheld images']));
  if (omitted_logos > 0) counts.push(plural(omitted_logos, ['omitted logo', 'omitted logos']));
  if (omitted_urls) {
    counts.push(omitted_urls + ' withheld ' + (omitted_urls === 1 ? 'address' : 'addresses') + reasonsMessage(withheld_reasons));
  }
  if (omitted_streams) counts.push(plural(omitted_streams, ['withheld stream', 'withheld streams']));
  if (promoted_backups) counts.push(promoted_backups + ' promoted ' + (promoted_backups === 1 ? 'backup' : 'backups'));
  return counts.length ? ' ' + counts.join(', ') + '.' : '';
}

function exportNotice(result, privateTransfer) {
  const lines = [];
  const names = result.withheld_names;
  const placeholders = result.summary?.placeholders ?? result.placeholders;
  if (placeholders) {
    const labels = result.placeholder_names || names || [];
    lines.push(plural(placeholders, ['placeholder needs a stream URL', 'placeholders need stream URLs'])
      + (labels.length ? ' (' + labels.join(', ') + (labels.length < placeholders ? ', ...' : '') + ')' : '') + '.');
  } else if (Array.isArray(names) && names.length) {
    const prefix = result.omitted_streams > names.length ? 'Omitted channels include ' : 'Left out ';
    lines.push(prefix + names.join(', ') + '.');
  }
  if (privateTransfer) lines.push('Private transfer only. Do not share this pack.');
  else if (result.token_streams) {
    lines.push(plural(result.token_streams, ['entry needs', 'entries need'])
      + ' an access token. For a private backup, select "Include stream links with access tokens".');
  }
  return lines.join('\n');
}

function includedMessage(summary) {
  if (!summary) return '';
  const counts = [[summary.playlists, 'playlist', 'playlists'], [summary.favorites, 'favorite', 'favorites'],
    [summary.categories, 'category', 'categories'], [summary.images, 'station image', 'station images']]
    .filter(([n]) => n > 0).map(([n, one, many]) => n + ' ' + (n === 1 ? one : many));
  return counts.length ? ' Included ' + counts.join(', ') + '.' : ' No items were included.';
}

function importMessage({ name, summary: s, ...filter }) {
  const counts = [[s.playlists, 'playlist', 'playlists'], [s.favorites, 'favorite', 'favorites'],
    [s.categories, 'category', 'categories'], [s.images, 'station image', 'station images']];
  const pending = s.placeholders ?? filter.placeholders;
  const added = counts.some(([n]) => n > 0)
    ? counts.map(([n = 0, one, many]) => {
      const needed = one === 'favorite' && pending ? ' (' + plural(pending, ['needs a stream URL', 'need stream URLs']) + ')' : '';
      return '+' + plural(n, [one, many]) + needed;
    }).join(', ')
    : 'No new items were added';
  const skipped = (s.playlists_skipped || 0) + (s.favorites_skipped || 0);
  const limits = [];
  if (s.categories_skipped) limits.push(s.categories_skipped + (s.categories_skipped === 1 ? ' category' : ' categories') + ' skipped at the limit');
  if (s.names_skipped) limits.push(s.names_skipped + (s.names_skipped === 1 ? ' favorite name' : ' favorite names') + ' skipped at the limit');
  return 'Imported "' + name + '": ' + added + (skipped ? ' (' + skipped + ' duplicate' + (skipped === 1 ? '' : 's') + ' skipped)' : '')
    + (limits.length ? ' (' + limits.join(', ') + ')' : '') + '.' + filterMessage(filter);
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
  const notice = status.querySelector('[data-pack-notice]');
  const open = row.querySelector('[data-pack-folder]');
  const file = row.querySelector('input[type="file"]');
  const exportButton = row.querySelector('[data-pack-export]');
  const importButton = row.querySelector('[data-pack-import]');
  const errorLine = form.querySelector('.pack-dialog-error');
  const submit = form.querySelector('[type="submit"]');
  const cancel = dialog.querySelector('[data-pack-cancel]');
  const submitLabel = submit.textContent;
  function report(state, heading, message = '', note = '') {
    if (!row.isConnected) return;
    status.dataset.state = state;
    title.textContent = heading;
    details.textContent = message;
    notice.textContent = note;
    if (!dialog.open && (state === 'success' || state === 'error')) status.scrollIntoView?.({ block: 'nearest' });
  }
  function showError(message, field) {
    report('error', 'Media Pack error', message);
    if (dialog.open) {
      errorLine.textContent = message;
      errorLine.hidden = false;
      if (field) field.focus();
      else errorLine.scrollIntoView?.({ block: 'nearest' });
    }
  }
  async function run(action) {
    if (exportButton.disabled) return;
    exportButton.disabled = importButton.disabled = true;
    open.hidden = true;
    title.textContent = details.textContent = notice.textContent = '';
    delete status.dataset.state;
    errorLine.hidden = true;
    try { await action(); }
    catch (error) { showError(error?.message || 'Media pack operation failed.'); }
    finally { exportButton.disabled = importButton.disabled = false; }
  }
  exportButton.addEventListener('click', () => run(async () => {
    report('busy', 'Loading playlists...');
    const playlists = await list();
    if (!row.isConnected) return;
    const choices = form.querySelector('[data-pack-playlists]');
    choices.replaceChildren();
    choices.parentElement.hidden = !playlists.length;
    for (const entry of playlists) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'playlist';
      input.value = entry.id;
      input.checked = true;
      label.append(input, document.createTextNode(entry.name));
      choices.append(label);
    }
    if (!form.elements.packName.value.trim()) {
      form.elements.packName.value = (playlists.length === 1 && playlists[0].name?.trim()) || 'My Media Pack';
    }
    form.elements.include_tokens.checked = false;
    title.textContent = '';
    delete status.dataset.state;
    dialog.showModal();
    form.elements.packName.focus();
  }));
  dialog.addEventListener('close', () => (open.hidden ? exportButton : open).focus({ preventScroll: true }));
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  cancel.addEventListener('click', () => { if (!cancel.disabled) dialog.close(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled || !dialog.open) return;
    const data = new FormData(form);
    const name = String(data.get('packName') || '').trim();
    if (!name) return showError('Enter a pack name.', form.elements.packName);
    const types = data.getAll('type');
    if (!types.length) return showError('Choose at least one media type.', form.querySelector('[name="type"]'));
    void run(async () => {
      cancel.disabled = submit.disabled = true;
      submit.textContent = 'Exporting media pack...';
      report('busy', submit.textContent);
      const includeTokens = data.has('include_tokens');
      try {
        const flushed = await flush();
        if (!flushed?.saved) throw new Error(flushed?.error?.message || 'Could not save your latest profile before exporting.');
        const result = await create({
          name, description: data.get('description'), media_types: types,
          include_tokens: includeTokens,
          playlist_ids: data.getAll('playlist'), include_favorites: data.has('favorites'), include_images: data.has('images'),
        });
        if (!result?.filename || !result.path) throw new Error('The app did not confirm where the pack was saved.');
        open.hidden = false;
        dialog.close();
        report('success', 'Media Pack exported',
          'Saved ' + result.filename + ' in app downloads (' + result.path + ').'
          + includedMessage(result.summary) + filterMessage(result), exportNotice(result, includeTokens));
      } finally {
        cancel.disabled = submit.disabled = false;
        submit.textContent = submitLabel;
      }
    });
  });
  importButton.addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    const selected = file.files[0];
    file.value = '';
    if (selected) void run(async () => {
      report('busy', 'Importing media pack...');
      report('success', 'Media Pack imported', importMessage(await importFile(selected)));
    });
  });
  open.addEventListener('click', async () => {
    try { await openFolder(); } catch (error) { showError(error?.message || 'Could not open the downloads folder.'); }
  });
}
