/** Portable native storage; never mixed with disposable catalog snapshots. */
import { controlRequest } from './capture-client.js';
import { makeItem } from './item-model.js';
import { SOURCES, RETIRED_SOURCES } from './sources.js';
import { emit } from './state.js';
import { removeUnusedStationStreams } from './station-stream-addresses.js';

let playlists = [];
let combinedItems = [];
let itemsById = new Map();
let namesById = new Map();
// Uppercasing after lowercasing covers expanding folds (e.g. sharp S) and
// both Greek sigmas. Keep dotless i distinct, as in the store's casefold().
function nameKey(name) {
  return Array.from(name.trim().toLowerCase(), (ch) => ch === '\u0131' ? ch : ch.toUpperCase()).join('');
}
const reserved = new Set([
  ...SOURCES.map((source) => source.displayName), ...Object.values(RETIRED_SOURCES).map((source) => source.displayName),
  'My Playlists', 'Favorites', 'Computer', 'Web', 'Browser', 'All sources',
].map(nameKey));
let pendingLoad = null;
let loaded = false;
let revision = 0;

export async function resetPlaylistCacheForTests() {
  // Let any outstanding load finish before discarding its published indexes.
  await pendingLoad?.catch(() => {});
  playlists = [];
  combinedItems = [];
  itemsById = new Map();
  namesById = new Map();
  loaded = false;
  revision = 0;
}

export function getPlaylists() { return playlists; }
/** True once the saved playlists have been read from the data folder. */
export function playlistsLoaded() { return loaded; }
export function playlistName(value) {
  return Array.from(String(value).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim()).slice(0, 160).join('');
}
export function suggestPlaylistName(value) {
  let label = String(value || '').trim();
  try {
    const url = new URL(label);
    // A stream path may contain a private key. Use the host unless the last
    // component looks like a playlist filename. Never suggest query strings.
    label = url.hostname;
    const file = decodeURIComponent(url.pathname.split('/').pop() || '');
    label = /\.(m3u8?|pls|xspf|json|csv)$/i.test(file) ? file : url.hostname;
  } catch (_) {}
  return [...playlistName(label.replace(/\.(m3u8?|pls|xspf|json|csv)$/i, ''))].slice(0, 40).join('') || 'Playlist';
}

export function playlistNameError(value, exceptId = '') {
  const name = playlistName(value);
  if (!name || [...name].length > 40) return 'Enter a playlist name of 1 to 40 characters.';
  const key = nameKey(name);
  if (reserved.has(key) || playlists.some((p) => p.id !== exceptId && nameKey(p.name) === key)) {
    return 'That name is already in use. Choose another playlist name.';
  }
  return '';
}

// Match Python str.strip() before computing a link ID or sending the URL.
function trimPlaylistUrl(value) {
  return value.replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, '');
}

export async function playlistImportId(value, link = false) {
  // urlsplit/urlunsplit lowercases the scheme and omits empty query and
  // fragment delimiters, preserving the authority, path and nonempty query.
  const url = link && trimPlaylistUrl(value).split('#', 1)[0].replace(/^https?:/i, (scheme) => scheme.toLowerCase())
    .replace(/^([^?]*)\?$/, '$1');
  const key = link ? 'link\n' + url : playlistName(value).toLowerCase();
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Match the browser's playback URL while ignoring fragments and trailing host dots.
export function playlistStreamKey(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) return '';
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    const path = url.pathname.replace(/%[0-9a-f]{2}/gi, escape => escape.toUpperCase());
    return JSON.stringify([url.protocol.slice(0, -1), url.hostname.replace(/\.+$/, ''),
      Number(url.port) || (url.protocol === 'https:' ? 443 : 80), path, url.search.slice(1)]);
  } catch {
    return '';
  }
}

let indexedPlaylists;
let sourceNames;
export function playlistForStream(value) {
  const key = playlistStreamKey(value);
  if (!key) return '';
  if (indexedPlaylists !== playlists) {
    sourceNames = new Map();
    for (const entry of playlists) {
      for (const item of entry.items) {
        const backups = item._extra?.backupStreamUrls;
        if (!Array.isArray(backups)) continue;
        for (const url of backups) {
          const address = playlistStreamKey(url);
          if (!sourceNames.has(address)) sourceNames.set(address, entry.name);
        }
      }
    }
    // A playlist listing this as a main stream is the more specific source.
    for (const entry of playlists) {
      for (const item of entry.items) sourceNames.set(playlistStreamKey(item.stream_url), entry.name);
    }
    indexedPlaylists = playlists;
  }
  return sourceNames.get(key) || '';
}

