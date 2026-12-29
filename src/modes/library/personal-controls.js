import { mediaFiles } from '../../lib/computer-dropped-files.js';
import {
  addPlaylistLink, checkDueDynamicPlaylists, exportPlaylist, getPlaylistItems, getPlaylists, importPlaylistFile,
  isDynamicPlaylist, isPlaylistRefreshing, loadPlaylists, looksLikeOnlinePlaylistUrl, playlistImportId,
  playlistsLoaded, REFRESH_MODE_LABELS, REFRESH_MODES, refreshPlaylist, removePlaylist, renamePlaylist,
  suggestPlaylistName, updatePlaylistRefreshSettings,
} from '../../lib/playlists.js';
import { removedFavorites, REMOVED_LIMIT } from '../../lib/removed-favorites.js';
import { openRemovedFavorites } from './removed-favorites-dialog.js';
import { openFavoriteUrlDialog } from './favorite-url-dialog.js';
import { askPlaylistName } from './playlist-name-dialog.js';
import { moveFavoritesToNewIds, planTypeMoves, typeMoveMessage } from '../../lib/favorite-migration.js';
import {
  addFavorites, BULK_FAVORITES_LIMIT, countNewFavorites, getState, isLocalFileFavorite, removeAllFavorites, saveSettings,
} from '../../lib/state.js';
import { FAVORITES_SORT_MANUAL, FAVORITES_SORT_NAME, normalizeFavoritesSort } from '../../lib/favorites-order.js';
import { favoriteGroupsSnapshot, UNCATEGORIZED } from '../../lib/favorite-groups.js';
import { favoriteNamesSnapshot, withFavoriteName } from '../../lib/favorite-names.js';
import { detectStreamKind, safeExternalUrl } from '../../lib/item-model.js';
import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { carriesFiles, isPictureFile, pickPictureFile, pickPlaylistFile } from '../../lib/playlist-drop.js';
import {
  PICTURE_ACCEPT, removePlaylistCover, savePlaylistCover,
} from '../../lib/station-image-files.js';
import {
  onStationImagesChange, playlistCoverSourceForId, playlistCoverStationId, prepareStationPictureKey,
} from '../../lib/station-images.js';
import { isPlaceholderFavorite, stationStreamAddresses } from '../../lib/station-stream-addresses.js';
import { el, setEmptyChip } from './utils.js';
import { ui } from './shell-refs.js';
import { view } from './state.js';
import { isPersonalSource, libraryPool, personalFilters } from './personal.js';
import { normalizePersonalTypes, personalTypeFilterLabels, PERSONAL_TYPES, PLAYLIST_TYPES, togglePersonalType } from './personal-types.js';
import { clearFavoriteSelection, filteredItemsForCurrentView, renderResults, renderStatus, updateSentinelStatus } from './render.js';
import { buildFavoriteCategories, syncFavoriteCategories } from './favorite-categories.js';
import { favoriteTitlesButton, syncFavoriteTitles } from './favorite-titles.js';

function refresh() { renderResults(); renderStatus(); updateSentinelStatus(); }

/** Read the saved playlists if that has not worked yet. A failed read (for
 *  example a busy local server just after start) is tried again each time My
 *  Playlists is opened, instead of leaving the list empty for the session.
 *  The error is shown under the playlist buttons. */
export function ensurePlaylistsLoaded(load = loadPlaylists) {
  if (playlistsLoaded()) {
    if (load === loadPlaylists) void checkDueDynamicPlaylists().catch(() => {});
    return Promise.resolve(true);
  }
  const mountedRoot = ui.root;
  return Promise.resolve().then(() => load()).then(() => {
    if (ui.root === mountedRoot && ui.playlistMessage?.dataset?.loadError === 'true') {
      ui.playlistMessage.textContent = '';
      delete ui.playlistMessage.dataset.loadError;
    }
    if (load === loadPlaylists) void checkDueDynamicPlaylists().catch(() => {});
    return true;
  }, (error) => {
    if (ui.root === mountedRoot && ui.playlistMessage) {
      ui.playlistMessage.textContent = `Your playlists could not be loaded: ${error?.message || 'the app did not answer.'} `
        + 'Open My Playlists again to try again.';
      ui.playlistMessage.dataset.loadError = 'true';
    }
    return false;
  });
}

/** Starring more new channels than this at once asks first: there is no bulk un-star. */
export const STAR_ALL_CONFIRM_ABOVE = 25;

/** Plain-words result of "Star all". */
export function starAllMessage(result) {
  const text = starAllSummary(result);
  return result.eqFailed ? `${text} Equalizer settings for the new favorites could not be saved.` : text;
}

function starAllSummary({ added, already, refused, leftOut, failed }) {
  if (failed) return 'Favorites could not be saved. Nothing was added.';
  if (!added && !already && !refused && !leftOut) return 'No channels are listed to star.';
  if (!added && !refused && !leftOut) return already === 1 ? 'It is already in Favorites.' : `All ${already} are already in Favorites.`;
  if (!added && leftOut) {
    const full = `Favorites is full (limited to ${BULK_FAVORITES_LIMIT}); ${leftOut} not added`;
    const notes = [already && `${already} ${already === 1 ? 'was' : 'were'} already there`, refused && `${refused} could not be added`].filter(Boolean);
    return `${[full, ...notes].join(', ')}.`;
  }
  const parts = [`Added ${added} to Favorites`];
  if (already) parts.push(`${already} ${already === 1 ? 'was' : 'were'} already there`);
  if (leftOut) parts.push(`${leftOut} left out (Favorites is limited to ${BULK_FAVORITES_LIMIT})`);
  if (refused) parts.push(`${refused} could not be added`);
  return `${parts.join('; ')}.`;
}

/** Star every channel My Playlists lists now: the chosen playlist, types and
 *  search, including cards not rendered yet. */
export function starAllListed({ confirmImpl = (text) => globalThis.confirm(text) } = {}) {
  const listed = filteredItemsForCurrentView(libraryPool());
  const count = countNewFavorites(listed);
  if (count > STAR_ALL_CONFIRM_ABOVE && !confirmImpl(`Add ${count} channels to Favorites? There is no undo for all of them at once.`)) {
    return { cancelled: true, message: 'Nothing was starred.' };
  }
  const result = addFavorites(listed);
  return { ...result, cancelled: false, message: starAllMessage(result) };
}

