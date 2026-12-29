import {
  BULK_FAVORITES_LIMIT, emit, getComputerStarsEpoch, getState, isComputerStarConfirmed, isFavorite, isLocalFileFavorite,
  restoreFavoriteEntries, saveSettings, subscribe,
} from './state.js';
import { favoriteGroupsSnapshot, mergeFavoriteGroups } from './favorite-groups.js';
import { arrangeComputerFavorites } from './computer-favorites-order.js';
import { favoriteNamesSnapshot } from './favorite-names.js';
import { mergeFavoriteNames } from './favorite-rename.js';
import { playlistBadgeName } from './playlists.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import {
  COMPUTER_REMOVED_FAVORITES_KEY, MAX_PROFILE_BYTES, newestRemovedEntries, parseRemovedEntries, profileStorageSize,
  readProfileStorage, REMOVED_FAVORITES_KEY,
} from './profile-storage.js';
import { clearPersistenceFailure, reportPersistenceFailure } from './persistence-notice.js';

export { REMOVED_LIMIT } from './profile-storage.js';
export const REMOVED_CHANGE = 'removed-favorites-change';
let lastRemoval = 0;
let logGeneration = 0;

function readEntries(key) {
  try {
    return parseRemovedEntries(globalThis.localStorage?.getItem(key));
  } catch {
    return [];
  }
}

function readLog() {
  const entries = [...readEntries(REMOVED_FAVORITES_KEY), ...readEntries(COMPUTER_REMOVED_FAVORITES_KEY)];
  return newestRemovedEntries(entries);
}

function writeEntries(key, raw) {
  if (raw == null) localStorage.removeItem(key);
  else localStorage.setItem(key, raw);
}

export function removedFavorites() {
  return readLog().filter(entry => !isFavorite(entry.item.id));
}

function saveLog(entries) {
  const written = [];
  try {
    // Leave room for the active profile. Local Computer stars never travel
    // with a profile and therefore do not consume its transfer budget.
    const profile = readProfileStorage(localStorage);
    delete profile[REMOVED_FAVORITES_KEY];
    let room = MAX_PROFILE_BYTES - profileStorageSize(profile) - 1;
    const encoder = new TextEncoder();
    const portable = [];
    const local = [];
    let localRoom = MAX_PROFILE_BYTES - 1;
    for (const entry of entries) {
      const raw = JSON.stringify(entry);
      const size = encoder.encode(raw).length + 1;
      if (isLocalFileFavorite(entry.item)) {
        if (size > localRoom) continue;
        localRoom -= size;
        local.push(raw);
      } else if (size <= room) {
        room -= size;
        portable.push(raw);
      }
    }
    for (const [key, rows] of [[REMOVED_FAVORITES_KEY, portable], [COMPUTER_REMOVED_FAVORITES_KEY, local]]) {
      const before = localStorage.getItem(key);
      const after = rows.length ? '[' + rows.join(',') + ']' : null;
      if (before === after) continue;
      writeEntries(key, after);
      written.push([key, before]);
    }
    if (portable.length + local.length < entries.length) {
      reportPersistenceFailure(REMOVED_FAVORITES_KEY, 'Profile storage is full. Some removed favorites could not be kept.');
    } else clearPersistenceFailure(REMOVED_FAVORITES_KEY);
    scheduleProfileHandoff();
    emit(REMOVED_CHANGE);
    return true;
  } catch {
    for (const [key, raw] of written.reverse()) {
      try { writeEntries(key, raw); } catch { /* Storage is unavailable. */ }
    }
    reportPersistenceFailure(REMOVED_FAVORITES_KEY, 'Could not save changes to Removed Favorites. Check available storage.');
    return false;
  }
}

export function clearRemovedFavorites() {
  if (!saveLog([])) return false;
  logGeneration += 1;
  return true;
}

// Both removal paths publish these same entries to Undo after a successful
// save. Capture names and memberships before favorites-change prunes them.
subscribe('favorites-before-remove', ({ entries }) => {
  const groups = favoriteGroupsSnapshot();
  const { names } = favoriteNamesSnapshot();
  const removedAt = lastRemoval = Math.max(Date.now(), lastRemoval + 1);
  const state = getState();
  const localOrder = arrangeComputerFavorites(
    state.favorites.filter(isLocalFileFavorite), state.settings?.computerFavoritesOrder, item => item.id,
  ).map(item => item.id);
  for (const entry of entries) {
    const { item } = entry;
    Object.assign(entry, {
      removedAt,
      customName: names.get(item.id) || '',
      groupIds: groups.groupsOf(item.id),
      groupNames: groups.namesOf(item.id),
      playlistName: item.source === 'playlist' ? playlistBadgeName(item) : item._extra?.playlistName || '',
    });
    if (isLocalFileFavorite(item)) {
      const at = localOrder.indexOf(item.id);
      entry.localOrder = at;
      entry.beforeId = localOrder[at - 1];
      entry.afterId = localOrder[at + 1];
    }
  }
});

