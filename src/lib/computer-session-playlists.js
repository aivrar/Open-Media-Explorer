/**
 * Computer session playlists. New lists live in memory and disappear when the
 * page session ends. Locking writes them to the caller's settings store.
 * This module does not import state.js or the player.
 */

import { droppedEntry, droppedPlaylistItems, indexedDropRefs, releaseUnusedDrops } from './computer-dropped-files.js';
import { reorderKeyedList } from './computer-selection.js';

const MAX_NAME = 80;

let lists = [];
let seq = 1;
let itemSeq = 1;
let savedSignature = '[]';
let onChange = null;
const listeners = new Set();

function cleanText(value, limit) {
  return [...String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, limit).join('');
}

function cleanName(value) {
  return cleanText(value, MAX_NAME);
}

function playlistLetter(index) {
  let n = index;
  let name = '';
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

export function nextComputerPlaylistName(existing, preferred) {
  const names = new Set((existing || []).map((playlist) => playlist.name));
  const wanted = cleanName(preferred);
  if (wanted && !names.has(wanted)) return wanted;
  // A taken "Playlist A" stays on the letter sequence. Other taken names get a suffix.
  const automatic = !wanted || /^Playlist [A-Z]+$/.test(wanted);
  if (wanted && !automatic) {
    for (let n = 2; n < 1000; n += 1) {
      const suffix = ` ${n}`;
      const base = wanted.slice(0, Math.max(0, MAX_NAME - suffix.length));
      const candidate = `${base}${suffix}`;
      if (!names.has(candidate)) return candidate;
    }
  }
  for (let n = 0; n < 1000; n += 1) {
    const candidate = `Playlist ${playlistLetter(n)}`;
    if (!names.has(candidate)) return candidate;
  }
  return 'Playlist';
}

function noteKey(key) {
  const match = /^i-(\d+)$/.exec(String(key || ''));
  if (match && match[1].length <= 12) itemSeq = Math.max(itemSeq, Number(match[1]) + 1);
}

function noteId(id) {
  const match = /^csp-(\d+)$/.exec(String(id || ''));
  if (match && match[1].length <= 12) seq = Math.max(seq, Number(match[1]) + 1);
}

function normalizeItem(item, key) {
  const ref = cleanText(item?.ref || item?.id || '', 200);
  if (!ref) return null;
  const stored = { key, ref };
  const title = cleanText(item?.cueTitle, 200);
  if (title) stored.cueTitle = title;
  const performer = cleanText(item?.cuePerformer, 200);
  if (performer) stored.cuePerformer = performer;
  if (item?.cueTrack != null && item.cueTrack !== '') {
    const track = cleanText(item.cueTrack, 8);
    if (track) stored.cueTrack = track;
  }
  const start = Number(item?.cueStart);
  if (item.cueStart != null && Number.isFinite(start) && start >= 0) stored.cueStart = start;
  const end = Number(item?.cueEnd);
  if (item.cueEnd != null && Number.isFinite(end) && end >= 0) stored.cueEnd = end;
  return stored;
}

function takeItems(items, existing = []) {
  const occupied = new Set(existing.map((item) => item.key));
  const stored = [];
  for (const item of items || []) {
    let key = `i-${itemSeq++}`;
    while (occupied.has(key)) key = `i-${itemSeq++}`;
    const next = normalizeItem(item, key);
    if (next) stored.push(next);
  }
  return stored;
}

function itemSnapshot(item) {
  const copy = { key: item.key, ref: item.ref };
  if (item.cueTitle) copy.cueTitle = item.cueTitle;
  if (item.cuePerformer) copy.cuePerformer = item.cuePerformer;
  if (item.cueTrack != null && item.cueTrack !== '') copy.cueTrack = item.cueTrack;
  if (Number.isFinite(item.cueStart)) copy.cueStart = item.cueStart;
  if (Number.isFinite(item.cueEnd)) copy.cueEnd = item.cueEnd;
  return copy;
}

function persistentItem(item) {
  return !/^(?:dropped:|blob:|file:|[a-z]:)/i.test(item.ref) && !/[\\/]/.test(item.ref);
}

function savedPlaylist(playlist) {
  return {
    id: playlist.id,
    name: playlist.name,
    locked: true,
    items: playlist.items.filter(persistentItem).map(itemSnapshot),
  };
}

function lockedSnapshot() {
  return lists.filter((playlist) => playlist.locked).map(savedPlaylist);
}

function commit(persist, rollback) {
  if (persist) {
    const snapshot = lockedSnapshot();
    const previous = savedSignature;
    savedSignature = JSON.stringify(snapshot);
    if (savedSignature !== previous && onChange?.(snapshot) === false) {
      savedSignature = previous;
      rollback();
      releaseUnusedDrops(lists);
      return false;
    }
  }
  releaseUnusedDrops(lists);
  for (const fn of listeners) fn(lists);
  return true;
}

export function normalizeLockedComputerPlaylists(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const ids = new Set();
  for (const entry of raw) {
    if (entry?.locked !== true || typeof entry.id !== 'string'
        || !/^[\w:-]{1,40}$/.test(entry.id) || ids.has(entry.id)) continue;
    ids.add(entry.id);
    const items = [];
    const keys = new Set();
    let fallback = 1;
    for (const item of Array.isArray(entry.items) ? entry.items : []) {
      let key = item?.key;
      if (typeof key !== 'string' || !/^[\w:-]{1,40}$/.test(key) || keys.has(key)) {
        do { key = `i-${fallback++}`; } while (keys.has(key));
      }
      const stored = normalizeItem(item, key);
      if (stored && persistentItem(stored)) { keys.add(key); items.push(stored); }
    }
    out.push({ id: entry.id, name: cleanName(entry.name) || 'Playlist', locked: true, items });
  }
  return out;
}

export function syncLockedComputerPlaylists(source) {
  const saved = normalizeLockedComputerPlaylists(source);
  const signature = JSON.stringify(saved);
  if (signature === savedSignature) return;
  savedSignature = signature;
  const savedIds = new Set(saved.map((playlist) => playlist.id));
  const ephemeral = lists.filter((playlist) => !playlist.locked);
  for (const playlist of saved) {
    noteId(playlist.id);
    for (const item of playlist.items) noteKey(item.key);
  }
  for (const playlist of ephemeral) {
    if (savedIds.has(playlist.id)) playlist.id = `csp-${seq++}`;
  }
  const current = new Map(lists.filter(playlist => playlist.locked).map(playlist => [playlist.id, playlist]));
  const restored = saved.map(playlist => {
    const existing = current.get(playlist.id);
    return existing && JSON.stringify(savedPlaylist(existing)) === JSON.stringify(playlist) ? existing : playlist;
  });
  lists = [...restored, ...ephemeral];
  releaseUnusedDrops(lists);
  for (const fn of listeners) fn(lists);
}

export function ensureComputerSessionPlaylists(stored, onLockedChange) {
  onChange = typeof onLockedChange === 'function' ? onLockedChange : null;
  syncLockedComputerPlaylists(typeof stored === 'function' ? stored() : stored);
  return lists;
}

export function resetComputerSessionPlaylistsForTests() {
  lists = [];
  releaseUnusedDrops(lists);
  seq = 1;
  itemSeq = 1;
  savedSignature = '[]';
  onChange = null;
  listeners.clear();
}

export function computerSessionPlaylists() {
  return lists;
}

export function computerSessionPlaylist(id) {
  return lists.find((playlist) => playlist.id === id) || null;
}

export function lockedComputerSessionPlaylists() {
  return lockedSnapshot();
}

export function subscribeComputerSessionPlaylists(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// The host exposes paths only during the drop. Keep the original Files for
// session playback, but look up their captured paths after the catalog loads.
export function captureComputerDrop(droppedFiles) {
  const files = Array.from(droppedFiles);
  const paths = files.map(file => ({ path: file.pywebviewFullPath || file.path }));
  return snapshot => {
    const refs = indexedDropRefs(paths, snapshot);
    const unmatched = droppedPlaylistItems(files.filter((_, index) => !refs[index]));
    let next = 0;
    return { refs, unmatched, items: refs.map(ref => ref ? { ref } : unmatched[next++]) };
  };
}

export function createComputerSessionPlaylist({ name, items } = {}) {
  const playlist = {
    id: `csp-${seq}`,
    name: nextComputerPlaylistName(lists, name),
    locked: false,
    items: takeItems(items),
  };
  seq += 1;
  lists.push(playlist);
  commit();
  return playlist;
}

export function renameComputerSessionPlaylist(id, name) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const next = cleanName(name);
  if (!next) return playlist;
  const previous = playlist.name;
  playlist.name = next;
  return commit(playlist.locked, () => { playlist.name = previous; }) ? playlist : null;
}

export function setComputerSessionPlaylistLocked(id, locked) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const previous = playlist.locked;
  playlist.locked = locked === true;
  return commit(previous !== playlist.locked, () => { playlist.locked = previous; }) ? playlist : null;
}

