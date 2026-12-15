import { assignFavoriteToGroup, favoriteGroupsSnapshot, FAVORITE_GROUPS_EVENT, UNCATEGORIZED } from '../../lib/favorite-groups.js';
import { cleanFavoriteName, MAX_FAVORITE_NAME_LENGTH } from '../../lib/favorite-names.js';
import { detectStreamKind, filenameFromUrl, makeItem, mediaAddressKey, safeExternalUrl } from '../../lib/item-model.js';
import { playlistStreamKey } from '../../lib/playlists.js';
import { numberedStationAddresses } from '../../lib/station-stream-addresses.js';
import { addFavorite, getState, subscribe } from '../../lib/state.js';
import { normalizePersonalTypes } from './personal-types.js';
import { el } from './utils.js';

const URL_CONTROLS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;
const INVALID_URL = 'Enter a valid stream URL starting with http:// or https://.';

function streamAddress(raw) {
  if (URL_CONTROLS.test(raw)) return '';
  const text = raw.trim();
  const authority = /^https?:\/\/([^/?#\\\s]+)/i.exec(text)?.[1];
  if (!authority || /[@%]/.test(authority) || /[\s|]|%(?![a-f\d]{2})/i.test(text)) return '';
  const url = safeExternalUrl(text);
  // Normalization can expand escaped characters past the storage/export limit.
  if (!url || safeExternalUrl(url) !== url) return '';
  const { hostname, port } = new URL(url);
  return port === '0' || hostname.replace(/\.$/, '').split('.').includes('') ? '' : url;
}

function suggestedName(url) {
  const name = filenameFromUrl(url).replace(/\.(m3u8|mpd|ts|mp4|m4v|webm|ogv|mov|mkv|mp3|ogg|oga|wav|flac|m4a|aac|opus)$/i, '')
    .replace(/_+/g, ' ');
  return cleanFavoriteName(name) || cleanFavoriteName(new URL(url).hostname);
}

function suggestedType(url, selected) {
  const path = url ? new URL(url).pathname : '';
  const kind = detectStreamKind(path, 'unknown');
  const audio = kind === 'audio' || /\.opus$/i.test(path);
  const choices = audio ? ['radio', 'audio', 'tv', 'video'] : ['tv', 'video', 'radio', 'audio'];
  const directFile = /\.(wav|flac|m4a|opus|mp4|m4v|webm|ogv|mov|mkv)$/i.test(path);
  return choices.find(type => selected.includes(type)) || choices[directFile ? 1 : 0];
}

function saveStream(url, name, type, category) {
  const key = playlistStreamKey(url);
  const id = 'manual:' + mediaAddressKey(key);
  const previousId = 'manual:' + mediaAddressKey(url);
  if (getState().favorites.some(item => item.id === id || item.id === previousId
      || playlistStreamKey(safeExternalUrl(item.stream_url)) === key
      || numberedStationAddresses(item).some(address => playlistStreamKey(address) === key))) {
    return 'This URL is already in Favorites.';
  }
  const audio = type === 'radio' || type === 'audio';
  const path = new URL(url).pathname;
  const kind = /\.opus$/i.test(path) ? 'audio' : detectStreamKind(path, audio ? 'audio' : 'video');
  const manifest = kind === 'hls' || kind === 'dash';
  const item = makeItem({
    id, source: 'manual', title: cleanFavoriteName(name) || suggestedName(url), type,
    delivery: type === 'tv' || type === 'radio' ? 'live' : manifest ? 'unknown' : 'on-demand',
    stream_url: url, stream_kind: kind,
  });
  // Both writes publish the Library's normal card and category updates.
  if (!addFavorite(item)) return 'Could not save this favorite.';
  if (category && category !== UNCATEGORIZED) {
    const result = assignFavoriteToGroup(id, category);
    if (!result.ok) return 'Added to Favorites. ' + result.error;
  }
  return 'Added to Favorites.';
}

export function openFavoriteUrlDialog(trigger, filters, status) {
  const selected = normalizePersonalTypes(filters.type);
  const url = el('input', { className: 'chip', attrs: {
    type: 'text', inputmode: 'url', required: '', autofocus: '', autocomplete: 'off',
    spellcheck: 'false', placeholder: 'https://',
    'aria-describedby': 'favorite-url-error',
  } });
  const error = el('p', { attrs: { id: 'favorite-url-error', role: 'alert' } });
  const name = el('input', { className: 'chip', attrs: {
    type: 'text', maxlength: String(MAX_FAVORITE_NAME_LENGTH), placeholder: 'Use the URL name',
  } });
  const option = ([value, text]) => el('option', { attrs: { value }, text });
  const select = options => el('select', { className: 'chip' }, ...options.map(option));
  const type = select([['tv', 'TV'], ['radio', 'Radio'], ['video', 'Video'], ['audio', 'Audio']]);
  const category = select([]);
  function syncCategories(previous) {
    const groups = favoriteGroupsSnapshot();
    category.replaceChildren(option([UNCATEGORIZED, 'Uncategorized']),
      ...groups.groups.map(group => option([group.id, group.name])));
    category.value = groups.has(previous) ? previous : UNCATEGORIZED;
  }
  syncCategories(filters.category);
  type.value = suggestedType('', selected);
  let manualType = false;
  let rejectedInput = false;
  type.addEventListener('change', () => { manualType = true; });
  url.addEventListener('input', () => {
    rejectedInput = false;
    const address = streamAddress(url.value);
    if (!manualType) type.value = suggestedType(address, selected);
    name.placeholder = address ? suggestedName(address) : 'Use the URL name';
    url.removeAttribute('aria-invalid');
    error.textContent = '';
  });
  function flagInvalidAddress() {
    url.setAttribute('aria-invalid', 'true');
    error.textContent = INVALID_URL;
    url.focus();
  }
  // Text controls strip line breaks on paste or drop before the input event.
  for (const kind of ['paste', 'drop']) {
    url.addEventListener(kind, event => {
      const text = (event.clipboardData || event.dataTransfer)?.getData('text/plain');
      if (!URL_CONTROLS.test(text || '')) return;
      event.preventDefault();
      rejectedInput = true;
      flagInvalidAddress();
    });
  }

  const cancel = el('button', { className: 'btn', text: 'Cancel', attrs: { type: 'button' } });
  const save = el('button', { className: 'btn btn-primary', text: 'Add to Favorites', attrs: { type: 'submit' } });
  const field = (text, control) => el('label', {}, el('span', { text }), control);
  const form = el('form', { className: 'modal-body', attrs: { novalidate: '' } },
    field('Stream URL', url), error, field('Name (optional)', name),
    el('div', { className: 'favorite-url-options' }, field('Type', type), field('Category', category)),
    el('div', { className: 'playlist-name-actions' }, cancel, save));
  const dialog = el('dialog', { className: 'modal playlist-name-dialog favorite-url-dialog', attrs: {
    role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'favorite-url-title',
  } }, el('div', { className: 'modal-header' }, el('h2', { text: 'Add URL to Favorites', attrs: { id: 'favorite-url-title' } })), form);
  const unsubscribe = subscribe(FAVORITE_GROUPS_EVENT, () => syncCategories(category.value));
  dialog.addEventListener('close', () => {
    unsubscribe();
    dialog.remove();
    trigger.focus();
  }, { once: true });
  function onBackdrop(event) {
    if (event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX >= rect.right
      || event.clientY < rect.top || event.clientY >= rect.bottom;
  }
  let backdropDown = false;
  dialog.addEventListener('pointerdown', event => { backdropDown = onBackdrop(event); });
  dialog.addEventListener('click', event => {
    if (backdropDown && onBackdrop(event)) dialog.close();
    backdropDown = false;
  });
  // showModal makes the page inert and handles Escape. Wrap Tab at both ends.
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab' || document.activeElement !== (event.shiftKey ? url : save)) return;
    event.preventDefault();
    (event.shiftKey ? save : url).focus();
  });
  cancel.addEventListener('click', () => dialog.close());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const address = streamAddress(url.value);
    if (rejectedInput || !address) {
      flagInvalidAddress();
      return;
    }
    const message = saveStream(address, name.value, type.value, category.value);
    dialog.close();
    status.textContent = message;
  });
  document.body.appendChild(dialog);
  dialog.showModal();
  url.focus();
}