subscribe('favorites-removed', ({ entries, localWrite }) => {
  const generation = logGeneration;
  const record = batch => {
    if (!batch.length || generation !== logGeneration) return;
    saveLog(newestRemovedEntries([...batch, ...readLog()]));
  };
  record(entries.filter(({ item }) => !isLocalFileFavorite(item)));
  if (localWrite) void localWrite.then(() => record(entries.filter(({ item }) =>
    isLocalFileFavorite(item) && !isComputerStarConfirmed(item.id) && !isFavorite(item.id))), () => {});
});

function pruneLog() {
  const entries = readLog();
  const kept = entries.filter(({ item }) => isLocalFileFavorite(item)
    ? !isComputerStarConfirmed(item.id) : !isFavorite(item.id));
  if (kept.length !== entries.length) saveLog(kept);
}
subscribe('favorites-change', pruneLog);
subscribe('favorites-restored', pruneLog);
subscribe('computer-stars-settled', pruneLog);
subscribe('profile-cleared', () => {
  logGeneration += 1;
  emit(REMOVED_CHANGE);
});

export function restoreRemovedEntries(entries) {
  const epoch = getComputerStarsEpoch();
  let room = BULK_FAVORITES_LIMIT - getState().favorites.filter(item => !isLocalFileFavorite(item)).length;
  const missing = entries.filter(({ item }) => !isFavorite(item.id));
  const selected = missing.filter(({ item }) => isLocalFileFavorite(item) || room-- > 0);
  let localWrite;
  const result = restoreFavoriteEntries(selected, { onLocalWrite: value => { localWrite = value; } });
  const portable = selected.filter(({ item }) => !isLocalFileFavorite(item) && isFavorite(item.id));
  const portableMetadata = restoreMetadata(portable);
  const finish = (local = [], localFailed = false, orderFailed = false) => {
    const localMetadata = restoreMetadata(local);
    return {
      ...result, restored: portable.length + local.length, failed: result.failed || localFailed,
      leftOut: missing.length - selected.length,
      incomplete: Boolean(result.eqFailed || result.streamsFailed || portableMetadata || localMetadata || orderFailed),
    };
  };
  if (!localWrite) return finish();
  return localWrite.then(saved => {
    // A partial batch can still have confirmed stars. After reset even those
    // confirmations belong to the old profile until the queued clear runs.
    if (epoch !== getComputerStarsEpoch()) return { ...result, restored: 0, failed: true, leftOut: missing.length };
    const requested = selected.filter(({ item }) => isLocalFileFavorite(item));
    const confirmed = requested.filter(({ item }) => isComputerStarConfirmed(item.id));
    const ordered = confirmed.filter(entry => entry.localOrder >= 0);
    let orderFailed = false;
    if (ordered.length) {
      const state = getState();
      const restored = new Set(ordered.map(({ item }) => item.id));
      const remaining = state.favorites.filter(item => isLocalFileFavorite(item) && !restored.has(item.id));
      const order = arrangeComputerFavorites(remaining, state.settings.computerFavoritesOrder, item => item.id)
        .map(item => item.id);
      for (const { item, localOrder, beforeId, afterId } of ordered) {
        const after = order.indexOf(afterId);
        const before = order.indexOf(beforeId);
        order.splice(after !== -1 ? after : before !== -1 ? before + 1 : localOrder, 0, item.id);
      }
      orderFailed = !saveSettings({ computerFavoritesOrder: order });
    }
    return finish(confirmed, !saved || confirmed.length !== requested.length, orderFailed);
  });
}

function restoreMetadata(restored) {
  if (!restored.length) return false;
  // A renamed category keeps its identity. If deleted, merge by its old
  // name or recreate it within the group limit, in one write per store.
  const groups = favoriteGroupsSnapshot();
  const memberships = restored.map(({ item, groupIds, groupNames }) => [
    item.id, Array.isArray(groupNames) ? groupNames.map((name, i) =>
      groups.nameOf(groupIds?.[i]) || name).filter(name => typeof name === 'string' && name) : [],
  ]);
  const categories = mergeFavoriteGroups(new Set(memberships.flatMap(([, names]) => names)), memberships);
  const names = mergeFavoriteNames(restored.map(({ item, customName }) => [item.id, customName]));
  return !categories.ok || categories.skipped || !names.ok || names.skipped;
}
