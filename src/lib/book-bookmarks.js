import { computerItemId } from './computer-catalog.js';
import { stageComputerMoves } from './part-resume.js';
import {
  checkProfileStorageBudget, MAX_PROFILE_BYTES, profileStorageSize, readProfileStorage,
} from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit } from './state.js';

export const BOOK_BOOKMARKS_KEY = 'worldmedia.bookbookmarks.v1';
export const BOOK_BOOKMARKS_EVENT = 'book-bookmarks-change';

const MAX_BOOKS = 200;
const MAX_PER_BOOK = 30;
const MAX_BOOKMARKS_BYTES = 128 * 1024;
const MAX_LABEL_LEN = 80;
const DEDUPE_WINDOW_SECONDS = 2;
const utf8 = new TextEncoder();
const listeners = new Set();
let idCounter = 0;

function notify(bookKey = '') {
  for (const listener of [...listeners]) {
    try { listener(bookKey); } catch (_) {}
  }
  try { emit(BOOK_BOOKMARKS_EVENT, { bookKey }); } catch (_) {}
}

function cleanLabel(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_LABEL_LEN);
}

function cleanBookmark(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : '';
  const fileId = typeof raw.fileId === 'string' && raw.fileId.trim() ? raw.fileId.trim() : '';
  const position = Number(raw.position);
  if (!id || !fileId || !Number.isFinite(position) || position < 0) return null;
  const createdAt = Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) >= 0
    ? Math.floor(Number(raw.createdAt))
    : 0;
  return {
    id,
    fileId,
    position: Math.floor(position),
    label: cleanLabel(raw.label),
    createdAt,
  };
}

