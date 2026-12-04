/**
 * Non-destructive custom display names for Computer folder cards (both saved
 * root folders and subfolders). Never renames folders on disk.
 */

export const COMPUTER_FOLDER_NAMES_KEY = 'worldmedia.computerfoldernames.v1';
export const MAX_FOLDER_NAME_LENGTH = 120;

const listeners = new Set();
let cache = null;

export function cleanFolderDisplayName(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_FOLDER_NAME_LENGTH);
}

function readStorage() {
  if (cache) return cache;
  const out = Object.create(null);
  try {
    const raw = globalThis.localStorage?.getItem?.(COMPUTER_FOLDER_NAMES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const map = parsed && typeof parsed === 'object' && parsed.names && typeof parsed.names === 'object'
        ? parsed.names : null;
      if (map) {
        for (const [key, value] of Object.entries(map)) {
          const clean = cleanFolderDisplayName(value);
          if (key && clean) out[key] = clean;
        }
      }
    }
  } catch {
    // Corrupted or unavailable storage falls back cleanly to empty names.
  }
  cache = out;
  return cache;
}

function writeStorage(map) {
  const keys = Object.keys(map);
  try {
    if (!keys.length) globalThis.localStorage?.removeItem?.(COMPUTER_FOLDER_NAMES_KEY);
    else globalThis.localStorage?.setItem?.(COMPUTER_FOLDER_NAMES_KEY, JSON.stringify({ v: 1, names: map }));
  } catch {
    return false;
  }
  return true;
}

function notify(key) {
  for (const fn of [...listeners]) {
    try { fn(key); } catch {}
  }
}

export function getComputerFolderName(folderKey) {
  if (typeof folderKey !== 'string' || !folderKey) return '';
  return readStorage()[folderKey] || '';
}

export function setComputerFolderName(folderKey, name) {
  if (typeof folderKey !== 'string' || !folderKey) return { ok: false, name: '' };
  const clean = cleanFolderDisplayName(name);
  const map = { ...readStorage() };
  if (clean) map[folderKey] = clean;
  else delete map[folderKey];
  cache = map;
  const saved = writeStorage(map);
  notify(folderKey);
  return { ok: saved, name: clean };
}

export function removeComputerFolderNamesForRoot(rootId) {
  if (typeof rootId !== 'string' || !rootId) return false;
  const map = { ...readStorage() };
  let changed = false;
  for (const key of Object.keys(map)) {
    try {
      const parsed = JSON.parse(key);
      if (Array.isArray(parsed) && parsed[0] === rootId) {
        delete map[key];
        changed = true;
      }
    } catch {
      // Ignore non-JSON keys.
    }
  }
  if (!changed) return false;
  cache = map;
  writeStorage(map);
  notify('');
  return true;
}

export function onComputerFolderNamesChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function resetComputerFolderNamesCache() {
  cache = null;
}