export function playlistBadgeName(item) {
  return namesById.get(item._extra?.playlistId) || itemsById.get(item.id)?._extra.playlistName
    || item._extra?.playlistName || 'My Playlists';
}

export function getPlaylistItems(id = '') {
  return id ? playlists.find((entry) => entry.id === id)?.items || [] : combinedItems;
}

function publish(entries) {
  revision += 1;
  const previousItems = combinedItems;
  playlists = entries.map((entry) => ({
    ...entry,
    items: entry.items.map((item) => ({
      ...makeItem(item), __revision: revision,
      _extra: { ...item._extra, playlistId: entry.id, playlistName: entry.name },
    })),
  }));
  namesById = new Map(playlists.map((entry) => [entry.id, entry.name]));
  itemsById = new Map(playlists.flatMap((entry) => entry.items.map((item) => [item.id, item])));
  combinedItems = [...itemsById.values()];
  removeUnusedStationStreams(previousItems.map((item) => item.id));
  loaded = true;
  emit('playlists-change', playlists);
}

export async function loadPlaylists(requestImpl = controlRequest, { refresh = false } = {}) {
  if (refresh && pendingLoad) await pendingLoad.catch(() => {});
  if (!refresh && loaded) return playlists;
  if (pendingLoad) return pendingLoad;
  pendingLoad = requestImpl('/api/v1/playlists').then((data) => {
    publish(data.playlists);
    return playlists;
  }).finally(() => { pendingLoad = null; });
  return pendingLoad;
}

// Mounts and favorite changes share the pending request in loadPlaylists.
export function loadPlaylistBadgeNames(favorites, currentItem) {
  if (!playlistsLoaded() && (currentItem?.source === 'playlist' || favorites.some(item => item.source === 'playlist'))) {
    void loadPlaylists().catch(() => {}); // Saved item names still work offline.
  }
}

export async function importPlaylistFile(file, defaultType = 'tv', options = {}) {
  const { name, requestImpl = controlRequest } = typeof options === 'function' ? { requestImpl: options } : options;
  if (!file || !/\.(m3u8?|pls|xspf|json|csv)$/i.test(file.name)) {
    throw new Error('Choose an .m3u, .m3u8, .pls, .xspf, .json or .csv file.');
  }
  if (file.size > 8 * 1024 * 1024) throw new Error('Playlist exceeds 8 MiB; split it into smaller files.');
  await loadPlaylists(requestImpl);
  const bytes = await file.arrayBuffer();
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (_) { text = new TextDecoder('windows-1252').decode(bytes); }
  const data = await requestImpl('/api/v1/playlists/import', {
    method: 'POST',
    body: {
      ...(name === undefined ? { name: playlistName(file.name) } : { name, filename: playlistName(file.name) }),
      text, default_type: defaultType,
    },
  });
  publish([...playlists.filter((entry) => entry.id !== data.playlist.id), data.playlist]);
  return data;
}

export function exportPlaylist(body, requestImpl = controlRequest) {
  return requestImpl('/api/v1/playlists/export', { method: 'POST', body });
}

export async function renamePlaylist(id, name, requestImpl = controlRequest) {
  await loadPlaylists(requestImpl);
  const data = await requestImpl('/api/v1/playlists/rename', { method: 'POST', body: { id, name } });
  publish(playlists.map((entry) => entry.id === id ? data.playlist : entry));
  return data.playlist;
}

export async function removePlaylist(id, requestImpl = controlRequest) {
  await loadPlaylists(requestImpl);
  await requestImpl('/api/v1/playlists/remove', { method: 'POST', body: { id } });
  publish(playlists.filter((entry) => entry.id !== id));
}

export async function addPlaylistLink({ url, name = '', defaultType = 'tv', kind = 'stream' }, requestImpl = controlRequest) {
  let parsed;
  const value = trimPlaylistUrl(String(url || ''));
  try { parsed = new URL(value); } catch (_) { /* Validation below. */ }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
      || /[\u0000-\u0020\u007f\\]/.test(value)) {
    throw new Error('Paste a valid HTTP or HTTPS stream/playlist link.');
  }
  await loadPlaylists(requestImpl);
  const data = await requestImpl('/api/v1/playlists/link', {
    method: 'POST', body: { url: value, name: [...playlistName(name)].slice(0, 40).join(''), default_type: defaultType, kind },
  });
  publish([...playlists.filter((entry) => entry.id !== data.playlist.id), data.playlist]);
  return data;
}
