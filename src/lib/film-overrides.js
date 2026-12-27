import { filmMetadataCacheKey, filmWikipediaTarget, normalizeFilmGenre, parseImdbInput } from './film-fields.js';
import {
  checkProfileStorageBudget, MAX_PROFILE_BYTES, profileStorageSize, readProfileStorage,
} from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit } from './state.js';

export { FILM_GENRE_PRESETS } from './film-fields.js';
export const FILM_OVERRIDES_KEY = 'worldmedia.filmoverrides.v1';
export const FILM_OVERRIDES_EVENT = 'film-overrides-change';
export const MAX_FILM_OVERRIDES = 500;
const MAX_BYTES = 128 * 1024;
const utf8 = new TextEncoder();
const listeners = new Set();

function plain(value, limit) {
  return typeof value === 'string'
    ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '').trim().slice(0, limit).trimEnd() : '';
}

export function filmOverrideKey(movie) {
  const id = movie?.entry?.id;
  const clean = plain(typeof id === 'number' ? String(id) : id, 291).replace(/[\r\n\t]/g, '');
  if (clean) return 'computer:' + clean;
  const title = filmMetadataCacheKey(movie);
  return title ? 'film:' + title.slice(0, 295) : '';
}

function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const entry = {};
  const wikiTitle = filmWikipediaTarget(raw.wikiTitle)?.title;
  const imdbId = parseImdbInput(raw.imdbId);
  if (wikiTitle) entry.wikiTitle = wikiTitle;
  if (imdbId) entry.imdbId = imdbId;
  for (const [field, limit] of [['synopsis', 1600], ['tagline', 240], ['rating', 16]]) {
    const value = plain(raw[field], limit);
    if (value) entry[field] = value;
  }
  for (const [field, limit] of [['directors', 8], ['cast', 16], ['genres', 12]]) {
    if (!Array.isArray(raw[field])) continue;
    const items = new Set();
    for (const value of raw[field]) {
      const name = field === 'genres' ? plain(normalizeFilmGenre(plain(value, 80)), 48) : plain(value, 80);
      if (name) items.add(name);
      if (items.size === limit) break;
    }
    // An empty genre list explicitly suppresses automatic genres.
    if (items.size || field === 'genres') entry[field] = [...items];
  }
  if (!Object.keys(entry).length) return null;
  entry.updatedAt = Number.isSafeInteger(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : 0;
  return entry;
}

// Read a fresh snapshot per library update so restoring a profile needs no reload.
function readAll() {
  const entries = new Map();
  try {
    const raw = globalThis.localStorage?.getItem(FILM_OVERRIDES_KEY);
    if (!raw || raw.length > MAX_PROFILE_BYTES) return entries;
    const items = JSON.parse(raw)?.items;
    if (!items || typeof items !== 'object' || Array.isArray(items)) return entries;
    for (const [key, value] of Object.entries(items)) {
      if (key.length > 300 || !/^(computer|film):.+$/.test(key) || /[\x00-\x1f\x7f-\x9f]/.test(key)) continue;
      const entry = cleanEntry(value);
      if (entry) entries.set(key, entry);
      if (entries.size === MAX_FILM_OVERRIDES) break;
    }
  } catch { /* Unavailable or corrupt storage has no usable edits. */ }
  return entries;
}

function writeAll(entries) {
  const storage = globalThis.localStorage;
  if (!entries.size) {
    storage.removeItem(FILM_OVERRIDES_KEY);
  } else {
    const profile = readProfileStorage(storage);
    delete profile[FILM_OVERRIDES_KEY];
    const available = Math.min(MAX_BYTES, MAX_PROFILE_BYTES - profileStorageSize(profile));
    // Entries are newest first. Count actual serialized bytes, including separators.
    let bytes = utf8.encode('{"v":1,"items":{}}').length;
    const items = {};
    let count = 0;
    for (const [key, value] of entries) {
      bytes += utf8.encode(JSON.stringify({ [key]: value })).length - 2 + (count ? 1 : 0);
      if (bytes > available) break;
      items[key] = value;
      if (++count === MAX_FILM_OVERRIDES) break;
    }
    if (!count) throw new Error('Saved profile is full.');
    const raw = JSON.stringify({ v: 1, items });
    checkProfileStorageBudget(storage, [[FILM_OVERRIDES_KEY, raw]]);
    storage.setItem(FILM_OVERRIDES_KEY, raw);
  }
  scheduleProfileHandoff();
}

function notify(key) {
  for (const listener of [...listeners]) {
    try { listener(key); } catch { /* Other views should still update. */ }
  }
  emit(FILM_OVERRIDES_EVENT, { key });
}

export function filmOverrideSnapshot() {
  const entries = readAll();
  return movie => entries.get(filmOverrideKey(movie)) || null;
}

export function getFilmOverride(movie) {
  return filmOverrideSnapshot()(movie);
}

export function saveFilmOverride(movie, patch) {
  const fail = error => ({ ok: false, override: null, error });
  const key = filmOverrideKey(movie);
  if (!key || !patch || typeof patch !== 'object') return fail('Could not identify this film.');
  if (patch.wikiTitle != null && (typeof patch.wikiTitle !== 'string' ||
      (patch.wikiTitle.trim() && !filmWikipediaTarget(patch.wikiTitle)))) {
    return fail('Enter an English Wikipedia article link or exact title.');
  }
  if (patch.imdbId != null && parseImdbInput(patch.imdbId) === null) {
    return fail('Enter a valid IMDb title link or ID.');
  }
  const entries = readAll();
  const override = cleanEntry({ ...entries.get(key), ...patch, updatedAt: Date.now() });
  entries.delete(key);
  try {
    writeAll(override ? new Map([[key, override], ...entries]) : entries);
  } catch {
    return fail('Could not save film info. Check available profile storage and try again.');
  }
  notify(key);
  return { ok: true, override, error: '' };
}

export function clearFilmOverride(movie) {
  const key = filmOverrideKey(movie);
  const entries = readAll();
  if (!entries.delete(key)) return false;
  try { writeAll(entries); } catch { return false; }
  notify(key);
  return true;
}

export function clearFilmOverrides({ sync = true } = {}) {
  try { globalThis.localStorage?.removeItem(FILM_OVERRIDES_KEY); } catch { /* Storage disabled. */ }
  if (sync) scheduleProfileHandoff();
  notify('');
}

export function onFilmOverridesChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function listAllFilmOverrideGenres() {
  return [...new Set([...readAll().values()].flatMap(entry => entry.genres || []))].sort();
}
