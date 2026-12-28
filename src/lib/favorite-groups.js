/**
 * Favorites categories (lists): named lists the user makes ("Rap", "Rock",
 * "Talk") and puts saved favorites into across all sources (Radio, TV,
 * Computer files, and Browser Web links). A favorite can belong to multiple
 * lists without ever being duplicated in the same list, or to none.
 *
 * Portable favorites and the list definitions are stored under
 * `worldmedia.favgroups.v1`:
 *   { version: 1, groups: [{ id, name }], assign: { favoriteId: groupId | groupId[] } }
 * Single-list assignments stay stored as a plain string for backwards
 * compatibility; multi-list assignments are stored as a deduplicated array.
 *
 * Local Computer favorite assignments are stored separately under
 * `worldmedia.computer.favgroups.v1` so portable profile exports never carry
 * machine-local `computer:` IDs.
 *
 * Reading never throws: missing, corrupt or unknown data simply means "no
 * categories" and never gets in the way of favorites. Data saved by a newer
 * layout (a higher version) is shown as no categories and left untouched.
 */

import {
  emit, favoritesSafeToPrune, getComputerStarsStatus, getState, isComputerStarConfirmed, STORAGE_KEYS, subscribe,
} from './state.js';
import { isComputerFavoriteId } from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { reportPersistenceFailure, clearPersistenceFailure } from './persistence-notice.js';

export const FAVORITE_GROUPS_VERSION = 1;
export const MAX_FAVORITE_GROUPS = 50;
export const MAX_GROUP_NAME_LENGTH = 40;
export const FAVORITE_GROUPS_EVENT = 'favorite-groups-change';
export const COMPUTER_FAVORITE_GROUPS_KEY = 'worldmedia.computer.favgroups.v1';
/** The Library filter value for favorites that are in no category. Never a
 *  valid category id (ids have no colon). */
export const UNCATEGORIZED = ':none';

const GROUP_ID = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_FAVORITE_ID_LENGTH = 4096;
// Invisible characters that would make two names look alike or turn text
// around (zero-width, direction marks and overrides, byte-order mark).
const INVISIBLE = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

const EMPTY = Object.freeze({ groups: Object.freeze([]), assign: new Map(), locked: false });
let cache = { raw: null, computerRaw: null, doc: EMPTY };

function storage() {
  try { return globalThis.localStorage || null; } catch (_) { return null; }
}

function readRaw(key = STORAGE_KEYS.favoriteGroups) {
  try {
    const raw = storage()?.getItem(key);
    return typeof raw === 'string' ? raw : null;
  } catch (_) { return null; }
}

/** A category name as it is saved: control and invisible characters removed,
 *  runs of spaces made one, no spaces at either end. */