/** "Add as" choices. Auto (the default) gives a channel that does not say
 *  radio or TV the type most channels in the same file say; TV and Radio
 *  give it that type (worldmedia_playlists.py auto_type). */
export const ADD_AS_CHOICES = [['auto', 'Auto'], ['tv', 'TV'], ['radio', 'Radio']];
export const REFRESH_MODE_CHOICES = REFRESH_MODES.map((mode) => [mode, REFRESH_MODE_LABELS[mode]]);

/** Plain-words result of refreshing a dynamic online playlist. */
export function refreshResultMessage(data) {
  const stats = data?.stats || {};
  const total = Number.isInteger(stats.total) ? stats.total : (data?.playlist?.items?.length || 0);
  const added = Number.isInteger(stats.added) && stats.added > 0 ? stats.added : 0;
  const updated = Number.isInteger(stats.updated) && stats.updated > 0 ? stats.updated : 0;
  const removed = Number.isInteger(stats.removed) && stats.removed > 0 ? stats.removed : 0;
  if (!added && !updated && !removed) return 'Already up to date.';
  const parts = [];
  if (added) parts.push(`${added} new`);
  if (updated) parts.push(`${updated} updated`);
  if (removed) parts.push(`${removed} removed`);
  return `Updated ${total} ${total === 1 ? 'item' : 'items'} (${parts.join(', ')}).`;
}

