/**
 * Wikipedia articles the user chose for Now Playing ("Crumb" the band, not
 * the comic artist). Keyed by the topic Now Playing looks up (for example
 * "music:crumb", so one choice fixes every track by that artist) or by
 * "media:<item id>" when the item has no automatic topic at all.
 *
 * Kept in the page's storage under a profile key, so it is mirrored to the
 * native profile file, goes into backups and moves with the profile, the same
 * way as audiobook notes (lib/book-notes.js). Read fresh on every call, so a
 * restored or switched profile is picked up without a reload.
 */

import {
  checkProfileStorageBudget, MAX_PROFILE_BYTES, profileStorageSize, readProfileStorage,
} from './profile-storage.js';
import { scheduleProfileHandoff } from './profile-transfer.js';
import { emit } from './state.js';
import { parseWikipediaTarget } from './wikipedia.js';

export const WIKIPEDIA_OVERRIDES_KEY = 'worldmedia.wikipediaoverrides.v1';
export const WIKIPEDIA_OVERRIDES_EVENT = 'wikipedia-overrides-change';
export const MAX_WIKIPEDIA_OVERRIDES = 500;
export const MAX_WIKIPEDIA_OVERRIDE_KEY_CHARS = 300;

const MAX_OVERRIDES_BYTES = 96 * 1024;
const utf8 = new TextEncoder();
const listeners = new Set();

function cleanKey(key) {
  if (typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (!trimmed || trimmed.length > MAX_WIKIPEDIA_OVERRIDE_KEY_CHARS || /[\x00-\x1f\x7f]/.test(trimmed)) return '';
  return trimmed;
}

function cleanEntry(raw) {
  const title = typeof raw === 'string' ? raw : raw?.title;
  const target = parseWikipediaTarget(typeof title === 'string' ? title : '');
  if (!target) return null;
  const at = Number(raw?.updatedAt);
  return { title: target.title, updatedAt: Number.isFinite(at) && at >= 0 ? Math.floor(at) : 0 };
}

/** Newest first, as saved. */
function readAll() {
  const out = new Map();
  try {
    const raw = globalThis.localStorage?.getItem?.(WIKIPEDIA_OVERRIDES_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    const items = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.items : null;
    if (!items || typeof items !== 'object' || Array.isArray(items)) return out;
    for (const [key, value] of Object.entries(items)) {
      const clean = cleanKey(key);
      const entry = cleanEntry(value);
      if (!clean || !entry || out.has(clean)) continue;
      out.set(clean, entry);
      if (out.size >= MAX_WIKIPEDIA_OVERRIDES) break;
    }
  } catch (_) {
    // Corrupt or unavailable storage reads as no choices.
  }
  return out;
}

function writeAll(entries) {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return false;
    const items = {};
    let count = 0;
    for (const [key, entry] of entries) {
      items[key] = { title: entry.title, updatedAt: entry.updatedAt || 0 };
      if (++count >= MAX_WIKIPEDIA_OVERRIDES) break;
    }
    if (!count) {
      storage.removeItem(WIKIPEDIA_OVERRIDES_KEY);
      scheduleProfileHandoff();
      return true;
    }
    const profile = readProfileStorage(storage);
    delete profile[WIKIPEDIA_OVERRIDES_KEY];
    const available = Math.min(MAX_OVERRIDES_BYTES, MAX_PROFILE_BYTES - profileStorageSize(profile));
    let raw = JSON.stringify({ v: 1, items });
    // Over budget: the oldest choices go first (the map is newest first).
    const keys = Object.keys(items);
    while (keys.length > 1 && utf8.encode(raw).byteLength > available) {
      delete items[keys.pop()];
      raw = JSON.stringify({ v: 1, items });
    }
    if (utf8.encode(raw).byteLength > available) return false;
    checkProfileStorageBudget(storage, [[WIKIPEDIA_OVERRIDES_KEY, raw]]);
    storage.setItem(WIKIPEDIA_OVERRIDES_KEY, raw);
    scheduleProfileHandoff();
    return true;
  } catch (_) {
    return false;
  }
}

function notify(key) {
  for (const listener of [...listeners]) {
    try { listener(key); } catch (_) {}
  }
  try { emit(WIKIPEDIA_OVERRIDES_EVENT, { key }); } catch (_) {}
}

/** { title, url } of the article chosen for `key`, or null. */
export function getWikipediaOverride(key) {
  const clean = cleanKey(key);
  if (!clean) return null;
  const entry = readAll().get(clean);
  return entry ? parseWikipediaTarget(entry.title) : null;
}

/**
 * Choose an article for `key`. `target` is { title } (from
 * parseWikipediaTarget), a link or a plain title. Returns { ok, target }.
 */
export function setWikipediaOverride(key, target) {
  const clean = cleanKey(key);
  const parsed = parseWikipediaTarget(typeof target === 'string' ? target : target?.title || '');
  if (!clean || !parsed) return { ok: false, target: null };
  const ordered = new Map([[clean, { title: parsed.title, updatedAt: Date.now() }]]);
  for (const [other, entry] of readAll()) {
    if (other !== clean) ordered.set(other, entry);
  }
  if (!writeAll(ordered)) return { ok: false, target: null };
  notify(clean);
  return { ok: true, target: parsed };
}

/** Go back to the automatic article for `key`. Returns whether one was removed. */
export function removeWikipediaOverride(key) {
  const clean = cleanKey(key);
  if (!clean) return false;
  const entries = readAll();
  if (!entries.delete(clean)) return false;
  if (!writeAll(entries)) return false;
  notify(clean);
  return true;
}

/** Every choice, newest first: [{ key, title, url, updatedAt }]. */
export function listWikipediaOverrides() {
  return [...readAll()].map(([key, entry]) => ({
    key, title: entry.title, url: parseWikipediaTarget(entry.title)?.url || '', updatedAt: entry.updatedAt,
  }));
}

export function onWikipediaOverridesChange(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearWikipediaOverrides({ sync = true } = {}) {
  try { globalThis.localStorage?.removeItem?.(WIKIPEDIA_OVERRIDES_KEY); } catch (_) {}
  if (sync) scheduleProfileHandoff();
  notify('');
}