export function deleteComputerSessionPlaylist(id) {
  const index = lists.findIndex((playlist) => playlist.id === id);
  if (index < 0) return false;
  const [playlist] = lists.splice(index, 1);
  return commit(playlist.locked, () => lists.splice(index, 0, playlist));
}

export function addComputerSessionPlaylistItems(id, items, { replace = false } = {}) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) {
    releaseUnusedDrops(lists);
    return null;
  }
  const additions = takeItems(items, playlist.items);
  if (replace) {
    if (!additions.length) return null;
    const previous = playlist.items;
    playlist.items = additions;
    return commit(playlist.locked, () => { playlist.items = previous; }) ? playlist : null;
  }
  const size = playlist.items.length;
  for (const item of additions) playlist.items.push(item);
  return commit(playlist.locked, () => { playlist.items.length = size; }) ? playlist : null;
}

export function removeComputerSessionPlaylistItem(id, key) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const index = playlist.items.findIndex((item) => item.key === key);
  if (index < 0) return playlist;
  const [item] = playlist.items.splice(index, 1);
  return commit(playlist.locked, () => playlist.items.splice(index, 0, item)) ? playlist : null;
}

export function moveComputerSessionPlaylistItem(id, from, to) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const items = playlist.items;
  if (!Number.isInteger(from) || !Number.isInteger(to)) return playlist;
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) return playlist;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  return commit(playlist.locked, () => {
    items.splice(to, 1);
    items.splice(from, 0, item);
  }) ? playlist : null;
}

