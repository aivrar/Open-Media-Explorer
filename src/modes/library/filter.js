/**
 * Pure filter pipeline. Given an item and the current view state, decide
 * whether the item should be shown. No DOM, no mutation, no side effects.
 *
 * Favorites and imported playlists use independent local search/type filters,
 * without public-catalog query tags or catalog country/language/year filters.
 * Other tabs select the public catalog by query generation, source, type,
 * country, language, and year. Disabled providers never hide saved favorites.
 */

import { view } from './state.js';
import { getState } from '../../lib/state.js';
import { isComputerMediaLocked } from '../../lib/computer-lock.js';
import { isComputerItem } from '../../lib/item-model.js';
import { isWebBookmarkItem, webItemUrl } from '../../lib/browser-client.js';
import { isContentAllowed } from '../../lib/content-rating.js';
import { isPersonalSource, personalFilters } from './personal.js';
import { normalizePersonalTypes, PERSONAL_TYPES, PLAYLIST_TYPES } from './personal-types.js';
import { favoriteGroupsSnapshot, UNCATEGORIZED } from '../../lib/favorite-groups.js';

const languageAliases = new Map([
  ['en', 'eng', 'english'], ['es', 'spa', 'spanish'], ['fr', 'fra', 'fre', 'french'],
  ['de', 'deu', 'ger', 'german'], ['pt', 'por', 'portuguese'], ['it', 'ita', 'italian'],
  ['nl', 'nld', 'dut', 'dutch'], ['ru', 'rus', 'russian'], ['uk', 'ukr', 'ukrainian'],
  ['ar', 'ara', 'arabic'], ['zh', 'zho', 'chi', 'chinese'],
  ['ja', 'jpn', 'japanese'], ['ko', 'kor', 'korean'], ['hi', 'hin', 'hindi'],
  ['tr', 'tur', 'turkish'], ['pl', 'pol', 'polish'], ['sv', 'swe', 'swedish'],
].flatMap(([code, ...aliases]) => aliases.map((alias) => [alias, code])));

function languageKey(value) {
  const token = value.trim().toLowerCase();
  return languageAliases.get(token) || token;
}

export function filterItems(items, { ignorePersonalTypes = false, ignoreBrowseTypes = false } = {}) {
  const inCategory = favoritesCategoryTest();
  return items.filter((it) => itemPassesFilters(it, inCategory, ignorePersonalTypes, ignoreBrowseTypes));
}

/** For the Favorites category chips: a test for "is this favorite in the
 *  chosen category", or null when no category is chosen (or it no longer
 *  exists). Reads the categories once for a whole pass. */
export function favoritesCategoryTest() {
  if (view.activeSource !== 'favorites') return null;
  const category = personalFilters()?.category || '';
  if (!category) return null;
  const groups = favoriteGroupsSnapshot();
  if (category === UNCATEGORIZED) return (id) => groups.groupsOf(id).length === 0;
  if (!groups.has(category)) return null;
  return (id) => groups.inGroup(id, category);
}

export function itemPassesFilters(it, inCategory = favoritesCategoryTest(), ignorePersonalTypes = false, ignoreBrowseTypes = false) {
  const onFavorites = view.activeSource === 'favorites';
  const personal = isPersonalSource();
  const local = isComputerItem(it);

  if (local && isComputerMediaLocked(getState().settings)) return false;
  if (it.__contentHidden !== true && !isContentAllowed(it, getState().settings)) return false;
  if (onFavorites && inCategory && !inCategory(it.id)) return false;

  // Disabled sources disappear from the regular Library pool immediately;
  // favorites remain visible so disabling a catalog never hides saved items.
  if (!onFavorites && !local && getState().settings.enabledSources[it.source] === false) return false;
  if (!onFavorites && it.__snapshotOffline === true) return false;

  if (personal) {
    const filters = personalFilters();
    const types = ignorePersonalTypes ? [] : normalizePersonalTypes(filters.type);
    const maxTypes = (onFavorites ? PERSONAL_TYPES : PLAYLIST_TYPES).length;
    if (types.length > 0 && types.length < maxTypes) {
      const isWeb = isWebBookmarkItem(it);
      const matchesType = types.includes(it.type) || (isWeb && types.includes('web'));
      if (!matchesType) return false;
    }
    const query = filters.query.trim().toLocaleLowerCase();
    // A renamed favorite is found by its new name and by the station's own.
    const haystack = [it.title, it.originalTitle, it.description, webItemUrl(it), ...(it.tags || [])].join(' ').toLocaleLowerCase();
    if (query && !haystack.includes(query)) return false;
  } else {
    const activeQ = ((local ? view.query : view.lastQuery) || '').trim();
    if (local && !activeQ) return false;
    if (activeQ) {
      const tags = Array.isArray(it.__queries)
        ? it.__queries
        : (it.__query ? [it.__query] : []);
      if (!tags.includes(activeQ)) return false;
    }
  }

  if (!personal
      && view.activeSource && view.activeSource !== 'all'
      && !view.activeSource.startsWith('type:')
      && it.source !== view.activeSource) return false;

  if (!personal) {
    if (view.filters.type) {
      if (it.type !== view.filters.type) return false;
    } else if (!ignoreBrowseTypes) {
      const types = normalizePersonalTypes(view.filters.types).filter((t) => t !== 'web');
      if (types.length > 0 && types.length < PLAYLIST_TYPES.length && !types.includes(it.type)) return false;
    }
    if (view.filters.country) {
      if (!it.country || it.country.toUpperCase() !== view.filters.country.toUpperCase()) return false;
    }
    if (view.filters.language) {
      if (!it.language || languageKey(it.language) !== languageKey(view.filters.language)) return false;
    }
    if (view.filters.yearMin != null && (it.year == null || it.year < view.filters.yearMin)) return false;
    if (view.filters.yearMax != null && (it.year == null || it.year > view.filters.yearMax)) return false;
  }
  return true;
}
