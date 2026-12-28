// Private Computer preferences. Only explicit choices are stored, never inherited views.
import { scheduleProfileHandoff } from './profile-transfer.js';
import {
  checkProfileStorageBudget, MAX_PROFILE_BYTES, profileStorageSize, ProfileStorageBudgetError, readProfileStorage,
} from './profile-storage.js';
import { clearPersistenceFailure, reportPersistenceFailure } from './persistence-notice.js';

export const COMPUTER_FOLDER_VIEWS_KEY = 'worldmedia.computerFolderViews.v1';
export const MAX_FOLDER_VIEWS = 500;
const kinds = ['videos', 'music', 'audiobooks'];
const notice = 'computer-folder-views';
const listeners = new Set();
const utf8 = new TextEncoder();
let cache;
let sessionViews;

function folderStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function validMode(kind, mode) {
  return mode === 'list' || mode === 'grid' || mode === 'large' || (kind === 'videos' && mode === 'showcase');
}

function readViews() {
  const views = new Map();
  try {
    const storage = folderStorage();
    if (!storage) return new Map(sessionViews);
    const raw = storage.getItem(COMPUTER_FOLDER_VIEWS_KEY);
    if (!raw || raw.length > MAX_PROFILE_BYTES || utf8.encode(raw).length > MAX_PROFILE_BYTES) return views;
    const saved = JSON.parse(raw);
    if (saved?.v !== 1) return views;
    // JSON folder paths retain insertion order within each kind. Interleave
    // the kinds in write order without storing a second copy of each path.
    const groups = Object.create(null);
    for (const kind of kinds) {
      const entries = saved.views?.[kind];
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) continue;
      groups[kind[0]] = Object.entries(entries).map(([key, mode]) => ({ kind, key, mode })).reverse();
    }
    function add(entry) {
      if (!entry?.key || !validMode(entry.kind, entry.mode)) return;
      views.set(entry.kind + ':' + entry.key, entry);
      if (views.size > MAX_FOLDER_VIEWS) views.delete(views.keys().next().value);
    }
    if (typeof saved.order === 'string') {
      for (const code of saved.order) add(groups[code]?.pop());
    }
    // Older profiles and external edits may have no order or only a partial one.
    for (const group of Object.values(groups)) {
      while (group.length) add(group.pop());
    }
  } catch { /* Unavailable or damaged preferences use the global view. */ }
  return views;
}

export function resetComputerFolderViewsCache({ clearSession = false } = {}) {
  cache = null;
  if (clearSession) sessionViews = undefined;
}

export function getComputerFolderView(kind, folderOrKey, { refresh = false } = {}) {
  if (!kinds.includes(kind)) return null;
  if (!cache || refresh) cache = readViews();
  if (!cache.size) return null;
  const lookup = key => cache.get(kind + ':' + key)?.mode;
  let node = folderOrKey;
  while (node?.parent) {
    const mode = lookup(node.key);
    if (mode) return mode;
    node = node.parent;
  }
  // History stores just a key, including when navigating directly to a descendant.
  const key = typeof node === 'string' ? node : node?.key;
  if (typeof key !== 'string' || !key) return null;
  const exact = lookup(key);
  if (exact) return exact;
  try {
    const path = JSON.parse(key);
    while (Array.isArray(path) && path.length > 1) {
      path.pop();
      const mode = lookup(JSON.stringify(path));
      if (mode) return mode;
    }
  } catch { /* Non-path keys only support exact matches. */ }
  return null;
}

function serialize(entries) {
  const views = {};
  let order = '';
  for (const { kind, key, mode } of entries) {
    (views[kind] ??= Object.create(null))[key] = mode;
    order += kind[0];
  }
  // Omit the order when readViews already reconstructs it. Adding it while
  // deleting a root from a legacy profile could make the payload larger.
  const grouped = kinds.map(kind => kind[0].repeat(Object.keys(views[kind] || {}).length)).join('');
  return JSON.stringify({ v: 1, views, order: order === grouped ? undefined : order });
}