export function cleanGroupName(value) {
  if (typeof value !== 'string') return '';
  let text = value;
  try { text = text.normalize('NFC'); } catch (_) { /* keep as typed */ }
  return text.replace(INVISIBLE, '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
}

function nameKey(name) { return name.toLowerCase(); }
function nameLength(name) { return [...name].length; }

function normalizeAssignedIds(rawValue, validIds) {
  const result = [];
  const seen = new Set();
  const list = Array.isArray(rawValue) ? rawValue : (typeof rawValue === 'string' ? [rawValue] : []);
  for (const gid of list) {
    if (typeof gid === 'string' && validIds.has(gid) && !seen.has(gid)) {
      seen.add(gid);
      result.push(gid);
    }
  }
  return result;
}

function serializeAssignedIds(groupIds) {
  const unique = [...new Set((groupIds || []).filter((id) => typeof id === 'string' && id))];
  if (unique.length === 0) return null;
  return unique.length === 1 ? unique[0] : unique;
}

function parseComputerAssign(raw, validIds) {
  const assign = new Map();
  if (raw == null || validIds.size === 0) return assign;
  let value;
  try { value = JSON.parse(raw); } catch (_) { return assign; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return assign;
  if (value.version !== FAVORITE_GROUPS_VERSION) return assign;
  const stored = value.assign;
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return assign;
  for (const [favoriteId, rawGroups] of Object.entries(stored)) {
    if (!isComputerFavoriteId(favoriteId) || favoriteId.length > MAX_FAVORITE_ID_LENGTH) continue;
    const list = normalizeAssignedIds(rawGroups, validIds);
    if (list.length > 0) assign.set(favoriteId, Object.freeze(list));
  }
  return assign;
}

function parseDocument(raw, computerRaw = null) {
  if (raw == null) return EMPTY;
  let value;
  try { value = JSON.parse(raw); } catch (_) { return EMPTY; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY;
  if (value.version !== FAVORITE_GROUPS_VERSION) {
    // A later layout: show nothing, and never write over it.
    const newer = Number.isInteger(value.version) && value.version > FAVORITE_GROUPS_VERSION;
    return newer ? { groups: [], assign: new Map(), locked: true } : EMPTY;
  }
  const groups = [];
  const ids = new Set();
  const names = new Set();
  for (const entry of Array.isArray(value.groups) ? value.groups : []) {
    if (groups.length >= MAX_FAVORITE_GROUPS) break;
    if (!entry || typeof entry !== 'object') continue;
    const id = typeof entry.id === 'string' ? entry.id : '';
    const name = cleanGroupName(entry.name);
    if (!GROUP_ID.test(id) || ids.has(id)) continue;
    if (!name || nameLength(name) > MAX_GROUP_NAME_LENGTH || names.has(nameKey(name))) continue;
    ids.add(id);
    names.add(nameKey(name));
    groups.push(Object.freeze({ id, name }));
  }
  const assign = new Map();
  const stored = value.assign;
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [favoriteId, rawGroups] of Object.entries(stored)) {
      if (!favoriteId || favoriteId.length > MAX_FAVORITE_ID_LENGTH || isComputerFavoriteId(favoriteId)) continue;
      const list = normalizeAssignedIds(rawGroups, ids);
      if (list.length > 0) assign.set(favoriteId, Object.freeze(list));
    }
  }
  for (const [favoriteId, list] of parseComputerAssign(computerRaw, ids)) {
    assign.set(favoriteId, list);
  }
  return { groups: Object.freeze(groups), assign, locked: false };
}

/** The saved categories, read again only when the stored text changed. */
function current() {
  const raw = readRaw(STORAGE_KEYS.favoriteGroups);
  const computerRaw = readRaw(COMPUTER_FAVORITE_GROUPS_KEY);
  if (raw !== cache.raw || computerRaw !== cache.computerRaw) {
    cache = { raw, computerRaw, doc: parseDocument(raw, computerRaw) };
  }
  return cache.doc;
}

/** The categories in their saved display order: [{ id, name }]. */
export function getFavoriteGroups() {
  return current().groups.map(({ id, name }) => ({ id, name }));
}

/** All category IDs a favorite belongs to, in order without duplicates. */
export function favoriteGroupsOf(favoriteId) {
  const list = current().assign.get(favoriteId);
  return list ? [...list] : [];
}

/** The first category id a favorite is in, or ''. */
export function favoriteGroupOf(favoriteId) {
  const list = current().assign.get(favoriteId);
  return list?.[0] || '';
}

/** One consistent view for a pass over many favorites (a filter, the counts):
 *  the store is read once instead of once per favorite. */
export function favoriteGroupsSnapshot() {
  const doc = current();
  const names = new Map(doc.groups.map((group) => [group.id, group.name]));
  const groupsOf = (favoriteId) => {
    const list = doc.assign.get(favoriteId);
    return list ? [...list] : [];
  };
  return {
    groups: doc.groups.map(({ id, name }) => ({ id, name })),
    groupOf: (favoriteId) => doc.assign.get(favoriteId)?.[0] || '',
    groupsOf,
    inGroup: (favoriteId, groupId) => Boolean(groupId && doc.assign.get(favoriteId)?.includes(groupId)),
    namesOf: (favoriteId) => groupsOf(favoriteId).map((gid) => names.get(gid)).filter(Boolean),
    nameOf: (groupId) => names.get(groupId) || '',
    has: (groupId) => names.has(groupId),
    locked: doc.locked,
  };
}

/** How many saved favorites each category holds, and how many are in none. */
export function favoriteGroupCounts(favorites = getState().favorites) {
  const doc = current();
  const counts = new Map(doc.groups.map((group) => [group.id, 0]));
  let none = 0;
  const seen = new Set();
  for (const favorite of Array.isArray(favorites) ? favorites : []) {
    const id = favorite?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const list = doc.assign.get(id);
    let matched = 0;
    if (list && list.length > 0) {
      for (const groupId of list) {
        if (counts.has(groupId)) {
          counts.set(groupId, counts.get(groupId) + 1);
          matched += 1;
        }
      }
    }
    if (matched === 0) none += 1;
  }
  return { counts, none };
}

/** Check a proposed name. Returns { ok, name, error } with a plain message. */
export function checkGroupName(value, { exceptId = '' } = {}) {
  const name = cleanGroupName(value);
  if (!name) return { ok: false, name, error: 'Type a name for the category.' };
  const length = nameLength(name);
  if (length > MAX_GROUP_NAME_LENGTH) {
    return { ok: false, name, error: `Use ${MAX_GROUP_NAME_LENGTH} characters or fewer (this name has ${length}).` };
  }
  const same = current().groups.find((group) => group.id !== exceptId && nameKey(group.name) === nameKey(name));
  if (same) return { ok: false, name, error: `There is already a category called "${same.name}".` };
  return { ok: true, name, error: '' };
}

function lockedResult() {
  return {
    ok: false,
    error: 'Your categories were saved by a newer version of World Media, so they cannot be changed here.',
  };
}

function newGroupId(taken) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const id = `g${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 6).toString(36)}`;
    if (!taken.has(id)) return id;
  }
  let counter = taken.size + 1;
  while (taken.has(`g${counter}`)) counter += 1;
  return `g${counter}`;
}

