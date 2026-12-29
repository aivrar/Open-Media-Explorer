import { isWebBookmarkItem } from '../../lib/browser-client.js';
import { favoriteForContentView } from '../../lib/content-rating.js';
import { withFavoriteName } from '../../lib/favorite-names.js';
import {
  clearRemovedFavorites, removedFavorites, REMOVED_CHANGE, restoreRemovedEntries,
} from '../../lib/removed-favorites.js';
import { onStationImagesChange } from '../../lib/station-images.js';
import { getState, subscribe } from '../../lib/state.js';
import { PERSONAL_TYPES } from './personal-types.js';
import { createThumbImage, resolveItemArtwork } from './thumbnails.js';
import { el } from './utils.js';

const labels = new Map(PERSONAL_TYPES);
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const string = value => typeof value === 'string' ? value : '';

function button(text, click, label) {
  const attrs = { type: 'button' };
  if (label) attrs['aria-label'] = label;
  return el('button', { className: 'btn', text, attrs, on: { click } });
}

async function showArtwork(thumb, entry, signal) {
  const { item, customName } = entry;
  const picture = withFavoriteName(structuredClone(item), new Map([[item.id, string(customName)]]));
  const options = { eager: true, signal };
  let image = createThumbImage(picture, options);
  if (!image && (picture.thumbnail || picture._extra?.artworkUrl)) {
    try { await resolveItemArtwork(picture, options); } catch { return; }
    if (!signal.aborted) image = createThumbImage(picture, options);
  }
  if (image && !signal.aborted) thumb.appendChild(image);
}

export function openRemovedFavorites(trigger) {
  const search = el('input', { className: 'chip', attrs: {
    type: 'search', autofocus: '', 'aria-label': 'Search removed favorites',
    placeholder: 'Search stations, categories, playlists or types',
  } });
  const status = el('span', { attrs: { role: 'status' } });
  const list = el('ul', { className: 'removed-list', attrs: { 'aria-label': 'Removed favorites' } });
  const empty = el('p');
  const restoreAll = button('Restore all', () => restore(matches));
  const clear = button('Clear log', () => {
    if (!globalThis.confirm('Clear the entire Removed Favorites log? This keeps your current favorites.')) return;
    if (!clearRemovedFavorites()) status.textContent = 'Could not clear the log.';
    search.focus();
  });
  const close = button('Close', () => dialog.close());
  const dialog = el('dialog', { className: 'modal removed-dialog', attrs: { 'aria-labelledby': 'removed-title' } },
    el('header', {}, el('h2', { text: 'Removed Favorites', attrs: { id: 'removed-title' } }), close),
    search, list, empty,
    el('footer', {}, status, restoreAll, clear));

  let rows = [];
  let matches = [];
  let artwork;
  let restoring = false;
  function restore(entries) {
    if (restoring) return;
    const finish = result => {
      restoring = false;
      if (!dialog.hasAttribute('open')) return;
      render();
      status.textContent = result.failed ? 'Could not restore favorites. Try again.'
        : result.leftOut ? 'Favorites is full. Remaining items are still in the log.'
        : result.incomplete ? 'Restored with some settings or categories missing.'
        : 'Restored ' + result.restored + '.';
    };
    const result = restoreRemovedEntries(entries);
    if (result instanceof Promise) {
      restoring = true;
      filter();
      status.textContent = 'Restoring favorites...';
      void result.then(finish, () => finish({ failed: true }));
    } else finish(result);
    search.focus();
  }

  function makeRow(entry) {
    const item = favoriteForContentView(entry.item, getState().settings);
    const { customName, playlistName, groupNames } = item.__contentHidden ? {} : entry;
    const originalTitle = string(item.title);
    const title = string(customName) || originalTitle || item.id;
    const type = isWebBookmarkItem(item) ? 'Web' : labels.get(item.type) || 'Media';
    const names = Array.isArray(groupNames) ? groupNames.filter(name => typeof name === 'string') : [];
    const date = new Date(entry.removedAt);
    const time = el('time', {
      text: timestamp.format(date),
      attrs: { datetime: date.toISOString(), title: date.toLocaleString() },
    });
    const thumb = el('div', { className: 'removed-thumb', attrs: { 'aria-hidden': 'true' } },
      el('span', { text: type === 'Radio' || type === 'Audio' ? '\u266b' : type === 'Web' ? '\u2197' : '\u25b6' }));
    const info = el('div', { className: 'removed-info' },
      el('strong', { text: title }),
      originalTitle && originalTitle !== title && el('span', { text: originalTitle }),
      el('div', { className: 'removed-tags' }, el('b', { text: type }),
        ...names.map(text => el('span', { text }))),
      string(playlistName) && el('span', { text: playlistName }), time);
    const action = button('Restore', () => restore([entry]), 'Restore ' + title);
    const row = el('li', {}, thumb, info, action);
    const text = [title, originalTitle, type, string(playlistName), ...names].join(' ').toLowerCase();
    return { entry, row, thumb, action, text, hiddenContent: item.__contentHidden };
  }

  function filter() {
    const query = search.value.trim().toLowerCase();
    matches = [];
    for (const { entry, row, action, text } of rows) {
      action.disabled = restoring;
      row.hidden = !text.includes(query);
      if (!row.hidden) matches.push(entry);
    }
    restoreAll.disabled = restoring || !matches.length;
    restoreAll.textContent = query ? 'Restore all matches' : 'Restore all';
    clear.disabled = restoring || !rows.length;
    empty.hidden = matches.length > 0;
    empty.textContent = rows.length ? 'No matches.' : 'No recently removed favorites.';
    status.textContent = query ? matches.length + ' of ' + rows.length : '';
  }

  function refreshArtwork() {
    artwork?.abort();
    artwork = new AbortController();
    for (const { thumb, entry, hiddenContent } of rows) {
      if (hiddenContent) continue;
      thumb.querySelector('img')?.remove();
      void showArtwork(thumb, entry, artwork.signal);
    }
  }

  function render() {
    rows = removedFavorites().map(makeRow);
    list.replaceChildren(...rows.map(({ row }) => row));
    filter();
    refreshArtwork();
  }

  const offImages = onStationImagesChange(refreshArtwork);
  const offLog = subscribe(REMOVED_CHANGE, render);
  const offContent = subscribe('content-policy-change', render);
  search.addEventListener('input', filter);
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
  // A search field would otherwise consume the first Escape to clear itself.
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    offImages();
    offLog();
    offContent();
    artwork.abort();
    dialog.remove();
    trigger.focus();
  }, { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
  search.focus();
  render();
}
