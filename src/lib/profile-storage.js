import { normalizeComputerTableColumns } from './computer-table-settings.js';

export const EQ_STORAGE_KEY = 'worldmedia.eq.v1';
export const EQ_EXTRA_STORAGE_KEY = 'worldmedia.eq-extra.v1';
export const EXTRA_SETTINGS_STORAGE_KEY = 'worldmedia.settings-extra.v1';
export const PICTURE_STORAGE_KEY = 'worldmedia.picture.v1';
export const REMOVED_FAVORITES_KEY = 'worldmedia.removedfavorites.v1';
export const COMPUTER_REMOVED_FAVORITES_KEY = 'worldmedia.computer.removedfavorites.v1';
export const STATION_IMAGE_OWNERS_KEY = 'worldmedia.stationimageowners.v1';

export const PROFILE_STORAGE_KEYS = Object.freeze([
  'worldmedia.favorites.v1',
  'worldmedia.settings.v1',
  EXTRA_SETTINGS_STORAGE_KEY,
  'worldmedia.volume.v1',
  'worldmedia.jobs.v1',
  EQ_STORAGE_KEY,
  EQ_EXTRA_STORAGE_KEY,
  PICTURE_STORAGE_KEY,
  STATION_IMAGE_OWNERS_KEY,
  REMOVED_FAVORITES_KEY,
  'worldmedia.favgroups.v1', // Favorites categories (lib/favorite-groups.js)
  'worldmedia.favnames.v1', // The user's names for favorites (lib/favorite-names.js)
  'worldmedia.ownstream.v1', // Stations kept on their own stream (lib/stream-verify.js)
  'worldmedia.stationstreams.v1', // Main and backup addresses for saved stations
  'worldmedia.partresume.v1', // Playback position for chapters and tracks
  'worldmedia.bookbookmarks.v1', // Saved audiobook bookmarks (lib/book-bookmarks.js)
  'worldmedia.booknotes.v1', // Saved audiobook notes (lib/book-notes.js)
  'worldmedia.computerfoldernames.v1', // Custom display names for Computer folders
  'worldmedia.computerFolderOrder.v1', // Private Computer folder years and ordering
  'worldmedia.computerFolderViews.v1', // Private Computer file views by folder and media kind
  'worldmedia.wikipediaoverrides.v1', // Wikipedia articles chosen in Now Playing (lib/wikipedia-overrides.js)
  'worldmedia.filmoverrides.v1', // Film articles and manual details (lib/film-overrides.js)
]);

export const MAX_PROFILE_BYTES = 2 * 1024 * 1024;
export const REMOVED_LIMIT = 100;

export const isComputerFavoriteId = (id) => typeof id === 'string' && id.startsWith('computer:') && id.length > 9;

export const isLocalPictureId = id => typeof id === 'string'
  && /^(?:computer:|dropped:|file:|[a-z]:|[\\/])/i.test(id.trim());

export function newestRemovedEntries(entries) {
  const newest = new Map();
  for (const entry of entries) {
    const id = entry?.item?.id;
    const time = entry?.removedAt;
    if (typeof id !== 'string' || !id.trim() || id === 'computer:'
        || !Number.isFinite(time) || Math.abs(time) > 8.64e15) continue;
    if (!newest.has(id) || time > newest.get(id).removedAt) newest.set(id, entry);
  }
  return [...newest.values()].sort((a, b) => b.removedAt - a.removedAt).slice(0, REMOVED_LIMIT);
}

export function parseRemovedEntries(raw, accept = () => true) {
  if (!raw || raw.length > MAX_PROFILE_BYTES || new TextEncoder().encode(raw).length > MAX_PROFILE_BYTES) return [];
  try {
    const entries = JSON.parse(raw);
    return Array.isArray(entries) ? newestRemovedEntries(entries.filter(accept)) : [];
  } catch {
    return [];
  }
}

/** Strip legacy local stars and the settings attached to them from portable values. */
export function portableProfileValue(key, raw) {
  if (key === REMOVED_FAVORITES_KEY) {
    const entries = parseRemovedEntries(raw, entry => !isComputerFavoriteId(entry?.item?.id));
    return entries.length ? JSON.stringify(entries) : undefined;
  }
  const settings = key === 'worldmedia.settings.v1' || key === EXTRA_SETTINGS_STORAGE_KEY;
  if (typeof raw !== 'string' || (!settings && key !== PICTURE_STORAGE_KEY && !raw.includes('computer:'))) return raw;
  try {
    const value = JSON.parse(raw);
    if (settings && value && Object.hasOwn(value, 'computerTableColumns')) {
      value.computerTableColumns = normalizeComputerTableColumns(value.computerTableColumns);
      return JSON.stringify(value);
    }
    if (key === 'worldmedia.favorites.v1' && Array.isArray(value)) {
      const kept = value.filter((item) => !isComputerFavoriteId(item?.id));
      return kept.length === value.length ? raw : JSON.stringify(kept);
    }
    const maps = {
      [PICTURE_STORAGE_KEY]: [value?.channels],
      [EQ_STORAGE_KEY]: [value?.favorites, value?.assignments],
      [EQ_EXTRA_STORAGE_KEY]: [value?.assignments, value?.q?.favorites],
      'worldmedia.favgroups.v1': [value?.assign],
      'worldmedia.favnames.v1': [value?.names],
    }[key];
    let changed = false;
    for (const map of maps || []) {
      for (const id of Object.keys(map || {})) {
        if (!(key === PICTURE_STORAGE_KEY ? isLocalPictureId(id) : isComputerFavoriteId(id))) continue;
        delete map[id];
        changed = true;
      }
    }
    return changed ? JSON.stringify(value) : raw;
  } catch {
    return key === PICTURE_STORAGE_KEY ? undefined : raw;
  }
}

export function profileStorageSize(values) {
  const utf8 = new TextEncoder();
  let total = 0;
  for (const key of PROFILE_STORAGE_KEYS) {
    if (typeof values[key] === 'string') total += utf8.encode(values[key]).byteLength;
  }
  return total;
}

export function readProfileStorage(storage) {
  if (typeof storage?.getItem !== 'function') throw new Error('Saved profile storage is unavailable.');
  const values = {};
  for (const key of PROFILE_STORAGE_KEYS) {
    const raw = storage.getItem(key);
    const value = typeof raw === 'string' ? portableProfileValue(key, raw) : undefined;
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

export class ProfileStorageBudgetError extends Error {
  constructor() {
    super('Saved profile is full. Remove some saved items and try again.');
  }
}

export function checkProfileStorageBudget(storage, writes) {
  const current = readProfileStorage(storage);
  const proposed = { ...current, ...Object.fromEntries(writes) };
  const size = profileStorageSize(proposed);
  // Let an already oversized profile be reduced in several edits if needed.
  if (size > MAX_PROFILE_BYTES && size >= profileStorageSize(current)) {
    throw new ProfileStorageBudgetError();
  }
}