function cloneAssignments(map) {
  const next = new Map();
  for (const [favoriteId, list] of map) {
    next.set(favoriteId, [...list]);
  }
  return next;
}

/** Save the given categories and assignments, dropping assignments for
 *  favorites that are no longer saved. One write and one event. */
function commit(groups, assign, detail) {
  const target = storage();
  if (!target || typeof target.setItem !== 'function') {
    return { ok: false, error: 'Categories could not be saved because saved data is not available.' };
  }
  const saved = new Set(getState().favorites.map((favorite) => favorite?.id).filter(Boolean));
  const computerReady = getComputerStarsStatus() === 'loaded';
  const ids = new Set(groups.map((group) => group.id));
  const portableAssign = Object.create(null);
  const computerAssign = Object.create(null);
  let hasComputerAssign = false;

  for (const [favoriteId, list] of assign) {
    const cleanIds = normalizeAssignedIds(list, ids);
    if (cleanIds.length === 0) continue;
    const serialized = serializeAssignedIds(cleanIds);
    if (serialized == null) continue;
    if (isComputerFavoriteId(favoriteId)) {
      if (saved.has(favoriteId) || !computerReady || isComputerStarConfirmed(favoriteId)) {
        computerAssign[favoriteId] = serialized;
        hasComputerAssign = true;
      }
    } else if (saved.has(favoriteId)) {
      portableAssign[favoriteId] = serialized;
    }
  }

  let raw = null;
  let computerRaw = null;
  const prevComputerRaw = readRaw(COMPUTER_FAVORITE_GROUPS_KEY);
  try {
    if (groups.length === 0) {
      target.removeItem?.(STORAGE_KEYS.favoriteGroups);
      if (prevComputerRaw != null) target.removeItem?.(COMPUTER_FAVORITE_GROUPS_KEY);
    } else {
      raw = JSON.stringify({
        version: FAVORITE_GROUPS_VERSION,
        groups: groups.map(({ id, name }) => ({ id, name })),
        assign: portableAssign,
      });
      if (detail?.computerOnly !== true || raw !== cache.raw) {
        target.setItem(STORAGE_KEYS.favoriteGroups, raw);
      }
      if (hasComputerAssign) {
        computerRaw = JSON.stringify({
          version: FAVORITE_GROUPS_VERSION,
          assign: computerAssign,
        });
        if (computerRaw !== prevComputerRaw) {
          target.setItem(COMPUTER_FAVORITE_GROUPS_KEY, computerRaw);
        }
      } else if (prevComputerRaw != null) {
        target.removeItem?.(COMPUTER_FAVORITE_GROUPS_KEY);
      }
    }
  } catch (error) {
    console.warn('Could not save favorites categories:', error);
    reportPersistenceFailure('favorite-groups', 'Favorites categories could not be saved. Your favorites are unchanged. Check available disk space and retry.');
    return { ok: false, error: 'Categories could not be saved. Your favorites are unchanged.' };
  }
  clearPersistenceFailure('favorite-groups');
  cache = { raw, computerRaw, doc: raw == null ? EMPTY : parseDocument(raw, computerRaw) };
  if (detail?.computerOnly !== true) scheduleProfileHandoff();
  emit(FAVORITE_GROUPS_EVENT, detail);
  return { ok: true, error: '' };
}

