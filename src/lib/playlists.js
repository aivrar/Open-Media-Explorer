/** Portable native storage; never mixed with disposable catalog snapshots. */
import { controlRequest } from './capture-client.js';
import { cueSheetToM3u, parseCueSheet } from './cue-sheet.js';
import { makeItem } from './item-model.js';
import { SOURCES, RETIRED_SOURCES } from './sources.js';
import { emit, syncPlaylistFavorites } from './state.js';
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
const sessionRefreshedIds = new Set();
const inFlightRefreshes = new Map();

export const REFRESH_MODES = Object.freeze(['launch', '6h', '24h', 'manual']);
export const REFRESH_MODE_LABELS = Object.freeze({
  launch: 'On launch',
  '6h': 'Every 6h',
  '24h': 'Daily',
  manual: 'Manual',
});
export const REFRESH_INTERVAL_MS = Object.freeze({
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
});

export async function resetPlaylistCacheForTests() {
  // Let any outstanding load finish before discarding its published indexes.
  await pendingLoad?.catch(() => {});
  playlists = [];
  combinedItems = [];
  itemsById = new Map();
  namesById = new Map();
  sessionRefreshedIds.clear();
  inFlightRefreshes.clear();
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
    label = /\.(m3u8?|pls|xspf|json|csv|cue)$/i.test(file) ? file : url.hostname;
  } catch (_) {}
  return [...playlistName(label.replace(/\.(m3u8?|pls|xspf|json|csv|cue)$/i, ''))].slice(0, 40).join('') || 'Playlist';
}