function fitProfile(storage, entries) {
  // Find the longest suffix that fits. A nearly full profile can require
  // hundreds of evictions, so avoid re-reading the entire profile for each.
  const profile = readProfileStorage(storage);
  delete profile[COMPUTER_FOLDER_VIEWS_KEY];
  const available = MAX_PROFILE_BYTES - profileStorageSize(profile);
  const ordered = [...entries.values()];
  let first = 0;
  let last = ordered.length;
  let start = 0;
  let raw;
  while (first < last) {
    const candidate = serialize(ordered.slice(start));
    try {
      if (candidate.length > available || utf8.encode(candidate).length > available) {
        throw new ProfileStorageBudgetError();
      }
      checkProfileStorageBudget(storage, [[COMPUTER_FOLDER_VIEWS_KEY, candidate]]);
      raw = candidate;
      last = start;
    } catch (error) {
      if (!(error instanceof ProfileStorageBudgetError) || start === ordered.length - 1) throw error;
      first = start + 1;
    }
    start = Math.floor((first + last) / 2);
  }
  while (entries.size > ordered.length - first) entries.delete(entries.keys().next().value);
  return raw;
}

function save(views, { sync = true, shrinking = false } = {}) {
  try {
    const storage = folderStorage();
    if (!storage) {
      sessionViews = views;
      sync = false;
    } else if (!views.size) {
      storage.removeItem(COMPUTER_FOLDER_VIEWS_KEY);
    } else {
      // Root removal must preserve every other choice. The shared budget
      // check allows a strictly smaller write even for an oversized profile.
      const raw = shrinking ? serialize(views.values()) : fitProfile(storage, views);
      if (shrinking) checkProfileStorageBudget(storage, [[COMPUTER_FOLDER_VIEWS_KEY, raw]]);
      storage.setItem(COMPUTER_FOLDER_VIEWS_KEY, raw);
    }
  } catch (error) {
    reportPersistenceFailure(notice, error instanceof ProfileStorageBudgetError
      ? error.message : 'Folder views could not be saved.');
    return false;
  }
  cache = views;
  clearPersistenceFailure(notice);
  if (sync) scheduleProfileHandoff();
  notify();
  return true;
}

export function setComputerFolderView(kind, folderKey, mode) {
  if (!kinds.includes(kind) || typeof folderKey !== 'string' || !folderKey || !validMode(kind, mode)) return false;
  const views = readViews();
  const id = kind + ':' + folderKey;
  views.delete(id);
  views.set(id, { kind, key: folderKey, mode });
  if (views.size > MAX_FOLDER_VIEWS) views.delete(views.keys().next().value);
  return save(views);
}

export function removeComputerFolderViewsForRoot(rootId) {
  if (typeof rootId !== 'string' || !rootId) return false;
  const views = readViews();
  let changed = false;
  for (const [id, { key }] of views) {
    try {
      const path = JSON.parse(key);
      if (Array.isArray(path) && path[0] === rootId) {
        views.delete(id);
        changed = true;
      }
    } catch { /* Ignore unrelated keys. */ }
  }
  return changed && save(views, { shrinking: true });
}

export function clearComputerFolderViews({ sync = true } = {}) {
  sessionViews = undefined;
  return save(new Map(), { sync });
}

function notify() {
  for (const { fn } of [...listeners]) {
    try { fn(); } catch { /* Other views should still update. */ }
  }
}

function onStorage(event) {
  if (event.key !== COMPUTER_FOLDER_VIEWS_KEY && event.key !== null) return;
  resetComputerFolderViewsCache();
  notify();
}

export function onComputerFolderViewsChange(fn, target = globalThis) {
  if (typeof fn !== 'function') return () => {};
  const subscription = { fn, target };
  const watching = () => [...listeners].some(listener => listener.target === target);
  if (!watching()) target?.addEventListener?.('storage', onStorage);
  listeners.add(subscription);
  return () => {
    if (listeners.delete(subscription) && !watching()) {
      target?.removeEventListener?.('storage', onStorage);
    }
  };
}