function savedFavorite(favoriteId) {
  return Boolean(favoriteId) && getState().favorites.some((favorite) => favorite?.id === favoriteId);
}

/** Merge pack categories and memberships with one storage write and redraw. */
export function mergeFavoriteGroups(names, memberships) {
  const doc = current();
  const groups = [...doc.groups];
  const byName = new Map(groups.map(group => [nameKey(group.name), group.id]));
  const taken = new Set(byName.values());
  const assign = cloneAssignments(doc.assign);
  const saved = new Set(getState().favorites.map(item => item.id));
  const skipped = new Set();
  let changed = false;
  for (const raw of names) {
    const name = cleanGroupName(raw);
    if (!name || byName.has(nameKey(name))) continue;
    if (groups.length >= MAX_FAVORITE_GROUPS || nameLength(name) > MAX_GROUP_NAME_LENGTH) {
      skipped.add(nameKey(name));
      continue;
    }
    const id = newGroupId(taken);
    taken.add(id);
    byName.set(nameKey(name), id);
    groups.push({ id, name });
    changed = true;
  }
  for (const [id, categories] of memberships) {
    if (!saved.has(id)) continue;
    const previous = assign.get(id) || [];
    const next = new Set(previous);
    for (const name of categories) {
      const gid = byName.get(nameKey(cleanGroupName(name)));
      if (gid) next.add(gid);
    }
    if (next.size !== previous.length) {
      assign.set(id, [...next]);
      changed = true;
    }
  }
  if (changed && doc.locked) return lockedResult();
  const result = changed ? commit(groups, assign, { action: 'import' }) : { ok: true };
  return { ...result, added: groups.length - doc.groups.length, skipped: skipped.size };
}

/** Make a category. With `assign`, also put that favorite in it (one save).
 *  When `append` is true, keep any existing categories on that favorite. */
export function createFavoriteGroup(value, { assign = '', append = false } = {}) {
  const doc = current();
  if (doc.locked) return lockedResult();
  if (doc.groups.length >= MAX_FAVORITE_GROUPS) {
    return { ok: false, error: `You can have up to ${MAX_FAVORITE_GROUPS} categories. Delete one to make room.` };
  }
  const check = checkGroupName(value);
  if (!check.ok) return { ok: false, error: check.error };
  const group = { id: newGroupId(new Set(doc.groups.map((entry) => entry.id))), name: check.name };
  const assignments = cloneAssignments(doc.assign);
  if (assign && savedFavorite(assign)) {
    const existing = append ? (assignments.get(assign) || []) : [];
    assignments.set(assign, existing.includes(group.id) ? existing : [...existing, group.id]);
  }
  const result = commit([...doc.groups, group], assignments, { action: 'create', groupId: group.id });
  return result.ok ? { ...result, group: { ...group } } : result;
}