function sortBookmarks(list) {
  return [...list].sort((a, b) => a.position - b.position || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

function readAll() {
  try {
    const storage = globalThis.localStorage;
    const raw = storage?.getItem?.(BOOK_BOOKMARKS_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map();
    const books = new Map();
    for (const [bookKey, list] of Object.entries(parsed)) {
      if (!bookKey || !Array.isArray(list)) continue;
      const seenIds = new Set();
      const cleaned = [];
      for (const item of list) {
        const mark = cleanBookmark(item);
        if (!mark || seenIds.has(mark.id)) continue;
        seenIds.add(mark.id);
        cleaned.push(mark);
        if (cleaned.length >= MAX_PER_BOOK) break;
      }
      if (cleaned.length) books.set(bookKey, sortBookmarks(cleaned));
      if (books.size >= MAX_BOOKS) break;
    }
    return books;
  } catch (_) {
    return new Map();
  }
}

function writeAll(books, keepIfEmpty = false) {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    const profile = readProfileStorage(storage);
    delete profile[BOOK_BOOKMARKS_KEY];
    const available = Math.min(MAX_BOOKMARKS_BYTES, MAX_PROFILE_BYTES - profileStorageSize(profile));
    const out = {};
    let count = 0;
    for (const [bookKey, list] of books) {
      if (!bookKey || !Array.isArray(list) || !list.length) continue;
      out[bookKey] = sortBookmarks(list).slice(0, MAX_PER_BOOK);
      count++;
      if (count >= MAX_BOOKS) break;
    }
    if (!count) {
      if (keepIfEmpty) return false;
      storage.removeItem(BOOK_BOOKMARKS_KEY);
      scheduleProfileHandoff();
      return true;
    }
    let raw = JSON.stringify(out);
    if (utf8.encode(raw).byteLength > available) {
      const keys = Object.keys(out);
      while (keys.length && utf8.encode(raw).byteLength > available) {
        delete out[keys.pop()];
        raw = JSON.stringify(out);
      }
      if (!Object.keys(out).length) return false;
    }
    checkProfileStorageBudget(storage, [[BOOK_BOOKMARKS_KEY, raw]]);
    storage.setItem(BOOK_BOOKMARKS_KEY, raw);
    scheduleProfileHandoff();
    return true;
  } catch (_) {
    return false;
  }
}

function makeBookmarkId() {
  idCounter = (idCounter + 1) % 1_000_000;
  return `bm-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function listBookBookmarks(bookKey) {
  if (typeof bookKey !== 'string' || !bookKey) return [];
  const list = readAll().get(bookKey);
  return list ? list.map((mark) => ({ ...mark })) : [];
}

export function addBookBookmark(bookKey, { fileId, position, label = '' } = {}) {
  if (typeof bookKey !== 'string' || !bookKey) return null;
  if (typeof fileId !== 'string' || !fileId.trim()) return null;
  const seconds = Number(position);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const floored = Math.floor(seconds);
  const cleanedLabel = cleanLabel(label);
  const books = readAll();
  const current = books.get(bookKey) || [];
  const existingIndex = current.findIndex((mark) => mark.fileId === fileId
    && Math.abs(mark.position - floored) <= DEDUPE_WINDOW_SECONDS);
  let saved;
  let nextList;
  if (existingIndex >= 0) {
    const prev = current[existingIndex];
    saved = {
      ...prev,
      position: floored,
      label: cleanedLabel || prev.label,
    };
    nextList = [...current];
    nextList[existingIndex] = saved;
  } else {
    saved = {
      id: makeBookmarkId(),
      fileId: fileId.trim(),
      position: floored,
      label: cleanedLabel,
      createdAt: Date.now(),
    };
    nextList = [...current, saved];
    if (nextList.length > MAX_PER_BOOK) {
      // Drop oldest created bookmark when at per-book limit.
      let oldestIndex = 0;
      for (let i = 1; i < nextList.length; i++) {
        if (nextList[i].createdAt < nextList[oldestIndex].createdAt) oldestIndex = i;
      }
      nextList.splice(oldestIndex, 1);
    }
  }
  // Keep recently modified books at the front so LRU trimming preserves active books.
  const ordered = new Map([[bookKey, sortBookmarks(nextList)]]);
  for (const [key, value] of books) {
    if (key !== bookKey) ordered.set(key, value);
  }
  if (!writeAll(ordered, true)) return null;
  notify(bookKey);
  return { ...saved };
}

export function removeBookBookmark(bookKey, bookmarkId) {
  if (typeof bookKey !== 'string' || !bookKey || typeof bookmarkId !== 'string' || !bookmarkId) return null;
  const books = readAll();
  const current = books.get(bookKey);
  if (!current) return null;
  const index = current.findIndex((mark) => mark.id === bookmarkId);
  if (index < 0) return null;
  const [removed] = current.splice(index, 1);
  if (!current.length) books.delete(bookKey);
  else books.set(bookKey, current);
  if (!writeAll(books, false)) return null;
  notify(bookKey);
  return { ...removed };
}

export function restoreBookBookmark(bookKey, bookmark) {
  const clean = cleanBookmark(bookmark);
  if (typeof bookKey !== 'string' || !bookKey || !clean) return null;
  const books = readAll();
  const current = (books.get(bookKey) || []).filter((mark) => mark.id !== clean.id);
  if (current.length >= MAX_PER_BOOK) {
    const oldest = current.reduce((a, b) => a.createdAt <= b.createdAt ? a : b);
    current.splice(current.indexOf(oldest), 1);
  }
  const ordered = new Map([[bookKey, [...current, clean]]]);
  for (const [key, value] of books) {
    if (key !== bookKey) ordered.set(key, value);
  }
  if (!writeAll(ordered, true) || !readAll().get(bookKey)?.some(mark => mark.id === clean.id)) return null;
  notify(bookKey);
  return { ...clean };
}

export function onBookBookmarksChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Retain the newest marks when book keys converge or file ids become aliases.
function mergeBookmarks(marks) {
  const merged = [];
  for (const mark of marks.sort((a, b) => b.createdAt - a.createdAt)) {
    if (merged.some(other => other.id === mark.id || (other.fileId === mark.fileId
        && Math.abs(other.position - mark.position) <= DEDUPE_WINDOW_SECONDS))) continue;
    merged.push(mark);
    if (merged.length === MAX_PER_BOOK) break;
  }
  return merged;
}

function migrateBookmarks(books, bookKeyFor, fileIdFor = id => id) {
  const updated = new Map();
  const changed = new Set();
  for (const [bookKey, list] of books) {
    for (const mark of list) {
      const key = bookKeyFor(bookKey, mark.fileId);
      const fileId = fileIdFor(mark.fileId);
      if (key !== bookKey || fileId !== mark.fileId) changed.add(key);
      if (!updated.has(key)) updated.set(key, []);
      updated.get(key).push(fileId === mark.fileId ? mark : { ...mark, fileId });
    }
  }
  if (!changed.size) return;
  for (const key of changed) updated.set(key, mergeBookmarks(updated.get(key)));
  if (writeAll(updated, true)) notify('');
}

export function hasBookBookmarks() {
  try { return Boolean(globalThis.localStorage?.getItem(BOOK_BOOKMARKS_KEY)); } catch { return false; }
}

export function reconcileBookBookmarks(books) {
  const stored = readAll();
  if (!stored.size) return;
  const byFile = new Map();
  for (const book of books) {
    for (const entry of book.entries) byFile.set(computerItemId(entry), book.key);
  }
  migrateBookmarks(stored, (key, fileId) => byFile.get(fileId) ?? key);
}

export function moveComputerBookBookmarks(moves) {
  const books = readAll();
  if (!books.size) return;
  stageComputerMoves(moves, (batch) => {
    const keyTargets = new Map();
    const fileTargets = new Map();
    for (const [from, to] of batch.destinations) {
      if (batch.entriesById.has(from) && !batch.entriesById.has(to)) continue;
      keyTargets.set(JSON.stringify([from]), JSON.stringify([to]));
      fileTargets.set('computer:' + from, 'computer:' + to);
    }
    migrateBookmarks(books, key => keyTargets.get(key) ?? key, id => fileTargets.get(id) ?? id);
  });
}

export function clearBookBookmarks() {
  try { globalThis.localStorage?.removeItem?.(BOOK_BOOKMARKS_KEY); } catch (_) {}
  notify('');
}
