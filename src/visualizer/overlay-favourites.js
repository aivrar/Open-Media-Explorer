/**
 * Saved overlay sets on their own (overhaul phase 3): starred from the
 * Overlays section, kept in the `visualizerOverlayFavourites` setting
 * (lib/visualizer-settings.js) as short strings: up to
 * VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX saved tokens (overlay-catalog.js
 * overlayToken) joined by "+", then "@" and the seed the set's settings were
 * drawn from, when there is one ("rings~su+petals@k3f9z1"). The seed gives
 * the same settings again: overlay-shuffle.js buildSeeded(list, seed) draws
 * them from seededRandom(seedToNumber(seed)). A token keeps any id and blend
 * letters of the lenient shape, so one from a later build survives a visit
 * here. Pure helpers, as favourites.js is for the scene favourites.
 */

import {
  VISUALIZER_OVERLAY_FAVOURITES_MAX, VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX,
  normalizeVisualizerOverlayFavourites, parseVisualizerOverlayFavourite,
} from '../lib/visualizer-settings.js';
import { OVERLAY_IDS, overlayRow, overlayToken } from './overlay-catalog.js';

export { VISUALIZER_OVERLAY_FAVOURITES_MAX, VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX };

/** Saved sets kept out of the next pick: the last few shown, at most this
 *  many (and always one fewer than the list, so there is a pick). */
export const OVERLAY_FAVOURITE_RECENT = 6;
const SEED_LENGTH = 6;
const SEED = /^[a-z0-9]{1,8}$/;

const idOf = (token) => token.split('~')[0];

/** { tokens, seed } of a saved set's string, or null. */
export function parseOverlayFavourite(value) {
  return parseVisualizerOverlayFavourite(value);
}

/** A saved set's string from `items` ([{ id, blend }] or saved tokens): the
 *  table's order (ids this build does not have after, as they came), one per
 *  overlay, with "@seed" when `seed` is one; null when nothing is left or
 *  there are more than VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX. */
export function formatOverlayFavourite(items, seed = null) {
  const tokens = [];
  for (const item of Array.isArray(items) ? items : []) {
    const token = typeof item === 'string' ? item : (item?.id ? overlayToken(item) : null);
    if (token && !tokens.some((other) => idOf(other) === idOf(token))) tokens.push(token);
  }
  const rank = (token) => {
    const at = OVERLAY_IDS.indexOf(idOf(token));
    return at < 0 ? OVERLAY_IDS.length : at;
  };
  const ordered = tokens.map((token, at) => [token, at])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([token]) => token);
  if (!ordered.length || ordered.length > VISUALIZER_OVERLAY_FAVOURITE_TOKENS_MAX) return null;
  const text = typeof seed === 'string' && SEED.test(seed) ? `${ordered.join('+')}@${seed}` : ordered.join('+');
  return parseOverlayFavourite(text) ? text : null;
}

/** The overlays part of a saved set's string (no "@seed"): the same set of
 *  overlays and blends whatever its settings. '' for none. */
export function overlayFavouriteBaseKey(value) {
  const parsed = parseOverlayFavourite(value);
  return parsed ? formatOverlayFavourite(parsed.tokens.sort()) : '';
}

/** A fresh seed: SEED_LENGTH base-36 characters from `random` (its own
 *  generator, never the shuffle's: the shuffle's picks stay as they were). */
export function generateOverlaySeed(random = Math.random) {
  let seed = '';
  for (let at = 0; at < SEED_LENGTH; at += 1) seed += Math.min(35, Math.floor(random() * 36)).toString(36);
  return seed;
}

/** A seed as the 32-bit number seededRandom (shuffle.js) takes (FNV-1a;
 *  never 0). */
export function seedToNumber(seed) {
  let hash = 0x811c9dc5;
  for (const char of String(seed ?? '')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0) || 1;
}

/** `list` with `combo` (a saved set's string, or { items, seed }) starred, or
 *  taken off when a set of the same overlays and blends is there:
 *  { list, added, removed, entry } (entry: the string added or taken off).
 *  A full list drops its oldest. */
export function toggleOverlayFavourite(list, combo) {
  const current = normalizeVisualizerOverlayFavourites(list);
  const entry = typeof combo === 'string'
    ? (parseOverlayFavourite(combo) ? combo : null)
    : formatOverlayFavourite(combo?.items, combo?.seed ?? null);
  if (!entry) {
    return {
      list: current, added: false, removed: false, entry: null,
    };
  }
  const base = overlayFavouriteBaseKey(entry);
  const there = current.find((item) => overlayFavouriteBaseKey(item) === base);
  if (there) {
    return {
      list: current.filter((item) => overlayFavouriteBaseKey(item) !== base), added: false, removed: true, entry: there,
    };
  }
  const next = current.slice();
  while (next.length >= VISUALIZER_OVERLAY_FAVOURITES_MAX) next.shift();
  next.push(entry);
  return {
    list: next, added: true, removed: false, entry,
  };
}

/** `list` without saved set `entry`. */
export function removeOverlayFavourite(list, entry) {
  return normalizeVisualizerOverlayFavourites(list).filter((item) => item !== entry);
}

/** A saved set as the panel names it: "Pulse Rings + Petal Mandala" (an id
 *  this build does not have, as it is). */
export function overlayFavouriteLabel(entry) {
  const parsed = parseOverlayFavourite(entry);
  if (!parsed) return '';
  return parsed.tokens.map((token) => overlayRow(idOf(token))?.label || idOf(token)).join(' + ');
}

/** The set shown is starred: one of `list` has its overlays and blends
 *  (`items`: [{ id, blend }] or tokens). */
export function isOverlayFavourite(list, items) {
  const entry = overlayFavouriteBaseKey(formatOverlayFavourite(items));
  if (!entry) return false;
  return normalizeVisualizerOverlayFavourites(list).some((item) => overlayFavouriteBaseKey(item) === entry);
}

/** One whole saved set of `list` to shuffle to, not one of the last
 *  min(list.length - 1, OVERLAY_FAVOURITE_RECENT) shown (`recent`, oldest
 *  first; matched without their seeds); null for an empty list. */
export function pickOverlayFavourite(list, recent = [], random = Math.random) {
  const unique = new Map();
  for (const entry of normalizeVisualizerOverlayFavourites(list)) unique.set(overlayFavouriteBaseKey(entry), entry);
  const all = [...unique.values()];
  if (!all.length) return null;
  const keep = Math.min(all.length - 1, OVERLAY_FAVOURITE_RECENT);
  const out = new Set(keep > 0 ? (Array.isArray(recent) ? recent : []).slice(-keep).map(overlayFavouriteBaseKey) : []);
  const pool = all.filter((item) => !out.has(overlayFavouriteBaseKey(item)));
  const from = pool.length ? pool : all;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}