export function removeComputerSessionPlaylistItems(id, keys) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const wanted = new Set((keys || []).filter((key) => typeof key === 'string'));
  if (!wanted.size) return playlist;
  const previous = playlist.items;
  const next = previous.filter((item) => !wanted.has(item.key));
  if (next.length === previous.length) return playlist;
  playlist.items = next;
  return commit(playlist.locked, () => { playlist.items = previous; }) ? playlist : null;
}

/** Move the named rows as one block. `toIndex` is an insert-before index in the original list. */
export function reorderComputerSessionPlaylistItems(id, keys, toIndex) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist) return null;
  const { items, changed } = reorderKeyedList(playlist.items, (item) => item.key, keys, toIndex);
  if (!changed) return playlist;
  const previous = playlist.items;
  playlist.items = items;
  return commit(playlist.locked, () => { playlist.items = previous; }) ? playlist : null;
}

export function nudgeComputerSessionPlaylistItems(id, keys, delta) {
  const playlist = computerSessionPlaylist(id);
  if (!playlist || (delta !== -1 && delta !== 1)) return playlist;
  const wanted = new Set((keys || []).filter((key) => typeof key === 'string'));
  const indexes = [];
  playlist.items.forEach((item, index) => { if (wanted.has(item.key)) indexes.push(index); });
  if (!indexes.length || (delta < 0 ? indexes[0] === 0 : indexes.at(-1) === playlist.items.length - 1)) return playlist;
  const toIndex = delta < 0 ? indexes[0] - 1 : indexes[indexes.length - 1] + 2;
  return reorderComputerSessionPlaylistItems(id, [...wanted], toIndex);
}

/** Playlist rows for the Computer table. Missing library files stay visible and unplayable. */
export function resolveComputerPlaylistEntries(playlist, libraryItems) {
  const byId = new Map();
  for (const entry of libraryItems || []) {
    if (entry?.id != null) byId.set(entry.id, entry);
  }
  return (playlist?.items || []).map((item) => {
    const cue = {};
    if (item.cueTitle) cue.cueTitle = item.cueTitle;
    if (item.cuePerformer) cue.cuePerformer = item.cuePerformer;
    if (item.cueTrack != null && item.cueTrack !== '') cue.cueTrack = item.cueTrack;
    if (Number.isFinite(item.cueStart)) cue.cueStart = item.cueStart;
    if (Number.isFinite(item.cueEnd)) cue.cueEnd = item.cueEnd;
    const found = byId.get(item.ref) || droppedEntry(item.ref);
    if (!found) {
      return {
        id: item.ref,
        title: item.cueTitle || 'Missing file',
        artist: item.cuePerformer || '',
        error: 'Not found',
        missing: true,
        kind: 'audio',
        playlistKey: item.key,
        ...cue,
      };
    }
    return {
      ...found,
      ...(item.cueTitle ? { title: item.cueTitle } : {}),
      ...(item.cuePerformer ? { artist: item.cuePerformer } : {}),
      ...(item.cueTrack != null && item.cueTrack !== '' ? { track: item.cueTrack } : {}),
      playlistKey: item.key,
      ...cue,
    };
  });
}
