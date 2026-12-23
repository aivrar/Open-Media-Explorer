// Private Computer preferences. Keys are the catalog's JSON folder paths.
import { scheduleProfileHandoff } from './profile-transfer.js';
import { checkProfileStorageBudget, MAX_PROFILE_BYTES, ProfileStorageBudgetError } from './profile-storage.js';
import { clearPersistenceFailure, reportPersistenceFailure } from './persistence-notice.js';

export const COMPUTER_FOLDER_ORDER_KEY = 'worldmedia.computerFolderOrder.v1';
const titles = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
let cache;
const notice = 'computer-folder-order';

function validYear(value) {
  if (typeof value === 'string' && /^[12]\d{3}$/.test(value)) value = Number(value);
  return Number.isInteger(value) && value >= 1000 && value <= 2999 ? value : null;
}

function clean(value) {
  const out = {};
  if (value?.sort === 'year' || value?.sort === 'custom') out.sort = value.sort;
  if (value?.yearDir === 'desc') out.yearDir = 'desc';
  if (Array.isArray(value?.order)) {
    const order = [...new Set(value.order.filter(key => typeof key === 'string' && key))];
    if (order.length) out.order = order;
  }
  const year = validYear(value?.year);
  if (year != null) out.year = year;
  return out;
}

function preferences(refresh = false) {
  if (cache && !refresh) return cache;
  cache = new Map();
  try {
    const raw = globalThis.localStorage?.getItem(COMPUTER_FOLDER_ORDER_KEY);
    if (raw && (raw.length > MAX_PROFILE_BYTES || new TextEncoder().encode(raw).length > MAX_PROFILE_BYTES)) return cache;
    const folders = raw && JSON.parse(raw)?.folders;
    if (folders && typeof folders === 'object' && !Array.isArray(folders)) {
      for (const [key, value] of Object.entries(folders)) cache.set(key, clean(value));
    }
  } catch { /* Missing or damaged preferences use the defaults. */ }
  return cache;
}

export function resetFolderOrderCache() {
  cache = null;
}

function save(map) {
  const raw = map.size ? JSON.stringify({ v: 1, folders: Object.fromEntries(map) }) : undefined;
  try {
    const storage = globalThis.localStorage;
    if (raw === undefined) storage.removeItem(COMPUTER_FOLDER_ORDER_KEY);
    else {
      checkProfileStorageBudget(storage, [[COMPUTER_FOLDER_ORDER_KEY, raw]]);
      storage.setItem(COMPUTER_FOLDER_ORDER_KEY, raw);
    }
  } catch (error) {
    reportPersistenceFailure(notice, error instanceof ProfileStorageBudgetError
      ? error.message : 'Folder order and years could not be saved.');
    return false;
  }
  cache = map;
  clearPersistenceFailure(notice);
  scheduleProfileHandoff();
  return true;
}

export function removeFolderOrderForRoot(rootId) {
  const map = new Map(preferences(true));
  const before = map.size;
  for (const key of map.keys()) {
    try {
      const path = JSON.parse(key);
      if (Array.isArray(path) && path[0] === rootId) map.delete(key);
    } catch { /* Ignore unrelated keys. */ }
  }
  if (map.size !== before) save(map);
}

export function folderOrder(key, { refresh = false } = {}) {
  const saved = preferences(refresh).get(key);
  return { sort: 'alpha', yearDir: 'asc', year: null, ...saved, order: saved?.order?.slice() || [] };
}

export function setFolderOrder(key, patch, { requiredSort } = {}) {
  if (!key || typeof key !== 'string') return false;
  if (patch?.year != null && validYear(patch.year) == null) return false;
  const map = new Map(preferences(true));
  const current = map.get(key);
  if (requiredSort && (current?.sort || 'alpha') !== requiredSort) return false;
  const next = clean({ ...current, ...patch });
  if (Object.keys(next).length) map.set(key, next);
  else map.delete(key);
  return save(map);
}

export function autoFolderYear(folder) {
  let year = null;
  const pending = [folder];
  while (pending.length) {
    const node = pending.pop();
    for (const entry of node.files || []) {
      const tag = validYear(entry.year);
      if (tag == null) continue;
      if (year != null && year !== tag) return null;
      year = tag;
    }
    for (const child of node.children?.values() || []) pending.push(child);
  }
  return year;
}

export function effectiveFolderYear(folder) {
  return preferences().get(folder.key)?.year ?? autoFolderYear(folder);
}

export function sortChildFolders(parent) {
  const children = [...(parent.children?.values() || [])];
  if (children.length < 2) return children;
  const { sort, yearDir, order } = folderOrder(parent.key);
  const rank = new Map();
  if (sort === 'custom') order.forEach((key, i) => rank.set(key, i));
  if (sort === 'year') {
    for (const child of children) {
      const year = effectiveFolderYear(child);
      if (year != null) rank.set(child.key, yearDir === 'desc' ? -year : year);
    }
  }
  const last = Number.MAX_SAFE_INTEGER;
  return children.sort((a, b) => (rank.get(a.key) ?? last) - (rank.get(b.key) ?? last)
    || titles.compare(a.title, b.title));
}
