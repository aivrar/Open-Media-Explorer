import { stageComputerMoves } from './part-resume.js';
import {
  checkProfileStorageBudget, MAX_PROFILE_BYTES, profileStorageSize, readProfileStorage,
} from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit } from './state.js';

export const BOOK_NOTES_KEY = 'worldmedia.booknotes.v1';
export const BOOK_NOTES_EVENT = 'book-notes-change';
export const MAX_BOOK_NOTE_CHARS = 8000;

const MAX_BOOKS = 200;
const MAX_NOTES_BYTES = 128 * 1024;
const utf8 = new TextEncoder();
const listeners = new Set();

function notify(bookKey = '') {
  for (const listener of [...listeners]) {
    try { listener(bookKey); } catch (_) {}
  }
  try { emit(BOOK_NOTES_EVENT, { bookKey }); } catch (_) {}
}

function cleanText(value) {
  if (typeof value !== 'string') return '';
  const normalized = value.replace(/\r\n?/g, '\n').replace(/\0/g, '').trimEnd();
  if (!normalized.trim()) return '';
  return normalized.slice(0, MAX_BOOK_NOTE_CHARS);
}

function cleanEntry(raw) {
  if (typeof raw === 'string') {
    const text = cleanText(raw);
    return text ? { text, updatedAt: 0 } : null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const text = cleanText(raw.text);
  if (!text) return null;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) >= 0
    ? Math.floor(Number(raw.updatedAt))
    : 0;
  return { text, updatedAt };
}

function readAll() {
  try {
    const storage = globalThis.localStorage;
    const raw = storage?.getItem?.(BOOK_NOTES_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map();
    const notes = new Map();
    for (const [bookKey, value] of Object.entries(parsed)) {
      if (!bookKey) continue;
      const entry = cleanEntry(value);
      if (!entry) continue;
      notes.set(bookKey, entry);
      if (notes.size >= MAX_BOOKS) break;
    }
    return notes;
  } catch (_) {
    return new Map();
  }
}

function writeAll(notes) {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    const profile = readProfileStorage(storage);
    delete profile[BOOK_NOTES_KEY];
    const available = Math.min(MAX_NOTES_BYTES, MAX_PROFILE_BYTES - profileStorageSize(profile));
    const out = {};
    let count = 0;
    for (const [bookKey, entry] of notes) {
      if (!bookKey || !entry?.text) continue;
      out[bookKey] = { text: entry.text, updatedAt: entry.updatedAt || 0 };
      count++;
      if (count >= MAX_BOOKS) break;
    }
    if (!count) {
      storage.removeItem(BOOK_NOTES_KEY);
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
    checkProfileStorageBudget(storage, [[BOOK_NOTES_KEY, raw]]);
    storage.setItem(BOOK_NOTES_KEY, raw);
    scheduleProfileHandoff();
    return true;
  } catch (_) {
    return false;
  }
}

export function readBookNote(bookKey) {
  if (typeof bookKey !== 'string' || !bookKey) return '';
  return readAll().get(bookKey)?.text || '';
}

export function saveBookNote(bookKey, text) {
  if (typeof bookKey !== 'string' || !bookKey) return { ok: false, text: '' };
  const cleaned = cleanText(text);
  const notes = readAll();
  const ordered = new Map();
  if (cleaned) {
    ordered.set(bookKey, { text: cleaned, updatedAt: Date.now() });
  }
  for (const [key, entry] of notes) {
    if (key !== bookKey) ordered.set(key, entry);
  }
  if (!writeAll(ordered)) return { ok: false, text: readBookNote(bookKey) };
  notify(bookKey);
  return { ok: true, text: cleaned };
}

export function onBookNotesChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function moveComputerBookNotes(moves) {
  const notes = readAll();
  if (!notes.size) return;
  stageComputerMoves(moves, (batch) => {
    const keyTargets = new Map();
    for (const [from, to] of batch.destinations) {
      if (batch.entriesById.has(from) && !batch.entriesById.has(to)) continue;
      keyTargets.set(JSON.stringify([from]), JSON.stringify([to]));
    }
    if (!keyTargets.size) return;
    let changed = false;
    const updated = new Map();
    for (const [bookKey, entry] of notes) {
      const target = keyTargets.get(bookKey) ?? bookKey;
      if (target !== bookKey) changed = true;
      const existing = updated.get(target);
      if (!existing || (entry.updatedAt || 0) >= (existing.updatedAt || 0)) {
        updated.set(target, entry);
      }
    }
    if (changed && writeAll(updated)) notify('');
  });
}

export function clearBookNotes() {
  try { globalThis.localStorage?.removeItem?.(BOOK_NOTES_KEY); } catch (_) {}
  notify('');
}