/** Require a complete permutation so a stale drag cannot remove a category. */
export function reorderFavoriteGroups(orderedIds) {
  const doc = current();
  if (doc.locked) return lockedResult();
  const ids = new Set(Array.isArray(orderedIds) ? orderedIds : []);
  if (!Array.isArray(orderedIds) || orderedIds.length !== doc.groups.length
      || doc.groups.some(group => !ids.has(group.id))) {
    return { ok: false, error: 'The categories changed. Try moving the category again.' };
  }
  if (doc.groups.every((group, i) => group.id === orderedIds[i])) return { ok: true, changed: false, error: '' };
  const byId = new Map(doc.groups.map(group => [group.id, group]));
  return commit(orderedIds.map(id => byId.get(id)), doc.assign, { action: 'reorder' });
}

export function moveFavoriteGroup(groupId, delta) {
  const doc = current();
  if (doc.locked) return lockedResult();
  const ids = doc.groups.map(group => group.id);
  const from = ids.indexOf(groupId);
  if (from < 0) return { ok: false, error: 'That category no longer exists.' };
  if (!Number.isSafeInteger(delta)) return { ok: false, error: 'Invalid category position.' };
  const to = Math.max(0, Math.min(ids.length - 1, from + delta));
  ids.splice(from, 1);
  ids.splice(to, 0, groupId);
  return reorderFavoriteGroups(ids);
}

export function renameFavoriteGroup(groupId, value) {
  const doc = current();
  if (doc.locked) return lockedResult();
  const found = doc.groups.find((group) => group.id === groupId);
  if (!found) return { ok: false, error: 'That category no longer exists.' };
  const check = checkGroupName(value, { exceptId: groupId });
  if (!check.ok) return { ok: false, error: check.error };
  if (check.name === found.name) return { ok: true, error: '', changed: false };
  const groups = doc.groups.map((group) => (group.id === groupId ? { id: group.id, name: check.name } : group));
  return commit(groups, cloneAssignments(doc.assign), { action: 'rename', groupId });
}

/** Delete a category. Its favorites stay saved and keep any other categories. */
export function deleteFavoriteGroup(groupId) {
  const doc = current();
  if (doc.locked) return lockedResult();
  if (!doc.groups.some((group) => group.id === groupId)) return { ok: false, error: 'That category no longer exists.' };
  const assignments = new Map();
  for (const [favoriteId, list] of doc.assign) {
    const remaining = list.filter((id) => id !== groupId);
    if (remaining.length > 0) assignments.set(favoriteId, remaining);
  }
  return commit(doc.groups.filter((group) => group.id !== groupId), assignments, { action: 'delete', groupId });
}

/** Replace a favorite's category list with one category, or clear all with ''. */
export function assignFavoriteToGroup(favoriteId, groupId = '') {
  const doc = current();
  if (doc.locked) return lockedResult();
  if (!savedFavorite(favoriteId)) return { ok: false, error: 'Only saved favorites can be put in a category.' };
  const target = groupId || '';
  if (target && !doc.groups.some((group) => group.id === target)) return { ok: false, error: 'That category no longer exists.' };
  const prev = doc.assign.get(favoriteId) || [];
  const next = target ? [target] : [];
  if (prev.length === next.length && prev.every((id, i) => id === next[i])) {
    return { ok: true, error: '', changed: false };
  }
  const assignments = cloneAssignments(doc.assign);
  if (next.length > 0) assignments.set(favoriteId, next);
  else assignments.delete(favoriteId);
  return commit(doc.groups, assignments, {
    action: 'assign',
    favoriteId,
    groupId: target,
    computerOnly: isComputerFavoriteId(favoriteId),
  });
}

/** Add a favorite to a category without removing its other categories (never duplicates). */
export function addFavoriteToGroup(favoriteId, groupId) {
  const doc = current();
  if (doc.locked) return lockedResult();
  if (!savedFavorite(favoriteId)) return { ok: false, error: 'Only saved favorites can be put in a category.' };
  if (!groupId || !doc.groups.some((group) => group.id === groupId)) return { ok: false, error: 'That category no longer exists.' };
  const prev = doc.assign.get(favoriteId) || [];
  if (prev.includes(groupId)) return { ok: true, error: '', changed: false };
  const assignments = cloneAssignments(doc.assign);
  assignments.set(favoriteId, [...prev, groupId]);
  return commit(doc.groups, assignments, {
    action: 'assign',
    favoriteId,
    groupId,
    computerOnly: isComputerFavoriteId(favoriteId),
  });
}

