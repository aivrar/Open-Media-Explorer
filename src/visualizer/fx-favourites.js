/**
 * Saved effect sets on their own (effects phase 1): starred from the
 * Effects section, kept in the `visualizerFxFavourites` setting
 * (lib/visualizer-settings.js) as short strings: up to
 * VISUALIZER_FX_FAVOURITE_IDS_MAX effect ids, sorted, joined by "+", then
 * "@" and the seed the set's values are drawn from, when there is one
 * ("hue_wave+kaleido_spin@k3f9z1"). Sorted, so the chain's order changing
 * in a later build never orphans a star. Each effect's values are drawn
 * from a seed of its own (fxSeedForId: the set's seed and the effect's id),
 * so adding effects or ranges later never shifts the values of another one.
 * Pure helpers, as overlay-favourites.js is for the overlays.
 */

import {
  VISUALIZER_FX_FAVOURITES_MAX, VISUALIZER_FX_FAVOURITE_IDS_MAX,
  normalizeVisualizerFxFavourites, parseVisualizerFxFavourite,
} from '../lib/visualizer-settings.js';
import { fxRow } from './fx-catalog.js';

export { VISUALIZER_FX_FAVOURITES_MAX, VISUALIZER_FX_FAVOURITE_IDS_MAX };

/** Saved sets kept out of the next pick: the last few shown, at most this
 *  many (and always one fewer than the list, so there is a pick). */
export const FX_FAVOURITE_RECENT = 6;
const SEED_LENGTH = 6;

/** { ids, seed } of a saved set's string (seed: null for none), or null. */
export function parseFxFavourite(value) {
  return parseVisualizerFxFavourite(value);
}

/** A saved set's string from effect ids `ids` (strings, or { id }): sorted,
 *  each once, with "@seed" when `seed` is one; null when none is left, an id
 *  has another shape or there are more than VISUALIZER_FX_FAVOURITE_IDS_MAX. */
export function formatFxFavourite(ids, seed = null) {
  const list = [];
  for (const item of Array.isArray(ids) ? ids : []) {
    const id = typeof item === 'string' ? item : item?.id;
    if (typeof id === 'string' && !list.includes(id)) list.push(id);
  }
  if (!list.length || list.length > VISUALIZER_FX_FAVOURITE_IDS_MAX) return null;
  list.sort();
  const text = list.join('+');
  const seeded = typeof seed === 'string' ? `${text}@${seed}` : '';
  if (parseFxFavourite(seeded)) return seeded;
  return parseFxFavourite(text) ? text : null;
}

/** The effects part of a saved set's string, sorted (no "@seed"): the same
 *  set of effects whatever their values. '' for none. */
export function fxFavouriteBaseKey(value) {
  const parsed = parseFxFavourite(value);
  return parsed ? formatFxFavourite(parsed.ids) || '' : '';
}

/** A fresh seed: SEED_LENGTH base-36 characters from `random` (its own
 *  generator, never the shuffle's: the shuffle's picks stay as they were). */
export function generateFxSeed(random = Math.random) {
  let seed = '';
  for (let at = 0; at < SEED_LENGTH; at += 1) seed += Math.min(35, Math.floor(random() * 36)).toString(36);
  return seed;
}

/** The 32-bit seed (never 0) effect `id`'s values are drawn from for saved
 *  seed `seed`: FNV-1a of "seed:id". */
export function fxSeedForId(seed, id) {
  let hash = 0x811c9dc5;
  for (const char of `${seed ?? ''}:${id ?? ''}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0) || 1;
}

/** `list` with `combo` (a saved set's string, or { ids, seed }) starred, or
 *  taken off when a set of the same effects is there (whatever its seed):
 *  { list, added, removed, entry } (entry: the string added or taken off).
 *  A full list drops its oldest. */
export function toggleFxFavourite(list, combo) {
  const current = normalizeVisualizerFxFavourites(list);
  const entry = typeof combo === 'string'
    ? (parseFxFavourite(combo) ? combo : null)
    : formatFxFavourite(combo?.ids, combo?.seed ?? null);
  if (!entry) {
    return {
      list: current, added: false, removed: false, entry: null,
    };
  }
  const base = fxFavouriteBaseKey(entry);
  const there = current.find((item) => fxFavouriteBaseKey(item) === base);
  if (there) {
    return {
      list: current.filter((item) => fxFavouriteBaseKey(item) !== base), added: false, removed: true, entry: there,
    };
  }
  const next = current.slice();
  while (next.length >= VISUALIZER_FX_FAVOURITES_MAX) next.shift();
  next.push(entry);
  return {
    list: next, added: true, removed: false, entry,
  };
}

/** `list` without saved set `entry`. */
export function removeFxFavourite(list, entry) {
  return normalizeVisualizerFxFavourites(list).filter((item) => item !== entry);
}

/** A saved set as the panel names it: "Hue Wave + Kaleido Spin" (an id this
 *  build does not have, as it is). */
export function fxFavouriteLabel(entry) {
  const parsed = parseFxFavourite(entry);
  if (!parsed) return '';
  return parsed.ids.map((id) => fxRow(id)?.label || id).join(' + ');
}

/** The set shown (`ids`, in any order) is starred: one of `list` has the
 *  same effects. */
export function isFxFavourite(list, ids) {
  const entry = fxFavouriteBaseKey(formatFxFavourite(ids));
  if (!entry) return false;
  return normalizeVisualizerFxFavourites(list).some((item) => fxFavouriteBaseKey(item) === entry);
}

/** One whole saved set of `list` to shuffle to, not one of the last
 *  min(list.length - 1, FX_FAVOURITE_RECENT) shown (`recent`, oldest first;
 *  matched without their seeds); null for an empty list. */
export function pickFxFavourite(list, recent = [], random = Math.random) {
  const all = normalizeVisualizerFxFavourites(list);
  if (!all.length) return null;
  const keep = Math.min(all.length - 1, FX_FAVOURITE_RECENT);
  const out = new Set(keep > 0 ? (Array.isArray(recent) ? recent : []).slice(-keep).map(fxFavouriteBaseKey) : []);
  const pool = all.filter((item) => !out.has(fxFavouriteBaseKey(item)));
  const from = pool.length ? pool : all;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}