/** Text posted for a dropped playlist. A .cue sheet becomes M3U when it lists http(s) files. */
export function playlistImportText(name, text) {
  if (!/\.cue$/i.test(String(name || ''))) return text;
  const sheet = parseCueSheet(text);
  if (!sheet.tracks.length) throw new Error('This cue sheet has no audio tracks.');
  const web = sheet.tracks.every((track) => /^https?:\/\//i.test(track.file || ''));
  if (!web) {
    throw new Error('This cue sheet lists local audio files. Drop it on a Computer playlist to play those tracks.');
  }
  return cueSheetToM3u(sheet);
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

const GITHUB_BLOB_HOSTS = new Set(['github.com', 'www.github.com']);
const GIST_HOSTS = new Set(['gist.github.com']);

/** Mirror worldmedia_playlists.normalize_online_playlist_url for GitHub /blob/ and Gist URLs. */
export function normalizeOnlinePlaylistUrl(value) {
  const cleaned = trimPlaylistUrl(String(value || ''));
  if (!cleaned || /[\u0000-\u0020\u007f\\|]/.test(cleaned)) return '';
  let parsed;
  try { parsed = new URL(cleaned); } catch (_) { return ''; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const port = parsed.port;
  const standardPort = !port || port === '80' || port === '443';
  if (GITHUB_BLOB_HOSTS.has(host) && standardPort) {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 5 && (segments[2] === 'blob' || segments[2] === 'raw')
        && segments.every((seg) => seg !== '.' && seg !== '..')) {
      const rawPath = '/' + [segments[0], segments[1], ...segments.slice(3)].join('/');
      const rawQuery = parsed.search.slice(1);
      const query = ['raw=true', 'raw=1', 'plain=1'].includes(rawQuery.toLowerCase()) ? '' : rawQuery;
      return `https://raw.githubusercontent.com${rawPath}${query ? '?' + query : ''}`;
    }
  }
  if (GIST_HOSTS.has(host) && standardPort) {
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2 && segments.every((seg) => seg !== '.' && seg !== '..')) {
      const rawPath = segments.length === 2
        ? `/${segments[0]}/${segments[1]}/raw`
        : segments[2] === 'raw' ? '/' + segments.join('/') : '';
      if (rawPath) return `https://gist.githubusercontent.com${rawPath}`;
    }
  }
  return cleaned.split('#', 1)[0].replace(/^https?:/i, (scheme) => scheme.toLowerCase())
    .replace(/^([^?]*)\?$/, '$1');
}

export function looksLikeOnlinePlaylistUrl(value) {
  const cleaned = trimPlaylistUrl(String(value || ''));
  if (!cleaned) return false;
  let parsed;
  try { parsed = new URL(cleaned); } catch (_) { return false; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const path = parsed.pathname.toLowerCase();
  if (/\.(m3u|pls|xspf|json|csv)$/i.test(path)) return true;
  if ((GITHUB_BLOB_HOSTS.has(host) || host === 'raw.githubusercontent.com' || GIST_HOSTS.has(host) || host === 'gist.githubusercontent.com')
      && /\.(m3u8?|pls|xspf|json|csv)$/i.test(path)) {
    return true;
  }
  return false;
}

export async function playlistImportId(value, link = false) {
  // urlsplit/urlunsplit lowercases the scheme and omits empty query and
  // fragment delimiters, preserving the authority, path and nonempty query.
  let url = '';
  if (link) {
    const trimmed = trimPlaylistUrl(value);
    const normalized = normalizeOnlinePlaylistUrl(trimmed);
    const isGitHubRaw = normalized.startsWith('https://raw.githubusercontent.com/')
      || normalized.startsWith('https://gist.githubusercontent.com/');
    url = isGitHubRaw
      ? normalized
      : trimmed.split('#', 1)[0].replace(/^https?:/i, (scheme) => scheme.toLowerCase())
        .replace(/^([^?]*)\?$/, '$1');
  }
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
let streamsByAddress;
function playlistStream(value) {
  const key = playlistStreamKey(value);
  if (!key) return undefined;
  if (indexedPlaylists !== playlists) {
    streamsByAddress = new Map();
    for (const entry of playlists) {
      for (const item of entry.items) {
        const backups = item._extra?.backupStreamUrls;
        if (!Array.isArray(backups)) continue;
        for (const url of backups) {
          const address = playlistStreamKey(url);
          if (!streamsByAddress.has(address)) streamsByAddress.set(address, item);
        }
      }
    }
    // A playlist listing this as a main stream is the more specific source.
    for (const entry of playlists) {
      for (const item of entry.items) streamsByAddress.set(playlistStreamKey(item.stream_url), item);
    }
    indexedPlaylists = playlists;
  }
  return streamsByAddress.get(key);
}

export function playlistForStream(value) {
  return playlistStream(value)?._extra.playlistName || '';
}

export function savedPlaylistStation(item) {
  return itemsById.get(item.id) || playlistStream(item.stream_url);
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
  if (!file || !/\.(m3u8?|pls|xspf|json|csv|cue)$/i.test(file.name)) {
    throw new Error('Choose an .m3u, .m3u8, .pls, .xspf, .json, .csv or .cue file.');
  }
  if (file.size > 8 * 1024 * 1024) throw new Error('Playlist exceeds 8 MiB; split it into smaller files.');
  await loadPlaylists(requestImpl);
  const bytes = await file.arrayBuffer();
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (_) { text = new TextDecoder('windows-1252').decode(bytes); }
  text = playlistImportText(file.name, text);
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

export function isDynamicPlaylist(entry) {
  return Boolean(entry && typeof entry.source_url === 'string' && entry.source_url.trim());
}

export function isDynamicPlaylistDue(entry, { now = Date.now(), sessionRefreshed = sessionRefreshedIds } = {}) {
  if (!isDynamicPlaylist(entry)) return false;
  const mode = entry.refresh_mode || 'launch';
  if (mode === 'manual') return false;
  if (mode === 'launch') return !sessionRefreshed.has(entry.id);
  const interval = REFRESH_INTERVAL_MS[mode];
  if (!interval) return false;
  if (!entry.refreshed_at) return true;
  const timestamp = Date.parse(entry.refreshed_at);
  if (!Number.isFinite(timestamp)) return true;
  return (now - timestamp) >= interval;
}

export function isPlaylistRefreshing(id) {
  return inFlightRefreshes.has(id);
}

export async function refreshPlaylist(id, requestImpl = controlRequest) {
  if (inFlightRefreshes.has(id)) return inFlightRefreshes.get(id);
  const work = (async () => {
    await loadPlaylists(requestImpl);
    try {
      const data = await requestImpl('/api/v1/playlists/refresh', { method: 'POST', body: { id } });
      sessionRefreshedIds.add(id);
      publish(playlists.map((entry) => entry.id === id ? data.playlist : entry));
      syncPlaylistFavorites(getPlaylistItems(id));
      return data;
    } catch (error) {
      const message = String(error?.message || 'Could not refresh online playlist.').slice(0, 240);
      if (playlists.some((entry) => entry.id === id)) {
        playlists = playlists.map((entry) => entry.id === id ? { ...entry, last_refresh_error: message } : entry);
        emit('playlists-change', playlists);
      }
      throw error;
    }
  })().finally(() => {
    inFlightRefreshes.delete(id);
  });
  inFlightRefreshes.set(id, work);
  return work;
}

export async function updatePlaylistRefreshSettings(id, { refreshMode, sourceUrl } = {}, requestImpl = controlRequest) {
  await loadPlaylists(requestImpl);
  const body = { id };
  if (typeof refreshMode === 'string' && refreshMode) body.refresh_mode = refreshMode;
  if (typeof sourceUrl === 'string' && sourceUrl.trim()) body.source_url = trimPlaylistUrl(sourceUrl);
  const data = await requestImpl('/api/v1/playlists/refresh-settings', { method: 'POST', body });
  publish(playlists.map((entry) => entry.id === id ? data.playlist : entry));
  return data.playlist;
}

export async function checkDueDynamicPlaylists({ requestImpl = controlRequest, concurrency = 2, now = () => Date.now() } = {}) {
  const due = playlists.filter((entry) => !inFlightRefreshes.has(entry.id)
    && isDynamicPlaylistDue(entry, { now: now(), sessionRefreshed: sessionRefreshedIds }));
  if (due.length === 0) return { refreshed: 0, failed: 0, skipped: playlists.length };
  for (const entry of due) {
    if ((entry.refresh_mode || 'launch') === 'launch') sessionRefreshedIds.add(entry.id);
  }
  const queue = [...due];
  let refreshed = 0;
  let failed = 0;
  const workerCount = Math.max(1, Math.min(2, Number(concurrency) || 2, queue.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (queue.length > 0) {
      const entry = queue.shift();
      if (!entry) break;
      try {
        await refreshPlaylist(entry.id, requestImpl);
        refreshed += 1;
      } catch (_) {
        failed += 1;
      }
    }
  });
  await Promise.all(workers);
  return { refreshed, failed, skipped: Math.max(0, playlists.length - due.length) };
}

export async function addPlaylistLink({ url, name = '', defaultType = 'tv', kind = 'stream', refreshMode }, requestImpl = controlRequest) {
  let parsed;
  const value = trimPlaylistUrl(String(url || ''));
  try { parsed = new URL(value); } catch (_) { /* Validation below. */ }
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
      || /[\u0000-\u0020\u007f\\]/.test(value)) {
    throw new Error('Paste a valid HTTP or HTTPS stream/playlist link.');
  }
  await loadPlaylists(requestImpl);
  const body = { url: value, name: [...playlistName(name)].slice(0, 40).join(''), default_type: defaultType, kind };
  if (typeof refreshMode === 'string' && refreshMode) body.refresh_mode = refreshMode;
  const data = await requestImpl('/api/v1/playlists/link', { method: 'POST', body });
  if (kind === 'playlist' && data.playlist?.id) sessionRefreshedIds.add(data.playlist.id);
  publish([...playlists.filter((entry) => entry.id !== data.playlist.id), data.playlist]);
  if (data.replaced && data.playlist?.id) syncPlaylistFavorites(getPlaylistItems(data.playlist.id));
  return data;
}