/** Remove a favorite from one category, keeping any other categories it belongs to. */
export function removeFavoriteFromGroup(favoriteId, groupId) {
  const doc = current();
  if (doc.locked) return lockedResult();
  if (!savedFavorite(favoriteId)) return { ok: false, error: 'Only saved favorites can be put in a category.' };
  if (!groupId || !doc.groups.some((group) => group.id === groupId)) return { ok: false, error: 'That category no longer exists.' };
  const prev = doc.assign.get(favoriteId) || [];
  if (!prev.includes(groupId)) return { ok: true, error: '', changed: false };
  const remaining = prev.filter((id) => id !== groupId);
  const assignments = cloneAssignments(doc.assign);
  if (remaining.length > 0) assignments.set(favoriteId, remaining);
  else assignments.delete(favoriteId);
  return commit(doc.groups, assignments, {
    action: 'assign',
    favoriteId,
    groupId: remaining[0] || '',
    computerOnly: isComputerFavoriteId(favoriteId),
  });
}

/** Toggle a favorite's membership in a single category without affecting its other categories. */
export function toggleFavoriteInGroup(favoriteId, groupId) {
  const doc = current();
  if (doc.locked) return lockedResult();
  const prev = doc.assign.get(favoriteId) || [];
  return prev.includes(groupId)
    ? removeFavoriteFromGroup(favoriteId, groupId)
    : addFavoriteToGroup(favoriteId, groupId);
}

/** The stored categories text with favorites given new ids: `ids` maps an
 *  old favorite id to its new id. Only the assignments change; everything
 *  else is kept as stored. Missing, unreadable or newer-layout data comes
 *  back unchanged (null stays null). Used by favorite-migration.js, which
 *  saves it together with the favorites list. */
export function favoriteGroupsTextWithNewIds(raw, ids) {
  if (raw == null) return raw;
  let value;
  try { value = JSON.parse(raw); } catch (_) { return raw; }
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== FAVORITE_GROUPS_VERSION) return raw;
  const stored = value.assign;
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return raw;
  let changed = false;
  const assign = Object.create(null);
  for (const [favoriteId, groupId] of Object.entries(stored)) {
    const next = ids.get(favoriteId);
    if (next && !Object.hasOwn(stored, next)) { assign[next] = groupId; changed = true; }
    else if (!Object.hasOwn(assign, favoriteId)) assign[favoriteId] = groupId;
  }
  return changed ? JSON.stringify({ ...value, assign }) : raw;
}

/** Drop assignments for favorites that are no longer saved. Saves only when
 *  there is something to drop. Returns true when it saved. */
export function pruneFavoriteGroups() {
  const doc = current();
  if (doc.locked || doc.assign.size === 0) return false;
  const saved = new Set(getState().favorites.map((favorite) => favorite?.id).filter(Boolean));
  const portableReady = favoritesSafeToPrune();
  const computerReady = getComputerStarsStatus() === 'loaded';
  const stale = [...doc.assign.keys()].filter((favoriteId) => {
    if (isComputerFavoriteId(favoriteId)) {
      return computerReady && !saved.has(favoriteId) && !isComputerStarConfirmed(favoriteId);
    }
    return portableReady && !saved.has(favoriteId);
  });
  if (stale.length === 0) return false;
  const computerOnly = stale.every((favoriteId) => isComputerFavoriteId(favoriteId));
  return commit(doc.groups, cloneAssignments(doc.assign), { action: 'prune', computerOnly }).ok;
}

// Removing a favorite (or clearing them all) drops its category assignment.
subscribe('favorites-change', () => { pruneFavoriteGroups(); });
subscribe('computer-stars-settled', () => { pruneFavoriteGroups(); });