/** Compact relative timestamp for dynamic playlist badges. */
export function formatUpdatedAgo(isoString, now = Date.now()) {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

/** Plain-words result of an import or an added online playlist. `type` is the
 *  "Add as" choice ('auto', 'tv' or 'radio'); with Auto the backend says which
 *  type it chose (`playlist.default_type`) and why (`playlist.auto`). */
export function importResultMessage(data, type = 'tv') {
  const playlist = data?.playlist || {};
  const count = (value) => (Number.isInteger(value) && value > 0 ? value : 0);
  const plural = (number, one, many) => `${number} ${number === 1 ? one : many}`;
  // Entries pointing at this computer or a private network are part of
  // `skipped`; they get their own sentence saying why.
  const skipped = count(playlist.skipped);
  const privateSkipped = Math.min(count(playlist.private), skipped);
  const linked = count(playlist.linked_playlists);
  let text = `${data?.replaced ? 'Updated' : 'Imported'} ${plural(count(playlist.items?.length), 'channel', 'channels')}`;
  if (linked) text += ` from ${plural(linked, 'linked playlist', 'linked playlists')}.`;
  const unsupported = skipped - privateSkipped;
  const duplicates = count(playlist.duplicates);
  if (!linked || unsupported || duplicates) {
    text += `${linked ? ' ' : '; '}${plural(unsupported, 'unsupported entry', 'unsupported entries')} skipped; `
      + `${plural(duplicates, 'duplicate', 'duplicates')} removed.`;
  }
  const failed = count(playlist.linked_failed);
  if (failed) {
    text += ` ${plural(failed, 'linked playlist', 'linked playlists')} could not be loaded and `
      + (failed === 1 ? 'was kept as a single entry.' : 'were kept as single entries.');
  }
  const byteLimited = count(playlist.linked_byte_limited);
  if (byteLimited) {
    text += ` The import reached 8 MiB and kept ${plural(byteLimited, 'linked playlist', 'linked playlists')} as `
      + (byteLimited === 1 ? 'a single entry.' : 'single entries.');
  }
  const truncated = count(playlist.truncated);
  if (truncated) {
    text += ` The import stopped at 5,000 channels. ${plural(truncated, 'channel was', 'channels were')} left out.`;
  }
  if (privateSkipped) {
    text += privateSkipped === 1
      ? ' 1 entry was skipped because it points at this computer or a private network address.'
      : ` ${privateSkipped} entries were skipped because they point at this computer or a private network address.`;
  }
  const defaulted = count(playlist.defaulted);
  if (!defaulted) return text;
  const auto = type === 'auto' ? playlist.auto : '';
  const radio = (auto ? playlist.default_type : type) === 'radio';
  const one = defaulted === 1;
  const as = radio ? 'radio' : 'TV';
  const other = radio ? 'TV' : 'Radio';
  const otherWhat = radio ? (one ? 'a TV channel' : 'TV channels') : (one ? 'a radio station' : 'radio stations');
  text += one
    ? ' 1 channel does not say in the file whether it is radio or TV'
    : ` ${defaulted} channels do not say in the file whether they are radio or TV`;
  if (auto === 'majority') {
    text += `. Most channels in the file that do say are ${as}, so ${one ? 'it was' : 'these were'} added as ${as} too.`
      + ` If that is wrong, choose Add as ${other} and import the file again.`;
  } else {
    text += auto === 'fallback' ? ', and the rest of the file does not decide it,' : ',';
    text += ` so ${one ? 'it was' : 'they were'} added as ${as}.`
      + ` If ${one ? 'it is' : 'they are'} ${otherWhat}, choose Add as ${other} and import the file again.`;
  }
  return text;
}

/** Each saved playlist's channels, taken before an import replaces one. */
export function playlistSnapshot() {
  return new Map(getPlaylists().map((entry) => [entry.id, entry.items]));
}

/** After a playlist was imported again (same name, or the same link), move
 *  favorites whose channel changed between radio and TV to the new channel
 *  (favorite-migration.js). Returns the words to add to the import message. */
export function followTypeChanges(before, data) {
  if (!data?.replaced) return '';
  const old = before.get(data.playlist?.id);
  if (!old) return '';
  const moves = planTypeMoves(old, getPlaylistItems(data.playlist.id), getState().favorites);
  if (moves.size === 0) return '';
  return typeMoveMessage(moveFavoritesToNewIds(moves), moves);
}

/** Remove every favorite after the user agrees. Nothing changes without a yes. */
export function removeAllFavoritesAsked({ confirmImpl = (text) => globalThis.confirm(text) } = {}) {
  const count = getState().favorites.length;
  if (count === 0) return { removed: 0, message: 'There are no favorites to remove.' };
  const what = count === 1 ? 'the 1 favorite' : `all ${count} favorites`;
  if (!confirmImpl(`Remove ${what}? Removed Favorites keeps up to ${REMOVED_LIMIT} entries. To keep a copy, first use Back up my data in Settings > Storage.`)) {
    return { removed: 0, cancelled: true, message: 'Nothing was removed.' };
  }
  const { removed, failed } = removeAllFavorites();
  if (failed === 'curves') {
    return { removed: 0, message: 'Favorites could not be saved, so they were kept, but their own equalizer settings '
      + 'were lost; they now use the main equalizer.' };
  }
  if (failed) return { removed: 0, message: 'Favorites could not be saved. Nothing was removed.' };
  return { removed, message: removed === 1 ? 'The favorite was removed.' : `All ${removed} favorites were removed.` };
}

// Set while the Library is mounted; lets a dropped file use the same import
// path, busy state and messages as the Import playlist button.
let importLocal = null;
let controlsLifetime = null;
let offStationImages = null;
let playlistActionBusy = false;

export function clearPersonalControls() {
  controlsLifetime?.abort();
  controlsLifetime = null;
  importLocal = null;
  playlistActionBusy = false;
  offStationImages?.();
  offStationImages = null;
}

function syncPlaylistCoverControls(selected, isBusy = playlistActionBusy) {
  if (!ui.playlistCover) return;
  const hasCover = Boolean(selected && playlistCoverSourceForId(selected.id));
  ui.playlistCover.disabled = isBusy || !selected;
  ui.playlistCover.classList.toggle('has-cover', hasCover);
  ui.playlistCover.setAttribute('title', !selected
    ? 'Choose a playlist to set a default cover image'
    : hasCover
      ? `Change default cover for ${selected.name} (or drop an image)`
      : `Set default cover for ${selected.name} (or drop an image)`);
  if (ui.playlistClearCover) {
    ui.playlistClearCover.hidden = !hasCover;
    ui.playlistClearCover.disabled = isBusy || !hasCover;
    ui.playlistClearCover.setAttribute('title', hasCover
      ? `Remove default cover for ${selected.name}`
      : 'Remove the default cover image for this playlist');
  }
}

/** Import a local .m3u/.m3u8/.pls/.xspf/.json/.csv/.cue file into My Playlists. `type` ('tv' or 'radio')
 *  overrides the "Add as" choice. Resolves false if the Library is not open. */
export function importLocalPlaylist(file, type = '') {
  return importLocal ? importLocal(file, type) : Promise.resolve(false);
}

function selectControl(label, options, onChange) {
  const select = el('select', { className: 'chip', attrs: { 'aria-label': label, title: label },
    on: onChange && { change: onChange } },
    ...options.map(([value, text]) => el('option', { attrs: { value }, text })));
  if (options.length) select.value = options[0][0];
  return select;
}

/** Sync the pressed states and optionally show which media types are empty. */
export function pressTypeButton(group, value, counts = null) {
  const selected = normalizePersonalTypes(value);
  for (const button of group.children) {
    const type = button.getAttribute('data-type');
    const active = type === '' ? selected.length === 0 : selected.includes(type);
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    setEmptyChip(button, counts ? counts.get(type) || 0 : null, active);
  }
}

// Favorites only. "My order" is the saved order, which the move buttons on
// each card change; "A-Z" sorts by name for display and keeps that order.
const FAVORITES_SORTS = [
  [FAVORITES_SORT_MANUAL, 'My order', 'Your own order. Use the arrows on each favorite to move it.'],
  [FAVORITES_SORT_NAME, 'A\u2013Z', 'By name. Choose My order to arrange favorites by hand.'],
];

/** Shows the saved favorites sort as the pressed button. */
export function syncFavoritesSort() {
  if (!ui.favoritesSort) return;
  const current = normalizeFavoritesSort(getState().settings.favoritesSort);
  for (const button of ui.favoritesSort.children) {
    const value = button.getAttribute('data-sort');
    if (!value) continue;
    button.classList.toggle('is-active', value === current);
    button.setAttribute('aria-pressed', value === current ? 'true' : 'false');
  }
}

function buildFavoritesSort() {
  return el('div', { className: 'personal-sort', attrs: { role: 'group', 'aria-label': 'Sort favorites' } },
    el('span', { className: 'personal-sort-label', text: 'Sort', attrs: { 'aria-hidden': 'true' } }),
    ...FAVORITES_SORTS.map(([value, text, tip]) => el('button', {
      className: 'chip', text, attrs: { type: 'button', 'data-sort': value, 'aria-pressed': 'false', title: tip },
      on: { click: () => {
        // settings-change re-renders the Favorites view and the Tuner dial.
        if (normalizeFavoritesSort(getState().settings.favoritesSort) !== value) saveSettings({ favoritesSort: value });
        syncFavoritesSort();
      } },
    })));
}

/** The whole filtered selection, including items beyond the rendered cards. */
export function libraryExportSelection(format = 'm3u8') {
  if (!isPersonalSource()) return null;
  const filters = personalFilters();
  const favorites = view.activeSource === 'favorites';
  const typeLabels = personalTypeFilterLabels(filters.type, { includeWeb: favorites });
  const type = typeLabels.pop() || 'All';
  const groups = favoriteGroupsSnapshot();
  const { names } = favoriteNamesSnapshot();
  const lists = favorites ? [] : getPlaylists().filter(({ id }) => !view.playlistId || id === view.playlistId);
  const playlistNames = new Map(lists.flatMap(({ name, items }) => items.map((item) => [item.id, name])));
  const collection = favorites
    ? ['Favorites', filters.category === UNCATEGORIZED ? 'Uncategorized' : groups.nameOf(filters.category)].filter(Boolean).join(' - ')
    : lists.length === 1 ? lists[0].name : 'My Playlists';
  // The export service takes one type label and appends it to the filename.
  // Include any earlier labels in the collection, within its 75-character limit.
  const suffix = typeLabels.length ? ` - ${typeLabels.join(' - ')}` : '';
  const exportName = suffix ? [...collection].slice(0, 75 - suffix.length).join('').trimEnd() + suffix : collection;
  const stations = filteredItemsForCurrentView(libraryPool())
    .filter((item) => item.__contentHidden !== true && !isLocalFileFavorite(item) && !isPlaceholderFavorite(item)
      && (format === 'json' || !isWebBookmarkItem(item)))
    .map((item) => {
      const { main, backups } = stationStreamAddresses(item);
      const audio = item.type === 'radio' || item.type === 'audio';
      const stream = main || item.stream_url || item.streamUrl;
      const download = stream ? '' : safeExternalUrl(item.download_url);
      const downloadPath = download ? new URL(download).pathname : '';
      // Only fall back to a download when its address identifies playable media.
      const downloadKind = /\.opus$/i.test(downloadPath) ? 'audio' : detectStreamKind(downloadPath, 'unknown');
      const playableDownload = downloadKind !== 'unknown';
      const url = stream || (playableDownload ? download : '');
      const kind = main ? detectStreamKind(new URL(main).pathname, audio ? 'audio' : 'video')
        : stream ? item.stream_kind : playableDownload ? downloadKind : undefined;
      return {
        name: withFavoriteName(item, names).title,
        type: item.type,
        group: favorites ? groups.nameOf(groups.groupOf(item.id)) || 'Uncategorized' : playlistNames.get(item.id),
        url,
        kind,
        delivery: item.delivery,
        content_rating: item.content_rating,
        headers: main ? undefined : item.capture_headers,
        backups,
        logo: item._extra?.artworkUrl,
        thumbnail: item.thumbnail,
        country: item.country,
        language: item.language,
      };
    });
  return { format, collection: exportName, type, stations };
}

function buildExportControls(message, signal) {
  const format = selectControl('Export format', [['m3u8', 'M3U8'], ['pls', 'PLS'], ['xspf', 'XSPF'], ['json', 'JSON'], ['csv', 'CSV']]);
  let saving = false;
  const button = el('button', { className: 'btn', text: 'Export...', attrs: {
    type: 'button', disabled: '', title: 'No items match this view.',
  }, on: { click: async () => {
    if (saving) return;
    const selection = libraryExportSelection(format.value);
    if (!selection?.stations.length) {
      if (format.value !== 'json' && view.activeSource === 'favorites') {
        message.textContent = 'Web bookmarks can only be exported as JSON. Choose JSON to export them.';
      }
      return;
    }
    saving = true;
    message.textContent = 'Saving playlist...';
    try {
      const { name, skipped } = await exportPlaylist(selection);
      if (signal.aborted) return false;
      message.textContent = `Saved ${name} in Downloads.`
        + (skipped === 1 ? ' 1 item was left out because it had no playable stream address.'
          : skipped ? ` ${skipped} items were left out because they had no playable stream address.` : '');
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = error.message || 'Could not save the playlist.';
    } finally {
      saving = false;
    }
  } } });
  return { format, button };
}

export function buildPersonalControls() {
  clearPersonalControls();
  controlsLifetime = new AbortController();
  const { signal } = controlsLifetime;
  ui.personalControls = el('div', { className: 'personal-controls' });
  // One click per type, instead of opening a dropdown first.
  ui.personalType = el('div', { className: 'personal-type', attrs: { role: 'group', 'aria-label': 'Filter saved items by media type' } },
    ...[['', 'All'], ...PERSONAL_TYPES].map(([value, text]) => el('button', {
      className: 'chip', text, attrs: { type: 'button', 'data-type': value, 'aria-pressed': 'false' },
      on: { click: () => {
        const filters = personalFilters();
        filters.type = togglePersonalType(filters.type, value);
        if (view.activeSource === 'favorites') syncFavoriteCategories();
        refresh();
      } },
    })));
  ui.playlistSelect = selectControl('Choose an imported playlist', [], (event) => {
    view.playlistId = event.target.value;
    syncPersonalControls(); refresh();
  });
  const defaultType = selectControl('Radio or TV, for channels the playlist does not mark. '
    + 'Auto uses what most channels in the same file say, else TV.', ADD_AS_CHOICES, () => {});
  const file = el('input', { attrs: { type: 'file', accept: '.m3u,.m3u8,.pls,.xspf,.json,.csv,.cue', 'aria-label': 'Choose channel playlist' }, style: { display: 'none' } });
  const message = el('span', { className: 'playlist-message', attrs: { role: 'status', 'aria-live': 'polite' } });
  ui.playlistMessage = message;
  const importButton = el('button', { className: 'btn', text: 'Import playlist',
    attrs: { type: 'button', title: 'Import a local .m3u, .m3u8, .pls, .xspf, .json, .csv or .cue channel list. A .json or .csv list needs a url for each station; name, logo, group and type are used when given. A matching filename replaces that playlist; favorites are kept. '
      + 'To change the stations, edit your own playlist file and import it again under the same file name; the copy the app keeps is not meant to be edited by hand.' },
    on: { click: () => file.click() } });
  const linkForm = el('form', { className: 'playlist-link-form', attrs: { 'aria-label': 'Add a channel or playlist link' } });
  linkForm.hidden = true;
  const linkUrl = el('input', { className: 'chip', attrs: {
    type: 'url', required: '', maxlength: '4096', placeholder: 'https://example.com/stream.m3u8 or GitHub M3U link',
    'aria-label': 'Stream or playlist URL', autocomplete: 'off', spellcheck: 'false',
  } });
  const linkName = el('input', { className: 'chip', attrs: {
    type: 'text', maxlength: '40', placeholder: 'Name (optional)', 'aria-label': 'Channel or playlist name', autocomplete: 'off',
  } });
  let linkKindTouched = false;
  const linkRefresh = selectControl('Auto-refresh schedule', REFRESH_MODE_CHOICES, () => {});
  const linkRefreshLabel = el('label', { text: 'Auto-refresh' }, linkRefresh);
  linkRefreshLabel.hidden = true;
  const syncLinkRefreshVisibility = () => { linkRefreshLabel.hidden = linkKind.value !== 'playlist'; };
  const linkKind = selectControl('Link type', [['stream', 'Single channel'], ['playlist', 'Online playlist']], () => {
    linkKindTouched = true;
    syncLinkRefreshVisibility();
  });
  linkUrl.addEventListener('input', () => {
    if (!linkKindTouched && looksLikeOnlinePlaylistUrl(linkUrl.value)) {
      linkKind.value = 'playlist';
      syncLinkRefreshVisibility();
    }
  });
  const saveLink = el('button', { className: 'btn', text: 'Add', attrs: { type: 'submit' } });
  const addLink = el('button', { className: 'btn', text: 'Add link', attrs: { type: 'button', 'aria-expanded': 'false' },
    on: { click: () => {
      linkForm.hidden = !linkForm.hidden;
      addLink.setAttribute('aria-expanded', String(!linkForm.hidden));
      if (!linkForm.hidden) {
        linkKindTouched = false;
        syncLinkRefreshVisibility();
        linkUrl.focus?.();
      }
    } } });
  const cancelLink = el('button', { className: 'btn', text: 'Cancel', attrs: { type: 'button' },
    on: { click: () => { linkForm.hidden = true; addLink.setAttribute('aria-expanded', 'false'); addLink.focus?.(); } } });
  linkForm.append(el('label', { text: 'Link' }, linkUrl), el('label', { text: 'Name (optional)' }, linkName),
    el('label', { text: 'Link contains' }, linkKind), linkRefreshLabel, saveLink, cancelLink,
    el('p', { className: 'playlist-link-help', text: 'Paste a direct TV/radio stream, or select Online playlist for an M3U, PLS, XSPF, JSON or CSV channel list. Adding the same link updates it; favorites are kept. GitHub links and online playlists stay live-refreshable. Website and login pages are not supported.' }));
  ui.playlistLinkForm = linkForm;
  const dynamicBadge = el('span', { className: 'playlist-dynamic-badge' });
  const refreshButton = el('button', { className: 'btn', text: 'Refresh', attrs: {
    type: 'button', title: 'Fetch the latest channels and stream links from this online playlist',
  } });
  const refreshModeSelect = selectControl('Auto-refresh schedule', REFRESH_MODE_CHOICES);
  const dynamicBar = el('div', { className: 'playlist-dynamic-bar' },
    dynamicBadge,
    refreshButton,
    el('label', { className: 'playlist-media-type', text: 'Auto-refresh ' }, refreshModeSelect));
  dynamicBar.hidden = true;
  dynamicBar.style.display = 'none';
  ui.playlistDynamicBar = dynamicBar;
  ui.playlistDynamicBadge = dynamicBadge;
  ui.playlistRefresh = refreshButton;
  ui.playlistRefreshMode = refreshModeSelect;
  const removeButton = el('button', { className: 'btn', text: 'Remove playlist', attrs: {
    type: 'button', title: 'Remove the playlist chosen in the list from My Playlists. Favorites and your own file are kept.',
  } });
  const renameButton = el('button', { className: 'btn', text: 'Rename', attrs: { type: 'button' } });
  const coverFile = el('input', {
    attrs: {
      type: 'file',
      accept: PICTURE_ACCEPT,
      'aria-label': 'Choose default cover image for playlist',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
    style: { display: 'none' },
  });
  coverFile.hidden = true;
  const coverButton = el('button', {
    className: 'btn playlist-cover-btn',
    text: 'Cover',
    attrs: { type: 'button', title: 'Set a default cover image for this playlist (or drop an image)' },
  });
  const clearCoverButton = el('button', {
    className: 'btn playlist-cover-clear',
    text: 'Clear cover',
    attrs: { type: 'button', title: 'Remove the default cover image for this playlist' },
  });
  clearCoverButton.hidden = true;
  ui.playlistRename = renameButton;
  ui.playlistCover = coverButton;
  ui.playlistClearCover = clearCoverButton;
  ui.playlistCoverInput = coverFile;
  ui.playlistRemove = removeButton;
  const starAll = el('button', { className: 'btn', text: 'Star all', attrs: { type: 'button', title: 'Add every channel shown to Favorites' },
    on: { click: () => { if (!busy) message.textContent = starAllListed().message; } } });
  ui.playlistStarAll = starAll;
  let busy = false;
  const selectedPlaylist = () => {
    const lists = getPlaylists();
    return lists.find((entry) => entry.id === view.playlistId) || (lists.length === 1 ? lists[0] : null);
  };
  const setBusy = (value) => {
    if (signal.aborted) return;
    busy = value;
    playlistActionBusy = value;
    importButton.disabled = value;
    for (const control of [addLink, linkUrl, linkName, linkKind, linkRefresh, saveLink, cancelLink]) control.disabled = value;
    defaultType.disabled = value;
    const selected = selectedPlaylist();
    const dynamic = isDynamicPlaylist(selected);
    refreshButton.disabled = value || !dynamic || isPlaylistRefreshing(selected?.id);
    refreshModeSelect.disabled = value || !dynamic;
    renameButton.disabled = value || !(view.playlistId || getPlaylists().length === 1);
    syncPlaylistCoverControls(selected, value);
    removeButton.disabled = value || getPlaylists().length === 0;
    starAll.disabled = value;
    ui.playlistSelect.disabled = value;
  };
  const finishAction = target => {
    if (signal.aborted) return;
    setBusy(false);
    target?.focus?.();
  };
  refreshButton.addEventListener('click', async () => {
    const selected = selectedPlaylist();
    if (busy || !selected || !isDynamicPlaylist(selected)) return;
    setBusy(true);
    refreshButton.textContent = 'Refreshing...';
    message.textContent = 'Refreshing online playlist...';
    try {
      const data = await refreshPlaylist(selected.id);
      if (signal.aborted) return false;
      message.textContent = refreshResultMessage(data);
      syncPersonalControls(); refresh();
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = `${error?.message || 'Could not refresh online playlist.'} Saved channels were kept.`;
      syncPersonalControls();
    } finally {
      if (!signal.aborted) {
        refreshButton.textContent = 'Refresh';
        setBusy(false);
        refreshButton.focus?.();
      }
    }
  });
  refreshModeSelect.addEventListener('change', async () => {
    const selected = selectedPlaylist();
    if (busy || !selected || !isDynamicPlaylist(selected)) return;
    const mode = refreshModeSelect.value;
    setBusy(true);
    try {
      await updatePlaylistRefreshSettings(selected.id, { refreshMode: mode });
      if (signal.aborted) return false;
      message.textContent = `Auto-refresh set to ${REFRESH_MODE_LABELS[mode] || mode}.`;
      syncPersonalControls();
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = error?.message || 'Could not update auto-refresh schedule.';
      syncPersonalControls();
    } finally { finishAction(); }
  });
  linkForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    message.textContent = linkKind.value === 'playlist' ? 'Fetching channel list...' : 'Saving channel link...';
    try {
      await loadPlaylists();
      if (signal.aborted) return false;
      const before = playlistSnapshot();
      const id = await playlistImportId(linkUrl.value, true);
      if (signal.aborted) return false;
      const current = getPlaylists().find((entry) => entry.id === id);
      const name = await askPlaylistName(linkName.value.trim() || current?.name || suggestPlaylistName(linkUrl.value), id,
        current ? 'Replace playlist' : 'Name playlist', current?.name, signal);
      if (signal.aborted) return false;
      if (name === null) { message.textContent = 'Cancelled.'; return; }
      const data = await addPlaylistLink({
        url: linkUrl.value,
        name,
        kind: linkKind.value,
        defaultType: defaultType.value,
        ...(linkKind.value === 'playlist' ? { refreshMode: linkRefresh.value } : {}),
      });
      const changes = followTypeChanges(before, data);
      if (signal.aborted) return false;
      view.playlistId = data.playlist.id;
      message.textContent = (data.kind === 'stream'
        ? 'Channel saved. Select it below to play.'
        : importResultMessage(data, defaultType.value)) + changes;
      linkUrl.value = ''; linkName.value = '';
      linkKindTouched = false;
      linkForm.hidden = true;
      addLink.setAttribute('aria-expanded', 'false');
      syncPersonalControls(); refresh();
      addLink.focus?.();
    } catch (error) { if (!signal.aborted) message.textContent = error.message || 'Could not add this link.'; }
    finally { finishAction(linkForm.hidden ? addLink : linkUrl); }
  });
  importLocal = async (selected, type = '') => {
    if (signal.aborted || !selected || busy) return false;
    if (type === 'tv' || type === 'radio') defaultType.value = type;
    setBusy(true);
    message.textContent = 'Importing playlist...';
    try {
      await loadPlaylists();
      if (signal.aborted) return false;
      const id = await playlistImportId(selected.name);
      if (signal.aborted) return false;
      const existing = getPlaylists().find((entry) => entry.id === id);
      const name = await askPlaylistName(existing?.name || suggestPlaylistName(selected.name), id,
        existing ? 'Replace playlist' : 'Name playlist', existing?.name, signal);
      if (signal.aborted) return false;
      if (name === null) {
        message.textContent = 'Import cancelled.';
        return false;
      }
      const before = playlistSnapshot();
      const data = await importPlaylistFile(selected, defaultType.value, { name });
      const changes = followTypeChanges(before, data);
      if (signal.aborted) return false;
      view.playlistId = data.playlist.id;
      message.textContent = importResultMessage(data, defaultType.value) + changes;
      syncPersonalControls(); refresh();
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = error.message || 'Playlist import failed.';
      return false;
    } finally { finishAction(importButton); }
  };
  file.addEventListener('change', () => {
    const selected = file.files?.[0];
    file.value = '';
    if (!signal.aborted) importLocal(selected);
  });
  renameButton.addEventListener('click', async () => {
    const lists = getPlaylists();
    const selected = lists.find((entry) => entry.id === view.playlistId) || (lists.length === 1 ? lists[0] : null);
    if (busy || !selected) return;
    setBusy(true);
    try {
      const name = await askPlaylistName(selected.name, selected.id, 'Rename playlist', '', signal);
      if (signal.aborted) return false;
      if (name !== null) {
        await renamePlaylist(selected.id, name);
        if (signal.aborted) return false;
        message.textContent = `Renamed playlist to ${name}.`;
      }
    } catch (error) { if (!signal.aborted) message.textContent = error.message || 'Could not rename playlist.'; }
    finally { finishAction(renameButton); }
  });
  const applyPlaylistCover = async (selectedFile) => {
    const selected = selectedPlaylist();
    if (busy || !selected || !selectedFile) return;
    setBusy(true);
    message.textContent = `Saving cover for ${selected.name}...`;
    try {
      const result = await savePlaylistCover(selected, selectedFile);
      if (signal.aborted) return false;
      if (result?.text) message.textContent = result.text;
      syncPersonalControls();
      refresh();
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = error?.message || 'Could not save the playlist cover.';
    } finally { finishAction(coverButton); }
  };
  coverButton.addEventListener('click', () => {
    if (busy || !selectedPlaylist()) return;
    coverFile.click();
  });
  coverFile.addEventListener('change', () => {
    const selectedFile = coverFile.files?.[0];
    coverFile.value = '';
    if (selectedFile) void applyPlaylistCover(selectedFile);
  });
  const isCoverDropAllowed = (dataTransfer) => {
    if (busy || !selectedPlaylist() || !carriesFiles(dataTransfer)) return false;
    const items = Array.from(dataTransfer?.items || []);
    return !items.some((item) => /mpegurl|scpls|xspf|json|csv/i.test(String(item?.type || '')));
  };
  coverButton.addEventListener('dragover', (event) => {
    if (!isCoverDropAllowed(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation?.();
    try { event.dataTransfer.dropEffect = 'copy'; } catch (_) {}
    coverButton.classList.add('is-drop-target');
  });
  coverButton.addEventListener('dragleave', () => {
    coverButton.classList.remove('is-drop-target');
  });
  coverButton.addEventListener('drop', (event) => {
    coverButton.classList.remove('is-drop-target');
    if (!carriesFiles(event.dataTransfer)) return;
    const files = event.dataTransfer.files;
    if (!pickPictureFile(files) && (pickPlaylistFile(files) || mediaFiles(files).length)) return;
    event.preventDefault();
    event.stopPropagation?.();
    if (busy || !selectedPlaylist()) return;
    const dropped = pickPictureFile(event.dataTransfer.files) || event.dataTransfer.files?.[0];
    if (!dropped) return;
    if (!isPictureFile(dropped)) {
      message.textContent = 'Drop a PNG, JPG, WebP or GIF image to set the playlist cover.';
      return;
    }
    void applyPlaylistCover(dropped);
  });
  clearCoverButton.addEventListener('click', async () => {
    const selected = selectedPlaylist();
    if (busy || !selected || !playlistCoverSourceForId(selected.id)) return;
    setBusy(true);
    message.textContent = `Removing cover for ${selected.name}...`;
    try {
      const result = await removePlaylistCover(selected);
      if (signal.aborted) return false;
      if (result?.text) message.textContent = result.text;
      syncPersonalControls();
      refresh();
    } catch (error) {
      if (signal.aborted) return false;
      message.textContent = error?.message || 'Could not remove the playlist cover.';
    } finally { finishAction(coverButton); }
  });
  removeButton.addEventListener('click', async () => {
    if (busy) return;
    const lists = getPlaylists();
    // "All playlists" with only one imported: that one is meant.
    const selected = lists.find((entry) => entry.id === view.playlistId) || (lists.length === 1 ? lists[0] : null);
    if (!selected) {
      message.textContent = lists.length
        ? 'Choose the playlist to remove in the list that says All playlists, then press Remove playlist.'
        : 'There is no imported playlist to remove.';
      if (lists.length) ui.playlistSelect.focus?.();
      return;
    }
    const channelCount = selected.items?.length || 0;
    if (!globalThis.confirm(`Remove the playlist ${selected.name} with its ${channelCount} ${channelCount === 1 ? 'channel' : 'channels'}? `
      + 'Saved favorites and your own file will be kept.')) return;
    setBusy(true);
    try {
      await removePlaylist(selected.id);
      await prepareStationPictureKey(playlistCoverStationId(selected.id), { notify: false }).catch(() => {});
      if (playlistCoverSourceForId(selected.id)) {
        await removePlaylistCover(selected).catch(() => {});
      }
      if (signal.aborted) return false;
      view.playlistId = '';
      message.textContent = 'Playlist removed. Favorites were kept.';
      syncPersonalControls(); refresh();
    } catch (error) { if (!signal.aborted) message.textContent = error.message || 'Could not remove playlist.'; }
    finally { finishAction(); }
  });
  const playlistExport = buildExportControls(message, signal);
  ui.playlistExport = playlistExport.button;
  ui.playlistActions = el('div', { className: 'playlist-actions' },
    el('div', { className: 'playlist-action-group playlist-picker' }, ui.playlistSelect,
      el('label', { className: 'playlist-media-type', text: 'Add as ' }, defaultType)),
    el('div', { className: 'playlist-action-group' }, addLink, importButton),
    el('div', { className: 'playlist-action-end' },
      el('div', { className: 'playlist-action-group' }, renameButton, coverButton, clearCoverButton, removeButton, starAll),
      el('div', { className: 'playlist-action-group' }, playlistExport.format, ui.playlistExport)),
    file, coverFile, linkForm);
  ui.favoritesSort = buildFavoritesSort();
  // Remove all favorites: asks first, with the count (removeAllFavoritesAsked).
  const favoritesMessage = el('span', { className: 'playlist-message', attrs: { role: 'status', 'aria-live': 'polite' } });
  ui.favoritesMessage = favoritesMessage;
  ui.favoritesRemoveAll = el('button', { className: 'btn favorites-remove-all', text: 'Remove all favorites', attrs: {
    type: 'button', title: 'Remove every favorite. You are asked first; a backup can be made in Settings > Storage.',
  }, on: { click: () => { favoritesMessage.textContent = removeAllFavoritesAsked().message; } } });
  const addUrl = el('button', { className: 'btn', text: '+ Add URL',
    attrs: { type: 'button', 'aria-haspopup': 'dialog' },
    on: { click: () => openFavoriteUrlDialog(addUrl, personalFilters(), favoritesMessage) },
  });
  ui.favoritesRemoved = el('button', {
    className: 'btn favorites-removed', text: 'Removed', attrs: { type: 'button', 'aria-haspopup': 'dialog' },
    on: { click: () => openRemovedFavorites(ui.favoritesRemoved) },
  });
  ui.favoriteTitles = favoriteTitlesButton();
  const favoritesExport = buildExportControls(favoritesMessage, signal);
  ui.favoritesExport = favoritesExport.button;
  ui.favoritesActions = el('div', { className: 'favorites-actions' },
    addUrl, ui.favoriteTitles, ui.favoritesRemoved, ui.favoritesRemoveAll,
    el('div', { className: 'favorites-export' }, favoritesExport.format, ui.favoritesExport));
  // Favorites categories: a second row of chips (favorite-categories.js).
  buildFavoriteCategories();
  ui.favoriteSelectionCount = el('span', { attrs: { role: 'status' } });
  ui.favoriteSelection = el('div', { className: 'favorite-selection' }, ui.favoriteSelectionCount,
    el('button', { className: 'chip', text: 'Clear', attrs: { type: 'button', 'aria-label': 'Clear selection' },
      on: { click: clearFavoriteSelection } }));
  ui.favoriteSelection.hidden = true;
  // The selection note floats above the player bar; the search bar's backdrop filter would trap it.
  (ui.root || ui.personalControls).appendChild(ui.favoriteSelection);
  ui.personalControls.append(ui.personalType, ui.favoritesSort, ui.favoritesActions, ui.favoriteCategories,
    ui.playlistActions, ui.playlistDynamicBar, favoritesMessage, message);
  offStationImages?.();
  offStationImages = onStationImagesChange(() => syncPersonalControls());
  syncPersonalControls();
  return ui.personalControls;
}

const BROWSE_SORTS = [
  ['default', 'Default', 'Default catalog order.'],
  ['name', 'A\u2013Z', 'Sort shown results alphabetically by title.'],
];

export function syncBrowseSort() {
  if (!ui.browseSort) return;
  const current = view.filters.sort === 'name' ? 'name' : 'default';
  for (const button of ui.browseSort.children) {
    const value = button.getAttribute('data-sort');
    if (!value) continue;
    button.classList.toggle('is-active', value === current);
    button.setAttribute('aria-pressed', value === current ? 'true' : 'false');
  }
}

export function buildBrowseControls() {
  ui.browseControls = el('div', { className: 'personal-controls browse-controls' });
  ui.browseType = el('div', { className: 'personal-type', attrs: { role: 'group', 'aria-label': 'Filter items by media type' } },
    ...[['', 'All'], ...PLAYLIST_TYPES].map(([value, text]) => el('button', {
      className: 'chip', text, attrs: { type: 'button', 'data-type': value, 'aria-pressed': 'false' },
      on: { click: () => {
        view.filters.types = togglePersonalType(view.filters.types, value).filter((t) => t !== 'web');
        pressTypeButton(ui.browseType, view.filters.types);
        refresh();
      } },
    })));
  ui.browseSort = el('div', { className: 'personal-sort', attrs: { role: 'group', 'aria-label': 'Sort items' } },
    el('span', { className: 'personal-sort-label', text: 'Sort', attrs: { 'aria-hidden': 'true' } }),
    ...BROWSE_SORTS.map(([value, text, tip]) => el('button', {
      className: 'chip', text, attrs: { type: 'button', 'data-sort': value, 'aria-pressed': 'false', title: tip },
      on: { click: () => {
        if ((view.filters.sort === 'name' ? 'name' : 'default') === value) return;
        view.filters.sort = value;
        syncBrowseSort();
        refresh();
      } },
    })));
  ui.browseControls.append(ui.browseType, ui.browseSort);
  syncPersonalControls();
  return ui.browseControls;
}

/** "Remove all favorites" can be pressed only while there are favorites. */
export function syncFavoritesActions() {
  if (ui.favoritesRemoved) {
    const count = removedFavorites().length;
    ui.favoritesRemoved.textContent = count ? 'Removed (' + count + ')' : 'Removed';
  }
  if (ui.favoritesRemoveAll) ui.favoritesRemoveAll.disabled = getState().favorites.length === 0;
}

export function syncPersonalControls() {
  if (!ui.personalControls) return;
  const personal = isPersonalSource();
  const playlist = view.activeSource === 'playlists';
  // Saved collections use the compact card layout (see library.css).
  ui.root?.classList.toggle('is-personal-view', personal);
  if (ui.chipsHost) ui.chipsHost.style.display = personal ? 'none' : '';
  ui.personalControls.style.display = personal ? 'flex' : 'none';
  if (ui.browseControls) {
    const onTypeTab = Boolean(view.activeSource && view.activeSource.startsWith('type:'));
    ui.browseControls.style.display = personal ? 'none' : 'flex';
    if (ui.browseType) {
      ui.browseType.style.display = onTypeTab ? 'none' : '';
      if (!personal && !onTypeTab) pressTypeButton(ui.browseType, view.filters.types);
    }
    syncBrowseSort();
  }
  ui.favoritesSort.style.display = view.activeSource === 'favorites' ? '' : 'none';
  ui.favoritesActions.style.display = view.activeSource === 'favorites' ? '' : 'none';
  ui.favoritesMessage.style.display = view.activeSource === 'favorites' ? '' : 'none';
  syncFavoritesSort();
  syncFavoriteTitles();
  ui.favoriteCategories.style.display = view.activeSource === 'favorites' ? '' : 'none';
  syncFavoriteCategories();
  ui.personalControls.classList.toggle('is-playlists', playlist);
  ui.playlistActions.style.display = playlist ? 'flex' : 'none';
  ui.playlistMessage.style.display = playlist ? '' : 'none';
  const webTypeBtn = ui.personalType?.querySelector?.('[data-type="web"]');
  if (webTypeBtn) webTypeBtn.hidden = playlist;
  if (personal) pressTypeButton(ui.personalType, personalFilters().type);
  const lists = getPlaylists();
  if (view.playlistId && !lists.some((entry) => entry.id === view.playlistId)) view.playlistId = '';
  const signature = JSON.stringify(lists.map((entry) => [entry.id, entry.name]));
  if (ui.playlistSelect.dataset.signature !== signature) {
    ui.playlistSelect.dataset.signature = signature;
    ui.playlistSelect.replaceChildren(el('option', { attrs: { value: '' }, text: 'All playlists' }),
      ...lists.map((entry) => el('option', { attrs: { value: entry.id }, text: entry.name })));
  }
  ui.playlistSelect.value = view.playlistId;
  // Enabled whenever there is a playlist; with several and none chosen, a
  // press says which list to choose it in.
  const selected = lists.find((entry) => entry.id === view.playlistId) || (lists.length === 1 ? lists[0] : null);
  ui.playlistRename.disabled = playlistActionBusy || !(view.playlistId || lists.length === 1);
  syncPlaylistCoverControls(selected);
  ui.playlistRemove.disabled = lists.length === 0;
  if (playlistActionBusy) ui.playlistRemove.disabled = true;
  if (ui.playlistDynamicBar) {
    const dynamic = playlist && isDynamicPlaylist(selected);
    ui.playlistDynamicBar.hidden = !dynamic;
    ui.playlistDynamicBar.style.display = dynamic ? 'flex' : 'none';
    if (dynamic) {
      if (ui.playlistRefreshMode) {
        ui.playlistRefreshMode.value = selected.refresh_mode || 'launch';
        ui.playlistRefreshMode.disabled = false;
      }
      if (ui.playlistRefresh) {
        ui.playlistRefresh.disabled = isPlaylistRefreshing(selected.id);
      }
      if (ui.playlistDynamicBadge) {
        const ago = formatUpdatedAgo(selected.refreshed_at);
        if (selected.last_refresh_error) {
          ui.playlistDynamicBadge.textContent = ago
            ? `Live - Refresh failed (updated ${ago})`
            : 'Live - Refresh failed';
          ui.playlistDynamicBadge.classList.add('is-error');
          ui.playlistDynamicBadge.setAttribute('title', selected.last_refresh_error);
        } else {
          ui.playlistDynamicBadge.textContent = ago ? `Live - Updated ${ago}` : 'Live online playlist';
          ui.playlistDynamicBadge.classList.remove('is-error');
          let host = '';
          try { host = new URL(selected.source_url).hostname; } catch (_) {}
          ui.playlistDynamicBadge.setAttribute('title', host ? `Online playlist from ${host}` : 'Online playlist');
        }
      }
    }
  }
  syncFavoritesActions();
  if (ui.searchInput) {
    ui.searchInput.value = personal ? personalFilters().query : view.query;
    ui.searchInput.placeholder = personal ? 'Search saved titles and groups...'
      : view.lockedSource === 'type:radio' ? 'Search radio stations...'
      : view.lockedSource === 'type:tv' ? 'Search TV channels...' : 'Search radio, TV, archives...';
  }
}
